import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Flag,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  STATUS_LABELS,
  POOL_METHOD_LABELS,
  calculateViewTypeEarnings,
  exportToCsv,
  formatCompactNumber,
  formatCurrency,
  formatDate,
  formatNumber,
  formatViewRateUnit,
  getAllowedWithdrawalActions,
  isSafeHttpUrl,
  type CampaignType,
  type PoolRewardTier,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { AdminCampaignDetailPage } from './AdminCampaignDetailPage.tsx';
import { AdminBrandDetailPage } from './AdminBrandDetailPage.tsx';
import { AdminClipperDetailPage } from './AdminClipperDetailPage.tsx';
import { AdminPublicWebsiteView } from './AdminPublicWebsiteView.tsx';
import {
  AdminAssetsView,
  AdminLedgerView,
  AdminReportsView,
  ConfirmActionModal,
  PaginationBar,
  PlatformActivityView,
} from './AdminSubViews.tsx';
import { FraudReviewView } from './FraudReviewView.tsx';
import { useAuth } from './AuthContext.tsx';
import { NotificationsView, SupportView } from './SharedWorkspaceViews.tsx';
import {
  EmptyState,
  ErrorInline,
  MetricLedger,
  ModalShell,
  PageHeader,
  StatusLabel,
  TableSkeleton,
} from './UiPrimitives.tsx';

export type AdminTab =
  | 'overview'
  | 'activity'
  | 'campaign-approvals'
  | 'campaigns'
  | 'brands'
  | 'clippers'
  | 'assets'
  | 'submissions'
  | 'fraud'
  | 'withdrawals'
  | 'pool-payouts'
  | 'payments'
  | 'ledger'
  | 'reports'
  | 'audit-logs'
  | 'support'
  | 'faqs'
  | 'admins'
  | 'notifications'
  | 'public-website'
  | 'platform-settings';

const DEFAULT_PAGE_SIZE = 12;

export function AdminWorkspace({
  tab,
  setTab,
}: {
  tab: AdminTab;
  setTab: (t: AdminTab) => void;
}) {
  const { profile, showToast, refreshProfile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Core database-backed state
  const [overview, setOverview] = useState<{ stats: Record<string, number>; recentLogs: any[] } | null>(null);
  const [activity, setActivity] = useState<{ registrations: any[] } | null>(null);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [assetsList, setAssetsList] = useState<any[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [ledger, setLedger] = useState<{
    transactions: any[];
    summary: {
      INR: { credited: number; holds: number; refunded: number; adjustments: number; netBalance: number };
      USD: { credited: number; holds: number; refunded: number; adjustments: number; netBalance: number };
    };
  } | null>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [faqsList, setFaqsList] = useState<any[]>([]);

  // Sub-views & workbench selection
  const [campaignViewMode, setCampaignViewMode] = useState<'campaigns' | 'enrollments'>('campaigns');
  const [approvalQueueFilter, setApprovalQueueFilter] = useState<'all_pending' | 'pending_approval' | 'payment_review' | 'delete_requested'>('all_pending');
  const [subFilter, setSubFilter] = useState('all');
  const [subSearch, setSubSearch] = useState('');
  const [selectedSubId, setSelectedSubId] = useState<number | null>(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState<number | null>(null);
  const [selectedBrandId, setSelectedBrandId] = useState<number | null>(null);
  const [selectedClipperId, setSelectedClipperId] = useState<number | null>(null);

  // Search, filters, sorting, pagination
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [userSort, setUserSort] = useState<'newest' | 'name' | 'balance_inr'>('newest');
  const [userPage, setUserPage] = useState(1);

  const [campSearch, setCampSearch] = useState('');
  const [campStatusFilter, setCampStatusFilter] = useState('all');
  const [campTypeFilter, setCampTypeFilter] = useState<'all' | 'view_pay' | 'pool'>('all');
  const [campSort, setCampSort] = useState<'newest' | 'budget_desc' | 'spent_desc'>('newest');
  const [campPage, setCampPage] = useState(1);

  const [appSearch, setAppSearch] = useState('');
  const [appPage, setAppPage] = useState(1);

  const [withdrawalFilter, setWithdrawalFilter] = useState('all');
  const [withdrawalSearch, setWithdrawalSearch] = useState('');
  const [withdrawalSort, setWithdrawalSort] = useState<'newest' | 'amount_desc'>('newest');
  const [withdrawalPage, setWithdrawalPage] = useState(1);

  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentCurrencyFilter, setPaymentCurrencyFilter] = useState<'all' | 'INR' | 'USD'>('all');
  const [paymentSort, setPaymentSort] = useState<'newest' | 'amount_desc'>('newest');
  const [paymentPage, setPaymentPage] = useState(1);

  const [logSearch, setLogSearch] = useState('');
  const [logEntityFilter, setLogEntityFilter] = useState('all');
  const [logPage, setLogPage] = useState(1);

  const [faqSearch, setFaqSearch] = useState('');

  // Platform settings
  const [settingsForm, setSettingsForm] = useState({
    usdToInrRate: '84',
    verificationWindowDays: '7',
    minWithdrawalInr: '500',
    minWithdrawalUsd: '10',
    allowBrandRegistration: true,
    allowClipperRegistration: true,
    platformAnnouncement: '',
    supportEmail: 'ops@tesract.in',
  });
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  // Verification workbench forms
  const [snapDay, setSnapDay] = useState('1');
  const [snapViews, setSnapViews] = useState('');
  const [snapProof, setSnapProof] = useState('');
  const [snapNote, setSnapNote] = useState('');
  const [snapFlag, setSnapFlag] = useState(false);
  const [finalViews, setFinalViews] = useState('');
  const [finalNote, setFinalNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState('');

  // Detail & action modals
  const [detailUser, setDetailUser] = useState<any | null>(null);
  const [adjustUser, setAdjustUser] = useState<any | null>(null);
  const [adjCurrency, setAdjCurrency] = useState<'INR' | 'USD'>('INR');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjNote, setAdjNote] = useState('');

  const [payWithdrawal, setPayWithdrawal] = useState<any | null>(null);
  const [utrRef, setUtrRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [detailPayment, setDetailPayment] = useState<any | null>(null);
  const [detailLog, setDetailLog] = useState<any | null>(null);

  // Payment Type Review Modal
  const [reviewCampaign, setReviewCampaign] = useState<any | null>(null);
  const [revType, setRevType] = useState<CampaignType>('view_pay');
  const [revUnit, setRevUnit] = useState('1000');
  const [revRate, setRevRate] = useState('100');
  const [revMinViews, setRevMinViews] = useState('0');
  const [revMaxClip, setRevMaxClip] = useState('');
  const [revPoolMethod, setRevPoolMethod] = useState<'proportional' | 'rank_based'>('proportional');
  const [revPoolCap, setRevPoolCap] = useState('');
  const [revPoolMinViews, setRevPoolMinViews] = useState('0');
  const [revTiers, setRevTiers] = useState<PoolRewardTier[]>([
    { rank: 1, label: '1st Place', amount: 1000 },
    { rank: 2, label: '2nd Place', amount: 500 },
  ]);
  const [revNote, setRevNote] = useState('');

  // Pool Distribution Modal
  const [poolModal, setPoolModal] = useState<{
    campaign: any;
    preview: any;
    readiness?: {
      allowed: boolean;
      pendingCount: number;
      flaggedCount?: number;
      reason?: string;
    };
  } | null>(null);
  const [poolBusy, setPoolBusy] = useState(false);

  // Campaign Delete Approval Modal
  const [deleteCampaignTarget, setDeleteCampaignTarget] = useState<any | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Campaign Rejection Modal (mandatory reason)
  const [rejectCampaignTarget, setRejectCampaignTarget] = useState<any | null>(null);
  const [rejectCampaignReason, setRejectCampaignReason] = useState('');
  const [rejectCampaignBusy, setRejectCampaignBusy] = useState(false);

  // User Role Change Modal
  const [roleTarget, setRoleTarget] = useState<any | null>(null);
  const [nextRole, setNextRole] = useState<'admin' | 'brand' | 'clipper'>('clipper');
  const [roleBusy, setRoleBusy] = useState(false);

  // FAQ CMS Modal
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<any | null>(null);
  const [faqForm, setFaqForm] = useState({
    groupName: 'General',
    question: '',
    answer: '',
    sortOrder: '0',
    published: true,
  });
  const [faqBusy, setFaqBusy] = useState(false);
  const [faqError, setFaqError] = useState('');

  // Generic Confirmation Dialog for destructive / financial actions
  const [confirmState, setConfirmState] = useState<{
    title: string;
    subtitle?: string;
    description: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Reset pagination when switching tabs
  useEffect(() => {
    setUserPage(1);
    setCampPage(1);
    setAppPage(1);
    setWithdrawalPage(1);
    setPaymentPage(1);
    setLogPage(1);
    setActionError('');
    setLoadError('');
    setSelectedCampaignId(null);
    setSelectedBrandId(null);
    setSelectedClipperId(null);
  }, [tab]);

  const load = async () => {
    setLoading(true);
    setLoadError('');
    setActionError('');
    try {
      if (tab === 'overview') {
        const res = await authFetch('/api/admin/overview');
        if (!res.ok) throw new Error('Failed to load overview metrics.');
        setOverview(await res.json());
      } else if (tab === 'activity') {
        const res = await authFetch('/api/admin/activity');
        if (!res.ok) throw new Error('Failed to load platform activity.');
        setActivity(await res.json());
      } else if (tab === 'brands' || tab === 'clippers' || tab === 'admins') {
        const role = tab === 'brands' ? 'brand' : tab === 'clippers' ? 'clipper' : 'admin';
        const res = await authFetch(`/api/admin/users?role=${role}`);
        if (!res.ok) throw new Error('Failed to load accounts.');
        setUsersList((await res.json()).users ?? []);
      } else if (tab === 'campaign-approvals' || tab === 'campaigns' || tab === 'pool-payouts') {
        const [cRes, aRes] = await Promise.all([
          authFetch('/api/admin/campaigns'),
          tab === 'campaigns' ? authFetch('/api/admin/applications') : Promise.resolve(null),
        ]);
        if (!cRes.ok) throw new Error('Failed to load campaigns.');
        setCampaigns((await cRes.json()).campaigns ?? []);
        if (aRes && aRes.ok) {
          setApplications((await aRes.json()).applications ?? []);
        }
      } else if (tab === 'assets') {
        const res = await authFetch('/api/admin/assets');
        if (!res.ok) throw new Error('Failed to load campaign assets.');
        setAssetsList((await res.json()).assets ?? []);
      } else if (tab === 'faqs') {
        const res = await authFetch('/api/admin/faqs');
        if (!res.ok) throw new Error('Failed to load FAQs.');
        setFaqsList((await res.json()).faqs ?? []);
      } else if (tab === 'submissions' || tab === 'fraud') {
        const filter = tab === 'fraud' ? 'flagged' : subFilter;
        const res = await authFetch(`/api/admin/submissions?status=${filter}`);
        if (!res.ok) throw new Error('Failed to load submissions.');
        const list = (await res.json()).submissions ?? [];
        setSubmissions(list);
        if (list.length > 0 && !list.some((x: any) => x.id === selectedSubId)) {
          setSelectedSubId(list[0].id);
          setFinalViews(String(list[0].currentTrackedViews || list[0].reportedViews || 0));
          setSnapDay(String(Math.min(7, (list[0].verificationDay || 0) + 1)));
        }
      } else if (tab === 'withdrawals') {
        const res = await authFetch('/api/admin/withdrawals');
        if (!res.ok) throw new Error('Failed to load withdrawal requests.');
        setWithdrawals((await res.json()).withdrawals ?? []);
      } else if (tab === 'payments') {
        const res = await authFetch('/api/admin/payments');
        if (!res.ok) throw new Error('Failed to load payment records.');
        setPayments((await res.json()).payments ?? []);
      } else if (tab === 'ledger') {
        const res = await authFetch('/api/admin/ledger');
        if (!res.ok) throw new Error('Failed to load financial ledger.');
        setLedger(await res.json());
      } else if (tab === 'reports') {
        const [pRes, oRes, cRes, lRes] = await Promise.all([
          authFetch('/api/admin/payments'),
          authFetch('/api/admin/overview'),
          authFetch('/api/admin/campaigns'),
          authFetch('/api/admin/ledger'),
        ]);
        if (!oRes.ok) throw new Error('Failed to load reports data.');
        setOverview(await oRes.json());
        if (pRes.ok) setPayments((await pRes.json()).payments ?? []);
        if (cRes.ok) setCampaigns((await cRes.json()).campaigns ?? []);
        if (lRes.ok) setLedger(await lRes.json());
      } else if (tab === 'audit-logs') {
        const res = await authFetch('/api/admin/audit-logs');
        if (!res.ok) throw new Error('Failed to load audit logs.');
        setLogs((await res.json()).logs ?? []);
      } else if (tab === 'platform-settings') {
        const res = await authFetch('/api/admin/settings');
        if (!res.ok) throw new Error('Failed to load platform settings.');
        const s = (await res.json()).settings;
        if (s) {
          setSettingsForm({
            usdToInrRate: String(s.usdToInrRate),
            verificationWindowDays: String(s.verificationWindowDays),
            minWithdrawalInr: String(Number(s.minWithdrawalInr)),
            minWithdrawalUsd: String(Number(s.minWithdrawalUsd)),
            allowBrandRegistration: Boolean(s.allowBrandRegistration),
            allowClipperRegistration: Boolean(s.allowClipperRegistration),
            platformAnnouncement: s.platformAnnouncement ?? '',
            supportEmail: s.supportEmail ?? 'ops@tesract.in',
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load admin console data.';
      setLoadError(msg);
      showToast('error', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab !== 'notifications' && tab !== 'support' && tab !== 'public-website') {
      load();
    }
  }, [tab, subFilter]);

  async function runConfirmed() {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  async function decideCampaign(id: number, status: string, featured?: boolean, reviewNotes?: string): Promise<boolean> {
    const res = await authFetch(`/api/admin/campaigns/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        status,
        ...(featured !== undefined ? { featured } : {}),
        ...(reviewNotes ? { reviewNotes } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Could not update campaign.');
      return false;
    }
    showToast('success', `Campaign updated to ${STATUS_LABELS[status] ?? status}.`);
    await load();
    return true;
  }

  function openCampaignDetail(c: { id: number }) {
    setSelectedBrandId(null);
    setSelectedClipperId(null);
    setSelectedCampaignId(c.id);
  }

  function openBrandProfile(brandId: number) {
    setSelectedCampaignId(null);
    setSelectedClipperId(null);
    setSelectedBrandId(brandId);
  }

  function openClipperProfile(clipperId: number) {
    setSelectedCampaignId(null);
    setSelectedBrandId(null);
    setSelectedClipperId(clipperId);
  }

  async function handleConfirmRejectCampaign(e: FormEvent) {
    e.preventDefault();
    if (!rejectCampaignTarget || rejectCampaignBusy) return;
    if (rejectCampaignReason.trim().length < 3) {
      showToast('error', 'Please enter a rejection reason (at least 3 characters).');
      return;
    }
    setRejectCampaignBusy(true);
    try {
      const ok = await decideCampaign(
        rejectCampaignTarget.id,
        'rejected',
        undefined,
        rejectCampaignReason.trim(),
      );
      if (ok) {
        setRejectCampaignTarget(null);
        setRejectCampaignReason('');
      }
    } finally {
      setRejectCampaignBusy(false);
    }
  }

  async function handleSaveUserRole(e: FormEvent) {
    e.preventDefault();
    if (!roleTarget) return;
    setRoleBusy(true);
    try {
      const res = await authFetch(`/api/admin/users/${roleTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not update user role.');
        return;
      }
      showToast('success', `Role updated to ${nextRole}.`);
      setRoleTarget(null);
      await load();
    } finally {
      setRoleBusy(false);
    }
  }

  function requestToggleUserStatus(u: any) {
    const next = u.status === 'active' ? 'suspended' : 'active';
    setConfirmState({
      title: next === 'suspended' ? 'Suspend Account' : 'Reactivate Account',
      subtitle: `${u.displayName || 'User'} (${u.email})`,
      description:
        next === 'suspended'
          ? 'Suspending this account immediately blocks platform access until reactivated. This action is recorded in Audit Logs.'
          : 'Reactivating restores normal workspace access for this account.',
      confirmLabel: next === 'suspended' ? 'Suspend Account' : 'Reactivate Account',
      danger: next === 'suspended',
      onConfirm: async () => {
        const res = await authFetch(`/api/admin/users/${u.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: next }),
        });
        if (res.ok) {
          showToast('success', `User marked ${next}.`);
          if (detailUser?.id === u.id) setDetailUser({ ...detailUser, status: next });
          await load();
        } else {
          const data = await res.json().catch(() => ({}));
          showToast('error', data.error || 'Could not update user status.');
        }
      },
    });
  }

  async function handleWalletAdjust(e: FormEvent) {
    e.preventDefault();
    if (!adjustUser) return;
    const res = await authFetch('/api/admin/wallet/adjust', {
      method: 'POST',
      body: JSON.stringify({
        userId: adjustUser.id,
        currency: adjCurrency,
        amount: Number(adjAmount),
        referenceNote: adjNote,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Adjustment failed.');
      return;
    }
    setAdjustUser(null);
    setAdjAmount('');
    setAdjNote('');
    showToast('success', 'Wallet adjustment recorded in ledger.');
    await load();
  }

  async function handleAddSnapshot(e: FormEvent) {
    e.preventDefault();
    if (!selectedSub) return;
    setActionError('');
    const res = await authFetch(`/api/admin/submissions/${selectedSub.id}/snapshots`, {
      method: 'POST',
      body: JSON.stringify({
        dayNumber: Number(snapDay),
        recordedViews: Number(snapViews),
        proofUrl: snapProof,
        verifierNote: snapNote,
        suspiciousFlag: snapFlag,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data.error || 'Failed to add snapshot.';
      setActionError(msg);
      showToast('error', msg);
      return;
    }
    setSnapViews('');
    setSnapProof('');
    setSnapNote('');
    setSnapFlag(false);
    showToast('success', `Day ${snapDay} verification snapshot saved.`);
    await load();
  }

  async function handleFlagToggle(sub: any) {
    const res = await authFetch(`/api/admin/submissions/${sub.id}/flag`, {
      method: 'POST',
      body: JSON.stringify({
        flagged: true,
        reason: snapNote.trim() || finalNote.trim() || 'Flagged during 7-day verification for manual fraud audit',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Failed to flag submission.');
      return;
    }
    showToast('success', 'Submission flagged and sent to Fraud & Risk Review.');
    await load();
  }

  async function handleFinalize() {
    if (!selectedSub) return;
    setActionError('');
    const isPool = selectedSub.campaignType === 'pool';
    setConfirmState({
      title: isPool ? 'Verify Eligible Pool Views' : 'Finalize & Credit Clipper Wallet',
      subtitle: selectedSub.videoTitle,
      description: isPool
        ? `Confirm ${formatNumber(Number(finalViews || 0))} eligible views for Pool Type distribution? Wallet payout happens only when the pool is distributed.`
        : `Confirm ${formatNumber(Number(finalViews || 0))} eligible views? Estimated reward of ${formatCurrency(previewCalc?.finalEarnings ?? 0, selectedSub.currency)} will be credited atomically to the clipper ledger.`,
      confirmLabel: isPool ? 'Confirm Verified Views' : 'Finalize & Credit',
      onConfirm: async () => {
        const res = await authFetch(`/api/admin/submissions/${selectedSub.id}/finalize`, {
          method: 'POST',
          body: JSON.stringify({
            finalEligibleViews: Number(finalViews),
            reviewNotes: finalNote,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setActionError(data.error || 'Finalization failed.');
          showToast('error', data.error || 'Finalization failed.');
          return;
        }
        if (data.mode === 'pool_verified') {
          showToast(
            'success',
            `Verified ${formatNumber(data.submission?.finalEligibleViews ?? 0)} eligible views for Pool Type distribution.`,
          );
        } else {
          showToast(
            'success',
            `Finalized. Credited ${formatCurrency(data.calc?.finalEarnings ?? 0, data.camp?.currency ?? 'INR')} to clipper wallet.`,
          );
        }
        setFinalNote('');
        await load();
      },
    });
  }

  async function handleRejectSub() {
    if (!selectedSub) return;
    if (!rejectReason.trim()) {
      setActionError('Provide a rejection reason first.');
      return;
    }
    setConfirmState({
      title: 'Reject Clip Submission',
      subtitle: selectedSub.videoTitle,
      description: `Reject this submission with reason: "${rejectReason.trim()}"? The clipper will be notified.`,
      confirmLabel: 'Reject Submission',
      danger: true,
      onConfirm: async () => {
        const res = await authFetch(`/api/admin/submissions/${selectedSub.id}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reviewNotes: rejectReason }),
        });
        const data = await res.json();
        if (!res.ok) {
          setActionError(data.error || 'Rejection failed.');
          showToast('error', data.error || 'Rejection failed.');
          return;
        }
        setRejectReason('');
        showToast('success', 'Submission rejected.');
        await load();
      },
    });
  }

  function openPaymentReview(c: any) {
    setReviewCampaign(c);
    setRevType(c.campaignType === 'pool' ? 'pool' : 'view_pay');
    setRevUnit(String(c.viewRateUnit || 1000));
    setRevRate(Number(c.cpmRate || 0) > 0 ? String(Number(c.cpmRate)) : '100');
    setRevMinViews(String(c.minViewsThreshold ?? 0));
    setRevMaxClip(c.maxPayoutPerClip ? String(Number(c.maxPayoutPerClip)) : '');
    setRevPoolMethod(c.poolAllocationMethod === 'rank_based' ? 'rank_based' : 'proportional');
    setRevPoolCap(c.poolIndividualCap ? String(Number(c.poolIndividualCap)) : '');
    setRevPoolMinViews(String(c.poolMinViewsPerClipper ?? 0));
    setRevTiers(
      Array.isArray(c.poolRewardTiers) && c.poolRewardTiers.length > 0
        ? c.poolRewardTiers
        : [
            { rank: 1, label: '1st Place', amount: Math.round(Number(c.totalBudget) * 0.5) },
            { rank: 2, label: '2nd Place', amount: Math.round(Number(c.totalBudget) * 0.3) },
            { rank: 3, label: '3rd Place', amount: Math.round(Number(c.totalBudget) * 0.2) },
          ],
    );
    setRevNote('');
  }

  async function handleRejectDeleteRequest(campaignId: number) {
    const res = await authFetch(`/api/admin/campaigns/${campaignId}/reject-delete`, {
      method: 'POST',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast('error', data.error || 'Could not decline deletion request.');
      return;
    }
    showToast('success', 'Deletion request declined.');
    await load();
  }

  async function handleConfirmDeleteCampaign() {
    if (!deleteCampaignTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const res = await authFetch(`/api/admin/campaigns/${deleteCampaignTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Failed to delete campaign.');
        return;
      }
      if (data.archived) {
        showToast('success', `"${deleteCampaignTarget.title}" safely archived to preserve historical records.`);
      } else {
        showToast('success', `"${deleteCampaignTarget.title}" permanently deleted.`);
      }
      setDeleteCampaignTarget(null);
      await load();
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleConfirmPaymentType(e: FormEvent) {
    e.preventDefault();
    if (!reviewCampaign) return;
    const payload =
      revType === 'view_pay'
        ? {
            campaignType: 'view_pay',
            viewRateUnit: Number(revUnit || 1000),
            cpmRate: Number(revRate),
            minViewsThreshold: Number(revMinViews || 0),
            maxPayoutPerClip: revMaxClip.trim() ? Number(revMaxClip) : null,
            reviewNote: revNote,
          }
        : {
            campaignType: 'pool',
            poolAllocationMethod: revPoolMethod,
            poolRewardTiers: revPoolMethod === 'rank_based' ? revTiers : [],
            poolIndividualCap: revPoolCap.trim() ? Number(revPoolCap) : null,
            poolMinViewsPerClipper: Number(revPoolMinViews || 0),
            reviewNote: revNote,
          };
    const res = await authFetch(`/api/admin/campaigns/${reviewCampaign.id}/confirm-payment-type`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Could not confirm payment type.');
      return;
    }
    setReviewCampaign(null);
    showToast('success', 'Campaign payment type confirmed.');
    await load();
  }

  async function openPoolDistribution(c: any) {
    const res = await authFetch(`/api/admin/campaigns/${c.id}/pool-preview`);
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Could not load pool preview.');
      return;
    }
    setPoolModal(data);
  }

  async function handleExecutePoolDistribution() {
    if (!poolModal) return;
    setPoolBusy(true);
    try {
      const res = await authFetch(`/api/admin/campaigns/${poolModal.campaign.id}/distribute-pool`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Pool distribution failed.');
        return;
      }
      showToast(
        'success',
        `Distributed ${formatCurrency(data.distribution?.totalDistributed ?? 0, data.campaign?.currency ?? 'INR')} across ${data.paidResults?.length ?? 0} clippers.`,
      );
      setPoolModal(null);
      await load();
    } finally {
      setPoolBusy(false);
    }
  }

  function requestWithdrawalAction(w: any, action: 'approve' | 'processing' | 'reject') {
    const labelMap = {
      approve: 'Approve Withdrawal',
      processing: 'Mark Processing',
      reject: 'Reject & Refund Withdrawal',
    };
    const descMap = {
      approve: `Approve withdrawal #${w.id} for ${formatCurrency(w.amount, w.currency)} to ${w.userName}? You can then mark it Processing or confirm paid with a UTR reference.`,
      processing: `Mark withdrawal #${w.id} (${formatCurrency(w.amount, w.currency)}) as currently being transferred via ${w.payoutMethod === 'upi' ? 'UPI' : 'Bank Transfer'}?`,
      reject:
        w.status === 'processing'
          ? `WARNING: This withdrawal is currently marked PROCESSING. Before rejecting and refunding ${formatCurrency(w.amount, w.currency)} to ${w.userName}'s wallet, confirm with your bank/UPI provider that NO money has been sent.`
          : `Reject withdrawal #${w.id} for ${formatCurrency(w.amount, w.currency)}? The full amount will be refunded back to ${w.userName}'s available wallet balance atomically.`,
    };
    setConfirmState({
      title: labelMap[action],
      subtitle: `Withdrawal #${w.id} · ${w.userName}`,
      description: descMap[action],
      confirmLabel: action === 'reject' ? 'Reject & Refund' : labelMap[action],
      danger: action === 'reject',
      onConfirm: async () => {
        const res = await authFetch(`/api/admin/withdrawals/${w.id}/action`, {
          method: 'POST',
          body: JSON.stringify({ action, adminNotes: action === 'reject' ? 'Rejected after review' : '' }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast('error', data.error || 'Action failed.');
          return;
        }
        showToast('success', action === 'reject' ? 'Withdrawal rejected and refunded to wallet.' : `Marked ${action}.`);
        await load();
      },
    });
  }

  async function handleConfirmPayment(e: FormEvent) {
    e.preventDefault();
    if (!payWithdrawal) return;
    const res = await authFetch(`/api/admin/withdrawals/${payWithdrawal.id}/action`, {
      method: 'POST',
      body: JSON.stringify({
        action: 'confirm_paid',
        utrReference: utrRef,
        adminNotes: payNotes,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Could not confirm payment.');
      return;
    }
    setPayWithdrawal(null);
    setUtrRef('');
    setPayNotes('');
    showToast('success', 'Payment confirmed and permanently recorded.');
    await load();
  }

  function openNewFaq() {
    setEditingFaq(null);
    setFaqForm({ groupName: 'General', question: '', answer: '', sortOrder: String(faqsList.length + 1), published: true });
    setFaqError('');
    setFaqModalOpen(true);
  }

  function openEditFaq(faq: any) {
    setEditingFaq(faq);
    setFaqForm({
      groupName: faq.groupName || 'General',
      question: faq.question || '',
      answer: faq.answer || '',
      sortOrder: String(faq.sortOrder ?? 0),
      published: Boolean(faq.published),
    });
    setFaqError('');
    setFaqModalOpen(true);
  }

  async function handleSaveFaq(e: FormEvent) {
    e.preventDefault();
    setFaqError('');
    setFaqBusy(true);
    try {
      const url = editingFaq ? `/api/admin/faqs/${editingFaq.id}` : '/api/admin/faqs';
      const method = editingFaq ? 'PATCH' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify({
          groupName: faqForm.groupName,
          question: faqForm.question,
          answer: faqForm.answer,
          sortOrder: Number(faqForm.sortOrder || 0),
          published: faqForm.published,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFaqError(data.error || 'Could not save FAQ.');
        return;
      }
      setFaqModalOpen(false);
      showToast('success', editingFaq ? 'FAQ updated.' : 'FAQ created.');
      await load();
    } finally {
      setFaqBusy(false);
    }
  }

  async function toggleFaqPublished(faq: any) {
    const res = await authFetch(`/api/admin/faqs/${faq.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ published: !faq.published }),
    });
    if (res.ok) {
      showToast('success', faq.published ? 'FAQ hidden from public site.' : 'FAQ published live.');
      await load();
    } else {
      showToast('error', 'Could not update FAQ visibility.');
    }
  }

  function requestDeleteFaq(faq: any) {
    setConfirmState({
      title: 'Delete FAQ',
      subtitle: faq.groupName,
      description: `Permanently delete "${faq.question}" from the public FAQs page?`,
      confirmLabel: 'Delete FAQ',
      danger: true,
      onConfirm: async () => {
        const res = await authFetch(`/api/admin/faqs/${faq.id}`, { method: 'DELETE' });
        if (res.ok) {
          showToast('success', 'FAQ deleted.');
          await load();
        } else {
          showToast('error', 'Could not delete FAQ.');
        }
      },
    });
  }

  async function saveSettings(e: FormEvent) {
    e.preventDefault();
    setSettingsError('');
    setSettingsSaving(true);
    try {
      const res = await authFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          usdToInrRate: Number(settingsForm.usdToInrRate),
          verificationWindowDays: Number(settingsForm.verificationWindowDays),
          minWithdrawalInr: Number(settingsForm.minWithdrawalInr),
          minWithdrawalUsd: Number(settingsForm.minWithdrawalUsd),
          allowBrandRegistration: settingsForm.allowBrandRegistration,
          allowClipperRegistration: settingsForm.allowClipperRegistration,
          platformAnnouncement: settingsForm.platformAnnouncement,
          supportEmail: settingsForm.supportEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSettingsError(data.error || 'Could not update settings.');
        showToast('error', data.error || 'Could not update settings.');
        return;
      }
      await refreshProfile();
      showToast('success', 'Platform settings updated.');
    } finally {
      setSettingsSaving(false);
    }
  }

  // Derived filtered + sorted + paginated lists
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = usersList.filter((u) => {
      const okStatus = userStatusFilter === 'all' || u.status === userStatusFilter;
      const okQ =
        !q ||
        (u.displayName ?? '').toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.companyName ?? '').toLowerCase().includes(q) ||
        (u.city ?? '').toLowerCase().includes(q);
      return okStatus && okQ;
    });
    return [...list].sort((a, b) => {
      if (userSort === 'name') return (a.displayName || '').localeCompare(b.displayName || '');
      if (userSort === 'balance_inr') return Number(b.balanceInr || 0) - Number(a.balanceInr || 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [usersList, userSearch, userStatusFilter, userSort]);
  const pagedUsers = filteredUsers.slice((userPage - 1) * DEFAULT_PAGE_SIZE, userPage * DEFAULT_PAGE_SIZE);

  const approvalCampaigns = useMemo(() => {
    const q = campSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      const isPending = c.status === 'pending_approval';
      const needsPay = Boolean(c.paymentTypeNeedsReview);
      const wantsDelete = Boolean(c.deletionRequested);
      const inQueue =
        approvalQueueFilter === 'all_pending'
          ? isPending || needsPay || wantsDelete
          : approvalQueueFilter === 'pending_approval'
            ? isPending
            : approvalQueueFilter === 'payment_review'
              ? needsPay
              : wantsDelete;
      const okQ =
        !q ||
        (c.title ?? '').toLowerCase().includes(q) ||
        (c.brandDisplayName ?? '').toLowerCase().includes(q) ||
        (c.category ?? '').toLowerCase().includes(q);
      return inQueue && okQ;
    });
  }, [campaigns, approvalQueueFilter, campSearch]);

  const filteredCampaigns = useMemo(() => {
    const q = campSearch.trim().toLowerCase();
    const list = campaigns.filter((c) => {
      const okStatus =
        campStatusFilter === 'all' ||
        (campStatusFilter === 'delete_requested'
          ? Boolean(c.deletionRequested)
          : c.status === campStatusFilter);
      const okType = campTypeFilter === 'all' || c.campaignType === campTypeFilter;
      const okQ =
        !q ||
        (c.title ?? '').toLowerCase().includes(q) ||
        (c.brandDisplayName ?? '').toLowerCase().includes(q) ||
        (c.category ?? '').toLowerCase().includes(q);
      return okStatus && okType && okQ;
    });
    return [...list].sort((a, b) => {
      if (campSort === 'budget_desc') return Number(b.totalBudget || 0) - Number(a.totalBudget || 0);
      if (campSort === 'spent_desc') return Number(b.spentAmount || 0) - Number(a.spentAmount || 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [campaigns, campSearch, campStatusFilter, campTypeFilter, campSort]);
  const pagedCampaigns = filteredCampaigns.slice((campPage - 1) * DEFAULT_PAGE_SIZE, campPage * DEFAULT_PAGE_SIZE);

  const poolCampaigns = useMemo(() => {
    const q = campSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (c.campaignType !== 'pool') return false;
      return (
        !q ||
        (c.title ?? '').toLowerCase().includes(q) ||
        (c.brandDisplayName ?? '').toLowerCase().includes(q)
      );
    });
  }, [campaigns, campSearch]);

  const filteredApplications = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return applications.filter(
      (a) =>
        !q ||
        (a.clipperName ?? '').toLowerCase().includes(q) ||
        (a.clipperEmail ?? '').toLowerCase().includes(q) ||
        (a.campaignTitle ?? '').toLowerCase().includes(q),
    );
  }, [applications, appSearch]);
  const pagedApplications = filteredApplications.slice((appPage - 1) * DEFAULT_PAGE_SIZE, appPage * DEFAULT_PAGE_SIZE);

  const filteredSubs = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    return submissions.filter(
      (s) =>
        !q ||
        (s.videoTitle ?? '').toLowerCase().includes(q) ||
        (s.clipperName ?? '').toLowerCase().includes(q) ||
        (s.campaignTitle ?? '').toLowerCase().includes(q),
    );
  }, [submissions, subSearch]);
  const selectedSub = filteredSubs.find((s) => s.id === selectedSubId) ?? submissions.find((s) => s.id === selectedSubId) ?? null;

  const filteredWithdrawals = useMemo(() => {
    const q = withdrawalSearch.trim().toLowerCase();
    const list = withdrawals.filter((w) => {
      const okStatus = withdrawalFilter === 'all' || w.status === withdrawalFilter;
      const okQ =
        !q ||
        String(w.id).includes(q) ||
        (w.userName ?? '').toLowerCase().includes(q) ||
        (w.userEmail ?? '').toLowerCase().includes(q) ||
        (w.paymentRecord?.utrReference ?? '').toLowerCase().includes(q);
      return okStatus && okQ;
    });
    return [...list].sort((a, b) => {
      if (withdrawalSort === 'amount_desc') return Number(b.amount || 0) - Number(a.amount || 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [withdrawals, withdrawalFilter, withdrawalSearch, withdrawalSort]);
  const pagedWithdrawals = filteredWithdrawals.slice((withdrawalPage - 1) * DEFAULT_PAGE_SIZE, withdrawalPage * DEFAULT_PAGE_SIZE);

  const filteredPayments = useMemo(() => {
    const q = paymentSearch.trim().toLowerCase();
    const list = payments.filter((p) => {
      const okCur = paymentCurrencyFilter === 'all' || p.currency === paymentCurrencyFilter;
      const okQ =
        !q ||
        (p.utrReference ?? '').toLowerCase().includes(q) ||
        (p.userName ?? '').toLowerCase().includes(q) ||
        (p.userEmail ?? '').toLowerCase().includes(q);
      return okCur && okQ;
    });
    return [...list].sort((a, b) => {
      if (paymentSort === 'amount_desc') return Number(b.paidAmount || 0) - Number(a.paidAmount || 0);
      return new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime();
    });
  }, [payments, paymentSearch, paymentCurrencyFilter, paymentSort]);
  const pagedPayments = filteredPayments.slice((paymentPage - 1) * DEFAULT_PAGE_SIZE, paymentPage * DEFAULT_PAGE_SIZE);

  const logEntityTypes = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs) if (l.entityType) set.add(l.entityType);
    return Array.from(set).sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      const okEntity = logEntityFilter === 'all' || l.entityType === logEntityFilter;
      const okQ =
        !q ||
        (l.action ?? '').toLowerCase().includes(q) ||
        (l.actorEmail ?? '').toLowerCase().includes(q) ||
        (l.entityType ?? '').toLowerCase().includes(q) ||
        String(l.entityId ?? '').includes(q);
      return okEntity && okQ;
    });
  }, [logs, logSearch, logEntityFilter]);
  const pagedLogs = filteredLogs.slice((logPage - 1) * 14, logPage * 14);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return faqsList.filter(
      (f) =>
        !q ||
        (f.question ?? '').toLowerCase().includes(q) ||
        (f.answer ?? '').toLowerCase().includes(q) ||
        (f.groupName ?? '').toLowerCase().includes(q),
    );
  }, [faqsList, faqSearch]);

  // Shared views
  if (tab === 'notifications') return <NotificationsView />;
  if (tab === 'support') return <SupportView isAdmin />;

  const isSelectedPool = selectedSub?.campaignType === 'pool';
  const selectedViewUnit = selectedSub?.viewRateUnit && selectedSub.viewRateUnit > 0 ? selectedSub.viewRateUnit : 1000;
  const previewCalc =
    selectedSub && !isSelectedPool
      ? calculateViewTypeEarnings({
          views: Number(finalViews || 0),
          rewardRate: Number(selectedSub.campaignCpm),
          viewRateUnit: selectedViewUnit,
          minViewsThreshold: Number(selectedSub.minViewsThreshold ?? 0),
          maxPayoutPerClip: selectedSub.maxPayoutPerClip ? Number(selectedSub.maxPayoutPerClip) : null,
          remainingBudget: Math.max(0, Number(selectedSub.campaignBudget) - Number(selectedSub.campaignSpent)),
        })
      : null;

  const renderCampaignCard = (c: any) => {
    const isPool = c.campaignType === 'pool';
    return (
      <article key={c.id} className="ref-card p-4 flex flex-col gap-3 min-w-0">
        <div className="min-w-0 space-y-1">
          <button type="button" onClick={() => openCampaignDetail(c)} className="text-left w-full group">
            <h3 className="text-sm font-medium text-ink group-hover:text-accent-aqua transition-colors leading-snug break-words line-clamp-2">
              {c.title}
            </h3>
          </button>
          <p className="text-[11px] text-ink-4 break-words">
            {c.brandDisplayName} · {c.category} · Submitted {formatDate(c.createdAt)}
          </p>
          <p className="text-[11px] text-ink-4 break-words">
            {c.clipperCount} clippers · {c.submissionCount} clips
          </p>
          {c.paymentTypeNeedsReview && (
            <p className="text-[11px] text-danger break-words">
              Flagged: confirm payment type before payout
            </p>
          )}
          {c.deletionRequested && (
            <p className="text-[11px] text-danger font-medium break-words">
              Deletion requested{c.deletionReason ? `: "${c.deletionReason}"` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <StatusLabel status={c.status} />
            {c.featured && <span className="text-[11px] font-medium text-accent-aqua">Featured</span>}
          </div>
          <span className="font-medium text-ink-2">{isPool ? 'Pool Type' : 'View Type'}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-[12px] border border-line bg-inset text-xs min-w-0">
          <div className="min-w-0">
            <p className="text-[11px] text-ink-4">Rate / Method</p>
            <p className="mt-0.5 font-mono tabular-nums text-accent-aqua break-words">
              {isPool
                ? POOL_METHOD_LABELS[(c.poolAllocationMethod ?? 'unconfigured') as 'proportional' | 'rank_based' | 'unconfigured'] ?? 'Unconfigured'
                : `${formatCurrency(c.cpmRate, c.currency)} / ${formatViewRateUnit(c.viewRateUnit)}`}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-ink-4">Used / Budget</p>
            <p className="mt-0.5 font-mono tabular-nums text-ink-2 break-words">
              {formatCurrency(c.spentAmount, c.currency)} / {formatCurrency(c.totalBudget, c.currency)}
            </p>
          </div>
        </div>

        <div className="mt-auto pt-2.5 border-t border-line-soft flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => openCampaignDetail(c)}
            className="text-accent-blue hover:text-ink transition-colors"
          >
            View Details
          </button>
          {c.poolDistributionStatus !== 'distributed' && (
            <button
              type="button"
              onClick={() => openPaymentReview(c)}
              className={
                c.paymentTypeNeedsReview
                  ? 'text-danger hover:text-ink transition-colors'
                  : 'text-ink-3 hover:text-ink transition-colors'
              }
            >
              {c.paymentTypeNeedsReview ? 'Review Type' : 'Type'}
            </button>
          )}
          {isPool &&
            !c.paymentTypeNeedsReview &&
            c.poolAllocationMethod !== 'unconfigured' &&
            c.poolDistributionStatus !== 'distributed' && (
              <button
                type="button"
                onClick={() => openPoolDistribution(c)}
                className="text-accent-aqua hover:text-ink transition-colors"
              >
                Distribute Pool
              </button>
            )}
          {c.status !== 'published' && c.status !== 'archived' && c.poolDistributionStatus !== 'distributed' && (
            <button
              type="button"
              onClick={() =>
                setConfirmState({
                  title: 'Publish Campaign',
                  subtitle: c.title,
                  description: 'Publish this campaign to the live marketplace so clippers can enroll and submit videos?',
                  confirmLabel: 'Publish Campaign',
                  onConfirm: async () => {
                    await decideCampaign(c.id, 'published');
                  },
                })
              }
              className="text-accent-aqua hover:text-ink transition-colors"
            >
              Publish
            </button>
          )}
          {c.status === 'published' && (
            <button
              type="button"
              onClick={() => decideCampaign(c.id, 'paused')}
              className="text-accent-blue hover:text-ink transition-colors"
            >
              Pause
            </button>
          )}
          {c.status === 'pending_approval' && (
            <button
              type="button"
              onClick={() => {
                setRejectCampaignTarget(c);
                setRejectCampaignReason('');
              }}
              className="text-danger hover:opacity-80 transition-colors"
            >
              Reject
            </button>
          )}
          <button
            type="button"
            onClick={() => decideCampaign(c.id, c.status, !c.featured)}
            className="text-ink-3 hover:text-ink transition-colors"
          >
            {c.featured ? 'Unfeature' : 'Feature'}
          </button>
          {c.deletionRequested ? (
            <>
              <button
                type="button"
                onClick={() => setDeleteCampaignTarget(c)}
                className="text-danger hover:opacity-80 transition-colors font-semibold"
              >
                Approve Delete
              </button>
              <button
                type="button"
                onClick={() => handleRejectDeleteRequest(c.id)}
                className="text-ink-3 hover:text-ink transition-colors"
              >
                Decline Delete
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setDeleteCampaignTarget(c)}
              className="text-danger/80 hover:text-danger transition-colors"
            >
              Delete
            </button>
          )}
        </div>
      </article>
    );
  };

  const detailViewActive =
    selectedCampaignId !== null || selectedBrandId !== null || selectedClipperId !== null;

  return (
    <div className="space-y-7 min-w-0">
      {selectedCampaignId !== null && (
        <AdminCampaignDetailPage
          campaignId={selectedCampaignId}
          onBack={() => {
            setSelectedCampaignId(null);
            load();
          }}
          onOpenBrand={(brandId) => openBrandProfile(brandId)}
          onOpenPaymentReview={(c) => openPaymentReview(c)}
          onDecisionSuccess={load}
          showToast={showToast}
        />
      )}

      {selectedCampaignId === null && selectedBrandId !== null && (
        <AdminBrandDetailPage
          brandId={selectedBrandId}
          onBack={() => {
            setSelectedBrandId(null);
            load();
          }}
          onOpenCampaign={(campaignId) => openCampaignDetail({ id: campaignId })}
          onToggleStatus={(brand) => requestToggleUserStatus(brand)}
          showToast={showToast}
        />
      )}

      {selectedCampaignId === null && selectedBrandId === null && selectedClipperId !== null && (
        <AdminClipperDetailPage
          clipperId={selectedClipperId}
          onBack={() => {
            setSelectedClipperId(null);
            load();
          }}
          onOpenCampaign={(campaignId) => openCampaignDetail({ id: campaignId })}
          onToggleStatus={(clipper) => requestToggleUserStatus(clipper)}
          onAdjustWallet={(clipper) => setAdjustUser(clipper)}
          showToast={showToast}
        />
      )}

      {/* OVERVIEW / DASHBOARD */}
      {!detailViewActive && tab === 'overview' && (
        <>
          <PageHeader
            eyebrow="Overview"
            title="Admin Dashboard"
            description="Platform-wide operational snapshot built from live database records."
            actions={
              <button
                type="button"
                onClick={load}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          {loading || !overview ? (
            <TableSkeleton rows={6} />
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-4">Marketplace Footprint</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 min-w-0">
                  {[
                    {
                      label: 'Total Brands',
                      value: overview.stats.brandsCount ?? 0,
                      onClick: () => setTab('brands'),
                    },
                    {
                      label: 'Total Clippers',
                      value: overview.stats.clippersCount ?? 0,
                      onClick: () => setTab('clippers'),
                    },
                    {
                      label: 'Total Campaigns',
                      value: overview.stats.campaignsCount ?? 0,
                      onClick: () => setTab('campaigns'),
                    },
                    {
                      label: 'Published Campaigns',
                      value: overview.stats.liveCampaigns ?? 0,
                      onClick: () => {
                        setCampStatusFilter('published');
                        setTab('campaigns');
                      },
                    },
                    {
                      label: 'Active Campaigns',
                      value: overview.stats.activeCampaigns ?? 0,
                      onClick: () => {
                        setCampStatusFilter('published');
                        setTab('campaigns');
                      },
                      accent: true,
                    },
                  ].map((m) => (
                    <button
                      key={m.label}
                      type="button"
                      onClick={m.onClick}
                      className={`ref-card p-4 text-left hover:border-accent-aqua/40 transition-colors min-w-0 ${
                        m.accent ? 'ts-metric-accent' : ''
                      }`}
                    >
                      <p className="text-[11px] text-ink-4 break-words">{m.label}</p>
                      <p
                        className={`mt-1.5 text-2xl font-mono font-medium tabular-nums ${
                          m.accent ? 'text-accent-aqua' : 'text-ink'
                        }`}
                      >
                        {m.value}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-4">Pending Operational Queues</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 min-w-0">
                  {[
                    {
                      label: 'Pending Campaign Approvals',
                      value: overview.stats.pendingCampaigns ?? 0,
                      onClick: () => setTab('campaign-approvals'),
                      highlight: (overview.stats.pendingCampaigns ?? 0) > 0,
                    },
                    {
                      label: 'Pending Clip Submissions',
                      value: overview.stats.unverifiedNewSubs ?? 0,
                      onClick: () => {
                        setSubFilter('submitted');
                        setTab('submissions');
                      },
                      highlight: (overview.stats.unverifiedNewSubs ?? 0) > 0,
                    },
                    {
                      label: 'Pending View Verification',
                      value: overview.stats.inVerificationSubs ?? 0,
                      onClick: () => {
                        setSubFilter('in_verification');
                        setTab('submissions');
                      },
                      highlight: (overview.stats.inVerificationSubs ?? 0) > 0,
                    },
                    {
                      label: 'Flagged Submissions',
                      value: overview.stats.flaggedSubs ?? 0,
                      onClick: () => setTab('fraud'),
                      danger: (overview.stats.flaggedSubs ?? 0) > 0,
                    },
                    {
                      label: 'Pending Withdrawals',
                      value: overview.stats.pendingWithdrawals ?? 0,
                      onClick: () => setTab('withdrawals'),
                      highlight: (overview.stats.pendingWithdrawals ?? 0) > 0,
                    },
                  ].map((m) => (
                    <button
                      key={m.label}
                      type="button"
                      onClick={m.onClick}
                      className={`ref-card p-4 text-left transition-colors min-w-0 ${
                        m.danger
                          ? 'border-danger-border bg-danger-bg hover:border-danger'
                          : 'hover:border-accent-aqua/40'
                      }`}
                    >
                      <p className="text-[11px] text-ink-4 break-words">{m.label}</p>
                      <p
                        className={`mt-1.5 text-2xl font-mono font-medium tabular-nums ${
                          m.danger
                            ? 'text-danger'
                            : m.highlight
                              ? 'text-accent-aqua'
                              : 'text-ink'
                        }`}
                      >
                        {m.value}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <section className="ref-card overflow-hidden">
                <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-ink">Recent Activity</h3>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setTab('activity')}
                      className="text-accent-blue hover:text-ink transition-colors"
                    >
                      New Registrations
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('audit-logs')}
                      className="text-accent-aqua hover:text-ink transition-colors"
                    >
                      Audit Logs
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-line-soft">
                  {overview.recentLogs.length === 0 ? (
                    <p className="p-6 text-xs text-ink-4">No recent operational updates recorded yet.</p>
                  ) : (
                    overview.recentLogs.slice(0, 8).map((l) => (
                      <div key={l.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                        <div className="min-w-0 flex-1 break-words">
                          <span className="font-mono text-accent-blue break-all">{l.action}</span>
                          <span className="text-ink-4 break-all"> · {l.actorEmail}</span>
                        </div>
                        <span className="font-mono text-[11px] text-ink-4 shrink-0">
                          {formatDate(l.createdAt)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* PLATFORM ACTIVITY — NEW REGISTRATIONS ONLY */}
      {!detailViewActive && tab === 'activity' && (
        <PlatformActivityView
          registrations={activity?.registrations ?? []}
          loading={loading}
          error={loadError}
          onRefresh={load}
          onOpenBrand={openBrandProfile}
          onOpenClipper={openClipperProfile}
        />
      )}

      {/* CAMPAIGN APPROVALS */}
      {!detailViewActive && tab === 'campaign-approvals' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Marketplace"
            title="Campaign Approvals"
            description="Review new submissions, flagged payment types, and Brand deletion requests before they impact live clippers."
            actions={
              <button
                type="button"
                onClick={load}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="space-y-3">
            <div className="relative max-w-md min-w-0">
              <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
              <input
                type="text"
                value={campSearch}
                onChange={(e) => setCampSearch(e.target.value)}
                placeholder="Search title, brand, or category..."
                className="ts-input pl-10"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'all_pending', label: 'All Needs Action' },
                { key: 'pending_approval', label: 'Pending Approval' },
                { key: 'payment_review', label: 'Payment Type Review' },
                { key: 'delete_requested', label: 'Deletion Requests' },
              ].map((st) => (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => setApprovalQueueFilter(st.key as typeof approvalQueueFilter)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors ${
                    approvalQueueFilter === st.key
                      ? 'ts-toggle-active border-transparent'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={4} />
          ) : approvalCampaigns.length === 0 ? (
            <EmptyState
              title="Approval queue is clear"
              description="No campaigns currently require approval, payment type confirmation, or deletion review."
              actionLabel="View All Campaigns"
              onAction={() => setTab('campaigns')}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
              {approvalCampaigns.map(renderCampaignCard)}
            </div>
          )}
        </div>
      )}

      {/* CAMPAIGN MANAGEMENT (with consolidated Enrollments sub-tab) */}
      {!detailViewActive && tab === 'campaigns' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Marketplace"
            title="Campaign Management"
            description="Manage all marketplace campaigns across View Type and Pool Type models, and inspect clipper enrollments."
            actions={
              <button
                type="button"
                onClick={load}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="inline-flex rounded-full border border-line bg-surface-alt p-1">
            <button
              type="button"
              onClick={() => setCampaignViewMode('campaigns')}
              className={`px-4 py-1.5 text-xs font-medium rounded-full transition-colors ${
                campaignViewMode === 'campaigns' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
              }`}
            >
              Campaigns ({campaigns.length})
            </button>
            <button
              type="button"
              onClick={() => setCampaignViewMode('enrollments')}
              className={`px-4 py-1.5 text-xs font-medium rounded-full transition-colors ${
                campaignViewMode === 'enrollments' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
              }`}
            >
              Enrollments ({applications.length})
            </button>
          </div>

          {campaignViewMode === 'campaigns' ? (
            <>
              <div className="space-y-3">
                <div className="flex flex-col md:flex-row md:items-center gap-3">
                  <div className="relative flex-1 max-w-md min-w-0">
                    <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
                    <input
                      type="text"
                      value={campSearch}
                      onChange={(e) => {
                        setCampSearch(e.target.value);
                        setCampPage(1);
                      }}
                      placeholder="Search title, brand, or category..."
                      className="ts-input pl-10"
                    />
                  </div>
                  <select
                    value={campTypeFilter}
                    onChange={(e) => {
                      setCampTypeFilter(e.target.value as typeof campTypeFilter);
                      setCampPage(1);
                    }}
                    className="ts-input md:w-40 text-xs"
                    aria-label="Filter by payment type"
                  >
                    <option value="all">All Types</option>
                    <option value="view_pay">View Type</option>
                    <option value="pool">Pool Type</option>
                  </select>
                  <select
                    value={campSort}
                    onChange={(e) => setCampSort(e.target.value as typeof campSort)}
                    className="ts-input md:w-44 text-xs"
                    aria-label="Sort campaigns"
                  >
                    <option value="newest">Newest First</option>
                    <option value="budget_desc">Highest Budget</option>
                    <option value="spent_desc">Highest Spent</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'published', label: 'Published' },
                    { key: 'pending_approval', label: 'Pending Approval' },
                    { key: 'paused', label: 'Paused' },
                    { key: 'rejected', label: 'Rejected' },
                    { key: 'draft', label: 'Draft' },
                    { key: 'archived', label: 'Archived' },
                    { key: 'delete_requested', label: 'Delete Requests' },
                  ].map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => {
                        setCampStatusFilter(st.key);
                        setCampPage(1);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors ${
                        campStatusFilter === st.key
                          ? 'ts-toggle-active border-transparent'
                          : 'border-line text-ink-3 hover:text-ink'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <TableSkeleton rows={5} />
              ) : filteredCampaigns.length === 0 ? (
                <EmptyState
                  title="No campaigns match your filter"
                  description="Clear search or choose another status filter to view campaigns."
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
                    {pagedCampaigns.map(renderCampaignCard)}
                  </div>
                  <PaginationBar
                    page={campPage}
                    totalItems={filteredCampaigns.length}
                    pageSize={DEFAULT_PAGE_SIZE}
                    onPageChange={setCampPage}
                  />
                </>
              )}
            </>
          ) : (
            <div className="space-y-4">
              <div className="relative max-w-md min-w-0">
                <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
                <input
                  type="text"
                  value={appSearch}
                  onChange={(e) => {
                    setAppSearch(e.target.value);
                    setAppPage(1);
                  }}
                  placeholder="Search clipper, email, or campaign..."
                  className="ts-input pl-10"
                />
              </div>
              {loading ? (
                <TableSkeleton rows={5} />
              ) : filteredApplications.length === 0 ? (
                <EmptyState
                  title="No enrollments found"
                  description="Clipper enrollments appear here as creators join campaigns."
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
                    {pagedApplications.map((a) => (
                      <article key={a.id} className="ref-card p-4 flex flex-col gap-2.5 min-w-0">
                        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm font-medium text-ink break-words">{a.clipperName}</h3>
                            <p className="text-[11px] text-ink-4 font-mono break-all mt-0.5">{a.clipperEmail}</p>
                          </div>
                          <StatusLabel status={a.status} />
                        </div>
                        <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-ink-2 break-words min-w-0">{a.campaignTitle}</span>
                          <span className="text-[11px] font-mono text-ink-4 shrink-0">
                            {formatDate(a.joinedAt)}
                          </span>
                        </div>
                      </article>
                    ))}
                  </div>
                  <PaginationBar
                    page={appPage}
                    totalItems={filteredApplications.length}
                    pageSize={DEFAULT_PAGE_SIZE}
                    onPageChange={setAppPage}
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* USERS (BRANDS / CLIPPERS / ADMINS) */}
      {!detailViewActive && (tab === 'brands' || tab === 'clippers' || tab === 'admins') && (
        <div className="space-y-6">
          <PageHeader
            eyebrow={tab === 'admins' ? 'Platform' : 'Marketplace'}
            title={
              tab === 'brands'
                ? 'Brand Management'
                : tab === 'clippers'
                  ? 'Clipper Management'
                  : 'Access & Roles'
            }
            description={
              tab === 'admins'
                ? 'Authorized administrator accounts with full operational privileges. Self-demotion and self-suspension are blocked.'
                : 'Inspect registered accounts, suspend abusive users, manage roles, or issue ledger-backed wallet adjustments.'
            }
            actions={
              <button
                type="button"
                onClick={load}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1 max-w-md min-w-0">
              <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => {
                  setUserSearch(e.target.value);
                  setUserPage(1);
                }}
                placeholder="Search by name, email, company, or city..."
                className="ts-input pl-10"
              />
            </div>
            <select
              value={userSort}
              onChange={(e) => setUserSort(e.target.value as typeof userSort)}
              className="ts-input md:w-44 text-xs"
              aria-label="Sort accounts"
            >
              <option value="newest">Newest First</option>
              <option value="name">Name (A–Z)</option>
              <option value="balance_inr">Highest INR Balance</option>
            </select>
            <div className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-surface-alt p-1">
              {(['all', 'active', 'suspended'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setUserStatusFilter(st);
                    setUserPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-full capitalize transition-colors ${
                    userStatusFilter === st ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={5} />
          ) : filteredUsers.length === 0 ? (
            <EmptyState
              title="No matching accounts"
              description="Try clearing your search query or switching the status filter."
            />
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
                {pagedUsers.map((u) => {
                  const isSelf = profile?.id === u.id;
                  return (
                    <article key={u.id} className="ref-card p-4 flex flex-col gap-3 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (tab === 'brands') openBrandProfile(u.id);
                            else if (tab === 'clippers') openClipperProfile(u.id);
                            else setDetailUser(u);
                          }}
                          className="text-left min-w-0 flex-1 group"
                        >
                          <h3 className="text-sm font-medium text-ink group-hover:text-accent-aqua transition-colors break-words">
                            {u.displayName || 'Unnamed'}
                            {isSelf && (
                              <span className="ml-1.5 text-[11px] font-normal text-accent-aqua">(You)</span>
                            )}
                          </h3>
                          <p className="text-[11px] text-ink-4 font-mono break-all mt-0.5">{u.email}</p>
                          <p className="text-xs text-ink-3 break-words mt-1">
                            {tab === 'brands'
                              ? u.companyName || '—'
                              : tab === 'admins'
                                ? 'Administrator'
                                : u.city || '—'}
                            {' · '}Joined {formatDate(u.createdAt)}
                          </p>
                        </button>
                        <StatusLabel status={u.status} />
                      </div>

                      {tab === 'brands' && (
                        <div className="grid grid-cols-3 gap-2 p-3 rounded-[12px] border border-line bg-inset text-xs min-w-0">
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">Total</p>
                            <p className="mt-0.5 font-mono font-medium tabular-nums text-ink">{u.totalCampaigns ?? 0}</p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">Published</p>
                            <p className="mt-0.5 font-mono font-medium tabular-nums text-accent-aqua">{u.publishedCampaigns ?? 0}</p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">Pending</p>
                            <p className="mt-0.5 font-mono font-medium tabular-nums text-ink-2">{u.pendingCampaigns ?? 0}</p>
                          </div>
                        </div>
                      )}

                      {tab === 'clippers' && (
                        <div className="space-y-2 p-3 rounded-[12px] border border-line bg-inset text-xs min-w-0">
                          <div className="grid grid-cols-3 gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] text-ink-4">Joined</p>
                              <p className="mt-0.5 font-mono font-medium tabular-nums text-ink">{u.totalCampaignsJoined ?? 0}</p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[10px] text-ink-4">Clips</p>
                              <p className="mt-0.5 font-mono font-medium tabular-nums text-ink">{u.totalClipsSubmitted ?? 0}</p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[10px] text-ink-4">Views</p>
                              <p className="mt-0.5 font-mono font-medium tabular-nums text-accent-aqua">{formatCompactNumber(u.verifiedViews ?? 0)}</p>
                            </div>
                          </div>
                          <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-1 text-[11px] text-ink-3">
                            <span>Appr: <strong className="text-ink font-mono">{u.approvedSubmissions ?? 0}</strong></span>
                            <span>Rej: <strong className="text-ink font-mono">{u.rejectedSubmissions ?? 0}</strong></span>
                            <span className={(u.flaggedSubmissions ?? 0) > 0 ? 'text-danger' : ''}>
                              Flag: <strong className="font-mono">{u.flaggedSubmissions ?? 0}</strong>
                            </span>
                          </div>
                          <div className="pt-2 border-t border-line-soft grid grid-cols-2 gap-2 text-[11px]">
                            <div className="min-w-0">
                              <p className="text-[10px] text-ink-4">Eligible Earnings</p>
                              <p className="font-mono tabular-nums text-ink break-words">
                                {formatCurrency(u.totalEligibleEarningsInr ?? 0, 'INR')}
                                {(u.totalEligibleEarningsUsd ?? 0) > 0 ? ` · ${formatCurrency(u.totalEligibleEarningsUsd, 'USD')}` : ''}
                              </p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[10px] text-ink-4">Paid / Pending WD</p>
                              <p className="font-mono tabular-nums text-ink-2 break-words">
                                {formatCurrency(u.paidWithdrawalsInr ?? 0, 'INR')} / {formatCurrency(u.pendingWithdrawalsInr ?? 0, 'INR')}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {tab === 'admins' && (
                        <div className="grid grid-cols-2 gap-2.5 p-3 rounded-[12px] border border-line bg-inset text-xs min-w-0">
                          <div className="min-w-0">
                            <p className="text-[11px] text-ink-4">INR Balance</p>
                            <p className="mt-0.5 font-mono tabular-nums text-ink break-words">
                              {formatCurrency(u.balanceInr, 'INR')}
                            </p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] text-ink-4">USD Balance</p>
                            <p className="mt-0.5 font-mono tabular-nums text-ink break-words">
                              {formatCurrency(u.balanceUsd, 'USD')}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="mt-auto pt-2.5 border-t border-line-soft flex flex-wrap items-center justify-end gap-3 text-xs font-medium">
                        <button
                          type="button"
                          onClick={() => {
                            if (tab === 'brands') openBrandProfile(u.id);
                            else if (tab === 'clippers') openClipperProfile(u.id);
                            else setDetailUser(u);
                          }}
                          className="text-accent-blue hover:text-ink transition-colors"
                        >
                          {tab === 'admins' ? 'Details' : 'View Profile'}
                        </button>
                        {tab === 'clippers' && (
                          <button
                            type="button"
                            onClick={() => setAdjustUser(u)}
                            className="text-accent-aqua hover:text-ink transition-colors"
                          >
                            Adjust Wallet
                          </button>
                        )}
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => {
                              setRoleTarget(u);
                              setNextRole(u.role);
                            }}
                            className="text-ink-2 hover:text-accent-aqua transition-colors"
                          >
                            Change Role
                          </button>
                        )}
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => requestToggleUserStatus(u)}
                            className={
                              u.status === 'active'
                                ? 'text-danger hover:opacity-80 transition-colors'
                                : 'text-accent-aqua hover:text-ink transition-colors'
                            }
                          >
                            {u.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
              <PaginationBar
                page={userPage}
                totalItems={filteredUsers.length}
                pageSize={DEFAULT_PAGE_SIZE}
                onPageChange={setUserPage}
              />
            </>
          )}
        </div>
      )}

      {/* FOOTAGE & ASSET MANAGEMENT */}
      {!detailViewActive && tab === 'assets' && (
        <AdminAssetsView
          assets={assetsList}
          loading={loading}
          error={loadError}
          onRefresh={load}
          onOpenCampaign={(campaignId) => openCampaignDetail({ id: campaignId })}
          onOpenBrand={(brandId) => openBrandProfile(brandId)}
          showToast={showToast}
        />
      )}

      {/* FRAUD & RISK REVIEW */}
      {!detailViewActive && tab === 'fraud' && (
        <FraudReviewView
          queue={submissions}
          loading={loading}
          error={loadError}
          onRefreshQueue={load}
          showToast={showToast}
        />
      )}

      {/* VIEW VERIFICATION */}
      {!detailViewActive && tab === 'submissions' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Operations"
            title="View Verification"
            description="Log Day 1–7 checkpoints, inspect live video performance, and finalize eligible views atomically."
            actions={
              <button
                type="button"
                onClick={load}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1 max-w-md min-w-0">
              <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
              <input
                type="text"
                value={subSearch}
                onChange={(e) => setSubSearch(e.target.value)}
                placeholder="Search clip title, clipper, or campaign..."
                className="ts-input pl-10"
              />
            </div>
            {tab === 'submissions' && (
              <div className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-surface-alt p-1">
                {[
                  { key: 'all', label: 'All' },
                  { key: 'submitted', label: 'Awaiting verification' },
                  { key: 'in_verification', label: 'Verification in progress' },
                  { key: 'verified', label: 'Verified' },
                  { key: 'rejected', label: 'Rejected' },
                  { key: 'flagged', label: 'Flagged for further review' },
                ].map((st) => {
                  const active = subFilter === st.key;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setSubFilter(st.key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-full whitespace-nowrap transition-colors ${
                        active ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {loading ? (
            <TableSkeleton rows={5} />
          ) : filteredSubs.length === 0 ? (
            <EmptyState
              title="No submissions in this queue"
              description="Switch status filters, clear search, or check back when new clips arrive."
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-4 ref-card divide-y divide-line-soft overflow-hidden max-h-[75vh] overflow-y-auto">
                {filteredSubs.map((s) => {
                  const isSelected = selectedSubId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedSubId(s.id);
                        setFinalViews(String(s.currentTrackedViews || s.reportedViews || 0));
                        setFinalNote('');
                        setRejectReason('');
                        setSnapDay(String(Math.min(7, (s.verificationDay || 0) + 1)));
                        setSnapViews('');
                        setSnapProof('');
                        setSnapNote('');
                        setSnapFlag(false);
                        setActionError('');
                      }}
                      className={`w-full px-4 py-3.5 text-left transition-colors ${
                        isSelected ? 'ts-row-selected' : 'hover:bg-subtle'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <StatusLabel status={s.status} />
                          <span className="font-mono text-ink-4 shrink-0">D{s.verificationDay}/7</span>
                        </div>
                        <span className="font-mono text-ink-2 tabular-nums shrink-0">
                          {formatNumber(s.currentTrackedViews)}
                        </span>
                      </div>
                      <p className="mt-2 text-sm font-medium text-ink truncate">{s.videoTitle}</p>
                      <p className="text-[11px] text-ink-4 truncate mt-0.5">
                        {s.clipperName} · {s.campaignTitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-8 ref-card p-5 sm:p-6 space-y-6 min-w-0">
                {selectedSub ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-line">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-medium text-ink break-words">{selectedSub.videoTitle}</h3>
                        {isSafeHttpUrl(selectedSub.videoUrl) && (
                          <a
                            href={selectedSub.videoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-accent-blue hover:text-accent-aqua hover:underline inline-flex items-center gap-1 mt-1"
                          >
                            Open live {selectedSub.platform} video <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <p className="text-xs text-ink-4 mt-1.5 font-mono break-words">
                          {selectedSub.clipperName} · {selectedSub.campaignType === 'pool' ? 'Pool Type' : `Rate ${formatCurrency(selectedSub.campaignCpm, selectedSub.currency)} / ${formatViewRateUnit(selectedViewUnit)}`} · Remaining {formatCurrency(Math.max(0, Number(selectedSub.campaignBudget) - Number(selectedSub.campaignSpent)), selectedSub.currency)}
                        </p>
                      </div>
                      <StatusLabel status={selectedSub.status} />
                    </div>

                    {selectedSub.fraudReason && (
                      <div className="p-3.5 rounded-[14px] border border-danger-border bg-danger-bg text-xs text-danger flex items-start gap-2.5">
                        <ShieldAlert className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                        <span className="break-words">{selectedSub.fraudReason}</span>
                      </div>
                    )}

                    {(() => {
                      const sortedSnaps = [...(selectedSub.snapshots ?? [])].sort(
                        (a: any, b: any) => Number(a.dayNumber) - Number(b.dayNumber),
                      );
                      const prevSnap = sortedSnaps.length >= 2 ? sortedSnaps[sortedSnaps.length - 2] : null;
                      const prevViews = prevSnap
                        ? Number(prevSnap.recordedViews)
                        : Number(selectedSub.reportedViews || 0);
                      const currViews = Number(selectedSub.currentTrackedViews || 0);
                      const deltaViews = currViews - prevViews;
                      return (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3.5 rounded-[14px] border border-line bg-inset text-xs">
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">Previous Views</p>
                            <p className="mt-0.5 font-mono font-medium tabular-nums text-ink-2">
                              {formatNumber(prevViews)}
                            </p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">Current Views</p>
                            <p className="mt-0.5 font-mono font-medium tabular-nums text-ink">
                              {formatNumber(currViews)}
                            </p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">View Change</p>
                            <p className={`mt-0.5 font-mono font-medium tabular-nums ${deltaViews < 0 ? 'text-danger' : 'text-accent-aqua'}`}>
                              {deltaViews >= 0 ? '+' : ''}
                              {formatNumber(deltaViews)}
                            </p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[10px] text-ink-4">Eligible Views</p>
                            <p className="mt-0.5 font-mono font-medium tabular-nums text-ink">
                              {selectedSub.finalEligibleViews > 0
                                ? formatNumber(selectedSub.finalEligibleViews)
                                : 'Pending'}
                            </p>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="space-y-2.5">
                      <p className="text-xs font-medium text-ink">7-Day Checkpoint History</p>
                      <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                        {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                          const snap = (selectedSub.snapshots ?? []).find((sn: any) => Number(sn.dayNumber) === day);
                          return (
                            <div
                              key={day}
                              className={`p-2.5 rounded-[12px] border text-center ${
                                snap?.suspiciousFlag
                                  ? 'border-danger-border bg-danger-bg'
                                  : snap
                                    ? 'border-accent-aqua/30 ts-callout-aqua'
                                    : 'border-line-soft bg-inset'
                              }`}
                            >
                              <p
                                className={`text-[10px] font-mono ${
                                  snap?.suspiciousFlag ? 'text-danger' : snap ? 'text-accent-aqua' : 'text-ink-faint'
                                }`}
                              >
                                D{day}
                              </p>
                              <p className="mt-1 text-xs font-mono font-medium text-ink tabular-nums truncate">
                                {snap ? formatCompactNumber(snap.recordedViews) : '—'}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                      {(selectedSub.snapshots ?? []).length > 0 && (
                        <div className="divide-y divide-line-soft border-t border-line-soft text-[11px] pt-1">
                          {selectedSub.snapshots.map((sn: any) => (
                            <div key={sn.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-accent-aqua shrink-0">
                                Day {sn.dayNumber}
                                {sn.isLate && (
                                  <span className="ml-1.5 text-[10px] font-medium text-amber-400">Late</span>
                                )}
                              </span>
                              <span className="text-ink-3 break-words flex-1 min-w-0">
                                {sn.verifierNote || 'Checked'}
                                {sn.isLate && sn.recordedAt ? ` · recorded ${formatDate(sn.recordedAt)}` : ''}
                              </span>
                              <span
                                className={`font-mono tabular-nums shrink-0 ${
                                  sn.suspiciousFlag ? 'text-danger' : 'text-ink-2'
                                }`}
                              >
                                {formatNumber(sn.recordedViews)}
                                {sn.suspiciousFlag ? ' (Flagged)' : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {selectedSub.status !== 'verified' && selectedSub.status !== 'paid' && (
                      <>
                        <form onSubmit={handleAddSnapshot} className="p-4 rounded-[16px] border border-line bg-inset space-y-3">
                          <p className="text-xs font-medium text-ink">Log Verification Snapshot</p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <select
                              value={snapDay}
                              onChange={(e) => setSnapDay(e.target.value)}
                              className="ts-input font-mono text-xs"
                            >
                              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                                <option key={d} value={d}>
                                  Day {d}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              required
                              min="0"
                              value={snapViews}
                              onChange={(e) => setSnapViews(e.target.value)}
                              placeholder="Observed views"
                              className="sm:col-span-2 ts-input font-mono text-xs tabular-nums"
                            />
                          </div>
                          <input
                            type="text"
                            value={snapNote}
                            onChange={(e) => setSnapNote(e.target.value)}
                            placeholder="Audit note (e.g., normal retention curve)"
                            className="ts-input text-xs"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <label className="inline-flex items-center gap-2 text-xs text-ink-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={snapFlag}
                                onChange={(e) => setSnapFlag(e.target.checked)}
                                className="accent-red-500"
                              />
                              Flag as suspicious
                            </label>
                            <button type="submit" className="px-4 py-1.5 text-xs ref-btn-outline">
                              Save Snapshot
                            </button>
                          </div>
                        </form>

                        <div className="p-4 sm:p-5 rounded-[16px] border border-accent-aqua/30 ts-metric-accent space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-medium text-ink">
                              {isSelectedPool
                                ? 'Verify Eligible Views (Pool Type)'
                                : 'Finalize Eligible Views & Credit Wallet (View Type)'}
                            </p>
                            <span className="text-[11px] font-medium text-accent-aqua">
                              {isSelectedPool ? 'Pool Type' : 'View Type'}
                            </span>
                          </div>
                          {selectedSub.paymentTypeNeedsReview && (
                            <p className="text-xs text-danger">
                              This campaign is flagged for payment type review. Confirm its payment type in Campaign Approvals before finalizing.
                            </p>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block">
                              <span className="text-[11px] text-ink-3">Final Eligible Verified Views</span>
                              <input
                                type="number"
                                min="0"
                                value={finalViews}
                                onChange={(e) => setFinalViews(e.target.value)}
                                className="mt-1 ts-input font-mono text-sm tabular-nums"
                              />
                            </label>
                            {isSelectedPool ? (
                              <div className="p-3.5 rounded-[12px] bg-inset border border-line">
                                <p className="text-[11px] text-ink-4">Pool Payout Method</p>
                                <p className="text-sm font-medium text-ink mt-0.5">
                                  {POOL_METHOD_LABELS[(selectedSub.poolAllocationMethod ?? 'unconfigured') as 'proportional' | 'rank_based' | 'unconfigured']}
                                </p>
                                <p className="text-[11px] text-ink-4 mt-1">
                                  Wallet credits only when pool distribution executes.
                                </p>
                              </div>
                            ) : (
                              <div className="p-3.5 rounded-[12px] bg-inset border border-line">
                                <p className="text-[11px] text-ink-4">
                                  Payout Preview ({formatCurrency(selectedSub.campaignCpm, selectedSub.currency)} / {formatViewRateUnit(selectedViewUnit)})
                                </p>
                                <p className="text-lg font-mono font-medium text-accent-aqua tabular-nums mt-0.5">
                                  {previewCalc ? formatCurrency(previewCalc.finalEarnings, selectedSub.currency) : '—'}
                                </p>
                                {previewCalc && previewCalc.capApplied === 'min_threshold' && (
                                  <p className="text-[11px] text-danger mt-1">
                                    Below minimum threshold ({formatNumber(Number(selectedSub.minViewsThreshold ?? 0))} views) — payout will be 0.
                                  </p>
                                )}
                                {previewCalc &&
                                  previewCalc.capApplied !== 'none' &&
                                  previewCalc.capApplied !== 'min_threshold' && (
                                    <p className="text-[11px] text-accent-blue mt-1">
                                      Cap applied: {previewCalc.capApplied.replace(/_/g, ' ')}
                                    </p>
                                  )}
                              </div>
                            )}
                          </div>
                          <input
                            type="text"
                            value={finalNote}
                            onChange={(e) => setFinalNote(e.target.value)}
                            placeholder="Optional final audit note"
                            className="ts-input text-xs"
                          />
                          {actionError && <ErrorInline message={actionError} />}
                          <div className="flex flex-wrap items-center gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={handleFinalize}
                              className="px-5 py-2.5 text-xs ref-btn-primary inline-flex items-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />{' '}
                              {isSelectedPool ? 'Verify Views for Pool' : 'Finalize & Credit Wallet'}
                            </button>
                            {selectedSub.status === 'flagged' ? (
                              <button
                                type="button"
                                onClick={() => setTab('fraud')}
                                className="px-4 py-2.5 text-xs font-medium rounded-full border border-danger-border text-danger hover:bg-danger-bg transition-colors inline-flex items-center gap-1.5"
                              >
                                <Flag className="w-3.5 h-3.5" /> Open in Fraud Review
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleFlagToggle(selectedSub)}
                                className="px-4 py-2.5 text-xs font-medium rounded-full border border-danger-border text-danger hover:bg-danger-bg transition-colors inline-flex items-center gap-1.5"
                              >
                                <Flag className="w-3.5 h-3.5" /> Flag for Fraud Review
                              </button>
                            )}
                          </div>
                          <div className="pt-3 border-t border-line flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              placeholder="Reason to reject clip..."
                              className="flex-1 ts-input text-xs"
                            />
                            <button
                              type="button"
                              onClick={handleRejectSub}
                              className="px-4 py-2 text-xs font-medium rounded-full text-danger border border-danger-border hover:bg-danger-bg transition-colors whitespace-nowrap"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-ink-4">
                    Select a submission to review checkpoints and finalize views.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* WITHDRAWAL REQUESTS */}
      {!detailViewActive && tab === 'withdrawals' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Finance"
            title="Withdrawal Requests"
            description="Review UPI and Bank Transfer requests, advance processing states, confirm UTR payouts, or reject & refund atomically."
            actions={
              <button
                type="button"
                onClick={load}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="space-y-3">
            <div className="flex flex-col md:flex-row md:items-center gap-3">
              <div className="relative flex-1 max-w-md min-w-0">
                <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
                <input
                  type="text"
                  value={withdrawalSearch}
                  onChange={(e) => {
                    setWithdrawalSearch(e.target.value);
                    setWithdrawalPage(1);
                  }}
                  placeholder="Search ID, clipper, email, or UTR..."
                  className="ts-input pl-10"
                />
              </div>
              <select
                value={withdrawalSort}
                onChange={(e) => setWithdrawalSort(e.target.value as typeof withdrawalSort)}
                className="ts-input md:w-44 text-xs"
                aria-label="Sort withdrawals"
              >
                <option value="newest">Newest First</option>
                <option value="amount_desc">Highest Amount</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['all', 'pending', 'approved', 'processing', 'paid', 'rejected'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setWithdrawalFilter(st);
                    setWithdrawalPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-full border capitalize transition-colors ${
                    withdrawalFilter === st
                      ? 'ts-toggle-active border-transparent'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={5} />
          ) : filteredWithdrawals.length === 0 ? (
            <EmptyState
              title="No matching withdrawal requests"
              description="Clipper payout requests matching your filter will appear here."
            />
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
                {pagedWithdrawals.map((w) => (
                  <article key={w.id} className="ref-card p-4 flex flex-col gap-3 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-medium text-ink break-words">
                          <span className="font-mono text-ink-4 mr-1.5">#{w.id}</span>
                          {w.userName}
                        </h3>
                        <p className="text-[11px] text-ink-4 font-mono break-all mt-0.5">{w.userEmail}</p>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <StatusLabel status={w.status} />
                        <p className="text-sm font-mono font-medium tabular-nums text-ink">
                          {formatCurrency(w.amount, w.currency)}
                        </p>
                      </div>
                    </div>

                    <div className="p-3 rounded-[12px] border border-line bg-inset text-xs space-y-1 min-w-0">
                      <p className="text-[11px] text-ink-4">
                        Destination · {formatDate(w.createdAt)}
                      </p>
                      <p className="font-mono text-ink-2 break-all">
                        {w.payoutMethod === 'upi'
                          ? `UPI: ${w.destinationDetails?.upiId}`
                          : `${w.destinationDetails?.bankAccountName} · ${w.destinationDetails?.bankAccountNumber} (${w.destinationDetails?.bankIfsc})`}
                      </p>
                      {w.paymentRecord?.utrReference && (
                        <p className="font-mono text-[11px] text-accent-aqua break-all pt-1">
                          UTR: {w.paymentRecord.utrReference}
                        </p>
                      )}
                    </div>

                    {(() => {
                      const allowed = getAllowedWithdrawalActions(w.status);
                      if (allowed.length === 0) return null;
                      return (
                        <div className="mt-auto pt-2.5 border-t border-line-soft flex flex-wrap items-center gap-3 text-xs font-medium">
                          {allowed.includes('approve') && (
                            <button
                              type="button"
                              onClick={() => requestWithdrawalAction(w, 'approve')}
                              className="text-accent-blue hover:text-ink transition-colors"
                            >
                              Approve
                            </button>
                          )}
                          {allowed.includes('processing') && (
                            <button
                              type="button"
                              onClick={() => requestWithdrawalAction(w, 'processing')}
                              className="text-ink-2 hover:text-ink transition-colors"
                            >
                              Mark Processing
                            </button>
                          )}
                          {allowed.includes('confirm_paid') && (
                            <button
                              type="button"
                              onClick={() => setPayWithdrawal(w)}
                              className="text-accent-aqua hover:text-ink transition-colors"
                            >
                              Confirm Paid
                            </button>
                          )}
                          {allowed.includes('reject') && (
                            <button
                              type="button"
                              onClick={() => requestWithdrawalAction(w, 'reject')}
                              className="text-danger hover:opacity-80 transition-colors"
                            >
                              Reject &amp; Refund
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </article>
                ))}
              </div>
              <PaginationBar
                page={withdrawalPage}
                totalItems={filteredWithdrawals.length}
                pageSize={DEFAULT_PAGE_SIZE}
                onPageChange={setWithdrawalPage}
              />
            </>
          )}
        </div>
      )}

      {/* POOL PAYOUTS */}
      {!detailViewActive && tab === 'pool-payouts' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Finance"
            title="Pool Payouts"
            description="Preview proportional or rank-based distributions for Pool Type campaigns and credit eligible clippers atomically."
            actions={
              <button
                type="button"
                onClick={load}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="relative max-w-md min-w-0">
            <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
            <input
              type="text"
              value={campSearch}
              onChange={(e) => setCampSearch(e.target.value)}
              placeholder="Search pool campaign or brand..."
              className="ts-input pl-10"
            />
          </div>

          {loading ? (
            <TableSkeleton rows={4} />
          ) : poolCampaigns.length === 0 ? (
            <EmptyState
              title="No Pool Type campaigns found"
              description="Pool Type campaigns appear here once created by brands."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
              {poolCampaigns.map((c) => {
                const distributed = c.poolDistributionStatus === 'distributed';
                return (
                  <article key={c.id} className="ref-card p-4 flex flex-col gap-3 text-xs min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-medium text-ink break-words">{c.title}</h3>
                        <p className="text-[11px] text-ink-4 break-words mt-0.5">
                          {c.brandDisplayName} · {c.submissionCount} clips
                        </p>
                      </div>
                      <StatusLabel status={distributed ? 'paid' : c.status} />
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 p-3 rounded-[12px] border border-line bg-inset">
                      <div>
                        <p className="text-[11px] text-ink-4">Pool Amount</p>
                        <p className="mt-0.5 font-mono font-medium text-accent-aqua tabular-nums">
                          {formatCurrency(c.totalBudget, c.currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-ink-4">Method</p>
                        <p className="mt-0.5 text-ink font-medium break-words">
                          {POOL_METHOD_LABELS[(c.poolAllocationMethod ?? 'unconfigured') as 'proportional' | 'rank_based' | 'unconfigured'] ?? 'Unconfigured'}
                        </p>
                      </div>
                    </div>
                    <div className="mt-auto pt-2.5 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 font-medium">
                      <button
                        type="button"
                        onClick={() => openCampaignDetail(c)}
                        className="text-accent-blue hover:text-ink transition-colors"
                      >
                        Details
                      </button>
                      {distributed ? (
                        <span className="text-accent-aqua font-mono text-[11px]">Distributed</span>
                      ) : c.paymentTypeNeedsReview || c.poolAllocationMethod === 'unconfigured' ? (
                        <button
                          type="button"
                          onClick={() => openPaymentReview(c)}
                          className="text-danger hover:text-ink transition-colors"
                        >
                          Configure Method
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openPoolDistribution(c)}
                          className="text-accent-aqua hover:text-ink transition-colors inline-flex items-center gap-1"
                        >
                          <Layers className="w-3.5 h-3.5" /> Preview &amp; Distribute
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PAYMENT RECORDS */}
      {!detailViewActive && tab === 'payments' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Finance"
            title="Payment Records"
            description="Permanent archive of confirmed UTR payout settlements across UPI and Bank Transfer."
            actions={
              <>
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      'tesract-payments-report.csv',
                      ['Payment ID', 'Withdrawal ID', 'User', 'Email', 'Currency', 'Amount', 'Method', 'UTR Reference', 'Paid At'],
                      filteredPayments.map((p) => [
                        p.id,
                        p.withdrawalId,
                        p.userName,
                        p.userEmail,
                        p.currency,
                        p.paidAmount,
                        p.payoutMethod,
                        p.utrReference,
                        p.paidAt,
                      ]),
                    )
                  }
                  className="px-4 py-2 text-xs ref-btn-primary inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
                <button
                  type="button"
                  onClick={load}
                  className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh
                </button>
              </>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1 max-w-md min-w-0">
              <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
              <input
                type="text"
                value={paymentSearch}
                onChange={(e) => {
                  setPaymentSearch(e.target.value);
                  setPaymentPage(1);
                }}
                placeholder="Search UTR reference, recipient, or email..."
                className="ts-input pl-10"
              />
            </div>
            <select
              value={paymentSort}
              onChange={(e) => setPaymentSort(e.target.value as typeof paymentSort)}
              className="ts-input md:w-44 text-xs"
              aria-label="Sort payments"
            >
              <option value="newest">Newest First</option>
              <option value="amount_desc">Highest Amount</option>
            </select>
            <div className="inline-flex gap-1 rounded-full border border-line bg-surface-alt p-1">
              {(['all', 'INR', 'USD'] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => {
                    setPaymentCurrencyFilter(cur);
                    setPaymentPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors ${
                    paymentCurrencyFilter === cur ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
                  }`}
                >
                  {cur === 'all' ? 'All' : cur}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={4} />
          ) : filteredPayments.length === 0 ? (
            <EmptyState
              title="No matching payment records"
              description="Confirmed payouts appear here permanently with their UTR references."
            />
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
                {pagedPayments.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setDetailPayment(p)}
                    className="ref-card p-4 flex flex-col gap-2.5 text-xs text-left hover:border-accent-aqua/40 transition-colors min-w-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-ink-4">UTR Reference</p>
                        <p className="font-mono font-medium text-accent-blue break-all mt-0.5">
                          {p.utrReference}
                        </p>
                      </div>
                      <span className="font-mono font-medium text-sm tabular-nums text-accent-aqua shrink-0">
                        {formatCurrency(p.paidAmount, p.currency)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-ink font-medium break-words">{p.userName}</p>
                      <p className="text-[11px] text-ink-4 font-mono break-all">{p.userEmail}</p>
                    </div>
                    <div className="mt-auto pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-[11px] w-full">
                      <span className="text-ink-3">{p.payoutMethod === 'upi' ? 'UPI' : 'Bank Transfer'}</span>
                      <span className="font-mono text-ink-4">{formatDate(p.paidAt)}</span>
                    </div>
                  </button>
                ))}
              </div>
              <PaginationBar
                page={paymentPage}
                totalItems={filteredPayments.length}
                pageSize={DEFAULT_PAGE_SIZE}
                onPageChange={setPaymentPage}
              />
            </>
          )}
        </div>
      )}

      {/* FINANCIAL LEDGER */}
      {!detailViewActive && tab === 'ledger' && (
        <AdminLedgerView
          ledger={ledger}
          loading={loading}
          error={loadError}
          onRefresh={load}
          onOpenAdjustForUser={(u) => setAdjustUser(u)}
        />
      )}

      {/* REPORTS & ANALYTICS */}
      {!detailViewActive && tab === 'reports' && (
        <AdminReportsView
          overview={overview}
          campaigns={campaigns}
          payments={payments}
          ledgerTransactions={ledger?.transactions ?? []}
          loading={loading}
          error={loadError}
          onRefresh={load}
        />
      )}

      {/* FAQS CMS */}
      {!detailViewActive && tab === 'faqs' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Platform"
            title="FAQs CMS"
            description="Create, edit, publish/hide, or remove questions shown on the public TESRACT FAQs page."
            actions={
              <button
                type="button"
                onClick={openNewFaq}
                className="px-4 py-2 text-xs ref-btn-primary inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add FAQ
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="relative max-w-md min-w-0">
            <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
            <input
              type="text"
              value={faqSearch}
              onChange={(e) => setFaqSearch(e.target.value)}
              placeholder="Search group, question, or answer..."
              className="ts-input pl-10"
            />
          </div>

          {loading ? (
            <TableSkeleton rows={4} />
          ) : filteredFaqs.length === 0 ? (
            <EmptyState
              title="No FAQs found"
              description="Add a question or clear your search filter."
              actionLabel="Add FAQ"
              onAction={openNewFaq}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
              {filteredFaqs.map((faq) => (
                <article key={faq.id} className="ref-card p-4 flex flex-col gap-3 text-xs min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="text-[11px] font-medium text-accent-aqua">
                      {faq.groupName} · #{faq.sortOrder}
                    </span>
                    <span className={`text-[11px] font-medium ${faq.published ? 'text-accent-aqua' : 'text-ink-4'}`}>
                      {faq.published ? 'Published' : 'Hidden'}
                    </span>
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <h3 className="text-sm font-medium text-ink break-words">{faq.question}</h3>
                    <p className="text-ink-3 leading-relaxed break-words">{faq.answer}</p>
                  </div>
                  <div className="mt-auto pt-2.5 border-t border-line-soft flex flex-wrap items-center justify-end gap-3 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleFaqPublished(faq)}
                      className="text-ink-2 hover:text-accent-aqua transition-colors"
                    >
                      {faq.published ? 'Hide' : 'Publish'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditFaq(faq)}
                      className="text-accent-blue hover:text-ink transition-colors inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => requestDeleteFaq(faq)}
                      className="text-danger hover:opacity-80 transition-colors inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* AUDIT LOGS */}
      {!detailViewActive && tab === 'audit-logs' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Platform"
            title="Audit Logs"
            description="Immutable compliance log of all moderation, role, settings, asset, and financial operations."
            actions={
              <button
                type="button"
                onClick={load}
                className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            }
          />
          {loadError && <ErrorInline message={loadError} />}

          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1 max-w-md min-w-0">
              <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setLogPage(1);
                }}
                placeholder="Search action, actor email, or entity ID..."
                className="ts-input pl-10"
              />
            </div>
            <select
              value={logEntityFilter}
              onChange={(e) => {
                setLogEntityFilter(e.target.value);
                setLogPage(1);
              }}
              className="ts-input md:w-48 text-xs"
              aria-label="Filter by entity type"
            >
              <option value="all">All Entity Types</option>
              {logEntityTypes.map((et) => (
                <option key={et} value={et}>
                  {et}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <TableSkeleton rows={6} />
          ) : filteredLogs.length === 0 ? (
            <EmptyState title="No matching audit entries" description="Try clearing your search or filter." />
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0">
                {pagedLogs.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setDetailLog(l)}
                    className="ref-card p-4 space-y-2 text-xs text-left hover:border-accent-aqua/40 transition-colors min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                      <span className="font-mono font-medium text-accent-blue break-all">{l.action}</span>
                      <span className="font-mono text-[11px] text-ink-4 shrink-0">{formatDate(l.createdAt)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-2 min-w-0">
                      <span className="break-all">
                        {l.actorEmail} <span className="text-ink-4">({l.actorRole})</span>
                      </span>
                      <span className="text-ink-4">·</span>
                      <span className="font-mono text-ink-3 break-all">
                        {l.entityType}#{l.entityId}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
              <PaginationBar
                page={logPage}
                totalItems={filteredLogs.length}
                pageSize={14}
                onPageChange={setLogPage}
              />
            </>
          )}
        </div>
      )}

      {/* PUBLIC WEBSITE MANAGEMENT */}
      {!detailViewActive && tab === 'public-website' && (
        <AdminPublicWebsiteView
          onOpenCampaign={(campaignId) => openCampaignDetail({ id: campaignId })}
          onOpenBrand={(brandId) => openBrandProfile(brandId)}
          onNavigateAdminTab={(target) => setTab(target)}
          showToast={showToast}
        />
      )}

      {/* PLATFORM SETTINGS */}
      {!detailViewActive && tab === 'platform-settings' && (
        <form onSubmit={saveSettings} className="max-w-2xl space-y-6">
          <PageHeader
            eyebrow="Platform"
            title="Platform Settings"
            description="Configure currency reference rates, withdrawal floors, verification window, and registration controls."
          />
          {loadError && <ErrorInline message={loadError} />}
          <div className="ref-card p-6 sm:p-8 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-xs text-ink-3">USD to INR Reference Rate</span>
                <input
                  type="number"
                  step="0.01"
                  value={settingsForm.usdToInrRate}
                  onChange={(e) => setSettingsForm({ ...settingsForm, usdToInrRate: e.target.value })}
                  className="mt-1.5 ts-input font-mono tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">Verification Window (Days)</span>
                <input
                  type="number"
                  min="7"
                  max="30"
                  value={settingsForm.verificationWindowDays}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, verificationWindowDays: e.target.value })
                  }
                  className="mt-1.5 ts-input font-mono tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">Min Withdrawal (INR)</span>
                <input
                  type="number"
                  value={settingsForm.minWithdrawalInr}
                  onChange={(e) => setSettingsForm({ ...settingsForm, minWithdrawalInr: e.target.value })}
                  className="mt-1.5 ts-input font-mono tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">Min Withdrawal (USD)</span>
                <input
                  type="number"
                  value={settingsForm.minWithdrawalUsd}
                  onChange={(e) => setSettingsForm({ ...settingsForm, minWithdrawalUsd: e.target.value })}
                  className="mt-1.5 ts-input font-mono tabular-nums"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-xs text-ink-3">Support Email</span>
              <input
                type="email"
                value={settingsForm.supportEmail}
                onChange={(e) => setSettingsForm({ ...settingsForm, supportEmail: e.target.value })}
                className="mt-1.5 ts-input"
              />
            </label>
            <label className="block">
              <span className="text-xs text-ink-3">Platform Announcement</span>
              <input
                type="text"
                value={settingsForm.platformAnnouncement}
                onChange={(e) => setSettingsForm({ ...settingsForm, platformAnnouncement: e.target.value })}
                className="mt-1.5 ts-input"
              />
            </label>
            <div className="flex flex-wrap gap-6 pt-2 text-xs text-ink-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.allowBrandRegistration}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, allowBrandRegistration: e.target.checked })
                  }
                  className="ts-accent-control"
                />
                Allow new Brand registrations
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.allowClipperRegistration}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, allowClipperRegistration: e.target.checked })
                  }
                  className="ts-accent-control"
                />
                Allow new Clipper registrations
              </label>
            </div>
          </div>
          {settingsError && <ErrorInline message={settingsError} />}
          <button
            type="submit"
            disabled={settingsSaving}
            className="px-6 py-3 text-sm ref-btn-primary disabled:opacity-50"
          >
            {settingsSaving ? 'Saving...' : 'Save Platform Settings'}
          </button>
        </form>
      )}

      {/* ==================== MODALS ==================== */}

      {/* User Detail Modal */}
      <ModalShell
        open={Boolean(detailUser)}
        onClose={() => setDetailUser(null)}
        title={detailUser?.displayName || 'Account Details'}
        subtitle={detailUser ? `${detailUser.role} · ${detailUser.email}` : ''}
        maxWidth="max-w-lg"
      >
        {detailUser && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusLabel status={detailUser.status} />
              <span className="font-mono text-ink-4">Joined {formatDate(detailUser.createdAt)}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">INR Balance</p>
                <p className="mt-0.5 font-mono text-sm text-ink tabular-nums">
                  {formatCurrency(detailUser.balanceInr, 'INR')}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">USD Balance</p>
                <p className="mt-0.5 font-mono text-sm text-ink tabular-nums">
                  {formatCurrency(detailUser.balanceUsd, 'USD')}
                </p>
              </div>
              {detailUser.companyName && (
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Company</p>
                  <p className="mt-0.5 text-ink break-words">{detailUser.companyName}</p>
                </div>
              )}
              {detailUser.city && (
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">City</p>
                  <p className="mt-0.5 text-ink break-words">{detailUser.city}</p>
                </div>
              )}
              {detailUser.phone && (
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Phone</p>
                  <p className="mt-0.5 font-mono text-ink">{detailUser.phone}</p>
                </div>
              )}
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">Payout Method</p>
                <p className="mt-0.5 text-ink capitalize">
                  {detailUser.payoutMethod === 'bank_transfer' ? 'Bank Transfer' : 'UPI'}
                </p>
              </div>
            </div>
            {detailUser.bio && (
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">Bio</p>
                <p className="mt-1 text-ink-2 break-words">{detailUser.bio}</p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-line-soft">
              {detailUser.role === 'clipper' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailUser;
                    setDetailUser(null);
                    setAdjustUser(target);
                  }}
                  className="px-4 py-2 ref-btn-outline"
                >
                  Adjust Wallet
                </button>
              )}
              {profile?.id !== detailUser.id && (
                <button
                  type="button"
                  onClick={() => requestToggleUserStatus(detailUser)}
                  className={detailUser.status === 'active' ? 'px-4 py-2 ts-danger-btn' : 'px-4 py-2 ref-btn-primary'}
                >
                  {detailUser.status === 'active' ? 'Suspend' : 'Activate'}
                </button>
              )}
            </div>
          </div>
        )}
      </ModalShell>

      {/* Payment Detail Modal */}
      <ModalShell
        open={Boolean(detailPayment)}
        onClose={() => setDetailPayment(null)}
        title={detailPayment ? `Payment Record #${detailPayment.id}` : 'Payment Record'}
        subtitle={detailPayment ? `Withdrawal #${detailPayment.withdrawalId} · ${formatDate(detailPayment.paidAt)}` : ''}
        maxWidth="max-w-md"
      >
        {detailPayment && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-[14px] border border-accent-aqua/30 ts-callout-aqua">
              <p className="text-ink-3">Settled Amount</p>
              <p className="mt-1 font-mono text-xl font-medium text-accent-aqua tabular-nums">
                {formatCurrency(detailPayment.paidAmount, detailPayment.currency)}
              </p>
            </div>
            <div className="space-y-2.5">
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">UTR Reference</p>
                <p className="mt-0.5 font-mono text-ink break-all">{detailPayment.utrReference}</p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">Recipient</p>
                <p className="mt-0.5 text-ink font-medium">{detailPayment.userName}</p>
                <p className="font-mono text-[11px] text-ink-3 break-all">{detailPayment.userEmail}</p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">Method</p>
                <p className="mt-0.5 text-ink">
                  {detailPayment.payoutMethod === 'upi' ? 'UPI' : 'Bank Transfer'}
                </p>
              </div>
              {detailPayment.notes && (
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Settlement Notes</p>
                  <p className="mt-0.5 text-ink-2 break-words">{detailPayment.notes}</p>
                </div>
              )}
            </div>
          </div>
        )}
      </ModalShell>

      {/* Audit Log Detail Modal */}
      <ModalShell
        open={Boolean(detailLog)}
        onClose={() => setDetailLog(null)}
        title={detailLog?.action || 'Audit Entry'}
        subtitle={detailLog ? `Entry #${detailLog.id} · ${formatDate(detailLog.createdAt)}` : ''}
        maxWidth="max-w-lg"
      >
        {detailLog && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">Actor</p>
                <p className="mt-0.5 text-ink font-mono break-all">{detailLog.actorEmail}</p>
                <p className="text-[11px] text-ink-4 capitalize">{detailLog.actorRole}</p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">Target Entity</p>
                <p className="mt-0.5 text-ink font-mono break-all">
                  {detailLog.entityType}#{detailLog.entityId}
                </p>
              </div>
            </div>
            <div className="p-3 rounded-[12px] border border-line bg-inset">
              <p className="text-ink-4 mb-1.5">Metadata Payload</p>
              <pre className="font-mono text-[11px] text-ink-2 whitespace-pre-wrap break-all">
                {JSON.stringify(detailLog.metadata ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </ModalShell>

      {/* Wallet Adjust Modal */}
      <ModalShell
        open={Boolean(adjustUser)}
        onClose={() => setAdjustUser(null)}
        title="Manual Wallet Adjustment"
        subtitle={adjustUser ? `${adjustUser.displayName} (${adjustUser.email})` : ''}
      >
        <form onSubmit={handleWalletAdjust} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <select
              value={adjCurrency}
              onChange={(e) => setAdjCurrency(e.target.value as 'INR' | 'USD')}
              className="ts-input"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
            </select>
            <input
              type="number"
              step="0.01"
              required
              value={adjAmount}
              onChange={(e) => setAdjAmount(e.target.value)}
              placeholder="e.g., 500 or -250"
              className="ts-input font-mono tabular-nums"
            />
          </div>
          <input
            type="text"
            required
            value={adjNote}
            onChange={(e) => setAdjNote(e.target.value)}
            placeholder="Reason for ledger adjustment"
            className="ts-input"
          />
          <button type="submit" className="w-full py-3 text-sm ref-btn-primary">
            Apply Adjustment
          </button>
        </form>
      </ModalShell>

      {/* Confirm Payment Modal */}
      <ModalShell
        open={Boolean(payWithdrawal)}
        onClose={() => setPayWithdrawal(null)}
        title="Confirm Manual Payout Settlement"
        subtitle={
          payWithdrawal
            ? `Withdrawal #${payWithdrawal.id} · ${formatCurrency(payWithdrawal.amount, payWithdrawal.currency)}`
            : ''
        }
      >
        <form onSubmit={handleConfirmPayment} className="space-y-4">
          <input
            type="text"
            required
            value={utrRef}
            onChange={(e) => setUtrRef(e.target.value)}
            placeholder="Bank / UPI UTR Reference ID"
            className="ts-input font-mono"
          />
          <textarea
            rows={2}
            value={payNotes}
            onChange={(e) => setPayNotes(e.target.value)}
            placeholder="Optional settlement note"
            className="ts-input"
          />
          <button type="submit" className="w-full py-3 text-sm ref-btn-primary">
            Confirm Payment Recorded
          </button>
        </form>
      </ModalShell>

      {/* Review / Confirm Payment Type Modal */}
      <ModalShell
        open={Boolean(reviewCampaign)}
        onClose={() => setReviewCampaign(null)}
        title="Confirm Campaign Payment Type"
        subtitle={
          reviewCampaign
            ? `${reviewCampaign.title} · ${formatCurrency(reviewCampaign.totalBudget, reviewCampaign.currency)}`
            : ''
        }
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleConfirmPaymentType} className="space-y-4">
          {reviewCampaign?.paymentTypeReviewNote && (
            <p className="text-xs text-danger bg-danger-bg border border-danger-border rounded-[12px] p-3">
              {reviewCampaign.paymentTypeReviewNote}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setRevType('view_pay')}
              className={`p-3 rounded-[12px] border text-xs font-medium ${
                revType === 'view_pay' ? 'border-accent-aqua ts-callout-aqua text-ink' : 'border-line bg-inset text-ink-3'
              }`}
            >
              View Type
            </button>
            <button
              type="button"
              onClick={() => setRevType('pool')}
              className={`p-3 rounded-[12px] border text-xs font-medium ${
                revType === 'pool' ? 'border-accent-aqua ts-callout-aqua text-ink' : 'border-line bg-inset text-ink-3'
              }`}
            >
              Pool Type
            </button>
          </div>
          {revType === 'view_pay' ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-ink-3">Reward Rate *</span>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={revRate}
                  onChange={(e) => setRevRate(e.target.value)}
                  className="mt-1 ts-input font-mono tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">Per View Milestone</span>
                <select value={revUnit} onChange={(e) => setRevUnit(e.target.value)} className="mt-1 ts-input">
                  <option value="1000">Per 1,000 views</option>
                  <option value="10000">Per 10,000 views</option>
                  <option value="100000">Per 100,000 views</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">Min Views Threshold</span>
                <input
                  type="number"
                  min="0"
                  value={revMinViews}
                  onChange={(e) => setRevMinViews(e.target.value)}
                  className="mt-1 ts-input font-mono tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">Max / Clip Cap</span>
                <input
                  type="number"
                  step="0.01"
                  value={revMaxClip}
                  onChange={(e) => setRevMaxClip(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 ts-input font-mono tabular-nums"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block col-span-2">
                  <span className="text-xs text-ink-3">Allocation Method *</span>
                  <select
                    value={revPoolMethod}
                    onChange={(e) => setRevPoolMethod(e.target.value as 'proportional' | 'rank_based')}
                    className="mt-1 ts-input"
                  >
                    <option value="proportional">Proportional by Verified Views</option>
                    <option value="rank_based">Rank-Based Reward Tiers</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs text-ink-3">Min Views to Qualify</span>
                  <input
                    type="number"
                    min="0"
                    value={revPoolMinViews}
                    onChange={(e) => setRevPoolMinViews(e.target.value)}
                    className="mt-1 ts-input font-mono tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-ink-3">Individual Reward Cap</span>
                  <input
                    type="number"
                    step="0.01"
                    value={revPoolCap}
                    onChange={(e) => setRevPoolCap(e.target.value)}
                    placeholder="Optional"
                    className="mt-1 ts-input font-mono tabular-nums"
                  />
                </label>
              </div>
              {revPoolMethod === 'rank_based' && (
                <div className="space-y-2 p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-xs font-medium text-ink">Rank Reward Tiers</p>
                  {revTiers.map((t, i) => (
                    <div key={i} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="number"
                        min="1"
                        value={t.rank}
                        onChange={(e) => {
                          const next = [...revTiers];
                          next[i] = { ...t, rank: Number(e.target.value) };
                          setRevTiers(next);
                        }}
                        className="col-span-2 ts-input text-xs font-mono"
                      />
                      <input
                        type="text"
                        value={t.label}
                        onChange={(e) => {
                          const next = [...revTiers];
                          next[i] = { ...t, label: e.target.value };
                          setRevTiers(next);
                        }}
                        className="col-span-5 ts-input text-xs"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={t.amount}
                        onChange={(e) => {
                          const next = [...revTiers];
                          next[i] = { ...t, amount: Number(e.target.value) };
                          setRevTiers(next);
                        }}
                        className="col-span-4 ts-input text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setRevTiers(revTiers.filter((_, idx) => idx !== i))}
                        className="col-span-1 text-danger text-xs"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setRevTiers([
                        ...revTiers,
                        { rank: revTiers.length + 1, label: `Rank #${revTiers.length + 1}`, amount: 100 },
                      ])
                    }
                    className="px-3 py-1 text-xs ref-btn-outline"
                  >
                    + Add Tier
                  </button>
                </div>
              )}
            </div>
          )}
          <input
            type="text"
            value={revNote}
            onChange={(e) => setRevNote(e.target.value)}
            placeholder="Audit note confirming payment type"
            className="ts-input text-xs"
          />
          <button type="submit" className="w-full py-3 text-sm ref-btn-primary">
            Confirm Payment Type
          </button>
        </form>
      </ModalShell>

      {/* Pool Distribution Preview & Execute Modal */}
      <ModalShell
        open={Boolean(poolModal)}
        onClose={() => setPoolModal(null)}
        title="Distribute Pool Type Rewards"
        subtitle={
          poolModal
            ? `${poolModal.campaign.title} · ${POOL_METHOD_LABELS[poolModal.campaign.poolAllocationMethod as 'proportional' | 'rank_based' | 'unconfigured']}`
            : ''
        }
        maxWidth="max-w-2xl"
      >
        {poolModal && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-[12px] bg-inset border border-line">
                <p className="text-ink-4">Total Pool</p>
                <p className="mt-1 font-mono text-base font-medium text-ink tabular-nums">
                  {formatCurrency(poolModal.preview.totalPool, poolModal.campaign.currency)}
                </p>
              </div>
              <div className="p-3 rounded-[12px] bg-inset border border-line">
                <p className="text-ink-4">To Distribute</p>
                <p className="mt-1 font-mono text-base font-medium text-accent-aqua tabular-nums">
                  {formatCurrency(poolModal.preview.totalDistributed, poolModal.campaign.currency)}
                </p>
              </div>
              <div className="p-3 rounded-[12px] bg-inset border border-line">
                <p className="text-ink-4">Remaining Pool</p>
                <p className="mt-1 font-mono text-base font-medium text-ink tabular-nums">
                  {formatCurrency(poolModal.preview.remainingPool, poolModal.campaign.currency)}
                </p>
              </div>
            </div>

            {poolModal.readiness && poolModal.readiness.pendingCount > 0 && (
              <div className="p-3 rounded-[12px] border border-danger-border bg-danger-bg text-xs text-danger">
                Distribution blocked: <strong>{poolModal.readiness.pendingCount}</strong> submission(s) are still pending, in verification, or flagged. Resolve all submissions before distributing the pool.
              </div>
            )}

            {poolModal.preview.error ? (
              <p className="text-xs text-danger">{poolModal.preview.error}</p>
            ) : poolModal.preview.payouts.length === 0 ? (
              <p className="text-sm text-ink-3">
                No eligible verified submissions meet the pool criteria yet. Verify clip views first.
              </p>
            ) : (
              <div className="space-y-2.5 min-w-0">
                {poolModal.preview.payouts.map((p: any) => (
                  <article key={p.submissionId} className="p-3.5 rounded-[14px] border border-line bg-inset space-y-2 text-xs min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-ink break-words">
                          <span className="font-mono text-ink-3 mr-1.5">#{p.rank}</span>
                          {p.clipperName}
                        </p>
                        <p className="text-ink-4 break-words mt-0.5">{p.videoTitle}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono tabular-nums font-medium text-accent-aqua">
                          {formatCurrency(p.finalReward, poolModal.campaign.currency)}
                        </p>
                        {p.capApplied !== 'none' && (
                          <span className="block text-[10px] text-ink-4">
                            {p.capApplied.replace(/_/g, ' ')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-ink-3">
                      <span className="tabular-nums">{formatNumber(p.eligibleViews)} verified views</span>
                      <span className="tabular-nums">{p.sharePercent.toFixed(2)}% share</span>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={
                poolBusy ||
                Boolean(poolModal.preview.error) ||
                poolModal.preview.payouts.length === 0 ||
                Boolean(poolModal.readiness && !poolModal.readiness.allowed)
              }
              onClick={handleExecutePoolDistribution}
              className="w-full py-3 text-sm ref-btn-primary disabled:opacity-50"
            >
              {poolBusy ? 'Distributing Pool...' : 'Distribute Pool & Credit Wallets'}
            </button>
          </div>
        )}
      </ModalShell>

      {/* Approve Campaign Deletion / Safe Archival Confirmation Modal */}
      <ModalShell
        open={Boolean(deleteCampaignTarget)}
        onClose={() => {
          if (deleteBusy) return;
          setDeleteCampaignTarget(null);
        }}
        title="Confirm Campaign Removal"
        subtitle={deleteCampaignTarget?.title ?? ''}
        maxWidth="max-w-lg"
      >
        {deleteCampaignTarget && (
          <div className="space-y-5 text-xs">
            <div className="p-4 rounded-[14px] border border-danger-border bg-danger-bg space-y-1.5 text-ink-2">
              {(deleteCampaignTarget.submissionCount ?? 0) > 0 ||
              (deleteCampaignTarget.clipperCount ?? 0) > 0 ||
              Number(deleteCampaignTarget.spentAmount ?? 0) > 0 ||
              deleteCampaignTarget.poolDistributionStatus === 'distributed' ? (
                <>
                  <p className="font-medium text-ink">Safe Archival Protection Active</p>
                  <p>
                    This campaign has historical records ({deleteCampaignTarget.clipperCount ?? 0} application(s), {deleteCampaignTarget.submissionCount ?? 0} submission(s)). To protect payout ledgers and moderation history, it will be <strong className="text-ink">archived</strong> rather than permanently erased.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium text-danger">This action cannot be undone.</p>
                  <p>
                    This campaign has no historical submissions, applications, or payouts. Confirming will permanently delete the campaign brief and any uploaded assets.
                  </p>
                </>
              )}
              {deleteCampaignTarget.deletionReason && (
                <p className="pt-1 text-ink">Brand reason: "{deleteCampaignTarget.deletionReason}"</p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteCampaignTarget(null)}
                className="px-4 py-2 ref-btn-outline disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={handleConfirmDeleteCampaign}
                className="px-5 py-2 ts-danger-btn font-medium disabled:opacity-50"
              >
                {deleteBusy
                  ? 'Processing...'
                  : (deleteCampaignTarget.submissionCount ?? 0) > 0 ||
                      (deleteCampaignTarget.clipperCount ?? 0) > 0 ||
                      Number(deleteCampaignTarget.spentAmount ?? 0) > 0 ||
                      deleteCampaignTarget.poolDistributionStatus === 'distributed'
                    ? 'Confirm Safe Archive'
                    : 'Approve & Delete Campaign'}
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* Reject Campaign Modal (mandatory reason) */}
      <ModalShell
        open={Boolean(rejectCampaignTarget)}
        onClose={() => {
          if (rejectCampaignBusy) return;
          setRejectCampaignTarget(null);
        }}
        title="Reject Campaign"
        subtitle={rejectCampaignTarget?.title ?? ''}
        maxWidth="max-w-md"
      >
        {rejectCampaignTarget && (
          <form onSubmit={handleConfirmRejectCampaign} className="space-y-4 text-xs">
            <p className="text-ink-3 leading-relaxed">
              Provide a clear reason for rejecting this campaign. The Brand will see this note and the decision is recorded in Audit Logs.
            </p>
            <label className="block">
              <span className="text-ink-2 font-medium">Rejection Reason (required)</span>
              <textarea
                required
                minLength={3}
                rows={3}
                value={rejectCampaignReason}
                onChange={(e) => setRejectCampaignReason(e.target.value)}
                placeholder="Explain what needs to change before approval..."
                className="mt-1.5 ts-input resize-none"
              />
            </label>
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={rejectCampaignBusy}
                onClick={() => setRejectCampaignTarget(null)}
                className="px-4 py-2 ref-btn-outline disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={rejectCampaignBusy || rejectCampaignReason.trim().length < 3}
                className="px-5 py-2 ts-danger-btn font-medium disabled:opacity-50"
              >
                {rejectCampaignBusy ? 'Rejecting...' : 'Reject Campaign'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* User Role Change Modal */}
      <ModalShell
        open={Boolean(roleTarget)}
        onClose={() => {
          if (roleBusy) return;
          setRoleTarget(null);
        }}
        title="Change Account Role"
        subtitle={roleTarget ? `${roleTarget.displayName || 'User'} (${roleTarget.email})` : ''}
        maxWidth="max-w-md"
      >
        {roleTarget && (
          <form onSubmit={handleSaveUserRole} className="space-y-4 text-xs">
            <label className="block">
              <span className="text-ink-3">Assigned Role</span>
              <select
                value={nextRole}
                onChange={(e) => setNextRole(e.target.value as 'admin' | 'brand' | 'clipper')}
                className="ts-input mt-1.5"
              >
                <option value="clipper">Clipper</option>
                <option value="brand">Brand</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <p className="text-ink-4 leading-relaxed">
              Granting Admin access gives full access to campaigns, verification, withdrawals, users, and platform settings. This change is recorded in Audit Logs.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={roleBusy}
                onClick={() => setRoleTarget(null)}
                className="px-4 py-2 ref-btn-outline disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={roleBusy}
                className="px-5 py-2 ref-btn-primary disabled:opacity-50"
              >
                {roleBusy ? 'Saving...' : 'Update Role'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Create / Edit FAQ Modal */}
      <ModalShell
        open={faqModalOpen}
        onClose={() => {
          if (faqBusy) return;
          setFaqModalOpen(false);
        }}
        title={editingFaq ? 'Edit FAQ' : 'Add FAQ'}
        subtitle="Changes appear live on the public /faqs page."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveFaq} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block sm:col-span-2">
              <span className="text-ink-3">Group</span>
              <input
                type="text"
                required
                value={faqForm.groupName}
                onChange={(e) => setFaqForm({ ...faqForm, groupName: e.target.value })}
                placeholder="General, Brands, or Clippers"
                className="ts-input mt-1.5"
              />
            </label>
            <label className="block">
              <span className="text-ink-3">Sort Order</span>
              <input
                type="number"
                min="0"
                max="999"
                value={faqForm.sortOrder}
                onChange={(e) => setFaqForm({ ...faqForm, sortOrder: e.target.value })}
                className="ts-input mt-1.5 font-mono tabular-nums"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-xs text-ink-3">Question</span>
            <input
              type="text"
              required
              value={faqForm.question}
              onChange={(e) => setFaqForm({ ...faqForm, question: e.target.value })}
              placeholder="Enter question..."
              className="ts-input mt-1.5"
            />
          </label>
          <label className="block">
            <span className="text-xs text-ink-3">Answer</span>
            <textarea
              rows={4}
              required
              value={faqForm.answer}
              onChange={(e) => setFaqForm({ ...faqForm, answer: e.target.value })}
              placeholder="Enter clear, concise answer..."
              className="ts-input mt-1.5"
            />
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer text-ink-2">
            <input
              type="checkbox"
              checked={faqForm.published}
              onChange={(e) => setFaqForm({ ...faqForm, published: e.target.checked })}
              className="ts-accent-control"
            />
            Published on public site
          </label>
          {faqError && <ErrorInline message={faqError} />}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={faqBusy}
              onClick={() => setFaqModalOpen(false)}
              className="px-4 py-2 ref-btn-outline disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={faqBusy}
              className="px-5 py-2 ref-btn-primary disabled:opacity-50"
            >
              {faqBusy ? 'Saving...' : editingFaq ? 'Save FAQ' : 'Create FAQ'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Generic Destructive / Financial Confirmation Dialog */}
      <ConfirmActionModal
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        subtitle={confirmState?.subtitle}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Confirm'}
        danger={confirmState?.danger}
        busy={confirmBusy}
        onConfirm={runConfirmed}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
