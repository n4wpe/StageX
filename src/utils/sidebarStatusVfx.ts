import type { ChromaKeyConfig } from '../types/stagex';

export const SIDEBAR_STATUS_VFX_OPACITY = 0.6;
export const SIDEBAR_VFX_ENTER_MS = 320;
export const SIDEBAR_VFX_EXIT_MS = 240;

export const SIDEBAR_FIRE_VIDEO_URL = '/fire.mp4';
export const SIDEBAR_SMOKE_VIDEO_URL = '/smoke.mp4';

export const SIDEBAR_FIRE_CHROMA_KEY: ChromaKeyConfig = {
  enabled: true,
  keyColor: '#00A800',
  similarity: 38,
  smoothness: 14,
  spillReduction: 75,
};

export const SIDEBAR_SMOKE_CHROMA_KEY: ChromaKeyConfig = {
  enabled: true,
  keyColor: '#00D400',
  similarity: 18,
  smoothness: 42,
  spillReduction: 100,
};

export interface SidebarStatusVfxSpec {
  kind: 'fire' | 'smoke';
  src: string;
  chromaKey: ChromaKeyConfig;
  opacity: number;
  width: number;
  height: number;
}

/**
 * Resolves the chroma-keyed status VFX video layer rendered directly in front of
 * the dark side-card backdrop in alive mode only.
 * - Fire (`fire.mp4`) plays when burning in a molotov/incendiary (`burning > 0`)
 *   and takes priority over smoke if both are active.
 * - Smoke (`smoke.mp4`) plays when standing inside smoke (`smoked > 0`).
 * - Returns `null` when eliminated (`isAlive === false`) or neither status is active.
 */
export function resolveSidebarStatusVfx(player: {
  isAlive: boolean;
  burning?: number;
  smoked?: number;
}): SidebarStatusVfxSpec | null {
  if (!player.isAlive) {
    return null;
  }

  const burning = typeof player.burning === 'number' && Number.isFinite(player.burning) ? player.burning : 0;
  if (burning > 0) {
    return {
      kind: 'fire',
      src: SIDEBAR_FIRE_VIDEO_URL,
      chromaKey: SIDEBAR_FIRE_CHROMA_KEY,
      opacity: SIDEBAR_STATUS_VFX_OPACITY,
      width: 640,
      height: 273,
    };
  }

  const smoked = typeof player.smoked === 'number' && Number.isFinite(player.smoked) ? player.smoked : 0;
  if (smoked > 0) {
    return {
      kind: 'smoke',
      src: SIDEBAR_SMOKE_VIDEO_URL,
      chromaKey: SIDEBAR_SMOKE_CHROMA_KEY,
      opacity: SIDEBAR_STATUS_VFX_OPACITY,
      width: 516,
      height: 240,
    };
  }

  return null;
}
