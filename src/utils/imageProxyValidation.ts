import { looksLikeSvgText } from './svgSanitizer';

export const BLOCKED_EXTERNAL_IMAGE_WARNING =
  'External host blocked direct download—please upload or paste the image file directly';

export function isExternalHttpImageUrl(rawUrl: string | undefined | null): boolean {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:') || trimmed.startsWith('/') || trimmed.startsWith('blob:')) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isPrivateIpv4(host: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const octets = match.slice(1).map((n) => Number.parseInt(n, 10));
  if (octets.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function isBlockedPrivateHostOrIp(rawUrl: string | undefined | null): boolean {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return true;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return true;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return true;
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) return true;
  if (
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '::' ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return true;
  }
  if (isPrivateIpv4(hostname)) return true;
  // IPv6 link-local (fe80::/10), unique local (fc00::/7), or IPv4-mapped loopback/private
  if (
    hostname.startsWith('fe80:') ||
    hostname.startsWith('fc') ||
    hostname.startsWith('fd') ||
    hostname.startsWith('::ffff:127.') ||
    hostname.startsWith('::ffff:10.') ||
    hostname.startsWith('::ffff:192.168.') ||
    hostname.startsWith('::ffff:169.254.')
  ) {
    return true;
  }
  return false;
}

export function validateSafeExternalImageUrl(
  rawUrl: string | undefined | null,
): { valid: true; url: string } | { valid: false; reason: string } {
  const trimmed = (rawUrl ?? '').trim();
  if (!isExternalHttpImageUrl(trimmed)) {
    return { valid: false, reason: 'Only public http(s) image URLs are allowed' };
  }
  if (isBlockedPrivateHostOrIp(trimmed)) {
    return { valid: false, reason: 'Private or local network URLs are not permitted' };
  }
  return { valid: true, url: trimmed };
}

export type ImageSniffResult =
  | { valid: true; ext: string; mimeType: string }
  | { valid: false; reason: string };

const MAX_PROXY_IMAGE_BYTES = 25 * 1024 * 1024;

function matchesBytes(bytes: Uint8Array, offset: number, sig: number[]): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  const slice = bytes.subarray(start, Math.min(bytes.length, end));
  let out = '';
  for (let i = 0; i < slice.length; i += 1) {
    out += String.fromCharCode(slice[i]);
  }
  return out;
}

export function validateAndSniffImageBuffer(
  bytes: Uint8Array,
  contentTypeHeader?: string | null,
): ImageSniffResult {
  if (!bytes || bytes.length === 0) {
    return { valid: false, reason: 'Empty response body' };
  }
  if (bytes.length > MAX_PROXY_IMAGE_BYTES) {
    return { valid: false, reason: 'Image exceeds 25MB limit' };
  }

  const contentType = (contentTypeHeader ?? '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
    return { valid: false, reason: 'HTML anti-hotlink or error page returned instead of image' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (matchesBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { valid: true, ext: '.png', mimeType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (matchesBytes(bytes, 0, [0xff, 0xd8, 0xff])) {
    return { valid: true, ext: '.jpg', mimeType: 'image/jpeg' };
  }

  // GIF87a / GIF89a
  const head6 = readAscii(bytes, 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') {
    return { valid: true, ext: '.gif', mimeType: 'image/gif' };
  }

  // WEBP: RIFF....WEBP
  if (readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 12) === 'WEBP') {
    return { valid: true, ext: '.webp', mimeType: 'image/webp' };
  }

  // BMP: BM
  if (matchesBytes(bytes, 0, [0x42, 0x4d])) {
    return { valid: true, ext: '.bmp', mimeType: 'image/bmp' };
  }

  // ICO: 00 00 01 00
  if (matchesBytes(bytes, 0, [0x00, 0x00, 0x01, 0x00])) {
    return { valid: true, ext: '.ico', mimeType: 'image/x-icon' };
  }

  // AVIF: ....ftypavif or ....ftypavis
  const ftyp = readAscii(bytes, 4, 12);
  if (ftyp === 'ftypavif' || ftyp === 'ftypavis') {
    return { valid: true, ext: '.avif', mimeType: 'image/avif' };
  }

  // Text/SVG inspection (supports <?xml>, comments, and <!DOCTYPE svg>; rejects HTML)
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.subarray(0, Math.min(bytes.length, 4096)),
  );
  const headLower = headText.replace(/^\uFEFF/, '').trim().toLowerCase();

  if (
    headLower.startsWith('<!doctype html') ||
    headLower.startsWith('<html') ||
    headLower.includes('<head>') ||
    headLower.includes('<body')
  ) {
    return { valid: false, reason: 'HTML document returned instead of image' };
  }

  if (looksLikeSvgText(headText)) {
    return { valid: true, ext: '.svg', mimeType: 'image/svg+xml' };
  }

  return { valid: false, reason: 'Unsupported or invalid image payload' };
}
