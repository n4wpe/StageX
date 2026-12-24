import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Calendar,
  Check,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Globe,
  ListChecks,
  Minus,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Swords,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { ForfeitWinnerSlot, HudTeamOrderMode, SeriesFormat, TeamSide, VetoSidePick, VetoStep } from '../../types/stagex';
import {
  ACTIVE_DUTY_MAPS,
  MAP_DEFAULT_WIN_LABEL_PRESETS,
  MAP_DISPLAY_NAMES,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
} from '../../utils/defaultData';
import { resolveTeamLogoBgColor } from '../../utils/logoColorMode';
import {
  resolveVetoSidePickTeamId,
  resolveVetoStepPickerSlot,
  resolveVetoStepSidePickerSlot,
} from '../../utils/mapVetoLogic';
import { normalizeHudTeamOrder, resolveMapScreenshot, sortMapIdsAlphabetically } from '../../utils/stagexLogic';
import { formatHotkeyDisplay } from '../../utils/hotkeys';
import {
  buildHideAllHudComponentsPatch,
  buildTriggerHudComponentPatch,
} from '../../utils/hudComponentTriggers';
import {
  buildWebVetoInviteUrls,
  getCurrentVetoTurn,
  getTeamBySlot,
} from '../../utils/webVetoEngine';
import { TeamLogo } from '../shared/TeamLogo';
import { LiveGsiPlayerScanner } from '../shared/LiveGsiPlayerScanner';
import { DraftInput } from '../shared/DraftInput';
import {
  AdminSubNav,
  usePersistedSubTab,
  type AdminSubNavItem,
} from '../shared/AdminSubNav';
import { AssignPlayerSlotsModal } from '../shared/AssignPlayerSlotsModal';
import type { StageXRoute } from '../shared/TopSwitcherBar';
import { ForfeitControlCard } from './ForfeitControlCard';
import { HudDisplayOptionsPanel } from './HudDisplayOptionsPanel';
import { LabelTeamStylesSection } from './LabelTeamStylesSection';

type MatchDeckId = 'setup' | 'veto' | 'styles' | 'scanner';
const MATCH_SUBNAV_IDS: readonly MatchDeckId[] = ['setup', 'veto', 'styles', 'scanner'] as const;

export function MatchOverlaysTab({ onNavigate }: { onNavigate?: (route: StageXRoute) => void } = {}) {
  const {
    fixtures,
    activeFixtureId,
    live,
    tournament,
    matchConfig,
    updateMatchConfig,
    setVetoStepDefaultWin,
    swapSides,
    updateVetoStep,
    addVetoStep,
    removeVetoStep,
    reorderVetoStep,
    resetVetoSteps,
    replayVetoAnimation,
    overlayFlags,
    updateOverlayFlags,
    audioConfig,
    updateAudioConfig,
    hydratedTeamA,
    hydratedTeamB,
    webVetoSession,
    webVetoRoom,
    webVetoPresence,
    webVetoTransportMode,
    publishMatchToWebVeto,
    resetPublishedWebVeto,
    triggerWebVetoCoinToss,
    screenshotGameVersion,
    sharedPreferences,
  } = useStageX();
  const { ui, tr } = useUiTranslation();
  const swapSidesHotkeyLabel =
    (sharedPreferences.hotkeysEnabled ?? true) && sharedPreferences.hotkeys?.swapSides
      ? formatHotkeyDisplay(sharedPreferences.hotkeys.swapSides)
      : '';

  const [isPublishingVeto, setIsPublishingVeto] = useState(false);
  const [isResettingWebVeto, setIsResettingWebVeto] = useState(false);
  const [vetoNotice, setVetoNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedLinkKey, setCopiedLinkKey] = useState<'A' | 'B' | 'SPEC' | null>(null);

  const webVetoLinks = webVetoSession
    ? buildWebVetoInviteUrls(
        webVetoSession.baseUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
        webVetoSession.roomId,
        webVetoSession.tokens,
      )
    : null;

  const copyVetoLink = async (key: 'A' | 'B' | 'SPEC', url: string, label: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkKey(key);
      setVetoNotice({ kind: 'ok', text: tr(`Copied ${label}`, `已复制 ${label}`) });
      window.setTimeout(() => {
        setCopiedLinkKey((curr) => (curr === key ? null : curr));
      }, 2000);
    } catch {
      setVetoNotice({
        kind: 'err',
        text: tr('Clipboard access blocked — copy link manually.', '剪贴板访问受限，请手动复制链接。'),
      });
    }
  };

  const handlePublishWebVeto = async () => {
    if (isPublishingVeto) return;
    setIsPublishingVeto(true);
    setVetoNotice(null);
    try {
      const res = await publishMatchToWebVeto();
      if (res.ok && res.session) {
        setVetoNotice({
          kind: 'ok',
          text: tr(
            `Published Web Veto Room ${res.session.roomId} (${
              webVetoTransportMode === 'SUPABASE' ? 'Supabase Cloud' : 'Local Relay'
            })`,
            `已发布网页 BP 房间 ${res.session.roomId}（${
              webVetoTransportMode === 'SUPABASE' ? 'Supabase 云端' : '本地中继'
            }）`,
          ),
        });
      } else {
        setVetoNotice({
          kind: 'err',
          text:
            res.error ??
            tr(
              'Published locally, but cloud sync reported an error.',
              '已在本地发布，但云端同步返回错误。',
            ),
        });
      }
    } finally {
      setIsPublishingVeto(false);
    }
  };

  const handleResetAllVeto = async () => {
    if (isResettingWebVeto) return;
    setIsResettingWebVeto(true);
    setVetoNotice(null);
    try {
      if (webVetoSession && webVetoRoom) {
        const res = await resetPublishedWebVeto();
        setVetoNotice(
          res.ok
            ? {
                kind: 'ok',
                text: tr('Web Veto Room reset to Coin Toss phase.', '网页 BP 房间已重置为抛硬币阶段。'),
              }
            : {
                kind: 'err',
                text: res.error ?? tr('Failed to reset Web Veto Room.', '重置网页 BP 房间失败。'),
              },
        );
      } else {
        resetVetoSteps();
      }
    } finally {
      setIsResettingWebVeto(false);
    }
  };

  const downloadLaunchBat = () => {
    const batContent = `@echo off
TITLE StageX CS2 Broadcast HUD Manager
COLOR 0B
cls
echo ======================================================================
echo                     STAGEX CS2 BROADCAST HUD
echo ======================================================================
echo.
if not exist "node_modules\\" (
    echo [INFO] node_modules not found. Running npm install...
    call npm install
)
echo.
echo Starting StageX on http://127.0.0.1:3000 ...
echo  - Director Control Panel : http://127.0.0.1:3000/
echo  - OBS Browser Source     : http://127.0.0.1:3000/hud?obs=true
echo  - Standalone Minimap     : http://127.0.0.1:3000/minimap
echo  - Live Spectate View     : http://127.0.0.1:3000/live
echo.
start "" http://127.0.0.1:3000/
npm run dev
pause`;

    const blob = new Blob([batContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'launch.bat';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const activeMaps = sortMapIdsAlphabetically(
    tournament.activeMapPool && tournament.activeMapPool.length > 0
      ? tournament.activeMapPool
      : ACTIVE_DUTY_MAPS,
  );

  // Strictly show only the maps enabled in the Tournament's Active Map Pool
  const getMapSelectOptions = () => activeMaps;

  const [activeDeck, setActiveDeck] = usePersistedSubTab<MatchDeckId>(
    'match',
    MATCH_SUBNAV_IDS,
    'setup',
  );

  const [isSlotModalOpen, setIsSlotModalOpen] = useState(false);

  const activePlayers = [...hydratedTeamA.players, ...hydratedTeamB.players];
  const manualMap = matchConfig.manualSlotMap ?? {};
  const hasUnassigned = activePlayers.some((p) => {
    const slot = manualMap[p.steamId64];
    return slot === undefined || typeof slot !== 'number';
  });

  const activeFixture = activeFixtureId
    ? fixtures.find((f) => f.id === activeFixtureId) ?? null
    : null;

  const navItems: ReadonlyArray<AdminSubNavItem<MatchDeckId>> = [
    { id: 'setup', label: ui.match.tabs.setup, icon: Swords, accent: 'amber' },
    {
      id: 'veto',
      label: ui.match.tabs.veto,
      icon: ListChecks,
      badge: matchConfig.vetoSteps.length,
      accent: 'cyan',
    },
    { id: 'styles', label: ui.match.tabs.styles ?? ui.theme.tabs.identity, icon: Tag, accent: 'amber' },
    { id: 'scanner', label: ui.match.tabs.scanner, icon: Radio, accent: 'cyan' },
  ];

  const resolvePickerValue = (step: VetoStep): 'TEAM_A' | 'TEAM_B' | 'DECIDER' =>
    resolveVetoStepPickerSlot(step, {
      teamAId: matchConfig.teamAId,
      teamBId: matchConfig.teamBId,
      teamAMeta: hydratedTeamA.meta,
      teamBMeta: hydratedTeamB.meta,
      roomTeamAId: webVetoRoom?.teamA.id,
      roomTeamBId: webVetoRoom?.teamB.id,
    });

  const resolveSidePickerValue = (
    step: VetoStep,
    pickerVal: 'TEAM_A' | 'TEAM_B' | 'DECIDER',
  ): 'TEAM_A' | 'TEAM_B' => {
    const resolved = resolveVetoStepSidePickerSlot(step, {
      teamAId: matchConfig.teamAId,
      teamBId: matchConfig.teamBId,
      teamAMeta: hydratedTeamA.meta,
      teamBMeta: hydratedTeamB.meta,
      roomTeamAId: webVetoRoom?.teamA.id,
      roomTeamBId: webVetoRoom?.teamB.id,
    });
    if (resolved) return resolved;
    return pickerVal === 'TEAM_A' ? 'TEAM_B' : 'TEAM_A';
  };

  const effectiveTeamAId = matchConfig.teamAId || hydratedTeamA.meta.id || 'team-a';
  const effectiveTeamBId = matchConfig.teamBId || hydratedTeamB.meta.id || 'team-b';

  return (
    <main className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <AdminSubNav
        pageKey="match"
        items={navItems}
        activeId={activeDeck}
        onChange={setActiveDeck}
        rightSlot={
          <button
            type="button"
            onClick={downloadLaunchBat}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>launch.bat</span>
          </button>
        }
      />

      <div className="max-w-[1440px] mx-auto px-5 py-4 space-y-4">
        {/* Deck 1: Live Match Controls & Live Overlay Triggers */}
        {activeDeck === 'setup' && (
        <div data-testid="match-deck-setup" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Live Match Controls */}
          <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">{ui.match.matchSetupTitle}</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsSlotModalOpen(true)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    hasUnassigned
                      ? 'bg-[#D97706] hover:bg-[#B45309] text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-[#0F172A] border border-slate-300'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{ui.match.assignSlotsBtn}{hasUnassigned ? ' *' : ''}</span>
                </button>
                <button
                  type="button"
                  data-testid="match-swap-sides-btn"
                  onClick={swapSides}
                  title={
                    swapSidesHotkeyLabel && swapSidesHotkeyLabel !== 'Unbound'
                      ? `${ui.match.swapSidesBtn} (${swapSidesHotkeyLabel})`
                      : ui.match.swapSidesBtn
                  }
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#0284C7] text-white text-xs font-bold hover:bg-[#0369A1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{ui.match.swapSidesBtn}</span>
                  {swapSidesHotkeyLabel && swapSidesHotkeyLabel !== 'Unbound' && (
                    <kbd className="ml-0.5 rounded bg-white/20 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold leading-none text-white">
                      {swapSidesHotkeyLabel}
                    </kbd>
                  )}
                </button>
              </div>
            </div>

            {/* Live Match on HUD Header + Create/Switch in Fixtures CTA */}
            <div
              data-testid="live-hud-match-banner"
              className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wider">
                    <Radio className="w-3 h-3" />
                    <span>{ui.match.liveOnHudBadge}</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-mono-tabular font-bold text-[#B45309]">
                    {matchConfig.seriesFormat}
                  </span>
                  {activeFixture?.stageSubtitle && (
                    <span className="text-xs font-semibold uppercase text-slate-700 truncate">
                      {activeFixture.stageSubtitle}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600">
                  {ui.match.activeMatchBannerDesc}
                </p>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  data-testid="match-open-fixtures-btn"
                  onClick={() => onNavigate('/fixtures')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{ui.match.createSwitchFixturesBtn}</span>
                </button>
              )}
            </div>

            {/* Active Live Teams + Series Score Counters (Read-only Teams; Create/Switch in Fixtures) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono-tabular font-bold uppercase text-[#0284C7]">
                    {tr('Team A', '战队 A')} ({hydratedTeamA.side})
                  </span>
                  <span className="font-mono-tabular text-xs font-bold text-slate-500 tabular-nums">
                    {tr('Map Rounds:', '本图回合：')} {hydratedTeamA.side === 'CT' ? live.map.ctScore : live.map.tScore}
                  </span>
                </div>

                <div className="flex items-center gap-3 p-2.5 rounded-lg bg-white border border-slate-200">
                  <div
                    style={{ backgroundColor: resolveTeamLogoBgColor(hydratedTeamA.meta, '#00D2FF') }}
                    className="h-10 w-10 rounded-md flex items-center justify-center p-1.5 shrink-0"
                  >
                    <TeamLogo team={hydratedTeamA.meta} size={28} fill />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#0F172A] truncate">
                      {hydratedTeamA.meta.name}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-slate-500">
                      {hydratedTeamA.meta.shortName}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-[#475569]">{tr('Series Score', '大比分')}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease Team A series score"
                      onClick={() =>
                        updateMatchConfig({
                          teamASeriesScore: Math.max(0, matchConfig.teamASeriesScore - 1),
                        })
                      }
                      className="w-8 h-8 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-[#0F172A]"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-tabular text-lg font-bold text-[#0F172A] w-6 text-center tabular-nums">
                      {matchConfig.teamASeriesScore}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase Team A series score"
                      onClick={() =>
                        updateMatchConfig({
                          teamASeriesScore: matchConfig.teamASeriesScore + 1,
                        })
                      }
                      className="w-8 h-8 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-[#0F172A]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono-tabular font-bold uppercase text-[#D97706]">
                    {tr('Team B', '战队 B')} ({hydratedTeamB.side})
                  </span>
                  <span className="font-mono-tabular text-xs font-bold text-slate-500 tabular-nums">
                    {tr('Map Rounds:', '本图回合：')} {hydratedTeamB.side === 'CT' ? live.map.ctScore : live.map.tScore}
                  </span>
                </div>

                <div className="flex items-center gap-3 p-2.5 rounded-lg bg-white border border-slate-200">
                  <div
                    style={{ backgroundColor: resolveTeamLogoBgColor(hydratedTeamB.meta, '#FFB800') }}
                    className="h-10 w-10 rounded-md flex items-center justify-center p-1.5 shrink-0"
                  >
                    <TeamLogo team={hydratedTeamB.meta} size={28} fill />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#0F172A] truncate">
                      {hydratedTeamB.meta.name}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-slate-500">
                      {hydratedTeamB.meta.shortName}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-[#475569]">{tr('Series Score', '大比分')}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease Team B series score"
                      onClick={() =>
                        updateMatchConfig({
                          teamBSeriesScore: Math.max(0, matchConfig.teamBSeriesScore - 1),
                        })
                      }
                      className="w-8 h-8 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-[#0F172A]"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-tabular text-lg font-bold text-[#0F172A] w-6 text-center tabular-nums">
                      {matchConfig.teamBSeriesScore}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase Team B series score"
                      onClick={() =>
                        updateMatchConfig({
                          teamBSeriesScore: matchConfig.teamBSeriesScore + 1,
                        })
                      }
                      className="w-8 h-8 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-[#0F172A]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* HUD Team Order (Left / Right screen placement) */}
            {(() => {
              const activeTeamOrder = normalizeHudTeamOrder(matchConfig.hudTeamOrder);
              const ctView = hydratedTeamA.side === 'CT' ? hydratedTeamA : hydratedTeamB;
              const tView = hydratedTeamA.side === 'T' ? hydratedTeamA : hydratedTeamB;
              const leftPreview =
                activeTeamOrder === 'CT_LEFT'
                  ? ctView
                  : activeTeamOrder === 'T_LEFT'
                  ? tView
                  : hydratedTeamA;
              const rightPreview =
                activeTeamOrder === 'CT_LEFT'
                  ? tView
                  : activeTeamOrder === 'T_LEFT'
                  ? ctView
                  : hydratedTeamB;
              const orderOptions: ReadonlyArray<{
                id: HudTeamOrderMode;
                label: string;
                activeClass: string;
              }> = [
                {
                  id: 'CT_LEFT',
                  label: tr('CT Left · T Right', 'CT 居左 · T 居右'),
                  activeClass: 'bg-[#0284C7] text-white',
                },
                {
                  id: 'T_LEFT',
                  label: tr('T Left · CT Right', 'T 居左 · CT 居右'),
                  activeClass: 'bg-[#D97706] text-white',
                },
                {
                  id: 'TEAM_A_LEFT',
                  label: tr('Team A Left · Team B Right', '战队 A 居左 · 战队 B 居右'),
                  activeClass: 'bg-[#0F172A] text-white',
                },
              ];

              return (
                <div
                  data-testid="match-hud-team-order-selector"
                  className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0F172A]">
                      {tr('HUD Team Order (Left / Right)', 'HUD 战队左右顺序')}
                    </span>
                    <span className="text-[11px] font-mono-tabular text-slate-600">
                      {tr('Left:', '左侧：')}{' '}
                      <strong className={leftPreview.side === 'CT' ? 'text-[#0284C7]' : 'text-[#D97706]'}>
                        {leftPreview.meta.shortName} ({leftPreview.side})
                      </strong>
                      {' · '}
                      {tr('Right:', '右侧：')}{' '}
                      <strong className={rightPreview.side === 'CT' ? 'text-[#0284C7]' : 'text-[#D97706]'}>
                        {rightPreview.meta.shortName} ({rightPreview.side})
                      </strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-white border border-slate-200 rounded-lg">
                    {orderOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`hud-team-order-${opt.id.toLowerCase()}`}
                        aria-pressed={activeTeamOrder === opt.id}
                        onClick={() => updateMatchConfig({ hudTeamOrder: opt.id })}
                        className={`py-1.5 px-2.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                          activeTeamOrder === opt.id
                            ? opt.activeClass
                            : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F172A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Series Format + Match Format (MR12 / MR15) + Current Map */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <span className="block text-xs font-medium text-[#475569] mb-1.5">{ui.match.seriesFormatLabel}</span>
                <div className="grid grid-cols-4 gap-1.5 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                  {(['BO1', 'BO2', 'BO3', 'BO5'] as SeriesFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      data-testid={`series-format-${fmt.toLowerCase()}`}
                      onClick={() => updateMatchConfig({ seriesFormat: fmt })}
                      className={`py-1.5 rounded-md text-xs font-bold transition-colors ${
                        matchConfig.seriesFormat === fmt
                          ? 'bg-[#D97706] text-white'
                          : 'text-slate-700 hover:text-[#0F172A]'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#475569] mb-1.5">{ui.match.rulesFormatLabel}</span>
                <div
                  data-testid="match-format-selector"
                  className="grid grid-cols-2 gap-1.5 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg"
                >
                  {(
                    [
                      { id: 'CS2_MR12', label: ui.match.mr12Label },
                      { id: 'CSGO_MR15', label: ui.match.mr15Label },
                    ] as const
                  ).map((rule) => (
                    <button
                      key={rule.id}
                      type="button"
                      data-testid={`match-format-${rule.id === 'CS2_MR12' ? 'mr12' : 'mr15'}`}
                      aria-pressed={audioConfig.halftimeFormat === rule.id}
                      onClick={() => updateAudioConfig({ halftimeFormat: rule.id })}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap ${
                        audioConfig.halftimeFormat === rule.id
                          ? 'bg-[#0284C7] text-white'
                          : 'text-slate-700 hover:text-[#0F172A]'
                      }`}
                    >
                      {rule.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="select-current-map" className="block text-xs font-medium text-[#475569] mb-1.5">
                  {tr('Current Map (Tournament Pool)', '当前地图（赛事图池）')}
                </label>
                <select
                  id="select-current-map"
                  value={matchConfig.currentMapName}
                  onChange={(e) => updateMatchConfig({ currentMapName: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                >
                  {getMapSelectOptions().map((m) => (
                    <option key={m} value={m}>
                      {MAP_DISPLAY_NAMES[m] ?? m} ({m})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Live Overlay Triggers */}
          <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#0F172A]">{ui.match.hudComponentsTitle}</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateOverlayFlags(buildTriggerHudComponentPatch(overlayFlags, 'ALL'))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-bold uppercase transition-colors cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>{ui.match.showAllBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateOverlayFlags(buildHideAllHudComponentsPatch())}
                  className="px-2.5 py-1 rounded-md bg-[#F8FAFC] hover:bg-slate-200 border border-slate-200 text-[#475569] text-[11px] font-bold uppercase transition-colors cursor-pointer"
                >
                  {ui.match.hideAllBtn}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { key: 'showScoreboard' as const, triggerId: 'SCOREBOARD' as const, label: ui.match.hudElements.scoreboard, defaultOn: true },
                { key: 'showPlayerCards' as const, triggerId: 'PLAYER_CARDS' as const, label: ui.match.hudElements.playerCards, defaultOn: true },
                { key: 'showFocusedPlayer' as const, triggerId: 'FOCUSED_PLAYER' as const, label: ui.match.hudElements.focusedPlayer, defaultOn: true },
                { key: 'showRadar' as const, triggerId: 'RADAR' as const, label: ui.match.hudElements.radar, defaultOn: true },
                { key: 'showTopRightPanel' as const, triggerId: 'TOP_RIGHT' as const, label: ui.match.hudElements.topRight, defaultOn: true },
                { key: 'showKillfeed' as const, triggerId: 'KILLFEED' as const, label: ui.match.hudElements.killfeed, defaultOn: true },
                { key: 'showLowerThird' as const, triggerId: 'LOWER_THIRD' as const, label: ui.match.hudElements.lowerThird, defaultOn: false },
              ].map((item) => {
                const active = overlayFlags[item.key] ?? item.defaultOn;
                return (
                  <div
                    key={item.key}
                    className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border transition-colors ${
                      active
                        ? 'bg-emerald-50 border-emerald-300 text-[#0F172A]'
                        : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateOverlayFlags({ [item.key]: !active })}
                      className="flex-1 flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span className="text-sm font-medium">{item.label}</span>
                      <span
                        className={`text-[11px] font-mono-tabular font-bold uppercase ${
                          active ? 'text-emerald-600' : 'text-slate-500'
                        }`}
                      >
                        {active ? ui.common.on : ui.common.off}
                      </span>
                    </button>
                    <button
                      type="button"
                      title={item.label}
                      onClick={() =>
                        updateOverlayFlags(buildTriggerHudComponentPatch(overlayFlags, item.triggerId))
                      }
                      className="inline-flex items-center justify-center w-6 h-6 rounded bg-white border border-slate-200 text-[#0284C7] hover:bg-[#0284C7] hover:text-white hover:border-[#0284C7] transition-colors cursor-pointer shrink-0"
                    >
                      <Play className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Lower-Third Pause Bug Selector */}
            <div className="pt-2 border-t border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-xs font-medium text-[#475569]">
                  {ui.match.hudElements.lowerThird}
                </span>
                <span className="text-[11px] font-mono-tabular uppercase text-[#0284C7]">
                  {overlayFlags.pauseBugMode && overlayFlags.pauseBugMode !== 'OFF'
                    ? overlayFlags.pauseBugMode.replace('_', ' ')
                    : 'AUTO'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                {(
                  [
                    { id: 'OFF', label: ui.match.pauseModes.off },
                    { id: 'TECH_PAUSE', label: ui.match.pauseModes.techPause },
                    { id: 'TACTICAL_PAUSE', label: ui.match.pauseModes.tacticalPause },
                    { id: 'ADMIN_PAUSE', label: ui.match.pauseModes.adminPause },
                    { id: 'TIMEOUT', label: ui.match.pauseModes.timeout },
                  ] as const
                ).map((opt) => {
                  const active = (overlayFlags.pauseBugMode ?? 'OFF') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`match-pause-bug-${opt.id.toLowerCase()}`}
                      onClick={() => updateOverlayFlags({ pauseBugMode: opt.id })}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-bold uppercase transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? opt.id === 'OFF'
                            ? 'bg-slate-800 text-white'
                            : 'bg-[#FFE314] text-[#0B0E14]'
                          : 'text-slate-700 hover:text-[#0F172A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <HudDisplayOptionsPanel compact />

            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div>
                <label htmlFor="lower-third-headline" className="block text-xs font-medium text-[#475569] mb-1">
                  {ui.match.lowerThirdHeadline}
                </label>
                <DraftInput
                  id="lower-third-headline"
                  type="text"
                  value={overlayFlags.lowerThirdHeadline}
                  onValueChange={(val) => updateOverlayFlags({ lowerThirdHeadline: val })}
                  className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label htmlFor="lower-third-subtext" className="block text-xs font-medium text-[#475569] mb-1">
                  {ui.match.lowerThirdSubtext}
                </label>
                <DraftInput
                  id="lower-third-subtext"
                  type="text"
                  value={overlayFlags.lowerThirdSubtext}
                  onValueChange={(val) => updateOverlayFlags({ lowerThirdSubtext: val })}
                  className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>
            </div>
          </section>

          <div className="lg:col-span-2">
            <ForfeitControlCard testId="match-setup-forfeit-card" />
          </div>
        </div>
        )}

        {/* Deck 2: Interactive Map Veto Editor + Cloud/Local Web Veto Room */}
        {activeDeck === 'veto' && (
        <div data-testid="match-deck-veto" className="space-y-4">
          <ForfeitControlCard testId="match-veto-forfeit-card" />

          {/* Hybrid Cloud-Synced Web Map Veto Room Card */}
          <section
            data-testid="web-veto-manager-card"
            className="bg-[#030918] text-white border border-[#1E2E52] rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Globe className="w-4 h-4 text-[#FFE314]" />
                  <h2 className="font-legend text-lg font-bold uppercase tracking-[0.06em] text-white">
                    {tr('LIVE WEB MAP VETO & COIN TOSS', '实时网页地图 BP 与抛硬币')}
                  </h2>
                  <span
                    data-testid="web-veto-transport-badge"
                    className={`px-2 py-0.5 text-[11px] font-mono-tabular font-bold uppercase ${
                      webVetoTransportMode === 'SUPABASE'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-[#FFE314]/15 text-[#FFE314] border border-[#FFE314]/40'
                    }`}
                  >
                    {webVetoTransportMode === 'SUPABASE'
                      ? tr('SUPABASE REALTIME', 'SUPABASE 云端实时同步')
                      : tr('LOCAL RELAY MODE', '本地中继模式')}
                  </span>
                </div>
                <p className="text-xs text-[#9FB0D1]">
                  {tr(
                    `Locked to active match teams (${hydratedTeamA.meta.name} vs ${hydratedTeamB.meta.name} · ${matchConfig.seriesFormat} · ${activeMaps.length}-map pool). Every coin toss, ban, pick, and CT/T side choice syncs live to OBS & match_history.json.`,
                    `已锁定当前对阵战队（${hydratedTeamA.meta.name} vs ${hydratedTeamB.meta.name} · ${matchConfig.seriesFormat} · ${activeMaps.length} 图池）。每次抛硬币、Ban/Pick 及 CT/T 选边都会实时同步至 OBS 与战绩历史。`,
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="decider-uses-knife-toggle"
                  aria-pressed={Boolean(matchConfig.deciderUsesKnife)}
                  onClick={() =>
                    updateMatchConfig({ deciderUsesKnife: !matchConfig.deciderUsesKnife })
                  }
                  className={`flex items-center gap-1.5 px-3 py-2 border text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    matchConfig.deciderUsesKnife
                      ? 'bg-[#FFE314] border-[#FFE314] text-[#0B0E14]'
                      : 'bg-[#0A1734] hover:bg-[#132652] border-[#2B4373] text-[#D8E2F7]'
                  }`}
                >
                  <Swords className="w-3.5 h-3.5" />
                  <span>
                    {tr('Decider Knife:', '决胜图拼刀选边：')}{' '}
                    {matchConfig.deciderUsesKnife ? ui.common.on : ui.common.off}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="publish-web-veto-btn"
                  disabled={isPublishingVeto}
                  onClick={() => void handlePublishWebVeto()}
                  className="flex items-center gap-1.5 px-4 py-2 bg-[#FFE314] hover:bg-[#F5D800] text-[#0B0E14] text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>
                    {isPublishingVeto
                      ? tr('Publishing...', '发布中...')
                      : tr('Publish Match to Web Veto', '发布对阵到网页 BP')}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="web-veto-reset-btn"
                  disabled={isResettingWebVeto}
                  onClick={() => void handleResetAllVeto()}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0A1734] hover:bg-[#132652] border border-[#2B4373] text-white text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{tr('Reset Veto', '重置 BP')}</span>
                </button>
              </div>
            </div>

            {vetoNotice && (
              <div
                role="status"
                data-testid="web-veto-notice"
                className={`px-3.5 py-2 text-xs font-semibold border ${
                  vetoNotice.kind === 'ok'
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                    : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                }`}
              >
                {vetoNotice.text}
              </div>
            )}

            {/* Locked Active Match Preview + Live Captain Presence */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Team A Status */}
              <div className="bg-[#060F26] border border-[#162340] p-3 flex items-center gap-3">
                <div
                  style={{
                    backgroundColor: resolveTeamLogoBgColor(hydratedTeamA.meta, '#0086F8'),
                  }}
                  className="w-11 h-11 shrink-0 flex items-center justify-center p-1.5"
                >
                  <TeamLogo
                    team={hydratedTeamA.meta}
                    size={30}
                    colorModeOverride={hydratedTeamA.meta.logoColorMode ?? 'ORIGINAL'}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-legend text-sm font-bold uppercase text-white truncate">
                    {hydratedTeamA.meta.name}
                  </div>
                  <div
                    data-testid="manager-presence-team-a"
                    className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono-tabular uppercase"
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        webVetoPresence.teamAOnline ? 'bg-emerald-400' : 'bg-slate-500'
                      }`}
                    />
                    <span
                      className={
                        webVetoPresence.teamAOnline ? 'text-emerald-300 font-bold' : 'text-[#8496BA]'
                      }
                    >
                      {webVetoPresence.teamAOnline
                        ? tr('CAPTAIN ONLINE', '队长在线')
                        : tr('WAITING FOR CAPTAIN', '等待队长进入')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Active Room Phase & Coin Toss Trigger */}
              <div className="bg-[#060F26] border border-[#162340] p-3 flex flex-col justify-center gap-1.5">
                {webVetoRoom ? (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular uppercase text-[#9FB0D1]">
                      <span>{tr('ROOM', '房间')} {webVetoRoom.roomId}</span>
                      <span className="text-[#FFE314] font-bold">
                        {webVetoRoom.forfeitWinner ? tr('FORFEIT LOCKED', '弃权已锁定') : webVetoRoom.phase}
                      </span>
                    </div>
                    {(() => {
                      if (webVetoRoom.forfeitWinner) {
                        const forfeitWinTeam =
                          webVetoRoom.forfeitWinner === 'teamB'
                            ? webVetoRoom.teamB
                            : webVetoRoom.teamA;
                        return (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#FFE314] truncate uppercase">
                              {forfeitWinTeam.shortName} · {webVetoRoom.forfeitLabel || 'WIN BY DEFAULT'}
                            </span>
                          </div>
                        );
                      }
                      const turn = getCurrentVetoTurn(webVetoRoom);
                      const turnTeam =
                        turn.actorSlot === 'A' || turn.actorSlot === 'B'
                          ? getTeamBySlot(webVetoRoom, turn.actorSlot)
                          : null;
                      return (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {turn.kind === 'COIN_TOSS_IDLE'
                              ? tr('Ready for Coin Toss', '等待抛硬币')
                              : turn.kind === 'COIN_TOSS_FLIPPING'
                              ? tr('Coin Flipping...', '正在抛硬币...')
                              : turn.kind === 'COIN_TOSS_ORDER'
                              ? tr(
                                  `${turnTeam?.shortName ?? 'Winner'} picking 1st/2nd Ban`,
                                  `${turnTeam?.shortName ?? '胜方'} 选择先手/后手 Ban`,
                                )
                              : turn.kind === 'SIDE_PICK'
                              ? tr(
                                  `${turnTeam?.shortName ?? 'Team'} choosing CT / T`,
                                  `${turnTeam?.shortName ?? '战队'} 选择 CT / T 阵营`,
                                )
                              : turn.kind === 'COMPLETED'
                              ? tr('Veto Completed', 'BP 已完成')
                              : `${turnTeam?.shortName ?? tr('Team', '战队')} · ${
                                  turn.kind === 'MAP_PICK' ? 'PICK' : 'BAN'
                                } (${turn.stepNumber}/${turn.totalSteps})`}
                          </span>
                          {turn.kind === 'COIN_TOSS_IDLE' && (
                            <button
                              type="button"
                              data-testid="manager-trigger-coin-toss-btn"
                              onClick={() => void triggerWebVetoCoinToss()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FFE314] hover:bg-[#F5D800] text-[#0B0E14] text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap"
                            >
                              <Coins className="w-3 h-3" />
                              <span>{tr('Flip Coin', '抛硬币')}</span>
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <div className="text-xs text-[#9FB0D1]">
                    {tr('Click', '点击')}{' '}
                    <strong className="text-white">
                      {tr('Publish Match to Web Veto', '发布对阵到网页 BP')}
                    </strong>{' '}
                    {tr('to generate captain invite links.', '以生成双方队长邀请链接。')}
                  </div>
                )}
              </div>

              {/* Team B Status */}
              <div className="bg-[#060F26] border border-[#162340] p-3 flex items-center gap-3">
                <div
                  style={{
                    backgroundColor: resolveTeamLogoBgColor(hydratedTeamB.meta, '#BF8008'),
                  }}
                  className="w-11 h-11 shrink-0 flex items-center justify-center p-1.5"
                >
                  <TeamLogo
                    team={hydratedTeamB.meta}
                    size={30}
                    colorModeOverride={hydratedTeamB.meta.logoColorMode ?? 'ORIGINAL'}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-legend text-sm font-bold uppercase text-white truncate">
                    {hydratedTeamB.meta.name}
                  </div>
                  <div
                    data-testid="manager-presence-team-b"
                    className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono-tabular uppercase"
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        webVetoPresence.teamBOnline ? 'bg-emerald-400' : 'bg-slate-500'
                      }`}
                    />
                    <span
                      className={
                        webVetoPresence.teamBOnline ? 'text-emerald-300 font-bold' : 'text-[#8496BA]'
                      }
                    >
                      {webVetoPresence.teamBOnline
                        ? tr('CAPTAIN ONLINE', '队长在线')
                        : tr('WAITING FOR CAPTAIN', '等待队长进入')}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* One-Click Copy Invite Links (Team A, Team B, Spectator) */}
            {webVetoLinks && (
              <div
                data-testid="web-veto-invite-links"
                className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-[#162340]"
              >
                <button
                  type="button"
                  data-testid="copy-team-a-veto-link-btn"
                  onClick={() =>
                    void copyVetoLink('A', webVetoLinks.teamAUrl, tr('Team A Web Link', '战队 A BP 链接'))
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0A1734] hover:bg-[#132652] border border-[#2B4373] text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedLinkKey === 'A' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#FFE314]" />
                  )}
                  <span>{tr('Copy Team A Web Link', '复制战队 A BP 链接')}</span>
                </button>
                <a
                  href={webVetoLinks.teamAUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={tr('Open Team A Captain Veto View', '打开战队 A 队长 BP 页面')}
                  className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#060F26] hover:bg-[#0A1734] border border-[#162340] text-[11px] font-semibold text-[#9FB0D1] hover:text-white transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>{hydratedTeamA.meta.shortName}</span>
                </a>

                <button
                  type="button"
                  data-testid="copy-team-b-veto-link-btn"
                  onClick={() =>
                    void copyVetoLink('B', webVetoLinks.teamBUrl, tr('Team B Web Link', '战队 B BP 链接'))
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0A1734] hover:bg-[#132652] border border-[#2B4373] text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedLinkKey === 'B' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#FFE314]" />
                  )}
                  <span>{tr('Copy Team B Web Link', '复制战队 B BP 链接')}</span>
                </button>
                <a
                  href={webVetoLinks.teamBUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={tr('Open Team B Captain Veto View', '打开战队 B 队长 BP 页面')}
                  className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#060F26] hover:bg-[#0A1734] border border-[#162340] text-[11px] font-semibold text-[#9FB0D1] hover:text-white transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>{hydratedTeamB.meta.shortName}</span>
                </a>

                <button
                  type="button"
                  data-testid="copy-spectator-veto-link-btn"
                  onClick={() =>
                    void copyVetoLink('SPEC', webVetoLinks.spectatorUrl, tr('Spectator Link', '观战链接'))
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0A1734] hover:bg-[#132652] border border-[#2B4373] text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedLinkKey === 'SPEC' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#9FB0D1]" />
                  )}
                  <span>{tr('Copy Spectator Link', '复制观战链接')}</span>
                </button>
                <a
                  href={webVetoLinks.spectatorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={tr('Open Spectator Veto View', '打开观战 BP 页面')}
                  className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#060F26] hover:bg-[#0A1734] border border-[#162340] text-[11px] font-semibold text-[#9FB0D1] hover:text-white transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>{tr('Spec', '观战')}</span>
                </a>
              </div>
            )}
          </section>

          <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold text-[#0F172A]">{ui.match.vetoTitle}</h2>
              <p className="text-xs text-[#475569] mt-0.5">
                {tr(
                  `Synced to Tournament's ${activeMaps.length}-map pool. Only one map can be marked LIVE at a time.`,
                  `已同步赛事 ${activeMaps.length} 图池。同时只能将一张地图标记为 LIVE 进行中。`,
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="veto-replay-anim-btn"
                onClick={replayVetoAnimation}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{tr('Replay Veto Anim', '重播 BP 动画')}</span>
              </button>
              <button
                type="button"
                data-testid="veto-reset-btn"
                onClick={resetVetoSteps}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[#0F172A] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{tr('Load Preset Template', '加载预设模板')}</span>
              </button>
              <button
                type="button"
                data-testid="veto-add-step-btn"
                onClick={() =>
                  addVetoStep({
                    action: 'PICK',
                    mapName: activeMaps[0] ?? 'de_mirage',
                    status: 'UPCOMING',
                  })
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr('Add Map Step', '添加地图步骤')}</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-mono-tabular text-[#475569] uppercase">
                  <th className="py-2.5 px-3">{tr('Order', '顺序')}</th>
                  <th className="py-2.5 px-3">{tr('Map Name', '地图')}</th>
                  <th className="py-2.5 px-3">{tr('Action', '操作')}</th>
                  <th className="py-2.5 px-3">{tr('Picker', '执行方')}</th>
                  <th className="py-2.5 px-3">{tr('Start Side', '首发阵营')}</th>
                  <th className="py-2.5 px-3 text-center">LIVE</th>
                  <th className="py-2.5 px-3">{tr('Status', '状态')}</th>
                  <th className="py-2.5 px-3">{tr('Default Win / W/O', '默认胜 / 弃权')}</th>
                  <th className="py-2.5 px-3 text-center">{tr('Final Score', '最终比分')}</th>
                  <th className="py-2.5 px-3 text-right">{tr('Controls', '操作')}</th>
                </tr>
              </thead>
              <tbody>
                {matchConfig.vetoSteps.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-xs text-[#475569]">
                      {tr(
                        `No veto steps configured yet. Click "Reset Veto" for a ${matchConfig.seriesFormat} template or "Add Map Step".`,
                        `尚未配置地图 BP 步骤。可点击“加载预设模板”生成 ${matchConfig.seriesFormat} 模板，或点击“添加地图步骤”。`,
                      )}
                    </td>
                  </tr>
                ) : (
                  matchConfig.vetoSteps.map((step, idx) => {
                    const pickerVal = resolvePickerValue(step);
                    const defaultWinner = normalizeForfeitWinner(step.defaultWinner);
                    const isDefaultWinMap =
                      (step.action === 'PICK' || step.action === 'DECIDER') &&
                      defaultWinner !== null;
                    const defaultWinnerMeta =
                      defaultWinner === 'teamA'
                        ? hydratedTeamA.meta
                        : defaultWinner === 'teamB'
                        ? hydratedTeamB.meta
                        : null;
                    const isLiveChecked =
                      step.status === 'LIVE' && step.action !== 'BAN' && !isDefaultWinMap;
                    const canShowScores =
                      step.action !== 'BAN' &&
                      !isDefaultWinMap &&
                      (step.status === 'LIVE' || step.status === 'COMPLETED');
                    const sideOptions =
                      step.action === 'DECIDER'
                        ? (['CT', 'T', 'KNIFE', 'NA'] as const)
                        : (['CT', 'T', 'NA'] as const);

                    return (
                      <tr key={step.id} className="border-b border-slate-200 text-sm">
                        <td className="py-2.5 px-3 font-mono-tabular text-[#475569] tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5">
                            {(() => {
                              const thumbUrl = resolveMapScreenshot(step.mapName, screenshotGameVersion);
                              return (
                                <div className="w-10 h-7 rounded border border-slate-300 bg-slate-900/45 overflow-hidden shrink-0 relative">
                                  {thumbUrl && (
                                    <img src={thumbUrl} alt={step.mapName} className="w-full h-full object-cover" />
                                  )}
                                </div>
                              );
                            })()}
                            <select
                              aria-label={`Veto step ${idx + 1} map`}
                              value={step.mapName}
                              onChange={(e) => updateVetoStep(step.id, { mapName: e.target.value })}
                              className="bg-white border border-slate-300 rounded px-2.5 py-1.5 text-xs text-[#0F172A]"
                            >
                              {getMapSelectOptions().map((m) => (
                                <option key={m} value={m}>
                                  {MAP_DISPLAY_NAMES[m] ?? m}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Veto step ${idx + 1} action`}
                            value={step.action}
                            onChange={(e) => {
                              const nextAction = e.target.value as 'BAN' | 'PICK' | 'DECIDER';
                              const nextSlot: 'teamA' | 'teamB' | null =
                                nextAction === 'DECIDER'
                                  ? null
                                  : pickerVal === 'TEAM_B'
                                  ? 'teamB'
                                  : 'teamA';
                              const nextTeamId =
                                nextAction === 'DECIDER'
                                  ? null
                                  : nextSlot === 'teamB'
                                  ? effectiveTeamBId
                                  : effectiveTeamAId;
                              const nextDeciderAutoKnife =
                                nextAction === 'DECIDER' && Boolean(matchConfig.deciderUsesKnife);
                              const nextSidePick: VetoSidePick | null =
                                nextAction === 'BAN'
                                  ? null
                                  : nextDeciderAutoKnife
                                  ? 'KNIFE'
                                  : nextAction === 'PICK'
                                  ? step.sidePick === 'CT' || step.sidePick === 'T'
                                    ? step.sidePick
                                    : 'CT'
                                  : step.sidePick ?? null;
                              const nextSideTeamId =
                                nextAction === 'BAN' || nextSidePick === 'KNIFE'
                                  ? null
                                  : step.sidePickTeamId ??
                                    resolveVetoSidePickTeamId(
                                      { teamId: nextTeamId, sidePickTeamId: null },
                                      effectiveTeamAId,
                                      effectiveTeamBId,
                                    );
                              const nextSideSlot: 'teamA' | 'teamB' | null =
                                !nextSideTeamId
                                  ? null
                                  : nextSideTeamId === effectiveTeamBId
                                  ? 'teamB'
                                  : 'teamA';
                              updateVetoStep(step.id, {
                                action: nextAction,
                                teamId: nextTeamId,
                                teamSlot: nextSlot,
                                sidePick: nextSidePick,
                                sidePickTeamId: nextSideTeamId,
                                sidePickSlot: nextSideSlot,
                                ...(nextAction === 'BAN'
                                  ? {
                                      status: 'UPCOMING',
                                      scoreA: undefined,
                                      scoreB: undefined,
                                      defaultWinner: null,
                                      defaultWinLabel: null,
                                    }
                                  : {}),
                              });
                            }}
                            className="bg-[#F8FAFC] border border-slate-300 rounded px-2.5 py-1.5 text-xs text-[#0F172A]"
                          >
                            <option value="BAN">BAN</option>
                            <option value="PICK">PICK</option>
                            <option value="DECIDER">DECIDER</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Veto step ${idx + 1} picker`}
                            data-testid={`veto-step-${idx + 1}-picker-select`}
                            value={pickerVal}
                            onChange={(e) => {
                              const val = e.target.value as 'TEAM_A' | 'TEAM_B' | 'DECIDER';
                              if (val === 'DECIDER') {
                                updateVetoStep(step.id, {
                                  teamId: null,
                                  teamSlot: null,
                                  action: 'DECIDER',
                                });
                              } else if (val === 'TEAM_A') {
                                updateVetoStep(step.id, {
                                  teamId: effectiveTeamAId,
                                  teamSlot: 'teamA',
                                  ...(step.action === 'DECIDER' ? { action: 'PICK' } : {}),
                                  ...(step.action === 'PICK'
                                    ? {
                                        sidePickTeamId: effectiveTeamBId,
                                        sidePickSlot: 'teamB',
                                      }
                                    : {}),
                                });
                              } else {
                                updateVetoStep(step.id, {
                                  teamId: effectiveTeamBId,
                                  teamSlot: 'teamB',
                                  ...(step.action === 'DECIDER' ? { action: 'PICK' } : {}),
                                  ...(step.action === 'PICK'
                                    ? {
                                        sidePickTeamId: effectiveTeamAId,
                                        sidePickSlot: 'teamA',
                                      }
                                    : {}),
                                });
                              }
                            }}
                            className="bg-[#F8FAFC] border border-slate-300 rounded px-2.5 py-1.5 text-xs text-[#0F172A]"
                          >
                            <option value="TEAM_A">{tr('Team A', '战队 A')} ({hydratedTeamA.meta.shortName})</option>
                            <option value="TEAM_B">{tr('Team B', '战队 B')} ({hydratedTeamB.meta.shortName})</option>
                            <option value="DECIDER">{tr('Decider', '决胜图')}</option>
                          </select>
                        </td>
                        {/* Starting Side Pick (CT / T / KNIFE on Decider / N/A) & Side Picker */}
                        <td className="py-2.5 px-3">
                          {step.action === 'PICK' || step.action === 'DECIDER' ? (
                            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <div
                                role="group"
                                aria-label={`Veto step ${idx + 1} start side`}
                                data-testid={`veto-step-${idx + 1}-side-toggle`}
                                className="inline-flex rounded border border-slate-300 bg-[#F8FAFC] overflow-hidden"
                              >
                                {sideOptions.map((opt) => {
                                  const active =
                                    opt === 'NA'
                                      ? step.sidePick !== 'CT' &&
                                        step.sidePick !== 'T' &&
                                        step.sidePick !== 'KNIFE'
                                      : step.sidePick === opt;
                                  const activeCls =
                                    opt === 'CT'
                                      ? 'bg-sky-600 text-white'
                                      : opt === 'T'
                                      ? 'bg-amber-600 text-white'
                                      : opt === 'KNIFE'
                                      ? 'bg-[#FFE314] text-[#0B0E14]'
                                      : 'bg-slate-600 text-white';
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      data-testid={`veto-step-${idx + 1}-side-${opt.toLowerCase()}`}
                                      onClick={() => {
                                        if (opt === 'NA') {
                                          updateVetoStep(step.id, {
                                            sidePick: null,
                                            sidePickTeamId: null,
                                            sidePickSlot: null,
                                          });
                                        } else if (opt === 'KNIFE') {
                                          updateVetoStep(step.id, {
                                            sidePick: 'KNIFE',
                                            sidePickTeamId: null,
                                            sidePickSlot: null,
                                          });
                                        } else {
                                          const sideSlot = resolveSidePickerValue(step, pickerVal);
                                          const defaultSidePicker =
                                            sideSlot === 'TEAM_B'
                                              ? effectiveTeamBId
                                              : effectiveTeamAId;
                                          updateVetoStep(step.id, {
                                            sidePick: opt as TeamSide,
                                            sidePickTeamId: defaultSidePicker,
                                            sidePickSlot:
                                              sideSlot === 'TEAM_B' ? 'teamB' : 'teamA',
                                          });
                                        }
                                      }}
                                      className={`px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                                        active
                                          ? activeCls
                                          : 'text-slate-600 hover:bg-slate-200/70'
                                      }`}
                                    >
                                      {opt === 'NA' ? 'N/A' : opt}
                                    </button>
                                  );
                                })}
                              </div>
                              {(step.sidePick === 'CT' || step.sidePick === 'T') && (
                                <select
                                  aria-label={`Veto step ${idx + 1} side picker team`}
                                  data-testid={`veto-step-${idx + 1}-side-team-select`}
                                  value={resolveSidePickerValue(step, pickerVal)}
                                  onChange={(e) =>
                                    updateVetoStep(step.id, {
                                      sidePickTeamId:
                                        e.target.value === 'TEAM_A'
                                          ? effectiveTeamAId
                                          : effectiveTeamBId,
                                      sidePickSlot:
                                        e.target.value === 'TEAM_A' ? 'teamA' : 'teamB',
                                    })
                                  }
                                  className="bg-[#F8FAFC] border border-slate-300 rounded px-2 py-1 text-xs text-[#0F172A]"
                                >
                                  <option value="TEAM_A">{hydratedTeamA.meta.shortName}</option>
                                  <option value="TEAM_B">{hydratedTeamB.meta.shortName}</option>
                                </select>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs font-mono-tabular text-slate-400">-</span>
                          )}
                        </td>
                        {/* Exclusive LIVE Checkbox */}
                        <td className="py-2.5 px-3 text-center">
                          <label className="inline-flex items-center justify-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              data-testid={`veto-step-${idx + 1}-live-checkbox`}
                              aria-label={`Set veto step ${idx + 1} LIVE`}
                              disabled={step.action === 'BAN' || isDefaultWinMap}
                              checked={isLiveChecked}
                              onChange={(e) => {
                                updateVetoStep(step.id, {
                                  status: e.target.checked ? 'LIVE' : 'UPCOMING',
                                });
                              }}
                              className="h-4 w-4 rounded border-slate-300 bg-[#F8FAFC] text-amber-500 focus:ring-[#0284C7]/20 disabled:opacity-30 cursor-pointer"
                            />
                            <span
                              className={`text-[10px] font-mono-tabular font-bold uppercase ${
                                isLiveChecked ? 'text-amber-400' : 'text-slate-500'
                              }`}
                            >
                              LIVE
                            </span>
                          </label>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Veto step ${idx + 1} status`}
                            disabled={step.action === 'BAN' || isDefaultWinMap}
                            value={step.status}
                            onChange={(e) =>
                              updateVetoStep(step.id, {
                                status: e.target.value as 'UPCOMING' | 'LIVE' | 'COMPLETED',
                              })
                            }
                            className="bg-[#F8FAFC] border border-slate-300 rounded px-2.5 py-1.5 text-xs text-[#0F172A] disabled:opacity-40"
                          >
                            <option value="UPCOMING">{tr('Upcoming', '即将开始')}</option>
                            <option value="LIVE">{tr('Live', '进行中')}</option>
                            <option value="COMPLETED">{tr('Completed', '已结束')}</option>
                          </select>
                        </td>
                        {/* Mode A: Single-Map Default Win / Forfeit Control */}
                        <td className="py-2.5 px-3">
                          {step.action === 'PICK' || step.action === 'DECIDER' ? (
                            <div className="flex flex-col gap-1 min-w-[148px]">
                              <select
                                aria-label={`Veto step ${idx + 1} default win`}
                                data-testid={`veto-step-${idx + 1}-default-win-select`}
                                value={defaultWinner ?? 'NONE'}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const nextWinner: ForfeitWinnerSlot =
                                    raw === 'teamA' || raw === 'teamB' ? raw : null;
                                  void setVetoStepDefaultWin(
                                    step.id,
                                    nextWinner,
                                    step.defaultWinLabel,
                                  );
                                }}
                                className={`border rounded px-2 py-1 text-xs font-semibold ${
                                  isDefaultWinMap
                                    ? 'bg-[#FFE314] border-[#0B0E14] text-[#0B0E14]'
                                    : 'bg-[#F8FAFC] border-slate-300 text-[#0F172A]'
                                }`}
                              >
                                <option value="NONE">{tr('None', '无')}</option>
                                <option value="teamA">
                                  {hydratedTeamA.meta.shortName} {tr('Default Win', '默认胜')}
                                </option>
                                <option value="teamB">
                                  {hydratedTeamB.meta.shortName} {tr('Default Win', '默认胜')}
                                </option>
                              </select>
                              {isDefaultWinMap && (
                                <select
                                  aria-label={`Veto step ${idx + 1} default win label`}
                                  data-testid={`veto-step-${idx + 1}-default-win-label`}
                                  value={normalizeMapDefaultWinLabel(step.defaultWinLabel)}
                                  onChange={(e) =>
                                    void setVetoStepDefaultWin(
                                      step.id,
                                      defaultWinner,
                                      e.target.value,
                                    )
                                  }
                                  className="bg-[#030918] border border-[#1E2E52] rounded px-2 py-0.5 text-[10px] font-mono-tabular font-bold uppercase text-[#FFE314]"
                                >
                                  {MAP_DEFAULT_WIN_LABEL_PRESETS.map((preset) => (
                                    <option key={preset} value={preset}>
                                      {preset}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs font-mono-tabular text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {isDefaultWinMap && defaultWinnerMeta ? (
                            <div
                              data-testid={`veto-step-${idx + 1}-default-win-score-badge`}
                              className="inline-flex items-center justify-center gap-1.5 bg-[#030918] border border-[#FFE314] px-2.5 py-1 text-[11px] font-mono-tabular font-bold uppercase text-[#FFE314] whitespace-nowrap"
                            >
                              <span>{defaultWinnerMeta.shortName}</span>
                              <span className="text-white/45">·</span>
                              <span>W / FF</span>
                            </div>
                          ) : !canShowScores ? (
                            <span
                              data-testid={
                                step.action === 'BAN'
                                  ? `veto-step-${idx + 1}-ban-no-score`
                                  : `veto-step-${idx + 1}-upcoming-no-score`
                              }
                              className="inline-block w-full text-center text-xs font-mono-tabular text-slate-500 uppercase"
                            >
                              -
                            </span>
                          ) : (
                            <div
                              data-testid={`veto-step-${idx + 1}-score-inputs`}
                              className="inline-flex items-center justify-center gap-1.5"
                            >
                              <input
                                type="number"
                                autoComplete="off"
                                spellCheck={false}
                                autoCorrect="off"
                                autoCapitalize="off"
                                aria-label={`Veto step ${idx + 1} score A`}
                                min={0}
                                placeholder="0"
                                value={step.scoreA ?? ''}
                                onChange={(e) =>
                                  updateVetoStep(step.id, {
                                    scoreA: e.target.value === '' ? undefined : Number(e.target.value),
                                  })
                                }
                                className="w-14 bg-[#F8FAFC] border border-slate-300 rounded px-2 py-1 text-xs font-mono-tabular text-[#0F172A] text-center"
                              />
                              <span className="text-slate-500">-</span>
                              <input
                                type="number"
                                autoComplete="off"
                                spellCheck={false}
                                autoCorrect="off"
                                autoCapitalize="off"
                                aria-label={`Veto step ${idx + 1} score B`}
                                min={0}
                                placeholder="0"
                                value={step.scoreB ?? ''}
                                onChange={(e) =>
                                  updateVetoStep(step.id, {
                                    scoreB: e.target.value === '' ? undefined : Number(e.target.value),
                                  })
                                }
                                className="w-14 bg-[#F8FAFC] border border-slate-300 rounded px-2 py-1 text-xs font-mono-tabular text-[#0F172A] text-center"
                              />
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Move veto step ${idx + 1} up`}
                              disabled={idx === 0}
                              onClick={() => reorderVetoStep(step.id, 'UP')}
                              className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move veto step ${idx + 1} down`}
                              disabled={idx === matchConfig.vetoSteps.length - 1}
                              onClick={() => reorderVetoStep(step.id, 'DOWN')}
                              className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete veto step ${idx + 1}`}
                              onClick={() => removeVetoStep(step.id)}
                              className="p-1.5 rounded bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
        </div>
        )}

        {/* Deck 3: Label & Team Styles (moved from Theme tab) */}
        {activeDeck === 'styles' && (
          <div data-testid="match-deck-styles">
            <LabelTeamStylesSection />
          </div>
        )}

        {/* Deck 4: Live GSI Scanner */}
        {activeDeck === 'scanner' && (
          <div data-testid="match-deck-scanner">
            <LiveGsiPlayerScanner />
          </div>
        )}
      </div>
      <AssignPlayerSlotsModal isOpen={isSlotModalOpen} onClose={() => setIsSlotModalOpen(false)} />
    </main>
  );
}
