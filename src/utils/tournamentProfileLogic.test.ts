import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTournamentProfileSnapshot,
  createTournamentProfileId,
  isValidTournamentProfileId,
  summarizeTournamentProfile,
} from './tournamentProfileLogic';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TOURNAMENT,
} from './defaultData';
import type { StageXDatabaseSnapshot } from '../types/stagex';

const SAMPLE_SNAPSHOT: StageXDatabaseSnapshot = {
  version: 2,
  exportedAt: '2026-11-29T00:00:00.000Z',
  tournament: {
    ...DEFAULT_TOURNAMENT,
    id: 'tourn-rio',
    name: 'IEM Rio Major 2022',
    season: 'Champions Stage',
    location: 'Rio de Janeiro',
    groups: [{ id: 'g-1', name: 'Group A', teamIds: ['t1', 't2'], advanceCount: 2 }],
  },
  teams: [
    { id: 't1', name: 'Natus Vincere', shortName: 'NAVI', logoUrl: '', primaryColor: '#FFE314', country: 'UA' },
    { id: 't2', name: 'FURIA', shortName: 'FUR', logoUrl: '', primaryColor: '#111111', country: 'BR' },
  ],
  players: [
    {
      steamId64: '76561198034202275',
      alias: 's1mple',
      realName: 'Oleksandr Kostyliev',
      teamId: 't1',
      country: 'ua',
      role: 'AWPer',
    },
  ],
  fixtures: [
    {
      id: 'fix-1',
      teamAId: 't1',
      teamBId: 't2',
      scheduledAt: '2026-11-29T18:00',
      seriesFormat: 'BO3',
      stageSubtitle: 'Quarterfinal',
      broadcastHeadline: 'NAVI vs FURIA',
      status: 'LIVE',
    },
  ],
  activeFixtureId: 'fix-1',
  matchConfig: { ...DEFAULT_MATCH_CONFIG, teamAId: 't1', teamBId: 't2' },
  overlayFlags: DEFAULT_OVERLAY_FLAGS,
  branding: {
    ...DEFAULT_BRANDING,
    tournamentTitle: 'IEM Rio Major 2022',
    keyArtUrl: '/uploads/iem-rio.png',
  },
  breakTimer: DEFAULT_BREAK_TIMER,
  autoDirector: DEFAULT_AUTO_DIRECTOR,
  activeScene: 'IN_GAME_HUD',
  sceneSettings: DEFAULT_SCENE_SETTINGS,
  audioConfig: DEFAULT_AUDIO_CONFIG,
};

test('createTournamentProfileId and isValidTournamentProfileId enforce safe IDs', () => {
  const id = createTournamentProfileId('IEM Rio Major 2022!');
  assert.equal(isValidTournamentProfileId(id), true);
  assert.equal(isValidTournamentProfileId('../etc/passwd'), false);
  assert.equal(isValidTournamentProfileId(''), false);
  assert.equal(isValidTournamentProfileId('a'), false);
  assert.equal(isValidTournamentProfileId('prof-valid_123'), true);
});

test('buildTournamentProfileSnapshot supports blank, directory_only, and clone_current modes', () => {
  const blank = buildTournamentProfileSnapshot({
    name: 'BLAST Fall Final',
    mode: 'blank',
    currentSnapshot: SAMPLE_SNAPSHOT,
  });
  assert.equal(blank.snapshot.tournament.name, 'BLAST Fall Final');
  assert.equal(blank.snapshot.branding.tournamentTitle, 'BLAST Fall Final');
  assert.equal(blank.snapshot.teams.length, 0);
  assert.equal(blank.snapshot.players.length, 0);
  assert.equal(blank.snapshot.fixtures.length, 0);

  const dirOnly = buildTournamentProfileSnapshot({
    name: 'PGL Copenhagen',
    mode: 'directory_only',
    currentSnapshot: SAMPLE_SNAPSHOT,
  });
  assert.equal(dirOnly.snapshot.tournament.name, 'PGL Copenhagen');
  assert.equal(dirOnly.snapshot.teams.length, 2);
  assert.equal(dirOnly.snapshot.players.length, 1);
  assert.equal(dirOnly.snapshot.fixtures.length, 0);
  assert.equal(dirOnly.snapshot.tournament.groups.length, 0);
  // Deep copy guard: mutating new teams must not mutate source
  dirOnly.snapshot.teams[0].name = 'Mutated';
  assert.equal(SAMPLE_SNAPSHOT.teams[0].name, 'Natus Vincere');

  const cloned = buildTournamentProfileSnapshot({
    name: 'IEM Rio Playoff Backup',
    mode: 'clone_current',
    currentSnapshot: SAMPLE_SNAPSHOT,
  });
  assert.equal(cloned.snapshot.tournament.name, 'IEM Rio Playoff Backup');
  assert.equal(cloned.snapshot.teams.length, 2);
  assert.equal(cloned.snapshot.fixtures.length, 1);
  assert.equal(cloned.snapshot.tournament.groups.length, 1);
  assert.equal(cloned.snapshot.branding.keyArtUrl, '/uploads/iem-rio.png');
});

test('summarizeTournamentProfile derives counts and branding logo cleanly', () => {
  const summary = summarizeTournamentProfile({
    id: 'prof-rio',
    name: 'IEM Rio Major 2022',
    description: 'Playoffs LAN',
    snapshot: SAMPLE_SNAPSHOT,
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T01:00:00.000Z',
  });
  assert.equal(summary.teamCount, 2);
  assert.equal(summary.playerCount, 1);
  assert.equal(summary.fixtureCount, 1);
  assert.equal(summary.groupCount, 1);
  assert.equal(summary.logoUrl, '/uploads/iem-rio.png');
  assert.equal(summary.season, 'Champions Stage');
  assert.equal(summary.location, 'Rio de Janeiro');
});
