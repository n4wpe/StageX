const VPK_FILENAME_OVERRIDES: Record<string, string> = {
  incgrenade: 'incendiarygrenade',
  incgrenade_projectile: 'incendiarygrenade',
  incendiary: 'incendiarygrenade',
  cz75a: 'cz75auto',
  cz75: 'cz75auto',
  cz75_auto: 'cz75auto',
  'cz75-auto': 'cz75auto',
  defusekit: 'defusekit',
  defuser: 'defusekit',
  knife_ct: 'ctdefaultknife',
  knife_default: 'knife',
  knife_default_ct: 'ctdefaultknife',
  knife_default_t: 'knife_t',
  knife_gg: 'knife',
  knifegg: 'knife',
  knife_ghost: 'knife',
  melee: 'knife',
  fists: 'knife',
  ctdefaultknife: 'ctdefaultknife',
  ct_logo: 'ct_logo',
  t_logo: 't_logo',
  c4: 'c4',
  planted_c4: 'c4',
  planted_c4_survival: 'c4_explosion',
  explosion: 'explosion',
  taser: 'zeusx27',
  zeus: 'zeusx27',
  zeusx27: 'zeusx27',
  usp_silencer_off: 'usp_withoutsilencer',
  usp_withoutsilencer: 'usp_withoutsilencer',
  usp_s: 'usp_silencer',
  usps: 'usp_silencer',
  m4a1_silencer_off: 'm4a1',
  m4a1_s: 'm4a1_silencer',
  m4a1s: 'm4a1_silencer',
  m4a4: 'm4a1',
  m249: 'negev',
  galil: 'galilar',
  mp5_sd: 'mp5sd',
  r8: 'revolver',
  r8_revolver: 'revolver',
  tec_9: 'tec9',
  'tec-9': 'tec9',
  five_seven: 'fiveseven',
  'five-seven': 'fiveseven',
  dual_berettas: 'elite',
  elites: 'elite',
  sg556: 'sg553',
  hkp2000: 'p2000',
  flash: 'flashbang',
  flashbang: 'flashbang',
  smoke: 'smokegrenade',
  smokegrenade: 'smokegrenade',
  he: 'hegrenade',
  hegrenade: 'hegrenade',
  molotov: 'molotov',
  molotov_grenade: 'molotov',
  decoy: 'decoy',
  knife_bayonet: 'bayonet',
  bayonet: 'bayonet',
  world: 'world',
  worldspawn: 'world',
  worldent: 'world',
  trigger_hurt: 'world',
  fall: 'world',
  suicide: 'icon_suicide',
  icon_suicide: 'icon_suicide',
  c4_explosion: 'c4_explosion',
  flashbang_assist: 'flashbang_assist',
  inferno: 'inferno',
  firebomb: 'inferno',
  env_fire: 'inferno',
  entityflame: 'inferno',
  headshot: 'icon_headshot',
  icon_headshot: 'icon_headshot',
  penetrate: 'penetrate',
  wallbang: 'penetrate',
  smoke_kill: 'smoke_kill',
  throughsmoke: 'smoke_kill',
  noscope: 'noscope',
  blind_kill: 'blind_kill',
  attackerblind: 'blind_kill',
  inairkill: 'inairkill',
  attackerinair: 'inairkill',
};

/**
 * Strips leading `weapon_` prefix from CS2 & CS:GO Legacy GSI keys and resolves
 * the exact filename inside `/icons/${filename}.svg`.
 */
export function resolveVpkIconFilename(rawKey: string): string {
  const normalized = rawKey
    .trim()
    .toLowerCase()
    .replace(/^weapon_/, '');

  if (!normalized) return 'knife';
  return VPK_FILENAME_OVERRIDES[normalized] ?? normalized;
}

export function getVpkIconUrl(rawKey: string): string {
  return `/icons/${resolveVpkIconFilename(rawKey)}.svg`;
}

const KNIFE_AND_UTILITY_PREFIXES = [
  'weapon_knife',
  'weapon_bayonet',
  'knife',
  'ctdefaultknife',
  'bayonet',
  'weapon_c4',
  'c4',
  'planted_c4',
  'weapon_flashbang',
  'weapon_smokegrenade',
  'weapon_hegrenade',
  'weapon_molotov',
  'weapon_incgrenade',
  'weapon_decoy',
];

const PISTOL_KEYS = new Set([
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

/**
 * Picks a holstered secondary weapon from a player's carried weapon list
 * so the HUD can render active (opacity-100) + holstered (opacity-45) icons.
 */
export function selectHolsteredSecondaryWeapon(weapons: string[], activeWeapon: string): string | null {
  const activeNorm = resolveVpkIconFilename(activeWeapon);
  const candidates = weapons.filter((w) => {
    const clean = w.trim().toLowerCase();
    const resolved = resolveVpkIconFilename(clean);
    if (!resolved || resolved === activeNorm) return false;
    if (KNIFE_AND_UTILITY_PREFIXES.some((prefix) => clean.startsWith(prefix))) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) return null;
  const pistol = candidates.find((w) => PISTOL_KEYS.has(resolveVpkIconFilename(w)));
  return pistol ?? candidates[0];
}
