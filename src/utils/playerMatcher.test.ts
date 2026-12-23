import test from 'node:test';
import assert from 'node:assert/strict';
import type { MatchConfig, PlayerMetadata } from '../types/stagex';
import {
  buildPlayerLookupIndex,
  deduplicatePlayersByName,
  findRegisteredPlayerByAnySteamId,
  getAllPlayerSteamId64s,
  isValidSteamId64,
  mergeDuplicatePlayerProfiles,
  normalizeAdditionalSteamId64s,
  normalizePlayerMatchName,
  parseAdditionalSteamIdInput,
  resolveRegisteredPlayerForLive,
  stripClanTagFromPlayerName,
  upsertPlayerWithNameMerge,
  upsertPlayersBatchWithNameMerge,
} from './playerMatcher';

const BASE_PLAYERS: PlayerMetadata[] = [
  {
    steamId64: '76561198000000001',
    additionalSteamId64s: ['76561198000000101', '76561198000000102'],
    alias: 's1mple',
    realName: 'Oleksandr Kostyliev',
    teamId: 'team-navi',
    country: 'UA',
    countryCode: 'UA',
    role: 'AWPer',
  },
  {
    steamId64: '76561198000000002',
    additionalSteamId64s: ['76561198000000202'],
    alias: 'ZywOo',
    realName: 'Mathieu Herbaut',
    teamId: 'team-vit',
    country: 'FR',
    countryCode: 'FR',
    role: 'AWPer',
  },
  {
    steamId64: '76561198000000003',
    alias: 'NiKo',
    realName: 'Nikola Kovac',
    teamId: 'team-navi',
    country: 'BA',
    countryCode: 'BA',
    role: 'Rifler',
  },
  {
    steamId64: '76561198000000004',
    alias: 'NiKo',
    realName: 'Other Niko',
    teamId: 'team-vit',
    country: 'DE',
    countryCode: 'DE',
    role: 'Anchor',
  },
];

const MATCH_CONFIG: Pick<MatchConfig, 'teamAId' | 'teamBId' | 'teamASide'> = {
  teamAId: 'team-navi',
  teamBId: 'team-vit',
  teamASide: 'CT',
};

test('isValidSteamId64, normalizeAdditionalSteamId64s, and parseAdditionalSteamIdInput validate and deduplicate IDs', () => {
  assert.equal(isValidSteamId64('76561198000000001'), true);
  assert.equal(isValidSteamId64('not-a-steam-id'), false);
  assert.equal(isValidSteamId64('12345'), false);

  const normalized = normalizeAdditionalSteamId64s(
    [
      '76561198000000001', // excludes primary
      '76561198000000101',
      ' 76561198000000101 ', // deduplicates
      'invalid-token',
      '76561198000000102',
    ],
    '76561198000000001',
  );
  assert.deepEqual(normalized, ['76561198000000101', '76561198000000102']);

  const parsed = parseAdditionalSteamIdInput(
    '76561198000000101, 76561198000000102\nbad_id 76561198000000001',
    '76561198000000001',
  );
  assert.deepEqual(parsed.validIds, ['76561198000000101', '76561198000000102']);
  assert.deepEqual(parsed.invalidTokens, ['bad_id']);

  assert.deepEqual(getAllPlayerSteamId64s(BASE_PLAYERS[0]), [
    '76561198000000001',
    '76561198000000101',
    '76561198000000102',
  ]);
});

test('normalizePlayerMatchName and stripClanTagFromPlayerName handle whitespace and team tags', () => {
  assert.equal(normalizePlayerMatchName('  S1MPLE  '), 's1mple');
  assert.equal(stripClanTagFromPlayerName('[NAVI] s1mple'), 's1mple');
  assert.equal(stripClanTagFromPlayerName('(VIT) ZywOo'), 'zywoo');
  assert.equal(stripClanTagFromPlayerName('G2 | m0NESY'), 'm0nesy');
});

test('resolveRegisteredPlayerForLive matches primary ID, alternate SteamID64, and side-aware name fallback', () => {
  const index = buildPlayerLookupIndex(BASE_PLAYERS);

  // 1. Primary SteamID64 match
  const primaryRes = resolveRegisteredPlayerForLive(
    { steamId64: '76561198000000001', name: 'RandomAltName', teamSide: 'CT' },
    index,
    MATCH_CONFIG,
  );
  assert.equal(primaryRes?.method, 'PRIMARY_ID');
  assert.equal(primaryRes?.player.alias, 's1mple');

  // 2. Alternate SteamID64 match (smurf / secondary account)
  const altRes = resolveRegisteredPlayerForLive(
    { steamId64: '76561198000000102', name: 'PracticeAcc', teamSide: 'CT' },
    index,
    MATCH_CONFIG,
  );
  assert.equal(altRes?.method, 'ALT_ID');
  assert.equal(altRes?.player.steamId64, '76561198000000001');

  // 3. Name match with clan tag stripped when SteamID is an unlisted account
  const nameTagRes = resolveRegisteredPlayerForLive(
    { steamId64: '76561198999999999', name: 'VIT | zywoo', teamSide: 'T' },
    index,
    MATCH_CONFIG,
  );
  assert.equal(nameTagRes?.method, 'NAME_MATCH');
  assert.equal(nameTagRes?.player.steamId64, '76561198000000002');

  // 4. Same alias across opposing active teams picks the player on the matching live teamSide
  const ctNiko = resolveRegisteredPlayerForLive(
    { steamId64: '76561198999999998', name: 'NiKo', teamSide: 'CT' },
    index,
    MATCH_CONFIG,
  );
  assert.equal(ctNiko?.player.teamId, 'team-navi');

  const tNiko = resolveRegisteredPlayerForLive(
    { steamId64: '76561198999999997', name: 'NiKo', teamSide: 'T' },
    index,
    MATCH_CONFIG,
  );
  assert.equal(tNiko?.player.teamId, 'team-vit');

  // 5. Reject matching a known player solely by name when they belong to the opposing active team
  const wrongSideHit = resolveRegisteredPlayerForLive(
    { steamId64: '76561198999999996', name: 's1mple', teamSide: 'T' },
    index,
    MATCH_CONFIG,
  );
  assert.equal(wrongSideHit, null);

  // 6. Helper finds by primary or alternate ID
  assert.equal(
    findRegisteredPlayerByAnySteamId(BASE_PLAYERS, '76561198000000202')?.alias,
    'ZywOo',
  );
});

test('upsertPlayerWithNameMerge automatically merges a new player profile with the same name as an existing profile', () => {
  const existing: PlayerMetadata[] = [
    {
      steamId64: '76561198000000001',
      alias: 's1mple',
      realName: 'Oleksandr Kostyliev',
      teamId: 'team-navi',
      country: 'ua',
      countryCode: 'UA',
      role: 'AWPer',
      avatarUrl: 'https://cdn.example.com/s1mple.png',
      statKills: 20,
      statDeaths: 10,
      statHeadshots: 10,
      statDamage: 2000,
      statRoundsPlayed: 20,
      statAdr: 100,
      statKd: 2.0,
      statHsPercent: 50,
      statWeaponKills: { awp: 14, ak47: 6 },
    },
  ];

  // Another profile pops in with same name (different casing + spaces) and a second SteamID64
  const incoming: PlayerMetadata = {
    steamId64: '76561198000000999',
    alias: '  S1MPLE ',
    realName: 'S1MPLE',
    teamId: '',
    country: '',
    role: 'Rifler',
    vdoNinjaUrl: 'https://vdo.ninja/?view=s1mple_cam',
    statKills: 10,
    statDeaths: 5,
    statHeadshots: 5,
    statDamage: 1000,
    statRoundsPlayed: 10,
    statWeaponKills: { awp: 6, deagle: 4 },
  };

  const res = upsertPlayerWithNameMerge(existing, incoming);
  assert.equal(res.mergedWithExisting, true);
  assert.equal(res.nextPlayers.length, 1);

  const merged = res.nextPlayers[0];
  assert.equal(merged.steamId64, '76561198000000001');
  assert.deepEqual(merged.additionalSteamId64s, ['76561198000000999']);
  assert.equal(merged.alias, 's1mple');
  assert.equal(merged.realName, 'Oleksandr Kostyliev');
  assert.equal(merged.teamId, 'team-navi');
  assert.equal(merged.countryCode, 'UA');
  assert.equal(merged.role, 'AWPer');
  assert.equal(merged.avatarUrl, 'https://cdn.example.com/s1mple.png');
  assert.equal(merged.vdoNinjaUrl, 'https://vdo.ninja/?view=s1mple_cam');
  assert.equal(merged.statKills, 30);
  assert.equal(merged.statDeaths, 15);
  assert.equal(merged.statRoundsPlayed, 30);
  assert.equal(merged.statAdr, 100);
  assert.equal(merged.statKd, 2);
  assert.equal(merged.statHsPercent, 50);
  assert.equal(merged.signatureWeapon, 'awp');
  assert.deepEqual(merged.statWeaponKills, { awp: 20, ak47: 6, deagle: 4 });
});

test('upsertPlayerWithNameMerge merges two existing records when an edit renames one to match another', () => {
  const existing: PlayerMetadata[] = [
    {
      steamId64: '76561198000000010',
      alias: 'm0NESY',
      realName: 'Ilya Osipov',
      teamId: 'team-g2',
      country: 'ru',
      countryCode: 'RU',
      role: 'AWPer',
      avatarUrl: 'https://cdn.example.com/monesy.png',
    },
    {
      steamId64: '76561198000000020',
      alias: 'TempSub',
      realName: 'TempSub',
      teamId: 'team-g2',
      country: '',
      role: 'Rifler',
    },
  ];

  // Operator renames TempSub -> m0NESY
  const res = upsertPlayerWithNameMerge(
    existing,
    {
      ...existing[1],
      alias: 'm0NESY',
    },
    '76561198000000020',
  );
  assert.equal(res.mergedWithExisting, true);
  assert.equal(res.nextPlayers.length, 1);
  assert.deepEqual(res.removedSteamIds, ['76561198000000020']);
  assert.equal(res.nextPlayers[0].avatarUrl, 'https://cdn.example.com/monesy.png');
  assert.equal(res.nextPlayers[0].realName, 'Ilya Osipov');
  assert.equal(res.nextPlayers[0].role, 'AWPer');
  const allIds = getAllPlayerSteamId64s(res.nextPlayers[0]);
  assert.ok(allIds.includes('76561198000000010'));
  assert.ok(allIds.includes('76561198000000020'));
});

test('deduplicatePlayersByName and upsertPlayersBatchWithNameMerge collapse duplicate-name profiles and promote real SteamID64s', () => {
  const withPlaceholderAndDupes: PlayerMetadata[] = [
    {
      steamId64: 'placeholder-donk',
      alias: 'donk',
      realName: 'Danil Kryshkovets',
      teamId: 'team-spirit',
      country: 'ru',
      countryCode: 'RU',
      role: 'Entry Fragger',
    },
    {
      steamId64: '76561198111111111',
      alias: 'DONK',
      realName: 'DONK',
      teamId: '',
      country: '',
      role: 'Rifler',
      avatarUrl: 'https://cdn.example.com/donk.png',
    },
  ];

  const deduped = deduplicatePlayersByName(withPlaceholderAndDupes);
  assert.equal(deduped.length, 1);
  // Valid 17-digit SteamID64 promoted over placeholder ID
  assert.equal(deduped[0].steamId64, '76561198111111111');
  assert.equal(deduped[0].realName, 'Danil Kryshkovets');
  assert.equal(deduped[0].teamId, 'team-spirit');
  assert.equal(deduped[0].avatarUrl, 'https://cdn.example.com/donk.png');

  // Batch upsert adding another same-name alt account merges cleanly
  const batched = upsertPlayersBatchWithNameMerge(deduped, [
    {
      steamId64: '76561198222222222',
      alias: 'donk',
      realName: 'donk',
      teamId: '',
      country: '',
      role: 'Rifler',
    },
    {
      steamId64: '76561198333333333',
      alias: 'sh1ro',
      realName: 'Dmitry Sokolov',
      teamId: 'team-spirit',
      country: 'ru',
      countryCode: 'RU',
      role: 'AWPer',
    },
  ]);

  assert.equal(batched.length, 2);
  assert.equal(batched[0].steamId64, '76561198111111111');
  assert.deepEqual(batched[0].additionalSteamId64s, ['76561198222222222']);
  assert.equal(batched[1].alias, 'sh1ro');

  // Direct merge helper preserves curated fields while filling missing ones
  const mergedDirect = mergeDuplicatePlayerProfiles(batched[1], {
    steamId64: '76561198444444444',
    alias: 'SH1RO',
    realName: 'SH1RO',
    teamId: '',
    country: '',
    role: 'Rifler',
    avatarUrl: 'https://cdn.example.com/sh1ro.png',
  });
  assert.equal(mergedDirect.steamId64, '76561198333333333');
  assert.deepEqual(mergedDirect.additionalSteamId64s, ['76561198444444444']);
  assert.equal(mergedDirect.avatarUrl, 'https://cdn.example.com/sh1ro.png');
  assert.equal(mergedDirect.role, 'AWPer');
});
