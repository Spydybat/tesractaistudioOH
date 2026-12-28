import { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, RefreshCw, Wallet } from 'lucide-react';
import {
  PLATFORM_LABELS,
  STATUS_LABELS,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  isSafeHttpUrl,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { ErrorInline, StatusLabel } from './UiPrimitives.tsx';

export function AdminClipperDetailPage({
  clipperId,
  onBack,
  onOpenCampaign,
  onToggleStatus,
  onAdjustWallet,
  showToast,
}: {
  clipperId: number;
  onBack: () => void;
  onOpenCampaign: (campaignId: number) => void;
  onToggleStatus: (clipper: any) => void;
  onAdjustWallet: (clipper: any) => void;
  showToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`/api/admin/clippers/${clipperId}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to load clipper profile.');
      setData(json);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load clipper profile.';
      setError(msg);
      showToast('error', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [clipperId]);

  if (loading) {
    return (
      <div className="space-y-5">
        <button type="button" onClick={onBack} className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Clippers
        </button>
        <div className="rounded-[20px] border border-line bg-surface p-12 text-center text-sm text-ink-3">
          Loading clipper profile...
        </div>
      </div>
    );
  }

  if (error || !data?.clipper) {
    return (
      <div className="space-y-5">
        <button type="button" onClick={onBack} className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Clippers
        </button>
        <ErrorInline message={error || 'Clipper not found.'} />
      </div>
    );
  }

  const { clipper, socialAccounts, participations, submissions, withdrawals, performance } = data;

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Clippers
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={load} className="px-3 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => onAdjustWallet(clipper)}
            className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5"
          >
            <Wallet className="w-3.5 h-3.5" /> Adjust Wallet
          </button>
          <button
            type="button"
            onClick={() => onToggleStatus(clipper)}
            className={`px-4 py-2 text-xs ${clipper.status === 'active' ? 'ts-danger-btn' : 'ref-btn-primary'}`}
          >
            {clipper.status === 'active' ? 'Suspend Account' : 'Reactivate Account'}
          </button>
        </div>
      </div>

      {/* Account Information */}
      <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-medium tracking-[-0.025em] text-ink break-words">
                {clipper.displayName || 'Clipper'}
              </h1>
              <StatusLabel status={clipper.status} />
            </div>
            <p className="font-mono text-xs text-ink-3 break-all">{clipper.email}</p>
          </div>
          <span className="text-xs font-mono text-ink-4">Registered {formatDateTime(clipper.createdAt)}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-line-soft text-xs">
          <div>
            <p className="text-ink-4">City / Phone</p>
            <p className="mt-0.5 text-ink">{[clipper.city, clipper.phone].filter(Boolean).join(' · ') || '—'}</p>
          </div>
          <div>
            <p className="text-ink-4">Payout Method</p>
            <p className="mt-0.5 text-ink uppercase font-mono">{clipper.payoutMethod || 'upi'}</p>
          </div>
          <div className="min-w-0">
            <p className="text-ink-4">UPI / Bank</p>
            <p className="mt-0.5 font-mono text-ink break-all">
              {clipper.payoutMethod === 'bank_transfer'
                ? [clipper.bankName, clipper.bankAccountNumber].filter(Boolean).join(' · ') || '—'
                : clipper.upiId || '—'}
            </p>
          </div>
          <div>
            <p className="text-ink-4">Available Balance</p>
            <p className="mt-0.5 font-mono text-accent-aqua tabular-nums">
              {formatCurrency(performance.availableBalanceInr, 'INR')}
              {performance.availableBalanceUsd > 0 ? ` · ${formatCurrency(performance.availableBalanceUsd, 'USD')}` : ''}
            </p>
          </div>
        </div>

        {(socialAccounts ?? []).length > 0 && (
          <div className="pt-3 border-t border-line-soft">
            <p className="text-xs text-ink-4 mb-2">Connected Social Accounts</p>
            <div className="flex flex-wrap gap-2">
              {socialAccounts.map((sa: any) => (
                <a
                  key={sa.id}
                  href={isSafeHttpUrl(sa.profileUrl) ? sa.profileUrl : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-full border border-line bg-inset text-xs text-ink inline-flex items-center gap-1.5 hover:border-line-strong"
                >
                  <span className="capitalize text-ink-3">{sa.platform}</span>
                  <span className="font-mono">{sa.handle}</span>
                  <span className="text-ink-4">({formatNumber(sa.followersCount)})</span>
                  <ExternalLink className="w-3 h-3 text-ink-4" />
                </a>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Performance Summary */}
      <section className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Submissions</p>
          <p className="mt-1 text-2xl font-mono text-ink tabular-nums">{performance.totalSubmissions}</p>
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Approved Clips</p>
          <p className="mt-1 text-2xl font-mono text-accent-aqua tabular-nums">{performance.approvedClips}</p>
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Rejected / Flagged</p>
          <p className="mt-1 text-2xl font-mono text-danger tabular-nums">
            {performance.rejectedClips} / {performance.flaggedClips}
          </p>
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Verified Views</p>
          <p className="mt-1 text-2xl font-mono text-accent-aqua tabular-nums">
            {formatNumber(performance.totalVerifiedViews)}
          </p>
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Eligible Earnings</p>
          <p className="mt-1 text-sm font-mono text-ink tabular-nums">
            {formatCurrency(performance.eligibleEarningsInr, 'INR')}
          </p>
          {performance.eligibleEarningsUsd > 0 && (
            <p className="text-xs font-mono text-ink-3 tabular-nums">{formatCurrency(performance.eligibleEarningsUsd, 'USD')}</p>
          )}
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Paid / Pending</p>
          <p className="mt-1 text-sm font-mono text-ink tabular-nums">
            {formatCurrency(performance.paidEarningsInr, 'INR')} / {formatCurrency(performance.pendingEarningsInr, 'INR')}
          </p>
          {(performance.paidEarningsUsd > 0 || performance.pendingEarningsUsd > 0) && (
            <p className="text-xs font-mono text-ink-3 tabular-nums">
              {formatCurrency(performance.paidEarningsUsd, 'USD')} / {formatCurrency(performance.pendingEarningsUsd, 'USD')}
            </p>
          )}
        </div>
      </section>

      {/* Campaign Participation */}
      <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
        <h2 className="text-base font-medium text-ink">Campaign Participation ({participations.length})</h2>
        {participations.length === 0 ? (
          <p className="text-xs text-ink-4">This Clipper has not joined any campaigns yet.</p>
        ) : (
          <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
            {participations.map((p: any) => (
              <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink text-sm">{p.campaignTitle}</span>
                    <StatusLabel status={p.status} />
                  </div>
                  <p className="text-ink-3">
                    {p.brandDisplayName} · {p.campaignType === 'pool' ? 'Pool Type' : 'View Type'} · Joined {formatDate(p.joinedAt)}
                  </p>
                </div>
                <button type="button" onClick={() => onOpenCampaign(p.campaignId)} className="px-3 py-1.5 ref-btn-outline shrink-0">
                  Open Campaign
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Clip Submission History */}
      <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
        <h2 className="text-base font-medium text-ink">Clip Submission History ({submissions.length})</h2>
        {submissions.length === 0 ? (
          <p className="text-xs text-ink-4">No clips submitted yet.</p>
        ) : (
          <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
            {submissions.map((s: any) => (
              <div key={s.id} className="p-4 space-y-2 bg-surface text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink text-sm break-words">{s.videoTitle || `Submission #${s.id}`}</span>
                      <StatusLabel status={s.status} />
                    </div>
                    <p className="text-ink-3">
                      {s.campaignTitle} · {PLATFORM_LABELS[s.platform] ?? s.platform} · Submitted {formatDate(s.createdAt)}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p className="text-ink">{formatNumber(s.currentTrackedViews)} tracked views</p>
                    <p className="text-ink-4">
                      Day {s.verificationDay}/7 · {formatCurrency(s.calculatedEarnings, s.currency)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {isSafeHttpUrl(s.videoUrl) && (
                    <a
                      href={s.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent-aqua hover:underline inline-flex items-center gap-1 break-all"
                    >
                      Open Submitted Video <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  )}
                  <span className="text-ink-4">Verification: {STATUS_LABELS[s.status] ?? s.status}</span>
                </div>
                {(s.fraudReason || s.reviewNotes) && (
                  <p className={`text-[11px] break-words ${s.status === 'rejected' || s.status === 'flagged' ? 'text-danger' : 'text-ink-4'}`}>
                    {s.fraudReason ? `Flag reason: ${s.fraudReason}` : ''}
                    {s.fraudReason && s.reviewNotes ? ' · ' : ''}
                    {s.reviewNotes ? `Admin note: ${s.reviewNotes}` : ''}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Withdrawal History */}
      <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
        <h2 className="text-base font-medium text-ink">Withdrawal History ({withdrawals.length})</h2>
        {withdrawals.length === 0 ? (
          <p className="text-xs text-ink-4">No withdrawal requests recorded for this Clipper.</p>
        ) : (
          <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
            {withdrawals.map((w: any) => (
              <div key={w.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-surface text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium text-ink tabular-nums">
                      {formatCurrency(w.amount, w.currency)}
                    </span>
                    <StatusLabel status={w.status} />
                  </div>
                  <p className="text-ink-3 uppercase font-mono text-[11px]">
                    {w.payoutMethod} · Requested {formatDateTime(w.createdAt)}
                  </p>
                  {w.adminNotes && <p className="text-ink-4 break-words">Note: {w.adminNotes}</p>}
                </div>
                <div className="text-right font-mono text-[11px] text-ink-3 shrink-0">
                  {w.paymentRecord ? (
                    <>
                      <p className="text-accent-aqua">UTR: {w.paymentRecord.utrReference}</p>
                      <p className="text-ink-4">Paid {formatDateTime(w.paymentRecord.paidAt)}</p>
                    </>
                  ) : (
                    <span className="text-ink-4">No payment ref yet</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
