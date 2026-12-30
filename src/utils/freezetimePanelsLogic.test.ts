import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFreezetimePanelsBundle,
  classifyTeamBuyTier,
  computeTeamCurrentEquipValue,
} from './freezetimePanelsLogic';
import { createInitialLiveTelemetry, DEFAULT_MATCH_CONFIG } from './defaultData';
import type {
  MapHistoryRecord,
  MatchHistoryDatabase,
  PlayerRoundTelemetryRecord,
  RoundTelemetryRecord,
} from '../types/stagex';
import type { NormalizedPlayer, NormalizedTeamView } from './gsiDataHandler';

function makePlayer(overrides: Partial<NormalizedPlayer>): NormalizedPlayer {
  return {
    steamId64: '76561198000000001',
    alias: 'DEMQQ',
    teamId: 'team-a',
    team: 'CT',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 4000,
    equipValue: 4500,
    kills: 0,
    assists: 0,
    deaths: 0,
    roundKills: 0,
    roundKillHs: 0,
    roundTotalDmg: 0,
    adr: 0,
    mvps: 0,
    score: 0,
    isAlive: true,
    isSpectated: false,
    flashed: 0,
    smoked: 0,
    burning: 0,
    hasDefuseKit: false,
    hasBomb: false,
    canonicalSlot: 1,
    hotkeyLabel: '1',
    roundDamageDealt: 0,
    roundSpent: 0,
    prevRoundDamage: 0,
    prevRoundKills: 0,
    weapons: [],
    grenades: [],
    ...overrides,
  } as NormalizedPlayer;
}

function makeRoundPlayer(overrides: Partial<PlayerRoundTelemetryRecord>): PlayerRoundTelemetryRecord {
  return {
    steamId64: '76561198000000001',
    alias: 'DEMQQ',
    teamId: 'team-a',
    side: 'CT',
    kills: 0,
    deaths: 0,
    assists: 0,
    headshots: 0,
    damage: 0,
    utilDamage: 0,
    survived: true,
    kast: true,
    tradeKills: 0,
    wasTraded: false,
    openingKill: false,
    openingDeath: false,
    clutchEntered1v1: false,
    clutchWon1v1: false,
    clutchWonAny: false,
    flashAssists: 0,
    enemiesFlashed: 0,
    blindKills: 0,
    awpKills: 0,
    rifleKills: 0,
    weaponKills: {},
    bombPlanted: false,
    bombDefused: false,
    mvps: 0,
    ...overrides,
  };
}

function makeRound(overrides: Partial<RoundTelemetryRecord>): RoundTelemetryRecord {
  return {
    roundNumber: 1,
    teamASide: 'CT',
    teamBSide: 'T',
    winnerSide: 'CT',
    winnerTeamId: 'team-a',
    loserTeamId: 'team-b',
    winReason: 'ELIMINATION',
    durationSec: 65,
    isPistol: false,
    isSecondRound: false,
    isOvertime: false,
    bombPlanted: false,
    bombPlantedBySteamId: null,
    bombDefusedBySteamId: null,
    openingKillSteamId: null,
    openingDeathSteamId: null,
    openingKillTeamId: null,
    openingDeathTeamId: null,
    ctEquipValue: 24000,
    tEquipValue: 23000,
    teamAEquipValue: 24000,
    teamBEquipValue: 23000,
    clutchAttemptTeamId: null,
    clutchAttemptSteamId: null,
    clutchAttemptOpponents: 0,
    clutchWon: false,
    teamASurvivors: 3,
    teamBSurvivors: 0,
    teamATradeKills: 0,
    teamADeaths: 2,
    teamBTradeKills: 0,
    teamBDeaths: 5,
    players: {},
    ...overrides,
  };
}

test('classifyTeamBuyTier and computeTeamCurrentEquipValue match CS2 broadcast economy bands', () => {
  assert.equal(classifyTeamBuyTier(4200), 'ECO');
  assert.equal(classifyTeamBuyTier(9999), 'ECO');
  assert.equal(classifyTeamBuyTier(10000), 'SEMI');
  assert.equal(classifyTeamBuyTier(20000), 'SEMI');
  assert.equal(classifyTeamBuyTier(20001), 'FULL');
  assert.equal(classifyTeamBuyTier(26500), 'FULL');

  const teamPlayers = [
    makePlayer({ steamId64: '1', equipValue: 4800 }),
    makePlayer({ steamId64: '2', equipValue: 5200 }),
    makePlayer({ steamId64: '3', equipValue: 4700 }),
    makePlayer({ steamId64: '4', equipValue: 4600 }),
    makePlayer({ steamId64: '5', equipValue: 5100 }),
  ];
  assert.equal(computeTeamCurrentEquipValue(teamPlayers), 24400);
});

test('buildFreezetimePanelsBundle computes Opener Efficiency, Economy Trend, Multi & Clutch, Top Fraggers H2H, and Team Utils Impact from live match history', () => {
  const leftP1 = makePlayer({
    steamId64: 'L1',
    alias: 'DEMQQ',
    teamId: 'team-a',
    kills: 14,
    deaths: 4,
    adr: 98,
    equipValue: 4800,
  });
  const leftP2 = makePlayer({
    steamId64: 'L2',
    alias: 'FURLAN',
    teamId: 'team-a',
    kills: 6,
    deaths: 5,
    adr: 64,
    equipValue: 4700,
  });
  const rightP1 = makePlayer({
    steamId64: 'R1',
    alias: 'NIKO',
    teamId: 'team-b',
    kills: 11,
    deaths: 6,
    adr: 89,
    equipValue: 2600,
  });
  const rightP2 = makePlayer({
    steamId64: 'R2',
    alias: 'M0NESY',
    teamId: 'team-b',
    kills: 8,
    deaths: 5,
    adr: 74,
    equipValue: 2500,
  });

  const leftTeam: NormalizedTeamView = {
    meta: { id: 'team-a', name: 'AGO', shortName: 'AGO', country: 'PL', logoUrl: '', primaryColor: '#0083F3' },
    side: 'CT',
    roundScore: 3,
    seriesScore: 1,
    players: [leftP1, leftP2],
  };
  const rightTeam: NormalizedTeamView = {
    meta: { id: 'team-b', name: 'FALCONS', shortName: 'FLC', country: 'SA', logoUrl: '', primaryColor: '#B97C08' },
    side: 'T',
    roundScore: 1,
    seriesScore: 0,
    players: [rightP1, rightP2],
  };

  const map1: MapHistoryRecord = {
    matchId: 'match-1',
    seriesId: 'series-1',
    mapName: 'de_mirage',
    halftimeFormat: 'CS2_MR12',
    teamAId: 'team-a',
    teamBId: 'team-b',
    teamAName: 'AGO',
    teamBName: 'FALCONS',
    initialTeamASide: 'CT',
    scoreA: 3,
    scoreB: 1,
    winnerTeamId: null,
    isOvertime: false,
    isCompleted: false,
    startedAtMs: 1000,
    updatedAtMs: 2000,
    rounds: {
      '1': makeRound({
        roundNumber: 1,
        winnerTeamId: 'team-a',
        openingKillTeamId: 'team-a',
        openingKillSteamId: 'L1',
        teamAEquipValue: 4000,
        teamBEquipValue: 4100,
        players: {
          L1: makeRoundPlayer({
            steamId64: 'L1',
            alias: 'DEMQQ',
            teamId: 'team-a',
            kills: 3,
            headshots: 2,
            damage: 250,
            openingKill: true,
            utilDamage: 45,
            enemiesFlashed: 2,
            flashAssists: 1,
          }),
          R1: makeRoundPlayer({
            steamId64: 'R1',
            alias: 'NIKO',
            teamId: 'team-b',
            kills: 2,
            headshots: 1,
            damage: 180,
            utilDamage: 30,
            enemiesFlashed: 1,
            flashAssists: 0,
          }),
        },
      }),
      '2': makeRound({
        roundNumber: 2,
        winnerTeamId: 'team-a',
        openingKillTeamId: 'team-a',
        openingKillSteamId: 'L1',
        teamAEquipValue: 18000,
        teamBEquipValue: 8500,
        clutchAttemptTeamId: 'team-a',
        clutchAttemptSteamId: 'L1',
        clutchAttemptOpponents: 2,
        clutchWon: true,
        players: {
          L1: makeRoundPlayer({
            steamId64: 'L1',
            alias: 'DEMQQ',
            teamId: 'team-a',
            kills: 2,
            headshots: 1,
            damage: 190,
            openingKill: true,
            utilDamage: 60,
            enemiesFlashed: 3,
            flashAssists: 2,
          }),
          R1: makeRoundPlayer({
            steamId64: 'R1',
            alias: 'NIKO',
            teamId: 'team-b',
            kills: 1,
            headshots: 1,
            damage: 90,
            utilDamage: 20,
            enemiesFlashed: 4,
            flashAssists: 1,
          }),
        },
      }),
      '3': makeRound({
        roundNumber: 3,
        winnerTeamId: 'team-b',
        openingKillTeamId: 'team-a',
        openingKillSteamId: 'L2',
        teamAEquipValue: 25000,
        teamBEquipValue: 23000,
        clutchAttemptTeamId: 'team-b',
        clutchAttemptSteamId: 'R1',
        clutchAttemptOpponents: 3,
        clutchWon: true,
        players: {
          L2: makeRoundPlayer({
            steamId64: 'L2',
            alias: 'FURLAN',
            teamId: 'team-a',
            kills: 1,
            headshots: 0,
            damage: 100,
            openingKill: true,
            utilDamage: 15,
          }),
          R1: makeRoundPlayer({
            steamId64: 'R1',
            alias: 'NIKO',
            teamId: 'team-b',
            kills: 4,
            headshots: 2,
            damage: 340,
            utilDamage: 50,
            enemiesFlashed: 2,
            flashAssists: 2,
          }),
        },
      }),
      '4': makeRound({
        roundNumber: 4,
        winnerTeamId: 'team-a',
        openingKillTeamId: 'team-b',
        openingKillSteamId: 'R1',
        teamAEquipValue: 24500,
        teamBEquipValue: 24000,
        players: {
          L1: makeRoundPlayer({
            steamId64: 'L1',
            alias: 'DEMQQ',
            teamId: 'team-a',
            kills: 2,
            headshots: 1,
            damage: 170,
          }),
          R1: makeRoundPlayer({
            steamId64: 'R1',
            alias: 'NIKO',
            teamId: 'team-b',
            kills: 1,
            headshots: 1,
            damage: 110,
            openingKill: true,
          }),
        },
      }),
    },
  };

  const matchHistory: MatchHistoryDatabase = {
    version: 1,
    updatedAtMs: 2000,
    activeMatchId: 'match-1',
    activeSeriesId: 'series-1',
    series: {},
    maps: { 'match-1': map1 },
  };

  const bundle = buildFreezetimePanelsBundle({
    matchHistory,
    matchConfig: { ...DEFAULT_MATCH_CONFIG, teamAId: 'team-a', teamBId: 'team-b' },
    live: createInitialLiveTelemetry('de_mirage'),
    leftTeam,
    rightTeam,
    displayRound: 5,
    isDemoMode: false,
  });

  // 1. Opener Efficiency: Left got 3/4 OpKs and converted 2/3 (67%), Right got 1/4 OpK and converted 0/1 (0%)
  assert.equal(bundle.openerEfficiency.hasData, true);
  assert.equal(bundle.openerEfficiency.leftOpkLabel, '3/4');
  assert.equal(bundle.openerEfficiency.rightOpkLabel, '1/4');
  assert.equal(bundle.openerEfficiency.left5v4ConvPct, 67);
  assert.equal(bundle.openerEfficiency.right5v4ConvPct, 0);

  // 2. Economy Trend: last 5 rounds including current Round 5 (bold)
  assert.equal(bundle.economyTrend.hasData, true);
  assert.equal(bundle.economyTrend.rows.length, 5);
  assert.deepEqual(
    bundle.economyTrend.rows.map((r) => [r.roundNumber, r.leftBuy, r.rightBuy, r.isCurrentRound]),
    [
      [1, 'ECO', 'ECO', false],
      [2, 'SEMI', 'ECO', false],
      [3, 'FULL', 'FULL', false],
      [4, 'FULL', 'FULL', false],
      [5, 'ECO', 'ECO', true], // 2 players sum to 9500 / 5100 -> ECO
    ],
  );

  // 3. Multi & Clutch (single map -> THIS MAP)
  assert.equal(bundle.multiClutch.subtitle, 'THIS MAP');
  assert.equal(bundle.multiClutch.k2Left, 2);
  assert.equal(bundle.multiClutch.k2Right, 1);
  assert.equal(bundle.multiClutch.k3Left, 1);
  assert.equal(bundle.multiClutch.k4Right, 1);
  assert.equal(bundle.multiClutch.clutch1v2Left, 1);
  assert.equal(bundle.multiClutch.clutch1v3PlusRight, 1);

  // 4. Top Fraggers H2H
  assert.equal(bundle.topFraggersH2H.hasData, true);
  assert.equal(bundle.topFraggersH2H.left.name, 'DEMQQ');
  assert.equal(bundle.topFraggersH2H.left.kills, 14);
  assert.equal(bundle.topFraggersH2H.left.multikillRounds, 3);
  assert.equal(bundle.topFraggersH2H.left.openingKills, 2);
  assert.equal(bundle.topFraggersH2H.right.name, 'NIKO');
  assert.equal(bundle.topFraggersH2H.right.multikillRounds, 2);
  assert.equal(bundle.topFraggersH2H.right.openingKills, 1);

  // 5. Team Utils Impact
  assert.equal(bundle.teamUtilsImpact.hasData, true);
  assert.equal(bundle.teamUtilsImpact.leftUtilDamage, 120);
  assert.equal(bundle.teamUtilsImpact.rightUtilDamage, 100);
  assert.equal(bundle.teamUtilsImpact.leftEnemiesFlashed, 5);
  assert.equal(bundle.teamUtilsImpact.rightEnemiesFlashed, 7);
  assert.equal(bundle.teamUtilsImpact.leftFlashAssists, 3);
  assert.equal(bundle.teamUtilsImpact.rightFlashAssists, 3);
  assert.equal(bundle.teamUtilsImpact.leftLeaderName, 'DEMQQ');
  assert.equal(bundle.teamUtilsImpact.rightLeaderName, 'NIKO');
});
