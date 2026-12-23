import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  HydratedTeamView,
  LiveGsiTelemetry,
  LiveMatchPlayerLedger,
  MapHistoryRecord,
  MatchConfig,
  MatchHistoryDatabase,
  PlayerMetadata,
  RoundTelemetryRecord,
  TeamMetadata,
} from '../types/stagex';
import { resolvePostMapViewModel } from './postMapLogic';
import { resolveSceneMusicCategory } from './phaseAudioAutomation';
import { isTwoZoneEslScene, sanitizeBroadcastScene } from './stagexLogic';

function makeTeam(id: string, name: string, shortName: string, primaryColor: string): TeamMetadata {
  return {
    id,
    name,
    shortName,
    logoUrl: `/uploads/${id}.png`,
    primaryColor,
    country: 'EU',
  };
}

function makePlayers(teamId: string, prefix: string): PlayerMetadata[] {
  return Array.from({ length: 5 }, (_, idx) => ({
    steamId64: `${teamId}-${idx + 1}`,
    alias: `${prefix}${idx + 1}`,
    realName: `${prefix} Real ${idx + 1}`,
    teamId,
    country: 'EU',
    role: 'Entry Fragger',
  }));
}

function makeRound(params: {
  roundNumber: number;
  teamASide: 'CT' | 'T';
  winnerTeamId: string;
  loserTeamId: string;
  openingKillTeamId: string;
  openingKillSteamId: string;
  teamAStats: Array<{ steamId64: string; alias: string; kills: number; deaths: number; damage: number; openingKill?: boolean }>;
  teamBStats: Array<{ steamId64: string; alias: string; kills: number; deaths: number; damage: number; openingKill?: boolean }>;
  teamAId: string;
  teamBId: string;
}): RoundTelemetryRecord {
  const teamBSide = params.teamASide === 'CT' ? 'T' : 'CT';
  const players: RoundTelemetryRecord['players'] = {};

  for (const p of params.teamAStats) {
    players[p.steamId64] = {
      steamId64: p.steamId64,
      alias: p.alias,
      teamId: params.teamAId,
      side: params.teamASide,
      kills: p.kills,
      deaths: p.deaths,
      assists: 0,
      headshots: 0,
      damage: p.damage,
      utilDamage: 0,
      survived: p.deaths === 0,
      kast: p.kills > 0 || p.deaths === 0,
      tradeKills: 0,
      wasTraded: false,
      openingKill: Boolean(p.openingKill),
      openingDeath: false,
      clutchEntered1v1: false,
      clutchWon1v1: false,
      clutchWonAny: false,
      flashAssists: 0,
      enemiesFlashed: 0,
      blindKills: 0,
      awpKills: 0,
      rifleKills: p.kills,
      weaponKills: {},
      bombPlanted: false,
      bombDefused: false,
      mvps: 0,
    };
  }
  for (const p of params.teamBStats) {
    players[p.steamId64] = {
      steamId64: p.steamId64,
      alias: p.alias,
      teamId: params.teamBId,
      side: teamBSide,
      kills: p.kills,
      deaths: p.deaths,
      assists: 0,
      headshots: 0,
      damage: p.damage,
      utilDamage: 0,
      survived: p.deaths === 0,
      kast: p.kills > 0 || p.deaths === 0,
      tradeKills: 0,
      wasTraded: false,
      openingKill: Boolean(p.openingKill),
      openingDeath: false,
      clutchEntered1v1: false,
      clutchWon1v1: false,
      clutchWonAny: false,
      flashAssists: 0,
      enemiesFlashed: 0,
      blindKills: 0,
      awpKills: 0,
      rifleKills: p.kills,
      weaponKills: {},
      bombPlanted: false,
      bombDefused: false,
      mvps: 0,
    };
  }

  return {
    roundNumber: params.roundNumber,
    teamASide: params.teamASide,
    teamBSide,
    winnerSide: params.winnerTeamId === params.teamAId ? params.teamASide : teamBSide,
    winnerTeamId: params.winnerTeamId,
    loserTeamId: params.loserTeamId,
    winReason: 'ELIMINATION',
    durationSec: 42,
    isPistol: params.roundNumber === 1 || params.roundNumber === 13,
    isSecondRound: false,
    isOvertime: false,
    bombPlanted: false,
    bombPlantedBySteamId: null,
    bombDefusedBySteamId: null,
    openingKillSteamId: params.openingKillSteamId,
    openingDeathSteamId: null,
    openingKillTeamId: params.openingKillTeamId,
    openingDeathTeamId: null,
    ctEquipValue: 20000,
    tEquipValue: 20000,
    teamAEquipValue: 20000,
    teamBEquipValue: 20000,
    clutchAttemptTeamId: null,
    clutchAttemptSteamId: null,
    clutchAttemptOpponents: 0,
    clutchWon: false,
    teamASurvivors: 2,
    teamBSurvivors: 0,
    teamATradeKills: 0,
    teamADeaths: 3,
    teamBTradeKills: 0,
    teamBDeaths: 5,
    players,
  };
}

function makeEmptyLive(
  mapName: string,
  phase: 'warmup' | 'live' | 'intermission' | 'gameover' = 'gameover',
  ctScore = 13,
  tScore = 7,
): LiveGsiTelemetry {
  return {
    gameSource: 'CS2',
    map: {
      name: mapName,
      phase,
      round: ctScore + tScore,
      ctScore,
      tScore,
    },
    round: {
      phase: phase === 'warmup' ? 'freezetime' : 'over',
      bombPlantedAtMs: null,
      phaseEndsInSec: 0,
    },
    players: [],
    focusedSteamId64: null,
  };
}

test('POST_MAP scene is registered across sanitizer, two-zone layout, and audio categories', () => {
  assert.equal(sanitizeBroadcastScene('POST_MAP'), 'POST_MAP');
  assert.equal(sanitizeBroadcastScene('post_map_score'), 'POST_MAP');
  assert.equal(isTwoZoneEslScene('POST_MAP'), true);
  assert.equal(resolveSceneMusicCategory('POST_MAP'), 'POST_MATCH_RECAP');
});

test('resolvePostMapViewModel highlights the just-played map and computes per-map Kills, ADR, SX Rating, and Opening Duels strictly from that map', () => {
  const teamA = makeTeam('vit', 'TEAM VITALITY', 'VIT', '#FACC15');
  const teamB = makeTeam('one', 'THE ONE', 'ONE', '#EF4444');
  const playersA = makePlayers('vit', 'vitP');
  const playersB = makePlayers('one', 'oneP');
  const allPlayers = [...playersA, ...playersB];

  // Map 1 (de_cache) finished earlier with huge cumulative kills so we verify it is NOT summed into Map 2
  const map1Record: MapHistoryRecord = {
    matchId: 'map-series-vit-vs-one-de_cache',
    seriesId: 'series-vit-vs-one',
    mapName: 'de_cache',
    halftimeFormat: 'CS2_MR12',
    teamAId: 'vit',
    teamBId: 'one',
    teamAName: teamA.name,
    teamBName: teamB.name,
    initialTeamASide: 'CT',
    scoreA: 11,
    scoreB: 13,
    winnerTeamId: 'one',
    isOvertime: false,
    isCompleted: true,
    startedAtMs: 1000,
    updatedAtMs: 2000,
    rounds: {
      '1': makeRound({
        roundNumber: 1,
        teamASide: 'CT',
        winnerTeamId: 'one',
        loserTeamId: 'vit',
        openingKillTeamId: 'vit',
        openingKillSteamId: 'vit-5',
        teamAId: 'vit',
        teamBId: 'one',
        teamAStats: [
          { steamId64: 'vit-1', alias: 'vitP1', kills: 1, deaths: 1, damage: 90 },
          { steamId64: 'vit-2', alias: 'vitP2', kills: 0, deaths: 1, damage: 40 },
          { steamId64: 'vit-3', alias: 'vitP3', kills: 0, deaths: 1, damage: 20 },
          { steamId64: 'vit-4', alias: 'vitP4', kills: 0, deaths: 1, damage: 10 },
          { steamId64: 'vit-5', alias: 'vitP5', kills: 4, deaths: 1, damage: 400, openingKill: true },
        ],
        teamBStats: [
          { steamId64: 'one-1', alias: 'oneP1', kills: 2, deaths: 1, damage: 150 },
          { steamId64: 'one-2', alias: 'oneP2', kills: 1, deaths: 1, damage: 100 },
          { steamId64: 'one-3', alias: 'oneP3', kills: 1, deaths: 1, damage: 80 },
          { steamId64: 'one-4', alias: 'oneP4', kills: 1, deaths: 1, damage: 70 },
          { steamId64: 'one-5', alias: 'oneP5', kills: 0, deaths: 1, damage: 25 },
        ],
      }),
    },
  };

  // Map 2 (de_inferno) just played (newer updatedAtMs) with 3 rounds recorded
  const map2Record: MapHistoryRecord = {
    matchId: 'map-series-vit-vs-one-de_inferno',
    seriesId: 'series-vit-vs-one',
    mapName: 'de_inferno',
    halftimeFormat: 'CS2_MR12',
    teamAId: 'vit',
    teamBId: 'one',
    teamAName: teamA.name,
    teamBName: teamB.name,
    initialTeamASide: 'T',
    scoreA: 7,
    scoreB: 13,
    winnerTeamId: 'one',
    isOvertime: false,
    isCompleted: true,
    startedAtMs: 3000,
    updatedAtMs: 5000,
    rounds: {
      '1': makeRound({
        roundNumber: 1,
        teamASide: 'T',
        winnerTeamId: 'vit',
        loserTeamId: 'one',
        openingKillTeamId: 'vit',
        openingKillSteamId: 'vit-1',
        teamAId: 'vit',
        teamBId: 'one',
        teamAStats: [
          { steamId64: 'vit-1', alias: 'vitP1', kills: 3, deaths: 0, damage: 250, openingKill: true },
          { steamId64: 'vit-2', alias: 'vitP2', kills: 1, deaths: 1, damage: 90 },
          { steamId64: 'vit-3', alias: 'vitP3', kills: 1, deaths: 1, damage: 70 },
          { steamId64: 'vit-4', alias: 'vitP4', kills: 0, deaths: 1, damage: 40 },
          { steamId64: 'vit-5', alias: 'vitP5', kills: 0, deaths: 1, damage: 20 },
        ],
        teamBStats: [
          { steamId64: 'one-1', alias: 'oneP1', kills: 2, deaths: 1, damage: 170 },
          { steamId64: 'one-2', alias: 'oneP2', kills: 1, deaths: 1, damage: 80 },
          { steamId64: 'one-3', alias: 'oneP3', kills: 0, deaths: 1, damage: 45 },
          { steamId64: 'one-4', alias: 'oneP4', kills: 0, deaths: 1, damage: 30 },
          { steamId64: 'one-5', alias: 'oneP5', kills: 0, deaths: 1, damage: 10 },
        ],
      }),
      '2': makeRound({
        roundNumber: 2,
        teamASide: 'T',
        winnerTeamId: 'vit',
        loserTeamId: 'one',
        openingKillTeamId: 'vit',
        openingKillSteamId: 'vit-1',
        teamAId: 'vit',
        teamBId: 'one',
        teamAStats: [
          { steamId64: 'vit-1', alias: 'vitP1', kills: 2, deaths: 0, damage: 180, openingKill: true },
          { steamId64: 'vit-2', alias: 'vitP2', kills: 1, deaths: 0, damage: 110 },
          { steamId64: 'vit-3', alias: 'vitP3', kills: 1, deaths: 1, damage: 80 },
          { steamId64: 'vit-4', alias: 'vitP4', kills: 1, deaths: 1, damage: 65 },
          { steamId64: 'vit-5', alias: 'vitP5', kills: 0, deaths: 1, damage: 35 },
        ],
        teamBStats: [
          { steamId64: 'one-1', alias: 'oneP1', kills: 2, deaths: 1, damage: 160 },
          { steamId64: 'one-2', alias: 'oneP2', kills: 1, deaths: 1, damage: 75 },
          { steamId64: 'one-3', alias: 'oneP3', kills: 0, deaths: 1, damage: 30 },
          { steamId64: 'one-4', alias: 'oneP4', kills: 0, deaths: 1, damage: 25 },
          { steamId64: 'one-5', alias: 'oneP5', kills: 0, deaths: 1, damage: 20 },
        ],
      }),
      '3': makeRound({
        roundNumber: 3,
        teamASide: 'T',
        winnerTeamId: 'one',
        loserTeamId: 'vit',
        openingKillTeamId: 'one',
        openingKillSteamId: 'one-1',
        teamAId: 'vit',
        teamBId: 'one',
        teamAStats: [
          { steamId64: 'vit-1', alias: 'vitP1', kills: 1, deaths: 1, damage: 110 },
          { steamId64: 'vit-2', alias: 'vitP2', kills: 1, deaths: 1, damage: 100 },
          { steamId64: 'vit-3', alias: 'vitP3', kills: 0, deaths: 1, damage: 45 },
          { steamId64: 'vit-4', alias: 'vitP4', kills: 0, deaths: 1, damage: 20 },
          { steamId64: 'vit-5', alias: 'vitP5', kills: 0, deaths: 1, damage: 15 },
        ],
        teamBStats: [
          { steamId64: 'one-1', alias: 'oneP1', kills: 3, deaths: 0, damage: 270, openingKill: true },
          { steamId64: 'one-2', alias: 'oneP2', kills: 1, deaths: 1, damage: 95 },
          { steamId64: 'one-3', alias: 'oneP3', kills: 1, deaths: 0, damage: 85 },
          { steamId64: 'one-4', alias: 'oneP4', kills: 0, deaths: 1, damage: 40 },
          { steamId64: 'one-5', alias: 'oneP5', kills: 0, deaths: 0, damage: 10 },
        ],
      }),
    },
  };

  // Even if server already transitioned into empty Map 3 warmup (0 rounds, 0-0), Map 2 must remain the just-played map!
  const map3WarmupRecord: MapHistoryRecord = {
    matchId: 'map-series-vit-vs-one-de_mirage',
    seriesId: 'series-vit-vs-one',
    mapName: 'de_mirage',
    halftimeFormat: 'CS2_MR12',
    teamAId: 'vit',
    teamBId: 'one',
    teamAName: teamA.name,
    teamBName: teamB.name,
    initialTeamASide: 'CT',
    scoreA: 0,
    scoreB: 0,
    winnerTeamId: null,
    isOvertime: false,
    isCompleted: false,
    startedAtMs: 6000,
    updatedAtMs: 7000,
    rounds: {},
  };

  const matchConfig: MatchConfig = {
    teamAId: 'vit',
    teamBId: 'one',
    teamASide: 'T',
    seriesFormat: 'BO3',
    teamASeriesScore: 0,
    teamBSeriesScore: 2,
    currentMapName: 'de_inferno',
    vetoSteps: [
      { id: 'v1', mapName: 'de_cache', action: 'PICK', teamId: 'one', teamSlot: 'teamB', status: 'COMPLETED', scoreA: 11, scoreB: 13, sidePick: 'CT', sidePickSlot: 'teamA' },
      { id: 'v2', mapName: 'de_inferno', action: 'PICK', teamId: 'vit', teamSlot: 'teamA', status: 'COMPLETED', scoreA: 7, scoreB: 13, sidePick: 'CT', sidePickSlot: 'teamB' },
      { id: 'v3', mapName: 'de_mirage', action: 'DECIDER', teamId: null, status: 'UPCOMING', sidePick: 'CT', sidePickSlot: 'teamA' },
    ],
  };

  const matchHistory: MatchHistoryDatabase = {
    version: 1,
    updatedAtMs: 7000,
    activeMatchId: map3WarmupRecord.matchId,
    activeSeriesId: 'series-vit-vs-one',
    series: {},
    maps: {
      [map1Record.matchId]: map1Record,
      [map2Record.matchId]: map2Record,
      [map3WarmupRecord.matchId]: map3WarmupRecord,
    },
  };

  const hydratedTeamA: HydratedTeamView = {
    meta: teamA,
    side: 'T',
    roundScore: 7,
    seriesScore: 0,
    players: [],
  };
  const hydratedTeamB: HydratedTeamView = {
    meta: teamB,
    side: 'CT',
    roundScore: 13,
    seriesScore: 2,
    players: [],
  };

  const vm = resolvePostMapViewModel({
    matchConfig,
    matchHistory,
    hydratedTeamA,
    hydratedTeamB,
    live: makeEmptyLive('de_mirage', 'warmup', 0, 0),
    liveLedger: {},
    players: allPlayers,
  });

  // Just played map is Map 2 (de_inferno), NOT Map 1 or empty Map 3
  assert.equal(vm.justPlayedMapKey, 'de_inferno');
  assert.equal(vm.justPlayedMapIndex, 1);
  assert.equal(vm.seriesScoreA, 0);
  assert.equal(vm.seriesScoreB, 2);

  // Series strip state
  assert.equal(vm.seriesMaps.length, 3);
  assert.equal(vm.seriesMaps[0].isJustPlayed, false);
  assert.equal(vm.seriesMaps[0].isPlayed, true);
  assert.equal(vm.seriesMaps[0].scoreA, 11);
  assert.equal(vm.seriesMaps[0].scoreB, 13);

  assert.equal(vm.seriesMaps[1].isJustPlayed, true);
  assert.equal(vm.seriesMaps[1].isPlayed, true);
  assert.equal(vm.seriesMaps[1].scoreA, 7);
  assert.equal(vm.seriesMaps[1].scoreB, 13);

  assert.equal(vm.seriesMaps[2].isJustPlayed, false);
  assert.equal(vm.seriesMaps[2].isUpcoming, true);
  assert.equal(vm.seriesMaps[2].scoreA, null);
  assert.equal(vm.seriesMaps[2].scoreB, null);

  // Opening Duels Won strictly from Map 2 (2/3 for Vitality, 1/3 for The One)
  assert.equal(vm.teamAOpeningWon, 2);
  assert.equal(vm.teamBOpeningWon, 1);
  assert.equal(vm.totalOpeningDuels, 3);

  // Team A top-rated player is vitP1 (6 kills across Map 2's 3 rounds, ADR = (250+180+110)/3 = 180.0)
  // Crucially, vitP5's 4 kills in Map 1 are NOT mixed in!
  assert.equal(vm.teamAPlayers[0].alias, 'vitP1');
  assert.equal(vm.teamAPlayers[0].kills, 6);
  assert.equal(vm.teamAPlayers[0].adr, 180.0);
  assert.equal(vm.teamAPlayers[0].isTopRated, true);

  const vitP5 = vm.teamAPlayers.find((p) => p.alias === 'vitP5');
  assert.ok(vitP5);
  assert.equal(vitP5.kills, 0);

  // Team B top-rated player is oneP1 (7 kills across 3 rounds, ADR = (170+160+270)/3 = 200.0)
  assert.equal(vm.teamBPlayers[0].alias, 'oneP1');
  assert.equal(vm.teamBPlayers[0].kills, 7);
  assert.equal(vm.teamBPlayers[0].adr, 200.0);
  assert.equal(vm.teamBPlayers[0].isTopRated, true);
});

test('resolvePostMapViewModel falls back cleanly to liveLedger when no per-map history rounds exist yet', () => {
  const teamA = makeTeam('a', 'TEAM ALPHA', 'ALP', '#0086F8');
  const teamB = makeTeam('b', 'TEAM BRAVO', 'BRV', '#BF8008');
  const playersA = makePlayers('a', 'alpha');
  const playersB = makePlayers('b', 'bravo');

  const liveLedger: Record<string, LiveMatchPlayerLedger> = {
    'a-1': {
      steamId64: 'a-1',
      name: 'alpha1',
      teamSide: 'CT',
      kills: 21,
      deaths: 12,
      assists: 4,
      mvps: 3,
      damage: 2100,
      hsKills: 10,
      ecoKills: 1,
      roundsPlayed: 20,
      kastRounds: 16,
      k2: 4,
      k3: 1,
      k4: 0,
      k5: 0,
      openingKills: 5,
      openingDeaths: 1,
      clutchesWon: 1,
      clutchAttempts: 1,
    },
    'b-1': {
      steamId64: 'b-1',
      name: 'bravo1',
      teamSide: 'T',
      kills: 19,
      deaths: 14,
      assists: 2,
      mvps: 2,
      damage: 1850,
      hsKills: 9,
      ecoKills: 0,
      roundsPlayed: 20,
      kastRounds: 14,
      k2: 3,
      k3: 0,
      k4: 0,
      k5: 0,
      openingKills: 3,
      openingDeaths: 2,
      clutchesWon: 0,
      clutchAttempts: 1,
    },
  };

  const hydratedTeamA: HydratedTeamView = {
    meta: teamA,
    side: 'CT',
    roundScore: 13,
    seriesScore: 1,
    players: playersA.map((pm, idx) => ({
      steamId64: pm.steamId64,
      name: pm.alias,
      alias: pm.alias,
      realName: pm.realName,
      country: pm.country,
      teamId: pm.teamId,
      role: pm.role,
      teamSide: 'CT',
      hp: 100,
      armor: 100,
      helmet: true,
      money: 800,
      kills: idx === 0 ? 21 : 10 - idx,
      deaths: 12,
      assists: 3,
      adr: idx === 0 ? 105 : 65,
      hsPercent: 45,
      activeWeapon: 'weapon_m4a1',
      weapons: [],
      utility: [],
      hasDefuseKit: true,
      hasBomb: false,
      ammoClip: 30,
      ammoReserve: 90,
      isAlive: true,
      observerSlot: idx + 1,
    })),
  };

  const hydratedTeamB: HydratedTeamView = {
    meta: teamB,
    side: 'T',
    roundScore: 7,
    seriesScore: 0,
    players: playersB.map((pm, idx) => ({
      steamId64: pm.steamId64,
      name: pm.alias,
      alias: pm.alias,
      realName: pm.realName,
      country: pm.country,
      teamId: pm.teamId,
      role: pm.role,
      teamSide: 'T',
      hp: 100,
      armor: 100,
      helmet: true,
      money: 800,
      kills: idx === 0 ? 19 : 8 - idx,
      deaths: 14,
      assists: 2,
      adr: idx === 0 ? 92.5 : 58,
      hsPercent: 40,
      activeWeapon: 'weapon_ak47',
      weapons: [],
      utility: [],
      hasDefuseKit: false,
      hasBomb: false,
      ammoClip: 30,
      ammoReserve: 90,
      isAlive: true,
      observerSlot: idx + 6,
    })),
  };

  const vm = resolvePostMapViewModel({
    matchConfig: {
      teamAId: 'a',
      teamBId: 'b',
      teamASide: 'CT',
      seriesFormat: 'BO1',
      teamASeriesScore: 1,
      teamBSeriesScore: 0,
      currentMapName: 'de_nuke',
      vetoSteps: [],
    },
    matchHistory: {
      version: 1,
      updatedAtMs: 0,
      activeMatchId: null,
      activeSeriesId: null,
      series: {},
      maps: {},
    },
    hydratedTeamA,
    hydratedTeamB,
    live: makeEmptyLive('de_nuke'),
    liveLedger,
    players: [...playersA, ...playersB],
  });

  assert.equal(vm.justPlayedMapKey, 'de_nuke');
  assert.equal(vm.seriesMaps.length, 1);
  assert.equal(vm.seriesMaps[0].isJustPlayed, true);
  assert.equal(vm.teamAOpeningWon, 5);
  assert.equal(vm.teamBOpeningWon, 3);
  assert.equal(vm.totalOpeningDuels, 8);
  assert.equal(vm.teamAPlayers[0].alias, 'alpha1');
  assert.equal(vm.teamAPlayers[0].kills, 21);
  assert.equal(vm.teamAPlayers[0].adr, 105);
  assert.ok(vm.teamAPlayers[0].sxRating > 1.2);
});

test('resolvePostMapViewModel uses CS:GO vs CS2 map screenshots based on game version', () => {
  const teamA = makeTeam('a', 'Alpha', 'ALP', '#0086F8');
  const teamB = makeTeam('b', 'Bravo', 'BRV', '#BF8008');
  const playersA = makePlayers('a', 'alpha');
  const playersB = makePlayers('b', 'bravo');
  const hydratedTeamA: HydratedTeamView = {
    meta: teamA,
    side: 'CT',
    roundScore: 16,
    seriesScore: 1,
    players: [],
  };
  const hydratedTeamB: HydratedTeamView = {
    meta: teamB,
    side: 'T',
    roundScore: 12,
    seriesScore: 0,
    players: [],
  };
  const baseParams = {
    matchConfig: {
      teamAId: 'a',
      teamBId: 'b',
      teamASide: 'CT' as const,
      seriesFormat: 'BO3' as const,
      teamASeriesScore: 1,
      teamBSeriesScore: 0,
      currentMapName: 'de_train',
      vetoSteps: [
        { id: 'v1', mapName: 'de_train', action: 'PICK' as const, teamId: 'a', status: 'COMPLETED' as const, scoreA: 16, scoreB: 12 },
        { id: 'v2', mapName: 'de_cache', action: 'DECIDER' as const, teamId: null, status: 'UPCOMING' as const },
      ],
    },
    matchHistory: {
      version: 1,
      updatedAtMs: 0,
      activeMatchId: null,
      activeSeriesId: null,
      series: {},
      maps: {},
    },
    hydratedTeamA,
    hydratedTeamB,
    live: {
      ...makeEmptyLive('de_train'),
      gameSource: 'UNKNOWN' as const,
    },
    liveLedger: {},
    players: [...playersA, ...playersB],
  };

  const vmCsgo = resolvePostMapViewModel({
    ...baseParams,
    halftimeFormat: 'CSGO_MR15',
  });
  assert.equal(vmCsgo.seriesMaps[0].screenshotUrl, '/csgomapscreenshots/de_train.webp');
  assert.equal(vmCsgo.seriesMaps[1].screenshotUrl, '/csgomapscreenshots/de_cache.webp');

  const vmCs2Override = resolvePostMapViewModel({
    ...baseParams,
    halftimeFormat: 'CSGO_MR15',
    screenshotGameVersion: 'CS2',
  });
  assert.equal(vmCs2Override.seriesMaps[0].screenshotUrl, '/mapscreenshot/de_train.png');
  assert.equal(vmCs2Override.seriesMaps[1].screenshotUrl, '/mapscreenshot/de_cache.png');
});

