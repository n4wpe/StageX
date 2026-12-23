import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CT_TRACER_COLOR,
  MUZZLE_FLASH_COLOR,
  MUZZLE_FLASH_DURATION_MS,
  T_TRACER_COLOR,
  TRACER_STREAK_DURATION_MS,
  createInitialMinimapGunshotTracker,
  isMinimapFirearmWeapon,
  purgeExpiredMinimapGunshots,
  stepMinimapGunshotTracker,
  type MinimapGunshotPlayerInput,
} from './minimapGunshots';

function makePlayer(overrides: Partial<MinimapGunshotPlayerInput> = {}): MinimapGunshotPlayerInput {
  return {
    steamId64: '76561198000000001',
    teamSide: 'CT',
    isAlive: true,
    activeWeapon: 'weapon_m4a1_silencer',
    ammoClip: 20,
    position: { x: -500, y: 200, z: 16 },
    forward: { x: 0.707, y: 0.707, z: 0 },
    ...overrides,
  };
}

test('isMinimapFirearmWeapon allows firearms and excludes knives, grenades, C4, and Zeus/Taser', () => {
  assert.equal(isMinimapFirearmWeapon('weapon_ak47'), true);
  assert.equal(isMinimapFirearmWeapon('weapon_m4a1_silencer'), true);
  assert.equal(isMinimapFirearmWeapon('weapon_awp'), true);
  assert.equal(isMinimapFirearmWeapon('weapon_deagle'), true);
  assert.equal(isMinimapFirearmWeapon('weapon_mp9'), true);
  assert.equal(isMinimapFirearmWeapon('weapon_xm1014'), true);

  assert.equal(isMinimapFirearmWeapon('weapon_knife'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_knife_karambit'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_bayonet'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_c4'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_taser'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_zeus'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_flashbang'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_smokegrenade'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_hegrenade'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_molotov'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_incgrenade'), false);
  assert.equal(isMinimapFirearmWeapon('weapon_decoy'), false);
  assert.equal(isMinimapFirearmWeapon(''), false);
});

test('stepMinimapGunshotTracker fires on alive firearm ammo_clip decrease and captures exact position, team, and forward vector', () => {
  const ctx = { mapName: 'de_train', round: 4, ctScore: 2, tScore: 1, roundPhase: 'live' as const };
  let tracker = createInitialMinimapGunshotTracker();

  // Baseline tick: never fires on first observation
  const p1 = makePlayer({ steamId64: 'p-ct', teamSide: 'CT', activeWeapon: 'weapon_m4a1', ammoClip: 30 });
  const p2 = makePlayer({
    steamId64: 'p-t',
    teamSide: 'T',
    activeWeapon: 'weapon_ak47',
    ammoClip: 30,
    position: { x: 420, y: -150, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });
  tracker = stepMinimapGunshotTracker(tracker, [p1, p2], ctx, 1000);
  assert.equal(tracker.activeGunshots.length, 0);

  // CT single tap (30 -> 29) and T rapid spray (30 -> 28) on same active weapons
  tracker = stepMinimapGunshotTracker(
    tracker,
    [
      { ...p1, ammoClip: 29, position: { x: -495, y: 205, z: 16 }, forward: { x: 0, y: 1, z: 0 } },
      { ...p2, ammoClip: 28 },
    ],
    ctx,
    1050,
  );
  assert.equal(tracker.activeGunshots.length, 2);

  const ctShot = tracker.activeGunshots.find((s) => s.steamId64 === 'p-ct')!;
  assert.equal(ctShot.teamSide, 'CT');
  assert.deepEqual(ctShot.position, { x: -495, y: 205, z: 16 });
  assert.deepEqual(ctShot.forward, { x: 0, y: 1, z: 0 });
  assert.equal(ctShot.muzzleDurationMs, MUZZLE_FLASH_DURATION_MS);
  assert.equal(ctShot.tracerDurationMs, TRACER_STREAK_DURATION_MS);

  const tShot = tracker.activeGunshots.find((s) => s.steamId64 === 'p-t')!;
  assert.equal(tShot.teamSide, 'T');
  assert.deepEqual(tShot.position, { x: 420, y: -150, z: 0 });
  assert.deepEqual(tShot.forward, { x: -1, y: 0, z: 0 });

  assert.equal(MUZZLE_FLASH_COLOR, '#FFF3C4');
  assert.equal(CT_TRACER_COLOR, '#00D2FF');
  assert.equal(T_TRACER_COLOR, '#FFB800');
});

test('stepMinimapGunshotTracker suppresses weapon switches, reloads, non-firearms, dead players, freezetime, and round resets', () => {
  const ctx = { mapName: 'de_train', round: 5, ctScore: 3, tScore: 1, roundPhase: 'live' as const };
  let tracker = createInitialMinimapGunshotTracker();

  const akPlayer = makePlayer({ steamId64: 'p1', activeWeapon: 'weapon_ak47', ammoClip: 25 });
  const zeusPlayer = makePlayer({ steamId64: 'p2', activeWeapon: 'weapon_taser', ammoClip: 1 });
  const nadePlayer = makePlayer({ steamId64: 'p3', activeWeapon: 'weapon_hegrenade', ammoClip: 1 });
  const deadPlayer = makePlayer({ steamId64: 'p4', isAlive: false, activeWeapon: 'weapon_awp', ammoClip: 5 });

  tracker = stepMinimapGunshotTracker(tracker, [akPlayer, zeusPlayer, nadePlayer, deadPlayer], ctx, 2000);
  assert.equal(tracker.activeGunshots.length, 0);

  // Weapon switch (AK 25 -> Glock 20), Zeus firing (1 -> 0), Grenade throw (1 -> 0), Dead player ammo drop (5 -> 4)
  tracker = stepMinimapGunshotTracker(
    tracker,
    [
      { ...akPlayer, activeWeapon: 'weapon_glock', ammoClip: 20 },
      { ...zeusPlayer, ammoClip: 0 },
      { ...nadePlayer, ammoClip: 0 },
      { ...deadPlayer, ammoClip: 4 },
    ],
    ctx,
    2050,
  );
  assert.equal(tracker.activeGunshots.length, 0);

  // Reload (ammo increases 20 -> 30 on same weapon) must never fire
  tracker = stepMinimapGunshotTracker(
    tracker,
    [{ ...akPlayer, activeWeapon: 'weapon_glock', ammoClip: 30 }],
    ctx,
    2100,
  );
  assert.equal(tracker.activeGunshots.length, 0);

  // Round reset with lower ammo (30 -> 12) must never fire
  tracker = stepMinimapGunshotTracker(
    tracker,
    [{ ...akPlayer, activeWeapon: 'weapon_glock', ammoClip: 12 }],
    { mapName: 'de_train', round: 6, ctScore: 4, tScore: 1, roundPhase: 'live' },
    2200,
  );
  assert.equal(tracker.activeGunshots.length, 0);

  // Freezetime ammo drop must never fire
  tracker = stepMinimapGunshotTracker(
    tracker,
    [{ ...akPlayer, activeWeapon: 'weapon_glock', ammoClip: 11 }],
    { mapName: 'de_train', round: 6, ctScore: 4, tScore: 1, roundPhase: 'freezetime' },
    2250,
  );
  assert.equal(tracker.activeGunshots.length, 0);
});

test('purgeExpiredMinimapGunshots immediately cleans up completed 150ms tracers during rapid sprays', () => {
  const ctx = { mapName: 'de_mirage', round: 2, ctScore: 1, tScore: 0, roundPhase: 'live' as const };
  let tracker = createInitialMinimapGunshotTracker();

  const p = makePlayer({ steamId64: 'sprayer', activeWeapon: 'weapon_ak47', ammoClip: 30 });
  tracker = stepMinimapGunshotTracker(tracker, [p], ctx, 5000);
  tracker = stepMinimapGunshotTracker(tracker, [{ ...p, ammoClip: 29 }], ctx, 5050);
  tracker = stepMinimapGunshotTracker(tracker, [{ ...p, ammoClip: 28 }], ctx, 5130);

  assert.equal(tracker.activeGunshots.length, 2);

  // At 5199ms: first shot (5050 + 150 = 5200) is still active (149ms elapsed)
  const mid = purgeExpiredMinimapGunshots(tracker, 5199);
  assert.equal(mid.changed, false);
  assert.equal(mid.state.activeGunshots.length, 2);

  // At 5200ms: first shot expires cleanly, second shot remains active
  const afterFirst = purgeExpiredMinimapGunshots(tracker, 5200);
  assert.equal(afterFirst.changed, true);
  assert.equal(afterFirst.state.activeGunshots.length, 1);
  assert.equal(afterFirst.state.activeGunshots[0].startedAtMs, 5130);

  // At 5280ms: second shot expires cleanly — zero stuck tracers
  const afterAll = purgeExpiredMinimapGunshots(afterFirst.state, 5280);
  assert.equal(afterAll.changed, true);
  assert.equal(afterAll.state.activeGunshots.length, 0);
});
