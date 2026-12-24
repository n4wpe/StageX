import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Check,
  Radio,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { TournamentMvpSceneConfig } from '../../types/stagex';
import {
  DEFAULT_TOURNAMENT_MVP_CONFIG,
  sanitizeTournamentMvpConfig,
} from '../../utils/defaultData';
import {
  aggregateTournamentMvpCandidates,
  buildTournamentMvpConfigFromCandidate,
} from '../../utils/championsAndMvpLogic';
import { HudCanvas } from '../hud/HudCanvas';
import { ImageUploader } from '../shared/ImageUploader';

export function TournamentMvpControlPanel() {
  const { ui, tr } = useUiTranslation();
  const {
    sceneSettings,
    updateSceneSettings,
    saveAllSettingsNow,
    activeScene,
    setActiveScene,
    teams,
    players,
    matchHistory,
    live,
  } = useStageX();

  const currentLive = useMemo(
    () => sanitizeTournamentMvpConfig(sceneSettings.tournamentMvp),
    [sceneSettings.tournamentMvp],
  );

  const candidates = useMemo(
    () =>
      aggregateTournamentMvpCandidates({
        teams,
        players,
        matchHistory,
        live,
      }),
    [teams, players, matchHistory, live],
  );

  const [draft, setDraft] = useState<TournamentMvpSceneConfig>(currentLive);
  const [pushState, setPushState] = useState<'IDLE' | 'PUSHING' | 'PUSHED'>('IDLE');

  useEffect(() => {
    setDraft(sanitizeTournamentMvpConfig(sceneSettings.tournamentMvp));
  }, [sceneSettings.tournamentMvp]);

  useEffect(() => {
    if (pushState !== 'PUSHED') return undefined;
    const id = window.setTimeout(() => setPushState('IDLE'), 2200);
    return () => window.clearTimeout(id);
  }, [pushState]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(currentLive),
    [draft, currentLive],
  );

  const isMvpOnAir = activeScene === 'TOURNAMENT_MVP';

  const commitMvp = async (nextConfig: TournamentMvpSceneConfig) => {
    const sanitized = sanitizeTournamentMvpConfig({
      ...nextConfig,
      updatedAtMs: Date.now(),
    });
    setPushState('PUSHING');
    setDraft(sanitized);
    updateSceneSettings({ tournamentMvp: sanitized });
    await saveAllSettingsNow({
      sceneSettings: {
        ...sceneSettings,
        tournamentMvp: sanitized,
      },
    });
    setPushState('PUSHED');
  };

  const handleAutoAggregateLeader = () => {
    if (candidates.length === 0) return;
    setDraft(buildTournamentMvpConfigFromCandidate(candidates[0]));
    setPushState('IDLE');
  };

  const handlePickCandidate = (playerId: string) => {
    const candidate = candidates.find((c) => c.playerId === playerId);
    if (!candidate) {
      setDraft((prev) => ({ ...prev, playerId: '' }));
      setPushState('IDLE');
      return;
    }
    setDraft(buildTournamentMvpConfigFromCandidate(candidate));
    setPushState('IDLE');
  };

  const handleSelectTeam = (teamId: string) => {
    const found = teams.find((t) => t.id === teamId);
    setDraft((prev) => ({
      ...prev,
      teamId,
      teamName: found ? found.name : prev.teamName,
    }));
    setPushState('IDLE');
  };

  const handleClearReset = async () => {
    await commitMvp(DEFAULT_TOURNAMENT_MVP_CONFIG);
  };

  const handleGoLiveWithMvp = async () => {
    if (hasUnsavedChanges) {
      await commitMvp(draft);
    }
    setActiveScene('TOURNAMENT_MVP');
  };

  const topCandidate = candidates[0] ?? null;

  return (
    <div
      data-testid="director-deck-tournament-mvp"
      className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-start"
    >
      {/* Left: Tournament MVP Editor Controls */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-[8px] bg-[#030918] text-[#FFE314] flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
                {ui.director.tournamentMvpTitle}
              </h2>
              <p className="text-xs text-[#475569]">
                {tr(
                  'Pick any player or auto-aggregate tournament stats from match history (alias & team only).',
                  '选择任意选手，或根据历史比赛自动汇总赛事数据（仅显示 ID 与所属战队）。',
                )}
              </p>
            </div>
          </div>

          <span
            data-testid="mvp-air-status"
            className={`px-2.5 py-1 rounded-md text-[11px] font-mono-tabular font-bold uppercase ${
              isMvpOnAir
                ? 'bg-amber-100 text-[#B45309] border border-amber-300'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            {isMvpOnAir ? tr('ON AIR · /HUD', '播出中 · /HUD') : tr('STANDBY', '待机')}
          </span>
        </div>

        {/* One-Click Auto-Aggregate From Match History */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#D97706] shrink-0" />
            <div className="text-xs text-[#0F172A]">
              <span className="font-semibold">
                {tr('Auto-Aggregate Leader from Match History', '从历史比赛自动汇总榜首选手')}
              </span>
              {topCandidate && (
                <span className="ml-1.5 font-mono-tabular text-[#475569]">
                  ({topCandidate.alias} · {topCandidate.rating2} {tr('Rating', '评分')} · {topCandidate.adr} ADR)
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            data-testid="mvp-auto-aggregate-btn"
            disabled={candidates.length === 0}
            onClick={handleAutoAggregateLeader}
            className="px-3 py-1.5 rounded-[8px] bg-[#030918] hover:bg-[#0D1C3D] disabled:opacity-40 text-[#FFE314] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
          >
            {tr('Auto-Fill Leader', '自动填充榜首')}
          </button>
        </div>

        {/* Player Picker (Ranked by Tournament Rating 2.0) */}
        <div>
          <label
            htmlFor="mvp-player-select"
            className="block text-xs font-semibold text-[#475569] uppercase tracking-wider mb-1"
          >
            {tr('Select Tournament MVP Player (Auto-Fills Tournament Stats)', '选择赛事 MVP 选手（自动填充赛事数据）')}
          </label>
          <select
            id="mvp-player-select"
            data-testid="mvp-player-select"
            value={draft.playerId}
            onChange={(e) => handlePickCandidate(e.target.value)}
            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
          >
            <option value="">{tr('— Manual / Custom MVP Entry —', '— 手动 / 自定义 MVP —')}</option>
            {candidates.map((c) => (
              <option key={c.playerId} value={c.playerId}>
                {c.alias} ({c.teamName}) — {tr('Rating', '评分')} {c.rating2} · ADR {c.adr} · {c.mapsPlayed} {tr('Maps', '张地图')}
              </option>
            ))}
          </select>
        </div>

        {/* Player Alias, Team Selector & Team Display Name */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="mvp-alias-input"
              className="block text-xs font-semibold text-[#475569] uppercase tracking-wider mb-1"
            >
              {tr('In-Game Alias', '游戏内 ID')}
            </label>
            <input
              id="mvp-alias-input"
              data-testid="mvp-alias-input"
              type="text"
              maxLength={36}
              value={draft.alias}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, alias: e.target.value }));
                setPushState('IDLE');
              }}
              placeholder={tr('MVP PLAYER', 'MVP 选手')}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          <div>
            <label
              htmlFor="mvp-team-select"
              className="block text-xs font-semibold text-[#475569] uppercase tracking-wider mb-1"
            >
              {tr('Winning Team (Logo Tile)', '所属战队（徽标）')}
            </label>
            <select
              id="mvp-team-select"
              data-testid="mvp-team-select"
              value={draft.teamId}
              onChange={(e) => handleSelectTeam(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            >
              <option value="">{tr('— Select Team —', '— 选择战队 —')}</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.shortName})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="mvp-team-name-input"
              className="block text-xs font-semibold text-[#475569] uppercase tracking-wider mb-1"
            >
              {tr('Team Name Display', '队名显示文本')}
            </label>
            <input
              id="mvp-team-name-input"
              data-testid="mvp-team-name-input"
              type="text"
              maxLength={64}
              value={draft.teamName}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, teamName: e.target.value }));
                setPushState('IDLE');
              }}
              placeholder={tr('CHAMPION TEAM', '冠军战队')}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
          </div>
        </div>

        {/* MVP Player Portrait */}
        <ImageUploader
          label={tr('MVP Player Portrait / Avatar', 'MVP 选手定妆照 / 头像')}
          value={draft.portraitUrl}
          onChange={(nextUrl) => {
            setDraft((prev) => ({ ...prev, portraitUrl: nextUrl }));
            setPushState('IDLE');
          }}
          testIdPrefix="mvp-portrait-uploader"
          enableRemoveBg
        />

        {/* Two-Column Tournament Stat Breakdown Inputs */}
        <div className="p-3.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0F172A]">
            <BarChart3 className="w-3.5 h-3.5 text-[#0284C7]" />
            <span>{tr('Two-Column Tournament Stats', '双栏赛事数据')}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Left Column: Rating 2.0, ADR, K/D Ratio */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#D97706]">
                {tr('Left Column', '左栏')}
              </div>
              <div>
                <label
                  htmlFor="mvp-stat-rating2-input"
                  className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1"
                >
                  {tr('Rating 2.0', 'Rating 2.0 评分')}
                </label>
                <input
                  id="mvp-stat-rating2-input"
                  data-testid="mvp-stat-rating2-input"
                  type="text"
                  maxLength={16}
                  value={draft.rating2}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, rating2: e.target.value }));
                    setPushState('IDLE');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-[8px] text-sm font-bold font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label
                  htmlFor="mvp-stat-adr-input"
                  className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1"
                >
                  {tr('ADR', '场均伤害 (ADR)')}
                </label>
                <input
                  id="mvp-stat-adr-input"
                  data-testid="mvp-stat-adr-input"
                  type="text"
                  maxLength={16}
                  value={draft.adr}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, adr: e.target.value }));
                    setPushState('IDLE');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-[8px] text-sm font-bold font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label
                  htmlFor="mvp-stat-kd-input"
                  className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1"
                >
                  {tr('K/D Ratio', 'K/D 比率')}
                </label>
                <input
                  id="mvp-stat-kd-input"
                  data-testid="mvp-stat-kd-input"
                  type="text"
                  maxLength={16}
                  value={draft.kdRatio}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, kdRatio: e.target.value }));
                    setPushState('IDLE');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-[8px] text-sm font-bold font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>
            </div>

            {/* Right Column: Kills, Headshot %, Maps Played */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#0284C7]">
                {tr('Right Column', '右栏')}
              </div>
              <div>
                <label
                  htmlFor="mvp-stat-kills-input"
                  className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1"
                >
                  {tr('Kills', '总击杀')}
                </label>
                <input
                  id="mvp-stat-kills-input"
                  data-testid="mvp-stat-kills-input"
                  type="text"
                  maxLength={16}
                  value={draft.kills}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, kills: e.target.value }));
                    setPushState('IDLE');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-[8px] text-sm font-bold font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label
                  htmlFor="mvp-stat-hs-input"
                  className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1"
                >
                  {tr('Headshot %', '爆头率')}
                </label>
                <input
                  id="mvp-stat-hs-input"
                  data-testid="mvp-stat-hs-input"
                  type="text"
                  maxLength={16}
                  value={draft.hsPct}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, hsPct: e.target.value }));
                    setPushState('IDLE');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-[8px] text-sm font-bold font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label
                  htmlFor="mvp-stat-maps-input"
                  className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider mb-1"
                >
                  {tr('Maps Played', '出场地图数')}
                </label>
                <input
                  id="mvp-stat-maps-input"
                  data-testid="mvp-stat-maps-input"
                  type="text"
                  maxLength={16}
                  value={draft.mapsPlayed}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, mapsPlayed: e.target.value }));
                    setPushState('IDLE');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-[8px] text-sm font-bold font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200">
          <button
            type="button"
            data-testid="mvp-reset-btn"
            onClick={() => void handleClearReset()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[8px] border border-slate-300 bg-[#F8FAFC] hover:bg-slate-200 text-xs font-bold text-slate-700 uppercase tracking-wider transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr('Reset', '重置')}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="mvp-push-btn"
              disabled={pushState === 'PUSHING'}
              onClick={() => void commitMvp(draft)}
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
                  : tr('Push / Update MVP', '推送 / 更新 MVP')}
              </span>
            </button>

            <button
              type="button"
              data-testid="mvp-go-live-btn"
              onClick={() => void handleGoLiveWithMvp()}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                isMvpOnAir
                  ? 'bg-amber-100 border border-amber-400 text-[#B45309]'
                  : 'bg-[#D97706] hover:bg-[#B45309] text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{isMvpOnAir ? tr('Live on /hud', '正在 /hud 播出') : tr('Cut Tournament MVP Live', '切入赛事 MVP 场景')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Right: Live 1920x1080 Broadcast Monitor */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3 xl:sticky xl:top-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {tr('Live Broadcast Preview · Tournament MVP', '实时转播预览 · 赛事 MVP')}
            </h3>
            <p className="text-[11px] text-[#475569]">
              {hasUnsavedChanges
                ? tr(
                    'Unpushed edits in form — click Push / Update MVP to sync /hud?obs=true.',
                    '表单中有未推送的修改 — 点击“推送 / 更新 MVP”以同步到 /hud?obs=true。',
                  )
                : tr('Synced with /hud?obs=true (1920×1080).', '已与 /hud?obs=true (1920×1080) 同步。')}
            </p>
          </div>
        </div>

        <div
          data-testid="mvp-preview-frame"
          className="border border-slate-300 rounded-[10px] overflow-hidden bg-[#030918]"
        >
          <HudCanvas embedded backdrop="STUDIO_DARK" sceneOverride="TOURNAMENT_MVP" />
        </div>
      </section>
    </div>
  );
}
