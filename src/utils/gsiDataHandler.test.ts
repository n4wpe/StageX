import test from 'node:test';
import assert from 'node:assert/strict';
import type { MatchConfig, PlayerMetadata, RawCs2GsiPayload, TeamMetadata } from '../types/stagex';
import { createInitialLiveTelemetry } from './defaultData';
import {
  createInitialAutoSideSwapTracker,
  detectZeroIndexedObserverSlots,
  evaluateAutoSideSwap,
  inferLeftSideFromObserverSlots,
  parseRawGsiPayload,
  resolveCanonicalObserverSlot,
} from './stagexLogic';
import { resolveSpecPlayerSlot } from './smartObserverEngine';
import {
  advanceRoundDamageTracker,
  buildNormalizedHudState,
  createInitialRoundDamageTracker,
  getCanonicalSlotWeight,
  parseGrenadesDictionary,
  parseVector3,
} from './gsiDataHandler';

const TEAMS: TeamMetadata[] = [
  { id: 'team-furia', name: 'FURIA', shortName: 'FUR', logoUrl: '', primaryColor: '#00D2FF', country: 'BR' },
  { id: 'team-ironfive', name: 'IRONFIVE', shortName: 'IRN', logoUrl: '', primaryColor: '#FFB800', country: 'RU' },
];

const PLAYERS_META: PlayerMetadata[] = [
  { steamId64: '76561198000000001', alias: 'YEKINDAR', realName: 'Mareks', teamId: 'team-furia', country: 'LV', role: 'Entry' },
  { steamId64: '76561198000000002', alias: 'molodoy', realName: 'Danil', teamId: 'team-furia', country: 'KZ', role: 'AWPer' },
  { steamId64: '76561198000000003', alias: 'yuurih', realName: 'Yuri', teamId: 'team-furia', country: 'BR', role: 'Rifler' },
  { steamId64: '76561198000000004', alias: 'FalleN', realName: 'Gabriel', teamId: 'team-furia', country: 'BR', role: 'IGL' },
  { steamId64: '76561198000000005', alias: 'KSCERATO', realName: 'Kaike', teamId: 'team-furia', country: 'BR', role: 'Lurker' },
  { steamId64: '76561198000000006', alias: 'zont1x', realName: 'Myroslav', teamId: 'team-ironfive', country: 'UA', role: 'Lurker' },
  { steamId64: '76561198000000007', alias: 'magixx', realName: 'Boris', teamId: 'team-ironfive', country: 'RU', role: 'Rifler' },
  { steamId64: '76561198000000008', alias: 'tN1R', realName: 'Andrey', teamId: 'team-ironfive', country: 'BY', role: 'Entry' },
  { steamId64: '76561198000000009', alias: 'sh1ro', realName: 'Dmitry', teamId: 'team-ironfive', country: 'RU', role: 'AWPer' },
  { steamId64: '76561198000000010', alias: 'donk', realName: 'Danil', teamId: 'team-ironfive', country: 'RU', role: 'Entry' },
];

const MATCH_CONFIG: MatchConfig = {
  teamAId: 'team-furia',
  teamBId: 'team-ironfive',
  teamASide: 'CT',
  seriesFormat: 'BO3',
  teamASeriesScore: 0,
  teamBSeriesScore: 0,
  currentMapName: 'de_ancient',
  vetoSteps: [],
};

test('getCanonicalSlotWeight maps observer_slot 0 to 10 (rightmost slot after 9) and 1..9 directly', () => {
  assert.equal(getCanonicalSlotWeight(0), 10);
  assert.equal(getCanonicalSlotWeight(1), 1);
  assert.equal(getCanonicalSlotWeight(5), 5);
  assert.equal(getCanonicalSlotWeight(9), 9);
  assert.equal(getCanonicalSlotWeight(10), 10);
});

test('buildNormalizedHudState orders slots strictly 1-2-3-4-5 and 6-7-8-9-0 with exact casing and spectated sync', () => {
  const prev = createInitialLiveTelemetry('de_ancient');
  const rawPayload: RawCs2GsiPayload = {
    map: {
      name: 'de_ancient',
      phase: 'live',
      round: 5,
      team_ct: { score: 3 },
      team_t: { score: 2 },
    },
    round: {
      phase: 'live',
      bomb: 'planting',
    },
    player: {
      steamid: '76561198000000010',
      name: 'donk',
      observer_slot: 0,
      team: 'T',
    },
    bomb: {
      state: 'planting',
      player: '76561198000000006',
      site: 'A',
    },
    allplayers: {
      // Intentionally scrambled order, with observer_slot 0 for donk
      '76561198000000010': { name: 'donk', observer_slot: 0, team: 'T', state: { health: 88, armor: 100, helmet: true, money: 4100 } },
      '76561198000000003': { name: 'yuurih', observer_slot: 3, team: 'CT', state: { health: 67, armor: 100, helmet: true, money: 3200 } },
      '76561198000000006': { name: 'zont1x', observer_slot: 6, team: 'T', state: { health: 100, armor: 100, helmet: true, money: 3900 } },
      '76561198000000001': { name: 'YEKINDAR', observer_slot: 1, team: 'CT', state: { health: 100, armor: 100, helmet: true, money: 4750 } },
      '76561198000000008': { name: 'tN1R', observer_slot: 8, team: 'T', state: { health: 0, armor: 0, helmet: false, money: 1950, round_totaldmg: 142 } },
      '76561198000000005': { name: 'KSCERATO', observer_slot: 5, team: 'CT', state: { health: 100, armor: 100, helmet: true, money: 5100 } },
      '76561198000000009': { name: 'sh1ro', observer_slot: 9, team: 'T', state: { health: 100, armor: 100, helmet: true, money: 6400 } },
      '76561198000000002': { name: 'molodoy', observer_slot: 2, team: 'CT', state: { health: 100, armor: 100, helmet: true, money: 4000 } },
      '76561198000000007': { name: 'magixx', observer_slot: 7, team: 'T', state: { health: 74, armor: 100, helmet: false, money: 2800 } },
      '76561198000000004': { name: 'FalleN', observer_slot: 4, team: 'CT', state: { health: 42, armor: 80, helmet: true, money: 2900 } },
    },
  };

  const live = parseRawGsiPayload(rawPayload, prev, 10_000);
  const hud = buildNormalizedHudState(live, TEAMS, PLAYERS_META, MATCH_CONFIG);

  assert.deepEqual(
    hud.teamA.players.map((p) => p.hotkeyLabel),
    ['1', '2', '3', '4', '5'],
  );
  assert.deepEqual(
    hud.teamB.players.map((p) => p.hotkeyLabel),
    ['6', '7', '8', '9', '0'],
  );
  assert.deepEqual(
    hud.players1To10.map((p) => `${p.canonicalSlot} - ${p.alias}`),
    [
      '1 - YEKINDAR',
      '2 - molodoy',
      '3 - yuurih',
      '4 - FalleN',
      '5 - KSCERATO',
      '6 - zont1x',
      '7 - magixx',
      '8 - tN1R',
      '9 - sh1ro',
      '10 - donk',
    ],
  );

  assert.equal(hud.focusedPlayer?.steamId64, '76561198000000010');
  assert.equal(hud.focusedPlayer?.alias, 'donk');
  assert.equal(hud.players1To10.filter((p) => p.isSpectated).length, 1);
  assert.equal(hud.players1To10[9].isSpectated, true);

  assert.equal(hud.c4.state, 'planting');
  assert.equal(hud.c4.playerAlias, 'zont1x');
  assert.equal(hud.c4.site, 'A');

  const tn1r = hud.players1To10[7];
  assert.equal(tn1r.roundDamageDealt, 142);
});

test('buildNormalizedHudState recovers cleanly from 0-indexed GSI shift (0..4 and 5..9) and duplicate slots', () => {
  const prev = createInitialLiveTelemetry('de_mirage');
  const shiftedPayload: RawCs2GsiPayload = {
    map: { name: 'de_mirage', phase: 'live', round: 1, team_ct: { score: 0 }, team_t: { score: 0 } },
    round: { phase: 'live' },
    allplayers: {
      '76561198000000001': { name: 'YEKINDAR', observer_slot: 0, team: 'CT', state: { health: 100 } },
      '76561198000000002': { name: 'molodoy', observer_slot: 1, team: 'CT', state: { health: 100 } },
      '76561198000000003': { name: 'yuurih', observer_slot: 2, team: 'CT', state: { health: 100 } },
      '76561198000000004': { name: 'FalleN', observer_slot: 3, team: 'CT', state: { health: 100 } },
      '76561198000000005': { name: 'KSCERATO', observer_slot: 4, team: 'CT', state: { health: 100 } },
      '76561198000000006': { name: 'zont1x', observer_slot: 5, team: 'T', state: { health: 100 } },
      '76561198000000007': { name: 'magixx', observer_slot: 6, team: 'T', state: { health: 100 } },
      '76561198000000008': { name: 'tN1R', observer_slot: 7, team: 'T', state: { health: 100 } },
      '76561198000000009': { name: 'sh1ro', observer_slot: 8, team: 'T', state: { health: 100 } },
      '76561198000000010': { name: 'donk', observer_slot: 9, team: 'T', state: { health: 100 } },
    },
  };

  const live = parseRawGsiPayload(shiftedPayload, prev, 20_000);
  const hud = buildNormalizedHudState(live, TEAMS, PLAYERS_META, MATCH_CONFIG);

  // YEKINDAR (raw slot 0 paired with 1..4) must be slot 1, NOT slot 10!
  assert.deepEqual(
    hud.players1To10.map((p) => `${p.canonicalSlot}:${p.hotkeyLabel}:${p.alias}`),
    [
      '1:1:YEKINDAR',
      '2:2:molodoy',
      '3:3:yuurih',
      '4:4:FalleN',
      '5:5:KSCERATO',
      '6:6:zont1x',
      '7:7:magixx',
      '8:8:tN1R',
      '9:9:sh1ro',
      '10:0:donk',
    ],
  );
});

test('RoundDamageTracker computes accurate per-round damage dealt even when round_totaldmg is absent', () => {
  const base = createInitialLiveTelemetry('de_ancient');
  const r1Start = {
    ...base,
    map: { ...base.map, round: 1 },
    round: { ...base.round, phase: 'freezetime' as const },
    players: [
      {
        steamId64: '76561198000000001',
        name: 'YEKINDAR',
        observerSlot: 1,
        rawObserverSlot: 1,
        teamSide: 'CT' as const,
        hp: 100,
        armor: 100,
        helmet: true,
        money: 800,
        kills: 0,
        deaths: 0,
        assists: 0,
        damage: 500,
        adr: 0,
        hsPercent: 0,
        activeWeapon: 'weapon_usp_silencer',
        ammoClip: 12,
        ammoReserve: 24,
        weapons: ['weapon_usp_silencer'],
        utility: [],
        hasDefuseKit: false,
        hasBomb: false,
        isAlive: true,
        flashed: 0,
      },
    ],
  };

  let tracker = createInitialRoundDamageTracker();
  tracker = advanceRoundDamageTracker(tracker, r1Start, r1Start);

  const r1Mid = {
    ...r1Start,
    round: { ...r1Start.round, phase: 'live' as const },
    players: r1Start.players.map((p, i) => (i === 0 ? { ...p, damage: 685, hp: 0, isAlive: false } : p)),
  };
  tracker = advanceRoundDamageTracker(tracker, r1Start, r1Mid);

  const hud = buildNormalizedHudState(r1Mid, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(hud.players1To10[0].roundDamageDealt, 185);
});

test('parseVector3 parses comma-separated CS2 GSI strings and {x,y,z} objects cleanly', () => {
  assert.deepEqual(parseVector3('-1240.50, 412.18, 64.03'), { x: -1240.5, y: 412.18, z: 64.03 });
  assert.deepEqual(parseVector3('0.80 -0.60 0.00'), { x: 0.8, y: -0.6, z: 0 });
  assert.deepEqual(parseVector3({ x: 100, y: -250, z: 32 }), { x: 100, y: -250, z: 32 });
  assert.deepEqual(parseVector3([10, 20, 30]), { x: 10, y: 20, z: 30 });
  assert.equal(parseVector3(undefined), null);
  assert.equal(parseVector3(''), null);
  assert.equal(parseVector3('invalid, vector'), null);
});

test('parseGrenadesDictionary converts raw.grenades dict into typed LiveGrenadeState array', () => {
  const grenades = parseGrenadesDictionary({
    '101': { type: 'smoke', position: '-400.0, 200.0, 16.0', effecttime: '8.5' },
    '102': { type: 'smoke', position: '-200.0, 100.0, 16.0', effecttime: '0.0' },
    '103': {
      type: 'inferno',
      flames: {
        '0': '-100.0, 50.0, 10.0',
        '1': '-80.0, 60.0, 10.0',
      },
    },
  });
  assert.equal(grenades.length, 2);
  assert.equal(grenades[0].type, 'smoke');
  assert.deepEqual(grenades[0].position, { x: -400, y: 200, z: 16 });
  assert.equal(grenades[1].type, 'inferno');
  assert.equal(grenades[1].flames?.length, 2);
});

test('Tier-1 CS2 Halftime Side-Switch keeps Team A Left (1..5) and Team B Right (6..0) while ctTeam/tTeam follow swapped sides', () => {
  const prev = createInitialLiveTelemetry('de_ancient');
  const secondHalfPayload: RawCs2GsiPayload = {
    map: { name: 'de_ancient', phase: 'live', round: 13, team_ct: { score: 7 }, team_t: { score: 6 } },
    round: { phase: 'live' },
    allplayers: {
      // FURIA (Team A) is now on T side; IRONFIVE (Team B) is now on CT side
      '76561198000000001': { name: 'YEKINDAR', observer_slot: 6, team: 'T', state: { health: 100 } },
      '76561198000000002': { name: 'molodoy', observer_slot: 7, team: 'T', state: { health: 100 } },
      '76561198000000003': { name: 'yuurih', observer_slot: 8, team: 'T', state: { health: 100 } },
      '76561198000000004': { name: 'FalleN', observer_slot: 9, team: 'T', state: { health: 100 } },
      '76561198000000005': { name: 'KSCERATO', observer_slot: 0, team: 'T', state: { health: 100 } },
      '76561198000000006': { name: 'zont1x', observer_slot: 1, team: 'CT', state: { health: 100 } },
      '76561198000000007': { name: 'magixx', observer_slot: 2, team: 'CT', state: { health: 100 } },
      '76561198000000008': { name: 'tN1R', observer_slot: 3, team: 'CT', state: { health: 100 } },
      '76561198000000009': { name: 'sh1ro', observer_slot: 4, team: 'CT', state: { health: 100 } },
      '76561198000000010': { name: 'donk', observer_slot: 5, team: 'CT', state: { health: 100 } },
    },
  };

  const live = parseRawGsiPayload(secondHalfPayload, prev, 30_000);
  const halftimeMatchConfig: MatchConfig = {
    ...MATCH_CONFIG,
    teamASide: 'T',
  };
  const hud = buildNormalizedHudState(live, TEAMS, PLAYERS_META, halftimeMatchConfig);

  // Left (Team A) stays anchored on FURIA (now T, score 6) and preserves its real CS2 OB keys 6..0
  assert.equal(hud.teamA.meta.name, 'FURIA');
  assert.equal(hud.teamA.side, 'T');
  assert.equal(hud.teamA.roundScore, 6);
  assert.deepEqual(
    hud.teamA.players.map((p) => p.hotkeyLabel),
    ['6', '7', '8', '9', '0'],
  );
  assert.deepEqual(
    hud.teamA.players.map((p) => p.teamSide),
    ['T', 'T', 'T', 'T', 'T'],
  );

  // Right (Team B) stays anchored on IRONFIVE (now CT, score 7) and preserves its real CS2 OB keys 1..5
  assert.equal(hud.teamB.meta.name, 'IRONFIVE');
  assert.equal(hud.teamB.side, 'CT');
  assert.equal(hud.teamB.roundScore, 7);
  assert.deepEqual(
    hud.teamB.players.map((p) => p.hotkeyLabel),
    ['1', '2', '3', '4', '5'],
  );
  assert.deepEqual(
    hud.teamB.players.map((p) => p.teamSide),
    ['CT', 'CT', 'CT', 'CT', 'CT'],
  );

  // ctTeam / tTeam aliases reflect live CT/T assignments, while leftTeam/rightTeam honor hudTeamOrder
  assert.equal(hud.ctTeam.meta.name, 'IRONFIVE');
  assert.equal(hud.ctTeam.side, 'CT');
  assert.equal(hud.tTeam.meta.name, 'FURIA');
  assert.equal(hud.tTeam.side, 'T');
  assert.equal(hud.leftTeam.meta.name, 'FURIA');
  assert.equal(hud.rightTeam.meta.name, 'IRONFIVE');

  // CT_LEFT mode puts CT team on Left and T team on Right with real CS2 OB hotkeys intact
  const hudCtLeft = buildNormalizedHudState(live, TEAMS, PLAYERS_META, {
    ...halftimeMatchConfig,
    hudTeamOrder: 'CT_LEFT',
  });
  assert.equal(hudCtLeft.leftTeam.side, 'CT');
  assert.equal(hudCtLeft.leftTeam.meta.name, 'IRONFIVE');
  assert.deepEqual(
    hudCtLeft.leftTeam.players.map((p) => p.hotkeyLabel),
    ['1', '2', '3', '4', '5'],
  );
  assert.equal(hudCtLeft.rightTeam.side, 'T');
  assert.equal(hudCtLeft.rightTeam.meta.name, 'FURIA');
  assert.deepEqual(
    hudCtLeft.rightTeam.players.map((p) => p.hotkeyLabel),
    ['6', '7', '8', '9', '0'],
  );

  // T_LEFT mode puts T team on Left and CT team on Right with real CS2 OB hotkeys intact
  const hudTLeft = buildNormalizedHudState(live, TEAMS, PLAYERS_META, {
    ...halftimeMatchConfig,
    hudTeamOrder: 'T_LEFT',
  });
  assert.equal(hudTLeft.leftTeam.side, 'T');
  assert.equal(hudTLeft.leftTeam.meta.name, 'FURIA');
  assert.deepEqual(
    hudTLeft.leftTeam.players.map((p) => p.hotkeyLabel),
    ['6', '7', '8', '9', '0'],
  );
  assert.equal(hudTLeft.rightTeam.side, 'CT');
  assert.equal(hudTLeft.rightTeam.meta.name, 'IRONFIVE');
  assert.deepEqual(
    hudTLeft.rightTeam.players.map((p) => p.hotkeyLabel),
    ['1', '2', '3', '4', '5'],
  );
});

test('advanceRoundDamageTracker increments shotFiredNonce when alive player ammoClip decreases', () => {
  const base = createInitialLiveTelemetry('de_ancient');
  const tick1 = {
    ...base,
    map: { ...base.map, phase: 'live' as const, round: 2 },
    round: { ...base.round, phase: 'live' as const },
    players: [
      {
        steamId64: '76561198000000001',
        name: 'YEKINDAR',
        observerSlot: 1,
        rawObserverSlot: 1,
        teamSide: 'CT' as const,
        hp: 100,
        armor: 100,
        helmet: true,
        money: 4000,
        kills: 0,
        deaths: 0,
        assists: 0,
        damage: 0,
        adr: 0,
        hsPercent: 0,
        activeWeapon: 'weapon_m4a1_silencer',
        ammoClip: 20,
        ammoReserve: 80,
        weapons: ['weapon_m4a1_silencer'],
        utility: [],
        hasDefuseKit: true,
        hasBomb: false,
        isAlive: true,
        flashed: 0,
      },
    ],
  };

  let tracker = createInitialRoundDamageTracker();
  tracker = advanceRoundDamageTracker(tracker, tick1, tick1);

  const tick2 = {
    ...tick1,
    players: tick1.players.map((p) => ({ ...p, ammoClip: 19 })),
  };
  tracker = advanceRoundDamageTracker(tracker, tick1, tick2);

  const hud = buildNormalizedHudState(tick2, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(hud.players1To10[0].shotFiredNonce, 1);
});

test('advanceRoundDamageTracker tracks freezetime roundSpent and preserves prevRoundDamage / prevRoundKills for Round X-1', () => {
  const base = createInitialLiveTelemetry('de_mirage');
  const makePlayer = (money: number, kills: number, damage: number) => ({
    steamId64: '76561198000000001',
    name: 'YEKINDAR',
    observerSlot: 1,
    rawObserverSlot: 1,
    teamSide: 'CT' as const,
    hp: 100,
    armor: 100,
    helmet: true,
    money,
    kills,
    deaths: 0,
    assists: 0,
    damage,
    adr: damage,
    hsPercent: 50,
    activeWeapon: 'weapon_usp_silencer',
    ammoClip: 12,
    ammoReserve: 24,
    weapons: ['weapon_usp_silencer'],
    utility: [],
    hasDefuseKit: false,
    hasBomb: false,
    isAlive: true,
    flashed: 0,
  });

  // Round 1 Freezetime start ($800 -> spends $650 down to $150)
  const r1FreezeStart = {
    ...base,
    map: { ...base.map, phase: 'live' as const, round: 0, ctScore: 0, tScore: 0 },
    round: { ...base.round, phase: 'freezetime' as const },
    players: [makePlayer(800, 0, 0)],
  };
  let tracker = createInitialRoundDamageTracker();
  tracker = advanceRoundDamageTracker(tracker, r1FreezeStart, r1FreezeStart);

  const r1FreezeBuy = {
    ...r1FreezeStart,
    players: [makePlayer(150, 0, 0)],
  };
  tracker = advanceRoundDamageTracker(tracker, r1FreezeStart, r1FreezeBuy);
  const freezeHud = buildNormalizedHudState(r1FreezeBuy, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(freezeHud.players1To10[0].roundSpent, 650);

  // Round 1 Live combat (2 kills, 214 damage) -> Over -> Round 2 Freezetime
  const r1Live = {
    ...r1FreezeBuy,
    round: { ...base.round, phase: 'live' as const },
    players: [makePlayer(750, 2, 214)],
  };
  tracker = advanceRoundDamageTracker(tracker, r1FreezeBuy, r1Live);

  const r1Over = {
    ...r1Live,
    map: { ...r1Live.map, ctScore: 1 },
    round: { ...base.round, phase: 'over' as const, winTeam: 'CT' as const },
    players: [makePlayer(3400, 2, 214)],
  };
  tracker = advanceRoundDamageTracker(tracker, r1Live, r1Over);

  const r2Freeze = {
    ...r1Over,
    map: { ...r1Over.map, round: 1 },
    round: { ...base.round, phase: 'freezetime' as const, winTeam: null },
    players: [makePlayer(3400, 2, 214)],
  };
  tracker = advanceRoundDamageTracker(tracker, r1Over, r2Freeze);

  const r2FreezeHud = buildNormalizedHudState(r2Freeze, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(r2FreezeHud.players1To10[0].prevRoundDamage, 214);
  assert.equal(r2FreezeHud.players1To10[0].prevRoundKills, 2);
});

test('Batch #11: buildNormalizedHudState exposes roundKills from explicit GSI round_kills or live baseline delta and resets in freezetime', () => {
  const base = createInitialLiveTelemetry('de_mirage');
  const makePlayer = (kills: number, roundKills?: number) => ({
    steamId64: '76561198000000001',
    name: 'Perfecto',
    observerSlot: 1,
    rawObserverSlot: 1,
    teamSide: 'CT' as const,
    hp: 100,
    armor: 100,
    helmet: true,
    money: 300,
    kills,
    ...(roundKills !== undefined ? { roundKills } : {}),
    deaths: 6,
    assists: 0,
    damage: 400,
    adr: 75,
    hsPercent: 50,
    activeWeapon: 'weapon_ak47',
    ammoClip: 30,
    ammoReserve: 90,
    weapons: ['weapon_ak47'],
    utility: [],
    hasDefuseKit: false,
    hasBomb: false,
    isAlive: true,
    flashed: 0,
  });

  const freezeStart = {
    ...base,
    map: { ...base.map, phase: 'live' as const, round: 6 },
    round: { ...base.round, phase: 'freezetime' as const },
    players: [makePlayer(3, 2)],
  };
  let tracker = createInitialRoundDamageTracker();
  tracker = advanceRoundDamageTracker(tracker, freezeStart, freezeStart);
  const freezeHud = buildNormalizedHudState(freezeStart, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(freezeHud.players1To10[0].roundKills, 0);

  // Explicit GSI round_kills takes precedence during live play
  const liveExplicit = {
    ...freezeStart,
    round: { ...freezeStart.round, phase: 'live' as const },
    players: [makePlayer(4, 1)],
  };
  tracker = advanceRoundDamageTracker(tracker, freezeStart, liveExplicit);
  const liveExplicitHud = buildNormalizedHudState(liveExplicit, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(liveExplicitHud.players1To10[0].roundKills, 1);

  // Fallback delta (kills - roundStartKills) when round_kills is omitted
  const liveDelta = {
    ...liveExplicit,
    players: [makePlayer(5)],
  };
  tracker = advanceRoundDamageTracker(tracker, liveExplicit, liveDelta);
  const liveDeltaHud = buildNormalizedHudState(liveDelta, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(liveDeltaHud.players1To10[0].roundKills, 2);
});

test('Batch #33: multi-round round_totaldmg tracking computes non-zero live ADR for registered & unregistered players and resets on map change', () => {
  const prev = createInitialLiveTelemetry('de_mirage');
  const registeredId = '76561198000000001';
  const unregisteredId = '76561198999999999';

  const makePayload = (args: {
    mapName: string;
    round: number;
    ctScore: number;
    tScore: number;
    phase: 'freezetime' | 'live' | 'over';
    regDmg: number;
    unregDmg: number;
    regKills?: number;
    unregKills?: number;
    omitRoundTotalDmg?: boolean;
  }): RawCs2GsiPayload => ({
    map: {
      name: args.mapName,
      phase: 'live',
      round: args.round,
      team_ct: { score: args.ctScore },
      team_t: { score: args.tScore },
    },
    round: {
      phase: args.phase,
      ...(args.phase === 'over' ? { win_team: 'CT' as const } : {}),
    },
    allplayers: {
      [registeredId]: {
        name: 'YEKINDAR',
        observer_slot: 1,
        team: 'CT',
        state: {
          health: 100,
          ...(args.omitRoundTotalDmg ? {} : { round_totaldmg: args.regDmg }),
        },
        match_stats: {
          kills: args.regKills ?? 0,
          deaths: 0,
          assists: 0,
        },
      },
      [unregisteredId]: {
        name: 'PUG_UNREGISTERED',
        observer_slot: 6,
        team: 'T',
        state: {
          health: 100,
          ...(args.omitRoundTotalDmg ? {} : { round_totaldmg: args.unregDmg }),
        },
        match_stats: {
          kills: args.unregKills ?? 0,
          deaths: 0,
          assists: 0,
        },
      },
    },
  });

  // Round 1 Live: YEKINDAR deals 140 dmg, Unregistered T deals 80 dmg (match_stats.damage omitted)
  const r1LiveLive = parseRawGsiPayload(
    makePayload({
      mapName: 'de_mirage',
      round: 0,
      ctScore: 0,
      tScore: 0,
      phase: 'live',
      regDmg: 140,
      unregDmg: 80,
      regKills: 1,
    }),
    prev,
    1000,
  );
  let tracker = createInitialRoundDamageTracker();
  tracker = advanceRoundDamageTracker(tracker, prev, r1LiveLive);
  const r1Hud = buildNormalizedHudState(r1LiveLive, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(r1Hud.players1To10.find((p) => p.steamId64 === registeredId)?.adr, 140);
  assert.equal(r1Hud.players1To10.find((p) => p.steamId64 === unregisteredId)?.adr, 80);

  // Round 1 Over -> Round 2 Freezetime (round_totaldmg resets to 0 on engine)
  const r1OverLive = parseRawGsiPayload(
    makePayload({
      mapName: 'de_mirage',
      round: 0,
      ctScore: 1,
      tScore: 0,
      phase: 'over',
      regDmg: 140,
      unregDmg: 80,
      regKills: 1,
    }),
    r1LiveLive,
    2000,
  );
  tracker = advanceRoundDamageTracker(tracker, r1LiveLive, r1OverLive);

  const r2FreezeLive = parseRawGsiPayload(
    makePayload({
      mapName: 'de_mirage',
      round: 1,
      ctScore: 1,
      tScore: 0,
      phase: 'freezetime',
      regDmg: 0,
      unregDmg: 0,
      regKills: 1,
    }),
    r1OverLive,
    3000,
  );
  tracker = advanceRoundDamageTracker(tracker, r1OverLive, r2FreezeLive);
  const r2FreezeHud = buildNormalizedHudState(r2FreezeLive, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(r2FreezeHud.players1To10.find((p) => p.steamId64 === registeredId)?.adr, 140);
  assert.equal(r2FreezeHud.players1To10.find((p) => p.steamId64 === unregisteredId)?.adr, 80);

  // Round 2 Live: YEKINDAR deals 60 dmg (total 200 / 2 = 100 ADR), Unregistered deals 120 dmg (total 200 / 2 = 100 ADR)
  const r2Live = parseRawGsiPayload(
    makePayload({
      mapName: 'de_mirage',
      round: 1,
      ctScore: 1,
      tScore: 0,
      phase: 'live',
      regDmg: 60,
      unregDmg: 120,
      regKills: 2,
      unregKills: 1,
    }),
    r2FreezeLive,
    4000,
  );
  tracker = advanceRoundDamageTracker(tracker, r2FreezeLive, r2Live);
  const r2Hud = buildNormalizedHudState(r2Live, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(r2Hud.players1To10.find((p) => p.steamId64 === registeredId)?.adr, 100);
  assert.equal(r2Hud.players1To10.find((p) => p.steamId64 === unregisteredId)?.adr, 100);

  // Map change to de_inferno resets tracker ADR cleanly (plus omits round_totaldmg -> kill fallback 85)
  const nextMapLive = parseRawGsiPayload(
    makePayload({
      mapName: 'de_inferno',
      round: 0,
      ctScore: 0,
      tScore: 0,
      phase: 'live',
      regDmg: 0,
      unregDmg: 0,
      regKills: 1,
      unregKills: 0,
      omitRoundTotalDmg: true,
    }),
    r2Live,
    5000,
  );
  tracker = advanceRoundDamageTracker(tracker, r2Live, nextMapLive);
  const nextMapHud = buildNormalizedHudState(nextMapLive, TEAMS, PLAYERS_META, MATCH_CONFIG, tracker);
  assert.equal(nextMapHud.players1To10.find((p) => p.steamId64 === registeredId)?.adr, 85);
  assert.equal(nextMapHud.players1To10.find((p) => p.steamId64 === unregisteredId)?.adr, 0);
});

test('Unspectated free-cam / observer-self GSI payloads clear focusedSteamId64 and leave all cards unhighlighted', () => {
  const prev = createInitialLiveTelemetry('de_vertigo');
  const baseAllPlayers: RawCs2GsiPayload['allplayers'] = {
    '76561198000000001': { name: 'huNter-', observer_slot: 1, team: 'CT', state: { health: 100 } },
    '76561198000000002': { name: 'NiKo', observer_slot: 2, team: 'CT', state: { health: 100 } },
    '76561198000000006': { name: 'dav1g', observer_slot: 6, team: 'T', state: { health: 100 } },
  };

  // Start spectating huNter-
  const spectating = parseRawGsiPayload(
    {
      map: { name: 'de_vertigo', phase: 'live', round: 14, team_ct: { score: 6 }, team_t: { score: 8 } },
      round: { phase: 'live' },
      player: { steamid: '76561198000000001', name: 'huNter-', observer_slot: 1, team: 'CT' },
      allplayers: baseAllPlayers,
    },
    prev,
    1000,
  );
  assert.equal(spectating.focusedSteamId64, '76561198000000001');

  // Case 1: CS2/CS:GO omits raw.player in free-cam / ground-cam
  const freeCamOmitted = parseRawGsiPayload(
    {
      map: { name: 'de_vertigo', phase: 'live', round: 14, team_ct: { score: 6 }, team_t: { score: 8 } },
      round: { phase: 'live' },
      allplayers: baseAllPlayers,
    },
    spectating,
    2000,
  );
  assert.equal(freeCamOmitted.focusedSteamId64, null);
  const hudOmitted = buildNormalizedHudState(freeCamOmitted, TEAMS, PLAYERS_META, MATCH_CONFIG);
  assert.equal(hudOmitted.focusedPlayer, null);
  assert.equal(hudOmitted.focusedSteamId64, null);
  assert.equal(hudOmitted.players1To10.some((p) => p.isSpectated), false);

  // Case 2: raw.player is the observer's own SteamID (not in allplayers)
  const observerSelf = parseRawGsiPayload(
    {
      map: { name: 'de_vertigo', phase: 'live', round: 14, team_ct: { score: 6 }, team_t: { score: 8 } },
      round: { phase: 'live' },
      player: { steamid: '76561199999999999', name: 'Observer', observer_slot: 0 },
      allplayers: baseAllPlayers,
    },
    spectating,
    3000,
  );
  assert.equal(observerSelf.focusedSteamId64, null);
  const hudObserverSelf = buildNormalizedHudState(observerSelf, TEAMS, PLAYERS_META, MATCH_CONFIG);
  assert.equal(hudObserverSelf.focusedPlayer, null);
  assert.equal(hudObserverSelf.focusedSteamId64, null);
  assert.equal(hudObserverSelf.players1To10.some((p) => p.isSpectated), false);

  // Case 3: explicit observer_slot === -1 free-cam
  const freeCamSlotNegOne = parseRawGsiPayload(
    {
      map: { name: 'de_vertigo', phase: 'live', round: 14, team_ct: { score: 6 }, team_t: { score: 8 } },
      round: { phase: 'live' },
      player: { steamid: '76561198000000001', observer_slot: -1, team: 'CT' },
      allplayers: baseAllPlayers,
    },
    spectating,
    4000,
  );
  assert.equal(freeCamSlotNegOne.focusedSteamId64, null);

  // Case 4: Partial packet WITHOUT allplayers preserves previous focusedSteamId64
  const partialUpdate = parseRawGsiPayload(
    {
      map: { name: 'de_vertigo', phase: 'live', round: 14, team_ct: { score: 6 }, team_t: { score: 8 } },
      round: { phase: 'live' },
    },
    spectating,
    5000,
  );
  assert.equal(partialUpdate.focusedSteamId64, '76561198000000001');
});

test('CS2 0-indexed observer_slot (0..4 T, 5..9 CT) maps 1:1 to keyboard keys 1..5 / 6..0 across LivePage, SmartObserver, and HUD without slot 1->5 rotation', () => {
  const prev = createInitialLiveTelemetry('de_mirage');
  const cs2DemoPayload: RawCs2GsiPayload = {
    provider: { name: 'Counter-Strike Global Offensive', appid: 730, version: 14050 },
    map: { name: 'de_mirage', phase: 'live', round: 3, team_ct: { score: 1 }, team_t: { score: 2 } },
    round: { phase: 'live' },
    player: { steamid: '76561198100000001', name: 'T_Key1', observer_slot: 0, team: 'T' },
    allplayers: {
      '76561198100000001': { name: 'T_Key1', observer_slot: 0, team: 'T', state: { health: 100 } },
      '76561198100000002': { name: 'T_Key2', observer_slot: 1, team: 'T', state: { health: 100 } },
      '76561198100000003': { name: 'T_Key3', observer_slot: 2, team: 'T', state: { health: 100 } },
      '76561198100000004': { name: 'T_Key4', observer_slot: 3, team: 'T', state: { health: 100 } },
      '76561198100000005': { name: 'T_Key5', observer_slot: 4, team: 'T', state: { health: 100 } },
      '76561198100000006': { name: 'CT_Key6', observer_slot: 5, team: 'CT', state: { health: 100 } },
      '76561198100000007': { name: 'CT_Key7', observer_slot: 6, team: 'CT', state: { health: 100 } },
      '76561198100000008': { name: 'CT_Key8', observer_slot: 7, team: 'CT', state: { health: 100 } },
      '76561198100000009': { name: 'CT_Key9', observer_slot: 8, team: 'CT', state: { health: 100 } },
      '76561198100000010': { name: 'CT_Key0', observer_slot: 9, team: 'CT', state: { health: 100 } },
    },
  };

  // Simulate server-side normalizeDualGameGsiPayload -> client parseRawGsiPayload (must be idempotent!)
  const serverEntries = Object.entries(cs2DemoPayload.allplayers!);
  const serverZeroIndexed = detectZeroIndexedObserverSlots(
    serverEntries.map(([, p]) => ({ teamSide: p.team, rawSlot: p.observer_slot })),
    'CS2',
  );
  assert.equal(serverZeroIndexed, true);

  const serverNormalizedPayload: RawCs2GsiPayload = {
    ...cs2DemoPayload,
    gameSource: 'CS2',
    allplayers: Object.fromEntries(
      serverEntries.map(([id, p]) => [
        id,
        { ...p, observer_slot: resolveCanonicalObserverSlot(p.observer_slot, serverZeroIndexed, 1) },
      ]),
    ),
  };

  // Both direct raw parse AND server-normalized parse must yield identical 1..10 slots
  for (const payload of [cs2DemoPayload, serverNormalizedPayload]) {
    const live = parseRawGsiPayload(payload, prev, 40_000);
    assert.deepEqual(
      live.players.map((p) => `${p.observerSlot}:${p.name}:${resolveSpecPlayerSlot(p)}`),
      [
        '1:T_Key1:1',
        '2:T_Key2:2',
        '3:T_Key3:3',
        '4:T_Key4:4',
        '5:T_Key5:5',
        '6:CT_Key6:6',
        '7:CT_Key7:7',
        '8:CT_Key8:8',
        '9:CT_Key9:9',
        '10:CT_Key0:10',
      ],
    );

    // Unassigned demo auto-side-swap follows CS2's actual left team (T on 1..5) even after an empty initial packet
    let tracker = createInitialAutoSideSwapTracker();
    const emptyPacket = evaluateAutoSideSwap(tracker, {
      mapName: 'de_mirage',
      mapPhase: 'live',
      roundPhase: 'freezetime',
      round: 0,
      ctScore: 0,
      tScore: 0,
      halftimeFormat: 'CS2_MR12',
      gameSource: 'CS2',
      currentTeamASide: 'CT',
    });
    tracker = emptyPacket.tracker;

    assert.equal(inferLeftSideFromObserverSlots({ rawAllPlayers: payload.allplayers, gameSource: 'CS2' }), 'T');
    const syncedPacket = evaluateAutoSideSwap(tracker, {
      mapName: 'de_mirage',
      mapPhase: 'live',
      roundPhase: 'live',
      round: 3,
      ctScore: 1,
      tScore: 2,
      halftimeFormat: 'CS2_MR12',
      gameSource: 'CS2',
      currentTeamASide: emptyPacket.nextTeamASide,
      rawAllPlayers: payload.allplayers,
    });
    assert.equal(syncedPacket.swapped, true);
    assert.equal(syncedPacket.nextTeamASide, 'T');

    // Manual override in the same half is NOT reverted on subsequent packets
    const afterManualSwap = evaluateAutoSideSwap(syncedPacket.tracker, {
      mapName: 'de_mirage',
      mapPhase: 'live',
      roundPhase: 'live',
      round: 4,
      ctScore: 2,
      tScore: 2,
      halftimeFormat: 'CS2_MR12',
      gameSource: 'CS2',
      currentTeamASide: 'CT',
      rawAllPlayers: payload.allplayers,
    });
    assert.equal(afterManualSwap.swapped, false);
    assert.equal(afterManualSwap.nextTeamASide, 'CT');

    const hud = buildNormalizedHudState(live, TEAMS, [], {
      ...MATCH_CONFIG,
      teamASide: syncedPacket.nextTeamASide,
    });
    assert.equal(hud.teamA.side, 'T');
    assert.equal(hud.teamB.side, 'CT');
    assert.deepEqual(
      hud.teamA.players.map((p) => `${p.hotkeyLabel}:${p.name}`),
      ['1:T_Key1', '2:T_Key2', '3:T_Key3', '4:T_Key4', '5:T_Key5'],
    );
    assert.deepEqual(
      hud.teamB.players.map((p) => `${p.hotkeyLabel}:${p.name}`),
      ['6:CT_Key6', '7:CT_Key7', '8:CT_Key8', '9:CT_Key9', '0:CT_Key0'],
    );
  }
});

test('4v5 partial CS2 roster preserves exact keyboard hotkeys when a middle slot is disconnected', () => {
  const prev = createInitialLiveTelemetry('de_inferno');
  const partialPayload: RawCs2GsiPayload = {
    provider: { name: 'Counter-Strike Global Offensive', appid: 730, version: 14050 },
    map: { name: 'de_inferno', phase: 'live', round: 5, team_ct: { score: 3 }, team_t: { score: 2 } },
    round: { phase: 'live' },
    allplayers: {
      // Slot 3 (raw 2) disconnected on CT!
      '76561198200000001': { name: 'CT1', observer_slot: 0, team: 'CT', state: { health: 100 } },
      '76561198200000002': { name: 'CT2', observer_slot: 1, team: 'CT', state: { health: 100 } },
      '76561198200000004': { name: 'CT4', observer_slot: 3, team: 'CT', state: { health: 100 } },
      '76561198200000005': { name: 'CT5', observer_slot: 4, team: 'CT', state: { health: 100 } },
      '76561198200000006': { name: 'T6', observer_slot: 5, team: 'T', state: { health: 100 } },
      '76561198200000007': { name: 'T7', observer_slot: 6, team: 'T', state: { health: 100 } },
      '76561198200000008': { name: 'T8', observer_slot: 7, team: 'T', state: { health: 100 } },
      '76561198200000009': { name: 'T9', observer_slot: 8, team: 'T', state: { health: 100 } },
      '76561198200000010': { name: 'T0', observer_slot: 9, team: 'T', state: { health: 100 } },
    },
  };

  const live = parseRawGsiPayload(partialPayload, prev, 50_000);
  const hud = buildNormalizedHudState(live, TEAMS, [], { ...MATCH_CONFIG, teamASide: 'CT' });
  assert.deepEqual(
    hud.teamA.players.map((p) => `${p.hotkeyLabel}:${p.name}`),
    ['1:CT1', '2:CT2', '4:CT4', '5:CT5'],
  );
  assert.deepEqual(
    hud.teamB.players.map((p) => `${p.hotkeyLabel}:${p.name}`),
    ['6:T6', '7:T7', '8:T8', '9:T9', '0:T0'],
  );
});

test('manualLockedHalfKey prevents round-end and newly arrived slot evidence from reverting an operator side swap', () => {
  const manualHalfKey = 'de_mirage:CS2_MR12:0';
  const lockedTracker = createInitialAutoSideSwapTracker({
    lastSwappedHalfKey: manualHalfKey,
    syncedSlotEvidenceHalfKey: null,
    manualLockedHalfKey: manualHalfKey,
    prevMapName: 'de_mirage',
    prevEffectiveRound: 1,
    prevMapPhase: 'live',
  });

  // Round ends with CT in slots 1..5, but operator manually swapped teamASide to 'T'
  const roundEndRes = evaluateAutoSideSwap(lockedTracker, {
    mapName: 'de_mirage',
    mapPhase: 'live',
    roundPhase: 'over',
    round: 2,
    ctScore: 1,
    tScore: 1,
    halftimeFormat: 'CS2_MR12',
    gameSource: 'CS2',
    currentTeamASide: 'T',
    rawAllPlayers: {
      '76561198300000001': { name: 'CT1', observer_slot: 0, team: 'CT', state: { health: 100 } },
      '76561198300000002': { name: 'CT2', observer_slot: 1, team: 'CT', state: { health: 100 } },
      '76561198300000006': { name: 'T6', observer_slot: 5, team: 'T', state: { health: 100 } },
      '76561198300000007': { name: 'T7', observer_slot: 6, team: 'T', state: { health: 100 } },
    },
  });
  assert.equal(roundEndRes.swapped, false);
  assert.equal(roundEndRes.nextTeamASide, 'T');

  // Next round freezetime still respects the operator's manual swap
  const nextRoundRes = evaluateAutoSideSwap(roundEndRes.tracker, {
    mapName: 'de_mirage',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 3,
    ctScore: 1,
    tScore: 1,
    halftimeFormat: 'CS2_MR12',
    gameSource: 'CS2',
    currentTeamASide: 'T',
    rawAllPlayers: {
      '76561198300000001': { name: 'CT1', observer_slot: 0, team: 'CT', state: { health: 100 } },
      '76561198300000006': { name: 'T6', observer_slot: 5, team: 'T', state: { health: 100 } },
    },
  });
  assert.equal(nextRoundRes.swapped, false);
  assert.equal(nextRoundRes.nextTeamASide, 'T');
});

