import React, { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import type { TournamentBranding, TournamentConfig } from '../../../types/stagex';
import { getLogoColorFilter } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';

interface EslTrapezoidHeaderProps {
  branding: TournamentBranding;
  tournament: TournamentConfig;
  animate?: boolean;
  testId?: string;
}

/**
 * ESL Rio 2023 / TacAM downward-facing trapezoid tournament header anchored top-center.
 * Solid #030918 deep midnight cobalt with #FFE314 bottom accent edge and zero drop shadows.
 */
export function EslTrapezoidHeader({
  branding,
  tournament,
  animate = false,
  testId = 'esl-trapezoid-header',
}: EslTrapezoidHeaderProps) {
  const logoUrl = (branding.keyArtUrl || branding.organizerLogoUrl || '').trim();
  const logoFilter = getLogoColorFilter(
    branding.keyArtUrl ? branding.tournamentLogoColorMode : branding.organizerLogoColorMode,
  );
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  const tournamentName = (
    branding.tournamentTitle ||
    tournament.name ||
    'STAGEX CHAMPIONSHIP'
  )
    .trim()
    .toUpperCase();

  return (
    <header
      data-testid={testId}
      className={`relative z-20 flex w-full shrink-0 justify-center ${
        animate ? 'animate-champ-trapezoid' : ''
      }`}
    >
      {/* Downward-facing trapezoid frame (#FFE314 outer chamfer edge + #030918 inner fill) */}
      <div
        style={{
          clipPath: 'polygon(0 0, 100% 0, 92.5% 100%, 7.5% 100%)',
          backgroundColor: '#FFE314',
          boxShadow: 'none',
        }}
        className="w-[760px] pb-[4px]"
      >
        <div
          style={{
            clipPath: 'polygon(0 0, 100% 0, 92.7% 100%, 7.3% 100%)',
            backgroundColor: '#030918',
            boxShadow: 'none',
          }}
          className="flex h-[84px] w-full items-center justify-center gap-[20px] px-[84px]"
        >
          {logoUrl && !logoFailed ? (
            <img
              src={logoUrl}
              alt={tournamentName}
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              style={{
                height: '44px',
                width: 'auto',
                ...(logoFilter ? { filter: logoFilter } : {}),
              }}
              className="max-w-[140px] shrink-0 object-contain"
            />
          ) : (
            <div className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[5px] bg-[#FFE314] text-[#030918]">
              <Trophy className="h-[22px] w-[22px]" />
            </div>
          )}

          <SquareWarpText
            text={tournamentName}
            align="center"
            sidePaddingPx={4}
            testId={`${testId}-title`}
            containerClassName="min-w-0 max-w-[640px]"
            style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
            className="legend-trim text-[28px] font-bold uppercase leading-none tracking-[0.08em] text-[#FFFFFF]"
            innerClassName="optical-legend"
          />
        </div>
      </div>
    </header>
  );
}
