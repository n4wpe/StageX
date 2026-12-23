import React from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import {
  MAP_DISPLAY_NAMES,
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
} from '../../../utils/defaultData';
import {
  getSeriesWinsNeeded,
  normalizeMapKey,
  resolveForfeitSeriesScores,
  resolveMapScreenshot,
  selectMapMvp,
} from '../../../utils/stagexLogic';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Post-Match MVP & Dual Scoreboard Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

export function PostMatchScene() {
  const { hud, format } = useHudTranslation();
  const { matchConfig, hydratedTeamA, hydratedTeamB, screenshotGameVersion } = useStageX();

  const forfeitWinner = normalizeForfeitWinner(matchConfig.forfeitWinner);
  const forfeitLabel = normalizeForfeitLabel(matchConfig.forfeitLabel);

  const teamALogoBg = resolveTeamLogoBgColor(hydratedTeamA.meta, '#0086F8');
  const teamBLogoBg = resolveTeamLogoBgColor(hydratedTeamB.meta, '#BF8008');

  if (forfeitWinner) {
    const forfeitScores = resolveForfeitSeriesScores(matchConfig.seriesFormat, forfeitWinner) ?? {
      teamASeriesScore: 0,
      teamBSeriesScore: 0,
    };
    const winsNeeded = getSeriesWinsNeeded(matchConfig.seriesFormat);
    const winnerTeam = forfeitWinner === 'teamB' ? hydratedTeamB : hydratedTeamA;
    const loserTeam = forfeitWinner === 'teamB' ? hydratedTeamA : hydratedTeamB;
    const winnerBg = forfeitWinner === 'teamB' ? teamBLogoBg : teamALogoBg;
    const loserBg = forfeitWinner === 'teamB' ? teamALogoBg : teamBLogoBg;

    return (
      <IemArenaShell
        testId="scene-post-match-mvp"
        verticalTitle={hud.scenes.postMatch}
        verticalSubtitle={`${forfeitLabel} · ${matchConfig.seriesFormat}`}
        railTestId="post-match-right-rail"
      >
        <div
          data-testid="post-match-forfeit-layout"
          className="flex h-full w-full flex-col items-center justify-center gap-10"
        >
          <section className="relative flex w-full max-w-[1180px] items-center gap-10 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 p-9 backdrop-blur-[6px]">
            <div
              style={{ backgroundColor: winnerBg }}
              className="absolute inset-x-0 top-0 h-[4px]"
            />

            <div
              style={{ backgroundColor: winnerBg }}
              className="flex h-[168px] w-[168px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-5"
            >
              <TeamLogo
                team={winnerTeam.meta}
                size={116}
                colorModeOverride={winnerTeam.meta.logoColorMode ?? 'ORIGINAL'}
              />
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-start gap-3.5">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[20px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]"
              >
                {forfeitLabel}
              </span>
              <SquareWarpText
                text={`${winnerTeam.meta.name} VICTORY`}
                align="left"
                availableWidthPx={840}
                sidePaddingPx={4}
                containerClassName="w-full"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[62px] font-bold uppercase tracking-[0.03em] text-white"
                innerClassName="optical-legend"
              />
              <div className="flex items-center gap-5 tabular-nums">
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[32px] font-bold uppercase tracking-[0.08em] text-[#FFEE00]"
                >
                  {forfeitScores.teamASeriesScore} – {forfeitScores.teamBSeriesScore}
                </span>
                <span className="h-[20px] w-[1px] bg-white/20" />
                <div className="flex items-center gap-3 opacity-55">
                  <div
                    style={{ backgroundColor: loserBg, filter: 'grayscale(100%)' }}
                    className="flex h-[32px] w-[32px] items-center justify-center overflow-hidden rounded-[5px] p-1"
                  >
                    <TeamLogo
                      team={loserTeam.meta}
                      size={22}
                      colorModeOverride={loserTeam.meta.logoColorMode ?? 'ORIGINAL'}
                    />
                  </div>
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[20px] font-bold uppercase tracking-[0.12em] text-white/70 line-through"
                  >
                    {loserTeam.meta.shortName} {hud.scenes.forfeited}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <div
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, winsNeeded)}, minmax(0, 1fr))`,
            }}
            className="grid w-full max-w-[1180px] gap-6"
          >
            {Array.from({ length: Math.max(1, winsNeeded) }).map((_, idx) => (
              <div
                key={idx}
                className="relative flex items-center justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-7 py-5 backdrop-blur-[6px]"
              >
                <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />
                <div className="flex flex-col gap-1.5">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[14px] font-bold uppercase tracking-[0.16em] text-white/55"
                  >
                    {format(hud.scenes.mapNumber, { num: idx + 1 })}
                  </span>
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[26px] font-bold uppercase tracking-[0.06em] text-white"
                  >
                    {winnerTeam.meta.shortName}
                  </span>
                </div>
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[26px] font-bold uppercase text-[#FFEE00] tabular-nums"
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

  const activeMapKey = normalizeMapKey(matchConfig.currentMapName);
  const activeVetoStep = matchConfig.vetoSteps.find(
    (s) =>
      (s.action === 'PICK' || s.action === 'DECIDER') &&
      normalizeMapKey(s.mapName) === activeMapKey,
  );
  const singleMapDefaultWinner = activeVetoStep
    ? normalizeForfeitWinner(activeVetoStep.defaultWinner)
    : null;
  const singleMapDefaultLabel = singleMapDefaultWinner
    ? normalizeMapDefaultWinLabel(activeVetoStep?.defaultWinLabel)
    : null;

  const mapLabel = (
    MAP_DISPLAY_NAMES[activeMapKey] ??
    MAP_DISPLAY_NAMES[matchConfig.currentMapName] ??
    matchConfig.currentMapName
  ).toUpperCase();

  if (singleMapDefaultWinner && activeVetoStep) {
    const singleWinnerTeam =
      singleMapDefaultWinner === 'teamB' ? hydratedTeamB : hydratedTeamA;
    const singleWinnerBg =
      singleMapDefaultWinner === 'teamB' ? teamBLogoBg : teamALogoBg;
    const mapArt = resolveMapScreenshot(activeVetoStep.mapName, screenshotGameVersion);

    return (
      <IemArenaShell
        testId="scene-post-match-mvp"
        verticalTitle={hud.scenes.postMatch}
        verticalSubtitle={`${mapLabel} · ${singleMapDefaultLabel}`}
        railTestId="post-match-right-rail"
      >
        <div
          data-testid="post-match-single-map-default-win"
          className="flex h-full w-full flex-col items-center justify-center gap-10"
        >
          <div className="relative flex w-full max-w-[1220px] items-stretch overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px]">
            <div className="absolute inset-x-0 top-0 z-10 h-[4px] bg-[#FFEE00]" />

            {mapArt && (
              <div className="relative w-[360px] shrink-0 overflow-hidden bg-[#050A16]">
                <img
                  src={mapArt}
                  alt={mapLabel}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover opacity-80"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-r from-[#050A16]/20 to-[#050A16]/90"
                />
                <div className="absolute inset-0 flex flex-col justify-end p-7">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[15px] font-bold uppercase tracking-[0.18em] text-[#FFEE00]"
                  >
                    {singleMapDefaultLabel}
                  </span>
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim mt-2 text-[42px] font-bold uppercase leading-none text-white"
                  >
                    {mapLabel}
                  </span>
                </div>
              </div>
            )}

            <div className="flex min-w-0 flex-1 items-center justify-between gap-8 px-11 py-10">
              <div className="flex min-w-0 items-center gap-7">
                <div
                  style={{ backgroundColor: singleWinnerBg }}
                  className="flex h-[128px] w-[128px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-3.5"
                >
                  <TeamLogo
                    team={singleWinnerTeam.meta}
                    size={90}
                    colorModeOverride={singleWinnerTeam.meta.logoColorMode ?? 'ORIGINAL'}
                  />
                </div>
                <div className="flex min-w-0 flex-col gap-3">
                  <SquareWarpText
                    text={`${singleWinnerTeam.meta.name} WINS ${mapLabel}`}
                    align="left"
                    availableWidthPx={520}
                    sidePaddingPx={4}
                    containerClassName="w-full"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[46px] font-bold uppercase tracking-[0.03em] text-white"
                    innerClassName="optical-legend"
                  />
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[22px] font-bold uppercase tracking-[0.14em] text-[#FFEE00] tabular-nums"
                  >
                    SERIES {hydratedTeamA.seriesScore} – {hydratedTeamB.seriesScore}
                  </span>
                </div>
              </div>

              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim shrink-0 text-[46px] font-bold uppercase leading-none text-[#FFEE00] tabular-nums"
              >
                W / FF
              </span>
            </div>
          </div>
        </div>
      </IemArenaShell>
    );
  }

  const allPlayers = [...hydratedTeamA.players, ...hydratedTeamB.players];
  const mvp = selectMapMvp(allPlayers);
  const teamAHasWon = hydratedTeamA.roundScore >= hydratedTeamB.roundScore;
  const winner = teamAHasWon ? hydratedTeamA : hydratedTeamB;

  const mvpIsTeamB = mvp ? mvp.teamSide === hydratedTeamB.side : !teamAHasWon;
  const mvpTeam = mvpIsTeamB ? hydratedTeamB : hydratedTeamA;
  const mvpLogoBg = mvpIsTeamB ? teamBLogoBg : teamALogoBg;

  const teamColumns = [
    {
      teamView: hydratedTeamA,
      logoBg: teamALogoBg,
      testId: 'post-match-team-a-column',
    },
    {
      teamView: hydratedTeamB,
      logoBg: teamBLogoBg,
      testId: 'post-match-team-b-column',
    },
  ];

  return (
    <IemArenaShell
      testId="scene-post-match-mvp"
      verticalTitle={hud.scenes.postMatch}
      verticalSubtitle={mapLabel}
      railTestId="post-match-right-rail"
    >
      <div className="stagex-post-match-mvp-wrapper flex h-full w-full flex-col justify-between gap-6">
        {/* TOP GLASS RESULT HEADER */}
        <header
          data-testid="post-match-header-banner"
          className="relative flex items-center justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-5 backdrop-blur-[6px]"
        >
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

          <div className="flex min-w-0 flex-1 flex-col gap-2 pr-6">
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[18px] font-bold uppercase tracking-[0.16em] text-[#FFEE00] tabular-nums"
            >
              SERIES {hydratedTeamA.seriesScore} – {hydratedTeamB.seriesScore}
            </span>
            <SquareWarpText
              text={`${winner.meta.name} VICTORY`}
              align="left"
              sidePaddingPx={4}
              containerClassName="w-full"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[50px] font-bold uppercase tracking-[0.03em] text-white"
              innerClassName="optical-legend"
            />
          </div>

          <div className="flex shrink-0 items-center gap-6">
            <div className="flex items-center gap-3">
              <div
                style={{ backgroundColor: teamALogoBg }}
                className="flex h-[54px] w-[54px] items-center justify-center overflow-hidden rounded-[5px] p-2"
              >
                <TeamLogo
                  team={hydratedTeamA.meta}
                  size={38}
                  colorModeOverride={hydratedTeamA.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[34px] font-bold uppercase tracking-[0.05em] text-white"
              >
                {hydratedTeamA.meta.shortName}
              </span>
            </div>

            <div className="flex items-center gap-3.5 tabular-nums">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim text-[66px] font-bold leading-none ${
                  teamAHasWon ? 'text-[#FFEE00]' : 'text-white'
                }`}
              >
                {hydratedTeamA.roundScore}
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[34px] font-bold text-white/35"
              >
                :
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim text-[66px] font-bold leading-none ${
                  !teamAHasWon ? 'text-[#FFEE00]' : 'text-white'
                }`}
              >
                {hydratedTeamB.roundScore}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[34px] font-bold uppercase tracking-[0.05em] text-white"
              >
                {hydratedTeamB.meta.shortName}
              </span>
              <div
                style={{ backgroundColor: teamBLogoBg }}
                className="flex h-[54px] w-[54px] items-center justify-center overflow-hidden rounded-[5px] p-2"
              >
                <TeamLogo
                  team={hydratedTeamB.meta}
                  size={38}
                  colorModeOverride={hydratedTeamB.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
            </div>
          </div>
        </header>

        {/* 3-COLUMN OBSIDIAN GLASS STAGE: Map MVP | Team A | Team B */}
        <div
          data-testid="post-match-three-column-grid"
          className="grid min-h-0 flex-1 grid-cols-[410px_1fr_1fr] gap-6"
        >
          {/* LEFT: MAP MVP GLASS PANEL */}
          {mvp ? (
            <section
              data-testid="post-match-mvp-card"
              className="relative flex flex-col justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 p-7 backdrop-blur-[6px]"
            >
              <div className="absolute inset-x-0 top-0 h-[4px] bg-[#FFEE00]" />

              <div className="flex items-center gap-4 border-b border-white/12 pb-5">
                <div
                  style={{ backgroundColor: mvpLogoBg }}
                  className="flex h-[54px] w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-2"
                >
                  <TeamLogo
                    team={mvpTeam.meta}
                    size={38}
                    colorModeOverride={mvpTeam.meta.logoColorMode ?? 'ORIGINAL'}
                  />
                </div>
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[16px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]"
                  >
                    {hud.scenes.mapMvp}
                  </span>
                  <SquareWarpText
                    text={mvpTeam.meta.name}
                    align="left"
                    sidePaddingPx={0}
                    containerClassName="w-full"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[22px] font-bold uppercase tracking-[0.08em] text-white/80"
                  />
                </div>
              </div>

              <div className="my-auto flex flex-col gap-6">
                <SquareWarpText
                  text={mvp.alias}
                  align="left"
                  sidePaddingPx={4}
                  containerClassName="w-full overflow-visible"
                  style={{
                    fontFamily: LEGEND_FONT,
                    lineHeight: 1.15,
                    overflow: 'visible',
                    textBoxTrim: 'none',
                  }}
                  className="text-[58px] font-bold uppercase tracking-[0.03em] text-white"
                  innerClassName="block leading-[1.15] overflow-visible"
                />

                <div className="grid grid-cols-3 gap-4 border-t border-white/12 pt-6 tabular-nums">
                  <div className="flex flex-col gap-1.5">
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
                    >
                      K / D / A
                    </span>
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[32px] font-bold leading-none text-white"
                    >
                      {mvp.kills}/{mvp.deaths}/{mvp.assists}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
                    >
                      ADR
                    </span>
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[32px] font-bold leading-none text-[#FFEE00]"
                    >
                      {Number(mvp.adr ?? 0).toFixed(1)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
                    >
                      HS %
                    </span>
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[32px] font-bold leading-none text-white"
                    >
                      {mvp.hsPercent}%
                    </span>
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <section
              data-testid="post-match-mvp-card"
              className="relative flex flex-col items-center justify-center overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 p-7 text-center backdrop-blur-[6px]"
            >
              <div className="absolute inset-x-0 top-0 h-[4px] bg-[#FFEE00]" />
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim mb-3 text-[16px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]"
              >
                {hud.scenes.mapMvp}
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[36px] font-bold uppercase tracking-[0.14em] text-white/35"
              >
                —
              </span>
            </section>
          )}

          {/* CENTER & RIGHT: TEAM A & TEAM B GLASS SCOREBOARDS */}
          {teamColumns.map(({ teamView, logoBg, testId }) => (
            <section
              key={teamView.meta.id}
              data-testid={testId}
              className="relative flex flex-col justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 p-6 backdrop-blur-[6px]"
            >
              <div
                style={{ backgroundColor: logoBg }}
                className="absolute inset-x-0 top-0 h-[3px]"
              />

              <div className="flex items-center justify-between gap-4 border-b border-white/12 pb-4">
                <div className="flex min-w-0 items-center gap-3.5">
                  <div
                    style={{ backgroundColor: logoBg }}
                    className="flex h-[48px] w-[48px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-1.5"
                  >
                    <TeamLogo
                      team={teamView.meta}
                      size={34}
                      colorModeOverride={teamView.meta.logoColorMode ?? 'ORIGINAL'}
                    />
                  </div>
                  <SquareWarpText
                    text={teamView.meta.name}
                    align="left"
                    sidePaddingPx={4}
                    containerClassName="min-w-0 flex-1"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[34px] font-bold uppercase tracking-[0.03em] text-white"
                    innerClassName="optical-legend"
                  />
                </div>

                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[42px] font-bold leading-none text-[#FFEE00] tabular-nums"
                >
                  {teamView.roundScore}
                </span>
              </div>

              <div className="flex flex-1 flex-col justify-center overflow-hidden">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr
                      style={{ fontFamily: LEGEND_FONT }}
                      className="border-b border-white/12 text-[16px] font-bold uppercase tracking-[0.14em] text-white/50"
                    >
                      <th className="py-3 pr-2">PLAYER</th>
                      <th className="w-11 px-1.5 py-3 text-right">K</th>
                      <th className="w-11 px-1.5 py-3 text-right">D</th>
                      <th className="w-11 px-1.5 py-3 text-right">A</th>
                      <th className="w-20 px-1.5 py-3 text-right">ADR</th>
                      <th className="w-20 py-3 pl-1.5 text-right">HS%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teamView.players.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          style={{ fontFamily: LEGEND_FONT }}
                          className="py-16 text-center text-[19px] uppercase tracking-[0.14em] text-white/45"
                        >
                          {hud.scenes.noPlayerStatsRecorded}
                        </td>
                      </tr>
                    ) : (
                      teamView.players.slice(0, 5).map((p) => (
                        <tr
                          key={p.steamId64}
                          className="border-b border-white/10 last:border-b-0"
                        >
                          <td
                            style={{ fontFamily: LEGEND_FONT }}
                            className="whitespace-nowrap py-4 pr-2 text-[24px] font-bold uppercase text-white"
                          >
                            {p.alias}
                          </td>
                          <td
                            style={{ fontFamily: LEGEND_FONT }}
                            className="whitespace-nowrap px-1.5 py-4 text-right text-[24px] font-bold text-white tabular-nums"
                          >
                            {p.kills}
                          </td>
                          <td
                            style={{ fontFamily: LEGEND_FONT }}
                            className="whitespace-nowrap px-1.5 py-4 text-right text-[24px] font-normal text-white/60 tabular-nums"
                          >
                            {p.deaths}
                          </td>
                          <td
                            style={{ fontFamily: LEGEND_FONT }}
                            className="whitespace-nowrap px-1.5 py-4 text-right text-[24px] font-normal text-white/60 tabular-nums"
                          >
                            {p.assists}
                          </td>
                          <td
                            style={{ fontFamily: LEGEND_FONT }}
                            className="whitespace-nowrap px-1.5 py-4 text-right text-[24px] font-bold text-[#FFEE00] tabular-nums"
                          >
                            {Number(p.adr ?? 0).toFixed(1)}
                          </td>
                          <td
                            style={{ fontFamily: LEGEND_FONT }}
                            className="whitespace-nowrap py-4 pl-1.5 text-right text-[24px] font-normal text-white/80 tabular-nums"
                          >
                            {p.hsPercent}%
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      </div>
    </IemArenaShell>
  );
}
