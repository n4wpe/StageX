import type React from 'react';

export type AvatarShotType = 'HEAD_TO_CHEST' | 'HEAD_TO_WAIST';

export interface AvatarSubjectBounds {
  naturalWidth: number;
  naturalHeight: number;
  /** Normalized 0..1 coordinates of the opaque subject bounding box */
  contentLeft: number;
  contentTop: number;
  contentRight: number;
  contentBottom: number;
  /** True when the image contains meaningful transparency (cutout PNG/WebP) */
  hasTransparency: boolean;
  /** Normalized 0..1 offset from contentTop to contentBottom where row width first reaches >= 78% of max width */
  shoulderYFrac: number;
}

export interface AvatarFramingAnalysis {
  shotType: AvatarShotType;
  bounds: AvatarSubjectBounds;
  /** Fraction of subject height to display when cropping a head-to-waist shot down to head-to-chest */
  cropHeightFrac: number;
}

const ANALYSIS_CACHE_MAX = 200;
const analysisCache = new Map<string, AvatarFramingAnalysis>();

const ALPHA_THRESHOLD = 24;
const SAMPLE_MAX_DIM = 96;

/**
 * Classifies an avatar as HEAD_TO_CHEST vs HEAD_TO_WAIST from its natural
 * dimensions and (when available) opaque cutout silhouette profile.
 */
export function classifyAvatarShot(bounds: AvatarSubjectBounds): AvatarFramingAnalysis {
  const safeW = Math.max(1, bounds.naturalWidth);
  const safeH = Math.max(1, bounds.naturalHeight);
  const contentW = Math.max(0.05, bounds.contentRight - bounds.contentLeft) * safeW;
  const contentH = Math.max(0.05, bounds.contentBottom - bounds.contentTop) * safeH;
  const contentAspect = contentW / contentH;

  let shotType: AvatarShotType;
  let cropHeightFrac = 1;

  if (bounds.hasTransparency) {
    // Head-to-chest cutouts are wide/compact relative to their height and reach shoulder width low (near the bottom).
    // Head-to-waist cutouts are taller relative to shoulder width and widen much higher up (leaving long torso below).
    if (contentAspect >= 0.92) {
      shotType = 'HEAD_TO_CHEST';
    } else if (contentAspect <= 0.78) {
      shotType = 'HEAD_TO_WAIST';
    } else {
      // Ambiguous band (0.78 < aspect < 0.92): use where the shoulders begin relative to subject height.
      shotType = bounds.shoulderYFrac >= 0.48 ? 'HEAD_TO_CHEST' : 'HEAD_TO_WAIST';
    }
  } else {
    // Opaque photo fallback: rely on natural image aspect ratio.
    const naturalAspect = safeW / safeH;
    shotType = naturalAspect >= 0.85 ? 'HEAD_TO_CHEST' : 'HEAD_TO_WAIST';
  }

  if (shotType === 'HEAD_TO_WAIST') {
    // Target a head-to-chest slice whose width-to-height ratio is ~1.0–1.18 (full head, neck, shoulders, upper chest)
    // clamped tightly so waist/midsection is cropped away without cutting into the chin or collar.
    const desiredSliceH = contentW / 0.96;
    const rawFrac = desiredSliceH / contentH;
    cropHeightFrac = Math.max(0.5, Math.min(0.68, rawFrac));
  }

  return {
    shotType,
    bounds,
    cropHeightFrac,
  };
}

/**
 * Computes subject bounding box & shoulder line from raw RGBA pixel data (used in browser & unit tests).
 */
export function extractAvatarBoundsFromRgba(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  naturalWidth: number,
  naturalHeight: number,
): AvatarSubjectBounds {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  let minX = safeW;
  let minY = safeH;
  let maxX = -1;
  let maxY = -1;
  let transparentPixels = 0;
  const totalPixels = safeW * safeH;
  const rowMinX = new Int32Array(safeH).fill(safeW);
  const rowMaxX = new Int32Array(safeH).fill(-1);

  for (let y = 0; y < safeH; y += 1) {
    const rowOffset = y * safeW * 4;
    for (let x = 0; x < safeW; x += 1) {
      const a = rgba[rowOffset + x * 4 + 3] ?? 255;
      if (a <= ALPHA_THRESHOLD) {
        transparentPixels += 1;
        continue;
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x < rowMinX[y]) rowMinX[y] = x;
      if (x > rowMaxX[y]) rowMaxX[y] = x;
    }
  }

  const hasTransparency = transparentPixels / totalPixels >= 0.05;

  // Fallback if image is fully transparent or failed to produce usable bounds
  if (maxX < minX || maxY < minY) {
    return {
      naturalWidth: Math.max(1, naturalWidth),
      naturalHeight: Math.max(1, naturalHeight),
      contentLeft: 0,
      contentTop: 0,
      contentRight: 1,
      contentBottom: 1,
      hasTransparency: false,
      shoulderYFrac: 0.55,
    };
  }

  const contentSpanY = Math.max(1, maxY - minY + 1);
  let maxRowWidth = 0;
  for (let y = minY; y <= maxY; y += 1) {
    if (rowMaxX[y] >= rowMinX[y]) {
      const span = rowMaxX[y] - rowMinX[y] + 1;
      if (span > maxRowWidth) maxRowWidth = span;
    }
  }

  let shoulderRow = minY + Math.floor(contentSpanY * 0.55);
  if (maxRowWidth > 0) {
    const thresholdWidth = maxRowWidth * 0.78;
    for (let y = minY; y <= maxY; y += 1) {
      if (rowMaxX[y] >= rowMinX[y]) {
        const span = rowMaxX[y] - rowMinX[y] + 1;
        if (span >= thresholdWidth) {
          shoulderRow = y;
          break;
        }
      }
    }
  }

  return {
    naturalWidth: Math.max(1, naturalWidth),
    naturalHeight: Math.max(1, naturalHeight),
    contentLeft: minX / safeW,
    contentTop: minY / safeH,
    contentRight: (maxX + 1) / safeW,
    contentBottom: (maxY + 1) / safeH,
    hasTransparency,
    shoulderYFrac: (shoulderRow - minY) / contentSpanY,
  };
}

/**
 * Inspects a loaded <img> element once per URL (cached in memory).
 * Safely falls back to natural dimensions if CORS prevents pixel readback.
 */
export function analyzeLoadedAvatarImage(
  url: string,
  img: HTMLImageElement,
): AvatarFramingAnalysis {
  const cached = analysisCache.get(url);
  if (cached) return cached;

  const naturalWidth = Math.max(1, img.naturalWidth || 1);
  const naturalHeight = Math.max(1, img.naturalHeight || 1);

  let bounds: AvatarSubjectBounds = {
    naturalWidth,
    naturalHeight,
    contentLeft: 0,
    contentTop: 0,
    contentRight: 1,
    contentBottom: 1,
    hasTransparency: false,
    shoulderYFrac: 0.55,
  };

  if (typeof document !== 'undefined') {
    try {
      const scale = Math.min(1, SAMPLE_MAX_DIM / Math.max(naturalWidth, naturalHeight));
      const sw = Math.max(1, Math.round(naturalWidth * scale));
      const sh = Math.max(1, Math.round(naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.clearRect(0, 0, sw, sh);
        ctx.drawImage(img, 0, 0, sw, sh);
        const imageData = ctx.getImageData(0, 0, sw, sh);
        bounds = extractAvatarBoundsFromRgba(
          imageData.data,
          sw,
          sh,
          naturalWidth,
          naturalHeight,
        );
      }
    } catch {
      // Cross-origin image without CORS headers: keep natural aspect-ratio fallback
    }
  }

  const analysis = classifyAvatarShot(bounds);
  if (analysisCache.size >= ANALYSIS_CACHE_MAX) {
    const oldestKey = analysisCache.keys().next().value;
    if (oldestKey !== undefined) {
      analysisCache.delete(oldestKey);
    }
  }
  analysisCache.set(url, analysis);
  return analysis;
}

/**
 * Computes lightweight absolute CSS positioning for rendering the avatar inside
 * the focused player card box:
 * - HEAD_TO_CHEST: shows the full subject inside the placeholder, anchored flush to bottom-center.
 * - HEAD_TO_WAIST: crops below the chest so head, neck, shoulders, and upper chest fill the height cleanly.
 */
export function computeFocusedAvatarImgStyle(
  analysis: AvatarFramingAnalysis | null,
  boxWidthPx: number,
  boxHeightPx: number,
): React.CSSProperties {
  if (!analysis) {
    return {
      width: '100%',
      height: '100%',
      objectFit: 'contain',
      objectPosition: 'bottom center',
    };
  }

  const { bounds, shotType, cropHeightFrac } = analysis;
  const natW = Math.max(1, bounds.naturalWidth);
  const natH = Math.max(1, bounds.naturalHeight);
  const contentW = Math.max(1, (bounds.contentRight - bounds.contentLeft) * natW);
  const contentH = Math.max(1, (bounds.contentBottom - bounds.contentTop) * natH);
  const contentCenterX = ((bounds.contentLeft + bounds.contentRight) / 2) * natW;

  if (shotType === 'HEAD_TO_CHEST') {
    if (!bounds.hasTransparency) {
      return {
        width: '100%',
        height: '100%',
        objectFit: 'contain',
        objectPosition: 'bottom center',
      };
    }

    // Fit 100% of the visible head-to-chest cutout cleanly inside the placeholder,
    // anchored flush to the bottom nameplate edge while trimming excessive empty transparent margin.
    const scale = Math.min(boxWidthPx / contentW, boxHeightPx / contentH);
    const renderW = natW * scale;
    const renderH = natH * scale;
    const left = boxWidthPx / 2 - contentCenterX * scale;
    const bottomEdgeOfSubject = bounds.contentBottom * natH * scale;
    const top = boxHeightPx - bottomEdgeOfSubject;

    return {
      position: 'absolute',
      width: `${renderW}px`,
      height: `${renderH}px`,
      maxWidth: 'none',
      maxHeight: 'none',
      left: `${left}px`,
      top: `${top}px`,
    };
  }

  // HEAD_TO_WAIST: for opaque images (no alpha cutout), keep clean edge-to-edge top-aligned cover framing
  // so no stray strip of background appears above the photo's top edge.
  if (!bounds.hasTransparency) {
    return {
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      objectPosition: 'top center',
    };
  }

  // Transparent cutout HEAD_TO_WAIST: show head-to-chest slice anchored near the top with slight headroom,
  // cropping the lower torso and waist cleanly below the bottom border.
  const sliceH = Math.max(1, contentH * cropHeightFrac);
  const headroomPx = 4;
  const usableBoxH = Math.max(1, boxHeightPx - headroomPx);
  const scale = Math.min(usableBoxH / sliceH, (boxWidthPx * 1.15) / contentW);
  const renderW = natW * scale;
  const renderH = natH * scale;
  const left = boxWidthPx / 2 - contentCenterX * scale;
  const top = headroomPx - bounds.contentTop * natH * scale;

  return {
    position: 'absolute',
    width: `${renderW}px`,
    height: `${renderH}px`,
    maxWidth: 'none',
    maxHeight: 'none',
    left: `${left}px`,
    top: `${top}px`,
  };
}
