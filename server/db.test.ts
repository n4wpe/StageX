import test from 'node:test';
import assert from 'node:assert/strict';
import { StageXDatabase } from './db';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TOURNAMENT,
} from '../src/utils/defaultData';

test('StageXDatabase persists and reloads all 7 normalized SQLite tables', () => {
  const db = new StageXDatabase(':memory:');
  assert.equal(db.hasAnyData(), false);

  const saved = db.syncState({
    version: 2,
    exportedAt: new Date().toISOString(),
    tournament: {
      ...DEFAULT_TOURNAMENT,
      name: 'StageX Copenhagen Major',
      season: '2026',
      location: 'Copenhagen',
      prizePool: '$1,000,000',
      activeMapPool: ['de_mirage', 'de_inferno', 'de_nuke', 'de_overpass', 'de_dust2', 'de_ancient', 'de_cache'],
      groups: [
        { id: 'g-a', name: 'Group A', teamIds: ['t1', 't2'], advanceCount: 2 },
      ],
    },
    teams: [
      { id: 't1', name: 'Alpha Squad', shortName: 'ALP', logoUrl: '', primaryColor: '#38BDF8', country: 'EU' },
      { id: 't2', name: 'Beta Five', shortName: 'BET', logoUrl: '', primaryColor: '#F59E0B', country: 'NO' },
    ],
    players: [
      {
        steamId64: '76561198000000001',
        alias: 'PlayerAlpha',
        realName: 'Alex Lindqvist',
        teamId: 't1',
        country: 'SE',
        role: 'IGL',
        avatarUrl: 'https://cdn.example.com/player-alpha.png',
        signatureWeapon: 'ak47',
        statKills: 24,
        statDeaths: 18,
        statHeadshots: 14,
        statDamage: 2145,
        statRoundsPlayed: 24,
        statWeaponKills: { ak47: 16, deagle: 8 },
        statAdr: 89.4,
        statKd: 1.33,
        statHsPercent: 58,
        statRating: 1.28,
        statKast: 76,
        statMultiKills: 7,
        statOpeningKills: 5,
        statClutches: 2,
      },
    ],
    fixtures: [
      {
        id: 'f1',
        teamAId: 't1',
        teamBId: 't2',
        scheduledAt: '2026-11-13T18:00',
        seriesFormat: 'BO3',
        stageSubtitle: 'Group A Opening',
        stageGroup: 'Group A',
        broadcastHeadline: 'UP NEXT: ALP VS BET',
        status: 'COMPLETED',
        scoreA: 2,
        scoreB: 1,
        roundsA: 36,
        roundsB: 29,
      },
    ],
    activeFixtureId: 'f1',
    matchConfig: {
      ...DEFAULT_MATCH_CONFIG,
      teamAId: 't1',
      teamBId: 't2',
      vetoSteps: [
        { id: 'v1', mapName: 'de_mirage', action: 'PICK', teamId: 't1', status: 'COMPLETED', scoreA: 13, scoreB: 9 },
      ],
    },
    overlayFlags: DEFAULT_OVERLAY_FLAGS,
    branding: { ...DEFAULT_BRANDING, tournamentTitle: 'StageX Copenhagen Major' },
    breakTimer: DEFAULT_BREAK_TIMER,
    autoDirector: DEFAULT_AUTO_DIRECTOR,
    activeScene: 'STANDINGS_BRACKET',
    sceneSettings: { ...DEFAULT_SCENE_SETTINGS, standingsViewMode: 'BRACKET' },
    audioConfig: DEFAULT_AUDIO_CONFIG,
  });

  assert.equal(db.hasAnyData(), true);
  assert.equal(saved.tournament.name, 'StageX Copenhagen Major');
  assert.deepEqual(saved.tournament.activeMapPool, [
    'de_ancient',
    'de_cache',
    'de_dust2',
    'de_inferno',
    'de_mirage',
    'de_nuke',
    'de_overpass',
  ]);
  assert.equal(saved.tournament.groups.length, 1);
  assert.equal(saved.teams.length, 2);
  assert.equal(saved.players[0].avatarUrl, 'https://cdn.example.com/player-alpha.png');
  assert.equal(saved.players[0].signatureWeapon, 'ak47');
  assert.equal(saved.players[0].statKills, 24);
  assert.equal(saved.players[0].statDeaths, 18);
  assert.equal(saved.players[0].statHeadshots, 14);
  assert.equal(saved.players[0].statDamage, 2145);
  assert.equal(saved.players[0].statRoundsPlayed, 24);
  assert.deepEqual(saved.players[0].statWeaponKills, { ak47: 16, deagle: 8 });
  assert.equal(saved.players[0].statRating, 1.28);
  assert.equal(saved.players[0].statKast, 76);
  assert.equal(saved.players[0].statMultiKills, 7);
  assert.equal(saved.fixtures[0].stageGroup, 'Group A');
  assert.equal(saved.matchConfig.vetoSteps.length, 1);
  assert.equal(saved.activeScene, 'STANDINGS_BRACKET');
  assert.equal(saved.sceneSettings.standingsViewMode, 'BRACKET');

  db.syncState({
    version: 2,
    exportedAt: new Date().toISOString(),
    tournament: DEFAULT_TOURNAMENT,
    teams: [],
    players: [],
    fixtures: [],
    activeFixtureId: null,
    matchConfig: DEFAULT_MATCH_CONFIG,
    overlayFlags: DEFAULT_OVERLAY_FLAGS,
    branding: DEFAULT_BRANDING,
    breakTimer: DEFAULT_BREAK_TIMER,
    autoDirector: DEFAULT_AUTO_DIRECTOR,
    activeScene: 'IN_GAME_HUD',
    sceneSettings: DEFAULT_SCENE_SETTINGS,
    audioConfig: DEFAULT_AUDIO_CONFIG,
  });
  assert.equal(db.hasAnyData(), false);

  db.close();
});

test('StageXDatabase persists, switches, updates, and deletes tournament profiles cleanly', () => {
  const db = new StageXDatabase(':memory:');
  const baseSnapshot = db.getState();

  const initialPayload = db.ensureDefaultProfile({
    ...baseSnapshot,
    tournament: { ...baseSnapshot.tournament, name: 'IEM Rio Major 2022', season: 'Champions Stage' },
  });
  assert.equal(initialPayload.profiles.length, 1);
  assert.ok(initialPayload.activeProfileId);
  assert.equal(initialPayload.profiles[0].name, 'IEM Rio Major 2022');

  const secondSummary = db.upsertTournamentProfile({
    id: 'prof-pgl-2026',
    name: 'PGL Copenhagen 2026',
    description: 'LAN Playoffs',
    snapshot: {
      ...baseSnapshot,
      tournament: { ...baseSnapshot.tournament, name: 'PGL Copenhagen 2026', location: 'Copenhagen' },
      teams: [
        { id: 't1', name: 'Natus Vincere', shortName: 'NAVI', logoUrl: '', primaryColor: '#FFE314', country: 'UA' },
      ],
    },
  });
  assert.equal(secondSummary.teamCount, 1);
  assert.equal(secondSummary.location, 'Copenhagen');

  db.setActiveProfileId('prof-pgl-2026');
  assert.equal(db.getActiveProfileId(), 'prof-pgl-2026');

  const renamed = db.updateTournamentProfileMeta('prof-pgl-2026', {
    name: 'PGL Major Copenhagen',
    description: 'Grand Final Weekend',
  });
  assert.equal(renamed?.name, 'PGL Major Copenhagen');
  assert.equal(renamed?.description, 'Grand Final Weekend');

  const loaded = db.getTournamentProfile('prof-pgl-2026');
  assert.ok(loaded);
  assert.equal(loaded.snapshot.teams.length, 1);

  assert.equal(db.deleteTournamentProfile(initialPayload.profiles[0].id), true);
  assert.equal(db.listTournamentProfiles().length, 1);

  db.close();
});
