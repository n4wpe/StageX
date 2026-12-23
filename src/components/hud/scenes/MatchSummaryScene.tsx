import React from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import {
  MAP_DISPLAY_NAMES,
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
} from '../../../utils/defaultData';
import { resolveVetoStepPickerSlot } from '../../../utils/mapVetoLogic';
import {
  getSeriesWinsNeeded,
  normalizeMapKey,
  resolveForfeitSeriesScores,
  selectMapMvp,
} from '../../../utils/stagexLogic';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Match Summary Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

export function MatchSummaryScene() {
  const { hud, format } = useHudTranslation();
  const { matchConfig, hydratedTeamA, hydratedTeamB, live } = useStageX();

  const forfeitWinner = normalizeForfeitWinner(matchConfig.forfeitWinner);
  const forfeitLabel = normalizeForfeitLabel(matchConfig.forfeitLabel);
  const isForfeit = forfeitWinner !== null;
  const forfeitScores = resolveForfeitSeriesScores(matchConfig.seriesFormat, forfeitWinner) ?? {
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
  };

  const effectiveTeamASeriesScore = isForfeit
    ? forfeitScores.teamASeriesScore
    : hydratedTeamA.seriesScore;
  const effectiveTeamBSeriesScore = isForfeit
    ? forfeitScores.teamBSeriesScore
    : hydratedTeamB.seriesScore;

  const winsNeeded = getSeriesWinsNeeded(matchConfig.seriesFormat);
  const teamAWonSeries = isForfeit
    ? forfeitWinner === 'teamA'
    : effectiveTeamASeriesScore >= winsNeeded;
  const teamBWonSeries = isForfeit
    ? forfeitWinner === 'teamB'
    : effectiveTeamBSeriesScore >= winsNeeded;
  const isSeriesDecided = teamAWonSeries || teamBWonSeries;
  const seriesWinner = teamAWonSeries ? hydratedTeamA : teamBWonSeries ? hydratedTeamB : null;

  const teamALogoBg = resolveTeamLogoBgColor(hydratedTeamA.meta, '#0086F8');
  const teamBLogoBg = resolveTeamLogoBgColor(hydratedTeamB.meta, '#BF8008');

  const playedOrActiveMaps = matchConfig.vetoSteps.filter(
    (step) => step.action === 'PICK' || step.action === 'DECIDER',
  );

  const allPlayers = [...hydratedTeamA.players, ...hydratedTeamB.players];
  const seriesMvp = isForfeit ? null : selectMapMvp(allPlayers);
  const mvpIsTeamB = seriesMvp ? seriesMvp.teamSide === hydratedTeamB.side : teamBWonSeries;
  const mvpTeam = mvpIsTeamB ? hydratedTeamB : hydratedTeamA;
  const mvpLogoBg = mvpIsTeamB ? teamBLogoBg : teamALogoBg;

  const fallbackActiveMap = normalizeMapKey(
    live.map.name || matchConfig.currentMapName || 'de_mirage',
  );

  return (
    <IemArenaShell
      testId="scene-match-summary"
      verticalTitle={hud.scenes.matchSummary}
      verticalSubtitle={`${matchConfig.seriesFormat} SERIES`}
      railTestId="match-summary-right-rail"
    >
      <div className="stagex-match-summary-wrapper flex h-full w-full flex-col justify-between gap-6">
        {/* TOP SERIES HERO GLASS BANNER */}
        <section
          data-testid="match-summary-hero-banner"
          className="relative flex flex-col items-center gap-3.5 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-6 backdrop-blur-[6px]"
        >
          <div
            style={{ backgroundColor: teamALogoBg }}
            className="absolute left-0 top-0 h-[3px] w-1/2"
          />
          <div
            style={{ backgroundColor: teamBLogoBg }}
            className="absolute right-0 top-0 h-[3px] w-1/2"
          />

          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim text-[17px] font-bold uppercase tracking-[0.22em] text-[#FFEE00]"
          >
            {isForfeit && seriesWinner
              ? `${seriesWinner.meta.shortName} · ${forfeitLabel}`
              : isSeriesDecided && seriesWinner
              ? `${seriesWinner.meta.shortName} SERIES VICTORY`
              : `${matchConfig.seriesFormat} SERIES`}
          </span>

          <div className="grid w-full max-w-[1320px] grid-cols-[1fr_auto_1fr] items-center gap-8">
            {/* Team A Wing */}
            <div
              className={`flex min-w-0 items-center justify-end gap-5 text-right ${
                forfeitWinner === 'teamB' ? 'opacity-40 grayscale' : ''
              }`}
            >
              <div className="flex min-w-0 flex-1 flex-col items-end gap-1">
                <SquareWarpText
                  text={hydratedTeamA.meta.name}
                  align="right"
                  sidePaddingPx={4}
                  containerClassName="w-full"
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[44px] font-bold uppercase tracking-[0.03em] text-white"
                  innerClassName="optical-legend"
                />
                {forfeitWinner === 'teamB' && (
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[16px] font-bold uppercase tracking-[0.16em] text-white/55"
                  >
                    {hud.scenes.forfeited}
                  </span>
                )}
              </div>
              <div
                style={{ backgroundColor: teamALogoBg }}
                className="flex h-[82px] w-[82px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-2.5"
              >
                <TeamLogo
                  team={hydratedTeamA.meta}
                  size={56}
                  colorModeOverride={hydratedTeamA.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
            </div>

            {/* Center Series Score */}
            <div className="flex shrink-0 items-center gap-6 px-4 tabular-nums">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim text-[84px] font-bold leading-none ${
                  teamAWonSeries ? 'text-[#FFEE00]' : 'text-white'
                }`}
              >
                {effectiveTeamASeriesScore}
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[28px] font-bold uppercase tracking-[0.16em] text-white/35"
              >
                –
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim text-[84px] font-bold leading-none ${
                  teamBWonSeries ? 'text-[#FFEE00]' : 'text-white'
                }`}
              >
                {effectiveTeamBSeriesScore}
              </span>
            </div>

            {/* Team B Wing */}
            <div
              className={`flex min-w-0 items-center justify-start gap-5 text-left ${
                forfeitWinner === 'teamA' ? 'opacity-40 grayscale' : ''
              }`}
            >
              <div
                style={{ backgroundColor: teamBLogoBg }}
                className="flex h-[82px] w-[82px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-2.5"
              >
                <TeamLogo
                  team={hydratedTeamB.meta}
                  size={56}
                  colorModeOverride={hydratedTeamB.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <SquareWarpText
                  text={hydratedTeamB.meta.name}
                  align="left"
                  sidePaddingPx={4}
                  containerClassName="w-full"
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[44px] font-bold uppercase tracking-[0.03em] text-white"
                  innerClassName="optical-legend"
                />
                {forfeitWinner === 'teamA' && (
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[16px] font-bold uppercase tracking-[0.16em] text-white/55"
                  >
                    {hud.scenes.forfeited}
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* CENTER MAP BREAKDOWN GLASS ROW */}
        <section
          data-testid="match-summary-maps-panel"
          className="my-auto flex w-full flex-1 flex-col justify-center gap-4"
        >
          {isForfeit && seriesWinner ? (
            <div
              data-testid="match-summary-forfeit-cards"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, winsNeeded)}, minmax(0, 1fr))`,
              }}
              className="grid w-full gap-6"
            >
              {Array.from({ length: Math.max(1, winsNeeded) }).map((_, idx) => {
                const step = playedOrActiveMaps[idx];
                const normalizedStepMap = step ? normalizeMapKey(step.mapName) : '';
                const mapNameLabel = step
                  ? (MAP_DISPLAY_NAMES[normalizedStepMap] ?? step.mapName).toUpperCase()
                  : `MAP ${idx + 1}`;
                const winnerBg =
                  seriesWinner.meta.id === hydratedTeamB.meta.id ? teamBLogoBg : teamALogoBg;
                return (
                  <div
                    key={idx}
                    data-testid={`match-summary-forfeit-map-${idx}`}
                    className="relative flex flex-col items-center justify-center gap-5 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-6 py-8 text-center backdrop-blur-[6px]"
                  >
                    <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[16px] font-bold uppercase tracking-[0.16em] text-white/55"
                    >
                      {format(hud.scenes.mapNumber, { num: idx + 1 })}
                    </span>
                    <SquareWarpText
                      text={mapNameLabel}
                      align="center"
                      sidePaddingPx={4}
                      containerClassName="w-full"
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[44px] font-bold uppercase tracking-[0.04em] text-white"
                      innerClassName="optical-legend"
                    />
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[36px] font-bold uppercase leading-none tracking-[0.08em] text-[#FFEE00] tabular-nums"
                    >
                      W / FF
                    </span>
                    <div className="flex items-center gap-3">
                      <div
                        style={{ backgroundColor: winnerBg }}
                        className="flex h-[34px] w-[34px] items-center justify-center overflow-hidden rounded-[5px] p-1"
                      >
                        <TeamLogo
                          team={seriesWinner.meta}
                          size={24}
                          colorModeOverride={seriesWinner.meta.logoColorMode ?? 'ORIGINAL'}
                        />
                      </div>
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[19px] font-bold uppercase tracking-[0.1em] text-white"
                      >
                        {seriesWinner.meta.shortName}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : playedOrActiveMaps.length === 0 ? (
            <div className="flex w-full flex-col items-center justify-center overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 py-14 text-center backdrop-blur-[6px]">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="text-[72px] font-bold uppercase leading-none tracking-[0.05em] text-white"
              >
                {(MAP_DISPLAY_NAMES[fallbackActiveMap] ?? fallbackActiveMap).toUpperCase()}
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="mt-4 text-[56px] font-bold leading-none text-[#FFEE00] tabular-nums"
              >
                {hydratedTeamA.roundScore} : {hydratedTeamB.roundScore}
              </span>
            </div>
          ) : (
            <div
              style={{
                gridTemplateColumns: `repeat(${Math.min(5, playedOrActiveMaps.length)}, minmax(0, 1fr))`,
              }}
              className="grid w-full gap-5"
            >
              {playedOrActiveMaps.slice(0, 5).map((step, idx) => {
                const normalizedStepMap = normalizeMapKey(step.mapName);
                const mapDisplayName = (
                  MAP_DISPLAY_NAMES[normalizedStepMap] ?? step.mapName
                ).toUpperCase();
                const stepDefaultWinner = normalizeForfeitWinner(step.defaultWinner);
                const stepDefaultLabel = stepDefaultWinner
                  ? normalizeMapDefaultWinLabel(step.defaultWinLabel)
                  : null;
                const stepDefaultTeam =
                  stepDefaultWinner === 'teamA'
                    ? hydratedTeamA
                    : stepDefaultWinner === 'teamB'
                    ? hydratedTeamB
                    : null;
                const stepDefaultBg = stepDefaultTeam
                  ? stepDefaultWinner === 'teamB'
                    ? teamBLogoBg
                    : teamALogoBg
                  : '#050A16';

                const isCurrentLive =
                  !stepDefaultWinner &&
                  (step.status === 'LIVE' ||
                    normalizeMapKey(live.map.name) === normalizedStepMap);

                const pickerSlot = resolveVetoStepPickerSlot(step, {
                  teamAId: matchConfig.teamAId,
                  teamBId: matchConfig.teamBId,
                  teamAMeta: hydratedTeamA.meta,
                  teamBMeta: hydratedTeamB.meta,
                });
                const pickingTeam =
                  pickerSlot === 'TEAM_A'
                    ? hydratedTeamA
                    : pickerSlot === 'TEAM_B'
                    ? hydratedTeamB
                    : null;

                if (stepDefaultWinner && stepDefaultTeam) {
                  return (
                    <div
                      key={step.id || idx}
                      data-testid={`match-summary-map-card-${idx}`}
                      data-default-win="true"
                      className="relative flex flex-col items-center justify-between gap-5 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-6 py-7 text-center backdrop-blur-[6px]"
                    >
                      <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[14px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
                      >
                        {format(hud.scenes.mapNumber, { num: idx + 1 })} · {stepDefaultLabel}
                      </span>

                      <SquareWarpText
                        text={mapDisplayName}
                        align="center"
                        sidePaddingPx={4}
                        containerClassName="w-full"
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[42px] font-bold uppercase tracking-[0.04em] text-white"
                        innerClassName="optical-legend"
                      />

                      <span
                        data-testid={`match-summary-map-default-score-${idx}`}
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[36px] font-bold uppercase leading-none tracking-[0.08em] text-[#FFEE00] tabular-nums"
                      >
                        W / FF
                      </span>

                      <div className="flex min-h-[36px] items-center justify-center gap-2.5">
                        <div
                          style={{ backgroundColor: stepDefaultBg }}
                          className="flex h-[32px] w-[32px] items-center justify-center overflow-hidden rounded-[5px] p-1"
                        >
                          <TeamLogo
                            team={stepDefaultTeam.meta}
                            size={22}
                            colorModeOverride={stepDefaultTeam.meta.logoColorMode ?? 'ORIGINAL'}
                          />
                        </div>
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim text-[18px] font-bold uppercase tracking-[0.1em] text-white"
                        >
                          {stepDefaultTeam.meta.shortName}
                        </span>
                      </div>
                    </div>
                  );
                }

                const scoreA =
                  step.scoreA !== undefined
                    ? step.scoreA
                    : isCurrentLive
                    ? hydratedTeamA.roundScore
                    : null;
                const scoreB =
                  step.scoreB !== undefined
                    ? step.scoreB
                    : isCurrentLive
                    ? hydratedTeamB.roundScore
                    : null;
                const hasScore = scoreA !== null && scoreB !== null;
                const mapWinner = hasScore
                  ? scoreA > scoreB
                    ? hydratedTeamA
                    : scoreB > scoreA
                    ? hydratedTeamB
                    : null
                  : null;

                const pickedBg = pickingTeam
                  ? pickingTeam.meta.id === hydratedTeamB.meta.id
                    ? teamBLogoBg
                    : teamALogoBg
                  : '#050A16';
                const winnerBg = mapWinner
                  ? mapWinner.meta.id === hydratedTeamB.meta.id
                    ? teamBLogoBg
                    : teamALogoBg
                  : '#050A16';

                return (
                  <div
                    key={step.id || idx}
                    data-testid={`match-summary-map-card-${idx}`}
                    className="relative flex flex-col items-center justify-between gap-5 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-6 py-7 text-center backdrop-blur-[6px]"
                  >
                    <div
                      style={{
                        backgroundColor: mapWinner
                          ? winnerBg
                          : isCurrentLive
                          ? '#FFEE00'
                          : 'rgba(255,255,255,0.16)',
                      }}
                      className="absolute inset-x-0 top-0 h-[3px]"
                    />

                    <div className="flex items-center gap-2.5">
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[15px] font-bold uppercase tracking-[0.16em] text-white/60 tabular-nums"
                      >
                        {format(hud.scenes.mapNumber, { num: idx + 1 })} ·{' '}
                        {step.action === 'DECIDER' ? hud.scenes.decider : hud.scenes.pick}
                      </span>
                      {pickingTeam && (
                        <div
                          style={{ backgroundColor: pickedBg }}
                          className="flex h-[24px] w-[24px] items-center justify-center overflow-hidden rounded-[5px] p-1"
                        >
                          <TeamLogo
                            team={pickingTeam.meta}
                            size={16}
                            colorModeOverride={pickingTeam.meta.logoColorMode ?? 'ORIGINAL'}
                          />
                        </div>
                      )}
                    </div>

                    <SquareWarpText
                      text={mapDisplayName}
                      align="center"
                      sidePaddingPx={4}
                      containerClassName="w-full"
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[44px] font-bold uppercase tracking-[0.04em] text-white"
                      innerClassName="optical-legend"
                    />

                    {hasScore ? (
                      <div className="flex items-center gap-3 tabular-nums">
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className={`legend-trim text-[62px] font-bold leading-none ${
                            mapWinner === hydratedTeamA ? 'text-[#FFEE00]' : 'text-white/70'
                          }`}
                        >
                          {scoreA}
                        </span>
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim text-[32px] font-bold text-white/30"
                        >
                          :
                        </span>
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className={`legend-trim text-[62px] font-bold leading-none ${
                            mapWinner === hydratedTeamB ? 'text-[#FFEE00]' : 'text-white/70'
                          }`}
                        >
                          {scoreB}
                        </span>
                      </div>
                    ) : (
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[34px] font-bold uppercase tracking-[0.14em] text-white/30 tabular-nums"
                      >
                        — : —
                      </span>
                    )}

                    <div className="flex min-h-[36px] items-center justify-center gap-2.5">
                      {mapWinner ? (
                        <>
                          <div
                            style={{ backgroundColor: winnerBg }}
                            className="flex h-[32px] w-[32px] items-center justify-center overflow-hidden rounded-[5px] p-1"
                          >
                            <TeamLogo
                              team={mapWinner.meta}
                              size={22}
                              colorModeOverride={mapWinner.meta.logoColorMode ?? 'ORIGINAL'}
                            />
                          </div>
                          <span
                            style={{ fontFamily: LEGEND_FONT }}
                            className="legend-trim text-[19px] font-bold uppercase tracking-[0.1em] text-white"
                          >
                            {mapWinner.meta.shortName} WIN
                          </span>
                        </>
                      ) : (
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim text-[18px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
                        >
                          {isCurrentLive ? hud.scenes.live : hud.scenes.upcoming}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* BOTTOM SERIES MVP GLASS BAR */}
        <section
          data-testid="match-summary-mvp-footer"
          className="relative flex h-[168px] items-center justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 backdrop-blur-[6px]"
        >
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

          {seriesMvp ? (
            <>
              <div className="flex items-center gap-5">
                <div
                  style={{ backgroundColor: mvpLogoBg }}
                  className="flex h-[76px] w-[76px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-2.5"
                >
                  <TeamLogo
                    team={mvpTeam.meta}
                    size={52}
                    colorModeOverride={mvpTeam.meta.logoColorMode ?? 'ORIGINAL'}
                  />
                </div>
                <div className="flex flex-col items-start gap-1.5">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[16px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]"
                  >
                    SERIES MVP
                  </span>
                  <SquareWarpText
                    text={seriesMvp.alias}
                    align="left"
                    sidePaddingPx={4}
                    containerClassName="max-w-[500px] overflow-visible"
                    style={{
                      fontFamily: LEGEND_FONT,
                      lineHeight: 1.15,
                      overflow: 'visible',
                      textBoxTrim: 'none',
                    }}
                    className="text-[52px] font-bold uppercase tracking-[0.03em] text-white"
                    innerClassName="block leading-[1.15] overflow-visible"
                  />
                </div>
              </div>

              <div className="flex items-center divide-x divide-white/12 tabular-nums">
                <div className="flex flex-col items-center gap-2 px-10">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[15px] font-bold uppercase tracking-[0.18em] text-white/50"
                  >
                    K / D / A
                  </span>
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[46px] font-bold leading-none text-white"
                  >
                    {seriesMvp.kills}/{seriesMvp.deaths}/{seriesMvp.assists}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-2 px-10">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[15px] font-bold uppercase tracking-[0.18em] text-white/50"
                  >
                    ADR
                  </span>
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[46px] font-bold leading-none text-[#FFEE00]"
                  >
                    {Number(seriesMvp.adr ?? 0).toFixed(1)}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-2 pl-10">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[15px] font-bold uppercase tracking-[0.18em] text-white/50"
                  >
                    HS %
                  </span>
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[46px] font-bold leading-none text-white"
                  >
                    {seriesMvp.hsPercent}%
                  </span>
                </div>
              </div>
            </>
          ) : isForfeit && seriesWinner ? (
            <div
              data-testid="match-summary-forfeit-footer"
              className="flex w-full items-center justify-center gap-4"
            >
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[18px] font-bold uppercase tracking-[0.18em] text-[#FFEE00]"
              >
                {forfeitLabel}
              </span>
              <span className="text-white/25">·</span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[26px] font-bold uppercase tracking-[0.06em] text-white tabular-nums"
              >
                {seriesWinner.meta.name} ADVANCES ({effectiveTeamASeriesScore}–{effectiveTeamBSeriesScore})
              </span>
            </div>
          ) : (
            <div className="flex w-full items-center justify-center gap-4">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[18px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]"
              >
                SERIES MVP
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[28px] font-bold uppercase text-white/35"
              >
                —
              </span>
            </div>
          )}
        </section>
      </div>
    </IemArenaShell>
  );
}
