import { useMemo, useState } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileArchive,
  Link2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  STATUS_LABELS,
  exportToCsv,
  formatCompactNumber,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  isSafeHttpUrl,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import {
  EmptyState,
  ErrorInline,
  MetricLedger,
  ModalShell,
  PageHeader,
  StatusLabel,
  TableSkeleton,
} from './UiPrimitives.tsx';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const TX_TYPE_LABELS: Record<string, string> = {
  earning_credit: 'Earning Credit',
  withdrawal_hold: 'Withdrawal Hold',
  withdrawal_paid: 'Withdrawal Paid',
  withdrawal_refund: 'Withdrawal Refund',
  admin_adjustment: 'Manual Adjustment',
};

export function PaginationBar({
  page,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (next: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-ink-3">
      <span className="font-mono tabular-nums">
        Showing {start}–{end} of {totalItems}
      </span>
      <div className="inline-flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="px-3 py-1.5 ref-btn-outline inline-flex items-center gap-1 disabled:opacity-40"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Prev
        </button>
        <span className="font-mono tabular-nums px-1 text-ink-2">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        className="px-3 py-1.5 ref-btn-outline inline-flex items-center gap-1 disabled:opacity-40"
        >
          Next <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ConfirmActionModal({
  open,
  title,
  subtitle,
  description,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}) {
  return (
    <ModalShell
      open={open}
      onClose={() => {
        if (!busy) onCancel();
      }}
      title={title}
      subtitle={subtitle}
      maxWidth="max-w-md"
    >
      <div className="space-y-5 text-xs">
        <div
          className={`p-4 rounded-[14px] border leading-relaxed ${
            danger
              ? 'border-danger-border bg-danger-bg text-ink-2'
              : 'border-line bg-inset text-ink-2'
          }`}
        >
          {description}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 ref-btn-outline disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`px-5 py-2 font-medium disabled:opacity-50 ${
              danger ? 'ts-danger-btn' : 'ref-btn-primary'
            }`}
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function PlatformActivityView({
  registrations,
  loading,
  error,
  onRefresh,
  onOpenBrand,
  onOpenClipper,
}: {
  registrations: Array<{
    id: number;
    displayName: string;
    companyName?: string;
    email: string;
    role: 'brand' | 'clipper' | string;
    status: string;
    createdAt: string;
  }>;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onOpenBrand?: (brandId: number) => void;
  onOpenClipper?: (clipperId: number) => void;
}) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'brand' | 'clipper'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 16;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (registrations ?? [])
      .filter((u) => {
        if (u.role !== 'brand' && u.role !== 'clipper') return false;
        const okRole = roleFilter === 'all' || u.role === roleFilter;
        const okStatus = statusFilter === 'all' || u.status === statusFilter;
        const okQ =
          !q ||
          (u.displayName ?? '').toLowerCase().includes(q) ||
          (u.companyName ?? '').toLowerCase().includes(q) ||
          (u.email ?? '').toLowerCase().includes(q);
        return okRole && okStatus && okQ;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [registrations, search, roleFilter, statusFilter]);

  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const brandCount = (registrations ?? []).filter((r) => r.role === 'brand').length;
  const clipperCount = (registrations ?? []).filter((r) => r.role === 'clipper').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title="Platform Activity"
        description="New account registrations only — newly registered Brands and Clippers in chronological order."
        actions={
          <button
            type="button"
            onClick={onRefresh}
            className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        }
      />

      {error && <ErrorInline message={error} />}

      <MetricLedger
        items={[
          { label: 'Total New Accounts', value: String(brandCount + clipperCount), accent: true },
          { label: 'Brands Registered', value: String(brandCount) },
          { label: 'Clippers Registered', value: String(clipperCount) },
        ]}
      />

      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1 max-w-md min-w-0">
          <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, company, or email..."
            className="ts-input pl-10"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'all', label: 'All Accounts' },
            { key: 'brand', label: 'Brands' },
            { key: 'clipper', label: 'Clippers' },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => {
                setRoleFilter(f.key as typeof roleFilter);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors ${
                roleFilter === f.key
                  ? 'ts-toggle-active border-transparent'
                  : 'border-line text-ink-3 hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as typeof statusFilter);
            setPage(1);
          }}
          className="ts-input md:w-40 text-xs"
          aria-label="Filter account status"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching registrations"
          description="New Brand and Clipper account sign-ups will appear here."
        />
      ) : (
        <>
          <div className="ref-card divide-y divide-line-soft overflow-hidden">
            {pageItems.map((u) => {
              const display =
                u.role === 'brand' && u.companyName
                  ? `${u.companyName} (${u.displayName || 'Owner'})`
                  : u.displayName || 'Unnamed User';
              const canOpen = (u.role === 'brand' && onOpenBrand) || (u.role === 'clipper' && onOpenClipper);
              return (
                <div
                  key={u.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-subtle transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {u.role === 'brand' ? (
                      <Building2 className="w-4 h-4 text-accent-aqua shrink-0 mt-0.5" />
                    ) : (
                      <UserPlus className="w-4 h-4 text-accent-blue shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {canOpen ? (
                          <button
                            type="button"
                            onClick={() =>
                              u.role === 'brand' ? onOpenBrand?.(u.id) : onOpenClipper?.(u.id)
                            }
                            className="text-sm font-medium text-ink hover:text-accent-aqua transition-colors text-left break-words"
                          >
                            {display}
                          </button>
                        ) : (
                          <span className="text-sm font-medium text-ink break-words">{display}</span>
                        )}
                        <StatusLabel status={u.status} />
                      </div>
                      <p className="font-mono text-[11px] text-ink-3 break-all">{u.email}</p>
                    </div>
                  </div>
                  <div className="flex sm:flex-col sm:items-end justify-between gap-1 shrink-0">
                    <span className="font-medium text-ink-2 capitalize">{u.role}</span>
                    <span className="font-mono text-[11px] text-ink-4 tabular-nums">
                      {formatDateTime(u.createdAt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <PaginationBar
            page={page}
            totalItems={filtered.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}

export function AdminAssetsView({
  assets,
  loading,
  error,
  onRefresh,
  onOpenCampaign,
  onOpenBrand,
  showToast,
}: {
  assets: any[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onOpenCampaign?: (campaignId: number) => void;
  onOpenBrand?: (brandId: number) => void;
  showToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'upload' | 'external_link'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'source_footage' | 'reference'>('all');
  const [editing, setEditing] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({
    label: '',
    provider: '',
    assetCategory: 'source_footage' as 'source_footage' | 'reference',
    externalUrl: '',
  });
  const [editBusy, setEditBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = assets.filter((a) => {
      const okType = typeFilter === 'all' || a.assetType === typeFilter;
      const okCat = categoryFilter === 'all' || a.assetCategory === categoryFilter;
      const okQ =
        !q ||
        (a.label ?? '').toLowerCase().includes(q) ||
        (a.originalFilename ?? '').toLowerCase().includes(q) ||
        (a.campaignTitle ?? '').toLowerCase().includes(q) ||
        (a.brandDisplayName ?? '').toLowerCase().includes(q) ||
        (a.brandCompanyName ?? '').toLowerCase().includes(q) ||
        (a.brandEmail ?? '').toLowerCase().includes(q);
      return okType && okCat && okQ;
    });

    const map = new Map<
      number,
      {
        campaignId: number;
        campaignTitle: string;
        campaignStatus: string;
        brandId: number;
        brandLabel: string;
        brandEmail: string;
        items: any[];
      }
    >();
    for (const a of list) {
      let g = map.get(a.campaignId);
      if (!g) {
        g = {
          campaignId: a.campaignId,
          campaignTitle: a.campaignTitle,
          campaignStatus: a.campaignStatus,
          brandId: a.brandId,
          brandLabel: a.brandCompanyName || a.brandDisplayName || a.brandName || 'Brand',
          brandEmail: a.brandEmail || '',
          items: [],
        };
        map.set(a.campaignId, g);
      }
      g.items.push(a);
    }
    return Array.from(map.values());
  }, [assets, search, typeFilter, categoryFilter]);

  async function handleDownload(asset: any) {
    if (asset.assetType !== 'upload') return;
    setDownloadingId(asset.id);
    try {
      const res = await authFetch(`/api/campaigns/${asset.campaignId}/assets/${asset.id}/download`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast('error', data.error || 'Could not download file.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = asset.originalFilename || asset.label || 'asset';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('success', 'Asset download started.');
      onRefresh();
    } catch {
      showToast('error', 'Download failed.');
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setEditBusy(true);
    try {
      const payload: Record<string, unknown> = {
        label: editForm.label,
        provider: editForm.provider,
        assetCategory: editForm.assetCategory,
      };
      if (editing.assetType === 'external_link') {
        payload['externalUrl'] = editForm.externalUrl;
      }
      const res = await authFetch(`/api/admin/campaigns/${editing.campaignId}/assets/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not update asset.');
        return;
      }
      showToast('success', 'Asset updated and recorded in Audit Logs.');
      setEditing(null);
      onRefresh();
    } finally {
      setEditBusy(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      const res = await authFetch(`/api/brand/campaigns/${deleteTarget.campaignId}/assets/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not remove asset.');
        return;
      }
      showToast('success', `Removed "${deleteTarget.label}".`);
      setDeleteTarget(null);
      onRefresh();
    } finally {
      setDeleteBusy(false);
    }
  }

  const totalUploads = assets.filter((a) => a.assetType === 'upload').length;
  const totalLinks = assets.filter((a) => a.assetType === 'external_link').length;
  const totalBytes = assets.reduce((sum, a) => sum + Number(a.fileSizeBytes || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Footage & Assets"
        description="Authorized brand footage and reference materials organized around their associated campaigns."
        actions={
          <button
            type="button"
            onClick={onRefresh}
            className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        }
      />

      {error && <ErrorInline message={error} />}

      <MetricLedger
        items={[
          { label: 'Total Assets', value: String(assets.length), accent: true },
          { label: 'Campaigns With Assets', value: String(grouped.length) },
          { label: 'Direct Uploads', value: String(totalUploads), hint: formatBytes(totalBytes) },
          { label: 'External Links', value: String(totalLinks) },
        ]}
      />

      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1 max-w-md min-w-0">
          <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search file, campaign, or brand..."
            className="ts-input pl-10"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)}
          className="ts-input md:w-48 text-xs"
          aria-label="Filter by asset category"
        >
          <option value="all">All Categories</option>
          <option value="source_footage">Source Footage</option>
          <option value="reference">Reference Materials</option>
        </select>
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'all', label: 'All Methods' },
            { key: 'upload', label: 'Direct Upload' },
            { key: 'external_link', label: 'External Link' },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setTypeFilter(f.key as typeof typeFilter)}
              className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors ${
                typeFilter === f.key
                  ? 'ts-toggle-active border-transparent'
                  : 'border-line text-ink-3 hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={5} />
      ) : grouped.length === 0 ? (
        <EmptyState
          title="No assets match your filter"
          description="Uploaded brand footage and attached external links appear here grouped by campaign."
        />
      ) : (
        <div className="space-y-4 min-w-0">
          {grouped.map((group) => (
            <section key={group.campaignId} className="ref-card overflow-hidden">
              <div className="px-5 py-3.5 bg-inset border-b border-line-soft flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenCampaign ? (
                      <button
                        type="button"
                        onClick={() => onOpenCampaign(group.campaignId)}
                        className="text-sm font-medium text-ink hover:text-accent-aqua transition-colors text-left"
                      >
                        {group.campaignTitle}
                      </button>
                    ) : (
                      <span className="text-sm font-medium text-ink">{group.campaignTitle}</span>
                    )}
                    <StatusLabel status={group.campaignStatus} />
                  </div>
                  <p className="text-ink-3">
                    Uploaded by{' '}
                    {onOpenBrand && group.brandId ? (
                      <button
                        type="button"
                        onClick={() => onOpenBrand(group.brandId)}
                        className="text-ink font-medium hover:text-accent-aqua hover:underline"
                      >
                        {group.brandLabel}
                      </button>
                    ) : (
                      <span className="text-ink font-medium">{group.brandLabel}</span>
                    )}{' '}
                    {group.brandEmail ? `(${group.brandEmail})` : ''} · {group.items.length} asset{group.items.length === 1 ? '' : 's'}
                  </p>
                </div>
                {onOpenCampaign && (
                  <button
                    type="button"
                    onClick={() => onOpenCampaign(group.campaignId)}
                    className="px-3 py-1.5 ref-btn-outline shrink-0"
                  >
                    Manage in Campaign
                  </button>
                )}
              </div>

              <div className="divide-y divide-line-soft">
                {group.items.map((a) => (
                  <div key={a.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {a.assetType === 'upload' ? (
                        <FileArchive className="w-4 h-4 text-accent-aqua shrink-0 mt-0.5" />
                      ) : (
                        <Link2 className="w-4 h-4 text-accent-blue shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-medium text-ink break-words">{a.label}</p>
                        <p className="text-ink-3">
                          {a.assetCategory === 'reference' ? 'Reference' : 'Source Footage'} ·{' '}
                          {a.assetType === 'upload' ? 'Direct Upload' : 'External Link'} · {a.provider}
                          {a.assetType === 'upload' ? ` · ${formatBytes(a.fileSizeBytes)}` : ''} ·{' '}
                          <span className="text-accent-aqua">Available</span>
                        </p>
                        {a.externalUrl && isSafeHttpUrl(a.externalUrl) && (
                          <p className="font-mono text-[11px] text-ink-4 break-all">{a.externalUrl}</p>
                        )}
                        {a.originalFilename && a.assetType === 'upload' && (
                          <p className="font-mono text-[11px] text-ink-4 break-all">{a.originalFilename}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {a.assetType === 'upload' ? (
                        <button
                          type="button"
                          disabled={downloadingId === a.id}
                          onClick={() => handleDownload(a)}
                          className="px-3 py-1.5 ref-btn-outline inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" /> {downloadingId === a.id ? 'Downloading...' : 'Download'}
                        </button>
                      ) : isSafeHttpUrl(a.externalUrl) ? (
                        <a
                          href={a.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 ref-btn-outline inline-flex items-center gap-1"
                        >
                          Open <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(a);
                          setEditForm({
                            label: a.label,
                            provider: a.provider || '',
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
                        onClick={() => setDeleteTarget(a)}
                        className="px-3 py-1.5 ts-danger-btn inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <ModalShell open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit Campaign Asset" maxWidth="max-w-md">
        <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
          <label className="block">
            <span className="text-ink-3">Label</span>
            <input className="ts-input mt-1" required value={editForm.label} onChange={(e) => setEditForm({ ...editForm, label: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-ink-3">Category</span>
            <select className="ts-input mt-1" value={editForm.assetCategory} onChange={(e) => setEditForm({ ...editForm, assetCategory: e.target.value as 'source_footage' | 'reference' })}>
              <option value="source_footage">Source Footage</option>
              <option value="reference">Reference Material</option>
            </select>
          </label>
          <label className="block">
            <span className="text-ink-3">Provider</span>
            <input className="ts-input mt-1" required value={editForm.provider} onChange={(e) => setEditForm({ ...editForm, provider: e.target.value })} />
          </label>
          {editing?.assetType === 'external_link' && (
            <label className="block">
              <span className="text-ink-3">External HTTPS URL</span>
              <input className="ts-input mt-1" type="url" required value={editForm.externalUrl} onChange={(e) => setEditForm({ ...editForm, externalUrl: e.target.value })} />
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 ref-btn-outline">Cancel</button>
            <button type="submit" disabled={editBusy} className="px-5 py-2 ref-btn-primary disabled:opacity-50">
              {editBusy ? 'Saving...' : 'Save Asset'}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title="Remove Campaign Asset"
        subtitle={deleteTarget?.label}
        description="Removing this asset deletes it from the campaign and removes any uploaded file from storage. This action is recorded in Audit Logs."
        confirmLabel="Remove Asset"
        danger
        busy={deleteBusy}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

export function AdminLedgerView({
  ledger,
  loading,
  error,
  onRefresh,
  onOpenAdjustForUser,
}: {
  ledger: {
    transactions: any[];
    summary: {
      INR: { credited: number; holds: number; refunded: number; adjustments: number; netBalance: number };
      USD: { credited: number; holds: number; refunded: number; adjustments: number; netBalance: number };
    };
  } | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onOpenAdjustForUser: (user: { id: number; displayName: string; email: string }) => void;
}) {
  const [search, setSearch] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState<'all' | 'INR' | 'USD'>('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<any | null>(null);
  const PAGE_SIZE = 15;

  const transactions = ledger?.transactions ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      const okCur = currencyFilter === 'all' || t.currency === currencyFilter;
      const okType = typeFilter === 'all' || t.txType === typeFilter;
      const okQ =
        !q ||
        String(t.id).includes(q) ||
        (t.userName ?? '').toLowerCase().includes(q) ||
        (t.userEmail ?? '').toLowerCase().includes(q) ||
        (t.referenceNote ?? '').toLowerCase().includes(q);
      return okCur && okType && okQ;
    });
  }, [transactions, search, currencyFilter, typeFilter]);

  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Finance"
        title="Financial Ledger"
        description="Immutable record of all earning credits, withdrawal holds, refunds, and manual wallet adjustments."
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'tesract-financial-ledger.csv',
                  ['ID', 'User', 'Email', 'Currency', 'Type', 'Amount', 'Balance After', 'Reference Note', 'Created At'],
                  filtered.map((t) => [
                    t.id,
                    t.userName,
                    t.userEmail,
                    t.currency,
                    t.txType,
                    t.amount,
                    t.balanceAfter,
                    t.referenceNote,
                    t.createdAt,
                  ]),
                )
              }
              className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </>
        }
      />

      {error && <ErrorInline message={error} />}

      {ledger && !loading && (
        <MetricLedger
          items={[
            {
              label: 'Net Liability (INR)',
              value: formatCurrency(ledger.summary.INR.netBalance, 'INR'),
              hint: `Credited ${formatCurrency(ledger.summary.INR.credited, 'INR')}`,
              accent: true,
            },
            {
              label: 'Net Liability (USD)',
              value: formatCurrency(ledger.summary.USD.netBalance, 'USD'),
              hint: `Credited ${formatCurrency(ledger.summary.USD.credited, 'USD')}`,
              accent: true,
            },
            {
              label: 'Holds & Refunds (INR)',
              value: formatCurrency(Math.abs(ledger.summary.INR.holds), 'INR'),
              hint: `Refunded ${formatCurrency(ledger.summary.INR.refunded, 'INR')}`,
            },
            {
              label: 'Manual Adjustments',
              value: formatCurrency(ledger.summary.INR.adjustments, 'INR'),
              hint: `USD ${formatCurrency(ledger.summary.USD.adjustments, 'USD')}`,
            },
          ]}
        />
      )}

      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1 max-w-md min-w-0">
          <Search className="pointer-events-none w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 z-10" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search user, email, ID, or reference note..."
            className="ts-input pl-10"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="ts-input md:w-52 text-xs"
          aria-label="Filter by transaction type"
        >
          <option value="all">All Transaction Types</option>
          {Object.entries(TX_TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <div className="inline-flex gap-1 rounded-full border border-line bg-surface-alt p-1">
          {(['all', 'INR', 'USD'] as const).map((cur) => (
            <button
              key={cur}
              type="button"
              onClick={() => {
                setCurrencyFilter(cur);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors ${
                currencyFilter === cur ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
              }`}
            >
              {cur === 'all' ? 'All' : cur}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No ledger entries match"
          description="Try adjusting your filters or search term to inspect wallet transactions."
        />
      ) : (
        <>
          <div className="ref-card divide-y divide-line-soft overflow-hidden">
            {pageItems.map((tx) => {
              const amt = Number(tx.amount);
              const toneClass = amt > 0 ? 'text-accent-aqua' : amt < 0 ? 'text-danger' : 'text-ink-3';
              const signPrefix = amt > 0 ? '+' : '';
              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => setSelected(tx)}
                  className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-subtle transition-colors text-xs min-w-0"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-ink-4">#{tx.id}</span>
                      <span className="font-medium text-ink break-words">
                        {TX_TYPE_LABELS[tx.txType] ?? tx.txType}
                      </span>
                      <span className="text-ink-4">·</span>
                      <span className="text-ink-2 break-words">{tx.userName}</span>
                    </div>
                    <p className="text-[11px] text-ink-4 break-words">
                      {tx.referenceNote || '—'}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <p className={`font-mono font-medium tabular-nums text-sm ${toneClass}`}>
                      {signPrefix}
                      {formatCurrency(amt, tx.currency)}
                    </p>
                    <p className="font-mono text-[11px] text-ink-4 tabular-nums">
                      Bal {formatCurrency(tx.balanceAfter, tx.currency)} · {formatDate(tx.createdAt)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
          <PaginationBar
            page={page}
            totalItems={filtered.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </>
      )}

      <ModalShell
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Ledger Entry #${selected.id}` : 'Ledger Entry'}
        subtitle={selected ? `${TX_TYPE_LABELS[selected.txType] ?? selected.txType} · ${formatDate(selected.createdAt)}` : ''}
        maxWidth="max-w-md"
      >
        {selected && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">Amount</p>
                <p
                  className={`mt-0.5 font-mono text-sm font-medium tabular-nums ${
                    Number(selected.amount) > 0
                      ? 'text-accent-aqua'
                      : Number(selected.amount) < 0
                        ? 'text-danger'
                        : 'text-ink-3'
                  }`}
                >
                  {Number(selected.amount) > 0 ? '+' : ''}
                  {formatCurrency(selected.amount, selected.currency)}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset">
                <p className="text-ink-4">Balance After</p>
                <p className="mt-0.5 font-mono text-sm text-ink tabular-nums">
                  {formatCurrency(selected.balanceAfter, selected.currency)}
                </p>
              </div>
            </div>
            <div className="p-3 rounded-[12px] border border-line bg-inset space-y-1">
              <p className="text-ink-4">Account</p>
              <p className="text-ink font-medium">{selected.userName}</p>
              <p className="font-mono text-[11px] text-ink-3 break-all">{selected.userEmail}</p>
            </div>
            <div className="p-3 rounded-[12px] border border-line bg-inset space-y-1">
              <p className="text-ink-4">Reference Note</p>
              <p className="text-ink-2 break-words">{selected.referenceNote || '—'}</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-line-soft">
              <button
                type="button"
                onClick={() => {
                  const target = {
                    id: selected.userId,
                    displayName: selected.userName,
                    email: selected.userEmail,
                  };
                  setSelected(null);
                  onOpenAdjustForUser(target);
                }}
                className="px-4 py-2 ref-btn-outline"
              >
                New Adjustment
              </button>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-4 py-2 ref-btn-primary"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
}

export function AdminReportsView({
  overview,
  campaigns,
  payments,
  ledgerTransactions,
  loading,
  error,
  onRefresh,
}: {
  overview: { stats: Record<string, number> } | null;
  campaigns: any[];
  payments: any[];
  ledgerTransactions: any[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
}) {
  const statusCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of campaigns) {
      map[c.status] = (map[c.status] ?? 0) + 1;
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [campaigns]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform"
        title="Reports & Analytics"
        description="Live database aggregates and downloadable operational exports for accounting and audits."
        actions={
          <button
            type="button"
            onClick={onRefresh}
            className="px-4 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        }
      />

      {error && <ErrorInline message={error} />}

      {loading || !overview ? (
        <TableSkeleton rows={5} />
      ) : (
        <>
          <MetricLedger
            items={[
              {
                label: 'Registered Accounts',
                value: String((overview.stats.brandsCount ?? 0) + (overview.stats.clippersCount ?? 0)),
                hint: `${overview.stats.brandsCount ?? 0} Brands · ${overview.stats.clippersCount ?? 0} Clippers`,
              },
              {
                label: 'Verified Views',
                value: formatCompactNumber(overview.stats.verifiedViews ?? 0),
                hint: `${overview.stats.verifiedSubs ?? 0} verified/paid clips`,
                accent: true,
              },
              {
                label: 'Total Settled (INR)',
                value: formatCurrency(overview.stats.totalPaidInr ?? 0, 'INR'),
                hint: `Eligible ${formatCurrency(overview.stats.totalEligibleInr ?? 0, 'INR')}`,
                accent: true,
              },
              {
                label: 'Total Settled (USD)',
                value: formatCurrency(overview.stats.totalPaidUsd ?? 0, 'USD'),
                hint: `Eligible ${formatCurrency(overview.stats.totalEligibleUsd ?? 0, 'USD')}`,
              },
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="ref-card p-5 space-y-4">
              <h3 className="text-sm font-medium text-ink">Campaign Breakdown</h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">View Type</p>
                  <p className="mt-1 font-mono text-lg text-ink tabular-nums">
                    {overview.stats.viewTypeCampaignsCount ?? 0}
                  </p>
                </div>
                <div className="p-3 rounded-[12px] border border-line bg-inset">
                  <p className="text-ink-4">Pool Type</p>
                  <p className="mt-1 font-mono text-lg text-ink tabular-nums">
                    {overview.stats.poolTypeCampaignsCount ?? 0}
                  </p>
                </div>
              </div>
              <div className="divide-y divide-line-soft text-xs">
                {statusCounts.map(([status, total]) => (
                  <div key={status} className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-ink-2">{STATUS_LABELS[status] ?? status}</span>
                    <span className="font-mono text-ink tabular-nums">{total}</span>
                  </div>
                ))}
                {statusCounts.length === 0 && (
                  <p className="py-4 text-ink-4">No campaigns recorded yet.</p>
                )}
              </div>
            </section>

            <section className="ref-card p-5 space-y-4">
              <h3 className="text-sm font-medium text-ink">Downloadable CSV Exports</h3>
              <p className="text-xs text-ink-3 leading-relaxed">
                Export live database snapshots for finance reconciliation, campaign reviews, and audit archiving.
              </p>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      'tesract-campaigns-report.csv',
                      ['ID', 'Title', 'Brand', 'Type', 'Status', 'Currency', 'Rate', 'Total Budget', 'Spent', 'Submissions', 'Clippers'],
                      campaigns.map((c) => [
                        c.id,
                        c.title,
                        c.brandDisplayName,
                        c.campaignType,
                        c.status,
                        c.currency,
                        c.cpmRate,
                        c.totalBudget,
                        c.spentAmount,
                        c.submissionCount ?? 0,
                        c.clipperCount ?? 0,
                      ]),
                    )
                  }
                  className="w-full px-4 py-3 text-xs ref-btn-outline flex items-center justify-between gap-3"
                >
                  <span>Campaigns Summary ({campaigns.length} rows)</span>
                  <Download className="w-4 h-4 text-accent-aqua shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      'tesract-payments-report.csv',
                      ['Payment ID', 'Withdrawal ID', 'User', 'Email', 'Currency', 'Amount', 'Method', 'UTR Reference', 'Paid At'],
                      payments.map((p) => [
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
                  className="w-full px-4 py-3 text-xs ref-btn-outline flex items-center justify-between gap-3"
                >
                  <span>Confirmed UTR Payments ({payments.length} rows)</span>
                  <Download className="w-4 h-4 text-accent-aqua shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      'tesract-financial-ledger.csv',
                      ['ID', 'User', 'Email', 'Currency', 'Type', 'Amount', 'Balance After', 'Reference Note', 'Created At'],
                      ledgerTransactions.map((t) => [
                        t.id,
                        t.userName,
                        t.userEmail,
                        t.currency,
                        t.txType,
                        t.amount,
                        t.balanceAfter,
                        t.referenceNote,
                        t.createdAt,
                      ]),
                    )
                  }
                  className="w-full px-4 py-3 text-xs ref-btn-outline flex items-center justify-between gap-3"
                >
                  <span>Financial Ledger ({ledgerTransactions.length} rows)</span>
                  <Download className="w-4 h-4 text-accent-aqua shrink-0" />
                </button>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
