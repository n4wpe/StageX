import type {
  DemoAnalysisProgress,
  DemoTimelineCut,
  DirectorTimeline,
} from '../types/directorTimeline';
import {
  resolveCommandApiOrigin,
  type NativeDirectoryPickResult,
} from './cs2CommandClient';

export interface DirectorTimelineResponse {
  ok: boolean;
  timeline?: DirectorTimeline | null;
  cut?: DemoTimelineCut;
  progress?: DemoAnalysisProgress;
  map?: string;
  tickrate?: number;
  roundsCount?: number;
  rawEventsCount?: number;
  killsCount?: number;
  utilityCount?: number;
  cutsCount?: number;
  detectedFormat?: DirectorTimeline['sourceFormat'];
  parserWarning?: string | null;
  error?: string;
}

export interface QueueCamAngleRequest {
  roundNumber: number;
  triggerAtLiveSec: number;
  label: string;
  specGotoArgs: string;
  reason?: string;
}

function buildAuthHeaders(token?: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

export async function fetchDirectorTimeline(
  commandEndpointUrl?: string,
): Promise<DirectorTimelineResponse> {
  const origin = resolveCommandApiOrigin(commandEndpointUrl);
  try {
    const res = await fetch(`${origin}/api/director/timeline`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = (await res.json().catch(() => null)) as DirectorTimelineResponse | null;
    if (!res.ok || !data) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} fetching timeline`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach StageX server for timeline',
    };
  }
}

export function uploadDemoFileForAnalysis(
  file: File,
  options?: {
    endpointUrl?: string;
    token?: string;
    onUploadProgress?: (pct: number) => void;
  },
): Promise<DirectorTimelineResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const url = `${origin}/api/director/upload-demo`;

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
        const data = JSON.parse(xhr.responseText || '{}') as DirectorTimelineResponse;
        if (xhr.status >= 200 && xhr.status < 300 && data?.ok) {
          resolve(data);
          return;
        }
        resolve({
          ok: false,
          error: data?.error || `HTTP ${xhr.status} while analysing demo file`,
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
        error: 'Network error uploading .dem file to backend analyser.',
      });
    };

    const formData = new FormData();
    formData.append('demo', file, file.name);
    xhr.send(formData);
  });
}

export function uploadPreParsedJsonForAnalysis(
  file: File,
  options?: {
    endpointUrl?: string;
    token?: string;
    onUploadProgress?: (pct: number) => void;
  },
): Promise<DirectorTimelineResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const url = `${origin}/api/director/upload-json`;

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
        const data = JSON.parse(xhr.responseText || '{}') as DirectorTimelineResponse;
        if (xhr.status >= 200 && xhr.status < 300 && data?.ok) {
          resolve(data);
          return;
        }
        resolve({
          ok: false,
          error: data?.error || `HTTP ${xhr.status} while analysing pre-parsed JSON`,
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
        error: 'Network error uploading pre-parsed .json file to backend analyser.',
      });
    };

    const formData = new FormData();
    formData.append('json', file, file.name);
    xhr.send(formData);
  });
}

export async function analyseDemoFromLocalPath(
  filePath: string,
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<DirectorTimelineResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/director/upload-demo`, {
      method: 'POST',
      headers: buildAuthHeaders(options?.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ filePath: filePath.trim() }),
    });
    const data = (await res.json().catch(() => null)) as DirectorTimelineResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} analysing local .dem path`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach server to analyse .dem file',
    };
  }
}

export async function pickNativeDemoFile(
  initialDir?: string,
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<NativeDirectoryPickResult> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/system/pick-demo`, {
      method: 'POST',
      headers: buildAuthHeaders(options?.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        initialDir: initialDir?.trim() || undefined,
      }),
    });
    const data = (await res.json().catch(() => null)) as NativeDirectoryPickResult | null;
    if (!res.ok || !data) {
      return {
        ok: false,
        path: null,
        error: data?.error || `HTTP ${res.status} opening .dem file picker`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      path: null,
      error: err instanceof Error ? err.message : 'Unable to reach local server for OS file picker',
    };
  }
}

export async function setRoundTimelineOverride(
  roundNumber: number,
  targetSteamId64: string | null,
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<DirectorTimelineResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/director/timeline/override`, {
      method: 'POST',
      headers: buildAuthHeaders(options?.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        roundNumber,
        targetSteamId64: targetSteamId64 ?? '',
      }),
    });
    const data = (await res.json().catch(() => null)) as DirectorTimelineResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} saving round override`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save round target override',
    };
  }
}

export async function clearDirectorTimelineApi(
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<DirectorTimelineResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/director/timeline`, {
      method: 'DELETE',
      headers: buildAuthHeaders(options?.token),
    });
    const data = (await res.json().catch(() => null)) as DirectorTimelineResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} clearing timeline`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to clear director timeline',
    };
  }
}

export async function queueDirectorCamAngle(
  payload: QueueCamAngleRequest,
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<DirectorTimelineResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/director/timeline/cam-angles`, {
      method: 'POST',
      headers: buildAuthHeaders(options?.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => null)) as DirectorTimelineResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} queueing camera angle`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to queue camera angle on server',
    };
  }
}

export async function removeDirectorCamAngle(
  roundNumber: number,
  cutId: string,
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<DirectorTimelineResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/director/timeline/cam-angles`, {
      method: 'DELETE',
      headers: buildAuthHeaders(options?.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ roundNumber, cutId }),
    });
    const data = (await res.json().catch(() => null)) as DirectorTimelineResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `HTTP ${res.status} removing queued camera angle`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to remove queued camera angle',
    };
  }
}
