import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  GitCompare,
  RotateCcw,
  Target,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useTranslation } from '../../context/LanguageContext';
import type {
  PlayerStatMetricKey,
  TeamStatMetricKey,
} from '../../types/stagex';
import {
  DEFAULT_MAP_COMPARE_METRICS,
  DEFAULT_PLAYER_STATS_METRICS,
  DEFAULT_TEAM_STATS_METRICS,
  MAP_DISPLAY_NAMES,
  SIGNATURE_WEAPON_OPTIONS,
} from '../../utils/defaultData';
import {
  PLAYER_STAT_METRIC_OPTIONS,
  TEAM_STAT_METRIC_OPTIONS,
} from '../../utils/matchHistoryTracker';
import { normalizeMapKey } from '../../utils/stagexLogic';

type StatsSubTab =
  | 'PLAYER_STATS'
  | 'TEAM_STATS'
  | 'PLAYER_COMPARISON'
  | 'MAP_COMPARISON';

export function StatsScenesControlCard() {
  const {
    teams,
    players,
    matchConfig,
    live,
    sceneSettings,
    updateSceneSettings,
    activeScene,
    setActiveScene,
    matchHistory,
    exportMatchHistoryJson,
    importMatchHistoryJson,
    resetMatchHistory,
  } = useStageX();

  const { t } = useTranslation();
  const [subTab, setSubTab] = useState<StatsSubTab>('PLAYER_STATS');
  const [importStatus, setImportStatus] = useState<string>('');
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Match history summary counts
  const historySummary = useMemo(() => {
    const mapRecords = Object.values(matchHistory.maps ?? {});
    const seriesRecords = Object.values(matchHistory.series ?? {});
    const roundCount = mapRecords.reduce(
      (sum, m) => sum + Object.keys(m.rounds ?? {}).length,
      0,
    );
    return {
      mapsCount: mapRecords.length,
      seriesCount: seriesRecords.length,
      roundsCount: roundCount,
    };
  }, [matchHistory]);

  const rawActiveMap =
    live.map.name ||
    matchConfig.vetoSteps.find((s) => s.status === 'LIVE')?.mapName ||
    matchConfig.currentMapName ||
    'de_mirage';
  const normActiveMap = normalizeMapKey(rawActiveMap) || 'de_mirage';
  const activeMapLabel = MAP_DISPLAY_NAMES[normActiveMap] ?? normActiveMap.toUpperCase();

  // Export / Import / Reset Handlers
  const handleExportHistory = () => {
    const data = exportMatchHistoryJson();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'match_history.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setImportStatus('Exported match_history.json');
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importMatchHistoryJson(text);
      if (res.ok) {
        setImportStatus(`Imported ${res.mapsCount} maps · ${res.seriesCount} series`);
      } else {
        setImportStatus('Invalid match_history.json format');
      }
    } catch {
      setImportStatus('Failed to read JSON file');
    }
  };

  const handleResetHistoryClick = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    await resetMatchHistory();
    setConfirmReset(false);
    setImportStatus('Match history cleared');
  };

  // Metric slot updaters
  const handlePlayerStatsMetricChange = (index: number, value: PlayerStatMetricKey) => {
    const next = [...sceneSettings.playerStatsMetrics];
    next[index] = value;
    updateSceneSettings({ playerStatsMetrics: next });
  };

  const handleTeamStatsMetricChange = (index: number, value: TeamStatMetricKey) => {
    const next = [...sceneSettings.teamStatsMetrics];
    next[index] = value;
    updateSceneSettings({ teamStatsMetrics: next });
  };

  const handlePlayerCompareMetricChange = (index: number, value: PlayerStatMetricKey) => {
    const next = [...sceneSettings.playerCompareMetrics];
    next[index] = value;
    updateSceneSettings({ playerCompareMetrics: next });
  };

  const handleMapCompareMetricChange = (index: number, value: TeamStatMetricKey) => {
    const next = [...sceneSettings.mapCompareMetrics];
    next[index] = value;
    updateSceneSettings({ mapCompareMetrics: next });
  };

  const subTabs: Array<{
    id: StatsSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'PLAYER_STATS', label: t('statsTabPlayer'), icon: UserCheck },
    { id: 'TEAM_STATS', label: t('statsTabTeam'), icon: Users },
    { id: 'PLAYER_COMPARISON', label: t('statsTabPlayerCompare'), icon: Target },
    { id: 'MAP_COMPARISON', label: t('statsTabMapCompare'), icon: GitCompare },
  ];

  return (
    <section
      data-testid="stats-scenes-control-card"
      className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-4"
    >
      {/* Header & History Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {t('statsScenesTitle')}
            </h2>
            <span
              data-testid="match-history-summary-badge"
              className="px-2 py-0.5 rounded-[6px] bg-slate-100 border border-slate-200 text-[11px] font-mono-tabular font-semibold text-slate-700"
            >
              {historySummary.mapsCount} maps · {historySummary.roundsCount} rounds ·{' '}
              {historySummary.seriesCount} series
            </span>
          </div>
          {importStatus && (
            <p className="text-[11px] font-medium text-[#0284C7]">{importStatus}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* TOURNAMENT vs CURRENT_MATCH Scope Toggle */}
          <div
            role="group"
            aria-label="Stats Aggregation Scope"
            className="inline-flex items-center p-1 bg-[#F8FAFC] border border-slate-200 rounded-[10px]"
          >
            {(
              [
                { id: 'TOURNAMENT', label: t('statsScopeTournament') },
                { id: 'CURRENT_MATCH', label: t('statsScopeCurrentMatch') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`stats-scope-${opt.id.toLowerCase()}`}
                onClick={() => updateSceneSettings({ statsScope: opt.id })}
                className={`px-2.5 py-1 rounded-[7px] text-[11px] font-bold transition-colors cursor-pointer ${
                  sceneSettings.statsScope === opt.id
                    ? 'bg-[#0284C7] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="export-match-history-btn"
            onClick={handleExportHistory}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span>{t('btnExportJson')}</span>
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFileChange}
            className="hidden"
          />
          <button
            type="button"
            data-testid="import-match-history-btn"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-slate-600" />
            <span>{t('btnImportJson')}</span>
          </button>

          <button
            type="button"
            data-testid="reset-match-history-btn"
            onClick={handleResetHistoryClick}
            onBlur={() => setConfirmReset(false)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border text-xs font-semibold transition-colors cursor-pointer ${
              confirmReset
                ? 'bg-rose-600 border-rose-600 text-white'
                : 'border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{confirmReset ? t('liveConfirmReset') : t('btnReset')}</span>
          </button>
        </div>
      </div>

      {/* 5 Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F8FAFC] border border-slate-200 rounded-[10px]">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`stats-subtab-${tab.id.toLowerCase()}`}
              onClick={() => setSubTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab 1: Player Stats */}
      {subTab === 'PLAYER_STATS' && (
        <div data-testid="stats-panel-player-stats" className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                {t('statsFeaturedPlayer')}
              </label>
              <select
                data-testid="player-stats-select-player"
                value={sceneSettings.spotlightSteamId64}
                onChange={(e) =>
                  updateSceneSettings({
                    spotlightSteamId64: e.target.value,
                    spotlightWeaponKey: '',
                  })
                }
                className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none"
              >
                <option value="">Auto (Highest Impact Live Player)</option>
                {players.map((p) => (
                  <option key={p.steamId64} value={p.steamId64}>
                    {p.alias} ({teams.find((t) => t.id === p.teamId)?.shortName ?? 'TEAM'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                {t('statsSigWeapon')}
              </label>
              <select
                data-testid="player-stats-select-weapon"
                value={sceneSettings.spotlightWeaponKey}
                onChange={(e) => updateSceneSettings({ spotlightWeaponKey: e.target.value })}
                className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none"
              >
                <option value="">Auto (Player Profile / Top Kills)</option>
                {SIGNATURE_WEAPON_OPTIONS.map((w) => (
                  <option key={w.key} value={w.key}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {Array.from({ length: 6 }, (_, idx) => (
              <div key={`ps-slot-${idx}`} className="p-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px]">
                <label className="block text-[10px] font-bold text-[#475569] uppercase mb-1">
                  {t('statsStatRow', { index: idx + 1 })}
                </label>
                <select
                  data-testid={`player-stats-metric-${idx}`}
                  value={sceneSettings.playerStatsMetrics[idx] ?? DEFAULT_PLAYER_STATS_METRICS[idx]}
                  onChange={(e) =>
                    handlePlayerStatsMetricChange(idx, e.target.value as PlayerStatMetricKey)
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-[6px] text-xs font-semibold text-[#0F172A] focus:outline-none"
                >
                  {PLAYER_STAT_METRIC_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              data-testid="player-stats-apply-preset"
              onClick={() =>
                updateSceneSettings({ playerStatsMetrics: [...DEFAULT_PLAYER_STATS_METRICS] })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span>{t('statsApplyDefaultPreset')}</span>
            </button>

            <button
              type="button"
              data-testid="take-player-stats-live"
              onClick={() => setActiveScene('PLAYER_STATS')}
              className={`px-4 py-2 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                activeScene === 'PLAYER_STATS'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#D97706] hover:bg-[#B45309] text-white'
              }`}
            >
              {activeScene === 'PLAYER_STATS'
                ? t('directorOnAir', { scene: t('scenePlayerStats') })
                : t('directorCutToAir', { scene: t('scenePlayerStats') })}
            </button>
          </div>
        </div>
      )}

      {/* Sub-Tab 2: Team Stats */}
      {subTab === 'TEAM_STATS' && (
        <div data-testid="stats-panel-team-stats" className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
              {t('statsSelectedTeam')}
            </label>
            <select
              data-testid="team-stats-select-team"
              value={sceneSettings.teamStatsTeamId}
              onChange={(e) => updateSceneSettings({ teamStatsTeamId: e.target.value })}
              className="w-full md:w-1/2 px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none"
            >
              <option value="">Auto (Active Match Team A)</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.shortName})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {Array.from({ length: 6 }, (_, idx) => (
              <div key={`ts-slot-${idx}`} className="p-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px]">
                <label className="block text-[10px] font-bold text-[#475569] uppercase mb-1">
                  {t('statsStatRow', { index: idx + 1 })}
                </label>
                <select
                  data-testid={`team-stats-metric-${idx}`}
                  value={sceneSettings.teamStatsMetrics[idx] ?? DEFAULT_TEAM_STATS_METRICS[idx]}
                  onChange={(e) =>
                    handleTeamStatsMetricChange(idx, e.target.value as TeamStatMetricKey)
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-[6px] text-xs font-semibold text-[#0F172A] focus:outline-none"
                >
                  {TEAM_STAT_METRIC_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              data-testid="team-stats-apply-preset"
              onClick={() =>
                updateSceneSettings({ teamStatsMetrics: [...DEFAULT_TEAM_STATS_METRICS] })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span>{t('statsApplyDefaultPreset')}</span>
            </button>

            <button
              type="button"
              data-testid="take-team-stats-live"
              onClick={() => setActiveScene('TEAM_STATS')}
              className={`px-4 py-2 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                activeScene === 'TEAM_STATS'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#D97706] hover:bg-[#B45309] text-white'
              }`}
            >
              {activeScene === 'TEAM_STATS'
                ? t('directorOnAir', { scene: t('sceneTeamStats') })
                : t('directorCutToAir', { scene: t('sceneTeamStats') })}
            </button>
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Player Comparison */}
      {subTab === 'PLAYER_COMPARISON' && (
        <div data-testid="stats-panel-player-compare" className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                {t('statsPlayerALeft')}
              </label>
              <select
                data-testid="player-compare-select-a"
                value={sceneSettings.playerCompareSteamIdA}
                onChange={(e) => updateSceneSettings({ playerCompareSteamIdA: e.target.value })}
                className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none"
              >
                <option value="">Auto (Team A Top Player)</option>
                {players.map((p) => (
                  <option key={p.steamId64} value={p.steamId64}>
                    {p.alias} ({teams.find((t) => t.id === p.teamId)?.shortName ?? 'TEAM'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                {t('statsPlayerBRight')}
              </label>
              <select
                data-testid="player-compare-select-b"
                value={sceneSettings.playerCompareSteamIdB}
                onChange={(e) => updateSceneSettings({ playerCompareSteamIdB: e.target.value })}
                className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none"
              >
                <option value="">Auto (Team B Top Player)</option>
                {players.map((p) => (
                  <option key={p.steamId64} value={p.steamId64}>
                    {p.alias} ({teams.find((t) => t.id === p.teamId)?.shortName ?? 'TEAM'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {Array.from({ length: 6 }, (_, idx) => (
              <div key={`pc-slot-${idx}`} className="p-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px]">
                <label className="block text-[10px] font-bold text-[#475569] uppercase mb-1">
                  {t('statsCompareRow', { index: idx + 1 })}
                </label>
                <select
                  data-testid={`player-compare-metric-${idx}`}
                  value={sceneSettings.playerCompareMetrics[idx] ?? DEFAULT_PLAYER_STATS_METRICS[idx]}
                  onChange={(e) =>
                    handlePlayerCompareMetricChange(idx, e.target.value as PlayerStatMetricKey)
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-[6px] text-xs font-semibold text-[#0F172A] focus:outline-none"
                >
                  {PLAYER_STAT_METRIC_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              data-testid="player-compare-apply-preset"
              onClick={() =>
                updateSceneSettings({ playerCompareMetrics: [...DEFAULT_PLAYER_STATS_METRICS] })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span>{t('statsApplyDefaultPreset')}</span>
            </button>

            <button
              type="button"
              data-testid="take-player-compare-live"
              onClick={() => setActiveScene('PLAYER_COMPARISON')}
              className={`px-4 py-2 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                activeScene === 'PLAYER_COMPARISON'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#D97706] hover:bg-[#B45309] text-white'
              }`}
            >
              {activeScene === 'PLAYER_COMPARISON'
                ? t('directorOnAir', { scene: t('scenePlayerCompare') })
                : t('directorCutToAir', { scene: t('scenePlayerCompare') })}
            </button>
          </div>
        </div>
      )}

      {/* Sub-Tab 4: Map Comparison */}
      {subTab === 'MAP_COMPARISON' && (
        <div data-testid="stats-panel-map-compare" className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                {t('statsTeamALeft')}
              </label>
              <select
                data-testid="map-compare-select-team-a"
                value={sceneSettings.teamCompareIdA}
                onChange={(e) => updateSceneSettings({ teamCompareIdA: e.target.value })}
                className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none"
              >
                <option value="">Auto (Match Team A)</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.shortName})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                {t('statsTeamBRight')}
              </label>
              <select
                data-testid="map-compare-select-team-b"
                value={sceneSettings.teamCompareIdB}
                onChange={(e) => updateSceneSettings({ teamCompareIdB: e.target.value })}
                className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px] text-xs font-semibold text-[#0F172A] focus:outline-none"
              >
                <option value="">Auto (Match Team B)</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.shortName})
                  </option>
                ))}
              </select>
            </div>

            <div className="px-3 py-2 rounded-[8px] bg-[#0F172A] text-white flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                {t('statsTabMapCompare')}
              </span>
              <span className="text-xs font-bold uppercase text-[#FFE314]">
                {activeMapLabel}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {Array.from({ length: 6 }, (_, idx) => (
              <div key={`mc-slot-${idx}`} className="p-2 bg-[#F8FAFC] border border-slate-200 rounded-[8px]">
                <label className="block text-[10px] font-bold text-[#475569] uppercase mb-1">
                  {t('statsMapMetricRow', { index: idx + 1 })}
                </label>
                <select
                  data-testid={`map-compare-metric-${idx}`}
                  value={sceneSettings.mapCompareMetrics[idx] ?? DEFAULT_MAP_COMPARE_METRICS[idx]}
                  onChange={(e) =>
                    handleMapCompareMetricChange(idx, e.target.value as TeamStatMetricKey)
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-[6px] text-xs font-semibold text-[#0F172A] focus:outline-none"
                >
                  {TEAM_STAT_METRIC_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              data-testid="map-compare-apply-preset"
              onClick={() =>
                updateSceneSettings({ mapCompareMetrics: [...DEFAULT_MAP_COMPARE_METRICS] })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span>{t('statsApplyDefaultPreset')}</span>
            </button>

            <button
              type="button"
              data-testid="take-map-compare-live"
              onClick={() => setActiveScene('MAP_COMPARISON')}
              className={`px-4 py-2 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                activeScene === 'MAP_COMPARISON'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#D97706] hover:bg-[#B45309] text-white'
              }`}
            >
              {activeScene === 'MAP_COMPARISON'
                ? t('directorOnAir', { scene: t('sceneMapCompare') })
                : t('directorCutToAir', { scene: t('sceneMapCompare') })}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
