import React, { useEffect, useState } from 'react';
import { Bot, Calendar, Check, Cpu, FolderKanban, Loader2, Map as MapIcon, Plus, RotateCcw, Save, Shield, Trash2, Trophy } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type {
  BracketFormatMode,
  BracketMatchOverride,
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
  buildGslGroupBrackets,
  buildPlayoffBracket,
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
import { FixturesPage } from './FixturesPage';

type TournamentDeckId = 'profiles' | 'event' | 'fixtures' | 'groups' | 'architect';
const TOURNAMENT_SUBNAV_IDS: readonly TournamentDeckId[] = [
  'profiles',
  'event',
  'fixtures',
  'groups',
  'architect',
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
    applyTournamentBlueprint,
    saveAllSettingsNow,
    tournamentProfiles,
    activeProfileId,
  } = useStageX();
  const { ui } = useUiTranslation();

  const [activeDeck, setActiveDeck] = usePersistedSubTab<TournamentDeckId>(
    'tournament',
    TOURNAMENT_SUBNAV_IDS,
    'event',
  );
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupAdvanceCount, setNewGroupAdvanceCount] = useState(2);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<'IDLE' | 'SAVING' | 'SAVED'>('IDLE');
  const [blueprintNotice, setBlueprintNotice] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{
    id: string;
    role: 'user' | 'model';
    content: string;
    blueprint?: any;
  }>>([
    {
      id: 'msg-welcome',
      role: 'model',
      content: 'Hello! I am your AI Tournament Format Architect. Tell me your tournament requirements (e.g. number of teams, group stage format, playoffs, BO formats), and I will generate a complete structured tournament plan with groups and opening fixtures that you can apply with one click!',
    },
  ]);
  const [inputMessage, setInputMessage] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem('stagex_gemini_api_key_v1') || '';
  });

  const handleSaveApiKey = () => {
    window.localStorage.setItem('stagex_gemini_api_key_v1', apiKeyInput.trim());
    setBlueprintNotice('Gemini API key saved successfully!');
  };

  const parseBlueprintFromJsonBlock = (text: string) => {
    try {
      const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (!match) return null;
      const parsed = JSON.parse(match[1]);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    } catch {
      // ignore
    }
    return null;
  };

  const handleSendMessage = async (textToSend?: string) => {
    const query = textToSend || inputMessage;
    if (!query.trim() || isGenerating) return;

    const userMsg = { id: `msg-${Date.now()}`, role: 'user' as const, content: query.trim() };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!textToSend) setInputMessage('');
    setIsGenerating(true);

    try {
      const res = await fetch('/api/ai/format-architect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-gemini-api-key': typeof window !== 'undefined' ? window.localStorage.getItem('stagex_gemini_api_key_v1') || '' : '',
        },
        body: JSON.stringify({
          messages: nextMessages.map(m => ({ role: m.role, content: m.content })),
          teams: teams.map(t => ({ id: t.id, name: t.name, shortName: t.shortName, country: t.country })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate format architect response');
      }

      const responseText = data.text || '';
      const blueprint = parseBlueprintFromJsonBlock(responseText);

      const modelMsg = {
        id: `msg-${Date.now() + 1}`,
        role: 'model' as const,
        content: responseText,
        blueprint,
      };
      setMessages([...nextMessages, modelMsg]);
    } catch (err) {
      const errorMsg = {
        id: `msg-${Date.now() + 1}`,
        role: 'model' as const,
        content: `Error: ${err instanceof Error ? err.message : 'Unable to generate format.'}`,
      };
      setMessages([...nextMessages, errorMsg]);
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    if (!blueprintNotice) return;
    const id = window.setTimeout(() => setBlueprintNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [blueprintNotice]);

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

  const handleApplyBlueprint = (blueprint: any) => {
    applyTournamentBlueprint(blueprint);
    setHasUnsavedChanges(true);
    setBlueprintNotice(
      `Applied tournament format "${blueprint.formatName || 'Custom Format'}" — groups and opening fixtures updated.`,
    );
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
      id: 'fixtures',
      label: ui.tournament.tabs.fixtures,
      icon: Calendar,
      badge: fixtures.length,
      accent: 'amber',
    },
    {
      id: 'groups',
      label: ui.tournament.tabs.groups,
      icon: Shield,
      badge: tournament.groups.length,
      accent: 'cyan',
    },
    { id: 'architect', label: ui.tournament.tabs.architect, icon: Bot, accent: 'cyan' },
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
                Unsaved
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
              {TOURNAMENT_FORMAT_LABELS[tournament.format]} · {tournament.groups.length} Groups · {teams.length} Teams
            </span>
          </div>
          {blueprintNotice && (
            <span
              data-testid="blueprint-applied-notice"
              className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-xs font-semibold text-emerald-700"
            >
              {blueprintNotice}
            </span>
          )}
        </div>

        {activeDeck === 'profiles' && <TournamentProfilesDeck />}

        {activeDeck === 'fixtures' && (
          <div data-testid="tournament-deck-fixtures">
            <FixturesPage embedded />
          </div>
        )}

        {isTournamentEmpty && activeDeck !== 'profiles' && activeDeck !== 'fixtures' && (
          <div
            data-testid="tournament-empty-state"
            className="px-4 py-3 rounded-xl bg-white shadow-sm border border-dashed border-slate-300 flex items-center gap-3 text-xs text-slate-700"
          >
            <Trophy className="w-4 h-4 text-[#D97706] shrink-0" />
            <span>
              <strong className="text-[#0F172A]">No tournaments created yet</strong> — enter a tournament name and configure your format below to get started.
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
                    Tournament Name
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
                    Season / Edition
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
                    Location / Region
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
                    Prize Pool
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
                    Event Dates
                  </label>
                  <DraftInput
                    id="tourn-dates"
                    type="text"
                    placeholder="e.g. NOV 14 – NOV 24, 2026"
                    value={tournament.dates ?? ''}
                    onValueChange={(val) => markDirtyUpdateTournament({ dates: val })}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="tourn-format" className="block text-xs font-medium text-[#475569] mb-1">
                    Tournament Format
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
                    Advancement Rule Summary
                  </label>
                  <DraftInput
                    id="tourn-advancement"
                    type="text"
                    placeholder="e.g. Top 2 from each group advance to Single-Elimination Playoffs"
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
                      Select up to 7 maps from the 11-map CS competitive pool. Syncs directly to Match &amp; Veto dropdowns.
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
                    {activeMapPool.length} / 7 MAPS SELECTED
                  </span>
                  <button
                    type="button"
                    data-testid="reset-default-7-maps-btn"
                    onClick={handleResetDefaultMapPool}
                    title="Reset to default 7 Active Duty maps"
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
                  Create tournament groups and assign teams. Standings auto-calculate from completed Fixtures.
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
                  New Group Name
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
                  Advance Top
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
                <span>Add Group</span>
              </button>
            </form>

            {tournament.groups.length === 0 ? (
              <div
                data-testid="groups-empty-state"
                className="py-12 px-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-center space-y-2"
              >
                <Shield className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  No tournament groups configured yet.
                </p>
                <p className="text-xs text-slate-500">
                  Add Group A / Group B above, or use the AI Format Architect to auto-generate groups and fixtures.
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
                            <span>Advance Top</span>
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
                          Assign Teams to {group.name}:
                        </div>
                        {teams.length === 0 ? (
                          <div className="text-xs text-slate-500">
                            No teams registered yet — add teams in the Teams tab first.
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
                              Standings (Auto from Match History / Fixtures + Manual Overrides)
                            </span>
                            <span className="text-[10px] text-slate-500">
                              Leave inputs blank to use auto values
                            </span>
                          </div>
                          <table className="w-full text-left border-collapse text-xs font-mono-tabular">
                            <thead>
                              <tr className="text-[10px] text-[#475569] uppercase border-b border-slate-200">
                                <th className="py-1.5">#</th>
                                <th className="py-1.5">Team</th>
                                <th className="py-1.5 text-right">MP</th>
                                <th className="py-1.5 text-right">W</th>
                                <th className="py-1.5 text-right">L</th>
                                <th className="py-1.5 text-right">DIFF</th>
                                <th className="py-1.5 text-right">PTS</th>
                                <th className="py-1.5 text-right">Override</th>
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
                                          Reset
                                        </button>
                                      ) : (
                                        <span className="text-[10px] font-sans text-slate-400">Auto</span>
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
                    Bracket Format &amp; Slot Overrides
                  </h3>
                  <p className="text-xs text-[#475569]">
                    Choose GSL Group Bracket, 4-Team Single Elimination, or 8-Team Single Elimination. Auto-populates from match history &amp; fixtures, or override any slot manually.
                  </p>
                </div>

                <div className="flex items-center gap-1.5 bg-[#F8FAFC] p-1 rounded-lg border border-slate-200">
                  {([
                    { id: 'GSL', label: 'GSL Group Bracket' },
                    { id: 'SINGLE_ELIM_4', label: 'Single Elim (4)' },
                    { id: 'SINGLE_ELIM_8', label: 'Single Elim (8)' },
                  ] as const).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      data-testid={`tournament-bracket-mode-${mode.id.toLowerCase()}`}
                      onClick={() => updateSceneSettings({ bracketMode: mode.id as BracketFormatMode })}
                      className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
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
                    <div className="p-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-xs text-slate-500 text-center">
                      Add a tournament group above to configure GSL Group Bracket slots.
                    </div>
                  );
                }

                return (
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
                                Reset Auto
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">Auto</span>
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
                            <span className="text-[10px] text-slate-500">Status:</span>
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
                              <option value="SCHEDULED">SCHEDULED</option>
                              <option value="LIVE">LIVE</option>
                              <option value="COMPLETED">COMPLETED</option>
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </section>
        )}

        {/* Deck 4: Format Architect Chat Panel */}
        {activeDeck === 'architect' && (
            <aside data-testid="tournament-deck-architect" className="bg-white shadow-sm border border-amber-200 rounded-xl p-5 flex flex-col h-[680px]">
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#D97706]" />
                  <h2 className="text-base font-bold text-[#0F172A] uppercase tracking-wider">Format Architect</h2>
                </div>
                <span className="text-[11px] text-[#475569]">
                  Describe your custom tournament structure using your registered teams.
                </span>
              </div>

              {/* Optional Gemini API Key Input */}
              <div className="py-2.5 border-b border-slate-200 space-y-1.5">
                <div className="text-[10px] uppercase font-bold text-[#475569]">Gemini API Key (Optional):</div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    placeholder="AIzaSy... (leave blank for local fallback)"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    className="flex-1 bg-[#F8FAFC] border border-slate-300 rounded px-2.5 py-1 text-xs text-[#0F172A]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveApiKey}
                    className="px-2.5 py-1 bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs rounded transition-colors"
                  >
                    Save
                  </button>
                </div>
              </div>

              {/* Chat Messages */}
              <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col gap-2 p-3.5 rounded-xl text-xs ${
                      m.role === 'user'
                        ? 'bg-amber-50 border border-amber-200 ml-6 text-amber-900'
                        : 'bg-[#F8FAFC] border border-slate-200 mr-6 text-[#0F172A]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] text-[#475569] font-semibold uppercase">
                      <span>{m.role === 'user' ? 'Tournament Operator' : 'AI Format Architect'}</span>
                    </div>
                    <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>

                    {/* Structured Blueprint Card & Apply Button */}
                    {m.blueprint && (
                      <div className="mt-2 p-3 bg-emerald-50 border border-emerald-300 rounded-lg space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-emerald-700 text-xs uppercase">
                            Proposed Format: {m.blueprint.formatName}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded">
                            {m.blueprint.groups?.length || 0} Groups · {m.blueprint.fixtures?.length || 0} Matches
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-700">{m.blueprint.formatSummary}</p>
                        <button
                          type="button"
                          onClick={() => handleApplyBlueprint(m.blueprint)}
                          className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase rounded-lg transition-colors flex items-center justify-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          <span>Apply Format to Tournament</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {isGenerating && (
                  <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-slate-700 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 text-[#D97706] animate-spin shrink-0" />
                    <span>Generating tournament brackets &amp; seeding...</span>
                  </div>
                )}
              </div>

              {/* Chat Input */}
              <div className="pt-3 border-t border-slate-200 flex gap-2">
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  placeholder="Ask AI to design or modify format..."
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  className="flex-1 px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
                <button
                  type="button"
                  onClick={() => handleSendMessage()}
                  disabled={isGenerating || !inputMessage.trim()}
                  className="px-4 py-2 bg-[#D97706] hover:bg-[#B45309] disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors"
                >
                  Send
                </button>
              </div>
            </aside>
        )}
      </div>
    </main>
  );
}
