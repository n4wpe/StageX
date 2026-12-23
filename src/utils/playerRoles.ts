import type {
  PlayerCtSideSubrole,
  PlayerMainRole,
  PlayerMetadata,
  PlayerRole,
  PlayerTSideSubrole,
} from '../types/stagex';

export const PLAYER_MAIN_ROLES: readonly PlayerMainRole[] = [
  'Entry Fragger',
  'Anchor',
  'Lurker',
  'IGL',
  'AWPer',
] as const;

export const PLAYER_T_SUBROLES: readonly PlayerTSideSubrole[] = [
  'Space Creator',
  'Star Rifler',
  'Trader',
  'Support (Util Thrower)',
] as const;

export const PLAYER_CT_SUBROLES: readonly PlayerCtSideSubrole[] = [
  'Rotator',
  'Aggressive Rifler',
  'Secondary AWPer',
  'Closer',
] as const;

export interface PlayerRoleOptionGroup {
  label: string;
  roles: readonly PlayerRole[];
}

export const PLAYER_ROLE_GROUPS: readonly PlayerRoleOptionGroup[] = [
  { label: 'Main Roles', roles: PLAYER_MAIN_ROLES },
  { label: 'T-Side Subroles', roles: PLAYER_T_SUBROLES },
  { label: 'CT-Side Subroles', roles: PLAYER_CT_SUBROLES },
] as const;

export const DEFAULT_PLAYER_ROLE: PlayerMainRole = 'Entry Fragger';

const ROLE_LOOKUP: Record<string, PlayerRole> = {
  // 5 Main Roles
  'entry fragger': 'Entry Fragger',
  entryfragger: 'Entry Fragger',
  entry: 'Entry Fragger',
  anchor: 'Anchor',
  'site anchor': 'Anchor',
  lurker: 'Lurker',
  lurk: 'Lurker',
  igl: 'IGL',
  'in-game leader': 'IGL',
  'in game leader': 'IGL',
  awper: 'AWPer',
  awp: 'AWPer',
  'primary awper': 'AWPer',
  // T-Side Subroles
  'space creator': 'Space Creator',
  spacecreator: 'Space Creator',
  'star rifler': 'Star Rifler',
  starrifler: 'Star Rifler',
  trader: 'Trader',
  'trade fragger': 'Trader',
  'support (util thrower)': 'Support (Util Thrower)',
  support: 'Support (Util Thrower)',
  'util thrower': 'Support (Util Thrower)',
  'support util thrower': 'Support (Util Thrower)',
  'support / util thrower': 'Support (Util Thrower)',
  // CT-Side Subroles
  rotator: 'Rotator',
  rotate: 'Rotator',
  'aggressive rifler': 'Aggressive Rifler',
  'aggro rifler': 'Aggressive Rifler',
  'secondary awper': 'Secondary AWPer',
  'secondary awp': 'Secondary AWPer',
  '2nd awper': 'Secondary AWPer',
  'second awper': 'Secondary AWPer',
  closer: 'Closer',
  // Legacy compatibility
  rifler: 'Rifler',
};

const T_SUBROLE_LOOKUP: Record<string, PlayerTSideSubrole> = {
  'space creator': 'Space Creator',
  spacecreator: 'Space Creator',
  'star rifler': 'Star Rifler',
  starrifler: 'Star Rifler',
  trader: 'Trader',
  'trade fragger': 'Trader',
  'support (util thrower)': 'Support (Util Thrower)',
  support: 'Support (Util Thrower)',
  'util thrower': 'Support (Util Thrower)',
  'support util thrower': 'Support (Util Thrower)',
  'support / util thrower': 'Support (Util Thrower)',
};

const CT_SUBROLE_LOOKUP: Record<string, PlayerCtSideSubrole> = {
  rotator: 'Rotator',
  rotate: 'Rotator',
  'aggressive rifler': 'Aggressive Rifler',
  'aggro rifler': 'Aggressive Rifler',
  'secondary awper': 'Secondary AWPer',
  'secondary awp': 'Secondary AWPer',
  '2nd awper': 'Secondary AWPer',
  'second awper': 'Secondary AWPer',
  closer: 'Closer',
};

function normalizeKey(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normalizePlayerRole(
  raw: unknown,
  fallback: PlayerRole = DEFAULT_PLAYER_ROLE,
): PlayerRole {
  const key = normalizeKey(raw);
  if (!key) return fallback;
  return ROLE_LOOKUP[key] ?? fallback;
}

export function normalizeTSideSubrole(raw: unknown): PlayerTSideSubrole | undefined {
  const key = normalizeKey(raw);
  if (!key || key === 'none' || key === '-') return undefined;
  return T_SUBROLE_LOOKUP[key];
}

export function normalizeCtSideSubrole(raw: unknown): PlayerCtSideSubrole | undefined {
  const key = normalizeKey(raw);
  if (!key || key === 'none' || key === '-') return undefined;
  return CT_SUBROLE_LOOKUP[key];
}

export function normalizeRoleForEditor(role: PlayerRole | string | undefined): PlayerRole {
  if (!role) return DEFAULT_PLAYER_ROLE;
  if (role === 'Entry') return 'Entry Fragger';
  return normalizePlayerRole(role, DEFAULT_PLAYER_ROLE);
}

export function formatPlayerRoleDisplay(role: string | undefined): string {
  if (!role) return DEFAULT_PLAYER_ROLE;
  if (role === 'Entry') return 'Entry Fragger';
  return role;
}

export function formatPlayerRolesSummary(
  player: Pick<PlayerMetadata, 'role' | 'tSubrole' | 'ctSubrole'>,
): string {
  const parts: string[] = [formatPlayerRoleDisplay(player.role)];
  if (player.tSubrole) parts.push(`T: ${player.tSubrole}`);
  if (player.ctSubrole) parts.push(`CT: ${player.ctSubrole}`);
  return parts.join(' · ');
}
