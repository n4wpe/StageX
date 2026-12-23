import test from 'node:test';
import assert from 'node:assert/strict';
import { analysePreParsedDemoJsonText } from './preParsedJsonAnalyser';

test('preParsedJsonAnalyser: analyses StageX ParsedDemoMatchReport JSON with camera cuts, fight heats, and utility timelines', () => {
  const sampleReport = {
    matchMetadata: {
      engine: 'SOURCE2',
      magic: 'PBDEMS2',
      fileName: 'grand-final-mirage.dem',
      mapName: 'de_mirage',
      serverTickrate: 64,
      playbackTimeSec: 1875,
      durationSec: 1875,
      totalTicks: 120000,
      ctScore: 13,
      tScore: 10,
      halfTimeScore: null,
      parsedAt: new Date().toISOString(),
    },
    players: [
      { steamId64: '76561198000000001', name: 'jL', team: 'T' },
      { steamId64: '76561198000000002', name: 'b1t', team: 'T' },
      { steamId64: '76561198000000006', name: 'ropz', team: 'CT' },
      { steamId64: '76561198000000007', name: 'broky', team: 'CT' },
    ],
    rounds: [
      {
        roundNumber: 1,
        winner: 'T',
        winReason: 'elimination',
        startTick: 1000,
        freezeEndTick: 1960,
        endTick: 5160,
        durationSec: 50,
        ctScoreBefore: 0,
        tScoreBefore: 0,
        ctScoreAfter: 0,
        tScoreAfter: 1,
        teamEconomy: {
          ctEquipmentValue: 4000,
          tEquipmentValue: 4200,
          ctCashSpent: 3800,
          tCashSpent: 4000,
        },
      },
    ],
    combatEvents: [
      {
        tick: 3200,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'damage',
        attackerSteamId64: '76561198000000001',
        attackerName: 'jL',
        victimSteamId64: '76561198000000006',
        victimName: 'ropz',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
      {
        tick: 3240,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000001',
        attackerName: 'jL',
        victimSteamId64: '76561198000000006',
        victimName: 'ropz',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: true,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
      {
        tick: 3368,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000001',
        attackerName: 'jL',
        victimSteamId64: '76561198000000007',
        victimName: 'broky',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: false,
        wallbangCount: 0,
        throughSmoke: false,
        blind: true,
        noScope: false,
        hitgroup: 'chest',
      },
    ],
    utilityAndBombEvents: [
      {
        tick: 2880,
        roundNumber: 1,
        kind: 'smoke_detonate',
        actorSteamId64: '76561198000000001',
        actorName: 'jL',
        position: { x: 100, y: 200, z: 0 },
      },
      {
        tick: 2944,
        roundNumber: 1,
        kind: 'flash_detonate',
        actorSteamId64: '76561198000000002',
        actorName: 'b1t',
        position: { x: 110, y: 210, z: 0 },
      },
      {
        tick: 2990,
        roundNumber: 1,
        kind: 'molotov_detonate',
        actorSteamId64: '76561198000000001',
        actorName: 'jL',
        position: { x: 120, y: 220, z: 0 },
      },
      {
        tick: 3000,
        roundNumber: 1,
        kind: 'player_blind',
        actorSteamId64: '76561198000000002',
        actorName: 'b1t',
        victimSteamId64: '76561198000000006',
        victimName: 'ropz',
        blindDurationSec: 2.6,
      },
      {
        tick: 3880,
        roundNumber: 1,
        kind: 'bomb_plant',
        actorSteamId64: '76561198000000002',
        actorName: 'b1t',
        site: 'A',
      },
    ],
    playerTelemetry: [],
  };

  const analysed = analysePreParsedDemoJsonText(JSON.stringify(sampleReport), 'mirage-report.json');
  assert.equal(analysed.detectedFormat, 'parsed_demo_report');
  assert.equal(analysed.timeline.mapName, 'de_mirage');
  assert.equal(analysed.timeline.totalRounds, 1);
  assert.equal(analysed.killsCount, 2);
  assert.ok(analysed.utilityCount >= 3, 'Should capture all utility events');

  const r1 = analysed.timeline.rounds[0];
  assert.ok(r1.cuts.length >= 2, 'Should generate camera cuts for round 1');
  assert.ok(r1.fightHeat, 'Should compute fightHeat summary');
  assert.equal(r1.fightHeat.totalKills, 2);
  assert.equal(r1.fightHeat.headshotKills, 1);
  assert.equal(r1.fightHeat.specialKillsCount, 2);
  assert.ok(r1.fightHeat.peakHeat > 0);
  assert.ok(r1.fightHeat.buckets.length > 0);
  assert.ok(r1.utilityTimeline && r1.utilityTimeline.length >= 3);
  assert.ok(r1.utilityWaves && r1.utilityWaves.length >= 1, 'Should detect T execute utility wave');
  assert.equal(r1.utilityWaves[0].teamSide, 'T');
});

test('preParsedJsonAnalyser: analyses generic third-party parser JSON and strips prototype pollution keys', () => {
  const genericJson = JSON.stringify({
    mapName: 'de_inferno',
    tickrate: 64,
    __proto__: { polluted: true },
    rounds: [
      {
        round: 1,
        duration: 45,
        winner: 'CT',
        kills: [
          {
            time: 18.5,
            attackerName: 'ZywOo',
            attackerSide: 'CT',
            victimName: 'NiKo',
            victimSide: 'T',
            weapon: 'awp',
            headshot: true,
          },
        ],
        smokes: [{ time: 12.0, playerName: 'apEX', side: 'CT' }],
        flashes: [{ time: 13.0, playerName: 'flameZ', side: 'CT' }],
      },
    ],
  });

  const analysed = analysePreParsedDemoJsonText(genericJson, 'inferno-generic.json');
  assert.equal(analysed.detectedFormat, 'generic_events_json');
  assert.equal(analysed.timeline.mapName, 'de_inferno');
  assert.equal(analysed.timeline.totalRounds, 1);
  assert.equal(analysed.killsCount, 1);
  assert.equal(analysed.utilityCount, 2);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('preParsedJsonAnalyser: rejects invalid or empty JSON cleanly', () => {
  assert.throws(() => analysePreParsedDemoJsonText('{not valid json', 'bad.json'), /Invalid JSON/);
  assert.throws(() => analysePreParsedDemoJsonText('{}', 'empty.json'), /No recognizable rounds/i);
});
