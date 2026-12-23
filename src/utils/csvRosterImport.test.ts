import test from 'node:test';
import assert from 'node:assert/strict';
import type { PlayerMetadata, TeamMetadata } from '../types/stagex';
import {
  STAGEX_PLAYERS_CSV_HEADERS,
  STAGEX_ROSTER_CSV_HEADERS,
  STAGEX_TEAMS_CSV_HEADERS,
  buildNativeRosterCsvTemplate,
  buildPlayersCsvTemplate,
  buildTeamsCsvTemplate,
  exportPlayersToCsv,
  exportTeamsToCsv,
  parseAndPlanCsvRosterImport,
  parseCsvLogoTint,
  parseCsvMatrix,
  validateCsvSteamId64,
} from './csvRosterImport';

test('Batch #36: buildNativeRosterCsvTemplate emits exact unified header and valid sample team/player rows', () => {
  const csv = buildNativeRosterCsvTemplate();
  const matrix = parseCsvMatrix(csv);
  assert.ok(matrix.length >= 13);
  assert.deepEqual(matrix[0], [...STAGEX_ROSTER_CSV_HEADERS]);

  const result = parseAndPlanCsvRosterImport(csv, [], []);
  assert.equal(result.format, 'UNIFIED');
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.importedTeamsCount, 2);
  assert.equal(result.importedPlayersCount, 10);
  assert.equal(result.summaryText, '2 teams, 10 players imported');
  assert.equal(result.nextTeams[0].shortName, 'ALPH');
  assert.equal(result.nextTeams[0].logoColorMode, 'MONO_WHITE');
  assert.equal(result.nextTeams[1].shortName, 'BRVO');
  assert.equal(result.nextPlayers[0].steamId64, '76561198000000001');
  assert.equal(result.nextPlayers[9].steamId64, '76561198000000010');
});

test('Batch #36: validateCsvSteamId64 preserves 17-digit precision strings and rejects scientific notation rounding', () => {
  assert.deepEqual(validateCsvSteamId64('76561198012345678'), {
    ok: true,
    steamId64: '76561198012345678',
  });
  assert.deepEqual(validateCsvSteamId64('="76561198987654321"'), {
    ok: true,
    steamId64: '76561198987654321',
  });

  const sci = validateCsvSteamId64('7.65612E+16');
  assert.equal(sci.ok, false);
  if (!sci.ok) {
    assert.ok(sci.error.toLowerCase().includes('scientific'));
  }

  const shortId = validateCsvSteamId64('7656119800');
  assert.equal(shortId.ok, false);
});

test('Batch #36: parseAndPlanCsvRosterImport parses quoted fields, links players out-of-order, preserves existing IDs/stats, and orders slots 1-5', () => {
  const existingTeams: TeamMetadata[] = [
    {
      id: 'team-nip-existing',
      name: 'Old NIP Name',
      shortName: 'NIP',
      logoUrl: 'https://cdn.example.com/nip.png',
      primaryColor: '#38BDF8',
      country: 'se',
    },
  ];
  const existingPlayers: PlayerMetadata[] = [
    {
      steamId64: '76561198000000011',
      alias: 'OldAlias',
      realName: 'Fredrik Sterner',
      teamId: 'team-nip-existing',
      country: 'SE',
      role: 'AWPer',
      statAdr: 84.5,
    },
  ];

  // Put players BEFORE team row and use quoted team_name containing a comma + reversed slot order
  const csv = [
    'record_type,team_tag,team_name,accent_color,logo_url,logo_tint,player_alias,steamid64,slot',
    'player,NIP,,,,,r1nkle,76561198000000012,5',
    'player,NIP,,,,,REZ,76561198000000011,1',
    'team,NIP,"Ninjas in Pyjamas, ESL",#FFB800,,black,,,',
  ].join('\n');

  const res = parseAndPlanCsvRosterImport(csv, existingTeams, existingPlayers);
  assert.equal(res.errors.length, 0);
  assert.equal(res.importedTeamsCount, 1);
  assert.equal(res.importedPlayersCount, 2);
  assert.equal(res.summaryText, '1 team, 2 players imported');

  // Existing team ID and logoUrl preserved, name/color/tint updated
  assert.equal(res.nextTeams[0].id, 'team-nip-existing');
  assert.equal(res.nextTeams[0].name, 'Ninjas in Pyjamas, ESL');
  assert.equal(res.nextTeams[0].primaryColor, '#FFB800');
  assert.equal(res.nextTeams[0].logoColorMode, 'MONO_BLACK');
  assert.equal(res.nextTeams[0].logoUrl, 'https://cdn.example.com/nip.png');

  // Slot 1 REZ ordered before Slot 5 r1nkle, existing stats/realName preserved
  assert.equal(res.nextPlayers[0].alias, 'REZ');
  assert.equal(res.nextPlayers[0].realName, 'Fredrik Sterner');
  assert.equal(res.nextPlayers[0].statAdr, 84.5);
  assert.equal(res.nextPlayers[1].alias, 'r1nkle');
  assert.equal(res.nextPlayers[1].teamId, 'team-nip-existing');
});

test('Batch #36: supports standalone teams.csv and players.csv formats and flags rounded SteamID64 rows cleanly', () => {
  const teamsCsv = [
    'team_tag,team_name,accent_color,logo_url,logo_tint',
    'NAVI,Natus Vincere,#FFE314,https://cdn.example.com/navi.png,original',
  ].join('\n');
  const step1 = parseAndPlanCsvRosterImport(teamsCsv, [], []);
  assert.equal(step1.format, 'TEAMS_ONLY');
  assert.equal(step1.importedTeamsCount, 1);
  assert.equal(step1.nextTeams[0].shortName, 'NAVI');

  const playersCsv = [
    'team_tag,player_alias,steamid64,slot',
    'NAVI,b1t,76561198000000101,1',
    'NAVI,RoundedId,7.65612E+16,2',
  ].join('\n');
  const step2 = parseAndPlanCsvRosterImport(playersCsv, step1.nextTeams, step1.nextPlayers);
  assert.equal(step2.format, 'PLAYERS_ONLY');
  assert.equal(step2.importedPlayersCount, 1);
  assert.equal(step2.errors.length, 1);
  assert.equal(step2.nextPlayers[0].teamId, step1.nextTeams[0].id);
  assert.equal(parseCsvLogoTint('WHITE'), 'MONO_WHITE');
  assert.equal(parseCsvLogoTint('black'), 'MONO_BLACK');
  assert.equal(parseCsvLogoTint(''), 'ORIGINAL');
});

test('Batch #41: CSV import imports player avatar_url cleanly and rejects blob: avatar URLs with warning', () => {
  const csv = [
    'record_type,team_tag,team_name,accent_color,logo_url,logo_tint,player_alias,steamid64,slot,avatar_url',
    'team,G2,G2 Esports,#FF2A2A,,white,,,,',
    'player,G2,,,,,m0NESY,76561198000000301,1,https://cdn.example.com/monesy.png',
    'player,G2,,,,,NiKo,76561198000000302,2,blob:https://app.example/deadbeef',
  ].join('\n');

  const res = parseAndPlanCsvRosterImport(csv, [], []);
  assert.equal(res.errors.length, 0);
  assert.equal(res.importedPlayersCount, 2);
  assert.equal(res.nextPlayers[0].alias, 'm0NESY');
  assert.equal(res.nextPlayers[0].avatarUrl, 'https://cdn.example.com/monesy.png');
  assert.equal(res.nextPlayers[1].alias, 'NiKo');
  assert.equal(res.nextPlayers[1].avatarUrl, undefined);
  assert.ok(res.warnings.some((w) => w.includes('blob:')));
});

test('Separated Teams CSV and Players CSV templates, exports, and mode-scoped imports stay cleanly isolated', () => {
  const teamsCsv = buildTeamsCsvTemplate();
  const teamsMatrix = parseCsvMatrix(teamsCsv);
  assert.deepEqual(teamsMatrix[0], [...STAGEX_TEAMS_CSV_HEADERS]);

  const teamImport = parseAndPlanCsvRosterImport(teamsCsv, [], [], 'teams');
  assert.equal(teamImport.format, 'TEAMS_ONLY');
  assert.deepEqual(teamImport.errors, []);
  assert.equal(teamImport.importedTeamsCount, 2);
  assert.equal(teamImport.importedPlayersCount, 0);
  assert.equal(teamImport.summaryText, '2 teams imported');
  assert.equal(teamImport.nextTeams[0].displayShortName, 'ALPHA');
  assert.equal(teamImport.nextTeams[0].country, 'eu');

  const playersCsv = buildPlayersCsvTemplate();
  const playersMatrix = parseCsvMatrix(playersCsv);
  assert.deepEqual(playersMatrix[0], [...STAGEX_PLAYERS_CSV_HEADERS]);

  const playerImport = parseAndPlanCsvRosterImport(
    playersCsv,
    teamImport.nextTeams,
    [],
    'players',
  );
  assert.equal(playerImport.format, 'PLAYERS_ONLY');
  assert.deepEqual(playerImport.errors, []);
  assert.equal(playerImport.importedTeamsCount, 0);
  assert.equal(playerImport.importedPlayersCount, 10);
  assert.equal(playerImport.summaryText, '10 players imported');
  assert.equal(playerImport.nextPlayers[0].alias, 'Kestrel');
  assert.equal(playerImport.nextPlayers[0].realName, 'Alex Kestrel');
  assert.equal(playerImport.nextPlayers[0].countryCode, 'FR');
  assert.equal(playerImport.nextPlayers[0].role, 'AWPer');
  assert.equal(playerImport.nextPlayers[0].teamId, teamImport.nextTeams[0].id);

  // Cross-tab mismatch rejected cleanly without mutating state
  const wrongInTeams = parseAndPlanCsvRosterImport(playersCsv, teamImport.nextTeams, [], 'teams');
  assert.equal(wrongInTeams.format, 'INVALID');
  assert.equal(wrongInTeams.importedTeamsCount, 0);
  assert.equal(wrongInTeams.importedPlayersCount, 0);
  assert.ok(wrongInTeams.errors[0].includes('Players CSV'));

  const wrongInPlayers = parseAndPlanCsvRosterImport(teamsCsv, teamImport.nextTeams, [], 'players');
  assert.equal(wrongInPlayers.format, 'INVALID');
  assert.equal(wrongInPlayers.importedTeamsCount, 0);
  assert.equal(wrongInPlayers.importedPlayersCount, 0);
  assert.ok(wrongInPlayers.errors[0].includes('Teams CSV'));

  // Round-trip export for teams and players
  const exportedTeams = exportTeamsToCsv(teamImport.nextTeams);
  const reimportedTeams = parseAndPlanCsvRosterImport(exportedTeams, [], [], 'teams');
  assert.equal(reimportedTeams.importedTeamsCount, 2);
  assert.equal(reimportedTeams.nextTeams[1].shortName, 'BRVO');

  const exportedPlayers = exportPlayersToCsv(playerImport.nextPlayers, teamImport.nextTeams);
  const reimportedPlayers = parseAndPlanCsvRosterImport(
    exportedPlayers,
    reimportedTeams.nextTeams,
    [],
    'players',
  );
  assert.equal(reimportedPlayers.importedPlayersCount, 10);
  assert.equal(reimportedPlayers.nextPlayers[9].alias, 'Echo');
});

test('CSV import merges same-name player row with existing profile and preserves both SteamID64s', () => {
  const existingTeams: TeamMetadata[] = [
    {
      id: 'team-navi',
      name: 'Natus Vincere',
      shortName: 'NAVI',
      logoUrl: '',
      primaryColor: '#FFE314',
      country: 'ua',
    },
  ];
  const existingPlayers: PlayerMetadata[] = [
    {
      steamId64: '76561198000000501',
      alias: 'b1t',
      realName: 'Valeriy Vakhovskiy',
      teamId: 'team-navi',
      country: 'ua',
      countryCode: 'UA',
      role: 'Anchor',
      avatarUrl: 'https://cdn.example.com/b1t.png',
      statAdr: 86.4,
    },
  ];

  const csv = [
    'team_tag,player_alias,steamid64,slot',
    'NAVI,B1T,76561198000000902,1',
  ].join('\n');

  const res = parseAndPlanCsvRosterImport(csv, existingTeams, existingPlayers, 'players');
  assert.equal(res.errors.length, 0);
  assert.equal(res.nextPlayers.length, 1);
  assert.equal(res.nextPlayers[0].steamId64, '76561198000000501');
  assert.deepEqual(res.nextPlayers[0].additionalSteamId64s, ['76561198000000902']);
  assert.equal(res.nextPlayers[0].avatarUrl, 'https://cdn.example.com/b1t.png');
  assert.equal(res.nextPlayers[0].statAdr, 86.4);
});


