import type {
  LiveGsiTelemetry,
  MapHistoryRecord,
  MatchConfig,
  MatchHistoryDatabase,
  RoundTelemetryRecord,
} from '../types/stagex';
import type { NormalizedPlayer, NormalizedTeamView } from './gsiDataHandler';
import { normalizeMapKey } from './stagexLogic';

export type TeamBuyTier = 'FULL' | 'SEMI' | 'ECO';

export function classifyTeamBuyTier(equipValue: number): TeamBuyTier {
  const safeEquip = Number.isFinite(equipValue) ? Math.max(0, equipValue) : 0;
  if (safeEquip > 20000) return 'FULL';
  if (safeEquip >= 10000) return 'SEMI';
  return 'ECO';
}

export function computeTeamCurrentEquipValue(players: ReadonlyArray<NormalizedPlayer>): number {
  let total = 0;
  for (const player of players) {
    if (typeof player.equipValue === 'number' && Number.isFinite(player.equipValue)) {
      total += Math.max(0, player.equipValue);
    }
  }
  return total;
}

export interface OpenerEfficiencyModel {
  hasData: boolean;
  leftOpk: number;
  rightOpk: number;
  totalDuels: number;
  leftOpkLabel: string;
  rightOpkLabel: string;
  left5v4ConvPct: number;
  right5v4ConvPct: number;
}

export interface EconomyTrendRowModel {
  roundNumber: number;
  leftBuy: TeamBuyTier;
  rightBuy: TeamBuyTier;
  isCurrentRound: boolean;
}

export interface EconomyTrendModel {
  hasData: boolean;
  rows: EconomyTrendRowModel[];
}

export interface MultiClutchTallyModel {
  hasData: boolean;
  subtitle: 'THIS MAP' | 'THE SERIES SO FAR';
  k2Left: number;
  k2Right: number;
  k3Left: number;
  k3Right: number;
  k4Left: number;
  k4Right: number;
  k5Left: number;
  k5Right: number;
  clutch1v2Left: number;
  clutch1v2Right: number;
  clutch1v3PlusLeft: number;
  clutch1v3PlusRight: number;
}

export interface TopFraggerPlayerStats {
  steamId64: string;
  name: string;
  avatarUrl?: string;
  kills: number;
  deaths: number;
  adr: number;
  hsPct: number;
  multikillRounds: number;
  openingKills: number;
}

export interface TopFraggersH2HModel {
  hasData: boolean;
  left: TopFraggerPlayerStats;
  right: TopFraggerPlayerStats;
}

export interface TeamUtilsImpactModel {
  hasData: boolean;
  leftUtilDamage: number;
  rightUtilDamage: number;
  leftEnemiesFlashed: number;
  rightEnemiesFlashed: number;
  leftFlashAssists: number;
  rightFlashAssists: number;
  leftLeaderName: string;
  rightLeaderName: string;
}

export interface FreezetimePanelsBundle {
  openerEfficiency: OpenerEfficiencyModel;
  economyTrend: EconomyTrendModel;
  multiClutch: MultiClutchTallyModel;
  topFraggersH2H: TopFraggersH2HModel;
  teamUtilsImpact: TeamUtilsImpactModel;
}

export interface BuildFreezetimePanelsInput {
  matchHistory: MatchHistoryDatabase;
  matchConfig: MatchConfig;
  live: LiveGsiTelemetry;
  leftTeam: NormalizedTeamView;
  rightTeam: NormalizedTeamView;
  displayRound: number;
  isDemoMode: boolean;
}

function resolveActiveMapRecord(
  matchHistory: MatchHistoryDatabase,
  matchConfig: MatchConfig,
  live: LiveGsiTelemetry,
): MapHistoryRecord | null {
  if (matchHistory.activeMatchId && matchHistory.maps[matchHistory.activeMatchId]) {
    return matchHistory.maps[matchHistory.activeMatchId];
  }

  const liveMapKey = normalizeMapKey(live.map.name || matchConfig.currentMapName || '');
  const maps = Object.values(matchHistory.maps ?? {});
  if (!maps.length) return null;

  const matching = maps
    .filter((m) => {
      const samePair =
        (m.teamAId === matchConfig.teamAId && m.teamBId === matchConfig.teamBId) ||
        (m.teamAId === matchConfig.teamBId && m.teamBId === matchConfig.teamAId);
      if (!samePair) return false;
      if (liveMapKey && normalizeMapKey(m.mapName) !== liveMapKey) return false;
      return true;
    })
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));

  return matching[0] ?? null;
}

function resolveSeriesMapRecords(
  matchHistory: MatchHistoryDatabase,
  activeMap: MapHistoryRecord | null,
): MapHistoryRecord[] {
  const seriesId = activeMap?.seriesId || matchHistory.activeSeriesId;
  if (!seriesId) {
    return activeMap ? [activeMap] : [];
  }
  const seriesMaps = Object.values(matchHistory.maps ?? {})
    .filter((m) => m.seriesId === seriesId && Object.keys(m.rounds ?? {}).length > 0)
    .sort((a, b) => (a.startedAtMs || 0) - (b.startedAtMs || 0));
  if (seriesMaps.length > 0) return seriesMaps;
  return activeMap ? [activeMap] : [];
}

function resolveTeamSideSlot(
  teamId: string | null | undefined,
  steamId: string | null | undefined,
  leftTeamId: string,
  rightTeamId: string,
  leftSteamIds: Set<string>,
  rightSteamIds: Set<string>,
): 'left' | 'right' | null {
  if (teamId) {
    if (teamId === leftTeamId) return 'left';
    if (teamId === rightTeamId) return 'right';
  }
  if (steamId) {
    if (leftSteamIds.has(steamId)) return 'left';
    if (rightSteamIds.has(steamId)) return 'right';
  }
  return null;
}

function resolveRoundTeamEquip(
  round: RoundTelemetryRecord,
  mapRecord: MapHistoryRecord,
  leftTeamId: string,
  rightTeamId: string,
): { leftEquip: number; rightEquip: number } {
  if (mapRecord.teamAId === leftTeamId) {
    return { leftEquip: round.teamAEquipValue, rightEquip: round.teamBEquipValue };
  }
  if (mapRecord.teamBId === leftTeamId || mapRecord.teamAId === rightTeamId) {
    return { leftEquip: round.teamBEquipValue, rightEquip: round.teamAEquipValue };
  }
  return { leftEquip: round.teamAEquipValue, rightEquip: round.teamBEquipValue };
}

function buildDemoPanelsBundle(
  leftTeam: NormalizedTeamView,
  rightTeam: NormalizedTeamView,
  displayRound: number,
): FreezetimePanelsBundle {
  const leftTopPlayer = leftTeam.players[0];
  const rightTopPlayer = rightTeam.players[0];
  const leftName = (leftTopPlayer?.alias || 'DEMQQ').toUpperCase();
  const rightName = (rightTopPlayer?.alias || 'NIKO').toUpperCase();
  const currentRound = Math.max(5, displayRound || 15);

  return {
    openerEfficiency: {
      hasData: true,
      leftOpk: 3,
      rightOpk: 1,
      totalDuels: 4,
      leftOpkLabel: '3/4',
      rightOpkLabel: '1/4',
      left5v4ConvPct: 43,
      right5v4ConvPct: 57,
    },
    economyTrend: {
      hasData: true,
      rows: [
        { roundNumber: currentRound - 4, leftBuy: 'SEMI', rightBuy: 'FULL', isCurrentRound: false },
        { roundNumber: currentRound - 3, leftBuy: 'ECO', rightBuy: 'FULL', isCurrentRound: false },
        { roundNumber: currentRound - 2, leftBuy: 'FULL', rightBuy: 'FULL', isCurrentRound: false },
        { roundNumber: currentRound - 1, leftBuy: 'ECO', rightBuy: 'FULL', isCurrentRound: false },
        { roundNumber: currentRound, leftBuy: 'FULL', rightBuy: 'FULL', isCurrentRound: true },
      ],
    },
    multiClutch: {
      hasData: true,
      subtitle: 'THIS MAP',
      k2Left: 13,
      k2Right: 6,
      k3Left: 1,
      k3Right: 5,
      k4Left: 10,
      k4Right: 1,
      k5Left: 0,
      k5Right: 0,
      clutch1v2Left: 1,
      clutch1v2Right: 0,
      clutch1v3PlusLeft: 0,
      clutch1v3PlusRight: 0,
    },
    topFraggersH2H: {
      hasData: true,
      left: {
        steamId64: leftTopPlayer?.steamId64 || 'demo-left-1',
        name: leftName,
        avatarUrl: leftTopPlayer?.avatarUrl,
        kills: 22,
        deaths: 5,
        adr: 100,
        hsPct: 41,
        multikillRounds: 6,
        openingKills: 5,
      },
      right: {
        steamId64: rightTopPlayer?.steamId64 || 'demo-right-1',
        name: rightName,
        avatarUrl: rightTopPlayer?.avatarUrl,
        kills: 19,
        deaths: 11,
        adr: 86,
        hsPct: 51,
        multikillRounds: 3,
        openingKills: 1,
      },
    },
    teamUtilsImpact: {
      hasData: true,
      leftUtilDamage: 220,
      rightUtilDamage: 196,
      leftEnemiesFlashed: 7,
      rightEnemiesFlashed: 11,
      leftFlashAssists: 5,
      rightFlashAssists: 11,
      leftLeaderName: leftName,
      rightLeaderName: rightName,
    },
  };
}

export function buildFreezetimePanelsBundle(
  input: BuildFreezetimePanelsInput,
): FreezetimePanelsBundle {
  const { matchHistory, matchConfig, live, leftTeam, rightTeam, displayRound, isDemoMode } = input;

  if (isDemoMode) {
    return buildDemoPanelsBundle(leftTeam, rightTeam, displayRound);
  }

  const leftTeamId = leftTeam.meta.id;
  const rightTeamId = rightTeam.meta.id;
  const leftSteamIds = new Set(leftTeam.players.map((p) => p.steamId64));
  const rightSteamIds = new Set(rightTeam.players.map((p) => p.steamId64));

  const activeMap = resolveActiveMapRecord(matchHistory, matchConfig, live);
  const activeMapRounds = activeMap
    ? Object.values(activeMap.rounds ?? {}).sort((a, b) => a.roundNumber - b.roundNumber)
    : [];
  const seriesMaps = resolveSeriesMapRecords(matchHistory, activeMap);
  const isSeriesScope = seriesMaps.length > 1;
  const multiClutchMaps = isSeriesScope ? seriesMaps : activeMap ? [activeMap] : [];

  // 1. OPENER EFFICIENCY (current map)
  let leftOpk = 0;
  let rightOpk = 0;
  let left5v4Wins = 0;
  let right5v4Wins = 0;

  for (const round of activeMapRounds) {
    const openerSlot = resolveTeamSideSlot(
      round.openingKillTeamId,
      round.openingKillSteamId,
      leftTeamId,
      rightTeamId,
      leftSteamIds,
      rightSteamIds,
    );
    const winnerSlot = resolveTeamSideSlot(
      round.winnerTeamId,
      null,
      leftTeamId,
      rightTeamId,
      leftSteamIds,
      rightSteamIds,
    );
    if (openerSlot === 'left') {
      leftOpk += 1;
      if (winnerSlot === 'left') left5v4Wins += 1;
    } else if (openerSlot === 'right') {
      rightOpk += 1;
      if (winnerSlot === 'right') right5v4Wins += 1;
    }
  }

  const totalDuels = leftOpk + rightOpk;
  const openerEfficiency: OpenerEfficiencyModel = {
    hasData: totalDuels > 0,
    leftOpk,
    rightOpk,
    totalDuels,
    leftOpkLabel: `${leftOpk}/${totalDuels}`,
    rightOpkLabel: `${rightOpk}/${totalDuels}`,
    left5v4ConvPct: leftOpk > 0 ? Math.round((left5v4Wins / leftOpk) * 100) : 0,
    right5v4ConvPct: rightOpk > 0 ? Math.round((right5v4Wins / rightOpk) * 100) : 0,
  };

  // 2. ECONOMY TREND (last 5 rounds including current freezetime round)
  const historyBuyRows: EconomyTrendRowModel[] = [];
  if (activeMap) {
    for (const round of activeMapRounds) {
      if (round.roundNumber === displayRound) continue;
      const { leftEquip, rightEquip } = resolveRoundTeamEquip(
        round,
        activeMap,
        leftTeamId,
        rightTeamId,
      );
      historyBuyRows.push({
        roundNumber: round.roundNumber,
        leftBuy: classifyTeamBuyTier(leftEquip),
        rightBuy: classifyTeamBuyTier(rightEquip),
        isCurrentRound: false,
      });
    }
  }
  const currentLeftEquip = computeTeamCurrentEquipValue(leftTeam.players);
  const currentRightEquip = computeTeamCurrentEquipValue(rightTeam.players);
  if (displayRound >= 1) {
    historyBuyRows.push({
      roundNumber: displayRound,
      leftBuy: classifyTeamBuyTier(currentLeftEquip),
      rightBuy: classifyTeamBuyTier(currentRightEquip),
      isCurrentRound: true,
    });
  }
  const last5EconRows = historyBuyRows.slice(-5);
  const economyTrend: EconomyTrendModel = {
    hasData: activeMapRounds.length >= 1 && last5EconRows.length >= 2,
    rows: last5EconRows,
  };

  // 3. MULTI & CLUTCH (current map, or series so far on Map 2+)
  let k2Left = 0;
  let k2Right = 0;
  let k3Left = 0;
  let k3Right = 0;
  let k4Left = 0;
  let k4Right = 0;
  let k5Left = 0;
  let k5Right = 0;
  let clutch1v2Left = 0;
  let clutch1v2Right = 0;
  let clutch1v3PlusLeft = 0;
  let clutch1v3PlusRight = 0;
  let multiScopeRoundsCount = 0;

  for (const mRec of multiClutchMaps) {
    for (const round of Object.values(mRec.rounds ?? {})) {
      multiScopeRoundsCount += 1;
      for (const pRec of Object.values(round.players ?? {})) {
        const slot = resolveTeamSideSlot(
          pRec.teamId,
          pRec.steamId64,
          leftTeamId,
          rightTeamId,
          leftSteamIds,
          rightSteamIds,
        );
        if (!slot) continue;
        if (pRec.kills === 2) {
          if (slot === 'left') k2Left += 1;
          else k2Right += 1;
        } else if (pRec.kills === 3) {
          if (slot === 'left') k3Left += 1;
          else k3Right += 1;
        } else if (pRec.kills === 4) {
          if (slot === 'left') k4Left += 1;
          else k4Right += 1;
        } else if (pRec.kills >= 5) {
          if (slot === 'left') k5Left += 1;
          else k5Right += 1;
        }
      }

      if (round.clutchWon) {
        const clutchSlot = resolveTeamSideSlot(
          round.clutchAttemptTeamId,
          round.clutchAttemptSteamId,
          leftTeamId,
          rightTeamId,
          leftSteamIds,
          rightSteamIds,
        );
        if (clutchSlot === 'left') {
          if (round.clutchAttemptOpponents === 2) clutch1v2Left += 1;
          else if (round.clutchAttemptOpponents >= 3) clutch1v3PlusLeft += 1;
        } else if (clutchSlot === 'right') {
          if (round.clutchAttemptOpponents === 2) clutch1v2Right += 1;
          else if (round.clutchAttemptOpponents >= 3) clutch1v3PlusRight += 1;
        }
      }
    }
  }

  const totalMultiClutchEvents =
    k2Left +
    k2Right +
    k3Left +
    k3Right +
    k4Left +
    k4Right +
    k5Left +
    k5Right +
    clutch1v2Left +
    clutch1v2Right +
    clutch1v3PlusLeft +
    clutch1v3PlusRight;

  const multiClutch: MultiClutchTallyModel = {
    hasData: totalMultiClutchEvents > 0 || multiScopeRoundsCount >= 2,
    subtitle: isSeriesScope ? 'THE SERIES SO FAR' : 'THIS MAP',
    k2Left,
    k2Right,
    k3Left,
    k3Right,
    k4Left,
    k4Right,
    k5Left,
    k5Right,
    clutch1v2Left,
    clutch1v2Right,
    clutch1v3PlusLeft,
    clutch1v3PlusRight,
  };

  // Per-player current map ledger aggregation (used by Top Fraggers H2H + Team Utils Impact)
  interface PlayerMapAcc {
    alias: string;
    kills: number;
    deaths: number;
    headshots: number;
    damage: number;
    rounds: number;
    multikillRounds: number;
    openingKills: number;
    utilDamage: number;
    enemiesFlashed: number;
    flashAssists: number;
  }
  const playerAccBySteam = new Map<string, PlayerMapAcc>();
  for (const round of activeMapRounds) {
    for (const pRec of Object.values(round.players ?? {})) {
      const existing = playerAccBySteam.get(pRec.steamId64) ?? {
        alias: pRec.alias,
        kills: 0,
        deaths: 0,
        headshots: 0,
        damage: 0,
        rounds: 0,
        multikillRounds: 0,
        openingKills: 0,
        utilDamage: 0,
        enemiesFlashed: 0,
        flashAssists: 0,
      };
      existing.alias = pRec.alias || existing.alias;
      existing.kills += pRec.kills;
      existing.deaths += pRec.deaths;
      existing.headshots += pRec.headshots;
      existing.damage += pRec.damage;
      existing.rounds += 1;
      if (pRec.kills >= 2) existing.multikillRounds += 1;
      if (pRec.openingKill) existing.openingKills += 1;
      existing.utilDamage += pRec.utilDamage;
      existing.enemiesFlashed += pRec.enemiesFlashed;
      existing.flashAssists += pRec.flashAssists;
      playerAccBySteam.set(pRec.steamId64, existing);
    }
  }

  // 4. TOP FRAGGERS H2H
  const pickTopFragger = (players: ReadonlyArray<NormalizedPlayer>): TopFraggerPlayerStats | null => {
    if (!players.length) return null;
    const candidates = players.map((p) => {
      const acc = playerAccBySteam.get(p.steamId64);
      const kills = Math.max(p.kills, acc?.kills ?? 0);
      const deaths = Math.max(p.deaths, acc?.deaths ?? 0);
      const computedAdr =
        p.adr > 0
          ? Math.round(p.adr)
          : acc && acc.rounds > 0
          ? Math.round(acc.damage / acc.rounds)
          : 0;
      const hsPct =
        acc && acc.kills > 0
          ? Math.min(100, Math.round((acc.headshots / acc.kills) * 100))
          : 0;
      return {
        steamId64: p.steamId64,
        name: (p.alias || 'PLAYER').toUpperCase(),
        avatarUrl: p.avatarUrl,
        kills,
        deaths,
        adr: computedAdr,
        hsPct,
        multikillRounds: acc?.multikillRounds ?? 0,
        openingKills: acc?.openingKills ?? 0,
      };
    });
    candidates.sort((a, b) => {
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.adr !== a.adr) return b.adr - a.adr;
      return a.deaths - b.deaths;
    });
    return candidates[0] ?? null;
  };

  const leftTop = pickTopFragger(leftTeam.players);
  const rightTop = pickTopFragger(rightTeam.players);
  const emptyFragger: TopFraggerPlayerStats = {
    steamId64: '',
    name: '—',
    kills: 0,
    deaths: 0,
    adr: 0,
    hsPct: 0,
    multikillRounds: 0,
    openingKills: 0,
  };
  const topFraggersH2H: TopFraggersH2HModel = {
    hasData: Boolean(leftTop && rightTop && (leftTop.kills > 0 || rightTop.kills > 0)),
    left: leftTop ?? emptyFragger,
    right: rightTop ?? emptyFragger,
  };

  // 5. TEAM UTILS IMPACT
  const computeTeamUtils = (players: ReadonlyArray<NormalizedPlayer>) => {
    let utilDamage = 0;
    let enemiesFlashed = 0;
    let flashAssists = 0;
    let bestScore = -1;
    let leaderName = (players[0]?.alias || '—').toUpperCase();

    for (const p of players) {
      const acc = playerAccBySteam.get(p.steamId64);
      const pDmg = acc?.utilDamage ?? 0;
      const pFlashed = acc?.enemiesFlashed ?? 0;
      const pFlashAst = acc?.flashAssists ?? 0;
      utilDamage += pDmg;
      enemiesFlashed += pFlashed;
      flashAssists += pFlashAst;
      const impactScore = pDmg + pFlashed * 12 + pFlashAst * 25;
      if (impactScore > bestScore) {
        bestScore = impactScore;
        leaderName = (p.alias || acc?.alias || '—').toUpperCase();
      }
    }

    return { utilDamage, enemiesFlashed, flashAssists, leaderName };
  };

  const leftUtils = computeTeamUtils(leftTeam.players);
  const rightUtils = computeTeamUtils(rightTeam.players);
  const totalUtilActivity =
    leftUtils.utilDamage +
    rightUtils.utilDamage +
    leftUtils.enemiesFlashed +
    rightUtils.enemiesFlashed +
    leftUtils.flashAssists +
    rightUtils.flashAssists;

  const teamUtilsImpact: TeamUtilsImpactModel = {
    hasData: totalUtilActivity > 0,
    leftUtilDamage: leftUtils.utilDamage,
    rightUtilDamage: rightUtils.utilDamage,
    leftEnemiesFlashed: leftUtils.enemiesFlashed,
    rightEnemiesFlashed: rightUtils.enemiesFlashed,
    leftFlashAssists: leftUtils.flashAssists,
    rightFlashAssists: rightUtils.flashAssists,
    leftLeaderName: leftUtils.leaderName,
    rightLeaderName: rightUtils.leaderName,
  };

  return {
    openerEfficiency,
    economyTrend,
    multiClutch,
    topFraggersH2H,
    teamUtilsImpact,
  };
}
