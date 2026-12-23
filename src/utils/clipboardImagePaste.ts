import { useEffect, useId, useRef, useState } from 'react';
import {
  isBlobLikelySvg,
  looksLikeSvgText,
  sanitizeSvgBlob,
} from './svgSanitizer';

export interface ScopedPasteTargetParams {
  hoveredZoneId: string | null;
  focusedZoneId: string | null;
  activeElementTag: string | null;
  activeElementIsContentEditable: boolean;
  activeElementZoneId: string | null;
  hasImageInClipboard: boolean;
}

/**
 * Pure scoped clipboard paste resolver:
 * - Never intercepts clipboard when there is no image payload (preserving normal text Ctrl+V).
 * - Never fires if an unrelated text <input>/<textarea>/[contenteditable] is focused.
 * - Resolves strictly to ONE dropzone (either hovered, or focused via tabIndex/input inside that zone).
 */
export function resolveScopedPasteZone(params: ScopedPasteTargetParams): string | null {
  if (!params.hasImageInClipboard) {
    return null;
  }

  const tag = (params.activeElementTag ?? '').toUpperCase();
  const isTextInputFocused =
    tag === 'INPUT' || tag === 'TEXTAREA' || params.activeElementIsContentEditable;

  if (isTextInputFocused) {
    return params.activeElementZoneId ?? null;
  }

  return params.hoveredZoneId ?? params.focusedZoneId ?? null;
}

export function clipboardDataHasImage(dataTransfer: DataTransfer | null | undefined): boolean {
  if (!dataTransfer) return false;
  const items = Array.from(dataTransfer.items ?? []);
  if (items.some((item) => item.type.startsWith('image/'))) return true;
  const files = Array.from(dataTransfer.files ?? []);
  if (
    files.some(
      (f) =>
        f.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|svg|bmp|ico|avif)$/i.test(f.name || ''),
    )
  ) {
    return true;
  }
  try {
    const svgText =
      dataTransfer.getData('image/svg+xml') || dataTransfer.getData('text/plain') || '';
    if (svgText && looksLikeSvgText(svgText)) {
      return true;
    }
  } catch {
    // Ignore restricted DataTransfer text access
  }
  return false;
}

export function extractClipboardImageFile(
  dataTransfer: DataTransfer | null | undefined,
): File | null {
  if (!dataTransfer) return null;

  const files = Array.from(dataTransfer.files ?? []);
  const fileMatch = files.find(
    (f) =>
      f.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|svg|bmp|ico|avif)$/i.test(f.name || ''),
  );
  if (fileMatch) return fileMatch;

  const items = Array.from(dataTransfer.items ?? []);
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) return f;
    }
  }

  try {
    const svgText =
      dataTransfer.getData('image/svg+xml') || dataTransfer.getData('text/plain') || '';
    if (svgText && looksLikeSvgText(svgText)) {
      return new File([svgText], 'pasted-vector.svg', { type: 'image/svg+xml' });
    }
  } catch {
    // Ignore restricted DataTransfer text access
  }
  return null;
}

/**
 * Normalizes any raster clipboard Blob onto a clean PNG Blob via Canvas
 * (preserving and sanitizing SVG XML cleanly without rasterization).
 */
export async function normalizeClipboardImageBlob(
  rawBlob: Blob,
  maxDim = 1024,
): Promise<Blob> {
  if (await isBlobLikelySvg(rawBlob)) {
    const { blob } = await sanitizeSvgBlob(rawBlob);
    return blob;
  }
  const mime = (rawBlob.type || '').toLowerCase();

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(rawBlob);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let width = img.naturalWidth || img.width || 1;
      let height = img.naturalHeight || img.height || 1;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.max(1, Math.round((height * maxDim) / width));
          width = maxDim;
        } else {
          width = Math.max(1, Math.round((width * maxDim) / height));
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        if (mime === 'image/png' || mime === 'image/webp') {
          resolve(rawBlob);
        } else {
          reject(new Error('Canvas 2D context unavailable for clipboard image normalization.'));
        }
        return;
      }

      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (normalizedBlob) => {
          if (normalizedBlob) {
            resolve(normalizedBlob);
          } else if (mime === 'image/png' || mime === 'image/webp') {
            resolve(rawBlob);
          } else {
            reject(new Error('Failed to encode pasted clipboard image.'));
          }
        },
        'image/png',
        0.95,
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      if (mime === 'image/png' || mime === 'image/webp') {
        resolve(rawBlob);
      } else {
        reject(new Error('Invalid or unsupported image data on clipboard.'));
      }
    };

    img.src = objectUrl;
  });
}

// ---------------------------------------------------------------------------
// Scoped Active-Dropzone Registry (Zero simultaneous multi-uploader firing)
// ---------------------------------------------------------------------------

type RegisteredZone = {
  element: HTMLElement | null;
  onImageFile: (file: File) => void;
};

let activeHoverZoneId: string | null = null;
let activeFocusZoneId: string | null = null;
const registeredZones = new Map<string, RegisteredZone>();
const handledNativePasteEvents = new WeakSet<Event>();
let activeDocumentPasteListener: ((e: ClipboardEvent) => void) | null = null;

function findZoneIdForElement(el: Element | null): string | null {
  if (!el) return null;
  const host = el.closest?.('[data-paste-zone-id]');
  return host?.getAttribute('data-paste-zone-id') ?? null;
}

function syncScopedDocumentPasteListener() {
  if (typeof document === 'undefined') return;
  const shouldListen = activeHoverZoneId !== null || activeFocusZoneId !== null;

  if (shouldListen && !activeDocumentPasteListener) {
    activeDocumentPasteListener = (e: ClipboardEvent) => {
      if (handledNativePasteEvents.has(e) || e.defaultPrevented) return;
      const hasImage = clipboardDataHasImage(e.clipboardData);
      const activeEl = document.activeElement;
      const targetZoneId = resolveScopedPasteZone({
        hoveredZoneId: activeHoverZoneId,
        focusedZoneId: activeFocusZoneId,
        activeElementTag: activeEl?.tagName ?? null,
        activeElementIsContentEditable:
          activeEl instanceof HTMLElement ? activeEl.isContentEditable : false,
        activeElementZoneId: findZoneIdForElement(activeEl),
        hasImageInClipboard: hasImage,
      });

      if (!targetZoneId) return;
      const file = extractClipboardImageFile(e.clipboardData);
      if (!file) return;

      const handler = registeredZones.get(targetZoneId);
      if (!handler) return;

      handledNativePasteEvents.add(e);
      e.preventDefault();
      e.stopPropagation();
      handler.onImageFile(file);
    };
    document.addEventListener('paste', activeDocumentPasteListener);
  } else if (!shouldListen && activeDocumentPasteListener) {
    document.removeEventListener('paste', activeDocumentPasteListener);
    activeDocumentPasteListener = null;
  }
}

export interface UseScopedClipboardPasteOptions {
  enabled?: boolean;
  onImageFile: (file: File) => void | Promise<void>;
}

export function useScopedClipboardPaste({
  enabled = true,
  onImageFile,
}: UseScopedClipboardPasteOptions) {
  const zoneId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onImageFileRef = useRef(onImageFile);
  onImageFileRef.current = onImageFile;

  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!enabled) {
      registeredZones.delete(zoneId);
      if (activeHoverZoneId === zoneId) activeHoverZoneId = null;
      if (activeFocusZoneId === zoneId) activeFocusZoneId = null;
      syncScopedDocumentPasteListener();
      return;
    }

    registeredZones.set(zoneId, {
      element: containerRef.current,
      onImageFile: (file) => {
        void onImageFileRef.current(file);
      },
    });

    return () => {
      registeredZones.delete(zoneId);
      if (activeHoverZoneId === zoneId) activeHoverZoneId = null;
      if (activeFocusZoneId === zoneId) activeFocusZoneId = null;
      syncScopedDocumentPasteListener();
    };
  }, [enabled, zoneId]);

  const dropzoneProps = {
    ref: containerRef,
    tabIndex: enabled ? 0 : undefined,
    'data-paste-zone-id': zoneId,
    'data-paste-ready': enabled && (isHovered || isFocused) ? 'true' : 'false',
    onMouseEnter: () => {
      if (!enabled) return;
      setIsHovered(true);
      activeHoverZoneId = zoneId;
      syncScopedDocumentPasteListener();
    },
    onMouseLeave: () => {
      setIsHovered(false);
      if (activeHoverZoneId === zoneId) {
        activeHoverZoneId = null;
        syncScopedDocumentPasteListener();
      }
    },
    onFocus: () => {
      if (!enabled) return;
      setIsFocused(true);
      activeFocusZoneId = zoneId;
      syncScopedDocumentPasteListener();
    },
    onBlur: (e: React.FocusEvent<HTMLDivElement>) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      setIsFocused(false);
      if (activeFocusZoneId === zoneId) {
        activeFocusZoneId = null;
        syncScopedDocumentPasteListener();
      }
    },
    onPaste: (e: React.ClipboardEvent<HTMLDivElement>) => {
      if (!enabled) return;
      if (handledNativePasteEvents.has(e.nativeEvent) || e.defaultPrevented) return;
      const file = extractClipboardImageFile(e.clipboardData);
      if (!file) return;
      handledNativePasteEvents.add(e.nativeEvent);
      e.preventDefault();
      e.stopPropagation();
      void onImageFileRef.current(file);
    },
  };

  return {
    zoneId,
    isPasteReady: enabled && (isHovered || isFocused),
    dropzoneProps,
  };
}
