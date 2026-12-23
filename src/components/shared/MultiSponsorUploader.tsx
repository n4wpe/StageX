import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Clock,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SponsorLogoItem } from '../../types/stagex';
import {
  normalizeClipboardImageBlob,
  useScopedClipboardPaste,
} from '../../utils/clipboardImagePaste';
import {
  persistImageBlobOrFallback,
  persistSvgMarkupOrFallback,
  proxyExternalImageUrlToServer,
} from '../../utils/mediaUpload';
import { looksLikeSvgText } from '../../utils/svgSanitizer';
import {
  DEFAULT_SPONSOR_ROTATION_MS,
  normalizeSponsorRotationIntervalMs,
  resolveEffectiveSponsorLogos,
} from '../../utils/stagexLogic';

interface MultiSponsorUploaderProps {
  logos: SponsorLogoItem[];
  legacySponsorLogoUrl: string;
  sponsorName?: string;
  rotationIntervalMs?: number;
  externalWarning?: string | null;
  onClearExternalWarning?: () => void;
  onChange: (patch: {
    sponsorLogos: SponsorLogoItem[];
    sponsorLogoUrl: string;
    sponsorRotationIntervalMs?: number;
  }) => void;
  testIdPrefix?: string;
}

function isSupportedSponsorImage(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (
    mime === 'image/png' ||
    mime === 'image/svg+xml' ||
    mime === 'image/webp' ||
    mime.startsWith('image/')
  ) {
    return true;
  }
  return /\.(png|svg|webp|jpe?g|gif)$/i.test(file.name);
}


export function MultiSponsorUploader({
  logos,
  legacySponsorLogoUrl,
  sponsorName,
  rotationIntervalMs = DEFAULT_SPONSOR_ROTATION_MS,
  externalWarning = null,
  onClearExternalWarning,
  onChange,
  testIdPrefix = 'multi-sponsor-uploader',
}: MultiSponsorUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceFileInputRef = useRef<HTMLInputElement | null>(null);
  const replacingLogoIdRef = useRef<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [isProxyingUrl, setIsProxyingUrl] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'error' | 'info'; text: string } | null>(
    null,
  );
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  const effectiveLogos = resolveEffectiveSponsorLogos({
    sponsorLogos: logos,
    sponsorLogoUrl: legacySponsorLogoUrl,
    sponsorName,
  });
  const effectiveIntervalMs = normalizeSponsorRotationIntervalMs(rotationIntervalMs);
  const effectiveIntervalSec = Math.round(effectiveIntervalMs / 1000);

  const commitLogos = (nextLogos: SponsorLogoItem[]) => {
    onChange({
      sponsorLogos: nextLogos,
      sponsorLogoUrl: nextLogos[0]?.logoUrl ?? '',
    });
  };

  const handleFilesAdded = async (files: FileList | File[], fromClipboard = false) => {
    const validFiles = Array.from(files).filter((f) => f && isSupportedSponsorImage(f));
    if (validFiles.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'Please choose PNG, SVG, or WebP sponsor logo files.',
      });
      return;
    }

    setStatusMessage({ type: 'info', text: 'Saving sponsor logo(s)...' });
    try {
      const additions: SponsorLogoItem[] = [];
      for (let i = 0; i < validFiles.length; i += 1) {
        const file = validFiles[i];
        const uploadBlob = fromClipboard ? await normalizeClipboardImageBlob(file) : file;
        const resolvedUrl = await persistImageBlobOrFallback(uploadBlob, file.name || 'sponsor.png');
        const cleanBase = file.name.replace(/\.[^/.]+$/, '').trim();
        additions.push({
          id: `sponsor-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          ...(cleanBase ? { name: cleanBase } : {}),
          logoUrl: resolvedUrl,
        });
      }
      commitLogos([...effectiveLogos, ...additions]);
      setStatusMessage({
        type: 'info',
        text: `Saved ${additions.length} sponsor logo${additions.length > 1 ? 's' : ''} to uploads/images/ — ready for state, JSON backup & OBS.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save sponsor logo file(s).',
      });
    }
  };

  const { isPasteReady, dropzoneProps } = useScopedClipboardPaste({
    enabled: true,
    onImageFile: async (file) => {
      await handleFilesAdded([file], true);
    },
  });

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (fileList && fileList.length > 0) {
      await handleFilesAdded(fileList, false);
    }
    e.target.value = '';
  };

  const triggerReplaceLogo = (logoId: string) => {
    replacingLogoIdRef.current = logoId;
    replaceFileInputRef.current?.click();
  };

  const handleReplaceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = replacingLogoIdRef.current;
    e.target.value = '';
    replacingLogoIdRef.current = null;
    if (!file || !targetId) return;

    if (!isSupportedSponsorImage(file)) {
      setStatusMessage({
        type: 'error',
        text: 'Please choose a PNG, SVG, WebP, JPG, or GIF image file.',
      });
      return;
    }

    onClearExternalWarning?.();
    setStatusMessage({ type: 'info', text: 'Replacing sponsor logo...' });
    try {
      const resolvedUrl = await persistImageBlobOrFallback(file, file.name || 'sponsor.png');
      commitLogos(
        effectiveLogos.map((item) =>
          item.id === targetId ? { ...item, logoUrl: resolvedUrl } : item,
        ),
      );
      setFailedThumbIds((prev) => {
        if (!prev[targetId]) return prev;
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
      setStatusMessage({
        type: 'info',
        text: 'Replaced sponsor logo in place — synced to state & OBS.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not replace sponsor logo file.',
      });
    }
  };

  const handleAddUrl = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed || isProxyingUrl) return;
    onClearExternalWarning?.();
    setIsProxyingUrl(true);
    setStatusMessage({ type: 'info', text: 'Embedding sponsor logo...' });
    try {
      const resolved = await proxyExternalImageUrlToServer(trimmed);
      if (!resolved.ok) {
        setStatusMessage({ type: 'error', text: resolved.error });
        return;
      }
      const nextItem: SponsorLogoItem = {
        id: `sponsor-url-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        logoUrl: resolved.url,
      };
      commitLogos([...effectiveLogos, nextItem]);
      setUrlInput('');
      setStatusMessage({
        type: 'info',
        text: resolved.url.startsWith('data:image/')
          ? 'Embedded sponsor logo — saved in state, JSON backup & OBS.'
          : 'Added sponsor logo URL to carousel.',
      });
    } finally {
      setIsProxyingUrl(false);
    }
  };

  const handleClipboardButton = async () => {
    setStatusMessage(null);
    if (!navigator.clipboard) {
      setStatusMessage({
        type: 'info',
        text: 'Focus this panel and press Ctrl+V (or Cmd+V) to paste an image.',
      });
      return;
    }
    try {
      if (typeof navigator.clipboard.read === 'function') {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const normalized = await normalizeClipboardImageBlob(blob);
            const extHint = imgType === 'image/svg+xml' ? 'sponsor-clip.svg' : 'sponsor-clip.png';
            const resolvedUrl = await persistImageBlobOrFallback(normalized, extHint);
            commitLogos([
              ...effectiveLogos,
              {
                id: `sponsor-clip-${Date.now()}`,
                logoUrl: resolvedUrl,
              },
            ]);
            setStatusMessage({
              type: 'info',
              text: 'Saved clipboard sponsor logo to uploads/images/ — synced to state & OBS.',
            });
            return;
          }
        }
      }
      if (typeof navigator.clipboard.readText === 'function') {
        const text = (await navigator.clipboard.readText()).trim();
        if (text && looksLikeSvgText(text)) {
          const result = await persistSvgMarkupOrFallback(text, 'sponsor-pasted.svg');
          if (!result.valid) {
            setStatusMessage({ type: 'error', text: result.reason });
            return;
          }
          commitLogos([
            ...effectiveLogos,
            {
              id: `sponsor-clip-svg-${Date.now()}`,
              logoUrl: result.url,
            },
          ]);
          setStatusMessage({
            type: 'info',
            text: 'Saved clipboard SVG sponsor logo to uploads/images/ — synced to OBS.',
          });
          return;
        }
        if (text && /^(https?:\/\/|data:image\/|\/)/i.test(text)) {
          const resolved = await proxyExternalImageUrlToServer(text);
          if (!resolved.ok) {
            setStatusMessage({ type: 'error', text: resolved.error });
            return;
          }
          commitLogos([
            ...effectiveLogos,
            {
              id: `sponsor-clip-url-${Date.now()}`,
              logoUrl: resolved.url,
            },
          ]);
          setStatusMessage({
            type: 'info',
            text: resolved.url.startsWith('data:image/')
              ? 'Embedded clipboard sponsor logo — saved in state & OBS.'
              : 'Added sponsor logo URL from clipboard.',
          });
          return;
        }
      }
      setStatusMessage({
        type: 'error',
        text: 'No image or URL found on clipboard.',
      });
    } catch {
      setStatusMessage({
        type: 'info',
        text: 'Clipboard access blocked — press Ctrl+V directly inside the input field.',
      });
    }
  };

  const moveLogo = (idx: number, direction: 'UP' | 'DOWN') => {
    const target = direction === 'UP' ? idx - 1 : idx + 1;
    if (target < 0 || target >= effectiveLogos.length) return;
    const next = [...effectiveLogos];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    commitLogos(next);
  };

  const removeLogo = (id: string) => {
    commitLogos(effectiveLogos.filter((item) => item.id !== id));
  };

  const updateLogoName = (id: string, name: string) => {
    commitLogos(
      effectiveLogos.map((item) =>
        item.id === id ? { ...item, name: name || undefined } : item,
      ),
    );
  };

  return (
    <div
      data-testid={testIdPrefix}
      {...dropzoneProps}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setIsDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          void handleFilesAdded(e.dataTransfer.files, false);
        }
      }}
      className={`bg-[#F8FAFC] rounded-xl p-4 space-y-3 border transition-all outline-none ${
        isDragOver || isPasteReady
          ? 'border-[#0284C7] ring-2 ring-sky-400/25'
          : 'border-slate-300'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="block text-xs font-semibold text-[#0F172A]">
              Multi-Sponsor Logo Carousel (PNG, SVG, WebP)
            </span>
            {isPasteReady && (
              <span
                data-testid={`${testIdPrefix}-paste-ready`}
                className="text-[10px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-sky-100 text-[#0284C7] border border-sky-300"
              >
                Ready to Paste (Ctrl+V)
              </span>
            )}
          </div>
          <span className="block text-[11px] text-[#475569]">
            Cycles each logo every {effectiveIntervalSec}s with a smooth 800ms cross-fade &amp; vertical glide (static if 1 logo).
          </span>
        </div>

        {/* Cycle Interval Control (1s - 120s, Default 10s = 10000ms) */}
        <div className="flex items-center gap-2 bg-white shadow-sm border border-slate-200 rounded-lg px-2.5 py-1.5">
          <Clock className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
          <label
            htmlFor={`${testIdPrefix}-interval`}
            className="text-[11px] font-medium text-slate-700 whitespace-nowrap"
          >
            Cycle Interval (Seconds)
          </label>
          <input
            id={`${testIdPrefix}-interval`}
            data-testid={`${testIdPrefix}-interval-input`}
            type="number"
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            min={1}
            max={120}
            value={effectiveIntervalSec}
            onChange={(e) => {
              const raw = Number(e.target.value);
              const sec = Number.isFinite(raw) && raw >= 1 ? Math.min(120, Math.round(raw)) : 1;
              onChange({
                sponsorLogos: effectiveLogos,
                sponsorLogoUrl: effectiveLogos[0]?.logoUrl ?? '',
                sponsorRotationIntervalMs: sec * 1000,
              });
            }}
            className="w-14 px-2 py-0.5 bg-[#F1F5F9] border border-slate-300 rounded text-xs font-mono-tabular text-[#0F172A] text-center focus:outline-none focus:border-[#0284C7]"
          />
          {effectiveIntervalMs !== DEFAULT_SPONSOR_ROTATION_MS && (
            <button
              type="button"
              title="Reset to 10s default"
              onClick={() =>
                onChange({
                  sponsorLogos: effectiveLogos,
                  sponsorLogoUrl: effectiveLogos[0]?.logoUrl ?? '',
                  sponsorRotationIntervalMs: DEFAULT_SPONSOR_ROTATION_MS,
                })
              }
              className="p-1 text-[#475569] hover:text-[#B45309]"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Add URL / Upload / Paste Row */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/svg+xml,image/webp,image/jpeg,image/gif,.png,.svg,.webp,.jpg,.jpeg,.gif,image/*"
          onChange={handleFileInputChange}
          className="hidden"
          data-testid={`${testIdPrefix}-file-input`}
        />
        <input
          ref={replaceFileInputRef}
          type="file"
          accept="image/png,image/svg+xml,image/webp,image/jpeg,image/gif,.png,.svg,.webp,.jpg,.jpeg,.gif,image/*"
          onChange={handleReplaceFileChange}
          className="hidden"
          data-testid={`${testIdPrefix}-replace-file-input`}
        />
        <button
          type="button"
          data-testid={`${testIdPrefix}-upload-btn`}
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Upload Logos</span>
        </button>

        <button
          type="button"
          data-testid={`${testIdPrefix}-paste-btn`}
          onClick={handleClipboardButton}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-[#0F172A] transition-colors"
        >
          <ClipboardPaste className="w-3.5 h-3.5 text-[#0284C7]" />
          <span>Paste Image</span>
        </button>

        <div className="flex-1 min-w-[200px] flex items-center gap-1.5">
          <input
            type="text"
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            placeholder="https://... logo URL (PNG, SVG, WebP)"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddUrl();
              }
            }}
            data-testid={`${testIdPrefix}-url-input`}
            className="flex-1 px-3 py-1.5 bg-[#F1F5F9] border border-slate-300 rounded-lg text-xs text-[#0F172A] placeholder:text-slate-500 focus:outline-none focus:border-[#0284C7]"
          />
          <button
            type="button"
            data-testid={`${testIdPrefix}-add-url-btn`}
            onClick={() => void handleAddUrl()}
            disabled={!urlInput.trim() || isProxyingUrl}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 border border-slate-200 text-xs font-semibold text-[#0F172A]"
          >
            <Plus className="w-3.5 h-3.5 text-[#D97706]" />
            <span>{isProxyingUrl ? 'Caching...' : 'Add'}</span>
          </button>
        </div>
      </div>

      {/* Uploaded Sponsor Logo Queue */}
      {effectiveLogos.length === 0 ? (
        <div
          data-testid={`${testIdPrefix}-empty`}
          className="border border-dashed border-slate-200 rounded-lg py-4 px-3 text-center text-xs text-slate-500"
        >
          No sponsor logos uploaded yet. Upload multiple PNG, SVG, or WebP files to cycle on the HUD every {effectiveIntervalSec}s.
        </div>
      ) : (
        <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
          {effectiveLogos.map((logo, idx) => (
            <div
              key={logo.id}
              data-testid={`${testIdPrefix}-item-${idx}`}
              className="flex items-center gap-2.5 bg-[#F1F5F9] border border-slate-200 rounded-lg px-2.5 py-2"
            >
              <span className="text-[11px] font-mono-tabular text-[#475569] w-5 text-center shrink-0">
                #{idx + 1}
              </span>
              <button
                type="button"
                onClick={() => triggerReplaceLogo(logo.id)}
                title="Click to replace sponsor image"
                className="group relative w-16 h-9 rounded bg-slate-800 border border-slate-300 hover:border-[#0284C7] flex items-center justify-center overflow-hidden shrink-0 px-1 cursor-pointer transition-colors"
              >
                {!failedThumbIds[logo.id] ? (
                  <img
                    src={logo.logoUrl}
                    alt={logo.name || `Sponsor ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    onError={() => setFailedThumbIds((prev) => ({ ...prev, [logo.id]: true }))}
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  <ImageIcon className="w-4 h-4 text-slate-400" />
                )}
                <span className="absolute inset-0 bg-slate-900/70 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[9px] font-bold uppercase tracking-wider text-white">
                  Replace
                </span>
              </button>
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                placeholder={`Sponsor ${idx + 1} label (optional)`}
                value={logo.name ?? ''}
                onChange={(e) => updateLogoName(logo.id, e.target.value)}
                className="flex-1 min-w-0 px-2.5 py-1 bg-white shadow-sm border border-slate-200 rounded text-xs text-[#0F172A] placeholder:text-slate-500 focus:outline-none focus:border-[#0284C7]"
              />
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title="Replace image"
                  aria-label={`Replace sponsor ${idx + 1} image`}
                  data-testid={`${testIdPrefix}-replace-${idx}`}
                  onClick={() => triggerReplaceLogo(logo.id)}
                  className="p-1.5 rounded bg-slate-100 hover:bg-sky-100 text-slate-700 hover:text-[#0284C7]"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Move sponsor ${idx + 1} up`}
                  disabled={idx === 0}
                  onClick={() => moveLogo(idx, 'UP')}
                  className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-30"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Move sponsor ${idx + 1} down`}
                  disabled={idx === effectiveLogos.length - 1}
                  onClick={() => moveLogo(idx, 'DOWN')}
                  className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-30"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove sponsor ${idx + 1}`}
                  data-testid={`${testIdPrefix}-remove-${idx}`}
                  onClick={() => removeLogo(logo.id)}
                  className="p-1.5 rounded bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {(externalWarning || statusMessage) && (
        <p
          data-testid={`${testIdPrefix}-status`}
          className={`text-[11px] ${
            externalWarning || statusMessage?.type === 'error'
              ? 'text-rose-700 font-medium'
              : 'text-emerald-700'
          }`}
        >
          {externalWarning || statusMessage?.text}
        </p>
      )}
    </div>
  );
}
