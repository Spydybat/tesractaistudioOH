export type Currency = 'INR' | 'USD';
export type UserRole = 'admin' | 'brand' | 'clipper';
export type Platform = 'instagram' | 'youtube' | 'tiktok' | 'x';
export type CampaignStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'published'
  | 'paused'
  | 'completed'
  | 'rejected'
  | 'archived';

export type SubmissionStatus =
  | 'submitted'
  | 'in_verification'
  | 'flagged'
  | 'rejected'
  | 'verified'
  | 'paid';

export type WithdrawalStatus = 'pending' | 'approved' | 'processing' | 'paid' | 'rejected';

export const COVER_IMAGES: Record<string, string> = {
  hero: '/src/assets/images/hero_tesract_hypercube_1797873872132.jpg',
  podcast: '/src/assets/images/campaign_podcast_studio_1797873873698.jpg',
  gaming: '/src/assets/images/campaign_gaming_esports_1797873873092.jpg',
  music: '/src/assets/images/campaign_music_session_1797873874483.jpg',
  d2c: '/src/assets/images/campaign_d2c_brand_1797873874324.jpg',
  broadcast: '/src/assets/images/editorial_creator_broadcast_1797910048244.jpg',
  editing: '/src/assets/images/editorial_post_production_1797910047641.jpg',
};

const UPLOADED_BANNER_RE = /^\/api\/public\/banners\/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$/i;

export function getCoverImage(key?: string | null): string {
  if (!key) return COVER_IMAGES.podcast;
  if (UPLOADED_BANNER_RE.test(key)) return key;
  return COVER_IMAGES[key] ?? COVER_IMAGES.podcast;
}

export const CAMPAIGN_CATEGORIES = [
  'Podcast',
  'Music',
  'Gaming',
  'D2C',
  'Tech',
  'Creator',
  'Finance',
  'Sports',
] as const;

export const PLATFORM_LABELS: Record<string, string> = {
  instagram: 'Instagram Reels',
  youtube: 'YouTube Shorts',
  tiktok: 'TikTok',
  x: 'X (Twitter)',
};

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  pending_approval: 'Pending Approval',
  approved: 'Approved',
  published: 'Live',
  paused: 'Paused',
  completed: 'Completed',
  rejected: 'Rejected',
  archived: 'Archived',
  submitted: 'Submitted',
  in_verification: 'In Verification',
  flagged: 'Flagged',
  verified: 'Verified',
  paid: 'Paid',
  pending: 'Pending',
  processing: 'Processing',
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
  active: 'Active',
  suspended: 'Suspended',
  joined: 'Joined',
  removed: 'Removed',
};

export function formatCurrency(amount: number | string | null | undefined, currency: string = 'INR'): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  if (currency === 'USD') {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(safe);
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function convertToUsdDisplay(
  amount: number | string | null | undefined,
  fromCurrency: string,
  usdToInrRate: number = 84,
): number {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (fromCurrency === 'USD') return num;
  const rate = Number.isFinite(usdToInrRate) && usdToInrRate > 0 ? usdToInrRate : 84;
  return num / rate;
}

export function formatUsdReward(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num) || num <= 0) return '$0';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatUsdCompact(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num) || num <= 0) return '$0';
  if (num >= 1_000_000) {
    const val = num / 1_000_000;
    const formatted = val >= 10 || Math.abs(val - Math.round(val)) < 0.05 ? Math.round(val).toString() : val.toFixed(1).replace(/\.0$/, '');
    return `$${formatted}M`;
  }
  if (num >= 1_000) {
    const val = num / 1_000;
    const rounded = Math.round(val * 10) / 10;
    const formatted = rounded >= 100 || Number.isInteger(rounded) ? Math.round(rounded).toString() : rounded.toFixed(1).replace(/\.0$/, '');
    return `$${formatted}K`;
  }
  if (num < 10) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: num % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(num);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(num));
}

export function formatCompactNumber(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(num % 1_000 === 0 ? 0 : 1)}K`;
  return new Intl.NumberFormat('en-IN').format(num);
}

export function formatNumber(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('en-IN').format(num);
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return 'External';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type CampaignType = 'view_pay' | 'pool';
export type PoolAllocationMethod = 'proportional' | 'rank_based' | 'unconfigured';

export interface PoolRewardTier {
  rank: number;
  label: string;
  amount: number;
}

export const CAMPAIGN_TYPE_LABELS: Record<CampaignType, string> = {
  view_pay: 'View Type',
  pool: 'Pool Type',
};

export const POOL_METHOD_LABELS: Record<PoolAllocationMethod, string> = {
  proportional: 'Proportional by Verified Views',
  rank_based: 'Rank-Based Reward Tiers',
  unconfigured: 'Needs Configuration',
};

export function formatViewRateUnit(unit?: number | null): string {
  const safe = unit && unit > 0 ? Math.floor(unit) : 1000;
  if (safe === 1000) return '1K views';
  if (safe === 10000) return '10K views';
  if (safe === 100000) return '100K views';
  return `${safe.toLocaleString('en-US')} views`;
}

/**
 * VIEW TYPE CALCULATION:
 * Gross Earnings = (Qualified Verified Views / viewRateUnit) × rewardRate
 * Enforces minViewsThreshold, maxPayoutPerClip, and remainingBudget.
 */
export function calculateViewTypeEarnings(params: {
  views: number;
  rewardRate: number;
  viewRateUnit?: number;
  minViewsThreshold?: number;
  maxPayoutPerClip?: number | null;
  remainingBudget?: number | null;
}): {
  eligible: boolean;
  viewRateUnit: number;
  rewardRate: number;
  rawEarnings: number;
  finalEarnings: number;
  capApplied: 'none' | 'min_threshold' | 'per_clip_cap' | 'budget_cap';
} {
  const views = Math.max(0, Math.floor(params.views));
  const rate = Math.max(0, params.rewardRate);
  const unit = params.viewRateUnit && params.viewRateUnit > 0 ? Math.floor(params.viewRateUnit) : 1000;
  const minThreshold = params.minViewsThreshold ?? 0;

  if (views < minThreshold) {
    return { eligible: false, viewRateUnit: unit, rewardRate: rate, rawEarnings: 0, finalEarnings: 0, capApplied: 'min_threshold' };
  }

  const rawEarnings = Math.round(((views / unit) * rate) * 100) / 100;
  let finalEarnings = rawEarnings;
  let capApplied: 'none' | 'min_threshold' | 'per_clip_cap' | 'budget_cap' = 'none';

  if (params.maxPayoutPerClip !== null && params.maxPayoutPerClip !== undefined && params.maxPayoutPerClip > 0) {
    if (finalEarnings > params.maxPayoutPerClip) {
      finalEarnings = Math.round(params.maxPayoutPerClip * 100) / 100;
      capApplied = 'per_clip_cap';
    }
  }

  if (params.remainingBudget !== null && params.remainingBudget !== undefined) {
    const safeRemaining = Math.max(0, Math.round(params.remainingBudget * 100) / 100);
    if (finalEarnings > safeRemaining) {
      finalEarnings = safeRemaining;
      capApplied = 'budget_cap';
    }
  }

  return { eligible: true, viewRateUnit: unit, rewardRate: rate, rawEarnings, finalEarnings, capApplied };
}

export function calculateClipEarnings(params: {
  views: number;
  cpmRate: number;
  viewRateUnit?: number;
  minViewsThreshold?: number;
  maxPayoutPerClip?: number | null;
  remainingBudget?: number | null;
}): {
  eligible: boolean;
  rawEarnings: number;
  finalEarnings: number;
  capApplied: 'none' | 'min_threshold' | 'per_clip_cap' | 'budget_cap';
} {
  return calculateViewTypeEarnings({
    views: params.views,
    rewardRate: params.cpmRate,
    viewRateUnit: params.viewRateUnit ?? 1000,
    minViewsThreshold: params.minViewsThreshold,
    maxPayoutPerClip: params.maxPayoutPerClip,
    remainingBudget: params.remainingBudget,
  });
}

export interface PoolEligibleEntry {
  submissionId: number;
  clipperId: number;
  clipperName?: string;
  videoTitle?: string;
  eligibleViews: number;
}

export interface PoolPayoutItem {
  submissionId: number;
  clipperId: number;
  clipperName?: string;
  videoTitle?: string;
  eligibleViews: number;
  rank: number | null;
  sharePercent: number;
  rawReward: number;
  finalReward: number;
  capApplied: 'none' | 'individual_cap' | 'pool_cap' | 'no_tier';
}

/**
 * POOL TYPE CALCULATION (completely separate from View Type):
 * Never uses cpmRate or (views / unit) × rate.
 * Supports:
 *  - 'proportional': (Clipper Eligible Verified Views / Total Eligible Verified Views) × Distributable Pool
 *  - 'rank_based': Configured fixed reward tiers matched by eligible verified views rank
 */
export function calculatePoolDistribution(params: {
  totalPool: number;
  alreadyDistributed?: number;
  allocationMethod: PoolAllocationMethod;
  rewardTiers?: PoolRewardTier[];
  individualCap?: number | null;
  minViewsPerClipper?: number;
  entries: PoolEligibleEntry[];
}): {
  error: string | null;
  allocationMethod: PoolAllocationMethod;
  totalPool: number;
  alreadyDistributed: number;
  distributablePool: number;
  totalEligibleViews: number;
  totalDistributed: number;
  remainingPool: number;
  payouts: PoolPayoutItem[];
} {
  const totalPool = Math.max(0, Math.round(params.totalPool * 100) / 100);
  const alreadyDistributed = Math.max(0, Math.round((params.alreadyDistributed ?? 0) * 100) / 100);
  const distributablePool = Math.max(0, Math.round((totalPool - alreadyDistributed) * 100) / 100);
  const minViews = Math.max(0, Math.floor(params.minViewsPerClipper ?? 0));
  const individualCap =
    params.individualCap !== null && params.individualCap !== undefined && params.individualCap > 0
      ? Math.round(params.individualCap * 100) / 100
      : null;

  if (params.allocationMethod === 'unconfigured') {
    return {
      error: 'Pool allocation method is not configured. Admin must select proportional or rank-based allocation first.',
      allocationMethod: params.allocationMethod,
      totalPool,
      alreadyDistributed,
      distributablePool,
      totalEligibleViews: 0,
      totalDistributed: 0,
      remainingPool: distributablePool,
      payouts: [],
    };
  }

  const eligible = [...params.entries]
    .filter((e) => e.eligibleViews > 0 && e.eligibleViews >= minViews)
    .sort((a, b) => (b.eligibleViews !== a.eligibleViews ? b.eligibleViews - a.eligibleViews : a.submissionId - b.submissionId));

  const totalEligibleViews = eligible.reduce((sum, e) => sum + e.eligibleViews, 0);

  if (eligible.length === 0 || totalEligibleViews === 0 || distributablePool <= 0) {
    return {
      error: null,
      allocationMethod: params.allocationMethod,
      totalPool,
      alreadyDistributed,
      distributablePool,
      totalEligibleViews,
      totalDistributed: 0,
      remainingPool: distributablePool,
      payouts: [],
    };
  }

  const payouts: PoolPayoutItem[] = [];
  let runningTotal = 0;

  if (params.allocationMethod === 'proportional') {
    const rawItems = eligible.map((entry, idx) => {
      const shareRatio = entry.eligibleViews / totalEligibleViews;
      const sharePercent = Math.round(shareRatio * 10000) / 100;
      const rawReward = Math.floor(shareRatio * distributablePool * 100) / 100;
      let finalReward = rawReward;
      let capApplied: PoolPayoutItem['capApplied'] = 'none';
      if (individualCap !== null && finalReward > individualCap) {
        finalReward = individualCap;
        capApplied = 'individual_cap';
      }
      return { entry, rank: idx + 1, sharePercent, rawReward, finalReward, capApplied };
    });

    for (const item of rawItems) {
      const remaining = Math.max(0, Math.round((distributablePool - runningTotal) * 100) / 100);
      let finalReward = item.finalReward;
      let capApplied: PoolPayoutItem['capApplied'] = item.capApplied;
      if (finalReward > remaining) {
        finalReward = remaining;
        capApplied = 'pool_cap';
      }
      runningTotal = Math.round((runningTotal + finalReward) * 100) / 100;
      payouts.push({
        submissionId: item.entry.submissionId,
        clipperId: item.entry.clipperId,
        clipperName: item.entry.clipperName,
        videoTitle: item.entry.videoTitle,
        eligibleViews: item.entry.eligibleViews,
        rank: item.rank,
        sharePercent: item.sharePercent,
        rawReward: item.rawReward,
        finalReward,
        capApplied,
      });
    }
  } else {
    const tiers = [...(params.rewardTiers ?? [])]
      .filter((t) => t.rank > 0 && t.amount > 0)
      .sort((a, b) => a.rank - b.rank);
    const tierByRank = new Map(tiers.map((t) => [t.rank, t]));

    for (let i = 0; i < eligible.length; i += 1) {
      const entry = eligible[i];
      const rank = i + 1;
      const tier = tierByRank.get(rank);
      if (!tier) {
        payouts.push({
          submissionId: entry.submissionId,
          clipperId: entry.clipperId,
          clipperName: entry.clipperName,
          videoTitle: entry.videoTitle,
          eligibleViews: entry.eligibleViews,
          rank,
          sharePercent: 0,
          rawReward: 0,
          finalReward: 0,
          capApplied: 'no_tier',
        });
        continue;
      }

      const rawReward = Math.round(tier.amount * 100) / 100;
      let finalReward = rawReward;
      let capApplied: PoolPayoutItem['capApplied'] = 'none';

      if (individualCap !== null && finalReward > individualCap) {
        finalReward = individualCap;
        capApplied = 'individual_cap';
      }

      const remaining = Math.max(0, Math.round((distributablePool - runningTotal) * 100) / 100);
      if (finalReward > remaining) {
        finalReward = remaining;
        capApplied = 'pool_cap';
      }

      runningTotal = Math.round((runningTotal + finalReward) * 100) / 100;
      const sharePercent = totalPool > 0 ? Math.round((finalReward / totalPool) * 10000) / 100 : 0;

      payouts.push({
        submissionId: entry.submissionId,
        clipperId: entry.clipperId,
        clipperName: entry.clipperName,
        videoTitle: entry.videoTitle,
        eligibleViews: entry.eligibleViews,
        rank,
        sharePercent,
        rawReward,
        finalReward,
        capApplied,
      });
    }
  }

  return {
    error: null,
    allocationMethod: params.allocationMethod,
    totalPool,
    alreadyDistributed,
    distributablePool,
    totalEligibleViews,
    totalDistributed: runningTotal,
    remainingPool: Math.max(0, Math.round((distributablePool - runningTotal) * 100) / 100),
    payouts,
  };
}

export function isSafeHttpUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number | boolean | null | undefined)[][]): void {
  const escapeCell = (cell: string | number | boolean | null | undefined): string => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function statusTextColor(status: string): string {
  switch (status) {
    case 'published':
    case 'verified':
    case 'paid':
    case 'approved':
    case 'active':
    case 'resolved':
      return 'text-accent-aqua';
    case 'pending_approval':
    case 'in_verification':
    case 'submitted':
    case 'pending':
    case 'processing':
    case 'in_progress':
    case 'open':
      return 'text-accent-blue';
    case 'flagged':
    case 'rejected':
    case 'suspended':
      return 'text-danger';
    case 'paused':
    case 'draft':
    case 'closed':
    case 'archived':
    default:
      return 'text-ink-3';
  }
}

export function statusTextColorLight(status: string): string {
  switch (status) {
    case 'published':
    case 'verified':
    case 'paid':
    case 'approved':
    case 'active':
    case 'resolved':
      return 'text-[#2563EB]';
    case 'pending_approval':
    case 'in_verification':
    case 'submitted':
    case 'pending':
    case 'processing':
    case 'in_progress':
    case 'open':
      return 'text-[#2563EB]';
    case 'flagged':
    case 'rejected':
    case 'suspended':
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  role: UserRole;
  status: string;
  onboardingComplete: boolean;
  phone: string;
  city: string;
  bio: string;
  companyName: string;
  companyWebsite: string;
  companyCategory: string;
  preferredCurrency: Currency;
  payoutMethod: 'upi' | 'bank_transfer';
  upiId: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  isSeeded?: boolean;
  createdAt?: string;
}

export interface CampaignItem {
  id: number;
  slug: string;
  brandId: number;
  title: string;
  brandDisplayName: string;
  category: string;
  summary: string;
  description: string;
  rules: string;
  prohibitedRules: string;
  allowedPlatforms: string[];
  campaignType?: CampaignType;
  viewRateUnit?: number;
  currency: Currency;
  cpmRate: string;
  totalBudget: string;
  spentAmount: string;
  minViewsThreshold: number;
  maxPayoutPerClip: string | null;
  poolAllocationMethod?: PoolAllocationMethod;
  poolRewardTiers?: PoolRewardTier[];
  poolIndividualCap?: string | null;
  poolMinViewsPerClipper?: number;
  poolDistributedAt?: string | null;
  poolDistributionStatus?: 'open' | 'distributed';
  paymentTypeNeedsReview?: boolean;
  paymentTypeReviewNote?: string;
  verificationWindowDays: number;
  startDate: string;
  endDate: string;
  status: CampaignStatus;
  adminReviewNotes: string;
  coverImageKey: string;
  featured: boolean;
  deletionRequested?: boolean;
  deletionReason?: string;
  deletionRequestedAt?: string | null;
  archivedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  assetCount?: number;
  clipperCount?: number;
  submissionCount?: number;
  clippersEarned?: number;
  joined?: boolean;
  assets?: CampaignAssetItem[];
}

export interface CampaignAssetItem {
  id: number;
  campaignId: number;
  assetType: 'upload' | 'external_link';
  assetCategory?: 'reference' | 'source_footage';
  label: string;
  provider: string;
  externalUrl: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  downloadCount: number;
  createdAt?: string;
}

export function formatShortUrl(rawUrl: string, maxLength = 38): string {
  const cleaned = rawUrl.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  if (!cleaned) return '';
  if (cleaned.length <= maxLength) return cleaned;
  const slashIdx = cleaned.indexOf('/');
  const headLen = slashIdx > 0 && slashIdx < 24 ? slashIdx + 7 : Math.min(20, maxLength - 13);
  const tailLen = Math.max(8, maxLength - headLen - 3);
  return `${cleaned.slice(0, headLen)}...${cleaned.slice(-tailLen)}`;
}

export const CAMPAIGN_CHANGE_FIELD_LABELS: Record<string, string> = {
  title: 'Campaign Title',
  brandDisplayName: 'Brand Display Name',
  category: 'Category',
  summary: 'Short Summary',
  description: 'Full Description',
  rules: 'Editing Rules',
  prohibitedRules: 'Prohibited Content',
  allowedPlatforms: 'Eligible Platforms',
  campaignType: 'Payment Type',
  currency: 'Currency',
  viewRateUnit: 'View Milestone Unit',
  cpmRate: 'Reward Rate',
  totalBudget: 'Budget / Reward Pool',
  minViewsThreshold: 'Min Views Threshold',
  maxPayoutPerClip: 'Max Payout Per Clip',
  poolAllocationMethod: 'Pool Allocation Method',
  poolRewardTiers: 'Pool Reward Tiers',
  poolIndividualCap: 'Pool Individual Cap',
  poolMinViewsPerClipper: 'Pool Min Views Per Clipper',
  verificationWindowDays: 'Verification Window (Days)',
  startDate: 'Start Date',
  endDate: 'End Date',
  coverImageKey: 'Cover Visual',
  featured: 'Featured Status',
  status: 'Campaign Status',
};

export function normalizeComparableValue(val: unknown): unknown {
  if (val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (Array.isArray(val)) return val;
  return val;
}

export function computeCampaignFieldDiff(
  before: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> {
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, rawNext] of Object.entries(patch)) {
    if (rawNext === undefined) continue;
    const prev = normalizeComparableValue(before[key]);
    const next = normalizeComparableValue(rawNext);
    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      diff[key] = { from: prev, to: next };
    }
  }
  return diff;
}

export function formatDateTime(value?: string | Date | null): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isActiveCampaignStatus(campaign: { status?: string; endDate?: string }): boolean {
  if (campaign.status !== 'published') return false;
  if (!campaign.endDate) return true;
  const todayIso = new Date().toISOString().slice(0, 10);
  return campaign.endDate >= todayIso;
}

const APPROVED_PUBLIC_ELIGIBLE_STATUSES = new Set(['approved', 'published', 'paused', 'completed']);

export function isApprovedForPublicVisibility(status?: string | null): boolean {
  if (!status) return false;
  return APPROVED_PUBLIC_ELIGIBLE_STATUSES.has(status);
}

export function evaluatePublicCampaignVisibility(campaign: {
  status?: string | null;
  featured?: boolean;
  paymentTypeNeedsReview?: boolean;
  poolDistributionStatus?: string | null;
}): {
  isPublic: boolean;
  visibilityLabel: 'Visible to public' | 'Hidden from public';
  isApproved: boolean;
  canPublishPublicly: boolean;
  canUnpublishPublicly: boolean;
  canFeature: boolean;
  blockedReason: string | null;
} {
  const status = String(campaign.status ?? '').trim();
  const isPublic = status === 'published';
  const isApproved = isApprovedForPublicVisibility(status);
  const needsPayReview = Boolean(campaign.paymentTypeNeedsReview);

  let blockedReason: string | null = null;
  if (status === 'archived') {
    blockedReason = 'Archived campaigns cannot be published publicly.';
  } else if (status === 'rejected') {
    blockedReason = 'Rejected campaigns must be reviewed and approved before publishing.';
  } else if (status === 'pending_approval') {
    blockedReason = 'Awaiting Admin approval before public publishing.';
  } else if (status === 'draft') {
    blockedReason = 'Draft campaigns must be approved before public publishing.';
  } else if (needsPayReview) {
    blockedReason = 'Confirm campaign payment type before publishing publicly.';
  }

  return {
    isPublic,
    visibilityLabel: isPublic ? 'Visible to public' : 'Hidden from public',
    isApproved,
    canPublishPublicly: isApproved && !isPublic && !needsPayReview,
    canUnpublishPublicly: isPublic,
    canFeature: isPublic,
    blockedReason,
  };
}

export function resolvePublicCampaignPath(slugOrId: string | number): string {
  return `/campaigns/${encodeURIComponent(String(slugOrId).trim())}`;
}

export function resolveProductionBaseUrl(envAppUrl?: string | null, fallbackOrigin = ''): string {
  const raw = String(envAppUrl ?? '').trim();
  if (raw && raw !== 'MY_APP_URL') {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
      }
    } catch {
      // ignore invalid env URL and fall through
    }
  }
  const fb = String(fallbackOrigin ?? '').trim();
  if (fb) {
    try {
      const parsed = new URL(fb);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      return '';
    }
  }
  return '';
}

// ==================== PHASE 1 PURE RULES ====================

export const MIN_VERIFICATION_WINDOW_DAYS = 7;
export const MAX_VERIFICATION_WINDOW_DAYS = 30;

export function resolveRequiredVerificationDays(campaignWindowDays?: number | null): number {
  if (typeof campaignWindowDays !== 'number' || !Number.isFinite(campaignWindowDays)) {
    return MIN_VERIFICATION_WINDOW_DAYS;
  }
  const rounded = Math.floor(campaignWindowDays);
  return Math.min(
    MAX_VERIFICATION_WINDOW_DAYS,
    Math.max(MIN_VERIFICATION_WINDOW_DAYS, rounded),
  );
}

export interface FinalizeEligibilityResult {
  eligible: boolean;
  requiredDays: number;
  recordedDayCount: number;
  distinctValidDays: number[];
  missingDays: number[];
  duplicateDays: number[];
  invalidDays: number[];
  daysElapsed: number;
  reason: string | null;
}

export function getFinalizeEligibility(input: {
  status?: string | null;
  paymentTypeNeedsReview?: boolean;
  campaignWindowDays?: number | null;
  submittedAt: string | Date;
  snapshotDayNumbers: number[];
  now?: string | Date;
}): FinalizeEligibilityResult {
  const requiredDays = resolveRequiredVerificationDays(input.campaignWindowDays);
  const status = String(input.status ?? '').trim();

  const seen = new Set<number>();
  const duplicateSet = new Set<number>();
  const invalidSet = new Set<number>();

  for (const raw of input.snapshotDayNumbers) {
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > requiredDays) {
      invalidSet.add(raw);
      continue;
    }
    if (seen.has(raw)) {
      duplicateSet.add(raw);
    } else {
      seen.add(raw);
    }
  }

  const distinctValidDays = Array.from(seen).sort((a, b) => a - b);
  const duplicateDays = Array.from(duplicateSet).sort((a, b) => a - b);
  const invalidDays = Array.from(invalidSet).sort((a, b) => a - b);

  const missingDays: number[] = [];
  for (let day = 1; day <= requiredDays; day++) {
    if (!seen.has(day)) {
      missingDays.push(day);
    }
  }

  const submittedMs =
    input.submittedAt instanceof Date ? input.submittedAt.getTime() : new Date(input.submittedAt).getTime();
  const nowMs =
    input.now instanceof Date
      ? input.now.getTime()
      : input.now
        ? new Date(input.now).getTime()
        : Date.now();
  const daysElapsed =
    Number.isFinite(submittedMs) && Number.isFinite(nowMs)
      ? Math.max(0, Math.floor((nowMs - submittedMs) / 86400000))
      : 0;

  const base = {
    requiredDays,
    recordedDayCount: distinctValidDays.length,
    distinctValidDays,
    missingDays,
    duplicateDays,
    invalidDays,
    daysElapsed,
  };

  if (status === 'verified' || status === 'paid') {
    return { ...base, eligible: false, reason: 'Submission is already finalized.' };
  }
  if (status === 'flagged') {
    return { ...base, eligible: false, reason: 'Clear the fraud flag before finalizing views.' };
  }
  if (status === 'rejected') {
    return { ...base, eligible: false, reason: 'Rejected submissions cannot be finalized.' };
  }
  if (status !== 'submitted' && status !== 'in_verification') {
    return { ...base, eligible: false, reason: 'Submission status is not eligible for finalization.' };
  }
  if (input.paymentTypeNeedsReview) {
    return {
      ...base,
      eligible: false,
      reason: 'Confirm this campaign payment type before finalizing.',
    };
  }
  if (duplicateDays.length > 0) {
    return {
      ...base,
      eligible: false,
      reason: `Duplicate checkpoint day(s) found: ${duplicateDays.join(', ')}.`,
    };
  }
  if (invalidDays.length > 0) {
    return {
      ...base,
      eligible: false,
      reason: `Invalid checkpoint day number(s) outside 1–${requiredDays}: ${invalidDays.join(', ')}.`,
    };
  }
  if (missingDays.length > 0) {
    return {
      ...base,
      eligible: false,
      reason: `Missing required checkpoint day(s): ${missingDays.join(', ')} of ${requiredDays}.`,
    };
  }
  if (daysElapsed < requiredDays) {
    return {
      ...base,
      eligible: false,
      reason: `Only ${daysElapsed} of ${requiredDays} required days have elapsed since submission.`,
    };
  }

  return { ...base, eligible: true, reason: null };
}

const DAY_MS = 86400000;
export const MIN_SNAPSHOT_SPACING_HOURS = 12;
const MIN_SNAPSHOT_SPACING_MS = MIN_SNAPSHOT_SPACING_HOURS * 3600000;

export function isDemoSeedEnabled(flag?: string | null): boolean {
  return String(flag ?? '').trim() === 'true';
}

export function isSnapshotLate(
  submittedAt: string | Date,
  dayNumber: number,
  recordedAt: string | Date,
): boolean {
  const submittedMs =
    submittedAt instanceof Date ? submittedAt.getTime() : new Date(submittedAt).getTime();
  const recordedMs =
    recordedAt instanceof Date ? recordedAt.getTime() : new Date(recordedAt).getTime();
  if (!Number.isFinite(submittedMs) || !Number.isFinite(recordedMs) || !Number.isInteger(dayNumber) || dayNumber < 1) {
    return false;
  }
  const dueMs = submittedMs + dayNumber * DAY_MS;
  return recordedMs - dueMs > DAY_MS;
}

export function canRecordSnapshotDay(input: {
  status?: string | null;
  dayNumber: number;
  campaignWindowDays?: number | null;
  existingDayNumbers: number[];
  submittedAt: string | Date;
  lastRecordedAt?: string | Date | null;
  now?: string | Date;
  verifierNote?: string | null;
}): {
  allowed: boolean;
  requiredDays: number;
  isLate: boolean;
  dueAtIso: string | null;
  nextAllowedAtIso: string | null;
  reason: string | null;
} {
  const requiredDays = resolveRequiredVerificationDays(input.campaignWindowDays);
  const status = String(input.status ?? '').trim();

  if (status === 'verified' || status === 'paid') {
    return {
      allowed: false,
      requiredDays,
      isLate: false,
      dueAtIso: null,
      nextAllowedAtIso: null,
      reason: 'Cannot add snapshots to a finalized submission.',
    };
  }
  if (status === 'rejected') {
    return {
      allowed: false,
      requiredDays,
      isLate: false,
      dueAtIso: null,
      nextAllowedAtIso: null,
      reason: 'Cannot add snapshots to a rejected submission.',
    };
  }
  if (
    typeof input.dayNumber !== 'number' ||
    !Number.isInteger(input.dayNumber) ||
    input.dayNumber < 1 ||
    input.dayNumber > requiredDays
  ) {
    return {
      allowed: false,
      requiredDays,
      isLate: false,
      dueAtIso: null,
      nextAllowedAtIso: null,
      reason: `Snapshot day number must be an integer between 1 and ${requiredDays}.`,
    };
  }
  if (input.existingDayNumbers.includes(input.dayNumber)) {
    return {
      allowed: false,
      requiredDays,
      isLate: false,
      dueAtIso: null,
      nextAllowedAtIso: null,
      reason: `Day ${input.dayNumber} checkpoint has already been recorded for this submission.`,
    };
  }

  const submittedMs =
    input.submittedAt instanceof Date
      ? input.submittedAt.getTime()
      : new Date(input.submittedAt).getTime();
  const nowMs =
    input.now instanceof Date
      ? input.now.getTime()
      : input.now
        ? new Date(input.now).getTime()
        : Date.now();

  if (!Number.isFinite(submittedMs) || !Number.isFinite(nowMs)) {
    return {
      allowed: false,
      requiredDays,
      isLate: false,
      dueAtIso: null,
      nextAllowedAtIso: null,
      reason: 'Invalid submission or current timestamp.',
    };
  }

  const dueMs = submittedMs + input.dayNumber * DAY_MS;
  const dueAtIso = new Date(dueMs).toISOString();

  if (nowMs < dueMs) {
    return {
      allowed: false,
      requiredDays,
      isLate: false,
      dueAtIso,
      nextAllowedAtIso: dueAtIso,
      reason: `Day ${input.dayNumber} cannot be recorded until ${input.dayNumber} full 24-hour period(s) have passed since submission (due ${dueAtIso}).`,
    };
  }

  const isLate = nowMs - dueMs > DAY_MS;

  if (input.lastRecordedAt) {
    const lastRecordedMs =
      input.lastRecordedAt instanceof Date
        ? input.lastRecordedAt.getTime()
        : new Date(input.lastRecordedAt).getTime();
    if (Number.isFinite(lastRecordedMs) && nowMs - lastRecordedMs < MIN_SNAPSHOT_SPACING_MS) {
      const nextAllowedAtIso = new Date(lastRecordedMs + MIN_SNAPSHOT_SPACING_MS).toISOString();
      return {
        allowed: false,
        requiredDays,
        isLate,
        dueAtIso,
        nextAllowedAtIso,
        reason: `Checkpoints must be recorded at least ${MIN_SNAPSHOT_SPACING_HOURS} hours apart for the same submission (next allowed ${nextAllowedAtIso}).`,
      };
    }
  }

  if (isLate && String(input.verifierNote ?? '').trim().length < 3) {
    return {
      allowed: false,
      requiredDays,
      isLate: true,
      dueAtIso,
      nextAllowedAtIso: null,
      reason: `Day ${input.dayNumber} is a late entry (more than 24 hours past due ${dueAtIso}). Provide a verifier note (min 3 chars) confirming the actual observed time and views.`,
    };
  }

  return { allowed: true, requiredDays, isLate, dueAtIso, nextAllowedAtIso: null, reason: null };
}

export interface SnapshotMetricInput {
  id?: number;
  dayNumber: number;
  recordedViews: number;
  deltaViews?: number | null;
  recordedAt: string | Date;
  suspiciousFlag?: boolean;
  verifierNote?: string | null;
}

export interface ChronologicalSnapshotMetric<T extends SnapshotMetricInput> {
  snapshot: T;
  previousRecordedDay: number | null;
  previousRecordedViews: number | null;
  deltaSincePrevRecorded: number;
  intervalHoursSincePrevRecorded: number | null;
  growthRatePercent: number | null;
}

export function sortSnapshotsByRecordedAt<T extends SnapshotMetricInput>(snaps: T[]): T[] {
  return [...snaps].sort((a, b) => {
    const tA = new Date(a.recordedAt).getTime();
    const tB = new Date(b.recordedAt).getTime();
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) return tA - tB;
    return a.dayNumber - b.dayNumber;
  });
}

export function computeChronologicalSnapshotMetrics<T extends SnapshotMetricInput>(
  snaps: T[],
): ChronologicalSnapshotMetric<T>[] {
  const ordered = sortSnapshotsByRecordedAt(snaps);
  return ordered.map((snap, idx) => {
    const prev = idx > 0 ? ordered[idx - 1] : null;
    const prevViews = prev ? prev.recordedViews : null;
    const delta = prev ? snap.recordedViews - prev.recordedViews : snap.recordedViews;
    const currMs = new Date(snap.recordedAt).getTime();
    const prevMs = prev ? new Date(prev.recordedAt).getTime() : NaN;
    const intervalHours =
      prev && Number.isFinite(currMs) && Number.isFinite(prevMs)
        ? Math.max(0, Math.round(((currMs - prevMs) / 3600000) * 10) / 10)
        : null;
    const growthRatePercent =
      prevViews !== null && prevViews > 0
        ? Math.round(((snap.recordedViews - prevViews) / prevViews) * 1000) / 10
        : null;
    return {
      snapshot: snap,
      previousRecordedDay: prev ? prev.dayNumber : null,
      previousRecordedViews: prevViews,
      deltaSincePrevRecorded: delta,
      intervalHoursSincePrevRecorded: intervalHours,
      growthRatePercent,
    };
  });
}

export function computeFraudAnomalySummary(
  snaps: SnapshotMetricInput[],
  fallbackFraudReason?: string | null,
): {
  detectedAt: string | null;
  dayNumber: number | null;
  previousDayNumber: number | null;
  previousViews: number | null;
  newViews: number | null;
  viewIncrease: number | null;
  growthRatePercent: number | null;
  intervalHours: number | null;
  flagSource: 'snapshot_flag' | 'manual_review_flag';
  verifierNote: string;
} {
  const metrics = computeChronologicalSnapshotMetrics(snaps);
  let anomalyIdx = -1;
  for (let i = metrics.length - 1; i >= 0; i--) {
    if (metrics[i].snapshot.suspiciousFlag) {
      anomalyIdx = i;
      break;
    }
  }
  if (anomalyIdx < 0) {
    return {
      detectedAt: null,
      dayNumber: null,
      previousDayNumber: null,
      previousViews: null,
      newViews: null,
      viewIncrease: null,
      growthRatePercent: null,
      intervalHours: null,
      flagSource: 'manual_review_flag',
      verifierNote: fallbackFraudReason || '',
    };
  }
  const entry = metrics[anomalyIdx];
  const snap = entry.snapshot;
  const detectedMs = new Date(snap.recordedAt).getTime();
  return {
    detectedAt: Number.isFinite(detectedMs) ? new Date(detectedMs).toISOString() : null,
    dayNumber: snap.dayNumber,
    previousDayNumber: entry.previousRecordedDay,
    previousViews: entry.previousRecordedViews,
    newViews: snap.recordedViews,
    viewIncrease: entry.previousRecordedViews !== null ? entry.deltaSincePrevRecorded : (snap.deltaViews ?? snap.recordedViews),
    growthRatePercent: entry.growthRatePercent,
    intervalHours: entry.intervalHoursSincePrevRecorded,
    flagSource: 'snapshot_flag',
    verifierNote: snap.verifierNote || fallbackFraudReason || '',
  };
}

export function canPublishCampaign(campaign: {
  status?: string | null;
  paymentTypeNeedsReview?: boolean;
  campaignType?: string | null;
  poolDistributionStatus?: string | null;
}): { allowed: boolean; reason: string | null } {
  const status = String(campaign.status ?? '').trim();

  if (status === 'archived') {
    return { allowed: false, reason: 'Archived campaigns cannot be published.' };
  }
  if (status === 'published') {
    return { allowed: false, reason: 'Campaign is already published.' };
  }
  if (status === 'draft') {
    return { allowed: false, reason: 'Draft campaigns must be approved before publishing.' };
  }
  if (status === 'pending_approval') {
    return {
      allowed: false,
      reason: 'Pending campaigns must be approved before publishing.',
    };
  }
  if (status === 'rejected') {
    return {
      allowed: false,
      reason: 'Rejected campaigns must be reviewed and approved before publishing.',
    };
  }
  if (status !== 'approved' && status !== 'paused' && status !== 'completed') {
    return { allowed: false, reason: 'Only approved, paused, or completed campaigns can be published.' };
  }
  if (campaign.paymentTypeNeedsReview) {
    return {
      allowed: false,
      reason: 'Confirm the campaign payment type before publishing it.',
    };
  }
  if (campaign.poolDistributionStatus === 'distributed') {
    return {
      allowed: false,
      reason: 'Distributed Pool Type campaigns cannot be republished.',
    };
  }
  return { allowed: true, reason: null };
}

export type WithdrawalAction = 'approve' | 'processing' | 'confirm_paid' | 'reject';

const WITHDRAWAL_TRANSITIONS: Record<
  WithdrawalStatus,
  Partial<Record<WithdrawalAction, WithdrawalStatus>>
> = {
  pending: {
    approve: 'approved',
    reject: 'rejected',
  },
  approved: {
    processing: 'processing',
    confirm_paid: 'paid',
    reject: 'rejected',
  },
  processing: {
    confirm_paid: 'paid',
    reject: 'rejected',
  },
  paid: {},
  rejected: {},
};

export function getAllowedWithdrawalActions(currentStatus?: string | null): WithdrawalAction[] {
  const status = String(currentStatus ?? '').trim() as WithdrawalStatus;
  const map = WITHDRAWAL_TRANSITIONS[status];
  if (!map) return [];
  return Object.keys(map) as WithdrawalAction[];
}

export function canTransitionWithdrawal(
  currentStatus: string | null | undefined,
  action: WithdrawalAction,
): {
  allowed: boolean;
  nextStatus: WithdrawalStatus | null;
  requiresUtr: boolean;
  warnMoneySentCheck: boolean;
  reason: string | null;
} {
  const status = String(currentStatus ?? '').trim() as WithdrawalStatus;
  if (status === 'paid' || status === 'rejected') {
    return {
      allowed: false,
      nextStatus: null,
      requiresUtr: false,
      warnMoneySentCheck: false,
      reason: 'This withdrawal is already finalized.',
    };
  }
  const map = WITHDRAWAL_TRANSITIONS[status];
  if (!map) {
    return {
      allowed: false,
      nextStatus: null,
      requiresUtr: false,
      warnMoneySentCheck: false,
      reason: `Unknown withdrawal status "${status}".`,
    };
  }
  const nextStatus = map[action] ?? null;
  if (!nextStatus) {
    const allowed = Object.keys(map).join(', ');
    return {
      allowed: false,
      nextStatus: null,
      requiresUtr: false,
      warnMoneySentCheck: false,
      reason: `Action "${action}" is not allowed when withdrawal is "${status}". Allowed: ${allowed || 'none'}.`,
    };
  }
  return {
    allowed: true,
    nextStatus,
    requiresUtr: action === 'confirm_paid',
    warnMoneySentCheck: status === 'processing' && action === 'reject',
    reason: null,
  };
}

export function evaluatePoolDistributionReadiness(input: {
  campaignType?: string | null;
  paymentTypeNeedsReview?: boolean;
  poolAllocationMethod?: string | null;
  poolDistributionStatus?: string | null;
  submissionStatuses: string[];
}): {
  allowed: boolean;
  pendingCount: number;
  verifiedCount: number;
  reason: string | null;
} {
  let pendingCount = 0;
  let verifiedCount = 0;
  for (const raw of input.submissionStatuses) {
    if (raw === 'submitted' || raw === 'in_verification' || raw === 'flagged') {
      pendingCount += 1;
    } else if (raw === 'verified') {
      verifiedCount += 1;
    }
  }

  if (input.campaignType !== 'pool') {
    return {
      allowed: false,
      pendingCount,
      verifiedCount,
      reason: 'Only Pool Type campaigns can run pool distribution.',
    };
  }
  if (input.paymentTypeNeedsReview) {
    return {
      allowed: false,
      pendingCount,
      verifiedCount,
      reason: 'Confirm this campaign payment type before distributing rewards.',
    };
  }
  if (!input.poolAllocationMethod || input.poolAllocationMethod === 'unconfigured') {
    return {
      allowed: false,
      pendingCount,
      verifiedCount,
      reason: 'Configure a pool allocation method before distributing rewards.',
    };
  }
  if (input.poolDistributionStatus === 'distributed') {
    return {
      allowed: false,
      pendingCount,
      verifiedCount,
      reason: 'This pool has already been distributed.',
    };
  }
  if (pendingCount > 0) {
    return {
      allowed: false,
      pendingCount,
      verifiedCount,
      reason: `Cannot distribute pool while ${pendingCount} submission(s) are still pending, in verification, or flagged.`,
    };
  }
  if (verifiedCount === 0) {
    return {
      allowed: false,
      pendingCount,
      verifiedCount,
      reason: 'Verify at least one eligible clip before distributing the pool.',
    };
  }
  return { allowed: true, pendingCount, verifiedCount, reason: null };
}

const TRACKING_QUERY_PARAMS = new Set([
  'si',
  'igsh',
  'igshid',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'feature',
  'ref',
  'ref_src',
  'ref_url',
  's',
  't',
  'start',
  'app',
  'share_id',
  'sender_device',
  'sender_web_id',
  'is_from_webapp',
]);

export function canonicalizeVideoUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  const pathname = parsed.pathname.replace(/\/+$/, '');

  // YouTube: youtu.be/<id>, youtube.com/watch?v=<id>, /shorts/<id>, /embed/<id>, /live/<id>
  if (host === 'youtu.be') {
    const id = pathname.split('/').filter(Boolean)[0];
    if (id) return `https://www.youtube.com/watch?v=${id}`;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const vParam = parsed.searchParams.get('v')?.trim();
    if (pathname === '/watch' && vParam) {
      return `https://www.youtube.com/watch?v=${vParam}`;
    }
    const ytMatch = pathname.match(/^\/(shorts|embed|live)\/([^/?#]+)/i);
    if (ytMatch?.[2]) {
      return `https://www.youtube.com/watch?v=${ytMatch[2]}`;
    }
  }

  // Instagram: /reel/<code>, /reels/<code>, /p/<code>, /tv/<code>
  if (host === 'instagram.com') {
    const igMatch = pathname.match(/^\/(reel|reels|p|tv)\/([^/?#]+)/i);
    if (igMatch?.[1] && igMatch?.[2]) {
      const kind = igMatch[1].toLowerCase() === 'reels' ? 'reel' : igMatch[1].toLowerCase();
      return `https://www.instagram.com/${kind}/${igMatch[2]}`;
    }
  }

  // TikTok: /@user/video/<id>
  if (host === 'tiktok.com') {
    const ttMatch = pathname.match(/^\/(@[^/]+)\/video\/(\d+)/i);
    if (ttMatch?.[1] && ttMatch?.[2]) {
      return `https://www.tiktok.com/${ttMatch[1].toLowerCase()}/video/${ttMatch[2]}`;
    }
  }

  // X / Twitter: /<user>/status/<id>
  if (host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com') {
    const xMatch = pathname.match(/^\/([^/]+)\/status\/(\d+)/i);
    if (xMatch?.[1] && xMatch?.[2]) {
      return `https://x.com/${xMatch[1].toLowerCase()}/status/${xMatch[2]}`;
    }
  }

  // Generic fallback: strip hash, tracking params, sort remaining params, trim trailing slash
  const cleanParams = new URLSearchParams();
  for (const [k, v] of parsed.searchParams.entries()) {
    const lowerKey = k.toLowerCase();
    if (lowerKey.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lowerKey)) continue;
    cleanParams.append(k, v);
  }
  cleanParams.sort();
  const qs = cleanParams.toString();
  const safePath = pathname || '';
  return `https://${parsed.hostname.toLowerCase()}${safePath}${qs ? `?${qs}` : ''}`;
}

// ==================== PHASE 3 PURE RULES (7.4 & 7.5) ====================

export const ALLOWED_ASSET_EXT_TO_MIMES: Record<string, readonly string[]> = {
  '.mp4': ['video/mp4'],
  '.mov': ['video/quicktime'],
  '.m4v': ['video/x-m4v', 'video/mp4'],
  '.webm': ['video/webm'],
  '.mkv': ['video/x-matroska'],
  '.avi': ['video/x-msvideo', 'video/avi'],
  '.mpeg': ['video/mpeg'],
  '.mpg': ['video/mpeg'],
  '.ogv': ['video/ogg'],
  '.zip': ['application/zip', 'application/x-zip-compressed'],
  '.pdf': ['application/pdf'],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
  '.txt': ['text/plain'],
  '.srt': ['text/plain', 'application/x-subrip', 'text/srt'],
  '.mp3': ['audio/mpeg'],
  '.wav': ['audio/wav', 'audio/x-wav'],
};

export const ALLOWED_ASSET_EXTS = new Set(Object.keys(ALLOWED_ASSET_EXT_TO_MIMES));
export const ALLOWED_ASSET_MIMES = new Set(
  Object.values(ALLOWED_ASSET_EXT_TO_MIMES).flat(),
);

export function normalizeMimeType(mime?: string | null): string {
  return String(mime ?? '').split(';')[0].trim().toLowerCase();
}

export function getLowerFileExtension(filename?: string | null): string {
  const base = String(filename ?? '').trim().split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

export function isAllowedCampaignAssetUpload(
  filename?: string | null,
  mimeType?: string | null,
): { allowed: boolean; ext: string; mime: string; reason: string | null } {
  const ext = getLowerFileExtension(filename);
  const mime = normalizeMimeType(mimeType);

  if (!ext || !ALLOWED_ASSET_EXTS.has(ext)) {
    return {
      allowed: false,
      ext,
      mime,
      reason: 'Unsupported file extension. Upload MP4, MOV, M4V, WebM, MKV, AVI, MPEG, OGV, ZIP, PDF, audio (MP3/WAV), TXT/SRT, or PNG/JPG/WebP assets.',
    };
  }
  if (!mime || mime === 'application/octet-stream' || !ALLOWED_ASSET_MIMES.has(mime)) {
    return {
      allowed: false,
      ext,
      mime,
      reason: 'Unsupported or missing file MIME type. Upload MP4, MOV, M4V, WebM, MKV, AVI, MPEG, OGV, ZIP, PDF, audio (MP3/WAV), TXT/SRT, or PNG/JPG/WebP assets.',
    };
  }
  const allowedMimesForExt = ALLOWED_ASSET_EXT_TO_MIMES[ext] ?? [];
  if (!allowedMimesForExt.includes(mime)) {
    return {
      allowed: false,
      ext,
      mime,
      reason: `File MIME type "${mime}" does not match extension "${ext}".`,
    };
  }

  return { allowed: true, ext, mime, reason: null };
}

const BRAND_LOCKED_ASSET_STATUSES = new Set(['completed', 'archived']);

export function canModifyCampaignAssets(
  role: string | null | undefined,
  campaignStatus: string | null | undefined,
): { allowed: boolean; reason: string | null } {
  if (role === 'admin') {
    return { allowed: true, reason: null };
  }
  const status = String(campaignStatus ?? '').trim();
  if (BRAND_LOCKED_ASSET_STATUSES.has(status)) {
    return {
      allowed: false,
      reason: `Brands cannot add or delete assets on ${status} campaigns. Contact an Admin if an update is required.`,
    };
  }
  return { allowed: true, reason: null };
}

export function findDuplicateSubmissionByCanonicalUrl<T extends { id: number; videoUrl: string }>(
  canonicalNewUrl: string,
  existingSubmissions: T[],
): T | null {
  for (const existing of existingSubmissions) {
    const existingCanonical = canonicalizeVideoUrl(existing.videoUrl) ?? existing.videoUrl.trim();
    if (existingCanonical === canonicalNewUrl) {
      return existing;
    }
  }
  return null;
}


