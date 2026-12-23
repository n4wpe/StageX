import test from 'node:test';
import assert from 'node:assert/strict';
import type { MatchConfig, PlayerMetadata, RawCs2GsiPayload, TeamMetadata } from '../types/stagex';
import { createInitialLiveTelemetry } from './defaultData';
import {
  advanceRoundDamageTracker,
  buildNormalizedHudState,
  createInitialRoundDamageTracker,
} from './gsiDataHandler';
import {
  computeLookAngleDeg,
  computeRadarViewportFit,
  hasLowerRadarLevel,
  isOppositeVerticalLevel,
  MAP_BOMBSITE_COORDS,
  MAP_RADAR_CALIBRATIONS,
  MAP_RADAR_VISIBLE_BOUNDS,
  normalizeRadarMapName,
  RADAR_IMAGE_SIZE,
  resolveBombsiteFromPosition,
  resolveEntityRadarLevel,
  resolveMapRadarConfig,
  shortestAngleDeltaDeg,
  worldToRadarContainerPx,
  worldToRadarCoords,
} from './radarCalibration';
import { parseRawGsiPayload } from './stagexLogic';

test('normalizeRadarMapName strips workshop prefixes and maps de_ancient_night cleanly', () => {
  assert.equal(normalizeRadarMapName('workshop/3070894998/de_ancient_night'), 'de_ancient');
  assert.equal(normalizeRadarMapName('workshop\\123456\\de_nuke'), 'de_nuke');
  assert.equal(normalizeRadarMapName('DE_ANCIENT_NIGHT'), 'de_ancient');
  assert.equal(normalizeRadarMapName('de_mirage'), 'de_mirage');
  assert.equal(normalizeRadarMapName(''), 'de_mirage');
});

test('resolveMapRadarConfig loads all 10 official map PNGs from /minimaps and toggles stacked lower decks on Nuke/Vertigo', () => {
  const expectedMaps = [
    'de_ancient',
    'de_anubis',
    'de_cache',
    'de_dust2',
    'de_inferno',
    'de_mirage',
    'de_nuke',
    'de_overpass',
    'de_train',
    'de_vertigo',
  ];

  assert.equal(Object.keys(MAP_RADAR_CALIBRATIONS).length, 10);
  assert.equal(MAP_RADAR_CALIBRATIONS.de_cbble, undefined);

  for (const map of expectedMaps) {
    assert.ok(MAP_RADAR_CALIBRATIONS[map], `Expected calibration for ${map}`);
    const upper = resolveMapRadarConfig(map, 20000);
    assert.equal(upper.normalizedMapName, map);
    assert.equal(upper.isLowerLevel, false);
    assert.equal(upper.imageUrl, `/minimaps/${map}.png`);
  }

  // Night Ancient uses daylight de_ancient radar and calibration
  const nightAncient = resolveMapRadarConfig('workshop/999/de_ancient_night', 0);
  assert.equal(nightAncient.normalizedMapName, 'de_ancient');
  assert.equal(nightAncient.imageUrl, '/minimaps/de_ancient.png');
  assert.equal(nightAncient.calibration.pos_x, -2604);
  assert.equal(nightAncient.calibration.pos_y, 1771);
  assert.equal(nightAncient.calibration.scale, 4.271);

  // Nuke lower threshold: Z < -495 (stacked single PNG)
  assert.equal(resolveMapRadarConfig('de_nuke', -400).imageUrl, '/minimaps/de_nuke.png');
  assert.equal(resolveMapRadarConfig('de_nuke', -495).isLowerLevel, false);
  const nukeLower = resolveMapRadarConfig('de_nuke', -640);
  assert.equal(nukeLower.isLowerLevel, true);
  assert.equal(nukeLower.imageUrl, '/minimaps/de_nuke.png');

  // CS2 Train is unified single-layer
  assert.equal(resolveMapRadarConfig('de_train', -220).isLowerLevel, false);
  assert.equal(resolveMapRadarConfig('de_train', -220).hasLowerDeck, false);

  // Vertigo lower threshold: Z < 11700 (stacked single PNG)
  assert.equal(resolveMapRadarConfig('de_vertigo', 11800).isLowerLevel, false);
  const vertigoLower = resolveMapRadarConfig('de_vertigo', 11520);
  assert.equal(vertigoLower.isLowerLevel, true);
  assert.equal(vertigoLower.imageUrl, '/minimaps/de_vertigo.png');
});

test('worldToRadarCoords applies official Valve scale and origin formula into 1024x1024 space', () => {
  const mirage = MAP_RADAR_CALIBRATIONS.de_mirage;
  // pos_x: -3230, pos_y: 1713, scale: 5.0
  const originPt = worldToRadarCoords(-3230, 1713, mirage);
  assert.equal(originPt.pixelX, 0);
  assert.equal(originPt.pixelY, 0);

  const centerPt = worldToRadarCoords(-3230 + 512 * 5, 1713 - 512 * 5, mirage);
  assert.equal(centerPt.pixelX, 512);
  assert.equal(centerPt.pixelY, 512);
  assert.equal(centerPt.xPct, 50);
  assert.equal(centerPt.yPct, 50);

  // Proportional 235x235 scaling and [4px, 231px] clamping
  const centerContainer = worldToRadarContainerPx(-3230 + 512 * 5, 1713 - 512 * 5, mirage, 235, 4);
  assert.equal(centerContainer.x, 117.5);
  assert.equal(centerContainer.y, 117.5);

  const farTopLeft = worldToRadarContainerPx(-99999, 99999, mirage, 235, 4);
  assert.equal(farTopLeft.x, 4);
  assert.equal(farTopLeft.y, 4);

  const farBottomRight = worldToRadarContainerPx(99999, -99999, mirage, 235, 4);
  assert.equal(farBottomRight.x, 231);
  assert.equal(farBottomRight.y, 231);

  // Stacked dual-deck maps map lower-Z entities to the lower deck half
  const nukeUpperA = worldToRadarCoords(607, -648, MAP_RADAR_CALIBRATIONS.de_nuke, -350);
  const nukeLowerB = worldToRadarCoords(607, -928, MAP_RADAR_CALIBRATIONS.de_nuke, -760);
  assert.ok(nukeUpperA.pixelY < 400, `Expected Nuke Upper A in top half, got ${nukeUpperA.pixelY}`);
  assert.ok(nukeLowerB.pixelY > 600, `Expected Nuke Lower B in bottom half, got ${nukeLowerB.pixelY}`);
});

test('isOppositeVerticalLevel, computeLookAngleDeg, and shortestAngleDeltaDeg handle floors and wrapping', () => {
  const nuke = MAP_RADAR_CALIBRATIONS.de_nuke;
  assert.equal(isOppositeVerticalLevel(-640, false, nuke), true);
  assert.equal(isOppositeVerticalLevel(-200, false, nuke), false);
  assert.equal(isOppositeVerticalLevel(-640, true, nuke), false);
  assert.equal(isOppositeVerticalLevel(-200, true, nuke), true);
  assert.equal(isOppositeVerticalLevel(0, false, MAP_RADAR_CALIBRATIONS.de_mirage), false);

  assert.equal(Math.round(computeLookAngleDeg({ x: 0, y: 1 })), 0);
  assert.equal(Math.round(computeLookAngleDeg({ x: 1, y: 0 })), 90);
  assert.equal(Math.round(computeLookAngleDeg({ x: 0, y: -1 })), 180);
  assert.equal(Math.round(computeLookAngleDeg({ x: -1, y: 0 })), -90);

  assert.equal(shortestAngleDeltaDeg(175, -175), 10);
  assert.equal(shortestAngleDeltaDeg(-175, 175), -10);
});

test('parseRawGsiPayload + tracker preserve radar positions, death X coordinates, C4 position, and active grenades', () => {
  const teams: TeamMetadata[] = [
    { id: 't1', name: 'FURIA', shortName: 'FUR', logoUrl: '', primaryColor: '#00D2FF', country: 'BR' },
    { id: 't2', name: 'IRONFIVE', shortName: 'IRN', logoUrl: '', primaryColor: '#FFB800', country: 'RU' },
  ];
  const playersMeta: PlayerMetadata[] = [
    { steamId64: '76561198000000001', alias: 'FalleN', realName: 'G', teamId: 't1', country: 'BR', role: 'IGL' },
    { steamId64: '76561198000000006', alias: 'donk', realName: 'D', teamId: 't2', country: 'RU', role: 'Entry' },
  ];
  const matchConfig: MatchConfig = {
    teamAId: 't1',
    teamBId: 't2',
    teamASide: 'CT',
    seriesFormat: 'BO3',
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
    currentMapName: 'de_nuke',
    vetoSteps: [],
  };

  const base = createInitialLiveTelemetry('de_nuke');
  let tracker = createInitialRoundDamageTracker();

  const packet1: RawCs2GsiPayload = {
    map: { name: 'workshop/123/de_ancient_night', phase: 'live', round: 3, team_ct: { score: 2 }, team_t: { score: 0 } },
    round: { phase: 'live', bomb: 'planted' },
    bomb: { state: 'planted', position: '-420.0, 120.0, 25.0' },
    grenades: {
      '901': { type: 'smoke', position: '-500.0, 300.0, 10.0', effecttime: '12.4' },
      '902': { type: 'smoke', position: '-100.0, 100.0, 10.0', effecttime: '0.0' },
      '903': {
        type: 'inferno',
        flames: {
          '0': '-350.0, 210.0, 12.0',
          '1': '-310.0, 225.0, 12.0',
        },
      },
    },
    allplayers: {
      '76561198000000001': {
        name: 'FalleN',
        observer_slot: 1,
        team: 'CT',
        position: '-600.0, 400.0, 16.0',
        forward: '0.0, 1.0, 0.0',
        state: { health: 100, armor: 100, helmet: true, money: 4000 },
      },
      '76561198000000006': {
        name: 'donk',
        observer_slot: 6,
        team: 'T',
        position: '-450.0, 180.0, 18.0',
        forward: '1.0, 0.0, 0.0',
        state: { health: 100, armor: 100, helmet: true, money: 4500 },
      },
    },
  };

  const live1 = parseRawGsiPayload(packet1, base, 1000);
  tracker = advanceRoundDamageTracker(tracker, base, live1);
  const hud1 = buildNormalizedHudState(live1, teams, playersMeta, matchConfig, tracker);

  assert.equal(hud1.normalizedMapName, 'de_ancient');
  assert.deepEqual(hud1.c4.position, { x: -420, y: 120, z: 25 });
  // Expired smoke ('902' effecttime 0.0) should be excluded; '901' and '903' retained
  assert.equal(hud1.grenades.length, 2);
  assert.equal(hud1.grenades[0].id, '901');
  assert.equal(hud1.grenades[1].flames?.length, 2);
  assert.deepEqual(hud1.teamA.players[0].position, { x: -600, y: 400, z: 16 });
  assert.deepEqual(hud1.teamA.players[0].forward, { x: 0, y: 1, z: 0 });

  // Packet 2: donk dies and position is omitted in subsequent GSI packet — deathPosition must persist!
  const packet2: RawCs2GsiPayload = {
    ...packet1,
    allplayers: {
      '76561198000000001': packet1.allplayers!['76561198000000001'],
      '76561198000000006': {
        name: 'donk',
        observer_slot: 6,
        team: 'T',
        state: { health: 0, armor: 0, helmet: false, money: 4500 },
      },
    },
  };
  const live2 = parseRawGsiPayload(packet2, live1, 2000);
  tracker = advanceRoundDamageTracker(tracker, live1, live2);
  const hud2 = buildNormalizedHudState(live2, teams, playersMeta, matchConfig, tracker);

  const deadDonk = hud2.teamB.players[0];
  assert.equal(deadDonk.isAlive, false);
  assert.deepEqual(deadDonk.deathPosition, { x: -450, y: 180, z: 18 });

  // Packet 3: New round freezetime resets deathPosition
  const packet3: RawCs2GsiPayload = {
    map: { name: 'de_ancient_night', phase: 'live', round: 4, team_ct: { score: 3 }, team_t: { score: 0 } },
    round: { phase: 'freezetime' },
    allplayers: packet1.allplayers,
  };
  const live3 = parseRawGsiPayload(packet3, live2, 3000);
  tracker = advanceRoundDamageTracker(tracker, live2, live3);
  const hud3 = buildNormalizedHudState(live3, teams, playersMeta, matchConfig, tracker);
  assert.equal(hud3.teamB.players[0].isAlive, true);
  assert.equal(hud3.teamB.players[0].deathPosition, undefined);
});

test('computeRadarViewportFit aligns visible map edges flush to header width with zero PNG-to-SVG coordinate drift', () => {
  const expectedMaps = Object.keys(MAP_RADAR_CALIBRATIONS);
  for (const map of expectedMaps) {
    assert.ok(MAP_RADAR_VISIBLE_BOUNDS[map], `Expected visible bounds for ${map}`);
    const fit = computeRadarViewportFit(map, 349);
    assert.equal(fit.widthPx, 349);
    assert.ok(fit.scale >= 1.0 && fit.scale <= 1.160001, `Expected scale in [1.0, 1.16] for ${map}, got ${fit.scale}`);

    // Verify PNG left boundary (minX) -> x = 0 and right boundary (maxX + 1) -> x = 349
    const leftScreenX = fit.translateXPx + fit.scale * ((fit.bounds.minX / RADAR_IMAGE_SIZE) * fit.widthPx);
    const rightScreenX =
      fit.translateXPx + fit.scale * (((fit.bounds.maxX + 1) / RADAR_IMAGE_SIZE) * fit.widthPx);
    const topScreenY = fit.translateYPx + fit.scale * ((fit.bounds.minY / RADAR_IMAGE_SIZE) * fit.widthPx);

    assert.ok(Math.abs(leftScreenX - 0) < 1e-6, `${map} left edge expected 0, got ${leftScreenX}`);
    assert.ok(Math.abs(rightScreenX - 349) < 1e-6, `${map} right edge expected 349, got ${rightScreenX}`);
    assert.ok(Math.abs(topScreenY - 0) < 1e-6, `${map} top edge expected 0, got ${topScreenY}`);
  }

  // Verify zero drift between raw PNG pixel coordinates and transformed SVG coordinates on de_mirage
  const mirageFit = computeRadarViewportFit('de_mirage', 316);
  const mirageCal = MAP_RADAR_CALIBRATIONS.de_mirage;
  const worldPt = { x: -1200, y: -450 };
  const rawPng = worldToRadarCoords(worldPt.x, worldPt.y, mirageCal);
  const svgPt = worldToRadarContainerPx(worldPt.x, worldPt.y, mirageCal, 1000, 8);

  const imgScreenX = mirageFit.translateXPx + mirageFit.scale * ((rawPng.pixelX / RADAR_IMAGE_SIZE) * mirageFit.widthPx);
  const imgScreenY = mirageFit.translateYPx + mirageFit.scale * ((rawPng.pixelY / RADAR_IMAGE_SIZE) * mirageFit.widthPx);
  const svgScreenX = mirageFit.translateXPx + mirageFit.scale * ((svgPt.x / 1000) * mirageFit.widthPx);
  const svgScreenY = mirageFit.translateYPx + mirageFit.scale * ((svgPt.y / 1000) * mirageFit.widthPx);

  assert.ok(Math.abs(imgScreenX - svgScreenX) < 1e-6);
  assert.ok(Math.abs(imgScreenY - svgScreenY) < 1e-6);

  // Tall maps (de_anubis) respect standalone maxCanvasHeightPx while staying edge-to-edge on widthPx
  const standaloneAnubis = computeRadarViewportFit('de_anubis', 920, 1016);
  assert.ok(standaloneAnubis.heightPx <= 1016);
  assert.ok(standaloneAnubis.widthPx < 920);
  const anubisRightX =
    standaloneAnubis.translateXPx +
    standaloneAnubis.scale * (((standaloneAnubis.bounds.maxX + 1) / RADAR_IMAGE_SIZE) * standaloneAnubis.widthPx);
  assert.ok(Math.abs(anubisRightX - standaloneAnubis.widthPx) < 1e-6);
});

test('resolveBombsiteFromPosition resolves A vs B across all 9 active CS2 maps, handles de_nuke Z-axis, and returns null on unknown maps', () => {
  const nineMaps = [
    'de_mirage',
    'de_inferno',
    'de_dust2',
    'de_nuke',
    'de_ancient',
    'de_anubis',
    'de_vertigo',
    'de_train',
    'de_overpass',
  ];

  for (const map of nineMaps) {
    const coords = MAP_BOMBSITE_COORDS[map];
    assert.ok(coords, `Expected bombsite coordinates for ${map}`);
    assert.equal(resolveBombsiteFromPosition(map, coords.A), 'A', `${map} A site`);
    assert.equal(resolveBombsiteFromPosition(map, coords.B), 'B', `${map} B site`);
  }

  // Nuke vertical Z separation (same XY, different elevation)
  assert.equal(resolveBombsiteFromPosition('de_nuke', { x: 607, y: -700, z: -380 }), 'A');
  assert.equal(resolveBombsiteFromPosition('de_nuke', { x: 607, y: -700, z: -760 }), 'B');

  // Unknown custom maps or missing coordinates safely return null -> "C4 / SITE" fallback
  assert.equal(resolveBombsiteFromPosition('de_custom_arena_v2', { x: 100, y: 200, z: 0 }), null);
  assert.equal(resolveBombsiteFromPosition('de_mirage', null), null);
});

test('parseRawGsiPayload and buildNormalizedHudState resolve bombsite via bomb.position, fallback to planter/T position, preserve across defusing, and reset between rounds', () => {
  const teams: TeamMetadata[] = [
    { id: 't1', name: 'NAVI', shortName: 'NAVI', logoUrl: '', primaryColor: '#2A76B0', country: 'UA' },
    { id: 't2', name: 'FAZE', shortName: 'FAZE', logoUrl: '', primaryColor: '#A77715', country: 'EU' },
  ];
  const playersMeta: PlayerMetadata[] = [
    { steamId64: '76561198000000001', alias: 'b1t', realName: 'V', teamId: 't1', country: 'UA', role: 'Rifler' },
    { steamId64: '76561198000000006', alias: 'karrigan', realName: 'F', teamId: 't2', country: 'DK', role: 'IGL' },
  ];
  const matchConfig: MatchConfig = {
    teamAId: 't1',
    teamBId: 't2',
    teamASide: 'CT',
    seriesFormat: 'BO3',
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
    currentMapName: 'de_mirage',
    vetoSteps: [],
  };

  const base = createInitialLiveTelemetry('de_mirage');
  const tracker = createInitialRoundDamageTracker();

  // Case 1: Planting on Mirage B with bomb.position omitted -> falls back to T player carrying weapon_c4
  const plantingPacket: RawCs2GsiPayload = {
    map: { name: 'de_mirage', phase: 'live', round: 5, team_ct: { score: 2 }, team_t: { score: 2 } },
    round: { phase: 'live' },
    bomb: { state: 'planting', countdown: '2.5', player: '76561198000000006' },
    allplayers: {
      '76561198000000001': {
        name: 'b1t',
        observer_slot: 1,
        team: 'CT',
        position: '-460, -1987, -165',
        state: { health: 100, armor: 100, helmet: true, money: 3200 },
      },
      '76561198000000006': {
        name: 'karrigan',
        observer_slot: 6,
        team: 'T',
        position: '-2010, 340, -160',
        state: { health: 100, armor: 100, helmet: true, money: 2900 },
        weapons: {
          weapon_0: { name: 'weapon_c4', type: 'C4', state: 'active' },
        },
      },
    },
  };

  const livePlanting = parseRawGsiPayload(plantingPacket, base, 1000);
  assert.equal(livePlanting.round.bombSite, 'B');

  // Case 2: Planted -> Defusing without bomb.position -> preserves 'B' site
  const defusingPacket: RawCs2GsiPayload = {
    map: { name: 'de_mirage', phase: 'live', round: 5, team_ct: { score: 2 }, team_t: { score: 2 } },
    round: { phase: 'live', bomb: 'defusing' },
    bomb: { state: 'defusing', countdown: '4.0', player: '76561198000000001' },
    allplayers: plantingPacket.allplayers,
  };
  const liveDefusing = parseRawGsiPayload(defusingPacket, livePlanting, 2000);
  const hudDefusing = buildNormalizedHudState(liveDefusing, teams, playersMeta, matchConfig, tracker);
  assert.equal(liveDefusing.round.bombSite, 'B');
  assert.equal(hudDefusing.round.bombSite, 'B');

  // Case 3: Planted on Mirage A via explicit bomb.position
  const plantedAPacket: RawCs2GsiPayload = {
    map: { name: 'de_mirage', phase: 'live', round: 6, team_ct: { score: 2 }, team_t: { score: 3 } },
    round: { phase: 'live', bomb: 'planted' },
    bomb: { state: 'planted', position: '-470, -1950, -165', countdown: '34.5' },
    allplayers: plantingPacket.allplayers,
  };
  const livePlantedA = parseRawGsiPayload(plantedAPacket, liveDefusing, 3000);
  assert.equal(livePlantedA.round.bombSite, 'A');

  // Case 4: Next round freezetime clears bombSite
  const nextRoundPacket: RawCs2GsiPayload = {
    map: { name: 'de_mirage', phase: 'live', round: 7, team_ct: { score: 2 }, team_t: { score: 4 } },
    round: { phase: 'freezetime' },
    allplayers: plantingPacket.allplayers,
  };
  const liveNext = parseRawGsiPayload(nextRoundPacket, livePlantedA, 4000);
  assert.equal(liveNext.round.bombSite, null);

  // Case 5: Unknown custom map yields null bombSite so UI shows "C4 / SITE"
  const customMapPacket: RawCs2GsiPayload = {
    map: { name: 'de_unknown_custom_map', phase: 'live', round: 1, team_ct: { score: 0 }, team_t: { score: 0 } },
    round: { phase: 'live', bomb: 'planted' },
    bomb: { state: 'planted', position: '100, 200, 0', countdown: '38.0' },
  };
  const liveCustom = parseRawGsiPayload(customMapPacket, base, 5000);
  assert.equal(liveCustom.round.bombSite, null);
});

test('hasLowerRadarLevel, resolveEntityRadarLevel, and levelOverride support dual-level side-by-side caster radars', () => {
  assert.equal(hasLowerRadarLevel('de_nuke'), true);
  assert.equal(hasLowerRadarLevel('de_vertigo'), true);
  assert.equal(hasLowerRadarLevel('de_train'), false);
  assert.equal(hasLowerRadarLevel('workshop/1234/de_nuke'), true);
  assert.equal(hasLowerRadarLevel('de_mirage'), false);
  assert.equal(hasLowerRadarLevel('de_inferno'), false);
  assert.equal(hasLowerRadarLevel('de_dust2'), false);

  // Forced upper/lower override ignores spectated Z on multi-level maps
  const forcedUpper = resolveMapRadarConfig('de_nuke', -800, 'upper');
  assert.equal(forcedUpper.isLowerLevel, false);
  assert.equal(forcedUpper.hasLowerDeck, true);
  assert.equal(forcedUpper.imageUrl, '/minimaps/de_nuke.png');

  const forcedLower = resolveMapRadarConfig('de_nuke', -100, 'lower');
  assert.equal(forcedLower.isLowerLevel, true);
  assert.equal(forcedLower.hasLowerDeck, true);
  assert.equal(forcedLower.imageUrl, '/minimaps/de_nuke.png');

  // Deck-specific viewport fit crops Upper vs Lower cleanly on stacked radars
  const nukeUpperFit = computeRadarViewportFit('de_nuke', 420, undefined, 'upper');
  const nukeLowerFit = computeRadarViewportFit('de_nuke', 420, undefined, 'lower');
  assert.ok(nukeUpperFit.bounds.maxY < 560);
  assert.ok(nukeLowerFit.bounds.minY > 540);

  // Single-level maps ignore lower override safely
  const mirageLowerAttempt = resolveMapRadarConfig('de_mirage', -999, 'lower');
  assert.equal(mirageLowerAttempt.isLowerLevel, false);
  assert.equal(mirageLowerAttempt.hasLowerDeck, false);
  assert.equal(mirageLowerAttempt.imageUrl, '/minimaps/de_mirage.png');

  // Entity deck classification
  assert.equal(resolveEntityRadarLevel(-350, MAP_RADAR_CALIBRATIONS.de_nuke), 'upper');
  assert.equal(resolveEntityRadarLevel(-760, MAP_RADAR_CALIBRATIONS.de_nuke), 'lower');
  assert.equal(resolveEntityRadarLevel(undefined, MAP_RADAR_CALIBRATIONS.de_nuke), 'upper');
  assert.equal(resolveEntityRadarLevel(11780, MAP_RADAR_CALIBRATIONS.de_vertigo), 'upper');
  assert.equal(resolveEntityRadarLevel(11520, MAP_RADAR_CALIBRATIONS.de_vertigo), 'lower');
  assert.equal(resolveEntityRadarLevel(-900, MAP_RADAR_CALIBRATIONS.de_mirage), 'upper');
});


