import React from 'react';
import {
  computeHudComponentAnchorPlacement,
  type HudComponentAnchorPosition,
} from '../../utils/stagexLogic';
import { useHudLayoutScale } from './HudModeContext';

export interface HudComponentAnchorProps {
  anchor: HudComponentAnchorPosition;
  zIndex?: number;
  children: React.ReactNode;
}

/**
 * Anchors an individual IN_GAME_HUD component to its viewport edge/corner
 * (Top-Left, Top-Center, Top-Right, Bottom-Left, Bottom-Center, Bottom-Right)
 * and scales it independently around that anchor origin so 720p, 1440p, 4:3,
 * 16:10, and ultrawide screens stay edge-flush without whole-canvas letterboxing.
 */
export const HudComponentAnchor: React.FC<HudComponentAnchorProps> = ({
  anchor,
  zIndex,
  children,
}) => {
  const { componentScale, isAdaptiveLayout } = useHudLayoutScale();

  if (!isAdaptiveLayout) {
    return <>{children}</>;
  }

  const placement = computeHudComponentAnchorPlacement(anchor, componentScale);

  return (
    <div
      data-hud-anchor={anchor}
      data-hud-component-scale={componentScale.toFixed(4)}
      style={{
        position: 'absolute',
        ...(placement.top !== undefined ? { top: placement.top } : {}),
        ...(placement.bottom !== undefined ? { bottom: placement.bottom } : {}),
        ...(placement.left !== undefined ? { left: placement.left } : {}),
        ...(placement.right !== undefined ? { right: placement.right } : {}),
        width: `${placement.width}px`,
        height: `${placement.height}px`,
        zIndex,
        pointerEvents: 'none',
        transformOrigin: placement.transformOrigin,
        transform: placement.transform,
      }}
      className="overflow-visible select-none"
    >
      {children}
    </div>
  );
};
