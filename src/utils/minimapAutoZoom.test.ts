import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_PLAYER_CIRCLE_RADIUS,
  STANDALONE_PLAYER_CIRCLE_RADIUS,
  computeMinimapHotZoneTransform,
  computePlayerSlotFontSize,
  resolveMinimapPlayerCircleGeometry,
} from './minimapAutoZoom';
import { MINIMAP_RADAR_ZOOM } from './minimapGrenades';

test('computePlayerSlotFontSize and resolveMinimapPlayerCircleGeometry size HUD vs Standalone markers cleanly', () => {
  assert.equal(BASE_PLAYER_CIRCLE_RADIUS, 25);
  assert.equal(STANDALONE_PLAYER_CIRCLE_RADIUS, 12);

  const hudGeom = resolveMinimapPlayerCircleGeometry(false);
  assert.equal(hudGeom.circleRadius, 25);
  assert.equal(hudGeom.spectatedRingRadius, 31);
  assert.equal(hudGeom.slotFontSize, 44);
  assert.equal(computePlayerSlotFontSize(25), 44);

  const standaloneGeom = resolveMinimapPlayerCircleGeometry(true);
  assert.equal(standaloneGeom.circleRadius, 12);
  assert.equal(standaloneGeom.spectatedRingRadius, 16);
  assert.equal(standaloneGeom.slotFontSize, 21.12);
  assert.ok(Math.abs(standaloneGeom.triTipY) < Math.abs(hudGeom.triTipY));
  assert.ok(standaloneGeom.triHalfW < hudGeom.triHalfW);
});

test('computeMinimapHotZoneTransform resets to 1.0x when disabled or in freezetime, and zooms smoothly on live clustered combat/C4', () => {
  assert.equal(MINIMAP_RADAR_ZOOM, 1.0);

  const tightCluster = [
    { steamId64: 'ct1', teamSide: 'CT' as const, x: 880, y: 120 },
    { steamId64: 't1', teamSide: 'T' as const, x: 860, y: 145 },
  ];

  // Disabled -> always 1.0x
  const disabledRes = computeMinimapHotZoneTransform({
    enabled: false,
    roundPhase: 'live',
    alivePlayers: tightCluster,
    c4SvgPos: { x: 870, y: 135 },
    c4State: 'planted',
    canvasWidthPx: 306,
    canvasHeightPx: 282,
  });
  assert.equal(disabledRes.isHotZoneActive, false);
  assert.equal(disabledRes.hotZoneZoom, 1.0);
  assert.equal(disabledRes.panXPx, 0);
  assert.equal(disabledRes.panYPx, 0);

  // Freezetime -> always 1.0x so casters see full tactical setup
  const freezeRes = computeMinimapHotZoneTransform({
    enabled: true,
    roundPhase: 'freezetime',
    alivePlayers: tightCluster,
    c4SvgPos: { x: 870, y: 135 },
    c4State: null,
    canvasWidthPx: 306,
    canvasHeightPx: 282,
  });
  assert.equal(freezeRes.isHotZoneActive, false);
  assert.equal(freezeRes.hotZoneZoom, 1.0);
  assert.equal(freezeRes.markerScale, 1.0);

  // Live tight cluster + planted C4 -> zooms in, obeys maxZoom, clamps pan with zero dead space
  const liveRes = computeMinimapHotZoneTransform({
    enabled: true,
    roundPhase: 'live',
    alivePlayers: tightCluster,
    c4SvgPos: { x: 870, y: 135 },
    c4State: 'planted',
    maxZoom: 1.85,
    canvasWidthPx: 306,
    canvasHeightPx: 282,
  });
  assert.equal(liveRes.isHotZoneActive, true);
  assert.ok(liveRes.hotZoneZoom > 1.2 && liveRes.hotZoneZoom <= 1.85);
  assert.ok(liveRes.panXPx <= 0 && liveRes.panXPx >= 306 * (1 - liveRes.hotZoneZoom) - 1e-6);
  assert.ok(liveRes.panYPx <= 0 && liveRes.panYPx >= 282 * (1 - liveRes.hotZoneZoom) - 1e-6);
  assert.ok(liveRes.markerScale < 1.0 && liveRes.markerScale > 0.5);

  // Wide map spread -> stays unzoomed at 1.0x
  const wideSpread = [
    { steamId64: 'ct1', teamSide: 'CT' as const, x: 90, y: 100 },
    { steamId64: 't1', teamSide: 'T' as const, x: 910, y: 900 },
  ];
  const wideRes = computeMinimapHotZoneTransform({
    enabled: true,
    roundPhase: 'live',
    alivePlayers: wideSpread,
    canvasWidthPx: 306,
    canvasHeightPx: 282,
  });
  assert.equal(wideRes.isHotZoneActive, false);
  assert.equal(wideRes.hotZoneZoom, 1.0);
});

