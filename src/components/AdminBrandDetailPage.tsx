import { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, History, RefreshCw } from 'lucide-react';
import {
  CAMPAIGN_CHANGE_FIELD_LABELS,
  formatBytes,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  isSafeHttpUrl,
} from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { ErrorInline, StatusLabel } from './UiPrimitives.tsx';

export function AdminBrandDetailPage({
  brandId,
  onBack,
  onOpenCampaign,
  onToggleStatus,
  showToast,
}: {
  brandId: number;
  onBack: () => void;
  onOpenCampaign: (campaignId: number) => void;
  onToggleStatus: (brand: any) => void;
  showToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`/api/admin/brands/${brandId}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to load brand profile.');
      setData(json);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load brand profile.';
      setError(msg);
      showToast('error', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [brandId]);

  if (loading) {
    return (
      <div className="space-y-5">
        <button type="button" onClick={onBack} className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Brands
        </button>
        <div className="rounded-[20px] border border-line bg-surface p-12 text-center text-sm text-ink-3">
          Loading brand profile...
        </div>
      </div>
    );
  }

  if (error || !data?.brand) {
    return (
      <div className="space-y-5">
        <button type="button" onClick={onBack} className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Brands
        </button>
        <ErrorInline message={error || 'Brand not found.'} />
      </div>
    );
  }

  const { brand, performance, campaigns, assets, changeRequests, approvalHistory, accountActivity } = data;

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="px-3.5 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Brands
        </button>
        <div className="flex items-center gap-2">
          <button type="button" onClick={load} className="px-3 py-2 ref-btn-outline text-xs inline-flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => onToggleStatus(brand)}
            className={`px-4 py-2 text-xs ${brand.status === 'active' ? 'ts-danger-btn' : 'ref-btn-primary'}`}
          >
            {brand.status === 'active' ? 'Suspend Account' : 'Reactivate Account'}
          </button>
        </div>
      </div>

      {/* Brand Identity Card */}
      <section className="rounded-[20px] border border-line bg-surface p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-medium tracking-[-0.025em] text-ink break-words">
                {brand.companyName || brand.displayName || 'Brand'}
              </h1>
              <StatusLabel status={brand.status} />
            </div>
            <p className="text-sm text-ink-3 break-words">
              {brand.displayName} · <span className="font-mono text-xs">{brand.email}</span>
            </p>
          </div>
          <div className="text-xs text-ink-4 font-mono">
            Registered {formatDateTime(brand.createdAt)}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-line-soft text-xs">
          <div>
            <p className="text-ink-4">Category</p>
            <p className="mt-0.5 text-ink font-medium">{brand.companyCategory || '—'}</p>
          </div>
          <div>
            <p className="text-ink-4">City / Phone</p>
            <p className="mt-0.5 text-ink">{[brand.city, brand.phone].filter(Boolean).join(' · ') || '—'}</p>
          </div>
          <div>
            <p className="text-ink-4">Preferred Currency</p>
            <p className="mt-0.5 font-mono text-ink">{brand.preferredCurrency || 'INR'}</p>
          </div>
          <div className="min-w-0">
            <p className="text-ink-4">Website</p>
            {brand.companyWebsite && isSafeHttpUrl(brand.companyWebsite) ? (
              <a
                href={brand.companyWebsite}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 inline-flex items-center gap-1 text-accent-aqua hover:underline break-all"
              >
                {brand.companyWebsite} <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ) : (
              <p className="mt-0.5 text-ink">—</p>
            )}
          </div>
        </div>
        {brand.bio && (
          <div className="pt-3 border-t border-line-soft text-xs">
            <p className="text-ink-4">Brand Bio</p>
            <p className="mt-1 text-ink-2 leading-relaxed break-words">{brand.bio}</p>
          </div>
        )}
      </section>

      {/* Performance KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Total Campaigns</p>
          <p className="mt-1 text-2xl font-mono text-ink tabular-nums">{performance.totalCampaigns}</p>
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Published / Active</p>
          <p className="mt-1 text-2xl font-mono text-accent-aqua tabular-nums">
            {performance.publishedCampaigns} / {performance.activeCampaigns}
          </p>
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Pending Approval</p>
          <p className="mt-1 text-2xl font-mono text-ink tabular-nums">{performance.pendingCampaigns}</p>
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface">
          <p className="text-xs text-ink-4">Verified Views</p>
          <p className="mt-1 text-2xl font-mono text-accent-aqua tabular-nums">
            {formatNumber(performance.totalVerifiedViews)}
          </p>
        </div>
        <div className="p-4 rounded-[16px] border border-line bg-surface col-span-2 lg:col-span-1">
          <p className="text-xs text-ink-4">Total Budget</p>
          <p className="mt-1 text-sm font-mono text-ink tabular-nums">
            {formatCurrency(performance.budgetInr, 'INR')}
            {performance.budgetUsd > 0 ? ` · ${formatCurrency(performance.budgetUsd, 'USD')}` : ''}
          </p>
        </div>
      </section>

      {/* Campaigns Created */}
      <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
        <h2 className="text-base font-medium text-ink">Campaigns Created ({campaigns.length})</h2>
        {campaigns.length === 0 ? (
          <p className="text-xs text-ink-4">This Brand has not created any campaigns yet.</p>
        ) : (
          <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
            {campaigns.map((c: any) => (
              <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface hover:bg-inset transition-colors text-xs">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink break-words">{c.title}</span>
                    <StatusLabel status={c.status} />
                  </div>
                  <p className="text-ink-3">
                    {c.campaignType === 'pool' ? 'Pool Type' : 'View Type'} · {c.category} ·{' '}
                    {formatCurrency(c.totalBudget, c.currency)} · {c.submissionCount} clips · {formatNumber(c.verifiedViews)} verified views
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenCampaign(c.id)}
                  className="px-3.5 py-2 ref-btn-outline shrink-0"
                >
                  View Details
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Assets & Change Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
          <h2 className="text-base font-medium text-ink">Uploaded Footage &amp; Assets ({assets.length})</h2>
          {assets.length === 0 ? (
            <p className="text-xs text-ink-4">No uploaded assets or external links found.</p>
          ) : (
            <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
              {assets.map((a: any) => (
                <div key={a.id} className="p-3.5 text-xs space-y-0.5 bg-surface">
                  <p className="font-medium text-ink break-words">{a.label}</p>
                  <p className="text-ink-3">
                    {a.campaignTitle} · {a.assetType === 'upload' ? formatBytes(a.fileSizeBytes) : a.provider}
                  </p>
                  {a.externalUrl && isSafeHttpUrl(a.externalUrl) && (
                    <a href={a.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent-aqua hover:underline">
                      Open link <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-[20px] border border-line bg-surface p-6 space-y-4">
          <h2 className="text-base font-medium text-ink">Campaign Change Requests ({changeRequests.length})</h2>
          {changeRequests.length === 0 ? (
            <p className="text-xs text-ink-4">No change requests submitted by this Brand.</p>
          ) : (
            <div className="space-y-2.5">
              {changeRequests.map((cr: any) => (
                <div key={cr.id} className="p-3.5 rounded-[12px] border border-line bg-inset text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-ink">{cr.campaignTitle}</span>
                    <StatusLabel status={cr.status} />
                  </div>
                  <p className="text-ink-3 break-words">
                    Fields: {Object.keys(cr.changes ?? {}).map((k) => CAMPAIGN_CHANGE_FIELD_LABELS[k] ?? k).join(', ') || '—'}
                  </p>
                  <p className="text-[11px] text-ink-4 font-mono">{formatDateTime(cr.createdAt)}</p>
                  <button type="button" onClick={() => onOpenCampaign(cr.campaignId)} className="text-accent-aqua hover:underline">
                    Review in campaign
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Approval History & Account Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-[20px] border border-line bg-surface p-6 space-y-3">
          <h2 className="text-base font-medium text-ink inline-flex items-center gap-2">
            <History className="w-4 h-4 text-accent-aqua" /> Campaign Approval History
          </h2>
          {approvalHistory.length === 0 ? (
            <p className="text-xs text-ink-4">No campaign review history recorded yet.</p>
          ) : (
            <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
              {approvalHistory.map((log: any) => (
                <div key={log.id} className="p-3 text-xs flex flex-wrap justify-between gap-2 bg-surface">
                  <div className="min-w-0">
                    <p className="font-mono text-ink">{log.action}</p>
                    <p className="text-ink-4">Campaign #{log.entityId} · {log.actorEmail}</p>
                  </div>
                  <span className="font-mono text-[11px] text-ink-4">{formatDateTime(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-[20px] border border-line bg-surface p-6 space-y-3">
          <h2 className="text-base font-medium text-ink">Account Activity</h2>
          {accountActivity.length === 0 ? (
            <p className="text-xs text-ink-4">No account events recorded yet.</p>
          ) : (
            <div className="divide-y divide-line-soft border border-line rounded-[14px] overflow-hidden">
              {accountActivity.map((log: any) => (
                <div key={log.id} className="p-3 text-xs flex flex-wrap justify-between gap-2 bg-surface">
                  <div className="min-w-0">
                    <p className="font-mono text-ink">{log.action}</p>
                    <p className="text-ink-4">{log.actorEmail}</p>
                  </div>
                  <span className="font-mono text-[11px] text-ink-4">{formatDate(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
