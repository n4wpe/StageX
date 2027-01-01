import type { MatchConfig, PlayerMetadata, TeamSide } from '../types/stagex';

const STEAM_ID_64_RE = /^\d{17}$/;

export function isValidSteamId64(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && STEAM_ID_64_RE.test(raw.trim());
}

/**
 * Normalizes and deduplicates an array or delimited string of alternate SteamID64s,
 * filtering out invalid IDs and optionally excluding the player's primary SteamID64.
 */
export function normalizeAdditionalSteamId64s(
  raw: unknown,
  primarySteamId64?: string | null,
): string[] {
  const cleanPrimary = (primarySteamId64 ?? '').trim();
  const seen = new Set<string>();
  const items: string[] = [];

  const candidates: string[] = Array.isArray(raw)
    ? raw.map((v) => (typeof v === 'string' ? v : String(v ?? '')))
    : typeof raw === 'string'
    ? raw.split(/[\s,;|]+/)
    : [];

  for (const candidate of candidates) {
    const clean = candidate.trim().replace(/^['"]+|['"]+$/g, '');
    if (!clean || clean === cleanPrimary || seen.has(clean)) continue;
    if (!STEAM_ID_64_RE.test(clean)) continue;
    seen.add(clean);
    items.push(clean);
  }

  return items;
}

export function parseAdditionalSteamIdInput(
  rawText: string,
  primarySteamId64?: string | null,
): { validIds: string[]; invalidTokens: string[] } {
  const cleanPrimary = (primarySteamId64 ?? '').trim();
  const seen = new Set<string>();
  const validIds: string[] = [];
  const invalidTokens: string[] = [];

  for (const rawToken of rawText.split(/[\s,;|]+/)) {
    const token = rawToken.trim().replace(/^['"]+|['"]+$/g, '');
    if (!token) continue;
    if (!STEAM_ID_64_RE.test(token)) {
      invalidTokens.push(token);
      continue;
    }
    if (token === cleanPrimary || seen.has(token)) continue;
    seen.add(token);
    validIds.push(token);
  }

  return { validIds, invalidTokens };
}

export function getAllPlayerSteamId64s(
  player: Pick<PlayerMetadata, 'steamId64' | 'additionalSteamId64s'>,
): string[] {
  const out: string[] = [];
  const primary = (player.steamId64 ?? '').trim();
  if (primary) out.push(primary);
  for (const alt of normalizeAdditionalSteamId64s(player.additionalSteamId64s, primary)) {
    out.push(alt);
  }
  return out;
}

/**
 * Normalizes a player nickname / alias for deterministic case-insensitive matching.
 */
export function normalizePlayerMatchName(rawName: string | null | undefined): string {
  if (typeof rawName !== 'string') return '';
  return rawName.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Strips leading esports clan tags such as `[NAVI] s1mple`, `(NAVI) s1mple`, or `NAVI | s1mple`.
 */
export function stripClanTagFromPlayerName(rawName: string | null | undefined): string {
  const normalized = normalizePlayerMatchName(rawName);
  if (!normalized) return '';
  const strippedBracket = normalized.replace(/^(?:\[[^\]]{1,12}\]|\([^)]{1,12}\)|\{[^}]{1,12}\})\s*/i, '');
  if (strippedBracket && strippedBracket !== normalized) {
    return strippedBracket.trim();
  }
  const pipeMatch = /^[^\s|/\\]{1,10}\s*[|/\\]\s*(.+)$/.exec(normalized);
  if (pipeMatch && pipeMatch[1].trim()) {
    return pipeMatch[1].trim();
  }
  return normalized;
}

function getCandidateNameKeys(rawName: string | null | undefined): string[] {
  const strict = normalizePlayerMatchName(rawName);
  if (!strict) return [];
  const stripped = stripClanTagFromPlayerName(rawName);
  return stripped && stripped !== strict ? [strict, stripped] : [strict];
}

export type PlayerMatchMethod = 'PRIMARY_ID' | 'ALT_ID' | 'NAME_MATCH';

export interface PlayerLookupIndex {
  byPrimaryId: Map<string, PlayerMetadata>;
  byAnyId: Map<string, PlayerMetadata>;
  byStrictAlias: Map<string, PlayerMetadata[]>;
  byStrippedAlias: Map<string, PlayerMetadata[]>;
  byStrictRealName: Map<string, PlayerMetadata[]>;
}

function pushToMapArray<K, V>(map: Map<K, V[]>, key: K, item: V): void {
  const existing = map.get(key);
  if (existing) {
    if (!existing.includes(item)) existing.push(item);
  } else {
    map.set(key, [item]);
  }
}

export function buildPlayerLookupIndex(
  playersMeta: ReadonlyArray<PlayerMetadata>,
): PlayerLookupIndex {
  const byPrimaryId = new Map<string, PlayerMetadata>();
  const byAnyId = new Map<string, PlayerMetadata>();
  const byStrictAlias = new Map<string, PlayerMetadata[]>();
  const byStrippedAlias = new Map<string, PlayerMetadata[]>();
  const byStrictRealName = new Map<string, PlayerMetadata[]>();

  for (const pm of playersMeta) {
    const primary = (pm.steamId64 ?? '').trim();
    if (primary) {
      byPrimaryId.set(primary, pm);
      byAnyId.set(primary, pm);
    }
  }

  for (const pm of playersMeta) {
    for (const altId of normalizeAdditionalSteamId64s(pm.additionalSteamId64s, pm.steamId64)) {
      if (!byAnyId.has(altId)) {
        byAnyId.set(altId, pm);
      }
    }

    const strictAlias = normalizePlayerMatchName(pm.alias);
    if (strictAlias) {
      pushToMapArray(byStrictAlias, strictAlias, pm);
      const strippedAlias = stripClanTagFromPlayerName(pm.alias);
      if (strippedAlias) {
        pushToMapArray(byStrippedAlias, strippedAlias, pm);
      }
    }

    const strictReal = normalizePlayerMatchName(pm.realName);
    if (strictReal) {
      pushToMapArray(byStrictRealName, strictReal, pm);
    }
  }

  return {
    byPrimaryId,
    byAnyId,
    byStrictAlias,
    byStrippedAlias,
    byStrictRealName,
  };
}

export function resolveTeamSideForPlayerMeta(
  teamId: string | undefined,
  matchConfig?: Pick<MatchConfig, 'teamAId' | 'teamBId' | 'teamASide'>,
): TeamSide | null {
  if (!teamId || !matchConfig) return null;
  if (matchConfig.teamAId && teamId === matchConfig.teamAId) {
    return matchConfig.teamASide;
  }
  if (matchConfig.teamBId && teamId === matchConfig.teamBId) {
    return matchConfig.teamASide === 'CT' ? 'T' : 'CT';
  }
  return null;
}

function pickBestNameCandidate(
  candidates: ReadonlyArray<PlayerMetadata>,
  teamSide?: TeamSide | null,
  matchConfig?: Pick<MatchConfig, 'teamAId' | 'teamBId' | 'teamASide'>,
): PlayerMetadata | undefined {
  if (candidates.length === 0) return undefined;
  if (!teamSide || !matchConfig || (!matchConfig.teamAId && !matchConfig.teamBId)) {
    return candidates[0];
  }

  // Prefer player explicitly on the matching active team side
  const sameSide = candidates.find(
    (c) => resolveTeamSideForPlayerMeta(c.teamId, matchConfig) === teamSide,
  );
  if (sameSide) return sameSide;

  // Allow unassigned/non-active-match players only if they don't belong to the opposing active team
  const neutral = candidates.find(
    (c) => resolveTeamSideForPlayerMeta(c.teamId, matchConfig) === null,
  );
  if (neutral) return neutral;

  return undefined;
}

export interface LivePlayerMatchResult {
  player: PlayerMetadata;
  method: PlayerMatchMethod;
}

/**
 * Matches a live telemetry / console player to a registered PlayerMetadata record:
 * 1. Exact primary `steamId64`
 * 2. Alternate `additionalSteamId64s`
 * 3. Normalized alias (exact -> clan-tag stripped) or realName fallback (side-aware)
 */
export function resolveRegisteredPlayerForLive(
  live: { steamId64?: string | null; name?: string | null; teamSide?: TeamSide | null },
  indexOrPlayers: PlayerLookupIndex | ReadonlyArray<PlayerMetadata>,
  matchConfig?: Pick<MatchConfig, 'teamAId' | 'teamBId' | 'teamASide'>,
): LivePlayerMatchResult | null {
  const index = Array.isArray(indexOrPlayers)
    ? buildPlayerLookupIndex(indexOrPlayers)
    : (indexOrPlayers as PlayerLookupIndex);

  const cleanId = (live.steamId64 ?? '').trim();
  if (cleanId) {
    const primaryHit = index.byPrimaryId.get(cleanId);
    if (primaryHit) {
      return { player: primaryHit, method: 'PRIMARY_ID' };
    }
    const altHit = index.byAnyId.get(cleanId);
    if (altHit) {
      return { player: altHit, method: 'ALT_ID' };
    }
  }

  const nameKeys = getCandidateNameKeys(live.name);
  if (nameKeys.length === 0) return null;

  for (const key of nameKeys) {
    const strictAliasMatches = index.byStrictAlias.get(key);
    if (strictAliasMatches) {
      const picked = pickBestNameCandidate(strictAliasMatches, live.teamSide, matchConfig);
      if (picked) return { player: picked, method: 'NAME_MATCH' };
    }
  }

  for (const key of nameKeys) {
    const strippedAliasMatches = index.byStrippedAlias.get(key);
    if (strippedAliasMatches) {
      const picked = pickBestNameCandidate(strippedAliasMatches, live.teamSide, matchConfig);
      if (picked) return { player: picked, method: 'NAME_MATCH' };
    }
  }

  for (const key of nameKeys) {
    const realNameMatches = index.byStrictRealName.get(key);
    if (realNameMatches) {
      const picked = pickBestNameCandidate(realNameMatches, live.teamSide, matchConfig);
      if (picked) return { player: picked, method: 'NAME_MATCH' };
    }
  }

  return null;
}

export function findRegisteredPlayerByAnySteamId(
  players: ReadonlyArray<PlayerMetadata>,
  targetSteamId64: string,
): PlayerMetadata | undefined {
  const clean = targetSteamId64.trim();
  if (!clean) return undefined;
  return (
    players.find((p) => p.steamId64.trim() === clean) ??
    players.find((p) =>
      normalizeAdditionalSteamId64s(p.additionalSteamId64s, p.steamId64).includes(clean),
    )
  );
}

function hasAnyTrackedStats(p: PlayerMetadata): boolean {
  return (
    (p.statRoundsPlayed ?? 0) > 0 ||
    (p.statKills ?? 0) > 0 ||
    (p.statDeaths ?? 0) > 0 ||
    (p.statDamage ?? 0) > 0 ||
    (p.statAdr ?? 0) > 0 ||
    (p.statKd ?? 0) > 0 ||
    (p.statRating ?? 0) > 0 ||
    (p.statKast ?? 0) > 0 ||
    (p.statMultiKills ?? 0) > 0 ||
    (p.statOpeningKills ?? 0) > 0 ||
    (p.statClutches ?? 0) > 0 ||
    Boolean(p.statWeaponKills && Object.keys(p.statWeaponKills).length > 0)
  );
}

function isGenericCountryCode(raw: string | undefined): boolean {
  const clean = (raw ?? '').trim().toLowerCase();
  return !clean || clean === 'un' || clean === 'xx';
}

function isDefaultPlayerRole(role: PlayerMetadata['role'] | undefined): boolean {
  return !role || role === 'Rifler';
}

function pickBestRealName(
  primary: PlayerMetadata,
  secondary: PlayerMetadata,
  alias: string,
): string {
  const normAlias = normalizePlayerMatchName(alias);
  const pReal = (primary.realName ?? '').trim();
  const sReal = (secondary.realName ?? '').trim();
  const pDistinct = pReal && normalizePlayerMatchName(pReal) !== normAlias;
  const sDistinct = sReal && normalizePlayerMatchName(sReal) !== normAlias;
  if (pDistinct) return pReal;
  if (sDistinct) return sReal;
  return pReal || sReal || alias;
}

function mergeWeaponKills(
  a?: Record<string, number>,
  b?: Record<string, number>,
): Record<string, number> | undefined {
  if (!a && !b) return undefined;
  const merged: Record<string, number> = {};
  for (const [k, v] of Object.entries(a ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      merged[k] = (merged[k] ?? 0) + v;
    }
  }
  for (const [k, v] of Object.entries(b ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      merged[k] = (merged[k] ?? 0) + v;
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function resolveTopWeapon(
  weaponKills: Record<string, number> | undefined,
  fallback?: string,
): string | undefined {
  if (weaponKills) {
    let bestWeapon: string | undefined;
    let bestKills = 0;
    for (const [weapon, kills] of Object.entries(weaponKills)) {
      if (kills > bestKills) {
        bestKills = kills;
        bestWeapon = weapon;
      }
    }
    if (bestWeapon) return bestWeapon;
  }
  return fallback;
}

export interface MergePlayerProfileOptions {
  /**
   * When true, incoming non-empty metadata fields override base fields (used when
   * an operator explicitly edits or CSV-imports a player record). When false (default),
   * existing curated base metadata is preserved and missing fields are backfilled from incoming.
   */
  preferIncomingFields?: boolean;
}

/**
 * Merges two player profiles into a single unified profile:
 * - Preserves all valid SteamID64s across `steamId64` and `additionalSteamId64s`
 * - Preserves curated metadata (avatar, country, team, VDO.Ninja, roles) while backfilling gaps
 * - Preserves or combines tracked match stats without double-counting the same SteamID64
 */
export function mergeDuplicatePlayerProfiles(
  base: PlayerMetadata,
  incoming: PlayerMetadata,
  options?: MergePlayerProfileOptions,
): PlayerMetadata {
  const preferIncoming = Boolean(options?.preferIncomingFields);
  const baseId = (base.steamId64 ?? '').trim();
  const incomingId = (incoming.steamId64 ?? '').trim();

  let primarySteamId64 = baseId;
  if (preferIncoming && incomingId) {
    primarySteamId64 = incomingId;
  } else if (!isValidSteamId64(baseId) && isValidSteamId64(incomingId)) {
    primarySteamId64 = incomingId;
  } else if (!baseId) {
    primarySteamId64 = incomingId;
  }

  const additionalSteamId64s = normalizeAdditionalSteamId64s(
    [
      baseId,
      ...(base.additionalSteamId64s ?? []),
      incomingId,
      ...(incoming.additionalSteamId64s ?? []),
    ],
    primarySteamId64,
  );

  const primary = preferIncoming ? incoming : base;
  const secondary = preferIncoming ? base : incoming;

  const alias = primary.alias.trim() || secondary.alias.trim();
  const realName = pickBestRealName(primary, secondary, alias);
  const teamId = primary.teamId?.trim() || secondary.teamId?.trim() || '';

  const primaryCountry = (primary.countryCode || primary.country || '').trim();
  const secondaryCountry = (secondary.countryCode || secondary.country || '').trim();
  const chosenCountry = !isGenericCountryCode(primaryCountry)
    ? primaryCountry
    : !isGenericCountryCode(secondaryCountry)
    ? secondaryCountry
    : primaryCountry || secondaryCountry;

  const avatarUrl = primary.avatarUrl?.trim() || secondary.avatarUrl?.trim() || '';
  const avatarFraming = primary.avatarFraming ?? secondary.avatarFraming;
  const vdoNinjaUrl = primary.vdoNinjaUrl?.trim() || secondary.vdoNinjaUrl?.trim() || '';

  const role = !isDefaultPlayerRole(primary.role)
    ? primary.role
    : !isDefaultPlayerRole(secondary.role)
    ? secondary.role
    : primary.role || secondary.role || 'Rifler';

  const tSubrole = primary.tSubrole ?? secondary.tSubrole;
  const ctSubrole = primary.ctSubrole ?? secondary.ctSubrole;

  // Stats merge
  const baseHasStats = hasAnyTrackedStats(base);
  const incomingHasStats = hasAnyTrackedStats(incoming);
  const samePrimaryAccount = Boolean(baseId && incomingId && baseId === incomingId);

  let statKills: number | undefined;
  let statDeaths: number | undefined;
  let statHeadshots: number | undefined;
  let statDamage: number | undefined;
  let statRoundsPlayed: number | undefined;
  let statWeaponKills: Record<string, number> | undefined;
  let statAdr: number | undefined;
  let statKd: number | undefined;
  let statHsPercent: number | undefined;
  let statRating: number | undefined;
  let statKast: number | undefined;
  let statMultiKills: number | undefined;
  let statOpeningKills: number | undefined;
  let statClutches: number | undefined;
  let signatureWeapon: string | undefined;

  if (baseHasStats && incomingHasStats && !samePrimaryAccount) {
    // Combine stats across distinct accounts belonging to the same player
    const baseRounds = base.statRoundsPlayed ?? 0;
    const incRounds = incoming.statRoundsPlayed ?? 0;
    const totalKills = (base.statKills ?? 0) + (incoming.statKills ?? 0);
    const totalDeaths = (base.statDeaths ?? 0) + (incoming.statDeaths ?? 0);
    const totalHeadshots = (base.statHeadshots ?? 0) + (incoming.statHeadshots ?? 0);
    const totalDamage = (base.statDamage ?? 0) + (incoming.statDamage ?? 0);
    const totalRounds = baseRounds + incRounds;

    statKills = totalKills;
    statDeaths = totalDeaths;
    statHeadshots = totalHeadshots;
    statDamage = totalDamage;
    statRoundsPlayed = totalRounds;
    statWeaponKills = mergeWeaponKills(base.statWeaponKills, incoming.statWeaponKills);

    statKd =
      totalKills > 0 || totalDeaths > 0
        ? Number((totalKills / Math.max(1, totalDeaths)).toFixed(2))
        : primary.statKd ?? secondary.statKd;

    statAdr =
      totalRounds > 0 && totalDamage > 0
        ? Number((totalDamage / totalRounds).toFixed(1))
        : primary.statAdr ?? secondary.statAdr;

    statHsPercent =
      totalKills > 0
        ? Math.min(100, Math.round((totalHeadshots / totalKills) * 100))
        : primary.statHsPercent ?? secondary.statHsPercent;

    if (base.statRating !== undefined && incoming.statRating !== undefined && totalRounds > 0) {
      statRating = Number(
        ((base.statRating * baseRounds + incoming.statRating * incRounds) / totalRounds).toFixed(2),
      );
    } else {
      statRating = primary.statRating ?? secondary.statRating;
    }

    if (base.statKast !== undefined && incoming.statKast !== undefined && totalRounds > 0) {
      statKast = Math.round(
        (base.statKast * baseRounds + incoming.statKast * incRounds) / totalRounds,
      );
    } else {
      statKast = primary.statKast ?? secondary.statKast;
    }

    if (base.statMultiKills !== undefined || incoming.statMultiKills !== undefined) {
      statMultiKills = (base.statMultiKills ?? 0) + (incoming.statMultiKills ?? 0);
    }
    if (base.statOpeningKills !== undefined || incoming.statOpeningKills !== undefined) {
      statOpeningKills = (base.statOpeningKills ?? 0) + (incoming.statOpeningKills ?? 0);
    }
    if (base.statClutches !== undefined || incoming.statClutches !== undefined) {
      statClutches = (base.statClutches ?? 0) + (incoming.statClutches ?? 0);
    }

    signatureWeapon = resolveTopWeapon(
      statWeaponKills,
      primary.signatureWeapon || secondary.signatureWeapon,
    );
  } else {
    const statSource =
      incomingHasStats && (!baseHasStats || preferIncoming || samePrimaryAccount)
        ? incoming
        : baseHasStats
        ? base
        : primary;
    const statFallback = statSource === base ? incoming : base;

    statKills = statSource.statKills ?? statFallback.statKills;
    statDeaths = statSource.statDeaths ?? statFallback.statDeaths;
    statHeadshots = statSource.statHeadshots ?? statFallback.statHeadshots;
    statDamage = statSource.statDamage ?? statFallback.statDamage;
    statRoundsPlayed = statSource.statRoundsPlayed ?? statFallback.statRoundsPlayed;
    statWeaponKills = statSource.statWeaponKills ?? statFallback.statWeaponKills;
    statAdr = statSource.statAdr ?? statFallback.statAdr;
    statKd = statSource.statKd ?? statFallback.statKd;
    statHsPercent = statSource.statHsPercent ?? statFallback.statHsPercent;
    statRating = statSource.statRating ?? statFallback.statRating;
    statKast = statSource.statKast ?? statFallback.statKast;
    statMultiKills = statSource.statMultiKills ?? statFallback.statMultiKills;
    statOpeningKills = statSource.statOpeningKills ?? statFallback.statOpeningKills;
    statClutches = statSource.statClutches ?? statFallback.statClutches;
    signatureWeapon = statSource.signatureWeapon || statFallback.signatureWeapon;
  }

  return {
    steamId64: primarySteamId64,
    ...(additionalSteamId64s.length > 0 ? { additionalSteamId64s } : {}),
    alias,
    realName,
    teamId,
    country: chosenCountry ? chosenCountry.toLowerCase() : '',
    ...(chosenCountry ? { countryCode: chosenCountry.toUpperCase() } : {}),
    role,
    ...(tSubrole ? { tSubrole } : {}),
    ...(ctSubrole ? { ctSubrole } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(avatarFraming ? { avatarFraming } : {}),
    ...(vdoNinjaUrl ? { vdoNinjaUrl } : {}),
    ...(signatureWeapon ? { signatureWeapon } : {}),
    ...(statAdr !== undefined ? { statAdr } : {}),
    ...(statKd !== undefined ? { statKd } : {}),
    ...(statHsPercent !== undefined ? { statHsPercent } : {}),
    ...(statKills !== undefined ? { statKills } : {}),
    ...(statDeaths !== undefined ? { statDeaths } : {}),
    ...(statHeadshots !== undefined ? { statHeadshots } : {}),
    ...(statDamage !== undefined ? { statDamage } : {}),
    ...(statRoundsPlayed !== undefined ? { statRoundsPlayed } : {}),
    ...(statWeaponKills ? { statWeaponKills } : {}),
    ...(statRating !== undefined ? { statRating } : {}),
    ...(statKast !== undefined ? { statKast } : {}),
    ...(statMultiKills !== undefined ? { statMultiKills } : {}),
    ...(statOpeningKills !== undefined ? { statOpeningKills } : {}),
    ...(statClutches !== undefined ? { statClutches } : {}),
  };
}

export function playersShareSteamIdOrAlias(a: PlayerMetadata, b: PlayerMetadata): boolean {
  const aIds = new Set(getAllPlayerSteamId64s(a));
  for (const bId of getAllPlayerSteamId64s(b)) {
    if (aIds.has(bId)) return true;
  }
  const normA = normalizePlayerMatchName(a.alias);
  const normB = normalizePlayerMatchName(b.alias);
  return Boolean(normA && normB && normA === normB);
}

/**
 * Deduplicates a list of player profiles in place-order by merging any entries that share
 * a SteamID64 (primary or alternate) or normalized alias (case-insensitive, trimmed).
 * Returns the original array reference when no duplicates exist.
 */
export function deduplicatePlayersByName(
  players: ReadonlyArray<PlayerMetadata>,
): PlayerMetadata[] {
  if (players.length <= 1) return players as PlayerMetadata[];

  const result: PlayerMetadata[] = [];
  let hadMerge = false;

  for (const player of players) {
    const matchIdx = result.findIndex((existing) => playersShareSteamIdOrAlias(existing, player));
    if (matchIdx >= 0) {
      hadMerge = true;
      result[matchIdx] = mergeDuplicatePlayerProfiles(result[matchIdx], player, {
        preferIncomingFields: false,
      });
    } else {
      result.push(player);
    }
  }

  return hadMerge ? result : (players as PlayerMetadata[]);
}

export interface UpsertPlayerMergeResult {
  nextPlayers: PlayerMetadata[];
  mergedPlayer: PlayerMetadata;
  mergedWithExisting: boolean;
  removedSteamIds: string[];
}

/**
 * Upserts a single player into the directory, automatically merging with any existing
 * profile that shares the same SteamID64 (primary or alternate) or the same normalized name.
 */
export function upsertPlayerWithNameMerge(
  players: ReadonlyArray<PlayerMetadata>,
  incoming: PlayerMetadata,
  previousSteamId64?: string,
): UpsertPlayerMergeResult {
  const targetId = (previousSteamId64 ?? incoming.steamId64).trim();
  const editingIdx = targetId
    ? players.findIndex((p) => p.steamId64.trim() === targetId)
    : -1;

  // Locate any OTHER profiles colliding by SteamID or normalized alias
  const collidingIndices: number[] = [];
  for (let i = 0; i < players.length; i += 1) {
    if (i === editingIdx) continue;
    if (playersShareSteamIdOrAlias(players[i], incoming)) {
      collidingIndices.push(i);
    }
  }

  // Case 1: Editing an existing profile with no name/ID collision against other profiles
  if (editingIdx >= 0 && collidingIndices.length === 0) {
    const cleanAlt = normalizeAdditionalSteamId64s(
      incoming.additionalSteamId64s,
      incoming.steamId64,
    );
    const updated: PlayerMetadata = {
      ...incoming,
      ...(cleanAlt.length > 0 ? { additionalSteamId64s: cleanAlt } : { additionalSteamId64s: undefined }),
    };
    if (cleanAlt.length === 0) delete updated.additionalSteamId64s;
    const nextPlayers = players.map((p, idx) => (idx === editingIdx ? updated : p));
    return {
      nextPlayers,
      mergedPlayer: updated,
      mergedWithExisting: false,
      removedSteamIds: [],
    };
  }

  // Case 2: Brand-new profile with no collisions
  if (editingIdx < 0 && collidingIndices.length === 0) {
    return {
      nextPlayers: [...players, incoming],
      mergedPlayer: incoming,
      mergedWithExisting: false,
      removedSteamIds: [],
    };
  }

  // Case 3: Merge colliding profile(s) into one unified record
  const involvedIndices =
    editingIdx >= 0
      ? [editingIdx, ...collidingIndices].sort((a, b) => a - b)
      : collidingIndices;
  const keepIdx = involvedIndices[0];
  const involvedSet = new Set(involvedIndices);

  let merged: PlayerMetadata;
  if (editingIdx >= 0) {
    // If the edited profile's realName was just an auto-fallback equal to its old alias,
    // don't let it overwrite a curated realName on the colliding profile.
    const prevEdited = players[editingIdx];
    const incomingForMerge: PlayerMetadata =
      normalizePlayerMatchName(incoming.realName) === normalizePlayerMatchName(prevEdited.alias) &&
      normalizePlayerMatchName(incoming.realName) !== normalizePlayerMatchName(incoming.alias)
        ? { ...incoming, realName: '' }
        : incoming;

    // Explicit edit collided with another existing profile: fold all colliding profiles, then apply edit
    merged = players[keepIdx];
    for (const idx of involvedIndices) {
      if (idx === keepIdx || idx === editingIdx) continue;
      merged = mergeDuplicatePlayerProfiles(merged, players[idx], {
        preferIncomingFields: false,
      });
    }
    if (keepIdx === editingIdx) {
      // Base was the edited profile; merge colliding profiles into the edited values
      let combined = incomingForMerge;
      for (const idx of collidingIndices) {
        combined = mergeDuplicatePlayerProfiles(players[idx], combined, {
          preferIncomingFields: true,
        });
      }
      merged = combined;
    } else {
      merged = mergeDuplicatePlayerProfiles(merged, incomingForMerge, {
        preferIncomingFields: true,
      });
    }
  } else {
    // Another profile popped in with the same name/ID as existing profile(s): preserve existing curated profile & merge incoming
    merged = players[keepIdx];
    for (let k = 1; k < involvedIndices.length; k += 1) {
      merged = mergeDuplicatePlayerProfiles(merged, players[involvedIndices[k]], {
        preferIncomingFields: false,
      });
    }
    merged = mergeDuplicatePlayerProfiles(merged, incoming, {
      preferIncomingFields: false,
    });
  }

  const removedSteamIds: string[] = [];
  const nextPlayers: PlayerMetadata[] = [];
  for (let i = 0; i < players.length; i += 1) {
    if (i === keepIdx) {
      nextPlayers.push(merged);
    } else if (involvedSet.has(i)) {
      removedSteamIds.push(players[i].steamId64);
    } else {
      nextPlayers.push(players[i]);
    }
  }

  return {
    nextPlayers,
    mergedPlayer: merged,
    mergedWithExisting: true,
    removedSteamIds,
  };
}

/**
 * Batch-upserts incoming players while automatically merging any same-name or shared-SteamID profiles.
 */
export function upsertPlayersBatchWithNameMerge(
  players: ReadonlyArray<PlayerMetadata>,
  incomingPlayers: ReadonlyArray<PlayerMetadata>,
): PlayerMetadata[] {
  let working = deduplicatePlayersByName(players);
  for (const incoming of incomingPlayers) {
    const cleanId = incoming.steamId64.trim();
    const isDirectUpdate = working.some((p) => p.steamId64.trim() === cleanId);
    const { nextPlayers } = upsertPlayerWithNameMerge(
      working,
      incoming,
      isDirectUpdate ? cleanId : undefined,
    );
    working = nextPlayers;
  }
  return working;
}
