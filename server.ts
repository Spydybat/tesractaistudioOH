import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { and, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, pingDatabase } from './src/db/index.ts';
import {
  auditLogs,
  campaignApplications,
  campaignAssets,
  campaignChangeRequests,
  campaigns,
  faqs,
  notifications,
  paymentRecords,
  platformSettings,
  socialAccounts,
  submissions,
  supportTickets,
  ticketMessages,
  users,
  verificationSnapshots,
  walletTransactions,
  withdrawalRequests,
} from './src/db/schema.ts';
import { ensureSeeded } from './src/db/seed.ts';
import {
  optionalAuth,
  requireAuth,
  requireRole,
  upsertUserFromToken,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  getLatestTransactions,
  getPlatformSettings,
  getUserLedgerBalance,
  getWalletSummary,
  notifyUser,
  slugify,
  writeAuditLog,
} from './src/server/helpers.ts';
import {
  ALLOWED_ASSET_EXTS,
  MAX_VERIFICATION_WINDOW_DAYS,
  MIN_VERIFICATION_WINDOW_DAYS,
  calculatePoolDistribution,
  calculateViewTypeEarnings,
  canModifyCampaignAssets,
  canPublishCampaign,
  canRecordSnapshotDay,
  canTransitionWithdrawal,
  canonicalizeVideoUrl,
  computeCampaignFieldDiff,
  computeChronologicalSnapshotMetrics,
  computeFraudAnomalySummary,
  evaluatePoolDistributionReadiness,
  evaluatePublicCampaignVisibility,
  findDuplicateSubmissionByCanonicalUrl,
  getFinalizeEligibility,
  isAllowedCampaignAssetUpload,
  isApprovedForPublicVisibility,
  isSafeHttpUrl,
  isSnapshotLate,
  normalizeMimeType,
  resolveProductionBaseUrl,
  type PoolRewardTier,
} from './src/lib/domain.ts';
import { getServerConfig } from './src/server/config.ts';
import { livenessBody, readinessResponse, singleFlight } from './src/server/health.ts';

// Validation runs here, before any route or pool is created. A misconfigured
// deployment exits non-zero with variable names only.
const serverConfig = getServerConfig();

const PORT = serverConfig.port;
const IS_PROD = serverConfig.isProd;
const HEALTH_STARTED_AT = Date.now();

// Confined server-side storage for uploaded campaign source footage
const UPLOAD_DIR = path.resolve(process.cwd(), 'storage', 'footage');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Confined server-side storage for uploaded campaign banner images
const BANNER_DIR = path.resolve(process.cwd(), 'storage', 'banners');
fs.mkdirSync(BANNER_DIR, { recursive: true });

const BANNER_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const BANNER_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const BANNER_FILENAME_RE = /^[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$/i;
const UPLOADED_BANNER_PATH_RE = /^\/api\/public\/banners\/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$/i;

const bannerUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, BANNER_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt =
        ext === '.png'
          ? '.png'
          : ext === '.webp'
            ? '.webp'
            : ext === '.jpg' || ext === '.jpeg'
              ? '.jpg'
              : file.mimetype === 'image/png'
                ? '.png'
                : file.mimetype === 'image/webp'
                  ? '.webp'
                  : '.jpg';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!BANNER_EXTS.has(ext) || !BANNER_MIMES.has(file.mimetype)) {
      cb(new Error('Unsupported banner image. Please upload a PNG, JPG, or WebP file (max 10MB).'));
      return;
    }
    cb(null, true);
  },
});

function resolveSafeBannerPath(filename: string): string | null {
  if (!BANNER_FILENAME_RE.test(filename)) return null;
  const resolved = path.resolve(BANNER_DIR, filename);
  if (!resolved.startsWith(BANNER_DIR + path.sep)) return null;
  return resolved;
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_ASSET_EXTS.has(ext)) {
        cb(new Error('Unsupported file extension.'), '');
        return;
      }
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const check = isAllowedCampaignAssetUpload(file.originalname, file.mimetype);
    if (!check.allowed) {
      cb(new Error(check.reason || 'Unsupported file type.'));
      return;
    }
    cb(null, true);
  },
});

function resolveSafeUploadPath(storageKey: string): string | null {
  if (!storageKey || storageKey.includes('..') || storageKey.includes('/') || storageKey.includes('\\')) {
    return null;
  }
  const resolved = path.resolve(UPLOAD_DIR, storageKey);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function safeUnlinkUpload(storageKey?: string | null): void {
  if (!storageKey) return;
  const safePath = resolveSafeUploadPath(storageKey);
  if (!safePath) return;
  try {
    if (fs.existsSync(safePath)) fs.unlinkSync(safePath);
  } catch (err) {
    console.error('Failed to remove temporary uploaded file:', storageKey, err instanceof Error ? err.message : String(err));
  }
}

function zodError(res: Response, parsed: { error: z.ZodError }) {
  const first = parsed.error.issues[0];
  res.status(400).json({ error: first?.message || 'Invalid input provided' });
}

function handleDbError(res: Response, error: unknown, fallback = 'Database operation failed') {
  const errObj = error as { message?: string; code?: string; cause?: { message?: string; code?: string } } | null;
  const msg = String(errObj?.message ?? '');
  const causeMsg = String(errObj?.cause?.message ?? '');
  const code = String(errObj?.code ?? errObj?.cause?.code ?? '');
  const isTransientDisconnect =
    /connection terminated unexpectedly|connection reset|ECONNRESET|ETIMEDOUT|broken pipe/i.test(`${msg} ${causeMsg}`) ||
    ['57P01', '57P03', '08000', '08003', '08006'].includes(code);

  console.error(fallback, causeMsg ? `${msg} (${causeMsg})` : msg || String(error));
  if (isTransientDisconnect) {
    const method = String(res.req?.method ?? '').toUpperCase();
    const isWriteMethod = method === 'POST' || method === 'PATCH' || method === 'DELETE';
    res.status(503).json({
      error: isWriteMethod
        ? 'The connection dropped and this action may already have been saved. Refresh and check before trying again.'
        : 'Database connection was temporarily interrupted. Please try again.',
    });
    return;
  }
  res.status(500).json({ error: msg.includes('Database') || msg.includes('Unable') ? msg : fallback });
}

function parseId(raw: string | string[] | undefined): number | null {
  const str = Array.isArray(raw) ? raw[0] : raw;
  if (!str) return null;
  const n = Number(str);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function sanitizeUserPublic(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl,
    role: u.role,
    status: u.status,
    onboardingComplete: u.onboardingComplete,
    phone: u.phone,
    city: u.city,
    bio: u.bio,
    companyName: u.companyName,
    companyWebsite: u.companyWebsite,
    companyCategory: u.companyCategory,
    preferredCurrency: u.preferredCurrency,
    payoutMethod: u.payoutMethod,
    upiId: u.upiId,
    bankAccountName: u.bankAccountName,
    bankAccountNumber: u.bankAccountNumber,
    bankIfsc: u.bankIfsc,
    bankName: u.bankName,
    isSeeded: u.isSeeded,
    createdAt: u.createdAt,
  };
}

const safeUrlSchema = z
  .string()
  .trim()
  .refine((val) => isSafeHttpUrl(val), { message: 'Must be a valid http:// or https:// URL' });

const optionalSafeUrlSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || isSafeHttpUrl(val), { message: 'Must be a valid http:// or https:// URL' });

const poolTierSchema = z.object({
  rank: z.coerce.number().int().min(1).max(100),
  label: z.string().trim().min(1).max(60),
  amount: z.coerce.number().positive('Tier reward amount must be greater than zero').max(100000000),
});

const campaignBaseSchema = z.object({
  title: z.string().trim().min(4, 'Campaign title must be at least 4 characters').max(140),
  brandDisplayName: z.string().trim().max(100).optional(),
  category: z.enum(['Podcast', 'Music', 'Gaming', 'D2C', 'Tech', 'Creator', 'Finance', 'Sports']),
  summary: z.string().trim().min(10, 'Summary must be at least 10 characters').max(300),
  description: z.string().trim().min(20, 'Description must be at least 20 characters').max(4000),
  rules: z.string().trim().min(10, 'Campaign rules are required').max(4000),
  prohibitedRules: z.string().trim().max(2000).optional().default(''),
  allowedPlatforms: z
    .array(z.enum(['instagram', 'youtube', 'tiktok', 'x']))
    .min(1, 'Select at least one platform'),
  campaignType: z.enum(['view_pay', 'pool']),
  currency: z.enum(['INR', 'USD']),
  // View Type fields
  viewRateUnit: z.coerce.number().int().min(1).max(10000000).optional().default(1000),
  cpmRate: z.union([z.coerce.number().min(0).max(500000), z.null(), z.literal('')]).optional().default(0),
  minViewsThreshold: z.coerce.number().int().min(0).max(10000000).optional().default(0),
  maxPayoutPerClip: z.union([z.coerce.number().positive().max(10000000), z.null(), z.literal('')]).optional(),
  // Pool Type fields
  poolAllocationMethod: z.enum(['proportional', 'rank_based', 'unconfigured']).optional().default('unconfigured'),
  poolRewardTiers: z.array(poolTierSchema).max(50).optional().default([]),
  poolIndividualCap: z.union([z.coerce.number().positive().max(10000000), z.null(), z.literal('')]).optional(),
  poolMinViewsPerClipper: z.coerce.number().int().min(0).max(10000000).optional().default(0),
  // Shared
  totalBudget: z.coerce.number().positive('Budget / Pool must be greater than zero').max(100000000),
  verificationWindowDays: z.coerce
    .number()
    .int()
    .min(MIN_VERIFICATION_WINDOW_DAYS, `Verification window must be at least ${MIN_VERIFICATION_WINDOW_DAYS} days.`)
    .max(MAX_VERIFICATION_WINDOW_DAYS)
    .default(7),
  startDate: z.string().trim().min(8),
  endDate: z.string().trim().min(8),
  coverImageKey: z
    .string()
    .trim()
    .refine(
      (val) =>
        ['podcast', 'gaming', 'music', 'd2c'].includes(val) || UPLOADED_BANNER_PATH_RE.test(val),
      { message: 'Please upload a valid campaign banner image.' },
    )
    .default('podcast'),
  featured: z.boolean().optional(),
  submitForApproval: z.boolean().optional(),
});

const campaignPayloadSchema = campaignBaseSchema.superRefine((data, ctx) => {
  if (data.endDate < data.startDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'End date must be on or after the start date.',
      path: ['endDate'],
    });
  }
  if (data.campaignType === 'view_pay') {
    const rate = Number(data.cpmRate || 0);
    if (!Number.isFinite(rate) || rate <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'View Type campaigns require a reward rate greater than zero.',
        path: ['cpmRate'],
      });
    }
    if (!data.viewRateUnit || data.viewRateUnit < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Specify a valid view milestone unit (e.g., 1000 or 10000 views).',
        path: ['viewRateUnit'],
      });
    }
  } else {
    if (data.poolAllocationMethod !== 'proportional' && data.poolAllocationMethod !== 'rank_based') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pool Type campaigns must select an allocation method (proportional or rank-based).',
        path: ['poolAllocationMethod'],
      });
    }
    if (data.poolAllocationMethod === 'rank_based') {
      if (!data.poolRewardTiers || data.poolRewardTiers.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Rank-based Pool Type campaigns require at least one configured reward tier.',
          path: ['poolRewardTiers'],
        });
      } else {
        const ranks = new Set<number>();
        let tierSum = 0;
        for (const t of data.poolRewardTiers) {
          if (ranks.has(t.rank)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Duplicate reward tier rank #${t.rank}.`,
              path: ['poolRewardTiers'],
            });
          }
          ranks.add(t.rank);
          tierSum += Number(t.amount);
        }
        if (Math.round(tierSum * 100) / 100 > Math.round(data.totalBudget * 100) / 100) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Sum of rank rewards (${tierSum.toFixed(2)}) exceeds the fixed reward pool (${data.totalBudget.toFixed(2)}).`,
            path: ['poolRewardTiers'],
          });
        }
      }
    }
  }
});

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '2mb' }));

const sendLiveness = (_req: Request, res: Response) => {
  res.status(200).json(livenessBody(HEALTH_STARTED_AT));
};

// One shared probe: concurrent monitors must not each open a connection to a
// database that is already struggling.
const probeDatabase = singleFlight(pingDatabase);

const sendReadiness = async (_req: Request, res: Response) => {
  const { statusCode, body } = await readinessResponse({
    probe: probeDatabase,
    startedAt: HEALTH_STARTED_AT,
  });
  res.status(statusCode).json(body);
};

// Liveness never touches the database; readiness reports real connectivity and
// answers 503 while the database is unreachable.
app.get('/api/health/live', sendLiveness);
app.get('/api/health/ready', sendReadiness);
app.get('/api/health', sendReadiness);

// ==================== PUBLIC ROUTES ====================

app.get('/api/public/stats', async (_req, res) => {
  try {
    await ensureSeeded();
    const [liveCampaigns] = await db
      .select({ total: count() })
      .from(campaigns)
      .where(eq(campaigns.status, 'published'));
    const [totalClippers] = await db
      .select({ total: count() })
      .from(users)
      .where(eq(users.role, 'clipper'));
    const [totalBrands] = await db
      .select({ total: count() })
      .from(users)
      .where(eq(users.role, 'brand'));
    const [verifiedViewsRow] = await db
      .select({
        views: sql<string>`COALESCE(SUM(${submissions.finalEligibleViews}), 0)`,
      })
      .from(submissions)
      .where(inArray(submissions.status, ['verified', 'paid']));
    const [budgetInr] = await db
      .select({
        total: sql<string>`COALESCE(SUM(GREATEST(${campaigns.totalBudget} - ${campaigns.spentAmount}, 0)), 0)`,
      })
      .from(campaigns)
      .where(and(eq(campaigns.status, 'published'), eq(campaigns.currency, 'INR')));
    const [budgetUsd] = await db
      .select({
        total: sql<string>`COALESCE(SUM(GREATEST(${campaigns.totalBudget} - ${campaigns.spentAmount}, 0)), 0)`,
      })
      .from(campaigns)
      .where(and(eq(campaigns.status, 'published'), eq(campaigns.currency, 'USD')));

    const settings = await getPlatformSettings();

    res.json({
      liveCampaigns: liveCampaigns?.total ?? 0,
      registeredClippers: totalClippers?.total ?? 0,
      activeBrands: totalBrands?.total ?? 0,
      verifiedViews: Number(verifiedViewsRow?.views ?? 0),
      openPoolInr: Number(budgetInr?.total ?? 0),
      openPoolUsd: Number(budgetUsd?.total ?? 0),
      usdToInrRate: settings?.usdToInrRate ?? 84,
      verificationWindowDays: settings?.verificationWindowDays ?? 7,
      announcement: settings?.platformAnnouncement ?? '',
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load marketplace metrics');
  }
});

app.get('/api/public/faqs', async (_req, res) => {
  try {
    await ensureSeeded();
    const rows = await db
      .select()
      .from(faqs)
      .where(eq(faqs.published, true))
      .orderBy(faqs.sortOrder, faqs.id);
    res.json({ faqs: rows });
  } catch (error) {
    handleDbError(res, error, 'Failed to load FAQs');
  }
});

app.get('/api/public/campaigns', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const search = String(req.query['search'] ?? '').trim();
    const category = String(req.query['category'] ?? '').trim();
    const platform = String(req.query['platform'] ?? '').trim();
    const campaignType = String(req.query['campaignType'] ?? '').trim();
    const currency = String(req.query['currency'] ?? '').trim();
    const sort = String(req.query['sort'] ?? 'featured').trim();

    const conditions = [eq(campaigns.status, 'published')];
    if (category && category !== 'All') conditions.push(eq(campaigns.category, category));
    if (campaignType === 'view_pay' || campaignType === 'pool') {
      conditions.push(eq(campaigns.campaignType, campaignType));
    }
    if (currency === 'INR' || currency === 'USD') conditions.push(eq(campaigns.currency, currency));
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(campaigns.title, pattern),
          ilike(campaigns.summary, pattern),
          ilike(campaigns.brandDisplayName, pattern),
          ilike(campaigns.category, pattern),
        )!,
      );
    }

    const rows = await db
      .select()
      .from(campaigns)
      .where(and(...conditions))
      .orderBy(desc(campaigns.featured), desc(campaigns.createdAt));

    let filtered = rows;
    if (platform && platform !== 'all') {
      filtered = rows.filter((c) => Array.isArray(c.allowedPlatforms) && c.allowedPlatforms.includes(platform));
    }

    const settings = await getPlatformSettings();
    const usdToInrRate = settings?.usdToInrRate && settings.usdToInrRate > 0 ? settings.usdToInrRate : 84;
    const toUsdDisplay = (val: string | number, cur: string) =>
      cur === 'INR' ? Number(val) / usdToInrRate : Number(val);

    if (sort === 'cpm_desc') {
      const normalizedPer1KUsd = (c: (typeof filtered)[number]) => {
        if (c.campaignType !== 'view_pay') return -1;
        const unit = c.viewRateUnit && c.viewRateUnit > 0 ? c.viewRateUnit : 1000;
        return toUsdDisplay(c.cpmRate, c.currency) * (1000 / unit);
      };
      filtered = [...filtered].sort((a, b) => normalizedPer1KUsd(b) - normalizedPer1KUsd(a));
    } else if (sort === 'budget_desc') {
      filtered = [...filtered].sort(
        (a, b) => toUsdDisplay(b.totalBudget, b.currency) - toUsdDisplay(a.totalBudget, a.currency),
      );
    } else if (sort === 'newest') {
      filtered = [...filtered].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }

    const ids = filtered.map((c) => c.id);
    const assetCounts = new Map<number, number>();
    const clipperCounts = new Map<number, number>();
    const clippersEarnedMap = new Map<number, number>();
    const joinedSet = new Set<number>();

    if (ids.length > 0) {
      const aRows = await db
        .select({ campaignId: campaignApplications.campaignId, total: count() })
        .from(campaignApplications)
        .where(and(inArray(campaignApplications.campaignId, ids), eq(campaignApplications.status, 'joined')))
        .groupBy(campaignApplications.campaignId);
      for (const r of aRows) clipperCounts.set(r.campaignId, r.total);

      const fRows = await db
        .select({ campaignId: campaignAssets.campaignId, total: count() })
        .from(campaignAssets)
        .where(inArray(campaignAssets.campaignId, ids))
        .groupBy(campaignAssets.campaignId);
      for (const r of fRows) assetCounts.set(r.campaignId, r.total);

      const eRows = await db
        .select({
          campaignId: submissions.campaignId,
          earned: sql<string>`COALESCE(SUM(${submissions.calculatedEarnings}), 0)`,
        })
        .from(submissions)
        .where(
          and(
            inArray(submissions.campaignId, ids),
            inArray(submissions.status, ['verified', 'paid']),
          ),
        )
        .groupBy(submissions.campaignId);
      for (const r of eRows) {
        const num = Number(r.earned);
        clippersEarnedMap.set(r.campaignId, Number.isFinite(num) ? num : 0);
      }

      if (req.appUser) {
        const myApps = await db
          .select({ campaignId: campaignApplications.campaignId })
          .from(campaignApplications)
          .where(
            and(
              inArray(campaignApplications.campaignId, ids),
              eq(campaignApplications.clipperId, req.appUser.id),
              eq(campaignApplications.status, 'joined'),
            ),
          );
        for (const a of myApps) joinedSet.add(a.campaignId);
      }
    }

    const enriched = filtered.map((c) => ({
      ...c,
      assetCount: assetCounts.get(c.id) ?? 0,
      clipperCount: clipperCounts.get(c.id) ?? 0,
      clippersEarned: clippersEarnedMap.get(c.id) ?? 0,
      joined: joinedSet.has(c.id),
    }));

    res.json({ campaigns: enriched, usdToInrRate });
  } catch (error) {
    handleDbError(res, error, 'Failed to load campaigns');
  }
});

app.get('/api/public/campaigns/:slug', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const slug = String(req.params['slug'] ?? '').trim();
    const numericId = /^\d+$/.test(slug) ? Number(slug) : null;

    const rows = await db
      .select()
      .from(campaigns)
      .where(numericId ? eq(campaigns.id, numericId) : eq(campaigns.slug, slug))
      .limit(1);

    if (rows.length === 0) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const camp = rows[0];
    const isOwner = req.appUser && camp.brandId === req.appUser.id;
    const isAdmin = req.appUser?.role === 'admin';
    if (camp.status !== 'published' && !isOwner && !isAdmin) {
      res.status(404).json({ error: 'Campaign not available' });
      return;
    }

    const assetRows = await db
      .select({
        id: campaignAssets.id,
        campaignId: campaignAssets.campaignId,
        assetType: campaignAssets.assetType,
        assetCategory: campaignAssets.assetCategory,
        label: campaignAssets.label,
        provider: campaignAssets.provider,
        externalUrl: campaignAssets.externalUrl,
        originalFilename: campaignAssets.originalFilename,
        mimeType: campaignAssets.mimeType,
        fileSizeBytes: campaignAssets.fileSizeBytes,
        downloadCount: campaignAssets.downloadCount,
        createdAt: campaignAssets.createdAt,
      })
      .from(campaignAssets)
      .where(eq(campaignAssets.campaignId, camp.id))
      .orderBy(campaignAssets.id);

    const [clipperCountRow] = await db
      .select({ total: count() })
      .from(campaignApplications)
      .where(and(eq(campaignApplications.campaignId, camp.id), eq(campaignApplications.status, 'joined')));

    const [earnedRow] = await db
      .select({
        earned: sql<string>`COALESCE(SUM(${submissions.calculatedEarnings}), 0)`,
      })
      .from(submissions)
      .where(and(eq(submissions.campaignId, camp.id), inArray(submissions.status, ['verified', 'paid'])));
    const settings = await getPlatformSettings();
    const usdToInrRate = settings?.usdToInrRate && settings.usdToInrRate > 0 ? settings.usdToInrRate : 84;
    const clippersEarned = Number(earnedRow?.earned ?? 0);

    let joined = false;
    if (req.appUser) {
      const appRows = await db
        .select()
        .from(campaignApplications)
        .where(
          and(
            eq(campaignApplications.campaignId, camp.id),
            eq(campaignApplications.clipperId, req.appUser.id),
            eq(campaignApplications.status, 'joined'),
          ),
        )
        .limit(1);
      joined = appRows.length > 0;
    }

    const canAccessLinks = joined || isOwner || isAdmin;

    res.json({
      campaign: {
        ...camp,
        clipperCount: clipperCountRow?.total ?? 0,
        assetCount: assetRows.length,
        clippersEarned: Number.isFinite(clippersEarned) ? clippersEarned : 0,
        joined,
        assets: assetRows.map((a) => ({
          ...a,
          externalUrl:
            canAccessLinks || (a.assetCategory === 'reference' && a.assetType === 'external_link')
              ? a.externalUrl
              : '',
        })),
      },
      usdToInrRate,
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load campaign details');
  }
});

// Serve uploaded campaign banner images safely
app.get('/api/public/banners/:filename', (req, res) => {
  const filename = String(req.params['filename'] ?? '').trim();
  const safePath = resolveSafeBannerPath(filename);
  if (!safePath || !fs.existsSync(safePath)) {
    res.status(404).json({ error: 'Banner image not found' });
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(safePath);
});

// Upload campaign banner image (Brand or Admin only)
app.post(
  '/api/brand/banners/upload',
  requireAuth,
  requireRole('brand', 'admin'),
  (req, res, next) => {
    bannerUpload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Banner image upload failed.' });
        return;
      }
      next();
    });
  },
  (req: AuthRequest, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select an image file to upload.' });
      return;
    }
    res.status(201).json({
      url: `/api/public/banners/${file.filename}`,
      filename: file.filename,
    });
  },
);

// ==================== AUTH & PROFILE ROUTES ====================

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const user = req.appUser!;
    const [unread] = await db
      .select({ total: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));
    const settings = await getPlatformSettings();
    res.json({
      user: sanitizeUserPublic(user),
      unreadNotifications: unread?.total ?? 0,
      settings: {
        usdToInrRate: settings?.usdToInrRate ?? 84,
        verificationWindowDays: settings?.verificationWindowDays ?? 7,
        minWithdrawalInr: settings?.minWithdrawalInr ?? '500.00',
        minWithdrawalUsd: settings?.minWithdrawalUsd ?? '10.00',
        platformAnnouncement: settings?.platformAnnouncement ?? '',
        supportEmail: settings?.supportEmail ?? 'ops@tesract.in',
      },
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load session');
  }
});

app.post('/api/auth/select-role', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    role: z.enum(['brand', 'clipper']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const user = req.appUser!;
    if (user.role === 'admin') {
      res.json({ user: sanitizeUserPublic(user) });
      return;
    }

    if (user.onboardingComplete) {
      res.status(403).json({ error: 'Account role is already set and cannot be changed.' });
      return;
    }

    const settings = await getPlatformSettings();
    if (parsed.data.role === 'brand' && settings && !settings.allowBrandRegistration) {
      res.status(403).json({ error: 'New brand registration is currently paused.' });
      return;
    }
    if (parsed.data.role === 'clipper' && settings && !settings.allowClipperRegistration) {
      res.status(403).json({ error: 'New clipper registration is currently paused.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        role: parsed.data.role,
        companyName:
          parsed.data.role === 'brand'
            ? user.companyName || user.displayName || 'Brand'
            : '',
        onboardingComplete: true,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, user.id), eq(users.onboardingComplete, false)))
      .returning();

    if (!updated) {
      const [latest] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
      if (latest?.onboardingComplete) {
        res.status(403).json({ error: 'Account role is already set and cannot be changed.' });
        return;
      }
      res.status(409).json({ error: 'Could not save account role. Please try again.' });
      return;
    }

    await writeAuditLog({
      actor: updated,
      action: 'user.role_selected',
      entityType: 'user',
      entityId: updated.id,
      metadata: { role: parsed.data.role },
    });

    res.json({ user: sanitizeUserPublic(updated) });
  } catch (error) {
    handleDbError(res, error, 'Failed to save account role');
  }
});

app.post('/api/auth/onboard', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    role: z.enum(['brand', 'clipper']),
    displayName: z.string().trim().min(2, 'Enter your full name').max(100),
    city: z.string().trim().max(80).optional().default(''),
    phone: z.string().trim().max(24).optional().default(''),
    bio: z.string().trim().max(600).optional().default(''),
    companyName: z.string().trim().max(120).optional().default(''),
    companyWebsite: optionalSafeUrlSchema.optional().default(''),
    companyCategory: z.string().trim().max(60).optional().default(''),
    preferredCurrency: z.enum(['INR', 'USD']).default('INR'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const user = req.appUser!;
    if (user.role === 'admin') {
      res.json({ user: sanitizeUserPublic(user) });
      return;
    }

    if (user.onboardingComplete) {
      res.status(403).json({ error: 'Account role is already set and cannot be changed.' });
      return;
    }

    const settings = await getPlatformSettings();
    if (parsed.data.role === 'brand' && !settings?.allowBrandRegistration) {
      res.status(403).json({ error: 'New brand registration is currently paused.' });
      return;
    }
    if (parsed.data.role === 'clipper' && !settings?.allowClipperRegistration) {
      res.status(403).json({ error: 'New clipper registration is currently paused.' });
      return;
    }

    if (parsed.data.role === 'brand' && parsed.data.companyName.length < 2) {
      res.status(400).json({ error: 'Brand or creator name is required.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        role: parsed.data.role,
        displayName: parsed.data.displayName,
        city: parsed.data.city,
        phone: parsed.data.phone,
        bio: parsed.data.bio,
        companyName: parsed.data.role === 'brand' ? parsed.data.companyName : '',
        companyWebsite: parsed.data.role === 'brand' ? parsed.data.companyWebsite : '',
        companyCategory: parsed.data.role === 'brand' ? parsed.data.companyCategory : '',
        preferredCurrency: parsed.data.preferredCurrency,
        onboardingComplete: true,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, user.id), eq(users.onboardingComplete, false)))
      .returning();

    if (!updated) {
      res.status(409).json({ error: 'Account onboarding has already been completed.' });
      return;
    }

    await writeAuditLog({
      actor: updated,
      action: 'user.onboarded',
      entityType: 'user',
      entityId: updated.id,
      metadata: { role: parsed.data.role },
    });

    res.json({ user: sanitizeUserPublic(updated) });
  } catch (error) {
    handleDbError(res, error, 'Failed to complete onboarding');
  }
});

app.patch('/api/profile', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    displayName: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().max(24).optional(),
    city: z.string().trim().max(80).optional(),
    bio: z.string().trim().max(600).optional(),
    companyName: z.string().trim().max(120).optional(),
    companyWebsite: optionalSafeUrlSchema.optional(),
    companyCategory: z.string().trim().max(60).optional(),
    preferredCurrency: z.enum(['INR', 'USD']).optional(),
    payoutMethod: z.enum(['upi', 'bank_transfer']).optional(),
    upiId: z.string().trim().max(100).optional(),
    bankAccountName: z.string().trim().max(120).optional(),
    bankAccountNumber: z.string().trim().max(40).optional(),
    bankIfsc: z.string().trim().max(20).optional(),
    bankName: z.string().trim().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [updated] = await db
      .update(users)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(users.id, req.appUser!.id))
      .returning();
    res.json({ user: sanitizeUserPublic(updated) });
  } catch (error) {
    handleDbError(res, error, 'Failed to update profile');
  }
});

// Social Accounts
app.get('/api/social-accounts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(socialAccounts)
      .where(eq(socialAccounts.userId, req.appUser!.id))
      .orderBy(desc(socialAccounts.createdAt));
    res.json({ accounts: rows });
  } catch (error) {
    handleDbError(res, error, 'Failed to load social accounts');
  }
});

app.post('/api/social-accounts', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    platform: z.enum(['instagram', 'youtube', 'tiktok', 'x']),
    handle: z.string().trim().min(2).max(80),
    profileUrl: safeUrlSchema,
    followersCount: z.coerce.number().int().min(0).max(500000000).default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [created] = await db
      .insert(socialAccounts)
      .values({
        userId: req.appUser!.id,
        platform: parsed.data.platform,
        handle: parsed.data.handle.startsWith('@') ? parsed.data.handle : `@${parsed.data.handle}`,
        profileUrl: parsed.data.profileUrl,
        followersCount: parsed.data.followersCount,
      })
      .returning();
    res.status(201).json({ account: created });
  } catch (error) {
    handleDbError(res, error, 'Failed to add social account');
  }
});

app.delete('/api/social-accounts/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid account ID' });
    return;
  }
  try {
    const deleted = await db
      .delete(socialAccounts)
      .where(and(eq(socialAccounts.id, id), eq(socialAccounts.userId, req.appUser!.id)))
      .returning();
    if (deleted.length === 0) {
      res.status(404).json({ error: 'Social account not found' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    handleDbError(res, error, 'Failed to delete social account');
  }
});

// ==================== CAMPAIGN JOIN & AUTHORIZED DOWNLOAD ====================

app.post('/api/campaigns/:id/join', requireAuth, requireRole('clipper'), async (req: AuthRequest, res) => {
  const campaignId = parseId(req.params['id']);
  if (!campaignId) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  try {
    const [camp] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId)).limit(1);
    if (!camp || camp.status !== 'published') {
      res.status(404).json({ error: 'Campaign is not currently open to join.' });
      return;
    }

    const existing = await db
      .select()
      .from(campaignApplications)
      .where(
        and(
          eq(campaignApplications.campaignId, campaignId),
          eq(campaignApplications.clipperId, req.appUser!.id),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      res.json({ application: existing[0], alreadyJoined: true });
      return;
    }

    const [created] = await db
      .insert(campaignApplications)
      .values({
        campaignId,
        clipperId: req.appUser!.id,
        status: 'joined',
      })
      .returning();

    await notifyUser({
      userId: req.appUser!.id,
      title: 'Joined campaign',
      body: `You can now download authorized footage and submit clips for "${camp.title}".`,
      category: 'campaign',
      linkRoute: 'campaigns',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.joined',
      entityType: 'campaign',
      entityId: campaignId,
      metadata: { title: camp.title },
    });

    res.status(201).json({ application: created });
  } catch (error) {
    handleDbError(res, error, 'Failed to join campaign');
  }
});

app.get('/api/campaigns/:id/assets/:assetId/download', requireAuth, async (req: AuthRequest, res) => {
  const campaignId = parseId(req.params['id']);
  const assetId = parseId(req.params['assetId']);
  if (!campaignId || !assetId) {
    res.status(400).json({ error: 'Invalid asset parameters' });
    return;
  }
  try {
    const [camp] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId)).limit(1);
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    const isAdmin = req.appUser!.role === 'admin';
    const isBrandOwner = camp.brandId === req.appUser!.id;
    let isJoined = false;
    if (!isAdmin && !isBrandOwner) {
      const appRows = await db
        .select()
        .from(campaignApplications)
        .where(
          and(
            eq(campaignApplications.campaignId, campaignId),
            eq(campaignApplications.clipperId, req.appUser!.id),
            eq(campaignApplications.status, 'joined'),
          ),
        )
        .limit(1);
      isJoined = appRows.length > 0;
    }
    if (!isAdmin && !isBrandOwner && !isJoined) {
      res.status(403).json({ error: 'Join this campaign first to download authorized footage.' });
      return;
    }

    const [asset] = await db
      .select()
      .from(campaignAssets)
      .where(and(eq(campaignAssets.id, assetId), eq(campaignAssets.campaignId, campaignId)))
      .limit(1);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }

    await db
      .update(campaignAssets)
      .set({ downloadCount: sql`${campaignAssets.downloadCount} + 1` })
      .where(eq(campaignAssets.id, asset.id));

    if (asset.assetType === 'external_link') {
      if (!isSafeHttpUrl(asset.externalUrl)) {
        res.status(400).json({ error: 'Invalid external footage link' });
        return;
      }
      res.json({ type: 'external_link', url: asset.externalUrl, label: asset.label });
      return;
    }

    const safePath = resolveSafeUploadPath(asset.storageKey);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Uploaded file is no longer available on disk.' });
      return;
    }
    const rawName = path.basename(asset.originalFilename || path.basename(safePath));
    const downloadName = rawName.replace(/[\r\n"\\/:*?<>|]/g, '_').trim() || 'footage-asset';
    res.download(safePath, downloadName);
  } catch (error) {
    handleDbError(res, error, 'Failed to download footage');
  }
});

// ==================== CLIPPER ROUTES ====================

app.get('/api/clipper/overview', requireAuth, requireRole('clipper', 'admin'), async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const [walletInr, walletUsd] = await Promise.all([
      getWalletSummary(userId, 'INR'),
      getWalletSummary(userId, 'USD'),
    ]);

    const myApps = await db
      .select({
        id: campaignApplications.id,
        campaignId: campaignApplications.campaignId,
        joinedAt: campaignApplications.joinedAt,
        title: campaigns.title,
        slug: campaigns.slug,
        brandDisplayName: campaigns.brandDisplayName,
        category: campaigns.category,
        cpmRate: campaigns.cpmRate,
        campaignType: campaigns.campaignType,
        viewRateUnit: campaigns.viewRateUnit,
        poolAllocationMethod: campaigns.poolAllocationMethod,
        poolDistributionStatus: campaigns.poolDistributionStatus,
        currency: campaigns.currency,
        totalBudget: campaigns.totalBudget,
        spentAmount: campaigns.spentAmount,
        status: campaigns.status,
        coverImageKey: campaigns.coverImageKey,
        allowedPlatforms: campaigns.allowedPlatforms,
      })
      .from(campaignApplications)
      .innerJoin(campaigns, eq(campaignApplications.campaignId, campaigns.id))
      .where(and(eq(campaignApplications.clipperId, userId), eq(campaignApplications.status, 'joined')))
      .orderBy(desc(campaignApplications.joinedAt));

    const mySubs = await db
      .select({
        id: submissions.id,
        status: submissions.status,
        currentTrackedViews: submissions.currentTrackedViews,
        finalEligibleViews: submissions.finalEligibleViews,
        calculatedEarnings: submissions.calculatedEarnings,
        payoutModel: submissions.payoutModel,
        poolRank: submissions.poolRank,
        poolSharePercent: submissions.poolSharePercent,
        currency: submissions.currency,
        verificationDay: submissions.verificationDay,
        videoTitle: submissions.videoTitle,
        platform: submissions.platform,
        createdAt: submissions.createdAt,
        campaignTitle: campaigns.title,
        campaignType: campaigns.campaignType,
      })
      .from(submissions)
      .innerJoin(campaigns, eq(submissions.campaignId, campaigns.id))
      .where(eq(submissions.clipperId, userId))
      .orderBy(desc(submissions.createdAt));

    const totalVerifiedViews = mySubs.reduce((acc, s) => acc + Number(s.finalEligibleViews || 0), 0);
    const activeVerifying = mySubs.filter((s) =>
      ['submitted', 'in_verification', 'flagged'].includes(s.status),
    ).length;

    res.json({
      walletInr,
      walletUsd,
      joinedCampaigns: myApps,
      stats: {
        joinedCount: myApps.length,
        submissionsCount: mySubs.length,
        activeVerifying,
        totalVerifiedViews,
      },
      recentSubmissions: mySubs.slice(0, 6),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load clipper dashboard');
  }
});

app.get('/api/clipper/submissions', requireAuth, requireRole('clipper', 'admin'), async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const rows = await db
      .select({
        id: submissions.id,
        campaignId: submissions.campaignId,
        campaignTitle: campaigns.title,
        campaignType: campaigns.campaignType,
        viewRateUnit: campaigns.viewRateUnit,
        campaignCpm: campaigns.cpmRate,
        campaignCurrency: campaigns.currency,
        campaignStatus: campaigns.status,
        poolAllocationMethod: campaigns.poolAllocationMethod,
        poolDistributionStatus: campaigns.poolDistributionStatus,
        paymentTypeNeedsReview: campaigns.paymentTypeNeedsReview,
        platform: submissions.platform,
        videoUrl: submissions.videoUrl,
        videoTitle: submissions.videoTitle,
        captionNotes: submissions.captionNotes,
        publishedDate: submissions.publishedDate,
        currency: submissions.currency,
        reportedViews: submissions.reportedViews,
        currentTrackedViews: submissions.currentTrackedViews,
        finalEligibleViews: submissions.finalEligibleViews,
        calculatedEarnings: submissions.calculatedEarnings,
        payoutModel: submissions.payoutModel,
        poolRank: submissions.poolRank,
        poolSharePercent: submissions.poolSharePercent,
        verificationDay: submissions.verificationDay,
        status: submissions.status,
        fraudReason: submissions.fraudReason,
        reviewNotes: submissions.reviewNotes,
        finalizedAt: submissions.finalizedAt,
        createdAt: submissions.createdAt,
      })
      .from(submissions)
      .innerJoin(campaigns, eq(submissions.campaignId, campaigns.id))
      .where(eq(submissions.clipperId, userId))
      .orderBy(desc(submissions.createdAt));

    const subIds = rows.map((r) => r.id);
    const snapshotsBySub = new Map<number, (typeof verificationSnapshots.$inferSelect)[]>();
    if (subIds.length > 0) {
      const snapRows = await db
        .select()
        .from(verificationSnapshots)
        .where(inArray(verificationSnapshots.submissionId, subIds))
        .orderBy(verificationSnapshots.dayNumber, verificationSnapshots.recordedAt);
      for (const s of snapRows) {
        const list = snapshotsBySub.get(s.submissionId) ?? [];
        list.push(s);
        snapshotsBySub.set(s.submissionId, list);
      }
    }

    res.json({
      submissions: rows.map((r) => ({
        ...r,
        snapshots: snapshotsBySub.get(r.id) ?? [],
      })),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load submissions');
  }
});

app.post('/api/clipper/submissions', requireAuth, requireRole('clipper', 'admin'), async (req: AuthRequest, res) => {
  const schema = z.object({
    campaignId: z.coerce.number().int().positive(),
    socialAccountId: z.union([z.coerce.number().int().positive(), z.null(), z.literal('')]).optional(),
    platform: z.enum(['instagram', 'youtube', 'tiktok', 'x']),
    videoUrl: safeUrlSchema,
    videoTitle: z.string().trim().min(3, 'Enter a short clip title').max(140),
    captionNotes: z.string().trim().max(600).optional().default(''),
    publishedDate: z.string().trim().min(8),
    reportedViews: z.coerce.number().int().min(0).max(500000000).default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  const canonicalUrl = canonicalizeVideoUrl(parsed.data.videoUrl);
  if (!canonicalUrl) {
    res.status(400).json({ error: 'Enter a valid http(s) video URL.' });
    return;
  }

  try {
    const user = req.appUser!;
    const txOut = await db.transaction(async (tx) => {
      const [camp] = await tx
        .select()
        .from(campaigns)
        .where(eq(campaigns.id, parsed.data.campaignId))
        .for('update')
        .limit(1);
      if (!camp || camp.status !== 'published') {
        throw new Error('SUB_BAD_CAMPAIGN:This campaign is not accepting submissions right now.');
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      if (camp.endDate && camp.endDate < todayIso) {
        throw new Error('SUB_BAD_CAMPAIGN:This campaign has ended and is no longer accepting submissions.');
      }

      if (Number(camp.spentAmount) >= Number(camp.totalBudget)) {
        throw new Error('SUB_BAD_CAMPAIGN:This campaign budget is fully exhausted.');
      }

      if (!camp.allowedPlatforms.includes(parsed.data.platform)) {
        throw new Error(`SUB_BAD_CAMPAIGN:Platform "${parsed.data.platform}" is not eligible for this campaign.`);
      }

      const joinedRows = await tx
        .select()
        .from(campaignApplications)
        .where(
          and(
            eq(campaignApplications.campaignId, camp.id),
            eq(campaignApplications.clipperId, user.id),
            eq(campaignApplications.status, 'joined'),
          ),
        )
        .limit(1);

      if (joinedRows.length === 0) {
        throw new Error('SUB_NOT_JOINED');
      }

      let validSocialId: number | null = null;
      if (parsed.data.socialAccountId) {
        const [sa] = await tx
          .select()
          .from(socialAccounts)
          .where(
            and(
              eq(socialAccounts.id, Number(parsed.data.socialAccountId)),
              eq(socialAccounts.userId, user.id),
            ),
          )
          .limit(1);
        if (!sa) {
          throw new Error('SUB_BAD_SOCIAL');
        }
        validSocialId = sa.id;
      }

      const existingSubs = await tx
        .select({ id: submissions.id, videoUrl: submissions.videoUrl })
        .from(submissions)
        .where(eq(submissions.campaignId, camp.id));
      const dup = findDuplicateSubmissionByCanonicalUrl(canonicalUrl, existingSubs);
      if (dup) {
        throw new Error('SUB_DUPLICATE_URL');
      }

      const [created] = await tx
        .insert(submissions)
        .values({
          campaignId: camp.id,
          clipperId: user.id,
          socialAccountId: validSocialId,
          platform: parsed.data.platform,
          videoUrl: canonicalUrl,
          videoTitle: parsed.data.videoTitle,
          captionNotes: parsed.data.captionNotes,
          publishedDate: parsed.data.publishedDate,
          currency: camp.currency,
          reportedViews: parsed.data.reportedViews,
          currentTrackedViews: parsed.data.reportedViews,
          status: 'submitted',
          verificationDay: 0,
        })
        .returning();

      return { created, camp };
    });

    await notifyUser({
      userId: txOut.camp.brandId,
      title: 'New clip submitted',
      body: `"${txOut.created.videoTitle}" was submitted to ${txOut.camp.title}.`,
      category: 'submission',
      linkRoute: 'submissions',
    });

    await writeAuditLog({
      actor: user,
      action: 'submission.created',
      entityType: 'submission',
      entityId: txOut.created.id,
      metadata: { campaignId: txOut.camp.id, platform: txOut.created.platform, canonicalUrl },
    });

    res.status(201).json({ submission: txOut.created });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message.startsWith('SUB_BAD_CAMPAIGN:')) {
        res.status(400).json({ error: error.message.slice('SUB_BAD_CAMPAIGN:'.length) });
        return;
      }
      if (error.message === 'SUB_NOT_JOINED') {
        res.status(403).json({ error: 'Please join the campaign before submitting a video URL.' });
        return;
      }
      if (error.message === 'SUB_BAD_SOCIAL') {
        res.status(400).json({ error: 'Selected social account not found.' });
        return;
      }
      if (error.message === 'SUB_DUPLICATE_URL') {
        res.status(409).json({ error: 'This video URL has already been submitted to this campaign.' });
        return;
      }
    }
    const pgCode = (error as { code?: string; cause?: { code?: string } } | null)?.code
      ?? (error as { cause?: { code?: string } } | null)?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'This video URL has already been submitted to this campaign.' });
      return;
    }
    handleDbError(res, error, 'Failed to submit clip URL');
  }
});

app.get('/api/clipper/wallet', requireAuth, requireRole('clipper', 'admin'), async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const [walletInr, walletUsd, transactions, withdrawals, payments, settings] = await Promise.all([
      getWalletSummary(userId, 'INR'),
      getWalletSummary(userId, 'USD'),
      getLatestTransactions(userId, 100),
      db
        .select()
        .from(withdrawalRequests)
        .where(eq(withdrawalRequests.userId, userId))
        .orderBy(desc(withdrawalRequests.createdAt)),
      db
        .select()
        .from(paymentRecords)
        .where(eq(paymentRecords.userId, userId))
        .orderBy(desc(paymentRecords.paidAt)),
      getPlatformSettings(),
    ]);

    res.json({
      walletInr,
      walletUsd,
      transactions,
      withdrawals,
      payments,
      minWithdrawalInr: Number(settings?.minWithdrawalInr ?? 500),
      minWithdrawalUsd: Number(settings?.minWithdrawalUsd ?? 10),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load wallet');
  }
});

app.post('/api/clipper/withdrawals', requireAuth, requireRole('clipper', 'admin'), async (req: AuthRequest, res) => {
  const schema = z.object({
    currency: z.enum(['INR', 'USD']),
    amount: z.coerce.number().positive('Enter a valid withdrawal amount'),
    payoutMethod: z.enum(['upi', 'bank_transfer']),
    upiId: z.string().trim().max(100).optional(),
    bankAccountName: z.string().trim().max(120).optional(),
    bankAccountNumber: z.string().trim().max(40).optional(),
    bankIfsc: z.string().trim().max(20).optional(),
    bankName: z.string().trim().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  if (parsed.data.payoutMethod === 'upi' && (!parsed.data.upiId || !parsed.data.upiId.includes('@'))) {
    res.status(400).json({ error: 'Enter a valid UPI ID (e.g., name@okaxis).' });
    return;
  }
  if (
    parsed.data.payoutMethod === 'bank_transfer' &&
    (!parsed.data.bankAccountName || !parsed.data.bankAccountNumber || !parsed.data.bankIfsc)
  ) {
    res.status(400).json({ error: 'Account holder name, account number, and IFSC code are required.' });
    return;
  }

  try {
    const user = req.appUser!;
    const settings = await getPlatformSettings();
    const minAmount =
      parsed.data.currency === 'INR'
        ? Number(settings?.minWithdrawalInr ?? 500)
        : Number(settings?.minWithdrawalUsd ?? 10);

    const reqAmount = Math.round(parsed.data.amount * 100) / 100;
    if (reqAmount < minAmount) {
      res.status(400).json({
        error: `Minimum withdrawal in ${parsed.data.currency} is ${parsed.data.currency === 'INR' ? '₹' : '$'}${minAmount}.`,
      });
      return;
    }

    const result = await db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');
      const balance = await getUserLedgerBalance(tx, user.id, parsed.data.currency);
      if (reqAmount > balance) {
        throw new Error('INSUFFICIENT_BALANCE');
      }

      const [withdrawal] = await tx
        .insert(withdrawalRequests)
        .values({
          userId: user.id,
          currency: parsed.data.currency,
          amount: reqAmount.toFixed(2),
          payoutMethod: parsed.data.payoutMethod,
          destinationDetails:
            parsed.data.payoutMethod === 'upi'
              ? { upiId: parsed.data.upiId }
              : {
                  bankAccountName: parsed.data.bankAccountName,
                  bankAccountNumber: parsed.data.bankAccountNumber,
                  bankIfsc: parsed.data.bankIfsc?.toUpperCase(),
                  bankName: parsed.data.bankName ?? '',
                },
          status: 'pending',
        })
        .returning();

      const nextBalance = Math.round((balance - reqAmount) * 100) / 100;
      await tx.insert(walletTransactions).values({
        userId: user.id,
        currency: parsed.data.currency,
        txType: 'withdrawal_hold',
        amount: (-reqAmount).toFixed(2),
        balanceAfter: nextBalance.toFixed(2),
        withdrawalId: withdrawal.id,
        referenceNote: `Withdrawal request #${withdrawal.id} via ${parsed.data.payoutMethod === 'upi' ? 'UPI' : 'Bank Transfer'}`,
        createdById: user.id,
      });

      return withdrawal;
    });

    await writeAuditLog({
      actor: user,
      action: 'withdrawal.requested',
      entityType: 'withdrawal',
      entityId: result.id,
      metadata: { currency: result.currency, amount: result.amount, method: result.payoutMethod },
    });

    await notifyUser({
      userId: user.id,
      title: 'Withdrawal request submitted',
      body: `${result.currency} ${result.amount} has been held for manual review and payout.`,
      category: 'wallet',
      linkRoute: 'wallet',
    });

    res.status(201).json({ withdrawal: result });
  } catch (error) {
    if (error instanceof Error && error.message === 'INSUFFICIENT_BALANCE') {
      res.status(400).json({ error: 'Insufficient verified balance in the selected currency.' });
      return;
    }
    handleDbError(res, error, 'Failed to submit withdrawal request');
  }
});

// ==================== BRAND ROUTES ====================

app.get('/api/brand/overview', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  try {
    const isAdmin = req.appUser!.role === 'admin';
    const brandCampaigns = await db
      .select()
      .from(campaigns)
      .where(isAdmin ? undefined : eq(campaigns.brandId, req.appUser!.id))
      .orderBy(desc(campaigns.createdAt));

    const ids = brandCampaigns.map((c) => c.id);
    const brandSubs =
      ids.length > 0
        ? await db
            .select()
            .from(submissions)
            .where(inArray(submissions.campaignId, ids))
            .orderBy(desc(submissions.createdAt))
        : [];

    const totalBudgetInr = brandCampaigns
      .filter((c) => c.currency === 'INR')
      .reduce((a, b) => a + Number(b.totalBudget), 0);
    const spentInr = brandCampaigns
      .filter((c) => c.currency === 'INR')
      .reduce((a, b) => a + Number(b.spentAmount), 0);
    const totalBudgetUsd = brandCampaigns
      .filter((c) => c.currency === 'USD')
      .reduce((a, b) => a + Number(b.totalBudget), 0);
    const spentUsd = brandCampaigns
      .filter((c) => c.currency === 'USD')
      .reduce((a, b) => a + Number(b.spentAmount), 0);

    const verifiedViews = brandSubs.reduce((a, s) => a + Number(s.finalEligibleViews || 0), 0);
    const trackedViews = brandSubs.reduce((a, s) => a + Number(s.currentTrackedViews || 0), 0);

    res.json({
      stats: {
        totalCampaigns: brandCampaigns.length,
        liveCampaigns: brandCampaigns.filter((c) => c.status === 'published').length,
        pendingApproval: brandCampaigns.filter((c) => c.status === 'pending_approval').length,
        totalSubmissions: brandSubs.length,
        verifiedViews,
        trackedViews,
        totalBudgetInr,
        spentInr,
        totalBudgetUsd,
        spentUsd,
      },
      campaigns: brandCampaigns,
      recentSubmissions: brandSubs.slice(0, 8),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load brand dashboard');
  }
});

app.get('/api/brand/campaigns', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  try {
    const isAdmin = req.appUser!.role === 'admin';
    const rows = await db
      .select()
      .from(campaigns)
      .where(isAdmin ? undefined : eq(campaigns.brandId, req.appUser!.id))
      .orderBy(desc(campaigns.createdAt));

    const ids = rows.map((c) => c.id);
    const assetsMap = new Map<number, (typeof campaignAssets.$inferSelect)[]>();
    const subsMap = new Map<number, number>();
    const appsMap = new Map<number, number>();

    if (ids.length > 0) {
      const aRows = await db.select().from(campaignAssets).where(inArray(campaignAssets.campaignId, ids));
      for (const a of aRows) {
        const list = assetsMap.get(a.campaignId) ?? [];
        list.push(a);
        assetsMap.set(a.campaignId, list);
      }
      const sRows = await db
        .select({ campaignId: submissions.campaignId, total: count() })
        .from(submissions)
        .where(inArray(submissions.campaignId, ids))
        .groupBy(submissions.campaignId);
      for (const s of sRows) subsMap.set(s.campaignId, s.total);

      const appRows = await db
        .select({ campaignId: campaignApplications.campaignId, total: count() })
        .from(campaignApplications)
        .where(inArray(campaignApplications.campaignId, ids))
        .groupBy(campaignApplications.campaignId);
      for (const r of appRows) appsMap.set(r.campaignId, r.total);
    }

    res.json({
      campaigns: rows.map((c) => ({
        ...c,
        assets: assetsMap.get(c.id) ?? [],
        assetCount: (assetsMap.get(c.id) ?? []).length,
        submissionCount: subsMap.get(c.id) ?? 0,
        clipperCount: appsMap.get(c.id) ?? 0,
      })),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load brand campaigns');
  }
});

app.post('/api/brand/campaigns', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  const parsed = campaignPayloadSchema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const user = req.appUser!;
    const data = parsed.data;
    const isAdmin = user.role === 'admin';
    const initialStatus = isAdmin
      ? data.submitForApproval === false
        ? 'draft'
        : 'published'
      : data.submitForApproval
        ? 'pending_approval'
        : 'draft';

    const isViewPay = data.campaignType === 'view_pay';
    const [created] = await db
      .insert(campaigns)
      .values({
        slug: slugify(data.title),
        brandId: user.id,
        title: data.title,
        brandDisplayName: data.brandDisplayName || user.companyName || user.displayName || 'TESRACT Brand',
        category: data.category,
        summary: data.summary,
        description: data.description,
        rules: data.rules,
        prohibitedRules: data.prohibitedRules,
        allowedPlatforms: data.allowedPlatforms,
        campaignType: data.campaignType,
        currency: data.currency,
        viewRateUnit: isViewPay ? (data.viewRateUnit || 1000) : 1000,
        cpmRate: isViewPay ? Number(data.cpmRate || 0).toFixed(2) : '0.00',
        totalBudget: data.totalBudget.toFixed(2),
        spentAmount: '0.00',
        minViewsThreshold: isViewPay ? (data.minViewsThreshold ?? 0) : 0,
        maxPayoutPerClip:
          isViewPay && data.maxPayoutPerClip !== null && data.maxPayoutPerClip !== undefined && data.maxPayoutPerClip !== ''
            ? Number(data.maxPayoutPerClip).toFixed(2)
            : null,
        poolAllocationMethod: isViewPay ? 'unconfigured' : data.poolAllocationMethod,
        poolRewardTiers:
          !isViewPay && data.poolAllocationMethod === 'rank_based'
            ? [...data.poolRewardTiers].sort((a, b) => a.rank - b.rank)
            : [],
        poolIndividualCap:
          !isViewPay && data.poolIndividualCap !== null && data.poolIndividualCap !== undefined && data.poolIndividualCap !== ''
            ? Number(data.poolIndividualCap).toFixed(2)
            : null,
        poolMinViewsPerClipper: !isViewPay ? (data.poolMinViewsPerClipper ?? 0) : 0,
        poolDistributionStatus: 'open',
        paymentTypeNeedsReview: false,
        paymentTypeReviewNote: '',
        verificationWindowDays: data.verificationWindowDays,
        startDate: data.startDate,
        endDate: data.endDate,
        coverImageKey: data.coverImageKey,
        featured: isAdmin ? Boolean(data.featured) : false,
        status: initialStatus,
      })
      .returning();

    await writeAuditLog({
      actor: user,
      action: 'campaign.created',
      entityType: 'campaign',
      entityId: created.id,
      metadata: {
        title: created.title,
        status: created.status,
        campaignType: created.campaignType,
        currency: created.currency,
        budget: created.totalBudget,
      },
    });

    res.status(201).json({ campaign: created });
  } catch (error) {
    handleDbError(res, error, 'Failed to create campaign');
  }
});

app.patch('/api/brand/campaigns/:id', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  const parsed = campaignBaseSchema.partial().safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    const isAdmin = req.appUser!.role === 'admin';
    if (!isAdmin && existing.brandId !== req.appUser!.id) {
      res.status(403).json({ error: 'You do not have permission to edit this campaign.' });
      return;
    }
    if (!isAdmin && !['draft', 'rejected', 'pending_approval'].includes(existing.status)) {
      res.status(400).json({
        error: 'Live or completed campaigns cannot be edited directly. Contact admin to pause or update terms.',
      });
      return;
    }

    const d = parsed.data;
    const nextStart = d.startDate ?? existing.startDate;
    const nextEnd = d.endDate ?? existing.endDate;
    if (nextEnd < nextStart) {
      res.status(400).json({ error: 'End date must be on or after the start date.' });
      return;
    }
    const spent = Number(existing.spentAmount);
    if (d.totalBudget !== undefined && d.totalBudget < spent) {
      res.status(400).json({ error: `Budget cannot be lower than already spent amount (${spent}).` });
      return;
    }

    const nextType = d.campaignType ?? existing.campaignType;
    const isViewPay = nextType === 'view_pay';
    const [updated] = await db
      .update(campaigns)
      .set({
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.brandDisplayName !== undefined ? { brandDisplayName: d.brandDisplayName } : {}),
        ...(d.category !== undefined ? { category: d.category } : {}),
        ...(d.summary !== undefined ? { summary: d.summary } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.rules !== undefined ? { rules: d.rules } : {}),
        ...(d.prohibitedRules !== undefined ? { prohibitedRules: d.prohibitedRules } : {}),
        ...(d.allowedPlatforms !== undefined ? { allowedPlatforms: d.allowedPlatforms } : {}),
        ...(d.campaignType !== undefined ? { campaignType: d.campaignType } : {}),
        ...(d.currency !== undefined ? { currency: d.currency } : {}),
        ...(isViewPay
          ? {
              ...(d.viewRateUnit !== undefined ? { viewRateUnit: d.viewRateUnit } : {}),
              ...(d.cpmRate !== undefined && d.cpmRate !== null && d.cpmRate !== ''
                ? { cpmRate: Number(d.cpmRate).toFixed(2) }
                : {}),
              ...(d.minViewsThreshold !== undefined ? { minViewsThreshold: d.minViewsThreshold } : {}),
              ...(d.maxPayoutPerClip !== undefined
                ? {
                    maxPayoutPerClip:
                      d.maxPayoutPerClip === null || d.maxPayoutPerClip === ''
                        ? null
                        : Number(d.maxPayoutPerClip).toFixed(2),
                  }
                : {}),
              poolAllocationMethod: 'unconfigured',
              poolRewardTiers: [],
              poolIndividualCap: null,
              poolMinViewsPerClipper: 0,
            }
          : {
              cpmRate: '0.00',
              maxPayoutPerClip: null,
              ...(d.poolAllocationMethod !== undefined ? { poolAllocationMethod: d.poolAllocationMethod } : {}),
              ...(d.poolRewardTiers !== undefined
                ? { poolRewardTiers: [...d.poolRewardTiers].sort((a, b) => a.rank - b.rank) }
                : {}),
              ...(d.poolIndividualCap !== undefined
                ? {
                    poolIndividualCap:
                      d.poolIndividualCap === null || d.poolIndividualCap === ''
                        ? null
                        : Number(d.poolIndividualCap).toFixed(2),
                  }
                : {}),
              ...(d.poolMinViewsPerClipper !== undefined
                ? { poolMinViewsPerClipper: d.poolMinViewsPerClipper }
                : {}),
            }),
        ...(d.totalBudget !== undefined ? { totalBudget: d.totalBudget.toFixed(2) } : {}),
        ...(d.verificationWindowDays !== undefined ? { verificationWindowDays: d.verificationWindowDays } : {}),
        ...(d.startDate !== undefined ? { startDate: d.startDate } : {}),
        ...(d.endDate !== undefined ? { endDate: d.endDate } : {}),
        ...(d.coverImageKey !== undefined ? { coverImageKey: d.coverImageKey } : {}),
        ...(isAdmin && d.featured !== undefined ? { featured: d.featured } : {}),
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    res.json({ campaign: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to update campaign');
  }
});

app.post('/api/brand/campaigns/:id/submit', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    if (req.appUser!.role !== 'admin' && existing.brandId !== req.appUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (!['draft', 'rejected'].includes(existing.status)) {
      res.status(400).json({ error: 'Only draft or rejected campaigns can be submitted for approval.' });
      return;
    }
    const [updated] = await db
      .update(campaigns)
      .set({ status: 'pending_approval', updatedAt: new Date() })
      .where(eq(campaigns.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.submitted_for_approval',
      entityType: 'campaign',
      entityId: id,
    });

    res.json({ campaign: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to submit campaign for approval');
  }
});

// Brand requests deletion of their own campaign (permanently deleted only after Admin approval)
app.post('/api/brand/campaigns/:id/request-delete', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  const schema = z.object({
    reason: z.string().trim().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    if (req.appUser!.role !== 'admin' && existing.brandId !== req.appUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (existing.deletionRequested) {
      res.json({ campaign: existing, alreadyRequested: true });
      return;
    }

    const [updated] = await db
      .update(campaigns)
      .set({
        deletionRequested: true,
        deletionReason: parsed.data.reason,
        deletionRequestedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    const admins = await db.select({ id: users.id }).from(users).where(eq(users.role, 'admin'));
    for (const admin of admins) {
      await notifyUser({
        userId: admin.id,
        title: 'Campaign deletion requested',
        body: `"${existing.title}" has been requested for deletion.${parsed.data.reason ? ` Reason: ${parsed.data.reason}` : ''}`,
        category: 'campaign',
        linkRoute: 'campaigns',
      });
    }

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.deletion_requested',
      entityType: 'campaign',
      entityId: id,
      metadata: { reason: parsed.data.reason },
    });

    res.json({ campaign: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to request campaign deletion');
  }
});

// Brand cancels a pending deletion request
app.post('/api/brand/campaigns/:id/cancel-delete', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    if (req.appUser!.role !== 'admin' && existing.brandId !== req.appUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const [updated] = await db
      .update(campaigns)
      .set({
        deletionRequested: false,
        deletionReason: '',
        deletionRequestedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.deletion_cancelled',
      entityType: 'campaign',
      entityId: id,
    });

    res.json({ campaign: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to cancel deletion request');
  }
});

// Add external link asset to campaign
app.post('/api/brand/campaigns/:id/assets/link', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  const schema = z.object({
    label: z.string().trim().min(2).max(160),
    provider: z.string().trim().min(2).max(60).default('External Cloud'),
    externalUrl: safeUrlSchema,
    assetCategory: z.enum(['reference', 'source_footage']).default('source_footage'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [camp] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    if (req.appUser!.role !== 'admin' && camp.brandId !== req.appUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const assetAccess = canModifyCampaignAssets(req.appUser!.role, camp.status);
    if (!assetAccess.allowed) {
      res.status(409).json({ error: assetAccess.reason });
      return;
    }
    const [created] = await db
      .insert(campaignAssets)
      .values({
        campaignId: id,
        assetType: 'external_link',
        assetCategory: parsed.data.assetCategory,
        label: parsed.data.label,
        provider: parsed.data.provider,
        externalUrl: parsed.data.externalUrl,
      })
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'asset.link_added',
      entityType: 'campaign_asset',
      entityId: created.id,
      metadata: {
        campaignId: id,
        campaignStatus: camp.status,
        label: created.label,
        provider: created.provider,
        assetCategory: created.assetCategory,
      },
    });

    res.status(201).json({ asset: created });
  } catch (error) {
    handleDbError(res, error, 'Failed to add footage link');
  }
});

// Upload actual file asset to campaign (validate campaign existence, ownership & status BEFORE Multer runs)
app.post(
  '/api/brand/campaigns/:id/assets/upload',
  requireAuth,
  requireRole('brand', 'admin'),
  async (req: AuthRequest & { targetCampaign?: typeof campaigns.$inferSelect }, res, next) => {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid campaign ID' });
      return;
    }
    try {
      const [camp] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
      if (!camp) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
      }
      if (req.appUser!.role !== 'admin' && camp.brandId !== req.appUser!.id) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const assetAccess = canModifyCampaignAssets(req.appUser!.role, camp.status);
      if (!assetAccess.allowed) {
        res.status(409).json({ error: assetAccess.reason });
        return;
      }
      req.targetCampaign = camp;
      next();
    } catch (error) {
      handleDbError(res, error, 'Failed to validate campaign before upload');
    }
  },
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        safeUnlinkUpload(req.file?.filename);
        res.status(400).json({ error: err.message || 'File upload failed' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest & { targetCampaign?: typeof campaigns.$inferSelect }, res) => {
    const id = parseId(req.params['id']);
    const file = req.file;
    const camp = req.targetCampaign;
    if (!id || !file || !camp) {
      safeUnlinkUpload(file?.filename);
      res.status(400).json({ error: 'Campaign ID and file are required.' });
      return;
    }
    const uploadCheck = isAllowedCampaignAssetUpload(file.originalname, file.mimetype);
    if (!uploadCheck.allowed) {
      safeUnlinkUpload(file.filename);
      res.status(400).json({ error: uploadCheck.reason || 'Unsupported file type.' });
      return;
    }
    try {
      const label = String(req.body['label'] ?? file.originalname).trim().slice(0, 160) || file.originalname;
      const assetCategory =
        req.body['assetCategory'] === 'reference' ? 'reference' : 'source_footage';
      const [created] = await db
        .insert(campaignAssets)
        .values({
          campaignId: id,
          assetType: 'upload',
          assetCategory,
          label,
          provider: 'TESRACT Storage',
          storageKey: file.filename,
          originalFilename: file.originalname,
          mimeType: normalizeMimeType(file.mimetype),
          fileSizeBytes: file.size,
        })
        .returning();

      await writeAuditLog({
        actor: req.appUser,
        action: 'asset.uploaded',
        entityType: 'campaign_asset',
        entityId: created.id,
        metadata: {
          campaignId: id,
          campaignStatus: camp.status,
          filename: file.originalname,
          mimeType: normalizeMimeType(file.mimetype),
          size: file.size,
        },
      });

      res.status(201).json({ asset: created });
    } catch (error) {
      safeUnlinkUpload(file.filename);
      handleDbError(res, error, 'Failed to save uploaded file');
    }
  },
);

app.delete('/api/brand/campaigns/:id/assets/:assetId', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  const assetId = parseId(req.params['assetId']);
  if (!id || !assetId) {
    res.status(400).json({ error: 'Invalid ID' });
    return;
  }
  try {
    const [camp] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    if (req.appUser!.role !== 'admin' && camp.brandId !== req.appUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const assetAccess = canModifyCampaignAssets(req.appUser!.role, camp.status);
    if (!assetAccess.allowed) {
      res.status(409).json({ error: assetAccess.reason });
      return;
    }
    const [deleted] = await db
      .delete(campaignAssets)
      .where(and(eq(campaignAssets.id, assetId), eq(campaignAssets.campaignId, id)))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }
    if (deleted.assetType === 'upload' && deleted.storageKey) {
      safeUnlinkUpload(deleted.storageKey);
    }
    await writeAuditLog({
      actor: req.appUser,
      action: 'asset.deleted',
      entityType: 'campaign_asset',
      entityId: deleted.id,
      metadata: {
        campaignId: id,
        campaignStatus: camp.status,
        label: deleted.label,
        assetType: deleted.assetType,
        assetCategory: deleted.assetCategory,
      },
    });
    res.json({ ok: true });
  } catch (error) {
    handleDbError(res, error, 'Failed to delete asset');
  }
});

app.get('/api/brand/submissions', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  try {
    const isAdmin = req.appUser!.role === 'admin';
    const rows = await db
      .select({
        id: submissions.id,
        campaignId: submissions.campaignId,
        campaignTitle: campaigns.title,
        campaignType: campaigns.campaignType,
        viewRateUnit: campaigns.viewRateUnit,
        poolAllocationMethod: campaigns.poolAllocationMethod,
        campaignCpm: campaigns.cpmRate,
        clipperName: users.displayName,
        platform: submissions.platform,
        videoUrl: submissions.videoUrl,
        videoTitle: submissions.videoTitle,
        publishedDate: submissions.publishedDate,
        currency: submissions.currency,
        reportedViews: submissions.reportedViews,
        currentTrackedViews: submissions.currentTrackedViews,
        finalEligibleViews: submissions.finalEligibleViews,
        calculatedEarnings: submissions.calculatedEarnings,
        payoutModel: submissions.payoutModel,
        poolRank: submissions.poolRank,
        poolSharePercent: submissions.poolSharePercent,
        verificationDay: submissions.verificationDay,
        status: submissions.status,
        reviewNotes: submissions.reviewNotes,
        createdAt: submissions.createdAt,
      })
      .from(submissions)
      .innerJoin(campaigns, eq(submissions.campaignId, campaigns.id))
      .innerJoin(users, eq(submissions.clipperId, users.id))
      .where(isAdmin ? undefined : eq(campaigns.brandId, req.appUser!.id))
      .orderBy(desc(submissions.createdAt));
    res.json({ submissions: rows });
  } catch (error) {
    handleDbError(res, error, 'Failed to load brand submissions');
  }
});

// ==================== ADMIN ROUTES ====================

app.get('/api/admin/overview', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    await ensureSeeded();
    const todayIso = new Date().toISOString().slice(0, 10);
    const [
      userCountsRows,
      campaignCountsRows,
      pendingChangeRequestsRow,
      submissionStatsRows,
      withdrawalStatsRows,
      openTickets,
      assetsCount,
      paymentTotalsRows,
      walletTotalsRows,
      recentLogs,
    ] = await Promise.all([
      db
        .select({
          brandsCount: sql<number>`COUNT(*) FILTER (WHERE ${users.role} = 'brand')::int`,
          clippersCount: sql<number>`COUNT(*) FILTER (WHERE ${users.role} = 'clipper')::int`,
          adminsCount: sql<number>`COUNT(*) FILTER (WHERE ${users.role} = 'admin')::int`,
        })
        .from(users),
      db
        .select({
          campaignsCount: sql<number>`COUNT(*)::int`,
          pendingCampaigns: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.status} = 'pending_approval')::int`,
          liveCampaigns: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.status} = 'published')::int`,
          activeCampaigns: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.status} = 'published' AND ${campaigns.endDate} >= ${todayIso})::int`,
          pausedCampaigns: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.status} = 'paused')::int`,
          archivedCampaigns: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.status} = 'archived')::int`,
          deleteRequestsCount: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.deletionRequested} = true)::int`,
          paymentReviewCount: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.paymentTypeNeedsReview} = true)::int`,
          viewTypeCampaignsCount: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.campaignType} = 'view_pay')::int`,
          poolTypeCampaignsCount: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.campaignType} = 'pool')::int`,
          openPoolCampaignsCount: sql<number>`COUNT(*) FILTER (WHERE ${campaigns.campaignType} = 'pool' AND ${campaigns.poolDistributionStatus} = 'open')::int`,
        })
        .from(campaigns),
      db.select({ total: count() }).from(campaignChangeRequests).where(eq(campaignChangeRequests.status, 'pending')),
      db
        .select({
          pendingSubs: sql<number>`COUNT(*) FILTER (WHERE ${submissions.status} IN ('submitted', 'in_verification'))::int`,
          unverifiedNewSubs: sql<number>`COUNT(*) FILTER (WHERE ${submissions.status} = 'submitted')::int`,
          inVerificationSubs: sql<number>`COUNT(*) FILTER (WHERE ${submissions.status} = 'in_verification')::int`,
          flaggedSubs: sql<number>`COUNT(*) FILTER (WHERE ${submissions.status} = 'flagged')::int`,
          verifiedSubs: sql<number>`COUNT(*) FILTER (WHERE ${submissions.status} IN ('verified', 'paid'))::int`,
          verifiedViews: sql<string>`COALESCE(SUM(${submissions.finalEligibleViews}) FILTER (WHERE ${submissions.status} IN ('verified', 'paid')), 0)`,
        })
        .from(submissions),
      db
        .select({
          pendingWithdrawals: sql<number>`COUNT(*) FILTER (WHERE ${withdrawalRequests.status} IN ('pending', 'approved', 'processing'))::int`,
          awaitingApprovalWithdrawals: sql<number>`COUNT(*) FILTER (WHERE ${withdrawalRequests.status} = 'pending')::int`,
          pendingWithdrawalAmountInr: sql<string>`COALESCE(SUM(${withdrawalRequests.amount}) FILTER (WHERE ${withdrawalRequests.currency} = 'INR' AND ${withdrawalRequests.status} IN ('pending', 'approved', 'processing')), 0)`,
          pendingWithdrawalAmountUsd: sql<string>`COALESCE(SUM(${withdrawalRequests.amount}) FILTER (WHERE ${withdrawalRequests.currency} = 'USD' AND ${withdrawalRequests.status} IN ('pending', 'approved', 'processing')), 0)`,
        })
        .from(withdrawalRequests),
      db.select({ total: count() }).from(supportTickets).where(inArray(supportTickets.status, ['open', 'in_progress'])),
      db.select({ total: count() }).from(campaignAssets),
      db
        .select({
          totalPaidInr: sql<string>`COALESCE(SUM(${paymentRecords.paidAmount}) FILTER (WHERE ${paymentRecords.currency} = 'INR'), 0)`,
          totalPaidUsd: sql<string>`COALESCE(SUM(${paymentRecords.paidAmount}) FILTER (WHERE ${paymentRecords.currency} = 'USD'), 0)`,
        })
        .from(paymentRecords),
      db
        .select({
          totalEligibleInr: sql<string>`COALESCE(SUM(${walletTransactions.amount}) FILTER (WHERE ${walletTransactions.txType} = 'earning_credit' AND ${walletTransactions.currency} = 'INR'), 0)`,
          totalEligibleUsd: sql<string>`COALESCE(SUM(${walletTransactions.amount}) FILTER (WHERE ${walletTransactions.txType} = 'earning_credit' AND ${walletTransactions.currency} = 'USD'), 0)`,
          walletLiabilityInr: sql<string>`COALESCE(SUM(${walletTransactions.amount}) FILTER (WHERE ${walletTransactions.currency} = 'INR'), 0)`,
          walletLiabilityUsd: sql<string>`COALESCE(SUM(${walletTransactions.amount}) FILTER (WHERE ${walletTransactions.currency} = 'USD'), 0)`,
        })
        .from(walletTransactions),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(10),
    ]);

    const uc = userCountsRows[0];
    const cc = campaignCountsRows[0];
    const ss = submissionStatsRows[0];
    const ws = withdrawalStatsRows[0];
    const pt = paymentTotalsRows[0];
    const wt = walletTotalsRows[0];

    res.json({
      stats: {
        brandsCount: Number(uc?.brandsCount ?? 0),
        clippersCount: Number(uc?.clippersCount ?? 0),
        adminsCount: Number(uc?.adminsCount ?? 0),
        campaignsCount: Number(cc?.campaignsCount ?? 0),
        pendingCampaigns: Number(cc?.pendingCampaigns ?? 0),
        liveCampaigns: Number(cc?.liveCampaigns ?? 0),
        activeCampaigns: Number(cc?.activeCampaigns ?? 0),
        pausedCampaigns: Number(cc?.pausedCampaigns ?? 0),
        archivedCampaigns: Number(cc?.archivedCampaigns ?? 0),
        deleteRequestsCount: Number(cc?.deleteRequestsCount ?? 0),
        pendingChangeRequests: pendingChangeRequestsRow[0]?.total ?? 0,
        paymentReviewCount: Number(cc?.paymentReviewCount ?? 0),
        viewTypeCampaignsCount: Number(cc?.viewTypeCampaignsCount ?? 0),
        poolTypeCampaignsCount: Number(cc?.poolTypeCampaignsCount ?? 0),
        openPoolCampaignsCount: Number(cc?.openPoolCampaignsCount ?? 0),
        pendingSubs: Number(ss?.pendingSubs ?? 0),
        unverifiedNewSubs: Number(ss?.unverifiedNewSubs ?? 0),
        inVerificationSubs: Number(ss?.inVerificationSubs ?? 0),
        flaggedSubs: Number(ss?.flaggedSubs ?? 0),
        verifiedSubs: Number(ss?.verifiedSubs ?? 0),
        pendingWithdrawals: Number(ws?.pendingWithdrawals ?? 0),
        awaitingApprovalWithdrawals: Number(ws?.awaitingApprovalWithdrawals ?? 0),
        openTickets: openTickets[0]?.total ?? 0,
        assetsCount: assetsCount[0]?.total ?? 0,
        verifiedViews: Number(ss?.verifiedViews ?? 0),
        totalPaidInr: Number(pt?.totalPaidInr ?? 0),
        totalPaidUsd: Number(pt?.totalPaidUsd ?? 0),
        totalEligibleInr: Number(wt?.totalEligibleInr ?? 0),
        totalEligibleUsd: Number(wt?.totalEligibleUsd ?? 0),
        pendingWithdrawalAmountInr: Number(ws?.pendingWithdrawalAmountInr ?? 0),
        pendingWithdrawalAmountUsd: Number(ws?.pendingWithdrawalAmountUsd ?? 0),
        walletLiabilityInr: Number(wt?.walletLiabilityInr ?? 0),
        walletLiabilityUsd: Number(wt?.walletLiabilityUsd ?? 0),
      },
      recentLogs,
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load admin overview');
  }
});

// STRICTLY new Brand & Clipper account registrations only
app.get('/api/admin/activity', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const roleFilter = String(req.query['role'] ?? 'all').trim();
    const statusFilter = String(req.query['status'] ?? 'all').trim();
    const search = String(req.query['search'] ?? '').trim();

    const conditions = [inArray(users.role, ['brand', 'clipper'])];
    if (roleFilter === 'brand' || roleFilter === 'clipper') {
      conditions.push(eq(users.role, roleFilter));
    }
    if (statusFilter === 'active' || statusFilter === 'suspended') {
      conditions.push(eq(users.status, statusFilter));
    }
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(users.displayName, pattern),
          ilike(users.email, pattern),
          ilike(users.companyName, pattern),
        )!,
      );
    }

    const registrations = await db
      .select({
        id: users.id,
        displayName: users.displayName,
        companyName: users.companyName,
        email: users.email,
        role: users.role,
        status: users.status,
        onboardingComplete: users.onboardingComplete,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(and(...conditions))
      .orderBy(desc(users.createdAt))
      .limit(200);

    res.json({ registrations });
  } catch (error) {
    handleDbError(res, error, 'Failed to load account registration activity');
  }
});

app.get('/api/admin/assets', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: campaignAssets.id,
        campaignId: campaignAssets.campaignId,
        campaignTitle: campaigns.title,
        campaignStatus: campaigns.status,
        campaignType: campaigns.campaignType,
        brandId: campaigns.brandId,
        brandDisplayName: campaigns.brandDisplayName,
        brandName: users.displayName,
        brandCompanyName: users.companyName,
        brandEmail: users.email,
        assetType: campaignAssets.assetType,
        assetCategory: campaignAssets.assetCategory,
        label: campaignAssets.label,
        provider: campaignAssets.provider,
        externalUrl: campaignAssets.externalUrl,
        originalFilename: campaignAssets.originalFilename,
        mimeType: campaignAssets.mimeType,
        fileSizeBytes: campaignAssets.fileSizeBytes,
        downloadCount: campaignAssets.downloadCount,
        createdAt: campaignAssets.createdAt,
      })
      .from(campaignAssets)
      .innerJoin(campaigns, eq(campaignAssets.campaignId, campaigns.id))
      .innerJoin(users, eq(campaigns.brandId, users.id))
      .orderBy(desc(campaignAssets.createdAt));

    res.json({ assets: rows });
  } catch (error) {
    handleDbError(res, error, 'Failed to load platform assets');
  }
});

app.patch('/api/admin/campaigns/:id/assets/:assetId', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const campaignId = parseId(req.params['id']);
  const assetId = parseId(req.params['assetId']);
  if (!campaignId || !assetId) {
    res.status(400).json({ error: 'Invalid campaign or asset ID' });
    return;
  }
  const schema = z.object({
    label: z.string().trim().min(2).max(160).optional(),
    provider: z.string().trim().min(2).max(60).optional(),
    assetCategory: z.enum(['reference', 'source_footage']).optional(),
    externalUrl: safeUrlSchema.optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'No fields provided to update.' });
    return;
  }
  try {
    const [existing] = await db
      .select()
      .from(campaignAssets)
      .where(and(eq(campaignAssets.id, assetId), eq(campaignAssets.campaignId, campaignId)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Asset not found for this campaign.' });
      return;
    }
    if (existing.assetType !== 'external_link' && parsed.data.externalUrl !== undefined) {
      res.status(400).json({ error: 'External URL can only be updated on link-based assets.' });
      return;
    }
    const [updated] = await db
      .update(campaignAssets)
      .set(parsed.data)
      .where(eq(campaignAssets.id, assetId))
      .returning();

    const diff = computeCampaignFieldDiff(
      existing as unknown as Record<string, unknown>,
      parsed.data as unknown as Record<string, unknown>,
    );
    await writeAuditLog({
      actor: req.appUser,
      action: 'asset.updated',
      entityType: 'campaign_asset',
      entityId: assetId,
      metadata: { campaignId, changes: diff },
    });

    res.json({ asset: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to update campaign asset');
  }
});

app.get('/api/admin/ledger', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: walletTransactions.id,
        userId: walletTransactions.userId,
        userName: users.displayName,
        userEmail: users.email,
        userRole: users.role,
        currency: walletTransactions.currency,
        txType: walletTransactions.txType,
        amount: walletTransactions.amount,
        balanceAfter: walletTransactions.balanceAfter,
        submissionId: walletTransactions.submissionId,
        withdrawalId: walletTransactions.withdrawalId,
        referenceNote: walletTransactions.referenceNote,
        createdAt: walletTransactions.createdAt,
      })
      .from(walletTransactions)
      .innerJoin(users, eq(walletTransactions.userId, users.id))
      .orderBy(desc(walletTransactions.createdAt))
      .limit(500);

    const summary = {
      INR: { credited: 0, holds: 0, refunded: 0, adjustments: 0, netBalance: 0 },
      USD: { credited: 0, holds: 0, refunded: 0, adjustments: 0, netBalance: 0 },
    };

    const aggRows = await db
      .select({
        currency: walletTransactions.currency,
        txType: walletTransactions.txType,
        total: sql<string>`COALESCE(SUM(${walletTransactions.amount}), 0)`,
      })
      .from(walletTransactions)
      .groupBy(walletTransactions.currency, walletTransactions.txType);

    for (const r of aggRows) {
      const bucket = r.currency === 'USD' ? summary.USD : r.currency === 'INR' ? summary.INR : null;
      if (!bucket) continue;
      const amt = Number(r.total ?? 0);
      bucket.netBalance = Math.round((bucket.netBalance + amt) * 100) / 100;
      if (r.txType === 'earning_credit') bucket.credited = Math.round((bucket.credited + amt) * 100) / 100;
      else if (r.txType === 'withdrawal_hold' || r.txType === 'withdrawal_paid') bucket.holds = Math.round((bucket.holds + amt) * 100) / 100;
      else if (r.txType === 'withdrawal_refund') bucket.refunded = Math.round((bucket.refunded + amt) * 100) / 100;
      else if (r.txType === 'admin_adjustment') bucket.adjustments = Math.round((bucket.adjustments + amt) * 100) / 100;
    }

    res.json({ transactions: rows, summary });
  } catch (error) {
    handleDbError(res, error, 'Failed to load financial ledger');
  }
});

app.get('/api/admin/users', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const roleFilter = String(req.query['role'] ?? '').trim();
    const rows = await db
      .select()
      .from(users)
      .where(roleFilter && roleFilter !== 'all' ? eq(users.role, roleFilter) : undefined)
      .orderBy(desc(users.createdAt));

    const userIds = rows.map((u) => u.id);
    const balances = new Map<number, { INR: number; USD: number }>();
    const brandStats = new Map<number, { total: number; published: number; pending: number; active: number }>();
    const clipperAppCounts = new Map<number, number>();
    const clipperSubStats = new Map<
      number,
      {
        total: number;
        approved: number;
        rejected: number;
        flagged: number;
        verifiedViews: number;
      }
    >();
    const clipperEarnings = new Map<number, { INR: number; USD: number }>();
    const clipperWithdrawals = new Map<
      number,
      { paidInr: number; paidUsd: number; pendingInr: number; pendingUsd: number }
    >();

    if (userIds.length > 0) {
      const todayIso = new Date().toISOString().slice(0, 10);
      const [txSums, campRows, appRows, subRows, earnRows, wdRows] = await Promise.all([
        db
          .select({
            userId: walletTransactions.userId,
            currency: walletTransactions.currency,
            total: sql<string>`COALESCE(SUM(${walletTransactions.amount}), 0)`,
          })
          .from(walletTransactions)
          .where(inArray(walletTransactions.userId, userIds))
          .groupBy(walletTransactions.userId, walletTransactions.currency),
        roleFilter === 'brand' || roleFilter === '' || roleFilter === 'all'
          ? db
              .select({
                brandId: campaigns.brandId,
                status: campaigns.status,
                endDate: campaigns.endDate,
              })
              .from(campaigns)
              .where(inArray(campaigns.brandId, userIds))
          : Promise.resolve([]),
        roleFilter === 'clipper' || roleFilter === '' || roleFilter === 'all'
          ? db
              .select({ clipperId: campaignApplications.clipperId, total: count() })
              .from(campaignApplications)
              .where(inArray(campaignApplications.clipperId, userIds))
              .groupBy(campaignApplications.clipperId)
          : Promise.resolve([]),
        roleFilter === 'clipper' || roleFilter === '' || roleFilter === 'all'
          ? db
              .select({
                clipperId: submissions.clipperId,
                status: submissions.status,
                cnt: count(),
                verifiedViews: sql<string>`COALESCE(SUM(CASE WHEN ${submissions.status} IN ('verified', 'paid') THEN ${submissions.finalEligibleViews} ELSE 0 END), 0)`,
              })
              .from(submissions)
              .where(inArray(submissions.clipperId, userIds))
              .groupBy(submissions.clipperId, submissions.status)
          : Promise.resolve([]),
        roleFilter === 'clipper' || roleFilter === '' || roleFilter === 'all'
          ? db
              .select({
                clipperId: submissions.clipperId,
                currency: submissions.currency,
                total: sql<string>`COALESCE(SUM(${submissions.calculatedEarnings}), 0)`,
              })
              .from(submissions)
              .where(and(inArray(submissions.clipperId, userIds), inArray(submissions.status, ['verified', 'paid'])))
              .groupBy(submissions.clipperId, submissions.currency)
          : Promise.resolve([]),
        roleFilter === 'clipper' || roleFilter === '' || roleFilter === 'all'
          ? db
              .select({
                userId: withdrawalRequests.userId,
                currency: withdrawalRequests.currency,
                status: withdrawalRequests.status,
                total: sql<string>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
              })
              .from(withdrawalRequests)
              .where(inArray(withdrawalRequests.userId, userIds))
              .groupBy(withdrawalRequests.userId, withdrawalRequests.currency, withdrawalRequests.status)
          : Promise.resolve([]),
      ]);

      for (const row of txSums) {
        const curr = balances.get(row.userId) ?? { INR: 0, USD: 0 };
        if (row.currency === 'INR') curr.INR = Number(row.total);
        if (row.currency === 'USD') curr.USD = Number(row.total);
        balances.set(row.userId, curr);
      }

      for (const c of campRows) {
        const s = brandStats.get(c.brandId) ?? { total: 0, published: 0, pending: 0, active: 0 };
        s.total += 1;
        if (c.status === 'published') {
          s.published += 1;
          if (!c.endDate || c.endDate >= todayIso) s.active += 1;
        }
        if (c.status === 'pending_approval') s.pending += 1;
        brandStats.set(c.brandId, s);
      }

      for (const a of appRows) clipperAppCounts.set(a.clipperId, a.total);

      for (const s of subRows) {
        const curr = clipperSubStats.get(s.clipperId) ?? {
          total: 0,
          approved: 0,
          rejected: 0,
          flagged: 0,
          verifiedViews: 0,
        };
        curr.total += Number(s.cnt);
        if (s.status === 'verified' || s.status === 'paid') {
          curr.approved += Number(s.cnt);
          curr.verifiedViews += Number(s.verifiedViews ?? 0);
        } else if (s.status === 'rejected') {
          curr.rejected += Number(s.cnt);
        } else if (s.status === 'flagged') {
          curr.flagged += Number(s.cnt);
        }
        clipperSubStats.set(s.clipperId, curr);
      }

      for (const e of earnRows) {
        const curr = clipperEarnings.get(e.clipperId) ?? { INR: 0, USD: 0 };
        if (e.currency === 'INR') curr.INR += Number(e.total ?? 0);
        if (e.currency === 'USD') curr.USD += Number(e.total ?? 0);
        clipperEarnings.set(e.clipperId, curr);
      }

      for (const w of wdRows) {
        const curr = clipperWithdrawals.get(w.userId) ?? {
          paidInr: 0,
          paidUsd: 0,
          pendingInr: 0,
          pendingUsd: 0,
        };
        const amt = Number(w.total ?? 0);
        if (w.status === 'paid') {
          if (w.currency === 'INR') curr.paidInr += amt;
          if (w.currency === 'USD') curr.paidUsd += amt;
        } else if (w.status === 'pending' || w.status === 'approved' || w.status === 'processing') {
          if (w.currency === 'INR') curr.pendingInr += amt;
          if (w.currency === 'USD') curr.pendingUsd += amt;
        }
        clipperWithdrawals.set(w.userId, curr);
      }
    }

    res.json({
      users: rows.map((u) => {
        const b = brandStats.get(u.id) ?? { total: 0, published: 0, pending: 0, active: 0 };
        const cs = clipperSubStats.get(u.id) ?? {
          total: 0,
          approved: 0,
          rejected: 0,
          flagged: 0,
          verifiedViews: 0,
        };
        const ce = clipperEarnings.get(u.id) ?? { INR: 0, USD: 0 };
        const cw = clipperWithdrawals.get(u.id) ?? {
          paidInr: 0,
          paidUsd: 0,
          pendingInr: 0,
          pendingUsd: 0,
        };
        return {
          ...sanitizeUserPublic(u),
          balanceInr: balances.get(u.id)?.INR ?? 0,
          balanceUsd: balances.get(u.id)?.USD ?? 0,
          // Brand metrics
          totalCampaigns: b.total,
          publishedCampaigns: b.published,
          pendingCampaigns: b.pending,
          activeCampaigns: b.active,
          // Clipper metrics
          totalCampaignsJoined: clipperAppCounts.get(u.id) ?? 0,
          totalClipsSubmitted: cs.total,
          approvedSubmissions: cs.approved,
          rejectedSubmissions: cs.rejected,
          flaggedSubmissions: cs.flagged,
          verifiedViews: cs.verifiedViews,
          totalEligibleEarningsInr: Math.round(ce.INR * 100) / 100,
          totalEligibleEarningsUsd: Math.round(ce.USD * 100) / 100,
          paidWithdrawalsInr: Math.round(cw.paidInr * 100) / 100,
          paidWithdrawalsUsd: Math.round(cw.paidUsd * 100) / 100,
          pendingWithdrawalsInr: Math.round(cw.pendingInr * 100) / 100,
          pendingWithdrawalsUsd: Math.round(cw.pendingUsd * 100) / 100,
        };
      }),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load users');
  }
});

// Dedicated Brand full profile endpoint
app.get('/api/admin/brands/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid brand ID' });
    return;
  }
  try {
    const [brand] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, id), eq(users.role, 'brand')))
      .limit(1);
    if (!brand) {
      res.status(404).json({ error: 'Brand account not found.' });
      return;
    }

    const brandCampaigns = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.brandId, id))
      .orderBy(desc(campaigns.createdAt));

    const campIds = brandCampaigns.map((c) => c.id);
    const campIdStrings = campIds.map(String);

    const [assetRows, subRows, appRows, changeReqRows, approvalLogs, accountLogs] = await Promise.all([
      campIds.length > 0
        ? db
            .select({
              id: campaignAssets.id,
              campaignId: campaignAssets.campaignId,
              campaignTitle: campaigns.title,
              assetType: campaignAssets.assetType,
              assetCategory: campaignAssets.assetCategory,
              label: campaignAssets.label,
              provider: campaignAssets.provider,
              externalUrl: campaignAssets.externalUrl,
              originalFilename: campaignAssets.originalFilename,
              mimeType: campaignAssets.mimeType,
              fileSizeBytes: campaignAssets.fileSizeBytes,
              downloadCount: campaignAssets.downloadCount,
              createdAt: campaignAssets.createdAt,
            })
            .from(campaignAssets)
            .innerJoin(campaigns, eq(campaignAssets.campaignId, campaigns.id))
            .where(inArray(campaignAssets.campaignId, campIds))
            .orderBy(desc(campaignAssets.createdAt))
        : Promise.resolve([]),
      campIds.length > 0
        ? db
            .select({
              campaignId: submissions.campaignId,
              status: submissions.status,
              verifiedViews: sql<string>`COALESCE(SUM(CASE WHEN ${submissions.status} IN ('verified', 'paid') THEN ${submissions.finalEligibleViews} ELSE 0 END), 0)`,
              total: count(),
            })
            .from(submissions)
            .where(inArray(submissions.campaignId, campIds))
            .groupBy(submissions.campaignId, submissions.status)
        : Promise.resolve([]),
      campIds.length > 0
        ? db
            .select({ campaignId: campaignApplications.campaignId, total: count() })
            .from(campaignApplications)
            .where(inArray(campaignApplications.campaignId, campIds))
            .groupBy(campaignApplications.campaignId)
        : Promise.resolve([]),
      campIds.length > 0
        ? db
            .select({
              req: campaignChangeRequests,
              campaignTitle: campaigns.title,
              requesterName: users.displayName,
              requesterEmail: users.email,
            })
            .from(campaignChangeRequests)
            .innerJoin(campaigns, eq(campaignChangeRequests.campaignId, campaigns.id))
            .leftJoin(users, eq(campaignChangeRequests.requestedById, users.id))
            .where(inArray(campaignChangeRequests.campaignId, campIds))
            .orderBy(desc(campaignChangeRequests.createdAt))
        : Promise.resolve([]),
      campIdStrings.length > 0
        ? db
            .select()
            .from(auditLogs)
            .where(and(eq(auditLogs.entityType, 'campaign'), inArray(auditLogs.entityId, campIdStrings)))
            .orderBy(desc(auditLogs.createdAt))
            .limit(80)
        : Promise.resolve([]),
      db
        .select()
        .from(auditLogs)
        .where(
          or(
            eq(auditLogs.actorId, id),
            and(eq(auditLogs.entityType, 'user'), eq(auditLogs.entityId, String(id))),
          )!,
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
    ]);

    const subCountMap = new Map<number, number>();
    const viewsMap = new Map<number, number>();
    let totalSubmissions = 0;
    let verifiedSubmissions = 0;
    let flaggedSubmissions = 0;
    let totalVerifiedViews = 0;
    for (const s of subRows) {
      subCountMap.set(s.campaignId, (subCountMap.get(s.campaignId) ?? 0) + Number(s.total));
      totalSubmissions += Number(s.total);
      if (s.status === 'verified' || s.status === 'paid') {
        verifiedSubmissions += Number(s.total);
        const v = Number(s.verifiedViews ?? 0);
        totalVerifiedViews += v;
        viewsMap.set(s.campaignId, (viewsMap.get(s.campaignId) ?? 0) + v);
      } else if (s.status === 'flagged') {
        flaggedSubmissions += Number(s.total);
      }
    }
    const appCountMap = new Map<number, number>();
    for (const a of appRows) appCountMap.set(a.campaignId, a.total);
    const assetCountMap = new Map<number, number>();
    for (const a of assetRows) assetCountMap.set(a.campaignId, (assetCountMap.get(a.campaignId) ?? 0) + 1);

    const reviewerIds = Array.from(
      new Set(changeReqRows.map((r) => r.req.reviewedById).filter((v): v is number => typeof v === 'number')),
    );
    const reviewerMap = new Map<number, { displayName: string; email: string }>();
    if (reviewerIds.length > 0) {
      const revs = await db
        .select({ id: users.id, displayName: users.displayName, email: users.email })
        .from(users)
        .where(inArray(users.id, reviewerIds));
      for (const r of revs) reviewerMap.set(r.id, { displayName: r.displayName, email: r.email });
    }

    let budgetInr = 0;
    let spentInr = 0;
    let budgetUsd = 0;
    let spentUsd = 0;
    const todayIso = new Date().toISOString().slice(0, 10);
    for (const c of brandCampaigns) {
      if (c.currency === 'USD') {
        budgetUsd += Number(c.totalBudget);
        spentUsd += Number(c.spentAmount);
      } else {
        budgetInr += Number(c.totalBudget);
        spentInr += Number(c.spentAmount);
      }
    }

    res.json({
      brand: sanitizeUserPublic(brand),
      performance: {
        totalCampaigns: brandCampaigns.length,
        publishedCampaigns: brandCampaigns.filter((c) => c.status === 'published').length,
        activeCampaigns: brandCampaigns.filter((c) => c.status === 'published' && (!c.endDate || c.endDate >= todayIso)).length,
        pendingCampaigns: brandCampaigns.filter((c) => c.status === 'pending_approval').length,
        archivedCampaigns: brandCampaigns.filter((c) => c.status === 'archived').length,
        totalSubmissions,
        verifiedSubmissions,
        flaggedSubmissions,
        totalVerifiedViews,
        totalAssets: assetRows.length,
        budgetInr: Math.round(budgetInr * 100) / 100,
        spentInr: Math.round(spentInr * 100) / 100,
        budgetUsd: Math.round(budgetUsd * 100) / 100,
        spentUsd: Math.round(spentUsd * 100) / 100,
      },
      campaigns: brandCampaigns.map((c) => ({
        ...c,
        submissionCount: subCountMap.get(c.id) ?? 0,
        clipperCount: appCountMap.get(c.id) ?? 0,
        assetCount: assetCountMap.get(c.id) ?? 0,
        verifiedViews: viewsMap.get(c.id) ?? 0,
      })),
      assets: assetRows,
      changeRequests: changeReqRows.map((r) => ({
        ...r.req,
        campaignTitle: r.campaignTitle,
        requesterName: r.requesterName,
        requesterEmail: r.requesterEmail,
        reviewerName: r.req.reviewedById ? reviewerMap.get(r.req.reviewedById)?.displayName ?? 'Admin' : null,
        reviewerEmail: r.req.reviewedById ? reviewerMap.get(r.req.reviewedById)?.email ?? null : null,
      })),
      approvalHistory: approvalLogs,
      accountActivity: accountLogs,
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load brand profile');
  }
});

// Dedicated Clipper full profile endpoint
app.get('/api/admin/clippers/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid clipper ID' });
    return;
  }
  try {
    const [clipper] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, id), eq(users.role, 'clipper')))
      .limit(1);
    if (!clipper) {
      res.status(404).json({ error: 'Clipper account not found.' });
      return;
    }

    const [socials, participations, clipRows, wdRows, walletInr, walletUsd] = await Promise.all([
      db
        .select()
        .from(socialAccounts)
        .where(eq(socialAccounts.userId, id))
        .orderBy(desc(socialAccounts.createdAt)),
      db
        .select({
          id: campaignApplications.id,
          campaignId: campaignApplications.campaignId,
          campaignTitle: campaigns.title,
          campaignStatus: campaigns.status,
          campaignType: campaigns.campaignType,
          currency: campaigns.currency,
          brandDisplayName: campaigns.brandDisplayName,
          status: campaignApplications.status,
          joinedAt: campaignApplications.joinedAt,
        })
        .from(campaignApplications)
        .innerJoin(campaigns, eq(campaignApplications.campaignId, campaigns.id))
        .where(eq(campaignApplications.clipperId, id))
        .orderBy(desc(campaignApplications.joinedAt)),
      db
        .select({
          id: submissions.id,
          campaignId: submissions.campaignId,
          campaignTitle: campaigns.title,
          campaignType: campaigns.campaignType,
          platform: submissions.platform,
          videoUrl: submissions.videoUrl,
          videoTitle: submissions.videoTitle,
          publishedDate: submissions.publishedDate,
          currency: submissions.currency,
          reportedViews: submissions.reportedViews,
          currentTrackedViews: submissions.currentTrackedViews,
          finalEligibleViews: submissions.finalEligibleViews,
          calculatedEarnings: submissions.calculatedEarnings,
          verificationDay: submissions.verificationDay,
          status: submissions.status,
          fraudReason: submissions.fraudReason,
          reviewNotes: submissions.reviewNotes,
          finalizedAt: submissions.finalizedAt,
          createdAt: submissions.createdAt,
        })
        .from(submissions)
        .innerJoin(campaigns, eq(submissions.campaignId, campaigns.id))
        .where(eq(submissions.clipperId, id))
        .orderBy(desc(submissions.createdAt)),
      db
        .select({
          withdrawal: withdrawalRequests,
          payment: paymentRecords,
        })
        .from(withdrawalRequests)
        .leftJoin(paymentRecords, eq(paymentRecords.withdrawalId, withdrawalRequests.id))
        .where(eq(withdrawalRequests.userId, id))
        .orderBy(desc(withdrawalRequests.createdAt)),
      getWalletSummary(id, 'INR'),
      getWalletSummary(id, 'USD'),
    ]);

    const approvedClips = clipRows.filter((s) => s.status === 'verified' || s.status === 'paid');
    const rejectedClips = clipRows.filter((s) => s.status === 'rejected');
    const flaggedClips = clipRows.filter((s) => s.status === 'flagged');
    const inVerificationClips = clipRows.filter((s) => s.status === 'submitted' || s.status === 'in_verification');
    const totalVerifiedViews = approvedClips.reduce((acc, s) => acc + Number(s.finalEligibleViews ?? 0), 0);

    const eligibleEarningsInr = approvedClips
      .filter((s) => s.currency === 'INR')
      .reduce((acc, s) => acc + Number(s.calculatedEarnings ?? 0), 0);
    const eligibleEarningsUsd = approvedClips
      .filter((s) => s.currency === 'USD')
      .reduce((acc, s) => acc + Number(s.calculatedEarnings ?? 0), 0);

    res.json({
      clipper: sanitizeUserPublic(clipper),
      socialAccounts: socials,
      participations,
      submissions: clipRows,
      withdrawals: wdRows.map((w) => ({
        ...w.withdrawal,
        paymentRecord: w.payment ?? null,
      })),
      performance: {
        totalCampaignsJoined: participations.length,
        totalSubmissions: clipRows.length,
        approvedClips: approvedClips.length,
        rejectedClips: rejectedClips.length,
        flaggedClips: flaggedClips.length,
        inVerificationClips: inVerificationClips.length,
        totalVerifiedViews,
        eligibleEarningsInr: Math.round(eligibleEarningsInr * 100) / 100,
        eligibleEarningsUsd: Math.round(eligibleEarningsUsd * 100) / 100,
        pendingEarningsInr: walletInr.heldInWithdrawals,
        pendingEarningsUsd: walletUsd.heldInWithdrawals,
        paidEarningsInr: walletInr.totalWithdrawn,
        paidEarningsUsd: walletUsd.totalWithdrawn,
        availableBalanceInr: walletInr.availableBalance,
        availableBalanceUsd: walletUsd.availableBalance,
      },
      walletInr,
      walletUsd,
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load clipper profile');
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid user ID' });
    return;
  }
  const schema = z.object({
    status: z.enum(['active', 'suspended']).optional(),
    role: z.enum(['admin', 'brand', 'clipper']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'No fields provided to update' });
    return;
  }

  try {
    const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (
      id === req.appUser!.id &&
      (parsed.data.status === 'suspended' || (parsed.data.role && parsed.data.role !== 'admin'))
    ) {
      res.status(400).json({ error: 'You cannot suspend or demote your own admin account.' });
      return;
    }
    if (parsed.data.role && parsed.data.role !== existing.role) {
      const [ownedCamps, userSubs, userTxns] = await Promise.all([
        db.select({ total: count() }).from(campaigns).where(eq(campaigns.brandId, id)),
        db.select({ total: count() }).from(submissions).where(eq(submissions.clipperId, id)),
        db.select({ total: count() }).from(walletTransactions).where(eq(walletTransactions.userId, id)),
      ]);
      const campCount = Number(ownedCamps[0]?.total ?? 0);
      const subCount = Number(userSubs[0]?.total ?? 0);
      const txCount = Number(userTxns[0]?.total ?? 0);
      if (campCount > 0 || subCount > 0 || txCount > 0) {
        res.status(409).json({
          error: `Cannot change role for an account with existing marketplace history (${campCount} campaign(s), ${subCount} submission(s), ${txCount} ledger record(s)).`,
        });
        return;
      }
    }
    const [updated] = await db
      .update(users)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    await writeAuditLog({
      actor: req.appUser,
      action: 'user.updated',
      entityType: 'user',
      entityId: id,
      metadata: parsed.data,
    });
    res.json({ user: sanitizeUserPublic(updated) });
  } catch (error) {
    handleDbError(res, error, 'Failed to update user');
  }
});

app.get('/api/admin/campaigns', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        campaign: campaigns,
        brandEmail: users.email,
        brandName: users.displayName,
      })
      .from(campaigns)
      .innerJoin(users, eq(campaigns.brandId, users.id))
      .orderBy(desc(campaigns.createdAt));

    const ids = rows.map((r) => r.campaign.id);
    const assetCounts = new Map<number, number>();
    const subCounts = new Map<number, number>();
    const appCounts = new Map<number, number>();

    if (ids.length > 0) {
      const aRows = await db
        .select({ campaignId: campaignAssets.campaignId, total: count() })
        .from(campaignAssets)
        .where(inArray(campaignAssets.campaignId, ids))
        .groupBy(campaignAssets.campaignId);
      for (const a of aRows) assetCounts.set(a.campaignId, a.total);

      const sRows = await db
        .select({ campaignId: submissions.campaignId, total: count() })
        .from(submissions)
        .where(inArray(submissions.campaignId, ids))
        .groupBy(submissions.campaignId);
      for (const s of sRows) subCounts.set(s.campaignId, s.total);

      const apRows = await db
        .select({ campaignId: campaignApplications.campaignId, total: count() })
        .from(campaignApplications)
        .where(inArray(campaignApplications.campaignId, ids))
        .groupBy(campaignApplications.campaignId);
      for (const ap of apRows) appCounts.set(ap.campaignId, ap.total);
    }

    res.json({
      campaigns: rows.map((r) => ({
        ...r.campaign,
        brandEmail: r.brandEmail,
        brandOwnerName: r.brandName,
        assetCount: assetCounts.get(r.campaign.id) ?? 0,
        submissionCount: subCounts.get(r.campaign.id) ?? 0,
        clipperCount: appCounts.get(r.campaign.id) ?? 0,
      })),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load admin campaigns');
  }
});

app.get('/api/admin/campaigns/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  try {
    const rows = await db
      .select({
        campaign: campaigns,
        brandEmail: users.email,
        brandOwnerName: users.displayName,
        brandCompanyName: users.companyName,
        brandStatus: users.status,
        brandCreatedAt: users.createdAt,
      })
      .from(campaigns)
      .innerJoin(users, eq(campaigns.brandId, users.id))
      .where(eq(campaigns.id, id))
      .limit(1);

    if (rows.length === 0) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const row = rows[0];
    const [assetsList, aCount, sRows, apCount, changeReqRows, historyLogs] = await Promise.all([
      db
        .select()
        .from(campaignAssets)
        .where(eq(campaignAssets.campaignId, id))
        .orderBy(desc(campaignAssets.createdAt)),
      db.select({ total: count() }).from(campaignAssets).where(eq(campaignAssets.campaignId, id)),
      db
        .select({
          status: submissions.status,
          cnt: count(),
          verifiedViews: sql<string>`COALESCE(SUM(CASE WHEN ${submissions.status} IN ('verified', 'paid') THEN ${submissions.finalEligibleViews} ELSE 0 END), 0)`,
          earnings: sql<string>`COALESCE(SUM(CASE WHEN ${submissions.status} IN ('verified', 'paid') THEN ${submissions.calculatedEarnings} ELSE 0 END), 0)`,
        })
        .from(submissions)
        .where(eq(submissions.campaignId, id))
        .groupBy(submissions.status),
      db.select({ total: count() }).from(campaignApplications).where(eq(campaignApplications.campaignId, id)),
      db
        .select({
          req: campaignChangeRequests,
          requesterName: users.displayName,
          requesterEmail: users.email,
        })
        .from(campaignChangeRequests)
        .leftJoin(users, eq(campaignChangeRequests.requestedById, users.id))
        .where(eq(campaignChangeRequests.campaignId, id))
        .orderBy(desc(campaignChangeRequests.createdAt)),
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityType, 'campaign'), eq(auditLogs.entityId, String(id))))
        .orderBy(desc(auditLogs.createdAt))
        .limit(60),
    ]);

    const reviewerIds = Array.from(
      new Set(changeReqRows.map((r) => r.req.reviewedById).filter((v): v is number => typeof v === 'number')),
    );
    const reviewerMap = new Map<number, { displayName: string; email: string }>();
    if (reviewerIds.length > 0) {
      const revs = await db
        .select({ id: users.id, displayName: users.displayName, email: users.email })
        .from(users)
        .where(inArray(users.id, reviewerIds));
      for (const r of revs) reviewerMap.set(r.id, { displayName: r.displayName, email: r.email });
    }

    let submissionCount = 0;
    let verifiedCount = 0;
    let flaggedCount = 0;
    let rejectedCount = 0;
    let pendingCount = 0;
    let verifiedViews = 0;
    let totalEarnings = 0;
    for (const s of sRows) {
      const n = Number(s.cnt);
      submissionCount += n;
      if (s.status === 'verified' || s.status === 'paid') {
        verifiedCount += n;
        verifiedViews += Number(s.verifiedViews ?? 0);
        totalEarnings += Number(s.earnings ?? 0);
      } else if (s.status === 'flagged') flaggedCount += n;
      else if (s.status === 'rejected') rejectedCount += n;
      else pendingCount += n;
    }

    res.json({
      campaign: {
        ...row.campaign,
        brandEmail: row.brandEmail,
        brandOwnerName: row.brandOwnerName,
        brandCompanyName: row.brandCompanyName,
        brandStatus: row.brandStatus,
        brandCreatedAt: row.brandCreatedAt,
        assetCount: aCount[0]?.total ?? 0,
        submissionCount,
        clipperCount: apCount[0]?.total ?? 0,
        performance: {
          submissionCount,
          verifiedCount,
          flaggedCount,
          rejectedCount,
          pendingCount,
          verifiedViews,
          totalEarnings: Math.round(totalEarnings * 100) / 100,
        },
        assets: assetsList.map((a) => ({
          id: a.id,
          campaignId: a.campaignId,
          assetType: a.assetType,
          assetCategory: a.assetCategory,
          label: a.label,
          provider: a.provider,
          externalUrl: a.externalUrl,
          originalFilename: a.originalFilename,
          mimeType: a.mimeType,
          fileSizeBytes: a.fileSizeBytes,
          downloadCount: a.downloadCount,
          createdAt: a.createdAt,
        })),
        changeRequests: changeReqRows.map((r) => ({
          ...r.req,
          requesterName: r.requesterName,
          requesterEmail: r.requesterEmail,
          reviewerName: r.req.reviewedById ? reviewerMap.get(r.req.reviewedById)?.displayName ?? 'Admin' : null,
          reviewerEmail: r.req.reviewedById ? reviewerMap.get(r.req.reviewedById)?.email ?? null : null,
        })),
        approvalHistory: historyLogs,
      },
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load campaign details');
  }
});

// ADMIN: Edit permitted campaign fields with full before/after audit log & Brand notification
app.patch('/api/admin/campaigns/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  const editSchema = z.object({
    title: z.string().trim().min(4).max(140).optional(),
    brandDisplayName: z.string().trim().max(100).optional(),
    category: z.enum(['Podcast', 'Music', 'Gaming', 'D2C', 'Tech', 'Creator', 'Finance', 'Sports']).optional(),
    summary: z.string().trim().min(10).max(300).optional(),
    description: z.string().trim().min(20).max(4000).optional(),
    rules: z.string().trim().min(10).max(4000).optional(),
    prohibitedRules: z.string().trim().max(2000).optional(),
    allowedPlatforms: z.array(z.enum(['instagram', 'youtube', 'tiktok', 'x'])).min(1).optional(),
    verificationWindowDays: z.coerce
      .number()
      .int()
      .min(MIN_VERIFICATION_WINDOW_DAYS, `Verification window must be at least ${MIN_VERIFICATION_WINDOW_DAYS} days.`)
      .max(MAX_VERIFICATION_WINDOW_DAYS)
      .optional(),
    startDate: z.string().trim().min(8).optional(),
    endDate: z.string().trim().min(8).optional(),
    coverImageKey: z
      .string()
      .trim()
      .refine((val) => ['podcast', 'gaming', 'music', 'd2c'].includes(val) || UPLOADED_BANNER_PATH_RE.test(val), {
        message: 'Invalid cover visual key.',
      })
      .optional(),
    featured: z.boolean().optional(),
    reason: z.string().trim().min(3, 'Enter a short edit reason for the audit log').max(500).optional(),
  });
  const parsed = editSchema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  const { reason, ...patch } = parsed.data;
  if (Object.keys(patch).length === 0) {
    res.status(400).json({ error: 'No campaign fields provided to update.' });
    return;
  }

  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    const nextStart = patch.startDate ?? existing.startDate;
    const nextEnd = patch.endDate ?? existing.endDate;
    if (nextEnd < nextStart) {
      res.status(400).json({ error: 'End date must be on or after the start date.' });
      return;
    }

    const diff = computeCampaignFieldDiff(
      existing as unknown as Record<string, unknown>,
      patch as unknown as Record<string, unknown>,
    );
    if (Object.keys(diff).length === 0) {
      res.json({ campaign: existing, changed: false });
      return;
    }

    const [updated] = await db
      .update(campaigns)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(campaigns.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.admin_edited',
      entityType: 'campaign',
      entityId: id,
      metadata: {
        title: updated.title,
        reason: reason ?? 'Updated by Admin',
        changes: diff,
      },
    });

    await notifyUser({
      userId: existing.brandId,
      title: 'Campaign updated by Admin',
      body: `"${updated.title}" was updated (${Object.keys(diff).join(', ')}).${reason ? ` Note: ${reason}` : ''}`,
      category: 'campaign',
      linkRoute: 'campaigns',
    });

    res.json({ campaign: updated, changed: true, changes: diff });
  } catch (error) {
    handleDbError(res, error, 'Failed to update campaign');
  }
});

// BRAND/ADMIN: Submit a change request for a published/live campaign (requires Admin approval)
app.post('/api/brand/campaigns/:id/change-requests', requireAuth, requireRole('brand', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  const reqSchema = z.object({
    reason: z.string().trim().min(5, 'Provide a reason for this requested change (min 5 characters).').max(1000),
    changes: z.object({
      title: z.string().trim().min(4).max(140).optional(),
      summary: z.string().trim().min(10).max(300).optional(),
      description: z.string().trim().min(20).max(4000).optional(),
      rules: z.string().trim().min(10).max(4000).optional(),
      prohibitedRules: z.string().trim().max(2000).optional(),
      allowedPlatforms: z.array(z.enum(['instagram', 'youtube', 'tiktok', 'x'])).min(1).optional(),
      totalBudget: z.coerce.number().positive().max(100000000).optional(),
      cpmRate: z.coerce.number().min(0).max(500000).optional(),
      minViewsThreshold: z.coerce.number().int().min(0).max(10000000).optional(),
      maxPayoutPerClip: z.union([z.coerce.number().positive().max(10000000), z.null()]).optional(),
      startDate: z.string().trim().min(8).optional(),
      endDate: z.string().trim().min(8).optional(),
    }),
  });
  const parsed = reqSchema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    if (req.appUser!.role !== 'admin' && existing.brandId !== req.appUser!.id) {
      res.status(403).json({ error: 'You do not have permission to request changes for this campaign.' });
      return;
    }
    const spent = Number(existing.spentAmount);
    if (parsed.data.changes.totalBudget !== undefined && parsed.data.changes.totalBudget < spent) {
      res.status(400).json({ error: `Requested budget cannot be lower than already spent amount (${spent}).` });
      return;
    }
    const normalizedPatch: Record<string, unknown> = { ...parsed.data.changes };
    if (parsed.data.changes.totalBudget !== undefined) {
      normalizedPatch['totalBudget'] = parsed.data.changes.totalBudget.toFixed(2);
    }
    if (parsed.data.changes.cpmRate !== undefined) {
      normalizedPatch['cpmRate'] = parsed.data.changes.cpmRate.toFixed(2);
    }
    if (parsed.data.changes.maxPayoutPerClip !== undefined) {
      normalizedPatch['maxPayoutPerClip'] =
        parsed.data.changes.maxPayoutPerClip === null ? null : parsed.data.changes.maxPayoutPerClip.toFixed(2);
    }

    const diff = computeCampaignFieldDiff(existing as unknown as Record<string, unknown>, normalizedPatch);
    if (Object.keys(diff).length === 0) {
      res.status(400).json({ error: 'No fields actually differ from the current campaign.' });
      return;
    }

    const [created] = await db
      .insert(campaignChangeRequests)
      .values({
        campaignId: id,
        requestedById: req.appUser!.id,
        status: 'pending',
        changes: diff,
        reason: parsed.data.reason,
      })
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.change_requested',
      entityType: 'campaign',
      entityId: id,
      metadata: { requestId: created.id, reason: parsed.data.reason, changes: diff },
    });

    res.status(201).json({ request: created });
  } catch (error) {
    handleDbError(res, error, 'Failed to submit campaign change request');
  }
});

// ADMIN: Approve or reject a Brand campaign change request (transactional & audited)
app.post('/api/admin/change-requests/:requestId/decision', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const requestId = parseId(req.params['requestId']);
  if (!requestId) {
    res.status(400).json({ error: 'Invalid change request ID' });
    return;
  }
  const schema = z.object({
    decision: z.enum(['approve', 'reject']),
    reviewNotes: z.string().trim().max(1000).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);
  if (parsed.data.decision === 'reject' && parsed.data.reviewNotes.length < 3) {
    res.status(400).json({ error: 'Please provide a rejection reason (at least 3 characters).' });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [changeReq] = await tx
        .select()
        .from(campaignChangeRequests)
        .where(eq(campaignChangeRequests.id, requestId))
        .for('update')
        .limit(1);
      if (!changeReq) return { error: 'Change request not found.', status: 404 as const };
      if (changeReq.status !== 'pending') {
        return { error: `This change request was already ${changeReq.status}.`, status: 409 as const };
      }

      const [camp] = await tx
        .select()
        .from(campaigns)
        .where(eq(campaigns.id, changeReq.campaignId))
        .for('update')
        .limit(1);
      if (!camp) return { error: 'Campaign not found.', status: 404 as const };

      if (parsed.data.decision === 'approve') {
        const ALLOWED_KEYS = new Set([
          'title',
          'summary',
          'description',
          'rules',
          'prohibitedRules',
          'allowedPlatforms',
          'totalBudget',
          'cpmRate',
          'minViewsThreshold',
          'maxPayoutPerClip',
          'startDate',
          'endDate',
        ]);
        const updates: Record<string, unknown> = { updatedAt: new Date() };
        const entries = Object.entries(changeReq.changes ?? {});
        for (const [k, v] of entries) {
          if (!ALLOWED_KEYS.has(k)) continue;
          if (k === 'totalBudget' && Number(v.to) < Number(camp.spentAmount)) {
            return {
              error: `Cannot reduce budget below already spent amount (${camp.spentAmount}).`,
              status: 400 as const,
            };
          }
          if (k === 'cpmRate' && camp.campaignType === 'pool') {
            return {
              error: 'Cannot apply a View Type reward rate to a Pool Type campaign.',
              status: 400 as const,
            };
          }
          updates[k] = v.to;
        }
        const nextStart = String(updates['startDate'] ?? camp.startDate);
        const nextEnd = String(updates['endDate'] ?? camp.endDate);
        if (nextEnd < nextStart) {
          return { error: 'End date must be on or after start date.', status: 400 as const };
        }
        await tx.update(campaigns).set(updates).where(eq(campaigns.id, camp.id));
      }

      const nextStatus = parsed.data.decision === 'approve' ? 'approved' : 'rejected';
      const [updatedReq] = await tx
        .update(campaignChangeRequests)
        .set({
          status: nextStatus,
          reviewNotes: parsed.data.reviewNotes,
          reviewedById: req.appUser!.id,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(campaignChangeRequests.id, requestId))
        .returning();

      return { status: 200 as const, updatedReq, camp, nextStatus };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    await notifyUser({
      userId: result.camp.brandId,
      title: `Change request ${result.nextStatus}`,
      body: `Your change request for "${result.camp.title}" was ${result.nextStatus}.${parsed.data.reviewNotes ? ` Note: ${parsed.data.reviewNotes}` : ''}`,
      category: 'campaign',
      linkRoute: 'campaigns',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: `campaign.change_request_${result.nextStatus}`,
      entityType: 'campaign',
      entityId: result.camp.id,
      metadata: {
        requestId,
        changes: result.updatedReq.changes,
        reviewNotes: parsed.data.reviewNotes,
      },
    });

    res.json({ request: result.updatedReq });
  } catch (error) {
    handleDbError(res, error, 'Failed to process campaign change request');
  }
});

app.post('/api/admin/campaigns/:id/decision', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  const schema = z.object({
    status: z.enum(['approved', 'published', 'paused', 'rejected', 'completed', 'draft', 'archived']),
    adminReviewNotes: z.string().trim().max(1000).optional(),
    reviewNotes: z.string().trim().max(1000).optional(),
    featured: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  const noteText = (parsed.data.adminReviewNotes ?? parsed.data.reviewNotes ?? '').trim();
  if (parsed.data.status === 'rejected' && noteText.length < 3) {
    res.status(400).json({ error: 'Please provide a rejection reason (at least 3 characters).' });
    return;
  }

  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    // Enforce canPublishCampaign only when moving INTO 'published';
    // unpublishing and featuring already-published campaigns remain allowed.
    if (parsed.data.status === 'published' && existing.status !== 'published') {
      const publishCheck = canPublishCampaign(existing);
      if (!publishCheck.allowed) {
        res.status(409).json({ error: publishCheck.reason || 'Campaign cannot be published.' });
        return;
      }
    }
    const [updated] = await db
      .update(campaigns)
      .set({
        status: parsed.data.status,
        ...(parsed.data.status === 'archived' ? { archivedAt: new Date(), featured: false } : {}),
        ...(parsed.data.adminReviewNotes !== undefined || parsed.data.reviewNotes !== undefined
          ? { adminReviewNotes: noteText }
          : {}),
        ...(parsed.data.featured !== undefined && parsed.data.status !== 'archived'
          ? { featured: parsed.data.featured }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    await notifyUser({
      userId: existing.brandId,
      title: `Campaign status: ${parsed.data.status.replace('_', ' ')}`,
      body: `"${existing.title}" has been updated to ${parsed.data.status.replace('_', ' ')}.${noteText ? ` Note: ${noteText}` : ''}`,
      category: 'campaign',
      linkRoute: 'campaigns',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: `campaign.${parsed.data.status}`,
      entityType: 'campaign',
      entityId: id,
      metadata: {
        previousStatus: existing.status,
        newStatus: parsed.data.status,
        ...(parsed.data.featured !== undefined ? { previousFeatured: existing.featured, newFeatured: parsed.data.featured } : {}),
        notes: noteText,
      },
    });

    res.json({ campaign: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to update campaign status');
  }
});

// Admin rejects a Brand's campaign deletion request
app.post('/api/admin/campaigns/:id/reject-delete', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    const [updated] = await db
      .update(campaigns)
      .set({
        deletionRequested: false,
        deletionReason: '',
        deletionRequestedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    await notifyUser({
      userId: existing.brandId,
      title: 'Campaign deletion rejected',
      body: `Your request to delete "${existing.title}" was declined by Admin. The campaign remains active in your workspace.`,
      category: 'campaign',
      linkRoute: 'campaigns',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.deletion_rejected',
      entityType: 'campaign',
      entityId: id,
    });

    res.json({ campaign: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to reject deletion request');
  }
});

// Admin deletes (or safely archives when historical submissions/applications/payouts exist) a campaign
app.delete('/api/admin/campaigns/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const [subCountRow, appCountRow] = await Promise.all([
      db.select({ total: count() }).from(submissions).where(eq(submissions.campaignId, id)),
      db.select({ total: count() }).from(campaignApplications).where(eq(campaignApplications.campaignId, id)),
    ]);

    const hasHistory =
      Number(subCountRow[0]?.total ?? 0) > 0 ||
      Number(appCountRow[0]?.total ?? 0) > 0 ||
      existing.poolDistributionStatus === 'distributed' ||
      Number(existing.spentAmount) > 0;

    if (hasHistory) {
      const [archived] = await db
        .update(campaigns)
        .set({
          status: 'archived',
          featured: false,
          deletionRequested: false,
          archivedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, id))
        .returning();

      await notifyUser({
        userId: existing.brandId,
        title: 'Campaign safely archived',
        body: `"${existing.title}" has historical submissions or payout records, so it was safely archived instead of permanently deleted.`,
        category: 'campaign',
        linkRoute: 'campaigns',
      });

      await writeAuditLog({
        actor: req.appUser,
        action: 'campaign.archived',
        entityType: 'campaign',
        entityId: id,
        metadata: {
          title: existing.title,
          brandId: existing.brandId,
          submissionCount: Number(subCountRow[0]?.total ?? 0),
          applicationCount: Number(appCountRow[0]?.total ?? 0),
          spentAmount: existing.spentAmount,
        },
      });

      res.json({
        archived: true,
        deleted: false,
        campaignId: id,
        campaign: archived,
        message: 'Campaign has historical records and was safely archived to preserve submissions and financial history.',
      });
      return;
    }

    const assetRows = await db
      .select({ assetType: campaignAssets.assetType, storageKey: campaignAssets.storageKey })
      .from(campaignAssets)
      .where(eq(campaignAssets.campaignId, id));

    const [deleted] = await db.delete(campaigns).where(eq(campaigns.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    // Safely remove locally stored footage files and custom uploaded banner
    for (const a of assetRows) {
      if (a.assetType === 'upload' && a.storageKey) {
        const safePath = resolveSafeUploadPath(a.storageKey);
        if (safePath && fs.existsSync(safePath)) {
          fs.unlinkSync(safePath);
        }
      }
    }
    if (existing.coverImageKey && UPLOADED_BANNER_PATH_RE.test(existing.coverImageKey)) {
      const bannerFilename = path.basename(existing.coverImageKey);
      const safeBannerPath = resolveSafeBannerPath(bannerFilename);
      if (safeBannerPath && fs.existsSync(safeBannerPath)) {
        fs.unlinkSync(safeBannerPath);
      }
    }

    await notifyUser({
      userId: existing.brandId,
      title: 'Campaign deleted',
      body: `"${existing.title}" has been permanently deleted following Admin approval.`,
      category: 'campaign',
      linkRoute: 'campaigns',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.deleted',
      entityType: 'campaign',
      entityId: id,
      metadata: { title: existing.title, brandId: existing.brandId },
    });

    res.json({ deleted: true, archived: false, campaignId: id });
  } catch (error) {
    handleDbError(res, error, 'Failed to delete campaign');
  }
});

// ADMIN: Confirm / Resolve Payment Type for flagged or unconfigured campaigns
app.post('/api/admin/campaigns/:id/confirm-payment-type', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  const schema = z.object({
    campaignType: z.enum(['view_pay', 'pool']),
    viewRateUnit: z.coerce.number().int().min(1).max(10000000).optional().default(1000),
    cpmRate: z.union([z.coerce.number().min(0).max(500000), z.null(), z.literal('')]).optional().default(0),
    minViewsThreshold: z.coerce.number().int().min(0).max(10000000).optional().default(0),
    maxPayoutPerClip: z.union([z.coerce.number().positive().max(10000000), z.null(), z.literal('')]).optional(),
    poolAllocationMethod: z.enum(['proportional', 'rank_based']).optional(),
    poolRewardTiers: z.array(poolTierSchema).max(50).optional().default([]),
    poolIndividualCap: z.union([z.coerce.number().positive().max(10000000), z.null(), z.literal('')]).optional(),
    poolMinViewsPerClipper: z.coerce.number().int().min(0).max(10000000).optional().default(0),
    reviewNote: z.string().trim().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    const d = parsed.data;
    if (existing.poolDistributionStatus === 'distributed') {
      res.status(409).json({ error: 'Cannot change payment type after pool rewards have already been distributed.' });
      return;
    }

    if (d.campaignType === 'view_pay') {
      if (Number(d.cpmRate || 0) <= 0) {
        res.status(400).json({ error: 'View Type requires a reward rate greater than zero.' });
        return;
      }
    } else {
      if (d.poolAllocationMethod !== 'proportional' && d.poolAllocationMethod !== 'rank_based') {
        res.status(400).json({ error: 'Pool Type requires selecting proportional or rank-based allocation.' });
        return;
      }
      if (d.poolAllocationMethod === 'rank_based') {
        if (!d.poolRewardTiers || d.poolRewardTiers.length === 0) {
          res.status(400).json({ error: 'Rank-based Pool Type requires at least one reward tier.' });
          return;
        }
        const sum = d.poolRewardTiers.reduce((acc, t) => acc + Number(t.amount), 0);
        if (Math.round(sum * 100) / 100 > Math.round(Number(existing.totalBudget) * 100) / 100) {
          res.status(400).json({ error: `Sum of rank rewards (${sum.toFixed(2)}) exceeds the pool (${existing.totalBudget}).` });
          return;
        }
      }
    }

    const isViewPay = d.campaignType === 'view_pay';
    const [updated] = await db
      .update(campaigns)
      .set({
        campaignType: d.campaignType,
        viewRateUnit: isViewPay ? d.viewRateUnit : 1000,
        cpmRate: isViewPay ? Number(d.cpmRate).toFixed(2) : '0.00',
        minViewsThreshold: isViewPay ? d.minViewsThreshold : 0,
        maxPayoutPerClip:
          isViewPay && d.maxPayoutPerClip !== null && d.maxPayoutPerClip !== undefined && d.maxPayoutPerClip !== ''
            ? Number(d.maxPayoutPerClip).toFixed(2)
            : null,
        poolAllocationMethod: isViewPay ? 'unconfigured' : d.poolAllocationMethod!,
        poolRewardTiers:
          !isViewPay && d.poolAllocationMethod === 'rank_based'
            ? [...d.poolRewardTiers].sort((a, b) => a.rank - b.rank)
            : [],
        poolIndividualCap:
          !isViewPay && d.poolIndividualCap !== null && d.poolIndividualCap !== undefined && d.poolIndividualCap !== ''
            ? Number(d.poolIndividualCap).toFixed(2)
            : null,
        poolMinViewsPerClipper: !isViewPay ? d.poolMinViewsPerClipper : 0,
        paymentTypeNeedsReview: false,
        paymentTypeReviewNote: d.reviewNote || `Confirmed as ${isViewPay ? 'View Type' : `Pool Type (${d.poolAllocationMethod})`}`,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'campaign.payment_type_confirmed',
      entityType: 'campaign',
      entityId: id,
      metadata: {
        campaignType: updated.campaignType,
        poolAllocationMethod: updated.poolAllocationMethod,
        viewRateUnit: updated.viewRateUnit,
        cpmRate: updated.cpmRate,
        reviewNote: updated.paymentTypeReviewNote,
      },
    });

    res.json({ campaign: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to confirm campaign payment type');
  }
});

// ADMIN: Preview Pool Type Distribution (read-only server calculation)
app.get('/api/admin/campaigns/:id/pool-preview', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  try {
    const [camp] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    if (camp.campaignType !== 'pool') {
      res.status(400).json({ error: 'Pool preview is only available for Pool Type campaigns.' });
      return;
    }
    const [eligibleSubs, allSubStatuses] = await Promise.all([
      db
        .select({
          submissionId: submissions.id,
          clipperId: submissions.clipperId,
          clipperName: users.displayName,
          videoTitle: submissions.videoTitle,
          eligibleViews: submissions.finalEligibleViews,
          status: submissions.status,
        })
        .from(submissions)
        .innerJoin(users, eq(submissions.clipperId, users.id))
        .where(and(eq(submissions.campaignId, id), eq(submissions.status, 'verified'))),
      db
        .select({ status: submissions.status })
        .from(submissions)
        .where(eq(submissions.campaignId, id)),
    ]);

    const readiness = evaluatePoolDistributionReadiness({
      campaignType: camp.campaignType,
      paymentTypeNeedsReview: camp.paymentTypeNeedsReview,
      poolAllocationMethod: camp.poolAllocationMethod,
      poolDistributionStatus: camp.poolDistributionStatus,
      submissionStatuses: allSubStatuses.map((s) => s.status),
    });

    const preview = calculatePoolDistribution({
      totalPool: Number(camp.totalBudget),
      alreadyDistributed: Number(camp.spentAmount),
      allocationMethod: camp.poolAllocationMethod as 'proportional' | 'rank_based' | 'unconfigured',
      rewardTiers: (camp.poolRewardTiers ?? []) as PoolRewardTier[],
      individualCap: camp.poolIndividualCap ? Number(camp.poolIndividualCap) : null,
      minViewsPerClipper: camp.poolMinViewsPerClipper ?? 0,
      entries: eligibleSubs.map((s) => ({
        submissionId: s.submissionId,
        clipperId: s.clipperId,
        clipperName: s.clipperName,
        videoTitle: s.videoTitle,
        eligibleViews: Number(s.eligibleViews || 0),
      })),
    });

    res.json({
      campaign: {
        id: camp.id,
        title: camp.title,
        currency: camp.currency,
        campaignType: camp.campaignType,
        status: camp.status,
        totalBudget: camp.totalBudget,
        spentAmount: camp.spentAmount,
        poolAllocationMethod: camp.poolAllocationMethod,
        poolRewardTiers: camp.poolRewardTiers,
        poolIndividualCap: camp.poolIndividualCap,
        poolMinViewsPerClipper: camp.poolMinViewsPerClipper,
        poolDistributionStatus: camp.poolDistributionStatus,
        paymentTypeNeedsReview: camp.paymentTypeNeedsReview,
      },
      preview,
      readiness,
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to compute pool preview');
  }
});

// ADMIN: Atomic Pool Type Distribution & Transactional Wallet Credit
app.post('/api/admin/campaigns/:id/distribute-pool', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid campaign ID' });
    return;
  }
  try {
    const admin = req.appUser!;
    const outcome = await db.transaction(async (tx) => {
      const [camp] = await tx.select().from(campaigns).where(eq(campaigns.id, id)).for('update').limit(1);
      if (!camp) throw new Error('CAMP_NOT_FOUND');
      if (camp.campaignType !== 'pool') throw new Error('NOT_POOL_CAMPAIGN');
      if (camp.paymentTypeNeedsReview) throw new Error('PAYMENT_TYPE_NEEDS_REVIEW');
      if (camp.poolAllocationMethod === 'unconfigured') throw new Error('POOL_UNCONFIGURED');
      if (camp.poolDistributionStatus === 'distributed') throw new Error('ALREADY_DISTRIBUTED');

      const allCampaignSubs = await tx
        .select({ id: submissions.id, status: submissions.status })
        .from(submissions)
        .where(eq(submissions.campaignId, id))
        .for('update');

      const readiness = evaluatePoolDistributionReadiness({
        campaignType: camp.campaignType,
        paymentTypeNeedsReview: camp.paymentTypeNeedsReview,
        poolAllocationMethod: camp.poolAllocationMethod,
        poolDistributionStatus: camp.poolDistributionStatus,
        submissionStatuses: allCampaignSubs.map((s) => s.status),
      });
      if (!readiness.allowed) {
        if (readiness.pendingCount > 0) {
          throw new Error(`POOL_PENDING_SUBS:${readiness.reason}`);
        }
        if (readiness.verifiedCount === 0) {
          throw new Error('NO_VERIFIED_SUBMISSIONS');
        }
      }

      const lockedSubs = await tx
        .select()
        .from(submissions)
        .where(and(eq(submissions.campaignId, id), eq(submissions.status, 'verified')))
        .for('update');

      if (lockedSubs.length === 0) throw new Error('NO_VERIFIED_SUBMISSIONS');

      // Guard against duplicate credits on any submission already credited in wallet_transactions
      const subIds = lockedSubs.map((s) => s.id);
      const existingCredits = await tx
        .select({ submissionId: walletTransactions.submissionId })
        .from(walletTransactions)
        .where(and(inArray(walletTransactions.submissionId, subIds), eq(walletTransactions.txType, 'earning_credit')));
      const creditedSet = new Set(existingCredits.map((c) => c.submissionId).filter(Boolean));
      const uncreditedSubs = lockedSubs.filter((s) => !creditedSet.has(s.id));
      if (uncreditedSubs.length === 0) throw new Error('ALREADY_DISTRIBUTED');

      const dist = calculatePoolDistribution({
        totalPool: Number(camp.totalBudget),
        alreadyDistributed: Number(camp.spentAmount),
        allocationMethod: camp.poolAllocationMethod as 'proportional' | 'rank_based' | 'unconfigured',
        rewardTiers: (camp.poolRewardTiers ?? []) as PoolRewardTier[],
        individualCap: camp.poolIndividualCap ? Number(camp.poolIndividualCap) : null,
        minViewsPerClipper: camp.poolMinViewsPerClipper ?? 0,
        entries: uncreditedSubs.map((s) => ({
          submissionId: s.id,
          clipperId: s.clipperId,
          videoTitle: s.videoTitle,
          eligibleViews: Number(s.finalEligibleViews || 0),
        })),
      });

      if (dist.error) throw new Error(`POOL_ERROR:${dist.error}`);
      if (dist.totalDistributed > dist.distributablePool) throw new Error('POOL_OVERFLOW');

      const paidResults: Array<{ clipperId: number; submissionId: number; amount: number; rank: number | null; sharePercent: number }> = [];
      for (const payout of dist.payouts) {
        const subNote =
          camp.poolAllocationMethod === 'rank_based'
            ? `Pool Type (rank-based): Rank #${payout.rank} reward from ${camp.currency} ${Number(camp.totalBudget).toFixed(2)} pool${payout.capApplied !== 'none' ? ` (${payout.capApplied})` : ''}`
            : `Pool Type (proportional): ${payout.sharePercent.toFixed(2)}% share (${payout.eligibleViews.toLocaleString('en-IN')} / ${dist.totalEligibleViews.toLocaleString('en-IN')} views) of ${camp.currency} ${dist.distributablePool.toFixed(2)} pool${payout.capApplied !== 'none' ? ` (${payout.capApplied})` : ''}`;

        await tx
          .update(submissions)
          .set({
            status: 'paid',
            payoutModel: 'pool',
            poolRank: payout.rank,
            poolSharePercent: payout.sharePercent.toFixed(4),
            calculatedEarnings: payout.finalReward.toFixed(2),
            reviewNotes: subNote,
            finalizedAt: new Date(),
            finalizedById: admin.id,
            updatedAt: new Date(),
          })
          .where(eq(submissions.id, payout.submissionId));

        if (payout.finalReward > 0) {
          const currentBal = await getUserLedgerBalance(tx, payout.clipperId, camp.currency);
          const nextBal = Math.round((currentBal + payout.finalReward) * 100) / 100;
          await tx.insert(walletTransactions).values({
            userId: payout.clipperId,
            currency: camp.currency,
            txType: 'earning_credit',
            amount: payout.finalReward.toFixed(2),
            balanceAfter: nextBal.toFixed(2),
            submissionId: payout.submissionId,
            referenceNote: subNote,
            createdById: admin.id,
          });
          paidResults.push({
            clipperId: payout.clipperId,
            submissionId: payout.submissionId,
            amount: payout.finalReward,
            rank: payout.rank,
            sharePercent: payout.sharePercent,
          });
        }
      }

      const nextSpent = Math.round((Number(camp.spentAmount) + dist.totalDistributed) * 100) / 100;
      const [updatedCamp] = await tx
        .update(campaigns)
        .set({
          spentAmount: nextSpent.toFixed(2),
          poolDistributionStatus: 'distributed',
          poolDistributedAt: new Date(),
          poolDistributedById: admin.id,
          // Keep archived campaigns archived after payout distribution.
          status: camp.status === 'archived' ? 'archived' : 'completed',
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, camp.id))
        .returning();

      return { campaign: updatedCamp, distribution: dist, paidResults };
    });

    for (const p of outcome.paidResults) {
      await notifyUser({
        userId: p.clipperId,
        title: 'Pool reward credited',
        body: `You earned ${outcome.campaign.currency} ${p.amount.toFixed(2)} from the "${outcome.campaign.title}" Pool Type distribution (${outcome.campaign.poolAllocationMethod === 'rank_based' ? `Rank #${p.rank}` : `${p.sharePercent.toFixed(2)}% share`}).`,
        category: 'wallet',
        linkRoute: 'wallet',
      });
    }

    await writeAuditLog({
      actor: admin,
      action: 'campaign.pool_distributed',
      entityType: 'campaign',
      entityId: id,
      metadata: {
        allocationMethod: outcome.campaign.poolAllocationMethod,
        totalDistributed: outcome.distribution.totalDistributed,
        remainingPool: outcome.distribution.remainingPool,
        recipientCount: outcome.paidResults.length,
        currency: outcome.campaign.currency,
      },
    });

    res.json(outcome);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'CAMP_NOT_FOUND') return res.status(404).json({ error: 'Campaign not found' });
      if (error.message === 'NOT_POOL_CAMPAIGN') return res.status(400).json({ error: 'Only Pool Type campaigns can run pool distribution.' });
      if (error.message === 'PAYMENT_TYPE_NEEDS_REVIEW') return res.status(409).json({ error: 'Confirm this campaign payment type before distributing rewards.' });
      if (error.message === 'POOL_UNCONFIGURED') return res.status(409).json({ error: 'Configure a pool allocation method before distributing rewards.' });
      if (error.message === 'ALREADY_DISTRIBUTED') return res.status(409).json({ error: 'This pool has already been distributed.' });
      if (error.message === 'NO_VERIFIED_SUBMISSIONS') return res.status(400).json({ error: 'Verify at least one eligible clip before distributing the pool.' });
      if (error.message.startsWith('POOL_PENDING_SUBS:')) return res.status(409).json({ error: error.message.slice(18) });
      if (error.message === 'POOL_OVERFLOW') return res.status(409).json({ error: 'Calculated distribution exceeds available pool.' });
      if (error.message.startsWith('POOL_ERROR:')) return res.status(400).json({ error: error.message.slice(11) });
    }
    handleDbError(res, error, 'Failed to distribute pool rewards');
  }
});

app.get('/api/admin/applications', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: campaignApplications.id,
        campaignId: campaignApplications.campaignId,
        campaignTitle: campaigns.title,
        clipperId: campaignApplications.clipperId,
        clipperName: users.displayName,
        clipperEmail: users.email,
        status: campaignApplications.status,
        joinedAt: campaignApplications.joinedAt,
      })
      .from(campaignApplications)
      .innerJoin(campaigns, eq(campaignApplications.campaignId, campaigns.id))
      .innerJoin(users, eq(campaignApplications.clipperId, users.id))
      .orderBy(desc(campaignApplications.joinedAt));
    res.json({ applications: rows });
  } catch (error) {
    handleDbError(res, error, 'Failed to load campaign applications');
  }
});

app.get('/api/admin/submissions', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const statusFilter = String(req.query['status'] ?? '').trim();
    const rows = await db
      .select({
        id: submissions.id,
        campaignId: submissions.campaignId,
        campaignTitle: campaigns.title,
        campaignType: campaigns.campaignType,
        viewRateUnit: campaigns.viewRateUnit,
        campaignCpm: campaigns.cpmRate,
        campaignBudget: campaigns.totalBudget,
        campaignSpent: campaigns.spentAmount,
        minViewsThreshold: campaigns.minViewsThreshold,
        maxPayoutPerClip: campaigns.maxPayoutPerClip,
        poolAllocationMethod: campaigns.poolAllocationMethod,
        poolRewardTiers: campaigns.poolRewardTiers,
        poolIndividualCap: campaigns.poolIndividualCap,
        poolMinViewsPerClipper: campaigns.poolMinViewsPerClipper,
        poolDistributionStatus: campaigns.poolDistributionStatus,
        paymentTypeNeedsReview: campaigns.paymentTypeNeedsReview,
        verificationWindowDays: campaigns.verificationWindowDays,
        clipperId: submissions.clipperId,
        clipperName: users.displayName,
        clipperEmail: users.email,
        platform: submissions.platform,
        videoUrl: submissions.videoUrl,
        videoTitle: submissions.videoTitle,
        captionNotes: submissions.captionNotes,
        publishedDate: submissions.publishedDate,
        currency: submissions.currency,
        reportedViews: submissions.reportedViews,
        currentTrackedViews: submissions.currentTrackedViews,
        finalEligibleViews: submissions.finalEligibleViews,
        calculatedEarnings: submissions.calculatedEarnings,
        payoutModel: submissions.payoutModel,
        poolRank: submissions.poolRank,
        poolSharePercent: submissions.poolSharePercent,
        verificationDay: submissions.verificationDay,
        status: submissions.status,
        fraudReason: submissions.fraudReason,
        reviewNotes: submissions.reviewNotes,
        finalizedAt: submissions.finalizedAt,
        createdAt: submissions.createdAt,
      })
      .from(submissions)
      .innerJoin(campaigns, eq(submissions.campaignId, campaigns.id))
      .innerJoin(users, eq(submissions.clipperId, users.id))
      .where(statusFilter && statusFilter !== 'all' ? eq(submissions.status, statusFilter) : undefined)
      .orderBy(desc(submissions.createdAt));

    const ids = rows.map((r) => r.id);
    const snapsMap = new Map<number, (typeof verificationSnapshots.$inferSelect)[]>();
    if (ids.length > 0) {
      const snaps = await db
        .select()
        .from(verificationSnapshots)
        .where(inArray(verificationSnapshots.submissionId, ids))
        .orderBy(verificationSnapshots.dayNumber, verificationSnapshots.recordedAt);
      for (const s of snaps) {
        const list = snapsMap.get(s.submissionId) ?? [];
        list.push(s);
        snapsMap.set(s.submissionId, list);
      }
    }

    res.json({
      submissions: rows.map((r) => {
        const rawSnaps = snapsMap.get(r.id) ?? [];
        const annotatedSnaps = rawSnaps.map((sn) => ({
          ...sn,
          isLate: isSnapshotLate(r.createdAt, sn.dayNumber, sn.recordedAt),
        }));
        const eligibility = getFinalizeEligibility({
          status: r.status,
          paymentTypeNeedsReview: r.paymentTypeNeedsReview,
          campaignWindowDays: r.verificationWindowDays,
          submittedAt: r.createdAt,
          snapshotDayNumbers: rawSnaps.map((sn) => sn.dayNumber),
        });
        return {
          ...r,
          snapshots: annotatedSnaps,
          requiredDays: eligibility.requiredDays,
          snapshotCount: eligibility.recordedDayCount,
          missingDays: eligibility.missingDays,
          daysElapsed: eligibility.daysElapsed,
          canFinalize: eligibility.eligible,
          finalizeBlockedReason: eligibility.reason,
        };
      }),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load admin submissions');
  }
});

// Add verification snapshot (Day 1..campaign window, max 30; enforces full 24h elapsed per day & late-entry note)
app.post('/api/admin/submissions/:id/snapshots', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid submission ID' });
    return;
  }
  const schema = z.object({
    dayNumber: z.coerce.number().int().min(1).max(MAX_VERIFICATION_WINDOW_DAYS),
    recordedViews: z.coerce.number().int().min(0).max(500000000),
    proofUrl: optionalSafeUrlSchema.optional().default(''),
    verifierNote: z.string().trim().max(500).optional().default(''),
    suspiciousFlag: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, id)).limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }
    const [camp] = await db
      .select({ verificationWindowDays: campaigns.verificationWindowDays })
      .from(campaigns)
      .where(eq(campaigns.id, sub.campaignId))
      .limit(1);
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const existingSnaps = await db
      .select({
        dayNumber: verificationSnapshots.dayNumber,
        recordedViews: verificationSnapshots.recordedViews,
        recordedAt: verificationSnapshots.recordedAt,
      })
      .from(verificationSnapshots)
      .where(eq(verificationSnapshots.submissionId, id))
      .orderBy(desc(verificationSnapshots.recordedAt));

    const check = canRecordSnapshotDay({
      status: sub.status,
      dayNumber: parsed.data.dayNumber,
      campaignWindowDays: camp.verificationWindowDays,
      existingDayNumbers: existingSnaps.map((s) => s.dayNumber),
      submittedAt: sub.createdAt,
      lastRecordedAt: existingSnaps[0]?.recordedAt ?? null,
      verifierNote: parsed.data.verifierNote,
    });
    if (!check.allowed) {
      res.status(409).json({
        error: check.reason || 'Snapshot cannot be recorded right now.',
        isLate: check.isLate,
        dueAtIso: check.dueAtIso,
        nextAllowedAtIso: check.nextAllowedAtIso,
        requiredDays: check.requiredDays,
      });
      return;
    }

    const prevViews = existingSnaps[0]?.recordedViews ?? 0;
    const delta = parsed.data.recordedViews - prevViews;

    const [snapshot] = await db
      .insert(verificationSnapshots)
      .values({
        submissionId: id,
        dayNumber: parsed.data.dayNumber,
        recordedViews: parsed.data.recordedViews,
        deltaViews: delta,
        proofUrl: parsed.data.proofUrl,
        verifierNote: parsed.data.verifierNote,
        suspiciousFlag: parsed.data.suspiciousFlag,
        recordedById: req.appUser!.id,
      })
      .returning();

    const distinctDays = new Set(existingSnaps.map((s) => s.dayNumber));
    distinctDays.add(parsed.data.dayNumber);
    const actualDayCount = distinctDays.size;

    const nextStatus = parsed.data.suspiciousFlag ? 'flagged' : 'in_verification';

    await db
      .update(submissions)
      .set({
        currentTrackedViews: parsed.data.recordedViews,
        verificationDay: actualDayCount,
        status: nextStatus,
        ...(parsed.data.suspiciousFlag
          ? { fraudReason: parsed.data.verifierNote || 'Suspicious view growth flagged on Day ' + parsed.data.dayNumber }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(submissions.id, id));

    const derivedLate = isSnapshotLate(sub.createdAt, snapshot.dayNumber, snapshot.recordedAt);

    await writeAuditLog({
      actor: req.appUser,
      action: 'verification.snapshot_added',
      entityType: 'submission',
      entityId: id,
      metadata: {
        dayNumber: parsed.data.dayNumber,
        recordedViews: parsed.data.recordedViews,
        suspiciousFlag: parsed.data.suspiciousFlag,
        isLate: derivedLate,
      },
    });

    res.status(201).json({ snapshot: { ...snapshot, isLate: derivedLate }, isLate: derivedLate });
  } catch (error) {
    handleDbError(res, error, 'Failed to record verification snapshot');
  }
});

// Detailed Fraud & Risk Investigation endpoint (real DB data only)
app.get('/api/admin/submissions/:id/investigation', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid submission ID' });
    return;
  }
  try {
    const rows = await db
      .select({
        submission: submissions,
        campaignTitle: campaigns.title,
        campaignType: campaigns.campaignType,
        campaignStatus: campaigns.status,
        campaignCurrency: campaigns.currency,
        campaignCpm: campaigns.cpmRate,
        viewRateUnit: campaigns.viewRateUnit,
        campaignBudget: campaigns.totalBudget,
        campaignSpent: campaigns.spentAmount,
        minViewsThreshold: campaigns.minViewsThreshold,
        maxPayoutPerClip: campaigns.maxPayoutPerClip,
        poolAllocationMethod: campaigns.poolAllocationMethod,
        paymentTypeNeedsReview: campaigns.paymentTypeNeedsReview,
        brandDisplayName: campaigns.brandDisplayName,
        clipperName: users.displayName,
        clipperEmail: users.email,
        clipperCity: users.city,
        clipperStatus: users.status,
        clipperJoinedAt: users.createdAt,
      })
      .from(submissions)
      .innerJoin(campaigns, eq(submissions.campaignId, campaigns.id))
      .innerJoin(users, eq(submissions.clipperId, users.id))
      .where(eq(submissions.id, id))
      .limit(1);

    if (rows.length === 0) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }

    const r = rows[0];
    const sub = r.submission;

    const [snaps, historyRows, socialRows, creatorSubs, campaignSubs] = await Promise.all([
      db
        .select({
          id: verificationSnapshots.id,
          submissionId: verificationSnapshots.submissionId,
          dayNumber: verificationSnapshots.dayNumber,
          recordedViews: verificationSnapshots.recordedViews,
          deltaViews: verificationSnapshots.deltaViews,
          proofUrl: verificationSnapshots.proofUrl,
          verifierNote: verificationSnapshots.verifierNote,
          suspiciousFlag: verificationSnapshots.suspiciousFlag,
          recordedById: verificationSnapshots.recordedById,
          recordedAt: verificationSnapshots.recordedAt,
          recorderEmail: users.email,
          recorderName: users.displayName,
        })
        .from(verificationSnapshots)
        .leftJoin(users, eq(verificationSnapshots.recordedById, users.id))
        .where(eq(verificationSnapshots.submissionId, id))
        .orderBy(verificationSnapshots.dayNumber, verificationSnapshots.recordedAt),
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityType, 'submission'), eq(auditLogs.entityId, String(id))))
        .orderBy(desc(auditLogs.createdAt))
        .limit(100),
      sub.socialAccountId
        ? db.select().from(socialAccounts).where(eq(socialAccounts.id, sub.socialAccountId)).limit(1)
        : Promise.resolve([]),
      db
        .select({ status: submissions.status })
        .from(submissions)
        .where(eq(submissions.clipperId, sub.clipperId)),
      db
        .select({
          id: submissions.id,
          videoTitle: submissions.videoTitle,
          status: submissions.status,
          currentTrackedViews: submissions.currentTrackedViews,
          createdAt: submissions.createdAt,
        })
        .from(submissions)
        .where(and(eq(submissions.campaignId, sub.campaignId), eq(submissions.clipperId, sub.clipperId)))
        .orderBy(desc(submissions.createdAt))
        .limit(10),
    ]);

    // Compute real anomaly metrics in recordedAt order (never dayNumber order)
    const orderedMetrics = computeChronologicalSnapshotMetrics(snaps);
    const anomalySummary = computeFraudAnomalySummary(snaps, sub.fraudReason);

    const creatorStats = {
      total: creatorSubs.length,
      verified: creatorSubs.filter((x) => x.status === 'verified' || x.status === 'paid').length,
      flagged: creatorSubs.filter((x) => x.status === 'flagged').length,
      rejected: creatorSubs.filter((x) => x.status === 'rejected').length,
      inVerification: creatorSubs.filter((x) => x.status === 'submitted' || x.status === 'in_verification').length,
    };

    res.json({
      submission: {
        ...sub,
        campaignTitle: r.campaignTitle,
        campaignType: r.campaignType,
        campaignStatus: r.campaignStatus,
        campaignCurrency: r.campaignCurrency,
        campaignCpm: r.campaignCpm,
        viewRateUnit: r.viewRateUnit,
        campaignBudget: r.campaignBudget,
        campaignSpent: r.campaignSpent,
        minViewsThreshold: r.minViewsThreshold,
        maxPayoutPerClip: r.maxPayoutPerClip,
        poolAllocationMethod: r.poolAllocationMethod,
        paymentTypeNeedsReview: r.paymentTypeNeedsReview,
        brandDisplayName: r.brandDisplayName,
        clipperName: r.clipperName,
        clipperEmail: r.clipperEmail,
        clipperCity: r.clipperCity,
        clipperStatus: r.clipperStatus,
        clipperJoinedAt: r.clipperJoinedAt,
      },
      snapshots: orderedMetrics.map((m) => ({
        ...m.snapshot,
        isLate: isSnapshotLate(sub.createdAt, m.snapshot.dayNumber, m.snapshot.recordedAt),
        previousRecordedDay: m.previousRecordedDay,
        previousRecordedViews: m.previousRecordedViews,
        deltaSincePrevRecorded: m.deltaSincePrevRecorded,
        intervalHoursSincePrevRecorded: m.intervalHoursSincePrevRecorded,
        growthRatePercent: m.growthRatePercent,
      })),
      anomalySummary,
      socialAccount: socialRows[0] ?? null,
      creatorStats,
      relatedSubmissions: campaignSubs.filter((x) => x.id !== id),
      decisionHistory: historyRows,
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load submission investigation details');
  }
});

// Transactional Fraud & Risk Decision endpoint
app.post('/api/admin/submissions/:id/fraud-decision', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid submission ID' });
    return;
  }
  const schema = z.object({
    decision: z.enum(['mark_verified', 'reject_fraud', 'request_review']),
    reason: z.string().trim().min(5, 'Provide a clear decision reason (minimum 5 characters)').max(600),
    expectedUpdatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const admin = req.appUser!;
    const out = await db.transaction(async (tx) => {
      const [sub] = await tx.select().from(submissions).where(eq(submissions.id, id)).for('update').limit(1);
      if (!sub) throw new Error('NOT_FOUND');
      if (sub.status === 'verified' || sub.status === 'paid') throw new Error('ALREADY_FINALIZED');
      if (sub.status === 'rejected') throw new Error('ALREADY_REJECTED');

      if (parsed.data.expectedUpdatedAt) {
        const expectedMs = new Date(parsed.data.expectedUpdatedAt).getTime();
        const currentMs = new Date(sub.updatedAt).getTime();
        if (!Number.isNaN(expectedMs) && Math.abs(expectedMs - currentMs) > 1000) {
          throw new Error('CONFLICT');
        }
      }

      const prevStatus = sub.status;
      const prevFraudReason = sub.fraudReason || '';
      const stamp = new Date().toISOString();
      const noteLine = `[${stamp.slice(0, 16).replace('T', ' ')} UTC · ${admin.email}] ${
        parsed.data.decision === 'mark_verified'
          ? 'CLEARED TO VERIFICATION'
          : parsed.data.decision === 'reject_fraud'
            ? 'REJECTED AS FRAUDULENT'
            : 'FURTHER REVIEW REQUESTED'
      }: ${parsed.data.reason}`;
      const combinedNotes = sub.reviewNotes ? `${sub.reviewNotes}\n${noteLine}` : noteLine;

      if (parsed.data.decision === 'mark_verified') {
        const [updated] = await tx
          .update(submissions)
          .set({
            status: 'in_verification',
            fraudReason: '',
            reviewNotes: combinedNotes,
            updatedAt: new Date(),
          })
          .where(eq(submissions.id, id))
          .returning();
        return { updated, prevStatus, prevFraudReason, action: 'submission.fraud_cleared' };
      }

      if (parsed.data.decision === 'reject_fraud') {
        const [updated] = await tx
          .update(submissions)
          .set({
            status: 'rejected',
            finalEligibleViews: 0,
            calculatedEarnings: '0.00',
            reviewNotes: combinedNotes,
            updatedAt: new Date(),
          })
          .where(eq(submissions.id, id))
          .returning();
        return { updated, prevStatus, prevFraudReason, action: 'submission.fraud_rejected' };
      }

      // request_review: keep status 'flagged' and preserve fraudReason + snapshots
      const [updated] = await tx
        .update(submissions)
        .set({
          status: 'flagged',
          reviewNotes: combinedNotes,
          updatedAt: new Date(),
        })
        .where(eq(submissions.id, id))
        .returning();
      return { updated, prevStatus, prevFraudReason, action: 'submission.review_requested' };
    });

    await notifyUser({
      userId: out.updated.clipperId,
      title:
        parsed.data.decision === 'mark_verified'
          ? 'Review cleared — returned to 7-day verification'
          : parsed.data.decision === 'reject_fraud'
            ? 'Submission rejected after fraud review'
            : 'Submission requires additional review',
      body: `"${out.updated.videoTitle}": ${parsed.data.reason}`,
      category: 'submission',
      linkRoute: 'submissions',
    });

    await writeAuditLog({
      actor: admin,
      action: out.action,
      entityType: 'submission',
      entityId: id,
      metadata: {
        decision: parsed.data.decision,
        reason: parsed.data.reason,
        previousStatus: out.prevStatus,
        newStatus: out.updated.status,
        previousFraudReason: out.prevFraudReason,
      },
    });

    res.json({ submission: out.updated });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'NOT_FOUND') return res.status(404).json({ error: 'Submission not found' });
      if (error.message === 'ALREADY_FINALIZED') return res.status(409).json({ error: 'Finalized submissions cannot be modified.' });
      if (error.message === 'ALREADY_REJECTED') return res.status(409).json({ error: 'This submission has already been rejected.' });
      if (error.message === 'CONFLICT') return res.status(409).json({ error: 'This submission was updated by another admin. Refresh and try again.' });
    }
    handleDbError(res, error, 'Failed to record fraud review decision');
  }
});

// Flag / Unflag fraud review (never allows silent unflagging without a recorded reason)
app.post('/api/admin/submissions/:id/flag', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid submission ID' });
    return;
  }
  const schema = z.object({
    flagged: z.boolean(),
    reason: z.string().trim().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);
  if (!parsed.data.flagged && parsed.data.reason.length < 3) {
    res.status(400).json({ error: 'Provide a reason before clearing a fraud flag.' });
    return;
  }

  try {
    const out = await db.transaction(async (tx) => {
      const [sub] = await tx.select().from(submissions).where(eq(submissions.id, id)).for('update').limit(1);
      if (!sub) throw new Error('NOT_FOUND');
      if (sub.status === 'verified' || sub.status === 'paid') throw new Error('FINALIZED');
      if (sub.status === 'rejected') throw new Error('REJECTED');

      const prevFraudReason = sub.fraudReason || '';
      const prevStatus = sub.status;
      const [updated] = await tx
        .update(submissions)
        .set({
          status: parsed.data.flagged ? 'flagged' : 'in_verification',
          fraudReason: parsed.data.flagged ? parsed.data.reason || 'Flagged for manual fraud audit' : '',
          updatedAt: new Date(),
        })
        .where(eq(submissions.id, id))
        .returning();
      return { sub, updated, prevFraudReason, prevStatus };
    });

    await notifyUser({
      userId: out.sub.clipperId,
      title: parsed.data.flagged ? 'Submission under review' : 'Submission cleared for tracking',
      body: parsed.data.flagged
        ? `"${out.sub.videoTitle}" was flagged during manual audit: ${out.updated.fraudReason}`
        : `"${out.sub.videoTitle}" cleared review and returned to 7-day verification.`,
      category: 'submission',
      linkRoute: 'submissions',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: parsed.data.flagged ? 'submission.flagged' : 'submission.unflagged',
      entityType: 'submission',
      entityId: id,
      metadata: {
        reason: parsed.data.reason,
        previousStatus: out.prevStatus,
        newStatus: out.updated.status,
        previousFraudReason: out.prevFraudReason,
      },
    });

    res.json({ submission: out.updated });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'NOT_FOUND') return res.status(404).json({ error: 'Submission not found' });
      if (error.message === 'FINALIZED') return res.status(400).json({ error: 'Finalized submissions cannot be flagged retroactively.' });
      if (error.message === 'REJECTED') return res.status(400).json({ error: 'Rejected submissions cannot be modified.' });
    }
    handleDbError(res, error, 'Failed to update fraud flag');
  }
});

// Reject submission (transactional with duplicate-decision guard)
app.post('/api/admin/submissions/:id/reject', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid submission ID' });
    return;
  }
  const schema = z.object({
    reviewNotes: z.string().trim().min(3, 'Provide a rejection reason').max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const out = await db.transaction(async (tx) => {
      const [sub] = await tx.select().from(submissions).where(eq(submissions.id, id)).for('update').limit(1);
      if (!sub) throw new Error('NOT_FOUND');
      if (sub.status === 'verified' || sub.status === 'paid') throw new Error('FINALIZED');
      if (sub.status === 'rejected') throw new Error('ALREADY_REJECTED');

      const [updated] = await tx
        .update(submissions)
        .set({
          status: 'rejected',
          reviewNotes: parsed.data.reviewNotes,
          finalEligibleViews: 0,
          calculatedEarnings: '0.00',
          updatedAt: new Date(),
        })
        .where(eq(submissions.id, id))
        .returning();
      return { sub, updated };
    });

    await notifyUser({
      userId: out.sub.clipperId,
      title: 'Submission rejected',
      body: `"${out.sub.videoTitle}" was rejected: ${parsed.data.reviewNotes}`,
      category: 'submission',
      linkRoute: 'submissions',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: 'submission.rejected',
      entityType: 'submission',
      entityId: id,
      metadata: { reason: parsed.data.reviewNotes, previousStatus: out.sub.status, newStatus: 'rejected' },
    });

    res.json({ submission: out.updated });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'NOT_FOUND') return res.status(404).json({ error: 'Submission not found' });
      if (error.message === 'FINALIZED') return res.status(400).json({ error: 'Already finalized submissions cannot be rejected.' });
      if (error.message === 'ALREADY_REJECTED') return res.status(409).json({ error: 'This submission has already been rejected.' });
    }
    handleDbError(res, error, 'Failed to reject submission');
  }
});

// ATOMIC FINALIZE ELIGIBLE VIEWS & CREDIT CLIPPER WALLET
app.post('/api/admin/submissions/:id/finalize', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid submission ID' });
    return;
  }
  const schema = z.object({
    finalEligibleViews: z.coerce.number().int().min(0).max(500000000),
    reviewNotes: z.string().trim().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const admin = req.appUser!;
    const outcome = await db.transaction(async (tx) => {
      const [sub] = await tx.select().from(submissions).where(eq(submissions.id, id)).for('update').limit(1);
      if (!sub) throw new Error('SUB_NOT_FOUND');
      if (sub.status === 'verified' || sub.status === 'paid') throw new Error('ALREADY_FINALIZED');
      if (sub.status === 'flagged') throw new Error('STILL_FLAGGED');
      if (sub.status === 'rejected') throw new Error('ALREADY_REJECTED');

      const [camp] = await tx.select().from(campaigns).where(eq(campaigns.id, sub.campaignId)).for('update').limit(1);
      if (!camp) throw new Error('CAMP_NOT_FOUND');
      if (camp.paymentTypeNeedsReview) throw new Error('PAYMENT_TYPE_NEEDS_REVIEW');

      // Enforce full verification window strictly from actual snapshot rows (never submissions.verification_day)
      const subSnaps = await tx
        .select({ dayNumber: verificationSnapshots.dayNumber })
        .from(verificationSnapshots)
        .where(eq(verificationSnapshots.submissionId, sub.id));

      const eligibility = getFinalizeEligibility({
        status: sub.status,
        paymentTypeNeedsReview: camp.paymentTypeNeedsReview,
        campaignWindowDays: camp.verificationWindowDays,
        submittedAt: sub.createdAt,
        snapshotDayNumbers: subSnaps.map((s) => s.dayNumber),
      });
      if (!eligibility.eligible) {
        const err = new Error(`FINALIZE_NOT_ELIGIBLE:${eligibility.reason || 'Verification window not complete.'}`);
        (err as Error & { meta?: Record<string, unknown> }).meta = {
          missingDays: eligibility.missingDays,
          requiredDays: eligibility.requiredDays,
          recordedDayCount: eligibility.recordedDayCount,
          daysElapsed: eligibility.daysElapsed,
        };
        throw err;
      }

      // Guard against duplicate earning credits in ledger
      const [existingCredit] = await tx
        .select({ id: walletTransactions.id })
        .from(walletTransactions)
        .where(and(eq(walletTransactions.submissionId, sub.id), eq(walletTransactions.txType, 'earning_credit')))
        .limit(1);
      if (existingCredit) throw new Error('ALREADY_CREDITED');

      if (camp.campaignType === 'pool') {
        if (camp.poolAllocationMethod === 'unconfigured') throw new Error('POOL_UNCONFIGURED');
        if (camp.poolDistributionStatus === 'distributed') throw new Error('POOL_ALREADY_DISTRIBUTED');

        // Pool Type: verify eligible views ONLY — never calculate or credit using View Type formula!
        const [updatedSub] = await tx
          .update(submissions)
          .set({
            finalEligibleViews: parsed.data.finalEligibleViews,
            currentTrackedViews: Math.max(sub.currentTrackedViews, parsed.data.finalEligibleViews),
            calculatedEarnings: '0.00',
            payoutModel: 'pool',
            verificationDay: eligibility.recordedDayCount,
            status: 'verified',
            reviewNotes:
              parsed.data.reviewNotes ||
              `Views verified for Pool Type (${camp.poolAllocationMethod}) distribution. Payout credits when pool closes.`,
            finalizedAt: new Date(),
            finalizedById: admin.id,
            updatedAt: new Date(),
          })
          .where(eq(submissions.id, id))
          .returning();

        return {
          mode: 'pool_verified' as const,
          submission: updatedSub,
          camp,
          calc: { eligible: true, rawEarnings: 0, finalEarnings: 0, capApplied: 'none' as const },
        };
      }

      // View Type: calculate strictly using (Qualified Verified Views / viewRateUnit) × rewardRate
      const remainingBudget = Math.max(0, Number(camp.totalBudget) - Number(camp.spentAmount));
      const unit = camp.viewRateUnit && camp.viewRateUnit > 0 ? camp.viewRateUnit : 1000;
      const calc = calculateViewTypeEarnings({
        views: parsed.data.finalEligibleViews,
        rewardRate: Number(camp.cpmRate),
        viewRateUnit: unit,
        minViewsThreshold: camp.minViewsThreshold,
        maxPayoutPerClip: camp.maxPayoutPerClip ? Number(camp.maxPayoutPerClip) : null,
        remainingBudget,
      });

      const [updatedSub] = await tx
        .update(submissions)
        .set({
          finalEligibleViews: parsed.data.finalEligibleViews,
          currentTrackedViews: Math.max(sub.currentTrackedViews, parsed.data.finalEligibleViews),
          calculatedEarnings: calc.finalEarnings.toFixed(2),
          payoutModel: 'view_pay',
          verificationDay: eligibility.recordedDayCount,
          status: 'verified',
          reviewNotes:
            parsed.data.reviewNotes ||
            `View Type finalized (${calc.capApplied}): (${parsed.data.finalEligibleViews.toLocaleString('en-IN')} / ${unit.toLocaleString('en-IN')}) × ${camp.currency} ${camp.cpmRate}`,
          finalizedAt: new Date(),
          finalizedById: admin.id,
          updatedAt: new Date(),
        })
        .where(eq(submissions.id, id))
        .returning();

      if (calc.finalEarnings > 0) {
        const nextSpent = Math.round((Number(camp.spentAmount) + calc.finalEarnings) * 100) / 100;
        await tx
          .update(campaigns)
          .set({ spentAmount: nextSpent.toFixed(2), updatedAt: new Date() })
          .where(eq(campaigns.id, camp.id));

        const currentBalance = await getUserLedgerBalance(tx, sub.clipperId, camp.currency);
        const nextBalance = Math.round((currentBalance + calc.finalEarnings) * 100) / 100;

        await tx.insert(walletTransactions).values({
          userId: sub.clipperId,
          currency: camp.currency,
          txType: 'earning_credit',
          amount: calc.finalEarnings.toFixed(2),
          balanceAfter: nextBalance.toFixed(2),
          submissionId: sub.id,
          referenceNote: `View Type: ${parsed.data.finalEligibleViews.toLocaleString('en-IN')} views ÷ ${unit.toLocaleString('en-IN')} × ${camp.currency} ${camp.cpmRate}${calc.capApplied !== 'none' ? ` (${calc.capApplied})` : ''}`,
          createdById: admin.id,
        });
      }

      return { mode: 'view_pay_finalized' as const, submission: updatedSub, camp, calc };
    });

    await notifyUser({
      userId: outcome.submission.clipperId,
      title: outcome.mode === 'pool_verified' ? 'Views verified for Pool payout' : 'Earnings verified & credited',
      body:
        outcome.mode === 'pool_verified'
          ? `"${outcome.submission.videoTitle}" verified at ${outcome.submission.finalEligibleViews.toLocaleString('en-IN')} eligible views for Pool Type distribution.`
          : `"${outcome.submission.videoTitle}" finalized at ${outcome.submission.finalEligibleViews.toLocaleString('en-IN')} eligible views. Credited: ${outcome.camp.currency} ${outcome.calc.finalEarnings.toFixed(2)}.`,
      category: outcome.mode === 'pool_verified' ? 'submission' : 'wallet',
      linkRoute: outcome.mode === 'pool_verified' ? 'submissions' : 'wallet',
    });

    await writeAuditLog({
      actor: admin,
      action: outcome.mode === 'pool_verified' ? 'submission.pool_views_verified' : 'submission.finalized',
      entityType: 'submission',
      entityId: id,
      metadata: {
        campaignType: outcome.camp.campaignType,
        finalEligibleViews: outcome.submission.finalEligibleViews,
        earnings: outcome.calc.finalEarnings,
        currency: outcome.camp.currency,
        capApplied: outcome.calc.capApplied,
      },
    });

    res.json(outcome);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'SUB_NOT_FOUND') return res.status(404).json({ error: 'Submission not found' });
      if (error.message === 'CAMP_NOT_FOUND') return res.status(404).json({ error: 'Campaign not found' });
      if (error.message === 'ALREADY_FINALIZED') return res.status(409).json({ error: 'Submission is already finalized.' });
      if (error.message === 'ALREADY_CREDITED') return res.status(409).json({ error: 'A wallet credit already exists for this submission.' });
      if (error.message === 'STILL_FLAGGED') return res.status(400).json({ error: 'Clear the fraud flag before finalizing views.' });
      if (error.message === 'ALREADY_REJECTED') return res.status(400).json({ error: 'Rejected submissions cannot be finalized.' });
      if (error.message === 'PAYMENT_TYPE_NEEDS_REVIEW') return res.status(409).json({ error: 'Confirm this campaign payment type in Campaign Moderation before finalizing.' });
      if (error.message === 'POOL_UNCONFIGURED') return res.status(409).json({ error: 'Configure this Pool Type campaign allocation method before verifying payouts.' });
      if (error.message === 'POOL_ALREADY_DISTRIBUTED') return res.status(409).json({ error: 'This pool has already been distributed.' });
      if (error.message.startsWith('FINALIZE_NOT_ELIGIBLE:')) {
        const meta = (error as Error & { meta?: Record<string, unknown> }).meta ?? {};
        return res.status(409).json({
          error: error.message.slice(22),
          ...meta,
        });
      }
    }
    handleDbError(res, error, 'Failed to finalize eligible views');
  }
});

// Admin Wallet Manual Adjustment
app.post('/api/admin/wallet/adjust', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const schema = z.object({
    userId: z.coerce.number().int().positive(),
    currency: z.enum(['INR', 'USD']),
    amount: z.coerce.number().refine((v) => v !== 0, 'Adjustment amount must be non-zero'),
    referenceNote: z.string().trim().min(4, 'Add a reason for this ledger adjustment').max(300),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const admin = req.appUser!;
    const rounded = Math.round(parsed.data.amount * 100) / 100;
    const txRow = await db.transaction(async (tx) => {
      const [targetUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, parsed.data.userId))
        .for('update')
        .limit(1);
      if (!targetUser) throw new Error('USER_NOT_FOUND');
      const curr = await getUserLedgerBalance(tx, parsed.data.userId, parsed.data.currency);
      const next = Math.round((curr + rounded) * 100) / 100;
      if (next < 0) throw new Error('NEGATIVE_BALANCE');

      const [created] = await tx
        .insert(walletTransactions)
        .values({
          userId: parsed.data.userId,
          currency: parsed.data.currency,
          txType: 'admin_adjustment',
          amount: rounded.toFixed(2),
          balanceAfter: next.toFixed(2),
          referenceNote: parsed.data.referenceNote,
          createdById: admin.id,
        })
        .returning();
      return created;
    });

    await notifyUser({
      userId: parsed.data.userId,
      title: 'Wallet adjustment recorded',
      body: `${parsed.data.currency} ${rounded > 0 ? '+' : ''}${rounded.toFixed(2)}: ${parsed.data.referenceNote}`,
      category: 'wallet',
      linkRoute: 'wallet',
    });

    await writeAuditLog({
      actor: admin,
      action: 'wallet.adjusted',
      entityType: 'user',
      entityId: parsed.data.userId,
      metadata: { currency: parsed.data.currency, amount: rounded, note: parsed.data.referenceNote },
    });

    res.status(201).json({ transaction: txRow });
  } catch (error) {
    if (error instanceof Error && error.message === 'USER_NOT_FOUND') {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (error instanceof Error && error.message === 'NEGATIVE_BALANCE') {
      res.status(400).json({ error: 'Adjustment would create a negative wallet balance.' });
      return;
    }
    handleDbError(res, error, 'Failed to adjust wallet');
  }
});

// Admin Withdrawals & Payment Confirmation
app.get('/api/admin/withdrawals', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        withdrawal: withdrawalRequests,
        userName: users.displayName,
        userEmail: users.email,
      })
      .from(withdrawalRequests)
      .innerJoin(users, eq(withdrawalRequests.userId, users.id))
      .orderBy(desc(withdrawalRequests.createdAt));

    const payRows = await db.select().from(paymentRecords);
    const payMap = new Map(payRows.map((p) => [p.withdrawalId, p]));

    res.json({
      withdrawals: rows.map((r) => ({
        ...r.withdrawal,
        userName: r.userName,
        userEmail: r.userEmail,
        paymentRecord: payMap.get(r.withdrawal.id) ?? null,
      })),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load withdrawals');
  }
});

app.post('/api/admin/withdrawals/:id/action', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid withdrawal ID' });
    return;
  }
  const schema = z.object({
    action: z.enum(['approve', 'processing', 'reject', 'confirm_paid']),
    adminNotes: z.string().trim().max(500).optional().default(''),
    utrReference: z.string().trim().max(120).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  if (parsed.data.action === 'confirm_paid' && parsed.data.utrReference.length < 4) {
    res.status(400).json({ error: 'Enter the UTR / bank transfer reference ID to confirm payment.' });
    return;
  }

  try {
    const admin = req.appUser!;
    const out = await db.transaction(async (tx) => {
      const [w] = await tx.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, id)).for('update').limit(1);
      if (!w) throw new Error('NOT_FOUND');
      const txCheck = canTransitionWithdrawal(w.status, parsed.data.action);
      if (!txCheck.allowed) {
        throw new Error(`INVALID_TRANSITION:${txCheck.reason || 'Invalid withdrawal transition.'}`);
      }

      if (parsed.data.action === 'reject') {
        const [updated] = await tx
          .update(withdrawalRequests)
          .set({
            status: 'rejected',
            adminNotes: parsed.data.adminNotes || 'Rejected by admin',
            reviewedById: admin.id,
            reviewedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(withdrawalRequests.id, id))
          .returning();

        const curr = await getUserLedgerBalance(tx, w.userId, w.currency);
        const amt = Number(w.amount);
        await tx.insert(walletTransactions).values({
          userId: w.userId,
          currency: w.currency,
          txType: 'withdrawal_refund',
          amount: amt.toFixed(2),
          balanceAfter: (Math.round((curr + amt) * 100) / 100).toFixed(2),
          withdrawalId: w.id,
          referenceNote: `Refund for rejected withdrawal #${w.id}: ${parsed.data.adminNotes || 'See notes'}`,
          createdById: admin.id,
        });

        return { withdrawal: updated, payment: null };
      }

      if (parsed.data.action === 'confirm_paid') {
        const [updated] = await tx
          .update(withdrawalRequests)
          .set({
            status: 'paid',
            adminNotes: parsed.data.adminNotes || 'Payment confirmed',
            reviewedById: admin.id,
            reviewedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(withdrawalRequests.id, id))
          .returning();

        const [payment] = await tx
          .insert(paymentRecords)
          .values({
            withdrawalId: w.id,
            userId: w.userId,
            currency: w.currency,
            paidAmount: w.amount,
            payoutMethod: w.payoutMethod,
            utrReference: parsed.data.utrReference,
            notes: parsed.data.adminNotes,
            confirmedById: admin.id,
          })
          .returning();

        // Lock user row so balance_after stays accurate against concurrent ledger writes
        await tx.select({ id: users.id }).from(users).where(eq(users.id, w.userId)).for('update');
        const unchangedBalance = await getUserLedgerBalance(tx, w.userId, w.currency);
        await tx.insert(walletTransactions).values({
          userId: w.userId,
          currency: w.currency,
          txType: 'withdrawal_paid',
          amount: '0.00',
          balanceAfter: unchangedBalance.toFixed(2),
          withdrawalId: w.id,
          referenceNote: `Payout settled for withdrawal #${w.id} (Ref: ${parsed.data.utrReference}) — hold already deducted`,
          createdById: admin.id,
        });

        return { withdrawal: updated, payment };
      }

      const nextStatus = parsed.data.action === 'approve' ? 'approved' : 'processing';
      const [updated] = await tx
        .update(withdrawalRequests)
        .set({
          status: nextStatus,
          adminNotes: parsed.data.adminNotes,
          reviewedById: admin.id,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(withdrawalRequests.id, id))
        .returning();

      return { withdrawal: updated, payment: null };
    });

    await notifyUser({
      userId: out.withdrawal.userId,
      title:
        parsed.data.action === 'confirm_paid'
          ? 'Payment confirmed'
          : parsed.data.action === 'reject'
            ? 'Withdrawal rejected & refunded'
            : `Withdrawal ${out.withdrawal.status}`,
      body:
        parsed.data.action === 'confirm_paid'
          ? `${out.withdrawal.currency} ${out.withdrawal.amount} settled. Ref: ${parsed.data.utrReference}`
          : parsed.data.action === 'reject'
            ? `${out.withdrawal.currency} ${out.withdrawal.amount} returned to your available wallet.`
            : `Your withdrawal of ${out.withdrawal.currency} ${out.withdrawal.amount} is now ${out.withdrawal.status}.`,
      category: 'wallet',
      linkRoute: 'wallet',
    });

    await writeAuditLog({
      actor: admin,
      action: `withdrawal.${parsed.data.action}`,
      entityType: 'withdrawal',
      entityId: id,
      metadata: {
        amount: out.withdrawal.amount,
        currency: out.withdrawal.currency,
        utrReference: parsed.data.utrReference,
      },
    });

    res.json(out);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'NOT_FOUND') return res.status(404).json({ error: 'Withdrawal request not found' });
      if (error.message === 'ALREADY_CLOSED') return res.status(409).json({ error: 'This withdrawal is already finalized.' });
      if (error.message.startsWith('INVALID_TRANSITION:')) return res.status(409).json({ error: error.message.slice(19) });
    }
    handleDbError(res, error, 'Failed to process withdrawal action');
  }
});

app.get('/api/admin/payments', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        payment: paymentRecords,
        userName: users.displayName,
        userEmail: users.email,
      })
      .from(paymentRecords)
      .innerJoin(users, eq(paymentRecords.userId, users.id))
      .orderBy(desc(paymentRecords.paidAt));
    res.json({
      payments: rows.map((r) => ({ ...r.payment, userName: r.userName, userEmail: r.userEmail })),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load payment records');
  }
});

app.get('/api/admin/audit-logs', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
    res.json({ logs: rows });
  } catch (error) {
    handleDbError(res, error, 'Failed to load audit logs');
  }
});

app.get('/api/admin/settings', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const settings = await getPlatformSettings();
    res.json({ settings });
  } catch (error) {
    handleDbError(res, error, 'Failed to load platform settings');
  }
});

app.patch('/api/admin/settings', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const schema = z.object({
    usdToInrRate: z.coerce.number().positive().max(1000).optional(),
    verificationWindowDays: z.coerce
      .number()
      .int()
      .min(MIN_VERIFICATION_WINDOW_DAYS, `Verification window must be at least ${MIN_VERIFICATION_WINDOW_DAYS} days.`)
      .max(MAX_VERIFICATION_WINDOW_DAYS)
      .optional(),
    minWithdrawalInr: z.coerce.number().min(0).max(100000).optional(),
    minWithdrawalUsd: z.coerce.number().min(0).max(10000).optional(),
    allowBrandRegistration: z.boolean().optional(),
    allowClipperRegistration: z.boolean().optional(),
    platformAnnouncement: z.string().trim().max(400).optional(),
    supportEmail: z.string().trim().email().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const current = await getPlatformSettings();
    const [updated] = await db
      .update(platformSettings)
      .set({
        ...(parsed.data.usdToInrRate !== undefined ? { usdToInrRate: parsed.data.usdToInrRate } : {}),
        ...(parsed.data.verificationWindowDays !== undefined
          ? { verificationWindowDays: parsed.data.verificationWindowDays }
          : {}),
        ...(parsed.data.minWithdrawalInr !== undefined
          ? { minWithdrawalInr: parsed.data.minWithdrawalInr.toFixed(2) }
          : {}),
        ...(parsed.data.minWithdrawalUsd !== undefined
          ? { minWithdrawalUsd: parsed.data.minWithdrawalUsd.toFixed(2) }
          : {}),
        ...(parsed.data.allowBrandRegistration !== undefined
          ? { allowBrandRegistration: parsed.data.allowBrandRegistration }
          : {}),
        ...(parsed.data.allowClipperRegistration !== undefined
          ? { allowClipperRegistration: parsed.data.allowClipperRegistration }
          : {}),
        ...(parsed.data.platformAnnouncement !== undefined
          ? { platformAnnouncement: parsed.data.platformAnnouncement }
          : {}),
        ...(parsed.data.supportEmail !== undefined ? { supportEmail: parsed.data.supportEmail } : {}),
        updatedAt: new Date(),
      })
      .where(eq(platformSettings.id, current.id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'settings.updated',
      entityType: 'platform_settings',
      entityId: updated.id,
      metadata: parsed.data,
    });

    res.json({ settings: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to update platform settings');
  }
});

// ==================== ADMIN PUBLIC WEBSITE MANAGEMENT ====================

app.get('/api/admin/public-website', requireAuth, requireRole('admin'), async (_req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [campaignRows, faqRows, settings, subCounts, appCounts] = await Promise.all([
      db.select().from(campaigns).orderBy(desc(campaigns.featured), desc(campaigns.updatedAt)),
      db.select().from(faqs).orderBy(faqs.sortOrder, faqs.id),
      getPlatformSettings(),
      db
        .select({ campaignId: submissions.campaignId, total: count() })
        .from(submissions)
        .groupBy(submissions.campaignId),
      db
        .select({ campaignId: campaignApplications.campaignId, total: count() })
        .from(campaignApplications)
        .groupBy(campaignApplications.campaignId),
    ]);

    const subMap = new Map(subCounts.map((r) => [r.campaignId, r.total]));
    const appMap = new Map(appCounts.map((r) => [r.campaignId, r.total]));

    const enrichedCampaigns = campaignRows.map((c) => {
      const vis = evaluatePublicCampaignVisibility(c);
      return {
        id: c.id,
        slug: c.slug,
        title: c.title,
        brandId: c.brandId,
        brandDisplayName: c.brandDisplayName,
        category: c.category,
        campaignType: c.campaignType,
        currency: c.currency,
        cpmRate: c.cpmRate,
        viewRateUnit: c.viewRateUnit,
        totalBudget: c.totalBudget,
        spentAmount: c.spentAmount,
        status: c.status,
        featured: c.featured,
        paymentTypeNeedsReview: c.paymentTypeNeedsReview,
        poolAllocationMethod: c.poolAllocationMethod,
        poolDistributionStatus: c.poolDistributionStatus,
        startDate: c.startDate,
        endDate: c.endDate,
        coverImageKey: c.coverImageKey,
        submissionCount: subMap.get(c.id) ?? 0,
        clipperCount: appMap.get(c.id) ?? 0,
        updatedAt: c.updatedAt,
        createdAt: c.createdAt,
        visibility: vis,
      };
    });

    const publishedCampaigns = enrichedCampaigns.filter((c) => c.status === 'published').length;
    const featuredCampaigns = enrichedCampaigns.filter((c) => c.status === 'published' && c.featured).length;
    const approvedHiddenCampaigns = enrichedCampaigns.filter(
      (c) => c.visibility.isApproved && c.status !== 'published',
    ).length;
    const unapprovedCampaigns = enrichedCampaigns.filter(
      (c) => !c.visibility.isApproved && c.status !== 'archived',
    ).length;
    const archivedCampaigns = enrichedCampaigns.filter((c) => c.status === 'archived').length;
    const publishedFaqs = faqRows.filter((f) => f.published).length;
    const draftFaqs = faqRows.length - publishedFaqs;

    const pages = [
      {
        key: 'home',
        label: 'Homepage',
        path: '/',
        contentSource: 'hybrid',
        description: 'Static brand hero, workflow timeline, and estimator paired with live published campaigns and FAQs.',
        editableVia: 'public-campaigns',
        editableLabel: 'Manage Featured Campaigns',
        liveRecordCount: featuredCampaigns > 0 ? featuredCampaigns : publishedCampaigns,
        liveRecordLabel: featuredCampaigns > 0 ? 'featured live' : 'published live',
      },
      {
        key: 'campaigns',
        label: 'Campaigns',
        path: '/campaigns',
        contentSource: 'database',
        description: 'Live directory of approved, published campaigns accessible without login (including /campaigns/:slug detail links).',
        editableVia: 'public-campaigns',
        editableLabel: 'Manage Visibility',
        liveRecordCount: publishedCampaigns,
        liveRecordLabel: 'published publicly',
      },
      {
        key: 'brands',
        label: 'Brands',
        path: '/brands',
        contentSource: 'static',
        description: 'Code-managed marketing page describing campaign setup, verification, and brand workflows.',
        editableVia: null,
        editableLabel: null,
        liveRecordCount: null,
        liveRecordLabel: null,
      },
      {
        key: 'clippers',
        label: 'Clippers',
        path: '/clippers',
        contentSource: 'static',
        description: 'Code-managed marketing page outlining creator eligibility, 7-day tracking, and payouts.',
        editableVia: null,
        editableLabel: null,
        liveRecordCount: null,
        liveRecordLabel: null,
      },
      {
        key: 'how-it-works',
        label: 'How It Works',
        path: '/how-it-works',
        contentSource: 'static',
        description: 'Code-managed walkthrough explaining View Type vs Pool Type models and verification checkpoints.',
        editableVia: null,
        editableLabel: null,
        liveRecordCount: null,
        liveRecordLabel: null,
      },
      {
        key: 'about',
        label: 'About',
        path: '/about',
        contentSource: 'static',
        description: 'Code-managed TESRACT company overview, mission, and operating principles.',
        editableVia: null,
        editableLabel: null,
        liveRecordCount: null,
        liveRecordLabel: null,
      },
      {
        key: 'faqs',
        label: 'FAQs',
        path: '/faqs',
        contentSource: 'database',
        description: 'Database-backed accordion of published Frequently Asked Questions for Brands and Clippers.',
        editableVia: 'faqs',
        editableLabel: 'Open FAQs CMS',
        liveRecordCount: publishedFaqs,
        liveRecordLabel: `published (${draftFaqs} hidden)`,
      },
    ];

    res.json({
      publicBaseUrl: resolveProductionBaseUrl(process.env['APP_URL']),
      stats: {
        publishedCampaigns,
        featuredCampaigns,
        approvedHiddenCampaigns,
        unapprovedCampaigns,
        archivedCampaigns,
        publishedFaqs,
        draftFaqs,
        totalPublicRoutes: pages.length,
      },
      campaigns: enrichedCampaigns,
      pages,
      faqsSummary: {
        total: faqRows.length,
        published: publishedFaqs,
        unpublished: draftFaqs,
      },
      settings: settings
        ? {
            usdToInrRate: settings.usdToInrRate,
            verificationWindowDays: settings.verificationWindowDays,
            supportEmail: settings.supportEmail,
            platformAnnouncement: settings.platformAnnouncement,
            updatedAt: settings.updatedAt,
          }
        : null,
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load public website management data');
  }
});

app.patch(
  '/api/admin/public-website/campaigns/:id/visibility',
  requireAuth,
  requireRole('admin'),
  async (req: AuthRequest, res) => {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid campaign ID' });
      return;
    }

    const schema = z.object({
      action: z.enum(['publish', 'unpublish', 'feature', 'unfeature']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return zodError(res, parsed);

    try {
      const [existing] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
      }

      const { action } = parsed.data;
      let nextStatus = existing.status;
      let nextFeatured = existing.featured;

      if (action === 'publish') {
        const publishCheck = canPublishCampaign(existing);
        if (!publishCheck.allowed) {
          res.status(409).json({
            error: publishCheck.reason || 'Campaign cannot be published publicly.',
          });
          return;
        }
        nextStatus = 'published';
      } else if (action === 'unpublish') {
        if (existing.status !== 'published') {
          res.status(409).json({ error: 'Only currently published campaigns can be unpublished.' });
          return;
        }
        // Preserve all historical submissions, applications, and financial records.
        nextStatus = 'paused';
        nextFeatured = false;
      } else if (action === 'feature') {
        if (existing.status !== 'published') {
          res.status(409).json({ error: 'Only published campaigns can be featured on the public website.' });
          return;
        }
        nextFeatured = true;
      } else if (action === 'unfeature') {
        nextFeatured = false;
      }

      const [updated] = await db
        .update(campaigns)
        .set({
          status: nextStatus,
          featured: nextFeatured,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, id))
        .returning();

      if (action === 'publish' || action === 'unpublish') {
        await notifyUser({
          userId: existing.brandId,
          title: action === 'publish' ? 'Campaign published publicly' : 'Campaign hidden from public website',
          body:
            action === 'publish'
              ? `"${existing.title}" is now live on the TESRACT public marketplace.`
              : `"${existing.title}" has been unpublished from public listings. Historical submissions and financial records remain intact.`,
          category: 'campaign',
          linkRoute: 'campaigns',
        });
      }

      const actionLabel =
        action === 'publish'
          ? 'public_website.campaign_published'
          : action === 'unpublish'
            ? 'public_website.campaign_unpublished'
            : action === 'feature'
              ? 'public_website.campaign_featured'
              : 'public_website.campaign_unfeatured';

      await writeAuditLog({
        actor: req.appUser,
        action: actionLabel,
        entityType: 'campaign',
        entityId: id,
        metadata: {
          title: existing.title,
          previousStatus: existing.status,
          newStatus: nextStatus,
          previousFeatured: existing.featured,
          newFeatured: nextFeatured,
        },
      });

      res.json({
        campaign: updated,
        visibility: evaluatePublicCampaignVisibility(updated),
      });
    } catch (error) {
      handleDbError(res, error, 'Failed to update public campaign visibility');
    }
  },
);

// ==================== ADMIN FAQ MANAGEMENT ====================

const faqPayloadSchema = z.object({
  groupName: z.string().trim().min(2, 'Group name is required').max(60),
  question: z.string().trim().min(6, 'Question must be at least 6 characters').max(300),
  answer: z.string().trim().min(10, 'Answer must be at least 10 characters').max(2000),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  published: z.boolean().default(true),
});

app.get('/api/admin/faqs', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    await ensureSeeded();
    const rows = await db.select().from(faqs).orderBy(faqs.sortOrder, faqs.id);
    res.json({ faqs: rows });
  } catch (error) {
    handleDbError(res, error, 'Failed to load FAQs');
  }
});

app.post('/api/admin/faqs', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const parsed = faqPayloadSchema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [created] = await db
      .insert(faqs)
      .values({
        groupName: parsed.data.groupName,
        question: parsed.data.question,
        answer: parsed.data.answer,
        sortOrder: parsed.data.sortOrder,
        published: parsed.data.published,
      })
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'faq.created',
      entityType: 'faq',
      entityId: created.id,
      metadata: { groupName: created.groupName, published: created.published },
    });

    res.status(201).json({ faq: created });
  } catch (error) {
    handleDbError(res, error, 'Failed to create FAQ');
  }
});

app.patch('/api/admin/faqs/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid FAQ ID' });
    return;
  }
  const parsed = faqPayloadSchema.partial().safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'No fields provided to update' });
    return;
  }

  try {
    const [updated] = await db
      .update(faqs)
      .set(parsed.data)
      .where(eq(faqs.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'FAQ not found' });
      return;
    }

    await writeAuditLog({
      actor: req.appUser,
      action: 'faq.updated',
      entityType: 'faq',
      entityId: id,
      metadata: parsed.data,
    });

    res.json({ faq: updated });
  } catch (error) {
    handleDbError(res, error, 'Failed to update FAQ');
  }
});

app.delete('/api/admin/faqs/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid FAQ ID' });
    return;
  }
  try {
    const [deleted] = await db.delete(faqs).where(eq(faqs.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'FAQ not found' });
      return;
    }
    await writeAuditLog({
      actor: req.appUser,
      action: 'faq.deleted',
      entityType: 'faq',
      entityId: id,
      metadata: { question: deleted.question },
    });
    res.json({ ok: true });
  } catch (error) {
    handleDbError(res, error, 'Failed to delete FAQ');
  }
});

// ==================== NOTIFICATIONS & SUPPORT ====================

app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.appUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  } catch (error) {
    handleDbError(res, error, 'Failed to load notifications');
  }
});

app.post('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid ID' });
    return;
  }
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (error) {
    handleDbError(res, error, 'Failed to update notification');
  }
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.appUser!.id));
    res.json({ ok: true });
  } catch (error) {
    handleDbError(res, error, 'Failed to mark notifications read');
  }
});

app.get('/api/support/tickets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const isAdmin = req.appUser!.role === 'admin';
    const rows = await db
      .select({
        ticket: supportTickets,
        userName: users.displayName,
        userEmail: users.email,
        userRole: users.role,
      })
      .from(supportTickets)
      .innerJoin(users, eq(supportTickets.userId, users.id))
      .where(isAdmin ? undefined : eq(supportTickets.userId, req.appUser!.id))
      .orderBy(desc(supportTickets.updatedAt));

    const ids = rows.map((r) => r.ticket.id);
    const msgsMap = new Map<number, (typeof ticketMessages.$inferSelect)[]>();
    if (ids.length > 0) {
      const mRows = await db
        .select()
        .from(ticketMessages)
        .where(inArray(ticketMessages.ticketId, ids))
        .orderBy(ticketMessages.createdAt);
      for (const m of mRows) {
        const list = msgsMap.get(m.ticketId) ?? [];
        list.push(m);
        msgsMap.set(m.ticketId, list);
      }
    }

    res.json({
      tickets: rows.map((r) => ({
        ...r.ticket,
        userName: r.userName,
        userEmail: r.userEmail,
        userRole: r.userRole,
        messages: msgsMap.get(r.ticket.id) ?? [],
      })),
    });
  } catch (error) {
    handleDbError(res, error, 'Failed to load support tickets');
  }
});

app.post('/api/support/tickets', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    subject: z.string().trim().min(4, 'Subject must be at least 4 characters').max(140),
    category: z.enum(['general', 'campaign', 'verification', 'payout', 'technical']).default('general'),
    priority: z.enum(['low', 'normal', 'high']).default('normal'),
    message: z.string().trim().min(8, 'Describe your issue in a few words').max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const user = req.appUser!;
    const [ticket] = await db
      .insert(supportTickets)
      .values({
        userId: user.id,
        subject: parsed.data.subject,
        category: parsed.data.category,
        priority: parsed.data.priority,
        status: 'open',
      })
      .returning();

    const [msg] = await db
      .insert(ticketMessages)
      .values({
        ticketId: ticket.id,
        senderId: user.id,
        senderRole: user.role,
        message: parsed.data.message,
      })
      .returning();

    res.status(201).json({ ticket: { ...ticket, messages: [msg] } });
  } catch (error) {
    handleDbError(res, error, 'Failed to create support ticket');
  }
});

app.post('/api/support/tickets/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid ticket ID' });
    return;
  }
  const schema = z.object({
    message: z.string().trim().min(1).max(2000),
    status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return zodError(res, parsed);

  try {
    const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, id)).limit(1);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const isAdmin = req.appUser!.role === 'admin';
    if (!isAdmin && ticket.userId !== req.appUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const [msg] = await db
      .insert(ticketMessages)
      .values({
        ticketId: id,
        senderId: req.appUser!.id,
        senderRole: req.appUser!.role,
        message: parsed.data.message,
      })
      .returning();

    await db
      .update(supportTickets)
      .set({
        updatedAt: new Date(),
        ...(isAdmin && parsed.data.status ? { status: parsed.data.status } : {}),
      })
      .where(eq(supportTickets.id, id));

    if (isAdmin && ticket.userId !== req.appUser!.id) {
      await notifyUser({
        userId: ticket.userId,
        title: 'Support ticket reply',
        body: `Ops replied to "${ticket.subject}".`,
        category: 'support',
        linkRoute: 'support',
      });
    }

    res.status(201).json({ message: msg });
  } catch (error) {
    handleDbError(res, error, 'Failed to post ticket reply');
  }
});

// JSON error handler for malformed request bodies & unhandled API errors
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const bodyError = err as { status?: number; statusCode?: number; type?: string };
  if (
    err instanceof SyntaxError &&
    (bodyError.status === 400 || bodyError.statusCode === 400 || bodyError.type === 'entity.parse.failed')
  ) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  if (bodyError?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request payload is too large.' });
    return;
  }
  if (req.path.startsWith('/api/')) {
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'Unexpected server error. Please try again.' });
    return;
  }
  next(err);
});

// ==================== SERVER STARTUP ====================

async function startServer() {
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TESRACT server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
