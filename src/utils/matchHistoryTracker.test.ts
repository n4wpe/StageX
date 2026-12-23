import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MATCH_CONFIG,
  createInitialLiveTelemetry,
  sanitizeSceneSettings,
} from './defaultData';
import {
  PLAYER_STAT_METRIC_OPTIONS,
  TEAM_STAT_METRIC_OPTIONS,
  advanceMatchHistoryFromGsi,
  computePlayerMetrics,
  computePreferredSideFromVeto,
  computeTeamMapOverviewSummary,
  computeTeamMetrics,
  createEmptyMatchHistoryDatabase,
  createInitialActiveRoundTracker,
  sanitizeMatchHistoryDatabase,
  syncSeriesAndVetoToMatchHistory,
} from './matchHistoryTracker';
import type {
  MatchConfig,
  PlayerMetadata,
  RawCs2GsiPayload,
  TeamMetadata,
} from '../types/stagex';

const TEAMS: TeamMetadata[] = [
  {
    id: 'team-alpha',
    name: 'Alpha Five',
    shortName: 'ALP',
    logoUrl: '',
    primaryColor: '#0086F8',
    country: 'SE',
  },
  {
    id: 'team-beta',
    name: 'Beta Squadron',
    shortName: 'BET',
    logoUrl: '',
    primaryColor: '#BF8008',
    country: 'BR',
  },
];

const PLAYERS: PlayerMetadata[] = [
  { steamId64: '76561198000000001', alias: 'Alpha1', realName: 'A1', teamId: 'team-alpha', country: 'se', role: 'AWPer', signatureWeapon: 'awp' },
  { steamId64: '76561198000000002', alias: 'Alpha2', realName: 'A2', teamId: 'team-alpha', role: 'Entry', country: 'se', signatureWeapon: 'ak47' },
  { steamId64: '76561198000000011', alias: 'Beta1', realName: 'B1', teamId: 'team-beta', country: 'br', role: 'Rifler', signatureWeapon: 'm4a1_silencer' },
  { steamId64: '76561198000000012', alias: 'Beta2', realName: 'B2', teamId: 'team-beta', country: 'br', role: 'IGL', signatureWeapon: 'ak47' },
];

const MATCH_CONFIG: MatchConfig = {
  ...DEFAULT_MATCH_CONFIG,
  teamAId: 'team-alpha',
  teamBId: 'team-beta',
  teamASide: 'CT',
  seriesFormat: 'BO3',
  teamASeriesScore: 1,
  teamBSeriesScore: 0,
  currentMapName: 'de_mirage',
  vetoSteps: [
    { id: 'v1', mapName: 'de_nuke', action: 'BAN', teamId: 'team-alpha', status: 'COMPLETED' },
    { id: 'v2', mapName: 'de_ancient', action: 'BAN', teamId: 'team-beta', status: 'COMPLETED' },
    { id: 'v3', mapName: 'de_mirage', action: 'PICK', teamId: 'team-alpha', status: 'LIVE' },
  ],
};

test('metric registries cover exactly 28 team metrics and 25 player metrics', () => {
  assert.equal(TEAM_STAT_METRIC_OPTIONS.length, 28);
  assert.equal(PLAYER_STAT_METRIC_OPTIONS.length, 25);
});

test('sanitizeSceneSettings preserves valid selectors and enforces 6-slot metric presets', () => {
  const sanitized = sanitizeSceneSettings({
    statsScope: 'CURRENT_MATCH',
    playerStatsMetrics: ['ADR', 'INVALID_KEY' as unknown as 'ADR'],
    teamStatsMetrics: ['PISTOL_WIN_PCT'],
  });
  assert.equal(sanitized.statsScope, 'CURRENT_MATCH');
  assert.equal(sanitized.playerStatsMetrics.length, 6);
  assert.equal(sanitized.playerStatsMetrics[0], 'ADR');
  assert.equal(sanitized.playerStatsMetrics[1], 'KD'); // padded from defaults
  assert.equal(sanitized.teamStatsMetrics.length, 6);
  assert.equal(sanitized.teamStatsMetrics[0], 'PISTOL_WIN_PCT');
  assert.equal(sanitized.teamStatsMetrics[1], 'SERIES_WL');
});

test('advanceMatchHistoryFromGsi tracks full round telemetry, trade kills, blind/AWP kills, and backward-seek idempotency', () => {
  let db = createEmptyMatchHistoryDatabase();
  let tracker = createInitialActiveRoundTracker();

  const ctx = {
    teams: TEAMS,
    players: PLAYERS,
    matchConfig: MATCH_CONFIG,
    activeFixtureId: 'fix-1',
    fixtures: [],
    halftimeFormat: 'CS2_MR12' as const,
  };

  // Round 1 freezetime (equip values & spawn positions sampled)
  const pktFreeze: RawCs2GsiPayload = {
    map: { name: 'de_mirage', phase: 'live', round: 0, team_ct: { score: 0 }, team_t: { score: 0 } },
    round: { phase: 'freezetime' },
    allplayers: {
      '76561198000000001': { team: 'CT', position: '-1800, -1500, -160', state: { health: 100, equip_value: 900, round_totaldmg: 0, round_killhs: 0 }, match_stats: { kills: 0, deaths: 0, assists: 0, mvps: 0 } },
      '76561198000000002': { team: 'CT', position: '-1750, -1450, -160', state: { health: 100, equip_value: 800, round_totaldmg: 0, round_killhs: 0 }, match_stats: { kills: 0, deaths: 0, assists: 0, mvps: 0 } },
      '76561198000000011': { team: 'T', position: '1050, -50, -160', state: { health: 100, equip_value: 850, round_totaldmg: 0, round_killhs: 0 }, match_stats: { kills: 0, deaths: 0, assists: 0, mvps: 0 } },
      '76561198000000012': { team: 'T', position: '1100, -100, -160', state: { health: 100, equip_value: 850, round_totaldmg: 0, round_killhs: 0 }, match_stats: { kills: 0, deaths: 0, assists: 0, mvps: 0 } },
    },
  };
  ({ db, tracker } = advanceMatchHistoryFromGsi(db, tracker, pktFreeze, { ...ctx, nowMs: 1000 }));

  // Live tick: Alpha2 throws flashbang, Beta1 gets flashed, players move within opening 15s
  const pktLiveFlash: RawCs2GsiPayload = {
    ...pktFreeze,
    round: { phase: 'live' },
    allgrenades: {
      'flash-1': { type: 'flashbang', owner: '76561198000000002' },
    },
    allplayers: {
      '76561198000000001': {
        team: 'CT',
        position: '-500, -1800, -160',
        state: { health: 100, equip_value: 900, round_totaldmg: 0, round_killhs: 0 },
        match_stats: { kills: 0, deaths: 0, assists: 0, mvps: 0 },
        weapons: { w0: { name: 'weapon_awp', state: 'active' } },
      },
      '76561198000000002': pktFreeze.allplayers!['76561198000000002'],
      '76561198000000011': {
        team: 'T',
        position: '-200, -400, -160',
        state: { health: 100, equip_value: 850, flashed: 180, round_totaldmg: 0, round_killhs: 0 },
        match_stats: { kills: 0, deaths: 0, assists: 0, mvps: 0 },
      },
      '76561198000000012': pktFreeze.allplayers!['76561198000000012'],
    },
  };
  ({ db, tracker } = advanceMatchHistoryFromGsi(db, tracker, pktLiveFlash, { ...ctx, nowMs: 5000 }));

  // Alpha1 gets opening kill (AWP, while flashed -> blind kill) on Beta1, Beta2 trades Alpha1 within 2s? Actually Beta2 kills Alpha1, Alpha2 kills Beta2
  const pktKill1: RawCs2GsiPayload = {
    ...pktLiveFlash,
    allplayers: {
      '76561198000000001': {
        team: 'CT',
        position: '-500, -1800, -160',
        state: { health: 100, equip_value: 900, flashed: 120, round_totaldmg: 100, round_killhs: 1 },
        match_stats: { kills: 1, deaths: 0, assists: 0, mvps: 0 },
        weapons: { w0: { name: 'weapon_awp', state: 'active' } },
      },
      '76561198000000002': {
        team: 'CT',
        position: '-1500, -1000, -160',
        state: { health: 100, equip_value: 800, round_totaldmg: 0, round_killhs: 0 },
        match_stats: { kills: 0, deaths: 0, assists: 1, mvps: 0 },
      },
      '76561198000000011': {
        team: 'T',
        position: '-200, -400, -160',
        state: { health: 0, equip_value: 850, flashed: 180, round_totaldmg: 0, round_killhs: 0 },
        match_stats: { kills: 0, deaths: 1, assists: 0, mvps: 0 },
      },
      '76561198000000012': {
        team: 'T',
        position: '100, -300, -160',
        state: { health: 100, equip_value: 850, round_totaldmg: 0, round_killhs: 0 },
        match_stats: { kills: 0, deaths: 0, assists: 0, mvps: 0 },
      },
    },
  };
  ({ db, tracker } = advanceMatchHistoryFromGsi(db, tracker, pktKill1, { ...ctx, nowMs: 7000 }));

  // Beta2 trades Beta1 by killing Alpha1 at 8500ms, then Alpha2 clutches 1v1 against Beta2 at 11000ms
  const pktKill2: RawCs2GsiPayload = {
    ...pktKill1,
    allplayers: {
      '76561198000000001': {
        team: 'CT',
        state: { health: 0, equip_value: 900, round_totaldmg: 100, round_killhs: 1 },
        match_stats: { kills: 1, deaths: 1, assists: 0, mvps: 0 },
      },
      '76561198000000002': {
        team: 'CT',
        state: { health: 100, equip_value: 800, round_totaldmg: 0, round_killhs: 0 },
        match_stats: { kills: 0, deaths: 0, assists: 1, mvps: 0 },
      },
      '76561198000000011': pktKill1.allplayers!['76561198000000011'],
      '76561198000000012': {
        team: 'T',
        state: { health: 100, equip_value: 850, round_totaldmg: 100, round_killhs: 1 },
        match_stats: { kills: 1, deaths: 0, assists: 0, mvps: 0 },
        weapons: { w0: { name: 'weapon_ak47', state: 'active' } },
      },
    },
  };
  ({ db, tracker } = advanceMatchHistoryFromGsi(db, tracker, pktKill2, { ...ctx, nowMs: 8500 }));

  // Round over: Alpha2 kills Beta2 (1v1 clutch won + trade kill for Alpha team!)
  const pktOver: RawCs2GsiPayload = {
    map: { name: 'de_mirage', phase: 'live', round: 1, team_ct: { score: 1 }, team_t: { score: 0 } },
    round: { phase: 'over', win_team: 'CT' },
    allplayers: {
      '76561198000000001': pktKill2.allplayers!['76561198000000001'],
      '76561198000000002': {
        team: 'CT',
        state: { health: 100, equip_value: 800, round_totaldmg: 100, round_killhs: 1 },
        match_stats: { kills: 1, deaths: 0, assists: 1, mvps: 1 },
        weapons: { w0: { name: 'weapon_m4a1_silencer', state: 'active' } },
      },
      '76561198000000011': pktKill2.allplayers!['76561198000000011'],
      '76561198000000012': {
        team: 'T',
        state: { health: 0, equip_value: 850, round_totaldmg: 100, round_killhs: 1 },
        match_stats: { kills: 1, deaths: 1, assists: 0, mvps: 0 },
      },
    },
  };
  const stepOver = advanceMatchHistoryFromGsi(db, tracker, pktOver, { ...ctx, nowMs: 12000 });
  db = stepOver.db;
  tracker = stepOver.tracker;
  assert.equal(stepOver.recordedRound, true);

  const mapRec = Object.values(db.maps)[0];
  assert.ok(mapRec);
  const r1 = mapRec.rounds['1'];
  assert.ok(r1);
  assert.equal(r1.isPistol, true);
  assert.equal(r1.winnerTeamId, 'team-alpha');
  assert.equal(r1.openingKillSteamId, '76561198000000001');
  assert.equal(r1.openingDeathSteamId, '76561198000000011');
  assert.equal(r1.clutchWon, true);
  assert.equal(r1.players['76561198000000001'].awpKills, 1);
  assert.equal(r1.players['76561198000000001'].blindKills, 1);
  assert.equal(r1.players['76561198000000002'].flashAssists, 1);
  assert.equal(r1.players['76561198000000002'].enemiesFlashed, 1);
  assert.equal(r1.players['76561198000000002'].clutchWon1v1, true);
  assert.equal(r1.players['76561198000000002'].tradeKills, 1);
  assert.ok(r1.players['76561198000000001'].spawnPos);
  assert.ok(r1.players['76561198000000001'].openingAvgPos);
  assert.equal(r1.players['76561198000000001'].primaryWeapon, 'awp');

  // Verify ALL 28 team metrics and ALL 25 player metrics compute cleanly
  const teamMetrics = computeTeamMetrics({
    matchHistory: db,
    teamId: 'team-alpha',
    scope: 'TOURNAMENT',
    teams: TEAMS,
    players: PLAYERS,
    matchConfig: MATCH_CONFIG,
    fixtures: [],
    live: createInitialLiveTelemetry('de_mirage'),
    activeFixtureId: 'fix-1',
  });
  for (const desc of TEAM_STAT_METRIC_OPTIONS) {
    assert.ok(teamMetrics.metrics[desc.key]?.formatted !== undefined, `Missing team metric ${desc.key}`);
  }
  assert.equal(teamMetrics.metrics.PISTOL_WIN_PCT.formatted, '100.0%');
  assert.equal(teamMetrics.metrics.CLUTCHES_WON.formatted, '1');
  assert.equal(teamMetrics.metrics.WR_5V4.formatted, '100.0%');
  assert.equal(teamMetrics.metrics.MOST_BANNED_MAP.formatted, 'NUKE (1)');

  const playerMetrics = computePlayerMetrics({
    matchHistory: db,
    steamId64: '76561198000000002',
    scope: 'TOURNAMENT',
    teams: TEAMS,
    players: PLAYERS,
    matchConfig: MATCH_CONFIG,
    live: createInitialLiveTelemetry('de_mirage'),
    activeFixtureId: 'fix-1',
  });
  for (const desc of PLAYER_STAT_METRIC_OPTIONS) {
    assert.ok(playerMetrics.metrics[desc.key]?.formatted !== undefined, `Missing player metric ${desc.key}`);
  }
  assert.equal(playerMetrics.metrics.FLASH_ASSISTS.formatted, '1');
  assert.equal(playerMetrics.metrics.CLUTCH_1V1_WIN_PCT.formatted, '100.0%');
  assert.equal(playerMetrics.metrics.TRADE_KILLS.formatted, '1');

  // Map-filtered comparison isolates rounds/positions to active map
  const overviewAlpha = computeTeamMapOverviewSummary({
    matchHistory: db,
    teamId: 'team-alpha',
    mapName: 'de_mirage',
    scope: 'TOURNAMENT',
    teams: TEAMS,
    players: PLAYERS,
    matchConfig: MATCH_CONFIG,
    live: createInitialLiveTelemetry('de_mirage'),
    activeFixtureId: 'fix-1',
  });
  assert.equal(overviewAlpha.openingSetups.CT[0].hasRecordedPosition, true);
  assert.equal(overviewAlpha.openingSetups.CT[0].weaponKey, 'awp');

  // Demo backward seek to round 0 prunes round 1 so replaying never double-counts
  const seekBackStep = advanceMatchHistoryFromGsi(db, tracker, pktFreeze, { ...ctx, nowMs: 20000 });
  const mapAfterSeek = Object.values(seekBackStep.db.maps)[0];
  assert.equal(Object.keys(mapAfterSeek.rounds).length, 0);
});

test('syncSeriesAndVetoToMatchHistory persists structured vetoActions and Preferred Side is computed strictly from veto picks', () => {
  const vetoMatchConfig: MatchConfig = {
    ...MATCH_CONFIG,
    vetoSteps: [
      { id: 'v1', mapName: 'de_nuke', action: 'BAN', teamId: 'team-alpha', status: 'COMPLETED' },
      {
        id: 'v2',
        mapName: 'de_mirage',
        action: 'PICK',
        teamId: 'team-alpha',
        status: 'COMPLETED',
        sidePick: 'T',
        sidePickTeamId: 'team-beta',
      },
      {
        id: 'v3',
        mapName: 'de_inferno',
        action: 'DECIDER',
        teamId: null,
        status: 'UPCOMING',
        sidePick: null,
        sidePickTeamId: null,
      },
    ],
  };

  const synced = syncSeriesAndVetoToMatchHistory(createEmptyMatchHistoryDatabase(), {
    activeFixtureId: 'fix-99',
    matchConfig: vetoMatchConfig,
    teams: TEAMS,
    fixtures: [],
  });
  assert.equal(Object.keys(synced.series).length, 1);
  const rehydrated = sanitizeMatchHistoryDatabase(JSON.parse(JSON.stringify(synced)));
  assert.equal(rehydrated.activeSeriesId, synced.activeSeriesId);
  const seriesRec = rehydrated.series[synced.activeSeriesId!];
  assert.equal(seriesRec.vetoSteps.length, 3);
  assert.equal(seriesRec.vetoActions?.length, 3);
  assert.equal(seriesRec.vetoActions?.[0].banned_by, 'team-alpha');
  assert.equal(seriesRec.vetoActions?.[1].picked_by, 'team-alpha');
  assert.equal(seriesRec.vetoActions?.[1].side_picked_by, 'team-beta');
  assert.equal(seriesRec.vetoActions?.[1].chosen_side, 'T');
  assert.equal(seriesRec.vetoActions?.[2].chosen_side, null);

  // Beta picked T on Mirage -> T (1/1); Alpha never picked side on Mirage -> N/A
  const betaPref = computePreferredSideFromVeto({
    matchHistory: rehydrated,
    teamId: 'team-beta',
    mapName: 'de_mirage',
    scope: 'TOURNAMENT',
    matchConfig: vetoMatchConfig,
    activeFixtureId: 'fix-99',
  });
  assert.equal(betaPref.side, 'T');
  assert.equal(betaPref.label, 'T (1/1)');

  const alphaPref = computePreferredSideFromVeto({
    matchHistory: rehydrated,
    teamId: 'team-alpha',
    mapName: 'de_mirage',
    scope: 'TOURNAMENT',
    matchConfig: vetoMatchConfig,
    activeFixtureId: 'fix-99',
  });
  assert.equal(alphaPref.side, null);
  assert.equal(alphaPref.label, 'N/A');

  const infernoBetaPref = computePreferredSideFromVeto({
    matchHistory: rehydrated,
    teamId: 'team-beta',
    mapName: 'de_inferno',
    scope: 'TOURNAMENT',
    matchConfig: vetoMatchConfig,
    activeFixtureId: 'fix-99',
  });
  assert.equal(infernoBetaPref.side, null);
  assert.equal(infernoBetaPref.label, 'N/A');
});
