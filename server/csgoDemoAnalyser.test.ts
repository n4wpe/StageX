import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildDirectorTimelineFromParsedRounds,
  buildParsedRoundsFromCs2Events,
  formatDemoClock,
  groupCombatEventsIntoFallbackRounds,
  inspectDemoHeader,
  parseCsgoDemoAndBuildTimeline,
  validateSource1DemoHeader,
  type ParsedDemoRoundInput,
} from './csgoDemoAnalyser';
import type {
  DemoParsedCombatEvent,
  DemoPlayerSlotInfo,
} from '../src/types/directorTimeline';

function makeRoster(): DemoPlayerSlotInfo[] {
  return [
    { steamId64: '76561198000000001', name: 's1mple', userId: 2, entityIndex: 1, teamSide: 'CT', observerSlot: 1, hasAwp: true },
    { steamId64: '76561198000000002', name: 'b1t', userId: 3, entityIndex: 2, teamSide: 'CT', observerSlot: 2 },
    { steamId64: '76561198000000003', name: 'electroNic', userId: 4, entityIndex: 3, teamSide: 'CT', observerSlot: 3 },
    { steamId64: '76561198000000004', name: 'Perfecto', userId: 5, entityIndex: 4, teamSide: 'CT', observerSlot: 4 },
    { steamId64: '76561198000000005', name: 'sdy', userId: 6, entityIndex: 5, teamSide: 'CT', observerSlot: 5 },
    { steamId64: '76561198000000006', name: 'NiKo', userId: 7, entityIndex: 6, teamSide: 'T', observerSlot: 6 },
    { steamId64: '76561198000000007', name: 'm0NESY', userId: 8, entityIndex: 7, teamSide: 'T', observerSlot: 7, hasAwp: true },
    { steamId64: '76561198000000008', name: 'huNter', userId: 9, entityIndex: 8, teamSide: 'T', observerSlot: 8 },
    { steamId64: '76561198000000009', name: 'jks', userId: 10, entityIndex: 9, teamSide: 'T', observerSlot: 9 },
    { steamId64: '76561198000000010', name: 'HooXi', userId: 11, entityIndex: 10, teamSide: 'T', observerSlot: 10, hasBomb: true },
  ];
}

test('formatDemoClock renders freezetime, pre-plant countdown (e.g. 1:42), and post-plant C4 countdown', () => {
  assert.equal(formatDemoClock(-2.0, null), 'FREEZE -2.0s');
  assert.equal(formatDemoClock(13, null), '1:42');
  assert.equal(formatDemoClock(55, 40), 'C4 0:25');
});

test('buildDirectorTimelineFromParsedRounds schedules freezetime cam, -2.0s opener, 3.0-3.5s encounter pre-cuts, 3.5s anti-whip, and <1s death switch', () => {
  const roster = makeRoster();
  const round1: ParsedDemoRoundInput = {
    roundNumber: 1,
    ctScoreBefore: 0,
    tScoreBefore: 0,
    ctScoreAfter: 1,
    tScoreAfter: 0,
    winnerSide: 'CT',
    startTick: 1000,
    freezeEndTick: 1000 + 15 * 128,
    endTick: 1000 + 60 * 128,
    freezetimeDurationSec: 15,
    liveDurationSec: 45,
    players: roster,
    events: [
      // Encounter 1 at 12.0s: NiKo hurts Perfecto then kills Perfecto at 12.6s -> pre-cut at ~8.75s
      {
        id: 'e1',
        kind: 'player_hurt',
        tick: 1000 + 27 * 128,
        liveElapsedSec: 12.0,
        actorSteamId64: '76561198000000006',
        actorName: 'NiKo',
        actorSlot: 6,
        actorTeamSide: 'T',
        victimSteamId64: '76561198000000004',
        victimName: 'Perfecto',
        victimSlot: 4,
        victimTeamSide: 'CT',
        weapon: 'ak47',
        damage: 54,
      },
      {
        id: 'e2',
        kind: 'player_death',
        tick: 1000 + Math.round(27.6 * 128),
        liveElapsedSec: 12.6,
        actorSteamId64: '76561198000000006',
        actorName: 'NiKo',
        actorSlot: 6,
        actorTeamSide: 'T',
        victimSteamId64: '76561198000000004',
        victimName: 'Perfecto',
        victimSlot: 4,
        victimTeamSide: 'CT',
        weapon: 'ak47',
        headshot: true,
      },
      // Encounter 2 at 14.5s (within 3.5s of NiKo kill!) -> b1t kills NiKo at 14.5s -> currently spectated NiKo dies, MUST bypass 3.5s anti-whip and switch within <1.0s!
      //Wait: 14.5 - 12.6 = 1.9 <= 3.0s so that's same encounter if < 3s! Let's put b1t killing NiKo at 17.5s (new encounter & kills watched POV NiKo)
      {
        id: 'e3',
        kind: 'player_death',
        tick: 1000 + Math.round(32.5 * 128),
        liveElapsedSec: 17.5,
        actorSteamId64: '76561198000000002',
        actorName: 'b1t',
        actorSlot: 2,
        actorTeamSide: 'CT',
        victimSteamId64: '76561198000000006',
        victimName: 'NiKo',
        victimSlot: 6,
        victimTeamSide: 'T',
        weapon: 'm4a1_silencer',
      },
      // Encounter 3 at 19.0s (within 3.5s of b1t pre-cut at 14.25 -> 19.0 - 3.25 = 15.75s, < 3.5s after 14.25!)
      // Should respect 3.5s anti-whip unless watched POV died!
      {
        id: 'e4',
        kind: 'player_hurt',
        tick: 1000 + Math.round(34.0 * 128),
        liveElapsedSec: 19.0,
        actorSteamId64: '76561198000000008',
        actorName: 'huNter',
        actorSlot: 8,
        actorTeamSide: 'T',
        victimSteamId64: '76561198000000005',
        victimName: 'sdy',
        victimSlot: 5,
        victimTeamSide: 'CT',
        weapon: 'ak47',
        damage: 80,
      },
    ],
  };

  const timeline = buildDirectorTimelineFromParsedRounds({
    fileName: 'navi_vs_g2_mirage.dem',
    mapName: 'de_mirage',
    tickRate: 128,
    totalTicks: 10000,
    rounds: [round1],
  });

  assert.equal(timeline.mapName, 'de_mirage');
  assert.equal(timeline.tickRate, 128);
  assert.equal(timeline.totalRounds, 1);
  const r1 = timeline.rounds[0];

  // Freezetime cam at start + Opening Duelist at -2.0s
  const freezeCut = r1.cuts.find((c) => c.kind === 'FREEZETIME_CAM');
  const openerCut = r1.cuts.find((c) => c.kind === 'OPENING_DUELIST');
  assert.ok(freezeCut);
  assert.ok(freezeCut.triggerAtLiveSec < -3);
  assert.ok(freezeCut.command.startsWith('spec_mode 6; spec_goto '));

  assert.ok(openerCut);
  assert.equal(openerCut.triggerAtLiveSec, -2.0);
  assert.equal(openerCut.targetName, 'NiKo');
  assert.equal(openerCut.targetSlot, 6);
  assert.equal(openerCut.command, 'spec_player 6');

  // b1t kills NiKo at 17.5s, pre-cut at 17.5 - 3.25 = 14.25s OR death followup
  const b1tCut = r1.cuts.find((c) => c.targetName === 'b1t');
  assert.ok(b1tCut);
  assert.ok(Math.abs(b1tCut.triggerAtLiveSec - 14.25) < 0.05);

  // huNter encounter at 19.0 -> pre-cut 15.75s is only 1.5s after b1tCut (14.25s) while b1t is alive -> blocked by 3.5s anti-whip rule!
  const hunterCut = r1.cuts.find((c) => c.targetName === 'huNter');
  assert.equal(hunterCut, undefined);
});

test('buildDirectorTimelineFromParsedRounds switches within 1.0s when watched POV dies unexpectedly and locks 1vX clutchers', () => {
  const roster = makeRoster();
  const round2: ParsedDemoRoundInput = {
    roundNumber: 2,
    ctScoreBefore: 1,
    tScoreBefore: 0,
    ctScoreAfter: 2,
    tScoreAfter: 0,
    winnerSide: 'CT',
    startTick: 10000,
    freezeEndTick: 10000 + 15 * 64,
    endTick: 10000 + 75 * 64,
    freezetimeDurationSec: 15,
    liveDurationSec: 60,
    players: roster,
    events: [
      // Opening kill: s1mple dies unexpectedly at 16.0s right after cut to s1mple? Let's make m0NESY opening kill at 10s, then m0NESY dies at 11.2s (only 1.2s after!)
      {
        id: 'd0',
        kind: 'player_death',
        tick: 10000 + 25 * 64,
        liveElapsedSec: 10.0,
        actorSteamId64: '76561198000000007', // m0NESY (slot 7)
        actorName: 'm0NESY',
        actorSlot: 7,
        actorTeamSide: 'T',
        victimSteamId64: '76561198000000005',
        victimName: 'sdy',
        victimSlot: 5,
        victimTeamSide: 'CT',
        weapon: 'awp',
      },
      // m0NESY gets traded at 11.2s by s1mple (currently watched POV dies -> cut within 1.0s!)
      {
        id: 'd1',
        kind: 'player_death',
        tick: 10000 + Math.round(26.2 * 64),
        liveElapsedSec: 11.2,
        actorSteamId64: '76561198000000001', // s1mple (slot 1)
        actorName: 's1mple',
        actorSlot: 1,
        actorTeamSide: 'CT',
        victimSteamId64: '76561198000000007',
        victimName: 'm0NESY',
        victimSlot: 7,
        victimTeamSide: 'T',
        weapon: 'awp',
      },
      // 4 other T deaths to set up a 1v2 clutch for HooXi at 30s, followed by bomb_begindefuse by CT
      {
        id: 'd2',
        kind: 'player_death',
        tick: 10000 + 35 * 64,
        liveElapsedSec: 20.0,
        actorSteamId64: '76561198000000002',
        actorName: 'b1t',
        actorSlot: 2,
        actorTeamSide: 'CT',
        victimSteamId64: '76561198000000006',
        victimName: 'NiKo',
        victimSlot: 6,
        victimTeamSide: 'T',
      },
      {
        id: 'd3',
        kind: 'player_death',
        tick: 10000 + 38 * 64,
        liveElapsedSec: 23.0,
        actorSteamId64: '76561198000000002',
        actorName: 'b1t',
        actorSlot: 2,
        actorTeamSide: 'CT',
        victimSteamId64: '76561198000000008',
        victimName: 'huNter',
        victimSlot: 8,
        victimTeamSide: 'T',
      },
      {
        id: 'd4',
        kind: 'player_death',
        tick: 10000 + 42 * 64,
        liveElapsedSec: 27.0,
        actorSteamId64: '76561198000000002',
        actorName: 'b1t',
        actorSlot: 2,
        actorTeamSide: 'CT',
        victimSteamId64: '76561198000000009',
        victimName: 'jks',
        victimSlot: 9,
        victimTeamSide: 'T',
      },
    ],
  };

  const timeline = buildDirectorTimelineFromParsedRounds({
    fileName: 'clutch_test.dem',
    mapName: 'de_inferno',
    tickRate: 64,
    totalTicks: 20000,
    rounds: [round2],
  });

  const cuts = timeline.rounds[0].cuts;
  const deathCut = cuts.find((c) => c.kind === 'DEATH_FOLLOWUP');
  assert.ok(deathCut, 'Expected immediate death followup cut');
  assert.ok(deathCut.triggerAtLiveSec - 11.2 <= 1.0, 'Must switch within 1.0s of watched POV death');
  assert.equal(deathCut.targetName, 's1mple');

  const clutchCut = cuts.find((c) => c.kind === 'CLUTCH_LOCK');
  assert.ok(clutchCut, 'Expected 1vX clutch lock onto HooXi');
  assert.equal(clutchCut.targetName, 'HooXi');
  assert.equal(clutchCut.targetSlot, 10);
});

test('buildDirectorTimelineFromParsedRounds inserts smooth idle rotations when > 12 seconds pass without combat', () => {
  const roster = makeRoster();
  const slowRound: ParsedDemoRoundInput = {
    roundNumber: 3,
    ctScoreBefore: 1,
    tScoreBefore: 1,
    ctScoreAfter: 1,
    tScoreAfter: 2,
    winnerSide: 'T',
    startTick: 20000,
    freezeEndTick: 20000 + 15 * 128,
    endTick: 20000 + 60 * 128,
    freezetimeDurationSec: 15,
    liveDurationSec: 45,
    players: roster,
    events: [
      {
        id: 'late-plant',
        kind: 'bomb_planted',
        tick: 20000 + 50 * 128,
        liveElapsedSec: 35.0,
        actorSteamId64: '76561198000000010',
        actorName: 'HooXi',
        actorSlot: 10,
        actorTeamSide: 'T',
        site: 'B',
      },
    ],
    positionSamples: [
      {
        liveElapsedSec: 10.0,
        tick: 20000 + 25 * 128,
        positionsBySteamId: {
          '76561198000000001': { teamSide: 'CT', pos: { x: 0, y: 0, z: 0 }, hasAwp: true, hasUtility: false, isAlive: true },
          '76561198000000006': { teamSide: 'T', pos: { x: 450, y: 0, z: 0 }, hasAwp: false, hasUtility: true, isAlive: true },
        },
      },
      {
        liveElapsedSec: 20.0,
        tick: 20000 + 35 * 128,
        positionsBySteamId: {
          '76561198000000002': { teamSide: 'CT', pos: { x: 100, y: 0, z: 0 }, hasAwp: false, hasUtility: true, isAlive: true },
          '76561198000000007': { teamSide: 'T', pos: { x: 2500, y: 2500, z: 0 }, hasAwp: true, hasUtility: false, isAlive: true },
        },
      },
    ],
  };

  const timeline = buildDirectorTimelineFromParsedRounds({
    fileName: 'slow_default.dem',
    mapName: 'de_nuke',
    tickRate: 128,
    totalTicks: 30000,
    rounds: [slowRound],
  });

  const idleCuts = timeline.rounds[0].cuts.filter((c) => c.kind === 'IDLE_ROTATION');
  assert.ok(idleCuts.length >= 2, `Expected idle rotation cuts during 33s lull, got ${idleCuts.length}`);
  const plantCut = timeline.rounds[0].cuts.find((c) => c.kind === 'OBJECTIVE_PLANT');
  assert.ok(plantCut);
  assert.equal(plantCut.targetName, 'HooXi');
});

test('validateSource1DemoHeader rejects CS2 PBDEMS2 headers and accepts HL2DEMO headers', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-dem-test-'));
  try {
    const cs2Path = path.join(tmpDir, 'cs2.dem');
    const cs2Buf = Buffer.alloc(1072, 0);
    cs2Buf.write('PBDEMS2\0', 0, 'ascii');
    fs.writeFileSync(cs2Path, cs2Buf);
    assert.throws(() => validateSource1DemoHeader(cs2Path), /CS2 \(Source 2\)/i);

    const csgoPath = path.join(tmpDir, 'csgo.dem');
    const csgoBuf = Buffer.alloc(1072, 0);
    csgoBuf.write('HL2DEMO\0', 0, 'ascii');
    csgoBuf.writeInt32LE(4, 8);
    csgoBuf.writeInt32LE(13800, 12);
    csgoBuf.write('de_mirage\0', 16 + 260 + 260, 'ascii');
    fs.writeFileSync(csgoPath, csgoBuf);
    const parsed = validateSource1DemoHeader(csgoPath);
    assert.equal(parsed.magic, 'HL2DEMO');
    assert.equal(parsed.mapName, 'de_mirage');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('groupCombatEventsIntoFallbackRounds clusters kills with >25s gaps into rounds and preserves diagnostic counts', () => {
  const roster = makeRoster();
  const tickRate = 64;
  // Simulate 3 rounds of combat at 64-tick without any round_start / round_end boundaries:
  // Cluster 1 around t=30s..38s, Cluster 2 around t=95s..102s (+57s gap), Cluster 3 around t=160s..170s (+58s gap)
  const combatEvents: DemoParsedCombatEvent[] = [
    {
      id: 'h1',
      kind: 'player_hurt',
      tick: 30 * tickRate,
      liveElapsedSec: 0,
      actorSteamId64: '76561198000000001',
      actorName: 's1mple',
      actorSlot: 1,
      actorTeamSide: 'CT',
      victimSteamId64: '76561198000000006',
      victimName: 'NiKo',
      victimSlot: 6,
      victimTeamSide: 'T',
      weapon: 'awp',
      damage: 45,
    },
    {
      id: 'k1',
      kind: 'player_death',
      tick: 32 * tickRate,
      liveElapsedSec: 0,
      actorSteamId64: '76561198000000001',
      actorName: 's1mple',
      actorSlot: 1,
      actorTeamSide: 'CT',
      victimSteamId64: '76561198000000006',
      victimName: 'NiKo',
      victimSlot: 6,
      victimTeamSide: 'T',
      weapon: 'awp',
    },
    {
      id: 'k2',
      kind: 'player_death',
      tick: 38 * tickRate,
      liveElapsedSec: 0,
      actorSteamId64: '76561198000000002',
      actorName: 'b1t',
      actorSlot: 2,
      actorTeamSide: 'CT',
      victimSteamId64: '76561198000000007',
      victimName: 'm0NESY',
      victimSlot: 7,
      victimTeamSide: 'T',
      weapon: 'm4a1_silencer',
    },
    // Gap > 25s (38s -> 95s = 57s)
    {
      id: 'k3',
      kind: 'player_death',
      tick: 95 * tickRate,
      liveElapsedSec: 0,
      actorSteamId64: '76561198000000008',
      actorName: 'huNter',
      actorSlot: 8,
      actorTeamSide: 'T',
      victimSteamId64: '76561198000000003',
      victimName: 'electroNic',
      victimSlot: 3,
      victimTeamSide: 'CT',
      weapon: 'ak47',
    },
    {
      id: 'p2',
      kind: 'bomb_planted',
      tick: 100 * tickRate,
      liveElapsedSec: 0,
      actorSteamId64: '76561198000000010',
      actorName: 'HooXi',
      actorSlot: 10,
      actorTeamSide: 'T',
      site: 'A',
    },
    // Gap > 25s (95s -> 160s = 65s)
    {
      id: 'k4',
      kind: 'player_death',
      tick: 160 * tickRate,
      liveElapsedSec: 0,
      actorSteamId64: '76561198000000001',
      actorName: 's1mple',
      actorSlot: 1,
      actorTeamSide: 'CT',
      victimSteamId64: '76561198000000009',
      victimName: 'jks',
      victimSlot: 9,
      victimTeamSide: 'T',
      weapon: 'awp',
    },
  ];

  const rounds = groupCombatEventsIntoFallbackRounds({
    combatEvents,
    knownPlayers: roster,
    tickRate,
    maxTick: 175 * tickRate,
  });

  assert.equal(rounds.length, 3);
  assert.equal(rounds[0].roundNumber, 1);
  assert.equal(rounds[1].roundNumber, 2);
  assert.equal(rounds[2].roundNumber, 3);
  assert.ok(rounds[1].events.some((e) => e.kind === 'bomb_planted'));

  const timeline = buildDirectorTimelineFromParsedRounds({
    fileName: 'ez.dem',
    mapName: 'de_mirage',
    tickRate,
    totalTicks: 175 * tickRate,
    rounds,
    rawEventsCount: 42,
    killsCount: 4,
    parserWarning: 'Round boundary events missing; reconstructed 3 rounds from combat clusters (>25s gap).',
  });

  assert.equal(timeline.tickRate, 64);
  assert.equal(timeline.totalRounds, 3);
  assert.equal(timeline.killsCount, 4);
  assert.equal(timeline.rawEventsCount, 42);
  assert.ok(timeline.totalCuts >= 3);
  assert.match(timeline.parserWarning ?? '', /reconstructed 3 rounds/i);
});

test('parseCsgoDemoAndBuildTimeline awaits demofile end event on minimal Source 1 HL2DEMO buffer', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-dem-e2e-'));
  try {
    const demoPath = path.join(tmpDir, 'minimal_gotv.dem');
    // 1072-byte Source 1 header + 1 Stop packet (cmd=7, tick=640, slot=0)
    const buf = Buffer.alloc(1072 + 6, 0);
    buf.write('HL2DEMO\0', 0, 'ascii');
    buf.writeInt32LE(4, 8); // demo protocol
    buf.writeInt32LE(13885, 12); // network protocol
    buf.write('GOTV Demo\0', 16 + 260, 260, 'ascii'); // clientName
    buf.write('de_mirage\0', 16 + 260 + 260, 260, 'ascii'); // mapName
    buf.write('csgo\0', 16 + 260 + 260 + 260, 260, 'ascii'); // gameDirectory
    buf.writeFloatLE(10.0, 16 + 260 * 4); // playbackTime
    buf.writeInt32LE(640, 16 + 260 * 4 + 4); // playbackTicks (64 tick)
    buf.writeInt32LE(640, 16 + 260 * 4 + 8); // playbackFrames
    buf.writeInt32LE(0, 16 + 260 * 4 + 12); // signonLength

    // Command 7 = DemoCommands.Stop at tick 640
    buf.writeUInt8(7, 1072);
    buf.writeInt32LE(640, 1073);
    buf.writeUInt8(0, 1077);

    fs.writeFileSync(demoPath, buf);

    const timeline = await parseCsgoDemoAndBuildTimeline({
      demoPath,
      originalFileName: 'minimal_gotv.dem',
    });

    assert.equal(timeline.fileName, 'minimal_gotv.dem');
    assert.equal(timeline.mapName, 'de_mirage');
    assert.equal(timeline.tickRate, 64);
    assert.equal(timeline.totalTicks, 640);
    assert.equal(timeline.killsCount, 0);
    assert.equal(timeline.totalRounds, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('inspectDemoHeader routes CS2 PBDEMS2 to SOURCE2 and CS:GO HL2DEMO to SOURCE1', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-dem-inspect-'));
  try {
    const cs2Path = path.join(tmpDir, 'cs2_match.dem');
    const cs2Buf = Buffer.alloc(64, 0);
    cs2Buf.write('PBDEMS2\0', 0, 'ascii');
    fs.writeFileSync(cs2Path, cs2Buf);
    const cs2Header = inspectDemoHeader(cs2Path);
    assert.equal(cs2Header.engine, 'SOURCE2');
    assert.equal(cs2Header.magic, 'PBDEMS2');

    const csgoPath = path.join(tmpDir, 'csgo_match.dem');
    const csgoBuf = Buffer.alloc(1072, 0);
    csgoBuf.write('HL2DEMO\0', 0, 'ascii');
    csgoBuf.write('de_inferno\0', 16 + 260 + 260, 'ascii');
    fs.writeFileSync(csgoPath, csgoBuf);
    const csgoHeader = inspectDemoHeader(csgoPath);
    assert.equal(csgoHeader.engine, 'SOURCE1');
    assert.equal(csgoHeader.mapName, 'de_inferno');

    const badPath = path.join(tmpDir, 'bad.dem');
    fs.writeFileSync(badPath, Buffer.from('NOTADEMO12345678'));
    assert.throws(() => inspectDemoHeader(badPath), /expected HL2DEMO or PBDEMS2/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildParsedRoundsFromCs2Events reconstructs CS2 rounds, skips warmup, and generates valid timeline cuts', () => {
  const tickRate = 64;
  const playerInfo = [
    { steamid: '76561198000000001', name: 'ZywOo', team_number: 3 },
    { steamid: '76561198000000002', name: 'apEX', team_number: 3 },
    { steamid: '76561198000000003', name: 'flameZ', team_number: 3 },
    { steamid: '76561198000000006', name: 'donk', team_number: 2 },
    { steamid: '76561198000000007', name: 'sh1ro', team_number: 2 },
  ];

  const events: Array<Record<string, unknown>> = [
    // Warmup kill that must be ignored
    {
      event_name: 'player_death',
      tick: 200,
      is_warmup_period: true,
      total_rounds_played: 0,
      attacker_steamid: '76561198000000001',
      attacker_name: 'ZywOo',
      attacker_team_num: 3,
      user_steamid: '76561198000000006',
      user_name: 'donk',
      user_team_num: 2,
      weapon: 'weapon_ak47',
    },
    { event_name: 'round_announce_match_start', tick: 500, is_warmup_period: false, total_rounds_played: 0 },
    // Round 1
    { event_name: 'round_start', tick: 640, is_warmup_period: false, total_rounds_played: 0 },
    { event_name: 'round_freeze_end', tick: 640 + 15 * tickRate, is_warmup_period: false, total_rounds_played: 0 },
    {
      event_name: 'player_hurt',
      tick: 640 + 30 * tickRate,
      is_warmup_period: false,
      total_rounds_played: 0,
      attacker_steamid: '76561198000000006',
      attacker_name: 'donk',
      attacker_team_num: 2,
      user_steamid: '76561198000000001',
      user_name: 'ZywOo',
      user_team_num: 3,
      weapon: 'weapon_ak47',
      dmg_health: 100,
    },
    {
      event_name: 'player_death',
      tick: 640 + 30 * tickRate,
      is_warmup_period: false,
      total_rounds_played: 0,
      attacker_steamid: '76561198000000006',
      attacker_name: 'donk',
      attacker_team_num: 2,
      user_steamid: '76561198000000001',
      user_name: 'ZywOo',
      user_team_num: 3,
      weapon: 'weapon_ak47',
      headshot: true,
    },
    {
      event_name: 'bomb_planted',
      tick: 640 + 40 * tickRate,
      is_warmup_period: false,
      total_rounds_played: 0,
      user_steamid: '76561198000000007',
      user_name: 'sh1ro',
      user_team_num: 2,
      site: 'A',
    },
    {
      event_name: 'round_end',
      tick: 640 + 50 * tickRate,
      is_warmup_period: false,
      total_rounds_played: 0,
      winner: 'T',
      reason: 'bomb_exploded',
    },
    { event_name: 'round_officially_ended', tick: 640 + 53 * tickRate, is_warmup_period: false, total_rounds_played: 1 },
  ];

  const parsed = buildParsedRoundsFromCs2Events({
    events,
    playerInfo,
    tickRate,
  });

  assert.equal(parsed.rounds.length, 1);
  assert.equal(parsed.killsCount, 1);
  assert.equal(parsed.rounds[0].winnerSide, 'T');
  assert.equal(parsed.rounds[0].tScoreAfter, 1);
  assert.equal(parsed.rounds[0].ctScoreAfter, 0);

  const timeline = buildDirectorTimelineFromParsedRounds({
    fileName: 'cs2_premier.dem',
    mapName: 'de_ancient',
    tickRate,
    totalTicks: parsed.totalTicks,
    rounds: parsed.rounds,
    rawEventsCount: parsed.rawEventsCount,
    killsCount: parsed.killsCount,
  });

  assert.equal(timeline.totalRounds, 1);
  assert.equal(timeline.killsCount, 1);
  assert.ok(timeline.totalCuts >= 2, `Expected scheduled cuts for CS2 round, got ${timeline.totalCuts}`);
  const actionCut = timeline.rounds[0].cuts.find(
    (c) => c.kind === 'OPENING_DUELIST' || c.kind === 'COMBAT_ENCOUNTER',
  );
  assert.ok(actionCut);
  assert.equal(actionCut.targetName, 'donk');
  const plantCut = timeline.rounds[0].cuts.find((c) => c.kind === 'OBJECTIVE_PLANT');
  assert.ok(plantCut);
  assert.equal(plantCut.targetName, 'sh1ro');
});

test('buildParsedRoundsFromCs2Events recovers DM-preset competitive demos with stuck warmup flag and spawn waves', () => {
  const tickRate = 64;
  const playerInfo = [
    { steamid: '76561198000000001', name: 'ZywOo', team_number: 3 },
    { steamid: '76561198000000002', name: 'apEX', team_number: 3 },
    { steamid: '76561198000000006', name: 'donk', team_number: 2 },
    { steamid: '76561198000000007', name: 'sh1ro', team_number: 2 },
  ];

  // Missing round_start/round_end and is_warmup_period stuck true
  const spawnWave = (t: number) =>
    playerInfo.map((p, idx) => ({
      event_name: 'player_spawn',
      tick: t + idx * 2,
      is_warmup_period: true,
      total_rounds_played: 0,
      user_steamid: p.steamid,
      user_name: p.name,
      user_team_num: p.team_number,
    }));

  const events: Array<Record<string, unknown>> = [
    ...spawnWave(10 * tickRate),
    {
      event_name: 'player_death',
      tick: 25 * tickRate,
      is_warmup_period: true,
      total_rounds_played: 0,
      attacker_steamid: '76561198000000001',
      attacker_name: 'ZywOo',
      attacker_team_num: 3,
      user_steamid: '76561198000000006',
      user_name: 'donk',
      user_team_num: 2,
      weapon: 'weapon_awp',
    },
    ...spawnWave(70 * tickRate),
    {
      event_name: 'player_death',
      tick: 90 * tickRate,
      is_warmup_period: true,
      total_rounds_played: 1,
      attacker_steamid: '76561198000000006',
      attacker_name: 'donk',
      attacker_team_num: 2,
      user_steamid: '76561198000000001',
      user_name: 'ZywOo',
      user_team_num: 3,
      weapon: 'weapon_ak47',
    },
    {
      event_name: 'bomb_exploded',
      tick: 105 * tickRate,
      is_warmup_period: true,
      total_rounds_played: 1,
      user_steamid: '76561198000000007',
      user_name: 'sh1ro',
      user_team_num: 2,
    },
  ];

  const parsed = buildParsedRoundsFromCs2Events({
    events,
    playerInfo,
    tickRate,
    totalTicksHint: 120 * tickRate,
    teamScoreSnapshots: [
      { tick: 5 * tickRate, ctScore: 0, tScore: 0 },
      { tick: 50 * tickRate, ctScore: 1, tScore: 0 },
      { tick: 112 * tickRate, ctScore: 1, tScore: 1 },
    ],
  });

  assert.equal(parsed.rounds.length, 2);
  assert.equal(parsed.killsCount, 2);
  assert.equal(parsed.rounds[0].winnerSide, 'CT');
  assert.equal(parsed.rounds[1].winnerSide, 'T');
  assert.equal(parsed.rounds[1].ctScoreAfter, 1);
  assert.equal(parsed.rounds[1].tScoreAfter, 1);
});

test('buildParsedRoundsFromCs2Events handles same-tick deaths, exit kills, mid-match match_start restores, string win reasons, and trailing EOF stubs', () => {
  const tickRate = 64;
  const playerInfo = [
    { steamid: '76561198000000001', name: 'ZywOo', team_number: 3 },
    { steamid: '76561198000000002', name: 'apEX', team_number: 3 },
    { steamid: '76561198000000006', name: 'donk', team_number: 2 },
    { steamid: '76561198000000007', name: 'sh1ro', team_number: 2 },
  ];

  // Put round_end BEFORE player_death at the same tick to test canonical sorting too
  const r1Start = 640;
  const r1FreezeEnd = r1Start + 15 * tickRate;
  const r1End = r1FreezeEnd + 35 * tickRate;
  const r2Start = r1End + 6 * tickRate;
  const r2FreezeEnd = r2Start + 15 * tickRate;
  const r2End = r2FreezeEnd + 30 * tickRate;
  const eofStubStart = r2End + 6 * tickRate;

  const events: Array<Record<string, unknown>> = [
    // Round 1 starts 1s before round_announce_match_start
    { event_name: 'round_start', tick: r1Start, is_warmup_period: false, total_rounds_played: 0 },
    { event_name: 'round_announce_match_start', tick: r1Start + tickRate, is_warmup_period: false, total_rounds_played: 0 },
    { event_name: 'round_freeze_end', tick: r1FreezeEnd, is_warmup_period: false, total_rounds_played: 0 },
    // Same-tick round_end + bomb_exploded
    {
      event_name: 'round_end',
      tick: r1End,
      is_warmup_period: false,
      total_rounds_played: 0,
      winner: 'T',
      reason: 'bomb_exploded',
    },
    {
      event_name: 'player_death',
      tick: r1End,
      is_warmup_period: false,
      total_rounds_played: 0,
      attacker_steamid: '76561198000000006',
      attacker_name: 'donk',
      attacker_team_num: 2,
      user_steamid: '76561198000000001',
      user_name: 'ZywOo',
      user_team_num: 3,
      weapon: 'weapon_ak47',
    },
    // Exit kill 2s after round_end but before round_officially_ended
    {
      event_name: 'player_death',
      tick: r1End + 2 * tickRate,
      is_warmup_period: false,
      total_rounds_played: 0,
      attacker_steamid: '76561198000000002',
      attacker_name: 'apEX',
      attacker_team_num: 3,
      user_steamid: '76561198000000007',
      user_name: 'sh1ro',
      user_team_num: 2,
      weapon: 'weapon_m4a1_silencer',
    },
    { event_name: 'round_officially_ended', tick: r1End + 4 * tickRate, is_warmup_period: false, total_rounds_played: 1 },

    // Mid-match backup restore signal must NOT wipe Round 1
    { event_name: 'round_announce_match_start', tick: r2Start - 16, is_warmup_period: false, total_rounds_played: 1 },

    // Round 2 with string reason only (winner field missing)
    { event_name: 'round_start', tick: r2Start, is_warmup_period: false, total_rounds_played: 1 },
    { event_name: 'round_freeze_end', tick: r2FreezeEnd, is_warmup_period: false, total_rounds_played: 1 },
    {
      event_name: 'player_death',
      tick: r2FreezeEnd + 18 * tickRate,
      is_warmup_period: false,
      total_rounds_played: 1,
      attacker_steamid: '76561198000000001',
      attacker_name: 'ZywOo',
      attacker_team_num: 3,
      user_steamid: '76561198000000006',
      user_name: 'donk',
      user_team_num: 2,
      weapon: 'weapon_awp',
    },
    {
      event_name: 'round_end',
      tick: r2End,
      is_warmup_period: false,
      total_rounds_played: 1,
      reason: 'cts_win',
    },
    // Duplicate round_end at same end boundary should not increment twice
    {
      event_name: 'round_end',
      tick: r2End + 10,
      is_warmup_period: false,
      total_rounds_played: 2,
      reason: 'cts_win',
    },
    { event_name: 'round_officially_ended', tick: r2End + 4 * tickRate, is_warmup_period: false, total_rounds_played: 2 },

    // Trailing empty EOF round_start + freeze_end after match finishes (must be dropped)
    { event_name: 'round_start', tick: eofStubStart, is_warmup_period: false, total_rounds_played: 2 },
    { event_name: 'round_freeze_end', tick: eofStubStart + 5 * tickRate, is_warmup_period: false, total_rounds_played: 2 },
  ];

  const parsed = buildParsedRoundsFromCs2Events({
    events,
    playerInfo,
    tickRate,
    totalTicksHint: eofStubStart + 8 * tickRate,
  });

  assert.equal(parsed.rounds.length, 2, 'Should keep exactly 2 rounds without phantom exit-frag or EOF stub rounds');
  assert.equal(parsed.rounds[0].roundNumber, 1);
  assert.equal(parsed.rounds[0].winnerSide, 'T');
  assert.equal(parsed.rounds[0].tScoreAfter, 1);
  assert.equal(parsed.rounds[0].ctScoreAfter, 0);
  // Both Round 1 kills stay attached to Round 1
  assert.equal(parsed.rounds[0].events.filter((e) => e.kind === 'player_death').length, 2);

  assert.equal(parsed.rounds[1].roundNumber, 2);
  assert.equal(parsed.rounds[1].winnerSide, 'CT');
  assert.equal(parsed.rounds[1].ctScoreAfter, 1);
  assert.equal(parsed.rounds[1].tScoreAfter, 1);
});

test('buildParsedRoundsFromCs2Events engine reconstruction preserves 50s tactical timeouts, 0-kill save rounds, and halftime side swaps', () => {
  const tickRate = 64;
  const playerInfo = [
    { steamid: '76561198000000001', name: 'ZywOo', team_number: 3 },
    { steamid: '76561198000000006', name: 'donk', team_number: 2 },
  ];

  const events: Array<Record<string, unknown>> = [
    // Round 1 (total_rounds_played=0) with 50s tactical timeout freezetime
    { event_name: 'round_start', tick: 10 * tickRate, is_warmup_period: false, total_rounds_played: 0 },
    { event_name: 'round_freeze_end', tick: 60 * tickRate, is_warmup_period: false, total_rounds_played: 0 },
    {
      event_name: 'player_death',
      tick: 85 * tickRate,
      is_warmup_period: false,
      total_rounds_played: 0,
      attacker_steamid: '76561198000000001',
      attacker_name: 'ZywOo',
      attacker_team_num: 3,
      user_steamid: '76561198000000006',
      user_name: 'donk',
      user_team_num: 2,
      weapon: 'weapon_awp',
    },
    // Round 2: 0-kill CT save round (no combat, only round_start / freeze_end and score increment)
    { event_name: 'round_start', tick: 100 * tickRate, is_warmup_period: false, total_rounds_played: 1 },
    { event_name: 'round_freeze_end', tick: 115 * tickRate, is_warmup_period: false, total_rounds_played: 1 },
    // Round 3: Halftime swap (ZywOo now T=2, donk now CT=3); ZywOo kills donk -> T wins round 3
    { event_name: 'round_start', tick: 190 * tickRate, is_warmup_period: false, total_rounds_played: 2 },
    { event_name: 'round_freeze_end', tick: 205 * tickRate, is_warmup_period: false, total_rounds_played: 2 },
    {
      event_name: 'player_death',
      tick: 225 * tickRate,
      is_warmup_period: false,
      total_rounds_played: 2,
      attacker_steamid: '76561198000000001',
      attacker_name: 'ZywOo',
      attacker_team_num: 2,
      user_steamid: '76561198000000006',
      user_name: 'donk',
      user_team_num: 3,
      weapon: 'weapon_ak47',
    },
  ];

  // Omit round_end events to exercise reconstructRoundsFromEngineBoundaries
  const parsed = buildParsedRoundsFromCs2Events({
    events,
    playerInfo,
    tickRate,
    totalTicksHint: 250 * tickRate,
    teamScoreSnapshots: [
      { tick: 15 * tickRate, ctScore: 0, tScore: 0 },
      { tick: 95 * tickRate, ctScore: 1, tScore: 0 },
      { tick: 185 * tickRate, ctScore: 2, tScore: 0 },
      // Halftime swapped scores: old CT (2) is now T (2), old T (0) is now CT (0); plus ZywOo (now T) wins -> tScore=3, ctScore=0
      { tick: 245 * tickRate, ctScore: 0, tScore: 3 },
    ],
  });

  assert.equal(parsed.rounds.length, 3);
  assert.equal(parsed.rounds[0].freezetimeDurationSec, 50);
  assert.equal(parsed.rounds[0].winnerSide, 'CT');
  assert.equal(parsed.rounds[0].ctScoreAfter, 1);

  assert.equal(parsed.rounds[1].winnerSide, 'CT');
  assert.equal(parsed.rounds[1].ctScoreAfter, 2);
  assert.equal(parsed.rounds[1].tScoreAfter, 0);
  assert.ok(parsed.rounds[1].liveDurationSec > 0);

  assert.equal(parsed.rounds[2].winnerSide, 'T');
  assert.equal(parsed.rounds[2].ctScoreAfter, 0);
  assert.equal(parsed.rounds[2].tScoreAfter, 3);
});


