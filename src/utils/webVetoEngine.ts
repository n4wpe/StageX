import type {
  ForfeitWinnerSlot,
  SeriesFormat,
  TeamMetadata,
  TeamSide,
  VetoStep,
  WebVetoActionPayload,
  WebVetoCoinTossState,
  WebVetoCoinTossStatus,
  WebVetoOrderChoice,
  WebVetoPendingSidePick,
  WebVetoPresenceState,
  WebVetoRole,
  WebVetoRoomState,
  WebVetoRoomTokens,
  WebVetoTeamSlot,
  WebVetoTeamSnapshot,
} from '../types/stagex';
import {
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
  normalizeVetoSidePick,
} from './defaultData';
import {
  resolveVetoStepPickerSlot,
  resolveVetoStepSidePickerSlot,
} from './mapVetoLogic';

export const WEB_VETO_MAP_POOL_SIZE = 7;
export const WEB_VETO_COIN_TOSS_DURATION_MS = 2200;

const FALLBACK_ACTIVE_7_MAPS: readonly string[] = [
  'de_ancient',
  'de_anubis',
  'de_dust2',
  'de_inferno',
  'de_mirage',
  'de_nuke',
  'de_train',
];

const ROOM_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

export function isValidWebVetoRoomId(roomId: unknown): roomId is string {
  return typeof roomId === 'string' && ROOM_ID_RE.test(roomId.trim());
}

export function sanitizeWebVetoLogoUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) return trimmed;
  return '';
}

/**
 * Pure synchronous SHA-256 hex digest (works identically in Node, HTTPS, and plain HTTP localhost).
 */
export function sha256HexSync(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = bytes.length * 8;
  const totalLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateSecureHexToken(byteCount = 12): string {
  const bytes = new Uint8Array(byteCount);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteCount; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateWebVetoRoomId(teamAShort: string, teamBShort: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 6) || 'team';
  const suffix = generateSecureHexToken(4);
  return `${clean(teamAShort)}-${clean(teamBShort)}-${suffix}`;
}

export function normalizeWebVetoMapPool(mapPool?: string[]): string[] {
  const pool: string[] = [];
  if (Array.isArray(mapPool)) {
    for (const raw of mapPool) {
      const m = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
      if (m && !pool.includes(m)) {
        pool.push(m);
      }
    }
  }
  for (const fallback of FALLBACK_ACTIVE_7_MAPS) {
    if (pool.length >= WEB_VETO_MAP_POOL_SIZE) break;
    if (!pool.includes(fallback)) pool.push(fallback);
  }
  return pool.slice(0, WEB_VETO_MAP_POOL_SIZE);
}

export function buildTeamSnapshot(team: TeamMetadata, fallbackSlot: WebVetoTeamSlot): WebVetoTeamSnapshot {
  const defaultColor = fallbackSlot === 'A' ? '#0086F8' : '#BF8008';
  return {
    id: team.id || (fallbackSlot === 'A' ? 'team-a' : 'team-b'),
    name: (team.name || (fallbackSlot === 'A' ? 'TEAM A' : 'TEAM B')).trim(),
    shortName: (team.shortName || (fallbackSlot === 'A' ? 'TMA' : 'TMB')).trim(),
    logoUrl: sanitizeWebVetoLogoUrl(team.logoUrl),
    logoColorMode: team.logoColorMode ?? 'ORIGINAL',
    logoBgColor: team.logoBgColor || team.primaryColor || defaultColor,
    primaryColor: team.primaryColor || defaultColor,
    country: team.country || '',
  };
}

export function createInitialCoinTossState(): WebVetoCoinTossState {
  return {
    status: 'IDLE',
    flippingStartedAtMs: null,
    revealAtMs: null,
    winnerSlot: null,
    winnerFace: null,
    orderChoice: null,
    firstBanSlot: null,
    secondBanSlot: null,
    triggeredBy: null,
  };
}

export function createEmptyPresenceState(nowMs = Date.now()): WebVetoPresenceState {
  return {
    teamAOnline: false,
    teamBOnline: false,
    operatorOnline: false,
    spectatorCount: 0,
    updatedAtMs: nowMs,
  };
}

export interface CreateWebVetoRoomParams {
  teamA: TeamMetadata;
  teamB: TeamMetadata;
  seriesFormat: SeriesFormat;
  mapPool?: string[];
  matchTitle?: string;
  tournamentName?: string;
  stageSubtitle?: string;
  publishedFixtureId?: string | null;
  deciderUsesKnife?: boolean;
  forfeitWinner?: ForfeitWinnerSlot;
  forfeitLabel?: string | null;
  gameVersion?: 'CS2' | 'CSGO_LEGACY';
  roomId?: string;
  nowMs?: number;
}

export function createWebVetoRoom(params: CreateWebVetoRoomParams): {
  room: WebVetoRoomState;
  tokens: WebVetoRoomTokens;
} {
  const nowMs = params.nowMs ?? Date.now();
  const teamA = buildTeamSnapshot(params.teamA, 'A');
  const teamB = buildTeamSnapshot(params.teamB, 'B');
  const roomId =
    params.roomId && isValidWebVetoRoomId(params.roomId)
      ? params.roomId.trim()
      : generateWebVetoRoomId(teamA.shortName, teamB.shortName);

  const tokens: WebVetoRoomTokens = {
    teamAToken: `ta_${generateSecureHexToken(12)}`,
    teamBToken: `tb_${generateSecureHexToken(12)}`,
    operatorToken: `op_${generateSecureHexToken(12)}`,
  };

  const cleanForfeitWinner = normalizeForfeitWinner(params.forfeitWinner);
  const cleanForfeitLabel = cleanForfeitWinner
    ? normalizeForfeitLabel(params.forfeitLabel)
    : null;

  const room: WebVetoRoomState = {
    roomId,
    version: 1,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    matchTitle:
      (params.matchTitle ?? '').trim() || `${teamA.name} vs ${teamB.name}`,
    tournamentName: (params.tournamentName ?? '').trim() || 'StageX Championship',
    stageSubtitle: (params.stageSubtitle ?? '').trim() || params.seriesFormat,
    seriesFormat: params.seriesFormat,
    mapPool: normalizeWebVetoMapPool(params.mapPool),
    teamA,
    teamB,
    phase: cleanForfeitWinner ? 'COMPLETED' : 'COIN_TOSS',
    coinToss: createInitialCoinTossState(),
    steps: [],
    pendingSidePick: null,
    teamATokenHash: sha256HexSync(tokens.teamAToken),
    teamBTokenHash: sha256HexSync(tokens.teamBToken),
    operatorTokenHash: sha256HexSync(tokens.operatorToken),
    publishedFixtureId: params.publishedFixtureId ?? null,
    deciderUsesKnife: Boolean(params.deciderUsesKnife),
    forfeitWinner: cleanForfeitWinner,
    forfeitLabel: cleanForfeitLabel,
    gameVersion: params.gameVersion === 'CSGO_LEGACY' ? 'CSGO_LEGACY' : params.gameVersion === 'CS2' ? 'CS2' : undefined,
  };

  return { room, tokens };
}

export function resolveWebVetoRole(room: WebVetoRoomState, rawToken?: string | null): WebVetoRole {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) return 'SPECTATOR';
  const digest = sha256HexSync(token);
  if (timingSafeHexEqual(digest, room.operatorTokenHash)) return 'OPERATOR';
  if (timingSafeHexEqual(digest, room.teamATokenHash)) return 'TEAM_A';
  if (timingSafeHexEqual(digest, room.teamBTokenHash)) return 'TEAM_B';
  return 'SPECTATOR';
}

export function getOppositeSlot(slot: WebVetoTeamSlot): WebVetoTeamSlot {
  return slot === 'A' ? 'B' : 'A';
}

export function getTeamBySlot(room: WebVetoRoomState, slot: WebVetoTeamSlot): WebVetoTeamSnapshot {
  return slot === 'A' ? room.teamA : room.teamB;
}

export interface PlannedMapAction {
  stepIndex: number;
  action: 'BAN' | 'PICK';
  actorSlot: WebVetoTeamSlot;
  sidePickerSlot: WebVetoTeamSlot | null;
}

/**
 * Returns the exact 6 interactive map actions (for a 7-map pool) before the automatic 7th map.
 * Matches strict ESL / Valve Tournament formats:
 * - BO1: 1st Ban -> 2nd Ban -> 1st Ban -> 2nd Ban -> 1st Ban -> 2nd Ban -> Auto DECIDER (2nd picks CT/T)
 * - BO3: 1st Ban -> 2nd Ban -> 1st Pick (2nd Side) -> 2nd Pick (1st Side) -> 1st Ban -> 2nd Ban -> Auto DECIDER (2nd picks CT/T)
 * - BO5: 1st Ban -> 2nd Ban -> 1st Pick (2nd Side) -> 2nd Pick (1st Side) -> 1st Pick (2nd Side) -> 2nd Pick (1st Side) -> Auto DECIDER (2nd picks CT/T)
 * - BO2: 1st Ban -> 2nd Ban -> 1st Pick (2nd Side) -> 2nd Pick (1st Side) -> 1st Ban -> 2nd Ban -> Auto BAN (7th leftover)
 */
export function buildVetoSequencePlan(
  format: SeriesFormat,
  firstBanSlot: WebVetoTeamSlot,
  secondBanSlot: WebVetoTeamSlot,
): PlannedMapAction[] {
  if (format === 'BO1') {
    return [
      { stepIndex: 0, action: 'BAN', actorSlot: firstBanSlot, sidePickerSlot: null },
      { stepIndex: 1, action: 'BAN', actorSlot: secondBanSlot, sidePickerSlot: null },
      { stepIndex: 2, action: 'BAN', actorSlot: firstBanSlot, sidePickerSlot: null },
      { stepIndex: 3, action: 'BAN', actorSlot: secondBanSlot, sidePickerSlot: null },
      { stepIndex: 4, action: 'BAN', actorSlot: firstBanSlot, sidePickerSlot: null },
      { stepIndex: 5, action: 'BAN', actorSlot: secondBanSlot, sidePickerSlot: null },
    ];
  }

  if (format === 'BO5') {
    return [
      { stepIndex: 0, action: 'BAN', actorSlot: firstBanSlot, sidePickerSlot: null },
      { stepIndex: 1, action: 'BAN', actorSlot: secondBanSlot, sidePickerSlot: null },
      { stepIndex: 2, action: 'PICK', actorSlot: firstBanSlot, sidePickerSlot: secondBanSlot },
      { stepIndex: 3, action: 'PICK', actorSlot: secondBanSlot, sidePickerSlot: firstBanSlot },
      { stepIndex: 4, action: 'PICK', actorSlot: firstBanSlot, sidePickerSlot: secondBanSlot },
      { stepIndex: 5, action: 'PICK', actorSlot: secondBanSlot, sidePickerSlot: firstBanSlot },
    ];
  }

  // BO3 and BO2 share the first 6 interactive steps
  return [
    { stepIndex: 0, action: 'BAN', actorSlot: firstBanSlot, sidePickerSlot: null },
    { stepIndex: 1, action: 'BAN', actorSlot: secondBanSlot, sidePickerSlot: null },
    { stepIndex: 2, action: 'PICK', actorSlot: firstBanSlot, sidePickerSlot: secondBanSlot },
    { stepIndex: 3, action: 'PICK', actorSlot: secondBanSlot, sidePickerSlot: firstBanSlot },
    { stepIndex: 4, action: 'BAN', actorSlot: firstBanSlot, sidePickerSlot: null },
    { stepIndex: 5, action: 'BAN', actorSlot: secondBanSlot, sidePickerSlot: null },
  ];
}

export function resolveEffectiveCoinTossStatus(
  coinToss: WebVetoCoinTossState,
  nowMs = Date.now(),
): WebVetoCoinTossStatus {
  if (
    coinToss.status === 'FLIPPING' &&
    coinToss.revealAtMs !== null &&
    nowMs >= coinToss.revealAtMs
  ) {
    return 'DECIDING_ORDER';
  }
  return coinToss.status;
}

export interface CurrentVetoTurnInfo {
  phase: WebVetoRoomState['phase'];
  kind:
    | 'COIN_TOSS_IDLE'
    | 'COIN_TOSS_FLIPPING'
    | 'COIN_TOSS_ORDER'
    | 'MAP_BAN'
    | 'MAP_PICK'
    | 'SIDE_PICK'
    | 'COMPLETED';
  actorSlot: WebVetoTeamSlot | 'EITHER' | null;
  targetMapName: string | null;
  stepNumber: number;
  totalSteps: number;
}

export function getCurrentVetoTurn(
  room: WebVetoRoomState,
  nowMs = Date.now(),
): CurrentVetoTurnInfo {
  if (room.forfeitWinner === 'teamA' || room.forfeitWinner === 'teamB' || room.phase === 'COMPLETED') {
    return {
      phase: 'COMPLETED',
      kind: 'COMPLETED',
      actorSlot: null,
      targetMapName: null,
      stepNumber: room.steps.length,
      totalSteps: room.mapPool.length,
    };
  }

  if (room.phase === 'COIN_TOSS') {
    const effStatus = resolveEffectiveCoinTossStatus(room.coinToss, nowMs);
    if (effStatus === 'IDLE') {
      return {
        phase: 'COIN_TOSS',
        kind: 'COIN_TOSS_IDLE',
        actorSlot: 'EITHER',
        targetMapName: null,
        stepNumber: 0,
        totalSteps: room.mapPool.length,
      };
    }
    if (effStatus === 'FLIPPING') {
      return {
        phase: 'COIN_TOSS',
        kind: 'COIN_TOSS_FLIPPING',
        actorSlot: null,
        targetMapName: null,
        stepNumber: 0,
        totalSteps: room.mapPool.length,
      };
    }
    return {
      phase: 'COIN_TOSS',
      kind: 'COIN_TOSS_ORDER',
      actorSlot: room.coinToss.winnerSlot,
      targetMapName: null,
      stepNumber: 0,
      totalSteps: room.mapPool.length,
    };
  }

  if (room.pendingSidePick) {
    return {
      phase: 'VETO_LIVE',
      kind: 'SIDE_PICK',
      actorSlot: room.pendingSidePick.sidePickerSlot,
      targetMapName: room.pendingSidePick.mapName,
      stepNumber: room.steps.length,
      totalSteps: room.mapPool.length,
    };
  }

  const firstBan = room.coinToss.firstBanSlot ?? 'A';
  const secondBan = room.coinToss.secondBanSlot ?? getOppositeSlot(firstBan);
  const plan = buildVetoSequencePlan(room.seriesFormat, firstBan, secondBan);
  const nextPlanned = plan[room.steps.length];
  if (!nextPlanned) {
    return {
      phase: 'COMPLETED',
      kind: 'COMPLETED',
      actorSlot: null,
      targetMapName: null,
      stepNumber: room.steps.length,
      totalSteps: room.mapPool.length,
    };
  }

  return {
    phase: 'VETO_LIVE',
    kind: nextPlanned.action === 'BAN' ? 'MAP_BAN' : 'MAP_PICK',
    actorSlot: nextPlanned.actorSlot,
    targetMapName: null,
    stepNumber: room.steps.length + 1,
    totalSteps: room.mapPool.length,
  };
}

export function canRoleActOnTurn(role: WebVetoRole, turn: CurrentVetoTurnInfo): boolean {
  if (role === 'SPECTATOR') return false;
  if (turn.kind === 'COMPLETED' || turn.kind === 'COIN_TOSS_FLIPPING') return false;
  if (role === 'OPERATOR') return true;
  if (turn.actorSlot === 'EITHER') return role === 'TEAM_A' || role === 'TEAM_B';
  if (turn.actorSlot === 'A') return role === 'TEAM_A';
  if (turn.actorSlot === 'B') return role === 'TEAM_B';
  return false;
}

export function convertWebVetoRoomToStageXVetoSteps(
  room: WebVetoRoomState,
  targetIds?: { teamAId?: string; teamBId?: string },
): VetoStep[] {
  const effectiveTeamAId = targetIds?.teamAId || room.teamA.id || 'team-a';
  const effectiveTeamBId = targetIds?.teamBId || room.teamB.id || 'team-b';
  let assignedLive = false;

  return room.steps.map((step) => {
    const isPlayable = step.action === 'PICK' || step.action === 'DECIDER';
    const pickerSlot = resolveVetoStepPickerSlot(step, {
      teamAId: effectiveTeamAId,
      teamBId: effectiveTeamBId,
      roomTeamAId: room.teamA.id,
      roomTeamBId: room.teamB.id,
    });
    const mappedTeamSlot: VetoStep['teamSlot'] =
      pickerSlot === 'TEAM_A' ? 'teamA' : pickerSlot === 'TEAM_B' ? 'teamB' : null;
    const mappedTeamId =
      pickerSlot === 'TEAM_A'
        ? effectiveTeamAId
        : pickerSlot === 'TEAM_B'
        ? effectiveTeamBId
        : null;

    const cleanSidePick = normalizeVetoSidePick(step.sidePick, step.action === 'DECIDER');
    const sidePickerSlot =
      cleanSidePick === 'KNIFE'
        ? null
        : resolveVetoStepSidePickerSlot(step, {
            teamAId: effectiveTeamAId,
            teamBId: effectiveTeamBId,
            roomTeamAId: room.teamA.id,
            roomTeamBId: room.teamB.id,
          });
    const mappedSidePickSlot: VetoStep['sidePickSlot'] =
      sidePickerSlot === 'TEAM_A' ? 'teamA' : sidePickerSlot === 'TEAM_B' ? 'teamB' : null;
    const mappedSidePickTeamId =
      cleanSidePick === 'KNIFE'
        ? null
        : sidePickerSlot === 'TEAM_A'
        ? effectiveTeamAId
        : sidePickerSlot === 'TEAM_B'
        ? effectiveTeamBId
        : null;

    const cleanDefaultWinner = isPlayable ? normalizeForfeitWinner(step.defaultWinner) : null;
    const cleanDefaultWinLabel = cleanDefaultWinner
      ? normalizeMapDefaultWinLabel(step.defaultWinLabel)
      : null;

    let status: VetoStep['status'];
    if (isPlayable && cleanDefaultWinner) {
      status = 'COMPLETED';
    } else if (isPlayable && step.status === 'COMPLETED') {
      status = 'COMPLETED';
    } else if (isPlayable && !assignedLive) {
      status = 'LIVE';
      assignedLive = true;
    } else {
      status = 'UPCOMING';
    }

    return {
      ...step,
      teamId: mappedTeamId,
      teamSlot: mappedTeamSlot,
      sidePick: cleanSidePick,
      sidePickTeamId: mappedSidePickTeamId,
      sidePickSlot: mappedSidePickSlot,
      defaultWinner: cleanDefaultWinner,
      defaultWinLabel: cleanDefaultWinLabel,
      status,
    };
  });
}

export function resolveFirstPlayableMapFromRoom(room: WebVetoRoomState): string | null {
  const firstActive = room.steps.find(
    (s) =>
      (s.action === 'PICK' || s.action === 'DECIDER') &&
      !normalizeForfeitWinner(s.defaultWinner) &&
      s.status !== 'COMPLETED',
  );
  if (firstActive) return firstActive.mapName;
  const firstPlayable = room.steps.find((s) => s.action === 'PICK' || s.action === 'DECIDER');
  return firstPlayable?.mapName ?? null;
}

export interface ApplyWebVetoActionResult {
  ok: boolean;
  room: WebVetoRoomState;
  error?: string;
}

function finalizeRemainingMapIfReady(
  room: WebVetoRoomState,
  steps: VetoStep[],
  nowMs: number,
): {
  steps: VetoStep[];
  pendingSidePick: WebVetoPendingSidePick | null;
  phase: WebVetoRoomState['phase'];
} {
  const firstBan = room.coinToss.firstBanSlot ?? 'A';
  const secondBan = room.coinToss.secondBanSlot ?? getOppositeSlot(firstBan);
  const plan = buildVetoSequencePlan(room.seriesFormat, firstBan, secondBan);

  // Only reveal the 7th map once all 6 interactive map actions are completed
  if (steps.length < plan.length) {
    return { steps, pendingSidePick: null, phase: 'VETO_LIVE' };
  }

  const usedMaps = new Set(steps.map((s) => s.mapName));
  const remainingMap = room.mapPool.find((m) => !usedMaps.has(m));
  if (!remainingMap) {
    return { steps, pendingSidePick: null, phase: 'COMPLETED' };
  }

  if (room.seriesFormat === 'BO2') {
    const leftoverBan: VetoStep = {
      id: `wv-${room.roomId}-step-${steps.length + 1}-${nowMs}`,
      mapName: remainingMap,
      action: 'BAN',
      teamId: getTeamBySlot(room, firstBan).id,
      teamSlot: firstBan === 'A' ? 'teamA' : 'teamB',
      status: 'UPCOMING',
      sidePick: null,
      sidePickTeamId: null,
      sidePickSlot: null,
    };
    return {
      steps: [...steps, leftoverBan],
      pendingSidePick: null,
      phase: 'COMPLETED',
    };
  }

  const deciderStepId = `wv-${room.roomId}-decider-${nowMs}`;
  const autoKnife = Boolean(room.deciderUsesKnife);
  const deciderStep: VetoStep = {
    id: deciderStepId,
    mapName: remainingMap,
    action: 'DECIDER',
    teamId: null,
    teamSlot: null,
    status: steps.some((s) => s.action === 'PICK') ? 'UPCOMING' : 'LIVE',
    sidePick: autoKnife ? 'KNIFE' : null,
    sidePickTeamId: autoKnife ? null : getTeamBySlot(room, secondBan).id,
    sidePickSlot: autoKnife ? null : secondBan === 'A' ? 'teamA' : 'teamB',
  };

  if (autoKnife) {
    return {
      steps: [...steps, deciderStep],
      pendingSidePick: null,
      phase: 'COMPLETED',
    };
  }

  return {
    steps: [...steps, deciderStep],
    pendingSidePick: {
      stepId: deciderStepId,
      mapName: remainingMap,
      action: 'DECIDER',
      pickerSlot: null,
      sidePickerSlot: secondBan,
    },
    phase: 'VETO_LIVE',
  };
}

export function applyWebVetoAction(
  room: WebVetoRoomState,
  payload: WebVetoActionPayload,
  callerRole: WebVetoRole,
  nowMs = Date.now(),
  randomFn?: () => number,
): ApplyWebVetoActionResult {
  if (callerRole === 'SPECTATOR') {
    return { ok: false, room, error: 'Spectators cannot perform veto actions.' };
  }

  if (payload.type === 'RESET_VETO') {
    if (callerRole !== 'OPERATOR') {
      return { ok: false, room, error: 'Only the HUD Manager / Operator can reset the veto.' };
    }
    const resetRoom: WebVetoRoomState = {
      ...room,
      version: room.version + 1,
      updatedAtMs: nowMs,
      phase: 'COIN_TOSS',
      coinToss: createInitialCoinTossState(),
      steps: [],
      pendingSidePick: null,
      forfeitWinner: null,
      forfeitLabel: null,
    };
    return { ok: true, room: resetRoom };
  }

  if (payload.type === 'SET_FORFEIT') {
    if (callerRole !== 'OPERATOR') {
      return { ok: false, room, error: 'Only the HUD Manager / Operator can declare or clear a forfeit.' };
    }
    const nextForfeitWinner = normalizeForfeitWinner(payload.forfeitWinner);
    const nextForfeitLabel = nextForfeitWinner
      ? normalizeForfeitLabel(payload.forfeitLabel)
      : null;

    const restoredPhase: WebVetoRoomState['phase'] = nextForfeitWinner
      ? 'COMPLETED'
      : room.steps.length >= room.mapPool.length
      ? 'COMPLETED'
      : room.coinToss.status === 'COMPLETE'
      ? 'VETO_LIVE'
      : 'COIN_TOSS';

    const nextRoom: WebVetoRoomState = {
      ...room,
      version: room.version + 1,
      updatedAtMs: nowMs,
      phase: restoredPhase,
      pendingSidePick: nextForfeitWinner ? null : room.pendingSidePick,
      forfeitWinner: nextForfeitWinner,
      forfeitLabel: nextForfeitLabel,
    };
    return { ok: true, room: nextRoom };
  }

  if (payload.type === 'SET_MAP_DEFAULT_WIN') {
    if (callerRole !== 'OPERATOR') {
      return {
        ok: false,
        room,
        error: 'Only the HUD Manager / Operator can set a single-map default win.',
      };
    }
    const targetMap =
      typeof payload.mapName === 'string' ? payload.mapName.trim().toLowerCase() : '';
    const targetStepIndex = room.steps.findIndex(
      (s) =>
        (payload.stepId && s.id === payload.stepId) ||
        (targetMap && s.mapName.trim().toLowerCase() === targetMap),
    );
    if (targetStepIndex === -1) {
      return { ok: false, room, error: 'Target map step was not found in this veto room.' };
    }
    const targetStep = room.steps[targetStepIndex];
    if (targetStep.action !== 'PICK' && targetStep.action !== 'DECIDER') {
      return {
        ok: false,
        room,
        error: 'Single-map default wins can only be applied to picked or decider maps.',
      };
    }

    const cleanWinner = normalizeForfeitWinner(payload.defaultWinner);
    const cleanLabel = cleanWinner
      ? normalizeMapDefaultWinLabel(payload.defaultWinLabel)
      : null;

    let assignedLive = false;
    const updatedSteps = room.steps.map((step, idx) => {
      const nextStep =
        idx === targetStepIndex
          ? {
              ...step,
              defaultWinner: cleanWinner,
              defaultWinLabel: cleanLabel,
              status: cleanWinner ? ('COMPLETED' as const) : ('UPCOMING' as const),
            }
          : step;
      const isPlayable = nextStep.action === 'PICK' || nextStep.action === 'DECIDER';
      if (!isPlayable) return nextStep;
      if (normalizeForfeitWinner(nextStep.defaultWinner) || nextStep.status === 'COMPLETED') {
        return { ...nextStep, status: 'COMPLETED' as const };
      }
      if (!assignedLive) {
        assignedLive = true;
        return { ...nextStep, status: 'LIVE' as const };
      }
      return { ...nextStep, status: 'UPCOMING' as const };
    });

    const nextRoom: WebVetoRoomState = {
      ...room,
      version: room.version + 1,
      updatedAtMs: nowMs,
      steps: updatedSteps,
    };
    return { ok: true, room: nextRoom };
  }

  if (room.forfeitWinner === 'teamA' || room.forfeitWinner === 'teamB') {
    return { ok: false, room, error: 'Veto is locked: this match has been decided by forfeit / walkover.' };
  }

  const turn = getCurrentVetoTurn(room, nowMs);

  if (payload.type === 'START_COIN_TOSS') {
    if (room.phase !== 'COIN_TOSS' || turn.kind !== 'COIN_TOSS_IDLE') {
      return { ok: false, room, error: 'Coin toss has already started or completed.' };
    }
    if (!canRoleActOnTurn(callerRole, turn)) {
      return { ok: false, room, error: 'You are not authorized to start the coin toss.' };
    }

    let randVal: number;
    if (typeof randomFn === 'function') {
      randVal = randomFn();
    } else if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      randVal = buf[0] / 0x100000000;
    } else {
      randVal = Math.random();
    }

    const winnerSlot: WebVetoTeamSlot = randVal < 0.5 ? 'A' : 'B';
    const nextRoom: WebVetoRoomState = {
      ...room,
      version: room.version + 1,
      updatedAtMs: nowMs,
      coinToss: {
        status: 'FLIPPING',
        flippingStartedAtMs: nowMs,
        revealAtMs: nowMs + WEB_VETO_COIN_TOSS_DURATION_MS,
        winnerSlot,
        winnerFace: winnerSlot === 'A' ? 'YELLOW' : 'COBALT',
        orderChoice: null,
        firstBanSlot: null,
        secondBanSlot: null,
        triggeredBy: callerRole,
      },
    };
    return { ok: true, room: nextRoom };
  }

  if (payload.type === 'DECIDE_VETO_ORDER') {
    if (room.phase !== 'COIN_TOSS') {
      return { ok: false, room, error: 'Veto order has already been locked.' };
    }
    const effStatus = resolveEffectiveCoinTossStatus(room.coinToss, nowMs);
    if (effStatus !== 'DECIDING_ORDER' || !room.coinToss.winnerSlot) {
      return { ok: false, room, error: 'Wait for the coin toss animation to land before deciding order.' };
    }
    const winnerSlot = room.coinToss.winnerSlot;
    const isWinnerCaptain =
      (winnerSlot === 'A' && callerRole === 'TEAM_A') ||
      (winnerSlot === 'B' && callerRole === 'TEAM_B');
    if (!isWinnerCaptain && callerRole !== 'OPERATOR') {
      return {
        ok: false,
        room,
        error: `Only ${getTeamBySlot(room, winnerSlot).name} can decide the veto order.`,
      };
    }

    const choice: WebVetoOrderChoice =
      payload.orderChoice === 'BAN_SECOND' ? 'BAN_SECOND' : 'BAN_FIRST';
    const firstBanSlot: WebVetoTeamSlot =
      choice === 'BAN_FIRST' ? winnerSlot : getOppositeSlot(winnerSlot);
    const secondBanSlot: WebVetoTeamSlot = getOppositeSlot(firstBanSlot);

    const nextRoom: WebVetoRoomState = {
      ...room,
      version: room.version + 1,
      updatedAtMs: nowMs,
      phase: 'VETO_LIVE',
      coinToss: {
        ...room.coinToss,
        status: 'COMPLETE',
        orderChoice: choice,
        firstBanSlot,
        secondBanSlot,
      },
    };
    return { ok: true, room: nextRoom };
  }

  if (payload.type === 'SELECT_MAP') {
    if (room.phase !== 'VETO_LIVE') {
      return { ok: false, room, error: 'Map veto is not currently active.' };
    }
    if (room.pendingSidePick) {
      return { ok: false, room, error: 'A starting side (CT / T) must be selected first.' };
    }
    if (turn.kind !== 'MAP_BAN' && turn.kind !== 'MAP_PICK') {
      return { ok: false, room, error: 'No map selection is expected right now.' };
    }
    if (!canRoleActOnTurn(callerRole, turn)) {
      const expectedTeam = turn.actorSlot === 'A' ? room.teamA.name : room.teamB.name;
      return { ok: false, room, error: `It is ${expectedTeam}'s turn.` };
    }

    const normalizedMap = payload.mapName.trim().toLowerCase();
    if (!room.mapPool.includes(normalizedMap)) {
      return { ok: false, room, error: `Map "${payload.mapName}" is not in the active map pool.` };
    }
    if (room.steps.some((s) => s.mapName === normalizedMap)) {
      return { ok: false, room, error: `Map "${payload.mapName}" has already been acted on.` };
    }

    const firstBan = room.coinToss.firstBanSlot ?? 'A';
    const secondBan = room.coinToss.secondBanSlot ?? getOppositeSlot(firstBan);
    const plan = buildVetoSequencePlan(room.seriesFormat, firstBan, secondBan);
    const currentPlanStep = plan[room.steps.length];
    if (!currentPlanStep) {
      return { ok: false, room, error: 'All veto map steps are already complete.' };
    }

    const actorTeam = getTeamBySlot(room, currentPlanStep.actorSlot);
    const sidePickerTeam = currentPlanStep.sidePickerSlot
      ? getTeamBySlot(room, currentPlanStep.sidePickerSlot)
      : null;

    const newStepId = `wv-${room.roomId}-step-${room.steps.length + 1}-${nowMs}`;
    const alreadyHasPlayable = room.steps.some((s) => s.action === 'PICK' || s.action === 'DECIDER');
    const newStep: VetoStep = {
      id: newStepId,
      mapName: normalizedMap,
      action: currentPlanStep.action,
      teamId: actorTeam.id,
      teamSlot: currentPlanStep.actorSlot === 'A' ? 'teamA' : 'teamB',
      status: currentPlanStep.action === 'PICK' && !alreadyHasPlayable ? 'LIVE' : 'UPCOMING',
      sidePick: null,
      sidePickTeamId: sidePickerTeam ? sidePickerTeam.id : null,
      sidePickSlot:
        currentPlanStep.sidePickerSlot === 'A'
          ? 'teamA'
          : currentPlanStep.sidePickerSlot === 'B'
          ? 'teamB'
          : null,
    };

    const nextSteps = [...room.steps, newStep];

    if (currentPlanStep.action === 'PICK' && currentPlanStep.sidePickerSlot) {
      const nextRoom: WebVetoRoomState = {
        ...room,
        version: room.version + 1,
        updatedAtMs: nowMs,
        steps: nextSteps,
        pendingSidePick: {
          stepId: newStepId,
          mapName: normalizedMap,
          action: 'PICK',
          pickerSlot: currentPlanStep.actorSlot,
          sidePickerSlot: currentPlanStep.sidePickerSlot,
        },
      };
      return { ok: true, room: nextRoom };
    }

    const finalized = finalizeRemainingMapIfReady(room, nextSteps, nowMs);
    const nextRoom: WebVetoRoomState = {
      ...room,
      version: room.version + 1,
      updatedAtMs: nowMs,
      steps: finalized.steps,
      pendingSidePick: finalized.pendingSidePick,
      phase: finalized.phase,
    };
    return { ok: true, room: nextRoom };
  }

  if (payload.type === 'SELECT_SIDE') {
    if (room.phase !== 'VETO_LIVE' || !room.pendingSidePick) {
      return { ok: false, room, error: 'No starting side selection is currently pending.' };
    }
    const isDeciderPending = room.pendingSidePick.action === 'DECIDER';
    const isValidSide =
      payload.side === 'CT' ||
      payload.side === 'T' ||
      (isDeciderPending && payload.side === 'KNIFE');
    if (!isValidSide) {
      return {
        ok: false,
        room,
        error: isDeciderPending
          ? 'Starting side must be CT, T, or KNIFE.'
          : 'Starting side must be CT or T.',
      };
    }
    if (!canRoleActOnTurn(callerRole, turn)) {
      const expectedTeam = getTeamBySlot(room, room.pendingSidePick.sidePickerSlot).name;
      return { ok: false, room, error: `Waiting for ${expectedTeam} to choose starting side.` };
    }

    const sidePickerTeam = getTeamBySlot(room, room.pendingSidePick.sidePickerSlot);
    const sidePickerSlot: 'teamA' | 'teamB' =
      room.pendingSidePick.sidePickerSlot === 'A' ? 'teamA' : 'teamB';
    const isKnife = payload.side === 'KNIFE';
    const updatedSteps = room.steps.map((s) =>
      s.id === room.pendingSidePick?.stepId
        ? {
            ...s,
            sidePick: payload.side,
            sidePickTeamId: isKnife ? null : sidePickerTeam.id,
            sidePickSlot: isKnife ? null : sidePickerSlot,
          }
        : s,
    );

    // If this was the DECIDER side pick, the veto is now COMPLETED!
    if (room.pendingSidePick.action === 'DECIDER') {
      const nextRoom: WebVetoRoomState = {
        ...room,
        version: room.version + 1,
        updatedAtMs: nowMs,
        steps: updatedSteps,
        pendingSidePick: null,
        phase: 'COMPLETED',
      };
      return { ok: true, room: nextRoom };
    }

    // Otherwise check if all 6 interactive map steps are now done (e.g. BO5 6th step was a PICK)
    const finalized = finalizeRemainingMapIfReady(room, updatedSteps, nowMs);
    const nextRoom: WebVetoRoomState = {
      ...room,
      version: room.version + 1,
      updatedAtMs: nowMs,
      steps: finalized.steps,
      pendingSidePick: finalized.pendingSidePick,
      phase: finalized.phase,
    };
    return { ok: true, room: nextRoom };
  }

  return { ok: false, room, error: 'Unknown veto action.' };
}

export function buildWebVetoInviteUrls(
  rawBaseUrl: string,
  roomId: string,
  tokens: WebVetoRoomTokens,
): {
  teamAUrl: string;
  teamBUrl: string;
  spectatorUrl: string;
  operatorUrl: string;
} {
  const cleanBase = rawBaseUrl.trim().replace(/\/+$/, '');
  const encRoom = encodeURIComponent(roomId);
  const encA = encodeURIComponent(tokens.teamAToken);
  const encB = encodeURIComponent(tokens.teamBToken);
  const encOp = encodeURIComponent(tokens.operatorToken);

  return {
    teamAUrl: `${cleanBase}/veto?room=${encRoom}&token=${encA}`,
    teamBUrl: `${cleanBase}/veto?room=${encRoom}&token=${encB}`,
    spectatorUrl: `${cleanBase}/veto?room=${encRoom}`,
    operatorUrl: `${cleanBase}/veto?room=${encRoom}&token=${encOp}`,
  };
}

export function sanitizeIncomingWebVetoRoom(raw: unknown): WebVetoRoomState | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Partial<WebVetoRoomState>;
  if (!isValidWebVetoRoomId(src.roomId)) return null;
  if (!src.teamA || !src.teamB || !Array.isArray(src.mapPool)) return null;

  const cleanTeam = (t: Partial<WebVetoTeamSnapshot>, fallbackSlot: WebVetoTeamSlot): WebVetoTeamSnapshot => ({
    id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : fallbackSlot === 'A' ? 'team-a' : 'team-b',
    name: typeof t.name === 'string' && t.name.trim() ? t.name.trim() : fallbackSlot === 'A' ? 'TEAM A' : 'TEAM B',
    shortName: typeof t.shortName === 'string' && t.shortName.trim() ? t.shortName.trim() : fallbackSlot === 'A' ? 'TMA' : 'TMB',
    logoUrl: sanitizeWebVetoLogoUrl(t.logoUrl),
    logoColorMode: t.logoColorMode === 'MONO_WHITE' || t.logoColorMode === 'MONO_BLACK' ? t.logoColorMode : 'ORIGINAL',
    logoBgColor: typeof t.logoBgColor === 'string' ? t.logoBgColor : undefined,
    primaryColor: typeof t.primaryColor === 'string' && t.primaryColor.trim() ? t.primaryColor : fallbackSlot === 'A' ? '#0086F8' : '#BF8008',
    country: typeof t.country === 'string' ? t.country : '',
  });

  const format: SeriesFormat =
    src.seriesFormat === 'BO1' || src.seriesFormat === 'BO2' || src.seriesFormat === 'BO5'
      ? src.seriesFormat
      : 'BO3';

  const phase: WebVetoRoomState['phase'] =
    src.phase === 'VETO_LIVE' || src.phase === 'COMPLETED' ? src.phase : 'COIN_TOSS';

  const ct = src.coinToss ?? createInitialCoinTossState();
  const safeCoinToss: WebVetoCoinTossState = {
    status:
      ct.status === 'FLIPPING' || ct.status === 'DECIDING_ORDER' || ct.status === 'COMPLETE'
        ? ct.status
        : 'IDLE',
    flippingStartedAtMs: typeof ct.flippingStartedAtMs === 'number' ? ct.flippingStartedAtMs : null,
    revealAtMs: typeof ct.revealAtMs === 'number' ? ct.revealAtMs : null,
    winnerSlot: ct.winnerSlot === 'A' || ct.winnerSlot === 'B' ? ct.winnerSlot : null,
    winnerFace: ct.winnerFace === 'YELLOW' || ct.winnerFace === 'COBALT' ? ct.winnerFace : null,
    orderChoice: ct.orderChoice === 'BAN_FIRST' || ct.orderChoice === 'BAN_SECOND' ? ct.orderChoice : null,
    firstBanSlot: ct.firstBanSlot === 'A' || ct.firstBanSlot === 'B' ? ct.firstBanSlot : null,
    secondBanSlot: ct.secondBanSlot === 'A' || ct.secondBanSlot === 'B' ? ct.secondBanSlot : null,
    triggeredBy:
      ct.triggeredBy === 'TEAM_A' || ct.triggeredBy === 'TEAM_B' || ct.triggeredBy === 'OPERATOR'
        ? ct.triggeredBy
        : null,
  };

  return {
    roomId: src.roomId.trim(),
    version: typeof src.version === 'number' && Number.isFinite(src.version) ? src.version : 1,
    createdAtMs: typeof src.createdAtMs === 'number' ? src.createdAtMs : Date.now(),
    updatedAtMs: typeof src.updatedAtMs === 'number' ? src.updatedAtMs : Date.now(),
    matchTitle: typeof src.matchTitle === 'string' ? src.matchTitle : '',
    tournamentName: typeof src.tournamentName === 'string' ? src.tournamentName : '',
    stageSubtitle: typeof src.stageSubtitle === 'string' ? src.stageSubtitle : '',
    seriesFormat: format,
    mapPool: normalizeWebVetoMapPool(src.mapPool),
    teamA: cleanTeam(src.teamA, 'A'),
    teamB: cleanTeam(src.teamB, 'B'),
    phase,
    coinToss: safeCoinToss,
    steps: Array.isArray(src.steps) ? src.steps : [],
    pendingSidePick: src.pendingSidePick ?? null,
    teamATokenHash: typeof src.teamATokenHash === 'string' ? src.teamATokenHash : '',
    teamBTokenHash: typeof src.teamBTokenHash === 'string' ? src.teamBTokenHash : '',
    operatorTokenHash: typeof src.operatorTokenHash === 'string' ? src.operatorTokenHash : '',
    publishedFixtureId: typeof src.publishedFixtureId === 'string' ? src.publishedFixtureId : null,
    deciderUsesKnife: Boolean(src.deciderUsesKnife),
    forfeitWinner: normalizeForfeitWinner(src.forfeitWinner),
    forfeitLabel: normalizeForfeitWinner(src.forfeitWinner)
      ? normalizeForfeitLabel(src.forfeitLabel)
      : null,
    gameVersion:
      src.gameVersion === 'CSGO_LEGACY'
        ? 'CSGO_LEGACY'
        : src.gameVersion === 'CS2'
        ? 'CS2'
        : undefined,
  };
}
