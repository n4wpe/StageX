import React from 'react';

export const KDA_CT_ICON_HEX = '#5BB5FF';
export const KDA_T_ICON_HEX = '#F5B82E';

export function resolveKdaIconColor(isCt: boolean): string {
  return isCt ? KDA_CT_ICON_HEX : KDA_T_ICON_HEX;
}

export interface HudSvgMaskIconProps {
  src: string;
  color: string;
  widthPx?: number;
  heightPx?: number;
  opacity?: number;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
  dataAttributes?: Record<string, string | undefined>;
}

/**
 * Renders any monochrome /icons/*.svg asset via CSS mask-image so solid hex colors
 * (#FFFFFF, #B9B9BB, CT #27BFEF, T #EEBB26) apply cleanly without raster blurring.
 */
export const HudSvgMaskIcon: React.FC<HudSvgMaskIconProps> = ({
  src,
  color,
  widthPx = 16,
  heightPx = 16,
  opacity = 1,
  className = '',
  style,
  testId,
  dataAttributes,
}) => (
  <span
    data-testid={testId}
    {...dataAttributes}
    aria-hidden="true"
    style={{
      width: `${widthPx}px`,
      height: `${heightPx}px`,
      backgroundColor: color,
      opacity,
      WebkitMaskImage: `url('${src}')`,
      maskImage: `url('${src}')`,
      WebkitMaskRepeat: 'no-repeat',
      maskRepeat: 'no-repeat',
      WebkitMaskPosition: 'center',
      maskPosition: 'center',
      WebkitMaskSize: 'contain',
      maskSize: 'contain',
      display: 'inline-block',
      flexShrink: 0,
      ...style,
    }}
    className={`shrink-0 ${className}`}
  />
);

export interface KdaBroadcastIconProps {
  color: string;
  sizePx?: number;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
}

/**
 * Kills Target Reticle Icon powered by /icons/kill-crosshair-ring.svg via CSS mask-image.
 */
export const KillsReticleIcon: React.FC<KdaBroadcastIconProps> = ({
  color,
  sizePx = 16,
  className = '',
  style,
  testId,
}) => (
  <HudSvgMaskIcon
    src="/icons/kill-crosshair-ring.svg"
    color={color}
    widthPx={sizePx}
    heightPx={sizePx}
    className={className}
    style={style}
    testId={testId}
  />
);

/**
 * Custom crisp SVG crosshair ring specifically engineered for in-round kill count badges (1..5),
 * leaving a generous open central aperture so centered numerals remain razor legible.
 */
export const InRoundKillCrosshairRing: React.FC<KdaBroadcastIconProps> = ({
  color,
  sizePx = 24,
  className = '',
  style,
  testId,
}) => (
  <svg
    data-testid={testId}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    style={{
      width: `${sizePx}px`,
      height: `${sizePx}px`,
      color,
      ...style,
    }}
    className={`shrink-0 ${className}`}
  >
    <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="1.8" />
    <line x1="12" y1="1.25" x2="12" y2="5.25" stroke="currentColor" strokeWidth="1.8" strokeLinecap="butt" />
    <line x1="22.75" y1="12" x2="18.75" y2="12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="butt" />
    <line x1="12" y1="22.75" x2="12" y2="18.75" stroke="currentColor" strokeWidth="1.8" strokeLinecap="butt" />
    <line x1="1.25" y1="12" x2="5.25" y2="12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="butt" />
  </svg>
);

/**
 * Custom Solid Handshake Assists Icon:
 * Solid-fill silhouette depicting two interlocking hands clasping in the center
 * with distinct left/right wrist cuffs and crisp negative-space finger cutouts.
 */
export const AssistsHandshakeIcon: React.FC<KdaBroadcastIconProps> = ({
  color,
  sizePx = 17,
  className = '',
  style,
  testId,
}) => (
  <svg
    data-testid={testId}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    style={{
      width: `${sizePx}px`,
      height: `${sizePx}px`,
      color,
      ...style,
    }}
    className={`shrink-0 ${className}`}
  >
    {/* Distinct left and right angled wrist cuffs */}
    <path d="M1.2 8.2L4.2 6.8L6.2 13.8L3.2 15.2Z" fill="currentColor" />
    <path d="M22.8 8.2L19.8 6.8L17.8 13.8L20.8 15.2Z" fill="currentColor" />

    {/* Left upper hand bridge into center clasp */}
    <path
      d="M5.1 7.4L9.7 6.1C10.5 5.9 11.3 6.0 12.0 6.4L8.3 9.7C7.6 10.4 7.6 11.4 8.2 12.1L6.9 13.6L5.1 7.4Z"
      fill="currentColor"
    />

    {/* Right upper hand, thumb clasp & palm seam */}
    <path
      d="M18.9 7.4L14.2 6.1C13.2 5.8 12.2 6.1 11.4 6.8L9.0 9.1C8.5 9.6 8.6 10.4 9.2 10.8C9.7 11.2 10.4 11.1 10.9 10.6L12.7 8.9L17.1 13.2L18.9 7.4Z"
      fill="currentColor"
    />

    {/* Lower-left palm / thumb anchor */}
    <rect
      x="6.4"
      y="13.1"
      width="3.4"
      height="1.9"
      rx="0.95"
      transform="rotate(-45 8.1 14.05)"
      fill="currentColor"
    />

    {/* Four interlocking fingers with crisp negative-space gaps */}
    <rect
      x="12.9"
      y="10.15"
      width="5.0"
      height="1.85"
      rx="0.92"
      transform="rotate(45 15.4 11.07)"
      fill="currentColor"
    />
    <rect
      x="10.7"
      y="12.25"
      width="5.2"
      height="1.85"
      rx="0.92"
      transform="rotate(45 13.3 13.17)"
      fill="currentColor"
    />
    <rect
      x="8.7"
      y="14.35"
      width="5.0"
      height="1.85"
      rx="0.92"
      transform="rotate(45 11.2 15.27)"
      fill="currentColor"
    />
    <rect
      x="7.0"
      y="16.45"
      width="4.2"
      height="1.85"
      rx="0.92"
      transform="rotate(45 9.1 17.37)"
      fill="currentColor"
    />
  </svg>
);

/**
 * Deaths Icon powered strictly by the existing `/icons/elimination.svg` asset
 * via CSS mask-image so team-matched tinting stays razor crisp.
 */
export const DeathsEliminationIcon: React.FC<KdaBroadcastIconProps & { iconSrc?: string }> = ({
  color,
  sizePx = 16,
  className = '',
  style,
  testId,
  iconSrc = '/icons/elimination.svg',
}) => (
  <span
    data-testid={testId}
    data-icon-src={iconSrc}
    aria-hidden="true"
    style={{
      width: `${sizePx}px`,
      height: `${sizePx}px`,
      backgroundColor: color,
      WebkitMaskImage: `url('${iconSrc}')`,
      maskImage: `url('${iconSrc}')`,
      WebkitMaskRepeat: 'no-repeat',
      maskRepeat: 'no-repeat',
      WebkitMaskPosition: 'center',
      maskPosition: 'center',
      WebkitMaskSize: 'contain',
      maskSize: 'contain',
      display: 'inline-block',
      ...style,
    }}
    className={`shrink-0 ${className}`}
  />
);
