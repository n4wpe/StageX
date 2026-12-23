import { resolveVpkIconFilename } from './vpkIcons';

export const SIDEBAR_PISTOL_KEYS = new Set([
  'glock',
  'usp_silencer',
  'usp_silencer_off',
  'usp_withoutsilencer',
  'p2000',
  'hkp2000',
  'p250',
  'fiveseven',
  'tec9',
  'cz75a',
  'cz75auto',
  'deagle',
  'revolver',
  'elite',
]);

const NON_PRIMARY_PREFIXES = [
  'weapon_knife',
  'knife',
  'ctdefaultknife',
  'bayonet',
  'weapon_c4',
  'c4',
  'planted_c4',
  'weapon_flashbang',
  'flashbang',
  'flash',
  'weapon_smokegrenade',
  'smokegrenade',
  'smoke',
  'weapon_hegrenade',
  'hegrenade',
  'he',
  'weapon_molotov',
  'molotov',
  'weapon_incgrenade',
  'incendiarygrenade',
  'incgrenade',
  'weapon_decoy',
  'decoy',
  'weapon_taser',
  'taser',
  'zeusx27',
];

export interface SidebarWeaponSlots {
  primary: string | null;
  secondary: string | null;
  cleanActive: string;
  row1Weapon: string | null;
  row1Active: boolean;
  row2Pistol: string | null;
  row2PistolActive: boolean;
}

export interface SidebarGrenadeActiveState {
  molotovActive: boolean;
  incgrenadeActive: boolean;
  smokeActive: boolean;
  flash1Active: boolean;
  flash2Active: boolean;
  heActive: boolean;
  decoyActive: boolean;
}

export type PlayerUtilityKind =
  | 'flash'
  | 'smoke'
  | 'he'
  | 'molotov'
  | 'incgrenade'
  | 'decoy';

export interface PlayerUtilityLoadout {
  smokeCount: number;
  flashCount: number;
  heCount: number;
  molotovCount: number;
  incgrenadeCount: number;
  decoyCount: number;
}

export interface TeamUtilityHeaderColumn {
  key: 'smoke' | 'molotov' | 'incgrenade' | 'flash' | 'he';
  count: number;
}

export interface TeamUtilityHeaderTotals {
  smoke: number;
  molotov: number;
  incgrenade: number;
  flash: number;
  he: number;
  decoy: number;
  totalCount: number;
  columns: TeamUtilityHeaderColumn[];
}

export function isNonPrimaryWeaponKey(key: string): boolean {
  return (
    !key ||
    key.includes('knife') ||
    NON_PRIMARY_PREFIXES.some((pre) => key.startsWith(pre))
  );
}

/**
 * Dual-weapon slot allocation for 289px Side Player Bars:
 * - Carrying Primary (+ optional Pistol): Row 1 holds Primary; Row 2 holds Pistol right beside K/D.
 * - Carrying ONLY Pistol (no Primary): Row 1 holds Pistol; Row 2 omits duplicate pistol.
 * - Active (held) weapon renders at full brightness; holstered weapons dim cleanly to 0.45 opacity.
 */
export function resolveSidebarWeaponSlots(
  weapons: readonly string[],
  activeWeapon: string,
): SidebarWeaponSlots {
  const cleanActive = resolveVpkIconFilename(activeWeapon);
  let primary: string | null = null;
  let secondary: string | null = null;

  for (const w of weapons) {
    const clean = resolveVpkIconFilename(w);
    if (!clean) continue;
    if (SIDEBAR_PISTOL_KEYS.has(clean)) {
      if (!secondary) secondary = clean;
    } else if (!isNonPrimaryWeaponKey(clean)) {
      if (!primary) primary = clean;
    }
  }

  if (cleanActive && !primary && !SIDEBAR_PISTOL_KEYS.has(cleanActive) && !isNonPrimaryWeaponKey(cleanActive)) {
    primary = cleanActive;
  }
  if (cleanActive && !secondary && SIDEBAR_PISTOL_KEYS.has(cleanActive)) {
    secondary = cleanActive;
  }

  if (primary) {
    return {
      primary,
      secondary,
      cleanActive,
      row1Weapon: primary,
      row1Active: cleanActive === primary,
      row2Pistol: secondary,
      row2PistolActive: Boolean(secondary && cleanActive === secondary),
    };
  }

  if (secondary) {
    return {
      primary: null,
      secondary,
      cleanActive,
      row1Weapon: secondary,
      row1Active: cleanActive === secondary,
      row2Pistol: null,
      row2PistolActive: false,
    };
  }

  return {
    primary: null,
    secondary: null,
    cleanActive,
    row1Weapon: null,
    row1Active: false,
    row2Pistol: null,
    row2PistolActive: false,
  };
}

export function resolveSidebarGrenadeActiveState(
  activeWeapon: string,
): SidebarGrenadeActiveState {
  const cleanActive = resolveVpkIconFilename(activeWeapon);
  return {
    molotovActive: cleanActive === 'molotov',
    incgrenadeActive:
      cleanActive === 'incgrenade' || cleanActive === 'incendiarygrenade',
    smokeActive: cleanActive === 'smokegrenade' || cleanActive === 'smoke',
    flash1Active: cleanActive === 'flashbang' || cleanActive === 'flash',
    flash2Active: false,
    heActive: cleanActive === 'hegrenade' || cleanActive === 'he',
    decoyActive: cleanActive === 'decoy',
  };
}

export interface PlayerZeusState {
  hasZeus: boolean;
  isZeusActive: boolean;
}

/**
 * Detects whether a player carries a Zeus x27 (`weapon_taser` / `taser` / `zeusx27`)
 * and whether it is currently drawn as the active weapon.
 */
export function resolvePlayerZeusState(
  weapons: readonly string[] | undefined | null,
  activeWeapon: string | undefined | null,
): PlayerZeusState {
  const cleanActive = resolveVpkIconFilename(activeWeapon || '');
  const isZeusKey = (key: string) =>
    key === 'zeusx27' || key === 'taser' || key === 'zeus';
  const isZeusActive = isZeusKey(cleanActive);
  const hasZeus =
    isZeusActive ||
    Boolean(
      weapons?.some((rawW) => {
        const clean = resolveVpkIconFilename(rawW);
        return isZeusKey(clean);
      }),
    );
  return { hasZeus, isZeusActive };
}

/**
 * Counts a player's exact carried utility items while strictly distinguishing
 * T-side Molotov (`molotov` / `weapon_molotov`) from CT-side Incendiary
 * (`incgrenade` / `weapon_incgrenade`), including cross-side pickups.
 */
export function resolvePlayerUtilityLoadout(
  utility: readonly PlayerUtilityKind[] | undefined | null,
  weapons?: readonly string[] | null,
): PlayerUtilityLoadout {
  let smokeCount = 0;
  let flashCount = 0;
  let heCount = 0;
  let molotovCount = 0;
  let incgrenadeCount = 0;
  let decoyCount = 0;

  if (utility && utility.length > 0) {
    for (const u of utility) {
      if (u === 'smoke') smokeCount += 1;
      else if (u === 'flash') flashCount += 1;
      else if (u === 'he') heCount += 1;
      else if (u === 'molotov') molotovCount += 1;
      else if (u === 'incgrenade') incgrenadeCount += 1;
      else if (u === 'decoy') decoyCount += 1;
    }
  } else if (weapons && weapons.length > 0) {
    for (const rawW of weapons) {
      const w = String(rawW || '').trim().toLowerCase();
      if (!w) continue;
      if (w.includes('smokegrenade') || w === 'smoke') smokeCount += 1;
      else if (w.includes('flashbang') || w === 'flash') flashCount += 1;
      else if (w.includes('hegrenade') || w === 'he') heCount += 1;
      else if (w.includes('molotov')) molotovCount += 1;
      else if (w.includes('incgrenade') || w.includes('incendiary')) incgrenadeCount += 1;
      else if (w.includes('decoy')) decoyCount += 1;
    }
  }

  return {
    smokeCount,
    flashCount,
    heCount,
    molotovCount,
    incgrenadeCount,
    decoyCount,
  };
}

/**
 * Computes Freezetime team utility header totals.
 * ONLY inside this team utility bar above the side cards, Molotovs and Incendiaries are
 * treated as one combined fire-grenade kind, displaying the Incendiary icon for CT and the
 * Molotov icon for T. Individual player cards (`resolvePlayerUtilityLoadout`) keep them distinct.
 */
export function resolveTeamUtilityHeaderTotals(
  players: ReadonlyArray<{
    utility?: readonly PlayerUtilityKind[];
    weapons?: readonly string[];
  }>,
  side: 'CT' | 'T',
): TeamUtilityHeaderTotals {
  let smoke = 0;
  let molotov = 0;
  let incgrenade = 0;
  let flash = 0;
  let he = 0;
  let decoy = 0;

  for (const p of players) {
    const loadout = resolvePlayerUtilityLoadout(p.utility, p.weapons);
    smoke += loadout.smokeCount;
    molotov += loadout.molotovCount;
    incgrenade += loadout.incgrenadeCount;
    flash += loadout.flashCount;
    he += loadout.heCount;
    decoy += loadout.decoyCount;
  }

  const combinedFireCount = molotov + incgrenade;
  const columns: TeamUtilityHeaderColumn[] = [
    { key: 'smoke', count: smoke },
    { key: side === 'CT' ? 'incgrenade' : 'molotov', count: combinedFireCount },
    { key: 'flash', count: flash },
    { key: 'he', count: he },
  ];

  const totalCount = smoke + combinedFireCount + flash + he;
  return {
    smoke,
    molotov,
    incgrenade,
    flash,
    he,
    decoy,
    totalCount,
    columns,
  };
}
