import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Mic,
  MicOff,
  Radio,
  RotateCcw,
  Save,
  User,
  Users,
  Video,
} from 'lucide-react';
import { useUiTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import type {
  PlayerCamConfig,
  PlayerCamTargetMode,
  TeamCamConfig,
  TeamCamLayoutMode,
  TeamCamTargetMode,
} from '../../types/stagex';
import {
  DEFAULT_PLAYER_CAM_CONFIG,
  DEFAULT_TEAM_CAM_CONFIG,
  sanitizePlayerCamConfig,
  sanitizeTeamCamConfig,
} from '../../utils/defaultData';
import { buildVdoNinjaCasterPushUrl, buildVdoNinjaPushUrl } from '../../utils/vdoNinja';
import { HudCanvas } from '../hud/HudCanvas';

const FORM_INPUT_CLS =
  'w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 transition-colors';

function copyText(text: string): Promise<boolean> {
  if (!text) return Promise.resolve(false);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }
  return Promise.resolve(false);
}

export function TeamCamControlPanel() {
  const {
    sceneSettings,
    updateSceneSettings,
    activeScene,
    setActiveScene,
    hydratedTeamA,
    hydratedTeamB,
    teams,
    players,
  } = useStageX();
  const { ui } = useUiTranslation();
  const [feedback, setFeedback] = useState<string | null>(null);
  const showFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), 2600);
  };

  const persistedConfig = useMemo(
    () => sanitizeTeamCamConfig(sceneSettings.teamCam),
    [sceneSettings.teamCam],
  );
  const persistedSignature = useMemo(
    () => JSON.stringify({ ...persistedConfig, updatedAtMs: 0 }),
    [persistedConfig],
  );

  const [draft, setDraft] = useState<TeamCamConfig>(() => persistedConfig);
  const [dirty, setDirty] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced'>('idle');
  const [livePreviewMuted, setLivePreviewMuted] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(persistedConfig);
    }
  }, [persistedSignature, persistedConfig, dirty]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  const isOnAir = activeScene === 'TEAM_CAM';

  const patchDraft = (patch: Partial<TeamCamConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setDirty(true);
    setSyncState('idle');
  };

  const handleSave = async (): Promise<TeamCamConfig> => {
    const clean = sanitizeTeamCamConfig({ ...draft, updatedAtMs: Date.now() });
    setSyncState('syncing');
    updateSceneSettings({ teamCam: clean });
    setDraft(clean);
    setDirty(false);
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      setSyncState('synced');
      syncTimerRef.current = window.setTimeout(() => setSyncState('idle'), 2200);
    }, 140);
    return clean;
  };

  const handleCutLive = async () => {
    await handleSave();
    setActiveScene('TEAM_CAM');
  };

  const handleReset = () => {
    const fresh: TeamCamConfig = { ...DEFAULT_TEAM_CAM_CONFIG, updatedAtMs: Date.now() };
    setDraft(fresh);
    updateSceneSettings({ teamCam: fresh });
    setDirty(false);
    showFeedback(ui.camScenes.teamCamResetToast);
  };

  const activePreviewTeamId =
    draft.targetMode === 'TEAM_B'
      ? hydratedTeamB.meta.id
      : draft.targetMode === 'CUSTOM' && draft.customTeamId
      ? draft.customTeamId
      : hydratedTeamA.meta.id;

  const rosterPlayers = useMemo(() => {
    const livePool =
      activePreviewTeamId === hydratedTeamB.meta.id
        ? hydratedTeamB.players
        : activePreviewTeamId === hydratedTeamA.meta.id
        ? hydratedTeamA.players
        : [];
    const seen = new Set(livePool.map((p) => p.steamId64));
    const dbFill = players.filter(
      (p) => p.teamId === activePreviewTeamId && !seen.has(p.steamId64),
    );
    return [
      ...livePool.map((p) => ({
        steamId64: p.steamId64,
        alias: p.alias || p.name,
        vdoNinjaUrl: p.vdoNinjaUrl || '',
      })),
      ...dbFill.map((p) => ({
        steamId64: p.steamId64,
        alias: p.alias,
        vdoNinjaUrl: p.vdoNinjaUrl || '',
      })),
    ].slice(0, 5);
  }, [activePreviewTeamId, hydratedTeamA, hydratedTeamB, players]);

  const linkedCamCount = rosterPlayers.filter((p) => Boolean(p.vdoNinjaUrl)).length;

  const handleCopyPlayerPush = async (steamId64: string, alias: string, vdoNinjaUrl: string) => {
    const pushUrl = buildVdoNinjaPushUrl(vdoNinjaUrl, { label: alias });
    if (!pushUrl) return;
    const ok = await copyText(pushUrl);
    if (ok) {
      setCopiedId(steamId64);
      window.setTimeout(() => setCopiedId((prev) => (prev === steamId64 ? null : prev)), 1800);
      showFeedback(ui.camScenes.copiedPlayerPushToast.replace('{name}', alias));
    }
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-slate-900 text-[#FFEE00] flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {ui.camScenes.teamCamTitle}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {ui.camScenes.teamCamSubtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
            <span className={isOnAir ? 'font-semibold text-emerald-700' : 'text-slate-500'}>
              {isOnAir ? ui.casters.onAirStatus : ui.casters.standbyStatus}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {ui.camScenes.camsLinkedSummary
                .replace('{linked}', String(linkedCamCount))
                .replace('{total}', String(Math.max(5, rosterPlayers.length)))}
            </span>
          </div>
        </div>

        {feedback && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {feedback}
          </div>
        )}

        {/* Target Team + Layout Selectors */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
              {ui.camScenes.targetTeamLabel}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'TEAM_A', label: hydratedTeamA.meta.shortName || ui.camScenes.teamAOption },
                  { id: 'TEAM_B', label: hydratedTeamB.meta.shortName || ui.camScenes.teamBOption },
                  { id: 'AUTO_WINNER', label: ui.camScenes.autoWinnerOption },
                  { id: 'CUSTOM', label: ui.camScenes.customTeamOption },
                ] as ReadonlyArray<{ id: TeamCamTargetMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patchDraft({ targetMode: opt.id })}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap truncate ${
                    draft.targetMode === opt.id
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {draft.targetMode === 'CUSTOM' && (
              <div className="mt-2.5">
                <select
                  value={draft.customTeamId}
                  onChange={(e) => patchDraft({ customTeamId: e.target.value })}
                  className={FORM_INPUT_CLS}
                >
                  <option value="">{ui.camScenes.selectTeamPlaceholder}</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.shortName})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
              {ui.camScenes.layoutLabel}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'PYRAMID_3_2', label: ui.camScenes.layoutPyramid32 },
                  { id: 'ROW_5', label: ui.camScenes.layoutRow5 },
                ] as ReadonlyArray<{ id: TeamCamLayoutMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patchDraft({ layout: opt.id })}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    draft.layout === opt.id
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Title / Subtitle Overrides + Toggles */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 border-t border-slate-200 pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {ui.camScenes.titleOverrideLabel}
              </label>
              <input
                type="text"
                value={draft.titleOverride}
                onChange={(e) => patchDraft({ titleOverride: e.target.value })}
                placeholder={hydratedTeamA.meta.name}
                maxLength={48}
                className={FORM_INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {ui.camScenes.subtitleOverrideLabel}
              </label>
              <input
                type="text"
                value={draft.subtitleOverride}
                onChange={(e) => patchDraft({ subtitleOverride: e.target.value })}
                placeholder={ui.camScenes.teamCamSubtitlePlaceholder}
                maxLength={40}
                className={FORM_INPUT_CLS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showNames}
                onChange={(e) => patchDraft({ showNames: e.target.checked })}
                className="accent-slate-900"
              />
              <span>{ui.camScenes.showNamesLabel}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showStats}
                onChange={(e) => patchDraft({ showStats: e.target.checked })}
                className="accent-slate-900"
              />
              <span>{ui.camScenes.showStatsLabel}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showTeamHeader}
                onChange={(e) => patchDraft({ showTeamHeader: e.target.checked })}
                className="accent-slate-900"
              />
              <span>{ui.camScenes.showTeamHeaderLabel}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showMatchBar}
                onChange={(e) => patchDraft({ showMatchBar: e.target.checked })}
                className="accent-slate-900"
              />
              <span>{ui.casters.showMatchBarLabel}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
              <input
                type="checkbox"
                checked={draft.transparentBackground}
                onChange={(e) => patchDraft({ transparentBackground: e.target.checked })}
                className="accent-slate-900"
              />
              <span>{ui.camScenes.transparentOverlayLabel}</span>
            </label>
          </div>
        </div>

        {/* Linked Player Cams Quick Roster Strip */}
        <div className="border-t border-slate-200 pt-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900">
              {ui.camScenes.rosterFeedsTitle}
            </h3>
            <span className="text-[11px] text-slate-500">
              {ui.camScenes.rosterFeedsHint}
            </span>
          </div>

          {rosterPlayers.length === 0 ? (
            <p className="text-xs text-slate-500">{ui.camScenes.noRosterPlayersHint}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              {rosterPlayers.map((p) => {
                const hasCam = Boolean(p.vdoNinjaUrl);
                return (
                  <div
                    key={p.steamId64}
                    className="flex items-center justify-between gap-2 border border-slate-200 rounded-md px-2.5 py-2 bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {p.alias}
                      </div>
                      <div
                        className={`text-[11px] ${
                          hasCam ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {hasCam ? ui.camScenes.camReadyStatus : ui.camScenes.camMissingStatus}
                      </div>
                    </div>
                    {hasCam && (
                      <button
                        type="button"
                        onClick={() => handleCopyPlayerPush(p.steamId64, p.alias, p.vdoNinjaUrl)}
                        className="p-1.5 rounded text-slate-600 hover:bg-slate-200 hover:text-slate-900 cursor-pointer shrink-0"
                        title={ui.camScenes.copyPlayerPushBtn}
                      >
                        {copiedId === p.steamId64 ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{ui.casters.resetBtn}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={syncState === 'syncing'}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-slate-300 bg-white text-slate-900 text-xs font-semibold hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              {syncState === 'syncing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : syncState === 'synced' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>
                {syncState === 'syncing'
                  ? ui.casters.syncingBtn
                  : syncState === 'synced'
                  ? ui.casters.syncedBtn
                  : ui.casters.saveSyncBtn}
              </span>
            </button>

            <button
              type="button"
              data-testid="cut-team-cam-live-btn"
              onClick={handleCutLive}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isOnAir
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-slate-900 text-[#FFEE00] hover:bg-slate-800'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{isOnAir ? ui.casters.liveOnHudBtn : ui.camScenes.cutTeamCamLiveBtn}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Live 1920x1080 Broadcast Preview */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-900">
              {ui.camScenes.teamCamPreviewTitle}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {dirty ? ui.casters.previewUnsavedHint : ui.camScenes.teamCamPreviewSyncedHint}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLivePreviewMuted((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              livePreviewMuted
                ? 'bg-slate-900 border-slate-900 text-[#FFEE00]'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {livePreviewMuted ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>
              {livePreviewMuted ? ui.casters.livePreviewOnBtn : ui.casters.livePreviewOffBtn}
            </span>
          </button>
        </div>

        <div className="relative w-full aspect-video rounded-md overflow-hidden border border-slate-200 bg-[#050A16]">
          <HudCanvas
            embedded
            sceneOverride="TEAM_CAM"
            casterLivePreviewMuted={livePreviewMuted}
          />
        </div>
      </section>
    </div>
  );
}

export function PlayerCamControlPanel() {
  const {
    sceneSettings,
    updateSceneSettings,
    activeScene,
    setActiveScene,
    hydratedTeamA,
    hydratedTeamB,
    players,
    live,
  } = useStageX();
  const { ui } = useUiTranslation();
  const [feedback, setFeedback] = useState<string | null>(null);
  const showFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), 2600);
  };

  const persistedConfig = useMemo(
    () => sanitizePlayerCamConfig(sceneSettings.playerCam),
    [sceneSettings.playerCam],
  );
  const persistedSignature = useMemo(
    () => JSON.stringify({ ...persistedConfig, updatedAtMs: 0 }),
    [persistedConfig],
  );

  const [draft, setDraft] = useState<PlayerCamConfig>(() => persistedConfig);
  const [dirty, setDirty] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced'>('idle');
  const [livePreviewMuted, setLivePreviewMuted] = useState(false);
  const [copiedPush, setCopiedPush] = useState(false);
  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(persistedConfig);
    }
  }, [persistedSignature, persistedConfig, dirty]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  const isOnAir = activeScene === 'PLAYER_CAM';

  const patchDraft = (patch: Partial<PlayerCamConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setDirty(true);
    setSyncState('idle');
  };

  const handleSave = async (): Promise<PlayerCamConfig> => {
    const clean = sanitizePlayerCamConfig({ ...draft, updatedAtMs: Date.now() });
    setSyncState('syncing');
    updateSceneSettings({ playerCam: clean });
    setDraft(clean);
    setDirty(false);
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      setSyncState('synced');
      syncTimerRef.current = window.setTimeout(() => setSyncState('idle'), 2200);
    }, 140);
    return clean;
  };

  const handleCutLive = async () => {
    await handleSave();
    setActiveScene('PLAYER_CAM');
  };

  const handleReset = () => {
    const fresh: PlayerCamConfig = { ...DEFAULT_PLAYER_CAM_CONFIG, updatedAtMs: Date.now() };
    setDraft(fresh);
    updateSceneSettings({ playerCam: fresh });
    setDirty(false);
    showFeedback(ui.camScenes.playerCamResetToast);
  };

  // Build quick-pick player pools for Team A & Team B
  const buildTeamQuickList = (which: 'A' | 'B') => {
    const target = which === 'A' ? hydratedTeamA : hydratedTeamB;
    const seen = new Set(target.players.map((p) => p.steamId64));
    const dbFill = players.filter((p) => p.teamId === target.meta.id && !seen.has(p.steamId64));
    return [
      ...target.players.map((p) => ({
        steamId64: p.steamId64,
        alias: p.alias || p.name,
        vdoNinjaUrl: p.vdoNinjaUrl || '',
      })),
      ...dbFill.map((p) => ({
        steamId64: p.steamId64,
        alias: p.alias,
        vdoNinjaUrl: p.vdoNinjaUrl || '',
      })),
    ].slice(0, 5);
  };

  const teamAQuick = useMemo(() => buildTeamQuickList('A'), [hydratedTeamA, players]);
  const teamBQuick = useMemo(() => buildTeamQuickList('B'), [hydratedTeamB, players]);

  const activePlayerMeta = useMemo(() => {
    const targetId =
      draft.targetMode === 'FOLLOW_OBSERVED' && live.focusedSteamId64
        ? live.focusedSteamId64
        : draft.steamId64;
    if (!targetId) return null;
    const fromLive = [...hydratedTeamA.players, ...hydratedTeamB.players].find(
      (p) => p.steamId64 === targetId,
    );
    if (fromLive) {
      return {
        steamId64: fromLive.steamId64,
        alias: fromLive.alias || fromLive.name,
        vdoNinjaUrl: fromLive.vdoNinjaUrl || '',
      };
    }
    const fromDb = players.find((p) => p.steamId64 === targetId);
    if (fromDb) {
      return {
        steamId64: fromDb.steamId64,
        alias: fromDb.alias,
        vdoNinjaUrl: fromDb.vdoNinjaUrl || '',
      };
    }
    return null;
  }, [draft.targetMode, draft.steamId64, live.focusedSteamId64, hydratedTeamA, hydratedTeamB, players]);

  const handleCopyInterviewPush = async () => {
    if (!activePlayerMeta?.vdoNinjaUrl) return;
    const url = draft.enableAudio
      ? buildVdoNinjaCasterPushUrl(activePlayerMeta.vdoNinjaUrl, {
          label: activePlayerMeta.alias,
        })
      : buildVdoNinjaPushUrl(activePlayerMeta.vdoNinjaUrl, {
          label: activePlayerMeta.alias,
        });
    if (!url) return;
    const ok = await copyText(url);
    if (ok) {
      setCopiedPush(true);
      window.setTimeout(() => setCopiedPush(false), 1800);
      showFeedback(
        ui.camScenes.copiedPlayerPushToast.replace('{name}', activePlayerMeta.alias),
      );
    }
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-slate-900 text-[#FFEE00] flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {ui.camScenes.playerCamTitle}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {ui.camScenes.playerCamSubtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
            <span className={isOnAir ? 'font-semibold text-emerald-700' : 'text-slate-500'}>
              {isOnAir ? ui.casters.onAirStatus : ui.casters.standbyStatus}
            </span>
            {activePlayerMeta && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-slate-800">{activePlayerMeta.alias}</span>
              </>
            )}
          </div>
        </div>

        {feedback && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {feedback}
          </div>
        )}

        {/* Mode Selector & Quick Player Picker */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
                {ui.camScenes.playerTargetModeLabel}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'FOLLOW_OBSERVED', label: ui.camScenes.followObservedOption },
                    { id: 'SELECTED', label: ui.camScenes.pinSelectedPlayerOption },
                  ] as ReadonlyArray<{ id: PlayerCamTargetMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchDraft({ targetMode: opt.id })}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      draft.targetMode === opt.id
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
                {ui.camScenes.selectPlayerLabel}
              </label>
              <select
                value={draft.steamId64}
                onChange={(e) =>
                  patchDraft({ steamId64: e.target.value, targetMode: 'SELECTED' })
                }
                className={FORM_INPUT_CLS}
              >
                <option value="">{ui.camScenes.selectPlayerPlaceholder}</option>
                {players.map((p) => (
                  <option key={p.steamId64} value={p.steamId64}>
                    {p.alias}
                    {p.realName ? ` (${p.realName})` : ''}
                    {p.vdoNinjaUrl ? ' · VDO' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 1-Click Match Roster Buttons (Team A & Team B) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              { team: hydratedTeamA.meta, list: teamAQuick },
              { team: hydratedTeamB.meta, list: teamBQuick },
            ].map(({ team, list }) => (
              <div key={team.id} className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-600">{team.name}</div>
                <div className="grid grid-cols-5 gap-1.5">
                  {list.map((p) => {
                    const selected =
                      draft.targetMode === 'SELECTED' && draft.steamId64 === p.steamId64;
                    return (
                      <button
                        key={p.steamId64}
                        type="button"
                        onClick={() =>
                          patchDraft({ targetMode: 'SELECTED', steamId64: p.steamId64 })
                        }
                        className={`flex flex-col items-start px-2 py-1.5 rounded-md border text-left transition-colors cursor-pointer min-w-0 ${
                          selected
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-[11px] font-semibold truncate w-full">
                          {p.alias}
                        </span>
                        <span
                          className={`text-[10px] flex items-center gap-1 mt-0.5 ${
                            selected
                              ? p.vdoNinjaUrl
                                ? 'text-[#FFEE00]'
                                : 'text-slate-400'
                              : p.vdoNinjaUrl
                              ? 'text-emerald-700'
                              : 'text-slate-400'
                          }`}
                        >
                          <Video className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">
                            {p.vdoNinjaUrl ? 'VDO' : '—'}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Audio, Stats & Overlay Options */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 border-t border-slate-200 pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {ui.camScenes.titleOverrideLabel}
              </label>
              <input
                type="text"
                value={draft.titleOverride}
                onChange={(e) => patchDraft({ titleOverride: e.target.value })}
                placeholder={activePlayerMeta?.alias || ui.camScenes.playerCamTitlePlaceholder}
                maxLength={48}
                className={FORM_INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {ui.camScenes.subtitleOverrideLabel}
              </label>
              <input
                type="text"
                value={draft.subtitleOverride}
                onChange={(e) => patchDraft({ subtitleOverride: e.target.value })}
                placeholder={ui.camScenes.playerCamSubtitlePlaceholder}
                maxLength={40}
                className={FORM_INPUT_CLS}
              />
            </div>

            {activePlayerMeta?.vdoNinjaUrl && (
              <div className="sm:col-span-2">
                <button
                  type="button"
                  onClick={handleCopyInterviewPush}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  {copiedPush ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {draft.enableAudio
                      ? ui.camScenes.copyInterviewPushBtn
                      : ui.camScenes.copyPlayerPushBtn}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2.5 text-xs text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showStats}
                onChange={(e) => patchDraft({ showStats: e.target.checked })}
                className="accent-slate-900"
              />
              <span>{ui.camScenes.showPlayerStatsLabel}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showMatchBar}
                onChange={(e) => patchDraft({ showMatchBar: e.target.checked })}
                className="accent-slate-900"
              />
              <span>{ui.casters.showMatchBarLabel}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.transparentBackground}
                onChange={(e) => patchDraft({ transparentBackground: e.target.checked })}
                className="accent-slate-900"
              />
              <span>{ui.camScenes.transparentOverlayLabel}</span>
            </label>

            <div className="pt-1 border-t border-slate-100 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.enableAudio}
                  onChange={(e) => patchDraft({ enableAudio: e.target.checked })}
                  className="accent-slate-900"
                />
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                  {draft.enableAudio ? (
                    <Mic className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{ui.camScenes.enableInterviewAudioLabel}</span>
                </span>
              </label>

              {draft.enableAudio && (
                <div className="flex items-center gap-3 pl-5">
                  <span className="text-[11px] text-slate-600 whitespace-nowrap">
                    {ui.casters.volumeLabel}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={draft.volume}
                    onChange={(e) => patchDraft({ volume: Number(e.target.value) })}
                    className="flex-1 accent-slate-900"
                  />
                  <span className="w-9 text-right font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                    {draft.volume}%
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{ui.casters.resetBtn}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={syncState === 'syncing'}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-slate-300 bg-white text-slate-900 text-xs font-semibold hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              {syncState === 'syncing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : syncState === 'synced' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>
                {syncState === 'syncing'
                  ? ui.casters.syncingBtn
                  : syncState === 'synced'
                  ? ui.casters.syncedBtn
                  : ui.casters.saveSyncBtn}
              </span>
            </button>

            <button
              type="button"
              data-testid="cut-player-cam-live-btn"
              onClick={handleCutLive}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isOnAir
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-slate-900 text-[#FFEE00] hover:bg-slate-800'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{isOnAir ? ui.casters.liveOnHudBtn : ui.camScenes.cutPlayerCamLiveBtn}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Live 1920x1080 Broadcast Preview */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-900">
              {ui.camScenes.playerCamPreviewTitle}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {dirty ? ui.casters.previewUnsavedHint : ui.camScenes.playerCamPreviewSyncedHint}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLivePreviewMuted((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              livePreviewMuted
                ? 'bg-slate-900 border-slate-900 text-[#FFEE00]'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {livePreviewMuted ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>
              {livePreviewMuted ? ui.casters.livePreviewOnBtn : ui.casters.livePreviewOffBtn}
            </span>
          </button>
        </div>

        <div className="relative w-full aspect-video rounded-md overflow-hidden border border-slate-200 bg-[#050A16]">
          <HudCanvas
            embedded
            sceneOverride="PLAYER_CAM"
            casterLivePreviewMuted={livePreviewMuted}
          />
        </div>
      </section>
    </div>
  );
}
