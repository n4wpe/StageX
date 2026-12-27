/**
 * StageX OBS WebSocket v5 Instant Replay & Replay Buffer Bridge
 * -------------------------------------------------------------
 * Connects directly to OBS Studio's built-in WebSocket v5 server (OBS 28+, default ws://127.0.0.1:4455)
 * using Node's `ws` + `node:crypto` (zero external OBS SDK required).
 *
 * Supports the solo-tournament instant replay workflow:
 *   1. Connect / authenticate (OBS WebSocket v5 SHA-256 challenge/salt auth)
 *   2. Start / stop OBS Replay Buffer
 *   3. Two-key highlight workflow:
 *      - Mark Highlight Start (tags timestamp + live CS2 round/player/map context)
 *      - Save Replay Clip (calls SaveReplayBuffer, captures saved clip path & metadata)
 *   4. One-tap Play Last Replay (updates configured OBS Media Source + switches to Replay Scene,
 *      with optional auto-return to Live Scene)
 *
 * Security guarantees:
 *   - WebSocket URL restricted strictly to `ws:` / `wss:` on loopback or private LAN hosts
 *     (blocks public internet & link-local cloud metadata endpoints such as 169.254.169.254)
 *   - Password is write-only on the server and NEVER returned in status payloads
 *   - Saved clip paths are recorded strictly from OBS WebSocket responses/events
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

export interface ObsReplayConfig {
  url: string;
  password: string;
  autoConnect: boolean;
  replaySceneName: string;
  liveSceneName: string;
  replayMediaSourceName: string;
  autoSwitchToReplayScene: boolean;
  autoReturnToLiveSceneSec: number;
  highlightPreRollSec: number;
}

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

export interface ObsReplayActionResult {
  ok: boolean;
  error?: string;
  clip?: ObsReplayClipRecord | null;
  status: ObsReplayStatus;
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

export interface LanAccessEndpoint {
  label: string;
  address: string;
  copilotUrl: string;
  directorUrl: string;
  casterUrl: string;
}

export const DEFAULT_OBS_REPLAY_CONFIG: ObsReplayConfig = {
  url: 'ws://127.0.0.1:4455',
  password: '',
  autoConnect: false,
  replaySceneName: '',
  liveSceneName: '',
  replayMediaSourceName: '',
  autoSwitchToReplayScene: false,
  autoReturnToLiveSceneSec: 0,
  highlightPreRollSec: 3,
};

const MAX_RECENT_CLIPS = 20;
const REQUEST_TIMEOUT_MS = 4500;
const SAVE_EVENT_WAIT_MS = 3500;

interface PendingObsRequest {
  resolve: (data: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface PendingReplaySavedWaiter {
  resolve: (savedPath: string) => void;
  timer: NodeJS.Timeout;
}

function isPrivateOrLoopbackHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host === '::1') return true;
  if (host.endsWith('.local')) return true;

  // IPv4 strict check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = octets;
    // Block cloud metadata / link-local 169.254.0.0/16 explicitly
    if (a === 169 && b === 254) return false;
    // Loopback 127.0.0.0/8
    if (a === 127) return true;
    // RFC1918 private LAN ranges for single-PC or dual-PC broadcast setups
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
  }

  return false;
}

/**
 * Validates and normalizes an OBS WebSocket v5 URL.
 * Allows only `ws://` or `wss://` targeting loopback (`127.0.0.1` / `localhost`) or local LAN IPs.
 */
export function validateObsWebSocketUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'OBS WebSocket URL must be a string.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, url: DEFAULT_OBS_REPLAY_CONFIG.url };
  }
  if (trimmed.length > 256 || /[\r\n\0]/.test(trimmed)) {
    return { ok: false, error: 'Invalid OBS WebSocket URL format.' };
  }
  const withScheme = /^wss?:\/\//i.test(trimmed) ? trimmed : `ws://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: 'OBS WebSocket URL is malformed (expected ws://127.0.0.1:4455).' };
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return { ok: false, error: 'OBS WebSocket URL must use ws:// or wss://.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Put the OBS password in the dedicated password field instead of the URL.' };
  }
  if (!isPrivateOrLoopbackHostname(parsed.hostname)) {
    return {
      ok: false,
      error: 'OBS WebSocket host must be localhost (127.0.0.1) or a local LAN address (192.168.x.x / 10.x.x.x).',
    };
  }
  const portNum = parsed.port ? Number(parsed.port) : 4455;
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    return { ok: false, error: 'OBS WebSocket port must be between 1 and 65535.' };
  }
  const normalizedHost = parsed.hostname.includes(':') ? `[${parsed.hostname}]` : parsed.hostname;
  return { ok: true, url: `${parsed.protocol}//${normalizedHost}:${portNum}` };
}

/**
 * Computes OBS WebSocket v5 authentication token per protocol specification:
 *   secret = base64(sha256(password + salt))
 *   auth   = base64(sha256(secret + challenge))
 */
export function computeObsWebSocketAuth(password: string, salt: string, challenge: string): string {
  const secret = crypto.createHash('sha256').update(`${password}${salt}`).digest('base64');
  return crypto.createHash('sha256').update(`${secret}${challenge}`).digest('base64');
}

function cleanLabelString(raw: unknown, maxLen = 128): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\0]/g, '').trim().slice(0, maxLen);
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function sanitizeObsReplayConfigPatch(
  patch: ObsReplayConfigPatch,
  base: ObsReplayConfig = DEFAULT_OBS_REPLAY_CONFIG,
): { ok: true; config: ObsReplayConfig } | { ok: false; error: string } {
  let url = base.url;
  if (patch.url !== undefined) {
    const validated = validateObsWebSocketUrl(patch.url);
    if (!validated.ok) return validated;
    url = validated.url;
  }

  let password = base.password;
  if (patch.clearPassword) {
    password = '';
  } else if (typeof patch.password === 'string' && patch.password.length > 0) {
    password = patch.password.slice(0, 256);
  }

  return {
    ok: true,
    config: {
      url,
      password,
      autoConnect: typeof patch.autoConnect === 'boolean' ? patch.autoConnect : base.autoConnect,
      replaySceneName:
        patch.replaySceneName !== undefined
          ? cleanLabelString(patch.replaySceneName, 128)
          : base.replaySceneName,
      liveSceneName:
        patch.liveSceneName !== undefined
          ? cleanLabelString(patch.liveSceneName, 128)
          : base.liveSceneName,
      replayMediaSourceName:
        patch.replayMediaSourceName !== undefined
          ? cleanLabelString(patch.replayMediaSourceName, 128)
          : base.replayMediaSourceName,
      autoSwitchToReplayScene:
        typeof patch.autoSwitchToReplayScene === 'boolean'
          ? patch.autoSwitchToReplayScene
          : base.autoSwitchToReplayScene,
      autoReturnToLiveSceneSec:
        patch.autoReturnToLiveSceneSec !== undefined
          ? Math.round(clampNumber(patch.autoReturnToLiveSceneSec, 0, 120, base.autoReturnToLiveSceneSec))
          : base.autoReturnToLiveSceneSec,
      highlightPreRollSec:
        patch.highlightPreRollSec !== undefined
          ? Math.round(clampNumber(patch.highlightPreRollSec, 0, 15, base.highlightPreRollSec))
          : base.highlightPreRollSec,
    },
  };
}

/**
 * Discovers local LAN IPv4 addresses so operators can open Mobile Copilot (`/copilot`)
 * on a phone over the same Wi-Fi without running `ipconfig`.
 */
export function discoverLanAccessEndpoints(port: number, protocol: 'http' | 'https' = 'http'): LanAccessEndpoint[] {
  const safePort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 3000;
  const interfaces = os.networkInterfaces();
  const seen = new Set<string>();
  const preferred: LanAccessEndpoint[] = [];
  const secondary: LanAccessEndpoint[] = [];

  for (const [ifaceName, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      const ip = addr.address;
      if (!ip || ip.startsWith('169.254.') || seen.has(ip)) continue;
      seen.add(ip);

      const origin = `${protocol}://${ip}:${safePort}`;
      const entry: LanAccessEndpoint = {
        label: ifaceName,
        address: ip,
        copilotUrl: `${origin}/copilot`,
        directorUrl: `${origin}/director`,
        casterUrl: `${origin}/caster`,
      };
      // Prioritize typical Wi-Fi / Ethernet 192.168.x.x and 10.x.x.x adapters over virtual Docker/WSL bridges
      const lowerName = ifaceName.toLowerCase();
      const isVirtualAdapter =
        /vethernet|docker|wsl|vbox|vmware|hyper-v|zerotier|tailscale|hamachi|loopback/.test(lowerName);
      if (!isVirtualAdapter && (ip.startsWith('192.168.') || ip.startsWith('10.'))) {
        preferred.push(entry);
      } else {
        secondary.push(entry);
      }
    }
  }

  return [...preferred, ...secondary];
}

export class ObsReplayBridge {
  private config: ObsReplayConfig;
  private readonly configFilePath: string | null;
  private readonly onStatusChange?: (status: ObsReplayStatus) => void;

  private ws: WebSocket | null = null;
  private connected = false;
  private connecting = false;
  private identified = false;
  private obsVersion: string | null = null;
  private obsWebSocketVersion: string | null = null;
  private replayBufferActive = false;
  private recordActive = false;
  private recordPaused = false;
  private recordDurationMs = 0;
  private recordTimecode: string | null = null;
  private streamActive = false;
  private streamReconnecting = false;
  private streamDurationMs = 0;
  private streamTimecode: string | null = null;
  private currentProgramScene: string | null = null;
  private previousLiveScene: string | null = null;
  private availableScenes: string[] = [];
  private availableMediaSources: string[] = [];
  private activeHighlightMark: ObsHighlightMark | null = null;
  private recentClips: ObsReplayClipRecord[] = [];
  private lastError: string | null = null;
  private lastConnectedAtMs: number | null = null;
  private lastUpdatedAtMs = Date.now();

  private pendingRequests = new Map<string, PendingObsRequest>();
  private replaySavedWaiters: PendingReplaySavedWaiter[] = [];
  private autoReturnTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private manualDisconnect = false;
  private reconnectAttempts = 0;

  constructor(options?: {
    configFilePath?: string;
    initialConfig?: Partial<ObsReplayConfig>;
    onStatusChange?: (status: ObsReplayStatus) => void;
  }) {
    this.configFilePath = options?.configFilePath ?? null;
    this.onStatusChange = options?.onStatusChange;
    this.config = this.loadInitialConfig(options?.initialConfig);

    if (this.config.autoConnect) {
      this.manualDisconnect = false;
      void this.connect().catch(() => {
        // Non-fatal startup auto-connect attempt
      });
    }
  }

  private loadInitialConfig(override?: Partial<ObsReplayConfig>): ObsReplayConfig {
    let base: ObsReplayConfig = { ...DEFAULT_OBS_REPLAY_CONFIG };
    if (this.configFilePath) {
      try {
        if (fs.existsSync(this.configFilePath)) {
          const raw = JSON.parse(fs.readFileSync(this.configFilePath, 'utf8')) as ObsReplayConfigPatch;
          const sanitized = sanitizeObsReplayConfigPatch(raw, base);
          if (sanitized.ok) {
            base = sanitized.config;
          }
        }
      } catch {
        // Ignore corrupt config file
      }
    }
    if (override) {
      const merged = sanitizeObsReplayConfigPatch(override, base);
      if (merged.ok) {
        base = merged.config;
      }
    }
    return base;
  }

  private persistConfig(): void {
    if (!this.configFilePath) return;
    try {
      fs.mkdirSync(path.dirname(this.configFilePath), { recursive: true });
      const tmpPath = `${this.configFilePath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.config, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.configFilePath);
    } catch (err) {
      console.warn('[StageX OBS Replay] Failed to persist OBS config:', err);
    }
  }

  private emitStatus(): void {
    this.lastUpdatedAtMs = Date.now();
    this.onStatusChange?.(this.getStatus());
  }

  public getStatus(): ObsReplayStatus {
    const isShowingReplayScene = Boolean(
      this.config.replaySceneName &&
        this.currentProgramScene &&
        this.currentProgramScene === this.config.replaySceneName,
    );
    return {
      connected: this.connected,
      connecting: this.connecting,
      identified: this.identified,
      url: this.config.url,
      passwordConfigured: this.config.password.length > 0,
      autoConnect: this.config.autoConnect,
      obsVersion: this.obsVersion,
      obsWebSocketVersion: this.obsWebSocketVersion,
      replayBufferActive: this.replayBufferActive,
      recordActive: this.recordActive,
      recordPaused: this.recordPaused,
      recordDurationMs: this.recordDurationMs,
      recordTimecode: this.recordTimecode,
      streamActive: this.streamActive,
      streamReconnecting: this.streamReconnecting,
      streamDurationMs: this.streamDurationMs,
      streamTimecode: this.streamTimecode,
      currentProgramScene: this.currentProgramScene,
      previousLiveScene: this.previousLiveScene,
      isShowingReplayScene,
      replaySceneName: this.config.replaySceneName,
      liveSceneName: this.config.liveSceneName,
      replayMediaSourceName: this.config.replayMediaSourceName,
      autoSwitchToReplayScene: this.config.autoSwitchToReplayScene,
      autoReturnToLiveSceneSec: this.config.autoReturnToLiveSceneSec,
      highlightPreRollSec: this.config.highlightPreRollSec,
      availableScenes: [...this.availableScenes],
      availableMediaSources: [...this.availableMediaSources],
      activeHighlightMark: this.activeHighlightMark ? { ...this.activeHighlightMark } : null,
      lastSavedClip: this.recentClips[0] ? { ...this.recentClips[0] } : null,
      recentClips: this.recentClips.map((c) => ({ ...c })),
      lastError: this.lastError,
      lastConnectedAtMs: this.lastConnectedAtMs,
      lastUpdatedAtMs: this.lastUpdatedAtMs,
    };
  }

  public updateConfig(patch: ObsReplayConfigPatch): ObsReplayActionResult {
    const prevUrl = this.config.url;
    const prevPassword = this.config.password;
    const result = sanitizeObsReplayConfigPatch(patch, this.config);
    if (!result.ok) {
      return { ok: false, error: result.error, status: this.getStatus() };
    }
    this.config = result.config;
    this.persistConfig();

    const connectionParamsChanged =
      this.config.url !== prevUrl || this.config.password !== prevPassword;
    if (connectionParamsChanged && (this.connected || this.connecting)) {
      this.closeSocketInternal(false);
    }
    if (this.config.autoConnect && !this.connected && !this.connecting && !this.manualDisconnect) {
      void this.connect().catch(() => {
        // Non-fatal
      });
    }

    this.emitStatus();
    return { ok: true, status: this.getStatus() };
  }

  public clearError(): ObsReplayStatus {
    this.lastError = null;
    this.emitStatus();
    return this.getStatus();
  }

  private formatObsConnectionError(urlStr: string, rawErr: unknown): string {
    const rawMsg = rawErr instanceof Error ? rawErr.message : String(rawErr ?? 'OBS WebSocket connection error');
    let hostLabel = urlStr;
    let portLabel = '4455';
    try {
      const parsed = new URL(urlStr);
      hostLabel = parsed.hostname;
      portLabel = parsed.port || '4455';
    } catch {
      // Keep fallback urlStr
    }
    if (/ECONNREFUSED/i.test(rawMsg)) {
      return `Cannot reach OBS Studio at ${hostLabel}:${portLabel}. Open OBS Studio → Tools → WebSocket Server Settings, enable "Enable WebSocket server", and verify port ${portLabel}.`;
    }
    if (/ENOTFOUND|EAI_AGAIN/i.test(rawMsg)) {
      return `OBS host "${hostLabel}" could not be resolved. Check your OBS WebSocket URL.`;
    }
    if (/EHOSTUNREACH|ENETUNREACH/i.test(rawMsg)) {
      return `OBS host ${hostLabel}:${portLabel} is unreachable on this network.`;
    }
    return `OBS WebSocket error (${urlStr}): ${rawMsg}`;
  }

  private getLoopbackFallbackUrls(primaryUrl: string): string[] {
    try {
      const parsed = new URL(primaryUrl);
      const port = parsed.port || '4455';
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost') {
        return [`${parsed.protocol}//127.0.0.1:${port}`, `${parsed.protocol}//[::1]:${port}`];
      }
      if (host === '127.0.0.1') {
        return [`${parsed.protocol}//[::1]:${port}`];
      }
      if (host === '[::1]' || host === '::1') {
        return [`${parsed.protocol}//127.0.0.1:${port}`];
      }
    } catch {
      // Ignore malformed URLs
    }
    return [];
  }

  public async connect(): Promise<ObsReplayActionResult> {
    this.manualDisconnect = false;
    this.clearReconnectTimer();

    if (this.connected && this.identified && this.ws && this.ws.readyState === WebSocket.OPEN) {
      await this.refreshObsState().catch(() => undefined);
      this.emitStatus();
      return { ok: true, status: this.getStatus() };
    }

    this.closeSocketInternal(false);
    this.connecting = true;
    this.lastError = null;
    this.emitStatus();

    const urlCheck = validateObsWebSocketUrl(this.config.url);
    if (!urlCheck.ok) {
      this.connecting = false;
      this.lastError = urlCheck.error;
      this.emitStatus();
      return { ok: false, error: urlCheck.error, status: this.getStatus() };
    }

    const primaryAttempt = await this.connectOnce(urlCheck.url, 5000);
    if (primaryAttempt.ok) {
      this.reconnectAttempts = 0;
      this.connecting = false;
      this.emitStatus();
      return { ok: true, status: this.getStatus() };
    }

    // If Windows resolves localhost -> ::1 while OBS binds 127.0.0.1 (or vice versa), probe alternate loopback once
    let finalResult = primaryAttempt;
    if (primaryAttempt.isRefused) {
      const alternates = this.getLoopbackFallbackUrls(urlCheck.url);
      for (const altUrl of alternates) {
        const retry = await this.connectOnce(altUrl, 1500);
        if (retry.ok) {
          this.reconnectAttempts = 0;
          this.connecting = false;
          this.emitStatus();
          return { ok: true, status: this.getStatus() };
        }
        if (!retry.isRefused) {
          finalResult = retry;
          break;
        }
      }
    }

    this.connecting = false;
    this.lastError = finalResult.error ?? this.formatObsConnectionError(urlCheck.url, 'Connection failed');
    this.emitStatus();
    if (!this.manualDisconnect && this.config.autoConnect) {
      this.scheduleReconnect();
    }
    return { ok: false, error: this.lastError, status: this.getStatus() };
  }

  private connectOnce(
    targetUrl: string,
    timeoutMs: number,
  ): Promise<{ ok: boolean; error?: string; isRefused?: boolean }> {
    return new Promise<{ ok: boolean; error?: string; isRefused?: boolean }>((resolve) => {
      let settled = false;
      const finish = (ok: boolean, error?: string, isRefused = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimeout);
        resolve({ ok, error, isRefused });
      };

      const connectTimeout = setTimeout(() => {
        this.closeSocketInternal(false, false);
        finish(
          false,
          `Timed out connecting to OBS WebSocket at ${targetUrl}. Enable Tools → WebSocket Server Settings in OBS Studio.`,
        );
      }, timeoutMs);

      let socket: WebSocket;
      try {
        socket = new WebSocket(targetUrl, { handshakeTimeout: Math.max(1000, timeoutMs - 500) });
      } catch (err) {
        finish(false, this.formatObsConnectionError(targetUrl, err));
        return;
      }

      this.ws = socket;

      socket.on('open', () => {
        if (this.ws !== socket) return;
        this.connected = true;
      });

      socket.on('message', (rawData) => {
        if (this.ws !== socket) return;
        let msg: { op?: number; d?: Record<string, unknown> };
        try {
          msg = JSON.parse(rawData.toString('utf8')) as { op?: number; d?: Record<string, unknown> };
        } catch {
          return;
        }
        const op = msg.op;
        const d = msg.d ?? {};

        // Op 0: Hello
        if (op === 0) {
          this.obsWebSocketVersion =
            typeof d.obsWebSocketVersion === 'string' ? d.obsWebSocketVersion : null;
          const identifyData: Record<string, unknown> = {
            rpcVersion: typeof d.rpcVersion === 'number' ? d.rpcVersion : 1,
            // Subscribe to General(1) + Scenes(4) + Outputs(64) = 69 (ReplayBuffer, Record, Stream & Scene changes)
            eventSubscriptions: 1 | 4 | 64,
          };
          const auth = d.authentication as { challenge?: string; salt?: string } | undefined;
          if (auth && typeof auth.challenge === 'string' && typeof auth.salt === 'string') {
            if (!this.config.password) {
              this.closeSocketInternal(false, false);
              finish(false, 'OBS WebSocket requires a password. Enter your OBS Server Password and try again.');
              return;
            }
            identifyData.authentication = computeObsWebSocketAuth(
              this.config.password,
              auth.salt,
              auth.challenge,
            );
          }
          try {
            socket.send(JSON.stringify({ op: 1, d: identifyData }));
          } catch (err) {
            finish(false, err instanceof Error ? err.message : 'Failed to send OBS Identify handshake.');
          }
          return;
        }

        // Op 2: Identified
        if (op === 2) {
          this.identified = true;
          this.connected = true;
          this.lastConnectedAtMs = Date.now();
          this.lastError = null;
          void this.refreshObsState()
            .catch(() => undefined)
            .finally(() => {
              finish(true);
            });
          return;
        }

        // Op 5: Event
        if (op === 5) {
          this.handleObsEvent(d);
          return;
        }

        // Op 7: RequestResponse
        if (op === 7) {
          const reqId = typeof d.requestId === 'string' ? d.requestId : '';
          const pending = this.pendingRequests.get(reqId);
          if (!pending) return;
          this.pendingRequests.delete(reqId);
          clearTimeout(pending.timer);
          const reqStatus = d.requestStatus as { result?: boolean; code?: number; comment?: string } | undefined;
          if (reqStatus?.result) {
            pending.resolve((d.responseData as Record<string, unknown>) ?? {});
          } else {
            const comment = reqStatus?.comment || `OBS request failed (code ${reqStatus?.code ?? 'unknown'})`;
            pending.reject(new Error(comment));
          }
        }
      });

      socket.on('error', (err) => {
        if (this.ws !== socket) return;
        const rawMsg = err instanceof Error ? err.message : String(err ?? '');
        const isRefused = /ECONNREFUSED/i.test(rawMsg);
        if (!settled) {
          finish(false, this.formatObsConnectionError(targetUrl, err), isRefused);
        } else {
          this.lastError = this.formatObsConnectionError(targetUrl, err);
          this.emitStatus();
        }
      });

      socket.on('close', (code, reasonBuf) => {
        if (this.ws !== socket) return;
        const reasonText = reasonBuf?.toString('utf8') || '';
        this.ws = null;
        this.resetLiveConnectionFlags();
        this.rejectAllPendingRequests('OBS WebSocket connection closed.');

        if (!settled) {
          const authFail = code === 4009;
          finish(
            false,
            authFail
              ? 'OBS WebSocket authentication failed. Double-check your OBS Server Password.'
              : reasonText || `OBS WebSocket closed (code ${code}).`,
          );
          return;
        }

        if (!this.manualDisconnect && this.config.autoConnect) {
          this.scheduleReconnect();
        }
        this.emitStatus();
      });
    });
  }

  public disconnect(): ObsReplayStatus {
    this.manualDisconnect = true;
    this.reconnectAttempts = 0;
    this.clearReconnectTimer();
    this.clearAutoReturnTimer();
    this.closeSocketInternal(true);
    this.lastError = null;
    this.emitStatus();
    return this.getStatus();
  }

  private resetLiveConnectionFlags(): void {
    this.connected = false;
    this.identified = false;
    this.replayBufferActive = false;
    this.recordActive = false;
    this.recordPaused = false;
    this.recordDurationMs = 0;
    this.recordTimecode = null;
    this.streamActive = false;
    this.streamReconnecting = false;
    this.streamDurationMs = 0;
    this.streamTimecode = null;
  }

  private closeSocketInternal(emit: boolean, clearConnecting = true): void {
    this.rejectAllPendingRequests('OBS WebSocket disconnected.');
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.removeAllListeners();
        sock.close();
      } catch {
        // Ignore close error
      }
    }
    this.resetLiveConnectionFlags();
    if (clearConnecting) {
      this.connecting = false;
    }
    if (emit) {
      this.emitStatus();
    }
  }

  private rejectAllPendingRequests(message: string): void {
    for (const [, pending] of this.pendingRequests) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
    this.pendingRequests.clear();
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const delayMs = Math.min(15000, 5000 + this.reconnectAttempts * 2500);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manualDisconnect || !this.config.autoConnect || this.connected || this.connecting) {
        return;
      }
      void this.connect().catch(() => undefined);
    }, delayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearAutoReturnTimer(): void {
    if (this.autoReturnTimer) {
      clearTimeout(this.autoReturnTimer);
      this.autoReturnTimer = null;
    }
  }

  private sendRequest(
    requestType: string,
    requestData?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.identified) {
      return Promise.reject(new Error('OBS Studio WebSocket is not connected.'));
    }
    const requestId = `stagex-obs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error(`OBS request "${requestType}" timed out.`));
      }, REQUEST_TIMEOUT_MS);

      this.pendingRequests.set(requestId, { resolve, reject, timer });
      try {
        this.ws?.send(
          JSON.stringify({
            op: 6,
            d: {
              requestType,
              requestId,
              ...(requestData ? { requestData } : {}),
            },
          }),
        );
      } catch (err) {
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        reject(err instanceof Error ? err : new Error(`Failed sending "${requestType}" to OBS.`));
      }
    });
  }

  private handleObsEvent(eventPayload: Record<string, unknown>): void {
    const eventType = typeof eventPayload.eventType === 'string' ? eventPayload.eventType : '';
    const eventData = (eventPayload.eventData as Record<string, unknown>) ?? {};

    if (eventType === 'ReplayBufferStateChanged') {
      if (typeof eventData.outputActive === 'boolean') {
        this.replayBufferActive = eventData.outputActive;
        this.emitStatus();
      }
      return;
    }

    if (eventType === 'RecordStateChanged') {
      if (typeof eventData.outputActive === 'boolean') {
        this.recordActive = eventData.outputActive;
      }
      const state = typeof eventData.outputState === 'string' ? eventData.outputState : '';
      if (state === 'OBS_WEBSOCKET_OUTPUT_PAUSED') {
        this.recordPaused = true;
      } else if (
        state === 'OBS_WEBSOCKET_OUTPUT_RESUMED' ||
        state === 'OBS_WEBSOCKET_OUTPUT_STARTED' ||
        state === 'OBS_WEBSOCKET_OUTPUT_STOPPED'
      ) {
        this.recordPaused = false;
      }
      if (!this.recordActive) {
        this.recordPaused = false;
        this.recordDurationMs = 0;
        this.recordTimecode = null;
      }
      this.emitStatus();
      return;
    }

    if (eventType === 'StreamStateChanged') {
      if (typeof eventData.outputActive === 'boolean') {
        this.streamActive = eventData.outputActive;
      }
      const state = typeof eventData.outputState === 'string' ? eventData.outputState : '';
      this.streamReconnecting = state === 'OBS_WEBSOCKET_OUTPUT_RECONNECTING';
      if (!this.streamActive && !this.streamReconnecting) {
        this.streamDurationMs = 0;
        this.streamTimecode = null;
      }
      this.emitStatus();
      return;
    }

    if (eventType === 'ReplayBufferSaved') {
      const savedPath = typeof eventData.savedReplayPath === 'string' ? eventData.savedReplayPath : '';
      if (savedPath) {
        const waiters = this.replaySavedWaiters.splice(0, this.replaySavedWaiters.length);
        for (const waiter of waiters) {
          clearTimeout(waiter.timer);
          waiter.resolve(savedPath);
        }
        // If replay was triggered externally (e.g., directly inside OBS), still record it
        if (waiters.length === 0) {
          this.recordSavedClip(savedPath, undefined);
          this.emitStatus();
        }
      }
      return;
    }

    if (eventType === 'CurrentProgramSceneChanged') {
      const sceneName = typeof eventData.sceneName === 'string' ? eventData.sceneName : null;
      if (sceneName) {
        if (this.currentProgramScene && sceneName === this.config.replaySceneName) {
          this.previousLiveScene = this.currentProgramScene;
        }
        this.currentProgramScene = sceneName;
        this.emitStatus();
      }
      return;
    }

    if (eventType === 'SceneListChanged') {
      void this.refreshObsState().catch(() => undefined);
    }
  }

  public async refreshObsState(): Promise<ObsReplayStatus> {
    if (!this.connected || !this.identified) {
      return this.getStatus();
    }
    const [versionRes, bufferRes, recordRes, streamRes, scenesRes, inputsRes] = await Promise.allSettled([
      this.sendRequest('GetVersion'),
      this.sendRequest('GetReplayBufferStatus'),
      this.sendRequest('GetRecordStatus'),
      this.sendRequest('GetStreamStatus'),
      this.sendRequest('GetSceneList'),
      this.sendRequest('GetInputList'),
    ]);

    if (versionRes.status === 'fulfilled') {
      const v = versionRes.value;
      if (typeof v.obsVersion === 'string') this.obsVersion = v.obsVersion;
      if (typeof v.obsWebSocketVersion === 'string') this.obsWebSocketVersion = v.obsWebSocketVersion;
    }

    if (bufferRes.status === 'fulfilled') {
      this.replayBufferActive = Boolean(bufferRes.value.outputActive);
    } else {
      // Replay buffer may be disabled in OBS Output settings
      this.replayBufferActive = false;
    }

    if (recordRes.status === 'fulfilled') {
      const r = recordRes.value;
      this.recordActive = Boolean(r.outputActive);
      this.recordPaused = Boolean(r.outputPaused);
      this.recordDurationMs =
        typeof r.outputDuration === 'number' && Number.isFinite(r.outputDuration)
          ? Math.max(0, Math.round(r.outputDuration))
          : 0;
      this.recordTimecode = typeof r.outputTimecode === 'string' && r.outputTimecode ? r.outputTimecode : null;
    }

    if (streamRes.status === 'fulfilled') {
      const s = streamRes.value;
      this.streamActive = Boolean(s.outputActive);
      this.streamReconnecting = Boolean(s.outputReconnecting);
      this.streamDurationMs =
        typeof s.outputDuration === 'number' && Number.isFinite(s.outputDuration)
          ? Math.max(0, Math.round(s.outputDuration))
          : 0;
      this.streamTimecode = typeof s.outputTimecode === 'string' && s.outputTimecode ? s.outputTimecode : null;
    }

    if (scenesRes.status === 'fulfilled') {
      const cur = scenesRes.value.currentProgramSceneName;
      if (typeof cur === 'string') this.currentProgramScene = cur;
      const rawScenes = Array.isArray(scenesRes.value.scenes) ? scenesRes.value.scenes : [];
      this.availableScenes = rawScenes
        .map((s) => (s && typeof (s as { sceneName?: unknown }).sceneName === 'string' ? (s as { sceneName: string }).sceneName : ''))
        .filter((s) => s.length > 0);
    }

    if (inputsRes.status === 'fulfilled') {
      const rawInputs = Array.isArray(inputsRes.value.inputs) ? inputsRes.value.inputs : [];
      const mediaKinds = new Set(['ffmpeg_source', 'vlc_source', 'replay_source']);
      this.availableMediaSources = rawInputs
        .filter((inp) => {
          const kind = typeof (inp as { inputKind?: unknown }).inputKind === 'string' ? (inp as { inputKind: string }).inputKind : '';
          return mediaKinds.has(kind);
        })
        .map((inp) => (typeof (inp as { inputName?: unknown }).inputName === 'string' ? (inp as { inputName: string }).inputName : ''))
        .filter((name) => name.length > 0);
    }

    this.emitStatus();
    return this.getStatus();
  }

  public async setReplayBufferActive(active: boolean): Promise<ObsReplayActionResult> {
    if (!this.connected || !this.identified) {
      const conn = await this.connect();
      if (!conn.ok) return conn;
    }
    try {
      await this.sendRequest(active ? 'StartReplayBuffer' : 'StopReplayBuffer');
      this.replayBufferActive = active;
      this.lastError = null;
      this.emitStatus();
      return { ok: true, status: this.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to toggle OBS Replay Buffer.';
      this.lastError = msg;
      this.emitStatus();
      return { ok: false, error: msg, status: this.getStatus() };
    }
  }

  public async setRecordActive(active: boolean): Promise<ObsReplayActionResult> {
    if (!this.connected || !this.identified) {
      const conn = await this.connect();
      if (!conn.ok) return conn;
    }
    try {
      await this.sendRequest(active ? 'StartRecord' : 'StopRecord');
      this.recordActive = active;
      if (!active) {
        this.recordPaused = false;
        this.recordDurationMs = 0;
        this.recordTimecode = null;
      }
      this.lastError = null;
      this.emitStatus();
      return { ok: true, status: this.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : active ? 'Failed to start OBS recording.' : 'Failed to stop OBS recording.';
      this.lastError = msg;
      this.emitStatus();
      return { ok: false, error: msg, status: this.getStatus() };
    }
  }

  public async setStreamActive(active: boolean): Promise<ObsReplayActionResult> {
    if (!this.connected || !this.identified) {
      const conn = await this.connect();
      if (!conn.ok) return conn;
    }
    try {
      await this.sendRequest(active ? 'StartStream' : 'StopStream');
      this.streamActive = active;
      if (!active) {
        this.streamReconnecting = false;
        this.streamDurationMs = 0;
        this.streamTimecode = null;
      }
      this.lastError = null;
      this.emitStatus();
      return { ok: true, status: this.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : active ? 'Failed to start OBS stream.' : 'Failed to stop OBS stream.';
      this.lastError = msg;
      this.emitStatus();
      return { ok: false, error: msg, status: this.getStatus() };
    }
  }

  public markHighlight(context?: ObsReplayClipContext): ObsReplayActionResult {
    this.activeHighlightMark = {
      markedAtMs: Date.now(),
      mapName: context?.mapName ? cleanLabelString(context.mapName, 48) : null,
      roundNumber:
        typeof context?.roundNumber === 'number' && Number.isFinite(context.roundNumber)
          ? Math.max(0, Math.round(context.roundNumber))
          : null,
      focusedPlayerName: context?.focusedPlayerName ? cleanLabelString(context.focusedPlayerName, 64) : null,
      focusedPlayerSlot:
        typeof context?.focusedPlayerSlot === 'number' && Number.isFinite(context.focusedPlayerSlot)
          ? Math.max(0, Math.min(10, Math.round(context.focusedPlayerSlot)))
          : null,
      scoreSummary: context?.scoreSummary ? cleanLabelString(context.scoreSummary, 48) : null,
      note: context?.note ? cleanLabelString(context.note, 96) : null,
    };
    this.emitStatus();
    return { ok: true, status: this.getStatus() };
  }

  public clearHighlightMark(): ObsReplayStatus {
    this.activeHighlightMark = null;
    this.emitStatus();
    return this.getStatus();
  }

  private waitForNextReplaySavedEvent(): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      const waiter: PendingReplaySavedWaiter = {
        resolve: (savedPath: string) => resolve(savedPath),
        timer: setTimeout(() => {
          this.replaySavedWaiters = this.replaySavedWaiters.filter((w) => w !== waiter);
          resolve(null);
        }, SAVE_EVENT_WAIT_MS),
      };
      this.replaySavedWaiters.push(waiter);
    });
  }

  private recordSavedClip(filePath: string, context?: ObsReplayClipContext): ObsReplayClipRecord {
    const nowMs = Date.now();
    const mark = this.activeHighlightMark;
    const durationSec = mark
      ? Math.max(1, Math.round((nowMs - mark.markedAtMs) / 100) / 10 + this.config.highlightPreRollSec)
      : null;

    const record: ObsReplayClipRecord = {
      id: `replay-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      savedAtMs: nowMs,
      filePath,
      fileName: path.basename(filePath) || filePath,
      markedAtMs: mark?.markedAtMs ?? null,
      highlightDurationSec: durationSec,
      mapName: cleanLabelString(context?.mapName ?? mark?.mapName ?? '', 48) || null,
      roundNumber:
        typeof context?.roundNumber === 'number'
          ? Math.round(context.roundNumber)
          : mark?.roundNumber ?? null,
      focusedPlayerName:
        cleanLabelString(context?.focusedPlayerName ?? mark?.focusedPlayerName ?? '', 64) || null,
      focusedPlayerSlot:
        typeof context?.focusedPlayerSlot === 'number'
          ? Math.round(context.focusedPlayerSlot)
          : mark?.focusedPlayerSlot ?? null,
      scoreSummary: cleanLabelString(context?.scoreSummary ?? mark?.scoreSummary ?? '', 48) || null,
      note: cleanLabelString(context?.note ?? mark?.note ?? '', 96) || null,
    };

    this.recentClips = [record, ...this.recentClips.filter((c) => c.filePath !== filePath || nowMs - c.savedAtMs > 1500)].slice(
      0,
      MAX_RECENT_CLIPS,
    );
    this.activeHighlightMark = null;
    return record;
  }

  public async saveReplay(options?: {
    context?: ObsReplayClipContext;
    autoPlay?: boolean;
  }): Promise<ObsReplayActionResult> {
    if (!this.connected || !this.identified) {
      const conn = await this.connect();
      if (!conn.ok) return conn;
    }

    try {
      // Ensure Replay Buffer is running; if not, inform user clearly
      if (!this.replayBufferActive) {
        const statusRes = await this.sendRequest('GetReplayBufferStatus').catch(() => null);
        this.replayBufferActive = Boolean(statusRes?.outputActive);
      }
      if (!this.replayBufferActive) {
        const msg =
          'OBS Replay Buffer is not running. Enable Replay Buffer in OBS Settings → Output and click Start Buffer.';
        this.lastError = msg;
        this.emitStatus();
        return { ok: false, error: msg, status: this.getStatus() };
      }

      const savedEventPromise = this.waitForNextReplaySavedEvent();
      await this.sendRequest('SaveReplayBuffer');

      let savedPath = await savedEventPromise;
      if (!savedPath) {
        const lastReplayRes = await this.sendRequest('GetLastReplayBufferReplay').catch(() => null);
        if (lastReplayRes && typeof lastReplayRes.savedReplayPath === 'string' && lastReplayRes.savedReplayPath) {
          savedPath = lastReplayRes.savedReplayPath;
        }
      }

      if (!savedPath) {
        const msg = 'SaveReplayBuffer succeeded, but OBS did not report a saved file path yet.';
        this.lastError = null;
        this.emitStatus();
        return { ok: true, error: msg, clip: null, status: this.getStatus() };
      }

      const clip = this.recordSavedClip(savedPath, options?.context);
      this.lastError = null;
      this.emitStatus();

      const shouldAutoPlay = options?.autoPlay ?? this.config.autoSwitchToReplayScene;
      if (shouldAutoPlay) {
        return this.playClip(clip.id);
      }

      return { ok: true, clip, status: this.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save OBS Replay Buffer clip.';
      this.lastError = msg;
      this.emitStatus();
      return { ok: false, error: msg, status: this.getStatus() };
    }
  }

  public async playClip(clipId?: string): Promise<ObsReplayActionResult> {
    if (!this.connected || !this.identified) {
      const conn = await this.connect();
      if (!conn.ok) return conn;
    }

    const targetClip = clipId
      ? this.recentClips.find((c) => c.id === clipId) ?? null
      : this.recentClips[0] ?? null;

    if (!targetClip) {
      // Fallback: ask OBS directly for its last saved replay path
      const lastRes = await this.sendRequest('GetLastReplayBufferReplay').catch(() => null);
      const fallbackPath =
        lastRes && typeof lastRes.savedReplayPath === 'string' ? lastRes.savedReplayPath : '';
      if (!fallbackPath) {
        return {
          ok: false,
          error: 'No saved replay clip available yet. Save a replay clip first.',
          status: this.getStatus(),
        };
      }
      const recorded = this.recordSavedClip(fallbackPath);
      return this.playClip(recorded.id);
    }

    try {
      if (this.config.replayMediaSourceName) {
        await this.sendRequest('SetInputSettings', {
          inputName: this.config.replayMediaSourceName,
          inputSettings: {
            local_file: targetClip.filePath,
            is_local_file: true,
            restart_on_activate: true,
          },
          overlay: true,
        });
        await this.sendRequest('TriggerMediaInputAction', {
          inputName: this.config.replayMediaSourceName,
          mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART',
        }).catch(() => undefined);
      }

      if (this.config.replaySceneName) {
        if (this.currentProgramScene && this.currentProgramScene !== this.config.replaySceneName) {
          this.previousLiveScene = this.currentProgramScene;
        }
        await this.sendRequest('SetCurrentProgramScene', {
          sceneName: this.config.replaySceneName,
        });
        this.currentProgramScene = this.config.replaySceneName;

        this.clearAutoReturnTimer();
        if (this.config.autoReturnToLiveSceneSec > 0) {
          this.autoReturnTimer = setTimeout(() => {
            this.autoReturnTimer = null;
            void this.returnToLiveScene().catch(() => undefined);
          }, this.config.autoReturnToLiveSceneSec * 1000);
        }
      }

      if (!this.config.replayMediaSourceName && !this.config.replaySceneName) {
        return {
          ok: false,
          error:
            'Configure a Replay Media Source or Replay Scene in OBS Replay settings so StageX knows where to play the clip.',
          clip: targetClip,
          status: this.getStatus(),
        };
      }

      this.lastError = null;
      this.emitStatus();
      return { ok: true, clip: targetClip, status: this.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to play replay clip in OBS.';
      this.lastError = msg;
      this.emitStatus();
      return { ok: false, error: msg, clip: targetClip, status: this.getStatus() };
    }
  }

  public async returnToLiveScene(): Promise<ObsReplayActionResult> {
    this.clearAutoReturnTimer();
    if (!this.connected || !this.identified) {
      return { ok: false, error: 'OBS Studio WebSocket is not connected.', status: this.getStatus() };
    }
    const targetScene = this.config.liveSceneName || this.previousLiveScene;
    if (!targetScene) {
      return {
        ok: false,
        error: 'No Live Scene configured or recorded to return to.',
        status: this.getStatus(),
      };
    }
    try {
      await this.sendRequest('SetCurrentProgramScene', { sceneName: targetScene });
      this.currentProgramScene = targetScene;
      this.lastError = null;
      this.emitStatus();
      return { ok: true, status: this.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to switch back to Live Scene in OBS.';
      this.lastError = msg;
      this.emitStatus();
      return { ok: false, error: msg, status: this.getStatus() };
    }
  }

  public destroy(): void {
    this.manualDisconnect = true;
    this.clearReconnectTimer();
    this.clearAutoReturnTimer();
    this.closeSocketInternal(false);
  }
}
