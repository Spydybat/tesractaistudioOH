import { Download, ExternalLink, FileText, Image as ImageIcon, Lock, Video } from 'lucide-react';
import { formatBytes, formatShortUrl, type CampaignAssetItem } from '../lib/domain.ts';

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function ProviderIcon({ provider, url, assetType }: { provider: string; url: string; assetType: 'upload' | 'external_link' }) {
  const hay = `${provider} ${url}`.toLowerCase();

  if (hay.includes('drive.google.com') || hay.includes('google drive')) {
    return (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 87.3 78" aria-hidden="true">
        <path
          d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z"
          fill="#0066DA"
        />
        <path
          d="M43.65 25L29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3L1.2 48.5c-.8 1.4-1.2 2.95-1.2 4.5h27.5z"
          fill="#00AC47"
        />
        <path
          d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.5z"
          fill="#EA4335"
        />
        <path
          d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z"
          fill="#00832D"
        />
        <path
          d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"
          fill="#2684FC"
        />
        <path
          d="M73.4 26.5l-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25l16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z"
          fill="#FFBA00"
        />
      </svg>
    );
  }

  if (hay.includes('dropbox')) {
    return (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#0061FF" d="M6 2l6 3.75L6 9.5 0 5.75 6 2zm12 0l6 3.75-6 3.75-6-3.75L18 2zM0 13.25L6 9.5l6 3.75L6 17 0 13.25zm18-3.75l6 3.75L18 17l-6-3.75 6-3.75zM6 18.25l6-3.75 6 3.75-6 3.75-6-3.75z" />
      </svg>
    );
  }

  if (hay.includes('frame.io') || assetType === 'upload') {
    return (
      <span className="w-5 h-5 shrink-0 rounded-[5px] bg-subtle-hover flex items-center justify-center text-ink-2">
        <Video className="w-3.5 h-3.5" />
      </span>
    );
  }

  return (
    <span className="w-5 h-5 shrink-0 rounded-[5px] bg-subtle-hover flex items-center justify-center text-ink-2">
      <FileText className="w-3.5 h-3.5" />
    </span>
  );
}

export function CampaignMaterialsCard({
  assets,
  canAccessFootage,
  onAccessAsset,
  downloadedLinks = {},
}: {
  assets: CampaignAssetItem[];
  canAccessFootage: boolean;
  onAccessAsset?: (asset: CampaignAssetItem) => void;
  downloadedLinks?: Record<number, string>;
}) {
  const referenceItems = assets.filter((a) => a.assetCategory === 'reference');
  const footageItems = assets.filter((a) => a.assetCategory !== 'reference');

  if (referenceItems.length === 0 && footageItems.length === 0) {
    return null;
  }

  return (
    <div className="rounded-[16px] border border-line bg-surface overflow-hidden divide-y divide-line-soft">
      {referenceItems.length > 0 && (
        <>
          <div className="px-4 py-3 flex items-center gap-2 text-sm font-medium text-ink">
            <ImageIcon className="w-4 h-4 text-ink-3 shrink-0" />
            <span>Reference materials</span>
          </div>
          {referenceItems.map((asset) => {
            const safeUrl =
              asset.assetType === 'external_link' && isSafeHttpUrl(asset.externalUrl)
                ? asset.externalUrl
                : '';
            const primaryText = safeUrl ? formatShortUrl(safeUrl, 40) : asset.label;

            if (safeUrl) {
              return (
                <a
                  key={asset.id}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={asset.label}
                  className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-subtle transition-colors group"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <ProviderIcon
                      provider={asset.provider}
                      url={asset.externalUrl}
                      assetType={asset.assetType}
                    />
                    <span className="text-sm font-medium text-ink truncate">
                      {primaryText}
                    </span>
                  </span>
                  <ExternalLink className="w-4 h-4 text-ink-4 group-hover:text-ink transition-colors shrink-0" />
                </a>
              );
            }

            const canDownloadRef = canAccessFootage && Boolean(onAccessAsset);
            return (
              <div
                key={asset.id}
                className={`px-4 py-3.5 flex items-center justify-between gap-3 ${
                  canDownloadRef ? 'hover:bg-subtle cursor-pointer transition-colors group' : ''
                }`}
                onClick={canDownloadRef ? () => onAccessAsset?.(asset) : undefined}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <ProviderIcon
                    provider={asset.provider}
                    url={asset.externalUrl}
                    assetType={asset.assetType}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-ink truncate">{asset.label}</span>
                    <span className="block text-xs text-ink-4 truncate">
                      {asset.assetType === 'upload' ? formatBytes(asset.fileSizeBytes) : asset.provider}
                    </span>
                  </span>
                </span>
                {canDownloadRef ? (
                  <Download className="w-4 h-4 text-ink-4 group-hover:text-ink transition-colors shrink-0" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-ink-4 shrink-0" />
                )}
              </div>
            );
          })}
        </>
      )}

      {footageItems.length > 0 && (
        <>
          <div
            className={`px-4 py-2.5 flex items-center gap-2 ${
              referenceItems.length > 0
                ? 'text-xs font-medium text-ink-3 bg-inset'
                : 'text-sm font-medium text-ink'
            }`}
          >
            {referenceItems.length === 0 && <ImageIcon className="w-4 h-4 text-ink-3 shrink-0" />}
            <span>Source footage</span>
          </div>
          {footageItems.map((asset) => {
            const safeUrl =
              canAccessFootage && asset.assetType === 'external_link' && isSafeHttpUrl(asset.externalUrl)
                ? asset.externalUrl
                : '';
            const unlockedLink = downloadedLinks[asset.id] || safeUrl;
            const title =
              asset.assetType === 'external_link' ? asset.provider || asset.label : asset.label;
            const subtitle =
              asset.assetType === 'external_link'
                ? unlockedLink
                  ? formatShortUrl(unlockedLink, 42)
                  : canAccessFootage
                    ? asset.label
                    : `${asset.label} · Join to unlock`
                : canAccessFootage
                  ? `${formatBytes(asset.fileSizeBytes)}${asset.originalFilename ? ` · ${asset.originalFilename}` : ''}`
                  : `${formatBytes(asset.fileSizeBytes)} · Join to download`;

            if (canAccessFootage && asset.assetType === 'external_link' && unlockedLink && isSafeHttpUrl(unlockedLink)) {
              return (
                <a
                  key={asset.id}
                  href={unlockedLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    if (onAccessAsset) onAccessAsset(asset);
                  }}
                  title={asset.label}
                  className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-subtle transition-colors group"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <ProviderIcon
                      provider={asset.provider}
                      url={unlockedLink}
                      assetType={asset.assetType}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-ink truncate">{title}</span>
                      <span className="block text-xs text-ink-4 font-mono truncate">{subtitle}</span>
                    </span>
                  </span>
                  <ExternalLink className="w-4 h-4 text-ink-4 group-hover:text-ink transition-colors shrink-0" />
                </a>
              );
            }

            if (canAccessFootage && onAccessAsset) {
              return (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => onAccessAsset(asset)}
                  className="w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-subtle transition-colors group"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <ProviderIcon
                      provider={asset.provider}
                      url={asset.externalUrl}
                      assetType={asset.assetType}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-ink truncate">{title}</span>
                      <span className="block text-xs text-ink-4 truncate">{subtitle}</span>
                    </span>
                  </span>
                  {asset.assetType === 'upload' ? (
                    <Download className="w-4 h-4 text-ink-4 group-hover:text-ink transition-colors shrink-0" />
                  ) : (
                    <ExternalLink className="w-4 h-4 text-ink-4 group-hover:text-ink transition-colors shrink-0" />
                  )}
                </button>
              );
            }

            return (
              <div
                key={asset.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <ProviderIcon
                    provider={asset.provider}
                    url={asset.externalUrl}
                    assetType={asset.assetType}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-ink truncate">{title}</span>
                    <span className="block text-xs text-ink-4 truncate">{subtitle}</span>
                  </span>
                </span>
                <Lock className="w-3.5 h-3.5 text-ink-4 shrink-0" />
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
