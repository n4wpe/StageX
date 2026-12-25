import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { scheduleUnthrottledTimeout } from './unthrottledTicker';

export const HUD_BG_FALLBACK_COLOR = '#000000';
export const MASTER_HUD_CANVAS_WIDTH = 1920;
export const MASTER_HUD_CANVAS_HEIGHT = 1080;
export const HUD_CANVAS_ROOT_SELECTOR = '[data-stagex-hud-canvas="true"]';

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CanvasLockedOffset {
  x: number;
  y: number;
}

const verifiedImageUrlCache = new Set<string>();

function formatCssUrl(rawUrl: string): string {
  const escaped = rawUrl.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, '');
  return `url("${escaped}")`;
}

export function buildHudBackgroundStyle(
  resolvedImageUrl: string | null,
  fallbackColor: string = HUD_BG_FALLBACK_COLOR,
): CSSProperties {
  if (!resolvedImageUrl) {
    return {
      backgroundColor: fallbackColor,
    };
  }
  return {
    backgroundColor: fallbackColor,
    backgroundImage: formatCssUrl(resolvedImageUrl),
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
  };
}

/**
 * Computes a HUD panel's exact (x, y) origin in 1920x1080 broadcast canvas coordinates,
 * invariant to parent CSS `transform: scale(...)` used in /hud preview and Director Monitor.
 */
export function computeCanvasLockedBackgroundOffset(
  panelRect: RectLike,
  canvasRect: RectLike,
  canvasWidth: number = MASTER_HUD_CANVAS_WIDTH,
  canvasHeight: number = MASTER_HUD_CANVAS_HEIGHT,
): CanvasLockedOffset | null {
  if (
    !Number.isFinite(canvasRect.width) ||
    !Number.isFinite(canvasRect.height) ||
    canvasRect.width <= 0 ||
    canvasRect.height <= 0 ||
    !Number.isFinite(panelRect.width) ||
    !Number.isFinite(panelRect.height) ||
    panelRect.width <= 0 ||
    panelRect.height <= 0
  ) {
    return null;
  }

  const scaleX = canvasWidth / canvasRect.width;
  const scaleY = canvasHeight / canvasRect.height;
  const x = (panelRect.left - canvasRect.left) * scaleX;
  const y = (panelRect.top - canvasRect.top) * scaleY;

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }

  return {
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
  };
}

export interface AdaptiveCanvasBackgroundMetrics {
  offset: CanvasLockedOffset;
  canvasWidth: number;
  canvasHeight: number;
}

/**
 * Computes master background crop coordinates and background-size dimensions when HUD components
 * scale individually relative to an adaptive viewport stage (e.g. 4:3, 720p, 1440p, 21:9).
 */
export function computeAdaptiveCanvasBackgroundMetrics(
  panelRect: RectLike,
  canvasRect: RectLike,
  componentScale: number,
): AdaptiveCanvasBackgroundMetrics | null {
  if (
    !Number.isFinite(componentScale) ||
    componentScale <= 0 ||
    !Number.isFinite(canvasRect.width) ||
    !Number.isFinite(canvasRect.height) ||
    canvasRect.width <= 0 ||
    canvasRect.height <= 0 ||
    !Number.isFinite(panelRect.width) ||
    !Number.isFinite(panelRect.height) ||
    panelRect.width <= 0 ||
    panelRect.height <= 0
  ) {
    return null;
  }

  const x = (panelRect.left - canvasRect.left) / componentScale;
  const y = (panelRect.top - canvasRect.top) / componentScale;
  const canvasWidth = canvasRect.width / componentScale;
  const canvasHeight = canvasRect.height / componentScale;
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight)
  ) {
    return null;
  }

  return {
    offset: {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
    },
    canvasWidth: Math.round(canvasWidth * 100) / 100,
    canvasHeight: Math.round(canvasHeight * 100) / 100,
  };
}

/**
 * Builds the 1920x1080 coordinate-locked background style so any HUD panel acts like a
 * fixed-position window revealing the exact slice of the master artwork behind its (x, y).
 */
export function buildMasterCanvasWindowStyle(
  masterImageUrl: string,
  offset: CanvasLockedOffset,
  fallbackColor: string = HUD_BG_FALLBACK_COLOR,
  canvasWidth: number = MASTER_HUD_CANVAS_WIDTH,
  canvasHeight: number = MASTER_HUD_CANVAS_HEIGHT,
): CSSProperties {
  return {
    backgroundColor: fallbackColor,
    backgroundImage: formatCssUrl(masterImageUrl),
    backgroundSize: `${canvasWidth}px ${canvasHeight}px`,
    backgroundPosition: `${(-offset.x).toFixed(2)}px ${(-offset.y).toFixed(2)}px`,
    backgroundRepeat: 'no-repeat',
  };
}

export const DEFAULT_VERTICAL_RAIL_SCENE_BG_URL = '/scenebg.png';
export const DEFAULT_VERTICAL_RAIL_SCENE_GRADIENT =
  'radial-gradient(ellipse 70% 60% at 35% 45%, #122140 0%, #090D18 58%, #05070B 100%)';

/**
 * Builds the Main Zone (1751 x 988px) background style for all Two-Zone Vertical-Railed ESL
 * broadcast scenes and Face-Off stingers. Falls back cleanly to /scenebg.png + dark arena gradient
 * when no custom background is uploaded.
 */
export function buildVerticalRailSceneBgStyle(
  customBgUrl?: string | null,
): CSSProperties {
  const trimmed = (customBgUrl ?? '').trim();
  const backgroundImage = trimmed
    ? `${formatCssUrl(trimmed)}, ${DEFAULT_VERTICAL_RAIL_SCENE_GRADIENT}`
    : `url('${DEFAULT_VERTICAL_RAIL_SCENE_BG_URL}'), ${DEFAULT_VERTICAL_RAIL_SCENE_GRADIENT}`;
  return {
    borderRadius: '13px',
    backgroundColor: '#090D18',
    backgroundImage,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  };
}

function probeImageUrl(url: string): Promise<boolean> {
  if (verifiedImageUrlCache.has(url)) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(false);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const ok = img.naturalWidth > 0 && img.naturalHeight > 0;
      if (ok) {
        verifiedImageUrlCache.add(url);
      }
      resolve(ok);
    };
    img.onerror = () => {
      resolve(false);
    };
    img.src = url;
  });
}

export function useHudBackgroundStyle(
  candidates: readonly string[],
  fallbackColor: string = HUD_BG_FALLBACK_COLOR,
): CSSProperties {
  const candidatesKey = candidates.join('|');
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    for (const candidate of candidates) {
      if (candidate && verifiedImageUrlCache.has(candidate)) {
        return candidate;
      }
    }
    return null;
  });

  useEffect(() => {
    let cancelled = false;

    const resolveFirstValid = async () => {
      for (const candidate of candidates) {
        if (!candidate) continue;
        const ok = await probeImageUrl(candidate);
        if (cancelled) return;
        if (ok) {
          setResolvedUrl(candidate);
          return;
        }
      }
      if (!cancelled) {
        setResolvedUrl(null);
      }
    };

    void resolveFirstValid();

    return () => {
      cancelled = true;
    };
  }, [candidatesKey]);

  return buildHudBackgroundStyle(resolvedUrl, fallbackColor);
}

export interface HudWindowBackgroundOptions {
  /** Per-panel fallback image candidates (e.g. ['/bghud/timer-box-bg.png']) used when no master artwork is active. */
  candidates?: readonly string[];
  /** Solid/rgba fallback background color when neither master artwork nor candidate image is loaded. */
  fallbackColor?: string;
  /** Optional master 1920x1080 HUD background artwork URL from branding.masterHudBgUrl. */
  masterHudBgUrl?: string | null;
  /** Dependencies that may animate or move this panel (triggers smooth RAF sync during transitions). */
  watchDeps?: readonly unknown[];
  /** When true (e.g. panel hidden or translated off-screen), pauses coordinate updates to preserve home crop. */
  pauseMeasure?: boolean;
  /** Disable master canvas locking (e.g. standalone /minimap outside 1920x1080 HUD). Defaults to true. */
  enabled?: boolean;
}

export interface HudWindowBackgroundResult<T extends HTMLElement = HTMLDivElement> {
  ref: (node: T | null) => void;
  style: CSSProperties;
  isMasterActive: boolean;
  offset: CanvasLockedOffset | null;
}

const EMPTY_CANDIDATES: readonly string[] = [];
const EMPTY_DEPS: readonly unknown[] = [];

export function useHudWindowBackground<T extends HTMLElement = HTMLDivElement>({
  candidates = EMPTY_CANDIDATES,
  fallbackColor = HUD_BG_FALLBACK_COLOR,
  masterHudBgUrl,
  watchDeps = EMPTY_DEPS,
  pauseMeasure = false,
  enabled = true,
}: HudWindowBackgroundOptions = {}): HudWindowBackgroundResult<T> {
  const trimmedMasterUrl = enabled ? (masterHudBgUrl ?? '').trim() : '';
  const fallbackStyle = useHudBackgroundStyle(candidates, fallbackColor);

  const [resolvedMasterUrl, setResolvedMasterUrl] = useState<string | null>(() =>
    trimmedMasterUrl && verifiedImageUrlCache.has(trimmedMasterUrl) ? trimmedMasterUrl : null,
  );
  const [elementNode, setElementNode] = useState<T | null>(null);
  const elementRef = useRef<T | null>(null);
  const [offset, setOffset] = useState<CanvasLockedOffset | null>(null);
  const [canvasBoxSize, setCanvasBoxSize] = useState<{ width: number; height: number }>({
    width: MASTER_HUD_CANVAS_WIDTH,
    height: MASTER_HUD_CANVAS_HEIGHT,
  });

  const ref = useCallback((node: T | null) => {
    elementRef.current = node;
    setElementNode(node);
  }, []);

  useEffect(() => {
    if (!trimmedMasterUrl) {
      setResolvedMasterUrl(null);
      return;
    }
    if (verifiedImageUrlCache.has(trimmedMasterUrl)) {
      setResolvedMasterUrl(trimmedMasterUrl);
      return;
    }

    let cancelled = false;
    void probeImageUrl(trimmedMasterUrl).then((ok) => {
      if (cancelled) return;
      setResolvedMasterUrl(ok ? trimmedMasterUrl : null);
    });

    return () => {
      cancelled = true;
    };
  }, [trimmedMasterUrl]);

  const measureOffset = useCallback((): boolean => {
    if (pauseMeasure) return false;
    const panelEl = elementRef.current;
    if (!panelEl) return false;
    const canvasEl = panelEl.closest(HUD_CANVAS_ROOT_SELECTOR) as HTMLElement | null;
    if (!canvasEl) return false;

    const panelRect = panelEl.getBoundingClientRect();
    const canvasRect = canvasEl.getBoundingClientRect();
    const explicitScaleAttr = canvasEl.dataset.stagexHudScale;
    const explicitScale = explicitScaleAttr ? Number(explicitScaleAttr) : NaN;

    let nextOffset: CanvasLockedOffset | null = null;
    let nextWidth = MASTER_HUD_CANVAS_WIDTH;
    let nextHeight = MASTER_HUD_CANVAS_HEIGHT;

    if (Number.isFinite(explicitScale) && explicitScale > 0) {
      const adaptive = computeAdaptiveCanvasBackgroundMetrics(
        panelRect,
        canvasRect,
        explicitScale,
      );
      if (adaptive) {
        nextOffset = adaptive.offset;
        nextWidth = adaptive.canvasWidth;
        nextHeight = adaptive.canvasHeight;
      }
    } else {
      nextOffset = computeCanvasLockedBackgroundOffset(panelRect, canvasRect);
    }

    if (!nextOffset) return false;

    let changed = false;
    setOffset((prev) => {
      if (
        prev &&
        Math.abs(prev.x - nextOffset.x) < 0.05 &&
        Math.abs(prev.y - nextOffset.y) < 0.05
      ) {
        return prev;
      }
      changed = true;
      return nextOffset;
    });
    setCanvasBoxSize((prev) => {
      if (
        Math.abs(prev.width - nextWidth) < 0.1 &&
        Math.abs(prev.height - nextHeight) < 0.1
      ) {
        return prev;
      }
      changed = true;
      return { width: nextWidth, height: nextHeight };
    });
    return changed;
  }, [pauseMeasure]);

  const watchKey = watchDeps.map((d) => String(d ?? '')).join('|');

  useLayoutEffect(() => {
    if (!resolvedMasterUrl || !elementNode) return;
    measureOffset();

    const canvasEl = elementNode.closest(HUD_CANVAS_ROOT_SELECTOR) as HTMLElement | null;
    const handleEvent = () => {
      measureOffset();
    };

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            measureOffset();
          })
        : null;
    if (ro) {
      ro.observe(elementNode);
      if (canvasEl) {
        ro.observe(canvasEl);
      }
    }

    window.addEventListener('resize', handleEvent);
    canvasEl?.addEventListener('transitionend', handleEvent);

    let cancelQuickCheck: (() => void) | null = null;
    let cancelSettleCheck: (() => void) | null = null;
    if (!pauseMeasure) {
      cancelQuickCheck = scheduleUnthrottledTimeout(() => {
        cancelQuickCheck = null;
        measureOffset();
      }, 90);
      cancelSettleCheck = scheduleUnthrottledTimeout(() => {
        cancelSettleCheck = null;
        measureOffset();
      }, 280);
    }

    return () => {
      if (cancelQuickCheck) cancelQuickCheck();
      if (cancelSettleCheck) cancelSettleCheck();
      ro?.disconnect();
      window.removeEventListener('resize', handleEvent);
      canvasEl?.removeEventListener('transitionend', handleEvent);
    };
  }, [resolvedMasterUrl, elementNode, measureOffset, pauseMeasure, watchKey]);

  const isMasterActive = Boolean(resolvedMasterUrl && offset);

  const style = useMemo<CSSProperties>(() => {
    if (resolvedMasterUrl && offset) {
      return buildMasterCanvasWindowStyle(
        resolvedMasterUrl,
        offset,
        fallbackColor,
        canvasBoxSize.width,
        canvasBoxSize.height,
      );
    }
    return fallbackStyle;
  }, [
    resolvedMasterUrl,
    offset,
    fallbackColor,
    fallbackStyle,
    canvasBoxSize.width,
    canvasBoxSize.height,
  ]);

  return {
    ref,
    style,
    isMasterActive,
    offset,
  };
}
