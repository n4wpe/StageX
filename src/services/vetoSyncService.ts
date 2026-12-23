import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { io, type Socket } from 'socket.io-client';
import type {
  WebVetoActionPayload,
  WebVetoPresenceState,
  WebVetoRole,
  WebVetoRoomState,
} from '../types/stagex';
import {
  applyWebVetoAction,
  createEmptyPresenceState,
  isValidWebVetoRoomId,
  resolveWebVetoRole,
  sanitizeIncomingWebVetoRoom,
} from '../utils/webVetoEngine';

export type VetoSyncTransportMode = 'SUPABASE' | 'LOCAL_FALLBACK';

export const SUPABASE_VETO_ROOMS_TABLE = 'veto_rooms';

export const SUPABASE_VETO_SCHEMA_SQL = `create table if not exists public.veto_rooms (
  room_id text primary key,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.veto_rooms enable row level security;
create policy "Allow public read/write veto rooms" on public.veto_rooms
  for all using (true) with check (true);`;

let supabaseSingleton: SupabaseClient | null = null;
let supabaseInitKey = '';

function readEnvString(key: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_ANON_KEY' | 'VITE_PUBLIC_VETO_BASE_URL'): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const val = env[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function isSupabaseVetoConfigured(): boolean {
  const url = readEnvString('VITE_SUPABASE_URL');
  const anonKey = readEnvString('VITE_SUPABASE_ANON_KEY');
  return Boolean(url && anonKey && /^https?:\/\//i.test(url));
}

export function getVetoSyncTransportMode(): VetoSyncTransportMode {
  return isSupabaseVetoConfigured() ? 'SUPABASE' : 'LOCAL_FALLBACK';
}

export function resolvePublicVetoBaseUrl(): string {
  const configured = readEnvString('VITE_PUBLIC_VETO_BASE_URL');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseVetoConfigured()) return null;
  const url = readEnvString('VITE_SUPABASE_URL');
  const anonKey = readEnvString('VITE_SUPABASE_ANON_KEY');
  const cacheKey = `${url}::${anonKey}`;
  if (supabaseSingleton && supabaseInitKey === cacheKey) {
    return supabaseSingleton;
  }
  supabaseSingleton = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
  supabaseInitKey = cacheKey;
  return supabaseSingleton;
}

const LOCAL_ROOM_STORAGE_PREFIX = 'stagex_web_veto_room_v1:';

function saveRoomLocalCache(room: WebVetoRoomState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${LOCAL_ROOM_STORAGE_PREFIX}${room.roomId}`, JSON.stringify(room));
  } catch {
    // Ignore storage quota errors
  }
}

function loadRoomLocalCache(roomId: string): WebVetoRoomState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_ROOM_STORAGE_PREFIX}${roomId}`);
    if (!raw) return null;
    return sanitizeIncomingWebVetoRoom(JSON.parse(raw));
  } catch {
    return null;
  }
}

function resolveLocalApiOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return 'http://127.0.0.1:3000';
}

export interface VetoRoomSubscriptionCallbacks {
  onState: (room: WebVetoRoomState) => void;
  onPresence: (presence: WebVetoPresenceState) => void;
  onStatus?: (status: 'CONNECTING' | 'CONNECTED' | 'ERROR') => void;
}

export interface VetoRoomSubscriptionHandle {
  mode: VetoSyncTransportMode;
  disconnect: () => void;
  broadcastState: (room: WebVetoRoomState) => Promise<void>;
}

function computePresenceFromSupabaseState(
  rawState: Record<string, Array<{ role?: string; clientId?: string }>>,
): WebVetoPresenceState {
  let teamAOnline = false;
  let teamBOnline = false;
  let operatorOnline = false;
  let spectatorCount = 0;

  for (const entries of Object.values(rawState)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (entry?.role === 'TEAM_A') teamAOnline = true;
      else if (entry?.role === 'TEAM_B') teamBOnline = true;
      else if (entry?.role === 'OPERATOR') operatorOnline = true;
      else if (entry?.role === 'SPECTATOR') spectatorCount += 1;
    }
  }

  return {
    teamAOnline,
    teamBOnline,
    operatorOnline,
    spectatorCount,
    updatedAtMs: Date.now(),
  };
}

class VetoSyncService {
  getMode(): VetoSyncTransportMode {
    return getVetoSyncTransportMode();
  }

  /**
   * Publishes or updates a veto room in Supabase `veto_rooms` (when configured)
   * AND mirrors it to the local StageX backend API + BroadcastChannel so OBS HUD stays synced.
   */
  async publishRoom(room: WebVetoRoomState): Promise<{ ok: boolean; mode: VetoSyncTransportMode; error?: string }> {
    if (!isValidWebVetoRoomId(room.roomId)) {
      return { ok: false, mode: this.getMode(), error: 'Invalid room ID.' };
    }

    saveRoomLocalCache(room);

    // Always mirror to local backend when reachable (for instant OBS / match_history.json sync)
    try {
      await fetch(`${resolveLocalApiOrigin()}/api/veto-rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room }),
      });
    } catch {
      // Local backend unreachable (e.g., static Cloudflare Pages hosting)
    }

    // Broadcast across local browser tabs immediately
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(`tacam-veto-${room.roomId}`);
        ch.postMessage({ type: 'VETO_STATE', room });
        ch.close();
      } catch {
        // Ignore BroadcastChannel error
      }
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const { error } = await supabase
        .from(SUPABASE_VETO_ROOMS_TABLE)
        .upsert(
          {
            room_id: room.roomId,
            state: room,
            updated_at: new Date(room.updatedAtMs).toISOString(),
          },
          { onConflict: 'room_id' },
        );
      if (error) {
        console.warn('[VetoSyncService] Supabase veto_rooms upsert failed:', error.message);
        return { ok: false, mode: 'SUPABASE', error: error.message };
      }
      return { ok: true, mode: 'SUPABASE' };
    }

    return { ok: true, mode: 'LOCAL_FALLBACK' };
  }

  /**
   * Fetches the latest room JSON state for late-joining captains/spectators.
   */
  async fetchRoom(roomId: string): Promise<{
    room: WebVetoRoomState | null;
    presence?: WebVetoPresenceState;
    mode: VetoSyncTransportMode;
    error?: string;
  }> {
    if (!isValidWebVetoRoomId(roomId)) {
      return { room: null, mode: this.getMode(), error: 'Invalid room ID.' };
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data, error } = await supabase
        .from(SUPABASE_VETO_ROOMS_TABLE)
        .select('state')
        .eq('room_id', roomId)
        .maybeSingle();

      if (error) {
        console.warn('[VetoSyncService] Supabase fetchRoom error:', error.message);
      } else if (data?.state) {
        const sanitized = sanitizeIncomingWebVetoRoom(data.state);
        if (sanitized) {
          saveRoomLocalCache(sanitized);
          return { room: sanitized, mode: 'SUPABASE' };
        }
      }
    }

    // Local StageX backend fallback
    try {
      const res = await fetch(`${resolveLocalApiOrigin()}/api/veto-rooms/${encodeURIComponent(roomId)}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          room?: unknown;
          presence?: WebVetoPresenceState;
        };
        const sanitized = sanitizeIncomingWebVetoRoom(json.room);
        if (sanitized) {
          saveRoomLocalCache(sanitized);
          return {
            room: sanitized,
            presence: json.presence,
            mode: supabase ? 'SUPABASE' : 'LOCAL_FALLBACK',
          };
        }
      }
    } catch {
      // Backend unreachable; fall back to localStorage cache
    }

    const cached = loadRoomLocalCache(roomId);
    return {
      room: cached,
      mode: supabase ? 'SUPABASE' : 'LOCAL_FALLBACK',
      ...(cached ? {} : { error: 'Veto room not found. Ask the tournament admin to publish the match first.' }),
    };
  }

  /**
   * Submits a turn-validated veto action (`START_COIN_TOSS`, `DECIDE_VETO_ORDER`, `SELECT_MAP`, `SELECT_SIDE`, `RESET_VETO`)
   * and broadcasts the resulting room state across Supabase Realtime or Local Fallback.
   */
  async dispatchAction(params: {
    room: WebVetoRoomState;
    action: WebVetoActionPayload;
    token?: string | null;
    overrideRole?: WebVetoRole;
    subscription?: VetoRoomSubscriptionHandle | null;
  }): Promise<{ ok: boolean; room: WebVetoRoomState; error?: string }> {
    const { room, action, token, overrideRole, subscription } = params;
    const supabase = getSupabaseClient();

    // In Local Fallback mode, prefer the authoritative StageX server action endpoint first
    if (!supabase) {
      try {
        const res = await fetch(
          `${resolveLocalApiOrigin()}/api/veto-rooms/${encodeURIComponent(room.roomId)}/action`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action,
              token: token ?? '',
            }),
          },
        );
        const json = (await res.json()) as { ok?: boolean; room?: unknown; error?: string };
        if (res.ok && json.ok && json.room) {
          const updated = sanitizeIncomingWebVetoRoom(json.room);
          if (updated) {
            saveRoomLocalCache(updated);
            if (subscription) {
              await subscription.broadcastState(updated);
            }
            return { ok: true, room: updated };
          }
        } else if (!res.ok && json.error) {
          return { ok: false, room, error: json.error };
        }
      } catch {
        // Fall through to local deterministic state transition + BroadcastChannel
      }
    }

    const callerRole = overrideRole ?? resolveWebVetoRole(room, token);
    const result = applyWebVetoAction(room, action, callerRole, Date.now());
    if (!result.ok) {
      return result;
    }

    saveRoomLocalCache(result.room);

    // Persist to Supabase `veto_rooms` table + broadcast live over Realtime channel
    if (supabase) {
      const { error } = await supabase
        .from(SUPABASE_VETO_ROOMS_TABLE)
        .upsert(
          {
            room_id: result.room.roomId,
            state: result.room,
            updated_at: new Date(result.room.updatedAtMs).toISOString(),
          },
          { onConflict: 'room_id' },
        );
      if (error) {
        console.warn('[VetoSyncService] Supabase action upsert warning:', error.message);
      }
    }

    if (subscription) {
      await subscription.broadcastState(result.room);
    }

    return { ok: true, room: result.room };
  }

  /**
   * Joins `channel('tacam-veto-' + roomId)` (Supabase Realtime Broadcast + Presence)
   * OR local Socket.io + BroadcastChannel fallback with live captain presence tracking.
   */
  subscribeToRoom(
    roomId: string,
    role: WebVetoRole,
    callbacks: VetoRoomSubscriptionCallbacks,
  ): VetoRoomSubscriptionHandle {
    const channelName = `tacam-veto-${roomId}`;
    const clientId = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const supabase = getSupabaseClient();

    callbacks.onStatus?.('CONNECTING');

    if (supabase) {
      const channel: RealtimeChannel = supabase.channel(channelName, {
        config: {
          broadcast: { self: true },
          presence: { key: clientId },
        },
      });

      channel
        .on('broadcast', { event: 'veto_state' }, (msg: { payload?: { room?: unknown } }) => {
          const incoming = sanitizeIncomingWebVetoRoom(msg?.payload?.room);
          if (incoming) {
            saveRoomLocalCache(incoming);
            callbacks.onState(incoming);
          }
        })
        .on('presence', { event: 'sync' }, () => {
          const presenceState = channel.presenceState<{ role?: string; clientId?: string }>();
          callbacks.onPresence(computePresenceFromSupabaseState(presenceState));
        })
        .on('presence', { event: 'join' }, () => {
          const presenceState = channel.presenceState<{ role?: string; clientId?: string }>();
          callbacks.onPresence(computePresenceFromSupabaseState(presenceState));
        })
        .on('presence', { event: 'leave' }, () => {
          const presenceState = channel.presenceState<{ role?: string; clientId?: string }>();
          callbacks.onPresence(computePresenceFromSupabaseState(presenceState));
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            callbacks.onStatus?.('CONNECTED');
            await channel.track({
              role,
              clientId,
              joinedAtMs: Date.now(),
            });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            callbacks.onStatus?.('ERROR');
          }
        });

      return {
        mode: 'SUPABASE',
        broadcastState: async (room: WebVetoRoomState) => {
          await channel.send({
            type: 'broadcast',
            event: 'veto_state',
            payload: { room },
          });
        },
        disconnect: () => {
          void channel.untrack();
          void supabase.removeChannel(channel);
        },
      };
    }

    // Graceful Local Fallback: BroadcastChannel + Socket.io room presence & sync
    let bc: BroadcastChannel | null = null;
    let socket: Socket | null = null;
    const localPeers = new Map<string, { role: WebVetoRole; seenAtMs: number }>();
    localPeers.set(clientId, { role, seenAtMs: Date.now() });

    const emitLocalPresenceFallback = () => {
      const now = Date.now();
      for (const [peerId, info] of localPeers.entries()) {
        if (peerId !== clientId && now - info.seenAtMs > 8000) {
          localPeers.delete(peerId);
        }
      }
      const next = createEmptyPresenceState(now);
      for (const info of localPeers.values()) {
        if (info.role === 'TEAM_A') next.teamAOnline = true;
        else if (info.role === 'TEAM_B') next.teamBOnline = true;
        else if (info.role === 'OPERATOR') next.operatorOnline = true;
        else next.spectatorCount += 1;
      }
      callbacks.onPresence(next);
    };

    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(channelName);
      bc.onmessage = (ev: MessageEvent<{ type?: string; room?: unknown; clientId?: string; role?: WebVetoRole }>) => {
        const data = ev.data;
        if (!data) return;
        if (data.type === 'VETO_STATE') {
          const incoming = sanitizeIncomingWebVetoRoom(data.room);
          if (incoming) {
            saveRoomLocalCache(incoming);
            callbacks.onState(incoming);
          }
        } else if (data.type === 'PRESENCE_PING' && data.clientId && data.role) {
          localPeers.set(data.clientId, { role: data.role, seenAtMs: Date.now() });
          bc?.postMessage({ type: 'PRESENCE_PONG', clientId, role });
          emitLocalPresenceFallback();
        } else if (data.type === 'PRESENCE_PONG' && data.clientId && data.role) {
          localPeers.set(data.clientId, { role: data.role, seenAtMs: Date.now() });
          emitLocalPresenceFallback();
        } else if (data.type === 'PRESENCE_LEAVE' && data.clientId) {
          localPeers.delete(data.clientId);
          emitLocalPresenceFallback();
        }
      };
      bc.postMessage({ type: 'PRESENCE_PING', clientId, role });
    }

    const heartbeatId =
      typeof window !== 'undefined'
        ? window.setInterval(() => {
            localPeers.set(clientId, { role, seenAtMs: Date.now() });
            bc?.postMessage({ type: 'PRESENCE_PING', clientId, role });
            if (!socket?.connected) {
              emitLocalPresenceFallback();
            }
          }, 2500)
        : null;

    if (typeof window !== 'undefined') {
      try {
        socket = io(resolveLocalApiOrigin(), {
          transports: ['websocket', 'polling'],
          auth: { role: 'veto', vetoRole: role, vetoRoomId: roomId },
        });
        socket.on('connect', () => {
          callbacks.onStatus?.('CONNECTED');
          socket?.emit('stagex:veto_join', { roomId, role, clientId });
        });
        socket.on('connect_error', () => {
          callbacks.onStatus?.('CONNECTED'); // BroadcastChannel still works offline
        });
        socket.on('stagex:veto_room_sync', (payload: { roomId?: string; room?: unknown }) => {
          if (payload?.roomId && payload.roomId !== roomId) return;
          const incoming = sanitizeIncomingWebVetoRoom(payload?.room);
          if (incoming) {
            saveRoomLocalCache(incoming);
            callbacks.onState(incoming);
          }
        });
        socket.on('stagex:veto_presence', (payload: { roomId?: string; presence?: WebVetoPresenceState }) => {
          if (payload?.roomId && payload.roomId !== roomId) return;
          if (payload?.presence) {
            callbacks.onPresence(payload.presence);
          }
        });
      } catch {
        callbacks.onStatus?.('CONNECTED');
      }
    }

    emitLocalPresenceFallback();
    callbacks.onStatus?.('CONNECTED');

    return {
      mode: 'LOCAL_FALLBACK',
      broadcastState: async (room: WebVetoRoomState) => {
        bc?.postMessage({ type: 'VETO_STATE', room });
      },
      disconnect: () => {
        if (heartbeatId !== null && typeof window !== 'undefined') {
          window.clearInterval(heartbeatId);
        }
        if (bc) {
          try {
            bc.postMessage({ type: 'PRESENCE_LEAVE', clientId });
          } catch {
            // ignore
          }
          bc.close();
          bc = null;
        }
        if (socket) {
          socket.emit('stagex:veto_leave', { roomId, clientId });
          socket.disconnect();
          socket = null;
        }
      },
    };
  }
}

export const vetoSyncService = new VetoSyncService();
