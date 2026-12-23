import React from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import type {
  GslGroupBracket,
  GslMatchNode,
  PlayoffMatchNode,
  TournamentGroup,
} from '../../../types/stagex';
import {
  buildGslGroupBrackets,
  buildPlayoffBracket,
  computeGroupStandings,
} from '../../../utils/stagexLogic';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Standings + GSL / Single-Elimination Bracket Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

function BracketTeamScoreRow({
  team,
  score,
  isWinner,
  fallbackColor,
  compact = false,
}: {
  team: PlayoffMatchNode['teamA'];
  score?: number;
  isWinner: boolean;
  fallbackColor: string;
  compact?: boolean;
}) {
  const { hud } = useHudTranslation();
  const tileSize = compact ? 30 : 38;
  const logoSize = compact ? 20 : 26;
  const rowHeight = compact ? 'h-[38px]' : 'h-[48px]';

  return (
    <div
      className={`flex ${rowHeight} items-center justify-between gap-2 pl-2.5 pr-0 ${
        isWinner ? 'bg-white/[0.06]' : 'bg-transparent'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {team ? (
          <>
            <div
              style={{
                width: `${tileSize}px`,
                height: `${tileSize}px`,
                backgroundColor: resolveTeamLogoBgColor(team, fallbackColor),
              }}
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-1"
            >
              <TeamLogo
                team={team}
                size={logoSize}
                colorModeOverride={team.logoColorMode ?? 'ORIGINAL'}
              />
            </div>
            <SquareWarpText
              text={compact ? team.shortName : team.name}
              align="left"
              sidePaddingPx={0}
              containerClassName="min-w-0 flex-1"
              style={{ fontFamily: LEGEND_FONT }}
              className={`legend-trim font-bold uppercase tracking-[0.04em] ${
                compact ? 'text-[18px]' : 'text-[22px]'
              } ${isWinner ? 'text-white' : 'text-white/75'}`}
            />
          </>
        ) : (
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className={`legend-trim font-bold uppercase tracking-[0.1em] text-white/30 ${
              compact ? 'text-[15px]' : 'text-[18px]'
            }`}
          >
            {hud.scenes.tbd}
          </span>
        )}
      </div>

      {/* Score Box */}
      <div
        style={{
          width: compact ? '40px' : '50px',
          backgroundColor: isWinner ? '#FFEE00' : 'rgba(255,255,255,0.06)',
        }}
        className="flex h-full shrink-0 items-center justify-center border-l border-white/10"
      >
        <span
          style={{ fontFamily: LEGEND_FONT }}
          className={`legend-trim font-bold leading-none tabular-nums ${
            compact ? 'text-[22px]' : 'text-[26px]'
          } ${isWinner ? 'text-[#05070B]' : 'text-white'}`}
        >
          {score ?? '-'}
        </span>
      </div>
    </div>
  );
}

function PlayoffMatchCard({
  node,
  compact = false,
}: {
  node: PlayoffMatchNode;
  compact?: boolean;
}) {
  const { hud } = useHudTranslation();
  const isCompleted = node.status === 'COMPLETED';
  const aWon =
    isCompleted &&
    node.scoreA !== undefined &&
    node.scoreB !== undefined &&
    node.scoreA > node.scoreB;
  const bWon =
    isCompleted &&
    node.scoreA !== undefined &&
    node.scoreB !== undefined &&
    node.scoreB > node.scoreA;

  return (
    <div
      data-testid={`bracket-node-${node.id}`}
      data-on-hud={node.isOnHud ? 'true' : 'false'}
      className="flex flex-col gap-1.5"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <SquareWarpText
          text={node.label}
          align="left"
          sidePaddingPx={0}
          containerClassName="min-w-0 flex-1"
          style={{ fontFamily: LEGEND_FONT }}
          className="legend-trim text-[14px] font-bold uppercase tracking-[0.16em] text-white/60"
        />
        {node.isOnHud && (
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim shrink-0 text-[13px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
          >
            {hud.scenes.live}
          </span>
        )}
      </div>

      <div
        className={`relative flex flex-col divide-y divide-white/10 overflow-hidden rounded-[5px] border bg-[#050A16]/72 backdrop-blur-[6px] ${
          node.isOnHud ? 'border-[#FFEE00]/65' : 'border-white/12'
        }`}
      >
        {node.isOnHud && (
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#FFEE00]" />
        )}
        <BracketTeamScoreRow
          team={node.teamA}
          score={node.scoreA}
          isWinner={aWon}
          fallbackColor="#0086F8"
          compact={compact}
        />
        <BracketTeamScoreRow
          team={node.teamB}
          score={node.scoreB}
          isWinner={bWon}
          fallbackColor="#BF8008"
          compact={compact}
        />
      </div>
    </div>
  );
}

function GslMatchCard({ node }: { node: GslMatchNode }) {
  const { hud } = useHudTranslation();
  const isCompleted = node.status === 'COMPLETED';
  const aWon =
    isCompleted &&
    node.scoreA !== undefined &&
    node.scoreB !== undefined &&
    node.scoreA > node.scoreB;
  const bWon =
    isCompleted &&
    node.scoreA !== undefined &&
    node.scoreB !== undefined &&
    node.scoreB > node.scoreA;

  return (
    <div
      data-testid={`gsl-node-${node.id}`}
      data-on-hud={node.isOnHud ? 'true' : 'false'}
      className="flex flex-col gap-1"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <SquareWarpText
          text={`${node.slotCode} · ${node.label}`}
          align="left"
          sidePaddingPx={0}
          containerClassName="min-w-0 flex-1"
          style={{ fontFamily: LEGEND_FONT }}
          className="legend-trim text-[13px] font-bold uppercase tracking-[0.14em] text-white/60"
        />
        {node.isOnHud ? (
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim shrink-0 text-[12px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
          >
            {hud.scenes.live}
          </span>
        ) : node.outcomeBadge ? (
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className={`legend-trim text-[12px] font-bold uppercase tracking-[0.12em] ${
              node.outcomeBadge === 'ELIMINATED' ? 'text-rose-400' : 'text-[#FFEE00]'
            }`}
          >
            {node.outcomeBadge}
          </span>
        ) : null}
      </div>

      <div
        className={`relative flex flex-col divide-y divide-white/10 overflow-hidden rounded-[5px] border bg-[#050A16]/72 backdrop-blur-[6px] ${
          node.isOnHud ? 'border-[#FFEE00]/65' : 'border-white/12'
        }`}
      >
        {node.isOnHud && (
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#FFEE00]" />
        )}
        <BracketTeamScoreRow
          team={node.teamA}
          score={node.scoreA}
          isWinner={aWon}
          fallbackColor="#0086F8"
          compact
        />
        <BracketTeamScoreRow
          team={node.teamB}
          score={node.scoreB}
          isWinner={bWon}
          fallbackColor="#BF8008"
          compact
        />
      </div>
    </div>
  );
}

function GslGroupColumn({ gsl }: { gsl: GslGroupBracket }) {
  return (
    <section
      data-testid={`gsl-group-${gsl.group.id}`}
      className="relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 p-6 backdrop-blur-[6px]"
    >
      <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

      <div className="flex items-center justify-between border-b border-white/12 pb-3.5">
        <span
          style={{ fontFamily: LEGEND_FONT }}
          className="legend-trim text-[26px] font-bold uppercase tracking-[0.12em] text-[#FFEE00]"
        >
          {gsl.group.name}
        </span>

        <div className="flex items-center gap-4">
          {gsl.firstSeedTeam && (
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[15px] font-bold uppercase tracking-[0.12em] text-[#FFEE00]"
            >
              1ST · {gsl.firstSeedTeam.shortName}
            </span>
          )}
          {gsl.secondSeedTeam && (
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[15px] font-bold uppercase tracking-[0.12em] text-white/80"
            >
              2ND · {gsl.secondSeedTeam.shortName}
            </span>
          )}
        </div>
      </div>

      {/* Upper & Lower GSL Tree */}
      <div className="grid flex-1 grid-cols-[1fr_24px_1fr_24px_1fr] items-center gap-y-5">
        <div className="flex h-full flex-col justify-around gap-5">
          <GslMatchCard node={gsl.m1} />
          <GslMatchCard node={gsl.m2} />
        </div>

        <div className="pointer-events-none flex h-[280px] flex-col justify-between py-6">
          <div className="h-[115px] w-full border-y border-r border-white/20" />
          <div className="h-[115px] w-full border-y border-r border-white/15" />
        </div>

        <div className="flex h-full flex-col justify-around gap-5">
          <GslMatchCard node={gsl.winnersMatch} />
          <GslMatchCard node={gsl.elimMatch} />
        </div>

        <div className="pointer-events-none flex h-[260px] items-center justify-center">
          <div className="h-[180px] w-full border-y border-r border-[#FFEE00]/45" />
        </div>

        <div className="flex h-full flex-col justify-center">
          <GslMatchCard node={gsl.deciderMatch} />
        </div>
      </div>
    </section>
  );
}

function BracketColumnTitle({ title }: { title: string }) {
  return (
    <div className="mb-4 flex items-center justify-between border-b border-white/15 pb-2.5">
      <span
        style={{ fontFamily: LEGEND_FONT }}
        className="legend-trim text-[22px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
      >
        {title}
      </span>
    </div>
  );
}

export function StandingsBracketScene() {
  const {
    tournament,
    teams,
    fixtures,
    activeFixtureId,
    matchConfig,
    sceneSettings,
    matchHistory,
  } = useStageX();

  const viewMode = sceneSettings.standingsViewMode;
  const bracketMode = sceneSettings.bracketMode ?? 'SINGLE_ELIM_8';

  const groupsToRender: TournamentGroup[] =
    tournament.groups.length > 0
      ? tournament.groups
      : [
          {
            id: 'overall',
            name: 'GROUP A',
            teamIds: teams.map((t) => t.id),
            advanceCount: 2,
          },
        ];

  const playoffBracket = buildPlayoffBracket(
    fixtures,
    teams,
    activeFixtureId,
    matchConfig,
    {
      bracketMode: bracketMode === 'SINGLE_ELIM_4' ? 'SINGLE_ELIM_4' : 'SINGLE_ELIM_8',
      matchHistory,
      overrides: sceneSettings.bracketOverrides,
    },
  );

  const gslBrackets = buildGslGroupBrackets(
    groupsToRender.slice(0, 2),
    teams,
    fixtures,
    activeFixtureId,
    matchConfig,
    {
      matchHistory,
      overrides: sceneSettings.bracketOverrides,
    },
  );

  const bracketSubtitle =
    bracketMode === 'GSL'
      ? 'GSL GROUPS'
      : bracketMode === 'SINGLE_ELIM_4'
      ? 'PLAYOFFS · TOP 4'
      : 'PLAYOFFS · TOP 8';

  const verticalSubtitle =
    viewMode === 'BRACKET'
      ? tournament.season || bracketSubtitle
      : tournament.season || 'GROUP STAGE';

  const { hud } = useHudTranslation();
  return (
    <IemArenaShell
      testId="scene-standings-bracket"
      verticalTitle={viewMode === 'BRACKET' ? hud.scenes.bracket : hud.scenes.standings}
      verticalSubtitle={verticalSubtitle}
      dataAttrs={{
        'data-view-mode': viewMode,
        'data-bracket-mode': bracketMode,
      }}
      railTestId="standings-right-rail"
    >
      <div className="stagex-standings-bracket-wrapper flex h-full w-full flex-col justify-between gap-6">
        {viewMode === 'STANDINGS' ? (
          <div
            data-testid="standings-groups-grid"
            style={{
              gridTemplateColumns: `repeat(${Math.min(2, Math.max(1, groupsToRender.length))}, minmax(0, 1fr))`,
            }}
            className="my-auto grid gap-8"
          >
            {groupsToRender.slice(0, 4).map((group) => {
              const rows = computeGroupStandings(group, teams, fixtures, {
                matchHistory,
                overrides: sceneSettings.standingsOverrides?.[group.id],
              });
              return (
                <section
                  key={group.id}
                  data-testid={`standings-group-${group.id}`}
                  className="relative flex flex-col gap-4 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 p-6 backdrop-blur-[6px]"
                >
                  <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

                  <div className="flex items-center justify-between border-b border-white/12 pb-3">
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[26px] font-bold uppercase tracking-[0.12em] text-[#FFEE00]"
                    >
                      {group.name}
                    </span>
                  </div>

                  {rows.length === 0 ? (
                    <div className="flex h-[220px] items-center justify-center">
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[22px] font-bold uppercase tracking-[0.14em] text-white/45"
                      >
                        NO TEAMS ASSIGNED
                      </span>
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr
                          style={{ fontFamily: LEGEND_FONT }}
                          className="border-b border-white/12 text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
                        >
                          <th className="w-10 py-2.5">#</th>
                          <th className="py-2.5">TEAM</th>
                          <th className="w-12 py-2.5 text-right">MP</th>
                          <th className="w-12 py-2.5 text-right">W</th>
                          <th className="w-12 py-2.5 text-right">L</th>
                          <th className="w-20 py-2.5 text-right">DIFF</th>
                          <th className="w-16 py-2.5 text-right">PTS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => {
                          const isMatchTeam =
                            row.team.id === matchConfig.teamAId ||
                            row.team.id === matchConfig.teamBId;
                          const diffLabel =
                            row.roundDiff > 0 ? `+${row.roundDiff}` : String(row.roundDiff);

                          return (
                            <tr
                              key={row.team.id}
                              data-testid={`standing-row-${group.id}-${row.team.id}`}
                              className={`border-b border-white/10 last:border-b-0 ${
                                isMatchTeam ? 'bg-[#FFEE00]/[0.06]' : ''
                              }`}
                            >
                              <td className="py-3 pl-1">
                                <span
                                  style={{ fontFamily: LEGEND_FONT }}
                                  className={`legend-trim text-[24px] font-bold tabular-nums ${
                                    row.advances ? 'text-[#FFEE00]' : 'text-white/45'
                                  }`}
                                >
                                  {row.rank}
                                </span>
                              </td>
                              <td className="py-3">
                                <div className="flex min-w-0 items-center gap-3">
                                  <div
                                    style={{
                                      backgroundColor: resolveTeamLogoBgColor(row.team, '#0086F8'),
                                    }}
                                    className="flex h-[34px] w-[34px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-1"
                                  >
                                    <TeamLogo
                                      team={row.team}
                                      size={24}
                                      colorModeOverride={row.team.logoColorMode ?? 'ORIGINAL'}
                                    />
                                  </div>
                                  <SquareWarpText
                                    text={row.team.name}
                                    align="left"
                                    availableWidthPx={255}
                                    sidePaddingPx={2}
                                    style={{ fontFamily: LEGEND_FONT }}
                                    className="legend-trim text-[23px] font-bold uppercase tracking-[0.04em] text-white"
                                    innerClassName="optical-legend"
                                  />
                                  {isMatchTeam && (
                                    <span
                                      style={{ fontFamily: LEGEND_FONT }}
                                      className="legend-trim shrink-0 text-[13px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
                                    >
                                      {hud.scenes.live}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td
                                style={{ fontFamily: LEGEND_FONT }}
                                className="py-3 text-right text-[22px] font-normal text-white/70 tabular-nums"
                              >
                                {row.played}
                              </td>
                              <td
                                style={{ fontFamily: LEGEND_FONT }}
                                className="py-3 text-right text-[22px] font-bold text-[#22C55E] tabular-nums"
                              >
                                {row.wins}
                              </td>
                              <td
                                style={{ fontFamily: LEGEND_FONT }}
                                className="py-3 text-right text-[22px] font-normal text-rose-400 tabular-nums"
                              >
                                {row.losses}
                              </td>
                              <td
                                style={{ fontFamily: LEGEND_FONT }}
                                className={`py-3 text-right text-[22px] font-bold tabular-nums ${
                                  row.roundDiff > 0
                                    ? 'text-[#38BDF8]'
                                    : row.roundDiff < 0
                                    ? 'text-rose-400'
                                    : 'text-white/50'
                                }`}
                              >
                                {diffLabel}
                              </td>
                              <td
                                style={{ fontFamily: LEGEND_FONT }}
                                className="py-3 pr-1 text-right text-[26px] font-bold text-[#FFEE00] tabular-nums"
                              >
                                {row.points}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </section>
              );
            })}
          </div>
        ) : bracketMode === 'GSL' ? (
          /* GSL Double-Elimination Group Brackets */
          <div
            data-testid="bracket-gsl-grid"
            style={{
              gridTemplateColumns: `repeat(${Math.min(2, Math.max(1, gslBrackets.length))}, minmax(0, 1fr))`,
            }}
            className="my-auto grid h-[760px] gap-6"
          >
            {gslBrackets.map((gsl) => (
              <GslGroupColumn key={gsl.group.id} gsl={gsl} />
            ))}
          </div>
        ) : bracketMode === 'SINGLE_ELIM_4' ? (
          /* 4-Team Single Elimination: Semifinals -> Grand Final */
          <div
            data-testid="bracket-single-elim-4"
            className="my-auto grid h-[720px] grid-cols-[1fr_96px_1fr] items-center px-8"
          >
            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title="SEMIFINALS" />
              <div className="flex flex-1 flex-col justify-around gap-10">
                {playoffBracket.semifinals.map((node) => (
                  <PlayoffMatchCard key={node.id} node={node} />
                ))}
              </div>
            </div>

            <div className="pointer-events-none flex h-[380px] items-center justify-center pt-10">
              <div className="h-[340px] w-full border-y border-r border-[#FFEE00]/45" />
            </div>

            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title="GRAND FINAL" />
              <div className="flex flex-1 flex-col justify-center">
                <PlayoffMatchCard node={playoffBracket.grandFinal} />
              </div>
            </div>
          </div>
        ) : (
          /* 8-Team Single Elimination: Quarterfinals -> Semifinals -> Grand Final */
          <div
            data-testid="bracket-single-elim-8"
            className="my-auto grid h-[780px] grid-cols-[1fr_52px_1fr_52px_1fr] items-center"
          >
            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title="QUARTERFINALS" />
              <div className="flex flex-1 flex-col justify-between gap-3">
                {playoffBracket.quarterfinals.map((node) => (
                  <PlayoffMatchCard key={node.id} node={node} compact />
                ))}
              </div>
            </div>

            <div className="pointer-events-none flex h-[590px] flex-col items-center justify-around pt-10">
              <div className="h-[175px] w-full border-y border-r border-white/20" />
              <div className="h-[175px] w-full border-y border-r border-white/20" />
            </div>

            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title="SEMIFINALS" />
              <div className="flex flex-1 flex-col justify-around gap-8">
                {playoffBracket.semifinals.map((node) => (
                  <PlayoffMatchCard key={node.id} node={node} />
                ))}
              </div>
            </div>

            <div className="pointer-events-none flex h-[400px] items-center justify-center pt-10">
              <div className="h-[320px] w-full border-y border-r border-[#FFEE00]/45" />
            </div>

            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title="GRAND FINAL" />
              <div className="flex flex-1 flex-col justify-center">
                <PlayoffMatchCard node={playoffBracket.grandFinal} />
              </div>
            </div>
          </div>
        )}
      </div>
    </IemArenaShell>
  );
}
