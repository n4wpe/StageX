export const CS2_GSI_PATH =
  '.../Counter-Strike Global Offensive/game/csgo/cfg/gamestate_integration_stagex.cfg';
export const CSGO_LEGACY_GSI_PATH =
  '.../Counter-Strike Global Offensive/csgo/cfg/gamestate_integration_stagex.cfg';

/**
 * Normalizes any loopback origin ("localhost", "http://127.0.0", "127.0.0.1")
 * to use explicit IPv4 loopback `127.0.0.1` so CS2/CS:GO avoids DNS lookup overhead,
 * while preserving deployed HTTPS origins (e.g. Railway / Render) intact.
 */
export function normalizeGsiLoopbackOrigin(origin?: string): string {
  const raw = (origin || 'http://127.0.0.1:3000').trim().replace(/\/+$/, '');
  if (!raw) return 'http://127.0.0.1:3000';
  return raw
    .replace(/^(https?:\/\/)localhost(?=[:/]|$)/i, '$1127.0.0.1')
    .replace(/^(https?:\/\/)127\.0\.0(?=[:/]|$)/i, '$1127.0.0.1');
}

/**
 * Resolves the active GSI origin: uses explicit override if provided,
 * otherwise `window.location.origin` in the browser, or `http://127.0.0.1:3000` on SSR/Node.
 */
export function resolveDynamicGsiOrigin(overrideOrigin?: string): string {
  const candidate =
    overrideOrigin?.trim() ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://127.0.0.1:3000');
  return normalizeGsiLoopbackOrigin(candidate);
}

export function buildGsiEndpointUrl(overrideOrigin?: string): string {
  return `${resolveDynamicGsiOrigin(overrideOrigin)}/gsi`;
}

export function buildGsiCfgContent(
  targetGame: 'CS2' | 'CSGO_LEGACY' = 'CS2',
  origin?: string,
): string {
  const header =
    targetGame === 'CSGO_LEGACY'
      ? 'StageX CS:GO Legacy Broadcast Integration'
      : 'StageX CS2 Broadcast Integration';
  const gsiUri = buildGsiEndpointUrl(origin);

  return `"${header}"
{
  "uri" "${gsiUri}"
  "timeout" "5.0"
  "buffer"  "0.05"
  "throttle" "0.05"
  "heartbeat" "5.0"
  "data"
  {
    "provider"            "1"
    "map"                 "1"
    "round"               "1"
    "player_id"              "1"
    "player_state"           "1"
    "player_weapons"         "1"
    "player_match_stats"     "1"
    "player_position"        "1"
    "allplayers_id"          "1"
    "allplayers_state"       "1"
    "allplayers_match_stats" "1"
    "allplayers_weapons"     "1"
    "allplayers_position"    "1"
    "allgrenades"            "1"
    "bomb"                   "1"
    "phase_countdowns"       "1"
  }
}
`;
}

export const GSI_CFG_TEMPLATE = buildGsiCfgContent('CS2', 'http://127.0.0.1:3000');

export const CS2_DEATHNOTICES_CMD = 'cl_draw_only_deathnotices 1';

export function buildObsHudUrl(origin?: string): string {
  if (!origin) return '/hud?obs=true';
  return `${origin.replace(/\/+$/, '')}/hud?obs=true`;
}

export function downloadGsiConfigFile(
  targetGame: 'CS2' | 'CSGO_LEGACY' = 'CS2',
  origin?: string,
): void {
  const content = buildGsiCfgContent(targetGame, origin);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'gamestate_integration_stagex.cfg';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
