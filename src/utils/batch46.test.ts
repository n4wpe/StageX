import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  FixtureItem,
  MatchHistoryDatabase,
  PlayerMetadata,
  TeamMetadata,
} from '../types/stagex';
import {
  DEFAULT_CHAMPIONS_CONFIG,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_TOURNAMENT_MVP_CONFIG,
  sanitizeChampionsConfig,
  sanitizeSceneSettings,
  sanitizeTournamentMvpConfig,
} from './defaultData';
import { isTwoZoneEslScene, sanitizeBroadcastScene } from './stagexLogic';
import { resolveSceneMusicCategory } from './phaseAudioAutomation';
import {
  aggregateTournamentMvpCandidates,
  buildTournamentMvpConfigFromCandidate,
  suggestChampionFromTournament,
} from './championsAndMvpLogic';

const TEAM_WIN: TeamMetadata = {
  id: 'team-faze',
  name: 'FaZe Clan',
  shortName: 'FAZE',
  logoUrl: '/logos/faze.png',
  logoColorMode: 'ORIGINAL',
  primaryColor: '#E11D48',
  country: 'EU',
};

const TEAM_SECOND: TeamMetadata = {
  id: 'team-navi',
  name: 'Natus Vincere',
  shortName: 'NAVI',
  logoUrl: '/logos/navi.png',
  logoColorMode: 'ORIGINAL',
  primaryColor: '#FFE314',
  country: 'UA',
};

const PLAYERS: PlayerMetadata[] = [
  {
    steamId64: '76561198000000001',
    alias: 'ropz',
    realName: 'Robin Kool',
    teamId: 'team-faze',
    country: 'EE',
    role: 'Lurker',
    avatarUrl: '/avatars/ropz.png',
  },
  {
    steamId64: '76561198000000002',
    alias: 'broky',
    realName: 'Helvijs Saukants',
    teamId: 'team-faze',
    country: 'LV',
    role: 'AWPer',
    avatarUrl: '/avatars/broky.png',
  },
  {
    steamId64: '76561198000000003',
    alias: 'karrigan',
    realName: 'Finn Andersen',
    teamId: 'team-faze',
    country: 'DK',
    role: 'IGL',
    avatarUrl: '/avatars/karrigan.png',
  },
  {
    steamId64: '76561198000000004',
    alias: 'rain',
    realName: 'Havard Nygaard',
    teamId: 'team-faze',
    country: 'NO',
    role: 'Entry',
    avatarUrl: '/avatars/rain.png',
  },
  {
    steamId64: '76561198000000005',
    alias: 'frozen',
    realName: 'David Cernansky',
    teamId: 'team-faze',
    country: 'SK',
    role: 'Rifler',
    avatarUrl: '/avatars/frozen.png',
  },
  {
    steamId64: '76561198000000006',
    alias: 'b1t',
    realName: 'Valerij Vakhovskij',
    teamId: 'team-navi',
    country: 'UA',
    role: 'Rifler',
    avatarUrl: '/avatars/b1t.png',
  },
];

test('CHAMPIONS and TOURNAMENT_MVP scenes are valid ESL two-zone vertical-railing Winner Celebration scenes', () => {
  assert.equal(sanitizeBroadcastScene('CHAMPIONS'), 'CHAMPIONS');
  assert.equal(sanitizeBroadcastScene('TOURNAMENT_MVP'), 'TOURNAMENT_MVP');
  assert.equal(isTwoZoneEslScene('CHAMPIONS'), true);
  assert.equal(isTwoZoneEslScene('TOURNAMENT_MVP'), true);
  assert.equal(resolveSceneMusicCategory('CHAMPIONS'), 'WINNER_CELEBRATION');
  assert.equal(resolveSceneMusicCategory('TOURNAMENT_MVP'), 'WINNER_CELEBRATION');
});

test('sanitizeChampionsConfig & sanitizeTournamentMvpConfig normalize defaults and integrate into sanitizeSceneSettings', () => {
  const champFallback = sanitizeChampionsConfig(undefined);
  assert.equal(champFallback.roster.length, 5);
  assert.equal(champFallback.seriesScoreLabel, DEFAULT_CHAMPIONS_CONFIG.seriesScoreLabel);

  const mvpFallback = sanitizeTournamentMvpConfig(undefined);
  assert.equal(mvpFallback.alias, DEFAULT_TOURNAMENT_MVP_CONFIG.alias);
  assert.equal(mvpFallback.rating2, DEFAULT_TOURNAMENT_MVP_CONFIG.rating2);

  const merged = sanitizeSceneSettings({
    champions: {
      teamId: 'team-faze',
      runnerUpTeamId: 'team-navi',
      showSeriesScore: true,
      seriesScoreLabel: '3–1',
      roster: [{ id: 's1', alias: 'ropz', avatarUrl: '/avatars/ropz.png' }],
    },
    tournamentMvp: {
      playerId: '76561198000000001',
      teamId: 'team-faze',
      alias: 'ropz',
      teamName: 'FaZe Clan',
      portraitUrl: '/avatars/ropz.png',
      rating2: '1.38',
      adr: '91.2',
      kdRatio: '1.52',
      kills: '245',
      hsPct: '58%',
      mapsPlayed: '11',
    },
  });

  assert.equal(merged.champions?.teamId, 'team-faze');
  assert.equal(merged.champions?.roster.length, 5);
  assert.equal(merged.champions?.roster[0].alias, 'ropz');
  assert.equal(merged.tournamentMvp?.alias, 'ropz');
  assert.equal(merged.tournamentMvp?.rating2, '1.38');
});

test('suggestChampionFromTournament detects completed Grand Final winner, score, and 5-player alias-only roster', () => {
  const fixtures: FixtureItem[] = [
    {
      id: 'fix-gf',
      teamAId: 'team-faze',
      teamBId: 'team-navi',
      scheduledAt: '20:00',
      seriesFormat: 'BO5',
      stageSubtitle: 'Grand Final',
      broadcastHeadline: 'GRAND FINAL',
      status: 'COMPLETED',
      scoreA: 3,
      scoreB: 1,
    },
  ];
  const emptyHistory: MatchHistoryDatabase = {
    version: 1,
    updatedAtMs: 0,
    activeMatchId: null,
    activeSeriesId: null,
    series: {},
    maps: {},
  };

  const suggested = suggestChampionFromTournament({
    teams: [TEAM_WIN, TEAM_SECOND],
    players: PLAYERS,
    fixtures,
    matchConfig: DEFAULT_MATCH_CONFIG,
    matchHistory: emptyHistory,
  });

  assert.equal(suggested.teamId, 'team-faze');
  assert.equal(suggested.runnerUpTeamId, 'team-navi');
  assert.equal(suggested.seriesScoreLabel, '3–1');
  assert.equal(suggested.showSeriesScore, true);
  assert.equal(suggested.roster.length, 5);
  assert.deepEqual(
    suggested.roster.map((r) => r.alias),
    ['ropz', 'broky', 'karrigan', 'rain', 'frozen'],
  );
  // Ensure roster slots do not carry country or role fields
  assert.equal('country' in suggested.roster[0], false);
  assert.equal('role' in suggested.roster[0], false);
});

test('aggregateTournamentMvpCandidates aggregates match_history stats and ranks Tournament MVP leader first', () => {
  const mkRoundPlayer = (
    steamId64: string,
    alias: string,
    teamId: string,
    kills: number,
    deaths: number,
    headshots: number,
    damage: number,
  ) => ({
    steamId64,
    alias,
    teamId,
    side: 'CT' as const,
    kills,
    deaths,
    assists: 0,
    headshots,
    damage,
    utilDamage: 0,
    survived: deaths === 0,
    kast: kills > 0 || deaths === 0,
    tradeKills: 0,
    wasTraded: false,
    openingKill: kills >= 2,
    openingDeath: false,
    clutchEntered1v1: false,
    clutchWon1v1: false,
    clutchWonAny: false,
    flashAssists: 0,
    enemiesFlashed: 0,
    blindKills: 0,
    awpKills: 0,
    rifleKills: kills,
    weaponKills: {},
    bombPlanted: false,
    bombDefused: false,
    mvps: 0,
  });

  const makeRound = (
    roundNumber: number,
    ropzK: number,
    ropzD: number,
    ropzHs: number,
    ropzDmg: number,
    b1tK: number,
    b1tD: number,
    b1tHs: number,
    b1tDmg: number,
  ) => ({
    roundNumber,
    teamASide: 'CT' as const,
    teamBSide: 'T' as const,
    winnerSide: 'CT' as const,
    winnerTeamId: 'team-faze',
    loserTeamId: 'team-navi',
    winReason: 'ELIMINATION' as const,
    durationSec: 60,
    isPistol: roundNumber === 1,
    isSecondRound: roundNumber === 2,
    isOvertime: false,
    bombPlanted: false,
    bombPlantedBySteamId: null,
    bombDefusedBySteamId: null,
    openingKillSteamId: null,
    openingDeathSteamId: null,
    openingKillTeamId: null,
    openingDeathTeamId: null,
    ctEquipValue: 20000,
    tEquipValue: 20000,
    teamAEquipValue: 20000,
    teamBEquipValue: 20000,
    clutchAttemptTeamId: null,
    clutchAttemptSteamId: null,
    clutchAttemptOpponents: 0,
    clutchWon: false,
    teamASurvivors: 4,
    teamBSurvivors: 0,
    teamATradeKills: 0,
    teamADeaths: 1,
    teamBTradeKills: 0,
    teamBDeaths: 5,
    players: {
      '76561198000000001': mkRoundPlayer(
        '76561198000000001',
        'ropz',
        'team-faze',
        ropzK,
        ropzD,
        ropzHs,
        ropzDmg,
      ),
      '76561198000000006': mkRoundPlayer(
        '76561198000000006',
        'b1t',
        'team-navi',
        b1tK,
        b1tD,
        b1tHs,
        b1tDmg,
      ),
    },
  });

  const history: MatchHistoryDatabase = {
    version: 1,
    updatedAtMs: 1000,
    activeMatchId: null,
    activeSeriesId: null,
    series: {},
    maps: {
      'map-1': {
        matchId: 'map-1',
        seriesId: 'series-1',
        mapName: 'de_mirage',
        halftimeFormat: 'CS2_MR12',
        teamAId: 'team-faze',
        teamBId: 'team-navi',
        teamAName: 'FaZe Clan',
        teamBName: 'Natus Vincere',
        initialTeamASide: 'CT',
        scoreA: 13,
        scoreB: 8,
        winnerTeamId: 'team-faze',
        isOvertime: false,
        isCompleted: true,
        startedAtMs: 100,
        updatedAtMs: 200,
        rounds: {
          '1': makeRound(1, 2, 0, 1, 180, 1, 1, 1, 90),
          '2': makeRound(2, 2, 1, 2, 160, 0, 1, 0, 40),
        },
      },
      'map-2': {
        matchId: 'map-2',
        seriesId: 'series-1',
        mapName: 'de_nuke',
        halftimeFormat: 'CS2_MR12',
        teamAId: 'team-faze',
        teamBId: 'team-navi',
        teamAName: 'FaZe Clan',
        teamBName: 'Natus Vincere',
        initialTeamASide: 'CT',
        scoreA: 13,
        scoreB: 6,
        winnerTeamId: 'team-faze',
        isOvertime: false,
        isCompleted: true,
        startedAtMs: 300,
        updatedAtMs: 400,
        rounds: {
          '1': makeRound(1, 3, 0, 2, 220, 1, 1, 0, 70),
          '2': makeRound(2, 1, 1, 1, 120, 0, 1, 0, 20),
        },
      },
    },
  };

  const candidates = aggregateTournamentMvpCandidates({
    teams: [TEAM_WIN, TEAM_SECOND],
    players: PLAYERS,
    matchHistory: history,
  });

  assert.ok(candidates.length >= 2);
  const leader = candidates[0];
  assert.equal(leader.alias, 'ropz');
  assert.equal(leader.teamName, 'FaZe Clan');
  assert.equal(leader.kills, '8');
  assert.equal(leader.mapsPlayed, '2');
  assert.equal(leader.adr, '170.0');
  assert.equal(leader.kdRatio, '4.00');
  assert.equal(leader.hsPct, '75%');

  const mvpConfig = buildTournamentMvpConfigFromCandidate(leader);
  assert.equal(mvpConfig.alias, 'ropz');
  assert.equal(mvpConfig.teamId, 'team-faze');
  assert.equal(mvpConfig.mapsPlayed, '2');
});
