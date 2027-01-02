import React, { useEffect, useState } from 'react';
import { Calendar, Check, FolderKanban, Map as MapIcon, Plus, RotateCcw, Save, Shield, Trash2, Trophy } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import { getHudTranslations } from '../../i18n/translations';
import type {
  BracketFormatMode,
  BracketMatchOverride,
  FixtureItem,
  FixtureStatus,
  StandingsTeamOverride,
  TournamentFormat,
} from '../../types/stagex';
import {
  DEFAULT_ACTIVE_7_MAPS,
  TOURNAMENT_FORMAT_LABELS,
  UNIVERSAL_MAP_POOL,
} from '../../utils/defaultData';
import {
  buildDoubleElimBracket,
  buildGslGroupBrackets,
  buildPlayoffBracket,
  buildSwissTournament,
  computeGroupStandings,
  sortMapIdsAlphabetically,
} from '../../utils/stagexLogic';
import { TeamLogo } from '../shared/TeamLogo';
import { DraftInput } from '../shared/DraftInput';
import {
  AdminSubNav,
  usePersistedSubTab,
  type AdminSubNavItem,
} from '../shared/AdminSubNav';
import { TournamentProfilesDeck } from './TournamentProfilesDeck';

type TournamentDeckId = 'profiles' | 'event' | 'groups';
const TOURNAMENT_SUBNAV_IDS: readonly TournamentDeckId[] = [
  'profiles',
  'event',
  'groups',
] as const;

export function TournamentPage() {
  const {
    tournament,
    teams,
    fixtures,
    activeFixtureId,
    matchConfig,
    sceneSettings,
    matchHistory,
    updateTournament,
    updateSceneSettings,
    addTournamentGroup,
    updateTournamentGroup,
    deleteTournamentGroup,
    toggleTeamInGroup,
    upsertFixture,
    saveAllSettingsNow,
    tournamentProfiles,
    activeProfileId,
  } = useStageX();
  const { ui, uiLanguage, tr, format } = useUiTranslation();
  const uiSceneLabels = getHudTranslations(uiLanguage).scenes;

  const [activeDeck, setActiveDeck] = usePersistedSubTab<TournamentDeckId>(
    'tournament',
    TOURNAMENT_SUBNAV_IDS,
    'event',
  );
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupAdvanceCount, setNewGroupAdvanceCount] = useState(2);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<'IDLE' | 'SAVING' | 'SAVED'>('IDLE');
  const [swissSyncNotice, setSwissSyncNotice] = useState<string | null>(null);
  const [selectedSwissRound, setSelectedSwissRound] = useState<number | null>(null);

  useEffect(() => {
    if (saveFeedback !== 'SAVED') return;
    const id = window.setTimeout(() => setSaveFeedback('IDLE'), 2500);
    return () => window.clearTimeout(id);
  }, [saveFeedback]);

  const activeMapPool =
    Array.isArray(tournament.activeMapPool) && tournament.activeMapPool.length > 0
      ? sortMapIdsAlphabetically(tournament.activeMapPool)
      : sortMapIdsAlphabetically(DEFAULT_ACTIVE_7_MAPS);

  const markDirtyUpdateTournament = (patch: Parameters<typeof updateTournament>[0]) => {
    updateTournament(patch);
    setHasUnsavedChanges(true);
    setSaveFeedback('IDLE');
  };

  const handleToggleMapInPool = (mapId: string) => {
    const exists = activeMapPool.includes(mapId);
    if (exists) {
      const nextPool = sortMapIdsAlphabetically(activeMapPool.filter((id) => id !== mapId));
      markDirtyUpdateTournament({ activeMapPool: nextPool });
      return;
    }
    if (activeMapPool.length >= 7) {
      return;
    }
    markDirtyUpdateTournament({ activeMapPool: sortMapIdsAlphabetically([...activeMapPool, mapId]) });
  };

  const handleResetDefaultMapPool = () => {
    markDirtyUpdateTournament({ activeMapPool: sortMapIdsAlphabetically(DEFAULT_ACTIVE_7_MAPS) });
  };

  const handleSaveSettings = async () => {
    setSaveFeedback('SAVING');
    await saveAllSettingsNow();
    setHasUnsavedChanges(false);
    setSaveFeedback('SAVED');
  };

  const handleAddGroup = (e: React.FormEvent) => {
    e.preventDefault();
    const fallbackName = `Group ${String.fromCharCode(65 + tournament.groups.length)}`;
    addTournamentGroup(newGroupName.trim() || fallbackName, newGroupAdvanceCount);
    setNewGroupName('');
    setHasUnsavedChanges(true);
  };

  const activeProfile =
    tournamentProfiles.find((p) => p.id === activeProfileId) ?? tournamentProfiles[0] ?? null;

  const navItems: ReadonlyArray<AdminSubNavItem<TournamentDeckId>> = [
    {
      id: 'profiles',
      label: ui.tournament.tabs.profiles,
      icon: FolderKanban,
      badge: tournamentProfiles.length > 0 ? tournamentProfiles.length : undefined,
      accent: 'amber',
    },
    { id: 'event', label: ui.tournament.tabs.event, icon: Trophy, accent: 'amber' },
    {
      id: 'groups',
      label: ui.tournament.tabs.groups,
      icon: Shield,
      badge: tournament.groups.length,
      accent: 'cyan',
    },
  ];

  const isTournamentEmpty = !tournament.name.trim() && tournament.groups.length === 0;

  return (
    <main className="stagex-admin-panel font-sans min-h-screen bg-[#F1F5F9] text-[#0F172A]">
      <AdminSubNav
        pageKey="tournament"
        items={navItems}
        activeId={activeDeck}
        onChange={setActiveDeck}
        maxWidthClass="max-w-[1520px]"
        rightSlot={
          <div className="flex items-center gap-3 shrink-0">
            {hasUnsavedChanges && saveFeedback !== 'SAVED' && (
              <span
                data-testid="tournament-unsaved-badge"
                className="text-xs font-semibold text-[#B45309] whitespace-nowrap shrink-0"
              >
                {tr('Unsaved', '未保存')}
              </span>
            )}
            {saveFeedback === 'SAVED' && (
              <span
                data-testid="tournament-saved-badge"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{ui.common.saved}</span>
              </span>
            )}
            <button
              type="button"
              data-testid="tournament-save-settings-btn"
              onClick={handleSaveSettings}
              disabled={saveFeedback === 'SAVING'}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-60 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saveFeedback === 'SAVING' ? ui.common.loading : ui.common.save}</span>
            </button>
          </div>
        }
      />

      <div className="max-w-[1520px] mx-auto px-6 py-4 space-y-4">
        {/* Compact Header */}
        <div className="pb-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="font-display text-2xl font-bold tracking-wide text-[#0F172A] uppercase">
              {ui.tournament.pageTitle}
            </h1>
            <span className="font-mono-tabular text-xs text-[#475569]">
              {activeProfile ? `${activeProfile.name} · ` : ''}
              {TOURNAMENT_FORMAT_LABELS[tournament.format]} · {tournament.groups.length}{' '}
              {tr('Groups', '个小组')} · {teams.length} {tr('Teams', '支战队')}
            </span>
          </div>
        </div>

        {activeDeck === 'profiles' && <TournamentProfilesDeck />}

        {isTournamentEmpty && activeDeck !== 'profiles' && (
          <div
            data-testid="tournament-empty-state"
            className="px-4 py-3 rounded-xl bg-white shadow-sm border border-dashed border-slate-300 flex items-center gap-3 text-xs text-slate-700"
          >
            <Trophy className="w-4 h-4 text-[#D97706] shrink-0" />
            <span>
              <strong className="text-[#0F172A]">
                {tr('No tournaments created yet', '尚未创建赛事')}
              </strong>{' '}
              —{' '}
              {tr(
                'enter a tournament name and configure your format below to get started.',
                '请在下方填写赛事名称并配置赛制以开始。',
              )}
            </span>
          </div>
        )}

        {/* Deck 1: Event Metadata & Active 7-Map Pool */}
        {activeDeck === 'event' && (
          <div data-testid="tournament-deck-event" className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
            <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#D97706]" />
                <h2 className="text-lg font-semibold text-[#0F172A]">{ui.tournament.eventMetadataTitle}</h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label htmlFor="tourn-name" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Tournament Name', '赛事名称')}
                  </label>
                  <DraftInput
                    id="tourn-name"
                    type="text"
                    value={tournament.name}
                    onValueChange={(val) => markDirtyUpdateTournament({ name: val })}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="tourn-season" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Season / Edition', '赛季 / 届次')}
                  </label>
                  <DraftInput
                    id="tourn-season"
                    type="text"
                    value={tournament.season}
                    onValueChange={(val) => markDirtyUpdateTournament({ season: val })}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="tourn-location" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Location / Region', '举办地 / 赛区')}
                  </label>
                  <DraftInput
                    id="tourn-location"
                    type="text"
                    value={tournament.location}
                    onValueChange={(val) => markDirtyUpdateTournament({ location: val })}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="tourn-prize" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Prize Pool', '总奖金池')}
                  </label>
                  <DraftInput
                    id="tourn-prize"
                    type="text"
                    value={tournament.prizePool}
                    onValueChange={(val) => markDirtyUpdateTournament({ prizePool: val })}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="tourn-dates" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Event Dates', '比赛日期')}
                  </label>
                  <DraftInput
                    id="tourn-dates"
                    type="text"
                    placeholder={tr('e.g. NOV 14 – NOV 24, 2026', '例如：2026年11月14日 – 11月24日')}
                    value={tournament.dates ?? ''}
                    onValueChange={(val) => markDirtyUpdateTournament({ dates: val })}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="tourn-format" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Tournament Format', '赛事赛制')}
                  </label>
                  <select
                    id="tourn-format"
                    value={tournament.format}
                    onChange={(e) => markDirtyUpdateTournament({ format: e.target.value as TournamentFormat })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {(Object.keys(TOURNAMENT_FORMAT_LABELS) as TournamentFormat[]).map((fmt) => (
                      <option key={fmt} value={fmt}>
                        {TOURNAMENT_FORMAT_LABELS[fmt]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="tourn-advancement" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Advancement Rule Summary', '晋级规则说明')}
                  </label>
                  <DraftInput
                    id="tourn-advancement"
                    type="text"
                    placeholder={tr(
                      'e.g. Top 2 from each group advance to Single-Elimination Playoffs',
                      '例如：每组前 2 名晋级单败淘汰赛',
                    )}
                    value={tournament.advancementRuleText}
                    onValueChange={(val) => markDirtyUpdateTournament({ advancementRuleText: val })}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>
            </section>

            {/* Universal 11-Map Pool -> 7-Map Active Tournament Selector */}
            <section
              data-testid="tournament-map-pool-section"
              className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapIcon className="w-4 h-4 text-[#0284C7]" />
                  <div>
                    <h2 className="text-lg font-semibold text-[#0F172A]">{ui.tournament.mapPoolTitle}</h2>
                    <p className="text-xs text-[#475569]">
                      {tr(
                        'Select up to 7 maps from the 11-map CS competitive pool. Syncs directly to Match & Veto dropdowns.',
                        '从 11 张 CS 竞技地图中最多选择 7 张，将自动同步到对阵与地图 BP 下拉选项。',
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    data-testid="map-pool-counter-badge"
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-mono-tabular font-bold uppercase tabular-nums ${
                      activeMapPool.length === 7
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                        : 'bg-amber-50 border-amber-300 text-[#B45309]'
                    }`}
                  >
                    {tr(
                      `${activeMapPool.length} / 7 MAPS SELECTED`,
                      `已选 ${activeMapPool.length} / 7 张地图`,
                    )}
                  </span>
                  <button
                    type="button"
                    data-testid="reset-default-7-maps-btn"
                    onClick={handleResetDefaultMapPool}
                    title={tr('Reset to default 7 Active Duty maps', '重置为默认 7 张服役图池')}
                    className="p-1.5 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 text-slate-700 hover:text-[#0F172A] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {UNIVERSAL_MAP_POOL.map((entry) => {
                  const selected = activeMapPool.includes(entry.id);
                  const maxReached = activeMapPool.length >= 7 && !selected;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      data-testid={`map-pool-toggle-${entry.id}`}
                      aria-pressed={selected}
                      disabled={maxReached}
                      onClick={() => handleToggleMapInPool(entry.id)}
                      className={`px-3 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                        selected
                          ? 'bg-emerald-50 border-emerald-300 text-[#0F172A]'
                          : maxReached
                          ? 'bg-[#F8FAFC] border-slate-200 text-slate-600 cursor-not-allowed opacity-50'
                          : 'bg-[#F8FAFC] border-slate-200 text-slate-700 hover:border-slate-400 hover:text-[#0F172A]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{entry.name}</div>
                        <div className="text-[10px] font-mono-tabular text-slate-500 truncate">
                          {entry.id}
                        </div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* Deck 2: Groups Manager & Auto-Computed Standings Preview */}
        {activeDeck === 'groups' && (
          <section data-testid="tournament-deck-groups" className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A]">{ui.tournament.groupsTitle}</h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  {tr(
                    'Create tournament groups and assign teams. Standings auto-calculate from completed Fixtures.',
                    '创建赛事小组并分配战队，积分榜将根据已完成的赛程自动计算。',
                  )}
                </p>
              </div>
            </div>

            {/* Add Group Form */}
            <form
              onSubmit={handleAddGroup}
              autoComplete="off"
              className="flex flex-wrap items-end gap-3 p-4 rounded-xl bg-[#F8FAFC] border border-slate-200"
            >
              <div className="flex-1 min-w-[180px]">
                <label htmlFor="new-group-name" className="block text-xs font-medium text-[#475569] mb-1">
                  {tr('New Group Name', '新小组名称')}
                </label>
                <input
                  id="new-group-name"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  placeholder={`Group ${String.fromCharCode(65 + tournament.groups.length)}`}
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  className="w-full px-3 py-2 bg-white shadow-sm border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div className="w-32">
                <label htmlFor="new-group-adv" className="block text-xs font-medium text-[#475569] mb-1">
                  {tr('Advance Top', '晋级名额')}
                </label>
                <input
                  id="new-group-adv"
                  type="number"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  min={1}
                  max={16}
                  value={newGroupAdvanceCount}
                  onChange={(e) => setNewGroupAdvanceCount(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 bg-white shadow-sm border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <button
                type="submit"
                data-testid="add-group-btn"
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr('Add Group', '添加小组')}</span>
              </button>
            </form>

            {tournament.groups.length === 0 ? (
              <div
                data-testid="groups-empty-state"
                className="py-12 px-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-center space-y-2"
              >
                <Shield className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  {tr('No tournament groups configured yet.', '尚未配置任何赛事小组。')}
                </p>
                <p className="text-xs text-slate-500">
                  {tr(
                    'Add Group A / Group B above, or use the AI Format Architect to auto-generate groups and fixtures.',
                    '请在上方添加 A 组 / B 组，或使用 AI 赛制规划自动生成小组与赛程。',
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {tournament.groups.map((group) => {
                  const groupOverrides = sceneSettings.standingsOverrides?.[group.id] ?? {};
                  const standings = computeGroupStandings(group, teams, fixtures, {
                    matchHistory,
                    overrides: groupOverrides,
                  });

                  const setTeamOverrideField = (
                    teamId: string,
                    field: keyof StandingsTeamOverride,
                    rawVal: string,
                  ) => {
                    const nextAll = { ...(sceneSettings.standingsOverrides ?? {}) };
                    const nextGroup = { ...(nextAll[group.id] ?? {}) };
                    const prevTeam = { ...(nextGroup[teamId] ?? {}) };
                    const trimmed = rawVal.trim();
                    if (trimmed === '') {
                      delete prevTeam[field];
                    } else {
                      const parsed = Number.parseInt(trimmed, 10);
                      if (!Number.isFinite(parsed)) return;
                      prevTeam[field] = field === 'roundDiff' ? parsed : Math.max(0, parsed);
                    }
                    if (Object.keys(prevTeam).length === 0) {
                      delete nextGroup[teamId];
                    } else {
                      nextGroup[teamId] = prevTeam;
                    }
                    if (Object.keys(nextGroup).length === 0) {
                      delete nextAll[group.id];
                    } else {
                      nextAll[group.id] = nextGroup;
                    }
                    updateSceneSettings({ standingsOverrides: nextAll });
                  };

                  const clearTeamOverride = (teamId: string) => {
                    const nextAll = { ...(sceneSettings.standingsOverrides ?? {}) };
                    const nextGroup = { ...(nextAll[group.id] ?? {}) };
                    delete nextGroup[teamId];
                    if (Object.keys(nextGroup).length === 0) {
                      delete nextAll[group.id];
                    } else {
                      nextAll[group.id] = nextGroup;
                    }
                    updateSceneSettings({ standingsOverrides: nextAll });
                  };

                  return (
                    <div
                      key={group.id}
                      data-testid={`tournament-group-${group.id}`}
                      className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                        <div className="flex items-center gap-2.5 flex-1 min-w-[200px]">
                          <DraftInput
                            type="text"
                            aria-label={`Group name ${group.name}`}
                            value={group.name}
                            onValueChange={(val) =>
                              updateTournamentGroup(group.id, { name: val })
                            }
                            className="px-2.5 py-1.5 bg-white shadow-sm border border-slate-300 rounded-md text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                          />
                          <div className="flex items-center gap-1.5 text-xs text-[#475569]">
                            <span>{tr('Advance Top', '晋级前')}</span>
                            <input
                              type="number"
                              autoComplete="off"
                              spellCheck={false}
                              autoCorrect="off"
                              autoCapitalize="off"
                              min={1}
                              max={16}
                              value={group.advanceCount}
                              onChange={(e) =>
                                updateTournamentGroup(group.id, {
                                  advanceCount: Math.max(1, Number(e.target.value) || 1),
                                })
                              }
                              className="w-14 px-2 py-1 bg-white shadow-sm border border-slate-300 rounded text-xs font-mono-tabular text-[#0F172A]"
                            />
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => deleteTournamentGroup(group.id)}
                          aria-label={`Delete ${group.name}`}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-[#475569] hover:text-rose-700 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Team Assignment Toggle Chips */}
                      <div>
                        <div className="text-[11px] font-medium text-[#475569] mb-2">
                          {tr(`Assign Teams to ${group.name}:`, `分配战队到 ${group.name}：`)}
                        </div>
                        {teams.length === 0 ? (
                          <div className="text-xs text-slate-500">
                            {tr(
                              'No teams registered yet — add teams in the Teams tab first.',
                              '尚未登记战队 — 请先在“战队”页面添加战队。',
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {teams.map((team) => {
                              const selected = group.teamIds.includes(team.id);
                              return (
                                <button
                                  key={team.id}
                                  type="button"
                                  data-testid={`group-${group.id}-toggle-team-${team.id}`}
                                  onClick={() => toggleTeamInGroup(group.id, team.id)}
                                  className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                                    selected
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                      : 'bg-white shadow-sm border-slate-200 text-slate-700 hover:border-slate-400'
                                  }`}
                                >
                                  <TeamLogo team={team} size={18} />
                                  <span>{team.shortName}</span>
                                  {selected && <Check className="w-3 h-3 text-emerald-700" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Live Standings & Manual Override Table */}
                      {standings.length > 0 && (
                        <div className="pt-2 border-t border-slate-200 overflow-x-auto space-y-2">
                          <div className="flex items-center justify-between text-[11px] text-[#475569]">
                            <span className="font-semibold uppercase tracking-wide">
                              {tr(
                                'Standings (Auto from Match History / Fixtures + Manual Overrides)',
                                '积分榜（自动统计战绩与赛程，支持手动覆写）',
                              )}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {tr('Leave inputs blank to use auto values', '留空即使用自动计算数值')}
                            </span>
                          </div>
                          <table className="w-full text-left border-collapse text-xs font-mono-tabular">
                            <thead>
                              <tr className="text-[10px] text-[#475569] uppercase border-b border-slate-200">
                                <th className="py-1.5">#</th>
                                <th className="py-1.5">{tr('Team', '战队')}</th>
                                <th className="py-1.5 text-right">{tr('MP', '场次')}</th>
                                <th className="py-1.5 text-right">{tr('W', '胜')}</th>
                                <th className="py-1.5 text-right">{tr('L', '负')}</th>
                                <th className="py-1.5 text-right">{tr('DIFF', '净胜')}</th>
                                <th className="py-1.5 text-right">{tr('PTS', '积分')}</th>
                                <th className="py-1.5 text-right">{tr('Override', '覆写')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {standings.map((row) => {
                                const ov = groupOverrides[row.team.id];
                                const hasOverride = Boolean(ov && Object.keys(ov).length > 0);
                                return (
                                  <tr key={row.team.id} className="border-b border-slate-200">
                                    <td className={`py-1.5 font-bold ${row.advances ? 'text-emerald-700' : 'text-slate-500'}`}>
                                      {row.rank}
                                    </td>
                                    <td className="py-1.5 text-[#0F172A] font-sans font-semibold">
                                      {row.team.name}
                                    </td>
                                    <td className="py-1.5 text-right">
                                      <input
                                        type="number"
                                        aria-label={`${row.team.shortName} MP override`}
                                        placeholder={String(row.played)}
                                        value={ov?.played ?? ''}
                                        onChange={(e) => setTeamOverrideField(row.team.id, 'played', e.target.value)}
                                        className="w-12 px-1.5 py-0.5 text-right bg-white border border-slate-300 rounded text-xs text-slate-800"
                                      />
                                    </td>
                                    <td className="py-1.5 text-right">
                                      <input
                                        type="number"
                                        aria-label={`${row.team.shortName} W override`}
                                        placeholder={String(row.wins)}
                                        value={ov?.wins ?? ''}
                                        onChange={(e) => setTeamOverrideField(row.team.id, 'wins', e.target.value)}
                                        className="w-12 px-1.5 py-0.5 text-right bg-white border border-slate-300 rounded text-xs text-emerald-700 font-bold"
                                      />
                                    </td>
                                    <td className="py-1.5 text-right">
                                      <input
                                        type="number"
                                        aria-label={`${row.team.shortName} L override`}
                                        placeholder={String(row.losses)}
                                        value={ov?.losses ?? ''}
                                        onChange={(e) => setTeamOverrideField(row.team.id, 'losses', e.target.value)}
                                        className="w-12 px-1.5 py-0.5 text-right bg-white border border-slate-300 rounded text-xs text-rose-600"
                                      />
                                    </td>
                                    <td className="py-1.5 text-right">
                                      <input
                                        type="number"
                                        aria-label={`${row.team.shortName} DIFF override`}
                                        placeholder={row.roundDiff > 0 ? `+${row.roundDiff}` : String(row.roundDiff)}
                                        value={ov?.roundDiff ?? ''}
                                        onChange={(e) => setTeamOverrideField(row.team.id, 'roundDiff', e.target.value)}
                                        className="w-14 px-1.5 py-0.5 text-right bg-white border border-slate-300 rounded text-xs text-[#0284C7]"
                                      />
                                    </td>
                                    <td className="py-1.5 text-right">
                                      <input
                                        type="number"
                                        aria-label={`${row.team.shortName} PTS override`}
                                        placeholder={String(row.points)}
                                        value={ov?.points ?? ''}
                                        onChange={(e) => setTeamOverrideField(row.team.id, 'points', e.target.value)}
                                        className="w-12 px-1.5 py-0.5 text-right bg-white border border-slate-300 rounded text-xs font-bold text-[#D97706]"
                                      />
                                    </td>
                                    <td className="py-1.5 text-right">
                                      {hasOverride ? (
                                        <button
                                          type="button"
                                          onClick={() => clearTeamOverride(row.team.id)}
                                          className="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-[10px] font-sans font-semibold text-slate-700"
                                        >
                                          {tr('Reset', '重置')}
                                        </button>
                                      ) : (
                                        <span className="text-[10px] font-sans text-slate-400">{tr('Auto', '自动')}</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Bracket Mode & Manual Slot Overrides */}
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
                    {tr('Bracket Format & Slot Overrides', '对阵图模式与手动覆写')}
                  </h3>
                  <p className="text-xs text-[#475569]">
                    {ui.tournament.bracketFormatDesc}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 bg-[#F8FAFC] p-1 rounded-lg border border-slate-200">
                  {([
                    { id: 'ROUND_ROBIN_MATRIX', label: ui.tournament.bracketModes.roundRobinMatrix },
                    { id: 'GSL', label: ui.tournament.bracketModes.gsl },
                    { id: 'SINGLE_ELIM_4', label: ui.tournament.bracketModes.singleElim4 },
                    { id: 'SINGLE_ELIM_8', label: ui.tournament.bracketModes.singleElim8 },
                    { id: 'DOUBLE_ELIM_8', label: ui.tournament.bracketModes.doubleElim8 },
                    { id: 'SWISS_8', label: ui.tournament.bracketModes.swiss8 },
                    { id: 'SWISS_16', label: ui.tournament.bracketModes.swiss16 },
                  ] as const).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      data-testid={`tournament-bracket-mode-${mode.id.toLowerCase()}`}
                      onClick={() => {
                        setSelectedSwissRound(null);
                        setSwissSyncNotice(null);
                        updateSceneSettings({ bracketMode: mode.id as BracketFormatMode });
                      }}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                        (sceneSettings.bracketMode ?? 'SINGLE_ELIM_8') === mode.id
                          ? 'bg-[#0284C7] text-white'
                          : 'text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const activeBracketMode = sceneSettings.bracketMode ?? 'SINGLE_ELIM_8';
                const bracketOverrides = sceneSettings.bracketOverrides ?? {};
                const updateBracketSlot = (slotKey: string, patch: Partial<BracketMatchOverride>) => {
                  const next = { ...bracketOverrides };
                  const merged = { ...(next[slotKey] ?? {}), ...patch };
                  next[slotKey] = merged;
                  updateSceneSettings({ bracketOverrides: next });
                };
                const resetBracketSlot = (slotKey: string) => {
                  const next = { ...bracketOverrides };
                  delete next[slotKey];
                  updateSceneSettings({ bracketOverrides: next });
                };

                if (activeBracketMode === 'ROUND_ROBIN_MATRIX') {
                  return (
                    <div className="p-4 rounded-lg bg-[#F8FAFC] border border-slate-200 text-xs text-[#475569]">
                      {ui.tournament.matrixInfoNotice}
                    </div>
                  );
                }

                let swissPanel: React.ReactNode = null;
                let editableSlots: Array<{
                  slotKey: string;
                  title: string;
                  teamAId: string;
                  teamBId: string;
                  scoreA?: number;
                  scoreB?: number;
                  status: FixtureStatus;
                }> = [];

                if (activeBracketMode === 'GSL') {
                  const gslGroups = buildGslGroupBrackets(
                    tournament.groups.slice(0, 2),
                    teams,
                    fixtures,
                    activeFixtureId,
                    matchConfig,
                    { matchHistory, overrides: bracketOverrides },
                  );
                  editableSlots = gslGroups.flatMap((g) =>
                    [g.m1, g.m2, g.winnersMatch, g.elimMatch, g.deciderMatch].map((n) => ({
                      slotKey: n.id,
                      title: `${g.group.name} · ${n.slotCode} (${n.label})`,
                      teamAId: n.teamA?.id ?? '',
                      teamBId: n.teamB?.id ?? '',
                      scoreA: n.scoreA,
                      scoreB: n.scoreB,
                      status: n.status,
                    })),
                  );
                } else if (activeBracketMode === 'DOUBLE_ELIM_8') {
                  const de = buildDoubleElimBracket(fixtures, teams, activeFixtureId, matchConfig, {
                    matchHistory,
                    overrides: bracketOverrides,
                  });
                  const allDeNodes = [
                    ...de.upperQuarterfinals,
                    ...de.upperSemifinals,
                    de.upperFinal,
                    ...de.lowerRound1,
                    ...de.lowerRound2,
                    de.lowerSemifinal,
                    de.lowerFinal,
                    de.grandFinal,
                  ];
                  editableSlots = allDeNodes.map((n) => ({
                    slotKey: n.id,
                    title: `${n.bracket === 'UPPER' ? 'UB' : n.bracket === 'LOWER' ? 'LB' : 'GF'} · ${n.label}`,
                    teamAId: n.teamA?.id ?? '',
                    teamBId: n.teamB?.id ?? '',
                    scoreA: n.scoreA,
                    scoreB: n.scoreB,
                    status: n.status,
                  }));
                } else if (activeBracketMode === 'SWISS_8' || activeBracketMode === 'SWISS_16') {
                  const swissCount = activeBracketMode === 'SWISS_8' ? 8 : 16;
                  const groupedTeamIds = tournament.groups.flatMap((g) => g.teamIds);
                  const swissOrderedTeams =
                    groupedTeamIds.length > 0
                      ? [
                          ...groupedTeamIds
                            .map((id) => teams.find((t) => t.id === id))
                            .filter((t): t is (typeof teams)[number] => Boolean(t)),
                          ...teams.filter((t) => !groupedTeamIds.includes(t.id)),
                        ]
                      : teams;
                  const swissModel = buildSwissTournament(
                    swissOrderedTeams,
                    fixtures,
                    activeFixtureId,
                    matchConfig,
                    {
                      teamCount: swissCount,
                      matchHistory,
                      overrides: bracketOverrides,
                    },
                  );
                  const activeRoundNum =
                    selectedSwissRound &&
                    swissModel.rounds.some((r) => r.round === selectedSwissRound)
                      ? selectedSwissRound
                      : swissModel.currentRound;
                  const activeRound =
                    swissModel.rounds.find((r) => r.round === activeRoundNum) ??
                    swissModel.rounds[swissModel.rounds.length - 1];

                  const handleSyncSwissRoundToFixtures = () => {
                    if (!activeRound) return;
                    let synced = 0;
                    activeRound.matches.forEach((m, idx) => {
                      if (!m.teamA || !m.teamB) return;
                      const fixtureId = `fx-swiss-${swissCount}-r${activeRound.round}-m${idx + 1}`;
                      const existing = fixtures.find((f) => f.id === fixtureId);
                      const isDecisive = m.isAdvancementMatch || m.isEliminationMatch;
                      const nextFixture: FixtureItem = {
                        id: fixtureId,
                        teamAId: m.teamA.id,
                        teamBId: m.teamB.id,
                        scheduledAt: existing?.scheduledAt || `${String(12 + idx).padStart(2, '0')}:00`,
                        seriesFormat: isDecisive ? 'BO3' : 'BO1',
                        stageSubtitle: `Swiss Round ${activeRound.round} (${m.bucketLabel})`,
                        stageGroup: tournament.groups[0]?.name || 'Swiss Stage',
                        broadcastHeadline: `${m.teamA.shortName} vs ${m.teamB.shortName}`,
                        status: m.status,
                        scoreA: m.scoreA,
                        scoreB: m.scoreB,
                      };
                      upsertFixture(nextFixture);
                      synced += 1;
                    });
                    setSwissSyncNotice(
                      format(ui.tournament.swissSyncedToast, {
                        count: synced,
                        round: activeRound.round,
                      }),
                    );
                  };

                  swissPanel = (
                    <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                            {ui.tournament.swissLiveTitle}
                          </h4>
                          <p className="text-[11px] text-[#475569] mt-0.5">
                            {ui.tournament.swissLiveDesc}
                          </p>
                        </div>
                        {activeRound && activeRound.matches.length > 0 && (
                          <button
                            type="button"
                            data-testid="swiss-sync-round-fixtures"
                            onClick={handleSyncSwissRoundToFixtures}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            <Calendar className="w-3.5 h-3.5" />
                            {format(ui.tournament.swissSyncRoundBtn, {
                              round: activeRound.round,
                            })}
                          </button>
                        )}
                      </div>

                      {swissSyncNotice && (
                        <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
                          {swissSyncNotice}
                        </div>
                      )}

                      {swissModel.standings.length === 0 ? (
                        <div className="p-3 rounded-lg bg-white border border-dashed border-slate-300 text-xs text-slate-500 text-center">
                          {ui.tournament.swissEmptyNotice}
                        </div>
                      ) : (
                        <>
                          {/* Live Updated Buchholz Seed Table */}
                          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                  <th className="py-1.5 px-2.5">{ui.tournament.swissSeedHeader}</th>
                                  <th className="py-1.5 px-2.5">{uiSceneLabels.teamColumn}</th>
                                  <th className="py-1.5 px-2 text-center">{ui.tournament.swissRecordHeader}</th>
                                  <th className="py-1.5 px-2 text-center">{ui.tournament.swissBuchholzHeader}</th>
                                  <th className="py-1.5 px-2 text-center">{ui.tournament.swissRdHeader}</th>
                                  <th className="py-1.5 px-2.5 text-right">{ui.tournament.swissStatusHeader}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {swissModel.standings.map((entry) => {
                                  const delta = entry.seedDelta;
                                  return (
                                    <tr key={entry.team.id} className="hover:bg-slate-50/70">
                                      <td className="py-1.5 px-2.5 font-mono-tabular font-bold text-[#0F172A]">
                                        #{entry.liveSeed}
                                        {delta !== 0 && (
                                          <span
                                            className={`ml-1.5 text-[10px] font-bold ${
                                              delta > 0 ? 'text-emerald-600' : 'text-rose-500'
                                            }`}
                                          >
                                            {delta > 0 ? `+${delta}` : delta}
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-1.5 px-2.5">
                                        <div className="flex items-center gap-2">
                                          <TeamLogo team={entry.team} size={18} />
                                          <span className="font-semibold text-[#0F172A]">
                                            {entry.team.name}
                                          </span>
                                        </div>
                                      </td>
                                      <td className="py-1.5 px-2 text-center font-mono-tabular font-bold text-[#0F172A]">
                                        {entry.wins}-{entry.losses}
                                      </td>
                                      <td
                                        className={`py-1.5 px-2 text-center font-mono-tabular font-bold ${
                                          entry.buchholz > 0
                                            ? 'text-emerald-600'
                                            : entry.buchholz < 0
                                              ? 'text-rose-600'
                                              : 'text-slate-500'
                                        }`}
                                      >
                                        {entry.buchholz > 0 ? `+${entry.buchholz}` : entry.buchholz}
                                      </td>
                                      <td className="py-1.5 px-2 text-center font-mono-tabular text-slate-600">
                                        {entry.roundDiff > 0 ? `+${entry.roundDiff}` : entry.roundDiff}
                                      </td>
                                      <td className="py-1.5 px-2.5 text-right">
                                        <span
                                          className={`text-[10px] font-bold uppercase tracking-wider ${
                                            entry.status === 'QUALIFIED'
                                              ? 'text-emerald-600'
                                              : entry.status === 'ELIMINATED'
                                                ? 'text-rose-600'
                                                : 'text-[#0284C7]'
                                          }`}
                                        >
                                          {entry.status === 'QUALIFIED'
                                            ? uiSceneLabels.swissQualified
                                            : entry.status === 'ELIMINATED'
                                              ? uiSceneLabels.swissEliminated
                                              : uiSceneLabels.swissActive}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          {/* Swiss Round Selector Tabs */}
                          {swissModel.rounds.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {swissModel.rounds.map((r) => (
                                <button
                                  key={r.round}
                                  type="button"
                                  onClick={() => setSelectedSwissRound(r.round)}
                                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                                    activeRound?.round === r.round
                                      ? 'bg-[#0F172A] text-white'
                                      : 'bg-white border border-slate-200 text-slate-600 hover:text-[#0F172A]'
                                  }`}
                                >
                                  {format(ui.tournament.swissRoundTab, { round: r.round })}
                                  {r.isCompleted ? ' ✓' : ''}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );

                  editableSlots = (activeRound?.matches ?? []).map((m) => ({
                    slotKey: m.id,
                    title: `R${m.round} · ${m.bucketLabel} (${m.seedA ? `#${m.seedA}` : '?'} vs ${m.seedB ? `#${m.seedB}` : '?'})`,
                    teamAId: m.teamA?.id ?? '',
                    teamBId: m.teamB?.id ?? '',
                    scoreA: m.scoreA,
                    scoreB: m.scoreB,
                    status: m.status,
                  }));
                } else {
                  const pb = buildPlayoffBracket(fixtures, teams, activeFixtureId, matchConfig, {
                    bracketMode: activeBracketMode,
                    matchHistory,
                    overrides: bracketOverrides,
                  });
                  const qfSlots = pb.quarterfinals.map((n, i) => ({
                    slotKey: `QUARTERFINAL-${i + 1}`,
                    title: n.label || `Quarterfinal ${i + 1}`,
                    teamAId: n.teamA?.id ?? '',
                    teamBId: n.teamB?.id ?? '',
                    scoreA: n.scoreA,
                    scoreB: n.scoreB,
                    status: n.status,
                  }));
                  const sfSlots = pb.semifinals.map((n, i) => ({
                    slotKey: `SEMIFINAL-${i + 1}`,
                    title: n.label || `Semifinal ${i + 1}`,
                    teamAId: n.teamA?.id ?? '',
                    teamBId: n.teamB?.id ?? '',
                    scoreA: n.scoreA,
                    scoreB: n.scoreB,
                    status: n.status,
                  }));
                  const gfSlot = {
                    slotKey: 'GRAND_FINAL-1',
                    title: pb.grandFinal.label || 'Grand Final',
                    teamAId: pb.grandFinal.teamA?.id ?? '',
                    teamBId: pb.grandFinal.teamB?.id ?? '',
                    scoreA: pb.grandFinal.scoreA,
                    scoreB: pb.grandFinal.scoreB,
                    status: pb.grandFinal.status,
                  };
                  editableSlots = [...qfSlots, ...sfSlots, gfSlot];
                }

                if (editableSlots.length === 0) {
                  return (
                    <div className="space-y-3">
                      {swissPanel}
                      {!swissPanel && (
                        <div className="p-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-xs text-slate-500 text-center">
                          {tr(
                            'Add a tournament group above to configure GSL Group Bracket slots.',
                            '请先在上方添加赛事小组以配置 GSL 小组对阵席位。',
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    {swissPanel}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {editableSlots.map((slot) => {
                      const ov = bracketOverrides[slot.slotKey];
                      const hasOv = Boolean(ov && Object.keys(ov).length > 0);
                      return (
                        <div
                          key={slot.slotKey}
                          className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase text-[#0F172A]">
                              {slot.title}
                            </span>
                            {hasOv ? (
                              <button
                                type="button"
                                onClick={() => resetBracketSlot(slot.slotKey)}
                                className="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-[10px] font-semibold text-slate-700"
                              >
                                {tr('Reset Auto', '恢复自动')}
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">{tr('Auto', '自动')}</span>
                            )}
                          </div>

                          <div className="grid grid-cols-[1fr_64px_18px_64px_1fr] items-center gap-1.5">
                            <select
                              aria-label={`${slot.title} Team A`}
                              value={ov?.teamAId === null ? '' : ov?.teamAId ?? slot.teamAId}
                              onChange={(e) =>
                                updateBracketSlot(slot.slotKey, {
                                  teamAId: e.target.value || null,
                                })
                              }
                              className="px-2 py-1 bg-white border border-slate-300 rounded text-xs text-[#0F172A]"
                            >
                              <option value="">TBD</option>
                              {teams.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.shortName}
                                </option>
                              ))}
                            </select>

                            <input
                              type="number"
                              min={0}
                              placeholder={slot.scoreA !== undefined ? String(slot.scoreA) : '-'}
                              value={ov?.scoreA ?? ''}
                              onChange={(e) => {
                                const val = e.target.value.trim();
                                const next = { ...(ov ?? {}) };
                                if (val === '') {
                                  delete next.scoreA;
                                  updateSceneSettings({
                                    bracketOverrides: { ...bracketOverrides, [slot.slotKey]: next },
                                  });
                                } else {
                                  updateBracketSlot(slot.slotKey, {
                                    scoreA: Math.max(0, Number.parseInt(val, 10) || 0),
                                  });
                                }
                              }}
                              className="px-1.5 py-1 text-center bg-white border border-slate-300 rounded text-xs font-mono-tabular font-bold"
                            />

                            <span className="text-center text-xs text-slate-400">:</span>

                            <input
                              type="number"
                              min={0}
                              placeholder={slot.scoreB !== undefined ? String(slot.scoreB) : '-'}
                              value={ov?.scoreB ?? ''}
                              onChange={(e) => {
                                const val = e.target.value.trim();
                                const next = { ...(ov ?? {}) };
                                if (val === '') {
                                  delete next.scoreB;
                                  updateSceneSettings({
                                    bracketOverrides: { ...bracketOverrides, [slot.slotKey]: next },
                                  });
                                } else {
                                  updateBracketSlot(slot.slotKey, {
                                    scoreB: Math.max(0, Number.parseInt(val, 10) || 0),
                                  });
                                }
                              }}
                              className="px-1.5 py-1 text-center bg-white border border-slate-300 rounded text-xs font-mono-tabular font-bold"
                            />

                            <select
                              aria-label={`${slot.title} Team B`}
                              value={ov?.teamBId === null ? '' : ov?.teamBId ?? slot.teamBId}
                              onChange={(e) =>
                                updateBracketSlot(slot.slotKey, {
                                  teamBId: e.target.value || null,
                                })
                              }
                              className="px-2 py-1 bg-white border border-slate-300 rounded text-xs text-[#0F172A]"
                            >
                              <option value="">TBD</option>
                              {teams.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.shortName}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center justify-end gap-2">
                            <span className="text-[10px] text-slate-500">{tr('Status:', '状态：')}</span>
                            <select
                              aria-label={`${slot.title} Status`}
                              value={ov?.status ?? slot.status}
                              onChange={(e) =>
                                updateBracketSlot(slot.slotKey, {
                                  status: e.target.value as FixtureStatus,
                                })
                              }
                              className="px-2 py-0.5 bg-white border border-slate-300 rounded text-[11px] font-semibold text-[#0F172A]"
                            >
                              <option value="SCHEDULED">{tr('SCHEDULED', '未开始')}</option>
                              <option value="LIVE">{tr('LIVE', '进行中')}</option>
                              <option value="COMPLETED">{tr('COMPLETED', '已结束')}</option>
                            </select>
                          </div>
                        </div>
                      );
                    })}
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
