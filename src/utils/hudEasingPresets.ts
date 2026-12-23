/**
 * Unified smooth Ease In / Ease Out / Ease In-Out animation presets for StageX broadcast HUD.
 *
 * - HUD_EASE_OUT:    Smooth deceleration into resting stop (entrances, reveals, bar fills, radar zoom)
 * - HUD_EASE_IN:     Smooth acceleration out of rest (exits, conceals, fly-outs)
 * - HUD_EASE_IN_OUT: Symmetric smooth morph between states (color/width shifts, 1v1 transitions)
 *
 * The legacy `HUD_CUBIC_*` exports are aliased directly to these Ease In / Ease Out presets so
 * every HUD component shares one cohesive motion language across scoreboards, sidebars, killfeed,
 * overlays, and broadcast scenes.
 */

export const HUD_EASE_IN = 'cubic-bezier(0.42, 0, 1, 1)';
export const HUD_EASE_OUT = 'cubic-bezier(0, 0, 0.58, 1)';
export const HUD_EASE_IN_OUT = 'cubic-bezier(0.42, 0, 0.58, 1)';

export const HUD_CUBIC_IN = HUD_EASE_IN;
export const HUD_CUBIC_OUT = HUD_EASE_OUT;
export const HUD_CUBIC_EASE = HUD_EASE_IN_OUT;

export type HudCubicPreset = 'in' | 'out' | 'ease';

export function resolveHudCubicEasing(preset: HudCubicPreset): string {
  switch (preset) {
    case 'in':
      return HUD_EASE_IN;
    case 'ease':
      return HUD_EASE_IN_OUT;
    case 'out':
    default:
      return HUD_EASE_OUT;
  }
}

export function resolveVisibilityCubicEasing(isHiddenOrExiting: boolean): string {
  return isHiddenOrExiting ? HUD_EASE_IN : HUD_EASE_OUT;
}

export function resolveVisibilityEaseEasing(isHiddenOrExiting: boolean): string {
  return isHiddenOrExiting ? HUD_EASE_IN : HUD_EASE_OUT;
}
