import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Film,
  Minus,
  ShieldAlert,
  X,
} from 'lucide-react';
import { STATUS_LABELS, getCoverImage, statusTextColor } from '../lib/domain.ts';

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: { type: 'success' | 'error'; message: string } | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  return (
    <div
      role="status"
      className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 text-sm rounded-[16px] border backdrop-blur-xl max-w-md ts-panel-enter ts-toast ${
        toast.type === 'success' ? 'border-accent-aqua/35' : 'border-danger-border'
      }`}
    >
      {toast.type === 'success' ? (
        <CheckCircle2 className="w-4 h-4 text-accent-aqua shrink-0" />
      ) : (
        <AlertCircle className="w-4 h-4 text-danger shrink-0" />
      )}
      <span className="flex-1 leading-snug text-ink">{toast.message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="text-ink-3 hover:text-ink transition-colors p-0.5 shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function CampaignCover({
  coverKey,
  alt,
  className = 'w-full h-44',
}: {
  coverKey?: string | null;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverKey]);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-surface-alt text-ink-4 ${className}`}
      >
        <Film className="w-6 h-6 mb-1.5 text-accent-aqua/75" />
        <span className="text-xs px-3 text-center truncate max-w-full">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={getCoverImage(coverKey)}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}

export function StatusLabel({ status }: { status: string }) {
  const color = statusTextColor(status);
  const label = STATUS_LABELS[status] ?? status;

  const isSuccess = ['published', 'verified', 'paid', 'approved', 'active', 'resolved'].includes(status);
  const isError = ['flagged', 'rejected', 'suspended'].includes(status);
  const isPending = ['pending_approval', 'in_verification', 'submitted', 'pending', 'processing', 'in_progress', 'open'].includes(status);

  const pillSurface = isSuccess
    ? 'ts-pill-success'
    : isError
      ? 'ts-pill-error'
      : isPending
        ? 'ts-pill-pending'
        : 'ts-pill-neutral';

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium whitespace-nowrap ${pillSurface} ${color}`}
    >
      {isSuccess ? (
        <CheckCircle2 className="w-3 h-3 shrink-0" />
      ) : isError ? (
        <ShieldAlert className="w-3 h-3 shrink-0" />
      ) : isPending ? (
        <Clock className="w-3 h-3 shrink-0" />
      ) : (
        <Minus className="w-3 h-3 shrink-0" />
      )}
      <span>{label}</span>
    </span>
  );
}

export function ProgressRail({
  percent,
  className = '',
}: {
  percent: number;
  className?: string;
}) {
  const safe = Math.max(0, Math.min(100, percent));
  return (
    <div className={`h-1.5 w-full overflow-hidden rounded-full ts-budget-track ${className}`}>
      <div
        className="h-full rounded-full ts-budget-fill transition-all duration-300"
        style={{ width: `${safe}%` }}
      />
    </div>
  );
}

export function MetricLedger({
  items,
}: {
  items: { label: string; value: string; hint?: string; accent?: boolean }[];
}) {
  const cols =
    items.length === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : items.length === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : items.length === 5
          ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
          : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';

  return (
    <div className={`grid ${cols} gap-4`}>
      {items.map((item) => (
        <div
          key={item.label}
          className={`p-5 rounded-[20px] border transition-colors min-w-0 ${
            item.accent ? 'ts-metric-accent' : 'ref-card'
          }`}
        >
          <p className="text-xs font-medium text-ink-3">{item.label}</p>
          <p
            className={`mt-2 text-2xl sm:text-[26px] font-medium tracking-[-0.02em] tabular-nums font-mono truncate ${
              item.accent ? 'ref-gradient-text' : 'text-ink'
            }`}
          >
            {item.value}
          </p>
          {item.hint && (
            <p className="mt-1.5 text-[11px] text-ink-4 truncate">{item.hint}</p>
          )}
        </div>
      ))}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-line">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-xs font-medium text-accent-aqua mb-1.5">{eyebrow}</p>
        )}
        <h2 className="text-2xl sm:text-3xl font-normal tracking-[-0.025em] text-ink">
          {title}
        </h2>
        {description && (
          <p className="mt-1.5 text-sm text-ink-3 max-w-2xl leading-relaxed">{description}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2.5 shrink-0 flex-wrap">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="ref-card px-6 py-14 text-center">
      <p className="text-base font-medium text-ink">{title}</p>
      <p className="mt-1.5 text-sm max-w-md mx-auto text-ink-3 leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-6 px-5 py-2.5 text-xs ref-btn-primary whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="ref-card divide-y divide-line-soft overflow-hidden">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-14 px-5 flex items-center gap-4 animate-pulse">
          <div className="h-3 w-1/4 ts-skeleton-bar rounded-full" />
          <div className="h-3 w-1/6 ts-skeleton-bar-alt rounded-full" />
          <div className="h-3 w-1/5 ts-skeleton-bar rounded-full ml-auto" />
        </div>
      ))}
    </div>
  );
}

export function ModalShell({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 ts-overlay backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-[24px] ts-modal ts-panel-enter overflow-hidden min-w-0`}
      >
        <div className="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 sm:py-5 border-b border-line shrink-0 min-w-0">
          <div className="min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-medium tracking-[-0.015em] text-ink break-words leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-ink-3 mt-1 break-words leading-relaxed">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-2 rounded-full text-ink-3 hover:text-ink hover:bg-subtle-hover transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 sm:p-6 overflow-y-auto overflow-x-hidden flex-1 min-w-0">
          {children}
        </div>
      </div>
    </div>
  );
}

export function ErrorInline({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2.5 px-4 py-3 rounded-[14px] ts-error-box text-sm">
      <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
      <span>{message}</span>
    </div>
  );
}
