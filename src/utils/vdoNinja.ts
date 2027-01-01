import type { PlayerMetadata } from '../types/stagex';
import { playersShareSteamIdOrAlias } from './playerMatcher';

export const DEFAULT_VDO_NINJA_ORIGIN = 'https://vdo.ninja';
export const DEFAULT_VDO_NINJA_ROOM = 'StageX';
export const DEFAULT_VDO_NINJA_CASTER_ROOM = 'StageX_Casters';

/**
 * Clean broadcast embed query string appended to every VDO.Ninja player viewer URL:
 * strips all UI chrome, auto-starts video, mutes/disables audio to prevent echo,
 * enables transparent background, and caps bitrate/FPS for 10-way WebRTC stability.
 */
export const VDO_NINJA_BROADCAST_FLAGS = [
  'cleanoutput',
  'autostart',
  'muted',
  'noaudio',
  'transparent',
] as const;

export const VDO_NINJA_BROADCAST_KV: ReadonlyArray<readonly [string, string]> = [
  ['bitrate', '800'],
  ['fps', '30'],
];

/**
 * Caster desk VDO.Ninja viewer flags: stereo broadcast audio ON, clean chrome-free output,
 * higher video bitrate (2500kbps) + 128kbps voice audio for commentary clarity.
 */
export const VDO_NINJA_CASTER_VIEW_FLAGS = [
  'cleanoutput',
  'autostart',
  'transparent',
  'stereo',
] as const;

export const VDO_NINJA_CASTER_VIEW_KV: ReadonlyArray<readonly [string, string]> = [
  ['bitrate', '2500'],
  ['fps', '30'],
  ['audiobitrate', '128'],
];

export interface ParsedVdoNinjaLink {
  origin: string;
  streamId: string;
  room: string;
  extraParams: Array<[string, string | null]>;
}

export interface VdoNinjaRoomAssignment {
  steamId64: string;
  alias: string;
  streamId: string;
  room: string;
  viewUrl: string;
  pushUrl: string;
}

export interface VdoNinjaStreamSignal {
  streamId: string | null;
  status: 'live' | 'offline';
}

const STREAM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const ROOM_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,48}$/;

const MANAGED_VIEW_PARAM_KEYS = new Set([
  'view',
  'push',
  'room',
  'cleanoutput',
  'autostart',
  'muted',
  'noaudio',
  'novideo',
  'transparent',
  'bitrate',
  'audiobitrate',
  'fps',
  'volume',
]);

export function sanitizeVdoNinjaToken(raw: string, fallback = 'player'): string {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 40);
  return cleaned || fallback;
}

export function sanitizeVdoNinjaRoomName(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return DEFAULT_VDO_NINJA_ROOM;
  const cleaned = sanitizeVdoNinjaToken(trimmed, DEFAULT_VDO_NINJA_ROOM).slice(0, 48);
  return ROOM_NAME_PATTERN.test(cleaned) ? cleaned : DEFAULT_VDO_NINJA_ROOM;
}

/**
 * Parses either a bare VDO.Ninja Stream ID (e.g. "b1t_cam") or a full VDO.Ninja URL
 * (e.g. "https://vdo.ninja/?view=b1t_cam&room=StageX").
 * Rejects unsafe protocols (javascript:, data:, blob:, file:) and invalid inputs.
 */
export function parseVdoNinjaInput(raw: string | undefined | null): ParsedVdoNinjaLink | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Explicitly block dangerous schemes
  if (/^(javascript|data|blob|file|vbscript):/i.test(trimmed)) {
    return null;
  }

  // Bare stream ID (no slashes, no protocol, no whitespace, no query punctuation)
  if (STREAM_ID_PATTERN.test(trimmed)) {
    return {
      origin: DEFAULT_VDO_NINJA_ORIGIN,
      streamId: trimmed,
      room: '',
      extraParams: [],
    };
  }

  // Handle scheme-less vdo.ninja URLs such as "vdo.ninja/?view=b1t_cam"
  let candidate = trimmed;
  if (/^([a-z0-9-]+\.)*vdo\.ninja(\/|\?|$)/i.test(candidate)) {
    candidate = `https://${candidate}`;
  } else if (/^http:\/\/([a-z0-9-]+\.)*vdo\.ninja(\/|\?|$)/i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }

  const viewParam = parsed.searchParams.get('view')?.trim() ?? '';
  const pushParam = parsed.searchParams.get('push')?.trim() ?? '';
  const rawStreamId = viewParam || pushParam;
  if (!rawStreamId || !STREAM_ID_PATTERN.test(rawStreamId)) {
    return null;
  }

  const rawRoom = parsed.searchParams.get('room')?.trim() ?? '';
  const room = rawRoom ? sanitizeVdoNinjaToken(rawRoom, '').slice(0, 48) : '';

  const extraParams: Array<[string, string | null]> = [];
  parsed.searchParams.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (MANAGED_VIEW_PARAM_KEYS.has(lower)) return;
    // Strip unsafe or audio-enabling parameters from broadcast output
    if (lower === 'audio' || lower === 'stereo' || lower === 'audiodevice') return;
    extraParams.push([key, value === '' ? null : value]);
  });

  const normalizedOrigin = `${parsed.protocol}//${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')}`;

  return {
    origin: normalizedOrigin || DEFAULT_VDO_NINJA_ORIGIN,
    streamId: rawStreamId,
    room,
    extraParams,
  };
}

/**
 * Normalizes any pasted VDO.Ninja Stream ID or full `&view=` URL into a clean,
 * muted, zero-UI broadcast embed URL:
 * `https://vdo.ninja/?view=<id>[&room=<room>]&cleanoutput&autostart&muted&noaudio&transparent&bitrate=800&fps=30`
 */
export function normalizeVdoNinjaEmbedUrl(
  raw: string | undefined | null,
  defaultRoom?: string,
): string {
  const parsed = parseVdoNinjaInput(raw);
  if (!parsed) return '';

  const parts: string[] = [`view=${encodeURIComponent(parsed.streamId)}`];
  const resolvedRoom = parsed.room || (defaultRoom ? sanitizeVdoNinjaRoomName(defaultRoom) : '');
  if (resolvedRoom) {
    parts.push(`room=${encodeURIComponent(resolvedRoom)}`);
  }

  for (const [k, v] of parsed.extraParams) {
    parts.push(v === null ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }

  for (const flag of VDO_NINJA_BROADCAST_FLAGS) {
    parts.push(flag);
  }
  for (const [k, v] of VDO_NINJA_BROADCAST_KV) {
    parts.push(`${k}=${v}`);
  }

  const base = parsed.origin.endsWith('/') ? parsed.origin : `${parsed.origin}/`;
  return `${base}?${parts.join('&')}`;
}

/**
 * Derives the player's camera push link (`?push=<streamId>&room=<room>...`)
 * so producers can copy & send it directly to the player.
 */
export function buildVdoNinjaPushUrl(
  raw: string | undefined | null,
  options?: { defaultRoom?: string; label?: string },
): string {
  const parsed = parseVdoNinjaInput(raw);
  if (!parsed) return '';

  const parts: string[] = [`push=${encodeURIComponent(parsed.streamId)}`];
  const resolvedRoom =
    parsed.room || (options?.defaultRoom ? sanitizeVdoNinjaRoomName(options.defaultRoom) : '');
  if (resolvedRoom) {
    parts.push(`room=${encodeURIComponent(resolvedRoom)}`);
  }
  if (options?.label && options.label.trim()) {
    parts.push(`label=${encodeURIComponent(options.label.trim())}`);
  }
  parts.push('webcam', 'noaudio', 'autostart');

  const base = parsed.origin.endsWith('/') ? parsed.origin : `${parsed.origin}/`;
  return `${base}?${parts.join('&')}`;
}

export interface VdoNinjaCasterEmbedOptions {
  defaultRoom?: string;
  /** Default true — casters broadcast with VDO.Ninja audio ON */
  audioEnabled?: boolean;
  /** Output volume 0-100 (default 100) */
  volume?: number;
  /** Forces muted preview inside Admin control panels to prevent operator feedback loops */
  mutedPreview?: boolean;
  /** Receive audio only (used to keep caster commentary alive off-scene in OBS) */
  audioOnly?: boolean;
}

/**
 * Normalizes a Caster VDO.Ninja Stream ID or URL into a clean broadcast embed URL
 * with AUDIO ON by default (`stereo`, `audiobitrate=128`, `bitrate=2500`, `fps=30`).
 * Strictly validates HTTPS origin and stream IDs via `parseVdoNinjaInput`.
 */
export function normalizeVdoNinjaCasterEmbedUrl(
  raw: string | undefined | null,
  options?: VdoNinjaCasterEmbedOptions,
): string {
  const parsed = parseVdoNinjaInput(raw);
  if (!parsed) return '';

  const parts: string[] = [`view=${encodeURIComponent(parsed.streamId)}`];
  const resolvedRoom =
    parsed.room || (options?.defaultRoom ? sanitizeVdoNinjaRoomName(options.defaultRoom) : '');
  if (resolvedRoom) {
    parts.push(`room=${encodeURIComponent(resolvedRoom)}`);
  }

  for (const [k, v] of parsed.extraParams) {
    parts.push(v === null ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }

  const audioEnabled = options?.audioEnabled !== false;
  const mutedPreview = Boolean(options?.mutedPreview);
  const audioOnly = Boolean(options?.audioOnly);
  const clampedVol =
    typeof options?.volume === 'number' && Number.isFinite(options.volume)
      ? Math.max(0, Math.min(100, Math.round(options.volume)))
      : 100;

  if (audioOnly) {
    parts.push('cleanoutput', 'autostart', 'novideo');
    if (!audioEnabled || mutedPreview || clampedVol === 0) {
      parts.push('muted', 'noaudio');
    } else {
      parts.push('stereo', 'audiobitrate=128');
      if (clampedVol < 100) {
        parts.push(`volume=${clampedVol}`);
      }
    }
  } else {
    for (const flag of VDO_NINJA_CASTER_VIEW_FLAGS) {
      if (flag === 'stereo' && (!audioEnabled || mutedPreview)) continue;
      parts.push(flag);
    }
    if (!audioEnabled || mutedPreview || clampedVol === 0) {
      parts.push('muted', 'noaudio');
    } else if (clampedVol < 100) {
      parts.push(`volume=${clampedVol}`);
    }
    for (const [k, v] of VDO_NINJA_CASTER_VIEW_KV) {
      if (k === 'audiobitrate' && (!audioEnabled || mutedPreview || clampedVol === 0)) continue;
      parts.push(`${k}=${v}`);
    }
  }

  const base = parsed.origin.endsWith('/') ? parsed.origin : `${parsed.origin}/`;
  return `${base}?${parts.join('&')}`;
}

/**
 * Derives a caster's browser push link (`?push=<streamId>&room=<room>...&webcam&autostart&stereo&audiobitrate=128`)
 * with microphone + camera BOTH enabled so casters can join directly with voice audio on.
 */
export function buildVdoNinjaCasterPushUrl(
  raw: string | undefined | null,
  options?: { defaultRoom?: string; label?: string },
): string {
  const parsed = parseVdoNinjaInput(raw);
  if (!parsed) return '';

  const parts: string[] = [`push=${encodeURIComponent(parsed.streamId)}`];
  const resolvedRoom =
    parsed.room || (options?.defaultRoom ? sanitizeVdoNinjaRoomName(options.defaultRoom) : '');
  if (resolvedRoom) {
    parts.push(`room=${encodeURIComponent(resolvedRoom)}`);
  }
  if (options?.label && options.label.trim()) {
    parts.push(`label=${encodeURIComponent(options.label.trim())}`);
  }
  parts.push('webcam', 'autostart', 'stereo', 'audiobitrate=128');

  const base = parsed.origin.endsWith('/') ? parsed.origin : `${parsed.origin}/`;
  return `${base}?${parts.join('&')}`;
}

export interface VdoNinjaCasterRoomAssignment {
  casterId: string;
  name: string;
  streamId: string;
  room: string;
  viewUrl: string;
  pushUrl: string;
}

/**
 * Generates unique audio-enabled VDO.Ninja view & push links for all configured casters.
 */
export function generateVdoNinjaCasterRoomAssignments(
  casters: ReadonlyArray<{ id: string; name: string; audioEnabled?: boolean; volume?: number }>,
  options?: { roomName?: string },
): VdoNinjaCasterRoomAssignment[] {
  const room = sanitizeVdoNinjaRoomName(options?.roomName || DEFAULT_VDO_NINJA_CASTER_ROOM);
  const usedStreamIds = new Set<string>();

  return casters.map((caster, idx) => {
    const baseSlug = sanitizeVdoNinjaToken(caster.name || `caster_${idx + 1}`, `caster_${idx + 1}`)
      .toLowerCase()
      .slice(0, 26);
    let streamId = `${baseSlug}_caster`;
    let suffix = 2;
    while (usedStreamIds.has(streamId.toLowerCase())) {
      streamId = `${baseSlug}_${suffix}_caster`;
      suffix += 1;
    }
    usedStreamIds.add(streamId.toLowerCase());

    const viewUrl = normalizeVdoNinjaCasterEmbedUrl(streamId, {
      defaultRoom: room,
      audioEnabled: caster.audioEnabled !== false,
      volume: caster.volume ?? 100,
    });
    const pushUrl = buildVdoNinjaCasterPushUrl(viewUrl, {
      defaultRoom: room,
      label: caster.name || `Caster ${idx + 1}`,
    });

    return {
      casterId: caster.id,
      name: caster.name,
      streamId,
      room,
      viewUrl,
      pushUrl,
    };
  });
}

/**
 * Generates unique normalized VDO.Ninja view & push links for up to 10 match players
 * (prioritizing players on active Team A & Team B, then filling from remaining roster).
 * Never leaks SteamID64 into stream IDs or visible room URLs.
 */
export function generateVdoNinjaRoomAssignments(
  players: PlayerMetadata[],
  options?: {
    roomName?: string;
    teamAId?: string;
    teamBId?: string;
    maxPlayers?: number;
  },
): VdoNinjaRoomAssignment[] {
  const room = sanitizeVdoNinjaRoomName(options?.roomName);
  const maxPlayers = Math.max(1, Math.min(20, options?.maxPlayers ?? 10));
  const teamAId = (options?.teamAId ?? '').trim();
  const teamBId = (options?.teamBId ?? '').trim();

  const prioritized: PlayerMetadata[] = [];
  const seen = new Set<string>();

  const pushUnique = (list: PlayerMetadata[], limit?: number) => {
    let added = 0;
    for (const p of list) {
      if (prioritized.length >= maxPlayers) break;
      if (limit !== undefined && added >= limit) break;
      if (!p.steamId64 || seen.has(p.steamId64)) continue;
      seen.add(p.steamId64);
      prioritized.push(p);
      added += 1;
    }
  };

  if (teamAId) {
    pushUnique(
      players.filter((p) => p.teamId === teamAId),
      5,
    );
  }
  if (teamBId && teamBId !== teamAId) {
    pushUnique(
      players.filter((p) => p.teamId === teamBId),
      5,
    );
  }
  // Fill remaining slots up to maxPlayers from the rest of the roster
  pushUnique(players);

  const usedStreamIds = new Set<string>();
  return prioritized.map((player, idx) => {
    const baseSlug = sanitizeVdoNinjaToken(player.alias || `player_${idx + 1}`, `player_${idx + 1}`)
      .toLowerCase()
      .slice(0, 28);
    let streamId = `${baseSlug}_cam`;
    let suffix = 2;
    while (usedStreamIds.has(streamId.toLowerCase())) {
      streamId = `${baseSlug}_${suffix}_cam`;
      suffix += 1;
    }
    usedStreamIds.add(streamId.toLowerCase());

    const viewUrl = normalizeVdoNinjaEmbedUrl(streamId, room);
    const pushUrl = buildVdoNinjaPushUrl(viewUrl, { defaultRoom: room, label: player.alias });

    return {
      steamId64: player.steamId64,
      alias: player.alias,
      streamId,
      room,
      viewUrl,
      pushUrl,
    };
  });
}

export interface PlayerVdoNinjaLinks {
  streamId: string;
  room: string;
  viewUrl: string;
  pushUrl: string;
}

function collectUsedPlayerStreamIds(
  existingPlayers: ReadonlyArray<Pick<PlayerMetadata, 'steamId64' | 'vdoNinjaUrl'>>,
  excludeSteamId64?: string,
  extraUsed?: ReadonlySet<string>,
): Set<string> {
  const used = new Set<string>();
  const excluded = (excludeSteamId64 ?? '').trim();
  for (const existing of existingPlayers) {
    if (excluded && existing.steamId64.trim() === excluded) continue;
    const parsed = parseVdoNinjaInput(existing.vdoNinjaUrl);
    if (parsed?.streamId) {
      used.add(parsed.streamId.toLowerCase());
    }
  }
  if (extraUsed) {
    for (const id of extraUsed) {
      used.add(id.toLowerCase());
    }
  }
  return used;
}

/**
 * Generates a unique, clean VDO.Ninja view URL and corresponding player push URL
 * for a single player profile, avoiding stream ID collisions across existing players
 * and never exposing SteamID64 in the generated URLs.
 */
export function generatePlayerVdoNinjaLinks(
  player: Pick<PlayerMetadata, 'alias' | 'steamId64'>,
  existingPlayers: ReadonlyArray<Pick<PlayerMetadata, 'steamId64' | 'vdoNinjaUrl'>> = [],
  options?: { roomName?: string; usedStreamIds?: ReadonlySet<string> },
): PlayerVdoNinjaLinks {
  const room = sanitizeVdoNinjaRoomName(options?.roomName);
  const usedStreamIds = collectUsedPlayerStreamIds(
    existingPlayers,
    player.steamId64,
    options?.usedStreamIds,
  );

  const baseSlug = sanitizeVdoNinjaToken(player.alias || 'player', 'player')
    .toLowerCase()
    .slice(0, 28);
  let streamId = `${baseSlug}_cam`;
  let suffix = 2;
  while (usedStreamIds.has(streamId.toLowerCase())) {
    streamId = `${baseSlug}_${suffix}_cam`;
    suffix += 1;
  }

  const viewUrl = normalizeVdoNinjaEmbedUrl(streamId, room);
  const pushUrl = buildVdoNinjaPushUrl(viewUrl, {
    defaultRoom: room,
    label: player.alias?.trim() || undefined,
  });

  return {
    streamId,
    room,
    viewUrl,
    pushUrl,
  };
}

/**
 * Automatically populates a unique VDO.Ninja view URL (and derivable push URL)
 * when adding a brand-new player profile that does not already specify a cam URL.
 * Preserves intentional edits/clearing on existing player profiles.
 */
export function ensureNewPlayerVdoNinjaUrl(
  incoming: PlayerMetadata,
  existingPlayers: ReadonlyArray<PlayerMetadata>,
  options?: { previousSteamId64?: string; roomName?: string },
): { player: PlayerMetadata; generatedLinks: PlayerVdoNinjaLinks | null } {
  const isEditingExisting = Boolean(options?.previousSteamId64?.trim());
  const matchesExisting =
    isEditingExisting ||
    existingPlayers.some(
      (existing) =>
        existing.steamId64.trim() === incoming.steamId64.trim() ||
        playersShareSteamIdOrAlias(existing, incoming),
    );

  if (matchesExisting || incoming.vdoNinjaUrl?.trim()) {
    return { player: incoming, generatedLinks: null };
  }

  const generatedLinks = generatePlayerVdoNinjaLinks(incoming, existingPlayers, {
    roomName: options?.roomName,
  });
  return {
    player: {
      ...incoming,
      vdoNinjaUrl: generatedLinks.viewUrl,
    },
    generatedLinks,
  };
}

/**
 * Automatically populates unique VDO.Ninja view URLs (and derivable push URLs)
 * for all brand-new players in a batch addition (e.g. Live GSI Scanner, Demo Importer, CSV import),
 * deduplicating stream IDs both against existing roster entries and within the batch itself.
 */
export function ensureNewPlayersBatchVdoNinjaUrls(
  incomingPlayers: ReadonlyArray<PlayerMetadata>,
  existingPlayers: ReadonlyArray<PlayerMetadata>,
  options?: { roomName?: string },
): PlayerMetadata[] {
  const usedStreamIds = collectUsedPlayerStreamIds(existingPlayers);

  return incomingPlayers.map((incoming) => {
    const matchesExisting = existingPlayers.some(
      (existing) =>
        existing.steamId64.trim() === incoming.steamId64.trim() ||
        playersShareSteamIdOrAlias(existing, incoming),
    );

    if (incoming.vdoNinjaUrl?.trim()) {
      const parsed = parseVdoNinjaInput(incoming.vdoNinjaUrl);
      if (parsed?.streamId) {
        usedStreamIds.add(parsed.streamId.toLowerCase());
      }
      return incoming;
    }

    if (matchesExisting) {
      return incoming;
    }

    const generated = generatePlayerVdoNinjaLinks(incoming, existingPlayers, {
      roomName: options?.roomName,
      usedStreamIds,
    });
    usedStreamIds.add(generated.streamId.toLowerCase());
    return {
      ...incoming,
      vdoNinjaUrl: generated.viewUrl,
    };
  });
}

/**
 * Parses VDO.Ninja iframe postMessage telemetry so the HUD can cleanly collapse the
 * 180x135 cam frame when a configured player's webcam is disconnected or not yet streaming.
 */
export function parseVdoNinjaMessageEvent(data: unknown): VdoNinjaStreamSignal | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  const action = typeof payload.action === 'string' ? payload.action.toLowerCase().trim() : '';
  if (!action) return null;

  const rawStreamId =
    (typeof payload.streamID === 'string' && payload.streamID.trim()) ||
    (typeof payload.streamId === 'string' && payload.streamId.trim()) ||
    (typeof payload.stream === 'string' && payload.stream.trim()) ||
    (typeof payload.UUID === 'string' && payload.UUID.trim()) ||
    null;

  if (action === 'view-connection' || action === 'push-connection') {
    if (payload.value === true || payload.value === 'connected') {
      return { streamId: rawStreamId, status: 'live' };
    }
    if (payload.value === false || payload.value === 'disconnected') {
      return { streamId: rawStreamId, status: 'offline' };
    }
    return null;
  }

  if (
    action === 'new-view-connection' ||
    action === 'remote-track-added' ||
    action === 'track-added' ||
    action === 'stream-added' ||
    action === 'video-started' ||
    action === 'video-unmuted'
  ) {
    return { streamId: rawStreamId, status: 'live' };
  }

  if (
    action === 'end-view-connection' ||
    action === 'remote-track-removed' ||
    action === 'track-removed' ||
    action === 'stream-removed' ||
    action === 'no-video' ||
    action === 'video-muted' ||
    action === 'mute-video'
  ) {
    if (action === 'mute-video' && payload.value === false) {
      return { streamId: rawStreamId, status: 'live' };
    }
    return { streamId: rawStreamId, status: 'offline' };
  }

  if (action === 'connection-state' && typeof payload.value === 'string') {
    const state = payload.value.toLowerCase();
    if (state === 'connected') {
      return { streamId: rawStreamId, status: 'live' };
    }
    if (state === 'disconnected' || state === 'failed' || state === 'closed') {
      return { streamId: rawStreamId, status: 'offline' };
    }
  }

  return null;
}
