import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { KillfeedEngine, type KillfeedPlayerLookupContext } from './killfeedEngine';
import {
  MirvWebSocketBridge,
  buildCs2MirvScriptTemplate,
  buildCsgoMirvPglCommands,
  createMirvConnectionParserState,
  parseMirvRawFrame,
} from './mirvBridge';

function encodeCString(str: string): Buffer {
  return Buffer.concat([Buffer.from(str, 'utf8'), Buffer.from([0])]);
}

function encodeUInt32LE(val: number): Buffer {
  const b = Buffer.allocUnsafe(4);
  b.writeUInt32LE(val, 0);
  return b;
}

function encodeInt32LE(val: number): Buffer {
  const b = Buffer.allocUnsafe(4);
  b.writeInt32LE(val, 0);
  return b;
}

function encodeBigUInt64LE(val: bigint): Buffer {
  const b = Buffer.allocUnsafe(8);
  b.writeBigUInt64LE(val, 0);
  return b;
}

test('Mirv parser decodes JSON player_death with full modifiers and merges with GSI XUID + StageX directory alias', () => {
  const state = createMirvConnectionParserState();
  const frame = JSON.stringify({
    messageType: 'gameEvent',
    data: {
      name: 'player_death',
      userid: 7,
      userid_xuid: '76561198000000007',
      attacker: 2,
      attacker_xuid: '76561198000000002',
      assister: 3,
      assister_xuid: '76561198000000003',
      weapon: 'awp',
      headshot: 1,
      penetrated: 2,
      assistedflash: 1,
      thrusmoke: true,
      attackerblind: 1,
      noscope: 1,
      attackerinair: 1,
      dominated: 1,
      revenge: 0,
    },
  });

  const parsed = parseMirvRawFrame(Buffer.from(frame, 'utf8'), false, state);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].kind, 'player_death');
  if (parsed[0].kind !== 'player_death') return;

  const engine = new KillfeedEngine();
  const ctx: KillfeedPlayerLookupContext = {
    currentRound: 9,
    livePlayers: [
      { steamId64: '76561198000000002', name: 's1mple_raw', teamSide: 'CT' },
      { steamId64: '76561198000000003', name: 'b1t_raw', teamSide: 'CT' },
      { steamId64: '76561198000000007', name: 'ropz_raw', teamSide: 'T' },
    ],
    directoryPlayers: [
      { steamId64: '76561198000000002', alias: 's1mple' },
      { steamId64: '76561198000000003', alias: 'b1t' },
      { steamId64: '76561198000000007', alias: 'ropz' },
    ],
  };

  const res = engine.ingestMirvPlayerDeath(parsed[0].death, ctx, 10_000);
  assert.equal(res.changed, true);
  assert.ok(res.event);
  assert.equal(res.event.source, 'MIRV');
  assert.equal(res.event.killer?.name, 's1mple');
  assert.equal(res.event.killer?.side, 'CT');
  assert.equal(res.event.assister?.name, 'b1t');
  assert.equal(res.event.victim.name, 'ropz');
  assert.equal(res.event.victim.side, 'T');
  assert.equal(res.event.weapon, 'awp');
  assert.equal(res.event.headshot, true);
  assert.equal(res.event.wallbang, true);
  assert.equal(res.event.flashAssist, true);
  assert.equal(res.event.throughSmoke, true);
  assert.equal(res.event.attackerBlind, true);
  assert.equal(res.event.noScope, true);
  assert.equal(res.event.attackerInAir, true);
  assert.equal(res.event.dominated, true);
  assert.equal(res.event.revenge, false);
});

test('Mirv binary parser decodes HLAE mirv_pgl gameEvent packets with cached schemas & userId->XUID correlation', () => {
  const state = createMirvConnectionParserState();

  // 1. hello + version
  const helloBuf = Buffer.concat([encodeCString('hello'), encodeUInt32LE(2)]);
  assert.deepEqual(parseMirvRawFrame(helloBuf, true, state), [{ kind: 'control', command: 'hello' }]);

  // 2. player_info uncached (id = 10) registering userid=2 -> 76561198010511021 (gla1ve)
  const info1Buf = Buffer.concat([
    encodeCString('gameEvent'),
    encodeInt32LE(10),
    encodeCString('player_info'),
    encodeCString('userid'),
    Buffer.from([3]), // int32
    encodeInt32LE(2),
    encodeCString('xuid'),
    Buffer.from([7]), // uint64
    encodeBigUInt64LE(76561198010511021n),
    encodeCString('name'),
    Buffer.from([1]), // string
    encodeCString('AST gla1ve'),
  ]);
  const info1Res = parseMirvRawFrame(info1Buf, true, state);
  assert.deepEqual(info1Res, [{ kind: 'game_event', eventName: 'player_info' }]);

  // 3. player_info cached (id = 10) registering userid=5 -> 76561197990682262 (kRaSnaL)
  const info2Buf = Buffer.concat([
    encodeCString('gameEvent'),
    encodeInt32LE(10),
    encodeInt32LE(5),
    encodeBigUInt64LE(76561197990682262n),
    encodeCString('LKG kRaSnaL'),
  ]);
  const info2Res = parseMirvRawFrame(info2Buf, true, state);
  assert.deepEqual(info2Res, [{ kind: 'game_event', eventName: 'player_info' }]);

  // 4. player_death uncached (id = 0) referencing only integer userid=5, attacker=2
  const deathBuf = Buffer.concat([
    encodeCString('gameEvent'),
    encodeInt32LE(0),
    encodeCString('player_death'),
    encodeCString('userid'),
    Buffer.from([4]), // int16
    (() => {
      const b = Buffer.allocUnsafe(2);
      b.writeInt16LE(5, 0);
      return b;
    })(),
    encodeCString('attacker'),
    Buffer.from([4]), // int16
    (() => {
      const b = Buffer.allocUnsafe(2);
      b.writeInt16LE(2, 0);
      return b;
    })(),
    encodeCString('weapon'),
    Buffer.from([1]), // cstring
    encodeCString('ak47'),
    encodeCString('headshot'),
    Buffer.from([6, 1]), // bool true
    encodeCString('penetrated'),
    Buffer.from([5, 1]), // uint8 = 1
    encodeCString('thrusmoke'),
    Buffer.from([6, 1]), // bool true
  ]);

  const deathRes = parseMirvRawFrame(deathBuf, true, state);
  assert.equal(deathRes.length, 1);
  assert.equal(deathRes[0].kind, 'player_death');
  if (deathRes[0].kind !== 'player_death') return;

  assert.equal(deathRes[0].death.killer?.steamId64, '76561198010511021');
  assert.equal(deathRes[0].death.killer?.name, 'AST gla1ve');
  assert.equal(deathRes[0].death.victim.steamId64, '76561197990682262');
  assert.equal(deathRes[0].death.victim.name, 'LKG kRaSnaL');
  assert.equal(deathRes[0].death.weapon, 'ak47');
  assert.equal(deathRes[0].death.headshot, true);
  assert.equal(deathRes[0].death.wallbang, true);
  assert.equal(deathRes[0].death.throughSmoke, true);
});

test('KillfeedEngine upgrades GSI fallback in-place when MIRV arrives and prevents duplicate GSI kill after MIRV', () => {
  const engine = new KillfeedEngine({ entryDurationMs: 6000, maxEntries: 5 });
  const ctx: KillfeedPlayerLookupContext = {
    currentRound: 4,
    livePlayers: [
      { steamId64: '76561198000000001', name: 'gla1ve', teamSide: 'CT' },
      { steamId64: '76561198000000006', name: 'kRaSnaL', teamSide: 'T' },
    ],
  };

  // Seed baseline GSI
  engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 4 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'gla1ve',
          team: 'CT',
          state: { health: 100 },
          match_stats: { kills: 0, assists: 0, deaths: 0 },
          weapons: { weapon_0: { name: 'weapon_ak47', type: 'Rifle', state: 'active' } },
        },
        '76561198000000006': {
          name: 'kRaSnaL',
          team: 'T',
          state: { health: 100 },
          match_stats: { kills: 0, assists: 0, deaths: 0 },
        },
      },
    },
    ctx,
    10_000,
  );

  // GSI diff detects kill first (without wallbang/smoke)
  const gsiRes = engine.ingestGsiSnapshot(
    {
      map: { name: 'de_ancient', phase: 'live', round: 4 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'gla1ve',
          team: 'CT',
          state: { health: 100, round_kills: 1 },
          match_stats: { kills: 1, assists: 0, deaths: 0 },
          weapons: { weapon_0: { name: 'weapon_ak47', type: 'Rifle', state: 'active' } },
        },
        '76561198000000006': {
          name: 'kRaSnaL',
          team: 'T',
          state: { health: 0 },
          match_stats: { kills: 0, assists: 0, deaths: 1 },
        },
      },
    },
    ctx,
    10_150,
  );
  assert.equal(gsiRes.changed, true);
  const gsiEventId = gsiRes.events[0].id;
  assert.equal(gsiRes.events[0].source, 'GSI');
  assert.equal(gsiRes.events[0].wallbang, false);

  // MIRV arrives 80ms later with exact wallbang + throughSmoke + headshot
  const mirvRes = engine.ingestMirvPlayerDeath(
    {
      killer: { name: 'gla1ve', steamId64: '76561198000000001' },
      victim: { name: 'kRaSnaL', steamId64: '76561198000000006' },
      weapon: 'ak47',
      headshot: true,
      wallbang: true,
      throughSmoke: true,
    },
    ctx,
    10_230,
  );
  assert.equal(mirvRes.changed, true);
  assert.equal(engine.getActiveEvents(10_240).length, 1);
  assert.equal(mirvRes.event?.id, gsiEventId);
  assert.equal(mirvRes.event?.source, 'MIRV');
  assert.equal(mirvRes.event?.wallbang, true);
  assert.equal(mirvRes.event?.throughSmoke, true);
  assert.equal(mirvRes.event?.headshot, true);
});

test('MirvWebSocketBridge accepts WebSocket connections on /mirv and streams player_death', async () => {
  const server = http.createServer();
  const received: Array<{ weapon: string; victim: string }> = [];
  const bridge = new MirvWebSocketBridge({
    onPlayerDeath: (death) => {
      received.push({ weapon: death.weapon, victim: death.victim.name });
    },
  });
  bridge.attachToHttpServer(server, '/mirv');

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');

  const client = new WebSocket(`ws://127.0.0.1:${addr.port}/mirv`);
  await new Promise<void>((resolve, reject) => {
    client.on('open', () => resolve());
    client.on('error', reject);
  });

  assert.equal(bridge.isConnected(), true);
  assert.equal(bridge.getClientCount(), 1);

  client.send(
    JSON.stringify({
      messageType: 'gameEvent',
      data: {
        name: 'player_death',
        attacker_xuid: '76561198000000001',
        attacker_name: 'ZywOo',
        userid_xuid: '76561198000000002',
        userid_name: 'donk',
        weapon: 'deagle',
        headshot: true,
      },
    }),
  );

  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(received, [{ weapon: 'deagle', victim: 'donk' }]);

  client.close();
  await new Promise((r) => setTimeout(r, 40));
  bridge.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('Mirv parser decodes stringified AfxHookSource2 data payloads and ignores CS2 assister=65535 sentinel', () => {
  const state = createMirvConnectionParserState();
  const frame = JSON.stringify({
    messageType: 'gameEvent',
    name: 'player_death',
    data: JSON.stringify({
      userid: 4,
      userid_xuid: '76561198000000004',
      userid_name: 'donk',
      attacker: 1,
      attacker_xuid: '76561198000000001',
      attacker_name: 'ZywOo',
      assister: 65535,
      weapon: 'awp',
      headshot: false,
      penetrated: 1,
      through_smoke: true,
      no_scope: true,
      attacker_blind: true,
      assisted_flash: false,
    }),
  });

  const parsed = parseMirvRawFrame(Buffer.from(frame, 'utf8'), false, state);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].kind, 'player_death');
  if (parsed[0].kind !== 'player_death') return;

  assert.equal(parsed[0].death.assister, null);
  assert.equal(parsed[0].death.wallbang, true);
  assert.equal(parsed[0].death.throughSmoke, true);
  assert.equal(parsed[0].death.noScope, true);
  assert.equal(parsed[0].death.attackerBlind, true);
  assert.equal(parsed[0].death.flashAssist, false);
});

test('Mirv parser preserves CS2 slot-0 (userid=0) killer, victim, and self-suicide without dropping or misclassifying', () => {
  const state = createMirvConnectionParserState();
  // CS2 handshake marks session as Source 2 (0-based userids, 65535 sentinel)
  parseMirvRawFrame(
    Buffer.from(JSON.stringify({ messageType: 'hello', game: 'cs2' }), 'utf8'),
    false,
    state,
  );
  assert.equal(state.isCs2, true);

  // Cache slot 0 player identity (with event separate from player name, matching stagex_killfeed.js)
  parseMirvRawFrame(
    Buffer.from(
      JSON.stringify({
        messageType: 'gameEvent',
        event: 'player_connect',
        data: {
          userid: 0,
          name: 'm0NESY',
          xuid: '76561198000000010',
        },
      }),
      'utf8',
    ),
    false,
    state,
  );
  assert.equal(state.usersByUserId.get(0)?.name, 'm0NESY');

  // Slot 0 kills slot 2 (without inline attacker_name/xuid — relies on cached slot 0)
  const killFrames = parseMirvRawFrame(
    Buffer.from(
      JSON.stringify({
        messageType: 'gameEvent',
        data: {
          name: 'player_death',
          attacker: 0,
          userid: 2,
          userid_name: 'ropz',
          userid_xuid: '76561198000000012',
          assister: 65535,
          weapon: 'awp',
        },
      }),
      'utf8',
    ),
    false,
    state,
  );
  assert.equal(killFrames.length, 1);
  assert.equal(killFrames[0].kind, 'player_death');
  if (killFrames[0].kind !== 'player_death') return;
  assert.equal(killFrames[0].death.isSuicide, false);
  assert.equal(killFrames[0].death.killer?.name, 'm0NESY');
  assert.equal(killFrames[0].death.killer?.steamId64, '76561198000000010');
  assert.equal(killFrames[0].death.victim.name, 'ropz');
  assert.equal(killFrames[0].death.assister, null);

  // Slot 0 kills themselves (attacker=0, userid=0) -> properly detected as suicide
  // Also verifies legacy { data: { name: 'player_death', ... } } does NOT overwrite cached player name with 'player_death'
  const selfFrames = parseMirvRawFrame(
    Buffer.from(
      JSON.stringify({
        messageType: 'gameEvent',
        data: {
          name: 'player_death',
          attacker: 0,
          userid: 0,
          assister: 65535,
          weapon: 'hegrenade',
        },
      }),
      'utf8',
    ),
    false,
    state,
  );
  assert.equal(selfFrames.length, 1);
  assert.equal(selfFrames[0].kind, 'player_death');
  if (selfFrames[0].kind !== 'player_death') return;
  assert.equal(selfFrames[0].death.isSuicide, true);
  assert.equal(selfFrames[0].death.killer, null);
  assert.equal(selfFrames[0].death.victim.name, 'm0NESY');
  assert.equal(state.usersByUserId.get(0)?.name, 'm0NESY');
});

test('buildCs2MirvScriptTemplate guards null/empty assister/attacker from coercing to slot 0 and keeps event separate from data.name', () => {
  const script = buildCs2MirvScriptTemplate('ws://127.0.0.1:3000/mirv');
  assert.match(script, /rawId === null \|\| rawId === undefined \|\| rawId === '' \|\| typeof rawId === 'boolean'/);
  assert.match(script, /Number\.isInteger\(idx\)/);
  assert.match(script, /event:\s*eventName/);
  // Anti-stutter guarantees: zero-allocation fast-path, async flush, exponential backoff, entity cache, hot-swap dispatch
  assert.match(script, /fastOnGameEvent/);
  assert.match(script, /scheduleFlush/);
  assert.match(script, /scheduleReconnect/);
  assert.match(script, /entityHintCache/);
  assert.match(script, /lastPlayerInfoSig/);
  assert.match(script, /state\.dispatch\s*=\s*dispatchGameEvent/);
});

test('buildCsgoMirvPglCommands resets prior stream, disables cam data, enables event caching, and starts cleanly', () => {
  const cmds = buildCsgoMirvPglCommands('ws://127.0.0.1:3000/mirv');
  assert.deepEqual(cmds, [
    'mirv_pgl stop',
    'mirv_pgl dataStop',
    'mirv_pgl url "ws://127.0.0.1:3000/mirv"',
    'mirv_pgl events useCache 1',
    'mirv_pgl events enable 1',
    'mirv_pgl start',
  ]);
});

test('Mirv binary parser fast-skips high-frequency irrelevant cached events without polluting user cache', () => {
  const state = createMirvConnectionParserState();
  // First weapon_fire registers schema id=77
  const firstFire = Buffer.concat([
    encodeCString('gameEvent'),
    encodeInt32LE(77),
    encodeCString('weapon_fire'),
    encodeCString('userid'),
    Buffer.from([3]),
    encodeInt32LE(99),
  ]);
  const res1 = parseMirvRawFrame(firstFire, true, state);
  assert.deepEqual(res1, [{ kind: 'game_event', eventName: 'weapon_fire' }]);
  assert.equal(state.usersByUserId.has(99), false);

  // Subsequent cached weapon_fire skips payload deserialization immediately
  const cachedFire = Buffer.concat([encodeCString('gameEvent'), encodeInt32LE(77), encodeInt32LE(99)]);
  const res2 = parseMirvRawFrame(cachedFire, true, state);
  assert.deepEqual(res2, [{ kind: 'game_event', eventName: 'weapon_fire' }]);
  assert.equal(state.usersByUserId.has(99), false);
});



