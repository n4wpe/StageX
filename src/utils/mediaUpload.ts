/**
 * Shared persistent media & image encoding/upload helpers.
 * - Images (Player Avatars/Cutouts, Team Logos, Tournament Logos, Sponsor Logos, Custom Backgrounds):
 *   Encoded directly as persistent Base64 Data URLs (`data:image/...;base64,...`) preserving full
 *   PNG/WebP/SVG alpha transparency so they persist natively in SQLite, JSON backups, and OBS.
 * - Heavy Video & Audio assets (Stinger .webm/.mp4/.gif, Music .mp3/.wav/.ogg, B-Roll videos):
 *   Uploaded through POST /api/upload into the permanent root `uploads/` directory and referenced
 *   via stable `/uploads/<filename>` URLs across Chrome and OBS Browser Source.
 * - Ephemeral `blob:` URLs are never persisted in state or exports.
 */

import type { StageXDatabaseSnapshot } from '../types/stagex';
import {
  BLOCKED_EXTERNAL_IMAGE_WARNING,
  isExternalHttpImageUrl,
} from './imageProxyValidation';
import {
  isBlobLikelySvg,
  isSvgFilename,
  sanitizeSvgBlob,
  sanitizeSvgMarkup,
  svgMarkupToDataUrl,
} from './svgSanitizer';

function resolveOrigin(baseUrl?: string): string {
  return baseUrl && baseUrl.trim().length > 0
    ? baseUrl.trim().replace(/\/+$/, '')
    : typeof window !== 'undefined'
    ? window.location.origin
    : 'http://127.0.0.1:3000';
}

function resolveUploadEndpoint(baseUrl?: string, linkedName?: string): string {
  const base = `${resolveOrigin(baseUrl)}/api/upload`;
  const stem = sanitizeLinkedMediaStem(linkedName);
  return stem ? `${base}?linkedName=${encodeURIComponent(stem)}` : base;
}

function resolveProxyImageEndpoint(baseUrl?: string): string {
  return `${resolveOrigin(baseUrl)}/api/proxy-image`;
}

/**
 * Sanitizes a Team Tag (`NAVI`) or Player Alias (`s1mple`) into a clean, safe filename stem
 * preserving readable alphanumeric casing while rejecting path traversal.
 */
export function sanitizeLinkedMediaStem(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const normalized = raw
    .trim()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!normalized || normalized === '.' || normalized === '..') return '';
  return normalized;
}

function parseSvgCanvasDimensions(sanitizedSvg: string, targetSize: number): { width: number; height: number } {
  const vbMatch = /viewBox\s*=\s*["']\s*[-+]?\d*\.?\d+[\s,]+[-+]?\d*\.?\d+[\s,]+(\d*\.?\d+)[\s,]+(\d*\.?\d+)\s*["']/i.exec(
    sanitizedSvg,
  );
  const wAttr = /\bwidth\s*=\s*["']\s*(\d*\.?\d+)/i.exec(sanitizedSvg);
  const hAttr = /\bheight\s*=\s*["']\s*(\d*\.?\d+)/i.exec(sanitizedSvg);
  const rawW = vbMatch ? Number.parseFloat(vbMatch[1]) : wAttr ? Number.parseFloat(wAttr[1]) : 0;
  const rawH = vbMatch ? Number.parseFloat(vbMatch[2]) : hAttr ? Number.parseFloat(hAttr[1]) : 0;
  if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW <= 0 || rawH <= 0) {
    return { width: targetSize, height: targetSize };
  }
  const scale = targetSize / Math.max(rawW, rawH);
  return {
    width: Math.max(1, Math.round(rawW * scale)),
    height: Math.max(1, Math.round(rawH * scale)),
  };
}

/**
 * Converts a sanitized SVG string into a transparent high-resolution PNG Blob using Canvas.
 * Falls back cleanly to `null` in non-DOM test environments.
 */
export async function svgMarkupToPngBlob(
  svgMarkup: string,
  targetSize = 512,
): Promise<{ pngBlob: Blob | null; sanitizedSvg: string }> {
  const sanitized = sanitizeSvgMarkup(svgMarkup);
  if (!sanitized.valid) {
    throw new Error(sanitized.reason || 'Invalid SVG markup.');
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { pngBlob: null, sanitizedSvg: sanitized.svg };
  }

  const { width, height } = parseSvgCanvasDimensions(sanitized.svg, targetSize);
  // Ensure root <svg> carries explicit pixel dimensions so Chrome/Chromium rasterizes cleanly
  const dimensionedSvg = sanitized.svg.replace(
    /<svg\b([^>]*)>/i,
    (_full, attrs: string) => {
      const cleanedAttrs = attrs
        .replace(/\swidth\s*=\s*["'][^"']*["']/gi, '')
        .replace(/\sheight\s*=\s*["'][^"']*["']/gi, '');
      return `<svg${cleanedAttrs} width="${width}" height="${height}">`;
    },
  );

  const svgBlob = new Blob([dimensionedSvg], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('SVG rasterization load failed.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { pngBlob: null, sanitizedSvg: sanitized.svg };
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((out) => resolve(out), 'image/png', 1);
    });
    return { pngBlob, sanitizedSvg: sanitized.svg };
  } catch {
    return { pngBlob: null, sanitizedSvg: sanitized.svg };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function svgBlobToPngBlob(fileOrBlob: File | Blob, targetSize = 512): Promise<Blob> {
  try {
    const rawText = await fileOrBlob.text();
    const { pngBlob, sanitizedSvg } = await svgMarkupToPngBlob(rawText, targetSize);
    if (pngBlob) return pngBlob;
    return new Blob([sanitizedSvg], { type: 'image/svg+xml' });
  } catch {
    const { blob } = await sanitizeSvgBlob(fileOrBlob);
    return blob;
  }
}

function inferImageExtensionFromMime(mimeType?: string): string {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('png')) return '.png';
  if (mime.includes('svg')) return '.svg';
  if (mime.includes('webp')) return '.webp';
  if (mime.includes('gif')) return '.gif';
  if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg';
  if (mime.includes('avif')) return '.avif';
  if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3';
  if (mime.includes('wav')) return '.wav';
  if (mime.includes('ogg')) return '.ogg';
  if (mime.includes('mp4')) return '.mp4';
  if (mime.includes('webm')) return '.webm';
  return '.png';
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
          resolve(reader.result);
        } else {
          reject(new Error('Could not encode image as Base64 Data URL.'));
        }
      };
      reader.onerror = () => reject(new Error('Failed reading image file.'));
      reader.readAsDataURL(blob);
    });
  }

  const arrayBuffer = await blob.arrayBuffer();
  const mimeType = blob.type && blob.type.includes('/') ? blob.type : 'image/png';
  const base64 = Buffer.from(arrayBuffer).toString('base64');
  return `data:${mimeType};base64,${base64}`;
}

export async function optimizeImageBlob(fileOrBlob: File | Blob, maxDim = 1024): Promise<Blob> {
  // Always detect and sanitize vector SVGs first (handles empty or text/xml MIME types)
  if (await isBlobLikelySvg(fileOrBlob)) {
    const { blob } = await sanitizeSvgBlob(fileOrBlob);
    return blob;
  }

  return new Promise((resolve) => {
    const type = (fileOrBlob.type || '').toLowerCase();
    // Preserve animated GIFs, audio, and video untouched
    if (
      type === 'image/gif' ||
      type.includes('audio') ||
      type.includes('video')
    ) {
      resolve(fileOrBlob);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(fileOrBlob);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      // Preserve exact original PNG/WebP/JPEG bytes (including full alpha) when already within maxDim
      if (
        width <= maxDim &&
        height <= maxDim &&
        (type === 'image/png' || type === 'image/webp' || type === 'image/jpeg')
      ) {
        resolve(fileOrBlob);
        return;
      }
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(fileOrBlob);
        return;
      }
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      // Export PNG for non-JPEG images to preserve full alpha transparency
      const outputMime = type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            resolve(fileOrBlob);
          }
        },
        outputMime,
        0.92,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(fileOrBlob);
    };
    img.src = url;
  });
}

/**
 * Encodes any uploaded/pasted image file or blob directly into a persistent
 * Base64 Data URL (`data:image/...;base64,...`), preserving PNG/WebP/SVG alpha transparency.
 */
export async function encodeImageBlobToDataUrl(
  fileOrBlob: File | Blob,
  maxDim = 1024,
): Promise<string> {
  if (await isBlobLikelySvg(fileOrBlob)) {
    const { dataUrl } = await sanitizeSvgBlob(fileOrBlob);
    return dataUrl;
  }

  const optimized = await optimizeImageBlob(fileOrBlob, maxDim);
  const dataUrl = await blobToDataUrl(optimized);
  if (!dataUrl.startsWith('data:image/')) {
    throw new Error('Encoded payload is not a valid image Data URL.');
  }
  return dataUrl;
}

export interface UploadAssetOptions {
  fileNameHint?: string;
  baseUrl?: string;
  maxDim?: number;
  linkedName?: string;
  convertSvgToPng?: boolean;
}

export async function uploadAssetToServer(
  fileOrBlob: File | Blob,
  fileNameHintOrOptions?: string | UploadAssetOptions,
  baseUrlArg?: string,
  maxDimArg = 1024,
): Promise<string> {
  const opts: UploadAssetOptions =
    typeof fileNameHintOrOptions === 'object' && fileNameHintOrOptions !== null
      ? fileNameHintOrOptions
      : {
          fileNameHint: fileNameHintOrOptions,
          baseUrl: baseUrlArg,
          maxDim: maxDimArg,
        };
  const fileNameHint = opts.fileNameHint;
  const baseUrl = opts.baseUrl;
  const maxDim = opts.maxDim ?? 1024;
  const linkedStem = sanitizeLinkedMediaStem(opts.linkedName);
  const convertSvgToPng = opts.convertSvgToPng ?? true;

  const isSvg = await isBlobLikelySvg(fileOrBlob);
  let processedBlob: Blob;
  let finalMimeIsPng = false;
  if (isSvg) {
    if (convertSvgToPng) {
      const targetSvgPx = Math.min(1024, Math.max(512, maxDim));
      processedBlob = await svgBlobToPngBlob(fileOrBlob, targetSvgPx);
      finalMimeIsPng = processedBlob.type === 'image/png';
    } else {
      const { blob } = await sanitizeSvgBlob(fileOrBlob);
      processedBlob = blob;
    }
  } else {
    const isRasterImage = fileOrBlob.type.startsWith('image/');
    processedBlob = isRasterImage ? await optimizeImageBlob(fileOrBlob, maxDim) : fileOrBlob;
  }

  const isStillSvg = isSvg && !finalMimeIsPng;
  const rawName = linkedStem
    ? `${linkedStem}${isStillSvg ? '.svg' : inferImageExtensionFromMime(processedBlob.type)}`
    : processedBlob instanceof File && processedBlob.name
    ? processedBlob.name
    : fileNameHint || `asset${inferImageExtensionFromMime(processedBlob.type)}`;

  const hasExt = /\.[a-z0-9]{2,5}$/i.test(rawName);
  const finalName = isStillSvg
    ? isSvgFilename(rawName)
      ? rawName
      : `${rawName.replace(/\.[^/.]+$/, '')}.svg`
    : finalMimeIsPng
    ? `${rawName.replace(/\.[^/.]+$/, '')}.png`
    : hasExt
    ? rawName
    : `${rawName}${inferImageExtensionFromMime(processedBlob.type)}`;

  const uploadFile =
    processedBlob instanceof File &&
    processedBlob.name === finalName &&
    (!isStillSvg || processedBlob.type === 'image/svg+xml')
      ? processedBlob
      : new File([processedBlob], finalName, {
          type: isStillSvg
            ? 'image/svg+xml'
            : finalMimeIsPng
            ? 'image/png'
            : processedBlob.type || 'application/octet-stream',
        });

  const formData = new FormData();
  formData.append('file', uploadFile);

  const res = await fetch(resolveUploadEndpoint(baseUrl, linkedStem), {
    method: 'POST',
    body: formData,
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    url?: string;
    error?: string;
  };

  if (!res.ok || !data?.ok || !data.url) {
    throw new Error(data?.error || `Server upload failed (${res.status})`);
  }

  return data.url;
}

export async function dataUrlToServerUpload(
  dataUrl: string,
  fileName = 'cutout.png',
  baseUrl?: string,
  linkedName?: string,
): Promise<string> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return uploadAssetToServer(blob, {
    fileNameHint: fileName,
    baseUrl,
    linkedName,
  });
}

export interface PersistImageOptions {
  fileNameHint?: string;
  maxDim?: number;
  baseUrl?: string;
  linkedName?: string;
  convertSvgToPng?: boolean;
}

/**
 * Persists any uploaded/dropped/pasted image into the server `uploads/images/` folder
 * (`/uploads/images/<file>`), automatically converting SVGs to PNG and linking filenames
 * to Team Tags / Player Names when supplied. Falls back gracefully to a Data URL offline.
 */
export async function persistImageBlobOrFallback(
  fileOrBlob: File | Blob,
  fileNameHintOrOptions: string | PersistImageOptions = 'image.png',
  maxDimArg = 1024,
  baseUrlArg?: string,
): Promise<string> {
  const opts: PersistImageOptions =
    typeof fileNameHintOrOptions === 'object' && fileNameHintOrOptions !== null
      ? fileNameHintOrOptions
      : {
          fileNameHint: fileNameHintOrOptions,
          maxDim: maxDimArg,
          baseUrl: baseUrlArg,
        };
  try {
    return await uploadAssetToServer(fileOrBlob, {
      fileNameHint: opts.fileNameHint ?? 'image.png',
      baseUrl: opts.baseUrl,
      maxDim: opts.maxDim ?? 1024,
      linkedName: opts.linkedName,
      convertSvgToPng: opts.convertSvgToPng ?? true,
    });
  } catch {
    if (opts.convertSvgToPng !== false && (await isBlobLikelySvg(fileOrBlob))) {
      const converted = await svgBlobToPngBlob(fileOrBlob, Math.min(1024, Math.max(512, opts.maxDim ?? 512)));
      return encodeImageBlobToDataUrl(converted, opts.maxDim ?? 1024);
    }
    return encodeImageBlobToDataUrl(fileOrBlob, opts.maxDim ?? 1024);
  }
}

/**
 * Sanitizes SVG markup, converts it to PNG by default, and persists it into `uploads/images/<name>.png`,
 * falling back to a sanitized `data:image/...` URL if the server is offline.
 */
export async function persistSvgMarkupOrFallback(
  svgMarkup: string,
  fileNameHintOrOptions: string | PersistImageOptions = 'pasted-vector.png',
  baseUrlArg?: string,
): Promise<{ valid: true; url: string } | { valid: false; reason: string }> {
  const opts: PersistImageOptions =
    typeof fileNameHintOrOptions === 'object' && fileNameHintOrOptions !== null
      ? fileNameHintOrOptions
      : {
          fileNameHint: fileNameHintOrOptions,
          baseUrl: baseUrlArg,
        };
  const sanitized = sanitizeSvgMarkup(svgMarkup);
  if (!sanitized.valid) {
    return { valid: false, reason: sanitized.reason || 'Invalid SVG markup.' };
  }
  const convertToPng = opts.convertSvgToPng ?? true;
  if (convertToPng) {
    try {
      const { pngBlob } = await svgMarkupToPngBlob(sanitized.svg, Math.min(1024, Math.max(512, opts.maxDim ?? 512)));
      if (pngBlob) {
        const hintBase = (opts.fileNameHint ?? 'pasted-vector.png').replace(/\.[^/.]+$/, '');
        const uploadedUrl = await uploadAssetToServer(pngBlob, {
          fileNameHint: `${hintBase}.png`,
          baseUrl: opts.baseUrl,
          linkedName: opts.linkedName,
          convertSvgToPng: false,
        });
        return { valid: true, url: uploadedUrl };
      }
    } catch {
      // Fallback below
    }
  }
  const blob = new Blob([sanitized.svg], { type: 'image/svg+xml' });
  try {
    const uploadedUrl = await uploadAssetToServer(blob, {
      fileNameHint: opts.fileNameHint ?? 'pasted-vector.svg',
      baseUrl: opts.baseUrl,
      linkedName: opts.linkedName,
      convertSvgToPng: false,
    });
    return { valid: true, url: uploadedUrl };
  } catch {
    if (convertToPng) {
      try {
        const { pngBlob } = await svgMarkupToPngBlob(sanitized.svg, 512);
        if (pngBlob) {
          return { valid: true, url: await blobToDataUrl(pngBlob) };
        }
      } catch {
        // Fallback to vector SVG data URL
      }
    }
    return { valid: true, url: svgMarkupToDataUrl(sanitized.svg) };
  }
}

/**
 * Uploads a generated `data:image/...` payload (such as a remove.bg cutout PNG)
 * into `uploads/images/` and falls back to the data URL when offline.
 */
export async function persistDataUrlIfNeeded(
  dataUrlOrUrl: string,
  fileNameHint = 'cutout.png',
  baseUrl?: string,
  linkedName?: string,
): Promise<string> {
  if (!dataUrlOrUrl.startsWith('data:image/')) {
    return dataUrlOrUrl;
  }
  try {
    return await dataUrlToServerUpload(dataUrlOrUrl, fileNameHint, baseUrl, linkedName);
  } catch {
    return dataUrlOrUrl;
  }
}

export async function renameLinkedUploadOnServer(
  currentUrl: string,
  linkedName: string,
  baseUrl?: string,
): Promise<string> {
  const cleanUrl = (currentUrl ?? '').trim();
  const cleanStem = sanitizeLinkedMediaStem(linkedName);
  if (!cleanUrl.startsWith('/uploads/') || !cleanStem) {
    return cleanUrl;
  }
  try {
    const res = await fetch(`${resolveOrigin(baseUrl)}/api/media/rename-linked`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentUrl: cleanUrl, linkedName: cleanStem }),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; url?: string } | null;
    if (res.ok && data?.ok && data.url) {
      return data.url;
    }
  } catch {
    // Keep existing URL if offline
  }
  return cleanUrl;
}

export async function resolveLinkedUploadUrlFromServer(
  linkedName: string,
  baseUrl?: string,
): Promise<string | null> {
  const cleanStem = sanitizeLinkedMediaStem(linkedName);
  if (!cleanStem) return null;
  try {
    const res = await fetch(
      `${resolveOrigin(baseUrl)}/api/media/resolve-linked?name=${encodeURIComponent(cleanStem)}`,
    );
    const data = (await res.json().catch(() => null)) as { ok?: boolean; url?: string | null } | null;
    if (res.ok && data?.ok && data.url) {
      return data.url;
    }
  } catch {
    // Ignore offline error
  }
  return null;
}

export interface UploadedFontResult {
  url: string;
  filename: string;
  originalName: string;
}

export async function uploadFontToServer(
  file: File,
  baseUrl?: string,
): Promise<UploadedFontResult> {
  const cleanName = (file.name || '').trim();
  if (!/\.(ttf|otf|woff|woff2)$/i.test(cleanName)) {
    throw new Error('Unsupported font format. Please upload a .ttf, .otf, .woff, or .woff2 file.');
  }
  if (file.size > 30 * 1024 * 1024) {
    throw new Error('Font file is larger than 30 MB.');
  }

  const formData = new FormData();
  formData.append('file', file);

  const res = await fetch(resolveUploadEndpoint(baseUrl), {
    method: 'POST',
    body: formData,
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    url?: string;
    filename?: string;
    originalName?: string;
    error?: string;
  };

  if (!res.ok || !data?.ok || !data.url) {
    throw new Error(data?.error || `Font upload failed (${res.status})`);
  }

  return {
    url: data.url,
    filename: data.filename || cleanName,
    originalName: data.originalName || cleanName,
  };
}

export type ExternalImageProxyResult =
  | { ok: true; url: string }
  | { ok: false; blocked: true; error: string };

export async function proxyExternalImageUrlToServer(
  rawUrl: string,
  baseUrl?: string,
  linkedName?: string,
): Promise<ExternalImageProxyResult> {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }
  if (/^blob:/i.test(trimmed)) {
    return {
      ok: false,
      blocked: true,
      error: 'Temporary blob: URLs cannot be saved. Upload or paste the image directly.',
    };
  }
  if (!isExternalHttpImageUrl(trimmed)) {
    return { ok: true, url: trimmed };
  }

  const cleanLinked = sanitizeLinkedMediaStem(linkedName);
  try {
    const res = await fetch(resolveProxyImageEndpoint(baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: trimmed,
        ...(cleanLinked ? { linkedName: cleanLinked } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      url?: string;
      error?: string;
    };
    if (res.ok && data?.ok && data.url) {
      return { ok: true, url: data.url };
    }
    return {
      ok: false,
      blocked: true,
      error: data?.error || BLOCKED_EXTERNAL_IMAGE_WARNING,
    };
  } catch {
    return {
      ok: false,
      blocked: true,
      error: BLOCKED_EXTERNAL_IMAGE_WARNING,
    };
  }
}

const IMAGE_UPLOAD_EXT_RE = /\.(png|jpe?g|webp|svg|gif|bmp|ico|avif)(?:[?#].*)?$/i;

/**
 * Converts any legacy `/uploads/<image>` URLs in a StageX snapshot into persistent
 * Base64 Data URLs (`data:image/...;base64,...`) prior to JSON export so downloaded
 * `.json` backups contain 100% of uploaded avatars, logos, and branding visuals.
 * Heavy video/audio `/uploads/` URLs (stingers, music, B-roll) remain `/uploads/<filename>`.
 */
export async function inlineLegacyUploadedImagesInSnapshot(
  snapshot: StageXDatabaseSnapshot,
  baseUrl?: string,
): Promise<{ snapshot: StageXDatabaseSnapshot; inlinedCount: number }> {
  const origin = resolveOrigin(baseUrl);
  const cache = new Map<string, string>();
  let inlinedCount = 0;

  const resolveImageUrl = async (rawUrl: string | undefined | null): Promise<string> => {
    const trimmed = (rawUrl ?? '').trim();
    if (!trimmed) return '';
    if (/^blob:/i.test(trimmed)) return '';
    if (trimmed.startsWith('data:image/')) return trimmed;
    if (!trimmed.startsWith('/uploads/') || !IMAGE_UPLOAD_EXT_RE.test(trimmed)) {
      return trimmed;
    }
    if (cache.has(trimmed)) {
      return cache.get(trimmed)!;
    }
    try {
      const res = await fetch(`${origin}${trimmed}`);
      if (!res.ok) {
        cache.set(trimmed, trimmed);
        return trimmed;
      }
      const blob = await res.blob();
      if (await isBlobLikelySvg(blob)) {
        const { dataUrl } = await sanitizeSvgBlob(blob);
        cache.set(trimmed, dataUrl);
        inlinedCount += 1;
        return dataUrl;
      }
      if (!blob.type.startsWith('image/')) {
        cache.set(trimmed, trimmed);
        return trimmed;
      }
      const dataUrl = await blobToDataUrl(blob);
      cache.set(trimmed, dataUrl);
      inlinedCount += 1;
      return dataUrl;
    } catch {
      cache.set(trimmed, trimmed);
      return trimmed;
    }
  };

  const teams = await Promise.all(
    snapshot.teams.map(async (team) => ({
      ...team,
      logoUrl: await resolveImageUrl(team.logoUrl),
    })),
  );

  const players = await Promise.all(
    snapshot.players.map(async (player) => {
      const resolvedAvatar = await resolveImageUrl(player.avatarUrl);
      return resolvedAvatar
        ? { ...player, avatarUrl: resolvedAvatar }
        : { ...player, avatarUrl: undefined };
    }),
  );

  const sponsorLogos = await Promise.all(
    (snapshot.branding.sponsorLogos ?? []).map(async (item) => ({
      ...item,
      logoUrl: await resolveImageUrl(item.logoUrl),
    })),
  );

  const branding = {
    ...snapshot.branding,
    keyArtUrl: await resolveImageUrl(snapshot.branding.keyArtUrl),
    masterHudBgUrl: await resolveImageUrl(snapshot.branding.masterHudBgUrl),
    verticalRailSceneBgUrl: await resolveImageUrl(snapshot.branding.verticalRailSceneBgUrl),
    trophyIconUrl: await resolveImageUrl(snapshot.branding.trophyIconUrl),
    organizerLogoUrl: await resolveImageUrl(snapshot.branding.organizerLogoUrl),
    sponsorLogoUrl: await resolveImageUrl(snapshot.branding.sponsorLogoUrl),
    sponsorLogos,
  };

  const fixturesScene = snapshot.fixturesScene
    ? {
        ...snapshot.fixturesScene,
        rows: await Promise.all(
          (snapshot.fixturesScene.rows ?? []).map(async (row) => ({
            ...row,
            teamALogoUrl: await resolveImageUrl(row.teamALogoUrl),
            teamBLogoUrl: await resolveImageUrl(row.teamBLogoUrl),
          })),
        ),
      }
    : undefined;

  const sceneSettings = snapshot.sceneSettings
    ? {
        ...snapshot.sceneSettings,
        ...(snapshot.sceneSettings.tournamentMvp
          ? {
              tournamentMvp: {
                ...snapshot.sceneSettings.tournamentMvp,
                portraitUrl: await resolveImageUrl(snapshot.sceneSettings.tournamentMvp.portraitUrl),
              },
            }
          : {}),
        ...(snapshot.sceneSettings.champions
          ? {
              champions: {
                ...snapshot.sceneSettings.champions,
                roster: await Promise.all(
                  (snapshot.sceneSettings.champions.roster ?? []).map(async (slot) => ({
                    ...slot,
                    avatarUrl: await resolveImageUrl(slot.avatarUrl),
                  })),
                ),
              },
            }
          : {}),
      }
    : snapshot.sceneSettings;

  return {
    snapshot: {
      ...snapshot,
      teams,
      players,
      branding,
      ...(sceneSettings ? { sceneSettings } : {}),
      ...(fixturesScene ? { fixturesScene } : {}),
    },
    inlinedCount,
  };
}

const MAX_CLIENT_BUNDLE_FILE_BYTES = 100 * 1024 * 1024;
const MAX_CLIENT_BUNDLE_TOTAL_BYTES = 250 * 1024 * 1024;

function collectClientUploadUrls(snapshot: StageXDatabaseSnapshot): string[] {
  const urls = new Set<string>();
  const add = (val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (trimmed.startsWith('/uploads/')) {
      urls.add(trimmed);
    }
  };

  add(snapshot.audioConfig?.stingerVideoUrl);
  for (const track of snapshot.audioConfig?.tracks ?? []) add(track?.url);
  add(snapshot.branding?.brollVideoUrl);
  for (const item of snapshot.branding?.brollPlaylist ?? []) add(item?.url);
  add(snapshot.branding?.keyArtUrl);
  add(snapshot.branding?.masterHudBgUrl);
  add(snapshot.branding?.verticalRailSceneBgUrl);
  add(snapshot.branding?.trophyIconUrl);
  add(snapshot.branding?.onFireVideoUrl);
  add(snapshot.branding?.organizerLogoUrl);
  add(snapshot.branding?.sponsorLogoUrl);
  for (const logo of snapshot.branding?.sponsorLogos ?? []) add(logo?.logoUrl);
  if (snapshot.branding?.hudFonts && typeof snapshot.branding.hudFonts === 'object') {
    for (const slot of Object.values(snapshot.branding.hudFonts)) {
      if (slot && typeof slot === 'object') {
        add((slot as { uploadedUrl?: unknown }).uploadedUrl);
        add((slot as { uploadedBoldUrl?: unknown }).uploadedBoldUrl);
      }
    }
  }
  for (const team of snapshot.teams ?? []) add(team?.logoUrl);
  for (const player of snapshot.players ?? []) add(player?.avatarUrl);
  for (const row of snapshot.fixturesScene?.rows ?? []) {
    add(row?.teamALogoUrl);
    add(row?.teamBLogoUrl);
  }
  add(snapshot.sceneSettings?.tournamentMvp?.portraitUrl);
  for (const slot of snapshot.sceneSettings?.champions?.roster ?? []) {
    add(slot?.avatarUrl);
  }
  return Array.from(urls);
}

/**
 * Inlines legacy `/uploads/<image>` URLs AND embeds every remaining `/uploads/*` file
 * (custom fonts, music tracks, stingers, B-Roll, ON FIRE videos) into `snapshot.bundledFiles`
 * so a single exported tournament `.json` carries all themes, settings, and uploaded assets.
 */
export async function bundleSnapshotUploadedFilesInBrowser(
  snapshot: StageXDatabaseSnapshot,
  baseUrl?: string,
): Promise<{ snapshot: StageXDatabaseSnapshot; bundledFileCount: number }> {
  const { snapshot: withInlinedImages } = await inlineLegacyUploadedImagesInSnapshot(
    snapshot,
    baseUrl,
  );
  const origin = resolveOrigin(baseUrl);
  const urls = collectClientUploadUrls(withInlinedImages);
  const bundledFiles: NonNullable<StageXDatabaseSnapshot['bundledFiles']> = {
    ...(withInlinedImages.bundledFiles ?? {}),
  };

  let totalBytes = 0;
  for (const existing of Object.values(bundledFiles)) {
    totalBytes += existing.sizeBytes || 0;
  }

  for (const url of urls) {
    if (bundledFiles[url]) continue;
    try {
      const res = await fetch(`${origin}${url}`);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.size <= 0 || blob.size > MAX_CLIENT_BUNDLE_FILE_BYTES) continue;
      if (totalBytes + blob.size > MAX_CLIENT_BUNDLE_TOTAL_BYTES) continue;
      const dataUrl = await blobToDataUrl(blob);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) continue;
      const dataBase64 = dataUrl.slice(commaIdx + 1);
      bundledFiles[url] = {
        mimeType: blob.type || 'application/octet-stream',
        dataBase64,
        sizeBytes: blob.size,
      };
      totalBytes += blob.size;
    } catch {
      // Skip unreachable file without failing export
    }
  }

  const bundledFileCount = Object.keys(bundledFiles).length;
  return {
    snapshot: {
      ...withInlinedImages,
      ...(bundledFileCount > 0 ? { bundledFiles } : {}),
    },
    bundledFileCount,
  };
}
