import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLAYER_CT_SUBROLES,
  PLAYER_MAIN_ROLES,
  PLAYER_ROLE_GROUPS,
  PLAYER_T_SUBROLES,
  formatPlayerRoleDisplay,
  formatPlayerRolesSummary,
  normalizeCtSideSubrole,
  normalizePlayerRole,
  normalizeTSideSubrole,
} from './playerRoles';
import { parseAndPlanCsvRosterImport } from './csvRosterImport';
import { normalizeImportedTournamentDb } from './stagexLogic';

test('Player role catalog exposes exact 5 main roles, 4 T-side subroles, and 4 CT-side subroles', () => {
  assert.deepEqual(PLAYER_MAIN_ROLES, [
    'Entry Fragger',
    'Anchor',
    'Lurker',
    'IGL',
    'AWPer',
  ]);
  assert.deepEqual(PLAYER_T_SUBROLES, [
    'Space Creator',
    'Star Rifler',
    'Trader',
    'Support (Util Thrower)',
  ]);
  assert.deepEqual(PLAYER_CT_SUBROLES, [
    'Rotator',
    'Aggressive Rifler',
    'Secondary AWPer',
    'Closer',
  ]);
  assert.equal(PLAYER_ROLE_GROUPS.length, 3);
});

test('Role & subrole normalizers parse main roles, T/CT subroles, and legacy aliases cleanly', () => {
  assert.equal(normalizePlayerRole('entry fragger'), 'Entry Fragger');
  assert.equal(normalizePlayerRole('Entry'), 'Entry Fragger');
  assert.equal(normalizePlayerRole('anchor'), 'Anchor');
  assert.equal(normalizePlayerRole('lurker'), 'Lurker');
  assert.equal(normalizePlayerRole('igl'), 'IGL');
  assert.equal(normalizePlayerRole('awper'), 'AWPer');

  assert.equal(normalizePlayerRole('space creator'), 'Space Creator');
  assert.equal(normalizePlayerRole('star rifler'), 'Star Rifler');
  assert.equal(normalizePlayerRole('trader'), 'Trader');
  assert.equal(normalizePlayerRole('support (util thrower)'), 'Support (Util Thrower)');
  assert.equal(normalizePlayerRole('support'), 'Support (Util Thrower)');

  assert.equal(normalizePlayerRole('rotator'), 'Rotator');
  assert.equal(normalizePlayerRole('aggressive rifler'), 'Aggressive Rifler');
  assert.equal(normalizePlayerRole('secondary awper'), 'Secondary AWPer');
  assert.equal(normalizePlayerRole('closer'), 'Closer');

  assert.equal(normalizeTSideSubrole('Space Creator'), 'Space Creator');
  assert.equal(normalizeTSideSubrole('util thrower'), 'Support (Util Thrower)');
  assert.equal(normalizeTSideSubrole('Rotator'), undefined);

  assert.equal(normalizeCtSideSubrole('Secondary AWPer'), 'Secondary AWPer');
  assert.equal(normalizeCtSideSubrole('closer'), 'Closer');
  assert.equal(normalizeCtSideSubrole('Trader'), undefined);

  assert.equal(formatPlayerRoleDisplay('Entry'), 'Entry Fragger');
  assert.equal(
    formatPlayerRolesSummary({
      role: 'IGL',
      tSubrole: 'Support (Util Thrower)',
      ctSubrole: 'Rotator',
    }),
    'IGL · T: Support (Util Thrower) · CT: Rotator',
  );
});

test('Tournament JSON import and CSV roster import preserve primary roles and T/CT subroles', () => {
  const normalizedDb = normalizeImportedTournamentDb({
    players: [
      {
        steamId64: '76561198000000101',
        alias: 'donk',
        realName: 'Danil',
        teamId: 'team-a',
        country: 'ru',
        role: 'Entry Fragger',
        tSubrole: 'Space Creator',
        ctSubrole: 'Aggressive Rifler',
      },
      {
        steamId64: '76561198000000102',
        alias: 'karrigan',
        realName: 'Finn',
        teamId: 'team-a',
        country: 'dk',
        role: 'IGL',
        t_subrole: 'Support (Util Thrower)',
        ct_subrole: 'Rotator',
      },
    ],
  });

  assert.ok(normalizedDb);
  assert.equal(normalizedDb.players[0].role, 'Entry Fragger');
  assert.equal(normalizedDb.players[0].tSubrole, 'Space Creator');
  assert.equal(normalizedDb.players[0].ctSubrole, 'Aggressive Rifler');
  assert.equal(normalizedDb.players[1].role, 'IGL');
  assert.equal(normalizedDb.players[1].tSubrole, 'Support (Util Thrower)');
  assert.equal(normalizedDb.players[1].ctSubrole, 'Rotator');

  const csv = [
    'team_tag,player_alias,steamid64,slot,avatar_url,role,t_subrole,ct_subrole',
    'ALPH,b1t,76561198000000201,1,,Anchor,Trader,Closer',
    'ALPH,m0NESY,76561198000000202,2,,AWPer,Star Rifler,Secondary AWPer',
  ].join('\n');

  const csvRes = parseAndPlanCsvRosterImport(csv, [], []);
  assert.equal(csvRes.errors.length, 0);
  assert.equal(csvRes.nextPlayers.length, 2);
  assert.equal(csvRes.nextPlayers[0].role, 'Anchor');
  assert.equal(csvRes.nextPlayers[0].tSubrole, 'Trader');
  assert.equal(csvRes.nextPlayers[0].ctSubrole, 'Closer');
  assert.equal(csvRes.nextPlayers[1].role, 'AWPer');
  assert.equal(csvRes.nextPlayers[1].tSubrole, 'Star Rifler');
  assert.equal(csvRes.nextPlayers[1].ctSubrole, 'Secondary AWPer');
});
