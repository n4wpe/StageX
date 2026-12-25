import test from 'node:test';
import assert from 'node:assert/strict';
import type { ParsedDemoMatchReport } from '../types/demoParser';
import type { PlayerMetadata, TeamMetadata } from '../types/stagex';
import {
  buildDemoImportPlayersBatch,
  extractDemoPlayerCandidates,
  normalizeDemoWeaponKey,
} from './demoPlayerImport';

function createSampleReport(): ParsedDemoMatchReport {
  return {
    version: 1,
    matchMetadata: {
      engine: 'SOURCE2',
      magic: 'PBDEMS2',
      fileName: 'navi-vs-faze.dem',
      mapName: 'de_mirage',
      serverTickrate: 64,
      playbackTimeSec: 1800,
      durationSec: 1800,
      totalTicks: 115200,
      ctScore: 13,
      tScore: 9,
      halfTimeScore: { ct: 7, t: 5, roundNumber: 12 },
      parsedAt: '2026-01-01T00:00:00.000Z',
    },
    players: [
      {
        steamId64: '76561198000000001',
        name: 's1mple',
        isBot: false,
        team: 'CT',
        kills: 24,
        deaths: 12,
        assists: 4,
        headshots: 10,
        totalDamage: 2244,
        utilityDamage: 120,
        adr: 102.0,
        kastPercent: 82,
        hsPercent: 42,
        openingKills: 5,
        openingDeaths: 2,
        roundsPlayed: 22,
        kastRounds: 18,
      },
      {
        steamId64: '76561198000000002',
        name: 'ropz',
        isBot: false,
        team: 'T',
        kills: 18,
        deaths: 15,
        assists: 3,
        headshots: 11,
        totalDamage: 1760,
        utilityDamage: 80,
        adr: 80.0,
        kastPercent: 73,
        hsPercent: 61,
        openingKills: 3,
        openingDeaths: 3,
        roundsPlayed: 22,
        kastRounds: 16,
      },
      {
        steamId64: '76561198000000003',
        name: 'BOT Kevin',
        isBot: true,
        team: 'T',
        kills: 1,
        deaths: 5,
        assists: 0,
        headshots: 0,
        totalDamage: 150,
        utilityDamage: 0,
        adr: 30,
        kastPercent: 20,
        hsPercent: 0,
        openingKills: 0,
        openingDeaths: 2,
        roundsPlayed: 5,
        kastRounds: 1,
      },
    ],
    rounds: [],
    playerTelemetry: [],
    combatEvents: [
      {
        tick: 100,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000001',
        attackerName: 's1mple',
        victimSteamId64: '76561198000000002',
        victimName: 'ropz',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'weapon_awp',
        damage: 112,
        headshot: false,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'chest',
      },
      {
        tick: 200,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000001',
        attackerName: 's1mple',
        victimSteamId64: '76561198000000003',
        victimName: 'BOT Kevin',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'weapon_awp',
        damage: 450,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
      {
        tick: 500,
        subtickOffset: 0,
        roundNumber: 2,
        kind: 'kill',
        attackerSteamId64: '76561198000000002',
        attackerName: 'ropz',
        victimSteamId64: '76561198000000001',
        victimName: 's1mple',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'weapon_m4a1_silencer',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
    ],
    utilityAndBombEvents: [],
    diagnostics: {
      framesDecoded: 0,
      packetsDecoded: 0,
      compressedPackets: 0,
      bitsRead: 0,
      stringTablesFound: [],
      userInfoCount: 0,
      instanceBaselineCount: 0,
      sendTablesCount: 0,
      flattenedSerializersCount: 0,
      fieldPathOpsDecoded: 0,
      entityUpdatesCount: 0,
      gameEventDescriptorsCount: 0,
      gameEventsDecoded: 0,
      subtickSamplesExtracted: 0,
      trackedEntityClasses: {},
      nativeBackendUsed: 'pure_ts',
    },
  };
}

test('normalizeDemoWeaponKey strips prefix and ignores knives/world', () => {
  assert.equal(normalizeDemoWeaponKey('weapon_ak47'), 'ak47');
  assert.equal(normalizeDemoWeaponKey('weapon_m4a1_silencer'), 'm4a1');
  assert.equal(normalizeDemoWeaponKey('weapon_knife_karambit'), '');
  assert.equal(normalizeDemoWeaponKey('world'), '');
});

test('extractDemoPlayerCandidates aggregates weapon kills, multi-kills, and matches existing roster', () => {
  const existing: PlayerMetadata[] = [
    {
      steamId64: '76561198000000001',
      alias: 's1mple',
      realName: 'Oleksandr Kostyliev',
      teamId: 'team-navi',
      country: 'ua',
      countryCode: 'UA',
      role: 'AWPer',
      avatarUrl: '/uploads/avatars/s1mple.png',
      vdoNinjaUrl: 'https://vdo.ninja/?view=s1mple',
    },
  ];
  const teams: TeamMetadata[] = [
    { id: 'team-navi', name: 'Natus Vincere', shortName: 'NAVI', country: 'ua', logoUrl: '', primaryColor: '#F5C518' },
    { id: 'team-faze', name: 'FaZe Clan', shortName: 'FAZE', country: 'eu', logoUrl: '', primaryColor: '#E11D48' },
  ];

  const candidates = extractDemoPlayerCandidates(
    createSampleReport(),
    existing,
    { teamAId: 'team-navi', teamBId: 'team-faze', teamASide: 'CT' },
    teams,
  );

  assert.equal(candidates.length, 3);
  assert.equal(candidates[0].name, 's1mple');
  assert.equal(candidates[0].signatureWeapon, 'awp');
  assert.equal(candidates[0].multiKills, 1);
  assert.equal(candidates[0].matchMethod, 'PRIMARY_ID');
  assert.equal(candidates[0].suggestedTeamId, 'team-navi');

  assert.equal(candidates[1].name, 'ropz');
  assert.equal(candidates[1].signatureWeapon, 'm4a1');
  assert.equal(candidates[1].existingPlayer, null);
  assert.equal(candidates[1].suggestedTeamId, 'team-faze');

  assert.equal(candidates[2].isBot, true);
});

test('buildDemoImportPlayersBatch preserves curated fields and links alt SteamID64 on name match', () => {
  const existing: PlayerMetadata[] = [
    {
      steamId64: '76561198999999999',
      alias: 's1mple',
      realName: 'Oleksandr Kostyliev',
      teamId: 'team-navi',
      country: 'ua',
      countryCode: 'UA',
      role: 'AWPer',
      avatarUrl: '/uploads/avatars/s1mple.png',
      vdoNinjaUrl: 'https://vdo.ninja/?view=s1mple',
    },
  ];

  const candidates = extractDemoPlayerCandidates(createSampleReport(), existing);
  const { batch, createdCount, updatedCount, linkedAltIdCount } = buildDemoImportPlayersBatch({
    candidates,
    selectedSteamIds: new Set(['76561198000000001', '76561198000000002']),
    aliasOverrides: { '76561198000000002': 'ropz_demo' },
    teamOverrides: { '76561198000000002': 'team-faze' },
    existingPlayers: existing,
    updateExistingStats: true,
    updateExistingTeam: false,
  });

  assert.equal(createdCount, 1);
  assert.equal(updatedCount, 1);
  assert.equal(linkedAltIdCount, 1);

  const updatedS1mple = batch.find((p) => p.steamId64 === '76561198999999999');
  assert.ok(updatedS1mple);
  assert.equal(updatedS1mple.avatarUrl, '/uploads/avatars/s1mple.png');
  assert.equal(updatedS1mple.realName, 'Oleksandr Kostyliev');
  assert.equal(updatedS1mple.role, 'AWPer');
  assert.equal(updatedS1mple.vdoNinjaUrl, 'https://vdo.ninja/?view=s1mple');
  assert.equal(updatedS1mple.teamId, 'team-navi');
  assert.deepEqual(updatedS1mple.additionalSteamId64s, ['76561198000000001']);
  assert.equal(updatedS1mple.statKills, 24);
  assert.equal(updatedS1mple.signatureWeapon, 'awp');

  const addedRopz = batch.find((p) => p.steamId64 === '76561198000000002');
  assert.ok(addedRopz);
  assert.equal(addedRopz.alias, 'ropz_demo');
  assert.equal(addedRopz.teamId, 'team-faze');
  assert.equal(addedRopz.statAdr, 80);
});
