import React from 'react';
import { useStageX } from '../../context/StageXContext';
import { SquareWarpText, useUnifiedSquareWarpScale } from '../shared/SquareWarpText';
import { TacticalBladeWipe } from './TacticalBladeWipe';

export const TopLeftVetoBar: React.FC = () => {
  const { branding, tournament } = useStageX();
  const { unifiedScaleX, lineReporters } = useUnifiedSquareWarpScale(2);

  const tournamentTitle = (branding.tournamentTitle || tournament.name || '').trim();
  const stageSubtitle = (branding.stageSubtitle || '').trim();

  return (
    <TacticalBladeWipe
      direction="left-to-right"
      accentColor="#00D2FF"
      durationMs={800}
      className="h-[56px] w-[306px] rounded-[5px]"
    >
      <div
        data-testid="hud-top-left-header"
        data-active-mode="TOURNAMENT_BOX"
        className="pointer-events-none relative box-border h-[56px] w-[306px] select-none overflow-hidden rounded-[5px] border-0 bg-[#0B0E14]/95 shadow-none"
      >
        {/* Locked Tournament & Match Stage Title Box across all round phases */}
        <div
          data-testid="hud-tournament-stage-layer"
          className="flex h-full w-full flex-col justify-between"
        >
          {/* Top Row: Tournament Name */}
          <div className="flex h-[22px] w-full items-center justify-center border-0 px-0">
            <SquareWarpText
              text={tournamentTitle}
              align="center"
              availableWidthPx={306}
              sidePaddingPx={17.5}
              externalScaleX={unifiedScaleX}
              onScaleMeasure={lineReporters[0]}
              testId="hud-tournament-title-text"
              containerClassName="h-full w-full"
              className="text-center font-sans text-[11.5px] font-semibold uppercase leading-none tracking-[0.04em] text-slate-100"
              innerClassName="optical-center"
            />
          </div>

          {/* Bottom Row: Match Stage / Title */}
          <div className="flex h-[32px] w-full items-center justify-center px-0">
            <SquareWarpText
              text={stageSubtitle}
              align="center"
              availableWidthPx={306}
              sidePaddingPx={17.5}
              externalScaleX={unifiedScaleX}
              onScaleMeasure={lineReporters[1]}
              testId="hud-stage-subtitle-text"
              containerClassName="h-full w-full"
              className="text-center font-sans text-[14.5px] font-bold uppercase leading-[1.05] tracking-[0.03em] text-white"
              innerClassName="optical-center"
            />
          </div>
        </div>
      </div>
    </TacticalBladeWipe>
  );
};
