import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Database,
  FileCode2,
  Headphones,
  HelpCircle,
  Info,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Terminal,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { LivePlayerState, PlayerMetadata, TeamSide } from '../../types/stagex';
import {
  MAP_DISPLAY_NAMES,
  sanitizeCoachSteamIds,
  toggleCoachSteamId,
} from '../../utils/defaultData';
import {
  buildCs2PlayerBindScript,
  resolveSpecPlayerSlot,
} from '../../utils/smartObserverEngine';
import {
  buildPlayerLookupIndex,
  resolveRegisteredPlayerForLive,
} from '../../utils/playerMatcher';
import {
  buildPlayerFromGsiTelemetry,
  computeDisplayRoundNumber,
  computeGsiConnectionStatus,
  computeLiveKastPercent,
  computeLivePlayerRating,
  computeSxRating2Breakdown,
  detectZeroIndexedObserverSlots,
  formatCountdown,
  formatGsiStatusLabel,
  formatMoneyUsd,
  formatObserverHotkey,
  normalizeMapKey,
  normalizeObserverSlot,
  resolveCanonicalObserverSlot,
  resolveDefaultTeamForLivePlayer,
} from '../../utils/stagexLogic';
import { TeamLogo } from '../shared/TeamLogo';
import {
  AdminSubNav,
  usePersistedSubTab,
  type AdminSubNavItem,
} from '../shared/AdminSubNav';
import { DemoPage } from './DemoPage';

type LiveDeckId = 'roster' | 'demo' | 'debug';
const LIVE_SUBNAV_IDS: readonly LiveDeckId[] = ['roster', 'demo', 'debug'] as const;

export function LivePage() {
  const {
    live,
    liveLedger,
    latestGsiPlayerStats,
    players,
    teams,
    matchConfig,
    updateMatchConfig,
    hydratedTeamA,
    hydratedTeamB,
    normalizedHud,
    gsiLastPacketMs,
    gsiDebugLogs,
    clearGsiDebugLogs,
    socketStatus,
    socketUrl,
    autoSyncLiveStatsToDb,
    setAutoSyncLiveStatsToDb,
    commitLiveStatsToDb,
    resetLiveLedger,
    upsertPlayer,
    upsertPlayersBatch,
    showCs2Ui,
    showCsgoUi,
    sharedPreferences,
  } = useStageX();
  const spectatorSwitchingEnabled = sharedPreferences.spectatorSwitchingEnabled ?? false;
  const { config: smartObserverConfig, decision: smartObserverDecision, specPlayer } =
    useSmartObserver();
  const { ui, tr } = useUiTranslation();

  const coachSteamIds = useMemo(
    () => sanitizeCoachSteamIds(matchConfig.coachSteamIds),
    [matchConfig.coachSteamIds],
  );
  const coachSteamIdSet = useMemo(() => new Set(coachSteamIds), [coachSteamIds]);

  const [activeDeck, setActiveDeck] = usePersistedSubTab<LiveDeckId>(
    'live',
    LIVE_SUBNAV_IDS,
    'roster',
  );
  const [teamOverrides, setTeamOverrides] = useState<Record<string, string>>({});
  const [copiedSteamId, setCopiedSteamId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    if (socketStatus !== 'CONNECTED' || gsiLastPacketMs === null) {
      return;
    }
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [socketStatus, gsiLastPacketMs]);

  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => setToastMessage(null), 3000);
    return () => window.clearTimeout(id);
  }, [toastMessage]);

  const playerLookupIndex = useMemo(() => buildPlayerLookupIndex(players), [players]);
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const gsiHealth = computeGsiConnectionStatus(socketStatus, gsiLastPacketMs, nowMs);
  const gsiLabel = formatGsiStatusLabel(gsiHealth, live.gameSource);
  const lastPacketAgeSec =
    gsiLastPacketMs !== null ? Math.max(0, Math.floor((nowMs - gsiLastPacketMs) / 1000)) : null;
  const lastPacketFormatted =
    gsiLastPacketMs !== null ? new Date(gsiLastPacketMs).toLocaleTimeString() : tr('Never', '从未');
  const displayRound = computeDisplayRoundNumber(live.map.round, live.round.phase, {
    ctScore: live.map.ctScore,
    tScore: live.map.tScore,
    mapPhase: live.map.phase,
  });
  const normalizedLiveMapKey = normalizeMapKey(live.map.name);
  const displayMapName =
    MAP_DISPLAY_NAMES[normalizedLiveMapKey] ??
    MAP_DISPLAY_NAMES[live.map.name] ??
    normalizedLiveMapKey.replace(/^de_/, '');

  const { teamAPlayers, teamBPlayers, unregisteredPlayers, canonicalSlotBySteamId } = useMemo(() => {
    const isZeroIndexed = detectZeroIndexedObserverSlots(
      live.players.map((p) => ({
        teamSide: p.teamSide,
        rawSlot: typeof p.rawObserverSlot === 'number' ? p.rawObserverSlot : p.observerSlot,
      })),
      live.gameSource,
    );
    const slotMap = new Map<string, number>();
    const sortWeightMap = new Map<string, number>();
    for (const p of live.players) {
      const raw = typeof p.rawObserverSlot === 'number' ? Math.trunc(p.rawObserverSlot) : undefined;
      const slot =
        isZeroIndexed && raw !== undefined
          ? resolveCanonicalObserverSlot(raw, true, p.observerSlot)
          : normalizeObserverSlot(p.observerSlot);
      slotMap.set(p.steamId64, slot);
      const isOverflowSlot =
        (isZeroIndexed && raw !== undefined && (raw < 0 || raw >= 10)) ||
        (!isZeroIndexed && raw !== undefined && (raw < 0 || raw > 10)) ||
        (typeof p.observerSlot === 'number' && p.observerSlot > 10);
      sortWeightMap.set(
        p.steamId64,
        isOverflowSlot ? 100 + Math.max(0, raw ?? Math.trunc(p.observerSlot)) : slot,
      );
    }
    const sorted = [...live.players].sort(
      (a, b) =>
        (sortWeightMap.get(a.steamId64) ?? normalizeObserverSlot(a.observerSlot)) -
        (sortWeightMap.get(b.steamId64) ?? normalizeObserverSlot(b.observerSlot)),
    );
    return {
      teamAPlayers: sorted.filter((p) => p.teamSide === hydratedTeamA.side),
      teamBPlayers: sorted.filter((p) => p.teamSide === hydratedTeamB.side),
      unregisteredPlayers: sorted.filter(
        (p) =>
          !coachSteamIdSet.has(p.steamId64) &&
          !resolveRegisteredPlayerForLive(
            { steamId64: p.steamId64, name: p.name, teamSide: p.teamSide },
            playerLookupIndex,
            matchConfig,
          ),
      ),
      canonicalSlotBySteamId: slotMap,
    };
  }, [
    live.players,
    live.gameSource,
    playerLookupIndex,
    matchConfig,
    hydratedTeamA.side,
    hydratedTeamB.side,
    coachSteamIdSet,
  ]);

  const hasOverflowOrCoachMatch =
    teamAPlayers.length > 5 ||
    teamBPlayers.length > 5 ||
    live.players.length > 10 ||
    coachSteamIds.length > 0;

  const handleToggleCoach = (lp: LivePlayerState) => {
    const wasCoach = coachSteamIdSet.has(lp.steamId64);
    const nextCoachSteamIds = toggleCoachSteamId(coachSteamIds, lp.steamId64);
    updateMatchConfig({ coachSteamIds: nextCoachSteamIds });
    setToastMessage(
      wasCoach
        ? tr(
            `Removed Coach flag from ${lp.name} — restored to HUD lineup`,
            `已取消 ${lp.name} 的教练标记 — 已恢复至 HUD 阵容`,
          )
        : tr(
            `Marked ${lp.name} as Coach — removed from HUD player bars`,
            `已将 ${lp.name} 标记为教练 — 已从 HUD 血条中移除`,
          ),
    );
  };

  const handleClearAllCoaches = () => {
    if (coachSteamIds.length === 0) return;
    updateMatchConfig({ coachSteamIds: [] });
    setToastMessage(tr('Cleared all Coach flags', '已清除所有教练标记'));
  };

  const getAssignedTeamId = (livePlayer: LivePlayerState): string => {
    if (Object.prototype.hasOwnProperty.call(teamOverrides, livePlayer.steamId64)) {
      return teamOverrides[livePlayer.steamId64];
    }
    return resolveDefaultTeamForLivePlayer(livePlayer.teamSide, matchConfig, teams);
  };

  const handleCopySteamId = async (steamId64: string) => {
    try {
      await navigator.clipboard?.writeText(steamId64);
    } catch {
      // Ignore clipboard permission failures in headless contexts
    }
    setCopiedSteamId(steamId64);
    window.setTimeout(() => {
      setCopiedSteamId((prev) => (prev === steamId64 ? null : prev));
    }, 1500);
  };

  const buildRealDbRecord = (lp: LivePlayerState): PlayerMetadata => {
    const teamId = getAssignedTeamId(lp);
    const ledger = liveLedger[lp.steamId64];
    const tracked = latestGsiPlayerStats[lp.steamId64];
    const rounds = Math.max(1, ledger?.roundsPlayed ?? 0);
    const adr =
      tracked?.statAdr ??
      (ledger && ledger.roundsPlayed > 0
        ? Number((ledger.damage / rounds).toFixed(1))
        : Number((lp.adr ?? 0).toFixed(1)));
    const kd =
      tracked?.statKd ??
      (lp.deaths > 0 ? Number((lp.kills / lp.deaths).toFixed(2)) : Number((lp.kills ?? 0).toFixed(2)));
    const hsPct =
      tracked?.statHsPercent ??
      (ledger && ledger.kills > 0
        ? Math.min(100, Math.round((ledger.hsKills / ledger.kills) * 100))
        : Math.round(lp.hsPercent ?? 0));

    return {
      ...buildPlayerFromGsiTelemetry(lp, teamId),
      signatureWeapon: tracked?.signatureWeapon ?? buildPlayerFromGsiTelemetry(lp, teamId).signatureWeapon,
      statKills: tracked?.statKills ?? lp.kills,
      statDeaths: tracked?.statDeaths ?? lp.deaths,
      statHeadshots: tracked?.statHeadshots ?? ledger?.hsKills ?? 0,
      statDamage: tracked?.statDamage ?? ledger?.damage ?? lp.damage ?? 0,
      statRoundsPlayed: tracked?.statRoundsPlayed ?? ledger?.roundsPlayed ?? 0,
      statWeaponKills: tracked?.statWeaponKills ?? ledger?.weaponKills ?? {},
      statAdr: adr,
      statKd: kd,
      statHsPercent: hsPct,
      statRating: ledger ? computeLivePlayerRating(ledger) : 0,
      statKast: ledger ? computeLiveKastPercent(ledger) : 0,
      statMultiKills: ledger ? ledger.k2 + ledger.k3 + ledger.k4 + ledger.k5 : 0,
      statOpeningKills: ledger?.openingKills ?? 0,
      statClutches: ledger?.clutchesWon ?? 0,
    };
  };

  const handleAddSingleToDb = (lp: LivePlayerState) => {
    const record = buildRealDbRecord(lp);
    upsertPlayer(record);
    setToastMessage(tr(`Registered ${lp.name} to Player Database`, `已将 ${lp.name} 登记至选手库`));
  };

  const handleImportAllUnregistered = () => {
    if (unregisteredPlayers.length === 0) return;
    const batch = unregisteredPlayers.map((lp) => buildRealDbRecord(lp));
    upsertPlayersBatch(batch);
    setToastMessage(
      tr(`Imported ${batch.length} new player(s) to Database`, `已导入 ${batch.length} 名新选手至数据库`),
    );
  };

  const handleCommitMatchStats = () => {
    const updatedCount = commitLiveStatsToDb();
    setToastMessage(
      updatedCount > 0
        ? tr(
            `Committed live stats for ${updatedCount} registered player(s) to Database`,
            `已将 ${updatedCount} 名已登记选手的实时数据提交至数据库`,
          )
        : tr(
            'No registered players matched current live SteamID64 feed',
            '当前实时 SteamID64 数据流中未匹配到已登记选手',
          ),
    );
  };

  const handleConfirmResetLedger = () => {
    resetLiveLedger();
    setConfirmReset(false);
    setToastMessage(tr('Live match stat counter reset to 0', '实时比赛数据计数器已归零'));
  };

  const phaseLabel =
    live.round.phaseCountdownType?.includes('timeout')
      ? live.round.phaseCountdownType.toUpperCase()
      : live.round.phase.toUpperCase();

  const renderTeamTable = (teamSlot: 'A' | 'B', sidePlayers: LivePlayerState[]) => {
    const teamView = teamSlot === 'A' ? hydratedTeamA : hydratedTeamB;
    const side = teamView.side;
    const sideAccent = side === 'CT' ? 'text-[#0284C7] border-sky-300' : 'text-[#D97706] border-amber-300';
    const sideBadge =
      side === 'CT'
        ? 'bg-sky-50 text-[#0284C7] border-sky-300'
        : 'bg-amber-50 text-[#B45309] border-amber-300';

    const activeTeamPlayers = sidePlayers.filter((p) => !coachSteamIdSet.has(p.steamId64));
    const coachCount = sidePlayers.length - activeTeamPlayers.length;
    const activeAliveCount = activeTeamPlayers.filter((p) => p.isAlive).length;
    const hasTeamOverflow = activeTeamPlayers.length > 5;
    const activeOrderBySteamId = new Map(
      activeTeamPlayers.map((p, index) => [p.steamId64, index]),
    );
    const coachColumnTooltip = tr(
      'Mark coaches occupying a CT/T player slot in 6v6 matches. Marked coaches are removed from the left/right HUD player bars so the displaced 5th active player fills the normal 5v5 slot. In CS2 6v6, use StageX Live/Caster/Watch buttons, F1–F10 spectate hotkeys, or the CS2 F1–F10 bind generator below (spec_player_by_accountid / spec_player_by_name).',
      '在 6v6 比赛中标记占据选手槽位的教练。设为教练后将自动从左右 HUD 选手血条中移除，让被挤出的第 5 名主力选手补入正常 5v5 槽位。在 CS2 6v6 中，请直接使用 StageX 观战按钮、F1–F10 观战快捷键或下方一键复制的 CS2 F1–F10 绑定（spec_player_by_accountid / spec_player_by_name）。',
    );

    return (
      <section
        data-testid={`live-roster-${teamSlot.toLowerCase()}`}
        data-team-slot={teamSlot}
        data-side={side}
        className="bg-white shadow-sm border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <TeamLogo team={teamView.meta} size={30} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2 py-0.5 rounded border text-[10px] font-mono-tabular font-bold ${sideBadge}`}>
                  {side}
                </span>
                <h2 className="text-base font-bold text-[#0F172A] uppercase tracking-wide">
                  {teamView.meta.name}
                </h2>
                {hasTeamOverflow && (
                  <span
                    data-testid={`live-team-overflow-badge-${teamSlot.toLowerCase()}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-[10px] font-semibold text-amber-800"
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>
                      {tr(
                        `${activeTeamPlayers.length} Active — Mark Coach to restore 5v5 HUD`,
                        `当前 ${activeTeamPlayers.length} 名活跃选手 — 请标记教练以恢复 5v5 HUD`,
                      )}
                    </span>
                  </span>
                )}
              </div>
              <p className="text-[11px] font-mono-tabular text-[#475569] tabular-nums">
                {activeAliveCount} {tr('Alive', '存活')} · {activeTeamPlayers.length} {tr('Active', '主力')}
                {coachCount > 0 ? ` · ${coachCount} ${tr('Coach', '教练')}` : ''} · {sidePlayers.length} {tr('Connected', '已连接')}
              </p>
            </div>
          </div>

          <div className={`px-3 py-1 rounded-lg border bg-white shadow-sm font-mono-tabular text-lg font-bold tabular-nums ${sideAccent}`}>
            {teamView.roundScore}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F1F5F9] text-[10px] font-mono-tabular text-[#475569] uppercase">
                <th className="py-2.5 px-3">{tr('Slot', '槽位')}</th>
                <th className="py-2.5 px-3">{tr('Player', '选手')}</th>
                <th className="py-2.5 px-2.5 text-center">
                  <span
                    title={coachColumnTooltip}
                    className="inline-flex items-center justify-center gap-1 cursor-help"
                  >
                    <span>{tr('Coach', '教练')}</span>
                    <HelpCircle className="w-3 h-3 text-slate-400" />
                  </span>
                </th>
                <th className="py-2.5 px-3">SteamID64</th>
                <th className="py-2.5 px-2.5 text-right">K / D / A</th>
                <th className="py-2.5 px-2.5 text-right">K/D</th>
                <th className="py-2.5 px-2.5 text-right">ADR</th>
                <th className="py-2.5 px-2.5 text-right">HS%</th>
                <th className="py-2.5 px-2.5 text-right">KAST</th>
                <th className="py-2.5 px-2.5 text-right">SX 2.0</th>
                <th className="py-2.5 px-2.5 text-center">{tr('2K–5K', '多杀')}</th>
                <th className="py-2.5 px-2.5 text-center">{tr('Open', '首杀')}</th>
                <th className="py-2.5 px-2.5 text-center">{tr('1vX', '残局')}</th>
                <th className="py-2.5 px-2.5 text-right">{tr('Cash', '经济')}</th>
                <th className="py-2.5 px-2.5 text-right">{tr('Equip', '装备')}</th>
                <th className="py-2.5 px-3 text-right">{tr('Database', '选手库')}</th>
              </tr>
            </thead>
            <tbody>
              {sidePlayers.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-8 text-center text-xs text-slate-500">
                    {tr(`No ${side} players connected yet.`, `暂无 ${side} 阵营选手连接。`)}
                  </td>
                </tr>
              ) : (
                sidePlayers.map((p, idx) => {
                  const isCoach = coachSteamIdSet.has(p.steamId64);
                  const activeOrderIdx = activeOrderBySteamId.get(p.steamId64);
                  const isOverflowDisplaced =
                    !isCoach && typeof activeOrderIdx === 'number' && activeOrderIdx >= 5;
                  const ledger = liveLedger[p.steamId64];
                  const resolvedDbMatch = resolveRegisteredPlayerForLive(
                    { steamId64: p.steamId64, name: p.name, teamSide: p.teamSide },
                    playerLookupIndex,
                    matchConfig,
                  );
                  const dbPlayer = resolvedDbMatch?.player;
                  const dbTeam = dbPlayer?.teamId ? teamById.get(dbPlayer.teamId) : undefined;
                  const canonicalSlot =
                    canonicalSlotBySteamId.get(p.steamId64) ?? p.observerSlot;
                  const slotLabel = isCoach
                    ? 'C'
                    : formatObserverHotkey(
                        canonicalSlot,
                        typeof activeOrderIdx === 'number' ? activeOrderIdx : idx,
                        teamSlot === 'A',
                      );
                  const kills = ledger?.kills ?? p.kills;
                  const deaths = ledger?.deaths ?? p.deaths;
                  const assists = ledger?.assists ?? p.assists;
                  const kdRatio = deaths > 0 ? (kills / deaths).toFixed(2) : kills.toFixed(2);
                  const tracked = latestGsiPlayerStats[p.steamId64];
                  const rounds = Math.max(1, ledger?.roundsPlayed ?? 1);
                  const adr = tracked
                    ? tracked.statAdr
                    : ledger && ledger.roundsPlayed > 0
                    ? Number((ledger.damage / rounds).toFixed(1))
                    : Number((p.adr ?? 0).toFixed(1));
                  const hsPct =
                    tracked
                      ? tracked.statHsPercent
                      : ledger && kills > 0
                      ? Math.min(100, Math.round((ledger.hsKills / kills) * 100))
                      : Math.round(p.hsPercent || 0);
                  const kastPct = ledger ? computeLiveKastPercent(ledger) : 0;
                  const sx2 = ledger ? computeSxRating2Breakdown(ledger) : null;
                  const rating = sx2 ? sx2.rating.toFixed(2) : '1.00';
                  const multiKillsText = ledger
                    ? `${ledger.k2}/${ledger.k3}/${ledger.k4}/${ledger.k5}`
                    : '0/0/0/0';
                  const openingText = ledger
                    ? `${ledger.openingKills}-${ledger.openingDeaths}`
                    : '0-0';
                  const clutchText = ledger ? `${ledger.clutchesWon}/${ledger.clutchAttempts}` : '0/0';
                  const equipVal = p.equipValue ?? 0;
                  const selectedTeamId = getAssignedTeamId(p);
                  const isCopied = copiedSteamId === p.steamId64;

                  const isSmartRec =
                    !isCoach &&
                    smartObserverConfig.mode !== 'OFF' &&
                    smartObserverDecision.topCandidate?.steamId64 === p.steamId64;
                  const specSlot = resolveSpecPlayerSlot(p);

                  return (
                    <tr
                      key={p.steamId64}
                      data-testid={`live-player-row-${p.steamId64}`}
                      data-coach={isCoach ? 'true' : 'false'}
                      className={`border-b border-slate-200 ${
                        isCoach
                          ? 'bg-violet-50/60 text-slate-500'
                          : isSmartRec
                          ? 'bg-sky-50/60'
                          : p.isAlive
                          ? 'bg-transparent'
                          : 'bg-slate-100/75 text-slate-500'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono-tabular tabular-nums">
                        <div className="flex items-center gap-1.5">
                          {spectatorSwitchingEnabled ? (
                            <button
                              type="button"
                              onClick={() => {
                                const label = dbPlayer?.alias || p.name;
                                void specPlayer(specSlot, label, p.steamId64).then((res) => {
                                  setToastMessage(
                                    res.ok
                                      ? hasOverflowOrCoachMatch && live.gameSource !== 'CSGO_LEGACY'
                                        ? tr(
                                            `Switched POV to ${label} (via SteamID)`,
                                            `已切换视角至 ${label}（通过 SteamID）`,
                                          )
                                        : tr(
                                            `Switched POV to ${label} (slot ${specSlot})`,
                                            `已切换视角至 ${label}（槽位 ${specSlot}）`,
                                          )
                                      : res.error ||
                                        tr(
                                          `Failed to switch POV to ${label} (slot ${specSlot})`,
                                          `无法切换视角至 ${label}（槽位 ${specSlot}）`,
                                        ),
                                  );
                                });
                              }}
                              title={
                                live.gameSource !== 'CSGO_LEGACY'
                                  ? tr(
                                      `Spectate ${dbPlayer?.alias || p.name} by SteamID (spec_player_by_accountid, 6v6 safe)`,
                                      `按 SteamID 观战 ${dbPlayer?.alias || p.name}（spec_player_by_accountid，支持 6v6）`,
                                    )
                                  : tr(
                                      `Spectate ${dbPlayer?.alias || p.name} (spec_player ${specSlot})`,
                                      `观战 ${dbPlayer?.alias || p.name} (spec_player ${specSlot})`,
                                    )
                              }
                              className={`w-6 h-6 rounded border flex items-center justify-center font-bold transition-colors cursor-pointer ${
                                isCoach
                                  ? 'bg-violet-100 hover:bg-violet-200 border-violet-300 text-violet-700'
                                  : isSmartRec
                                  ? 'bg-[#0284C7] border-[#0284C7] text-white'
                                  : 'bg-[#F8FAFC] hover:bg-slate-200 border-slate-300 text-slate-700'
                              }`}
                            >
                              {slotLabel}
                            </button>
                          ) : (
                            <span
                              className={`w-6 h-6 rounded border flex items-center justify-center font-bold ${
                                isCoach
                                  ? 'bg-violet-100 border-violet-300 text-violet-700'
                                  : isSmartRec
                                  ? 'bg-[#0284C7] border-[#0284C7] text-white'
                                  : 'bg-[#F8FAFC] border-slate-300 text-slate-700'
                              }`}
                            >
                              {slotLabel}
                            </span>
                          )}
                          <span
                            title={p.isAlive ? tr(`Alive (${p.hp} HP)`, `存活 (${p.hp} HP)`) : tr('Eliminated', '已阵亡')}
                            className={`w-2 h-2 rounded-full ${
                              p.isAlive ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-semibold truncate max-w-[140px] ${
                              isCoach ? 'text-slate-500 line-through' : 'text-[#0F172A]'
                            }`}
                          >
                            {p.name}
                          </span>
                          {isCoach && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-100 border border-violet-300 text-violet-800 text-[9px] font-bold uppercase tracking-wide shrink-0">
                              {tr('HUD HIDDEN', 'HUD 隐藏')}
                            </span>
                          )}
                          {isOverflowDisplaced && (
                            <span
                              title={tr(
                                'Displaced outside the 5-player HUD bar because >5 active players are on this team. Mark the coach to promote this player into the HUD.',
                                '因本队活跃选手超过 5 人而被挤出 HUD 血条。请标记教练以让该选手自动补入 HUD。',
                              )}
                              className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-800 text-[9px] font-bold uppercase tracking-wide shrink-0"
                            >
                              {tr('DISPLACED', '被挤出')}
                            </span>
                          )}
                          {isSmartRec && (
                            <span className="px-1.5 py-0.5 rounded bg-[#0284C7] text-white text-[9px] font-bold uppercase tracking-wide shrink-0">
                              REC
                            </span>
                          )}
                        </div>
                        {dbPlayer && (
                          <div className="text-[10px] font-mono-tabular text-[#B45309] truncate">
                            DB: {dbPlayer.alias}
                            {dbTeam ? ` · ${dbTeam.shortName}` : ''}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-2.5 text-center">
                        <button
                          type="button"
                          data-testid={`live-toggle-coach-${p.steamId64}`}
                          aria-pressed={isCoach}
                          onClick={() => handleToggleCoach(p)}
                          title={
                            isCoach
                              ? tr(
                                  `Unmark ${p.name} as Coach (restore to HUD player bars)`,
                                  `取消 ${p.name} 的教练标记（恢复显示到 HUD 血条）`,
                                )
                              : tr(
                                  `Mark ${p.name} as Coach (remove from HUD player bars so the displaced active player fills the 5v5 slot)`,
                                  `将 ${p.name} 标记为教练（从 HUD 血条移除，让被挤出的主力选手补入 5v5 槽位）`,
                                )
                          }
                          className={`inline-flex items-center justify-center gap-1 px-2 py-1 rounded border text-[10px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                            isCoach
                              ? 'bg-violet-600 hover:bg-violet-700 border-violet-600 text-white shadow-xs'
                              : 'bg-white hover:bg-violet-50 border-slate-300 hover:border-violet-300 text-slate-600 hover:text-violet-700'
                          }`}
                        >
                          <Headphones className="w-3 h-3 shrink-0" />
                          <span>{isCoach ? tr('Coach', '教练') : tr('Set Coach', '设为教练')}</span>
                        </button>
                      </td>

                      <td className="py-2.5 px-3 font-mono-tabular tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-[#475569]">{p.steamId64}</span>
                          <button
                            type="button"
                            onClick={() => handleCopySteamId(p.steamId64)}
                            aria-label={`Copy SteamID64 for ${p.name}`}
                            className="p-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                          >
                            {isCopied ? (
                              <Check className="w-3 h-3 text-emerald-700" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-tabular font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                        {kills} / {deaths} / {assists}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-tabular tabular-nums text-[#0F172A]">
                        {kdRatio}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-tabular tabular-nums text-[#0284C7] font-semibold">
                        {adr.toFixed(1)}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-tabular tabular-nums text-slate-700">
                        {hsPct}%
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-tabular tabular-nums text-slate-700">
                        {kastPct}%
                      </td>

                      <td
                        data-testid={`live-player-sx2-${p.steamId64}`}
                        title={
                          sx2
                            ? `SXI+ ${sx2.sxiPlus.toFixed(2)} | SXK ${sx2.sxk.toFixed(1)}% | SXE ${sx2.sxe.toFixed(2)} | SXP ${sx2.sxp.toFixed(2)}`
                            : 'Pre-match baseline 1.00'
                        }
                        className="py-2.5 px-2.5 text-right font-mono-tabular tabular-nums font-bold text-[#B45309]"
                      >
                        {rating}
                      </td>

                      <td className="py-2.5 px-2.5 text-center font-mono-tabular tabular-nums text-slate-700">
                        {multiKillsText}
                      </td>

                      <td className="py-2.5 px-2.5 text-center font-mono-tabular tabular-nums text-slate-700">
                        {openingText}
                      </td>

                      <td className="py-2.5 px-2.5 text-center font-mono-tabular tabular-nums text-slate-700">
                        {clutchText}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-tabular tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatMoneyUsd(p.money)}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-tabular tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMoneyUsd(equipVal)}
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        {dbPlayer ? (
                          <span
                            data-testid={`live-db-status-${p.steamId64}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-[10px] font-mono-tabular font-bold text-emerald-700 uppercase whitespace-nowrap"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>{tr('IN DATABASE', '已入库')}</span>
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              data-testid={`live-db-status-${p.steamId64}`}
                              className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-300 text-[10px] font-mono-tabular font-bold text-[#B45309] uppercase"
                            >
                              {tr('UNREGISTERED', '未登记')}
                            </span>
                            <select
                              aria-label={tr(`Assign team for ${p.name}`, `为 ${p.name} 分配战队`)}
                              value={selectedTeamId}
                              onChange={(e) =>
                                setTeamOverrides((prev) => ({
                                  ...prev,
                                  [p.steamId64]: e.target.value,
                                }))
                              }
                              className="px-2 py-1 bg-[#F8FAFC] border border-slate-300 rounded text-[11px] text-[#0F172A]"
                            >
                              <option value="">{tr('No Team', '无战队')}</option>
                              {teams.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.shortName}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              data-testid={`live-add-player-${p.steamId64}`}
                              onClick={() => handleAddSingleToDb(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold whitespace-nowrap"
                            >
                              <UserPlus className="w-3 h-3" />
                              <span>{tr('+ Add to DB', '+ 加入选手库')}</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  const navItems: ReadonlyArray<AdminSubNavItem<LiveDeckId>> = [
    {
      id: 'roster',
      label: ui.live.tabs.roster,
      icon: Activity,
      badge: live.players.length,
      accent: 'amber',
    },
    {
      id: 'demo',
      label: ui.live.tabs.demo,
      icon: FileCode2,
      accent: 'cyan',
    },
    {
      id: 'debug',
      label: ui.live.tabs.debug,
      icon: Terminal,
      badge: gsiDebugLogs.length,
      accent: 'cyan',
    },
  ];

  return (
    <main className="stagex-admin-panel font-sans min-h-screen bg-[#F1F5F9] text-[#0F172A]">
      <AdminSubNav
        pageKey="live"
        items={navItems}
        activeId={activeDeck}
        onChange={setActiveDeck}
        maxWidthClass="max-w-[1600px]"
      />

      <div className="max-w-[1600px] mx-auto px-6 py-4 space-y-4">
        {/* Page Header & Actions */}
        {activeDeck !== 'demo' && (
        <div className="pb-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Activity className="w-5 h-5 text-emerald-700" />
            <h1 className="font-display text-2xl font-bold tracking-wide text-[#0F172A] uppercase">
              {ui.live.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {toastMessage && (
              <span
                data-testid="live-page-toast"
                className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-xs font-semibold text-emerald-700"
              >
                {toastMessage}
              </span>
            )}

            {coachSteamIds.length > 0 && (
              <button
                type="button"
                data-testid="live-clear-coaches-btn"
                onClick={handleClearAllCoaches}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-300 text-xs font-semibold text-violet-800 transition-colors cursor-pointer"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>
                  {tr(
                    `Clear Coaches (${coachSteamIds.length})`,
                    `清除教练标记 (${coachSteamIds.length})`,
                  )}
                </span>
              </button>
            )}

            <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white shadow-sm border border-slate-200 text-xs font-semibold text-[#0F172A] cursor-pointer">
              <input
                type="checkbox"
                data-testid="toggle-auto-sync-live-stats"
                checked={autoSyncLiveStatsToDb}
                onChange={(e) => setAutoSyncLiveStatsToDb(e.target.checked)}
                className="rounded border-slate-300 bg-white text-emerald-500"
              />
              <RefreshCw className="w-3.5 h-3.5 text-emerald-700" />
              <span>{ui.live.autoSyncLabel}</span>
            </label>

            <button
              type="button"
              data-testid="live-import-all-btn"
              disabled={unregisteredPlayers.length === 0}
              onClick={handleImportAllUnregistered}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold transition-colors"
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                {ui.live.importAllUnregistered} ({unregisteredPlayers.length})
              </span>
            </button>

            <button
              type="button"
              data-testid="live-commit-stats-btn"
              onClick={handleCommitMatchStats}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{ui.live.commitStatsBtn}</span>
            </button>

            {confirmReset ? (
              <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-300 rounded-lg px-2 py-1">
                <button
                  type="button"
                  data-testid="live-confirm-reset-btn"
                  onClick={handleConfirmResetLedger}
                  className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                >
                  {ui.live.confirmResetBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-xs text-[#0F172A]"
                >
                  {ui.common.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="live-reset-counter-btn"
                onClick={() => setConfirmReset(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white shadow-sm hover:bg-rose-100 border border-slate-200 hover:border-rose-300 text-xs font-semibold text-slate-700 hover:text-rose-800 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{ui.live.resetLedgerBtn}</span>
              </button>
            )}
          </div>
        </div>
        )}

        {activeDeck === 'roster' && (
        <div data-testid="live-deck-roster" className="space-y-5">
        {/* Live Server Status Banner */}
        <section
          data-testid="live-server-status-banner"
          className="bg-white shadow-sm border border-slate-200 rounded-xl p-5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-5 items-center"
        >
          {/* Team A */}
          <div className="flex items-center justify-between gap-4 bg-[#F8FAFC] border border-slate-200 rounded-lg px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <TeamLogo team={hydratedTeamA.meta} size={36} />
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#0F172A] uppercase truncate">
                  {hydratedTeamA.meta.name}
                </div>
                <div className="text-[11px] font-mono-tabular text-[#475569]">
                  {hydratedTeamA.meta.shortName} · {tr('Side', '阵营')} {hydratedTeamA.side} · {tr('Series', '大分')} {hydratedTeamA.seriesScore}
                </div>
              </div>
            </div>
            <div className="font-mono-tabular text-3xl font-bold text-[#0F172A] tabular-nums">
              {hydratedTeamA.roundScore}
            </div>
          </div>

          {/* Center Match Metadata */}
          <div className="flex flex-col items-center justify-center text-center px-4 space-y-1.5">
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded border text-[11px] font-mono-tabular font-bold uppercase ${
                  gsiHealth === 'LIVE'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : gsiHealth === 'IDLE'
                    ? 'bg-amber-50 border-amber-300 text-[#B45309]'
                    : 'bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                {gsiLastPacketMs ? gsiLabel : tr('STANDBY (AWAITING GSI)', '待机（等待 GSI 数据）')}
              </span>
              <span className="px-2.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono-tabular font-bold text-[#B45309] uppercase">
                {phaseLabel}
              </span>
            </div>

            <div className="flex items-center gap-3 font-mono-tabular text-sm text-[#0F172A] tabular-nums">
              <span className="font-bold uppercase tracking-wider">{displayMapName}</span>
              <span className="text-slate-600">·</span>
              <span>{tr(`Round ${displayRound}`, `第 ${displayRound} 回合`)}</span>
              <span className="text-slate-600">·</span>
              <span className="text-[#0284C7] font-bold">
                {formatCountdown(live.round.phaseEndsInSec)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-[#475569]">
              <Database className="w-3 h-3 text-slate-500" />
              <span>
                {tr(
                  `${players.length} DB Profiles · ${unregisteredPlayers.length} Unregistered Live`,
                  `选手库 ${players.length} 人 · 场内未登记 ${unregisteredPlayers.length} 人`,
                )}
              </span>
            </div>
          </div>

          {/* Team B */}
          <div className="flex items-center justify-between gap-4 bg-[#F8FAFC] border border-slate-200 rounded-lg px-4 py-3">
            <div className="font-mono-tabular text-3xl font-bold text-[#0F172A] tabular-nums">
              {hydratedTeamB.roundScore}
            </div>
            <div className="flex items-center gap-3 min-w-0 text-right">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#0F172A] uppercase truncate">
                  {hydratedTeamB.meta.name}
                </div>
                <div className="text-[11px] font-mono-tabular text-[#475569]">
                  {tr('Series', '大分')} {hydratedTeamB.seriesScore} · {tr('Side', '阵营')} {hydratedTeamB.side} · {hydratedTeamB.meta.shortName}
                </div>
              </div>
              <TeamLogo team={hydratedTeamB.meta} size={36} />
            </div>
          </div>
        </section>

        {/* Team A & Team B Locked Live Roster Tables */}
        <div className="space-y-5">
          {renderTeamTable('A', teamAPlayers)}
          {renderTeamTable('B', teamBPlayers)}
        </div>

        {/* OB Operator Note: CS2 6v6 Coach Slot Limitation & Perspective Switching Guidance */}
        <section
          data-testid="live-coach-ob-operator-note"
          className={`rounded-xl border px-5 py-3.5 flex items-start gap-3 text-xs ${
            hasOverflowOrCoachMatch
              ? 'bg-amber-50/80 border-amber-300 text-amber-950'
              : 'bg-sky-50/60 border-sky-200 text-slate-700'
          }`}
        >
          <Info
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              hasOverflowOrCoachMatch ? 'text-amber-600' : 'text-[#0284C7]'
            }`}
          />
          <div className="space-y-2 leading-relaxed flex-1">
            <div className="font-bold uppercase tracking-wide text-[11px] text-[#0F172A]">
              {tr(
                'OB Operator Note · CS2 Coach Slots (6v6) & Perspective Switching',
                'OB 导播提示 · CS2 教练占位（6v6）与视角切换说明',
              )}
            </div>
            <p>
              {tr(
                'In matches where coaches occupy official CT/T slots at start (6v6) and self-kill after freeze time, mark each coach with the Coach button above to remove them from the left/right HUD player bars so the displaced active player automatically fills the normal 5v5 lineup.',
                '在教练开局占据正式 CT/T 槽位（6v6）并在冻结时间结束后自杀进入替补席的比赛中，请在上方点击「设为教练」按钮：系统会自动将其从左右 HUD 选手血条中移除，并让被挤出的主力选手补入正常 5v5 阵容。',
              )}
            </p>
            <p className="text-[11px] opacity-90">
              {tr(
                'CS2 6v6 Limitation: CS2 only supports 10 standard slot hotkeys (1–0), and spec_next alternates left-to-right (1→6→2→7→3→8→4→9→5→10) instead of cycling 1→12. StageX automatically targets players directly by Steam AccountID (spec_player_by_accountid, with spec_player_by_name fallback) when you click Live POV buttons, Caster Desk buttons, Smart Observer Watch buttons, or press StageX Spectate Hotkeys (1–0 / F1–F10, configurable as global in-game hotkeys in Settings → Hotkeys).',
                'CS2 6v6 观战限制：CS2 原生仅支持 10 个数字键槽位（1–0），且 spec_next 会左右交替切换（1→6→2→7→3→8→4→9→5→10）而无法按 1→12 顺序切换。在 StageX 中点击本页观战按钮、解说台选手按钮、Smart Observer 的 Watch 按钮，或使用 StageX 观战快捷键（1–0 / F1–F10，可在「设置 → 快捷键」一键绑定全局 F1–F10），都会自动通过 Steam AccountID（spec_player_by_accountid，辅以 spec_player_by_name 兜底）精准切到对应主力选手。',
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                data-testid="live-copy-cs2-name-binds-btn"
                disabled={normalizedHud.players1To10.length === 0}
                onClick={() => {
                  const script = buildCs2PlayerBindScript(normalizedHud.players1To10, 'name');
                  if (!script) return;
                  void navigator.clipboard?.writeText(script);
                  setToastMessage(
                    tr(
                      `Copied ${normalizedHud.players1To10.length} CS2 F1–F10 name binds (spec_player_by_name) to clipboard`,
                      `已复制 ${normalizedHud.players1To10.length} 条 CS2 F1–F10 名称观战绑定（spec_player_by_name）`,
                    ),
                  );
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white hover:bg-slate-50 border border-slate-300 text-[11px] font-semibold text-[#0F172A] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Copy className="w-3 h-3" />
                <span>
                  {tr(
                    'Copy CS2 F1–F10 Binds (spec_player_by_name)',
                    '复制 CS2 F1–F10 绑定（按名称）',
                  )}
                </span>
              </button>
              <button
                type="button"
                data-testid="live-copy-cs2-accountid-binds-btn"
                disabled={normalizedHud.players1To10.length === 0}
                onClick={() => {
                  const script = buildCs2PlayerBindScript(normalizedHud.players1To10, 'accountid');
                  if (!script) return;
                  void navigator.clipboard?.writeText(script);
                  setToastMessage(
                    tr(
                      `Copied ${normalizedHud.players1To10.length} CS2 F1–F10 SteamID binds (spec_player_by_accountid) to clipboard`,
                      `已复制 ${normalizedHud.players1To10.length} 条 CS2 F1–F10 SteamID 观战绑定（spec_player_by_accountid）`,
                    ),
                  );
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white hover:bg-slate-50 border border-slate-300 text-[11px] font-semibold text-[#0F172A] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Copy className="w-3 h-3" />
                <span>
                  {tr(
                    'Copy CS2 F1–F10 Binds (spec_player_by_accountid)',
                    '复制 CS2 F1–F10 绑定（按 SteamID）',
                  )}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* SX Rating 2.0 (GSI Edition) Formula & Telemetry Reference Card (Collapsed by default) */}
        <details
          data-testid="sx-rating-2-info-card"
          className="bg-white border border-slate-200 rounded-xl px-5 py-3 group"
        >
          <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#0F172A] select-none">
            <span className="uppercase tracking-wider">{tr('SX Rating 2.0 Formula & Weights', 'SX Rating 2.0 评分公式与权重')}</span>
            <span className="font-mono-tabular text-[11px] text-[#0284C7]">
              SX 2.0 = 0.0072·SXK + 0.35·KPR − 0.52·DPR + 0.24·SXI+ + SXE + SXP + 0.14
            </span>
          </summary>

          <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200 space-y-1">
              <div className="font-bold text-[#0284C7]">{tr('SXI+ · StageX Impact', 'SXI+ · 影响力评分')}</div>
              <div className="font-mono-tabular text-[11px] text-[#0F172A]">
                1.60·KPR + 0.40·APR + 0.35·(FK−FD)/R + 0.50·CL/R + 0.25·MKw/R − 0.25
              </div>
              <p className="text-[11px] text-[#475569]">
                {tr(
                  'Rewards opening picks, 1vN clutches, and multi-kill rounds (2K/3K/4K/5K).',
                  '奖励首杀、1vN 残局获胜及多杀回合（2K/3K/4K/5K）。',
                )}
              </p>
            </div>

            <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200 space-y-1">
              <div className="font-bold text-[#B45309]">{tr('SXK · Combat Involvement %', 'SXK · 参与度 (KAST%)')}</div>
              <div className="font-mono-tabular text-[11px] text-[#0F172A]">
                {tr('% rounds with Kill, Assist, Survival, or 5s Trade (0–100)', '含击杀、助攻、存活或 5 秒补枪的回合占比（0–100）')}
              </div>
              <p className="text-[11px] text-[#475569]">
                {tr(
                  'Detects teammate revenge kills within 5,000ms of elimination directly via GSI diffs.',
                  '直接通过 GSI 帧差分检测阵亡后 5,000 毫秒内的队友补枪。',
                )}
              </p>
            </div>

            <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200 space-y-1">
              <div className="font-bold text-emerald-700">{tr('SXE · Eco & Damage Efficiency', 'SXE · 经济与伤害效率')}</div>
              <div className="font-mono-tabular text-[11px] text-[#0F172A]">
                0.0032·ADR + 0.04·(Eco Kills / R)
              </div>
              <p className="text-[11px] text-[#475569]">
                {tr(
                  'Scales ADR alongside kills secured against sub-$2,000 equipment opponents.',
                  '综合场均伤害 (ADR) 以及面对装备低于 $2,000 对手时的击杀权重。',
                )}
              </p>
            </div>

            <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200 space-y-1">
              <div className="font-bold text-[#0F172A]">{tr('SXP · Precision & MVPs', 'SXP · 精准度与 MVP')}</div>
              <div className="font-mono-tabular text-[11px] text-[#0F172A]">
                0.08·min(1, HS/K) + 0.15·(MVPs / R)
              </div>
              <p className="text-[11px] text-[#475569]">
                {tr(
                  'Credits headshot precision and official CS2 round MVP stars.',
                  '计入爆头精准度与 CS2 官方回合 MVP 星数。',
                )}
              </p>
            </div>
          </div>
        </details>
        </div>
        )}

        {activeDeck === 'demo' && (
          <div data-testid="live-deck-demo">
            <DemoPage embedded />
          </div>
        )}

        {/* Deck 2: GSI Debug Log & Last-Packet Timestamp Panel */}
        {activeDeck === 'debug' && (
        <div data-testid="live-deck-debug" className="space-y-5">
        <section
          data-testid="gsi-debug-panel"
          className="bg-white shadow-sm border border-slate-200 rounded-[10px] overflow-hidden"
        >
          <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Terminal className="w-4 h-4 text-emerald-700" />
              <div>
                <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wide">
                  {tr('GSI Packet Debug Log', 'GSI 数据包调试日志')} (
                  {showCs2Ui && showCsgoUi
                    ? 'CS2 & CS:GO Legacy'
                    : showCsgoUi
                    ? 'CS:GO Legacy'
                    : 'CS2'}
                  )
                </h2>
                <p className="text-[11px] font-mono-tabular text-[#475569]">
                  {tr('Endpoints', '接收端点')}: <span className="text-[#B45309]">{socketUrl}/gsi</span> &amp;{' '}
                  <span className="text-slate-700">http://localhost:3001/gsi</span> · {tr('Idle timeout: 10s', '空闲超时：10 秒')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                data-testid="gsi-last-packet-timestamp"
                className="flex items-center gap-2 px-3 py-1.5 rounded-[10px] bg-white shadow-sm border border-slate-200 text-xs font-mono-tabular tabular-nums"
              >
                <Clock className="w-3.5 h-3.5 text-[#0284C7]" />
                <span className="text-[#475569]">{tr('Last Packet:', '最新数据包：')}</span>
                <span className="font-bold text-[#0F172A]">{lastPacketFormatted}</span>
                {lastPacketAgeSec !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      gsiHealth === 'LIVE'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-[#B45309]'
                    }`}
                  >
                    {tr(`${lastPacketAgeSec}s ago`, `${lastPacketAgeSec} 秒前`)}
                  </span>
                )}
              </div>

              <button
                type="button"
                data-testid="gsi-clear-debug-btn"
                onClick={clearGsiDebugLogs}
                disabled={gsiDebugLogs.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-slate-100 hover:bg-slate-200 disabled:opacity-40 border border-slate-200 text-xs font-semibold text-[#0F172A] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>{tr('Clear Log', '清空日志')}</span>
              </button>
            </div>
          </div>

          <div className="p-4">
            {gsiDebugLogs.length === 0 ? (
              <div className="py-6 text-center text-xs font-mono-tabular text-[#475569] flex flex-col items-center gap-1.5">
                <Radio className="w-5 h-5 text-slate-500" />
                <span>
                  {tr(
                    `No GSI POST packets received yet. Launch ${
                      showCs2Ui && showCsgoUi ? 'CS2 or CS:GO' : showCsgoUi ? 'CS:GO' : 'CS2'
                    } with gamestate_integration_stagex.cfg installed.`,
                    `尚未收到任何 GSI POST 数据包。请安装 gamestate_integration_stagex.cfg 后启动 ${
                      showCs2Ui && showCsgoUi ? 'CS2 或 CS:GO' : showCsgoUi ? 'CS:GO' : 'CS2'
                    }。`,
                  )}
                </span>
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-[10px] bg-[#F8FAFC]">
                {gsiDebugLogs.map((entry) => (
                  <div
                    key={entry.id}
                    data-testid="gsi-debug-entry"
                    className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular tabular-nums"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-[#475569]">
                        {new Date(entry.receivedAtMs).toLocaleTimeString()}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold uppercase ${
                          entry.gameSource === 'CSGO_LEGACY'
                            ? 'bg-amber-100 text-[#B45309]'
                            : 'bg-sky-100 text-[#0284C7]'
                        }`}
                      >
                        {entry.gameSource === 'CSGO_LEGACY' ? 'CS:GO' : 'CS2'}
                      </span>
                      {entry.appid && (
                        <span className="text-slate-500">appid:{entry.appid}</span>
                      )}
                      {entry.port && (
                        <span className="text-slate-500">:{entry.port}</span>
                      )}
                      <span className="text-[#0F172A] font-semibold truncate">
                        {entry.mapName || tr('menu/lobby', '主菜单/大厅')}
                      </span>
                      {entry.roundPhase && (
                        <span className="text-emerald-700 uppercase">[{entry.roundPhase}]</span>
                      )}
                      {entry.bombState && (
                        <span className="text-rose-600 uppercase">C4:{entry.bombState}</span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-[#475569] shrink-0">
                      <span>{tr(`${entry.playerCount} player(s)`, `${entry.playerCount} 名选手`)}</span>
                      <span className="text-slate-500 truncate max-w-[260px]">
                        keys: {entry.payloadKeys.join(', ') || 'none'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Database Mapping Summary Footer */}
        <section className="bg-white shadow-sm border border-slate-200 rounded-[10px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#475569]">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#0284C7]" />
            <span>
              {tr(
                `Observer slots normalize automatically for ${
                  showCs2Ui && showCsgoUi ? 'CS2 and CS:GO Legacy' : showCsgoUi ? 'CS:GO Legacy' : 'CS2'
                } (Slots 1–5 left sidebar, Slots 6–0 right sidebar).`,
                `观战槽位已自动适配 ${
                  showCs2Ui && showCsgoUi ? 'CS2 与 CS:GO 旧版' : showCsgoUi ? 'CS:GO 旧版' : 'CS2'
                }（1–5 号位左侧，6–0 号位右侧）。`,
              )}
            </span>
          </div>
          <span className="font-mono-tabular text-[11px] text-slate-500 tabular-nums">
            {tr(`Total Connected: ${live.players.length} Players`, `当前连接总计：${live.players.length} 名选手`)}
          </span>
        </section>
        </div>
        )}
      </div>
    </main>
  );
}
