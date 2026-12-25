import type { DemoCombatEventRecord, DemoPlayerMatchStats, ParsedDemoMatchReport } from '../types/demoParser';
import type { MatchConfig, PlayerMetadata, TeamMetadata, TeamSide } from '../types/stagex';
import {
  buildPlayerLookupIndex,
  isValidSteamId64,
  normalizeAdditionalSteamId64s,
  resolveRegisteredPlayerForLive,
  type PlayerMatchMethod,
} from './playerMatcher';
import { resolveDefaultTeamForLivePlayer } from './stagexLogic';

export interface DemoExtractedPlayerCandidate {
  steamId64: string;
  name: string;
  isBot: boolean;
  team: TeamSide | 'SPEC';
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  totalDamage: number;
  utilityDamage: number;
  adr: number;
  kd: number;
  hsPercent: number;
  kastPercent: number;
  openingKills: number;
  openingDeaths: number;
  roundsPlayed: number;
  multiKills: number;
  weaponKills: Record<string, number>;
  signatureWeapon: string | null;
  suggestedTeamId: string;
  existingPlayer: PlayerMetadata | null;
  matchMethod: PlayerMatchMethod | null;
}

export interface BuildDemoImportBatchOptions {
  candidates: ReadonlyArray<DemoExtractedPlayerCandidate>;
  selectedSteamIds: ReadonlySet<string>;
  aliasOverrides: Record<string, string>;
  teamOverrides: Record<string, string>;
  existingPlayers: ReadonlyArray<PlayerMetadata>;
  updateExistingStats: boolean;
  updateExistingTeam: boolean;
}

export interface BuildDemoImportBatchResult {
  batch: PlayerMetadata[];
  createdCount: number;
  updatedCount: number;
  linkedAltIdCount: number;
}

const IGNORED_WEAPONS = new Set([
  '',
  'world',
  'worldspawn',
  'trigger_hurt',
  'unknown',
  'planted_c4',
  'c4',
  'knife',
  'knife_t',
]);

export function normalizeDemoWeaponKey(rawWeapon: string | null | undefined): string {
  const cleaned = String(rawWeapon ?? '')
    .trim()
    .toLowerCase()
    .replace(/^weapon_/, '')
    .replace(/_silencer(_off)?$/, '');
  if (!cleaned || IGNORED_WEAPONS.has(cleaned) || cleaned.startsWith('knife_')) {
    return '';
  }
  return cleaned;
}

function aggregateCombatDerivedStats(
  combatEvents: ReadonlyArray<DemoCombatEventRecord>,
): {
  weaponKillsBySteamId: Map<string, Record<string, number>>;
  multiKillsBySteamId: Map<string, number>;
} {
  const weaponKillsBySteamId = new Map<string, Record<string, number>>();
  const roundKillsBySteamId = new Map<string, Map<number, number>>();

  for (const ev of combatEvents) {
    if (ev.kind !== 'kill') continue;
    const killerId = (ev.attackerSteamId64 ?? '').trim();
    if (!killerId) continue;

    // Track per-round kill counts for multi-kill (2K+) count
    let roundMap = roundKillsBySteamId.get(killerId);
    if (!roundMap) {
      roundMap = new Map<number, number>();
      roundKillsBySteamId.set(killerId, roundMap);
    }
    roundMap.set(ev.roundNumber, (roundMap.get(ev.roundNumber) ?? 0) + 1);

    const weaponKey = normalizeDemoWeaponKey(ev.weapon);
    if (weaponKey) {
      let weaponMap = weaponKillsBySteamId.get(killerId);
      if (!weaponMap) {
        weaponMap = {};
        weaponKillsBySteamId.set(killerId, weaponMap);
      }
      weaponMap[weaponKey] = (weaponMap[weaponKey] ?? 0) + 1;
    }
  }

  const multiKillsBySteamId = new Map<string, number>();
  for (const [steamId, roundMap] of roundKillsBySteamId.entries()) {
    let multi = 0;
    for (const count of roundMap.values()) {
      if (count >= 2) multi += 1;
    }
    if (multi > 0) multiKillsBySteamId.set(steamId, multi);
  }

  return { weaponKillsBySteamId, multiKillsBySteamId };
}

function pickTopWeapon(weaponKills: Record<string, number>): string | null {
  let bestWeapon: string | null = null;
  let bestCount = 0;
  for (const [weapon, count] of Object.entries(weaponKills)) {
    if (count > bestCount) {
      bestCount = count;
      bestWeapon = weapon;
    }
  }
  return bestWeapon;
}

function sideSortWeight(team: TeamSide | 'SPEC', isBot: boolean): number {
  if (isBot) return 3;
  if (team === 'CT') return 0;
  if (team === 'T') return 1;
  return 2;
}

function computeKd(kills: number, deaths: number): number {
  return Number((kills / Math.max(1, deaths)).toFixed(2));
}

function normalizeDemoPlayerId(raw: DemoPlayerMatchStats): string {
  const id = (raw.steamId64 ?? '').trim();
  if (id) return id;
  return (raw.name ?? '').trim();
}

export function extractDemoPlayerCandidates(
  report: ParsedDemoMatchReport,
  existingPlayers: ReadonlyArray<PlayerMetadata>,
  matchConfig?: Pick<MatchConfig, 'teamAId' | 'teamBId' | 'teamASide'>,
  teams: ReadonlyArray<TeamMetadata> = [],
): DemoExtractedPlayerCandidate[] {
  const index = buildPlayerLookupIndex(existingPlayers);
  const { weaponKillsBySteamId, multiKillsBySteamId } = aggregateCombatDerivedStats(
    report.combatEvents ?? [],
  );

  const seenIds = new Set<string>();
  const candidates: DemoExtractedPlayerCandidate[] = [];

  for (const p of report.players ?? []) {
    const steamId64 = normalizeDemoPlayerId(p);
    if (!steamId64 || seenIds.has(steamId64)) continue;
    seenIds.add(steamId64);

    const cleanName = (p.name ?? '').trim() || steamId64;
    const team: TeamSide | 'SPEC' = p.team === 'CT' || p.team === 'T' ? p.team : 'SPEC';
    const match = resolveRegisteredPlayerForLive(
      {
        steamId64,
        name: cleanName,
        teamSide: team === 'SPEC' ? null : team,
      },
      index,
      matchConfig,
    );

    const weaponKills = { ...(weaponKillsBySteamId.get(steamId64) ?? {}) };
    const signatureWeapon = pickTopWeapon(weaponKills);
    const suggestedTeamId =
      team !== 'SPEC' && matchConfig && teams.length > 0
        ? resolveDefaultTeamForLivePlayer(team, matchConfig as MatchConfig, teams as TeamMetadata[])
        : '';

    candidates.push({
      steamId64,
      name: cleanName,
      isBot: Boolean(p.isBot),
      team,
      kills: p.kills ?? 0,
      deaths: p.deaths ?? 0,
      assists: p.assists ?? 0,
      headshots: p.headshots ?? 0,
      totalDamage: p.totalDamage ?? 0,
      utilityDamage: p.utilityDamage ?? 0,
      adr: Number((p.adr ?? 0).toFixed(1)),
      kd: computeKd(p.kills ?? 0, p.deaths ?? 0),
      hsPercent: Math.min(100, Math.max(0, Math.round(p.hsPercent ?? 0))),
      kastPercent: Math.min(100, Math.max(0, Math.round(p.kastPercent ?? 0))),
      openingKills: p.openingKills ?? 0,
      openingDeaths: p.openingDeaths ?? 0,
      roundsPlayed: p.roundsPlayed ?? 0,
      multiKills: multiKillsBySteamId.get(steamId64) ?? 0,
      weaponKills,
      signatureWeapon,
      suggestedTeamId,
      existingPlayer: match?.player ?? null,
      matchMethod: match?.method ?? null,
    });
  }

  candidates.sort((a, b) => {
    const sw = sideSortWeight(a.team, a.isBot) - sideSortWeight(b.team, b.isBot);
    if (sw !== 0) return sw;
    if (b.kills !== a.kills) return b.kills - a.kills;
    if (b.adr !== a.adr) return b.adr - a.adr;
    return a.name.localeCompare(b.name);
  });

  return candidates;
}

function hasTrackedStats(p: PlayerMetadata): boolean {
  return (
    (p.statRoundsPlayed ?? 0) > 0 ||
    (p.statKills ?? 0) > 0 ||
    (p.statDeaths ?? 0) > 0 ||
    (p.statDamage ?? 0) > 0 ||
    (p.statAdr ?? 0) > 0 ||
    (p.statKd ?? 0) > 0
  );
}

export function buildDemoImportPlayersBatch(
  options: BuildDemoImportBatchOptions,
): BuildDemoImportBatchResult {
  const {
    candidates,
    selectedSteamIds,
    aliasOverrides,
    teamOverrides,
    updateExistingStats,
    updateExistingTeam,
  } = options;

  const batch: PlayerMetadata[] = [];
  let createdCount = 0;
  let updatedCount = 0;
  let linkedAltIdCount = 0;

  for (const candidate of candidates) {
    if (!selectedSteamIds.has(candidate.steamId64)) continue;

    const overriddenAlias = (aliasOverrides[candidate.steamId64] ?? candidate.name).trim();
    const resolvedAlias = overriddenAlias || candidate.name || candidate.steamId64;
    const assignedTeamId = Object.prototype.hasOwnProperty.call(teamOverrides, candidate.steamId64)
      ? teamOverrides[candidate.steamId64]
      : candidate.suggestedTeamId;

    const hasWeaponKills = Object.keys(candidate.weaponKills).length > 0;
    const incomingStats: Partial<PlayerMetadata> = {
      ...(candidate.signatureWeapon ? { signatureWeapon: candidate.signatureWeapon } : {}),
      ...(candidate.roundsPlayed > 0 || candidate.kills > 0 || candidate.deaths > 0
        ? {
            statKills: candidate.kills,
            statDeaths: candidate.deaths,
            statHeadshots: candidate.headshots,
            statDamage: candidate.totalDamage,
            statRoundsPlayed: candidate.roundsPlayed,
            statAdr: candidate.adr,
            statKd: candidate.kd,
            statHsPercent: candidate.hsPercent,
            statKast: candidate.kastPercent,
            statOpeningKills: candidate.openingKills,
            statMultiKills: candidate.multiKills,
          }
        : {}),
      ...(hasWeaponKills ? { statWeaponKills: candidate.weaponKills } : {}),
    };

    if (!candidate.existingPlayer) {
      batch.push({
        steamId64: candidate.steamId64,
        alias: resolvedAlias,
        realName: resolvedAlias,
        teamId: assignedTeamId,
        country: '',
        countryCode: '',
        role: 'Rifler',
        ...incomingStats,
      });
      createdCount += 1;
      continue;
    }

    const existing = candidate.existingPlayer;
    const existingPrimaryId = existing.steamId64.trim();
    const incomingValidSteamId = isValidSteamId64(candidate.steamId64);
    const shouldLinkAsAltId =
      incomingValidSteamId &&
      candidate.steamId64 !== existingPrimaryId &&
      !(existing.additionalSteamId64s ?? []).includes(candidate.steamId64);

    const nextAdditionalIds = normalizeAdditionalSteamId64s(
      [
        ...(existing.additionalSteamId64s ?? []),
        ...(shouldLinkAsAltId ? [candidate.steamId64] : []),
      ],
      existingPrimaryId,
    );

    const userChangedAlias =
      Object.prototype.hasOwnProperty.call(aliasOverrides, candidate.steamId64) &&
      aliasOverrides[candidate.steamId64].trim() !== '' &&
      aliasOverrides[candidate.steamId64].trim() !== candidate.name;

    const nextTeamId = updateExistingTeam
      ? assignedTeamId
      : existing.teamId?.trim() || assignedTeamId || '';

    const shouldApplyStats = updateExistingStats || !hasTrackedStats(existing);

    const merged: PlayerMetadata = {
      ...existing,
      ...(nextAdditionalIds.length > 0 ? { additionalSteamId64s: nextAdditionalIds } : {}),
      alias: userChangedAlias ? resolvedAlias : existing.alias,
      teamId: nextTeamId,
      ...(shouldApplyStats ? incomingStats : {}),
    };
    if (nextAdditionalIds.length === 0) {
      delete merged.additionalSteamId64s;
    }

    batch.push(merged);
    updatedCount += 1;
    if (shouldLinkAsAltId) linkedAltIdCount += 1;
  }

  return { batch, createdCount, updatedCount, linkedAltIdCount };
}
