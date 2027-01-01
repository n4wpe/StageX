import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Calendar,
  Check,
  ChevronDown,
  Clapperboard,
  Cloud,
  Download,
  FolderKanban,
  Globe,
  HelpCircle,
  Layers,
  Map,
  Mic,
  Monitor,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  Tv,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import { useTeamWorkspace } from '../../context/TeamWorkspaceContext';
import type { SupportedLanguageCode } from '../../utils/clientPreferences';
import type { GsiGameSource, HudPreviewBackdrop, SocketStatus } from '../../types/stagex';
import {
  computeGsiConnectionStatus,
  formatDbImportSummaryToast,
} from '../../utils/stagexLogic';
import { getNextPlayersAliveTestPreview } from '../../utils/defaultData';
import { navigatePersistedSubTab } from './AdminSubNav';
import { SetupGuideModal } from './SetupGuideModal';

export type StageXRoute =
  | '/hud'
  | '/caster'
  | '/live'
  | '/director'
  | '/demo'
  | '/hlae'
  | '/theme'
  | '/tournament'
  | '/fixtures'
  | '/match'
  | '/teams'
  | '/players'
  | '/casters'
  | '/minimap'
  | '/copilot'
  | '/workspace'
  | '/settings';

interface TopSwitcherBarProps {
  route: StageXRoute;
  onNavigate: (next: StageXRoute) => void;
  hudBackdrop: HudPreviewBackdrop;
  onChangeHudBackdrop: (backdrop: HudPreviewBackdrop) => void;
  onOpenCsVersionModal?: () => void;
  onOpenWelcomeWizard?: () => void;
}

const SIDEBAR_COLLAPSE_STORAGE_KEY = 'stagex:sidebarCollapsed';

const SIDEBAR_NAV_TABS: Array<{
  route: StageXRoute;
  matchRoutes?: StageXRoute[];
  group: 'broadcast' | 'match' | 'system';
  navKey:
    | 'hud'
    | 'caster'
    | 'director'
    | 'live'
    | 'match'
    | 'fixtures'
    | 'event'
    | 'teams'
    | 'players'
    | 'casters'
    | 'theme'
    | 'hlae'
    | 'workspace'
    | 'settings';
  fallbackLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { route: '/hud', group: 'broadcast', navKey: 'hud', icon: Tv },
  { route: '/caster', matchRoutes: ['/caster', '/minimap'], group: 'broadcast', navKey: 'caster', icon: Map },
  { route: '/director', group: 'broadcast', navKey: 'director', icon: Clapperboard },
  { route: '/live', matchRoutes: ['/live', '/demo'], group: 'match', navKey: 'live', icon: Activity },
  { route: '/match', group: 'match', navKey: 'match', icon: Swords },
  { route: '/fixtures', group: 'match', navKey: 'fixtures', icon: Calendar },
  { route: '/tournament', group: 'match', navKey: 'event', icon: Trophy },
  { route: '/teams', group: 'match', navKey: 'teams', icon: Shield },
  { route: '/players', group: 'match', navKey: 'players', icon: Users },
  { route: '/casters', group: 'match', navKey: 'casters', fallbackLabel: 'Casters', icon: Mic },
  { route: '/theme', group: 'system', navKey: 'theme', icon: Palette },
  { route: '/hlae', group: 'system', navKey: 'hlae', icon: Video },
  { route: '/workspace', group: 'system', navKey: 'workspace', fallbackLabel: 'Workspace', icon: Cloud },
  { route: '/settings', group: 'system', navKey: 'settings', icon: Settings },
];

const GsiStatusPill = React.memo(function GsiStatusPill({
  socketStatus,
  gsiLastPacketMs,
  gameSource,
  heartbeatCount,
  collapsed,
}: {
  socketStatus: SocketStatus;
  gsiLastPacketMs: number | null;
  gameSource: GsiGameSource;
  heartbeatCount: number;
  collapsed?: boolean;
}) {
  const { ui } = useLanguage();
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

  const health = computeGsiConnectionStatus(socketStatus, gsiLastPacketMs, nowMs);
  const baseLabel =
    health === 'LIVE'
      ? ui.sidebar.status.gsiLive
      : health === 'IDLE'
      ? gsiLastPacketMs === null
        ? ui.sidebar.status.gsiWaiting
        : ui.sidebar.status.gsiIdle
      : ui.sidebar.status.gsiDisconnected;
  const gameTag = gameSource === 'CSGO_LEGACY' ? 'CS:GO' : gameSource === 'CS2' ? 'CS2' : '';
  const statusLabel = gameTag && health === 'LIVE' ? `${gameTag} · ${baseLabel}` : baseLabel;
  const ageSec =
    gsiLastPacketMs !== null ? Math.max(0, Math.floor((nowMs - gsiLastPacketMs) / 1000)) : null;
  const heartbeatSuffix =
    health === 'LIVE' && ageSec !== null
      ? ` · ${ageSec}s`
      : heartbeatCount > 0 && ageSec !== null
      ? ` · ${ageSec}s`
      : '';
  const dotClass =
    health === 'LIVE'
      ? 'bg-emerald-500'
      : health === 'IDLE'
      ? 'bg-amber-500'
      : 'bg-rose-500';
  const lastHbTitle =
    gsiLastPacketMs !== null
      ? `GSI: ${statusLabel} · Last heartbeat ${new Date(gsiLastPacketMs).toLocaleTimeString()} (${ageSec}s ago, ${heartbeatCount} logged)`
      : `GSI: ${statusLabel} · Awaiting POST /gsi heartbeat`;

  return (
    <div
      data-testid="gsi-status-pill"
      data-gsi-health={health}
      data-gsi-game={gameSource}
      data-gsi-heartbeats={heartbeatCount}
      title={lastHbTitle}
      className={`flex items-center text-[11px] font-mono-tabular tabular-nums text-slate-600 whitespace-nowrap ${
        collapsed ? 'justify-center py-1' : 'gap-2 py-0.5'
      }`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />
      {!collapsed && (
        <span className="truncate">
          {statusLabel}
          {heartbeatSuffix}
        </span>
      )}
    </div>
  );
});

export function TopSwitcherBar({
  route,
  onNavigate,
  hudBackdrop,
  onChangeHudBackdrop,
  onOpenCsVersionModal,
  onOpenWelcomeWizard,
}: TopSwitcherBarProps) {
  const {
    socketStatus,
    gsiLastPacketMs,
    gsiDebugLogs,
    live,
    tournament,
    clientStats,
    forceSyncObs,
    exportFullTournamentBundleJson,
    importTournamentDbJson,
    resetAllToDefaults,
    tournamentProfiles,
    activeProfileId,
    isProfileActionBusy,
    switchTournamentProfile,
    hudMode,
    setHudMode,
    overlayFlags,
    updateOverlayFlags,
    screenshotGameVersion,
    preferredCsVersion,
  } = useStageX();

  const {
    uiLanguage,
    hudLanguage,
    setUiLanguage,
    setHudLanguage,
    ui,
    languages,
    format,
  } = useLanguage();

  const {
    user: wsUser,
    isEmailVerified: wsVerified,
    incomingInvites: wsIncomingInvites,
    activeWorkspace: wsActiveWorkspace,
    activeRole: wsActiveRole,
    hasUnsavedLocalChanges: wsHasUnsavedLocalChanges,
  } = useTeamWorkspace();

  const wsPendingInviteCount = wsUser && wsVerified ? wsIncomingInvites.length : 0;
  const wsHasUnsaved =
    Boolean(wsUser && wsVerified && wsActiveWorkspace && wsActiveRole !== 'viewer') &&
    wsHasUnsavedLocalChanges();

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [setupOpen, setSetupOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [isForcingObsSync, setIsForcingObsSync] = useState(false);
  const [confirmClearAllDb, setConfirmClearAllDb] = useState(false);
  const [isClearingAllDb, setIsClearingAllDb] = useState(false);
  const [overlayWindowOpen, setOverlayWindowOpen] = useState(false);
  const [isTogglingOverlay, setIsTogglingOverlay] = useState(false);
  const [dbFeedback, setDbFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const liveHealth = computeGsiConnectionStatus(socketStatus, gsiLastPacketMs);

  const activeProfile =
    tournamentProfiles.find((p) => p.id === activeProfileId) ?? tournamentProfiles[0] ?? null;
  const activeProfileLabel =
    activeProfile?.name || tournament.name?.trim() || ui.sidebar.profile.defaultTournament;

  useEffect(() => {
    if (!profileMenuOpen && !langMenuOpen) return;
    const handleOutsideClick = (ev: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(ev.target as Node)) {
        setProfileMenuOpen(false);
      }
      if (langMenuRef.current && !langMenuRef.current.contains(ev.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [profileMenuOpen, langMenuOpen]);

  useEffect(() => {
    const bridge = window.stagexDesktop;
    if (!bridge?.getHudOverlayState || !bridge?.onHudOverlayStateChange) return undefined;
    let active = true;
    void bridge
      .getHudOverlayState()
      .then((state) => {
        if (active) setOverlayWindowOpen(Boolean(state?.isOpen));
      })
      .catch(() => {
        // Ignore bridge init errors
      });
    const unsubscribe = bridge.onHudOverlayStateChange((state) => {
      setOverlayWindowOpen(Boolean(state?.isOpen));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleToggleHudOverlay = async () => {
    if (isTogglingOverlay) return;
    const bridge = window.stagexDesktop;
    if (!bridge?.toggleHudOverlay) {
      setDbFeedback({
        kind: 'err',
        text: ui.sidebar.overlay.desktopOnlyToast,
      });
      return;
    }
    setIsTogglingOverlay(true);
    try {
      const next = await bridge.toggleHudOverlay('/hud?obs=true&overlay=true&scene=IN_GAME_HUD');
      setOverlayWindowOpen(Boolean(next?.isOpen));
      setDbFeedback({
        kind: 'ok',
        text: next?.isOpen
          ? ui.sidebar.overlay.openedToast
          : ui.sidebar.overlay.closedToast,
      });
    } catch {
      setDbFeedback({
        kind: 'err',
        text: ui.sidebar.overlay.failedToast,
      });
    } finally {
      setIsTogglingOverlay(false);
    }
  };

  const handleOpenProfilesManager = () => {
    setProfileMenuOpen(false);
    navigatePersistedSubTab('tournament', 'profiles');
    onNavigate('/tournament');
  };

  const handleQuickSwitchProfile = async (profileId: string, profileName: string) => {
    setProfileMenuOpen(false);
    if (profileId === activeProfileId || isProfileActionBusy) return;
    const res = await switchTournamentProfile(profileId);
    setDbFeedback({
      kind: res.ok ? 'ok' : 'err',
      text: res.ok
        ? format(ui.sidebar.profile.switchedTo, { name: profileName })
        : res.error || ui.sidebar.profile.switchFailed,
    });
  };

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(SIDEBAR_COLLAPSE_STORAGE_KEY, String(next));
        } catch {
          // ignore storage errors
        }
      }
      return next;
    });
  };

  const handleForceSyncObs = async () => {
    if (isForcingObsSync) return;
    setIsForcingObsSync(true);
    try {
      const result = await forceSyncObs();
      setDbFeedback({
        kind: result.ok ? 'ok' : 'err',
        text: result.ok
          ? format(ui.sidebar.actions.syncedObsToast, { count: clientStats.hudClients })
          : ui.sidebar.actions.wsOfflineToast,
      });
    } finally {
      setIsForcingObsSync(false);
    }
  };

  useEffect(() => {
    if (!dbFeedback) return;
    const id = window.setTimeout(() => setDbFeedback(null), 3500);
    return () => window.clearTimeout(id);
  }, [dbFeedback]);

  const handleExportDb = async () => {
    try {
      const { snapshot, bundledFileCount } = await exportFullTournamentBundleJson();
      const json = JSON.stringify(snapshot, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeSlug = (snapshot.tournament.name || 'stagex-tournament')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      a.href = url;
      a.download = `${safeSlug || 'stagex'}-db.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      const fileSuffix =
        bundledFileCount > 0
          ? `, ${bundledFileCount} uploaded file${bundledFileCount === 1 ? '' : 's'}`
          : '';
      setDbFeedback({
        kind: 'ok',
        text: format(ui.sidebar.actions.exportedDbToast, { teams: snapshot.teams.length }) + fileSuffix,
      });
    } catch (err) {
      setDbFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : ui.sidebar.actions.exportFailedToast,
      });
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = await importTournamentDbJson(text);
      const fileSuffix =
        result.restoredFilesCount > 0
          ? ` + ${result.restoredFilesCount} file${result.restoredFilesCount === 1 ? '' : 's'}`
          : '';
      setDbFeedback({
        kind: 'ok',
        text: `${formatDbImportSummaryToast(result.counts)}${fileSuffix}`,
      });
    } catch (err) {
      setDbFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : ui.sidebar.actions.invalidJsonToast,
      });
    }
  };

  const handleClearAllData = async () => {
    if (isClearingAllDb) return;
    setIsClearingAllDb(true);
    try {
      await resetAllToDefaults();
      setConfirmClearAllDb(false);
      setDbFeedback({
        kind: 'ok',
        text: ui.sidebar.actions.allClearedToast,
      });
    } finally {
      setIsClearingAllDb(false);
    }
  };

  const obsDotClass =
    socketStatus !== 'CONNECTED'
      ? 'bg-rose-500'
      : clientStats.hudClients > 0
      ? 'bg-emerald-500'
      : 'bg-slate-300';

  const obsTelemetryLabel =
    socketStatus !== 'CONNECTED'
      ? ui.sidebar.status.offline
      : clientStats.hudClients > 0
      ? format(ui.sidebar.status.obsClients, { count: clientStats.hudClients })
      : ui.sidebar.status.noObs;

  const activeUiLangMeta = languages.find((l) => l.code === uiLanguage) ?? languages[0];
  const activeHudLangMeta = languages.find((l) => l.code === hudLanguage) ?? languages[0];

  return (
    <>
      {dbFeedback && (
        <div
          role="status"
          aria-live="polite"
          data-testid="db-sync-toast"
          className={`fixed top-3 right-4 z-[120] px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap ${
            dbFeedback.kind === 'ok'
              ? 'bg-white border-emerald-300 text-emerald-700'
              : 'bg-white border-rose-300 text-rose-700'
          }`}
        >
          {dbFeedback.text}
        </div>
      )}

      <aside
        data-testid="stagex-left-sidebar"
        data-collapsed={String(isCollapsed)}
        className={`sticky top-0 z-50 h-screen shrink-0 flex flex-col bg-white border-r border-slate-200/80 select-none transition-[width] duration-150 ease-out ${
          isCollapsed ? 'w-[50px]' : 'w-[176px]'
        }`}
      >
        {/* Top Brand + Collapse Toggle */}
        <div
          className={`h-11 shrink-0 border-b border-slate-200/80 flex items-center ${
            isCollapsed ? 'justify-center px-1.5' : 'justify-between px-3.5'
          }`}
        >
          {!isCollapsed ? (
            <span className="font-display text-[15px] font-bold tracking-[0.12em] text-[#0F172A] whitespace-nowrap leading-none">
              STAGEX
            </span>
          ) : (
            <button
              type="button"
              data-testid="sidebar-collapse-toggle"
              onClick={toggleCollapsed}
              title={ui.sidebar.expandSidebar}
              aria-label={ui.sidebar.expandSidebar}
              className="p-1.5 rounded text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          {!isCollapsed && (
            <button
              type="button"
              data-testid="sidebar-collapse-toggle"
              onClick={toggleCollapsed}
              title={ui.sidebar.collapseSidebar}
              aria-label={ui.sidebar.collapseSidebar}
              className="p-1 rounded text-slate-400 hover:text-[#0F172A] hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Active Tournament Profile Quick-Switcher */}
        <div
          ref={profileMenuRef}
          className={`relative shrink-0 border-b border-slate-200/80 ${
            isCollapsed ? 'px-1.5 py-2 flex justify-center' : 'px-2 py-2'
          }`}
        >
          {isCollapsed ? (
            <button
              type="button"
              data-testid="sidebar-profile-switcher-collapsed"
              onClick={handleOpenProfilesManager}
              title={format(ui.sidebar.profile.tooltip, { name: activeProfileLabel })}
              aria-label={format(ui.sidebar.profile.tooltip, { name: activeProfileLabel })}
              className="p-2 rounded-md text-slate-600 hover:text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <FolderKanban className="w-3.5 h-3.5 text-[#D97706]" />
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="sidebar-profile-switcher"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-expanded={profileMenuOpen}
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-200/90 text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <FolderKanban className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                  <span className="text-[12px] font-semibold text-[#0F172A] truncate leading-tight">
                    {activeProfileLabel}
                  </span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                    profileMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {profileMenuOpen && (
                <div
                  data-testid="sidebar-profile-menu"
                  className="absolute left-2 right-2 top-full mt-1 z-[80] bg-white border border-slate-200 rounded-lg shadow-lg py-1.5"
                >
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {ui.sidebar.profile.switchTournament}
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                    {tournamentProfiles.map((profile) => {
                      const isCurrent = profile.id === activeProfileId;
                      return (
                        <button
                          key={profile.id}
                          type="button"
                          data-testid={`sidebar-profile-option-${profile.id}`}
                          disabled={isProfileActionBusy}
                          onClick={() => void handleQuickSwitchProfile(profile.id, profile.name)}
                          className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                            isCurrent
                              ? 'bg-slate-50 font-semibold text-[#0F172A]'
                              : 'text-slate-600 hover:bg-slate-50 hover:text-[#0F172A]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate">{profile.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono-tabular tabular-nums">
                              {format(ui.sidebar.profile.teamsCount, { count: profile.teamCount })} ·{' '}
                              {format(ui.sidebar.profile.fixturesCount, { count: profile.fixtureCount })}
                            </div>
                          </div>
                          {isCurrent && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        </button>
                      );
                    })}
                    {tournamentProfiles.length === 0 && (
                      <div className="px-2.5 py-2 text-[11px] text-slate-400">
                        {ui.sidebar.profile.noProfiles}
                      </div>
                    )}
                  </div>
                  <div className="mt-1 pt-1 border-t border-slate-100 px-1.5">
                    <button
                      type="button"
                      data-testid="sidebar-manage-profiles-btn"
                      onClick={handleOpenProfilesManager}
                      className="w-full px-2 py-1.5 rounded-md text-left text-[11px] font-semibold text-[#D97706] hover:bg-amber-50 transition-colors cursor-pointer"
                    >
                      {ui.sidebar.profile.manageProfiles}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Primary Navigation */}
        <nav
          aria-label={ui.sidebar.navAriaLabel}
          className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-0.5"
        >
          {SIDEBAR_NAV_TABS.map((tab, idx) => {
            const prevGroup = idx > 0 ? SIDEBAR_NAV_TABS[idx - 1].group : tab.group;
            const showDivider = idx > 0 && prevGroup !== tab.group;
            const Icon = tab.icon;
            const navMap = ui.sidebar.nav as Record<string, string>;
            const label = navMap[tab.navKey] || tab.fallbackLabel || tab.navKey;
            const active = tab.matchRoutes ? tab.matchRoutes.includes(route) : route === tab.route;
            const liveDotColor =
              liveHealth === 'LIVE'
                ? 'bg-emerald-500'
                : liveHealth === 'IDLE'
                ? 'bg-amber-500'
                : 'bg-rose-500';

            return (
              <React.Fragment key={tab.route}>
                {showDivider && (
                  <div className="my-1.5 border-t border-slate-100" aria-hidden="true" />
                )}
                <button
                  type="button"
                  onClick={() => onNavigate(tab.route)}
                  aria-current={active ? 'page' : undefined}
                  title={
                    tab.route === '/workspace' && wsUser && wsVerified && wsActiveWorkspace
                      ? `${label} · ${wsActiveWorkspace.name}${wsHasUnsaved ? ' (Unsaved changes)' : ''}`
                      : isCollapsed
                      ? label
                      : undefined
                  }
                  className={`relative w-full flex items-center rounded-md text-[13px] whitespace-nowrap transition-colors cursor-pointer ${
                    isCollapsed ? 'justify-center p-2' : 'gap-2.5 px-2.5 py-1.5'
                  } ${
                    active
                      ? 'bg-[#0F172A] text-white font-semibold'
                      : 'text-slate-600 font-medium hover:text-[#0F172A] hover:bg-slate-100/80'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                  {!isCollapsed && <span className="truncate">{label}</span>}
                  {tab.route === '/live' && (
                    <span
                      data-testid="nav-live-status-dot"
                      className={`${
                        isCollapsed
                          ? 'absolute top-1.5 right-1.5 w-1.5 h-1.5'
                          : 'ml-auto w-1.5 h-1.5'
                      } rounded-full shrink-0 ${active ? 'bg-emerald-400' : liveDotColor}`}
                    />
                  )}
                  {tab.route === '/workspace' && wsPendingInviteCount > 0 && (
                    <span
                      data-testid="nav-workspace-invite-badge"
                      className={`${
                        isCollapsed
                          ? 'absolute top-0.5 right-0.5 min-w-[14px] h-[14px] px-0.5 text-[9px]'
                          : 'ml-auto min-w-[18px] h-[18px] px-1 text-[10px]'
                      } inline-flex items-center justify-center rounded-full bg-[#1F6A5E] text-white font-bold tabular-nums leading-none shrink-0`}
                    >
                      {wsPendingInviteCount > 9 ? '9+' : wsPendingInviteCount}
                    </span>
                  )}
                  {tab.route === '/workspace' && wsPendingInviteCount === 0 && wsHasUnsaved && (
                    <span
                      data-testid="nav-workspace-unsaved-dot"
                      className={`${
                        isCollapsed
                          ? 'absolute top-1.5 right-1.5 w-1.5 h-1.5'
                          : 'ml-auto w-1.5 h-1.5'
                      } rounded-full bg-amber-500 shrink-0`}
                    />
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Minimalist Bottom Status & Utility Bar */}
        <div className="shrink-0 border-t border-slate-200/80 px-2.5 py-2.5 space-y-2">
          {route === '/hud' && !isCollapsed && (
            <div className="space-y-1.5">
              <div
                data-testid="sidebar-hud-mode-switcher"
                className="grid grid-cols-2 gap-1 bg-slate-50 border border-slate-200 rounded-md p-0.5"
              >
                <button
                  type="button"
                  data-testid="sidebar-hud-mode-live"
                  aria-pressed={hudMode === 'LIVE'}
                  onClick={() => void setHudMode('LIVE')}
                  className={`py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                    hudMode === 'LIVE'
                      ? 'bg-[#0F172A] text-white'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {ui.sidebar.hudMode.live}
                </button>
                <button
                  type="button"
                  data-testid="sidebar-hud-mode-replay"
                  aria-pressed={hudMode === 'REPLAY'}
                  onClick={() => void setHudMode('REPLAY')}
                  className={`py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                    hudMode === 'REPLAY'
                      ? 'bg-[#D97706] text-white'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {ui.sidebar.hudMode.replay}
                </button>
              </div>
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-md px-2 py-1">
                <Monitor className="w-3 h-3 text-slate-400 shrink-0" />
                <label htmlFor="hud-backdrop-select" className="sr-only">
                  {ui.sidebar.hudMode.backdropLabel}
                </label>
                <select
                  id="hud-backdrop-select"
                  value={hudBackdrop}
                  onChange={(e) => onChangeHudBackdrop(e.target.value as HudPreviewBackdrop)}
                  className="w-full min-w-0 bg-transparent text-[11px] text-[#0F172A] font-medium focus:outline-none cursor-pointer"
                >
                  <option value="MAP_STAGE">{ui.sidebar.hudMode.backdropStage}</option>
                  <option value="STUDIO_DARK">{ui.sidebar.hudMode.backdropDark}</option>
                  <option value="TRANSPARENT_GRID">{ui.sidebar.hudMode.backdropAlpha}</option>
                </select>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="sidebar-test-players-alive-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testPlayersAlivePreview: getNextPlayersAliveTestPreview(
                        overlayFlags.testPlayersAlivePreview,
                      ),
                    })
                  }
                  className={`flex-1 py-1 px-2 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
                    overlayFlags.testPlayersAlivePreview
                      ? 'bg-[#0284C7] border-[#0284C7] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                  title={ui.sidebar.hudMode.testPlayersAlive}
                >
                  {overlayFlags.testPlayersAlivePreview
                    ? format(ui.sidebar.hudMode.testPlayersAliveActive, {
                        left: overlayFlags.testPlayersAlivePreview.left,
                        right: overlayFlags.testPlayersAlivePreview.right,
                      })
                    : ui.sidebar.hudMode.testPlayersAlive}
                </button>
                {overlayFlags.testPlayersAlivePreview && (
                  <button
                    type="button"
                    data-testid="sidebar-test-players-alive-reset-btn"
                    onClick={() => updateOverlayFlags({ testPlayersAlivePreview: null })}
                    title={ui.sidebar.hudMode.resetPlayersAliveTest}
                    className="px-1.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-600 cursor-pointer"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
          )}

          {/* One-Click In-Game Transparent HUD Overlay Toggle (Electron Desktop) */}
          <button
            type="button"
            data-testid="toggle-hud-overlay-btn"
            aria-pressed={overlayWindowOpen}
            disabled={isTogglingOverlay}
            onClick={() => void handleToggleHudOverlay()}
            title={
              overlayWindowOpen
                ? ui.sidebar.overlay.tooltipClose
                : ui.sidebar.overlay.tooltipOpen
            }
            className={`w-full flex items-center rounded-md border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
              isCollapsed ? 'justify-center p-1.5' : 'justify-between gap-1.5 px-2 py-1.5'
            } ${
              overlayWindowOpen
                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-[#0F172A] border-[#0F172A] text-white hover:bg-slate-800'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              {!isCollapsed && (
                <span className="truncate">
                  {overlayWindowOpen ? ui.sidebar.overlay.close : ui.sidebar.overlay.open}
                </span>
              )}
            </span>
            {!isCollapsed && (
              <span
                className={`text-[9px] font-mono-tabular font-bold uppercase px-1 py-0.5 rounded shrink-0 ${
                  overlayWindowOpen
                    ? 'bg-white/20 text-white'
                    : 'bg-white/15 text-slate-200'
                }`}
              >
                {overlayWindowOpen ? ui.common.on.toUpperCase() : ui.common.off.toUpperCase()}
              </span>
            )}
          </button>

          {/* Active CS Version Quick Switcher */}
          {onOpenCsVersionModal && (
            <button
              type="button"
              data-testid="sidebar-cs-version-btn"
              onClick={onOpenCsVersionModal}
              title={format(ui.sidebar.csVersion.tooltip, {
                game:
                  preferredCsVersion === null
                    ? ui.sidebar.csVersion.both
                    : screenshotGameVersion === 'CSGO_LEGACY'
                    ? ui.sidebar.csVersion.csgo
                    : ui.sidebar.csVersion.cs2,
              })}
              className={`w-full flex items-center rounded-md border border-slate-200/80 bg-slate-50 hover:bg-slate-100 text-[11px] text-slate-700 transition-colors cursor-pointer ${
                isCollapsed ? 'justify-center p-1.5' : 'justify-between gap-1.5 px-2 py-1'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Swords
                  className={`w-3.5 h-3.5 shrink-0 ${
                    preferredCsVersion === null
                      ? 'text-slate-500'
                      : screenshotGameVersion === 'CSGO_LEGACY'
                      ? 'text-[#D97706]'
                      : 'text-[#0284C7]'
                  }`}
                />
                {!isCollapsed && (
                  <span className="font-semibold truncate">
                    {preferredCsVersion === null
                      ? ui.sidebar.csVersion.both
                      : screenshotGameVersion === 'CSGO_LEGACY'
                      ? ui.sidebar.csVersion.csgo
                      : ui.sidebar.csVersion.cs2}
                  </span>
                )}
              </span>
              {!isCollapsed && (
                <span className="text-[10px] font-mono-tabular font-bold text-slate-500 shrink-0">
                  {preferredCsVersion === null
                    ? ui.sidebar.csVersion.bothShort
                    : screenshotGameVersion === 'CSGO_LEGACY'
                    ? 'CSGO'
                    : 'CS2'}
                </span>
              )}
            </button>
          )}

          {/* Language Quick-Switcher (UI + HUD) */}
          <div ref={langMenuRef} className="relative">
            <button
              type="button"
              data-testid="sidebar-language-switcher-btn"
              onClick={() => setLangMenuOpen((prev) => !prev)}
              title={ui.sidebar.language.quickButtonTitle}
              aria-label={ui.sidebar.language.quickButtonTitle}
              aria-expanded={langMenuOpen}
              className={`w-full flex items-center rounded-md border border-slate-200/80 bg-slate-50 hover:bg-slate-100 text-[11px] text-slate-700 transition-colors cursor-pointer ${
                isCollapsed ? 'justify-center p-1.5' : 'justify-between gap-1.5 px-2 py-1'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Globe className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                {!isCollapsed && (
                  <span className="font-semibold truncate">{activeUiLangMeta.nativeName}</span>
                )}
              </span>
              {!isCollapsed && (
                <span className="text-[10px] font-mono-tabular font-bold text-slate-500 shrink-0">
                  {activeUiLangMeta.shortBadge}
                  {hudLanguage !== uiLanguage ? `/${activeHudLangMeta.shortBadge}` : ''}
                </span>
              )}
            </button>

            {langMenuOpen && (
              <div
                data-testid="sidebar-language-menu"
                className="absolute left-0 bottom-full mb-1.5 w-60 z-[90] bg-white border border-slate-200 rounded-lg shadow-xl p-3 space-y-2.5"
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {ui.sidebar.language.panelTitle}
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="sidebar-ui-language-select"
                    className="block text-[11px] font-semibold text-[#0F172A]"
                  >
                    {ui.sidebar.language.uiLanguageLabel}
                  </label>
                  <select
                    id="sidebar-ui-language-select"
                    data-testid="ui-language-select"
                    value={uiLanguage}
                    onChange={(e) => setUiLanguage(e.target.value as SupportedLanguageCode)}
                    className="w-full px-2 py-1.5 rounded border border-slate-200 bg-white text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {languages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.nativeName} ({lang.englishName})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="sidebar-hud-language-select"
                    className="block text-[11px] font-semibold text-[#0F172A]"
                  >
                    {ui.sidebar.language.hudLanguageLabel}
                  </label>
                  <select
                    id="sidebar-hud-language-select"
                    data-testid="hud-language-select"
                    value={hudLanguage}
                    onChange={(e) => setHudLanguage(e.target.value as SupportedLanguageCode)}
                    className="w-full px-2 py-1.5 rounded border border-slate-200 bg-white text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {languages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.nativeName} ({lang.englishName})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Broadcast Edition Chooser (World = Skull icon, China = X icon / low-violence mode) */}
          {(() => {
            const activeEdition = overlayFlags.broadcastEdition === 'CHINA' ? 'CHINA' : 'WORLD';
            if (isCollapsed) {
              const nextEdition = activeEdition === 'CHINA' ? 'WORLD' : 'CHINA';
              return (
                <button
                  type="button"
                  data-testid="sidebar-broadcast-edition-toggle"
                  data-edition={activeEdition}
                  onClick={() => updateOverlayFlags({ broadcastEdition: nextEdition })}
                  title={
                    activeEdition === 'CHINA'
                      ? 'China Version (X icon) — click to switch to World Version (Skull icon)'
                      : 'World Version (Skull icon) — click to switch to China Version (X icon)'
                  }
                  aria-label="Toggle World or China broadcast version"
                  className={`w-full flex items-center justify-center p-1.5 rounded-md border text-[10px] font-mono-tabular font-bold transition-colors cursor-pointer ${
                    activeEdition === 'CHINA'
                      ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      : 'border-slate-200/80 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {activeEdition === 'CHINA' ? (
                    <span
                      aria-hidden="true"
                      style={{
                        width: '12px',
                        height: '12px',
                        backgroundColor: 'currentColor',
                        WebkitMaskImage: "url('/x.svg')",
                        maskImage: "url('/x.svg')",
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskPosition: 'center',
                        WebkitMaskSize: 'contain',
                        maskSize: 'contain',
                        display: 'inline-block',
                      }}
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      style={{
                        width: '12px',
                        height: '12px',
                        backgroundColor: 'currentColor',
                        WebkitMaskImage: "url('/icons/elimination.svg')",
                        maskImage: "url('/icons/elimination.svg')",
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskPosition: 'center',
                        WebkitMaskSize: 'contain',
                        maskSize: 'contain',
                        display: 'inline-block',
                      }}
                    />
                  )}
                </button>
              );
            }

            return (
              <div
                data-testid="sidebar-broadcast-edition-toggle"
                data-edition={activeEdition}
                role="group"
                aria-label="Broadcast version"
                className="grid grid-cols-2 gap-1 rounded-md border border-slate-200/80 bg-slate-100/80 p-0.5"
              >
                <button
                  type="button"
                  data-testid="broadcast-edition-world-btn"
                  aria-pressed={activeEdition === 'WORLD'}
                  onClick={() => updateOverlayFlags({ broadcastEdition: 'WORLD' })}
                  title="World Version — uses standard skull elimination icon"
                  className={`flex items-center justify-center gap-1 rounded-[4px] px-1.5 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeEdition === 'WORLD'
                      ? 'bg-white text-[#0F172A] shadow-xs border border-slate-200/80'
                      : 'text-slate-500 hover:text-slate-800 border border-transparent'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: '11px',
                      height: '11px',
                      backgroundColor: 'currentColor',
                      WebkitMaskImage: "url('/icons/elimination.svg')",
                      maskImage: "url('/icons/elimination.svg')",
                      WebkitMaskRepeat: 'no-repeat',
                      maskRepeat: 'no-repeat',
                      WebkitMaskPosition: 'center',
                      maskPosition: 'center',
                      WebkitMaskSize: 'contain',
                      maskSize: 'contain',
                      display: 'inline-block',
                    }}
                    className="shrink-0"
                  />
                  <span>World</span>
                </button>
                <button
                  type="button"
                  data-testid="broadcast-edition-china-btn"
                  aria-pressed={activeEdition === 'CHINA'}
                  onClick={() => updateOverlayFlags({ broadcastEdition: 'CHINA' })}
                  title="China Version — replaces skull icon with X icon (IEM Beijing low-violence style)"
                  className={`flex items-center justify-center gap-1 rounded-[4px] px-1.5 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeEdition === 'CHINA'
                      ? 'bg-white text-[#0F172A] shadow-xs border border-rose-200'
                      : 'text-slate-500 hover:text-slate-800 border border-transparent'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: '10px',
                      height: '10px',
                      backgroundColor: activeEdition === 'CHINA' ? '#E11D48' : 'currentColor',
                      WebkitMaskImage: "url('/x.svg')",
                      maskImage: "url('/x.svg')",
                      WebkitMaskRepeat: 'no-repeat',
                      maskRepeat: 'no-repeat',
                      WebkitMaskPosition: 'center',
                      maskPosition: 'center',
                      WebkitMaskSize: 'contain',
                      maskSize: 'contain',
                      display: 'inline-block',
                    }}
                    className="shrink-0"
                  />
                  <span>China</span>
                </button>
              </div>
            );
          })()}

          {/* Quiet Status Lines */}
          <div className={isCollapsed ? 'flex flex-col items-center gap-1' : 'space-y-0.5 px-1'}>
            <div
              data-testid="obs-sync-status-pill"
              data-hud-clients={clientStats.hudClients}
              data-obs-clients={clientStats.obsClients}
              title={format(ui.sidebar.status.obsTooltip, {
                hud: clientStats.hudClients,
                op: clientStats.operatorClients,
              })}
              className={`flex items-center text-[11px] font-mono-tabular text-slate-600 whitespace-nowrap ${
                isCollapsed ? 'justify-center py-0.5' : 'gap-2 py-0.5'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${obsDotClass}`} />
              {!isCollapsed && <span className="truncate">{obsTelemetryLabel}</span>}
            </div>

            <GsiStatusPill
              socketStatus={socketStatus}
              gsiLastPacketMs={gsiLastPacketMs}
              gameSource={live.gameSource}
              heartbeatCount={gsiDebugLogs.length}
              collapsed={isCollapsed}
            />
          </div>

          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
            data-testid="import-db-input"
          />

          {/* Compact Utility Icon Row */}
          {!confirmClearAllDb ? (
            <div
              className={
                isCollapsed
                  ? 'flex flex-col items-center gap-1 pt-1.5 border-t border-slate-100'
                  : 'grid grid-cols-6 gap-1 pt-1.5 border-t border-slate-100'
              }
            >
              <button
                type="button"
                data-testid="force-sync-obs-btn"
                onClick={() => void handleForceSyncObs()}
                disabled={isForcingObsSync}
                title={ui.sidebar.actions.forceSyncObs}
                aria-label={ui.sidebar.actions.forceSyncObs}
                className="flex items-center justify-center p-1.5 rounded-md text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isForcingObsSync ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                data-testid="export-db-btn"
                onClick={handleExportDb}
                title={ui.sidebar.actions.exportDb}
                aria-label={ui.sidebar.actions.exportDb}
                className="flex items-center justify-center p-1.5 rounded-md text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="import-db-btn"
                onClick={() => importInputRef.current?.click()}
                title={ui.sidebar.actions.importDb}
                aria-label={ui.sidebar.actions.importDb}
                className="flex items-center justify-center p-1.5 rounded-md text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="open-welcome-wizard-btn"
                onClick={() => onOpenWelcomeWizard?.()}
                title={ui.sidebar.actions.setupWizard}
                aria-label={ui.sidebar.actions.setupWizard}
                className="flex items-center justify-center p-1.5 rounded-md text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="open-setup-guide-btn"
                onClick={() => setSetupOpen(true)}
                title={ui.sidebar.actions.setupGuide}
                aria-label={ui.sidebar.actions.setupGuide}
                className="flex items-center justify-center p-1.5 rounded-md text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="clear-all-db-btn"
                onClick={() => {
                  if (isCollapsed) setIsCollapsed(false);
                  setConfirmClearAllDb(true);
                }}
                title={ui.sidebar.actions.clearAllData}
                aria-label={ui.sidebar.actions.clearAllData}
                className="flex items-center justify-center p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div
              data-testid="confirm-clear-all-db-group"
              className="grid grid-cols-2 gap-1 pt-1.5 border-t border-slate-100"
            >
              <button
                type="button"
                data-testid="confirm-clear-all-db-btn"
                disabled={isClearingAllDb}
                onClick={() => void handleClearAllData()}
                className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-[11px] font-semibold text-white transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
              >
                {isClearingAllDb ? '...' : ui.sidebar.actions.confirmClear}
              </button>
              <button
                type="button"
                data-testid="cancel-clear-all-db-btn"
                onClick={() => setConfirmClearAllDb(false)}
                className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-[#0F172A] transition-colors whitespace-nowrap cursor-pointer"
              >
                {ui.common.cancel}
              </button>
            </div>
          )}
        </div>
      </aside>

      <SetupGuideModal
        isOpen={setupOpen}
        onClose={() => setSetupOpen(false)}
        onNavigate={onNavigate}
      />
    </>
  );
}
