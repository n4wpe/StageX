import type { PlayerMetadata, TeamSide, WorldVec3 } from '../types/stagex';
import type { NormalizedPlayer } from './gsiDataHandler';
import type { PlayerUtilityKind } from './sidebarWeapons';
import { resolveMapC4Radius } from './bombDamageCalc';

export const DEMO_PLANTED_BOMB_POSITION: WorldVec3 = {
  x: -440,
  y: -1740,
  z: -168,
};

function normalizeCountryCode(raw: string): string {
  const clean = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(clean) ? clean : '';
}

interface DemoPlayerTemplate {
  steamId64: string;
  alias: string;
  realName: string;
  countryCode: string;
  role: string;
  hp: number;
  armor: number;
  helmet: boolean;
  money: number;
  roundSpent: number;
  kills: number;
  deaths: number;
  assists: number;
  adr: number;
  hsPercent: number;
  roundKills: number;
  roundDamageDealt: number;
  isAlive: boolean;
  /** Distance multiplier relative to map C4 radius (0.5 = lethal close, ~3.0 = partial, >3.5 = safe) */
  bombRadiusMultiplier: number;
  ctLoadout: {
    activeWeapon: string;
    weapons: string[];
    ammoClip: number;
    ammoReserve: number;
    utility: PlayerUtilityKind[];
    hasDefuseKit: boolean;
  };
  tLoadout: {
    activeWeapon: string;
    weapons: string[];
    ammoClip: number;
    ammoReserve: number;
    utility: PlayerUtilityKind[];
    hasBomb: boolean;
  };
}

const DEMO_TEAM_A_TEMPLATES: readonly DemoPlayerTemplate[] = [
  {
    steamId64: '76561198990000101',
    alias: 'Player 1',
    realName: 'Player 1',
    countryCode: 'FR',
    role: 'AWPer',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 4750,
    roundSpent: 5750,
    kills: 21,
    deaths: 11,
    assists: 5,
    adr: 98,
    hsPercent: 48,
    roundKills: 2,
    roundDamageDealt: 184,
    isAlive: true,
    bombRadiusMultiplier: 0.55,
    ctLoadout: {
      activeWeapon: 'weapon_awp',
      weapons: ['weapon_awp', 'weapon_usp_silencer', 'weapon_knife'],
      ammoClip: 5,
      ammoReserve: 30,
      utility: ['incgrenade', 'smoke', 'flash', 'flash'],
      hasDefuseKit: true,
    },
    tLoadout: {
      activeWeapon: 'weapon_awp',
      weapons: ['weapon_awp', 'weapon_glock', 'weapon_knife'],
      ammoClip: 5,
      ammoReserve: 30,
      utility: ['molotov', 'smoke', 'flash', 'flash'],
      hasBomb: false,
    },
  },
  {
    steamId64: '76561198990000102',
    alias: 'Player 2',
    realName: 'Player 2',
    countryCode: 'EE',
    role: 'Lurker',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 3200,
    roundSpent: 4100,
    kills: 17,
    deaths: 10,
    assists: 4,
    adr: 84,
    hsPercent: 56,
    roundKills: 1,
    roundDamageDealt: 112,
    isAlive: true,
    bombRadiusMultiplier: 3.16,
    ctLoadout: {
      activeWeapon: 'weapon_m4a1_silencer',
      weapons: ['weapon_m4a1_silencer', 'weapon_p250', 'weapon_knife'],
      ammoClip: 16,
      ammoReserve: 60,
      utility: ['smoke', 'flash', 'he'],
      hasDefuseKit: true,
    },
    tLoadout: {
      activeWeapon: 'weapon_ak47',
      weapons: ['weapon_ak47', 'weapon_p250', 'weapon_knife'],
      ammoClip: 24,
      ammoReserve: 90,
      utility: ['molotov', 'smoke', 'flash', 'he'],
      hasBomb: false,
    },
  },
  {
    steamId64: '76561198990000103',
    alias: 'Player 3',
    realName: 'Player 3',
    countryCode: 'FR',
    role: 'IGL',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 1950,
    roundSpent: 4400,
    kills: 11,
    deaths: 14,
    assists: 8,
    adr: 67,
    hsPercent: 44,
    roundKills: 0,
    roundDamageDealt: 58,
    isAlive: true,
    bombRadiusMultiplier: 2.95,
    ctLoadout: {
      activeWeapon: 'weapon_m4a1',
      weapons: ['weapon_m4a1', 'weapon_usp_silencer', 'weapon_knife'],
      ammoClip: 22,
      ammoReserve: 90,
      utility: ['incgrenade', 'flash', 'he'],
      hasDefuseKit: false,
    },
    tLoadout: {
      activeWeapon: 'weapon_ak47',
      weapons: ['weapon_ak47', 'weapon_glock', 'weapon_knife'],
      ammoClip: 18,
      ammoReserve: 90,
      utility: ['smoke', 'flash', 'he'],
      hasBomb: true,
    },
  },
  {
    steamId64: '76561198990000104',
    alias: 'Player 4',
    realName: 'Player 4',
    countryCode: 'GB',
    role: 'Anchor',
    hp: 100,
    armor: 100,
    helmet: false,
    money: 2650,
    roundSpent: 3150,
    kills: 14,
    deaths: 12,
    assists: 6,
    adr: 76,
    hsPercent: 52,
    roundKills: 0,
    roundDamageDealt: 42,
    isAlive: true,
    bombRadiusMultiplier: 4.1,
    ctLoadout: {
      activeWeapon: 'weapon_mp9',
      weapons: ['weapon_mp9', 'weapon_usp_silencer', 'weapon_knife'],
      ammoClip: 30,
      ammoReserve: 120,
      utility: ['smoke', 'flash', 'flash'],
      hasDefuseKit: true,
    },
    tLoadout: {
      activeWeapon: 'weapon_galilar',
      weapons: ['weapon_galilar', 'weapon_glock', 'weapon_knife'],
      ammoClip: 35,
      ammoReserve: 90,
      utility: ['molotov', 'flash', 'flash'],
      hasBomb: false,
    },
  },
  {
    steamId64: '76561198990000105',
    alias: 'Player 5',
    realName: 'Player 5',
    countryCode: 'IL',
    role: 'Entry Fragger',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 1400,
    roundSpent: 4300,
    kills: 15,
    deaths: 13,
    assists: 3,
    adr: 81,
    hsPercent: 58,
    roundKills: 1,
    roundDamageDealt: 89,
    isAlive: true,
    bombRadiusMultiplier: 1.4,
    ctLoadout: {
      activeWeapon: 'weapon_m4a1_silencer',
      weapons: ['weapon_m4a1_silencer', 'weapon_usp_silencer', 'weapon_knife'],
      ammoClip: 20,
      ammoReserve: 80,
      utility: ['smoke', 'flash', 'he'],
      hasDefuseKit: false,
    },
    tLoadout: {
      activeWeapon: 'weapon_ak47',
      weapons: ['weapon_ak47', 'weapon_glock', 'weapon_knife'],
      ammoClip: 30,
      ammoReserve: 90,
      utility: ['molotov', 'smoke', 'flash'],
      hasBomb: false,
    },
  },
];

const DEMO_TEAM_B_TEMPLATES: readonly DemoPlayerTemplate[] = [
  {
    steamId64: '76561198990000201',
    alias: 'Player 6',
    realName: 'Player 6',
    countryCode: 'RU',
    role: 'Entry Fragger',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 5400,
    roundSpent: 4700,
    kills: 24,
    deaths: 12,
    assists: 4,
    adr: 106,
    hsPercent: 63,
    roundKills: 2,
    roundDamageDealt: 196,
    isAlive: true,
    bombRadiusMultiplier: 2.74,
    ctLoadout: {
      activeWeapon: 'weapon_m4a1',
      weapons: ['weapon_m4a1', 'weapon_deagle', 'weapon_knife'],
      ammoClip: 26,
      ammoReserve: 90,
      utility: ['incgrenade', 'smoke', 'flash', 'he'],
      hasDefuseKit: true,
    },
    tLoadout: {
      activeWeapon: 'weapon_ak47',
      weapons: ['weapon_ak47', 'weapon_deagle', 'weapon_knife'],
      ammoClip: 24,
      ammoReserve: 90,
      utility: ['molotov', 'smoke', 'flash', 'he'],
      hasBomb: false,
    },
  },
  {
    steamId64: '76561198990000202',
    alias: 'Player 7',
    realName: 'Player 7',
    countryCode: 'RU',
    role: 'AWPer',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 6150,
    roundSpent: 5850,
    kills: 18,
    deaths: 9,
    assists: 3,
    adr: 86,
    hsPercent: 39,
    roundKills: 1,
    roundDamageDealt: 108,
    isAlive: true,
    bombRadiusMultiplier: 3.12,
    ctLoadout: {
      activeWeapon: 'weapon_awp',
      weapons: ['weapon_awp', 'weapon_usp_silencer', 'weapon_knife'],
      ammoClip: 4,
      ammoReserve: 30,
      utility: ['smoke', 'flash', 'flash'],
      hasDefuseKit: true,
    },
    tLoadout: {
      activeWeapon: 'weapon_awp',
      weapons: ['weapon_awp', 'weapon_glock', 'weapon_knife'],
      ammoClip: 4,
      ammoReserve: 30,
      utility: ['smoke', 'flash', 'flash'],
      hasBomb: false,
    },
  },
  {
    steamId64: '76561198990000203',
    alias: 'Player 8',
    realName: 'Player 8',
    countryCode: 'RU',
    role: 'IGL',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 2850,
    roundSpent: 4100,
    kills: 10,
    deaths: 14,
    assists: 7,
    adr: 64,
    hsPercent: 49,
    roundKills: 0,
    roundDamageDealt: 37,
    isAlive: true,
    bombRadiusMultiplier: 0.72,
    ctLoadout: {
      activeWeapon: 'weapon_m4a1_silencer',
      weapons: ['weapon_m4a1_silencer', 'weapon_usp_silencer', 'weapon_knife'],
      ammoClip: 18,
      ammoReserve: 60,
      utility: ['incgrenade', 'smoke', 'flash'],
      hasDefuseKit: true,
    },
    tLoadout: {
      activeWeapon: 'weapon_ak47',
      weapons: ['weapon_ak47', 'weapon_glock', 'weapon_knife'],
      ammoClip: 18,
      ammoReserve: 90,
      utility: ['molotov', 'smoke', 'flash'],
      hasBomb: true,
    },
  },
  {
    steamId64: '76561198990000204',
    alias: 'Player 9',
    realName: 'Player 9',
    countryCode: 'UA',
    role: 'Anchor',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 3900,
    roundSpent: 3400,
    kills: 15,
    deaths: 11,
    assists: 5,
    adr: 79,
    hsPercent: 51,
    roundKills: 0,
    roundDamageDealt: 64,
    isAlive: true,
    bombRadiusMultiplier: 3.38,
    ctLoadout: {
      activeWeapon: 'weapon_m4a1_silencer',
      weapons: ['weapon_m4a1_silencer', 'weapon_p250', 'weapon_knife'],
      ammoClip: 20,
      ammoReserve: 80,
      utility: ['flash', 'he'],
      hasDefuseKit: false,
    },
    tLoadout: {
      activeWeapon: 'weapon_galilar',
      weapons: ['weapon_galilar', 'weapon_p250', 'weapon_knife'],
      ammoClip: 35,
      ammoReserve: 90,
      utility: ['flash', 'he'],
      hasBomb: false,
    },
  },
  {
    steamId64: '76561198990000205',
    alias: 'Player 10',
    realName: 'Player 10',
    countryCode: 'RU',
    role: 'Lurker',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 2100,
    roundSpent: 3900,
    kills: 12,
    deaths: 14,
    assists: 6,
    adr: 72,
    hsPercent: 53,
    roundKills: 0,
    roundDamageDealt: 74,
    isAlive: true,
    bombRadiusMultiplier: 1.9,
    ctLoadout: {
      activeWeapon: 'weapon_m4a1_silencer',
      weapons: ['weapon_m4a1_silencer', 'weapon_usp_silencer', 'weapon_knife'],
      ammoClip: 20,
      ammoReserve: 80,
      utility: ['smoke', 'flash', 'he'],
      hasDefuseKit: true,
    },
    tLoadout: {
      activeWeapon: 'weapon_ak47',
      weapons: ['weapon_ak47', 'weapon_glock', 'weapon_knife'],
      ammoClip: 30,
      ammoReserve: 90,
      utility: ['molotov', 'smoke', 'flash'],
      hasBomb: false,
    },
  },
];

export interface DemoHudRosterInput {
  teamASide: TeamSide;
  teamBSide: TeamSide;
  teamAId?: string;
  teamBId?: string;
  configuredPlayers?: PlayerMetadata[];
  focusedDemoSteamId?: string | null;
  demoFlashValue?: number;
  demo1v1Enabled?: boolean;
  mapName?: string | null;
}

export interface DemoHudRosterResult {
  teamAPlayers: NormalizedPlayer[];
  teamBPlayers: NormalizedPlayer[];
  allPlayers: NormalizedPlayer[];
  focusedPlayer: NormalizedPlayer;
}

function buildSideRoster(
  templates: readonly DemoPlayerTemplate[],
  side: TeamSide,
  teamId: string | undefined,
  slotOffset: number,
  configuredTeamPlayers: PlayerMetadata[],
  c4Radius: number,
): NormalizedPlayer[] {
  return templates.map((tpl, idx) => {
    const meta = configuredTeamPlayers[idx];
    const canonicalSlot = slotOffset + idx + 1;
    const isCt = side === 'CT';
    const loadout = isCt ? tpl.ctLoadout : tpl.tLoadout;
    const rawCountry = (meta?.countryCode ?? meta?.country ?? tpl.countryCode).trim();
    const countryCode = normalizeCountryCode(rawCountry) || tpl.countryCode;

    return {
      steamId64: meta?.steamId64 || tpl.steamId64,
      name: meta?.alias || tpl.alias,
      alias: meta?.alias || tpl.alias,
      realName: meta?.realName || tpl.realName,
      country: countryCode.toLowerCase(),
      countryCode,
      teamId: meta?.teamId ?? teamId ?? null,
      role: meta?.role || tpl.role,
      ...(meta?.avatarUrl ? { avatarUrl: meta.avatarUrl } : {}),
      ...(meta?.avatarFraming ? { avatarFraming: meta.avatarFraming } : {}),
      ...(meta?.vdoNinjaUrl ? { vdoNinjaUrl: meta.vdoNinjaUrl } : {}),
      teamSide: side,
      hp: tpl.hp,
      armor: tpl.armor,
      helmet: tpl.helmet,
      money: tpl.money,
      kills: tpl.kills,
      deaths: tpl.deaths,
      assists: tpl.assists,
      adr: tpl.adr,
      hsPercent: tpl.hsPercent,
      activeWeapon: loadout.activeWeapon,
      weapons: [...loadout.weapons],
      utility: [...loadout.utility],
      hasDefuseKit: isCt ? tpl.ctLoadout.hasDefuseKit : false,
      hasBomb: !isCt ? tpl.tLoadout.hasBomb : false,
      ammoClip: loadout.ammoClip,
      ammoReserve: loadout.ammoReserve,
      isAlive: tpl.isAlive,
      observerSlot: canonicalSlot,
      rawObserverSlot: canonicalSlot === 10 ? 0 : canonicalSlot,
      canonicalSlot,
      hotkeyLabel: String(canonicalSlot % 10),
      roundKills: tpl.roundKills,
      roundDamage: tpl.roundDamageDealt,
      roundDamageDealt: tpl.roundDamageDealt,
      roundSpent: tpl.roundSpent,
      prevRoundDamage: tpl.roundDamageDealt,
      prevRoundKills: tpl.roundKills,
      flashed: 0,
      burning: 0,
      smoked: 0,
      isSpectated: false,
      shotFiredNonce: 0,
      position: {
        x: Math.round(DEMO_PLANTED_BOMB_POSITION.x + tpl.bombRadiusMultiplier * c4Radius),
        y: DEMO_PLANTED_BOMB_POSITION.y,
        z: DEMO_PLANTED_BOMB_POSITION.z,
      },
    };
  });
}

/**
 * Generates realistic 5v5 broadcast demo player cards (Left Team A slots 1..5, Right Team B slots 6..0)
 * and a live focused player card for visual inspection/editing when no live CS2/CS:GO GSI players are connected.
 * Reuses configured tournament roster players for Team A / Team B whenever present.
 */
export function buildDemoHudRoster({
  teamASide,
  teamBSide,
  teamAId,
  teamBId,
  configuredPlayers = [],
  focusedDemoSteamId = null,
  demoFlashValue = 0,
  demo1v1Enabled = false,
  mapName = 'de_mirage',
}: DemoHudRosterInput): DemoHudRosterResult {
  const c4Radius = resolveMapC4Radius(mapName);
  const teamAConfigured = teamAId
    ? configuredPlayers.filter((p) => p.teamId === teamAId).slice(0, 5)
    : [];
  const teamBConfigured = teamBId
    ? configuredPlayers.filter((p) => p.teamId === teamBId).slice(0, 5)
    : [];

  const teamAPlayers = buildSideRoster(
    DEMO_TEAM_A_TEMPLATES,
    teamASide,
    teamAId,
    0,
    teamAConfigured,
    c4Radius,
  );
  const teamBPlayers = buildSideRoster(
    DEMO_TEAM_B_TEMPLATES,
    teamBSide,
    teamBId,
    5,
    teamBConfigured,
    c4Radius,
  );

  if (demo1v1Enabled) {
    for (const p of teamAPlayers) {
      const isLeftDuelist = p.canonicalSlot === 4;
      p.isAlive = isLeftDuelist;
      p.hp = isLeftDuelist ? 100 : 0;
      if (isLeftDuelist) {
        p.roundKills = Math.max(1, p.roundKills ?? 0);
      } else {
        p.armor = 0;
        p.helmet = false;
        p.weapons = [];
        p.utility = [];
        p.hasDefuseKit = false;
        p.hasBomb = false;
      }
    }
    for (const p of teamBPlayers) {
      const isRightDuelist = p.canonicalSlot === 7;
      p.isAlive = isRightDuelist;
      p.hp = isRightDuelist ? 100 : 0;
      if (isRightDuelist) {
        p.roundKills = Math.max(2, p.roundKills ?? 0);
      } else {
        p.armor = 0;
        p.helmet = false;
        p.weapons = [];
        p.utility = [];
        p.hasDefuseKit = false;
        p.hasBomb = false;
      }
    }
  }

  const allPlayers = [...teamAPlayers, ...teamBPlayers];
  const resolvedFocus =
    (focusedDemoSteamId ? allPlayers.find((p) => p.steamId64 === focusedDemoSteamId && (!demo1v1Enabled || p.isAlive)) : undefined) ??
    (demo1v1Enabled ? teamBPlayers.find((p) => p.isAlive) : undefined) ??
    allPlayers.find((p) => p.isAlive) ??
    allPlayers[0];

  const clampedFlash = Math.max(0, Math.min(255, Math.round(demoFlashValue || 0)));

  for (const player of allPlayers) {
    const isTarget = player.steamId64 === resolvedFocus.steamId64;
    player.isSpectated = isTarget;
    if (isTarget && clampedFlash > 0 && player.isAlive) {
      player.flashed = clampedFlash;
    }
  }

  return {
    teamAPlayers,
    teamBPlayers,
    allPlayers,
    focusedPlayer: resolvedFocus,
  };
}
