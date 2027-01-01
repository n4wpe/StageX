/**
 * StageX Poof (`poof.bg`) Background Removal Integration
 * ----------------------------------------------------------------------------
 * Routes all background removal requests through the StageX backend proxy
 * (`POST /api/remove-bg`), which authenticates server-side with `x-api-key`
 * against `https://api.poof.bg/v1/remove` (`multipart/form-data` field `file`)
 * and returns a transparent PNG.
 *
 * The Poof API key is stored exclusively on the server (Settings database or
 * `POOF_API_KEY` environment variable) and is never saved in `localStorage`.
 */

import { blobToDataUrl, proxyExternalImageUrlToServer } from './mediaUpload';

export const POOF_API_ENDPOINT = 'https://api.poof.bg/v1/remove';
export const POOF_WEBSITE_URL = 'https://poof.bg';
export const POOF_DOCS_URL = 'https://docs.poof.bg';
export const AUTO_REMOVE_BG_STORAGE_KEY = 'stagex_auto_remove_bg_v1';
export const REMOVE_BG_CONFIG_EVENT = 'stagex:remove-bg-config-changed';

const LEGACY_REMOVE_BG_LOCAL_KEY = 'stagex_remove_bg_api_key_v1';

export interface RemoveBgServerStatus {
  configured: boolean;
  source?: 'env' | 'settings' | 'none';
  maskedKey?: string;
  provider?: 'poof' | 'none';
}

export function emitRemoveBgConfigChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(REMOVE_BG_CONFIG_EVENT));
  } catch {
    // Ignore restricted CustomEvent environments
  }
}

/**
 * Purges any legacy client-side remove.bg API key left over in browser storage
 * from previous versions.
 */
export function clearLegacyRemoveBgLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_REMOVE_BG_LOCAL_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

export function getAutoRemoveBgPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTO_REMOVE_BG_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAutoRemoveBgPreference(enabled: boolean): boolean {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(AUTO_REMOVE_BG_STORAGE_KEY, String(Boolean(enabled)));
    } catch {
      // Ignore storage restrictions
    }
    emitRemoveBgConfigChanged();
  }
  return Boolean(enabled);
}

export function isRemoveBgConfigured(serverConfigured = false): boolean {
  return Boolean(serverConfigured);
}

export async function fetchRemoveBgServerStatus(): Promise<RemoveBgServerStatus> {
  clearLegacyRemoveBgLocalStorage();
  try {
    const res = await fetch('/api/remove-bg/status');
    if (!res.ok) return { configured: false, source: 'none', provider: 'none' };
    const data = (await res.json()) as Partial<RemoveBgServerStatus>;
    return {
      configured: Boolean(data.configured),
      source: data.source ?? (data.configured ? 'settings' : 'none'),
      maskedKey: typeof data.maskedKey === 'string' ? data.maskedKey : undefined,
      provider: data.provider === 'poof' ? 'poof' : 'none',
    };
  } catch {
    return { configured: false, source: 'none', provider: 'none' };
  }
}

export async function savePoofApiKeyOnServer(rawKey: string): Promise<{
  ok: boolean;
  status?: RemoveBgServerStatus;
  error?: string;
}> {
  clearLegacyRemoveBgLocalStorage();
  const trimmed = rawKey.trim();
  try {
    const res = await fetch('/api/remove-bg/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: trimmed }),
    });
    const data = (await res.json().catch(() => null)) as
      | (Partial<RemoveBgServerStatus> & { ok?: boolean; error?: string })
      | null;

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `Failed to save Poof API key (status ${res.status}).`,
      };
    }

    const status: RemoveBgServerStatus = {
      configured: Boolean(data.configured),
      source: data.source ?? (data.configured ? 'settings' : 'none'),
      maskedKey: typeof data.maskedKey === 'string' ? data.maskedKey : '',
      provider: data.provider === 'poof' ? 'poof' : 'none',
    };
    emitRemoveBgConfigChanged();
    return { ok: true, status };
  } catch {
    return {
      ok: false,
      error: 'Could not reach the StageX server to save the Poof API key.',
    };
  }
}

export async function parsePoofResponseToDataUrl(res: Response): Promise<string> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let parsedMsg = '';
    try {
      const parsed = JSON.parse(errText) as {
        code?: string;
        error?: string;
        message?: string;
      };
      parsedMsg = parsed.error || parsed.message || '';
    } catch {
      parsedMsg = errText.trim();
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        parsedMsg ||
          'Invalid or unauthorized Poof API key. Check Settings -> GSI & API Keys or POOF_API_KEY in .env.',
      );
    }
    if (res.status === 402) {
      throw new Error(
        parsedMsg || 'Poof credit quota exceeded. Kept original image.',
      );
    }
    if (res.status === 429) {
      throw new Error(
        parsedMsg || 'Poof API rate limit exceeded. Wait a moment and try again.',
      );
    }
    throw new Error(parsedMsg || `Poof API failed with status ${res.status}.`);
  }

  if (contentType.includes('application/json') || contentType.includes('text/')) {
    const payload = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    throw new Error(
      payload.error || payload.message || 'Poof API returned an unexpected non-image response.',
    );
  }

  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Poof API returned an empty image.');
  }
  const pngBlob =
    blob.type && blob.type.startsWith('image/')
      ? blob
      : new Blob([blob], { type: 'image/png' });
  return blobToDataUrl(pngBlob);
}

async function resolveImageSourceToBlob(source: File | Blob | string): Promise<Blob> {
  if (typeof source !== 'string') {
    return source;
  }
  const trimmed = source.trim();
  if (!trimmed) {
    throw new Error('Select or upload an image first.');
  }

  let fetchableUrl = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    const proxied = await proxyExternalImageUrlToServer(trimmed);
    if (!proxied.ok) {
      throw new Error(proxied.error);
    }
    fetchableUrl = proxied.url;
  }

  const res = await fetch(fetchableUrl);
  if (!res.ok) {
    throw new Error(`Could not load image (${res.status}).`);
  }
  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Image is empty.');
  }
  return blob;
}

export async function removeBackgroundFromImage(
  source: File | Blob | string,
  options?: {
    serverConfigured?: boolean;
    proxyUrl?: string;
  },
): Promise<string> {
  if (options?.serverConfigured === false) {
    throw new Error(
      'Missing Poof API key. Get a free key at poof.bg and enter it in Settings -> GSI & API Keys (or set POOF_API_KEY in .env).',
    );
  }

  const blob = await resolveImageSourceToBlob(source);
  const uploadFile =
    blob instanceof File
      ? blob
      : new File([blob], 'image.png', { type: blob.type || 'image/png' });

  const formData = new FormData();
  formData.append('file', uploadFile);
  formData.append('format', 'png');

  const proxyRes = await fetch(options?.proxyUrl ?? '/api/remove-bg', {
    method: 'POST',
    body: formData,
  });
  return parsePoofResponseToDataUrl(proxyRes);
}
