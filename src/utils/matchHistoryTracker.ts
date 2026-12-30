import type {
  FixtureItem,
  HalftimeFormat,
  LiveGsiTelemetry,
  MapHistoryRecord,
  MatchConfig,
  MatchHistoryDatabase,
  PlayerMetadata,
  PlayerRoundTelemetryRecord,
  PlayerStatMetricKey,
  RawCs2GsiPayload,
  RoundTelemetryRecord,
  RoundWinCondition,
  SceneSettings,
  SeriesFormat,
  SeriesHistoryRecord,
  StatsAggregationScope,
  TeamMetadata,
  TeamSide,
  TeamStatMetricKey,
  VetoHistoryActionRecord,
  VetoStep,
  WorldVec3,
} from '../types/stagex';
import {
  MAP_DISPLAY_NAMES,
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
  normalizeVetoSidePick,
  sanitizeMetricSlots,
  sanitizeSceneSettings,
} from './defaultData';
import {
  resolveVetoSidePickTeamId,
  resolveVetoStepPickerSlot,
  resolveVetoStepSidePickerSlot,
} from './mapVetoLogic';
import { resolveMapRadarConfig, worldToRadarCoords } from './radarCalibration';
import {
  findRegisteredPlayerForLive,
  formatMoneyUsd,
  getAllPlayerSteamIds,
  getSeriesWinsNeeded,
  normalizeMapKey,
  normalizePlayerMatchName,
  parseGsiNumber,
  playerHasSteamId,
  resolveCanonicalCompletedRounds,
} from './stagexLogic';

export { sanitizeMetricSlots, sanitizeSceneSettings };

export type StatComparisonDirection = 'HIGH' | 'LOW' | 'NONE';

export interface StatMetricDescriptor<K extends string> {
  key: K;
  label: string;
  shortLabel: string;
  higherIsBetter: StatComparisonDirection;
}

export const TEAM_STAT_METRIC_OPTIONS: StatMetricDescriptor<TeamStatMetricKey>[] = [
  { key: 'SX_RATING', label: 'SX Rating', shortLabel: 'SX RATING', higherIsBetter: 'HIGH' },
  { key: 'SERIES_WL', label: 'Series W / L', shortLabel: 'SERIES W/L', higherIsBetter: 'HIGH' },
  { key: 'MAP_WL', label: 'Map W / L', shortLabel: 'MAP W/L', higherIsBetter: 'HIGH' },
  { key: 'MAP_WIN_RECORD', label: 'Map Win % & Record', shortLabel: 'MAP WIN %', higherIsBetter: 'HIGH' },
  { key: 'PREFERRED_SIDE_VETO', label: 'Preferred Side (Veto Picks)', shortLabel: 'PREF SIDE', higherIsBetter: 'NONE' },
  { key: 'ROUND_DIFF', label: 'Round Difference', shortLabel: 'ROUND DIFF', higherIsBetter: 'HIGH' },
  { key: 'AVG_ROUND_MARGIN', label: 'Avg Round Margin / Diff', shortLabel: 'AVG MARGIN', higherIsBetter: 'HIGH' },
  { key: 'MOST_BANNED_MAP', label: 'Most Banned Map', shortLabel: 'MOST BANNED', higherIsBetter: 'NONE' },
  { key: 'MOST_PLAYED_MAP', label: 'Most Played Map', shortLabel: 'MOST PLAYED', higherIsBetter: 'NONE' },
  { key: 'PISTOL_WIN_PCT', label: 'Pistol Round Win %', shortLabel: 'PISTOL WIN %', higherIsBetter: 'HIGH' },
  { key: 'CT_T_WIN_PCT', label: 'CT / T Round Win %', shortLabel: 'CT / T WIN %', higherIsBetter: 'NONE' },
  { key: 'AVG_ROUND_TIME', label: 'Avg Round Time', shortLabel: 'AVG RND TIME', higherIsBetter: 'NONE' },
  { key: 'CLUTCHES_WON', label: 'Clutches Won', shortLabel: 'CLUTCHES', higherIsBetter: 'HIGH' },
  { key: 'WR_5V4', label: '5v4 Win % (Opening Kill)', shortLabel: '5V4 WIN %', higherIsBetter: 'HIGH' },
  { key: 'WR_4V5', label: '4v5 Win % (Opening Death)', shortLabel: '4V5 WIN %', higherIsBetter: 'HIGH' },
  { key: 'ECO_WIN_PCT', label: 'Eco Round Win %', shortLabel: 'ECO WIN %', higherIsBetter: 'HIGH' },
  { key: 'SECOND_ROUND_WIN_PCT', label: '2nd Round Win %', shortLabel: '2ND RND WIN %', higherIsBetter: 'HIGH' },
  { key: 'POST_PLANT_WIN_PCT', label: 'Post-Plant Win %', shortLabel: 'POST-PLANT %', higherIsBetter: 'HIGH' },
  { key: 'RETAKE_WIN_PCT', label: 'Retake Win %', shortLabel: 'RETAKE WIN %', higherIsBetter: 'HIGH' },
  { key: 'POST_PLANT_RETAKE_PCT', label: 'Post-Plant / Retake Win %', shortLabel: 'PLANT / RETAKE', higherIsBetter: 'HIGH' },
  { key: 'BOMB_PLANT_RATE_PCT', label: 'Bomb Plant Rate %', shortLabel: 'PLANT RATE %', higherIsBetter: 'HIGH' },
  { key: 'FORCE_BUY_WIN_PCT', label: 'Force-Buy Win %', shortLabel: 'FORCE-BUY %', higherIsBetter: 'HIGH' },
  { key: 'FULL_BUY_WIN_PCT', label: 'Full-Buy Win %', shortLabel: 'FULL-BUY %', higherIsBetter: 'HIGH' },
  { key: 'SAVE_RATE', label: 'Save Rate / Loss', shortLabel: 'SAVE RATE', higherIsBetter: 'HIGH' },
  { key: 'TRADE_KILL_PCT', label: 'Trade Kill %', shortLabel: 'TRADE KILL %', higherIsBetter: 'HIGH' },
  { key: 'LONGEST_WIN_STREAK', label: 'Longest Win Streak', shortLabel: 'WIN STREAK', higherIsBetter: 'HIGH' },
  { key: 'OT_RECORD_WIN_PCT', label: 'Overtime Record & Win %', shortLabel: 'OT RECORD', higherIsBetter: 'HIGH' },
  { key: 'AVG_EQUIP_VALUE', label: 'Avg Team Equip Value', shortLabel: 'AVG EQUIP', higherIsBetter: 'HIGH' },
];

export const PLAYER_STAT_METRIC_OPTIONS: StatMetricDescriptor<PlayerStatMetricKey>[] = [
  { key: 'SX_RATING', label: 'SX Rating 2.0', shortLabel: 'SX RATING', higherIsBetter: 'HIGH' },
  { key: 'KD', label: 'K/D Ratio', shortLabel: 'K / D', higherIsBetter: 'HIGH' },
  { key: 'KPR', label: 'Kills Per Round (KPR)', shortLabel: 'KPR', higherIsBetter: 'HIGH' },
  { key: 'KAST_PCT', label: 'KAST %', shortLabel: 'KAST %', higherIsBetter: 'HIGH' },
  { key: 'ADR', label: 'Avg Damage / Round (ADR)', shortLabel: 'ADR', higherIsBetter: 'HIGH' },
  { key: 'OPENING_KILLS', label: 'Opening Kills', shortLabel: 'OPENING KILLS', higherIsBetter: 'HIGH' },
  { key: 'CLUTCHES_WON', label: 'Clutches Won', shortLabel: 'CLUTCHES WON', higherIsBetter: 'HIGH' },
  { key: 'MULTIKILL_ROUNDS', label: 'Multi-Kill Rounds (2K+)', shortLabel: 'MULTI-KILLS', higherIsBetter: 'HIGH' },
  { key: 'UTIL_DMG_PER_ROUND', label: 'Utility Damage / Round', shortLabel: 'UTIL DMG/RND', higherIsBetter: 'HIGH' },
  { key: 'FLASH_ASSISTS', label: 'Flash Assists', shortLabel: 'FLASH ASSISTS', higherIsBetter: 'HIGH' },
  { key: 'HS_PCT', label: 'Headshot %', shortLabel: 'HS %', higherIsBetter: 'HIGH' },
  { key: 'KD_DIFF', label: 'K/D Difference', shortLabel: 'K/D DIFF', higherIsBetter: 'HIGH' },
  { key: 'OPENING_DUEL_WIN_PCT', label: 'Opening Duel Win %', shortLabel: 'OPEN DUEL %', higherIsBetter: 'HIGH' },
  { key: 'OPENING_DEATHS', label: 'Opening Deaths', shortLabel: 'OPEN DEATHS', higherIsBetter: 'LOW' },
  { key: 'DPR', label: 'Deaths Per Round (DPR)', shortLabel: 'DPR', higherIsBetter: 'LOW' },
  { key: 'APR', label: 'Assists Per Round (APR)', shortLabel: 'APR', higherIsBetter: 'HIGH' },
  { key: 'SURVIVAL_PCT', label: 'Survival %', shortLabel: 'SURVIVAL %', higherIsBetter: 'HIGH' },
  { key: 'TRADE_KILLS', label: 'Trade Kills', shortLabel: 'TRADE KILLS', higherIsBetter: 'HIGH' },
  { key: 'CLUTCH_1V1_WIN_PCT', label: '1v1 Clutch Win %', shortLabel: '1V1 CLUTCH %', higherIsBetter: 'HIGH' },
  { key: 'AWP_RIFLE_KILLS', label: 'AWP / Rifle Kills', shortLabel: 'AWP / RIFLE', higherIsBetter: 'HIGH' },
  { key: 'BLIND_KILLS', label: 'Blind Kills', shortLabel: 'BLIND KILLS', higherIsBetter: 'HIGH' },
  { key: 'ENEMIES_FLASHED_PER_ROUND', label: 'Enemies Flashed / Round', shortLabel: 'FLASHED/RND', higherIsBetter: 'HIGH' },
  { key: 'BOMB_PLANTS_DEFUSES', label: 'Bomb Plants / Defuses', shortLabel: 'PLANTS / DEF', higherIsBetter: 'HIGH' },
  { key: 'ACES_5K', label: '5K Aces', shortLabel: '5K ACES', higherIsBetter: 'HIGH' },
  { key: 'MULTI_KILL_PCT', label: 'Multi-Kill %', shortLabel: 'MULTI-KILL %', higherIsBetter: 'HIGH' },
];

const RIFLE_WEAPONS = new Set([
  'ak47',
  'm4a1',
  'm4a1_silencer',
  'aug',
  'sg556',
  'famas',
  'galilar',
  'ssg08',
  'g3sg1',
  'scar20',
]);

const UTIL_WEAPONS = new Set(['hegrenade', 'molotov', 'incgrenade', 'inferno', 'flashbang', 'smokegrenade', 'decoy']);

export const TRADE_WINDOW_MS = 5000;

export function createEmptyMatchHistoryDatabase(): MatchHistoryDatabase {
  return {
    version: 1,
    updatedAtMs: Date.now(),
    activeMatchId: null,
    activeSeriesId: null,
    series: {},
    maps: {},
  };
}

export function sanitizeMatchHistoryDatabase(raw: unknown): MatchHistoryDatabase {
  if (!raw || typeof raw !== 'object') {
    return createEmptyMatchHistoryDatabase();
  }
  const src = raw as Partial<MatchHistoryDatabase>;
  const series: Record<string, SeriesHistoryRecord> = {};
  if (src.series && typeof src.series === 'object') {
    for (const [k, v] of Object.entries(src.series)) {
      if (v && typeof v === 'object' && typeof v.seriesId === 'string') {
        const cleanForfeitWinner = normalizeForfeitWinner(v.forfeitWinner);
        series[k] = {
          ...v,
          vetoSteps: Array.isArray(v.vetoSteps) ? v.vetoSteps : [],
          ...(Array.isArray(v.vetoActions) ? { vetoActions: v.vetoActions } : {}),
          forfeitWinner: cleanForfeitWinner,
          forfeitLabel: cleanForfeitWinner ? normalizeForfeitLabel(v.forfeitLabel) : null,
        };
      }
    }
  }
  const maps: Record<string, MapHistoryRecord> = {};
  if (src.maps && typeof src.maps === 'object') {
    for (const [k, v] of Object.entries(src.maps)) {
      if (v && typeof v === 'object' && typeof v.matchId === 'string') {
        maps[k] = {
          ...v,
          rounds: v.rounds && typeof v.rounds === 'object' ? v.rounds : {},
        };
      }
    }
  }
  return {
    version: typeof src.version === 'number' ? src.version : 1,
    updatedAtMs: typeof src.updatedAtMs === 'number' ? src.updatedAtMs : Date.now(),
    activeMatchId: typeof src.activeMatchId === 'string' ? src.activeMatchId : null,
    activeSeriesId: typeof src.activeSeriesId === 'string' ? src.activeSeriesId : null,
    series,
    maps,
  };
}

function buildDeterministicSeriesId(params: {
  activeFixtureId?: string | null;
  teamAId: string;
  teamBId: string;
}): string {
  if (params.activeFixtureId && params.activeFixtureId.trim()) {
    return `series-fix-${params.activeFixtureId.trim()}`;
  }
  const a = (params.teamAId || 'teamA').trim();
  const b = (params.teamBId || 'teamB').trim();
  return `series-${a}-vs-${b}`;
}

function normalizeGsiWeaponShortName(rawWeapon?: string | null): string {
  return (rawWeapon ?? '').trim().toLowerCase().replace(/^weapon_/, '');
}

const NON_PRIMARY_WEAPONS = new Set([
  'knife',
  'knife_t',
  'bayonet',
  'knife_karambit',
  'knife_m9_bayonet',
  'knife_butterfly',
  'knife_flip',
  'knife_gut',
  'knife_tactical',
  'knife_falchion',
  'knife_survival_bowie',
  'knife_ursus',
  'knife_gypsy_jackknife',
  'knife_stiletto',
  'knife_widowmaker',
  'knife_css',
  'knife_cord',
  'knife_canis',
  'knife_outdoor',
  'knife_skeleton',
  'knife_kukri',
  'c4',
  'taser',
  'hegrenade',
  'flashbang',
  'smokegrenade',
  'molotov',
  'incgrenade',
  'decoy',
]);

const PISTOL_WEAPONS = new Set([
  'glock',
  'usp_silencer',
  'hkp2000',
  'p250',
  'fiveseven',
  'tec9',
  'cz75a',
  'elite',
  'deagle',
  'revolver',
]);

function parseVec3Value(raw: string | WorldVec3 | undefined | null): WorldVec3 | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') {
    const parts = raw.split(',').map((s) => Number.parseFloat(s.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return {
        x: parts[0],
        y: parts[1],
        z: Number.isFinite(parts[2]) ? parts[2] : 0,
      };
    }
    return undefined;
  }
  if (typeof raw === 'object' && Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
    return {
      x: raw.x,
      y: raw.y,
      z: Number.isFinite(raw.z) ? raw.z : 0,
    };
  }
  return undefined;
}

function buildVetoHistoryActions(
  vetoSteps: VetoStep[],
  teamAId: string,
  teamBId: string,
): VetoHistoryActionRecord[] {
  return vetoSteps.map((step) => {
    const mapName = normalizeMapKey(step.mapName) || step.mapName;
    const chosenSide = normalizeVetoSidePick(step.sidePick, step.action === 'DECIDER');
    const pickerSlot = resolveVetoStepPickerSlot(step, { teamAId, teamBId });
    const resolvedTeamId =
      pickerSlot === 'TEAM_A'
        ? teamAId || step.teamId || 'team-a'
        : pickerSlot === 'TEAM_B'
        ? teamBId || step.teamId || 'team-b'
        : null;

    if (step.action === 'BAN') {
      return {
        mapName,
        action: 'BAN',
        banned_by: resolvedTeamId,
        picked_by: null,
        side_picked_by: null,
        chosen_side: null,
      };
    }

    const defaultWinner = normalizeForfeitWinner(step.defaultWinner);
    const defaultWinLabel = defaultWinner
      ? normalizeMapDefaultWinLabel(step.defaultWinLabel)
      : null;

    if (step.action === 'PICK') {
      const sideSlot = resolveVetoStepSidePickerSlot(step, { teamAId, teamBId });
      const sidePicker =
        chosenSide && chosenSide !== 'KNIFE'
          ? sideSlot === 'TEAM_A'
            ? teamAId || 'team-a'
            : sideSlot === 'TEAM_B'
            ? teamBId || 'team-b'
            : resolveVetoSidePickTeamId(step, teamAId, teamBId)
          : null;
      return {
        mapName,
        action: 'PICK',
        banned_by: null,
        picked_by: resolvedTeamId,
        side_picked_by: sidePicker,
        chosen_side: chosenSide,
        ...(defaultWinner ? { defaultWinner, defaultWinLabel } : {}),
      };
    }

    const deciderSideSlot = resolveVetoStepSidePickerSlot(step, { teamAId, teamBId });
    const deciderSidePicker =
      chosenSide && chosenSide !== 'KNIFE'
        ? deciderSideSlot === 'TEAM_A'
          ? teamAId || 'team-a'
          : deciderSideSlot === 'TEAM_B'
          ? teamBId || 'team-b'
          : step.sidePickTeamId || teamAId || teamBId || null
        : null;

    return {
      mapName,
      action: 'DECIDER',
      banned_by: null,
      picked_by: null,
      side_picked_by: deciderSidePicker,
      chosen_side: chosenSide,
      ...(defaultWinner ? { defaultWinner, defaultWinLabel } : {}),
    };
  });
}

function formatMapShortDisplay(rawMapName: string): string {
  const key = normalizeMapKey(rawMapName);
  if (!key) return 'UNKNOWN';
  const mapped = MAP_DISPLAY_NAMES[key];
  if (mapped) return mapped.toUpperCase();
  return key.replace(/^de_/, '').replace(/_/g, ' ').trim().toUpperCase();
}

export function isRegulationFirstHalfEndRound(roundNumber: number, format: HalftimeFormat): boolean {
  return format === 'CSGO_MR15' ? roundNumber === 15 : roundNumber === 12;
}

export function isPistolRoundNumber(roundNumber: number, format: HalftimeFormat): boolean {
  if (roundNumber === 1) return true;
  return format === 'CSGO_MR15' ? roundNumber === 16 : roundNumber === 13;
}

export function isSecondRoundNumber(roundNumber: number, format: HalftimeFormat): boolean {
  if (roundNumber === 2) return true;
  return format === 'CSGO_MR15' ? roundNumber === 17 : roundNumber === 14;
}

export function isOvertimeRoundNumber(roundNumber: number, format: HalftimeFormat): boolean {
  return format === 'CSGO_MR15' ? roundNumber > 30 : roundNumber > 24;
}

export interface SyncSeriesVetoParams {
  activeFixtureId: string | null;
  matchConfig: MatchConfig;
  teams: TeamMetadata[];
  fixtures: FixtureItem[];
  halftimeFormat?: HalftimeFormat;
}

export function syncSeriesAndVetoToMatchHistory(
  prevDb: MatchHistoryDatabase,
  params: SyncSeriesVetoParams,
): MatchHistoryDatabase {
  const { activeFixtureId, matchConfig, teams, fixtures } = params;
  const teamA = teams.find((t) => t.id === matchConfig.teamAId);
  const teamB = teams.find((t) => t.id === matchConfig.teamBId);
  const teamAId = matchConfig.teamAId || 'team-a';
  const teamBId = matchConfig.teamBId || 'team-b';

  if (!matchConfig.teamAId && !matchConfig.teamBId && !activeFixtureId) {
    return prevDb;
  }

  const seriesId = buildDeterministicSeriesId({ activeFixtureId, teamAId, teamBId });
  const existing = prevDb.series[seriesId];
  const nowMs = Date.now();
  const winsNeeded = getSeriesWinsNeeded(matchConfig.seriesFormat);
  const scoreA = Math.max(0, matchConfig.teamASeriesScore ?? existing?.scoreA ?? 0);
  const scoreB = Math.max(0, matchConfig.teamBSeriesScore ?? existing?.scoreB ?? 0);
  const forfeitWinner = normalizeForfeitWinner(matchConfig.forfeitWinner);
  const forfeitLabel = forfeitWinner ? normalizeForfeitLabel(matchConfig.forfeitLabel) : null;
  const winnerTeamId =
    forfeitWinner === 'teamA'
      ? teamAId
      : forfeitWinner === 'teamB'
      ? teamBId
      : scoreA >= winsNeeded
      ? teamAId
      : scoreB >= winsNeeded
      ? teamBId
      : existing?.winnerTeamId ?? null;

  const activeFixture = activeFixtureId ? fixtures.find((f) => f.id === activeFixtureId) : undefined;
  const resolvedVetoSteps =
    Array.isArray(matchConfig.vetoSteps) && matchConfig.vetoSteps.length > 0
      ? matchConfig.vetoSteps.map((s) => ({ ...s }))
      : existing?.vetoSteps ?? [];
  const nextSeries: SeriesHistoryRecord = {
    seriesId,
    fixtureId: activeFixtureId ?? existing?.fixtureId ?? null,
    seriesFormat: matchConfig.seriesFormat,
    teamAId,
    teamBId,
    teamAName: teamA?.name ?? activeFixture?.teamAId ?? existing?.teamAName ?? 'TEAM A',
    teamBName: teamB?.name ?? activeFixture?.teamBId ?? existing?.teamBName ?? 'TEAM B',
    teamAShortName: teamA?.shortName ?? existing?.teamAShortName ?? 'TMA',
    teamBShortName: teamB?.shortName ?? existing?.teamBShortName ?? 'TMB',
    scoreA,
    scoreB,
    winnerTeamId,
    isCompleted: Boolean(forfeitWinner) || Boolean(winnerTeamId) || activeFixture?.status === 'COMPLETED',
    vetoSteps: resolvedVetoSteps,
    vetoActions: buildVetoHistoryActions(resolvedVetoSteps, teamAId, teamBId),
    forfeitWinner,
    forfeitLabel,
    startedAtMs: existing?.startedAtMs ?? nowMs,
    updatedAtMs: nowMs,
  };

  return {
    ...prevDb,
    updatedAtMs: nowMs,
    activeSeriesId: seriesId,
    series: {
      ...prevDb.series,
      [seriesId]: nextSeries,
    },
  };
}

interface ActiveDeathEvent {
  steamId64: string;
  teamSide: TeamSide;
  atMs: number;
  traded: boolean;
}

interface ActivePlayerRoundCursor {
  steamId64: string;
  alias: string;
  teamSide: TeamSide;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  damage: number;
  utilDamage: number;
  tradeKills: number;
  wasTraded: boolean;
  flashAssists: number;
  enemiesFlashed: number;
  blindKills: number;
  awpKills: number;
  rifleKills: number;
  weaponKills: Record<string, number>;
  bombPlanted: boolean;
  bombDefused: boolean;
  mvps: number;
  // Baselines from match scoreboard
  lastMatchKills: number;
  lastMatchDeaths: number;
  lastMatchAssists: number;
  lastMatchDamage: number;
  lastMatchMvps: number;
  lastRoundTotalDmg: number;
  lastRoundKillHs: number;
  lastHealth: number;
  lastFlashed: number;
  flashedBySteamId: string | null;
  flashedAtMs: number;
  spawnPos?: WorldVec3;
  openingEndPos?: WorldVec3;
  openingPosSumX: number;
  openingPosSumY: number;
  openingPosSumZ: number;
  openingPosCount: number;
  primaryWeapon?: string;
}

export interface ActiveRoundTracker {
  activeMapName: string;
  activeMatchId: string | null;
  activeSeriesId: string | null;
  lastRoundPhase: string;
  lastRoundNum: number;
  lastTotalScore: number;
  liveStartedAtMs: number | null;
  freezeEndCtEquip: number;
  freezeEndTEquip: number;
  bombPlanted: boolean;
  bombPlantedBySteamId: string | null;
  bombDefusedBySteamId: string | null;
  lastBombState: string;
  openingKillSteamId: string | null;
  openingDeathSteamId: string | null;
  openingKillSide: TeamSide | null;
  openingDeathSide: TeamSide | null;
  deathEvents: ActiveDeathEvent[];
  clutchAttempt: {
    steamId64: string;
    teamSide: TeamSide;
    opponents: number;
    is1v1: boolean;
  } | null;
  ctClutchAttempt?: {
    steamId64: string;
    teamSide: TeamSide;
    opponents: number;
    is1v1: boolean;
  } | null;
  tClutchAttempt?: {
    steamId64: string;
    teamSide: TeamSide;
    opponents: number;
    is1v1: boolean;
  } | null;
  seenFlashGrenadeIds: Record<string, string>; // grenadeId -> ownerSteamId64
  playerCursors: Record<string, ActivePlayerRoundCursor>;
}

export function createInitialActiveRoundTracker(): ActiveRoundTracker {
  return {
    activeMapName: '',
    activeMatchId: null,
    activeSeriesId: null,
    lastRoundPhase: '',
    lastRoundNum: -1,
    lastTotalScore: 0,
    liveStartedAtMs: null,
    freezeEndCtEquip: 0,
    freezeEndTEquip: 0,
    bombPlanted: false,
    bombPlantedBySteamId: null,
    bombDefusedBySteamId: null,
    lastBombState: '',
    openingKillSteamId: null,
    openingDeathSteamId: null,
    openingKillSide: null,
    openingDeathSide: null,
    deathEvents: [],
    clutchAttempt: null,
    ctClutchAttempt: null,
    tClutchAttempt: null,
    seenFlashGrenadeIds: {},
    playerCursors: {},
  };
}

function resetRoundFieldsOnTracker(
  tracker: ActiveRoundTracker,
  keepMatchBaselines: boolean,
): ActiveRoundTracker {
  const nextCursors: Record<string, ActivePlayerRoundCursor> = {};
  if (keepMatchBaselines) {
    for (const [id, c] of Object.entries(tracker.playerCursors)) {
      nextCursors[id] = {
        ...c,
        kills: 0,
        deaths: 0,
        assists: 0,
        headshots: 0,
        damage: 0,
        utilDamage: 0,
        tradeKills: 0,
        wasTraded: false,
        flashAssists: 0,
        enemiesFlashed: 0,
        blindKills: 0,
        awpKills: 0,
        rifleKills: 0,
        weaponKills: {},
        bombPlanted: false,
        bombDefused: false,
        mvps: 0,
        lastRoundTotalDmg: 0,
        lastRoundKillHs: 0,
        lastHealth: 100,
        lastFlashed: 0,
        flashedBySteamId: null,
        flashedAtMs: 0,
        spawnPos: undefined,
        openingEndPos: undefined,
        openingPosSumX: 0,
        openingPosSumY: 0,
        openingPosSumZ: 0,
        openingPosCount: 0,
        primaryWeapon: undefined,
      };
    }
  }
  return {
    ...tracker,
    liveStartedAtMs: null,
    freezeEndCtEquip: 0,
    freezeEndTEquip: 0,
    bombPlanted: false,
    bombPlantedBySteamId: null,
    bombDefusedBySteamId: null,
    lastBombState: '',
    openingKillSteamId: null,
    openingDeathSteamId: null,
    openingKillSide: null,
    openingDeathSide: null,
    deathEvents: [],
    clutchAttempt: null,
    ctClutchAttempt: null,
    tClutchAttempt: null,
    seenFlashGrenadeIds: {},
    playerCursors: nextCursors,
  };
}

export interface AdvanceMatchHistoryContext {
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  matchConfig: MatchConfig;
  activeFixtureId: string | null;
  fixtures: FixtureItem[];
  halftimeFormat: HalftimeFormat;
  nowMs?: number;
}

export function advanceMatchHistoryFromGsi(
  prevDb: MatchHistoryDatabase,
  prevTracker: ActiveRoundTracker,
  raw: RawCs2GsiPayload,
  context: AdvanceMatchHistoryContext,
): { db: MatchHistoryDatabase; tracker: ActiveRoundTracker; recordedRound: boolean } {
  const mapPhase = (raw.map?.phase ?? '').trim().toLowerCase();
  if (mapPhase === 'warmup') {
    return { db: prevDb, tracker: prevTracker, recordedRound: false };
  }

  const nowMs = context.nowMs ?? Date.now();
  const rawMapName = (raw.map?.name ?? prevTracker.activeMapName ?? context.matchConfig.currentMapName ?? '').trim();
  const normalizedMapName = normalizeMapKey(rawMapName) || rawMapName.toLowerCase();
  if (!normalizedMapName) {
    return { db: prevDb, tracker: prevTracker, recordedRound: false };
  }

  const ctScore = Math.max(0, Math.round(parseGsiNumber(raw.map?.team_ct?.score, 0)));
  const tScore = Math.max(0, Math.round(parseGsiNumber(raw.map?.team_t?.score, 0)));
  const totalScore = ctScore + tScore;
  const rawGsiRoundNum =
    raw.map?.round !== undefined ? Math.max(0, Math.round(parseGsiNumber(raw.map.round, 0))) : -1;
  const gsiRoundNum =
    rawGsiRoundNum >= 0
      ? resolveCanonicalCompletedRounds(rawGsiRoundNum, ctScore, tScore)
      : totalScore > 0
      ? totalScore
      : -1;
  const roundPhase = (raw.round?.phase ?? '').trim().toLowerCase();

  let db = syncSeriesAndVetoToMatchHistory(prevDb, {
    activeFixtureId: context.activeFixtureId,
    matchConfig: context.matchConfig,
    teams: context.teams,
    fixtures: context.fixtures,
    halftimeFormat: context.halftimeFormat,
  });

  const seriesId =
    db.activeSeriesId ??
    buildDeterministicSeriesId({
      activeFixtureId: context.activeFixtureId,
      teamAId: context.matchConfig.teamAId,
      teamBId: context.matchConfig.teamBId,
    });

  // Resolve Team A/B -> CT/T side mapping cleanly using registered SteamIDs or names
  const rawPlayerEntries = raw.allplayers
    ? Object.entries(raw.allplayers)
    : raw.player?.steamid
    ? [[raw.player.steamid, raw.player] as const]
    : [];

  const livePlayersForMapping = rawPlayerEntries
    .filter(([, p]) => Boolean(p))
    .map(([steamId64, p]) => ({
      steamId64,
      teamSide: (p?.team === 'T' ? 'T' : 'CT') as TeamSide,
    }));

  const resolveLiveTeamMappingForHistory = () => {
    const teamA: TeamMetadata =
      context.teams.find((t) => t.id === context.matchConfig.teamAId) ?? {
        id: context.matchConfig.teamAId || 'team-a',
        name: raw.map?.team_ct?.name?.trim() || 'TEAM A',
        shortName: 'TMA',
        logoUrl: '',
        primaryColor: '#0086F8',
        country: '--',
      };
    const teamB: TeamMetadata =
      context.teams.find((t) => t.id === context.matchConfig.teamBId) ?? {
        id: context.matchConfig.teamBId || 'team-b',
        name: raw.map?.team_t?.name?.trim() || 'TEAM B',
        shortName: 'TMB',
        logoUrl: '',
        primaryColor: '#BF8008',
        country: '--',
      };

    const playerTeamMap = new Map<string, string>();
    for (const p of context.players) {
      if (p.teamId) playerTeamMap.set(p.steamId64, p.teamId);
    }

    let teamACt = 0;
    let teamAT = 0;
    let teamBCt = 0;
    let teamBT = 0;
    for (const lp of livePlayersForMapping) {
      const pTeamId = playerTeamMap.get(lp.steamId64);
      if (!pTeamId) continue;
      if (pTeamId === teamA.id) {
        if (lp.teamSide === 'CT') teamACt += 1;
        else teamAT += 1;
      } else if (pTeamId === teamB.id) {
        if (lp.teamSide === 'CT') teamBCt += 1;
        else teamBT += 1;
      }
    }

    let resolvedTeamASide: TeamSide | null = null;
    if (teamACt > teamAT || teamBT > teamBCt) {
      resolvedTeamASide = 'CT';
    } else if (teamAT > teamACt || teamBCt > teamBT) {
      resolvedTeamASide = 'T';
    } else {
      const ctNorm = (raw.map?.team_ct?.name ?? '').trim().toLowerCase();
      const tNorm = (raw.map?.team_t?.name ?? '').trim().toLowerCase();
      const aNames = [teamA.name, teamA.shortName].map((s) => s.trim().toLowerCase()).filter(Boolean);
      const bNames = [teamB.name, teamB.shortName].map((s) => s.trim().toLowerCase()).filter(Boolean);
      if ((ctNorm && aNames.includes(ctNorm)) || (tNorm && bNames.includes(tNorm))) {
        resolvedTeamASide = 'CT';
      } else if ((tNorm && aNames.includes(tNorm)) || (ctNorm && bNames.includes(ctNorm))) {
        resolvedTeamASide = 'T';
      }
    }

    const finalTeamASide: TeamSide =
      resolvedTeamASide ?? (context.matchConfig.teamASide === 'T' ? 'T' : 'CT');
    const finalTeamBSide: TeamSide = finalTeamASide === 'CT' ? 'T' : 'CT';
    return { teamA, teamB, teamASide: finalTeamASide, teamBSide: finalTeamBSide };
  };

  const teamMapping = resolveLiveTeamMappingForHistory();
  const teamASide = teamMapping.teamASide;
  const teamBSide = teamMapping.teamBSide;
  const teamAId = teamMapping.teamA.id || context.matchConfig.teamAId || 'team-a';
  const teamBId = teamMapping.teamB.id || context.matchConfig.teamBId || 'team-b';

  const mapChanged =
    Boolean(prevTracker.activeMapName) && normalizedMapName !== prevTracker.activeMapName;

  const isSameMapBackwardSeek =
    !mapChanged &&
    ((gsiRoundNum >= 0 && prevTracker.lastRoundNum >= 0 && gsiRoundNum < prevTracker.lastRoundNum) ||
      totalScore < prevTracker.lastTotalScore);

  // Determine or create current MapHistoryRecord ID
  let matchId = prevTracker.activeMatchId;
  if (!matchId || mapChanged || prevTracker.activeSeriesId !== seriesId) {
    // Check if there is an uncompleted map record for this series+mapName
    const existingIncomplete = Object.values(db.maps).find(
      (m) =>
        m.seriesId === seriesId &&
        m.mapName === normalizedMapName &&
        !m.isCompleted,
    );
    if (existingIncomplete) {
      matchId = existingIncomplete.matchId;
    } else {
      matchId = `map-${seriesId}-${normalizedMapName}-${nowMs}`;
    }
  }

  let tracker = prevTracker;
  if (mapChanged || !tracker.activeMatchId) {
    tracker = resetRoundFieldsOnTracker(
      {
        ...tracker,
        activeMapName: normalizedMapName,
        activeMatchId: matchId,
        activeSeriesId: seriesId,
        lastRoundPhase: '',
        lastRoundNum: -1,
        lastTotalScore: 0,
      },
      false,
    );
  }

  const existingMapRec: MapHistoryRecord = db.maps[matchId] ?? {
    matchId,
    seriesId,
    mapName: normalizedMapName,
    halftimeFormat: context.halftimeFormat,
    teamAId,
    teamBId,
    teamAName: teamMapping.teamA.name,
    teamBName: teamMapping.teamB.name,
    initialTeamASide: teamASide,
    scoreA: teamASide === 'CT' ? ctScore : tScore,
    scoreB: teamBSide === 'CT' ? ctScore : tScore,
    winnerTeamId: null,
    isOvertime: false,
    isCompleted: false,
    startedAtMs: nowMs,
    updatedAtMs: nowMs,
    rounds: {},
  };

  // On demo backward seek, prune rounds >= seek threshold so replays never double-count
  let nextRounds = { ...existingMapRec.rounds };
  if (isSameMapBackwardSeek) {
    const seekThreshold = gsiRoundNum > 0 ? gsiRoundNum : totalScore + 1;
    const pruned: Record<string, RoundTelemetryRecord> = {};
    for (const [rk, rv] of Object.entries(nextRounds)) {
      const rn = Number.parseInt(rk, 10);
      if (Number.isFinite(rn) && rn < seekThreshold) {
        pruned[rk] = rv;
      }
    }
    nextRounds = pruned;
    tracker = resetRoundFieldsOnTracker(tracker, false);
  }

  // Detect entering a new round (`freezetime`, `over` -> `live`, or non-over round index increment)
  const enteringNewRound =
    !isSameMapBackwardSeek &&
    ((roundPhase === 'freezetime' &&
      tracker.lastRoundPhase !== 'freezetime' &&
      tracker.lastRoundPhase !== '') ||
      (roundPhase === 'live' && tracker.lastRoundPhase === 'over') ||
      (roundPhase !== 'over' &&
        tracker.lastRoundPhase !== 'over' &&
        gsiRoundNum >= 0 &&
        tracker.lastRoundNum >= 0 &&
        gsiRoundNum > tracker.lastRoundNum));

  if (enteringNewRound) {
    tracker = resetRoundFieldsOnTracker(tracker, true);
  }

  const effectiveLiveStartedAtMs =
    roundPhase === 'live' ? tracker.liveStartedAtMs ?? nowMs : tracker.liveStartedAtMs;
  const withinOpening15s =
    roundPhase === 'live' &&
    effectiveLiveStartedAtMs !== null &&
    nowMs - effectiveLiveStartedAtMs <= 15000;

  // Update grenade ownership tracking for flashbang assists & enemies flashed
  const rawAllGrenades = raw.allgrenades ?? raw.grenades ?? {};
  const nextSeenFlash = { ...tracker.seenFlashGrenadeIds };
  const activeFlashOwners: string[] = [];
  const activeExplosiveOwners: string[] = [];
  for (const [gId, gObj] of Object.entries(rawAllGrenades)) {
    if (!gObj) continue;
    const gType = (gObj.type ?? '').toLowerCase();
    const owner = (gObj.owner ?? '').trim();
    if (gType.includes('flash') && owner) {
      nextSeenFlash[gId] = owner;
      activeFlashOwners.push(owner);
    } else if (
      (gType === 'inferno' || gType === 'firebomb' || gType === 'he' || gType === 'frag') &&
      owner
    ) {
      activeExplosiveOwners.push(owner);
    }
  }
  tracker = {
    ...tracker,
    seenFlashGrenadeIds: nextSeenFlash,
  };

  // Track CT/T alive counts, equipment values, per-player deltas
  let ctEquipSum = 0;
  let tEquipSum = 0;
  let ctAliveCount = 0;
  let tAliveCount = 0;
  const aliveCtIds: string[] = [];
  const aliveTIds: string[] = [];
  const nextCursors: Record<string, ActivePlayerRoundCursor> = { ...tracker.playerCursors };
  const newlyKilledIds: Array<{ steamId64: string; teamSide: TeamSide }> = [];
  const newlyKillingIds: Array<{ steamId64: string; teamSide: TeamSide; count: number; weapon: string; wasBlind: boolean }> = [];
  const newlyFlashedEnemies: Array<{ victimId: string; victimSide: TeamSide; deltaFlashed: number }> = [];

  for (const [steamId64, p] of rawPlayerEntries) {
    if (!steamId64 || !p) continue;
    const teamSide: TeamSide = p.team === 'T' ? 'T' : 'CT';
    const health = Math.max(0, Math.round(parseGsiNumber(p.state?.health, 0)));
    const equipVal = Math.max(0, Math.round(parseGsiNumber(p.state?.equip_value, 0)));
    const flashedVal = Math.max(0, Math.round(parseGsiNumber(p.state?.flashed, 0)));

    if (teamSide === 'CT') {
      ctEquipSum += equipVal;
      if (health > 0) {
        ctAliveCount += 1;
        aliveCtIds.push(steamId64);
      }
    } else {
      tEquipSum += equipVal;
      if (health > 0) {
        tAliveCount += 1;
        aliveTIds.push(steamId64);
      }
    }

    const regPlayer = findRegisteredPlayerForLive(context.players, steamId64, p.name);
    const alias = regPlayer?.alias || p.name || steamId64;

    const prev = nextCursors[steamId64] ?? {
      steamId64,
      alias,
      teamSide,
      kills: 0,
      deaths: 0,
      assists: 0,
      headshots: 0,
      damage: 0,
      utilDamage: 0,
      tradeKills: 0,
      wasTraded: false,
      flashAssists: 0,
      enemiesFlashed: 0,
      blindKills: 0,
      awpKills: 0,
      rifleKills: 0,
      weaponKills: {},
      bombPlanted: false,
      bombDefused: false,
      mvps: 0,
      lastMatchKills: Math.max(0, Math.round(parseGsiNumber(p.match_stats?.kills, 0))),
      lastMatchDeaths: Math.max(0, Math.round(parseGsiNumber(p.match_stats?.deaths, 0))),
      lastMatchAssists: Math.max(0, Math.round(parseGsiNumber(p.match_stats?.assists, 0))),
      lastMatchDamage: Math.max(0, Math.round(parseGsiNumber(p.match_stats?.damage, 0))),
      lastMatchMvps: Math.max(0, Math.round(parseGsiNumber(p.match_stats?.mvps, 0))),
      lastRoundTotalDmg: Math.max(0, Math.round(parseGsiNumber(p.state?.round_totaldmg, 0))),
      lastRoundKillHs: Math.max(0, Math.round(parseGsiNumber(p.state?.round_killhs, 0))),
      lastHealth: health,
      lastFlashed: flashedVal,
      flashedBySteamId: null,
      flashedAtMs: 0,
      spawnPos: undefined,
      openingEndPos: undefined,
      openingPosSumX: 0,
      openingPosSumY: 0,
      openingPosSumZ: 0,
      openingPosCount: 0,
      primaryWeapon: undefined,
    };

    const mKills =
      p.match_stats?.kills !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.match_stats.kills, prev.lastMatchKills)))
        : prev.lastMatchKills;
    const mDeaths =
      p.match_stats?.deaths !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.match_stats.deaths, prev.lastMatchDeaths)))
        : prev.lastMatchDeaths;
    const mAssists =
      p.match_stats?.assists !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.match_stats.assists, prev.lastMatchAssists)))
        : prev.lastMatchAssists;
    const mMvps =
      p.match_stats?.mvps !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.match_stats.mvps, prev.lastMatchMvps)))
        : prev.lastMatchMvps;
    const rTotalDmg =
      p.state?.round_totaldmg !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.state.round_totaldmg, prev.lastRoundTotalDmg)))
        : prev.lastRoundTotalDmg;
    const rKillHs =
      p.state?.round_killhs !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.state.round_killhs, prev.lastRoundKillHs)))
        : prev.lastRoundKillHs;

    const dKills = isSameMapBackwardSeek ? 0 : Math.max(0, mKills - prev.lastMatchKills);
    const dDeaths = isSameMapBackwardSeek
      ? 0
      : Math.max(0, mDeaths - prev.lastMatchDeaths);
    const dAssists = isSameMapBackwardSeek ? 0 : Math.max(0, mAssists - prev.lastMatchAssists);
    const dMvps = isSameMapBackwardSeek ? 0 : Math.max(0, mMvps - prev.lastMatchMvps);
    const dDmg = isSameMapBackwardSeek
      ? rTotalDmg
      : rTotalDmg >= prev.lastRoundTotalDmg
      ? rTotalDmg - prev.lastRoundTotalDmg
      : rTotalDmg;
    const dHs = isSameMapBackwardSeek
      ? rKillHs
      : rKillHs >= prev.lastRoundKillHs
      ? rKillHs - prev.lastRoundKillHs
      : rKillHs;

    // Identify active weapon & primary weapon carried
    let activeWeapon = '';
    let heldPrimaryWeapon = prev.primaryWeapon ?? '';
    if (p.weapons) {
      const wepList = Object.values(p.weapons);
      const activeWep = wepList.find((w) => w?.state === 'active') ?? wepList[0];
      activeWeapon = normalizeGsiWeaponShortName(activeWep?.name);
      const cleanedNames = wepList
        .map((w) => normalizeGsiWeaponShortName(w?.name))
        .filter(Boolean);
      const rifleOrMain = cleanedNames.find(
        (n) => !NON_PRIMARY_WEAPONS.has(n) && !PISTOL_WEAPONS.has(n),
      );
      const pistol = cleanedNames.find((n) => PISTOL_WEAPONS.has(n));
      if (rifleOrMain) {
        heldPrimaryWeapon = rifleOrMain;
      } else if (pistol && (!heldPrimaryWeapon || PISTOL_WEAPONS.has(heldPrimaryWeapon))) {
        heldPrimaryWeapon = pistol;
      }
    }

    const playerPos = parseVec3Value(p.position);
    let nextSpawnPos = prev.spawnPos;
    if (playerPos && (roundPhase === 'freezetime' || !nextSpawnPos)) {
      nextSpawnPos = playerPos;
    }
    let nextOpeningEndPos = prev.openingEndPos;
    let nextOpeningPosSumX = prev.openingPosSumX;
    let nextOpeningPosSumY = prev.openingPosSumY;
    let nextOpeningPosSumZ = prev.openingPosSumZ;
    let nextOpeningPosCount = prev.openingPosCount;
    if (withinOpening15s && health > 0 && playerPos) {
      nextOpeningEndPos = playerPos;
      nextOpeningPosSumX += playerPos.x;
      nextOpeningPosSumY += playerPos.y;
      nextOpeningPosSumZ += playerPos.z;
      nextOpeningPosCount += 1;
    }

    // Track util damage when round dmg increases while active weapon is utility or player owns live HE/fire
    let dUtilDmg = 0;
    if (
      dDmg > 0 &&
      (UTIL_WEAPONS.has(activeWeapon) || activeExplosiveOwners.includes(steamId64)) &&
      dKills === 0
    ) {
      dUtilDmg = dDmg;
    }

    // Track death transition (even if match_stats.deaths wasn't sent yet)
    const diedThisTick =
      dDeaths > 0 || (prev.lastHealth > 0 && health === 0 && roundPhase !== 'freezetime');
    if (diedThisTick) {
      newlyKilledIds.push({ steamId64, teamSide });
    }

    if (dKills > 0) {
      newlyKillingIds.push({
        steamId64,
        teamSide,
        count: dKills,
        weapon: activeWeapon,
        wasBlind: flashedVal > 45 || prev.lastFlashed > 45,
      });
    }

    // Track flashbang spikes
    let flashedBy = prev.flashedBySteamId;
    let flashedAtMs = prev.flashedAtMs;
    if (flashedVal - prev.lastFlashed > 35 && activeFlashOwners.length > 0) {
      // Attribute to active enemy flashbang owner (or first active flashbang owner)
      const enemyFlashOwner = activeFlashOwners.find((ownerId) => {
        const ownerSide = nextCursors[ownerId]?.teamSide ?? tracker.playerCursors[ownerId]?.teamSide;
        return ownerSide && ownerSide !== teamSide;
      });
      if (enemyFlashOwner) {
        flashedBy = enemyFlashOwner;
        flashedAtMs = nowMs;
        newlyFlashedEnemies.push({
          victimId: steamId64,
          victimSide: teamSide,
          deltaFlashed: flashedVal - prev.lastFlashed,
        });
      }
    } else if (flashedVal === 0 && nowMs - flashedAtMs > 4500) {
      flashedBy = null;
    }

    const weaponKills = { ...prev.weaponKills };
    let nextAwpKills = prev.awpKills;
    let nextRifleKills = prev.rifleKills;
    if (dKills > 0 && activeWeapon) {
      weaponKills[activeWeapon] = (weaponKills[activeWeapon] ?? 0) + dKills;
      if (activeWeapon === 'awp') {
        nextAwpKills += dKills;
      } else if (RIFLE_WEAPONS.has(activeWeapon)) {
        nextRifleKills += dKills;
      }
    }

    nextCursors[steamId64] = {
      ...prev,
      alias,
      teamSide,
      kills: prev.kills + dKills,
      deaths: prev.deaths + (diedThisTick && dDeaths === 0 ? 1 : dDeaths),
      assists: prev.assists + dAssists,
      headshots: prev.headshots + dHs,
      damage: prev.damage + dDmg,
      utilDamage: prev.utilDamage + dUtilDmg,
      blindKills: prev.blindKills + (dKills > 0 && (flashedVal > 45 || prev.lastFlashed > 45) ? dKills : 0),
      awpKills: nextAwpKills,
      rifleKills: nextRifleKills,
      weaponKills,
      mvps: prev.mvps + dMvps,
      lastMatchKills: mKills,
      lastMatchDeaths: mDeaths,
      lastMatchAssists: mAssists,
      lastMatchDamage: parseGsiNumber(p.match_stats?.damage, prev.lastMatchDamage),
      lastMatchMvps: mMvps,
      lastRoundTotalDmg: rTotalDmg,
      lastRoundKillHs: rKillHs,
      lastHealth: health,
      lastFlashed: flashedVal,
      flashedBySteamId: flashedBy,
      flashedAtMs,
      spawnPos: nextSpawnPos,
      openingEndPos: nextOpeningEndPos,
      openingPosSumX: nextOpeningPosSumX,
      openingPosSumY: nextOpeningPosSumY,
      openingPosSumZ: nextOpeningPosSumZ,
      openingPosCount: nextOpeningPosCount,
      primaryWeapon: heldPrimaryWeapon || prev.primaryWeapon,
    };
  }

  // Attribute newly flashed enemy count & flash assists
  for (const flashedEv of newlyFlashedEnemies) {
    const victimCursor = nextCursors[flashedEv.victimId];
    const throwerId = victimCursor?.flashedBySteamId;
    if (throwerId && nextCursors[throwerId]) {
      nextCursors[throwerId] = {
        ...nextCursors[throwerId],
        enemiesFlashed: nextCursors[throwerId].enemiesFlashed + 1,
      };
    }
  }

  // Attribute flash assists when a flashed player dies
  for (const died of newlyKilledIds) {
    const victimCursor = nextCursors[died.steamId64];
    const throwerId = victimCursor?.flashedBySteamId;
    if (
      throwerId &&
      nextCursors[throwerId] &&
      nextCursors[throwerId].teamSide !== died.teamSide &&
      nowMs - victimCursor.flashedAtMs <= 4500
    ) {
      nextCursors[throwerId] = {
        ...nextCursors[throwerId],
        flashAssists: nextCursors[throwerId].flashAssists + 1,
      };
    }
  }

  // Track Death Events & Trade Kills (5s window)
  const updatedDeathEvents = [...tracker.deathEvents];
  for (const died of newlyKilledIds) {
    if (!updatedDeathEvents.some((ev) => ev.steamId64 === died.steamId64)) {
      updatedDeathEvents.push({
        steamId64: died.steamId64,
        teamSide: died.teamSide,
        atMs: nowMs,
        traded: false,
      });
    }
  }

  for (const killer of newlyKillingIds) {
    const recentTeammateDeath = updatedDeathEvents.find(
      (ev) =>
        ev.teamSide === killer.teamSide &&
        !ev.traded &&
        nowMs - ev.atMs <= TRADE_WINDOW_MS,
    );
    if (recentTeammateDeath) {
      recentTeammateDeath.traded = true;
      if (nextCursors[killer.steamId64]) {
        nextCursors[killer.steamId64] = {
          ...nextCursors[killer.steamId64],
          tradeKills: nextCursors[killer.steamId64].tradeKills + 1,
        };
      }
      if (nextCursors[recentTeammateDeath.steamId64]) {
        nextCursors[recentTeammateDeath.steamId64] = {
          ...nextCursors[recentTeammateDeath.steamId64],
          wasTraded: true,
        };
      }
    }
  }

  // Opening Kill / Opening Death tracking
  let openingKillSteamId = tracker.openingKillSteamId;
  let openingDeathSteamId = tracker.openingDeathSteamId;
  let openingKillSide = tracker.openingKillSide;
  let openingDeathSide = tracker.openingDeathSide;

  if (!openingKillSteamId && newlyKillingIds.length > 0) {
    openingKillSteamId = newlyKillingIds[0].steamId64;
    openingKillSide = newlyKillingIds[0].teamSide;
  }
  if (!openingDeathSteamId && newlyKilledIds.length > 0) {
    openingDeathSteamId = newlyKilledIds[0].steamId64;
    openingDeathSide = newlyKilledIds[0].teamSide;
  }

  // Sample equipment values at end of freezetime (or first live tick if missed)
  let freezeEndCtEquip = tracker.freezeEndCtEquip;
  let freezeEndTEquip = tracker.freezeEndTEquip;
  if (roundPhase === 'freezetime') {
    freezeEndCtEquip = ctEquipSum;
    freezeEndTEquip = tEquipSum;
  } else if (roundPhase === 'live' && freezeEndCtEquip === 0 && freezeEndTEquip === 0) {
    freezeEndCtEquip = ctEquipSum;
    freezeEndTEquip = tEquipSum;
  }

  // Round start timestamp
  let liveStartedAtMs = tracker.liveStartedAtMs;
  if (roundPhase === 'live' && tracker.lastRoundPhase !== 'live' && liveStartedAtMs === null) {
    liveStartedAtMs = nowMs;
  } else if (roundPhase === 'live' && liveStartedAtMs === null) {
    liveStartedAtMs = nowMs;
  }

  // Bomb Planted / Defused attribution
  const rawBombState = (raw.bomb?.state ?? raw.round?.bomb ?? '').trim().toLowerCase();
  const bombPlayerId = (raw.bomb?.player ?? '').trim() || null;
  let bombPlanted = tracker.bombPlanted;
  let bombPlantedBySteamId = tracker.bombPlantedBySteamId;
  let bombDefusedBySteamId = tracker.bombDefusedBySteamId;

  if (rawBombState === 'planted' && !bombPlanted) {
    bombPlanted = true;
    if (bombPlayerId && nextCursors[bombPlayerId]) {
      bombPlantedBySteamId = bombPlayerId;
      nextCursors[bombPlayerId] = {
        ...nextCursors[bombPlayerId],
        bombPlanted: true,
      };
    }
  }
  if (rawBombState === 'defused' && tracker.lastBombState !== 'defused') {
    if (bombPlayerId && nextCursors[bombPlayerId]) {
      bombDefusedBySteamId = bombPlayerId;
      nextCursors[bombPlayerId] = {
        ...nextCursors[bombPlayerId],
        bombDefused: true,
      };
    }
  }

  // 1vN Clutch Entry Detection during live play (track per side so 1vN -> 1v1 credits either side)
  let ctClutchAttempt = tracker.ctClutchAttempt ?? null;
  let tClutchAttempt = tracker.tClutchAttempt ?? null;
  if (roundPhase === 'live') {
    if (!ctClutchAttempt && ctAliveCount === 1 && tAliveCount >= 1 && aliveCtIds.length === 1) {
      ctClutchAttempt = {
        steamId64: aliveCtIds[0],
        teamSide: 'CT',
        opponents: tAliveCount,
        is1v1: tAliveCount === 1,
      };
    } else if (ctClutchAttempt && !ctClutchAttempt.is1v1 && ctAliveCount === 1 && tAliveCount === 1) {
      ctClutchAttempt = { ...ctClutchAttempt, is1v1: true };
    }
    if (!tClutchAttempt && tAliveCount === 1 && ctAliveCount >= 1 && aliveTIds.length === 1) {
      tClutchAttempt = {
        steamId64: aliveTIds[0],
        teamSide: 'T',
        opponents: ctAliveCount,
        is1v1: ctAliveCount === 1,
      };
    } else if (tClutchAttempt && !tClutchAttempt.is1v1 && ctAliveCount === 1 && tAliveCount === 1) {
      tClutchAttempt = { ...tClutchAttempt, is1v1: true };
    }
  }
  const clutchAttempt = tracker.clutchAttempt ?? ctClutchAttempt ?? tClutchAttempt;

  tracker = {
    ...tracker,
    activeMapName: normalizedMapName,
    activeMatchId: matchId,
    activeSeriesId: seriesId,
    lastRoundPhase: roundPhase || tracker.lastRoundPhase,
    lastRoundNum: gsiRoundNum >= 0 ? gsiRoundNum : tracker.lastRoundNum,
    lastTotalScore: totalScore,
    liveStartedAtMs,
    freezeEndCtEquip,
    freezeEndTEquip,
    bombPlanted,
    bombPlantedBySteamId,
    bombDefusedBySteamId,
    lastBombState: rawBombState || tracker.lastBombState,
    openingKillSteamId,
    openingDeathSteamId,
    openingKillSide,
    openingDeathSide,
    deathEvents: updatedDeathEvents,
    clutchAttempt,
    ctClutchAttempt,
    tClutchAttempt,
    playerCursors: nextCursors,
  };

  // Commit RoundTelemetryRecord when round finishes (`round.phase === 'over'` with winTeam)
  let recordedRound = false;
  const gsiWinTeam: TeamSide | null =
    raw.round?.win_team === 'CT' || raw.round?.win_team === 'T' ? raw.round.win_team : null;

  if (roundPhase === 'over' && gsiWinTeam) {
    const completedRoundNumber = Math.max(1, totalScore || gsiRoundNum);
    const winnerTeamId = gsiWinTeam === teamASide ? teamAId : teamBId;
    const loserTeamId = gsiWinTeam === teamASide ? teamBId : teamAId;

    const roundWinStr = (raw.map?.round_wins?.[String(completedRoundNumber)] ?? '').toLowerCase();
    let winReason: RoundWinCondition = 'ELIMINATION';
    if (rawBombState === 'defused' || roundWinStr.includes('defuse')) {
      winReason = 'DEFUSE';
    } else if (rawBombState === 'exploded' || roundWinStr.includes('bomb')) {
      winReason = 'BOMB';
    } else if (roundWinStr.includes('time')) {
      winReason = 'TIME';
    }

    const durationSec =
      tracker.liveStartedAtMs !== null
        ? Math.max(1, Math.round((nowMs - tracker.liveStartedAtMs) / 1000))
        : 0;

    const teamASurvivors = teamASide === 'CT' ? ctAliveCount : tAliveCount;
    const teamBSurvivors = teamBSide === 'CT' ? ctAliveCount : tAliveCount;

    let teamATradeKills = 0;
    let teamADeaths = 0;
    let teamBTradeKills = 0;
    let teamBDeaths = 0;

    const playersRecord: Record<string, PlayerRoundTelemetryRecord> = {};
    const winningSideClutch =
      gsiWinTeam === 'CT' ? tracker.ctClutchAttempt : tracker.tClutchAttempt;
    const primaryRoundClutch =
      winningSideClutch ?? tracker.clutchAttempt ?? tracker.ctClutchAttempt ?? tracker.tClutchAttempt ?? null;

    for (const c of Object.values(tracker.playerCursors)) {
      const pTeamId = c.teamSide === teamASide ? teamAId : teamBId;
      const survived = c.lastHealth > 0;
      const kast = c.kills > 0 || c.assists > 0 || survived || c.wasTraded;
      const isOpeningKill = tracker.openingKillSteamId === c.steamId64;
      const isOpeningDeath = tracker.openingDeathSteamId === c.steamId64;
      const sideClutch =
        c.teamSide === 'CT' ? tracker.ctClutchAttempt : tracker.tClutchAttempt;
      const isClutchPlayer =
        sideClutch?.steamId64 === c.steamId64 || primaryRoundClutch?.steamId64 === c.steamId64;
      const playerClutchEntry =
        sideClutch?.steamId64 === c.steamId64 ? sideClutch : primaryRoundClutch;
      const clutchWon = Boolean(isClutchPlayer && c.teamSide === gsiWinTeam);

      if (c.teamSide === teamASide) {
        teamATradeKills += c.tradeKills;
        teamADeaths += c.deaths;
      } else {
        teamBTradeKills += c.tradeKills;
        teamBDeaths += c.deaths;
      }

      playersRecord[c.steamId64] = {
        steamId64: c.steamId64,
        alias: c.alias,
        teamId: pTeamId,
        side: c.teamSide,
        kills: c.kills,
        deaths: c.deaths,
        assists: c.assists,
        headshots: c.headshots,
        damage: c.damage,
        utilDamage: c.utilDamage,
        survived,
        kast,
        tradeKills: c.tradeKills,
        wasTraded: c.wasTraded,
        openingKill: isOpeningKill,
        openingDeath: isOpeningDeath,
        clutchEntered1v1: Boolean(isClutchPlayer && playerClutchEntry?.is1v1),
        clutchWon1v1: Boolean(isClutchPlayer && playerClutchEntry?.is1v1 && clutchWon),
        clutchWonAny: clutchWon,
        flashAssists: c.flashAssists,
        enemiesFlashed: c.enemiesFlashed,
        blindKills: c.blindKills,
        awpKills: c.awpKills,
        rifleKills: c.rifleKills,
        weaponKills: { ...c.weaponKills },
        bombPlanted: c.bombPlanted,
        bombDefused: c.bombDefused,
        mvps: c.mvps,
        ...(c.spawnPos ? { spawnPos: c.spawnPos } : {}),
        ...(c.openingPosCount > 0
          ? {
              openingAvgPos: {
                x: Number((c.openingPosSumX / c.openingPosCount).toFixed(1)),
                y: Number((c.openingPosSumY / c.openingPosCount).toFixed(1)),
                z: Number((c.openingPosSumZ / c.openingPosCount).toFixed(1)),
              },
            }
          : {}),
        ...(c.openingEndPos ? { openingEndPos: c.openingEndPos } : {}),
        ...(c.primaryWeapon ? { primaryWeapon: c.primaryWeapon } : {}),
      };
    }

    const roundRec: RoundTelemetryRecord = {
      roundNumber: completedRoundNumber,
      teamASide,
      teamBSide,
      winnerSide: gsiWinTeam,
      winnerTeamId,
      loserTeamId,
      winReason,
      durationSec,
      isPistol: isPistolRoundNumber(completedRoundNumber, context.halftimeFormat),
      isSecondRound: isSecondRoundNumber(completedRoundNumber, context.halftimeFormat),
      isOvertime: isOvertimeRoundNumber(completedRoundNumber, context.halftimeFormat),
      bombPlanted: tracker.bombPlanted || winReason === 'BOMB' || winReason === 'DEFUSE',
      bombPlantedBySteamId: tracker.bombPlantedBySteamId,
      bombDefusedBySteamId: tracker.bombDefusedBySteamId,
      openingKillSteamId: tracker.openingKillSteamId,
      openingDeathSteamId: tracker.openingDeathSteamId,
      openingKillTeamId:
        tracker.openingKillSide === teamASide
          ? teamAId
          : tracker.openingKillSide === teamBSide
          ? teamBId
          : null,
      openingDeathTeamId:
        tracker.openingDeathSide === teamASide
          ? teamAId
          : tracker.openingDeathSide === teamBSide
          ? teamBId
          : null,
      ctEquipValue: tracker.freezeEndCtEquip,
      tEquipValue: tracker.freezeEndTEquip,
      teamAEquipValue: teamASide === 'CT' ? tracker.freezeEndCtEquip : tracker.freezeEndTEquip,
      teamBEquipValue: teamBSide === 'CT' ? tracker.freezeEndCtEquip : tracker.freezeEndTEquip,
      clutchAttemptTeamId: primaryRoundClutch
        ? primaryRoundClutch.teamSide === teamASide
          ? teamAId
          : teamBId
        : null,
      clutchAttemptSteamId: primaryRoundClutch?.steamId64 ?? null,
      clutchAttemptOpponents: primaryRoundClutch?.opponents ?? 0,
      clutchWon: Boolean(primaryRoundClutch && primaryRoundClutch.teamSide === gsiWinTeam),
      teamASurvivors,
      teamBSurvivors,
      teamATradeKills,
      teamADeaths,
      teamBTradeKills,
      teamBDeaths,
      players: playersRecord,
    };

    nextRounds[String(completedRoundNumber)] = roundRec;
    recordedRound = true;
  }

  const scoreA = teamASide === 'CT' ? ctScore : tScore;
  const scoreB = teamBSide === 'CT' ? ctScore : tScore;
  const isOvertimeMap =
    Object.values(nextRounds).some((r) => r.isOvertime) ||
    (context.halftimeFormat === 'CSGO_MR15' ? totalScore > 30 : totalScore > 24);
  const isMapOver = mapPhase === 'gameover';
  const mapWinnerTeamId = isMapOver
    ? scoreA > scoreB
      ? teamAId
      : scoreB > scoreA
      ? teamBId
      : null
    : existingMapRec.winnerTeamId;

  const updatedMap: MapHistoryRecord = {
    ...existingMapRec,
    halftimeFormat: context.halftimeFormat,
    teamAId,
    teamBId,
    teamAName: teamMapping.teamA.name,
    teamBName: teamMapping.teamB.name,
    scoreA,
    scoreB,
    winnerTeamId: mapWinnerTeamId,
    isOvertime: isOvertimeMap,
    isCompleted: isMapOver || existingMapRec.isCompleted,
    updatedAtMs: nowMs,
    rounds: nextRounds,
  };

  db = {
    ...db,
    updatedAtMs: nowMs,
    activeMatchId: matchId,
    activeSeriesId: seriesId,
    maps: {
      ...db.maps,
      [matchId]: updatedMap,
    },
  };

  return { db, tracker, recordedRound };
}

export interface ComputedStatMetricValue {
  formatted: string;
  numericValue: number | null;
  secondary?: string;
}

export interface ComputeTeamMetricsParams {
  matchHistory: MatchHistoryDatabase;
  teamId: string;
  scope: StatsAggregationScope;
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  matchConfig: MatchConfig;
  fixtures: FixtureItem[];
  live: LiveGsiTelemetry;
  halftimeFormat?: HalftimeFormat;
  activeFixtureId?: string | null;
  mapNameFilter?: string | null;
}

function formatDurationMmSs(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '00:00';
  const sec = Math.round(totalSeconds);
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatSigned(val: number): string {
  if (val > 0) return `+${val}`;
  return String(val);
}

function formatSignedFloat(val: number, decimals = 1): string {
  const rounded = Number(val.toFixed(decimals));
  if (rounded > 0) return `+${rounded.toFixed(decimals)}`;
  return rounded.toFixed(decimals);
}

export function computeSxRating2FromTotals(params: {
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  rounds: number;
  kastRounds: number;
  survivedRounds: number;
  openingKills: number;
  openingDeaths: number;
  multiKillRounds: number;
  clutchesWon: number;
}): number {
  const r = Math.max(1, params.rounds);
  const kpr = params.kills / r;
  const dpr = params.deaths / r;
  const apr = params.assists / r;
  const adr = params.damage / r;
  const kastPct = (params.kastRounds / r) * 100;
  const survivalPct = (params.survivedRounds / r) * 100;
  const impact = Math.max(
    0,
    2.13 * kpr +
      0.42 * apr -
      0.41 +
      (params.openingKills - params.openingDeaths * 0.45) / r * 0.35 +
      (params.multiKillRounds * 0.25 + params.clutchesWon * 0.35) / r,
  );
  const rating =
    0.0073 * kastPct +
    0.3591 * kpr -
    0.5329 * dpr +
    0.2372 * impact +
    0.0032 * adr +
    0.1587 * (survivalPct > 0 ? 1 : 0.9);
  return Number(Math.max(0.1, rating).toFixed(2));
}

function resolveRelevantMapsAndSeries(params: {
  matchHistory: MatchHistoryDatabase;
  scope: StatsAggregationScope;
  teamId?: string;
  matchConfig: MatchConfig;
  activeFixtureId?: string | null;
  mapNameFilter?: string | null;
}) {
  const { matchHistory, scope, teamId, matchConfig, activeFixtureId, mapNameFilter } = params;
  const allMaps = Object.values(matchHistory.maps ?? {});
  const allSeries = Object.values(matchHistory.series ?? {});
  const normalizedFilterMap = mapNameFilter ? normalizeMapKey(mapNameFilter) : '';
  const filterMapsByMapName = (list: MapHistoryRecord[]) =>
    normalizedFilterMap
      ? list.filter((m) => (normalizeMapKey(m.mapName) || m.mapName) === normalizedFilterMap)
      : list;

  if (scope === 'CURRENT_MATCH') {
    const activeSeriesId =
      matchHistory.activeSeriesId ??
      buildDeterministicSeriesId({
        activeFixtureId,
        teamAId: matchConfig.teamAId,
        teamBId: matchConfig.teamBId,
      });
    const scopedSeries = allSeries.filter(
      (s) =>
        s.seriesId === activeSeriesId ||
        ((!teamId || s.teamAId === teamId || s.teamBId === teamId) &&
          s.teamAId === matchConfig.teamAId &&
          s.teamBId === matchConfig.teamBId),
    );
    const seriesIds = new Set(scopedSeries.map((s) => s.seriesId));
    const scopedMaps = filterMapsByMapName(
      allMaps.filter(
        (m) =>
          (matchHistory.activeMatchId && m.matchId === matchHistory.activeMatchId) ||
          seriesIds.has(m.seriesId) ||
          (m.teamAId === matchConfig.teamAId && m.teamBId === matchConfig.teamBId),
      ),
    );
    return {
      maps: teamId
        ? scopedMaps.filter((m) => m.teamAId === teamId || m.teamBId === teamId)
        : scopedMaps,
      series: teamId
        ? scopedSeries.filter((s) => s.teamAId === teamId || s.teamBId === teamId)
        : scopedSeries,
    };
  }

  const tournamentMaps = filterMapsByMapName(allMaps);
  return {
    maps: teamId
      ? tournamentMaps.filter((m) => m.teamAId === teamId || m.teamBId === teamId)
      : tournamentMaps,
    series: teamId
      ? allSeries.filter((s) => s.teamAId === teamId || s.teamBId === teamId)
      : allSeries,
  };
}

export interface PreferredSideVetoSummary {
  side: TeamSide | 'SPLIT' | null;
  ctPicks: number;
  tPicks: number;
  totalPicks: number;
  label: string;
  pillText: string;
}

/**
 * Strictly computes Preferred Starting Side ONLY from saved veto side picks (`chosen_side` / `sidePick`).
 * Never infers preferred side from round winrate.
 */
export function computePreferredSideFromVeto(params: {
  matchHistory: MatchHistoryDatabase;
  teamId: string;
  mapName: string;
  scope: StatsAggregationScope;
  matchConfig: MatchConfig;
  activeFixtureId?: string | null;
}): PreferredSideVetoSummary {
  const { matchHistory, teamId, mapName, scope, matchConfig, activeFixtureId } = params;
  const targetMap = normalizeMapKey(mapName) || mapName.trim().toLowerCase();
  if (!teamId || !targetMap) {
    return { side: null, ctPicks: 0, tPicks: 0, totalPicks: 0, label: 'N/A', pillText: 'N/A' };
  }

  const { series } = resolveRelevantMapsAndSeries({
    matchHistory,
    scope,
    teamId,
    matchConfig,
    activeFixtureId,
  });

  let ctPicks = 0;
  let tPicks = 0;
  const seenSeriesIds = new Set<string>();

  for (const s of series) {
    seenSeriesIds.add(s.seriesId);
    const actions: VetoHistoryActionRecord[] =
      Array.isArray(s.vetoActions) && s.vetoActions.length > 0
        ? s.vetoActions
        : buildVetoHistoryActions(s.vetoSteps ?? [], s.teamAId, s.teamBId);
    for (const act of actions) {
      const mKey = normalizeMapKey(act.mapName) || act.mapName.trim().toLowerCase();
      if (mKey !== targetMap) continue;
      if (act.side_picked_by !== teamId) continue;
      if (act.chosen_side === 'CT') ctPicks += 1;
      else if (act.chosen_side === 'T') tPicks += 1;
    }
  }

  // Also include unsaved active matchConfig.vetoSteps if its deterministic seriesId wasn't already counted
  const activeSeriesId = buildDeterministicSeriesId({
    activeFixtureId,
    teamAId: matchConfig.teamAId,
    teamBId: matchConfig.teamBId,
  });
  if (
    !seenSeriesIds.has(activeSeriesId) &&
    (matchConfig.teamAId === teamId || matchConfig.teamBId === teamId) &&
    Array.isArray(matchConfig.vetoSteps)
  ) {
    const actions = buildVetoHistoryActions(
      matchConfig.vetoSteps,
      matchConfig.teamAId,
      matchConfig.teamBId,
    );
    for (const act of actions) {
      const mKey = normalizeMapKey(act.mapName) || act.mapName.trim().toLowerCase();
      if (mKey !== targetMap) continue;
      if (act.side_picked_by !== teamId) continue;
      if (act.chosen_side === 'CT') ctPicks += 1;
      else if (act.chosen_side === 'T') tPicks += 1;
    }
  }

  const totalPicks = ctPicks + tPicks;
  if (totalPicks === 0) {
    return { side: null, ctPicks: 0, tPicks: 0, totalPicks: 0, label: 'N/A', pillText: 'N/A' };
  }
  if (ctPicks > tPicks) {
    return {
      side: 'CT',
      ctPicks,
      tPicks,
      totalPicks,
      label: `CT (${ctPicks}/${totalPicks})`,
      pillText: `CT (${ctPicks}/${totalPicks} PICKS)`,
    };
  }
  if (tPicks > ctPicks) {
    return {
      side: 'T',
      ctPicks,
      tPicks,
      totalPicks,
      label: `T (${tPicks}/${totalPicks})`,
      pillText: `T (${tPicks}/${totalPicks} PICKS)`,
    };
  }
  return {
    side: 'SPLIT',
    ctPicks,
    tPicks,
    totalPicks,
    label: `SPLIT (${ctPicks}/${totalPicks})`,
    pillText: `SPLIT (${ctPicks}/${totalPicks} PICKS)`,
  };
}

export function computePlayerMetrics(params: {
  matchHistory: MatchHistoryDatabase;
  steamId64: string;
  scope: StatsAggregationScope;
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  matchConfig: MatchConfig;
  live: LiveGsiTelemetry;
  activeFixtureId?: string | null;
  mapNameFilter?: string | null;
}): {
  player: PlayerMetadata | null;
  team: TeamMetadata | null;
  metrics: Record<PlayerStatMetricKey, ComputedStatMetricValue>;
} {
  const {
    matchHistory,
    steamId64,
    scope,
    teams,
    players,
    matchConfig,
    live,
    activeFixtureId,
    mapNameFilter,
  } = params;

  const playerMeta = findRegisteredPlayerForLive(players, steamId64) ?? players[0] ?? null;
  const resolvedSteamId = playerMeta?.steamId64 || steamId64;
  const candidateSteamIds = playerMeta ? getAllPlayerSteamIds(playerMeta) : [resolvedSteamId];
  const playerAliasNorm = normalizePlayerMatchName(playerMeta?.alias);
  const playerRealNorm = normalizePlayerMatchName(playerMeta?.realName);
  const team = playerMeta?.teamId
    ? teams.find((t) => t.id === playerMeta.teamId) ?? null
    : null;

  const { maps } = resolveRelevantMapsAndSeries({
    matchHistory,
    scope,
    matchConfig,
    activeFixtureId,
    mapNameFilter,
  });

  let rounds = 0;
  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let headshots = 0;
  let damage = 0;
  let utilDamage = 0;
  let kastRounds = 0;
  let survivedRounds = 0;
  let openingKills = 0;
  let openingDeaths = 0;
  let clutchesWon = 0;
  let clutch1v1Entered = 0;
  let clutch1v1Won = 0;
  let multiKillRounds = 0;
  let aces5k = 0;
  let flashAssists = 0;
  let enemiesFlashed = 0;
  let tradeKills = 0;
  let blindKills = 0;
  let awpKills = 0;
  let rifleKills = 0;
  let bombPlants = 0;
  let bombDefuses = 0;

  for (const mapRec of maps) {
    for (const roundRec of Object.values(mapRec.rounds ?? {})) {
      const roundPlayersMap = roundRec.players ?? {};
      let pRec: PlayerRoundTelemetryRecord | undefined = roundPlayersMap[resolvedSteamId];
      if (!pRec) {
        for (const altId of candidateSteamIds) {
          if (roundPlayersMap[altId]) {
            pRec = roundPlayersMap[altId];
            break;
          }
        }
      }
      if (!pRec && (playerAliasNorm || playerRealNorm)) {
        pRec = Object.values(roundPlayersMap).find((rec) => {
          const recNorm = normalizePlayerMatchName(rec?.alias);
          return Boolean(recNorm) && (recNorm === playerAliasNorm || recNorm === playerRealNorm);
        });
      }
      if (!pRec) continue;
      rounds += 1;
      kills += pRec.kills;
      deaths += pRec.deaths;
      assists += pRec.assists;
      headshots += pRec.headshots;
      damage += pRec.damage;
      utilDamage += pRec.utilDamage;
      if (pRec.kast) kastRounds += 1;
      if (pRec.survived) survivedRounds += 1;
      if (pRec.openingKill) openingKills += 1;
      if (pRec.openingDeath) openingDeaths += 1;
      if (pRec.clutchWonAny) clutchesWon += 1;
      if (pRec.clutchEntered1v1) clutch1v1Entered += 1;
      if (pRec.clutchWon1v1) clutch1v1Won += 1;
      if (pRec.kills >= 2) multiKillRounds += 1;
      if (pRec.kills >= 5) aces5k += 1;
      flashAssists += pRec.flashAssists;
      enemiesFlashed += pRec.enemiesFlashed;
      tradeKills += pRec.tradeKills;
      blindKills += pRec.blindKills;
      awpKills += pRec.awpKills;
      rifleKills += pRec.rifleKills;
      if (pRec.bombPlanted) bombPlants += 1;
      if (pRec.bombDefused) bombDefuses += 1;
    }
  }

  // Fallback to live telemetry / registered player metadata when no saved rounds match yet
  const livePlayer =
    live.players.find((lp) => playerHasSteamId(playerMeta, lp.steamId64)) ??
    live.players.find((lp) => {
      const lpNorm = normalizePlayerMatchName(lp.name);
      return Boolean(lpNorm) && (lpNorm === playerAliasNorm || lpNorm === playerRealNorm);
    }) ??
    live.players.find((lp) => lp.steamId64 === resolvedSteamId);
  if (rounds === 0) {
    if (livePlayer && (livePlayer.kills > 0 || livePlayer.deaths > 0 || live.map.ctScore + live.map.tScore > 0)) {
      rounds = Math.max(1, live.map.ctScore + live.map.tScore);
      kills = livePlayer.kills;
      deaths = livePlayer.deaths;
      assists = livePlayer.assists;
      damage = livePlayer.damage ?? Math.round((livePlayer.adr || 0) * rounds);
      headshots = Math.round(((livePlayer.hsPercent || 0) / 100) * kills);
    } else if (playerMeta) {
      rounds = Math.max(1, playerMeta.statRoundsPlayed ?? 20);
      kills = playerMeta.statKills ?? Math.round((playerMeta.statKd ?? 1) * 14);
      deaths = playerMeta.statDeaths ?? 14;
      assists = Math.round(rounds * 0.18);
      damage = playerMeta.statDamage ?? Math.round((playerMeta.statAdr ?? 75) * rounds);
      headshots =
        playerMeta.statHeadshots ??
        Math.round(((playerMeta.statHsPercent ?? 45) / 100) * Math.max(1, kills));
      kastRounds = Math.round(((playerMeta.statKast ?? 70) / 100) * rounds);
      survivedRounds = Math.max(0, rounds - deaths);
      openingKills = playerMeta.statOpeningKills ?? 0;
      clutchesWon = playerMeta.statClutches ?? 0;
      multiKillRounds = playerMeta.statMultiKills ?? 0;
      const wMap = playerMeta.statWeaponKills ?? {};
      for (const [wk, wc] of Object.entries(wMap)) {
        const clean = normalizeGsiWeaponShortName(wk);
        const killCount = Number(wc) || 0;
        if (clean === 'awp') awpKills += killCount;
        else if (RIFLE_WEAPONS.has(clean)) rifleKills += killCount;
      }
    }
  }

  const safeRounds = Math.max(1, rounds);
  const kdVal = Number((kills / Math.max(1, deaths)).toFixed(2));
  const kprVal = Number((kills / safeRounds).toFixed(2));
  const dprVal = Number((deaths / safeRounds).toFixed(2));
  const aprVal = Number((assists / safeRounds).toFixed(2));
  const adrVal = Number((damage / safeRounds).toFixed(1));
  const kastPctVal = rounds > 0 ? Number(((kastRounds / safeRounds) * 100).toFixed(1)) : Number((playerMeta?.statKast ?? 0).toFixed(1));
  const survivalPctVal = Number(((survivedRounds / safeRounds) * 100).toFixed(1));
  const hsPctVal = kills > 0 ? Math.min(100, Math.round((headshots / kills) * 100)) : Math.round(playerMeta?.statHsPercent ?? 0);
  const utilPerRnd = Number((utilDamage / safeRounds).toFixed(1));
  const flashedPerRnd = Number((enemiesFlashed / safeRounds).toFixed(2));
  const openingDuelDenom = openingKills + openingDeaths;
  const openingDuelWinPct = openingDuelDenom > 0 ? Number(((openingKills / openingDuelDenom) * 100).toFixed(1)) : 0;
  const clutch1v1WinPct = clutch1v1Entered > 0 ? Number(((clutch1v1Won / clutch1v1Entered) * 100).toFixed(1)) : 0;
  const multiKillPct = Number(((multiKillRounds / safeRounds) * 100).toFixed(1));
  const kdDiffVal = kills - deaths;
  const sxRating =
    rounds > 0 && (kills > 0 || deaths > 0 || damage > 0)
      ? computeSxRating2FromTotals({
          kills,
          deaths,
          assists,
          damage,
          rounds,
          kastRounds,
          survivedRounds,
          openingKills,
          openingDeaths,
          multiKillRounds,
          clutchesWon,
        })
      : Number((playerMeta?.statRating ?? 1.0).toFixed(2));

  const metrics: Record<PlayerStatMetricKey, ComputedStatMetricValue> = {
    SX_RATING: { formatted: sxRating.toFixed(2), numericValue: sxRating },
    KD: { formatted: kdVal.toFixed(2), numericValue: kdVal },
    KPR: { formatted: kprVal.toFixed(2), numericValue: kprVal },
    KAST_PCT: { formatted: `${kastPctVal.toFixed(1)}%`, numericValue: kastPctVal },
    ADR: { formatted: adrVal.toFixed(1), numericValue: adrVal },
    OPENING_KILLS: { formatted: String(openingKills), numericValue: openingKills },
    CLUTCHES_WON: { formatted: String(clutchesWon), numericValue: clutchesWon },
    MULTIKILL_ROUNDS: { formatted: String(multiKillRounds), numericValue: multiKillRounds },
    UTIL_DMG_PER_ROUND: { formatted: utilPerRnd.toFixed(1), numericValue: utilPerRnd },
    FLASH_ASSISTS: { formatted: String(flashAssists), numericValue: flashAssists },
    HS_PCT: { formatted: `${hsPctVal}%`, numericValue: hsPctVal },
    KD_DIFF: { formatted: formatSigned(kdDiffVal), numericValue: kdDiffVal },
    OPENING_DUEL_WIN_PCT: {
      formatted: openingDuelDenom > 0 ? `${openingDuelWinPct.toFixed(1)}%` : '0.0%',
      numericValue: openingDuelWinPct,
    },
    OPENING_DEATHS: { formatted: String(openingDeaths), numericValue: openingDeaths },
    DPR: { formatted: dprVal.toFixed(2), numericValue: dprVal },
    APR: { formatted: aprVal.toFixed(2), numericValue: aprVal },
    SURVIVAL_PCT: { formatted: `${survivalPctVal.toFixed(1)}%`, numericValue: survivalPctVal },
    TRADE_KILLS: { formatted: String(tradeKills), numericValue: tradeKills },
    CLUTCH_1V1_WIN_PCT: {
      formatted: clutch1v1Entered > 0 ? `${clutch1v1WinPct.toFixed(1)}%` : '—',
      numericValue: clutch1v1Entered > 0 ? clutch1v1WinPct : null,
    },
    AWP_RIFLE_KILLS: {
      formatted: `${awpKills} / ${rifleKills}`,
      numericValue: awpKills + rifleKills,
      secondary: `AWP ${awpKills} · RIFLE ${rifleKills}`,
    },
    BLIND_KILLS: { formatted: String(blindKills), numericValue: blindKills },
    ENEMIES_FLASHED_PER_ROUND: { formatted: flashedPerRnd.toFixed(2), numericValue: flashedPerRnd },
    BOMB_PLANTS_DEFUSES: {
      formatted: `${bombPlants} / ${bombDefuses}`,
      numericValue: bombPlants + bombDefuses,
      secondary: `${bombPlants}P · ${bombDefuses}D`,
    },
    ACES_5K: { formatted: String(aces5k), numericValue: aces5k },
    MULTI_KILL_PCT: { formatted: `${multiKillPct.toFixed(1)}%`, numericValue: multiKillPct },
  };

  return {
    player: playerMeta,
    team,
    metrics,
  };
}

export function computeTeamMetrics(params: ComputeTeamMetricsParams): {
  team: TeamMetadata | null;
  metrics: Record<TeamStatMetricKey, ComputedStatMetricValue>;
} {
  const {
    matchHistory,
    teamId,
    scope,
    teams,
    players,
    matchConfig,
    fixtures,
    live,
    activeFixtureId,
    mapNameFilter,
  } = params;

  const targetTeam = teams.find((t) => t.id === teamId) ?? teams[0] ?? null;
  const resolvedTeamId = targetTeam?.id || teamId;

  const { maps, series } = resolveRelevantMapsAndSeries({
    matchHistory,
    scope,
    teamId: resolvedTeamId,
    matchConfig,
    activeFixtureId,
    mapNameFilter,
  });

  // Series W/L
  let seriesWins = 0;
  let seriesLosses = 0;
  for (const s of series) {
    if (!s.isCompleted && !s.winnerTeamId) continue;
    if (s.winnerTeamId === resolvedTeamId) seriesWins += 1;
    else if (s.teamAId === resolvedTeamId || s.teamBId === resolvedTeamId) seriesLosses += 1;
  }
  if (seriesWins === 0 && seriesLosses === 0 && fixtures.length > 0 && scope === 'TOURNAMENT') {
    for (const f of fixtures) {
      if (f.status !== 'COMPLETED') continue;
      if (f.teamAId !== resolvedTeamId && f.teamBId !== resolvedTeamId) continue;
      const sA = f.scoreA ?? 0;
      const sB = f.scoreB ?? 0;
      if (f.teamAId === resolvedTeamId) {
        if (sA > sB) seriesWins += 1;
        else if (sB > sA) seriesLosses += 1;
      } else {
        if (sB > sA) seriesWins += 1;
        else if (sA > sB) seriesLosses += 1;
      }
    }
  }

  // Map W/L & Map Play / Ban counts
  let mapWins = 0;
  let mapLosses = 0;
  let otWins = 0;
  let otLosses = 0;
  const banCounts = new Map<string, number>();
  const playCounts = new Map<string, number>();

  for (const s of series) {
    const vetoList = s.vetoSteps ?? [];
    for (const step of vetoList) {
      const mKey = normalizeMapKey(step.mapName) || step.mapName;
      if (!mKey) continue;
      if (step.action === 'BAN' && step.teamId === resolvedTeamId) {
        banCounts.set(mKey, (banCounts.get(mKey) ?? 0) + 1);
      }
    }
  }
  if (series.length === 0 && Array.isArray(matchConfig.vetoSteps)) {
    for (const step of matchConfig.vetoSteps) {
      const mKey = normalizeMapKey(step.mapName) || step.mapName;
      if (!mKey) continue;
      if (step.action === 'BAN' && step.teamId === resolvedTeamId) {
        banCounts.set(mKey, (banCounts.get(mKey) ?? 0) + 1);
      }
    }
  }

  const countedSeriesMapKeys = new Set<string>();
  for (const mapRec of maps) {
    const mKey = normalizeMapKey(mapRec.mapName) || mapRec.mapName;
    if (mKey) {
      const dedupKey = `${mapRec.seriesId}::${mKey}`;
      if (!countedSeriesMapKeys.has(dedupKey)) {
        countedSeriesMapKeys.add(dedupKey);
        playCounts.set(mKey, (playCounts.get(mKey) ?? 0) + 1);
      }
    }
  }
  for (const s of series) {
    for (const step of s.vetoSteps ?? []) {
      const mKey = normalizeMapKey(step.mapName) || step.mapName;
      if (!mKey) continue;
      if ((step.action === 'PICK' || step.action === 'DECIDER') && step.status === 'COMPLETED') {
        const dedupKey = `${s.seriesId}::${mKey}`;
        if (!countedSeriesMapKeys.has(dedupKey)) {
          countedSeriesMapKeys.add(dedupKey);
          playCounts.set(mKey, (playCounts.get(mKey) ?? 0) + 1);
        }
      }
    }
  }

  // Round-level accumulators
  let roundsWon = 0;
  let roundsLost = 0;
  let ctRounds = 0;
  let ctWins = 0;
  let tRounds = 0;
  let tWins = 0;
  let pistolPlayed = 0;
  let pistolWon = 0;
  let secondPlayed = 0;
  let secondWon = 0;
  let durationSum = 0;
  let durationCount = 0;
  let clutchesWon = 0;
  let rounds5v4Entered = 0;
  let rounds5v4Won = 0;
  let rounds4v5Entered = 0;
  let rounds4v5Won = 0;
  let ecoPlayed = 0;
  let ecoWon = 0;
  let forcePlayed = 0;
  let forceWon = 0;
  let fullBuyPlayed = 0;
  let fullBuyWon = 0;
  let postPlantTPlayed = 0;
  let postPlantTWon = 0;
  let retakeCtPlayed = 0;
  let retakeCtWon = 0;
  let tRoundsTotalForPlant = 0;
  let tRoundsPlanted = 0;
  let lostRoundsCount = 0;
  let savedOnLostRounds = 0;
  let teamTradeKills = 0;
  let teamTotalDeaths = 0;
  let equipSum = 0;
  let equipCount = 0;
  let currentStreak = 0;
  let longestStreak = 0;

  for (const mapRec of maps) {
    const isTeamA = mapRec.teamAId === resolvedTeamId;
    const isTeamB = mapRec.teamBId === resolvedTeamId;
    if (!isTeamA && !isTeamB) continue;

    if (mapRec.isCompleted && mapRec.winnerTeamId) {
      if (mapRec.winnerTeamId === resolvedTeamId) {
        mapWins += 1;
        if (mapRec.isOvertime) otWins += 1;
      } else {
        mapLosses += 1;
        if (mapRec.isOvertime) otLosses += 1;
      }
    }

    const sortedRounds = Object.values(mapRec.rounds ?? {}).sort(
      (a, b) => a.roundNumber - b.roundNumber,
    );

    for (const r of sortedRounds) {
      const won = r.winnerTeamId === resolvedTeamId;
      const side: TeamSide = isTeamA ? r.teamASide : r.teamBSide;
      const teamEquip = isTeamA ? r.teamAEquipValue : r.teamBEquipValue;
      const oppEquip = isTeamA ? r.teamBEquipValue : r.teamAEquipValue;
      const survivors = isTeamA ? r.teamASurvivors : r.teamBSurvivors;
      const rTrades = isTeamA ? r.teamATradeKills : r.teamBTradeKills;
      const rDeaths = isTeamA ? r.teamADeaths : r.teamBDeaths;

      if (won) {
        roundsWon += 1;
        currentStreak += 1;
        if (currentStreak > longestStreak) longestStreak = currentStreak;
      } else {
        roundsLost += 1;
        currentStreak = 0;
        lostRoundsCount += 1;
        savedOnLostRounds += survivors;
      }

      if (side === 'CT') {
        ctRounds += 1;
        if (won) ctWins += 1;
        if (r.bombPlanted) {
          retakeCtPlayed += 1;
          if (won) retakeCtWon += 1;
        }
      } else {
        tRounds += 1;
        if (won) tWins += 1;
        tRoundsTotalForPlant += 1;
        if (r.bombPlanted) {
          tRoundsPlanted += 1;
          postPlantTPlayed += 1;
          if (won) postPlantTWon += 1;
        }
      }

      if (r.isPistol) {
        pistolPlayed += 1;
        if (won) pistolWon += 1;
      } else if (r.isSecondRound) {
        secondPlayed += 1;
        if (won) secondWon += 1;
      }

      if (r.durationSec > 0) {
        durationSum += r.durationSec;
        durationCount += 1;
      }

      if (r.clutchWon && r.clutchAttemptTeamId === resolvedTeamId) {
        clutchesWon += 1;
      }

      if (r.openingKillTeamId === resolvedTeamId) {
        rounds5v4Entered += 1;
        if (won) rounds5v4Won += 1;
      } else if (r.openingDeathTeamId === resolvedTeamId) {
        rounds4v5Entered += 1;
        if (won) rounds4v5Won += 1;
      }

      if (teamEquip > 0) {
        equipSum += teamEquip;
        equipCount += 1;
        if (!r.isPistol) {
          if (teamEquip < 10000) {
            ecoPlayed += 1;
            if (won) ecoWon += 1;
          } else if (teamEquip <= 20000) {
            forcePlayed += 1;
            if (won) forceWon += 1;
          }
          if (teamEquip > 20000 && oppEquip > 20000) {
            fullBuyPlayed += 1;
            if (won) fullBuyWon += 1;
          }
        }
      }

      teamTradeKills += rTrades;
      teamTotalDeaths += rDeaths;
    }
  }

  // Fallback for live current match when no completed rounds stored yet
  const liveMapNormalized = normalizeMapKey(live.map.name || matchConfig.currentMapName || '');
  const filterMapNormalized = mapNameFilter ? normalizeMapKey(mapNameFilter) : '';
  const liveMatchesFilter = !filterMapNormalized || liveMapNormalized === filterMapNormalized;
  if (
    liveMatchesFilter &&
    roundsWon === 0 &&
    roundsLost === 0 &&
    (matchConfig.teamAId === resolvedTeamId || matchConfig.teamBId === resolvedTeamId)
  ) {
    const isTeamA = matchConfig.teamAId === resolvedTeamId;
    const teamSide = isTeamA ? matchConfig.teamASide : matchConfig.teamASide === 'CT' ? 'T' : 'CT';
    roundsWon = teamSide === 'CT' ? live.map.ctScore : live.map.tScore;
    roundsLost = teamSide === 'CT' ? live.map.tScore : live.map.ctScore;
    if (isTeamA) {
      longestStreak = Math.max(longestStreak, matchConfig.teamAWinStreak ?? 0);
    } else {
      longestStreak = Math.max(longestStreak, matchConfig.teamBWinStreak ?? 0);
    }
    if (!filterMapNormalized && mapWins === 0 && mapLosses === 0) {
      mapWins = isTeamA ? matchConfig.teamASeriesScore : matchConfig.teamBSeriesScore;
      mapLosses = isTeamA ? matchConfig.teamBSeriesScore : matchConfig.teamASeriesScore;
    }
  }

  // Team Roster SX Rating average (up to 5 roster players)
  const teamRoster = players.filter((p) => p.teamId === resolvedTeamId).slice(0, 5);
  const rosterRatings = teamRoster.map((rp) => {
    const res = computePlayerMetrics({
      matchHistory,
      steamId64: rp.steamId64,
      scope,
      teams,
      players,
      matchConfig,
      live,
      activeFixtureId,
      mapNameFilter,
    });
    return res.metrics.SX_RATING.numericValue ?? 1.0;
  });
  const avgTeamRating =
    rosterRatings.length > 0
      ? Number((rosterRatings.reduce((acc, v) => acc + v, 0) / rosterRatings.length).toFixed(2))
      : 1.0;

  // Most Banned / Most Played map
  let topBannedMap = 'NONE';
  let topBannedCount = 0;
  for (const [mKey, cnt] of banCounts.entries()) {
    if (cnt > topBannedCount) {
      topBannedCount = cnt;
      topBannedMap = formatMapShortDisplay(mKey);
    }
  }

  let topPlayedMap = 'NONE';
  let topPlayedCount = 0;
  for (const [mKey, cnt] of playCounts.entries()) {
    if (cnt > topPlayedCount) {
      topPlayedCount = cnt;
      topPlayedMap = formatMapShortDisplay(mKey);
    }
  }

  const pct = (w: number, t: number) => (t > 0 ? Number(((w / t) * 100).toFixed(1)) : null);
  const fmtPct = (v: number | null) => (v !== null ? `${v.toFixed(1)}%` : '—');

  const roundDiff = roundsWon - roundsLost;
  const pistolPct = pct(pistolWon, pistolPlayed);
  const ctPct = pct(ctWins, ctRounds);
  const tPct = pct(tWins, tRounds);
  const ctTCombinedPct = pct(ctWins + tWins, ctRounds + tRounds);
  const avgDuration = durationCount > 0 ? durationSum / durationCount : 0;
  const wr5v4 = pct(rounds5v4Won, rounds5v4Entered);
  const wr4v5 = pct(rounds4v5Won, rounds4v5Entered);
  const ecoPct = pct(ecoWon, ecoPlayed);
  const secondPct = pct(secondWon, secondPlayed);
  const postPlantPct = pct(postPlantTWon, postPlantTPlayed);
  const retakePct = pct(retakeCtWon, retakeCtPlayed);
  const plantRatePct = pct(tRoundsPlanted, tRoundsTotalForPlant);
  const forcePct = pct(forceWon, forcePlayed);
  const fullBuyPct = pct(fullBuyWon, fullBuyPlayed);
  const saveRate = lostRoundsCount > 0 ? Number((savedOnLostRounds / lostRoundsCount).toFixed(2)) : null;
  const tradePct = pct(teamTradeKills, teamTotalDeaths);
  const otTotal = otWins + otLosses;
  const otPct = pct(otWins, otTotal);
  const avgEquip = equipCount > 0 ? Math.round(equipSum / equipCount) : null;

  const totalMapsRecorded = mapWins + mapLosses;
  const mapWinPctVal =
    totalMapsRecorded > 0 ? Number(((mapWins / totalMapsRecorded) * 100).toFixed(1)) : null;
  const targetPrefMap =
    (mapNameFilter && normalizeMapKey(mapNameFilter)) ||
    normalizeMapKey(live.map.name || matchConfig.currentMapName || 'de_mirage') ||
    'de_mirage';
  const preferredSideSummary = computePreferredSideFromVeto({
    matchHistory,
    teamId: resolvedTeamId,
    mapName: targetPrefMap,
    scope,
    matchConfig,
    activeFixtureId,
  });
  const mapsParticipatedCount = Math.max(
    totalMapsRecorded,
    maps.filter((m) => m.teamAId === resolvedTeamId || m.teamBId === resolvedTeamId).length,
  );
  const hasAnyRoundSamples = roundsWon + roundsLost > 0;
  const avgRoundMargin =
    hasAnyRoundSamples && mapsParticipatedCount > 0
      ? Number((roundDiff / mapsParticipatedCount).toFixed(1))
      : null;
  const postPlantRetakeNum =
    postPlantPct !== null && retakePct !== null
      ? Number(((postPlantPct + retakePct) / 2).toFixed(1))
      : postPlantPct ?? retakePct;

  const metrics: Record<TeamStatMetricKey, ComputedStatMetricValue> = {
    SX_RATING: { formatted: avgTeamRating.toFixed(2), numericValue: avgTeamRating },
    SERIES_WL: {
      formatted: `${seriesWins} - ${seriesLosses}`,
      numericValue: seriesWins - seriesLosses,
    },
    MAP_WL: {
      formatted: `${mapWins} - ${mapLosses}`,
      numericValue: mapWins - mapLosses,
    },
    MAP_WIN_RECORD: {
      formatted:
        totalMapsRecorded > 0
          ? `${Math.round((mapWins / totalMapsRecorded) * 100)}% (${mapWins}W - ${mapLosses}L)`
          : '0% (0W - 0L)',
      numericValue: mapWinPctVal,
    },
    PREFERRED_SIDE_VETO: {
      formatted: preferredSideSummary.label,
      numericValue: null,
    },
    ROUND_DIFF: {
      formatted: formatSigned(roundDiff),
      numericValue: roundDiff,
    },
    AVG_ROUND_MARGIN: {
      formatted: avgRoundMargin !== null ? formatSignedFloat(avgRoundMargin, 1) : '—',
      numericValue: avgRoundMargin,
    },
    MOST_BANNED_MAP: {
      formatted: topBannedCount > 0 ? `${topBannedMap} (${topBannedCount})` : 'NONE',
      numericValue: null,
    },
    MOST_PLAYED_MAP: {
      formatted: topPlayedCount > 0 ? `${topPlayedMap} (${topPlayedCount})` : 'NONE',
      numericValue: null,
    },
    PISTOL_WIN_PCT: { formatted: fmtPct(pistolPct), numericValue: pistolPct },
    CT_T_WIN_PCT: {
      formatted:
        ctPct !== null || tPct !== null
          ? `${ctPct !== null ? `${ctPct.toFixed(0)}%` : '—'} / ${tPct !== null ? `${tPct.toFixed(0)}%` : '—'}`
          : '—',
      numericValue: ctTCombinedPct,
      secondary: 'CT % / T %',
    },
    AVG_ROUND_TIME: {
      formatted: durationCount > 0 ? formatDurationMmSs(avgDuration) : '—',
      numericValue: durationCount > 0 ? avgDuration : null,
    },
    CLUTCHES_WON: { formatted: String(clutchesWon), numericValue: clutchesWon },
    WR_5V4: { formatted: fmtPct(wr5v4), numericValue: wr5v4 },
    WR_4V5: { formatted: fmtPct(wr4v5), numericValue: wr4v5 },
    ECO_WIN_PCT: { formatted: fmtPct(ecoPct), numericValue: ecoPct },
    SECOND_ROUND_WIN_PCT: { formatted: fmtPct(secondPct), numericValue: secondPct },
    POST_PLANT_WIN_PCT: { formatted: fmtPct(postPlantPct), numericValue: postPlantPct },
    RETAKE_WIN_PCT: { formatted: fmtPct(retakePct), numericValue: retakePct },
    POST_PLANT_RETAKE_PCT: {
      formatted:
        postPlantPct !== null || retakePct !== null
          ? `${postPlantPct !== null ? `${postPlantPct.toFixed(0)}%` : '—'} / ${
              retakePct !== null ? `${retakePct.toFixed(0)}%` : '—'
            }`
          : '—',
      numericValue: postPlantRetakeNum,
      secondary: 'POST-PLANT / RETAKE',
    },
    BOMB_PLANT_RATE_PCT: { formatted: fmtPct(plantRatePct), numericValue: plantRatePct },
    FORCE_BUY_WIN_PCT: { formatted: fmtPct(forcePct), numericValue: forcePct },
    FULL_BUY_WIN_PCT: { formatted: fmtPct(fullBuyPct), numericValue: fullBuyPct },
    SAVE_RATE: {
      formatted: saveRate !== null ? saveRate.toFixed(2) : '—',
      numericValue: saveRate,
    },
    TRADE_KILL_PCT: { formatted: fmtPct(tradePct), numericValue: tradePct },
    LONGEST_WIN_STREAK: {
      formatted: `${longestStreak}W`,
      numericValue: longestStreak,
    },
    OT_RECORD_WIN_PCT: {
      formatted: otTotal > 0 ? `${otWins}-${otLosses} (${otPct?.toFixed(0)}%)` : '0-0 (—)',
      numericValue: otPct,
    },
    AVG_EQUIP_VALUE: {
      formatted: avgEquip !== null ? formatMoneyUsd(avgEquip) : '—',
      numericValue: avgEquip,
    },
  };

  return {
    team: targetTeam,
    metrics,
  };
}

export interface MapOverviewRecentFormEntry {
  matchId: string;
  won: boolean;
  scoreText: string;
  isLatest: boolean;
}

export interface MapOverviewOpeningSlot {
  slotNumber: number; // 1..5
  steamId64: string;
  alias: string;
  weaponKey: string;
  radarX: number; // 0..1000 SVG space
  radarY: number; // 0..1000 SVG space
  spawnX: number; // 0..1000 SVG space
  spawnY: number; // 0..1000 SVG space
  hasRecordedPosition: boolean;
  isManualOverride: boolean;
}

export interface TeamMapOverviewSummary {
  team: TeamMetadata | null;
  mapName: string;
  mapWins: number;
  mapLosses: number;
  winRatePct: number;
  preferredSide: PreferredSideVetoSummary;
  recentForm: MapOverviewRecentFormEntry[];
  roster: PlayerMetadata[];
  openingSetups: {
    CT: MapOverviewOpeningSlot[];
    T: MapOverviewOpeningSlot[];
  };
}

interface CalibratedRadarDefaultSpread {
  ctSpawn: [number, number];
  tSpawn: [number, number];
  ctDefaults: Array<[number, number]>;
  tOpeningRoutes: Array<[number, number]>;
}

const DEFAULT_MAP_OPENING_SPREADS: Record<string, CalibratedRadarDefaultSpread> = {
  de_mirage: {
    ctSpawn: [265, 650],
    tSpawn: [850, 340],
    ctDefaults: [
      [350, 740],
      [405, 635],
      [510, 485],
      [430, 310],
      [255, 255],
    ],
    tOpeningRoutes: [
      [660, 710],
      [645, 595],
      [685, 445],
      [620, 290],
      [515, 225],
    ],
  },
  de_inferno: {
    ctSpawn: [825, 295],
    tSpawn: [175, 625],
    ctDefaults: [
      [755, 635],
      [660, 520],
      [560, 470],
      [485, 290],
      [420, 235],
    ],
    tOpeningRoutes: [
      [510, 710],
      [530, 590],
      [475, 485],
      [370, 390],
      [345, 260],
    ],
  },
  de_dust2: {
    ctSpawn: [600, 215],
    tSpawn: [395, 865],
    ctDefaults: [
      [760, 305],
      [690, 405],
      [530, 310],
      [410, 345],
      [215, 240],
    ],
    tOpeningRoutes: [
      [740, 620],
      [635, 560],
      [490, 535],
      [365, 560],
      [230, 445],
    ],
  },
  de_ancient: {
    ctSpawn: [490, 180],
    tSpawn: [500, 865],
    ctDefaults: [
      [245, 315],
      [335, 395],
      [510, 385],
      [695, 415],
      [765, 310],
    ],
    tOpeningRoutes: [
      [285, 575],
      [430, 595],
      [515, 550],
      [645, 610],
      [745, 535],
    ],
  },
  de_anubis: {
    ctSpawn: [455, 195],
    tSpawn: [525, 885],
    ctDefaults: [
      [740, 310],
      [675, 430],
      [515, 385],
      [330, 445],
      [255, 345],
    ],
    tOpeningRoutes: [
      [705, 585],
      [605, 560],
      [495, 545],
      [395, 600],
      [295, 555],
    ],
  },
  de_nuke: {
    ctSpawn: [740, 485],
    tSpawn: [175, 545],
    ctDefaults: [
      [605, 390],
      [555, 475],
      [615, 535],
      [540, 645],
      [685, 640],
    ],
    tOpeningRoutes: [
      [355, 425],
      [415, 495],
      [445, 565],
      [395, 660],
      [475, 705],
    ],
  },
  de_train: {
    ctSpawn: [770, 745],
    tSpawn: [215, 255],
    ctDefaults: [
      [640, 420],
      [560, 485],
      [615, 575],
      [545, 710],
      [660, 745],
    ],
    tOpeningRoutes: [
      [460, 355],
      [445, 465],
      [430, 565],
      [385, 685],
      [455, 735],
    ],
  },
  de_overpass: {
    ctSpawn: [475, 245],
    tSpawn: [600, 875],
    ctDefaults: [
      [345, 355],
      [435, 395],
      [530, 350],
      [625, 455],
      [670, 345],
    ],
    tOpeningRoutes: [
      [385, 585],
      [455, 645],
      [555, 625],
      [655, 610],
      [685, 520],
    ],
  },
  de_vertigo: {
    ctSpawn: [500, 210],
    tSpawn: [390, 825],
    ctDefaults: [
      [625, 465],
      [565, 545],
      [475, 475],
      [325, 415],
      [255, 355],
    ],
    tOpeningRoutes: [
      [635, 675],
      [575, 650],
      [465, 625],
      [340, 620],
      [270, 545],
    ],
  },
  de_cache: {
    ctSpawn: [220, 495],
    tSpawn: [805, 515],
    ctDefaults: [
      [365, 315],
      [410, 405],
      [445, 515],
      [420, 650],
      [350, 715],
    ],
    tOpeningRoutes: [
      [565, 310],
      [615, 430],
      [585, 520],
      [605, 655],
      [555, 725],
    ],
  },
};

function clampSvgCoord(v: number, min = 50, max = 950): number {
  if (!Number.isFinite(v)) return 500;
  return Math.max(min, Math.min(max, Number(v.toFixed(1))));
}

export function buildMapOverviewOverrideScopeKey(
  mapName: string,
  teamId: string,
  side: TeamSide,
): string {
  const normMap = normalizeMapKey(mapName) || mapName.trim().toLowerCase() || 'de_mirage';
  return `${normMap}::${teamId || 'team'}::${side}`;
}

export function computeTeamMapOverviewSummary(params: {
  matchHistory: MatchHistoryDatabase;
  teamId: string;
  mapName: string;
  scope: StatsAggregationScope;
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  matchConfig: MatchConfig;
  live: LiveGsiTelemetry;
  sceneSettings?: SceneSettings;
  activeFixtureId?: string | null;
}): TeamMapOverviewSummary {
  const {
    matchHistory,
    teamId,
    mapName,
    scope,
    teams,
    players,
    matchConfig,
    live,
    sceneSettings,
    activeFixtureId,
  } = params;

  const targetTeam = teams.find((t) => t.id === teamId) ?? null;
  const resolvedTeamId = targetTeam?.id || teamId;
  const normMap = normalizeMapKey(mapName) || 'de_mirage';
  const radarCfg = resolveMapRadarConfig(normMap);
  const spread = DEFAULT_MAP_OPENING_SPREADS[radarCfg.normalizedMapName] ?? DEFAULT_MAP_OPENING_SPREADS.de_mirage;

  const { maps } = resolveRelevantMapsAndSeries({
    matchHistory,
    scope,
    teamId: resolvedTeamId,
    matchConfig,
    activeFixtureId,
    mapNameFilter: normMap,
  });

  const sortedMaps = [...maps].sort((a, b) => (a.updatedAtMs || a.startedAtMs) - (b.updatedAtMs || b.startedAtMs));
  let mapWins = 0;
  let mapLosses = 0;
  const completedFormEntries: Array<{ matchId: string; won: boolean; scoreText: string }> = [];

  for (const m of sortedMaps) {
    const isTeamA = m.teamAId === resolvedTeamId;
    const isTeamB = m.teamBId === resolvedTeamId;
    if (!isTeamA && !isTeamB) continue;
    const ourScore = isTeamA ? m.scoreA : m.scoreB;
    const oppScore = isTeamA ? m.scoreB : m.scoreA;
    if (m.isCompleted && m.winnerTeamId) {
      const won = m.winnerTeamId === resolvedTeamId;
      if (won) mapWins += 1;
      else mapLosses += 1;
      completedFormEntries.push({
        matchId: m.matchId,
        won,
        scoreText: `${ourScore}-${oppScore}`,
      });
    } else if (m.isCompleted && ourScore !== oppScore) {
      const won = ourScore > oppScore;
      if (won) mapWins += 1;
      else mapLosses += 1;
      completedFormEntries.push({
        matchId: m.matchId,
        won,
        scoreText: `${ourScore}-${oppScore}`,
      });
    }
  }

  const last5 = completedFormEntries.slice(-5);
  const recentForm: MapOverviewRecentFormEntry[] = last5.map((item, idx) => ({
    ...item,
    isLatest: idx === last5.length - 1,
  }));

  const totalMaps = mapWins + mapLosses;
  const winRatePct = totalMaps > 0 ? Math.round((mapWins / totalMaps) * 100) : 0;

  const preferredSide = computePreferredSideFromVeto({
    matchHistory,
    teamId: resolvedTeamId,
    mapName: normMap,
    scope,
    matchConfig,
    activeFixtureId,
  });

  const teamRoster = players.filter((p) => p.teamId === resolvedTeamId).slice(0, 5);
  const livePlayersForTeam = live.players.filter((lp) => {
    const meta = findRegisteredPlayerForLive(players, lp.steamId64, lp.name, resolvedTeamId);
    if (meta) return meta.teamId === resolvedTeamId;
    const liveSideForA = matchConfig.teamASide === 'T' ? 'T' : 'CT';
    if (resolvedTeamId === matchConfig.teamAId) return lp.teamSide === liveSideForA;
    if (resolvedTeamId === matchConfig.teamBId) return lp.teamSide !== liveSideForA;
    return false;
  });

  const rosterFallbackSlots: PlayerMetadata[] =
    teamRoster.length > 0
      ? teamRoster
      : livePlayersForTeam.slice(0, 5).map((lp) => ({
          steamId64: lp.steamId64,
          alias: lp.name,
          realName: lp.name,
          teamId: resolvedTeamId,
          country: '',
          role: 'Rifler',
          signatureWeapon: lp.activeWeapon || 'ak47',
        }));

  // Aggregate opening-15s positions per player & side from saved map rounds
  const buildSideSlots = (side: TeamSide): MapOverviewOpeningSlot[] => {
    const overrideMap =
      sceneSettings?.mapOverviewOverrides?.[
        buildMapOverviewOverrideScopeKey(normMap, resolvedTeamId, side)
      ] ?? {};

    return Array.from({ length: 5 }, (_, idx) => {
      const player = rosterFallbackSlots[idx];
      const steamId64 = player?.steamId64 || `slot-${resolvedTeamId}-${side}-${idx + 1}`;
      const candidateIds = player ? getAllPlayerSteamIds(player) : [steamId64];
      const alias = (player?.alias || `PLAYER ${idx + 1}`).toUpperCase();

      let sumOpenX = 0;
      let sumOpenY = 0;
      let openCount = 0;
      let sumSpawnX = 0;
      let sumSpawnY = 0;
      let spawnCount = 0;
      let recordedWeapon = '';

      for (const m of sortedMaps) {
        for (const r of Object.values(m.rounds ?? {})) {
          let pRec = r.players?.[steamId64];
          if (!pRec && r.players) {
            for (const altId of candidateIds) {
              if (r.players[altId]) {
                pRec = r.players[altId];
                break;
              }
            }
          }
          if (!pRec || pRec.side !== side) continue;
          const openPos = pRec.openingAvgPos ?? pRec.openingEndPos;
          if (openPos) {
            const pt = worldToRadarCoords(openPos.x, openPos.y, radarCfg.calibration);
            sumOpenX += pt.xPct * 10;
            sumOpenY += pt.yPct * 10;
            openCount += 1;
          }
          if (pRec.spawnPos) {
            const sPt = worldToRadarCoords(pRec.spawnPos.x, pRec.spawnPos.y, radarCfg.calibration);
            sumSpawnX += sPt.xPct * 10;
            sumSpawnY += sPt.yPct * 10;
            spawnCount += 1;
          }
          if (pRec.primaryWeapon && !NON_PRIMARY_WEAPONS.has(pRec.primaryWeapon)) {
            recordedWeapon = pRec.primaryWeapon;
          }
        }
      }

      const defaultPt =
        side === 'CT'
          ? spread.ctDefaults[idx] ?? [500, 500]
          : spread.tOpeningRoutes[idx] ?? [500, 500];
      const defaultSpawnBase = side === 'CT' ? spread.ctSpawn : spread.tSpawn;
      const spawnOffset = (idx - 2) * 14;

      const autoX = openCount > 0 ? clampSvgCoord(sumOpenX / openCount) : defaultPt[0];
      const autoY = openCount > 0 ? clampSvgCoord(sumOpenY / openCount) : defaultPt[1];
      const autoSpawnX =
        spawnCount > 0
          ? clampSvgCoord(sumSpawnX / spawnCount)
          : clampSvgCoord(defaultSpawnBase[0] + spawnOffset);
      const autoSpawnY =
        spawnCount > 0
          ? clampSvgCoord(sumSpawnY / spawnCount)
          : clampSvgCoord(defaultSpawnBase[1] + (idx % 2 === 0 ? -10 : 10));

      const manual = overrideMap[steamId64];
      const defaultWeapon =
        recordedWeapon ||
        player?.signatureWeapon ||
        (side === 'CT' ? 'm4a1_silencer' : 'ak47');

      return {
        slotNumber: idx + 1,
        steamId64,
        alias,
        weaponKey: defaultWeapon,
        radarX: manual ? clampSvgCoord(manual.x) : autoX,
        radarY: manual ? clampSvgCoord(manual.y) : autoY,
        spawnX: typeof manual?.startX === 'number' ? clampSvgCoord(manual.startX) : autoSpawnX,
        spawnY: typeof manual?.startY === 'number' ? clampSvgCoord(manual.startY) : autoSpawnY,
        hasRecordedPosition: openCount > 0,
        isManualOverride: Boolean(manual),
      };
    });
  };

  return {
    team: targetTeam,
    mapName: normMap,
    mapWins,
    mapLosses,
    winRatePct,
    preferredSide,
    recentForm,
    roster: rosterFallbackSlots,
    openingSetups: {
      CT: buildSideSlots('CT'),
      T: buildSideSlots('T'),
    },
  };
}
