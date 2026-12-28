/**
 * StageX `remove.bg` Background Removal Integration
 * ----------------------------------------------------------------------------
 * Sends `POST multipart/form-data` (`image_file`, `size: 'auto'`) with header
 * `X-Api-Key` to `https://api.remove.bg/v1.0/removebg` (with backend proxy
 * fallback via `/api/remove-bg`) and converts the returned transparent PNG
 * into a persistent PNG Data URL (`data:image/png;base64,...`).
 *
 * API Key resolution order:
 *  1. Explicit `options.apiKey`
 *  2. Saved Manager setting in `localStorage` (`stagex_remove_bg_api_key_v1`)
 *  3. Vite env `VITE_REMOVE_BG_API_KEY` (or legacy `VITE_REMOVEBG_API_KEY`)
 *  4. Node env `VITE_REMOVE_BG_API_KEY` / `REMOVE_BG_API_KEY` / `VITE_REMOVEBG_API_KEY` / `REMOVEBG_API_KEY`
 */

import { blobToDataUrl, proxyExternalImageUrlToServer } from './mediaUpload';

export const REMOVE_BG_ENDPOINT = 'https://api.remove.bg/v1.0/removebg';
export const REMOVE_BG_STORAGE_KEY = 'stagex_remove_bg_api_key_v1';
export const AUTO_REMOVE_BG_STORAGE_KEY = 'stagex_auto_remove_bg_v1';
export const REMOVE_BG_CONFIG_EVENT = 'stagex:remove-bg-config-changed';

export interface RemoveBgProviderStatus {
  configured: boolean;
  source?: 'env' | 'settings' | 'none';
  maskedKey?: string;
  endpoint?: string;
}

export interface RemoveBgServerStatus {
  configured: boolean;
  source?: 'env' | 'settings' | 'none';
  maskedKey?: string;
  provider?: 'clearbackdrop' | 'remove.bg' | 'none';
  removeBg?: RemoveBgProviderStatus;
  clearbackdrop?: RemoveBgProviderStatus;
}

export function emitRemoveBgConfigChanged(): void {
  notifyRemoveBgConfigChanged();
}

function notifyRemoveBgConfigChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(REMOVE_BG_CONFIG_EVENT));
  } catch {
    // Ignore restricted CustomEvent environments
  }
}

export function getSavedRemoveBgApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(REMOVE_BG_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveRemoveBgApiKey(rawKey: string): string {
  const clean = rawKey.trim();
  if (typeof window !== 'undefined') {
    try {
      if (clean) {
        window.localStorage.setItem(REMOVE_BG_STORAGE_KEY, clean);
      } else {
        window.localStorage.removeItem(REMOVE_BG_STORAGE_KEY);
      }
    } catch {
      // Ignore storage restrictions
    }
    notifyRemoveBgConfigChanged();
  }
  return clean;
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
    notifyRemoveBgConfigChanged();
  }
  return Boolean(enabled);
}

export function getRemoveBgApiKey(): string {
  const saved = getSavedRemoveBgApiKey();
  if (saved) return saved;

  try {
    const viteEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const rawVite = viteEnv?.VITE_REMOVE_BG_API_KEY ?? viteEnv?.VITE_REMOVEBG_API_KEY;
    if (typeof rawVite === 'string' && rawVite.trim().length > 0) {
      return rawVite.trim();
    }
  } catch {
    // Ignore when import.meta.env is unavailable
  }

  if (typeof process !== 'undefined' && process.env) {
    const rawNode =
      process.env.VITE_REMOVE_BG_API_KEY ??
      process.env.REMOVE_BG_API_KEY ??
      process.env.VITE_REMOVEBG_API_KEY ??
      process.env.REMOVEBG_API_KEY ??
      '';
    if (typeof rawNode === 'string' && rawNode.trim().length > 0) {
      return rawNode.trim();
    }
  }

  return '';
}

export function isRemoveBgConfigured(serverConfigured = false): boolean {
  return getRemoveBgApiKey().length > 0 || Boolean(serverConfigured);
}

export async function fetchRemoveBgServerStatus(): Promise<RemoveBgServerStatus> {
  try {
    const res = await fetch('/api/remove-bg/status');
    if (!res.ok) return { configured: false, source: 'none', provider: 'none' };
    const data = (await res.json()) as Partial<RemoveBgServerStatus>;
    return {
      configured: Boolean(data.configured),
      source: data.source ?? (data.configured ? 'env' : 'none'),
      maskedKey: typeof data.maskedKey === 'string' ? data.maskedKey : undefined,
      provider:
        data.provider === 'clearbackdrop' || data.provider === 'remove.bg'
          ? data.provider
          : 'none',
      removeBg: data.removeBg,
      clearbackdrop: data.clearbackdrop,
    };
  } catch {
    return { configured: false, source: 'none', provider: 'none' };
  }
}

export async function parseRemoveBgResponseToDataUrl(res: Response): Promise<string> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let parsedMsg = '';
    try {
      const parsed = JSON.parse(errText) as {
        error?: string;
        message?: string;
        errors?: Array<{ title?: string; detail?: string; code?: string }>;
      };
      parsedMsg =
        parsed.error ||
        parsed.message ||
        parsed.errors?.[0]?.detail ||
        parsed.errors?.[0]?.title ||
        '';
    } catch {
      parsedMsg = errText.trim();
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        parsedMsg ||
          'Invalid or unauthorized remove.bg API key. Check History & System -> GSI & Connections or VITE_REMOVE_BG_API_KEY.',
      );
    }
    if (res.status === 402 || res.status === 429) {
      throw new Error(
        parsedMsg || 'remove.bg credit quota or rate limit exceeded. Kept original avatar.',
      );
    }
    throw new Error(parsedMsg || `remove.bg failed with status ${res.status}.`);
  }

  if (contentType.includes('application/json') || contentType.includes('text/')) {
    const payload = (await res.json().catch(() => ({}))) as {
      data?: { result_b64?: string; result_url?: string; image?: string; image_base64?: string; url?: string };
      result_b64?: string;
      result_url?: string;
      image_base64?: string;
      base64?: string;
      image?: string;
      result?: string;
      url?: string;
      error?: string;
    };

    if (payload.error) {
      throw new Error(payload.error);
    }

    const candidate =
      payload.data?.result_b64 ||
      payload.result_b64 ||
      payload.data?.image_base64 ||
      payload.image_base64 ||
      payload.base64 ||
      payload.data?.image ||
      payload.image ||
      payload.result ||
      payload.data?.result_url ||
      payload.result_url ||
      payload.data?.url ||
      payload.url ||
      '';

    if (!candidate) {
      throw new Error('remove.bg returned an empty response payload.');
    }

    if (candidate.startsWith('data:image/')) {
      return candidate;
    }

    if (/^https?:\/\//i.test(candidate)) {
      const proxied = await proxyExternalImageUrlToServer(candidate);
      if (proxied.ok) return proxied.url;
      throw new Error(proxied.error);
    }

    const cleanedB64 = candidate.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    return `data:image/png;base64,${cleanedB64}`;
  }

  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error('remove.bg returned an empty image.');
  }
  const pngBlob =
    blob.type && blob.type.startsWith('image/')
      ? blob
      : new Blob([blob], { type: 'image/png' });
  return blobToDataUrl(pngBlob);
}

async function resolveAvatarSourceToBlob(source: File | Blob | string): Promise<Blob> {
  if (typeof source !== 'string') {
    return source;
  }
  const trimmed = source.trim();
  if (!trimmed) {
    throw new Error('Select or upload an avatar image first.');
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
    throw new Error(`Could not load avatar image (${res.status}).`);
  }
  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Avatar image is empty.');
  }
  return blob;
}

export async function removeBackgroundFromImage(
  source: File | Blob | string,
  options?: {
    apiUrl?: string;
    apiKey?: string;
    serverConfigured?: boolean;
  },
): Promise<string> {
  const apiKey = (options?.apiKey ?? getRemoveBgApiKey()).trim();
  const hasServerFallback = Boolean(options?.serverConfigured);

  if (!apiKey && !hasServerFallback) {
    throw new Error(
      'Missing background removal API key. Set CLEARBACKDROP_API_KEY or VITE_REMOVE_BG_API_KEY in .env, or configure it in History & System -> GSI & Connections.',
    );
  }

  const blob = await resolveAvatarSourceToBlob(source);
  const uploadFile =
    blob instanceof File
      ? blob
      : new File([blob], 'avatar.png', { type: blob.type || 'image/png' });

  // Prefer the StageX backend proxy when server-side keys (ClearBackdrop or remove.bg)
  // are configured so secrets remain strictly server-side.
  if (hasServerFallback && !options?.apiUrl) {
    const proxyForm = new FormData();
    proxyForm.append('image_file', uploadFile);
    proxyForm.append('size', 'auto');
    const proxyHeaders: Record<string, string> = {};
    if (apiKey) {
      proxyHeaders['X-Remove-Bg-Key'] = apiKey;
    }
    const proxyRes = await fetch('/api/remove-bg', {
      method: 'POST',
      headers: proxyHeaders,
      body: proxyForm,
    });
    return parseRemoveBgResponseToDataUrl(proxyRes);
  }

  if (apiKey) {
    const formData = new FormData();
    formData.append('image_file', uploadFile);
    formData.append('size', 'auto');
    try {
      const directRes = await fetch(options?.apiUrl ?? REMOVE_BG_ENDPOINT, {
        method: 'POST',
        headers: {
          'X-Api-Key': apiKey,
        },
        body: formData,
      });
      return await parseRemoveBgResponseToDataUrl(directRes);
    } catch (directErr) {
      const msg = directErr instanceof Error ? directErr.message : '';
      const isHttpRejection =
        msg.includes('API key') ||
        msg.includes('VITE_REMOVE_BG_API_KEY') ||
        msg.includes('credit') ||
        msg.includes('quota') ||
        msg.includes('rate limit') ||
        msg.includes('status ');
      if (isHttpRejection || options?.apiUrl) {
        throw directErr;
      }
    }
  }

  const proxyForm = new FormData();
  proxyForm.append('image_file', uploadFile);
  proxyForm.append('size', 'auto');
  const proxyHeaders: Record<string, string> = {};
  if (apiKey) {
    proxyHeaders['X-Remove-Bg-Key'] = apiKey;
  }
  const proxyRes = await fetch('/api/remove-bg', {
    method: 'POST',
    headers: proxyHeaders,
    body: proxyForm,
  });
  return parseRemoveBgResponseToDataUrl(proxyRes);
}
