import type { ChromaKeyConfig } from '../types/stagex';

export interface ChromaKeyPreset {
  id: 'BRIGHT_GREEN' | 'STUDIO_GREEN' | 'CHROMA_BLUE';
  label: string;
  hex: string;
}

export const CHROMA_KEY_PRESETS: ChromaKeyPreset[] = [
  { id: 'BRIGHT_GREEN', label: 'Bright Green', hex: '#00FF00' },
  { id: 'STUDIO_GREEN', label: 'Studio Green', hex: '#00B140' },
  { id: 'CHROMA_BLUE', label: 'Chroma Blue', hex: '#0047BB' },
];

export const DEFAULT_CHROMA_KEY_CONFIG: ChromaKeyConfig = {
  enabled: true,
  keyColor: '#00FF00',
  similarity: 38,
  smoothness: 12,
  spillReduction: 65,
};

export function normalizeChromaHex(hex: string | undefined | null, fallback = '#00FF00'): string {
  const raw = (hex ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return `#${raw.toUpperCase()}`;
  }
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const r = raw[1];
    const g = raw[2];
    const b = raw[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function normalizeChromaKeyConfig(
  raw?: Partial<ChromaKeyConfig> | null,
  defaultEnabled = DEFAULT_CHROMA_KEY_CONFIG.enabled,
): ChromaKeyConfig {
  const clampPct = (val: unknown, fallback: number): number => {
    const n = typeof val === 'number' ? val : Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(100, Math.round(n)));
  };

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : defaultEnabled,
    keyColor: normalizeChromaHex(raw?.keyColor, DEFAULT_CHROMA_KEY_CONFIG.keyColor),
    similarity: clampPct(raw?.similarity, DEFAULT_CHROMA_KEY_CONFIG.similarity),
    smoothness: clampPct(raw?.smoothness, DEFAULT_CHROMA_KEY_CONFIG.smoothness),
    spillReduction: clampPct(raw?.spillReduction, DEFAULT_CHROMA_KEY_CONFIG.spillReduction ?? 65),
  };
}

export function parseHexColorToRgb(hex: string): [number, number, number] {
  const clean = normalizeChromaHex(hex);
  const r = parseInt(clean.slice(1, 3), 16) / 255;
  const g = parseInt(clean.slice(3, 5), 16) / 255;
  const b = parseInt(clean.slice(5, 7), 16) / 255;
  return [r, g, b];
}

/**
 * ITU-R BT.709 RGB -> (Y, Cb, Cr) conversion matching OBS Studio's Chroma Key filter.
 * Y in [0, 1], Cb/Cr centered at 0.5 in [0, 1].
 */
export function rgbToYCbCr(r: number, g: number, b: number): [number, number, number] {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const cb = 0.5 - 0.114572 * r - 0.385428 * g + 0.5 * b;
  const cr = 0.5 + 0.5 * r - 0.454153 * g - 0.045847 * b;
  return [y, cb, cr];
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Maps UI 0..100 percentages to YCbCr chroma distance thresholds.
 * In YCbCr CbCr space, pure green (#00FF00) vs white/grey is ~0.59,
 * and typical compressed H.264/VP9 green-screen variations fall within 0.05..0.48.
 */
export function resolveChromaThresholds(config: ChromaKeyConfig): {
  similarityRadius: number;
  smoothnessRange: number;
  spillStrength: number;
} {
  const simPct = Math.max(0, Math.min(100, config.similarity));
  const smoothPct = Math.max(0, Math.min(100, config.smoothness));
  const spillPct = Math.max(0, Math.min(100, config.spillReduction ?? 65));

  // Scale similarity 0..100 -> 0.00..0.72 CbCr radius (38% -> ~0.274, cleanly removes compressed shaded green)
  const similarityRadius = (simPct / 100) * 0.72;
  // Scale smoothness 0..100 -> 0.002..0.72 feathering band (12% -> ~0.086, smooth anti-aliased edge)
  const smoothnessRange = Math.max(0.002, (smoothPct / 100) * 0.72);
  const spillStrength = spillPct / 100;

  return { similarityRadius, smoothnessRange, spillStrength };
}

/**
 * Exact CPU reference implementation matching the WebGL GLSL fragment shader.
 * Used for Canvas2D fallback when WebGL is unavailable and for deterministic unit tests.
 */
export function evaluateChromaKeyPixel(
  r: number,
  g: number,
  b: number,
  config: ChromaKeyConfig,
): { r: number; g: number; b: number; a: number } {
  if (!config.enabled) {
    return { r, g, b, a: 1 };
  }

  const [kr, kg, kb] = parseHexColorToRgb(config.keyColor);
  const [, keyCb, keyCr] = rgbToYCbCr(kr, kg, kb);
  const [luma, pxCb, pxCr] = rgbToYCbCr(r, g, b);

  const dCb = pxCb - keyCb;
  const dCr = pxCr - keyCr;
  const chromaDist = Math.hypot(dCb, dCr);

  const { similarityRadius, smoothnessRange, spillStrength } = resolveChromaThresholds(config);

  // Smooth alpha mask: 0 inside key radius, feathered to 1 across smoothness band
  const alpha = smoothstep(similarityRadius, similarityRadius + smoothnessRange, chromaDist);
  if (alpha <= 0.001) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  // Spill suppression: desaturate green/blue edge bleed smoothly toward luminance-matched neutral
  const spillBandEnd = similarityRadius + smoothnessRange * 2.4 + 0.14;
  const spillMask = 1 - smoothstep(similarityRadius, spillBandEnd, chromaDist);

  let outR = r;
  let outG = g;
  let outB = b;

  if (spillStrength > 0 && spillMask > 0) {
    // Key-dominant channel suppression (green screen vs blue screen)
    const isGreenKey = kg >= kb && kg >= kr;
    const isBlueKey = kb > kg && kb >= kr;
    const blend = clamp01(spillMask * spillStrength);

    if (isGreenKey) {
      const avgRb = 0.5 * (r + b);
      const excessGreen = Math.max(0, g - avgRb);
      outG = g - excessGreen * blend;
      // Gently lift towards luminance neutral on feathered anti-aliased edge
      const neutralMix = blend * 0.45 * (1 - alpha * 0.5);
      outR = outR + (luma - outR) * neutralMix;
      outG = outG + (luma - outG) * neutralMix;
      outB = outB + (luma - outB) * neutralMix;
    } else if (isBlueKey) {
      const avgRg = 0.5 * (r + g);
      const excessBlue = Math.max(0, b - avgRg);
      outB = b - excessBlue * blend;
      const neutralMix = blend * 0.45 * (1 - alpha * 0.5);
      outR = outR + (luma - outR) * neutralMix;
      outG = outG + (luma - outG) * neutralMix;
      outB = outB + (luma - outB) * neutralMix;
    } else {
      outR = r + (luma - r) * blend;
      outG = g + (luma - g) * blend;
      outB = b + (luma - b) * blend;
    }
  }

  return {
    r: clamp01(outR),
    g: clamp01(outG),
    b: clamp01(outB),
    a: clamp01(alpha),
  };
}

/**
 * Zero-allocation frame processor for Canvas2D software fallback (used in CPU-only
 * Electron overlay windows when WebGL is disabled). Hoists key-color conversion and
 * threshold constants once per frame instead of allocating per pixel.
 */
export function applyChromaKeyToImageData(
  data: Uint8ClampedArray,
  config: ChromaKeyConfig,
): void {
  if (!config.enabled || data.length < 4) return;

  const [kr, kg, kb] = parseHexColorToRgb(config.keyColor);
  const [, keyCb, keyCr] = rgbToYCbCr(kr, kg, kb);
  const { similarityRadius, smoothnessRange, spillStrength } = resolveChromaThresholds(config);
  const alphaEdge1 = similarityRadius + smoothnessRange;
  const invAlphaRange = alphaEdge1 > similarityRadius ? 1 / (alphaEdge1 - similarityRadius) : 0;
  const spillBandEnd = similarityRadius + smoothnessRange * 2.4 + 0.14;
  const invSpillRange = spillBandEnd > similarityRadius ? 1 / (spillBandEnd - similarityRadius) : 0;
  const isGreenKey = kg >= kb && kg >= kr;
  const isBlueKey = !isGreenKey && kb > kg && kb >= kr;
  const inv255 = 1 / 255;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] * inv255;
    const g = data[i + 1] * inv255;
    const b = data[i + 2] * inv255;

    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const pxCb = 0.5 - 0.114572 * r - 0.385428 * g + 0.5 * b;
    const pxCr = 0.5 + 0.5 * r - 0.454153 * g - 0.045847 * b;

    const dCb = pxCb - keyCb;
    const dCr = pxCr - keyCr;
    const chromaDist = Math.sqrt(dCb * dCb + dCr * dCr);

    let alpha: number;
    if (invAlphaRange === 0) {
      alpha = chromaDist >= alphaEdge1 ? 1 : 0;
    } else {
      let t = (chromaDist - similarityRadius) * invAlphaRange;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      alpha = t * t * (3 - 2 * t);
    }

    if (alpha <= 0.001) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }

    let outR = r;
    let outG = g;
    let outB = b;

    if (spillStrength > 0) {
      let spillStep: number;
      if (invSpillRange === 0) {
        spillStep = chromaDist >= spillBandEnd ? 1 : 0;
      } else {
        let ts = (chromaDist - similarityRadius) * invSpillRange;
        if (ts < 0) ts = 0;
        else if (ts > 1) ts = 1;
        spillStep = ts * ts * (3 - 2 * ts);
      }
      const spillMask = 1 - spillStep;
      if (spillMask > 0) {
        let blend = spillMask * spillStrength;
        if (blend < 0) blend = 0;
        else if (blend > 1) blend = 1;

        if (isGreenKey) {
          const avgRb = 0.5 * (r + b);
          const excessGreen = g > avgRb ? g - avgRb : 0;
          outG = g - excessGreen * blend;
          const neutralMix = blend * 0.45 * (1 - alpha * 0.5);
          outR += (luma - outR) * neutralMix;
          outG += (luma - outG) * neutralMix;
          outB += (luma - outB) * neutralMix;
        } else if (isBlueKey) {
          const avgRg = 0.5 * (r + g);
          const excessBlue = b > avgRg ? b - avgRg : 0;
          outB = b - excessBlue * blend;
          const neutralMix = blend * 0.45 * (1 - alpha * 0.5);
          outR += (luma - outR) * neutralMix;
          outG += (luma - outG) * neutralMix;
          outB += (luma - outB) * neutralMix;
        } else {
          outR = r + (luma - r) * blend;
          outG = g + (luma - g) * blend;
          outB = b + (luma - b) * blend;
        }
      }
    }

    data[i] = Math.round((outR < 0 ? 0 : outR > 1 ? 1 : outR) * 255);
    data[i + 1] = Math.round((outG < 0 ? 0 : outG > 1 ? 1 : outG) * 255);
    data[i + 2] = Math.round((outB < 0 ? 0 : outB > 1 ? 1 : outB) * 255);
    data[i + 3] = Math.round((alpha < 0 ? 0 : alpha > 1 ? 1 : alpha) * 255);
  }
}

export const CHROMA_KEY_VERTEX_SHADER = `
attribute vec2 a_position;
attribute vec2 a_texCoord;
varying vec2 v_texCoord;

void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  v_texCoord = a_texCoord;
}
`;

export const CHROMA_KEY_FRAGMENT_SHADER = `
precision mediump float;

uniform sampler2D u_video;
uniform vec3 u_keyColor;
uniform vec2 u_keyCbCr;
uniform float u_similarity;
uniform float u_smoothness;
uniform float u_spill;
uniform float u_enabled;

varying vec2 v_texCoord;

vec3 rgb2ycbcr(vec3 c) {
  float y  = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  float cb = 0.5 - 0.114572 * c.r - 0.385428 * c.g + 0.5 * c.b;
  float cr = 0.5 + 0.5 * c.r - 0.454153 * c.g - 0.045847 * c.b;
  return vec3(y, cb, cr);
}

void main() {
  vec4 tex = texture2D(u_video, v_texCoord);
  if (u_enabled < 0.5) {
    gl_FragColor = vec4(tex.rgb * tex.a, tex.a);
    return;
  }

  vec3 ycbcr = rgb2ycbcr(tex.rgb);
  float dist = distance(ycbcr.yz, u_keyCbCr);

  float alpha = smoothstep(u_similarity, u_similarity + max(u_smoothness, 0.002), dist);
  float finalAlpha = alpha * tex.a;

  if (finalAlpha <= 0.002) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }

  vec3 color = tex.rgb;
  float spillBandEnd = u_similarity + u_smoothness * 2.4 + 0.14;
  float spillMask = 1.0 - smoothstep(u_similarity, spillBandEnd, dist);
  float blend = clamp(spillMask * u_spill, 0.0, 1.0);

  if (blend > 0.0) {
    float luma = ycbcr.x;
    if (u_keyColor.g >= u_keyColor.b && u_keyColor.g >= u_keyColor.r) {
      float avgRb = 0.5 * (color.r + color.b);
      float excessGreen = max(0.0, color.g - avgRb);
      color.g -= excessGreen * blend;
      float neutralMix = blend * 0.45 * (1.0 - alpha * 0.5);
      color = mix(color, vec3(luma), neutralMix);
    } else if (u_keyColor.b > u_keyColor.g && u_keyColor.b >= u_keyColor.r) {
      float avgRg = 0.5 * (color.r + color.g);
      float excessBlue = max(0.0, color.b - avgRg);
      color.b -= excessBlue * blend;
      float neutralMix = blend * 0.45 * (1.0 - alpha * 0.5);
      color = mix(color, vec3(luma), neutralMix);
    } else {
      color = mix(color, vec3(luma), blend);
    }
  }

  // Output premultiplied alpha for crisp OBS Browser Source transparency
  gl_FragColor = vec4(clamp(color, 0.0, 1.0) * finalAlpha, finalAlpha);
}
`;
