import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  FixtureItem,
  MatchConfig,
  MatchHistoryDatabase,
  MusicTrack,
  PlayerMetadata,
  RawCs2GsiPayload,
  TeamMetadata,
  TournamentBranding,
  TournamentGroup,
  VetoStep,
} from '../types/stagex';
import {
  createInitialLiveTelemetry,
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_FIXTURES,
  DEFAULT_FIXTURES_SCENE,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_PLAYERS,
  normalizeMusicCategories,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TEAMS,
  DEFAULT_TOURNAMENT,
  DEFAULT_VETO_STEPS,
  sanitizeCoachSteamIds,
  sanitizeFixturesSceneConfig,
  sanitizeOverlayFlags,
  TBD_TEAM_DISPLAY_NAME,
  TBD_TEAM_ID,
  toggleCoachSteamId,
} from './defaultData';
import {
  advanceLiveLedgerFromTelemetry,
  applyTeamUpsert,
  buildExportTournamentDb,
  buildGslGroupBrackets,
  buildGsiDebugEntry,
  buildPlayerFromGsiTelemetry,
  buildPlayoffBracket,
  clampHostTimescale,
  normalizeHexColor,
  parseTimescaleFromConsoleLine,
  resolveMapWinPipColor,
  stepMapEndSeriesTracker,
  syncActiveFixtureWithSeriesScores,
  syncVetoStepsWithLiveGsi,
  computeBombProgress,
  computeDisplayRoundNumber,
  computeFlashOpacity,
  computeGroupStandings,
  computeGsiConnectionStatus,
  computeHudComponentAnchorPlacement,
  computeHudViewportScale,
  computeLiveKastPercent,
  computeLivePlayerRating,
  computeMaxWidthScaleX,
  computeSxRating2Breakdown,
  computeTeamH2HStats,
  computeVetoScrollOverflow,
  convertScheduledFixturesToSceneRows,
  countImportedDbSummary,
  createInitialAutoSideSwapTracker,
  createInitialMapEndSeriesTracker,
  createLedgerSeedFromLive,
  createRoundRegressionGuardState,
  evaluateGsiRoundProgression,
  DEFAULT_SPONSOR_ROTATION_MS,
  FREEZETIME_ECONOMY_WINDOW_SEC,
  FREEZETIME_HANDOFF_GAP_SEC,
  FREEZETIME_IMPACT_DURATION_MS,
  FREEZETIME_OPENING_WING_DELAY_MS,
  FREEZETIME_ROTATION_PANELS,
  FREEZETIME_STRAIGHT_ECONOMY_CHANCE,
  LIVE_OPENING_WING_HOLD_MS,
  MAX_SPONSOR_ROTATION_MS,
  MIN_SPONSOR_ROTATION_MS,
  pickFreezetimeOpeningPanel,
  resolveFreezetimeSubPanelPhase,
  selectFreezetimeRotationPanel,
  deriveDefaultTeamShortName,
  detectGsiGameVersion,
  evaluateAutoDirector,
  evaluateAutoSideSwap,
  evaluateFreezetimeAutoStingerTrigger,
  evaluatePistolRoundStingerTrigger,
  filterSameDayFixtures,
  formatBombSeconds,
  formatCountdown,
  formatDbImportSummaryToast,
  formatFixtureTimeHHMM,
  formatGsiStatusLabel,
  formatObserverHotkey,
  formatRadarHeaderLabel,
  getContrastTextColor,
  getDayRecapFixtures,
  getLocalDateKey,
  getSeriesWinsNeeded,
  getStingerLeadInSeconds,
  getVetoScoreTone,
  getWingCalloutSlideEasing,
  resolveCanonicalCompletedRounds,
  resolveScoreboardOvertimeInfo,
  WING_CALLOUT_SLIDE_IN_EASING,
  WING_CALLOUT_SLIDE_OUT_EASING,
  GSI_ACTIVE_WINDOW_MS,
  hydratePlayersAndTeams,
  inferGameSourceFromNetconLine,
  isBenignExternalExtensionError,
  isCustomStingerGifUrl,
  isHalfSwitchBoundaryRound,
  isPistolRoundFreezetime,
  isScoreboardExpanded,
  isScoreboardMatchPausedState,
  isTwoZoneEslScene,
  isValidGsiPayload,
  mergeIncomingBranding,
  normalizeAiTournamentBlueprint,
  normalizeImportedTournamentDb,
  normalizeObserverSlot,
  normalizeSponsorRotationIntervalMs,
  normalizeStingerCutPointMs,
  parseGsiBoolean,
  parseImportedTournamentDb,
  parseRawGsiPayload,
  purgeLegacySeedEntries,
  reorderVetoSteps,
  isStageChampionshipMatch,
  isTeamOnMapPoint,
  resolveDefaultTeamForLivePlayer,
  resolveDisplayedHudScene,
  resolveGsiRoundSyncPolicy,
  resolveEffectiveBrollPlaylist,
  resolveEffectiveHlaeGame,
  resolveEffectiveSponsorLogos,
  resolveExpectedUnassignedTeamASide,
  resolveFixtureSceneSideDisplay,
  resolveFixtureSceneTimeLabel,
  resolveMapScreenshotGameVersion,
  BUILT_IN_CSGO_MAP_SCREENSHOTS,
  computeLiveGsiBombRemaining,
  resolveBombTotalSeconds,
  resolveMatchPointCallout,
  resolveRoundWinWingState,
  resolveScoreboardWingFadeTransitions,
  resolveSceneWipeTransitionMode,
  resolveTeamShortName,
  resolveVerticalRailTransitionKind,
  resolveWinnerModeForGameOver,
  sanitizeAccentHex,
  sanitizeBroadcastScene,
  sanitizeSponsorLogos,
  selectMapMvp,
  selectNextMusicTrack,
  shouldTriggerIntroStinger,
  SPONSOR_FADE_DURATION_MS,
  validateBrollVideoUrl,
  WING_TEXT_FADE_IN_DELAY_MS,
  WING_TEXT_FADE_IN_MS,
  WING_TEXT_FADE_OUT_MS,
} from './stagexLogic';
import { getVpkIconUrl, resolveVpkIconFilename, selectHolsteredSecondaryWeapon } from './vpkIcons';
import {
  advanceRoundDamageTracker,
  buildNormalizedHudState,
  createInitialRoundDamageTracker,
} from './gsiDataHandler';

const TEST_TEAMS: TeamMetadata[] = [
  { id: 'team-alpha', name: 'Alpha Squad', shortName: 'ALP', logoUrl: '', primaryColor: '#38BDF8', country: 'EU' },
  { id: 'team-beta', name: 'Beta Five', shortName: 'BET', logoUrl: '', primaryColor: '#F59E0B', country: 'NO' },
  { id: 'team-gamma', name: 'Apex Vipers', shortName: 'APX', logoUrl: '', primaryColor: '#10B981', country: 'DK' },
  { id: 'team-delta', name: 'Iron Legion', shortName: 'IRL', logoUrl: '', primaryColor: '#F43F5E', country: 'DE' },
];

const TEST_PLAYERS: PlayerMetadata[] = [
  {
    steamId64: '76561198000000001',
    alias: 'PlayerAlpha',
    realName: 'Alex Lindqvist',
    teamId: 'team-alpha',
    country: 'SE',
    role: 'IGL',
  },
  {
    steamId64: '76561198000000006',
    alias: 'sable',
    realName: 'Henrik Solberg',
    teamId: 'team-beta',
    country: 'NO',
    role: 'AWPer',
  },
];

const TEST_MATCH_CONFIG: MatchConfig = {
  teamAId: 'team-alpha',
  teamBId: 'team-beta',
  teamASide: 'CT',
  seriesFormat: 'BO3',
  teamASeriesScore: 1,
  teamBSeriesScore: 0,
  currentMapName: 'de_mirage',
  vetoSteps: [],
};

test('getSeriesWinsNeeded returns exact series thresholds', () => {
  assert.equal(getSeriesWinsNeeded('BO1'), 1);
  assert.equal(getSeriesWinsNeeded('BO2'), 2);
  assert.equal(getSeriesWinsNeeded('BO3'), 2);
  assert.equal(getSeriesWinsNeeded('BO5'), 3);
});

test('formatCountdown and formatBombSeconds format tabular time strings cleanly', () => {
  assert.equal(formatCountdown(115), '01:55');
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatBombSeconds(39.94), '39.9');
  assert.equal(formatBombSeconds(-2), '0.0');
});

test('computeBombProgress calculates remaining seconds and percentage accurately', () => {
  const plantedAt = 100_000;
  const { remainingSec, progressPct } = computeBombProgress(plantedAt, 110_000, 40);
  assert.equal(remainingSec, 30);
  assert.equal(progressPct, 75);
});

test('hydratePlayersAndTeams merges SteamID64 metadata and respects Team A/B side swap', () => {
  const baseLive = createInitialLiveTelemetry('de_mirage');
  const live = {
    ...baseLive,
    map: { ...baseLive.map, ctScore: 9, tScore: 6 },
    players: [
      {
        steamId64: '76561198000000001',
        name: 'steam_alpha',
        teamSide: 'CT' as const,
        hp: 100,
        armor: 100,
        helmet: true,
        money: 4500,
        kills: 15,
        deaths: 8,
        assists: 3,
        adr: 92,
        hsPercent: 55,
        activeWeapon: 'weapon_m4a1_silencer',
        weapons: ['weapon_m4a1_silencer'],
        utility: ['flash' as const],
        hasDefuseKit: true,
        hasBomb: false,
        ammoClip: 20,
        ammoReserve: 40,
        isAlive: true,
        observerSlot: 1,
      },
      {
        steamId64: '76561198000000006',
        name: 'steam_sable',
        teamSide: 'T' as const,
        hp: 80,
        armor: 100,
        helmet: true,
        money: 3200,
        kills: 12,
        deaths: 10,
        assists: 2,
        adr: 78,
        hsPercent: 40,
        activeWeapon: 'weapon_awp',
        weapons: ['weapon_awp'],
        utility: ['smoke' as const],
        hasDefuseKit: false,
        hasBomb: true,
        ammoClip: 5,
        ammoReserve: 25,
        isAlive: true,
        observerSlot: 6,
      },
    ],
  };

  const result = hydratePlayersAndTeams(live, TEST_TEAMS, TEST_PLAYERS, {
    ...TEST_MATCH_CONFIG,
    teamASide: 'T',
  });

  assert.equal(result.hydratedTeamA.side, 'T');
  assert.equal(result.hydratedTeamB.side, 'CT');
  assert.equal(result.hydratedTeamA.roundScore, 6);
  assert.equal(result.hydratedTeamB.roundScore, 9);
  assert.equal(result.hydratedTeamA.players[0].alias, 'sable');
  assert.equal(result.hydratedTeamB.players[0].alias, 'PlayerAlpha');
});

test('hydratePlayersAndTeams falls back gracefully to neutral TEAM A / TEAM B when 0 teams exist', () => {
  const live = createInitialLiveTelemetry('de_mirage');
  const result = hydratePlayersAndTeams(live, [], [], {
    ...TEST_MATCH_CONFIG,
    teamAId: '',
    teamBId: '',
  });
  assert.equal(result.hydratedTeamA.meta.name, 'TEAM A');
  assert.equal(result.hydratedTeamB.meta.name, 'TEAM B');
});

test('parseRawGsiPayload preserves fractional phaseEndsInSec and captures phaseCountdownType', () => {
  const prev = createInitialLiveTelemetry('de_mirage');
  const raw: RawCs2GsiPayload = {
    map: { name: 'de_inferno', phase: 'live', round: 0, team_ct: { score: 0 }, team_t: { score: 0 } },
    round: { phase: 'freezetime' },
    phase_countdowns: { phase: 'freezetime', phase_ends_in: '13.4' },
  };
  const next = parseRawGsiPayload(raw, prev, 100_000);
  assert.equal(next.round.phaseEndsInSec, 13.4);
  assert.equal(next.round.phaseCountdownType, 'freezetime');
});

test('evaluateAutoDirector prioritizes FINAL_MAP_SCORE over POST_MATCH_MVP on gameover when enabled', () => {
  const next = evaluateAutoDirector(
    'IN_GAME_HUD',
    { mapPhase: 'live', roundPhase: 'live' },
    { mapPhase: 'gameover', roundPhase: 'over' },
    { ...DEFAULT_AUTO_DIRECTOR, autoSwitchMvpOnGameOver: true, autoSwitchWinnerOnGameOver: true },
  );
  assert.equal(next, 'FINAL_MAP_SCORE');
});

test('sanitizeBroadcastScene migrates removed scenes and isTwoZoneEslScene excludes HUD/Veto/Break', () => {
  assert.equal(sanitizeBroadcastScene('WINNER_SCENE'), 'FINAL_MAP_SCORE');
  assert.equal(sanitizeBroadcastScene('DAY_RECAP'), 'THANKS_FOR_WATCHING');
  assert.equal(sanitizeBroadcastScene('TEAM_H2H'), 'MATCHUP_VS');
  assert.equal(sanitizeBroadcastScene('THANKS_FOR_WATCHING'), 'THANKS_FOR_WATCHING');

  assert.equal(isTwoZoneEslScene('IN_GAME_HUD'), false);
  assert.equal(isTwoZoneEslScene('STARTING_SOON'), false);
  assert.equal(isTwoZoneEslScene('MAP_VETO'), false);

  assert.equal(isTwoZoneEslScene('MATCHUP_VS'), true);
  assert.equal(isTwoZoneEslScene('TOURNAMENT_INFO'), true);
  assert.equal(isTwoZoneEslScene('HALFTIME_SCORE'), true);
  assert.equal(isTwoZoneEslScene('FINAL_MAP_SCORE'), true);
  assert.equal(isTwoZoneEslScene('POST_MATCH_MVP'), true);
  assert.equal(isTwoZoneEslScene('MATCH_SUMMARY'), true);
  assert.equal(isTwoZoneEslScene('STANDINGS_BRACKET'), true);
  assert.equal(isTwoZoneEslScene('PLAYER_STATS'), true);
  assert.equal(isTwoZoneEslScene('TEAM_STATS'), true);
  assert.equal(isTwoZoneEslScene('PLAYER_COMPARISON'), true);
  assert.equal(isTwoZoneEslScene('MAP_COMPARISON'), true);
  assert.equal(sanitizeBroadcastScene('PLAYER_SPOTLIGHT'), 'PLAYER_STATS');
  assert.equal(sanitizeBroadcastScene('TEAM_COMPARISON'), 'MAP_COMPARISON');
  assert.equal(sanitizeBroadcastScene('MAP_OVERVIEW'), 'MAP_COMPARISON');
  assert.equal(isTwoZoneEslScene('THANKS_FOR_WATCHING'), true);
});

test('selectMapMvp selects highest-impact player', () => {
  const live = createInitialLiveTelemetry('de_mirage');
  const hydrated = hydratePlayersAndTeams(
    {
      ...live,
      players: [
        {
          steamId64: 'p1',
          name: 'p1',
          teamSide: 'CT',
          hp: 100,
          armor: 100,
          helmet: true,
          money: 3000,
          kills: 10,
          deaths: 12,
          assists: 1,
          adr: 60,
          hsPercent: 40,
          activeWeapon: 'weapon_ak47',
          weapons: [],
          utility: [],
          hasDefuseKit: false,
          hasBomb: false,
          ammoClip: 30,
          ammoReserve: 90,
          isAlive: true,
          observerSlot: 1,
        },
        {
          steamId64: 'p2',
          name: 'p2',
          teamSide: 'T',
          hp: 100,
          armor: 100,
          helmet: true,
          money: 5000,
          kills: 28,
          deaths: 9,
          assists: 6,
          adr: 112,
          hsPercent: 61,
          activeWeapon: 'weapon_awp',
          weapons: [],
          utility: [],
          hasDefuseKit: false,
          hasBomb: false,
          ammoClip: 5,
          ammoReserve: 25,
          isAlive: true,
          observerSlot: 6,
        },
      ],
    },
    TEST_TEAMS,
    [],
    TEST_MATCH_CONFIG,
  );
  const mvp = selectMapMvp([...hydrated.hydratedTeamA.players, ...hydrated.hydratedTeamB.players]);
  assert.equal(mvp?.steamId64, 'p2');
});

test('reorderVetoSteps and VPK icons work reliably', () => {
  assert.deepEqual(reorderVetoSteps(['a', 'b', 'c'], 1, 'UP'), ['b', 'a', 'c']);
  assert.equal(resolveVpkIconFilename('weapon_incgrenade'), 'incendiarygrenade');
  assert.equal(getVpkIconUrl('weapon_cz75a'), '/icons/cz75auto.svg');
  assert.equal(selectHolsteredSecondaryWeapon(['weapon_ak47', 'weapon_deagle'], 'weapon_ak47'), 'weapon_deagle');
});

test('computeGroupStandings calculates MP, W, L, Round Diff +/-, and Pts with tiebreakers', () => {
  const group: TournamentGroup = {
    id: 'grp-a',
    name: 'Group A',
    teamIds: ['team-alpha', 'team-beta', 'team-gamma'],
    advanceCount: 2,
  };
  const fixtures: FixtureItem[] = [
    {
      id: 'f1',
      teamAId: 'team-alpha',
      teamBId: 'team-beta',
      scheduledAt: '2026-11-13T12:00',
      seriesFormat: 'BO1',
      stageSubtitle: 'Group A Round 1',
      stageGroup: 'Group A',
      broadcastHeadline: '',
      status: 'COMPLETED',
      scoreA: 13,
      scoreB: 7,
    },
    {
      id: 'f2',
      teamAId: 'team-gamma',
      teamBId: 'team-beta',
      scheduledAt: '2026-11-13T14:00',
      seriesFormat: 'BO1',
      stageSubtitle: 'Group A Round 2',
      stageGroup: 'Group A',
      broadcastHeadline: '',
      status: 'COMPLETED',
      scoreA: 13,
      scoreB: 10,
    },
  ];
  const standings = computeGroupStandings(group, TEST_TEAMS, fixtures);
  assert.equal(standings.length, 3);
  assert.equal(standings[0].team.shortName, 'ALP');
  assert.equal(standings[0].points, 3);
  assert.equal(standings[0].roundDiff, 6);
  assert.equal(standings[0].advances, true);
  assert.equal(standings[1].team.shortName, 'APX');
  assert.equal(standings[1].points, 3);
  assert.equal(standings[1].roundDiff, 3);
  assert.equal(standings[1].advances, true);
  assert.equal(standings[2].team.shortName, 'BET');
  assert.equal(standings[2].played, 2);
  assert.equal(standings[2].losses, 2);
  assert.equal(standings[2].advances, false);
});

test('buildPlayoffBracket advances completed Quarterfinal winners into Semifinals and highlights active match', () => {
  const fixtures: FixtureItem[] = [
    {
      id: 'qf-1',
      teamAId: 'team-alpha',
      teamBId: 'team-beta',
      scheduledAt: '2026-11-14T12:00',
      seriesFormat: 'BO3',
      stageSubtitle: 'Quarterfinal 1',
      stageGroup: 'Quarterfinal',
      broadcastHeadline: '',
      status: 'COMPLETED',
      scoreA: 2,
      scoreB: 0,
    },
    {
      id: 'qf-2',
      teamAId: 'team-gamma',
      teamBId: 'team-delta',
      scheduledAt: '2026-11-14T15:00',
      seriesFormat: 'BO3',
      stageSubtitle: 'Quarterfinal 2',
      stageGroup: 'Quarterfinal',
      broadcastHeadline: '',
      status: 'LIVE',
      scoreA: 1,
      scoreB: 1,
    },
  ];
  const bracket = buildPlayoffBracket(fixtures, TEST_TEAMS, 'qf-2', TEST_MATCH_CONFIG);
  assert.equal(bracket.quarterfinals[1].isOnHud, true);
  assert.equal(bracket.semifinals[0].teamA?.shortName, 'ALP');
  assert.equal(bracket.semifinals[0].teamB, null);
});

test('computeTeamH2HStats computes tournament record and group rank', () => {
  const group: TournamentGroup = {
    id: 'grp-a',
    name: 'Group A',
    teamIds: ['team-alpha', 'team-beta'],
    advanceCount: 1,
  };
  const fixtures: FixtureItem[] = [
    {
      id: 'f1',
      teamAId: 'team-alpha',
      teamBId: 'team-beta',
      scheduledAt: '2026-11-13T12:00',
      seriesFormat: 'BO3',
      stageSubtitle: 'Group A',
      stageGroup: 'Group A',
      broadcastHeadline: '',
      status: 'COMPLETED',
      scoreA: 2,
      scoreB: 1,
      roundsA: 34,
      roundsB: 28,
    },
  ];
  const summary = computeTeamH2HStats('team-alpha', TEST_TEAMS, fixtures, [group]);
  assert.equal(summary.wins, 1);
  assert.equal(summary.losses, 0);
  assert.equal(summary.roundDiff, 6);
  assert.equal(summary.groupRank, 1);
});

test('getDayRecapFixtures splits today completed results and upcoming schedule', () => {
  const ref = new Date(2026, 10, 13, 12, 0, 0);
  const today = getLocalDateKey(ref);
  const fixtures: FixtureItem[] = [
    {
      id: 'c1',
      teamAId: 'team-alpha',
      teamBId: 'team-beta',
      scheduledAt: `${today}T10:00`,
      seriesFormat: 'BO3',
      stageSubtitle: 'Group A',
      broadcastHeadline: '',
      status: 'COMPLETED',
      scoreA: 2,
      scoreB: 0,
    },
    {
      id: 'u1',
      teamAId: 'team-gamma',
      teamBId: 'team-delta',
      scheduledAt: '2026-11-14T15:00',
      seriesFormat: 'BO3',
      stageSubtitle: 'Semifinal',
      broadcastHeadline: '',
      status: 'SCHEDULED',
    },
  ];
  const recap = getDayRecapFixtures(fixtures, ref);
  assert.equal(recap.todayResults.length, 1);
  assert.equal(recap.upcomingSchedule.length, 1);
});

test('shouldTriggerIntroStinger fires at exact videoDuration + 5.0s threshold in Round 1 freezetime', () => {
  assert.equal(
    shouldTriggerIntroStinger({
      stingerAutoSync: true,
      stingerVideoUrl: 'https://example.com/intro.webm',
      stingerDurationSec: 8.5,
      roundNumber: 0,
      roundPhase: 'freezetime',
      phaseEndsInSec: 13.6,
      alreadyTriggeredForRound: false,
    }),
    false,
  );

  assert.equal(
    shouldTriggerIntroStinger({
      stingerAutoSync: true,
      stingerVideoUrl: 'https://example.com/intro.webm',
      stingerDurationSec: 8.5,
      roundNumber: 0,
      roundPhase: 'freezetime',
      phaseEndsInSec: 13.5,
      alreadyTriggeredForRound: false,
    }),
    true,
  );

  assert.equal(
    shouldTriggerIntroStinger({
      stingerAutoSync: true,
      stingerVideoUrl: 'https://example.com/intro.webm',
      stingerDurationSec: 8.5,
      roundNumber: 1,
      roundPhase: 'freezetime',
      phaseEndsInSec: 12.0,
      alreadyTriggeredForRound: false,
    }),
    false,
  );
});

test('selectNextMusicTrack handles sequential and shuffle cycling within category', () => {
  const tracks: MusicTrack[] = [
    { id: 't1', category: 'STREAM_WAIT', title: 'Wait 1', url: 'https://a/1.mp3' },
    { id: 't2', category: 'STREAM_WAIT', title: 'Wait 2', url: 'https://a/2.mp3' },
    { id: 't3', category: 'MATCH_START', title: 'Start 1', url: 'https://a/3.mp3' },
  ];
  assert.equal(selectNextMusicTrack(tracks, 'STREAM_WAIT', 't1', false)?.id, 't2');
  assert.equal(selectNextMusicTrack(tracks, 'STREAM_WAIT', 't2', false)?.id, 't1');
  assert.equal(selectNextMusicTrack(tracks, 'STREAM_WAIT', 't1', true, () => 0.1)?.id, 't2');
  assert.equal(selectNextMusicTrack(tracks, 'TACTICAL_TIMEOUT', null, false), null);
});

test('buildExportTournamentDb and parseImportedTournamentDb round-trip cleanly and strip blob URLs', () => {
  const exported = buildExportTournamentDb({
    tournament: {
      id: 't1',
      name: 'Winter Major',
      season: '2026',
      location: 'Stockholm',
      prizePool: '$500,000',
      format: 'GROUP_PLAYOFFS',
      advancementRuleText: 'Top 2 Advance',
      groups: [],
    },
    teams: TEST_TEAMS,
    players: TEST_PLAYERS,
    fixtures: [],
    activeFixtureId: null,
    matchConfig: TEST_MATCH_CONFIG,
    overlayFlags: {
      showRadar: true,
      showVetoBar: true,
      showLowerThird: false,
      lowerThirdHeadline: '',
      lowerThirdSubtext: '',
    },
    branding: {
      tournamentTitle: 'Winter Major',
      stageSubtitle: 'Finals',
      keyArtUrl: '',
      sponsorName: 'StageX',
      sponsorLogoUrl: '',
      sponsorLogos: [],
      sponsorRotationIntervalMs: 10000,
      brollCredit: '',
      brollVideoUrl: 'blob:http://localhost:3000/abc',
      brollFileName: 'local.mp4',
      brollPlaylist: [
        {
          id: 'b-blob',
          title: 'local.mp4',
          url: 'blob:http://localhost:3000/abc',
          fileName: 'local.mp4',
          sourceType: 'FILE',
        },
        {
          id: 'b-url',
          title: 'clip.mp4',
          url: 'https://cdn.example.com/clip.mp4',
          sourceType: 'URL',
        },
      ],
      brollActiveIndex: 0,
      brollTransparentCutout: false,
    },
    breakTimer: {
      durationSeconds: 300,
      pausedRemainingSeconds: 300,
      startedAtMs: null,
      isRunning: false,
      sceneMode: 'START',
      headline: 'WELCOME TO STAGEX CHAMPS',
      subtext: '',
      trackName: 'STAGEX ANTHEM',
      trackAuthor: 'STAGE SOUND',
      rotatingHeadlines: ['WELCOME TO STAGEX CHAMPS'],
      autoRotateHeadlines: true,
      headlineCycleSeconds: 6,
      tickerItems: [],
      showTicker: true,
      showTodayFixtures: true,
    },
    autoDirector: { ...DEFAULT_AUTO_DIRECTOR },
    activeScene: 'TOURNAMENT_INFO',
    sceneSettings: {
      ...DEFAULT_SCENE_SETTINGS,
      standingsViewMode: 'STANDINGS',
      spotlightSteamId64: '',
      spotlightWeaponKey: 'ak47',
      winnerMode: 'MAP_WINNER',
      winnerTeamOverride: 'AUTO',
      winnerCustomLabel: 'CHAMPIONS',
    },
    audioConfig: {
      tracks: [
        { id: 'm1', category: 'STREAM_WAIT', title: 'Local', url: 'blob:http://localhost:3000/track' },
        { id: 'm2', category: 'MATCH_START', title: 'Remote', url: 'https://cdn.example.com/start.mp3' },
      ],
      activeCategory: 'STREAM_WAIT',
      currentTrackId: null,
      isPlaying: false,
      loop: true,
      shuffle: false,
      masterVolume: 0.8,
      fadeOutNonce: 0,
      autoPlayPhaseTracks: true,
      muteLocalPreview: true,
      autoPlayOnStartingSoon: true,
      autoPlayOnWinnerScene: true,
      autoPlayOnTimeout: true,
      stingerVideoUrl: 'blob:http://localhost:3000/stinger',
      stingerFileName: 'intro.webm',
      stingerDurationSec: 5,
      stingerCutPointMs: 0,
      stingerAutoSync: true,
      stingerHasAudio: false,
      stingerTriggerNonce: 0,
      pistolRoundAutoStinger: false,
      pistolRoundStingerMode: 'CUSTOM_STINGER',
      halftimeFormat: 'CS2_MR12',
    },
  });

  assert.equal(exported.branding.brollVideoUrl, 'https://cdn.example.com/clip.mp4');
  assert.equal(exported.branding.brollPlaylist.length, 1);
  assert.equal(exported.branding.brollPlaylist[0].id, 'b-url');
  assert.equal(exported.audioConfig.tracks.length, 1);
  assert.equal(exported.audioConfig.stingerVideoUrl, '');

  const parsed = parseImportedTournamentDb(JSON.stringify(exported));
  assert.equal(parsed.tournament.name, 'Winter Major');
  assert.equal(parsed.teams.length, 4);
  assert.equal(parsed.activeScene, 'TOURNAMENT_INFO');
});

test('Misc UI helpers remain accurate', () => {
  assert.equal(computeGsiConnectionStatus('DISCONNECTED', 1000, 1100), 'OFFLINE');
  assert.equal(computeGsiConnectionStatus('CONNECTED', null, 1100), 'IDLE');
  assert.equal(computeGsiConnectionStatus('CONNECTED', 1000, 3000), 'LIVE');
  assert.equal(formatObserverHotkey(0, 4, false), '0');
  assert.equal(computeVetoScrollOverflow(300, 360), 60);
  assert.equal(getContrastTextColor('#F8FAFC'), '#070a10');
  assert.equal(getVetoScoreTone({ action: 'PICK', teamId: 'team-alpha', scoreA: 13, scoreB: 9 }, 'team-alpha', 'team-beta'), 'WIN');
  assert.equal(filterSameDayFixtures([{ id: '1', teamAId: 'a', teamBId: 'b', scheduledAt: '2026-11-13T18:00', seriesFormat: 'BO3', stageSubtitle: 'S', broadcastHeadline: '', status: 'SCHEDULED' }], new Date(2026, 10, 13)).length, 1);
  assert.equal(formatFixtureTimeHHMM('2026-11-13T18:30'), '18:30');
});

test('resolveWinnerModeForGameOver resolves TOURNAMENT_WINNER, SERIES_WINNER, and MAP_WINNER accurately', () => {
  const grandFinalFixture: FixtureItem = {
    id: 'gf-1',
    teamAId: 'team-alpha',
    teamBId: 'team-beta',
    scheduledAt: '2026-11-15T20:00',
    seriesFormat: 'BO3',
    stageSubtitle: 'Grand Final Match',
    stageGroup: 'Grand Final',
    broadcastHeadline: '',
    status: 'LIVE',
  };

  const semifinalFixture: FixtureItem = {
    id: 'sf-1',
    teamAId: 'team-alpha',
    teamBId: 'team-beta',
    scheduledAt: '2026-11-15T16:00',
    seriesFormat: 'BO3',
    stageSubtitle: 'Semifinal 1',
    stageGroup: 'Semifinal',
    broadcastHeadline: '',
    status: 'LIVE',
  };

  // Grand final with series clinched (e.g. 2-1 in BO3)
  const gfWinnerMode = resolveWinnerModeForGameOver({
    activeFixture: grandFinalFixture,
    matchConfig: { ...TEST_MATCH_CONFIG, seriesFormat: 'BO3', teamASeriesScore: 2, teamBSeriesScore: 1 },
  });
  assert.equal(gfWinnerMode, 'TOURNAMENT_WINNER');

  // Semifinal with series clinched (e.g. 2-0 in BO3)
  const sfWinnerMode = resolveWinnerModeForGameOver({
    activeFixture: semifinalFixture,
    matchConfig: { ...TEST_MATCH_CONFIG, seriesFormat: 'BO3', teamASeriesScore: 2, teamBSeriesScore: 0 },
  });
  assert.equal(sfWinnerMode, 'SERIES_WINNER');

  // Any fixture where series is not yet clinched (e.g. 1-0 or 1-1 in BO3)
  const mapOnlyWinnerMode = resolveWinnerModeForGameOver({
    activeFixture: grandFinalFixture,
    matchConfig: { ...TEST_MATCH_CONFIG, seriesFormat: 'BO3', teamASeriesScore: 1, teamBSeriesScore: 0 },
  });
  assert.equal(mapOnlyWinnerMode, 'MAP_WINNER');

  // Null fixture fallback when series score reaches threshold
  const noFixtureClinched = resolveWinnerModeForGameOver({
    activeFixture: null,
    matchConfig: { ...TEST_MATCH_CONFIG, seriesFormat: 'BO1', teamASeriesScore: 1, teamBSeriesScore: 0 },
  });
  assert.equal(noFixtureClinched, 'SERIES_WINNER');
});

test('formatRadarHeaderLabel formats picked maps, deciders, and unmapped fallbacks', () => {
  const vetoSteps: VetoStep[] = [
    { id: 'v1', mapName: 'de_anubis', action: 'BAN', teamId: 'team-alpha', status: 'COMPLETED' },
    { id: 'v2', mapName: 'de_nuke', action: 'PICK', teamId: 'team-alpha', status: 'COMPLETED', scoreA: 13, scoreB: 9 },
    { id: 'v3', mapName: 'de_inferno', action: 'PICK', teamId: 'team-beta', status: 'LIVE' },
    { id: 'v4', mapName: 'de_mirage', action: 'DECIDER', teamId: null, status: 'UPCOMING' },
  ];

  assert.equal(
    formatRadarHeaderLabel('de_inferno', vetoSteps, TEST_TEAMS),
    'PLAYING ON INFERNO | PICKED BY BET',
  );
  assert.equal(
    formatRadarHeaderLabel('de_nuke', vetoSteps, TEST_TEAMS),
    'PLAYING ON NUKE | PICKED BY ALP',
  );
  assert.equal(
    formatRadarHeaderLabel('de_mirage', vetoSteps, TEST_TEAMS),
    'PLAYING ON MIRAGE | DECIDER',
  );
  assert.equal(
    formatRadarHeaderLabel('de_ancient', vetoSteps, TEST_TEAMS),
    'PLAYING ON ANCIENT',
  );
});

test('isScoreboardExpanded expands strictly during freezetime and official match end, and collapses in live play and normal round-win moments', () => {
  // Freezetime expands wings
  assert.equal(isScoreboardExpanded('freezetime'), true);
  assert.equal(isScoreboardExpanded('freezetime', 'freezetime'), true);

  // Normal round-win moments (roundPhase === 'over') remain collapsed
  assert.equal(isScoreboardExpanded('over'), false);
  assert.equal(isScoreboardExpanded('over', 'over'), false);

  // Live round time, bomb planted states remain collapsed
  assert.equal(isScoreboardExpanded('live', 'live'), false);
  assert.equal(isScoreboardExpanded('live', 'bomb'), false);
  assert.equal(isScoreboardExpanded('live'), false);

  // Official Match / Map End (map.phase === 'gameover' or isMatchOver === true) expands wings
  assert.equal(isScoreboardExpanded('live', undefined, 'gameover'), true);
  assert.equal(isScoreboardExpanded('over', undefined, 'gameover'), true);
  assert.equal(isScoreboardExpanded('over', undefined, 'live', true), true);
});

test('isCustomStingerGifUrl and normalizeStingerCutPointMs validate custom uploaded stinger assets', () => {
  assert.equal(isCustomStingerGifUrl('/uploads/stinger.gif'), true);
  assert.equal(isCustomStingerGifUrl('https://cdn.example.com/intro.GIF?v=2'), true);
  assert.equal(isCustomStingerGifUrl('data:image/gif;base64,R0lGOD'), true);
  assert.equal(isCustomStingerGifUrl('/uploads/stinger.webm'), false);
  assert.equal(isCustomStingerGifUrl(''), false);

  assert.equal(normalizeStingerCutPointMs(undefined), 0);
  assert.equal(normalizeStingerCutPointMs(-150), 0);
  assert.equal(normalizeStingerCutPointMs(1250.4), 1250);
  assert.equal(normalizeStingerCutPointMs(45000), 30000);
});

test('sanitizeAccentHex normalizes hex colors and safely falls back on invalid values', () => {
  assert.equal(sanitizeAccentHex('#38bdf8'), '#38BDF8');
  assert.equal(sanitizeAccentHex('#f90'), '#FF9900');
  assert.equal(sanitizeAccentHex('not-a-color', '#F59E0B'), '#F59E0B');
  assert.equal(sanitizeAccentHex('', '#A4CBF9'), '#A4CBF9');
});

test('isPistolRoundFreezetime and evaluatePistolRoundStingerTrigger handle MR12, MR15, and OFF guard accurately', () => {
  // Round 1 freezetime (CS2 MR12)
  assert.equal(
    isPistolRoundFreezetime({
      roundNumber: 0,
      ctScore: 0,
      tScore: 0,
      roundPhase: 'freezetime',
      halftimeFormat: 'CS2_MR12',
    }),
    true,
  );

  // Halftime Round 13 (7-5, round 12) in CS2 MR12
  assert.equal(
    isPistolRoundFreezetime({
      roundNumber: 12,
      ctScore: 7,
      tScore: 5,
      roundPhase: 'freezetime',
      halftimeFormat: 'CS2_MR12',
    }),
    true,
  );

  // Non-pistol Round 16 (8-7, round 15) must NOT trigger in CS2 MR12
  assert.equal(
    isPistolRoundFreezetime({
      roundNumber: 15,
      ctScore: 8,
      tScore: 7,
      roundPhase: 'freezetime',
      halftimeFormat: 'CS2_MR12',
    }),
    false,
  );

  // Round 16 (8-7, round 15) MUST trigger in CSGO MR15
  assert.equal(
    isPistolRoundFreezetime({
      roundNumber: 15,
      ctScore: 8,
      tScore: 7,
      roundPhase: 'freezetime',
      halftimeFormat: 'CSGO_MR15',
    }),
    true,
  );

  // Lead-in calculation strictly reflects uploaded custom stinger asset + duration
  assert.equal(getStingerLeadInSeconds({ mode: 'CUSTOM_STINGER', countdownStingerDurationSec: 7.5, stingerVideoUrl: '' }), 0);
  assert.equal(getStingerLeadInSeconds({ mode: 'CUSTOM_STINGER', countdownStingerDurationSec: 5.0, stingerVideoUrl: '/uploads/custom.webm' }), 5.0);
  assert.equal(getStingerLeadInSeconds({ mode: 'COUNTDOWN_SHOWTIME', countdownStingerDurationSec: 7.5, stingerVideoUrl: '/uploads/countdown.webm' }), 7.5);

  // Default OFF never fires
  assert.equal(
    evaluatePistolRoundStingerTrigger({
      pistolRoundAutoStinger: false,
      mode: 'CUSTOM_STINGER',
      halftimeFormat: 'CS2_MR12',
      stingerVideoUrl: '/uploads/custom.webm',
      stingerDurationSec: 5.0,
      roundNumber: 0,
      ctScore: 0,
      tScore: 0,
      roundPhase: 'freezetime',
      phaseEndsInSec: 4.9,
      alreadyTriggeredForRound: false,
    }),
    null,
  );

  // Missing uploaded stinger URL must return null (zero built-in stinger fallback)
  assert.equal(
    evaluatePistolRoundStingerTrigger({
      pistolRoundAutoStinger: true,
      mode: 'CUSTOM_STINGER',
      halftimeFormat: 'CS2_MR12',
      stingerVideoUrl: '',
      stingerDurationSec: 5.0,
      roundNumber: 12,
      ctScore: 6,
      tScore: 6,
      roundPhase: 'freezetime',
      phaseEndsInSec: 4.95,
      alreadyTriggeredForRound: false,
    }),
    null,
  );

  // Uploaded CUSTOM_STINGER fires at T - stingerDurationSec on Round 1 and Halftime
  assert.equal(
    evaluatePistolRoundStingerTrigger({
      pistolRoundAutoStinger: true,
      mode: 'CUSTOM_STINGER',
      halftimeFormat: 'CS2_MR12',
      stingerVideoUrl: '/uploads/custom.webm',
      stingerDurationSec: 5.0,
      roundNumber: 0,
      ctScore: 0,
      tScore: 0,
      roundPhase: 'freezetime',
      phaseEndsInSec: 5.2,
      alreadyTriggeredForRound: false,
    }),
    null,
  );
  assert.equal(
    evaluatePistolRoundStingerTrigger({
      pistolRoundAutoStinger: true,
      mode: 'CUSTOM_STINGER',
      halftimeFormat: 'CS2_MR12',
      stingerVideoUrl: '/uploads/custom.webm',
      stingerDurationSec: 5.0,
      roundNumber: 12,
      ctScore: 6,
      tScore: 6,
      roundPhase: 'freezetime',
      phaseEndsInSec: 4.95,
      alreadyTriggeredForRound: false,
    }),
    'CUSTOM_STINGER',
  );
  assert.equal(
    evaluatePistolRoundStingerTrigger({
      pistolRoundAutoStinger: true,
      mode: 'CUSTOM_STINGER',
      halftimeFormat: 'CS2_MR12',
      stingerVideoUrl: '/uploads/custom.webm',
      stingerDurationSec: 5.0,
      roundNumber: 12,
      ctScore: 6,
      tScore: 6,
      roundPhase: 'freezetime',
      phaseEndsInSec: 3.0,
      alreadyTriggeredForRound: true,
    }),
    null,
  );

  // COUNTDOWN_SHOWTIME fires at T - stingerDurationSec and guards missing URL
  assert.equal(
    evaluatePistolRoundStingerTrigger({
      pistolRoundAutoStinger: true,
      mode: 'COUNTDOWN_SHOWTIME',
      halftimeFormat: 'CS2_MR12',
      stingerVideoUrl: '',
      stingerDurationSec: 6.0,
      roundNumber: 0,
      ctScore: 0,
      tScore: 0,
      roundPhase: 'freezetime',
      phaseEndsInSec: 5.9,
      alreadyTriggeredForRound: false,
    }),
    null,
  );
  assert.equal(
    evaluatePistolRoundStingerTrigger({
      pistolRoundAutoStinger: true,
      mode: 'COUNTDOWN_SHOWTIME',
      halftimeFormat: 'CS2_MR12',
      stingerVideoUrl: 'https://cdn.example.com/countdown.webm',
      stingerDurationSec: 6.0,
      roundNumber: 0,
      ctScore: 0,
      tScore: 0,
      roundPhase: 'freezetime',
      phaseEndsInSec: 5.9,
      alreadyTriggeredForRound: false,
    }),
    'COUNTDOWN_SHOWTIME',
  );
});

test('detectGsiGameVersion and formatGsiStatusLabel distinguish CS2 and CS:GO Legacy accurately', () => {
  assert.equal(detectGsiGameVersion({ provider: { appid: 730, version: 13879 } }), 'CSGO_LEGACY');
  assert.equal(detectGsiGameVersion({ provider: { appid: 730, version: 14032 } }), 'CS2');
  assert.equal(detectGsiGameVersion({ round: { phase: 'live', bomb: 'planted' } }), 'CSGO_LEGACY');
  assert.equal(detectGsiGameVersion({ bomb: { state: 'planted', countdown: '35.0' } }), 'CS2');
  // Partial packet with no version/bomb preserves prior detected game source
  assert.equal(detectGsiGameVersion({ round: { phase: 'live' } }, 'CSGO_LEGACY'), 'CSGO_LEGACY');

  assert.equal(formatGsiStatusLabel('LIVE', 'CS2'), 'CS2 GSI LIVE');
  assert.equal(formatGsiStatusLabel('LIVE', 'CSGO_LEGACY'), 'CS:GO LEGACY GSI LIVE');
  assert.equal(formatGsiStatusLabel('IDLE', 'CS2'), 'CS2 IDLE');
  assert.equal(formatGsiStatusLabel('IDLE', 'CSGO_LEGACY'), 'CS:GO LEGACY IDLE');
  assert.equal(formatGsiStatusLabel('OFFLINE', 'CSGO_LEGACY'), 'GSI OFFLINE');
});

test('parseRawGsiPayload handles CS:GO Legacy round.bomb fallback and phase_countdowns defuse state', () => {
  const base = createInitialLiveTelemetry('de_mirage');

  // CS:GO Legacy planted via round.bomb + phase_countdowns.phase === 'bomb'
  const planted = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13879 },
      round: { phase: 'live', bomb: 'planted' },
      phase_countdowns: { phase: 'bomb', phase_ends_in: '31.5' },
    },
    base,
    200_000,
  );
  assert.equal(planted.gameSource, 'CSGO_LEGACY');
  assert.equal(planted.round.bombState, 'planted');
  assert.equal(planted.round.bombPlantedAtMs, 200_000 - 8500);

  // Transition to defusing when phase_countdowns.phase === 'defuse'
  const defusing = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13879 },
      round: { phase: 'live', bomb: 'planted' },
      phase_countdowns: { phase: 'defuse', phase_ends_in: '4.2' },
    },
    planted,
    210_000,
  );
  assert.equal(defusing.round.bombState, 'defusing');
  assert.equal(defusing.round.bombPlantedAtMs, planted.round.bombPlantedAtMs);

  // CS2 bomb.state takes precedence over round.bomb and clears on defused/exploded
  const defused = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032 },
      bomb: { state: 'defused' },
      round: { phase: 'over', bomb: 'planted' },
    },
    defusing,
    215_000,
  );
  assert.equal(defused.gameSource, 'CS2');
  assert.equal(defused.round.bombState, 'defused');
  assert.equal(defused.round.bombPlantedAtMs, null);
});

test('normalizeObserverSlot, parseGsiBoolean, and CS:GO Legacy weapon/knife normalization work seamlessly', () => {
  assert.equal(normalizeObserverSlot(0), 10);
  assert.equal(normalizeObserverSlot('0'), 10);
  assert.equal(normalizeObserverSlot(1), 1);
  assert.equal(normalizeObserverSlot('9'), 9);
  assert.equal(formatObserverHotkey(10, 4, false), '0');

  assert.equal(parseGsiBoolean(1), true);
  assert.equal(parseGsiBoolean('1'), true);
  assert.equal(parseGsiBoolean(true), true);
  assert.equal(parseGsiBoolean(0), false);
  assert.equal(parseGsiBoolean('0'), false);
  assert.equal(parseGsiBoolean('false'), false);

  const base = createInitialLiveTelemetry('de_inferno');
  const parsed = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13879 },
      allplayers: {
        '76561198000000006': {
          name: 'legacy_anchor',
          team: 'T',
          observer_slot: 0,
          state: { health: 100, armor: 100, helmet: 1, money: 4750 },
          weapons: {
            weapon_0: { name: 'weapon_bayonet', state: 'holstered' },
            weapon_1: { name: 'weapon_cz75a', state: 'holstered' },
            weapon_2: { name: 'weapon_m4a1', state: 'active', ammo_clip: 30, ammo_reserve: 90 },
          },
          match_stats: { kills: 14, deaths: 8, assists: 2 },
        },
        '76561198000000001': {
          name: 'legacy_ct',
          team: 'CT',
          observer_slot: '1',
          state: { health: 100, armor: 100, helmet: 0, defusekit: 1, money: 3900 },
          weapons: {
            weapon_0: { name: 'weapon_knife_karambit', state: 'holstered' },
            weapon_1: { name: 'weapon_usp_silencer', state: 'active', ammo_clip: 12, ammo_reserve: 24 },
            weapon_2: { name: 'weapon_incgrenade', state: 'holstered' },
          },
          match_stats: { kills: 19, deaths: 10, assists: 4 },
        },
      },
    },
    base,
    300_000,
  );

  assert.equal(parsed.players[0].observerSlot, 1);
  assert.equal(parsed.players[0].helmet, false);
  assert.equal(parsed.players[0].hasDefuseKit, true);
  assert.equal(parsed.players[1].observerSlot, 10);
  assert.equal(parsed.players[1].helmet, true);
  assert.equal(parsed.players[1].hasDefuseKit, false);

  // Verify CS:GO Legacy weapon & knife VPK normalization
  assert.equal(resolveVpkIconFilename('weapon_bayonet'), 'bayonet');
  assert.equal(resolveVpkIconFilename('weapon_knife_karambit'), 'knife_karambit');
  assert.equal(resolveVpkIconFilename('weapon_knife_m9_bayonet'), 'knife_m9_bayonet');
  assert.equal(resolveVpkIconFilename('weapon_m4a1'), 'm4a1');
  assert.equal(resolveVpkIconFilename('weapon_m4a1_silencer'), 'm4a1_silencer');
  assert.equal(resolveVpkIconFilename('weapon_usp_silencer'), 'usp_silencer');
  assert.equal(resolveVpkIconFilename('weapon_cz75a'), 'cz75auto');
  assert.equal(resolveVpkIconFilename('weapon_mp5sd'), 'mp5sd');
  assert.equal(resolveVpkIconFilename('weapon_revolver'), 'revolver');
  assert.equal(resolveVpkIconFilename('weapon_incgrenade'), 'incendiarygrenade');
  assert.equal(resolveVpkIconFilename('weapon_sg556'), 'sg553');
  assert.equal(
    selectHolsteredSecondaryWeapon(['weapon_bayonet', 'weapon_cz75a', 'weapon_ak47'], 'weapon_ak47'),
    'weapon_cz75a',
  );
});

test('validateBrollVideoUrl rejects YouTube watch links and accepts direct mp4/webm URLs', () => {
  const yt1 = validateBrollVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(yt1.valid, false);
  assert.ok(yt1.reason?.toLowerCase().includes('youtube'));

  const yt2 = validateBrollVideoUrl('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(yt2.valid, false);

  assert.equal(validateBrollVideoUrl('https://cdn.example.com/intro.mp4').valid, true);
  assert.equal(validateBrollVideoUrl('https://cdn.example.com/loop.webm').valid, true);
  assert.equal(validateBrollVideoUrl('').valid, false);
});

test('mergeIncomingBranding preserves active local blob playlist items across SQLite sync echoes', () => {
  const localPrev: TournamentBranding = {
    ...DEFAULT_BRANDING,
    brollTransparentCutout: false,
    brollVideoUrl: 'blob:http://localhost:3000/clip-1',
    brollFileName: 'fragmovie.mp4',
    brollActiveIndex: 0,
    brollPlaylist: [
      {
        id: 'local-1',
        title: 'fragmovie.mp4',
        url: 'blob:http://localhost:3000/clip-1',
        fileName: 'fragmovie.mp4',
        sourceType: 'FILE',
      },
      {
        id: 'remote-1',
        title: 'promo.webm',
        url: 'https://cdn.example.com/promo.webm',
        sourceType: 'URL',
      },
    ],
  };

  // Simulated server echo where blob URLs were stripped before /api/sync
  const serverEcho: TournamentBranding = {
    ...DEFAULT_BRANDING,
    brollTransparentCutout: false,
    brollVideoUrl: 'https://cdn.example.com/promo.webm',
    brollFileName: '',
    brollActiveIndex: 0,
    brollPlaylist: [
      {
        id: 'remote-1',
        title: 'promo.webm',
        url: 'https://cdn.example.com/promo.webm',
        sourceType: 'URL',
      },
    ],
  };

  const merged = mergeIncomingBranding(localPrev, serverEcho);
  assert.equal(merged.brollPlaylist.length, 2);
  assert.equal(merged.brollVideoUrl, 'blob:http://localhost:3000/clip-1');
  assert.equal(merged.brollFileName, 'fragmovie.mp4');
  assert.equal(merged.brollTransparentCutout, false);
  assert.equal(resolveEffectiveBrollPlaylist(merged).length, 2);
});

test('resolveDefaultTeamForLivePlayer and buildPlayerFromGsiTelemetry map live GSI players accurately', () => {
  // Team A = CT, Team B = T
  assert.equal(resolveDefaultTeamForLivePlayer('CT', TEST_MATCH_CONFIG, TEST_TEAMS), 'team-alpha');
  assert.equal(resolveDefaultTeamForLivePlayer('T', TEST_MATCH_CONFIG, TEST_TEAMS), 'team-beta');

  // After side swap (Team A = T)
  const swappedConfig: MatchConfig = { ...TEST_MATCH_CONFIG, teamASide: 'T' };
  assert.equal(resolveDefaultTeamForLivePlayer('T', swappedConfig, TEST_TEAMS), 'team-alpha');
  assert.equal(resolveDefaultTeamForLivePlayer('CT', swappedConfig, TEST_TEAMS), 'team-beta');

  const built = buildPlayerFromGsiTelemetry(
    {
      steamId64: '76561198999999999',
      name: 'rookie_aim',
      teamSide: 'CT',
      hp: 100,
      armor: 100,
      helmet: true,
      money: 4200,
      kills: 10,
      deaths: 5,
      assists: 2,
      adr: 85,
      hsPercent: 52,
      activeWeapon: 'weapon_m4a1_silencer',
      weapons: ['weapon_m4a1_silencer'],
      utility: [],
      hasDefuseKit: true,
      hasBomb: false,
      ammoClip: 20,
      ammoReserve: 40,
      isAlive: true,
      observerSlot: 1,
    },
    'team-alpha',
  );
  assert.equal(built.steamId64, '76561198999999999');
  assert.equal(built.alias, 'rookie_aim');
  assert.equal(built.realName, 'rookie_aim');
  assert.equal(built.teamId, 'team-alpha');
  assert.equal(built.signatureWeapon, 'm4a1');
});

test('formatCountdown uses Math.ceil and computeDisplayRoundNumber fixes 0-indexed CS2 rounds', () => {
  assert.equal(formatCountdown(14.1), '00:15');
  assert.equal(formatCountdown(0.2), '00:01');
  assert.equal(formatCountdown(0), '00:00');

  assert.equal(computeDisplayRoundNumber(0, 'freezetime'), 1);
  assert.equal(computeDisplayRoundNumber(0, 'live'), 1);
  assert.equal(computeDisplayRoundNumber(12, 'freezetime'), 13);
  assert.equal(computeDisplayRoundNumber(12, 'over'), 12);

  // ESEA / backup-restored / halftime-reset demos where map.round lags behind ctScore + tScore (e.g. 15-9 with map.round=8)
  assert.equal(resolveCanonicalCompletedRounds(8, 15, 9), 24);
  assert.equal(
    computeDisplayRoundNumber(8, 'live', { ctScore: 15, tScore: 9, mapPhase: 'live' }),
    25,
  );
  assert.equal(
    computeDisplayRoundNumber(8, 'freezetime', { ctScore: 15, tScore: 9, mapPhase: 'live' }),
    25,
  );
  assert.equal(
    computeDisplayRoundNumber(9, 'over', { ctScore: 15, tScore: 9, mapPhase: 'live' }),
    24,
  );
  assert.equal(
    computeDisplayRoundNumber(9, 'live', { ctScore: 15, tScore: 9, mapPhase: 'gameover' }),
    24,
  );

  // parseRawGsiPayload reconciles ESEA reset map.round=8 at 15-9 to 24 completed rounds and transitions smoothly to 15-10
  const baseLive = createInitialLiveTelemetry('de_mirage');
  const eseaLive = parseRawGsiPayload(
    {
      map: {
        name: 'de_mirage',
        phase: 'live',
        round: 8,
        team_ct: { score: 15 },
        team_t: { score: 9 },
      },
      round: { phase: 'live' },
    },
    baseLive,
    10_000,
  );
  assert.equal(eseaLive.map.round, 24);
  assert.equal(
    computeDisplayRoundNumber(eseaLive.map.round, eseaLive.round.phase, {
      ctScore: eseaLive.map.ctScore,
      tScore: eseaLive.map.tScore,
      mapPhase: eseaLive.map.phase,
    }),
    25,
  );

  const eseaOver = parseRawGsiPayload(
    {
      map: {
        name: 'de_mirage',
        phase: 'live',
        round: 9,
        team_ct: { score: 15 },
        team_t: { score: 10 },
      },
      round: { phase: 'over', win_team: 'T' },
    },
    eseaLive,
    11_000,
  );
  assert.equal(eseaOver.map.round, 25);
  assert.equal(
    computeDisplayRoundNumber(eseaOver.map.round, eseaOver.round.phase, {
      ctScore: eseaOver.map.ctScore,
      tScore: eseaOver.map.tScore,
      mapPhase: eseaOver.map.phase,
    }),
    25,
  );

  const eseaNextFreeze = parseRawGsiPayload(
    {
      map: {
        name: 'de_mirage',
        phase: 'live',
        round: 9,
        team_ct: { score: 15 },
        team_t: { score: 10 },
      },
      round: { phase: 'freezetime' },
    },
    eseaOver,
    12_000,
  );
  assert.equal(eseaNextFreeze.map.round, 25);
  assert.equal(
    computeDisplayRoundNumber(eseaNextFreeze.map.round, eseaNextFreeze.round.phase, {
      ctScore: eseaNextFreeze.map.ctScore,
      tScore: eseaNextFreeze.map.tScore,
      mapPhase: eseaNextFreeze.map.phase,
    }),
    26,
  );

  // Backward seek on ESEA demo drops cleanly to score sum
  const eseaRewind = parseRawGsiPayload(
    {
      map: {
        name: 'de_mirage',
        phase: 'live',
        round: 0,
        team_ct: { score: 4 },
        team_t: { score: 2 },
      },
      round: { phase: 'live' },
    },
    eseaNextFreeze,
    13_000,
  );
  assert.equal(eseaRewind.map.round, 6);
  assert.equal(
    computeDisplayRoundNumber(eseaRewind.map.round, eseaRewind.round.phase, {
      ctScore: eseaRewind.map.ctScore,
      tScore: eseaRewind.map.tScore,
      mapPhase: eseaRewind.map.phase,
    }),
    7,
  );
});

test('computeFlashOpacity maps flashed intensities cleanly with 15-value unblind threshold', () => {
  assert.equal(computeFlashOpacity(undefined), 0);
  assert.equal(computeFlashOpacity(0), 0);
  assert.equal(computeFlashOpacity(14), 0);
  assert.equal(computeFlashOpacity(15), 0);
  assert.equal(computeFlashOpacity(135), 0.5);
  assert.equal(computeFlashOpacity(255), 1);
});

test('evaluateFreezetimeAutoStingerTrigger fires strictly for uploaded custom stinger assets at T - duration', () => {
  // Missing uploaded stinger URL -> null (never falls back to built-in stinger)
  assert.equal(
    evaluateFreezetimeAutoStingerTrigger({
      autoStingerEnabled: true,
      mode: 'CUSTOM_STINGER',
      stingerVideoUrl: '',
      stingerDurationSec: 5,
      roundPhase: 'freezetime',
      phaseEndsInSec: 4.9,
      alreadyTriggeredForRound: false,
    }),
    null,
  );
  assert.equal(
    evaluateFreezetimeAutoStingerTrigger({
      autoStingerEnabled: true,
      mode: 'CUSTOM_STINGER',
      stingerVideoUrl: '/uploads/transition.webm',
      stingerDurationSec: 5,
      roundPhase: 'freezetime',
      phaseEndsInSec: 4.9,
      alreadyTriggeredForRound: false,
    }),
    'CUSTOM_STINGER',
  );
  assert.equal(
    evaluateFreezetimeAutoStingerTrigger({
      autoStingerEnabled: true,
      mode: 'CUSTOM_STINGER',
      stingerVideoUrl: '/uploads/transition.webm',
      stingerDurationSec: 5,
      roundPhase: 'freezetime',
      phaseEndsInSec: 5.5,
      alreadyTriggeredForRound: false,
    }),
    null,
  );
  assert.equal(
    evaluateFreezetimeAutoStingerTrigger({
      autoStingerEnabled: true,
      mode: 'CUSTOM_STINGER',
      stingerVideoUrl: '/uploads/transition.webm',
      stingerDurationSec: 5,
      roundPhase: 'live',
      phaseEndsInSec: 3.5,
      alreadyTriggeredForRound: false,
    }),
    null,
  );
});

test('computeLiveKastPercent and computeLivePlayerRating derive bounded SX Rating 2.0 from live ledger', () => {
  const base = createInitialLiveTelemetry('de_mirage');
  const telemetry = {
    ...base,
    map: { ...base.map, ctScore: 10, tScore: 8 },
    players: [
      {
        steamId64: '76561198000000111',
        name: 'test_ct',
        teamSide: 'CT' as const,
        hp: 100,
        armor: 100,
        helmet: true,
        money: 4000,
        kills: 15,
        deaths: 8,
        assists: 3,
        adr: 90,
        hsPercent: 52,
        activeWeapon: 'weapon_m4a1_silencer',
        weapons: ['weapon_m4a1_silencer'],
        utility: [],
        hasDefuseKit: true,
        hasBomb: false,
        ammoClip: 20,
        ammoReserve: 40,
        isAlive: true,
        observerSlot: 1,
      },
    ],
  };
  const ledger = createLedgerSeedFromLive(telemetry);
  const row = ledger['76561198000000111'];
  assert.ok(row);

  const kast = computeLiveKastPercent(row);
  assert.ok(kast >= 0 && kast <= 100);

  const rating = computeLivePlayerRating(row);
  assert.ok(rating >= 0.15 && rating <= 3.0);
});

test('createInitialLiveTelemetry starts completely clean with 0 players', () => {
  const initial = createInitialLiveTelemetry('de_mirage');
  assert.equal(initial.players.length, 0);
  assert.equal(initial.focusedSteamId64, null);
  assert.equal(initial.map.ctScore, 0);
  assert.equal(initial.map.tScore, 0);
});

test('GSI detection enforces 10s idle timeout, validates CS2/CS:GO payloads, and handles single-player fallback', () => {
  assert.equal(GSI_ACTIVE_WINDOW_MS, 10000);
  assert.equal(computeGsiConnectionStatus('CONNECTED', 1000, 10500), 'LIVE');
  assert.equal(computeGsiConnectionStatus('CONNECTED', 1000, 11500), 'IDLE');

  assert.equal(isValidGsiPayload({ provider: { appid: 730, version: 13879 } }), true);
  assert.equal(isValidGsiPayload({ provider: { appid: 730, name: 'Counter-Strike 2' } }), true);
  assert.equal(isValidGsiPayload(null), false);
  assert.equal(isValidGsiPayload([]), false);

  const base = createInitialLiveTelemetry('de_mirage');
  const singlePlayer = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032, name: 'Counter-Strike 2' },
      map: { name: 'de_ancient', phase: 'live', round: 3, team_ct: { score: 2 }, team_t: { score: 1 } },
      round: { phase: 'live' },
      player: {
        steamid: '76561198012345678',
        name: 'LivePlayer',
        team: 'CT',
        observer_slot: 1,
        state: { health: 87, armor: 100, helmet: true, money: 3700 },
        weapons: { weapon_0: { name: 'weapon_ak47', state: 'active', ammo_clip: 24, ammo_reserve: 90 } },
      },
    },
    base,
    500_000,
  );
  assert.equal(singlePlayer.gameSource, 'CS2');
  assert.equal(singlePlayer.players.length, 1);
  assert.equal(singlePlayer.players[0].name, 'LivePlayer');
  assert.equal(singlePlayer.players[0].hp, 87);

  const debugEntry = buildGsiDebugEntry(
    { provider: { appid: 730, version: 13879 }, map: { name: 'de_dust2', phase: 'live' } },
    'CSGO_LEGACY',
    500_000,
    3000,
  );
  assert.equal(debugEntry.gameSource, 'CSGO_LEGACY');
  assert.equal(debugEntry.mapName, 'de_dust2');
  assert.equal(debugEntry.port, 3000);
});

test('normalizeAiTournamentBlueprint maps legacy/AI aliases to valid TournamentFormat and FixtureStatus', () => {
  const normalized = normalizeAiTournamentBlueprint(
    {
      formatName: 'Stockholm Major Swiss',
      formatSummary: '16-team Swiss into Top 8 Single Elim',
      tournamentFormatType: 'SWISS_SYSTEM',
      groups: [{ id: 'g-swiss', name: 'Swiss Stage', teamIds: ['t1', 't2'], advanceCount: 8 }],
      fixtures: [
        {
          id: 'm1',
          teamAId: 't1',
          teamBId: 't2',
          seriesFormat: 'BO1',
          stageSubtitle: 'Round 1',
          status: 'UPCOMING',
        },
      ],
    },
    1700000000000,
  );
  assert.equal(normalized.tournamentFormatType, 'SWISS');
  assert.equal(normalized.fixtures?.[0].status, 'SCHEDULED');
  assert.equal(normalized.fixtures?.[0].seriesFormat, 'BO1');

  const roundRobin = normalizeAiTournamentBlueprint({ tournamentFormatType: 'ROUND_ROBIN' });
  assert.equal(roundRobin.tournamentFormatType, 'GROUP_PLAYOFFS');
});

test('Multi-Sponsor carousel defaults to 10000ms hold, 1000ms fade, and preserves multi-logo arrays & legacy fallback', () => {
  assert.equal(DEFAULT_SPONSOR_ROTATION_MS, 10000);
  assert.equal(SPONSOR_FADE_DURATION_MS, 1000);
  assert.equal(DEFAULT_BRANDING.sponsorRotationIntervalMs, 10000);
  assert.equal(normalizeSponsorRotationIntervalMs(undefined), 10000);
  assert.equal(normalizeSponsorRotationIntervalMs(0), 10000);
  assert.equal(normalizeSponsorRotationIntervalMs(15000), 15000);

  // Legacy single sponsorLogoUrl fallback when sponsorLogos array is empty
  const legacyOnly = resolveEffectiveSponsorLogos({
    sponsorName: 'Intel',
    sponsorLogoUrl: 'https://cdn.example.com/intel.svg',
    sponsorLogos: [],
  });
  assert.equal(legacyOnly.length, 1);
  assert.equal(legacyOnly[0].logoUrl, 'https://cdn.example.com/intel.svg');
  assert.equal(legacyOnly[0].name, 'Intel');

  // Multi-sponsor array takes precedence and sanitizes blanks
  const multi = sanitizeSponsorLogos([
    { id: 's1', name: 'Partner A', logoUrl: 'https://cdn.example.com/a.png' },
    { id: 's2', name: 'Partner B', logoUrl: '  https://cdn.example.com/b.webp  ' },
    { id: 'bad', logoUrl: '   ' },
  ]);
  assert.equal(multi.length, 2);
  assert.equal(multi[1].logoUrl, 'https://cdn.example.com/b.webp');

  const merged = mergeIncomingBranding(DEFAULT_BRANDING, {
    sponsorLogos: multi,
    sponsorRotationIntervalMs: 10000,
  });
  assert.equal(merged.sponsorLogos.length, 2);
  assert.equal(merged.sponsorLogoUrl, 'https://cdn.example.com/a.png');
  assert.equal(merged.sponsorRotationIntervalMs, 10000);
});

test('DEFAULT_BREAK_TIMER configures clean START mode with zero hardcoded tournament/track strings', () => {
  assert.equal(DEFAULT_BREAK_TIMER.sceneMode, 'START');
  assert.equal(DEFAULT_BREAK_TIMER.trackName, '');
  assert.equal(DEFAULT_BREAK_TIMER.trackAuthor, '');
  assert.equal(DEFAULT_BREAK_TIMER.headline, '');
  assert.deepEqual(DEFAULT_BREAK_TIMER.rotatingHeadlines, []);
  assert.deepEqual(DEFAULT_BREAK_TIMER.tickerItems, []);
});

test('deriveDefaultTeamShortName and resolveTeamShortName handle prefix stripping, generic suffixes, and custom overrides without hardcoded pro org lookups', () => {
  assert.equal(deriveDefaultTeamShortName('Team Alpha', 'ALP'), 'ALPHA');
  assert.equal(deriveDefaultTeamShortName('TEAM BETA', 'BET'), 'BETA');
  assert.equal(deriveDefaultTeamShortName('Northstar Esports', 'NST'), 'NORTHSTAR');
  assert.equal(deriveDefaultTeamShortName('Iron Gaming', 'IRN'), 'IRON');
  assert.equal(deriveDefaultTeamShortName('TEAM A', 'TMA'), 'TEAM A');
  assert.equal(deriveDefaultTeamShortName('TEAM B', 'TMB'), 'TEAM B');

  assert.equal(
    resolveTeamShortName({ name: 'Team Alpha', shortName: 'ALP' }),
    'ALPHA',
  );
  assert.equal(
    resolveTeamShortName({ name: 'Team Alpha', shortName: 'ALP', displayShortName: 'Alphas' }),
    'ALPHAS',
  );
  assert.equal(
    resolveTeamShortName({ name: 'TEAM A', shortName: 'TMA' }),
    'TEAM A',
  );
});


test('isBenignExternalExtensionError matches chrome-extension content script timeouts and ignores app errors', () => {
  assert.equal(
    isBenignExternalExtensionError({
      message: 'Error: Window message "chrome: call method" timed out.',
      filename: 'chrome-extension://bekkpoinfafbjglppgdobfdeckghdhlo/assets/js/content.js',
      stack:
        'Error: Window message "chrome: call method" timed out.\n    at chrome-extension://bekkpoinfafbjglppgdobfdeckghdhlo/assets/js/content.js:13:102787',
    }),
    true,
  );
  assert.equal(
    isBenignExternalExtensionError({
      message: 'Window message "chrome: call method" timed out.',
    }),
    true,
  );
  assert.equal(
    isBenignExternalExtensionError({
      message: 'TypeError: Cannot read properties of undefined',
      filename: 'http://localhost:3000/src/App.tsx',
      stack: 'TypeError: Cannot read properties of undefined\n    at http://localhost:3000/src/App.tsx:10:5',
    }),
    false,
  );
});

test('advanceRoundDamageTracker triggers shotFiredNonce strictly on live single-shot firearm ammo decrease', () => {
  const targetId = '76561198000000001';
  const rawBase = createInitialLiveTelemetry('de_mirage');
  const base: typeof rawBase = {
    ...rawBase,
    map: { ...rawBase.map, phase: 'live', round: 2 },
    round: { ...rawBase.round, phase: 'live' },
    players: [
      {
        steamId64: targetId,
        name: 'donk',
        observerSlot: 1,
        rawObserverSlot: 1,
        teamSide: 'CT' as const,
        hp: 100,
        armor: 100,
        helmet: true,
        money: 4000,
        kills: 0,
        deaths: 0,
        assists: 0,
        damage: 0,
        adr: 0,
        hsPercent: 0,
        activeWeapon: 'weapon_ak47',
        ammoClip: 30,
        ammoReserve: 90,
        weapons: ['weapon_ak47'],
        utility: [],
        hasDefuseKit: true,
        hasBomb: false,
        isAlive: true,
        flashed: 0,
      },
    ],
  };

  const setPlayerAmmo = (
    telemetry: typeof base,
    opts: { roundPhase: 'live' | 'freezetime' | 'over'; mapPhase?: 'live' | 'warmup'; weapon: string; ammo: number },
  ) => ({
    ...telemetry,
    map: { ...telemetry.map, phase: opts.mapPhase ?? 'live' },
    round: { ...telemetry.round, phase: opts.roundPhase },
    players: telemetry.players.map((p) =>
      p.steamId64 === targetId
        ? { ...p, isAlive: true, activeWeapon: opts.weapon, ammoClip: opts.ammo }
        : p,
    ),
  });

  // 1. Live baseline with AK-47 (30 bullets)
  const s1 = setPlayerAmmo(base, { roundPhase: 'live', weapon: 'weapon_ak47', ammo: 30 });
  let tracker = advanceRoundDamageTracker(createInitialRoundDamageTracker(), base, s1);
  assert.equal(tracker.shotFiredNonceBySteamId?.[targetId] ?? 0, 0);

  // 2. Single shot fired (30 -> 29) -> increments to 1
  const s2 = setPlayerAmmo(s1, { roundPhase: 'live', weapon: 'weapon_ak47', ammo: 29 });
  tracker = advanceRoundDamageTracker(tracker, s1, s2);
  assert.equal(tracker.shotFiredNonceBySteamId?.[targetId], 1);

  // 3. Weapon switch (AK-47 29 -> Glock 20) -> must NOT trigger shot
  const s3 = setPlayerAmmo(s2, { roundPhase: 'live', weapon: 'weapon_glock', ammo: 20 });
  tracker = advanceRoundDamageTracker(tracker, s2, s3);
  assert.equal(tracker.shotFiredNonceBySteamId?.[targetId], 1);

  // 4. Reload / ammo increase (20 -> 30 on Glock / weapon refill) -> must NOT trigger shot
  const s4 = setPlayerAmmo(s3, { roundPhase: 'live', weapon: 'weapon_glock', ammo: 30 });
  tracker = advanceRoundDamageTracker(tracker, s3, s4);
  assert.equal(tracker.shotFiredNonceBySteamId?.[targetId], 1);

  // 5. Warmup ammo decrease (30 -> 29) -> must NOT trigger shot
  const s5 = setPlayerAmmo(s4, { roundPhase: 'live', mapPhase: 'warmup', weapon: 'weapon_glock', ammo: 29 });
  tracker = advanceRoundDamageTracker(tracker, s4, s5);
  assert.equal(tracker.shotFiredNonceBySteamId?.[targetId], 1);
});

import {
  normalizeMapKey,
  resolveMapScreenshot,
  resolveOfficialMapIconUrl,
  sortMapIdsAlphabetically,
  BUILT_IN_MAP_SCREENSHOTS,
  OFFICIAL_MAP_ICON_KEYS,
} from './stagexLogic';
import { UNIVERSAL_MAP_POOL, DEFAULT_ACTIVE_7_MAPS, MAP_DISPLAY_NAMES } from './defaultData';
import { normalizeRadarMapName, resolveMapRadarConfig } from './radarCalibration';

test('Cobblestone (de_cbble) is excluded from Universal Map Pool and Display Names', () => {
  const cbbleEntries = UNIVERSAL_MAP_POOL.filter((m) => m.id === 'de_cbble');
  assert.equal(cbbleEntries.length, 0);
  assert.equal(MAP_DISPLAY_NAMES.de_cbble, undefined);
  assert.equal(MAP_DISPLAY_NAMES.cbble, undefined);
  const ancientRadar = resolveMapRadarConfig('workshop/3070894998/de_ancient_night');
  assert.equal(ancientRadar.normalizedMapName, 'de_ancient');
  assert.equal(ancientRadar.imageUrl, '/minimaps/de_ancient.png');
  assert.equal(ancientRadar.calibration.pos_x, -2604);
  assert.equal(ancientRadar.calibration.pos_y, 1771);
  assert.equal(ancientRadar.calibration.scale, 4.271);
});

test('normalizeMapKey, resolveMapScreenshot, and resolveOfficialMapIconUrl resolve all 10 official map assets cleanly', () => {
  assert.equal(normalizeMapKey('Dust II'), 'de_dust2');
  assert.equal(normalizeMapKey('de_dust2'), 'de_dust2');
  assert.equal(normalizeMapKey('workshop/12345/de_mirage'), 'de_mirage');
  assert.equal(normalizeMapKey('Mirage (Lower)'), 'de_mirage');

  // Built-in screenshots (10 PNG, with no user overrides)
  assert.equal(resolveMapScreenshot('de_mirage'), '/mapscreenshot/de_mirage.png');
  assert.equal(resolveMapScreenshot('Dust II'), '/mapscreenshot/de_dust2.png');
  assert.equal(resolveMapScreenshot('de_ancient'), '/mapscreenshot/de_ancient.png');
  assert.equal(resolveMapScreenshot('de_overpass'), '/mapscreenshot/de_overpass.png');
  assert.equal(resolveMapScreenshot('de_cbble'), '');
  assert.equal(Object.keys(BUILT_IN_MAP_SCREENSHOTS).length, 10);
  assert.equal(Object.keys(BUILT_IN_CSGO_MAP_SCREENSHOTS).length, 10);
  assert.equal(resolveMapScreenshot('de_tuscan'), '');

  // CS:GO Legacy screenshots (/csgomapscreenshots/*.webp) when game version is CS:GO
  assert.equal(resolveMapScreenshot('de_mirage', 'CSGO_LEGACY'), '/csgomapscreenshots/de_mirage.webp');
  assert.equal(resolveMapScreenshot('Dust II', 'CSGO_LEGACY'), '/csgomapscreenshots/de_dust2.webp');
  assert.equal(resolveMapScreenshot('de_ancient', 'CSGO_MR15'), '/csgomapscreenshots/de_ancient.webp');
  assert.equal(resolveMapScreenshot('de_overpass', 'CSGO'), '/csgomapscreenshots/de_overpass.webp');
  assert.equal(resolveMapScreenshot('de_cbble', 'CSGO_LEGACY'), '');
  assert.equal(resolveMapScreenshot('de_tuscan', 'CSGO_LEGACY'), '');

  // Effective screenshot game-version precedence (HLAE -> Bridge -> Live GSI -> Match Format)
  assert.equal(
    resolveMapScreenshotGameVersion({
      hlaeTargetGame: 'CSGO_LEGACY',
      bridgeTargetGame: 'CS2',
      liveGameSource: 'CS2',
      halftimeFormat: 'CS2_MR12',
    }),
    'CSGO_LEGACY',
  );
  assert.equal(
    resolveMapScreenshotGameVersion({
      hlaeTargetGame: 'AUTO',
      bridgeTargetGame: 'CSGO_LEGACY',
      liveGameSource: 'CS2',
      halftimeFormat: 'CS2_MR12',
    }),
    'CSGO_LEGACY',
  );
  assert.equal(
    resolveMapScreenshotGameVersion({
      hlaeTargetGame: 'AUTO',
      bridgeTargetGame: 'AUTO',
      liveGameSource: 'CSGO_LEGACY',
      halftimeFormat: 'CS2_MR12',
    }),
    'CSGO_LEGACY',
  );
  assert.equal(
    resolveMapScreenshotGameVersion({
      hlaeTargetGame: 'AUTO',
      bridgeTargetGame: 'AUTO',
      liveGameSource: 'UNKNOWN',
      halftimeFormat: 'CSGO_MR15',
    }),
    'CSGO_LEGACY',
  );
  assert.equal(
    resolveMapScreenshotGameVersion({
      hlaeTargetGame: 'AUTO',
      bridgeTargetGame: 'AUTO',
      liveGameSource: 'UNKNOWN',
      halftimeFormat: 'CS2_MR12',
    }),
    'CS2',
  );
  assert.equal(
    resolveMapScreenshotGameVersion({
      hlaeTargetGame: 'CS2',
      bridgeTargetGame: 'CSGO_LEGACY',
      liveGameSource: 'CSGO_LEGACY',
      halftimeFormat: 'CSGO_MR15',
    }),
    'CS2',
  );

  // Official /mapicons/de_*.png map crests for Series Maps Panel
  assert.equal(OFFICIAL_MAP_ICON_KEYS.length, 10);
  assert.equal(resolveOfficialMapIconUrl('Cobblestone'), null);
  assert.equal(resolveOfficialMapIconUrl('de_cbble'), null);
  assert.equal(resolveOfficialMapIconUrl('Dust II'), '/mapicons/de_dust2.png');
  assert.equal(resolveOfficialMapIconUrl('de_dust2'), '/mapicons/de_dust2.png');
  assert.equal(resolveOfficialMapIconUrl('Mirage (Lower)'), '/mapicons/de_mirage.png');
  assert.equal(resolveOfficialMapIconUrl('de_ancient_night'), '/mapicons/de_ancient.png');
  assert.equal(resolveOfficialMapIconUrl('de_anubis'), '/mapicons/de_anubis.png');
  assert.equal(resolveOfficialMapIconUrl('Cache'), '/mapicons/de_cache.png');
  assert.equal(resolveOfficialMapIconUrl('Inferno'), '/mapicons/de_inferno.png');
  assert.equal(resolveOfficialMapIconUrl('Nuke'), '/mapicons/de_nuke.png');
  assert.equal(resolveOfficialMapIconUrl('Overpass'), '/mapicons/de_overpass.png');
  assert.equal(resolveOfficialMapIconUrl('Train'), '/mapicons/de_train.png');
  assert.equal(resolveOfficialMapIconUrl('Vertigo'), '/mapicons/de_vertigo.png');
  assert.equal(resolveOfficialMapIconUrl('de_tuscan'), null);
});

test('UNIVERSAL_MAP_POOL, DEFAULT_ACTIVE_7_MAPS, and sortMapIdsAlphabetically enforce ascending A-Z order', () => {
  assert.deepEqual(
    UNIVERSAL_MAP_POOL.map((m) => m.name),
    [
      'Ancient',
      'Anubis',
      'Cache',
      'Dust II',
      'Inferno',
      'Mirage',
      'Nuke',
      'Overpass',
      'Train',
      'Vertigo',
    ],
  );
  assert.deepEqual(DEFAULT_ACTIVE_7_MAPS, [
    'de_ancient',
    'de_anubis',
    'de_dust2',
    'de_inferno',
    'de_mirage',
    'de_nuke',
    'de_train',
  ]);
  assert.deepEqual(
    sortMapIdsAlphabetically([
      'de_vertigo',
      'de_mirage',
      'de_train',
      'de_ancient',
      'de_dust2',
      'de_cache',
      'de_mirage',
      'de_anubis',
    ]),
    [
      'de_ancient',
      'de_anubis',
      'de_cache',
      'de_dust2',
      'de_mirage',
      'de_train',
      'de_vertigo',
    ],
  );
});

import {
  resolveRadarHeaderMeta,
  resolveStandbyNowPlayingTrack,
  normalizeKillWeaponKey,
  resolveTopSignatureWeapon,
  createInitialGsiStatsTracker,
  advanceGsiStatsTracker,
  getTrackerComputedStats,
  mergeGsiStatsIntoPlayers,
  resetPlayersGsiStats,
  resetGsiStatsTracker,
} from './stagexLogic';

test('resolveRadarHeaderMeta returns split left PLAYING ON [MAP] and right [TAG] PICK / DECIDER labels', () => {
  const vetoSteps: VetoStep[] = [
    { id: 'v1', mapName: 'de_anubis', action: 'BAN', teamId: 'team-alpha', status: 'COMPLETED' },
    { id: 'v2', mapName: 'de_nuke', action: 'PICK', teamId: 'team-alpha', status: 'COMPLETED', scoreA: 13, scoreB: 9 },
    { id: 'v3', mapName: 'de_mirage', action: 'PICK', teamId: 'team-beta', status: 'LIVE' },
    { id: 'v4', mapName: 'de_train', action: 'DECIDER', teamId: null, status: 'UPCOMING' },
  ];

  assert.deepEqual(
    resolveRadarHeaderMeta('de_mirage', vetoSteps, TEST_TEAMS),
    { leftLabel: 'PLAYING ON MIRAGE', rightLabel: 'BET PICK' },
  );
  assert.deepEqual(
    resolveRadarHeaderMeta('de_nuke', vetoSteps, TEST_TEAMS),
    { leftLabel: 'PLAYING ON NUKE', rightLabel: 'ALP PICK' },
  );
  assert.deepEqual(
    resolveRadarHeaderMeta('train', vetoSteps, TEST_TEAMS),
    { leftLabel: 'PLAYING ON TRAIN', rightLabel: 'DECIDER' },
  );
  assert.deepEqual(
    resolveRadarHeaderMeta('de_ancient', vetoSteps, TEST_TEAMS),
    { leftLabel: 'PLAYING ON ANCIENT', rightLabel: '' },
  );
  assert.deepEqual(
    resolveRadarHeaderMeta('de_nuke_lower', vetoSteps, TEST_TEAMS),
    { leftLabel: 'PLAYING ON NUKE', rightLabel: 'ALP PICK' },
  );
  assert.deepEqual(
    resolveRadarHeaderMeta('Vertigo (Upper)', vetoSteps, TEST_TEAMS),
    { leftLabel: 'PLAYING ON VERTIGO', rightLabel: '' },
  );
});


test('resolveStandbyNowPlayingTrack drives Starting Soon Now Playing directly from Broadcast Music Deck tracks', () => {
  const waitTrack1: MusicTrack = {
    id: 'trk-wait-1',
    category: 'STREAM_WAIT',
    title: 'Opening Pulse',
    url: '/uploads/wait1.mp3',
    trackName: 'OPENING PULSE',
    trackAuthor: 'DJ STAGEX',
  };
  const timeoutTrack: MusicTrack = {
    id: 'trk-to-1',
    category: 'TACTICAL_TIMEOUT',
    title: 'Tactical Pause',
    url: '/uploads/to1.mp3',
    trackName: 'TACTICAL PAUSE',
    trackAuthor: 'ARENA AUDIO',
  };

  // 1. Active playing track wins
  assert.deepEqual(
    resolveStandbyNowPlayingTrack({
      ...DEFAULT_AUDIO_CONFIG,
      tracks: [waitTrack1, timeoutTrack],
      currentTrackId: 'trk-to-1',
      isPlaying: true,
    }),
    { trackName: 'TACTICAL PAUSE', trackAuthor: 'ARENA AUDIO' },
  );

  // 2. Paused current STREAM_WAIT track still displays
  assert.deepEqual(
    resolveStandbyNowPlayingTrack({
      ...DEFAULT_AUDIO_CONFIG,
      tracks: [waitTrack1, timeoutTrack],
      currentTrackId: 'trk-wait-1',
      isPlaying: false,
    }),
    { trackName: 'OPENING PULSE', trackAuthor: 'DJ STAGEX' },
  );

  // 3. Paused non-STREAM_WAIT falls back to first STREAM_WAIT track
  assert.deepEqual(
    resolveStandbyNowPlayingTrack({
      ...DEFAULT_AUDIO_CONFIG,
      tracks: [waitTrack1, timeoutTrack],
      currentTrackId: 'trk-to-1',
      isPlaying: false,
    }),
    { trackName: 'OPENING PULSE', trackAuthor: 'DJ STAGEX' },
  );

  // 4. Empty playlist returns blank trackName & trackAuthor (zero hardcoded fallback)
  assert.deepEqual(
    resolveStandbyNowPlayingTrack({
      ...DEFAULT_AUDIO_CONFIG,
      tracks: [],
      currentTrackId: null,
      isPlaying: false,
    }),
    { trackName: '', trackAuthor: '' },
  );

  // 5. Reassigning STARTING_SOON to a custom category resolves tracks from that category
  const customBreakTrack: MusicTrack = {
    id: 'trk-chill-1',
    category: 'CUSTOM_CHILL',
    title: 'Midnight Lobby',
    url: '/uploads/chill1.mp3',
    trackName: 'MIDNIGHT LOBBY',
    trackAuthor: 'CHILL DECK',
  };
  assert.deepEqual(
    resolveStandbyNowPlayingTrack({
      ...DEFAULT_AUDIO_CONFIG,
      categories: normalizeMusicCategories([
        {
          id: 'CUSTOM_CHILL',
          label: 'Chill Break',
          shortLabel: 'Chill',
          scenes: ['STARTING_SOON'],
        },
      ]),
      tracks: [waitTrack1, customBreakTrack],
      currentTrackId: null,
      isPlaying: false,
    }),
    { trackName: 'MIDNIGHT LOBBY', trackAuthor: 'CHILL DECK' },
  );
});

test('advanceGsiStatsTracker accumulates multi-round ADR, K/D, HS%, and top Signature Weapon across maps and resets cleanly', () => {
  assert.equal(normalizeKillWeaponKey('weapon_m4a1_silencer'), 'm4a1_silencer');
  assert.equal(normalizeKillWeaponKey('weapon_ak47'), 'ak47');
  assert.equal(normalizeKillWeaponKey('weapon_flashbang'), null);

  const sid = '76561198000000777';
  let tracker = createInitialGsiStatsTracker();

  // Warmup must be ignored completely
  tracker = advanceGsiStatsTracker(tracker, {
    map: { name: 'de_mirage', phase: 'warmup', round: 0 },
    round: { phase: 'live' },
    allplayers: {
      [sid]: {
        name: 'star',
        team: 'CT',
        state: { health: 100, round_totaldmg: 250, round_killhs: 2 },
        match_stats: { kills: 3, deaths: 1 },
        weapons: { w0: { name: 'weapon_awp', state: 'active' } },
      },
    },
  });
  assert.equal(Object.keys(tracker.cursors).length, 0);

  // Round 1: 2 kills (1 HS) with M4A1-S, 145 damage
  tracker = advanceGsiStatsTracker(tracker, {
    map: { name: 'de_mirage', phase: 'live', round: 0 },
    round: { phase: 'live' },
    allplayers: {
      [sid]: {
        name: 'star',
        team: 'CT',
        state: { health: 100, round_totaldmg: 145, round_killhs: 1 },
        match_stats: { kills: 2, deaths: 0 },
        weapons: { w0: { name: 'weapon_m4a1_silencer', state: 'active' } },
      },
    },
  });
  tracker = advanceGsiStatsTracker(tracker, {
    map: { name: 'de_mirage', phase: 'live', round: 0 },
    round: { phase: 'over' },
    allplayers: {
      [sid]: {
        name: 'star',
        team: 'CT',
        state: { health: 80, round_totaldmg: 145, round_killhs: 1 },
        match_stats: { kills: 2, deaths: 0 },
        weapons: { w0: { name: 'weapon_m4a1_silencer', state: 'active' } },
      },
    },
  });

  // Round 2: 2 more kills (both HS) with AK-47, 156 damage, 1 death
  tracker = advanceGsiStatsTracker(tracker, {
    map: { name: 'de_mirage', phase: 'live', round: 1 },
    round: { phase: 'freezetime' },
    allplayers: {
      [sid]: {
        name: 'star',
        team: 'CT',
        state: { health: 100, round_totaldmg: 0, round_killhs: 0 },
        match_stats: { kills: 2, deaths: 0 },
        weapons: { w0: { name: 'weapon_ak47', state: 'active' } },
      },
    },
  });
  tracker = advanceGsiStatsTracker(tracker, {
    map: { name: 'de_mirage', phase: 'live', round: 1 },
    round: { phase: 'live' },
    allplayers: {
      [sid]: {
        name: 'star',
        team: 'CT',
        state: { health: 100, round_totaldmg: 156, round_killhs: 2 },
        match_stats: { kills: 4, deaths: 1 },
        weapons: { w0: { name: 'weapon_ak47', state: 'active' } },
      },
    },
  });
  tracker = advanceGsiStatsTracker(tracker, {
    map: { name: 'de_mirage', phase: 'live', round: 1 },
    round: { phase: 'over' },
    allplayers: {
      [sid]: {
        name: 'star',
        team: 'CT',
        state: { health: 0, round_totaldmg: 156, round_killhs: 2 },
        match_stats: { kills: 4, deaths: 1 },
        weapons: { w0: { name: 'weapon_ak47', state: 'active' } },
      },
    },
  });

  // Map 2 rollover (scoreboard resets on de_inferno, must preserve Mirage totals + add Inferno)
  tracker = advanceGsiStatsTracker(tracker, {
    map: { name: 'de_inferno', phase: 'live', round: 0 },
    round: { phase: 'live' },
    allplayers: {
      [sid]: {
        name: 'star',
        team: 'T',
        state: { health: 100, round_totaldmg: 100, round_killhs: 1 },
        match_stats: { kills: 2, deaths: 1 },
        weapons: { w0: { name: 'weapon_ak47', state: 'active' } },
      },
    },
  });
  tracker = advanceGsiStatsTracker(tracker, {
    map: { name: 'de_inferno', phase: 'live', round: 0 },
    round: { phase: 'over' },
    allplayers: {
      [sid]: {
        name: 'star',
        team: 'T',
        state: { health: 50, round_totaldmg: 100, round_killhs: 1 },
        match_stats: { kills: 2, deaths: 1 },
        weapons: { w0: { name: 'weapon_ak47', state: 'active' } },
      },
    },
  });

  const statsMap = getTrackerComputedStats(tracker);
  const computed = statsMap[sid];
  assert.ok(computed);
  assert.equal(computed.statKills, 6);
  assert.equal(computed.statDeaths, 2);
  assert.equal(computed.statHeadshots, 4);
  assert.equal(computed.statDamage, 401);
  assert.equal(computed.statRoundsPlayed, 3);
  assert.equal(computed.statAdr, 133.7); // 401 / 3 = 133.666 -> 133.7
  assert.equal(computed.statKd, 3.0); // 6 / 2 = 3.00
  assert.equal(computed.statHsPercent, 67); // 4 / 6 = 66.66% -> 67
  assert.equal(computed.signatureWeapon, 'ak47'); // 4 AK kills vs 2 M4A1-S kills
  assert.equal(resolveTopSignatureWeapon({ m4a1_silencer: 5, knife: 10 }), 'm4a1_silencer');

  const mergedPlayers = mergeGsiStatsIntoPlayers(
    [
      {
        steamId64: sid,
        alias: 'star',
        realName: 'Star',
        teamId: 'team-alpha',
        country: 'SE',
        role: 'Rifler',
      },
    ],
    statsMap,
  );
  assert.equal(mergedPlayers[0].statAdr, 133.7);
  assert.equal(mergedPlayers[0].signatureWeapon, 'ak47');

  const clearedPlayers = resetPlayersGsiStats(mergedPlayers, sid);
  assert.equal(clearedPlayers[0].statAdr, 0);
  assert.equal(clearedPlayers[0].statKills, 0);
  assert.equal(clearedPlayers[0].statKd, 0);

  const clearedTracker = resetGsiStatsTracker(tracker, sid);
  assert.equal(clearedTracker.cursors[sid], undefined);
});

import {
  createInitialConsecutiveWinTracker,
  stepConsecutiveWinTracker,
  getOnFireStreakTier,
  computeUpdatedWinStreaks,
  formatEquipValueUsd,
  formatLossBonusUsd,
  formatMoneyUsd,
} from './stagexLogic';

test('stepConsecutiveWinTracker activates On Fire strictly at 5+ consecutive wins and never from total score >= 5', () => {
  let tracker = createInitialConsecutiveWinTracker();

  // Start match at 0-0 freezetime
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 0,
    tScore: 0,
    teamASide: 'CT',
    roundPhase: 'freezetime',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 0);
  assert.equal(tracker.teamBConsecutiveWins, 0);

  // CT wins 4 straight rounds (4-0)
  for (let r = 1; r <= 4; r += 1) {
    ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
      ctScore: r,
      tScore: 0,
      teamASide: 'CT',
      roundPhase: 'over',
      roundWinTeam: 'CT',
    }));
    // Repeated round-over GSI ticks must NOT double-count
    ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
      ctScore: r,
      tScore: 0,
      teamASide: 'CT',
      roundPhase: 'over',
      roundWinTeam: 'CT',
    }));
    ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
      ctScore: r,
      tScore: 0,
      teamASide: 'CT',
      roundPhase: 'freezetime',
    }));
  }
  assert.equal(tracker.teamAConsecutiveWins, 4);
  assert.equal(getOnFireStreakTier(tracker.teamAConsecutiveWins).isOnFire, false);

  // T wins round 5 -> 4-1: CT streak resets immediately to 0, T is 1
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 4,
    tScore: 1,
    teamASide: 'CT',
    roundPhase: 'over',
    roundWinTeam: 'T',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 0);
  assert.equal(tracker.teamBConsecutiveWins, 1);

  // CT wins round 6 -> 5-1: total map score is 5, but consecutiveWins is ONLY 1 -> MUST NOT ignite!
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 5,
    tScore: 1,
    teamASide: 'CT',
    roundPhase: 'over',
    roundWinTeam: 'CT',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 1);
  assert.equal(tracker.teamBConsecutiveWins, 0);
  assert.equal(getOnFireStreakTier(tracker.teamAConsecutiveWins).isOnFire, false);

  // CT wins 4 more straight rounds (6-1, 7-1, 8-1, 9-1) -> consecutiveWins reaches 5 -> On Fire IGNITES!
  for (let ct = 6; ct <= 9; ct += 1) {
    ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
      ctScore: ct,
      tScore: 1,
      teamASide: 'CT',
      roundPhase: 'freezetime',
    }));
    ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
      ctScore: ct,
      tScore: 1,
      teamASide: 'CT',
      roundPhase: 'over',
      roundWinTeam: 'CT',
    }));
  }
  assert.equal(tracker.teamAConsecutiveWins, 5);
  assert.equal(getOnFireStreakTier(tracker.teamAConsecutiveWins).isOnFire, true);

  // T wins 1 round (9-2) -> CT extinguishes immediately!
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 9,
    tScore: 2,
    teamASide: 'CT',
    roundPhase: 'over',
    roundWinTeam: 'T',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 0);
  assert.equal(tracker.teamBConsecutiveWins, 1);
  assert.equal(getOnFireStreakTier(tracker.teamAConsecutiveWins).isOnFire, false);
});

test('stepConsecutiveWinTracker & computeUpdatedWinStreaks never fabricate On Fire on mid-match hydration jumps', () => {
  // Mid-match join at 5-3 or 6-0 directly
  const midJoin = stepConsecutiveWinTracker(createInitialConsecutiveWinTracker(), {
    ctScore: 5,
    tScore: 3,
    teamASide: 'CT',
    roundPhase: 'live',
  });
  assert.equal(midJoin.state.teamAConsecutiveWins, 0);
  assert.equal(midJoin.state.teamBConsecutiveWins, 0);

  const jumpFromZero = computeUpdatedWinStreaks({
    prevCtScore: 0,
    prevTScore: 0,
    nextCtScore: 5,
    nextTScore: 3,
    teamASide: 'CT',
    prevTeamAStreak: 0,
    prevTeamBStreak: 0,
  });
  assert.equal(jumpFromZero.teamAWinStreak, 0);
  assert.equal(jumpFromZero.teamBWinStreak, 0);
});

test('stepConsecutiveWinTracker handles phase=over before score increment without double-counting', () => {
  let tracker = createInitialConsecutiveWinTracker();
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 0,
    tScore: 0,
    teamASide: 'CT',
    roundPhase: 'live',
  }));
  // Over arrives at 0-0 with winTeam CT
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 0,
    tScore: 0,
    teamASide: 'CT',
    roundPhase: 'over',
    roundWinTeam: 'CT',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 1);

  // Next tick updates ctScore to 1 while still in over -> MUST NOT double-count to 2!
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 1,
    tScore: 0,
    teamASide: 'CT',
    roundPhase: 'over',
    roundWinTeam: 'CT',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 1);

  // Match reset 0-0 clears streak to 0
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 0,
    tScore: 0,
    teamASide: 'CT',
    roundPhase: 'freezetime',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 0);
  assert.equal(tracker.teamBConsecutiveWins, 0);
});

test('validateBrollVideoUrl rejects browser blob: URLs and accepts valid upload paths', () => {
  const blobCheck = validateBrollVideoUrl('blob:http://localhost:3000/test');
  assert.equal(blobCheck.valid, false);
  assert.ok(blobCheck.reason?.toLowerCase().includes('blob:'));

  assert.equal(validateBrollVideoUrl('/uploads/clip.mp4').valid, true);
});

test('parseRawGsiPayload preserves bombPosition when bomb.state is dropped and clears on carried/freezetime', () => {
  const base = createInitialLiveTelemetry('de_nuke');
  const dropped = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032, name: 'Counter-Strike 2' },
      map: { name: 'de_nuke', phase: 'live', round: 4 },
      round: { phase: 'live', bomb: 'dropped' },
      bomb: { state: 'dropped', position: '-500.0, -300.0, -400.0' },
    },
    base,
    1000,
  );
  assert.equal(dropped.round.bombState, null);
  assert.deepEqual(dropped.round.bombPosition, { x: -500, y: -300, z: -400 });

  const carried = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032, name: 'Counter-Strike 2' },
      map: { name: 'de_nuke', phase: 'live', round: 4 },
      round: { phase: 'live' },
      bomb: { state: 'carried', position: '-400.0, -250.0, -400.0' },
    },
    dropped,
    2000,
  );
  assert.equal(carried.round.bombPosition, null);

  const planted = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032, name: 'Counter-Strike 2' },
      map: { name: 'de_nuke', phase: 'live', round: 4 },
      round: { phase: 'live', bomb: 'planted' },
      bomb: { state: 'planted', position: '600.0, -500.0, -400.0', countdown: '30.0' },
    },
    carried,
    3000,
  );
  assert.equal(planted.round.bombState, 'planted');
  assert.deepEqual(planted.round.bombPosition, { x: 600, y: -500, z: -400 });
});

test('absolute-zero empty state defaults initialize with zero built-in teams, players, fixtures, veto steps, or branding strings', () => {
  assert.deepEqual(DEFAULT_TEAMS, []);
  assert.deepEqual(DEFAULT_PLAYERS, []);
  assert.deepEqual(DEFAULT_FIXTURES, []);
  assert.deepEqual(DEFAULT_VETO_STEPS, []);
  assert.equal(DEFAULT_TOURNAMENT.name, '');
  assert.equal(DEFAULT_TOURNAMENT.season, '');
  assert.equal(DEFAULT_TOURNAMENT.prizePool, '');
  assert.equal(DEFAULT_TOURNAMENT.location, '');
  assert.deepEqual(DEFAULT_TOURNAMENT.groups, []);
  assert.equal(DEFAULT_BRANDING.tournamentTitle, '');
  assert.equal(DEFAULT_BRANDING.stageSubtitle, '');
  assert.equal(DEFAULT_BRANDING.sponsorName, '');
  assert.equal(DEFAULT_BRANDING.sponsorLogoUrl, '');
  assert.deepEqual(DEFAULT_BRANDING.sponsorLogos, []);
});

test('parseRawGsiPayload tracks roundKills during live/over and resets to 0 on freezetime, warmup, round change, and map change', () => {
  const sid = '76561198000000888';
  const base = createInitialLiveTelemetry('de_mirage');

  const liveWithKills = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032, name: 'Counter-Strike 2' },
      map: { name: 'de_mirage', phase: 'live', round: 3 },
      round: { phase: 'live' },
      allplayers: {
        [sid]: {
          name: 'rifler1',
          team: 'CT',
          observer_slot: 1,
          state: { health: 100, armor: 100, helmet: true, round_kills: 3 },
          match_stats: { kills: 7, assists: 1, deaths: 2 },
        },
      },
    },
    base,
    1000,
  );
  assert.equal(liveWithKills.players.find((p) => p.steamId64 === sid)?.roundKills, 3);

  const nextFreezetime = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032, name: 'Counter-Strike 2' },
      map: { name: 'de_mirage', phase: 'live', round: 4 },
      round: { phase: 'freezetime' },
      allplayers: {
        [sid]: {
          name: 'rifler1',
          team: 'CT',
          observer_slot: 1,
          state: { health: 100, armor: 100, helmet: true, round_kills: 3 },
          match_stats: { kills: 7, assists: 1, deaths: 2 },
        },
      },
    },
    liveWithKills,
    2000,
  );
  assert.equal(nextFreezetime.players.find((p) => p.steamId64 === sid)?.roundKills, 0);

  const warmupState = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032, name: 'Counter-Strike 2' },
      map: { name: 'de_mirage', phase: 'warmup', round: 0 },
      round: { phase: 'live' },
      allplayers: {
        [sid]: {
          name: 'rifler1',
          team: 'CT',
          observer_slot: 1,
          state: { health: 100, armor: 100, helmet: true, round_kills: 4 },
          match_stats: { kills: 7, assists: 1, deaths: 2 },
        },
      },
    },
    liveWithKills,
    3000,
  );
  assert.equal(warmupState.players.find((p) => p.steamId64 === sid)?.roundKills, 0);

  const mapChangeState = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 14032, name: 'Counter-Strike 2' },
      map: { name: 'de_inferno', phase: 'live', round: 0 },
      round: { phase: 'live' },
      allplayers: {
        [sid]: {
          name: 'rifler1',
          team: 'CT',
          observer_slot: 1,
          state: { health: 100, armor: 100, helmet: true, round_kills: 2 },
          match_stats: { kills: 0, assists: 0, deaths: 0 },
        },
      },
    },
    liveWithKills,
    4000,
  );
  assert.equal(mapChangeState.players.find((p) => p.steamId64 === sid)?.roundKills, 0);
});

test('isHalfSwitchBoundaryRound and evaluateAutoSideSwap swap sides once at MR12/MR15 halftime & OT half switches and prevent double-swaps', () => {
  assert.equal(isHalfSwitchBoundaryRound(11, 'CS2_MR12'), false);
  assert.equal(isHalfSwitchBoundaryRound(12, 'CS2_MR12'), true);
  assert.equal(isHalfSwitchBoundaryRound(24, 'CS2_MR12'), false);
  assert.equal(isHalfSwitchBoundaryRound(27, 'CS2_MR12'), true);
  assert.equal(isHalfSwitchBoundaryRound(30, 'CS2_MR12'), true);

  assert.equal(isHalfSwitchBoundaryRound(12, 'CSGO_MR15'), false);
  assert.equal(isHalfSwitchBoundaryRound(15, 'CSGO_MR15'), true);
  assert.equal(isHalfSwitchBoundaryRound(33, 'CSGO_MR15'), true);
  assert.equal(isHalfSwitchBoundaryRound(36, 'CSGO_MR15'), true);

  let tracker = createInitialAutoSideSwapTracker();

  const r11 = evaluateAutoSideSwap(tracker, {
    mapName: 'de_mirage',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 11,
    ctScore: 6,
    tScore: 5,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'CT',
  });
  assert.equal(r11.swapped, false);
  assert.equal(r11.nextTeamASide, 'CT');
  tracker = r11.tracker;

  const r12First = evaluateAutoSideSwap(tracker, {
    mapName: 'de_mirage',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 12,
    ctScore: 7,
    tScore: 5,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'CT',
  });
  assert.equal(r12First.swapped, true);
  assert.equal(r12First.nextTeamASide, 'T');
  tracker = r12First.tracker;

  const r12Dup = evaluateAutoSideSwap(tracker, {
    mapName: 'de_mirage',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 12,
    ctScore: 7,
    tScore: 5,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'T',
  });
  assert.equal(r12Dup.swapped, false);
  assert.equal(r12Dup.nextTeamASide, 'T');
  tracker = r12Dup.tracker;

  const r12ManualOverride = evaluateAutoSideSwap(tracker, {
    mapName: 'de_mirage',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 12,
    ctScore: 7,
    tScore: 5,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'CT',
  });
  assert.equal(r12ManualOverride.swapped, false);
  assert.equal(r12ManualOverride.nextTeamASide, 'CT');
  tracker = r12ManualOverride.tracker;

  const r27Ot = evaluateAutoSideSwap(tracker, {
    mapName: 'de_mirage',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 27,
    ctScore: 14,
    tScore: 13,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'T',
  });
  assert.equal(r27Ot.swapped, true);
  assert.equal(r27Ot.nextTeamASide, 'CT');
  tracker = r27Ot.tracker;

  const nextMapR12 = evaluateAutoSideSwap(tracker, {
    mapName: 'de_inferno',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 12,
    ctScore: 6,
    tScore: 6,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'CT',
  });
  assert.equal(nextMapR12.swapped, true);
  assert.equal(nextMapR12.nextTeamASide, 'T');
});

test('normalizeImportedTournamentDb accepts wrapped data objects, tournaments array, optional fixtures, and legacy fields', () => {
  const wrappedLegacyJson = {
    data: {
      tournaments: [
        {
          id: 'tour-open-1',
          name: 'Nordic Open 2026',
          season: 'Autumn',
          location: 'Oslo',
          prizePool: '$100,000',
        },
      ],
      teams: [
        { id: 't-a', name: 'Aurora Five', tag: 'AUR', logo: 'https://cdn.example.com/aur.png', color: '#38BDF8' },
        { id: 't-b', name: 'Obsidian Core', tag: 'OBS', logo: 'https://cdn.example.com/obs.png', color: '#F59E0B' },
      ],
      players: [
        {
          steamid: '76561198000001111',
          name: 'kestrel',
          teamId: 't-a',
          photoUrl: 'https://cdn.example.com/kestrel.png',
          adr: 89.4,
          kd: 1.24,
          hsPercent: 56,
          rating: 1.28,
        },
      ],
      sponsors: [
        { id: 'sp-1', name: 'HyperLink', logoUrl: 'https://cdn.example.com/hl.png' },
      ],
    },
  };

  const normalized = normalizeImportedTournamentDb(wrappedLegacyJson);
  assert.equal(normalized.teams.length, 2);
  assert.equal(normalized.teams[0].shortName, 'AUR');
  assert.equal(normalized.teams[0].logoUrl, 'https://cdn.example.com/aur.png');
  assert.equal(normalized.players.length, 1);
  assert.equal(normalized.players[0].steamId64, '76561198000001111');
  assert.equal(normalized.players[0].alias, 'kestrel');
  assert.equal(normalized.players[0].avatarUrl, 'https://cdn.example.com/kestrel.png');
  assert.equal(normalized.players[0].statAdr, 89.4);
  assert.equal(normalized.players[0].statRating, 1.28);
  assert.equal(normalized.tournament.name, 'Nordic Open 2026');
  assert.equal(normalized.branding.sponsorLogos?.length, 1);
  assert.equal(normalized.fixtures.length, 0);

  const counts = countImportedDbSummary(normalized);
  assert.deepEqual(counts, { teams: 2, players: 1, tournaments: 1, fixtures: 0 });
  assert.equal(
    formatDbImportSummaryToast(counts),
    'Database imported: 2 teams, 1 player, 1 tournament',
  );
});

test('purgeLegacySeedEntries strips built-in placeholder teams, players, and branding while preserving user data', () => {
  const baseSnapshot = buildExportTournamentDb({
    tournament: {
      ...DEFAULT_TOURNAMENT,
      name: 'STAGEX CHAMPIONSHIP',
    },
    teams: [
      { id: 'team-1', name: 'Team Spirit', shortName: 'TS', logoUrl: '', primaryColor: '#38BDF8', country: '' },
      { id: 'team-2', name: 'Team Falcons', shortName: 'FLC', logoUrl: '', primaryColor: '#10B981', country: '' },
      { id: 'team-1795002050148-zib', name: 'Legacy Seed Team', shortName: 'LGC', logoUrl: '', primaryColor: '#38BDF8', country: '' },
      { id: 'team-user', name: 'Custom Roster', shortName: 'CST', logoUrl: '', primaryColor: '#F59E0B', country: '' },
    ],
    players: [
      { steamId64: '76561198000000099', alias: 'StarPro', realName: 'Alex Star', teamId: 'team-1', country: '', role: 'Rifler' },
      { steamId64: '76561198000000100', alias: 'CustomPlayer', realName: 'Jordan', teamId: 'team-user', country: '', role: 'Rifler' },
    ],
    fixtures: [],
    activeFixtureId: null,
    matchConfig: TEST_MATCH_CONFIG,
    overlayFlags: {
      showRadar: true,
      showVetoBar: true,
      showLowerThird: false,
      lowerThirdHeadline: '',
      lowerThirdSubtext: '',
    },
    branding: {
      ...DEFAULT_BRANDING,
      tournamentTitle: 'STAGEX CHAMPIONSHIP',
      sponsorName: 'STAGEX PARTNER',
    },
    breakTimer: { ...DEFAULT_BREAK_TIMER },
    autoDirector: { ...DEFAULT_AUTO_DIRECTOR },
    activeScene: 'IN_GAME_HUD',
    sceneSettings: {
      ...DEFAULT_SCENE_SETTINGS,
      standingsViewMode: 'STANDINGS',
      spotlightSteamId64: '76561198000000099',
      spotlightWeaponKey: 'ak47',
      winnerMode: 'MAP_WINNER',
      winnerTeamOverride: 'AUTO',
      winnerCustomLabel: 'CHAMPIONS',
    },
    audioConfig: {
      tracks: [],
      activeCategory: 'STREAM_WAIT',
      currentTrackId: null,
      isPlaying: false,
      loop: true,
      shuffle: false,
      masterVolume: 0.8,
      fadeOutNonce: 0,
      autoPlayPhaseTracks: true,
      muteLocalPreview: true,
      autoPlayOnStartingSoon: true,
      autoPlayOnWinnerScene: true,
      autoPlayOnTimeout: true,
      stingerVideoUrl: '',
      stingerFileName: '',
      stingerDurationSec: 5,
      stingerCutPointMs: 0,
      stingerAutoSync: false,
      stingerHasAudio: false,
      stingerTriggerNonce: 0,
      pistolRoundAutoStinger: false,
      pistolRoundStingerMode: 'CUSTOM_STINGER',
      halftimeFormat: 'CS2_MR12',
    },
  });

  const result = purgeLegacySeedEntries(baseSnapshot);

  assert.equal(result.didPurge, true);
  assert.equal(result.cleaned.teams.length, 1);
  assert.equal(result.cleaned.teams[0].id, 'team-user');
  assert.equal(result.cleaned.players.length, 1);
  assert.equal(result.cleaned.players[0].alias, 'CustomPlayer');
  assert.equal(result.cleaned.tournament.name, '');
  assert.equal(result.cleaned.branding.tournamentTitle, '');
  assert.equal(result.cleaned.branding.sponsorName, '');
  assert.equal(result.cleaned.sceneSettings.spotlightSteamId64, '');
});

import { formatSingleMinuteCountdown, isRoundClockWarningActive } from './stagexLogic';

test('formatSingleMinuteCountdown formats M:SS with single-digit minutes down to 0:00', () => {
  assert.equal(formatSingleMinuteCountdown(115), '1:55');
  assert.equal(formatSingleMinuteCountdown(65.9), '1:06');
  assert.equal(formatSingleMinuteCountdown(65), '1:05');
  assert.equal(formatSingleMinuteCountdown(45), '0:45');
  assert.equal(formatSingleMinuteCountdown(10.9), '0:11');
  assert.equal(formatSingleMinuteCountdown(10), '0:10');
  assert.equal(formatSingleMinuteCountdown(9.1), '0:10');
  assert.equal(formatSingleMinuteCountdown(0.2), '0:01');
  assert.equal(formatSingleMinuteCountdown(0), '0:00');
  assert.equal(formatSingleMinuteCountdown(-4), '0:00');
});

test('isRoundClockWarningActive switches red at <=10s and returns white above 10s or at idle 0:00', () => {
  assert.equal(
    isRoundClockWarningActive({
      remainingSeconds: 11.1,
      roundPhase: 'live',
      mapPhase: 'live',
      hasLiveSignal: true,
    }),
    false,
  );
  assert.equal(
    isRoundClockWarningActive({
      remainingSeconds: 10.1,
      roundPhase: 'live',
      mapPhase: 'live',
      hasLiveSignal: true,
    }),
    false,
  );
  assert.equal(
    isRoundClockWarningActive({
      remainingSeconds: 10,
      roundPhase: 'live',
      mapPhase: 'live',
      hasLiveSignal: true,
    }),
    true,
  );
  assert.equal(
    isRoundClockWarningActive({
      remainingSeconds: 0.4,
      roundPhase: 'live',
      mapPhase: 'live',
      hasLiveSignal: true,
    }),
    true,
  );
  // Stays red down to 0:00 at the end of a round
  assert.equal(
    isRoundClockWarningActive({
      remainingSeconds: 0,
      roundPhase: 'over',
      mapPhase: 'live',
      hasLiveSignal: true,
    }),
    true,
  );
  // Stays white when initialized at 0:00 in idle/warmup
  assert.equal(
    isRoundClockWarningActive({
      remainingSeconds: 0,
      roundPhase: 'freezetime',
      mapPhase: 'warmup',
      hasLiveSignal: false,
    }),
    false,
  );
  // Resets back to white on next phase > 10s
  assert.equal(
    isRoundClockWarningActive({
      remainingSeconds: 15,
      roundPhase: 'freezetime',
      mapPhase: 'live',
      hasLiveSignal: true,
    }),
    false,
  );
});

test('sanitizeOverlayFlags defaults and preserves mapsPanelLogoMode (ORIGINAL, MONO_WHITE, MONO_BLACK)', () => {
  assert.equal(sanitizeOverlayFlags(undefined).mapsPanelLogoMode, 'ORIGINAL');
  assert.equal(
    sanitizeOverlayFlags({ mapsPanelLogoMode: 'MONO_WHITE' }).mapsPanelLogoMode,
    'MONO_WHITE',
  );
  assert.equal(
    sanitizeOverlayFlags({ mapsPanelLogoMode: 'MONO_BLACK' }).mapsPanelLogoMode,
    'MONO_BLACK',
  );
  assert.equal(
    sanitizeOverlayFlags({ mapsPanelLogoMode: 'ORIGINAL' }).mapsPanelLogoMode,
    'ORIGINAL',
  );
  assert.equal(
    sanitizeOverlayFlags({ mapsPanelLogoMode: 'INVALID' as never }).mapsPanelLogoMode,
    'ORIGINAL',
  );
});

import { isScoreboardWingExpanded, resolveScoreboardShortTag } from './stagexLogic';

test('resolveScoreboardShortTag prioritizes short 2-4 letter tags over displayShortName full names', () => {
  assert.equal(
    resolveScoreboardShortTag({
      name: 'Astralis',
      shortName: 'AST',
      displayShortName: 'ASTRALIS',
    }),
    'AST',
  );
  assert.equal(
    resolveScoreboardShortTag({
      name: 'Cloud9',
      shortName: 'C9',
      displayShortName: 'CLOUD9',
    }),
    'C9',
  );
  assert.equal(
    resolveScoreboardShortTag({
      name: 'Natus Vincere',
      shortName: 'NAVI',
      displayShortName: 'NAVI',
    }),
    'NAVI',
  );
  // Fallback when no shortName tag is set: first 3-4 uppercase letters
  assert.equal(
    resolveScoreboardShortTag({
      name: 'Astralis',
      shortName: '',
      displayShortName: 'ASTRALIS',
    }),
    'AST',
  );
  assert.equal(
    resolveScoreboardShortTag({
      name: 'FaZe Clan',
      shortName: '',
      displayShortName: '',
    }),
    'FAZE',
  );
  assert.equal(
    resolveScoreboardShortTag({
      name: 'Astralis',
      shortName: 'ASTRALIS',
      displayShortName: 'ASTRALIS',
    }),
    'ASTR',
  );
});

test('isScoreboardWingExpanded expands only during freezetime/warmup and retracts during live/over', () => {
  assert.equal(isScoreboardWingExpanded('freezetime', 'live'), true);
  assert.equal(isScoreboardWingExpanded('freezetime', 'warmup'), true);
  assert.equal(isScoreboardWingExpanded('warmup', 'warmup'), true);
  assert.equal(isScoreboardWingExpanded(undefined, 'warmup'), true);
  assert.equal(isScoreboardWingExpanded('live', 'live'), false);
  assert.equal(isScoreboardWingExpanded('live', 'warmup'), false);
  assert.equal(isScoreboardWingExpanded('over', 'live'), false);
  assert.equal(isScoreboardWingExpanded('over', 'warmup'), false);
});

import {
  buildScoreboardEyebrowContent,
  computeFocusedNameplateZone,
  computeHorizontalSquareWarpScaleX,
  computeUnifiedBlockScaleX,
} from './stagexLogic';

test('computeHorizontalSquareWarpScaleX preserves 3px edge clearance without shrinking when text already fits', () => {
  // 255px wing -> 249px max unwarped width (3px free left + 3px free right)
  assert.equal(computeHorizontalSquareWarpScaleX(200, 255, 3), 1);
  assert.equal(computeHorizontalSquareWarpScaleX(249, 255, 3), 1);

  // Overflowing text scales purely horizontally so scaledWidth === availableWidth - 6
  const scaleBadNews = computeHorizontalSquareWarpScaleX(300, 255, 3);
  assert.equal(scaleBadNews, 0.83);
  assert.equal(Math.round(300 * scaleBadNews), 249);
});

test('computeUnifiedBlockScaleX warps entire multi-line block together using minimum line scale', () => {
  // Line 1 ("TECHNICAL") fits cleanly (scale 1), Line 2 ("VERY LONG SUBTITLE") needs 0.68 -> whole block uses 0.68
  const line1Scale = computeHorizontalSquareWarpScaleX(90, 187.4, 10);
  const line2Scale = computeHorizontalSquareWarpScaleX(246, 187.4, 10);
  assert.equal(line1Scale, 1);
  assert.ok(line2Scale < 1);
  assert.equal(computeUnifiedBlockScaleX([line1Scale, line2Scale]), line2Scale);

  // Side player card 102.6px name boundary (0px side padding)
  assert.equal(computeHorizontalSquareWarpScaleX(88, 102.6, 0), 1);
  const longAliasScale = computeHorizontalSquareWarpScaleX(160, 102.6, 0);
  assert.equal(longAliasScale, 0.6412);
  assert.ok(160 * longAliasScale <= 102.65);
});

test('computeFocusedNameplateZone and Tier 1 (17.5px) / Tier 2 (5px) horizontal square warp preserve exact free zones', () => {
  // Tier 1: Spectated Player Bar with flag on right (30px flag at right: 10px -> flagLeftEdge = 220px)
  const withFlag = computeFocusedNameplateZone(true);
  assert.equal(withFlag.flagLeftEdgePx, 220);
  assert.equal(withFlag.activeZoneWidthPx, 220);
  assert.equal(withFlag.sideClearancePx, 17.5);
  assert.equal(withFlag.maxUnwarpedTextWidthPx, 185);

  // Short alias fits without scaling; long alias squeezes into 185px (17.5px from x=0 & 17.5px from x=220)
  assert.equal(computeHorizontalSquareWarpScaleX(185, withFlag.activeZoneWidthPx, withFlag.sideClearancePx), 1);
  const scaleWithFlag = computeHorizontalSquareWarpScaleX(250, withFlag.activeZoneWidthPx, withFlag.sideClearancePx);
  assert.equal(scaleWithFlag, 0.74);
  assert.equal(Math.round(250 * scaleWithFlag), 185);

  // Tier 1: Spectated Player Bar without flag -> full 260px nameplate zone (max unwarped width = 225px, 17.5px each side)
  const withoutFlag = computeFocusedNameplateZone(false);
  assert.equal(withoutFlag.flagLeftEdgePx, 260);
  assert.equal(withoutFlag.activeZoneWidthPx, 260);
  assert.equal(withoutFlag.sideClearancePx, 17.5);
  assert.equal(withoutFlag.maxUnwarpedTextWidthPx, 225);

  assert.equal(computeHorizontalSquareWarpScaleX(220, withoutFlag.activeZoneWidthPx, withoutFlag.sideClearancePx), 1);
  const scaleNoFlag = computeHorizontalSquareWarpScaleX(280, withoutFlag.activeZoneWidthPx, withoutFlag.sideClearancePx);
  assert.equal(scaleNoFlag, 0.8036);
  assert.equal(Math.round(280 * scaleNoFlag), 225);

  // Tier 1: Scoreboard wings (255px expanded / 127px retracted, 17.5px padding each side -> 220px / 92px max)
  assert.equal(computeHorizontalSquareWarpScaleX(220, 255, 17.5), 1);
  assert.equal(computeHorizontalSquareWarpScaleX(275, 255, 17.5), 0.8);
  assert.equal(computeHorizontalSquareWarpScaleX(92, 127, 17.5), 1);
  assert.equal(computeHorizontalSquareWarpScaleX(115, 127, 17.5), 0.8);

  // Tier 2: Series Maps Panel 96px map name placeholder (5px padding each side -> 86px max unwarped width)
  assert.equal(computeHorizontalSquareWarpScaleX(80, 96, 5), 1);
  assert.equal(computeHorizontalSquareWarpScaleX(86, 96, 5), 1);
  const scaleLongMapName = computeHorizontalSquareWarpScaleX(100, 96, 5);
  assert.equal(scaleLongMapName, 0.86);
});

test('Batch #53: buildScoreboardEyebrowContent formats [Tournament Name] | [Stage] on left and [Match Phase] | Best of [X] on right without UP NEXT', () => {
  const withContext = buildScoreboardEyebrowContent({
    tournamentTitle: 'IEM Rio Major 2022',
    stageSubtitle: 'Champions Stage',
    fixtureStageSubtitle: 'Quarterfinal',
    bestOf: 3,
  });
  assert.equal(withContext.leftTournamentTitle, 'IEM Rio Major 2022 | Champions Stage');
  assert.equal(withContext.rightStageSubtitle, 'Quarterfinal');
  assert.equal(withContext.rightMatchContext, '');
  assert.equal(withContext.rightCombinedText, 'Quarterfinal | Best of 3');

  const stripsUpNext = buildScoreboardEyebrowContent({
    tournamentTitle: 'IEM Rio Major 2022',
    stageSubtitle: 'Legends Stage',
    fixtureStageSubtitle: 'UP NEXT: Quarterfinal',
    fixtureBroadcastHeadline: 'UP NEXT: NIP vs IMP',
    bestOf: 3,
  });
  assert.equal(stripsUpNext.leftTournamentTitle, 'IEM Rio Major 2022');
  assert.equal(stripsUpNext.rightMatchContext, '');
  assert.equal(stripsUpNext.rightCombinedText, 'Legends Stage | Best of 3');
  assert.equal(stripsUpNext.rightCombinedText.includes('UP NEXT'), false);

  const bestOfOnly = buildScoreboardEyebrowContent({
    tournamentName: 'Blast Premier',
    stageSubtitle: 'UP NEXT',
    fixtureStageSubtitle: '',
    fixtureBroadcastHeadline: 'UP NEXT: Elimination Match',
    bestOf: 5,
  });
  assert.equal(bestOfOnly.leftTournamentTitle, 'Blast Premier');
  assert.equal(bestOfOnly.rightCombinedText, 'Best of 5');
});

test('normalizeHexColor normalizes 6-digit, 3-digit, and hashless hex strings cleanly', () => {
  assert.equal(normalizeHexColor('#ff00aa', '#00D2FF'), '#FF00AA');
  assert.equal(normalizeHexColor('12ab34', '#00D2FF'), '#12AB34');
  assert.equal(normalizeHexColor('#0af', '#00D2FF'), '#00AAFF');
  assert.equal(normalizeHexColor('invalid', '#00D2FF'), '#00D2FF');
  assert.equal(normalizeHexColor('', '#FFB800'), '#FFB800');
});

test('applyTeamUpsert commits every edited team field (including logoUrl, logoBgColor, logoColorMode) and syncs Active Team A/B', () => {
  const initialTeams: TeamMetadata[] = [
    {
      id: 'team-navi',
      name: 'Natus Vincere',
      shortName: 'NAVI',
      displayShortName: 'NAVI',
      country: 'ua',
      primaryColor: '#FFDD00',
      logoBgColor: '#FFDD00',
      logoColorMode: 'ORIGINAL',
      logoUrl: 'https://example.com/old-navi.png',
    },
    {
      id: 'team-faze',
      name: 'FaZe Clan',
      shortName: 'FAZE',
      displayShortName: 'FAZE',
      country: 'eu',
      primaryColor: '#E43D30',
      logoBgColor: '#E43D30',
      logoColorMode: 'ORIGINAL',
      logoUrl: '',
    },
  ];
  const initialConfig: MatchConfig = {
    teamAId: 'team-navi',
    teamBId: 'team-faze',
    teamASide: 'CT',
    seriesFormat: 'BO3',
    currentMapName: 'de_mirage',
    teamASeriesScore: 1,
    teamBSeriesScore: 0,
    teamAWinStreak: 0,
    teamBWinStreak: 0,
    vetoSteps: [],
  };

  const editedTeam: TeamMetadata = {
    id: 'team-navi',
    name: 'NAVI Junior',
    shortName: 'NVJR',
    displayShortName: 'NAVI JR',
    country: 'GB-ENG',
    primaryColor: '#112233',
    logoBgColor: '#445566',
    logoColorMode: 'MONO_WHITE',
    logoUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
  };

  const result = applyTeamUpsert(initialTeams, initialConfig, editedTeam, {
    id: 'team-navi',
    name: 'Natus Vincere',
    shortName: 'NAVI',
  });

  assert.equal(result.activeTeamSynced, true);
  assert.equal(result.nextMatchConfig.teamAId, 'team-navi');
  assert.equal(result.nextMatchConfig.teamBId, 'team-faze');
  assert.equal(result.nextTeams.length, 2);

  const persisted = result.nextTeams.find((t) => t.id === 'team-navi');
  assert.ok(persisted);
  assert.equal(persisted.name, 'NAVI Junior');
  assert.equal(persisted.shortName, 'NVJR');
  assert.equal(persisted.displayShortName, 'NAVI JR');
  assert.equal(persisted.country, 'gb-eng');
  assert.equal(persisted.primaryColor, '#112233');
  assert.equal(persisted.logoBgColor, '#445566');
  assert.equal(persisted.logoColorMode, 'MONO_WHITE');
  assert.equal(persisted.logoUrl, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB');
});

test('hydratePlayersAndTeams preserves FlagCDN lowercase & hyphenated sub-region codes (e.g. gb-eng, xk, vn)', () => {
  const targetSteamId = '76561198000000999';
  const live = {
    ...createInitialLiveTelemetry(),
    focusedSteamId64: targetSteamId,
    players: [
      {
        steamId64: targetSteamId,
        name: 'mezii',
        teamSide: 'CT' as const,
        observerSlot: 1,
        hp: 100,
        armor: 100,
        helmet: true,
        money: 4750,
        equipValue: 4900,
        kills: 12,
        assists: 3,
        deaths: 7,
        mvps: 2,
        score: 26,
        adr: 88.5,
        hsPercent: 52,
        activeWeapon: 'weapon_m4a1_silencer',
        primaryWeapon: 'weapon_m4a1_silencer',
        secondaryWeapon: 'weapon_usp_silencer',
        ammoClip: 20,
        ammoReserve: 40,
        utility: ['smoke' as const, 'flash' as const],
        weapons: [],
        hasDefuseKit: true,
        hasBomb: false,
        isAlive: true,
        flashed: 0,
      },
    ],
  };
  const playersMeta: PlayerMetadata[] = [
    {
      steamId64: targetSteamId,
      alias: 'mezii',
      realName: 'William Merriman',
      teamId: 'team-a',
      country: 'GB-ENG',
      countryCode: 'GB-ENG',
      role: 'Rifler',
    },
  ];
  const matchConfig: MatchConfig = {
    teamAId: '',
    teamBId: '',
    teamASide: 'CT',
    seriesFormat: 'BO3',
    currentMapName: 'de_mirage',
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
    teamAWinStreak: 0,
    teamBWinStreak: 0,
    vetoSteps: [],
  };

  const hydrated = hydratePlayersAndTeams(live, [], playersMeta, matchConfig);
  const all = [...hydrated.hydratedTeamA.players, ...hydrated.hydratedTeamB.players];
  const matched = all.find((p) => p.steamId64 === targetSteamId);
  assert.ok(matched);
  assert.equal(matched.countryCode, 'gb-eng');
  assert.equal(matched.country, 'gb-eng');
});

test('Batch #10: Sponsor carousel rotation interval clamps cleanly across 1s-120s (1000ms-120000ms)', () => {
  assert.equal(MIN_SPONSOR_ROTATION_MS, 1000);
  assert.equal(MAX_SPONSOR_ROTATION_MS, 120000);
  assert.equal(normalizeSponsorRotationIntervalMs(1000), 1000);
  assert.equal(normalizeSponsorRotationIntervalMs(8000), 8000);
  assert.equal(normalizeSponsorRotationIntervalMs(120000), 120000);
  assert.equal(normalizeSponsorRotationIntervalMs(240000), 120000);
  assert.equal(normalizeSponsorRotationIntervalMs(500), DEFAULT_SPONSOR_ROTATION_MS);
});

test('Batch #10: Freezetime category shows 1 rotating panel before 5s remaining and EQ+LB during final 5s', () => {
  assert.equal(FREEZETIME_IMPACT_DURATION_MS, 5000);
  assert.equal(FREEZETIME_ECONOMY_WINDOW_SEC, 5);
  assert.equal(FREEZETIME_HANDOFF_GAP_SEC, 0.45);
  assert.deepEqual(FREEZETIME_ROTATION_PANELS, [
    'ROUND_HISTORY',
    'OPENER_EFFICIENCY',
    'ECONOMY_TREND',
    'MULTI_CLUTCH',
    'TOP_FRAGGERS_H2H',
    'TEAM_UTILS_IMPACT',
  ]);

  // Early freezetime (> 5.45s remaining) picks 1 rotating panel per round
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 15,
      roundNumber: 1,
    }),
    { activePanel: 'ROUND_HISTORY', isRoundStartFlyOut: false },
  );
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 15,
      roundNumber: 2,
    }),
    { activePanel: 'OPENER_EFFICIENCY', isRoundStartFlyOut: false },
  );
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 5.6,
      roundNumber: 6,
    }),
    { activePanel: 'TEAM_UTILS_IMPACT', isRoundStartFlyOut: false },
  );

  // Brief handoff gap (5.0 < remaining <= 5.45) hides Round History before Economy enters
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 5.2,
      roundNumber: 6,
    }),
    { activePanel: 'HIDDEN', isRoundStartFlyOut: false },
  );

  // Final 5s of freezetime (<= 5.0s remaining) switches cleanly to Equip. Value + Loss Bonus (ECONOMY)
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 5.0,
      roundNumber: 6,
    }),
    { activePanel: 'ECONOMY', isRoundStartFlyOut: false },
  );
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 1.2,
      roundNumber: 6,
    }),
    { activePanel: 'ECONOMY', isRoundStartFlyOut: false },
  );

  // When no rotating panel is eligible (e.g. Round 1 with 0 completed rounds), stay HIDDEN until 5s, then show ECONOMY
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 12,
      roundNumber: 1,
      availableRotationPanels: [],
    }),
    { activePanel: 'HIDDEN', isRoundStartFlyOut: false },
  );
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 4.8,
      roundNumber: 1,
      availableRotationPanels: [],
    }),
    { activePanel: 'ECONOMY', isRoundStartFlyOut: false },
  );

  // Extensible 1-panel-per-freezetime rotation picks deterministically by round number
  const multiPanels = ['ROUND_HISTORY', 'MAP_STATS', 'WIN_STREAK'] as const;
  assert.equal(selectFreezetimeRotationPanel(multiPanels, 1), 'ROUND_HISTORY');
  assert.equal(selectFreezetimeRotationPanel(multiPanels, 2), 'MAP_STATS');
  assert.equal(selectFreezetimeRotationPanel(multiPanels, 3), 'WIN_STREAK');
  assert.equal(selectFreezetimeRotationPanel(multiPanels, 4), 'ROUND_HISTORY');
  assert.equal(selectFreezetimeRotationPanel([], 4), null);

  // Randomized Freezetime opening picker: sometimes goes straight to ECONOMY (EQ+LB), never repeats previous panel
  assert.equal(FREEZETIME_STRAIGHT_ECONOMY_CHANCE, 0.2);
  assert.equal(
    pickFreezetimeOpeningPanel(FREEZETIME_ROTATION_PANELS, {
      randomValue: 0.05,
      previousPanel: 'ROUND_HISTORY',
    }),
    'ECONOMY',
  );
  // After a straight ECONOMY round, next round picks a non-economy panel even on a low roll
  assert.notEqual(
    pickFreezetimeOpeningPanel(FREEZETIME_ROTATION_PANELS, {
      randomValue: 0.05,
      previousPanel: 'ECONOMY',
    }),
    'ECONOMY',
  );
  // Avoids repeating the previous rotating panel back-to-back
  for (let sample = 0; sample < 20; sample += 1) {
    const picked = pickFreezetimeOpeningPanel(FREEZETIME_ROTATION_PANELS, {
      randomValue: 0.25 + sample * 0.035,
      previousPanel: 'OPENER_EFFICIENCY',
    });
    assert.notEqual(picked, 'OPENER_EFFICIENCY');
  }
  // When straight ECONOMY is selected for the round, resolveFreezetimeSubPanelPhase shows ECONOMY immediately even at 15s remaining
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 15,
      selectedOpeningPanel: 'ECONOMY',
    }),
    { activePanel: 'ECONOMY', isRoundStartFlyOut: false },
  );

  // Fallback when timer is omitted (e.g. warmup) still resolves cleanly to ECONOMY
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
    }),
    { activePanel: 'ECONOMY', isRoundStartFlyOut: false },
  );

  // Tactical Timeout hides the scheduled Freezetime sub-panel (Timeout overlay owns Round History)
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: true,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 12,
    }),
    { activePanel: 'HIDDEN', isRoundStartFlyOut: false },
  );

  // Match paused / round over hides the Freezetime sub-panel
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: true,
      isTimeoutActive: false,
      roundPhase: 'freezetime',
      freezetimeRemainingSec: 4,
      isMatchPausedOrRoundOver: true,
    }),
    { activePanel: 'HIDDEN', isRoundStartFlyOut: false },
  );

  // Round Start ("live") triggers swift upward fly-out behind TopScoreboard
  assert.deepEqual(
    resolveFreezetimeSubPanelPhase({
      isFreezetime: false,
      isTimeoutActive: false,
      roundPhase: 'live',
      freezetimeRemainingSec: 0,
    }),
    { activePanel: 'HIDDEN', isRoundStartFlyOut: true },
  );
});

test('Top scoreboard wings retract 5s into live round and expand 5s into freezetime', () => {
  assert.equal(LIVE_OPENING_WING_HOLD_MS, 5000);
  assert.equal(FREEZETIME_OPENING_WING_DELAY_MS, 5000);

  // First 5s of freezetime -> wings stay retracted on short tags
  assert.equal(
    isScoreboardWingExpanded('freezetime', 'live', {
      freezetimeOpeningDelayActive: true,
      liveOpeningHoldActive: false,
      hasActiveWingCallout: false,
    }),
    false,
  );

  // After 5s of freezetime & during warmup -> wings expand to full team names
  assert.equal(
    isScoreboardWingExpanded('freezetime', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasActiveWingCallout: false,
    }),
    true,
  );
  assert.equal(
    isScoreboardWingExpanded('warmup', 'warmup', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasActiveWingCallout: false,
    }),
    true,
  );

  // First 5s of live round -> wings stay expanded unless an urgent callout is active
  assert.equal(
    isScoreboardWingExpanded('live', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: true,
      hasActiveWingCallout: false,
    }),
    true,
  );
  assert.equal(
    isScoreboardWingExpanded('live', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: true,
      hasActiveWingCallout: true,
    }),
    false,
  );

  // After 5s of live round and during round over -> wings retract to short team tags
  assert.equal(
    isScoreboardWingExpanded('live', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasActiveWingCallout: false,
    }),
    false,
  );
  assert.equal(
    isScoreboardWingExpanded('over', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasActiveWingCallout: true,
    }),
    false,
  );

  // No Tag mode keeps 255px full-team-name wings intact without compressing across all phases/callouts
  assert.equal(
    isScoreboardWingExpanded('live', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasActiveWingCallout: true,
      noTagMode: true,
    }),
    true,
  );
  assert.equal(
    isScoreboardWingExpanded('over', 'live', {
      freezetimeOpeningDelayActive: true,
      liveOpeningHoldActive: false,
      hasRoundWinCallout: true,
      noTagMode: true,
    }),
    true,
  );
  assert.deepEqual(
    resolveScoreboardWingTextState('live', 'live', {
      liveOpeningHoldActive: false,
      hasLivePlantOrDefuseCallout: true,
      noTagMode: true,
    }),
    { isWingExpanded: true, showFullName: true, showShortTag: false },
  );
});

test('Batch #12: computeSxRating2Breakdown implements exact 4-pillar SX Rating 2.0 (GSI Edition) formula & pre-match 1.00 baseline', () => {
  // Pre-match 0-round baseline -> exact 1.00
  const baseline = computeSxRating2Breakdown({
    steamId64: '76561198000000001',
    name: 'p1',
    teamSide: 'CT',
    kills: 0,
    deaths: 0,
    assists: 0,
    mvps: 0,
    ecoKills: 0,
    damage: 0,
    hsKills: 0,
    roundsPlayed: 0,
    kastRounds: 0,
    weaponKills: {},
    k2: 0,
    k3: 0,
    k4: 0,
    k5: 0,
    openingKills: 0,
    openingDeaths: 0,
    clutchesWon: 0,
    clutchAttempts: 0,
    currentRoundKills: 0,
    currentRoundAssists: 0,
    currentRoundDiedAtMs: null,
    currentRoundTraded: false,
    currentRoundClutchAttempted: false,
    lastRoundKey: 'de_mirage:0:0',
  });
  assert.equal(baseline.rating, 1.0);
  assert.equal(baseline.sxiPlus, 0);
  assert.equal(baseline.sxk, 0);

  // Full 20-round sample verification against formula constants
  const full = computeSxRating2Breakdown({
    steamId64: '76561198000000001',
    name: 'star',
    teamSide: 'CT',
    kills: 20, // KPR = 1.00
    deaths: 10, // DPR = 0.50
    assists: 4, // APR = 0.20
    mvps: 4, // MVPs/R = 0.20
    ecoKills: 2, // EcoKills/R = 0.10
    damage: 2000, // ADR = 100
    hsKills: 10, // HS_Ratio = 0.50
    roundsPlayed: 20,
    kastRounds: 16, // SXK = 80.0
    weaponKills: { ak47: 20 },
    k2: 3, // weight 1 => 3
    k3: 1, // weight 2 => 2
    k4: 0,
    k5: 0, // MultiKillBonus/R = 5/20 = 0.25
    openingKills: 4,
    openingDeaths: 2, // (FK - FD)/R = 2/20 = 0.10
    clutchesWon: 2, // CL/R = 0.10
    clutchAttempts: 3,
    currentRoundKills: 0,
    currentRoundAssists: 0,
    currentRoundDiedAtMs: null,
    currentRoundTraded: false,
    currentRoundClutchAttempted: false,
    lastRoundKey: 'de_mirage:19:20',
  });
  // SXI+ = 1.60(1.0) + 0.40(0.2) + 0.35(0.1) + 0.50(0.1) + 0.25(0.25) - 0.25 = 1.5775 -> 1.58
  assert.equal(full.sxiPlus, 1.58);
  assert.equal(full.sxk, 80.0);
  // SXE = 0.0032(100) + 0.04(0.1) = 0.324 -> 0.32
  assert.equal(full.sxe, 0.32);
  // SXP = 0.08(0.5) + 0.15(0.2) = 0.07
  assert.equal(full.sxp, 0.07);
  // Raw Rating = 0.0072*80 + 0.35*1 - 0.52*0.5 + 0.24*1.5775 + 0.324 + 0.07 + 0.14 = 1.5786 -> 1.58
  assert.equal(full.rating, 1.58);
});

test('Batch #12: advanceLiveLedgerFromTelemetry tracks 5s teammate trades into SXK and <$2000 victim ecoKills into SXE', () => {
  const base = createInitialLiveTelemetry('de_mirage');
  const makePlayer = (
    steamId64: string,
    teamSide: 'CT' | 'T',
    kills: number,
    deaths: number,
    isAlive: boolean,
    equipValue: number,
    mvps = 0,
  ) => ({
    steamId64,
    name: steamId64,
    teamSide,
    hp: isAlive ? 100 : 0,
    armor: isAlive ? 100 : 0,
    helmet: true,
    money: 4000,
    equipValue,
    kills,
    deaths,
    assists: 0,
    mvps,
    damage: 0,
    adr: 0,
    hsPercent: 0,
    activeWeapon: 'weapon_ak47',
    weapons: ['weapon_ak47'],
    utility: [],
    hasDefuseKit: false,
    hasBomb: false,
    ammoClip: 30,
    ammoReserve: 90,
    isAlive,
    observerSlot: 1,
  });

  const s1 = {
    ...base,
    map: { ...base.map, phase: 'live' as const, round: 3 },
    round: { ...base.round, phase: 'live' as const },
    players: [
      makePlayer('p-ct-1', 'CT', 0, 0, true, 4200),
      makePlayer('p-ct-2', 'CT', 0, 0, true, 4200),
      makePlayer('p-t-eco', 'T', 0, 0, true, 1200), // < $2000 eco equip value
    ],
  };

  let ledger = advanceLiveLedgerFromTelemetry({}, s1, s1, 10_000);

  // At t=12s: p-ct-1 dies
  const s2 = {
    ...s1,
    players: [
      makePlayer('p-ct-1', 'CT', 0, 1, false, 4200),
      makePlayer('p-ct-2', 'CT', 0, 0, true, 4200),
      makePlayer('p-t-eco', 'T', 1, 0, true, 1200),
    ],
  };
  ledger = advanceLiveLedgerFromTelemetry(ledger, s1, s2, 12_000);

  // At t=14s (within 5s trade window): p-t-eco dies while CT teammate died 2s ago -> p-ct-1 becomes traded and p-ct-2 gets ecoKill!
  const s3 = {
    ...s2,
    players: [
      makePlayer('p-ct-1', 'CT', 0, 1, false, 4200),
      makePlayer('p-ct-2', 'CT', 1, 0, true, 4200),
      makePlayer('p-t-eco', 'T', 1, 1, false, 1200),
    ],
  };
  ledger = advanceLiveLedgerFromTelemetry(ledger, s2, s3, 14_000);
  assert.equal(ledger['p-ct-1'].currentRoundTraded, true);
  assert.equal(ledger['p-ct-2'].ecoKills, 1);

  // Round over increments roundsPlayed and credits KAST for traded dead p-ct-1
  const s4 = {
    ...s3,
    round: { ...s3.round, phase: 'over' as const },
  };
  ledger = advanceLiveLedgerFromTelemetry(ledger, s3, s4, 15_000);
  assert.equal(ledger['p-ct-1'].roundsPlayed, 1);
  assert.equal(ledger['p-ct-1'].kastRounds, 1);
});

test('Batch #12: evaluateAutoSideSwap resolves halftime swap from GSI ctTeamName / tTeamName when roster SteamIDs are absent', () => {
  const tracker = createInitialAutoSideSwapTracker();
  const res = evaluateAutoSideSwap(tracker, {
    mapName: 'de_inferno',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 12,
    ctScore: 7,
    tScore: 5,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'CT',
    teamAName: 'Team Vitality',
    teamAShortName: 'VIT',
    teamBName: 'G2 Esports',
    teamBShortName: 'G2',
    ctTeamName: 'G2 Esports',
    tTeamName: 'Team Vitality',
  });
  assert.equal(res.swapped, true);
  assert.equal(res.nextTeamASide, 'T');
});

test('Batch #14: formatMoneyUsd, formatEquipValueUsd, and formatLossBonusUsd use space thousands grouping', () => {
  assert.equal(formatMoneyUsd(12000), '$12 000');
  assert.equal(formatEquipValueUsd(28100), '$28 100');
  assert.equal(formatEquipValueUsd(4500), '$4 500');
  assert.equal(formatEquipValueUsd(800), '$800');
  assert.equal(formatEquipValueUsd(0), '$0');

  assert.equal(formatLossBonusUsd(1400), '$1 400');
  assert.equal(formatLossBonusUsd(1900), '$1 900');
  assert.equal(formatLossBonusUsd(3400), '$3 400');
});

test('Batch #14: stepConsecutiveWinTracker synchronizes accurately across backward/forward demo seeks and round_wins', () => {
  let tracker = createInitialConsecutiveWinTracker();

  // Start match at 0-0 and progress round-by-round to a 6-0 streak (ON FIRE active)
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 0,
    tScore: 0,
    round: 0,
    teamASide: 'CT',
    roundPhase: 'freezetime',
    mapName: 'de_mirage',
  }));

  for (let r = 1; r <= 6; r += 1) {
    ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
      ctScore: r,
      tScore: 0,
      round: r,
      teamASide: 'CT',
      roundPhase: 'over',
      roundWinTeam: 'CT',
      mapName: 'de_mirage',
    }));
  }
  assert.equal(tracker.teamAConsecutiveWins, 6);
  assert.equal(getOnFireStreakTier(tracker.teamAConsecutiveWins).isOnFire, true);

  // Backward demo seek from 6-0 back to 4-0 round-over: prunes rounds 5 & 6 -> streak drops to 4 -> ON FIRE extinguishes!
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 4,
    tScore: 0,
    round: 4,
    teamASide: 'CT',
    roundPhase: 'over',
    roundWinTeam: 'CT',
    mapName: 'de_mirage',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 4);
  assert.equal(getOnFireStreakTier(tracker.teamAConsecutiveWins).isOnFire, false);

  // Scrubbing / pausing repeatedly on round.phase === 'over' never double-counts
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 4,
    tScore: 0,
    round: 4,
    teamASide: 'CT',
    roundPhase: 'over',
    roundWinTeam: 'CT',
    mapName: 'de_mirage',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 4);

  // Forward seek skipping multiple rounds without round_wins clears unverified streak to 0
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 8,
    tScore: 2,
    round: 10,
    teamASide: 'CT',
    roundPhase: 'live',
    mapName: 'de_mirage',
  }));
  assert.equal(tracker.teamAConsecutiveWins, 0);
  assert.equal(tracker.teamBConsecutiveWins, 0);

  // Forward seek WITH authoritative contiguous map.round_wins reconciles 5+ consecutive wins across halftime cleanly
  ({ state: tracker } = stepConsecutiveWinTracker(tracker, {
    ctScore: 6,
    tScore: 8,
    round: 14,
    teamASide: 'T',
    roundPhase: 'freezetime',
    mapName: 'de_mirage',
    halftimeFormat: 'CS2_MR12',
    roundWins: {
      '9': 't_win_bomb',
      '10': 'ct_win_elimination',
      '11': 'ct_win_defuse',
      '12': 'ct_win_time',
      '13': 't_win_elimination',
      '14': 't_win_bomb',
    },
  }));
  assert.equal(tracker.teamAConsecutiveWins, 5);
  assert.equal(getOnFireStreakTier(tracker.teamAConsecutiveWins).isOnFire, true);
});

test('Batch #14: advanceGsiStatsTracker & advanceLiveLedgerFromTelemetry rewind cleanly on backward demo seek', () => {
  let statsTracker = createInitialGsiStatsTracker();
  const makeRaw = (round: number, ctScore: number, kills: number, dmg: number, phase: 'freezetime' | 'live' | 'over') => ({
    map: {
      name: 'de_ancient',
      phase: 'live' as const,
      round,
      team_ct: { score: ctScore },
      team_t: { score: 0 },
    },
    round: { phase },
    allplayers: {
      '76561198000000001': {
        name: 'Anchor',
        team: 'CT' as const,
        state: { health: 100, armor: 100, money: 4000, round_totaldmg: dmg, round_killhs: 0 },
        match_stats: { kills, deaths: 0, assists: 0, score: kills * 2 },
      },
    },
  });

  // Round 1 completes (snapshot saved at round 1)
  statsTracker = advanceGsiStatsTracker(statsTracker, makeRaw(1, 1, 2, 180, 'over'));
  // Round 2 progresses
  statsTracker = advanceGsiStatsTracker(statsTracker, makeRaw(2, 2, 5, 290, 'over'));
  // Round 3 progresses further
  statsTracker = advanceGsiStatsTracker(statsTracker, makeRaw(3, 3, 7, 150, 'over'));
  assert.equal(getTrackerComputedStats(statsTracker)['76561198000000001'].statKills, 7);

  // Backward seek to Round 2 live (restores Round 1 snapshot=2 kills, then applies Round 2 kills=4 => 4 total kills instead of 7+4=11!)
  statsTracker = advanceGsiStatsTracker(statsTracker, makeRaw(2, 1, 4, 140, 'live'));
  const statsAfterSeek = getTrackerComputedStats(statsTracker)['76561198000000001'];
  assert.equal(statsAfterSeek.statKills, 4);

  // Live ledger backward seek rewinds future kills/rounds instead of keeping Math.max future inflation
  const liveBase = createInitialLiveTelemetry('de_ancient');
  const futureLive = {
    ...liveBase,
    map: { ...liveBase.map, phase: 'live' as const, round: 6, ctScore: 6, tScore: 0 },
    round: { ...liveBase.round, phase: 'live' as const },
    players: [
      {
        steamId64: '76561198000000001',
        name: 'Anchor',
        teamSide: 'CT' as const,
        hp: 100,
        armor: 100,
        helmet: true,
        money: 4000,
        equipValue: 4200,
        kills: 11,
        deaths: 2,
        assists: 3,
        mvps: 2,
        damage: 900,
        adr: 150,
        hsPercent: 50,
        activeWeapon: 'weapon_ak47',
        weapons: ['weapon_ak47'],
        utility: [],
        hasDefuseKit: true,
        hasBomb: false,
        ammoClip: 30,
        ammoReserve: 90,
        isAlive: true,
        observerSlot: 1,
      },
    ],
  };
  let ledger = advanceLiveLedgerFromTelemetry({}, futureLive, futureLive, 10_000);
  assert.equal(ledger['76561198000000001'].kills, 11);

  const rewoundLive = {
    ...futureLive,
    map: { ...futureLive.map, round: 2, ctScore: 2, tScore: 0 },
    players: [{ ...futureLive.players[0], kills: 3, deaths: 1, damage: 240 }],
  };
  ledger = advanceLiveLedgerFromTelemetry(ledger, futureLive, rewoundLive, 11_000);
  assert.equal(ledger['76561198000000001'].kills, 3);
  assert.equal(ledger['76561198000000001'].roundsPlayed, 2);
});

test('Batch #13: unassigned matches bind starting CT to Team A (Left) and T to Team B (Right) in half 1 and swap at MR12/MR15 halftime while keeping Team A left', () => {
  assert.equal(resolveExpectedUnassignedTeamASide(0, 'CS2_MR12'), 'CT');
  assert.equal(resolveExpectedUnassignedTeamASide(11, 'CS2_MR12'), 'CT');
  assert.equal(resolveExpectedUnassignedTeamASide(12, 'CS2_MR12'), 'T');
  assert.equal(resolveExpectedUnassignedTeamASide(23, 'CS2_MR12'), 'T');
  assert.equal(resolveExpectedUnassignedTeamASide(14, 'CSGO_MR15'), 'CT');
  assert.equal(resolveExpectedUnassignedTeamASide(15, 'CSGO_MR15'), 'T');

  // Even if Team A side was stale 'T' at match start with no registered players, half 1 binds CT -> Team A (Left)
  let tracker = createInitialAutoSideSwapTracker();
  const h1Start = evaluateAutoSideSwap(tracker, {
    mapName: 'de_nuke',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 0,
    ctScore: 0,
    tScore: 0,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'T',
  });
  assert.equal(h1Start.swapped, true);
  assert.equal(h1Start.nextTeamASide, 'CT');
  tracker = h1Start.tracker;

  // During round 12 over celebration (7-5 score before sides swap in CS2), keep Team A on CT so scores don't invert prematurely
  const r12Over = evaluateAutoSideSwap(tracker, {
    mapName: 'de_nuke',
    mapPhase: 'live',
    roundPhase: 'over',
    round: 12,
    ctScore: 7,
    tScore: 5,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'CT',
  });
  assert.equal(r12Over.swapped, false);
  assert.equal(r12Over.nextTeamASide, 'CT');
  tracker = r12Over.tracker;

  // Round 13 freezetime (Round 12 complete -> Half 2): Team A (Left) becomes T, Team B (Right) becomes CT
  const r13Freeze = evaluateAutoSideSwap(tracker, {
    mapName: 'de_nuke',
    mapPhase: 'live',
    roundPhase: 'freezetime',
    round: 12,
    ctScore: 5,
    tScore: 7,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'CT',
  });
  assert.equal(r13Freeze.swapped, true);
  assert.equal(r13Freeze.nextTeamASide, 'T');

  // Mid-match join directly at Round 15 live (skipping Round 13 freezetime) binds Team A = T in Half 2
  const midMatchH2 = evaluateAutoSideSwap(createInitialAutoSideSwapTracker(), {
    mapName: 'de_ancient',
    mapPhase: 'live',
    roundPhase: 'live',
    round: 14,
    ctScore: 6,
    tScore: 8,
    halftimeFormat: 'CS2_MR12',
    currentTeamASide: 'CT',
  });
  assert.equal(midMatchH2.swapped, true);
  assert.equal(midMatchH2.nextTeamASide, 'T');

  // Verify hydratePlayersAndTeams locks Team A on Left across halves for unassigned rosters
  const teams: TeamMetadata[] = [
    { id: 't-a', name: 'ALPHA', shortName: 'ALP', logoUrl: '', primaryColor: '#38BDF8', country: 'US' },
    { id: 't-b', name: 'BRAVO', shortName: 'BRV', logoUrl: '', primaryColor: '#F59E0B', country: 'EU' },
  ];
  const baseLive = createInitialLiveTelemetry('de_nuke');
  const h2Live = {
    ...baseLive,
    map: { ...baseLive.map, phase: 'live' as const, round: 12, ctScore: 5, tScore: 7 },
    players: [
      {
        ...baseLive.players[0],
        steamId64: '90000000000000001',
        name: 'UnassignedCT1',
        teamSide: 'CT' as const,
        observerSlot: 1,
      },
      {
        ...baseLive.players[0],
        steamId64: '90000000000000006',
        name: 'UnassignedT1',
        teamSide: 'T' as const,
        observerSlot: 6,
      },
    ],
  };
  const h2Config: MatchConfig = {
    teamAId: 't-a',
    teamBId: 't-b',
    teamASide: midMatchH2.nextTeamASide,
    seriesFormat: 'BO3',
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
    currentMapName: 'de_nuke',
    vetoSteps: [],
  };
  const hydratedH2 = hydratePlayersAndTeams(h2Live, teams, [], h2Config);
  assert.equal(hydratedH2.hydratedTeamA.meta.id, 't-a');
  assert.equal(hydratedH2.hydratedTeamA.side, 'T');
  assert.equal(hydratedH2.hydratedTeamA.roundScore, 7);
  assert.equal(hydratedH2.hydratedTeamA.players[0].name, 'UnassignedT1');
  assert.equal(hydratedH2.hydratedTeamB.meta.id, 't-b');
  assert.equal(hydratedH2.hydratedTeamB.side, 'CT');
  assert.equal(hydratedH2.hydratedTeamB.roundScore, 5);
  assert.equal(hydratedH2.hydratedTeamB.players[0].name, 'UnassignedCT1');
});

test('resolveRoundWinWingState allows round-over and bomb celebrations even when map.phase is gameover on final round', () => {
  const ctDefuseGameOver = resolveRoundWinWingState({
    roundPhase: 'over',
    mapPhase: 'gameover',
    winTeam: 'CT',
    winReason: 'bomb_defused',
    bombState: 'defused',
  });
  assert.deepEqual(ctDefuseGameOver, {
    isRoundOver: true,
    isDefusedLive: true,
    isExplodedLive: false,
  });

  const tExplodeGameOver = resolveRoundWinWingState({
    roundPhase: 'over',
    mapPhase: 'gameover',
    winTeam: 'T',
    winReason: 'bomb_exploded',
    bombState: 'exploded',
  });
  assert.deepEqual(tExplodeGameOver, {
    isRoundOver: true,
    isDefusedLive: false,
    isExplodedLive: true,
  });

  const warmupSuppressed = resolveRoundWinWingState({
    roundPhase: 'over',
    mapPhase: 'warmup',
    winTeam: 'CT',
    winReason: 'bomb_defused',
    bombState: 'defused',
  });
  assert.deepEqual(warmupSuppressed, {
    isRoundOver: false,
    isDefusedLive: false,
    isExplodedLive: false,
  });

  // Conflicting bombState vs winReason without winTeam prefers explicit bombState and never sets both true
  assert.deepEqual(
    resolveRoundWinWingState({
      roundPhase: 'over',
      mapPhase: 'live',
      winTeam: null,
      winReason: 'bomb_exploded',
      bombState: 'defused',
    }),
    {
      isRoundOver: false,
      isDefusedLive: true,
      isExplodedLive: false,
    },
  );

  // Explicit bomb_defused winReason reconciles stale opposite winTeam
  assert.deepEqual(
    resolveRoundWinWingState({
      roundPhase: 'over',
      mapPhase: 'live',
      winTeam: 'T',
      winReason: 'bomb_defused',
      bombState: 'defused',
    }),
    {
      isRoundOver: true,
      isDefusedLive: true,
      isExplodedLive: false,
    },
  );

  // Stale bombState === 'defused' suppressed when authoritative round-over winner is T with no bomb_defused reason
  assert.deepEqual(
    resolveRoundWinWingState({
      roundPhase: 'over',
      mapPhase: 'live',
      winTeam: 'T',
      winReason: undefined,
      bombState: 'defused',
    }),
    {
      isRoundOver: true,
      isDefusedLive: false,
      isExplodedLive: false,
    },
  );
});

test('parseRawGsiPayload clears stale winTeam and bombState across round transitions to avoid dual wing callouts', () => {
  const base = createInitialLiveTelemetry();

  // Round 1: T wins by bomb explosion
  const r1Over = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 1, team_ct: { score: 0 }, team_t: { score: 1 } },
      round: { phase: 'over', win_team: 'T', bomb: 'exploded' },
      bomb: { state: 'exploded' },
    },
    base,
    10_000,
  );
  assert.equal(r1Over.round.winTeam, 'T');
  assert.equal(r1Over.round.bombState, 'exploded');

  // Round 2 freezetime without win_team/bomb must clear both stale values
  const r2Freeze = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 1, team_ct: { score: 0 }, team_t: { score: 1 } },
      round: { phase: 'freezetime' },
    },
    r1Over,
    20_000,
  );
  assert.equal(r2Freeze.round.winTeam, null);
  assert.equal(r2Freeze.round.bombState, null);

  // Skipping straight from r1Over (T exploded) to Round 2 defuse without win_team clears stale T winTeam
  const r2DefusedNoWinTeam = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 2, team_ct: { score: 1 }, team_t: { score: 1 } },
      round: { phase: 'over', bomb: 'defused' },
      bomb: { state: 'defused' },
    },
    r1Over,
    25_000,
  );
  assert.equal(r2DefusedNoWinTeam.round.bombState, 'defused');
  assert.equal(r2DefusedNoWinTeam.round.winTeam, null);

  // Skipping straight from defused to next round's live phase without bomb.state clears stale defused
  const r3LiveNoBomb = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 2, team_ct: { score: 1 }, team_t: { score: 1 } },
      round: { phase: 'live' },
    },
    r2DefusedNoWinTeam,
    40_000,
  );
  assert.equal(r3LiveNoBomb.round.bombState, null);
  assert.equal(r3LiveNoBomb.round.winTeam, null);

  // Warmup resets stale bombState and winTeam
  const warmupReset = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'warmup', round: 0, team_ct: { score: 0 }, team_t: { score: 0 } },
      round: { phase: 'live' },
    },
    r2DefusedNoWinTeam,
    50_000,
  );
  assert.equal(warmupReset.round.bombState, null);
  assert.equal(warmupReset.round.winTeam, null);
});

test('isTeamOnMapPoint accurately detects MR12/MR15 regulation and MR6 overtime map point', () => {
  // MR12 regulation & overtime
  assert.equal(isTeamOnMapPoint(11, 10, 'CS2_MR12'), false);
  assert.equal(isTeamOnMapPoint(12, 10, 'CS2_MR12'), true);
  assert.equal(isTeamOnMapPoint(13, 11, 'CS2_MR12'), false);
  assert.equal(isTeamOnMapPoint(12, 12, 'CS2_MR12'), false);
  assert.equal(isTeamOnMapPoint(15, 12, 'CS2_MR12'), true);
  assert.equal(isTeamOnMapPoint(15, 15, 'CS2_MR12'), false);
  assert.equal(isTeamOnMapPoint(18, 15, 'CS2_MR12'), true);
  assert.equal(isTeamOnMapPoint(18, 18, 'CS2_MR12'), false);
  assert.equal(isTeamOnMapPoint(21, 19, 'CS2_MR12'), true);

  // MR15 regulation & overtime
  assert.equal(isTeamOnMapPoint(14, 10, 'CSGO_MR15'), false);
  assert.equal(isTeamOnMapPoint(15, 10, 'CSGO_MR15'), true);
  assert.equal(isTeamOnMapPoint(15, 15, 'CSGO_MR15'), false);
  assert.equal(isTeamOnMapPoint(18, 15, 'CSGO_MR15'), true);
  assert.equal(isTeamOnMapPoint(18, 18, 'CSGO_MR15'), false);
  assert.equal(isTeamOnMapPoint(21, 20, 'CSGO_MR15'), true);
});

test('isStageChampionshipMatch matches Finals/Grand Final/Championship and excludes Semifinal/Quarterfinal', () => {
  assert.equal(isStageChampionshipMatch(['Grand Final']), true);
  assert.equal(isStageChampionshipMatch(['ESL Pro League Grand Finals']), true);
  assert.equal(isStageChampionshipMatch(['Finals']), true);
  assert.equal(isStageChampionshipMatch(['World Championship']), true);

  assert.equal(isStageChampionshipMatch(['Semifinal']), false);
  assert.equal(isStageChampionshipMatch(['Semi-Final 1']), false);
  assert.equal(isStageChampionshipMatch(['Quarterfinal']), false);
  assert.equal(isStageChampionshipMatch(['Quarter-Final A']), false);
  assert.equal(isStageChampionshipMatch(['Group B']), false);
});

test('resolveMatchPointCallout returns MAP / SERIES / CHAMPIONSHIP POINT or null cleanly', () => {
  assert.deepEqual(
    resolveMatchPointCallout({
      teamScore: 12,
      opponentScore: 8,
      teamSeriesScore: 0,
      seriesFormat: 'BO3',
      halftimeFormat: 'CS2_MR12',
      stageStrings: ['Playoffs', 'Semifinals'],
    }),
    { labelTop: 'MAP', labelBottom: 'POINT' },
  );

  assert.deepEqual(
    resolveMatchPointCallout({
      teamScore: 12,
      opponentScore: 8,
      teamSeriesScore: 1,
      seriesFormat: 'BO3',
      halftimeFormat: 'CS2_MR12',
      stageStrings: ['Playoffs', 'Semifinals'],
    }),
    { labelTop: 'SERIES', labelBottom: 'POINT' },
  );

  assert.deepEqual(
    resolveMatchPointCallout({
      teamScore: 12,
      opponentScore: 10,
      teamSeriesScore: 1,
      seriesFormat: 'BO3',
      halftimeFormat: 'CS2_MR12',
      stageStrings: ['Grand Final'],
    }),
    { labelTop: 'CHAMPIONSHIP', labelBottom: 'POINT' },
  );

  assert.deepEqual(
    resolveMatchPointCallout({
      teamScore: 12,
      opponentScore: 10,
      teamSeriesScore: 2,
      seriesFormat: 'BO5',
      halftimeFormat: 'CS2_MR12',
      stageStrings: ['Major Championship'],
    }),
    { labelTop: 'CHAMPIONSHIP', labelBottom: 'POINT' },
  );

  assert.equal(
    resolveMatchPointCallout({
      teamScore: 11,
      opponentScore: 10,
      teamSeriesScore: 1,
      seriesFormat: 'BO3',
      halftimeFormat: 'CS2_MR12',
      stageStrings: ['Grand Final'],
    }),
    null,
  );

  assert.equal(
    resolveMatchPointCallout({
      teamScore: 12,
      opponentScore: 12,
      teamSeriesScore: 1,
      seriesFormat: 'BO3',
      halftimeFormat: 'CS2_MR12',
      stageStrings: ['Grand Final'],
    }),
    null,
  );
});

import {
  MATCH_POINT_CHAMPIONSHIP_DELAY_MS,
  MATCH_POINT_STANDARD_DELAY_MS,
  WING_CALLOUT_SLIDE_DURATION_MS,
  getMatchPointFreezetimeDelayMs,
  resolveScoreboardWingTextState,
  shouldShowMatchPointWingCallout,
} from './stagexLogic';

test('Batch #58: wing callout slide duration is 500ms and matchpoint triggers at 1s (MAP/SERIES) or 5s (CHAMPIONSHIP) into freezetime and exits on live', () => {
  assert.equal(WING_CALLOUT_SLIDE_DURATION_MS, 500);
  assert.equal(MATCH_POINT_STANDARD_DELAY_MS, 1000);
  assert.equal(MATCH_POINT_CHAMPIONSHIP_DELAY_MS, 5000);

  const mapPoint = { labelTop: 'MAP' as const, labelBottom: 'POINT' as const };
  const seriesPoint = { labelTop: 'SERIES' as const, labelBottom: 'POINT' as const };
  const championshipPoint = { labelTop: 'CHAMPIONSHIP' as const, labelBottom: 'POINT' as const };

  assert.equal(getMatchPointFreezetimeDelayMs(mapPoint), 1000);
  assert.equal(getMatchPointFreezetimeDelayMs(seriesPoint), 1000);
  assert.equal(getMatchPointFreezetimeDelayMs(championshipPoint), 5000);

  // MAP / POINT and SERIES / POINT slide in at 1.0s into freezetime
  assert.equal(
    shouldShowMatchPointWingCallout({
      callout: mapPoint,
      roundPhase: 'freezetime',
      mapPhase: 'live',
      freezetimeElapsedMs: 999,
    }),
    false,
  );
  assert.equal(
    shouldShowMatchPointWingCallout({
      callout: mapPoint,
      roundPhase: 'freezetime',
      mapPhase: 'live',
      freezetimeElapsedMs: 1000,
    }),
    true,
  );
  assert.equal(
    shouldShowMatchPointWingCallout({
      callout: seriesPoint,
      roundPhase: 'freezetime',
      mapPhase: 'live',
      freezetimeElapsedMs: 1000,
    }),
    true,
  );

  // CHAMPIONSHIP / POINT waits until 5.0s into freezetime
  assert.equal(
    shouldShowMatchPointWingCallout({
      callout: championshipPoint,
      roundPhase: 'freezetime',
      mapPhase: 'live',
      freezetimeElapsedMs: 4999,
    }),
    false,
  );
  assert.equal(
    shouldShowMatchPointWingCallout({
      callout: championshipPoint,
      roundPhase: 'freezetime',
      mapPhase: 'live',
      freezetimeElapsedMs: 5000,
    }),
    true,
  );

  // Slides out immediately when freezetime ends (live)
  assert.equal(
    shouldShowMatchPointWingCallout({
      callout: mapPoint,
      roundPhase: 'live',
      mapPhase: 'live',
      freezetimeElapsedMs: 10000,
    }),
    false,
  );

  // Suppressed by urgent round-win callout or active tactical timeout
  assert.equal(
    shouldShowMatchPointWingCallout({
      callout: mapPoint,
      roundPhase: 'freezetime',
      mapPhase: 'live',
      freezetimeElapsedMs: 6000,
      hasUrgentWingCallout: true,
    }),
    false,
  );
  assert.equal(
    shouldShowMatchPointWingCallout({
      callout: championshipPoint,
      roundPhase: 'freezetime',
      mapPhase: 'live',
      freezetimeElapsedMs: 6000,
      isTimeoutActive: true,
    }),
    false,
  );
});

test('Batch #34: sanitizeOverlayFlags strips globalAvatarFraming and defaults/preserves testDefusingHasKitPreview', () => {
  const defaults = sanitizeOverlayFlags(undefined);
  assert.equal('globalAvatarFraming' in defaults, false);
  assert.equal(defaults.testDefusingHasKitPreview, false);
  assert.equal(
    sanitizeOverlayFlags({ testDefusingHasKitPreview: true }).testDefusingHasKitPreview,
    true,
  );
  assert.equal(
    sanitizeOverlayFlags({ testDefusingHasKitPreview: false }).testDefusingHasKitPreview,
    false,
  );
});

test('Top scoreboard retracts long names to short tags 5s into live round and expands short tags to long names 5s into freezetime', () => {
  // 1. Mid-round Live Play (past 5s): retracted wing showing Short Team Tag
  assert.deepEqual(
    resolveScoreboardWingTextState('live', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasLivePlantOrDefuseCallout: false,
      hasRoundWinCallout: false,
    }),
    { isWingExpanded: false, showFullName: false, showShortTag: true },
  );

  // 2. Round ends -> WINS THE ROUND active: wing remains 127px with stationary Short Tag underneath the sliding Calps Sans callout
  assert.deepEqual(
    resolveScoreboardWingTextState('over', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasLivePlantOrDefuseCallout: false,
      hasRoundWinCallout: true,
    }),
    { isWingExpanded: false, showFullName: false, showShortTag: true },
  );

  // 3. Round phase 'over' without winTeam keeps Short Team Tag stationary
  assert.deepEqual(
    resolveScoreboardWingTextState('over', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasLivePlantOrDefuseCallout: false,
      hasRoundWinCallout: false,
    }),
    { isWingExpanded: false, showFullName: false, showShortTag: true },
  );

  // 4a. First 5s of Freezetime: wing stays on Short Team Tag before expanding
  assert.deepEqual(
    resolveScoreboardWingTextState('freezetime', 'live', {
      freezetimeOpeningDelayActive: true,
      liveOpeningHoldActive: false,
      hasLivePlantOrDefuseCallout: false,
      hasRoundWinCallout: false,
    }),
    { isWingExpanded: false, showFullName: false, showShortTag: true },
  );

  // 4b. After 5s of Freezetime: wing expands to 255px, Full Team Long Name shown, Short Tag hidden
  assert.deepEqual(
    resolveScoreboardWingTextState('freezetime', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: false,
      hasLivePlantOrDefuseCallout: false,
      hasRoundWinCallout: false,
    }),
    { isWingExpanded: true, showFullName: true, showShortTag: false },
  );

  // 5. First 5s of Live Round: wing stays expanded on Full Team Long Name before retracting
  assert.deepEqual(
    resolveScoreboardWingTextState('live', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: true,
      hasLivePlantOrDefuseCallout: false,
      hasRoundWinCallout: false,
    }),
    { isWingExpanded: true, showFullName: true, showShortTag: false },
  );

  // 6. Mid-round Planting/Defusing keeps underlying Short Team Tag stationary behind callout overlay even during opening 5s
  assert.deepEqual(
    resolveScoreboardWingTextState('live', 'live', {
      freezetimeOpeningDelayActive: false,
      liveOpeningHoldActive: true,
      hasLivePlantOrDefuseCallout: true,
      hasRoundWinCallout: false,
    }),
    { isWingExpanded: false, showFullName: false, showShortTag: true },
  );
});

import {
  hasTeamWonCurrentMap,
  resolveHighContrastTextColor,
  resolveMatchEndWinnerBanner,
  resolveTeamBroadcastName,
} from './stagexLogic';

test('Batch #23: resolveHighContrastTextColor enforces #000000 on bright accents and #FFFFFF on dark accents', () => {
  assert.equal(resolveHighContrastTextColor('#FFFFFF'), '#000000');
  assert.equal(resolveHighContrastTextColor('#FFEE00'), '#000000');
  assert.equal(resolveHighContrastTextColor('#FFB800'), '#000000');
  assert.equal(resolveHighContrastTextColor('#00D2FF'), '#000000');

  assert.equal(resolveHighContrastTextColor('#0461B9'), '#FFFFFF');
  assert.equal(resolveHighContrastTextColor('#0086F8'), '#FFFFFF');
  assert.equal(resolveHighContrastTextColor('#D92323'), '#FFFFFF');
  assert.equal(resolveHighContrastTextColor('#000000'), '#FFFFFF');
  assert.equal(resolveHighContrastTextColor('rgb(255, 230, 0)'), '#000000');
  assert.equal(resolveHighContrastTextColor('invalid'), '#FFFFFF');
});

test('Batch #23: resolveTeamBroadcastName prefers displayShortName then stripped name then shortName', () => {
  assert.equal(
    resolveTeamBroadcastName({
      name: 'Natus Vincere',
      displayShortName: 'NAVI',
      shortName: 'NAV',
    }),
    'NAVI',
  );
  assert.equal(
    resolveTeamBroadcastName({
      name: 'Team Vitality',
      displayShortName: '',
      shortName: 'VIT',
    }),
    'VITALITY',
  );
  assert.equal(
    resolveTeamBroadcastName({
      name: '',
      displayShortName: '',
      shortName: 'fze',
    }),
    'FZE',
  );
  assert.equal(resolveTeamBroadcastName(null), 'TEAM');
});

test('Batch #23: hasTeamWonCurrentMap and resolveMatchEndWinnerBanner detect gameover & deciding round wins accurately', () => {
  // MR12 / MR15 / OT thresholds
  assert.equal(hasTeamWonCurrentMap(12, 8, 'CS2_MR12'), false);
  assert.equal(hasTeamWonCurrentMap(13, 8, 'CS2_MR12'), true);
  assert.equal(hasTeamWonCurrentMap(15, 15, 'CS2_MR12'), false);
  assert.equal(hasTeamWonCurrentMap(16, 14, 'CS2_MR12'), true);
  assert.equal(hasTeamWonCurrentMap(16, 15, 'CS2_MR12'), false);
  assert.equal(hasTeamWonCurrentMap(19, 17, 'CS2_MR12'), true);
  assert.equal(hasTeamWonCurrentMap(16, 12, 'CSGO_MR15'), true);

  const naviMeta = {
    name: 'Natus Vincere',
    displayShortName: 'NAVI',
    shortName: 'NAV',
    primaryColor: '#FFEE00',
    logoBgColor: '#FFEE00',
  };
  const fazeMeta = {
    name: 'FaZe Clan',
    displayShortName: 'FAZE',
    shortName: 'FZE',
    primaryColor: '#E11D48',
    logoBgColor: '#E11D48',
  };

  // Match-deciding round win on round.phase === 'over' (even before map.phase === 'gameover')
  const decidingRound = resolveMatchEndWinnerBanner({
    mapPhase: 'live',
    roundPhase: 'over',
    roundWinTeam: 'CT',
    leftTeam: { side: 'CT', roundScore: 13, seriesScore: 1, meta: naviMeta },
    rightTeam: { side: 'T', roundScore: 9, seriesScore: 0, meta: fazeMeta },
    halftimeFormat: 'CS2_MR12',
  });
  assert.deepEqual(decidingRound, {
    side: 'left',
    winnerBroadcastName: 'NAVI',
    accentColor: '#FFEE00',
    textColor: '#000000',
    bannerText: 'NAVI WINS THE MATCH',
  });

  // Non-deciding round win (e.g. 12-9) must NOT trigger match-win banner
  assert.equal(
    resolveMatchEndWinnerBanner({
      mapPhase: 'live',
      roundPhase: 'over',
      roundWinTeam: 'CT',
      leftTeam: { side: 'CT', roundScore: 12, seriesScore: 1, meta: naviMeta },
      rightTeam: { side: 'T', roundScore: 9, seriesScore: 0, meta: fazeMeta },
      halftimeFormat: 'CS2_MR12',
    }),
    null,
  );

  // Dark accent winner gets crisp #FFFFFF text on map.phase === 'gameover'
  const darkWinner = resolveMatchEndWinnerBanner({
    mapPhase: 'gameover',
    roundPhase: 'over',
    roundWinTeam: 'T',
    leftTeam: { side: 'CT', roundScore: 10, seriesScore: 0, meta: naviMeta },
    rightTeam: { side: 'T', roundScore: 13, seriesScore: 1, meta: fazeMeta },
    halftimeFormat: 'CS2_MR12',
  });
  assert.deepEqual(darkWinner, {
    side: 'right',
    winnerBroadcastName: 'FAZE',
    accentColor: '#E11D48',
    textColor: '#FFFFFF',
    bannerText: 'FAZE WINS THE MATCH',
  });

  // Tied match at gameover (e.g. 15-15 MR15 or 12-12 MR12) must show MATCH DRAW, never TEAM WINS THE MATCH
  const drawWithFinalRoundWinner = resolveMatchEndWinnerBanner({
    mapPhase: 'gameover',
    roundPhase: 'over',
    roundWinTeam: 'T',
    leftTeam: { side: 'CT', roundScore: 15, seriesScore: 1, meta: naviMeta },
    rightTeam: { side: 'T', roundScore: 15, seriesScore: 0, meta: fazeMeta },
    halftimeFormat: 'CSGO_MR15',
  });
  assert.deepEqual(drawWithFinalRoundWinner, {
    side: 'draw',
    isDraw: true,
    roundWinnerSide: 'right',
    winnerBroadcastName: 'DRAW',
    accentColor: '#282828',
    textColor: '#FFFFFF',
    bannerText: 'MATCH DRAW',
  });

  const drawNoRoundWinTeam = resolveMatchEndWinnerBanner({
    mapPhase: 'gameover',
    roundPhase: 'over',
    roundWinTeam: null,
    leftTeam: { side: 'CT', roundScore: 12, seriesScore: 0, meta: naviMeta },
    rightTeam: { side: 'T', roundScore: 12, seriesScore: 0, meta: fazeMeta },
    halftimeFormat: 'CS2_MR12',
  });
  assert.deepEqual(drawNoRoundWinTeam, {
    side: 'draw',
    isDraw: true,
    roundWinnerSide: null,
    winnerBroadcastName: 'DRAW',
    accentColor: '#282828',
    textColor: '#FFFFFF',
    bannerText: 'MATCH DRAW',
  });

  // Uninitialized 0-0 gameover with equal series scores returns null
  assert.equal(
    resolveMatchEndWinnerBanner({
      mapPhase: 'gameover',
      roundPhase: 'over',
      roundWinTeam: null,
      leftTeam: { side: 'CT', roundScore: 0, seriesScore: 0, meta: naviMeta },
      rightTeam: { side: 'T', roundScore: 0, seriesScore: 0, meta: fazeMeta },
      halftimeFormat: 'CS2_MR12',
    }),
    null,
  );

  // OverlayFlags sanitization preserves testMatchWinBannerNonce & testMatchWinClearNonce
  const sanitized = sanitizeOverlayFlags({
    testMatchWinBannerNonce: 4,
    testMatchWinClearNonce: 2,
  });
  assert.equal(sanitized.testMatchWinBannerNonce, 4);
  assert.equal(sanitized.testMatchWinClearNonce, 2);
});

test('Batch #24: FixturesScene TBD preset, two-zone routing, scaleX auto-fit & sanitizeFixturesSceneConfig', () => {
  // FIXTURES routes inside the Two-Zone ESL Broadcast shell
  assert.equal(sanitizeBroadcastScene('FIXTURES'), 'FIXTURES');
  assert.equal(isTwoZoneEslScene('FIXTURES'), true);

  // DEFAULT_FIXTURES_SCENE includes seeded late-day TBD elimination rows and default ESL header labels
  assert.equal(DEFAULT_FIXTURES_SCENE.streamSubtitle, 'A STREAM');
  assert.equal(DEFAULT_FIXTURES_SCENE.sceneTitle, 'MATCHUPS');
  assert.equal(DEFAULT_FIXTURES_SCENE.stageHeading, 'GROUP STAGE');
  assert.equal(DEFAULT_FIXTURES_SCENE.defaultTimezone, 'BRT');
  assert.equal(DEFAULT_FIXTURES_SCENE.rows.length >= 2, true);
  assert.equal(DEFAULT_FIXTURES_SCENE.rows[0].teamAId, TBD_TEAM_ID);
  assert.equal(DEFAULT_FIXTURES_SCENE.rows[0].teamAName, TBD_TEAM_DISPLAY_NAME);

  // Explicit empty rows array is preserved while omitted rows falls back to defaults
  const explicitEmpty = sanitizeFixturesSceneConfig({ rows: [] });
  assert.deepEqual(explicitEmpty.rows, []);
  const defaulted = sanitizeFixturesSceneConfig({});
  assert.equal(defaulted.rows.length, DEFAULT_FIXTURES_SCENE.rows.length);

  // Horizontal scaleX auto-fit fits <=307px unscaled and scales down >307px names
  assert.equal(computeMaxWidthScaleX(240, 307), 1);
  assert.equal(computeMaxWidthScaleX(307, 307), 1);
  assert.ok(Math.abs(computeMaxWidthScaleX(614, 307) - 0.5) < 1e-6);

  // Team side resolution: TBD uses #000000 black tile, registered teams use accent color + logo
  const teamMap = new Map<string, TeamMetadata>([
    [
      'faze',
      {
        id: 'faze',
        name: 'FaZe Clan',
        shortName: 'FAZE',
        logoUrl: 'data:image/png;base64,AAA',
        primaryColor: '#E11D48',
        logoBgColor: '#E11D48',
        country: 'EU',
      },
    ],
  ]);

  const tbdSide = resolveFixtureSceneSideDisplay({
    teamId: TBD_TEAM_ID,
    teamName: 'TBD',
    teamById: teamMap,
    fallbackAccentHex: '#0086F8',
  });
  assert.equal(tbdSide.isTbd, true);
  assert.equal(tbdSide.tileBgColor, '#000000');
  assert.equal(tbdSide.displayName, 'TO BE DECIDED');
  assert.equal(tbdSide.shortName, 'TBD');

  const fazeSide = resolveFixtureSceneSideDisplay({
    teamId: 'faze',
    teamName: 'FaZe Clan',
    teamById: teamMap,
    fallbackAccentHex: '#0086F8',
  });
  assert.equal(fazeSide.isTbd, false);
  assert.equal(fazeSide.tileBgColor, '#E11D48');
  assert.equal(fazeSide.displayName, 'FAZE CLAN');
  assert.equal(fazeSide.logoUrl, 'data:image/png;base64,AAA');

  // Time pill resolves raw HH:MM, ISO datetime, and COMPLETED score
  assert.equal(
    resolveFixtureSceneTimeLabel({ scheduledTime: '11:00', status: 'SCHEDULED' }),
    '11:00',
  );
  assert.equal(
    resolveFixtureSceneTimeLabel({ scheduledTime: '2026-11-24T14:30', status: 'SCHEDULED' }),
    '14:30',
  );
  assert.equal(
    resolveFixtureSceneTimeLabel({
      scheduledTime: '14:30',
      status: 'COMPLETED',
      scoreA: 2,
      scoreB: 1,
    }),
    '2:1',
  );

  // Convert Tournament Fixtures including TBD teams into Matchups Scene rows
  const converted = convertScheduledFixturesToSceneRows(
    [
      {
        id: 'fix-1',
        teamAId: 'faze',
        teamBId: TBD_TEAM_ID,
        scheduledAt: '2026-11-24T17:15',
        seriesFormat: 'BO3',
        stageSubtitle: 'ELIMINATION',
        broadcastHeadline: 'ELIM',
        status: 'SCHEDULED',
      },
    ],
    teamMap,
    'UTC',
  );
  assert.equal(converted.length, 1);
  assert.equal(converted[0].teamAName, 'FaZe Clan');
  assert.equal(converted[0].teamBName, 'TO BE DECIDED');
  assert.equal(converted[0].scheduledTime, '17:15');
  assert.equal(converted[0].timezone, 'UTC');
});

import {
  createInitialFaceOffTimelineState,
  evaluateFaceOffStingerTimelineTick,
  FACE_OFF_GAMEON_TRIGGER_SEC,
  FACE_OFF_GAMEON_VIDEO_URL,
  FACE_OFF_STINGER_AUDIO_URL,
  FACE_OFF_STINGER_EXIT_DURATION_MS,
  FACE_OFF_STINGER_EXIT_OFFSET_SEC,
  resolveFaceOffRosterSlots,
} from './stagexLogic';
import { getFlagCdnUrl } from './flagsApiCountries';

test('Batch #26: resolveFaceOffRosterSlots limits to 5 uppercased aliases & getFlagCdnUrl supports w160', () => {
  const players = [
    { alias: 'device', steamId64: '1' },
    { alias: 'karrigan', steamId64: '2' },
    { alias: 'ropz', steamId64: '3' },
    { alias: 'broky', steamId64: '4' },
    { alias: 'rain', steamId64: '5' },
    { alias: 'coachExtra', steamId64: '6' },
  ];
  assert.deepEqual(resolveFaceOffRosterSlots(players, 5), [
    'DEVICE',
    'KARRIGAN',
    'ROPZ',
    'BROKY',
    'RAIN',
  ]);
  assert.equal(getFlagCdnUrl('dk'), 'https://flagcdn.com/w80/dk.png');
  assert.equal(getFlagCdnUrl('dk', 160), 'https://flagcdn.com/w160/dk.png');
});

test('Batch #26: evaluateFaceOffStingerTimelineTick enforces 16.0s /stinger.mp3 drop -> 2.0s /GAMEON.mp4 offset -> 1000ms exit', () => {
  assert.equal(FACE_OFF_STINGER_AUDIO_URL, '/stinger.mp3');
  assert.equal(FACE_OFF_GAMEON_VIDEO_URL, '/GAMEON.mp4');
  assert.equal(FACE_OFF_GAMEON_TRIGGER_SEC, 16.0);
  assert.equal(FACE_OFF_STINGER_EXIT_OFFSET_SEC, 2.0);
  assert.equal(FACE_OFF_STINGER_EXIT_DURATION_MS, 1000);

  let state = {
    ...createInitialFaceOffTimelineState(),
    isActive: true,
  };

  // Before 16.0s: Face-Off Stinger stays up, GAMEON.mp4 does NOT trigger
  const preDrop = evaluateFaceOffStingerTimelineTick(state, {
    stingerAudioTimeSec: 15.95,
    stingerAudioEnded: false,
    stingerAudioError: false,
    gameonVideoTimeSec: 0,
    gameonVideoEnded: false,
    gameonVideoError: false,
    elapsedWallMs: 15950,
    nowMs: 15950,
    startOffsetSec: 0,
  });
  assert.equal(preDrop.shouldTriggerGameon, false);
  assert.equal(preDrop.shouldTriggerFaceOffExit, false);
  assert.equal(preDrop.shouldFinishSession, false);

  // At exact 16.0s of /stinger.mp3: triggers /GAMEON.mp4 in front
  const at16s = evaluateFaceOffStingerTimelineTick(state, {
    stingerAudioTimeSec: 16.0,
    stingerAudioEnded: false,
    stingerAudioError: false,
    gameonVideoTimeSec: 0,
    gameonVideoEnded: false,
    gameonVideoError: false,
    elapsedWallMs: 16000,
    nowMs: 16000,
    startOffsetSec: 0,
  });
  assert.equal(at16s.shouldTriggerGameon, true);
  assert.equal(at16s.shouldTriggerFaceOffExit, false);
  state = {
    ...state,
    hasTriggeredGameon: true,
    isGameonVisible: true,
    gameonTriggeredAtAudioSec: at16s.effectiveTimelineSec,
  };

  // At 1.9s into /GAMEON.mp4: Face-Off Stinger holds behind /GAMEON.mp4
  const before2sVideo = evaluateFaceOffStingerTimelineTick(state, {
    stingerAudioTimeSec: 17.9,
    stingerAudioEnded: false,
    stingerAudioError: false,
    gameonVideoTimeSec: 1.9,
    gameonVideoEnded: false,
    gameonVideoError: false,
    elapsedWallMs: 17900,
    nowMs: 17900,
    startOffsetSec: 0,
  });
  assert.equal(before2sVideo.shouldTriggerFaceOffExit, false);

  // At 2.0s into /GAMEON.mp4: Face-Off Stinger initiates exact 1000ms exit transition
  const at2sVideo = evaluateFaceOffStingerTimelineTick(state, {
    stingerAudioTimeSec: 18.0,
    stingerAudioEnded: false,
    stingerAudioError: false,
    gameonVideoTimeSec: 2.0,
    gameonVideoEnded: false,
    gameonVideoError: false,
    elapsedWallMs: 18000,
    nowMs: 18000,
    startOffsetSec: 0,
  });
  assert.equal(at2sVideo.shouldTriggerFaceOffExit, true);
  assert.equal(at2sVideo.shouldHideFaceOffNow, false);
  state = {
    ...state,
    hasTriggeredFaceOffExit: true,
    faceOffExitStartedAtMs: 18000,
  };

  // 1000ms later (t = 19.0s): Face-Off Stinger finishes exit and unmounts while GAMEON.mp4 still plays
  const afterExit = evaluateFaceOffStingerTimelineTick(state, {
    stingerAudioTimeSec: 19.0,
    stingerAudioEnded: false,
    stingerAudioError: false,
    gameonVideoTimeSec: 3.0,
    gameonVideoEnded: false,
    gameonVideoError: false,
    elapsedWallMs: 19000,
    nowMs: 19000,
    startOffsetSec: 0,
  });
  assert.equal(afterExit.shouldHideFaceOffNow, true);
  assert.equal(afterExit.shouldFinishSession, false);
  state = {
    ...state,
    isFaceOffHidden: true,
  };

  // When both GAMEON.mp4 and stinger.mp3 finish: session finishes cleanly
  const done = evaluateFaceOffStingerTimelineTick(state, {
    stingerAudioTimeSec: 23.64,
    stingerAudioEnded: true,
    stingerAudioError: false,
    gameonVideoTimeSec: 7.71,
    gameonVideoEnded: true,
    gameonVideoError: false,
    elapsedWallMs: 23700,
    nowMs: 23700,
    startOffsetSec: 0,
  });
  assert.equal(done.shouldFinishSession, true);

  // Quick-seek 16.0s Drop Test triggers GAMEON.mp4 on tick 1
  const quickSeekTick = evaluateFaceOffStingerTimelineTick(
    { ...createInitialFaceOffTimelineState(), isActive: true },
    {
      stingerAudioTimeSec: 16.0,
      stingerAudioEnded: false,
      stingerAudioError: false,
      gameonVideoTimeSec: 0,
      gameonVideoEnded: false,
      gameonVideoError: false,
      elapsedWallMs: 16,
      nowMs: 1016,
      startOffsetSec: 16.0,
    },
  );
  assert.equal(quickSeekTick.shouldTriggerGameon, true);
});

import {
  resolveFaceOffTeamPlayers,
  resolveNextPlayerAfterEdit,
  resolveNextTeamAfterEdit,
} from './stagexLogic';

test('Batch #27: resolveFaceOffTeamPlayers resolves offline configured 5-man rosters without live GSI telemetry and supplements deduplicated live stand-ins', () => {
  const configuredPlayers = [
    { steamId64: '76561198000000001', alias: 'stavn', teamId: 'team-heroic' },
    { steamId64: '76561198000000002', alias: 'sjuush', teamId: 'team-heroic' },
    { steamId64: '76561198000000003', alias: 'cadiaN', teamId: 'team-heroic' },
    { steamId64: '76561198000000004', alias: 'refrezh', teamId: 'team-heroic' },
    { steamId64: '76561198000000005', alias: 'TeSeS', teamId: 'team-heroic' },
    { steamId64: '76561198000000006', alias: 'extraSub', teamId: 'team-heroic' },
    { steamId64: '76561198000000011', alias: 'apEX', teamId: 'team-vit' },
    { steamId64: '76561198000000012', alias: 'ZywOo', teamId: 'team-vit' },
  ];

  // Offline: liveHydratedPlayers is empty -> all 5 configured HEROIC players render
  assert.deepEqual(
    resolveFaceOffTeamPlayers({
      teamId: 'team-heroic',
      configuredPlayers,
      liveHydratedPlayers: [],
      limit: 5,
    }),
    ['STAVN', 'SJUUSH', 'CADIAN', 'REFREZH', 'TESES'],
  );

  // Partial configured roster (2) + live GSI supplement (deduplicating ZywOo)
  assert.deepEqual(
    resolveFaceOffTeamPlayers({
      teamId: 'team-vit',
      configuredPlayers,
      liveHydratedPlayers: [
        { steamId64: '76561198000000012', alias: 'ZywOo', teamId: 'team-vit' },
        { steamId64: '76561198000000013', alias: 'ropz', teamId: 'team-vit' },
        { steamId64: '76561198000000014', alias: 'flameZ', teamId: 'team-vit' },
      ],
      limit: 5,
    }),
    ['APEX', 'ZYWOO', 'ROPZ', 'FLAMEZ'],
  );
});

test('Batch #27: resolveNextPlayerAfterEdit steps sequentially through filteredPlayers and closes after final player or new creation', () => {
  const filtered = [
    { steamId64: '101', alias: 'PlayerOne' },
    { steamId64: '102', alias: 'PlayerTwo' },
    { steamId64: '103', alias: 'PlayerThree' },
  ];

  assert.equal(resolveNextPlayerAfterEdit(filtered, null), null);
  assert.equal(resolveNextPlayerAfterEdit(filtered, '101')?.steamId64, '102');
  assert.equal(resolveNextPlayerAfterEdit(filtered, '102')?.steamId64, '103');
  assert.equal(resolveNextPlayerAfterEdit(filtered, '103'), null);
  assert.equal(resolveNextPlayerAfterEdit(filtered, '999'), null);
});

test('resolveNextTeamAfterEdit steps sequentially through teams and closes after final team or new creation', () => {
  const registeredTeams = [
    { id: 'team-navi', name: 'Natus Vincere' },
    { id: 'team-g2', name: 'G2 Esports' },
    { id: 'team-vit', name: 'Team Vitality' },
  ];

  assert.equal(resolveNextTeamAfterEdit(registeredTeams, null), null);
  assert.equal(resolveNextTeamAfterEdit(registeredTeams, 'team-navi')?.id, 'team-g2');
  assert.equal(resolveNextTeamAfterEdit(registeredTeams, 'team-g2')?.id, 'team-vit');
  assert.equal(resolveNextTeamAfterEdit(registeredTeams, 'team-vit'), null);
  assert.equal(resolveNextTeamAfterEdit(registeredTeams, 'team-missing'), null);
});

test('Batch #28: resolveVerticalRailTransitionKind differentiates FIRST_ENTRY, RAIL_TO_RAIL, and SETTLED', () => {
  // Embedded Manager Switcher previews and outgoing stationary layers stay SETTLED
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: true,
      incomingScene: 'FIXTURES',
      outgoingScene: 'HALFTIME_SCORE',
    }),
    'SETTLED',
  );
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      isOutgoingLayer: true,
      incomingScene: 'HALFTIME_SCORE',
      outgoingScene: 'FIXTURES',
    }),
    'SETTLED',
  );

  // Non-vertical-rail scenes (Gameplay, Starting Soon, Map Veto) stay SETTLED
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'IN_GAME_HUD',
      outgoingScene: 'FIXTURES',
    }),
    'SETTLED',
  );
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'MAP_VETO',
      outgoingScene: 'STARTING_SOON',
    }),
    'SETTLED',
  );

  // First entry or entering from Gameplay / Transparent / Map Veto -> FIRST_ENTRY
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'FIXTURES',
      outgoingScene: null,
    }),
    'FIRST_ENTRY',
  );
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'HALFTIME_SCORE',
      outgoingScene: 'IN_GAME_HUD',
    }),
    'FIRST_ENTRY',
  );
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'FINAL_MAP_SCORE',
      outgoingScene: 'MAP_VETO',
    }),
    'FIRST_ENTRY',
  );

  // Rail-to-Rail cut -> RAIL_TO_RAIL (Tourney Panel stays stationary, Main Zone wipes with 1pt white leading edge)
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'HALFTIME_SCORE',
      outgoingScene: 'FIXTURES',
    }),
    'RAIL_TO_RAIL',
  );
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'STANDINGS_BRACKET',
      outgoingScene: 'MATCH_SUMMARY',
    }),
    'RAIL_TO_RAIL',
  );
});

test('Batch #31: sanitizeOverlayFlags, isScoreboardMatchPausedState, and economy drawer pause/round-over gating', () => {
  const defaultFlags = sanitizeOverlayFlags(undefined);
  assert.equal(defaultFlags.testRoundWinPreview, null);
  assert.equal(defaultFlags.testMatchPausedPreview, false);

  const leftPreview = sanitizeOverlayFlags({
    testRoundWinPreview: 'left',
    testMatchPausedPreview: false,
  });
  assert.equal(leftPreview.testRoundWinPreview, 'left');
  assert.equal(leftPreview.testMatchPausedPreview, false);

  const rightPreview = sanitizeOverlayFlags({
    testRoundWinPreview: 'right',
    testMatchPausedPreview: true,
  });
  assert.equal(rightPreview.testRoundWinPreview, 'right');
  assert.equal(rightPreview.testMatchPausedPreview, true);

  const invalidPreview = sanitizeOverlayFlags({
    testRoundWinPreview: 'center' as unknown as null,
  });
  assert.equal(invalidPreview.testRoundWinPreview, null);

  assert.equal(isScoreboardMatchPausedState('paused', false), true);
  assert.equal(isScoreboardMatchPausedState('pause', false), true);
  assert.equal(isScoreboardMatchPausedState('admin_pause', false), true);
  assert.equal(isScoreboardMatchPausedState('admin_paused', false), true);
  assert.equal(isScoreboardMatchPausedState('timeout_ct', false), true);
  assert.equal(isScoreboardMatchPausedState('timeout_t', false), true);
  assert.equal(
    isScoreboardMatchPausedState('timeout_ct', false, { excludeTeamTimeouts: true }),
    false,
  );
  assert.equal(
    isScoreboardMatchPausedState('timeout_t', false, { excludeTeamTimeouts: true }),
    false,
  );
  assert.equal(
    isScoreboardMatchPausedState('paused', false, { excludeTeamTimeouts: true }),
    true,
  );
  assert.equal(
    isScoreboardMatchPausedState('admin_pause', false, { excludeTeamTimeouts: true }),
    true,
  );
  assert.equal(
    isScoreboardMatchPausedState('timeout_ct', true, { excludeTeamTimeouts: true }),
    true,
  );
  assert.equal(
    isScoreboardMatchPausedState('timeout_ct', false, {
      pauseBugMode: 'ADMIN_PAUSE',
      excludeTeamTimeouts: true,
    }),
    true,
  );
  assert.equal(isScoreboardMatchPausedState('freezetime', true), true);
  assert.equal(
    isScoreboardMatchPausedState('live', false, { pauseBugMode: 'ADMIN_PAUSE' }),
    true,
  );
  assert.equal(
    isScoreboardMatchPausedState('live', false, {
      timeoutActive: true,
      timeoutCallingSide: 'ADMIN_PAUSE',
    }),
    true,
  );
  assert.equal(
    isScoreboardMatchPausedState('live', false, {
      timeoutActive: true,
      timeoutCallingSide: 'PAUSED',
    }),
    true,
  );
  assert.equal(isScoreboardMatchPausedState('freezetime', false), false);
  assert.equal(isScoreboardMatchPausedState('live', false), false);
  assert.equal(isScoreboardMatchPausedState('over', false), false);

  const hiddenOnPause = resolveFreezetimeSubPanelPhase({
    isFreezetime: true,
    isTimeoutActive: false,
    hasImpactPlayer: false,
    freezetimeElapsedMs: 1200,
    roundPhase: 'freezetime',
    isMatchPausedOrRoundOver: true,
  });
  assert.equal(hiddenOnPause.activePanel, 'HIDDEN');

  const visibleOnFreezetime = resolveFreezetimeSubPanelPhase({
    isFreezetime: true,
    isTimeoutActive: false,
    hasImpactPlayer: false,
    freezetimeElapsedMs: 1200,
    roundPhase: 'freezetime',
    isMatchPausedOrRoundOver: false,
  });
  assert.equal(visibleOnFreezetime.activePanel, 'ECONOMY');
});

test('Batch #33: sanitizeOverlayFlags handles testPlantingPreview & testDefusingPreview and hydratePlayersAndTeams preserves live ADR when meta.statAdr is 0', () => {
  const defaults = sanitizeOverlayFlags(undefined);
  assert.equal(defaults.testPlantingPreview, false);
  assert.equal(defaults.testDefusingPreview, false);

  const enabled = sanitizeOverlayFlags({
    testPlantingPreview: true,
    testDefusingPreview: true,
  });
  assert.equal(enabled.testPlantingPreview, true);
  assert.equal(enabled.testDefusingPreview, true);

  const live = createInitialLiveTelemetry('de_mirage');
  live.players = [
    {
      steamId64: '76561198000000001',
      name: 's1mple',
      observerSlot: 1,
      rawObserverSlot: 1,
      teamSide: 'CT',
      hp: 100,
      armor: 100,
      helmet: true,
      money: 800,
      kills: 2,
      deaths: 0,
      assists: 0,
      damage: 180,
      adr: 92.4,
      hsPercent: 50,
      activeWeapon: 'weapon_ak47',
      ammoClip: 30,
      ammoReserve: 90,
      weapons: ['weapon_ak47'],
      utility: [],
      hasDefuseKit: false,
      hasBomb: false,
      isAlive: true,
      flashed: 0,
    },
    {
      steamId64: '76561198000000002',
      name: 'b1t',
      observerSlot: 2,
      rawObserverSlot: 2,
      teamSide: 'CT',
      hp: 100,
      armor: 100,
      helmet: true,
      money: 800,
      kills: 1,
      deaths: 0,
      assists: 0,
      damage: 110,
      adr: 75.0,
      hsPercent: 100,
      activeWeapon: 'weapon_m4a1_silencer',
      ammoClip: 20,
      ammoReserve: 80,
      weapons: ['weapon_m4a1_silencer'],
      utility: [],
      hasDefuseKit: false,
      hasBomb: false,
      isAlive: true,
      flashed: 0,
    },
  ];

  const testTeams: TeamMetadata[] = [
    {
      id: 'team-alpha',
      name: 'Alpha Five',
      shortName: 'ALF',
      logoUrl: '',
      primaryColor: '#00D2FF',
      country: 'UA',
    },
    {
      id: 'team-bravo',
      name: 'Bravo Five',
      shortName: 'BRV',
      logoUrl: '',
      primaryColor: '#FFB800',
      country: 'BR',
    },
  ];

  const metaWithZeroStatAdr: PlayerMetadata[] = [
    {
      steamId64: '76561198000000001',
      alias: 's1mple',
      realName: 'Oleksandr',
      teamId: testTeams[0].id,
      country: 'UA',
      role: 'AWPer',
      statRoundsPlayed: 4,
      statKills: 6,
      statAdr: 0,
    },
    {
      steamId64: '76561198000000002',
      alias: 'b1t',
      realName: 'Valerii',
      teamId: testTeams[0].id,
      country: 'UA',
      role: 'Rifler',
      statRoundsPlayed: 4,
      statKills: 5,
      statAdr: 104.6,
    },
  ];

  const hydrated = hydratePlayersAndTeams(live, testTeams, metaWithZeroStatAdr, {
    teamAId: testTeams[0].id,
    teamBId: testTeams[1].id,
    teamASide: 'CT',
    seriesFormat: 'BO3',
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
    currentMapName: 'de_mirage',
    vetoSteps: [],
  });

  const p1 = hydrated.hydratedTeamA.players.find((p) => p.steamId64 === '76561198000000001');
  const p2 = hydrated.hydratedTeamA.players.find((p) => p.steamId64 === '76561198000000002');
  assert.equal(p1?.adr, 92.4);
  assert.equal(p2?.adr, 104.6);
});

test('Batch #39: resolveSceneWipeTransitionMode routes PASS_THROUGH_RAIL, RAIL_FIRST_ENTRY, RAIL_TO_RAIL, and SETTLED', () => {
  assert.equal(
    resolveSceneWipeTransitionMode({
      embedded: false,
      incomingScene: 'IN_GAME_HUD',
      outgoingScene: 'STANDINGS_BRACKET',
    }),
    'PASS_THROUGH_RAIL',
  );
  assert.equal(
    resolveSceneWipeTransitionMode({
      embedded: false,
      incomingScene: 'STARTING_SOON',
      outgoingScene: 'IN_GAME_HUD',
    }),
    'PASS_THROUGH_RAIL',
  );
  assert.equal(
    resolveSceneWipeTransitionMode({
      embedded: false,
      incomingScene: 'STANDINGS_BRACKET',
      outgoingScene: 'IN_GAME_HUD',
    }),
    'RAIL_FIRST_ENTRY',
  );
  assert.equal(
    resolveSceneWipeTransitionMode({
      embedded: false,
      incomingScene: 'MAP_COMPARISON',
      outgoingScene: 'STANDINGS_BRACKET',
    }),
    'RAIL_TO_RAIL',
  );
  assert.equal(
    resolveSceneWipeTransitionMode({
      embedded: false,
      incomingScene: 'IN_GAME_HUD',
      outgoingScene: null,
    }),
    'SETTLED',
  );
  assert.equal(
    resolveSceneWipeTransitionMode({
      embedded: true,
      incomingScene: 'IN_GAME_HUD',
      outgoingScene: 'STANDINGS_BRACKET',
    }),
    'SETTLED',
  );
});

test('Batch #39: computeGroupStandings merges completed matchHistory without double-counting fixtures and applies overrides', () => {
  const teams: TeamMetadata[] = [
    { id: 't1', name: 'Team One', shortName: 'ONE', logoUrl: '', primaryColor: '#FFE314', country: 'BR' },
    { id: 't2', name: 'Team Two', shortName: 'TWO', logoUrl: '', primaryColor: '#00D2FF', country: 'DK' },
    { id: 't3', name: 'Team Three', shortName: 'THR', logoUrl: '', primaryColor: '#FF4444', country: 'FR' },
  ];
  const group: TournamentGroup = {
    id: 'grp-a',
    name: 'Group A',
    advanceCount: 2,
    teamIds: ['t1', 't2', 't3'],
  };
  const fixtures: FixtureItem[] = [
    {
      id: 'fix-1',
      teamAId: 't1',
      teamBId: 't2',
      scoreA: 2,
      scoreB: 0,
      status: 'COMPLETED',
      seriesFormat: 'BO3',
      scheduledAt: '2026-11-26T12:00:00Z',
      stageGroup: 'Group A',
      stageSubtitle: 'Group A',
      broadcastHeadline: 'Opening Match',
    },
  ];
  const matchHistory: MatchHistoryDatabase = {
    version: 1,
    updatedAtMs: 1000,
    activeMatchId: null,
    activeSeriesId: null,
    series: {
      'ser-fix-1': {
        seriesId: 'ser-fix-1',
        fixtureId: 'fix-1',
        seriesFormat: 'BO3',
        teamAId: 't1',
        teamBId: 't2',
        teamAName: 'Team One',
        teamBName: 'Team Two',
        teamAShortName: 'ONE',
        teamBShortName: 'TWO',
        scoreA: 2,
        scoreB: 0,
        winnerTeamId: 't1',
        isCompleted: true,
        vetoSteps: [],
        startedAtMs: 100,
        updatedAtMs: 200,
      },
      'ser-hist-2': {
        seriesId: 'ser-hist-2',
        fixtureId: null,
        seriesFormat: 'BO1',
        teamAId: 't2',
        teamBId: 't3',
        teamAName: 'Team Two',
        teamBName: 'Team Three',
        teamAShortName: 'TWO',
        teamBShortName: 'THR',
        scoreA: 1,
        scoreB: 0,
        winnerTeamId: 't2',
        isCompleted: true,
        vetoSteps: [],
        startedAtMs: 300,
        updatedAtMs: 400,
      },
    },
    maps: {
      'map-1': {
        matchId: 'map-1',
        seriesId: 'ser-fix-1',
        mapName: 'de_mirage',
        halftimeFormat: 'CS2_MR12',
        teamAId: 't1',
        teamBId: 't2',
        teamAName: 'Team One',
        teamBName: 'Team Two',
        initialTeamASide: 'CT',
        scoreA: 13,
        scoreB: 5,
        winnerTeamId: 't1',
        isOvertime: false,
        isCompleted: true,
        startedAtMs: 100,
        updatedAtMs: 190,
        rounds: {},
      },
      'map-2': {
        matchId: 'map-2',
        seriesId: 'ser-hist-2',
        mapName: 'de_inferno',
        halftimeFormat: 'CS2_MR12',
        teamAId: 't2',
        teamBId: 't3',
        teamAName: 'Team Two',
        teamBName: 'Team Three',
        initialTeamASide: 'CT',
        scoreA: 13,
        scoreB: 9,
        winnerTeamId: 't2',
        isOvertime: false,
        isCompleted: true,
        startedAtMs: 300,
        updatedAtMs: 390,
        rounds: {},
      },
    },
  };

  const rows = computeGroupStandings(group, teams, fixtures, {
    matchHistory,
    overrides: {
      t3: { played: 2, wins: 2, losses: 0, roundDiff: 18, points: 6 },
    },
  });

  // t3 overridden to 6 pts ranks 1st; t1 (3 pts, +8) ranks 2nd without double-counting fix-1; t2 (3 pts, -4) ranks 3rd
  assert.equal(rows[0].team.id, 't3');
  assert.equal(rows[0].points, 6);
  assert.equal(rows[0].advances, true);
  assert.equal(rows[1].team.id, 't1');
  assert.equal(rows[1].played, 1);
  assert.equal(rows[1].roundDiff, 8);
  assert.equal(rows[1].advances, true);
  assert.equal(rows[2].team.id, 't2');
  assert.equal(rows[2].played, 2);
  assert.equal(rows[2].roundDiff, -4);
  assert.equal(rows[2].advances, false);
});

test('Batch #39: buildGslGroupBrackets resolves 4-team GSL progression and manual overrides', () => {
  const teams: TeamMetadata[] = [
    { id: 'a1', name: 'Alpha', shortName: 'ALP', logoUrl: '', primaryColor: '#FFE314', country: 'SE' },
    { id: 'a2', name: 'Bravo', shortName: 'BRV', logoUrl: '', primaryColor: '#00D2FF', country: 'DK' },
    { id: 'a3', name: 'Charlie', shortName: 'CHR', logoUrl: '', primaryColor: '#FF4444', country: 'FR' },
    { id: 'a4', name: 'Delta', shortName: 'DLT', logoUrl: '', primaryColor: '#22C55E', country: 'BR' },
  ];
  const group: TournamentGroup = {
    id: 'g-a',
    name: 'Group A',
    advanceCount: 2,
    teamIds: ['a1', 'a2', 'a3', 'a4'],
  };
  const fixtures: FixtureItem[] = [
    {
      id: 'gsl-m1-fix',
      teamAId: 'a1',
      teamBId: 'a2',
      scoreA: 13,
      scoreB: 7,
      status: 'COMPLETED',
      seriesFormat: 'BO1',
      scheduledAt: '2026-11-26T10:00:00Z',
      stageGroup: 'Group A',
      stageSubtitle: 'Opening A',
      broadcastHeadline: 'Group A Opening A',
    },
    {
      id: 'gsl-m2-fix',
      teamAId: 'a3',
      teamBId: 'a4',
      scoreA: 9,
      scoreB: 13,
      status: 'COMPLETED',
      seriesFormat: 'BO1',
      scheduledAt: '2026-11-26T11:00:00Z',
      stageGroup: 'Group A',
      stageSubtitle: 'Opening B',
      broadcastHeadline: 'Group A Opening B',
    },
  ];
  const matchConfig: MatchConfig = {
    ...DEFAULT_MATCH_CONFIG,
    teamAId: 'a1',
    teamBId: 'a4',
    seriesFormat: 'BO3',
  };

  const brackets = buildGslGroupBrackets([group], teams, fixtures, null, matchConfig, {
    overrides: {
      'gsl-g-a-m3': { scoreA: 2, scoreB: 1, status: 'COMPLETED' },
      'gsl-g-a-m4': { scoreA: 2, scoreB: 0, status: 'COMPLETED' },
    },
  });

  assert.equal(brackets.length, 1);
  const b = brackets[0];
  assert.equal(b.m1.winnerTeamId, 'a1');
  assert.equal(b.m2.winnerTeamId, 'a4');
  assert.equal(b.winnersMatch.teamA?.id, 'a1');
  assert.equal(b.winnersMatch.teamB?.id, 'a4');
  assert.equal(b.firstSeedTeam?.id, 'a1');
  assert.equal(b.elimMatch.teamA?.id, 'a2');
  assert.equal(b.elimMatch.teamB?.id, 'a3');
  assert.equal(b.deciderMatch.teamA?.id, 'a4');
  assert.equal(b.deciderMatch.teamB?.id, 'a2');
  assert.equal(b.deciderMatch.outcomeBadge, '2ND SEED');
});

test('Batch #39: buildPlayoffBracket supports SINGLE_ELIM_4 and SINGLE_ELIM_8 with overrides propagating to Grand Final', () => {
  const teams: TeamMetadata[] = [
    { id: 't1', name: 'One', shortName: 'ONE', logoUrl: '', primaryColor: '#FFE314', country: 'SE' },
    { id: 't2', name: 'Two', shortName: 'TWO', logoUrl: '', primaryColor: '#00D2FF', country: 'DK' },
    { id: 't3', name: 'Three', shortName: 'THR', logoUrl: '', primaryColor: '#FF4444', country: 'FR' },
    { id: 't4', name: 'Four', shortName: 'FOR', logoUrl: '', primaryColor: '#22C55E', country: 'BR' },
  ];
  const matchConfig: MatchConfig = {
    ...DEFAULT_MATCH_CONFIG,
    teamAId: 't1',
    teamBId: 't4',
    seriesFormat: 'BO3',
  };

  const fourTeam = buildPlayoffBracket([], teams, null, matchConfig, {
    bracketMode: 'SINGLE_ELIM_4',
    overrides: {
      'SEMIFINAL-1': { teamAId: 't1', teamBId: 't2', scoreA: 2, scoreB: 0, status: 'COMPLETED' },
      'SEMIFINAL-2': { teamAId: 't3', teamBId: 't4', scoreA: 1, scoreB: 2, status: 'COMPLETED' },
    },
  });

  assert.equal(fourTeam.quarterfinals.length, 0);
  assert.equal(fourTeam.semifinals.length, 2);
  assert.equal(fourTeam.grandFinal.teamA?.id, 't1');
  assert.equal(fourTeam.grandFinal.teamB?.id, 't4');
  assert.equal(fourTeam.grandFinal.isOnHud, true);

  const eightTeam = buildPlayoffBracket([], teams, null, matchConfig, {
    bracketMode: 'SINGLE_ELIM_8',
    overrides: {
      'QUARTERFINAL-1': { teamAId: 't1', teamBId: 't2', scoreA: 2, scoreB: 1, status: 'COMPLETED' },
      'QUARTERFINAL-2': { teamAId: 't3', teamBId: 't4', scoreA: 0, scoreB: 2, status: 'COMPLETED' },
    },
  });

  assert.equal(eightTeam.quarterfinals.length, 4);
  assert.equal(eightTeam.semifinals[0].teamA?.id, 't1');
  assert.equal(eightTeam.semifinals[0].teamB?.id, 't4');
});

import { resolveFaceOffTeamRosterEntries } from './stagexLogic';

test('Batch #41: hydratePlayersAndTeams propagates single avatarUrl cleanly without portrait/bodyShot fields', () => {
  const baseLive = createInitialLiveTelemetry();
  const liveTelemetry: ReturnType<typeof createInitialLiveTelemetry> = {
    ...baseLive,
    map: {
      ...baseLive.map,
      round: 8,
    },
    players: [
      {
        steamId64: '76561198000000111',
        name: 'RawSteamName',
        observerSlot: 1,
        teamSide: 'CT',
        hp: 100,
        armor: 100,
        helmet: true,
        flashed: 0,
        money: 3200,
        roundKills: 1,
        roundKillHs: 0,
        roundDamage: 94,
        kills: 12,
        assists: 4,
        deaths: 8,
        mvps: 2,
        adr: 94,
        hsPercent: 50,
        activeWeapon: 'weapon_m4a1_silencer',
        weapons: ['weapon_m4a1_silencer'],
        utility: ['smoke', 'flash', 'he'],
        hasDefuseKit: true,
        hasBomb: false,
        ammoClip: 20,
        ammoReserve: 40,
        isAlive: true,
      },
    ],
  };

  const teams: TeamMetadata[] = [
    {
      id: 'team-ct',
      name: 'Ninjas in Pyjamas',
      shortName: 'NIP',
      logoUrl: '',
      primaryColor: '#FFE314',
      country: 'SE',
    },
    {
      id: 'team-t',
      name: 'Imperial Esports',
      shortName: 'IMP',
      logoUrl: '',
      primaryColor: '#00D2FF',
      country: 'BR',
    },
  ];
  const playersMeta: PlayerMetadata[] = [
    {
      steamId64: '76561198000000111',
      alias: 'REZ',
      realName: 'Fredrik Sterner',
      teamId: 'team-ct',
      country: 'SE',
      role: 'Rifler',
      avatarUrl: 'https://cdn.example.com/rez-avatar.png',
    },
  ];
  const matchConfig: MatchConfig = {
    ...DEFAULT_MATCH_CONFIG,
    teamAId: 'team-ct',
    teamBId: 'team-t',
    teamASide: 'CT',
  };

  const result = hydratePlayersAndTeams(liveTelemetry, teams, playersMeta, matchConfig);

  assert.equal(result.hydratedTeamA.players.length, 1);
  assert.equal(result.hydratedTeamA.players[0].alias, 'REZ');
  assert.equal(result.hydratedTeamA.players[0].avatarUrl, 'https://cdn.example.com/rez-avatar.png');
  assert.equal('portraitUrl' in result.hydratedTeamA.players[0], false);
  assert.equal('bodyShotUrl' in result.hydratedTeamA.players[0], false);
  assert.equal('avatarFraming' in result.hydratedTeamA.players[0], false);
});

test('Batch #41: resolveFaceOffTeamRosterEntries resolves roster entries with avatarUrl while preserving resolveFaceOffTeamPlayers', () => {
  const configuredPlayers = [
    {
      steamId64: '76561198000000201',
      alias: 'tabseN',
      teamId: 'team-big',
      avatarUrl: 'https://cdn.example.com/tabsen.png',
    },
    {
      steamId64: '76561198000000202',
      alias: 'Krimbo',
      teamId: 'team-big',
    },
  ];
  const entries = resolveFaceOffTeamRosterEntries({
    teamId: 'team-big',
    configuredPlayers,
    liveHydratedPlayers: [],
    limit: 5,
  });

  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], {
    alias: 'TABSEN',
    steamId64: '76561198000000201',
    avatarUrl: 'https://cdn.example.com/tabsen.png',
  });
  assert.equal(entries[1].alias, 'KRIMBO');
  assert.equal(entries[1].avatarUrl, undefined);

  const aliasesOnly = resolveFaceOffTeamPlayers({
    teamId: 'team-big',
    configuredPlayers,
    liveHydratedPlayers: [],
    limit: 5,
  });
  assert.deepEqual(aliasesOnly, ['TABSEN', 'KRIMBO']);
});

import { resolveActivePauseBugState } from './stagexLogic';

test('Batch #40: sanitizeOverlayFlags validates pauseBugMode and resolveActivePauseBugState resolves manual, GSI, and preview pauses cleanly', () => {
  assert.equal(sanitizeOverlayFlags({}).pauseBugMode, 'OFF');
  assert.equal(sanitizeOverlayFlags({ pauseBugMode: 'TECH_PAUSE' }).pauseBugMode, 'TECH_PAUSE');
  assert.equal(sanitizeOverlayFlags({ pauseBugMode: 'TACTICAL_PAUSE' }).pauseBugMode, 'TACTICAL_PAUSE');
  assert.equal(sanitizeOverlayFlags({ pauseBugMode: 'ADMIN_PAUSE' }).pauseBugMode, 'ADMIN_PAUSE');
  assert.equal(sanitizeOverlayFlags({ pauseBugMode: 'TIMEOUT' }).pauseBugMode, 'TIMEOUT');
  assert.equal(
    sanitizeOverlayFlags({ pauseBugMode: 'INVALID' as never }).pauseBugMode,
    'OFF',
  );

  // Manual Pause Bug modes take priority
  assert.deepEqual(
    resolveActivePauseBugState({
      pauseBugMode: 'TECH_PAUSE',
      testMatchPausedPreview: false,
      timeoutActive: false,
      timeoutCallingSide: null,
      gsiPhaseCountdownType: 'live',
      gsiRoundPhase: 'live',
    }),
    {
      isActive: true,
      mode: 'TECH_PAUSE',
      topLine: 'TECH',
      bottomLine: 'PAUSE',
    },
  );
  assert.deepEqual(
    resolveActivePauseBugState({
      pauseBugMode: 'TACTICAL_PAUSE',
    }),
    {
      isActive: true,
      mode: 'TACTICAL_PAUSE',
      topLine: 'TACTICAL',
      bottomLine: 'PAUSE',
    },
  );
  assert.deepEqual(
    resolveActivePauseBugState({
      pauseBugMode: 'ADMIN_PAUSE',
    }),
    {
      isActive: true,
      mode: 'ADMIN_PAUSE',
      topLine: 'ADMIN',
      bottomLine: 'PAUSE',
    },
  );
  assert.deepEqual(
    resolveActivePauseBugState({
      pauseBugMode: 'TIMEOUT',
    }),
    {
      isActive: true,
      mode: 'TIMEOUT',
      topLine: 'TACTICAL',
      bottomLine: 'TIMEOUT',
    },
  );

  // GSI match pause or Director PAUSED triggers TECH PAUSE automatically
  assert.deepEqual(
    resolveActivePauseBugState({
      pauseBugMode: 'OFF',
      gsiPhaseCountdownType: 'paused',
      gsiRoundPhase: 'live',
    }),
    {
      isActive: true,
      mode: 'TECH_PAUSE',
      topLine: 'TECH',
      bottomLine: 'PAUSE',
    },
  );
  assert.deepEqual(
    resolveActivePauseBugState({
      pauseBugMode: 'OFF',
      timeoutActive: true,
      timeoutCallingSide: 'PAUSED',
    }),
    {
      isActive: true,
      mode: 'TECH_PAUSE',
      topLine: 'TECH',
      bottomLine: 'PAUSE',
    },
  );
  assert.deepEqual(
    resolveActivePauseBugState({
      pauseBugMode: 'OFF',
      timeoutActive: true,
      timeoutCallingSide: 'ADMIN_PAUSE',
    }),
    {
      isActive: true,
      mode: 'ADMIN_PAUSE',
      topLine: 'ADMIN',
      bottomLine: 'PAUSE',
    },
  );
  assert.deepEqual(
    resolveActivePauseBugState({
      pauseBugMode: 'OFF',
      gsiPhaseCountdownType: 'admin_pause',
      gsiRoundPhase: 'live',
    }),
    {
      isActive: true,
      mode: 'ADMIN_PAUSE',
      topLine: 'ADMIN',
      bottomLine: 'PAUSE',
    },
  );

  // CT/T tactical timeout without manual pauseBugMode keeps Pause Bug inactive so TimeoutOverlay handles it
  assert.equal(
    resolveActivePauseBugState({
      pauseBugMode: 'OFF',
      timeoutActive: true,
      timeoutCallingSide: 'CT',
      gsiPhaseCountdownType: 'timeout_ct',
    }).isActive,
    false,
  );
});

test('top scorebug sliding wing callouts use asymmetric directional easing (Smooth End Only in, Smooth Start Only out) over 500ms', () => {
  assert.equal(WING_CALLOUT_SLIDE_DURATION_MS, 500);
  assert.equal(WING_CALLOUT_SLIDE_IN_EASING, 'cubic-bezier(0.0, 0.0, 0.22, 1.0)');
  assert.equal(WING_CALLOUT_SLIDE_OUT_EASING, 'cubic-bezier(0.55, 0.0, 1.0, 1.0)');
  assert.equal(getWingCalloutSlideEasing(true), WING_CALLOUT_SLIDE_IN_EASING);
  assert.equal(getWingCalloutSlideEasing(false), WING_CALLOUT_SLIDE_OUT_EASING);
});

test('resolveScoreboardOvertimeInfo computes Overtime #X and First to YY win thresholds for MR15 and MR12', () => {
  // MR15 15-15 draw entering Round 31 -> Overtime #1, First to 19
  assert.deepEqual(
    resolveScoreboardOvertimeInfo({
      displayRound: 31,
      regulationMaxRounds: 30,
      leftScore: 15,
      rightScore: 15,
      roundPhase: 'live',
      mapPhase: 'live',
    }),
    {
      isOvertime: true,
      overtimeNumber: 1,
      winThreshold: 19,
      otRoundsPerSet: 6,
      otRoundInSet: 1,
    },
  );

  // MR15 18-18 draw entering Round 37 -> Overtime #2, First to 22
  assert.deepEqual(
    resolveScoreboardOvertimeInfo({
      displayRound: 37,
      regulationMaxRounds: 30,
      leftScore: 18,
      rightScore: 18,
      roundPhase: 'freezetime',
      mapPhase: 'live',
    }),
    {
      isOvertime: true,
      overtimeNumber: 2,
      winThreshold: 22,
      otRoundsPerSet: 6,
      otRoundInSet: 1,
    },
  );

  // CS2 MR12 12-12 draw entering Round 25 -> Overtime #1, First to 16
  assert.deepEqual(
    resolveScoreboardOvertimeInfo({
      displayRound: 25,
      regulationMaxRounds: 24,
      leftScore: 12,
      rightScore: 12,
      roundPhase: 'live',
      mapPhase: 'live',
    }),
    {
      isOvertime: true,
      overtimeNumber: 1,
      winThreshold: 16,
      otRoundsPerSet: 6,
      otRoundInSet: 1,
    },
  );

  // CS2 MR12 15-15 draw entering Round 31 -> Overtime #2, First to 19
  assert.deepEqual(
    resolveScoreboardOvertimeInfo({
      displayRound: 31,
      regulationMaxRounds: 24,
      leftScore: 15,
      rightScore: 15,
      roundPhase: 'live',
      mapPhase: 'live',
    }),
    {
      isOvertime: true,
      overtimeNumber: 2,
      winThreshold: 19,
      otRoundsPerSet: 6,
      otRoundInSet: 1,
    },
  );

  // Regulation Round 24 (MR12) or Warmup is NOT overtime
  assert.equal(
    resolveScoreboardOvertimeInfo({
      displayRound: 24,
      regulationMaxRounds: 24,
      leftScore: 12,
      rightScore: 11,
      roundPhase: 'live',
      mapPhase: 'live',
    }).isOvertime,
    false,
  );
  assert.equal(
    resolveScoreboardOvertimeInfo({
      displayRound: 31,
      regulationMaxRounds: 30,
      leftScore: 15,
      rightScore: 15,
      roundPhase: 'live',
      mapPhase: 'warmup',
    }).isOvertime,
    false,
  );
  // 15-9 ESEA scrim/MR15 score must not falsely trigger MR12 overtime (min score < 12)
  assert.equal(
    resolveScoreboardOvertimeInfo({
      displayRound: 25,
      regulationMaxRounds: 24,
      leftScore: 15,
      rightScore: 9,
      roundPhase: 'live',
      mapPhase: 'live',
    }).isOvertime,
    false,
  );
});

test('DEFAULT_BRANDING initializes built-in /firevfx.mp4 ON FIRE VFX defaults with #00A900 chroma key and upgrades legacy empty defaults', () => {
  assert.equal(
    DEFAULT_BRANDING.onFireYoutubeUrl,
    'https://www.youtube.com/watch?v=Q7qRh-PE3AM',
  );
  assert.equal(DEFAULT_BRANDING.onFireVideoUrl, '/firevfx.mp4');
  assert.equal(DEFAULT_BRANDING.onFireVideoFileName, 'firevfx.mp4');
  assert.equal(DEFAULT_BRANDING.onFireChromaKey?.enabled, true);
  assert.equal(DEFAULT_BRANDING.onFireChromaKey?.keyColor, '#00A900');

  const legacyEmptyMerged = mergeIncomingBranding(DEFAULT_BRANDING, {
    onFireVideoUrl: '',
    onFireVideoFileName: '',
    onFireChromaKey: {
      enabled: true,
      keyColor: '#00FF00',
      similarity: 38,
      smoothness: 12,
      spillReduction: 65,
    },
  });
  assert.equal(legacyEmptyMerged.onFireVideoUrl, '/firevfx.mp4');
  assert.equal(legacyEmptyMerged.onFireVideoFileName, 'firevfx.mp4');
  assert.equal(legacyEmptyMerged.onFireChromaKey?.keyColor, '#00A900');

  const merged = mergeIncomingBranding(DEFAULT_BRANDING, {
    onFireVideoUrl: '/uploads/video/fire-vfx-Q7qRh-PE3AM.mp4',
    onFireVideoFileName: 'fire-vfx-Q7qRh-PE3AM.mp4',
    onFireChromaKey: {
      enabled: true,
      keyColor: '#00b140',
      similarity: 44,
      smoothness: 18,
      spillReduction: 70,
    },
  });
  assert.equal(merged.onFireVideoUrl, '/uploads/video/fire-vfx-Q7qRh-PE3AM.mp4');
  assert.equal(merged.onFireVideoFileName, 'fire-vfx-Q7qRh-PE3AM.mp4');
  assert.equal(merged.onFireChromaKey?.keyColor, '#00B140');
  assert.equal(merged.onFireChromaKey?.similarity, 44);

  const exportedWithBlob = buildExportTournamentDb({
    tournament: DEFAULT_TOURNAMENT,
    teams: [],
    players: [],
    fixtures: [],
    activeFixtureId: null,
    matchConfig: DEFAULT_MATCH_CONFIG,
    overlayFlags: sanitizeOverlayFlags({}),
    branding: {
      ...DEFAULT_BRANDING,
      onFireVideoUrl: 'blob:http://localhost:3000/fire-blob',
      onFireVideoFileName: 'temp-fire.mp4',
    },
    breakTimer: DEFAULT_BREAK_TIMER,
    autoDirector: DEFAULT_AUTO_DIRECTOR,
    activeScene: 'TOURNAMENT_INFO',
    sceneSettings: DEFAULT_SCENE_SETTINGS,
    fixturesScene: DEFAULT_FIXTURES_SCENE,
    audioConfig: {
      ...DEFAULT_AUDIO_CONFIG,
      tracks: [],
    },
  });
  assert.equal(exportedWithBlob.branding.onFireVideoUrl, '');
  assert.equal(exportedWithBlob.branding.onFireVideoFileName, '');

  const normalizedImported = normalizeImportedTournamentDb({
    branding: {
      onFireVideoUrl: '/uploads/video/custom-fire.webm',
      onFireVideoFileName: 'custom-fire.webm',
      onFireChromaKey: {
        enabled: true,
        keyColor: '#00ff00',
        similarity: 140,
        smoothness: -10,
      },
    },
  });
  assert.equal(normalizedImported.branding.onFireVideoUrl, '/uploads/video/custom-fire.webm');
  assert.equal(normalizedImported.branding.onFireVideoFileName, 'custom-fire.webm');
  assert.equal(normalizedImported.branding.onFireChromaKey?.keyColor, '#00FF00');
  assert.equal(normalizedImported.branding.onFireChromaKey?.similarity, 100);
  assert.equal(normalizedImported.branding.onFireChromaKey?.smoothness, 0);
});

test('resolveScoreboardWingFadeTransitions fades outgoing text fully out before incoming text fades in both directions', () => {
  assert.ok(
    WING_TEXT_FADE_IN_DELAY_MS >= WING_TEXT_FADE_OUT_MS,
    'Incoming text delay must be >= outgoing fade-out duration to guarantee zero crossfade overlap',
  );
  assert.ok(
    WING_TEXT_FADE_IN_DELAY_MS + WING_TEXT_FADE_IN_MS <= 960,
    'Full sequential text swap must finish inside the 960ms scoreboard wing width animation',
  );

  // Tag -> Long Name: tag fades out first (0ms delay), then long name fades in (300ms delay)
  const expanding = resolveScoreboardWingFadeTransitions(true);
  assert.equal(expanding.shortTagOpacity, 0);
  assert.equal(expanding.shortTagDelayMs, 0);
  assert.equal(expanding.fullNameOpacity, 1);
  assert.equal(expanding.fullNameDelayMs, WING_TEXT_FADE_IN_DELAY_MS);

  // Long Name -> Tag: long name fades out first (0ms delay), then tag fades in (300ms delay)
  const retracting = resolveScoreboardWingFadeTransitions(false);
  assert.equal(retracting.fullNameOpacity, 0);
  assert.equal(retracting.fullNameDelayMs, 0);
  assert.equal(retracting.shortTagOpacity, 1);
  assert.equal(retracting.shortTagDelayMs, WING_TEXT_FADE_IN_DELAY_MS);
});

test('GSI bomb timer auto-detects 45s (2015 CS:GO), 35s, 40s, custom timers and syncs with demo pause/resume', () => {
  // 1. 2015 CS:GO demo (45s C4 timer) detected from phase_countdowns.phase === 'bomb'
  const base45 = createInitialLiveTelemetry('de_dust2');
  const planted45 = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13500 },
      map: { name: 'de_dust2', phase: 'live', round: 4 },
      round: { phase: 'live', bomb: 'planted' },
      phase_countdowns: { phase: 'bomb', phase_ends_in: '44.8' },
    },
    base45,
    100_000,
  );
  assert.equal(planted45.round.bombTotalSeconds, 45);
  assert.equal(planted45.round.bombDurationLocked, true);
  assert.equal(planted45.round.bombRemainingSec, 44.8);
  assert.equal(planted45.round.bombPaused, false);

  const live45Stats = computeLiveGsiBombRemaining({
    isActive: true,
    totalSeconds: planted45.round.bombTotalSeconds,
    gsiRemainingSec: planted45.round.bombRemainingSec,
    gsiSyncedAtMs: planted45.round.bombSyncedAtMs,
    gsiPaused: planted45.round.bombPaused,
    liveUpdatedAtMs: planted45.updatedAt,
    bombPlantedAtMs: planted45.round.bombPlantedAtMs,
    nowMs: 100_500,
  });
  assert.ok(Math.abs(live45Stats.remainingSec - 44.3) < 0.05);
  assert.ok(live45Stats.progressPct > 98 && live45Stats.progressPct < 99.5);

  // 2. Demo pauses at 44.8 -> identical GSI phase_ends_in after >= 550ms sets bombPaused = true and freezes bar
  const paused45 = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13500 },
      map: { name: 'de_dust2', phase: 'live', round: 4 },
      round: { phase: 'live', bomb: 'planted' },
      phase_countdowns: { phase: 'bomb', phase_ends_in: '44.8' },
    },
    planted45,
    100_650,
  );
  assert.equal(paused45.round.bombPaused, true);
  const pausedStats = computeLiveGsiBombRemaining({
    isActive: true,
    totalSeconds: paused45.round.bombTotalSeconds,
    gsiRemainingSec: paused45.round.bombRemainingSec,
    gsiSyncedAtMs: paused45.round.bombSyncedAtMs,
    gsiPaused: paused45.round.bombPaused,
    liveUpdatedAtMs: paused45.updatedAt,
    bombPlantedAtMs: paused45.round.bombPlantedAtMs,
    nowMs: 105_000,
  });
  assert.equal(pausedStats.remainingSec, 44.8);

  // 3. Demo resumes at 44.7 -> bombPaused clears immediately
  const resumed45 = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13500 },
      map: { name: 'de_dust2', phase: 'live', round: 4 },
      round: { phase: 'live', bomb: 'planted' },
      phase_countdowns: { phase: 'bomb', phase_ends_in: '44.7' },
    },
    paused45,
    105_100,
  );
  assert.equal(resumed45.round.bombPaused, false);
  assert.equal(resumed45.round.bombRemainingSec, 44.7);

  // 4. CS:GO 'defuse' phase switches phase_ends_in to defuse timer, yet preserves 45s C4 anchor
  const defusing45 = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13500 },
      map: { name: 'de_dust2', phase: 'live', round: 4 },
      round: { phase: 'live', bomb: 'planted' },
      phase_countdowns: { phase: 'defuse', phase_ends_in: '4.6' },
    },
    resumed45,
    120_100,
  );
  assert.equal(defusing45.round.bombState, 'defusing');
  assert.equal(defusing45.round.bombTotalSeconds, 45);
  assert.equal(defusing45.round.bombRemainingSec, 44.7);
  assert.equal(defusing45.round.bombSyncedAtMs, 105_100);

  // 5. Locked 45s ruleset carries over across rounds on same map, and resets on map change
  const exploded45 = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13500 },
      map: { name: 'de_dust2', phase: 'live', round: 4 },
      round: { phase: 'over', bomb: 'exploded' },
    },
    defusing45,
    149_800,
  );
  assert.equal(exploded45.round.bombTotalSeconds, 45);
  assert.equal(exploded45.round.bombRemainingSec, null);

  const nextMap35 = parseRawGsiPayload(
    {
      provider: { appid: 730, version: 13400 },
      map: { name: 'de_inferno', phase: 'live', round: 1 },
      round: { phase: 'live', bomb: 'planted' },
      phase_countdowns: { phase: 'bomb', phase_ends_in: '34.9' },
    },
    exploded45,
    200_000,
  );
  assert.equal(nextMap35.round.bombTotalSeconds, 35);
  assert.equal(nextMap35.round.bombDurationLocked, true);

  // 6. Custom >45s server c4 timer auto-scales cleanly
  const customRule = resolveBombTotalSeconds({
    countdownSec: 59.4,
    isFreshPlant: true,
    prevTotalSeconds: 40,
    prevLocked: false,
  });
  assert.equal(customRule.totalSeconds, 60);
  assert.equal(customRule.locked, true);
});

test('detectGsiGameVersion, inferGameSourceFromNetconLine, and resolveEffectiveHlaeGame distinguish CS2 vs CS:GO Legacy', () => {
  // Partial CS:GO provider.name without version or round.bomb still resolves CSGO_LEGACY
  assert.equal(
    detectGsiGameVersion({
      provider: { name: 'Counter-Strike: Global Offensive', appid: 730 },
    }),
    'CSGO_LEGACY',
  );

  // NetCon banners and HLAE hook responses
  assert.equal(inferGameSourceFromNetconLine('CS:GO NetCon Ready'), 'CSGO_LEGACY');
  assert.equal(inferGameSourceFromNetconLine('Loaded AfxHookSource.dll'), 'CSGO_LEGACY');
  assert.equal(inferGameSourceFromNetconLine('Unknown command "mirv_colors"'), 'CSGO_LEGACY');
  assert.equal(inferGameSourceFromNetconLine('AfxHookSource2 initialized'), 'CS2');
  assert.equal(inferGameSourceFromNetconLine('Counter-Strike 2 server'), 'CS2');
  assert.equal(inferGameSourceFromNetconLine('Player connected'), 'UNKNOWN');

  // Effective HLAE game precedence: explicit override -> detected GSI/NetCon -> bridge target -> CS2 default
  assert.equal(resolveEffectiveHlaeGame('AUTO', 'UNKNOWN', undefined), 'CS2');
  assert.equal(resolveEffectiveHlaeGame('AUTO', 'CSGO_LEGACY', 'CS2'), 'CSGO_LEGACY');
  assert.equal(resolveEffectiveHlaeGame('AUTO', 'UNKNOWN', 'CSGO_LEGACY'), 'CSGO_LEGACY');
  assert.equal(resolveEffectiveHlaeGame('CS2', 'CSGO_LEGACY', 'CSGO_LEGACY'), 'CS2');
  assert.equal(resolveEffectiveHlaeGame('CSGO_LEGACY', 'CS2', 'CS2'), 'CSGO_LEGACY');
});

test('defuse tap keeps C4 detonation timer independent while running defuse countdown and adapting to host_timescale', () => {
  const initial = createInitialLiveTelemetry();
  const plantedAt = 100_000;
  const planted = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 8 },
      round: { phase: 'live', bomb: 'planted' },
      bomb: { state: 'planted', countdown: '39.8', position: '100, 100, 0' },
      phase_countdowns: { phase: 'bomb', phase_ends_in: '39.8' },
    },
    initial,
    plantedAt,
  );
  assert.equal(planted.round.bombState, 'planted');
  assert.ok((planted.round.bombRemainingSec ?? 0) > 39);

  // 15 seconds later (~24.8s left on bomb), CT taps defuse without kit:
  // CS2 sends bomb.state='defusing' and bomb.countdown='10.0' (DEFUSE time, NOT bomb time!)
  const defuseTapAt = plantedAt + 15_000;
  const defusing = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 8 },
      round: { phase: 'live', bomb: 'planted' },
      bomb: { state: 'defusing', countdown: '10.0', position: '100, 100, 0' },
      phase_countdowns: { phase: 'defuse', phase_ends_in: '10.0' },
    },
    planted,
    defuseTapAt,
  );
  assert.equal(defusing.round.bombState, 'defusing');
  assert.equal(defusing.round.defuseRemainingSec, 10);
  assert.equal(defusing.round.defuseSyncedAtMs, defuseTapAt);

  // Bomb countdown MUST remain ~24.8s, NEVER jump down to 10.0s!
  const bombStatsNormal = computeLiveGsiBombRemaining({
    isActive: true,
    totalSeconds: defusing.round.bombTotalSeconds ?? 40,
    gsiRemainingSec: defusing.round.bombRemainingSec,
    gsiSyncedAtMs: defusing.round.bombSyncedAtMs,
    bombPlantedAtMs: defusing.round.bombPlantedAtMs,
    nowMs: defuseTapAt,
    timescale: 1,
  });
  assert.ok(
    bombStatsNormal.remainingSec > 24 && bombStatsNormal.remainingSec < 25.5,
    `Expected bomb timer ~24.8s on defuse tap, got ${bombStatsNormal.remainingSec}`,
  );

  // At host_timescale = 0.25, 4 real seconds later only 1 game-second elapses on bomb & defuse clocks
  const slowBomb = computeLiveGsiBombRemaining({
    isActive: true,
    totalSeconds: 40,
    gsiRemainingSec: 25,
    gsiSyncedAtMs: defuseTapAt,
    nowMs: defuseTapAt + 4000,
    timescale: clampHostTimescale(0.25),
  });
  assert.ok(Math.abs(slowBomb.remainingSec - 24) < 0.05);

  assert.equal(parseTimescaleFromConsoleLine('"host_timescale" = "0.25" ( def. "1.0" )'), 0.25);
  assert.equal(parseTimescaleFromConsoleLine('host_timescale 0.5'), 0.5);
  assert.equal(parseTimescaleFromConsoleLine('demo_timescale 0.25'), 0.25);
  assert.equal(parseTimescaleFromConsoleLine('random unrelated log line'), null);
});

test('fire and smoke sidebar VFX statuses clear immediately when player exits fire/smoke', () => {
  const base = createInitialLiveTelemetry();
  const inFireAndSmoke = parseRawGsiPayload(
    {
      map: { name: 'de_inferno', phase: 'live', round: 5 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'Apex',
          team: 'CT',
          position: '100, 100, 0',
          state: { health: 80, burning: 255, smoked: 255, flashed: 120 },
        },
      },
      grenades: {
        '10': { type: 'inferno', flames: { flame_0: '110, 100, 0' } },
        '11': { type: 'smoke', position: '105, 100, 0', effecttime: '4.0' },
      },
    },
    base,
    10_000,
  );
  assert.equal(inFireAndSmoke.players[0].burning, 255);
  assert.equal(inFireAndSmoke.players[0].smoked, 255);

  // Player steps out of fire & smoke: CS2 omits burning/smoked from state
  const exitedByOmission = parseRawGsiPayload(
    {
      map: { name: 'de_inferno', phase: 'live', round: 5 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'Apex',
          team: 'CT',
          position: '600, 600, 0',
          state: { health: 80 },
        },
      },
      grenades: {
        '10': { type: 'inferno', flames: { flame_0: '110, 100, 0' } },
        '11': { type: 'smoke', position: '105, 100, 0', effecttime: '4.5' },
      },
    },
    inFireAndSmoke,
    10_500,
  );
  assert.equal(exitedByOmission.players[0].burning, 0);
  assert.equal(exitedByOmission.players[0].smoked, 0);

  // Even if CS2 sends stale burning/smoked > 0 while player is outside all active flames & smokes, world reconciliation clears it
  const exitedByDistance = parseRawGsiPayload(
    {
      map: { name: 'de_inferno', phase: 'live', round: 5 },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'Apex',
          team: 'CT',
          position: '900, 900, 0',
          state: { health: 80, burning: 180, smoked: 180 },
        },
      },
      grenades: {
        '10': { type: 'inferno', flames: { flame_0: '110, 100, 0' } },
        '11': { type: 'smoke', position: '105, 100, 0', effecttime: '4.5' },
      },
    },
    inFireAndSmoke,
    10_600,
  );
  assert.equal(exitedByDistance.players[0].burning, 0);
  assert.equal(exitedByDistance.players[0].smoked, 0);
});

test('syncVetoStepsWithLiveGsi auto-marks LIVE, auto-completes prior playable maps, saves finished map scores, and resolves winner pip color', () => {
  const initialVeto: VetoStep[] = [
    { id: 'v1', mapName: 'Nuke', action: 'BAN', teamId: 'tA', status: 'UPCOMING' },
    { id: 'v2', mapName: 'Mirage', action: 'PICK', teamId: 'tA', status: 'UPCOMING' },
    { id: 'v3', mapName: 'Inferno', action: 'PICK', teamId: 'tB', status: 'UPCOMING' },
    { id: 'v4', mapName: 'Ancient', action: 'DECIDER', teamId: null, status: 'UPCOMING' },
  ];

  // 1. Live GSI starts on Map 2 (Inferno) -> Map 1 (Mirage) auto-COMPLETED, Map 2 (Inferno) auto-LIVE!
  const map2Live = syncVetoStepsWithLiveGsi({
    vetoSteps: initialVeto,
    liveMapName: 'de_inferno',
    mapPhase: 'live',
    roundPhase: 'live',
    ctScore: 4,
    tScore: 2,
    teamASide: 'CT',
    halftimeFormat: 'CS2_MR12',
    teamASeriesScore: 1,
    teamBSeriesScore: 0,
    currentMapName: 'de_mirage',
  });
  assert.equal(map2Live.changed, true);
  assert.equal(map2Live.vetoSteps[0].status, 'UPCOMING');
  assert.equal(map2Live.vetoSteps[1].status, 'COMPLETED');
  assert.equal(map2Live.vetoSteps[2].status, 'LIVE');
  assert.equal(map2Live.vetoSteps[3].status, 'UPCOMING');

  // 2. Map 2 finishes 13-9 for Team A -> status COMPLETED, scores saved, series score advances 1 -> 2 without double-counting
  const map2Done = syncVetoStepsWithLiveGsi({
    vetoSteps: map2Live.vetoSteps,
    liveMapName: 'de_inferno',
    mapPhase: 'gameover',
    roundPhase: 'over',
    ctScore: 13,
    tScore: 9,
    teamASide: 'CT',
    halftimeFormat: 'CS2_MR12',
    teamASeriesScore: map2Live.teamASeriesScore,
    teamBSeriesScore: map2Live.teamBSeriesScore,
    currentMapName: map2Live.currentMapName,
  });
  assert.equal(map2Done.changed, true);
  assert.equal(map2Done.vetoSteps[2].status, 'COMPLETED');
  assert.equal(map2Done.vetoSteps[2].scoreA, 13);
  assert.equal(map2Done.vetoSteps[2].scoreB, 9);
  assert.equal(map2Done.teamASeriesScore, 2);
  assert.equal(map2Done.completedMapWinnerSlot, 'teamA');

  // 3. Repeated gameover ticks do not double-count series score
  const map2Repeat = syncVetoStepsWithLiveGsi({
    vetoSteps: map2Done.vetoSteps,
    liveMapName: 'de_inferno',
    mapPhase: 'gameover',
    roundPhase: 'over',
    ctScore: 13,
    tScore: 9,
    teamASide: 'CT',
    halftimeFormat: 'CS2_MR12',
    teamASeriesScore: map2Done.teamASeriesScore,
    teamBSeriesScore: map2Done.teamBSeriesScore,
    currentMapName: map2Done.currentMapName,
  });
  assert.equal(map2Repeat.changed, false);
  assert.equal(map2Repeat.teamASeriesScore, 2);

  // 4. Winner pip color uses the winning team's primaryColor with theme fallback
  assert.equal(resolveMapWinPipColor('#ff4400', '#FFD700'), '#FF4400');
  assert.equal(resolveMapWinPipColor('', '#00D2FF'), '#00D2FF');

  // 5. Pre-completed unscored veto step still records scores and awards series pip on map finish
  const preCompletedUnscored: VetoStep[] = [
    { id: 'v1', mapName: 'Mirage', action: 'PICK', teamId: 'tA', status: 'COMPLETED' },
  ];
  const unscoredFinish = syncVetoStepsWithLiveGsi({
    vetoSteps: preCompletedUnscored,
    liveMapName: 'de_mirage',
    mapPhase: 'gameover',
    roundPhase: 'over',
    ctScore: 9,
    tScore: 13,
    teamASide: 'CT',
    halftimeFormat: 'CS2_MR12',
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
    currentMapName: 'de_mirage',
  });
  assert.equal(unscoredFinish.changed, true);
  assert.equal(unscoredFinish.vetoSteps[0].scoreA, 9);
  assert.equal(unscoredFinish.vetoSteps[0].scoreB, 13);
  assert.equal(unscoredFinish.teamBSeriesScore, 1);
});

test('stepMapEndSeriesTracker and syncActiveFixtureWithSeriesScores update series and fixture scores even without matching veto steps', () => {
  let tracker = createInitialMapEndSeriesTracker();

  // Map 1 ends without veto steps -> Team A gets +1, idempotent across repeated gameover ticks
  const map1Win = stepMapEndSeriesTracker(tracker, {
    liveMapName: 'de_anubis',
    mapPhase: 'gameover',
    roundPhase: 'over',
    ctScore: 13,
    tScore: 8,
    teamASide: 'CT',
    halftimeFormat: 'CS2_MR12',
    seriesFormat: 'BO3',
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
    currentMapName: 'de_anubis',
    matchedVetoStepId: null,
  });
  tracker = map1Win.tracker;
  assert.equal(map1Win.changed, true);
  assert.equal(map1Win.teamASeriesScore, 1);
  assert.equal(map1Win.teamBSeriesScore, 0);

  const map1Repeat = stepMapEndSeriesTracker(tracker, {
    liveMapName: 'de_anubis',
    mapPhase: 'gameover',
    roundPhase: 'over',
    ctScore: 13,
    tScore: 8,
    teamASide: 'CT',
    halftimeFormat: 'CS2_MR12',
    seriesFormat: 'BO3',
    teamASeriesScore: map1Win.teamASeriesScore,
    teamBSeriesScore: map1Win.teamBSeriesScore,
    currentMapName: map1Win.currentMapName,
    matchedVetoStepId: null,
  });
  tracker = map1Repeat.tracker;
  assert.equal(map1Repeat.changed, false);
  assert.equal(map1Repeat.teamASeriesScore, 1);

  // Switching to Map 2 warmup resets completion latch; Map 2 clinch updates Team B to 1
  const map2Warmup = stepMapEndSeriesTracker(tracker, {
    liveMapName: 'de_dust2',
    mapPhase: 'warmup',
    roundPhase: 'live',
    ctScore: 0,
    tScore: 0,
    teamASide: 'T',
    halftimeFormat: 'CS2_MR12',
    seriesFormat: 'BO3',
    teamASeriesScore: 1,
    teamBSeriesScore: 0,
    currentMapName: 'de_anubis',
    matchedVetoStepId: null,
  });
  tracker = map2Warmup.tracker;

  const map2Loss = stepMapEndSeriesTracker(tracker, {
    liveMapName: 'de_dust2',
    mapPhase: 'live',
    roundPhase: 'over',
    ctScore: 13,
    tScore: 10,
    teamASide: 'T',
    halftimeFormat: 'CS2_MR12',
    seriesFormat: 'BO3',
    teamASeriesScore: 1,
    teamBSeriesScore: 0,
    currentMapName: 'de_dust2',
    matchedVetoStepId: null,
  });
  assert.equal(map2Loss.changed, true);
  assert.equal(map2Loss.teamASeriesScore, 1);
  assert.equal(map2Loss.teamBSeriesScore, 1);

  const fixtureLive = syncActiveFixtureWithSeriesScores({
    fixtures: [
      {
        id: 'fix-1',
        teamAId: 'a',
        teamBId: 'b',
        seriesFormat: 'BO3',
        scheduledAt: '2026-01-01T12:00',
        status: 'LIVE',
        scoreA: 0,
        scoreB: 0,
        stageSubtitle: '',
        broadcastHeadline: '',
      },
    ],
    activeFixtureId: 'fix-1',
    teamASeriesScore: 1,
    teamBSeriesScore: 1,
    seriesFormat: 'BO3',
  });
  assert.equal(fixtureLive.changed, true);
  assert.equal(fixtureLive.fixtures[0].scoreA, 1);
  assert.equal(fixtureLive.fixtures[0].scoreB, 1);
  assert.equal(fixtureLive.fixtures[0].status, 'LIVE');

  const fixtureDone = syncActiveFixtureWithSeriesScores({
    fixtures: fixtureLive.fixtures,
    activeFixtureId: 'fix-1',
    teamASeriesScore: 2,
    teamBSeriesScore: 1,
    seriesFormat: 'BO3',
  });
  assert.equal(fixtureDone.changed, true);
  assert.equal(fixtureDone.fixtures[0].scoreA, 2);
  assert.equal(fixtureDone.fixtures[0].scoreB, 1);
  assert.equal(fixtureDone.fixtures[0].status, 'COMPLETED');
});

test('computeHudViewportScale adapts 1920x1080 HUD cleanly to 720p, 1080p, 1440p, 4K, 4:3, 16:10, and ultrawide screens', () => {
  const fhd = computeHudViewportScale(1920, 1080, 0);
  assert.equal(fhd.scale, 1);
  assert.equal(fhd.scaledWidthPx, 1920);
  assert.equal(fhd.scaledHeightPx, 1080);
  assert.equal(fhd.adaptiveStageWidthPx, 1920);
  assert.equal(fhd.adaptiveStageHeightPx, 1080);
  assert.equal(fhd.isAdaptiveViewport, false);
  assert.equal(fhd.isExact1080p, true);

  const hd720 = computeHudViewportScale(1280, 720, 0);
  assert.ok(Math.abs(hd720.scale - 720 / 1080) < 0.0001);
  assert.equal(hd720.scaledWidthPx, 1280);
  assert.equal(hd720.scaledHeightPx, 720);
  assert.equal(hd720.adaptiveStageWidthPx, 1280);
  assert.equal(hd720.adaptiveStageHeightPx, 720);
  assert.equal(hd720.isAdaptiveViewport, false);
  assert.equal(hd720.isExact1080p, false);

  const qhd1440 = computeHudViewportScale(2560, 1440, 0);
  assert.ok(Math.abs(qhd1440.scale - 1440 / 1080) < 0.0001);
  assert.equal(qhd1440.scaledWidthPx, 2560);
  assert.equal(qhd1440.scaledHeightPx, 1440);
  assert.equal(qhd1440.adaptiveStageWidthPx, 2560);
  assert.equal(qhd1440.adaptiveStageHeightPx, 1440);
  assert.equal(qhd1440.isAdaptiveViewport, false);
  assert.equal(qhd1440.isExact1080p, false);

  const fourK = computeHudViewportScale(3840, 2160, 0);
  assert.equal(fourK.scale, 2);
  assert.equal(fourK.scaledWidthPx, 3840);
  assert.equal(fourK.scaledHeightPx, 2160);
  assert.equal(fourK.adaptiveStageWidthPx, 3840);
  assert.equal(fourK.adaptiveStageHeightPx, 2160);

  const fourByThree1440 = computeHudViewportScale(1440, 1080, 0);
  assert.equal(fourByThree1440.scale, 0.75);
  assert.equal(fourByThree1440.scaledWidthPx, 1440);
  assert.equal(fourByThree1440.scaledHeightPx, 810);
  assert.equal(fourByThree1440.adaptiveStageWidthPx, 1440);
  assert.equal(fourByThree1440.adaptiveStageHeightPx, 1080);
  assert.equal(fourByThree1440.isAdaptiveViewport, true);

  const fourByThree960 = computeHudViewportScale(1280, 960, 0);
  assert.ok(Math.abs(fourByThree960.scale - 1280 / 1920) < 0.0001);
  assert.equal(fourByThree960.scaledWidthPx, 1280);
  assert.equal(fourByThree960.scaledHeightPx, 720);
  assert.equal(fourByThree960.adaptiveStageWidthPx, 1280);
  assert.equal(fourByThree960.adaptiveStageHeightPx, 960);
  assert.equal(fourByThree960.isAdaptiveViewport, true);

  const sixteenByTen = computeHudViewportScale(1920, 1200, 0);
  assert.equal(sixteenByTen.scale, 1);
  assert.equal(sixteenByTen.adaptiveStageWidthPx, 1920);
  assert.equal(sixteenByTen.adaptiveStageHeightPx, 1200);
  assert.equal(sixteenByTen.isAdaptiveViewport, true);

  const ultrawide = computeHudViewportScale(2560, 1080, 0);
  assert.equal(ultrawide.scale, 1);
  assert.equal(ultrawide.scaledWidthPx, 1920);
  assert.equal(ultrawide.scaledHeightPx, 1080);
  assert.equal(ultrawide.adaptiveStageWidthPx, 2560);
  assert.equal(ultrawide.adaptiveStageHeightPx, 1080);
  assert.equal(ultrawide.isAdaptiveViewport, true);
});

test('computeHudComponentAnchorPlacement pins each HUD zone to its viewport corner/edge and scales around anchor origin', () => {
  const tl = computeHudComponentAnchorPlacement('top-left', 0.75);
  assert.equal(tl.top, 0);
  assert.equal(tl.left, 0);
  assert.equal(tl.transformOrigin, 'top left');
  assert.equal(tl.transform, 'scale(0.75)');

  const tc = computeHudComponentAnchorPlacement('top-center', 0.75);
  assert.equal(tc.top, 0);
  assert.equal(tc.left, '50%');
  assert.equal(tc.transformOrigin, 'top center');
  assert.equal(tc.transform, 'translateX(-50%) scale(0.75)');

  const tr = computeHudComponentAnchorPlacement('top-right', 1.3333);
  assert.equal(tr.top, 0);
  assert.equal(tr.right, 0);
  assert.equal(tr.transformOrigin, 'top right');
  assert.equal(tr.transform, 'scale(1.3333)');

  const bl = computeHudComponentAnchorPlacement('bottom-left', 1);
  assert.equal(bl.bottom, 0);
  assert.equal(bl.left, 0);
  assert.equal(bl.transformOrigin, 'bottom left');
  assert.equal(bl.transform, undefined);

  const bc = computeHudComponentAnchorPlacement('bottom-center', 1);
  assert.equal(bc.bottom, 0);
  assert.equal(bc.left, '50%');
  assert.equal(bc.transformOrigin, 'bottom center');
  assert.equal(bc.transform, 'translateX(-50%)');

  const br = computeHudComponentAnchorPlacement('bottom-right', 0.6667);
  assert.equal(br.bottom, 0);
  assert.equal(br.right, 0);
  assert.equal(br.transformOrigin, 'bottom right');
  assert.equal(br.transform, 'scale(0.6667)');
});

test('evaluateGsiRoundProgression blocks match-start Round 1 (0-0) and warmup/live flicker while allowing genuine resets and sustained seeks', () => {
  let state = createRoundRegressionGuardState();

  // Warmup -> Round 1 freezetime (0-0, round 0) is accepted immediately
  const r0 = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'warmup', round: 0, roundPhase: '', ctScore: 0, tScore: 0 },
    1000,
  );
  assert.equal(r0.accepted, true);
  state = r0.nextState;

  const r1Freeze = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 0, roundPhase: 'freezetime', ctScore: 0, tScore: 0 },
    2000,
  );
  assert.equal(r1Freeze.accepted, true);
  state = r1Freeze.nextState;

  // Transient stale warmup packet right after match goes live must be held (no WARMUP/LIVE flicker)
  const staleWarmup = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'warmup', round: 0, roundPhase: '', ctScore: 0, tScore: 0 },
    2200,
  );
  assert.equal(staleWarmup.accepted, false);
  assert.equal(staleWarmup.reason, 'stale_regression_hold');
  state = staleWarmup.nextState;

  // Stale round-over packet during Round 1 (0-0, round 0) freezetime must be blocked (was bypassed by old 0-0 isReset)
  const staleOverInR1Freeze = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 0, roundPhase: 'over', ctScore: 0, tScore: 0 },
    2400,
  );
  assert.equal(staleOverInR1Freeze.accepted, false);
  state = staleOverInR1Freeze.nextState;

  // Round 1 freezetime -> live is accepted
  const r1Live = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 0, roundPhase: 'live', ctScore: 0, tScore: 0 },
    3000,
  );
  assert.equal(r1Live.accepted, true);
  state = r1Live.nextState;

  // Stale Round 1 freezetime arriving after Round 1 went live must be blocked
  const staleR1Freeze = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 0, roundPhase: 'freezetime', ctScore: 0, tScore: 0 },
    3200,
  );
  assert.equal(staleR1Freeze.accepted, false);
  state = staleR1Freeze.nextState;

  // Round 1 ends -> 1-0, round 1, over
  const r1Over = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 1, roundPhase: 'over', ctScore: 1, tScore: 0 },
    4000,
  );
  assert.equal(r1Over.accepted, true);
  state = r1Over.nextState;

  // Stale same-round pre-score packet (0-0, round 1, over) or stale live packet (1-0, round 1, live) must be blocked
  const staleScoreDrop = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 1, roundPhase: 'over', ctScore: 0, tScore: 0 },
    4200,
  );
  assert.equal(staleScoreDrop.accepted, false);

  const staleOverToLive = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 1, roundPhase: 'live', ctScore: 1, tScore: 0 },
    4300,
  );
  assert.equal(staleOverToLive.accepted, false);

  // Sustained mp_restartgame back to 0-0 freezetime confirms cleanly after confirmWindowMs (1500ms)
  const restartStart = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 0, roundPhase: 'freezetime', ctScore: 0, tScore: 0 },
    5000,
  );
  assert.equal(restartStart.accepted, false);
  state = restartStart.nextState;

  const restartConfirmed = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 0, roundPhase: 'freezetime', ctScore: 0, tScore: 0 },
    6600,
  );
  assert.equal(restartConfirmed.accepted, true);
  assert.equal(restartConfirmed.reason, 'seek_confirmed');
  state = restartConfirmed.nextState;

  // Mid-match (e.g. 5-3, round 8) reset to 0-0 or map switch is accepted immediately
  const midMatch = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 8, roundPhase: 'live', ctScore: 5, tScore: 3 },
    8000,
  );
  assert.equal(midMatch.accepted, true);
  state = midMatch.nextState;

  const freshReset = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 0, roundPhase: 'freezetime', ctScore: 0, tScore: 0 },
    9000,
  );
  assert.equal(freshReset.accepted, true);
});

test('evaluateGsiRoundProgression rejects out-of-order providerTimestamp, preserves phase across empty-round packets, and holds warmup countdown flicker', () => {
  let state = createRoundRegressionGuardState();

  // Match starts at Round 1 freezetime (ts=1000)
  let step = evaluateGsiRoundProgression(
    state,
    {
      mapName: 'de_ancient',
      mapPhase: 'live',
      round: 0,
      roundPhase: 'freezetime',
      ctScore: 0,
      tScore: 0,
      providerTimestamp: 1000,
      phaseCountdownType: 'freezetime',
    },
    1000,
  );
  assert.equal(step.accepted, true);
  state = step.nextState;

  // Out-of-order HTTP POST with strictly older provider.timestamp must be dropped immediately
  step = evaluateGsiRoundProgression(
    state,
    {
      mapName: 'de_ancient',
      mapPhase: 'live',
      round: 0,
      roundPhase: 'live',
      ctScore: 0,
      tScore: 0,
      providerTimestamp: 999,
    },
    1050,
  );
  assert.equal(step.accepted, false);
  assert.equal(step.reason, 'stale_regression_hold');
  state = step.nextState;

  // Partial packet omitting `round` block (roundPhase === '') must NOT wipe remembered freezetime phase
  step = evaluateGsiRoundProgression(
    state,
    {
      mapName: 'de_ancient',
      mapPhase: 'live',
      round: 0,
      roundPhase: '',
      ctScore: 0,
      tScore: 0,
      providerTimestamp: 1001,
    },
    1100,
  );
  assert.equal(step.accepted, true);
  assert.equal(step.nextState.lastAccepted?.roundPhase, 'freezetime');
  state = step.nextState;

  // A subsequent stale `over` packet must STILL be blocked because freezetime was preserved
  step = evaluateGsiRoundProgression(
    state,
    {
      mapName: 'de_ancient',
      mapPhase: 'live',
      round: 0,
      roundPhase: 'over',
      ctScore: 0,
      tScore: 0,
      providerTimestamp: 1001,
    },
    1200,
  );
  assert.equal(step.accepted, false);
  state = step.nextState;

  // Match-start phase_countdowns.phase === 'warmup' flicker is held for 4000ms (not 1500ms)
  step = evaluateGsiRoundProgression(
    state,
    {
      mapName: 'de_ancient',
      mapPhase: 'live',
      round: 0,
      roundPhase: '',
      ctScore: 0,
      tScore: 0,
      providerTimestamp: 1002,
      phaseCountdownType: 'warmup',
    },
    2000,
  );
  assert.equal(step.accepted, false);
  state = step.nextState;

  step = evaluateGsiRoundProgression(
    state,
    {
      mapName: 'de_ancient',
      mapPhase: 'live',
      round: 0,
      roundPhase: '',
      ctScore: 0,
      tScore: 0,
      providerTimestamp: 1004,
      phaseCountdownType: 'warmup',
    },
    4500,
  );
  assert.equal(step.accepted, false);
  state = step.nextState;
});

test('parseRawGsiPayload preserves Round 1 0-0 bomb & round stats across partial ticks and filters GOTV spectators out of allplayers', () => {
  const baseTelemetry: Parameters<typeof parseRawGsiPayload>[1] = {
    gameSource: 'CS2',
    map: { name: 'de_inferno', phase: 'live', round: 0, ctScore: 0, tScore: 0 },
    round: {
      phase: 'live',
      bombState: 'planted',
      bombPlantedAtMs: 10000,
      bombTotalSeconds: 40,
      bombDurationLocked: true,
      bombRemainingSec: 32,
      bombSyncedAtMs: 18000,
      bombPaused: false,
      defuseRemainingSec: null,
      defuseSyncedAtMs: null,
      hostTimescale: 1,
      bombPlayer: '76561198000000002',
      bombSite: 'A',
      bombPosition: undefined,
      phaseEndsInSec: 32,
      phaseCountdownType: 'bomb',
      winTeam: null,
      winReason: undefined,
    },
    players: [
      {
        steamId64: '76561198000000001',
        name: 'CT_Player',
        teamSide: 'CT',
        hp: 100,
        armor: 100,
        helmet: false,
        money: 150,
        kills: 2,
        deaths: 0,
        assists: 0,
        mvps: 0,
        adr: 165,
        hsPercent: 50,
        activeWeapon: 'weapon_usp_silencer',
        weapons: ['weapon_usp_silencer'],
        utility: [],
        hasDefuseKit: false,
        hasBomb: false,
        ammoClip: 10,
        ammoReserve: 24,
        isAlive: true,
        observerSlot: 1,
        flashed: 0,
        burning: 0,
        smoked: 0,
        damage: 165,
        roundDamage: 165,
        roundKills: 2,
        roundKillHs: 1,
        equipValue: 850,
      },
    ],
    focusedSteamId64: '76561198000000001',
    grenades: [],
    updatedAt: 18000,
  };

  // Partial Round 1 live tick (0-0, no round_wins, omitted bomb & omitted round_kills) plus a GOTV spectator entry
  const parsed = parseRawGsiPayload(
    {
      map: {
        name: 'de_inferno',
        phase: 'live',
        round: 0,
        team_ct: { score: 0 },
        team_t: { score: 0 },
      },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'CT_Player',
          team: 'CT',
          observer_slot: 1,
          state: { health: 88, armor: 100, money: 150, equip_value: 850 },
          match_stats: { kills: 2, deaths: 0, assists: 0, mvps: 0, score: 4 },
        },
        '76561198000000002': {
          name: 'T_Player',
          team: 'T',
          observer_slot: 6,
          state: { health: 100, armor: 100, money: 150, equip_value: 850 },
          match_stats: { kills: 0, deaths: 0, assists: 0, mvps: 0, score: 0 },
        },
        '76561198000009999': {
          name: 'GOTV_Observer',
          observer_slot: 0,
          state: { health: 0, armor: 0, money: 0, equip_value: 0 },
        },
      },
    },
    baseTelemetry,
    18100,
  );

  // Round 1 ongoing 0-0 tick must NOT wipe active planted bomb or Round 1 stats
  assert.equal(parsed.round.bombState, 'planted');
  const ctPlayer = parsed.players.find((p) => p.steamId64 === '76561198000000001');
  assert.ok(ctPlayer);
  assert.equal(ctPlayer.roundKills, 2);
  assert.equal(ctPlayer.roundDamage, 165);

  // GOTV spectator with no CT/T team must NOT be dumped onto CT sidebar
  assert.equal(
    parsed.players.some((p) => p.steamId64 === '76561198000009999'),
    false,
  );
  assert.equal(parsed.players.length, 2);
});

test('resolveDisplayedHudScene locks desktop overlay mode strictly to IN_GAME_HUD regardless of active broadcast scene', () => {
  assert.equal(
    resolveDisplayedHudScene({
      activeScene: 'STARTING_SOON',
      isOverlayMode: true,
    }),
    'IN_GAME_HUD',
  );
  assert.equal(
    resolveDisplayedHudScene({
      activeScene: 'POST_MAP',
      sceneOverride: 'MAP_VETO',
      isOverlayMode: true,
    }),
    'IN_GAME_HUD',
  );
  assert.equal(
    resolveDisplayedHudScene({
      activeScene: 'HALFTIME_SCORE',
      isOverlayMode: false,
    }),
    'HALFTIME_SCORE',
  );
  assert.equal(
    resolveDisplayedHudScene({
      activeScene: 'IN_GAME_HUD',
      sceneOverride: 'MATCHUP_VS',
      isOverlayMode: false,
    }),
    'MATCHUP_VS',
  );
});

test('sanitizeCoachSteamIds and toggleCoachSteamId deduplicate, trim, and toggle SteamID64 entries cleanly', () => {
  assert.deepEqual(
    sanitizeCoachSteamIds([' 76561198000000099 ', '', null, 123, '76561198000000099', '76561198000000098']),
    ['76561198000000099', '76561198000000098'],
  );
  assert.deepEqual(sanitizeCoachSteamIds(undefined), []);

  const added = toggleCoachSteamId([], ' 76561198000000099 ');
  assert.deepEqual(added, ['76561198000000099']);

  const addedSecond = toggleCoachSteamId(added, '76561198000000098');
  assert.deepEqual(addedSecond, ['76561198000000099', '76561198000000098']);

  const removedFirst = toggleCoachSteamId(addedSecond, '76561198000000099');
  assert.deepEqual(removedFirst, ['76561198000000098']);
});

test('6v6 coach marking excludes dead coaches from HUD player bars and promotes displaced active players into normal 5v5 slots', () => {
  const makePlayer = (
    steamId64: string,
    name: string,
    teamSide: 'CT' | 'T',
    observerSlot: number,
    isAlive: boolean,
  ) => ({
    steamId64,
    name,
    teamSide,
    hp: isAlive ? 100 : 0,
    armor: isAlive ? 100 : 0,
    helmet: isAlive,
    money: isAlive ? 4200 : 800,
    kills: isAlive ? 5 : 0,
    deaths: isAlive ? 2 : 1,
    assists: 1,
    adr: isAlive ? 85 : 0,
    hsPercent: 50,
    activeWeapon: isAlive ? (teamSide === 'CT' ? 'weapon_m4a1_silencer' : 'weapon_ak47') : '',
    weapons: isAlive ? [teamSide === 'CT' ? 'weapon_m4a1_silencer' : 'weapon_ak47'] : [],
    utility: [] as ('smoke' | 'flash' | 'he' | 'molotov' | 'decoy')[],
    hasDefuseKit: teamSide === 'CT' && isAlive,
    hasBomb: false,
    ammoClip: isAlive ? 25 : 0,
    ammoReserve: isAlive ? 75 : 0,
    isAlive,
    observerSlot,
    rawObserverSlot: observerSlot,
  });

  const ctCoachId = '76561198000000100';
  const ctDisplacedId = '76561198000000105';
  const tCoachId = '76561198000000200';
  const tDisplacedId = '76561198000000205';

  const baseLive = createInitialLiveTelemetry('de_nuke');
  const live6v6 = {
    ...baseLive,
    gameSource: 'CS2' as const,
    players: [
      // CT: dead coach occupies slot 1, 5 active players occupy slots 2..5 and overflow slot 11
      makePlayer(ctCoachId, '新用户03725', 'CT', 1, false),
      makePlayer('76561198000000101', 'CT_One', 'CT', 2, true),
      makePlayer('76561198000000102', 'CT_Two', 'CT', 3, true),
      makePlayer('76561198000000103', 'CT_Three', 'CT', 4, true),
      makePlayer('76561198000000104', 'CT_Four', 'CT', 5, true),
      makePlayer(ctDisplacedId, 'CT_Five_Displaced', 'CT', 11, true),
      // T: dead coach occupies slot 6, 5 active players occupy slots 7..10 and overflow slot 12
      makePlayer(tCoachId, 'Coach_T', 'T', 6, false),
      makePlayer('76561198000000201', 'T_One', 'T', 7, true),
      makePlayer('76561198000000202', 'T_Two', 'T', 8, true),
      makePlayer('76561198000000203', 'T_Three', 'T', 9, true),
      makePlayer('76561198000000204', 'T_Four', 'T', 10, true),
      makePlayer(tDisplacedId, 'T_Five_Displaced', 'T', 12, true),
    ],
    focusedSteamId64: ctDisplacedId,
  };

  // Before marking coaches: dead coaches stay in the 5-player sidebar and 6th active players are sliced off
  const beforeHydrated = hydratePlayersAndTeams(live6v6, TEST_TEAMS, [], {
    ...TEST_MATCH_CONFIG,
    teamASide: 'CT',
    coachSteamIds: [],
  });
  assert.equal(beforeHydrated.hydratedTeamA.players.length, 5);
  assert.equal(beforeHydrated.hydratedTeamB.players.length, 5);
  assert.equal(
    beforeHydrated.hydratedTeamA.players.some((p) => p.steamId64 === ctCoachId),
    true,
  );
  assert.equal(
    beforeHydrated.hydratedTeamA.players.some((p) => p.steamId64 === ctDisplacedId),
    false,
  );
  assert.equal(
    beforeHydrated.hydratedTeamB.players.some((p) => p.steamId64 === tDisplacedId),
    false,
  );

  // After marking both coaches: coaches disappear and both displaced active players fill the 5v5 HUD lineup
  const coachConfig: MatchConfig = {
    ...TEST_MATCH_CONFIG,
    teamASide: 'CT',
    coachSteamIds: [ctCoachId, tCoachId],
  };
  const afterHydrated = hydratePlayersAndTeams(live6v6, TEST_TEAMS, [], coachConfig);
  assert.equal(afterHydrated.hydratedTeamA.players.length, 5);
  assert.equal(afterHydrated.hydratedTeamB.players.length, 5);
  assert.equal(
    afterHydrated.hydratedTeamA.players.some((p) => p.steamId64 === ctCoachId),
    false,
  );
  assert.equal(
    afterHydrated.hydratedTeamA.players.some((p) => p.steamId64 === ctDisplacedId),
    true,
  );
  assert.equal(
    afterHydrated.hydratedTeamB.players.some((p) => p.steamId64 === tCoachId),
    false,
  );
  assert.equal(
    afterHydrated.hydratedTeamB.players.some((p) => p.steamId64 === tDisplacedId),
    true,
  );
  assert.equal(afterHydrated.focusedPlayer?.steamId64, ctDisplacedId);

  // Normalized HUD state assigns clean unique 1..5 and 6..10 slots across left/right team bars
  const normalized = buildNormalizedHudState(live6v6, TEST_TEAMS, [], coachConfig);
  assert.equal(normalized.leftTeam.players.length, 5);
  assert.equal(normalized.rightTeam.players.length, 5);
  assert.equal(normalized.leftTeam.players.filter((p) => p.isAlive).length, 5);
  assert.equal(normalized.rightTeam.players.filter((p) => p.isAlive).length, 5);
  assert.equal(
    normalized.players1To10.some((p) => p.steamId64 === ctCoachId || p.steamId64 === tCoachId),
    false,
  );
  assert.equal(
    normalized.players1To10.some((p) => p.steamId64 === ctDisplacedId),
    true,
  );
  assert.equal(
    normalized.players1To10.some((p) => p.steamId64 === tDisplacedId),
    true,
  );
  assert.deepEqual(
    normalized.leftTeam.players.map((p) => p.observerSlot),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    normalized.rightTeam.players.map((p) => p.observerSlot),
    [6, 7, 8, 9, 10],
  );
  assert.equal(normalized.focusedPlayer?.steamId64, ctDisplacedId);

  // Spectating a marked coach does not render them as the active focused player card
  const focusedCoachHydrated = hydratePlayersAndTeams(
    { ...live6v6, focusedSteamId64: ctCoachId },
    TEST_TEAMS,
    [],
    coachConfig,
  );
  assert.equal(focusedCoachHydrated.focusedPlayer, null);
});

test('resolveGsiRoundSyncPolicy avoids full-DB sync blasts on routine round wins and skips no-op freezetime history emits', () => {
  // Routine round win: streak changes & round is recorded in history -> NO full stagex:sync, YES match_history + immediate gsi:payload
  assert.deepEqual(
    resolveGsiRoundSyncPolicy({
      autoSideSwapped: false,
      didAutoSeriesOrVetoChange: false,
      streakChanged: true,
      timeoutChanged: false,
      recordedHistoryRound: true,
      matchHistoryChanged: true,
      mapPhase: 'live',
    }),
    {
      emitAuthoritativeSync: false,
      emitMatchHistory: true,
      forceImmediateGsiBroadcast: true,
    },
  );

  // over -> freezetime transition with no newly recorded round: must not emit full sync or redundant match_history
  assert.deepEqual(
    resolveGsiRoundSyncPolicy({
      autoSideSwapped: false,
      didAutoSeriesOrVetoChange: false,
      streakChanged: false,
      timeoutChanged: false,
      recordedHistoryRound: false,
      matchHistoryChanged: false,
      mapPhase: 'live',
    }),
    {
      emitAuthoritativeSync: false,
      emitMatchHistory: false,
      forceImmediateGsiBroadcast: false,
    },
  );

  // Halftime side swap: structural change requires full stagex:sync + immediate GSI flush
  assert.deepEqual(
    resolveGsiRoundSyncPolicy({
      autoSideSwapped: true,
      didAutoSeriesOrVetoChange: false,
      streakChanged: false,
      timeoutChanged: false,
      recordedHistoryRound: false,
      matchHistoryChanged: false,
      mapPhase: 'live',
    }),
    {
      emitAuthoritativeSync: true,
      emitMatchHistory: false,
      forceImmediateGsiBroadcast: true,
    },
  );

  // Map-end series / veto progression: requires full stagex:sync + match_history + immediate GSI flush
  assert.deepEqual(
    resolveGsiRoundSyncPolicy({
      autoSideSwapped: false,
      didAutoSeriesOrVetoChange: true,
      streakChanged: true,
      timeoutChanged: false,
      recordedHistoryRound: false,
      matchHistoryChanged: true,
      mapPhase: 'gameover',
    }),
    {
      emitAuthoritativeSync: true,
      emitMatchHistory: true,
      forceImmediateGsiBroadcast: true,
    },
  );
});

test('detectGsiGameVersion prioritizes CS:GO Legacy markers before top-level bomb fallback when provider.version is omitted', () => {
  // CS:GO Legacy GSI config with "bomb" "1" emits top-level bomb even on Source 1
  const csgoWithBomb: RawCs2GsiPayload = {
    provider: { name: 'Counter-Strike: Global Offensive', appid: 730 },
    bomb: { state: 'planted', position: '100, 200, 0' },
    round: { phase: 'live', bomb: 'planted' },
    allplayers: {
      '76561198000000001': {
        name: 's1mple',
        observer_slot: 1,
        team: 'CT',
        state: { health: 100, armor: 100, helmet: true },
      },
    },
  };
  assert.equal(detectGsiGameVersion(csgoWithBomb), 'CSGO_LEGACY');

  // CS:GO numeric helmet/defusekit without provider.name still resolves to CSGO_LEGACY
  const csgoNumericState = {
    provider: { appid: 730 },
    bomb: { state: 'carried' },
    allplayers: {
      '76561198000000002': {
        name: 'device',
        observer_slot: 2,
        team: 'CT',
        state: { health: 100, armor: 100, helmet: 1, defusekit: 1 },
      },
    },
  } as unknown as RawCs2GsiPayload;
  assert.equal(detectGsiGameVersion(csgoNumericState), 'CSGO_LEGACY');

  // CS2 payload with Counter-Strike 2 provider or >= 14000 version resolves to CS2
  assert.equal(
    detectGsiGameVersion({
      provider: { name: 'Counter-Strike: Global Offensive', appid: 730, version: 14034 },
      bomb: { state: 'planted' },
    }),
    'CS2',
  );
  assert.equal(
    detectGsiGameVersion({
      provider: { name: 'Counter-Strike 2', appid: 730 },
      bomb: { state: 'planted' },
    }),
    'CS2',
  );
});






