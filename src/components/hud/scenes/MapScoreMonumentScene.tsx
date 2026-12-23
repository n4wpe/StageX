import React from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import {
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
} from '../../../utils/defaultData';
import {
  getSeriesWinsNeeded,
  normalizeMapKey,
  resolveForfeitSeriesScores,
  resolveMapScreenshot,
} from '../../../utils/stagexLogic';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Halftime & Final Map Score Monument Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

const MAP_DISPLAY_NAMES: Record<string, string> = {
  de_mirage: 'MIRAGE',
  de_inferno: 'INFERNO',
  de_nuke: 'NUKE',
  de_ancient: 'ANCIENT',
  de_anubis: 'ANUBIS',
  de_dust2: 'DUST 2',
  de_vertigo: 'VERTIGO',
  de_overpass: 'OVERPASS',
  de_train: 'TRAIN',
  de_cache: 'CACHE',
};

function formatMonumentMapTitle(rawMapName: string): string {
  const key = normalizeMapKey(rawMapName);
  if (key && MAP_DISPLAY_NAMES[key]) return MAP_DISPLAY_NAMES[key];
  return (rawMapName || 'MIRAGE')
    .replace(/^workshop\/\d+\//i, '')
    .replace(/^(de_|cs_)/i, '')
    .replace(/_/g, ' ')
    .trim()
    .toUpperCase();
}

interface MapScoreMonumentSceneProps {
  mode: 'HALFTIME' | 'FINAL_MAP';
}

export function MapScoreMonumentScene({ mode }: MapScoreMonumentSceneProps) {
  const { hud, format } = useHudTranslation();
  const { normalizedHud, matchConfig, screenshotGameVersion } = useStageX();

  const teamA = normalizedHud.teamA;
  const teamB = normalizedHud.teamB;

  const rawMapName = normalizedHud.map.name || matchConfig.currentMapName || 'de_inferno';
  const mapTitle = formatMonumentMapTitle(rawMapName);

  const pickedMaps = matchConfig.vetoSteps.filter(
    (s) => s.action === 'PICK' || s.action === 'DECIDER',
  );
  const liveMapIndex = pickedMaps.findIndex((s) => s.status === 'LIVE');
  const completedMapsCount = pickedMaps.filter((s) => s.status === 'COMPLETED').length;
  const seriesCompletedCount =
    (matchConfig.teamASeriesScore || 0) + (matchConfig.teamBSeriesScore || 0);

  const mapNumber =
    liveMapIndex >= 0
      ? liveMapIndex + 1
      : mode === 'FINAL_MAP'
      ? Math.max(1, completedMapsCount || seriesCompletedCount || 1)
      : Math.max(1, completedMapsCount + 1);

  const isHalftime = mode === 'HALFTIME';
  const forfeitWinner = normalizeForfeitWinner(matchConfig.forfeitWinner);
  const forfeitLabel = normalizeForfeitLabel(matchConfig.forfeitLabel);
  const isForfeitFinal = !isHalftime && forfeitWinner !== null;

  const eyebrowText = isHalftime ? 'HALFTIME' : 'FINAL SCORE';

  const teamALogoBg = resolveTeamLogoBgColor(teamA.meta, '#0086F8');
  const teamBLogoBg = resolveTeamLogoBgColor(teamB.meta, '#BF8008');

  if (isForfeitFinal && forfeitWinner) {
    const forfeitScores = resolveForfeitSeriesScores(matchConfig.seriesFormat, forfeitWinner) ?? {
      teamASeriesScore: 0,
      teamBSeriesScore: 0,
    };
    const winsNeeded = getSeriesWinsNeeded(matchConfig.seriesFormat);
    const winnerTeam = forfeitWinner === 'teamB' ? teamB : teamA;
    const winnerLogoBg = forfeitWinner === 'teamB' ? teamBLogoBg : teamALogoBg;

    const walkoverCards = Array.from({ length: Math.max(1, winsNeeded) }, (_, idx) => {
      const picked = pickedMaps[idx];
      const mapNumLabel = format(hud.scenes.mapNumber, { num: idx + 1 });
      return {
        index: idx + 1,
        mapTitle: picked ? formatMonumentMapTitle(picked.mapName) : mapNumLabel,
        tag: picked
          ? picked.action === 'DECIDER'
            ? hud.scenes.decider
            : mapNumLabel
          : mapNumLabel,
      };
    });

    return (
      <IemArenaShell
        testId="scene-final-map-score"
        hideVerticalLockup
        dataAttrs={{
          'data-score-monument-mode': mode,
          'data-forfeit-active': 'true',
        }}
        railTestId="monument-right-identity-strip"
      >
        <div
          data-testid="final-map-forfeit-layout"
          className="flex h-full w-full flex-col items-center justify-center gap-12 px-[64px] py-[48px]"
        >
          {/* Unified Obsidian Glass Series Bar */}
          <div
            data-testid="monument-series-bar"
            className="relative flex w-full max-w-[1220px] shrink-0 items-center justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-10 py-6 backdrop-blur-[6px]"
          >
            <div
              style={{ backgroundColor: teamALogoBg }}
              className="absolute left-0 top-0 h-[3px] w-1/2"
            />
            <div
              style={{ backgroundColor: teamBLogoBg }}
              className="absolute right-0 top-0 h-[3px] w-1/2"
            />

            <div className="flex items-center gap-7">
              <div
                data-testid="monument-team-a-crest"
                style={{
                  width: '132px',
                  height: '132px',
                  backgroundColor: teamALogoBg,
                  opacity: forfeitWinner === 'teamB' ? 0.35 : 1,
                  filter: forfeitWinner === 'teamB' ? 'grayscale(100%)' : 'none',
                }}
                className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
              >
                <TeamLogo
                  team={teamA.meta}
                  size={92}
                  colorModeOverride={teamA.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>

              <div
                data-testid="monument-team-a-series-box"
                style={{
                  width: '88px',
                  height: '88px',
                  backgroundColor: forfeitWinner === 'teamA' ? '#FFEE00' : 'rgba(255,255,255,0.06)',
                }}
                className="flex shrink-0 items-center justify-center rounded-[5px] border border-white/12"
              >
                <span
                  data-testid="monument-team-a-series-score"
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim text-[54px] font-bold leading-none tabular-nums ${
                    forfeitWinner === 'teamA' ? 'text-[#05070B]' : 'text-white/40'
                  }`}
                >
                  {forfeitScores.teamASeriesScore}
                </span>
              </div>
            </div>

            <span
              data-testid="monument-series-vs"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[76px] font-bold uppercase leading-none tracking-[0.06em] text-[#FFEE00]"
            >
              VS
            </span>

            <div className="flex items-center gap-7">
              <div
                data-testid="monument-team-b-series-box"
                style={{
                  width: '88px',
                  height: '88px',
                  backgroundColor: forfeitWinner === 'teamB' ? '#FFEE00' : 'rgba(255,255,255,0.06)',
                }}
                className="flex shrink-0 items-center justify-center rounded-[5px] border border-white/12"
              >
                <span
                  data-testid="monument-team-b-series-score"
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim text-[54px] font-bold leading-none tabular-nums ${
                    forfeitWinner === 'teamB' ? 'text-[#05070B]' : 'text-white/40'
                  }`}
                >
                  {forfeitScores.teamBSeriesScore}
                </span>
              </div>

              <div
                data-testid="monument-team-b-crest"
                style={{
                  width: '132px',
                  height: '132px',
                  backgroundColor: teamBLogoBg,
                  opacity: forfeitWinner === 'teamA' ? 0.35 : 1,
                  filter: forfeitWinner === 'teamA' ? 'grayscale(100%)' : 'none',
                }}
                className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
              >
                <TeamLogo
                  team={teamB.meta}
                  size={92}
                  colorModeOverride={teamB.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
            </div>
          </div>

          {/* Center Forfeit Status + Winner */}
          <div className="flex flex-col items-center gap-4 text-center">
            <span
              data-testid="final-map-forfeit-status-header"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[28px] font-bold uppercase leading-none tracking-[0.22em] text-[#FFEE00]"
            >
              {forfeitLabel}
            </span>
            <SquareWarpText
              text={`${winnerTeam.meta.name} VICTORY`}
              align="center"
              availableWidthPx={1220}
              sidePaddingPx={4}
              testId="final-map-forfeit-winner-name"
              containerClassName="w-full"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[74px] font-bold uppercase tracking-[0.03em] text-white"
              innerClassName="optical-legend"
            />
          </div>

          {/* Walkover Map Cards */}
          <div
            data-testid="final-map-forfeit-cards"
            style={{
              gridTemplateColumns: `repeat(${walkoverCards.length}, minmax(0, 1fr))`,
            }}
            className="grid w-full max-w-[1220px] gap-6"
          >
            {walkoverCards.map((card) => (
              <div
                key={card.index}
                data-testid={`final-map-walkover-card-${card.index - 1}`}
                className="relative flex items-center justify-between gap-5 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-7 py-6 backdrop-blur-[6px]"
              >
                <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

                <div className="flex min-w-0 items-center gap-5">
                  <div
                    style={{ backgroundColor: winnerLogoBg }}
                    className="flex h-[58px] w-[58px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-2"
                  >
                    <TeamLogo
                      team={winnerTeam.meta}
                      size={40}
                      colorModeOverride={winnerTeam.meta.logoColorMode ?? 'ORIGINAL'}
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[14px] font-bold uppercase leading-none tracking-[0.16em] text-white/55"
                    >
                      {card.tag}
                    </span>
                    <SquareWarpText
                      text={card.mapTitle}
                      align="left"
                      sidePaddingPx={0}
                      containerClassName="w-full"
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[30px] font-bold uppercase leading-none tracking-[0.04em] text-white"
                    />
                  </div>
                </div>

                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim shrink-0 text-[28px] font-bold uppercase leading-none tracking-[0.08em] text-[#FFEE00] tabular-nums"
                >
                  W / FF
                </span>
              </div>
            ))}
          </div>
        </div>
      </IemArenaShell>
    );
  }

  const normalizedCurrentMap = normalizeMapKey(rawMapName);
  const matchedActiveStep =
    pickedMaps.find((s) => normalizeMapKey(s.mapName) === normalizedCurrentMap) ??
    (liveMapIndex >= 0 ? pickedMaps[liveMapIndex] : pickedMaps[pickedMaps.length - 1]) ??
    null;
  const activeStepDefaultWinner =
    !isHalftime && matchedActiveStep
      ? normalizeForfeitWinner(matchedActiveStep.defaultWinner)
      : null;
  const activeStepDefaultLabel = activeStepDefaultWinner
    ? normalizeMapDefaultWinLabel(matchedActiveStep?.defaultWinLabel)
    : null;
  const hasAnySingleMapDefaultWin =
    !isHalftime && pickedMaps.some((s) => normalizeForfeitWinner(s.defaultWinner) !== null);

  if (activeStepDefaultWinner && matchedActiveStep) {
    const singleWinnerTeam = activeStepDefaultWinner === 'teamB' ? teamB : teamA;
    const singleWinnerBg = activeStepDefaultWinner === 'teamB' ? teamBLogoBg : teamALogoBg;
    const singleMapArt = resolveMapScreenshot(matchedActiveStep.mapName, screenshotGameVersion);
    const activeIdx = pickedMaps.findIndex((s) => s.id === matchedActiveStep.id);
    const activeMapNum = activeIdx >= 0 ? activeIdx + 1 : mapNumber;

    return (
      <IemArenaShell
        testId="scene-final-map-score"
        hideVerticalLockup
        dataAttrs={{
          'data-score-monument-mode': mode,
          'data-single-map-default-win': 'true',
        }}
        railTestId="monument-right-identity-strip"
      >
        <div className="flex h-full w-full flex-col items-center justify-center gap-12 px-[64px] py-[48px]">
          {/* Series Bar */}
          <div
            data-testid="monument-series-bar"
            className="relative flex w-full max-w-[1220px] shrink-0 items-center justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-10 py-6 backdrop-blur-[6px]"
          >
            <div
              style={{ backgroundColor: teamALogoBg }}
              className="absolute left-0 top-0 h-[3px] w-1/2"
            />
            <div
              style={{ backgroundColor: teamBLogoBg }}
              className="absolute right-0 top-0 h-[3px] w-1/2"
            />

            <div className="flex items-center gap-7">
              <div
                data-testid="monument-team-a-crest"
                style={{ width: '132px', height: '132px', backgroundColor: teamALogoBg }}
                className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
              >
                <TeamLogo
                  team={teamA.meta}
                  size={92}
                  colorModeOverride={teamA.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
              <div
                data-testid="monument-team-a-series-box"
                className="flex h-[88px] w-[88px] shrink-0 items-center justify-center rounded-[5px] bg-[#FFEE00]"
              >
                <span
                  data-testid="monument-team-a-series-score"
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[54px] font-bold leading-none text-[#05070B] tabular-nums"
                >
                  {teamA.seriesScore}
                </span>
              </div>
            </div>

            <span
              data-testid="monument-series-vs"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[76px] font-bold uppercase leading-none tracking-[0.06em] text-[#FFEE00]"
            >
              VS
            </span>

            <div className="flex items-center gap-7">
              <div
                data-testid="monument-team-b-series-box"
                className="flex h-[88px] w-[88px] shrink-0 items-center justify-center rounded-[5px] bg-[#FFEE00]"
              >
                <span
                  data-testid="monument-team-b-series-score"
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[54px] font-bold leading-none text-[#05070B] tabular-nums"
                >
                  {teamB.seriesScore}
                </span>
              </div>
              <div
                data-testid="monument-team-b-crest"
                style={{ width: '132px', height: '132px', backgroundColor: teamBLogoBg }}
                className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
              >
                <TeamLogo
                  team={teamB.meta}
                  size={92}
                  colorModeOverride={teamB.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
            </div>
          </div>

          {/* Single-Map Default Win Glass Card */}
          <div
            data-testid="final-map-single-default-win-card"
            className="relative flex w-full max-w-[1220px] items-stretch overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px]"
          >
            <div className="absolute inset-x-0 top-0 z-10 h-[4px] bg-[#FFEE00]" />

            {singleMapArt && (
              <div className="relative w-[340px] shrink-0 overflow-hidden bg-[#050A16]">
                <img
                  src={singleMapArt}
                  alt={mapTitle}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover opacity-80"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-r from-[#050A16]/25 to-[#050A16]/90"
                />
                <div className="absolute inset-0 flex flex-col justify-end p-7">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[16px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
                  >
                    {format(hud.scenes.mapNumber, { num: activeMapNum })}
                  </span>
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim mt-2 text-[40px] font-bold uppercase leading-none tracking-[0.04em] text-white"
                  >
                    {mapTitle}
                  </span>
                </div>
              </div>
            )}

            <div className="flex min-w-0 flex-1 items-center justify-between gap-8 px-11 py-10">
              <div className="flex min-w-0 items-center gap-6">
                <div
                  style={{ backgroundColor: singleWinnerBg }}
                  className="flex h-[112px] w-[112px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-3"
                >
                  <TeamLogo
                    team={singleWinnerTeam.meta}
                    size={78}
                    colorModeOverride={singleWinnerTeam.meta.logoColorMode ?? 'ORIGINAL'}
                  />
                </div>
                <div className="flex min-w-0 flex-col gap-2.5">
                  <span
                    data-testid="final-map-single-default-win-badge"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[20px] font-bold uppercase leading-none tracking-[0.18em] text-[#FFEE00]"
                  >
                    {activeStepDefaultLabel}
                  </span>
                  <SquareWarpText
                    text={singleWinnerTeam.meta.name}
                    align="left"
                    availableWidthPx={480}
                    sidePaddingPx={4}
                    containerClassName="w-full"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[52px] font-bold uppercase tracking-[0.03em] text-white"
                    innerClassName="optical-legend"
                  />
                </div>
              </div>

              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim shrink-0 text-[48px] font-bold uppercase leading-none tracking-[0.06em] text-[#FFEE00] tabular-nums"
              >
                W / FF
              </span>
            </div>
          </div>
        </div>
      </IemArenaShell>
    );
  }

  const teamALeading = teamA.roundScore > teamB.roundScore;
  const teamBLeading = teamB.roundScore > teamA.roundScore;

  return (
    <IemArenaShell
      testId={isHalftime ? 'scene-halftime-score' : 'scene-final-map-score'}
      hideVerticalLockup
      dataAttrs={{ 'data-score-monument-mode': mode }}
      railTestId="monument-right-identity-strip"
    >
      <div
        className={`flex h-full w-full flex-col items-center justify-center px-[64px] py-[48px] ${
          hasAnySingleMapDefaultWin ? 'gap-10' : 'gap-14'
        }`}
      >
        {/* TOP SERIES IDENTITY GLASS BAR */}
        <div
          data-testid="monument-series-bar"
          className="relative grid w-full max-w-[1380px] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-8 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-10 py-6 backdrop-blur-[6px]"
        >
          <div
            style={{ backgroundColor: teamALogoBg }}
            className="absolute left-0 top-0 h-[4px] w-1/2"
          />
          <div
            style={{ backgroundColor: teamBLogoBg }}
            className="absolute right-0 top-0 h-[4px] w-1/2"
          />

          {/* Team A Wing */}
          <div className="flex min-w-0 items-center justify-end gap-7">
            <SquareWarpText
              text={teamA.meta.name}
              align="right"
              availableWidthPx={340}
              sidePaddingPx={2}
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[44px] font-bold uppercase tracking-[0.02em] text-white"
              innerClassName="optical-legend"
            />
            <div
              data-testid="monument-team-a-crest"
              style={{ width: '112px', height: '112px', backgroundColor: teamALogoBg }}
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
            >
              <TeamLogo
                team={teamA.meta}
                size={76}
                colorModeOverride={teamA.meta.logoColorMode ?? 'ORIGINAL'}
              />
            </div>
            <div
              data-testid="monument-team-a-series-box"
              className="flex h-[82px] w-[82px] shrink-0 items-center justify-center rounded-[5px] bg-[#FFEE00]"
            >
              <span
                data-testid="monument-team-a-series-score"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[52px] font-bold leading-none text-[#05070B] tabular-nums"
              >
                {teamA.seriesScore}
              </span>
            </div>
          </div>

          {/* Center VS */}
          <span
            data-testid="monument-series-vs"
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim px-4 text-[68px] font-bold uppercase leading-none tracking-[0.06em] text-[#FFEE00]"
          >
            VS
          </span>

          {/* Team B Wing */}
          <div className="flex min-w-0 items-center justify-start gap-7">
            <div
              data-testid="monument-team-b-series-box"
              className="flex h-[82px] w-[82px] shrink-0 items-center justify-center rounded-[5px] bg-[#FFEE00]"
            >
              <span
                data-testid="monument-team-b-series-score"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[52px] font-bold leading-none text-[#05070B] tabular-nums"
              >
                {teamB.seriesScore}
              </span>
            </div>
            <div
              data-testid="monument-team-b-crest"
              style={{ width: '112px', height: '112px', backgroundColor: teamBLogoBg }}
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
            >
              <TeamLogo
                team={teamB.meta}
                size={76}
                colorModeOverride={teamB.meta.logoColorMode ?? 'ORIGINAL'}
              />
            </div>
            <SquareWarpText
              text={teamB.meta.name}
              align="left"
              availableWidthPx={340}
              sidePaddingPx={2}
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[44px] font-bold uppercase tracking-[0.02em] text-white"
              innerClassName="optical-legend"
            />
          </div>
        </div>

        {/* MONUMENTAL ROUND SCORE STAGE */}
        <div
          data-testid="monument-score-row"
          className="grid w-full max-w-[1380px] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-14"
        >
          <div className="flex items-center justify-end">
            <span
              data-testid="monument-team-a-round-score"
              style={{
                fontFamily: LEGEND_FONT,
                fontSize: '360px',
                textShadow: '0 8px 36px rgba(0, 0, 0, 0.55)',
              }}
              className={`legend-trim inline-flex items-center justify-end font-bold leading-none tracking-[-0.03em] tabular-nums ${
                teamALeading ? 'text-[#FFEE00]' : 'text-white'
              }`}
            >
              {teamA.roundScore}
            </span>
          </div>

          <div
            data-testid="monument-map-header"
            className="flex min-w-[300px] max-w-[440px] flex-col items-center justify-center gap-4 border-y border-white/15 py-8 text-center"
          >
            <span
              data-testid="monument-status-eyebrow"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim whitespace-nowrap text-[28px] font-bold uppercase leading-none tracking-[0.22em] text-[#FFEE00]"
            >
              {eyebrowText}
            </span>

            <SquareWarpText
              text={mapTitle}
              align="center"
              availableWidthPx={440}
              sidePaddingPx={0}
              testId="monument-map-name"
              containerClassName="w-full"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[84px] font-bold uppercase leading-none tracking-[0.04em] text-white"
              innerClassName="optical-legend"
            />
          </div>

          <div className="flex items-center justify-start">
            <span
              data-testid="monument-team-b-round-score"
              style={{
                fontFamily: LEGEND_FONT,
                fontSize: '360px',
                textShadow: '0 8px 36px rgba(0, 0, 0, 0.55)',
              }}
              className={`legend-trim inline-flex items-center justify-start font-bold leading-none tracking-[-0.03em] tabular-nums ${
                teamBLeading ? 'text-[#FFEE00]' : 'text-white'
              }`}
            >
              {teamB.roundScore}
            </span>
          </div>
        </div>

        {/* Mixed Series Strip (only when series mixes Default-Win maps with Played maps) */}
        {hasAnySingleMapDefaultWin && pickedMaps.length > 1 && (
          <div
            data-testid="final-map-series-strip"
            style={{
              gridTemplateColumns: `repeat(${Math.min(5, pickedMaps.length)}, minmax(0, 1fr))`,
            }}
            className="grid w-full max-w-[1380px] shrink-0 gap-4"
          >
            {pickedMaps.slice(0, 5).map((step, idx) => {
              const stepDefaultWinner = normalizeForfeitWinner(step.defaultWinner);
              const stepDefaultLabel = stepDefaultWinner
                ? normalizeMapDefaultWinLabel(step.defaultWinLabel)
                : null;
              const stepDefaultTeam =
                stepDefaultWinner === 'teamA'
                  ? teamA
                  : stepDefaultWinner === 'teamB'
                  ? teamB
                  : null;
              const stepTitle = formatMonumentMapTitle(step.mapName);
              const isThisActive = normalizeMapKey(step.mapName) === normalizedCurrentMap;
              const sA = step.scoreA !== undefined ? step.scoreA : isThisActive ? teamA.roundScore : null;
              const sB = step.scoreB !== undefined ? step.scoreB : isThisActive ? teamB.roundScore : null;

              return (
                <div
                  key={step.id || idx}
                  data-testid={`final-map-series-strip-card-${idx}`}
                  className="relative flex items-center justify-between gap-3 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-4 py-3.5 backdrop-blur-[6px]"
                >
                  <div
                    className={`absolute inset-x-0 top-0 h-[3px] ${
                      stepDefaultWinner
                        ? 'bg-[#FFEE00]'
                        : isThisActive
                        ? 'bg-white'
                        : 'bg-white/20'
                    }`}
                  />
                  <div className="min-w-0">
                    <div
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[12px] font-bold uppercase tracking-[0.14em] text-white/55"
                    >
                      {format(hud.scenes.mapNumber, { num: idx + 1 })}
                      {stepDefaultLabel ? ` · ${stepDefaultLabel}` : ''}
                    </div>
                    <SquareWarpText
                      text={stepTitle}
                      align="left"
                      sidePaddingPx={0}
                      containerClassName="mt-1 w-full"
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[22px] font-bold uppercase text-white"
                    />
                  </div>
                  {stepDefaultWinner && stepDefaultTeam ? (
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim shrink-0 text-[16px] font-bold uppercase text-[#FFEE00] tabular-nums"
                    >
                      {stepDefaultTeam.meta.shortName} · W / FF
                    </span>
                  ) : sA !== null && sB !== null ? (
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim shrink-0 text-[22px] font-bold text-[#FFEE00] tabular-nums"
                    >
                      {sA} – {sB}
                    </span>
                  ) : (
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim shrink-0 text-[15px] font-bold uppercase text-white/35"
                    >
                      {hud.scenes.upcoming}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </IemArenaShell>
  );
}
