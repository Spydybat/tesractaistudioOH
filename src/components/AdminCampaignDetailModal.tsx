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

export interface AdminCampaignDetail extends CampaignItem {
  brandEmail?: string;
  brandOwnerName?: string;
  brandCompanyName?: string;
}

export function AdminCampaignDetailModal({
  campaign,
  loading,
  onClose,
  onDecision,
  onOpenPaymentReview,
  onRequestApproveDelete,
  onDeclineDelete,
}: {
  campaign: AdminCampaignDetail | null;
  loading: boolean;
  onClose: () => void;
  onDecision: (id: number, status: string, featured?: boolean, reviewNotes?: string) => Promise<void>;
  onOpenPaymentReview: (c: AdminCampaignDetail) => void;
  onRequestApproveDelete: (c: AdminCampaignDetail) => void;
  onDeclineDelete: (id: number) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!campaign && !loading) return null;

  const isPool = campaign?.campaignType === 'pool';
  const viewUnit = campaign?.viewRateUnit && campaign.viewRateUnit > 0 ? campaign.viewRateUnit : 1000;
  const remaining = campaign
    ? Math.max(0, Number(campaign.totalBudget) - Number(campaign.spentAmount))
    : 0;
  const progressPct = campaign
    ? Math.min(100, Math.round((Number(campaign.spentAmount) / Math.max(1, Number(campaign.totalBudget))) * 100))
    : 0;

  async function act(fn: () => Promise<void>) {
    setErr('');
    setBusy(true);
    try {
      await fn();
      setNote('');
    } catch {
      setErr('Could not complete action. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell
      open={Boolean(campaign) || loading}
      onClose={() => {
        if (busy) return;
        setNote('');
        setErr('');
        onClose();
      }}
      title={campaign?.title || 'Loading campaign...'}
      subtitle={
        campaign
          ? `${campaign.brandDisplayName || 'Brand'} · ${campaign.category} · ${isPool ? 'Pool Type' : 'View Type'}`
          : undefined
      }
      maxWidth="max-w-3xl"
    >
      {loading || !campaign ? (
        <div className="py-12 text-center text-sm text-ink-3">Loading full campaign brief...</div>
      ) : (
        <div className="space-y-5 min-w-0">
          <div className="overflow-hidden rounded-[16px] border border-line bg-inset">
            <CampaignCover
              coverKey={campaign.coverImageKey}
              alt={campaign.title}
              className="w-full aspect-[16/9] max-h-56"
            />
            <div className="px-4 py-3 border-t border-line bg-surface flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <StatusLabel status={campaign.status} />
                {campaign.featured && (
                  <span className="font-medium text-accent-aqua">Featured</span>
                )}
                {campaign.paymentTypeNeedsReview && (
                  <span className="font-medium text-danger">Needs Payment Type Review</span>
                )}
                {campaign.deletionRequested && (
                  <span className="inline-flex items-center gap-1 font-medium text-danger">
                    <AlertCircle className="w-3.5 h-3.5" /> Deletion Requested
                  </span>
                )}
              </div>
              <span className="text-ink-4">
                {campaign.createdAt ? `Created ${formatDate(campaign.createdAt)}` : ''}
              </span>
            </div>
          </div>

          {campaign.deletionRequested && (
            <div className="p-3.5 rounded-[14px] border border-danger-border bg-danger-bg text-xs space-y-1">
              <p className="font-medium text-danger">Brand requested permanent deletion</p>
              <p className="text-ink-2 break-words">
                {campaign.deletionReason ? `Reason: "${campaign.deletionReason}"` : 'No reason provided.'}
              </p>
            </div>
          )}

          {/* Brand owner contact & counts */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs min-w-0">
            <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0 sm:col-span-2">
              <p className="text-ink-4">Brand Account</p>
              <p className="mt-0.5 font-medium text-ink break-words">
                {campaign.brandOwnerName || campaign.brandDisplayName}
                {campaign.brandCompanyName ? ` · ${campaign.brandCompanyName}` : ''}
              </p>
              {campaign.brandEmail && (
                <p className="mt-0.5 font-mono text-[11px] text-ink-3 break-all">{campaign.brandEmail}</p>
              )}
            </div>
            <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
              <p className="text-ink-4">Clippers / Clips</p>
              <p className="mt-0.5 font-mono text-ink tabular-nums">
                {campaign.clipperCount ?? 0} / {campaign.submissionCount ?? 0}
              </p>
            </div>
            <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
              <p className="text-ink-4">Schedule</p>
              <p className="mt-0.5 font-mono text-ink tabular-nums break-words">
                {formatDate(campaign.startDate)} – {formatDate(campaign.endDate)}
              </p>
            </div>
          </div>

          {/* Brief & Rules */}
          <section className="rounded-[16px] border border-line bg-surface p-4 sm:p-5 space-y-3 text-xs min-w-0">
            <h3 className="text-sm font-medium text-ink">Brief &amp; Rules</h3>
            <div className="min-w-0">
              <p className="text-ink-4">Summary</p>
              <p className="text-ink-2 mt-0.5 leading-relaxed whitespace-pre-line break-words">
                {campaign.summary || '—'}
              </p>
            </div>
            <div className="pt-2 border-t border-line-soft min-w-0">
              <p className="text-ink-4">Description</p>
              <p className="text-ink-2 mt-0.5 leading-relaxed whitespace-pre-line break-words">
                {campaign.description || '—'}
              </p>
            </div>
            <div className="pt-2 border-t border-line-soft min-w-0">
              <p className="text-ink-4">Eligible Platforms</p>
              <p className="text-ink font-medium mt-0.5 break-words">
                Platform - {(campaign.allowedPlatforms ?? []).map((p) => PLATFORM_LABELS[p] ?? p).join(' · ') || '—'}
              </p>
            </div>
            <div className="pt-2 border-t border-line-soft min-w-0">
              <p className="text-ink-4">Editing &amp; Submission Rules</p>
              <p className="text-ink-2 mt-0.5 leading-relaxed whitespace-pre-line break-words">
                {campaign.rules || '—'}
              </p>
            </div>
            {campaign.prohibitedRules && (
              <div className="pt-2 border-t border-line-soft min-w-0">
                <p className="text-danger">Prohibited Content</p>
                <p className="text-ink-3 mt-0.5 leading-relaxed whitespace-pre-line break-words">
                  {campaign.prohibitedRules}
                </p>
              </div>
            )}
          </section>

          {/* Payment summary */}
          <section className="rounded-[16px] border border-line bg-surface p-4 sm:p-5 space-y-3 text-xs min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-ink">
                {isPool ? 'Pool Type Configuration' : 'View Type Configuration'}
              </h3>
              <span className="font-mono text-ink-3">{campaign.currency}</span>
            </div>
            {isPool ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
                <div className="p-3 rounded-[12px] border border-accent-aqua/30 ts-callout-aqua">
                  <p className="text-ink-3">Total Pool</p>
                  <p className="mt-1 font-mono font-medium text-accent-aqua tabular-nums">
                    {formatCurrency(campaign.totalBudget, campaign.currency)}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Allocation</p>
                  <p className="mt-1 font-medium text-ink break-words">
                    {POOL_METHOD_LABELS[campaign.poolAllocationMethod ?? 'unconfigured'] ?? 'Unconfigured'}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Min Views</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">
                    {formatNumber(campaign.poolMinViewsPerClipper ?? 0)}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Individual Cap</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">
                    {campaign.poolIndividualCap
                      ? formatCurrency(campaign.poolIndividualCap, campaign.currency)
                      : 'No cap'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
                <div className="p-3 rounded-[12px] border border-accent-aqua/30 ts-callout-aqua">
                  <p className="text-ink-3">Rate / {formatViewRateUnit(viewUnit)}</p>
                  <p className="mt-1 font-mono font-medium text-accent-aqua tabular-nums">
                    {formatCurrency(campaign.cpmRate, campaign.currency)}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Total Budget</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">
                    {formatCurrency(campaign.totalBudget, campaign.currency)}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Min Views</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">
                    {formatNumber(campaign.minViewsThreshold)}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Max / Clip</p>
                  <p className="mt-1 font-mono text-ink tabular-nums">
                    {campaign.maxPayoutPerClip
                      ? formatCurrency(campaign.maxPayoutPerClip, campaign.currency)
                      : 'Uncapped'}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-ink-3">
                <span>Utilization ({progressPct}%)</span>
                <span className="font-mono tabular-nums break-words">
                  {formatCurrency(campaign.spentAmount, campaign.currency)} used ·{' '}
                  {formatCurrency(remaining, campaign.currency)} remaining
                </span>
              </div>
              <ProgressRail percent={progressPct} />
            </div>
          </section>

          {/* Attached Assets */}
          {(campaign.assets ?? []).length > 0 && (
            <CampaignMaterialsCard assets={campaign.assets ?? []} canAccessFootage={true} />
          )}

          {/* Review note & moderation actions */}
          <section className="rounded-[16px] border border-line bg-inset p-4 space-y-3 text-xs min-w-0">
            <label className="block">
              <span className="text-ink-3 font-medium">Admin Review Note (optional, sent with decision)</span>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g., Approved after verifying footage rights, or specify what needs fixing..."
                className="ts-input mt-1.5"
              />
            </label>
            {campaign.adminReviewNotes && (
              <p className="text-[11px] text-ink-4 break-words">
                Previous note: {campaign.adminReviewNotes}
              </p>
            )}
            {err && <ErrorInline message={err} />}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-line-soft">
              <div className="flex flex-wrap items-center gap-2">
                {campaign.poolDistributionStatus !== 'distributed' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const target = campaign;
                      onClose();
                      onOpenPaymentReview(target);
                    }}
                    className="px-3.5 py-2 ref-btn-outline disabled:opacity-50"
                  >
                    {campaign.paymentTypeNeedsReview ? 'Review Payment Type' : 'Edit Payment Type'}
                  </button>
                )}
                {campaign.deletionRequested ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const target = campaign;
                        onClose();
                        onRequestApproveDelete(target);
                      }}
                      className="px-3.5 py-2 ts-danger-btn font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Approve Delete
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => act(async () => {
                        await onDeclineDelete(campaign.id);
                        onClose();
                      })}
                      className="px-3.5 py-2 ref-btn-outline disabled:opacity-50"
                    >
                      Decline Delete
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const target = campaign;
                      onClose();
                      onRequestApproveDelete(target);
                    }}
                    className="px-3.5 py-2 ts-danger-btn disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {campaign.status === 'pending_approval' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act(async () => {
                      await onDecision(campaign.id, 'rejected', undefined, note.trim() || undefined);
                      onClose();
                    })}
                    className="px-4 py-2 ts-danger-btn font-medium disabled:opacity-50"
                  >
                    Reject
                  </button>
                )}
                {campaign.status === 'published' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act(async () => {
                      await onDecision(campaign.id, 'paused', undefined, note.trim() || undefined);
                      onClose();
                    })}
                    className="px-4 py-2 ref-btn-outline disabled:opacity-50"
                  >
                    Pause
                  </button>
                )}
                {campaign.status !== 'published' && campaign.poolDistributionStatus !== 'distributed' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act(async () => {
                      await onDecision(campaign.id, 'published', undefined, note.trim() || undefined);
                      onClose();
                    })}
                    className="px-4 py-2 ref-btn-primary disabled:opacity-50"
                  >
                    Approve &amp; Publish
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </ModalShell>
  );
}
