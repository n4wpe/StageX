import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  computeHorizontalSquareWarpScaleX,
  computeUnifiedBlockScaleX,
} from '../../utils/stagexLogic';

export interface SquareWarpTextProps {
  text?: string;
  /** Optional multi-line text array; renders all lines stacked inside one unified scaleX transform so the entire block warps together */
  lines?: ReadonlyArray<string>;
  /** Vertical gap between lines when `lines` is provided */
  lineGapPx?: number;
  align?: 'left' | 'center' | 'right';
  /** Fixed target container width in px (used on animating wings to avoid mid-transition scale jumps) */
  availableWidthPx?: number;
  /** Minimum free padding in px preserved on BOTH left and right edges (Tier 1 default: 17.5px; Tier 2 small labels: 5px) */
  sidePaddingPx?: number;
  /** Legacy alias for sidePaddingPx */
  sideClearancePx?: number;
  /** Shared external scaleX override (applied as Math.min(selfScaleX, externalScaleX) across coordinated multi-line blocks) */
  externalScaleX?: number;
  /** Callback invoked when this element's unwarped natural width and self scaleX are measured */
  onScaleMeasure?: (selfScaleX: number, naturalWidthPx: number) => void;
  className?: string;
  innerClassName?: string;
  containerClassName?: string;
  style?: React.CSSProperties;
  /** When true, collapses the wrapper's flex layout width to naturalWidth * scaleX so inline siblings (e.g. icons) sit tightly beside warped text without overflowing */
  fitLayoutWidth?: boolean;
  testId?: string;
  dataAttributes?: Record<string, string>;
}

/**
 * Coordinates Square Warp scaleX across N separate lines of a multi-line text block
 * so the whole block compresses uniformly instead of warping only 1 line of 2.
 */
export function useUnifiedSquareWarpScale(lineCount: number) {
  const [lineScales, setLineScales] = useState<number[]>(() =>
    Array.from({ length: Math.max(1, lineCount) }, () => 1),
  );

  useEffect(() => {
    setLineScales((prev) =>
      prev.length === Math.max(1, lineCount)
        ? prev
        : Array.from({ length: Math.max(1, lineCount) }, (_, idx) => prev[idx] ?? 1),
    );
  }, [lineCount]);

  const reportLineScale = useCallback((index: number, nextScale: number) => {
    setLineScales((prev) => {
      const current = prev[index] ?? 1;
      if (Math.abs(current - nextScale) <= 0.0005) return prev;
      const copy = [...prev];
      copy[index] = nextScale;
      return copy;
    });
  }, []);

  const lineReporters = useMemo(
    () =>
      Array.from({ length: Math.max(1, lineCount) }, (_, index) => (selfScaleX: number) => {
        reportLineScale(index, selfScaleX);
      }),
    [lineCount, reportLineScale],
  );

  const unifiedScaleX = useMemo(() => computeUnifiedBlockScaleX(lineScales), [lineScales]);

  return {
    unifiedScaleX,
    lineReporters,
  };
}

/**
 * Renders single-line or unified multi-line broadcast typography at 100% locked vertical cap-height.
 * Whenever natural text width exceeds `activeZoneWidth - sidePaddingPx * 2`,
 * applies a pure horizontal square warp (`scaleX`) with `white-space: nowrap`,
 * `overflow: visible`, zero `text-overflow: ellipsis`, and zero font-size shrinkage.
 */
export const SquareWarpText: React.FC<SquareWarpTextProps> = ({
  text = '',
  lines,
  lineGapPx = 4,
  align = 'center',
  availableWidthPx,
  sidePaddingPx,
  sideClearancePx,
  externalScaleX,
  onScaleMeasure,
  className = '',
  innerClassName = 'optical-legend',
  containerClassName = '',
  style,
  fitLayoutWidth = false,
  testId,
  dataAttributes,
}) => {
  const effectiveSidePaddingPx = sidePaddingPx ?? sideClearancePx ?? 17.5;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const onScaleMeasureRef = useRef(onScaleMeasure);
  onScaleMeasureRef.current = onScaleMeasure;

  const [metrics, setMetrics] = useState<{ scaleX: number; naturalWidth: number }>({
    scaleX: 1,
    naturalWidth: 0,
  });

  const linesKey = lines ? lines.join('\u0000') : text;

  useLayoutEffect(() => {
    const textEl = textRef.current;
    const containerEl = containerRef.current;
    if (!textEl || !containerEl) return undefined;

    let cancelled = false;

    const measure = () => {
      if (cancelled) return;
      const targetWidth =
        typeof availableWidthPx === 'number' && Number.isFinite(availableWidthPx)
          ? availableWidthPx
          : containerEl.clientWidth;
      const naturalTextWidth = Math.max(textEl.scrollWidth, textEl.offsetWidth);
      const nextScale = computeHorizontalSquareWarpScaleX(
        naturalTextWidth,
        targetWidth,
        effectiveSidePaddingPx,
      );
      onScaleMeasureRef.current?.(nextScale, naturalTextWidth);
      setMetrics((prev) =>
        Math.abs(prev.scaleX - nextScale) > 0.0005 ||
        Math.abs(prev.naturalWidth - naturalTextWidth) > 0.5
          ? { scaleX: nextScale, naturalWidth: naturalTextWidth }
          : prev,
      );
    };

    measure();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => measure());
      resizeObserver.observe(textEl);
      if (availableWidthPx === undefined) {
        resizeObserver.observe(containerEl);
      }
    }

    const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
    const onFontLoaded = () => measure();
    if (fontSet) {
      void fontSet.ready.then(() => measure());
      fontSet.addEventListener?.('loadingdone', onFontLoaded);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('stagex-hud-fonts-measured', onFontLoaded);
    }

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      fontSet?.removeEventListener?.('loadingdone', onFontLoaded);
      if (typeof window !== 'undefined') {
        window.removeEventListener('stagex-hud-fonts-measured', onFontLoaded);
      }
    };
  }, [linesKey, availableWidthPx, effectiveSidePaddingPx, className, style?.fontSize, style?.fontFamily]);

  const { scaleX: selfScaleX, naturalWidth } = metrics;
  const effectiveScaleX =
    typeof externalScaleX === 'number' && Number.isFinite(externalScaleX) && externalScaleX > 0
      ? Math.max(0.1, Math.min(selfScaleX, externalScaleX))
      : selfScaleX;

  const justifyClass =
    align === 'left'
      ? 'justify-start'
      : align === 'right'
      ? 'justify-end'
      : 'justify-center';

  const alignItemsClass =
    align === 'left'
      ? 'items-start'
      : align === 'right'
      ? 'items-end'
      : 'items-center';

  const transformOrigin =
    align === 'left'
      ? 'left center'
      : align === 'right'
      ? 'right center'
      : 'center center';

  const fittedWidthStyle: React.CSSProperties | undefined =
    fitLayoutWidth && naturalWidth > 0
      ? { width: `${(naturalWidth * effectiveScaleX).toFixed(2)}px`, flexShrink: 0 }
      : undefined;

  return (
    <div
      ref={containerRef}
      data-side-padding-px={String(effectiveSidePaddingPx)}
      style={fittedWidthStyle}
      className={`flex min-w-0 items-center overflow-visible ${justifyClass} ${containerClassName}`}
    >
      <span
        ref={textRef}
        data-testid={testId}
        data-scale-x={effectiveScaleX.toFixed(4)}
        {...dataAttributes}
        style={{
          fontKerning: 'normal',
          fontFeatureSettings: '"kern" 1',
          ...style,
          transform: `scaleX(${effectiveScaleX}) scaleY(1)`,
          transformOrigin,
          willChange: 'transform',
        }}
        className={`inline-flex shrink-0 ${
          lines ? `flex-col ${alignItemsClass}` : 'items-center justify-center'
        } whitespace-nowrap overflow-visible ${className}`}
      >
        {lines ? (
          <span
            style={{ rowGap: `${lineGapPx}px` }}
            className={`flex flex-col ${alignItemsClass} whitespace-nowrap overflow-visible`}
          >
            {lines.map((line, idx) => (
              <span key={idx} className={innerClassName}>
                {line}
              </span>
            ))}
          </span>
        ) : (
          <span className={innerClassName}>{text}</span>
        )}
      </span>
    </div>
  );
};

export interface VerticalWarpTextProps {
  text: string;
  /** Maximum unclipped height available along the vertical reading axis in px */
  availableHeightPx?: number;
  /** Free padding preserved on BOTH top and bottom ends in px */
  endPaddingPx?: number;
  className?: string;
  style?: React.CSSProperties;
  containerClassName?: string;
  testId?: string;
  transformOrigin?: string;
}

/**
 * Renders vertical rotated broadcast rail text with zero truncation and locked glyph height.
 * Uses horizontal-tb layout rotated -90deg with a pure width-only warp (`scaleX(scale) scaleY(1)`)
 * so long localized or tournament titles compress strictly along the text width without warping height.
 */
export const VerticalWarpText: React.FC<VerticalWarpTextProps> = ({
  text,
  availableHeightPx,
  endPaddingPx = 4,
  className = '',
  style,
  containerClassName = '',
  testId,
  transformOrigin = 'center center',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [scaleX, setScaleX] = useState(1);

  useLayoutEffect(() => {
    const textEl = textRef.current;
    const containerEl = containerRef.current;
    if (!textEl || !containerEl) return undefined;

    let cancelled = false;
    const measure = () => {
      if (cancelled) return;
      const targetLength =
        typeof availableHeightPx === 'number' && Number.isFinite(availableHeightPx)
          ? availableHeightPx
          : containerEl.clientHeight;
      const naturalWidth = Math.max(textEl.scrollWidth, textEl.offsetWidth);
      const nextScale = computeHorizontalSquareWarpScaleX(
        naturalWidth,
        targetLength,
        endPaddingPx,
      );
      setScaleX((prev) => (Math.abs(prev - nextScale) > 0.0005 ? nextScale : prev));
    };

    measure();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => measure());
      resizeObserver.observe(textEl);
      if (availableHeightPx === undefined) {
        resizeObserver.observe(containerEl);
      }
    }

    const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
    const onFontLoaded = () => measure();
    if (fontSet) {
      void fontSet.ready.then(() => measure());
      fontSet.addEventListener?.('loadingdone', onFontLoaded);
    }

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      fontSet?.removeEventListener?.('loadingdone', onFontLoaded);
    };
  }, [text, availableHeightPx, endPaddingPx, className, style?.fontSize, style?.fontFamily]);

  return (
    <div
      ref={containerRef}
      style={
        typeof availableHeightPx === 'number' && Number.isFinite(availableHeightPx)
          ? { maxHeight: `${availableHeightPx}px` }
          : undefined
      }
      className={`flex min-h-0 items-center justify-center overflow-visible ${containerClassName}`}
    >
      <span
        ref={textRef}
        data-testid={testId}
        data-scale-x={scaleX.toFixed(4)}
        style={{
          writingMode: 'horizontal-tb',
          ...style,
          transform: `rotate(-90deg) scaleX(${scaleX}) scaleY(1)`,
          transformOrigin,
          willChange: 'transform',
        }}
        className={`shrink-0 whitespace-nowrap overflow-visible ${className}`}
      >
        {text}
      </span>
    </div>
  );
};

