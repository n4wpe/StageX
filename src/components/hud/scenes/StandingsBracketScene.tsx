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
  buildDoubleElimBracket,
  buildGslGroupBrackets,
  buildPlayoffBracket,
  buildRoundRobinMatrix,
  buildSwissTournament,
  computeGroupStandings,
  type DoubleElimMatchNode,
  type RoundRobinGroupMatrix,
  type SwissMatchNode,
  type SwissTournamentModel,
} from '../../../utils/stagexLogic';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Standings + Round-Robin Matrix / GSL / Single-Elim / Double-Elim / Major Swiss Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

function BracketTeamScoreRow({
  team,
  score,
  isWinner,
  fallbackColor,
  compact = false,
  ultraCompact = false,
  seedLabel,
}: {
  team: PlayoffMatchNode['teamA'];
  score?: number;
  isWinner: boolean;
  fallbackColor: string;
  compact?: boolean;
  ultraCompact?: boolean;
  seedLabel?: string | null;
}) {
  const { hud } = useHudTranslation();
  const tileSize = ultraCompact ? 24 : compact ? 30 : 38;
  const logoSize = ultraCompact ? 16 : compact ? 20 : 26;
  const rowHeight = ultraCompact ? 'h-[30px]' : compact ? 'h-[38px]' : 'h-[48px]';

  return (
    <div
      className={`flex ${rowHeight} items-center justify-between gap-2 pl-2 pr-0 ${
        isWinner ? 'bg-white/[0.07]' : 'bg-transparent'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {seedLabel && (
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim w-[24px] shrink-0 text-center text-[13px] font-bold text-[#FFEE00]/80 tabular-nums"
          >
            {seedLabel}
          </span>
        )}
        {team ? (
          <>
            <div
              style={{
                width: `${tileSize}px`,
                height: `${tileSize}px`,
                backgroundColor: resolveTeamLogoBgColor(team, fallbackColor),
              }}
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-none p-0.5"
            >
              <TeamLogo
                team={team}
                size={logoSize}
                colorModeOverride={team.logoColorMode ?? 'ORIGINAL'}
              />
            </div>
            <SquareWarpText
              text={ultraCompact || compact ? team.shortName : team.name}
              align="left"
              sidePaddingPx={0}
              containerClassName="min-w-0 flex-1"
              style={{ fontFamily: LEGEND_FONT }}
              className={`legend-trim font-bold uppercase tracking-[0.04em] ${
                ultraCompact ? 'text-[15px]' : compact ? 'text-[18px]' : 'text-[22px]'
              } ${isWinner ? 'text-white' : 'text-white/75'}`}
            />
          </>
        ) : (
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className={`legend-trim font-bold uppercase tracking-[0.1em] text-white/30 ${
              ultraCompact ? 'text-[13px]' : compact ? 'text-[15px]' : 'text-[18px]'
            }`}
          >
            {hud.scenes.tbd}
          </span>
        )}
      </div>

      {/* Score Box */}
      <div
        style={{
          width: ultraCompact ? '34px' : compact ? '40px' : '50px',
          backgroundColor: isWinner ? '#FFEE00' : 'rgba(255,255,255,0.06)',
        }}
        className="flex h-full shrink-0 items-center justify-center border-l border-white/10"
      >
        <span
          style={{ fontFamily: LEGEND_FONT }}
          className={`legend-trim font-bold leading-none tabular-nums ${
            ultraCompact ? 'text-[17px]' : compact ? 'text-[22px]' : 'text-[26px]'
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
  ultraCompact = false,
}: {
  node: PlayoffMatchNode | DoubleElimMatchNode;
  compact?: boolean;
  ultraCompact?: boolean;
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
      className="flex flex-col gap-1"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <SquareWarpText
          text={node.label}
          align="left"
          sidePaddingPx={0}
          containerClassName="min-w-0 flex-1"
          style={{ fontFamily: LEGEND_FONT }}
          className={`legend-trim font-bold uppercase tracking-[0.14em] text-white/60 ${
            ultraCompact ? 'text-[12px]' : 'text-[14px]'
          }`}
        />
        {node.isOnHud && (
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim shrink-0 text-[12px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
          >
            {hud.scenes.live}
          </span>
        )}
      </div>

      <div
        className={`relative flex flex-col divide-y divide-white/10 overflow-hidden rounded-none border bg-[#050A16]/76 backdrop-blur-[6px] ${
          node.isOnHud ? 'border-[#FFEE00]/75' : 'border-white/14'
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
          ultraCompact={ultraCompact}
        />
        <BracketTeamScoreRow
          team={node.teamB}
          score={node.scoreB}
          isWinner={bWon}
          fallbackColor="#BF8008"
          compact={compact}
          ultraCompact={ultraCompact}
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
        className={`relative flex flex-col divide-y divide-white/10 overflow-hidden rounded-none border bg-[#050A16]/76 backdrop-blur-[6px] ${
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
      className="relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-none border border-white/12 bg-[#050A16]/66 p-5 backdrop-blur-[6px]"
    >
      <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

      <div className="flex items-center justify-between border-b border-white/12 pb-3">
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

        <div className="pointer-events-none flex h-[320px] flex-col justify-between py-6">
          <div className="h-[130px] w-full border-y border-r border-white/20" />
          <div className="h-[130px] w-full border-y border-r border-white/15" />
        </div>

        <div className="flex h-full flex-col justify-around gap-5">
          <GslMatchCard node={gsl.winnersMatch} />
          <GslMatchCard node={gsl.elimMatch} />
        </div>

        <div className="pointer-events-none flex h-[280px] items-center justify-center">
          <div className="h-[200px] w-full border-y border-r border-[#FFEE00]/45" />
        </div>

        <div className="flex h-full flex-col justify-center">
          <GslMatchCard node={gsl.deciderMatch} />
        </div>
      </div>
    </section>
  );
}

function BracketColumnTitle({ title, accent = false }: { title: string; accent?: boolean }) {
  return (
    <div className="mb-2.5 flex shrink-0 items-center justify-between border-b border-white/15 pb-2">
      <span
        style={{ fontFamily: LEGEND_FONT }}
        className={`legend-trim text-[19px] font-bold uppercase tracking-[0.16em] ${
          accent ? 'text-[#FFEE00]' : 'text-white/85'
        }`}
      >
        {title}
      </span>
    </div>
  );
}

/** Liquipedia-style Round-Robin CrossTable / Staircase Matrix Panel */
function RoundRobinMatrixPanel({
  matrix,
  isDualGroup,
}: {
  matrix: RoundRobinGroupMatrix;
  isDualGroup: boolean;
}) {
  const { hud } = useHudTranslation();
  const teamCount = matrix.standings.length;
  const dense = teamCount >= 7 || isDualGroup;

  return (
    <section
      data-testid={`rr-matrix-group-${matrix.group.id}`}
      className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-none border border-white/14 bg-[#050A16]/72 p-4 backdrop-blur-[6px]"
    >
      <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

      <div className="mb-3 flex shrink-0 items-center justify-between border-b border-white/12 pb-2.5">
        <span
          style={{ fontFamily: LEGEND_FONT }}
          className="legend-trim text-[24px] font-bold uppercase tracking-[0.12em] text-[#FFEE00]"
        >
          {matrix.group.name}
        </span>
        <span
          style={{ fontFamily: LEGEND_FONT }}
          className="legend-trim text-[14px] font-bold uppercase tracking-[0.16em] text-white/55"
        >
          {hud.scenes.roundRobinMatrix} · {teamCount} {hud.scenes.teamsCountLabel}
        </span>
      </div>

      {teamCount === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim text-[22px] font-bold uppercase tracking-[0.14em] text-white/45"
          >
            {hud.scenes.noTeamsAssigned}
          </span>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <table className="h-full w-full table-fixed border-collapse">
            <thead>
              <tr className="border-b border-white/15">
                <th
                  style={{
                    fontFamily: LEGEND_FONT,
                    width: dense ? '28%' : '26%',
                  }}
                  className="py-2 pl-2 text-left text-[13px] font-bold uppercase tracking-[0.16em] text-white/55"
                >
                  # · {hud.scenes.teamColumn}
                </th>
                {matrix.standings.map((colRow) => (
                  <th
                    key={`col-${colRow.team.id}`}
                    className="border-l border-white/10 px-1 py-2 text-center align-middle"
                  >
                    <div className="flex flex-col items-center justify-center gap-1">
                      <div
                        style={{
                          backgroundColor: resolveTeamLogoBgColor(colRow.team, '#0086F8'),
                        }}
                        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-none p-0.5 ${
                          dense ? 'h-[24px] w-[24px]' : 'h-[30px] w-[30px]'
                        }`}
                      >
                        <TeamLogo
                          team={colRow.team}
                          size={dense ? 16 : 22}
                          colorModeOverride={colRow.team.logoColorMode ?? 'ORIGINAL'}
                        />
                      </div>
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className={`legend-trim font-bold uppercase tracking-[0.06em] text-white/80 ${
                          dense ? 'text-[12px]' : 'text-[14px]'
                        }`}
                      >
                        {colRow.team.shortName}
                      </span>
                    </div>
                  </th>
                ))}
                <th
                  style={{ fontFamily: LEGEND_FONT, width: dense ? '58px' : '74px' }}
                  className="border-l border-white/15 px-1 py-2 text-center text-[13px] font-bold uppercase tracking-[0.12em] text-white/60"
                >
                  W–L
                </th>
                <th
                  style={{ fontFamily: LEGEND_FONT, width: dense ? '52px' : '64px' }}
                  className="border-l border-white/10 px-1 py-2 text-center text-[13px] font-bold uppercase tracking-[0.12em] text-[#FFEE00]"
                >
                  PTS
                </th>
              </tr>
            </thead>
            <tbody>
              {matrix.standings.map((row, rIdx) => (
                <tr
                  key={row.team.id}
                  data-testid={`rr-row-${matrix.group.id}-${row.team.id}`}
                  className="border-b border-white/10 last:border-b-0"
                >
                  {/* Left Team Identity Cell */}
                  <td className="px-2 py-1.5 align-middle">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className={`legend-trim w-[22px] shrink-0 text-center font-bold tabular-nums ${
                          dense ? 'text-[18px]' : 'text-[22px]'
                        } ${row.advances ? 'text-[#FFEE00]' : 'text-white/45'}`}
                      >
                        {row.rank}
                      </span>
                      <div
                        style={{
                          backgroundColor: resolveTeamLogoBgColor(row.team, '#0086F8'),
                        }}
                        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-none p-0.5 ${
                          dense ? 'h-[28px] w-[28px]' : 'h-[34px] w-[34px]'
                        }`}
                      >
                        <TeamLogo
                          team={row.team}
                          size={dense ? 19 : 24}
                          colorModeOverride={row.team.logoColorMode ?? 'ORIGINAL'}
                        />
                      </div>
                      <SquareWarpText
                        text={isDualGroup ? row.team.shortName : row.team.name}
                        align="left"
                        sidePaddingPx={0}
                        containerClassName="min-w-0 flex-1"
                        style={{ fontFamily: LEGEND_FONT }}
                        className={`legend-trim font-bold uppercase tracking-[0.04em] text-white ${
                          dense ? 'text-[18px]' : 'text-[22px]'
                        }`}
                      />
                    </div>
                  </td>

                  {/* CrossTable Staircase Cells */}
                  {matrix.cells[rIdx].map((cell, cIdx) => {
                    if (cell.kind === 'DIAGONAL') {
                      return (
                        <td
                          key={`cell-${rIdx}-${cIdx}`}
                          data-testid={`rr-diag-${rIdx}`}
                          style={{
                            backgroundImage:
                              'repeating-linear-gradient(-45deg, rgba(255,255,255,0.08) 0px, rgba(255,255,255,0.08) 5px, rgba(5,10,22,0.82) 5px, rgba(5,10,22,0.82) 10px)',
                          }}
                          className="border-l border-white/10 p-0"
                        />
                      );
                    }

                    const hasScore =
                      cell.scoreFor !== undefined && cell.scoreAgainst !== undefined;
                    const bgClass = cell.isOnHud
                      ? 'bg-[#FFEE00]/20 text-[#FFEE00]'
                      : cell.outcome === 'WIN'
                      ? 'bg-emerald-500/22 text-emerald-300'
                      : cell.outcome === 'LOSS'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-white/[0.02] text-white/30';

                    return (
                      <td
                        key={`cell-${rIdx}-${cIdx}`}
                        data-testid={`rr-cell-${rIdx}-${cIdx}`}
                        className={`border-l border-white/10 p-1 text-center align-middle ${bgClass}`}
                      >
                        <div className="flex flex-col items-center justify-center">
                          <span
                            style={{ fontFamily: LEGEND_FONT }}
                            className={`legend-trim font-bold leading-none tabular-nums ${
                              dense ? 'text-[18px]' : 'text-[24px]'
                            }`}
                          >
                            {hasScore ? `${cell.scoreFor}–${cell.scoreAgainst}` : '·'}
                          </span>
                          {cell.isOnHud && (
                            <span
                              style={{ fontFamily: LEGEND_FONT }}
                              className="legend-trim mt-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
                            >
                              {hud.scenes.live}
                            </span>
                          )}
                        </div>
                      </td>
                    );
                  })}

                  {/* Summary W-L & PTS Columns */}
                  <td
                    style={{ fontFamily: LEGEND_FONT }}
                    className={`border-l border-white/15 px-1 text-center font-bold text-white tabular-nums ${
                      dense ? 'text-[17px]' : 'text-[21px]'
                    }`}
                  >
                    {row.wins}–{row.losses}
                  </td>
                  <td
                    style={{ fontFamily: LEGEND_FONT }}
                    className={`border-l border-white/10 px-1 text-center font-bold text-[#FFEE00] tabular-nums ${
                      dense ? 'text-[20px]' : 'text-[25px]'
                    }`}
                  >
                    {row.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Major-Style Swiss Stage Board: Updated Buchholz Seeding Ladder + Auto-Calculated Next-Round Matchups */
function SwissStageBoard({ model }: { model: SwissTournamentModel }) {
  const { hud, format } = useHudTranslation();
  const is16 = model.teamCount === 16;

  const activeMatchList: SwissMatchNode[] =
    model.nextRoundMatches.length > 0
      ? model.nextRoundMatches
      : model.rounds[model.rounds.length - 1]?.matches ?? [];

  const activeRoundLabel = model.nextRoundNumber
    ? format(hud.scenes.swissNextRoundTitle, { round: model.nextRoundNumber })
    : hud.scenes.swissStageComplete;

  return (
    <div
      data-testid={`bracket-swiss-${model.teamCount}`}
      className="flex h-full w-full flex-col gap-3"
    >
      {/* Top Broadcast Stage Summary Strip */}
      <header className="relative flex shrink-0 items-center justify-between overflow-hidden rounded-none border border-white/14 bg-[#050A16]/76 px-5 py-2.5 backdrop-blur-[6px]">
        <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />
        <div className="flex items-center gap-4">
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim text-[22px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
          >
            {is16 ? hud.scenes.swissStage16 : hud.scenes.swissStage8}
          </span>
          <span className="text-white/25" aria-hidden="true">
            ·
          </span>
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim text-[16px] font-bold uppercase tracking-[0.14em] text-white/80 tabular-nums"
          >
            {format(hud.scenes.swissRoundProgress, {
              current: model.currentRound,
              total: model.totalRounds,
            })}
          </span>
          <span className="text-white/25" aria-hidden="true">
            ·
          </span>
          <span
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim text-[15px] font-bold uppercase tracking-[0.12em] text-white/60 tabular-nums"
          >
            {model.winsToQualify}W {hud.scenes.swissQualified} / {model.lossesToEliminate}L{' '}
            {hud.scenes.swissEliminated}
          </span>
        </div>

        {/* Round Progress Stepper (unboxed typography with separators) */}
        <div className="flex items-center gap-3 tabular-nums">
          {model.rounds.map((r, idx) => (
            <React.Fragment key={r.round}>
              {idx > 0 && (
                <span className="text-white/20" aria-hidden="true">
                  ·
                </span>
              )}
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim text-[15px] font-bold uppercase tracking-[0.12em] ${
                  r.isActive
                    ? 'text-[#FFEE00]'
                    : r.isCompleted
                    ? 'text-emerald-400'
                    : 'text-white/35'
                }`}
              >
                R{r.round}
                {r.isCompleted ? ' ✓' : r.isActive ? ' ●' : ''}
              </span>
            </React.Fragment>
          ))}
        </div>
      </header>

      {/* Main Split Grid: Left Live Updated Buchholz Seed Ladder | Right Auto-Calculated Next-Round Matchups */}
      <div className="grid min-h-0 flex-1 grid-cols-[1.35fr_1fr] gap-4">
        {/* LEFT: Live Updated Seeding & Buchholz Ladder */}
        <section
          data-testid="swiss-seed-standings"
          className="flex min-h-0 flex-col overflow-hidden rounded-none border border-white/14 bg-[#050A16]/72 p-4 backdrop-blur-[6px]"
        >
          <div className="mb-2 flex shrink-0 items-center justify-between border-b border-white/12 pb-2">
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[18px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
            >
              {hud.scenes.swissLiveSeeds}
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[13px] font-bold uppercase tracking-[0.14em] text-white/50"
            >
              {hud.scenes.swissBuchholzRule}
            </span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            {/* Table Column Header */}
            <div
              style={{ fontFamily: LEGEND_FONT }}
              className="grid shrink-0 grid-cols-[44px_minmax(0,1fr)_58px_54px_54px_86px] items-center gap-2 border-b border-white/12 pb-1.5 text-[12px] font-bold uppercase tracking-[0.14em] text-white/50"
            >
              <span className="text-center">{hud.scenes.seedColumn}</span>
              <span>{hud.scenes.teamColumn}</span>
              <span className="text-center">W–L</span>
              <span className="text-center">BHZ</span>
              <span className="text-center">RD</span>
              <span className="text-right">{hud.scenes.statusColumn}</span>
            </div>

            {/* Standings Rows filling remaining height */}
            <div className="flex min-h-0 flex-1 flex-col justify-between divide-y divide-white/8">
              {model.standings.map((row) => {
                const isQual = row.status === 'QUALIFIED';
                const isElim = row.status === 'ELIMINATED';
                const rowBg = isQual
                  ? 'bg-emerald-500/[0.11]'
                  : isElim
                  ? 'bg-rose-500/[0.08] opacity-70'
                  : '';
                const bhzStr = row.buchholz > 0 ? `+${row.buchholz}` : String(row.buchholz);
                const rdStr = row.roundDiff > 0 ? `+${row.roundDiff}` : String(row.roundDiff);

                return (
                  <div
                    key={row.team.id}
                    data-testid={`swiss-standing-${row.team.id}`}
                    className={`grid flex-1 grid-cols-[44px_minmax(0,1fr)_58px_54px_54px_86px] items-center gap-2 ${rowBg}`}
                  >
                    {/* Live Seed + Delta */}
                    <div className="flex items-center justify-center gap-0.5 tabular-nums">
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className={`legend-trim font-bold ${
                          is16 ? 'text-[17px]' : 'text-[22px]'
                        } ${
                          isQual
                            ? 'text-emerald-400'
                            : isElim
                            ? 'text-rose-400'
                            : 'text-[#FFEE00]'
                        }`}
                      >
                        #{row.liveSeed}
                      </span>
                      {row.seedDelta !== 0 && (
                        <span
                          className={`text-[10px] font-bold ${
                            row.seedDelta > 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {row.seedDelta > 0 ? `▲${row.seedDelta}` : `▼${Math.abs(row.seedDelta)}`}
                        </span>
                      )}
                    </div>

                    {/* Team Logo + Name + Mini Opponent Trail */}
                    <div className="flex min-w-0 items-center gap-2">
                      <div
                        style={{
                          backgroundColor: resolveTeamLogoBgColor(row.team, '#0086F8'),
                        }}
                        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-none p-0.5 ${
                          is16 ? 'h-[24px] w-[24px]' : 'h-[32px] w-[32px]'
                        }`}
                      >
                        <TeamLogo
                          team={row.team}
                          size={is16 ? 16 : 22}
                          colorModeOverride={row.team.logoColorMode ?? 'ORIGINAL'}
                        />
                      </div>
                      <SquareWarpText
                        text={row.team.name}
                        align="left"
                        sidePaddingPx={0}
                        containerClassName="min-w-0 flex-1"
                        style={{ fontFamily: LEGEND_FONT }}
                        className={`legend-trim font-bold uppercase tracking-[0.04em] text-white ${
                          is16 ? 'text-[17px]' : 'text-[22px]'
                        }`}
                      />
                      {row.history.length > 0 && (
                        <div className="hidden shrink-0 items-center gap-1 xl:flex">
                          {row.history.slice(-3).map((h) => (
                            <span
                              key={`${row.team.id}-r${h.round}`}
                              style={{ fontFamily: LEGEND_FONT }}
                              className={`legend-trim px-1 py-0.5 text-[10px] font-bold uppercase tabular-nums ${
                                h.result === 'W'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {h.result} {h.opponentShort}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Record */}
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className={`legend-trim text-center font-bold text-white tabular-nums ${
                        is16 ? 'text-[17px]' : 'text-[21px]'
                      }`}
                    >
                      {row.recordLabel}
                    </span>

                    {/* Buchholz */}
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className={`legend-trim text-center font-bold tabular-nums ${
                        is16 ? 'text-[16px]' : 'text-[20px]'
                      } ${
                        row.buchholz > 0
                          ? 'text-sky-300'
                          : row.buchholz < 0
                          ? 'text-rose-300'
                          : 'text-white/55'
                      }`}
                    >
                      {bhzStr}
                    </span>

                    {/* Round Diff */}
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className={`legend-trim text-center font-bold tabular-nums ${
                        is16 ? 'text-[15px]' : 'text-[19px]'
                      } ${
                        row.roundDiff > 0
                          ? 'text-emerald-300'
                          : row.roundDiff < 0
                          ? 'text-rose-300'
                          : 'text-white/50'
                      }`}
                    >
                      {rdStr}
                    </span>

                    {/* Status */}
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className={`legend-trim text-right text-[12px] font-bold uppercase tracking-[0.12em] ${
                        isQual
                          ? 'text-emerald-400'
                          : isElim
                          ? 'text-rose-400'
                          : 'text-white/60'
                      }`}
                    >
                      {isQual
                        ? hud.scenes.swissQualified
                        : isElim
                        ? hud.scenes.swissEliminated
                        : hud.scenes.swissActive}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* RIGHT: Auto-Calculated Next-Round Matchups (1-9, 2-10... / Buchholz Pairings) */}
        <section
          data-testid="swiss-next-round-pairings"
          className="flex min-h-0 flex-col overflow-hidden rounded-none border border-white/14 bg-[#050A16]/72 p-4 backdrop-blur-[6px]"
        >
          <div className="mb-2.5 flex shrink-0 items-center justify-between border-b border-white/12 pb-2">
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[18px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
            >
              {activeRoundLabel}
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[12px] font-bold uppercase tracking-[0.14em] text-sky-300"
            >
              {hud.scenes.swissAutoPaired}
            </span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col justify-between gap-2">
            {activeMatchList.map((m) => {
              const isCompleted = m.status === 'COMPLETED';
              const aWon =
                isCompleted &&
                m.scoreA !== undefined &&
                m.scoreB !== undefined &&
                m.scoreA > m.scoreB;
              const bWon =
                isCompleted &&
                m.scoreA !== undefined &&
                m.scoreB !== undefined &&
                m.scoreB > m.scoreA;

              return (
                <div
                  key={m.id}
                  data-testid={`swiss-match-${m.id}`}
                  className={`relative flex flex-1 flex-col justify-center overflow-hidden rounded-none border bg-[#070E1F]/80 ${
                    m.isOnHud ? 'border-[#FFEE00]/80' : 'border-white/12'
                  }`}
                >
                  {m.isOnHud && (
                    <div className="absolute inset-x-0 top-0 h-[2px] bg-[#FFEE00]" />
                  )}
                  <div className="flex items-center justify-between border-b border-white/8 px-2.5 py-1">
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[12px] font-bold uppercase tracking-[0.14em] text-white/60 tabular-nums"
                    >
                      {m.bucketLabel}
                      {m.seedA && m.seedB ? ` · #${m.seedA} vs #${m.seedB}` : ''}
                    </span>
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className={`legend-trim text-[11px] font-bold uppercase tracking-[0.14em] ${
                        m.isOnHud
                          ? 'text-[#FFEE00]'
                          : m.isAdvancementMatch && m.isEliminationMatch
                          ? 'text-amber-300'
                          : m.isAdvancementMatch
                          ? 'text-emerald-400'
                          : m.isEliminationMatch
                          ? 'text-rose-400'
                          : 'text-white/45'
                      }`}
                    >
                      {m.isOnHud
                        ? hud.scenes.live
                        : m.isAdvancementMatch && m.isEliminationMatch
                        ? hud.scenes.decider
                        : m.isAdvancementMatch
                        ? hud.scenes.swissAdvanceMatch
                        : m.isEliminationMatch
                        ? hud.scenes.swissElimMatch
                        : `R${m.round}`}
                    </span>
                  </div>

                  {/* Single Horizontal Matchup Strip for High Readability & Zero Vertical Overflow */}
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-2.5 py-1.5">
                    {/* Team A */}
                    <div className="flex min-w-0 items-center gap-2">
                      {m.seedA !== null && (
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim shrink-0 text-[13px] font-bold text-[#FFEE00]/80 tabular-nums"
                        >
                          #{m.seedA}
                        </span>
                      )}
                      {m.teamA ? (
                        <>
                          <div
                            style={{
                              backgroundColor: resolveTeamLogoBgColor(m.teamA, '#0086F8'),
                            }}
                            className="flex h-[26px] w-[26px] shrink-0 items-center justify-center overflow-hidden rounded-none p-0.5"
                          >
                            <TeamLogo
                              team={m.teamA}
                              size={18}
                              colorModeOverride={m.teamA.logoColorMode ?? 'ORIGINAL'}
                            />
                          </div>
                          <SquareWarpText
                            text={m.teamA.shortName}
                            align="left"
                            sidePaddingPx={0}
                            containerClassName="min-w-0 flex-1"
                            style={{ fontFamily: LEGEND_FONT }}
                            className={`legend-trim text-[18px] font-bold uppercase tracking-[0.04em] ${
                              aWon ? 'text-[#FFEE00]' : 'text-white'
                            }`}
                          />
                        </>
                      ) : (
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim text-[15px] font-bold uppercase text-white/35"
                        >
                          {hud.scenes.tbd}
                        </span>
                      )}
                    </div>

                    {/* Center Score / VS */}
                    <div
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim flex shrink-0 items-center gap-1.5 px-2 text-[20px] font-bold tabular-nums"
                    >
                      {m.scoreA !== undefined && m.scoreB !== undefined ? (
                        <>
                          <span className={aWon ? 'text-[#FFEE00]' : 'text-white/80'}>
                            {m.scoreA}
                          </span>
                          <span className="text-white/30">–</span>
                          <span className={bWon ? 'text-[#FFEE00]' : 'text-white/80'}>
                            {m.scoreB}
                          </span>
                        </>
                      ) : (
                        <span className="text-[14px] tracking-[0.16em] text-white/40">VS</span>
                      )}
                    </div>

                    {/* Team B */}
                    <div className="flex min-w-0 items-center justify-end gap-2">
                      {m.teamB ? (
                        <>
                          <SquareWarpText
                            text={m.teamB.shortName}
                            align="right"
                            sidePaddingPx={0}
                            containerClassName="min-w-0 flex-1"
                            style={{ fontFamily: LEGEND_FONT }}
                            className={`legend-trim text-[18px] font-bold uppercase tracking-[0.04em] ${
                              bWon ? 'text-[#FFEE00]' : 'text-white'
                            }`}
                          />
                          <div
                            style={{
                              backgroundColor: resolveTeamLogoBgColor(m.teamB, '#BF8008'),
                            }}
                            className="flex h-[26px] w-[26px] shrink-0 items-center justify-center overflow-hidden rounded-none p-0.5"
                          >
                            <TeamLogo
                              team={m.teamB}
                              size={18}
                              colorModeOverride={m.teamB.logoColorMode ?? 'ORIGINAL'}
                            />
                          </div>
                        </>
                      ) : (
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim text-[15px] font-bold uppercase text-white/35"
                        >
                          {hud.scenes.tbd}
                        </span>
                      )}
                      {m.seedB !== null && (
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim shrink-0 text-[13px] font-bold text-[#FFEE00]/80 tabular-nums"
                        >
                          #{m.seedB}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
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
  const { hud } = useHudTranslation();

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

  const roundRobinMatrices =
    viewMode === 'BRACKET' && bracketMode === 'ROUND_ROBIN_MATRIX'
      ? buildRoundRobinMatrix(
          groupsToRender.slice(0, 2),
          teams,
          fixtures,
          activeFixtureId,
          matchConfig,
          {
            matchHistory,
            standingsOverrides: sceneSettings.standingsOverrides,
            overrides: sceneSettings.bracketOverrides,
          },
        )
      : [];

  const doubleElimBracket =
    viewMode === 'BRACKET' && bracketMode === 'DOUBLE_ELIM_8'
      ? buildDoubleElimBracket(fixtures, teams, activeFixtureId, matchConfig, {
          matchHistory,
          overrides: sceneSettings.bracketOverrides,
        })
      : null;

  const swissModel =
    viewMode === 'BRACKET' && (bracketMode === 'SWISS_8' || bracketMode === 'SWISS_16')
      ? buildSwissTournament(teams, fixtures, activeFixtureId, matchConfig, {
          teamCount: bracketMode === 'SWISS_8' ? 8 : 16,
          matchHistory,
          overrides: sceneSettings.bracketOverrides,
        })
      : null;

  const bracketSubtitle =
    bracketMode === 'GSL'
      ? 'GSL GROUPS'
      : bracketMode === 'ROUND_ROBIN_MATRIX'
      ? hud.scenes.roundRobinMatrix
      : bracketMode === 'DOUBLE_ELIM_8'
      ? hud.scenes.doubleElim8
      : bracketMode === 'SWISS_8'
      ? hud.scenes.swissStage8
      : bracketMode === 'SWISS_16'
      ? hud.scenes.swissStage16
      : bracketMode === 'SINGLE_ELIM_4'
      ? 'PLAYOFFS · TOP 4'
      : 'PLAYOFFS · TOP 8';

  const verticalSubtitle =
    viewMode === 'BRACKET'
      ? tournament.season || bracketSubtitle
      : tournament.season || 'GROUP STAGE';

  const isSingleStandingsGroup = groupsToRender.length === 1;

  // Compute recent match results per team for compact Form column in Standings view
  const getTeamRecentForm = (teamId: string): Array<'W' | 'L'> => {
    const out: Array<'W' | 'L'> = [];
    for (const f of fixtures) {
      if (f.status !== 'COMPLETED') continue;
      if (f.scoreA === undefined || f.scoreB === undefined) continue;
      if (f.teamAId === teamId) {
        out.push(f.scoreA >= f.scoreB ? 'W' : 'L');
      } else if (f.teamBId === teamId) {
        out.push(f.scoreB >= f.scoreA ? 'W' : 'L');
      }
    }
    return out.slice(-5);
  };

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
      <div className="stagex-standings-bracket-wrapper flex h-full w-full flex-col justify-between gap-4">
        {viewMode === 'STANDINGS' ? (
          <div
            data-testid="standings-groups-grid"
            style={{
              gridTemplateColumns: `repeat(${Math.min(2, Math.max(1, groupsToRender.length))}, minmax(0, 1fr))`,
            }}
            className="grid h-full min-h-0 gap-5"
          >
            {groupsToRender.slice(0, 4).map((group) => {
              const rows = computeGroupStandings(group, teams, fixtures, {
                matchHistory,
                overrides: sceneSettings.standingsOverrides?.[group.id],
              });
              const denseRows = rows.length > 8;

              return (
                <section
                  key={group.id}
                  data-testid={`standings-group-${group.id}`}
                  className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-none border border-white/12 bg-[#050A16]/68 p-5 backdrop-blur-[6px]"
                >
                  <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

                  <div className="mb-3 flex shrink-0 items-center justify-between border-b border-white/12 pb-2.5">
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[26px] font-bold uppercase tracking-[0.12em] text-[#FFEE00]"
                    >
                      {group.name}
                    </span>
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[15px] font-bold uppercase tracking-[0.14em] text-white/55 tabular-nums"
                    >
                      {rows.length} {hud.scenes.teamsCountLabel}
                    </span>
                  </div>

                  {rows.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center">
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[22px] font-bold uppercase tracking-[0.14em] text-white/45"
                      >
                        {hud.scenes.noTeamsAssigned}
                      </span>
                    </div>
                  ) : (
                    <div className="flex min-h-0 flex-1 flex-col">
                      {/* Header Row */}
                      <div
                        style={{ fontFamily: LEGEND_FONT }}
                        className={`grid shrink-0 items-center gap-3 border-b border-white/14 pb-2 text-[15px] font-bold uppercase tracking-[0.16em] text-white/55 ${
                          isSingleStandingsGroup
                            ? 'grid-cols-[54px_minmax(0,1fr)_180px_76px_76px_76px_104px_96px]'
                            : 'grid-cols-[40px_minmax(0,1fr)_52px_52px_52px_74px_68px]'
                        }`}
                      >
                        <span className="pl-1">#</span>
                        <span>{hud.scenes.teamColumn}</span>
                        {isSingleStandingsGroup && (
                          <span className="text-center">{hud.scenes.formColumn}</span>
                        )}
                        <span className="text-right">MP</span>
                        <span className="text-right">W</span>
                        <span className="text-right">L</span>
                        <span className="text-right">DIFF</span>
                        <span className="pr-1 text-right text-[#FFEE00]">PTS</span>
                      </div>

                      {/* Data Rows evenly filling height with zero wasted void */}
                      <div className="flex min-h-0 flex-1 flex-col justify-between divide-y divide-white/10">
                        {rows.map((row) => {
                          const isMatchTeam =
                            row.team.id === matchConfig.teamAId ||
                            row.team.id === matchConfig.teamBId;
                          const diffLabel =
                            row.roundDiff > 0 ? `+${row.roundDiff}` : String(row.roundDiff);
                          const form = isSingleStandingsGroup
                            ? getTeamRecentForm(row.team.id)
                            : [];

                          return (
                            <div
                              key={row.team.id}
                              data-testid={`standing-row-${group.id}-${row.team.id}`}
                              className={`grid flex-1 items-center gap-3 ${
                                isSingleStandingsGroup
                                  ? 'grid-cols-[54px_minmax(0,1fr)_180px_76px_76px_76px_104px_96px]'
                                  : 'grid-cols-[40px_minmax(0,1fr)_52px_52px_52px_74px_68px]'
                              } ${isMatchTeam ? 'bg-[#FFEE00]/[0.07]' : ''}`}
                            >
                              <span
                                style={{ fontFamily: LEGEND_FONT }}
                                className={`legend-trim pl-1 font-bold tabular-nums ${
                                  denseRows ? 'text-[22px]' : 'text-[28px]'
                                } ${row.advances ? 'text-[#FFEE00]' : 'text-white/45'}`}
                              >
                                {row.rank}
                              </span>

                              <div className="flex min-w-0 items-center gap-3.5">
                                <div
                                  style={{
                                    backgroundColor: resolveTeamLogoBgColor(row.team, '#0086F8'),
                                  }}
                                  className={`flex shrink-0 items-center justify-center overflow-hidden rounded-none p-1 ${
                                    denseRows ? 'h-[32px] w-[32px]' : 'h-[42px] w-[42px]'
                                  }`}
                                >
                                  <TeamLogo
                                    team={row.team}
                                    size={denseRows ? 22 : 30}
                                    colorModeOverride={row.team.logoColorMode ?? 'ORIGINAL'}
                                  />
                                </div>
                                <SquareWarpText
                                  text={row.team.name}
                                  align="left"
                                  sidePaddingPx={2}
                                  containerClassName="min-w-0 flex-1"
                                  style={{ fontFamily: LEGEND_FONT }}
                                  className={`legend-trim font-bold uppercase tracking-[0.04em] text-white ${
                                    denseRows
                                      ? 'text-[22px]'
                                      : isSingleStandingsGroup
                                      ? 'text-[30px]'
                                      : 'text-[24px]'
                                  }`}
                                  innerClassName="optical-legend"
                                />
                                {isMatchTeam && (
                                  <span
                                    style={{ fontFamily: LEGEND_FONT }}
                                    className="legend-trim shrink-0 text-[14px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
                                  >
                                    {hud.scenes.live}
                                  </span>
                                )}
                              </div>

                              {isSingleStandingsGroup && (
                                <div className="flex items-center justify-center gap-1.5">
                                  {form.length === 0 ? (
                                    <span
                                      style={{ fontFamily: LEGEND_FONT }}
                                      className="legend-trim text-[16px] font-bold text-white/30"
                                    >
                                      —
                                    </span>
                                  ) : (
                                    form.map((res, idx) => (
                                      <span
                                        key={`${row.team.id}-form-${idx}`}
                                        style={{ fontFamily: LEGEND_FONT }}
                                        className={`legend-trim flex h-[26px] w-[26px] items-center justify-center text-[14px] font-bold ${
                                          res === 'W'
                                            ? 'bg-emerald-500/25 text-emerald-300'
                                            : 'bg-rose-500/25 text-rose-300'
                                        }`}
                                      >
                                        {res}
                                      </span>
                                    ))
                                  )}
                                </div>
                              )}

                              <span
                                style={{ fontFamily: LEGEND_FONT }}
                                className={`legend-trim text-right font-normal text-white/75 tabular-nums ${
                                  denseRows ? 'text-[21px]' : 'text-[26px]'
                                }`}
                              >
                                {row.played}
                              </span>
                              <span
                                style={{ fontFamily: LEGEND_FONT }}
                                className={`legend-trim text-right font-bold text-[#22C55E] tabular-nums ${
                                  denseRows ? 'text-[21px]' : 'text-[26px]'
                                }`}
                              >
                                {row.wins}
                              </span>
                              <span
                                style={{ fontFamily: LEGEND_FONT }}
                                className={`legend-trim text-right font-normal text-rose-400 tabular-nums ${
                                  denseRows ? 'text-[21px]' : 'text-[26px]'
                                }`}
                              >
                                {row.losses}
                              </span>
                              <span
                                style={{ fontFamily: LEGEND_FONT }}
                                className={`legend-trim text-right font-bold tabular-nums ${
                                  denseRows ? 'text-[21px]' : 'text-[26px]'
                                } ${
                                  row.roundDiff > 0
                                    ? 'text-[#38BDF8]'
                                    : row.roundDiff < 0
                                    ? 'text-rose-400'
                                    : 'text-white/50'
                                }`}
                              >
                                {diffLabel}
                              </span>
                              <span
                                style={{ fontFamily: LEGEND_FONT }}
                                className={`legend-trim pr-1 text-right font-bold text-[#FFEE00] tabular-nums ${
                                  denseRows ? 'text-[25px]' : 'text-[32px]'
                                }`}
                              >
                                {row.points}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ) : bracketMode === 'ROUND_ROBIN_MATRIX' ? (
          /* Liquipedia-Style Round-Robin Staircase CrossTable Matrix */
          <div
            data-testid="bracket-round-robin-matrix"
            style={{
              gridTemplateColumns: `repeat(${Math.min(2, Math.max(1, roundRobinMatrices.length))}, minmax(0, 1fr))`,
            }}
            className="grid h-full min-h-0 gap-5"
          >
            {roundRobinMatrices.map((matrix) => (
              <RoundRobinMatrixPanel
                key={matrix.group.id}
                matrix={matrix}
                isDualGroup={roundRobinMatrices.length > 1}
              />
            ))}
          </div>
        ) : bracketMode === 'DOUBLE_ELIM_8' && doubleElimBracket ? (
          /* 8-Team Double Elimination: Upper Bracket + Lower Bracket + Grand Final */
          <div
            data-testid="bracket-double-elim-8"
            className="flex h-full min-h-0 w-full flex-col gap-3.5"
          >
            {/* TOP TIER: UPPER BRACKET (QF -> SF -> UB FINAL) + GRAND FINAL */}
            <section className="flex min-h-0 flex-[1.35] flex-col overflow-hidden rounded-none border border-white/14 bg-[#050A16]/68 px-4 py-3 backdrop-blur-[6px]">
              <div className="mb-2 flex shrink-0 items-center justify-between border-b border-white/12 pb-1.5">
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[17px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
                >
                  {hud.scenes.upperBracket}
                </span>
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[14px] font-bold uppercase tracking-[0.16em] text-white/60"
                >
                  {hud.scenes.grandFinal}
                </span>
              </div>
              <div className="grid min-h-0 flex-1 grid-cols-[1fr_24px_1fr_24px_1fr_28px_1.05fr] items-center">
                <div className="flex h-full flex-col justify-between gap-1.5">
                  {doubleElimBracket.upperQuarterfinals.map((node) => (
                    <PlayoffMatchCard key={node.id} node={node} ultraCompact />
                  ))}
                </div>
                <div className="pointer-events-none flex h-[80%] flex-col justify-around">
                  <div className="h-[34%] w-full border-y border-r border-white/20" />
                  <div className="h-[34%] w-full border-y border-r border-white/20" />
                </div>
                <div className="flex h-full flex-col justify-around gap-4">
                  {doubleElimBracket.upperSemifinals.map((node) => (
                    <PlayoffMatchCard key={node.id} node={node} compact />
                  ))}
                </div>
                <div className="pointer-events-none flex h-[54%] items-center">
                  <div className="h-full w-full border-y border-r border-white/25" />
                </div>
                <div className="flex h-full flex-col justify-center">
                  <PlayoffMatchCard node={doubleElimBracket.upperFinal} compact />
                </div>
                <div className="pointer-events-none flex items-center">
                  <div className="h-[2px] w-full bg-[#FFEE00]/55" />
                </div>
                <div className="flex h-full flex-col justify-center">
                  <PlayoffMatchCard node={doubleElimBracket.grandFinal} />
                </div>
              </div>
            </section>

            {/* BOTTOM TIER: LOWER BRACKET (LB R1 -> LB R2 -> LB SEMI -> LB FINAL) */}
            <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-none border border-white/14 bg-[#050A16]/68 px-4 py-3 backdrop-blur-[6px]">
              <div className="mb-2 flex shrink-0 items-center justify-between border-b border-white/12 pb-1.5">
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[17px] font-bold uppercase tracking-[0.16em] text-rose-400"
                >
                  {hud.scenes.lowerBracket}
                </span>
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[13px] font-bold uppercase tracking-[0.14em] text-white/45"
                >
                  {hud.scenes.lowerBracketFeedsFinal}
                </span>
              </div>
              <div className="grid min-h-0 flex-1 grid-cols-[1fr_24px_1fr_24px_1fr_24px_1fr] items-center">
                <div className="flex h-full flex-col justify-around gap-3">
                  {doubleElimBracket.lowerRound1.map((node) => (
                    <PlayoffMatchCard key={node.id} node={node} ultraCompact />
                  ))}
                </div>
                <div className="pointer-events-none flex h-full flex-col justify-around">
                  <div className="h-[2px] w-full bg-white/20" />
                  <div className="h-[2px] w-full bg-white/20" />
                </div>
                <div className="flex h-full flex-col justify-around gap-3">
                  {doubleElimBracket.lowerRound2.map((node) => (
                    <PlayoffMatchCard key={node.id} node={node} ultraCompact />
                  ))}
                </div>
                <div className="pointer-events-none flex h-[56%] items-center">
                  <div className="h-full w-full border-y border-r border-white/20" />
                </div>
                <div className="flex h-full flex-col justify-center">
                  <PlayoffMatchCard node={doubleElimBracket.lowerSemifinal} compact />
                </div>
                <div className="pointer-events-none flex items-center">
                  <div className="h-[2px] w-full bg-rose-400/50" />
                </div>
                <div className="flex h-full flex-col justify-center">
                  <PlayoffMatchCard node={doubleElimBracket.lowerFinal} compact />
                </div>
              </div>
            </section>
          </div>
        ) : (bracketMode === 'SWISS_8' || bracketMode === 'SWISS_16') && swissModel ? (
          /* Major-Style Swiss System (8 or 16 Teams) */
          <SwissStageBoard model={swissModel} />
        ) : bracketMode === 'GSL' ? (
          /* GSL Double-Elimination Group Brackets */
          <div
            data-testid="bracket-gsl-grid"
            style={{
              gridTemplateColumns: `repeat(${Math.min(2, Math.max(1, gslBrackets.length))}, minmax(0, 1fr))`,
            }}
            className="grid h-full min-h-0 gap-5"
          >
            {gslBrackets.map((gsl) => (
              <GslGroupColumn key={gsl.group.id} gsl={gsl} />
            ))}
          </div>
        ) : bracketMode === 'SINGLE_ELIM_4' ? (
          /* 4-Team Single Elimination: Semifinals -> Grand Final */
          <div
            data-testid="bracket-single-elim-4"
            className="grid h-full min-h-0 grid-cols-[1fr_96px_1fr] items-center px-4"
          >
            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title="SEMIFINALS" accent />
              <div className="flex flex-1 flex-col justify-around gap-10">
                {playoffBracket.semifinals.map((node) => (
                  <PlayoffMatchCard key={node.id} node={node} />
                ))}
              </div>
            </div>

            <div className="pointer-events-none flex h-[440px] items-center justify-center pt-10">
              <div className="h-[380px] w-full border-y border-r border-[#FFEE00]/45" />
            </div>

            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title={hud.scenes.grandFinal} accent />
              <div className="flex flex-1 flex-col justify-center">
                <PlayoffMatchCard node={playoffBracket.grandFinal} />
              </div>
            </div>
          </div>
        ) : (
          /* 8-Team Single Elimination: Quarterfinals -> Semifinals -> Grand Final */
          <div
            data-testid="bracket-single-elim-8"
            className="grid h-full min-h-0 grid-cols-[1fr_52px_1fr_52px_1fr] items-center"
          >
            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title="QUARTERFINALS" accent />
              <div className="flex flex-1 flex-col justify-between gap-3">
                {playoffBracket.quarterfinals.map((node) => (
                  <PlayoffMatchCard key={node.id} node={node} compact />
                ))}
              </div>
            </div>

            <div className="pointer-events-none flex h-[640px] flex-col items-center justify-around pt-10">
              <div className="h-[200px] w-full border-y border-r border-white/20" />
              <div className="h-[200px] w-full border-y border-r border-white/20" />
            </div>

            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title="SEMIFINALS" accent />
              <div className="flex flex-1 flex-col justify-around gap-8">
                {playoffBracket.semifinals.map((node) => (
                  <PlayoffMatchCard key={node.id} node={node} />
                ))}
              </div>
            </div>

            <div className="pointer-events-none flex h-[440px] items-center justify-center pt-10">
              <div className="h-[360px] w-full border-y border-r border-[#FFEE00]/45" />
            </div>

            <div className="flex h-full flex-col justify-between">
              <BracketColumnTitle title={hud.scenes.grandFinal} accent />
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
