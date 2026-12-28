import { useState } from 'react';
import { AlertCircle, Trash2 } from 'lucide-react';
import {
  PLATFORM_LABELS,
  POOL_METHOD_LABELS,
  formatCurrency,
  formatDate,
  formatNumber,
  formatViewRateUnit,
  type CampaignItem,
} from '../lib/domain.ts';
import { CampaignMaterialsCard } from './CampaignMaterialsCard.tsx';
import { CampaignCover, ErrorInline, ModalShell, ProgressRail, StatusLabel } from './UiPrimitives.tsx';

export function BrandCampaignDetailModal({
  campaign,
  onClose,
  onManageFootage,
  onSubmitDraft,
  onRequestDelete,
  onCancelDelete,
}: {
  campaign: CampaignItem | null;
  onClose: () => void;
  onManageFootage: (campaign: CampaignItem) => void;
  onSubmitDraft: (campaignId: number) => Promise<void>;
  onRequestDelete: (campaignId: number, reason: string) => Promise<boolean>;
  onCancelDelete: (campaignId: number) => Promise<boolean>;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  if (!campaign) return null;

  const isPool = campaign.campaignType === 'pool';
  const viewUnit = campaign.viewRateUnit && campaign.viewRateUnit > 0 ? campaign.viewRateUnit : 1000;
  const remaining = Math.max(0, Number(campaign.totalBudget) - Number(campaign.spentAmount));
  const progressPct = Math.min(
    100,
    Math.round((Number(campaign.spentAmount) / Math.max(1, Number(campaign.totalBudget))) * 100),
  );

  const closeClean = () => {
    setConfirmingDelete(false);
    setDeleteReason('');
    setActionError('');
    onClose();
  };

  async function handleSendDeleteRequest() {
    if (!campaign) return;
    setActionError('');
    setBusy(true);
    try {
      const ok = await onRequestDelete(campaign.id, deleteReason.trim());
      if (ok) {
        setConfirmingDelete(false);
        setDeleteReason('');
      }
    } catch {
      setActionError('Could not submit deletion request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelDeleteRequest() {
    if (!campaign) return;
    setActionError('');
    setBusy(true);
    try {
      await onCancelDelete(campaign.id);
    } catch {
      setActionError('Could not cancel deletion request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell
      open={Boolean(campaign)}
      onClose={closeClean}
      title={campaign.title}
      subtitle={`${campaign.brandDisplayName || 'Brand Campaign'} · ${campaign.category} · ${isPool ? 'Pool Type' : 'View Type'}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-6">
        {/* Banner & Status Header */}
        <div className="overflow-hidden rounded-[16px] border border-line bg-inset relative">
          <CampaignCover
            coverKey={campaign.coverImageKey}
            alt={campaign.title}
            className="w-full aspect-[16/9] max-h-60"
          />
          <div className="px-4 py-3 border-t border-line flex flex-wrap items-center justify-between gap-2 bg-surface">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusLabel status={campaign.status} />
              {campaign.featured && (
                <span className="text-[11px] font-medium text-accent-aqua">Featured</span>
              )}
              {campaign.deletionRequested && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-danger">
                  <AlertCircle className="w-3.5 h-3.5" /> Deletion Pending Admin Approval
                </span>
              )}
            </div>
            <span className="text-xs text-ink-3">
              {campaign.createdAt ? `Created on ${formatDate(campaign.createdAt)}` : 'Creation date unavailable'}
            </span>
          </div>
        </div>

        {campaign.deletionRequested && (
          <div className="p-3.5 rounded-[14px] border border-danger-border bg-danger-bg text-xs text-danger space-y-1">
            <p className="font-medium">Deletion request awaiting Admin approval</p>
            <p className="text-ink-2">
              This campaign will only be permanently deleted once an Admin approves your request.
              {campaign.deletionReason ? ` Reason: "${campaign.deletionReason}"` : ''}
            </p>
          </div>
        )}

        {campaign.adminReviewNotes && (
          <div className="p-3.5 rounded-[14px] border border-line bg-inset text-xs space-y-1 min-w-0">
            <p className="font-medium text-ink">Admin Review Note</p>
            <p className="text-ink-3 whitespace-pre-line break-words">{campaign.adminReviewNotes}</p>
          </div>
        )}

        {/* 01 · Identity & Brief */}
        <section className="rounded-[16px] border border-line bg-surface p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex items-baseline gap-2.5">
            <span className="text-xs font-mono text-accent-aqua shrink-0">01</span>
            <h3 className="text-sm font-medium text-ink break-words">Identity & Brief</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs min-w-0">
            <div className="min-w-0">
              <p className="text-ink-4">Brand / Creator Display Name</p>
              <p className="text-ink font-medium mt-0.5 break-words">{campaign.brandDisplayName || '—'}</p>
            </div>
            <div className="min-w-0">
              <p className="text-ink-4">Category</p>
              <p className="text-ink font-medium mt-0.5 break-words">{campaign.category}</p>
            </div>
          </div>
          <div className="pt-2 border-t border-line-soft space-y-2 text-xs min-w-0">
            <div className="min-w-0">
              <p className="text-ink-4">Summary</p>
              <p className="text-ink-2 mt-0.5 leading-relaxed whitespace-pre-line break-words">{campaign.summary || '—'}</p>
            </div>
            <div className="min-w-0">
              <p className="text-ink-4">Full Brief / Description</p>
              <p className="text-ink-2 mt-0.5 leading-relaxed whitespace-pre-line break-words">{campaign.description || '—'}</p>
            </div>
          </div>
        </section>

        {/* 02 · Rules & Eligible Platforms */}
        <section className="rounded-[16px] border border-line bg-surface p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex items-baseline gap-2.5">
            <span className="text-xs font-mono text-accent-aqua shrink-0">02</span>
            <h3 className="text-sm font-medium text-ink break-words">Rules & Eligible Platforms</h3>
          </div>
          <div className="text-xs space-y-3 min-w-0">
            <div className="min-w-0">
              <p className="text-ink-4">Eligible Platforms</p>
              <p className="text-ink font-medium mt-0.5 break-words">
                Platform - {(campaign.allowedPlatforms ?? []).map((p) => PLATFORM_LABELS[p] ?? p).join(' · ') || '—'}
              </p>
            </div>
            <div className="pt-2 border-t border-line-soft min-w-0">
              <p className="text-ink-4">Editing & Submission Rules</p>
              <p className="text-ink-2 mt-0.5 leading-relaxed whitespace-pre-line break-words">{campaign.rules || '—'}</p>
            </div>
            {campaign.prohibitedRules && (
              <div className="pt-2 border-t border-line-soft min-w-0">
                <p className="text-danger">Prohibited Content</p>
                <p className="text-ink-3 mt-0.5 leading-relaxed whitespace-pre-line break-words">{campaign.prohibitedRules}</p>
              </div>
            )}
          </div>
        </section>

        {/* 03 · Payment Type & Schedule */}
        <section className="rounded-[16px] border border-line bg-surface p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex items-baseline gap-2.5">
            <span className="text-xs font-mono text-accent-aqua shrink-0">03</span>
            <h3 className="text-sm font-medium text-ink break-words">Payment Type & Schedule</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs min-w-0">
            <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
              <p className="text-ink-4">Payment Type</p>
              <p className="mt-1 font-medium text-ink break-words">{isPool ? 'Pool Type' : 'View Type'}</p>
            </div>
            <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
              <p className="text-ink-4">Currency</p>
              <p className="mt-1 font-mono font-medium text-ink break-words">{campaign.currency}</p>
            </div>
            <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
              <p className="text-ink-4">Schedule</p>
              <p className="mt-1 font-mono text-ink tabular-nums break-words">
                {formatDate(campaign.startDate)} – {formatDate(campaign.endDate)}
              </p>
            </div>
          </div>

          {isPool ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs min-w-0">
              <div className="p-3 rounded-[12px] border border-accent-aqua/30 ts-callout-aqua min-w-0">
                <p className="text-ink-3">Total Pool</p>
                <p className="mt-1 font-mono font-medium text-accent-aqua tabular-nums break-words">
                  {formatCurrency(campaign.totalBudget, campaign.currency)}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Allocation</p>
                <p className="mt-1 font-medium text-ink break-words">
                  {POOL_METHOD_LABELS[campaign.poolAllocationMethod ?? 'unconfigured'] ?? 'Unconfigured'}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Min Views / Clipper</p>
                <p className="mt-1 font-mono text-ink tabular-nums break-words">
                  {formatNumber(campaign.poolMinViewsPerClipper ?? 0)}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Individual Cap</p>
                <p className="mt-1 font-mono text-ink tabular-nums break-words">
                  {campaign.poolIndividualCap
                    ? formatCurrency(campaign.poolIndividualCap, campaign.currency)
                    : 'No cap'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs min-w-0">
              <div className="p-3 rounded-[12px] border border-accent-aqua/30 ts-callout-aqua min-w-0">
                <p className="text-ink-3">Rate / {formatViewRateUnit(viewUnit)}</p>
                <p className="mt-1 font-mono font-medium text-accent-aqua tabular-nums break-words">
                  {formatCurrency(campaign.cpmRate, campaign.currency)}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Max Budget</p>
                <p className="mt-1 font-mono text-ink tabular-nums break-words">
                  {formatCurrency(campaign.totalBudget, campaign.currency)}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Min Views</p>
                <p className="mt-1 font-mono text-ink tabular-nums break-words">
                  {formatNumber(campaign.minViewsThreshold)}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Max / Clip</p>
                <p className="mt-1 font-mono text-ink tabular-nums break-words">
                  {campaign.maxPayoutPerClip
                    ? formatCurrency(campaign.maxPayoutPerClip, campaign.currency)
                    : 'Uncapped'}
                </p>
              </div>
            </div>
          )}

          {isPool &&
            campaign.poolAllocationMethod === 'rank_based' &&
            (campaign.poolRewardTiers?.length ?? 0) > 0 && (
              <div className="p-3.5 rounded-[12px] border border-line bg-inset space-y-2 text-xs">
                <p className="font-medium text-ink">Rank-Based Pool Reward Tiers</p>
                <div className="divide-y divide-line-soft">
                  {campaign.poolRewardTiers!.map((tier) => (
                    <div key={tier.rank} className="py-1.5 flex flex-wrap items-center justify-between gap-2 min-w-0">
                      <span className="text-ink-2 break-words">
                        Rank #{tier.rank} · {tier.label}
                      </span>
                      <span className="font-mono text-accent-aqua tabular-nums shrink-0">
                        {formatCurrency(tier.amount, campaign.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-ink-3">
              <span>
                {isPool
                  ? `Pool distribution (${progressPct}%)`
                  : `Budget utilization (${progressPct}%)`}
              </span>
              <span className="font-mono tabular-nums break-words">
                {formatCurrency(campaign.spentAmount, campaign.currency)} used ·{' '}
                {formatCurrency(remaining, campaign.currency)} remaining
              </span>
            </div>
            <ProgressRail percent={progressPct} />
          </div>
        </section>

        {/* Reference Materials & Source Footage */}
        {(campaign.assets ?? []).length > 0 && (
          <CampaignMaterialsCard
            assets={campaign.assets ?? []}
            canAccessFootage={true}
          />
        )}

        {/* Delete Request Inline Confirmation */}
        {confirmingDelete && !campaign.deletionRequested && (
          <div className="p-4 rounded-[16px] border border-danger-border bg-danger-bg space-y-3">
            <p className="text-xs font-medium text-danger">
              Request campaign deletion (requires Admin approval)
            </p>
            <p className="text-xs text-ink-2 leading-relaxed">
              Your campaign will not be deleted immediately. An Admin will review your request and approve or reject the deletion.
            </p>
            <textarea
              rows={2}
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="Optional reason for deleting this campaign..."
              className="ts-input text-xs"
            />
            {actionError && <ErrorInline message={actionError} />}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleSendDeleteRequest}
                className="px-4 py-2 text-xs ts-danger-btn font-medium disabled:opacity-50"
              >
                {busy ? 'Sending request...' : 'Confirm Delete Request'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmingDelete(false);
                  setActionError('');
                }}
                className="px-4 py-2 text-xs ref-btn-outline disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {actionError && !confirmingDelete && <ErrorInline message={actionError} />}

        {/* Actions Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-line">
          <div className="flex flex-wrap items-center gap-2.5">
            {campaign.deletionRequested ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleCancelDeleteRequest}
                className="px-4 py-2 text-xs ref-btn-outline disabled:opacity-50"
              >
                {busy ? 'Cancelling...' : 'Cancel Delete Request'}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmingDelete(true)}
                className="px-4 py-2 text-xs ts-danger-btn inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" /> Request Delete
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                const target = campaign;
                closeClean();
                onManageFootage(target);
              }}
              className="px-4 py-2 text-xs ref-btn-outline"
            >
              Manage Footage ({(campaign.assets ?? []).length})
            </button>
            {(campaign.status === 'draft' || campaign.status === 'rejected') && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  await onSubmitDraft(campaign.id);
                  closeClean();
                }}
                className="px-5 py-2 text-xs ref-btn-primary disabled:opacity-50"
              >
                {campaign.status === 'rejected' ? 'Resubmit for Approval' : 'Submit for Approval'}
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
