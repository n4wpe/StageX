/**
 * StageX Zero-Keybind CS2 & CS:GO Legacy Command Bridge (`POST /command`)
 * ------------------------------------------------------------------------
 * Dispatches validated spectator/observer/demo commands directly in the background
 * with ZERO simulated keybinds and ZERO window-focus requirements via:
 *   1. `NETCON`      — Local Source NetCon TCP (`-netconport 2121` on `127.0.0.1`)
 *                      Works natively on CS:GO Legacy, CS2 on Linux, and CS2 on
 *                      Windows when launched with `-tools -netconport 2121` (demos/LAN).
 *   2. `SERVER_RCON` — Valve Source RCON TCP (`rconHost:rconPort`) dispatching to a
 *                      lightweight CounterStrikeSharp server relay (`stagex_obs`),
 *                      allowing VAC-enabled stock Windows CS2 observing in the
 *                      background with zero `-tools` and zero simulated keybinds.
 *
 * Security guarantees:
 *  - Strict CS2/CS:GO console command allowlist (blocks `quit`, `exec`, `bind`, `rcon`, etc.)
 *  - NetCon host locked strictly to loopback (`127.0.0.1`) to prevent SSRF
 *  - RCON password is write-only on the server and NEVER echoed back in status responses
 *  - Strict input validation: no newlines, control characters, shell metacharacters, or unbalanced quotes
 *  - Optional shared token check via `process.env.CS2_COMMAND_TOKEN`
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  ALLOWED_NETCON_COMMANDS,
  CS_CONSOLE_COMMAND_MAP,
} from '../src/utils/csConsoleCommands';

export type KeypressStatus = 'not_needed_netcon' | 'not_needed_rcon' | 'failed';
export type CommandTransport = 'netcon' | 'rcon';
export type BridgeTransportMode = 'NETCON' | 'SERVER_RCON';
export type CommandBridgeTargetGame = 'AUTO' | 'CS2' | 'CSGO_LEGACY' | 'BOTH';
export type DetectedGameSource = 'CS2' | 'CSGO_LEGACY' | 'UNKNOWN';

export const NETCON_LOOPBACK_HOST = '127.0.0.1' as const;
export const DEFAULT_NETCON_PORT = 2121;
export const DEFAULT_NETCON_TIMEOUT_MS = 1200;
export const DEFAULT_NETCON_INTER_COMMAND_DELAY_MS = 35;
export const DEFAULT_RCON_HOST = '127.0.0.1';
export const DEFAULT_RCON_PORT = 27015;
export const DEFAULT_RCON_RELAY_COMMAND = 'stagex_obs';
export const DEFAULT_RCON_TIMEOUT_MS = 1200;

export const SERVERDATA_RESPONSE_VALUE = 0;
export const SERVERDATA_EXECCOMMAND = 2;
export const SERVERDATA_AUTH_RESPONSE = 2;
export const SERVERDATA_AUTH = 3;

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
        // Only allow execution from server console / RCON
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
}
`;

export interface CommandBridgeConfig {
  transportMode: BridgeTransportMode;
  targetGame: CommandBridgeTargetGame;
  minDispatchIntervalMs: number;
  netconPort: number;
  rconHost: string;
  rconPort: number;
  rconPassword: string;
  rconRelayCommand: string;
  observerSteamId: string;
}

export interface CommandExecutionRecord {
  id: string;
  timestampMs: number;
  cmd: string;
  source: string;
  ok: boolean;
  transport: CommandTransport;
  cfgPath: string;
  cfgPaths: string[];
  written: boolean;
  keypressStatus: KeypressStatus;
  keypressDetail?: string;
  error?: string;
}

export interface CommandExecutionResult {
  ok: boolean;
  cmd?: string;
  transport?: CommandTransport;
  cfgPath?: string;
  cfgPaths?: string[];
  written?: boolean;
  keypressStatus?: KeypressStatus;
  keypressDetail?: string;
  error?: string;
  record?: CommandExecutionRecord;
}

export interface RemoteNetconRelay {
  isConnected: () => boolean;
  getMeta: () => {
    connected: boolean;
    machineName: string | null;
    lastSeenMs: number | null;
    netconConnected: boolean;
    netconPort: number | null;
    netconLastError: string | null;
  };
  testNetcon: (port: number) => Promise<{ ok: boolean; connected: boolean; port: number; detail?: string; error?: string }>;
  sendCommands: (port: number, commands: string[]) => Promise<{ ok: boolean; port: number; error?: string }>;
}

export interface CommandBridgeStatus {
  ready: boolean;
  transportMode: BridgeTransportMode;
  platform: NodeJS.Platform;
  windowsBridgeConnected?: boolean;
  windowsBridgeMachineName?: string | null;
  windowsBridgeLastSeenMs?: number | null;
  targetGame: CommandBridgeTargetGame;
  detectedGameSource: DetectedGameSource;
  minDispatchIntervalMs: number;
  netconEnabled: boolean;
  netconHost: typeof NETCON_LOOPBACK_HOST;
  netconPort: number;
  netconConnected: boolean;
  netconLastSuccessAtMs: number | null;
  netconLastError: string | null;
  netconLastRxText: string | null;
  netconLastRxAtMs: number | null;
  rconHost: string;
  rconPort: number;
  rconPasswordConfigured: boolean;
  rconRelayCommand: string;
  observerSteamId: string;
  detectedObserverSteamId: string | null;
  rconConnected: boolean;
  rconLastSuccessAtMs: number | null;
  rconLastError: string | null;
  rconLastRxText: string | null;
  rconLastRxAtMs: number | null;
  tokenRequired: boolean;
  lastCommand: CommandExecutionRecord | null;
  recentCommands: CommandExecutionRecord[];
}

export interface NetconTestResult {
  ok: boolean;
  connected: boolean;
  host: string;
  port: number;
  detail: string;
  status: CommandBridgeStatus;
}

export interface RconTestResult {
  ok: boolean;
  connected: boolean;
  host: string;
  port: number;
  detail: string;
  status: CommandBridgeStatus;
}

const MAX_COMMAND_LENGTH = 512;
const MAX_SUBCOMMANDS = 8;
const MAX_LOG_ENTRIES = 40;
const STATUS_PROBE_COOLDOWN_MS = 1500;
const STATUS_PROBE_TIMEOUT_MS = 500;

/**
 * Strict allowlist of safe CS2 & CS:GO spectator, camera, replay, and broadcast HUD commands.
 * Any command outside this set is rejected before touching NetCon or RCON sockets.
 */
const ALLOWED_CS2_COMMANDS: ReadonlySet<string> = ALLOWED_NETCON_COMMANDS;

// Safe printable characters for console command arguments (no control chars, backticks, $, |, >, <, &).
// Backslashes are allowed so Windows demo paths (e.g. D:\folder\match.dem) work cleanly and are
// normalized to forward slashes for playdemo/record. Semicolons are allowed only when preserved
// inside double quotes by splitNetconCommandLines().
const SAFE_SUBCOMMAND_REGEX = /^[a-zA-Z0-9_.\-\s"';:/\\+\[\]()]+$/;

function normalizeSafeDemoPathArg(
  rawArg: string,
  commandName: 'playdemo' | 'record',
): { ok: true; arg: string } | { ok: false; error: string } {
  const unquoted =
    rawArg.startsWith('"') && rawArg.endsWith('"') && rawArg.length >= 2
      ? rawArg.slice(1, -1).trim()
      : rawArg.trim();

  if (!unquoted) {
    return { ok: false, error: `${commandName} requires a demo file name or path.` };
  }
  if (/["`;\r\n\t`$<>|&]/.test(unquoted)) {
    return { ok: false, error: `${commandName} path contains unsupported characters.` };
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(unquoted)) {
    return { ok: false, error: `${commandName} only supports local demo paths, not URLs.` };
  }
  if (/^(\\\\|\/\/)/.test(unquoted)) {
    return { ok: false, error: `${commandName} does not support network UNC paths.` };
  }
  if (/(^|[\\/])\.\.([\\/]|$)/.test(unquoted)) {
    return { ok: false, error: `${commandName} path cannot contain parent-directory traversal (..).` };
  }

  // Normalize Windows backslashes to forward slashes so both CS:GO (Source 1)
  // and CS2 (Source 2) parse the path without backslash-escape issues.
  const normalized = unquoted.replace(/\\/g, '/');
  return {
    ok: true,
    arg: /\s/.test(normalized) ? `"${normalized}"` : normalized,
  };
}

const DEFAULT_WINDOWS_CS2_CFG_CANDIDATES = [
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg',
  'C:\\Program Files\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg',
  'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg',
  'E:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg',
  'F:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg',
];

const DEFAULT_WINDOWS_CSGO_CFG_CANDIDATES = [
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\csgo legacy\\csgo\\cfg',
  'C:\\Program Files\\Steam\\steamapps\\common\\csgo legacy\\csgo\\cfg',
  'D:\\SteamLibrary\\steamapps\\common\\csgo legacy\\csgo\\cfg',
  'E:\\SteamLibrary\\steamapps\\common\\csgo legacy\\csgo\\cfg',
  'F:\\SteamLibrary\\steamapps\\common\\csgo legacy\\csgo\\cfg',
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\csgo\\cfg',
  'C:\\Program Files\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\csgo\\cfg',
  'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\csgo\\cfg',
  'E:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\csgo\\cfg',
  'F:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\csgo\\cfg',
];

export function sanitizeCs2Command(
  rawCmd: unknown,
): { ok: true; cmd: string } | { ok: false; error: string } {
  if (typeof rawCmd !== 'string') {
    return { ok: false, error: 'Command payload "cmd" must be a non-empty string.' };
  }

  const trimmed = rawCmd.trim();
  if (!trimmed) {
    return { ok: false, error: 'Command payload "cmd" cannot be empty.' };
  }
  if (trimmed.length > MAX_COMMAND_LENGTH) {
    return {
      ok: false,
      error: `Command exceeds maximum length of ${MAX_COMMAND_LENGTH} characters.`,
    };
  }
  if (/[\r\n\0\t]/.test(trimmed)) {
    return { ok: false, error: 'Command cannot contain newlines or control characters.' };
  }

  const rawParts = splitNetconCommandLines(trimmed);

  if (rawParts.length === 0) {
    return { ok: false, error: 'Command cannot be empty.' };
  }
  if (rawParts.length > MAX_SUBCOMMANDS) {
    return {
      ok: false,
      error: `At most ${MAX_SUBCOMMANDS} semicolon-separated commands are allowed per request.`,
    };
  }

  const normalizedParts: string[] = [];

  for (const part of rawParts) {
    if (!SAFE_SUBCOMMAND_REGEX.test(part)) {
      return {
        ok: false,
        error: `Command contains unsupported characters: "${part}"`,
      };
    }

    // Check balanced double quotes
    const quoteCount = (part.match(/"/g) || []).length;
    if (quoteCount % 2 !== 0) {
      return { ok: false, error: `Command has unbalanced quotes: "${part}"` };
    }

    const firstSpace = part.indexOf(' ');
    const commandName = (firstSpace === -1 ? part : part.slice(0, firstSpace)).toLowerCase();
    const argsStr = firstSpace === -1 ? '' : part.slice(firstSpace + 1).trim();

    if (!ALLOWED_CS2_COMMANDS.has(commandName)) {
      const catalogEntry = CS_CONSOLE_COMMAND_MAP.get(commandName);
      if (catalogEntry && !catalogEntry.allowedInNetcon) {
        return {
          ok: false,
          error: `Command "${commandName}" is blocked in StageX NetCon for safety (${catalogEntry.compat === 'CSGO_ONLY' ? 'CS:GO' : catalogEntry.compat === 'CS2_ONLY' ? 'CS2' : 'CS:GO & CS2'} ${catalogEntry.category.toLowerCase()}).`,
        };
      }
      return {
        ok: false,
        error: `Command "${commandName}" is not in the CS2/CS:GO observer/HUD allowlist.`,
      };
    }

    let normalizedArgs = argsStr;

    // Extra argument sanity checks on key spectator/demo commands
    if (commandName === 'spec_player') {
      const isIntegerSlot = /^\d+$/.test(argsStr);
      if (isIntegerSlot) {
        const slot = Number(argsStr);
        if (!Number.isInteger(slot) || slot < 1 || slot > 64) {
          return {
            ok: false,
            error: 'spec_player requires a 1-indexed integer slot (1-64, never 0/worldspawn) or a quoted player name.',
          };
        }
      } else if (argsStr.startsWith('"') && argsStr.endsWith('"') && argsStr.length >= 3) {
        const unquoted = argsStr.slice(1, -1).trim();
        if (!unquoted || unquoted.length > 64 || /[";\\\r\n\t`$<>|]/.test(unquoted)) {
          return {
            ok: false,
            error: 'spec_player quoted player name must be non-empty without quotes, backslashes, semicolons, or control characters.',
          };
        }
        normalizedArgs = `"${unquoted}"`;
      } else {
        return {
          ok: false,
          error: 'spec_player requires a 1-indexed integer slot (1-64, never 0/worldspawn) or a quoted player name.',
        };
      }
    } else if (commandName === 'spec_player_by_accountid') {
      const accountId = Number(argsStr);
      if (!Number.isInteger(accountId) || accountId < 0 || accountId > 4294967295) {
        return {
          ok: false,
          error: 'spec_player_by_accountid requires a valid 32-bit Steam AccountID integer.',
        };
      }
    } else if (commandName === 'spec_player_by_name') {
      const unquoted =
        argsStr.startsWith('"') && argsStr.endsWith('"') && argsStr.length >= 2
          ? argsStr.slice(1, -1).trim()
          : argsStr.trim();
      if (!unquoted || unquoted.length > 64 || /[";\r\n\t`$<>|]/.test(unquoted)) {
        return {
          ok: false,
          error: 'spec_player_by_name requires a non-empty player name without quotes or control characters.',
        };
      }
    } else if (commandName === 'spec_mode') {
      const mode = Number(argsStr);
      if (!Number.isInteger(mode) || mode < 0 || mode > 7) {
        return { ok: false, error: 'spec_mode requires an integer mode between 0 and 7.' };
      }
    } else if (commandName === 'demo_timescale') {
      const scale = Number(argsStr);
      if (!Number.isFinite(scale) || scale < 0.05 || scale > 8) {
        return { ok: false, error: 'demo_timescale requires a number between 0.05 and 8.' };
      }
    } else if (commandName === 'demo_gototick') {
      const tick = Number(argsStr);
      if (!Number.isInteger(tick) || tick < 0) {
        return { ok: false, error: 'demo_gototick requires a non-negative integer tick.' };
      }
    } else if (commandName === 'demo_goto') {
      const tokens = argsStr.split(/\s+/).filter(Boolean);
      const tickToken = tokens[0] ?? '';
      const validTick = /^[+-]?\d+$/.test(tickToken);
      const validExtras = tokens
        .slice(1)
        .every((tok) => /^(0|1|relative|pause)$/i.test(tok));
      if (!validTick || tokens.length > 3 || !validExtras) {
        return {
          ok: false,
          error: 'demo_goto requires a tick integer (optional relative/pause flag).',
        };
      }
    } else if (commandName === 'playdemo' || commandName === 'record') {
      const pathCheck = normalizeSafeDemoPathArg(argsStr, commandName);
      if (!pathCheck.ok) {
        return pathCheck;
      }
      normalizedArgs = pathCheck.arg;
    } else if (commandName === 'spec_goto') {
      const nums = argsStr.split(/\s+/).filter(Boolean).map(Number);
      if (nums.length < 3 || nums.length > 5 || nums.some((n) => !Number.isFinite(n))) {
        return {
          ok: false,
          error: 'spec_goto requires 3 to 5 numeric coordinates (x y z [pitch yaw]).',
        };
      }
    } else if (commandName === 'apply_crosshair_code') {
      if (!/^[a-zA-Z0-9_-]{8,80}$/.test(argsStr)) {
        return {
          ok: false,
          error: 'apply_crosshair_code requires a valid CSGO-/CS2 crosshair share code.',
        };
      }
    } else if (
      commandName === 'viewmodel_fov' ||
      commandName === 'viewmodel_offset_x' ||
      commandName === 'viewmodel_offset_y' ||
      commandName === 'viewmodel_offset_z'
    ) {
      const val = Number(argsStr);
      if (!argsStr || !Number.isFinite(val) || val < -10 || val > 100) {
        return {
          ok: false,
          error: `${commandName} requires a finite numeric value.`,
        };
      }
    }

    normalizedParts.push(normalizedArgs ? `${commandName} ${normalizedArgs}` : commandName);
  }

  if (
    normalizedParts.length > 1 &&
    normalizedParts.some((part) => {
      const cmd = part.split(/\s+/)[0].toLowerCase();
      return cmd === 'spec_player' || cmd === 'spec_player_by_name';
    })
  ) {
    return {
      ok: false,
      error: 'spec_player and spec_player_by_name must be dispatched as a single command at a time.',
    };
  }

  return { ok: true, cmd: normalizedParts.join('; ') };
}

function isExistingDirectory(dirPath: string): boolean {
  const trimmed = dirPath.trim();
  if (!trimmed) return false;
  try {
    const resolved = path.resolve(trimmed);
    return fs.existsSync(resolved) && fs.statSync(resolved).isDirectory();
  } catch {
    return false;
  }
}

export function detectLocalCs2CfgDir(): string {
  if (process.platform !== 'win32') return '';
  for (const candidate of DEFAULT_WINDOWS_CS2_CFG_CANDIDATES) {
    if (isExistingDirectory(candidate)) return candidate;
  }
  return '';
}

export function detectLocalCsgoCfgDir(): string {
  if (process.platform !== 'win32') return '';
  for (const candidate of DEFAULT_WINDOWS_CSGO_CFG_CANDIDATES) {
    if (isExistingDirectory(candidate)) return candidate;
  }
  return '';
}

export interface Cs2CommandBridgeOptions {
  dataDir: string;
  envCfgDir?: string;
  envCsgoCfgDir?: string;
  commandToken?: string;
  netconTimeoutMs?: number;
  netconInterCommandDelayMs?: number;
  rconTimeoutMs?: number;
}

function normalizeTargetGame(raw: unknown): CommandBridgeTargetGame {
  if (raw === 'CS2' || raw === 'CSGO_LEGACY' || raw === 'AUTO') {
    return raw;
  }
  if (raw === 'BOTH') return 'AUTO';
  return 'AUTO';
}

export function normalizeTransportMode(raw: unknown): BridgeTransportMode {
  return raw === 'SERVER_RCON' ? 'SERVER_RCON' : 'NETCON';
}

export function normalizeNetconPort(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const rounded = Math.round(raw);
  if (rounded < 1 || rounded > 65535) return null;
  return rounded;
}

export function normalizeRconHost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return null;
  if (!/^[a-zA-Z0-9._:-]+$/.test(trimmed)) return null;
  return trimmed;
}

export function normalizeRconRelayCommand(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_]{1,48}$/.test(trimmed)) return null;
  return trimmed;
}

export function normalizeObserverSteamId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  if (/^\d{17}$/.test(trimmed)) return trimmed;
  return null;
}

/**
 * Splits a sanitized compound command (`cmd1; cmd2`) on unquoted semicolons so
 * Source 1 & Source 2 consoles execute each statement cleanly.
 */
export function splitNetconCommandLines(safeCmd: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < safeCmd.length; i += 1) {
    const ch = safeCmd[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === ';' && !inQuotes) {
      const trimmed = current.trim();
      if (trimmed) parts.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail) parts.push(tail);
  return parts;
}

/**
 * Formats a sanitized client subcommand for execution via the CounterStrikeSharp
 * StageX Observer Relay command (`stagex_obs <steamId64> "<clientCmd>"`).
 */
export function formatRconRelayLine(
  relayCommand: string,
  observerSteamId: string,
  subcommand: string,
): string {
  // Replace internal quotes cleanly for CounterStrikeSharp single-quoted or spaced argument
  const cleanSub = subcommand.replace(/"/g, "'");
  return `${relayCommand} ${observerSteamId} "${cleanSub}"`;
}

export interface SourceRconPacket {
  id: number;
  type: number;
  body: string;
}

export function encodeSourceRconPacket(id: number, type: number, body: string): Buffer {
  const bodyBuf = Buffer.from(body, 'utf8');
  // Packet length = 4 (id) + 4 (type) + bodyLen + 2 (null terminators)
  const packetLen = 4 + 4 + bodyBuf.length + 2;
  const frame = Buffer.allocUnsafe(4 + packetLen);
  frame.writeInt32LE(packetLen, 0);
  frame.writeInt32LE(id, 4);
  frame.writeInt32LE(type, 8);
  bodyBuf.copy(frame, 12);
  frame[12 + bodyBuf.length] = 0;
  frame[13 + bodyBuf.length] = 0;
  return frame;
}

export function decodeSourceRconPackets(buffer: Buffer): {
  packets: SourceRconPacket[];
  remainder: Buffer;
} {
  const packets: SourceRconPacket[] = [];
  let offset = 0;

  while (offset + 4 <= buffer.length) {
    const packetLen = buffer.readInt32LE(offset);
    if (packetLen < 10 || packetLen > 65536) {
      throw new Error(`Invalid Source RCON packet length: ${packetLen}`);
    }
    const totalBytes = 4 + packetLen;
    if (offset + totalBytes > buffer.length) {
      break;
    }
    const id = buffer.readInt32LE(offset + 4);
    const type = buffer.readInt32LE(offset + 8);
    const bodyEnd = offset + totalBytes - 2;
    const body = buffer.toString('utf8', offset + 12, Math.max(offset + 12, bodyEnd));
    packets.push({ id, type, body });
    offset += totalBytes;
  }

  return {
    packets,
    remainder: offset < buffer.length ? Buffer.from(buffer.subarray(offset)) : Buffer.alloc(0),
  };
}

export function buildNetconUnreachableHint(
  port: number,
  detailError: string,
  activeGameSource: DetectedGameSource,
  options?: { windowsBridgeConnected?: boolean },
): string {
  if (process.platform !== 'win32' && !options?.windowsBridgeConnected) {
    return (
      `StageX is hosted on a remote ${process.platform} server, so it cannot reach 127.0.0.1:${port} on your PC directly. ` +
      `Run StageX locally via launch.bat on Windows (with -tools -netconport ${port} or HLAE), or switch Transport to Server RCON in Settings.`
    );
  }
  if (activeGameSource === 'CS2' && (process.platform === 'win32' || options?.windowsBridgeConnected)) {
    return (
      `NetCon TCP ${NETCON_LOOPBACK_HOST}:${port} unreachable (${detailError}). ` +
      `Windows CS2 fails to open -netconport alone (Valve WSAStartup bug): for offline demos/LAN use ` +
      `"-tools -netconport ${port}" or launch via HLAE, or switch Transport to Server RCON for VAC-secured servers.`
    );
  }
  return `NetCon TCP ${NETCON_LOOPBACK_HOST}:${port} unreachable — launch CS2 or CS:GO Legacy with -netconport ${port} (${detailError})`;
}

export class Cs2CommandBridge {
  private readonly dataDir: string;
  private readonly configFilePath: string;
  private readonly commandToken: string;
  private readonly netconTimeoutMs: number;
  private readonly netconInterCommandDelayMs: number;
  private readonly rconTimeoutMs: number;
  private config: CommandBridgeConfig;
  private recentCommands: CommandExecutionRecord[] = [];
  private lastDispatchAtMs = 0;
  private executionQueue: Promise<void> = Promise.resolve();

  private netconSocket: net.Socket | null = null;
  private netconSocketPort: number | null = null;
  private netconConnectInFlight: {
    port: number;
    socket: net.Socket;
    promise: Promise<net.Socket>;
  } | null = null;
  private netconLastSuccessAtMs: number | null = null;
  private netconLastError: string | null = null;
  private netconLastRxText: string | null = null;
  private netconLastRxAtMs: number | null = null;
  private netconRxRemainder = '';
  private lastAutoProbeAtMs = 0;

  private rconLastSuccessAtMs: number | null = null;
  private rconLastError: string | null = null;
  private rconLastRxText: string | null = null;
  private rconLastRxAtMs: number | null = null;
  private lastKnownObserverSteamId: string | null = null;
  private rconRequestCounter = 100;
  private netconLineListeners = new Set<(line: string) => void>();
  private netconConnectListeners = new Set<() => void>();

  private pendingStartupCommands: string[] = [];
  private startupReapplyCommands: string[] = [];
  private pendingStartupTargetGame: DetectedGameSource = 'UNKNOWN';
  private pendingStartupExpiresAtMs = 0;
  private pendingStartupPostGsiReapply = false;
  private startupFlushInFlight = false;
  private startupPollTimer: ReturnType<typeof setInterval> | null = null;
  private remoteNetconRelay: RemoteNetconRelay | null = null;

  public setRemoteNetconRelay(relay: RemoteNetconRelay | null): void {
    this.remoteNetconRelay = relay;
  }

  private shouldUseRemoteNetconRelay(): boolean {
    return process.platform !== 'win32' && Boolean(this.remoteNetconRelay?.isConnected());
  }

  constructor(options: Cs2CommandBridgeOptions) {
    this.dataDir = path.resolve(options.dataDir);
    this.configFilePath = path.join(this.dataDir, 'cs2-command-bridge.json');
    this.commandToken = (options.commandToken || '').trim();
    this.netconTimeoutMs =
      typeof options.netconTimeoutMs === 'number' && Number.isFinite(options.netconTimeoutMs)
        ? Math.max(80, Math.min(5000, Math.round(options.netconTimeoutMs)))
        : DEFAULT_NETCON_TIMEOUT_MS;
    this.netconInterCommandDelayMs =
      typeof options.netconInterCommandDelayMs === 'number' &&
      Number.isFinite(options.netconInterCommandDelayMs)
        ? Math.max(0, Math.min(500, Math.round(options.netconInterCommandDelayMs)))
        : DEFAULT_NETCON_INTER_COMMAND_DELAY_MS;
    this.rconTimeoutMs =
      typeof options.rconTimeoutMs === 'number' && Number.isFinite(options.rconTimeoutMs)
        ? Math.max(200, Math.min(8000, Math.round(options.rconTimeoutMs)))
        : DEFAULT_RCON_TIMEOUT_MS;

    const persisted = this.loadPersistedConfig();
    this.config = {
      transportMode: normalizeTransportMode(persisted?.transportMode),
      targetGame: normalizeTargetGame(persisted?.targetGame),
      minDispatchIntervalMs:
        typeof persisted?.minDispatchIntervalMs === 'number' &&
        Number.isFinite(persisted.minDispatchIntervalMs)
          ? Math.max(40, Math.min(2000, Math.round(persisted.minDispatchIntervalMs)))
          : 60,
      netconPort: normalizeNetconPort(persisted?.netconPort) ?? DEFAULT_NETCON_PORT,
      rconHost: normalizeRconHost(persisted?.rconHost) ?? DEFAULT_RCON_HOST,
      rconPort: normalizeNetconPort(persisted?.rconPort) ?? DEFAULT_RCON_PORT,
      rconPassword: typeof persisted?.rconPassword === 'string' ? persisted.rconPassword : '',
      rconRelayCommand:
        normalizeRconRelayCommand(persisted?.rconRelayCommand) ?? DEFAULT_RCON_RELAY_COMMAND,
      observerSteamId: normalizeObserverSteamId(persisted?.observerSteamId) ?? '',
    };
  }

  private loadPersistedConfig(): Partial<CommandBridgeConfig> | null {
    try {
      if (!fs.existsSync(this.configFilePath)) return null;
      const parsed = JSON.parse(fs.readFileSync(this.configFilePath, 'utf8'));
      return parsed && typeof parsed === 'object' ? (parsed as Partial<CommandBridgeConfig>) : null;
    } catch {
      return null;
    }
  }

  private persistConfig(): void {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.configFilePath, JSON.stringify(this.config, null, 2), 'utf8');
    } catch (err) {
      console.warn('[StageX Command Bridge] Failed to persist bridge config:', err);
    }
  }

  public isTokenValid(providedToken?: string | null): boolean {
    if (!this.commandToken) return true;
    const clean = (providedToken || '').trim();
    return clean.length > 0 && clean === this.commandToken;
  }

  private isNetconSocketAlive(port = this.config.netconPort): boolean {
    return Boolean(
      this.netconSocket &&
        !this.netconSocket.destroyed &&
        this.netconSocket.writable &&
        this.netconSocket.readyState === 'open' &&
        this.netconSocketPort === port,
    );
  }

  public destroyNetconSocket(): void {
    const existing = this.netconSocket;
    const connecting = this.netconConnectInFlight;
    this.netconSocket = null;
    this.netconSocketPort = null;
    this.netconConnectInFlight = null;
    this.netconRxRemainder = '';
    if (existing && !existing.destroyed) {
      existing.removeAllListeners();
      existing.destroy();
    }
    if (connecting && connecting.socket !== existing && !connecting.socket.destroyed) {
      connecting.socket.removeAllListeners();
      connecting.socket.destroy();
    }
  }

  public onNetconLine(listener: (line: string) => void): () => void {
    this.netconLineListeners.add(listener);
    return () => {
      this.netconLineListeners.delete(listener);
    };
  }

  public onNetconConnect(listener: () => void): () => void {
    this.netconConnectListeners.add(listener);
    return () => {
      this.netconConnectListeners.delete(listener);
    };
  }

  public ensureNetconListenerConnected(): void {
    if (this.config.transportMode !== 'NETCON') return;
    if (this.isNetconSocketAlive()) {
      if (this.pendingStartupCommands.length > 0) {
        void this.flushPendingStartupCommands();
      }
      return;
    }
    const now = Date.now();
    if (now - this.lastAutoProbeAtMs < STATUS_PROBE_COOLDOWN_MS) return;
    this.lastAutoProbeAtMs = now;
    void this.ensureNetconSocket(this.config.netconPort, STATUS_PROBE_TIMEOUT_MS)
      .then(() => {
        if (this.pendingStartupCommands.length > 0) {
          void this.flushPendingStartupCommands();
        }
      })
      .catch((err) => {
        this.netconLastError = err instanceof Error ? err.message : String(err);
      });
  }

  public clearStartupTimers(): void {
    if (this.startupPollTimer) {
      clearInterval(this.startupPollTimer);
      this.startupPollTimer = null;
    }
  }

  public scheduleStartupCommands(
    commands: readonly string[],
    targetGame: DetectedGameSource = 'UNKNOWN',
    windowMs = 180_000,
  ): void {
    const clean = commands.map((c) => c.trim()).filter((c) => c.length > 0);
    if (clean.length === 0) return;
    this.pendingStartupCommands = [...clean];
    this.startupReapplyCommands = [...clean];
    this.pendingStartupTargetGame = targetGame;
    this.pendingStartupExpiresAtMs = Date.now() + Math.max(10_000, windowMs);
    this.pendingStartupPostGsiReapply = true;
    this.clearStartupTimers();

    this.startupPollTimer = setInterval(() => {
      if (
        this.pendingStartupCommands.length === 0 ||
        Date.now() > this.pendingStartupExpiresAtMs
      ) {
        this.clearStartupTimers();
        return;
      }
      void this.flushPendingStartupCommands();
    }, 1500);
    this.startupPollTimer.unref?.();
    void this.flushPendingStartupCommands();
  }

  public async flushPendingStartupCommands(): Promise<boolean> {
    if (this.startupFlushInFlight || this.pendingStartupCommands.length === 0) {
      return false;
    }
    if (Date.now() > this.pendingStartupExpiresAtMs) {
      this.pendingStartupCommands = [];
      this.clearStartupTimers();
      return false;
    }
    if (this.config.transportMode !== 'NETCON') {
      return false;
    }
    this.startupFlushInFlight = true;
    try {
      if (this.shouldUseRemoteNetconRelay() && this.remoteNetconRelay) {
        const probe = await this.remoteNetconRelay.testNetcon(this.config.netconPort);
        if (!probe.ok) {
          return false;
        }
      } else {
        await this.ensureNetconSocket(this.config.netconPort, STATUS_PROBE_TIMEOUT_MS);
      }
      const batch = [...this.pendingStartupCommands];
      this.pendingStartupCommands = [];
      this.clearStartupTimers();
      const res = await this.executeValidatedHlaeCommands(
        batch,
        'hlae_startup',
        this.pendingStartupTargetGame,
      );
      if (!res.ok) {
        this.pendingStartupCommands = batch;
        return false;
      }
      return true;
    } catch {
      return false;
    } finally {
      this.startupFlushInFlight = false;
    }
  }

  public notifyGsiPacketForStartup(options?: { skipMirvReapply?: boolean }): void {
    if (!this.pendingStartupPostGsiReapply) return;
    if (Date.now() > this.pendingStartupExpiresAtMs) {
      this.pendingStartupPostGsiReapply = false;
      this.startupReapplyCommands = [];
      return;
    }
    if (this.pendingStartupCommands.length > 0) {
      // Wait until initial NetCon flush runs first; or trigger flush right now
      void this.flushPendingStartupCommands().then((flushed) => {
        if (flushed) {
          this.pendingStartupPostGsiReapply = false;
        }
      });
      return;
    }
    if (this.startupReapplyCommands.length === 0) {
      this.pendingStartupPostGsiReapply = false;
      return;
    }
    this.pendingStartupPostGsiReapply = false;
    const rawBatch = [...this.startupReapplyCommands];
    this.startupReapplyCommands = [];
    const batch = options?.skipMirvReapply
      ? rawBatch.filter((cmd) => {
          const lower = cmd.trim().toLowerCase();
          return !lower.startsWith('mirv_pgl ') && !lower.startsWith('mirv_script_load ');
        })
      : rawBatch;
    if (batch.length === 0) {
      return;
    }
    void this.executeValidatedHlaeCommands(
      batch,
      'hlae_startup_gsi',
      this.pendingStartupTargetGame,
    );
  }

  private handleIncomingNetconData(chunk: Buffer): void {
    const text = chunk.toString('utf8');
    const combined = (this.netconRxRemainder + text).slice(-4096);
    const lines = combined.split(/\r?\n/);
    this.netconRxRemainder = lines.pop() ?? '';
    for (const rawLine of lines) {
      const clean = rawLine.trim();
      if (!clean) continue;
      this.netconLastRxText = clean.slice(0, 200);
      this.netconLastRxAtMs = Date.now();
      for (const listener of this.netconLineListeners) {
        try {
          listener(clean);
        } catch {
          // Ignore listener errors so NetCon socket stays healthy
        }
      }
    }
  }

  private ensureNetconSocket(port: number, timeoutMs = this.netconTimeoutMs): Promise<net.Socket> {
    if (this.isNetconSocketAlive(port) && this.netconSocket) {
      return Promise.resolve(this.netconSocket);
    }

    if (this.netconConnectInFlight && this.netconConnectInFlight.port === port) {
      return this.netconConnectInFlight.promise;
    }

    this.destroyNetconSocket();

    const socket = net.createConnection({
      host: NETCON_LOOPBACK_HOST,
      port,
    });

    const promise = new Promise<net.Socket>((resolve, reject) => {
      let settled = false;

      const clearInFlightIfMine = () => {
        if (this.netconConnectInFlight?.socket === socket) {
          this.netconConnectInFlight = null;
        }
      };

      const finishError = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInFlightIfMine();
        if (this.netconSocket === socket) {
          this.destroyNetconSocket();
        } else if (!socket.destroyed) {
          socket.removeAllListeners();
          socket.destroy();
        }
        reject(err);
      };

      const timer = setTimeout(() => {
        finishError(
          new Error(
            `NetCon TCP timeout after ${timeoutMs}ms connecting to ${NETCON_LOOPBACK_HOST}:${port}`,
          ),
        );
      }, timeoutMs);
      timer.unref?.();

      socket.once('connect', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInFlightIfMine();
        socket.setNoDelay(true);
        socket.setKeepAlive(true, 10000);
        socket.unref?.();

        socket.on('data', (chunk: Buffer) => {
          this.handleIncomingNetconData(chunk);
        });
        socket.on('error', (err) => {
          this.netconLastError = err.message;
          if (this.netconSocket === socket) {
            this.destroyNetconSocket();
          }
        });
        socket.on('end', () => {
          if (this.netconSocket === socket) {
            this.destroyNetconSocket();
          }
        });
        socket.on('close', () => {
          if (this.netconSocket === socket) {
            this.netconSocket = null;
            this.netconSocketPort = null;
          }
        });

        this.netconSocket = socket;
        this.netconSocketPort = port;
        this.netconLastSuccessAtMs = Date.now();
        this.netconLastError = null;
        for (const listener of this.netconConnectListeners) {
          try {
            listener();
          } catch {
            // Isolate listener errors from socket readiness
          }
        }
        resolve(socket);
      });

      socket.once('error', (err) => {
        finishError(err);
      });
    });

    this.netconConnectInFlight = { port, socket, promise };
    return promise;
  }

  private writeSingleNetconLine(socket: net.Socket, line: string): Promise<void> {
    return new Promise((resolve, reject) => {
      if (socket.destroyed || !socket.writable) {
        reject(new Error('NetCon TCP socket is not writable'));
        return;
      }
      let settled = false;
      const writeTimeoutMs = Math.max(1200, this.netconTimeoutMs * 2);
      const cleanup = () => {
        clearTimeout(writeTimer);
        socket.off('error', onSocketFail);
        socket.off('close', onSocketClosed);
        socket.off('end', onSocketClosed);
      };
      const onSocketFail = (err?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err ?? new Error('NetCon TCP socket closed during write'));
      };
      const onSocketClosed = () => {
        onSocketFail(new Error('NetCon TCP socket closed unexpectedly'));
      };

      const writeTimer = setTimeout(() => {
        if (!socket.destroyed) {
          socket.destroy();
        }
        onSocketFail(new Error(`NetCon TCP write timeout after ${writeTimeoutMs}ms`));
      }, writeTimeoutMs);
      writeTimer.unref?.();

      socket.once('error', onSocketFail);
      socket.once('close', onSocketClosed);
      socket.once('end', onSocketClosed);

      try {
        socket.write(`${line}\n`, 'utf8', (writeErr) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (writeErr) {
            reject(writeErr);
          } else {
            resolve();
          }
        });
      } catch (err) {
        onSocketFail(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private async writeNetconCommands(socket: net.Socket, safeCmd: string | string[]): Promise<void> {
    const rawInputs = Array.isArray(safeCmd) ? safeCmd : [safeCmd];
    const lines: string[] = [];
    for (const entry of rawInputs) {
      for (const splitLine of splitNetconCommandLines(entry)) {
        if (splitLine) lines.push(splitLine);
      }
    }

    for (let i = 0; i < lines.length; i += 1) {
      const current = lines[i];
      const next = lines[i + 1];
      // Execute chase -> in-eye (`spec_mode 5` -> `spec_mode 4` on Source 1 CS:GO,
      // `spec_mode 3` -> `spec_mode 2` on Source 2 CS2) in the exact same Cbuf_Execute frame
      // so `SetObserverMode(IN_EYE)` never early-returns as a no-op AND never renders a 3rd-person frame.
      const currLower = current.toLowerCase();
      const nextLower = next?.toLowerCase();
      if (
        next &&
        ((currLower === 'spec_mode 5' && nextLower === 'spec_mode 4') ||
          (currLower === 'spec_mode 3' && nextLower === 'spec_mode 2'))
      ) {
        await this.writeSingleNetconLine(socket, `${current}\n${next}`);
        i += 1;
      } else {
        await this.writeSingleNetconLine(socket, current);
      }
      if (i < lines.length - 1 && this.netconInterCommandDelayMs > 0) {
        await new Promise((r) => setTimeout(r, this.netconInterCommandDelayMs));
      }
    }
  }

  private async sendOverNetcon(
    safeCmd: string | string[],
  ): Promise<{ ok: true; port: number } | { ok: false; error: string }> {
    const port = this.config.netconPort;
    if (this.shouldUseRemoteNetconRelay() && this.remoteNetconRelay) {
      const rawInputs = Array.isArray(safeCmd) ? safeCmd : [safeCmd];
      const lines: string[] = [];
      for (const entry of rawInputs) {
        for (const splitLine of splitNetconCommandLines(entry)) {
          if (splitLine) lines.push(splitLine);
        }
      }
      if (lines.length === 0) {
        return { ok: false, error: 'No NetCon commands to send.' };
      }
      const relayed = await this.remoteNetconRelay.sendCommands(port, lines);
      if (relayed.ok) {
        return { ok: true, port: relayed.port };
      }
      return {
        ok: false,
        error: relayed.error || `Windows Bridge NetCon send failed on 127.0.0.1:${port}`,
      };
    }

    const maxAttempts = 3;
    const retryDelaysMs = [25, 100];
    let lastError = `NetCon send failed on ${NETCON_LOOPBACK_HOST}:${port}`;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) {
        const delayMs = retryDelaysMs[attempt - 1] ?? 100;
        await new Promise((r) => setTimeout(r, delayMs));
      }
      const hadExistingSocket = this.isNetconSocketAlive(port);
      let connectedThisAttempt = false;
      try {
        const socket = await this.ensureNetconSocket(port);
        connectedThisAttempt = true;
        await this.writeNetconCommands(socket, safeCmd);
        return { ok: true, port };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        this.destroyNetconSocket();
        // If connection itself was refused immediately on a fresh socket (CS2 not listening),
        // avoid spinning unnecessarily; otherwise retry on stale/dropped sockets.
        const isImmediateRefused =
          !hadExistingSocket && !connectedThisAttempt && /\bECONNREFUSED\b/i.test(lastError);
        if (isImmediateRefused && attempt >= 1) {
          break;
        }
      }
    }

    return {
      ok: false,
      error: lastError,
    };
  }

  private nextRconId(): number {
    this.rconRequestCounter = (this.rconRequestCounter % 1000000) + 1;
    return this.rconRequestCounter;
  }

  private runSourceRconBatch(commandLines: string[]): Promise<{
    ok: true;
    responseText: string;
  } | {
    ok: false;
    error: string;
  }> {
    const host = this.config.rconHost;
    const port = this.config.rconPort;
    const password = this.config.rconPassword;

    if (!password) {
      return Promise.resolve({
        ok: false,
        error: 'RCON password is not configured in StageX Bridge Settings.',
      });
    }

    return new Promise((resolve) => {
      let settled = false;
      let rxBuffer: Buffer = Buffer.alloc(0);
      const authId = this.nextRconId();
      const execIds = commandLines.map(() => this.nextRconId());
      const finalExecId = execIds[execIds.length - 1] ?? null;
      let authAccepted = false;
      let responseChunks: string[] = [];

      const socket = net.createConnection({ host, port });

      const finish = (res: { ok: true; responseText: string } | { ok: false; error: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!socket.destroyed) {
          socket.removeAllListeners();
          socket.destroy();
        }
        resolve(res);
      };

      const timer = setTimeout(() => {
        finish({
          ok: false,
          error: `Source RCON timeout after ${this.rconTimeoutMs}ms connecting to ${host}:${port}`,
        });
      }, this.rconTimeoutMs);
      timer.unref?.();

      socket.once('connect', () => {
        socket.setNoDelay(true);
        socket.write(encodeSourceRconPacket(authId, SERVERDATA_AUTH, password));
      });

      socket.on('data', (chunk: Buffer) => {
        rxBuffer = Buffer.concat([rxBuffer, chunk]);
        try {
          const decoded = decodeSourceRconPackets(rxBuffer);
          rxBuffer = decoded.remainder;

          for (const pkt of decoded.packets) {
            if (!authAccepted) {
              if (pkt.type === SERVERDATA_AUTH_RESPONSE) {
                if (pkt.id === -1 || pkt.id !== authId) {
                  finish({
                    ok: false,
                    error: 'Source RCON authentication failed (invalid rcon_password).',
                  });
                  return;
                }
                authAccepted = true;
                if (commandLines.length === 0) {
                  finish({ ok: true, responseText: 'RCON authenticated' });
                  return;
                }
                void (async () => {
                  for (let i = 0; i < commandLines.length; i += 1) {
                    if (settled || socket.destroyed) return;
                    socket.write(
                      encodeSourceRconPacket(execIds[i], SERVERDATA_EXECCOMMAND, commandLines[i]),
                    );
                    if (i < commandLines.length - 1 && this.netconInterCommandDelayMs > 0) {
                      await new Promise((r) => setTimeout(r, this.netconInterCommandDelayMs));
                    }
                  }
                })();
              }
              continue;
            }

            if (pkt.type === SERVERDATA_RESPONSE_VALUE) {
              if (pkt.body.trim()) {
                responseChunks.push(pkt.body.trim());
              }
              if (finalExecId !== null && pkt.id === finalExecId) {
                finish({
                  ok: true,
                  responseText: responseChunks.join(' | ').slice(0, 200) || 'OK',
                });
                return;
              }
            }
          }
        } catch (err) {
          finish({
            ok: false,
            error: err instanceof Error ? err.message : 'Malformed RCON response packet',
          });
        }
      });

      socket.once('error', (err) => {
        finish({ ok: false, error: err.message });
      });

      socket.once('close', () => {
        if (!settled) {
          finish({
            ok: false,
            error: authAccepted
              ? 'Source RCON connection closed before command response completed.'
              : 'Source RCON connection closed during authentication.',
          });
        }
      });
    });
  }

  public async testNetconConnection(
    activeGameSource: DetectedGameSource = 'UNKNOWN',
    liveObserverSteamId: string | null = null,
  ): Promise<NetconTestResult> {
    if (liveObserverSteamId && /^\d{17}$/.test(liveObserverSteamId.trim())) {
      this.lastKnownObserverSteamId = liveObserverSteamId.trim();
    }
    const port = this.config.netconPort;
    const runProbe = async (): Promise<NetconTestResult> => {
      if (this.shouldUseRemoteNetconRelay() && this.remoteNetconRelay) {
        const meta = this.remoteNetconRelay.getMeta();
        const remote = await this.remoteNetconRelay.testNetcon(port);
        if (remote.ok && remote.connected) {
          this.netconLastSuccessAtMs = Date.now();
          this.netconLastError = null;
          return {
            ok: true,
            connected: true,
            host: NETCON_LOOPBACK_HOST,
            port,
            detail:
              remote.detail ||
              `Connected to ${NETCON_LOOPBACK_HOST}:${port} via Windows Bridge (${meta.machineName ?? 'Windows PC'}).`,
            status: this.getStatus(activeGameSource, this.lastKnownObserverSteamId),
          };
        }
        const errMsg = remote.error || `NetCon port ${port} unreachable on ${meta.machineName ?? 'Windows PC'}`;
        this.netconLastError = errMsg;
        return {
          ok: false,
          connected: false,
          host: NETCON_LOOPBACK_HOST,
          port,
          detail: buildNetconUnreachableHint(port, errMsg, activeGameSource, {
            windowsBridgeConnected: true,
          }),
          status: this.getStatus(activeGameSource, this.lastKnownObserverSteamId),
        };
      }

      if (process.platform !== 'win32' && this.remoteNetconRelay && !this.remoteNetconRelay.isConnected()) {
        const hint = buildNetconUnreachableHint(port, 'Windows Bridge offline', activeGameSource, {
          windowsBridgeConnected: false,
        });
        this.netconLastError = hint;
        return {
          ok: false,
          connected: false,
          host: NETCON_LOOPBACK_HOST,
          port,
          detail: hint,
          status: this.getStatus(activeGameSource, this.lastKnownObserverSteamId),
        };
      }

      try {
        await this.ensureNetconSocket(port);
        this.netconLastSuccessAtMs = Date.now();
        this.netconLastError = null;
        return {
          ok: true,
          connected: true,
          host: NETCON_LOOPBACK_HOST,
          port,
          detail: `Connected to ${NETCON_LOOPBACK_HOST}:${port}. Smart Observer controls the game directly in the background.`,
          status: this.getStatus(activeGameSource, this.lastKnownObserverSteamId),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.netconLastError = message;
        return {
          ok: false,
          connected: false,
          host: NETCON_LOOPBACK_HOST,
          port,
          detail: buildNetconUnreachableHint(port, message, activeGameSource, {
            windowsBridgeConnected: false,
          }),
          status: this.getStatus(activeGameSource, this.lastKnownObserverSteamId),
        };
      }
    };

    const chained = this.executionQueue.then(runProbe, runProbe);
    this.executionQueue = chained.then(
      () => undefined,
      () => undefined,
    );
    return chained;
  }

  public async testRconConnection(
    activeGameSource: DetectedGameSource = 'UNKNOWN',
    liveObserverSteamId: string | null = null,
  ): Promise<RconTestResult> {
    if (liveObserverSteamId && /^\d{17}$/.test(liveObserverSteamId.trim())) {
      this.lastKnownObserverSteamId = liveObserverSteamId.trim();
    }
    const host = this.config.rconHost;
    const port = this.config.rconPort;

    const runProbe = async (): Promise<RconTestResult> => {
      const res = await this.runSourceRconBatch(['echo StageX_RCON_OK']);
      if (res.ok) {
        this.rconLastSuccessAtMs = Date.now();
        this.rconLastError = null;
        this.rconLastRxText = res.responseText.slice(0, 200);
        this.rconLastRxAtMs = Date.now();
        return {
          ok: true,
          connected: true,
          host,
          port,
          detail: `Authenticated Source RCON on ${host}:${port}. Zero-keybind server observer relay is ready.`,
          status: this.getStatus(activeGameSource, this.lastKnownObserverSteamId),
        };
      }
      this.rconLastError = res.error;
      return {
        ok: false,
        connected: false,
        host,
        port,
        detail: `Source RCON failed on ${host}:${port}: ${res.error}`,
        status: this.getStatus(activeGameSource, this.lastKnownObserverSteamId),
      };
    };

    const chained = this.executionQueue.then(runProbe, runProbe);
    this.executionQueue = chained.then(
      () => undefined,
      () => undefined,
    );
    return chained;
  }

  public async refreshStatus(
    activeGameSource: DetectedGameSource = 'UNKNOWN',
    liveObserverSteamId: string | null = null,
  ): Promise<CommandBridgeStatus> {
    if (liveObserverSteamId && /^\d{17}$/.test(liveObserverSteamId.trim())) {
      this.lastKnownObserverSteamId = liveObserverSteamId.trim();
    }
    const now = Date.now();
    if (this.config.transportMode === 'NETCON' && !this.isNetconSocketAlive()) {
      // On non-Windows cloud hosts with the Windows Bridge relay wired, don't waste time probing
      // the Linux container's localhost:2121 — the Windows Bridge agent reports live NetCon status.
      if (process.platform !== 'win32' && this.remoteNetconRelay) {
        return this.getStatus(activeGameSource, this.lastKnownObserverSteamId);
      }
      const inFlightSamePort =
        this.netconConnectInFlight &&
        this.netconConnectInFlight.port === this.config.netconPort;
      if (inFlightSamePort || now - this.lastAutoProbeAtMs >= STATUS_PROBE_COOLDOWN_MS) {
        if (!inFlightSamePort) {
          this.lastAutoProbeAtMs = now;
        }
        try {
          await this.ensureNetconSocket(this.config.netconPort, STATUS_PROBE_TIMEOUT_MS);
        } catch (err) {
          this.netconLastError = err instanceof Error ? err.message : String(err);
        }
      }
    }
    return this.getStatus(activeGameSource, this.lastKnownObserverSteamId);
  }

  public getStatus(
    activeGameSource: DetectedGameSource = 'UNKNOWN',
    liveObserverSteamId: string | null = this.lastKnownObserverSteamId,
  ): CommandBridgeStatus {
    if (liveObserverSteamId && /^\d{17}$/.test(liveObserverSteamId.trim())) {
      this.lastKnownObserverSteamId = liveObserverSteamId.trim();
    }
    const bridgeMeta = this.remoteNetconRelay?.getMeta() ?? null;
    const bridgeConnected = Boolean(bridgeMeta?.connected);
    const effectiveNetconConnected =
      process.platform !== 'win32' && bridgeConnected
        ? Boolean(bridgeMeta?.netconConnected)
        : this.isNetconSocketAlive();
    const effectiveNetconError =
      process.platform !== 'win32' && bridgeConnected
        ? bridgeMeta?.netconLastError ?? this.netconLastError
        : this.netconLastError;

    return {
      ready: true,
      transportMode: this.config.transportMode,
      platform: process.platform,
      windowsBridgeConnected: bridgeConnected,
      windowsBridgeMachineName: bridgeMeta?.machineName ?? null,
      windowsBridgeLastSeenMs: bridgeMeta?.lastSeenMs ?? null,
      targetGame: this.config.targetGame,
      detectedGameSource: activeGameSource,
      minDispatchIntervalMs: this.config.minDispatchIntervalMs,
      netconEnabled: this.config.transportMode === 'NETCON',
      netconHost: NETCON_LOOPBACK_HOST,
      netconPort: this.config.netconPort,
      netconConnected: effectiveNetconConnected,
      netconLastSuccessAtMs: this.netconLastSuccessAtMs,
      netconLastError: effectiveNetconError,
      netconLastRxText: this.netconLastRxText,
      netconLastRxAtMs: this.netconLastRxAtMs,
      rconHost: this.config.rconHost,
      rconPort: this.config.rconPort,
      rconPasswordConfigured: this.config.rconPassword.length > 0,
      rconRelayCommand: this.config.rconRelayCommand,
      observerSteamId: this.config.observerSteamId,
      detectedObserverSteamId: this.lastKnownObserverSteamId,
      rconConnected: this.rconLastSuccessAtMs !== null && this.rconLastError === null,
      rconLastSuccessAtMs: this.rconLastSuccessAtMs,
      rconLastError: this.rconLastError,
      rconLastRxText: this.rconLastRxText,
      rconLastRxAtMs: this.rconLastRxAtMs,
      tokenRequired: Boolean(this.commandToken),
      lastCommand: this.recentCommands[0] ?? null,
      recentCommands: [...this.recentCommands],
    };
  }

  public updateConfig(
    patch: Partial<CommandBridgeConfig> & { clearRconPassword?: boolean },
    activeGameSource: DetectedGameSource = 'UNKNOWN',
    liveObserverSteamId: string | null = this.lastKnownObserverSteamId,
  ): CommandBridgeStatus {
    if (patch.transportMode !== undefined) {
      const nextMode = normalizeTransportMode(patch.transportMode);
      if (nextMode !== this.config.transportMode) {
        this.config.transportMode = nextMode;
        if (nextMode !== 'NETCON') {
          this.destroyNetconSocket();
        }
      }
    }
    if (patch.targetGame !== undefined) {
      this.config.targetGame = normalizeTargetGame(patch.targetGame);
    }
    if (
      typeof patch.minDispatchIntervalMs === 'number' &&
      Number.isFinite(patch.minDispatchIntervalMs)
    ) {
      this.config.minDispatchIntervalMs = Math.max(
        40,
        Math.min(2000, Math.round(patch.minDispatchIntervalMs)),
      );
    }
    if (patch.netconPort !== undefined) {
      const validPort = normalizeNetconPort(patch.netconPort);
      if (validPort !== null && validPort !== this.config.netconPort) {
        this.config.netconPort = validPort;
        this.destroyNetconSocket();
        this.netconLastError = null;
        this.lastAutoProbeAtMs = 0;
      }
    }
    if (patch.rconHost !== undefined) {
      const validHost = normalizeRconHost(patch.rconHost);
      if (validHost !== null) {
        this.config.rconHost = validHost;
      }
    }
    if (patch.rconPort !== undefined) {
      const validRconPort = normalizeNetconPort(patch.rconPort);
      if (validRconPort !== null) {
        this.config.rconPort = validRconPort;
      }
    }
    if (patch.clearRconPassword) {
      this.config.rconPassword = '';
      this.rconLastError = null;
      this.rconLastSuccessAtMs = null;
    } else if (typeof patch.rconPassword === 'string' && patch.rconPassword.length > 0) {
      this.config.rconPassword = patch.rconPassword;
      this.rconLastError = null;
    }
    if (patch.rconRelayCommand !== undefined) {
      const validRelay = normalizeRconRelayCommand(patch.rconRelayCommand);
      if (validRelay !== null) {
        this.config.rconRelayCommand = validRelay;
      }
    }
    if (patch.observerSteamId !== undefined) {
      const validSid = normalizeObserverSteamId(patch.observerSteamId);
      if (validSid !== null) {
        this.config.observerSteamId = validSid;
      }
    }
    this.persistConfig();
    return this.getStatus(activeGameSource, liveObserverSteamId);
  }

  public executeCommand(
    rawCmd: unknown,
    source = 'api',
    activeGameSource: DetectedGameSource = 'UNKNOWN',
    liveObserverSteamId: string | null = null,
  ): Promise<CommandExecutionResult> {
    if (liveObserverSteamId && /^\d{17}$/.test(liveObserverSteamId.trim())) {
      this.lastKnownObserverSteamId = liveObserverSteamId.trim();
    }

    const validated = sanitizeCs2Command(rawCmd);
    if (!validated.ok) {
      return Promise.resolve({ ok: false, error: validated.error });
    }

    const safeCmd = validated.cmd;
    const safeSource =
      typeof source === 'string' && source.trim().length > 0
        ? source.trim().slice(0, 32)
        : 'api';

    const runTask = async (): Promise<CommandExecutionResult> => {
      const elapsed = Date.now() - this.lastDispatchAtMs;
      if (elapsed < this.config.minDispatchIntervalMs) {
        await new Promise((r) => setTimeout(r, this.config.minDispatchIntervalMs - elapsed));
      }

      if (this.config.transportMode === 'SERVER_RCON') {
        const resolvedObserverSteamId =
          this.config.observerSteamId || this.lastKnownObserverSteamId || '';
        const rconUri = `rcon://${this.config.rconHost}:${this.config.rconPort}`;

        if (!resolvedObserverSteamId) {
          const missingSidErr =
            'Observer SteamID64 is empty and no live GSI provider.steamid has been received yet.';
          this.rconLastError = missingSidErr;
          const failedRecord: CommandExecutionRecord = {
            id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestampMs: Date.now(),
            cmd: safeCmd,
            source: safeSource,
            ok: false,
            transport: 'rcon',
            cfgPath: rconUri,
            cfgPaths: [],
            written: false,
            keypressStatus: 'failed',
            keypressDetail: missingSidErr,
            error: missingSidErr,
          };
          this.recentCommands = [failedRecord, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
          return {
            ok: false,
            cmd: safeCmd,
            transport: 'rcon',
            cfgPath: rconUri,
            cfgPaths: [],
            written: false,
            keypressStatus: 'failed',
            keypressDetail: missingSidErr,
            error: missingSidErr,
            record: failedRecord,
          };
        }

        const subcommands = splitNetconCommandLines(safeCmd);
        const relayLines = subcommands.map((sub) =>
          formatRconRelayLine(this.config.rconRelayCommand, resolvedObserverSteamId, sub),
        );
        const rconRes = await this.runSourceRconBatch(relayLines);
        this.lastDispatchAtMs = Date.now();

        if (rconRes.ok) {
          this.rconLastSuccessAtMs = Date.now();
          this.rconLastError = null;
          this.rconLastRxText = rconRes.responseText.slice(0, 200);
          this.rconLastRxAtMs = Date.now();
          const record: CommandExecutionRecord = {
            id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestampMs: Date.now(),
            cmd: safeCmd,
            source: safeSource,
            ok: true,
            transport: 'rcon',
            cfgPath: rconUri,
            cfgPaths: [],
            written: false,
            keypressStatus: 'not_needed_rcon',
            keypressDetail: `Relayed via Source RCON (${this.config.rconHost}:${this.config.rconPort} -> ${resolvedObserverSteamId})`,
          };
          this.recentCommands = [record, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
          return {
            ok: true,
            cmd: safeCmd,
            transport: 'rcon',
            cfgPath: rconUri,
            cfgPaths: [],
            written: false,
            keypressStatus: record.keypressStatus,
            keypressDetail: record.keypressDetail,
            record,
          };
        }

        this.rconLastError = rconRes.error;
        const rconErrMsg = `Source RCON ${this.config.rconHost}:${this.config.rconPort} failed — ${rconRes.error}`;
        const failedRecord: CommandExecutionRecord = {
          id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestampMs: Date.now(),
          cmd: safeCmd,
          source: safeSource,
          ok: false,
          transport: 'rcon',
          cfgPath: rconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'failed',
          keypressDetail: rconErrMsg,
          error: rconErrMsg,
        };
        this.recentCommands = [failedRecord, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
        return {
          ok: false,
          cmd: safeCmd,
          transport: 'rcon',
          cfgPath: rconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'failed',
          keypressDetail: rconErrMsg,
          error: rconErrMsg,
          record: failedRecord,
        };
      }

      const netconRes = await this.sendOverNetcon(safeCmd);
      this.lastDispatchAtMs = Date.now();
      const netconUri = `netcon://${NETCON_LOOPBACK_HOST}:${this.config.netconPort}`;

      if (netconRes.ok) {
        this.netconLastSuccessAtMs = Date.now();
        this.netconLastError = null;
        const record: CommandExecutionRecord = {
          id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestampMs: Date.now(),
          cmd: safeCmd,
          source: safeSource,
          ok: true,
          transport: 'netcon',
          cfgPath: netconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'not_needed_netcon',
          keypressDetail: `Sent via NetCon TCP ${NETCON_LOOPBACK_HOST}:${netconRes.port}`,
        };
        this.recentCommands = [record, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
        return {
          ok: true,
          cmd: safeCmd,
          transport: 'netcon',
          cfgPath: netconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: record.keypressStatus,
          keypressDetail: record.keypressDetail,
          record,
        };
      }

      this.netconLastError = netconRes.error;
      const errorMsg = buildNetconUnreachableHint(
        this.config.netconPort,
        netconRes.error,
        activeGameSource,
        { windowsBridgeConnected: this.shouldUseRemoteNetconRelay() },
      );
      const failedRecord: CommandExecutionRecord = {
        id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestampMs: Date.now(),
        cmd: safeCmd,
        source: safeSource,
        ok: false,
        transport: 'netcon',
        cfgPath: netconUri,
        cfgPaths: [],
        written: false,
        keypressStatus: 'failed',
        keypressDetail: errorMsg,
        error: errorMsg,
      };
      this.recentCommands = [failedRecord, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);

      return {
        ok: false,
        cmd: safeCmd,
        transport: 'netcon',
        cfgPath: netconUri,
        cfgPaths: [],
        written: false,
        keypressStatus: 'failed',
        keypressDetail: errorMsg,
        error: errorMsg,
        record: failedRecord,
      };
    };

    const enqueueWatchdogMs = Math.max(
      this.shouldUseRemoteNetconRelay() ? 11_000 : 5000,
      this.netconTimeoutMs * 6,
      this.rconTimeoutMs + 2500,
    );
    const runWithWatchdog = (): Promise<CommandExecutionResult> => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<CommandExecutionResult>((resolve) => {
        timer = setTimeout(() => {
          this.destroyNetconSocket();
          const timeoutErr = `Command bridge timed out after ${enqueueWatchdogMs}ms executing "${safeCmd}"`;
          this.netconLastError = timeoutErr;
          resolve({ ok: false, cmd: safeCmd, error: timeoutErr });
        }, enqueueWatchdogMs);
        timer.unref?.();
      });
      return Promise.race([
        runTask().finally(() => {
          if (timer) clearTimeout(timer);
        }),
        timeoutPromise,
      ]);
    };

    const chained = this.executionQueue.then(runWithWatchdog, runWithWatchdog);
    this.executionQueue = chained.then(
      () => undefined,
      () => undefined,
    );
    return chained;
  }

  /**
   * Validates each command individually through `sanitizeCs2Command` (preserving single-slot
   * `spec_player` validation and strict allowlist enforcement) and dispatches the validated
   * sequence atomically in one NetCon burst / Windows Bridge job / RCON batch.
   */
  public executeCommandBatch(
    rawCommands: unknown,
    source = 'api_batch',
    activeGameSource: DetectedGameSource = 'UNKNOWN',
    liveObserverSteamId: string | null = null,
  ): Promise<CommandExecutionResult> {
    if (liveObserverSteamId && /^\d{17}$/.test(liveObserverSteamId.trim())) {
      this.lastKnownObserverSteamId = liveObserverSteamId.trim();
    }

    if (!Array.isArray(rawCommands) || rawCommands.length === 0) {
      return Promise.resolve({ ok: false, error: 'commands must be a non-empty array of strings.' });
    }
    if (rawCommands.length > MAX_SUBCOMMANDS) {
      return Promise.resolve({
        ok: false,
        error: `Command batch exceeds maximum of ${MAX_SUBCOMMANDS} commands.`,
      });
    }

    const validatedCommands: string[] = [];
    for (const rawItem of rawCommands) {
      const checked = sanitizeCs2Command(rawItem);
      if (!checked.ok) {
        return Promise.resolve({ ok: false, error: checked.error });
      }
      validatedCommands.push(checked.cmd);
    }

    const displayCmd = validatedCommands.join('; ');
    const safeSource =
      typeof source === 'string' && source.trim().length > 0
        ? source.trim().slice(0, 32)
        : 'api_batch';

    const runTask = async (): Promise<CommandExecutionResult> => {
      const elapsed = Date.now() - this.lastDispatchAtMs;
      if (elapsed < this.config.minDispatchIntervalMs) {
        await new Promise((r) => setTimeout(r, this.config.minDispatchIntervalMs - elapsed));
      }

      if (this.config.transportMode === 'SERVER_RCON') {
        const resolvedObserverSteamId =
          this.config.observerSteamId || this.lastKnownObserverSteamId || '';
        const rconUri = `rcon://${this.config.rconHost}:${this.config.rconPort}`;

        if (!resolvedObserverSteamId) {
          const missingSidErr =
            'Observer SteamID64 is empty and no live GSI provider.steamid has been received yet.';
          this.rconLastError = missingSidErr;
          const failedRecord: CommandExecutionRecord = {
            id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestampMs: Date.now(),
            cmd: displayCmd,
            source: safeSource,
            ok: false,
            transport: 'rcon',
            cfgPath: rconUri,
            cfgPaths: [],
            written: false,
            keypressStatus: 'failed',
            keypressDetail: missingSidErr,
            error: missingSidErr,
          };
          this.recentCommands = [failedRecord, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
          return {
            ok: false,
            cmd: displayCmd,
            transport: 'rcon',
            cfgPath: rconUri,
            cfgPaths: [],
            written: false,
            keypressStatus: 'failed',
            keypressDetail: missingSidErr,
            error: missingSidErr,
            record: failedRecord,
          };
        }

        const relayLines: string[] = [];
        for (const cmdLine of validatedCommands) {
          for (const sub of splitNetconCommandLines(cmdLine)) {
            if (sub) {
              relayLines.push(
                formatRconRelayLine(this.config.rconRelayCommand, resolvedObserverSteamId, sub),
              );
            }
          }
        }
        const rconRes = await this.runSourceRconBatch(relayLines);
        this.lastDispatchAtMs = Date.now();

        if (rconRes.ok) {
          this.rconLastSuccessAtMs = Date.now();
          this.rconLastError = null;
          this.rconLastRxText = rconRes.responseText.slice(0, 200);
          this.rconLastRxAtMs = Date.now();
          const record: CommandExecutionRecord = {
            id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestampMs: Date.now(),
            cmd: displayCmd,
            source: safeSource,
            ok: true,
            transport: 'rcon',
            cfgPath: rconUri,
            cfgPaths: [],
            written: false,
            keypressStatus: 'not_needed_rcon',
            keypressDetail: `Relayed ${validatedCommands.length} command${validatedCommands.length === 1 ? '' : 's'} via Source RCON (${this.config.rconHost}:${this.config.rconPort} -> ${resolvedObserverSteamId})`,
          };
          this.recentCommands = [record, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
          return {
            ok: true,
            cmd: displayCmd,
            transport: 'rcon',
            cfgPath: rconUri,
            cfgPaths: [],
            written: false,
            keypressStatus: record.keypressStatus,
            keypressDetail: record.keypressDetail,
            record,
          };
        }

        this.rconLastError = rconRes.error;
        const rconErrMsg = `Source RCON ${this.config.rconHost}:${this.config.rconPort} failed — ${rconRes.error}`;
        const failedRecord: CommandExecutionRecord = {
          id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestampMs: Date.now(),
          cmd: displayCmd,
          source: safeSource,
          ok: false,
          transport: 'rcon',
          cfgPath: rconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'failed',
          keypressDetail: rconErrMsg,
          error: rconErrMsg,
        };
        this.recentCommands = [failedRecord, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
        return {
          ok: false,
          cmd: displayCmd,
          transport: 'rcon',
          cfgPath: rconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'failed',
          keypressDetail: rconErrMsg,
          error: rconErrMsg,
          record: failedRecord,
        };
      }

      const netconRes = await this.sendOverNetcon(validatedCommands);
      this.lastDispatchAtMs = Date.now();
      const netconUri = `netcon://${NETCON_LOOPBACK_HOST}:${this.config.netconPort}`;

      if (netconRes.ok) {
        this.netconLastSuccessAtMs = Date.now();
        this.netconLastError = null;
        const record: CommandExecutionRecord = {
          id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestampMs: Date.now(),
          cmd: displayCmd,
          source: safeSource,
          ok: true,
          transport: 'netcon',
          cfgPath: netconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'not_needed_netcon',
          keypressDetail: `Sent ${validatedCommands.length} command${validatedCommands.length === 1 ? '' : 's'} atomically via NetCon TCP ${NETCON_LOOPBACK_HOST}:${netconRes.port}`,
        };
        this.recentCommands = [record, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
        return {
          ok: true,
          cmd: displayCmd,
          transport: 'netcon',
          cfgPath: netconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: record.keypressStatus,
          keypressDetail: record.keypressDetail,
          record,
        };
      }

      this.netconLastError = netconRes.error;
      const errorMsg = buildNetconUnreachableHint(
        this.config.netconPort,
        netconRes.error,
        activeGameSource,
        { windowsBridgeConnected: this.shouldUseRemoteNetconRelay() },
      );
      const failedRecord: CommandExecutionRecord = {
        id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestampMs: Date.now(),
        cmd: displayCmd,
        source: safeSource,
        ok: false,
        transport: 'netcon',
        cfgPath: netconUri,
        cfgPaths: [],
        written: false,
        keypressStatus: 'failed',
        keypressDetail: errorMsg,
        error: errorMsg,
      };
      this.recentCommands = [failedRecord, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
      return {
        ok: false,
        cmd: displayCmd,
        transport: 'netcon',
        cfgPath: netconUri,
        cfgPaths: [],
        written: false,
        keypressStatus: 'failed',
        keypressDetail: errorMsg,
        error: errorMsg,
        record: failedRecord,
      };
    };

    const enqueueWatchdogMs = Math.max(
      this.shouldUseRemoteNetconRelay() ? 11_000 : 5000,
      this.netconTimeoutMs * 6,
      this.rconTimeoutMs + 2500,
    );
    const runWithWatchdog = (): Promise<CommandExecutionResult> => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<CommandExecutionResult>((resolve) => {
        timer = setTimeout(() => {
          this.destroyNetconSocket();
          const timeoutErr = `Command batch timed out after ${enqueueWatchdogMs}ms executing "${displayCmd}"`;
          this.netconLastError = timeoutErr;
          resolve({ ok: false, cmd: displayCmd, error: timeoutErr });
        }, enqueueWatchdogMs);
        timer.unref?.();
      });
      return Promise.race([
        runTask().finally(() => {
          if (timer) clearTimeout(timer);
        }),
        timeoutPromise,
      ]);
    };

    const chained = this.executionQueue.then(runWithWatchdog, runWithWatchdog);
    this.executionQueue = chained.then(
      () => undefined,
      () => undefined,
    );
    return chained;
  }

  /**
   * Dispatches pre-validated HLAE (`mirv_*`) & spectator commands one by one sequentially via NetCon TCP
   * so long multi-command batches never overflow CS2's console input buffer.
   */
  public executeValidatedHlaeCommands(
    commands: string[],
    source = 'hlae',
    activeGameSource: DetectedGameSource = 'UNKNOWN',
  ): Promise<CommandExecutionResult> {
    const cleanCommands: string[] = [];
    for (const raw of commands) {
      for (const splitLine of splitNetconCommandLines(raw.trim())) {
        if (splitLine) cleanCommands.push(splitLine);
      }
    }
    if (cleanCommands.length === 0) {
      return Promise.resolve({ ok: false, error: 'No HLAE commands provided.' });
    }
    const joinedDisplay = cleanCommands.join('\n');
    const safeSource =
      typeof source === 'string' && source.trim().length > 0
        ? source.trim().slice(0, 32)
        : 'hlae';

    const runTask = async (): Promise<CommandExecutionResult> => {
      const hasMirvCommand = cleanCommands.some((c) => /^mirv_/i.test(c.trim()));
      if (this.config.transportMode === 'SERVER_RCON' && hasMirvCommand) {
        const netconUri = `netcon://${NETCON_LOOPBACK_HOST}:${this.config.netconPort}`;
        const rconMirvErr =
          `HLAE mirv_* commands require Local NetCon TCP (127.0.0.1:${this.config.netconPort}), not Server RCON. ` +
          `Switch Bridge Transport to NetCon TCP and launch via HLAE or with -tools -netconport ${this.config.netconPort}.`;
        const failedRecord: CommandExecutionRecord = {
          id: `hlae-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestampMs: Date.now(),
          cmd:
            cleanCommands.length > 3
              ? `${cleanCommands.slice(0, 2).join('\n')} (+${cleanCommands.length - 2} more)`
              : joinedDisplay,
          source: safeSource,
          ok: false,
          transport: 'netcon',
          cfgPath: netconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'failed',
          keypressDetail: rconMirvErr,
          error: rconMirvErr,
        };
        this.recentCommands = [failedRecord, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
        return {
          ok: false,
          cmd: joinedDisplay,
          transport: 'netcon',
          cfgPath: netconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'failed',
          keypressDetail: rconMirvErr,
          error: rconMirvErr,
          record: failedRecord,
        };
      }

      const elapsed = Date.now() - this.lastDispatchAtMs;
      if (elapsed < this.config.minDispatchIntervalMs) {
        await new Promise((r) => setTimeout(r, this.config.minDispatchIntervalMs - elapsed));
      }

      const netconRes = await this.sendOverNetcon(cleanCommands);
      this.lastDispatchAtMs = Date.now();
      const netconUri = `netcon://${NETCON_LOOPBACK_HOST}:${this.config.netconPort}`;
      const summaryCmd =
        cleanCommands.length > 3
          ? `${cleanCommands.slice(0, 2).join('\n')} (+${cleanCommands.length - 2} more)`
          : joinedDisplay;

      if (netconRes.ok) {
        this.netconLastSuccessAtMs = Date.now();
        this.netconLastError = null;
        const record: CommandExecutionRecord = {
          id: `hlae-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestampMs: Date.now(),
          cmd: summaryCmd,
          source: safeSource,
          ok: true,
          transport: 'netcon',
          cfgPath: netconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: 'not_needed_netcon',
          keypressDetail: `Dispatched ${cleanCommands.length} HLAE command${cleanCommands.length === 1 ? '' : 's'} sequentially one-by-one via NetCon ${NETCON_LOOPBACK_HOST}:${netconRes.port}`,
        };
        this.recentCommands = [record, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
        return {
          ok: true,
          cmd: joinedDisplay,
          transport: 'netcon',
          cfgPath: netconUri,
          cfgPaths: [],
          written: false,
          keypressStatus: record.keypressStatus,
          keypressDetail: record.keypressDetail,
          record,
        };
      }

      this.netconLastError = netconRes.error;
      const errorMsg = buildNetconUnreachableHint(
        this.config.netconPort,
        netconRes.error,
        activeGameSource,
        { windowsBridgeConnected: this.shouldUseRemoteNetconRelay() },
      );
      const failedRecord: CommandExecutionRecord = {
        id: `hlae-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestampMs: Date.now(),
        cmd: summaryCmd,
        source: safeSource,
        ok: false,
        transport: 'netcon',
        cfgPath: netconUri,
        cfgPaths: [],
        written: false,
        keypressStatus: 'failed',
        keypressDetail: errorMsg,
        error: errorMsg,
      };
      this.recentCommands = [failedRecord, ...this.recentCommands].slice(0, MAX_LOG_ENTRIES);
      return {
        ok: false,
        cmd: joinedDisplay,
        transport: 'netcon',
        cfgPath: netconUri,
        cfgPaths: [],
        written: false,
        keypressStatus: 'failed',
        keypressDetail: errorMsg,
        error: errorMsg,
        record: failedRecord,
      };
    };

    const batchWatchdogMs = Math.max(
      5000,
      this.netconTimeoutMs * 6 + cleanCommands.length * (this.netconInterCommandDelayMs + 400),
    );
    const runWithWatchdog = (): Promise<CommandExecutionResult> => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<CommandExecutionResult>((resolve) => {
        timer = setTimeout(() => {
          this.destroyNetconSocket();
          const timeoutErr = `HLAE command batch timed out after ${batchWatchdogMs}ms`;
          this.netconLastError = timeoutErr;
          resolve({ ok: false, cmd: joinedDisplay, error: timeoutErr });
        }, batchWatchdogMs);
        timer.unref?.();
      });
      return Promise.race([
        runTask().finally(() => {
          if (timer) clearTimeout(timer);
        }),
        timeoutPromise,
      ]);
    };

    const chained = this.executionQueue.then(runWithWatchdog, runWithWatchdog);
    this.executionQueue = chained.then(
      () => undefined,
      () => undefined,
    );
    return chained;
  }
}
