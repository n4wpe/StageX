import test from 'node:test';
import assert from 'node:assert/strict';
import {
  composeDynamicScene,
  shouldAutoHideDynamicScene,
  shouldAutoTakeNewCompositionLive,
} from './sceneComposerEngine';
import { isTwoZoneEslScene, sanitizeBroadcastScene } from './stagexLogic';
import type { PlayerMetadata, TeamMetadata } from '../types/stagex';

const TEST_TEAMS: TeamMetadata[] = [
  {
    id: 'navi',
    name: 'Natus Vincere',
    shortName: 'NAVI',
    country: 'UA',
    primaryColor: '#F5C400',
    logoUrl: '/uploads/navi.png',
  },
  {
    id: 'faze',
    name: 'FaZe Clan',
    shortName: 'FAZE',
    country: 'EU',
    primaryColor: '#E11D48',
    logoUrl: '/uploads/faze.png',
  },
  {
    id: 'spirit',
    name: 'Team Spirit',
    shortName: 'SPIRIT',
    country: 'RU',
    primaryColor: '#38BDF8',
    logoUrl: '/uploads/spirit.png',
  },
];

const TEST_PLAYERS: PlayerMetadata[] = [
  {
    steamId64: '76561198862597812',
    alias: 'donk',
    realName: 'Danil Kryshkovets',
    country: 'RU',
    teamId: 'spirit',
    role: 'Entry',
    avatarUrl: '/uploads/donk.png',
  },
];

test('DYNAMIC_SCENE is registered as a valid two-zone ESL broadcast scene', () => {
  assert.equal(sanitizeBroadcastScene('DYNAMIC_SCENE'), 'DYNAMIC_SCENE');
  assert.equal(sanitizeBroadcastScene('scene_composer'), 'DYNAMIC_SCENE');
  assert.equal(isTwoZoneEslScene('DYNAMIC_SCENE'), true);
});

test('extracts NAVI vs FaZe logos, percentages (68.8% vs 51.1%), trophy counts (0 vs 4 events), and highlight badges', () => {
  const scene = composeDynamicScene({
    title: 'DOMINANCE VS SILVERWARE',
    context:
      'NAVI wins 68.8% of the rounds they played so far this year, winning 0 events while FaZe 51.1% winning 4 events',
    teams: TEST_TEAMS,
    players: TEST_PLAYERS,
    layoutVariantIndex: 0,
  });

  assert.equal(scene.entities.length, 2);
  assert.equal(scene.entities[0].shortName, 'NAVI');
  assert.equal(scene.entities[0].logoUrl, '/uploads/navi.png');
  assert.equal(scene.entities[1].shortName, 'FAZE');
  assert.equal(scene.entities[1].logoUrl, '/uploads/faze.png');

  const pctBlock = scene.blocks.find((b) => b.type === 'percentage_comparison');
  assert.ok(pctBlock && pctBlock.type === 'percentage_comparison');
  assert.equal(pctBlock.valueA, '68.8%');
  assert.equal(pctBlock.valueB, '51.1%');
  assert.equal(pctBlock.leader, 'A');
  assert.equal(pctBlock.deltaLabel, 'NAVI +17.7%');

  const trophyBlock = scene.blocks.find((b) => b.type === 'trophy_counter');
  assert.ok(trophyBlock && trophyBlock.type === 'trophy_counter');
  assert.equal(trophyBlock.countA, 0);
  assert.equal(trophyBlock.countB, 4);
  assert.equal(trophyBlock.leader, 'B');

  assert.ok(scene.highlightBadges && scene.highlightBadges.length >= 2);
  assert.ok(scene.highlightBadges.includes('NAVI +17.7%'));
});

test('extracts written trophy counts, rankings, and preserves unpaired stats alongside paired comparisons', () => {
  const scene = composeDynamicScene({
    title: 'TITLE RACE TELEMETRY',
    context:
      'NAVI holds 68.8% round win rate with zero events and a 7-map win streak while FaZe sits at 51.1% with four events as #1 in the world',
    teams: TEST_TEAMS,
    players: TEST_PLAYERS,
    layoutVariantIndex: 0,
  });

  const trophyBlock = scene.blocks.find((b) => b.type === 'trophy_counter');
  assert.ok(trophyBlock && trophyBlock.type === 'trophy_counter');
  assert.equal(trophyBlock.countA, 0);
  assert.equal(trophyBlock.countB, 4);

  const heroBlocks = scene.blocks.filter((b) => b.type === 'hero_stat');
  assert.ok(heroBlocks.length >= 2, 'Unpaired streak and world rank must be preserved as visual hero_stat blocks');
  const heroValues = heroBlocks.map((b) => (b.type === 'hero_stat' ? b.value : ''));
  assert.ok(heroValues.includes('7'));
  assert.ok(heroValues.includes('#1'));
});

test('never produces a plain text-only scene even for purely qualitative narrative input without numbers', () => {
  const scene = composeDynamicScene({
    title: 'GRAND FINAL DECIDER',
    context:
      'Both rosters collide on Inferno in the playoffs with championship momentum and CT fortress control on the line',
    teams: TEST_TEAMS,
    players: TEST_PLAYERS,
    layoutVariantIndex: 0,
  });

  const visualGraphicBlocks = scene.blocks.filter(
    (b) =>
      b.type === 'percentage_comparison' ||
      b.type === 'trophy_counter' ||
      b.type === 'metric_comparison' ||
      b.type === 'hero_stat',
  );
  assert.ok(
    visualGraphicBlocks.length >= 2,
    'Purely qualitative text must still synthesize visual hero graphic blocks',
  );
  assert.ok(scene.maps.length === 1 && scene.maps[0].displayName === 'INFERNO');
  assert.ok(scene.highlightBadges && scene.highlightBadges.length >= 2);
});

test('extracts player portraits, map artwork, ratings, and streaks for single-entity stories', () => {
  const scene = composeDynamicScene({
    title: 'MIRAGE MASTERCLASS',
    context: 'donk averages 1.44 rating and 101.8 ADR on Mirage across an 8-map win streak',
    teams: TEST_TEAMS,
    players: TEST_PLAYERS,
    layoutVariantIndex: 0,
  });

  assert.equal(scene.entities.length, 1);
  assert.equal(scene.entities[0].kind, 'player');
  assert.equal(scene.entities[0].name, 'donk');
  assert.equal(scene.entities[0].avatarUrl, '/uploads/donk.png');
  assert.equal(scene.maps.length, 1);
  assert.equal(scene.maps[0].thumbnailUrl, '/mapscreenshot/de_mirage.png');

  const statValues = scene.extractedStats.map((s) => s.displayValue);
  assert.ok(statValues.includes('1.44'));
  assert.ok(statValues.includes('101.8'));
  assert.ok(statValues.includes('8'));
});

test('Regenerate Layout cycles cleanly across all 4 distinct spatial layouts for identical input', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 4; i++) {
    const comp = composeDynamicScene({
      title: 'DOMINANCE VS SILVERWARE',
      context:
        'NAVI wins 68.8% of the rounds they played so far this year, winning 0 events while FaZe 51.1% winning 4 events',
      teams: TEST_TEAMS,
      players: TEST_PLAYERS,
      layoutVariantIndex: i,
    });
    seen.add(comp.layoutStyle);
  }
  assert.equal(seen.size, 4);
});

test('shouldAutoHideDynamicScene triggers only on transition into live round when enabled', () => {
  assert.equal(
    shouldAutoHideDynamicScene({
      activeScene: 'DYNAMIC_SCENE',
      autoHideEnabled: true,
      prevRoundPhase: 'freezetime',
      nextRoundPhase: 'live',
    }),
    true,
  );
  assert.equal(
    shouldAutoHideDynamicScene({
      activeScene: 'DYNAMIC_SCENE',
      autoHideEnabled: false,
      prevRoundPhase: 'freezetime',
      nextRoundPhase: 'live',
    }),
    false,
  );
  assert.equal(
    shouldAutoHideDynamicScene({
      activeScene: 'DYNAMIC_SCENE',
      autoHideEnabled: true,
      prevRoundPhase: 'live',
      nextRoundPhase: 'live',
    }),
    false,
  );
});

test('shouldAutoTakeNewCompositionLive triggers only when newly composed context differs from previous scene', () => {
  assert.equal(
    shouldAutoTakeNewCompositionLive(
      { context: 'NAVI wins 68.8% of rounds winning 0 events while FaZe 51.1% winning 4 events' },
      { context: 'Team Spirit holds a 76.4% map win rate on Mirage across an 8-map win streak' },
    ),
    true,
  );
  assert.equal(
    shouldAutoTakeNewCompositionLive(
      { context: 'NAVI wins 68.8% of rounds' },
      { context: '  navi wins 68.8%   of rounds ' },
    ),
    false,
  );
  assert.equal(
    shouldAutoTakeNewCompositionLive(
      { context: 'NAVI wins 68.8% of rounds' },
      { context: '   ' },
    ),
    false,
  );
});
