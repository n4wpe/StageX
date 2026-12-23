import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Download,
  Layers,
  Pencil,
  Plus,
  Radio,
  Trash2,
  Tv,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type {
  FixtureItem,
  FixturesSceneRow,
  FixtureStatus,
  SeriesFormat,
  TeamMetadata,
} from '../../types/stagex';
import {
  DEFAULT_FIXTURES_SCENE,
  isTbdTeamSelection,
  PLAYOFF_STAGE_OPTIONS,
  TBD_TEAM_DISPLAY_NAME,
  TBD_TEAM_ID,
} from '../../utils/defaultData';
import {
  convertScheduledFixturesToSceneRows,
  formatFixtureTimeHHMM,
  getLocalDateKey,
  resolveFixtureSceneSideDisplay,
} from '../../utils/stagexLogic';
import { TeamLogo } from '../shared/TeamLogo';
import { DraftInput } from '../shared/DraftInput';
import {
  AdminSubNav,
  usePersistedSubTab,
  type AdminSubNavItem,
} from '../shared/AdminSubNav';
import type { StageXRoute } from '../shared/TopSwitcherBar';

type FixturesDeckId = 'schedule' | 'editor' | 'matchups';
const FIXTURES_SUBNAV_IDS: readonly FixturesDeckId[] = [
  'schedule',
  'editor',
  'matchups',
] as const;

const TBD_TEAM_META: TeamMetadata = {
  id: TBD_TEAM_ID,
  name: TBD_TEAM_DISPLAY_NAME,
  shortName: 'TBD',
  logoUrl: '',
  primaryColor: '#000000',
  logoBgColor: '#000000',
  country: '--',
};

const NEUTRAL_TEAM_A: TeamMetadata = {
  id: 'neutral-a',
  name: 'TEAM A',
  shortName: 'TMA',
  logoUrl: '',
  primaryColor: '#38BDF8',
  country: '--',
};

const NEUTRAL_TEAM_B: TeamMetadata = {
  id: 'neutral-b',
  name: 'TEAM B',
  shortName: 'TMB',
  logoUrl: '',
  primaryColor: '#F59E0B',
  country: '--',
};

function getDefaultDateTimeLocal(): string {
  return `${getLocalDateKey(new Date())}T18:00`;
}

export function FixturesPage({
  embedded = false,
  onNavigate,
}: {
  embedded?: boolean;
  onNavigate?: (route: StageXRoute) => void;
}) {
  const {
    tournament,
    teams,
    fixtures,
    activeFixtureId,
    upsertFixture,
    deleteFixture,
    activateFixtureForHud,
    fixturesScene,
    updateFixturesScene,
    activeScene,
    setActiveScene,
  } = useStageX();
  const { ui } = useUiTranslation();

  const stageGroupOptions = useMemo(() => {
    const groupNames = tournament.groups.map((g) => g.name);
    const merged = [...groupNames, ...PLAYOFF_STAGE_OPTIONS, 'Open Stage'];
    return Array.from(new Set(merged));
  }, [tournament.groups]);

  const [activeDeck, setActiveDeck] = usePersistedSubTab<FixturesDeckId>(
    'fixtures',
    FIXTURES_SUBNAV_IDS,
    'schedule',
  );
  const [editingFixtureId, setEditingFixtureId] = useState<string | null>(null);
  const [teamAId, setTeamAId] = useState<string>(teams[0]?.id ?? TBD_TEAM_ID);
  const [teamBId, setTeamBId] = useState<string>(teams[1]?.id ?? TBD_TEAM_ID);
  const [scheduledAt, setScheduledAt] = useState<string>(getDefaultDateTimeLocal);
  const [seriesFormat, setSeriesFormat] = useState<SeriesFormat>('BO3');
  const [stageGroup, setStageGroup] = useState<string>(
    () => tournament.groups[0]?.name ?? 'Quarterfinal',
  );
  const [stageSubtitle, setStageSubtitle] = useState<string>('UPPER QUARTERFINAL');
  const [broadcastHeadline, setBroadcastHeadline] = useState<string>('');
  const [status, setStatus] = useState<FixtureStatus>('SCHEDULED');
  const [scoreA, setScoreA] = useState<string>('');
  const [scoreB, setScoreB] = useState<string>('');
  const [roundsA, setRoundsA] = useState<string>('');
  const [roundsB, setRoundsB] = useState<string>('');
  const [formError, setFormError] = useState<string>('');

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const sortedFixtures = useMemo(
    () => [...fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    [fixtures],
  );

  const resetForm = () => {
    setEditingFixtureId(null);
    setTeamAId(teams[0]?.id ?? TBD_TEAM_ID);
    setTeamBId(teams[1]?.id ?? TBD_TEAM_ID);
    setScheduledAt(getDefaultDateTimeLocal());
    setSeriesFormat('BO3');
    setStageGroup(tournament.groups[0]?.name ?? 'Quarterfinal');
    setStageSubtitle('UPPER QUARTERFINAL');
    setBroadcastHeadline('');
    setStatus('SCHEDULED');
    setScoreA('');
    setScoreB('');
    setRoundsA('');
    setRoundsB('');
    setFormError('');
  };

  const handleEditFixture = (fixture: FixtureItem) => {
    setEditingFixtureId(fixture.id);
    setTeamAId(fixture.teamAId);
    setTeamBId(fixture.teamBId);
    setScheduledAt(fixture.scheduledAt);
    setSeriesFormat(fixture.seriesFormat);
    setStageGroup(fixture.stageGroup ?? stageGroupOptions[0] ?? 'Open Stage');
    setStageSubtitle(fixture.stageSubtitle);
    setBroadcastHeadline(fixture.broadcastHeadline);
    setStatus(fixture.status);
    setScoreA(fixture.scoreA !== undefined ? String(fixture.scoreA) : '');
    setScoreB(fixture.scoreB !== undefined ? String(fixture.scoreB) : '');
    setRoundsA(fixture.roundsA !== undefined ? String(fixture.roundsA) : '');
    setRoundsB(fixture.roundsB !== undefined ? String(fixture.roundsB) : '');
    setFormError('');
    setActiveDeck('editor');
  };

  const handleSaveFixture = (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamAId || !teamBId) {
      setFormError('Please select both Team A and Team B (or choose TBD — TO BE DECIDED).');
      return;
    }
    if (teamAId === teamBId && teamAId !== TBD_TEAM_ID) {
      setFormError('Team A and Team B must be different teams (unless both are TBD).');
      return;
    }
    if (!scheduledAt) {
      setFormError('Match Date & Time is required.');
      return;
    }

    const teamA = teamAId === TBD_TEAM_ID ? TBD_TEAM_META : teamMap.get(teamAId);
    const teamB = teamBId === TBD_TEAM_ID ? TBD_TEAM_META : teamMap.get(teamBId);
    const defaultHeadline =
      teamA && teamB ? `${teamA.shortName} VS ${teamB.shortName}` : '';

    const id = editingFixtureId ?? `fix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const parsedScoreA = scoreA.trim() === '' ? undefined : Math.max(0, Number(scoreA));
    const parsedScoreB = scoreB.trim() === '' ? undefined : Math.max(0, Number(scoreB));
    const parsedRoundsA = roundsA.trim() === '' ? undefined : Math.max(0, Number(roundsA));
    const parsedRoundsB = roundsB.trim() === '' ? undefined : Math.max(0, Number(roundsB));

    upsertFixture({
      id,
      teamAId,
      teamBId,
      scheduledAt,
      seriesFormat,
      stageGroup: stageGroup.trim() || undefined,
      stageSubtitle: stageSubtitle.trim() || stageGroup || 'MAIN STAGE',
      broadcastHeadline: broadcastHeadline.trim() || defaultHeadline,
      status,
      scoreA: Number.isFinite(parsedScoreA) ? parsedScoreA : undefined,
      scoreB: Number.isFinite(parsedScoreB) ? parsedScoreB : undefined,
      roundsA: Number.isFinite(parsedRoundsA) ? parsedRoundsA : undefined,
      roundsB: Number.isFinite(parsedRoundsB) ? parsedRoundsB : undefined,
    });

    resetForm();
    setActiveDeck('schedule');
  };

  const getStatusBadgeStyle = (st: FixtureStatus) => {
    if (st === 'LIVE') {
      return 'bg-rose-50 border-rose-200 text-rose-700';
    }
    if (st === 'COMPLETED') {
      return 'bg-emerald-50 border-emerald-200 text-emerald-700';
    }
    return 'bg-sky-50 border-sky-200 text-[#0284C7]';
  };

  const handleUpdateMatchupRow = (rowId: string, patch: Partial<FixturesSceneRow>) => {
    const nextRows = fixturesScene.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r));
    updateFixturesScene({ rows: nextRows });
  };

  const handleSelectMatchupSideTeam = (
    rowId: string,
    side: 'A' | 'B',
    selectedId: string,
  ) => {
    if (selectedId === TBD_TEAM_ID) {
      handleUpdateMatchupRow(
        rowId,
        side === 'A'
          ? { teamAId: TBD_TEAM_ID, teamAName: TBD_TEAM_DISPLAY_NAME, teamALogoUrl: '' }
          : { teamBId: TBD_TEAM_ID, teamBName: TBD_TEAM_DISPLAY_NAME, teamBLogoUrl: '' },
      );
      return;
    }
    const chosen = teamMap.get(selectedId);
    if (!chosen) return;
    handleUpdateMatchupRow(
      rowId,
      side === 'A'
        ? { teamAId: chosen.id, teamAName: chosen.name, teamALogoUrl: chosen.logoUrl }
        : { teamBId: chosen.id, teamBName: chosen.name, teamBLogoUrl: chosen.logoUrl },
    );
  };

  const handleAddMatchupRow = (forceTbd = false) => {
    const teamA = !forceTbd && teams[0] ? teams[0] : null;
    const teamB = !forceTbd && teams[1] ? teams[1] : null;
    const newRow: FixturesSceneRow = {
      id: `matchup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      teamAId: teamA?.id ?? TBD_TEAM_ID,
      teamBId: teamB?.id ?? TBD_TEAM_ID,
      teamAName: teamA?.name ?? TBD_TEAM_DISPLAY_NAME,
      teamBName: teamB?.name ?? TBD_TEAM_DISPLAY_NAME,
      ...(teamA?.logoUrl ? { teamALogoUrl: teamA.logoUrl } : {}),
      ...(teamB?.logoUrl ? { teamBLogoUrl: teamB.logoUrl } : {}),
      scheduledTime: '18:00',
      timezone: fixturesScene.defaultTimezone || 'BRT',
      seriesFormat: 'BO3',
      status: 'SCHEDULED',
    };
    updateFixturesScene({ rows: [...fixturesScene.rows, newRow] });
  };

  const handleMoveMatchupRow = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= fixturesScene.rows.length) return;
    const nextRows = [...fixturesScene.rows];
    const [moved] = nextRows.splice(index, 1);
    nextRows.splice(targetIndex, 0, moved);
    updateFixturesScene({ rows: nextRows });
  };

  const handleDeleteMatchupRow = (rowId: string) => {
    updateFixturesScene({
      rows: fixturesScene.rows.filter((r) => r.id !== rowId),
    });
  };

  const handleImportScheduleIntoMatchups = () => {
    const imported = convertScheduledFixturesToSceneRows(
      fixtures,
      teamMap,
      fixturesScene.defaultTimezone || 'BRT',
    );
    updateFixturesScene({ rows: imported });
  };

  const handleSeedTbdDefaults = () => {
    updateFixturesScene({
      rows: DEFAULT_FIXTURES_SCENE.rows.map((r, i) => ({
        ...r,
        id: `matchup-elim-${Date.now()}-${i + 1}`,
        timezone: fixturesScene.defaultTimezone || r.timezone || 'BRT',
      })),
    });
  };

  const navItems: ReadonlyArray<AdminSubNavItem<FixturesDeckId>> = [
    {
      id: 'schedule',
      label: ui.tournament.fixturesTabs.list,
      icon: Calendar,
      badge: fixtures.length,
      accent: 'amber',
    },
    {
      id: 'editor',
      label: editingFixtureId ? ui.tournament.fixturesTabs.edit : ui.tournament.fixturesTabs.add,
      icon: Plus,
      accent: 'cyan',
    },
    {
      id: 'matchups',
      label: ui.tournament.fixturesTabs.scene,
      icon: Layers,
      badge: fixturesScene.rows.length,
      accent: 'amber',
    },
  ];

  return (
    <main
      className={
        embedded
          ? 'stagex-admin-panel font-sans text-[#0F172A]'
          : 'stagex-admin-panel font-sans min-h-screen bg-[#F1F5F9] text-[#0F172A]'
      }
    >
      <AdminSubNav
        pageKey="fixtures"
        items={navItems}
        activeId={activeDeck}
        onChange={setActiveDeck}
        maxWidthClass={embedded ? 'max-w-[1520px]' : 'max-w-[1440px]'}
      />

      <div className={embedded ? 'pt-4 space-y-4' : 'max-w-[1440px] mx-auto px-6 py-4 space-y-4'}>
        {/* Compact Header */}
        <div className="pb-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide text-[#0F172A] uppercase">
              {ui.tournament.fixturesPageTitle}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Create and schedule matches here, then click <strong>Use for HUD</strong> to send a match live to the Match tab and broadcast HUD.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="font-mono-tabular text-xs text-[#475569] whitespace-nowrap">
              {fixtures.length} {ui.tournament.fixturesTabs.list}
            </span>
            {activeDeck !== 'editor' && (
              <button
                type="button"
                data-testid="fixtures-new-match-btn"
                onClick={() => {
                  setEditingFixtureId(null);
                  setActiveDeck('editor');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{ui.tournament.fixturesTabs.add}</span>
              </button>
            )}
          </div>
        </div>

        {/* Deck 1: Fixtures List */}
        {activeDeck === 'schedule' && (
          <section data-testid="fixtures-deck-schedule" className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[#0F172A]">{ui.tournament.scheduleTitle}</h2>
              <span className="text-xs font-mono-tabular text-[#475569]">
                Today&apos;s date: {getLocalDateKey()}
              </span>
            </div>

            {sortedFixtures.length === 0 ? (
              <div
                data-testid="fixtures-empty-state"
                className="py-12 px-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-center space-y-2"
              >
                <Calendar className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  No fixtures scheduled yet — click Add Fixture above to create your first match.
                </p>
                <p className="text-xs text-slate-500">
                  Fixtures scheduled for today automatically appear in the Starting Soon schedule sidebar.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {sortedFixtures.map((fixture) => {
                  const teamA =
                    fixture.teamAId === TBD_TEAM_ID
                      ? TBD_TEAM_META
                      : teamMap.get(fixture.teamAId) ?? NEUTRAL_TEAM_A;
                  const teamB =
                    fixture.teamBId === TBD_TEAM_ID
                      ? TBD_TEAM_META
                      : teamMap.get(fixture.teamBId) ?? NEUTRAL_TEAM_B;
                  const isActiveHud = activeFixtureId === fixture.id;
                  const datePart = fixture.scheduledAt.slice(0, 10);
                  const timePart = formatFixtureTimeHHMM(fixture.scheduledAt);

                  return (
                    <div
                      key={fixture.id}
                      data-testid={`fixture-row-${fixture.id}`}
                      className={`p-4 rounded-xl border transition-colors ${
                        isActiveHud
                          ? 'bg-emerald-50/80 border-emerald-300'
                          : 'bg-[#F8FAFC] border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        {/* Matchup + Metadata */}
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-bold uppercase ${getStatusBadgeStyle(
                                fixture.status,
                              )}`}
                            >
                              {fixture.status}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[#B45309] font-bold">
                              {fixture.seriesFormat}
                            </span>
                            {fixture.stageGroup && (
                              <span className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-[#0284C7] font-bold uppercase">
                                {fixture.stageGroup}
                              </span>
                            )}
                            <span className="text-slate-700 font-semibold">
                              {datePart} · {timePart}
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="text-[#0F172A] uppercase font-semibold">
                              {fixture.stageSubtitle}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 flex-wrap">
                            <div className="flex items-center gap-2">
                              <TeamLogo team={teamA} size={30} />
                              <span className="font-semibold text-base text-[#0F172A]">
                                {teamA.name}
                              </span>
                              <span className="font-mono-tabular text-xs text-[#475569]">
                                ({teamA.shortName})
                              </span>
                            </div>

                            {fixture.scoreA !== undefined && fixture.scoreB !== undefined ? (
                              <span className="px-2.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono-tabular text-sm font-bold text-[#0F172A] tabular-nums">
                                {fixture.scoreA} : {fixture.scoreB}
                              </span>
                            ) : (
                              <span className="font-display text-sm font-bold text-[#D97706] px-1">
                                VS
                              </span>
                            )}

                            <div className="flex items-center gap-2">
                              <TeamLogo team={teamB} size={30} />
                              <span className="font-semibold text-base text-[#0F172A]">
                                {teamB.name}
                              </span>
                              <span className="font-mono-tabular text-xs text-[#475569]">
                                ({teamB.shortName})
                              </span>
                            </div>
                          </div>

                          {fixture.broadcastHeadline && (
                            <div className="text-xs text-[#475569]">
                              Headline:{' '}
                              <span className="text-[#0F172A] font-medium uppercase">
                                {fixture.broadcastHeadline}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-2 shrink-0">
                          {isActiveHud ? (
                            <div className="inline-flex items-center gap-1.5">
                              <span
                                data-testid={`fixture-on-hud-${fixture.id}`}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-100 border border-emerald-300 text-xs font-bold text-emerald-700 uppercase"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>ON HUD</span>
                              </span>
                              {onNavigate && (
                                <button
                                  type="button"
                                  data-testid={`fixture-open-match-${fixture.id}`}
                                  onClick={() => onNavigate('/match')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <span>Live Match</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-testid={`fixture-use-hud-${fixture.id}`}
                              onClick={() => activateFixtureForHud(fixture.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors whitespace-nowrap"
                            >
                              <Radio className="w-3.5 h-3.5" />
                              <span>Use for HUD</span>
                            </button>
                          )}

                          <button
                            type="button"
                            aria-label={`Edit fixture ${teamA.shortName} vs ${teamB.shortName}`}
                            onClick={() => handleEditFixture(fixture)}
                            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-[#0F172A] transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            aria-label={`Delete fixture ${teamA.shortName} vs ${teamB.shortName}`}
                            onClick={() => deleteFixture(fixture.id)}
                            className="p-2 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-700 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Deck 2: Pre-Setup Form */}
        {activeDeck === 'editor' && (
          <section data-testid="fixtures-deck-editor" className="max-w-3xl bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="text-lg font-semibold text-[#0F172A]">
              {editingFixtureId ? 'Edit Match Fixture' : 'Create Match Fixture'}
            </h2>

            <form onSubmit={handleSaveFixture} autoComplete="off" className="space-y-4">
              {formError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="fixture-team-a" className="block text-xs font-medium text-[#475569] mb-1">
                    Team A
                  </label>
                  <select
                    id="fixture-team-a"
                    value={teamAId}
                    onChange={(e) => setTeamAId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value={TBD_TEAM_ID}>TBD — TO BE DECIDED</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.shortName})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="fixture-team-b" className="block text-xs font-medium text-[#475569] mb-1">
                    Team B
                  </label>
                  <select
                    id="fixture-team-b"
                    value={teamBId}
                    onChange={(e) => setTeamBId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value={TBD_TEAM_ID}>TBD — TO BE DECIDED</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.shortName})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="fixture-datetime" className="block text-xs font-medium text-[#475569] mb-1">
                    Match Date &amp; Time
                  </label>
                  <input
                    id="fixture-datetime"
                    type="datetime-local"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#475569] mb-1">Series Format</span>
                  <div className="grid grid-cols-4 gap-1.5 p-1 bg-[#F8FAFC] border border-slate-300 rounded-lg">
                    {(['BO1', 'BO2', 'BO3', 'BO5'] as SeriesFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setSeriesFormat(fmt)}
                        className={`py-1.5 rounded-md text-xs font-bold transition-colors ${
                          seriesFormat === fmt
                            ? 'bg-[#D97706] text-white'
                            : 'text-slate-700 hover:text-[#0F172A]'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="fixture-stage-group" className="block text-xs font-medium text-[#475569] mb-1">
                    Stage / Group
                  </label>
                  <select
                    id="fixture-stage-group"
                    value={stageGroup}
                    onChange={(e) => setStageGroup(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {stageGroupOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="fixture-stage-subtitle" className="block text-xs font-medium text-[#475569] mb-1">
                    Match Title / Stage Subtitle
                  </label>
                  <DraftInput
                    id="fixture-stage-subtitle"
                    type="text"
                    placeholder="e.g. UPPER QUARTERFINAL"
                    value={stageSubtitle}
                    onValueChange={setStageSubtitle}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="fixture-headline" className="block text-xs font-medium text-[#475569] mb-1">
                  Broadcast Headline (for Starting Soon)
                </label>
                <DraftInput
                  id="fixture-headline"
                  type="text"
                  placeholder="e.g. TEAM A VS TEAM B"
                  value={broadcastHeadline}
                  onValueChange={setBroadcastHeadline}
                  className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="fixture-status" className="block text-xs font-medium text-[#475569] mb-1">
                    Status
                  </label>
                  <select
                    id="fixture-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as FixtureStatus)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value="SCHEDULED">SCHEDULED</option>
                    <option value="LIVE">LIVE</option>
                    <option value="COMPLETED">COMPLETED</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="fixture-score-a" className="block text-xs font-medium text-[#475569] mb-1">
                    Map Score A
                  </label>
                  <input
                    id="fixture-score-a"
                    type="number"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    min={0}
                    placeholder="0"
                    value={scoreA}
                    onChange={(e) => setScoreA(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="fixture-score-b" className="block text-xs font-medium text-[#475569] mb-1">
                    Map Score B
                  </label>
                  <input
                    id="fixture-score-b"
                    type="number"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    min={0}
                    placeholder="0"
                    value={scoreB}
                    onChange={(e) => setScoreB(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="fixture-rounds-a" className="block text-xs font-medium text-[#475569] mb-1">
                    Total Rounds Won A (Standings +/-)
                  </label>
                  <input
                    id="fixture-rounds-a"
                    type="number"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    min={0}
                    placeholder="Optional (e.g. 26)"
                    value={roundsA}
                    onChange={(e) => setRoundsA(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label htmlFor="fixture-rounds-b" className="block text-xs font-medium text-[#475569] mb-1">
                    Total Rounds Won B (Standings +/-)
                  </label>
                  <input
                    id="fixture-rounds-b"
                    type="number"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    min={0}
                    placeholder="Optional (e.g. 19)"
                    value={roundsB}
                    onChange={(e) => setRoundsB(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{editingFixtureId ? 'Save Fixture Changes' : '+ Add Fixture'}</span>
                </button>
                {editingFixtureId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] transition-colors"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>
        )}

        {/* Deck 3: Broadcast Matchups Scene (MATCHUPS) Editor */}
        {activeDeck === 'matchups' && (
          <section data-testid="fixtures-deck-matchups" className="space-y-5">
            {/* Header Labels & Live Cut Controls */}
            <div className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-[#0F172A]">
                    Broadcast Matchups Scene Labels (MATCHUPS)
                  </h2>
                  <p className="text-xs text-[#475569]">
                    Left-rail title, yellow stream subtitle badge, stage heading, and default timezone synced live to /hud.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="matchups-push-live-btn"
                  onClick={() => setActiveScene('FIXTURES')}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                    activeScene === 'FIXTURES'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#0284C7] hover:bg-[#0369A1] text-white'
                  }`}
                >
                  <Tv className="w-4 h-4" />
                  <span>
                    {activeScene === 'FIXTURES' ? 'Live on Broadcast HUD' : 'Push Matchups Scene Live'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="matchups-stream-subtitle"
                    className="block text-xs font-medium text-[#475569] mb-1"
                  >
                    Stream Subtitle (Yellow Badge)
                  </label>
                  <DraftInput
                    id="matchups-stream-subtitle"
                    data-testid="matchups-stream-subtitle-input"
                    type="text"
                    placeholder="A STREAM"
                    value={fixturesScene.streamSubtitle}
                    onValueChange={(val) => updateFixturesScene({ streamSubtitle: val })}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-semibold uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="matchups-scene-title"
                    className="block text-xs font-medium text-[#475569] mb-1"
                  >
                    Left-Rail Scene Title
                  </label>
                  <DraftInput
                    id="matchups-scene-title"
                    data-testid="matchups-scene-title-input"
                    type="text"
                    placeholder="MATCHUPS"
                    value={fixturesScene.sceneTitle}
                    onValueChange={(val) => updateFixturesScene({ sceneTitle: val })}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-semibold uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="matchups-stage-heading"
                    className="block text-xs font-medium text-[#475569] mb-1"
                  >
                    Stage Heading (Top Center)
                  </label>
                  <DraftInput
                    id="matchups-stage-heading"
                    data-testid="matchups-stage-heading-input"
                    type="text"
                    placeholder="GROUP STAGE"
                    value={fixturesScene.stageHeading}
                    onValueChange={(val) => updateFixturesScene({ stageHeading: val })}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-semibold uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="matchups-default-timezone"
                    className="block text-xs font-medium text-[#475569] mb-1"
                  >
                    Default Timezone Label
                  </label>
                  <DraftInput
                    id="matchups-default-timezone"
                    data-testid="matchups-default-timezone-input"
                    type="text"
                    placeholder="BRT"
                    value={fixturesScene.defaultTimezone}
                    onValueChange={(val) => updateFixturesScene({ defaultTimezone: val })}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular font-semibold uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>
            </div>

            {/* Matchup Rows Editor */}
            <div className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[#0F172A]">
                    Matchup Rows ({fixturesScene.rows.length} configured · top 6 shown on HUD)
                  </h3>
                  <p className="text-xs text-[#475569]">
                    Choose any registered team or the permanent TBD — TO BE DECIDED preset (solid #000000 black tile).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="matchups-add-row-btn"
                    onClick={() => handleAddMatchupRow(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Matchup</span>
                  </button>

                  <button
                    type="button"
                    data-testid="matchups-add-tbd-row-btn"
                    onClick={() => handleAddMatchupRow(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ TBD Elimination</span>
                  </button>

                  {fixtures.length > 0 && (
                    <button
                      type="button"
                      data-testid="matchups-import-fixtures-btn"
                      onClick={handleImportScheduleIntoMatchups}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[#0284C7] text-xs font-bold transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Import Schedule ({fixtures.length})</span>
                    </button>
                  )}

                  {fixturesScene.rows.length === 0 && (
                    <button
                      type="button"
                      data-testid="matchups-seed-tbd-btn"
                      onClick={handleSeedTbdDefaults}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0F172A] text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <span>Seed Default TBD Rows</span>
                    </button>
                  )}
                </div>
              </div>

              {fixturesScene.rows.length === 0 ? (
                <div className="py-10 px-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-700">
                    No matchup rows configured for the broadcast scene.
                  </p>
                  <p className="text-xs text-slate-500">
                    Click &ldquo;Add Matchup&rdquo;, &ldquo;+ TBD Elimination&rdquo;, or import from Scheduled Fixtures above.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {fixturesScene.rows.map((row, index) => {
                    const leftDisplay = resolveFixtureSceneSideDisplay({
                      teamId: row.teamAId,
                      teamName: row.teamAName,
                      explicitLogoUrl: row.teamALogoUrl,
                      teamById: teamMap,
                      fallbackAccentHex: '#0086F8',
                    });
                    const rightDisplay = resolveFixtureSceneSideDisplay({
                      teamId: row.teamBId,
                      teamName: row.teamBName,
                      explicitLogoUrl: row.teamBLogoUrl,
                      teamById: teamMap,
                      fallbackAccentHex: '#BF8008',
                    });

                    const selectValueA = isTbdTeamSelection(row.teamAId, row.teamAName)
                      ? TBD_TEAM_ID
                      : row.teamAId && teamMap.has(row.teamAId)
                      ? row.teamAId
                      : '';
                    const selectValueB = isTbdTeamSelection(row.teamBId, row.teamBName)
                      ? TBD_TEAM_ID
                      : row.teamBId && teamMap.has(row.teamBId)
                      ? row.teamBId
                      : '';

                    return (
                      <div
                        key={row.id}
                        data-testid={`matchup-scene-row-${index}`}
                        className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <span className="px-2 py-0.5 rounded bg-slate-200 font-mono-tabular text-xs font-bold text-[#0F172A]">
                              #{index + 1}
                            </span>

                            {/* Live mini-tile preview strip */}
                            <div className="flex items-center gap-1.5">
                              <div
                                style={{ backgroundColor: leftDisplay.tileBgColor }}
                                className="w-7 h-7 flex items-center justify-center p-1"
                              >
                                {leftDisplay.isTbd ? (
                                  <span className="text-[9px] font-bold text-white">TBD</span>
                                ) : leftDisplay.teamMeta ? (
                                  <TeamLogo team={leftDisplay.teamMeta} size={18} fill />
                                ) : null}
                              </div>
                              <span className="px-1.5 py-0.5 bg-[#FFEE00] text-[#05070B] text-[11px] font-bold font-mono-tabular">
                                {row.scheduledTime || '--:--'}
                              </span>
                              <div
                                style={{ backgroundColor: rightDisplay.tileBgColor }}
                                className="w-7 h-7 flex items-center justify-center p-1"
                              >
                                {rightDisplay.isTbd ? (
                                  <span className="text-[9px] font-bold text-white">TBD</span>
                                ) : rightDisplay.teamMeta ? (
                                  <TeamLogo team={rightDisplay.teamMeta} size={18} fill />
                                ) : null}
                              </div>
                            </div>

                            {index >= 6 && (
                              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                Hidden on HUD (max 6 visible)
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Move matchup row ${index + 1} up`}
                              disabled={index === 0}
                              onClick={() => handleMoveMatchupRow(index, -1)}
                              className="p-1.5 rounded bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move matchup row ${index + 1} down`}
                              disabled={index === fixturesScene.rows.length - 1}
                              onClick={() => handleMoveMatchupRow(index, 1)}
                              className="p-1.5 rounded bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete matchup row ${index + 1}`}
                              data-testid={`matchup-row-${index}-delete`}
                              onClick={() => handleDeleteMatchupRow(row.id)}
                              className="p-1.5 rounded bg-white border border-slate-200 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                          {/* Team A Picker + Display Name */}
                          <div className="md:col-span-4 space-y-1.5">
                            <label className="block text-[11px] font-semibold text-[#475569] uppercase">
                              Team A (Left)
                            </label>
                            <select
                              data-testid={`matchup-row-${index}-team-a-select`}
                              value={selectValueA}
                              onChange={(e) =>
                                handleSelectMatchupSideTeam(row.id, 'A', e.target.value)
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                            >
                              <option value={TBD_TEAM_ID}>TBD — TO BE DECIDED</option>
                              {!selectValueA && row.teamAName && (
                                <option value="">Custom: {row.teamAName}</option>
                              )}
                              {teams.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({t.shortName})
                                </option>
                              ))}
                            </select>
                            <DraftInput
                              type="text"
                              data-testid={`matchup-row-${index}-team-a-name`}
                              placeholder="TO BE DECIDED"
                              value={row.teamAName}
                              onValueChange={(val) =>
                                handleUpdateMatchupRow(row.id, { teamAName: val })
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                            />
                          </div>

                          {/* Center Time, TZ & Status */}
                          <div className="md:col-span-4 grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-semibold text-[#475569] uppercase mb-1">
                                Time (HH:MM)
                              </label>
                              <DraftInput
                                type="text"
                                data-testid={`matchup-row-${index}-time-input`}
                                placeholder="11:00"
                                value={row.scheduledTime}
                                onValueChange={(val) =>
                                  handleUpdateMatchupRow(row.id, { scheduledTime: val })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono-tabular font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#475569] uppercase mb-1">
                                Timezone
                              </label>
                              <DraftInput
                                type="text"
                                data-testid={`matchup-row-${index}-timezone-input`}
                                placeholder={fixturesScene.defaultTimezone || 'BRT'}
                                value={row.timezone ?? ''}
                                onValueChange={(val) =>
                                  handleUpdateMatchupRow(row.id, { timezone: val })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono-tabular uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                              />
                            </div>
                            <div className="col-span-2 flex items-center gap-2">
                              <select
                                aria-label={`Matchup row ${index + 1} status`}
                                value={row.status ?? 'SCHEDULED'}
                                onChange={(e) =>
                                  handleUpdateMatchupRow(row.id, {
                                    status: e.target.value as FixtureStatus,
                                  })
                                }
                                className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                              >
                                <option value="SCHEDULED">SCHEDULED (Show Time)</option>
                                <option value="LIVE">LIVE</option>
                                <option value="COMPLETED">COMPLETED (Score if set)</option>
                              </select>

                              {(row.status === 'LIVE' || row.status === 'COMPLETED') && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <input
                                    type="number"
                                    min={0}
                                    placeholder="A"
                                    aria-label="Score A"
                                    value={row.scoreA ?? ''}
                                    onChange={(e) =>
                                      handleUpdateMatchupRow(row.id, {
                                        scoreA:
                                          e.target.value === ''
                                            ? undefined
                                            : Math.max(0, Number(e.target.value)),
                                      })
                                    }
                                    className="w-12 px-1.5 py-1.5 bg-white border border-slate-300 rounded text-xs font-mono-tabular text-center"
                                  />
                                  <span className="text-xs font-bold text-slate-400">:</span>
                                  <input
                                    type="number"
                                    min={0}
                                    placeholder="B"
                                    aria-label="Score B"
                                    value={row.scoreB ?? ''}
                                    onChange={(e) =>
                                      handleUpdateMatchupRow(row.id, {
                                        scoreB:
                                          e.target.value === ''
                                            ? undefined
                                            : Math.max(0, Number(e.target.value)),
                                      })
                                    }
                                    className="w-12 px-1.5 py-1.5 bg-white border border-slate-300 rounded text-xs font-mono-tabular text-center"
                                  />
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Team B Picker + Display Name */}
                          <div className="md:col-span-4 space-y-1.5">
                            <label className="block text-[11px] font-semibold text-[#475569] uppercase">
                              Team B (Right)
                            </label>
                            <select
                              data-testid={`matchup-row-${index}-team-b-select`}
                              value={selectValueB}
                              onChange={(e) =>
                                handleSelectMatchupSideTeam(row.id, 'B', e.target.value)
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                            >
                              <option value={TBD_TEAM_ID}>TBD — TO BE DECIDED</option>
                              {!selectValueB && row.teamBName && (
                                <option value="">Custom: {row.teamBName}</option>
                              )}
                              {teams.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({t.shortName})
                                </option>
                              ))}
                            </select>
                            <DraftInput
                              type="text"
                              data-testid={`matchup-row-${index}-team-b-name`}
                              placeholder="TO BE DECIDED"
                              value={row.teamBName}
                              onValueChange={(val) =>
                                handleUpdateMatchupRow(row.id, { teamBName: val })
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
