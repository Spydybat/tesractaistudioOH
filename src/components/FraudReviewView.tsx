import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSearch,
  History,
  Info,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  STATUS_LABELS,
  formatCompactNumber,
  formatCurrency,
  formatDate,
  formatNumber,
  formatViewRateUnit,
  isSafeHttpUrl,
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

function formatDateTime(value?: string | Date | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'verification.snapshot_added': 'Verification Snapshot Logged',
  'submission.flagged': 'Flagged for Review',
  'submission.unflagged': 'Flag Cleared',
  'submission.fraud_cleared': 'Marked Verified (False Alarm)',
  'submission.fraud_rejected': 'Rejected as Fraudulent',
  'submission.review_requested': 'Further Review Requested',
  'submission.rejected': 'Submission Rejected',
  'submission.finalized': 'Views Finalized & Credited',
  'submission.pool_verified': 'Views Verified (Pool Type)',
};

interface InvestigationData {
  submission: any;
  snapshots: any[];
  anomalySummary: {
    detectedAt: string | null;
    dayNumber: number | null;
    previousDayNumber?: number | null;
    previousViews: number | null;
    newViews: number | null;
    viewIncrease: number | null;
    growthRatePercent: number | null;
    intervalHours: number | null;
    flagSource: 'snapshot_flag' | 'manual_review_flag';
    verifierNote: string;
  };
  socialAccount: any | null;
  creatorStats: {
    total: number;
    verified: number;
    flagged: number;
    rejected: number;
    inVerification: number;
  };
  relatedSubmissions: any[];
  decisionHistory: any[];
}

export function FraudReviewView({
  queue,
  loading,
  error,
  onRefreshQueue,
  showToast,
}: {
  queue: any[];
  loading: boolean;
  error: string;
  onRefreshQueue: () => Promise<void> | void;
  showToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<InvestigationData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  // Admin decision state
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [pendingDecision, setPendingDecision] = useState<'mark_verified' | 'reject_fraud' | 'request_review' | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);

  const filteredQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queue.filter(
      (s) =>
        !q ||
        (s.videoTitle ?? '').toLowerCase().includes(q) ||
        (s.clipperName ?? '').toLowerCase().includes(q) ||
        (s.campaignTitle ?? '').toLowerCase().includes(q) ||
        (s.fraudReason ?? '').toLowerCase().includes(q),
    );
  }, [queue, search]);

  useEffect(() => {
    if (filteredQueue.length === 0) {
      setSelectedId(null);
      setDetail(null);
      return;
    }
    if (!selectedId || !filteredQueue.some((x) => x.id === selectedId)) {
      setSelectedId(filteredQueue[0].id);
    }
  }, [filteredQueue, selectedId]);

  const loadInvestigation = async (id: number) => {
    setDetailLoading(true);
    setDetailError('');
    setDecisionError('');
    try {
      const res = await authFetch(`/api/admin/submissions/${id}/investigation`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDetail(null);
        setDetailError(data.error || 'Could not load investigation dossier.');
        return;
      }
      setDetail(data as InvestigationData);
    } catch {
      setDetail(null);
      setDetailError('Failed to load investigation dossier.');
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (selectedId) {
      setDecisionReason('');
      loadInvestigation(selectedId);
    }
  }, [selectedId]);

  function openDecisionConfirm(decision: 'mark_verified' | 'reject_fraud' | 'request_review') {
    setDecisionError('');
    const trimmed = decisionReason.trim();
    if (trimmed.length < 5) {
      setDecisionError(
        decision === 'reject_fraud'
          ? 'Enter a mandatory fraud rejection reason (at least 5 characters).'
          : 'Enter a clear decision reason or investigation note (at least 5 characters).',
      );
      return;
    }
    setPendingDecision(decision);
  }

  async function executeDecision() {
    if (!pendingDecision || !detail?.submission) return;
    setDecisionBusy(true);
    setDecisionError('');
    try {
      const res = await authFetch(`/api/admin/submissions/${detail.submission.id}/fraud-decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision: pendingDecision,
          reason: decisionReason.trim(),
          expectedUpdatedAt: detail.submission.updatedAt,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDecisionError(data.error || 'Could not save decision.');
        showToast('error', data.error || 'Could not save decision.');
        setPendingDecision(null);
        return;
      }

      const toastMsg =
        pendingDecision === 'mark_verified'
          ? 'Flag cleared and submission returned to 7-day verification.'
          : pendingDecision === 'reject_fraud'
            ? 'Submission rejected as fraudulent and recorded in audit log.'
            : 'Investigation note saved. Submission remains flagged for review.';

      showToast('success', toastMsg);
      setPendingDecision(null);
      setDecisionReason('');
      await onRefreshQueue();
      if (pendingDecision === 'request_review') {
        await loadInvestigation(detail.submission.id);
      }
    } catch {
      setDecisionError('Network error while recording decision.');
      showToast('error', 'Failed to record decision.');
      setPendingDecision(null);
    } finally {
      setDecisionBusy(false);
    }
  }

  const sub = detail?.submission ?? null;
  const snapshotsByDay = useMemo(() => {
    const map = new Map<number, any>();
    for (const sn of detail?.snapshots ?? []) {
      map.set(Number(sn.dayNumber), sn);
    }
    return map;
  }, [detail?.snapshots]);

  const maxRecordedViews = useMemo(() => {
    const vals = (detail?.snapshots ?? []).map((s) => Number(s.recordedViews || 0));
    return Math.max(1, ...vals);
  }, [detail?.snapshots]);

  const isPool = sub?.campaignType === 'pool';
  const viewUnit = sub?.viewRateUnit && sub.viewRateUnit > 0 ? sub.viewRateUnit : 1000;
  const anomaly = detail?.anomalySummary;

  const confirmConfig = pendingDecision
    ? pendingDecision === 'mark_verified'
      ? {
          title: 'Mark as Verified (Clear False Alarm)',
          description:
            'This clears the fraud flag, logs your reason in the Audit Log, and returns the submission to the 7-day verification workflow. Payout will NOT be finalized automatically.',
          confirmLabel: 'Clear Flag & Restore',
          danger: false,
        }
      : pendingDecision === 'reject_fraud'
        ? {
            title: 'Reject Submission as Fraudulent',
            description: `This permanently rejects "${sub?.videoTitle}", sets eligible views and earnings to 0 (protecting campaign budget), notifies the creator, and records your decision in the Audit Log.`,
            confirmLabel: 'Confirm Fraud Rejection',
            danger: true,
          }
        : {
            title: 'Request Further Review',
            description:
              'This keeps the submission flagged, preserves all existing snapshots and evidence, appends your investigation note, and logs the action in the Audit Log.',
            confirmLabel: 'Save Review Note',
            danger: false,
          }
    : null;

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow="Operations"
        title="Fraud & Risk Review"
        description="Inspect flagged evidence, analyze 7-day checkpoint anomalies, review creator history, and record audited moderation decisions."
        actions={
          <button
            type="button"
            onClick={async () => {
              await onRefreshQueue();
              if (selectedId) await loadInvestigation(selectedId);
            }}
            className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        }
      />

      {error && <ErrorInline message={error} />}

      <div className="relative max-w-md min-w-0">
        <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search flagged clip, creator, campaign, or reason..."
          className="ts-input pl-10"
        />
      </div>

      {loading ? (
        <TableSkeleton rows={5} />
      ) : filteredQueue.length === 0 ? (
        <EmptyState
          title="No flagged submissions pending investigation"
          description="Submissions flagged during 7-day view verification appear here for complete evidence review and decision logging."
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start min-w-0">
          {/* Flagged Queue */}
          <aside className="xl:col-span-4 ref-card overflow-hidden min-w-0">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between text-xs">
              <span className="font-medium text-ink">Flagged Queue</span>
              <span className="font-mono text-danger tabular-nums">{filteredQueue.length} pending</span>
            </div>
            <div className="divide-y divide-line-soft max-h-[78vh] overflow-y-auto">
              {filteredQueue.map((s) => {
                const active = selectedId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors min-w-0 ${
                      active ? 'ts-row-selected' : 'hover:bg-subtle'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <StatusLabel status={s.status} />
                      <span className="font-mono text-ink-3 tabular-nums shrink-0">
                        D{s.verificationDay}/7 · {formatCompactNumber(s.currentTrackedViews)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-medium text-ink break-words line-clamp-2 leading-snug">
                      {s.videoTitle || `Submission #${s.id}`}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-4 break-words">
                      {s.clipperName} · {s.campaignTitle}
                    </p>
                    {s.fraudReason && (
                      <p className="mt-1.5 text-[11px] text-danger line-clamp-2 break-words">
                        {s.fraudReason}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Investigation Dossier */}
          <div className="xl:col-span-8 space-y-5 min-w-0">
            {detailLoading ? (
              <TableSkeleton rows={6} />
            ) : detailError ? (
              <ErrorInline message={detailError} />
            ) : !sub || !detail ? (
              <EmptyState
                title="Select a flagged submission"
                description="Choose a clip from the queue to inspect its full investigation dossier."
              />
            ) : (
              <>
                {/* A. Submission Overview */}
                <section className="ref-card p-5 sm:p-6 space-y-4 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-line">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-accent-aqua">
                        A. Submission Overview
                      </p>
                      <h3 className="text-lg font-medium text-ink break-words leading-snug">
                        {sub.videoTitle || `Submission #${sub.id}`}
                      </h3>
                      <p className="text-xs text-ink-3 break-words">
                        {sub.clipperName} · {sub.campaignTitle}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <StatusLabel status={sub.status} />
                      {isSafeHttpUrl(sub.videoUrl) && (
                        <a
                          href={sub.videoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          Open Original Video <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs min-w-0">
                    <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                      <p className="text-ink-4">Creator</p>
                      <p className="mt-0.5 font-medium text-ink break-words">{sub.clipperName}</p>
                      <p className="font-mono text-[11px] text-ink-4 break-all">{sub.clipperEmail}</p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                      <p className="text-ink-4">Campaign &amp; Payment Model</p>
                      <p className="mt-0.5 font-medium text-ink break-words">{sub.campaignTitle}</p>
                      <p className="font-mono text-[11px] text-accent-aqua mt-0.5">
                        {isPool
                          ? `Pool Type · ${formatCurrency(sub.campaignBudget, sub.campaignCurrency)}`
                          : `View Type · ${formatCurrency(sub.campaignCpm, sub.campaignCurrency)} / ${formatViewRateUnit(viewUnit)}`}
                      </p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                      <p className="text-ink-4">Current Recorded Views</p>
                      <p className="mt-0.5 font-mono text-base font-medium text-ink tabular-nums">
                        {formatNumber(sub.currentTrackedViews)}
                      </p>
                      <p className="text-[11px] text-ink-4">
                        Day {sub.verificationDay} of 7
                      </p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                      <p className="text-ink-4">Submitted Date</p>
                      <p className="mt-0.5 font-mono text-ink-2">{formatDateTime(sub.createdAt)}</p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                      <p className="text-ink-4">Social Platform</p>
                      <p className="mt-0.5 text-ink font-medium capitalize">{sub.platform}</p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                      <p className="text-ink-4">Verification Status</p>
                      <p className="mt-0.5 text-ink font-medium">
                        {STATUS_LABELS[sub.status] ?? sub.status}
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-[12px] border border-line bg-inset text-xs min-w-0">
                    <p className="text-ink-4">Original Submitted URL</p>
                    {isSafeHttpUrl(sub.videoUrl) ? (
                      <a
                        href={sub.videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 font-mono text-[11px] text-accent-blue hover:text-accent-aqua break-all inline-flex items-center gap-1"
                      >
                        {sub.videoUrl} <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ) : (
                      <p className="mt-0.5 font-mono text-[11px] text-ink-3 break-all">{sub.videoUrl}</p>
                    )}
                  </div>
                </section>

                {/* B. Fraud Detection Summary */}
                <section className="ref-card p-5 sm:p-6 space-y-4 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-danger">
                        B. Fraud Detection Summary
                      </p>
                      <h3 className="text-base font-medium text-ink mt-1">
                        Flagged — Pending Investigation (Not Confirmed Fraud)
                      </h3>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-danger-border bg-danger-bg text-[11px] font-medium text-danger shrink-0">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {anomaly?.flagSource === 'snapshot_flag' ? 'Snapshot Review Flag' : 'Manual Review Flag'}
                    </span>
                  </div>

                  <div className="p-4 rounded-[14px] border border-danger-border bg-danger-bg text-xs space-y-1.5">
                    <p className="font-medium text-danger">Exact Flag Reason</p>
                    <p className="text-ink break-words leading-relaxed">
                      {sub.fraudReason || anomaly?.verifierNote || 'No explicit flag reason recorded.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs min-w-0">
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-ink-4">Risk Status</p>
                      <p className="mt-0.5 font-medium text-ink">Under Investigation</p>
                      <p className="text-[11px] text-ink-4 mt-0.5">No automated risk score configured</p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-ink-4">Flagged Checkpoint Date</p>
                      <p className="mt-0.5 font-mono text-ink">
                        {anomaly?.detectedAt
                          ? `${formatDateTime(anomaly.detectedAt)} (Day ${anomaly.dayNumber})`
                          : 'Manual flag (no snapshot timestamp)'}
                      </p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-ink-4">Time Interval Between Checkpoints</p>
                      <p className="mt-0.5 font-mono text-ink tabular-nums">
                        {anomaly?.intervalHours !== null && anomaly?.intervalHours !== undefined
                          ? `${anomaly.intervalHours} hrs`
                          : 'Not available'}
                      </p>
                      {anomaly?.previousDayNumber != null && anomaly?.dayNumber != null && (
                        <p className="text-[11px] font-mono text-ink-4 mt-0.5">
                          Day {anomaly.previousDayNumber} → Day {anomaly.dayNumber} (by recorded time)
                        </p>
                      )}
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-ink-4">
                        Previous Recorded Views
                        {anomaly?.previousDayNumber != null ? ` (Day ${anomaly.previousDayNumber})` : ''}
                      </p>
                      <p className="mt-0.5 font-mono text-ink tabular-nums">
                        {anomaly?.previousViews !== null && anomaly?.previousViews !== undefined
                          ? formatNumber(anomaly.previousViews)
                          : 'Not recorded'}
                      </p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-ink-4">
                        New Recorded Views
                        {anomaly?.dayNumber != null ? ` (Day ${anomaly.dayNumber})` : ''}
                      </p>
                      <p className="mt-0.5 font-mono text-ink tabular-nums">
                        {anomaly?.newViews !== null && anomaly?.newViews !== undefined
                          ? formatNumber(anomaly.newViews)
                          : formatNumber(sub.currentTrackedViews)}
                      </p>
                    </div>
                    <div className="p-3 rounded-[12px] border border-line bg-inset">
                      <p className="text-ink-4">
                        Calculated Change &amp; Growth Rate
                        {anomaly?.previousDayNumber != null && anomaly?.dayNumber != null
                          ? ` (Day ${anomaly.previousDayNumber} → Day ${anomaly.dayNumber})`
                          : ''}
                      </p>
                      <p className="mt-0.5 font-mono text-danger font-medium tabular-nums">
                        {anomaly?.viewIncrease !== null && anomaly?.viewIncrease !== undefined
                          ? `${anomaly.viewIncrease >= 0 ? '+' : ''}${formatNumber(anomaly.viewIncrease)}`
                          : 'Not available'}
                        {anomaly?.growthRatePercent !== null && anomaly?.growthRatePercent !== undefined
                          ? ` (${anomaly.growthRatePercent >= 0 ? '+' : ''}${anomaly.growthRatePercent}%)`
                          : ''}
                      </p>
                    </div>
                  </div>
                </section>

                {/* C. Seven-Day Verification History */}
                <section className="ref-card p-5 sm:p-6 space-y-4 min-w-0">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-accent-aqua">
                      C. Seven-Day Verification History
                    </p>
                    <h3 className="text-base font-medium text-ink mt-1">
                      Checkpoint Timeline (Days 1–7)
                    </h3>
                  </div>

                  {/* Compact responsive bar chart for saved checkpoints */}
                  <div className="grid grid-cols-7 gap-2 items-end pt-2">
                    {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                      const snap = snapshotsByDay.get(day);
                      const pct = snap ? Math.max(10, Math.round((Number(snap.recordedViews || 0) / maxRecordedViews) * 100)) : 0;
                      return (
                        <div key={day} className="flex flex-col items-center gap-1.5 min-w-0">
                          <div className="w-full h-20 rounded-[10px] border border-line bg-inset flex items-end p-1 overflow-hidden">
                            {snap ? (
                              <div
                                className={`w-full rounded-[6px] transition-all ${
                                  snap.suspiciousFlag ? 'bg-danger' : 'bg-accent-aqua'
                                }`}
                                style={{ height: `${pct}%` }}
                              />
                            ) : (
                              <div className="w-full h-1 rounded-full bg-line-soft" />
                            )}
                          </div>
                          <span className={`font-mono text-[10px] ${snap?.suspiciousFlag ? 'text-danger font-medium' : 'text-ink-4'}`}>
                            D{day}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="divide-y divide-line-soft border-t border-line-soft">
                    {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                      const snap = snapshotsByDay.get(day);
                      const hasChronological = snap && snap.deltaSincePrevRecorded !== undefined;
                      const delta = snap
                        ? hasChronological
                          ? Number(snap.deltaSincePrevRecorded)
                          : Number(snap.deltaViews ?? snap.recordedViews)
                        : null;
                      const prevDayLabel =
                        snap && snap.previousRecordedDay != null
                          ? `vs Day ${snap.previousRecordedDay}`
                          : snap
                            ? 'initial entry'
                            : '';
                      const intervalLabel =
                        snap && snap.intervalHoursSincePrevRecorded != null
                          ? ` · ${snap.intervalHoursSincePrevRecorded}h`
                          : '';
                      return (
                        <div
                          key={day}
                          className={`py-3 px-3 rounded-[10px] my-1 flex flex-wrap items-start justify-between gap-3 text-xs min-w-0 ${
                            snap?.suspiciousFlag ? 'bg-danger-bg border border-danger-border' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`font-mono font-medium ${snap?.suspiciousFlag ? 'text-danger' : 'text-accent-aqua'}`}>
                                Day {day}
                              </span>
                              {snap ? (
                                <>
                                  <span className="font-mono text-[11px] text-ink-4">
                                    {formatDateTime(snap.recordedAt)}
                                  </span>
                                  <span
                                    className={`text-[11px] font-medium ${
                                      snap.suspiciousFlag ? 'text-danger' : 'text-ink-2'
                                    }`}
                                  >
                                    {snap.suspiciousFlag ? 'Abnormal / Flagged' : 'Recorded'}
                                  </span>
                                </>
                              ) : (
                                <span className="text-[11px] text-ink-4 italic">Not recorded</span>
                              )}
                            </div>
                            {(snap?.verifierNote || snap?.isLate) && (
                              <p className="text-ink-3 break-words">
                                {snap?.isLate && (
                                  <span className="font-medium text-amber-400 mr-1.5">Late entry ·</span>
                                )}
                                {snap?.verifierNote}
                              </p>
                            )}
                            {snap?.proofUrl && isSafeHttpUrl(snap.proofUrl) && (
                              <a
                                href={snap.proofUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-accent-blue hover:underline font-mono break-all"
                              >
                                Checkpoint proof <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <p className="font-mono font-medium text-ink tabular-nums">
                              {snap ? formatNumber(snap.recordedViews) : '—'}
                            </p>
                            <p className={`font-mono text-[11px] tabular-nums ${snap?.suspiciousFlag ? 'text-danger' : 'text-ink-4'}`}>
                              {delta !== null
                                ? `${delta >= 0 ? '+' : ''}${formatNumber(delta)} ${prevDayLabel}${intervalLabel}`
                                : 'Not recorded'}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* D. Evidence & Investigation */}
                <section className="ref-card p-5 sm:p-6 space-y-4 min-w-0">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-accent-aqua">
                      D. Evidence &amp; Investigation
                    </p>
                    <h3 className="text-base font-medium text-ink mt-1 flex items-center gap-2">
                      <FileSearch className="w-4 h-4 text-accent-aqua" /> Supporting Records
                    </h3>
                  </div>

                  <div className="p-3.5 rounded-[12px] border border-line bg-inset text-xs flex items-start gap-2.5 text-ink-3">
                    <Info className="w-4 h-4 text-accent-blue shrink-0 mt-0.5" />
                    <span>
                      Audience authenticity, bot activity, and geographic distribution are <strong className="text-ink font-medium">not automatically verified</strong> by TESRACT. Decisions must rely on direct video inspection, saved view checkpoints, and creator history below.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs min-w-0">
                    <div className="p-3.5 rounded-[12px] border border-line bg-inset space-y-1.5 min-w-0">
                      <p className="text-ink-4 font-medium">Creator Submission History</p>
                      <div className="grid grid-cols-2 gap-2 pt-1 font-mono tabular-nums">
                        <span className="text-ink-2">Total: <strong className="text-ink">{detail.creatorStats.total}</strong></span>
                        <span className="text-accent-aqua">Verified: <strong>{detail.creatorStats.verified}</strong></span>
                        <span className="text-danger">Flagged: <strong>{detail.creatorStats.flagged}</strong></span>
                        <span className="text-ink-3">Rejected: <strong>{detail.creatorStats.rejected}</strong></span>
                      </div>
                      <p className="text-[11px] text-ink-4 pt-1">
                        Account status: <span className="capitalize text-ink-2">{sub.clipperStatus}</span> · Joined {formatDate(sub.clipperJoinedAt)}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-[12px] border border-line bg-inset space-y-1.5 min-w-0">
                      <p className="text-ink-4 font-medium">Linked Social Account</p>
                      {detail.socialAccount ? (
                        <>
                          <p className="text-ink font-medium break-words">
                            {detail.socialAccount.handle}{' '}
                            <span className="text-ink-4 font-normal capitalize">({detail.socialAccount.platform})</span>
                          </p>
                          <p className="font-mono text-[11px] text-ink-3 tabular-nums">
                            {formatNumber(detail.socialAccount.followersCount)} followers ·{' '}
                            {detail.socialAccount.verified ? 'Verified handle' : 'Unverified handle'}
                          </p>
                          {isSafeHttpUrl(detail.socialAccount.profileUrl) && (
                            <a
                              href={detail.socialAccount.profileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-accent-blue hover:underline font-mono break-all"
                            >
                              Open profile <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </>
                      ) : (
                        <p className="text-ink-4">No linked social account attached to this submission.</p>
                      )}
                    </div>
                  </div>

                  {sub.reviewNotes && (
                    <div className="p-3.5 rounded-[12px] border border-line bg-inset text-xs space-y-1">
                      <p className="text-ink-4 font-medium">Previous Admin Review Notes</p>
                      <p className="text-ink-2 whitespace-pre-line break-words leading-relaxed font-mono text-[11px]">
                        {sub.reviewNotes}
                      </p>
                    </div>
                  )}

                  {detail.relatedSubmissions.length > 0 && (
                    <div className="space-y-2 text-xs">
                      <p className="text-ink-4 font-medium">Other Clips by This Creator in Same Campaign</p>
                      <div className="divide-y divide-line-soft rounded-[12px] border border-line bg-inset overflow-hidden">
                        {detail.relatedSubmissions.map((rs) => (
                          <div key={rs.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-ink-2 break-words min-w-0 flex-1">{rs.videoTitle}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono text-ink-4 tabular-nums">
                                {formatCompactNumber(rs.currentTrackedViews)}
                              </span>
                              <StatusLabel status={rs.status} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>

                {/* E. Admin Decision Actions */}
                <section className="ref-card p-5 sm:p-6 space-y-4 border border-accent-aqua/30 min-w-0">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-accent-aqua">
                      E. Admin Decision Actions
                    </p>
                    <h3 className="text-base font-medium text-ink mt-1">Record Moderation Decision</h3>
                    <p className="text-xs text-ink-3 mt-1">
                      A clear reason is mandatory for every action. Decisions cannot be cleared silently and are permanently recorded in the Audit Log.
                    </p>
                  </div>

                  <label className="block text-xs">
                    <span className="text-ink-2 font-medium">
                      Decision Reason / Investigation Note *
                    </span>
                    <textarea
                      rows={3}
                      value={decisionReason}
                      onChange={(e) => {
                        setDecisionReason(e.target.value);
                        if (decisionError) setDecisionError('');
                      }}
                      placeholder="Summarize your video review findings, evidence checked, or reason for rejection / further review..."
                      className="ts-input mt-1.5"
                    />
                  </label>

                  {decisionError && <ErrorInline message={decisionError} />}

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={decisionBusy}
                      onClick={() => openDecisionConfirm('mark_verified')}
                      className="px-4 py-2.5 text-xs ref-btn-primary inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /> Mark as Verified
                    </button>
                    <button
                      type="button"
                      disabled={decisionBusy}
                      onClick={() => openDecisionConfirm('request_review')}
                      className="px-4 py-2.5 text-xs ref-btn-outline inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Clock className="w-3.5 h-3.5" /> Request Further Review
                    </button>
                    <button
                      type="button"
                      disabled={decisionBusy}
                      onClick={() => openDecisionConfirm('reject_fraud')}
                      className="px-4 py-2.5 text-xs ts-danger-btn font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject as Fraudulent
                    </button>
                  </div>
                </section>

                {/* F. Decision History */}
                <section className="ref-card p-5 sm:p-6 space-y-4 min-w-0">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-accent-aqua">
                      F. Decision History
                    </p>
                    <h3 className="text-base font-medium text-ink mt-1 flex items-center gap-2">
                      <History className="w-4 h-4 text-accent-aqua" /> Audit Trail ({detail.decisionHistory.length})
                    </h3>
                  </div>

                  {detail.decisionHistory.length === 0 ? (
                    <p className="text-xs text-ink-4">No audit entries recorded for this submission yet.</p>
                  ) : (
                    <div className="divide-y divide-line-soft border-t border-line-soft text-xs">
                      {detail.decisionHistory.map((h) => {
                        const meta = (h.metadata ?? {}) as Record<string, any>;
                        const Icon =
                          h.action === 'submission.fraud_rejected' || h.action === 'submission.rejected'
                            ? ShieldAlert
                            : h.action === 'submission.fraud_cleared' || h.action === 'submission.finalized'
                              ? CheckCircle2
                              : Clock;
                        return (
                          <div key={h.id} className="py-3 flex items-start gap-3 min-w-0">
                            <Icon className="w-4 h-4 text-accent-aqua shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-ink">
                                  {AUDIT_ACTION_LABELS[h.action] ?? h.action}
                                </span>
                                <span className="font-mono text-[11px] text-ink-4 shrink-0">
                                  {formatDateTime(h.createdAt)}
                                </span>
                              </div>
                              <p className="text-[11px] text-ink-4 font-mono break-all">
                                {h.actorEmail} ({h.actorRole})
                                {meta.previousStatus && meta.newStatus
                                  ? ` · ${STATUS_LABELS[meta.previousStatus] ?? meta.previousStatus} → ${STATUS_LABELS[meta.newStatus] ?? meta.newStatus}`
                                  : ''}
                              </p>
                              {meta.reason && (
                                <p className="text-ink-2 break-words pt-0.5">{String(meta.reason)}</p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(confirmConfig)}
        title={confirmConfig?.title ?? ''}
        subtitle={sub?.videoTitle}
        description={confirmConfig?.description ?? ''}
        confirmLabel={confirmConfig?.confirmLabel ?? 'Confirm'}
        danger={confirmConfig?.danger}
        busy={decisionBusy}
        onConfirm={executeDecision}
        onCancel={() => setPendingDecision(null)}
      />
    </div>
  );
}
