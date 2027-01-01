import React, { useEffect, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import type { StageXRoute } from '../shared/TopSwitcherBar';
import {
  AdminSubNav,
  usePersistedSubTab,
  type AdminSubNavItem,
} from '../shared/AdminSubNav';
import {
  computeDisplayRoundNumber,
  computeGsiConnectionStatus,
  formatGsiStatusLabel,
} from '../../utils/stagexLogic';
import { buildGsiEndpointUrl } from '../../utils/gsiConfig';
import { AnnouncementControlPanel } from './AnnouncementControlPanel';
import { CasterCamControlPanel } from './CastersPage';
import { ChampionsControlPanel } from './ChampionsControlPanel';
import { DemoPreAnalyserCard } from './DemoPreAnalyserCard';
import { DirectorTab } from './DirectorTab';
import { SceneComposerPanel } from './SceneComposerPanel';
import { SmartObserverPanel } from './SmartObserverPanel';
import { PlayerCamControlPanel, TeamCamControlPanel } from './TeamPlayerCamControlPanels';
import { TournamentMvpControlPanel } from './TournamentMvpControlPanel';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { useUiTranslation } from '../../context/LanguageContext';

type DirectorGroupId = 'scenes' | 'observer' | 'controls' | 'audio';
type SceneEditorMode =
  | 'switcher'
  | 'caster_cam'
  | 'team_cam'
  | 'player_cam'
  | 'scene_composer'
  | 'announcement'
  | 'champions'
  | 'tournament_mvp'
  | 'break';
type AudioMode = 'music' | 'stingers';

const DIRECTOR_GROUP_IDS: readonly DirectorGroupId[] = [
  'scenes',
  'observer',
  'controls',
  'audio',
] as const;

export function DirectorPage({ onNavigate }: { onNavigate?: (next: StageXRoute) => void }) {
  const {
    hydratedTeamA,
    hydratedTeamB,
    live,
    activeScene,
    socketStatus,
    gsiLastPacketMs,
    gsiDebugLogs,
    audioConfig,
  } = useStageX();
  const { config: smartObserverConfig } = useSmartObserver();
  const { ui } = useUiTranslation();

  const [activeGroup, setActiveGroup] = usePersistedSubTab<DirectorGroupId>(
    'director_v2',
    DIRECTOR_GROUP_IDS,
    'scenes',
  );
  const [sceneEditor, setSceneEditor] = useState<SceneEditorMode>('switcher');
  const [audioMode, setAudioMode] = useState<AudioMode>('music');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    if (gsiLastPacketMs === null) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [gsiLastPacketMs]);

  const gsiHealth = computeGsiConnectionStatus(socketStatus, gsiLastPacketMs, nowMs);
  const gsiLabel = formatGsiStatusLabel(gsiHealth, live.gameSource);
  const lastHbAgeSec =
    gsiLastPacketMs !== null ? Math.max(0, Math.floor((nowMs - gsiLastPacketMs) / 1000)) : null;
  const displayRound = computeDisplayRoundNumber(live.map.round, live.round.phase, {
    ctScore: live.map.ctScore,
    tScore: live.map.tScore,
    mapPhase: live.map.phase,
  });

  const navItems: ReadonlyArray<AdminSubNavItem<DirectorGroupId>> = [
    { id: 'scenes', label: ui.director.tabs.scenes },
    {
      id: 'observer',
      label: ui.director.tabs.observer,
      badge: smartObserverConfig.mode === 'OFF' ? undefined : smartObserverConfig.mode,
    },
    { id: 'controls', label: ui.director.tabs.controls },
    { id: 'audio', label: ui.director.tabs.audio, badge: audioConfig.tracks.length },
  ];

  const sceneEditorTabs: ReadonlyArray<{ id: SceneEditorMode; label: string }> = [
    { id: 'switcher', label: ui.director.sceneTabs.switcher },
    { id: 'caster_cam', label: ui.director.sceneTabs.casterCam },
    { id: 'team_cam', label: ui.director.sceneTabs.teamCam },
    { id: 'player_cam', label: ui.director.sceneTabs.playerCam },
    { id: 'scene_composer', label: ui.director.sceneTabs.sceneComposer },
    { id: 'announcement', label: ui.director.sceneTabs.announcement },
    { id: 'champions', label: ui.director.sceneTabs.champions },
    { id: 'tournament_mvp', label: ui.director.sceneTabs.mvp },
    { id: 'break', label: ui.director.sceneTabs.breakBroll },
  ];

  const gsiDotClass =
    gsiHealth === 'LIVE'
      ? 'bg-emerald-500'
      : gsiHealth === 'IDLE'
      ? 'bg-amber-500'
      : 'bg-rose-500';

  return (
    <main className="stagex-admin-panel font-display min-h-screen bg-[#FAFAFA] text-[#0F172A]">
      <AdminSubNav
        pageKey="director"
        items={navItems}
        activeId={activeGroup}
        onChange={setActiveGroup}
        rightSlot={
          <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
            <span
              data-testid="manager-gsi-heartbeat-badge"
              data-gsi-health={gsiHealth}
              title={
                gsiLastPacketMs !== null
                  ? `Last GSI heartbeat at ${new Date(gsiLastPacketMs).toLocaleTimeString()} (${lastHbAgeSec}s ago · ${gsiDebugLogs.length} recent packets)`
                  : `Awaiting GSI POST heartbeats at ${buildGsiEndpointUrl()}`
              }
              className="hidden sm:inline-flex items-center gap-1.5 font-mono-tabular text-[11px] text-slate-600 whitespace-nowrap"
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${gsiDotClass}`} />
              <span>{gsiLabel}</span>
              {lastHbAgeSec !== null && (
                <span className="text-slate-400">· {lastHbAgeSec}s</span>
              )}
            </span>

            <span className="hidden lg:inline font-mono-tabular text-slate-700">
              {hydratedTeamA.meta.shortName} {hydratedTeamA.roundScore}:{hydratedTeamB.roundScore}{' '}
              {hydratedTeamB.meta.shortName} · R{displayRound}
            </span>

            <span className="hidden xl:inline text-amber-600 font-semibold uppercase tracking-wide text-[11px]">
              {activeScene.replace(/_/g, ' ')}
            </span>
          </div>
        }
      />

      <div className="max-w-[1440px] mx-auto px-6 py-4 space-y-4">

        {activeGroup === 'scenes' && (
          <div className="space-y-4">
            <div className="flex items-center gap-1 border-b border-slate-200/80 pb-2.5 overflow-x-auto no-scrollbar">
              {sceneEditorTabs.map((tab) => {
                const active = sceneEditor === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSceneEditor(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#0F172A] text-white font-semibold'
                        : 'text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 font-medium'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {sceneEditor === 'switcher' && <DirectorTab activeDeck="scene" />}
            {sceneEditor === 'caster_cam' && <CasterCamControlPanel />}
            {sceneEditor === 'team_cam' && <TeamCamControlPanel />}
            {sceneEditor === 'player_cam' && <PlayerCamControlPanel />}
            {sceneEditor === 'scene_composer' && <SceneComposerPanel />}
            {sceneEditor === 'announcement' && <AnnouncementControlPanel />}
            {sceneEditor === 'champions' && <ChampionsControlPanel />}
            {sceneEditor === 'tournament_mvp' && <TournamentMvpControlPanel />}
            {sceneEditor === 'break' && <DirectorTab activeDeck="break" />}
          </div>
        )}

        {activeGroup === 'observer' && (
          <div className="space-y-4">
            <DemoPreAnalyserCard />
            <SmartObserverPanel onNavigate={onNavigate} />
          </div>
        )}

        {activeGroup === 'controls' && (
          <div className="space-y-4">
            <DirectorTab activeDeck="elements" />
            <DirectorTab activeDeck="controls" />
          </div>
        )}

        {activeGroup === 'audio' && (
          <div className="space-y-4">
            <div className="flex items-center gap-1 border-b border-slate-200/80 pb-2.5">
              {(
                [
                  { id: 'music', label: ui.director.audioTabs.music },
                  { id: 'stingers', label: ui.director.audioTabs.stingers },
                ] as const
              ).map((tab) => {
                const active = audioMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAudioMode(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-xs transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#0F172A] text-white font-semibold'
                        : 'text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 font-medium'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <DirectorTab activeDeck={audioMode} />
          </div>
        )}
      </div>
    </main>
  );
}
