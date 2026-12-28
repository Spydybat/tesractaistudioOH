import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Monitor,
  RefreshCw,
  Search,
  Smartphone,
  Star,
} from 'lucide-react';
import {
  POOL_METHOD_LABELS,
  formatCurrency,
  formatDateTime,
  formatViewRateUnit,
  resolveProductionBaseUrl,
  resolvePublicCampaignPath,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { ConfirmActionModal } from './AdminSubViews.tsx';
import {
  EmptyState,
  ErrorInline,
  PageHeader,
  StatusLabel,
  TableSkeleton,
} from './UiPrimitives.tsx';

interface VisibilityInfo {
  isPublic: boolean;
  visibilityLabel: 'Visible to public' | 'Hidden from public';
  isApproved: boolean;
  canPublishPublicly: boolean;
  canUnpublishPublicly: boolean;
  canFeature: boolean;
  blockedReason: string | null;
}

interface PublicWebsiteCampaign {
  id: number;
  slug: string;
  title: string;
  brandId: number;
  brandDisplayName: string;
  category: string;
  campaignType: 'view_pay' | 'pool' | string;
  currency: string;
  cpmRate: string;
  viewRateUnit: number;
  totalBudget: string;
  spentAmount: string;
  status: string;
  featured: boolean;
  paymentTypeNeedsReview: boolean;
  poolAllocationMethod: string;
  poolDistributionStatus: string;
  startDate: string;
  endDate: string;
  submissionCount: number;
  clipperCount: number;
  updatedAt: string;
  visibility: VisibilityInfo;
}

interface PublicWebsitePageItem {
  key: string;
  label: string;
  path: string;
  contentSource: 'database' | 'hybrid' | 'static';
  description: string;
  editableVia: 'public-campaigns' | 'faqs' | null;
  editableLabel: string | null;
  liveRecordCount: number | null;
  liveRecordLabel: string | null;
}

interface PublicWebsitePayload {
  publicBaseUrl: string;
  stats: {
    publishedCampaigns: number;
    featuredCampaigns: number;
    approvedHiddenCampaigns: number;
    unapprovedCampaigns: number;
    archivedCampaigns: number;
    publishedFaqs: number;
    draftFaqs: number;
    totalPublicRoutes: number;
  };
  campaigns: PublicWebsiteCampaign[];
  pages: PublicWebsitePageItem[];
  faqsSummary: {
    total: number;
    published: number;
    unpublished: number;
  };
  settings: {
    usdToInrRate: number;
    verificationWindowDays: number;
    supportEmail: string;
    platformAnnouncement: string;
    updatedAt: string;
  } | null;
}

type SubTab = 'overview' | 'campaigns' | 'content';

const SOURCE_BADGE_MAP: Record<
  PublicWebsitePageItem['contentSource'],
  { label: string; className: string }
> = {
  database: {
    label: 'Database-driven',
    className: 'text-accent-aqua border-accent-aqua/30 ts-callout-aqua',
  },
  hybrid: {
    label: 'Hybrid (DB + Static)',
    className: 'text-accent-blue border-accent-blue/30 bg-inset',
  },
  static: {
    label: 'Static / Code-managed',
    className: 'text-ink-3 border-line bg-inset',
  },
};

export function AdminPublicWebsiteView({
  onOpenCampaign,
  onOpenBrand,
  onNavigateAdminTab,
  showToast,
}: {
  onOpenCampaign: (campaignId: number) => void;
  onOpenBrand: (brandId: number) => void;
  onNavigateAdminTab: (tab: 'faqs' | 'campaign-approvals' | 'platform-settings') => void;
  showToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [data, setData] = useState<PublicWebsitePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Live preview controls
  const [previewTarget, setPreviewTarget] = useState<'home' | 'campaigns'>('home');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewKey, setPreviewKey] = useState(0);

  // Public campaigns filtering
  const [search, setSearch] = useState('');
  const [visFilter, setVisFilter] = useState<
    'all' | 'published' | 'approved_hidden' | 'featured' | 'unapproved'
  >('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'view_pay' | 'pool'>('all');

  // Visibility action confirmation
  const [pendingAction, setPendingAction] = useState<{
    campaign: PublicWebsiteCampaign;
    action: 'publish' | 'unpublish' | 'feature' | 'unfeature';
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/public-website');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Failed to load Public Website data.');
      }
      setData(json as PublicWebsitePayload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load Public Website data.';
      setError(msg);
      showToast('error', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const originFallback = typeof window !== 'undefined' ? window.location.origin : '';
  const liveBaseUrl = useMemo(
    () => resolveProductionBaseUrl(data?.publicBaseUrl, originFallback),
    [data?.publicBaseUrl, originFallback],
  );

  const buildPublicUrl = (path: string) => {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return liveBaseUrl ? `${liveBaseUrl}${cleanPath}` : cleanPath;
  };

  const filteredCampaigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.campaigns ?? []).filter((c) => {
      const okType = typeFilter === 'all' || c.campaignType === typeFilter;
      const okVis =
        visFilter === 'all' ||
        (visFilter === 'published' && c.status === 'published') ||
        (visFilter === 'featured' && c.status === 'published' && c.featured) ||
        (visFilter === 'approved_hidden' && c.visibility.isApproved && c.status !== 'published') ||
        (visFilter === 'unapproved' && !c.visibility.isApproved);
      const okQ =
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.brandDisplayName.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q);
      return okType && okVis && okQ;
    });
  }, [data?.campaigns, search, visFilter, typeFilter]);

  async function executeVisibilityAction() {
    if (!pendingAction || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await authFetch(
        `/api/admin/public-website/campaigns/${pendingAction.campaign.id}/visibility`,
        {
          method: 'PATCH',
          body: JSON.stringify({ action: pendingAction.action }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', json.error || 'Could not update public campaign visibility.');
        return;
      }
      const successLabels: Record<typeof pendingAction.action, string> = {
        publish: `"${pendingAction.campaign.title}" is now published publicly.`,
        unpublish: `"${pendingAction.campaign.title}" is now hidden from the public website.`,
        feature: `"${pendingAction.campaign.title}" is now featured publicly.`,
        unfeature: `"${pendingAction.campaign.title}" removed from featured campaigns.`,
      };
      showToast('success', successLabels[pendingAction.action]);
      setPendingAction(null);
      setPreviewKey((k) => k + 1);
      await load();
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow="Public Website"
        title="Public Website Management"
        description="Inspect the live public TESRACT site, manage which approved campaigns are publicly visible or featured, and audit which content is database-driven versus code-managed."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={buildPublicUrl('/')}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 text-xs ref-btn-primary inline-flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5" /> Open Public Website
              <ExternalLink className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={() => {
                setPreviewKey((k) => k + 1);
                load();
              }}
              className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        }
      />

      {error && <ErrorInline message={error} />}

      <div className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-surface-alt p-1">
        {(
          [
            { key: 'overview', label: 'Overview & Previews' },
            {
              key: 'campaigns',
              label: `Public Campaigns${data ? ` (${data.campaigns.length})` : ''}`,
            },
            {
              key: 'content',
              label: `Public Content${data ? ` (${data.pages.length})` : ''}`,
            },
          ] as Array<{ key: SubTab; label: string }>
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSubTab(t.key)}
            className={`px-4 py-1.5 text-xs font-medium rounded-full transition-colors ${
              subTab === t.key ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading || !data ? (
        <TableSkeleton rows={6} />
      ) : (
        <>
          {/* ==================== OVERVIEW & LIVE PREVIEWS ==================== */}
          {subTab === 'overview' && (
            <div className="space-y-6 min-w-0">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
                {[
                  {
                    label: 'Published Publicly',
                    value: data.stats.publishedCampaigns,
                    hint: 'Visible without login',
                    accent: true,
                    onClick: () => {
                      setVisFilter('published');
                      setSubTab('campaigns');
                    },
                  },
                  {
                    label: 'Featured Campaigns',
                    value: data.stats.featuredCampaigns,
                    hint: 'Prioritized on / and /campaigns',
                    onClick: () => {
                      setVisFilter('featured');
                      setSubTab('campaigns');
                    },
                  },
                  {
                    label: 'Approved (Hidden)',
                    value: data.stats.approvedHiddenCampaigns,
                    hint: 'Ready to publish publicly',
                    onClick: () => {
                      setVisFilter('approved_hidden');
                      setSubTab('campaigns');
                    },
                  },
                  {
                    label: 'Published FAQs',
                    value: data.stats.publishedFaqs,
                    hint: `${data.stats.draftFaqs} hidden · DB-backed`,
                    onClick: () => onNavigateAdminTab('faqs'),
                  },
                ].map((kpi) => (
                  <button
                    key={kpi.label}
                    type="button"
                    onClick={kpi.onClick}
                    className={`ref-card p-4 text-left transition-colors hover:border-accent-aqua/40 min-w-0 ${
                      kpi.accent ? 'ts-metric-accent' : ''
                    }`}
                  >
                    <p className="text-[11px] text-ink-4 break-words">{kpi.label}</p>
                    <p
                      className={`mt-1.5 text-2xl font-mono font-medium tabular-nums ${
                        kpi.accent ? 'text-accent-aqua' : 'text-ink'
                      }`}
                    >
                      {kpi.value}
                    </p>
                    <p className="mt-1 text-[11px] text-ink-3 break-words">{kpi.hint}</p>
                  </button>
                ))}
              </div>

              {/* Embedded Live Preview of Real Public Routes */}
              <section className="ref-card overflow-hidden min-w-0">
                <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-medium text-ink">Live Public Site Preview</h3>
                    <p className="text-[11px] text-ink-4 font-mono break-all mt-0.5">
                      {buildPublicUrl(previewTarget === 'home' ? '/' : '/campaigns')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-full border border-line bg-surface-alt p-0.5">
                      <button
                        type="button"
                        onClick={() => setPreviewTarget('home')}
                        className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${
                          previewTarget === 'home' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                        }`}
                      >
                        Homepage
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTarget('campaigns')}
                        className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${
                          previewTarget === 'campaigns' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                        }`}
                      >
                        Campaigns
                      </button>
                    </div>
                    <div className="inline-flex rounded-full border border-line bg-surface-alt p-0.5">
                      <button
                        type="button"
                        onClick={() => setPreviewViewport('desktop')}
                        aria-label="Desktop preview"
                        className={`p-1.5 rounded-full transition-colors ${
                          previewViewport === 'desktop' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewViewport('mobile')}
                        aria-label="Mobile preview"
                        className={`p-1.5 rounded-full transition-colors ${
                          previewViewport === 'mobile' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <a
                      href={buildPublicUrl(previewTarget === 'home' ? '/' : '/campaigns')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 text-xs ref-btn-outline inline-flex items-center gap-1"
                    >
                      Open Page <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
                <div className="p-4 bg-inset flex justify-center">
                  <div
                    className={`w-full overflow-hidden rounded-[14px] border border-line bg-canvas transition-all ${
                      previewViewport === 'mobile' ? 'max-w-[390px]' : 'max-w-full'
                    }`}
                  >
                    <iframe
                      key={`${previewTarget}-${previewKey}`}
                      src={previewTarget === 'home' ? '/' : '/campaigns'}
                      title={
                        previewTarget === 'home'
                          ? 'TESRACT Public Homepage Preview'
                          : 'TESRACT Public Campaigns Preview'
                      }
                      className="w-full h-[460px] bg-canvas"
                    />
                  </div>
                </div>
              </section>

              {/* Website Content Status Summary */}
              <section className="ref-card overflow-hidden min-w-0">
                <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium text-ink">Website Content Status</h3>
                    <p className="text-[11px] text-ink-4 mt-0.5">
                      {data.stats.totalPublicRoutes} public routes audited · {data.stats.unapprovedCampaigns} unapproved campaign(s) hidden · {data.stats.archivedCampaigns} archived
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubTab('content')}
                    className="text-xs text-accent-aqua hover:text-ink transition-colors font-medium"
                  >
                    Inspect All Pages
                  </button>
                </div>
                <div className="divide-y divide-line-soft">
                  {data.pages.map((p) => {
                    const badge = SOURCE_BADGE_MAP[p.contentSource];
                    return (
                      <div
                        key={p.key}
                        className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-ink">{p.label}</span>
                            <span className="font-mono text-[11px] text-ink-4">{p.path}</span>
                          </div>
                          {p.liveRecordCount !== null && (
                            <p className="text-[11px] text-ink-3 mt-0.5">
                              {p.liveRecordCount} {p.liveRecordLabel}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <a
                            href={buildPublicUrl(p.path)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-accent-blue hover:text-ink inline-flex items-center gap-1 font-medium"
                          >
                            Open <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* ==================== PUBLIC CAMPAIGN MANAGEMENT ==================== */}
          {subTab === 'campaigns' && (
            <div className="space-y-5 min-w-0">
              <div className="p-3.5 rounded-[14px] border border-line bg-inset text-xs text-ink-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Only <strong className="text-ink">Admin-approved</strong> campaigns can be published publicly. Unpublishing pauses public visibility without deleting submissions or financial records.
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateAdminTab('campaign-approvals')}
                  className="text-accent-aqua hover:text-ink font-medium shrink-0"
                >
                  Open Campaign Approvals
                </button>
              </div>

              <div className="space-y-3">
                <div className="flex flex-col md:flex-row md:items-center gap-3">
                  <div className="relative flex-1 max-w-md min-w-0">
                    <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search campaign, brand, or category..."
                      className="ts-input pl-10"
                    />
                  </div>
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                    className="ts-input md:w-40 text-xs"
                    aria-label="Filter by payment type"
                  >
                    <option value="all">All Types</option>
                    <option value="view_pay">View Type</option>
                    <option value="pool">Pool Type</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'published', label: 'Visible to Public' },
                    { key: 'featured', label: 'Featured' },
                    { key: 'approved_hidden', label: 'Approved (Hidden)' },
                    { key: 'unapproved', label: 'Not Approved / Archived' },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setVisFilter(f.key as typeof visFilter)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors ${
                        visFilter === f.key
                          ? 'ts-toggle-active border-transparent'
                          : 'border-line text-ink-3 hover:text-ink'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredCampaigns.length === 0 ? (
                <EmptyState
                  title="No campaigns match this filter"
                  description="Try clearing search or switching the visibility filter."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
                  {filteredCampaigns.map((c) => {
                    const isPool = c.campaignType === 'pool';
                    const publicPath = resolvePublicCampaignPath(c.slug);
                    return (
                      <article key={c.id} className="ref-card p-4 flex flex-col gap-3 min-w-0">
                        <div className="min-w-0 space-y-1">
                          <h3 className="text-sm font-medium text-ink leading-snug break-words line-clamp-2">
                            {c.title}
                          </h3>
                          <p className="text-[11px] text-ink-4 break-words">
                            <button
                              type="button"
                              onClick={() => onOpenBrand(c.brandId)}
                              className="hover:text-accent-aqua transition-colors"
                            >
                              {c.brandDisplayName}
                            </button>
                            {' · '}
                            {c.category}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusLabel status={c.status} />
                            {c.featured && c.status === 'published' && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-aqua">
                                <Star className="w-3 h-3" /> Featured
                              </span>
                            )}
                          </div>
                          <span className="font-medium text-ink-2">
                            {isPool ? 'Pool Type' : 'View Type'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 p-3 rounded-[12px] border border-line bg-inset text-xs min-w-0">
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">Public Visibility</p>
                            <p
                              className={`mt-0.5 inline-flex items-center gap-1 font-medium ${
                                c.visibility.isPublic ? 'text-accent-aqua' : 'text-ink-3'
                              }`}
                            >
                              {c.visibility.isPublic ? (
                                <>
                                  <Eye className="w-3 h-3 shrink-0" /> Visible
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3 h-3 shrink-0" /> Hidden
                                </>
                              )}
                            </p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">
                              {isPool ? 'Pool Budget' : 'Rate'}
                            </p>
                            <p className="mt-0.5 font-mono tabular-nums text-ink-2 break-words">
                              {isPool
                                ? `${formatCurrency(c.totalBudget, c.currency)} (${POOL_METHOD_LABELS[(c.poolAllocationMethod ?? 'unconfigured') as 'proportional' | 'rank_based' | 'unconfigured'] ?? 'Unconfigured'})`
                                : `${formatCurrency(c.cpmRate, c.currency)} / ${formatViewRateUnit(c.viewRateUnit)}`}
                            </p>
                          </div>
                        </div>

                        {c.visibility.blockedReason && (
                          <p className="text-[11px] text-ink-3 break-words">
                            {c.visibility.blockedReason}
                          </p>
                        )}

                        <div className="mt-auto pt-2.5 border-t border-line-soft flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-medium">
                          {c.visibility.isPublic ? (
                            <a
                              href={buildPublicUrl(publicPath)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-accent-blue hover:text-ink inline-flex items-center gap-1 transition-colors"
                            >
                              View public campaign <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-ink-4 cursor-not-allowed">Hidden publicly</span>
                          )}

                          {c.visibility.canPublishPublicly && (
                            <button
                              type="button"
                              onClick={() => setPendingAction({ campaign: c, action: 'publish' })}
                              className="text-accent-aqua hover:text-ink transition-colors"
                            >
                              Publish
                            </button>
                          )}

                          {c.visibility.canUnpublishPublicly && (
                            <button
                              type="button"
                              onClick={() => setPendingAction({ campaign: c, action: 'unpublish' })}
                              className="text-danger hover:opacity-80 transition-colors"
                            >
                              Unpublish
                            </button>
                          )}

                          {c.visibility.canFeature && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingAction({
                                  campaign: c,
                                  action: c.featured ? 'unfeature' : 'feature',
                                })
                              }
                              className="text-ink-2 hover:text-accent-aqua transition-colors"
                            >
                              {c.featured ? 'Unfeature' : 'Feature'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onOpenCampaign(c.id)}
                            className="text-ink-3 hover:text-ink transition-colors ml-auto"
                          >
                            Manage
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ==================== PUBLIC WEBSITE CONTENT AUDIT ==================== */}
          {subTab === 'content' && (
            <div className="space-y-5 min-w-0">
              <div className="p-3.5 rounded-[14px] border border-line bg-inset text-xs text-ink-2 leading-relaxed">
                TESRACT serves <strong className="text-ink">published campaigns</strong> and <strong className="text-ink">FAQs</strong> directly from Cloud SQL PostgreSQL. Marketing copy on static pages is managed in code to preserve the approved design, branding, and SEO structure.
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
                {data.pages.map((p) => {
                  const badge = SOURCE_BADGE_MAP[p.contentSource];
                  return (
                    <article key={p.key} className="ref-card p-5 flex flex-col gap-3 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-medium text-ink">{p.label}</h3>
                          <p className="text-[11px] font-mono text-ink-4 mt-0.5">{p.path}</p>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium shrink-0 ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>

                      <p className="text-xs text-ink-3 leading-relaxed break-words">
                        {p.description}
                      </p>

                      {p.liveRecordCount !== null && (
                        <p className="text-[11px] text-ink-2 inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-accent-aqua shrink-0" />
                          <span>
                            {p.liveRecordCount} {p.liveRecordLabel}
                          </span>
                        </p>
                      )}

                      <div className="mt-auto pt-3 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
                        <a
                          href={buildPublicUrl(p.path)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent-blue hover:text-ink inline-flex items-center gap-1 transition-colors"
                        >
                          Open Live Page <ExternalLink className="w-3 h-3" />
                        </a>
                        {p.editableVia === 'public-campaigns' && (
                          <button
                            type="button"
                            onClick={() => setSubTab('campaigns')}
                            className="text-accent-aqua hover:text-ink transition-colors"
                          >
                            {p.editableLabel}
                          </button>
                        )}
                        {p.editableVia === 'faqs' && (
                          <button
                            type="button"
                            onClick={() => onNavigateAdminTab('faqs')}
                            className="text-accent-aqua hover:text-ink transition-colors"
                          >
                            {p.editableLabel}
                          </button>
                        )}
                        {!p.editableVia && (
                          <span className="text-[11px] font-normal text-ink-4">
                            Code-managed (no CMS edit)
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {data.settings && (
                <section className="ref-card p-5 space-y-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium text-ink">
                        Public Marketplace Configuration (Database-backed)
                      </h3>
                      <p className="text-[11px] text-ink-4 mt-0.5">
                        Last updated {formatDateTime(data.settings.updatedAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateAdminTab('platform-settings')}
                      className="px-3.5 py-1.5 text-xs ref-btn-outline"
                    >
                      Edit in Platform Settings
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-[10px] text-ink-4">USD/INR Display Rate</p>
                      <p className="mt-0.5 font-mono text-ink tabular-nums">
                        1 USD = {data.settings.usdToInrRate} INR
                      </p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-[10px] text-ink-4">Verification Window</p>
                      <p className="mt-0.5 font-mono text-ink tabular-nums">
                        {data.settings.verificationWindowDays} days
                      </p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-[10px] text-ink-4">Support Email</p>
                      <p className="mt-0.5 font-mono text-ink break-all">
                        {data.settings.supportEmail}
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-ink-4 break-words">
                    Stored announcement text:{' '}
                    <span className="text-ink-2">
                      {data.settings.platformAnnouncement || 'None'}
                    </span>{' '}
                    (stored in platform settings; public pages do not currently render a banner).
                  </p>
                </section>
              )}
            </div>
          )}
        </>
      )}

      <ConfirmActionModal
        open={Boolean(pendingAction)}
        busy={actionBusy}
        title={
          pendingAction?.action === 'publish'
            ? 'Publish Campaign Publicly'
            : pendingAction?.action === 'unpublish'
              ? 'Unpublish Campaign'
              : pendingAction?.action === 'feature'
                ? 'Feature Campaign'
                : 'Remove Featured Status'
        }
        subtitle={pendingAction?.campaign.title}
        description={
          pendingAction?.action === 'publish'
            ? 'This makes the approved campaign immediately visible on the public TESRACT website without login.'
            : pendingAction?.action === 'unpublish'
              ? 'This hides the campaign from public listings and removes its featured status. Historical submissions, applications, and financial records remain completely intact.'
              : pendingAction?.action === 'feature'
                ? 'Featured campaigns are prioritized at the top of the public Homepage and Campaigns directory.'
                : 'This campaign will remain published publicly, but will no longer be prioritized as featured.'
        }
        confirmLabel={
          pendingAction?.action === 'publish'
            ? 'Publish Publicly'
            : pendingAction?.action === 'unpublish'
              ? 'Unpublish Campaign'
              : pendingAction?.action === 'feature'
                ? 'Feature Campaign'
                : 'Unfeature Campaign'
        }
        danger={pendingAction?.action === 'unpublish'}
        onConfirm={executeVisibilityAction}
        onCancel={() => {
          if (!actionBusy) setPendingAction(null);
        }}
      />
    </div>
  );
}
