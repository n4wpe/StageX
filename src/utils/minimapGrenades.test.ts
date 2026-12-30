import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveGrenadeState, TeamSide } from '../types/stagex';
import {
  CT_DECOY_RIM_COLOR,
  CT_FIRE_RIM_COLOR,
  CT_PROJECTILE_TINT_COLOR,
  CT_SMOKE_RIM_COLOR,
  FIRE_EXIT_DURATION_MS,
  FIRE_PATCH_ENTER_DURATION_MS,
  FLASH_DETONATION_DURATION_MS,
  HE_DETONATION_DURATION_MS,
  MINIMAP_GRENADE_ICON_SVG_SIZE_HUD,
  MINIMAP_GRENADE_ICON_SVG_SIZE_STANDALONE,
  MINIMAP_RADAR_ZOOM,
  NEUTRAL_DECOY_RIM_COLOR,
  NEUTRAL_PROJECTILE_TINT_COLOR,
  NEUTRAL_SMOKE_RIM_COLOR,
  RADAR_PREVIEW_SHOWCASE_CYCLE_MS,
  SMOKE_BLOOM_DURATION_MS,
  SMOKE_EXIT_DURATION_MS,
  STALE_AIRBORNE_FLASH_HE_NO_TICK_MS,
  STALE_AIRBORNE_GRENADE_MS,
  STALE_AIRBORNE_SMOKE_FIRE_MS,
  TRAIL_FADE_DURATION_MS,
  T_DECOY_RIM_COLOR,
  T_FIRE_RIM_COLOR,
  T_PROJECTILE_TINT_COLOR,
  T_SMOKE_RIM_COLOR,
  buildRadarPreviewShowcaseFrame,
  buildRadarPreviewUtilityGrenades,
  buildSmoothSvgTrailPath,
  computeFlameCentroid,
  computeFlightTrailAngleDeg,
  computeSmokeBloomProgress,
  computeSmokeDissipationOpacity,
  computeSmokeRightWipeProgress,
  createInitialMinimapGrenadeTracker,
  purgeStaleMinimapGrenades,
  resolveDecoyVisualMeta,
  resolveFirebombIconUrl,
  resolveFirebombVariant,
  resolveGrenadeTrailPoints,
  resolveProjectileTeamTint,
  resolveSmokeVisualMeta,
  stepMinimapGrenadeTracker,
} from './minimapGrenades';
import { createInitialLiveTelemetry } from './defaultData';
import { parseGrenadesDictionary } from './gsiDataHandler';
import { parseRawGsiPayload, parseRawGrenades } from './stagexLogic';

test('MINIMAP_RADAR_ZOOM stays locked at 1.0x full-map overview', () => {
  assert.equal(MINIMAP_RADAR_ZOOM, 1.0);
});

test('parseRawGrenades retains incgrenade vs molotov subType and flash/hegrenade aliases', () => {
  const parsed = parseRawGrenades({
    '101': { type: 'incgrenade', owner: '76561198000000001', position: '-500, 100, 10' },
    '102': { type: 'molotov', owner: '76561198000000006', position: '-400, 200, 10' },
    '103': { type: 'flashbang', position: '-300, 150, 20', velocity: '100, 50, 0' },
    '104': { type: 'hegrenade', position: '-200, 180, 20', velocity: '90, 40, 0' },
  });

  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].subType, 'incgrenade');
  assert.equal(parsed[1].subType, 'molotov');
  assert.equal(parsed[2].type, 'flash');
  assert.equal(parsed[3].type, 'he');
});

test('stepMinimapGrenadeTracker fires flash (250ms) and HE (300ms) detonations strictly ONCE per grenade ID', () => {
  let state = createInitialMinimapGrenadeTracker();

  const airborneFlash: LiveGrenadeState = {
    id: 'flash-1',
    type: 'flash',
    position: { x: -1200, y: 300, z: 40 },
    effectTimeSec: 0,
  };
  const airborneHe: LiveGrenadeState = {
    id: 'he-1',
    type: 'he',
    position: { x: -800, y: -150, z: 30 },
    effectTimeSec: 0,
  };

  // Tick 1: Both airborne -> zero detonations
  state = stepMinimapGrenadeTracker(state, [airborneFlash, airborneHe], 'live', 1000);
  assert.equal(state.activeDetonations.length, 0);

  // Tick 2: Both disappear after exploding in live round -> 1 detonation each!
  state = stepMinimapGrenadeTracker(state, [], 'live', 1050);
  assert.equal(state.activeDetonations.length, 2);
  const flashEv = state.activeDetonations.find((d) => d.id === 'flash-1');
  const heEv = state.activeDetonations.find((d) => d.id === 'he-1');
  assert.ok(flashEv);
  assert.ok(heEv);
  assert.equal(flashEv.durationMs, FLASH_DETONATION_DURATION_MS);
  assert.equal(heEv.durationMs, HE_DETONATION_DURATION_MS);

  // Tick 3: Duplicate GSI packet reports flash-1 with effectTimeSec > 0 -> MUST NOT re-trigger!
  state = stepMinimapGrenadeTracker(
    state,
    [{ ...airborneFlash, effectTimeSec: 0.4 }],
    'live',
    1120,
  );
  assert.equal(state.activeDetonations.filter((d) => d.id === 'flash-1').length, 1);

  // Tick 4: After flash expires, HE remains active until HE_DETONATION_DURATION_MS
  state = stepMinimapGrenadeTracker(
    state,
    [],
    'live',
    1050 + FLASH_DETONATION_DURATION_MS + 10,
  );
  assert.equal(state.activeDetonations.some((d) => d.id === 'flash-1'), false);
  assert.equal(state.activeDetonations.some((d) => d.id === 'he-1'), true);

  // Tick 5: Freezetime reset with empty grenades clears triggered history safely
  state = stepMinimapGrenadeTracker(state, [], 'freezetime', 1500);
  assert.equal(state.triggeredDetonationIds.size, 0);
});

test('smoke bloom ease-out runs 0 -> 1 over 450ms and holds steady afterwards', () => {
  let state = createInitialMinimapGrenadeTracker();
  const airborneSmoke: LiveGrenadeState = {
    id: 'smoke-1',
    type: 'smoke',
    position: { x: -1000, y: 200, z: 10 },
    velocity: { x: 100, y: 0, z: 0 },
    effectTimeSec: 0,
  };

  state = stepMinimapGrenadeTracker(state, [airborneSmoke], 'live', 2000);
  assert.equal(state.smokeBloomStartMsById.has('smoke-1'), false);

  state = stepMinimapGrenadeTracker(
    state,
    [{ ...airborneSmoke, effectTimeSec: 18.0 }],
    'live',
    2100,
  );
  const startMs = state.smokeBloomStartMsById.get('smoke-1');
  assert.equal(startMs, 2100);
  assert.equal(computeSmokeBloomProgress(startMs, 2100), 0);
  const midProgress = computeSmokeBloomProgress(startMs, 2100 + SMOKE_BLOOM_DURATION_MS / 2);
  assert.ok(midProgress > 0.7 && midProgress < 1);
  assert.equal(computeSmokeBloomProgress(startMs, 2100 + SMOKE_BLOOM_DURATION_MS + 500), 1);
});

test('resolveFirebombIconUrl and computeFlameCentroid choose proper SVGs and center coords', () => {
  const sides = new Map<string, TeamSide>([
    ['ct1', 'CT'],
    ['t1', 'T'],
  ]);

  assert.equal(
    resolveFirebombIconUrl({ subType: 'incgrenade', ownerSteamId64: 't1' }, sides),
    '/icons/incendiarygrenade.svg',
  );
  assert.equal(
    resolveFirebombIconUrl({ subType: 'molotov', ownerSteamId64: 'ct1' }, sides),
    '/icons/molotov.svg',
  );
  assert.equal(
    resolveFirebombIconUrl({ ownerSteamId64: 'ct1' }, sides),
    '/icons/incendiarygrenade.svg',
  );
  assert.equal(
    resolveFirebombIconUrl({ ownerSteamId64: 't1' }, sides),
    '/icons/molotov.svg',
  );

  const centroid = computeFlameCentroid([
    { x: -100, y: 200, z: 10 },
    { x: -200, y: 400, z: 20 },
  ]);
  assert.deepEqual(centroid, { x: -150, y: 300, z: 15 });
  assert.equal(computeFlameCentroid([]), null);
});

test('parseRawGsiPayload clears active grenades when CS2 omits grenades key on full spectator tick after HE explosion', () => {
  const base = createInitialLiveTelemetry('de_mirage');
  const tick1 = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 3 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': { name: 'Alpha', team: 'CT', observer_slot: 1, state: { health: 100 } },
      },
      grenades: {
        '555': { type: 'frag', position: '-600, 120, 20', velocity: '150, 10, 5' },
      },
    },
    base,
    10_000,
  );
  assert.equal(tick1.grenades?.length, 1);
  assert.equal(tick1.grenades?.[0].type, 'he');

  // Next full spectator tick omits `grenades` completely after the HE explodes
  const tick2 = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 3 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': { name: 'Alpha', team: 'CT', observer_slot: 1, state: { health: 100 } },
      },
    },
    tick1,
    10_120,
  );
  assert.deepEqual(tick2.grenades, []);
});

test('HE frag grenade hides immediately on detonation/disappearance or 150ms stationary timeout and fires 300ms shockwave once', () => {
  assert.equal(STALE_AIRBORNE_GRENADE_MS, 150);
  let state = createInitialMinimapGrenadeTracker();

  const heMoving1: LiveGrenadeState = {
    id: 'he-freeze-test',
    type: 'he',
    position: { x: -500, y: 200, z: 40 },
    velocity: { x: 180, y: 30, z: 0 },
    effectTimeSec: 0,
  };

  // In flight -> visible
  state = stepMinimapGrenadeTracker(state, [heMoving1], 'live', 5000);
  assert.equal(state.visibleAirborneFlashHe.length, 1);
  assert.equal(state.activeDetonations.length, 0);

  // Same position with zero velocity for 160ms (> 150ms timeout) -> hidden immediately & one-shot 300ms HE shockwave fires
  const heFrozen: LiveGrenadeState = {
    ...heMoving1,
    velocity: { x: 0, y: 0, z: 0 },
  };
  state = stepMinimapGrenadeTracker(state, [heFrozen], 'live', 5160);
  assert.equal(state.visibleAirborneFlashHe.length, 0);
  assert.equal(state.activeDetonations.length, 1);
  assert.equal(state.activeDetonations[0].type, 'he');
  assert.equal(state.activeDetonations[0].durationMs, HE_DETONATION_DURATION_MS);

  // Repeated stale GSI packet for same frozen ID -> stays hidden & never re-triggers shockwave
  state = stepMinimapGrenadeTracker(state, [heFrozen], 'live', 5240);
  assert.equal(state.visibleAirborneFlashHe.length, 0);
  assert.equal(state.activeDetonations.length, 1);

  // After HE shockwave duration completes, purgeStaleMinimapGrenades removes it cleanly
  const purged = purgeStaleMinimapGrenades(
    state,
    'live',
    5160 + HE_DETONATION_DURATION_MS + 10,
  );
  assert.equal(purged.changed, true);
  assert.equal(purged.state.activeDetonations.length, 0);
});

test('purgeStaleMinimapGrenades keeps moving airborne HE alive across >150ms GSI gaps and auto-expires after 900ms with a velocity fading trail', () => {
  assert.equal(STALE_AIRBORNE_FLASH_HE_NO_TICK_MS, 900);
  let state = createInitialMinimapGrenadeTracker();
  const heAirborne: LiveGrenadeState = {
    id: 'he-no-tick',
    type: 'he',
    ownerSteamId64: 'ct1',
    position: { x: -420, y: 180, z: 32 },
    velocity: { x: 180, y: 40, z: 0 },
    effectTimeSec: 0,
  };

  state = stepMinimapGrenadeTracker(state, [heAirborne], 'live', 8000);
  assert.equal(state.visibleAirborneFlashHe.length, 1);
  assert.equal(state.airborneTrailsById.has('he-no-tick'), true);

  // 240ms later (> 150ms stationary window): moving HE stays airborne and retains its trail
  const check240 = purgeStaleMinimapGrenades(state, 'live', 8240);
  assert.equal(check240.changed, false);
  assert.equal(check240.state.visibleAirborneFlashHe.length, 1);
  assert.equal(check240.state.expiredAirborneIds.has('he-no-tick'), false);
  assert.equal(check240.state.airborneTrailsById.has('he-no-tick'), true);

  // Past STALE_AIRBORNE_FLASH_HE_NO_TICK_MS (900ms) with no ticks: auto-expired, HE detonation spawned, and velocity-derived fading trail archived
  const check920 = purgeStaleMinimapGrenades(
    check240.state,
    'live',
    8000 + STALE_AIRBORNE_FLASH_HE_NO_TICK_MS + 20,
  );
  assert.equal(check920.changed, true);
  assert.equal(check920.state.visibleAirborneFlashHe.length, 0);
  assert.equal(check920.state.activeDetonations.length, 1);
  assert.equal(check920.state.activeDetonations[0].id, 'he-no-tick');
  assert.equal(check920.state.fadingTrails.length, 1);
  assert.equal(check920.state.fadingTrails[0].id, 'he-no-tick');
  assert.ok(check920.state.fadingTrails[0].points.length >= 2);
});

test('HE grenade aliases parse cleanly and multi-tick HE trajectory survives >150ms GSI intervals and archives into fadingTrails on detonation', () => {
  const rawHeAliases = {
    '301': { type: 'frag', owner: 'ct1', position: '-500, 100, 30', velocity: '220, 60, 0' },
    '302': { type: 'hegrenade_projectile', owner: 't1', position: '-400, 120, 35', velocity: '180, -40, 0' },
    '303': { type: 'frag_grenade', owner: 'ct1', position: '-350, 140, 40', velocity: '160, 30, 0' },
    '304': { type: 'he_grenade', owner: 't1', position: '-300, 160, 45', velocity: '140, 20, 0' },
  };
  const fromDict = parseGrenadesDictionary(rawHeAliases);
  const fromRaw = parseRawGrenades(rawHeAliases);
  assert.equal(fromDict.length, 4);
  assert.equal(fromRaw.length, 4);
  assert.ok(fromDict.every((g) => g.type === 'he'));
  assert.ok(fromRaw.every((g) => g.type === 'he'));

  let state = createInitialMinimapGrenadeTracker();
  const heTick1: LiveGrenadeState = {
    id: 'he-arc-1',
    type: 'he',
    ownerSteamId64: 't1',
    position: { x: -700, y: 120, z: 40 },
    velocity: { x: 260, y: 120, z: 90 },
    effectTimeSec: 0,
  };

  state = stepMinimapGrenadeTracker(state, [heTick1], 'live', 1000);
  // 240ms between GSI ticks must NOT prematurely expire the moving HE or drop its trail
  const midPurge = purgeStaleMinimapGrenades(state, 'live', 1240);
  assert.equal(midPurge.changed, false);
  assert.equal(midPurge.state.visibleAirborneFlashHe.length, 1);

  state = stepMinimapGrenadeTracker(
    midPurge.state,
    [
      {
        ...heTick1,
        position: { x: -520, y: 210, z: 58 },
        velocity: { x: 240, y: 110, z: 20 },
      },
    ],
    'live',
    1250,
  );
  state = stepMinimapGrenadeTracker(
    state,
    [
      {
        ...heTick1,
        position: { x: -340, y: 295, z: 26 },
        velocity: { x: 210, y: 95, z: -40 },
      },
    ],
    'live',
    1490,
  );
  assert.equal(state.visibleAirborneFlashHe.length, 1);
  assert.equal(state.airborneTrailsById.get('he-arc-1')?.length, 3);

  // HE detonates and disappears -> shockwave fires and full 3-point trajectory archives to fadingTrails
  state = stepMinimapGrenadeTracker(state, [], 'live', 1600);
  assert.equal(state.visibleAirborneFlashHe.length, 0);
  assert.equal(state.activeDetonations.length, 1);
  assert.equal(state.activeDetonations[0].type, 'he');
  assert.equal(state.fadingTrails.length, 1);
  assert.equal(state.fadingTrails[0].id, 'he-arc-1');
  assert.equal(state.fadingTrails[0].points.length, 3);
  assert.equal(state.fadingTrails[0].durationMs, TRAIL_FADE_DURATION_MS);
});

test('parseGrenadesDictionary and parseRawGrenades normalize weapon_ prefixes and preserve molotov vs incgrenade + decoy', () => {
  const raw = {
    '201': { type: 'weapon_incgrenade', owner: 'ct1', position: '-500, 100, 10' },
    '202': { type: 'weapon_molotov', owner: 't1', position: '-400, 200, 10' },
    '203': { type: 'weapon_decoy', owner: 'ct1', position: '-350, 120, 15' },
  };
  const fromDict = parseGrenadesDictionary(raw);
  assert.equal(fromDict.length, 3);
  assert.equal(fromDict[0].type, 'firebomb');
  assert.equal(fromDict[0].subType, 'incgrenade');
  assert.equal(fromDict[1].type, 'firebomb');
  assert.equal(fromDict[1].subType, 'molotov');
  assert.equal(fromDict[2].type, 'decoy');

  const fromRaw = parseRawGrenades(raw);
  assert.equal(fromRaw[0].subType, 'incgrenade');
  assert.equal(fromRaw[1].subType, 'molotov');
  assert.equal(fromRaw[2].type, 'decoy');
});

test('resolveFirebombVariant distinguishes CT Incendiary vs T Molotov rims and inherits cross-side pickup across firebomb -> inferno', () => {
  const sides = new Map<string, TeamSide>([
    ['ct1', 'CT'],
    ['t1', 'T'],
  ]);

  let tracker = createInitialMinimapGrenadeTracker();
  // CT player throws a picked-up T Molotov (airborne firebomb carries explicit subType: 'molotov')
  tracker = stepMinimapGrenadeTracker(
    tracker,
    [
      {
        id: 'fb-1',
        type: 'firebomb',
        subType: 'molotov',
        ownerSteamId64: 'ct1',
        position: { x: -300, y: 100, z: 20 },
      },
    ],
    'live',
    1000,
  );
  // CS2 then spawns an inferno entity with owner 'ct1' and NO subType -> should inherit 'molotov'!
  const inherited = resolveFirebombVariant(
    { ownerSteamId64: 'ct1' },
    sides,
    tracker.recentFireSubTypeByOwner,
  );
  assert.equal(inherited.variant, 'molotov');
  assert.equal(inherited.iconUrl, '/icons/molotov.svg');
  assert.equal(inherited.rimColor, T_FIRE_RIM_COLOR);

  // Explicit CT Incendiary renders CT-blue rim + canister SVG
  const incMeta = resolveFirebombVariant({ subType: 'incgrenade', ownerSteamId64: 't1' }, sides);
  assert.equal(incMeta.variant, 'incgrenade');
  assert.equal(incMeta.iconUrl, '/icons/incendiarygrenade.svg');
  assert.equal(incMeta.rimColor, CT_FIRE_RIM_COLOR);
});

test('active decoy grenades persist on radar while stationary and map to /icons/decoy.svg with team rim', () => {
  const sides = new Map<string, TeamSide>([
    ['ct1', 'CT'],
    ['t1', 'T'],
  ]);

  const decoy: LiveGrenadeState = {
    id: 'decoy-42',
    type: 'decoy',
    ownerSteamId64: 'ct1',
    position: { x: -700, y: 240, z: 12 },
    velocity: { x: 0, y: 0, z: 0 },
  };

  let state = createInitialMinimapGrenadeTracker();
  state = stepMinimapGrenadeTracker(state, [decoy], 'live', 3000);
  assert.equal(state.activeDecoys.length, 1);
  assert.equal(state.activeDecoys[0].id, 'decoy-42');
  assert.equal(state.activeDecoys[0].startedAtMs, 3000);

  // Stationary decoy 5 seconds later must STILL be active (never auto-expired after 150ms!)
  const purged = purgeStaleMinimapGrenades(state, 'live', 8000);
  assert.equal(purged.state.activeDecoys.length, 1);

  // Next GSI tick keeps original startedAtMs so ping pulse stays smooth
  state = stepMinimapGrenadeTracker(purged.state, [decoy], 'live', 8100);
  assert.equal(state.activeDecoys.length, 1);
  assert.equal(state.activeDecoys[0].startedAtMs, 3000);

  // Once CS2 removes decoy from GSI, it disappears cleanly
  state = stepMinimapGrenadeTracker(state, [], 'live', 18000);
  assert.equal(state.activeDecoys.length, 0);

  assert.equal(resolveDecoyVisualMeta({ ownerSteamId64: 'ct1' }, sides).iconUrl, '/icons/decoy.svg');
  assert.equal(resolveDecoyVisualMeta({ ownerSteamId64: 'ct1' }, sides).rimColor, CT_DECOY_RIM_COLOR);
  assert.equal(resolveDecoyVisualMeta({ ownerSteamId64: 't1' }, sides).rimColor, T_DECOY_RIM_COLOR);
  assert.equal(resolveDecoyVisualMeta({}, sides).rimColor, NEUTRAL_DECOY_RIM_COLOR);
});

test('buildRadarPreviewUtilityGrenades seeds all 6 animated utility types (Smoke, Incendiary, Molotov, Decoy, Flash, HE)', () => {
  const samples = buildRadarPreviewUtilityGrenades({ pos_x: -3230, pos_y: 1713, scale: 5 });
  assert.equal(samples.length, 6);
  assert.ok(samples.some((g) => g.type === 'smoke'));
  assert.ok(samples.some((g) => g.type === 'inferno' && g.subType === 'incgrenade'));
  assert.ok(samples.some((g) => g.type === 'inferno' && g.subType === 'molotov'));
  assert.ok(samples.some((g) => g.type === 'decoy'));
  assert.ok(samples.some((g) => g.type === 'flash'));
  assert.ok(samples.some((g) => g.type === 'he'));
});

test('Batch #22: smoke dissipation fades smoothly near end-of-life and resolves CT/T team perimeter rims', () => {
  assert.equal(computeSmokeDissipationOpacity(0), 1);
  assert.equal(computeSmokeDissipationOpacity(10), 1);
  assert.equal(computeSmokeDissipationOpacity(15), 1);
  const midFade = computeSmokeDissipationOpacity(16.5);
  assert.ok(midFade < 0.9 && midFade > 0.5);
  const endFade = computeSmokeDissipationOpacity(18.0);
  assert.equal(endFade, 0.18);

  const sides = new Map<string, TeamSide>([
    ['ct1', 'CT'],
    ['t1', 'T'],
  ]);
  assert.equal(resolveSmokeVisualMeta({ ownerSteamId64: 'ct1' }, sides).rimColor, CT_SMOKE_RIM_COLOR);
  assert.equal(resolveSmokeVisualMeta({ ownerSteamId64: 't1' }, sides).rimColor, T_SMOKE_RIM_COLOR);
  assert.equal(resolveSmokeVisualMeta({}, sides).rimColor, NEUTRAL_SMOKE_RIM_COLOR);
});

test('Batch #22: computeFlightTrailAngleDeg and buildRadarPreviewShowcaseFrame drive airborne flight & detonations', () => {
  assert.equal(computeFlightTrailAngleDeg({ x: 0, y: 100, z: 0 }), 0);
  assert.equal(computeFlightTrailAngleDeg({ x: 100, y: 0, z: 0 }), 90);
  assert.equal(computeFlightTrailAngleDeg({ x: 0, y: 0, z: 0 }), null);

  const cal = { pos_x: -3230, pos_y: 1713, scale: 5 };
  // Early cycle: flash in flight
  const frameFlashFlight = buildRadarPreviewShowcaseFrame(cal, RADAR_PREVIEW_SHOWCASE_CYCLE_MS * 0.25);
  assert.ok(frameFlashFlight.grenades.some((g) => g.type === 'flash' && g.velocity));

  // Mid cycle right after flash detonation: flash starburst detonation active + HE in flight
  const frameFlashDet = buildRadarPreviewShowcaseFrame(cal, RADAR_PREVIEW_SHOWCASE_CYCLE_MS * 0.47);
  assert.ok(frameFlashDet.detonations.some((d) => d.type === 'flash'));
  assert.ok(frameFlashDet.grenades.some((g) => g.type === 'he' && g.velocity));

  // Late cycle right after HE detonation: HE concussive blast active
  const frameHeDet = buildRadarPreviewShowcaseFrame(cal, RADAR_PREVIEW_SHOWCASE_CYCLE_MS * 0.83);
  assert.ok(frameHeDet.detonations.some((d) => d.type === 'he'));
});

test('Batch #29: computeSmokeRightWipeProgress maps 0s -> 18s to linear 0 -> 1 right-wipe progress', () => {
  assert.equal(computeSmokeRightWipeProgress(undefined), 0);
  assert.equal(computeSmokeRightWipeProgress(0), 0);
  assert.equal(computeSmokeRightWipeProgress(9), 0.5);
  assert.equal(computeSmokeRightWipeProgress(18), 1);
  assert.equal(computeSmokeRightWipeProgress(22), 1);
});

test('Batch #34 & #45: minimap grenade tracker enforces clean animation durations (350ms flash / 450ms HE) and spawns exitingSmokes (250ms) and exitingInfernos (280ms)', () => {
  assert.equal(SMOKE_BLOOM_DURATION_MS, 350);
  assert.equal(SMOKE_EXIT_DURATION_MS, 250);
  assert.equal(FIRE_PATCH_ENTER_DURATION_MS, 220);
  assert.equal(FIRE_EXIT_DURATION_MS, 280);
  assert.equal(FLASH_DETONATION_DURATION_MS, 350);
  assert.equal(HE_DETONATION_DURATION_MS, 450);

  let state = createInitialMinimapGrenadeTracker();
  const bloomedSmoke: LiveGrenadeState = {
    id: 'smoke-exit-1',
    type: 'smoke',
    ownerSteamId64: '76561198000000001',
    position: { x: -900, y: 150, z: 10 },
    effectTimeSec: 17.5,
  };
  const burningInferno: LiveGrenadeState = {
    id: 'inferno-exit-1',
    type: 'inferno',
    subType: 'molotov',
    ownerSteamId64: '76561198000000006',
    flames: [
      { x: -300, y: 200, z: 12 },
      { x: -330, y: 220, z: 12 },
    ],
  };

  // Tick 1: both smoke & inferno active
  state = stepMinimapGrenadeTracker(state, [bloomedSmoke, burningInferno], 'live', 10_000);
  assert.equal(state.exitingSmokes.length, 0);
  assert.equal(state.exitingInfernos.length, 0);

  // Tick 2: both vanish from live GSI -> spawn exitingSmokes (250ms) & exitingInfernos (280ms)
  state = stepMinimapGrenadeTracker(state, [], 'live', 11_000);
  assert.equal(state.exitingSmokes.length, 1);
  assert.equal(state.exitingSmokes[0].id, 'smoke-exit-1');
  assert.equal(state.exitingSmokes[0].durationMs, SMOKE_EXIT_DURATION_MS);
  assert.equal(state.exitingInfernos.length, 1);
  assert.equal(state.exitingInfernos[0].id, 'inferno-exit-1');
  assert.equal(state.exitingInfernos[0].durationMs, FIRE_EXIT_DURATION_MS);
  assert.equal(state.exitingInfernos[0].flames.length, 2);
  assert.equal(state.exitingInfernos[0].subType, 'molotov');

  // At 260ms: smoke exit purged, inferno exit still finishing until 280ms
  const midPurge = purgeStaleMinimapGrenades(state, 'live', 11_260);
  assert.equal(midPurge.changed, true);
  assert.equal(midPurge.state.exitingSmokes.length, 0);
  assert.equal(midPurge.state.exitingInfernos.length, 1);

  // At 290ms: inferno exit purged cleanly
  const donePurge = purgeStaleMinimapGrenades(midPurge.state, 'live', 11_290);
  assert.equal(donePurge.changed, true);
  assert.equal(donePurge.state.exitingInfernos.length, 0);
});

test('Batch #45: resolves flat team projectile tints (#5CC8FF CT / #FFB830 T) and tracks borderless flight trajectories', () => {
  const sides = new Map<string, TeamSide>([
    ['ct1', 'CT'],
    ['t1', 'T'],
  ]);

  assert.equal(CT_PROJECTILE_TINT_COLOR, '#5CC8FF');
  assert.equal(T_PROJECTILE_TINT_COLOR, '#FFB830');
  assert.deepEqual(resolveProjectileTeamTint('ct1', sides), {
    side: 'CT',
    color: '#5CC8FF',
  });
  assert.deepEqual(resolveProjectileTeamTint('t1', sides), {
    side: 'T',
    color: '#FFB830',
  });
  assert.deepEqual(resolveProjectileTeamTint(undefined, sides), {
    side: null,
    color: NEUTRAL_PROJECTILE_TINT_COLOR,
  });

  // Multi-tick airborne flight records ordered world trail points
  let state = createInitialMinimapGrenadeTracker();
  state = stepMinimapGrenadeTracker(
    state,
    [
      {
        id: 'flash-trail-1',
        type: 'flash',
        ownerSteamId64: 'ct1',
        position: { x: 100, y: 100, z: 20 },
        velocity: { x: 200, y: 0, z: 0 },
        effectTimeSec: 0,
      },
    ],
    'live',
    1000,
  );
  state = stepMinimapGrenadeTracker(
    state,
    [
      {
        id: 'flash-trail-1',
        type: 'flash',
        ownerSteamId64: 'ct1',
        position: { x: 160, y: 120, z: 24 },
        velocity: { x: 200, y: 40, z: 0 },
        effectTimeSec: 0,
      },
    ],
    'live',
    1050,
  );
  const recordedTrail = resolveGrenadeTrailPoints(
    'flash-trail-1',
    { x: 160, y: 120, z: 24 },
    { x: 200, y: 40, z: 0 },
    state.airborneTrailsById,
  );
  assert.equal(recordedTrail.length, 2);
  assert.deepEqual(recordedTrail[0], { x: 100, y: 100, z: 20 });
  assert.deepEqual(recordedTrail[1], { x: 160, y: 120, z: 24 });

  // Single-tick velocity fallback synthesizes 3 trail points behind the projectile
  const fallbackTrail = resolveGrenadeTrailPoints(
    'preview-he-1',
    { x: 500, y: 500, z: 10 },
    { x: 200, y: 0, z: 0 },
  );
  assert.equal(fallbackTrail.length, 3);
  assert.ok(fallbackTrail[0].x < fallbackTrail[2].x);
  assert.equal(fallbackTrail[2].x, 500);
});

test('Reworked smoke throw trajectory persists across >150ms GSI intervals, archives to fadingTrails on bloom, and generates smooth SVG paths', () => {
  assert.ok(STALE_AIRBORNE_SMOKE_FIRE_MS >= 1000);
  assert.ok(MINIMAP_GRENADE_ICON_SVG_SIZE_HUD >= 44);
  assert.ok(MINIMAP_GRENADE_ICON_SVG_SIZE_STANDALONE >= 28);

  // Airborne smoke with effecttime '0.0' and lifetime > 0 (or velocity) is preserved by both parsers
  const parsedDict = parseGrenadesDictionary({
    'smk-air': {
      type: 'smoke',
      owner: 'ct1',
      position: '-500, 100, 30',
      effecttime: '0.0',
      lifetime: '1.2',
    },
  });
  assert.equal(parsedDict.length, 1);
  assert.equal(parsedDict[0].id, 'smk-air');

  const parsedRaw = parseRawGrenades({
    'smk-air': {
      type: 'smoke',
      owner: 'ct1',
      position: '-500, 100, 30',
      effecttime: '0.0',
      lifetime: '1.2',
    },
  });
  assert.equal(parsedRaw.length, 1);

  let state = createInitialMinimapGrenadeTracker();
  const smokeTick1: LiveGrenadeState = {
    id: 'smk-throw-1',
    type: 'smoke',
    ownerSteamId64: 'ct1',
    position: { x: -600, y: 100, z: 40 },
    velocity: { x: 320, y: 180, z: 120 },
    effectTimeSec: 0,
    lifetimeSec: 0.1,
  };

  state = stepMinimapGrenadeTracker(state, [smokeTick1], 'live', 1000);
  // 240ms between GSI ticks (> 150ms HE stale window) MUST NOT expire airborne smoke or wipe its trail!
  const midCheck = purgeStaleMinimapGrenades(state, 'live', 1240);
  assert.equal(midCheck.changed, false);
  assert.equal(midCheck.state.expiredAirborneIds.has('smk-throw-1'), false);
  assert.equal(midCheck.state.airborneTrailsById.has('smk-throw-1'), true);

  state = stepMinimapGrenadeTracker(
    midCheck.state,
    [
      {
        ...smokeTick1,
        position: { x: -420, y: 210, z: 60 },
        lifetimeSec: 0.4,
      },
    ],
    'live',
    1250,
  );
  state = stepMinimapGrenadeTracker(
    state,
    [
      {
        ...smokeTick1,
        position: { x: -240, y: 310, z: 20 },
        velocity: { x: 0, y: 0, z: 0 },
        lifetimeSec: 1.3,
      },
    ],
    'live',
    1500,
  );
  assert.equal(state.airborneTrailsById.get('smk-throw-1')?.length, 3);
  assert.equal(state.expiredAirborneIds.has('smk-throw-1'), false);

  // Smoke blooms -> trajectory archives cleanly into fadingTrails so the throw arc dissolves smoothly
  state = stepMinimapGrenadeTracker(
    state,
    [
      {
        ...smokeTick1,
        position: { x: -230, y: 315, z: 16 },
        effectTimeSec: 0.2,
      },
    ],
    'live',
    1650,
  );
  assert.equal(state.fadingTrails.length, 1);
  assert.equal(state.fadingTrails[0].id, 'smk-throw-1');
  assert.equal(state.fadingTrails[0].points.length, 4);
  assert.equal(state.fadingTrails[0].durationMs, TRAIL_FADE_DURATION_MS);

  // After TRAIL_FADE_DURATION_MS elapses, fading trail purges cleanly
  const afterFade = purgeStaleMinimapGrenades(state, 'live', 1650 + TRAIL_FADE_DURATION_MS + 20);
  assert.equal(afterFade.changed, true);
  assert.equal(afterFade.state.fadingTrails.length, 0);

  // Smooth SVG trail path builder produces M/L for 2 points and smooth quadratic Q curves for 3+ points
  const lineD = buildSmoothSvgTrailPath([
    { x: 10, y: 20 },
    { x: 50, y: 80 },
  ]);
  assert.ok(lineD.startsWith('M 10.00 20.00 L 50.00 80.00'));

  const curveD = buildSmoothSvgTrailPath([
    { x: 10, y: 20 },
    { x: 40, y: 50 },
    { x: 90, y: 60 },
  ]);
  assert.ok(curveD.includes(' Q 40.00 50.00 '));
  assert.ok(curveD.endsWith(' L 90.00 60.00'));

  // Preview showcase animates an airborne smoke throw trajectory early in the cycle
  const cal = { pos_x: -3230, pos_y: 1713, scale: 5 };
  const earlyPreview = buildRadarPreviewShowcaseFrame(cal, RADAR_PREVIEW_SHOWCASE_CYCLE_MS * 0.08);
  const previewSmoke = earlyPreview.grenades.find((g) => g.type === 'smoke');
  assert.ok(previewSmoke);
  assert.equal(previewSmoke.effectTimeSec, 0);
  assert.ok((earlyPreview.trailsById.get('preview-smoke-1')?.length ?? 0) >= 3);
});
