import fs from 'node:fs';
import path from 'node:path';
import {
  validateAndSniffImageBuffer,
  validateSafeExternalImageUrl,
} from '../src/utils/imageProxyValidation';
import {
  resolveConfinedUploadPath,
  upsertAvatarInMediaManifest,
  type PersistedAvatarManifestEntry,
} from './mediaPersistence';

const STEAM_ID64_RE = /^\d{17}$/;
const MAX_STEAM_AVATAR_BYTES = 5 * 1024 * 1024;
const STEAM_REQUEST_TIMEOUT_MS = 10000;

const ALLOWED_STEAM_AVATAR_HOSTS = new Set([
  'avatars.steamstatic.com',
  'avatars.akamai.steamstatic.com',
  'avatars.cloudflare.steamstatic.com',
  'avatars.fastly.steamstatic.com',
  'cdn.akamai.steamstatic.com',
  'cdn.cloudflare.steamstatic.com',
  'steamcdn-a.akamaihd.net',
  'media.steampowered.com',
  'shared.akamai.steamstatic.com',
  'shared.fastly.steamstatic.com',
]);

const ALLOWED_STEAM_AVATAR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export interface ParsedSteamProfileXml {
  avatarFullUrl: string | null;
  personaName: string | null;
  errorMessage: string | null;
}

export interface SteamAvatarFetchResult {
  steamId64: string;
  avatarUrl: string;
  remoteAvatarUrl: string;
  personaName: string | null;
  source: 'xml' | 'steam-api';
  contentType: string;
  size: number;
  fetchedAt: string;
  manifestEntry: PersistedAvatarManifestEntry;
}

export interface SteamAvatarFetcherOptions {
  uploadsDir: string;
  steamApiKey?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Validates that a candidate string is strictly a 17-digit SteamID64.
 */
export function normalizeSteamId64(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!STEAM_ID64_RE.test(trimmed)) return null;
  return trimmed;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function extractXmlTagText(xml: string, tagName: string): string | null {
  const tagRegex = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = tagRegex.exec(xml);
  if (!match) return null;
  let inner = match[1].trim();
  const cdataMatch = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(inner);
  if (cdataMatch) {
    inner = cdataMatch[1].trim();
  } else {
    inner = decodeXmlEntities(inner);
  }
  return inner || null;
}

/**
 * Parses Steam Community public profile XML (`https://steamcommunity.com/profiles/<id>/?xml=1`)
 * for `<avatarFull>`, `<steamID>` persona name, and optional `<error>` diagnostics.
 */
export function parseSteamProfileXml(xml: string): ParsedSteamProfileXml {
  if (typeof xml !== 'string' || !xml.trim()) {
    return { avatarFullUrl: null, personaName: null, errorMessage: 'Empty XML response from Steam.' };
  }
  const errorMessage = extractXmlTagText(xml, 'error');
  const avatarFullUrl = extractXmlTagText(xml, 'avatarFull');
  const personaName = extractXmlTagText(xml, 'steamID');
  return {
    avatarFullUrl,
    personaName,
    errorMessage,
  };
}

/**
 * Validates that a resolved Steam avatar URL is a safe public HTTPS/HTTP Steam CDN image URL.
 */
export function validateSafeSteamAvatarUrl(
  rawUrl: string,
): { valid: true; url: string } | { valid: false; reason: string } {
  const baseCheck = validateSafeExternalImageUrl(rawUrl);
  if (!baseCheck.valid) {
    return baseCheck;
  }

  let parsed: URL;
  try {
    parsed = new URL(baseCheck.url);
  } catch {
    return { valid: false, reason: 'Malformed Steam avatar URL.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isAllowedHost =
    ALLOWED_STEAM_AVATAR_HOSTS.has(host) ||
    host.endsWith('.steamstatic.com') ||
    host.endsWith('.akamaihd.net') ||
    host.endsWith('.steampowered.com');

  if (!isAllowedHost) {
    return {
      valid: false,
      reason: `Refused avatar URL from non-Steam host (${host}).`,
    };
  }

  return { valid: true, url: parsed.toString() };
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STEAM_REQUEST_TIMEOUT_MS);
  try {
    return await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function resolveProfileFromSteamXml(
  steamId64: string,
  fetchImpl: typeof fetch,
): Promise<{ avatarFullUrl: string; personaName: string | null } | { error: string }> {
  const profileUrl = `https://steamcommunity.com/profiles/${steamId64}/?xml=1`;
  let response: Response;
  try {
    response = await fetchWithTimeout(fetchImpl, profileUrl, {
      Accept: 'application/xml, text/xml, */*;q=0.8',
      'User-Agent': 'StageX-Broadcast-HUD/1.0 (+https://steamcommunity.com)',
    });
  } catch (err) {
    return {
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'Steam Community profile request timed out.'
          : err instanceof Error
          ? `Steam Community request failed: ${err.message}`
          : 'Steam Community request failed.',
    };
  }

  if (!response.ok) {
    return {
      error: `Steam Community returned HTTP ${response.status} for profile ${steamId64}.`,
    };
  }

  const xmlText = await response.text();
  const parsed = parseSteamProfileXml(xmlText);
  if (parsed.avatarFullUrl) {
    return {
      avatarFullUrl: parsed.avatarFullUrl,
      personaName: parsed.personaName,
    };
  }

  return {
    error:
      parsed.errorMessage ||
      `Steam profile ${steamId64} did not expose an <avatarFull> URL (profile may not exist or be rate-limited).`,
  };
}

async function resolveProfileFromSteamWebApi(
  steamId64: string,
  steamApiKey: string,
  fetchImpl: typeof fetch,
): Promise<{ avatarFullUrl: string; personaName: string | null } | { error: string }> {
  const apiUrl = `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/?key=${encodeURIComponent(
    steamApiKey,
  )}&steamids=${steamId64}`;

  let response: Response;
  try {
    response = await fetchWithTimeout(fetchImpl, apiUrl, {
      Accept: 'application/json',
      'User-Agent': 'StageX-Broadcast-HUD/1.0',
    });
  } catch (err) {
    return {
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'Steam Web API request timed out.'
          : 'Steam Web API request failed.',
    };
  }

  if (!response.ok) {
    return { error: `Steam Web API returned HTTP ${response.status}.` };
  }

  try {
    const json = (await response.json()) as {
      response?: {
        players?: Array<{
          steamid?: string;
          personaname?: string;
          avatarfull?: string;
        }>;
      };
    };
    const player = json?.response?.players?.[0];
    if (player && typeof player.avatarfull === 'string' && player.avatarfull.trim()) {
      return {
        avatarFullUrl: player.avatarfull.trim(),
        personaName:
          typeof player.personaname === 'string' && player.personaname.trim()
            ? player.personaname.trim()
            : null,
      };
    }
    return { error: `Steam Web API found no profile for SteamID64 ${steamId64}.` };
  } catch {
    return { error: 'Steam Web API returned unreadable JSON.' };
  }
}

/**
 * Fetches a Steam player's full-resolution avatar (`<avatarFull>` from Steam Community XML
 * with optional `STEAM_API_KEY` `GetPlayerSummaries` fallback), downloads the verified image
 * directly into `<uploadsDir>/avatars/<steamId64>.jpg`, and registers it in the persistent
 * `<uploadsDir>/media-manifest.json`.
 */
export async function fetchAndPersistSteamAvatar(
  rawSteamId64: string,
  options: SteamAvatarFetcherOptions,
): Promise<SteamAvatarFetchResult> {
  const steamId64 = normalizeSteamId64(rawSteamId64);
  if (!steamId64) {
    throw new Error('Invalid SteamID64. Expected a 17-digit numeric SteamID64 (e.g., 76561198012345678).');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const trimmedApiKey = typeof options.steamApiKey === 'string' ? options.steamApiKey.trim() : '';

  let source: 'xml' | 'steam-api' = 'xml';
  let resolvedProfile = await resolveProfileFromSteamXml(steamId64, fetchImpl);

  if ('error' in resolvedProfile && trimmedApiKey) {
    const fallbackProfile = await resolveProfileFromSteamWebApi(steamId64, trimmedApiKey, fetchImpl);
    if (!('error' in fallbackProfile)) {
      resolvedProfile = fallbackProfile;
      source = 'steam-api';
    } else {
      throw new Error(`${resolvedProfile.error} Fallback API failed: ${fallbackProfile.error}`);
    }
  }

  if ('error' in resolvedProfile) {
    throw new Error(resolvedProfile.error);
  }

  const safeUrlCheck = validateSafeSteamAvatarUrl(resolvedProfile.avatarFullUrl);
  if (!safeUrlCheck.valid) {
    throw new Error(safeUrlCheck.reason);
  }

  let imageResponse: Response;
  try {
    imageResponse = await fetchWithTimeout(fetchImpl, safeUrlCheck.url, {
      Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
      'User-Agent': 'StageX-Broadcast-HUD/1.0',
    });
  } catch (err) {
    throw new Error(
      err instanceof Error && err.name === 'AbortError'
        ? 'Timed out downloading Steam avatar image.'
        : 'Failed to download Steam avatar image.',
    );
  }

  if (imageResponse.url) {
    const redirectCheck = validateSafeSteamAvatarUrl(imageResponse.url);
    if (!redirectCheck.valid) {
      throw new Error('Steam avatar redirect target was rejected for safety.');
    }
  }

  if (!imageResponse.ok) {
    throw new Error(`Steam avatar CDN returned HTTP ${imageResponse.status}.`);
  }

  const contentLengthHeader = imageResponse.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_STEAM_AVATAR_BYTES) {
      throw new Error('Steam avatar image exceeds the 5MB size limit.');
    }
  }

  const buffer = Buffer.from(await imageResponse.arrayBuffer());
  if (buffer.byteLength === 0) {
    throw new Error('Downloaded Steam avatar image was empty.');
  }
  if (buffer.byteLength > MAX_STEAM_AVATAR_BYTES) {
    throw new Error('Steam avatar image exceeds the 5MB size limit.');
  }

  const sniff = validateAndSniffImageBuffer(
    new Uint8Array(buffer),
    imageResponse.headers.get('content-type'),
  );
  if (!sniff.valid || !ALLOWED_STEAM_AVATAR_MIME_TYPES.has(sniff.mimeType)) {
    throw new Error('Downloaded Steam avatar is not a supported JPG, PNG, or WebP image.');
  }

  const relativePath = `avatars/${steamId64}.jpg`;
  const targetPath = resolveConfinedUploadPath(options.uploadsDir, relativePath);
  if (!targetPath) {
    throw new Error('Refused unsafe avatar storage path.');
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tempFilePath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tempFilePath, buffer);
  fs.renameSync(tempFilePath, targetPath);

  const fetchedAt = new Date().toISOString();
  const localUrl = `/uploads/${relativePath}`;
  const manifestEntry: PersistedAvatarManifestEntry = {
    steamId64,
    url: localUrl,
    filename: `${steamId64}.jpg`,
    contentType: sniff.mimeType,
    size: buffer.byteLength,
    ...(resolvedProfile.personaName ? { personaName: resolvedProfile.personaName } : {}),
    source,
    fetchedAt,
  };

  upsertAvatarInMediaManifest(options.uploadsDir, manifestEntry);

  return {
    steamId64,
    avatarUrl: localUrl,
    remoteAvatarUrl: safeUrlCheck.url,
    personaName: resolvedProfile.personaName,
    source,
    contentType: sniff.mimeType,
    size: buffer.byteLength,
    fetchedAt,
    manifestEntry,
  };
}
