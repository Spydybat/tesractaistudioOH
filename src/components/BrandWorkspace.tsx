import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, ExternalLink, Plus, Trash2, Upload } from 'lucide-react';
import {
  CAMPAIGN_CATEGORIES,
  exportToCsv,
  formatCompactNumber,
  formatCurrency,
  formatDate,
  formatNumber,
  formatViewRateUnit,
  POOL_METHOD_LABELS,
  type CampaignItem,
  type CampaignType,
  type PoolAllocationMethod,
  type PoolRewardTier,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { useSystemTheme } from '../lib/theme.ts';
import { useAuth } from './AuthContext.tsx';
import { BrandCampaignDetailModal } from './BrandCampaignDetailModal.tsx';
import { FootageVaultModal } from './FootageVaultModal.tsx';
import { NotificationsView, SettingsView, SupportView } from './SharedWorkspaceViews.tsx';
import {
  CampaignCover,
  EmptyState,
  ErrorInline,
  MetricLedger,
  PageHeader,
  ProgressRail,
  StatusLabel,
  TableSkeleton,
} from './UiPrimitives.tsx';

export type BrandTab =
  | 'overview'
  | 'create'
  | 'campaigns'
  | 'submissions'
  | 'analytics'
  | 'budgets'
  | 'reports'
  | 'notifications'
  | 'settings'
  | 'support';

interface BrandStats {
  totalCampaigns: number;
  liveCampaigns: number;
  pendingApproval: number;
  totalSubmissions: number;
  verifiedViews: number;
  trackedViews: number;
  totalBudgetInr: number;
  spentInr: number;
  totalBudgetUsd: number;
  spentUsd: number;
}

export function BrandWorkspace({
  tab,
  setTab,
}: {
  tab: BrandTab;
  setTab: (t: BrandTab) => void;
}) {
  const { profile, showToast } = useAuth();
  const systemTheme = useSystemTheme();
  const isLight = systemTheme === 'light';
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<BrandStats | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);

  // Create campaign form
  const [title, setTitle] = useState('');
  const [brandDisplayName, setBrandDisplayName] = useState(profile?.companyName || profile?.displayName || '');
  const [category, setCategory] = useState('Podcast');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState('');
  const [prohibitedRules, setProhibitedRules] = useState('');
  const [allowedPlatforms, setAllowedPlatforms] = useState<string[]>(['instagram', 'youtube']);
  const [currency, setCurrency] = useState<'INR' | 'USD'>(profile?.preferredCurrency ?? 'INR');
  const [campaignType, setCampaignType] = useState<CampaignType>('view_pay');
  // View Type fields
  const [viewRateUnit, setViewRateUnit] = useState('10000');
  const [cpmRate, setCpmRate] = useState('100');
  const [totalBudget, setTotalBudget] = useState('100000');
  const [minViewsThreshold, setMinViewsThreshold] = useState('1500');
  const [maxPayoutPerClip, setMaxPayoutPerClip] = useState('15000');
  // Pool Type fields
  const [poolAllocationMethod, setPoolAllocationMethod] = useState<'proportional' | 'rank_based'>('proportional');
  const [poolIndividualCap, setPoolIndividualCap] = useState('');
  const [poolMinViewsPerClipper, setPoolMinViewsPerClipper] = useState('1000');
  const [poolRewardTiers, setPoolRewardTiers] = useState<PoolRewardTier[]>([
    { rank: 1, label: '1st Place', amount: 50000 },
    { rank: 2, label: '2nd Place', amount: 30000 },
    { rank: 3, label: '3rd Place', amount: 20000 },
  ]);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('2027-02-28');
  const [coverImageKey, setCoverImageKey] = useState<string>('');
  const [bannerFileName, setBannerFileName] = useState('');
  const [bannerUploading, setBannerUploading] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [createFormOpen, setCreateFormOpen] = useState(false);

  function resetCreateForm() {
    setTitle('');
    setBrandDisplayName(profile?.companyName || profile?.displayName || '');
    setCategory('Podcast');
    setSummary('');
    setDescription('');
    setRules('');
    setProhibitedRules('');
    setAllowedPlatforms(['instagram', 'youtube']);
    setCurrency(profile?.preferredCurrency ?? 'INR');
    setCampaignType('view_pay');
    setViewRateUnit('10000');
    setCpmRate('100');
    setTotalBudget('100000');
    setMinViewsThreshold('1500');
    setMaxPayoutPerClip('15000');
    setPoolAllocationMethod('proportional');
    setPoolIndividualCap('');
    setPoolMinViewsPerClipper('1000');
    setPoolRewardTiers([
      { rank: 1, label: '1st Place', amount: 50000 },
      { rank: 2, label: '2nd Place', amount: 30000 },
      { rank: 3, label: '3rd Place', amount: 20000 },
    ]);
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate('2027-02-28');
    setCoverImageKey('');
    setBannerFileName('');
    setBannerUploading(false);
    setFormError('');
  }

  async function handleBannerUpload(file: File | null) {
    if (!file) return;
    setFormError('');
    const validTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setFormError('Please upload a PNG, JPG, or WebP banner image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFormError('Banner image must be 10MB or smaller.');
      return;
    }
    setBannerUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await authFetch('/api/brand/banners/upload', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setFormError(data.error || 'Banner image upload failed.');
        return;
      }
      setCoverImageKey(data.url);
      setBannerFileName(file.name);
      showToast('success', 'Campaign banner uploaded.');
    } catch {
      setFormError('Banner image upload failed. Please try again.');
    } finally {
      setBannerUploading(false);
    }
  }

  function openCreateForm() {
    resetCreateForm();
    setCreateFormOpen(true);
  }

  // Always close the creation form when navigating away from the Create Campaign tab
  useEffect(() => {
    if (tab !== 'create') {
      setCreateFormOpen(false);
      setFormError('');
    }
  }, [tab]);

  // Footage Manager & Campaign Details Modals
  const [assetCampaign, setAssetCampaign] = useState<CampaignItem | null>(null);
  const [detailCampaign, setDetailCampaign] = useState<CampaignItem | null>(null);

  const loadData = async (): Promise<CampaignItem[]> => {
    setLoading(true);
    let loadedCampaigns: CampaignItem[] = [];
    try {
      const [oRes, cRes, sRes] = await Promise.all([
        authFetch('/api/brand/overview'),
        authFetch('/api/brand/campaigns'),
        authFetch('/api/brand/submissions'),
      ]);
      if (oRes.ok) {
        const od = await oRes.json();
        setStats(od.stats);
      }
      if (cRes.ok) {
        const cd = await cRes.json();
        const list = (cd.campaigns ?? []) as CampaignItem[];
        loadedCampaigns = list;
        setCampaigns(list);
        setAssetCampaign((prev) => {
          if (!prev) return null;
          return list.find((x) => x.id === prev.id) ?? prev;
        });
        setDetailCampaign((prev) => {
          if (!prev) return null;
          return list.find((x) => x.id === prev.id) ?? null;
        });
      }
      if (sRes.ok) {
        setSubmissions((await sRes.json()).submissions ?? []);
      }
    } catch {
      showToast('error', 'Failed to load brand workspace data.');
    } finally {
      setLoading(false);
    }
    return loadedCampaigns;
  };

  useEffect(() => {
    if (tab !== 'notifications' && tab !== 'settings' && tab !== 'support') {
      loadData();
    }
  }, [tab]);

  function togglePlatform(p: string) {
    setAllowedPlatforms((prev) =>
      prev.includes(p) ? prev.filter((item) => item !== p) : [...prev, p],
    );
  }

  async function handleCreateCampaign(submitForApproval: boolean) {
    setFormError('');
    if (bannerUploading) {
      setFormError('Please wait for the banner image upload to finish.');
      return;
    }
    if (submitForApproval && !coverImageKey) {
      setFormError('Please upload a campaign banner image before submitting for approval.');
      return;
    }
    if (allowedPlatforms.length === 0) {
      setFormError('Select at least one eligible social platform.');
      return;
    }
    setSaving(true);
    try {
      const safeCoverKey = coverImageKey || 'podcast';
      const payload =
        campaignType === 'view_pay'
          ? {
              title,
              brandDisplayName,
              category,
              summary,
              description,
              rules,
              prohibitedRules,
              allowedPlatforms,
              campaignType: 'view_pay',
              currency,
              viewRateUnit: Number(viewRateUnit || 1000),
              cpmRate: Number(cpmRate),
              totalBudget: Number(totalBudget),
              minViewsThreshold: Number(minViewsThreshold || 0),
              maxPayoutPerClip: maxPayoutPerClip.trim() ? Number(maxPayoutPerClip) : null,
              verificationWindowDays: 7,
              startDate,
              endDate,
              coverImageKey: safeCoverKey,
              submitForApproval,
            }
          : {
              title,
              brandDisplayName,
              category,
              summary,
              description,
              rules,
              prohibitedRules,
              allowedPlatforms,
              campaignType: 'pool',
              currency,
              totalBudget: Number(totalBudget),
              poolAllocationMethod,
              poolRewardTiers:
                poolAllocationMethod === 'rank_based'
                  ? poolRewardTiers.map((t, i) => ({
                      rank: Number(t.rank || i + 1),
                      label: t.label.trim() || `Rank #${i + 1}`,
                      amount: Number(t.amount || 0),
                    }))
                  : [],
              poolIndividualCap: poolIndividualCap.trim() ? Number(poolIndividualCap) : null,
              poolMinViewsPerClipper: Number(poolMinViewsPerClipper || 0),
              verificationWindowDays: 7,
              startDate,
              endDate,
              coverImageKey: safeCoverKey,
              submitForApproval,
            };

      const res = await authFetch('/api/brand/campaigns', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Could not create campaign.');
        return;
      }
      resetCreateForm();
      setCreateFormOpen(false);
      showToast(
        'success',
        submitForApproval ? 'Campaign submitted for Admin approval.' : 'Campaign draft saved.',
      );
      setTab('campaigns');
      await loadData();
      setAssetCampaign(data.campaign);
    } catch {
      setFormError('Failed to save campaign.');
    } finally {
      setSaving(false);
    }
  }

  async function submitDraftForApproval(campaignId: number) {
    const res = await authFetch(`/api/brand/campaigns/${campaignId}/submit`, { method: 'POST' });
    if (!res.ok) {
      showToast('error', 'Failed to submit campaign.');
      return;
    }
    showToast('success', 'Submitted for Admin approval.');
    await loadData();
  }

  async function requestCampaignDelete(campaignId: number, reason: string): Promise<boolean> {
    const res = await authFetch(`/api/brand/campaigns/${campaignId}/request-delete`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast('error', data.error || 'Could not request campaign deletion.');
      return false;
    }
    showToast('success', 'Deletion request sent to Admin for approval.');
    await loadData();
    return true;
  }

  async function cancelCampaignDelete(campaignId: number): Promise<boolean> {
    const res = await authFetch(`/api/brand/campaigns/${campaignId}/cancel-delete`, {
      method: 'POST',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast('error', data.error || 'Could not cancel deletion request.');
      return false;
    }
    showToast('success', 'Deletion request cancelled.');
    await loadData();
    return true;
  }

  function exportBrandCsv() {
    exportToCsv(
      'tesract-brand-report.csv',
      ['Campaign', 'Status', 'Currency', 'CPM', 'Total Budget', 'Spent', 'Submissions', 'Clippers'],
      campaigns.map((c) => [
        c.title,
        c.status,
        c.currency,
        c.cpmRate,
        c.totalBudget,
        c.spentAmount,
        c.submissionCount ?? 0,
        c.clipperCount ?? 0,
      ]),
    );
  }

  if (tab === 'notifications') return <NotificationsView />;
  if (tab === 'settings') return <SettingsView />;
  if (tab === 'support') return <SupportView />;

  const safeUnit = Math.max(1, Number(viewRateUnit || 1000));
  const estViews = Math.floor((Number(totalBudget || 0) / Math.max(0.01, Number(cpmRate || 1))) * safeUnit);
  const maxClipCount =
    maxPayoutPerClip.trim() && Number(maxPayoutPerClip) > 0
      ? Math.max(1, Math.floor(Number(totalBudget || 0) / Number(maxPayoutPerClip)))
      : null;
  const tierTotal = poolRewardTiers.reduce((acc, t) => acc + Math.max(0, Number(t.amount || 0)), 0);
  const tierExceedsPool = poolAllocationMethod === 'rank_based' && tierTotal > Number(totalBudget || 0);

  const chartData = campaigns.slice(0, 8).map((c) => ({
    name: c.title.length > 16 ? `${c.title.slice(0, 15)}…` : c.title,
    budget: Number(c.totalBudget),
    spent: Number(c.spentAmount),
  }));

  const remainingInr = stats ? Math.max(0, stats.totalBudgetInr - stats.spentInr) : 0;
  const remainingUsd = stats ? Math.max(0, stats.totalBudgetUsd - stats.spentUsd) : 0;

  return (
    <div className="space-y-7">
      {/* OVERVIEW & ANALYTICS */}
      {(tab === 'overview' || tab === 'analytics') && (
        <>
          <PageHeader
            eyebrow={tab === 'analytics' ? 'Performance' : 'Brand Workspace'}
            title={tab === 'analytics' ? 'Campaign Analytics' : 'Overview'}
            description="Turn content into measurable distribution. Monitor verified views, budget pools, and clip submissions."
          />

          {loading || !stats ? (
            <TableSkeleton rows={5} />
          ) : (
            <>
              <MetricLedger
                items={[
                  {
                    label: 'Verified Views',
                    value: formatCompactNumber(stats.verifiedViews),
                    hint: `${formatCompactNumber(stats.trackedViews)} tracked total`,
                    accent: true,
                  },
                  {
                    label: 'Active Campaigns',
                    value: String(stats.liveCampaigns),
                    hint: `${stats.pendingApproval} pending review`,
                  },
                  {
                    label: 'INR Budget Spent',
                    value: formatCurrency(stats.spentInr, 'INR'),
                    hint: `of ${formatCurrency(stats.totalBudgetInr, 'INR')}`,
                  },
                  {
                    label: 'USD Budget Spent',
                    value: formatCurrency(stats.spentUsd, 'USD'),
                    hint: `of ${formatCurrency(stats.totalBudgetUsd, 'USD')}`,
                  },
                ]}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-8 ref-card p-6">
                  <div className="flex items-center justify-between gap-4 pb-4 border-b border-line">
                    <div>
                      <h3 className="text-sm font-medium text-ink">Budget Allocation vs Spend</h3>
                      <p className="text-xs text-ink-4 mt-0.5">Committed pools compared against verified payout burn</p>
                    </div>
                    <div className="flex items-center gap-4 text-[11px] text-ink-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: isLight ? '#2563EB' : '#3B7EFF' }} /> Budget
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: isLight ? '#0EA5E9' : '#22D3EE' }} /> Spent
                      </span>
                    </div>
                  </div>
                  {chartData.length === 0 ? (
                    <div className="py-16 text-center text-xs text-ink-4">
                      Create a campaign to visualize spend pacing.
                    </div>
                  ) : (
                    <div className="h-64 w-full mt-5">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            vertical={false}
                            stroke={isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.06)'}
                          />
                          <XAxis
                            dataKey="name"
                            axisLine={{ stroke: isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.08)' }}
                            tickLine={false}
                            tick={{ fill: isLight ? '#475569' : '#94A3B8', fontSize: 11 }}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: isLight ? '#64748B' : '#64748B', fontSize: 11 }}
                          />
                          <Tooltip
                            cursor={{ fill: isLight ? 'rgba(15,23,42,0.04)' : 'rgba(255,255,255,0.03)' }}
                            contentStyle={{
                              backgroundColor: isLight ? '#FFFFFF' : '#090D13',
                              borderColor: isLight ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.14)',
                              borderRadius: '12px',
                              color: isLight ? '#0B1220' : '#FFFFFF',
                              fontSize: 12,
                              boxShadow: isLight ? '0 10px 28px -8px rgba(15,23,42,0.16)' : 'none',
                            }}
                            itemStyle={{ color: isLight ? '#0B1220' : '#FFFFFF' }}
                            labelStyle={{ color: isLight ? '#475569' : '#94A3B8', marginBottom: 4 }}
                          />
                          <Bar dataKey="budget" name="Budget" fill={isLight ? '#2563EB' : '#3B7EFF'} radius={[6, 6, 0, 0]} maxBarSize={30} />
                          <Bar dataKey="spent" name="Spent" fill={isLight ? '#0EA5E9' : '#22D3EE'} radius={[6, 6, 0, 0]} maxBarSize={30} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-4 ref-card overflow-hidden">
                  <div className="px-5 py-4 border-b border-line flex items-center justify-between">
                    <h3 className="text-sm font-medium text-ink">Campaign Pacing</h3>
                    <button
                      type="button"
                      onClick={() => setTab('campaigns')}
                      className="text-xs text-accent-aqua hover:text-ink transition-colors"
                    >
                      Manage all
                    </button>
                  </div>
                  {campaigns.length === 0 ? (
                    <p className="p-6 text-xs text-ink-4">No campaigns published yet.</p>
                  ) : (
                    <div className="divide-y divide-line-soft">
                      {campaigns.slice(0, 5).map((c) => {
                        const pct = Math.min(
                          100,
                          Math.round((Number(c.spentAmount) / Math.max(1, Number(c.totalBudget))) * 100),
                        );
                        return (
                          <div key={c.id} className="px-5 py-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <p className="text-xs font-medium text-ink truncate">{c.title}</p>
                              <span className="text-[11px] font-mono tabular-nums text-accent-aqua shrink-0">
                                {pct}%
                              </span>
                            </div>
                            <ProgressRail percent={pct} />
                            <div className="flex items-center justify-between text-[11px] text-ink-4">
                              <StatusLabel status={c.status} />
                              <span className="font-mono tabular-nums">
                                {c.submissionCount ?? 0} clips
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* CREATE CAMPAIGN */}
      {tab === 'create' && (
        <div className="space-y-7">
          <PageHeader
            eyebrow="New Program"
            title="Create Campaign"
            description="Define CPM, pool limits, editing guidelines, and submit for Admin review. Attach footage files or cloud links right after creation."
            actions={
              createFormOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    resetCreateForm();
                    setCreateFormOpen(false);
                  }}
                  className="px-4 py-2 text-xs ref-btn-outline whitespace-nowrap"
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="px-5 py-2 text-xs ref-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" /> Create New Campaign
                </button>
              )
            }
          />

          {!createFormOpen ? (
            <EmptyState
              title="Ready to launch a new campaign?"
              description="Click Create New Campaign to configure View Type or Pool Type rewards, campaign brief, eligible platforms, and budget limits. Nothing is created until you save a draft or submit for approval."
              actionLabel="Create New Campaign"
              onAction={openCreateForm}
            />
          ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 ref-card divide-y divide-line-soft overflow-hidden">
              <section className="p-6 space-y-4">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-xs font-mono text-accent-aqua">01</span>
                  <h3 className="text-sm font-medium text-ink">Identity & Brief</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block sm:col-span-2">
                    <span className="text-xs text-ink-3">Campaign Title *</span>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g., FounderLens Season 5 — Product Launch Clips"
                      className="mt-1.5 ts-input"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-ink-3">Brand / Creator Display Name *</span>
                    <input
                      type="text"
                      value={brandDisplayName}
                      onChange={(e) => setBrandDisplayName(e.target.value)}
                      className="mt-1.5 ts-input"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-ink-3">Category</span>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="mt-1.5 ts-input"
                    >
                      {CAMPAIGN_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="text-xs text-ink-3">One-line Summary *</span>
                    <input
                      type="text"
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="Brief hook shown on campaign discovery cards"
                      className="mt-1.5 ts-input"
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="text-xs text-ink-3">Full Campaign Description *</span>
                    <textarea
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="mt-1.5 ts-input"
                    />
                  </label>
                </div>
              </section>

              <section className="p-6 space-y-4">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-xs font-mono text-accent-aqua">02</span>
                  <h3 className="text-sm font-medium text-ink">Rules & Eligible Platforms</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block">
                    <span className="text-xs text-ink-3">Editing & Submission Rules *</span>
                    <textarea
                      rows={3}
                      value={rules}
                      onChange={(e) => setRules(e.target.value)}
                      placeholder="Duration, captions, tags, credits..."
                      className="mt-1.5 ts-input"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-ink-3">Prohibited Content</span>
                    <textarea
                      rows={3}
                      value={prohibitedRules}
                      onChange={(e) => setProhibitedRules(e.target.value)}
                      placeholder="No misleading hooks, watermarks, bots..."
                      className="mt-1.5 ts-input"
                    />
                  </label>
                </div>
                <div>
                  <span className="text-xs text-ink-3">Allowed Platforms *</span>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {[
                      { id: 'instagram', label: 'Instagram Reels' },
                      { id: 'youtube', label: 'YouTube Shorts' },
                      { id: 'tiktok', label: 'TikTok' },
                      { id: 'x', label: 'X' },
                    ].map((p) => {
                      const active = allowedPlatforms.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePlatform(p.id)}
                          className={`px-4 py-2 text-xs font-medium rounded-full border transition-colors whitespace-nowrap ${
                            active
                              ? 'ref-btn-primary border border-transparent'
                              : 'bg-inset border-line-strong text-ink-2 hover:border-line-strong'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              <section className="p-6 space-y-5">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-xs font-mono text-accent-aqua">03</span>
                  <h3 className="text-sm font-medium text-ink">Payment Type & Schedule</h3>
                </div>

                {/* Clear Payment Type Selector */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setCampaignType('view_pay')}
                    className={`p-4 rounded-[16px] border text-left transition-colors ${
                      campaignType === 'view_pay'
                        ? 'border-accent-aqua ts-callout-aqua'
                        : 'border-line bg-inset hover:border-line-strong'
                    }`}
                  >
                    <p className="text-sm font-medium text-ink">View Type</p>
                    <p className="mt-1 text-xs text-ink-3 leading-relaxed">
                      Pay clippers per qualified verified views (e.g., ₹100 per 10,000 views) up to your max budget.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCampaignType('pool')}
                    className={`p-4 rounded-[16px] border text-left transition-colors ${
                      campaignType === 'pool'
                        ? 'border-accent-aqua ts-callout-aqua'
                        : 'border-line bg-inset hover:border-line-strong'
                    }`}
                  >
                    <p className="text-sm font-medium text-ink">Pool Type</p>
                    <p className="mt-1 text-xs text-ink-3 leading-relaxed">
                      Lock a fixed reward pool distributed proportionally by verified views or via rank-based tiers.
                    </p>
                  </button>
                </div>

                {campaignType === 'view_pay' ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <label className="block">
                        <span className="text-xs text-ink-3">Currency</span>
                        <select
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value as 'INR' | 'USD')}
                          className="mt-1.5 ts-input"
                        >
                          <option value="INR">INR (₹)</option>
                          <option value="USD">USD ($)</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Reward Rate *</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={cpmRate}
                          onChange={(e) => setCpmRate(e.target.value)}
                          placeholder="e.g., 100"
                          className="mt-1.5 ts-input font-mono tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Per View Milestone *</span>
                        <select
                          value={['1000', '10000', '100000'].includes(viewRateUnit) ? viewRateUnit : 'custom'}
                          onChange={(e) => {
                            if (e.target.value !== 'custom') setViewRateUnit(e.target.value);
                          }}
                          className="mt-1.5 ts-input font-mono tabular-nums"
                        >
                          <option value="1000">Per 1,000 views</option>
                          <option value="10000">Per 10,000 views</option>
                          <option value="100000">Per 100,000 views</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Max Campaign Budget *</span>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          value={totalBudget}
                          onChange={(e) => setTotalBudget(e.target.value)}
                          className="mt-1.5 ts-input font-mono tabular-nums"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-xs text-ink-3">Min Qualified Views / Clip</span>
                        <input
                          type="number"
                          min="0"
                          value={minViewsThreshold}
                          onChange={(e) => setMinViewsThreshold(e.target.value)}
                          className="mt-1.5 ts-input font-mono tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Max Payout Cap / Clip</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={maxPayoutPerClip}
                          onChange={(e) => setMaxPayoutPerClip(e.target.value)}
                          placeholder="Leave empty for uncapped"
                          className="mt-1.5 ts-input font-mono tabular-nums"
                        />
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="block">
                        <span className="text-xs text-ink-3">Currency</span>
                        <select
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value as 'INR' | 'USD')}
                          className="mt-1.5 ts-input"
                        >
                          <option value="INR">INR (₹)</option>
                          <option value="USD">USD ($)</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Fixed Reward Pool *</span>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          value={totalBudget}
                          onChange={(e) => setTotalBudget(e.target.value)}
                          className="mt-1.5 ts-input font-mono tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Allocation Method *</span>
                        <select
                          value={poolAllocationMethod}
                          onChange={(e) =>
                            setPoolAllocationMethod(e.target.value as 'proportional' | 'rank_based')
                          }
                          className="mt-1.5 ts-input"
                        >
                          <option value="proportional">Proportional by Verified Views</option>
                          <option value="rank_based">Rank-Based Reward Tiers</option>
                        </select>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-xs text-ink-3">Min Verified Views to Qualify</span>
                        <input
                          type="number"
                          min="0"
                          value={poolMinViewsPerClipper}
                          onChange={(e) => setPoolMinViewsPerClipper(e.target.value)}
                          className="mt-1.5 ts-input font-mono tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-ink-3">Individual Reward Cap (Optional)</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={poolIndividualCap}
                          onChange={(e) => setPoolIndividualCap(e.target.value)}
                          placeholder="Leave empty for no cap"
                          className="mt-1.5 ts-input font-mono tabular-nums"
                        />
                      </label>
                    </div>

                    {poolAllocationMethod === 'rank_based' && (
                      <div className="p-4 rounded-[14px] border border-line bg-inset space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-ink">Rank-Based Reward Tiers</span>
                          <span
                            className={`text-xs font-mono tabular-nums ${
                              tierExceedsPool ? 'text-danger' : 'text-accent-aqua'
                            }`}
                          >
                            {formatCurrency(tierTotal, currency)} / {formatCurrency(Number(totalBudget || 0), currency)}
                          </span>
                        </div>
                        <div className="space-y-2">
                          {poolRewardTiers.map((tier, idx) => (
                            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                              <input
                                type="number"
                                min="1"
                                value={tier.rank}
                                onChange={(e) => {
                                  const next = [...poolRewardTiers];
                                  next[idx] = { ...tier, rank: Number(e.target.value) };
                                  setPoolRewardTiers(next);
                                }}
                                aria-label="Rank position"
                                className="col-span-2 ts-input font-mono text-xs tabular-nums"
                              />
                              <input
                                type="text"
                                value={tier.label}
                                onChange={(e) => {
                                  const next = [...poolRewardTiers];
                                  next[idx] = { ...tier, label: e.target.value };
                                  setPoolRewardTiers(next);
                                }}
                                placeholder="e.g., 1st Place"
                                className="col-span-5 ts-input text-xs"
                              />
                              <input
                                type="number"
                                step="0.01"
                                min="1"
                                value={tier.amount}
                                onChange={(e) => {
                                  const next = [...poolRewardTiers];
                                  next[idx] = { ...tier, amount: Number(e.target.value) };
                                  setPoolRewardTiers(next);
                                }}
                                aria-label="Reward amount"
                                className="col-span-4 ts-input font-mono text-xs tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setPoolRewardTiers(poolRewardTiers.filter((_, i) => i !== idx))
                                }
                                className="col-span-1 text-xs text-danger hover:opacity-80"
                                aria-label="Remove tier"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPoolRewardTiers([
                              ...poolRewardTiers,
                              {
                                rank: poolRewardTiers.length + 1,
                                label: `Rank #${poolRewardTiers.length + 1}`,
                                amount: 1000,
                              },
                            ])
                          }
                          className="px-3 py-1.5 text-xs ref-btn-outline"
                        >
                          + Add Reward Tier
                        </button>
                        {tierExceedsPool && (
                          <p className="text-xs text-danger">
                            Sum of rank rewards exceeds the fixed reward pool.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-line-soft">
                  <label className="block">
                    <span className="text-xs text-ink-3">Start Date</span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="mt-1.5 ts-input font-mono tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-ink-3">End Date</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="mt-1.5 ts-input font-mono tabular-nums"
                    />
                  </label>
                </div>

                <div className="pt-3 border-t border-line-soft space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-ink-3">Campaign Banner Image *</span>
                    <span className="text-[11px] text-ink-4">PNG, JPG, or WebP · Max 10MB</span>
                  </div>
                  {coverImageKey ? (
                    <div className="p-3 rounded-[14px] border border-line bg-inset flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-20 aspect-[16/10] shrink-0 overflow-hidden rounded-[8px] border border-line">
                          <CampaignCover
                            coverKey={coverImageKey}
                            alt={title || 'Uploaded campaign banner'}
                            className="w-full h-full"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-ink truncate">
                            {bannerFileName || 'Banner image uploaded'}
                          </p>
                          <p className="text-[11px] text-accent-aqua">Ready for campaign preview</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="px-3 py-1.5 text-xs ref-btn-outline cursor-pointer whitespace-nowrap">
                          {bannerUploading ? 'Uploading...' : 'Replace'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={bannerUploading}
                            onChange={(e) => {
                              handleBannerUpload(e.target.files?.[0] ?? null);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setCoverImageKey('');
                            setBannerFileName('');
                          }}
                          className="p-1.5 rounded-full text-ink-4 hover:text-danger hover:bg-danger-bg transition-colors"
                          aria-label="Remove banner image"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-[14px] border border-dashed border-line-strong bg-inset hover:border-accent-aqua hover:bg-subtle transition-colors cursor-pointer text-center">
                      <Upload className="w-5 h-5 text-accent-aqua" />
                      <div>
                        <p className="text-xs font-medium text-ink">
                          {bannerUploading ? 'Uploading banner image...' : 'Click to upload campaign banner'}
                        </p>
                        <p className="text-[11px] text-ink-4 mt-0.5">
                          Recommended 16:10 aspect ratio (e.g., 1600×1000)
                        </p>
                      </div>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={bannerUploading}
                        onChange={(e) => {
                          handleBannerUpload(e.target.files?.[0] ?? null);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              </section>

              <div className="p-6 space-y-4">
                {formError && <ErrorInline message={formError} />}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={saving || bannerUploading}
                    onClick={() => handleCreateCampaign(false)}
                    className="px-5 py-2.5 text-xs ref-btn-outline disabled:opacity-50"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving || bannerUploading}
                    onClick={() => handleCreateCampaign(true)}
                    className="px-6 py-2.5 text-xs ref-btn-primary disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Submit for Admin Approval'}
                  </button>
                </div>
              </div>
            </div>

            <aside className="lg:col-span-4 ref-card overflow-hidden lg:sticky lg:top-24">
              <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-line bg-inset">
                {coverImageKey ? (
                  <CampaignCover
                    coverKey={coverImageKey}
                    alt={title || 'Campaign banner preview'}
                    className="w-full h-full"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-ink-4 px-4 text-center">
                    <Upload className="w-5 h-5 text-ink-4" />
                    <span className="text-xs">Upload a banner image to preview</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                <div className="absolute bottom-3 left-4 right-4">
                  <p className="text-[11px] font-medium text-[#38BDF8]">{category}</p>
                  <p className="text-sm font-medium text-white truncate">
                    {title || 'Untitled Campaign'}
                  </p>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <p className="text-xs font-medium text-ink">
                  {campaignType === 'pool' ? 'Pool Type Summary' : 'View Type Summary'}
                </p>
                {campaignType === 'view_pay' ? (
                  <div className="divide-y divide-line-soft text-xs">
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Max Eligible Reach</span>
                      <span className="font-mono font-medium text-accent-aqua tabular-nums">
                        {formatCompactNumber(estViews)} views
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Rate / {formatViewRateUnit(safeUnit)}</span>
                      <span className="font-mono text-ink tabular-nums">
                        {formatCurrency(Number(cpmRate || 0), currency)}
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Max Budget</span>
                      <span className="font-mono text-ink tabular-nums">
                        {formatCurrency(Number(totalBudget || 0), currency)}
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Per-Clip Cap</span>
                      <span className="font-mono text-ink-2 tabular-nums">
                        {maxPayoutPerClip.trim()
                          ? formatCurrency(Number(maxPayoutPerClip), currency)
                          : 'Uncapped'}
                      </span>
                    </div>
                    {maxClipCount !== null && (
                      <div className="py-2.5 flex items-center justify-between gap-2">
                        <span className="text-ink-3">Full-Cap Clips Covered</span>
                        <span className="font-mono text-ink-2 tabular-nums">
                          {formatNumber(maxClipCount)}
                        </span>
                      </div>
                    )}
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Formula</span>
                      <span className="font-mono text-ink-2 text-[11px]">
                        (Views ÷ {formatNumber(safeUnit)}) × {formatCurrency(Number(cpmRate || 0), currency)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-line-soft text-xs">
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Fixed Reward Pool</span>
                      <span className="font-mono font-medium text-accent-aqua tabular-nums">
                        {formatCurrency(Number(totalBudget || 0), currency)}
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Allocation Method</span>
                      <span className="text-ink text-right">
                        {POOL_METHOD_LABELS[poolAllocationMethod as PoolAllocationMethod]}
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Min Views / Clipper</span>
                      <span className="font-mono text-ink-2 tabular-nums">
                        {formatNumber(Number(poolMinViewsPerClipper || 0))}
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-ink-3">Individual Cap</span>
                      <span className="font-mono text-ink-2 tabular-nums">
                        {poolIndividualCap.trim()
                          ? formatCurrency(Number(poolIndividualCap), currency)
                          : 'No cap'}
                      </span>
                    </div>
                    {poolAllocationMethod === 'rank_based' && (
                      <div className="py-2.5 flex items-center justify-between gap-2">
                        <span className="text-ink-3">Allocated Tiers Total</span>
                        <span className={`font-mono tabular-nums ${tierExceedsPool ? 'text-danger' : 'text-ink-2'}`}>
                          {formatCurrency(tierTotal, currency)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-ink-4 leading-relaxed">
                  {campaignType === 'pool'
                    ? 'Pool Type rewards are calculated separately from verified views and never distributed above your fixed pool.'
                    : 'View Type clippers earn strictly against Admin-verified qualified views up to your configured budget and per-clip cap.'}
                </p>
              </div>
            </aside>
          </div>
          )}
        </div>
      )}

      {/* CAMPAIGNS & BUDGETS & REPORTS */}
      {(tab === 'campaigns' || tab === 'budgets' || tab === 'reports') && (
        <div className="space-y-6">
          <PageHeader
            eyebrow={tab === 'budgets' ? 'Financials' : tab === 'reports' ? 'Exports' : 'Directory'}
            title={
              tab === 'budgets'
                ? 'Budget Management'
                : tab === 'reports'
                  ? 'Reports'
                  : 'Campaigns & Footage'
            }
            description="Manage live briefs, attach direct footage uploads or cloud links, and export spend reports."
            actions={
              <button
                type="button"
                onClick={exportBrandCsv}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            }
          />

          {tab === 'budgets' && stats && !loading && (
            <MetricLedger
              items={[
                { label: 'INR Committed', value: formatCurrency(stats.totalBudgetInr, 'INR') },
                { label: 'INR Remaining', value: formatCurrency(remainingInr, 'INR'), accent: true },
                { label: 'USD Committed', value: formatCurrency(stats.totalBudgetUsd, 'USD') },
                { label: 'USD Remaining', value: formatCurrency(remainingUsd, 'USD'), accent: true },
              ]}
            />
          )}

          {loading ? (
            <TableSkeleton rows={5} />
          ) : campaigns.length === 0 ? (
            <EmptyState
              title="No campaigns created yet"
              description="Create your first clipping campaign, attach authorized source footage, and submit it for Admin approval."
              actionLabel="Create New Campaign"
              onAction={() => {
                openCreateForm();
                setTab('create');
              }}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
              {campaigns.map((c) => {
                const isPool = c.campaignType === 'pool';
                const pct = Math.min(
                  100,
                  Math.round((Number(c.spentAmount) / Math.max(1, Number(c.totalBudget))) * 100),
                );
                const poolMethodLabel =
                  c.poolAllocationMethod === 'rank_based'
                    ? 'Rank-Based'
                    : c.poolAllocationMethod === 'proportional'
                      ? 'Proportional'
                      : 'Unconfigured';
                const rewardSummary = isPool
                  ? `${formatCurrency(c.totalBudget, c.currency)} Pool · ${poolMethodLabel}`
                  : `${formatCurrency(c.cpmRate, c.currency)} / ${formatViewRateUnit(c.viewRateUnit)}`;

                return (
                  <article
                    key={c.id}
                    onClick={() => setDetailCampaign(c)}
                    className="ref-card p-4 flex flex-col gap-3.5 min-w-0 cursor-pointer hover:border-line-strong transition-colors group"
                  >
                    {/* Header: thumbnail + title + category */}
                    <div className="flex items-start gap-3 min-w-0">
                      <CampaignCover
                        coverKey={c.coverImageKey}
                        alt={c.title}
                        className="w-16 h-11 rounded-[10px] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-medium text-ink group-hover:text-accent-aqua transition-colors leading-snug break-words line-clamp-2">
                          {c.title}
                        </h3>
                        <p className="text-xs text-ink-4 mt-0.5 break-words">{c.category}</p>
                      </div>
                    </div>

                    {/* Status & Payment Type */}
                    <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <StatusLabel status={c.status} />
                        {c.deletionRequested && (
                          <span className="text-[11px] font-medium text-danger">
                            Delete pending
                          </span>
                        )}
                      </div>
                      <div className="text-right min-w-0">
                        <span className="text-xs font-medium text-ink-2">
                          {isPool ? 'Pool Type' : 'View Type'}
                        </span>
                        {c.paymentTypeNeedsReview && (
                          <span className="block text-[10px] text-danger">Needs review</span>
                        )}
                      </div>
                    </div>

                    {/* Reward / Pool Summary */}
                    <div className="p-3 rounded-[12px] border border-line bg-inset space-y-0.5 min-w-0">
                      <p className="text-[11px] text-ink-4">
                        {isPool ? 'Pool Summary' : 'Reward Rate'}
                      </p>
                      <p className="text-xs font-mono font-medium text-accent-aqua break-words tabular-nums">
                        {rewardSummary}
                      </p>
                    </div>

                    {/* Progress */}
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
                        <span className="text-ink-3">Progress ({pct}%)</span>
                        <span className="font-mono text-ink-2 tabular-nums break-words">
                          {formatCurrency(c.spentAmount, c.currency)} / {formatCurrency(c.totalBudget, c.currency)}
                        </span>
                      </div>
                      <ProgressRail percent={pct} />
                    </div>

                    {/* Card Footer Actions */}
                    <div className="mt-auto pt-3 border-t border-line-soft flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailCampaign(c);
                        }}
                        className="px-3.5 py-1.5 text-xs ref-btn-outline font-medium"
                      >
                        View Details
                      </button>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAssetCampaign(c);
                          }}
                          className="text-accent-blue hover:text-ink transition-colors font-medium"
                        >
                          Footage ({c.assetCount ?? 0})
                        </button>
                        {(c.status === 'draft' || c.status === 'rejected') && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              submitDraftForApproval(c.id);
                            }}
                            className="text-accent-aqua hover:text-ink transition-colors font-medium"
                          >
                            {c.status === 'rejected' ? 'Resubmit' : 'Submit'}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBMISSIONS */}
      {tab === 'submissions' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Content Feed"
            title="Submissions"
            description="Every clip published by independent clippers under your brand campaigns."
          />
          {loading ? (
            <TableSkeleton rows={5} />
          ) : submissions.length === 0 ? (
            <EmptyState
              title="No submissions yet"
              description="Once clippers join and publish videos, their URLs and verified views appear here."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
              {submissions.map((s) => (
                <article
                  key={s.id}
                  className="ref-card p-4 flex flex-col gap-3 min-w-0"
                >
                  <div className="min-w-0">
                    <h3 className="text-sm font-medium text-ink leading-snug break-words line-clamp-2">
                      {s.videoTitle}
                    </h3>
                    <a
                      href={s.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-accent-blue hover:text-accent-aqua inline-flex items-center gap-1 mt-1 break-words max-w-full"
                    >
                      <span className="break-words">{s.platform} · {s.campaignTitle}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-ink-3 break-words min-w-0">{s.clipperName}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusLabel status={s.status} />
                      <span className="text-[11px] font-mono text-ink-4 tabular-nums">
                        D{s.verificationDay}/7
                      </span>
                    </div>
                  </div>

                  <div className="mt-auto grid grid-cols-3 gap-2 p-3 rounded-[12px] border border-line bg-inset text-xs min-w-0">
                    <div className="min-w-0">
                      <p className="text-[11px] text-ink-4">Tracked</p>
                      <p className="mt-0.5 font-mono tabular-nums text-ink-2 break-words">
                        {formatNumber(s.currentTrackedViews)}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-ink-4">Verified</p>
                      <p className="mt-0.5 font-mono tabular-nums text-ink break-words">
                        {s.finalEligibleViews > 0 ? formatNumber(s.finalEligibleViews) : '—'}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-ink-4">Payout</p>
                      <p className="mt-0.5 font-mono tabular-nums break-words">
                        {Number(s.calculatedEarnings) > 0 ? (
                          <span className="text-accent-aqua">
                            {formatCurrency(s.calculatedEarnings, s.currency)}
                          </span>
                        ) : (
                          <span className="text-ink-4">Pending</span>
                        )}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Brand Campaign Details & Admin-Approved Delete Request Modal */}
      <BrandCampaignDetailModal
        campaign={detailCampaign}
        onClose={() => setDetailCampaign(null)}
        onManageFootage={(camp) => setAssetCampaign(camp)}
        onSubmitDraft={submitDraftForApproval}
        onRequestDelete={requestCampaignDelete}
        onCancelDelete={cancelCampaignDelete}
      />

      {/* Footage Upload & External Link Modal */}
      <FootageVaultModal
        campaign={assetCampaign}
        onClose={() => setAssetCampaign(null)}
        onRefresh={loadData}
        showToast={showToast}
      />
    </div>
  );
}
