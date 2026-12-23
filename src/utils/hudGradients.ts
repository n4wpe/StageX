import type { TeamSide } from '../types/stagex';

export const CT_SIDE_TOP_HEX = '#0461b9';
export const CT_SIDE_BOTTOM_HEX = '#0086f8';
export const T_SIDE_TOP_HEX = '#8e6208';
export const T_SIDE_BOTTOM_HEX = '#bf8008';

export const CT_VERTICAL_GRADIENT = `linear-gradient(180deg, ${CT_SIDE_TOP_HEX} 0%, ${CT_SIDE_BOTTOM_HEX} 100%)`;
export const T_VERTICAL_GRADIENT = `linear-gradient(180deg, ${T_SIDE_TOP_HEX} 0%, ${T_SIDE_BOTTOM_HEX} 100%)`;

export function resolveSideVerticalGradient(side: TeamSide | string | null | undefined): string {
  return side === 'CT' ? CT_VERTICAL_GRADIENT : T_VERTICAL_GRADIENT;
}
