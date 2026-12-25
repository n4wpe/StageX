import type { DemoAnalysisProgress } from '../types/directorTimeline';
import type { ParsedDemoMatchReport } from '../types/demoParser';
import { resolveCommandApiOrigin } from './cs2CommandClient';

export interface DemoParserApiResponse {
  ok: boolean;
  report?: ParsedDemoMatchReport | null;
  progress?: DemoAnalysisProgress;
  syncedSmartObserver?: boolean;
  timelineCutsCount?: number;
  error?: string;
}

function buildAuthHeaders(token?: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

export async function fetchParsedDemoReport(options?: {
  endpointUrl?: string;
  token?: string;
}): Promise<DemoParserApiResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/demo/report`, {
      method: 'GET',
      headers: buildAuthHeaders(options?.token, { Accept: 'application/json' }),
    });
    const data = (await res.json().catch(() => null)) as DemoParserApiResponse | null;
    if (!res.ok || !data) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} fetching parsed demo report`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach StageX demo parser endpoint',
    };
  }
}

export function uploadDemoFileToParser(
  file: File,
  options?: {
    endpointUrl?: string;
    token?: string;
    telemetryStep?: number;
    includeTelemetry?: boolean;
    syncSmartObserver?: boolean;
    persistReport?: boolean;
    onUploadProgress?: (pct: number) => void;
  },
): Promise<DemoParserApiResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const url = `${origin}/api/demo/parse`;

  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    if (options?.token?.trim()) {
      xhr.setRequestHeader('Authorization', `Bearer ${options.token.trim()}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && options?.onUploadProgress) {
        const pct = Math.max(0, Math.min(100, Math.round((event.loaded / event.total) * 100)));
        options.onUploadProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}') as DemoParserApiResponse;
        if (xhr.status >= 200 && xhr.status < 300 && data?.ok) {
          resolve(data);
          return;
        }
        resolve({
          ok: false,
          error: data?.error || `HTTP ${xhr.status} while parsing .dem file`,
        });
      } catch {
        resolve({
          ok: false,
          error: `HTTP ${xhr.status} returned invalid JSON from server`,
        });
      }
    };

    xhr.onerror = () => {
      resolve({
        ok: false,
        error: 'Network error uploading .dem file to parser.',
      });
    };

    const formData = new FormData();
    formData.append('demo', file, file.name);
    formData.append('telemetryStep', String(options?.telemetryStep ?? 16));
    formData.append('includeTelemetry', String(options?.includeTelemetry ?? true));
    formData.append('syncSmartObserver', String(options?.syncSmartObserver ?? true));
    if (options?.persistReport !== undefined) {
      formData.append('persistReport', String(options.persistReport));
    }
    xhr.send(formData);
  });
}

export async function parseLocalDemoPath(
  filePath: string,
  options?: {
    endpointUrl?: string;
    token?: string;
    telemetryStep?: number;
    includeTelemetry?: boolean;
    syncSmartObserver?: boolean;
    persistReport?: boolean;
  },
): Promise<DemoParserApiResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/demo/parse`, {
      method: 'POST',
      headers: buildAuthHeaders(options?.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        filePath: filePath.trim(),
        telemetryStep: options?.telemetryStep ?? 16,
        includeTelemetry: options?.includeTelemetry ?? true,
        syncSmartObserver: options?.syncSmartObserver ?? true,
        ...(options?.persistReport !== undefined ? { persistReport: options.persistReport } : {}),
      }),
    });
    const data = (await res.json().catch(() => null)) as DemoParserApiResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} parsing local .dem path`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach StageX demo parser',
    };
  }
}

export async function clearParsedDemoReport(options?: {
  endpointUrl?: string;
  token?: string;
}): Promise<DemoParserApiResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/demo/report`, {
      method: 'DELETE',
      headers: buildAuthHeaders(options?.token),
    });
    const data = (await res.json().catch(() => null)) as DemoParserApiResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} clearing parsed report`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to clear parsed demo report',
    };
  }
}
