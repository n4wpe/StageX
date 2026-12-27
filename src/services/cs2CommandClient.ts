export type KeypressStatus = 'not_needed_netcon' | 'not_needed_rcon' | 'failed';

export type CommandTransport = 'netcon' | 'rcon';

export type BridgeTransportMode = 'NETCON' | 'SERVER_RCON';

export type CommandBridgeTargetGame = 'AUTO' | 'CS2' | 'CSGO_LEGACY' | 'BOTH';

export const STAGEX_CSSHARP_RELAY_PLUGIN_SOURCE = `using CounterStrikeSharp.API;
using CounterStrikeSharp.API.Core;
using CounterStrikeSharp.API.Modules.Commands;
using CounterStrikeSharp.API.Modules.Utils;

namespace StageXObserverRelay;

public class StageXObserverRelayPlugin : BasePlugin
{
    public override string ModuleName => "StageX Observer Relay";
    public override string ModuleVersion => "1.0.0";

    public override void Load(bool hotReload)
    {
        AddCommand("stagex_obs", "Relay StageX Smart Observer command to spectator client", OnStageXObs);
    }

    private void OnStageXObs(CCSPlayerController? caller, CommandInfo command)
    {
        if (caller != null || command.ArgCount < 3) return;
        if (!ulong.TryParse(command.GetArg(1), out var targetSteamId)) return;

        var clientCmd = command.GetArg(2).Trim();
        if (string.IsNullOrEmpty(clientCmd)) return;

        foreach (var player in Utilities.GetPlayers())
        {
            if (player == null || !player.IsValid || player.IsBot) continue;
            if (player.SteamID != targetSteamId) continue;
            if (player.Team != CsTeam.Spectator) continue;
            player.ExecuteClientCommand(clientCmd);
            break;
        }
    }
}`;

export interface CommandExecutionRecord {
  id: string;
  timestampMs: number;
  cmd: string;
  source: string;
  ok?: boolean;
  transport?: CommandTransport;
  cfgPath: string;
  cfgPaths?: string[];
  written: boolean;
  keypressStatus: KeypressStatus;
  keypressDetail?: string;
  error?: string;
}

export interface Cs2CommandBridgeStatus {
  ready: boolean;
  transportMode?: BridgeTransportMode;
  platform: string;
  windowsBridgeConnected?: boolean;
  windowsBridgeMachineName?: string | null;
  windowsBridgeLastSeenMs?: number | null;
  targetGame?: CommandBridgeTargetGame;
  detectedGameSource?: 'CS2' | 'CSGO_LEGACY' | 'UNKNOWN';
  minDispatchIntervalMs: number;
  netconEnabled?: boolean;
  netconHost?: string;
  netconPort?: number;
  netconConnected?: boolean;
  netconLastSuccessAtMs?: number | null;
  netconLastError?: string | null;
  netconLastRxText?: string | null;
  netconLastRxAtMs?: number | null;
  rconHost?: string;
  rconPort?: number;
  rconPasswordConfigured?: boolean;
  rconRelayCommand?: string;
  observerSteamId?: string;
  detectedObserverSteamId?: string | null;
  rconConnected?: boolean;
  rconLastSuccessAtMs?: number | null;
  rconLastError?: string | null;
  rconLastRxText?: string | null;
  rconLastRxAtMs?: number | null;
  tokenRequired: boolean;
  lastCommand: CommandExecutionRecord | null;
  recentCommands: CommandExecutionRecord[];
}

export interface NetconTestResponse {
  ok: boolean;
  connected: boolean;
  host: string;
  port: number;
  detail: string;
  status?: Cs2CommandBridgeStatus;
  error?: string;
}

export type RconTestResponse = NetconTestResponse;

export interface Cs2CommandDispatchResult {
  ok: boolean;
  cmd: string;
  source: string;
  endpoint: string;
  timestampMs: number;
  transport?: CommandTransport;
  cfgPath?: string;
  cfgPaths?: string[];
  keypressStatus?: KeypressStatus;
  keypressDetail?: string;
  error?: string;
}

export function isLoopbackHostname(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    clean === 'localhost' ||
    clean === '::1' ||
    clean === '0.0.0.0' ||
    /^127(?:\.\d{1,3}){3}$/.test(clean)
  );
}

export function isPrivateLanHostname(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean || isLoopbackHostname(clean)) return false;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (
    clean.endsWith('.local') ||
    clean.endsWith('.lan') ||
    clean.endsWith('.home') ||
    clean.endsWith('.internal')
  ) {
    return true;
  }

  // Single-label local network hostnames (e.g. "gaming-pc")
  return !clean.includes('.') && /^[a-z0-9-]+$/.test(clean);
}

/**
 * Resolves the active POST /command endpoint URL.
 * If the operator enters a custom URL (e.g. `http://localhost:3000/command` when running a
 * local bridge alongside a hosted cloud UI), validate its scheme and use it directly;
 * however, if the browser itself is running on a LAN address (e.g. Mobile Copilot opened on
 * a phone at `http://192.168.x.x:3000/copilot`) and a synced desktop override points to
 * `localhost`/`127.0.0.1`, rewrite it to the active LAN server origin so the phone reaches
 * the StageX PC server instead of its own loopback interface.
 */
export function resolveCommandEndpointUrl(
  overrideUrl?: string,
  currentLocation?: { origin?: string; hostname?: string } | null,
): string {
  const loc =
    currentLocation !== undefined
      ? currentLocation
      : typeof window !== 'undefined'
        ? window.location
        : null;
  const currentOrigin = loc?.origin ? loc.origin.replace(/\/+$/, '') : '';
  const currentHostname = loc?.hostname ?? '';

  const raw = (overrideUrl || '').trim();
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        if (!parsed.pathname || parsed.pathname === '/') {
          parsed.pathname = '/command';
        }
        if (
          currentOrigin &&
          isLoopbackHostname(parsed.hostname) &&
          isPrivateLanHostname(currentHostname)
        ) {
          return `${currentOrigin}${parsed.pathname}${parsed.search}`;
        }
        return parsed.toString();
      }
    } catch {
      // Fall through to origin default
    }
  }
  if (currentOrigin) {
    return `${currentOrigin}/command`;
  }
  return 'http://localhost:3000/command';
}

export function resolveCommandApiOrigin(
  commandEndpointUrl?: string,
  currentLocation?: { origin?: string; hostname?: string } | null,
): string {
  const endpoint = resolveCommandEndpointUrl(commandEndpointUrl, currentLocation);
  try {
    return new URL(endpoint).origin;
  } catch {
    const loc =
      currentLocation !== undefined
        ? currentLocation
        : typeof window !== 'undefined'
          ? window.location
          : null;
    return loc?.origin ? loc.origin.replace(/\/+$/, '') : 'http://localhost:3000';
  }
}

const BRIDGE_COMMAND_TIMEOUT_MS = 12000;
const BRIDGE_STATUS_TIMEOUT_MS = 4000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Command bridge request timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function postCs2ConsoleCommand(
  cmd: string,
  options?: {
    endpointUrl?: string;
    source?: string;
    token?: string;
  },
): Promise<Cs2CommandDispatchResult> {
  const endpoint = resolveCommandEndpointUrl(options?.endpointUrl);
  const source = options?.source || 'manual';
  const timestampMs = Date.now();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }

  try {
    const response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ cmd, source }),
      },
      BRIDGE_COMMAND_TIMEOUT_MS,
    );
    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
      cmd?: string;
      transport?: CommandTransport;
      cfgPath?: string;
      cfgPaths?: string[];
      keypressStatus?: KeypressStatus;
      keypressDetail?: string;
      error?: string;
    } | null;

    if (!response.ok || !data?.ok) {
      return {
        ok: false,
        cmd,
        source,
        endpoint,
        timestampMs,
        error: data?.error || `HTTP ${response.status} from ${endpoint}`,
      };
    }

    return {
      ok: true,
      cmd: data.cmd ?? cmd,
      source,
      endpoint,
      timestampMs,
      transport: data.transport,
      cfgPath: data.cfgPath,
      cfgPaths: Array.isArray(data.cfgPaths) ? data.cfgPaths : undefined,
      keypressStatus: data.keypressStatus,
      keypressDetail: data.keypressDetail,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error reaching local command bridge';
    return {
      ok: false,
      cmd,
      source,
      endpoint,
      timestampMs,
      error: message,
    };
  }
}

export async function postCs2ConsoleCommandBatch(
  commands: ReadonlyArray<string>,
  options?: {
    endpointUrl?: string;
    source?: string;
    token?: string;
  },
): Promise<Cs2CommandDispatchResult> {
  const cleanCommands = commands.map((c) => c.trim()).filter((c) => c.length > 0);
  const source = options?.source || 'manual';
  const timestampMs = Date.now();
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const endpoint = `${origin}/api/command/batch`;
  const displayCmd = cleanCommands.join('; ');

  if (cleanCommands.length === 0) {
    return {
      ok: false,
      cmd: '',
      source,
      endpoint,
      timestampMs,
      error: 'No commands provided.',
    };
  }

  if (cleanCommands.length === 1) {
    return postCs2ConsoleCommand(cleanCommands[0], options);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }

  try {
    const response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ commands: cleanCommands, source }),
      },
      BRIDGE_COMMAND_TIMEOUT_MS,
    );

    // Graceful fallback if talking to an older bridge server without /api/command/batch
    if (response.status === 404) {
      let lastRes: Cs2CommandDispatchResult = {
        ok: false,
        cmd: displayCmd,
        source,
        endpoint,
        timestampMs,
        error: 'Batch endpoint unavailable',
      };
      for (const item of cleanCommands) {
        lastRes = await postCs2ConsoleCommand(item, options);
        if (!lastRes.ok) return lastRes;
      }
      return lastRes;
    }

    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
      cmd?: string;
      transport?: CommandTransport;
      cfgPath?: string;
      cfgPaths?: string[];
      keypressStatus?: KeypressStatus;
      keypressDetail?: string;
      error?: string;
    } | null;

    if (!response.ok || !data?.ok) {
      return {
        ok: false,
        cmd: displayCmd,
        source,
        endpoint,
        timestampMs,
        error: data?.error || `HTTP ${response.status} from ${endpoint}`,
      };
    }

    return {
      ok: true,
      cmd: data.cmd ?? displayCmd,
      source,
      endpoint,
      timestampMs,
      transport: data.transport,
      cfgPath: data.cfgPath,
      cfgPaths: Array.isArray(data.cfgPaths) ? data.cfgPaths : undefined,
      keypressStatus: data.keypressStatus,
      keypressDetail: data.keypressDetail,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error reaching local command bridge';
    return {
      ok: false,
      cmd: displayCmd,
      source,
      endpoint,
      timestampMs,
      error: message,
    };
  }
}

export async function fetchCommandBridgeStatus(
  commandEndpointUrl?: string,
): Promise<Cs2CommandBridgeStatus | null> {
  const origin = resolveCommandApiOrigin(commandEndpointUrl);
  try {
    const res = await fetchWithTimeout(
      `${origin}/api/command/status`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      BRIDGE_STATUS_TIMEOUT_MS,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Cs2CommandBridgeStatus;
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

export interface CommandBridgeConfigPatch {
  transportMode?: BridgeTransportMode;
  targetGame?: CommandBridgeTargetGame;
  minDispatchIntervalMs?: number;
  netconPort?: number;
  rconHost?: string;
  rconPort?: number;
  rconPassword?: string;
  clearRconPassword?: boolean;
  rconRelayCommand?: string;
  observerSteamId?: string;
}

export async function updateCommandBridgeConfig(
  patch: CommandBridgeConfigPatch,
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<{ ok: boolean; status?: Cs2CommandBridgeStatus; error?: string }> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }
  try {
    const res = await fetchWithTimeout(
      `${origin}/api/command/config`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(patch),
      },
      BRIDGE_COMMAND_TIMEOUT_MS,
    );
    const data = (await res.json().catch(() => null)) as
      | (Cs2CommandBridgeStatus & { ok?: boolean; error?: string })
      | null;
    if (!res.ok || !data) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, status: data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update bridge config',
    };
  }
}

export async function testNetconBridgeConnection(options?: {
  endpointUrl?: string;
  token?: string;
}): Promise<NetconTestResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }
  try {
    const res = await fetchWithTimeout(
      `${origin}/api/command/netcon-test`,
      {
        method: 'POST',
        headers,
      },
      BRIDGE_COMMAND_TIMEOUT_MS,
    );
    const data = (await res.json().catch(() => null)) as NetconTestResponse | null;
    if (!res.ok || !data) {
      return {
        ok: false,
        connected: false,
        host: '127.0.0.1',
        port: 2121,
        detail: data?.error || `HTTP ${res.status} testing NetCon connection`,
        error: data?.error,
      };
    }
    return data;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach StageX bridge server';
    return {
      ok: false,
      connected: false,
      host: '127.0.0.1',
      port: 2121,
      detail: msg,
      error: msg,
    };
  }
}

export async function testRconBridgeConnection(options?: {
  endpointUrl?: string;
  token?: string;
}): Promise<RconTestResponse> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }
  try {
    const res = await fetchWithTimeout(
      `${origin}/api/command/rcon-test`,
      {
        method: 'POST',
        headers,
      },
      BRIDGE_COMMAND_TIMEOUT_MS,
    );
    const data = (await res.json().catch(() => null)) as RconTestResponse | null;
    if (!res.ok || !data) {
      return {
        ok: false,
        connected: false,
        host: '127.0.0.1',
        port: 27015,
        detail: data?.error || `HTTP ${res.status} testing Source RCON connection`,
        error: data?.error,
      };
    }
    return data;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach StageX bridge server';
    return {
      ok: false,
      connected: false,
      host: '127.0.0.1',
      port: 27015,
      detail: msg,
      error: msg,
    };
  }
}

export type DirectoryPickTargetKind = 'cs2' | 'csgo' | 'generic';

export interface DirectoryEntry {
  name: string;
  path: string;
  isCfgFolder: boolean;
}

export interface DirectoryQuickLink {
  label: string;
  path: string;
  exists: boolean;
  kind: 'cs2' | 'csgo' | 'steam' | 'home';
}

export interface DirectoryBrowseResult {
  ok: boolean;
  platform: string;
  currentPath: string;
  parentPath: string | null;
  roots: Array<{ label: string; path: string }>;
  quickLinks: DirectoryQuickLink[];
  directories: DirectoryEntry[];
  nativeDialogSupported: boolean;
  error?: string;
}

export interface NativeDirectoryPickResult {
  ok: boolean;
  cancelled?: boolean;
  unsupported?: boolean;
  path: string | null;
  error?: string;
}

export async function browseServerDirectories(
  dir?: string,
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<DirectoryBrowseResult> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options?.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }
  const query = dir && dir.trim() ? `?dir=${encodeURIComponent(dir.trim())}` : '';
  try {
    const res = await fetch(`${origin}/api/system/browse-directories${query}`, {
      method: 'GET',
      headers,
    });
    const data = (await res.json().catch(() => null)) as DirectoryBrowseResult | null;
    if (!res.ok || !data) {
      return {
        ok: false,
        platform: 'unknown',
        currentPath: dir || '',
        parentPath: null,
        roots: [],
        quickLinks: [],
        directories: [],
        nativeDialogSupported: false,
        error: data?.error || `HTTP ${res.status} while browsing directories`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      platform: 'unknown',
      currentPath: dir || '',
      parentPath: null,
      roots: [],
      quickLinks: [],
      directories: [],
      nativeDialogSupported: false,
      error: err instanceof Error ? err.message : 'Unable to reach local server for folder browsing',
    };
  }
}

export async function pickNativeServerDirectory(
  targetKind: DirectoryPickTargetKind,
  initialDir?: string,
  options?: {
    endpointUrl?: string;
    token?: string;
  },
): Promise<NativeDirectoryPickResult> {
  const origin = resolveCommandApiOrigin(options?.endpointUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }
  try {
    const res = await fetch(`${origin}/api/system/pick-directory`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        targetKind,
        initialDir: initialDir?.trim() || undefined,
      }),
    });
    const data = (await res.json().catch(() => null)) as NativeDirectoryPickResult | null;
    if (!res.ok || !data) {
      return {
        ok: false,
        path: null,
        error: data?.error || `HTTP ${res.status} while opening OS folder picker`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      path: null,
      error: err instanceof Error ? err.message : 'Unable to reach local server for OS folder picker',
    };
  }
}

