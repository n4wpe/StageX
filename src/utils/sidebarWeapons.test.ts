import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHudBackgroundStyle, HUD_BG_FALLBACK_COLOR } from './hudBgLoader';
import {
  resolvePlayerUtilityLoadout,
  resolvePlayerZeusState,
  resolveSidebarGrenadeActiveState,
  resolveSidebarWeaponSlots,
  resolveTeamUtilityHeaderTotals,
} from './sidebarWeapons';

test('resolveSidebarWeaponSlots separates Primary (Row 1) and Pistol (Row 2) with exact active states', () => {
  const withPrimaryActive = resolveSidebarWeaponSlots(
    ['weapon_knife', 'weapon_ak47', 'weapon_deagle', 'weapon_smokegrenade'],
    'weapon_ak47',
  );
  assert.equal(withPrimaryActive.row1Weapon, 'ak47');
  assert.equal(withPrimaryActive.row1Active, true);
  assert.equal(withPrimaryActive.row2Pistol, 'deagle');
  assert.equal(withPrimaryActive.row2PistolActive, false);

  const withPistolActive = resolveSidebarWeaponSlots(
    ['weapon_knife', 'weapon_m4a4', 'weapon_usp_silencer'],
    'weapon_usp_silencer',
  );
  assert.equal(withPistolActive.row1Weapon, 'm4a1');
  assert.equal(withPistolActive.row1Active, false);
  assert.equal(withPistolActive.row2Pistol, 'usp_silencer');
  assert.equal(withPistolActive.row2PistolActive, true);

  const withKnifeActive = resolveSidebarWeaponSlots(
    ['weapon_knife', 'weapon_awp', 'weapon_p250'],
    'weapon_knife',
  );
  assert.equal(withKnifeActive.row1Weapon, 'awp');
  assert.equal(withKnifeActive.row1Active, false);
  assert.equal(withKnifeActive.row2Pistol, 'p250');
  assert.equal(withKnifeActive.row2PistolActive, false);
});

test('resolveSidebarWeaponSlots places Pistol in Row 1 and omits duplicate Row 2 pistol when carrying pistol only', () => {
  const ecoPistolActive = resolveSidebarWeaponSlots(
    ['weapon_knife', 'weapon_glock', 'weapon_flashbang'],
    'weapon_glock',
  );
  assert.equal(ecoPistolActive.row1Weapon, 'glock');
  assert.equal(ecoPistolActive.row1Active, true);
  assert.equal(ecoPistolActive.row2Pistol, null);
  assert.equal(ecoPistolActive.row2PistolActive, false);

  const ecoPistolHolstered = resolveSidebarWeaponSlots(
    ['weapon_knife', 'weapon_hkp2000', 'weapon_hegrenade'],
    'weapon_hegrenade',
  );
  assert.equal(ecoPistolHolstered.row1Weapon, 'p2000');
  assert.equal(ecoPistolHolstered.row1Active, false);
  assert.equal(ecoPistolHolstered.row2Pistol, null);
});

test('resolveSidebarWeaponSlots returns null slots when carrying knife/utility only', () => {
  const knifeOnly = resolveSidebarWeaponSlots(
    ['weapon_knife_ct', 'weapon_c4', 'weapon_smokegrenade'],
    'weapon_knife_ct',
  );
  assert.equal(knifeOnly.row1Weapon, null);
  assert.equal(knifeOnly.row1Active, false);
  assert.equal(knifeOnly.row2Pistol, null);
  assert.equal(knifeOnly.row2PistolActive, false);
});

test('resolveSidebarGrenadeActiveState strictly separates molotovActive vs incgrenadeActive', () => {
  const rifleHeld = resolveSidebarGrenadeActiveState('weapon_ak47');
  assert.deepEqual(rifleHeld, {
    molotovActive: false,
    incgrenadeActive: false,
    smokeActive: false,
    flash1Active: false,
    flash2Active: false,
    heActive: false,
    decoyActive: false,
  });

  const smokeHeld = resolveSidebarGrenadeActiveState('weapon_smokegrenade');
  assert.equal(smokeHeld.smokeActive, true);
  assert.equal(smokeHeld.flash1Active, false);

  const flashHeld = resolveSidebarGrenadeActiveState('weapon_flashbang');
  assert.equal(flashHeld.flash1Active, true);
  assert.equal(flashHeld.flash2Active, false);

  const incHeld = resolveSidebarGrenadeActiveState('weapon_incgrenade');
  assert.equal(incHeld.incgrenadeActive, true);
  assert.equal(incHeld.molotovActive, false);

  const moloHeld = resolveSidebarGrenadeActiveState('weapon_molotov');
  assert.equal(moloHeld.molotovActive, true);
  assert.equal(moloHeld.incgrenadeActive, false);

  const heHeld = resolveSidebarGrenadeActiveState('weapon_hegrenade');
  assert.equal(heHeld.heActive, true);

  const decoyHeld = resolveSidebarGrenadeActiveState('weapon_decoy');
  assert.equal(decoyHeld.decoyActive, true);
});

test('resolvePlayerUtilityLoadout preserves exact molotov vs incgrenade items including cross-side pickups', () => {
  const ctWithDroppedMolo = resolvePlayerUtilityLoadout(['smoke', 'molotov', 'flash', 'flash']);
  assert.equal(ctWithDroppedMolo.molotovCount, 1);
  assert.equal(ctWithDroppedMolo.incgrenadeCount, 0);
  assert.equal(ctWithDroppedMolo.smokeCount, 1);
  assert.equal(ctWithDroppedMolo.flashCount, 2);

  const tWithDroppedInc = resolvePlayerUtilityLoadout(['incgrenade', 'he', 'decoy']);
  assert.equal(tWithDroppedInc.incgrenadeCount, 1);
  assert.equal(tWithDroppedInc.molotovCount, 0);
  assert.equal(tWithDroppedInc.heCount, 1);
  assert.equal(tWithDroppedInc.decoyCount, 1);

  const fallbackFromWeapons = resolvePlayerUtilityLoadout([], [
    'weapon_ak47',
    'weapon_molotov',
    'weapon_smokegrenade',
    'weapon_decoy',
  ]);
  assert.equal(fallbackFromWeapons.molotovCount, 1);
  assert.equal(fallbackFromWeapons.incgrenadeCount, 0);
  assert.equal(fallbackFromWeapons.smokeCount, 1);
  assert.equal(fallbackFromWeapons.decoyCount, 1);
});

test('resolveTeamUtilityHeaderTotals combines molotov and incgrenade into side-native fire slot (CT=incgrenade, T=molotov)', () => {
  // CT team where 2 players bought Incendiaries and 1 player saved a dropped T Molotov -> combined as 3 Incendiaries in utility bar
  const mixedCt = resolveTeamUtilityHeaderTotals(
    [
      { utility: ['smoke', 'incgrenade', 'flash'] },
      { utility: ['smoke', 'incgrenade', 'he'] },
      { utility: ['molotov', 'flash'] },
    ],
    'CT',
  );
  assert.equal(mixedCt.incgrenade, 2);
  assert.equal(mixedCt.molotov, 1);
  assert.equal(mixedCt.totalCount, 8);
  assert.deepEqual(mixedCt.columns, [
    { key: 'smoke', count: 2 },
    { key: 'incgrenade', count: 3 },
    { key: 'flash', count: 2 },
    { key: 'he', count: 1 },
  ]);

  // T team carrying a picked-up CT Incendiary renders only the Molotov icon with combined count
  const crossPickupT = resolveTeamUtilityHeaderTotals(
    [{ utility: ['incgrenade', 'smoke'] }, { utility: ['molotov', 'flash'] }],
    'T',
  );
  assert.deepEqual(crossPickupT.columns, [
    { key: 'smoke', count: 1 },
    { key: 'molotov', count: 2 },
    { key: 'flash', count: 1 },
    { key: 'he', count: 0 },
  ]);

  // Empty T team defaults to native molotov at X0
  const emptyT = resolveTeamUtilityHeaderTotals([], 'T');
  assert.deepEqual(emptyT.columns, [
    { key: 'smoke', count: 0 },
    { key: 'molotov', count: 0 },
    { key: 'flash', count: 0 },
    { key: 'he', count: 0 },
  ]);
});

test('buildHudBackgroundStyle returns #000000 pitch black default fallback or 100% 100% custom PNG layer', () => {
  assert.deepEqual(buildHudBackgroundStyle(null), {
    backgroundColor: HUD_BG_FALLBACK_COLOR,
  });

  assert.deepEqual(buildHudBackgroundStyle('/bghud/focused-player-bg.png'), {
    backgroundColor: '#000000',
    backgroundImage: 'url("/bghud/focused-player-bg.png")',
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
  });
});

test('resolvePlayerZeusState detects carried and active Zeus x27 across GSI key aliases', () => {
  assert.deepEqual(
    resolvePlayerZeusState(['weapon_knife', 'weapon_ak47'], 'weapon_ak47'),
    { hasZeus: false, isZeusActive: false },
  );

  assert.deepEqual(
    resolvePlayerZeusState(['weapon_knife', 'weapon_ak47', 'weapon_taser'], 'weapon_ak47'),
    { hasZeus: true, isZeusActive: false },
  );

  assert.deepEqual(
    resolvePlayerZeusState(['weapon_knife', 'weapon_taser'], 'weapon_taser'),
    { hasZeus: true, isZeusActive: true },
  );

  assert.deepEqual(
    resolvePlayerZeusState(['zeusx27'], 'zeus'),
    { hasZeus: true, isZeusActive: true },
  );
});
