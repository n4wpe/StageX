export type BroadcastScene =
  | 'IN_GAME_HUD'
  | 'STARTING_SOON'
  | 'MAP_VETO'
  | 'MATCHUP_VS'
  | 'HALFTIME_SCORE'
  | 'FINAL_MAP_SCORE'
  | 'POST_MAP'
  | 'SERIES_WINNER'
  | 'POST_MATCH_MVP'
  | 'MATCH_SUMMARY'
  | 'TOURNAMENT_INFO'
  | 'STANDINGS_BRACKET'
  | 'PLAYER_STATS'
  | 'TEAM_STATS'
  | 'PLAYER_COMPARISON'
  | 'MAP_COMPARISON'
  | 'FIXTURES'
  | 'ANNOUNCEMENT'
  | 'CHAMPIONS'
  | 'TOURNAMENT_MVP'
  | 'THANKS_FOR_WATCHING'
  | 'CASTER_CAM'
  | 'TEAM_CAM'
  | 'PLAYER_CAM'
  | 'DYNAMIC_SCENE';

export type ForfeitWinnerSlot = 'teamA' | 'teamB' | null;

export type StatsAggregationScope = 'CURRENT_MATCH' | 'TOURNAMENT';

export type TeamStatMetricKey =
  | 'SX_RATING'
  | 'SERIES_WL'
  | 'MAP_WL'
  | 'MAP_WIN_RECORD'
  | 'PREFERRED_SIDE_VETO'
  | 'ROUND_DIFF'
  | 'AVG_ROUND_MARGIN'
  | 'MOST_BANNED_MAP'
  | 'MOST_PLAYED_MAP'
  | 'PISTOL_WIN_PCT'
  | 'CT_T_WIN_PCT'
  | 'AVG_ROUND_TIME'
  | 'CLUTCHES_WON'
  | 'WR_5V4'
  | 'WR_4V5'
  | 'ECO_WIN_PCT'
  | 'SECOND_ROUND_WIN_PCT'
  | 'POST_PLANT_WIN_PCT'
  | 'RETAKE_WIN_PCT'
  | 'POST_PLANT_RETAKE_PCT'
  | 'BOMB_PLANT_RATE_PCT'
  | 'FORCE_BUY_WIN_PCT'
  | 'FULL_BUY_WIN_PCT'
  | 'SAVE_RATE'
  | 'TRADE_KILL_PCT'
  | 'LONGEST_WIN_STREAK'
  | 'OT_RECORD_WIN_PCT'
  | 'AVG_EQUIP_VALUE';

export type PlayerStatMetricKey =
  | 'SX_RATING'
  | 'KD'
  | 'KPR'
  | 'KAST_PCT'
  | 'ADR'
  | 'OPENING_KILLS'
  | 'CLUTCHES_WON'
  | 'MULTIKILL_ROUNDS'
  | 'UTIL_DMG_PER_ROUND'
  | 'FLASH_ASSISTS'
  | 'HS_PCT'
  | 'KD_DIFF'
  | 'OPENING_DUEL_WIN_PCT'
  | 'OPENING_DEATHS'
  | 'DPR'
  | 'APR'
  | 'SURVIVAL_PCT'
  | 'TRADE_KILLS'
  | 'CLUTCH_1V1_WIN_PCT'
  | 'AWP_RIFLE_KILLS'
  | 'BLIND_KILLS'
  | 'ENEMIES_FLASHED_PER_ROUND'
  | 'BOMB_PLANTS_DEFUSES'
  | 'ACES_5K'
  | 'MULTI_KILL_PCT';

export type SeriesFormat = 'BO1' | 'BO2' | 'BO3' | 'BO5';
export type TeamSide = 'CT' | 'T';
export type SocketStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'ERROR';
export type GsiConnectionHealth = 'LIVE' | 'IDLE' | 'OFFLINE';
export type GsiGameSource = 'CS2' | 'CSGO_LEGACY' | 'UNKNOWN';
export type HudPreviewBackdrop = 'STUDIO_DARK' | 'TRANSPARENT_GRID' | 'MAP_STAGE';
export type FixtureStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED';

export interface GsiDebugLogEntry {
  id: string;
  receivedAtMs: number;
  gameSource: GsiGameSource;
  appid?: number;
  version?: number;
  mapName?: string;
  mapPhase?: string;
  roundPhase?: string;
  bombState?: string;
  playerCount: number;
  hasActivePlayer: boolean;
  payloadKeys: string[];
  port?: number;
}

export type TournamentFormat =
  | 'GROUP_PLAYOFFS'
  | 'SWISS'
  | 'SINGLE_ELIM'
  | 'DOUBLE_ELIM';

export interface TournamentGroup {
  id: string;
  name: string;
  teamIds: string[];
  advanceCount: number;
}

export interface TournamentConfig {
  id: string;
  name: string;
  season: string;
  location: string;
  dates?: string;
  prizePool: string;
  format: TournamentFormat;
  advancementRuleText: string;
  groups: TournamentGroup[];
  activeMapPool?: string[];
}

export type LogoColorMode = 'ORIGINAL' | 'MONO_WHITE' | 'MONO_BLACK';

export interface TeamMetadata {
  id: string;
  name: string;
  shortName: string;
  displayShortName?: string;
  logoUrl: string;
  logoColorMode?: LogoColorMode;
  logoBgColor?: string;
  primaryColor: string;
  country: string;
}

export type PlayerMainRole =
  | 'Entry Fragger'
  | 'Anchor'
  | 'Lurker'
  | 'IGL'
  | 'AWPer';

export type PlayerTSideSubrole =
  | 'Space Creator'
  | 'Star Rifler'
  | 'Trader'
  | 'Support (Util Thrower)';

export type PlayerCtSideSubrole =
  | 'Rotator'
  | 'Aggressive Rifler'
  | 'Secondary AWPer'
  | 'Closer';

export type LegacyPlayerRole = 'Entry' | 'Rifler';

export type PlayerRole =
  | PlayerMainRole
  | PlayerTSideSubrole
  | PlayerCtSideSubrole
  | LegacyPlayerRole;

export interface PlayerAvatarFraming {
  /** Horizontal offset in reference pixels from top-left of the avatar frame (can be negative) */
  x: number;
  /** Vertical offset in reference pixels from top-left of the avatar frame (can be negative) */
  y: number;
  /** Rendered avatar width in reference pixels */
  width: number;
  /** Rendered avatar height in reference pixels */
  height: number;
  /** Reference avatar frame width in pixels (default 148) */
  refWidth?: number;
  /** Reference avatar frame height in pixels (default 135) */
  refHeight?: number;
}

export interface PlayerMetadata {
  steamId64: string;
  additionalSteamId64s?: string[];
  alias: string;
  realName: string;
  teamId: string;
  country: string;
  countryCode?: string;
  role: PlayerRole;
  tSubrole?: PlayerTSideSubrole;
  ctSubrole?: PlayerCtSideSubrole;
  avatarUrl?: string;
  avatarFraming?: PlayerAvatarFraming;
  vdoNinjaUrl?: string;
  signatureWeapon?: string;
  statAdr?: number;
  statKd?: number;
  statHsPercent?: number;
  statKills?: number;
  statDeaths?: number;
  statHeadshots?: number;
  statDamage?: number;
  statRoundsPlayed?: number;
  statWeaponKills?: Record<string, number>;
  statRating?: number;
  statKast?: number;
  statMultiKills?: number;
  statOpeningKills?: number;
  statClutches?: number;
}

export type VetoSidePick = TeamSide | 'KNIFE';

export interface VetoStep {
  id: string;
  mapName: string;
  action: 'BAN' | 'PICK' | 'DECIDER';
  teamId: string | null;
  teamSlot?: 'teamA' | 'teamB' | null;
  status: 'UPCOMING' | 'LIVE' | 'COMPLETED';
  scoreA?: number;
  scoreB?: number;
  sidePick?: VetoSidePick | null;
  sidePickTeamId?: string | null;
  sidePickSlot?: 'teamA' | 'teamB' | null;
  defaultWinner?: ForfeitWinnerSlot;
  defaultWinLabel?: string | null;
}

export interface VetoHistoryActionRecord {
  mapName: string;
  action: 'BAN' | 'PICK' | 'DECIDER';
  banned_by: string | null;
  picked_by: string | null;
  side_picked_by: string | null;
  chosen_side: VetoSidePick | null;
  defaultWinner?: ForfeitWinnerSlot;
  defaultWinLabel?: string | null;
}

export type WebVetoTeamSlot = 'A' | 'B';
export type WebVetoRole = 'TEAM_A' | 'TEAM_B' | 'OPERATOR' | 'SPECTATOR';
export type WebVetoPhase = 'COIN_TOSS' | 'VETO_LIVE' | 'COMPLETED';
export type WebVetoCoinTossStatus = 'IDLE' | 'FLIPPING' | 'DECIDING_ORDER' | 'COMPLETE';
export type WebVetoCoinFace = 'YELLOW' | 'COBALT';
export type WebVetoOrderChoice = 'BAN_FIRST' | 'BAN_SECOND';

export interface WebVetoTeamSnapshot {
  id: string;
  name: string;
  shortName: string;
  logoUrl: string;
  logoColorMode?: LogoColorMode;
  logoBgColor?: string;
  primaryColor: string;
  country: string;
}

export interface WebVetoCoinTossState {
  status: WebVetoCoinTossStatus;
  flippingStartedAtMs: number | null;
  revealAtMs: number | null;
  winnerSlot: WebVetoTeamSlot | null;
  winnerFace: WebVetoCoinFace | null;
  orderChoice: WebVetoOrderChoice | null;
  firstBanSlot: WebVetoTeamSlot | null;
  secondBanSlot: WebVetoTeamSlot | null;
  triggeredBy: WebVetoRole | null;
}

export interface WebVetoPendingSidePick {
  stepId: string;
  mapName: string;
  action: 'PICK' | 'DECIDER';
  pickerSlot: WebVetoTeamSlot | null;
  sidePickerSlot: WebVetoTeamSlot;
}

export interface WebVetoPresenceState {
  teamAOnline: boolean;
  teamBOnline: boolean;
  operatorOnline: boolean;
  spectatorCount: number;
  updatedAtMs: number;
}

export interface WebVetoRoomState {
  roomId: string;
  version: number;
  createdAtMs: number;
  updatedAtMs: number;
  matchTitle: string;
  tournamentName: string;
  stageSubtitle: string;
  seriesFormat: SeriesFormat;
  mapPool: string[];
  teamA: WebVetoTeamSnapshot;
  teamB: WebVetoTeamSnapshot;
  phase: WebVetoPhase;
  coinToss: WebVetoCoinTossState;
  steps: VetoStep[];
  pendingSidePick: WebVetoPendingSidePick | null;
  teamATokenHash: string;
  teamBTokenHash: string;
  operatorTokenHash: string;
  publishedFixtureId?: string | null;
  deciderUsesKnife?: boolean;
  forfeitWinner?: ForfeitWinnerSlot;
  forfeitLabel?: string | null;
  gameVersion?: 'CS2' | 'CSGO_LEGACY';
}

export interface WebVetoRoomTokens {
  teamAToken: string;
  teamBToken: string;
  operatorToken: string;
}

export interface WebVetoPublishedSession {
  roomId: string;
  tokens: WebVetoRoomTokens;
  publishedAtMs: number;
  baseUrl: string;
}

export type WebVetoActionPayload =
  | { type: 'START_COIN_TOSS' }
  | { type: 'DECIDE_VETO_ORDER'; orderChoice: WebVetoOrderChoice }
  | { type: 'SELECT_MAP'; mapName: string }
  | { type: 'SELECT_SIDE'; side: VetoSidePick }
  | { type: 'SET_FORFEIT'; forfeitWinner: ForfeitWinnerSlot; forfeitLabel?: string }
  | {
      type: 'SET_MAP_DEFAULT_WIN';
      stepId?: string;
      mapName?: string;
      defaultWinner: ForfeitWinnerSlot;
      defaultWinLabel?: string | null;
    }
  | { type: 'RESET_VETO' };

export interface FixtureItem {
  id: string;
  teamAId: string;
  teamBId: string;
  scheduledAt: string;
  seriesFormat: SeriesFormat;
  stageSubtitle: string;
  stageGroup?: string;
  broadcastHeadline: string;
  status: FixtureStatus;
  scoreA?: number;
  scoreB?: number;
  roundsA?: number;
  roundsB?: number;
}

export interface FixturesSceneRow {
  id: string;
  teamAId?: string;
  teamBId?: string;
  teamAName: string;
  teamBName: string;
  teamALogoUrl?: string;
  teamBLogoUrl?: string;
  scheduledTime: string;
  timezone?: string;
  seriesFormat?: SeriesFormat;
  stageLabel?: string;
  status?: FixtureStatus;
  scoreA?: number;
  scoreB?: number;
}

export interface FixturesSceneConfig {
  streamSubtitle: string;
  sceneTitle: string;
  stageHeading: string;
  defaultTimezone: string;
  rows: FixturesSceneRow[];
}

export interface BrollPlaylistItem {
  id: string;
  title: string;
  url: string;
  fileName?: string;
  sourceType: 'FILE' | 'URL';
  youtubeId?: string;
}

export interface SponsorLogoItem {
  id: string;
  name?: string;
  logoUrl: string;
}

export type BrollLoopMode = 'REPEAT_ONE' | 'REPEAT_ALL' | 'OFF';

export interface HudThemeConfig {
  ctTopColor: string;
  ctBottomColor: string;
  ctAccentColor: string;
  tTopColor: string;
  tBottomColor: string;
  tAccentColor: string;
  mapScoreAccentColor: string;
  mapInfoBgColor: string;
  mapInfoAccentColor: string;
  timerTextColor: string;
  timerWarningColor: string;
  bombActiveColor: string;
  moneyColor: string;
  damageColor: string;
  focusBorderColor: string;
  cardSurfaceColor: string;
  panelSurfaceColor: string;
  masterHudOpacity: number;
  scoreboardBgOpacity: number;
  sidebarsBgOpacity: number;
  focusedCardBgOpacity: number;
  overlaysBgOpacity: number;
}

export type HudFontSlotId = 'legend' | 'calps' | 'stratum' | 'intel';
export type HudFontSourceType = 'default' | 'system' | 'uploaded';

export interface HudFontSlotConfig {
  source: HudFontSourceType;
  systemFamily?: string;
  uploadedUrl?: string;
  uploadedFileName?: string;
  uploadedBoldUrl?: string;
  uploadedBoldFileName?: string;
  /** Automatically scale the replacement font so "TEAM A" width matches the slot default font width (default: true). */
  matchDefaultWidth?: boolean;
  /** Font scale percentage (50..150, default: 100 = default HUD font sizes). Applied on top of width justification for custom fonts or directly for default fonts. */
  sizeAdjustPct?: number;
  /** Cached width-justification ratio measured when the font was configured. */
  justifiedScale?: number;
}

export interface HudFontsConfig {
  legend: HudFontSlotConfig;
  calps: HudFontSlotConfig;
  stratum: HudFontSlotConfig;
  intel: HudFontSlotConfig;
  /** Master font scale percentage applied across all HUD font categories (50..150, default: 100). */
  globalScalePct?: number;
}

export interface TournamentBranding {
  tournamentTitle: string;
  stageSubtitle: string;
  keyArtUrl: string;
  masterHudBgUrl?: string;
  verticalRailSceneBgUrl?: string;
  tournamentLogoColorMode?: LogoColorMode;
  trophyIconUrl?: string;
  trophyIconColorMode?: LogoColorMode;
  organizerLogoUrl?: string;
  organizerLogoColorMode?: LogoColorMode;
  tourneyPanelSeasonLabel?: string;
  tourneyPanelTournamentLabel?: string;
  sponsorName: string;
  sponsorLogoUrl: string;
  sponsorLogoColorMode?: LogoColorMode;
  sponsorLogos: SponsorLogoItem[];
  sponsorRotationIntervalMs: number;
  brollCredit: string;
  brollVideoUrl: string;
  brollFileName: string;
  brollPlaylist: BrollPlaylistItem[];
  brollActiveIndex: number;
  brollActiveVideoId?: string | null;
  brollTransparentCutout: boolean;
  brollIsPlaying?: boolean;
  brollVolume?: number;
  brollLoop?: boolean;
  brollLoopMode?: BrollLoopMode;
  brollShuffle?: boolean;
  brollVersion?: number;
  brollPlaybackNonce?: number;
  brollRestartNonce?: number;
  brollLastTransitionToken?: string | null;
  onFireYoutubeUrl?: string;
  onFireVideoUrl?: string;
  onFireVideoFileName?: string;
  onFireChromaKey?: ChromaKeyConfig;
  hudTheme?: HudThemeConfig;
  hudFonts?: HudFontsConfig;
}

export type BreakSceneMode = 'START' | 'BREAK' | 'TECH_BREAK';

export interface BreakTimerState {
  durationSeconds: number;
  pausedRemainingSeconds: number;
  startedAtMs: number | null;
  isRunning: boolean;
  sceneMode: BreakSceneMode;
  statusLabel?: string;
  headline: string;
  subtext: string;
  trackName: string;
  trackAuthor: string;
  rotatingHeadlines: string[];
  autoRotateHeadlines: boolean;
  headlineCycleSeconds: number;
  tickerItems: string[];
  showTicker: boolean;
  showTodayFixtures: boolean;
  showNowPlaying?: boolean;
}

export interface AutoDirectorRules {
  autoSwitchInGameOnRoundStart: boolean;
  autoSwitchMvpOnGameOver: boolean;
  autoSwitchWinnerOnGameOver: boolean;
  autoChooseWinnerModeOnGameOver?: boolean;
}

export type WinnerMode = 'MAP_WINNER' | 'SERIES_WINNER' | 'TOURNAMENT_WINNER';

export interface MapOverviewPlayerOverride {
  x: number;
  y: number;
  startX?: number;
  startY?: number;
}

export type BracketFormatMode =
  | 'GSL'
  | 'ROUND_ROBIN_MATRIX'
  | 'SINGLE_ELIM_4'
  | 'SINGLE_ELIM_8'
  | 'DOUBLE_ELIM_8'
  | 'SWISS_8'
  | 'SWISS_16';

export interface StandingsTeamOverride {
  played?: number;
  wins?: number;
  losses?: number;
  roundDiff?: number;
  points?: number;
}

export interface BracketMatchOverride {
  teamAId?: string | null;
  teamBId?: string | null;
  scoreA?: number;
  scoreB?: number;
  status?: FixtureStatus;
  label?: string;
}

export interface AnnouncementConfig {
  tag: string;
  headline: string;
  body: string;
  footerNote: string;
  showMatchupStrip: boolean;
  matchupTimeLabel: string;
  updatedAtMs?: number;
}

export interface ChampionRosterSlot {
  id: string;
  playerId?: string;
  alias: string;
  avatarUrl: string;
}

export interface ChampionsSceneConfig {
  teamId: string;
  teamNameOverride?: string;
  runnerUpTeamId?: string;
  showSeriesScore: boolean;
  seriesScoreLabel: string;
  roster: ChampionRosterSlot[];
  updatedAtMs?: number;
}

export interface TournamentMvpSceneConfig {
  playerId: string;
  teamId: string;
  alias: string;
  teamName: string;
  portraitUrl: string;
  rating2: string;
  adr: string;
  kdRatio: string;
  kills: string;
  hsPct: string;
  mapsPlayed: string;
  updatedAtMs?: number;
}

export type DynamicSceneLayoutStyle =
  | 'SPLIT_CONTRAST'
  | 'HERO_MONUMENT'
  | 'EDITORIAL_MAGAZINE'
  | 'DATA_MATRIX';

export type DynamicExtractedMetricKind =
  | 'percentage'
  | 'trophy'
  | 'streak'
  | 'record'
  | 'rating'
  | 'metric';

export interface DynamicSceneEntity {
  id: string;
  kind: 'team' | 'player';
  name: string;
  shortName: string;
  accentColor: string;
  logoUrl?: string;
  avatarUrl?: string;
  teamTag?: string;
  role?: string;
  steamid64?: string;
  matchedFromRegistry: boolean;
}

export interface DynamicExtractedStat {
  id: string;
  kind: DynamicExtractedMetricKind;
  label: string;
  displayValue: string;
  numericValue: number;
  secondaryNumericValue?: number;
  unit?: string;
  entityId?: string;
  snippet?: string;
}

export interface DynamicPairedComparison {
  id: string;
  kind: DynamicExtractedMetricKind;
  label: string;
  valueA: string;
  valueB: string;
  numericA: number;
  numericB: number;
  leader: 'A' | 'B' | 'TIE';
  deltaLabel?: string;
}

export interface DynamicDetectedMap {
  name: string;
  displayName: string;
  thumbnailUrl: string;
}

export interface DynamicTrophyItem {
  title: string;
  tier: 'major' | 's-tier' | 'grand-slam' | 'other';
  year?: string;
  count: number;
}

export interface DynamicEventsAttendedItem {
  count: number;
  period?: string;
  eventNames: string[];
}

export interface DynamicAccoladeItem {
  type: 'MVP' | 'EVP' | 'Top 20' | 'Record';
  count: number;
  label: string;
}

export interface DynamicStatBarItem {
  label: string;
  value: number;
  displayValue: string;
  maxValue?: number;
  comparisonValue?: number;
}

export interface DynamicHeroMetricItem {
  value: string;
  label: string;
  sublabel?: string;
}

export type DynamicSceneBlock =
  | {
      id: string;
      type: 'split_entities';
      entityA: DynamicSceneEntity;
      entityB: DynamicSceneEntity;
      headlineBadge?: string;
    }
  | {
      id: string;
      type: 'percentage_comparison';
      label: string;
      valueA: string;
      valueB: string;
      percentA: number;
      percentB: number;
      leader: 'A' | 'B' | 'TIE';
      deltaLabel?: string;
    }
  | {
      id: string;
      type: 'trophy_counter';
      label: string;
      countA: number;
      countB?: number;
      displayA: string;
      displayB?: string;
      leader?: 'A' | 'B' | 'TIE';
      unitLabel: string;
      entityName?: string;
      accentColor?: string;
    }
  | {
      id: string;
      type: 'hero_stat';
      label: string;
      value: string;
      sublabel?: string;
      accentColor?: string;
      percentFill?: number;
      entityName?: string;
    }
  | {
      id: string;
      type: 'metric_comparison';
      label: string;
      valueA: string;
      valueB: string;
      leader: 'A' | 'B' | 'TIE';
      deltaLabel?: string;
    }
  | {
      id: string;
      type: 'entity_spotlight';
      entity: DynamicSceneEntity;
      featuredStats: DynamicExtractedStat[];
    }
  | {
      id: string;
      type: 'map_strip';
      maps: DynamicDetectedMap[];
    }
  | {
      id: string;
      type: 'narrative_callout';
      eyebrow: string;
      text: string;
      highlights: string[];
    }
  | {
      id: string;
      type: 'major_trophies';
      trophies: DynamicTrophyItem[];
      entityName?: string;
    }
  | {
      id: string;
      type: 'events_attended';
      eventsAttended: DynamicEventsAttendedItem;
      entityName?: string;
    }
  | {
      id: string;
      type: 'accolades';
      accolades: DynamicAccoladeItem[];
      entityName?: string;
    }
  | {
      id: string;
      type: 'stat_bars';
      statBars: DynamicStatBarItem[];
      entityName?: string;
    }
  | {
      id: string;
      type: 'hero_metrics';
      heroMetrics: DynamicHeroMetricItem[];
      entityName?: string;
    }
  | {
      id: string;
      type: 'narrative_highlights';
      highlights: string[];
    };

export interface DynamicSceneComposition {
  title: string;
  subtitle: string;
  context: string;
  layoutStyle: DynamicSceneLayoutStyle;
  layoutVariantIndex: number;
  entities: DynamicSceneEntity[];
  maps: DynamicDetectedMap[];
  extractedStats: DynamicExtractedStat[];
  comparisons: DynamicPairedComparison[];
  trophies: DynamicTrophyItem[];
  eventsAttended?: DynamicEventsAttendedItem;
  accolades: DynamicAccoladeItem[];
  statBars: DynamicStatBarItem[];
  heroMetrics: DynamicHeroMetricItem[];
  narrativeHighlights: string[];
  blocks: DynamicSceneBlock[];
  highlightBadges?: string[];
  autoHideOnLiveRound: boolean;
  generatedAtMs: number;
}

export interface SceneSettings {
  standingsViewMode: 'STANDINGS' | 'BRACKET';
  bracketMode: BracketFormatMode;
  standingsOverrides: Record<string, Record<string, StandingsTeamOverride>>;
  bracketOverrides: Record<string, BracketMatchOverride>;
  spotlightSteamId64: string;
  spotlightWeaponKey: string;
  statsScope: StatsAggregationScope;
  teamStatsTeamId: string;
  playerStatsMetrics: PlayerStatMetricKey[];
  teamStatsMetrics: TeamStatMetricKey[];
  playerCompareSteamIdA: string;
  playerCompareSteamIdB: string;
  playerCompareMetrics: PlayerStatMetricKey[];
  teamCompareIdA: string;
  teamCompareIdB: string;
  mapCompareMetrics: TeamStatMetricKey[];
  mapOverviewDurationSec: number;
  mapOverviewAutoAdvancePaused: boolean;
  mapOverviewOverrides: Record<string, Record<string, MapOverviewPlayerOverride>>;
  winnerMode: WinnerMode;
  winnerTeamOverride: 'AUTO' | 'TEAM_A' | 'TEAM_B';
  winnerCustomLabel: string;
  hvhTeamAPlayerId?: string;
  hvhTeamBPlayerId?: string;
  announcement?: AnnouncementConfig;
  champions?: ChampionsSceneConfig;
  tournamentMvp?: TournamentMvpSceneConfig;
  casterCam?: CasterCamConfig;
  teamCam?: TeamCamConfig;
  playerCam?: PlayerCamConfig;
  dynamicScene?: DynamicSceneComposition;
}

export type CasterCamLayout = 'SOLO' | 'DUO' | 'TRIO';

export interface CasterSlot {
  id: string;
  name: string;
  role: string;
  handle: string;
  countryCode: string;
  vdoNinjaUrl: string;
  audioEnabled: boolean;
  volume: number;
  enabled: boolean;
}

export interface CasterCamConfig {
  roomName: string;
  layout: CasterCamLayout;
  deskTitle: string;
  deskSubtitle: string;
  showMatchBar: boolean;
  showLowerThirds: boolean;
  keepAudioAliveOffScene: boolean;
  casters: CasterSlot[];
  updatedAtMs?: number;
}

export type TeamCamTargetMode = 'TEAM_A' | 'TEAM_B' | 'AUTO_WINNER' | 'CUSTOM';
export type TeamCamLayoutMode = 'PYRAMID_3_2' | 'ROW_5';

export interface TeamCamConfig {
  targetMode: TeamCamTargetMode;
  customTeamId: string;
  layout: TeamCamLayoutMode;
  titleOverride: string;
  subtitleOverride: string;
  showNames: boolean;
  showStats: boolean;
  showTeamHeader: boolean;
  showMatchBar: boolean;
  transparentBackground: boolean;
  updatedAtMs?: number;
}

export type PlayerCamTargetMode = 'SELECTED' | 'FOLLOW_OBSERVED';

export interface PlayerCamConfig {
  targetMode: PlayerCamTargetMode;
  steamId64: string;
  titleOverride: string;
  subtitleOverride: string;
  showStats: boolean;
  showMatchBar: boolean;
  enableAudio: boolean;
  volume: number;
  transparentBackground: boolean;
  updatedAtMs?: number;
}

export interface PlayerRoundTelemetryRecord {
  steamId64: string;
  alias: string;
  teamId: string;
  side: TeamSide;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  damage: number;
  utilDamage: number;
  survived: boolean;
  kast: boolean;
  tradeKills: number;
  wasTraded: boolean;
  openingKill: boolean;
  openingDeath: boolean;
  clutchEntered1v1: boolean;
  clutchWon1v1: boolean;
  clutchWonAny: boolean;
  flashAssists: number;
  enemiesFlashed: number;
  blindKills: number;
  awpKills: number;
  rifleKills: number;
  weaponKills: Record<string, number>;
  bombPlanted: boolean;
  bombDefused: boolean;
  mvps: number;
  spawnPos?: WorldVec3;
  openingAvgPos?: WorldVec3;
  openingEndPos?: WorldVec3;
  primaryWeapon?: string;
}

export interface RoundTelemetryRecord {
  roundNumber: number;
  teamASide: TeamSide;
  teamBSide: TeamSide;
  winnerSide: TeamSide;
  winnerTeamId: string;
  loserTeamId: string;
  winReason: RoundWinCondition;
  durationSec: number;
  isPistol: boolean;
  isSecondRound: boolean;
  isOvertime: boolean;
  bombPlanted: boolean;
  bombPlantedBySteamId: string | null;
  bombDefusedBySteamId: string | null;
  openingKillSteamId: string | null;
  openingDeathSteamId: string | null;
  openingKillTeamId: string | null;
  openingDeathTeamId: string | null;
  ctEquipValue: number;
  tEquipValue: number;
  teamAEquipValue: number;
  teamBEquipValue: number;
  clutchAttemptTeamId: string | null;
  clutchAttemptSteamId: string | null;
  clutchAttemptOpponents: number;
  clutchWon: boolean;
  teamASurvivors: number;
  teamBSurvivors: number;
  teamATradeKills: number;
  teamADeaths: number;
  teamBTradeKills: number;
  teamBDeaths: number;
  players: Record<string, PlayerRoundTelemetryRecord>;
}

export interface MapHistoryRecord {
  matchId: string;
  seriesId: string;
  mapName: string;
  halftimeFormat: HalftimeFormat;
  teamAId: string;
  teamBId: string;
  teamAName: string;
  teamBName: string;
  initialTeamASide: TeamSide;
  scoreA: number;
  scoreB: number;
  winnerTeamId: string | null;
  isOvertime: boolean;
  isCompleted: boolean;
  startedAtMs: number;
  updatedAtMs: number;
  rounds: Record<string, RoundTelemetryRecord>;
}

export interface SeriesHistoryRecord {
  seriesId: string;
  fixtureId: string | null;
  seriesFormat: SeriesFormat;
  teamAId: string;
  teamBId: string;
  teamAName: string;
  teamBName: string;
  teamAShortName: string;
  teamBShortName: string;
  scoreA: number;
  scoreB: number;
  winnerTeamId: string | null;
  isCompleted: boolean;
  vetoSteps: VetoStep[];
  vetoActions?: VetoHistoryActionRecord[];
  forfeitWinner?: ForfeitWinnerSlot;
  forfeitLabel?: string | null;
  startedAtMs: number;
  updatedAtMs: number;
}

export interface MatchHistoryDatabase {
  version: number;
  updatedAtMs: number;
  activeMatchId: string | null;
  activeSeriesId: string | null;
  series: Record<string, SeriesHistoryRecord>;
  maps: Record<string, MapHistoryRecord>;
}

export type BuiltInMusicCategoryId =
  | 'STREAM_WAIT'
  | 'PRE_MATCH_VETO'
  | 'MATCH_START'
  | 'TACTICAL_TIMEOUT'
  | 'WINNER_CELEBRATION'
  | 'POST_MATCH_RECAP';

export type MusicCategoryId = BuiltInMusicCategoryId | (string & {});

export interface MusicCategoryDefinition {
  id: MusicCategoryId;
  label: string;
  shortLabel: string;
  scenes: BroadcastScene[];
  isBuiltIn?: boolean;
  autoPlayEnabled?: boolean;
}

export interface MusicTrack {
  id: string;
  category: MusicCategoryId;
  title: string;
  url: string;
  fileName?: string;
  youtubeId?: string;
  trackName?: string;
  trackAuthor?: string;
}

export type PistolRoundStingerMode = 'CUSTOM_STINGER' | 'COUNTDOWN_SHOWTIME';
export type HalftimeFormat = 'CS2_MR12' | 'CSGO_MR15';

export type BroadcastAudioTriggerReason =
  | 'TIMEOUT_START'
  | 'TIMEOUT_END'
  | 'SCENE_STREAM_WAIT'
  | 'SCENE_PRE_MATCH'
  | 'SCENE_MATCH_START'
  | 'GSI_MATCH_LIVE'
  | 'GSI_MAP_WINNER'
  | 'SCENE_WINNER'
  | 'SCENE_RECAP'
  | 'SCENE_CATEGORY'
  | 'MANUAL';

export interface BroadcastAudioCommand {
  type: 'PLAY_TRACK' | 'FADE_OUT_STOP' | 'STOP';
  category?: MusicCategoryId;
  trackId?: string;
  trackUrl?: string;
  youtubeId?: string;
  trackName?: string;
  trackAuthor?: string;
  fadeInDurationMs?: number;
  crossfadeOutDurationMs?: number;
  fadeDurationMs?: number;
  fadeOutNonce?: number;
  reason: BroadcastAudioTriggerReason;
  triggeredAtMs: number;
}

export interface ChromaKeyConfig {
  enabled: boolean;
  keyColor: string;
  similarity: number; // 0-100
  smoothness: number; // 0-100
  spillReduction?: number; // 0-100
}

export interface BroadcastStingerCommand {
  playId: string;
  kind: 'VIDEO' | 'BUILTIN';
  action: 'PLAY' | 'STOP' | 'FADE_OUT';
  mediaUrl: string;
  volume: number;
  triggeredAtMs: number;
  cutPointMs?: number;
  seekToSec?: number;
  fadeDurationMs?: number;
  chromaKey?: ChromaKeyConfig;
}

export interface AudioDirectorConfig {
  categories?: MusicCategoryDefinition[];
  tracks: MusicTrack[];
  activeCategory: MusicCategoryId;
  currentTrackId: string | null;
  isPlaying: boolean;
  loop: boolean;
  shuffle: boolean;
  masterVolume: number; // 0 to 1
  fadeOutNonce: number;
  autoPlayPhaseTracks: boolean;
  muteLocalPreview: boolean;
  categoryTrackCursor?: Partial<Record<MusicCategoryId, string>>;
  autoPlayOnStartingSoon: boolean;
  autoPlayOnPreMatch?: boolean;
  autoPlayOnWinnerScene: boolean;
  autoPlayOnTimeout: boolean;
  stingerVideoUrl: string;
  stingerFileName: string;
  stingerDurationSec: number;
  stingerCutPointMs?: number;
  stingerAutoSync: boolean;
  stingerHasAudio: boolean;
  stingerChromaKey?: ChromaKeyConfig;
  stingerTriggerNonce: number;
  pistolRoundAutoStinger: boolean;
  pistolRoundStingerMode: PistolRoundStingerMode;
  halftimeFormat: HalftimeFormat;
  startRoundPoolInitialized?: boolean;
}

export type PauseBugMode = 'OFF' | 'TECH_PAUSE' | 'TACTICAL_PAUSE' | 'ADMIN_PAUSE' | 'TIMEOUT';

export type HudTriggerComponentId =
  | 'ALL'
  | 'SCOREBOARD'
  | 'PLAYER_CARDS'
  | 'FOCUSED_PLAYER'
  | 'RADAR'
  | 'TOP_RIGHT'
  | 'KILLFEED'
  | 'LOWER_THIRD';

export type KillfeedLogSource = 'MIRV' | 'NETCON' | 'CONSOLE_LOG' | 'SERVER_LOG' | 'GSI' | 'TEST';

export interface KillfeedPlayerRef {
  name: string;
  steamId64?: string | null;
  side?: TeamSide | null;
  isBot?: boolean;
}

export interface KillfeedEvent {
  id: string;
  timestampMs: number;
  expiresAtMs: number;
  /** True when expiresAtMs was already scaled by host_timescale on the server */
  timescaleApplied?: boolean;
  roundNumber?: number;
  source: KillfeedLogSource;
  killer: KillfeedPlayerRef | null;
  victim: KillfeedPlayerRef;
  assister?: KillfeedPlayerRef | null;
  flashAssist?: boolean;
  weapon: string;
  headshot?: boolean;
  wallbang?: boolean;
  throughSmoke?: boolean;
  noScope?: boolean;
  attackerBlind?: boolean;
  attackerInAir?: boolean;
  dominated?: boolean;
  revenge?: boolean;
  isSuicide?: boolean;
  isTeamKill?: boolean;
}

export interface KillfeedRecentRawLine {
  timestampMs: number;
  source: KillfeedLogSource;
  line: string;
  matched: boolean;
}

export interface KillfeedIngestConfig {
  enabled: boolean;
  consoleLogEnabled: boolean;
  consoleLogPath: string;
  netconAutoListen: boolean;
  entryDurationMs: number;
  maxEntries: number;
}

export interface KillfeedServiceStatus {
  config: KillfeedIngestConfig;
  detectedConsoleLogPaths: string[];
  activeConsoleLogPath: string | null;
  consoleLogWatching: boolean;
  consoleLogLastLineAtMs: number | null;
  consoleLogError: string | null;
  netconListening: boolean;
  netconConnected: boolean;
  netconPort: number;
  netconLastRxAtMs: number | null;
  netconLastKillAtMs: number | null;
  serverLogEndpointPath: string;
  serverLogLastRxAtMs: number | null;
  serverLogLastKillAtMs: number | null;
  mirvEndpointPath?: string;
  mirvConnected?: boolean;
  mirvClientCount?: number;
  mirvLastRxAtMs?: number | null;
  mirvLastKillAtMs?: number | null;
  gsiLastRxAtMs?: number | null;
  gsiLastKillAtMs?: number | null;
  totalEventsParsed: number;
  hasActiveSource: boolean;
  recentRawLines: KillfeedRecentRawLine[];
}

export type PlayerAvatarFallbackMode = 'SILHOUETTE' | 'TEAM_LOGO';
export type FocusedPlaceholderFallbackMode = 'SILHOUETTE' | 'TEAM_LOGO' | 'TRANSPARENT';
export type BroadcastEdition = 'WORLD' | 'CHINA';
export type SidebarLayoutStyle = 'STANDARD' | 'COMPACT';

export interface OverlayFlags {
  showRadar: boolean;
  showScoreboard?: boolean;
  showPlayerCards?: boolean;
  showFocusedPlayer?: boolean;
  showTopRightPanel?: boolean;
  showKillfeed?: boolean;
  showKillfeedTeamTags?: boolean;
  showOverlayDemoSpeed?: boolean;
  showOverlayObsCompanion?: boolean;
  broadcastEdition?: BroadcastEdition;
  sidebarStyle?: SidebarLayoutStyle;
  minimapMode?: 'CUSTOM' | 'CUTOUT';
  radarAutoZoom?: boolean;
  radarAutoZoomMax?: number;
  playerAvatarFallback?: PlayerAvatarFallbackMode;
  focusedPlaceholderFallback?: FocusedPlaceholderFallbackMode;
  mapsPanelLogoMode?: LogoColorMode;
  scoreboardNoTagMode?: boolean;
  auto1v1Mode?: boolean;
  showVetoBar: boolean;
  showRoundHistory?: boolean;
  testRoundHistoryMode?: 'AUTO' | 'MR12' | 'MR15' | 'OT';
  testFreezetimePanel?:
    | 'AUTO'
    | 'ROUND_HISTORY'
    | 'OPENER_EFFICIENCY'
    | 'ECONOMY_TREND'
    | 'MULTI_CLUTCH'
    | 'TOP_FRAGGERS_H2H'
    | 'TEAM_UTILS_IMPACT';
  showLowerThird: boolean;
  lowerThirdHeadline: string;
  lowerThirdSubtext: string;
  testMatchWinBannerNonce?: number;
  testMatchWinClearNonce?: number;
  testRoundWinPreview?: 'left' | 'right' | null;
  testMatchPausedPreview?: boolean;
  testPlantingPreview?: boolean;
  testDefusingPreview?: boolean;
  testDefusingHasKitPreview?: boolean;
  testMatchPointPreview?: 'MAP' | 'MATCH' | 'SERIES' | 'CHAMPIONSHIP' | null;
  testMatchPointSidePreview?: 'left' | 'right';
  testPlayersAlivePreview?: { left: number; right: number } | null;
  pauseBugMode?: PauseBugMode;
  vetoReplayNonce?: number;
  hudTriggerNonce?: number;
  hudTriggerTarget?: HudTriggerComponentId;
  hudLanguage?: string;
}

export type HudTeamOrderMode = 'TEAM_A_LEFT' | 'CT_LEFT' | 'T_LEFT';

export interface MatchConfig {
  teamAId: string;
  teamBId: string;
  teamASide: TeamSide;
  hudTeamOrder?: HudTeamOrderMode;
  seriesFormat: SeriesFormat;
  teamASeriesScore: number;
  teamBSeriesScore: number;
  teamAWinStreak?: number;
  teamBWinStreak?: number;
  teamAFirstHalfScore?: number;
  teamBFirstHalfScore?: number;
  currentMapName: string;
  vetoSteps: VetoStep[];
  manualSlotMap?: Record<string, number>;
  coachSteamIds?: string[];
  deciderUsesKnife?: boolean;
  forfeitWinner?: ForfeitWinnerSlot;
  forfeitLabel?: string;
}

export interface WorldVec3 {
  x: number;
  y: number;
  z: number;
}

export interface LiveGrenadeState {
  id: string;
  type: 'smoke' | 'inferno' | 'firebomb' | 'he' | 'flash' | 'decoy';
  subType?: 'molotov' | 'incgrenade';
  ownerSteamId64?: string;
  position?: WorldVec3;
  velocity?: WorldVec3;
  flames?: WorldVec3[];
  effectTimeSec?: number;
  lifetimeSec?: number;
}

export interface LivePlayerState {
  steamId64: string;
  name: string;
  teamSide: TeamSide;
  hp: number;
  armor: number;
  helmet: boolean;
  money: number;
  kills: number;
  deaths: number;
  assists: number;
  adr: number;
  hsPercent: number;
  activeWeapon: string;
  weapons: string[];
  utility: Array<'flash' | 'smoke' | 'he' | 'molotov' | 'incgrenade' | 'decoy'>;
  hasDefuseKit: boolean;
  hasBomb: boolean;
  ammoClip: number;
  ammoReserve: number;
  isAlive: boolean;
  observerSlot: number;
  rawObserverSlot?: number;
  flashed?: number; // 0-255 flashbang intensity from GSI state.flashed
  burning?: number; // 0-255 molotov/incendiary burn intensity from GSI state.burning
  smoked?: number; // 0-255 smoke screen intensity from GSI state.smoked
  damage?: number;
  roundDamage?: number;
  roundKills?: number;
  roundKillHs?: number;
  mvps?: number;
  equipValue?: number;
  position?: WorldVec3;
  forward?: WorldVec3;
}

export interface LiveMatchPlayerLedger {
  steamId64: string;
  name: string;
  teamSide: TeamSide;
  kills: number;
  deaths: number;
  assists: number;
  mvps: number;
  damage: number;
  hsKills: number;
  ecoKills: number;
  roundsPlayed: number;
  kastRounds: number;
  weaponKills?: Record<string, number>;
  k2: number;
  k3: number;
  k4: number;
  k5: number;
  openingKills: number;
  openingDeaths: number;
  clutchesWon: number;
  clutchAttempts: number;
  currentRoundKills?: number;
  currentRoundAssists?: number;
  currentRoundDiedAtMs?: number | null;
  currentRoundTraded?: boolean;
  currentRoundClutchAttempted?: boolean;
  lastRoundKey?: string;
}

export interface SxRating2Breakdown {
  rating: number;
  sxiPlus: number;
  sxk: number;
  sxe: number;
  sxp: number;
  roundsPlayed: number;
  adr: number;
  hsPct: number;
  mvps: number;
  ecoKills: number;
}

export interface LiveGsiTelemetry {
  gameSource: GsiGameSource;
  map: {
    name: string;
    phase: 'warmup' | 'live' | 'intermission' | 'gameover';
    round: number;
    ctScore: number;
    tScore: number;
    ctTeamName?: string;
    tTeamName?: string;
    ctTimeoutsRemaining?: number;
    tTimeoutsRemaining?: number;
    ctConsecutiveRoundLosses?: number;
    tConsecutiveRoundLosses?: number;
    roundWins?: Record<string, string>;
  };
  round: {
    phase: 'freezetime' | 'live' | 'over';
    winTeam?: TeamSide | null;
    winReason?: string;
    bombState?: 'planting' | 'planted' | 'defusing' | 'exploded' | 'defused' | null;
    bombPlantedAtMs: number | null;
    bombTotalSeconds?: number;
    bombDurationLocked?: boolean;
    bombRemainingSec?: number | null;
    bombSyncedAtMs?: number | null;
    bombPaused?: boolean;
    defuseRemainingSec?: number | null;
    defuseSyncedAtMs?: number | null;
    hostTimescale?: number;
    bombPlayer?: string | null;
    bombSite?: 'A' | 'B' | string | null;
    bombPosition?: WorldVec3 | null;
    phaseEndsInSec: number;
    phaseCountdownType?: string;
  };
  players: LivePlayerState[];
  focusedSteamId64: string | null;
  grenades?: LiveGrenadeState[];
  updatedAt?: number;
}

export interface HydratedPlayer extends LivePlayerState {
  alias: string;
  realName: string;
  country: string;
  countryCode?: string;
  teamId: string | null;
  role: string;
  tSubrole?: PlayerTSideSubrole;
  ctSubrole?: PlayerCtSideSubrole;
  avatarUrl?: string;
  avatarFraming?: PlayerAvatarFraming;
  vdoNinjaUrl?: string;
}

export interface HydratedTeamView {
  meta: TeamMetadata;
  side: TeamSide;
  roundScore: number;
  seriesScore: number;
  winStreak?: number;
  players: HydratedPlayer[];
}

export interface GroupStandingRow {
  rank: number;
  team: TeamMetadata;
  played: number;
  wins: number;
  losses: number;
  roundDiff: number;
  points: number;
  advances: boolean;
}

export interface PlayoffMatchNode {
  id: string;
  stage: 'QUARTERFINAL' | 'SEMIFINAL' | 'GRAND_FINAL';
  label: string;
  teamA: TeamMetadata | null;
  teamB: TeamMetadata | null;
  scoreA?: number;
  scoreB?: number;
  status: FixtureStatus;
  fixtureId?: string;
  isOnHud: boolean;
}

export type GslMatchSlotCode = 'M1' | 'M2' | 'M3' | 'M4' | 'M5';

export interface GslMatchNode {
  id: string;
  slotCode: GslMatchSlotCode;
  stage: 'OPENING' | 'WINNERS' | 'ELIMINATION' | 'DECIDER';
  label: string;
  teamA: TeamMetadata | null;
  teamB: TeamMetadata | null;
  scoreA?: number;
  scoreB?: number;
  status: FixtureStatus;
  fixtureId?: string;
  isOnHud: boolean;
  winnerTeamId: string | null;
  loserTeamId: string | null;
  outcomeBadge?: string;
}

export interface GslGroupBracket {
  group: TournamentGroup;
  m1: GslMatchNode;
  m2: GslMatchNode;
  winnersMatch: GslMatchNode;
  elimMatch: GslMatchNode;
  deciderMatch: GslMatchNode;
  firstSeedTeam: TeamMetadata | null;
  secondSeedTeam: TeamMetadata | null;
}

export interface BundledUploadFile {
  mimeType: string;
  dataBase64: string;
  sizeBytes: number;
}

export interface TournamentThemeBundle {
  hudTheme: HudThemeConfig;
  hudFonts: HudFontsConfig;
  overlayFlags: OverlayFlags;
  sceneSettings: SceneSettings;
  autoDirector: AutoDirectorRules;
  hudMode: HudMode;
}

export interface StageXDatabaseSnapshot {
  version: number;
  exportedAt: string;
  tournament: TournamentConfig;
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  fixtures: FixtureItem[];
  activeFixtureId: string | null;
  matchConfig: MatchConfig;
  overlayFlags: OverlayFlags;
  branding: TournamentBranding;
  breakTimer: BreakTimerState;
  autoDirector: AutoDirectorRules;
  activeScene: BroadcastScene;
  sceneSettings: SceneSettings;
  fixturesScene?: FixturesSceneConfig;
  audioConfig: AudioDirectorConfig;
  hudMode?: HudMode;
  /** Explicit mirror of color themes, font themes & HUD settings saved inside the tournament JSON */
  themeSettings?: TournamentThemeBundle;
  /** Portable Base64 bundle of all referenced `/uploads/*` files (fonts, music, stingers, B-Roll, visuals) */
  bundledFiles?: Record<string, BundledUploadFile>;
}

export type HudMode = 'LIVE' | 'REPLAY';

export type TournamentProfileMode = 'blank' | 'clone_current' | 'directory_only';

export interface TournamentProfileSummary {
  id: string;
  name: string;
  description: string;
  tournamentName: string;
  season: string;
  location: string;
  format: TournamentFormat;
  teamCount: number;
  playerCount: number;
  fixtureCount: number;
  groupCount: number;
  logoUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface TournamentProfileRecord extends TournamentProfileSummary {
  snapshot: StageXDatabaseSnapshot;
  matchHistory?: MatchHistoryDatabase;
}

export interface TournamentProfilesPayload {
  activeProfileId: string | null;
  profiles: TournamentProfileSummary[];
}

export interface BroadcastClientStats {
  totalClients: number;
  hudClients: number;
  obsClients: number;
  obsBrowserClients?: number;
  overlayClients?: number;
  operatorClients: number;
}

export interface StageXState {
  socketStatus: SocketStatus;
  socketUrl: string;
  gsiLastPacketMs: number | null;
  gsiDebugLogs: GsiDebugLogEntry[];
  activeScene: BroadcastScene;
  hudMode: HudMode;
  tournament: TournamentConfig;
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  fixtures: FixtureItem[];
  activeFixtureId: string | null;
  matchConfig: MatchConfig;
  overlayFlags: OverlayFlags;
  branding: TournamentBranding;
  breakTimer: BreakTimerState;
  autoDirector: AutoDirectorRules;
  sceneSettings: SceneSettings;
  fixturesScene: FixturesSceneConfig;
  audioConfig: AudioDirectorConfig;
  live: LiveGsiTelemetry;
  hydratedTeamA: HydratedTeamView;
  hydratedTeamB: HydratedTeamView;
  focusedPlayer: HydratedPlayer | null;
}

export type TimeoutCallingSide = 'CT' | 'T' | 'PAUSED' | 'ADMIN_PAUSE';
export type RoundWinCondition = 'ELIMINATION' | 'BOMB' | 'DEFUSE' | 'TIME';

export interface RoundHistoryEntry {
  round: number;
  winnerSide: TeamSide;
  reason: RoundWinCondition;
}

export interface TacticalTimeoutState {
  isActive: boolean;
  callingSide: TimeoutCallingSide | null;
  callingTeamName: string;
  durationSec: number;
  startedAtMs: number | null;
  endsAtMs: number | null;
  ctTimeoutsRemaining: number;
  tTimeoutsRemaining: number;
  maxTimeouts: number;
  carouselSlideIndex: number;
  carouselIntervalMs: number;
  carouselLastAdvancedAtMs: number | null;
  source: 'GSI' | 'DIRECTOR' | 'NONE';
}

/** Raw CS2 & CS:GO Legacy Game State Integration JSON payload structure */
export interface RawCs2GsiPayload {
  gameSource?: GsiGameSource;
  provider?: {
    name?: string;
    appid?: number;
    version?: number;
    steamid?: string;
    timestamp?: number;
  };
  map?: {
    mode?: string;
    name?: string;
    phase?: 'warmup' | 'live' | 'intermission' | 'gameover';
    round?: number;
    team_ct?: {
      name?: string;
      score?: number;
      consecutive_round_losses?: number;
      timeouts_remaining?: number;
      matches_won_this_series?: number;
    };
    team_t?: {
      name?: string;
      score?: number;
      consecutive_round_losses?: number;
      timeouts_remaining?: number;
      matches_won_this_series?: number;
    };
    round_wins?: Record<string, string>;
  };
  round?: {
    phase?: 'freezetime' | 'live' | 'over';
    win_team?: 'CT' | 'T';
    bomb?: 'planted' | 'defusing' | 'exploded' | 'defused' | string;
  };
  player?: {
    steamid?: string;
    name?: string;
    team?: 'CT' | 'T';
    observer_slot?: number | string;
    position?: string | WorldVec3;
    forward?: string | WorldVec3;
    state?: {
      health?: number;
      armor?: number;
      helmet?: boolean | number | string;
      defusekit?: boolean | number | string;
      money?: number;
      flashed?: number;
      burning?: number;
      smoked?: number;
      equip_value?: number;
      round_kills?: number;
      round_killhs?: number;
      round_totaldmg?: number;
    };
    match_stats?: {
      kills?: number;
      assists?: number;
      deaths?: number;
      mvps?: number;
      score?: number;
      damage?: number;
    };
    weapons?: Record<
      string,
      {
        name?: string;
        type?: string;
        state?: 'active' | 'holstered' | 'reloading';
        ammo_clip?: number;
        ammo_reserve?: number;
      }
    >;
  };
  allplayers?: Record<
    string,
    {
      name?: string;
      observer_slot?: number | string;
      team?: 'CT' | 'T';
      position?: string | WorldVec3;
      forward?: string | WorldVec3;
      state?: {
        health?: number;
        armor?: number;
        helmet?: boolean | number | string;
        money?: number;
        flashed?: number;
        burning?: number;
        smoked?: number;
        equip_value?: number;
        defusekit?: boolean | number | string;
        round_kills?: number;
        round_killhs?: number;
        round_totaldmg?: number;
      };
      match_stats?: {
        kills?: number;
        assists?: number;
        deaths?: number;
        mvps?: number;
        score?: number;
        damage?: number;
      };
      weapons?: Record<
        string,
        {
          name?: string;
          type?: string;
          state?: 'active' | 'holstered' | 'reloading';
          ammo_clip?: number;
          ammo_reserve?: number;
        }
      >;
    }
  >;
  bomb?: {
    state?: 'carried' | 'dropped' | 'planting' | 'planted' | 'defusing' | 'exploded' | 'defused' | string;
    countdown?: string;
    player?: string;
    site?: string;
    position?: string | WorldVec3;
  };
  grenades?: Record<
    string,
    {
      owner?: string;
      position?: string | WorldVec3;
      velocity?: string | WorldVec3;
      lifetime?: string | number;
      effecttime?: string | number;
      type?: string;
      flames?: Record<string, string | WorldVec3>;
    }
  >;
  allgrenades?: Record<
    string,
    {
      owner?: string;
      position?: string | WorldVec3;
      velocity?: string | WorldVec3;
      lifetime?: string | number;
      effecttime?: string | number;
      type?: string;
      flames?: Record<string, string | WorldVec3>;
    }
  >;
  previously?: {
    allplayers?: Record<
      string,
      {
        state?: {
          round_killhs?: number;
        };
      }
    >;
    grenades?: unknown;
    allgrenades?: unknown;
    [key: string]: unknown;
  };
  phase_countdowns?: {
    phase?: string;
    phase_ends_in?: string;
  };
  auth?: {
    token?: string;
  };
}
