/**
 * Shared SVG detection, validation, and sanitization helpers for StageX.
 * Works identically in browser (Vite/React) and Node.js (Express server) with zero external dependencies.
 *
 * Security & Broadcast Compatibility Guarantees:
 * - Rejects HTML documents and malformed XML masquerading as SVG.
 * - Strips DOCTYPE/ENTITY declarations, processing instructions, active script/embed/foreignObject
 *   elements, inline `on*` event handlers, and unsafe URI schemes (`javascript:`, `vbscript:`,
 *   `data:text/html`, external `http(s)://` fetches inside SVG).
 * - Preserves safe vector artwork, internal `#id` gradient/mask/clipPath references, and safe inline styles.
 * - Ensures `xmlns="http://www.w3.org/2000/svg"` (and `xmlns:xlink` when needed) and infers `viewBox`
 *   from numeric `width`/`height` when absent so SVGs scale crisply inside `<img>` tags in Chrome & OBS.
 */

export const MAX_SVG_BYTES = 5 * 1024 * 1024; // 5 MB max vector payload

export function isSvgFilename(fileName?: string | null): boolean {
  return /\.svg$/i.test((fileName ?? '').trim());
}

export function isSvgMimeType(mimeType?: string | null): boolean {
  const normalized = (mimeType ?? '').trim().toLowerCase().split(';')[0]?.trim() ?? '';
  return normalized === 'image/svg+xml';
}

export function isSvgDataUrl(url?: string | null): boolean {
  return /^data:image\/svg\+xml(?:[;,]|$)/i.test((url ?? '').trim());
}

export function isSvgUrlPath(url?: string | null): boolean {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return false;
  if (isSvgDataUrl(trimmed)) return true;
  return /\.svg(?:[?#].*)?$/i.test(trimmed);
}

/**
 * Strips leading UTF-8 BOM, XML declarations, comments, and `<!DOCTYPE svg ...>` prologs
 * to inspect the actual root tag of an XML/SVG text document.
 */
function stripLeadingSvgProlog(raw: string): {
  body: string;
  hasHtmlIndicator: boolean;
} {
  let cursor = raw.replace(/^\uFEFF/, '').trimStart();

  let progressed = true;
  let guard = 0;
  while (progressed && guard < 32) {
    progressed = false;
    guard += 1;
    cursor = cursor.trimStart();

    // XML declaration / processing instruction: <?xml ... ?>
    if (cursor.startsWith('<?')) {
      const endIdx = cursor.indexOf('?>');
      if (endIdx === -1) break;
      cursor = cursor.slice(endIdx + 2);
      progressed = true;
      continue;
    }

    // XML comment: <!-- ... -->
    if (cursor.startsWith('<!--')) {
      const endIdx = cursor.indexOf('-->');
      if (endIdx === -1) break;
      cursor = cursor.slice(endIdx + 3);
      progressed = true;
      continue;
    }

    // <!DOCTYPE svg ...> (including optional internal subset [...])
    if (/^<!doctype\s+svg\b/i.test(cursor)) {
      const bracketIdx = cursor.indexOf('[');
      const gtIdx = cursor.indexOf('>');
      if (gtIdx === -1) break;
      if (bracketIdx !== -1 && bracketIdx < gtIdx) {
        const subsetClose = cursor.indexOf(']>', bracketIdx);
        if (subsetClose === -1) break;
        cursor = cursor.slice(subsetClose + 2);
      } else {
        cursor = cursor.slice(gtIdx + 1);
      }
      progressed = true;
      continue;
    }
  }

  cursor = cursor.trimStart();
  const postLower = cursor.slice(0, 512).toLowerCase();
  const hasHtmlIndicator =
    /^<!doctype\s+html\b/i.test(cursor) ||
    postLower.startsWith('<html') ||
    postLower.startsWith('<head') ||
    postLower.startsWith('<body');

  return { body: cursor, hasHtmlIndicator };
}

/**
 * Returns true if the provided UTF-8 text (or leading slice of a file) begins with valid SVG markup
 * rather than HTML or binary garbage.
 */
export function looksLikeSvgText(text: string): boolean {
  if (!text || text.includes('\u0000')) return false;
  const { body, hasHtmlIndicator } = stripLeadingSvgProlog(text);
  if (hasHtmlIndicator) return false;
  return /^<svg(?=[\s/>])/i.test(body);
}

const DANGEROUS_PAIRED_TAGS = [
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'applet',
  'audio',
  'video',
  'base',
  'meta',
  'link',
  'handler',
  'listener',
  'form',
  'input',
  'button',
  'textarea',
  'select',
];

const SAFE_RASTER_DATA_URI_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|avif);base64,[a-z0-9+/=\s]+$/i;

function isSafeSvgAttributeUri(rawValue: string): boolean {
  const cleaned = rawValue
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]+/g, '')
    .trim();
  if (!cleaned) return true;
  // Internal SVG fragment reference (gradients, masks, clipPaths, symbols, filters)
  if (cleaned.startsWith('#')) {
    return /^#[A-Za-z0-9_.:-]+$/.test(cleaned);
  }
  // Safe embedded raster bitmap inside an SVG illustration
  if (SAFE_RASTER_DATA_URI_RE.test(cleaned)) {
    return true;
  }
  return false;
}

function sanitizeSvgCssText(css: string): string {
  let out = css;
  // Remove CSS @import rules and legacy IE/Mozilla script bindings
  out = out.replace(/@import\b[^;]*(?:;|$)/gi, '');
  out = out.replace(/expression\s*\([^)]*\)/gi, 'none');
  out = out.replace(/-moz-binding\s*:[^;"}]*/gi, '');
  out = out.replace(/behavior\s*:[^;"}]*/gi, '');
  out = out.replace(/javascript\s*:/gi, '');
  out = out.replace(/vbscript\s*:/gi, '');

  // Only permit internal `#id` references inside CSS `url(...)`
  out = out.replace(/url\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi, (_match, _quote, inner: string) => {
    const trimmed = String(inner || '').trim();
    if (/^#[A-Za-z0-9_.:-]+$/.test(trimmed)) {
      return `url(${trimmed})`;
    }
    return 'none';
  });

  return out;
}

function parseNumericSvgLength(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = /^([0-9]+(?:\.[0-9]+)?)(?:px)?$/i.exec(trimmed);
  if (!match) return null;
  const value = Number.parseFloat(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function ensureRootSvgAttributes(svgMarkup: string): string {
  const openTagMatch = /^<svg\b([^>]*?)(\/?)>/i.exec(svgMarkup);
  if (!openTagMatch) return svgMarkup;

  let attrs = openTagMatch[1] ?? '';
  const selfClosing = openTagMatch[2] ?? '';

  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs = ` xmlns="http://www.w3.org/2000/svg"${attrs}`;
  }

  if (/\bxlink:/i.test(svgMarkup) && !/\bxmlns:xlink\s*=/i.test(attrs)) {
    attrs = `${attrs} xmlns:xlink="http://www.w3.org/1999/xlink"`;
  }

  // If width & height are numeric pixels but viewBox is omitted, add viewBox so <img> scales
  // cleanly inside square/rectangular containers without cropping.
  if (!/\bviewBox\s*=/i.test(attrs)) {
    const widthMatch = /\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const heightMatch = /\bheight\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const w = parseNumericSvgLength(widthMatch?.[1] ?? widthMatch?.[2]);
    const h = parseNumericSvgLength(heightMatch?.[1] ?? heightMatch?.[2]);
    if (w !== null && h !== null) {
      attrs = `${attrs} viewBox="0 0 ${w} ${h}"`;
    }
  }

  return `<svg${attrs}${selfClosing}>${svgMarkup.slice(openTagMatch[0].length)}`;
}

export type SvgSanitizeResult =
  | { valid: true; svg: string }
  | { valid: false; reason: string };

/**
 * Validates and sanitizes raw SVG markup so it is safe to store and render via `<img>` Data URLs
 * or static `/uploads/*.svg` routes across Chrome and OBS Browser Source.
 */
export function sanitizeSvgMarkup(rawSvg: string): SvgSanitizeResult {
  if (typeof rawSvg !== 'string' || rawSvg.trim().length === 0) {
    return { valid: false, reason: 'SVG file is empty.' };
  }
  if (rawSvg.includes('\u0000')) {
    return { valid: false, reason: 'SVG file contains invalid binary data.' };
  }
  if (new TextEncoder().encode(rawSvg).byteLength > MAX_SVG_BYTES) {
    return { valid: false, reason: 'SVG file exceeds the 5 MB limit.' };
  }

  const { body, hasHtmlIndicator } = stripLeadingSvgProlog(rawSvg);
  if (hasHtmlIndicator || !/^<svg(?=[\s/>])/i.test(body)) {
    return { valid: false, reason: 'File is not a valid SVG vector image.' };
  }

  // Trim anything trailing after the final </svg> (or keep self-closing <svg .../>)
  let cleaned = body.trim();
  const closingIdx = cleaned.toLowerCase().lastIndexOf('</svg>');
  if (closingIdx !== -1) {
    cleaned = cleaned.slice(0, closingIdx + 6);
  } else if (!/^<svg\b[^>]*\/>$/i.test(cleaned)) {
    return { valid: false, reason: 'SVG file is incomplete or missing a closing </svg> tag.' };
  }

  // Strip any embedded DOCTYPE, ENTITY, or processing instructions inside the document
  cleaned = cleaned.replace(/<!DOCTYPE[\s\S]*?(?:\]\s*>|>)/gi, '');
  cleaned = cleaned.replace(/<!ENTITY[\s\S]*?>/gi, '');
  cleaned = cleaned.replace(/<\?[\s\S]*?\?>/g, '');

  // Strip comments (removes hidden conditional payloads or oversized editor metadata comments)
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');

  // Strip dangerous paired and self-closing elements
  for (const tag of DANGEROUS_PAIRED_TAGS) {
    const pairedRe = new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
    const selfClosingRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(pairedRe, '');
    cleaned = cleaned.replace(selfClosingRe, '');
  }

  // Strip SMIL animation elements that try to animate href/xlink:href/src/on*
  cleaned = cleaned.replace(
    /<(?:animate|set|animateMotion|animateTransform)\b[^>]*\battributeName\s*=\s*(?:"(?:xlink:)?(?:href|src|on[^"]*)"|'(?:xlink:)?(?:href|src|on[^']*)'|(?:xlink:)?(?:href|src|on[^\s>]*))[^>]*?(?:\/>|>[\s\S]*?<\/(?:animate|set|animateMotion|animateTransform)\s*>)/gi,
    '',
  );

  // Sanitize inline <style> blocks
  cleaned = cleaned.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi,
    (_m, open: string, cssBody: string, close: string) =>
      `${open}${sanitizeSvgCssText(cssBody)}${close}`,
  );

  // Strip all inline event handler attributes (onload, onerror, onclick, onbegin, etc.)
  cleaned = cleaned.replace(
    /\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi,
    '',
  );

  // Sanitize style="..." attributes
  cleaned = cleaned.replace(
    /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (_m, doubleVal?: string, singleVal?: string) => {
      const sanitizedStyle = sanitizeSvgCssText(doubleVal ?? singleVal ?? '').trim();
      return sanitizedStyle ? ` style="${sanitizedStyle.replace(/"/g, '&quot;')}"` : '';
    },
  );

  // Sanitize href / xlink:href / src / action / formaction attributes
  cleaned = cleaned.replace(
    /\s+((?:xlink:)?href|src|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi,
    (_m, attrName: string, dq?: string, sq?: string, bare?: string) => {
      const value = dq ?? sq ?? bare ?? '';
      if (isSafeSvgAttributeUri(value)) {
        return ` ${attrName}="${value.replace(/"/g, '&quot;')}"`;
      }
      return '';
    },
  );

  // Strip any remaining javascript:/vbscript:/data:text/html scheme inside attribute values
  cleaned = cleaned.replace(
    /\s+[a-z0-9:_-]+\s*=\s*(?:"[^"]*(?:javascript|vbscript)\s*:[^"]*"|'[^']*(?:javascript|vbscript)\s*:[^']*')/gi,
    '',
  );

  cleaned = ensureRootSvgAttributes(cleaned.trim());

  // Final defense-in-depth verification
  if (!/^<svg(?=[\s/>])/i.test(cleaned)) {
    return { valid: false, reason: 'Sanitized SVG did not retain a valid <svg> root element.' };
  }
  if (/<script\b/i.test(cleaned) || /<foreignobject\b/i.test(cleaned)) {
    return { valid: false, reason: 'SVG contains disallowed executable markup.' };
  }

  return { valid: true, svg: cleaned };
}

export function sanitizeSvgBytes(
  bytes: Uint8Array,
): { valid: true; bytes: Uint8Array; svg: string } | { valid: false; reason: string } {
  if (!bytes || bytes.byteLength === 0) {
    return { valid: false, reason: 'SVG file is empty.' };
  }
  if (bytes.byteLength > MAX_SVG_BYTES) {
    return { valid: false, reason: 'SVG file exceeds the 5 MB limit.' };
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const result = sanitizeSvgMarkup(text);
  if (!result.valid) return result;
  return {
    valid: true,
    svg: result.svg,
    bytes: new TextEncoder().encode(result.svg),
  };
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function svgMarkupToDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  return `data:image/svg+xml;base64,${uint8ArrayToBase64(bytes)}`;
}

/**
 * Detects whether a File or Blob is an SVG — even when the OS or browser leaves `file.type`
 * empty (`""`) or assigns `text/xml` / `application/xml` / `application/octet-stream`.
 */
export async function isBlobLikelySvg(fileOrBlob: File | Blob): Promise<boolean> {
  if (isSvgMimeType(fileOrBlob.type)) {
    return true;
  }
  if (typeof File !== 'undefined' && fileOrBlob instanceof File && isSvgFilename(fileOrBlob.name)) {
    return true;
  }
  const type = (fileOrBlob.type || '').trim().toLowerCase();
  const isAmbiguousTextOrUnknown =
    !type ||
    type === 'text/xml' ||
    type === 'application/xml' ||
    type === 'text/plain' ||
    type === 'application/octet-stream';
  if (!isAmbiguousTextOrUnknown) {
    return false;
  }
  try {
    const headSlice = fileOrBlob.slice(0, Math.min(fileOrBlob.size, 4096));
    const headBytes = new Uint8Array(await headSlice.arrayBuffer());
    const headText = new TextDecoder('utf-8', { fatal: false }).decode(headBytes);
    return looksLikeSvgText(headText);
  } catch {
    return false;
  }
}

/**
 * Reads, validates, and sanitizes an SVG File/Blob, returning a clean `image/svg+xml` Blob/File
 * and a persistent UTF-8 Base64 Data URL (`data:image/svg+xml;base64,...`).
 */
export async function sanitizeSvgBlob(fileOrBlob: File | Blob): Promise<{
  blob: Blob;
  dataUrl: string;
  svg: string;
}> {
  if (fileOrBlob.size > MAX_SVG_BYTES) {
    throw new Error('SVG file exceeds the 5 MB limit.');
  }
  const bytes = new Uint8Array(await fileOrBlob.arrayBuffer());
  const sanitized = sanitizeSvgBytes(bytes);
  if (!sanitized.valid) {
    throw new Error(sanitized.reason);
  }

  const cleanBytes = new Uint8Array(sanitized.bytes);
  const blob =
    typeof File !== 'undefined' && fileOrBlob instanceof File
      ? new File([cleanBytes], isSvgFilename(fileOrBlob.name) ? fileOrBlob.name : `${fileOrBlob.name || 'vector'}.svg`, {
          type: 'image/svg+xml',
        })
      : new Blob([cleanBytes], { type: 'image/svg+xml' });

  return {
    blob,
    svg: sanitized.svg,
    dataUrl: svgMarkupToDataUrl(sanitized.svg),
  };
}
