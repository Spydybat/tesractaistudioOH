import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  LogOut,
  Menu,
  Search,
  Shield,
  X,
  Zap,
} from 'lucide-react';
import {
  CAMPAIGN_CATEGORIES,
  PLATFORM_LABELS,
  calculatePoolDistribution,
  calculateViewTypeEarnings,
  convertToUsdDisplay,
  formatCurrency,
  formatDate,
  formatNumber,
  formatViewRateUnit,
  type CampaignAssetItem,
  type CampaignItem,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { useAuth } from './AuthContext.tsx';
import { BrandMark } from './BrandMark.tsx';
import { CampaignCard } from './CampaignCard.tsx';
import { CampaignMaterialsCard } from './CampaignMaterialsCard.tsx';
import {
  CampaignCover,
  EmptyState,
  ErrorInline,
  ModalShell,
  ProgressRail,
} from './UiPrimitives.tsx';

export type PublicPageKey =
  | 'home'
  | 'campaigns'
  | 'brands'
  | 'clippers'
  | 'how-it-works'
  | 'about'
  | 'faqs'
  | 'login'
  | 'admin-login'
  | 'get-started'
  | 'register-brand'
  | 'register-clipper';

export function publicPageToPath(page: PublicPageKey): string {
  switch (page) {
    case 'home':
      return '/';
    case 'campaigns':
      return '/campaigns';
    case 'brands':
      return '/brands';
    case 'clippers':
      return '/clippers';
    case 'how-it-works':
      return '/how-it-works';
    case 'about':
      return '/about';
    case 'faqs':
      return '/faqs';
    case 'login':
      return '/login';
    case 'admin-login':
      return '/admin/login';
    case 'get-started':
      return '/get-started';
    case 'register-brand':
      return '/register/brand';
    case 'register-clipper':
      return '/register/clipper';
    default:
      return '/';
  }
}

export function pathToPublicPage(pathname: string): PublicPageKey {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean.startsWith('/campaigns/')) {
    return 'campaigns';
  }
  switch (clean) {
    case '/campaigns':
      return 'campaigns';
    case '/brands':
      return 'brands';
    case '/clippers':
      return 'clippers';
    case '/how-it-works':
      return 'how-it-works';
    case '/about':
      return 'about';
    case '/faqs':
      return 'faqs';
    case '/login':
      return 'login';
    case '/admin':
    case '/admin/login':
      return 'admin-login';
    case '/get-started':
      return 'get-started';
    case '/register/brand':
      return 'register-brand';
    case '/register/clipper':
      return 'register-clipper';
    default:
      return 'home';
  }
}

interface FaqItem {
  id: number;
  groupName: string;
  question: string;
  answer: string;
}

const VERIFICATION_DAYS = [
  {
    day: 1,
    phase: 'Intake & Baseline',
    summary:
      'Clip URL is checked for public availability, campaign hashtags, watermark compliance, and initial view baseline.',
    check: 'Source match & public link validation',
    outcome: 'Queued inside the active seven-day audit cycle.',
  },
  {
    day: 2,
    phase: 'Early Velocity Log',
    summary:
      'Operations logs the 24–48 hour view delta and compares growth cadence against organic short-form distribution.',
    check: 'Hourly spike & referral anomaly screening',
    outcome: 'Normal progression recorded; outliers flagged for review.',
  },
  {
    day: 3,
    phase: 'Mid-Cycle Checkpoint',
    summary:
      'View count, engagement ratio, and comment quality are inspected alongside brand-specific editing rules.',
    check: 'Engagement-to-view proportion review',
    outcome: 'Timestamped snapshot visible to the clipper.',
  },
  {
    day: 4,
    phase: 'Retention & Integrity',
    summary:
      'Abrupt vertical view jumps without organic signals pause the clip under fraud review before any payout runs.',
    check: 'Manual fraud triage & hold enforcement',
    outcome: 'Clean clips continue; suspicious clips wait for audit.',
  },
  {
    day: 5,
    phase: 'Sustained Reach Check',
    summary:
      'Continued algorithmic momentum is captured so eligible organic views are counted inside the seven-day window.',
    check: 'Updated view count & compliance check',
    outcome: 'Cumulative delta logged to the submission history.',
  },
  {
    day: 6,
    phase: 'Pre-Finalization Audit',
    summary:
      'Any open review notes or disputed counts are checked directly against the live social URL prior to locking.',
    check: 'Final rule check & cap preview',
    outcome: 'Staged for Day 7 deterministic sign-off.',
  },
  {
    day: 7,
    phase: 'Final Lock & Wallet Credit',
    summary:
      'Admin locks final eligible views. The server calculates exact CPM earnings respecting minimums, per-clip caps, and remaining budget.',
    check: 'Atomic PostgreSQL row-locked ledger credit',
    outcome: 'Credited immediately for UPI or bank withdrawal.',
  },
];

const CATEGORY_PREVIEW: { name: string; desc: string; cover: string }[] = [
  { name: 'Podcast', desc: 'Founder interviews, business shows & long-form discussions.', cover: 'podcast' },
  { name: 'Gaming', desc: 'Esports highlights, tournaments & creator stream clips.', cover: 'gaming' },
  { name: 'Music', desc: 'Studio sessions, releases, hooks & artist performances.', cover: 'music' },
  { name: 'D2C', desc: 'Product launches, demos & brand storytelling moments.', cover: 'd2c' },
];

export function PublicHeader({
  page,
  onNavigate,
  onOpenWorkspace,
}: {
  page: PublicPageKey;
  onNavigate: (p: PublicPageKey) => void;
  onOpenWorkspace: () => void;
}) {
  const { profile } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: { key: PublicPageKey; label: string }[] = [
    { key: 'home', label: 'Home' },
    { key: 'campaigns', label: 'Discover Campaigns' },
    { key: 'brands', label: 'For Brands' },
    { key: 'clippers', label: 'For Clippers' },
    { key: 'how-it-works', label: 'How It Works' },
    { key: 'about', label: 'About' },
  ];

  return (
    <header className="sticky top-0 z-40 h-[76px] ts-header-public backdrop-blur-md">
      <div className="max-w-[1320px] mx-auto h-full px-5 sm:px-8 flex items-center justify-between gap-6">
        {/* Left: Brandmark (reference left slot) */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="whitespace-nowrap shrink-0"
          aria-label="TESRACT Home"
        >
          <BrandMark size={24} />
        </button>

        {/* Center: Clean single-line links (reference center slot) */}
        <nav className="hidden xl:flex items-center gap-7" aria-label="Primary navigation">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.key)}
              className={`text-[14px] font-normal whitespace-nowrap shrink-0 transition-colors ${
                page === item.key ? 'text-ink' : 'text-ink-2 hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Compact nav for medium screens */}
        <nav className="hidden md:flex xl:hidden items-center gap-5" aria-label="Primary navigation">
          {navItems.slice(1, 5).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.key)}
              className={`text-[13px] font-normal whitespace-nowrap shrink-0 transition-colors ${
                page === item.key ? 'text-ink' : 'text-ink-2 hover:text-ink'
              }`}
            >
              {item.key === 'campaigns' ? 'Campaigns' : item.label}
            </button>
          ))}
        </nav>

        {/* Right: Login text link + dark outlined pill CTA (exact match to reference screenshot) */}
        <div className="flex items-center gap-4 shrink-0">
          {profile ? (
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="px-5 py-2.5 text-[13px] ref-btn-outline inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Zap className="w-3.5 h-3.5 text-accent-aqua" />
              Open Workspace
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="hidden sm:inline-flex text-[14px] font-medium text-ink hover:text-ink transition-colors whitespace-nowrap shrink-0"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => onNavigate('get-started')}
                className="px-5 py-2.5 text-[13px] ref-btn-outline inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Zap className="w-3.5 h-3.5 text-ink" />
                Get Started
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="md:hidden p-2 rounded-full border border-line-strong text-ink"
            aria-expanded={mobileOpen}
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden bg-surface border-b border-line px-6 py-4 flex flex-col gap-1">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onNavigate(item.key);
                setMobileOpen(false);
              }}
              className={`text-left text-sm py-3 border-b border-line-soft ${
                page === item.key ? 'text-accent-aqua font-medium' : 'text-ink-2'
              }`}
            >
              {item.label}
            </button>
          ))}
          {!profile && (
            <button
              type="button"
              onClick={() => {
                onNavigate('login');
                setMobileOpen(false);
              }}
              className="text-left text-sm py-3 border-b border-line-soft text-ink-2"
            >
              Login
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onNavigate('faqs');
              setMobileOpen(false);
            }}
            className="text-left text-sm py-3 text-ink-2"
          >
            FAQs
          </button>
        </div>
      )}
    </header>
  );
}

export function PublicFooter({ onNavigate }: { onNavigate: (p: PublicPageKey) => void }) {
  return (
    <footer className="bg-canvas border-t border-line text-ink-3">
      <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-5">
          <BrandMark />
          <p className="mt-4 text-sm text-ink-3 max-w-sm leading-relaxed">
            India&apos;s first performance-based content clipping marketplace. Built in India to connect brands and content owners with independent clippers worldwide.
          </p>
          <p className="mt-5 text-xs text-ink-4">
            INR & USD settlement via UPI & Bank Transfer
          </p>
        </div>

        <div className="lg:col-span-2">
          <p className="text-xs font-medium text-ink mb-4">Marketplace</p>
          <ul className="space-y-2.5 text-sm">
            <li>
              <button type="button" onClick={() => onNavigate('campaigns')} className="hover:text-ink transition-colors">
                Discover Campaigns
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('brands')} className="hover:text-ink transition-colors">
                For Brands
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('clippers')} className="hover:text-ink transition-colors">
                For Clippers
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('how-it-works')} className="hover:text-ink transition-colors">
                How It Works
              </button>
            </li>
          </ul>
        </div>

        <div className="lg:col-span-2">
          <p className="text-xs font-medium text-ink mb-4">Company</p>
          <ul className="space-y-2.5 text-sm">
            <li>
              <button type="button" onClick={() => onNavigate('about')} className="hover:text-ink transition-colors">
                About TESRACT
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('faqs')} className="hover:text-ink transition-colors">
                FAQs
              </button>
            </li>
          </ul>
        </div>

        <div className="lg:col-span-3">
          <p className="text-xs font-medium text-ink mb-4">Access</p>
          <ul className="space-y-2.5 text-sm">
            <li>
              <button type="button" onClick={() => onNavigate('register-brand')} className="hover:text-ink transition-colors inline-flex items-center gap-1">
                Brand Registration <ArrowUpRight className="w-3.5 h-3.5 text-ink-4" />
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('register-clipper')} className="hover:text-ink transition-colors inline-flex items-center gap-1">
                Clipper Registration <ArrowUpRight className="w-3.5 h-3.5 text-ink-4" />
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('login')} className="hover:text-ink transition-colors">
                Login
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('admin-login')}
                className="hover:text-accent-aqua transition-colors inline-flex items-center gap-1.5 text-ink-4"
              >
                <Shield className="w-3.5 h-3.5" /> Admin Portal
              </button>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-line-soft py-5 px-5 sm:px-8">
        <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-ink-4">
          <span>© 2026 TESRACT. All rights reserved.</span>
          <span>Seven-day verified performance clipping</span>
        </div>
      </div>
    </footer>
  );
}

export function CampaignDetailModal({
  campaign,
  usdToInrRate,
  open,
  onClose,
  onRequireLogin,
  onJoined,
  closeOnJoin = true,
  joinedContent,
  onAccessAsset,
  downloadedLinks,
}: {
  campaign: CampaignItem | null;
  usdToInrRate: number;
  open: boolean;
  onClose: () => void;
  onRequireLogin: (campaignId: number) => void;
  onJoined: (campaignId: number) => void;
  closeOnJoin?: boolean;
  joinedContent?: ReactNode;
  onAccessAsset?: (asset: CampaignAssetItem) => void;
  downloadedLinks?: Record<number, string>;
}) {
  const { profile, showToast } = useAuth();
  const [joining, setJoining] = useState(false);

  if (!campaign) return null;

  const remaining = Math.max(0, Number(campaign.totalBudget) - Number(campaign.spentAmount));
  const progressPct = Math.min(
    100,
    Math.round((Number(campaign.spentAmount) / Math.max(1, Number(campaign.totalBudget))) * 100),
  );
  const toUsd = (value: number | string | null | undefined) =>
    formatCurrency(convertToUsdDisplay(value, campaign.currency, usdToInrRate), 'USD');

  const isNonClipper = profile?.role === 'brand' || profile?.role === 'admin';

  async function handleJoin() {
    if (!campaign) return;
    if (!profile) {
      const targetId = campaign.id;
      onClose();
      onRequireLogin(targetId);
      return;
    }
    if (isNonClipper) {
      showToast('error', 'Only Clipper accounts can join campaigns.');
      return;
    }
    if (campaign.joined) {
      return;
    }
    setJoining(true);
    try {
      const res = await authFetch(`/api/campaigns/${campaign.id}/join`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Could not join campaign.');
      } else {
        showToast(
          'success',
          data.alreadyJoined
            ? 'You have already joined this campaign.'
            : closeOnJoin
              ? 'Joined campaign. Open your workspace to download footage.'
              : 'Joined campaign. Footage downloads are now unlocked.',
        );
        onJoined(campaign.id);
        if (closeOnJoin) {
          onClose();
        }
      }
    } catch {
      showToast('error', 'Failed to join campaign.');
    } finally {
      setJoining(false);
    }
  }

  const isPool = campaign.campaignType === 'pool';
  const viewUnit = campaign.viewRateUnit && campaign.viewRateUnit > 0 ? campaign.viewRateUnit : 1000;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={campaign.title}
      subtitle={`${campaign.brandDisplayName} · ${campaign.category} · ${isPool ? 'Pool Type' : 'View Type'}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-6">
        <div className="overflow-hidden rounded-[16px] border border-line">
          <CampaignCover
            coverKey={campaign.coverImageKey}
            alt={campaign.title}
            className="w-full aspect-[16/9] max-h-64"
          />
        </div>

        {campaign.paymentTypeNeedsReview && (
          <div className="p-3.5 rounded-[14px] border border-danger-border bg-danger-bg text-xs text-danger">
            Payment type configuration is currently under admin review. Payout finalization is paused until confirmed.
          </div>
        )}

        {isPool ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-[14px] border border-accent-aqua/30 ts-callout-aqua">
              <p className="text-[11px] text-ink-3">Total Pool</p>
              <p className="mt-1 text-lg font-mono font-medium text-accent-aqua tabular-nums">
                {toUsd(campaign.totalBudget)}
              </p>
            </div>
            <div className="p-3.5 rounded-[14px] border border-line bg-inset">
              <p className="text-[11px] text-ink-3">Distributed</p>
              <p className="mt-1 text-lg font-mono font-medium text-ink tabular-nums">
                {toUsd(campaign.spentAmount)}
              </p>
            </div>
            <div className="p-3.5 rounded-[14px] border border-line bg-inset">
              <p className="text-[11px] text-ink-3">Remaining Pool</p>
              <p className="mt-1 text-lg font-mono font-medium text-ink tabular-nums">
                {toUsd(remaining)}
              </p>
            </div>
            <div className="p-3.5 rounded-[14px] border border-line bg-inset">
              <p className="text-[11px] text-ink-3">Allocation</p>
              <p className="mt-1 text-sm font-medium text-ink leading-snug">
                {campaign.poolAllocationMethod === 'rank_based'
                  ? 'Rank-Based'
                  : campaign.poolAllocationMethod === 'proportional'
                    ? 'Proportional'
                    : 'Pending Setup'}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-[14px] border border-accent-aqua/30 ts-callout-aqua">
              <p className="text-[11px] text-ink-3">Rate / {formatViewRateUnit(viewUnit)}</p>
              <p className="mt-1 text-lg font-mono font-medium text-accent-aqua tabular-nums">
                {toUsd(campaign.cpmRate)}
              </p>
            </div>
            <div className="p-3.5 rounded-[14px] border border-line bg-inset">
              <p className="text-[11px] text-ink-3">Remaining Budget</p>
              <p className="mt-1 text-lg font-mono font-medium text-ink tabular-nums">
                {toUsd(remaining)}
              </p>
            </div>
            <div className="p-3.5 rounded-[14px] border border-line bg-inset">
              <p className="text-[11px] text-ink-3">Min Views</p>
              <p className="mt-1 text-lg font-mono font-medium text-ink tabular-nums">
                {formatNumber(campaign.minViewsThreshold)}
              </p>
            </div>
            <div className="p-3.5 rounded-[14px] border border-line bg-inset">
              <p className="text-[11px] text-ink-3">Max / Clip</p>
              <p className="mt-1 text-lg font-mono font-medium text-ink tabular-nums">
                {campaign.maxPayoutPerClip ? toUsd(campaign.maxPayoutPerClip) : 'Uncapped'}
              </p>
            </div>
          </div>
        )}

        {isPool && campaign.poolAllocationMethod === 'rank_based' && (campaign.poolRewardTiers?.length ?? 0) > 0 && (
          <div className="p-4 rounded-[14px] border border-line bg-inset space-y-2">
            <p className="text-xs font-medium text-ink">Rank-Based Pool Allocation</p>
            <div className="divide-y divide-line-soft text-xs">
              {campaign.poolRewardTiers!.map((tier) => (
                <div key={tier.rank} className="py-2 flex items-center justify-between gap-2">
                  <span className="text-ink-2">
                    Rank #{tier.rank} · {tier.label}
                  </span>
                  <span className="font-mono font-medium text-accent-aqua tabular-nums">
                    {toUsd(tier.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between text-xs text-ink-3 mb-2">
            <span>
              {isPool
                ? `Pool distribution (${progressPct}%)`
                : `Budget utilization (${progressPct}%)`}
            </span>
            <span className="font-mono tabular-nums">
              {toUsd(campaign.spentAmount)} / {toUsd(campaign.totalBudget)}
            </span>
          </div>
          <ProgressRail percent={progressPct} />
          <p className="text-xs text-ink-4 mt-2.5">
            Platform - {campaign.allowedPlatforms.map((p) => PLATFORM_LABELS[p] ?? p).join(' · ')}
            {isPool && campaign.poolMinViewsPerClipper ? ` · Min ${formatNumber(campaign.poolMinViewsPerClipper)} verified views` : ''}
            {isPool && campaign.poolIndividualCap ? ` · Individual cap ${toUsd(campaign.poolIndividualCap)}` : ''}
          </p>
        </div>

        <div className="space-y-4 text-sm leading-relaxed text-ink-2">
          <div>
            <h3 className="text-xs font-medium text-ink mb-1.5">Campaign Brief</h3>
            <p className="whitespace-pre-line">{campaign.description}</p>
          </div>
          <div className="pt-4 border-t border-line">
            <h3 className="text-xs font-medium text-ink mb-1.5">Editing & Submission Rules</h3>
            <p className="whitespace-pre-line">{campaign.rules}</p>
          </div>
          {campaign.prohibitedRules && (
            <div className="pt-4 border-t border-line">
              <h3 className="text-xs font-medium text-danger mb-1.5">Prohibited Content</h3>
              <p className="whitespace-pre-line text-ink-3">{campaign.prohibitedRules}</p>
            </div>
          )}
        </div>

        {(campaign.assets ?? []).length > 0 && (
          <CampaignMaterialsCard
            assets={campaign.assets ?? []}
            canAccessFootage={Boolean(
              campaign.joined ||
                profile?.role === 'admin' ||
                (profile && profile.id === campaign.brandId),
            )}
            onAccessAsset={onAccessAsset}
            downloadedLinks={downloadedLinks}
          />
        )}

        {campaign.joined && joinedContent}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-line">
          <p className="text-xs text-ink-3">
            {campaign.createdAt ? `Created on ${formatDate(campaign.createdAt)}` : 'Creation date unavailable'}
          </p>
          <button
            type="button"
            disabled={joining || Boolean(campaign.joined) || isNonClipper}
            onClick={handleJoin}
            className="px-6 py-2.5 text-sm ref-btn-primary disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {joining
              ? 'Joining...'
              : campaign.joined
                ? 'Already Joined'
                : isNonClipper
                  ? 'Clipper Account Required'
                  : 'Join Campaign'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function PublicPages({
  page,
  onNavigate,
  onOpenWorkspace,
  onRequireClipperLogin,
}: {
  page: PublicPageKey;
  onNavigate: (p: PublicPageKey) => void;
  onOpenWorkspace: () => void;
  onRequireClipperLogin?: (campaignId: number) => void;
}) {
  const { profile, settings, signingIn, loginWithGoogle, logout, authError, showToast } = useAuth();
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [usdToInrRate, setUsdToInrRate] = useState<number>(settings?.usdToInrRate ?? 84);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [openFaqId, setOpenFaqId] = useState<number | null>(null);
  const [selectedCampaign, setSelectedCampaign] = useState<CampaignItem | null>(null);

  // Interactive homepage verification day selector
  const [activeDay, setActiveDay] = useState(4);

  // Interactive homepage earnings estimator state (USD only, supports View Type & Pool Type)
  const [estimatorType, setEstimatorType] = useState<'view_pay' | 'pool'>('view_pay');
  const [estimatorSeeded, setEstimatorSeeded] = useState(false);
  const [viewEstViews, setViewEstViews] = useState(75000);
  const [viewEstRate, setViewEstRate] = useState(2.14);
  const [viewEstCap, setViewEstCap] = useState(250);
  const [viewEstRemainingBudget, setViewEstRemainingBudget] = useState(2500);
  const [viewEstMinViews, setViewEstMinViews] = useState(1000);

  const [poolEstMethod, setPoolEstMethod] = useState<'proportional' | 'rank_based'>('proportional');
  const [poolEstMyViews, setPoolEstMyViews] = useState(100000);
  const [poolEstTotalViews, setPoolEstTotalViews] = useState(1000000);
  const [poolEstBudget, setPoolEstBudget] = useState(2000);

  // Discover Campaigns filters
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [platform, setPlatform] = useState('all');
  const [campaignType, setCampaignType] = useState('ALL');
  const [sort, setSort] = useState('featured');

  useEffect(() => {
    fetch('/api/public/faqs')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.faqs)) {
          setFaqs(d.faqs);
          setOpenFaqId(d.faqs[0]?.id ?? null);
        }
      })
      .catch(() => {});
  }, []);

  const loadCampaigns = async () => {
    setLoadingCampaigns(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (category !== 'All') qs.set('category', category);
      if (platform !== 'all') qs.set('platform', platform);
      if (campaignType !== 'ALL') qs.set('campaignType', campaignType);
      if (sort) qs.set('sort', sort);
      const res = profile
        ? await authFetch(`/api/public/campaigns?${qs.toString()}`)
        : await fetch(`/api/public/campaigns?${qs.toString()}`);
      const data = await res.json();
      if (Array.isArray(data.campaigns)) {
        setCampaigns(data.campaigns);
      }
      const nextRate =
        typeof data.usdToInrRate === 'number' && data.usdToInrRate > 0
          ? data.usdToInrRate
          : usdToInrRate;
      if (typeof data.usdToInrRate === 'number' && data.usdToInrRate > 0) {
        setUsdToInrRate(data.usdToInrRate);
      }
      if (!estimatorSeeded && Array.isArray(data.campaigns)) {
        const sampleView = data.campaigns.find(
          (c: CampaignItem) => c.campaignType === 'view_pay' && Number(c.cpmRate) > 0,
        );
        if (sampleView) {
          const unit = sampleView.viewRateUnit && sampleView.viewRateUnit > 0 ? sampleView.viewRateUnit : 1000;
          const ratePer1KUsd =
            convertToUsdDisplay(sampleView.cpmRate, sampleView.currency, nextRate) * (1000 / unit);
          const capUsd = sampleView.maxPayoutPerClip
            ? convertToUsdDisplay(sampleView.maxPayoutPerClip, sampleView.currency, nextRate)
            : 0;
          const remRaw = Math.max(0, Number(sampleView.totalBudget) - Number(sampleView.spentAmount));
          const remUsd = convertToUsdDisplay(remRaw, sampleView.currency, nextRate);
          setViewEstRate(Math.round(ratePer1KUsd * 100) / 100);
          setViewEstCap(Math.round(capUsd * 100) / 100);
          setViewEstRemainingBudget(Math.round(remUsd * 100) / 100);
          setViewEstMinViews(Math.max(0, Number(sampleView.minViewsThreshold ?? 0)));
          setEstimatorSeeded(true);
        }
      }
    } catch {
      showToast('error', 'Failed to load marketplace campaigns.');
    } finally {
      setLoadingCampaigns(false);
    }
  };

  useEffect(() => {
    if (page === 'home' || page === 'campaigns') {
      loadCampaigns();
    }
  }, [page, category, platform, campaignType, sort, profile?.id]);

  // Deep-link support for /campaigns/:slug or /campaigns?campaign=:slug without login
  useEffect(() => {
    if (page !== 'campaigns' || typeof window === 'undefined') return;
    const cleanPath = window.location.pathname.replace(/\/+$/, '');
    const pathMatch = cleanPath.startsWith('/campaigns/')
      ? decodeURIComponent(cleanPath.slice('/campaigns/'.length).trim())
      : '';
    const qsSlug = new URLSearchParams(window.location.search).get('campaign')?.trim() ?? '';
    const targetSlug = pathMatch || qsSlug;
    if (!targetSlug) return;

    let cancelled = false;
    const req = profile
      ? authFetch(`/api/public/campaigns/${encodeURIComponent(targetSlug)}`)
      : fetch(`/api/public/campaigns/${encodeURIComponent(targetSlug)}`);
    req
      .then(async (res) => {
        if (!res.ok) {
          if (!cancelled) {
            showToast('error', 'This campaign is not publicly available.');
          }
          return;
        }
        const data = await res.json();
        if (!cancelled && data.campaign) {
          setSelectedCampaign(data.campaign);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [page, profile?.id]);

  // ==================== GET STARTED ROLE CHOOSER ====================
  if (page === 'get-started') {
    return (
      <section className="min-h-[calc(100vh-76px)] bg-canvas px-5 sm:px-8 py-14 sm:py-20">
        <div className="max-w-[1120px] mx-auto">
          <div className="ref-hero-surface rounded-[28px] px-6 sm:px-12 py-14 sm:py-16 text-center">
            <div className="inline-flex items-center gap-2.5 ref-badge rounded-full p-1 pr-4 text-xs text-ink">
              <span className="px-2.5 py-0.5 rounded-full hero-badge-pill text-ink font-medium">
                TESRACT
              </span>
              <span>Choose how you want to participate</span>
            </div>
            <h1 className="mt-6 text-4xl sm:text-5xl font-normal tracking-[-0.03em] leading-[1.08] text-ink">
              Start with your role
            </h1>
            <p className="mt-4 text-base text-ink-2 max-w-xl mx-auto">
              Join as a brand to distribute content with verified reach, or as a clipper to earn from eligible short-form views.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="ref-card p-8 sm:p-10 flex flex-col justify-between">
              <div>
                <p className="text-xs font-medium text-accent-blue">For Brands & Content Owners</p>
                <h2 className="mt-3 text-2xl sm:text-3xl font-normal tracking-[-0.02em] text-ink">
                  Turn content into measurable distribution.
                </h2>
                <p className="mt-3 text-sm text-ink-3 leading-relaxed">
                  Create campaigns, upload authorized source footage, define CPM and budget caps, and review verified seven-day view performance.
                </p>
              </div>
              <div className="mt-8 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('register-brand')}
                  className="px-6 py-3 text-sm ref-btn-white inline-flex items-center gap-2"
                >
                  Continue as Brand <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="ref-card p-8 sm:p-10 flex flex-col justify-between border-accent-aqua/30">
              <div>
                <p className="text-xs font-medium ts-clippers-label">For Independent Clippers</p>
                <h2 className="mt-3 text-2xl sm:text-3xl font-normal tracking-[-0.02em] text-ink">
                  Create. Publish. Earn from verified views.
                </h2>
                <p className="mt-3 text-sm text-ink-3 leading-relaxed">
                  Discover open campaigns, download cleared footage, publish edited clips on social media, and withdraw verified earnings via UPI or bank transfer.
                </p>
              </div>
              <div className="mt-8 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('register-clipper')}
                  className="px-6 py-3 text-sm ref-btn-primary inline-flex items-center gap-2"
                >
                  Continue as Clipper <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <p className="mt-8 text-center text-xs text-ink-4">
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="text-ink hover:text-accent-aqua underline underline-offset-4"
            >
              Login with Google
            </button>
          </p>
        </div>
      </section>
    );
  }

  // ==================== LOGIN / REGISTER ====================
  if (page === 'login' || page === 'register-brand' || page === 'register-clipper') {
    const mode =
      page === 'register-brand' ? 'brand' : page === 'register-clipper' ? 'clipper' : 'login';
    const title =
      mode === 'brand'
        ? 'Register your brand'
        : mode === 'clipper'
          ? 'Create your clipper account'
          : 'Login to TESRACT';
    const description =
      mode === 'brand'
        ? 'Turn content into measurable distribution. Supply authorized footage, set CPM and budgets, and verify every view.'
        : mode === 'clipper'
          ? 'Create. Publish. Earn from verified views. Join live campaigns and withdraw via UPI or bank transfer.'
          : 'Sign in with Google to access your Brand, Clipper, or Admin workspace.';

    return (
      <section className="min-h-[calc(100vh-76px)] bg-canvas flex items-center justify-center px-5 sm:px-8 py-14">
        <div className="w-full max-w-[960px] rounded-[28px] border border-line-strong bg-surface-alt overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-5 ref-hero-surface p-8 sm:p-10 flex flex-col justify-between min-h-[260px]">
            <BrandMark />
            <div>
              <p className="text-xs font-medium text-ink-2">India-first clipping marketplace</p>
              <p className="mt-2.5 text-2xl font-normal tracking-[-0.02em] text-ink leading-snug">
                {mode === 'brand'
                  ? 'Turn content into measurable distribution.'
                  : mode === 'clipper'
                    ? 'Create. Publish. Earn from verified views.'
                    : 'Verified views. Clear payouts. Zero guesswork.'}
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-center">
            <h1 className="text-3xl font-normal tracking-[-0.025em] text-ink">{title}</h1>
            <p className="mt-3 text-sm text-ink-3 leading-relaxed max-w-md">{description}</p>

            {mode !== 'login' && (
              <div className="mt-7 inline-flex items-center rounded-full ts-toggle-track p-1 w-fit">
                {[
                  { k: 'register-clipper' as PublicPageKey, label: 'Clipper', active: mode === 'clipper' },
                  { k: 'register-brand' as PublicPageKey, label: 'Brand', active: mode === 'brand' },
                ].map((t) => (
                  <button
                    key={t.k}
                    type="button"
                    disabled={signingIn}
                    onClick={() => onNavigate(t.k)}
                    className={`px-4 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap disabled:opacity-50 ${
                      t.active ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            {authError && (
              <div className="mt-5">
                <ErrorInline message={authError} />
              </div>
            )}

            <button
              type="button"
              disabled={signingIn}
              onClick={async () => {
                if (signingIn) return;
                const intent =
                  mode === 'brand' ? 'brand' : mode === 'clipper' ? 'clipper' : undefined;
                const user = await loginWithGoogle(intent);
                if (user && (user.onboardingComplete || user.role === 'admin')) {
                  onOpenWorkspace();
                }
              }}
              className="mt-8 w-full max-w-sm flex items-center justify-center gap-3 px-6 py-3.5 text-sm ref-btn-primary disabled:opacity-60"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.8 10.2h-9.6v3.9h5.5c-.2 1.4-1.6 4.1-5.5 4.1-3.3 0-6-2.7-6-6.2s2.7-6.2 6-6.2c1.9 0 3.2.8 3.9 1.5l2.7-2.6C17 3.1 14.8 2 12.2 2 6.7 2 2.2 6.5 2.2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.3-.2-2z"
                />
              </svg>
              {signingIn ? 'Opening Google Sign-In...' : 'Continue with Google'}
            </button>

            <p className="mt-6 text-xs text-ink-4 leading-relaxed max-w-md">
              {mode === 'login'
                ? 'Existing accounts redirect automatically to their workspace. First-time users choose Brand or Clipper after signing in.'
                : 'Admin access is restricted to authorized operations accounts. Public registration supports Brand and Clipper accounts.'}
            </p>
            {mode === 'login' && (
              <div className="mt-6 pt-5 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-ink-4">Platform operations team?</span>
                <button
                  type="button"
                  onClick={() => onNavigate('admin-login')}
                  className="inline-flex items-center gap-1.5 text-ink-2 hover:text-accent-aqua transition-colors font-medium"
                >
                  <Shield className="w-3.5 h-3.5 text-accent-aqua" /> Admin Login
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  // ==================== DEDICATED ADMIN LOGIN ====================
  if (page === 'admin-login') {
    const isNonAdminSignedIn = Boolean(profile && profile.role !== 'admin');

    return (
      <section className="min-h-[calc(100vh-76px)] bg-canvas flex items-center justify-center px-4 sm:px-8 py-12 sm:py-16">
        <div className="w-full max-w-[960px] rounded-[28px] border border-line-strong bg-surface-alt overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-w-0">
          <div className="lg:col-span-5 ref-hero-surface p-7 sm:p-10 flex flex-col justify-between gap-8 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <BrandMark />
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-line-strong bg-surface/60 text-[11px] font-medium text-accent-aqua">
                <Shield className="w-3.5 h-3.5" /> Admin
              </span>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-medium text-accent-aqua">Operations Console</p>
              <h2 className="text-2xl font-normal tracking-[-0.02em] text-ink leading-snug">
                Dedicated governance for TESRACT operations.
              </h2>
              <p className="text-xs text-ink-2 leading-relaxed">
                Authorized administrators manage campaign approvals, seven-day view verification, fraud review, manual UTR payouts, user accounts, FAQs, and global platform rules.
              </p>
            </div>

            <div className="space-y-2 text-xs text-ink-3 border-t border-line/60 pt-5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-accent-aqua shrink-0" />
                <span>Server-verified role-based access</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-accent-aqua shrink-0" />
                <span>Full audit trail on privileged actions</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-accent-aqua shrink-0" />
                <span>Restricted to authorized admin accounts</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 p-7 sm:p-12 flex flex-col justify-center min-w-0">
            {isNonAdminSignedIn && profile ? (
              <div className="space-y-5 min-w-0">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-danger-border bg-danger-bg text-xs font-medium text-danger">
                  <Shield className="w-3.5 h-3.5 shrink-0" /> Access Denied
                </div>
                <div className="space-y-2">
                  <h1 className="text-2xl sm:text-3xl font-normal tracking-[-0.025em] text-ink">
                    Admin authorization required
                  </h1>
                  <p className="text-sm text-ink-3 leading-relaxed">
                    You are currently signed in as{' '}
                    <span className="font-mono text-ink break-all">{profile.email}</span> (
                    <span className="capitalize">{profile.role}</span>), which is not authorized to access the TESRACT Admin Console.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await logout();
                    }}
                    className="px-5 py-3 text-sm ref-btn-primary inline-flex items-center gap-2"
                  >
                    <LogOut className="w-4 h-4" /> Sign Out &amp; Switch Account
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenWorkspace()}
                    className="px-5 py-3 text-sm ref-btn-outline"
                  >
                    Go to My Workspace
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate('home')}
                  className="text-xs text-ink-4 hover:text-ink transition-colors underline underline-offset-4 w-fit"
                >
                  Back to public website
                </button>
              </div>
            ) : (
              <div className="space-y-6 min-w-0">
                <div>
                  <p className="text-xs font-medium text-accent-aqua mb-2">Restricted Portal</p>
                  <h1 className="text-3xl font-normal tracking-[-0.025em] text-ink">
                    Admin Sign In
                  </h1>
                  <p className="mt-2.5 text-sm text-ink-3 leading-relaxed max-w-md">
                    Sign in with your authorized Operations Administrator Google account to open the TESRACT Admin Console.
                  </p>
                </div>

                {authError && <ErrorInline message={authError} />}

                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={async () => {
                      if (signingIn) return;
                      const user = await loginWithGoogle(undefined);
                      if (user?.role === 'admin') {
                        onOpenWorkspace();
                      }
                    }}
                    className="w-full max-w-sm flex items-center justify-center gap-3 px-6 py-3.5 text-sm ref-btn-primary disabled:opacity-60"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M21.8 10.2h-9.6v3.9h5.5c-.2 1.4-1.6 4.1-5.5 4.1-3.3 0-6-2.7-6-6.2s2.7-6.2 6-6.2c1.9 0 3.2.8 3.9 1.5l2.7-2.6C17 3.1 14.8 2 12.2 2 6.7 2 2.2 6.5 2.2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.3-.2-2z"
                      />
                    </svg>
                    {signingIn ? 'Verifying Admin Account...' : 'Sign in with Authorized Google'}
                  </button>
                  <p className="text-xs text-ink-4 leading-relaxed max-w-md">
                    Brand and Clipper accounts cannot enter the Admin Console. If you are looking for your creator or brand dashboard, use the{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('login')}
                      className="text-ink-2 hover:text-accent-aqua underline underline-offset-4"
                    >
                      standard login page
                    </button>
                    .
                  </p>
                </div>

                <div className="pt-5 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onNavigate('home')}
                    className="text-ink-3 hover:text-ink transition-colors"
                  >
                    ← Back to TESRACT Website
                  </button>
                  <span className="text-ink-4">Protected Operations Access</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  // ==================== DISCOVER CAMPAIGNS MARKETPLACE ====================
  if (page === 'campaigns') {
    return (
      <div className="bg-canvas min-h-[calc(100vh-76px)]">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-14">
          <div className="ref-hero-surface rounded-[28px] px-6 sm:px-12 py-12 sm:py-14 text-center">
            <div className="inline-flex items-center gap-2 ref-badge rounded-full p-1 pr-4 text-xs text-ink">
              <span className="px-2.5 py-0.5 rounded-full hero-badge-pill text-ink font-medium">
                Live
              </span>
              <span>Public Campaign Marketplace</span>
            </div>
            <h1 className="mt-5 text-3xl sm:text-5xl font-normal tracking-[-0.03em] text-ink text-balance">
              Discover Campaigns
            </h1>
            <p className="mt-3 text-sm sm:text-base text-ink-2 max-w-xl mx-auto">
              Browse live briefs, payout rates per 1K views, total budgets, and verified clipper earnings before joining.
            </p>
          </div>

          {/* Search & filter bar */}
          <div className="mt-8 ref-card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-2 flex-1 w-full lg:max-w-md">
              <div className="relative flex-1 min-w-0">
                <Search
                  className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadCampaigns();
                  }}
                  aria-label="Search campaigns"
                  placeholder="Search brand, title, or category..."
                  className="ts-input pl-11 pr-3.5"
                />
              </div>
              <button
                type="button"
                onClick={loadCampaigns}
                className="px-4 py-2.5 text-xs ref-btn-white whitespace-nowrap shrink-0"
              >
                Search
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                aria-label="Filter by platform"
                className="ts-input !w-auto text-xs"
              >
                <option value="all">All Platforms</option>
                <option value="instagram">Instagram Reels</option>
                <option value="youtube">YouTube Shorts</option>
                <option value="tiktok">TikTok</option>
                <option value="x">X (Twitter)</option>
              </select>

              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                aria-label="Filter by category"
                className="ts-input !w-auto text-xs"
              >
                <option value="All">All Categories</option>
                {CAMPAIGN_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={campaignType}
                onChange={(e) => setCampaignType(e.target.value)}
                aria-label="Filter by campaign type"
                className="ts-input !w-auto text-xs"
              >
                <option value="ALL">All Campaigns</option>
                <option value="view_pay">View Type</option>
                <option value="pool">Pool Type</option>
              </select>

              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort campaigns"
                className="ts-input !w-auto text-xs"
              >
                <option value="featured">Featured First</option>
                <option value="cpm_desc">Highest Rate</option>
                <option value="budget_desc">Largest Budget</option>
                <option value="newest">Newest</option>
              </select>
            </div>
          </div>

          <div className="mt-8">
            {loadingCampaigns ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-80 rounded-[20px] bg-surface border border-line animate-pulse"
                  />
                ))}
              </div>
            ) : campaigns.length === 0 ? (
              <EmptyState
                title="No matching published campaigns"
                description="Clear your search query or adjust platform, category, and campaign type filters."
                actionLabel="Reset Filters"
                onAction={() => {
                  setSearch('');
                  setCategory('All');
                  setPlatform('all');
                  setCampaignType('ALL');
                  setSort('featured');
                }}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {campaigns.map((camp) => (
                  <CampaignCard
                    key={camp.id}
                    campaign={camp}
                    usdToInrRate={usdToInrRate}
                    onSelect={setSelectedCampaign}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        <CampaignDetailModal
          campaign={selectedCampaign}
          usdToInrRate={usdToInrRate}
          open={Boolean(selectedCampaign)}
          onClose={() => setSelectedCampaign(null)}
          onRequireLogin={(campaignId) => {
            if (onRequireClipperLogin) onRequireClipperLogin(campaignId);
            else onNavigate('register-clipper');
          }}
          onJoined={() => loadCampaigns()}
        />
      </div>
    );
  }

  // ==================== FOR BRANDS ====================
  if (page === 'brands') {
    return (
      <div className="bg-canvas min-h-[calc(100vh-76px)]">
        <section className="max-w-[1280px] mx-auto px-5 sm:px-8 pt-6 pb-16">
          <div className="ref-hero-surface rounded-[28px] px-6 sm:px-14 py-16 sm:py-24 text-center">
            <div className="inline-flex items-center gap-2.5 ref-badge rounded-full p-1 pr-4 text-xs text-ink">
              <span className="px-2.5 py-0.5 rounded-full hero-badge-pill text-ink font-medium">
                For Brands
              </span>
              <span>Turn content into measurable distribution.</span>
            </div>
            <h1 className="mt-7 text-[clamp(2.3rem,5vw,4rem)] font-normal tracking-[-0.03em] leading-[1.08] text-ink text-balance max-w-3xl mx-auto">
              Turn content into measurable distribution.
            </h1>
            <p className="mt-5 text-base text-ink-2 max-w-2xl mx-auto leading-relaxed">
              Publish campaigns with authorized footage, set CPM rates and hard budget caps, and pay strictly for seven-day verified views across independent clippers.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('register-brand')}
                className="px-7 py-3.5 text-sm ref-hero-cta inline-flex items-center gap-2"
              >
                <Zap className="w-4 h-4 ref-hero-cta-icon" />
                Register Your Brand
              </button>
              <button
                type="button"
                onClick={() => onNavigate('how-it-works')}
                className="px-6 py-3.5 text-sm ref-hero-outline-btn"
              >
                See How It Works
              </button>
            </div>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              { title: 'Create campaigns', body: 'Define your campaign brief, target platforms, minimum view threshold, and per-clip payout caps.' },
              { title: 'Upload authorized footage', body: 'Attach direct file uploads or Google Drive, Dropbox, and Frame.io links gated to joined clippers.' },
              { title: 'Set budgets & CPM', body: 'Lock INR or USD budgets with transparent CPM payout math enforced atomically on every finalization.' },
              { title: 'Set campaign rules', body: 'Specify editing requirements, captions, tags, and prohibited content guidelines upfront.' },
              { title: 'Reach independent clippers', body: 'Make approved campaigns discoverable to independent short-form editors across India and globally.' },
              { title: 'Track & review verified views', body: 'Monitor submissions, inspect seven-day verification outcomes, and export campaign reports as CSV.' },
            ].map((item) => (
              <div key={item.title} className="ref-card p-7">
                <CheckCircle2 className="w-5 h-5 text-accent-aqua" />
                <h2 className="mt-4 text-lg font-medium text-ink">{item.title}</h2>
                <p className="mt-2 text-sm text-ink-3 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // ==================== FOR CLIPPERS ====================
  if (page === 'clippers') {
    return (
      <div className="bg-canvas min-h-[calc(100vh-76px)]">
        <section className="max-w-[1280px] mx-auto px-5 sm:px-8 pt-6 pb-16">
          <div className="ref-hero-surface rounded-[28px] px-6 sm:px-14 py-16 sm:py-24 text-center">
            <div className="inline-flex items-center gap-2.5 ref-badge rounded-full p-1 pr-4 text-xs text-ink">
              <span className="px-2.5 py-0.5 rounded-full hero-badge-pill ts-clippers-label font-medium">
                For Clippers
              </span>
              <span>Create. Publish. Earn from verified views.</span>
            </div>
            <h1 className="mt-7 text-[clamp(2.3rem,5vw,4rem)] font-normal tracking-[-0.03em] leading-[1.08] text-ink text-balance max-w-3xl mx-auto">
              Create. Publish. Earn from verified views.
            </h1>
            <p className="mt-5 text-base text-ink-2 max-w-2xl mx-auto leading-relaxed">
              Discover live brand campaigns, download cleared footage, publish edited clips on Reels, Shorts, TikTok, or X, and withdraw verified earnings via UPI or bank transfer.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('register-clipper')}
                className="px-7 py-3.5 text-sm ref-hero-cta inline-flex items-center gap-2"
              >
                <Zap className="w-4 h-4 ref-hero-cta-icon" />
                Register as Clipper
              </button>
              <button
                type="button"
                onClick={() => onNavigate('campaigns')}
                className="px-6 py-3.5 text-sm ref-hero-outline-btn"
              >
                Discover Campaigns
              </button>
            </div>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              { step: '01', title: 'Discover & join campaigns', body: 'Inspect exact CPM, remaining budgets, platform rules, and thresholds before joining.' },
              { step: '02', title: 'Download authorized footage', body: 'Access brand-provided files and cloud links safely inside your Clipper workspace.' },
              { step: '03', title: 'Edit & publish videos', body: 'Cut engaging vertical clips matching campaign rules and post to your social accounts.' },
              { step: '04', title: 'Submit published URLs', body: 'Paste your live post link to enter the seven-day manual verification queue.' },
              { step: '05', title: 'Track seven-day verification', body: 'View every Day 1–7 checkpoint snapshot and operations note in real time.' },
              { step: '06', title: 'Earn & withdraw payouts', body: 'Receive atomic wallet credits in INR or USD and request UPI or bank withdrawals.' },
            ].map((item) => (
              <div key={item.step} className="ref-card p-7">
                <p className="font-mono text-xs text-accent-aqua">{item.step}</p>
                <h2 className="mt-3 text-lg font-medium text-ink">{item.title}</h2>
                <p className="mt-2 text-sm text-ink-3 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // ==================== HOW IT WORKS ====================
  if (page === 'how-it-works') {
    const flow = [
      { n: '01', label: 'Brand', title: 'Launch a campaign brief', body: 'Brands define campaign requirements, CPM rates, INR or USD budget pools, and upload authorized source footage.' },
      { n: '02', label: 'Campaign', title: 'Admin review & publishing', body: 'TESRACT reviews footage rights, rules, and budget bounds before publishing the campaign publicly.' },
      { n: '03', label: 'Clippers', title: 'Join & access footage', body: 'Independent clippers discover live briefs, join campaigns, and download cleared source files.' },
      { n: '04', label: 'Published Content', title: 'Edit, publish & submit links', body: 'Clippers edit vertical videos, post on eligible social channels, and submit the live video URL.' },
      { n: '05', label: 'View Verification', title: 'Seven-day manual audit', body: 'Operations logs checkpoints across seven days, flags suspicious spikes, and locks final eligible views.' },
      { n: '06', label: 'Earnings', title: 'Ledger credit & payout', body: 'Earnings calculate deterministically with budget protection. Clippers withdraw via UPI or bank transfer.' },
    ];
    return (
      <section className="bg-canvas min-h-[calc(100vh-76px)] px-5 sm:px-8 pt-6 pb-20">
        <div className="max-w-[1280px] mx-auto">
          <div className="ref-hero-surface rounded-[28px] px-6 sm:px-14 py-14 sm:py-20 text-center">
            <h1 className="text-3xl sm:text-5xl font-normal tracking-[-0.03em] text-ink">
              How TESRACT Works
            </h1>
            <p className="mt-4 text-base text-ink-2 max-w-2xl mx-auto">
              Brand → Campaign → Clippers → Published Content → View Verification → Earnings
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {flow.map((step) => (
              <div key={step.n} className="ref-card p-7 flex flex-col">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-accent-aqua">{step.n}</span>
                  <span className="px-2.5 py-0.5 rounded-full border border-line-strong bg-subtle text-[11px] text-ink-2">
                    {step.label}
                  </span>
                </div>
                <h2 className="mt-5 text-xl font-medium text-ink">{step.title}</h2>
                <p className="mt-2.5 text-sm text-ink-3 leading-relaxed">{step.body}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 ref-cta-surface rounded-[28px] border border-line p-8 sm:p-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <h3 className="text-2xl font-normal text-ink">Ready to begin?</h3>
              <p className="mt-1.5 text-sm text-ink-2">
                Explore live campaigns or create a Brand or Clipper account in minutes.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('campaigns')}
                className="px-6 py-3 text-sm ref-btn-outline"
              >
                Discover Campaigns
              </button>
              <button
                type="button"
                onClick={() => onNavigate('get-started')}
                className="px-6 py-3 text-sm ref-btn-white"
              >
                Get Started
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // ==================== ABOUT ====================
  if (page === 'about') {
    return (
      <section className="bg-canvas min-h-[calc(100vh-76px)] px-5 sm:px-8 pt-6 pb-20">
        <div className="max-w-[1280px] mx-auto">
          <div className="ref-hero-surface rounded-[28px] px-6 sm:px-14 py-16 sm:py-24 text-center">
            <div className="inline-flex items-center gap-2.5 ref-badge rounded-full p-1 pr-4 text-xs text-ink">
              <span className="px-2.5 py-0.5 rounded-full hero-badge-pill text-ink font-medium">
                About TESRACT
              </span>
              <span>India-first. Built for global scale.</span>
            </div>
            <h1 className="mt-7 text-3xl sm:text-5xl font-normal tracking-[-0.03em] leading-[1.08] text-ink text-balance max-w-3xl mx-auto">
              India&apos;s first performance-based content clipping marketplace.
            </h1>
            <p className="mt-5 text-base text-ink-2 max-w-2xl mx-auto leading-relaxed">
              TESRACT exists to give brands measurable short-form distribution and give independent editors a transparent, verified way to earn from every eligible view.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 ref-card p-8 sm:p-10 space-y-4">
              <p className="text-xs font-medium text-accent-aqua">Mission & Product Philosophy</p>
              <h2 className="text-2xl sm:text-3xl font-normal tracking-[-0.02em] text-ink">
                Fair, verifiable economics for the short-form economy.
              </h2>
              <p className="text-sm text-ink-3 leading-relaxed">
                Great long-form content—podcasts, creator broadcasts, esports streams, music sessions, and product launches—often holds far more cultural reach than a single channel can capture alone. TESRACT connects those authorized archives with independent video editors who cut, publish, and distribute clips natively across social platforms.
              </p>
              <p className="text-sm text-ink-3 leading-relaxed">
                Instead of opaque retainers or unverified view counters, every payout on TESRACT runs through published CPM rules, a seven-day manual verification window, fraud screening, and a row-locked dual-currency wallet ledger supporting INR (UPI & bank transfer) and USD.
              </p>
            </div>
            <div className="lg:col-span-5 grid grid-cols-1 gap-5">
              {[
                { title: 'Verified views only', desc: 'Seven-day manual audits protect brand budgets and reward authentic organic reach.' },
                { title: 'India-first rails', desc: 'Native INR & USD wallet accounting with UPI and bank transfer settlement workflows.' },
                { title: 'Explicit rules & caps', desc: 'CPM rates, view thresholds, and per-clip maximums are published before anyone joins.' },
              ].map((item) => (
                <div key={item.title} className="ref-card p-6">
                  <h3 className="text-base font-medium text-ink">{item.title}</h3>
                  <p className="mt-1.5 text-sm text-ink-3 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  }

  // ==================== FAQS PAGE ====================
  if (page === 'faqs') {
    const groups = Array.from(new Set(faqs.map((f) => f.groupName)));
    return (
      <section className="bg-canvas min-h-[calc(100vh-76px)] px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-4xl mx-auto">
          <p className="text-xs font-medium text-accent-aqua">Frequently asked questions</p>
          <h1 className="mt-2 text-3xl sm:text-5xl font-normal tracking-[-0.03em] text-ink">
            Rules, verification, and payouts
          </h1>

          <div className="mt-12 space-y-10">
            {groups.map((group) => (
              <div key={group} className="space-y-3">
                <h2 className="text-xs font-medium text-ink-3 uppercase tracking-[0.08em]">
                  {group}
                </h2>
                <div className="ref-card divide-y divide-line-soft overflow-hidden">
                  {faqs
                    .filter((f) => f.groupName === group)
                    .map((faq) => {
                      const isOpen = openFaqId === faq.id;
                      return (
                        <div key={faq.id}>
                          <button
                            type="button"
                            onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                            className="w-full px-6 py-5 flex items-center justify-between gap-6 text-left hover:bg-subtle transition-colors"
                          >
                            <span className="text-base font-medium text-ink">{faq.question}</span>
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4 text-accent-aqua shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-ink-4 shrink-0" />
                            )}
                          </button>
                          {isOpen && (
                            <div className="px-6 pb-5 text-sm text-ink-3 leading-relaxed">
                              {faq.answer}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // ==================== HOMEPAGE (EXACT REFERENCE VISUAL LANGUAGE) ====================
  const activeDayData = VERIFICATION_DAYS.find((d) => d.day === activeDay) ?? VERIFICATION_DAYS[0];
  const viewCalcResult = calculateViewTypeEarnings({
    views: viewEstViews,
    rewardRate: viewEstRate,
    viewRateUnit: 1000,
    minViewsThreshold: viewEstMinViews,
    maxPayoutPerClip: viewEstCap > 0 ? viewEstCap : null,
    remainingBudget: viewEstRemainingBudget,
  });

  const poolInvalidViews = poolEstMyViews > poolEstTotalViews;
  const poolCalcResult =
    poolEstMethod === 'proportional' && !poolInvalidViews && poolEstTotalViews > 0 && poolEstBudget > 0
      ? calculatePoolDistribution({
          totalPool: poolEstBudget,
          allocationMethod: 'proportional',
          entries: [
            {
              submissionId: 1,
              clipperId: 1,
              eligibleViews: poolEstMyViews,
            },
            ...(poolEstTotalViews - poolEstMyViews > 0
              ? [
                  {
                    submissionId: 2,
                    clipperId: 2,
                    eligibleViews: poolEstTotalViews - poolEstMyViews,
                  },
                ]
              : []),
          ],
        })
      : null;
  const poolMyPayout = poolCalcResult?.payouts.find((p) => p.submissionId === 1) ?? null;
  const poolShareDisplay =
    !poolInvalidViews && poolEstTotalViews > 0
      ? Number(((poolEstMyViews / poolEstTotalViews) * 100).toFixed(2))
      : 0;

  return (
    <div className="bg-canvas text-ink">
      {/* 1. SIGNATURE REFERENCE HERO — Rounded luminous gradient card melting into pure black */}
      <section className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-1 sm:pt-2">
        <div className="ref-hero-surface rounded-[28px] sm:rounded-[32px] px-6 sm:px-12 pt-16 pb-20 sm:pt-24 sm:pb-28 md:min-h-[540px] flex flex-col items-center justify-center text-center">
          {/* Reference frosted pill badge */}
          <div className="inline-flex items-center gap-2.5 ref-badge rounded-full p-1 pr-4 text-[13px] text-ink">
            <span className="px-3 py-0.5 rounded-full hero-badge-pill text-ink font-medium text-xs">
              India-First
            </span>
            <span>Performance-based clipping marketplace</span>
          </div>

          {/* Reference centered sleek light-regular display headline */}
          <h1 className="mt-8 sm:mt-9 text-[clamp(2.4rem,5.9vw,4.6rem)] font-normal tracking-[-0.03em] leading-[1.08] text-ink max-w-4xl text-balance">
            The future of
            <br />
            content distribution.
          </h1>

          {/* Reference concise centered subtitle */}
          <p className="mt-6 text-base sm:text-[18px] font-normal text-ink-2 max-w-2xl leading-relaxed">
            Brands publish campaigns with authorized footage. Independent clippers post short-form videos and earn on seven-day verified views.
          </p>

          {/* Reference signature translucent outlined glass pill CTA */}
          <div className="mt-10 flex flex-col items-center gap-5">
            <button
              type="button"
              onClick={() => (profile ? onOpenWorkspace() : onNavigate('get-started'))}
              className="px-8 py-3.5 text-[15px] font-medium ref-hero-cta inline-flex items-center gap-2.5"
            >
              <Zap className="w-4 h-4 ref-hero-cta-icon" />
              {profile ? 'Open Workspace' : 'Get Started'}
            </button>
            <div className="flex flex-wrap items-center justify-center gap-5 text-[13px] hero-ink-soft">
              <button
                type="button"
                onClick={() => onNavigate('campaigns')}
                className="hero-link underline underline-offset-4 transition-colors"
              >
                Discover Campaigns
              </button>
              <span className="hero-dot" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('brands')}
                className="hero-link underline underline-offset-4 transition-colors"
              >
                For Brands
              </button>
              <span className="hero-dot" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('clippers')}
                className="hero-link underline underline-offset-4 transition-colors"
              >
                For Clippers
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. REFERENCE MONOCHROME STRIP BELOW HERO (Truthful channels & payout rails — NO fake press logos!) */}
      <section className="max-w-[1280px] mx-auto px-5 sm:px-8 py-14 sm:py-16 text-center">
        <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-ink-4">
          Supported Platforms & Payout Rails
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-10 sm:gap-x-16 gap-y-4 text-ink-2">
          <span className="text-base sm:text-lg font-medium tracking-[-0.01em]">Instagram Reels</span>
          <span className="text-base sm:text-lg font-medium tracking-[-0.01em]">YouTube Shorts</span>
          <span className="text-base sm:text-lg font-medium tracking-[-0.01em]">TikTok</span>
          <span className="text-base sm:text-lg font-semibold tracking-[0.04em]">X</span>
          <span className="text-base sm:text-lg font-medium tracking-[-0.01em]">UPI &amp; Bank</span>
        </div>
      </section>

      {/* 3. BRAND & CLIPPER CORE POSITIONING — Two Reference Glass Panels */}
      <section className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="ref-panel p-8 sm:p-11 flex flex-col justify-between ts-panel-blue">
            <div>
              <p className="text-xs font-medium tracking-[0.08em] uppercase text-accent-blue">
                For Brands
              </p>
              <h2 className="mt-4 text-3xl sm:text-[34px] font-normal tracking-[-0.025em] leading-[1.14] text-ink text-balance">
                Turn content into measurable distribution.
              </h2>
              <p className="mt-4 text-sm sm:text-base text-ink-3 leading-relaxed">
                Upload authorized footage, lock your CPM rate and total budget, and reach independent clippers without fixed retainers. Only seven-day verified views count.
              </p>
            </div>
            <div className="mt-8">
              <button
                type="button"
                onClick={() => onNavigate('register-brand')}
                className="px-6 py-3 text-sm ref-btn-white inline-flex items-center gap-2"
              >
                Launch a Campaign <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="ref-panel p-8 sm:p-11 flex flex-col justify-between ts-panel-aqua">
            <div>
              <p className="text-xs font-medium tracking-[0.08em] uppercase ts-clippers-label">
                For Clippers
              </p>
              <h2 className="mt-4 text-3xl sm:text-[34px] font-normal tracking-[-0.025em] leading-[1.14] text-ink text-balance">
                Create. Publish. Earn from verified views.
              </h2>
              <p className="mt-4 text-sm sm:text-base text-ink-3 leading-relaxed">
                Join open campaigns, download cleared source footage, publish vertical clips on your social accounts, and withdraw verified earnings in INR or USD via UPI or bank transfer.
              </p>
            </div>
            <div className="mt-8">
              <button
                type="button"
                onClick={() => onNavigate('register-clipper')}
                className="px-6 py-3 text-sm ref-btn-primary inline-flex items-center gap-2"
              >
                Start Clipping <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. CAMPAIGN DISCOVERY PREVIEW — Real DB Briefs */}
      <section className="max-w-[1280px] mx-auto px-5 sm:px-8 py-16 sm:py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-medium text-accent-aqua">Live Marketplace</p>
            <h2 className="mt-2 text-3xl sm:text-4xl font-normal tracking-[-0.025em] text-ink">
              Published campaigns
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('campaigns')}
            className="px-5 py-2.5 text-xs ref-btn-outline inline-flex items-center gap-1.5 whitespace-nowrap w-fit"
          >
            View All Campaigns <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {campaigns.length === 0 ? (
          <EmptyState
            title="Loading live campaigns"
            description="Browse the Discover Campaigns page to inspect all active briefs, rates, and budgets."
            actionLabel="Open Discover Campaigns"
            onAction={() => onNavigate('campaigns')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {campaigns.slice(0, 3).map((camp) => (
              <CampaignCard
                key={camp.id}
                campaign={camp}
                usdToInrRate={usdToInrRate}
                onSelect={setSelectedCampaign}
              />
            ))}
          </div>
        )}
      </section>

      {/* 5. CONTENT CATEGORIES */}
      <section className="max-w-[1280px] mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="mb-8">
          <p className="text-xs font-medium text-accent-blue">Content Categories</p>
          <h2 className="mt-2 text-3xl sm:text-4xl font-normal tracking-[-0.025em] text-ink">
            Formats built for clipping
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {CATEGORY_PREVIEW.map((cat) => (
            <button
              key={cat.name}
              type="button"
              onClick={() => {
                setCategory(cat.name);
                onNavigate('campaigns');
              }}
              className="ref-card ref-card-interactive overflow-hidden text-left group"
            >
              <div className="aspect-[16/10] overflow-hidden bg-canvas">
                <CampaignCover
                  coverKey={cat.cover}
                  alt={cat.name}
                  className="w-full h-full transition-transform duration-500 group-hover:scale-[1.04]"
                />
              </div>
              <div className="p-5">
                <h3 className="text-base font-medium text-ink group-hover:text-accent-aqua transition-colors">
                  {cat.name}
                </h3>
                <p className="mt-1.5 text-xs text-ink-3 leading-relaxed">{cat.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 6. HOW THE MARKETPLACE WORKS */}
      <section className="max-w-[1280px] mx-auto px-5 sm:px-8 py-16 sm:py-20">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <p className="text-xs font-medium text-accent-aqua">How It Works</p>
          <h2 className="mt-2 text-3xl sm:text-4xl font-normal tracking-[-0.025em] text-ink">
            From footage to verified payout
          </h2>
          <p className="mt-3 text-sm text-ink-3">
            Brand → Campaign → Clippers → Published Content → View Verification → Earnings
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            { n: '01', actor: 'Brand', title: 'Upload footage & rules', body: 'Clients supply authorized source footage, set CPM, budget caps, and campaign rules.' },
            { n: '02', actor: 'Campaign', title: 'Approved & published', body: 'TESRACT reviews terms and publishes the campaign to the public marketplace.' },
            { n: '03', actor: 'Clippers', title: 'Join & download assets', body: 'Registered clippers join campaigns and download authorized clips safely.' },
            { n: '04', actor: 'Published Content', title: 'Post & submit URL', body: 'Editors publish vertical clips to social media and submit the live post links.' },
            { n: '05', actor: 'View Verification', title: 'Seven-day audit', body: 'TESRACT checks views over seven days and holds suspicious spikes for review.' },
            { n: '06', actor: 'Earnings', title: 'Verified wallet payout', body: 'Earnings credit atomically and withdraw via UPI or bank transfer with UTR tracking.' },
          ].map((item) => (
            <div key={item.n} className="ref-card p-6 sm:p-7">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-accent-aqua">{item.n}</span>
                <span className="text-ink-4">{item.actor}</span>
              </div>
              <h3 className="mt-4 text-lg font-medium text-ink">{item.title}</h3>
              <p className="mt-2 text-sm text-ink-3 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 7. SEVEN-DAY VERIFICATION EXPLANATION */}
      <section className="max-w-[1280px] mx-auto px-5 sm:px-8 py-14 sm:py-18">
        <div className="ref-panel p-6 sm:p-10 lg:p-12">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-accent-blue">Seven-Day Verification</p>
            <h2 className="mt-2 text-3xl sm:text-4xl font-normal tracking-[-0.025em] text-ink">
              Every view is audited before payout
            </h2>
            <p className="mt-3 text-sm sm:text-base text-ink-3 leading-relaxed">
              Click any day below to inspect how TESRACT verifies submitted clips across a seven-day window.
            </p>
          </div>

          <div className="mt-8 flex flex-wrap gap-2" role="tablist" aria-label="Seven-day checkpoints">
            {VERIFICATION_DAYS.map((item) => {
              const selected = item.day === activeDay;
              return (
                <button
                  key={item.day}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveDay(item.day)}
                  className={`px-4 py-2 text-xs font-mono rounded-full border transition-all ${
                    selected
                      ? 'ref-btn-primary border border-transparent font-medium'
                      : 'bg-inset border-line-strong text-ink-2 hover:border-line-strong hover:text-ink'
                  }`}
                >
                  Day {item.day}
                </button>
              );
            })}
          </div>

          <div className="mt-7 rounded-[20px] border border-line bg-inset p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7">
              <p className="font-mono text-xs text-accent-aqua">
                Checkpoint 0{activeDayData.day} / 07
              </p>
              <h3 className="mt-2 text-2xl font-normal text-ink">{activeDayData.phase}</h3>
              <p className="mt-2.5 text-sm sm:text-base text-ink-3 leading-relaxed">
                {activeDayData.summary}
              </p>
            </div>
            <div className="lg:col-span-5 lg:border-l lg:border-line lg:pl-7 space-y-4">
              <div>
                <p className="text-[11px] text-ink-4">Audit Control</p>
                <p className="mt-1 text-sm font-medium text-ink">{activeDayData.check}</p>
              </div>
              <div>
                <p className="text-[11px] text-ink-4">Outcome</p>
                <p className="mt-1 text-sm text-ink-2">{activeDayData.outcome}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 8. PERFORMANCE-BASED PAYMENT ESTIMATOR */}
      <section className="max-w-[1280px] mx-auto px-5 sm:px-8 py-14 sm:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <div className="lg:col-span-5 pt-2">
            <p className="text-xs font-medium text-accent-aqua">Performance-Based Payment</p>
            <h2 className="mt-2 text-3xl sm:text-4xl font-normal tracking-[-0.025em] text-ink text-balance">
              Know how you earn before you post.
            </h2>

            {estimatorType === 'view_pay' ? (
              <div className="mt-5 space-y-5">
                <p className="text-sm sm:text-base text-ink-2 leading-relaxed">
                  You earn based on the verified views your clip receives.
                </p>

                <div className="space-y-2.5 text-sm text-ink-3 border-l border-line pl-4">
                  <p className="text-xs font-medium text-ink-2">Simple example</p>
                  <p>1. Your clip gets <span className="font-mono text-ink tabular-nums">75,000</span> eligible views.</p>
                  <p>2. Reward rate is <span className="font-mono text-ink tabular-nums">$2.14</span> per 1,000 views.</p>
                  <p>
                    3. <span className="font-mono text-ink tabular-nums">75,000 ÷ 1,000 × $2.14</span> ={' '}
                    <span className="font-mono font-medium text-ink tabular-nums">$160.50</span> estimated earnings.
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                <p className="text-sm sm:text-base text-ink-2 leading-relaxed">
                  The brand sets a fixed reward pool. Eligible clippers receive rewards according to the campaign&apos;s distribution rules.
                </p>

                {poolEstMethod === 'proportional' ? (
                  <div className="space-y-2.5 text-sm text-ink-3 border-l border-line pl-4">
                    <p className="text-xs font-medium text-ink-2">Simple proportional example</p>
                    <p>1. Your eligible views: <span className="font-mono text-ink tabular-nums">100,000</span>.</p>
                    <p>2. Total eligible views: <span className="font-mono text-ink tabular-nums">1,000,000</span> (10% share).</p>
                    <p>
                      3. <span className="font-mono text-ink tabular-nums">10% × $2,000</span> pool ={' '}
                      <span className="font-mono font-medium text-ink tabular-nums">$200</span> estimated reward.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 text-sm text-ink-3 border-l border-line pl-4">
                    <p className="text-xs font-medium text-ink-2">Other pool reward methods</p>
                    <p>
                      Some campaigns pay preset amounts by final rank or fixed reward tiers instead of dividing the pool by view share.
                    </p>
                  </div>
                )}
              </div>
            )}

            <p className="mt-6 text-xs text-ink-4 leading-relaxed">
              Figures shown are estimates, not guaranteed payouts. Final earnings may change after the 7-day verification review removes ineligible views and applies campaign caps, minimums, or budget limits.
            </p>
          </div>

          <div className="lg:col-span-7 ref-card p-6 sm:p-9 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-line">
              <p className="text-sm font-medium text-ink">Earnings Estimator</p>
              <div
                role="tablist"
                aria-label="Campaign payment type"
                className="inline-flex rounded-full ts-toggle-track p-1 self-start sm:self-auto"
              >
                {(
                  [
                    { key: 'view_pay', label: 'View Type' },
                    { key: 'pool', label: 'Pool Type' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={estimatorType === item.key}
                    onClick={() => setEstimatorType(item.key)}
                    className={`px-4 py-1.5 text-xs rounded-full transition-colors whitespace-nowrap ${
                      estimatorType === item.key
                        ? 'ts-toggle-active font-medium'
                        : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {estimatorType === 'view_pay' ? (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center justify-between gap-4 text-xs mb-2.5">
                    <label htmlFor="view-est-slider" className="text-ink-3">
                      Estimated Eligible Views
                    </label>
                    <span className="font-mono font-medium text-ink tabular-nums">
                      {formatNumber(viewEstViews)} views
                    </span>
                  </div>
                  <input
                    id="view-est-slider"
                    type="range"
                    min={0}
                    max={500000}
                    step={1000}
                    value={viewEstViews}
                    onChange={(e) => setViewEstViews(Number(e.target.value))}
                    className="w-full ts-accent-control cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <label className="block">
                    <span className="text-xs text-ink-3">Reward per 1,000 Views ($)</span>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      step={0.01}
                      value={viewEstRate}
                      onChange={(e) => setViewEstRate(Math.max(0, Number(e.target.value)))}
                      className="ts-input mt-1.5 font-mono tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-ink-3">Per-Clip Maximum Reward ($)</span>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      value={viewEstCap}
                      onChange={(e) => setViewEstCap(Math.max(0, Number(e.target.value)))}
                      className="ts-input mt-1.5 font-mono tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-ink-3">Remaining Campaign Budget ($)</span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={viewEstRemainingBudget}
                      onChange={(e) => setViewEstRemainingBudget(Math.max(0, Number(e.target.value)))}
                      className="ts-input mt-1.5 font-mono tabular-nums"
                    />
                  </label>
                </div>

                <div className="rounded-[14px] border border-line bg-inset px-4 py-3.5 text-xs text-ink-3 space-y-1.5">
                  <p className="font-mono text-ink-2 tabular-nums">
                    {formatNumber(viewEstViews)} ÷ 1,000 × {formatCurrency(viewEstRate, 'USD')} ={' '}
                    <span className="text-ink font-medium">{formatCurrency(viewCalcResult.rawEarnings, 'USD')}</span>
                  </p>
                  <p>
                    {viewEstMinViews > 0
                      ? `Minimum ${formatNumber(viewEstMinViews)} verified views required. `
                      : ''}
                    Enter 0 for Per-Clip Maximum Reward if there is no cap.
                  </p>
                </div>

                <div className="pt-5 border-t border-line flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <p className="text-xs text-ink-3">Estimated Payout (Estimate only)</p>
                    <p className="mt-1 text-4xl font-mono font-medium ref-gradient-text tabular-nums">
                      {formatCurrency(viewCalcResult.finalEarnings, 'USD')}
                    </p>
                  </div>
                  <div className="text-xs text-ink-3 sm:text-right space-y-1">
                    <p className="font-mono tabular-nums">
                      Before limits: {formatCurrency(viewCalcResult.rawEarnings, 'USD')}
                    </p>
                    <p className={viewCalcResult.capApplied !== 'none' ? 'text-accent-aqua font-medium' : 'text-ink-4'}>
                      {viewCalcResult.capApplied === 'none'
                        ? 'Within minimum, cap, and budget limits'
                        : viewCalcResult.capApplied === 'min_threshold'
                          ? `Below ${formatNumber(viewEstMinViews)} minimum views`
                          : viewCalcResult.capApplied === 'per_clip_cap'
                            ? `Capped at ${formatCurrency(viewEstCap, 'USD')} per clip`
                            : `Limited by ${formatCurrency(viewEstRemainingBudget, 'USD')} remaining budget`}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-ink-3 mr-1">Distribution method:</span>
                  {(
                    [
                      { key: 'proportional', label: 'Proportional by Views' },
                      { key: 'rank_based', label: 'Rank-Based / Fixed Rewards' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setPoolEstMethod(m.key)}
                      className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${
                        poolEstMethod === m.key
                          ? 'border-accent-aqua/50 text-ink bg-inset font-medium'
                          : 'border-line text-ink-3 hover:text-ink'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {poolEstMethod === 'proportional' ? (
                  <>
                    <div>
                      <div className="flex items-center justify-between gap-4 text-xs mb-2.5">
                        <label htmlFor="pool-my-views-slider" className="text-ink-3">
                          Your Estimated Eligible Views
                        </label>
                        <span className="font-mono font-medium text-ink tabular-nums">
                          {formatNumber(poolEstMyViews)} views
                        </span>
                      </div>
                      <input
                        id="pool-my-views-slider"
                        type="range"
                        min={0}
                        max={Math.max(100000, poolEstTotalViews)}
                        step={5000}
                        value={Math.min(poolEstMyViews, Math.max(100000, poolEstTotalViews))}
                        onChange={(e) => setPoolEstMyViews(Number(e.target.value))}
                        className="w-full ts-accent-control cursor-pointer"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <label className="block">
                        <span className="text-xs text-ink-3">Your Estimated Eligible Views</span>
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={poolEstMyViews}
                          onChange={(e) => setPoolEstMyViews(Math.max(0, Number(e.target.value)))}
                          className="ts-input mt-1.5 font-mono tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Total Estimated Eligible Views</span>
                        <input
                          type="number"
                          min={0}
                          step={10000}
                          value={poolEstTotalViews}
                          onChange={(e) => setPoolEstTotalViews(Math.max(0, Number(e.target.value)))}
                          className="ts-input mt-1.5 font-mono tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Distributable Reward Pool ($)</span>
                        <input
                          type="number"
                          min={0}
                          step={100}
                          value={poolEstBudget}
                          onChange={(e) => setPoolEstBudget(Math.max(0, Number(e.target.value)))}
                          className="ts-input mt-1.5 font-mono tabular-nums"
                        />
                      </label>
                    </div>

                    {poolInvalidViews ? (
                      <div className="rounded-[14px] border border-danger-border bg-danger-bg px-4 py-3 text-xs text-danger">
                        Your estimated views cannot be higher than the total eligible views across all clippers.
                      </div>
                    ) : (
                      <div className="rounded-[14px] border border-line bg-inset px-4 py-3.5 text-xs text-ink-3 space-y-1.5">
                        <p className="font-mono text-ink-2 tabular-nums">
                          {formatNumber(poolEstMyViews)} ÷ {formatNumber(poolEstTotalViews)} ({poolShareDisplay}%) ×{' '}
                          {formatCurrency(poolEstBudget, 'USD')} ={' '}
                          <span className="text-ink font-medium">
                            {formatCurrency(poolMyPayout?.finalReward ?? 0, 'USD')}
                          </span>
                        </p>
                        <p>
                          Your actual reward depends on the final total verified views from all eligible clippers when the campaign closes.
                        </p>
                      </div>
                    )}

                    <div className="pt-5 border-t border-line flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                      <div>
                        <p className="text-xs text-ink-3">Estimated Reward (Estimate only)</p>
                        <p className="mt-1 text-4xl font-mono font-medium ref-gradient-text tabular-nums">
                          {poolInvalidViews
                            ? '—'
                            : formatCurrency(poolMyPayout?.finalReward ?? 0, 'USD')}
                        </p>
                      </div>
                      <div className="text-xs text-ink-3 sm:text-right space-y-1">
                        <p className="font-mono tabular-nums">
                          Estimated share: {poolInvalidViews ? '—' : `${poolShareDisplay}%`}
                        </p>
                        <p className="text-ink-4">
                          Proportional pool distribution
                        </p>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="rounded-[16px] border border-line bg-inset p-5 sm:p-6 space-y-4">
                    <div>
                      <p className="text-sm font-medium text-ink">
                        This pool method can&apos;t be estimated from view counts alone.
                      </p>
                      <p className="mt-1.5 text-sm text-ink-3 leading-relaxed">
                        Not every Pool Type campaign splits rewards proportionally. Rank-based and fixed-reward pools pay preset amounts based on campaign rules, so showing a single calculated payout here would be misleading.
                      </p>
                    </div>
                    <div className="space-y-2 text-xs text-ink-2 pt-3 border-t border-line">
                      <p className="font-medium text-ink">What you need to check on the campaign brief:</p>
                      <p>1. The published reward amounts for each rank or tier.</p>
                      <p>2. Any minimum view or eligibility rules required to qualify.</p>
                      <p>3. Your final verified standing compared with other participating clippers after review.</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 9. FAQS ACCORDION */}
      {faqs.length > 0 && (
        <section className="max-w-[1280px] mx-auto px-5 sm:px-8 py-14 sm:py-18">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-4">
              <p className="text-xs font-medium text-accent-blue">FAQs</p>
              <h2 className="mt-2 text-3xl sm:text-4xl font-normal tracking-[-0.025em] text-ink">
                Common questions
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('faqs')}
                className="mt-5 px-5 py-2.5 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                View All FAQs <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="lg:col-span-8 ref-card divide-y divide-line-soft overflow-hidden">
              {faqs.slice(0, 5).map((faq) => {
                const isOpen = openFaqId === faq.id;
                return (
                  <div key={faq.id}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                      className="w-full px-6 py-5 flex items-center justify-between gap-6 text-left hover:bg-subtle transition-colors"
                    >
                      <span className="text-base font-medium text-ink">{faq.question}</span>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-accent-aqua shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-ink-4 shrink-0" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-6 pb-5 text-sm text-ink-3 leading-relaxed">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 10. CLOSING GRADIENT CTA — Matching reference rounded gradient panel */}
      <section className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-10 pb-20">
        <div className="ref-hero-surface rounded-[28px] sm:rounded-[32px] px-6 sm:px-14 py-16 sm:py-20 text-center">
          <h2 className="text-3xl sm:text-5xl font-normal tracking-[-0.03em] leading-[1.08] hero-ink text-balance max-w-2xl mx-auto">
            Ready to turn content into verified performance?
          </h2>
          <p className="mt-4 text-base hero-ink-soft max-w-xl mx-auto">
            Launch a brand campaign with fixed budget rules or join live briefs as an independent clipper.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('get-started')}
              className="px-8 py-3.5 text-sm font-medium ref-hero-cta inline-flex items-center gap-2"
            >
              <Zap className="w-4 h-4 ref-hero-cta-icon" />
              Get Started
            </button>
            <button
              type="button"
              onClick={() => onNavigate('campaigns')}
              className="px-6 py-3.5 text-sm ref-hero-outline-btn"
            >
              Discover Campaigns
            </button>
          </div>
        </div>
      </section>

      <CampaignDetailModal
        campaign={selectedCampaign}
        usdToInrRate={usdToInrRate}
        open={Boolean(selectedCampaign)}
        onClose={() => setSelectedCampaign(null)}
        onRequireLogin={(campaignId) => {
          if (onRequireClipperLogin) onRequireClipperLogin(campaignId);
          else onNavigate('register-clipper');
        }}
        onJoined={() => loadCampaigns()}
      />
    </div>
  );
}

// Post Google Sign-In Role Selection (ONLY shown for first-time non-admin users whose role is not yet saved)
export function OnboardingScreen({
  onComplete,
}: {
  onComplete: (role: 'brand' | 'clipper') => void;
}) {
  const { profile, selectRole, logout, showToast } = useAuth();
  const [submittingRole, setSubmittingRole] = useState<'brand' | 'clipper' | null>(null);
  const [error, setError] = useState('');

  async function handleChooseRole(chosenRole: 'brand' | 'clipper') {
    setError('');
    setSubmittingRole(chosenRole);
    const saved = await selectRole(chosenRole);
    setSubmittingRole(null);
    if (!saved) {
      setError('Could not save your selected role. Please try again.');
      return;
    }
    const finalRole = saved.role === 'brand' ? 'brand' : 'clipper';
    showToast('success', `Welcome to TESRACT. Your ${finalRole} workspace is ready.`);
    onComplete(finalRole);
  }

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-5 sm:p-8">
      <div className="w-full max-w-2xl rounded-[28px] border border-line-strong bg-surface-alt p-8 sm:p-11">
        <div className="flex items-center justify-between gap-4">
          <BrandMark />
          <button
            type="button"
            onClick={logout}
            disabled={submittingRole !== null}
            className="text-xs text-ink-3 hover:text-ink underline underline-offset-4 disabled:opacity-50"
          >
            Sign out
          </button>
        </div>

        <h1 className="mt-8 text-2xl sm:text-3xl font-normal tracking-[-0.025em] text-ink">
          Choose how you want to use TESRACT
        </h1>
        <p className="mt-2 text-sm text-ink-3 leading-relaxed">
          Signed in as <span className="text-ink-2 font-medium">{profile?.email}</span>. Pick your account role below to open your workspace. This choice is saved permanently to your account.
        </p>

        {error && (
          <div className="mt-5">
            <ErrorInline message={error} />
          </div>
        )}

        <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            disabled={submittingRole !== null}
            onClick={() => handleChooseRole('brand')}
            className="p-6 rounded-[20px] border border-line-strong bg-inset hover:border-accent-blue/60 text-left transition-colors group disabled:opacity-60"
          >
            <p className="text-xs font-medium text-accent-blue">Brand</p>
            <p className="mt-2 text-xl font-medium text-ink group-hover:text-accent-blue transition-colors">
              Launch Campaigns
            </p>
            <p className="mt-2 text-sm text-ink-3 leading-relaxed">
              Upload authorized content, set View Type or Pool Type budgets, and track verified short-form reach.
            </p>
            <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-ink">
              {submittingRole === 'brand' ? (
                'Opening Brand Dashboard...'
              ) : (
                <>
                  Continue as Brand <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </span>
          </button>

          <button
            type="button"
            disabled={submittingRole !== null}
            onClick={() => handleChooseRole('clipper')}
            className="p-6 rounded-[20px] border border-line-strong bg-inset hover:border-accent-aqua/60 text-left transition-colors group disabled:opacity-60"
          >
            <p className="text-xs font-medium ts-clippers-label">Clipper</p>
            <p className="mt-2 text-xl font-medium text-ink group-hover:text-accent-aqua transition-colors">
              Create &amp; Earn
            </p>
            <p className="mt-2 text-sm text-ink-3 leading-relaxed">
              Join live campaigns, publish edited clips on social media, and earn from verified views.
            </p>
            <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-ink">
              {submittingRole === 'clipper' ? (
                'Opening Clipper Dashboard...'
              ) : (
                <>
                  Continue as Clipper <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
