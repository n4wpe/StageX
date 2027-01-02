import React, { useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  normalizeClipboardImageBlob,
  useScopedClipboardPaste,
} from '../../utils/clipboardImagePaste';
import {
  encodeImageBlobToDataUrl,
  persistSvgMarkupOrFallback,
  uploadAssetToServer,
} from '../../utils/mediaUpload';
import {
  isSvgDataUrl,
  isSvgUrlPath,
  looksLikeSvgText,
} from '../../utils/svgSanitizer';
import { DraftInput } from './DraftInput';

interface MasterHudBgUploaderProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  testIdPrefix?: string;
  externalWarning?: string | null;
  onClearExternalWarning?: () => void;
}

const ACCEPTED_ARTWORK_ATTR =
  'image/png,image/jpeg,image/webp,image/svg+xml,image/gif,image/avif,.png,.jpg,.jpeg,.svg,.webp,.gif,.avif';

function isSupportedArtworkFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|svg|webp|gif|bmp|avif)$/i.test(file.name);
}

/**
 * Exact 1920x1080 HUD window cutout zones shown on the Manager alignment preview.
 */
const HUD_CUTOUT_GUIDES: Array<{
  id: string;
  label: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}> = [
  {
    id: 'map-info',
    label: 'Map Info',
    leftPct: (41 / 1920) * 100,
    topPct: (20 / 1080) * 100,
    widthPct: (349 / 1920) * 100,
    heightPct: (23 / 1080) * 100,
  },
  {
    id: 'tourney-bar',
    label: 'Tourney / Match',
    leftPct: (606 / 1920) * 100,
    topPct: (13 / 1080) * 100,
    widthPct: (708 / 1920) * 100,
    heightPct: (23 / 1080) * 100,
  },
  {
    id: 'left-score',
    label: 'L Score',
    leftPct: (803 / 1920) * 100,
    topPct: (36 / 1080) * 100,
    widthPct: (70 / 1920) * 100,
    heightPct: (50 / 1080) * 100,
  },
  {
    id: 'timer',
    label: 'Timer',
    leftPct: (905 / 1920) * 100,
    topPct: (36 / 1080) * 100,
    widthPct: (110 / 1920) * 100,
    heightPct: (50 / 1080) * 100,
  },
  {
    id: 'right-score',
    label: 'R Score',
    leftPct: (1047 / 1920) * 100,
    topPct: (36 / 1920) * 100,
    widthPct: (70 / 1920) * 100,
    heightPct: (50 / 1080) * 100,
  },
  {
    id: 'series-maps',
    label: 'Series / Alive',
    leftPct: (1494 / 1920) * 100,
    topPct: (20 / 1080) * 100,
    widthPct: (385 / 1920) * 100,
    heightPct: (25 / 1080) * 100,
  },
  {
    id: 'focused-player',
    label: 'Focused Card',
    leftPct: (604.5 / 1920) * 100,
    topPct: (812 / 1080) * 100,
    widthPct: (711 / 1920) * 100,
    heightPct: (166 / 1080) * 100,
  },
];

export function MasterHudBgUploader({
  id = 'master-hud-bg-url',
  value,
  onChange,
  testIdPrefix = 'master-hud-bg-uploader',
  externalWarning = null,
  onClearExternalWarning,
}: MasterHudBgUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    setPreviewFailed(false);
    setNaturalSize(null);
  }, [value]);

  const applyResolvedUrl = (resolvedUrl: string, sourceLabel: string) => {
    if (/^blob:/i.test(resolvedUrl.trim())) {
      setStatusMessage({
        type: 'error',
        text: 'Temporary blob: URLs cannot be saved. Upload or paste the artwork directly.',
      });
      return;
    }
    onChange(resolvedUrl);
    onClearExternalWarning?.();
    setStatusMessage({
      type: 'info',
      text: `Loaded ${sourceLabel} — all HUD panels now lock to its exact 1920 × 1080 coordinates.`,
    });
  };

  const handleFileBlob = async (blob: Blob, sourceName = 'hud-master-bg', fromClipboard = false) => {
    setIsUploading(true);
    setStatusMessage({ type: 'info', text: `Uploading ${sourceName} at full 1920 × 1080 resolution...` });
    try {
      const normalizedBlob = fromClipboard
        ? await normalizeClipboardImageBlob(blob)
        : blob;

      try {
        // Preserve native 1920x1080 (up to 3840px) resolution without downscaling to 1024px
        const uploadedUrl = await uploadAssetToServer(
          normalizedBlob,
          sourceName,
          undefined,
          3840,
        );
        applyResolvedUrl(uploadedUrl, sourceName);
      } catch {
        // Offline / server-less fallback: persist full 1920px Base64 Data URL directly
        const fallbackDataUrl = await encodeImageBlobToDataUrl(normalizedBlob, 1920);
        applyResolvedUrl(fallbackDataUrl, sourceName);
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Could not upload or encode artwork. Use PNG, JPG, SVG, WebP, GIF, or AVIF.',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSupportedArtworkFile(file)) {
      setStatusMessage({
        type: 'error',
        text: 'Unsupported file type. Upload PNG, JPG, SVG, WebP, GIF, or AVIF.',
      });
      return;
    }
    void handleFileBlob(file, file.name);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      if (!isSupportedArtworkFile(file)) {
        setStatusMessage({
          type: 'error',
          text: 'Unsupported file type. Drop PNG, JPG, SVG, WebP, GIF, or AVIF.',
        });
        return;
      }
      void handleFileBlob(file, file.name);
      return;
    }
    const text = e.dataTransfer.getData('text/plain')?.trim();
    if (text && (text.startsWith('http://') || text.startsWith('https://') || text.startsWith('/'))) {
      applyResolvedUrl(text, 'dropped URL');
    }
  };

  const handleSvgTextPaste = async (svgMarkup: string) => {
    const result = await persistSvgMarkupOrFallback(svgMarkup, 'hud-master-bg.svg');
    if (!result.valid) {
      setStatusMessage({
        type: 'error',
        text: result.reason || 'Invalid SVG markup.',
      });
      return;
    }
    applyResolvedUrl(result.url, 'pasted SVG artwork');
  };

  const { isPasteReady, dropzoneProps } = useScopedClipboardPaste({
    enabled: true,
    onImageFile: async (file) => {
      await handleFileBlob(file, file.name || 'clipboard.png', true);
    },
  });

  const handleUrlTextChange = (nextVal: string) => {
    const trimmed = nextVal.trim();
    if (looksLikeSvgText(trimmed)) {
      handleSvgTextPaste(trimmed);
      return;
    }
    onChange(nextVal);
    onClearExternalWarning?.();
    setStatusMessage(null);
  };

  const trimmedValue = (value ?? '').trim();
  const isVector = isSvgDataUrl(trimmedValue) || isSvgUrlPath(trimmedValue);
  const isExact1080p = naturalSize && naturalSize.w === 1920 && naturalSize.h === 1080;

  return (
    <div
      {...dropzoneProps}
      data-testid={`${testIdPrefix}-zone`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={`rounded-xl border p-4 transition-colors outline-none ${
        isDragOver
          ? 'border-[#0284C7] bg-[#E0F2FE]/50'
          : isPasteReady
          ? 'border-[#0284C7]/70 bg-[#F8FAFC]'
          : 'border-slate-200 bg-[#F8FAFC]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0284C7]" />
            <label htmlFor={id} className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              Master 1920 × 1080 HUD Panel Artwork (Coordinate-Locked Window)
            </label>
          </div>
          <p className="text-[11px] text-[#475569] mt-0.5">
            Upload one full-screen 1920 × 1080 PNG, JPG, SVG, WebP, or AVIF graphic. Every HUD panel
            (Map Info, Scores, Round Timer, Overtime, Tourney Bar, Series Maps, Players Alive, Economy,
            Impact &amp; Focused Card) automatically crops its exact screen (x, y) window.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {trimmedValue && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-toggle-guides`}
              onClick={() => setShowGuides((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {showGuides ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showGuides ? 'Hide Cutouts' : 'Show Cutouts'}
            </button>
          )}
          <button
            type="button"
            disabled={isUploading}
            data-testid={`${testIdPrefix}-upload-btn`}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0284C7] hover:bg-[#0369A1] text-white transition-colors cursor-pointer disabled:opacity-60"
          >
            {isUploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            {isUploading ? 'Uploading...' : trimmedValue ? 'Replace 1920 × 1080' : 'Upload 1920 × 1080'}
          </button>
          {trimmedValue && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-clear-btn`}
              onClick={() => {
                onChange('');
                onClearExternalWarning?.();
                setStatusMessage({
                  type: 'info',
                  text: 'Cleared master artwork — HUD panels restored to their default backgrounds.',
                });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Restore Defaults
            </button>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_ARTWORK_ATTR}
        data-testid={`${testIdPrefix}-file-input`}
        onChange={handleFileInput}
        className="hidden"
      />

      <div className="grid grid-cols-1 md:grid-cols-[280px_1fr] gap-3 items-start">
        {/* 16:9 Alignment Preview with Exact HUD Window Cutout Guides */}
        <div
          data-testid={`${testIdPrefix}-preview`}
          className="relative w-full aspect-video rounded-lg overflow-hidden border border-slate-300 bg-[#000000] flex items-center justify-center select-none"
        >
          {trimmedValue && !previewFailed ? (
            <>
              <img
                src={trimmedValue}
                alt="Master 1920x1080 HUD Artwork"
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                  }
                }}
                onError={() => setPreviewFailed(true)}
                className="w-full h-full object-fill"
              />
              {showGuides && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-black/45"
                >
                  {HUD_CUTOUT_GUIDES.map((g) => (
                    <div
                      key={g.id}
                      style={{
                        left: `${g.leftPct}%`,
                        top: `${g.topPct}%`,
                        width: `${g.widthPct}%`,
                        height: `${g.heightPct}%`,
                      }}
                      title={g.label}
                      className="absolute border border-[#38BDF8] bg-white/10"
                    />
                  ))}
                </div>
              )}
              <div className="pointer-events-none absolute bottom-1.5 right-1.5 flex items-center gap-1">
                <span
                  data-testid={`${testIdPrefix}-resolution-badge`}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide tabular-nums ${
                    isVector || isExact1080p
                      ? 'bg-emerald-600/90 text-white'
                      : 'bg-slate-900/85 text-slate-200'
                  }`}
                >
                  {isVector
                    ? 'SVG Vector · 1920 × 1080'
                    : naturalSize
                    ? `${naturalSize.w} × ${naturalSize.h}`
                    : '1920 × 1080 Locked'}
                </span>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center gap-1.5 text-center px-4 text-slate-400">
              <ImageIcon className="w-6 h-6 text-slate-500" />
              <span className="text-[11px] font-semibold text-slate-300">
                {previewFailed ? 'Artwork failed to load' : 'Drop 1920 × 1080 Artwork Here'}
              </span>
              <span className="text-[10px] text-slate-400">
                PNG · JPG · SVG · WebP · AVIF
              </span>
            </div>
          )}
        </div>

        {/* URL / Paste Input + Active Status */}
        <div className="space-y-2 min-w-0">
          <div className="flex items-center gap-2">
            <DraftInput
              id={id}
              type="text"
              data-testid={`${testIdPrefix}-url-input`}
              value={trimmedValue.startsWith('data:image/') ? '' : value}
              placeholder={
                trimmedValue.startsWith('data:image/')
                  ? 'Embedded master artwork loaded (paste URL or upload to replace)'
                  : '/uploads/... or https://... or paste artwork (Ctrl+V)'
              }
              onValueChange={handleUrlTextChange}
              className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569]">
            <span className="inline-flex items-center gap-1 text-[#0369A1] font-medium">
              <ClipboardPaste className="w-3.5 h-3.5" />
              Click here &amp; press Ctrl+V to paste artwork
            </span>
            <span className="text-slate-300">•</span>
            <span>
              {trimmedValue
                ? 'Active across all HUD windows (remember to Save Settings to persist to OBS)'
                : 'Empty = full pitch black (#000000) default (timer & map score panels stay #1E1E1E)'}
            </span>
          </div>

          {externalWarning && (
            <div className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              {externalWarning}
            </div>
          )}

          {statusMessage && (
            <div
              className={`text-xs font-medium rounded-lg px-2.5 py-1.5 border ${
                statusMessage.type === 'error'
                  ? 'text-rose-700 bg-rose-50 border-rose-200'
                  : 'text-sky-800 bg-sky-50 border-sky-200'
              }`}
            >
              {statusMessage.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
