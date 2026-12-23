import React, { useEffect, useState } from 'react';
import type { LogoColorMode, TeamMetadata } from '../../types/stagex';
import { getLogoColorFilter } from '../../utils/logoColorMode';

interface TeamLogoProps {
  team: Pick<TeamMetadata, 'name' | 'shortName' | 'logoUrl' | 'primaryColor'> & {
    logoColorMode?: LogoColorMode;
  };
  size?: number;
  fill?: boolean;
  className?: string;
  colorModeOverride?: LogoColorMode;
}

export function TeamLogo({
  team,
  size = 48,
  fill = false,
  className = '',
  colorModeOverride,
}: TeamLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [team.logoUrl]);

  const activeColorMode = colorModeOverride ?? team.logoColorMode;
  const colorFilter = getLogoColorFilter(activeColorMode);

  if (team.logoUrl && !imgFailed) {
    const imgStyle: React.CSSProperties = {
      ...(fill ? {} : { width: size, height: size }),
      ...(colorFilter ? { filter: colorFilter } : {}),
    };
    return (
      <img
        src={team.logoUrl}
        alt={`${team.name} logo`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        style={Object.keys(imgStyle).length > 0 ? imgStyle : undefined}
        data-logo-color-mode={activeColorMode ?? 'ORIGINAL'}
        className={`object-contain shrink-0 ${fill ? 'w-full h-full' : ''} ${className}`}
      />
    );
  }

  const initials = (team.shortName || team.name.slice(0, 3)).toUpperCase();
  const accent = team.primaryColor || '#38BDF8';

  return (
    <div
      data-testid="team-monogram-badge"
      style={fill ? undefined : { width: size, height: size }}
      className={`relative flex items-center justify-center shrink-0 select-none ${
        fill ? 'w-full h-full' : ''
      } ${className}`}
      aria-label={`${team.name} crest`}
    >
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <defs>
          <linearGradient id={`crest-${initials}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0.95" />
          </linearGradient>
        </defs>
        <polygon
          points="32,4 58,14 54,44 32,60 10,44 6,14"
          fill={`url(#crest-${initials})`}
          stroke={accent}
          strokeWidth="2.5"
        />
        <polygon
          points="32,10 51,18 48,41 32,53 16,41 13,18"
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1"
        />
        <text
          x="32"
          y="38"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="'Intel Clear', ui-sans-serif, system-ui, sans-serif"
          fontWeight="800"
          fontSize="18"
          letterSpacing="1"
        >
          {initials}
        </text>
      </svg>
    </div>
  );
}
