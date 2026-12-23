import type { LiveGsiTelemetry } from '../types/stagex';
import { HUD_CUBIC_EASE } from './hudEasingPresets';

export const PLAYER_CARD_WIDTH_PX = 126;
export const PLAYER_CARD_GAP_PX = 6;
export const PLAYER_SLOT_STRIDE_PX = PLAYER_CARD_WIDTH_PX + PLAYER_CARD_GAP_PX; // 132px
export const PLAYER_RAIL_SLOT_COUNT = 5;
export const PLAYER_RAIL_WIDTH_PX =
  PLAYER_RAIL_SLOT_COUNT * PLAYER_CARD_WIDTH_PX +
  (PLAYER_RAIL_SLOT_COUNT - 1) * PLAYER_CARD_GAP_PX; // 654px

/** Left Team (Slots 1-5): 5th slot (0-based index 4) is innermost closest to screen center */
export const CLUTCH_LEFT_ANCHOR_SLOT = 4;
/** Right Team (Slots 1-5): 1st slot (0-based index 0) is innermost closest to screen center */
export const CLUTCH_RIGHT_ANCHOR_SLOT = 0;

/** 1v1 Duel Broadcast Constants (1920x1080 exact HUD coordinates & 0.5s transitions) */
export const CLUTCH_1V1_ENTRY_DELAY_MS = 1000;
export const CLUTCH_1V1_ANIM_MS = 500;
export const CLUTCH_1V1_EASING = HUD_CUBIC_EASE;
export const CLUTCH_1V1_EDGE_MARGIN_PX = 40;
export const CLUTCH_1V1_BOTTOM_OFFSET_PX = 399;
export const CLUTCH_1V1_CAM_WIDTH_PX = 290;
export const CLUTCH_1V1_CAM_HEIGHT_PX = 174;
export const CLUTCH_1V1_CAM_GAP_PX = 4;
export const SIDEBAR_REST_EDGE_MARGIN_PX = 20;
export const SIDEBAR_REST_BOTTOM_OFFSET_PX = 38.1;
export const SIDEBAR_CARD_HEIGHT_PX = 86.5;
export const SIDEBAR_CARD_GAP_PX = 5;
export const SIDEBAR_STACK_HEIGHT_PX =
  5 * SIDEBAR_CARD_HEIGHT_PX + 4 * SIDEBAR_CARD_GAP_PX; // 452.5px

export interface ClutchPlayerInput {
  steamId64: string;
  isAlive: boolean;
}

export interface TeamRailCardPlacement {
  steamId64: string;
  normalSlotIndex: number;
  targetSlotIndex: number;
  translateX: number;
  isClutchHidden: boolean;
  isClutchSurvivor: boolean;
}

export interface TeamRailClutchLayout {
  isClutchActive: boolean;
  aliveCount: number;
  survivorSteamId64: string | null;
  placements: TeamRailCardPlacement[];
}

export interface Clutch1v1LatchState {
  active: boolean;
  leftSteamId64: string | null;
  rightSteamId64: string | null;
}

export const INACTIVE_CLUTCH_1V1_LATCH: Clutch1v1LatchState = {
  active: false,
  leftSteamId64: null,
  rightSteamId64: null,
};

/**
 * Latches the 1v1 duel pair as soon as each side has exactly 1 alive player during a live round,
 * keeps that 1v1 set locked on screen even after the duel ends (round.phase === 'over'),
 * and restores the full 5v5 stacks only when the next freezetime (or warmup/gameover) begins.
 */
export function resolveClutch1v1LatchState(params: {
  previousLatch: Clutch1v1LatchState;
  leftPlayers: ClutchPlayerInput[];
  rightPlayers: ClutchPlayerInput[];
  mapPhase: LiveGsiTelemetry['map']['phase'];
  roundPhase: LiveGsiTelemetry['round']['phase'];
  disabled?: boolean;
}): Clutch1v1LatchState {
  const {
    previousLatch,
    leftPlayers,
    rightPlayers,
    mapPhase,
    roundPhase,
    disabled = false,
  } = params;

  if (
    disabled ||
    mapPhase === 'warmup' ||
    mapPhase === 'gameover' ||
    roundPhase === 'freezetime'
  ) {
    return INACTIVE_CLUTCH_1V1_LATCH;
  }

  const leftAlive = leftPlayers.filter((p) => p.isAlive);
  const rightAlive = rightPlayers.filter((p) => p.isAlive);

  if (roundPhase === 'live') {
    if (leftAlive.length === 1 && rightAlive.length === 1) {
      return {
        active: true,
        leftSteamId64: leftAlive[0].steamId64,
        rightSteamId64: rightAlive[0].steamId64,
      };
    }

    // If a 1v1 was already latched and one/both just died right before GSI flips round.phase -> 'over',
    // keep the latched 1v1 pair visible rather than snapping back to 5v5 for a frame.
    if (
      previousLatch.active &&
      leftAlive.length <= 1 &&
      rightAlive.length <= 1 &&
      leftPlayers.some((p) => p.steamId64 === previousLatch.leftSteamId64) &&
      rightPlayers.some((p) => p.steamId64 === previousLatch.rightSteamId64)
    ) {
      return previousLatch;
    }

    return INACTIVE_CLUTCH_1V1_LATCH;
  }

  // roundPhase === 'over': keep the latched 1v1 set visible until next freezetime starts.
  if (
    previousLatch.active &&
    leftPlayers.some((p) => p.steamId64 === previousLatch.leftSteamId64) &&
    rightPlayers.some((p) => p.steamId64 === previousLatch.rightSteamId64)
  ) {
    return previousLatch;
  }

  return INACTIVE_CLUTCH_1V1_LATCH;
}

export interface Clutch1v1TransformOffsets {
  /** Horizontal offset relative to the resting 20px outer sidebar rail */
  cardTranslateX: number;
  /** Vertical offset relative to the top of the 452.5px sidebar stack */
  cardTranslateY: number;
  /** Top coordinate of the 290x174 cam relative to the top of the 452.5px sidebar stack */
  camTopPx: number;
  /** Bottom viewport clearance of the 290x174 cam (399 - 4 - 174 = 221px) */
  camBottomViewportPx: number;
}

/**
 * Computes exact GPU transform offsets inside the 20px-inset, 38.1px-bottom-clearance
 * sidebar rail so the 1v1 player card rests at 40px screen edge margin and 399px bottom margin,
 * with the 290x174 cam seated 4px directly beneath the card.
 */
export function computeClutch1v1CardOffsets(align: 'left' | 'right'): Clutch1v1TransformOffsets {
  const deltaFromRestEdge = CLUTCH_1V1_EDGE_MARGIN_PX - SIDEBAR_REST_EDGE_MARGIN_PX; // +20px
  const cardTranslateX = align === 'left' ? deltaFromRestEdge : -deltaFromRestEdge;
  const distAboveRestBottom = CLUTCH_1V1_BOTTOM_OFFSET_PX - SIDEBAR_REST_BOTTOM_OFFSET_PX; // 360.9px
  const cardTranslateY = Number(
    (SIDEBAR_STACK_HEIGHT_PX - distAboveRestBottom - SIDEBAR_CARD_HEIGHT_PX).toFixed(1),
  ); // 5.1px
  const camTopPx = Number(
    (cardTranslateY + SIDEBAR_CARD_HEIGHT_PX + CLUTCH_1V1_CAM_GAP_PX).toFixed(1),
  ); // 95.6px
  const camBottomViewportPx =
    CLUTCH_1V1_BOTTOM_OFFSET_PX - CLUTCH_1V1_CAM_GAP_PX - CLUTCH_1V1_CAM_HEIGHT_PX; // 221px

  return {
    cardTranslateX,
    cardTranslateY,
    camTopPx,
    camBottomViewportPx,
  };
}

export function computeTeamRailClutchLayout(params: {
  players: ClutchPlayerInput[];
  align: 'left' | 'right';
  mapPhase: LiveGsiTelemetry['map']['phase'];
  roundPhase: LiveGsiTelemetry['round']['phase'];
  phaseCountdownType?: string;
  overrideIsClutchActive?: boolean;
}): TeamRailClutchLayout {
  const { players, align } = params;
  const alivePlayers = players.filter((p) => p.isAlive);
  const aliveCount = alivePlayers.length;
  const isClutchActive = false;
  const survivorSteamId64: string | null = null;

  const rightOffset =
    align === 'right' ? Math.max(0, PLAYER_RAIL_SLOT_COUNT - players.length) : 0;

  const placements: TeamRailCardPlacement[] = players.map((player, idx) => {
    const normalSlotIndex = align === 'left' ? idx : rightOffset + idx;
    return {
      steamId64: player.steamId64,
      normalSlotIndex,
      targetSlotIndex: normalSlotIndex,
      translateX: normalSlotIndex * PLAYER_SLOT_STRIDE_PX,
      isClutchHidden: false,
      isClutchSurvivor: false,
    };
  });

  return {
    isClutchActive,
    aliveCount,
    survivorSteamId64,
    placements,
  };
}
