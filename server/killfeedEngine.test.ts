import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ConsoleLogTailer,
  DEFAULT_KILLFEED_ENTRY_DURATION_MS,
  KillfeedEngine,
  normalizeKillfeedWeapon,
  parseCs2KillLogLine,
  parseSourcePlayerToken,
  parseSourceSteamIdToSteamId64,
  validateConsoleLogFilePath,
} from './killfeedEngine';

test('parseSourceSteamIdToSteamId64 converts Steam3, Legacy SteamID, and BOT accurately', () => {
  assert.deepEqual(parseSourceSteamIdToSteamId64('[U:1:123456]'), {
    steamId64: '76561197960389184',
    isBot: false,
  });
  assert.deepEqual(parseSourceSteamIdToSteamId64('STEAM_1:1:61728'), {
    steamId64: '76561197960389185',
    isBot: false,
  });
  assert.deepEqual(parseSourceSteamIdToSteamId64('BOT'), {
    steamId64: null,
    isBot: true,
  });
});

test('parseSourcePlayerToken handles nicknames containing spaces and angle brackets', () => {
  const token = parseSourcePlayerToken('s1mple <GOAT><14><[U:1:123456]><CT>');
  assert.equal(token.name, 's1mple <GOAT>');
  assert.equal(token.steamId64, '76561197960389184');
  assert.equal(token.side, 'CT');
  assert.equal(token.isBot, false);
});

test('parseCs2KillLogLine parses server log kill with multiple CS2 modifiers', () => {
  const line =
    'L 12/12/2026 - 08:15:32: "ZywOo<2><[U:1:100]><CT>" [100 200 64] killed "donk<5><[U:1:200]><TERRORIST>" [400 500 64] with "awp" (headshot) (penetrated) (throughsmoke) (noscope) (attackerblind)';
  const parsed = parseCs2KillLogLine(line);
  assert.ok(parsed && parsed.kind === 'kill');
  assert.equal(parsed.killer.name, 'ZywOo');
  assert.equal(parsed.killer.side, 'CT');
  assert.equal(parsed.victim.name, 'donk');
  assert.equal(parsed.victim.side, 'T');
  assert.equal(parsed.weapon, 'awp');
  assert.equal(parsed.headshot, true);
  assert.equal(parsed.wallbang, true);
  assert.equal(parsed.throughSmoke, true);
  assert.equal(parsed.noScope, true);
  assert.equal(parsed.attackerBlind, true);
});

test('parseCs2KillLogLine parses plain console / NetCon kill lines and ignores player chat', () => {
  const kill = parseCs2KillLogLine('12/12 08:15:32 donk + ropz killed NiKo with weapon_ak47. (headshot) (throughsmoke)');
  assert.ok(kill && kill.kind === 'kill');
  assert.equal(kill.killer.name, 'donk');
  assert.equal(kill.assister?.name, 'ropz');
  assert.equal(kill.victim.name, 'NiKo');
  assert.equal(kill.weapon, 'ak47');
  assert.equal(kill.headshot, true);
  assert.equal(kill.throughSmoke, true);

  const chat = parseCs2KillLogLine('"donk<1><[U:1:200]><TERRORIST>" say "ZywOo killed donk with awp"');
  assert.equal(chat, null);

  const chicken = parseCs2KillLogLine('"donk<1><[U:1:200]><TERRORIST>" [0 0 0] killed other "chicken<9><>"');
  assert.equal(chicken, null);
});

test('KillfeedEngine correlates flash-assist before/after kill and deduplicates multi-source feeds', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6500, maxEntries: 5 });
  const t0 = 1_700_000_000_000;

  // Assist arrives slightly before kill (standard CS2 order)
  const assistRes = engine.ingestLine(
    'L 12/12/2026 - 08:15:32: "apEX<3><[U:1:300]><CT>" flash-assisted killing "donk<5><[U:1:200]><TERRORIST>"',
    'SERVER_LOG',
    undefined,
    t0,
  );
  assert.equal(assistRes.changed, false);

  const killRes = engine.ingestLine(
    'L 12/12/2026 - 08:15:32: "ZywOo<2><[U:1:100]><CT>" killed "donk<5><[U:1:200]><TERRORIST>" with "m4a1_silencer" (headshot)',
    'SERVER_LOG',
    {
      directoryPlayers: [
        { steamId64: '76561197960265828', alias: 'ZywOo' },
        { steamId64: '76561197960265928', alias: 'donk' },
        { steamId64: '76561197960266028', alias: 'apEX' },
      ],
    },
    t0 + 25,
  );
  assert.equal(killRes.changed, true);
  assert.equal(killRes.event?.assister?.name, 'apEX');
  assert.equal(killRes.event?.flashAssist, true);
  assert.equal(killRes.event?.headshot, true);

  // Duplicate arriving from NetCon within 500ms should be ignored
  const dupRes = engine.ingestLine(
    '"ZywOo<2><[U:1:100]><CT>" killed "donk<5><[U:1:200]><TERRORIST>" with "m4a1_silencer" (headshot)',
    'NETCON',
    undefined,
    t0 + 120,
  );
  assert.equal(dupRes.changed, false);
  assert.equal(engine.getActiveEvents(t0 + 200).length, 1);

  // Expires cleanly after TTL
  assert.equal(engine.getActiveEvents(t0 + 7000).length, 0);
});

test('validateConsoleLogFilePath restricts to .log/.txt files and ConsoleLogTailer reads appended lines', () => {
  assert.equal(validateConsoleLogFilePath('/etc/passwd').ok, false);
  assert.equal(validateConsoleLogFilePath('C:\\CS2\\game\\csgo\\console.log').ok, true);
  assert.equal(normalizeKillfeedWeapon('weapon_planted_c4'), 'c4');
  assert.equal(normalizeKillfeedWeapon('worldspawn'), 'world');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-kf-'));
  const logFile = path.join(tmpDir, 'console.log');
  fs.writeFileSync(logFile, 'initial old line\n', 'utf8');

  const received: string[] = [];
  const tailer = new ConsoleLogTailer((line) => received.push(line));
  assert.equal(tailer.setConfiguredPath(logFile).ok, true);

  // Initial poll skips historical lines before attaching
  tailer.pollOnce(true);
  assert.equal(received.length, 0);

  fs.appendFileSync(logFile, 'ZywOo killed donk with awp (headshot)\n', 'utf8');
  tailer.pollOnce(true);
  assert.deepEqual(received, ['ZywOo killed donk with awp (headshot)']);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('KillfeedEngine defaults entryDurationMs to 6000ms for 5.5s display + 0.5s fade', () => {
  assert.equal(DEFAULT_KILLFEED_ENTRY_DURATION_MS, 6000);
  const engine = new KillfeedEngine();
  assert.equal(engine.getConfig().entryDurationMs, 6000);
  const t0 = 1_700_000_000_000;
  const ev = engine.emitSimulatedKill('RIFLE_HEADSHOT', undefined, t0);
  assert.equal(ev.expiresAtMs, t0 + 6000);
});

test('KillfeedEngine synthesizes kills from GSI diffs (weapon, headshot, flash-assist, blind, C4, rewind) and upgrades in-place from logs', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 1_700_000_000_000;
  const ctx = {
    directoryPlayers: [
      { steamId64: '76561198010511021', alias: 'gla1ve' },
      { steamId64: '76561197990682262', alias: 'Xyp9x' },
      { steamId64: '76561198000000009', alias: 'kRaSnaL' },
    ],
  };

  // Initial mid-round snapshot (kRaSnaL already dead on join) -> records baseline with 0 emitted events
  const initRes = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 1 },
      round: { phase: 'live' },
      allplayers: {
        '76561198010511021': {
          name: 'AST gla1ve',
          team: 'CT',
          state: { health: 100, flashed: 180, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 0 },
          weapons: { weapon_0: { name: 'weapon_usp_silencer', type: 'Pistol', state: 'active' } },
        },
        '76561197990682262': {
          name: 'AST Xyp9x',
          team: 'CT',
          state: { health: 100, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 0 },
          weapons: { weapon_0: { name: 'weapon_m4a1_silencer', type: 'Rifle', state: 'active' } },
        },
        '76561198000000009': {
          name: 'LKG kRaSnaL',
          team: 'T',
          state: { health: 100, flashed: 95, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 0 },
          weapons: { weapon_0: { name: 'weapon_ak47', type: 'Rifle', state: 'active' } },
        },
        '76561198000000010': {
          name: 'tomiko',
          team: 'T',
          state: { health: 0, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 1 },
        },
      },
    },
    ctx,
    t0,
  );
  assert.equal(initRes.changed, false);
  assert.equal(engine.getActiveEvents(t0).length, 0);

  // Blind headshot kill with flash-assist from Xyp9x onto kRaSnaL
  const killRes = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 1 },
      round: { phase: 'live' },
      allplayers: {
        '76561198010511021': {
          name: 'AST gla1ve',
          team: 'CT',
          state: { health: 100, flashed: 140, round_kills: 1, round_killhs: 1 },
          match_stats: { kills: 1, assists: 0, deaths: 0 },
          weapons: { weapon_0: { name: 'weapon_usp_silencer', type: 'Pistol', state: 'active' } },
        },
        '76561197990682262': {
          name: 'AST Xyp9x',
          team: 'CT',
          state: { health: 100, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 1, deaths: 0 },
          weapons: { weapon_0: { name: 'weapon_m4a1_silencer', type: 'Rifle', state: 'active' } },
        },
        '76561198000000009': {
          name: 'LKG kRaSnaL',
          team: 'T',
          state: { health: 0, flashed: 95, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 1 },
        },
        '76561198000000010': {
          name: 'tomiko',
          team: 'T',
          state: { health: 0, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 1 },
        },
      },
    },
    ctx,
    t0 + 100,
  );
  assert.equal(killRes.changed, true);
  assert.equal(killRes.events.length, 1);
  const gsiEv = killRes.events[0];
  assert.equal(gsiEv.source, 'GSI');
  assert.equal(gsiEv.killer?.name, 'gla1ve');
  assert.equal(gsiEv.killer?.side, 'CT');
  assert.equal(gsiEv.victim.name, 'kRaSnaL');
  assert.equal(gsiEv.victim.side, 'T');
  assert.equal(gsiEv.assister?.name, 'Xyp9x');
  assert.equal(gsiEv.flashAssist, true);
  assert.equal(gsiEv.weapon, 'usp_silencer');
  assert.equal(gsiEv.headshot, true);
  assert.equal(gsiEv.attackerBlind, true);

  // If a log source arrives within 1800ms for the same victim, it upgrades the GSI row in-place
  const logUpgrade = engine.ingestLine(
    '"AST gla1ve<2><[U:1:50245293]><CT>" killed "LKG kRaSnaL<5><[U:1:39734281]><TERRORIST>" with "usp_silencer" (headshot) (throughsmoke) (penetrated)',
    'NETCON',
    ctx,
    t0 + 250,
  );
  assert.equal(logUpgrade.changed, true);
  assert.equal(engine.getActiveEvents(t0 + 300).length, 1);
  assert.equal(logUpgrade.event?.id, gsiEv.id);
  assert.equal(logUpgrade.event?.source, 'NETCON');
  assert.equal(logUpgrade.event?.throughSmoke, true);
  assert.equal(logUpgrade.event?.wallbang, true);
  assert.equal(logUpgrade.event?.flashAssist, true);

  // C4 explosion kill when bomb exploded during round over
  const c4Res = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 1 },
      round: { phase: 'over', bomb: 'exploded' },
      bomb: { state: 'exploded' },
      allplayers: {
        '76561198010511021': {
          name: 'AST gla1ve',
          team: 'CT',
          state: { health: 0, flashed: 0, round_kills: 1, round_killhs: 1 },
          match_stats: { kills: 1, assists: 0, deaths: 1 },
        },
        '76561197990682262': {
          name: 'AST Xyp9x',
          team: 'CT',
          state: { health: 100, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 1, deaths: 0 },
        },
        '76561198000000009': {
          name: 'LKG kRaSnaL',
          team: 'T',
          state: { health: 0, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 1 },
        },
        '76561198000000010': {
          name: 'tomiko',
          team: 'T',
          state: { health: 0, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 1 },
        },
      },
    },
    ctx,
    t0 + 800,
  );
  assert.equal(c4Res.changed, true);
  assert.equal(c4Res.events[0].isSuicide, true);
  assert.equal(c4Res.events[0].weapon, 'c4');
  assert.equal(c4Res.events[0].victim.name, 'gla1ve');

  // If SERVER_LOG records a kill first, subsequent GSI tick for that victim must NOT duplicate
  const serverLogKill = engine.ingestLine(
    'L 12/12/2026 - 08:15:32: "tomiko<9><[U:1:39734282]><TERRORIST>" killed "AST Xyp9x<3><[U:1:30416534]><CT>" with "ak47"',
    'SERVER_LOG',
    {
      ...ctx,
      livePlayers: [
        { steamId64: '76561197990682262', name: 'AST Xyp9x', teamSide: 'CT' },
        { steamId64: '76561198000000010', name: 'tomiko', teamSide: 'T' },
      ],
    },
    t0 + 1000,
  );
  assert.equal(serverLogKill.changed, true);
  const gsiDupCheck = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 1 },
      round: { phase: 'over', bomb: 'exploded' },
      bomb: { state: 'exploded' },
      allplayers: {
        '76561198010511021': {
          name: 'AST gla1ve',
          team: 'CT',
          state: { health: 0, round_kills: 1, round_killhs: 1 },
          match_stats: { kills: 1, assists: 0, deaths: 1 },
        },
        '76561197990682262': {
          name: 'AST Xyp9x',
          team: 'CT',
          state: { health: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 1, deaths: 1 },
        },
        '76561198000000009': {
          name: 'LKG kRaSnaL',
          team: 'T',
          state: { health: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 1 },
        },
        '76561198000000010': {
          name: 'tomiko',
          team: 'T',
          state: { health: 0, round_kills: 1, round_killhs: 0 },
          match_stats: { kills: 1, assists: 0, deaths: 1 },
        },
      },
    },
    ctx,
    t0 + 1150,
  );
  assert.equal(gsiDupCheck.changed, false);
  assert.equal(engine.getActiveEvents(t0 + 1200).length, 3);
});

test('KillfeedEngine ignores demo rewinds and freezetime respawns without emitting fake kills', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 1_700_000_000_000;

  // Establish round 5 baseline
  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 5 },
      round: { phase: 'live' },
      allplayers: {
        '76561198010511021': {
          name: 'gla1ve',
          team: 'CT',
          state: { health: 100, round_kills: 0 },
          match_stats: { kills: 4, assists: 1, deaths: 2 },
        },
        '76561198000000009': {
          name: 'kRaSnaL',
          team: 'T',
          state: { health: 100, round_kills: 0 },
          match_stats: { kills: 2, assists: 0, deaths: 3 },
        },
      },
    },
    undefined,
    t0,
  );

  // Rewind to round 2 where kRaSnaL happened to be dead already -> no fake kill emitted
  const rewindRes = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 2 },
      round: { phase: 'live' },
      allplayers: {
        '76561198010511021': {
          name: 'gla1ve',
          team: 'CT',
          state: { health: 100, round_kills: 0 },
          match_stats: { kills: 1, assists: 0, deaths: 1 },
        },
        '76561198000000009': {
          name: 'kRaSnaL',
          team: 'T',
          state: { health: 0, round_kills: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 2 },
        },
      },
    },
    undefined,
    t0 + 100,
  );
  assert.equal(rewindRes.changed, false);
  assert.equal(engine.getActiveEvents(t0 + 100).length, 0);

  // Freezetime update resets baseline without emitting
  const freezeRes = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 3 },
      round: { phase: 'freezetime' },
      allplayers: {
        '76561198010511021': {
          name: 'gla1ve',
          team: 'CT',
          state: { health: 100, round_kills: 0 },
          match_stats: { kills: 1, assists: 0, deaths: 1 },
        },
        '76561198000000009': {
          name: 'kRaSnaL',
          team: 'T',
          state: { health: 100, round_kills: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 2 },
        },
      },
    },
    undefined,
    t0 + 200,
  );
  assert.equal(freezeRes.changed, false);
  assert.equal(engine.getActiveEvents(t0 + 200).length, 0);
});

test('parseCs2KillLogLine parses space-separated CS2 modifiers in a single parenthesis group', () => {
  const line =
    'L 12/12/2026 - 08:16:01: "m0NESY<4><[U:1:400]><CT>" [10 20 30] killed "donk<5><[U:1:200]><TERRORIST>" [40 50 60] with "awp" (headshot penetrated thrusmoke noscope attackerblind attackerinair)';
  const parsed = parseCs2KillLogLine(line);
  assert.ok(parsed && parsed.kind === 'kill');
  assert.equal(parsed.headshot, true);
  assert.equal(parsed.wallbang, true);
  assert.equal(parsed.throughSmoke, true);
  assert.equal(parsed.noScope, true);
  assert.equal(parsed.attackerBlind, true);
  assert.equal(parsed.attackerInAir, true);
});

test('KillfeedEngine enriches plain console kill in-place when richer SERVER_LOG arrives and upgrades flash-assist', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 1_700_000_000_000;
  const ctx = {
    livePlayers: [
      { steamId64: '76561198000000001', name: 'ZywOo', teamSide: 'CT' as const },
      { steamId64: '76561198000000002', name: 'donk', teamSide: 'T' as const },
      { steamId64: '76561198000000003', name: 'apEX', teamSide: 'CT' as const },
    ],
  };

  // Plain console line without modifiers arrives first
  const plain = engine.ingestLine('ZywOo killed donk with awp.', 'CONSOLE_LOG', ctx, t0);
  assert.equal(plain.changed, true);
  assert.equal(plain.event?.wallbang, false);
  assert.equal(plain.event?.noScope, false);
  assert.equal(plain.event?.throughSmoke, false);
  assert.equal(plain.event?.attackerBlind, false);

  // Rich server log arrives 80ms later with full modifiers -> enriches in-place rather than dropping
  const rich = engine.ingestLine(
    'L 12/12/2026 - 08:16:10: "ZywOo<2><[U:1:39734273]><CT>" killed "donk<5><[U:1:39734274]><TERRORIST>" with "awp" (penetrated thrusmoke noscope attackerblind)',
    'SERVER_LOG',
    ctx,
    t0 + 80,
  );
  assert.equal(rich.changed, true);
  assert.equal(engine.getActiveEvents(t0 + 100).length, 1);
  assert.equal(rich.event?.id, plain.event?.id);
  assert.equal(rich.event?.wallbang, true);
  assert.equal(rich.event?.throughSmoke, true);
  assert.equal(rich.event?.noScope, true);
  assert.equal(rich.event?.attackerBlind, true);

  // Post-kill flash-assisted killing upgrades flashAssist even if assister already set
  const assistRes = engine.ingestLine(
    'L 12/12/2026 - 08:16:10: "apEX<3><[U:1:39734275]><CT>" flash-assisted killing "donk<5><[U:1:39734274]><TERRORIST>"',
    'SERVER_LOG',
    ctx,
    t0 + 130,
  );
  assert.equal(assistRes.changed, true);
  assert.equal(assistRes.event?.assister?.name, 'apEX');
  assert.equal(assistRes.event?.flashAssist, true);
});

test('KillfeedEngine enriches GSI-synthesized kills with demoRoundKills modifiers (blinded, wallbang, smoke, noscope, flash assist)', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 1_700_000_000_000;
  const ctx = {
    currentRound: 7,
    directoryPlayers: [
      { steamId64: '76561198000000001', alias: 'ZywOo' },
      { steamId64: '76561198000000002', alias: 'donk' },
      { steamId64: '76561198000000003', alias: 'apEX' },
    ],
    demoRoundKills: [
      {
        roundNumber: 7,
        killerSteamId64: '76561198000000001',
        killerName: 'ZywOo',
        victimSteamId64: '76561198000000002',
        victimName: 'donk',
        assisterSteamId64: '76561198000000003',
        assisterName: 'apEX',
        assisterTeamSide: 'CT' as const,
        weapon: 'awp',
        headshot: true,
        wallbang: true,
        throughSmoke: true,
        noScope: true,
        attackerBlind: true,
        attackerInAir: false,
        flashAssist: true,
      },
    ],
  };

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_mirage', phase: 'live', round: 6 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'ZywOo',
          team: 'CT',
          state: { health: 100, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 5, assists: 1, deaths: 2 },
          weapons: { weapon_0: { name: 'weapon_awp', type: 'SniperRifle', state: 'active' } },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          state: { health: 100, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 6, assists: 0, deaths: 3 },
        },
        '76561198000000003': {
          name: 'apEX',
          team: 'CT',
          state: { health: 100, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 2, assists: 2, deaths: 4 },
        },
      },
    },
    ctx,
    t0,
  );

  const res = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_mirage', phase: 'live', round: 6 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'ZywOo',
          team: 'CT',
          state: { health: 100, flashed: 0, round_kills: 1, round_killhs: 1 },
          match_stats: { kills: 6, assists: 1, deaths: 2 },
          weapons: { weapon_0: { name: 'weapon_awp', type: 'SniperRifle', state: 'active' } },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          state: { health: 0, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 6, assists: 0, deaths: 4 },
        },
        '76561198000000003': {
          name: 'apEX',
          team: 'CT',
          state: { health: 100, flashed: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 2, assists: 3, deaths: 4 },
        },
      },
    },
    ctx,
    t0 + 100,
  );

  assert.equal(res.changed, true);
  assert.equal(res.events.length, 1);
  const ev = res.events[0];
  assert.equal(ev.weapon, 'awp');
  assert.equal(ev.headshot, true);
  assert.equal(ev.wallbang, true);
  assert.equal(ev.throughSmoke, true);
  assert.equal(ev.noScope, true);
  assert.equal(ev.attackerBlind, true);
  assert.equal(ev.flashAssist, true);
  assert.equal(ev.assister?.name, 'apEX');
});

test('KillfeedEngine enriches plain Console/NetCon kills with blind, smoke, headshot, and flash-assist from GSI without duplicating', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 1_700_000_000_000;
  const ctx = {
    livePlayers: [
      { steamId64: '76561198000000001', name: 'ZywOo', teamSide: 'CT' as const },
      { steamId64: '76561198000000002', name: 'donk', teamSide: 'T' as const },
      { steamId64: '76561198000000003', name: 'apEX', teamSide: 'CT' as const },
    ],
  };

  // Baseline GSI tick: ZywOo is flashed (85 >= 75), donk is flashed (90 >= 50)
  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_mirage', phase: 'live', round: 4 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'ZywOo',
          team: 'CT',
          state: { health: 100, flashed: 85, smoked: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 2, assists: 0, deaths: 1 },
          position: '0, 0, 0',
          weapons: { weapon_0: { name: 'weapon_ak47', type: 'Rifle', state: 'active' } },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          state: { health: 100, flashed: 90, smoked: 150, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 3, assists: 0, deaths: 1 },
          position: '400, 0, 0',
        },
        '76561198000000003': {
          name: 'apEX',
          team: 'CT',
          state: { health: 100, flashed: 0, smoked: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 1, assists: 0, deaths: 1 },
          position: '-200, 0, 0',
        },
      },
    },
    ctx,
    t0,
  );

  // Plain NetCon/Console kill arrives BEFORE the kill GSI tick (no modifier text in CS2 console)
  const netconRes = engine.ingestLine('ZywOo killed donk with ak47.', 'NETCON', ctx, t0 + 40);
  assert.equal(netconRes.changed, true);
  assert.equal(netconRes.event?.attackerBlind, true);
  assert.equal(netconRes.event?.throughSmoke, true);
  assert.equal(netconRes.event?.headshot, false);

  // Subsequent GSI kill tick arrives 60ms later with headshot & flash-assist -> enriches in-place, 0 duplicates
  const gsiFollowup = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_mirage', phase: 'live', round: 4 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'ZywOo',
          team: 'CT',
          state: { health: 100, flashed: 80, smoked: 0, round_kills: 1, round_killhs: 1 },
          match_stats: { kills: 3, assists: 0, deaths: 1 },
          position: '0, 0, 0',
          weapons: { weapon_0: { name: 'weapon_ak47', type: 'Rifle', state: 'active' } },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          state: { health: 0, flashed: 90, smoked: 150, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 3, assists: 0, deaths: 2 },
          position: '400, 0, 0',
        },
        '76561198000000003': {
          name: 'apEX',
          team: 'CT',
          state: { health: 100, flashed: 0, smoked: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 1, assists: 1, deaths: 1 },
          position: '-200, 0, 0',
        },
      },
    },
    ctx,
    t0 + 100,
  );
  assert.equal(gsiFollowup.changed, true);
  const active = engine.getActiveEvents(t0 + 120);
  assert.equal(active.length, 1);
  assert.equal(active[0].id, netconRes.event?.id);
  assert.equal(active[0].attackerBlind, true);
  assert.equal(active[0].throughSmoke, true);
  assert.equal(active[0].headshot, true);
  assert.equal(active[0].assister?.name, 'apEX');
  assert.equal(active[0].flashAssist, true);
});

test('normalizeKillfeedWeapon normalizes CS2 worldent, fire entities, and common weapon aliases', () => {
  assert.equal(normalizeKillfeedWeapon('worldent'), 'world');
  assert.equal(normalizeKillfeedWeapon('env_fire'), 'inferno');
  assert.equal(normalizeKillfeedWeapon('entityflame'), 'inferno');
  assert.equal(normalizeKillfeedWeapon('weapon_galil'), 'galilar');
  assert.equal(normalizeKillfeedWeapon('mp5_sd'), 'mp5sd');
  assert.equal(normalizeKillfeedWeapon('zeus'), 'zeusx27');
  assert.equal(normalizeKillfeedWeapon('knife_gg'), 'knife');
});

test('KillfeedEngine keeps distinct MIRV deaths of same victim >650ms apart without overwriting', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 2_000_000;
  const first = engine.ingestMirvPlayerDeath(
    {
      killer: { name: 'ZywOo', steamId64: '76561198000000001', side: 'CT' },
      victim: { name: 'donk', steamId64: '76561198000000002', side: 'T' },
      weapon: 'ak47',
    },
    undefined,
    t0,
  );
  const second = engine.ingestMirvPlayerDeath(
    {
      killer: { name: 'apEX', steamId64: '76561198000000003', side: 'CT' },
      victim: { name: 'donk', steamId64: '76561198000000002', side: 'T' },
      weapon: 'm4a1_silencer',
    },
    undefined,
    t0 + 2000,
  );

  assert.equal(first.changed, true);
  assert.equal(second.changed, true);
  const active = engine.getActiveEvents(t0 + 2100);
  assert.equal(active.length, 2);
  assert.equal(active[0].killer?.name, 'ZywOo');
  assert.equal(active[1].killer?.name, 'apEX');
});

test('KillfeedEngine GSI does not misattribute self-suicide (-1 kill) as teamkilling a teammate who also died', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 3_000_000;

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_vertigo', phase: 'live', round: 5 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'FallerA',
          team: 'T',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 4, assists: 0, deaths: 1 },
        },
        '76561198000000002': {
          name: 'FallerB',
          team: 'T',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 3, assists: 0, deaths: 1 },
        },
      },
    },
    undefined,
    t0,
  );

  // Both teammates fall off Vertigo on the same tick (each gets kills - 1, deaths + 1)
  const res = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_vertigo', phase: 'live', round: 5 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'FallerA',
          team: 'T',
          state: { health: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 3, assists: 0, deaths: 2 },
        },
        '76561198000000002': {
          name: 'FallerB',
          team: 'T',
          state: { health: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 2, assists: 0, deaths: 2 },
        },
      },
    },
    undefined,
    t0 + 100,
  );

  assert.equal(res.events.length, 2);
  assert.equal(res.events[0].isSuicide, true);
  assert.equal(res.events[0].killer, null);
  assert.equal(res.events[1].isSuicide, true);
  assert.equal(res.events[1].killer, null);
});

test('KillfeedEngine GSI preserves AWP when AWPer quick-switches to knife on kill tick and reports timescale rescaling', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 4_000_000;

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_inferno', phase: 'live', round: 8 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'ZywOo',
          team: 'CT',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 10, assists: 0, deaths: 2 },
          weapons: {
            weapon_0: { name: 'weapon_awp', type: 'SniperRifle', state: 'active' },
            weapon_1: { name: 'weapon_knife_karambit', type: 'Knife', state: 'holstered' },
          },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 8, assists: 0, deaths: 3 },
        },
      },
    },
    undefined,
    t0,
  );

  // Quick-switch to karambit on the same GSI tick as the AWP kill
  const res = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_inferno', phase: 'live', round: 8 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'ZywOo',
          team: 'CT',
          state: { health: 100, round_kills: 1, round_killhs: 1 },
          match_stats: { kills: 11, assists: 0, deaths: 2 },
          weapons: {
            weapon_0: { name: 'weapon_awp', type: 'SniperRifle', state: 'holstered' },
            weapon_1: { name: 'weapon_knife_karambit', type: 'Knife', state: 'active' },
          },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          state: { health: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 8, assists: 0, deaths: 4 },
        },
      },
    },
    undefined,
    t0 + 100,
  );

  assert.equal(res.events.length, 1);
  assert.equal(res.events[0].weapon, 'awp');
  assert.equal(res.events[0].headshot, true);

  // Changing host_timescale with active events returns true and shortens expiry
  assert.equal(engine.setHostTimescale(2, t0 + 200), true);
  assert.equal(engine.setHostTimescale(2, t0 + 250), false);
});

test('KillfeedEngine GSI resolves molotov/incendiary burn kill as inferno even when killer switched to smokegrenade', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 5_000_000;

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_inferno', phase: 'live', round: 6 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'ropz',
          team: 'CT',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 5, assists: 0, deaths: 2 },
          weapons: {
            weapon_0: { name: 'weapon_m4a1_silencer', type: 'Rifle', state: 'holstered' },
            weapon_1: { name: 'weapon_incgrenade', type: 'Grenade', state: 'active' },
            weapon_2: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'holstered' },
          },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          position: '240, 120, 0',
          state: { health: 40, burning: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 6, assists: 0, deaths: 2 },
        },
      },
    },
    undefined,
    t0,
  );

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_inferno', phase: 'live', round: 6 },
      round: { phase: 'live' },
      allgrenades: {
        '42': {
          owner: '76561198000000001',
          type: 'inferno',
          flames: {
            flame_0: '245, 118, 0',
            flame_1: '260, 130, 0',
          },
        },
      },
      allplayers: {
        '76561198000000001': {
          name: 'ropz',
          team: 'CT',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 5, assists: 0, deaths: 2 },
          weapons: {
            weapon_0: { name: 'weapon_m4a1_silencer', type: 'Rifle', state: 'holstered' },
            weapon_2: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'active' },
          },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          position: '240, 120, 0',
          state: { health: 12, burning: 255, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 6, assists: 0, deaths: 2 },
        },
      },
    },
    undefined,
    t0 + 600,
  );

  const res = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_inferno', phase: 'live', round: 6 },
      round: { phase: 'live' },
      allgrenades: {
        '42': {
          owner: '76561198000000001',
          type: 'inferno',
          flames: {
            flame_0: '245, 118, 0',
          },
        },
      },
      allplayers: {
        '76561198000000001': {
          name: 'ropz',
          team: 'CT',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 1, round_killhs: 0 },
          match_stats: { kills: 6, assists: 0, deaths: 2 },
          weapons: {
            weapon_0: { name: 'weapon_m4a1_silencer', type: 'Rifle', state: 'holstered' },
            weapon_2: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'active' },
          },
        },
        '76561198000000002': {
          name: 'donk',
          team: 'T',
          position: '240, 120, 0',
          state: { health: 0, burning: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 6, assists: 0, deaths: 3 },
        },
      },
    },
    undefined,
    t0 + 900,
  );

  assert.equal(res.events.length, 1);
  assert.equal(res.events[0].weapon, 'inferno');
});

test('KillfeedEngine GSI resolves HE grenade detonation kill as hegrenade even when killer auto-switched to smokegrenade', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 6_000_000;

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_mirage', phase: 'live', round: 3 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'NiKo',
          team: 'CT',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 2, assists: 0, deaths: 1 },
          weapons: {
            weapon_0: { name: 'weapon_m4a1', type: 'Rifle', state: 'holstered' },
            weapon_1: { name: 'weapon_hegrenade', type: 'Grenade', state: 'active' },
            weapon_2: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'holstered' },
          },
        },
        '76561198000000002': {
          name: 'm0NESY',
          team: 'T',
          position: '300, 100, 0',
          state: { health: 45, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 3, assists: 0, deaths: 1 },
        },
      },
    },
    undefined,
    t0,
  );

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_mirage', phase: 'live', round: 3 },
      round: { phase: 'live' },
      allgrenades: {
        '99': {
          owner: '76561198000000001',
          type: 'frag',
          position: '290, 110, 15',
        },
      },
      allplayers: {
        '76561198000000001': {
          name: 'NiKo',
          team: 'CT',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 2, assists: 0, deaths: 1 },
          weapons: {
            weapon_0: { name: 'weapon_m4a1', type: 'Rifle', state: 'holstered' },
            weapon_2: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'active' },
          },
        },
        '76561198000000002': {
          name: 'm0NESY',
          team: 'T',
          position: '300, 100, 0',
          state: { health: 45, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 3, assists: 0, deaths: 1 },
        },
      },
    },
    undefined,
    t0 + 500,
  );

  const res = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_mirage', phase: 'live', round: 3 },
      round: { phase: 'live' },
      allgrenades: {},
      allplayers: {
        '76561198000000001': {
          name: 'NiKo',
          team: 'CT',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 1, round_killhs: 0 },
          match_stats: { kills: 3, assists: 0, deaths: 1 },
          weapons: {
            weapon_0: { name: 'weapon_m4a1', type: 'Rifle', state: 'holstered' },
            weapon_2: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'active' },
          },
        },
        '76561198000000002': {
          name: 'm0NESY',
          team: 'T',
          position: '300, 100, 0',
          state: { health: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 3, assists: 0, deaths: 2 },
        },
      },
    },
    undefined,
    t0 + 700,
  );

  assert.equal(res.events.length, 1);
  assert.equal(res.events[0].weapon, 'hegrenade');
});

test('KillfeedEngine GSI resolves direct grenade impact kill (1-2 HP) by incendiary without substituting smokegrenade', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 7_000_000;

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_nuke', phase: 'live', round: 9 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'karrigan',
          team: 'CT',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 4, assists: 0, deaths: 4 },
          weapons: {
            weapon_0: { name: 'weapon_incgrenade', type: 'Grenade', state: 'active' },
            weapon_1: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'holstered' },
          },
        },
        '76561198000000002': {
          name: 'sh1ro',
          team: 'T',
          position: '180, 50, 0',
          state: { health: 1, burning: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 9, assists: 0, deaths: 3 },
        },
      },
    },
    undefined,
    t0,
  );

  const res = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_nuke', phase: 'live', round: 9 },
      round: { phase: 'live' },
      allgrenades: {
        '105': {
          owner: '76561198000000001',
          type: 'firebomb',
          position: '178, 52, 40',
        },
      },
      allplayers: {
        '76561198000000001': {
          name: 'karrigan',
          team: 'CT',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 1, round_killhs: 0 },
          match_stats: { kills: 5, assists: 0, deaths: 4 },
          weapons: {
            weapon_1: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'active' },
          },
        },
        '76561198000000002': {
          name: 'sh1ro',
          team: 'T',
          position: '180, 50, 0',
          state: { health: 0, burning: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 9, assists: 0, deaths: 4 },
        },
      },
    },
    undefined,
    t0 + 250,
  );

  assert.equal(res.events.length, 1);
  assert.equal(res.events[0].weapon, 'incgrenade');
});

test('KillfeedEngine GSI never emits smokegrenade on a body-shot rifle kill with same-tick quick-switch to smoke', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const t0 = 8_000_000;

  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 4 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'b1t',
          team: 'T',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 5, assists: 0, deaths: 1 },
          weapons: {
            weapon_0: { name: 'weapon_ak47', type: 'Rifle', state: 'active' },
            weapon_1: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'holstered' },
          },
        },
        '76561198000000002': {
          name: 'jL',
          team: 'CT',
          position: '400, 0, 0',
          state: { health: 28, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 4, assists: 0, deaths: 2 },
        },
      },
    },
    undefined,
    t0,
  );

  const res = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 4 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'b1t',
          team: 'T',
          position: '0, 0, 0',
          state: { health: 100, round_kills: 1, round_killhs: 0 },
          match_stats: { kills: 6, assists: 0, deaths: 1 },
          weapons: {
            weapon_0: { name: 'weapon_ak47', type: 'Rifle', state: 'holstered' },
            weapon_1: { name: 'weapon_smokegrenade', type: 'Grenade', state: 'active' },
          },
        },
        '76561198000000002': {
          name: 'jL',
          team: 'CT',
          position: '400, 0, 0',
          state: { health: 0, round_kills: 0, round_killhs: 0 },
          match_stats: { kills: 4, assists: 0, deaths: 3 },
        },
      },
    },
    undefined,
    t0 + 120,
  );

  assert.equal(res.events.length, 1);
  assert.equal(res.events[0].weapon, 'ak47');
});





