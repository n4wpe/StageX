import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  normalizeClipboardImageBlob,
  useScopedClipboardPaste,
} from '../../utils/clipboardImagePaste';
import {
  persistDataUrlIfNeeded,
  persistImageBlobOrFallback,
  persistSvgMarkupOrFallback,
} from '../../utils/mediaUpload';
import {
  REMOVE_BG_CONFIG_EVENT,
  fetchRemoveBgServerStatus,
  getAutoRemoveBgPreference,
  isRemoveBgConfigured,
  removeBackgroundFromImage,
  setAutoRemoveBgPreference,
} from '../../utils/removeBg';
import {
  isBlobLikelySvg,
  isSvgDataUrl,
  isSvgUrlPath,
  looksLikeSvgText,
} from '../../utils/svgSanitizer';
import { DraftInput } from './DraftInput';
import { useOptionalStageX } from '../../context/StageXContext';

interface ImageUploaderProps {
  id?: string;
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  helperText?: string;
  testIdPrefix?: string;
  externalWarning?: string | null;
  onClearExternalWarning?: () => void;
  enableRemoveBg?: boolean;
  linkedName?: string;
}

function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|svg|webp|gif|bmp|ico)$/i.test(file.name);
}

export function ImageUploader({
  id,
  label,
  value,
  onChange,
  placeholder = 'https://... or paste image (Ctrl+V)',
  helperText,
  testIdPrefix = 'image-uploader',
  externalWarning = null,
  onClearExternalWarning,
  enableRemoveBg = false,
  linkedName,
}: ImageUploaderProps) {
  const stageX = useOptionalStageX();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'error' | 'info'; text: string } | null>(
    null,
  );
  const [autoRemoveBg, setAutoRemoveBg] = useState<boolean>(() =>
    enableRemoveBg
      ? stageX?.sharedPreferences.autoRemoveBgOnUpload ?? getAutoRemoveBgPreference()
      : false,
  );
  const [serverRemoveBgConfigured, setServerRemoveBgConfigured] = useState(false);
  const [removeBgConfigVersion, setRemoveBgConfigVersion] = useState(0);
  const [isRemovingBg, setIsRemovingBg] = useState(false);

  useEffect(() => {
    setPreviewFailed(false);
  }, [value]);

  useEffect(() => {
    if (!enableRemoveBg || !stageX) return;
    setAutoRemoveBg(stageX.sharedPreferences.autoRemoveBgOnUpload);
    setAutoRemoveBgPreference(stageX.sharedPreferences.autoRemoveBgOnUpload);
  }, [enableRemoveBg, stageX, stageX?.sharedPreferences.autoRemoveBgOnUpload]);

  useEffect(() => {
    if (!enableRemoveBg) return;
    let active = true;
    const syncRemoveBgConfig = () => {
      setAutoRemoveBg(stageX?.sharedPreferences.autoRemoveBgOnUpload ?? getAutoRemoveBgPreference());
      setRemoveBgConfigVersion((v) => v + 1);
      void fetchRemoveBgServerStatus().then((status) => {
        if (active) setServerRemoveBgConfigured(status.configured);
      });
    };
    syncRemoveBgConfig();
    window.addEventListener(REMOVE_BG_CONFIG_EVENT, syncRemoveBgConfig);
    return () => {
      active = false;
      window.removeEventListener(REMOVE_BG_CONFIG_EVENT, syncRemoveBgConfig);
    };
  }, [enableRemoveBg, stageX]);

  const removeBgReady = useMemo(
    () => (enableRemoveBg ? isRemoveBgConfigured(serverRemoveBgConfigured) : false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enableRemoveBg, serverRemoveBgConfigured, removeBgConfigVersion],
  );

  const handleNewRawImage = (resolvedUrl: string, sourceLabel: string, customNote?: string) => {
    if (/^blob:/i.test(resolvedUrl.trim())) {
      setStatusMessage({
        type: 'error',
        text: 'Temporary blob: URLs cannot be saved. Upload or paste the image directly.',
      });
      return;
    }
    onChange(resolvedUrl);
    onClearExternalWarning?.();
    setStatusMessage({
      type: 'info',
      text:
        customNote ??
        (resolvedUrl.startsWith('data:image/')
          ? `Embedded ${sourceLabel} as persistent image — saved in state, JSON backup & OBS.`
          : resolvedUrl.startsWith('/uploads/')
          ? `Saved ${sourceLabel} to persistent folder (${resolvedUrl}).`
          : `Loaded ${sourceLabel}.`),
    });
  };

  const handleFileBlob = async (blob: Blob, sourceName = 'image', fromClipboard = false) => {
    setStatusMessage({ type: 'info', text: `Saving ${sourceName}...` });
    const normalizedBlob = fromClipboard
      ? await normalizeClipboardImageBlob(blob)
      : blob;
    const uploadOpts = {
      fileNameHint: sourceName,
      linkedName,
      convertSvgToPng: true,
    };

    if (enableRemoveBg && autoRemoveBg) {
      const looksSvg = await isBlobLikelySvg(normalizedBlob);
      if (!looksSvg) {
        if (!removeBgReady) {
          try {
            const fallbackUrl = await persistImageBlobOrFallback(normalizedBlob, uploadOpts);
            onChange(fallbackUrl);
            onClearExternalWarning?.();
          } catch {
            // ignore fallback encoding error
          }
          setStatusMessage({
            type: 'error',
            text: 'Missing remove.bg API key — kept original image. Set it in History & System -> GSI & Connections or .env.',
          });
          return;
        }

        setIsRemovingBg(true);
        setStatusMessage({ type: 'info', text: `Removing background for ${sourceName} via remove.bg...` });
        try {
          const cutoutDataUrl = await removeBackgroundFromImage(normalizedBlob, {
            serverConfigured: serverRemoveBgConfigured,
          });
          const savedCutoutUrl = await persistDataUrlIfNeeded(
            cutoutDataUrl,
            `${sourceName}-cutout.png`,
            undefined,
            linkedName,
          );
          handleNewRawImage(
            savedCutoutUrl,
            sourceName,
            `Saved ${sourceName} & removed background cleanly via remove.bg.`,
          );
        } catch (err) {
          try {
            const fallbackUrl = await persistImageBlobOrFallback(normalizedBlob, uploadOpts);
            onChange(fallbackUrl);
            onClearExternalWarning?.();
          } catch {
            // ignore fallback error
          }
          const rawErr =
            err instanceof Error && err.message
              ? err.message
              : 'remove.bg background removal failed.';
          setStatusMessage({
            type: 'error',
            text: rawErr.toLowerCase().includes('kept original')
              ? rawErr
              : `${rawErr} Kept original image.`,
          });
        } finally {
          setIsRemovingBg(false);
        }
        return;
      }
    }

    try {
      const savedUrl = await persistImageBlobOrFallback(normalizedBlob, uploadOpts);
      handleNewRawImage(savedUrl, sourceName);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : `Could not upload ${sourceName}. Please try again.`,
      });
    }
  };

  const handleManualRemoveBg = async () => {
    if (!enableRemoveBg || !value.trim() || isRemovingBg) return;
    if (isSvgUrlPath(value)) {
      setStatusMessage({
        type: 'info',
        text: 'SVG images already preserve vector transparency — no background removal needed.',
      });
      return;
    }
    if (!removeBgReady) {
      setStatusMessage({
        type: 'error',
        text: 'Missing background removal API key. Set CLEARBACKDROP_API_KEY or VITE_REMOVE_BG_API_KEY in .env, or configure it in History & System -> GSI & Connections.',
      });
      return;
    }

    setIsRemovingBg(true);
    setStatusMessage({ type: 'info', text: 'Removing background...' });
    try {
      const cutoutDataUrl = await removeBackgroundFromImage(value.trim(), {
        serverConfigured: serverRemoveBgConfigured,
      });
      const savedCutoutUrl = await persistDataUrlIfNeeded(
        cutoutDataUrl,
        'cutout.png',
        undefined,
        linkedName,
      );
      onChange(savedCutoutUrl);
      onClearExternalWarning?.();
      setStatusMessage({
        type: 'info',
        text: 'Background removed cleanly via remove.bg — transparent PNG saved to uploads/images/.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'remove.bg background removal failed.',
      });
    } finally {
      setIsRemovingBg(false);
    }
  };

  const { isPasteReady, dropzoneProps } = useScopedClipboardPaste({
    enabled: true,
    onImageFile: async (file) => {
      await handleFileBlob(file, file.name || 'clipboard.png', true);
    },
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;
    if (!isImageFile(file)) {
      setStatusMessage({
        type: 'error',
        text: 'Unsupported file type. Choose a PNG, SVG, JPG, or WebP image.',
      });
      return;
    }
    await handleFileBlob(file, file.name, false);
  };

  const handleClipboardButtonClick = async () => {
    setStatusMessage(null);
    if (!navigator.clipboard) {
      setStatusMessage({
        type: 'info',
        text: 'Focus this box and press Ctrl+V (or Cmd+V) to paste an image.',
      });
      return;
    }

    try {
      if (typeof navigator.clipboard.read === 'function') {
        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const fallbackName = imgType === 'image/svg+xml' ? 'clipboard.svg' : 'clipboard.png';
            await handleFileBlob(blob, fallbackName, true);
            return;
          }
        }
      }

      if (typeof navigator.clipboard.readText === 'function') {
        const text = (await navigator.clipboard.readText()).trim();
        if (text && looksLikeSvgText(text)) {
          const result = await persistSvgMarkupOrFallback(text, {
            fileNameHint: 'pasted-svg.png',
            linkedName,
            convertSvgToPng: true,
          });
          if (!result.valid) {
            setStatusMessage({ type: 'error', text: result.reason });
            return;
          }
          handleNewRawImage(result.url, 'pasted SVG (converted to PNG)');
          return;
        }
        if (text && (/^(https?:\/\/|data:image\/|\/)/i.test(text))) {
          handleNewRawImage(text, 'clipboard URL');
          return;
        }
      }

      setStatusMessage({
        type: 'error',
        text: 'No image found on clipboard. Copy an image or press Ctrl+V directly here.',
      });
    } catch {
      setStatusMessage({
        type: 'info',
        text: 'Clipboard prompt blocked — click the field below and press Ctrl+V to paste.',
      });
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    if (!file) return;
    if (!isImageFile(file)) {
      setStatusMessage({
        type: 'error',
        text: 'Unsupported file type. Choose a PNG, SVG, JPG, or WebP image.',
      });
      return;
    }
    await handleFileBlob(file, file.name, false);
  };

  const isDataUrl = value.startsWith('data:');
  const isSvgEmbedded = isSvgDataUrl(value);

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
        void handleDrop(e);
      }}
      className={`space-y-2.5 rounded-xl p-2.5 -m-2.5 border transition-all outline-none ${
        isDragOver || isPasteReady
          ? 'border-[#0284C7] bg-sky-50/70 ring-2 ring-sky-400/25'
          : 'border-transparent'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-medium text-[#475569]">
          {label}
        </label>
        <div className="flex items-center gap-1.5">
          {isPasteReady && (
            <span
              data-testid={`${testIdPrefix}-paste-ready`}
              className="text-[10px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-sky-100 text-[#0284C7] border border-sky-300"
            >
              Ready to Paste (Ctrl+V)
            </span>
          )}
          {isDataUrl && (
            <span className="text-[10px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
              {isSvgEmbedded ? 'Embedded SVG' : 'Embedded Image'}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          data-testid={`${testIdPrefix}-preview`}
          disabled={isRemovingBg}
          title={value ? `Click to replace ${label}` : `Click to upload ${label}`}
          onClick={() => fileInputRef.current?.click()}
          style={
            value
              ? {
                  backgroundImage:
                    'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
                  backgroundSize: '10px 10px',
                  backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0',
                  backgroundColor: '#e2e8f0',
                }
              : undefined
          }
          className="group w-14 h-14 rounded-lg bg-[#F1F5F9] border border-slate-300 hover:border-[#0284C7] flex items-center justify-center overflow-hidden shrink-0 relative cursor-pointer disabled:opacity-50 transition-colors"
        >
          {value && !previewFailed ? (
            <>
              <img
                src={value}
                alt={`${label} preview`}
                referrerPolicy="no-referrer"
                onError={() => setPreviewFailed(true)}
                className="w-full h-full object-contain p-0.5"
              />
              <span className="pointer-events-none absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[10px] font-bold uppercase tracking-wider text-white">
                Replace
              </span>
            </>
          ) : (
            <ImageIcon className="w-5 h-5 text-slate-400 my-auto" />
          )}
          {isRemovingBg && (
            <div
              data-testid={`${testIdPrefix}-removing-spinner`}
              className="absolute inset-0 bg-slate-950/70 flex items-center justify-center"
            >
              <Loader2 className="w-4 h-4 text-[#FFE314] animate-spin" />
            </div>
          )}
        </button>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <DraftInput
              id={id}
              data-testid={`${testIdPrefix}-url-input`}
              type="text"
              placeholder={placeholder}
              value={isDataUrl ? '' : value}
              onValueChange={(nextVal) => {
                setStatusMessage(null);
                onClearExternalWarning?.();
                onChange(nextVal);
              }}
              className="flex-1 min-w-0 px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm text-[#0F172A] placeholder:text-slate-500 focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          {isDataUrl && (
            <div className="text-[11px] font-mono-tabular text-[#475569] truncate">
              Saved locally as persistent broadcast image ({Math.round(value.length / 1024)} KB)
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg,image/*"
          onChange={handleFileChange}
          className="hidden"
          data-testid={`${testIdPrefix}-file-input`}
        />
        <button
          type="button"
          data-testid={`${testIdPrefix}-upload-btn`}
          disabled={isRemovingBg}
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 border border-slate-200 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 text-[#D97706]" />
          <span>{value ? 'Replace Image' : 'Upload Image'}</span>
        </button>

        <button
          type="button"
          data-testid={`${testIdPrefix}-paste-btn`}
          disabled={isRemovingBg}
          onClick={handleClipboardButtonClick}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 border border-slate-200 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
        >
          <ClipboardPaste className="w-3.5 h-3.5 text-[#0284C7]" />
          <span>Paste Image</span>
        </button>

        {enableRemoveBg && value && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-remove-bg-btn`}
            disabled={isRemovingBg}
            onClick={() => void handleManualRemoveBg()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            {isRemovingBg ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{isRemovingBg ? 'Removing BG...' : 'Remove BG'}</span>
          </button>
        )}

        {value && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-remove-btn`}
            disabled={isRemovingBg}
            onClick={() => {
              onChange('');
              setStatusMessage(null);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 disabled:opacity-50 border border-rose-200 text-xs font-semibold text-rose-700 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove</span>
          </button>
        )}
      </div>

      {enableRemoveBg && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <label className="inline-flex items-center gap-2 text-[11px] text-[#475569] cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid={`${testIdPrefix}-auto-removebg`}
              checked={autoRemoveBg}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoRemoveBg(next);
                setAutoRemoveBgPreference(next);
                stageX?.updateSharedPreferences({ autoRemoveBgOnUpload: next });
              }}
              className="rounded border-slate-300 text-[#0284C7] focus:ring-[#0284C7]"
            />
            <span>Auto-Remove Background (ClearBackdrop / remove.bg)</span>
          </label>
          <span className="text-[10px] font-mono-tabular text-slate-500">
            {removeBgReady ? 'Background removal ready' : 'Set key in GSI & Connections'}
          </span>
        </div>
      )}

      {helperText && !statusMessage && !externalWarning && (
        <p className="text-[11px] text-slate-500">{helperText}</p>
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
