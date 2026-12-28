import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Link2,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  formatBytes,
  formatDate,
  getLowerFileExtension,
  isAllowedCampaignAssetUpload,
  type CampaignAssetItem,
  type CampaignItem,
} from '../lib/domain.ts';
import { authFetch, authUploadWithProgress } from '../lib/firebase.ts';
import { ErrorInline, ModalShell, ProgressRail } from './UiPrimitives.tsx';

const MAX_FILE_BYTES = 50 * 1024 * 1024;

type UploadState = 'idle' | 'ready' | 'uploading' | 'complete' | 'failed';

function validateSelectedFile(file: File): string | null {
  if (file.size <= 0) {
    return 'The selected file is empty.';
  }
  if (file.size > MAX_FILE_BYTES) {
    return `File is too large (${formatBytes(file.size)}). Maximum allowed size is 50 MB.`;
  }
  const check = isAllowedCampaignAssetUpload(file.name, file.type);
  if (!check.allowed) {
    return check.reason || 'Unsupported file type.';
  }
  return null;
}

function validateExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Please paste a cloud folder or HTTPS link.';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return 'Only http:// or https:// links are allowed.';
    }
    return null;
  } catch {
    return 'Please enter a valid full URL (e.g., https://drive.google.com/...).';
  }
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function inferProviderFromUrl(raw: string): string | null {
  try {
    const host = new URL(raw.trim()).hostname.toLowerCase();
    if (host.includes('drive.google.com')) return 'Google Drive';
    if (host.includes('dropbox.com')) return 'Dropbox';
    if (host.includes('frame.io')) return 'Frame.io';
    if (host.includes('notion.so') || host.includes('notion.site')) return 'Notion';
    if (host.includes('docs.google.com')) return 'Google Docs';
    return null;
  } catch {
    return null;
  }
}

export function FootageVaultModal({
  campaign,
  onClose,
  onRefresh,
  showToast,
}: {
  campaign: CampaignItem | null;
  onClose: () => void;
  onRefresh: () => Promise<CampaignItem[]>;
  showToast: (type: 'success' | 'error', message: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeCampaignIdRef = useRef<number | null>(null);

  const [savedAssets, setSavedAssets] = useState<CampaignAssetItem[]>([]);

  // Direct file upload state
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadLabel, setUploadLabel] = useState('');
  const [uploadCategory, setUploadCategory] = useState<'reference' | 'source_footage'>('source_footage');
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccessMsg, setUploadSuccessMsg] = useState('');

  // External link state
  const [linkLabel, setLinkLabel] = useState('');
  const [linkProvider, setLinkProvider] = useState('Google Drive');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkCategory, setLinkCategory] = useState<'reference' | 'source_footage'>('source_footage');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkSuccessMsg, setLinkSuccessMsg] = useState('');

  // Delete, Detail Modal & Save state
  const [selectedAsset, setSelectedAsset] = useState<CampaignAssetItem | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [detailError, setDetailError] = useState('');
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [savingAll, setSavingAll] = useState(false);
  const [saveSummaryError, setSaveSummaryError] = useState('');

  useEffect(() => {
    if (!campaign) {
      activeCampaignIdRef.current = null;
      setSelectedAsset(null);
      setDetailError('');
      return;
    }
    const switchedCampaign = activeCampaignIdRef.current !== campaign.id;
    activeCampaignIdRef.current = campaign.id;
    const nextAssets = campaign.assets ?? [];
    setSavedAssets(nextAssets);
    setSelectedAsset((prev) =>
      prev ? nextAssets.find((item) => item.id === prev.id) ?? null : null,
    );
    if (switchedCampaign) {
      setSelectedAsset(null);
      setDetailError('');
      setUploadFile(null);
      setUploadLabel('');
      setUploadCategory('source_footage');
      setUploadState('idle');
      setUploadProgress(0);
      setUploadError('');
      setUploadSuccessMsg('');
      setLinkLabel('');
      setLinkProvider('Google Drive');
      setLinkUrl('');
      setLinkCategory('source_footage');
      setLinkError('');
      setLinkSuccessMsg('');
      setDeleteError('');
      setSaveSummaryError('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [campaign]);

  const busy = uploadState === 'uploading' || linkBusy || savingAll || deletingId !== null;
  const hasPendingFile = Boolean(uploadFile && uploadState !== 'complete');
  const hasPendingLink = Boolean(linkUrl.trim() || linkLabel.trim());

  function clearSelectedFile() {
    setUploadFile(null);
    setUploadLabel('');
    setUploadState('idle');
    setUploadProgress(0);
    setUploadError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function handleFilePicked(file: File | null) {
    setUploadError('');
    setUploadSuccessMsg('');
    setSaveSummaryError('');
    setUploadProgress(0);
    if (!file) {
      setUploadFile(null);
      setUploadState('idle');
      return;
    }
    const validationError = validateSelectedFile(file);
    if (validationError) {
      setUploadFile(null);
      setUploadState('failed');
      setUploadError(validationError);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setUploadFile(file);
    setUploadLabel((prev) => prev.trim() || file.name);
    setUploadState('ready');
  }

  async function uploadSelectedFile(): Promise<CampaignAssetItem | null> {
    if (!campaign?.id) {
      setUploadError('Select or create a campaign before uploading assets.');
      setUploadState('failed');
      return null;
    }
    if (!uploadFile) return null;
    if (uploadState === 'uploading') return null;

    const validationError = validateSelectedFile(uploadFile);
    if (validationError) {
      setUploadError(validationError);
      setUploadState('failed');
      return null;
    }

    setUploadError('');
    setUploadSuccessMsg('');
    setSaveSummaryError('');
    setUploadProgress(0);
    setUploadState('uploading');

    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('label', uploadLabel.trim() || uploadFile.name);
      fd.append('assetCategory', uploadCategory);

      const result = await authUploadWithProgress<{ asset?: CampaignAssetItem; error?: string }>(
        `/api/brand/campaigns/${campaign.id}/assets/upload`,
        fd,
        (pct) => setUploadProgress(pct),
      );

      if (!result.ok || !result.data.asset) {
        const msg = result.data.error || 'File upload failed. Please try again.';
        setUploadState('failed');
        setUploadError(msg);
        showToast('error', msg);
        return null;
      }

      const created = result.data.asset;
      setUploadProgress(100);
      setUploadState('complete');
      setSavedAssets((prev) => (prev.some((a) => a.id === created.id) ? prev : [...prev, created]));
      setUploadSuccessMsg(`"${created.label}" uploaded and attached to ${campaign.title}.`);
      setUploadFile(null);
      setUploadLabel('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      showToast('success', `"${created.label}" attached to campaign.`);
      await onRefresh();
      return created;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'File upload failed. Please check your connection and retry.';
      setUploadState('failed');
      setUploadError(msg);
      showToast('error', msg);
      return null;
    }
  }

  async function handleUploadSubmit(e: FormEvent) {
    e.preventDefault();
    await uploadSelectedFile();
  }

  async function attachExternalLink(): Promise<CampaignAssetItem | null> {
    if (!campaign?.id) {
      setLinkError('Select or create a campaign before attaching links.');
      return null;
    }
    if (linkBusy) return null;

    setLinkError('');
    setLinkSuccessMsg('');
    setSaveSummaryError('');

    const urlErr = validateExternalUrl(linkUrl);
    if (urlErr) {
      setLinkError(urlErr);
      return null;
    }
    const cleanLabel = linkLabel.trim();
    if (cleanLabel.length < 2) {
      setLinkError('Please enter a title or folder label (at least 2 characters).');
      return null;
    }

    const cleanProvider =
      linkProvider.trim() || inferProviderFromUrl(linkUrl) || 'External Cloud';

    setLinkBusy(true);
    try {
      const res = await authFetch(`/api/brand/campaigns/${campaign.id}/assets/link`, {
        method: 'POST',
        body: JSON.stringify({
          label: cleanLabel,
          provider: cleanProvider,
          externalUrl: linkUrl.trim(),
          assetCategory: linkCategory,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        asset?: CampaignAssetItem;
        error?: string;
      };
      if (!res.ok || !data.asset) {
        const msg = data.error || 'Could not attach external link.';
        setLinkError(msg);
        showToast('error', msg);
        return null;
      }

      const created = data.asset;
      setSavedAssets((prev) => (prev.some((a) => a.id === created.id) ? prev : [...prev, created]));
      setLinkLabel('');
      setLinkUrl('');
      setLinkSuccessMsg(`"${created.label}" attached to ${campaign.title}.`);
      showToast('success', 'External link attached.');
      await onRefresh();
      return created;
    } catch {
      const msg = 'Network error while attaching link. Please try again.';
      setLinkError(msg);
      showToast('error', msg);
      return null;
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleLinkSubmit(e: FormEvent) {
    e.preventDefault();
    await attachExternalLink();
  }

  async function handleDownloadAsset(asset: CampaignAssetItem) {
    if (!campaign?.id || downloadingId !== null) return;
    setDetailError('');
    setDownloadingId(asset.id);
    try {
      const res = await authFetch(`/api/campaigns/${campaign.id}/assets/${asset.id}/download`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const msg = data.error || 'Could not download this file.';
        setDetailError(msg);
        showToast('error', msg);
        return;
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = asset.originalFilename || asset.label || 'asset';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      await onRefresh();
    } catch {
      const msg = 'Failed to download file. Please try again.';
      setDetailError(msg);
      showToast('error', msg);
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDeleteAsset(asset: CampaignAssetItem) {
    if (!campaign?.id || deletingId !== null) return;
    setDeleteError('');
    setDetailError('');
    setDeletingId(asset.id);
    try {
      const res = await authFetch(`/api/brand/campaigns/${campaign.id}/assets/${asset.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'Could not remove asset.';
        setDeleteError(msg);
        setDetailError(msg);
        showToast('error', msg);
        return;
      }
      setSavedAssets((prev) => prev.filter((a) => a.id !== asset.id));
      setSelectedAsset((prev) => (prev?.id === asset.id ? null : prev));
      showToast('success', `"${asset.label}" removed from campaign.`);
      await onRefresh();
    } catch {
      const msg = 'Failed to remove asset. Please try again.';
      setDeleteError(msg);
      setDetailError(msg);
      showToast('error', msg);
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSaveAndAttach() {
    if (!campaign?.id) {
      setSaveSummaryError('Please select or create a campaign before saving assets.');
      return;
    }
    if (savingAll || uploadState === 'uploading' || linkBusy) return;

    setSaveSummaryError('');
    setSavingAll(true);
    try {
      let currentCount = savedAssets.length;
      if (hasPendingFile) {
        const uploaded = await uploadSelectedFile();
        if (!uploaded) {
          setSaveSummaryError('Please fix the pending file upload error before finishing.');
          return;
        }
        currentCount += 1;
      }
      if (hasPendingLink) {
        const attached = await attachExternalLink();
        if (!attached) {
          setSaveSummaryError('Please fix the pending external link error before finishing.');
          return;
        }
        currentCount += 1;
      }

      const refreshedList = await onRefresh();
      const latestCamp = refreshedList.find((c) => c.id === campaign.id);
      const confirmedCount = latestCamp?.assets ? latestCamp.assets.length : currentCount;
      if (latestCamp?.assets) {
        setSavedAssets(latestCamp.assets);
      }
      showToast(
        'success',
        confirmedCount === 1
          ? `1 asset saved to "${campaign.title}".`
          : `${confirmedCount} assets saved to "${campaign.title}".`,
      );
      onClose();
    } finally {
      setSavingAll(false);
    }
  }

  return (
    <>
    <ModalShell
      open={Boolean(campaign)}
      onClose={() => {
        if (uploadState === 'uploading' || savingAll) return;
        setDetailError('');
        setSelectedAsset(null);
        onClose();
      }}
      title="Authorized Footage Vault"
      subtitle={campaign ? `Campaign: ${campaign.title}` : 'No campaign selected'}
      maxWidth="max-w-2xl"
    >
      {!campaign ? (
        <div className="p-4 rounded-[14px] border border-danger-border bg-danger-bg text-xs text-danger">
          Please select or create a campaign before attaching footage or reference materials.
        </div>
      ) : (
        <div className="space-y-6 min-w-0">
          {/* Attached Assets — Compact Cards */}
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="text-xs font-medium text-ink">
                Attached Assets ({savedAssets.length})
              </p>
              <span className="text-[11px] text-ink-4 break-words">
                Saved to: {campaign.title}
              </span>
            </div>

            {deleteError && <ErrorInline message={deleteError} />}

            {savedAssets.length === 0 ? (
              <p className="text-xs text-ink-4 py-4 px-4 rounded-[14px] border border-dashed border-line bg-inset">
                No source files or cloud links are attached to this campaign yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                {savedAssets.map((a) => {
                  const isRemoving = deletingId === a.id;
                  const categoryLabel =
                    a.assetCategory === 'reference' ? 'Reference Materials' : 'Source Footage';
                  const methodLabel =
                    a.assetType === 'upload' ? 'Direct Upload' : 'External Link';

                  return (
                    <article
                      key={a.id}
                      onClick={() => {
                        setDetailError('');
                        setSelectedAsset(a);
                      }}
                      className="rounded-[14px] border border-line bg-inset p-3.5 flex flex-col gap-2.5 min-w-0 cursor-pointer hover:border-line-strong transition-colors group"
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span className="mt-0.5 text-accent-aqua shrink-0">
                            {a.assetType === 'upload' ? (
                              <FileText className="w-4 h-4" />
                            ) : (
                              <Link2 className="w-4 h-4 text-accent-blue" />
                            )}
                          </span>
                          <h4 className="text-xs font-medium text-ink group-hover:text-accent-aqua transition-colors leading-snug break-words line-clamp-2 min-w-0">
                            {a.label}
                          </h4>
                        </div>
                        <button
                          type="button"
                          disabled={isRemoving || uploadState === 'uploading' || savingAll}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteAsset(a);
                          }}
                          className="p-1.5 rounded-full text-ink-4 hover:text-danger hover:bg-danger-bg transition-colors disabled:opacity-40 shrink-0"
                          aria-label={`Remove ${a.label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3">
                        <span>{categoryLabel}</span>
                        <span className="text-ink-4">·</span>
                        <span>{methodLabel}</span>
                        {a.assetType === 'upload' && a.fileSizeBytes > 0 && (
                          <>
                            <span className="text-ink-4">·</span>
                            <span className="font-mono tabular-nums">
                              {formatBytes(a.fileSizeBytes)}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="mt-auto pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-aqua">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Attached
                        </span>
                        <span className="text-[11px] font-medium text-accent-blue group-hover:text-ink transition-colors">
                          View Details
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* 1. Direct File Upload */}
          <form
            onSubmit={handleUploadSubmit}
            className="p-4 rounded-[16px] border border-line bg-inset space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-ink inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-accent-aqua" /> Direct File Upload (Max 50MB)
              </p>
              {uploadState !== 'idle' && (
                <span
                  className={`text-[11px] font-medium ${
                    uploadState === 'complete'
                      ? 'text-accent-aqua'
                      : uploadState === 'failed'
                        ? 'text-danger'
                        : uploadState === 'uploading'
                          ? 'text-accent-blue'
                          : 'text-ink-3'
                  }`}
                >
                  {uploadState === 'ready'
                    ? 'Ready to upload'
                    : uploadState === 'uploading'
                      ? `Uploading ${uploadProgress}%`
                      : uploadState === 'complete'
                        ? 'Upload complete'
                        : 'Upload failed'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={uploadLabel}
                disabled={uploadState === 'uploading' || savingAll}
                onChange={(e) => setUploadLabel(e.target.value)}
                placeholder="Label (e.g., Episode 12 Teaser Raw MP4)"
                className="sm:col-span-2 ts-input"
              />
              <select
                value={uploadCategory}
                disabled={uploadState === 'uploading' || savingAll}
                onChange={(e) =>
                  setUploadCategory(e.target.value as 'reference' | 'source_footage')
                }
                className="ts-input"
              >
                <option value="source_footage">Source Footage</option>
                <option value="reference">Reference Materials</option>
              </select>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              disabled={uploadState === 'uploading' || savingAll}
              accept=".mp4,.mov,.m4v,.webm,.mkv,.avi,.mpeg,.mpg,.ogv,.zip,.pdf,.png,.jpg,.jpeg,.webp,.txt,.srt,.mp3,.wav"
              onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
              className="w-full min-w-0 max-w-full overflow-hidden text-xs text-ink-2 file:mr-3 file:py-1.5 file:px-4 file:rounded-full file:border file:border-line-strong file:bg-subtle-hover file:text-xs file:text-ink hover:file:border-accent-aqua disabled:opacity-50"
            />

            {uploadFile && (
              <div className="p-3 rounded-[12px] border border-line bg-surface space-y-2 min-w-0">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-ink break-words">{uploadFile.name}</p>
                    <p className="text-[11px] text-ink-4 font-mono break-words">
                      {formatBytes(uploadFile.size)} · {uploadFile.type || getLowerFileExtension(uploadFile.name) || 'File'}
                    </p>
                  </div>
                  {uploadState !== 'uploading' && (
                    <button
                      type="button"
                      onClick={clearSelectedFile}
                      className="p-1 text-ink-4 hover:text-ink transition-colors shrink-0"
                      aria-label="Clear selected file"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {(uploadState === 'uploading' || uploadState === 'complete') && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-ink-3">
                      <span>{uploadState === 'uploading' ? 'Uploading file...' : 'Uploaded'}</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <ProgressRail percent={uploadProgress} />
                  </div>
                )}
              </div>
            )}

            {uploadError && (
              <div className="p-2.5 rounded-[12px] border border-danger-border bg-danger-bg flex items-start gap-1.5 text-xs text-danger min-w-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="break-words min-w-0">{uploadError}</span>
              </div>
            )}

            {uploadSuccessMsg && uploadState === 'complete' && (
              <div className="p-2.5 rounded-[12px] border border-accent-aqua/30 ts-callout-aqua flex items-start gap-1.5 text-xs text-accent-aqua min-w-0">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="break-words min-w-0">{uploadSuccessMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy || !uploadFile}
                className="px-5 py-2 text-xs ref-btn-primary disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {uploadState === 'uploading' ? (
                  `Uploading ${uploadProgress}%...`
                ) : uploadState === 'failed' && uploadFile ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" /> Retry Upload
                  </>
                ) : (
                  'Upload File'
                )}
              </button>
            </div>
          </form>

          {/* 2. External Cloud Link */}
          <form
            onSubmit={handleLinkSubmit}
            className="p-4 rounded-[16px] border border-line bg-inset space-y-3"
          >
            <p className="text-xs font-medium text-ink inline-flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-accent-blue" /> External Cloud Link (Drive / Dropbox / Frame.io / HTTPS)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={linkLabel}
                disabled={linkBusy || savingAll}
                onChange={(e) => {
                  setLinkLabel(e.target.value);
                  setLinkError('');
                  setLinkSuccessMsg('');
                }}
                placeholder="Link title or folder name"
                className="sm:col-span-2 ts-input"
              />
              <select
                value={linkCategory}
                disabled={linkBusy || savingAll}
                onChange={(e) =>
                  setLinkCategory(e.target.value as 'reference' | 'source_footage')
                }
                className="ts-input"
              >
                <option value="source_footage">Source Footage</option>
                <option value="reference">Reference Materials</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={linkProvider}
                disabled={linkBusy || savingAll}
                onChange={(e) => setLinkProvider(e.target.value)}
                placeholder="Google Drive"
                className="ts-input"
              />
              <input
                type="url"
                value={linkUrl}
                disabled={linkBusy || savingAll}
                onChange={(e) => {
                  const next = e.target.value;
                  setLinkUrl(next);
                  setLinkError('');
                  setLinkSuccessMsg('');
                  const detected = inferProviderFromUrl(next);
                  if (detected) setLinkProvider(detected);
                }}
                placeholder="https://drive.google.com/..."
                className="sm:col-span-2 ts-input font-mono text-xs"
              />
            </div>

            {linkError && <ErrorInline message={linkError} />}
            {linkSuccessMsg && (
              <div className="p-2.5 rounded-[12px] border border-accent-aqua/30 ts-callout-aqua flex items-start gap-1.5 text-xs text-accent-aqua min-w-0">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="break-words min-w-0">{linkSuccessMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || (!linkUrl.trim() && !linkLabel.trim())}
              className="px-5 py-2 text-xs ref-btn-outline disabled:opacity-50"
            >
              {linkBusy ? 'Attaching...' : 'Attach Link'}
            </button>
          </form>

          {/* Final Save / Attach Footer */}
          <div className="pt-4 border-t border-line space-y-3 min-w-0">
            {saveSummaryError && <ErrorInline message={saveSummaryError} />}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-ink-3 break-words">
                {hasPendingFile || hasPendingLink
                  ? 'Pending item will be saved to this campaign when you click Save & Attach.'
                  : `${savedAssets.length} asset${savedAssets.length === 1 ? '' : 's'} confirmed on this campaign.`}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveAndAttach}
                className="px-6 py-2.5 text-xs ref-btn-primary disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {savingAll ? 'Saving...' : 'Save & Attach'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ModalShell>

    {/* Asset Details Popup */}
    <ModalShell
        open={Boolean(selectedAsset && campaign)}
        onClose={() => {
          setDetailError('');
          setSelectedAsset(null);
        }}
        title={selectedAsset?.label || 'Asset Details'}
        subtitle={
          selectedAsset && campaign
            ? `${selectedAsset.assetCategory === 'reference' ? 'Reference Materials' : 'Source Footage'} · ${campaign.title}`
            : undefined
        }
        maxWidth="max-w-lg"
      >
        {selectedAsset && campaign && (
          <div className="space-y-4 min-w-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs min-w-0">
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Asset Type</p>
                <p className="mt-1 font-medium text-ink break-words">
                  {selectedAsset.assetCategory === 'reference'
                    ? 'Reference Materials'
                    : 'Source Footage'}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Upload Method</p>
                <p className="mt-1 font-medium text-ink break-words">
                  {selectedAsset.assetType === 'upload' ? 'Direct Upload' : 'External Link'}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Status</p>
                <p className="mt-1 inline-flex items-center gap-1 font-medium text-accent-aqua">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Attached
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Provider</p>
                <p className="mt-1 font-medium text-ink break-words">
                  {selectedAsset.provider ||
                    (selectedAsset.assetType === 'upload' ? 'Direct Upload' : 'External Cloud')}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Added On</p>
                <p className="mt-1 font-mono text-ink tabular-nums">
                  {selectedAsset.createdAt ? formatDate(selectedAsset.createdAt) : '—'}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-line bg-inset min-w-0">
                <p className="text-ink-4">Access Count</p>
                <p className="mt-1 font-mono text-ink tabular-nums">
                  {selectedAsset.downloadCount ?? 0}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-[12px] border border-line bg-inset text-xs space-y-2.5 min-w-0">
              <div className="min-w-0">
                <p className="text-ink-4">Associated Campaign</p>
                <p className="mt-0.5 font-medium text-ink break-words">{campaign.title}</p>
              </div>

              {selectedAsset.assetType === 'upload' ? (
                <>
                  <div className="min-w-0">
                    <p className="text-ink-4">Original Filename</p>
                    <p className="mt-0.5 font-mono text-ink break-all">
                      {selectedAsset.originalFilename || selectedAsset.label}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                    <div className="min-w-0">
                      <p className="text-ink-4">File Size</p>
                      <p className="mt-0.5 font-mono text-ink tabular-nums">
                        {selectedAsset.fileSizeBytes > 0
                          ? formatBytes(selectedAsset.fileSizeBytes)
                          : '—'}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-ink-4">MIME Type</p>
                      <p className="mt-0.5 font-mono text-ink break-all">
                        {selectedAsset.mimeType || '—'}
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <div className="min-w-0">
                  <p className="text-ink-4">External Link</p>
                  {isSafeHttpUrl(selectedAsset.externalUrl) ? (
                    <a
                      href={selectedAsset.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-0.5 inline-flex items-start gap-1.5 font-mono text-accent-blue hover:text-accent-aqua break-all"
                    >
                      <span className="break-all">{selectedAsset.externalUrl}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    </a>
                  ) : (
                    <p className="mt-0.5 font-mono text-ink-3 break-all">
                      {selectedAsset.externalUrl || '—'}
                    </p>
                  )}
                </div>
              )}
            </div>

            {detailError && <ErrorInline message={detailError} />}

            <div className="pt-3 border-t border-line flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={deletingId === selectedAsset.id || uploadState === 'uploading' || savingAll}
                onClick={() => handleDeleteAsset(selectedAsset)}
                className="px-4 py-2 text-xs ts-danger-btn inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deletingId === selectedAsset.id ? 'Removing...' : 'Remove Asset'}
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {selectedAsset.assetType === 'upload' ? (
                  <button
                    type="button"
                    disabled={downloadingId === selectedAsset.id}
                    onClick={() => handleDownloadAsset(selectedAsset)}
                    className="px-4 py-2 text-xs ref-btn-primary inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloadingId === selectedAsset.id ? 'Downloading...' : 'Download File'}
                  </button>
                ) : isSafeHttpUrl(selectedAsset.externalUrl) ? (
                  <a
                    href={selectedAsset.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 text-xs ref-btn-primary inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open Link
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setDetailError('');
                    setSelectedAsset(null);
                  }}
                  className="px-4 py-2 text-xs ref-btn-outline"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </ModalShell>
    </>
  );
}
