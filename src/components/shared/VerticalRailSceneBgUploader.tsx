import React, { useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Eye,
  EyeOff,
  Image as ImageIcon,
  LayoutPanelLeft,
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

interface VerticalRailSceneBgUploaderProps {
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
 * Full-resolution uploader & live Two-Zone ESL frame preview for the Vertical-Railed
 * Broadcast Scene background (1751 x 988 px rounded main stage + 153 px right-edge rail).
 */
export function VerticalRailSceneBgUploader({
  id = 'vertical-rail-scene-bg-url',
  value,
  onChange,
  testIdPrefix = 'vertical-rail-scene-bg-uploader',
  externalWarning = null,
  onClearExternalWarning,
}: VerticalRailSceneBgUploaderProps) {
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
      text: `Loaded ${sourceLabel} — applied across all vertical-railed broadcast scenes & Face-Off stinger.`,
    });
  };

  const handleFileBlob = async (
    blob: Blob,
    sourceName = 'vertical-rail-scene-bg',
    fromClipboard = false,
  ) => {
    setIsUploading(true);
    setStatusMessage({
      type: 'info',
      text: `Uploading ${sourceName} at full resolution...`,
    });
    try {
      const normalizedBlob = fromClipboard
        ? await normalizeClipboardImageBlob(blob)
        : blob;

      try {
        const uploadedUrl = await uploadAssetToServer(
          normalizedBlob,
          sourceName,
          undefined,
          3840,
        );
        applyResolvedUrl(uploadedUrl, sourceName);
      } catch {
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
    const result = await persistSvgMarkupOrFallback(svgMarkup, 'vertical-rail-scene-bg.svg');
    if (!result.valid) {
      setStatusMessage({
        type: 'error',
        text: result.reason || 'Invalid SVG markup.',
      });
      return;
    }
    applyResolvedUrl(result.url, 'pasted SVG background');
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
  const previewImgSrc = trimmedValue && !previewFailed ? trimmedValue : '';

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
            <LayoutPanelLeft className="w-4 h-4 text-[#0284C7]" />
            <label htmlFor={id} className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              Vertical-Railed Scene Background (1751 × 988 Main Zone)
            </label>
          </div>
          <p className="text-[11px] text-[#475569] mt-0.5">
            Upload a custom PNG, JPG, SVG, WebP, or AVIF backdrop for all vertical-railed ESL scenes
            (Matchup, Standings, Stats, Fixtures, Halftime/Final, Post-Match, Champions, Announcement &amp;
            Face-Off). Recommended 1751 × 988 or 1920 × 1080.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`${testIdPrefix}-toggle-guides`}
            onClick={() => setShowGuides((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            {showGuides ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showGuides ? 'Hide Frame' : 'Show Frame'}
          </button>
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
            {isUploading ? 'Uploading...' : trimmedValue ? 'Replace Scene BG' : 'Upload Scene BG'}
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
                  text: 'Cleared custom scene background — restored default /scenebg.png arena backdrop.',
                });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Restore Default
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
        {/* Live Two-Zone ESL 1920x1080 Frame Preview (1751x988 rounded stage + 153px black vertical rail) */}
        <div
          data-testid={`${testIdPrefix}-preview`}
          className="relative w-full aspect-video rounded-lg overflow-hidden border border-slate-300 bg-[#000000] select-none"
        >
          {/* Main Zone (left: 0.83%, top: 4.26%, width: 91.2%, height: 91.48%) */}
          <div
            style={{
              left: showGuides ? `${(16 / 1920) * 100}%` : '0%',
              top: showGuides ? `${(46 / 1080) * 100}%` : '0%',
              width: showGuides ? `${(1751 / 1920) * 100}%` : '100%',
              height: showGuides ? `${(988 / 1080) * 100}%` : '100%',
              borderRadius: showGuides ? '4px' : '0px',
              background:
                'radial-gradient(ellipse 70% 60% at 35% 45%, #122140 0%, #090D18 58%, #05070B 100%)',
            }}
            className="absolute overflow-hidden flex items-center justify-center transition-all duration-200"
          >
            {previewImgSrc ? (
              <img
                src={previewImgSrc}
                alt="Vertical-Railed Scene Background"
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                  }
                }}
                onError={() => setPreviewFailed(true)}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-1 text-center px-3 text-slate-400">
                <ImageIcon className="w-5 h-5 text-slate-500" />
                <span className="text-[10px] font-semibold text-slate-300">
                  {previewFailed ? 'Background failed to load' : 'Default /scenebg.png Active'}
                </span>
                <span className="text-[9px] text-slate-400">
                  Drop PNG · JPG · SVG · WebP · AVIF
                </span>
              </div>
            )}

            {/* Subtle Left Vertical Title Safe-Zone Guide */}
            {showGuides && (
              <div
                aria-hidden="true"
                style={{
                  left: `${(32 / 1751) * 100}%`,
                  top: `${(44 / 988) * 100}%`,
                  width: `${(144 / 1751) * 100}%`,
                  bottom: `${(40 / 988) * 100}%`,
                }}
                title="Left Vertical Scene Title Zone"
                className="pointer-events-none absolute border border-dashed border-[#FFEE00]/65 bg-[#FFEE00]/10"
              />
            )}
          </div>

          {/* Right-Edge 153px Tourney Rail Indicator */}
          {showGuides && (
            <div
              aria-hidden="true"
              style={{ width: `${(153 / 1920) * 100}%` }}
              title="Right-Edge 153px Tourney Panel Rail"
              className="pointer-events-none absolute top-0 right-0 bottom-0 flex flex-col items-center justify-between py-2 bg-[#000000] border-l border-white/15"
            >
              <span className="w-1 h-4 rounded-full bg-white/30" />
              <span className="w-1 h-6 rounded-full bg-white/60" />
              <span className="w-2.5 h-2.5 rounded-sm bg-white/40" />
            </div>
          )}

          {trimmedValue && !previewFailed && (
            <div className="pointer-events-none absolute bottom-1.5 left-2 flex items-center gap-1">
              <span
                data-testid={`${testIdPrefix}-resolution-badge`}
                className="px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide tabular-nums bg-emerald-600/90 text-white"
              >
                {isVector
                  ? 'SVG Vector'
                  : naturalSize
                  ? `${naturalSize.w} × ${naturalSize.h}`
                  : 'Custom Scene BG'}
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
                  ? 'Embedded scene background loaded (paste URL or upload to replace)'
                  : '/uploads/... or https://... or paste image (Ctrl+V)'
              }
              onValueChange={handleUrlTextChange}
              className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569]">
            <span className="inline-flex items-center gap-1 text-[#0369A1] font-medium">
              <ClipboardPaste className="w-3.5 h-3.5" />
              Click here &amp; press Ctrl+V to paste background
            </span>
            <span className="text-slate-300">•</span>
            <span>
              {trimmedValue
                ? 'Active on all vertical-railed scenes (Save Settings to sync to OBS)'
                : 'Empty = uses built-in /scenebg.png arena backdrop'}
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
