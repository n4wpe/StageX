import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import { useHudTranslation } from '../../context/LanguageContext';
import type { HudTranslationCatalog } from '../../i18n/types';
import {
  FREEZETIME_SUBPANEL_EXIT_MS,
  resolveScoreboardShortTag,
  type FreezetimeRotationPanelId,
} from '../../utils/stagexLogic';
import type {
  EconomyTrendModel,
  MultiClutchTallyModel,
  OpenerEfficiencyModel,
  TeamBuyTier,
  TeamUtilsImpactModel,
  TopFraggersH2HModel,
} from '../../utils/freezetimePanelsLogic';
import { hexWithOpacityPct, resolveHudTheme } from '../../utils/hudTheme';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from '../../utils/hudEasingPresets';
import {
  resolveGsiTimeoutSide,
  useTimeoutHudChoreography,
} from '../../utils/timeoutHudChoreography';
import {
  scheduleUnthrottledTimeout,
  triggerUnthrottledReveal,
} from '../../utils/unthrottledTicker';
import { SquareWarpText } from '../shared/SquareWarpText';
import { HudComponentAnchor } from './HudComponentAnchor';
import { useFreezetimeSubPanelSchedule } from './useFreezetimeSubPanelSchedule';

// TODO: Insert Mockplus SVG/CSS layout here - 706px Freezetime Category Stat Panels (Opener Efficiency, Economy Trend, Multi & Clutch, Top Fraggers H2H, Team Utils Impact)

type StatPanelId = Exclude<FreezetimeRotationPanelId, 'ROUND_HISTORY'>;

const ZERO_METRIC_TRIM_STYLE: React.CSSProperties = {
  lineHeight: 1,
  padding: 0,
  margin: 0,
  textBoxTrim: 'trim-both',
  textBoxEdge: 'cap alphabetic',
};

const CAP_23_STYLE: React.CSSProperties = {
  ...ZERO_METRIC_TRIM_STYLE,
  fontSize: 'calc(23px / var(--legend-cap-ratio, 0.7))',
};

const CAP_17_STYLE: React.CSSProperties = {
  ...ZERO_METRIC_TRIM_STYLE,
  fontSize: 'calc(17px / var(--legend-cap-ratio, 0.7))',
};

const CAP_13_STYLE: React.CSSProperties = {
  ...ZERO_METRIC_TRIM_STYLE,
  fontSize: 'calc(13px / var(--legend-cap-ratio, 0.7))',
};

const PANEL_HEIGHT_BY_ID: Record<StatPanelId, number> = {
  OPENER_EFFICIENCY: 170,
  ECONOMY_TREND: 233,
  MULTI_CLUTCH: 193,
  TOP_FRAGGERS_H2H: 321,
  TEAM_UTILS_IMPACT: 233,
};

function isStatPanelId(panel: string | null | undefined): panel is StatPanelId {
  return (
    panel === 'OPENER_EFFICIENCY' ||
    panel === 'ECONOMY_TREND' ||
    panel === 'MULTI_CLUTCH' ||
    panel === 'TOP_FRAGGERS_H2H' ||
    panel === 'TEAM_UTILS_IMPACT'
  );
}

const PlayerSilhouetteSvg: React.FC = () => (
  <svg
    viewBox="0 0 120 150"
    aria-hidden="true"
    className="h-[190px] w-[142px] opacity-30"
  >
    <circle cx="60" cy="44" r="24" fill="#0B0C10" />
    <path
      d="M16 148C18 106 34 86 60 86C86 86 102 106 104 148Z"
      fill="#0B0C10"
    />
  </svg>
);

const StandardHeaderRow: React.FC<{
  title: string;
  leftTag: string;
  rightTag: string;
  testIdPrefix: string;
}> = ({ title, leftTag, rightTag, testIdPrefix }) => (
  <>
    {/* Left Team Tag centered around x = 172px */}
    <div className="absolute top-[17px] left-[132px] flex h-[23px] w-[80px] items-center justify-center">
      <SquareWarpText
        text={leftTag}
        align="center"
        availableWidthPx={80}
        sidePaddingPx={0}
        testId={`${testIdPrefix}-left-tag`}
        containerClassName="h-full w-full"
        style={CAP_23_STYLE}
        className="font-legend font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
        innerClassName="optical-legend"
      />
    </div>

    {/* Universal Centered Title at top: 10px (constrained between left/right team tags at 212..494px) */}
    <div className="absolute top-[10px] right-0 left-0 flex h-[30px] items-center justify-center">
      <SquareWarpText
        text={title}
        align="center"
        availableWidthPx={268}
        sidePaddingPx={0}
        testId={`${testIdPrefix}-title`}
        containerClassName="h-full w-[268px]"
        style={ZERO_METRIC_TRIM_STYLE}
        className="font-legend legend-cap-28 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
      />
    </div>

    {/* Right Team Tag centered around x = 534px */}
    <div className="absolute top-[17px] right-[132px] flex h-[23px] w-[80px] items-center justify-center">
      <SquareWarpText
        text={rightTag}
        align="center"
        availableWidthPx={80}
        sidePaddingPx={0}
        testId={`${testIdPrefix}-right-tag`}
        containerClassName="h-full w-full"
        style={CAP_23_STYLE}
        className="font-legend font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
        innerClassName="optical-legend"
      />
    </div>
  </>
);

function formatBuyTierShortLabel(
  tier: TeamBuyTier,
  buyLabels: HudTranslationCatalog['buyCondition'],
): string {
  if (tier === 'FULL') return buyLabels.fullShort;
  if (tier === 'SEMI') return buyLabels.semiShort;
  return buyLabels.ecoShort;
}

const OpenerEfficiencyBody: React.FC<{
  model: OpenerEfficiencyModel;
  leftTag: string;
  rightTag: string;
  labels: HudTranslationCatalog['freezetimePanels'];
}> = ({ model, leftTag, rightTag, labels }) => (
  <div data-testid="freezetime-panel-opener-efficiency" className="relative h-[170px] w-[706px]">
    {/* Universal Header Title (top: 10px) */}
    <div className="absolute top-[10px] right-0 left-0 flex h-[30px] items-center justify-center">
      <SquareWarpText
        text={labels.openerEfficiencyTitle}
        align="center"
        availableWidthPx={660}
        sidePaddingPx={0}
        testId="opener-efficiency-title"
        containerClassName="h-full w-[660px]"
        style={ZERO_METRIC_TRIM_STYLE}
        className="font-legend legend-cap-28 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
      />
    </div>

    {/* Outer Left Team Tag (x = 23px, y = 67px) */}
    <div className="absolute top-[67px] left-[23px] flex h-[23px] w-[78px] items-center justify-start">
      <SquareWarpText
        text={leftTag}
        align="left"
        availableWidthPx={78}
        sidePaddingPx={0}
        testId="opener-efficiency-left-tag"
        containerClassName="h-full w-full"
        style={CAP_23_STYLE}
        className="font-legend font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
        innerClassName="optical-legend"
      />
    </div>

    {/* Outer Right Team Tag (right = 23px, y = 67px) */}
    <div className="absolute top-[67px] right-[23px] flex h-[23px] w-[78px] items-center justify-end">
      <SquareWarpText
        text={rightTag}
        align="right"
        availableWidthPx={78}
        sidePaddingPx={0}
        testId="opener-efficiency-right-tag"
        containerClassName="h-full w-full"
        style={CAP_23_STYLE}
        className="font-legend font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
        innerClassName="optical-legend"
      />
    </div>

    {/* Row 1: OPK / OPD (y = 66px) */}
    <div className="absolute top-[66px] left-[138px] grid h-[23px] w-[430px] grid-cols-[68px_1fr_68px] items-center">
      <span
        data-testid="opener-efficiency-opk-left"
        style={CAP_23_STYLE}
        className="text-center font-legend font-normal text-[#FFFFFF] tabular-nums"
      >
        {model.leftOpkLabel}
      </span>
      <SquareWarpText
        text={labels.opkOpdLabel}
        align="center"
        availableWidthPx={286}
        sidePaddingPx={4}
        containerClassName="h-full w-full"
        style={CAP_23_STYLE}
        className="font-legend font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
      />
      <span
        data-testid="opener-efficiency-opk-right"
        style={CAP_23_STYLE}
        className="text-center font-legend font-normal text-[#FFFFFF] tabular-nums"
      >
        {model.rightOpkLabel}
      </span>
    </div>

    {/* Horizontal Divider (x = 159..549, w = 390px, y = 108px) */}
    <div className="absolute top-[108px] left-[159px] h-[1px] w-[390px] bg-[#FFFFFF]" />

    {/* Row 2: 5V4 CONVERSION % (y = 127px) */}
    <div className="absolute top-[127px] left-[138px] grid h-[23px] w-[430px] grid-cols-[68px_1fr_68px] items-center">
      <span
        data-testid="opener-efficiency-conv-left"
        style={CAP_23_STYLE}
        className="text-center font-legend font-normal text-[#FFFFFF] tabular-nums"
      >
        {model.left5v4ConvPct}
      </span>
      <SquareWarpText
        text={labels.conv5v4Label}
        align="center"
        availableWidthPx={286}
        sidePaddingPx={4}
        containerClassName="h-full w-full"
        style={CAP_23_STYLE}
        className="font-legend font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
      />
      <span
        data-testid="opener-efficiency-conv-right"
        style={CAP_23_STYLE}
        className="text-center font-legend font-normal text-[#FFFFFF] tabular-nums"
      >
        {model.right5v4ConvPct}
      </span>
    </div>
  </div>
);

const EconomyTrendBody: React.FC<{
  model: EconomyTrendModel;
  leftTag: string;
  rightTag: string;
  labels: HudTranslationCatalog['freezetimePanels'];
  buyLabels: HudTranslationCatalog['buyCondition'];
}> = ({ model, leftTag, rightTag, labels, buyLabels }) => (
  <div data-testid="freezetime-panel-economy-trend" className="relative h-[233px] w-[706px]">
    <StandardHeaderRow
      title={labels.economyTrendTitle}
      leftTag={leftTag}
      rightTag={rightTag}
      testIdPrefix="economy-trend"
    />

    {/* Subtitle (y = 50px) */}
    <div className="absolute top-[50px] right-0 left-0 flex h-[16px] items-center justify-center">
      <SquareWarpText
        text={labels.teamBuysLast5}
        align="center"
        availableWidthPx={620}
        sidePaddingPx={0}
        containerClassName="h-full w-[620px]"
        style={CAP_13_STYLE}
        className="font-legend font-medium uppercase tracking-[0.03em] text-[#FFFFFF]"
      />
    </div>

    {/* 5 Rows (28px vertical pitch starting at y = 84px) */}
    <div className="absolute top-[84px] right-0 left-0 flex flex-col">
      {model.rows.map((row) => (
        <div
          key={row.roundNumber}
          data-testid={`economy-trend-row-${row.roundNumber}`}
          data-current-round={String(row.isCurrentRound)}
          className="relative h-[28px] w-full"
        >
          <div className="absolute top-0 left-[132px] flex h-[16px] w-[80px] items-center justify-center">
            <SquareWarpText
              text={formatBuyTierShortLabel(row.leftBuy, buyLabels)}
              align="center"
              availableWidthPx={78}
              sidePaddingPx={0}
              containerClassName="h-full w-full"
              style={CAP_13_STYLE}
              className={`font-legend uppercase tracking-[0.02em] text-[#FFFFFF] ${
                row.isCurrentRound ? 'font-bold' : 'font-normal'
              }`}
            />
          </div>
          <span
            style={CAP_13_STYLE}
            className={`absolute top-0 left-[313px] flex w-[80px] items-center justify-center font-legend text-[#FFFFFF] tabular-nums ${
              row.isCurrentRound ? 'font-bold' : 'font-normal'
            }`}
          >
            {row.roundNumber}
          </span>
          <div className="absolute top-0 right-[132px] flex h-[16px] w-[80px] items-center justify-center">
            <SquareWarpText
              text={formatBuyTierShortLabel(row.rightBuy, buyLabels)}
              align="center"
              availableWidthPx={78}
              sidePaddingPx={0}
              containerClassName="h-full w-full"
              style={CAP_13_STYLE}
              className={`font-legend uppercase tracking-[0.02em] text-[#FFFFFF] ${
                row.isCurrentRound ? 'font-bold' : 'font-normal'
              }`}
            />
          </div>
        </div>
      ))}
    </div>
  </div>
);

const MultiClutchBody: React.FC<{
  model: MultiClutchTallyModel;
  leftTag: string;
  rightTag: string;
  labels: HudTranslationCatalog['freezetimePanels'];
}> = ({ model, leftTag, rightTag, labels }) => {
  const multiRows = [
    { key: '2k', label: `2K: ${model.k2Left}-${model.k2Right}` },
    { key: '3k', label: `3K: ${model.k3Left}-${model.k3Right}` },
    { key: '4k', label: `4K: ${model.k4Left}-${model.k4Right}` },
    { key: '5k', label: `5K: ${model.k5Left}-${model.k5Right}` },
  ];

  const clutchRows = [
    {
      key: '1v2',
      label: `${labels.clutches1v2}: ${model.clutch1v2Left}-${model.clutch1v2Right}`,
    },
    {
      key: '1v3',
      label: `${labels.clutches1v3Plus}: ${model.clutch1v3PlusLeft}-${model.clutch1v3PlusRight}`,
    },
  ];

  const localizedSubtitle =
    model.subtitle === 'THE SERIES SO FAR' ? labels.seriesSoFar : labels.thisMap;

  return (
    <div data-testid="freezetime-panel-multi-clutch" className="relative h-[193px] w-[706px]">
      <StandardHeaderRow
        title={labels.multiClutchTitle}
        leftTag={leftTag}
        rightTag={rightTag}
        testIdPrefix="multi-clutch"
      />

      {/* Dynamic Scope Subtitle ("THIS MAP" or "THE SERIES SO FAR") */}
      <div className="absolute top-[48px] right-0 left-0 flex h-[20px] items-center justify-center">
        <SquareWarpText
          text={localizedSubtitle}
          align="center"
          availableWidthPx={480}
          sidePaddingPx={0}
          testId="multi-clutch-subtitle"
          containerClassName="h-full w-[480px]"
          style={CAP_17_STYLE}
          className="font-legend font-medium uppercase tracking-[0.03em] text-[#FFFFFF]"
        />
      </div>

      {/* Left Multi-Kill Column (centered around x = 172px, 28px pitch from y = 84px) */}
      <div className="absolute top-[84px] left-[92px] flex w-[160px] flex-col">
        {multiRows.map((item) => (
          <div
            key={item.key}
            data-testid={`multi-clutch-${item.key}`}
            className="flex h-[28px] items-start justify-center"
          >
            <span
              style={CAP_13_STYLE}
              className="font-legend font-medium uppercase tracking-[0.02em] text-[#FFFFFF] tabular-nums"
            >
              {item.label}
            </span>
          </div>
        ))}
      </div>

      {/* Right Clutch Column (centered around x = 534px, 28px pitch from y = 84px) */}
      <div className="absolute top-[84px] right-[72px] flex w-[200px] flex-col">
        {clutchRows.map((item) => (
          <div
            key={item.key}
            data-testid={`multi-clutch-${item.key}`}
            className="flex h-[28px] items-start justify-center"
          >
            <SquareWarpText
              text={item.label}
              align="center"
              availableWidthPx={196}
              sidePaddingPx={0}
              containerClassName="h-[16px] w-full"
              style={CAP_13_STYLE}
              className="font-legend font-medium uppercase tracking-[0.02em] text-[#FFFFFF] tabular-nums"
            />
          </div>
        ))}
      </div>
    </div>
  );
};

const PortraitColumn: React.FC<{
  side: 'left' | 'right';
  name: string;
  avatarUrl?: string;
}> = ({ side, name, avatarUrl }) => (
  <div
    data-testid={`top-fraggers-portrait-${side}`}
    className={`absolute top-[60px] h-[261px] w-[158px] overflow-hidden rounded-none ${
      side === 'left' ? 'left-0' : 'right-0'
    }`}
  >
    {/* Figma Horizontal White Spotlight Gradient Backdrop */}
    <div
      aria-hidden="true"
      style={{
        background:
          'linear-gradient(270deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.45) 25%, rgba(255,255,255,0.92) 50%, rgba(255,255,255,0.45) 75%, rgba(255,255,255,0) 100%)',
      }}
      className="pointer-events-none absolute inset-0"
    />

    {avatarUrl ? (
      <img
        src={avatarUrl}
        alt={name}
        className="relative z-10 h-full w-full object-cover object-top"
        draggable={false}
      />
    ) : (
      <div className="relative z-10 flex h-full w-full items-end justify-center pb-[18px]">
        <PlayerSilhouetteSvg />
      </div>
    )}

    {/* Subtle bottom gradient for guaranteed white nickname legibility */}
    <div
      aria-hidden="true"
      style={{
        background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.82) 100%)',
      }}
      className="pointer-events-none absolute right-0 bottom-0 left-0 z-20 h-[78px]"
    />

    <div className="absolute right-[8px] bottom-[20px] left-[8px] z-30 flex h-[32px] items-center justify-center">
      <SquareWarpText
        text={name}
        align="center"
        availableWidthPx={142}
        sidePaddingPx={0}
        testId={`top-fraggers-name-${side}`}
        containerClassName="h-full w-full"
        style={{
          fontSize: 'calc(23px / var(--legend-cap-ratio, 0.7))',
          lineHeight: 1.15,
        }}
        className="font-legend font-medium uppercase tracking-[0.02em] text-[#FFFFFF]"
        innerClassName="optical-legend"
      />
    </div>
  </div>
);

const TopFraggersH2HBody: React.FC<{
  model: TopFraggersH2HModel;
  leftTag: string;
  rightTag: string;
  labels: HudTranslationCatalog['freezetimePanels'];
}> = ({ model, leftTag, rightTag, labels }) => {
  const rows = [
    { key: 'kills', label: labels.killsInMap, left: model.left.kills, right: model.right.kills },
    { key: 'deaths', label: labels.deathsInMap, left: model.left.deaths, right: model.right.deaths },
    { key: 'adr', label: labels.adr, left: model.left.adr, right: model.right.adr },
    { key: 'hs', label: labels.headshotPct, left: model.left.hsPct, right: model.right.hsPct },
    {
      key: 'multikill',
      label: labels.multikillRounds,
      left: model.left.multikillRounds,
      right: model.right.multikillRounds,
    },
    {
      key: 'opk',
      label: labels.openingKills,
      left: model.left.openingKills,
      right: model.right.openingKills,
    },
  ];

  return (
    <div data-testid="freezetime-panel-top-fraggers" className="relative h-[321px] w-[706px]">
      <StandardHeaderRow
        title={labels.topFraggersTitle}
        leftTag={leftTag}
        rightTag={rightTag}
        testIdPrefix="top-fraggers"
      />

      <PortraitColumn
        side="left"
        name={model.left.name}
        avatarUrl={model.left.avatarUrl}
      />

      {/* Center 6-Row Stat Table (x = 158..548, w = 390px, 44px row height, 1px white dividers) */}
      <div className="absolute top-[56px] left-[158px] flex w-[390px] flex-col">
        {rows.map((row, idx) => (
          <div
            key={row.key}
            data-testid={`top-fraggers-row-${row.key}`}
            className={`grid h-[44px] w-full grid-cols-[54px_1fr_54px] items-center ${
              idx < rows.length - 1 ? 'border-b border-[#FFFFFF]' : ''
            }`}
          >
            <span
              data-testid={`top-fraggers-${row.key}-left`}
              style={CAP_23_STYLE}
              className="text-center font-legend font-normal text-[#FFFFFF] tabular-nums"
            >
              {row.left}
            </span>
            <SquareWarpText
              text={row.label}
              align="center"
              availableWidthPx={274}
              sidePaddingPx={4}
              containerClassName="h-[26px] w-full"
              style={CAP_23_STYLE}
              className="font-legend font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
            />
            <span
              data-testid={`top-fraggers-${row.key}-right`}
              style={CAP_23_STYLE}
              className="text-center font-legend font-normal text-[#FFFFFF] tabular-nums"
            >
              {row.right}
            </span>
          </div>
        ))}
      </div>

      <PortraitColumn
        side="right"
        name={model.right.name}
        avatarUrl={model.right.avatarUrl}
      />
    </div>
  );
};

const TeamUtilsImpactBody: React.FC<{
  model: TeamUtilsImpactModel;
  leftTag: string;
  rightTag: string;
  labels: HudTranslationCatalog['freezetimePanels'];
}> = ({ model, leftTag, rightTag, labels }) => {
  const numericRows = [
    {
      key: 'util-dmg',
      label: labels.utilityDamage,
      left: model.leftUtilDamage,
      right: model.rightUtilDamage,
    },
    {
      key: 'enemies-flashed',
      label: labels.enemiesFlashed,
      left: model.leftEnemiesFlashed,
      right: model.rightEnemiesFlashed,
    },
    {
      key: 'flash-assists',
      label: labels.flashAssists,
      left: model.leftFlashAssists,
      right: model.rightFlashAssists,
    },
  ];

  return (
    <div data-testid="freezetime-panel-team-utils" className="relative h-[233px] w-[706px]">
      <StandardHeaderRow
        title={labels.teamUtilsTitle}
        leftTag={leftTag}
        rightTag={rightTag}
        testIdPrefix="team-utils"
      />

      {/* 4-Row Stat Table (x = 26..680, w = 654px, 44px row height, 3 x 1px white dividers) */}
      <div className="absolute top-[56px] left-[26px] flex w-[654px] flex-col">
        {numericRows.map((row) => (
          <div
            key={row.key}
            data-testid={`team-utils-row-${row.key}`}
            className="grid h-[44px] w-full grid-cols-[190px_1fr_190px] items-center border-b border-[#FFFFFF]"
          >
            <span
              data-testid={`team-utils-${row.key}-left`}
              style={CAP_23_STYLE}
              className="pl-[86px] text-center font-legend font-normal text-[#FFFFFF] tabular-nums"
            >
              {row.left}
            </span>
            <SquareWarpText
              text={row.label}
              align="center"
              availableWidthPx={266}
              sidePaddingPx={4}
              containerClassName="h-[26px] w-full"
              style={CAP_23_STYLE}
              className="font-legend font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
            />
            <span
              data-testid={`team-utils-${row.key}-right`}
              style={CAP_23_STYLE}
              className="pr-[86px] text-center font-legend font-normal text-[#FFFFFF] tabular-nums"
            >
              {row.right}
            </span>
          </div>
        ))}

        {/* Row 4: UTIL IMPACT LEADER */}
        <div
          data-testid="team-utils-row-leader"
          className="grid h-[44px] w-full grid-cols-[190px_1fr_190px] items-center"
        >
          <div className="flex h-[32px] w-full items-center justify-center pl-[34px] pr-[8px]">
            <SquareWarpText
              text={model.leftLeaderName}
              align="center"
              availableWidthPx={148}
              sidePaddingPx={0}
              testId="team-utils-leader-left"
              containerClassName="h-full w-full"
              style={{
                fontSize: 'calc(23px / var(--legend-cap-ratio, 0.7))',
                lineHeight: 1.15,
              }}
              className="font-legend font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
              innerClassName="optical-legend"
            />
          </div>
          <SquareWarpText
            text={labels.utilImpactLeader}
            align="center"
            availableWidthPx={266}
            sidePaddingPx={4}
            containerClassName="h-[26px] w-full"
            style={CAP_23_STYLE}
            className="font-legend font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
          />
          <div className="flex h-[32px] w-full items-center justify-center pr-[34px] pl-[8px]">
            <SquareWarpText
              text={model.rightLeaderName}
              align="center"
              availableWidthPx={148}
              sidePaddingPx={0}
              testId="team-utils-leader-right"
              containerClassName="h-full w-full"
              style={{
                fontSize: 'calc(23px / var(--legend-cap-ratio, 0.7))',
                lineHeight: 1.15,
              }}
              className="font-legend font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
              innerClassName="optical-legend"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export const FreezetimeStatPanels: React.FC = () => {
  const { live, branding, normalizedHud, overlayFlags, timeoutState } = useStageX();
  const { standardHudHidden } = useTimeoutHudChoreography();
  const freezetimeSchedule = useFreezetimeSubPanelSchedule();
  const { hud } = useHudTranslation();

  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);

  const gsiTimeoutSide = resolveGsiTimeoutSide(
    live.round.phaseCountdownType,
    live.round.phase,
  );
  const resolvedCallingSide = timeoutState.isActive
    ? timeoutState.callingSide
    : gsiTimeoutSide;
  const isTacticalTimeoutActive =
    (timeoutState.isActive || gsiTimeoutSide !== null) &&
    resolvedCallingSide !== 'PAUSED' &&
    resolvedCallingSide !== 'ADMIN_PAUSE';

  const manualForcedPanel =
    overlayFlags.testFreezetimePanel &&
    overlayFlags.testFreezetimePanel !== 'AUTO' &&
    isStatPanelId(overlayFlags.testFreezetimePanel)
      ? overlayFlags.testFreezetimePanel
      : null;

  const scheduledStatPanel =
    !standardHudHidden &&
    !isTacticalTimeoutActive &&
    !overlayFlags.showRoundHistory &&
    !freezetimeSchedule.isWaitingForOtExit &&
    isStatPanelId(freezetimeSchedule.activePanel)
      ? freezetimeSchedule.activePanel
      : null;

  const activeStatPanel: StatPanelId | null = isTacticalTimeoutActive
    ? null
    : manualForcedPanel ?? scheduledStatPanel;
  const isVisible = activeStatPanel !== null;

  const [renderedPanelId, setRenderedPanelId] = useState<StatPanelId | null>(activeStatPanel);
  const [entered, setEntered] = useState<boolean>(false);
  const cancelUnmountRef = useRef<(() => void) | null>(null);
  const cancelRevealRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (cancelUnmountRef.current) {
      cancelUnmountRef.current();
      cancelUnmountRef.current = null;
    }
    if (cancelRevealRef.current) {
      cancelRevealRef.current();
      cancelRevealRef.current = null;
    }

    if (activeStatPanel) {
      setRenderedPanelId(activeStatPanel);
      cancelRevealRef.current = triggerUnthrottledReveal(() => {
        setEntered(true);
      });
    } else {
      setEntered(false);
      cancelUnmountRef.current = scheduleUnthrottledTimeout(() => {
        cancelUnmountRef.current = null;
        setRenderedPanelId(null);
      }, FREEZETIME_SUBPANEL_EXIT_MS + 60);
    }

    return () => {
      if (cancelUnmountRef.current) {
        cancelUnmountRef.current();
        cancelUnmountRef.current = null;
      }
      if (cancelRevealRef.current) {
        cancelRevealRef.current();
        cancelRevealRef.current = null;
      }
    };
  }, [activeStatPanel]);

  if (!renderedPanelId) {
    return null;
  }

  const panelHeightPx = PANEL_HEIGHT_BY_ID[renderedPanelId];
  const panelBgColor = hexWithOpacityPct(
    hudTheme.cardSurfaceColor,
    hudTheme.overlaysBgOpacity,
    1,
  );
  const leftShortTag = resolveScoreboardShortTag(normalizedHud.leftTeam.meta);
  const rightShortTag = resolveScoreboardShortTag(normalizedHud.rightTeam.meta);
  const bundle = freezetimeSchedule.panelsBundle;

  return (
    <HudComponentAnchor anchor="top-center" zIndex={24}>
      <div
        data-testid="hud-freezetime-stat-panel-clipper"
        style={{
          top: '86px',
          height: `${panelHeightPx + 6}px`,
        }}
        className="pointer-events-none absolute left-1/2 z-24 w-[706px] -translate-x-1/2 overflow-hidden select-none"
      >
        <section
          data-testid="hud-freezetime-stat-panel"
          data-panel-id={renderedPanelId}
          data-visible={String(isVisible)}
          data-entered={String(entered)}
          style={{
            height: `${panelHeightPx}px`,
            backgroundColor: panelBgColor,
            transform: entered ? 'translate3d(0, 0%, 0)' : 'translate3d(0, -104%, 0)',
            opacity: entered ? 1 : 0,
            transitionProperty: 'transform, opacity',
            transitionDuration: `${entered ? 450 : FREEZETIME_SUBPANEL_EXIT_MS}ms`,
            transitionTimingFunction: entered ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
          }}
          className="relative w-[706px] rounded-none border-0 shadow-none"
        >
          {renderedPanelId === 'OPENER_EFFICIENCY' && (
            <OpenerEfficiencyBody
              model={bundle.openerEfficiency}
              leftTag={leftShortTag}
              rightTag={rightShortTag}
              labels={hud.freezetimePanels}
            />
          )}
          {renderedPanelId === 'ECONOMY_TREND' && (
            <EconomyTrendBody
              model={bundle.economyTrend}
              leftTag={leftShortTag}
              rightTag={rightShortTag}
              labels={hud.freezetimePanels}
              buyLabels={hud.buyCondition}
            />
          )}
          {renderedPanelId === 'MULTI_CLUTCH' && (
            <MultiClutchBody
              model={bundle.multiClutch}
              leftTag={leftShortTag}
              rightTag={rightShortTag}
              labels={hud.freezetimePanels}
            />
          )}
          {renderedPanelId === 'TOP_FRAGGERS_H2H' && (
            <TopFraggersH2HBody
              model={bundle.topFraggersH2H}
              leftTag={leftShortTag}
              rightTag={rightShortTag}
              labels={hud.freezetimePanels}
            />
          )}
          {renderedPanelId === 'TEAM_UTILS_IMPACT' && (
            <TeamUtilsImpactBody
              model={bundle.teamUtilsImpact}
              leftTag={leftShortTag}
              rightTag={rightShortTag}
              labels={hud.freezetimePanels}
            />
          )}
        </section>
      </div>
    </HudComponentAnchor>
  );
};
