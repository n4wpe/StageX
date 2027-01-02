import fs from 'node:fs';
import path from 'node:path';
import type {
  KillfeedEvent,
  KillfeedIngestConfig,
  KillfeedLogSource,
  KillfeedPlayerRef,
  KillfeedRecentRawLine,
  KillfeedServiceStatus,
  LivePlayerState,
  PlayerMetadata,
  RawCs2GsiPayload,
  TeamSide,
} from '../src/types/stagex';
import {
  normalizeAdditionalSteamId64s,
  normalizePlayerMatchName,
  stripClanTagFromPlayerName,
} from '../src/utils/playerMatcher';

export const DEFAULT_KILLFEED_ENTRY_DURATION_MS = 6000;
export const DEFAULT_KILLFEED_MAX_ENTRIES = 5;
const ASSIST_CORRELATION_WINDOW_MS = 650;
const KILL_DEDUPE_WINDOW_MS = 650;
const LOG_GSI_CORRELATION_WINDOW_MS = 3500;
const GSI_ATTACKER_BLIND_THRESHOLD = 75;
const GSI_VICTIM_FLASH_ASSIST_THRESHOLD = 50;
const GSI_FLASH_RECENT_WINDOW_MS = 450;
const GSI_SMOKE_RECENT_WINDOW_MS = 1500;
const GSI_LIVE_MODIFIER_STALENESS_MS = 1500;
const MAX_RAW_LOG_LINES = 30;
const MAX_LINE_BYTES = 2048;

export const DEFAULT_KILLFEED_INGEST_CONFIG: KillfeedIngestConfig = {
  enabled: true,
  consoleLogEnabled: true,
  consoleLogPath: '',
  netconAutoListen: true,
  entryDurationMs: DEFAULT_KILLFEED_ENTRY_DURATION_MS,
  maxEntries: DEFAULT_KILLFEED_MAX_ENTRIES,
};

export interface DemoKillEnrichmentHint {
  roundNumber?: number;
  killerSteamId64?: string | null;
  killerName?: string | null;
  victimSteamId64?: string | null;
  victimName?: string | null;
  assisterSteamId64?: string | null;
  assisterName?: string | null;
  assisterSide?: TeamSide | null;
  weapon?: string | null;
  headshot?: boolean;
  wallbang?: boolean;
  throughSmoke?: boolean;
  noScope?: boolean;
  attackerBlind?: boolean;
  attackerInAir?: boolean;
  flashAssist?: boolean;
}

export interface KillfeedPlayerLookupContext {
  livePlayers?: ReadonlyArray<Pick<LivePlayerState, 'steamId64' | 'name' | 'teamSide'>>;
  directoryPlayers?: ReadonlyArray<
    Pick<PlayerMetadata, 'steamId64' | 'alias'> & {
      additionalSteamId64s?: string[];
      realName?: string;
    }
  >;
  currentRound?: number;
  demoRoundKills?: ReadonlyArray<DemoKillEnrichmentHint>;
}

export interface MirvPlayerDeathInput {
  killer?: KillfeedPlayerRef | null;
  victim: KillfeedPlayerRef;
  assister?: KillfeedPlayerRef | null;
  flashAssist?: boolean;
  weapon: string;
  headshot?: boolean;
  wallbang?: boolean;
  throughSmoke?: boolean;
  noScope?: boolean;
  attackerBlind?: boolean;
  attackerInAir?: boolean;
  dominated?: boolean;
  revenge?: boolean;
  isSuicide?: boolean;
  rawSummary?: string;
}

export type ParsedKillLogAction =
  | {
      kind: 'kill';
      killer: KillfeedPlayerRef;
      victim: KillfeedPlayerRef;
      assister?: KillfeedPlayerRef | null;
      flashAssist?: boolean;
      weapon: string;
      headshot: boolean;
      wallbang: boolean;
      throughSmoke: boolean;
      noScope: boolean;
      attackerBlind: boolean;
      attackerInAir: boolean;
      isTeamKill: boolean;
    }
  | {
      kind: 'assist';
      assister: KillfeedPlayerRef;
      victim: KillfeedPlayerRef;
      flashAssist: boolean;
    }
  | {
      kind: 'suicide';
      victim: KillfeedPlayerRef;
      weapon: string;
    };

const STEAM64_BASE = 76561197960265728n;

export function parseSourceSteamIdToSteamId64(rawId: string | null | undefined): {
  steamId64: string | null;
  isBot: boolean;
} {
  const clean = (rawId ?? '').trim();
  if (!clean) {
    return { steamId64: null, isBot: false };
  }
  if (/^BOT$/i.test(clean)) {
    return { steamId64: null, isBot: true };
  }
  if (/^\d{17}$/.test(clean)) {
    return { steamId64: clean, isBot: false };
  }
  const steam3Match = clean.match(/^\[U:1:(\d+)\]$/i);
  if (steam3Match) {
    try {
      return {
        steamId64: (STEAM64_BASE + BigInt(steam3Match[1])).toString(),
        isBot: false,
      };
    } catch {
      return { steamId64: null, isBot: false };
    }
  }
  const legacyMatch = clean.match(/^STEAM_[01]:([01]):(\d+)$/i);
  if (legacyMatch) {
    try {
      const y = BigInt(legacyMatch[1]);
      const z = BigInt(legacyMatch[2]);
      return {
        steamId64: (STEAM64_BASE + z * 2n + y).toString(),
        isBot: false,
      };
    } catch {
      return { steamId64: null, isBot: false };
    }
  }
  return { steamId64: null, isBot: false };
}

export function normalizeSourceTeamSide(rawTeam: string | null | undefined): TeamSide | null {
  const clean = (rawTeam ?? '').trim().toUpperCase();
  if (clean === 'CT' || clean === 'COUNTER-TERRORIST') return 'CT';
  if (clean === 'T' || clean === 'TERRORIST') return 'T';
  return null;
}

export function parseSourcePlayerToken(rawToken: string): KillfeedPlayerRef {
  const unescaped = rawToken.replace(/\\"/g, '"').trim();
  // Match trailing <uid><steamId><team> from right so player names containing < or > still parse cleanly
  const tokenMatch = unescaped.match(/^(.*)<(\d+)><([^>]*)><([^>]*)>$/);
  if (!tokenMatch) {
    return {
      name: unescaped || 'Unknown',
      steamId64: null,
      side: null,
      isBot: false,
    };
  }
  const [, rawName, , rawSteam, rawTeam] = tokenMatch;
  const { steamId64, isBot } = parseSourceSteamIdToSteamId64(rawSteam);
  return {
    name: rawName.trim() || 'Unknown',
    steamId64,
    side: normalizeSourceTeamSide(rawTeam),
    isBot,
  };
}

export function normalizeKillfeedWeapon(rawWeapon: string | null | undefined): string {
  const clean = (rawWeapon ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^weapon_/, '');

  if (!clean) return 'knife';
  if (
    clean === 'world' ||
    clean === 'worldspawn' ||
    clean === 'worldent' ||
    clean === 'trigger_hurt' ||
    clean === 'fall'
  ) {
    return 'world';
  }
  if (clean === 'suicide' || clean === 'player' || clean === 'icon_suicide') {
    return 'icon_suicide';
  }
  if (
    clean === 'planted_c4' ||
    clean === 'planted_c4_survival' ||
    clean === 'c4' ||
    clean === 'bomb' ||
    clean === 'c4_explosion'
  ) {
    return 'c4';
  }
  if (
    clean === 'incgrenade' ||
    clean === 'incgrenade_projectile' ||
    clean === 'incendiary' ||
    clean === 'incendiarygrenade'
  ) {
    return 'incgrenade';
  }
  if (
    clean === 'inferno' ||
    clean === 'firebomb' ||
    clean === 'env_fire' ||
    clean === 'entityflame' ||
    clean === 'molotov_detonate' ||
    clean === 'incgrenade_detonate'
  ) {
    return 'inferno';
  }
  if (
    clean === 'hegrenade_projectile' ||
    clean === 'hegrenade_detonate' ||
    clean === 'frag' ||
    clean === 'he'
  ) {
    return 'hegrenade';
  }
  if (clean === 'flashbang_projectile' || clean === 'flash') return 'flashbang';
  if (clean === 'smokegrenade_projectile' || clean === 'smoke') return 'smokegrenade';
  if (clean === 'decoy_projectile') return 'decoy';
  if (clean === 'molotov_projectile' || clean === 'molotov_grenade') return 'molotov';
  if (clean === 'galil') return 'galilar';
  if (clean === 'mp5_sd') return 'mp5sd';
  if (clean === 'zeus' || clean === 'taser') return 'zeusx27';
  if (clean === 'm4a1_s' || clean === 'm4a1s') return 'm4a1_silencer';
  if (clean === 'usp_s' || clean === 'usps') return 'usp_silencer';
  if (clean === 'r8' || clean === 'r8_revolver') return 'revolver';
  if (clean === 'cz75' || clean === 'cz75_auto' || clean === 'cz75-auto') return 'cz75auto';
  if (clean === 'tec_9' || clean === 'tec-9') return 'tec9';
  if (clean === 'five_seven' || clean === 'five-seven') return 'fiveseven';
  if (clean === 'dual_berettas' || clean === 'elites') return 'elite';
  if (
    clean === 'knife_gg' ||
    clean === 'knifegg' ||
    clean === 'knife_ghost' ||
    clean === 'melee' ||
    clean === 'fists'
  ) {
    return 'knife';
  }
  return clean;
}

function isNonFirearmWeapon(weapon: string): boolean {
  const norm = normalizeKillfeedWeapon(weapon);
  return (
    norm === 'knife' ||
    norm.startsWith('knife_') ||
    norm === 'bayonet' ||
    norm === 'ctdefaultknife' ||
    norm === 'c4' ||
    norm === 'flashbang' ||
    norm === 'smokegrenade' ||
    norm === 'decoy' ||
    norm === 'world' ||
    norm === 'icon_suicide'
  );
}

function stripLogLinePrefix(rawLine: string): string {
  let line = rawLine.trim();
  // Strip Source dedicated server prefix: L 12/12/2026 - 08:15:32: ...
  line = line.replace(/^L\s+\d{2}\/\d{2}\/\d{4}\s+-\s+\d{2}:\d{2}:\d{2}:\s*/i, '');
  // Strip CS2 console timestamp prefix: 12/12 08:15:32 [Console] ... or 08:15:32 ...
  line = line.replace(/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+\d{2}:\d{2}:\d{2}\s*/, '');
  line = line.replace(/^\[?\d{2}:\d{2}:\d{2}(?:\.\d+)?\]?\s*/, '');
  line = line.replace(/^\[(?:Console|Server|HUD|NetCon|Client)\]\s*/i, '');
  return line.trim();
}

function isChatOrNonKillLine(line: string): boolean {
  if (!line || line.length > MAX_LINE_BYTES) return true;
  if (/^"[^"]*<\d+><[^>]*><[^>]*>"\s+say(?:_team)?\s+/i.test(line)) {
    return true;
  }
  if (/^(?:\*?DEAD\*?\s*)?\[(?:ALL|CT|T|TEAM|SPEC)\]\s+/i.test(line)) {
    return true;
  }
  if (/\s+killed\s+other\s+"/i.test(line)) {
    return true;
  }
  return false;
}

function parseModifierFlags(trailingText: string): {
  headshot: boolean;
  wallbang: boolean;
  throughSmoke: boolean;
  noScope: boolean;
  attackerBlind: boolean;
  attackerInAir: boolean;
} {
  const lower = trailingText.toLowerCase();
  const tokens = new Set<string>();
  const phrases: string[] = [];
  const parenGroupRegex = /\(([^)]+)\)/g;
  let match: RegExpExecArray | null = parenGroupRegex.exec(lower);
  while (match !== null) {
    const inner = match[1].trim();
    if (inner) phrases.push(inner);
    for (const part of inner.split(/[\s,;/|]+/)) {
      const clean = part.trim();
      if (clean) tokens.add(clean);
    }
    match = parenGroupRegex.exec(lower);
  }
  const hasAny = (...keys: string[]) => keys.some((k) => tokens.has(k));
  const hasPhrase = (rx: RegExp) => phrases.some((p) => rx.test(p)) || rx.test(lower);
  return {
    headshot: hasAny('headshot', 'hs') || hasPhrase(/\bhead\s*shot\b/),
    wallbang: hasAny('penetrated', 'wallbang', 'wb') || hasPhrase(/\b(?:penetrated|wall\s*bang)\b/),
    throughSmoke:
      hasAny('throughsmoke', 'thrusmoke', 'through_smoke', 'smoke') ||
      hasPhrase(/\b(?:through|thru)\s+smoke\b/),
    noScope: hasAny('noscope', 'no_scope') || hasPhrase(/\bno\s+scope\b/),
    attackerBlind:
      hasAny('attackerblind', 'attacker_blind', 'blind', 'blinded') ||
      hasPhrase(/\battacker\s+blind\b/),
    attackerInAir:
      hasAny('attackerinair', 'attacker_in_air', 'inair', 'airshot') ||
      hasPhrase(/\b(?:attacker\s+in\s+air|in\s+air|air\s*shot)\b/),
  };
}

export function parseCs2KillLogLine(rawLine: string): ParsedKillLogAction | null {
  const stripped = stripLogLinePrefix(rawLine);
  if (!stripped || isChatOrNonKillLine(stripped)) {
    return null;
  }

  // 1. Source Quoted Server/Console Kill:
  // "Killer<uid><steam><TEAM>" [x y z] killed "Victim<uid><steam><TEAM>" [x y z] with "weapon" (headshot) ...
  const quotedKillMatch = stripped.match(
    /^"((?:[^"\\]|\\.)*)"(?:\s+\[[^\]]*\])?\s+killed\s+"((?:[^"\\]|\\.)*)"(?:\s+\[[^\]]*\])?\s+with\s+"([^"]+)"(.*)$/i,
  );
  if (quotedKillMatch) {
    const killer = parseSourcePlayerToken(quotedKillMatch[1]);
    const victim = parseSourcePlayerToken(quotedKillMatch[2]);
    const weapon = normalizeKillfeedWeapon(quotedKillMatch[3]);
    const mods = parseModifierFlags(quotedKillMatch[4] ?? '');
    const isTeamKill = Boolean(killer.side && victim.side && killer.side === victim.side);

    if (
      killer.steamId64 &&
      victim.steamId64 &&
      killer.steamId64 === victim.steamId64
    ) {
      return { kind: 'suicide', victim, weapon };
    }

    return {
      kind: 'kill',
      killer,
      victim,
      assister: null,
      flashAssist: false,
      weapon,
      ...mods,
      isTeamKill,
    };
  }

  // 2. Source Quoted Assist / Flash Assist:
  // "Assister<uid><steam><TEAM>" assisted killing "Victim<uid><steam><TEAM>"
  const quotedAssistMatch = stripped.match(
    /^"((?:[^"\\]|\\.)*)"(?:\s+\[[^\]]*\])?\s+(flash-assisted|assisted)\s+killing\s+"((?:[^"\\]|\\.)*)"/i,
  );
  if (quotedAssistMatch) {
    return {
      kind: 'assist',
      assister: parseSourcePlayerToken(quotedAssistMatch[1]),
      victim: parseSourcePlayerToken(quotedAssistMatch[3]),
      flashAssist: quotedAssistMatch[2].toLowerCase().startsWith('flash'),
    };
  }

  // 3. Source Quoted Suicide / Bomb Death:
  const quotedSuicideMatch = stripped.match(
    /^"((?:[^"\\]|\\.)*)"(?:\s+\[[^\]]*\])?\s+committed suicide with\s+"([^"]+)"/i,
  );
  if (quotedSuicideMatch) {
    return {
      kind: 'suicide',
      victim: parseSourcePlayerToken(quotedSuicideMatch[1]),
      weapon: normalizeKillfeedWeapon(quotedSuicideMatch[2]),
    };
  }

  const quotedBombDeathMatch = stripped.match(
    /^"((?:[^"\\]|\\.)*)"(?:\s+\[[^\]]*\])?\s+(?:was\s+)?killed by the bomb/i,
  );
  if (quotedBombDeathMatch) {
    return {
      kind: 'suicide',
      victim: parseSourcePlayerToken(quotedBombDeathMatch[1]),
      weapon: 'c4',
    };
  }

  // 4. Plain Client Console / NetCon Suicide:
  const plainSuicideMatch = stripped.match(
    /^([^\s":][^":]{0,48}?)\s+committed suicide with\s+"?([a-zA-Z0-9_]+)"?\.?$/i,
  );
  if (plainSuicideMatch && !plainSuicideMatch[1].includes(':')) {
    return {
      kind: 'suicide',
      victim: { name: plainSuicideMatch[1].trim() },
      weapon: normalizeKillfeedWeapon(plainSuicideMatch[2]),
    };
  }

  // 5. Plain Client Console / NetCon Kill:
  // e.g. "donk killed NiKo with ak47. (headshot)" or "donk + ropz killed NiKo with weapon_ak47 (throughsmoke)"
  const plainKillMatch = stripped.match(
    /^(.+?)\s+killed\s+(.+?)\s+with\s+([a-zA-Z0-9_]+)\.?(?:\s+(\([^)]+\)(?:\s+\([^)]+\))*))?$/i,
  );
  if (plainKillMatch) {
    const rawKillerExpr = plainKillMatch[1].trim();
    const rawVictimName = plainKillMatch[2].trim();
    const weapon = normalizeKillfeedWeapon(plainKillMatch[3]);
    const mods = parseModifierFlags(plainKillMatch[4] ?? '');

    if (
      !rawKillerExpr ||
      !rawVictimName ||
      rawKillerExpr.includes(': ') ||
      rawVictimName.includes(': ') ||
      rawKillerExpr.startsWith('"') ||
      rawVictimName.startsWith('"')
    ) {
      return null;
    }

    let killerName = rawKillerExpr;
    let assisterRef: KillfeedPlayerRef | null = null;
    let flashAssist = false;

    const assistSplit = rawKillerExpr.match(/^(.+?)\s+\+\s+(?:\((flash)\)\s+)?(.+)$/i);
    if (assistSplit) {
      killerName = assistSplit[1].replace(/\s*\(flash\)\s*$/i, '').trim();
      flashAssist = Boolean(assistSplit[2]) || /\(flash\)/i.test(assistSplit[1]);
      const assisterName = assistSplit[3].trim();
      if (assisterName) {
        assisterRef = { name: assisterName };
      }
    }

    return {
      kind: 'kill',
      killer: { name: killerName },
      victim: { name: rawVictimName },
      assister: assisterRef,
      flashAssist,
      weapon,
      ...mods,
      isTeamKill: false,
    };
  }

  return null;
}

function findDirectoryPlayerBySteamId(
  directory: NonNullable<KillfeedPlayerLookupContext['directoryPlayers']>,
  steamId: string,
) {
  const clean = steamId.trim();
  if (!clean) return undefined;
  return (
    directory.find((p) => p.steamId64 === clean) ??
    directory.find((p) => normalizeAdditionalSteamId64s(p.additionalSteamId64s, p.steamId64).includes(clean))
  );
}

function findDirectoryPlayerByName(
  directory: NonNullable<KillfeedPlayerLookupContext['directoryPlayers']>,
  rawName: string,
) {
  const strict = normalizePlayerMatchName(rawName);
  if (!strict) return undefined;
  const stripped = stripClanTagFromPlayerName(rawName);
  return (
    directory.find((p) => normalizePlayerMatchName(p.alias) === strict) ??
    directory.find((p) => stripClanTagFromPlayerName(p.alias) === stripped) ??
    directory.find((p) => normalizePlayerMatchName(p.realName) === strict)
  );
}

function resolvePlayerFromContext(
  ref: KillfeedPlayerRef,
  ctx?: KillfeedPlayerLookupContext,
): KillfeedPlayerRef {
  const directory = ctx?.directoryPlayers ?? [];
  const livePlayers = ctx?.livePlayers ?? [];

  let matchedSteamId = ref.steamId64 ?? null;
  let matchedSide: TeamSide | null = ref.side ?? null;
  let resolvedName = ref.name;

  if (matchedSteamId) {
    const dirPlayer =
      findDirectoryPlayerBySteamId(directory, matchedSteamId) ??
      findDirectoryPlayerByName(directory, ref.name);
    if (dirPlayer?.alias?.trim()) {
      resolvedName = dirPlayer.alias.trim();
    }
    const livePlayer = livePlayers.find((p) => p.steamId64 === matchedSteamId);
    if (livePlayer) {
      if (!dirPlayer?.alias?.trim() && livePlayer.name?.trim()) {
        resolvedName = livePlayer.name.trim();
      }
      if (!matchedSide && (livePlayer.teamSide === 'CT' || livePlayer.teamSide === 'T')) {
        matchedSide = livePlayer.teamSide;
      }
    }
    return {
      ...ref,
      name: resolvedName,
      steamId64: matchedSteamId,
      side: matchedSide,
    };
  }

  const lowerName = ref.name.trim().toLowerCase();
  if (lowerName) {
    const liveByName = livePlayers.find(
      (p) =>
        p.name.trim().toLowerCase() === lowerName ||
        stripClanTagFromPlayerName(p.name) === stripClanTagFromPlayerName(ref.name),
    );
    if (liveByName) {
      matchedSteamId = liveByName.steamId64;
      if (!matchedSide && (liveByName.teamSide === 'CT' || liveByName.teamSide === 'T')) {
        matchedSide = liveByName.teamSide;
      }
      const dirPlayer =
        findDirectoryPlayerBySteamId(directory, liveByName.steamId64) ??
        findDirectoryPlayerByName(directory, liveByName.name || ref.name);
      if (dirPlayer?.alias?.trim()) {
        resolvedName = dirPlayer.alias.trim();
      }
      return {
        ...ref,
        name: resolvedName,
        steamId64: matchedSteamId,
        side: matchedSide,
      };
    }

    const dirByAlias = findDirectoryPlayerByName(directory, ref.name);
    if (dirByAlias) {
      matchedSteamId = dirByAlias.steamId64;
      resolvedName = dirByAlias.alias.trim();
      const liveBySid = livePlayers.find(
        (p) =>
          p.steamId64 === dirByAlias.steamId64 ||
          normalizeAdditionalSteamId64s(dirByAlias.additionalSteamId64s, dirByAlias.steamId64).includes(
            p.steamId64,
          ),
      );
      if (liveBySid && !matchedSide && (liveBySid.teamSide === 'CT' || liveBySid.teamSide === 'T')) {
        matchedSide = liveBySid.teamSide;
      }
    }
  }

  return {
    ...ref,
    name: resolvedName,
    steamId64: matchedSteamId,
    side: matchedSide,
  };
}

function makePlayerLookupKey(ref: KillfeedPlayerRef): string {
  if (ref.steamId64) return `sid:${ref.steamId64}`;
  return `name:${ref.name.trim().toLowerCase()}`;
}

function matchesHintPlayer(
  ref: KillfeedPlayerRef | null | undefined,
  hintSteamId64?: string | null,
  hintName?: string | null,
): boolean {
  if (!ref) return false;
  if (ref.steamId64 && hintSteamId64 && ref.steamId64 === hintSteamId64) {
    return true;
  }
  if (hintName) {
    const refStrict = normalizePlayerMatchName(ref.name);
    const hintStrict = normalizePlayerMatchName(hintName);
    if (refStrict && hintStrict && refStrict === hintStrict) return true;
    const refStripped = stripClanTagFromPlayerName(ref.name);
    const hintStripped = stripClanTagFromPlayerName(hintName);
    if (refStripped && hintStripped && refStripped === hintStripped) return true;
  }
  return false;
}

function findDemoKillHintForKill(
  victim: KillfeedPlayerRef,
  killer: KillfeedPlayerRef | null,
  ctx?: KillfeedPlayerLookupContext,
): DemoKillEnrichmentHint | null {
  const hints = ctx?.demoRoundKills;
  if (!hints || hints.length === 0) return null;

  const victimMatches = hints.filter((h) =>
    matchesHintPlayer(victim, h.victimSteamId64, h.victimName),
  );
  if (victimMatches.length === 0) return null;
  if (victimMatches.length === 1) return victimMatches[0];

  if (killer) {
    const exactMatch = victimMatches.find((h) =>
      matchesHintPlayer(killer, h.killerSteamId64, h.killerName),
    );
    if (exactMatch) return exactMatch;
  }
  return victimMatches[victimMatches.length - 1];
}

export function sanitizeKillfeedIngestConfigPatch(
  raw: Partial<KillfeedIngestConfig> | null | undefined,
  current: KillfeedIngestConfig,
): KillfeedIngestConfig {
  const entryDurationMs =
    typeof raw?.entryDurationMs === 'number' && Number.isFinite(raw.entryDurationMs)
      ? Math.max(2000, Math.min(15000, Math.round(raw.entryDurationMs)))
      : current.entryDurationMs;
  const maxEntries =
    typeof raw?.maxEntries === 'number' && Number.isFinite(raw.maxEntries)
      ? Math.max(1, Math.min(8, Math.round(raw.maxEntries)))
      : current.maxEntries;

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : current.enabled,
    consoleLogEnabled:
      typeof raw?.consoleLogEnabled === 'boolean'
        ? raw.consoleLogEnabled
        : current.consoleLogEnabled,
    consoleLogPath:
      typeof raw?.consoleLogPath === 'string'
        ? raw.consoleLogPath.trim().slice(0, 512)
        : current.consoleLogPath,
    netconAutoListen:
      typeof raw?.netconAutoListen === 'boolean'
        ? raw.netconAutoListen
        : current.netconAutoListen,
    entryDurationMs,
    maxEntries,
  };
}

export function validateConsoleLogFilePath(rawPath: string): {
  ok: true;
  resolvedPath: string;
} | {
  ok: false;
  error: string;
} {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { ok: false, error: 'Console log path is empty.' };
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return { ok: false, error: 'Invalid characters in console log path.' };
  }
  const resolvedPath = path.resolve(trimmed);
  const ext = path.extname(resolvedPath).toLowerCase();
  if (ext !== '.log' && ext !== '.txt') {
    return {
      ok: false,
      error: 'Console log path must point to a .log or .txt file (for example console.log).',
    };
  }
  return { ok: true, resolvedPath };
}

export function detectCandidateConsoleLogPaths(extraHintPaths: Array<string | null | undefined> = []): string[] {
  const candidates = new Set<string>();
  const addCandidate = (p: string) => {
    const trimmed = p.trim();
    if (!trimmed) return;
    candidates.add(path.normalize(trimmed));
  };

  for (const hint of extraHintPaths) {
    if (!hint || typeof hint !== 'string') continue;
    const clean = hint.trim();
    if (!clean) continue;
    // Derive from cs2.exe (`.../game/bin/win64/cs2.exe`) or csgo.exe (`.../csgo.exe`)
    const lower = clean.toLowerCase();
    if (lower.endsWith('cs2.exe') || lower.endsWith('cs2')) {
      const binDir = path.dirname(clean);
      const gameDir = path.resolve(binDir, '..', '..');
      addCandidate(path.join(gameDir, 'csgo', 'console.log'));
    } else if (lower.endsWith('csgo.exe') || lower.endsWith('csgo_legacy.exe')) {
      const rootDir = path.dirname(clean);
      addCandidate(path.join(rootDir, 'csgo', 'console.log'));
    } else if (lower.endsWith('.log') || lower.endsWith('.txt')) {
      addCandidate(clean);
    }
  }

  if (process.platform === 'win32') {
    const winRoots = [
      'C:\\Program Files (x86)\\Steam\\steamapps\\common',
      'C:\\Program Files\\Steam\\steamapps\\common',
      'D:\\SteamLibrary\\steamapps\\common',
      'E:\\SteamLibrary\\steamapps\\common',
      'F:\\SteamLibrary\\steamapps\\common',
    ];
    for (const root of winRoots) {
      addCandidate(path.join(root, 'Counter-Strike Global Offensive', 'game', 'csgo', 'console.log'));
      addCandidate(path.join(root, 'Counter-Strike Global Offensive', 'csgo', 'console.log'));
      addCandidate(path.join(root, 'csgo legacy', 'csgo', 'console.log'));
    }
  } else {
    const home = process.env.HOME || '';
    if (home) {
      addCandidate(
        path.join(
          home,
          '.local/share/Steam/steamapps/common/Counter-Strike Global Offensive/game/csgo/console.log',
        ),
      );
      addCandidate(
        path.join(
          home,
          '.steam/steam/steamapps/common/Counter-Strike Global Offensive/game/csgo/console.log',
        ),
      );
    }
  }

  return Array.from(candidates);
}

interface PendingAssistEntry {
  assister: KillfeedPlayerRef;
  flashAssist: boolean;
  timestampMs: number;
}

type TrackedGrenadeWeapon =
  | 'hegrenade'
  | 'molotov'
  | 'incgrenade'
  | 'smokegrenade'
  | 'flashbang'
  | 'decoy';

type TrackedGrenadeEntityKind =
  | 'inferno'
  | 'frag'
  | 'firebomb'
  | 'smoke'
  | 'flashbang'
  | 'decoy';

interface TrackedGsiGrenade {
  id: string;
  kind: TrackedGrenadeEntityKind;
  owner: string;
  pos: { x: number; y: number; z: number } | null;
  flames: Array<{ x: number; y: number; z: number }>;
  effecttime: number;
  lastSeenAtMs: number;
  disappearedAtMs: number | null;
}

interface RecentGsiGrenadeThrow {
  steamId64: string;
  weapon: TrackedGrenadeWeapon;
  timestampMs: number;
}

interface GsiPlayerSnapshot {
  steamId64: string;
  name: string;
  side: TeamSide | null;
  health: number;
  kills: number;
  assists: number;
  deaths: number;
  roundKills: number;
  roundKillhs: number;
  flashed: number;
  burning: number;
  smoked: number;
  activeWeapon: string;
  primaryFirearm: string;
  grenadeCounts: Record<TrackedGrenadeWeapon, number>;
  pos?: { x: number; y: number; z: number } | null;
}

const TRACKED_GRENADE_WEAPONS: readonly TrackedGrenadeWeapon[] = [
  'hegrenade',
  'molotov',
  'incgrenade',
  'smokegrenade',
  'flashbang',
  'decoy',
];

const GSI_BURN_RECENT_WINDOW_MS = 1200;
const GSI_GRENADE_ENTITY_RETENTION_MS = 4500;
const GSI_GRENADE_THROW_RETENTION_MS = 8500;

function dist3D(
  a: { x: number; y: number; z: number } | null | undefined,
  b: { x: number; y: number; z: number } | null | undefined,
): number {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function parseGsiPosVec3(raw: unknown): { x: number; y: number; z: number } | null {
  if (typeof raw === 'string') {
    const parts = raw.split(/[,\s]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return { x: parts[0], y: parts[1], z: parts[2] };
    }
  } else if (raw && typeof raw === 'object') {
    const obj = raw as { x?: unknown; y?: unknown; z?: unknown };
    const x = Number(obj.x);
    const y = Number(obj.y);
    const z = Number(obj.z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return { x, y, z };
    }
  }
  return null;
}

function segmentIntersectsSmokeCloud(
  a: { x: number; y: number; z: number } | null | undefined,
  b: { x: number; y: number; z: number } | null | undefined,
  smokes: ReadonlyArray<{ x: number; y: number; z: number }>,
  radius = 138,
): boolean {
  if (!a || !b || smokes.length === 0) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1) return false;
  const rSq = radius * radius;
  for (const s of smokes) {
    const tRaw = ((s.x - a.x) * dx + (s.y - a.y) * dy + (s.z - a.z) * dz) / lenSq;
    const t = Math.max(0, Math.min(1, tRaw));
    const cx = a.x + t * dx;
    const cy = a.y + t * dy;
    const cz = a.z + t * dz;
    const distSq = (s.x - cx) ** 2 + (s.y - cy) ** 2 + (s.z - cz) ** 2;
    if (distSq <= rSq) return true;
  }
  return false;
}

function parseFiniteNum(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function extractActiveWeaponFromGsiWeapons(
  weapons: Record<string, { name?: string; type?: string; state?: string }> | undefined,
): string {
  if (!weapons || typeof weapons !== 'object') return 'knife';
  const entries = Object.values(weapons).filter(
    (w): w is { name?: string; type?: string; state?: string } => Boolean(w && typeof w === 'object'),
  );
  if (entries.length === 0) return 'knife';

  const active = entries.find((w) => w.state === 'active' || w.state === 'reloading');
  if (active?.name) {
    const norm = normalizeKillfeedWeapon(active.name);
    if (norm !== 'c4') {
      return norm;
    }
  }

  const priorityTypes = ['Rifle', 'SniperRifle', 'Machine Gun', 'Submachine Gun', 'Shotgun', 'Pistol'];
  for (const t of priorityTypes) {
    const match = entries.find((w) => w.type === t && w.name);
    if (match?.name) return normalizeKillfeedWeapon(match.name);
  }

  const nonC4 = entries.find((w) => w.name && normalizeKillfeedWeapon(w.name) !== 'c4');
  if (nonC4?.name) return normalizeKillfeedWeapon(nonC4.name);
  return 'knife';
}

function extractPrimaryFirearmFromGsiWeapons(
  weapons: Record<string, { name?: string; type?: string; state?: string }> | undefined,
): string {
  if (!weapons || typeof weapons !== 'object') return '';
  const entries = Object.values(weapons).filter(
    (w): w is { name?: string; type?: string; state?: string } => Boolean(w && typeof w === 'object'),
  );
  if (entries.length === 0) return '';

  const priorityTypes = ['Rifle', 'SniperRifle', 'Machine Gun', 'Submachine Gun', 'Shotgun', 'Pistol'];
  for (const t of priorityTypes) {
    const match = entries.find((w) => w.type === t && w.name);
    if (match?.name) return normalizeKillfeedWeapon(match.name);
  }

  for (const entry of entries) {
    if (!entry.name) continue;
    const norm = normalizeKillfeedWeapon(entry.name);
    if (
      !isNonFirearmWeapon(norm) &&
      norm !== 'hegrenade' &&
      norm !== 'molotov' &&
      norm !== 'incgrenade' &&
      norm !== 'inferno'
    ) {
      return norm;
    }
  }
  return '';
}

function extractGrenadeCountsFromGsiWeapons(
  weapons:
    | Record<string, { name?: string; type?: string; state?: string; ammo_reserve?: number }>
    | undefined,
): Record<TrackedGrenadeWeapon, number> {
  const counts: Record<TrackedGrenadeWeapon, number> = {
    hegrenade: 0,
    molotov: 0,
    incgrenade: 0,
    smokegrenade: 0,
    flashbang: 0,
    decoy: 0,
  };
  if (!weapons || typeof weapons !== 'object') return counts;
  for (const w of Object.values(weapons)) {
    if (!w || typeof w !== 'object' || !w.name) continue;
    const norm = normalizeKillfeedWeapon(w.name);
    if (
      norm === 'hegrenade' ||
      norm === 'molotov' ||
      norm === 'incgrenade' ||
      norm === 'smokegrenade' ||
      norm === 'flashbang' ||
      norm === 'decoy'
    ) {
      const reserve = parseFiniteNum(w.ammo_reserve, 1);
      counts[norm] += Math.max(1, Math.round(reserve));
    }
  }
  return counts;
}

function classifyGsiGrenadeEntityKind(rawType: string): TrackedGrenadeEntityKind | null {
  const clean = rawType.trim().toLowerCase();
  if (clean === 'inferno') return 'inferno';
  if (clean === 'frag' || clean === 'hegrenade' || clean === 'hegrenade_projectile') return 'frag';
  if (
    clean === 'firebomb' ||
    clean === 'molotov' ||
    clean === 'incgrenade' ||
    clean === 'molotov_projectile' ||
    clean === 'incgrenade_projectile'
  ) {
    return 'firebomb';
  }
  if (clean === 'smoke' || clean === 'smokegrenade' || clean === 'smokegrenade_projectile') {
    return 'smoke';
  }
  if (clean === 'flashbang' || clean === 'flashbang_projectile') return 'flashbang';
  if (clean === 'decoy' || clean === 'decoy_projectile') return 'decoy';
  return null;
}

export class KillfeedEngine {
  private config: KillfeedIngestConfig;
  private events: KillfeedEvent[] = [];
  private pendingAssists = new Map<string, PendingAssistEntry>();
  private recentKillDedupe = new Map<string, number>();
  private recentVictimLogKillAt = new Map<string, number>();
  private recentVictimGsiKillAt = new Map<string, number>();
  private recentRawLines: KillfeedRecentRawLine[] = [];
  private totalEventsParsed = 0;
  private seqCounter = 0;

  private consoleLogLastLineAtMs: number | null = null;
  private netconLastKillAtMs: number | null = null;
  private serverLogLastRxAtMs: number | null = null;
  private serverLogLastKillAtMs: number | null = null;
  private mirvLastRxAtMs: number | null = null;
  private mirvLastKillAtMs: number | null = null;
  private gsiLastRxAtMs: number | null = null;
  private gsiLastKillAtMs: number | null = null;

  private gsiBaselineMap = '';
  private gsiBaselineRound = 0;
  private gsiBaselineBombState = '';
  private gsiPlayers = new Map<string, GsiPlayerSnapshot>();
  private recentGsiFlashed = new Map<string, { value: number; timestampMs: number }>();
  private recentGsiBurning = new Map<string, { value: number; timestampMs: number }>();
  private trackedGsiGrenades = new Map<string, TrackedGsiGrenade>();
  private recentGsiGrenadeThrows: RecentGsiGrenadeThrow[] = [];
  private lastActiveSmokePositions: Array<{ x: number; y: number; z: number }> = [];
  private lastActiveSmokeTimestampMs = 0;
  private hostTimescale = 1;

  constructor(initialConfig?: Partial<KillfeedIngestConfig>) {
    this.config = sanitizeKillfeedIngestConfigPatch(initialConfig, DEFAULT_KILLFEED_INGEST_CONFIG);
  }

  private getScaledEntryDurationMs(): number {
    return Math.max(250, Math.round(this.config.entryDurationMs / this.hostTimescale));
  }

  public setHostTimescale(nextScale: number, nowMs = Date.now()): boolean {
    const clamped =
      Number.isFinite(nextScale) && nextScale > 0
        ? Math.max(0.05, Math.min(8, Math.round(nextScale * 1000) / 1000))
        : 1;
    const prevScale = this.hostTimescale;
    if (Math.abs(clamped - prevScale) < 0.004) return false;
    this.hostTimescale = clamped;
    const ratio = prevScale / clamped;
    let rescaledAny = false;
    this.events = this.events.map((ev) => {
      const remaining = ev.expiresAtMs - nowMs;
      if (remaining <= 0) return ev;
      rescaledAny = true;
      return {
        ...ev,
        expiresAtMs: nowMs + Math.max(100, Math.round(remaining * ratio)),
        timescaleApplied: true,
      };
    });
    return rescaledAny;
  }

  public getConfig(): KillfeedIngestConfig {
    return { ...this.config };
  }

  public updateConfig(patch: Partial<KillfeedIngestConfig>): KillfeedIngestConfig {
    this.config = sanitizeKillfeedIngestConfigPatch(patch, this.config);
    return this.getConfig();
  }

  public resetGsiBaseline(): void {
    this.gsiBaselineMap = '';
    this.gsiBaselineRound = 0;
    this.gsiBaselineBombState = '';
    this.gsiPlayers.clear();
    this.recentGsiFlashed.clear();
    this.recentGsiBurning.clear();
    this.trackedGsiGrenades.clear();
    this.recentGsiGrenadeThrows = [];
    this.lastActiveSmokePositions = [];
    this.lastActiveSmokeTimestampMs = 0;
    this.recentVictimLogKillAt.clear();
    this.recentVictimGsiKillAt.clear();
  }

  public clearEvents(): boolean {
    if (this.events.length === 0) return false;
    this.events = [];
    this.pendingAssists.clear();
    this.recentKillDedupe.clear();
    return true;
  }

  public pruneExpired(nowMs = Date.now()): boolean {
    const before = this.events.length;
    this.events = this.events.filter((ev) => ev.expiresAtMs > nowMs);

    for (const [k, pending] of this.pendingAssists.entries()) {
      if (nowMs - pending.timestampMs > ASSIST_CORRELATION_WINDOW_MS) {
        this.pendingAssists.delete(k);
      }
    }
    for (const [k, seenAt] of this.recentKillDedupe.entries()) {
      if (nowMs - seenAt > KILL_DEDUPE_WINDOW_MS) {
        this.recentKillDedupe.delete(k);
      }
    }
    for (const [k, seenAt] of this.recentVictimLogKillAt.entries()) {
      if (nowMs - seenAt > LOG_GSI_CORRELATION_WINDOW_MS + 1000) {
        this.recentVictimLogKillAt.delete(k);
      }
    }
    for (const [k, seenAt] of this.recentVictimGsiKillAt.entries()) {
      if (nowMs - seenAt > LOG_GSI_CORRELATION_WINDOW_MS + 1000) {
        this.recentVictimGsiKillAt.delete(k);
      }
    }

    return this.events.length !== before;
  }

  private matchesVictimRef(a: KillfeedPlayerRef, b: KillfeedPlayerRef): boolean {
    if (a.steamId64 && b.steamId64) {
      return a.steamId64 === b.steamId64;
    }
    return a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
  }

  private findRecentEventIndexForVictim(
    victim: KillfeedPlayerRef,
    nowMs: number,
    sourceFilter?: KillfeedLogSource,
  ): number {
    for (let i = this.events.length - 1; i >= 0; i -= 1) {
      const ev = this.events[i];
      if (Math.abs(nowMs - ev.timestampMs) > LOG_GSI_CORRELATION_WINDOW_MS) {
        continue;
      }
      if (sourceFilter && ev.source !== sourceFilter) {
        continue;
      }
      if (this.matchesVictimRef(ev.victim, victim)) {
        return i;
      }
    }
    return -1;
  }

  private findGsiPlayerByRef(
    ref: KillfeedPlayerRef | null | undefined,
    sourceMap: ReadonlyMap<string, GsiPlayerSnapshot> = this.gsiPlayers,
  ): GsiPlayerSnapshot | null {
    if (!ref || sourceMap.size === 0) return null;
    if (ref.steamId64) {
      const exact = sourceMap.get(ref.steamId64);
      if (exact) return exact;
    }
    const strictTarget = normalizePlayerMatchName(ref.name);
    const strippedTarget = stripClanTagFromPlayerName(ref.name);
    for (const snap of sourceMap.values()) {
      if (strictTarget && normalizePlayerMatchName(snap.name) === strictTarget) {
        return snap;
      }
      if (strippedTarget && stripClanTagFromPlayerName(snap.name) === strippedTarget) {
        return snap;
      }
    }
    return null;
  }

  private getRecentFlashPeak(steamId64: string | null | undefined, nowMs: number): number {
    if (!steamId64) return 0;
    const entry = this.recentGsiFlashed.get(steamId64);
    if (!entry) return 0;
    if (nowMs - entry.timestampMs > GSI_FLASH_RECENT_WINDOW_MS) {
      this.recentGsiFlashed.delete(steamId64);
      return 0;
    }
    return entry.value;
  }

  private getRecentBurnPeak(steamId64: string | null | undefined, nowMs: number): number {
    if (!steamId64) return 0;
    const entry = this.recentGsiBurning.get(steamId64);
    if (!entry) return 0;
    if (nowMs - entry.timestampMs > GSI_BURN_RECENT_WINDOW_MS) {
      this.recentGsiBurning.delete(steamId64);
      return 0;
    }
    return entry.value;
  }

  private getRecentGrenadeThrowsByPlayer(
    steamId64: string,
    nowMs: number,
    maxAgeMs = GSI_GRENADE_THROW_RETENTION_MS,
  ): RecentGsiGrenadeThrow[] {
    const out: RecentGsiGrenadeThrow[] = [];
    for (let i = this.recentGsiGrenadeThrows.length - 1; i >= 0; i -= 1) {
      const entry = this.recentGsiGrenadeThrows[i];
      if (nowMs - entry.timestampMs > maxAgeMs) continue;
      if (entry.steamId64 === steamId64) {
        out.push(entry);
      }
    }
    return out;
  }

  private hasNearbyInferno(
    victimPos: { x: number; y: number; z: number } | null | undefined,
    ownerSteamId64: string | null,
    nowMs: number,
    radius = 210,
  ): boolean {
    if (!victimPos) return false;
    for (const g of this.trackedGsiGrenades.values()) {
      if (g.kind !== 'inferno') continue;
      if (nowMs - g.lastSeenAtMs > 900) continue;
      if (ownerSteamId64 && g.owner && g.owner !== ownerSteamId64) continue;
      if (g.flames.length > 0) {
        for (const flame of g.flames) {
          if (dist3D(flame, victimPos) <= radius) return true;
        }
      } else if (g.pos && dist3D(g.pos, victimPos) <= radius) {
        return true;
      }
    }
    return false;
  }

  private hasRecentFragDetonation(
    victimPos: { x: number; y: number; z: number } | null | undefined,
    ownerSteamId64: string | null,
    nowMs: number,
    radius = 420,
  ): boolean {
    for (const g of this.trackedGsiGrenades.values()) {
      if (g.kind !== 'frag') continue;
      if (ownerSteamId64 && g.owner && g.owner !== ownerSteamId64) continue;
      const recentlyDetonated =
        g.disappearedAtMs !== null && nowMs - g.disappearedAtMs <= 750;
      const veryCloseActive =
        g.disappearedAtMs === null &&
        nowMs - g.lastSeenAtMs <= 300 &&
        victimPos !== null &&
        victimPos !== undefined &&
        dist3D(g.pos, victimPos) <= 220;
      if (!recentlyDetonated && !veryCloseActive) continue;
      if (!victimPos || !g.pos) {
        if (recentlyDetonated && ownerSteamId64 && g.owner === ownerSteamId64) {
          return true;
        }
        continue;
      }
      if (dist3D(g.pos, victimPos) <= radius) {
        return true;
      }
    }
    return false;
  }

  private findNearbyImpactGrenadeWeapon(
    victimPos: { x: number; y: number; z: number } | null | undefined,
    killer: GsiPlayerSnapshot,
    killerThrows: RecentGsiGrenadeThrow[],
    nowMs: number,
    radius = 155,
  ): TrackedGrenadeWeapon | null {
    let bestKind: TrackedGrenadeEntityKind | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    if (victimPos) {
      for (const g of this.trackedGsiGrenades.values()) {
        if (g.kind === 'inferno') continue;
        if (g.owner && g.owner !== killer.steamId64) continue;
        if (g.kind === 'smoke' && g.effecttime > 0) continue; // bloomed smoke cloud cannot impact-kill
        const recentEnough =
          (g.disappearedAtMs === null && nowMs - g.lastSeenAtMs <= 350) ||
          (g.disappearedAtMs !== null && nowMs - g.disappearedAtMs <= 550);
        if (!recentEnough) continue;
        const d = dist3D(g.pos, victimPos);
        if (d <= radius && d < bestDist) {
          bestDist = d;
          bestKind = g.kind;
        }
      }
    }

    if (bestKind === 'firebomb') {
      const fireThrow = killerThrows.find(
        (t) =>
          (t.weapon === 'molotov' || t.weapon === 'incgrenade') &&
          nowMs - t.timestampMs <= 3500,
      );
      if (fireThrow) return fireThrow.weapon;
      return killer.side === 'CT' ? 'incgrenade' : 'molotov';
    }
    if (bestKind === 'frag') return 'hegrenade';
    if (bestKind === 'flashbang') return 'flashbang';
    if (bestKind === 'smoke') return 'smokegrenade';
    if (bestKind === 'decoy') return 'decoy';
    return null;
  }

  private inferGsiKillWeapon(params: {
    killerCur: GsiPlayerSnapshot;
    killerPrev: GsiPlayerSnapshot;
    victimCur: GsiPlayerSnapshot;
    victimPrev: GsiPlayerSnapshot;
    isHeadshot: boolean;
    nowMs: number;
  }): string {
    const { killerCur, killerPrev, victimCur, victimPrev, isHeadshot, nowMs } = params;
    const curKillerWeapon = killerCur.activeWeapon || 'knife';
    const prevKillerWeapon = killerPrev.activeWeapon || '';
    const victimPos = victimPrev.pos ?? victimCur.pos ?? null;
    const killerThrows = this.getRecentGrenadeThrowsByPlayer(killerCur.steamId64, nowMs);

    const isLowDmgUtilityActive =
      curKillerWeapon === 'smokegrenade' ||
      curKillerWeapon === 'flashbang' ||
      curKillerWeapon === 'decoy';
    const isAnyGrenadeOrNonFirearm =
      isNonFirearmWeapon(curKillerWeapon) ||
      curKillerWeapon === 'hegrenade' ||
      curKillerWeapon === 'molotov' ||
      curKillerWeapon === 'incgrenade';

    const victimWasBurning =
      victimPrev.burning > 0 ||
      victimCur.burning > 0 ||
      this.getRecentBurnPeak(victimCur.steamId64, nowMs) > 0;
    const killerOwnsNearbyInferno = this.hasNearbyInferno(
      victimPos,
      killerCur.steamId64,
      nowMs,
      210,
    );
    const recentFireThrow = killerThrows.find(
      (t) =>
        (t.weapon === 'molotov' || t.weapon === 'incgrenade') &&
        nowMs - t.timestampMs <= 8000,
    );
    const recentHeThrow = killerThrows.find(
      (t) => t.weapon === 'hegrenade' && nowMs - t.timestampMs <= 3000,
    );

    if (!isHeadshot) {
      // 1. Direct Grenade Impact Kill (1–3 HP): airborne molotov/incgrenade/HE/flash/smoke/decoy
      // Check before burn/HE explosion when a grenade literally impacted a 1–2 HP player in mid-air
      if (victimPrev.health <= 3 && !victimWasBurning) {
        const impactFromEntity = this.findNearbyImpactGrenadeWeapon(
          victimPos,
          killerCur,
          killerThrows,
          nowMs,
        );
        if (impactFromEntity) {
          return impactFromEntity;
        }
        const veryRecentThrow = killerThrows.find((t) => nowMs - t.timestampMs <= 2400);
        if (veryRecentThrow && isAnyGrenadeOrNonFirearm) {
          return veryRecentThrow.weapon;
        }
      }

      // 2. Molotov / Incendiary Fire Burn Kill -> inferno
      if (
        (victimWasBurning && (isAnyGrenadeOrNonFirearm || killerOwnsNearbyInferno || Boolean(recentFireThrow))) ||
        (killerOwnsNearbyInferno &&
          (isAnyGrenadeOrNonFirearm || victimPrev.health <= 20))
      ) {
        // Only override an actively held firearm when victim was clearly burning in killer's inferno
        // or had low HP consistent with a fire tick (prevents overwriting a full-HP AWP shot on a burning player)
        if (
          isAnyGrenadeOrNonFirearm ||
          (killerOwnsNearbyInferno && victimPrev.health <= 25) ||
          (victimWasBurning && Boolean(recentFireThrow) && victimPrev.health <= 25)
        ) {
          return 'inferno';
        }
      }

      // 3. HE Grenade Explosion Kill -> hegrenade
      const fragDetonatedNearby = this.hasRecentFragDetonation(
        victimPos,
        killerCur.steamId64,
        nowMs,
        420,
      );
      if (fragDetonatedNearby) {
        return 'hegrenade';
      }
      if (recentHeThrow && isAnyGrenadeOrNonFirearm) {
        return 'hegrenade';
      }
    }

    // 4. Physically Impossible Smoke / Flash / Decoy Kill Guard:
    // Smoke & flashbang can NEVER headshot and max out at 2 HP impact damage; decoy maxes at ~5 HP.
    const impossibleUtilityKill =
      (curKillerWeapon === 'smokegrenade' && (isHeadshot || victimPrev.health > 2)) ||
      (curKillerWeapon === 'flashbang' && (isHeadshot || victimPrev.health > 2)) ||
      (curKillerWeapon === 'decoy' && (isHeadshot || victimPrev.health > 6));

    if (impossibleUtilityKill) {
      if (!isHeadshot) {
        if (recentHeThrow) return 'hegrenade';
        if (victimWasBurning || recentFireThrow || killerOwnsNearbyInferno) return 'inferno';
        const recentNonSmokeThrow = killerThrows.find(
          (t) =>
            (t.weapon === 'hegrenade' || t.weapon === 'molotov' || t.weapon === 'incgrenade') &&
            nowMs - t.timestampMs <= 4500,
        );
        if (recentNonSmokeThrow) {
          return recentNonSmokeThrow.weapon === 'hegrenade' ? 'hegrenade' : 'inferno';
        }
      }
      if (prevKillerWeapon.length > 0 && !isNonFirearmWeapon(prevKillerWeapon)) {
        return prevKillerWeapon;
      }
      if (killerCur.primaryFirearm) {
        return killerCur.primaryFirearm;
      }
      if (killerPrev.primaryFirearm) {
        return killerPrev.primaryFirearm;
      }
    }

    // 5. Same-Tick Quick-Switch from Firearm to Knife / Utility Guard
    const quickSwitchedFromFirearm =
      isNonFirearmWeapon(curKillerWeapon) &&
      prevKillerWeapon.length > 0 &&
      !isNonFirearmWeapon(prevKillerWeapon) &&
      (isHeadshot ||
        isLowDmgUtilityActive ||
        curKillerWeapon === 'knife' ||
        curKillerWeapon.startsWith('knife_') ||
        curKillerWeapon === 'bayonet' ||
        curKillerWeapon === 'ctdefaultknife' ||
        curKillerWeapon === 'c4');

    if (quickSwitchedFromFirearm) {
      return prevKillerWeapon;
    }

    return curKillerWeapon;
  }

  private inferLiveGsiKillModifiers(
    killer: KillfeedPlayerRef | null | undefined,
    victim: KillfeedPlayerRef,
    assister: KillfeedPlayerRef | null | undefined,
    nowMs: number,
  ): { attackerBlind: boolean; throughSmoke: boolean; flashAssist: boolean } {
    if (
      this.gsiLastRxAtMs === null ||
      nowMs - this.gsiLastRxAtMs > GSI_LIVE_MODIFIER_STALENESS_MS
    ) {
      return { attackerBlind: false, throughSmoke: false, flashAssist: false };
    }
    const killerSnap = this.findGsiPlayerByRef(killer);
    const victimSnap = this.findGsiPlayerByRef(victim);

    const killerFlashVal = Math.max(
      killerSnap?.flashed ?? 0,
      this.getRecentFlashPeak(killerSnap?.steamId64 ?? killer?.steamId64, nowMs),
    );
    const attackerBlind = killerFlashVal >= GSI_ATTACKER_BLIND_THRESHOLD;

    const smokes =
      nowMs - this.lastActiveSmokeTimestampMs <= GSI_SMOKE_RECENT_WINDOW_MS
        ? this.lastActiveSmokePositions
        : [];
    const throughSmoke =
      (victimSnap?.smoked ?? 0) >= 100 ||
      (killerSnap?.smoked ?? 0) >= 100 ||
      segmentIntersectsSmokeCloud(killerSnap?.pos, victimSnap?.pos, smokes);

    const victimFlashVal = Math.max(
      victimSnap?.flashed ?? 0,
      this.getRecentFlashPeak(victimSnap?.steamId64 ?? victim.steamId64, nowMs),
    );
    const flashAssist = Boolean(assister && victimFlashVal >= GSI_VICTIM_FLASH_ASSIST_THRESHOLD);

    return { attackerBlind, throughSmoke, flashAssist };
  }

  public getActiveEvents(nowMs = Date.now()): KillfeedEvent[] {
    this.pruneExpired(nowMs);
    return this.events.slice(-this.config.maxEntries);
  }

  private recordRawLine(
    source: KillfeedLogSource,
    line: string,
    matched: boolean,
    nowMs: number,
  ): void {
    const clean = line.trim().slice(0, 240);
    if (!clean) return;
    if (source === 'CONSOLE_LOG') this.consoleLogLastLineAtMs = nowMs;
    if (source === 'SERVER_LOG') this.serverLogLastRxAtMs = nowMs;

    this.recentRawLines = [
      { timestampMs: nowMs, source, line: clean, matched },
      ...this.recentRawLines,
    ].slice(0, MAX_RAW_LOG_LINES);
  }

  public ingestLine(
    rawLine: string,
    source: KillfeedLogSource,
    ctx?: KillfeedPlayerLookupContext,
    nowMs = Date.now(),
  ): { changed: boolean; event?: KillfeedEvent } {
    if (!this.config.enabled && source !== 'TEST') {
      return { changed: false };
    }

    this.pruneExpired(nowMs);

    const trimmed = rawLine.trim();
    if (!trimmed) {
      return { changed: false };
    }

    const parsed = parseCs2KillLogLine(trimmed);
    this.recordRawLine(source, trimmed, Boolean(parsed), nowMs);
    if (!parsed) {
      return { changed: false };
    }

    if (parsed.kind === 'assist') {
      const resolvedVictim = resolvePlayerFromContext(parsed.victim, ctx);
      const resolvedAssister = resolvePlayerFromContext(parsed.assister, ctx);
      const victimKey = makePlayerLookupKey(resolvedVictim);

      // Check if the matching kill already arrived right before this assist line
      for (let i = this.events.length - 1; i >= 0; i -= 1) {
        const existing = this.events[i];
        if (nowMs - existing.timestampMs > ASSIST_CORRELATION_WINDOW_MS) break;
        if (makePlayerLookupKey(existing.victim) === victimKey) {
          const killerKey = existing.killer ? makePlayerLookupKey(existing.killer) : '';
          if (makePlayerLookupKey(resolvedAssister) !== killerKey) {
            if (!existing.assister || (parsed.flashAssist && !existing.flashAssist)) {
              this.events[i] = {
                ...existing,
                assister: existing.assister ?? resolvedAssister,
                flashAssist: Boolean(parsed.flashAssist || existing.flashAssist),
              };
              return { changed: true, event: this.events[i] };
            }
          }
        }
      }

      this.pendingAssists.set(victimKey, {
        assister: resolvedAssister,
        flashAssist: parsed.flashAssist,
        timestampMs: nowMs,
      });
      return { changed: false };
    }

    if (parsed.kind === 'suicide') {
      const resolvedVictim = resolvePlayerFromContext(parsed.victim, ctx);
      const victimKey = makePlayerLookupKey(resolvedVictim);
      const dedupeKey = `suicide|${victimKey}|${parsed.weapon}`;
      const lastSeen = this.recentKillDedupe.get(dedupeKey);
      if (lastSeen !== undefined && nowMs - lastSeen <= KILL_DEDUPE_WINDOW_MS) {
        return { changed: false };
      }
      this.recentKillDedupe.set(dedupeKey, nowMs);
      if (source !== 'TEST') {
        this.recentVictimLogKillAt.set(victimKey, nowMs);
      }
      if (source === 'NETCON') this.netconLastKillAtMs = nowMs;
      if (source === 'SERVER_LOG') this.serverLogLastKillAtMs = nowMs;

      if (source !== 'TEST') {
        const gsiIdx = this.findRecentEventIndexForVictim(resolvedVictim, nowMs, 'GSI');
        if (gsiIdx >= 0) {
          const existing = this.events[gsiIdx];
          this.events[gsiIdx] = {
            ...existing,
            source,
            killer: null,
            victim: {
              ...existing.victim,
              ...resolvedVictim,
              steamId64: resolvedVictim.steamId64 ?? existing.victim.steamId64,
              side: resolvedVictim.side ?? existing.victim.side,
            },
            assister: null,
            flashAssist: false,
            weapon: parsed.weapon,
            headshot: false,
            wallbang: false,
            throughSmoke: false,
            noScope: false,
            attackerBlind: false,
            attackerInAir: false,
            isSuicide: true,
            isTeamKill: false,
          };
          return { changed: true, event: this.events[gsiIdx] };
        }
      }

      this.seqCounter += 1;
      this.totalEventsParsed += 1;

      const ev: KillfeedEvent = {
        id: `kf-${nowMs}-${this.seqCounter}`,
        timestampMs: nowMs,
        expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
        timescaleApplied: true,
        roundNumber: ctx?.currentRound,
        source,
        killer: null,
        victim: resolvedVictim,
        assister: null,
        flashAssist: false,
        weapon: parsed.weapon,
        isSuicide: true,
      };
      this.events = [...this.events, ev].slice(-this.config.maxEntries);
      return { changed: true, event: ev };
    }

    // Standard kill
    const resolvedKiller = resolvePlayerFromContext(parsed.killer, ctx);
    const resolvedVictim = resolvePlayerFromContext(parsed.victim, ctx);
    let resolvedAssister = parsed.assister
      ? resolvePlayerFromContext(parsed.assister, ctx)
      : null;
    let flashAssist = Boolean(parsed.flashAssist);

    const victimKey = makePlayerLookupKey(resolvedVictim);
    const killerKey = makePlayerLookupKey(resolvedKiller);

    if (!resolvedAssister) {
      const pending = this.pendingAssists.get(victimKey);
      if (pending && nowMs - pending.timestampMs <= ASSIST_CORRELATION_WINDOW_MS) {
        if (makePlayerLookupKey(pending.assister) !== killerKey) {
          resolvedAssister = pending.assister;
          flashAssist = pending.flashAssist;
        }
        this.pendingAssists.delete(victimKey);
      }
    }

    const demoHint =
      source !== 'TEST' ? findDemoKillHintForKill(resolvedVictim, resolvedKiller, ctx) : null;
    if (!resolvedAssister && demoHint && (demoHint.assisterSteamId64 || demoHint.assisterName)) {
      const hintAssister = resolvePlayerFromContext(
        {
          name: demoHint.assisterName || demoHint.assisterSteamId64 || 'Assister',
          steamId64: demoHint.assisterSteamId64 ?? null,
          side: demoHint.assisterSide ?? resolvedKiller.side ?? null,
        },
        ctx,
      );
      if (
        makePlayerLookupKey(hintAssister) !== killerKey &&
        makePlayerLookupKey(hintAssister) !== victimKey
      ) {
        resolvedAssister = hintAssister;
        flashAssist = Boolean(flashAssist || demoHint.flashAssist);
      }
    } else if (resolvedAssister && demoHint?.flashAssist) {
      flashAssist = true;
    }

    const liveGsiMods =
      source !== 'TEST'
        ? this.inferLiveGsiKillModifiers(resolvedKiller, resolvedVictim, resolvedAssister, nowMs)
        : { attackerBlind: false, throughSmoke: false, flashAssist: false };
    if (resolvedAssister && liveGsiMods.flashAssist) {
      flashAssist = true;
    }

    const effectiveHeadshot = parsed.headshot || Boolean(demoHint?.headshot);
    const effectiveWallbang = parsed.wallbang || Boolean(demoHint?.wallbang);
    const effectiveThroughSmoke =
      parsed.throughSmoke || Boolean(demoHint?.throughSmoke) || liveGsiMods.throughSmoke;
    const effectiveNoScope = parsed.noScope || Boolean(demoHint?.noScope);
    const effectiveAttackerBlind =
      parsed.attackerBlind || Boolean(demoHint?.attackerBlind) || liveGsiMods.attackerBlind;
    const effectiveAttackerInAir = parsed.attackerInAir || Boolean(demoHint?.attackerInAir);

    const dedupeKey = `kill|${killerKey}|${victimKey}|${parsed.weapon}`;
    const lastSeen = this.recentKillDedupe.get(dedupeKey);
    const matchingRecentIdx = this.findRecentEventIndexForVictim(resolvedVictim, nowMs);
    const matchesRecentNonGsi =
      matchingRecentIdx >= 0 &&
      this.events[matchingRecentIdx].source !== 'GSI' &&
      this.events[matchingRecentIdx].source !== 'TEST' &&
      Math.abs(nowMs - this.events[matchingRecentIdx].timestampMs) <= KILL_DEDUPE_WINDOW_MS;

    if ((lastSeen !== undefined && nowMs - lastSeen <= KILL_DEDUPE_WINDOW_MS) || matchesRecentNonGsi) {
      // If a richer log source arrives right after a plain console/NetCon line, enrich the existing
      // row in-place with any newly discovered modifiers or assister info instead of dropping it.
      const existingIdx = matchingRecentIdx;
      if (existingIdx >= 0 && this.events[existingIdx].source !== 'TEST') {
        const existing = this.events[existingIdx];
        const nextAssister = existing.assister ?? resolvedAssister;
        const nextFlashAssist = Boolean(nextAssister && (existing.flashAssist || flashAssist));
        const nextHeadshot = Boolean(existing.headshot || effectiveHeadshot);
        const nextWallbang = Boolean(existing.wallbang || effectiveWallbang);
        const nextThroughSmoke = Boolean(existing.throughSmoke || effectiveThroughSmoke);
        const nextNoScope = Boolean(existing.noScope || effectiveNoScope);
        const nextAttackerBlind = Boolean(existing.attackerBlind || effectiveAttackerBlind);
        const nextAttackerInAir = Boolean(existing.attackerInAir || effectiveAttackerInAir);
        const hasNewDetails =
          nextAssister !== existing.assister ||
          nextFlashAssist !== Boolean(existing.flashAssist) ||
          nextHeadshot !== Boolean(existing.headshot) ||
          nextWallbang !== Boolean(existing.wallbang) ||
          nextThroughSmoke !== Boolean(existing.throughSmoke) ||
          nextNoScope !== Boolean(existing.noScope) ||
          nextAttackerBlind !== Boolean(existing.attackerBlind) ||
          nextAttackerInAir !== Boolean(existing.attackerInAir);
        if (hasNewDetails) {
          this.events[existingIdx] = {
            ...existing,
            assister: nextAssister,
            flashAssist: nextFlashAssist,
            headshot: nextHeadshot,
            wallbang: nextWallbang,
            throughSmoke: nextThroughSmoke,
            noScope: nextNoScope,
            attackerBlind: nextAttackerBlind,
            attackerInAir: nextAttackerInAir,
          };
          return { changed: true, event: this.events[existingIdx] };
        }
      }
      return { changed: false };
    }
    this.recentKillDedupe.set(dedupeKey, nowMs);
    if (source !== 'TEST') {
      this.recentVictimLogKillAt.set(victimKey, nowMs);
    }

    const isTeamKill =
      parsed.isTeamKill ||
      Boolean(resolvedKiller.side && resolvedVictim.side && resolvedKiller.side === resolvedVictim.side);

    if (source === 'NETCON') this.netconLastKillAtMs = nowMs;
    if (source === 'SERVER_LOG') this.serverLogLastKillAtMs = nowMs;

    if (source !== 'TEST') {
      const gsiIdx = this.findRecentEventIndexForVictim(resolvedVictim, nowMs, 'GSI');
      if (gsiIdx >= 0) {
        const existing = this.events[gsiIdx];
        const mergedAssister = resolvedAssister ?? existing.assister ?? null;
        const mergedFlashAssist =
          mergedAssister && (flashAssist || Boolean(existing.flashAssist));
        this.events[gsiIdx] = {
          ...existing,
          source,
          killer: {
            ...(existing.killer ?? {}),
            ...resolvedKiller,
            steamId64: resolvedKiller.steamId64 ?? existing.killer?.steamId64,
            side: resolvedKiller.side ?? existing.killer?.side,
          },
          victim: {
            ...existing.victim,
            ...resolvedVictim,
            steamId64: resolvedVictim.steamId64 ?? existing.victim.steamId64,
            side: resolvedVictim.side ?? existing.victim.side,
          },
          assister: mergedAssister,
          flashAssist: Boolean(mergedFlashAssist),
          weapon: parsed.weapon,
          headshot: effectiveHeadshot || Boolean(existing.headshot),
          wallbang: effectiveWallbang || Boolean(existing.wallbang),
          throughSmoke: effectiveThroughSmoke || Boolean(existing.throughSmoke),
          noScope: effectiveNoScope || Boolean(existing.noScope),
          attackerBlind: effectiveAttackerBlind || Boolean(existing.attackerBlind),
          attackerInAir: effectiveAttackerInAir || Boolean(existing.attackerInAir),
          isSuicide: false,
          isTeamKill,
        };
        return { changed: true, event: this.events[gsiIdx] };
      }
    }

    this.seqCounter += 1;
    this.totalEventsParsed += 1;

    const ev: KillfeedEvent = {
      id: `kf-${nowMs}-${this.seqCounter}`,
      timestampMs: nowMs,
      expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
      timescaleApplied: true,
      roundNumber: ctx?.currentRound,
      source,
      killer: resolvedKiller,
      victim: resolvedVictim,
      assister: resolvedAssister,
      flashAssist,
      weapon: parsed.weapon,
      headshot: effectiveHeadshot,
      wallbang: effectiveWallbang,
      throughSmoke: effectiveThroughSmoke,
      noScope: effectiveNoScope,
      attackerBlind: effectiveAttackerBlind,
      attackerInAir: effectiveAttackerInAir,
      isSuicide: false,
      isTeamKill,
    };

    this.events = [...this.events, ev].slice(-this.config.maxEntries);
    return { changed: true, event: ev };
  }

  public recordMirvFrame(nowMs = Date.now()): void {
    this.mirvLastRxAtMs = nowMs;
  }

  public ingestMirvPlayerDeath(
    input: MirvPlayerDeathInput,
    ctx?: KillfeedPlayerLookupContext,
    nowMs = Date.now(),
  ): { changed: boolean; event?: KillfeedEvent } {
    this.mirvLastRxAtMs = nowMs;
    if (!this.config.enabled) {
      return { changed: false };
    }

    this.pruneExpired(nowMs);

    const resolvedVictim = resolvePlayerFromContext(input.victim, ctx);
    const victimKey = makePlayerLookupKey(resolvedVictim);
    const weapon = normalizeKillfeedWeapon(input.weapon);

    const resolvedKiller =
      !input.isSuicide && input.killer ? resolvePlayerFromContext(input.killer, ctx) : null;
    const killerKey = resolvedKiller ? makePlayerLookupKey(resolvedKiller) : '';

    const isSuicide =
      Boolean(input.isSuicide) ||
      !resolvedKiller ||
      (Boolean(resolvedKiller.steamId64 && resolvedVictim.steamId64)
        ? resolvedKiller.steamId64 === resolvedVictim.steamId64
        : killerKey === victimKey);

    const resolvedAssister =
      !isSuicide && input.assister ? resolvePlayerFromContext(input.assister, ctx) : null;
    const finalAssister =
      resolvedAssister &&
      makePlayerLookupKey(resolvedAssister) !== killerKey &&
      makePlayerLookupKey(resolvedAssister) !== victimKey
        ? resolvedAssister
        : null;

    const dedupeKey = isSuicide
      ? `mirv-suicide|${victimKey}|${weapon}`
      : `mirv-kill|${killerKey}|${victimKey}|${weapon}`;
    const lastSeen = this.recentKillDedupe.get(dedupeKey);
    if (lastSeen !== undefined && nowMs - lastSeen <= KILL_DEDUPE_WINDOW_MS) {
      return { changed: false };
    }
    this.recentKillDedupe.set(dedupeKey, nowMs);
    this.recentVictimLogKillAt.set(victimKey, nowMs);
    this.mirvLastKillAtMs = nowMs;

    const demoHint = !isSuicide
      ? findDemoKillHintForKill(resolvedVictim, resolvedKiller, ctx)
      : null;

    let mergedFinalAssister = finalAssister;
    if (
      !isSuicide &&
      !mergedFinalAssister &&
      demoHint &&
      (demoHint.assisterSteamId64 || demoHint.assisterName)
    ) {
      const hintAssister = resolvePlayerFromContext(
        {
          name: demoHint.assisterName || demoHint.assisterSteamId64 || 'Assister',
          steamId64: demoHint.assisterSteamId64 ?? null,
          side: demoHint.assisterSide ?? resolvedKiller?.side ?? null,
        },
        ctx,
      );
      if (
        makePlayerLookupKey(hintAssister) !== killerKey &&
        makePlayerLookupKey(hintAssister) !== victimKey
      ) {
        mergedFinalAssister = hintAssister;
      }
    }

    const liveGsiMods = !isSuicide
      ? this.inferLiveGsiKillModifiers(resolvedKiller, resolvedVictim, mergedFinalAssister, nowMs)
      : { attackerBlind: false, throughSmoke: false, flashAssist: false };

    const effectiveFlashAssist = Boolean(
      mergedFinalAssister &&
        (input.flashAssist || demoHint?.flashAssist || liveGsiMods.flashAssist),
    );
    const effectiveHeadshot = Boolean(input.headshot || demoHint?.headshot);
    const effectiveWallbang = Boolean(input.wallbang || demoHint?.wallbang);
    const effectiveThroughSmoke = Boolean(
      input.throughSmoke || demoHint?.throughSmoke || liveGsiMods.throughSmoke,
    );
    const effectiveNoScope = Boolean(input.noScope || demoHint?.noScope);
    const effectiveAttackerBlind = Boolean(
      input.attackerBlind || demoHint?.attackerBlind || liveGsiMods.attackerBlind,
    );
    const effectiveAttackerInAir = Boolean(input.attackerInAir || demoHint?.attackerInAir);

    const summary =
      input.rawSummary ||
      (isSuicide
        ? `[MIRV] ${resolvedVictim.name} (${weapon})`
        : `[MIRV] ${resolvedKiller?.name ?? 'Unknown'}${mergedFinalAssister ? ` + ${mergedFinalAssister.name}` : ''} -> ${resolvedVictim.name} (${weapon}${effectiveHeadshot ? ', HS' : ''}${effectiveWallbang ? ', WB' : ''}${effectiveThroughSmoke ? ', smoke' : ''}${effectiveNoScope ? ', noscope' : ''}${effectiveAttackerBlind ? ', blind' : ''}${effectiveAttackerInAir ? ', air' : ''})`);
    this.recordRawLine('MIRV', summary, true, nowMs);

    const isTeamKill =
      !isSuicide &&
      Boolean(resolvedKiller?.side && resolvedVictim.side && resolvedKiller.side === resolvedVictim.side);

    // Upgrade existing GSI fallback row or earlier log row for the same victim in-place
    const existingIdx = this.findRecentEventIndexForVictim(resolvedVictim, nowMs, 'GSI');
    if (existingIdx >= 0) {
      const existing = this.events[existingIdx];
      const nextAssister = mergedFinalAssister ?? existing.assister ?? null;
      this.events[existingIdx] = {
        ...existing,
        source: 'MIRV',
        killer: isSuicide
          ? null
          : {
              ...(existing.killer ?? {}),
              ...resolvedKiller!,
              steamId64: resolvedKiller!.steamId64 ?? existing.killer?.steamId64,
              side: resolvedKiller!.side ?? existing.killer?.side,
            },
        victim: {
          ...existing.victim,
          ...resolvedVictim,
          steamId64: resolvedVictim.steamId64 ?? existing.victim.steamId64,
          side: resolvedVictim.side ?? existing.victim.side,
        },
        assister: nextAssister,
        flashAssist: Boolean(nextAssister && (effectiveFlashAssist || existing.flashAssist)),
        weapon,
        headshot: Boolean(effectiveHeadshot || existing.headshot),
        wallbang: Boolean(effectiveWallbang || existing.wallbang),
        throughSmoke: Boolean(effectiveThroughSmoke || existing.throughSmoke),
        noScope: Boolean(effectiveNoScope || existing.noScope),
        attackerBlind: Boolean(effectiveAttackerBlind || existing.attackerBlind),
        attackerInAir: Boolean(effectiveAttackerInAir || existing.attackerInAir),
        dominated: Boolean(input.dominated || existing.dominated),
        revenge: Boolean(input.revenge || existing.revenge),
        isSuicide,
        isTeamKill,
      };
      return { changed: true, event: this.events[existingIdx] };
    }

    // If a non-MIRV log line already fired for this victim within the correlation window
    // (or a duplicate MIRV event fired within the tight dedupe window), enrich it in-place.
    // Never overwrite a distinct earlier MIRV death (e.g. warmup/DM respawn > 650ms later).
    const recentAnyIdx = this.findRecentEventIndexForVictim(resolvedVictim, nowMs);
    if (
      recentAnyIdx >= 0 &&
      this.events[recentAnyIdx].source !== 'TEST' &&
      (this.events[recentAnyIdx].source !== 'MIRV' ||
        Math.abs(nowMs - this.events[recentAnyIdx].timestampMs) <= KILL_DEDUPE_WINDOW_MS)
    ) {
      const existing = this.events[recentAnyIdx];
      const nextAssister = mergedFinalAssister ?? existing.assister ?? null;
      this.events[recentAnyIdx] = {
        ...existing,
        source: 'MIRV',
        killer: isSuicide ? null : resolvedKiller ?? existing.killer,
        victim: {
          ...existing.victim,
          ...resolvedVictim,
          steamId64: resolvedVictim.steamId64 ?? existing.victim.steamId64,
          side: resolvedVictim.side ?? existing.victim.side,
        },
        assister: nextAssister,
        flashAssist: Boolean(nextAssister && (effectiveFlashAssist || existing.flashAssist)),
        weapon,
        headshot: Boolean(effectiveHeadshot || existing.headshot),
        wallbang: Boolean(effectiveWallbang || existing.wallbang),
        throughSmoke: Boolean(effectiveThroughSmoke || existing.throughSmoke),
        noScope: Boolean(effectiveNoScope || existing.noScope),
        attackerBlind: Boolean(effectiveAttackerBlind || existing.attackerBlind),
        attackerInAir: Boolean(effectiveAttackerInAir || existing.attackerInAir),
        dominated: Boolean(input.dominated || existing.dominated),
        revenge: Boolean(input.revenge || existing.revenge),
        isSuicide,
        isTeamKill,
      };
      return { changed: true, event: this.events[recentAnyIdx] };
    }

    this.seqCounter += 1;
    this.totalEventsParsed += 1;

    const ev: KillfeedEvent = {
      id: `kf-${nowMs}-${this.seqCounter}`,
      timestampMs: nowMs,
      expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
      timescaleApplied: true,
      roundNumber: ctx?.currentRound,
      source: 'MIRV',
      killer: isSuicide ? null : resolvedKiller,
      victim: resolvedVictim,
      assister: mergedFinalAssister,
      flashAssist: effectiveFlashAssist,
      weapon,
      headshot: effectiveHeadshot,
      wallbang: effectiveWallbang,
      throughSmoke: effectiveThroughSmoke,
      noScope: effectiveNoScope,
      attackerBlind: effectiveAttackerBlind,
      attackerInAir: effectiveAttackerInAir,
      dominated: Boolean(input.dominated),
      revenge: Boolean(input.revenge),
      isSuicide,
      isTeamKill,
    };

    this.events = [...this.events, ev].slice(-this.config.maxEntries);
    return { changed: true, event: ev };
  }

  public ingestGsiSnapshot(
    payload: RawCs2GsiPayload,
    ctx?: KillfeedPlayerLookupContext,
    nowMs = Date.now(),
  ): { changed: boolean; events: KillfeedEvent[] } {
    if (!this.config.enabled) {
      return { changed: false, events: [] };
    }
    const rawAllPlayers = payload?.allplayers;
    if (!rawAllPlayers || typeof rawAllPlayers !== 'object') {
      return { changed: false, events: [] };
    }

    this.gsiLastRxAtMs = nowMs;
    this.pruneExpired(nowMs);

    const mapName = (payload.map?.name ?? '').trim();
    const mapPhase = (payload.map?.phase ?? '').trim().toLowerCase();
    const roundPhase = (payload.round?.phase ?? '').trim().toLowerCase();
    const roundNum = Math.max(0, Math.round(parseFiniteNum(payload.map?.round, 0)));
    const bombState = (payload.bomb?.state ?? payload.round?.bomb ?? '').trim().toLowerCase();

    const curMap = new Map<string, GsiPlayerSnapshot>();
    let curTotalDeaths = 0;
    for (const [steamId64, rawPlayer] of Object.entries(rawAllPlayers)) {
      if (!rawPlayer || typeof rawPlayer !== 'object') continue;
      const side: TeamSide | null =
        rawPlayer.team === 'CT' ? 'CT' : rawPlayer.team === 'T' ? 'T' : null;
      const resolvedRef = resolvePlayerFromContext(
        {
          name:
            typeof rawPlayer.name === 'string' && rawPlayer.name.trim()
              ? rawPlayer.name.trim()
              : steamId64,
          steamId64,
          side,
        },
        ctx,
      );
      const deaths = Math.max(0, Math.round(parseFiniteNum(rawPlayer.match_stats?.deaths, 0)));
      curTotalDeaths += deaths;
      curMap.set(steamId64, {
        steamId64,
        name: resolvedRef.name,
        side: resolvedRef.side ?? side,
        health: Math.max(0, Math.round(parseFiniteNum(rawPlayer.state?.health, 0))),
        kills: Math.round(parseFiniteNum(rawPlayer.match_stats?.kills, 0)),
        assists: Math.max(0, Math.round(parseFiniteNum(rawPlayer.match_stats?.assists, 0))),
        deaths,
        roundKills: Math.max(0, Math.round(parseFiniteNum(rawPlayer.state?.round_kills, 0))),
        roundKillhs: Math.max(0, Math.round(parseFiniteNum(rawPlayer.state?.round_killhs, 0))),
        flashed: Math.max(0, Math.round(parseFiniteNum(rawPlayer.state?.flashed, 0))),
        burning: Math.max(0, Math.round(parseFiniteNum(rawPlayer.state?.burning, 0))),
        smoked: Math.max(0, Math.round(parseFiniteNum(rawPlayer.state?.smoked, 0))),
        activeWeapon: extractActiveWeaponFromGsiWeapons(rawPlayer.weapons),
        primaryFirearm: extractPrimaryFirearmFromGsiWeapons(rawPlayer.weapons),
        grenadeCounts: extractGrenadeCountsFromGsiWeapons(rawPlayer.weapons),
        pos: parseGsiPosVec3(rawPlayer.position),
      });
    }

    if (curMap.size === 0) {
      return { changed: false, events: [] };
    }

    let prevTotalDeaths = 0;
    for (const prev of this.gsiPlayers.values()) {
      prevTotalDeaths += prev.deaths;
    }

    const mapChanged = Boolean(
      this.gsiBaselineMap && mapName && mapName !== this.gsiBaselineMap,
    );
    const roundSeeked = Boolean(
      this.gsiBaselineRound > 0 &&
        roundNum > 0 &&
        (roundNum < this.gsiBaselineRound || roundNum > this.gsiBaselineRound + 1),
    );
    const deathsRewound = this.gsiPlayers.size > 0 && curTotalDeaths < prevTotalDeaths;
    const nonCombatPhase =
      mapPhase === 'warmup' ||
      mapPhase === 'gameover' ||
      roundPhase === 'freezetime' ||
      (roundPhase !== 'live' && roundPhase !== 'over');

    if (this.gsiPlayers.size === 0 || mapChanged || roundSeeked || deathsRewound || nonCombatPhase) {
      if (mapChanged || roundSeeked || deathsRewound || nonCombatPhase) {
        this.recentGsiFlashed.clear();
        this.recentGsiBurning.clear();
        this.trackedGsiGrenades.clear();
        this.recentGsiGrenadeThrows = [];
        this.lastActiveSmokePositions = [];
        this.lastActiveSmokeTimestampMs = 0;
      }
      if (mapChanged || roundSeeked || deathsRewound) {
        this.recentVictimGsiKillAt.clear();
        this.recentVictimLogKillAt.clear();
      }
      for (const snap of curMap.values()) {
        if (snap.flashed > 0 && snap.health > 0) {
          this.recentGsiFlashed.set(snap.steamId64, { value: snap.flashed, timestampMs: nowMs });
        }
        if (snap.burning > 0 && snap.health > 0) {
          this.recentGsiBurning.set(snap.steamId64, { value: snap.burning, timestampMs: nowMs });
        }
      }
      this.gsiPlayers = curMap;
      if (mapName) this.gsiBaselineMap = mapName;
      this.gsiBaselineRound = roundNum;
      this.gsiBaselineBombState = bombState;
      return { changed: false, events: [] };
    }

    // Detect per-player grenade throws (inventory count decreased between ticks)
    this.recentGsiGrenadeThrows = this.recentGsiGrenadeThrows.filter(
      (t) => nowMs - t.timestampMs <= GSI_GRENADE_THROW_RETENTION_MS,
    );
    for (const cur of curMap.values()) {
      const prev = this.gsiPlayers.get(cur.steamId64);
      if (!prev || prev.health <= 0) continue;
      // Ignore weapon drops when a player dies on this exact tick (dying clears inventory)
      if (cur.health <= 0) continue;
      for (const gw of TRACKED_GRENADE_WEAPONS) {
        if (prev.grenadeCounts[gw] > cur.grenadeCounts[gw]) {
          this.recentGsiGrenadeThrows.push({
            steamId64: cur.steamId64,
            weapon: gw,
            timestampMs: nowMs,
          });
        }
      }
    }

    // Track active & just-detonated grenades (inferno, frag, firebomb, smoke, flashbang, decoy)
    const activeSmokePositions: Array<{ x: number; y: number; z: number }> = [];
    const rawG = payload.grenades ?? payload.allgrenades;
    if (rawG && typeof rawG === 'object') {
      const seenGrenadeIds = new Set<string>();
      for (const [gid, g] of Object.entries(rawG)) {
        if (!g || typeof g !== 'object') continue;
        const kind = classifyGsiGrenadeEntityKind(String(g.type ?? ''));
        if (!kind) continue;
        seenGrenadeIds.add(gid);
        const eff = parseFiniteNum(g.effecttime, 0);
        const pos = parseGsiPosVec3(g.position);
        const flames: Array<{ x: number; y: number; z: number }> = [];
        if (kind === 'inferno' && g.flames && typeof g.flames === 'object') {
          for (const rawFlame of Object.values(g.flames)) {
            const fp = parseGsiPosVec3(rawFlame);
            if (fp) flames.push(fp);
          }
        }
        const owner = typeof g.owner === 'string' ? g.owner.trim() : '';
        this.trackedGsiGrenades.set(gid, {
          id: gid,
          kind,
          owner,
          pos,
          flames,
          effecttime: eff,
          lastSeenAtMs: nowMs,
          disappearedAtMs: null,
        });
        if (kind === 'smoke' && eff > 0 && pos) {
          activeSmokePositions.push(pos);
        }
      }
      // Mark grenades that disappeared on this tick (e.g., HE detonated, firebomb burst)
      for (const [gid, tracked] of this.trackedGsiGrenades.entries()) {
        if (!seenGrenadeIds.has(gid) && tracked.disappearedAtMs === null) {
          tracked.disappearedAtMs = nowMs;
        }
        if (nowMs - tracked.lastSeenAtMs > GSI_GRENADE_ENTITY_RETENTION_MS) {
          this.trackedGsiGrenades.delete(gid);
        }
      }
    } else {
      for (const [gid, tracked] of this.trackedGsiGrenades.entries()) {
        if (nowMs - tracked.lastSeenAtMs > GSI_GRENADE_ENTITY_RETENTION_MS) {
          this.trackedGsiGrenades.delete(gid);
        }
      }
    }
    if (activeSmokePositions.length > 0 || rawG !== undefined) {
      this.lastActiveSmokePositions = activeSmokePositions;
      this.lastActiveSmokeTimestampMs = nowMs;
    }

    // Collect newly killed victims: separate brand-new GSI kills from recent console/NetCon kills
    // that still need in-place GSI modifier enrichment (blind, smoke, headshot, flash-assist, demo hints)
    const victims: Array<{ cur: GsiPlayerSnapshot; prev: GsiPlayerSnapshot }> = [];
    const victimsToEnrich: Array<{
      cur: GsiPlayerSnapshot;
      prev: GsiPlayerSnapshot;
      eventIdx: number;
    }> = [];
    for (const cur of curMap.values()) {
      const prev = this.gsiPlayers.get(cur.steamId64);
      if (!prev) continue;
      const diedNow = (prev.health > 0 && cur.health <= 0) || cur.deaths > prev.deaths;
      if (!diedNow) continue;

      const victimRef: KillfeedPlayerRef = {
        name: cur.name,
        steamId64: cur.steamId64,
        side: cur.side,
      };
      const victimKey = makePlayerLookupKey(victimRef);
      const recentLogAt = this.recentVictimLogKillAt.get(victimKey);
      const recentGsiAt = this.recentVictimGsiKillAt.get(victimKey);
      const existingIdx = this.findRecentEventIndexForVictim(victimRef, nowMs);

      if (
        existingIdx >= 0 &&
        this.events[existingIdx].source !== 'GSI' &&
        this.events[existingIdx].source !== 'TEST' &&
        !this.events[existingIdx].isSuicide
      ) {
        victimsToEnrich.push({ cur, prev, eventIdx: existingIdx });
        continue;
      }

      if (
        (recentLogAt !== undefined && nowMs - recentLogAt <= LOG_GSI_CORRELATION_WINDOW_MS) ||
        (recentGsiAt !== undefined && nowMs - recentGsiAt <= LOG_GSI_CORRELATION_WINDOW_MS) ||
        existingIdx >= 0
      ) {
        continue;
      }

      victims.push({ cur, prev });
    }

    const emitted: KillfeedEvent[] = [];
    let anyEnriched = false;
    if (victims.length > 0 || victimsToEnrich.length > 0) {
      interface KillerPoolItem {
        cur: GsiPlayerSnapshot;
        prev: GsiPlayerSnapshot;
        remaining: number;
        hsRemaining: number;
        isTeamKill: boolean;
      }
      const killerPool: KillerPoolItem[] = [];
      const assisterPool: Array<{ cur: GsiPlayerSnapshot; remaining: number }> = [];

      for (const cur of curMap.values()) {
        const prev = this.gsiPlayers.get(cur.steamId64);
        if (!prev) continue;

        const normalKillDelta = Math.max(cur.kills - prev.kills, cur.roundKills - prev.roundKills, 0);
        const hsDelta = Math.max(cur.roundKillhs - prev.roundKillhs, 0);
        const selfDiedThisTick = (prev.health > 0 && cur.health <= 0) || cur.deaths > prev.deaths;
        // Committing suicide in CS2 decrements match_stats.kills by 1; subtract that self-penalty
        // when the player themselves died on this tick so suicides are never misattributed as teamkills.
        const rawNegativeKills = normalKillDelta === 0 && cur.kills < prev.kills ? prev.kills - cur.kills : 0;
        const teamKillDelta = Math.max(0, rawNegativeKills - (selfDiedThisTick ? 1 : 0));
        const totalKills = normalKillDelta + teamKillDelta;
        if (totalKills > 0) {
          killerPool.push({
            cur,
            prev,
            remaining: totalKills,
            hsRemaining: hsDelta,
            isTeamKill: teamKillDelta > 0,
          });
        }

        const assistDelta = Math.max(cur.assists - prev.assists, 0);
        if (assistDelta > 0) {
          assisterPool.push({ cur, remaining: assistDelta });
        }
      }

      // First, enrich any existing Console/NetCon/MIRV kill events for victims that just died on GSI
      // without ever creating a duplicate row.
      for (const { cur: victimCur, prev: victimPrev, eventIdx } of victimsToEnrich) {
        const existing = this.events[eventIdx];
        if (!existing || existing.isSuicide) continue;

        const victimRef: KillfeedPlayerRef = {
          name: existing.victim.name || victimCur.name,
          steamId64: existing.victim.steamId64 ?? victimCur.steamId64,
          side: existing.victim.side ?? victimCur.side,
        };
        const victimKey = makePlayerLookupKey(victimRef);

        const existingKillerCur = this.findGsiPlayerByRef(existing.killer, curMap);
        const existingKillerPrev = existingKillerCur
          ? this.gsiPlayers.get(existingKillerCur.steamId64) ?? null
          : this.findGsiPlayerByRef(existing.killer, this.gsiPlayers);

        const pooledKiller = existingKillerCur
          ? killerPool.find((k) => k.remaining > 0 && k.cur.steamId64 === existingKillerCur.steamId64)
          : killerPool.find(
              (k) =>
                k.remaining > 0 &&
                !k.isTeamKill &&
                k.cur.steamId64 !== victimCur.steamId64 &&
                (!k.cur.side || !victimCur.side || k.cur.side !== victimCur.side),
            );

        let gsiHeadshot = false;
        if (pooledKiller) {
          pooledKiller.remaining -= 1;
          if (pooledKiller.hsRemaining > 0) {
            pooledKiller.hsRemaining -= 1;
            gsiHeadshot = true;
          }
        }

        const killerCur = pooledKiller?.cur ?? existingKillerCur;
        const killerPrev = pooledKiller?.prev ?? existingKillerPrev;
        const killerSteamId = killerCur?.steamId64 ?? killerPrev?.steamId64 ?? existing.killer?.steamId64 ?? null;

        let nextAssister = existing.assister ?? null;
        if (!nextAssister) {
          const matchedAssister = assisterPool.find(
            (a) =>
              a.remaining > 0 &&
              a.cur.steamId64 !== killerSteamId &&
              a.cur.steamId64 !== victimCur.steamId64 &&
              (!a.cur.side || !victimCur.side || a.cur.side !== victimCur.side),
          );
          if (matchedAssister) {
            matchedAssister.remaining -= 1;
            nextAssister = {
              name: matchedAssister.cur.name,
              steamId64: matchedAssister.cur.steamId64,
              side: matchedAssister.cur.side,
            };
          }
        }

        const demoHint = findDemoKillHintForKill(victimRef, existing.killer, ctx);
        if (!nextAssister && demoHint && (demoHint.assisterSteamId64 || demoHint.assisterName)) {
          const hintAssister = resolvePlayerFromContext(
            {
              name: demoHint.assisterName || demoHint.assisterSteamId64 || 'Assister',
              steamId64: demoHint.assisterSteamId64 ?? null,
              side: demoHint.assisterSide ?? existing.killer?.side ?? null,
            },
            ctx,
          );
          const killerKey = existing.killer ? makePlayerLookupKey(existing.killer) : '';
          if (
            makePlayerLookupKey(hintAssister) !== killerKey &&
            makePlayerLookupKey(hintAssister) !== victimKey
          ) {
            nextAssister = hintAssister;
          }
        }

        const killerRecentFlash = this.getRecentFlashPeak(killerSteamId, nowMs);
        const victimRecentFlash = this.getRecentFlashPeak(victimCur.steamId64, nowMs);
        const gsiAttackerBlind =
          Math.max(killerPrev?.flashed ?? 0, killerCur?.flashed ?? 0, killerRecentFlash) >=
          GSI_ATTACKER_BLIND_THRESHOLD;
        const gsiThroughSmoke =
          victimPrev.smoked >= 100 ||
          victimCur.smoked >= 100 ||
          (killerPrev?.smoked ?? 0) >= 100 ||
          (killerCur?.smoked ?? 0) >= 100 ||
          segmentIntersectsSmokeCloud(
            killerCur?.pos ?? killerPrev?.pos,
            victimPrev.pos ?? victimCur.pos,
            activeSmokePositions,
          );
        const gsiFlashAssist = Boolean(
          nextAssister &&
            Math.max(victimPrev.flashed, victimCur.flashed, victimRecentFlash) >=
              GSI_VICTIM_FLASH_ASSIST_THRESHOLD,
        );

        const nextFlashAssist = Boolean(
          nextAssister &&
            (existing.flashAssist || gsiFlashAssist || Boolean(demoHint?.flashAssist)),
        );
        const nextHeadshot = Boolean(existing.headshot || gsiHeadshot || Boolean(demoHint?.headshot));
        const nextWallbang = Boolean(existing.wallbang || Boolean(demoHint?.wallbang));
        const nextThroughSmoke = Boolean(
          existing.throughSmoke || gsiThroughSmoke || Boolean(demoHint?.throughSmoke),
        );
        const nextNoScope = Boolean(existing.noScope || Boolean(demoHint?.noScope));
        const nextAttackerBlind = Boolean(
          existing.attackerBlind || gsiAttackerBlind || Boolean(demoHint?.attackerBlind),
        );
        const nextAttackerInAir = Boolean(existing.attackerInAir || Boolean(demoHint?.attackerInAir));

        const hasNewDetails =
          nextAssister !== existing.assister ||
          nextFlashAssist !== Boolean(existing.flashAssist) ||
          nextHeadshot !== Boolean(existing.headshot) ||
          nextWallbang !== Boolean(existing.wallbang) ||
          nextThroughSmoke !== Boolean(existing.throughSmoke) ||
          nextNoScope !== Boolean(existing.noScope) ||
          nextAttackerBlind !== Boolean(existing.attackerBlind) ||
          nextAttackerInAir !== Boolean(existing.attackerInAir);

        if (hasNewDetails) {
          this.events[eventIdx] = {
            ...existing,
            assister: nextAssister,
            flashAssist: nextFlashAssist,
            headshot: nextHeadshot,
            wallbang: nextWallbang,
            throughSmoke: nextThroughSmoke,
            noScope: nextNoScope,
            attackerBlind: nextAttackerBlind,
            attackerInAir: nextAttackerInAir,
          };
          anyEnriched = true;
        }
      }

      const bombExploded = bombState === 'exploded' || this.gsiBaselineBombState === 'exploded';

      for (const { cur: victimCur, prev: victimPrev } of victims) {
        const victimRef: KillfeedPlayerRef = {
          name: victimCur.name,
          steamId64: victimCur.steamId64,
          side: victimCur.side,
        };
        const victimKey = makePlayerLookupKey(victimRef);

        // Prefer opposing killer with kill credit first, then teamkill if applicable
        let matchedKiller = killerPool.find(
          (k) =>
            k.remaining > 0 &&
            !k.isTeamKill &&
            k.cur.steamId64 !== victimCur.steamId64 &&
            (!k.cur.side || !victimCur.side || k.cur.side !== victimCur.side),
        );
        if (!matchedKiller) {
          matchedKiller = killerPool.find(
            (k) =>
              k.remaining > 0 &&
              k.isTeamKill &&
              k.cur.steamId64 !== victimCur.steamId64 &&
              k.cur.side !== null &&
              k.cur.side === victimCur.side,
          );
        }

        if (!matchedKiller) {
          const victimPos = victimPrev.pos ?? victimCur.pos ?? null;
          const selfBurn =
            victimPrev.burning > 0 ||
            victimCur.burning > 0 ||
            this.getRecentBurnPeak(victimCur.steamId64, nowMs) > 0 ||
            this.hasNearbyInferno(victimPos, null, nowMs, 175);
          const selfFrag =
            !selfBurn && this.hasRecentFragDetonation(victimPos, null, nowMs, 380);
          const weapon = bombExploded
            ? 'c4'
            : selfBurn
            ? 'inferno'
            : selfFrag
            ? 'hegrenade'
            : 'world';
          this.seqCounter += 1;
          this.totalEventsParsed += 1;
          this.gsiLastKillAtMs = nowMs;
          this.recentVictimGsiKillAt.set(victimKey, nowMs);

          const suicideEvent: KillfeedEvent = {
            id: `kf-${nowMs}-${this.seqCounter}`,
            timestampMs: nowMs,
            expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
            timescaleApplied: true,
            roundNumber: roundNum > 0 ? roundNum : ctx?.currentRound,
            source: 'GSI',
            killer: null,
            victim: victimRef,
            assister: null,
            flashAssist: false,
            weapon,
            isSuicide: true,
          };
          this.events = [...this.events, suicideEvent].slice(-this.config.maxEntries);
          emitted.push(suicideEvent);
          continue;
        }

        matchedKiller.remaining -= 1;
        const isHeadshot = matchedKiller.hsRemaining > 0;
        if (isHeadshot) {
          matchedKiller.hsRemaining -= 1;
        }

        const killerRef: KillfeedPlayerRef = {
          name: matchedKiller.cur.name,
          steamId64: matchedKiller.cur.steamId64,
          side: matchedKiller.cur.side,
        };

        // Match assister on opposing team from victim and distinct from killer
        const matchedAssister = assisterPool.find(
          (a) =>
            a.remaining > 0 &&
            a.cur.steamId64 !== matchedKiller!.cur.steamId64 &&
            a.cur.steamId64 !== victimCur.steamId64 &&
            (!a.cur.side || !victimCur.side || a.cur.side !== victimCur.side),
        );
        let assisterRef: KillfeedPlayerRef | null = null;
        let flashAssist = false;
        const victimRecentFlash = this.getRecentFlashPeak(victimCur.steamId64, nowMs);
        if (matchedAssister) {
          matchedAssister.remaining -= 1;
          assisterRef = {
            name: matchedAssister.cur.name,
            steamId64: matchedAssister.cur.steamId64,
            side: matchedAssister.cur.side,
          };
          flashAssist =
            Math.max(victimPrev.flashed, victimCur.flashed, victimRecentFlash) >=
            GSI_VICTIM_FLASH_ASSIST_THRESHOLD;
        }

        // Enrich GSI-synthesized kills with exact demo player_death modifiers when a pre-analysed
        // or parsed demo timeline for the active map & round is loaded.
        const demoHint = findDemoKillHintForKill(victimRef, killerRef, ctx);
        if (!assisterRef && demoHint && (demoHint.assisterSteamId64 || demoHint.assisterName)) {
          const hintAssister = resolvePlayerFromContext(
            {
              name: demoHint.assisterName || demoHint.assisterSteamId64 || 'Assister',
              steamId64: demoHint.assisterSteamId64 ?? null,
              side: demoHint.assisterSide ?? killerRef.side ?? null,
            },
            ctx,
          );
          if (
            makePlayerLookupKey(hintAssister) !== makePlayerLookupKey(killerRef) &&
            makePlayerLookupKey(hintAssister) !== victimKey
          ) {
            assisterRef = hintAssister;
            flashAssist = Boolean(demoHint.flashAssist);
          }
        } else if (assisterRef && demoHint && typeof demoHint.flashAssist === 'boolean') {
          flashAssist = demoHint.flashAssist || flashAssist;
        }

        const killerRecentFlash = this.getRecentFlashPeak(matchedKiller.cur.steamId64, nowMs);
        const attackerBlind =
          Math.max(matchedKiller.prev.flashed, matchedKiller.cur.flashed, killerRecentFlash) >=
            GSI_ATTACKER_BLIND_THRESHOLD ||
          Boolean(demoHint?.attackerBlind);
        const inferredThroughSmoke =
          Boolean(demoHint?.throughSmoke) ||
          victimPrev.smoked >= 100 ||
          victimCur.smoked >= 100 ||
          matchedKiller.prev.smoked >= 100 ||
          matchedKiller.cur.smoked >= 100 ||
          segmentIntersectsSmokeCloud(
            matchedKiller.cur.pos ?? matchedKiller.prev.pos,
            victimPrev.pos ?? victimCur.pos,
            activeSmokePositions,
          );
        const resolvedWeapon =
          demoHint?.weapon && demoHint.weapon.trim().length > 0
            ? normalizeKillfeedWeapon(demoHint.weapon)
            : this.inferGsiKillWeapon({
                killerCur: matchedKiller.cur,
                killerPrev: matchedKiller.prev,
                victimCur,
                victimPrev,
                isHeadshot,
                nowMs,
              });
        const isTeamKill =
          matchedKiller.isTeamKill ||
          Boolean(killerRef.side && victimRef.side && killerRef.side === victimRef.side);

        this.seqCounter += 1;
        this.totalEventsParsed += 1;
        this.gsiLastKillAtMs = nowMs;
        this.recentVictimGsiKillAt.set(victimKey, nowMs);

        const killEvent: KillfeedEvent = {
          id: `kf-${nowMs}-${this.seqCounter}`,
          timestampMs: nowMs,
          expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
          timescaleApplied: true,
          roundNumber: roundNum > 0 ? roundNum : ctx?.currentRound,
          source: 'GSI',
          killer: killerRef,
          victim: victimRef,
          assister: assisterRef,
          flashAssist: Boolean(assisterRef && flashAssist),
          weapon: resolvedWeapon,
          headshot: isHeadshot || Boolean(demoHint?.headshot),
          wallbang: Boolean(demoHint?.wallbang),
          throughSmoke: inferredThroughSmoke,
          noScope: Boolean(demoHint?.noScope),
          attackerBlind,
          attackerInAir: Boolean(demoHint?.attackerInAir),
          isSuicide: false,
          isTeamKill,
        };

        this.events = [...this.events, killEvent].slice(-this.config.maxEntries);
        emitted.push(killEvent);
      }
    }

    // Record fresh flash & burn peaks for living players so brief trade-death/tick-jitter kills still register
    for (const snap of curMap.values()) {
      if (snap.health > 0 && snap.flashed > 0) {
        const existingPeak = this.recentGsiFlashed.get(snap.steamId64);
        const nextVal =
          existingPeak && nowMs - existingPeak.timestampMs <= GSI_FLASH_RECENT_WINDOW_MS
            ? Math.max(snap.flashed, existingPeak.value)
            : snap.flashed;
        this.recentGsiFlashed.set(snap.steamId64, { value: nextVal, timestampMs: nowMs });
      } else if (snap.health <= 0) {
        const existingPeak = this.recentGsiFlashed.get(snap.steamId64);
        if (existingPeak && nowMs - existingPeak.timestampMs > GSI_FLASH_RECENT_WINDOW_MS) {
          this.recentGsiFlashed.delete(snap.steamId64);
        }
      }
      if (snap.health > 0 && snap.burning > 0) {
        const existingBurn = this.recentGsiBurning.get(snap.steamId64);
        const nextBurn =
          existingBurn && nowMs - existingBurn.timestampMs <= GSI_BURN_RECENT_WINDOW_MS
            ? Math.max(snap.burning, existingBurn.value)
            : snap.burning;
        this.recentGsiBurning.set(snap.steamId64, { value: nextBurn, timestampMs: nowMs });
      } else if (snap.health <= 0) {
        const existingBurn = this.recentGsiBurning.get(snap.steamId64);
        if (existingBurn && nowMs - existingBurn.timestampMs > GSI_BURN_RECENT_WINDOW_MS) {
          this.recentGsiBurning.delete(snap.steamId64);
        }
      }
    }

    this.gsiPlayers = curMap;
    if (mapName) this.gsiBaselineMap = mapName;
    this.gsiBaselineRound = roundNum;
    this.gsiBaselineBombState = bombState;

    return { changed: emitted.length > 0 || anyEnriched, events: emitted };
  }

  public emitSimulatedKill(
    preset: 'AWP_TRICKSHOT' | 'RIFLE_HEADSHOT' | 'FLASH_ASSIST' | 'KNIFE' | 'C4_SUICIDE',
    ctx?: KillfeedPlayerLookupContext,
    nowMs = Date.now(),
  ): KillfeedEvent {
    const live = ctx?.livePlayers ?? [];
    const ctCandidate = live.find((p) => p.teamSide === 'CT');
    const tCandidate = live.find((p) => p.teamSide === 'T');
    const secondCt = live.find((p) => p.teamSide === 'CT' && p.steamId64 !== ctCandidate?.steamId64);

    const killerBase: KillfeedPlayerRef = ctCandidate
      ? { name: ctCandidate.name, steamId64: ctCandidate.steamId64, side: 'CT' }
      : { name: 'ZywOo', side: 'CT' };
    const victimBase: KillfeedPlayerRef = tCandidate
      ? { name: tCandidate.name, steamId64: tCandidate.steamId64, side: 'T' }
      : { name: 'donk', side: 'T' };
    const assisterBase: KillfeedPlayerRef = secondCt
      ? { name: secondCt.name, steamId64: secondCt.steamId64, side: 'CT' }
      : { name: 'apEX', side: 'CT' };

    const resolvedKiller = resolvePlayerFromContext(killerBase, ctx);
    const resolvedVictim = resolvePlayerFromContext(victimBase, ctx);
    const resolvedAssister = resolvePlayerFromContext(assisterBase, ctx);

    this.seqCounter += 1;
    this.totalEventsParsed += 1;

    let ev: KillfeedEvent;
    if (preset === 'C4_SUICIDE') {
      ev = {
        id: `kf-${nowMs}-${this.seqCounter}`,
        timestampMs: nowMs,
        expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
        timescaleApplied: true,
        roundNumber: ctx?.currentRound,
        source: 'TEST',
        killer: null,
        victim: resolvedVictim,
        weapon: 'c4',
        isSuicide: true,
      };
    } else if (preset === 'KNIFE') {
      ev = {
        id: `kf-${nowMs}-${this.seqCounter}`,
        timestampMs: nowMs,
        expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
        timescaleApplied: true,
        roundNumber: ctx?.currentRound,
        source: 'TEST',
        killer: resolvedVictim,
        victim: resolvedKiller,
        weapon: 'knife_karambit',
      };
    } else if (preset === 'FLASH_ASSIST') {
      ev = {
        id: `kf-${nowMs}-${this.seqCounter}`,
        timestampMs: nowMs,
        expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
        timescaleApplied: true,
        roundNumber: ctx?.currentRound,
        source: 'TEST',
        killer: resolvedKiller,
        victim: resolvedVictim,
        assister: resolvedAssister,
        flashAssist: true,
        weapon: 'm4a1_silencer',
        headshot: true,
      };
    } else if (preset === 'RIFLE_HEADSHOT') {
      ev = {
        id: `kf-${nowMs}-${this.seqCounter}`,
        timestampMs: nowMs,
        expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
        timescaleApplied: true,
        roundNumber: ctx?.currentRound,
        source: 'TEST',
        killer: resolvedVictim,
        victim: resolvedKiller,
        weapon: 'ak47',
        headshot: true,
        throughSmoke: true,
      };
    } else {
      ev = {
        id: `kf-${nowMs}-${this.seqCounter}`,
        timestampMs: nowMs,
        expiresAtMs: nowMs + this.getScaledEntryDurationMs(),
        timescaleApplied: true,
        roundNumber: ctx?.currentRound,
        source: 'TEST',
        killer: resolvedKiller,
        victim: resolvedVictim,
        assister: resolvedAssister,
        flashAssist: true,
        weapon: 'awp',
        headshot: true,
        wallbang: true,
        throughSmoke: true,
        noScope: true,
        attackerBlind: true,
      };
    }

    this.events = [...this.events, ev].slice(-this.config.maxEntries);
    return ev;
  }

  public getStatus(runtime: {
    detectedConsoleLogPaths: string[];
    activeConsoleLogPath: string | null;
    consoleLogWatching: boolean;
    consoleLogError: string | null;
    netconConnected: boolean;
    netconPort: number;
    netconLastRxAtMs: number | null;
    mirvConnected?: boolean;
    mirvClientCount?: number;
  }): KillfeedServiceStatus {
    const mirvConnected = Boolean(runtime.mirvConnected);
    const hasActiveSource =
      mirvConnected ||
      runtime.consoleLogWatching ||
      runtime.netconConnected ||
      this.serverLogLastRxAtMs !== null ||
      this.gsiLastRxAtMs !== null;

    return {
      config: this.getConfig(),
      detectedConsoleLogPaths: [...runtime.detectedConsoleLogPaths],
      activeConsoleLogPath: runtime.activeConsoleLogPath,
      consoleLogWatching: runtime.consoleLogWatching,
      consoleLogLastLineAtMs: this.consoleLogLastLineAtMs,
      consoleLogError: runtime.consoleLogError,
      netconListening: this.config.netconAutoListen,
      netconConnected: runtime.netconConnected,
      netconPort: runtime.netconPort,
      netconLastRxAtMs: runtime.netconLastRxAtMs,
      netconLastKillAtMs: this.netconLastKillAtMs,
      serverLogEndpointPath: '/api/killfeed/server-log',
      serverLogLastRxAtMs: this.serverLogLastRxAtMs,
      serverLogLastKillAtMs: this.serverLogLastKillAtMs,
      mirvEndpointPath: '/mirv',
      mirvConnected,
      mirvClientCount: runtime.mirvClientCount ?? (mirvConnected ? 1 : 0),
      mirvLastRxAtMs: this.mirvLastRxAtMs,
      mirvLastKillAtMs: this.mirvLastKillAtMs,
      gsiLastRxAtMs: this.gsiLastRxAtMs,
      gsiLastKillAtMs: this.gsiLastKillAtMs,
      totalEventsParsed: this.totalEventsParsed,
      hasActiveSource,
      recentRawLines: [...this.recentRawLines],
    };
  }
}

export class ConsoleLogTailer {
  private configuredPath = '';
  private extraHints: string[] = [];
  private activePath: string | null = null;
  private lastOffset = 0;
  private remainder = '';
  private lastError: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly onLine: (line: string) => void;

  constructor(onLine: (line: string) => void) {
    this.onLine = onLine;
  }

  public setHintPaths(hints: Array<string | null | undefined>): void {
    this.extraHints = hints.filter((h): h is string => typeof h === 'string' && h.trim().length > 0);
  }

  public setConfiguredPath(rawPath: string): { ok: true } | { ok: false; error: string } {
    const clean = rawPath.trim();
    if (!clean) {
      this.configuredPath = '';
      this.activePath = null;
      this.lastOffset = 0;
      this.remainder = '';
      this.lastError = null;
      return { ok: true };
    }
    const validated = validateConsoleLogFilePath(clean);
    if (!validated.ok) {
      this.lastError = validated.error;
      return validated;
    }
    if (this.configuredPath !== validated.resolvedPath) {
      this.configuredPath = validated.resolvedPath;
      this.activePath = null;
      this.lastOffset = 0;
      this.remainder = '';
      this.lastError = null;
    }
    return { ok: true };
  }

  public resolveTargetPath(): string | null {
    if (this.configuredPath) {
      return this.configuredPath;
    }
    const candidates = detectCandidateConsoleLogPaths(this.extraHints);
    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // Ignore inaccessible paths
      }
    }
    return null;
  }

  public pollOnce(jumpToEndOnAttach = true): void {
    const target = this.resolveTargetPath();
    if (!target) {
      this.activePath = null;
      this.lastOffset = 0;
      this.remainder = '';
      return;
    }

    try {
      const stat = fs.statSync(target);
      if (!stat.isFile()) return;

      if (this.activePath !== target) {
        this.activePath = target;
        this.remainder = '';
        this.lastOffset = jumpToEndOnAttach ? stat.size : 0;
        this.lastError = null;
        if (jumpToEndOnAttach) return;
      }

      if (stat.size < this.lastOffset) {
        // File was truncated / rotated when CS2 restarted
        this.lastOffset = 0;
        this.remainder = '';
      }

      const bytesToRead = stat.size - this.lastOffset;
      if (bytesToRead <= 0) return;

      const maxReadChunk = Math.min(bytesToRead, 256 * 1024);
      const startOffset =
        bytesToRead > maxReadChunk ? stat.size - maxReadChunk : this.lastOffset;
      const buf = Buffer.allocUnsafe(maxReadChunk);
      const fd = fs.openSync(target, 'r');
      let bytesRead = 0;
      try {
        bytesRead = fs.readSync(fd, buf, 0, maxReadChunk, startOffset);
      } finally {
        fs.closeSync(fd);
      }
      this.lastOffset = startOffset + bytesRead;
      this.lastError = null;

      const chunkText = buf.subarray(0, bytesRead).toString('utf8');
      const combined = this.remainder + chunkText;
      const lines = combined.split(/\r?\n/);
      this.remainder = lines.pop() ?? '';
      for (const line of lines) {
        const clean = line.trim();
        if (clean) this.onLine(clean);
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  public start(intervalMs = 200): void {
    if (this.timer) return;
    this.pollOnce(true);
    this.timer = setInterval(() => {
      this.pollOnce(true);
    }, Math.max(80, intervalMs));
    this.timer.unref?.();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.activePath = null;
    this.lastOffset = 0;
    this.remainder = '';
  }

  public getState(): {
    detectedPaths: string[];
    activePath: string | null;
    watching: boolean;
    error: string | null;
  } {
    return {
      detectedPaths: detectCandidateConsoleLogPaths(this.extraHints),
      activePath: this.activePath,
      watching: Boolean(this.timer && this.activePath),
      error: this.lastError,
    };
  }
}
