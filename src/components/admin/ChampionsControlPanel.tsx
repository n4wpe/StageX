import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Radio,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { ChampionRosterSlot, ChampionsSceneConfig } from '../../types/stagex';
import {
  DEFAULT_CHAMPIONS_CONFIG,
  sanitizeChampionsConfig,
} from '../../utils/defaultData';
import {
  buildChampionRosterForTeam,
  suggestChampionFromTournament,
} from '../../utils/championsAndMvpLogic';
import { HudCanvas } from '../hud/HudCanvas';
import { ImageUploader } from '../shared/ImageUploader';

export function ChampionsControlPanel() {
  const { ui, tr } = useUiTranslation();
  const {
    sceneSettings,
    updateSceneSettings,
    saveAllSettingsNow,
    activeScene,
    setActiveScene,
    teams,
    players,
    fixtures,
    matchConfig,
    matchHistory,
  } = useStageX();

  const currentLive = useMemo(
    () => sanitizeChampionsConfig(sceneSettings.champions),
    [sceneSettings.champions],
  );

  const [draft, setDraft] = useState<ChampionsSceneConfig>(currentLive);
  const [pushState, setPushState] = useState<'IDLE' | 'PUSHING' | 'PUSHED'>('IDLE');

  useEffect(() => {
    setDraft(sanitizeChampionsConfig(sceneSettings.champions));
  }, [sceneSettings.champions]);

  useEffect(() => {
    if (pushState !== 'PUSHED') return undefined;
    const id = window.setTimeout(() => setPushState('IDLE'), 2200);
    return () => window.clearTimeout(id);
  }, [pushState]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(currentLive),
    [draft, currentLive],
  );

  const isChampionsOnAir = activeScene === 'CHAMPIONS';

  const commitChampions = async (nextConfig: ChampionsSceneConfig) => {
    const sanitized = sanitizeChampionsConfig({
      ...nextConfig,
      updatedAtMs: Date.now(),
    });
    setPushState('PUSHING');
    setDraft(sanitized);
    updateSceneSettings({ champions: sanitized });
    await saveAllSettingsNow({
      sceneSettings: {
        ...sceneSettings,
        champions: sanitized,
      },
    });
    setPushState('PUSHED');
  };

  const handleAutoSuggestWinner = () => {
    const suggested = suggestChampionFromTournament({
      teams,
      players,
      fixtures,
      matchConfig,
      matchHistory,
    });
    setDraft(suggested);
    setPushState('IDLE');
  };

  const handleSelectChampionTeam = (teamId: string) => {
    const nextRoster = teamId
      ? buildChampionRosterForTeam(teamId, players)
      : draft.roster;
    setDraft((prev) => ({
      ...prev,
      teamId,
      roster: nextRoster,
    }));
    setPushState('IDLE');
  };

  const updateRosterSlot = (index: number, patch: Partial<ChampionRosterSlot>) => {
    setDraft((prev) => {
      const nextRoster = prev.roster.map((slot, idx) =>
        idx === index ? { ...slot, ...patch } : slot,
      );
      return { ...prev, roster: nextRoster };
    });
    setPushState('IDLE');
  };

  const handleSelectSlotPlayer = (index: number, playerId: string) => {
    const found = players.find((p) => p.steamId64 === playerId);
    if (!found) {
      updateRosterSlot(index, { playerId: '' });
      return;
    }
    updateRosterSlot(index, {
      playerId: found.steamId64,
      alias: found.alias,
      avatarUrl: found.avatarUrl ?? '',
    });
  };

  const handleClearReset = async () => {
    await commitChampions(DEFAULT_CHAMPIONS_CONFIG);
  };

  const handleGoLiveWithChampions = async () => {
    if (hasUnsavedChanges) {
      await commitChampions(draft);
    }
    setActiveScene('CHAMPIONS');
  };

  const rosterPickerOptions = useMemo(() => {
    const teamFirst = players.filter((p) => p.teamId === draft.teamId);
    const others = players.filter((p) => p.teamId !== draft.teamId);
    return [...teamFirst, ...others];
  }, [players, draft.teamId]);

  return (
    <div
      data-testid="director-deck-champions"
      className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-start"
    >
      {/* Left: Champions Editor Controls */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-[8px] bg-[#030918] text-[#FFE314] flex items-center justify-center shrink-0">
              <Trophy className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
                {ui.director.championsTitle}
              </h2>
              <p className="text-xs text-[#475569]">
                {tr(
                  'Select the winning team, optional Grand Final score, and 5-player winning roster (alias & portrait only).',
                  '选择冠军战队、可选的总决赛比分，以及五人夺冠阵容（仅显示 ID 与定妆照）。',
                )}
              </p>
            </div>
          </div>

          <span
            data-testid="champions-air-status"
            className={`px-2.5 py-1 rounded-md text-[11px] font-mono-tabular font-bold uppercase ${
              isChampionsOnAir
                ? 'bg-amber-100 text-[#B45309] border border-amber-300'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            {isChampionsOnAir ? tr('ON AIR · /HUD', '播出中 · /HUD') : tr('STANDBY', '待机')}
          </span>
        </div>

        {/* One-Click Auto-Suggest from Grand Final / Active Match */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#D97706] shrink-0" />
            <span className="text-xs font-semibold text-[#0F172A]">
              {tr(
                'Auto-fill Champion Team, Series Score & 5-Player Roster from Grand Final / Match History',
                '从总决赛 / 历史比赛自动填充冠军战队、系列赛比分及五人阵容',
              )}
            </span>
          </div>
          <button
            type="button"
            data-testid="champions-auto-suggest-btn"
            onClick={handleAutoSuggestWinner}
            className="px-3 py-1.5 rounded-[8px] bg-[#030918] hover:bg-[#0D1C3D] text-[#FFE314] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
          >
            {tr('Auto-Detect Winner', '自动识别冠军')}
          </button>
        </div>

        {/* Champion Team + Name Override */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="champions-team-select"
              className="block text-xs font-semibold text-[#475569] uppercase tracking-wider mb-1"
            >
              {tr('Champion Team', '冠军战队')}
            </label>
            <select
              id="champions-team-select"
              data-testid="champions-team-select"
              value={draft.teamId}
              onChange={(e) => handleSelectChampionTeam(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            >
              <option value="">{tr('— Select Registered Team —', '— 选择已登记战队 —')}</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.shortName})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="champions-team-name-override"
              className="block text-xs font-semibold text-[#475569] uppercase tracking-wider mb-1"
            >
              {tr('Custom Team Name Override (Optional)', '自定义队名覆盖（可选）')}
            </label>
            <input
              id="champions-team-name-override"
              data-testid="champions-team-name-override"
              type="text"
              maxLength={64}
              value={draft.teamNameOverride ?? ''}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, teamNameOverride: e.target.value }));
                setPushState('IDLE');
              }}
              placeholder={tr('Leave blank to use registered team name', '留空则使用战队库中的队名')}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
          </div>
        </div>

        {/* Optional Grand Final Series Score Pill Controls */}
        <div className="p-3.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="block text-xs font-bold text-[#0F172A]">
                {tr('Show Grand Final Series Score Pill', '显示总决赛系列赛比分条')}
              </span>
              <span className="block text-[11px] text-[#475569]">
                {tr(
                  'Displays compact series score (e.g. 2–0 or 3–1) vs Runner-Up beneath the Champion team name.',
                  '在冠军队名下方显示紧凑的系列赛比分（如 2–0 或 3–1）与亚军对阵信息。',
                )}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.showSeriesScore}
              data-testid="champions-toggle-series-score"
              onClick={() => {
                setDraft((prev) => ({ ...prev, showSeriesScore: !prev.showSeriesScore }));
                setPushState('IDLE');
              }}
              className={`px-3 py-1.5 rounded-[8px] text-xs font-bold uppercase transition-colors cursor-pointer ${
                draft.showSeriesScore
                  ? 'bg-[#0284C7] text-white'
                  : 'bg-white border border-slate-300 text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              {draft.showSeriesScore ? tr('ON', '开') : tr('OFF', '关')}
            </button>
          </div>

          {draft.showSeriesScore && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="champions-series-score-input"
                  className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1"
                >
                  {tr('Series Score (e.g. 2–0, 3–1)', '系列赛比分（例如 2–0、3–1）')}
                </label>
                <input
                  id="champions-series-score-input"
                  data-testid="champions-series-score-input"
                  type="text"
                  maxLength={24}
                  value={draft.seriesScoreLabel}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, seriesScoreLabel: e.target.value }));
                    setPushState('IDLE');
                  }}
                  placeholder="2–0"
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-[8px] text-xs font-bold font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label
                  htmlFor="champions-runnerup-select"
                  className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1"
                >
                  {tr('Runner-Up Team (Optional)', '亚军战队（可选）')}
                </label>
                <select
                  id="champions-runnerup-select"
                  data-testid="champions-runnerup-select"
                  value={draft.runnerUpTeamId ?? ''}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, runnerUpTeamId: e.target.value }));
                    setPushState('IDLE');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                >
                  <option value="">{tr('— Omit Runner-Up —', '— 不显示亚军 —')}</option>
                  {teams
                    .filter((t) => t.id !== draft.teamId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.shortName})
                      </option>
                    ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* 5-Player Winning Roster Strip Editor */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              <Users className="w-3.5 h-3.5 text-[#0284C7]" />
              <span>{tr('5-Player Champion Roster (Photo + Alias Only)', '五人冠军阵容（仅照片与 ID）')}</span>
            </div>
            {draft.teamId && (
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    roster: buildChampionRosterForTeam(prev.teamId, players),
                  }))
                }
                className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
              >
                {tr('Reload Team Roster', '重新加载战队阵容')}
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {draft.roster.slice(0, 5).map((slot, idx) => (
              <div
                key={slot.id}
                data-testid={`champions-slot-editor-${idx}`}
                className="p-3 rounded-[10px] border border-slate-200 bg-[#F8FAFC] space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1">
                      {tr(`Player #${idx + 1} · Pick Registered Player`, `选手 #${idx + 1} · 选择已登记选手`)}
                    </label>
                    <select
                      value={slot.playerId ?? ''}
                      onChange={(e) => handleSelectSlotPlayer(idx, e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    >
                      <option value="">{tr('— Custom / Manual —', '— 自定义 / 手动输入 —')}</option>
                      {rosterPickerOptions.map((p) => {
                        const teamLabel = teams.find((t) => t.id === p.teamId)?.shortName;
                        return (
                          <option key={p.steamId64} value={p.steamId64}>
                            {p.alias}
                            {teamLabel ? ` (${teamLabel})` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1">
                      {tr('In-Game Alias', '游戏内 ID')}
                    </label>
                    <input
                      type="text"
                      maxLength={36}
                      data-testid={`champions-slot-alias-${idx}`}
                      value={slot.alias}
                      onChange={(e) => updateRosterSlot(idx, { alias: e.target.value })}
                      placeholder={tr(`PLAYER ${idx + 1}`, `选手 ${idx + 1}`)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-[8px] text-xs font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />
                  </div>
                </div>

                <ImageUploader
                  label={tr(`Player #${idx + 1} Photo / Avatar`, `选手 #${idx + 1} 定妆照 / 头像`)}
                  value={slot.avatarUrl}
                  onChange={(nextUrl) => updateRosterSlot(idx, { avatarUrl: nextUrl })}
                  testIdPrefix={`champions-slot-avatar-${idx}`}
                  enableRemoveBg
                />
              </div>
            ))}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200">
          <button
            type="button"
            data-testid="champions-reset-btn"
            onClick={() => void handleClearReset()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[8px] border border-slate-300 bg-[#F8FAFC] hover:bg-slate-200 text-xs font-bold text-slate-700 uppercase tracking-wider transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr('Reset', '重置')}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="champions-push-btn"
              disabled={pushState === 'PUSHING'}
              onClick={() => void commitChampions(draft)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                pushState === 'PUSHED'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#030918] hover:bg-[#0D1C3D] text-[#FFE314]'
              }`}
            >
              {pushState === 'PUSHED' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {pushState === 'PUSHING'
                  ? tr('Syncing...', '同步中...')
                  : pushState === 'PUSHED'
                  ? tr('Synced to OBS', '已同步至 OBS')
                  : tr('Push / Update Champions', '推送 / 更新冠军画面')}
              </span>
            </button>

            <button
              type="button"
              data-testid="champions-go-live-btn"
              onClick={() => void handleGoLiveWithChampions()}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                isChampionsOnAir
                  ? 'bg-amber-100 border border-amber-400 text-[#B45309]'
                  : 'bg-[#D97706] hover:bg-[#B45309] text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{isChampionsOnAir ? tr('Live on /hud', '正在 /hud 播出') : tr('Cut CHAMPIONS! Live', '切入冠军场景')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Right: Live 1920x1080 Broadcast Monitor */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3 xl:sticky xl:top-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {tr('Live Broadcast Preview · CHAMPIONS!', '实时转播预览 · 冠军画面')}
            </h3>
            <p className="text-[11px] text-[#475569]">
              {hasUnsavedChanges
                ? tr(
                    'Unpushed edits in form — click Push / Update Champions to sync /hud?obs=true.',
                    '表单中有未推送的修改 — 点击“推送 / 更新冠军画面”以同步到 /hud?obs=true。',
                  )
                : tr('Synced with /hud?obs=true (1920×1080).', '已与 /hud?obs=true (1920×1080) 同步。')}
            </p>
          </div>
        </div>

        <div
          data-testid="champions-preview-frame"
          className="border border-slate-300 rounded-[10px] overflow-hidden bg-[#030918]"
        >
          <HudCanvas embedded backdrop="STUDIO_DARK" sceneOverride="CHAMPIONS" />
        </div>
      </section>
    </div>
  );
}
