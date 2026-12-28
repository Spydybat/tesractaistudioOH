import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  CAMPAIGN_CATEGORIES,
  CAMPAIGN_CHANGE_FIELD_LABELS,
  PLATFORM_LABELS,
  POOL_METHOD_LABELS,
  STATUS_LABELS,
  formatBytes,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatViewRateUnit,
  isSafeHttpUrl,
  type CampaignAssetItem,
  type CampaignItem,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { ConfirmActionModal } from './AdminSubViews.tsx';
import { CampaignCover, ErrorInline, ModalShell, ProgressRail, StatusLabel } from './UiPrimitives.tsx';

export interface AdminFullCampaign extends CampaignItem {
  brandEmail?: string;
  brandOwnerName?: string;
  brandCompanyName?: string;
  brandStatus?: string;
  brandCreatedAt?: string;
  performance?: {
    submissionCount: number;
    verifiedCount: number;
    flaggedCount: number;
    rejectedCount: number;
    pendingCount: number;
    verifiedViews: number;
    totalEarnings: number;
  };
  changeRequests?: Array<{
    id: number;
    campaignId: number;
    status: string;
    changes: Record<string, { from: unknown; to: unknown }>;
    reason: string;
    reviewNotes: string;
    requesterName?: string | null;
    requesterEmail?: string | null;
    reviewerName?: string | null;
    reviewerEmail?: string | null;
    reviewedAt?: string | null;
    createdAt: string;
  }>;
  approvalHistory?: Array<{
    id: number;
    action: string;
    actorEmail: string;
    actorRole: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
}

function formatChangeVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (Array.isArray(val)) return val.map((v) => PLATFORM_LABELS[String(v)] ?? String(v)).join(', ');
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

const COVER_KEYS = ['podcast', 'gaming', 'music', 'd2c'] as const;

export function AdminCampaignDetailPage({
  campaignId,
  onBack,
  onOpenBrand,
  onOpenPaymentReview,
  onDecisionSuccess,
  showToast,
}: {
  campaignId: number;
  onBack: () => void;
  onOpenBrand: (brandId: number) => void;
  onOpenPaymentReview: (campaign: AdminFullCampaign) => void;
  onDecisionSuccess: () => Promise<void> | void;
  showToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [campaign, setCampaign] = useState<AdminFullCampaign | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Moderation dialogs
  const [reviewAction, setReviewAction] = useState<'published' | 'rejected' | 'paused' | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [modBusy, setModBusy] = useState(false);

  // Delete / safe archive confirmation
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Edit campaign form
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    title: '',
    brandDisplayName: '',
    category: 'Podcast',
    summary: '',
    description: '',
    rules: '',
    prohibitedRules: '',
    allowedPlatforms: ['instagram', 'youtube'] as string[],
    verificationWindowDays: '7',
    startDate: '',
    endDate: '',
    coverImageKey: 'podcast',
    reason: '',
  });
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');

  // Change request decision
  const [crDecision, setCrDecision] = useState<{ requestId: number; decision: 'approve' | 'reject' } | null>(null);
  const [crNote, setCrNote] = useState('');
  const [crBusy, setCrBusy] = useState(false);

  // Asset management
  const [addLinkOpen, setAddLinkOpen] = useState(false);
  const [linkForm, setLinkForm] = useState({
    label: '',
    provider: 'Google Drive',
    externalUrl: '',
    assetCategory: 'source_footage' as 'source_footage' | 'reference',
  });
  const [editingAsset, setEditingAsset] = useState<CampaignAssetItem | null>(null);
  const [assetEditForm, setAssetEditForm] = useState({
    label: '',
    provider: '',
    assetCategory: 'source_footage' as 'source_footage' | 'reference',
    externalUrl: '',
  });
  const [assetToDelete, setAssetToDelete] = useState<CampaignAssetItem | null>(null);
  const [assetBusy, setAssetBusy] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);

  const loadDetail = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`/api/admin/campaigns/${campaignId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.campaign) {
        throw new Error(data.error || 'Failed to load campaign details.');
      }
      setCampaign(data.campaign);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load campaign details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [campaignId]);

  const openEdit = () => {
    if (!campaign) return;
    setEditForm({
      title: campaign.title || '',
      brandDisplayName: campaign.brandDisplayName || '',
      category: campaign.category || 'Podcast',
      summary: campaign.summary || '',
      description: campaign.description || '',
      rules: campaign.rules || '',
      prohibitedRules: campaign.prohibitedRules || '',
      allowedPlatforms: [...(campaign.allowedPlatforms ?? ['instagram', 'youtube'])],
      verificationWindowDays: String(campaign.verificationWindowDays ?? 7),
      startDate: campaign.startDate || '',
      endDate: campaign.endDate || '',
      coverImageKey: campaign.coverImageKey || 'podcast',
      reason: '',
    });
    setEditError('');
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!campaign) return;
    setEditError('');
    if (editForm.allowedPlatforms.length === 0) {
      setEditError('Select at least one eligible platform.');
      return;
    }
    setEditBusy(true);
    try {
      const res = await authFetch(`/api/admin/campaigns/${campaign.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editForm.title,
          brandDisplayName: editForm.brandDisplayName,
          category: editForm.category,
          summary: editForm.summary,
          description: editForm.description,
          rules: editForm.rules,
          prohibitedRules: editForm.prohibitedRules,
          allowedPlatforms: editForm.allowedPlatforms,
          verificationWindowDays: Number(editForm.verificationWindowDays || 7),
          startDate: editForm.startDate,
          endDate: editForm.endDate,
          coverImageKey: editForm.coverImageKey,
          ...(editForm.reason.trim() ? { reason: editForm.reason.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditError(data.error || 'Could not save campaign changes.');
        return;
      }
      showToast('success', data.changed === false ? 'No fields were changed.' : 'Campaign updated and logged to Audit Logs.');
      setEditOpen(false);
      await loadDetail();
      await onDecisionSuccess();
    } finally {
      setEditBusy(false);
    }
  };

  const handleDecision = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!campaign || !reviewAction) return;
    if (reviewAction === 'rejected' && reviewNote.trim().length < 3) {
      showToast('error', 'Please enter a rejection reason (at least 3 characters).');
      return;
    }
    setModBusy(true);
    try {
      const res = await authFetch(`/api/admin/campaigns/${campaign.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          status: reviewAction,
          adminReviewNotes: reviewNote.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Failed to update campaign status.');
        return;
      }
      showToast('success', `Campaign updated to ${STATUS_LABELS[reviewAction] ?? reviewAction}.`);
      setReviewAction(null);
      setReviewNote('');
      await loadDetail();
      await onDecisionSuccess();
    } finally {
      setModBusy(false);
    }
  };

  const handleToggleFeatured = async () => {
    if (!campaign) return;
    setModBusy(true);
    try {
      const res = await authFetch(`/api/admin/campaigns/${campaign.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          status: campaign.status,
          featured: !campaign.featured,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not update featured status.');
        return;
      }
      showToast('success', !campaign.featured ? 'Campaign marked as Featured.' : 'Campaign removed from Featured.');
      await loadDetail();
      await onDecisionSuccess();
    } finally {
      setModBusy(false);
    }
  };

  const handleDeleteOrArchive = async () => {
    if (!campaign) return;
    setDeleteBusy(true);
    try {
      const res = await authFetch(`/api/admin/campaigns/${campaign.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Failed to delete/archive campaign.');
        return;
      }
      setConfirmDeleteOpen(false);
      if (data.archived) {
        showToast('success', 'Campaign safely archived to preserve historical submissions and financial records.');
        await loadDetail();
        await onDecisionSuccess();
      } else {
        showToast('success', 'Campaign permanently deleted.');
        await onDecisionSuccess();
        onBack();
      }
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleDeclineDeleteRequest = async () => {
    if (!campaign) return;
    setModBusy(true);
    try {
      const res = await authFetch(`/api/admin/campaigns/${campaign.id}/reject-delete`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not decline deletion request.');
        return;
      }
      showToast('success', 'Deletion request declined.');
      await loadDetail();
      await onDecisionSuccess();
    } finally {
      setModBusy(false);
    }
  };

  const handleChangeRequestDecision = async (e: FormEvent) => {
    e.preventDefault();
    if (!crDecision) return;
    if (crDecision.decision === 'reject' && crNote.trim().length < 3) {
      showToast('error', 'Please enter a rejection reason (at least 3 characters).');
      return;
    }
    setCrBusy(true);
    try {
      const res = await authFetch(`/api/admin/change-requests/${crDecision.requestId}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision: crDecision.decision,
          reviewNotes: crNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not process change request.');
        return;
      }
      showToast('success', `Change request ${crDecision.decision === 'approve' ? 'approved and applied' : 'rejected'}.`);
      setCrDecision(null);
      setCrNote('');
      await loadDetail();
      await onDecisionSuccess();
    } finally {
      setCrBusy(false);
    }
  };

  const handleAddLinkAsset = async (e: FormEvent) => {
    e.preventDefault();
    if (!campaign) return;
    setAssetBusy(true);
    try {
      const res = await authFetch(`/api/brand/campaigns/${campaign.id}/assets/link`, {
        method: 'POST',
        body: JSON.stringify(linkForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not add external asset link.');
        return;
      }
      showToast('success', 'Asset link added to campaign.');
      setAddLinkOpen(false);
      setLinkForm({ label: '', provider: 'Google Drive', externalUrl: '', assetCategory: 'source_footage' });
      await loadDetail();
    } finally {
      setAssetBusy(false);
    }
  };

  const handleUploadAssetFile = async (file: File | null, category: 'source_footage' | 'reference') => {
    if (!file || !campaign) return;
    setUploadingFile(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('label', file.name);
      formData.append('assetCategory', category);
      const res = await authFetch(`/api/brand/campaigns/${campaign.id}/assets/upload`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'File upload failed.');
        return;
      }
      showToast('success', 'Asset uploaded to campaign.');
      await loadDetail();
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSaveAssetEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!campaign || !editingAsset) return;
    setAssetBusy(true);
    try {
      const payload: Record<string, unknown> = {
        label: assetEditForm.label,
        provider: assetEditForm.provider,
        assetCategory: assetEditForm.assetCategory,
      };
      if (editingAsset.assetType === 'external_link') {
        payload['externalUrl'] = assetEditForm.externalUrl;
      }
      const res = await authFetch(`/api/admin/campaigns/${campaign.id}/assets/${editingAsset.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not update asset.');
        return;
      }
      showToast('success', 'Asset updated and audited.');
      setEditingAsset(null);
      await loadDetail();
    } finally {
      setAssetBusy(false);
    }
  };

  const handleDeleteAsset = async () => {
    if (!campaign || !assetToDelete) return;
    setAssetBusy(true);
    try {
      const res = await authFetch(`/api/brand/campaigns/${campaign.id}/assets/${assetToDelete.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not remove asset.');
        return;
      }
      showToast('success', 'Asset removed from campaign.');
      setAssetToDelete(null);
      await loadDetail();
    } finally {
      setAssetBusy(false);
    }
  };

  const handleDownloadAsset = async (asset: CampaignAssetItem) => {
    if (!campaign) return;
    if (asset.assetType === 'external_link') {
      if (isSafeHttpUrl(asset.externalUrl)) {
        const a = document.createElement('a');
        a.href = asset.externalUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      return;
    }
    try {
      const res = await authFetch(`/api/campaigns/${campaign.id}/assets/${asset.id}/download`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showToast('error', d.error || 'Could not download file.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = asset.originalFilename || asset.label || 'asset';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      showToast('error', 'Download failed.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Campaigns
        </button>
        <div className="rounded-[20px] border border-line bg-surface p-12 text-center text-sm text-ink-3">
          Loading campaign details...
        </div>
      </div>
    );
  }

  if (error || !campaign) {
    return (
      <div className="space-y-5">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Campaigns
        </button>
        <ErrorInline message={error || 'Campaign not found.'} />
      </div>
    );
  }

  const isPool = campaign.campaignType === 'pool';
  const viewUnit = campaign.viewRateUnit && campaign.viewRateUnit > 0 ? campaign.viewRateUnit : 1000;
  const remaining = Math.max(0, Number(campaign.totalBudget) - Number(campaign.spentAmount));
  const progressPct = Math.min(100, Math.round((Number(campaign.spentAmount) / Math.max(1, Number(campaign.totalBudget))) * 100));
  const pendingChanges = (campaign.changeRequests ?? []).filter((r) => r.status === 'pending');

  return (
    <div className="space-y-6 min-w-0">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadDetail}
            className="px-3 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={openEdit}
            className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5"
          >
            <Pencil className="w-3.5 h-3.5" /> Edit Campaign
          </button>
          {campaign.status !== 'archived' && (
            <button
              type="button"
              disabled={modBusy}
              onClick={handleToggleFeatured}
              className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Star className={`w-3.5 h-3.5 ${campaign.featured ? 'text-accent-aqua fill-accent-aqua' : ''}`} />
              {campaign.featured ? 'Unfeature' : 'Feature'}
            </button>
          )}
          {campaign.status !== 'published' && campaign.status !== 'archived' && campaign.poolDistributionStatus !== 'distributed' && (
            <button
              type="button"
              disabled={modBusy}
              onClick={() => {
                setReviewNote('');
                setReviewAction('published');
              }}
              className="px-4 py-2 ref-btn-primary text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Publish
            </button>
          )}
          {campaign.status === 'published' && (
            <button
              type="button"
              disabled={modBusy}
              onClick={() => {
                setReviewNote('');
                setReviewAction('paused');
              }}
              className="px-3.5 py-2 ref-btn-outline text-xs disabled:opacity-50"
            >
              Pause
            </button>
          )}
          {campaign.status === 'pending_approval' && (
            <button
              type="button"
              disabled={modBusy}
              onClick={() => {
                setReviewNote('');
                setReviewAction('rejected');
              }}
              className="px-4 py-2 ts-danger-btn text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <XCircle className="w-3.5 h-3.5" /> Reject
            </button>
          )}
          <button
            type="button"
            disabled={deleteBusy}
            onClick={() => setConfirmDeleteOpen(true)}
            className="px-3.5 py-2 ts-danger-btn text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" /> {Number(campaign.submissionCount ?? 0) > 0 || Number(campaign.clipperCount ?? 0) > 0 ? 'Archive' : 'Delete'}
          </button>
        </div>
      </div>

      {/* Hero Identity Card */}
      <div className="rounded-[20px] border border-line bg-surface overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-5 bg-inset">
            <CampaignCover
              coverKey={campaign.coverImageKey}
              alt={campaign.title}
              className="w-full h-56 lg:h-full min-h-[220px]"
            />
          </div>
          <div className="lg:col-span-7 p-6 space-y-4 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <StatusLabel status={campaign.status} />
              <span className="text-ink-4">·</span>
              <span className="font-medium text-ink-2">{isPool ? 'Pool Type' : 'View Type'}</span>
              <span className="text-ink-4">·</span>
              <span className="text-ink-3">{campaign.category}</span>
              {campaign.featured && (
                <>
                  <span className="text-ink-4">·</span>
                  <span className="font-medium text-accent-aqua">Featured</span>
                </>
              )}
              {campaign.paymentTypeNeedsReview && (
                <>
                  <span className="text-ink-4">·</span>
                  <span className="font-medium text-danger">Needs Payment Review</span>
                </>
              )}
            </div>
            <div>
              <h1 className="text-2xl font-medium tracking-[-0.025em] text-ink break-words">
                {campaign.title}
              </h1>
              <p className="text-sm text-ink-3 mt-1 break-words">{campaign.summary}</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-line-soft text-xs">
              <div>
                <p className="text-ink-4">Submitted</p>
                <p className="mt-0.5 font-mono text-ink tabular-nums">{formatDate(campaign.createdAt)}</p>
              </div>
              <div>
                <p className="text-ink-4">Schedule</p>
                <p className="mt-0.5 font-mono text-ink tabular-nums">
                  {formatDate(campaign.startDate)} – {formatDate(campaign.endDate)}
                </p>
              </div>
              <div>
                <p className="text-ink-4">Clippers Joined</p>
                <p className="mt-0.5 font-mono text-ink tabular-nums">{formatNumber(campaign.clipperCount ?? 0)}</p>
              </div>
              <div>
                <p className="text-ink-4">Verified Views</p>
                <p className="mt-0.5 font-mono text-accent-aqua tabular-nums">
                  {formatNumber(campaign.performance?.verifiedViews ?? 0)}
                </p>
              </div>
            </div>
            <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <p className="text-ink-4">Brand Account</p>
                <p className="text-ink font-medium break-words">
                  {campaign.brandOwnerName || campaign.brandDisplayName}
                  {campaign.brandCompanyName ? ` · ${campaign.brandCompanyName}` : ''}
                </p>
                {campaign.brandEmail && (
                  <p className="font-mono text-[11px] text-ink-3 break-all">{campaign.brandEmail}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onOpenBrand(campaign.brandId)}
                className="px-3.5 py-2 ref-btn-outline inline-flex items-center gap-1.5"
              >
                <Building2 className="w-3.5 h-3.5" /> View Brand Profile
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Banners for deletion requests / review notes */}
      {campaign.deletionRequested && (
        <div className="p-4 rounded-[16px] border border-danger-border bg-danger-bg flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-1 min-w-0">
            <p className="font-medium text-danger inline-flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" /> Brand requested deletion of this campaign
            </p>
            <p className="text-ink-2 break-words">
              {campaign.deletionReason ? `Reason: "${campaign.deletionReason}"` : 'No reason provided.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={handleDeclineDeleteRequest} disabled={modBusy} className="px-3.5 py-2 ref-btn-outline disabled:opacity-50">
              Decline Request
            </button>
            <button type="button" onClick={() => setConfirmDeleteOpen(true)} disabled={deleteBusy} className="px-3.5 py-2 ts-danger-btn disabled:opacity-50">
              Review Archive / Delete
            </button>
          </div>
        </div>
      )}

      {campaign.adminReviewNotes && (
        <div className="p-4 rounded-[16px] border border-line bg-inset text-xs">
          <p className="text-ink-4 font-medium">Latest Admin Review Note</p>
          <p className="mt-1 text-ink-2 break-words">{campaign.adminReviewNotes}</p>
        </div>
      )}

      {/* Pending Change Requests */}
      {(campaign.changeRequests ?? []).length > 0 && (
        <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-medium text-ink">
              Campaign Change Requests ({pendingChanges.length} pending)
            </h2>
          </div>
          <div className="space-y-3">
            {(campaign.changeRequests ?? []).map((cr) => (
              <div key={cr.id} className="p-4 rounded-[14px] border border-line bg-inset space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusLabel status={cr.status} />
                    <span className="text-ink-3">
                      Requested by <strong className="text-ink">{cr.requesterName || cr.requesterEmail || 'Brand'}</strong>
                    </span>
                    <span className="text-ink-4 font-mono">{formatDateTime(cr.createdAt)}</span>
                  </div>
                  {cr.status === 'pending' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCrNote('');
                          setCrDecision({ requestId: cr.id, decision: 'reject' });
                        }}
                        className="px-3 py-1.5 ts-danger-btn"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCrNote('');
                          setCrDecision({ requestId: cr.id, decision: 'approve' });
                        }}
                        className="px-3 py-1.5 ref-btn-primary"
                      >
                        Approve &amp; Apply
                      </button>
                    </div>
                  )}
                </div>
                {cr.reason && <p className="text-ink-2 break-words">Reason: {cr.reason}</p>}
                <div className="grid grid-cols-1 gap-2">
                  {Object.entries(cr.changes ?? {}).map(([field, diff]) => (
                    <div key={field} className="p-2.5 rounded-[10px] border border-line-soft bg-surface grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <span className="font-medium text-ink-2">{CAMPAIGN_CHANGE_FIELD_LABELS[field] ?? field}</span>
                      <span className="text-ink-4 break-words">From: {formatChangeVal(diff?.from)}</span>
                      <span className="text-accent-aqua break-words">To: {formatChangeVal(diff?.to)}</span>
                    </div>
                  ))}
                </div>
                {cr.status !== 'pending' && (
                  <p className="text-[11px] text-ink-4">
                    Reviewed by {cr.reviewerName || cr.reviewerEmail || 'Admin'} · {formatDateTime(cr.reviewedAt)}
                    {cr.reviewNotes ? ` · Note: ${cr.reviewNotes}` : ''}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Brief & Payment Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-[20px] border border-line bg-surface p-6 space-y-4 text-xs min-w-0">
          <h2 className="text-base font-medium text-ink">Brief, Platforms &amp; Rules</h2>
          <div>
            <p className="text-ink-4">Full Description</p>
            <p className="mt-1 text-ink-2 leading-relaxed whitespace-pre-line break-words">{campaign.description || '—'}</p>
          </div>
          <div className="pt-3 border-t border-line-soft">
            <p className="text-ink-4">Eligible Platforms</p>
            <p className="mt-1 text-ink font-medium break-words">
              {(campaign.allowedPlatforms ?? []).map((p) => PLATFORM_LABELS[p] ?? p).join(' · ') || '—'}
            </p>
          </div>
          <div className="pt-3 border-t border-line-soft">
            <p className="text-ink-4">Editing &amp; Submission Rules</p>
            <p className="mt-1 text-ink-2 leading-relaxed whitespace-pre-line break-words">{campaign.rules || '—'}</p>
          </div>
          <div className="pt-3 border-t border-line-soft">
            <p className="text-danger">Prohibited Content</p>
            <p className="mt-1 text-ink-3 leading-relaxed whitespace-pre-line break-words">
              {campaign.prohibitedRules || 'No additional prohibited content listed.'}
            </p>
          </div>
        </section>

        <section className="lg:col-span-5 rounded-[20px] border border-line bg-surface p-6 space-y-4 text-xs min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-medium text-ink">
              {isPool ? 'Pool Type Configuration' : 'View Type Configuration'}
            </h2>
            {campaign.poolDistributionStatus !== 'distributed' && campaign.status !== 'archived' && (
              <button
                type="button"
                onClick={() => onOpenPaymentReview(campaign)}
                className="px-3 py-1.5 ref-btn-outline text-[11px]"
              >
                {campaign.paymentTypeNeedsReview ? 'Review Type' : 'Edit Payment Config'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-[12px] border border-line bg-inset">
              <p className="text-ink-4">{isPool ? 'Fixed Reward Pool' : 'Total Budget'}</p>
              <p className="mt-1 font-mono text-sm font-medium text-ink tabular-nums">
                {formatCurrency(campaign.totalBudget, campaign.currency)}
              </p>
            </div>
            {isPool ? (
              <>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Allocation Method</p>
                  <p className="mt-1 font-medium text-ink break-words">
                    {POOL_METHOD_LABELS[(campaign.poolAllocationMethod as 'proportional' | 'rank_based' | 'unconfigured') || 'unconfigured']}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Min Views / Clipper</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">
                    {formatNumber(campaign.poolMinViewsPerClipper ?? 0)}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Individual Cap</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">
                    {campaign.poolIndividualCap ? formatCurrency(campaign.poolIndividualCap, campaign.currency) : 'No cap'}
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="p-3 rounded-[12px] border border-accent-aqua/30 ts-callout-aqua">
                  <p className="text-ink-3">Rate / {formatViewRateUnit(viewUnit)}</p>
                  <p className="mt-1 font-mono text-sm font-medium text-accent-aqua tabular-nums">
                    {formatCurrency(campaign.cpmRate, campaign.currency)}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Min Views Threshold</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">{formatNumber(campaign.minViewsThreshold)}</p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Max Payout / Clip</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">
                    {campaign.maxPayoutPerClip ? formatCurrency(campaign.maxPayoutPerClip, campaign.currency) : 'Uncapped'}
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="space-y-1.5 pt-2 border-t border-line-soft">
            <div className="flex items-center justify-between gap-2 text-ink-3">
              <span>Utilization ({progressPct}%)</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(campaign.spentAmount, campaign.currency)} used · {formatCurrency(remaining, campaign.currency)} left
              </span>
            </div>
            <ProgressRail percent={progressPct} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-line-soft text-[11px]">
            <div>
              <p className="text-ink-4">Submissions</p>
              <p className="font-mono text-ink tabular-nums">{campaign.performance?.submissionCount ?? 0}</p>
            </div>
            <div>
              <p className="text-ink-4">Verified</p>
              <p className="font-mono text-accent-aqua tabular-nums">{campaign.performance?.verifiedCount ?? 0}</p>
            </div>
            <div>
              <p className="text-ink-4">Flagged / Rejected</p>
              <p className="font-mono text-danger tabular-nums">
                {campaign.performance?.flaggedCount ?? 0} / {campaign.performance?.rejectedCount ?? 0}
              </p>
            </div>
          </div>

          <p className="text-[11px] text-ink-4">
            Verification window: {campaign.verificationWindowDays} days · Currency: {campaign.currency}
          </p>
        </section>
      </div>

      {/* Footage & Assets Management */}
      <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-ink">
              Footage &amp; Reference Assets ({(campaign.assets ?? []).length})
            </h2>
            <p className="text-xs text-ink-3 mt-0.5">
              Inspect, add, edit, download, or remove authorized campaign materials.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAddLinkOpen(true)}
              className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5" /> Add Link
            </button>
            <label className="px-3.5 py-2 ref-btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> {uploadingFile ? 'Uploading...' : 'Upload File'}
              <input
                type="file"
                className="hidden"
                disabled={uploadingFile}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  handleUploadAssetFile(f, 'source_footage');
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {(campaign.assets ?? []).length === 0 ? (
          <p className="text-xs text-ink-4 py-4">No footage or reference assets attached to this campaign yet.</p>
        ) : (
          <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
            {(campaign.assets ?? []).map((a) => (
              <div key={a.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface hover:bg-inset transition-colors text-xs">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-ink break-words">{a.label}</p>
                  <p className="text-ink-3">
                    {a.assetCategory === 'reference' ? 'Reference' : 'Source Footage'} ·{' '}
                    {a.assetType === 'upload' ? 'Direct Upload' : 'External Link'} · {a.provider}
                    {a.assetType === 'upload' ? ` · ${formatBytes(a.fileSizeBytes)}` : ''} · {a.downloadCount} downloads
                  </p>
                  {a.externalUrl && (
                    <p className="font-mono text-[11px] text-ink-4 break-all">{a.externalUrl}</p>
                  )}
                  {a.originalFilename && a.assetType === 'upload' && (
                    <p className="font-mono text-[11px] text-ink-4 break-all">{a.originalFilename}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownloadAsset(a)}
                    className="px-3 py-1.5 ref-btn-outline inline-flex items-center gap-1"
                  >
                    {a.assetType === 'external_link' ? (
                      <>
                        <ExternalLink className="w-3.5 h-3.5" /> Open
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" /> Download
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAsset(a);
                      setAssetEditForm({
                        label: a.label,
                        provider: a.provider,
                        assetCategory: a.assetCategory === 'reference' ? 'reference' : 'source_footage',
                        externalUrl: a.externalUrl || '',
                      });
                    }}
                    className="px-3 py-1.5 ref-btn-outline inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssetToDelete(a)}
                    className="px-3 py-1.5 ts-danger-btn inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Approval & Audit History */}
      <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
        <h2 className="text-base font-medium text-ink inline-flex items-center gap-2">
          <History className="w-4 h-4 text-accent-aqua" /> Approval &amp; Audit History
        </h2>
        {(campaign.approvalHistory ?? []).length === 0 ? (
          <p className="text-xs text-ink-4">No audit entries recorded for this campaign yet.</p>
        ) : (
          <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
            {(campaign.approvalHistory ?? []).map((log) => (
              <div key={log.id} className="p-3.5 text-xs flex flex-wrap items-start justify-between gap-2 bg-surface">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-mono text-ink">{log.action}</p>
                  <p className="text-ink-3">
                    {log.actorEmail} ({log.actorRole})
                    {log.metadata?.notes ? ` · Note: ${String(log.metadata.notes)}` : ''}
                    {log.metadata?.reason ? ` · Reason: ${String(log.metadata.reason)}` : ''}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-ink-4 shrink-0">{formatDateTime(log.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Decision Confirmation Modal */}
      <ModalShell
        open={Boolean(reviewAction)}
        onClose={() => !modBusy && setReviewAction(null)}
        title={
          reviewAction === 'published'
            ? 'Publish Campaign'
            : reviewAction === 'rejected'
              ? 'Reject Campaign'
              : 'Pause Campaign'
        }
        subtitle={campaign.title}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleDecision} className="space-y-4 text-xs">
          <p className="text-ink-2 leading-relaxed">
            {reviewAction === 'published'
              ? 'Confirm that you inspected the campaign brief, payment configuration, and attached footage. Publishing makes this campaign visible to Clippers.'
              : reviewAction === 'rejected'
                ? 'Rejection notifies the Brand with your explanation so they can fix the campaign and resubmit.'
                : 'Pausing stops new Clippers from submitting clips while preserving all existing history.'}
          </p>
          <label className="block">
            <span className="text-ink-3 font-medium">
              {reviewAction === 'rejected' ? 'Rejection Reason (required)' : 'Admin Review Note (optional)'}
            </span>
            <textarea
              rows={3}
              required={reviewAction === 'rejected'}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder={
                reviewAction === 'rejected'
                  ? 'Explain clearly what needs to be updated before approval...'
                  : 'Optional note recorded in Audit Logs and sent to Brand...'
              }
              className="ts-input mt-1.5"
            />
          </label>
          <div className="flex items-center justify-end gap-2">
            <button type="button" disabled={modBusy} onClick={() => setReviewAction(null)} className="px-4 py-2 ref-btn-outline">
              Cancel
            </button>
            <button
              type="submit"
              disabled={modBusy}
              className={`px-5 py-2 font-medium disabled:opacity-50 ${reviewAction === 'rejected' ? 'ts-danger-btn' : 'ref-btn-primary'}`}
            >
              {modBusy ? 'Saving...' : reviewAction === 'published' ? 'Confirm Publish' : reviewAction === 'rejected' ? 'Confirm Reject' : 'Confirm Pause'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Safe Archive / Delete Modal */}
      <ConfirmActionModal
        open={confirmDeleteOpen}
        title={Number(campaign.submissionCount ?? 0) > 0 || Number(campaign.clipperCount ?? 0) > 0 ? 'Safely Archive Campaign' : 'Permanently Delete Campaign'}
        subtitle={campaign.title}
        description={
          Number(campaign.submissionCount ?? 0) > 0 || Number(campaign.clipperCount ?? 0) > 0
            ? 'This campaign has historical submissions, enrolled clippers, or payout records. Confirming will safely archive it to preserve all financial and moderation history.'
            : 'This campaign has no submissions or payout records. Confirming will permanently delete the campaign and clean up its uploaded files.'
        }
        confirmLabel={Number(campaign.submissionCount ?? 0) > 0 || Number(campaign.clipperCount ?? 0) > 0 ? 'Confirm Archive' : 'Permanently Delete'}
        danger
        busy={deleteBusy}
        onConfirm={handleDeleteOrArchive}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      {/* Change Request Decision Modal */}
      <ModalShell
        open={Boolean(crDecision)}
        onClose={() => !crBusy && setCrDecision(null)}
        title={crDecision?.decision === 'approve' ? 'Approve & Apply Change Request' : 'Reject Change Request'}
        subtitle={campaign.title}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleChangeRequestDecision} className="space-y-4 text-xs">
          <label className="block">
            <span className="text-ink-3 font-medium">
              {crDecision?.decision === 'reject' ? 'Rejection Reason (required)' : 'Approval Note (optional)'}
            </span>
            <textarea
              rows={3}
              required={crDecision?.decision === 'reject'}
              value={crNote}
              onChange={(e) => setCrNote(e.target.value)}
              className="ts-input mt-1.5"
              placeholder="Recorded in Audit Logs and sent to the Brand..."
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCrDecision(null)} className="px-4 py-2 ref-btn-outline">
              Cancel
            </button>
            <button
              type="submit"
              disabled={crBusy}
              className={`px-5 py-2 font-medium ${crDecision?.decision === 'reject' ? 'ts-danger-btn' : 'ref-btn-primary'}`}
            >
              {crBusy ? 'Processing...' : crDecision?.decision === 'approve' ? 'Approve & Apply' : 'Reject Request'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Admin Edit Campaign Modal */}
      <ModalShell
        open={editOpen}
        onClose={() => !editBusy && setEditOpen(false)}
        title="Edit Campaign Details"
        subtitle="Financial terms remain protected behind the Payment Config & Change Request workflow."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-ink-3">Campaign Title</span>
              <input className="ts-input mt-1" value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} required />
            </label>
            <label className="block">
              <span className="text-ink-3">Brand Display Name</span>
              <input className="ts-input mt-1" value={editForm.brandDisplayName} onChange={(e) => setEditForm({ ...editForm, brandDisplayName: e.target.value })} />
            </label>
            <label className="block">
              <span className="text-ink-3">Category</span>
              <select className="ts-input mt-1" value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}>
                {CAMPAIGN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-ink-3">Verification Window (Days)</span>
              <input type="number" min={7} max={30} className="ts-input mt-1" value={editForm.verificationWindowDays} onChange={(e) => setEditForm({ ...editForm, verificationWindowDays: e.target.value })} />
            </label>
            <label className="block">
              <span className="text-ink-3">Start Date</span>
              <input type="date" className="ts-input mt-1" value={editForm.startDate} onChange={(e) => setEditForm({ ...editForm, startDate: e.target.value })} required />
            </label>
            <label className="block">
              <span className="text-ink-3">End Date</span>
              <input type="date" className="ts-input mt-1" value={editForm.endDate} onChange={(e) => setEditForm({ ...editForm, endDate: e.target.value })} required />
            </label>
          </div>
          <div>
            <span className="text-ink-3">Cover Visual Preset</span>
            <div className="grid grid-cols-4 gap-2 mt-1.5">
              {COVER_KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setEditForm({ ...editForm, coverImageKey: k })}
                  className={`p-2 rounded-[10px] border text-center capitalize ${
                    editForm.coverImageKey === k ? 'border-accent-aqua text-accent-aqua' : 'border-line text-ink-3'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="text-ink-3">Eligible Platforms</span>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {Object.entries(PLATFORM_LABELS).map(([p, label]) => {
                const checked = editForm.allowedPlatforms.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() =>
                      setEditForm({
                        ...editForm,
                        allowedPlatforms: checked
                          ? editForm.allowedPlatforms.filter((x) => x !== p)
                          : [...editForm.allowedPlatforms, p],
                      })
                    }
                    className={`px-3 py-1.5 rounded-full border ${
                      checked ? 'border-accent-aqua text-accent-aqua' : 'border-line text-ink-3'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block">
            <span className="text-ink-3">Short Summary</span>
            <textarea rows={2} className="ts-input mt-1" value={editForm.summary} onChange={(e) => setEditForm({ ...editForm, summary: e.target.value })} required />
          </label>
          <label className="block">
            <span className="text-ink-3">Full Description</span>
            <textarea rows={3} className="ts-input mt-1" value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} required />
          </label>
          <label className="block">
            <span className="text-ink-3">Editing Rules</span>
            <textarea rows={3} className="ts-input mt-1" value={editForm.rules} onChange={(e) => setEditForm({ ...editForm, rules: e.target.value })} required />
          </label>
          <label className="block">
            <span className="text-ink-3">Prohibited Content</span>
            <textarea rows={2} className="ts-input mt-1" value={editForm.prohibitedRules} onChange={(e) => setEditForm({ ...editForm, prohibitedRules: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-ink-3">Audit Reason (optional, recorded in Audit Log)</span>
            <input className="ts-input mt-1" value={editForm.reason} onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })} placeholder="e.g., Clarified editing rules per brand request" />
          </label>
          {editError && <ErrorInline message={editError} />}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditOpen(false)} className="px-4 py-2 ref-btn-outline">Cancel</button>
            <button type="submit" disabled={editBusy} className="px-5 py-2 ref-btn-primary disabled:opacity-50">
              {editBusy ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Add External Asset Link Modal */}
      <ModalShell open={addLinkOpen} onClose={() => setAddLinkOpen(false)} title="Add Authorized Asset Link" maxWidth="max-w-md">
        <form onSubmit={handleAddLinkAsset} className="space-y-4 text-xs">
          <label className="block">
            <span className="text-ink-3">Asset Label</span>
            <input className="ts-input mt-1" required value={linkForm.label} onChange={(e) => setLinkForm({ ...linkForm, label: e.target.value })} placeholder="e.g., Episode 14 Raw Drive Folder" />
          </label>
          <label className="block">
            <span className="text-ink-3">Category</span>
            <select className="ts-input mt-1" value={linkForm.assetCategory} onChange={(e) => setLinkForm({ ...linkForm, assetCategory: e.target.value as 'source_footage' | 'reference' })}>
              <option value="source_footage">Source Footage</option>
              <option value="reference">Reference Material</option>
            </select>
          </label>
          <label className="block">
            <span className="text-ink-3">Provider</span>
            <input className="ts-input mt-1" required value={linkForm.provider} onChange={(e) => setLinkForm({ ...linkForm, provider: e.target.value })} placeholder="Google Drive / Dropbox / Frame.io" />
          </label>
          <label className="block">
            <span className="text-ink-3">External HTTPS URL</span>
            <input className="ts-input mt-1" type="url" required value={linkForm.externalUrl} onChange={(e) => setLinkForm({ ...linkForm, externalUrl: e.target.value })} placeholder="https://..." />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddLinkOpen(false)} className="px-4 py-2 ref-btn-outline">Cancel</button>
            <button type="submit" disabled={assetBusy} className="px-5 py-2 ref-btn-primary inline-flex items-center gap-1.5 disabled:opacity-50">
              <Plus className="w-3.5 h-3.5" /> Add Asset
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Edit Asset Metadata Modal */}
      <ModalShell open={Boolean(editingAsset)} onClose={() => setEditingAsset(null)} title="Edit Campaign Asset" maxWidth="max-w-md">
        <form onSubmit={handleSaveAssetEdit} className="space-y-4 text-xs">
          <label className="block">
            <span className="text-ink-3">Label</span>
            <input className="ts-input mt-1" required value={assetEditForm.label} onChange={(e) => setAssetEditForm({ ...assetEditForm, label: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-ink-3">Category</span>
            <select className="ts-input mt-1" value={assetEditForm.assetCategory} onChange={(e) => setAssetEditForm({ ...assetEditForm, assetCategory: e.target.value as 'source_footage' | 'reference' })}>
              <option value="source_footage">Source Footage</option>
              <option value="reference">Reference Material</option>
            </select>
          </label>
          <label className="block">
            <span className="text-ink-3">Provider</span>
            <input className="ts-input mt-1" required value={assetEditForm.provider} onChange={(e) => setAssetEditForm({ ...assetEditForm, provider: e.target.value })} />
          </label>
          {editingAsset?.assetType === 'external_link' && (
            <label className="block">
              <span className="text-ink-3">External HTTPS URL</span>
              <input className="ts-input mt-1" type="url" required value={assetEditForm.externalUrl} onChange={(e) => setAssetEditForm({ ...assetEditForm, externalUrl: e.target.value })} />
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditingAsset(null)} className="px-4 py-2 ref-btn-outline">Cancel</button>
            <button type="submit" disabled={assetBusy} className="px-5 py-2 ref-btn-primary disabled:opacity-50">
              {assetBusy ? 'Saving...' : 'Save Asset'}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmActionModal
        open={Boolean(assetToDelete)}
        title="Remove Campaign Asset"
        subtitle={assetToDelete?.label}
        description="Remove this asset from the campaign? Uploaded files are safely removed from storage and the deletion is recorded in Audit Logs."
        confirmLabel="Remove Asset"
        danger
        busy={assetBusy}
        onConfirm={handleDeleteAsset}
        onCancel={() => setAssetToDelete(null)}
      />
    </div>
  );
}
