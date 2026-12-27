/**
 * Browser API client for StageX OBS WebSocket v5 Instant Replay & LAN Copilot discovery.
 */

export interface ObsReplayClipContext {
  mapName?: string;
  roundNumber?: number;
  focusedPlayerName?: string;
  focusedPlayerSlot?: number | null;
  scoreSummary?: string;
  note?: string;
}

export interface ObsReplayClipRecord {
  id: string;
  savedAtMs: number;
  filePath: string;
  fileName: string;
  markedAtMs: number | null;
  highlightDurationSec: number | null;
  mapName: string | null;
  roundNumber: number | null;
  focusedPlayerName: string | null;
  focusedPlayerSlot: number | null;
  scoreSummary: string | null;
  note: string | null;
}

export interface ObsHighlightMark {
  markedAtMs: number;
  mapName: string | null;
  roundNumber: number | null;
  focusedPlayerName: string | null;
  focusedPlayerSlot: number | null;
  scoreSummary: string | null;
  note: string | null;
}

export interface ObsReplayStatus {
  connected: boolean;
  connecting: boolean;
  identified: boolean;
  url: string;
  passwordConfigured: boolean;
  autoConnect: boolean;
  obsVersion: string | null;
  obsWebSocketVersion: string | null;
  replayBufferActive: boolean;
  recordActive: boolean;
  recordPaused: boolean;
  recordDurationMs: number;
  recordTimecode: string | null;
  streamActive: boolean;
  streamReconnecting: boolean;
  streamDurationMs: number;
  streamTimecode: string | null;
  currentProgramScene: string | null;
  previousLiveScene: string | null;
  isShowingReplayScene: boolean;
  replaySceneName: string;
  liveSceneName: string;
  replayMediaSourceName: string;
  autoSwitchToReplayScene: boolean;
  autoReturnToLiveSceneSec: number;
  highlightPreRollSec: number;
  availableScenes: string[];
  availableMediaSources: string[];
  activeHighlightMark: ObsHighlightMark | null;
  lastSavedClip: ObsReplayClipRecord | null;
  recentClips: ObsReplayClipRecord[];
  lastError: string | null;
  lastConnectedAtMs: number | null;
  lastUpdatedAtMs: number;
}

export interface ObsReplayConfigPatch {
  url?: string;
  password?: string;
  clearPassword?: boolean;
  autoConnect?: boolean;
  replaySceneName?: string;
  liveSceneName?: string;
  replayMediaSourceName?: string;
  autoSwitchToReplayScene?: boolean;
  autoReturnToLiveSceneSec?: number;
  highlightPreRollSec?: number;
}

export interface ObsReplayActionResponse {
  ok: boolean;
  error?: string;
  clip?: ObsReplayClipRecord | null;
  status?: ObsReplayStatus;
}

export interface LanAccessEndpoint {
  label: string;
  address: string;
  copilotUrl: string;
  directorUrl: string;
  casterUrl: string;
}

export interface LanUrlsResponse {
  ok: boolean;
  port: number;
  endpoints: LanAccessEndpoint[];
  primaryCopilotUrl: string;
}

function buildHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token && token.trim()) {
    headers['x-stagex-command-token'] = token.trim();
  }
  return headers;
}

async function postObsAction(
  path: string,
  body: Record<string, unknown> = {},
  token?: string,
): Promise<ObsReplayActionResponse> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as ObsReplayActionResponse;
    return {
      ok: Boolean(data.ok && res.ok),
      error: data.error ?? (!res.ok ? `Request failed (${res.status})` : undefined),
      clip: data.clip ?? null,
      status: data.status,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach StageX OBS Replay API.',
    };
  }
}

export async function fetchObsReplayStatus(): Promise<ObsReplayStatus | null> {
  try {
    const res = await fetch('/api/obs-replay/status');
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; status?: ObsReplayStatus };
    return data.status ?? null;
  } catch {
    return null;
  }
}

export async function updateObsReplayConfig(
  patch: ObsReplayConfigPatch,
  token?: string,
): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/config', patch as Record<string, unknown>, token);
}

export async function connectObsReplay(token?: string): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/connect', {}, token);
}

export async function disconnectObsReplay(token?: string): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/disconnect', {}, token);
}

export async function refreshObsReplayState(token?: string): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/refresh', {}, token);
}

export async function setObsReplayBufferActive(
  active?: boolean,
  token?: string,
): Promise<ObsReplayActionResponse> {
  return postObsAction(
    '/api/obs-replay/buffer',
    typeof active === 'boolean' ? { active } : {},
    token,
  );
}

export async function setObsRecordActive(
  active?: boolean,
  token?: string,
): Promise<ObsReplayActionResponse> {
  return postObsAction(
    '/api/obs-replay/record',
    typeof active === 'boolean' ? { active } : {},
    token,
  );
}

export async function setObsStreamActive(
  active?: boolean,
  token?: string,
): Promise<ObsReplayActionResponse> {
  return postObsAction(
    '/api/obs-replay/stream',
    typeof active === 'boolean' ? { active } : {},
    token,
  );
}

export async function clearObsReplayError(token?: string): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/clear-error', {}, token);
}

export async function markObsReplayHighlight(
  context?: ObsReplayClipContext,
  token?: string,
): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/mark', (context ?? {}) as Record<string, unknown>, token);
}

export async function clearObsReplayHighlightMark(
  token?: string,
): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/clear-mark', {}, token);
}

export async function saveObsReplayClip(
  options?: { context?: ObsReplayClipContext; autoPlay?: boolean },
  token?: string,
): Promise<ObsReplayActionResponse> {
  return postObsAction(
    '/api/obs-replay/save',
    {
      ...(options?.context ? { context: options.context } : {}),
      ...(typeof options?.autoPlay === 'boolean' ? { autoPlay: options.autoPlay } : {}),
    },
    token,
  );
}

export async function playObsReplayClip(
  clipId?: string,
  token?: string,
): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/play', clipId ? { clipId } : {}, token);
}

export async function returnObsToLiveScene(token?: string): Promise<ObsReplayActionResponse> {
  return postObsAction('/api/obs-replay/return-live', {}, token);
}

export async function fetchLanCopilotUrls(): Promise<LanUrlsResponse | null> {
  try {
    const res = await fetch('/api/network/lan-urls');
    if (!res.ok) return null;
    return (await res.json()) as LanUrlsResponse;
  } catch {
    return null;
  }
}
