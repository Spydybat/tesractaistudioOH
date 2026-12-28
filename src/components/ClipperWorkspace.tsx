import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  PLATFORM_LABELS,
  formatCompactNumber,
  formatCurrency,
  formatDate,
  formatNumber,
  formatViewRateUnit,
  type CampaignAssetItem,
  type CampaignItem,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { useAuth } from './AuthContext.tsx';
import { CampaignCard } from './CampaignCard.tsx';
import { CampaignDetailModal } from './PublicPages.tsx';
import { NotificationsView, SettingsView, SupportView } from './SharedWorkspaceViews.tsx';
import {
  CampaignCover,
  EmptyState,
  ErrorInline,
  MetricLedger,
  ModalShell,
  PageHeader,
  ProgressRail,
  StatusLabel,
  TableSkeleton,
} from './UiPrimitives.tsx';

export type ClipperTab =
  | 'overview'
  | 'campaigns'
  | 'submissions'
  | 'earnings'
  | 'wallet'
  | 'socials'
  | 'notifications'
  | 'settings'
  | 'support';

interface WalletSummary {
  currency: 'INR' | 'USD';
  availableBalance: number;
  totalEarned: number;
  heldInWithdrawals: number;
  totalWithdrawn: number;
}

interface SnapshotItem {
  id: number;
  dayNumber: number;
  recordedViews: number;
  deltaViews: number;
  proofUrl: string;
  verifierNote: string;
  suspiciousFlag: boolean;
  recordedAt: string;
}

interface ClipperSubmission {
  id: number;
  campaignId: number;
  campaignTitle: string;
  campaignType?: string;
  campaignCpm: string;
  viewRateUnit?: number;
  poolAllocationMethod?: string;
  poolDistributionStatus?: string;
  campaignCurrency: string;
  payoutModel?: string;
  poolRank?: number | null;
  poolSharePercent?: string | null;
  platform: string;
  videoUrl: string;
  videoTitle: string;
  publishedDate: string;
  currency: string;
  reportedViews: number;
  currentTrackedViews: number;
  finalEligibleViews: number;
  calculatedEarnings: string;
  verificationDay: number;
  status: string;
  fraudReason: string;
  reviewNotes: string;
  snapshots: SnapshotItem[];
}

interface SocialAccount {
  id: number;
  platform: string;
  handle: string;
  profileUrl: string;
  followersCount: number;
  verified: boolean;
}

interface WalletTx {
  id: number;
  currency: string;
  txType: string;
  amount: string;
  balanceAfter: string;
  referenceNote: string;
  createdAt: string;
}

interface WithdrawalRow {
  id: number;
  currency: string;
  amount: string;
  payoutMethod: string;
  status: string;
  adminNotes: string;
  createdAt: string;
}

interface PaymentRow {
  id: number;
  withdrawalId: number;
  currency: string;
  paidAmount: string;
  payoutMethod: string;
  utrReference: string;
  paidAt: string;
}

export function ClipperWorkspace({
  tab,
  setTab,
  pendingCampaignId,
  onPendingCampaignConsumed,
}: {
  tab: ClipperTab;
  setTab: (t: ClipperTab) => void;
  pendingCampaignId?: number | null;
  onPendingCampaignConsumed?: () => void;
}) {
  const { profile, settings, showToast, refreshProfile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<{
    walletInr: WalletSummary;
    walletUsd: WalletSummary;
    joinedCampaigns: {
      id: number;
      campaignId: number;
      title: string;
      slug: string;
      brandDisplayName: string;
      category: string;
      cpmRate: string;
      currency: string;
      totalBudget: string;
      spentAmount: string;
      status: string;
      coverImageKey: string;
      allowedPlatforms: string[];
    }[];
    stats: { joinedCount: number; submissionsCount: number; activeVerifying: number; totalVerifiedViews: number };
    recentSubmissions: ClipperSubmission[];
  } | null>(null);

  const [allCampaigns, setAllCampaigns] = useState<CampaignItem[]>([]);
  const [usdToInrRate, setUsdToInrRate] = useState<number>(settings?.usdToInrRate ?? 84);
  const [selectedCampaign, setSelectedCampaign] = useState<CampaignItem | null>(null);
  const [campaignDetailLoading, setCampaignDetailLoading] = useState(false);

  const [submissions, setSubmissions] = useState<ClipperSubmission[]>([]);
  const [expandedSubId, setExpandedSubId] = useState<number | null>(null);

  const [socials, setSocials] = useState<SocialAccount[]>([]);
  const [walletData, setWalletData] = useState<{
    walletInr: WalletSummary;
    walletUsd: WalletSummary;
    transactions: WalletTx[];
    withdrawals: WithdrawalRow[];
    payments: PaymentRow[];
    minWithdrawalInr: number;
    minWithdrawalUsd: number;
  } | null>(null);

  // Submit Clip Modal state
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [subCampaignId, setSubCampaignId] = useState<number | ''>('');
  const [subPlatform, setSubPlatform] = useState<'instagram' | 'youtube' | 'tiktok' | 'x'>('instagram');
  const [subSocialId, setSubSocialId] = useState<string>('');
  const [subUrl, setSubUrl] = useState('');
  const [subTitle, setSubTitle] = useState('');
  const [subNotes, setSubNotes] = useState('');
  const [subDate, setSubDate] = useState(new Date().toISOString().slice(0, 10));
  const [subViews, setSubViews] = useState('0');
  const [subError, setSubError] = useState('');
  const [subSaving, setSubSaving] = useState(false);

  // Withdrawal Form state
  const [wCurrency, setWCurrency] = useState<'INR' | 'USD'>('INR');
  const [wAmount, setWAmount] = useState('');
  const [wMethod, setWMethod] = useState<'upi' | 'bank_transfer'>(profile?.payoutMethod ?? 'upi');
  const [wUpi, setWUpi] = useState(profile?.upiId ?? '');
  const [wAccName, setWAccName] = useState(profile?.bankAccountName ?? '');
  const [wAccNum, setWAccNum] = useState(profile?.bankAccountNumber ?? '');
  const [wIfsc, setWIfsc] = useState(profile?.bankIfsc ?? '');
  const [wBankName, setWBankName] = useState(profile?.bankName ?? '');
  const [wError, setWError] = useState('');
  const [wSaving, setWSaving] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setWMethod((prev) => profile.payoutMethod ?? prev);
    setWUpi((prev) => prev || profile.upiId || '');
    setWAccName((prev) => prev || profile.bankAccountName || '');
    setWAccNum((prev) => prev || profile.bankAccountNumber || '');
    setWIfsc((prev) => prev || profile.bankIfsc || '');
    setWBankName((prev) => prev || profile.bankName || '');
  }, [profile]);

  // Social Account Form
  const [saPlatform, setSaPlatform] = useState<'instagram' | 'youtube' | 'tiktok' | 'x'>('instagram');
  const [saHandle, setSaHandle] = useState('');
  const [saUrl, setSaUrl] = useState('');
  const [saFollowers, setSaFollowers] = useState('0');

  const [downloadedLinks, setDownloadedLinks] = useState<Record<number, string>>({});

  const loadAll = async () => {
    setLoading(true);
    try {
      if (tab === 'overview') {
        const res = await authFetch('/api/clipper/overview');
        if (res.ok) setOverview(await res.json());
      } else if (tab === 'campaigns') {
        const [cRes, oRes, sRes] = await Promise.all([
          authFetch('/api/public/campaigns'),
          authFetch('/api/clipper/overview'),
          authFetch('/api/social-accounts'),
        ]);
        if (cRes.ok) {
          const d = await cRes.json();
          setAllCampaigns(d.campaigns ?? []);
          if (typeof d.usdToInrRate === 'number' && d.usdToInrRate > 0) {
            setUsdToInrRate(d.usdToInrRate);
          }
        }
        if (oRes.ok) setOverview(await oRes.json());
        if (sRes.ok) {
          const sd = await sRes.json();
          setSocials(sd.accounts ?? []);
        }
      } else if (tab === 'submissions' || tab === 'earnings') {
        const [sRes, wRes, oRes, saRes] = await Promise.all([
          authFetch('/api/clipper/submissions'),
          authFetch('/api/clipper/wallet'),
          authFetch('/api/clipper/overview'),
          authFetch('/api/social-accounts'),
        ]);
        if (sRes.ok) setSubmissions((await sRes.json()).submissions ?? []);
        if (wRes.ok) setWalletData(await wRes.json());
        if (oRes.ok) setOverview(await oRes.json());
        if (saRes.ok) setSocials((await saRes.json()).accounts ?? []);
      } else if (tab === 'wallet') {
        const res = await authFetch('/api/clipper/wallet');
        if (res.ok) setWalletData(await res.json());
      } else if (tab === 'socials') {
        const res = await authFetch('/api/social-accounts');
        if (res.ok) setSocials((await res.json()).accounts ?? []);
      }
    } catch {
      showToast('error', 'Failed to refresh workspace data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [tab]);

  async function openCampaignDetail(campIdOrSlug: string | number) {
    setCampaignDetailLoading(true);
    try {
      const res = await authFetch(`/api/public/campaigns/${campIdOrSlug}`);
      const data = await res.json();
      if (res.ok && data.campaign) {
        setSelectedCampaign(data.campaign);
        if (typeof data.usdToInrRate === 'number' && data.usdToInrRate > 0) {
          setUsdToInrRate(data.usdToInrRate);
        }
      } else {
        showToast('error', data.error || 'Campaign details could not be loaded.');
      }
    } catch {
      showToast('error', 'Failed to open campaign brief.');
    } finally {
      setCampaignDetailLoading(false);
    }
  }

  async function handleJoinCampaign(campaignId: number) {
    const res = await authFetch(`/api/campaigns/${campaignId}/join`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Could not join campaign.');
      return;
    }
    showToast(
      'success',
      data.alreadyJoined
        ? 'You have already joined this campaign.'
        : 'Campaign joined. Footage downloads are now unlocked.',
    );
    await openCampaignDetail(campaignId);
    await loadAll();
  }

  // Continue joining a campaign selected before Google login/registration (Clippers only)
  useEffect(() => {
    if (!pendingCampaignId || !profile || profile.role !== 'clipper') return;
    const targetId = pendingCampaignId;
    onPendingCampaignConsumed?.();
    (async () => {
      await handleJoinCampaign(targetId);
    })();
  }, [pendingCampaignId, profile?.id, profile?.role]);

  async function handleAssetAccess(campaignId: number, asset: CampaignAssetItem, silentLink = false) {
    try {
      const res = await authFetch(`/api/campaigns/${campaignId}/assets/${asset.id}/download`);
      if (!res.ok) {
        if (!silentLink) {
          const err = await res.json().catch(() => ({}));
          showToast('error', err.error || 'Unable to access footage.');
        }
        return;
      }
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (data.url) {
          setDownloadedLinks((prev) => ({ ...prev, [asset.id]: data.url }));
          if (!silentLink) {
            showToast('success', 'Authorized footage link ready.');
          }
        }
      } else {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = asset.originalFilename || asset.label;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('success', `Downloading ${asset.originalFilename || asset.label}`);
      }
    } catch {
      if (!silentLink) {
        showToast('error', 'Footage download failed.');
      }
    }
  }

  function openSubmitClipModal(preselectCampaignId?: number, allowedPlatforms?: string[]) {
    setSubError('');
    setSubCampaignId(preselectCampaignId ?? overview?.joinedCampaigns[0]?.campaignId ?? '');
    if (allowedPlatforms && allowedPlatforms.length > 0) {
      setSubPlatform(allowedPlatforms[0] as 'instagram' | 'youtube' | 'tiktok' | 'x');
    }
    setSubmitModalOpen(true);
  }

  async function handleSubmitClip(e: FormEvent) {
    e.preventDefault();
    setSubError('');
    setSubSaving(true);
    try {
      const res = await authFetch('/api/clipper/submissions', {
        method: 'POST',
        body: JSON.stringify({
          campaignId: Number(subCampaignId),
          socialAccountId: subSocialId ? Number(subSocialId) : null,
          platform: subPlatform,
          videoUrl: subUrl,
          videoTitle: subTitle,
          captionNotes: subNotes,
          publishedDate: subDate,
          reportedViews: Number(subViews || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubError(data.error || 'Failed to submit clip.');
        return;
      }
      setSubmitModalOpen(false);
      setSubUrl('');
      setSubTitle('');
      setSubNotes('');
      setSubViews('0');
      showToast('success', 'Clip submitted for 7-day manual verification.');
      setTab('submissions');
      await loadAll();
    } catch {
      setSubError('Failed to submit clip URL.');
    } finally {
      setSubSaving(false);
    }
  }

  async function handleWithdrawal(e: FormEvent) {
    e.preventDefault();
    setWError('');
    setWSaving(true);
    try {
      const res = await authFetch('/api/clipper/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          currency: wCurrency,
          amount: Number(wAmount),
          payoutMethod: wMethod,
          upiId: wUpi,
          bankAccountName: wAccName,
          bankAccountNumber: wAccNum,
          bankIfsc: wIfsc,
          bankName: wBankName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setWError(data.error || 'Could not submit withdrawal request.');
        return;
      }
      setWAmount('');
      showToast('success', 'Withdrawal request submitted and held pending Admin payout confirmation.');
      await loadAll();
      await refreshProfile();
    } catch {
      setWError('Failed to submit withdrawal request.');
    } finally {
      setWSaving(false);
    }
  }

  async function handleAddSocial(e: FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/social-accounts', {
      method: 'POST',
      body: JSON.stringify({
        platform: saPlatform,
        handle: saHandle,
        profileUrl: saUrl,
        followersCount: Number(saFollowers || 0),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Could not add account.');
      return;
    }
    setSaHandle('');
    setSaUrl('');
    setSaFollowers('0');
    showToast('success', 'Social account linked.');
    await loadAll();
  }

  async function handleDeleteSocial(id: number) {
    await authFetch(`/api/social-accounts/${id}`, { method: 'DELETE' });
    showToast('success', 'Social account removed.');
    await loadAll();
  }

  if (tab === 'notifications') return <NotificationsView />;
  if (tab === 'settings') return <SettingsView />;
  if (tab === 'support') return <SupportView />;

  return (
    <div className="space-y-7">
      {/* OVERVIEW */}
      {tab === 'overview' && (
        <>
          <PageHeader
            eyebrow="Clipper Workspace"
            title="Overview"
            description="Create. Publish. Earn from verified views across your active campaigns."
            actions={
              <>
                <button
                  type="button"
                  onClick={() => setTab('campaigns')}
                  className="px-4 py-2 text-xs ref-btn-outline whitespace-nowrap"
                >
                  Discover Briefs
                </button>
                <button
                  type="button"
                  onClick={() => openSubmitClipModal()}
                  className="px-5 py-2 text-xs ref-btn-primary whitespace-nowrap"
                >
                  Submit Clip URL
                </button>
              </>
            }
          />

          {loading || !overview ? (
            <TableSkeleton rows={4} />
          ) : (
            <>
              <MetricLedger
                items={[
                  {
                    label: 'Available (INR)',
                    value: formatCurrency(overview.walletInr.availableBalance, 'INR'),
                    hint: `Total earned ${formatCurrency(overview.walletInr.totalEarned, 'INR')}`,
                    accent: true,
                  },
                  {
                    label: 'Available (USD)',
                    value: formatCurrency(overview.walletUsd.availableBalance, 'USD'),
                    hint: `Total earned ${formatCurrency(overview.walletUsd.totalEarned, 'USD')}`,
                  },
                  {
                    label: 'Verified Views',
                    value: formatCompactNumber(overview.stats.totalVerifiedViews),
                    hint: `${overview.stats.activeVerifying} currently verifying`,
                  },
                  {
                    label: 'Joined Campaigns',
                    value: String(overview.stats.joinedCount),
                    hint: `${overview.stats.submissionsCount} clips submitted`,
                  },
                ]}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-6 space-y-3">
                  <div className="flex items-baseline justify-between px-1">
                    <h3 className="text-sm font-medium text-ink">My Campaigns</h3>
                    <button
                      type="button"
                      onClick={() => setTab('campaigns')}
                      className="text-xs text-accent-aqua hover:text-ink transition-colors"
                    >
                      Browse all
                    </button>
                  </div>
                  {overview.joinedCampaigns.length === 0 ? (
                    <EmptyState
                      title="No campaigns joined yet"
                      description="Explore published campaigns, unlock authorized footage, and submit your first clip."
                      actionLabel="Discover Campaigns"
                      onAction={() => setTab('campaigns')}
                    />
                  ) : (
                    <div className="ref-card divide-y divide-line-soft overflow-hidden">
                      {overview.joinedCampaigns.map((c: any) => {
                        const pct = Math.min(100, Math.round((Number(c.spentAmount) / Math.max(1, Number(c.totalBudget))) * 100));
                        return (
                          <div key={c.id} className="p-4 flex items-center justify-between gap-4 hover:bg-subtle transition-colors">
                            <div className="flex items-center gap-3.5 min-w-0 flex-1">
                              <div className="w-16 aspect-[16/10] shrink-0 overflow-hidden rounded-[10px] border border-line">
                                <CampaignCover coverKey={c.coverImageKey} alt={c.title} className="w-full h-full" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-ink truncate">{c.title}</p>
                                <p className="text-xs text-ink-3 mt-0.5 font-mono tabular-nums truncate">
                                  {c.brandDisplayName} ·{' '}
                                  {c.campaignType === 'pool'
                                    ? `Pool Type (${c.poolAllocationMethod === 'rank_based' ? 'Rank-Based' : c.poolAllocationMethod === 'proportional' ? 'Proportional' : 'Pending'}) · ${pct}% distributed`
                                    : `View Type · ${formatCurrency(c.cpmRate, c.currency)} / ${formatViewRateUnit(c.viewRateUnit)} · ${pct}% used`}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openCampaignDetail(c.campaignId)}
                              className="text-xs font-medium text-accent-aqua hover:text-ink whitespace-nowrap shrink-0"
                            >
                              Footage
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="lg:col-span-6 space-y-3">
                  <div className="flex items-baseline justify-between px-1">
                    <h3 className="text-sm font-medium text-ink">Recent Submissions</h3>
                    <button
                      type="button"
                      onClick={() => setTab('submissions')}
                      className="text-xs text-accent-aqua hover:text-ink transition-colors"
                    >
                      View tracker
                    </button>
                  </div>
                  {overview.recentSubmissions.length === 0 ? (
                    <EmptyState
                      title="No submissions yet"
                      description="Submit a live Instagram Reel, YouTube Short, TikTok, or X URL after joining a campaign."
                    />
                  ) : (
                    <div className="ref-card divide-y divide-line-soft overflow-hidden">
                      {overview.recentSubmissions.map((s) => (
                        <div key={s.id} className="p-4 flex items-center justify-between gap-4 hover:bg-subtle transition-colors">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-ink truncate">{s.videoTitle}</p>
                            <p className="text-xs text-ink-4 mt-0.5 font-mono tabular-nums">
                              {s.platform} · Day {s.verificationDay}/7 · {formatNumber(s.currentTrackedViews)} views
                            </p>
                          </div>
                          <StatusLabel status={s.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </>
      )}

      {/* DISCOVER CAMPAIGNS */}
      {tab === 'campaigns' && (
        <div className="space-y-7">
          <PageHeader
            eyebrow="Marketplace"
            title="Discover Campaigns"
            description="Join live briefs to unlock authorized source footage downloads and submit published video URLs."
          />
          {loading ? (
            <TableSkeleton rows={5} />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {allCampaigns.map((camp) => (
                <CampaignCard
                  key={camp.id}
                  campaign={camp}
                  usdToInrRate={usdToInrRate}
                  onSelect={(c) => openCampaignDetail(c.id)}
                  actionLabel={camp.joined ? 'Open Footage & Submit' : 'View Campaign'}
                  actionVariant={camp.joined ? 'primary' : 'outline'}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBMISSIONS & 7-DAY VERIFICATION / EARNINGS */}
      {(tab === 'submissions' || tab === 'earnings') && (
        <div className="space-y-7">
          <PageHeader
            eyebrow={tab === 'earnings' ? 'Financial Summary' : 'Seven-Day Audit'}
            title={tab === 'earnings' ? 'Earnings' : 'Submissions & Verification'}
            description="View Type pays (Verified Views ÷ Milestone Unit) × Reward Rate. Pool Type distributes a fixed reward pool using the campaign's configured allocation method."
            actions={
              <button
                type="button"
                onClick={() => openSubmitClipModal()}
                className="px-5 py-2 text-xs ref-btn-primary whitespace-nowrap"
              >
                Submit Clip URL
              </button>
            }
          />

          {tab === 'earnings' && walletData && (
            <MetricLedger
              items={[
                { label: 'Total Earned (INR)', value: formatCurrency(walletData.walletInr.totalEarned, 'INR'), accent: true },
                { label: 'Total Earned (USD)', value: formatCurrency(walletData.walletUsd.totalEarned, 'USD') },
                { label: 'Available (INR)', value: formatCurrency(walletData.walletInr.availableBalance, 'INR') },
                { label: 'Available (USD)', value: formatCurrency(walletData.walletUsd.availableBalance, 'USD') },
              ]}
            />
          )}

          {loading ? (
            <TableSkeleton rows={5} />
          ) : submissions.length === 0 ? (
            <EmptyState
              title="No clip submissions yet"
              description="Join an active campaign, download footage, publish your clip, and submit its live URL."
              actionLabel="Submit First Clip"
              onAction={() => openSubmitClipModal()}
            />
          ) : (
            <div className="space-y-3 min-w-0">
              {submissions.map((s) => {
                const isOpen = expandedSubId === s.id;
                return (
                  <article key={s.id} className="ref-card overflow-hidden min-w-0">
                    <div className="p-4 sm:p-5 space-y-3.5 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-medium text-ink leading-snug break-words">
                            {s.videoTitle}
                          </h3>
                          <a
                            href={s.videoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-accent-blue hover:text-accent-aqua inline-flex items-center gap-1 mt-1"
                          >
                            {s.platform} <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                          <p className="text-xs text-ink-3 mt-1.5 break-words">
                            {s.campaignTitle}
                          </p>
                          <p className="text-[11px] font-medium text-ink-4 mt-0.5 break-words">
                            {s.campaignType === 'pool' ? 'Pool Type' : 'View Type'}
                            {s.poolRank ? ` · Rank #${s.poolRank}` : ''}
                            {s.campaignType === 'pool' && s.poolSharePercent && Number(s.poolSharePercent) > 0
                              ? ` · ${Number(s.poolSharePercent).toFixed(2)}%`
                              : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <StatusLabel status={s.status} />
                          <span className="text-xs font-mono tabular-nums text-ink-3">
                            Day {s.verificationDay}/7
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-[12px] border border-line bg-inset text-xs min-w-0">
                        <div className="min-w-0">
                          <p className="text-[11px] text-ink-4">Tracked Views</p>
                          <p className="mt-0.5 font-mono tabular-nums text-ink-2 break-words">
                            {formatNumber(s.currentTrackedViews)}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] text-ink-4">Final Views</p>
                          <p className="mt-0.5 font-mono tabular-nums text-ink break-words">
                            {s.finalEligibleViews > 0 ? formatNumber(s.finalEligibleViews) : '—'}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] text-ink-4">Earnings</p>
                          <p className="mt-0.5 font-mono tabular-nums font-medium text-accent-aqua break-words">
                            {Number(s.calculatedEarnings) > 0
                              ? formatCurrency(s.calculatedEarnings, s.currency)
                              : s.campaignType === 'pool' && s.status === 'verified'
                                ? 'Awaiting Pool'
                                : 'Pending'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => setExpandedSubId(isOpen ? null : s.id)}
                          className="px-3.5 py-1.5 text-xs ref-btn-outline inline-flex items-center gap-1.5 font-medium"
                        >
                          {isOpen ? 'Hide Audit Log' : 'View Audit Log'}
                          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="bg-inset border-t border-line p-4 sm:p-5 space-y-4 min-w-0">
                        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 min-w-0">
                          {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                            const snap = s.snapshots.find((x) => x.dayNumber === d);
                            const reached = d <= s.verificationDay;
                            return (
                              <div key={d} className="space-y-1.5 min-w-0">
                                <div
                                  className={`h-1 rounded-full ${
                                    snap?.suspiciousFlag
                                      ? 'bg-danger'
                                      : reached
                                        ? 'bg-gradient-to-r from-[#2563EB] via-[#38BDF8] to-[#22D3EE]'
                                        : 'bg-subtle-hover'
                                  }`}
                                />
                                <p className="text-[10px] font-mono text-ink-4 tabular-nums">D{d}</p>
                              </div>
                            );
                          })}
                        </div>

                        {s.fraudReason && (
                          <p className="text-xs text-danger break-words">Fraud review note: {s.fraudReason}</p>
                        )}
                        {s.reviewNotes && (
                          <p className="text-xs text-ink-3 break-words">Admin note: {s.reviewNotes}</p>
                        )}

                        {s.snapshots.length === 0 ? (
                          <p className="text-xs text-ink-4">
                            Awaiting Day 1 manual checkpoint from TESRACT Operations.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 min-w-0">
                            {s.snapshots.map((snap) => (
                              <div
                                key={snap.id}
                                className={`p-3 rounded-[14px] border text-xs min-w-0 ${
                                  snap.suspiciousFlag
                                    ? 'border-danger-border bg-danger-bg'
                                    : 'border-line bg-surface'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-1 font-mono">
                                  <span className={snap.suspiciousFlag ? 'text-danger' : 'text-accent-aqua'}>
                                    Day {snap.dayNumber}
                                  </span>
                                  <span className="text-ink-4 text-[10px]">{formatDate(snap.recordedAt)}</span>
                                </div>
                                <p className="mt-1.5 text-sm font-mono font-medium text-ink tabular-nums">
                                  {formatNumber(snap.recordedViews)}
                                </p>
                                <p className="text-ink-4 font-mono text-[11px]">
                                  +{formatNumber(snap.deltaViews)} delta
                                </p>
                                {snap.verifierNote && (
                                  <p className="mt-1 text-ink-3 leading-snug break-words">{snap.verifierNote}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* WALLET & WITHDRAWALS */}
      {tab === 'wallet' && (
        <div className="space-y-7">
          <PageHeader
            eyebrow="Settlement"
            title="Wallet & Withdrawals"
            description="Request manual payouts via UPI or Indian Bank Transfer once verified earnings meet minimums."
          />

          {loading || !walletData ? (
            <TableSkeleton rows={5} />
          ) : (
            <>
              <MetricLedger
                items={[
                  {
                    label: 'Available (INR)',
                    value: formatCurrency(walletData.walletInr.availableBalance, 'INR'),
                    hint: `Held ${formatCurrency(walletData.walletInr.heldInWithdrawals, 'INR')}`,
                    accent: true,
                  },
                  {
                    label: 'Total Paid (INR)',
                    value: formatCurrency(walletData.walletInr.totalWithdrawn, 'INR'),
                    hint: `Minimum ${formatCurrency(walletData.minWithdrawalInr, 'INR')}`,
                  },
                  {
                    label: 'Available (USD)',
                    value: formatCurrency(walletData.walletUsd.availableBalance, 'USD'),
                    hint: `Held ${formatCurrency(walletData.walletUsd.heldInWithdrawals, 'USD')}`,
                  },
                  {
                    label: 'Total Paid (USD)',
                    value: formatCurrency(walletData.walletUsd.totalWithdrawn, 'USD'),
                    hint: `Minimum ${formatCurrency(walletData.minWithdrawalUsd, 'USD')}`,
                  },
                ]}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form
                  onSubmit={handleWithdrawal}
                  className="lg:col-span-5 ref-card p-6 space-y-4"
                >
                  <h3 className="text-sm font-medium text-ink pb-3 border-b border-line">
                    Request Withdrawal
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-xs text-ink-3">Currency</span>
                      <select
                        value={wCurrency}
                        onChange={(e) => setWCurrency(e.target.value as 'INR' | 'USD')}
                        className="ts-input mt-1.5"
                      >
                        <option value="INR">INR (₹)</option>
                        <option value="USD">USD ($)</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-xs text-ink-3">Amount</span>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        required
                        value={wAmount}
                        onChange={(e) => setWAmount(e.target.value)}
                        placeholder={wCurrency === 'INR' ? String(walletData.minWithdrawalInr) : String(walletData.minWithdrawalUsd)}
                        className="ts-input mt-1.5 font-mono tabular-nums"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 rounded-full border border-line-strong bg-canvas p-1">
                    <button
                      type="button"
                      onClick={() => setWMethod('upi')}
                      className={`py-2 text-xs font-medium rounded-full transition-colors ${
                        wMethod === 'upi' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      UPI
                    </button>
                    <button
                      type="button"
                      onClick={() => setWMethod('bank_transfer')}
                      className={`py-2 text-xs font-medium rounded-full transition-colors ${
                        wMethod === 'bank_transfer' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      Bank Transfer
                    </button>
                  </div>
                  {wMethod === 'upi' ? (
                    <label className="block">
                      <span className="text-xs text-ink-3">UPI ID</span>
                      <input
                        type="text"
                        required
                        value={wUpi}
                        onChange={(e) => setWUpi(e.target.value)}
                        placeholder="handle@okaxis"
                        className="ts-input mt-1.5 font-mono"
                      />
                    </label>
                  ) : (
                    <div className="space-y-3">
                      <input
                        type="text"
                        required
                        value={wAccName}
                        onChange={(e) => setWAccName(e.target.value)}
                        placeholder="Account holder name"
                        className="ts-input"
                      />
                      <input
                        type="text"
                        required
                        value={wAccNum}
                        onChange={(e) => setWAccNum(e.target.value)}
                        placeholder="Account number"
                        className="ts-input font-mono"
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={wIfsc}
                          onChange={(e) => setWIfsc(e.target.value.toUpperCase())}
                          placeholder="IFSC Code"
                          className="ts-input font-mono"
                        />
                        <input
                          type="text"
                          value={wBankName}
                          onChange={(e) => setWBankName(e.target.value)}
                          placeholder="Bank name"
                          className="ts-input"
                        />
                      </div>
                    </div>
                  )}
                  {wError && <ErrorInline message={wError} />}
                  <button
                    type="submit"
                    disabled={wSaving}
                    className="w-full py-3 text-sm ref-btn-primary"
                  >
                    {wSaving ? 'Submitting...' : 'Submit Withdrawal Request'}
                  </button>
                </form>

                <div className="lg:col-span-7 space-y-6">
                  <section className="space-y-3">
                    <h3 className="text-sm font-medium text-ink px-1">Withdrawal Requests</h3>
                    {walletData.withdrawals.length === 0 ? (
                      <EmptyState title="No withdrawals yet" description="Requested payouts and UTR confirmations will appear here." />
                    ) : (
                      <div className="space-y-2.5 min-w-0">
                        {walletData.withdrawals.map((w) => (
                          <article key={w.id} className="ref-card p-3.5 space-y-2 text-xs min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-ink-3">
                                #{w.id} · <span className="font-sans text-ink-2">{w.payoutMethod === 'upi' ? 'UPI' : 'Bank'}</span>
                              </span>
                              <StatusLabel status={w.status} />
                            </div>
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="text-sm font-mono font-medium tabular-nums text-ink">
                                {formatCurrency(w.amount, w.currency)}
                              </span>
                              <span className="text-[11px] font-mono text-ink-4">
                                {formatDate(w.createdAt)}
                              </span>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="space-y-3">
                    <h3 className="text-sm font-medium text-ink px-1">Transaction Ledger</h3>
                    {walletData.transactions.length === 0 ? (
                      <EmptyState title="No ledger activity" description="Finalized clip credits and withdrawal holds will log immutably here." />
                    ) : (
                      <div className="space-y-2.5 min-w-0">
                        {walletData.transactions.map((t) => (
                          <article key={t.id} className="ref-card p-3.5 space-y-2 text-xs min-w-0">
                            <div className="min-w-0">
                              <p className="font-medium text-ink break-words">{t.referenceNote || t.txType}</p>
                              <p className="text-[11px] text-ink-4 mt-0.5 break-words">
                                {t.txType.replace(/_/g, ' ')} · {formatDate(t.createdAt)}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2 border-t border-line-soft">
                              <span
                                className={`font-mono tabular-nums font-medium ${
                                  Number(t.amount) > 0
                                    ? 'text-accent-aqua'
                                    : Number(t.amount) < 0
                                      ? 'text-danger'
                                      : 'text-ink-3'
                                }`}
                              >
                                {Number(t.amount) > 0 ? '+' : ''}
                                {formatCurrency(t.amount, t.currency)}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-ink-3">
                                Balance {formatCurrency(t.balanceAfter, t.currency)}
                              </span>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* SOCIAL ACCOUNTS */}
      {tab === 'socials' && (
        <div className="space-y-6 max-w-3xl">
          <PageHeader
            eyebrow="Distribution Channels"
            title="Social Accounts"
            description="Link the channels where you publish clips so TESRACT can attribute submissions accurately."
          />
          <form onSubmit={handleAddSocial} className="ref-card p-6 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <label className="block">
              <span className="text-xs text-ink-3">Platform</span>
              <select
                value={saPlatform}
                onChange={(e) => setSaPlatform(e.target.value as any)}
                className="ts-input mt-1.5"
              >
                <option value="instagram">Instagram</option>
                <option value="youtube">YouTube</option>
                <option value="tiktok">TikTok</option>
                <option value="x">X</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-ink-3">Handle</span>
              <input
                type="text"
                required
                value={saHandle}
                onChange={(e) => setSaHandle(e.target.value)}
                placeholder="@yourhandle"
                className="ts-input mt-1.5"
              />
            </label>
            <label className="block">
              <span className="text-xs text-ink-3">Profile URL</span>
              <input
                type="url"
                required
                value={saUrl}
                onChange={(e) => setSaUrl(e.target.value)}
                placeholder="https://"
                className="ts-input mt-1.5"
              />
            </label>
            <button
              type="submit"
              className="py-2.5 px-4 text-xs ref-btn-primary inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Add Account
            </button>
          </form>

          {socials.length === 0 ? (
            <EmptyState title="No social accounts linked" description="Add at least one Instagram, YouTube, TikTok, or X handle." />
          ) : (
            <div className="ref-card divide-y divide-line-soft overflow-hidden">
              {socials.map((sa) => (
                <div key={sa.id} className="px-5 py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">
                      {sa.handle}{' '}
                      <span className="text-xs font-normal text-ink-4">
                        · {PLATFORM_LABELS[sa.platform] ?? sa.platform}
                      </span>
                    </p>
                    <a
                      href={sa.profileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-accent-blue hover:text-accent-aqua hover:underline truncate block"
                    >
                      {sa.profileUrl}
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteSocial(sa.id)}
                    aria-label="Remove account"
                    className="p-2 rounded-full text-ink-4 hover:text-danger hover:bg-danger-bg transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Identical Campaign Detail Popup (with grouped materials card + submit unlocked after joining) */}
      <CampaignDetailModal
        campaign={selectedCampaign}
        usdToInrRate={usdToInrRate}
        open={Boolean(selectedCampaign) && !campaignDetailLoading}
        onClose={() => setSelectedCampaign(null)}
        onRequireLogin={() => {}}
        closeOnJoin={false}
        downloadedLinks={downloadedLinks}
        onAccessAsset={(asset) => {
          if (!selectedCampaign) return;
          const isDirectExternal =
            asset.assetType === 'external_link' && Boolean(downloadedLinks[asset.id] || asset.externalUrl);
          handleAssetAccess(selectedCampaign.id, asset, isDirectExternal);
        }}
        onJoined={async (campaignId) => {
          await openCampaignDetail(campaignId);
          await loadAll();
        }}
        joinedContent={
          selectedCampaign ? (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const id = selectedCampaign.id;
                  const plats = selectedCampaign.allowedPlatforms;
                  setSelectedCampaign(null);
                  openSubmitClipModal(id, plats);
                }}
                className="px-6 py-2.5 text-xs ref-btn-primary"
              >
                Submit Published Clip URL
              </button>
            </div>
          ) : null
        }
      />

      {/* Submit Clip Modal */}
      <ModalShell
        open={submitModalOpen}
        onClose={() => setSubmitModalOpen(false)}
        title="Submit Published Video URL"
        subtitle="Clips enter a 7-day manual verification window before eligible views are finalized."
      >
        <form onSubmit={handleSubmitClip} className="space-y-4">
          <label className="block">
            <span className="text-xs text-ink-3">Joined Campaign *</span>
            <select
              required
              value={subCampaignId}
              onChange={(e) => setSubCampaignId(Number(e.target.value))}
              className="ts-input mt-1.5"
            >
              <option value="">Select campaign...</option>
              {(overview?.joinedCampaigns ?? []).map((c: any) => (
                <option key={c.campaignId} value={c.campaignId}>
                  {c.title} ({formatCurrency(c.cpmRate, c.currency)} CPM)
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs text-ink-3">Platform *</span>
              <select
                value={subPlatform}
                onChange={(e) => setSubPlatform(e.target.value as any)}
                className="ts-input mt-1.5"
              >
                <option value="instagram">Instagram Reels</option>
                <option value="youtube">YouTube Shorts</option>
                <option value="tiktok">TikTok</option>
                <option value="x">X (Twitter)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-ink-3">Linked Social Account</span>
              <select
                value={subSocialId}
                onChange={(e) => setSubSocialId(e.target.value)}
                className="ts-input mt-1.5"
              >
                <option value="">Optional</option>
                {socials.map((sa) => (
                  <option key={sa.id} value={sa.id}>
                    {sa.handle} ({sa.platform})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-xs text-ink-3">Published Video URL *</span>
            <input
              type="url"
              required
              value={subUrl}
              onChange={(e) => setSubUrl(e.target.value)}
              placeholder="https://www.instagram.com/reel/..."
              className="ts-input mt-1.5"
            />
          </label>
          <label className="block">
            <span className="text-xs text-ink-3">Clip Title / Hook *</span>
            <input
              type="text"
              required
              value={subTitle}
              onChange={(e) => setSubTitle(e.target.value)}
              placeholder="e.g., Founder explains unit economics in 45s"
              className="ts-input mt-1.5"
            />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs text-ink-3">Publish Date *</span>
              <input
                type="date"
                required
                value={subDate}
                onChange={(e) => setSubDate(e.target.value)}
                className="ts-input mt-1.5 font-mono"
              />
            </label>
            <label className="block">
              <span className="text-xs text-ink-3">Current Self-Reported Views</span>
              <input
                type="number"
                min="0"
                value={subViews}
                onChange={(e) => setSubViews(e.target.value)}
                className="ts-input mt-1.5 font-mono tabular-nums"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-xs text-ink-3">Caption / Notes</span>
            <textarea
              rows={2}
              value={subNotes}
              onChange={(e) => setSubNotes(e.target.value)}
              className="ts-input mt-1.5"
            />
          </label>
          {subError && <ErrorInline message={subError} />}
          <button
            type="submit"
            disabled={subSaving}
            className="w-full py-3 text-sm ref-btn-primary"
          >
            {subSaving ? 'Submitting...' : 'Submit for Verification'}
          </button>
        </form>
      </ModalShell>
    </div>
  );
}
