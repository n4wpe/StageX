import { normalizeVetoMapKey, resolveVetoMapPickTeam, type VetoTeamMatchContext } from './mapVetoLogic';
import { normalizeVdoNinjaEmbedUrl } from './vdoNinja';
import { isTimeoutMusicTrack } from './defaultData';
import { HUD_EASE_IN, HUD_EASE_OUT } from './hudEasingPresets';
import { normalizePlayerAvatarFraming } from './avatarFraming';
import type {
  AudioDirectorConfig,
  AutoDirectorRules,
  BracketMatchOverride,
  BreakTimerState,
  BroadcastScene,
  BrollPlaylistItem,
  BundledUploadFile,
  FixtureItem,
  FixturesSceneConfig,
  FixturesSceneRow,
  ForfeitWinnerSlot,
  GroupStandingRow,
  GsiConnectionHealth,
  GsiDebugLogEntry,
  GsiGameSource,
  GslGroupBracket,
  GslMatchNode,
  GslMatchSlotCode,
  HalftimeFormat,
  HudMode,
  HydratedPlayer,
  HydratedTeamView,
  LiveGrenadeState,
  LiveGsiTelemetry,
  LiveMatchPlayerLedger,
  LivePlayerState,
  MatchConfig,
  MatchHistoryDatabase,
  MusicCategoryId,
  MusicTrack,
  OverlayFlags,
  PistolRoundStingerMode,
  PlayerMetadata,
  PlayoffMatchNode,
  RawCs2GsiPayload,
  SceneSettings,
  SeriesFormat,
  SocketStatus,
  SponsorLogoItem,
  StageXDatabaseSnapshot,
  StandingsTeamOverride,
  SxRating2Breakdown,
  TeamMetadata,
  TeamSide,
  TournamentBranding,
  TournamentConfig,
  TournamentFormat,
  TournamentGroup,
  TournamentThemeBundle,
  VetoStep,
  WinnerMode,
  WorldVec3,
} from '../types/stagex';
import { normalizeChromaKeyConfig } from './chromaKey';
import { normalizeHudThemeConfig } from './hudTheme';
import { normalizeHudFontsConfig } from './hudFonts';
import {
  buildPlayerLookupIndex,
  getAllPlayerSteamId64s,
  normalizeAdditionalSteamId64s,
  normalizePlayerMatchName,
  resolveRegisteredPlayerForLive,
} from './playerMatcher';
import {
  normalizeCtSideSubrole,
  normalizePlayerRole,
  normalizeTSideSubrole,
} from './playerRoles';
import {
  normalizeBrollVersion,
  resolveActiveBrollClip,
  resolveBrollLoopMode,
  shouldAcceptIncomingBrollState,
} from './brollPlaybackLogic';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TOURNAMENT,
  isTbdTeamSelection,
  MAP_DISPLAY_NAMES,
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMusicCategories,
  resolveEffectiveMusicCategories,
  resolveMasterHudBgUrlWithDefaultMigration,
  resolveOnFireChromaKeyWithBuiltinUpgrade,
  sanitizeFixturesSceneConfig,
  sanitizeCoachSteamIds,
  sanitizeOverlayFlags,
  sanitizeSceneSettings,
  SIGNATURE_WEAPON_OPTIONS,
  TBD_TEAM_DISPLAY_NAME,
  TBD_TEAM_SHORT_NAME,
} from './defaultData';
import { resolveTeamLogoBgColor } from './logoColorMode';
import { resolveBombsiteFromPosition } from './radarCalibration';
import {
  mergeGsiRoundWins,
  parseRoundHistory,
  resolveTeamASideForHistoricalRound,
} from './tacticalTimeoutLogic';
import { normalizeCountryCode } from './flagsApiCountries';

export const BOMB_DURATION_SECONDS = 40;

export const VALID_BROADCAST_SCENES: ReadonlySet<BroadcastScene> = new Set<BroadcastScene>([
  'IN_GAME_HUD',
  'STARTING_SOON',
  'MAP_VETO',
  'MATCHUP_VS',
  'HALFTIME_SCORE',
  'FINAL_MAP_SCORE',
  'POST_MAP',
  'SERIES_WINNER',
  'POST_MATCH_MVP',
  'MATCH_SUMMARY',
  'TOURNAMENT_INFO',
  'STANDINGS_BRACKET',
  'PLAYER_STATS',
  'TEAM_STATS',
  'PLAYER_COMPARISON',
  'MAP_COMPARISON',
  'FIXTURES',
  'ANNOUNCEMENT',
  'CHAMPIONS',
  'TOURNAMENT_MVP',
  'THANKS_FOR_WATCHING',
  'CASTER_CAM',
  'TEAM_CAM',
  'PLAYER_CAM',
  'DYNAMIC_SCENE',
]);

export function sanitizeBroadcastScene(raw: unknown): BroadcastScene {
  if (typeof raw !== 'string') return 'IN_GAME_HUD';
  const trimmed = raw.trim().toUpperCase();
  if (trimmed === 'WINNER_SCENE') return 'FINAL_MAP_SCORE';
  if (trimmed === 'POST_MAP_SCORE') return 'POST_MAP';
  if (trimmed === 'DAY_RECAP') return 'THANKS_FOR_WATCHING';
  if (trimmed === 'TEAM_H2H') return 'MATCHUP_VS';
  if (trimmed === 'PLAYER_SPOTLIGHT') return 'PLAYER_STATS';
  if (trimmed === 'TEAM_COMPARISON' || trimmed === 'MAP_OVERVIEW') return 'MAP_COMPARISON';
  if (trimmed === 'CASTER_DESK' || trimmed === 'CASTERS' || trimmed === 'CASTER_CAMS') {
    return 'CASTER_CAM';
  }
  if (trimmed === 'TEAM_CAMS' || trimmed === 'TEAM_REACTION' || trimmed === 'SQUAD_CAM') {
    return 'TEAM_CAM';
  }
  if (trimmed === 'PLAYER_CAMS' || trimmed === 'SOLO_CAM' || trimmed === 'INDIVIDUAL_PLAYER_CAM') {
    return 'PLAYER_CAM';
  }
  if (trimmed === 'SCENE_COMPOSER' || trimmed === 'DYNAMIC_COMPOSER') return 'DYNAMIC_SCENE';
  return VALID_BROADCAST_SCENES.has(trimmed as BroadcastScene)
    ? (trimmed as BroadcastScene)
    : 'IN_GAME_HUD';
}

export function sanitizeHudMode(raw: unknown): HudMode {
  if (typeof raw !== 'string') return 'LIVE';
  return raw.trim().toUpperCase() === 'REPLAY' ? 'REPLAY' : 'LIVE';
}

export function resolveDisplayedHudScene(params: {
  activeScene: BroadcastScene;
  sceneOverride?: BroadcastScene;
  isOverlayMode: boolean;
}): BroadcastScene {
  if (params.isOverlayMode) {
    return 'IN_GAME_HUD';
  }
  return params.sceneOverride ?? params.activeScene;
}

export function isTwoZoneEslScene(scene: BroadcastScene): boolean {
  return (
    scene !== 'IN_GAME_HUD' &&
    scene !== 'STARTING_SOON' &&
    scene !== 'MAP_VETO'
  );
}

export type VerticalRailTransitionKind = 'SETTLED' | 'FIRST_ENTRY' | 'RAIL_TO_RAIL';

export function resolveVerticalRailTransitionKind(params: {
  embedded: boolean;
  isOutgoingLayer?: boolean;
  incomingScene: BroadcastScene;
  outgoingScene: BroadcastScene | null;
}): VerticalRailTransitionKind {
  if (params.embedded || params.isOutgoingLayer) {
    return 'SETTLED';
  }
  if (!isTwoZoneEslScene(params.incomingScene)) {
    return 'SETTLED';
  }
  if (params.outgoingScene !== null && isTwoZoneEslScene(params.outgoingScene)) {
    return 'RAIL_TO_RAIL';
  }
  return 'FIRST_ENTRY';
}

export type SceneWipeTransitionMode =
  | 'SETTLED'
  | 'RAIL_FIRST_ENTRY'
  | 'RAIL_TO_RAIL'
  | 'PASS_THROUGH_RAIL';

export function resolveSceneWipeTransitionMode(params: {
  embedded: boolean;
  isOutgoingLayer?: boolean;
  incomingScene: BroadcastScene;
  outgoingScene: BroadcastScene | null;
}): SceneWipeTransitionMode {
  if (params.embedded || params.isOutgoingLayer) {
    return 'SETTLED';
  }
  if (isTwoZoneEslScene(params.incomingScene)) {
    if (params.outgoingScene !== null && isTwoZoneEslScene(params.outgoingScene)) {
      return 'RAIL_TO_RAIL';
    }
    return 'RAIL_FIRST_ENTRY';
  }
  if (params.outgoingScene !== null && params.outgoingScene !== params.incomingScene) {
    return 'PASS_THROUGH_RAIL';
  }
  return 'SETTLED';
}

export function getSeriesWinsNeeded(format: SeriesFormat): number {
  if (format === 'BO1') return 1;
  if (format === 'BO2' || format === 'BO3') return 2;
  return 3;
}

export function resolveForfeitSeriesScores(
  format: SeriesFormat,
  forfeitWinner: ForfeitWinnerSlot,
): { teamASeriesScore: number; teamBSeriesScore: number } | null {
  if (forfeitWinner !== 'teamA' && forfeitWinner !== 'teamB') return null;
  const winThreshold = getSeriesWinsNeeded(format);
  return forfeitWinner === 'teamA'
    ? { teamASeriesScore: winThreshold, teamBSeriesScore: 0 }
    : { teamASeriesScore: 0, teamBSeriesScore: winThreshold };
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSingleMinuteCountdown(totalSeconds: number): string {
  const clamped = Number.isFinite(totalSeconds) ? Math.max(0, Math.ceil(totalSeconds)) : 0;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function isRoundClockWarningActive(params: {
  remainingSeconds: number;
  roundPhase?: LiveGsiTelemetry['round']['phase'];
  mapPhase?: LiveGsiTelemetry['map']['phase'];
  hasLiveSignal?: boolean;
}): boolean {
  const safeRemaining = Number.isFinite(params.remainingSeconds)
    ? Math.max(0, params.remainingSeconds)
    : 0;
  const wholeRemaining = Math.ceil(safeRemaining);

  if (wholeRemaining > 10) return false;
  if (wholeRemaining >= 1) return true;

  if (params.mapPhase === 'warmup' || params.mapPhase === 'gameover') {
    return false;
  }
  if (!params.hasLiveSignal) {
    return false;
  }
  return params.roundPhase === 'live' || params.roundPhase === 'over';
}

/**
 * Reconciles GSI `map.round` (0-indexed completed rounds) against `ctScore + tScore`.
 * On ESEA / FACEIT / backup-restored / halftime-reset servers and GOTV demos,
 * `map.round` (`m_totalRoundsPlayed`) can reset mid-match while `team_ct.score`
 * and `team_t.score` preserve the true cumulative score (e.g. 15-9 = 24 completed
 * rounds while `map.round` reports 8). Taking `Math.max(safeRound, safeCt + safeT)`
 * guarantees the completed round count never under-reports below the scoreboard total.
 */
export function resolveCanonicalCompletedRounds(
  mapRound: number,
  ctScore?: number | null,
  tScore?: number | null,
): number {
  const safeRound = Number.isFinite(mapRound) ? Math.max(0, Math.round(mapRound)) : 0;
  const safeCt =
    typeof ctScore === 'number' && Number.isFinite(ctScore)
      ? Math.max(0, Math.round(ctScore))
      : 0;
  const safeT =
    typeof tScore === 'number' && Number.isFinite(tScore)
      ? Math.max(0, Math.round(tScore))
      : 0;
  return Math.max(safeRound, safeCt + safeT);
}

export function computeDisplayRoundNumber(
  mapRound: number,
  roundPhase?: LiveGsiTelemetry['round']['phase'],
  options?: {
    ctScore?: number | null;
    tScore?: number | null;
    mapPhase?: LiveGsiTelemetry['map']['phase'] | string | null;
  },
): number {
  const safeRound = resolveCanonicalCompletedRounds(
    mapRound,
    options?.ctScore,
    options?.tScore,
  );
  const normalizedMapPhase = (options?.mapPhase ?? '').trim().toLowerCase();
  if (roundPhase === 'over' || normalizedMapPhase === 'gameover') {
    return Math.max(1, safeRound);
  }
  return safeRound + 1;
}

export function computeFlashOpacity(flashed?: number): number {
  if (typeof flashed !== 'number' || !Number.isFinite(flashed) || flashed < 15) {
    return 0;
  }
  return Math.max(0, Math.min(1, (flashed - 15) / 240));
}

export function computeBreakRemainingSeconds(
  timer: { isRunning: boolean; startedAtMs: number | null; pausedRemainingSeconds: number },
  nowMs: number,
): number {
  if (!timer.isRunning || timer.startedAtMs === null) {
    return Math.max(0, Math.floor(timer.pausedRemainingSeconds));
  }
  const elapsedSec = Math.max(0, (nowMs - timer.startedAtMs) / 1000);
  return Math.max(0, Math.ceil(timer.pausedRemainingSeconds - elapsedSec));
}

export function getNextHeadlineIndex(currentIndex: number, totalCount: number): number {
  if (totalCount <= 1) return 0;
  return (currentIndex + 1) % totalCount;
}

export function formatBombSeconds(seconds: number): string {
  const clamped = Math.max(0, seconds);
  return clamped.toFixed(1);
}

export function computeBombProgress(
  bombPlantedAtMs: number | null,
  nowMs: number,
  durationSec = BOMB_DURATION_SECONDS,
): { remainingSec: number; progressPct: number } {
  if (!bombPlantedAtMs) {
    return { remainingSec: 0, progressPct: 0 };
  }
  const elapsedSec = Math.max(0, (nowMs - bombPlantedAtMs) / 1000);
  const remainingSec = Math.max(0, durationSec - elapsedSec);
  const progressPct = Math.max(0, Math.min(100, (remainingSec / durationSec) * 100));
  return { remainingSec, progressPct };
}

/**
 * Auto-detects the server's C4 fuse ruleset (35s, 40s, 45s, or custom mp_c4timer)
 * from GSI `bomb.countdown` / `phase_countdowns.phase_ends_in` readings.
 */
export function resolveBombTotalSeconds(params: {
  countdownSec: number | null;
  isFreshPlant: boolean;
  prevTotalSeconds?: number;
  prevLocked?: boolean;
  resetForNewMatch?: boolean;
}): { totalSeconds: number; locked: boolean } {
  const { countdownSec, isFreshPlant, prevTotalSeconds, prevLocked, resetForNewMatch } = params;
  const baseTotal =
    !resetForNewMatch && typeof prevTotalSeconds === 'number' && Number.isFinite(prevTotalSeconds) && prevTotalSeconds > 0
      ? prevTotalSeconds
      : BOMB_DURATION_SECONDS;
  let locked = !resetForNewMatch && Boolean(prevLocked);

  if (countdownSec === null || !Number.isFinite(countdownSec) || countdownSec <= 0) {
    return { totalSeconds: baseTotal, locked };
  }

  if (countdownSec > 45.25) {
    return { totalSeconds: Math.ceil(countdownSec), locked: true };
  }
  if (countdownSec > 40.25) {
    return { totalSeconds: Math.max(baseTotal, 45), locked: true };
  }
  if (isFreshPlant && countdownSec >= 33.8 && countdownSec <= 35.25) {
    if (!locked) {
      return { totalSeconds: 35, locked: true };
    }
    return { totalSeconds: baseTotal, locked };
  }
  if (isFreshPlant && countdownSec > 35.25 && countdownSec <= 40.25) {
    return { totalSeconds: Math.max(baseTotal, 40), locked: true };
  }
  if (!locked && countdownSec > baseTotal + 0.25) {
    return { totalSeconds: Math.ceil(countdownSec), locked: true };
  }
  return { totalSeconds: baseTotal, locked };
}

export function clampHostTimescale(value: unknown, fallback = 1): number {
  const num = typeof value === 'string' ? Number.parseFloat(value) : Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(0.05, Math.min(8, Math.round(num * 1000) / 1000));
}

/**
 * Converts a nominal 1x real-time duration (ms) into the matching wall-clock duration
 * under an active `demo_timescale` / `host_timescale` multiplier.
 */
export function scaleDurationMs(baseMs: number, timescale: unknown): number {
  if (!Number.isFinite(baseMs) || baseMs <= 0) return 0;
  const scale = clampHostTimescale(timescale, 1);
  return Math.max(16, Math.round(baseMs / scale));
}

export interface VirtualTimescaleClock {
  lastRealMs: number;
  virtualMs: number;
}

export function createVirtualTimescaleClock(initialRealMs = 0): VirtualTimescaleClock {
  return {
    lastRealMs: initialRealMs,
    virtualMs: initialRealMs,
  };
}

/**
 * Advances a monotonic virtual clock by `(realNowMs - clock.lastRealMs) * scale`
 * so grenade animations, tracers, and HUD timers smoothly match live timescale changes.
 */
export function advanceVirtualTimescaleClock(
  clock: VirtualTimescaleClock,
  realNowMs: number,
  timescale: unknown,
): number {
  const scale = clampHostTimescale(timescale, 1);
  const deltaReal = Math.max(0, realNowMs - clock.lastRealMs);
  clock.lastRealMs = Math.max(clock.lastRealMs, realNowMs);
  clock.virtualMs += deltaReal * scale;
  return clock.virtualMs;
}

/**
 * Extracts a host_timescale / demo_timescale numeric value from CS2 or CS:GO -condebug / NetCon lines.
 */
export function parseTimescaleFromConsoleLine(line: string): number | null {
  if (!line || typeof line !== 'string') return null;
  const trimmed = line.trim();
  if (!trimmed || !/timescale/i.test(trimmed)) return null;

  // Matches:
  //   "host_timescale" = "0.25" ( def. "1.0" )
  //   host_timescale = 0.25
  //   host_timescale 0.25
  //   demo_timescale 0.5
  //   Server cvar 'host_timescale' changed to 0.25
  //   [Console] host_timescale 0.5
  const patterns: RegExp[] = [
    /["']?(?:host_timescale|demo_timescale)["']?\s*(?:=|changed\s+to|:|\s)\s*["']?([0-9]+(?:\.[0-9]+)?|\.[0-9]+)["']?/i,
    /changing\s+timescale\s+to\s+([0-9]+(?:\.[0-9]+)?|\.[0-9]+)/i,
    /demo\s+timescale\s*[:=]\s*([0-9]+(?:\.[0-9]+)?|\.[0-9]+)/i,
  ];
  for (const rx of patterns) {
    const m = trimmed.match(rx);
    if (m && m[1]) {
      const parsed = Number.parseFloat(m[1]);
      if (Number.isFinite(parsed) && parsed >= 0.05 && parsed <= 8) {
        return clampHostTimescale(parsed, 1);
      }
    }
  }
  return null;
}

/**
 * Computes current C4 remaining seconds and progress percentage synced to live GSI countdown,
 * holding steady when demo/game playback pauses, scaling accurately with host_timescale,
 * and falling back cleanly to bombPlantedAtMs for manual operator simulations.
 */
export function computeLiveGsiBombRemaining(params: {
  isActive: boolean;
  totalSeconds?: number;
  gsiRemainingSec?: number | null;
  gsiSyncedAtMs?: number | null;
  gsiPaused?: boolean;
  liveUpdatedAtMs?: number | null;
  bombPlantedAtMs?: number | null;
  nowMs: number;
  timescale?: number;
}): { totalSeconds: number; remainingSec: number; progressPct: number } {
  const totalSeconds =
    typeof params.totalSeconds === 'number' && Number.isFinite(params.totalSeconds) && params.totalSeconds > 0
      ? params.totalSeconds
      : BOMB_DURATION_SECONDS;
  const effectiveTimescale = clampHostTimescale(params.timescale, 1);

  if (!params.isActive) {
    return { totalSeconds, remainingSec: totalSeconds, progressPct: 0 };
  }

  const { gsiRemainingSec, gsiSyncedAtMs, gsiPaused, liveUpdatedAtMs, bombPlantedAtMs, nowMs } = params;
  if (
    typeof gsiRemainingSec === 'number' &&
    Number.isFinite(gsiRemainingSec) &&
    typeof gsiSyncedAtMs === 'number' &&
    Number.isFinite(gsiSyncedAtMs)
  ) {
    if (gsiPaused) {
      const clamped = Math.max(0, Math.min(totalSeconds, gsiRemainingSec));
      return {
        totalSeconds,
        remainingSec: clamped,
        progressPct: Math.max(0, Math.min(100, (clamped / totalSeconds) * 100)),
      };
    }

    // If GSI updates stopped arriving completely (e.g. demo paused in console/demoui >1.8s), freeze at last live moment
    const effectiveNowMs =
      typeof liveUpdatedAtMs === 'number' &&
      Number.isFinite(liveUpdatedAtMs) &&
      nowMs - liveUpdatedAtMs > 1800
        ? liveUpdatedAtMs
        : nowMs;

    const elapsedSinceSyncSec =
      Math.max(0, (effectiveNowMs - gsiSyncedAtMs) / 1000) * effectiveTimescale;
    const remainingSec = Math.max(0, Math.min(totalSeconds, gsiRemainingSec - elapsedSinceSyncSec));
    return {
      totalSeconds,
      remainingSec,
      progressPct: Math.max(0, Math.min(100, (remainingSec / totalSeconds) * 100)),
    };
  }

  if (typeof bombPlantedAtMs === 'number' && Number.isFinite(bombPlantedAtMs)) {
    const elapsedSec = Math.max(0, (nowMs - bombPlantedAtMs) / 1000) * effectiveTimescale;
    const remainingSec = Math.max(0, Math.min(totalSeconds, totalSeconds - elapsedSec));
    return {
      totalSeconds,
      remainingSec,
      progressPct: Math.max(0, Math.min(100, (remainingSec / totalSeconds) * 100)),
    };
  }

  return { totalSeconds, remainingSec: totalSeconds, progressPct: 100 };
}

export function cleanWeaponName(rawWeapon: string): string {
  return rawWeapon
    .replace(/^weapon_/, '')
    .replace(/_silencer(_off)?$/, '')
    .toUpperCase();
}

export function hydratePlayersAndTeams(
  live: LiveGsiTelemetry,
  teams: TeamMetadata[],
  playersMeta: PlayerMetadata[],
  matchConfig: MatchConfig,
): {
  hydratedTeamA: HydratedTeamView;
  hydratedTeamB: HydratedTeamView;
  focusedPlayer: HydratedPlayer | null;
} {
  const playerLookupIndex = buildPlayerLookupIndex(playersMeta);

  const neutralTeamA: TeamMetadata = {
    id: 'neutral-team-a',
    name: 'TEAM A',
    shortName: 'TMA',
    logoUrl: '',
    primaryColor: '#38BDF8',
    country: '--',
  };
  const neutralTeamB: TeamMetadata = {
    id: 'neutral-team-b',
    name: 'TEAM B',
    shortName: 'TMB',
    logoUrl: '',
    primaryColor: '#F59E0B',
    country: '--',
  };

  const teamA =
    (matchConfig.teamAId ? teams.find((t) => t.id === matchConfig.teamAId) : undefined) ??
    neutralTeamA;
  const teamB =
    (matchConfig.teamBId ? teams.find((t) => t.id === matchConfig.teamBId) : undefined) ??
    neutralTeamB;

  const teamASide: TeamSide = matchConfig.teamASide;
  const teamBSide: TeamSide = teamASide === 'CT' ? 'T' : 'CT';

  const hydrate = (p: LivePlayerState): HydratedPlayer => {
    const meta = resolveRegisteredPlayerForLive(
      { steamId64: p.steamId64, name: p.name, teamSide: p.teamSide },
      playerLookupIndex,
      matchConfig,
    )?.player;
    const hasRecordedStats = Boolean(
      meta &&
        ((meta.statRoundsPlayed ?? 0) > 0 ||
          (meta.statKills ?? 0) > 0 ||
          (typeof meta.statAdr === 'number' && meta.statAdr > 0)),
    );
    const hydratedAdr =
      hasRecordedStats &&
      typeof meta?.statAdr === 'number' &&
      Number.isFinite(meta.statAdr) &&
      meta.statAdr > 0
        ? Number(meta.statAdr.toFixed(1))
        : Number((p.adr ?? 0).toFixed(1));
    const hydratedHsPercent =
      hasRecordedStats && typeof meta?.statHsPercent === 'number' && Number.isFinite(meta.statHsPercent)
        ? Math.min(100, Math.max(0, Math.round(meta.statHsPercent)))
        : Math.min(100, Math.max(0, Math.round(p.hsPercent ?? 0)));

    const rawCountryCode = (meta?.countryCode ?? meta?.country ?? '').trim();
    const validCountryCode = normalizeCountryCode(rawCountryCode);

    return {
      ...p,
      adr: hydratedAdr,
      hsPercent: hydratedHsPercent,
      alias: meta?.alias || p.name,
      realName: meta?.realName || p.name,
      country: validCountryCode || rawCountryCode.toLowerCase(),
      countryCode: validCountryCode,
      teamId: meta?.teamId ?? null,
      role: meta?.role ?? 'Rifler',
      ...(meta?.tSubrole ? { tSubrole: meta.tSubrole } : {}),
      ...(meta?.ctSubrole ? { ctSubrole: meta.ctSubrole } : {}),
      ...(meta?.avatarUrl ? { avatarUrl: meta.avatarUrl } : {}),
      ...(meta?.avatarFraming ? { avatarFraming: meta.avatarFraming } : {}),
      ...(meta?.vdoNinjaUrl ? { vdoNinjaUrl: meta.vdoNinjaUrl } : {}),
    };
  };

  const coachSteamIdSet = new Set(sanitizeCoachSteamIds(matchConfig.coachSteamIds));
  const allHydrated = live.players.map(hydrate);
  const activeHydrated =
    coachSteamIdSet.size > 0
      ? allHydrated.filter((p) => !coachSteamIdSet.has(p.steamId64))
      : allHydrated;
  const slotSampleSource = activeHydrated.length > 0 ? activeHydrated : allHydrated;
  const isZeroIndexed = detectZeroIndexedObserverSlots(
    slotSampleSource.map((p) => ({
      teamSide: p.teamSide,
      rawSlot: typeof p.rawObserverSlot === 'number' ? p.rawObserverSlot : p.observerSlot,
    })),
    live.gameSource,
  );
  const sortSlotWeight = (p: HydratedPlayer) => {
    const raw = typeof p.rawObserverSlot === 'number' ? Math.trunc(p.rawObserverSlot) : undefined;
    if (isZeroIndexed && raw !== undefined) {
      if (raw < 0 || raw >= 10) return 100 + Math.max(0, raw);
      return resolveCanonicalObserverSlot(raw, true, p.observerSlot);
    }
    if (raw !== undefined && (raw < 0 || raw > 10)) {
      return 100 + Math.max(0, raw);
    }
    if (typeof p.observerSlot === 'number' && p.observerSlot > 10) {
      return 100 + Math.trunc(p.observerSlot);
    }
    return normalizeObserverSlot(p.observerSlot);
  };

  const teamAPlayers = activeHydrated
    .filter((p) => p.teamSide === teamASide)
    .sort((a, b) => sortSlotWeight(a) - sortSlotWeight(b))
    .slice(0, 5);

  const teamBPlayers = activeHydrated
    .filter((p) => p.teamSide === teamBSide)
    .sort((a, b) => sortSlotWeight(a) - sortSlotWeight(b))
    .slice(0, 5);

  const focusedPlayer = live.focusedSteamId64
    ? activeHydrated.find((p) => p.steamId64 === live.focusedSteamId64) ?? null
    : null;

  return {
    hydratedTeamA: {
      meta: teamA,
      side: teamASide,
      roundScore: teamASide === 'CT' ? live.map.ctScore : live.map.tScore,
      seriesScore: matchConfig.teamASeriesScore,
      winStreak: Math.max(0, Math.floor(matchConfig.teamAWinStreak ?? 0)),
      players: teamAPlayers,
    },
    hydratedTeamB: {
      meta: teamB,
      side: teamBSide,
      roundScore: teamBSide === 'CT' ? live.map.ctScore : live.map.tScore,
      seriesScore: matchConfig.teamBSeriesScore,
      winStreak: Math.max(0, Math.floor(matchConfig.teamBWinStreak ?? 0)),
      players: teamBPlayers,
    },
    focusedPlayer,
  };
}

export function selectMapMvp(players: HydratedPlayer[]): HydratedPlayer | null {
  if (players.length === 0) return null;
  return [...players].sort((a, b) => {
    const scoreA = a.kills * 2 + a.assists * 0.5 - a.deaths + a.adr * 0.1;
    const scoreB = b.kills * 2 + b.assists * 0.5 - b.deaths + b.adr * 0.1;
    return scoreB - scoreA;
  })[0];
}

export function reorderVetoSteps<T>(items: T[], index: number, direction: 'UP' | 'DOWN'): T[] {
  const targetIndex = direction === 'UP' ? index - 1 : index + 1;
  if (index < 0 || index >= items.length || targetIndex < 0 || targetIndex >= items.length) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

export function evaluateAutoDirector(
  currentScene: BroadcastScene,
  prevPhase: { roundPhase?: string; mapPhase?: string },
  nextPhase: { roundPhase?: string; mapPhase?: string },
  rules: AutoDirectorRules,
): BroadcastScene | null {
  if (nextPhase.mapPhase === 'gameover' && prevPhase.mapPhase !== 'gameover') {
    if (rules.autoSwitchWinnerOnGameOver && currentScene !== 'FINAL_MAP_SCORE') {
      return 'FINAL_MAP_SCORE';
    }
    if (rules.autoSwitchMvpOnGameOver && currentScene !== 'POST_MATCH_MVP') {
      return 'POST_MATCH_MVP';
    }
  }

  if (
    rules.autoSwitchInGameOnRoundStart &&
    (nextPhase.roundPhase === 'freezetime' || nextPhase.roundPhase === 'live') &&
    prevPhase.roundPhase !== nextPhase.roundPhase &&
    nextPhase.mapPhase !== 'gameover' &&
    currentScene !== 'IN_GAME_HUD'
  ) {
    return 'IN_GAME_HUD';
  }

  return null;
}

export function resolveWinnerModeForGameOver(params: {
  activeFixture?: FixtureItem | null;
  matchConfig: MatchConfig;
}): WinnerMode {
  const { activeFixture, matchConfig } = params;
  const stage = `${activeFixture?.stageGroup ?? ''} ${activeFixture?.stageSubtitle ?? ''}`.toLowerCase();
  const winsNeeded = getSeriesWinsNeeded(matchConfig.seriesFormat);
  const isSeriesClinched =
    matchConfig.teamASeriesScore >= winsNeeded || matchConfig.teamBSeriesScore >= winsNeeded;

  if (
    (stage.includes('grand') || stage.includes('final')) &&
    !stage.includes('semi') &&
    !stage.includes('quarter') &&
    isSeriesClinched
  ) {
    return 'TOURNAMENT_WINNER';
  }

  if (isSeriesClinched) {
    return 'SERIES_WINNER';
  }

  return 'MAP_WINNER';
}

export function parseGsiBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value > 0 : fallback;
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase();
    if (clean === 'true' || clean === '1' || clean === 'yes') return true;
    if (clean === 'false' || clean === '0' || clean === 'no' || clean === '') return false;
  }
  return fallback;
}

export function parseGsiNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Normalizes observer_slot across CS2 and CS:GO Legacy:
 * - Maps slot `0` (keyboard key 0) to `10` so slots sort `1..5` (left) and `6..9, 10` (right).
 */
export function normalizeObserverSlot(rawSlot: unknown, fallbackSlot = 1): number {
  const parsed = Math.trunc(parseGsiNumber(rawSlot, Number.NaN));
  const candidate = Number.isFinite(parsed)
    ? parsed
    : Math.trunc(parseGsiNumber(fallbackSlot, 1));
  if (candidate === 0) return 10;
  if (candidate >= 1 && candidate <= 10) return candidate;
  const wrapped = ((candidate % 10) + 10) % 10;
  return wrapped === 0 ? 10 : wrapped;
}

export interface ObserverSlotTeamSample {
  teamSide?: TeamSide | string | null;
  rawSlot?: unknown;
}

/**
 * Detects whether a GSI `allplayers` snapshot uses 0-indexed observer slots (`0..4` for keys 1–5
 * and `5..9` for keys 6–0, as emitted by CS2 demos & GOTV) rather than CS:GO's legacy 1-indexed
 * scheme (`1..5` for keys 1–5 and `6..9, 0` for keys 6–0).
 */
export function detectZeroIndexedObserverSlots(
  samples: ObserverSlotTeamSample[],
  gameSource: GsiGameSource = 'UNKNOWN',
): boolean {
  const validEntries: Array<{ team: TeamSide | null; slot: number }> = [];
  for (const s of samples) {
    if (s.rawSlot === undefined || s.rawSlot === null || s.rawSlot === '') continue;
    const parsed = Math.trunc(parseGsiNumber(s.rawSlot, Number.NaN));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) continue;
    const team: TeamSide | null = s.teamSide === 'CT' || s.teamSide === 'T' ? s.teamSide : null;
    validEntries.push({ team, slot: parsed });
  }
  if (validEntries.length === 0) return false;

  const allSlots = validEntries.map((e) => e.slot);
  if (allSlots.includes(10)) return false;

  const ctSlots = validEntries.filter((e) => e.team === 'CT').map((e) => e.slot);
  const tSlots = validEntries.filter((e) => e.team === 'T').map((e) => e.slot);
  const teamBuckets = [ctSlots, tSlots].filter((arr) => arr.length > 0);

  // Definitive 1-indexed (CS:GO legacy) counter-evidence:
  // `0` paired on the same team with `6..9` (0 means key 0 / slot 10)
  // OR `5` paired on the same team with `1..4` (5 means key 5 / slot 5)
  for (const slots of teamBuckets) {
    const hasZero = slots.includes(0);
    const hasOneToFour = slots.some((s) => s >= 1 && s <= 4);
    const hasFive = slots.includes(5);
    const hasSixToNine = slots.some((s) => s >= 6 && s <= 9);
    if (hasZero && hasSixToNine && !hasOneToFour) return false;
    if (hasFive && hasOneToFour && !hasSixToNine) return false;
  }

  // Definitive 0-indexed (CS2 Source 2) evidence:
  // `0` paired on the same team with `1..4` (and not `5..9`)
  // OR `5` paired on the same team with `6..9` (and not `0..4`)
  for (const slots of teamBuckets) {
    const hasZero = slots.includes(0);
    const hasOneToFour = slots.some((s) => s >= 1 && s <= 4);
    const hasFive = slots.includes(5);
    const hasSixToNine = slots.some((s) => s >= 6 && s <= 9);
    if (hasZero && hasOneToFour && !hasFive && !hasSixToNine) return true;
    if (hasFive && hasSixToNine && !hasZero && !hasOneToFour) return true;
  }

  // Team-partition check: one team is strictly within 0..4 and the other strictly within 5..9
  if (teamBuckets.length === 2) {
    const [a, b] = teamBuckets;
    const isRange04 = (arr: number[]) => arr.every((s) => s >= 0 && s <= 4);
    const isRange59 = (arr: number[]) => arr.every((s) => s >= 5 && s <= 9);
    if ((isRange04(a) && isRange59(b)) || (isRange59(a) && isRange04(b))) {
      return true;
    }
  }

  // Single-team / partial CS2 payload with slot 0 and no slots > 4
  if (gameSource === 'CS2' && allSlots.includes(0) && allSlots.every((s) => s >= 0 && s <= 4)) {
    return true;
  }

  return false;
}

/**
 * Resolves a raw GSI `observer_slot` into canonical 1..10 keyboard slot numbering
 * (1..5 = left team keys '1'..'5', 6..9 = keys '6'..'9', 10 = key '0').
 */
export function resolveCanonicalObserverSlot(
  rawSlot: unknown,
  isZeroIndexed: boolean,
  fallbackSlot = 1,
): number {
  const parsed = Math.trunc(parseGsiNumber(rawSlot, Number.NaN));
  if (isZeroIndexed && Number.isFinite(parsed) && parsed >= 0 && parsed <= 9) {
    return parsed + 1;
  }
  return normalizeObserverSlot(rawSlot, fallbackSlot);
}

/**
 * Infers which side ('CT' or 'T') occupies the left scoreboard slots (canonical 1..5,
 * keyboard keys 1–5) vs right scoreboard slots (canonical 6..10, keyboard keys 6–0)
 * in the live CS2/CS:GO demo or GOTV feed.
 */
export function inferLeftSideFromObserverSlots(input: {
  rawAllPlayers?: RawCs2GsiPayload['allplayers'];
  livePlayers?: Array<Pick<LivePlayerState, 'teamSide'> & { observerSlot?: number; rawObserverSlot?: number }>;
  gameSource?: GsiGameSource;
}): TeamSide | null {
  const entries: Array<{ team: TeamSide; canonicalSlot: number }> = [];

  if (input.rawAllPlayers && Object.keys(input.rawAllPlayers).length > 0) {
    const rawList = Object.values(input.rawAllPlayers).filter(
      (p): p is NonNullable<typeof p> => Boolean(p && (p.team === 'CT' || p.team === 'T')),
    );
    const isZeroIndexed = detectZeroIndexedObserverSlots(
      rawList.map((p) => ({ teamSide: p.team, rawSlot: p.observer_slot })),
      input.gameSource ?? 'UNKNOWN',
    );
    for (const p of rawList) {
      if (p.observer_slot === undefined || p.observer_slot === null) continue;
      const parsed = Math.trunc(parseGsiNumber(p.observer_slot, Number.NaN));
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) continue;
      const canonicalSlot = resolveCanonicalObserverSlot(parsed, isZeroIndexed, 1);
      entries.push({ team: p.team as TeamSide, canonicalSlot });
    }
  } else if (Array.isArray(input.livePlayers) && input.livePlayers.length > 0) {
    const validLive = input.livePlayers.filter(
      (p) => (p.teamSide === 'CT' || p.teamSide === 'T') && (typeof p.observerSlot === 'number' || typeof p.rawObserverSlot === 'number'),
    );
    const isZeroIndexed = detectZeroIndexedObserverSlots(
      validLive.map((p) => ({
        teamSide: p.teamSide,
        rawSlot: typeof p.rawObserverSlot === 'number' ? p.rawObserverSlot : p.observerSlot,
      })),
      input.gameSource ?? 'UNKNOWN',
    );
    for (const p of validLive) {
      const hasRaw = typeof p.rawObserverSlot === 'number' && Number.isFinite(p.rawObserverSlot);
      const hasObs = typeof p.observerSlot === 'number' && Number.isFinite(p.observerSlot);
      const canonicalSlot =
        isZeroIndexed && hasRaw
          ? resolveCanonicalObserverSlot(p.rawObserverSlot, true, hasObs ? p.observerSlot : 1)
          : normalizeObserverSlot(hasObs ? p.observerSlot : p.rawObserverSlot);
      entries.push({ team: p.teamSide, canonicalSlot });
    }
  }

  if (entries.length === 0) return null;

  let ctLeftVotes = 0;
  let tLeftVotes = 0;
  for (const e of entries) {
    if (e.canonicalSlot >= 1 && e.canonicalSlot <= 5) {
      if (e.team === 'CT') ctLeftVotes += 1;
      else tLeftVotes += 1;
    } else if (e.canonicalSlot >= 6 && e.canonicalSlot <= 10) {
      if (e.team === 'T') ctLeftVotes += 1;
      else tLeftVotes += 1;
    }
  }

  if (ctLeftVotes === tLeftVotes) return null;
  return ctLeftVotes > tLeftVotes ? 'CT' : 'T';
}

export function isValidGsiPayload(body: unknown): body is RawCs2GsiPayload {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return false;
  }
  const obj = body as Record<string, unknown>;
  const provider = obj.provider as Record<string, unknown> | undefined;
  if (provider && typeof provider === 'object' && parseGsiNumber(provider.appid, 0) === 730) {
    return true;
  }
  return Boolean(
    obj.provider ||
      obj.map ||
      obj.round ||
      obj.player ||
      obj.allplayers ||
      obj.bomb ||
      obj.phase_countdowns,
  );
}

/**
 * Detects whether an incoming GSI payload originates from CS2 (Source 2) or CS:GO Legacy (Source 1).
 */
export function detectGsiGameVersion(
  raw: RawCs2GsiPayload,
  prevSource: GsiGameSource = 'UNKNOWN',
): GsiGameSource {
  if (raw.gameSource === 'CS2' || raw.gameSource === 'CSGO_LEGACY') {
    return raw.gameSource;
  }

  const providerName = (raw.provider?.name ?? '').toLowerCase();
  if (providerName.includes('counter-strike 2')) {
    return 'CS2';
  }

  const version = parseGsiNumber(raw.provider?.version, 0);
  if (version > 0) {
    // CS:GO Legacy ended at 13879; early CS2 Limited Test builds started at 13900+
    return version < 13900 ? 'CSGO_LEGACY' : 'CS2';
  }

  const playerRecords = [
    ...(raw.allplayers ? Object.values(raw.allplayers) : []),
    ...(raw.player ? [raw.player] : []),
  ];

  for (const p of playerRecords) {
    if (p.weapons) {
      for (const w of Object.values(p.weapons)) {
        const wName = (w.name ?? '').toLowerCase();
        if (
          wName.includes('kukri') ||
          wName.includes('twinblade') ||
          wName.endsWith('_silencer_off')
        ) {
          return 'CS2';
        }
      }
    }
    if (typeof p.state?.helmet === 'number' || typeof p.state?.defusekit === 'number') {
      return 'CSGO_LEGACY';
    }
  }

  // When provider.version is omitted, explicit CS:GO provider name or round.bomb takes precedence
  // over top-level raw.bomb (which CS:GO Legacy also emits when "bomb" "1" is enabled in GSI cfg).
  if (providerName.includes('global offensive')) {
    return 'CSGO_LEGACY';
  }
  if (raw.round?.bomb !== undefined) {
    return 'CSGO_LEGACY';
  }
  if (raw.bomb !== undefined) {
    return 'CS2';
  }

  if (prevSource !== 'UNKNOWN') {
    return prevSource;
  }

  if (
    raw.provider?.appid === 730 ||
    raw.provider ||
    raw.map ||
    raw.round ||
    raw.allplayers ||
    raw.player ||
    raw.phase_countdowns
  ) {
    return 'CS2';
  }

  return 'UNKNOWN';
}

export type HlaeTargetGameSetting = 'AUTO' | 'CS2' | 'CSGO_LEGACY';

/**
 * Infers whether the connected game console is CS2 (Source 2) or CS:GO Legacy (Source 1)
 * from NetCon console output lines (banner, HLAE hook DLL messages, or command responses).
 */
export function inferGameSourceFromNetconLine(line: string): GsiGameSource {
  const clean = (line || '').trim();
  if (!clean) return 'UNKNOWN';
  if (
    /afxhooksource2|counter-strike\s*2\b|mirv_replace_name\s+(?:byxuid|byuserid)\b/i.test(clean)
  ) {
    return 'CS2';
  }
  if (
    /counter-strike:\s*global offensive|cs:go\s+netcon|afxhooksource\.dll|mirv_replace_name\s+filter\b|unknown command[:\s"]*(?:mirv_colors|spec_autodirector|spec_player_by_accountid)\b/i.test(
      clean,
    )
  ) {
    return 'CSGO_LEGACY';
  }
  return 'UNKNOWN';
}

/**
 * Resolves the active HLAE game target ('CS2' or 'CSGO_LEGACY') from explicit override,
 * live detected game source, or bridge target game, defaulting safely to 'CS2'.
 */
export function resolveEffectiveHlaeGame(
  targetGame: HlaeTargetGameSetting = 'AUTO',
  detectedGameSource: GsiGameSource = 'UNKNOWN',
  bridgeTargetGame?: string,
): 'CS2' | 'CSGO_LEGACY' {
  if (targetGame === 'CS2' || targetGame === 'CSGO_LEGACY') {
    return targetGame;
  }
  if (detectedGameSource === 'CS2' || detectedGameSource === 'CSGO_LEGACY') {
    return detectedGameSource;
  }
  if (bridgeTargetGame === 'CS2' || bridgeTargetGame === 'CSGO_LEGACY') {
    return bridgeTargetGame;
  }
  return 'CS2';
}

export type Cs2BuildVersion =
  | 'CS2_LATEST'
  | 'CS2_1_42_0_1'
  | 'CS2_1_42_0_0'
  | 'CS2_1_41_8_1'
  | 'CS2_1_41_6_7'
  | 'CS2_1_41_4_1'
  | 'CS2_1_41_2_9'
  | 'CS2_1_40_8_8'
  | 'CS2_2024_MID2025'
  | 'CS2_2023_LAUNCH';

export interface Cs2BuildProfile {
  id: Cs2BuildVersion;
  label: string;
  shortLabel: string;
  steamBetaBranch?: string;
  patchVersion?: string;
  releaseDate?: string;
  recommendedHlaeTag: string;
  supportsToolsMode: boolean;
  supportsTrueViewCvar: boolean;
  supportsCrosshairScreenHeight: boolean;
  supportsCrosshairRecoil: boolean;
  supportsMirvScript: boolean;
  supportsObsInterpCvar: boolean;
  supportsForceDeathnoticesCvar: boolean;
  notes: string;
}

export const CS2_BUILD_PROFILES: ReadonlyArray<Cs2BuildProfile> = [
  {
    id: 'CS2_LATEST',
    label: 'Default Public Version (Dec 17, 2026)',
    shortLabel: 'Default Public',
    steamBetaBranch: 'public',
    releaseDate: 'Dec 17, 2026',
    recommendedHlaeTag: 'v2.193.2',
    supportsToolsMode: true,
    supportsTrueViewCvar: true,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Current Steam public CS2 build. Full support for -tools, TrueView status toggle, mirv_script_load killfeed, and modern crosshair cvars.',
  },
  {
    id: 'CS2_1_42_0_1',
    label: '1.42.0.1 (Steam Beta · Nov 24, 2026)',
    shortLabel: '1.42.0.1',
    steamBetaBranch: '1.42.0.1',
    patchVersion: '1.42.0.1',
    releaseDate: 'Nov 24, 2026',
    recommendedHlaeTag: 'v2.193.2',
    supportsToolsMode: true,
    supportsTrueViewCvar: true,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Steam beta branch 1.42.0.1. Pair with HLAE v2.193.2 (AfxHookSource2 0.42.2) for matching binary hooks and uint32 entity handles.',
  },
  {
    id: 'CS2_1_42_0_0',
    label: '1.42.0.0 (Steam Beta · Nov 20, 2026)',
    shortLabel: '1.42.0.0',
    steamBetaBranch: '1.42.0.0',
    patchVersion: '1.42.0.0',
    releaseDate: 'Nov 20, 2026',
    recommendedHlaeTag: 'v2.193.1',
    supportsToolsMode: true,
    supportsTrueViewCvar: true,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Steam beta branch 1.42.0.0. Pair with HLAE v2.193.1 (AfxHookSource2 0.42.1) for matching entity handle and campath hooks.',
  },
  {
    id: 'CS2_1_41_8_1',
    label: '1.41.8.1 (Steam Beta · 21-Sep-2026)',
    shortLabel: '1.41.8.1',
    steamBetaBranch: '1.41.8.1',
    patchVersion: '1.41.8.1',
    releaseDate: '21-Sep-2026',
    recommendedHlaeTag: 'v2.192.10',
    supportsToolsMode: true,
    supportsTrueViewCvar: true,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Steam beta branch 1.41.8.1 (updated Sep 10 / 21-Sep-2026). Pair with HLAE v2.192.10 (AfxHookSource2 0.41.x series).',
  },
  {
    id: 'CS2_1_41_6_7',
    label: '1.41.6.7 (Steam Beta · 06-Jul-2026)',
    shortLabel: '1.41.6.7',
    steamBetaBranch: '1.41.6.7',
    patchVersion: '1.41.6.7',
    releaseDate: '06-Jul-2026',
    recommendedHlaeTag: 'v2.191.1',
    supportsToolsMode: true,
    supportsTrueViewCvar: true,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Steam beta branch 1.41.6.7 (06-Jul-2026). Pair with HLAE v2.191.1 (AfxHookSource2 0.40.1 series) for July 2026 demos.',
  },
  {
    id: 'CS2_1_41_4_1',
    label: '1.41.4.1 (Steam Beta · 19-Apr-2026)',
    shortLabel: '1.41.4.1',
    steamBetaBranch: '1.41.4.1',
    patchVersion: '1.41.4.1',
    releaseDate: '19-Apr-2026',
    recommendedHlaeTag: 'v2.189.7',
    supportsToolsMode: true,
    supportsTrueViewCvar: true,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Steam beta branch 1.41.4.1 (19-Apr-2026). Official HLAE match is v2.189.7.',
  },
  {
    id: 'CS2_1_41_2_9',
    label: '1.41.2.9 (Steam Beta · 19-Jan-2026)',
    shortLabel: '1.41.2.9',
    steamBetaBranch: '1.41.2.9',
    patchVersion: '1.41.2.9',
    releaseDate: '19-Jan-2026',
    recommendedHlaeTag: 'v2.188.0',
    supportsToolsMode: true,
    supportsTrueViewCvar: true,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Steam beta branch 1.41.2.9 (19-Jan-2026). Official HLAE match is v2.188.0.',
  },
  {
    id: 'CS2_1_40_8_8',
    label: '1.40.8.8 (Steam Beta · 16-Jul-2025)',
    shortLabel: '1.40.8.8',
    steamBetaBranch: '1.40.8.8',
    patchVersion: '1.40.8.8',
    releaseDate: '16-Jul-2025',
    recommendedHlaeTag: 'v2.185.4',
    supportsToolsMode: true,
    supportsTrueViewCvar: false,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Steam beta branch 1.40.8.8 (16-Jul-2025). Official HLAE match is v2.185.4 (backported re-release). Omits cl_trueview_show_status.',
  },
  {
    id: 'CS2_2024_MID2025',
    label: 'CS2 2024–Mid 2025 (Manual Depot · Pre-1.40.8.8)',
    shortLabel: '2024–Mid 2025',
    recommendedHlaeTag: 'v2.172.0',
    supportsToolsMode: true,
    supportsTrueViewCvar: false,
    supportsCrosshairScreenHeight: true,
    supportsCrosshairRecoil: true,
    supportsMirvScript: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      '2024 to mid-2025 CS2 depots (Kilowatt / Armory / Train). Omits cl_trueview_show_status while keeping -tools, mirv_script_load, and Source 2 glow controls.',
  },
  {
    id: 'CS2_2023_LAUNCH',
    label: 'CS2 2023 Launch / Limited Test (Manual Depot)',
    shortLabel: '2023 Launch / LT',
    recommendedHlaeTag: 'v2.159.0',
    supportsToolsMode: false,
    supportsTrueViewCvar: false,
    supportsCrosshairScreenHeight: false,
    supportsCrosshairRecoil: false,
    supportsMirvScript: false,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Early 2023 CS2 depots. Uses core AfxHookSource2 flags without -tools, omits TrueView/2024+ crosshair cvars, and skips mirv_script_load for older HLAE stability.',
  },
];

const CS2_BUILD_ID_SET = new Set<Cs2BuildVersion>(CS2_BUILD_PROFILES.map((p) => p.id));

export function normalizeCs2BuildVersion(raw: unknown): Cs2BuildVersion {
  if (typeof raw === 'string' && CS2_BUILD_ID_SET.has(raw as Cs2BuildVersion)) {
    return raw as Cs2BuildVersion;
  }
  return 'CS2_LATEST';
}

export function getCs2BuildProfile(raw: unknown): Cs2BuildProfile {
  const normalized = normalizeCs2BuildVersion(raw);
  return CS2_BUILD_PROFILES.find((p) => p.id === normalized) ?? CS2_BUILD_PROFILES[0];
}

export function inferCs2BuildFromPatchVersion(patchVersion?: string | null): Cs2BuildVersion | null {
  const clean = (patchVersion ?? '').trim();
  if (!clean) return null;
  const exact = CS2_BUILD_PROFILES.find((p) => p.patchVersion === clean);
  if (exact) return exact.id;
  const parts = clean.split('.').map((n) => parseInt(n, 10));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [major, minor, patch, build = 0] = parts;
  if (major !== 1) return null;
  if (minor < 40) return 'CS2_2023_LAUNCH';
  if (minor === 40) {
    if (patch < 8 || (patch === 8 && build < 8)) return 'CS2_2024_MID2025';
    if (patch === 8 && build === 8) return 'CS2_1_40_8_8';
    return 'CS2_1_40_8_8';
  }
  if (minor === 41) {
    if (patch <= 2) return 'CS2_1_41_2_9';
    if (patch <= 4) return 'CS2_1_41_4_1';
    if (patch <= 6) return 'CS2_1_41_6_7';
    return 'CS2_1_41_8_1';
  }
  if (minor === 42) {
    if (patch === 0 && build === 0) return 'CS2_1_42_0_0';
    return 'CS2_1_42_0_1';
  }
  return 'CS2_LATEST';
}

export type CsgoBuildVersion =
  | 'CSGO_2023_LEGACY'
  | 'CSGO_STEAM_BRANCH'
  | 'CSGO_2018_PANORAMA'
  | 'CSGO_2017_SCALEFORM'
  | 'CSGO_2015_CLASSIC'
  | 'CSGO_DEMO_VIEWER';

export interface CsgoBuildProfile {
  id: CsgoBuildVersion;
  label: string;
  shortLabel: string;
  steamBetaBranch?: string;
  releaseDate?: string;
  recommendedHlaeTag: string;
  supportsCustomLoader: boolean;
  supportsCrosshairCode: boolean;
  supportsObsInterpCvar: boolean;
  supportsForceDeathnoticesCvar: boolean;
  notes: string;
}

export const CSGO_BUILD_PROFILES: ReadonlyArray<CsgoBuildProfile> = [
  {
    id: 'CSGO_2023_LEGACY',
    label: 'csgo_legacy · Legacy Version of CS:GO (Oct 13, 2023)',
    shortLabel: 'csgo_legacy (2023)',
    steamBetaBranch: 'csgo_legacy',
    releaseDate: 'Oct 13, 2023',
    recommendedHlaeTag: 'v2.155.1',
    supportsCustomLoader: true,
    supportsCrosshairCode: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Final Steam csgo_legacy depot. Supports -customLoader, apply_crosshair_code, cl_obs_interp_enable, and cl_drawhud_force_deathnotices.',
  },
  {
    id: 'CSGO_STEAM_BRANCH',
    label: 'csgo · Counter-Strike: Global Offensive (Aug 15, 2025)',
    shortLabel: 'csgo (Steam Branch)',
    steamBetaBranch: 'csgo',
    releaseDate: 'Aug 15, 2025',
    recommendedHlaeTag: 'v2.185.4',
    supportsCustomLoader: true,
    supportsCrosshairCode: true,
    supportsObsInterpCvar: true,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Steam beta branch "csgo" (updated Aug 15, 2025). Uses full Panorama Source 1 launch flags and pairs cleanly with dual-era HLAE v2.185.4 or v2.155.1.',
  },
  {
    id: 'CSGO_2018_PANORAMA',
    label: 'CS:GO 2018–2021 (Manual Depot · Panorama Era)',
    shortLabel: '2018–2021 Panorama',
    recommendedHlaeTag: 'v2.137.2',
    supportsCustomLoader: false,
    supportsCrosshairCode: false,
    supportsObsInterpCvar: false,
    supportsForceDeathnoticesCvar: true,
    notes:
      'Early/mid Panorama depots (2018–2021). Uses -csgoLauncher for AfxHookSource compatibility and omits 2020+ crosshair share codes.',
  },
  {
    id: 'CSGO_2017_SCALEFORM',
    label: 'CS:GO 2017 Build (Manual Depot · Scaleform UI)',
    shortLabel: '2017 Scaleform',
    recommendedHlaeTag: 'v2.45.2',
    supportsCustomLoader: false,
    supportsCrosshairCode: false,
    supportsObsInterpCvar: false,
    supportsForceDeathnoticesCvar: false,
    notes:
      'Scaleform 2017 depot. Uses classic -csgoLauncher (required for HLAE v2.45.2) and omits post-2017 cvars (apply_crosshair_code, cl_obs_interp_enable, cl_drawhud_force_deathnotices).',
  },
  {
    id: 'CSGO_2015_CLASSIC',
    label: 'CS:GO 2015–2016 (Manual Depot · Classic Scaleform)',
    shortLabel: '2015–2016 Classic',
    recommendedHlaeTag: 'v2.45.2',
    supportsCustomLoader: false,
    supportsCrosshairCode: false,
    supportsObsInterpCvar: false,
    supportsForceDeathnoticesCvar: false,
    notes:
      'Classic 2015–2016 Scaleform depot. Uses -csgoLauncher and sticks to core Source 1 observer cvars (cl_drawhud, cl_draw_only_deathnotices, viewmodel_*, fps_max).',
  },
  {
    id: 'CSGO_DEMO_VIEWER',
    label: 'demo_viewer · Pre-2013/1/9 Demos (Steam Beta)',
    shortLabel: 'demo_viewer (pre-2013)',
    steamBetaBranch: 'demo_viewer',
    releaseDate: 'Jan 1, 1970',
    recommendedHlaeTag: 'v2.45.2',
    supportsCustomLoader: false,
    supportsCrosshairCode: false,
    supportsObsInterpCvar: false,
    supportsForceDeathnoticesCvar: false,
    notes:
      'Steam beta branch demo_viewer for CS:GO demos recorded before 2013/1/9. Uses classic -csgoLauncher and omits all modern observer/crosshair cvars.',
  },
];

export interface CuratedHlaeReleasePreset {
  tagName: string;
  eraLabel: string;
  note: string;
  recommendedFor: 'CS2' | Cs2BuildVersion | CsgoBuildVersion;
}

export const CURATED_HLAE_RELEASES: ReadonlyArray<CuratedHlaeReleasePreset> = [
  {
    tagName: 'v2.193.2',
    eraLabel: 'CS2 1.42.0.1 / Public',
    note: 'AfxHookSource2 0.42.2 for CS2 1.42.0.1 and Default Public',
    recommendedFor: 'CS2_1_42_0_1',
  },
  {
    tagName: 'v2.193.1',
    eraLabel: 'CS2 1.42.0.0',
    note: 'AfxHookSource2 0.42.1 for Steam beta 1.42.0.0',
    recommendedFor: 'CS2_1_42_0_0',
  },
  {
    tagName: 'v2.192.10',
    eraLabel: 'CS2 1.41.8.1',
    note: 'AfxHookSource2 0.41.x for Steam beta 1.41.8.1 (Sep 2026)',
    recommendedFor: 'CS2_1_41_8_1',
  },
  {
    tagName: 'v2.191.1',
    eraLabel: 'CS2 1.41.6.7',
    note: 'AfxHookSource2 0.40.1 for Steam beta 1.41.6.7 (Jul 2026)',
    recommendedFor: 'CS2_1_41_6_7',
  },
  {
    tagName: 'v2.189.7',
    eraLabel: 'CS2 1.41.4.1',
    note: 'Official HLAE match for Steam beta 1.41.4.1 (Apr 2026)',
    recommendedFor: 'CS2_1_41_4_1',
  },
  {
    tagName: 'v2.188.0',
    eraLabel: 'CS2 1.41.2.9',
    note: 'Official HLAE match for Steam beta 1.41.2.9 (Jan 2026)',
    recommendedFor: 'CS2_1_41_2_9',
  },
  {
    tagName: 'v2.185.4',
    eraLabel: 'CS2 1.40.8.8 / csgo',
    note: 'Official backport for CS2 1.40.8.8 (Jul 2025) & CS:GO dual era',
    recommendedFor: 'CS2_1_40_8_8',
  },
  {
    tagName: 'v2.172.0',
    eraLabel: 'CS2 2024–Mid 2025',
    note: 'AfxHookSource2 tuned for 2024 Kilowatt / Armory / Train depots',
    recommendedFor: 'CS2_2024_MID2025',
  },
  {
    tagName: 'v2.159.0',
    eraLabel: 'CS2 2023 Launch / LT',
    note: 'Early AfxHookSource2 era build for 2023 CS2 depots',
    recommendedFor: 'CS2_2023_LAUNCH',
  },
  {
    tagName: 'v2.155.1',
    eraLabel: 'csgo_legacy (2023)',
    note: 'Last major era tailored for csgo_legacy',
    recommendedFor: 'CSGO_2023_LEGACY',
  },
  {
    tagName: 'v2.137.2',
    eraLabel: 'CS:GO 2022 Panorama',
    note: 'Reliable AfxHookSource for late Panorama demos',
    recommendedFor: 'CSGO_2018_PANORAMA',
  },
  {
    tagName: 'v2.91.0',
    eraLabel: 'CS:GO 2018–2020',
    note: 'Classic Panorama era build with -csgoLauncher',
    recommendedFor: 'CSGO_2018_PANORAMA',
  },
  {
    tagName: 'v2.45.2',
    eraLabel: 'CS:GO 2012–2017',
    note: 'Scaleform & demo_viewer HLAE build for 2012–2017 CS:GO depots',
    recommendedFor: 'CSGO_2017_SCALEFORM',
  },
];

const CSGO_BUILD_ID_SET = new Set<CsgoBuildVersion>(CSGO_BUILD_PROFILES.map((p) => p.id));

export function normalizeCsgoBuildVersion(raw: unknown): CsgoBuildVersion {
  if (typeof raw === 'string' && CSGO_BUILD_ID_SET.has(raw as CsgoBuildVersion)) {
    return raw as CsgoBuildVersion;
  }
  return 'CSGO_2023_LEGACY';
}

export function getCsgoBuildProfile(raw: unknown): CsgoBuildProfile {
  const normalized = normalizeCsgoBuildVersion(raw);
  return (
    CSGO_BUILD_PROFILES.find((p) => p.id === normalized) ?? CSGO_BUILD_PROFILES[0]
  );
}

export function buildGsiDebugEntry(
  raw: RawCs2GsiPayload,
  gameSource: GsiGameSource,
  receivedAtMs = Date.now(),
  port?: number,
): GsiDebugLogEntry {
  const playerCount = raw.allplayers
    ? Object.keys(raw.allplayers).length
    : raw.player?.steamid
    ? 1
    : 0;
  const payloadKeys = Object.keys(raw).filter(
    (k) => k !== 'auth' && k !== 'gameSource',
  );
  return {
    id: `gsi-${receivedAtMs}-${Math.random().toString(36).slice(2, 7)}`,
    receivedAtMs,
    gameSource,
    appid: raw.provider?.appid,
    version: raw.provider?.version,
    mapName: raw.map?.name,
    mapPhase: raw.map?.phase,
    roundPhase: raw.round?.phase,
    bombState: raw.bomb?.state ?? raw.round?.bomb,
    playerCount,
    hasActivePlayer: Boolean(raw.player?.steamid),
    payloadKeys,
    ...(port ? { port } : {}),
  };
}

export function formatGsiStatusLabel(
  health: GsiConnectionHealth,
  gameSource: GsiGameSource = 'UNKNOWN',
): string {
  if (health === 'OFFLINE') return 'GSI OFFLINE';
  if (health === 'IDLE') {
    return gameSource === 'CSGO_LEGACY' ? 'CS:GO LEGACY IDLE' : 'CS2 IDLE';
  }
  return gameSource === 'CSGO_LEGACY' ? 'CS:GO LEGACY GSI LIVE' : 'CS2 GSI LIVE';
}

/** Parses a raw CS2 or CS:GO Legacy GSI POST payload into normalized StageX LiveGsiTelemetry */
export function parseRawGsiPayload(
  raw: RawCs2GsiPayload,
  prevTelemetry: LiveGsiTelemetry,
  nowMs = Date.now(),
): LiveGsiTelemetry {
  const gameSource = detectGsiGameVersion(raw, prevTelemetry.gameSource ?? 'UNKNOWN');
  const mapPhase = raw.map?.phase ?? prevTelemetry.map.phase;
  const phaseCountdown = (raw.phase_countdowns?.phase ?? '').trim().toLowerCase();
  const countdownRoundFallback: LiveGsiTelemetry['round']['phase'] | undefined =
    phaseCountdown === 'freezetime' || phaseCountdown === 'live' || phaseCountdown === 'over'
      ? (phaseCountdown as LiveGsiTelemetry['round']['phase'])
      : undefined;
  const roundPhase =
    raw.round?.phase ??
    (mapPhase === 'warmup'
      ? 'live'
      : countdownRoundFallback ?? prevTelemetry.round.phase);

  let bombState: LiveGsiTelemetry['round']['bombState'] = prevTelemetry.round.bombState ?? null;
  let bombPlantedAtMs = prevTelemetry.round.bombPlantedAtMs;

  // Check bomb.state first (CS2), then fall back to round.bomb (CS:GO Legacy), then phase_countdowns.phase
  const rawExplicitBomb = (raw.bomb?.state ?? raw.round?.bomb ?? '').trim().toLowerCase();
  let incomingBomb = rawExplicitBomb;
  if (!incomingBomb || incomingBomb === 'planted') {
    if (phaseCountdown === 'defuse') {
      incomingBomb = 'defusing';
    } else if (!incomingBomb && phaseCountdown === 'bomb') {
      incomingBomb = 'planted';
    }
  }

  const nextMapName = raw.map?.name ?? prevTelemetry.map.name;
  const isMapChanged = Boolean(raw.map?.name && prevTelemetry.map.name && raw.map.name !== prevTelemetry.map.name);

  const isDefusingIncoming = incomingBomb === 'defusing';
  // CRITICAL: In CS2 GSI, `bomb.countdown` switches from the C4 explosion timer to the
  // 5s/10s defuse timer the instant a CT taps defuse (`bomb.state === 'defusing'`).
  // Never feed a defuse countdown into the C4 detonation timer — track them independently.
  const rawC4CountdownSource = isDefusingIncoming
    ? undefined
    : (incomingBomb === 'planted' ? raw.bomb?.countdown : undefined) ??
      (phaseCountdown === 'bomb' ? raw.phase_countdowns?.phase_ends_in : undefined);
  const parsedC4Countdown =
    rawC4CountdownSource !== undefined &&
    rawC4CountdownSource !== null &&
    String(rawC4CountdownSource).trim() !== ''
      ? Number.parseFloat(String(rawC4CountdownSource))
      : NaN;
  const hasLiveC4Countdown = Number.isFinite(parsedC4Countdown) && parsedC4Countdown >= 0;

  const rawDefuseCountdownSource = isDefusingIncoming
    ? raw.bomb?.countdown ??
      (phaseCountdown === 'defuse' ? raw.phase_countdowns?.phase_ends_in : undefined)
    : undefined;
  const parsedDefuseCountdown =
    rawDefuseCountdownSource !== undefined &&
    rawDefuseCountdownSource !== null &&
    String(rawDefuseCountdownSource).trim() !== ''
      ? Number.parseFloat(String(rawDefuseCountdownSource))
      : NaN;
  const hasLiveDefuseCountdown =
    Number.isFinite(parsedDefuseCountdown) && parsedDefuseCountdown >= 0;

  const isFreshPlant =
    (incomingBomb === 'planted' || incomingBomb === 'defusing') &&
    prevTelemetry.round.bombState !== 'planted' &&
    prevTelemetry.round.bombState !== 'defusing';

  const detectedBombRules = resolveBombTotalSeconds({
    countdownSec: hasLiveC4Countdown ? parsedC4Countdown : null,
    isFreshPlant,
    prevTotalSeconds: prevTelemetry.round.bombTotalSeconds,
    prevLocked: prevTelemetry.round.bombDurationLocked,
    resetForNewMatch: isMapChanged || mapPhase === 'warmup',
  });
  const nextBombTotalSeconds = detectedBombRules.totalSeconds;
  const nextBombDurationLocked = detectedBombRules.locked;

  let bombRemainingSec = prevTelemetry.round.bombRemainingSec ?? null;
  let bombSyncedAtMs = prevTelemetry.round.bombSyncedAtMs ?? null;
  let bombPaused = Boolean(prevTelemetry.round.bombPaused);
  let defuseRemainingSec = prevTelemetry.round.defuseRemainingSec ?? null;
  let defuseSyncedAtMs = prevTelemetry.round.defuseSyncedAtMs ?? null;
  const preservedHostTimescale = clampHostTimescale(prevTelemetry.round.hostTimescale, 1);

  const isGsiPausePhase =
    phaseCountdown === 'paused' ||
    phaseCountdown === 'admin_pause' ||
    phaseCountdown === 'timeout_ct' ||
    phaseCountdown === 'timeout_t';

  const resolvePlantedTimestamp = () => {
    const parsedCountdown = hasLiveC4Countdown ? parsedC4Countdown : nextBombTotalSeconds;
    const elapsedSec = Number.isFinite(parsedCountdown)
      ? Math.max(0, nextBombTotalSeconds - parsedCountdown)
      : 0;
    return nowMs - elapsedSec * 1000;
  };

  const nextCtScore = Math.round(parseGsiNumber(raw.map?.team_ct?.score, prevTelemetry.map.ctScore));
  const nextTScore = Math.round(parseGsiNumber(raw.map?.team_t?.score, prevTelemetry.map.tScore));
  const prevTotalScore = prevTelemetry.map.ctScore + prevTelemetry.map.tScore;
  const isFreshMatchReset =
    nextCtScore === 0 &&
    nextTScore === 0 &&
    !raw.map?.round_wins &&
    (prevTotalScore > 0 ||
      prevTelemetry.map.round > 0 ||
      prevTelemetry.map.phase === 'gameover' ||
      prevTelemetry.map.phase === 'warmup' ||
      isMapChanged);
  const rawIncomingMapRound = Math.round(
    parseGsiNumber(raw.map?.round, isFreshMatchReset ? 0 : prevTelemetry.map.round),
  );
  const incomingMapRound =
    mapPhase === 'warmup'
      ? rawIncomingMapRound
      : resolveCanonicalCompletedRounds(rawIncomingMapRound, nextCtScore, nextTScore);
  const isRoundNumberChanged = incomingMapRound !== prevTelemetry.map.round;

  const shouldClearStaleEndBomb =
    !incomingBomb &&
    roundPhase === 'live' &&
    (prevTelemetry.round.bombState === 'defused' ||
      prevTelemetry.round.bombState === 'exploded');

  if (incomingBomb === 'planting') {
    bombState = 'planting';
    bombPlantedAtMs = null;
    bombRemainingSec = null;
    bombSyncedAtMs = null;
    defuseRemainingSec = null;
    defuseSyncedAtMs = null;
    bombPaused = false;
  } else if (incomingBomb === 'planted') {
    if (
      (prevTelemetry.round.bombState !== 'planted' &&
        prevTelemetry.round.bombState !== 'defusing') ||
      bombPlantedAtMs === null
    ) {
      bombPlantedAtMs = resolvePlantedTimestamp();
    }
    bombState = 'planted';
    defuseRemainingSec = null;
    defuseSyncedAtMs = null;
  } else if (incomingBomb === 'defusing') {
    if (bombPlantedAtMs === null) {
      bombPlantedAtMs = resolvePlantedTimestamp();
    }
    if (prevTelemetry.round.bombState !== 'defusing') {
      // Fresh defuse tap: reset defuse anchor so each tap starts cleanly
      defuseRemainingSec = null;
      defuseSyncedAtMs = null;
    }
    bombState = 'defusing';
  } else if (incomingBomb === 'exploded' || incomingBomb === 'defused') {
    bombState = incomingBomb;
    bombPlantedAtMs = null;
    bombRemainingSec = null;
    bombSyncedAtMs = null;
    defuseRemainingSec = null;
    defuseSyncedAtMs = null;
    bombPaused = false;
  } else if (
    incomingBomb === 'carried' ||
    incomingBomb === 'dropped' ||
    roundPhase === 'freezetime' ||
    mapPhase === 'warmup' ||
    isMapChanged ||
    isFreshMatchReset ||
    (isRoundNumberChanged && roundPhase !== 'over') ||
    shouldClearStaleEndBomb
  ) {
    bombState = null;
    bombPlantedAtMs = null;
    bombRemainingSec = null;
    bombSyncedAtMs = null;
    defuseRemainingSec = null;
    defuseSyncedAtMs = null;
    bombPaused = false;
  }

  const parsedPhaseEnds =
    raw.phase_countdowns?.phase_ends_in !== undefined
      ? Math.max(0, Number.parseFloat(raw.phase_countdowns.phase_ends_in))
      : prevTelemetry.round.phaseEndsInSec;

  if (bombState === 'planted') {
    if (hasLiveC4Countdown) {
      if (
        bombRemainingSec === null ||
        bombSyncedAtMs === null ||
        Math.abs(parsedC4Countdown - bombRemainingSec) >= 0.04
      ) {
        bombRemainingSec = parsedC4Countdown;
        bombSyncedAtMs = nowMs;
        bombPaused = isGsiPausePhase;
        bombPlantedAtMs = nowMs - Math.max(0, nextBombTotalSeconds - parsedC4Countdown) * 1000;
      } else {
        const pauseThresholdMs = Math.max(550, Math.round(550 / Math.min(1, preservedHostTimescale)));
        bombPaused = isGsiPausePhase || nowMs - bombSyncedAtMs >= pauseThresholdMs;
      }
    } else if (isGsiPausePhase) {
      bombPaused = true;
    }
  } else if (bombState === 'defusing') {
    // Keep bombRemainingSec / bombSyncedAtMs / bombPlantedAtMs completely untouched while defusing!
    // Track the independent defuse timer and use its movement to keep pause detection accurate.
    if (hasLiveDefuseCountdown) {
      if (
        defuseRemainingSec === null ||
        defuseSyncedAtMs === null ||
        Math.abs(parsedDefuseCountdown - defuseRemainingSec) >= 0.04
      ) {
        defuseRemainingSec = parsedDefuseCountdown;
        defuseSyncedAtMs = nowMs;
        bombPaused = isGsiPausePhase;
      } else {
        const pauseThresholdMs = Math.max(550, Math.round(550 / Math.min(1, preservedHostTimescale)));
        bombPaused = isGsiPausePhase || nowMs - defuseSyncedAtMs >= pauseThresholdMs;
      }
    } else if (isGsiPausePhase) {
      bombPaused = true;
    } else if (
      phaseCountdown === 'defuse' &&
      raw.phase_countdowns?.phase_ends_in !== undefined &&
      Math.abs(parsedPhaseEnds - prevTelemetry.round.phaseEndsInSec) >= 0.04
    ) {
      // CS:GO defuse phase advances live; clear stale pause state while keeping C4 anchor intact
      bombPaused = false;
    }
  }

  const shouldClearRoundStats =
    roundPhase === 'freezetime' ||
    mapPhase === 'warmup' ||
    isMapChanged ||
    isFreshMatchReset ||
    isRoundNumberChanged;

  const prevPlayersMap = new Map(prevTelemetry.players.map((p) => [p.steamId64, p]));
  const rawAllPlayerEntries = raw.allplayers ? Object.entries(raw.allplayers) : [];
  // Exclude GOTV observers, coaches, and unassigned spectators so they never get forced onto CT
  // and displace real players during match-start connect/spawn transitions.
  const allPlayerEntries = rawAllPlayerEntries.filter(([steamId64, p]) => {
    if (!p) return false;
    if (p.team === 'CT' || p.team === 'T') return true;
    return !p.team && prevPlayersMap.has(steamId64);
  });
  const isZeroIndexedSlots = detectZeroIndexedObserverSlots(
    allPlayerEntries.map(([, p]) => ({ teamSide: p.team, rawSlot: p.observer_slot })),
    gameSource,
  );
  let ctFallbackSlot = 1;
  let tFallbackSlot = 6;

  const mapRawPlayer = (
    steamId64: string,
    p: NonNullable<RawCs2GsiPayload['player']>,
    idx: number,
  ): LivePlayerState => {
    const prevP = prevPlayersMap.get(steamId64);
    const teamSide: TeamSide = p.team ?? prevP?.teamSide ?? 'CT';
    const fallbackSlot =
      prevP?.observerSlot ??
      (p.team === 'CT'
        ? ctFallbackSlot++
        : p.team === 'T'
        ? tFallbackSlot++
        : idx + 1);
    const weaponEntries = p.weapons ? Object.values(p.weapons) : [];
    const activeWepObj =
      weaponEntries.find((w) => w.state === 'active') ??
      weaponEntries.find((w) => w.state === 'reloading') ??
      weaponEntries[0];
    const utility: LivePlayerState['utility'] = [];
    let hasBomb = false;

    for (const w of weaponEntries) {
      const wName = (w.name ?? '').toLowerCase();
      if (wName.includes('flashbang')) utility.push('flash');
      else if (wName.includes('smokegrenade')) utility.push('smoke');
      else if (wName.includes('hegrenade')) utility.push('he');
      else if (wName.includes('molotov')) utility.push('molotov');
      else if (wName.includes('incgrenade') || wName.includes('incendiary')) utility.push('incgrenade');
      else if (wName.includes('decoy')) utility.push('decoy');
      else if (wName === 'weapon_c4') hasBomb = true;
    }

    const hp = Math.max(0, Math.round(parseGsiNumber(p.state?.health, prevP?.hp ?? 100)));
    const armor = Math.max(0, Math.round(parseGsiNumber(p.state?.armor, prevP?.armor ?? 0)));
    const helmet = parseGsiBoolean(p.state?.helmet, prevP?.helmet ?? false);
    const hasDefuseKit = parseGsiBoolean(
      p.state?.defusekit,
      p.state?.defusekit === undefined ? prevP?.hasDefuseKit ?? false : false,
    );
    const hasIncomingState = p.state !== undefined && p.state !== null;
    const rawFlashed = hasIncomingState
      ? parseGsiNumber(p.state?.flashed, 0)
      : prevP?.flashed ?? 0;
    const flashed =
      hp <= 0 || roundPhase === 'freezetime'
        ? 0
        : Math.max(0, Math.min(255, Math.round(rawFlashed)));
    const rawBurning = hasIncomingState
      ? parseGsiNumber(p.state?.burning, 0)
      : prevP?.burning ?? 0;
    const burning =
      hp <= 0 || roundPhase === 'freezetime'
        ? 0
        : Math.max(0, Math.min(255, Math.round(rawBurning)));
    const rawSmoked = hasIncomingState
      ? parseGsiNumber(p.state?.smoked, 0)
      : prevP?.smoked ?? 0;
    const smoked =
      hp <= 0 || roundPhase === 'freezetime'
        ? 0
        : Math.max(0, Math.min(255, Math.round(rawSmoked)));
    const kills = Math.max(0, Math.round(parseGsiNumber(p.match_stats?.kills, prevP?.kills ?? 0)));
    const deaths = Math.max(0, Math.round(parseGsiNumber(p.match_stats?.deaths, prevP?.deaths ?? 0)));
    const assists = Math.max(0, Math.round(parseGsiNumber(p.match_stats?.assists, prevP?.assists ?? 0)));
    const mvps = Math.max(0, Math.round(parseGsiNumber(p.match_stats?.mvps, prevP?.mvps ?? 0)));
    const forceClearRoundKills =
      roundPhase === 'freezetime' || mapPhase === 'warmup' || isMapChanged;
    const roundKills = forceClearRoundKills
      ? 0
      : p.state?.round_kills !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(p.state.round_kills, 0)))
      : shouldClearRoundStats
      ? 0
      : prevP?.roundKills;
    const roundKillHs = forceClearRoundKills
      ? 0
      : p.state?.round_killhs !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(p.state.round_killhs, 0)))
      : shouldClearRoundStats
      ? 0
      : prevP?.roundKillHs;
    const completedOrCurrentRounds = Math.max(
      1,
      nextCtScore + nextTScore,
    );
    const totalMatchDamage = Math.max(
      0,
      Math.round(
        parseGsiNumber(
          p.match_stats?.damage,
          prevP?.damage ?? Math.round((prevP?.adr ?? 0) * completedOrCurrentRounds),
        ),
      ),
    );
    const equipValue = Math.max(
      0,
      Math.round(parseGsiNumber(p.state?.equip_value, prevP?.equipValue ?? 0)),
    );
    const computedAdr =
      p.match_stats?.damage !== undefined
        ? Number((totalMatchDamage / completedOrCurrentRounds).toFixed(1))
        : Number((prevP?.adr ?? 0).toFixed(1));
    const observerSlot = resolveCanonicalObserverSlot(
      p.observer_slot,
      isZeroIndexedSlots,
      fallbackSlot,
    );
    const parsedRawSlot =
      p.observer_slot !== undefined
        ? Math.trunc(parseGsiNumber(p.observer_slot, Number.NaN))
        : prevP?.rawObserverSlot;
    const rawObserverSlot = Number.isFinite(parsedRawSlot) ? parsedRawSlot : undefined;
    const roundDamage =
      p.state?.round_totaldmg !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.state.round_totaldmg, 0)))
        : shouldClearRoundStats
        ? 0
        : prevP?.roundDamage;
    const position = parseGsiVec3(p.position) ?? prevP?.position;
    const forward = parseGsiVec3(p.forward) ?? prevP?.forward;

    return {
      steamId64,
      name: p.name ?? prevP?.name ?? `Player ${idx + 1}`,
      teamSide,
      hp,
      armor,
      helmet,
      money: Math.max(0, Math.round(parseGsiNumber(p.state?.money, prevP?.money ?? 800))),
      kills,
      deaths,
      assists,
      mvps,
      adr: computedAdr,
      hsPercent: prevP?.hsPercent ?? 0,
      activeWeapon: activeWepObj?.name ?? prevP?.activeWeapon ?? 'weapon_knife',
      weapons: weaponEntries.map((w) => w.name ?? '').filter(Boolean),
      utility,
      hasDefuseKit,
      hasBomb,
      ammoClip: Math.max(0, Math.round(parseGsiNumber(activeWepObj?.ammo_clip, prevP?.ammoClip ?? 0))),
      ammoReserve: Math.max(0, Math.round(parseGsiNumber(activeWepObj?.ammo_reserve, prevP?.ammoReserve ?? 0))),
      isAlive: hp > 0,
      observerSlot,
      ...(rawObserverSlot !== undefined ? { rawObserverSlot } : {}),
      flashed,
      burning,
      smoked,
      damage: totalMatchDamage,
      ...(roundDamage !== undefined ? { roundDamage } : {}),
      ...(roundKills !== undefined ? { roundKills } : {}),
      ...(roundKillHs !== undefined ? { roundKillHs } : {}),
      equipValue,
      ...(position ? { position } : {}),
      ...(forward ? { forward } : {}),
    };
  };

  let parsedPlayers: LivePlayerState[];

  if (allPlayerEntries.length > 0) {
    parsedPlayers = allPlayerEntries
      .map(([steamId64, p], idx) => mapRawPlayer(steamId64, p, idx))
      .sort((a, b) => a.observerSlot - b.observerSlot);
  } else if (raw.player?.steamid && (raw.player.team === 'CT' || raw.player.team === 'T')) {
    // Support non-GOTV / single-player CS2 or CS:GO sessions where only `player` is emitted
    const singlePlayer = mapRawPlayer(raw.player.steamid, raw.player, 0);
    const mergedMap = new Map(prevTelemetry.players.map((p) => [p.steamId64, p]));
    mergedMap.set(singlePlayer.steamId64, singlePlayer);
    parsedPlayers = Array.from(mergedMap.values()).sort((a, b) => a.observerSlot - b.observerSlot);
  } else {
    parsedPlayers = prevTelemetry.players;
  }

  const hasAllPlayersSnapshot = allPlayerEntries.length > 0;
  let nextFocusedSteamId64: string | null = hasAllPlayersSnapshot
    ? null
    : prevTelemetry.focusedSteamId64;

  const isExplicitFreeCamSlot = raw.player?.observer_slot === -1;
  if (raw.player?.steamid && !isExplicitFreeCamSlot) {
    if (hasAllPlayersSnapshot) {
      const matchedById = parsedPlayers.find((p) => p.steamId64 === raw.player!.steamid);
      nextFocusedSteamId64 = matchedById ? matchedById.steamId64 : null;
    } else {
      nextFocusedSteamId64 = raw.player.steamid;
    }
  } else if (
    !raw.player?.steamid &&
    raw.player?.observer_slot !== undefined &&
    !isExplicitFreeCamSlot
  ) {
    const targetSlot = resolveCanonicalObserverSlot(
      raw.player.observer_slot,
      isZeroIndexedSlots,
      -1,
    );
    const matchedBySlot =
      targetSlot >= 0
        ? parsedPlayers.find(
            (p) =>
              p.observerSlot === targetSlot ||
              (raw.player?.observer_slot !== undefined &&
                p.rawObserverSlot === raw.player.observer_slot),
          )
        : undefined;
    nextFocusedSteamId64 = matchedBySlot ? matchedBySlot.steamId64 : hasAllPlayersSnapshot ? null : prevTelemetry.focusedSteamId64;
  }

  // Forward active spectated player's own health, position & forward vectors when present
  if (raw.player && nextFocusedSteamId64) {
    const activePos = parseGsiVec3(raw.player.position);
    const activeForward = parseGsiVec3(raw.player.forward);
    const activeHealthRaw = raw.player.state?.health;
    const hasActiveHealth =
      typeof activeHealthRaw === 'number' && Number.isFinite(activeHealthRaw);
    const activeHp = hasActiveHealth ? Math.max(0, Math.round(activeHealthRaw)) : undefined;
    if (activePos || activeForward || activeHp !== undefined) {
      parsedPlayers = parsedPlayers.map((p) =>
        p.steamId64 === nextFocusedSteamId64
          ? {
              ...p,
              ...(activePos ? { position: activePos } : {}),
              ...(activeForward ? { forward: activeForward } : {}),
              ...(activeHp !== undefined ? { hp: activeHp, isAlive: activeHp > 0 } : {}),
            }
          : p,
      );
    }
  }

  const ctTimeoutsRemaining =
    raw.map?.team_ct?.timeouts_remaining !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(raw.map.team_ct.timeouts_remaining, 4)))
      : prevTelemetry.map.ctTimeoutsRemaining;
  const tTimeoutsRemaining =
    raw.map?.team_t?.timeouts_remaining !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(raw.map.team_t.timeouts_remaining, 4)))
      : prevTelemetry.map.tTimeoutsRemaining;
  const ctConsecutiveRoundLosses =
    raw.map?.team_ct?.consecutive_round_losses !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(raw.map.team_ct.consecutive_round_losses, 0)))
      : prevTelemetry.map.ctConsecutiveRoundLosses;
  const tConsecutiveRoundLosses =
    raw.map?.team_t?.consecutive_round_losses !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(raw.map.team_t.consecutive_round_losses, 0)))
      : prevTelemetry.map.tConsecutiveRoundLosses;

  const parsedBombPos = parseGsiVec3(raw.bomb?.position);
  const bombOwnerKey = (raw.bomb?.player ?? prevTelemetry.round.bombPlayer ?? '').trim();
  const findPlayerPos = (list: LivePlayerState[]): WorldVec3 | undefined => {
    if (bombOwnerKey) {
      const byOwner = list.find(
        (p) =>
          p.steamId64 === bombOwnerKey ||
          p.name.toLowerCase() === bombOwnerKey.toLowerCase(),
      );
      if (byOwner?.position) return byOwner.position;
    }
    const carrier = list.find((p) => p.teamSide === 'T' && p.hasBomb && p.position);
    if (carrier?.position) return carrier.position;
    return list.find((p) => p.teamSide === 'T' && p.isAlive && p.position)?.position;
  };
  const fallbackPlanterOrTPos =
    findPlayerPos(parsedPlayers) ?? findPlayerPos(prevTelemetry.players) ?? null;

  const isRoundTransitionForBomb =
    isMapChanged ||
    isRoundNumberChanged ||
    roundPhase === 'freezetime' ||
    mapPhase === 'warmup';
  const prevRoundBombPos = isRoundTransitionForBomb ? null : prevTelemetry.round.bombPosition;
  const prevRoundBombSite = isRoundTransitionForBomb ? null : prevTelemetry.round.bombSite;

  const nextBombPosition =
    roundPhase === 'freezetime' || incomingBomb === 'carried'
      ? null
      : bombState !== null || incomingBomb === 'dropped'
      ? parsedBombPos ??
        prevRoundBombPos ??
        (bombState === 'planting' || bombState === 'planted' ? fallbackPlanterOrTPos : null)
      : prevRoundBombPos ?? null;

  const rawExplicitSite = raw.bomb?.site?.trim().toUpperCase();
  const explicitBombSite =
    rawExplicitSite === 'A' || rawExplicitSite === 'B' ? rawExplicitSite : undefined;
  const resolvedBombSiteFromCoords =
    bombState === 'planting' || bombState === 'planted' || bombState === 'defusing'
      ? resolveBombsiteFromPosition(
          nextMapName,
          parsedBombPos ?? nextBombPosition ?? fallbackPlanterOrTPos,
        )
      : null;
  const nextBombSite =
    explicitBombSite ??
    (bombState === null
      ? null
      : (parsedBombPos ? resolvedBombSiteFromCoords : null) ??
        prevRoundBombSite ??
        resolvedBombSiteFromCoords ??
        null);

  const rawGrenadesDict = raw.grenades ?? raw.allgrenades;
  const isFullWorldTick =
    raw.allplayers !== undefined ||
    raw.previously?.grenades !== undefined ||
    raw.previously?.allgrenades !== undefined;

  const nextGrenades: LiveGrenadeState[] =
    rawGrenadesDict !== undefined
      ? parseRawGrenades(rawGrenadesDict)
      : roundPhase === 'freezetime' || isFullWorldTick
      ? []
      : prevTelemetry.grenades ?? [];

  // Reconcile player fire/smoke VFX against live world grenades when both player position
  // and the grenades dictionary are present, so fire/smoke VFX exits the instant a player
  // runs out of flames or steps outside the smoke cloud even if CS2 decays state slowly.
  if (rawGrenadesDict !== undefined && parsedPlayers.length > 0) {
    const activeSmokeCenters: WorldVec3[] = [];
    const activeFlamePoints: WorldVec3[] = [];
    for (const g of nextGrenades) {
      if (g.type === 'smoke' && g.position && (g.effectTimeSec === undefined || g.effectTimeSec > 0)) {
        activeSmokeCenters.push(g.position);
      } else if (g.type === 'inferno') {
        if (g.flames && g.flames.length > 0) {
          for (const f of g.flames) activeFlamePoints.push(f);
        } else if (g.position) {
          activeFlamePoints.push(g.position);
        }
      }
    }

    const SMOKE_EXIT_RADIUS_SQ = 195 * 195;
    const FIRE_EXIT_RADIUS_SQ = 185 * 185;
    parsedPlayers = parsedPlayers.map((pl) => {
      if (!pl.isAlive || !pl.position) return pl;
      let nextBurning = pl.burning ?? 0;
      let nextSmoked = pl.smoked ?? 0;

      if (nextBurning > 0) {
        const insideFire = activeFlamePoints.some((f) => {
          const dx = pl.position!.x - f.x;
          const dy = pl.position!.y - f.y;
          const dz = Math.abs(pl.position!.z - f.z);
          return dz <= 120 && dx * dx + dy * dy <= FIRE_EXIT_RADIUS_SQ;
        });
        if (!insideFire) {
          nextBurning = 0;
        }
      }

      if (nextSmoked > 0) {
        const insideSmoke = activeSmokeCenters.some((s) => {
          const dx = pl.position!.x - s.x;
          const dy = pl.position!.y - s.y;
          const dz = Math.abs(pl.position!.z - s.z);
          return dz <= 160 && dx * dx + dy * dy <= SMOKE_EXIT_RADIUS_SQ;
        });
        if (!insideSmoke) {
          nextSmoked = 0;
        }
      }

      if (nextBurning === (pl.burning ?? 0) && nextSmoked === (pl.smoked ?? 0)) {
        return pl;
      }
      return { ...pl, burning: nextBurning, smoked: nextSmoked };
    });
  }

  const shouldClearPrevWinTeam =
    roundPhase === 'live' ||
    roundPhase === 'freezetime' ||
    mapPhase === 'warmup' ||
    isMapChanged ||
    isFreshMatchReset ||
    (isRoundNumberChanged && roundPhase !== 'over') ||
    (bombState === 'defused' && prevTelemetry.round.winTeam === 'T') ||
    (bombState === 'exploded' && prevTelemetry.round.winTeam === 'CT');

  const nextWinTeam =
    raw.round?.win_team ?? (shouldClearPrevWinTeam ? null : prevTelemetry.round.winTeam);

  const prevTotalCompleted = prevTelemetry.map.ctScore + prevTelemetry.map.tScore;
  const nextTotalCompleted = nextCtScore + nextTScore;
  const isSameMapBackwardSeek =
    !isMapChanged &&
    (nextTotalCompleted < prevTotalCompleted || incomingMapRound < prevTelemetry.map.round);
  const isSameMapForwardJump =
    !isMapChanged &&
    !isFreshMatchReset &&
    nextTotalCompleted - prevTotalCompleted > 1;

  const hasAliveTerrorist =
    parsedPlayers.length > 0
      ? parsedPlayers.some((p) => p.teamSide === 'T' && p.isAlive)
      : undefined;
  const nextRoundWins = mergeGsiRoundWins({
    previousRoundWins: prevTelemetry.map.roundWins,
    incomingRoundWins: raw.map?.round_wins,
    ctScore: nextCtScore,
    tScore: nextTScore,
    prevCtScore: prevTelemetry.map.ctScore,
    prevTScore: prevTelemetry.map.tScore,
    roundPhase,
    winTeam: nextWinTeam === 'CT' || nextWinTeam === 'T' ? nextWinTeam : null,
    bombState,
    hasAliveTerrorist,
    halftimeFormat: gameSource === 'CSGO_LEGACY' ? 'CSGO_MR15' : 'CS2_MR12',
    isMapChanged,
    isFreshMatchReset,
    isBackwardSeek: isSameMapBackwardSeek,
    isForwardSeek: isSameMapForwardJump,
  });

  const nextCtTeamName = raw.map?.team_ct?.name?.trim() || prevTelemetry.map.ctTeamName;
  const nextTTeamName = raw.map?.team_t?.name?.trim() || prevTelemetry.map.tTeamName;

  return {
    gameSource,
    map: {
      name: nextMapName,
      phase: mapPhase,
      round: incomingMapRound,
      ctScore: nextCtScore,
      tScore: nextTScore,
      ...(nextCtTeamName ? { ctTeamName: nextCtTeamName } : {}),
      ...(nextTTeamName ? { tTeamName: nextTTeamName } : {}),
      ...(ctTimeoutsRemaining !== undefined ? { ctTimeoutsRemaining } : {}),
      ...(tTimeoutsRemaining !== undefined ? { tTimeoutsRemaining } : {}),
      ...(ctConsecutiveRoundLosses !== undefined ? { ctConsecutiveRoundLosses } : {}),
      ...(tConsecutiveRoundLosses !== undefined ? { tConsecutiveRoundLosses } : {}),
      ...(nextRoundWins && Object.keys(nextRoundWins).length > 0 ? { roundWins: nextRoundWins } : {}),
    },
    round: {
      phase: roundPhase,
      winTeam: nextWinTeam,
      bombState,
      bombPlantedAtMs,
      bombTotalSeconds: nextBombTotalSeconds,
      bombDurationLocked: nextBombDurationLocked,
      bombRemainingSec,
      bombSyncedAtMs,
      bombPaused,
      defuseRemainingSec,
      defuseSyncedAtMs,
      hostTimescale: preservedHostTimescale,
      bombPlayer: raw.bomb?.player ?? (bombState === null ? null : prevTelemetry.round.bombPlayer),
      bombSite: nextBombSite,
      bombPosition: nextBombPosition,
      phaseEndsInSec: Number.isFinite(parsedPhaseEnds) ? parsedPhaseEnds : prevTelemetry.round.phaseEndsInSec,
      phaseCountdownType: raw.phase_countdowns?.phase ?? prevTelemetry.round.phaseCountdownType,
    },
    players: parsedPlayers,
    focusedSteamId64: nextFocusedSteamId64,
    grenades: nextGrenades,
    updatedAt: nowMs,
  };
}

export interface RoundRegressionSnapshot {
  mapName: string;
  mapPhase?: string;
  round: number;
  roundPhase?: string;
  ctScore: number;
  tScore: number;
  providerTimestamp?: number;
  phaseCountdownType?: string;
}

export interface RoundRegressionGuardState {
  lastAccepted: RoundRegressionSnapshot | null;
  pendingRegressionKey: string | null;
  pendingRegressionSinceMs: number;
}

export const ROUND_REGRESSION_CONFIRM_MS = 1500;
export const MATCH_START_WARMUP_FLICKER_CONFIRM_MS = 4000;

export function createRoundRegressionGuardState(): RoundRegressionGuardState {
  return {
    lastAccepted: null,
    pendingRegressionKey: null,
    pendingRegressionSinceMs: 0,
  };
}

/**
 * Guards against out-of-order / interleaved CS2 GSI packets during match-start & round-end -> freezetime
 * transitions (e.g. a stale Round 17 OVER packet arriving after Round 18 freezetime, or warmup/empty-phase
 * packets interleaving during mp_restartgame / pistol round startup).
 * Real backward demo seeks are still accepted if:
 * - the map changes,
 * - it's a fresh 0-0 / warmup reset,
 * - total score drops by more than 1 round (instant jump), or
 * - the same lower round/phase keeps arriving continuously for >= confirmWindowMs.
 */
export function evaluateGsiRoundProgression(
  prevState: RoundRegressionGuardState,
  incoming: RoundRegressionSnapshot,
  nowMs: number,
  confirmWindowMs = ROUND_REGRESSION_CONFIRM_MS,
): { accepted: boolean; reason: 'accept' | 'stale_regression_hold' | 'seek_confirmed'; nextState: RoundRegressionGuardState } {
  const normMap = (incoming.mapName ?? '').trim().toLowerCase();
  const normPhase = (incoming.roundPhase ?? '').trim().toLowerCase();
  const normMapPhase = (incoming.mapPhase ?? '').trim().toLowerCase();
  const normCountdown = (incoming.phaseCountdownType ?? '').trim().toLowerCase();
  const incomingProviderTs =
    typeof incoming.providerTimestamp === 'number' &&
    Number.isFinite(incoming.providerTimestamp) &&
    incoming.providerTimestamp > 0
      ? incoming.providerTimestamp
      : undefined;

  const snapshot: RoundRegressionSnapshot = {
    mapName: normMap,
    mapPhase: normMapPhase,
    round: Math.max(0, Math.round(incoming.round)),
    roundPhase: normPhase,
    ctScore: Math.max(0, Math.round(incoming.ctScore)),
    tScore: Math.max(0, Math.round(incoming.tScore)),
    ...(incomingProviderTs !== undefined ? { providerTimestamp: incomingProviderTs } : {}),
    ...(normCountdown ? { phaseCountdownType: normCountdown } : {}),
  };

  const prev = prevState.lastAccepted;
  if (!prev) {
    return {
      accepted: true,
      reason: 'accept',
      nextState: {
        lastAccepted: snapshot,
        pendingRegressionKey: null,
        pendingRegressionSinceMs: 0,
      },
    };
  }

  const prevTotalScore = prev.ctScore + prev.tScore;
  const nextTotalScore = snapshot.ctScore + snapshot.tScore;
  const scoreDrop = prevTotalScore - nextTotalScore;
  const roundDrop = prev.round - snapshot.round;

  // Always accept map switches, gameover, steady warmup, or genuine post-match resets
  // (never treat ongoing Round 1 0-0 or transient live->warmup match-start packets as an unconditional reset)
  const isMapChanged = Boolean(snapshot.mapName && prev.mapName && snapshot.mapName !== prev.mapName);

  // Reject strictly older out-of-order HTTP POSTs on the same map (common when CS2 fires concurrent POSTs)
  if (
    !isMapChanged &&
    incomingProviderTs !== undefined &&
    prev.providerTimestamp !== undefined &&
    incomingProviderTs < prev.providerTimestamp
  ) {
    return {
      accepted: false,
      reason: 'stale_regression_hold',
      nextState: prevState,
    };
  }

  const mergedProviderTs =
    !isMapChanged && prev.providerTimestamp !== undefined
      ? Math.max(prev.providerTimestamp, incomingProviderTs ?? 0)
      : incomingProviderTs;

  const isLiveToWarmupFlicker =
    !isMapChanged &&
    prev.mapPhase === 'live' &&
    (normMapPhase === 'warmup' || (normMapPhase === 'live' && normCountdown === 'warmup')) &&
    prevTotalScore <= 1 &&
    prev.round <= 1;
  const isGenuineWarmup = normMapPhase === 'warmup' && !isLiveToWarmupFlicker;
  const isFreshZeroReset =
    nextTotalScore === 0 &&
    snapshot.round === 0 &&
    !isLiveToWarmupFlicker &&
    (prev.mapPhase === 'gameover' || prev.mapPhase === 'warmup' || prevTotalScore >= 2 || prev.round >= 2);
  const isReset = isGenuineWarmup || normMapPhase === 'gameover' || isFreshZeroReset;
  if (isMapChanged || isReset) {
    return {
      accepted: true,
      reason: 'accept',
      nextState: {
        lastAccepted: {
          ...snapshot,
          ...(mergedProviderTs !== undefined ? { providerTimestamp: mergedProviderTs } : {}),
        },
        pendingRegressionKey: null,
        pendingRegressionSinceMs: 0,
      },
    };
  }

  // Large instant score/round jump (e.g. demo timeline scrub backward by >= 2 rounds) -> honor immediately
  if (!isLiveToWarmupFlicker && (scoreDrop > 1 || roundDrop > 1)) {
    return {
      accepted: true,
      reason: 'seek_confirmed',
      nextState: {
        lastAccepted: {
          ...snapshot,
          ...(mergedProviderTs !== undefined ? { providerTimestamp: mergedProviderTs } : {}),
        },
        pendingRegressionKey: null,
        pendingRegressionSinceMs: 0,
      },
    };
  }

  const isOneRoundBack =
    roundDrop === 1 &&
    scoreDrop >= 0 &&
    (prev.roundPhase === 'freezetime' || prev.roundPhase === 'live' || prev.roundPhase === 'over') &&
    (snapshot.roundPhase === 'over' ||
      snapshot.roundPhase === 'live' ||
      snapshot.roundPhase === 'freezetime' ||
      snapshot.roundPhase === '');

  const isSameRoundScoreDrop = roundDrop === 0 && scoreDrop === 1;

  const isSameRoundPhaseBack =
    roundDrop === 0 &&
    scoreDrop === 0 &&
    prev.mapPhase === 'live' &&
    snapshot.mapPhase === 'live' &&
    ((prev.roundPhase === 'freezetime' && snapshot.roundPhase === 'over') ||
      (prev.roundPhase === 'live' && snapshot.roundPhase === 'freezetime') ||
      (prev.roundPhase === 'over' && snapshot.roundPhase === 'live'));

  if (!isLiveToWarmupFlicker && !isOneRoundBack && !isSameRoundScoreDrop && !isSameRoundPhaseBack) {
    // Normal forward progression or steady state.
    // Never let a partial CS2 packet with an omitted `round` block (empty roundPhase) overwrite
    // the remembered live roundPhase on the same round, or the next stale packet could bypass the guard.
    const preservedRoundPhase =
      !snapshot.roundPhase &&
      roundDrop === 0 &&
      scoreDrop === 0 &&
      prev.mapPhase === 'live' &&
      snapshot.mapPhase === 'live' &&
      prev.roundPhase
        ? prev.roundPhase
        : snapshot.roundPhase;

    return {
      accepted: true,
      reason: 'accept',
      nextState: {
        lastAccepted: {
          ...snapshot,
          roundPhase: preservedRoundPhase,
          ...(mergedProviderTs !== undefined ? { providerTimestamp: mergedProviderTs } : {}),
        },
        pendingRegressionKey: null,
        pendingRegressionSinceMs: 0,
      },
    };
  }

  const effectiveConfirmWindowMs = isLiveToWarmupFlicker
    ? Math.max(confirmWindowMs, MATCH_START_WARMUP_FLICKER_CONFIRM_MS)
    : confirmWindowMs;
  const regressionKey = `${snapshot.mapName}|${snapshot.mapPhase}|${snapshot.round}|${snapshot.roundPhase}|${snapshot.ctScore}:${snapshot.tScore}|${normCountdown}`;
  if (prevState.pendingRegressionKey === regressionKey) {
    if (nowMs - prevState.pendingRegressionSinceMs >= effectiveConfirmWindowMs) {
      return {
        accepted: true,
        reason: 'seek_confirmed',
        nextState: {
          lastAccepted: {
            ...snapshot,
            ...(mergedProviderTs !== undefined ? { providerTimestamp: mergedProviderTs } : {}),
          },
          pendingRegressionKey: null,
          pendingRegressionSinceMs: 0,
        },
      };
    }
    return {
      accepted: false,
      reason: 'stale_regression_hold',
      nextState: prevState,
    };
  }

  return {
    accepted: false,
    reason: 'stale_regression_hold',
    nextState: {
      lastAccepted: prev,
      pendingRegressionKey: regressionKey,
      pendingRegressionSinceMs: nowMs,
    },
  };
}

export function parseGsiVec3(raw: unknown): WorldVec3 | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { x?: unknown; y?: unknown; z?: unknown };
    const x = Number(obj.x);
    const y = Number(obj.y);
    const z = Number(obj.z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return { x, y, z };
    }
    return undefined;
  }
  if (typeof raw === 'string') {
    const parts = raw
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((part) => Number.parseFloat(part));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return { x: parts[0], y: parts[1], z: parts[2] };
    }
  }
  return undefined;
}

export function parseRawGrenades(
  rawGrenades: NonNullable<RawCs2GsiPayload['grenades']>,
): LiveGrenadeState[] {
  const result: LiveGrenadeState[] = [];
  for (const [id, g] of Object.entries(rawGrenades)) {
    if (!g || !g.type) continue;
    const rawType = g.type.trim().toLowerCase().replace(/^weapon_/, '');
    let type: LiveGrenadeState['type'] | null = null;
    let subType: LiveGrenadeState['subType'] | undefined;
    if (rawType === 'smoke' || rawType === 'smokegrenade') type = 'smoke';
    else if (rawType === 'inferno') type = 'inferno';
    else if (
      rawType === 'firebomb' ||
      rawType === 'molotov' ||
      rawType === 'incgrenade' ||
      rawType === 'incendiarygrenade' ||
      rawType === 'incendiary'
    ) {
      type = 'firebomb';
      if (
        rawType === 'incgrenade' ||
        rawType === 'incendiarygrenade' ||
        rawType === 'incendiary'
      ) {
        subType = 'incgrenade';
      } else if (rawType === 'molotov') {
        subType = 'molotov';
      }
    }
    else if (
      rawType === 'frag' ||
      rawType === 'he' ||
      rawType === 'hegrenade' ||
      rawType === 'hegrenade_projectile' ||
      rawType === 'frag_grenade' ||
      rawType === 'he_grenade'
    ) {
      type = 'he';
    }
    else if (rawType === 'flashbang' || rawType === 'flash') type = 'flash';
    else if (rawType === 'decoy' || rawType === 'decoygrenade') type = 'decoy';
    if (!type) continue;

    const position = parseGsiVec3(g.position);
    const velocity = parseGsiVec3(g.velocity);
    const flames = g.flames
      ? Object.values(g.flames)
          .map((v) => parseGsiVec3(v))
          .filter((v): v is WorldVec3 => Boolean(v))
      : undefined;
    const effectTimeSec =
      g.effecttime !== undefined ? parseGsiNumber(g.effecttime, 0) : undefined;
    const lifetimeSec =
      g.lifetime !== undefined ? parseGsiNumber(g.lifetime, 0) : undefined;

    if (
      type === 'smoke' &&
      effectTimeSec !== undefined &&
      effectTimeSec <= 0 &&
      !velocity &&
      !(lifetimeSec !== undefined && lifetimeSec > 0)
    ) {
      continue;
    }

    if (!position && (!flames || flames.length === 0)) continue;

    result.push({
      id,
      type,
      ...(subType ? { subType } : {}),
      ...(g.owner ? { ownerSteamId64: g.owner } : {}),
      ...(position ? { position } : {}),
      ...(velocity ? { velocity } : {}),
      ...(flames && flames.length > 0 ? { flames } : {}),
      ...(effectTimeSec !== undefined ? { effectTimeSec } : {}),
      ...(lifetimeSec !== undefined ? { lifetimeSec } : {}),
    });
  }
  return result;
}

/**
 * Updates a veto step while enforcing single-LIVE exclusivity:
 * - Only ONE map row can have `status === 'LIVE'` at any time.
 * - Setting a map to `LIVE` automatically demotes any other `LIVE` map to `UPCOMING`.
 * - Setting `action: 'BAN'` prevents `status: 'LIVE'` and clears scores.
 */
export function applyExclusiveLiveVetoStep(
  vetoSteps: VetoStep[],
  stepId: string,
  patch: Partial<VetoStep>,
): VetoStep[] {
  const isSettingLive = patch.status === 'LIVE' && patch.action !== 'BAN';
  return vetoSteps.map((step) => {
    if (step.id === stepId) {
      const nextStep: VetoStep = { ...step, ...patch };
      if (nextStep.action === 'BAN') {
        nextStep.status = 'UPCOMING';
        nextStep.sidePick = undefined;
        nextStep.sidePickTeamId = undefined;
      } else if (nextStep.action === 'DECIDER') {
        nextStep.sidePick = undefined;
        nextStep.sidePickTeamId = undefined;
      }
      return nextStep;
    }
    if (isSettingLive && step.status === 'LIVE') {
      return { ...step, status: 'UPCOMING' };
    }
    return step;
  });
}

export interface SyncVetoWithGsiInput {
  vetoSteps: VetoStep[];
  liveMapName: string;
  mapPhase?: string | null;
  roundPhase?: string | null;
  ctScore: number;
  tScore: number;
  teamASide: TeamSide;
  halftimeFormat?: HalftimeFormat;
  seriesFormat?: SeriesFormat;
  teamASeriesScore: number;
  teamBSeriesScore: number;
  currentMapName?: string;
  forfeitWinner?: ForfeitWinnerSlot;
}

export interface SyncVetoWithGsiResult {
  changed: boolean;
  vetoSteps: VetoStep[];
  teamASeriesScore: number;
  teamBSeriesScore: number;
  currentMapName: string;
  matchedStepId: string | null;
  completedMapWinnerSlot: 'teamA' | 'teamB' | null;
}

export interface MapEndSeriesTrackerState {
  awardedCompletionKey: string | null;
  lastMapKey: string;
}

export function createInitialMapEndSeriesTracker(): MapEndSeriesTrackerState {
  return {
    awardedCompletionKey: null,
    lastMapKey: '',
  };
}

export interface StepMapEndSeriesInput {
  liveMapName: string;
  mapPhase?: string | null;
  roundPhase?: string | null;
  ctScore: number;
  tScore: number;
  teamASide: TeamSide;
  halftimeFormat?: HalftimeFormat;
  seriesFormat?: SeriesFormat;
  teamASeriesScore: number;
  teamBSeriesScore: number;
  currentMapName?: string;
  forfeitWinner?: ForfeitWinnerSlot;
  matchedVetoStepId: string | null;
}

export interface StepMapEndSeriesResult {
  changed: boolean;
  tracker: MapEndSeriesTrackerState;
  teamASeriesScore: number;
  teamBSeriesScore: number;
  currentMapName: string;
  completedMapWinnerSlot: 'teamA' | 'teamB' | null;
}

/**
 * Resolves the color used to fill an earned series map-win pip on the scoreboard:
 * prefers the winning team's configured primary color and falls back to the HUD theme accent.
 */
export function resolveMapWinPipColor(
  teamPrimaryColor: string | null | undefined,
  fallbackAccentColor = '#FFD700',
): string {
  const cleanFallback = normalizeHexColor(fallbackAccentColor, '#FFD700');
  const raw = typeof teamPrimaryColor === 'string' ? teamPrimaryColor.trim() : '';
  if (!raw) return cleanFallback;
  return normalizeHexColor(raw, cleanFallback);
}

/**
 * Automatically reconciles Map Veto steps with the live GSI map & round/map completion state:
 * 1. Matches the active GSI map against playable veto steps (PICK / DECIDER).
 * 2. Marks all playable maps prior to the active map as COMPLETED (preserving existing scores).
 * 3. Marks the active map as LIVE while in progress (enforcing single-LIVE exclusivity).
 * 4. When the active map finishes (gameover or regulation/OT clinching score on round over),
 *    switches it to COMPLETED, saves final scoreA/scoreB, and updates series score without double-counting.
 */
export function syncVetoStepsWithLiveGsi(input: SyncVetoWithGsiInput): SyncVetoWithGsiResult {
  const safeCurrentMapName = input.currentMapName ?? '';
  const liveMapKey = normalizeMapKey(input.liveMapName);
  const steps = Array.isArray(input.vetoSteps) ? input.vetoSteps : [];

  if (!liveMapKey || steps.length === 0) {
    return {
      changed: false,
      vetoSteps: steps,
      teamASeriesScore: input.teamASeriesScore,
      teamBSeriesScore: input.teamBSeriesScore,
      currentMapName: safeCurrentMapName,
      matchedStepId: null,
      completedMapWinnerSlot: null,
    };
  }

  const playableIndices: number[] = [];
  for (let i = 0; i < steps.length; i += 1) {
    if (steps[i].action === 'PICK' || steps[i].action === 'DECIDER') {
      playableIndices.push(i);
    }
  }
  if (playableIndices.length === 0) {
    return {
      changed: false,
      vetoSteps: steps,
      teamASeriesScore: input.teamASeriesScore,
      teamBSeriesScore: input.teamBSeriesScore,
      currentMapName: safeCurrentMapName,
      matchedStepId: null,
      completedMapWinnerSlot: null,
    };
  }

  const matchingPlayablePositions = playableIndices
    .map((stepIdx, playablePos) => ({ stepIdx, playablePos }))
    .filter(({ stepIdx }) => normalizeMapKey(steps[stepIdx].mapName) === liveMapKey);

  if (matchingPlayablePositions.length === 0) {
    return {
      changed: false,
      vetoSteps: steps,
      teamASeriesScore: input.teamASeriesScore,
      teamBSeriesScore: input.teamBSeriesScore,
      currentMapName: safeCurrentMapName,
      matchedStepId: null,
      completedMapWinnerSlot: null,
    };
  }

  const chosenMatch =
    matchingPlayablePositions.find(({ stepIdx }) => steps[stepIdx].status === 'LIVE') ??
    matchingPlayablePositions.find(({ stepIdx }) => steps[stepIdx].status !== 'COMPLETED') ??
    matchingPlayablePositions[matchingPlayablePositions.length - 1];

  const matchedPlayablePos = chosenMatch.playablePos;
  const matchedStepIdx = chosenMatch.stepIdx;
  const matchedStep = steps[matchedStepIdx];

  const safeCt = Math.max(0, Math.floor(Number.isFinite(input.ctScore) ? input.ctScore : 0));
  const safeT = Math.max(0, Math.floor(Number.isFinite(input.tScore) ? input.tScore : 0));
  const scoreA = input.teamASide === 'CT' ? safeCt : safeT;
  const scoreB = input.teamASide === 'CT' ? safeT : safeCt;
  const halftimeFormat: HalftimeFormat = input.halftimeFormat ?? 'CS2_MR12';
  const teamAWonMap = hasTeamWonCurrentMap(scoreA, scoreB, halftimeFormat);
  const teamBWonMap = hasTeamWonCurrentMap(scoreB, scoreA, halftimeFormat);
  const hasAnyScore = scoreA > 0 || scoreB > 0;
  const isMapFinished =
    hasAnyScore &&
    (input.mapPhase === 'gameover' ||
      ((teamAWonMap || teamBWonMap) &&
        (input.roundPhase === 'over' || input.mapPhase === 'intermission')));

  const wasAlreadyCompleted = matchedStep.status === 'COMPLETED';
  const wasUnscoredStep =
    matchedStep.scoreA === undefined &&
    matchedStep.scoreB === undefined &&
    !matchedStep.defaultWinner;
  const isFreshReplayOfCompletedMap =
    wasAlreadyCompleted &&
    !isMapFinished &&
    scoreA === 0 &&
    scoreB === 0 &&
    (input.mapPhase === 'warmup' || input.mapPhase === 'live') &&
    matchedStep.scoreA === undefined &&
    matchedStep.scoreB === undefined;

  let vetoChanged = false;
  const nextSteps = steps.map((step, idx) => {
    const playablePos = playableIndices.indexOf(idx);
    if (playablePos === -1) return step;

    // All playable maps BEFORE the active map automatically become COMPLETED
    if (playablePos < matchedPlayablePos) {
      if (step.status !== 'COMPLETED') {
        vetoChanged = true;
        return { ...step, status: 'COMPLETED' as const };
      }
      return step;
    }

    if (idx === matchedStepIdx) {
      if (isMapFinished) {
        if (
          step.status !== 'COMPLETED' ||
          step.scoreA !== scoreA ||
          step.scoreB !== scoreB
        ) {
          vetoChanged = true;
          return {
            ...step,
            status: 'COMPLETED' as const,
            scoreA,
            scoreB,
          };
        }
        return step;
      }

      // Active map is in progress -> mark LIVE (unless already finalized with saved scores)
      if (!wasAlreadyCompleted || isFreshReplayOfCompletedMap) {
        if (step.status !== 'LIVE') {
          vetoChanged = true;
          return { ...step, status: 'LIVE' as const };
        }
      }
      return step;
    }

    // Playable maps AFTER the active map cannot remain LIVE simultaneously
    if (playablePos > matchedPlayablePos && step.status === 'LIVE') {
      vetoChanged = true;
      return { ...step, status: 'UPCOMING' as const };
    }

    return step;
  });

  let nextTeamASeriesScore = Math.max(0, Math.floor(input.teamASeriesScore || 0));
  let nextTeamBSeriesScore = Math.max(0, Math.floor(input.teamBSeriesScore || 0));
  let completedMapWinnerSlot: 'teamA' | 'teamB' | null = null;

  if (isMapFinished) {
    if (scoreA > scoreB) completedMapWinnerSlot = 'teamA';
    else if (scoreB > scoreA) completedMapWinnerSlot = 'teamB';
  }

  if (isMapFinished && !input.forfeitWinner) {
    let completedWinsA = 0;
    let completedWinsB = 0;
    let unscoredPriorCompleted = 0;
    let completedPlayableCount = 0;

    for (const pIdx of playableIndices) {
      const s = nextSteps[pIdx];
      if (s.status !== 'COMPLETED') continue;
      completedPlayableCount += 1;
      const hasScores = typeof s.scoreA === 'number' && typeof s.scoreB === 'number';
      if (hasScores) {
        if ((s.scoreA as number) > (s.scoreB as number)) completedWinsA += 1;
        else if ((s.scoreB as number) > (s.scoreA as number)) completedWinsB += 1;
      } else if (s.defaultWinner === 'teamA') {
        completedWinsA += 1;
      } else if (s.defaultWinner === 'teamB') {
        completedWinsB += 1;
      } else if (pIdx !== matchedStepIdx) {
        unscoredPriorCompleted += 1;
      }
    }

    const newlyCompleted =
      (!wasAlreadyCompleted || wasUnscoredStep) &&
      nextSteps[matchedStepIdx].status === 'COMPLETED';
    if (newlyCompleted && unscoredPriorCompleted > 0 && completedMapWinnerSlot) {
      if (completedMapWinnerSlot === 'teamA') {
        nextTeamASeriesScore = Math.min(
          completedPlayableCount,
          Math.max(nextTeamASeriesScore + 1, completedWinsA),
        );
      } else {
        nextTeamBSeriesScore = Math.min(
          completedPlayableCount,
          Math.max(nextTeamBSeriesScore + 1, completedWinsB),
        );
      }
    } else {
      nextTeamASeriesScore = Math.max(nextTeamASeriesScore, completedWinsA);
      nextTeamBSeriesScore = Math.max(nextTeamBSeriesScore, completedWinsB);
    }
  }

  const nextCurrentMapName =
    normalizeMapKey(safeCurrentMapName) === liveMapKey
      ? safeCurrentMapName
      : liveMapKey;
  const seriesChanged =
    nextTeamASeriesScore !== Math.max(0, Math.floor(input.teamASeriesScore || 0)) ||
    nextTeamBSeriesScore !== Math.max(0, Math.floor(input.teamBSeriesScore || 0));
  const mapNameChanged = nextCurrentMapName !== safeCurrentMapName;

  return {
    changed: vetoChanged || seriesChanged || mapNameChanged,
    vetoSteps: vetoChanged ? nextSteps : steps,
    teamASeriesScore: nextTeamASeriesScore,
    teamBSeriesScore: nextTeamBSeriesScore,
    currentMapName: nextCurrentMapName,
    matchedStepId: matchedStep.id,
    completedMapWinnerSlot,
  };
}

/**
 * Fallback map-end series progression tracker for live matches without matching Veto steps
 * (empty veto or workshop/unlisted map): awards +1 series score idempotently once per map finish
 * and resets cleanly when switching maps or starting a fresh 0-0 / warmup match.
 */
export function stepMapEndSeriesTracker(
  prevTracker: MapEndSeriesTrackerState,
  input: StepMapEndSeriesInput,
): StepMapEndSeriesResult {
  const safeCurrentMapName = input.currentMapName ?? '';
  const liveMapKey = normalizeMapKey(input.liveMapName);
  const safeTeamASeries = Math.max(0, Math.floor(input.teamASeriesScore || 0));
  const safeTeamBSeries = Math.max(0, Math.floor(input.teamBSeriesScore || 0));

  const safeCt = Math.max(0, Math.floor(Number.isFinite(input.ctScore) ? input.ctScore : 0));
  const safeT = Math.max(0, Math.floor(Number.isFinite(input.tScore) ? input.tScore : 0));
  const scoreA = input.teamASide === 'CT' ? safeCt : safeT;
  const scoreB = input.teamASide === 'CT' ? safeT : safeCt;
  const halftimeFormat: HalftimeFormat = input.halftimeFormat ?? 'CS2_MR12';
  const teamAWonMap = hasTeamWonCurrentMap(scoreA, scoreB, halftimeFormat);
  const teamBWonMap = hasTeamWonCurrentMap(scoreB, scoreA, halftimeFormat);
  const hasAnyScore = scoreA > 0 || scoreB > 0;
  const isMapFinished =
    hasAnyScore &&
    (input.mapPhase === 'gameover' ||
      ((teamAWonMap || teamBWonMap) &&
        (input.roundPhase === 'over' || input.mapPhase === 'intermission')));

  const mapChanged = Boolean(liveMapKey && prevTracker.lastMapKey && liveMapKey !== prevTracker.lastMapKey);
  const resetToFreshMap =
    mapChanged || input.mapPhase === 'warmup' || (scoreA === 0 && scoreB === 0);

  const nextTracker: MapEndSeriesTrackerState = {
    awardedCompletionKey: resetToFreshMap ? null : prevTracker.awardedCompletionKey,
    lastMapKey: liveMapKey || prevTracker.lastMapKey,
  };

  if (!liveMapKey) {
    return {
      changed: false,
      tracker: nextTracker,
      teamASeriesScore: safeTeamASeries,
      teamBSeriesScore: safeTeamBSeries,
      currentMapName: safeCurrentMapName,
      completedMapWinnerSlot: null,
    };
  }

  let completedMapWinnerSlot: 'teamA' | 'teamB' | null = null;
  if (isMapFinished) {
    if (scoreA > scoreB) completedMapWinnerSlot = 'teamA';
    else if (scoreB > scoreA) completedMapWinnerSlot = 'teamB';
  }

  const completionKey = isMapFinished ? `${liveMapKey}|${scoreA}:${scoreB}` : null;

  // When a veto step handled the map, still latch completionKey so deleting veto rows mid-gameover won't double-count
  if (input.matchedVetoStepId) {
    if (completionKey) {
      nextTracker.awardedCompletionKey = completionKey;
    }
    return {
      changed: false,
      tracker: nextTracker,
      teamASeriesScore: safeTeamASeries,
      teamBSeriesScore: safeTeamBSeries,
      currentMapName: safeCurrentMapName,
      completedMapWinnerSlot,
    };
  }

  const nextCurrentMapName =
    normalizeMapKey(safeCurrentMapName) === liveMapKey ? safeCurrentMapName : liveMapKey;
  const mapNameChanged = nextCurrentMapName !== safeCurrentMapName;

  let nextTeamASeriesScore = safeTeamASeries;
  let nextTeamBSeriesScore = safeTeamBSeries;

  if (
    isMapFinished &&
    !input.forfeitWinner &&
    completedMapWinnerSlot &&
    completionKey &&
    nextTracker.awardedCompletionKey !== completionKey
  ) {
    nextTracker.awardedCompletionKey = completionKey;
    const format: SeriesFormat = input.seriesFormat ?? 'BO3';
    const winsCap = getSeriesWinsNeeded(format);
    if (completedMapWinnerSlot === 'teamA') {
      nextTeamASeriesScore = Math.min(winsCap, safeTeamASeries + 1);
    } else {
      nextTeamBSeriesScore = Math.min(winsCap, safeTeamBSeries + 1);
    }
  }

  const seriesChanged =
    nextTeamASeriesScore !== safeTeamASeries || nextTeamBSeriesScore !== safeTeamBSeries;

  return {
    changed: seriesChanged || mapNameChanged,
    tracker: nextTracker,
    teamASeriesScore: nextTeamASeriesScore,
    teamBSeriesScore: nextTeamBSeriesScore,
    currentMapName: nextCurrentMapName,
    completedMapWinnerSlot,
  };
}

/**
 * Keeps the active fixture's scoreA, scoreB, and LIVE/COMPLETED status synchronized
 * with live map-end series progression.
 */
export function syncActiveFixtureWithSeriesScores(params: {
  fixtures: FixtureItem[];
  activeFixtureId: string | null | undefined;
  teamASeriesScore: number;
  teamBSeriesScore: number;
  seriesFormat: SeriesFormat;
  forfeitWinner?: ForfeitWinnerSlot;
}): { changed: boolean; fixtures: FixtureItem[] } {
  const { fixtures, activeFixtureId, seriesFormat, forfeitWinner } = params;
  if (!activeFixtureId || !Array.isArray(fixtures) || fixtures.length === 0) {
    return { changed: false, fixtures };
  }
  const idx = fixtures.findIndex((f) => f.id === activeFixtureId);
  if (idx === -1) {
    return { changed: false, fixtures };
  }

  const target = fixtures[idx];
  const scoreA = Math.max(0, Math.floor(params.teamASeriesScore || 0));
  const scoreB = Math.max(0, Math.floor(params.teamBSeriesScore || 0));
  const winsNeeded = getSeriesWinsNeeded(seriesFormat);
  const seriesClinched =
    forfeitWinner === 'teamA' ||
    forfeitWinner === 'teamB' ||
    (seriesFormat === 'BO2'
      ? scoreA + scoreB >= 2
      : scoreA >= winsNeeded || scoreB >= winsNeeded);

  const nextStatus: FixtureItem['status'] = seriesClinched
    ? 'COMPLETED'
    : scoreA > 0 || scoreB > 0
    ? 'LIVE'
    : target.status;

  if (target.scoreA === scoreA && target.scoreB === scoreB && target.status === nextStatus) {
    return { changed: false, fixtures };
  }

  const nextFixtures = fixtures.map((f, i) =>
    i === idx
      ? {
          ...f,
          scoreA,
          scoreB,
          status: nextStatus,
        }
      : f,
  );
  return { changed: true, fixtures: nextFixtures };
}

export function buildMapEndStateSignature(
  matchConfig: Pick<MatchConfig, 'teamASeriesScore' | 'teamBSeriesScore' | 'currentMapName' | 'vetoSteps'> | null | undefined,
  fixtures: FixtureItem[] | null | undefined,
  activeFixtureId: string | null | undefined,
): string {
  const mc = matchConfig;
  const vetoSig = Array.isArray(mc?.vetoSteps)
    ? mc.vetoSteps
        .map((s) => `${s.id}:${s.status}:${s.scoreA ?? ''}:${s.scoreB ?? ''}`)
        .join(',')
    : '';
  const activeFix =
    activeFixtureId && Array.isArray(fixtures)
      ? fixtures.find((f) => f.id === activeFixtureId)
      : null;
  const fixSig = activeFix
    ? `${activeFix.id}:${activeFix.status}:${activeFix.scoreA ?? ''}:${activeFix.scoreB ?? ''}`
    : '';
  return `${mc?.teamASeriesScore ?? 0}:${mc?.teamBSeriesScore ?? 0}|${mc?.currentMapName ?? ''}|${vetoSig}|${fixSig}`;
}

export function formatObserverHotkey(observerSlot: number, indexInTeam: number, isLeft: boolean): string {
  const slot =
    Number.isFinite(observerSlot) && observerSlot >= 0
      ? normalizeObserverSlot(observerSlot)
      : isLeft
      ? indexInTeam + 1
      : indexInTeam + 6;
  return String(slot % 10);
}

export function computeVetoScrollOverflow(containerWidth: number, contentWidth: number): number {
  if (!Number.isFinite(containerWidth) || !Number.isFinite(contentWidth)) return 0;
  const diff = Math.ceil(contentWidth - containerWidth);
  return diff > 2 ? diff : 0;
}

export function getContrastTextColor(hexColor: string): '#070a10' | '#FFFFFF' {
  const clean = hexColor.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#FFFFFF';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#070a10' : '#FFFFFF';
}

export type VetoScoreTone = 'WIN' | 'LOSS' | 'NEUTRAL';

export function getVetoScoreTone(
  step: {
    action: 'BAN' | 'PICK' | 'DECIDER';
    teamId: string | null;
    scoreA?: number;
    scoreB?: number;
  },
  teamAId: string,
  teamBId: string,
): VetoScoreTone {
  if (
    step.action === 'DECIDER' ||
    !step.teamId ||
    step.scoreA === undefined ||
    step.scoreB === undefined ||
    step.scoreA === step.scoreB
  ) {
    return 'NEUTRAL';
  }
  if (step.teamId === teamAId) {
    return step.scoreA > step.scoreB ? 'WIN' : 'LOSS';
  }
  if (step.teamId === teamBId) {
    return step.scoreB > step.scoreA ? 'WIN' : 'LOSS';
  }
  return 'NEUTRAL';
}

export const GSI_ACTIVE_WINDOW_MS = 10000;

export function computeGsiConnectionStatus(
  socketStatus: SocketStatus,
  gsiLastPacketMs: number | null,
  nowMs = Date.now(),
): GsiConnectionHealth {
  if (socketStatus !== 'CONNECTED') {
    return 'OFFLINE';
  }
  if (gsiLastPacketMs !== null && nowMs - gsiLastPacketMs <= GSI_ACTIVE_WINDOW_MS) {
    return 'LIVE';
  }
  return 'IDLE';
}

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function filterSameDayFixtures(
  fixtures: FixtureItem[],
  referenceDate = new Date(),
): FixtureItem[] {
  const todayKey = getLocalDateKey(referenceDate);
  return fixtures
    .filter((f) => f.scheduledAt.slice(0, 10) === todayKey)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

export function formatFixtureTimeHHMM(scheduledAt: string): string {
  const match = scheduledAt.match(/T(\d{2}:\d{2})/);
  if (match) return match[1];
  const parsed = new Date(scheduledAt);
  if (Number.isNaN(parsed.getTime())) return '--:--';
  return `${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}`;
}

function computeSeriesRoundTotalsFromHistory(
  seriesId: string,
  teamAId: string,
  teamBId: string,
  matchHistory?: MatchHistoryDatabase,
): { roundsA: number; roundsB: number } | null {
  if (!matchHistory?.maps) return null;
  let roundsA = 0;
  let roundsB = 0;
  let foundMap = false;
  for (const map of Object.values(matchHistory.maps)) {
    if (map.seriesId !== seriesId) continue;
    if (!map.isCompleted && map.scoreA === 0 && map.scoreB === 0) continue;
    foundMap = true;
    if (map.teamAId === teamAId && map.teamBId === teamBId) {
      roundsA += map.scoreA;
      roundsB += map.scoreB;
    } else if (map.teamAId === teamBId && map.teamBId === teamAId) {
      roundsA += map.scoreB;
      roundsB += map.scoreA;
    }
  }
  return foundMap ? { roundsA, roundsB } : null;
}

function buildTeamPairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

/** Computes Group Standings Table (MP, W, L, Round Diff +/-, Pts) from completed fixtures, matchHistory, and manual overrides */
export function computeGroupStandings(
  group: TournamentGroup,
  teams: TeamMetadata[],
  fixtures: FixtureItem[],
  options?: {
    matchHistory?: MatchHistoryDatabase;
    overrides?: Record<string, StandingsTeamOverride>;
  },
): GroupStandingRow[] {
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const stats = new Map<
    string,
    { played: number; wins: number; losses: number; roundDiff: number; points: number }
  >();

  for (const tid of group.teamIds) {
    if (teamById.has(tid)) {
      stats.set(tid, { played: 0, wins: 0, losses: 0, roundDiff: 0, points: 0 });
    }
  }

  const normalizedGroupName = group.name.trim().toLowerCase();
  const matchedFixtureIds = new Set<string>();
  const recordedSeriesSignatures = new Set<string>();
  const matchHistory = options?.matchHistory;
  const seriesList = matchHistory?.series ? Object.values(matchHistory.series) : [];

  for (const f of fixtures) {
    if (f.status !== 'COMPLETED') continue;
    if (f.scoreA === undefined || f.scoreB === undefined) continue;

    const fixtureStage = (f.stageGroup || f.stageSubtitle || '').trim().toLowerCase();
    const matchesStage = fixtureStage === normalizedGroupName;
    const bothInGroup = stats.has(f.teamAId) && stats.has(f.teamBId);
    if (!matchesStage && !bothInGroup) continue;
    if (f.stageGroup && !matchesStage) continue;

    const rowA = stats.get(f.teamAId);
    const rowB = stats.get(f.teamBId);
    if (!rowA || !rowB) continue;

    matchedFixtureIds.add(f.id);
    const linkedSeries = seriesList.find((s) => s.fixtureId === f.id);
    const historyRounds = linkedSeries
      ? computeSeriesRoundTotalsFromHistory(linkedSeries.seriesId, f.teamAId, f.teamBId, matchHistory)
      : null;

    const diffA =
      f.roundsA !== undefined && f.roundsB !== undefined
        ? f.roundsA - f.roundsB
        : historyRounds !== null
        ? historyRounds.roundsA - historyRounds.roundsB
        : f.scoreA - f.scoreB;

    rowA.played += 1;
    rowB.played += 1;
    rowA.roundDiff += diffA;
    rowB.roundDiff -= diffA;

    if (f.scoreA > f.scoreB) {
      rowA.wins += 1;
      rowA.points += 3;
      rowB.losses += 1;
    } else if (f.scoreB > f.scoreA) {
      rowB.wins += 1;
      rowB.points += 3;
      rowA.losses += 1;
    } else {
      rowA.points += 1;
      rowB.points += 1;
    }

    const low = Math.min(f.scoreA, f.scoreB);
    const high = Math.max(f.scoreA, f.scoreB);
    recordedSeriesSignatures.add(`${buildTeamPairKey(f.teamAId, f.teamBId)}::${low}-${high}`);
  }

  for (const s of seriesList) {
    if (!s.isCompleted) continue;
    if (s.fixtureId && matchedFixtureIds.has(s.fixtureId)) continue;
    const rowA = stats.get(s.teamAId);
    const rowB = stats.get(s.teamBId);
    if (!rowA || !rowB) continue;

    // If a fixture in fixtures exists with a non-group stage explicitly assigned (e.g. Playoff Final), skip for group standings
    if (s.fixtureId) {
      const refFix = fixtures.find((f) => f.id === s.fixtureId);
      if (refFix?.stageGroup && refFix.stageGroup.trim().toLowerCase() !== normalizedGroupName) {
        continue;
      }
    }

    const low = Math.min(s.scoreA, s.scoreB);
    const high = Math.max(s.scoreA, s.scoreB);
    const sig = `${buildTeamPairKey(s.teamAId, s.teamBId)}::${low}-${high}`;
    if (recordedSeriesSignatures.has(sig)) continue;
    recordedSeriesSignatures.add(sig);

    const historyRounds = computeSeriesRoundTotalsFromHistory(s.seriesId, s.teamAId, s.teamBId, matchHistory);
    const diffA = historyRounds ? historyRounds.roundsA - historyRounds.roundsB : s.scoreA - s.scoreB;

    rowA.played += 1;
    rowB.played += 1;
    rowA.roundDiff += diffA;
    rowB.roundDiff -= diffA;

    if (s.scoreA > s.scoreB) {
      rowA.wins += 1;
      rowA.points += 3;
      rowB.losses += 1;
    } else if (s.scoreB > s.scoreA) {
      rowB.wins += 1;
      rowB.points += 3;
      rowA.losses += 1;
    } else {
      rowA.points += 1;
      rowB.points += 1;
    }
  }

  const overrides = options?.overrides;
  if (overrides) {
    for (const [teamId, entry] of stats.entries()) {
      const ov = overrides[teamId];
      if (!ov) continue;
      if (typeof ov.played === 'number' && Number.isFinite(ov.played)) entry.played = ov.played;
      if (typeof ov.wins === 'number' && Number.isFinite(ov.wins)) entry.wins = ov.wins;
      if (typeof ov.losses === 'number' && Number.isFinite(ov.losses)) entry.losses = ov.losses;
      if (typeof ov.roundDiff === 'number' && Number.isFinite(ov.roundDiff)) entry.roundDiff = ov.roundDiff;
      if (typeof ov.points === 'number' && Number.isFinite(ov.points)) entry.points = ov.points;
    }
  }

  const sorted = Array.from(stats.entries())
    .map(([teamId, s]) => ({
      team: teamById.get(teamId)!,
      ...s,
    }))
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.roundDiff !== a.roundDiff) return b.roundDiff - a.roundDiff;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.team.name.localeCompare(b.team.name);
    });

  return sorted.map((entry, idx) => ({
    rank: idx + 1,
    team: entry.team,
    played: entry.played,
    wins: entry.wins,
    losses: entry.losses,
    roundDiff: entry.roundDiff,
    points: entry.points,
    advances: idx + 1 <= Math.max(0, group.advanceCount),
  }));
}

function resolveWinnerFromNode(
  node: Pick<PlayoffMatchNode, 'status' | 'scoreA' | 'scoreB' | 'teamA' | 'teamB'>,
): TeamMetadata | null {
  if (node.status !== 'COMPLETED' || node.scoreA === undefined || node.scoreB === undefined) {
    return null;
  }
  if (node.scoreA > node.scoreB) return node.teamA ?? null;
  if (node.scoreB > node.scoreA) return node.teamB ?? null;
  return null;
}

function resolveLoserFromNode(
  node: Pick<PlayoffMatchNode, 'status' | 'scoreA' | 'scoreB' | 'teamA' | 'teamB'>,
): TeamMetadata | null {
  if (node.status !== 'COMPLETED' || node.scoreA === undefined || node.scoreB === undefined) {
    return null;
  }
  if (node.scoreA > node.scoreB) return node.teamB ?? null;
  if (node.scoreB > node.scoreA) return node.teamA ?? null;
  return null;
}

function findMatchingSeriesForTeams(
  teamAId: string | undefined,
  teamBId: string | undefined,
  fixtureId: string | undefined,
  matchHistory?: MatchHistoryDatabase,
) {
  if (!matchHistory?.series) return null;
  const entries = Object.values(matchHistory.series).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  if (fixtureId) {
    const byFixture = entries.find((s) => s.fixtureId === fixtureId);
    if (byFixture) return byFixture;
  }
  if (teamAId && teamBId) {
    return (
      entries.find(
        (s) =>
          (s.teamAId === teamAId && s.teamBId === teamBId) ||
          (s.teamAId === teamBId && s.teamBId === teamAId),
      ) ?? null
    );
  }
  return null;
}

/** Builds Quarterfinal -> Semifinal -> Grand Final Playoff Bracket (4-team or 8-team Single Elimination) from fixtures + matchHistory + overrides */
export function buildPlayoffBracket(
  fixtures: FixtureItem[],
  teams: TeamMetadata[],
  activeFixtureId: string | null,
  matchConfig: MatchConfig,
  options?: {
    bracketMode?: 'SINGLE_ELIM_4' | 'SINGLE_ELIM_8';
    matchHistory?: MatchHistoryDatabase;
    overrides?: Record<string, BracketMatchOverride>;
  },
): {
  quarterfinals: PlayoffMatchNode[];
  semifinals: PlayoffMatchNode[];
  grandFinal: PlayoffMatchNode;
} {
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const sorted = [...fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const mode = options?.bracketMode ?? 'SINGLE_ELIM_8';
  const matchHistory = options?.matchHistory;
  const overrides = options?.overrides;

  const classify = (f: FixtureItem): 'QUARTERFINAL' | 'SEMIFINAL' | 'GRAND_FINAL' | null => {
    const label = `${f.stageGroup ?? ''} ${f.stageSubtitle ?? ''}`.toLowerCase();
    if (label.includes('grand') || (label.includes('final') && !label.includes('semi') && !label.includes('quarter'))) {
      return 'GRAND_FINAL';
    }
    if (label.includes('semi')) return 'SEMIFINAL';
    if (label.includes('quarter')) return 'QUARTERFINAL';
    return null;
  };

  const qfFixtures = sorted.filter((f) => classify(f) === 'QUARTERFINAL');
  const sfFixtures = sorted.filter((f) => classify(f) === 'SEMIFINAL');
  const gfFixtures = sorted.filter((f) => classify(f) === 'GRAND_FINAL');

  const isFixtureOnHud = (f?: FixtureItem): boolean => {
    if (!f) return false;
    if (activeFixtureId && f.id === activeFixtureId) return true;
    if (!matchConfig.teamAId || !matchConfig.teamBId) return false;
    return (
      (f.teamAId === matchConfig.teamAId && f.teamBId === matchConfig.teamBId) ||
      (f.teamAId === matchConfig.teamBId && f.teamBId === matchConfig.teamAId)
    );
  };

  const toNode = (
    stage: PlayoffMatchNode['stage'],
    idx: number,
    defaultLabel: string,
    f?: FixtureItem,
    fallbackTeamA: TeamMetadata | null = null,
    fallbackTeamB: TeamMetadata | null = null,
  ): PlayoffMatchNode => {
    const slotKey = `${stage}-${idx + 1}`;
    const nodeId = f?.id ?? slotKey;
    const ov = overrides?.[slotKey] ?? (f?.id ? overrides?.[f.id] : undefined);

    let teamA = (f ? teamById.get(f.teamAId) : undefined) ?? fallbackTeamA;
    let teamB = (f ? teamById.get(f.teamBId) : undefined) ?? fallbackTeamB;

    if (ov?.teamAId !== undefined) {
      teamA = ov.teamAId ? teamById.get(ov.teamAId) ?? null : null;
    }
    if (ov?.teamBId !== undefined) {
      teamB = ov.teamBId ? teamById.get(ov.teamBId) ?? null : null;
    }

    let scoreA = f?.scoreA;
    let scoreB = f?.scoreB;
    let status: FixtureItem['status'] = f?.status ?? 'SCHEDULED';

    if (teamA && teamB) {
      const matchedSeries = findMatchingSeriesForTeams(teamA.id, teamB.id, f?.id, matchHistory);
      if (matchedSeries && (status !== 'COMPLETED' || scoreA === undefined || scoreB === undefined)) {
        const direct = matchedSeries.teamAId === teamA.id;
        scoreA = direct ? matchedSeries.scoreA : matchedSeries.scoreB;
        scoreB = direct ? matchedSeries.scoreB : matchedSeries.scoreA;
        if (matchedSeries.isCompleted) {
          status = 'COMPLETED';
        }
      }
    }

    if (typeof ov?.scoreA === 'number') scoreA = ov.scoreA;
    if (typeof ov?.scoreB === 'number') scoreB = ov.scoreB;
    if (ov?.status) status = ov.status;

    const activePairMatch =
      !f &&
      Boolean(
        teamA &&
          teamB &&
          matchConfig.teamAId &&
          matchConfig.teamBId &&
          ((teamA.id === matchConfig.teamAId && teamB.id === matchConfig.teamBId) ||
            (teamA.id === matchConfig.teamBId && teamB.id === matchConfig.teamAId)),
      );

    return {
      id: nodeId,
      stage,
      label: (ov?.label?.trim() || f?.stageSubtitle || defaultLabel),
      teamA,
      teamB,
      scoreA,
      scoreB,
      status,
      fixtureId: f?.id,
      isOnHud: status === 'LIVE' || isFixtureOnHud(f) || activePairMatch,
    };
  };

  const quarterfinals: PlayoffMatchNode[] =
    mode === 'SINGLE_ELIM_4'
      ? []
      : Array.from({ length: 4 }).map((_, i) =>
          toNode('QUARTERFINAL', i, `QUARTERFINAL ${i + 1}`, qfFixtures[i]),
        );

  const qfWinners = quarterfinals.map((node) => resolveWinnerFromNode(node));

  const semifinals: PlayoffMatchNode[] = [0, 1].map((i) =>
    toNode(
      'SEMIFINAL',
      i,
      `SEMIFINAL ${i + 1}`,
      sfFixtures[i],
      mode === 'SINGLE_ELIM_8' ? qfWinners[i * 2] ?? null : null,
      mode === 'SINGLE_ELIM_8' ? qfWinners[i * 2 + 1] ?? null : null,
    ),
  );

  const sfWinners = semifinals.map((node) => resolveWinnerFromNode(node));
  const grandFinal = toNode(
    'GRAND_FINAL',
    0,
    'GRAND FINAL',
    gfFixtures[0],
    sfWinners[0] ?? null,
    sfWinners[1] ?? null,
  );

  return { quarterfinals, semifinals, grandFinal };
}

/** Builds 5-match GSL double-elimination brackets per group (M1/M2 Opening -> M3 Winners [1st Seed] & M4 Elimination [Eliminated] -> M5 Decider [2nd Seed]) */
export function buildGslGroupBrackets(
  groups: TournamentGroup[],
  teams: TeamMetadata[],
  fixtures: FixtureItem[],
  activeFixtureId: string | null,
  matchConfig: MatchConfig,
  options?: {
    matchHistory?: MatchHistoryDatabase;
    overrides?: Record<string, BracketMatchOverride>;
  },
): GslGroupBracket[] {
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const sortedFixtures = [...fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const matchHistory = options?.matchHistory;
  const overrides = options?.overrides;

  return groups.map((group) => {
    const groupTeamIds = group.teamIds.filter((id) => teamById.has(id));
    const groupTeamSet = new Set(groupTeamIds);
    const normalizedGroupName = group.name.trim().toLowerCase();
    const usedFixtureIds = new Set<string>();

    const groupFixtures = sortedFixtures.filter((f) => {
      const stageStr = `${f.stageGroup ?? ''} ${f.stageSubtitle ?? ''}`.trim().toLowerCase();
      if (stageStr.includes(normalizedGroupName)) return true;
      return !f.stageGroup && groupTeamSet.has(f.teamAId) && groupTeamSet.has(f.teamBId);
    });

    const pickFixtureForSlot = (
      keywords: string[],
      teamA: TeamMetadata | null,
      teamB: TeamMetadata | null,
    ): FixtureItem | undefined => {
      if (keywords.length > 0) {
        const byKeyword = groupFixtures.find((f) => {
          if (usedFixtureIds.has(f.id)) return false;
          const label = `${f.stageSubtitle ?? ''} ${f.broadcastHeadline ?? ''}`.toLowerCase();
          return keywords.some((kw) => label.includes(kw));
        });
        if (byKeyword) {
          usedFixtureIds.add(byKeyword.id);
          return byKeyword;
        }
      }
      if (teamA && teamB) {
        const byTeams = groupFixtures.find(
          (f) =>
            !usedFixtureIds.has(f.id) &&
            ((f.teamAId === teamA.id && f.teamBId === teamB.id) ||
              (f.teamAId === teamB.id && f.teamBId === teamA.id)),
        );
        if (byTeams) {
          usedFixtureIds.add(byTeams.id);
          return byTeams;
        }
      }
      return undefined;
    };

    const buildGslNode = (params: {
      slotCode: GslMatchSlotCode;
      stage: GslMatchNode['stage'];
      defaultLabel: string;
      keywords: string[];
      seedTeamA: TeamMetadata | null;
      seedTeamB: TeamMetadata | null;
      outcomeBadge?: string;
    }): GslMatchNode => {
      const nodeId = `gsl-${group.id}-${params.slotCode.toLowerCase()}`;
      const ov = overrides?.[nodeId];

      let teamA = params.seedTeamA;
      let teamB = params.seedTeamB;
      if (ov?.teamAId !== undefined) {
        teamA = ov.teamAId ? teamById.get(ov.teamAId) ?? null : null;
      }
      if (ov?.teamBId !== undefined) {
        teamB = ov.teamBId ? teamById.get(ov.teamBId) ?? null : null;
      }

      const matchedFixture = pickFixtureForSlot(params.keywords, teamA, teamB);
      if (matchedFixture) {
        if (ov?.teamAId === undefined && !teamA) {
          teamA = teamById.get(matchedFixture.teamAId) ?? null;
        }
        if (ov?.teamBId === undefined && !teamB) {
          teamB = teamById.get(matchedFixture.teamBId) ?? null;
        }
      }

      let scoreA = matchedFixture?.scoreA;
      let scoreB = matchedFixture?.scoreB;
      if (
        matchedFixture &&
        teamA &&
        teamB &&
        matchedFixture.teamAId === teamB.id &&
        matchedFixture.teamBId === teamA.id
      ) {
        scoreA = matchedFixture.scoreB;
        scoreB = matchedFixture.scoreA;
      }
      let status: FixtureItem['status'] = matchedFixture?.status ?? 'SCHEDULED';

      if (teamA && teamB) {
        const matchedSeries = findMatchingSeriesForTeams(
          teamA.id,
          teamB.id,
          matchedFixture?.id,
          matchHistory,
        );
        if (matchedSeries && (status !== 'COMPLETED' || scoreA === undefined || scoreB === undefined)) {
          const direct = matchedSeries.teamAId === teamA.id;
          scoreA = direct ? matchedSeries.scoreA : matchedSeries.scoreB;
          scoreB = direct ? matchedSeries.scoreB : matchedSeries.scoreA;
          if (matchedSeries.isCompleted) {
            status = 'COMPLETED';
          }
        }
      }

      if (typeof ov?.scoreA === 'number') scoreA = ov.scoreA;
      if (typeof ov?.scoreB === 'number') scoreB = ov.scoreB;
      if (ov?.status) status = ov.status;

      const winnerTeam = resolveWinnerFromNode({ status, scoreA, scoreB, teamA, teamB });
      const loserTeam = resolveLoserFromNode({ status, scoreA, scoreB, teamA, teamB });

      const activePairMatch =
        status !== 'COMPLETED' &&
        Boolean(
          teamA &&
            teamB &&
            matchConfig.teamAId &&
            matchConfig.teamBId &&
            ((teamA.id === matchConfig.teamAId && teamB.id === matchConfig.teamBId) ||
              (teamA.id === matchConfig.teamBId && teamB.id === matchConfig.teamAId)),
        );

      const isOnHud =
        status === 'LIVE' ||
        Boolean(activeFixtureId && matchedFixture?.id === activeFixtureId) ||
        activePairMatch;

      return {
        id: nodeId,
        slotCode: params.slotCode,
        stage: params.stage,
        label: ov?.label?.trim() || params.defaultLabel,
        teamA,
        teamB,
        scoreA,
        scoreB,
        status,
        fixtureId: matchedFixture?.id,
        isOnHud,
        winnerTeamId: winnerTeam?.id ?? null,
        loserTeamId: loserTeam?.id ?? null,
        outcomeBadge: params.outcomeBadge,
      };
    };

    const m1 = buildGslNode({
      slotCode: 'M1',
      stage: 'OPENING',
      defaultLabel: 'OPENING A',
      keywords: ['opening 1', 'opening a', 'm1'],
      seedTeamA: groupTeamIds[0] ? teamById.get(groupTeamIds[0]) ?? null : null,
      seedTeamB: groupTeamIds[1] ? teamById.get(groupTeamIds[1]) ?? null : null,
    });

    const m2 = buildGslNode({
      slotCode: 'M2',
      stage: 'OPENING',
      defaultLabel: 'OPENING B',
      keywords: ['opening 2', 'opening b', 'm2'],
      seedTeamA: groupTeamIds[2] ? teamById.get(groupTeamIds[2]) ?? null : null,
      seedTeamB: groupTeamIds[3] ? teamById.get(groupTeamIds[3]) ?? null : null,
    });

    const m1Winner = m1.winnerTeamId ? teamById.get(m1.winnerTeamId) ?? null : null;
    const m2Winner = m2.winnerTeamId ? teamById.get(m2.winnerTeamId) ?? null : null;
    const m1Loser = m1.loserTeamId ? teamById.get(m1.loserTeamId) ?? null : null;
    const m2Loser = m2.loserTeamId ? teamById.get(m2.loserTeamId) ?? null : null;

    const winnersMatch = buildGslNode({
      slotCode: 'M3',
      stage: 'WINNERS',
      defaultLabel: "WINNERS'",
      keywords: ['winner', 'm3'],
      seedTeamA: m1Winner,
      seedTeamB: m2Winner,
      outcomeBadge: '1ST SEED',
    });

    const elimMatch = buildGslNode({
      slotCode: 'M4',
      stage: 'ELIMINATION',
      defaultLabel: 'ELIMINATION',
      keywords: ['elim', 'loser', 'm4'],
      seedTeamA: m1Loser,
      seedTeamB: m2Loser,
      outcomeBadge: 'ELIMINATED',
    });

    const winnersLoser = winnersMatch.loserTeamId
      ? teamById.get(winnersMatch.loserTeamId) ?? null
      : null;
    const elimWinner = elimMatch.winnerTeamId
      ? teamById.get(elimMatch.winnerTeamId) ?? null
      : null;

    const deciderMatch = buildGslNode({
      slotCode: 'M5',
      stage: 'DECIDER',
      defaultLabel: 'DECIDER',
      keywords: ['decider', 'm5'],
      seedTeamA: winnersLoser,
      seedTeamB: elimWinner,
      outcomeBadge: '2ND SEED',
    });

    return {
      group,
      m1,
      m2,
      winnersMatch,
      elimMatch,
      deciderMatch,
      firstSeedTeam: winnersMatch.winnerTeamId
        ? teamById.get(winnersMatch.winnerTeamId) ?? null
        : null,
      secondSeedTeam: deciderMatch.winnerTeamId
        ? teamById.get(deciderMatch.winnerTeamId) ?? null
        : null,
    };
  });
}

// ── LIQUIPEDIA-STYLE ROUND-ROBIN CROSSTABLE / STAIRCASE MATRIX ──

export interface RoundRobinMatrixCell {
  kind: 'DIAGONAL' | 'MATCH';
  nodeId: string;
  rowTeamId: string;
  colTeamId: string;
  scoreFor?: number;
  scoreAgainst?: number;
  status: FixtureItem['status'];
  outcome: 'WIN' | 'LOSS' | 'DRAW' | 'PENDING';
  isOnHud: boolean;
}

export interface RoundRobinGroupMatrix {
  group: TournamentGroup;
  standings: GroupStandingRow[];
  cells: RoundRobinMatrixCell[][];
}

export function buildRoundRobinMatrix(
  groups: TournamentGroup[],
  teams: TeamMetadata[],
  fixtures: FixtureItem[],
  activeFixtureId: string | null,
  matchConfig: MatchConfig,
  options?: {
    matchHistory?: MatchHistoryDatabase;
    standingsOverrides?: Record<string, Record<string, StandingsTeamOverride>>;
    overrides?: Record<string, BracketMatchOverride>;
  },
): RoundRobinGroupMatrix[] {
  const effectiveGroups: TournamentGroup[] =
    groups.length > 0
      ? groups
      : [
          {
            id: 'group-default',
            name: 'Group Stage',
            teamIds: teams.slice(0, 8).map((t) => t.id),
            advanceCount: 2,
          },
        ];

  const matchHistory = options?.matchHistory;
  const overrides = options?.overrides;
  const standingsByGroup = effectiveGroups.map((group) => ({
    group,
    rows: computeGroupStandings(group, teams, fixtures, {
      matchHistory,
      overrides: options?.standingsOverrides?.[group.id],
    }),
  }));

  const sortedFixtures = [...fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  return standingsByGroup.map(({ group, rows }) => {
    const cells: RoundRobinMatrixCell[][] = rows.map((rowA, rIdx) =>
      rows.map((rowB, cIdx) => {
        if (rIdx === cIdx) {
          return {
            kind: 'DIAGONAL',
            nodeId: `rr-${group.id}-diag-${rowA.team.id}`,
            rowTeamId: rowA.team.id,
            colTeamId: rowB.team.id,
            status: 'SCHEDULED',
            outcome: 'PENDING',
            isOnHud: false,
          };
        }

        const [firstId, secondId] =
          rowA.team.id < rowB.team.id
            ? [rowA.team.id, rowB.team.id]
            : [rowB.team.id, rowA.team.id];
        const pairNodeId = `rr-${group.id}-${firstId}__${secondId}`;
        const ov = overrides?.[pairNodeId];

        const matchedFixture = sortedFixtures.find(
          (f) =>
            (f.teamAId === rowA.team.id && f.teamBId === rowB.team.id) ||
            (f.teamAId === rowB.team.id && f.teamBId === rowA.team.id),
        );

        let scoreFor: number | undefined;
        let scoreAgainst: number | undefined;
        let status: FixtureItem['status'] = matchedFixture?.status ?? 'SCHEDULED';

        if (matchedFixture) {
          const direct = matchedFixture.teamAId === rowA.team.id;
          scoreFor = direct ? matchedFixture.scoreA : matchedFixture.scoreB;
          scoreAgainst = direct ? matchedFixture.scoreB : matchedFixture.scoreA;
        }

        const matchedSeries = findMatchingSeriesForTeams(
          rowA.team.id,
          rowB.team.id,
          matchedFixture?.id,
          matchHistory,
        );
        if (
          matchedSeries &&
          (status !== 'COMPLETED' || scoreFor === undefined || scoreAgainst === undefined)
        ) {
          const direct = matchedSeries.teamAId === rowA.team.id;
          scoreFor = direct ? matchedSeries.scoreA : matchedSeries.scoreB;
          scoreAgainst = direct ? matchedSeries.scoreB : matchedSeries.scoreA;
          if (matchedSeries.isCompleted) {
            status = 'COMPLETED';
          }
        }

        if (ov) {
          const ovDirect = firstId === rowA.team.id;
          if (typeof ov.scoreA === 'number') {
            if (ovDirect) scoreFor = ov.scoreA;
            else scoreAgainst = ov.scoreA;
          }
          if (typeof ov.scoreB === 'number') {
            if (ovDirect) scoreAgainst = ov.scoreB;
            else scoreFor = ov.scoreB;
          }
          if (ov.status) status = ov.status;
        }

        const isActivePair =
          Boolean(activeFixtureId && matchedFixture?.id === activeFixtureId) ||
          Boolean(
            matchConfig.teamAId &&
              matchConfig.teamBId &&
              ((matchConfig.teamAId === rowA.team.id && matchConfig.teamBId === rowB.team.id) ||
                (matchConfig.teamAId === rowB.team.id && matchConfig.teamBId === rowA.team.id)),
          );

        let outcome: RoundRobinMatrixCell['outcome'] = 'PENDING';
        if (
          (status === 'COMPLETED' || status === 'LIVE') &&
          scoreFor !== undefined &&
          scoreAgainst !== undefined
        ) {
          if (scoreFor > scoreAgainst) outcome = 'WIN';
          else if (scoreAgainst > scoreFor) outcome = 'LOSS';
          else outcome = 'DRAW';
        }

        return {
          kind: 'MATCH',
          nodeId: pairNodeId,
          rowTeamId: rowA.team.id,
          colTeamId: rowB.team.id,
          scoreFor,
          scoreAgainst,
          status,
          outcome,
          isOnHud: status === 'LIVE' || isActivePair,
        };
      }),
    );

    return {
      group,
      standings: rows,
      cells,
    };
  });
}

// ── 8-TEAM DOUBLE ELIMINATION BRACKET (UPPER + LOWER + GRAND FINAL) ──

export type DoubleElimStageCode =
  | 'UB_QF'
  | 'UB_SF'
  | 'UB_FINAL'
  | 'LB_R1'
  | 'LB_R2'
  | 'LB_SF'
  | 'LB_FINAL'
  | 'GRAND_FINAL';

export interface DoubleElimMatchNode {
  id: string;
  stage: DoubleElimStageCode;
  bracket: 'UPPER' | 'LOWER' | 'GRAND_FINAL';
  label: string;
  teamA: TeamMetadata | null;
  teamB: TeamMetadata | null;
  scoreA?: number;
  scoreB?: number;
  status: FixtureItem['status'];
  fixtureId?: string;
  isOnHud: boolean;
  winnerTeamId: string | null;
  loserTeamId: string | null;
}

export interface DoubleElimBracketModel {
  upperQuarterfinals: DoubleElimMatchNode[];
  upperSemifinals: DoubleElimMatchNode[];
  upperFinal: DoubleElimMatchNode;
  lowerRound1: DoubleElimMatchNode[];
  lowerRound2: DoubleElimMatchNode[];
  lowerSemifinal: DoubleElimMatchNode;
  lowerFinal: DoubleElimMatchNode;
  grandFinal: DoubleElimMatchNode;
  allNodes: DoubleElimMatchNode[];
}

export function buildDoubleElimBracket(
  fixtures: FixtureItem[],
  teams: TeamMetadata[],
  activeFixtureId: string | null,
  matchConfig: MatchConfig,
  options?: {
    matchHistory?: MatchHistoryDatabase;
    overrides?: Record<string, BracketMatchOverride>;
  },
): DoubleElimBracketModel {
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const sortedFixtures = [...fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const matchHistory = options?.matchHistory;
  const overrides = options?.overrides;
  const usedFixtureIds = new Set<string>();

  const seededTeams = teams.slice(0, 8);
  const seedAt = (oneBased: number): TeamMetadata | null => seededTeams[oneBased - 1] ?? null;

  const pickFixture = (
    keywords: string[],
    teamA: TeamMetadata | null,
    teamB: TeamMetadata | null,
  ): FixtureItem | undefined => {
    if (keywords.length > 0) {
      const byKw = sortedFixtures.find((f) => {
        if (usedFixtureIds.has(f.id)) return false;
        const txt = `${f.stageGroup ?? ''} ${f.stageSubtitle ?? ''} ${f.broadcastHeadline ?? ''}`.toLowerCase();
        return keywords.some((kw) => txt.includes(kw));
      });
      if (byKw) {
        usedFixtureIds.add(byKw.id);
        return byKw;
      }
    }
    if (teamA && teamB) {
      const byTeams = sortedFixtures.find(
        (f) =>
          !usedFixtureIds.has(f.id) &&
          ((f.teamAId === teamA.id && f.teamBId === teamB.id) ||
            (f.teamAId === teamB.id && f.teamBId === teamA.id)),
      );
      if (byTeams) {
        usedFixtureIds.add(byTeams.id);
        return byTeams;
      }
    }
    return undefined;
  };

  const buildNode = (params: {
    id: string;
    stage: DoubleElimStageCode;
    bracket: DoubleElimMatchNode['bracket'];
    defaultLabel: string;
    keywords: string[];
    seedTeamA: TeamMetadata | null;
    seedTeamB: TeamMetadata | null;
  }): DoubleElimMatchNode => {
    const ov = overrides?.[params.id];
    let teamA = params.seedTeamA;
    let teamB = params.seedTeamB;
    if (ov?.teamAId !== undefined) {
      teamA = ov.teamAId ? teamById.get(ov.teamAId) ?? null : null;
    }
    if (ov?.teamBId !== undefined) {
      teamB = ov.teamBId ? teamById.get(ov.teamBId) ?? null : null;
    }

    const f = pickFixture(params.keywords, teamA, teamB);
    if (f) {
      if (ov?.teamAId === undefined && !teamA) teamA = teamById.get(f.teamAId) ?? null;
      if (ov?.teamBId === undefined && !teamB) teamB = teamById.get(f.teamBId) ?? null;
    }

    let scoreA = f?.scoreA;
    let scoreB = f?.scoreB;
    if (f && teamA && teamB && f.teamAId === teamB.id && f.teamBId === teamA.id) {
      scoreA = f.scoreB;
      scoreB = f.scoreA;
    }
    let status: FixtureItem['status'] = f?.status ?? 'SCHEDULED';

    if (teamA && teamB) {
      const matchedSeries = findMatchingSeriesForTeams(teamA.id, teamB.id, f?.id, matchHistory);
      if (matchedSeries && (status !== 'COMPLETED' || scoreA === undefined || scoreB === undefined)) {
        const direct = matchedSeries.teamAId === teamA.id;
        scoreA = direct ? matchedSeries.scoreA : matchedSeries.scoreB;
        scoreB = direct ? matchedSeries.scoreB : matchedSeries.scoreA;
        if (matchedSeries.isCompleted) status = 'COMPLETED';
      }
    }

    if (typeof ov?.scoreA === 'number') scoreA = ov.scoreA;
    if (typeof ov?.scoreB === 'number') scoreB = ov.scoreB;
    if (ov?.status) status = ov.status;

    const winnerTeam =
      status === 'COMPLETED' && teamA && teamB && scoreA !== undefined && scoreB !== undefined
        ? scoreA > scoreB
          ? teamA
          : scoreB > scoreA
          ? teamB
          : null
        : null;
    const loserTeam =
      winnerTeam && teamA && teamB ? (winnerTeam.id === teamA.id ? teamB : teamA) : null;

    const isOnHud =
      status === 'LIVE' ||
      Boolean(activeFixtureId && f?.id === activeFixtureId) ||
      Boolean(
        teamA &&
          teamB &&
          matchConfig.teamAId &&
          matchConfig.teamBId &&
          ((teamA.id === matchConfig.teamAId && teamB.id === matchConfig.teamBId) ||
            (teamA.id === matchConfig.teamBId && teamB.id === matchConfig.teamAId)),
      );

    return {
      id: params.id,
      stage: params.stage,
      bracket: params.bracket,
      label: ov?.label?.trim() || params.defaultLabel,
      teamA,
      teamB,
      scoreA,
      scoreB,
      status,
      fixtureId: f?.id,
      isOnHud,
      winnerTeamId: winnerTeam?.id ?? null,
      loserTeamId: loserTeam?.id ?? null,
    };
  };

  const getTeam = (id: string | null): TeamMetadata | null => (id ? teamById.get(id) ?? null : null);

  // Upper Bracket QF (standard 8-team seeding: 1v8, 4v5, 2v7, 3v6)
  const ubQfPairs: Array<[number, number]> = [
    [1, 8],
    [4, 5],
    [2, 7],
    [3, 6],
  ];
  const upperQuarterfinals = ubQfPairs.map(([sA, sB], idx) =>
    buildNode({
      id: `de-ub-qf-${idx + 1}`,
      stage: 'UB_QF',
      bracket: 'UPPER',
      defaultLabel: `UB QF ${idx + 1}`,
      keywords: [`ub qf ${idx + 1}`, `upper qf ${idx + 1}`, `upper quarterfinal ${idx + 1}`],
      seedTeamA: seedAt(sA),
      seedTeamB: seedAt(sB),
    }),
  );

  const upperSemifinals = [0, 1].map((idx) =>
    buildNode({
      id: `de-ub-sf-${idx + 1}`,
      stage: 'UB_SF',
      bracket: 'UPPER',
      defaultLabel: `UB SF ${idx + 1}`,
      keywords: [`ub sf ${idx + 1}`, `upper sf ${idx + 1}`, `upper semifinal ${idx + 1}`],
      seedTeamA: getTeam(upperQuarterfinals[idx * 2].winnerTeamId),
      seedTeamB: getTeam(upperQuarterfinals[idx * 2 + 1].winnerTeamId),
    }),
  );

  const upperFinal = buildNode({
    id: 'de-ub-final',
    stage: 'UB_FINAL',
    bracket: 'UPPER',
    defaultLabel: 'UB FINAL',
    keywords: ['ub final', 'upper final', 'upper bracket final'],
    seedTeamA: getTeam(upperSemifinals[0].winnerTeamId),
    seedTeamB: getTeam(upperSemifinals[1].winnerTeamId),
  });

  // Lower Bracket R1: Losers of UB QF1/QF2 and UB QF3/QF4
  const lowerRound1 = [0, 1].map((idx) =>
    buildNode({
      id: `de-lb-r1-${idx + 1}`,
      stage: 'LB_R1',
      bracket: 'LOWER',
      defaultLabel: `LB R1-${idx + 1}`,
      keywords: [`lb r1 ${idx + 1}`, `lower r1 ${idx + 1}`, `lower round 1 ${idx + 1}`],
      seedTeamA: getTeam(upperQuarterfinals[idx * 2].loserTeamId),
      seedTeamB: getTeam(upperQuarterfinals[idx * 2 + 1].loserTeamId),
    }),
  );

  // Lower Bracket R2: Crossed UB SF losers vs LB R1 winners to avoid immediate rematches
  const lowerRound2 = [0, 1].map((idx) =>
    buildNode({
      id: `de-lb-r2-${idx + 1}`,
      stage: 'LB_R2',
      bracket: 'LOWER',
      defaultLabel: `LB R2-${idx + 1}`,
      keywords: [`lb r2 ${idx + 1}`, `lower r2 ${idx + 1}`, `lower quarterfinal ${idx + 1}`],
      seedTeamA: getTeam(upperSemifinals[1 - idx].loserTeamId),
      seedTeamB: getTeam(lowerRound1[idx].winnerTeamId),
    }),
  );

  const lowerSemifinal = buildNode({
    id: 'de-lb-sf',
    stage: 'LB_SF',
    bracket: 'LOWER',
    defaultLabel: 'LB SEMI',
    keywords: ['lb semi', 'lb sf', 'lower semifinal'],
    seedTeamA: getTeam(lowerRound2[0].winnerTeamId),
    seedTeamB: getTeam(lowerRound2[1].winnerTeamId),
  });

  const lowerFinal = buildNode({
    id: 'de-lb-final',
    stage: 'LB_FINAL',
    bracket: 'LOWER',
    defaultLabel: 'LB FINAL',
    keywords: ['lb final', 'lower final', 'consolidation final'],
    seedTeamA: getTeam(upperFinal.loserTeamId),
    seedTeamB: getTeam(lowerSemifinal.winnerTeamId),
  });

  const grandFinal = buildNode({
    id: 'de-grand-final',
    stage: 'GRAND_FINAL',
    bracket: 'GRAND_FINAL',
    defaultLabel: 'GRAND FINAL',
    keywords: ['grand final', 'championship final'],
    seedTeamA: getTeam(upperFinal.winnerTeamId),
    seedTeamB: getTeam(lowerFinal.winnerTeamId),
  });

  return {
    upperQuarterfinals,
    upperSemifinals,
    upperFinal,
    lowerRound1,
    lowerRound2,
    lowerSemifinal,
    lowerFinal,
    grandFinal,
    allNodes: [
      ...upperQuarterfinals,
      ...upperSemifinals,
      upperFinal,
      ...lowerRound1,
      ...lowerRound2,
      lowerSemifinal,
      lowerFinal,
      grandFinal,
    ],
  };
}

// ── MAJOR-STYLE SWISS STAGE ENGINE (8-TEAM & 16-TEAM WITH BUCHHOLZ SEEDING & AUTO NEXT-ROUND PAIRING) ──

export interface SwissTeamStanding {
  team: TeamMetadata;
  initialSeed: number;
  liveSeed: number;
  seedDelta: number;
  wins: number;
  losses: number;
  buchholz: number;
  roundDiff: number;
  recordLabel: string;
  status: 'QUALIFIED' | 'ACTIVE' | 'ELIMINATED';
  history: Array<{
    round: number;
    opponentId: string;
    opponentShort: string;
    result: 'W' | 'L';
    scoreText: string;
  }>;
}

export interface SwissMatchNode {
  id: string;
  round: number;
  bucketLabel: string;
  label: string;
  teamA: TeamMetadata | null;
  teamB: TeamMetadata | null;
  seedA: number | null;
  seedB: number | null;
  scoreA?: number;
  scoreB?: number;
  status: FixtureItem['status'];
  fixtureId?: string;
  isOnHud: boolean;
  winnerTeamId: string | null;
  loserTeamId: string | null;
  isAutoCalculated: boolean;
  isEliminationMatch: boolean;
  isAdvancementMatch: boolean;
}

export interface SwissRoundView {
  round: number;
  matches: SwissMatchNode[];
  isCompleted: boolean;
  isActive: boolean;
  postRoundStandings: SwissTeamStanding[];
}

export interface SwissRecordBucket {
  recordLabel: string;
  wins: number;
  losses: number;
  kind: 'QUALIFIED' | 'ACTIVE' | 'ELIMINATED';
  teams: SwissTeamStanding[];
}

export interface SwissTournamentModel {
  teamCount: 8 | 16;
  winsToQualify: number;
  lossesToEliminate: number;
  totalRounds: number;
  currentRound: number;
  completedRounds: number;
  nextRoundNumber: number | null;
  nextRoundMatches: SwissMatchNode[];
  rounds: SwissRoundView[];
  standings: SwissTeamStanding[];
  buckets: SwissRecordBucket[];
  allNodes: SwissMatchNode[];
}

function pairSwissPoolNoRematch(
  orderedTeamIds: string[],
  playedPairs: ReadonlySet<string>,
): Array<[string, string]> {
  const makePairKey = (a: string, b: string) => (a < b ? `${a}__${b}` : `${b}__${a}`);

  // Valve Major Buchholz pairing: recursively match highest remaining seed against
  // lowest remaining seed that has not been played before (backtracking if needed).
  const solve = (remaining: string[], allowRematch: boolean): Array<[string, string]> | null => {
    if (remaining.length === 0) return [];
    if (remaining.length === 1) return null;
    const high = remaining[0];
    // Iterate from lowest seed upward (Major standard: #1 vs lowest available seed)
    for (let i = remaining.length - 1; i >= 1; i -= 1) {
      const opp = remaining[i];
      if (!allowRematch && playedPairs.has(makePairKey(high, opp))) {
        continue;
      }
      const nextRemaining = remaining.slice(1, i).concat(remaining.slice(i + 1));
      const rest = solve(nextRemaining, allowRematch);
      if (rest !== null) {
        return [[high, opp], ...rest];
      }
    }
    return null;
  };

  const evenList =
    orderedTeamIds.length % 2 === 0 ? orderedTeamIds : orderedTeamIds.slice(0, -1);
  return solve(evenList, false) ?? solve(evenList, true) ?? [];
}

export function buildSwissTournament(
  teams: TeamMetadata[],
  fixtures: FixtureItem[],
  activeFixtureId: string | null,
  matchConfig: MatchConfig,
  options?: {
    teamCount?: 8 | 16;
    matchHistory?: MatchHistoryDatabase;
    overrides?: Record<string, BracketMatchOverride>;
  },
): SwissTournamentModel {
  const teamCount: 8 | 16 = options?.teamCount === 8 ? 8 : 16;
  const winsToQualify = teamCount === 8 ? 2 : 3;
  const lossesToEliminate = teamCount === 8 ? 2 : 3;
  const totalRounds = teamCount === 8 ? 3 : 5;
  const matchHistory = options?.matchHistory;
  const overrides = options?.overrides;

  // Build deterministic seed list (#1..#teamCount), padding with clean TBD placeholders if fewer teams exist
  const seededTeams: TeamMetadata[] = [];
  for (let i = 0; i < teamCount; i += 1) {
    const existing = teams[i];
    if (existing) {
      seededTeams.push(existing);
    } else {
      const seedNum = i + 1;
      seededTeams.push({
        id: `swiss-seed-tbd-${seedNum}`,
        name: `SEED #${seedNum}`,
        shortName: `S${seedNum}`,
        logoUrl: '',
        primaryColor: '#334155',
        country: '',
      });
    }
  }

  const teamById = new Map<string, TeamMetadata>(seededTeams.map((t) => [t.id, t]));
  const initialSeedById = new Map<string, number>(seededTeams.map((t, idx) => [t.id, idx + 1]));
  const sortedFixtures = [...fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const usedFixtureIds = new Set<string>();

  interface MutableSwissTeam {
    team: TeamMetadata;
    initialSeed: number;
    wins: number;
    losses: number;
    roundDiff: number;
    opponents: string[];
    history: SwissTeamStanding['history'];
  }

  const tracker = new Map<string, MutableSwissTeam>(
    seededTeams.map((team, idx) => [
      team.id,
      {
        team,
        initialSeed: idx + 1,
        wins: 0,
        losses: 0,
        roundDiff: 0,
        opponents: [],
        history: [],
      },
    ]),
  );

  const playedPairs = new Set<string>();
  const makePairKey = (a: string, b: string) => (a < b ? `${a}__${b}` : `${b}__${a}`);

  const computeStandingsSnapshot = (): SwissTeamStanding[] => {
    const raw = seededTeams.map((team) => {
      const entry = tracker.get(team.id)!;
      const buchholz = entry.opponents.reduce((sum, oppId) => {
        const opp = tracker.get(oppId);
        return sum + (opp ? opp.wins - opp.losses : 0);
      }, 0);
      const status: SwissTeamStanding['status'] =
        entry.wins >= winsToQualify
          ? 'QUALIFIED'
          : entry.losses >= lossesToEliminate
          ? 'ELIMINATED'
          : 'ACTIVE';
      return {
        team,
        initialSeed: entry.initialSeed,
        liveSeed: entry.initialSeed,
        seedDelta: 0,
        wins: entry.wins,
        losses: entry.losses,
        buchholz,
        roundDiff: entry.roundDiff,
        recordLabel: `${entry.wins}-${entry.losses}`,
        status,
        history: [...entry.history],
      };
    });

    raw.sort((a, b) => {
      const statusRank = (s: SwissTeamStanding['status']) =>
        s === 'QUALIFIED' ? 0 : s === 'ACTIVE' ? 1 : 2;
      const srDiff = statusRank(a.status) - statusRank(b.status);
      if (srDiff !== 0) return srDiff;
      const diffA = a.wins - a.losses;
      const diffB = b.wins - b.losses;
      if (diffB !== diffA) return diffB - diffA;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
      if (b.roundDiff !== a.roundDiff) return b.roundDiff - a.roundDiff;
      return a.initialSeed - b.initialSeed;
    });

    return raw.map((row, idx) => {
      const liveSeed = idx + 1;
      return {
        ...row,
        liveSeed,
        seedDelta: row.initialSeed - liveSeed,
      };
    });
  };

  const resolveSwissNode = (params: {
    round: number;
    matchIdx: number;
    bucketLabel: string;
    wins: number;
    losses: number;
    autoTeamA: TeamMetadata | null;
    autoTeamB: TeamMetadata | null;
    seedMap: ReadonlyMap<string, number>;
  }): SwissMatchNode => {
    const nodeId = `swiss-${teamCount}-r${params.round}-m${params.matchIdx + 1}`;
    const ov = overrides?.[nodeId];
    const hasManualTeams = ov?.teamAId !== undefined || ov?.teamBId !== undefined;

    let teamA = params.autoTeamA;
    let teamB = params.autoTeamB;
    if (ov?.teamAId !== undefined) {
      teamA = ov.teamAId ? teamById.get(ov.teamAId) ?? teams.find((t) => t.id === ov.teamAId) ?? null : null;
    }
    if (ov?.teamBId !== undefined) {
      teamB = ov.teamBId ? teamById.get(ov.teamBId) ?? teams.find((t) => t.id === ov.teamBId) ?? null : null;
    }

    const roundTokens = [
      `round ${params.round}`,
      `r${params.round}`,
      `swiss r${params.round}`,
      params.bucketLabel,
    ];
    let matchedFixture: FixtureItem | undefined;
    if (teamA && teamB) {
      matchedFixture =
        sortedFixtures.find(
          (f) =>
            !usedFixtureIds.has(f.id) &&
            ((f.teamAId === teamA!.id && f.teamBId === teamB!.id) ||
              (f.teamAId === teamB!.id && f.teamBId === teamA!.id)) &&
            roundTokens.some((tok) =>
              `${f.stageGroup ?? ''} ${f.stageSubtitle ?? ''}`.toLowerCase().includes(tok),
            ),
        ) ??
        sortedFixtures.find(
          (f) =>
            !usedFixtureIds.has(f.id) &&
            ((f.teamAId === teamA!.id && f.teamBId === teamB!.id) ||
              (f.teamAId === teamB!.id && f.teamBId === teamA!.id)),
        );
      if (matchedFixture) {
        usedFixtureIds.add(matchedFixture.id);
      }
    }

    let scoreA = matchedFixture?.scoreA;
    let scoreB = matchedFixture?.scoreB;
    if (
      matchedFixture &&
      teamA &&
      teamB &&
      matchedFixture.teamAId === teamB.id &&
      matchedFixture.teamBId === teamA.id
    ) {
      scoreA = matchedFixture.scoreB;
      scoreB = matchedFixture.scoreA;
    }
    let status: FixtureItem['status'] = matchedFixture?.status ?? 'SCHEDULED';

    if (teamA && teamB && !teamA.id.startsWith('swiss-seed-tbd-') && !teamB.id.startsWith('swiss-seed-tbd-')) {
      const matchedSeries = findMatchingSeriesForTeams(
        teamA.id,
        teamB.id,
        matchedFixture?.id,
        matchHistory,
      );
      if (matchedSeries && (status !== 'COMPLETED' || scoreA === undefined || scoreB === undefined)) {
        const direct = matchedSeries.teamAId === teamA.id;
        scoreA = direct ? matchedSeries.scoreA : matchedSeries.scoreB;
        scoreB = direct ? matchedSeries.scoreB : matchedSeries.scoreA;
        if (matchedSeries.isCompleted) status = 'COMPLETED';
      }
    }

    if (typeof ov?.scoreA === 'number') scoreA = ov.scoreA;
    if (typeof ov?.scoreB === 'number') scoreB = ov.scoreB;
    if (ov?.status) status = ov.status;

    const winnerTeam =
      status === 'COMPLETED' && teamA && teamB && scoreA !== undefined && scoreB !== undefined
        ? scoreA > scoreB
          ? teamA
          : scoreB > scoreA
          ? teamB
          : null
        : null;
    const loserTeam =
      winnerTeam && teamA && teamB ? (winnerTeam.id === teamA.id ? teamB : teamA) : null;

    const isOnHud =
      status === 'LIVE' ||
      Boolean(activeFixtureId && matchedFixture?.id === activeFixtureId) ||
      Boolean(
        teamA &&
          teamB &&
          matchConfig.teamAId &&
          matchConfig.teamBId &&
          ((teamA.id === matchConfig.teamAId && teamB.id === matchConfig.teamBId) ||
            (teamA.id === matchConfig.teamBId && teamB.id === matchConfig.teamAId)),
      );

    return {
      id: nodeId,
      round: params.round,
      bucketLabel: params.bucketLabel,
      label: ov?.label?.trim() || `R${params.round} · ${params.bucketLabel}`,
      teamA,
      teamB,
      seedA: teamA ? params.seedMap.get(teamA.id) ?? initialSeedById.get(teamA.id) ?? null : null,
      seedB: teamB ? params.seedMap.get(teamB.id) ?? initialSeedById.get(teamB.id) ?? null : null,
      scoreA,
      scoreB,
      status,
      fixtureId: matchedFixture?.id,
      isOnHud,
      winnerTeamId: winnerTeam?.id ?? null,
      loserTeamId: loserTeam?.id ?? null,
      isAutoCalculated: !hasManualTeams,
      isAdvancementMatch: params.wins === winsToQualify - 1,
      isEliminationMatch: params.losses === lossesToEliminate - 1,
    };
  };

  const rounds: SwissRoundView[] = [];
  const allNodes: SwissMatchNode[] = [];

  for (let round = 1; round <= totalRounds; round += 1) {
    const preRoundStandings = computeStandingsSnapshot();
    const preSeedMap = new Map(preRoundStandings.map((s) => [s.team.id, s.liveSeed]));

    const roundMatches: SwissMatchNode[] = [];
    const prevRoundCompleted = round === 1 || rounds[round - 2].isCompleted;

    if (round === 1) {
      // Classic Major Round 1 split-half seeding: 1v9, 2v10 ... 8v16 (or 1v5..4v8 for 8-team)
      const half = teamCount / 2;
      for (let i = 0; i < half; i += 1) {
        const node = resolveSwissNode({
          round: 1,
          matchIdx: i,
          bucketLabel: '0-0',
          wins: 0,
          losses: 0,
          autoTeamA: seededTeams[i] ?? null,
          autoTeamB: seededTeams[i + half] ?? null,
          seedMap: preSeedMap,
        });
        roundMatches.push(node);
      }
    } else if (prevRoundCompleted) {
      // Group active teams by W-L bucket (highest wins first)
      const activeByRecord = new Map<string, SwissTeamStanding[]>();
      for (const standing of preRoundStandings) {
        if (standing.status !== 'ACTIVE') continue;
        const list = activeByRecord.get(standing.recordLabel) ?? [];
        list.push(standing);
        activeByRecord.set(standing.recordLabel, list);
      }

      const sortedBuckets = Array.from(activeByRecord.entries()).sort((a, b) => {
        const [wA] = a[0].split('-').map(Number);
        const [wB] = b[0].split('-').map(Number);
        return wB - wA;
      });

      let matchIdx = 0;
      for (const [bucketLabel, bucketTeams] of sortedBuckets) {
        const [bWins, bLosses] = bucketLabel.split('-').map(Number);
        // Order bucket by current Buchholz liveSeed ascending
        const orderedIds = [...bucketTeams]
          .sort((a, b) => a.liveSeed - b.liveSeed)
          .map((s) => s.team.id);
        const pairs = pairSwissPoolNoRematch(orderedIds, playedPairs);
        for (const [idA, idB] of pairs) {
          const node = resolveSwissNode({
            round,
            matchIdx,
            bucketLabel,
            wins: bWins,
            losses: bLosses,
            autoTeamA: teamById.get(idA) ?? null,
            autoTeamB: teamById.get(idB) ?? null,
            seedMap: preSeedMap,
          });
          roundMatches.push(node);
          matchIdx += 1;
        }
      }
    } else {
      // Future round not yet unlocked: generate placeholder match slots with expected bucket counts
      const expectedBuckets: Array<{ label: string; wins: number; losses: number; count: number }> =
        teamCount === 16
          ? round === 2
            ? [
                { label: '1-0', wins: 1, losses: 0, count: 4 },
                { label: '0-1', wins: 0, losses: 1, count: 4 },
              ]
            : round === 3
            ? [
                { label: '2-0', wins: 2, losses: 0, count: 2 },
                { label: '1-1', wins: 1, losses: 1, count: 4 },
                { label: '0-2', wins: 0, losses: 2, count: 2 },
              ]
            : round === 4
            ? [
                { label: '2-1', wins: 2, losses: 1, count: 3 },
                { label: '1-2', wins: 1, losses: 2, count: 3 },
              ]
            : [{ label: '2-2', wins: 2, losses: 2, count: 3 }]
          : round === 2
          ? [
              { label: '1-0', wins: 1, losses: 0, count: 2 },
              { label: '0-1', wins: 0, losses: 1, count: 2 },
            ]
          : [{ label: '1-1', wins: 1, losses: 1, count: 2 }];

      let matchIdx = 0;
      for (const b of expectedBuckets) {
        for (let k = 0; k < b.count; k += 1) {
          const node = resolveSwissNode({
            round,
            matchIdx,
            bucketLabel: b.label,
            wins: b.wins,
            losses: b.losses,
            autoTeamA: null,
            autoTeamB: null,
            seedMap: preSeedMap,
          });
          roundMatches.push(node);
          matchIdx += 1;
        }
      }
    }

    // Apply completed match results from this round to tracker
    for (const m of roundMatches) {
      if (m.status === 'COMPLETED' && m.winnerTeamId && m.loserTeamId) {
        const winner = tracker.get(m.winnerTeamId);
        const loser = tracker.get(m.loserTeamId);
        const sA = m.scoreA ?? 0;
        const sB = m.scoreB ?? 0;
        const diff = Math.abs(sA - sB);
        if (winner && loser) {
          winner.wins += 1;
          winner.roundDiff += diff;
          winner.opponents.push(loser.team.id);
          winner.history.push({
            round,
            opponentId: loser.team.id,
            opponentShort: loser.team.shortName,
            result: 'W',
            scoreText: `${Math.max(sA, sB)}-${Math.min(sA, sB)}`,
          });

          loser.losses += 1;
          loser.roundDiff -= diff;
          loser.opponents.push(winner.team.id);
          loser.history.push({
            round,
            opponentId: winner.team.id,
            opponentShort: winner.team.shortName,
            result: 'L',
            scoreText: `${Math.min(sA, sB)}-${Math.max(sA, sB)}`,
          });

          playedPairs.add(makePairKey(winner.team.id, loser.team.id));
        }
      }
    }

    const isCompleted =
      roundMatches.length > 0 && roundMatches.every((m) => m.status === 'COMPLETED');
    const postRoundStandings = computeStandingsSnapshot();

    rounds.push({
      round,
      matches: roundMatches,
      isCompleted,
      isActive: false,
      postRoundStandings,
    });
    allNodes.push(...roundMatches);
  }

  const completedRounds = rounds.filter((r) => r.isCompleted).length;
  const activeRoundObj = rounds.find((r) => !r.isCompleted) ?? null;
  if (activeRoundObj) {
    activeRoundObj.isActive = true;
  }

  const finalStandings = computeStandingsSnapshot();

  // Build ordered Swiss record buckets (Qualified -> Active High-to-Low -> Eliminated)
  const bucketMap = new Map<string, SwissRecordBucket>();
  for (const s of finalStandings) {
    const existing = bucketMap.get(s.recordLabel);
    if (existing) {
      existing.teams.push(s);
    } else {
      bucketMap.set(s.recordLabel, {
        recordLabel: s.recordLabel,
        wins: s.wins,
        losses: s.losses,
        kind: s.status,
        teams: [s],
      });
    }
  }

  const buckets = Array.from(bucketMap.values()).sort((a, b) => {
    const kindRank = (k: SwissRecordBucket['kind']) =>
      k === 'QUALIFIED' ? 0 : k === 'ACTIVE' ? 1 : 2;
    const kr = kindRank(a.kind) - kindRank(b.kind);
    if (kr !== 0) return kr;
    const diffA = a.wins - a.losses;
    const diffB = b.wins - b.losses;
    if (diffB !== diffA) return diffB - diffA;
    return b.wins - a.wins;
  });

  return {
    teamCount,
    winsToQualify,
    lossesToEliminate,
    totalRounds,
    currentRound: activeRoundObj?.round ?? totalRounds,
    completedRounds,
    nextRoundNumber: activeRoundObj?.round ?? null,
    nextRoundMatches: activeRoundObj?.matches ?? [],
    rounds,
    standings: finalStandings,
    buckets,
    allNodes,
  };
}

export interface TeamH2HSummary {
  played: number;
  wins: number;
  losses: number;
  winRatePct: number;
  roundDiff: number;
  groupName: string;
  groupRank: number | null;
  recentMatches: Array<{
    id: string;
    opponentShort: string;
    scoreText: string;
    won: boolean;
    stageLabel: string;
  }>;
}

export function computeTeamH2HStats(
  teamId: string,
  teams: TeamMetadata[],
  fixtures: FixtureItem[],
  groups: TournamentGroup[],
): TeamH2HSummary {
  const teamById = new Map(teams.map((t) => [t.id, t]));
  let played = 0;
  let wins = 0;
  let losses = 0;
  let roundDiff = 0;
  const recentMatches: TeamH2HSummary['recentMatches'] = [];

  const completed = [...fixtures]
    .filter(
      (f) =>
        f.status === 'COMPLETED' &&
        (f.teamAId === teamId || f.teamBId === teamId) &&
        f.scoreA !== undefined &&
        f.scoreB !== undefined,
    )
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));

  for (const f of completed) {
    const isA = f.teamAId === teamId;
    const myScore = (isA ? f.scoreA : f.scoreB) ?? 0;
    const oppScore = (isA ? f.scoreB : f.scoreA) ?? 0;
    const oppId = isA ? f.teamBId : f.teamAId;
    const oppTeam = teamById.get(oppId);
    const won = myScore > oppScore;

    played += 1;
    if (won) wins += 1;
    else if (myScore < oppScore) losses += 1;

    const myRounds = isA ? f.roundsA : f.roundsB;
    const oppRounds = isA ? f.roundsB : f.roundsA;
    if (myRounds !== undefined && oppRounds !== undefined) {
      roundDiff += myRounds - oppRounds;
    } else {
      roundDiff += myScore - oppScore;
    }

    recentMatches.push({
      id: f.id,
      opponentShort: oppTeam?.shortName ?? 'TBD',
      scoreText: `${myScore}:${oppScore}`,
      won,
      stageLabel: f.stageGroup || f.stageSubtitle || f.seriesFormat,
    });
  }

  let groupName = 'OPEN SEED';
  let groupRank: number | null = null;
  const assignedGroup = groups.find((g) => g.teamIds.includes(teamId));
  if (assignedGroup) {
    groupName = assignedGroup.name;
    const standings = computeGroupStandings(assignedGroup, teams, fixtures);
    const row = standings.find((r) => r.team.id === teamId);
    if (row) groupRank = row.rank;
  }

  return {
    played,
    wins,
    losses,
    winRatePct: played > 0 ? Math.round((wins / played) * 100) : 0,
    roundDiff,
    groupName,
    groupRank,
    recentMatches: recentMatches.slice(0, 4),
  };
}

export function computeMapWinRates(
  teamId: string,
  vetoSteps: VetoStep[],
  teamAId: string,
  teamBId: string,
): Array<{ mapName: string; wins: number; played: number; winPct: number }> {
  const mapCounts = new Map<string, { wins: number; played: number }>();

  for (const step of vetoSteps) {
    if (step.status !== 'COMPLETED' || step.scoreA === undefined || step.scoreB === undefined) {
      continue;
    }
    if (teamId !== teamAId && teamId !== teamBId) continue;

    const entry = mapCounts.get(step.mapName) ?? { wins: 0, played: 0 };
    entry.played += 1;
    const isTeamA = teamId === teamAId;
    const won = isTeamA ? step.scoreA > step.scoreB : step.scoreB > step.scoreA;
    if (won) entry.wins += 1;
    mapCounts.set(step.mapName, entry);
  }

  return Array.from(mapCounts.entries()).map(([mapName, stats]) => ({
    mapName,
    wins: stats.wins,
    played: stats.played,
    winPct: stats.played > 0 ? Math.round((stats.wins / stats.played) * 100) : 0,
  }));
}

export function getDayRecapFixtures(
  fixtures: FixtureItem[],
  referenceDate = new Date(),
): {
  todayResults: FixtureItem[];
  upcomingSchedule: FixtureItem[];
} {
  const todayKey = getLocalDateKey(referenceDate);

  const todayResults = fixtures
    .filter((f) => f.status === 'COMPLETED' && f.scheduledAt.slice(0, 10) === todayKey)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  const upcomingSchedule = fixtures
    .filter((f) => f.status === 'SCHEDULED' && f.scheduledAt.slice(0, 10) >= todayKey)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  return { todayResults, upcomingSchedule };
}

/**
 * Exact Round 1 Freezetime Intro Stinger Sync Formula:
 * Trigger during Round 1 freezetime (`map.round === 0 && round.phase === 'freezetime'`)
 * at `phase_ends_in <= (videoDuration + 5.0)` so playback ends cleanly at 0:05 remaining.
 */
export function shouldTriggerIntroStinger(params: {
  stingerAutoSync: boolean;
  stingerVideoUrl: string;
  stingerDurationSec: number;
  roundNumber: number;
  roundPhase: 'freezetime' | 'live' | 'over';
  phaseEndsInSec: number;
  alreadyTriggeredForRound: boolean;
}): boolean {
  if (!params.stingerAutoSync) return false;
  if (!params.stingerVideoUrl.trim()) return false;
  if (!Number.isFinite(params.stingerDurationSec) || params.stingerDurationSec <= 0) return false;
  if (params.roundNumber !== 0 || params.roundPhase !== 'freezetime') return false;
  if (params.alreadyTriggeredForRound) return false;

  const triggerThreshold = params.stingerDurationSec + 5.0;
  return params.phaseEndsInSec <= triggerThreshold && params.phaseEndsInSec > 4.5;
}

export function isCustomStingerGifUrl(url?: string | null): boolean {
  const clean = (url ?? '').trim();
  if (!clean) return false;
  return /\.(gif)(\?|#|$)/i.test(clean) || /^data:image\/gif/i.test(clean);
}

export function normalizeStingerCutPointMs(ms?: number | null): number {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 0;
  return Math.max(0, Math.min(30000, Math.round(ms)));
}

export function sanitizeAccentHex(color?: string | null, fallback = '#38BDF8'): string {
  const trimmed = (color ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  const shortMatch = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(trimmed);
  if (shortMatch) {
    return `#${shortMatch[1]}${shortMatch[1]}${shortMatch[2]}${shortMatch[2]}${shortMatch[3]}${shortMatch[3]}`.toUpperCase();
  }
  return fallback;
}

export function isPistolRoundFreezetime(params: {
  roundNumber: number;
  ctScore: number;
  tScore: number;
  roundPhase: LiveGsiTelemetry['round']['phase'];
  halftimeFormat: HalftimeFormat;
}): boolean {
  if (params.roundPhase !== 'freezetime') return false;
  const totalCompletedRounds = Math.max(0, params.ctScore) + Math.max(0, params.tScore);
  // Round 1 (match/map start freezetime)
  if (totalCompletedRounds === 0 && (params.roundNumber === 0 || params.roundNumber === 1)) {
    return true;
  }
  // Halftime pistol round / side swap (Round 13 in CS2 MR12, Round 16 after 15 completed rounds in CSGO MR15)
  if (params.halftimeFormat === 'CSGO_MR15') {
    return totalCompletedRounds === 15 || params.roundNumber === 15 || params.roundNumber === 16;
  }
  return totalCompletedRounds === 12 || params.roundNumber === 12 || params.roundNumber === 13;
}

export function getStingerLeadInSeconds(params: {
  mode?: PistolRoundStingerMode | string;
  countdownStingerDurationSec: number;
  stingerVideoUrl?: string;
}): number {
  const cleanUrl = (params.stingerVideoUrl ?? '').trim();
  if (params.stingerVideoUrl !== undefined && (!cleanUrl || /^blob:/i.test(cleanUrl))) {
    return 0;
  }
  if (!Number.isFinite(params.countdownStingerDurationSec) || params.countdownStingerDurationSec <= 0) {
    return 0;
  }
  return params.countdownStingerDurationSec;
}

export function evaluatePistolRoundStingerTrigger(params: {
  pistolRoundAutoStinger: boolean;
  mode: PistolRoundStingerMode;
  halftimeFormat: HalftimeFormat;
  stingerVideoUrl: string;
  stingerDurationSec: number;
  roundNumber: number;
  ctScore: number;
  tScore: number;
  roundPhase: LiveGsiTelemetry['round']['phase'];
  phaseEndsInSec: number;
  alreadyTriggeredForRound: boolean;
}): PistolRoundStingerMode | null {
  if (!params.pistolRoundAutoStinger) return null;
  if (params.alreadyTriggeredForRound) return null;
  if (!Number.isFinite(params.phaseEndsInSec)) return null;

  const cleanUrl = params.stingerVideoUrl.trim();
  if (!cleanUrl || /^blob:/i.test(cleanUrl)) {
    return null;
  }

  if (
    !isPistolRoundFreezetime({
      roundNumber: params.roundNumber,
      ctScore: params.ctScore,
      tScore: params.tScore,
      roundPhase: params.roundPhase,
      halftimeFormat: params.halftimeFormat,
    })
  ) {
    return null;
  }

  const leadInSec = getStingerLeadInSeconds({
    mode: params.mode,
    countdownStingerDurationSec: params.stingerDurationSec,
    stingerVideoUrl: cleanUrl,
  });
  if (leadInSec <= 0) return null;

  // Fire right when remaining freezetime hits T - leadInSec so transition finishes at 0:00
  if (params.phaseEndsInSec <= leadInSec && params.phaseEndsInSec > 0.2) {
    return params.mode;
  }

  return null;
}

export function evaluateFreezetimeAutoStingerTrigger(params: {
  autoStingerEnabled: boolean;
  mode: PistolRoundStingerMode;
  stingerVideoUrl: string;
  stingerDurationSec: number;
  roundPhase: LiveGsiTelemetry['round']['phase'];
  phaseEndsInSec: number;
  alreadyTriggeredForRound: boolean;
}): PistolRoundStingerMode | null {
  if (!params.autoStingerEnabled) return null;
  if (params.alreadyTriggeredForRound) return null;
  if (params.roundPhase !== 'freezetime') return null;
  if (!Number.isFinite(params.phaseEndsInSec)) return null;

  const cleanUrl = params.stingerVideoUrl.trim();
  if (!cleanUrl || /^blob:/i.test(cleanUrl)) {
    return null;
  }

  const leadInSec = getStingerLeadInSeconds({
    mode: params.mode,
    countdownStingerDurationSec: params.stingerDurationSec,
    stingerVideoUrl: cleanUrl,
  });
  if (leadInSec <= 0) return null;

  if (params.phaseEndsInSec <= leadInSec && params.phaseEndsInSec > 0.2) {
    return params.mode;
  }

  return null;
}

export function selectNextMusicTrack(
  tracks: MusicTrack[],
  category: MusicCategoryId,
  currentTrackId: string | null,
  shuffle: boolean,
  randomFn: () => number = Math.random,
): MusicTrack | null {
  const catTracks = tracks.filter(
    (t) =>
      t.category === category &&
      (category === 'TACTICAL_TIMEOUT' || !isTimeoutMusicTrack(t)),
  );
  if (catTracks.length === 0) return null;
  if (catTracks.length === 1) return catTracks[0];

  if (shuffle) {
    const others = catTracks.filter((t) => t.id !== currentTrackId);
    if (others.length > 0) {
      const idx = Math.floor(randomFn() * others.length) % others.length;
      return others[idx];
    }
  }

  const currentIdx = catTracks.findIndex((t) => t.id === currentTrackId);
  if (currentIdx === -1) return catTracks[0];
  return catTracks[(currentIdx + 1) % catTracks.length];
}

export function validateBrollVideoUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Please enter a direct video URL (.mp4 or .webm).' };
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('youtube.com/') ||
    lower.includes('youtu.be/') ||
    lower.includes('youtube-nocookie.com/')
  ) {
    return {
      valid: false,
      reason:
        'YouTube watch links cannot play inside a native <video> element. Please upload local .mp4/.webm files or paste a direct .mp4/.webm stream URL.',
    };
  }
  if (/^blob:/i.test(trimmed)) {
    return {
      valid: false,
      reason:
        'Browser blob: URLs only work in one tab and cannot play in OBS. Upload the video file to the server or paste an http(s):// URL.',
    };
  }
  if (/^(https?:\/\/|\/)/i.test(trimmed)) {
    return { valid: true };
  }
  return {
    valid: false,
    reason: 'Enter a valid http(s):// direct video file URL (.mp4 or .webm).',
  };
}

export function resolveEffectiveBrollPlaylist(branding: TournamentBranding): BrollPlaylistItem[] {
  const list = Array.isArray(branding.brollPlaylist) ? branding.brollPlaylist.filter((i) => i && i.url) : [];
  if (list.length > 0) return list;
  const legacyUrl = (branding.brollVideoUrl ?? '').trim();
  if (!legacyUrl) return [];
  return [
    {
      id: 'legacy-broll',
      title: branding.brollFileName || legacyUrl.split('/').pop() || 'B-Roll Clip',
      url: legacyUrl,
      fileName: branding.brollFileName || undefined,
      sourceType: legacyUrl.startsWith('blob:') ? 'FILE' : 'URL',
    },
  ];
}

export const DEFAULT_SPONSOR_ROTATION_MS = 10000;
export const MIN_SPONSOR_ROTATION_MS = 1000;
export const MAX_SPONSOR_ROTATION_MS = 120000;
export const SPONSOR_FADE_DURATION_MS = 1000;

export function normalizeSponsorRotationIntervalMs(intervalMs?: number): number {
  if (typeof intervalMs === 'number' && Number.isFinite(intervalMs) && intervalMs >= MIN_SPONSOR_ROTATION_MS) {
    return Math.min(MAX_SPONSOR_ROTATION_MS, Math.round(intervalMs));
  }
  return DEFAULT_SPONSOR_ROTATION_MS;
}

export const FREEZETIME_IMPACT_DURATION_MS = 5000;
export const FREEZETIME_ECONOMY_WINDOW_SEC = 5;
export const FREEZETIME_HANDOFF_GAP_SEC = 0.45;
export const FREEZETIME_STRAIGHT_ECONOMY_CHANCE = 0.2;
export const FREEZETIME_ROTATION_PANELS = [
  'ROUND_HISTORY',
  'OPENER_EFFICIENCY',
  'ECONOMY_TREND',
  'MULTI_CLUTCH',
  'TOP_FRAGGERS_H2H',
  'TEAM_UTILS_IMPACT',
] as const;

export type FreezetimeRotationPanelId = (typeof FREEZETIME_ROTATION_PANELS)[number];
export type FreezetimeOpeningPick = FreezetimeRotationPanelId | 'ECONOMY';
export type FreezetimeSubPanelPhase = FreezetimeRotationPanelId | 'ECONOMY' | 'HIDDEN';

export interface FreezetimeSubPanelInput {
  isFreezetime: boolean;
  isTimeoutActive: boolean;
  hasImpactPlayer?: boolean;
  freezetimeElapsedMs?: number;
  /** Remaining freezetime duration in seconds. When omitted, defaults to ECONOMY. */
  freezetimeRemainingSec?: number;
  /** 1-based display round number used when selectedOpeningPanel is not pre-picked. */
  roundNumber?: number;
  /** Pre-selected opening panel for this freezetime round (a rotating panel or straight 'ECONOMY'). */
  selectedOpeningPanel?: FreezetimeOpeningPick | null;
  /** Eligible rotating Freezetime panels for the current round (defaults to FREEZETIME_ROTATION_PANELS). */
  availableRotationPanels?: ReadonlyArray<FreezetimeRotationPanelId>;
  /** Handoff retraction gap (seconds) above the 5s Economy threshold to avoid overlap. Defaults to 0.45s. */
  handoffGapSec?: number;
  roundPhase: 'freezetime' | 'live' | 'over';
  isMatchPausedOrRoundOver?: boolean;
}

export interface FreezetimeSubPanelResolution {
  activePanel: FreezetimeSubPanelPhase;
  isRoundStartFlyOut: boolean;
}

export function selectFreezetimeRotationPanel<T extends string>(
  panels: ReadonlyArray<T>,
  roundNumber?: number,
): T | null {
  if (!panels.length) return null;
  const normalizedRound =
    typeof roundNumber === 'number' && Number.isFinite(roundNumber) && roundNumber >= 1
      ? Math.floor(roundNumber)
      : 1;
  return panels[(normalizedRound - 1) % panels.length] ?? null;
}

export function pickFreezetimeOpeningPanel<T extends string>(
  panels: ReadonlyArray<T>,
  options?: {
    randomValue?: number;
    previousPanel?: T | 'ECONOMY' | null;
    straightEconomyChance?: number;
  },
): T | 'ECONOMY' {
  if (!panels.length) return 'ECONOMY';

  const straightChance =
    typeof options?.straightEconomyChance === 'number' &&
    Number.isFinite(options.straightEconomyChance)
      ? Math.max(0, Math.min(1, options.straightEconomyChance))
      : FREEZETIME_STRAIGHT_ECONOMY_CHANCE;

  const rawRandom =
    typeof options?.randomValue === 'number' && Number.isFinite(options.randomValue)
      ? options.randomValue
      : Math.random();
  const r = Math.max(0, Math.min(0.999999, rawRandom));

  const allowStraightEconomy = options?.previousPanel !== 'ECONOMY' && straightChance > 0;
  if (allowStraightEconomy && r < straightChance) {
    return 'ECONOMY';
  }

  const nonRepeating =
    panels.length > 1 && options?.previousPanel && options.previousPanel !== 'ECONOMY'
      ? panels.filter((p) => p !== options.previousPanel)
      : panels;
  const pool = nonRepeating.length > 0 ? nonRepeating : panels;

  const effectiveFloor = allowStraightEconomy ? straightChance : 0;
  const span = Math.max(0.0001, 1 - effectiveFloor);
  const normalized = Math.max(0, Math.min(0.999999, (r - effectiveFloor) / span));
  const index = Math.floor(normalized * pool.length);
  return pool[index] ?? pool[0];
}

export function resolveFreezetimeSubPanelPhase(
  input: FreezetimeSubPanelInput,
): FreezetimeSubPanelResolution {
  const isRoundStartFlyOut = !input.isFreezetime && input.roundPhase === 'live';
  if (!input.isFreezetime || input.isTimeoutActive || input.isMatchPausedOrRoundOver) {
    return { activePanel: 'HIDDEN', isRoundStartFlyOut };
  }

  const remainingSec = input.freezetimeRemainingSec;
  if (typeof remainingSec !== 'number' || !Number.isFinite(remainingSec)) {
    return { activePanel: 'ECONOMY', isRoundStartFlyOut: false };
  }

  if (remainingSec <= FREEZETIME_ECONOMY_WINDOW_SEC) {
    return { activePanel: 'ECONOMY', isRoundStartFlyOut: false };
  }

  if (input.selectedOpeningPanel === 'ECONOMY') {
    return { activePanel: 'ECONOMY', isRoundStartFlyOut: false };
  }

  const eligiblePanels = input.availableRotationPanels ?? FREEZETIME_ROTATION_PANELS;
  const selectedPanel =
    input.selectedOpeningPanel !== undefined
      ? input.selectedOpeningPanel
      : selectFreezetimeRotationPanel(eligiblePanels, input.roundNumber);
  if (!selectedPanel) {
    return { activePanel: 'HIDDEN', isRoundStartFlyOut: false };
  }

  const handoffGapSec =
    typeof input.handoffGapSec === 'number' && Number.isFinite(input.handoffGapSec) && input.handoffGapSec >= 0
      ? input.handoffGapSec
      : FREEZETIME_HANDOFF_GAP_SEC;

  if (remainingSec <= FREEZETIME_ECONOMY_WINDOW_SEC + handoffGapSec) {
    return { activePanel: 'HIDDEN', isRoundStartFlyOut: false };
  }

  return { activePanel: selectedPanel, isRoundStartFlyOut: false };
}

export function sanitizeSponsorLogos(logos: unknown): SponsorLogoItem[] {
  if (!Array.isArray(logos)) return [];
  return logos
    .filter((item): item is SponsorLogoItem => Boolean(item && typeof item === 'object' && typeof (item as SponsorLogoItem).logoUrl === 'string'))
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `sponsor-${idx + 1}`,
      ...(typeof item.name === 'string' && item.name.trim() ? { name: item.name.trim() } : {}),
      logoUrl: item.logoUrl.trim(),
    }))
    .filter((item) => item.logoUrl.length > 0 && !/^blob:/i.test(item.logoUrl));
}

export function resolveEffectiveSponsorLogos(
  branding?: Partial<TournamentBranding> | null,
): SponsorLogoItem[] {
  if (!branding) return [];
  const multi = sanitizeSponsorLogos(branding.sponsorLogos);
  if (multi.length > 0) return multi;
  const legacyUrl = typeof branding.sponsorLogoUrl === 'string' ? branding.sponsorLogoUrl.trim() : '';
  if (!legacyUrl || /^blob:/i.test(legacyUrl)) return [];
  return [
    {
      id: 'legacy-sponsor',
      ...(typeof branding.sponsorName === 'string' && branding.sponsorName.trim()
        ? { name: branding.sponsorName.trim() }
        : {}),
      logoUrl: legacyUrl,
    },
  ];
}

export function mergeIncomingBranding(
  prev: TournamentBranding,
  incoming?: Partial<TournamentBranding> | null,
): TournamentBranding {
  const remote = { ...DEFAULT_BRANDING, ...(incoming ?? {}) };
  const cleanSponsorLogos = sanitizeSponsorLogos(remote.sponsorLogos);
  const resolvedPrimaryLogo =
    cleanSponsorLogos[0]?.logoUrl ||
    (typeof remote.sponsorLogoUrl === 'string' ? remote.sponsorLogoUrl : '');

  // Monotonic brollVersion guard: if incoming payload carries an older brollVersion than local state,
  // preserve the newer local B-Roll fields while still applying non-B-Roll branding updates.
  if (!shouldAcceptIncomingBrollState(prev, remote)) {
    return {
      ...remote,
      masterHudBgUrl: resolveMasterHudBgUrlWithDefaultMigration(remote.masterHudBgUrl),
      sponsorLogoUrl: resolvedPrimaryLogo,
      sponsorLogos: cleanSponsorLogos,
      sponsorRotationIntervalMs: normalizeSponsorRotationIntervalMs(remote.sponsorRotationIntervalMs),
      brollVideoUrl: prev.brollVideoUrl,
      brollFileName: prev.brollFileName,
      brollPlaylist: prev.brollPlaylist,
      brollActiveIndex: prev.brollActiveIndex,
      brollActiveVideoId: prev.brollActiveVideoId ?? null,
      brollTransparentCutout: prev.brollTransparentCutout,
      brollIsPlaying: prev.brollIsPlaying,
      brollVolume: prev.brollVolume,
      brollLoop: prev.brollLoop,
      brollLoopMode: resolveBrollLoopMode(prev),
      brollShuffle: Boolean(prev.brollShuffle),
      brollVersion: normalizeBrollVersion(prev.brollVersion),
      brollPlaybackNonce: prev.brollPlaybackNonce ?? prev.brollRestartNonce ?? 0,
      brollRestartNonce: prev.brollRestartNonce ?? prev.brollPlaybackNonce ?? 0,
      brollLastTransitionToken: prev.brollLastTransitionToken ?? null,
      onFireYoutubeUrl:
        typeof remote.onFireYoutubeUrl === 'string' && remote.onFireYoutubeUrl.trim()
          ? remote.onFireYoutubeUrl.trim()
          : DEFAULT_BRANDING.onFireYoutubeUrl,
      onFireVideoUrl:
        typeof remote.onFireVideoUrl === 'string' && remote.onFireVideoUrl.trim()
          ? remote.onFireVideoUrl.trim()
          : DEFAULT_BRANDING.onFireVideoUrl,
      onFireVideoFileName:
        typeof remote.onFireVideoUrl === 'string' && remote.onFireVideoUrl.trim()
          ? (remote.onFireVideoFileName ?? '').trim()
          : DEFAULT_BRANDING.onFireVideoFileName,
      onFireChromaKey: normalizeChromaKeyConfig(
        resolveOnFireChromaKeyWithBuiltinUpgrade(
          remote.onFireChromaKey,
          typeof remote.onFireVideoUrl === 'string' && remote.onFireVideoUrl.trim()
            ? remote.onFireVideoUrl.trim()
            : DEFAULT_BRANDING.onFireVideoUrl,
        ),
        true,
      ),
      hudTheme: normalizeHudThemeConfig(remote.hudTheme),
      hudFonts: normalizeHudFontsConfig(remote.hudFonts),
    };
  }

  const remotePlaylist = Array.isArray(remote.brollPlaylist)
    ? remote.brollPlaylist.filter((item) => item && typeof item.url === 'string' && !item.url.startsWith('blob:'))
    : [];
  const localBlobItems = (Array.isArray(prev.brollPlaylist) ? prev.brollPlaylist : []).filter(
    (item) => item && typeof item.url === 'string' && item.url.startsWith('blob:'),
  );

  const mergedPlaylist: BrollPlaylistItem[] = [...remotePlaylist];
  for (const blobItem of localBlobItems) {
    if (!mergedPlaylist.some((m) => m.id === blobItem.id || m.url === blobItem.url)) {
      mergedPlaylist.push(blobItem);
    }
  }

  // Also preserve legacy single blob file if playlist was empty
  if (
    mergedPlaylist.length === 0 &&
    prev.brollVideoUrl.startsWith('blob:')
  ) {
    mergedPlaylist.push({
      id: 'local-broll-blob',
      title: prev.brollFileName || 'Local Video',
      url: prev.brollVideoUrl,
      fileName: prev.brollFileName || undefined,
      sourceType: 'FILE',
    });
  }

  const resolvedActive = resolveActiveBrollClip(mergedPlaylist, {
    brollActiveVideoId: remote.brollActiveVideoId ?? null,
    brollActiveIndex: remote.brollActiveIndex,
  });
  let nextActiveIndex = resolvedActive.index;

  if (localBlobItems.length > 0 && prev.brollVideoUrl.startsWith('blob:')) {
    const prevIdx = mergedPlaylist.findIndex((item) => item.url === prev.brollVideoUrl);
    if (prevIdx !== -1) {
      nextActiveIndex = prevIdx;
    }
  }

  if (mergedPlaylist.length > 0) {
    nextActiveIndex = ((nextActiveIndex % mergedPlaylist.length) + mergedPlaylist.length) % mergedPlaylist.length;
  } else {
    nextActiveIndex = 0;
  }

  const activeItem = mergedPlaylist[nextActiveIndex];
  const resolvedLoopMode = resolveBrollLoopMode(remote);
  const resolvedNonce = Math.max(
    normalizeBrollVersion(remote.brollPlaybackNonce),
    normalizeBrollVersion(remote.brollRestartNonce),
  );

  return {
    ...remote,
    sponsorLogoUrl: resolvedPrimaryLogo,
    sponsorLogos: cleanSponsorLogos,
    sponsorRotationIntervalMs: normalizeSponsorRotationIntervalMs(remote.sponsorRotationIntervalMs),
    brollPlaylist: mergedPlaylist,
    brollActiveIndex: nextActiveIndex,
    brollActiveVideoId: activeItem?.id ?? null,
    brollVideoUrl: activeItem
      ? activeItem.url
      : prev.brollVideoUrl.startsWith('blob:')
      ? prev.brollVideoUrl
      : remote.brollVideoUrl,
    brollFileName: activeItem
      ? activeItem.fileName ?? ''
      : prev.brollVideoUrl.startsWith('blob:')
      ? prev.brollFileName
      : remote.brollFileName,
    brollTransparentCutout:
      localBlobItems.length > 0 ? prev.brollTransparentCutout : remote.brollTransparentCutout,
    brollLoopMode: resolvedLoopMode,
    brollLoop: resolvedLoopMode !== 'OFF',
    brollShuffle: Boolean(remote.brollShuffle),
    brollVersion: normalizeBrollVersion(remote.brollVersion),
    brollPlaybackNonce: resolvedNonce,
    brollRestartNonce: resolvedNonce,
    brollLastTransitionToken: remote.brollLastTransitionToken ?? null,
    onFireYoutubeUrl:
      typeof remote.onFireYoutubeUrl === 'string' && remote.onFireYoutubeUrl.trim()
        ? remote.onFireYoutubeUrl.trim()
        : DEFAULT_BRANDING.onFireYoutubeUrl,
    onFireVideoUrl:
      typeof remote.onFireVideoUrl === 'string' && remote.onFireVideoUrl.trim()
        ? remote.onFireVideoUrl.trim()
        : DEFAULT_BRANDING.onFireVideoUrl,
    onFireVideoFileName:
      typeof remote.onFireVideoUrl === 'string' && remote.onFireVideoUrl.trim()
        ? (remote.onFireVideoFileName ?? '').trim()
        : DEFAULT_BRANDING.onFireVideoFileName,
    onFireChromaKey: normalizeChromaKeyConfig(
      resolveOnFireChromaKeyWithBuiltinUpgrade(
        remote.onFireChromaKey,
        typeof remote.onFireVideoUrl === 'string' && remote.onFireVideoUrl.trim()
          ? remote.onFireVideoUrl.trim()
          : DEFAULT_BRANDING.onFireVideoUrl,
      ),
      true,
    ),
    masterHudBgUrl: resolveMasterHudBgUrlWithDefaultMigration(remote.masterHudBgUrl),
    hudTheme: normalizeHudThemeConfig(remote.hudTheme),
    hudFonts: normalizeHudFontsConfig(remote.hudFonts),
  };
}

export function resolveDefaultTeamForLivePlayer(
  teamSide: TeamSide,
  matchConfig: MatchConfig,
  teams: TeamMetadata[],
): string {
  const candidateId =
    matchConfig.teamASide === teamSide ? matchConfig.teamAId : matchConfig.teamBId;
  if (!candidateId) return '';
  return teams.some((t) => t.id === candidateId) ? candidateId : '';
}

export function buildPlayerFromGsiTelemetry(
  livePlayer: LivePlayerState,
  teamId: string,
): PlayerMetadata {
  const cleanName = livePlayer.name.trim() || livePlayer.steamId64;
  const rawWeapon = (livePlayer.activeWeapon ?? '')
    .replace(/^weapon_/, '')
    .replace(/_silencer(_off)?$/, '')
    .toLowerCase();
  const signatureWeapon =
    rawWeapon && rawWeapon !== 'knife' && !rawWeapon.startsWith('knife_') && rawWeapon !== 'c4'
      ? rawWeapon
      : 'ak47';

  return {
    steamId64: livePlayer.steamId64,
    alias: cleanName,
    realName: cleanName,
    teamId,
    country: '',
    countryCode: '',
    role: 'Rifler',
    signatureWeapon,
    statAdr: livePlayer.adr || 80,
    statKd: livePlayer.deaths > 0 ? Number((livePlayer.kills / livePlayer.deaths).toFixed(2)) : 1.0,
    statHsPercent: livePlayer.hsPercent || 48,
  };
}

export function buildExportTournamentDb(state: {
  tournament: TournamentConfig;
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  fixtures: FixtureItem[];
  activeFixtureId: string | null;
  matchConfig: MatchConfig;
  overlayFlags: StageXDatabaseSnapshot['overlayFlags'];
  branding: StageXDatabaseSnapshot['branding'];
  breakTimer: StageXDatabaseSnapshot['breakTimer'];
  autoDirector: AutoDirectorRules;
  activeScene: BroadcastScene;
  sceneSettings: StageXDatabaseSnapshot['sceneSettings'];
  fixturesScene?: StageXDatabaseSnapshot['fixturesScene'];
  audioConfig: StageXDatabaseSnapshot['audioConfig'];
  hudMode?: HudMode;
  bundledFiles?: Record<string, BundledUploadFile>;
}): StageXDatabaseSnapshot {
  const cleanPlaylist = (Array.isArray(state.branding.brollPlaylist) ? state.branding.brollPlaylist : []).filter(
    (item) => item && typeof item.url === 'string' && !item.url.startsWith('blob:'),
  );
  const cleanActiveIndex =
    cleanPlaylist.length > 0
      ? Math.min(Math.max(0, state.branding.brollActiveIndex ?? 0), cleanPlaylist.length - 1)
      : 0;
  const cleanActiveItem = cleanPlaylist[cleanActiveIndex];
  const stripBlobUrl = (raw: string | undefined | null): string => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return /^blob:/i.test(trimmed) ? '' : trimmed;
  };
  const cleanSponsorLogos = sanitizeSponsorLogos(state.branding.sponsorLogos);
  const rawBrandingObj = { ...(state.branding as TournamentBranding & { mapScreenshots?: unknown }) };
  delete rawBrandingObj.mapScreenshots;
  const cleanBranding: TournamentBranding = {
    ...rawBrandingObj,
    keyArtUrl: stripBlobUrl(state.branding.keyArtUrl),
    masterHudBgUrl: stripBlobUrl(state.branding.masterHudBgUrl),
    verticalRailSceneBgUrl: stripBlobUrl(state.branding.verticalRailSceneBgUrl),
    trophyIconUrl: stripBlobUrl(state.branding.trophyIconUrl),
    organizerLogoUrl: stripBlobUrl(state.branding.organizerLogoUrl),
    sponsorLogoUrl: stripBlobUrl(state.branding.sponsorLogoUrl),
    sponsorLogos: cleanSponsorLogos,
    sponsorRotationIntervalMs: normalizeSponsorRotationIntervalMs(state.branding.sponsorRotationIntervalMs),
    brollPlaylist: cleanPlaylist,
    brollActiveIndex: cleanActiveIndex,
    brollVideoUrl: state.branding.brollVideoUrl.startsWith('blob:')
      ? cleanActiveItem?.url ?? ''
      : state.branding.brollVideoUrl,
    brollFileName: state.branding.brollVideoUrl.startsWith('blob:')
      ? cleanActiveItem?.fileName ?? ''
      : state.branding.brollFileName,
    onFireYoutubeUrl:
      typeof state.branding.onFireYoutubeUrl === 'string' && state.branding.onFireYoutubeUrl.trim()
        ? state.branding.onFireYoutubeUrl.trim()
        : DEFAULT_BRANDING.onFireYoutubeUrl,
    onFireVideoUrl: stripBlobUrl(state.branding.onFireVideoUrl),
    onFireVideoFileName: stripBlobUrl(state.branding.onFireVideoUrl)
      ? (state.branding.onFireVideoFileName ?? '').trim()
      : '',
    onFireChromaKey: normalizeChromaKeyConfig(state.branding.onFireChromaKey, true),
    hudTheme: normalizeHudThemeConfig(state.branding.hudTheme),
    hudFonts: normalizeHudFontsConfig(state.branding.hudFonts),
  };

  const cleanTeams = state.teams.map((t) => ({
    ...t,
    logoUrl: stripBlobUrl(t.logoUrl),
  }));
  const cleanPlayers = state.players.map((p) => ({
    ...p,
  }));

  const cleanStingerUrl = state.audioConfig.stingerVideoUrl.startsWith('blob:')
    ? ''
    : state.audioConfig.stingerVideoUrl;
  const cleanAudio: AudioDirectorConfig = {
    ...DEFAULT_AUDIO_CONFIG,
    ...state.audioConfig,
    categories: normalizeMusicCategories(state.audioConfig.categories),
    tracks: state.audioConfig.tracks.filter((t) => !t.url.startsWith('blob:')),
    stingerVideoUrl: cleanStingerUrl,
    stingerFileName: cleanStingerUrl ? state.audioConfig.stingerFileName : '',
    stingerDurationSec: cleanStingerUrl ? state.audioConfig.stingerDurationSec ?? 0 : 0,
    stingerCutPointMs: normalizeStingerCutPointMs(state.audioConfig.stingerCutPointMs),
    stingerChromaKey: normalizeChromaKeyConfig(state.audioConfig.stingerChromaKey),
    pistolRoundStingerMode:
      state.audioConfig.pistolRoundStingerMode === 'COUNTDOWN_SHOWTIME'
        ? 'COUNTDOWN_SHOWTIME'
        : 'CUSTOM_STINGER',
  };

  const normalizedTournament: TournamentConfig = {
    ...state.tournament,
    activeMapPool:
      Array.isArray(state.tournament.activeMapPool) && state.tournament.activeMapPool.length > 0
        ? sortMapIdsAlphabetically(state.tournament.activeMapPool)
        : DEFAULT_TOURNAMENT.activeMapPool,
  };

  const cleanFixturesScene =
    state.fixturesScene !== undefined
      ? (() => {
          const sanitized = sanitizeFixturesSceneConfig(state.fixturesScene);
          return {
            ...sanitized,
            rows: sanitized.rows.map((row) => ({
              ...row,
              teamALogoUrl: stripBlobUrl(row.teamALogoUrl),
              teamBLogoUrl: stripBlobUrl(row.teamBLogoUrl),
            })),
          };
        })()
      : undefined;

  const cleanHudMode = sanitizeHudMode(state.hudMode);
  const cleanOverlayFlags = sanitizeOverlayFlags(state.overlayFlags);
  const cleanSceneSettings = sanitizeSceneSettings(state.sceneSettings);
  const cleanAutoDirector: AutoDirectorRules = {
    ...DEFAULT_AUTO_DIRECTOR,
    ...state.autoDirector,
  };
  const themeSettings: TournamentThemeBundle = {
    hudTheme: cleanBranding.hudTheme!,
    hudFonts: cleanBranding.hudFonts!,
    overlayFlags: cleanOverlayFlags,
    sceneSettings: cleanSceneSettings,
    autoDirector: cleanAutoDirector,
    hudMode: cleanHudMode,
  };

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    tournament: normalizedTournament,
    teams: cleanTeams,
    players: cleanPlayers,
    fixtures: state.fixtures,
    activeFixtureId: state.activeFixtureId,
    matchConfig: state.matchConfig,
    overlayFlags: cleanOverlayFlags,
    branding: cleanBranding,
    breakTimer: state.breakTimer,
    autoDirector: cleanAutoDirector,
    activeScene: state.activeScene,
    sceneSettings: cleanSceneSettings,
    hudMode: cleanHudMode,
    themeSettings,
    ...(cleanFixturesScene !== undefined ? { fixturesScene: cleanFixturesScene } : {}),
    audioConfig: cleanAudio,
    ...(state.bundledFiles && Object.keys(state.bundledFiles).length > 0
      ? { bundledFiles: state.bundledFiles }
      : {}),
  };
}

/**
 * Extracts validated `bundledFiles` entries from a raw imported tournament JSON payload
 * (including wrapper objects like `{ snapshot: ... }`, `{ data: ... }`, `{ state: ... }`)
 * so the server can write uploaded fonts/audio/video/images back to `uploads/` before
 * runtime normalization strips binary payloads from live state.
 */
export function extractBundledFilesFromRawImport(
  raw: unknown,
): Record<string, BundledUploadFile> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const candidates: unknown[] = [
    obj.bundledFiles,
    obj.snapshot && typeof obj.snapshot === 'object'
      ? (obj.snapshot as Record<string, unknown>).bundledFiles
      : undefined,
    obj.data && typeof obj.data === 'object'
      ? (obj.data as Record<string, unknown>).bundledFiles
      : undefined,
    obj.state && typeof obj.state === 'object'
      ? (obj.state as Record<string, unknown>).bundledFiles
      : undefined,
  ];

  const out: Record<string, BundledUploadFile> = {};
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    for (const [key, value] of Object.entries(candidate as Record<string, unknown>)) {
      if (typeof key !== 'string' || !key.trim().startsWith('/uploads/')) continue;
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const entry = value as Record<string, unknown>;
      if (typeof entry.dataBase64 !== 'string' || !entry.dataBase64.trim()) continue;
      out[key.trim()] = {
        mimeType:
          typeof entry.mimeType === 'string' && entry.mimeType.trim()
            ? entry.mimeType.trim()
            : 'application/octet-stream',
        dataBase64: entry.dataBase64.trim(),
        sizeBytes:
          typeof entry.sizeBytes === 'number' && Number.isFinite(entry.sizeBytes) && entry.sizeBytes >= 0
            ? Math.round(entry.sizeBytes)
            : Math.floor((entry.dataBase64.trim().length * 3) / 4),
      };
    }
    if (Object.keys(out).length > 0) break;
  }
  return out;
}

export interface ImportedDbCounts {
  teams: number;
  players: number;
  tournaments: number;
  fixtures: number;
}

export function countImportedDbSummary(snapshot: StageXDatabaseSnapshot): ImportedDbCounts {
  const teamsCount = Array.isArray(snapshot.teams) ? snapshot.teams.length : 0;
  const playersCount = Array.isArray(snapshot.players) ? snapshot.players.length : 0;
  const fixturesCount = Array.isArray(snapshot.fixtures) ? snapshot.fixtures.length : 0;
  const hasTournament = Boolean(
    snapshot.tournament &&
      (snapshot.tournament.name?.trim() ||
        snapshot.tournament.id?.trim() ||
        (Array.isArray(snapshot.tournament.groups) && snapshot.tournament.groups.length > 0)),
  );
  return {
    teams: teamsCount,
    players: playersCount,
    tournaments: hasTournament ? 1 : 0,
    fixtures: fixturesCount,
  };
}

export function formatDbImportSummaryToast(counts: ImportedDbCounts): string {
  const plural = (n: number, singular: string, pluralForm: string) =>
    `${n} ${n === 1 ? singular : pluralForm}`;
  return `Database imported: ${plural(counts.teams, 'team', 'teams')}, ${plural(
    counts.players,
    'player',
    'players',
  )}, ${plural(counts.tournaments, 'tournament', 'tournaments')}`;
}

const LEGACY_SEED_TEAM_ID_SET = new Set([
  'team-vgd',
  'team-nsf',
  'team-apx',
  'team-irl',
  'team-slr',
  'team-cwl',
  'team-phn',
  'team-znt',
  'team-spirit',
  'team-falcons',
  'team-vit',
  'team-vitality',
  'team-1795002050148-zib',
]);

const LEGACY_SEED_NAME_PATTERN =
  /\b(team\s+vitality|vitality|team\s+spirit|spirit|team\s+falcons|falcons|starpro|alex\s+star|stagex\s+championship|stagex\s+partner)\b/i;

export function isLegacySeedTeam(team: Partial<TeamMetadata> | null | undefined): boolean {
  if (!team || typeof team !== 'object') return false;
  if (typeof team.id === 'string' && LEGACY_SEED_TEAM_ID_SET.has(team.id.trim().toLowerCase())) {
    return true;
  }
  if (typeof team.logoUrl === 'string' && /\/logos\/vitality\.svg$/i.test(team.logoUrl.trim())) {
    return true;
  }
  const shortTag = typeof team.shortName === 'string' ? team.shortName.trim().toUpperCase() : '';
  const displayShort =
    typeof team.displayShortName === 'string' ? team.displayShortName.trim().toUpperCase() : '';
  if (shortTag === 'VIT' || displayShort === 'VIT' || displayShort === 'VITALITY') {
    return true;
  }
  const fields = [team.name, team.displayShortName, team.shortName];
  return fields.some(
    (val) =>
      typeof val === 'string' &&
      /\b(team\s+vitality|vitality|team\s+spirit|spirit|team\s+falcons|falcons|starpro)\b/i.test(
        val.trim(),
      ),
  );
}

export function isLegacySeedPlayer(
  player: Partial<PlayerMetadata> | null | undefined,
  purgedTeamIds?: Set<string>,
): boolean {
  if (!player || typeof player !== 'object') return false;
  if (
    purgedTeamIds &&
    typeof player.teamId === 'string' &&
    player.teamId.trim() !== '' &&
    purgedTeamIds.has(player.teamId)
  ) {
    return true;
  }
  if (typeof player.teamId === 'string' && LEGACY_SEED_TEAM_ID_SET.has(player.teamId.trim().toLowerCase())) {
    return true;
  }
  const fields = [player.alias, player.realName];
  return fields.some(
    (val) =>
      typeof val === 'string' &&
      /\b(starpro|alex\s+star|team\s+spirit|team\s+falcons|team\s+vitality)\b/i.test(val.trim()),
  );
}

export function isLegacySeedText(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return LEGACY_SEED_NAME_PATTERN.test(trimmed);
}

/**
 * Purges legacy built-in placeholder records ("Spirit", "Team Spirit", "Falcons",
 * "Team Falcons", "StarPro", and legacy default tournament/partner strings) from
 * any hydrated snapshot so old SQLite / JSON / localStorage files never re-inject them.
 */
export function purgeLegacySeedEntries(
  snapshot: StageXDatabaseSnapshot,
): { cleaned: StageXDatabaseSnapshot; didPurge: boolean } {
  let didPurge = false;
  const purgedTeamIds = new Set<string>(LEGACY_SEED_TEAM_ID_SET);

  const rawTeams = Array.isArray(snapshot.teams) ? snapshot.teams : [];
  const cleanedTeams: TeamMetadata[] = [];
  for (const t of rawTeams) {
    if (!t || isLegacySeedTeam(t)) {
      if (t?.id) purgedTeamIds.add(t.id);
      didPurge = true;
      continue;
    }
    cleanedTeams.push(normalizeTeamMetadata(t));
  }

  const rawPlayers = Array.isArray(snapshot.players) ? snapshot.players : [];
  const cleanedPlayers = rawPlayers.filter((p) => {
    if (!p || isLegacySeedPlayer(p, purgedTeamIds)) {
      didPurge = true;
      return false;
    }
    return true;
  });

  const rawFixtures = Array.isArray(snapshot.fixtures) ? snapshot.fixtures : [];
  const cleanedFixtures = rawFixtures.filter((f) => {
    if (
      !f ||
      purgedTeamIds.has(f.teamAId) ||
      purgedTeamIds.has(f.teamBId) ||
      isLegacySeedText(f.broadcastHeadline)
    ) {
      didPurge = true;
      return false;
    }
    return true;
  });

  const activeFixtureId =
    snapshot.activeFixtureId && cleanedFixtures.some((f) => f.id === snapshot.activeFixtureId)
      ? snapshot.activeFixtureId
      : snapshot.activeFixtureId && rawFixtures.length !== cleanedFixtures.length
      ? null
      : snapshot.activeFixtureId;

  const rawTeamAId = snapshot.matchConfig?.teamAId ?? '';
  const rawTeamBId = snapshot.matchConfig?.teamBId ?? '';
  const nextTeamAId = purgedTeamIds.has(rawTeamAId) ? '' : rawTeamAId;
  const nextTeamBId = purgedTeamIds.has(rawTeamBId) ? '' : rawTeamBId;
  if (nextTeamAId !== rawTeamAId || nextTeamBId !== rawTeamBId) {
    didPurge = true;
  }

  const rawVetoSteps = Array.isArray(snapshot.matchConfig?.vetoSteps)
    ? snapshot.matchConfig.vetoSteps
    : [];
  const cleanedVetoSteps = rawVetoSteps.map((step) => {
    if (step.teamId && purgedTeamIds.has(step.teamId)) {
      didPurge = true;
      return { ...step, teamId: '' };
    }
    return step;
  });

  const rawTourney = snapshot.tournament ?? DEFAULT_TOURNAMENT;
  const isLegacyTourney =
    rawTourney.id === 'stagex-main-event' || isLegacySeedText(rawTourney.name);
  if (isLegacyTourney) didPurge = true;
  const cleanedGroups = (Array.isArray(rawTourney.groups) ? rawTourney.groups : [])
    .filter((g) => {
      if (!g || g.id === 'grp-a' || g.id === 'grp-b') {
        didPurge = true;
        return false;
      }
      return true;
    })
    .map((g) => {
      const nextIds = (Array.isArray(g.teamIds) ? g.teamIds : []).filter(
        (id) => !purgedTeamIds.has(id),
      );
      if (nextIds.length !== (g.teamIds?.length ?? 0)) didPurge = true;
      return { ...g, teamIds: nextIds };
    });

  const rawBranding = snapshot.branding ?? DEFAULT_BRANDING;
  const nextTournamentTitle = isLegacySeedText(rawBranding.tournamentTitle)
    ? ''
    : rawBranding.tournamentTitle ?? '';
  const nextSponsorName = isLegacySeedText(rawBranding.sponsorName)
    ? ''
    : rawBranding.sponsorName ?? '';
  if (
    nextTournamentTitle !== (rawBranding.tournamentTitle ?? '') ||
    nextSponsorName !== (rawBranding.sponsorName ?? '')
  ) {
    didPurge = true;
  }

  const rawBreak = snapshot.breakTimer ?? DEFAULT_BREAK_TIMER;
  const nextHeadline = isLegacySeedText(rawBreak.headline) ? '' : rawBreak.headline ?? '';
  const nextSubtext = isLegacySeedText(rawBreak.subtext) ? '' : rawBreak.subtext ?? '';
  const nextRotatingHeadlines = (
    Array.isArray(rawBreak.rotatingHeadlines) ? rawBreak.rotatingHeadlines : []
  ).filter((item) => {
    if (isLegacySeedText(item)) {
      didPurge = true;
      return false;
    }
    return true;
  });
  const nextTickerItems = (
    Array.isArray(rawBreak.tickerItems) ? rawBreak.tickerItems : []
  ).filter((item) => {
    if (isLegacySeedText(item)) {
      didPurge = true;
      return false;
    }
    return true;
  });
  if (nextHeadline !== (rawBreak.headline ?? '') || nextSubtext !== (rawBreak.subtext ?? '')) {
    didPurge = true;
  }

  const rawSpotlight = snapshot.sceneSettings?.spotlightSteamId64 ?? '';
  const purgedPlayerSteamIds = new Set(
    rawPlayers
      .filter((p) => p && isLegacySeedPlayer(p, purgedTeamIds))
      .map((p) => p.steamId64),
  );
  const nextSpotlight = purgedPlayerSteamIds.has(rawSpotlight) ? '' : rawSpotlight;
  if (nextSpotlight !== rawSpotlight) didPurge = true;

  const sanitizedRawBranding = { ...(rawBranding as TournamentBranding & { mapScreenshots?: unknown }) };
  delete sanitizedRawBranding.mapScreenshots;

  return {
    didPurge,
    cleaned: {
      ...snapshot,
      teams: cleanedTeams,
      players: cleanedPlayers,
      fixtures: cleanedFixtures,
      activeFixtureId,
      tournament: {
        ...DEFAULT_TOURNAMENT,
        ...rawTourney,
        id: isLegacyTourney ? '' : rawTourney.id ?? '',
        name: isLegacyTourney ? '' : rawTourney.name ?? '',
        activeMapPool:
          Array.isArray(rawTourney.activeMapPool) && rawTourney.activeMapPool.length > 0
            ? sortMapIdsAlphabetically(rawTourney.activeMapPool)
            : DEFAULT_TOURNAMENT.activeMapPool,
        groups: cleanedGroups,
      },
      matchConfig: {
        ...DEFAULT_MATCH_CONFIG,
        ...(snapshot.matchConfig ?? {}),
        teamAId: nextTeamAId,
        teamBId: nextTeamBId,
        vetoSteps: cleanedVetoSteps,
      },
      branding: {
        ...DEFAULT_BRANDING,
        ...sanitizedRawBranding,
        tournamentTitle: nextTournamentTitle,
        sponsorName: nextSponsorName,
        hudTheme: normalizeHudThemeConfig(sanitizedRawBranding.hudTheme),
        hudFonts: normalizeHudFontsConfig(sanitizedRawBranding.hudFonts),
      },
      breakTimer: {
        ...DEFAULT_BREAK_TIMER,
        ...rawBreak,
        headline: nextHeadline,
        subtext: nextSubtext,
        rotatingHeadlines: nextRotatingHeadlines,
        tickerItems: nextTickerItems,
      },
      sceneSettings: {
        ...DEFAULT_SCENE_SETTINGS,
        ...(snapshot.sceneSettings ?? {}),
        spotlightSteamId64: nextSpotlight,
      },
    },
  };
}

function unwrapImportedDbPayload(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid StageX database JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  for (const wrapperKey of ['data', 'state', 'snapshot', 'database', 'db']) {
    const inner = obj[wrapperKey];
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      const innerRec = inner as Record<string, unknown>;
      if (
        'teams' in innerRec ||
        'players' in innerRec ||
        'tournament' in innerRec ||
        'tournaments' in innerRec ||
        'fixtures' in innerRec ||
        'matchConfig' in innerRec ||
        'match' in innerRec
      ) {
        return innerRec;
      }
    }
  }
  return obj;
}

function normalizeImportedTeam(raw: unknown, idx: number): TeamMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = String(r.name ?? r.teamName ?? r.title ?? '').trim();
  const shortRaw = String(r.shortName ?? r.tag ?? r.code ?? r.acronym ?? '').trim();
  const id = String(r.id ?? r.teamId ?? '').trim() || `team-imp-${idx + 1}`;
  if (!name && !shortRaw) return null;
  const logoRaw = String(r.logoUrl ?? r.logo ?? r.iconUrl ?? '').trim();
  const primaryColor = String(r.primaryColor ?? r.color ?? '#38BDF8').trim() || '#38BDF8';
  const logoBgRaw = typeof r.logoBgColor === 'string' ? r.logoBgColor.trim() : undefined;
  const logoModeRaw =
    r.logoColorMode === 'MONO_WHITE' ||
    r.logoColorMode === 'MONO_BLACK' ||
    r.logoColorMode === 'ORIGINAL'
      ? r.logoColorMode
      : undefined;
  return normalizeTeamMetadata({
    id,
    name: name || shortRaw,
    shortName: shortRaw || name.slice(0, 4).toUpperCase(),
    displayShortName: typeof r.displayShortName === 'string' ? r.displayShortName : undefined,
    logoUrl: /^blob:/i.test(logoRaw) ? '' : logoRaw,
    logoColorMode: logoModeRaw,
    logoBgColor: logoBgRaw || undefined,
    primaryColor,
    country: String(r.country ?? '').trim(),
  });
}

function normalizeImportedPlayer(raw: unknown, idx: number): PlayerMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const steamId64 = String(
    r.steamId64 ?? r.steam_id64 ?? r.steamId ?? r.steamid ?? r.id ?? '',
  ).trim();
  const alias = String(r.alias ?? r.name ?? r.nickname ?? r.ign ?? '').trim();
  if (!steamId64 && !alias) return null;
  const optNum = (a: unknown, b?: unknown): number | undefined => {
    const val = a !== undefined && a !== null && a !== '' ? Number(a) : b !== undefined && b !== null && b !== '' ? Number(b) : NaN;
    return Number.isFinite(val) ? val : undefined;
  };

  const role = normalizePlayerRole(r.role, 'Rifler');
  const tSubrole = normalizeTSideSubrole(r.tSubrole ?? r.t_subrole);
  const ctSubrole = normalizeCtSideSubrole(r.ctSubrole ?? r.ct_subrole);

  const rawAvatar = String(
    r.avatarUrl ?? r.avatar_url ?? r.photoUrl ?? r.photo_url ?? '',
  ).trim();
  const cleanAvatarUrl = /^blob:/i.test(rawAvatar) ? '' : rawAvatar;
  const cleanAvatarFraming = normalizePlayerAvatarFraming(
    r.avatarFraming ?? r.avatar_framing,
  );

  const rawVdoNinja = String(
    r.vdoNinjaUrl ?? r.vdo_ninja_url ?? r.vdoNinja ?? '',
  ).trim();
  const cleanVdoNinjaUrl = rawVdoNinja ? normalizeVdoNinjaEmbedUrl(rawVdoNinja) : '';

  const rawAdditional =
    r.additionalSteamId64s ?? r.additional_steam_ids ?? r.altSteamIds ?? r.alt_steamids;
  const normalizedPrimaryId = steamId64 || `player-imp-${idx + 1}`;
  const additionalSteamId64s = normalizeAdditionalSteamId64s(rawAdditional, normalizedPrimaryId);

  return {
    steamId64: normalizedPrimaryId,
    ...(additionalSteamId64s.length > 0 ? { additionalSteamId64s } : {}),
    alias: alias || normalizedPrimaryId,
    realName: String(r.realName ?? r.real_name ?? '').trim(),
    teamId: String(r.teamId ?? r.team_id ?? '').trim(),
    country: String(r.countryCode ?? r.country ?? '').trim().toUpperCase(),
    countryCode: (() => {
      const c = String(r.countryCode ?? r.country ?? '').trim().toUpperCase();
      return /^[A-Z]{2}$/.test(c) ? c : '';
    })(),
    role,
    ...(tSubrole ? { tSubrole } : {}),
    ...(ctSubrole ? { ctSubrole } : {}),
    ...(cleanAvatarUrl ? { avatarUrl: cleanAvatarUrl } : {}),
    ...(cleanAvatarFraming ? { avatarFraming: cleanAvatarFraming } : {}),
    ...(cleanVdoNinjaUrl ? { vdoNinjaUrl: cleanVdoNinjaUrl } : {}),
    signatureWeapon: typeof r.signatureWeapon === 'string' ? r.signatureWeapon : undefined,
    statAdr: optNum(r.statAdr, r.adr),
    statKd: optNum(r.statKd, r.kd),
    statHsPercent: optNum(r.statHsPercent, r.hsPercent),
    statKills: optNum(r.statKills, r.kills),
    statDeaths: optNum(r.statDeaths, r.deaths),
    statHeadshots: optNum(r.statHeadshots, r.headshots),
    statDamage: optNum(r.statDamage, r.damage),
    statRoundsPlayed: optNum(r.statRoundsPlayed, r.roundsPlayed),
    statWeaponKills:
      r.statWeaponKills && typeof r.statWeaponKills === 'object'
        ? (r.statWeaponKills as Record<string, number>)
        : undefined,
    statRating: optNum(r.statRating, r.rating),
    statKast: optNum(r.statKast, r.kast),
    statMultiKills: optNum(r.statMultiKills, r.multiKills),
    statOpeningKills: optNum(r.statOpeningKills, r.openingKills),
    statClutches: optNum(r.statClutches, r.clutches),
  };
}

function normalizeImportedFixture(raw: unknown, idx: number): FixtureItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const teamAId = String(r.teamAId ?? r.team_a_id ?? '').trim();
  const teamBId = String(r.teamBId ?? r.team_b_id ?? '').trim();
  if (!teamAId && !teamBId) return null;
  const statusRaw = String(r.status ?? 'SCHEDULED').toUpperCase();
  const status: FixtureItem['status'] =
    statusRaw === 'LIVE' || statusRaw === 'COMPLETED' ? statusRaw : 'SCHEDULED';
  const fmtRaw = String(r.seriesFormat ?? r.format ?? 'BO3').toUpperCase();
  const seriesFormat: FixtureItem['seriesFormat'] =
    fmtRaw === 'BO1' || fmtRaw === 'BO2' || fmtRaw === 'BO5' ? fmtRaw : 'BO3';
  return {
    id: String(r.id ?? '').trim() || `fixture-imp-${idx + 1}`,
    teamAId,
    teamBId,
    scheduledAt: String(r.scheduledAt ?? r.timeLabel ?? '').trim(),
    seriesFormat,
    stageSubtitle: String(r.stageSubtitle ?? r.stageLabel ?? '').trim(),
    stageGroup: typeof r.stageGroup === 'string' ? r.stageGroup : undefined,
    broadcastHeadline: String(r.broadcastHeadline ?? '').trim(),
    status,
    scoreA: typeof r.scoreA === 'number' ? r.scoreA : undefined,
    scoreB: typeof r.scoreB === 'number' ? r.scoreB : undefined,
    roundsA: typeof r.roundsA === 'number' ? r.roundsA : undefined,
    roundsB: typeof r.roundsB === 'number' ? r.roundsB : undefined,
  };
}

export function normalizeImportedTournamentDb(rawInput: unknown): StageXDatabaseSnapshot {
  const payload = unwrapImportedDbPayload(rawInput);

  const hasKnownSection =
    Array.isArray(payload.teams) ||
    Array.isArray(payload.players) ||
    Array.isArray(payload.fixtures) ||
    Array.isArray(payload.tournaments) ||
    (payload.tournament && typeof payload.tournament === 'object') ||
    (payload.matchConfig && typeof payload.matchConfig === 'object') ||
    (payload.match && typeof payload.match === 'object') ||
    (payload.branding && typeof payload.branding === 'object');

  if (!hasKnownSection) {
    throw new Error(
      'Unrecognized database file. JSON must include teams, players, tournament, or match data.',
    );
  }

  const normalizedTeams = (Array.isArray(payload.teams) ? payload.teams : [])
    .map((item, idx) => normalizeImportedTeam(item, idx))
    .filter((item): item is TeamMetadata => Boolean(item));

  const normalizedPlayers = (Array.isArray(payload.players) ? payload.players : [])
    .map((item, idx) => normalizeImportedPlayer(item, idx))
    .filter((item): item is PlayerMetadata => Boolean(item));

  const normalizedFixtures = (Array.isArray(payload.fixtures) ? payload.fixtures : [])
    .map((item, idx) => normalizeImportedFixture(item, idx))
    .filter((item): item is FixtureItem => Boolean(item));

  // Support both `tournament: { ... }` and legacy/wrapped `tournaments: [ { ... } ]`
  const rawTournamentCandidate =
    payload.tournament && typeof payload.tournament === 'object' && !Array.isArray(payload.tournament)
      ? (payload.tournament as Partial<TournamentConfig>)
      : Array.isArray(payload.tournaments) && payload.tournaments.length > 0 && typeof payload.tournaments[0] === 'object'
      ? (payload.tournaments[0] as Partial<TournamentConfig>)
      : {};

  const tournament: TournamentConfig = {
    ...DEFAULT_TOURNAMENT,
    ...rawTournamentCandidate,
    id:
      typeof rawTournamentCandidate.id === 'string'
        ? rawTournamentCandidate.id
        : rawTournamentCandidate.name?.trim()
        ? `tourney-${rawTournamentCandidate.name
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')}`
        : '',
    name: typeof rawTournamentCandidate.name === 'string' ? rawTournamentCandidate.name : '',
    groups: Array.isArray(rawTournamentCandidate.groups) ? rawTournamentCandidate.groups : [],
    activeMapPool:
      Array.isArray(rawTournamentCandidate.activeMapPool) &&
      rawTournamentCandidate.activeMapPool.length > 0
        ? sortMapIdsAlphabetically(rawTournamentCandidate.activeMapPool)
        : DEFAULT_TOURNAMENT.activeMapPool,
  };

  const rawMatchConfig =
    payload.matchConfig && typeof payload.matchConfig === 'object'
      ? (payload.matchConfig as Partial<MatchConfig>)
      : payload.match && typeof payload.match === 'object'
      ? (payload.match as Partial<MatchConfig>)
      : {};

  const rawSeriesFmt = String(rawMatchConfig.seriesFormat ?? DEFAULT_MATCH_CONFIG.seriesFormat).toUpperCase();
  const seriesFormat: SeriesFormat =
    rawSeriesFmt === 'BO1' || rawSeriesFmt === 'BO2' || rawSeriesFmt === 'BO5'
      ? rawSeriesFmt
      : 'BO3';

  const normalizedVetoSteps: VetoStep[] = (
    Array.isArray(rawMatchConfig.vetoSteps) ? rawMatchConfig.vetoSteps : []
  )
    .filter((v): v is VetoStep => Boolean(v && typeof v === 'object' && v.mapName))
    .map((v, idx) => ({
      id: typeof v.id === 'string' && v.id.trim() ? v.id.trim() : `veto-imp-${idx + 1}`,
      mapName: String(v.mapName),
      action:
        v.action === 'BAN' || v.action === 'DECIDER' || v.action === 'PICK'
          ? v.action
          : 'PICK',
      teamId: typeof v.teamId === 'string' && v.teamId.trim() ? v.teamId.trim() : null,
      status:
        v.status === 'LIVE' || v.status === 'COMPLETED' || v.status === 'UPCOMING'
          ? v.status
          : 'UPCOMING',
      scoreA: typeof v.scoreA === 'number' && Number.isFinite(v.scoreA) ? v.scoreA : undefined,
      scoreB: typeof v.scoreB === 'number' && Number.isFinite(v.scoreB) ? v.scoreB : undefined,
      sidePick: v.sidePick === 'CT' || v.sidePick === 'T' ? v.sidePick : null,
      sidePickTeamId:
        typeof v.sidePickTeamId === 'string' && v.sidePickTeamId.trim()
          ? v.sidePickTeamId.trim()
          : null,
    }));

  const forfeitWinner = normalizeForfeitWinner(rawMatchConfig.forfeitWinner);
  const forfeitLabel = normalizeForfeitLabel(rawMatchConfig.forfeitLabel);
  const hudTeamOrder = normalizeHudTeamOrder(rawMatchConfig.hudTeamOrder);

  const matchConfig: MatchConfig = {
    ...DEFAULT_MATCH_CONFIG,
    ...rawMatchConfig,
    hudTeamOrder,
    seriesFormat,
    vetoSteps: normalizedVetoSteps,
    forfeitWinner,
    forfeitLabel,
  };

  const rawBranding =
    payload.branding && typeof payload.branding === 'object'
      ? { ...(payload.branding as Partial<TournamentBranding> & { mapScreenshots?: unknown }) }
      : {};
  delete rawBranding.mapScreenshots;
  const fallbackSponsors = Array.isArray(payload.sponsors)
    ? sanitizeSponsorLogos(payload.sponsors as TournamentBranding['sponsorLogos'])
    : [];
  const mergedSponsorLogos = sanitizeSponsorLogos(
    Array.isArray(rawBranding.sponsorLogos) && rawBranding.sponsorLogos.length > 0
      ? rawBranding.sponsorLogos
      : fallbackSponsors,
  );
  const cleanBrollPlaylist = (
    Array.isArray(rawBranding.brollPlaylist) ? rawBranding.brollPlaylist : []
  ).filter((item) => item && typeof item.url === 'string' && !/^blob:/i.test(item.url.trim()));
  const cleanBrollVideoUrl =
    typeof rawBranding.brollVideoUrl === 'string' && !/^blob:/i.test(rawBranding.brollVideoUrl.trim())
      ? rawBranding.brollVideoUrl
      : cleanBrollPlaylist[0]?.url ?? '';

  const stripImportedBlob = (raw: unknown): string => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return /^blob:/i.test(trimmed) ? '' : trimmed;
  };

  const rawThemeSettings =
    payload.themeSettings && typeof payload.themeSettings === 'object' && !Array.isArray(payload.themeSettings)
      ? (payload.themeSettings as Record<string, unknown>)
      : null;
  const mergedHudThemeSource =
    rawBranding.hudTheme ??
    rawThemeSettings?.hudTheme ??
    payload.hudTheme ??
    payload.colorTheme;
  const mergedHudFontsSource =
    rawBranding.hudFonts ??
    rawThemeSettings?.hudFonts ??
    payload.hudFonts;
  const mergedOverlayFlagsSource =
    (payload.overlayFlags ?? rawThemeSettings?.overlayFlags) as Partial<OverlayFlags> | undefined;
  const mergedSceneSettingsSource =
    (payload.sceneSettings ?? rawThemeSettings?.sceneSettings) as Partial<SceneSettings> | undefined;
  const mergedAutoDirectorSource =
    (payload.autoDirector ?? rawThemeSettings?.autoDirector) as Partial<AutoDirectorRules> | undefined;
  const normalizedHudMode = sanitizeHudMode(payload.hudMode ?? rawThemeSettings?.hudMode);

  const branding: TournamentBranding = {
    ...DEFAULT_BRANDING,
    ...rawBranding,
    tournamentTitle: rawBranding.tournamentTitle?.trim() || tournament.name || '',
    keyArtUrl: stripImportedBlob(rawBranding.keyArtUrl),
    masterHudBgUrl: stripImportedBlob(rawBranding.masterHudBgUrl),
    verticalRailSceneBgUrl: stripImportedBlob(rawBranding.verticalRailSceneBgUrl),
    trophyIconUrl: stripImportedBlob(rawBranding.trophyIconUrl),
    organizerLogoUrl: stripImportedBlob(rawBranding.organizerLogoUrl),
    sponsorName:
      rawBranding.sponsorName ??
      (typeof payload.sponsorName === 'string' ? payload.sponsorName : ''),
    sponsorLogoUrl: stripImportedBlob(rawBranding.sponsorLogoUrl),
    sponsorLogos: mergedSponsorLogos,
    sponsorRotationIntervalMs: normalizeSponsorRotationIntervalMs(
      rawBranding.sponsorRotationIntervalMs,
    ),
    brollPlaylist: cleanBrollPlaylist,
    brollVideoUrl: cleanBrollVideoUrl,
    brollActiveIndex:
      typeof rawBranding.brollActiveIndex === 'number' && rawBranding.brollActiveIndex >= 0
        ? Math.min(rawBranding.brollActiveIndex, Math.max(0, cleanBrollPlaylist.length - 1))
        : 0,
    onFireYoutubeUrl:
      typeof rawBranding.onFireYoutubeUrl === 'string' && rawBranding.onFireYoutubeUrl.trim()
        ? rawBranding.onFireYoutubeUrl.trim()
        : DEFAULT_BRANDING.onFireYoutubeUrl,
    onFireVideoUrl:
      stripImportedBlob(rawBranding.onFireVideoUrl) || DEFAULT_BRANDING.onFireVideoUrl,
    onFireVideoFileName: stripImportedBlob(rawBranding.onFireVideoUrl)
      ? typeof rawBranding.onFireVideoFileName === 'string'
        ? rawBranding.onFireVideoFileName.trim()
        : ''
      : DEFAULT_BRANDING.onFireVideoFileName,
    onFireChromaKey: normalizeChromaKeyConfig(
      resolveOnFireChromaKeyWithBuiltinUpgrade(
        rawBranding.onFireChromaKey,
        stripImportedBlob(rawBranding.onFireVideoUrl) || DEFAULT_BRANDING.onFireVideoUrl,
      ),
      true,
    ),
    hudTheme: normalizeHudThemeConfig(
      mergedHudThemeSource as Parameters<typeof normalizeHudThemeConfig>[0],
    ),
    hudFonts: normalizeHudFontsConfig(
      mergedHudFontsSource as Parameters<typeof normalizeHudFontsConfig>[0],
    ),
  };

  const rawAudioRecord = (
    payload.audioConfig && typeof payload.audioConfig === 'object'
      ? { ...(payload.audioConfig as Record<string, unknown>) }
      : {}
  );
  delete rawAudioRecord.h2hVideoUrl;
  delete rawAudioRecord.h2hVideoFileName;
  delete rawAudioRecord.h2hVideoDurationSec;
  delete rawAudioRecord.h2hVideoHasAudio;
  delete rawAudioRecord.h2hChromaKey;
  delete rawAudioRecord.h2hStingerTriggerNonce;
  const rawAudio = rawAudioRecord as Partial<AudioDirectorConfig>;
  const cleanTracks = (Array.isArray(rawAudio.tracks) ? rawAudio.tracks : []).filter(
    (t) => t && typeof t.url === 'string' && !/^blob:/i.test(t.url.trim()),
  );
  const cleanStingerUrl =
    typeof rawAudio.stingerVideoUrl === 'string' && !/^blob:/i.test(rawAudio.stingerVideoUrl.trim())
      ? rawAudio.stingerVideoUrl
      : '';

  const normalizedOverlayFlags = sanitizeOverlayFlags(mergedOverlayFlagsSource);
  const normalizedSceneSettings = sanitizeSceneSettings(mergedSceneSettingsSource);
  const normalizedAutoDirector: AutoDirectorRules = {
    ...DEFAULT_AUTO_DIRECTOR,
    ...(mergedAutoDirectorSource ?? {}),
  };

  return {
    version: typeof payload.version === 'number' ? payload.version : 2,
    exportedAt:
      typeof payload.exportedAt === 'string' ? payload.exportedAt : new Date().toISOString(),
    tournament,
    teams: normalizedTeams,
    players: normalizedPlayers,
    fixtures: normalizedFixtures,
    activeFixtureId:
      typeof payload.activeFixtureId === 'string' ? payload.activeFixtureId : null,
    matchConfig,
    overlayFlags: normalizedOverlayFlags,
    branding,
    breakTimer: {
      ...DEFAULT_BREAK_TIMER,
      ...((payload.breakTimer as Partial<BreakTimerState> | undefined) ?? {}),
    },
    autoDirector: normalizedAutoDirector,
    activeScene: sanitizeBroadcastScene(payload.activeScene),
    sceneSettings: normalizedSceneSettings,
    hudMode: normalizedHudMode,
    themeSettings: {
      hudTheme: branding.hudTheme!,
      hudFonts: branding.hudFonts!,
      overlayFlags: normalizedOverlayFlags,
      sceneSettings: normalizedSceneSettings,
      autoDirector: normalizedAutoDirector,
      hudMode: normalizedHudMode,
    },
    ...(payload.fixturesScene !== undefined
      ? {
          fixturesScene: (() => {
            const sanitized = sanitizeFixturesSceneConfig(
              payload.fixturesScene as Partial<FixturesSceneConfig> | undefined,
            );
            return {
              ...sanitized,
              rows: sanitized.rows.map((row) => ({
                ...row,
                teamALogoUrl: stripImportedBlob(row.teamALogoUrl),
                teamBLogoUrl: stripImportedBlob(row.teamBLogoUrl),
              })),
            };
          })(),
        }
      : {}),
    audioConfig: {
      ...DEFAULT_AUDIO_CONFIG,
      ...rawAudio,
      categories: normalizeMusicCategories(rawAudio.categories),
      tracks: cleanTracks,
      stingerVideoUrl: cleanStingerUrl,
      stingerFileName: cleanStingerUrl ? rawAudio.stingerFileName ?? '' : '',
      stingerDurationSec: cleanStingerUrl ? rawAudio.stingerDurationSec ?? 0 : 0,
      stingerCutPointMs: normalizeStingerCutPointMs(rawAudio.stingerCutPointMs),
      stingerChromaKey: normalizeChromaKeyConfig(rawAudio.stingerChromaKey),
      pistolRoundStingerMode:
        rawAudio.pistolRoundStingerMode === 'COUNTDOWN_SHOWTIME'
          ? 'COUNTDOWN_SHOWTIME'
          : 'CUSTOM_STINGER',
    },
  };
}

export function parseImportedTournamentDb(rawJson: string): StageXDatabaseSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON syntax. Please upload a valid StageX .json backup file.');
  }
  return normalizeImportedTournamentDb(parsed);
}

export interface RadarHeaderMeta {
  leftLabel: string;
  rightLabel: string;
}

/**
 * Resolves the two-sided slim header bar metadata directly above the radar square:
 * - Left:  "PLAYING ON [MAP]" (e.g. "PLAYING ON MIRAGE")
 * - Right: "[TEAM TAG] PICK" (e.g. "TS PICK" / "FLC PICK"), "DECIDER", or ""
 */
function stripMapLayerSuffixText(value: string): string {
  return value
    .replace(/\s*\((?:lower|upper)\)\s*$/i, '')
    .replace(/_(?:lower|upper)$/i, '')
    .trim();
}

export function resolveRadarHeaderMeta(
  mapName: string,
  vetoSteps: VetoStep[],
  teams: TeamMetadata[],
  matchContext?: VetoTeamMatchContext,
): RadarHeaderMeta {
  const raw = stripMapLayerSuffixText((mapName || '').trim());
  const normalizedKey = normalizeMapKey(raw);
  const lower = raw.toLowerCase();
  const displayMap = stripMapLayerSuffixText(
    MAP_DISPLAY_NAMES[raw] ??
      MAP_DISPLAY_NAMES[lower] ??
      MAP_DISPLAY_NAMES[normalizedKey] ??
      (raw.replace(/^de_/, '') || 'UNKNOWN'),
  ).toUpperCase();

  const leftLabel = `PLAYING ON ${displayMap}`;

  const resolved = resolveVetoMapPickTeam({
    mapName: raw,
    vetoSteps,
    teams,
    matchContext,
  });

  if (resolved.kind === 'NONE') {
    return { leftLabel, rightLabel: '' };
  }

  if (resolved.kind === 'DECIDER') {
    return { leftLabel, rightLabel: 'DECIDER' };
  }

  const picker = resolved.team;
  if (!picker) {
    return { leftLabel, rightLabel: '' };
  }

  const pickerTag = (picker.shortName.trim() || picker.name.trim()).toUpperCase();
  return { leftLabel, rightLabel: `${pickerTag} PICK` };
}

/**
 * Formats the top-left radar header label using the active map and veto pick/decider metadata:
 * - "PLAYING ON MIRAGE | PICKED BY VGD"
 * - "PLAYING ON MIRAGE | DECIDER"
 * - "PLAYING ON MIRAGE" (fallback if not present in vetoSteps)
 */
export function formatRadarHeaderLabel(
  mapName: string,
  vetoSteps: VetoStep[],
  teams: TeamMetadata[],
  matchContext?: VetoTeamMatchContext,
): string {
  const raw = stripMapLayerSuffixText((mapName || '').trim());
  const normalizedKey = normalizeMapKey(raw);
  const normalized = raw.toLowerCase();
  const displayMap = stripMapLayerSuffixText(
    MAP_DISPLAY_NAMES[raw] ??
      MAP_DISPLAY_NAMES[normalized] ??
      MAP_DISPLAY_NAMES[normalizedKey] ??
      (raw.replace(/^de_/, '') || 'UNKNOWN'),
  ).toUpperCase();

  const resolved = resolveVetoMapPickTeam({
    mapName: raw,
    vetoSteps,
    teams,
    matchContext,
  });

  if (resolved.kind === 'NONE') {
    return `PLAYING ON ${displayMap}`;
  }

  if (resolved.kind === 'DECIDER') {
    return `PLAYING ON ${displayMap} | DECIDER`;
  }

  const picker = resolved.team;
  if (!picker) {
    return `PLAYING ON ${displayMap}`;
  }

  const pickerTag = (picker.shortName.trim() || picker.name.trim()).toUpperCase();
  return `PLAYING ON ${displayMap} | PICKED BY ${pickerTag}`;
}

/**
 * Determines whether the Top Scoreboard should show expanded team-name wings and top sub-headers.
 * Strictly restricted to Freezetime (before round clock starts) and Official Match/Map End.
 * Normal round-win moments (roundPhase === 'over') and live rounds stay collapsed.
 */
export function isScoreboardExpanded(
  roundPhase: LiveGsiTelemetry['round']['phase'],
  phaseCountdownType?: string,
  mapPhase?: LiveGsiTelemetry['map']['phase'] | string,
  isMatchOver?: boolean,
): boolean {
  if (isMatchOver || mapPhase === 'gameover') {
    return true;
  }
  if (roundPhase === 'freezetime') {
    return true;
  }
  return false;
}

export function computeLiveKastPercent(row: LiveMatchPlayerLedger): number {
  if (row.roundsPlayed <= 0) return 0;
  return Math.min(100, Math.round((row.kastRounds / row.roundsPlayed) * 100));
}

/**
 * Computes full 4-pillar SX Rating 2.0 (GSI Edition) breakdown directly from live match ledger:
 *  - SXI+ = (1.60 * KPR) + (0.40 * APR) + (0.35 * (FK - FD)/R) + (0.50 * CL/R) + (0.25 * MultiKillBonus/R) - 0.25
 *  - SXK  = % of rounds with Kill, Assist, Survival, or 5s Trade (0..100)
 *  - SXE  = (0.0032 * ADR) + (0.04 * EcoKills/R)
 *  - SXP  = (0.08 * HS_Ratio) + (0.15 * MVPs/R)
 *  - Master SX Rating 2.0 = max(0, (0.0072*SXK) + (0.35*KPR) - (0.52*DPR) + (0.24*SXI+) + SXE + SXP + 0.14)
 */
export function computeSxRating2Breakdown(row: LiveMatchPlayerLedger): SxRating2Breakdown {
  if (
    row.roundsPlayed <= 0 &&
    row.kills === 0 &&
    row.deaths === 0 &&
    row.assists === 0 &&
    row.damage === 0
  ) {
    return {
      sxiPlus: 0,
      sxk: 0,
      sxe: 0,
      sxp: 0,
      rating: 1.0,
      roundsPlayed: 0,
      adr: 0,
      hsPct: 0,
      mvps: 0,
      ecoKills: 0,
    };
  }

  const rounds = Math.max(1, row.roundsPlayed);
  const kpr = row.kills / rounds;
  const dpr = row.deaths / rounds;
  const apr = row.assists / rounds;
  const adr = row.damage / rounds;
  const fkFdDiffPerRound = (row.openingKills - row.openingDeaths) / rounds;
  const clutchPerRound = row.clutchesWon / rounds;
  const multiKillsWeighted =
    (row.k2 + 2 * row.k3 + 3 * row.k4 + 4 * row.k5) / rounds;

  const sxiPlus =
    1.6 * kpr +
    0.4 * apr +
    0.35 * fkFdDiffPerRound +
    0.5 * clutchPerRound +
    0.25 * multiKillsWeighted -
    0.25;

  const sxk =
    row.roundsPlayed > 0
      ? Math.min(100, Math.max(0, (row.kastRounds / rounds) * 100))
      : 0;

  const ecoKillsPerRound = (row.ecoKills ?? 0) / rounds;
  const sxe = 0.0032 * adr + 0.04 * ecoKillsPerRound;

  const hsRatio = row.kills > 0 ? Math.min(1, Math.max(0, row.hsKills / row.kills)) : 0;
  const mvpsPerRound = (row.mvps ?? 0) / rounds;
  const sxp = 0.08 * hsRatio + 0.15 * mvpsPerRound;

  const rawRating = Math.max(
    0,
    0.0072 * sxk +
      0.35 * kpr -
      0.52 * dpr +
      0.24 * sxiPlus +
      sxe +
      sxp +
      0.14,
  );

  return {
    sxiPlus: Number(sxiPlus.toFixed(2)),
    sxk: Number(sxk.toFixed(1)),
    sxe: Number(sxe.toFixed(2)),
    sxp: Number(sxp.toFixed(2)),
    rating: Number(rawRating.toFixed(2)),
    roundsPlayed: row.roundsPlayed,
    adr: Number(adr.toFixed(1)),
    hsPct: Math.round(hsRatio * 100),
    mvps: row.mvps ?? 0,
    ecoKills: row.ecoKills ?? 0,
  };
}

export function computeLivePlayerRating(row: LiveMatchPlayerLedger): number {
  return computeSxRating2Breakdown(row).rating;
}

export function createLedgerSeedFromLive(live: LiveGsiTelemetry): Record<string, LiveMatchPlayerLedger> {
  const completedRounds = Math.max(1, live.map.ctScore + live.map.tScore);
  const roundKey = `${live.map.name}:${live.map.round}:${live.map.ctScore + live.map.tScore}`;
  const seed: Record<string, LiveMatchPlayerLedger> = {};
  for (const p of live.players) {
    const damage = p.damage ?? Math.round((p.adr || 0) * completedRounds);
    const hsKills = Math.round((p.kills * (p.hsPercent || 0)) / 100);
    const kastRounds = Math.min(completedRounds, Math.max(p.kills + p.assists, Math.round(completedRounds * 0.7)));
    const initWeaponKey = normalizeKillWeaponKey(p.activeWeapon);
    seed[p.steamId64] = {
      steamId64: p.steamId64,
      name: p.name,
      teamSide: p.teamSide,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      mvps: p.mvps ?? 0,
      ecoKills: 0,
      damage,
      hsKills,
      roundsPlayed: completedRounds,
      kastRounds,
      weaponKills: initWeaponKey && p.kills > 0 ? { [initWeaponKey]: p.kills } : {},
      k2: Math.floor(p.kills / 5),
      k3: Math.floor(p.kills / 10),
      k4: 0,
      k5: 0,
      openingKills: Math.floor(p.kills / 4),
      openingDeaths: Math.floor(p.deaths / 4),
      clutchesWon: Math.floor(p.kills / 12),
      clutchAttempts: Math.floor(p.kills / 6),
      currentRoundKills: 0,
      currentRoundAssists: 0,
      currentRoundDiedAtMs: null,
      currentRoundTraded: false,
      currentRoundClutchAttempted: false,
      lastRoundKey: roundKey,
    };
  }
  return seed;
}

export function advanceLiveLedgerFromTelemetry(
  prevLedger: Record<string, LiveMatchPlayerLedger>,
  prevLive: LiveGsiTelemetry,
  nextLive: LiveGsiTelemetry,
  nowMs = Date.now(),
): Record<string, LiveMatchPlayerLedger> {
  const next: Record<string, LiveMatchPlayerLedger> = { ...prevLedger };
  const prevById = new Map(prevLive.players.map((p) => [p.steamId64, p]));
  const prevTotalScore = Math.max(0, prevLive.map.ctScore + prevLive.map.tScore);
  const totalScore = Math.max(0, nextLive.map.ctScore + nextLive.map.tScore);
  const isSameMap =
    (prevLive.map.name ?? '').trim().toLowerCase() ===
    (nextLive.map.name ?? '').trim().toLowerCase();
  const isDemoBackwardSeek =
    isSameMap &&
    (totalScore < prevTotalScore ||
      (prevLive.map.round > 0 && nextLive.map.round < prevLive.map.round));
  const isDemoForwardSeek =
    isSameMap &&
    (totalScore - prevTotalScore > 1 ||
      (nextLive.map.round - prevLive.map.round > 1));
  const roundJustEnded =
    !isDemoBackwardSeek &&
    nextLive.round.phase === 'over' &&
    prevLive.round.phase !== 'over';
  const roundKey = `${nextLive.map.name}:${nextLive.map.round}:${totalScore}`;
  const isWarmupOrFreeze =
    nextLive.map.phase === 'warmup' || nextLive.round.phase === 'freezetime';

  // Pre-compute per-team death/eco events in this telemetry frame so we can attribute:
  // 1) Eco Kills (killer gets dKills > 0 while victim with equipValue < 2000 dies)
  // 2) 5-second Trades (teammate died within <= 5000ms before enemy died)
  const victimDeathDeltasByTeam: Record<TeamSide, { totalDeaths: number; ecoDeaths: number }> = {
    CT: { totalDeaths: 0, ecoDeaths: 0 },
    T: { totalDeaths: 0, ecoDeaths: 0 },
  };
  const aliveCountBySide: Record<TeamSide, number> = { CT: 0, T: 0 };

  for (const p of nextLive.players) {
    if (p.isAlive) {
      aliveCountBySide[p.teamSide] += 1;
    }
    const prevP = prevById.get(p.steamId64);
    const existing = next[p.steamId64];
    const dDeaths = Math.max(0, p.deaths - (prevP?.deaths ?? existing?.deaths ?? 0));
    if (dDeaths > 0 && !isDemoBackwardSeek && !isDemoForwardSeek) {
      victimDeathDeltasByTeam[p.teamSide].totalDeaths += dDeaths;
      const victimEquip = prevP?.equipValue ?? p.equipValue ?? 9999;
      if (victimEquip < 2000) {
        victimDeathDeltasByTeam[p.teamSide].ecoDeaths += dDeaths;
      }
    }
  }

  const allPreviouslyAlive =
    prevLive.players.length > 0 && prevLive.players.every((op) => op.isAlive);

  for (const p of nextLive.players) {
    const prevP = prevById.get(p.steamId64);
    const existing = next[p.steamId64];
    const baseRounds =
      isDemoBackwardSeek || isDemoForwardSeek
        ? totalScore
        : Math.max(totalScore, existing?.roundsPlayed ?? 0);

    if (!existing || isDemoBackwardSeek || isDemoForwardSeek) {
      const initDmg =
        p.damage ??
        p.roundDamage ??
        (isDemoBackwardSeek && baseRounds === 0 ? 0 : Math.round((p.adr || 0) * Math.max(1, baseRounds)));
      const hsKills = p.roundKillHs ?? Math.round((p.kills * (p.hsPercent || 0)) / 100);
      const initWep = normalizeKillWeaponKey(p.activeWeapon);
      next[p.steamId64] = {
        steamId64: p.steamId64,
        name: p.name,
        teamSide: p.teamSide,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        mvps: p.mvps ?? 0,
        ecoKills: 0,
        damage: initDmg,
        hsKills,
        roundsPlayed: baseRounds,
        kastRounds: Math.min(baseRounds, Math.max(0, Math.round(baseRounds * 0.72))),
        weaponKills: initWep && p.kills > 0 ? { [initWep]: p.kills } : {},
        k2: 0,
        k3: 0,
        k4: 0,
        k5: 0,
        openingKills: 0,
        openingDeaths: 0,
        clutchesWon: 0,
        clutchAttempts: 0,
        currentRoundKills: isWarmupOrFreeze ? 0 : Math.max(0, p.roundKills ?? 0),
        currentRoundAssists: 0,
        currentRoundDiedAtMs: p.isAlive ? null : nowMs,
        currentRoundTraded: false,
        currentRoundClutchAttempted: false,
        lastRoundKey: roundKey,
      };
      continue;
    }

    const isFreshRoundReset =
      isWarmupOrFreeze ||
      (existing.lastRoundKey !== undefined &&
        existing.lastRoundKey !== roundKey &&
        prevLive.round.phase === 'over');

    const prevRoundK = isFreshRoundReset ? 0 : existing.currentRoundKills ?? 0;
    const prevRoundA = isFreshRoundReset ? 0 : existing.currentRoundAssists ?? 0;
    const prevDiedAtMs = isFreshRoundReset ? null : existing.currentRoundDiedAtMs ?? null;
    const prevTraded = isFreshRoundReset ? false : Boolean(existing.currentRoundTraded);
    const prevClutchAttempted = isFreshRoundReset
      ? false
      : Boolean(existing.currentRoundClutchAttempted);

    const dKills = Math.max(0, p.kills - (prevP?.kills ?? existing.kills));
    const dDeaths = Math.max(0, p.deaths - (prevP?.deaths ?? existing.deaths));
    const dAssists = Math.max(0, p.assists - (prevP?.assists ?? existing.assists));
    const dMvps = Math.max(0, (p.mvps ?? existing.mvps ?? 0) - (prevP?.mvps ?? existing.mvps ?? 0));

    const dRoundHs =
      p.roundKillHs !== undefined
        ? p.roundKillHs >= (prevP?.roundKillHs ?? 0)
          ? p.roundKillHs - (prevP?.roundKillHs ?? 0)
          : p.roundKillHs
        : 0;
    const dRoundDmg =
      p.roundDamage !== undefined
        ? p.roundDamage >= (prevP?.roundDamage ?? 0)
          ? p.roundDamage - (prevP?.roundDamage ?? 0)
          : p.roundDamage
        : 0;
    const nextDamage =
      p.damage !== undefined && p.damage > existing.damage
        ? p.damage
        : existing.damage + dRoundDmg;

    const nextWeaponKills = { ...(existing.weaponKills ?? {}) };
    if (dKills > 0) {
      const killWeapon = normalizeKillWeaponKey(p.activeWeapon);
      if (killWeapon) {
        nextWeaponKills[killWeapon] = (nextWeaponKills[killWeapon] ?? 0) + dKills;
      }
    }

    const enemySide: TeamSide = p.teamSide === 'CT' ? 'T' : 'CT';
    const enemyDeathsThisTick = victimDeathDeltasByTeam[enemySide].totalDeaths;
    const enemyEcoDeathsThisTick = victimDeathDeltasByTeam[enemySide].ecoDeaths;
    const dEcoKills =
      dKills > 0 && enemyEcoDeathsThisTick > 0
        ? Math.min(dKills, enemyEcoDeathsThisTick)
        : 0;

    // Track per-round kills accurately (prefers GSI state.round_kills when live, accumulated deltas otherwise)
    const rawRoundK =
      !isFreshRoundReset && typeof p.roundKills === 'number' && Number.isFinite(p.roundKills)
        ? Math.max(prevRoundK + dKills, p.roundKills)
        : prevRoundK + dKills;
    const nextRoundK = isWarmupOrFreeze ? 0 : rawRoundK;
    const nextRoundA = isWarmupOrFreeze ? 0 : prevRoundA + dAssists;

    // 5-second trade detection for SXK
    const nextDiedAtMs =
      dDeaths > 0
        ? nowMs
        : prevDiedAtMs;
    const wasTradedThisTick =
      nextDiedAtMs !== null &&
      enemyDeathsThisTick > 0 &&
      nowMs - nextDiedAtMs >= 0 &&
      nowMs - nextDiedAtMs <= 5000;
    const nextTraded = prevTraded || wasTradedThisTick;

    // 1vN Clutch attempt detection during live play
    const isSoleAliveTeammate =
      !isWarmupOrFreeze &&
      p.isAlive &&
      aliveCountBySide[p.teamSide] === 1 &&
      aliveCountBySide[enemySide] >= 1;
    const nextClutchAttempted = prevClutchAttempted || isSoleAliveTeammate;

    const nextRoundsPlayed = roundJustEnded
      ? Math.max(existing.roundsPlayed + 1, totalScore)
      : baseRounds;

    const earnedKastThisRound =
      nextRoundK > 0 || nextRoundA > 0 || p.isAlive || nextTraded;

    const addK2 = roundJustEnded && nextRoundK === 2 ? 1 : 0;
    const addK3 = roundJustEnded && nextRoundK === 3 ? 1 : 0;
    const addK4 = roundJustEnded && nextRoundK === 4 ? 1 : 0;
    const addK5 = roundJustEnded && nextRoundK >= 5 ? 1 : 0;
    const addClutchAttempt = roundJustEnded && nextClutchAttempted ? 1 : 0;
    const addClutchWin =
      roundJustEnded &&
      nextClutchAttempted &&
      p.isAlive &&
      nextLive.round.winTeam === p.teamSide
        ? 1
        : 0;

    next[p.steamId64] = {
      ...existing,
      name: p.name,
      teamSide: p.teamSide,
      kills: Math.max(existing.kills, p.kills),
      deaths: Math.max(existing.deaths, p.deaths),
      assists: Math.max(existing.assists, p.assists),
      mvps: Math.max(existing.mvps ?? 0, p.mvps ?? 0, (existing.mvps ?? 0) + dMvps),
      ecoKills: (existing.ecoKills ?? 0) + dEcoKills,
      damage: nextDamage,
      hsKills: Math.min(
        Math.max(existing.kills, p.kills),
        existing.hsKills + Math.max(0, dRoundHs),
      ),
      roundsPlayed: nextRoundsPlayed,
      kastRounds: roundJustEnded
        ? Math.min(
            nextRoundsPlayed,
            existing.kastRounds + (earnedKastThisRound ? 1 : 0),
          )
        : existing.kastRounds,
      weaponKills: nextWeaponKills,
      k2: existing.k2 + addK2,
      k3: existing.k3 + addK3,
      k4: existing.k4 + addK4,
      k5: existing.k5 + addK5,
      openingKills:
        existing.openingKills + (dKills > 0 && dDeaths === 0 && allPreviouslyAlive ? 1 : 0),
      openingDeaths:
        existing.openingDeaths + (dDeaths > 0 && allPreviouslyAlive ? 1 : 0),
      clutchAttempts: existing.clutchAttempts + addClutchAttempt,
      clutchesWon: existing.clutchesWon + addClutchWin,
      currentRoundKills: roundJustEnded ? 0 : nextRoundK,
      currentRoundAssists: roundJustEnded ? 0 : nextRoundA,
      currentRoundDiedAtMs: roundJustEnded ? null : nextDiedAtMs,
      currentRoundTraded: roundJustEnded ? false : nextTraded,
      currentRoundClutchAttempted: roundJustEnded ? false : nextClutchAttempted,
      lastRoundKey: roundKey,
    };
  }

  return next;
}

export interface RawAiTournamentBlueprint {
  formatName?: string;
  formatSummary?: string;
  tournamentFormatType?: string;
  groups?: Array<{ id?: string; name?: string; teamIds?: string[]; advanceCount?: number }>;
  fixtures?: Array<{
    id?: string;
    teamAId?: string;
    teamBId?: string;
    scheduledAt?: string;
    seriesFormat?: string;
    stageSubtitle?: string;
    stageGroup?: string;
    broadcastHeadline?: string;
    status?: string;
  }>;
}

export interface NormalizedAiTournamentBlueprint {
  formatName?: string;
  formatSummary?: string;
  tournamentFormatType?: TournamentFormat;
  groups?: TournamentGroup[];
  fixtures?: FixtureItem[];
}

export function normalizeAiTournamentBlueprint(
  raw: RawAiTournamentBlueprint,
  nowMs = Date.now(),
): NormalizedAiTournamentBlueprint {
  const rawFmt = (raw.tournamentFormatType ?? '').trim().toUpperCase();
  let tournamentFormatType: TournamentFormat | undefined;
  if (rawFmt === 'GROUP_PLAYOFFS' || rawFmt === 'ROUND_ROBIN' || rawFmt === 'GSL') {
    tournamentFormatType = 'GROUP_PLAYOFFS';
  } else if (rawFmt === 'SWISS' || rawFmt === 'SWISS_SYSTEM') {
    tournamentFormatType = 'SWISS';
  } else if (rawFmt === 'SINGLE_ELIM') {
    tournamentFormatType = 'SINGLE_ELIM';
  } else if (rawFmt === 'DOUBLE_ELIM') {
    tournamentFormatType = 'DOUBLE_ELIM';
  }

  const groups: TournamentGroup[] | undefined = Array.isArray(raw.groups)
    ? raw.groups
        .filter((g) => g && (g.name || g.id))
        .map((g, idx) => ({
          id: (g.id ?? '').trim() || `grp-ai-${nowMs}-${idx}`,
          name: (g.name ?? '').trim() || `Group ${idx + 1}`,
          teamIds: Array.isArray(g.teamIds) ? g.teamIds.filter((id) => typeof id === 'string' && id.trim().length > 0) : [],
          advanceCount:
            typeof g.advanceCount === 'number' && Number.isFinite(g.advanceCount) && g.advanceCount > 0
              ? Math.floor(g.advanceCount)
              : 2,
        }))
    : undefined;

  const fixtures: FixtureItem[] | undefined = Array.isArray(raw.fixtures)
    ? raw.fixtures
        .filter((f) => f && f.teamAId && f.teamBId)
        .map((f, idx) => {
          const rawStatus = (f.status ?? '').trim().toUpperCase();
          const status: FixtureItem['status'] =
            rawStatus === 'LIVE' ? 'LIVE' : rawStatus === 'COMPLETED' ? 'COMPLETED' : 'SCHEDULED';
          const rawSeries = (f.seriesFormat ?? '').trim().toUpperCase();
          const seriesFormat: SeriesFormat =
            rawSeries === 'BO1' || rawSeries === 'BO2' || rawSeries === 'BO5' ? rawSeries : 'BO3';
          return {
            id: (f.id ?? '').trim() || `fix-ai-${nowMs}-${idx}`,
            teamAId: f.teamAId ?? '',
            teamBId: f.teamBId ?? '',
            scheduledAt: (f.scheduledAt ?? '').trim() || new Date(nowMs).toISOString(),
            seriesFormat,
            stageSubtitle: (f.stageSubtitle ?? '').trim() || 'Opening Stage',
            stageGroup: f.stageGroup?.trim() || undefined,
            broadcastHeadline: (f.broadcastHeadline ?? '').trim() || 'Featured Matchup',
            status,
            scoreA: 0,
            scoreB: 0,
          };
        })
    : undefined;

  return {
    formatName: raw.formatName?.trim() || undefined,
    formatSummary: raw.formatSummary?.trim() || undefined,
    tournamentFormatType,
    groups,
    fixtures,
  };
}

export function deriveDefaultTeamShortName(fullName?: string | null, codeTag?: string | null): string {
  const rawName = (fullName ?? '').trim();
  const rawTag = (codeTag ?? '').trim().toUpperCase();
  if (!rawName) return rawTag;

  const upperName = rawName.toUpperCase();
  // Preserve neutral broadcast placeholders ("TEAM A", "TEAM B") verbatim
  if (upperName === 'TEAM A' || upperName === 'TEAM B') {
    return upperName;
  }

  // Strip common prefixes ("TEAM ", "CLAN ") and suffixes (" ESPORTS", " GAMING", " CLAN")
  let stripped = rawName
    .replace(/^(?:team|clan)\s+/i, '')
    .replace(/\s+(?:esports|e-sports|gaming|clan)$/i, '')
    .trim();

  if (stripped.length < 2) {
    stripped = rawName;
  }

  return stripped.toUpperCase();
}

export function resolveTeamShortName(
  team?: {
    name?: string | null;
    shortName?: string | null;
    displayShortName?: string | null;
  } | null,
): string {
  if (!team) return 'TEAM';
  const explicit = (team.displayShortName ?? '').trim();
  if (explicit.length > 0) {
    return explicit.toUpperCase();
  }
  const derived = deriveDefaultTeamShortName(team.name, team.shortName);
  if (derived.length > 0) {
    return derived;
  }
  return (team.name ?? '').trim().toUpperCase() || (team.shortName ?? '').trim().toUpperCase() || 'TEAM';
}

// Procedural built-in scene stingers have been completely removed.
// Custom uploaded stingers (.webm/.mp4/.gif) are handled via BroadcastStingerCommand & stingerCutPointMs.

/**
 * Identifies benign third-party browser extension errors (e.g. content.js
 * `Window message "chrome: call method" timed out` from `chrome-extension://...`)
 * so they can be suppressed before triggering preview error overlays.
 */
export function isBenignExternalExtensionError(params: {
  message?: string | null;
  filename?: string | null;
  stack?: string | null;
}): boolean {
  const msg = (params.message ?? '').toLowerCase();
  const file = (params.filename ?? '').toLowerCase();
  const stack = (params.stack ?? '').toLowerCase();

  if (
    file.startsWith('chrome-extension://') ||
    file.startsWith('moz-extension://') ||
    file.startsWith('safari-web-extension://') ||
    stack.includes('chrome-extension://') ||
    stack.includes('moz-extension://') ||
    stack.includes('safari-web-extension://')
  ) {
    return true;
  }

  if (
    msg.includes('chrome: call method') ||
    msg.includes('extension context invalidated')
  ) {
    return true;
  }

  return false;
}

/**
 * Resolves a team's Full Team Name (e.g. "NORTHSTAR", "IRONFIVE") for the
 * Top Scoreboard Freezetime wings and Round Won banners.
 */
export function resolveTeamFullName(
  team?: {
    name?: string | null;
    shortName?: string | null;
  } | null,
): string {
  if (!team) return 'TEAM';
  const full = (team.name ?? '').trim().toUpperCase();
  if (full.length > 0) return full;
  const short = (team.shortName ?? '').trim().toUpperCase();
  return short.length > 0 ? short : 'TEAM';
}

/**
 * Resolves a team's compact 2–4 character tag (e.g. "AST", "C9", "NAVI")
 * strictly for retracted 127px Top Scoreboard wings during Live Play & Round Over.
 * Deliberately prefers `shortName` over `displayShortName` (which stores full
 * prefix-stripped names like "ASTRALIS" or "CLOUD9").
 */
export function resolveScoreboardShortTag(
  team?: {
    name?: string | null;
    shortName?: string | null;
    displayShortName?: string | null;
  } | null,
): string {
  if (!team) return 'TAG';
  const rawShort = (team.shortName ?? '').trim().toUpperCase();
  if (rawShort.length > 0 && rawShort.length <= 4) {
    return rawShort;
  }

  const rawDisplayShort = (team.displayShortName ?? '').trim().toUpperCase();
  if (rawDisplayShort.length > 0 && rawDisplayShort.length <= 4) {
    return rawDisplayShort;
  }

  if (rawShort.length > 4) {
    const compactShort = rawShort.replace(/[^A-Z0-9]/g, '');
    if (compactShort.length > 0) {
      return compactShort.slice(0, 4);
    }
  }

  const rawName = (team.name ?? '').trim();
  if (rawName.length > 0) {
    const stripped = rawName
      .replace(/^(?:team|clan)\s+/i, '')
      .replace(/\s+(?:esports|e-sports|gaming|clan)$/i, '')
      .trim();
    const cleaned = (stripped || rawName).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (cleaned.length > 0) {
      return cleaned.length <= 4 ? cleaned : cleaned.slice(0, 3);
    }
  }

  return 'TAG';
}

export const LIVE_OPENING_WING_HOLD_MS = 5000;
export const FREEZETIME_OPENING_WING_DELAY_MS = 5000;

/**
 * Determines whether the Top-Center Scoreboard wings should expand to 255px
 * with full Broadcast Long Names or retract to 127px with short 2–4 letter tags:
 * - `freezetime`: stays retracted on short tags for the first 5s (`freezetimeOpeningDelayActive`),
 *   then expands out to full team long names 5s into freezetime.
 * - `live`: stays expanded on full team long names for the first 5s (`liveOpeningHoldActive`, unless
 *   an urgent plant/defuse/round-win callout fires), then retracts to short team tags 5s into the round.
 * - `warmup`: expanded on full team long names.
 * - `over` / `bomb` / `defuse`: retracted on short team tags.
 */
export function isScoreboardWingExpanded(
  roundPhase?: string | null,
  mapPhase?: string | null,
  options?: {
    liveOpeningHoldActive?: boolean;
    freezetimeOpeningDelayActive?: boolean;
    hasActiveWingCallout?: boolean;
    hasLivePlantOrDefuseCallout?: boolean;
    hasRoundWinCallout?: boolean;
    noTagMode?: boolean;
  },
): boolean {
  if (options?.noTagMode) {
    return true;
  }
  const normalizedRound = (roundPhase ?? '').trim().toLowerCase();
  const normalizedMap = (mapPhase ?? '').trim().toLowerCase();
  const hasUrgentCallout = Boolean(
    options?.hasActiveWingCallout ||
      options?.hasLivePlantOrDefuseCallout ||
      options?.hasRoundWinCallout,
  );

  if (normalizedRound === 'freezetime') {
    if (options?.freezetimeOpeningDelayActive || hasUrgentCallout) {
      return false;
    }
    return true;
  }
  if (normalizedRound === 'warmup' || (!normalizedRound && normalizedMap === 'warmup')) {
    return true;
  }
  if (normalizedRound === 'live') {
    return Boolean(options?.liveOpeningHoldActive && !hasUrgentCallout);
  }
  return false;
}

export interface ScoreboardWingTextState {
  isWingExpanded: boolean;
  showFullName: boolean;
  showShortTag: boolean;
}

/**
 * Resolves exact wing geometry and underlying stationary base name layer visibility:
 * - Expands to 255px Broadcast Long Names 5s into freezetime (and throughout warmup / first 5s of live).
 * - Retracts to 127px Short Team Tags 5s into the live round (and across `over` / urgent callouts / first 5s of freezetime).
 * - When `noTagMode` is enabled, keeps 255px Broadcast Long Names permanently intact with zero compression to short tags.
 */
export function resolveScoreboardWingTextState(
  roundPhase?: string | null,
  mapPhase?: string | null,
  options?: {
    liveOpeningHoldActive?: boolean;
    freezetimeOpeningDelayActive?: boolean;
    hasLivePlantOrDefuseCallout?: boolean;
    hasRoundWinCallout?: boolean;
    noTagMode?: boolean;
  },
): ScoreboardWingTextState {
  const isWingExpanded = isScoreboardWingExpanded(roundPhase, mapPhase, options);
  const showFullName = isWingExpanded;
  const showShortTag = !showFullName;

  return {
    isWingExpanded,
    showFullName,
    showShortTag,
  };
}

export const WING_TEXT_FADE_OUT_MS = 280;
export const WING_TEXT_FADE_IN_DELAY_MS = 300;
export const WING_TEXT_FADE_IN_MS = 480;

export interface ScoreboardWingFadeTransitions {
  fullNameOpacity: 0 | 1;
  shortTagOpacity: 0 | 1;
  fullNameTransition: string;
  shortTagTransition: string;
  fullNameDelayMs: number;
  shortTagDelayMs: number;
}

/**
 * Sequential non-overlapping opacity transition between Short Team Tag <-> Long Name:
 * - Tag -> Long Name: tag fades fully out (0..280ms) before long name begins fading in (300..780ms).
 * - Long Name -> Tag: long name fades fully out (0..280ms) before tag begins fading in (300..780ms).
 */
export function resolveScoreboardWingFadeTransitions(
  showFullName: boolean,
): ScoreboardWingFadeTransitions {
  const fadeOut = `opacity ${WING_TEXT_FADE_OUT_MS}ms ${HUD_EASE_IN} 0ms`;
  const fadeIn = `opacity ${WING_TEXT_FADE_IN_MS}ms ${HUD_EASE_OUT} ${WING_TEXT_FADE_IN_DELAY_MS}ms`;
  return {
    fullNameOpacity: showFullName ? 1 : 0,
    shortTagOpacity: showFullName ? 0 : 1,
    fullNameTransition: showFullName ? fadeIn : fadeOut,
    shortTagTransition: showFullName ? fadeOut : fadeIn,
    fullNameDelayMs: showFullName ? WING_TEXT_FADE_IN_DELAY_MS : 0,
    shortTagDelayMs: showFullName ? 0 : WING_TEXT_FADE_IN_DELAY_MS,
  };
}

/**
 * Computes pure horizontal square-warp scaleX so long single-line team names
 * (e.g. "BAD NEWS EAGLES") keep identical 52% vertical cap-height while leaving
 * `sideClearancePx` (default 3px) breathing room on both left and right edges.
 */
export function computeHorizontalSquareWarpScaleX(
  textWidthPx: number,
  availableWidthPx: number,
  sideClearancePx = 3,
): number {
  if (
    !Number.isFinite(textWidthPx) ||
    !Number.isFinite(availableWidthPx) ||
    textWidthPx <= 0 ||
    availableWidthPx <= 0
  ) {
    return 1;
  }
  const clearance = Number.isFinite(sideClearancePx) ? Math.max(0, sideClearancePx) : 0;
  const maxUnwarpedWidth = availableWidthPx - clearance * 2;
  if (maxUnwarpedWidth <= 0) {
    return 0.1;
  }
  if (textWidthPx <= maxUnwarpedWidth) {
    return 1;
  }
  return Math.max(0.1, Number((maxUnwarpedWidth / textWidthPx).toFixed(4)));
}

/**
 * Unifies per-line Square Warp scaleX values across a multi-line text block
 * so all lines compress horizontally together instead of warping only 1 line of 2.
 */
export function computeUnifiedBlockScaleX(scales: ReadonlyArray<number>): number {
  const valid = scales.filter((s) => Number.isFinite(s) && s > 0);
  if (valid.length === 0) return 1;
  return Math.max(0.1, Number(Math.min(...valid).toFixed(4)));
}

export interface FocusedNameplateZone {
  hasFlag: boolean;
  nameplateWidthPx: number;
  flagWidthPx: number;
  flagRightOffsetPx: number;
  flagLeftEdgePx: number;
  activeZoneWidthPx: number;
  sideClearancePx: number;
  maxUnwarpedTextWidthPx: number;
}

/**
 * Computes the active text bounding zone inside the 260px Spectated Player Bar nameplate:
 * - Flag visible: `[0 .. flagLeftEdgePx]` (`220px`), leaving 17.5px (Tier 1) clearance on left & before the flag.
 * - Flag absent/hidden: full nameplate `[0 .. 260px]`, leaving 17.5px clearance on both edges.
 */
export function computeFocusedNameplateZone(hasFlag: boolean): FocusedNameplateZone {
  const nameplateWidthPx = 260;
  const flagWidthPx = 30;
  const flagRightOffsetPx = 10;
  const sideClearancePx = 17.5;
  const flagLeftEdgePx = hasFlag
    ? nameplateWidthPx - flagRightOffsetPx - flagWidthPx
    : nameplateWidthPx;
  const activeZoneWidthPx = flagLeftEdgePx;
  const maxUnwarpedTextWidthPx = Math.max(0, activeZoneWidthPx - sideClearancePx * 2);

  return {
    hasFlag,
    nameplateWidthPx,
    flagWidthPx,
    flagRightOffsetPx,
    flagLeftEdgePx,
    activeZoneWidthPx,
    sideClearancePx,
    maxUnwarpedTextWidthPx,
  };
}

export interface ScoreboardEyebrowInput {
  tournamentTitle?: string | null;
  tournamentName?: string | null;
  stageSubtitle?: string | null;
  season?: string | null;
  fixtureStageSubtitle?: string | null;
  fixtureBroadcastHeadline?: string | null;
  bestOf: number;
}

export interface ScoreboardEyebrowContent {
  leftTournamentTitle: string;
  rightStageSubtitle: string;
  rightMatchContext: string;
  rightBestOfLabel: string;
  rightCombinedText: string;
}

/**
 * Splits the 709px x 23px top tournament header strip:
 * - Left: "[Tournament Name] | [Stage]" when both tournament stage and match phase are present,
 *   otherwise "[Tournament Name]"
 * - Right: "[Match Phase] | Best of [X]" (or "Best of [X]" when no match phase/stage is set),
 *   with zero "UP NEXT" labels or prefixes.
 */
export function buildScoreboardEyebrowContent(
  input: ScoreboardEyebrowInput,
): ScoreboardEyebrowContent {
  const baseTournamentTitle =
    (input.tournamentTitle ?? '').trim() || (input.tournamentName ?? '').trim();

  const stripUpNext = (raw: string | null | undefined): string => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return '';
    if (/^up\s+next\b/i.test(trimmed)) return '';
    return trimmed;
  };

  const primaryStage = stripUpNext(input.stageSubtitle) || stripUpNext(input.season);
  const fixtureStage = stripUpNext(input.fixtureStageSubtitle);

  let leftTournamentTitle = baseTournamentTitle;
  let matchPhase = '';

  if (primaryStage && fixtureStage) {
    if (fixtureStage.toLowerCase() === primaryStage.toLowerCase()) {
      matchPhase = fixtureStage;
    } else if (fixtureStage.toLowerCase().includes(primaryStage.toLowerCase())) {
      matchPhase = fixtureStage;
    } else if (primaryStage.toLowerCase().includes(fixtureStage.toLowerCase())) {
      matchPhase = primaryStage;
    } else {
      leftTournamentTitle =
        baseTournamentTitle && !baseTournamentTitle.toLowerCase().includes(primaryStage.toLowerCase())
          ? `${baseTournamentTitle} | ${primaryStage}`
          : baseTournamentTitle || primaryStage;
      matchPhase = fixtureStage;
    }
  } else {
    matchPhase = fixtureStage || primaryStage;
  }

  const bestOfNum = Number.isFinite(input.bestOf) && input.bestOf > 0 ? Math.round(input.bestOf) : 1;
  const rightBestOfLabel = `Best of ${bestOfNum}`;
  const rightCombinedText = matchPhase
    ? `${matchPhase} | ${rightBestOfLabel}`
    : rightBestOfLabel;

  return {
    leftTournamentTitle,
    rightStageSubtitle: matchPhase,
    rightMatchContext: '',
    rightBestOfLabel,
    rightCombinedText,
  };
}

/**
 * Computes a balanced width in pixels for the Top Scoreboard expanding team-name wings
 * and Round Won banners so Full Team Names fit
 * cleanly on a single line with crisp horizontal padding and zero text clipping.
 */
export function computeScorebugWingWidthPx(leftFullName: string, rightFullName: string): number {
  const maxLen = Math.max(
    (leftFullName ?? '').trim().length,
    (rightFullName ?? '').trim().length,
  );
  return Math.max(188, Math.min(276, Math.round(maxLen * 15.5 + 42)));
}

export type OnFireStreakTier = 'NONE' | 'ON_FIRE_5' | 'BLAZING_7' | 'INFERNO_10';

export interface OnFireStreakSpec {
  winStreak: number;
  isOnFire: boolean;
  tier: OnFireStreakTier;
  flameScale: number;
  emberCount: number;
  cycleDurationSec: number;
  glowIntensity: number;
}

export type OnFireStreakState = OnFireStreakSpec;

/**
 * Evaluates a team's consecutive round win streak and returns the "On Fire" visual
 * tier for the Top Scoreboard 71x70px logo container:
 * - < 5 wins: NONE (extinguished)
 * - 5..6 wins: ON_FIRE_5 (base flame & ember aura)
 * - 7..9 wins: BLAZING_7 (taller flame height & increased ember frequency)
 * - 10+ wins: INFERNO_10 (maximum inferno height & rapid ember cadence)
 */
export function getOnFireStreakTier(rawStreak?: number | null): OnFireStreakSpec {
  const winStreak =
    typeof rawStreak === 'number' && Number.isFinite(rawStreak)
      ? Math.max(0, Math.floor(rawStreak))
      : 0;

  if (winStreak < 5) {
    return {
      winStreak,
      isOnFire: false,
      tier: 'NONE',
      flameScale: 0,
      emberCount: 0,
      cycleDurationSec: 0,
      glowIntensity: 0,
    };
  }

  if (winStreak < 7) {
    return {
      winStreak,
      isOnFire: true,
      tier: 'ON_FIRE_5',
      flameScale: 1.0,
      emberCount: 6,
      cycleDurationSec: 1.45,
      glowIntensity: 0.78,
    };
  }

  if (winStreak < 10) {
    return {
      winStreak,
      isOnFire: true,
      tier: 'BLAZING_7',
      flameScale: 1.22,
      emberCount: 9,
      cycleDurationSec: 1.15,
      glowIntensity: 0.9,
    };
  }

  return {
    winStreak,
    isOnFire: true,
    tier: 'INFERNO_10',
    flameScale: 1.42,
    emberCount: 12,
    cycleDurationSec: 0.9,
    glowIntensity: 1.0,
  };
}

/**
 * Formats dollar amounts using space-separated thousands (`$12 000`, `$4 500`, `$800`, `$0`).
 */
export function formatMoneyUsd(amount: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  return `$${safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`;
}

/**
 * Formats Freezetime Equipment Value using space thousands grouping (`$28 100`, `$4 500`, `$800`).
 */
export function formatEquipValueUsd(amount: number): string {
  return formatMoneyUsd(amount);
}

/**
 * Formats Freezetime Loss Bonus using space thousands grouping (`$1 400`..`$3 400`).
 */
export function formatLossBonusUsd(amount: number): string {
  return formatMoneyUsd(amount);
}

export interface ConsecutiveWinTrackerState {
  teamAConsecutiveWins: number;
  teamBConsecutiveWins: number;
  lastCtScore: number;
  lastTScore: number;
  lastScoredRoundKey: number | null;
  lastRoundPhase: 'freezetime' | 'live' | 'over' | undefined;
  lastTeamASide: TeamSide;
  scoreIncrementedInCurrentRound: boolean;
  hasBaselineScore: boolean;
  roundWinnersByNumber: Record<number, 'TeamA' | 'TeamB'>;
  lastObservedRound: number;
  lastMapName: string;
}

export function createInitialConsecutiveWinTracker(
  initial?: Partial<ConsecutiveWinTrackerState>,
): ConsecutiveWinTrackerState {
  const cleanedMap: Record<number, 'TeamA' | 'TeamB'> = {};
  if (initial?.roundWinnersByNumber) {
    for (const [k, v] of Object.entries(initial.roundWinnersByNumber)) {
      const rNum = Number.parseInt(k, 10);
      if (Number.isFinite(rNum) && rNum >= 1 && (v === 'TeamA' || v === 'TeamB')) {
        cleanedMap[rNum] = v;
      }
    }
  }
  return {
    teamAConsecutiveWins: Math.max(0, Math.floor(initial?.teamAConsecutiveWins ?? 0)),
    teamBConsecutiveWins: Math.max(0, Math.floor(initial?.teamBConsecutiveWins ?? 0)),
    lastCtScore: Math.max(0, Math.floor(initial?.lastCtScore ?? 0)),
    lastTScore: Math.max(0, Math.floor(initial?.lastTScore ?? 0)),
    lastScoredRoundKey: initial?.lastScoredRoundKey ?? null,
    lastRoundPhase: initial?.lastRoundPhase,
    lastTeamASide: initial?.lastTeamASide ?? 'CT',
    scoreIncrementedInCurrentRound: initial?.scoreIncrementedInCurrentRound ?? false,
    hasBaselineScore: initial?.hasBaselineScore ?? false,
    roundWinnersByNumber: cleanedMap,
    lastObservedRound: Math.max(0, Math.floor(initial?.lastObservedRound ?? 0)),
    lastMapName: (initial?.lastMapName ?? '').trim().toLowerCase(),
  };
}

/**
 * Walks backward contiguously from the latest recorded completed round inside
 * `roundWinnersByNumber`. Any missing/skipped round gap or opponent win breaks
 * the streak immediately.
 */
export function computeStreaksFromRoundWinnerMap(
  roundWinnersByNumber: Record<number, 'TeamA' | 'TeamB'>,
): { teamAConsecutiveWins: number; teamBConsecutiveWins: number } {
  const rounds = Object.keys(roundWinnersByNumber)
    .map((k) => Number.parseInt(k, 10))
    .filter((n) => Number.isFinite(n) && n >= 1)
    .sort((a, b) => a - b);

  if (rounds.length === 0) {
    return { teamAConsecutiveWins: 0, teamBConsecutiveWins: 0 };
  }

  const latestRound = rounds[rounds.length - 1];
  const latestWinner = roundWinnersByNumber[latestRound];
  let streak = 0;

  for (let r = latestRound; r >= 1; r -= 1) {
    const w = roundWinnersByNumber[r];
    if (!w || w !== latestWinner) {
      break;
    }
    streak += 1;
  }

  return latestWinner === 'TeamA'
    ? { teamAConsecutiveWins: streak, teamBConsecutiveWins: 0 }
    : { teamAConsecutiveWins: 0, teamBConsecutiveWins: streak };
}

/**
 * Demo-seek safe round-indexed consecutive win tracker:
 * - Maintains `roundWinnersByNumber: Record<number, 'TeamA' | 'TeamB'>` keyed strictly by completed round number.
 * - Syncs first from authoritative GSI `map.round_wins` whenever supplied.
 * - Detects backward and forward demo seeks (`currentRound < lastObservedRound` or jump `> 1`) and
 *   prunes stale/future/unverified streak entries cleanly.
 * - Deduplicates `round.phase === 'over'` by completed round number so scrubbing/pausing at round end never double-counts.
 * - Computes streaks by walking contiguous rounds backward (`5+` triggers `ON FIRE`, `4` never does).
 */
export function stepConsecutiveWinTracker(
  prev: ConsecutiveWinTrackerState,
  input: {
    ctScore: number;
    tScore: number;
    teamASide: TeamSide;
    roundPhase?: 'freezetime' | 'live' | 'over';
    roundWinTeam?: TeamSide | null;
    round?: number;
    roundWins?: Record<string, string>;
    mapName?: string;
    halftimeFormat?: HalftimeFormat;
  },
): {
  state: ConsecutiveWinTrackerState;
  changed: boolean;
} {
  const ct = Math.max(0, Math.floor(Number.isFinite(input.ctScore) ? input.ctScore : 0));
  const t = Math.max(0, Math.floor(Number.isFinite(input.tScore) ? input.tScore : 0));
  const totalRounds = ct + t;
  const prevTotalRounds = prev.lastCtScore + prev.lastTScore;
  const incomingMapName = (input.mapName ?? '').trim().toLowerCase() || prev.lastMapName;
  const mapChanged = Boolean(
    input.mapName && prev.lastMapName && incomingMapName !== prev.lastMapName,
  );
  const effectiveObservedRound =
    input.round !== undefined && Number.isFinite(input.round)
      ? Math.max(0, Math.floor(input.round))
      : totalRounds;

  const isBackwardSeek =
    prev.hasBaselineScore &&
    !mapChanged &&
    (totalRounds < prevTotalRounds ||
      (input.round !== undefined && effectiveObservedRound < prev.lastObservedRound));

  const isForwardSeek =
    prev.hasBaselineScore &&
    !mapChanged &&
    (totalRounds - prevTotalRounds > 1 ||
      (input.round !== undefined && effectiveObservedRound - prev.lastObservedRound > 1));

  const resetRoundLatch =
    input.roundPhase === 'freezetime' && prev.lastRoundPhase !== 'freezetime'
      ? false
      : prev.scoreIncrementedInCurrentRound;

  const parsedIncomingHistory = parseRoundHistory(input.roundWins);
  const hasIncomingRoundWins = parsedIncomingHistory.length > 0;

  // 1. Match reset to 0-0 (or backward seek to 0-0) clears round history immediately,
  // preserving only the exact Round 1 phase=over before score increment edge case.
  if (ct === 0 && t === 0 && !hasIncomingRoundWins) {
    if (
      !isBackwardSeek &&
      prev.hasBaselineScore &&
      prev.lastCtScore === 0 &&
      prev.lastTScore === 0 &&
      input.roundPhase === 'over' &&
      (input.roundWinTeam === 'CT' || input.roundWinTeam === 'T') &&
      prev.lastRoundPhase !== 'over' &&
      !resetRoundLatch &&
      prev.lastScoredRoundKey !== 1
    ) {
      const winnerKey: 'TeamA' | 'TeamB' =
        input.roundWinTeam === input.teamASide ? 'TeamA' : 'TeamB';
      const roundWinnersByNumber: Record<number, 'TeamA' | 'TeamB'> = { 1: winnerKey };
      const streaks = computeStreaksFromRoundWinnerMap(roundWinnersByNumber);
      return {
        state: {
          ...streaks,
          lastCtScore: 0,
          lastTScore: 0,
          lastScoredRoundKey: 1,
          lastRoundPhase: 'over',
          lastTeamASide: input.teamASide,
          scoreIncrementedInCurrentRound: true,
          hasBaselineScore: true,
          roundWinnersByNumber,
          lastObservedRound: Math.max(1, effectiveObservedRound),
          lastMapName: incomingMapName,
        },
        changed:
          streaks.teamAConsecutiveWins !== prev.teamAConsecutiveWins ||
          streaks.teamBConsecutiveWins !== prev.teamBConsecutiveWins,
      };
    }

    if (prev.lastCtScore > 0 || prev.lastTScore > 0 || isBackwardSeek || mapChanged) {
      return {
        state: {
          teamAConsecutiveWins: 0,
          teamBConsecutiveWins: 0,
          lastCtScore: 0,
          lastTScore: 0,
          lastScoredRoundKey: null,
          lastRoundPhase: input.roundPhase,
          lastTeamASide: input.teamASide,
          scoreIncrementedInCurrentRound: false,
          hasBaselineScore: true,
          roundWinnersByNumber: {},
          lastObservedRound: effectiveObservedRound,
          lastMapName: incomingMapName,
        },
        changed: prev.teamAConsecutiveWins !== 0 || prev.teamBConsecutiveWins !== 0,
      };
    }

    return {
      state: {
        ...prev,
        lastCtScore: 0,
        lastTScore: 0,
        lastRoundPhase: input.roundPhase,
        lastTeamASide: input.teamASide,
        scoreIncrementedInCurrentRound: resetRoundLatch,
        hasBaselineScore: true,
        lastObservedRound: effectiveObservedRound,
        lastMapName: incomingMapName,
      },
      changed: false,
    };
  }

  let nextRoundWinners: Record<number, 'TeamA' | 'TeamB'> = mapChanged
    ? {}
    : { ...(prev.roundWinnersByNumber ?? {}) };

  if (isBackwardSeek) {
    const pruned: Record<number, 'TeamA' | 'TeamB'> = {};
    for (const [k, v] of Object.entries(nextRoundWinners)) {
      const rNum = Number.parseInt(k, 10);
      if (Number.isFinite(rNum) && rNum >= 1 && rNum <= totalRounds) {
        pruned[rNum] = v;
      }
    }
    nextRoundWinners = pruned;
  } else if (isForwardSeek) {
    // Clear unverified pre-seek streak history unless GSI map.round_wins supplies contiguous rounds below.
    nextRoundWinners = {};
  }

  let nextLastScoredRoundKey = prev.lastScoredRoundKey;
  let nextScoreIncremented = resetRoundLatch;

  // 2. Highest priority: reconcile directly from CS2 GSI `map.round_wins` when supplied.
  if (hasIncomingRoundWins) {
    const maxAllowedRound =
      totalRounds > 0
        ? input.roundPhase === 'over'
          ? Math.max(totalRounds, parsedIncomingHistory[parsedIncomingHistory.length - 1].round)
          : totalRounds
        : parsedIncomingHistory[parsedIncomingHistory.length - 1].round;
    const filteredEntries = parsedIncomingHistory.filter(
      (entry) => entry.round >= 1 && entry.round <= maxAllowedRound,
    );
    const reconciled: Record<number, 'TeamA' | 'TeamB'> = {};
    const maxHistRound =
      filteredEntries.length > 0
        ? Math.max(totalRounds, filteredEntries[filteredEntries.length - 1].round)
        : totalRounds;
    for (const entry of filteredEntries) {
      const teamASideInRound = resolveTeamASideForHistoricalRound(
        entry.round,
        maxHistRound,
        input.teamASide,
        input.halftimeFormat,
      );
      reconciled[entry.round] = entry.winnerSide === teamASideInRound ? 'TeamA' : 'TeamB';
    }
    nextRoundWinners = reconciled;

    // If round.phase === 'over' with win_team arrived slightly before round_wins appended this ending round
    if (
      input.roundPhase === 'over' &&
      (input.roundWinTeam === 'CT' || input.roundWinTeam === 'T')
    ) {
      const pendingRound =
        totalRounds > maxHistRound
          ? totalRounds
          : prev.lastRoundPhase !== 'over' && !resetRoundLatch && totalRounds === maxHistRound
          ? totalRounds + 1
          : null;
      if (pendingRound !== null && pendingRound >= 1 && !nextRoundWinners[pendingRound]) {
        nextRoundWinners[pendingRound] =
          input.roundWinTeam === input.teamASide ? 'TeamA' : 'TeamB';
        nextLastScoredRoundKey = pendingRound;
        nextScoreIncremented = true;
      }
    } else if (filteredEntries.length > 0) {
      nextLastScoredRoundKey = filteredEntries[filteredEntries.length - 1].round;
      nextScoreIncremented = input.roundPhase === 'over';
    }

    const streaks = computeStreaksFromRoundWinnerMap(nextRoundWinners);
    return {
      state: {
        ...streaks,
        lastCtScore: ct,
        lastTScore: t,
        lastScoredRoundKey: nextLastScoredRoundKey,
        lastRoundPhase: input.roundPhase,
        lastTeamASide: input.teamASide,
        scoreIncrementedInCurrentRound: nextScoreIncremented,
        hasBaselineScore: true,
        roundWinnersByNumber: nextRoundWinners,
        lastObservedRound: effectiveObservedRound,
        lastMapName: incomingMapName,
      },
      changed:
        streaks.teamAConsecutiveWins !== prev.teamAConsecutiveWins ||
        streaks.teamBConsecutiveWins !== prev.teamBConsecutiveWins,
    };
  }

  // 3. First observation mid-match without map.round_wins: never fabricate streaks >= 2 rounds.
  if (!prev.hasBaselineScore) {
    if (totalRounds === 1) {
      const r1Winner: 'TeamA' | 'TeamB' =
        (ct === 1 && input.teamASide === 'CT') || (t === 1 && input.teamASide === 'T')
          ? 'TeamA'
          : 'TeamB';
      nextRoundWinners = { 1: r1Winner };
    } else {
      nextRoundWinners = {};
    }
    const streaks = computeStreaksFromRoundWinnerMap(nextRoundWinners);
    return {
      state: {
        ...streaks,
        lastCtScore: ct,
        lastTScore: t,
        lastScoredRoundKey: totalRounds,
        lastRoundPhase: input.roundPhase,
        lastTeamASide: input.teamASide,
        scoreIncrementedInCurrentRound: input.roundPhase === 'over',
        hasBaselineScore: true,
        roundWinnersByNumber: nextRoundWinners,
        lastObservedRound: effectiveObservedRound,
        lastMapName: incomingMapName,
      },
      changed:
        streaks.teamAConsecutiveWins !== prev.teamAConsecutiveWins ||
        streaks.teamBConsecutiveWins !== prev.teamBConsecutiveWins,
    };
  }

  // 4. Halftime / side swap transition (no score delta on freezetime swap tick) preserves TeamA/TeamB map.
  if (prev.lastTeamASide !== input.teamASide && ct === prev.lastCtScore && t === prev.lastTScore) {
    const streaks = computeStreaksFromRoundWinnerMap(nextRoundWinners);
    return {
      state: {
        ...streaks,
        lastCtScore: ct,
        lastTScore: t,
        lastScoredRoundKey: totalRounds,
        lastRoundPhase: input.roundPhase,
        lastTeamASide: input.teamASide,
        scoreIncrementedInCurrentRound: false,
        hasBaselineScore: true,
        roundWinnersByNumber: nextRoundWinners,
        lastObservedRound: effectiveObservedRound,
        lastMapName: incomingMapName,
      },
      changed: false,
    };
  }

  const deltaCt = ct - prev.lastCtScore;
  const deltaT = t - prev.lastTScore;

  // 5. Exact single-round completion via score increment (+1 on one side, +0 on the other)
  if (
    !isBackwardSeek &&
    !isForwardSeek &&
    ((deltaCt === 1 && deltaT === 0) || (deltaT === 1 && deltaCt === 0))
  ) {
    const winningSide: TeamSide = deltaCt === 1 ? 'CT' : 'T';
    if (prev.lastScoredRoundKey !== totalRounds && totalRounds >= 1) {
      nextRoundWinners[totalRounds] = winningSide === input.teamASide ? 'TeamA' : 'TeamB';
      nextLastScoredRoundKey = totalRounds;
    }
    nextScoreIncremented = true;
  } else if (deltaCt > 1 || deltaT > 1 || (deltaCt > 0 && deltaT > 0) || isForwardSeek) {
    // 6. Multi-round jump / forward seek without map.round_wins: never fabricate streaks
    nextRoundWinners = {};
    nextLastScoredRoundKey = totalRounds;
    nextScoreIncremented = input.roundPhase === 'over';
  } else if (deltaCt < 0 || deltaT < 0 || isBackwardSeek) {
    // 7. Backward seek / manual decrement: stale rounds > totalRounds already pruned above
    nextLastScoredRoundKey = totalRounds;
    nextScoreIncremented = false;
  } else if (
    // 8. Score unchanged: round.phase === 'over' with win_team strictly deduplicated by round number
    input.roundPhase === 'over' &&
    (input.roundWinTeam === 'CT' || input.roundWinTeam === 'T') &&
    prev.lastRoundPhase !== 'over' &&
    !resetRoundLatch
  ) {
    const pendingRoundKey = totalRounds + 1;
    if (prev.lastScoredRoundKey !== pendingRoundKey) {
      nextRoundWinners[pendingRoundKey] =
        input.roundWinTeam === input.teamASide ? 'TeamA' : 'TeamB';
      nextLastScoredRoundKey = pendingRoundKey;
      nextScoreIncremented = true;
    }
  }

  const streaks = computeStreaksFromRoundWinnerMap(nextRoundWinners);
  return {
    state: {
      ...streaks,
      lastCtScore: ct,
      lastTScore: t,
      lastScoredRoundKey: nextLastScoredRoundKey,
      lastRoundPhase: input.roundPhase,
      lastTeamASide: input.teamASide,
      scoreIncrementedInCurrentRound: nextScoreIncremented,
      hasBaselineScore: true,
      roundWinnersByNumber: nextRoundWinners,
      lastObservedRound: effectiveObservedRound,
      lastMapName: incomingMapName,
    },
    changed:
      streaks.teamAConsecutiveWins !== prev.teamAConsecutiveWins ||
      streaks.teamBConsecutiveWins !== prev.teamBConsecutiveWins,
  };
}

/**
 * Legacy-compatible single-step streak helper:
 * Strictly counts single-round (+1) completions and 0-0 resets, never fabricating streaks from
 * multi-round score jumps or total score >= 5.
 */
export function computeUpdatedWinStreaks(params: {
  prevCtScore: number;
  prevTScore: number;
  nextCtScore: number;
  nextTScore: number;
  teamASide: TeamSide;
  prevTeamAStreak?: number;
  prevTeamBStreak?: number;
}): {
  teamAWinStreak: number;
  teamBWinStreak: number;
  changed: boolean;
} {
  const prevA = Math.max(0, Math.floor(params.prevTeamAStreak ?? 0));
  const prevB = Math.max(0, Math.floor(params.prevTeamBStreak ?? 0));

  const prevCt = Math.max(0, Math.floor(params.prevCtScore));
  const prevT = Math.max(0, Math.floor(params.prevTScore));
  const nextCt = Math.max(0, Math.floor(params.nextCtScore));
  const nextT = Math.max(0, Math.floor(params.nextTScore));

  // Map score reset to 0-0 extinguishes both streaks cleanly
  if (nextCt === 0 && nextT === 0 && (prevCt > 0 || prevT > 0 || prevA > 0 || prevB > 0)) {
    return {
      teamAWinStreak: 0,
      teamBWinStreak: 0,
      changed: prevA !== 0 || prevB !== 0,
    };
  }

  const prevScoreA = params.teamASide === 'CT' ? prevCt : prevT;
  const prevScoreB = params.teamASide === 'CT' ? prevT : prevCt;
  const nextScoreA = params.teamASide === 'CT' ? nextCt : nextT;
  const nextScoreB = params.teamASide === 'CT' ? nextT : nextCt;

  const deltaA = nextScoreA - prevScoreA;
  const deltaB = nextScoreB - prevScoreB;

  let nextA = prevA;
  let nextB = prevB;

  if (deltaA === 1 && deltaB === 0) {
    nextA = prevA + 1;
    nextB = 0;
  } else if (deltaB === 1 && deltaA === 0) {
    nextB = prevB + 1;
    nextA = 0;
  } else if (deltaA > 1 || deltaB > 1 || (deltaA > 0 && deltaB > 0)) {
    // Multi-round jump (e.g. mid-match hydration 0-0 -> 5-3): never fabricate consecutive streaks
    nextA = 0;
    nextB = 0;
  } else {
    if (deltaA < 0 && prevA > 0) {
      nextA = Math.max(0, Math.min(nextScoreA, prevA + deltaA));
    }
    if (deltaB < 0 && prevB > 0) {
      nextB = Math.max(0, Math.min(nextScoreB, prevB + deltaB));
    }
  }

  return {
    teamAWinStreak: nextA,
    teamBWinStreak: nextB,
    changed: nextA !== prevA || nextB !== prevB,
  };
}

export function normalizeHexColor(
  raw: string | null | undefined,
  fallback: string,
): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (/^#[0-9A-Fa-f]{6}$/.test(withHash)) {
    return withHash.toUpperCase();
  }
  if (/^#[0-9A-Fa-f]{3}$/.test(withHash)) {
    const [, r, g, b] = withHash;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function normalizeTeamMetadata(team: TeamMetadata): TeamMetadata {
  const cleanPrimary = normalizeHexColor(team.primaryColor, '#00D2FF');
  const cleanBg =
    typeof team.logoBgColor === 'string' && team.logoBgColor.trim()
      ? normalizeHexColor(team.logoBgColor, cleanPrimary)
      : '';
  const cleanMode =
    team.logoColorMode === 'MONO_WHITE' ||
    team.logoColorMode === 'MONO_BLACK' ||
    team.logoColorMode === 'ORIGINAL'
      ? team.logoColorMode
      : 'ORIGINAL';
  const normalizedCountry =
    normalizeCountryCode(team.country) || (team.country ?? '').trim().toLowerCase() || 'eu';
  return {
    ...team,
    name: (team.name ?? '').trim(),
    shortName: (team.shortName ?? '').trim().toUpperCase().slice(0, 4),
    primaryColor: cleanPrimary,
    country: normalizedCountry,
    logoUrl: typeof team.logoUrl === 'string' ? team.logoUrl.trim() : '',
    logoColorMode: cleanMode,
    ...(cleanBg ? { logoBgColor: cleanBg } : {}),
    displayShortName:
      (team.displayShortName ?? '').trim().toUpperCase() ||
      deriveDefaultTeamShortName(team.name, team.shortName),
  };
}

export interface TeamUpsertPreviousRef {
  id?: string;
  name?: string;
  shortName?: string;
}

export interface TeamUpsertResult {
  nextTeams: TeamMetadata[];
  nextMatchConfig: MatchConfig;
  savedTeam: TeamMetadata;
  activeTeamSynced: boolean;
}

/**
 * Atomically updates or appends a team record (preserving every edited field:
 * fullName, displayShortName, shortName tag, country, primaryColor, logoBgColor,
 * logoColorMode, logoUrl) and reconciles Active Team A / Active Team B references
 * in MatchConfig by ID or previous name/tag so live HUD & control panels stay 100% synced.
 */
export function applyTeamUpsert(
  prevTeams: ReadonlyArray<TeamMetadata>,
  prevMatchConfig: MatchConfig,
  incomingTeam: TeamMetadata,
  previousRef?: TeamUpsertPreviousRef | null,
): TeamUpsertResult {
  const savedTeam = normalizeTeamMetadata(incomingTeam);
  const prevId = previousRef?.id?.trim() || savedTeam.id;
  const prevNameLower = (previousRef?.name ?? '').trim().toLowerCase();
  const prevShortLower = (previousRef?.shortName ?? '').trim().toLowerCase();

  const existingIndex = prevTeams.findIndex((t) => {
    if (t.id === savedTeam.id || (prevId && t.id === prevId)) return true;
    if (prevNameLower && t.name.trim().toLowerCase() === prevNameLower) {
      if (!prevShortLower || t.shortName.trim().toLowerCase() === prevShortLower) {
        return true;
      }
    }
    return false;
  });

  const existingTeam = existingIndex >= 0 ? prevTeams[existingIndex] : null;
  const resolvedId = existingTeam ? existingTeam.id : savedTeam.id;
  const finalTeam: TeamMetadata =
    resolvedId === savedTeam.id ? savedTeam : { ...savedTeam, id: resolvedId };

  const nextTeams =
    existingIndex >= 0
      ? prevTeams.map((t, idx) => (idx === existingIndex ? finalTeam : t))
      : [...prevTeams, finalTeam];

  const matchesActiveSlot = (assignedId: string): boolean => {
    if (!assignedId) return false;
    if (assignedId === finalTeam.id || (prevId && assignedId === prevId)) return true;
    const assignedTeam = prevTeams.find((t) => t.id === assignedId);
    if (!assignedTeam) return false;
    if (prevNameLower && assignedTeam.name.trim().toLowerCase() === prevNameLower) {
      if (!prevShortLower || assignedTeam.shortName.trim().toLowerCase() === prevShortLower) {
        return true;
      }
    }
    return false;
  };

  const isTeamA = matchesActiveSlot(prevMatchConfig.teamAId);
  const isTeamB = matchesActiveSlot(prevMatchConfig.teamBId);
  const activeTeamSynced = isTeamA || isTeamB;

  const nextMatchConfig: MatchConfig = activeTeamSynced
    ? {
        ...prevMatchConfig,
        teamAId: isTeamA ? finalTeam.id : prevMatchConfig.teamAId,
        teamBId: isTeamB ? finalTeam.id : prevMatchConfig.teamBId,
      }
    : prevMatchConfig;

  return {
    nextTeams,
    nextMatchConfig,
    savedTeam: finalTeam,
    activeTeamSynced,
  };
}

export function normalizeMapKey(mapName: string | null | undefined): string {
  const normalized = normalizeVetoMapKey(mapName);
  return normalized || 'de_mirage';
}

export function getMapDisplayNameForSort(mapId: string): string {
  const trimmed = mapId.trim();
  const normalized = normalizeMapKey(trimmed);
  return (
    MAP_DISPLAY_NAMES[trimmed] ??
    MAP_DISPLAY_NAMES[trimmed.toLowerCase()] ??
    MAP_DISPLAY_NAMES[normalized] ??
    trimmed.replace(/^de_/, '')
  );
}

export function sortMapIdsAlphabetically(mapIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of mapIds) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique.sort((a, b) =>
    getMapDisplayNameForSort(a).localeCompare(getMapDisplayNameForSort(b), 'en', {
      sensitivity: 'base',
    }),
  );
}

export const OFFICIAL_MAP_ICON_KEYS = [
  'de_ancient',
  'de_anubis',
  'de_cache',
  'de_dust2',
  'de_inferno',
  'de_mirage',
  'de_nuke',
  'de_overpass',
  'de_train',
  'de_vertigo',
] as const;

const OFFICIAL_MAP_ICON_SET = new Set<string>(OFFICIAL_MAP_ICON_KEYS);

export function resolveOfficialMapIconUrl(mapName: string | null | undefined): string | null {
  const cleaned = (mapName ?? '').trim();
  if (!cleaned) return null;
  const key = normalizeMapKey(cleaned);
  if (!OFFICIAL_MAP_ICON_SET.has(key)) return null;
  return `/mapicons/${key}.png`;
}

export const BUILT_IN_MAP_SCREENSHOTS: Record<string, string> = {
  de_ancient: '/mapscreenshot/de_ancient.png',
  de_anubis: '/mapscreenshot/de_anubis.png',
  de_cache: '/mapscreenshot/de_cache.png',
  de_dust2: '/mapscreenshot/de_dust2.png',
  de_inferno: '/mapscreenshot/de_inferno.png',
  de_mirage: '/mapscreenshot/de_mirage.png',
  de_nuke: '/mapscreenshot/de_nuke.png',
  de_overpass: '/mapscreenshot/de_overpass.png',
  de_train: '/mapscreenshot/de_train.png',
  de_vertigo: '/mapscreenshot/de_vertigo.png',
};

export const BUILT_IN_CSGO_MAP_SCREENSHOTS: Record<string, string> = {
  de_ancient: '/csgomapscreenshots/de_ancient.webp',
  de_anubis: '/csgomapscreenshots/de_anubis.webp',
  de_cache: '/csgomapscreenshots/de_cache.webp',
  de_dust2: '/csgomapscreenshots/de_dust2.webp',
  de_inferno: '/csgomapscreenshots/de_inferno.webp',
  de_mirage: '/csgomapscreenshots/de_mirage.webp',
  de_nuke: '/csgomapscreenshots/de_nuke.webp',
  de_overpass: '/csgomapscreenshots/de_overpass.webp',
  de_train: '/csgomapscreenshots/de_train.webp',
  de_vertigo: '/csgomapscreenshots/de_vertigo.webp',
};

export type ScreenshotGameVersion = 'CS2' | 'CSGO_LEGACY';

export type MapScreenshotGameHint =
  | ScreenshotGameVersion
  | 'CSGO'
  | 'CS2_MR12'
  | 'CSGO_MR15'
  | 'AUTO'
  | 'BOTH'
  | 'UNKNOWN'
  | null
  | undefined;

export function resolveMapScreenshotGameVersion(input: {
  hlaeTargetGame?: HlaeTargetGameSetting | string | null;
  bridgeTargetGame?: string | null;
  liveGameSource?: GsiGameSource | string | null;
  halftimeFormat?: HalftimeFormat | string | null;
}): ScreenshotGameVersion {
  if (input.hlaeTargetGame === 'CSGO_LEGACY') return 'CSGO_LEGACY';
  if (input.hlaeTargetGame === 'CS2') return 'CS2';
  if (input.bridgeTargetGame === 'CSGO_LEGACY') return 'CSGO_LEGACY';
  if (input.bridgeTargetGame === 'CS2') return 'CS2';
  if (input.liveGameSource === 'CSGO_LEGACY') return 'CSGO_LEGACY';
  if (input.halftimeFormat === 'CSGO_MR15') return 'CSGO_LEGACY';
  if (input.liveGameSource === 'CS2') return 'CS2';
  return 'CS2';
}

export function resolveMapScreenshot(
  mapName: string | null | undefined,
  gameVersion?: MapScreenshotGameHint,
): string {
  if (!mapName) return '';
  const key = normalizeMapKey(mapName);
  const useCsgo =
    gameVersion === 'CSGO_LEGACY' ||
    gameVersion === 'CSGO' ||
    gameVersion === 'CSGO_MR15';
  if (useCsgo) {
    return BUILT_IN_CSGO_MAP_SCREENSHOTS[key] ?? BUILT_IN_MAP_SCREENSHOTS[key] ?? '';
  }
  return BUILT_IN_MAP_SCREENSHOTS[key] ?? '';
}

/**
 * Resolves the Starting Soon / Break scene's bottom-right "NOW PLAYING" metadata
 * directly from the Broadcast Music Deck tracks rather than standalone manual inputs.
 */
export function resolveStandbyNowPlayingTrack(
  audioConfig: Partial<AudioDirectorConfig> | null | undefined,
): { trackName: string; trackAuthor: string } {
  const tracks = Array.isArray(audioConfig?.tracks) ? audioConfig.tracks : [];
  const currentId = audioConfig?.currentTrackId ?? null;
  const currentTrack = currentId ? tracks.find((t) => t.id === currentId) : undefined;
  const standbyCategory =
    (audioConfig?.categories && Array.isArray(audioConfig.categories) && audioConfig.categories.length > 0
      ? resolveEffectiveMusicCategories(audioConfig).find((cat) =>
          cat.scenes.includes('STARTING_SOON'),
        )?.id
      : undefined) ?? 'STREAM_WAIT';
  const streamWaitTrack = tracks.find((t) => t.category === standbyCategory);

  const resolvedTrack =
    audioConfig?.isPlaying && currentTrack
      ? currentTrack
      : currentTrack && currentTrack.category === standbyCategory
      ? currentTrack
      : streamWaitTrack ?? null;

  if (!resolvedTrack) {
    return { trackName: '', trackAuthor: '' };
  }

  const trackName =
    (resolvedTrack.trackName ?? '').trim() ||
    (resolvedTrack.title ?? '').trim() ||
    '';
  const trackAuthor = (resolvedTrack.trackAuthor ?? '').trim() || '';

  return { trackName, trackAuthor };
}

const KNOWN_SIGNATURE_WEAPON_KEYS = new Set(SIGNATURE_WEAPON_OPTIONS.map((o) => o.key));

const WEAPON_KEY_ALIASES: Record<string, string> = {
  m4a4: 'm4a1',
  m4a1_silencer_off: 'm4a1_silencer',
  usp_silencer_off: 'usp_silencer',
  usp_withoutsilencer: 'usp_silencer',
  hkp2000: 'p2000',
  cz75auto: 'cz75a',
};

const NON_KILL_UTILITY_KEYS = new Set([
  '',
  'c4',
  'planted_c4',
  'flashbang',
  'smokegrenade',
  'hegrenade',
  'molotov',
  'incgrenade',
  'incendiarygrenade',
  'decoy',
  'healthshot',
]);

/**
 * Normalizes an incoming GSI weapon name (e.g. `weapon_m4a1_silencer_off`) into
 * a clean key used for kill-count attribution while preserving silencer variants.
 */
export function normalizeKillWeaponKey(rawWeaponName?: string | null): string | null {
  const cleaned = (rawWeaponName ?? '').trim().toLowerCase().replace(/^weapon_/, '');
  if (!cleaned) return null;
  const aliased = WEAPON_KEY_ALIASES[cleaned] ?? cleaned;
  if (NON_KILL_UTILITY_KEYS.has(aliased)) return null;
  if (aliased.startsWith('knife')) return 'knife';
  return aliased;
}

/**
 * Picks the highest-kill firearm weapon (falling back to knife only if no firearm kills exist),
 * matching `SIGNATURE_WEAPON_OPTIONS` keys cleanly.
 */
export function resolveTopSignatureWeapon(
  weaponKills?: Record<string, number> | null,
  fallbackWeapon = 'ak47',
): string {
  const cleanFallback = normalizeKillWeaponKey(fallbackWeapon) ?? (fallbackWeapon || 'ak47');
  if (!weaponKills || typeof weaponKills !== 'object') {
    return cleanFallback || 'ak47';
  }

  const entries = Object.entries(weaponKills).filter(
    ([k, count]) => Boolean(k) && typeof count === 'number' && Number.isFinite(count) && count > 0,
  );
  if (entries.length === 0) {
    return cleanFallback || 'ak47';
  }

  const firearmEntries = entries.filter(([k]) => !k.startsWith('knife'));
  const pool = firearmEntries.length > 0 ? firearmEntries : entries;

  pool.sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    const aKnown = KNOWN_SIGNATURE_WEAPON_KEYS.has(a[0]) ? 1 : 0;
    const bKnown = KNOWN_SIGNATURE_WEAPON_KEYS.has(b[0]) ? 1 : 0;
    if (bKnown !== aKnown) return bKnown - aKnown;
    return a[0].localeCompare(b[0]);
  });

  return pool[0]?.[0] || cleanFallback || 'ak47';
}

export function getSignatureWeaponLabel(weaponKey?: string | null): string {
  const norm = normalizeKillWeaponKey(weaponKey) ?? (weaponKey ?? '').trim().toLowerCase();
  if (!norm) return 'AK-47';
  const found = SIGNATURE_WEAPON_OPTIONS.find((opt) => opt.key === norm);
  if (found) return found.label;
  return norm.toUpperCase().replace(/_/g, ' ');
}

export interface ComputedGsiPlayerStats {
  steamId64: string;
  statKills: number;
  statDeaths: number;
  statHeadshots: number;
  statDamage: number;
  statRoundsPlayed: number;
  statWeaponKills: Record<string, number>;
  statAdr: number;
  statKd: number;
  statHsPercent: number;
  signatureWeapon: string;
}

export interface GsiPlayerStatCursor {
  steamId64: string;
  kills: number;
  deaths: number;
  headshots: number;
  bankedDamage: number;
  currentRoundDamage: number;
  currentRoundCounted: boolean;
  completedRounds: number;
  weaponKills: Record<string, number>;
  lastMapName: string;
  lastRoundPhase: string;
  lastRoundNum: number;
  lastMatchKills: number;
  lastMatchDeaths: number;
  lastMatchDamage: number;
  lastRoundKillHs: number;
  currentRoundHs: number;
}

export interface GsiStatsTracker {
  cursors: Record<string, GsiPlayerStatCursor>;
  lastMapName: string;
  lastRoundNum?: number;
  lastTotalScore?: number;
  snapshotsByRound?: Record<number, Record<string, GsiPlayerStatCursor>>;
}

export function createInitialGsiStatsTracker(): GsiStatsTracker {
  return {
    cursors: {},
    lastMapName: '',
    lastRoundNum: -1,
    lastTotalScore: 0,
    snapshotsByRound: {},
  };
}

function cloneStatsCursors(
  cursors: Record<string, GsiPlayerStatCursor>,
): Record<string, GsiPlayerStatCursor> {
  const out: Record<string, GsiPlayerStatCursor> = {};
  for (const [id, c] of Object.entries(cursors)) {
    out[id] = {
      ...c,
      weaponKills: { ...c.weaponKills },
    };
  }
  return out;
}

export function hydrateGsiStatsTrackerFromPlayers(
  players: PlayerMetadata[],
  existing?: GsiStatsTracker,
): GsiStatsTracker {
  const cursors: Record<string, GsiPlayerStatCursor> = { ...(existing?.cursors ?? {}) };
  for (const pm of players) {
    if (!pm || !pm.steamId64) continue;
    const prev = cursors[pm.steamId64];
    const hasPersisted =
      (pm.statKills ?? 0) > 0 ||
      (pm.statDeaths ?? 0) > 0 ||
      (pm.statDamage ?? 0) > 0 ||
      (pm.statRoundsPlayed ?? 0) > 0 ||
      (pm.statHeadshots ?? 0) > 0;

    if (!prev) {
      const bankedDamage = Math.max(0, Math.round(pm.statDamage ?? (pm.statAdr ?? 0) * (pm.statRoundsPlayed ?? 0)));
      const completedRounds = Math.max(0, Math.floor(pm.statRoundsPlayed ?? 0));
      const kills = Math.max(0, Math.floor(pm.statKills ?? 0));
      const deaths = Math.max(0, Math.floor(pm.statDeaths ?? 0));
      const headshots = Math.max(
        0,
        Math.floor(pm.statHeadshots ?? Math.round((kills * (pm.statHsPercent ?? 0)) / 100)),
      );
      const weaponKills = { ...(pm.statWeaponKills ?? {}) };
      if (Object.keys(weaponKills).length === 0 && pm.signatureWeapon && kills > 0) {
        const cleanWep = normalizeKillWeaponKey(pm.signatureWeapon);
        if (cleanWep) weaponKills[cleanWep] = kills;
      }
      cursors[pm.steamId64] = {
        steamId64: pm.steamId64,
        kills,
        deaths,
        headshots,
        bankedDamage,
        currentRoundDamage: 0,
        currentRoundCounted: false,
        completedRounds,
        weaponKills,
        lastMapName: existing?.lastMapName ?? '',
        lastRoundPhase: '',
        lastRoundNum: -1,
        lastMatchKills: 0,
        lastMatchDeaths: 0,
        lastMatchDamage: 0,
        lastRoundKillHs: 0,
        currentRoundHs: 0,
      };
    } else if (!hasPersisted && (prev.kills === 0 && prev.completedRounds === 0)) {
      // Nothing to overwrite
    }
  }
  return {
    cursors,
    lastMapName: existing?.lastMapName ?? '',
    lastRoundNum: existing?.lastRoundNum ?? -1,
    lastTotalScore: existing?.lastTotalScore ?? 0,
    snapshotsByRound: existing?.snapshotsByRound ?? {},
  };
}

export function computeStatsFromCursor(cursor: GsiPlayerStatCursor): ComputedGsiPlayerStats {
  const effectiveRounds =
    cursor.completedRounds +
    (!cursor.currentRoundCounted &&
    (cursor.lastRoundPhase === 'live' || cursor.lastRoundPhase === 'over' || cursor.currentRoundDamage > 0)
      ? 1
      : 0);
  const totalDamage = Math.max(0, Math.round(cursor.bankedDamage + cursor.currentRoundDamage));
  const statAdr =
    effectiveRounds > 0 ? Number((totalDamage / effectiveRounds).toFixed(1)) : 0;
  const statKd = Number((cursor.kills / Math.max(1, cursor.deaths)).toFixed(2));
  const clampedHs = Math.min(cursor.kills, Math.max(0, cursor.headshots));
  const statHsPercent =
    cursor.kills > 0 ? Math.min(100, Math.round((clampedHs / cursor.kills) * 100)) : 0;
  const signatureWeapon = resolveTopSignatureWeapon(cursor.weaponKills, 'ak47');

  return {
    steamId64: cursor.steamId64,
    statKills: cursor.kills,
    statDeaths: cursor.deaths,
    statHeadshots: clampedHs,
    statDamage: totalDamage,
    statRoundsPlayed: effectiveRounds,
    statWeaponKills: { ...cursor.weaponKills },
    statAdr,
    statKd,
    statHsPercent,
    signatureWeapon,
  };
}

export function getTrackerComputedStats(
  tracker: GsiStatsTracker,
): Record<string, ComputedGsiPlayerStats> {
  const out: Record<string, ComputedGsiPlayerStats> = {};
  for (const [steamId64, cursor] of Object.entries(tracker.cursors)) {
    out[steamId64] = computeStatsFromCursor(cursor);
  }
  return out;
}

/**
 * Accumulates real-time match & tournament stats per SteamID64 directly from raw CS2/CS:GO
 * GSI POST payloads (`round_totaldmg`, `round_killhs`, `match_stats`, and active weapon).
 * Supports multi-map BO3 rollovers AND same-map demo backward/forward seeks via round snapshots.
 */
export function advanceGsiStatsTracker(
  prevTracker: GsiStatsTracker,
  raw: RawCs2GsiPayload,
): GsiStatsTracker {
  const mapPhase = (raw.map?.phase ?? '').trim().toLowerCase();
  if (mapPhase === 'warmup') {
    return prevTracker;
  }

  const incomingMapName = (raw.map?.name ?? prevTracker.lastMapName ?? '').trim().toLowerCase();
  const roundPhase = (raw.round?.phase ?? '').trim().toLowerCase();
  const ctScore =
    raw.map?.team_ct?.score !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(raw.map.team_ct.score, 0)))
      : undefined;
  const tScore =
    raw.map?.team_t?.score !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(raw.map.team_t.score, 0)))
      : undefined;
  const incomingTotalScore =
    ctScore !== undefined && tScore !== undefined ? ctScore + tScore : undefined;
  const rawRoundNum =
    raw.map?.round !== undefined ? Math.max(0, Math.round(parseGsiNumber(raw.map.round, 0))) : -1;
  const roundNum =
    rawRoundNum >= 0
      ? resolveCanonicalCompletedRounds(rawRoundNum, ctScore, tScore)
      : incomingTotalScore !== undefined
      ? incomingTotalScore
      : -1;

  const rawPlayers: Array<[string, NonNullable<RawCs2GsiPayload['player']>]> = raw.allplayers
    ? Object.entries(raw.allplayers)
    : raw.player?.steamid
    ? [[raw.player.steamid, raw.player]]
    : [];

  if (rawPlayers.length === 0) {
    return {
      ...prevTracker,
      lastMapName: incomingMapName || prevTracker.lastMapName,
    };
  }

  const mapChanged =
    Boolean(incomingMapName) &&
    Boolean(prevTracker.lastMapName) &&
    incomingMapName !== prevTracker.lastMapName;

  const prevRoundNum = prevTracker.lastRoundNum ?? -1;
  const prevTotalScore = prevTracker.lastTotalScore ?? 0;
  const isSameMapBackwardSeek =
    !mapChanged &&
    ((roundNum >= 0 && prevRoundNum >= 0 && roundNum < prevRoundNum) ||
      (incomingTotalScore !== undefined && incomingTotalScore < prevTotalScore));

  let snapshotsByRound: Record<number, Record<string, GsiPlayerStatCursor>> = mapChanged
    ? {}
    : { ...(prevTracker.snapshotsByRound ?? {}) };

  let nextCursors: Record<string, GsiPlayerStatCursor> = cloneStatsCursors(prevTracker.cursors);
  let restoredFromSnapshot = false;

  if (isSameMapBackwardSeek) {
    const seekThreshold = roundNum >= 0 ? roundNum : incomingTotalScore ?? 0;
    const survivingSnapshots: Record<number, Record<string, GsiPlayerStatCursor>> = {};
    let bestRestoreRound = -1;
    for (const [rKey, snap] of Object.entries(snapshotsByRound)) {
      const rNum = Number.parseInt(rKey, 10);
      if (Number.isFinite(rNum) && rNum < seekThreshold) {
        survivingSnapshots[rNum] = snap;
        if (rNum > bestRestoreRound) bestRestoreRound = rNum;
      }
    }
    snapshotsByRound = survivingSnapshots;
    if (bestRestoreRound >= 0 && snapshotsByRound[bestRestoreRound]) {
      nextCursors = cloneStatsCursors(snapshotsByRound[bestRestoreRound]);
      restoredFromSnapshot = true;
    } else {
      // No earlier snapshot on this map (e.g. sought back to Round 0/1): rewind current-map deltas
      for (const id of Object.keys(nextCursors)) {
        nextCursors[id] = {
          ...nextCursors[id],
          kills: 0,
          deaths: 0,
          headshots: 0,
          bankedDamage: 0,
          currentRoundDamage: 0,
          currentRoundCounted: false,
          completedRounds: 0,
          weaponKills: {},
          lastRoundPhase: '',
          lastRoundNum: -1,
          lastMatchKills: 0,
          lastMatchDeaths: 0,
          lastMatchDamage: 0,
          lastRoundKillHs: 0,
          currentRoundHs: 0,
        };
      }
    }
  }

  const useAbsoluteRewind = isSameMapBackwardSeek && !restoredFromSnapshot;

  for (const [steamId64, p] of rawPlayers) {
    if (!steamId64 || !p) continue;
    const prev: GsiPlayerStatCursor = nextCursors[steamId64] ?? {
      steamId64,
      kills: 0,
      deaths: 0,
      headshots: 0,
      bankedDamage: 0,
      currentRoundDamage: 0,
      currentRoundCounted: false,
      completedRounds: 0,
      weaponKills: {},
      lastMapName: incomingMapName,
      lastRoundPhase: '',
      lastRoundNum: -1,
      lastMatchKills: 0,
      lastMatchDeaths: 0,
      lastMatchDamage: 0,
      lastRoundKillHs: 0,
      currentRoundHs: 0,
    };

    const incomingKills =
      p.match_stats?.kills !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.match_stats.kills, prev.lastMatchKills)))
        : prev.lastMatchKills;
    const incomingDeaths =
      p.match_stats?.deaths !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.match_stats.deaths, prev.lastMatchDeaths)))
        : prev.lastMatchDeaths;
    const incomingMatchDmg =
      p.match_stats?.damage !== undefined
        ? Math.max(0, Math.round(parseGsiNumber(p.match_stats.damage, prev.lastMatchDamage)))
        : undefined;
    const hasRoundDmg = p.state?.round_totaldmg !== undefined;
    const incomingRoundDmg = hasRoundDmg
      ? Math.max(0, Math.round(parseGsiNumber(p.state?.round_totaldmg, 0)))
      : undefined;
    const hasRoundKillHs = p.state?.round_killhs !== undefined;
    const incomingRoundKillHs = hasRoundKillHs
      ? Math.max(0, Math.round(parseGsiNumber(p.state?.round_killhs, 0)))
      : undefined;

    const scoreboardReset =
      mapChanged ||
      (prev.lastMapName !== '' && incomingMapName !== '' && prev.lastMapName !== incomingMapName) ||
      (!isSameMapBackwardSeek &&
        (incomingKills < prev.lastMatchKills || incomingDeaths < prev.lastMatchDeaths));

    let bankedDamage = prev.bankedDamage;
    let currentRoundDamage = prev.currentRoundDamage;
    let currentRoundCounted = prev.currentRoundCounted;
    let completedRounds = prev.completedRounds;
    let lastMatchKills = prev.lastMatchKills;
    let lastMatchDeaths = prev.lastMatchDeaths;
    let lastMatchDamage = prev.lastMatchDamage;
    let lastRoundKillHs = prev.lastRoundKillHs;
    let currentRoundHs = prev.currentRoundHs;

    if (scoreboardReset) {
      if (currentRoundDamage > 0 && !currentRoundCounted) {
        completedRounds += 1;
      }
      bankedDamage += currentRoundDamage;
      currentRoundDamage = 0;
      currentRoundCounted = false;
      lastMatchKills = 0;
      lastMatchDeaths = 0;
      lastMatchDamage = 0;
      lastRoundKillHs = 0;
      currentRoundHs = 0;
    }

    const roundAdvanced =
      !scoreboardReset &&
      !useAbsoluteRewind &&
      ((roundNum >= 0 && prev.lastRoundNum >= 0 && roundNum > prev.lastRoundNum) ||
        (roundPhase === 'freezetime' &&
          prev.lastRoundPhase !== 'freezetime' &&
          prev.lastRoundPhase !== ''));

    const roundDmgDropped =
      !scoreboardReset &&
      !useAbsoluteRewind &&
      hasRoundDmg &&
      (incomingRoundDmg ?? 0) < currentRoundDamage;

    if (roundAdvanced || roundDmgDropped) {
      if (!currentRoundCounted && (currentRoundDamage > 0 || prev.lastRoundPhase === 'live' || prev.lastRoundPhase === 'over')) {
        completedRounds += 1;
      }
      bankedDamage += currentRoundDamage;
      currentRoundDamage = hasRoundDmg ? (incomingRoundDmg ?? 0) : 0;
      currentRoundCounted = false;
      lastRoundKillHs = 0;
      currentRoundHs = 0;
    }

    const dKills = useAbsoluteRewind
      ? incomingKills
      : Math.max(0, incomingKills - lastMatchKills);
    const dDeaths = useAbsoluteRewind
      ? incomingDeaths
      : Math.max(0, incomingDeaths - lastMatchDeaths);

    let dHs = 0;
    if (hasRoundKillHs) {
      const nextHs = incomingRoundKillHs ?? 0;
      if (nextHs >= lastRoundKillHs) {
        dHs = nextHs - lastRoundKillHs;
      } else {
        dHs = nextHs;
      }
      lastRoundKillHs = nextHs;
      currentRoundHs += dHs;
    }

    if (hasRoundDmg) {
      currentRoundDamage = useAbsoluteRewind
        ? (incomingRoundDmg ?? 0)
        : Math.max(currentRoundDamage, incomingRoundDmg ?? 0);
    } else if (incomingMatchDmg !== undefined && incomingMatchDmg >= lastMatchDamage) {
      currentRoundDamage += incomingMatchDmg - lastMatchDamage;
    } else if (!hasRoundDmg && incomingMatchDmg === undefined && dKills > 0) {
      currentRoundDamage += dKills * 85;
    }
    if (incomingMatchDmg !== undefined) {
      lastMatchDamage = incomingMatchDmg;
    }

    if (roundPhase === 'over' && !currentRoundCounted && (roundNum >= 0 || prev.lastRoundPhase === 'live' || currentRoundDamage > 0)) {
      completedRounds += 1;
      currentRoundCounted = true;
    }

    const weaponKills = { ...prev.weaponKills };
    if (dKills > 0 && p.weapons) {
      const weaponEntries = Object.values(p.weapons);
      const activeWep = weaponEntries.find((w) => w.state === 'active') ?? weaponEntries[0];
      const killWeaponKey = normalizeKillWeaponKey(activeWep?.name);
      if (killWeaponKey) {
        weaponKills[killWeaponKey] = (weaponKills[killWeaponKey] ?? 0) + dKills;
      }
    }

    nextCursors[steamId64] = {
      steamId64,
      kills: useAbsoluteRewind ? prev.kills + incomingKills : prev.kills + dKills,
      deaths: useAbsoluteRewind ? prev.deaths + incomingDeaths : prev.deaths + dDeaths,
      headshots: prev.headshots + dHs,
      bankedDamage,
      currentRoundDamage,
      currentRoundCounted,
      completedRounds,
      weaponKills,
      lastMapName: incomingMapName || prev.lastMapName,
      lastRoundPhase: roundPhase || prev.lastRoundPhase,
      lastRoundNum: roundNum >= 0 ? roundNum : prev.lastRoundNum,
      lastMatchKills: incomingKills,
      lastMatchDeaths: incomingDeaths,
      lastMatchDamage,
      lastRoundKillHs,
      currentRoundHs,
    };
  }

  const snapKey = roundNum >= 0 ? roundNum : incomingTotalScore;
  if (snapKey !== undefined && (roundPhase === 'over' || roundPhase === 'freezetime')) {
    snapshotsByRound[snapKey] = cloneStatsCursors(nextCursors);
  }

  return {
    cursors: nextCursors,
    lastMapName: incomingMapName || prevTracker.lastMapName,
    lastRoundNum: roundNum >= 0 ? roundNum : prevTracker.lastRoundNum,
    lastTotalScore: incomingTotalScore ?? prevTracker.lastTotalScore,
    snapshotsByRound,
  };
}

export function mergeGsiStatsIntoPlayers(
  players: PlayerMetadata[],
  statsMap: Record<string, ComputedGsiPlayerStats>,
): PlayerMetadata[] {
  let anyChanged = false;
  const next = players.map((pm) => {
    const candidateIds = getAllPlayerSteamId64s(pm);
    let computed = statsMap[pm.steamId64];
    if (!computed && candidateIds.length > 1) {
      for (const altId of candidateIds.slice(1)) {
        const hit = statsMap[altId];
        if (
          hit &&
          (!computed ||
            hit.statRoundsPlayed > computed.statRoundsPlayed ||
            hit.statKills > computed.statKills)
        ) {
          computed = hit;
        }
      }
    }
    if (!computed) return pm;
    const hasActivity =
      computed.statRoundsPlayed > 0 ||
      computed.statKills > 0 ||
      computed.statDeaths > 0 ||
      computed.statDamage > 0;
    if (!hasActivity && (pm.statKills ?? 0) === 0 && (pm.statRoundsPlayed ?? 0) === 0) {
      return pm;
    }
    const weaponKeysEqual =
      JSON.stringify(pm.statWeaponKills ?? {}) === JSON.stringify(computed.statWeaponKills);
    if (
      pm.statKills === computed.statKills &&
      pm.statDeaths === computed.statDeaths &&
      pm.statHeadshots === computed.statHeadshots &&
      pm.statDamage === computed.statDamage &&
      pm.statRoundsPlayed === computed.statRoundsPlayed &&
      pm.statAdr === computed.statAdr &&
      pm.statKd === computed.statKd &&
      pm.statHsPercent === computed.statHsPercent &&
      pm.signatureWeapon === computed.signatureWeapon &&
      weaponKeysEqual
    ) {
      return pm;
    }
    anyChanged = true;
    return {
      ...pm,
      statKills: computed.statKills,
      statDeaths: computed.statDeaths,
      statHeadshots: computed.statHeadshots,
      statDamage: computed.statDamage,
      statRoundsPlayed: computed.statRoundsPlayed,
      statWeaponKills: computed.statWeaponKills,
      statAdr: computed.statAdr,
      statKd: computed.statKd,
      statHsPercent: computed.statHsPercent,
      signatureWeapon: computed.signatureWeapon,
    };
  });
  return anyChanged ? next : players;
}

export function resetPlayersGsiStats(
  players: PlayerMetadata[],
  targetSteamId64?: string | null,
): PlayerMetadata[] {
  const cleanTarget = (targetSteamId64 ?? '').trim();
  return players.map((pm) => {
    if (cleanTarget && !getAllPlayerSteamId64s(pm).includes(cleanTarget)) return pm;
    return {
      ...pm,
      statKills: 0,
      statDeaths: 0,
      statHeadshots: 0,
      statDamage: 0,
      statRoundsPlayed: 0,
      statWeaponKills: {},
      statAdr: 0,
      statKd: 0,
      statHsPercent: 0,
      signatureWeapon: 'ak47',
    };
  });
}

export function resetGsiStatsTracker(
  tracker: GsiStatsTracker,
  targetSteamId64?: string | null,
): GsiStatsTracker {
  if (!targetSteamId64) {
    return createInitialGsiStatsTracker();
  }
  const nextCursors = { ...tracker.cursors };
  delete nextCursors[targetSteamId64];
  return {
    ...tracker,
    cursors: nextCursors,
  };
}

export function normalizeHudTeamOrder(raw: unknown): 'TEAM_A_LEFT' | 'CT_LEFT' | 'T_LEFT' {
  if (raw === 'CT_LEFT' || raw === 'T_LEFT' || raw === 'TEAM_A_LEFT') {
    return raw;
  }
  return 'TEAM_A_LEFT';
}

export interface AutoSideSwapTrackerState {
  lastSwappedHalfKey: string | null;
  prevMapName: string;
  prevEffectiveRound?: number;
  prevMapPhase?: string;
  syncedSlotEvidenceHalfKey?: string | null;
  manualLockedHalfKey?: string | null;
}

export interface AutoSideSwapInput {
  mapName?: string | null;
  mapPhase?: string | null;
  roundPhase?: string | null;
  round: number;
  ctScore: number;
  tScore: number;
  halftimeFormat?: HalftimeFormat;
  gameSource?: GsiGameSource;
  currentTeamASide: TeamSide;
  teamAId?: string;
  teamBId?: string;
  teamAName?: string | null;
  teamAShortName?: string | null;
  teamBName?: string | null;
  teamBShortName?: string | null;
  ctTeamName?: string | null;
  tTeamName?: string | null;
  players?: PlayerMetadata[];
  rawAllPlayers?: RawCs2GsiPayload['allplayers'];
  livePlayers?: Array<{
    steamId64: string;
    teamSide: TeamSide;
    observerSlot?: number;
    rawObserverSlot?: number;
  }>;
}

export interface AutoSideSwapResult {
  tracker: AutoSideSwapTrackerState;
  swapped: boolean;
  nextTeamASide: TeamSide;
}

export function createInitialAutoSideSwapTracker(
  initial?: Partial<AutoSideSwapTrackerState>,
): AutoSideSwapTrackerState {
  return {
    lastSwappedHalfKey: initial?.lastSwappedHalfKey ?? null,
    prevMapName: initial?.prevMapName ?? '',
    ...(initial?.prevEffectiveRound !== undefined
      ? { prevEffectiveRound: initial.prevEffectiveRound }
      : {}),
    ...(initial?.prevMapPhase !== undefined ? { prevMapPhase: initial.prevMapPhase } : {}),
    ...(initial?.syncedSlotEvidenceHalfKey !== undefined
      ? { syncedSlotEvidenceHalfKey: initial.syncedSlotEvidenceHalfKey }
      : {}),
    ...(initial?.manualLockedHalfKey !== undefined
      ? { manualLockedHalfKey: initial.manualLockedHalfKey }
      : {}),
  };
}

export function resolveHalfSegmentIndex(
  round: number,
  halftimeFormat: HalftimeFormat = 'CS2_MR12',
): number {
  const halfLength = halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regTotal = halfLength * 2;
  const cleanRound = Math.max(0, Math.floor(Number.isFinite(round) ? round : 0));
  if (cleanRound < halfLength) return 0;
  // In CS2 MR12 / CSGO MR15 OT, the first OT 3-round half continues on the 2nd-half sides,
  // then swaps every 3 rounds starting at regTotal + 3 (round 27 MR12 / round 33 MR15).
  if (cleanRound < regTotal + 3) return 1;
  return 2 + Math.floor((cleanRound - (regTotal + 3)) / 3);
}

export function resolveExpectedUnassignedTeamASide(
  round: number,
  halftimeFormat: HalftimeFormat = 'CS2_MR12',
): TeamSide {
  const segment = resolveHalfSegmentIndex(round, halftimeFormat);
  return segment % 2 === 0 ? 'CT' : 'T';
}

export function buildAutoSideSwapHalfKey(
  mapName: string | null | undefined,
  halftimeFormat: HalftimeFormat = 'CS2_MR12',
  round: number,
  ctScore = 0,
  tScore = 0,
): string {
  const cleanMap = (mapName ?? '').trim().toLowerCase() || 'default';
  const cleanRound = Math.max(0, Math.floor(Number.isFinite(round) ? round : 0));
  const cleanCt = Math.max(0, Math.floor(Number.isFinite(ctScore) ? ctScore : 0));
  const cleanT = Math.max(0, Math.floor(Number.isFinite(tScore) ? tScore : 0));
  const effectiveRound = resolveCanonicalCompletedRounds(cleanRound, cleanCt, cleanT);
  const segment = resolveHalfSegmentIndex(effectiveRound, halftimeFormat);
  return `${cleanMap}:${halftimeFormat}:${segment}`;
}

export function isHalfSwitchBoundaryRound(
  round: number,
  halftimeFormat: HalftimeFormat = 'CS2_MR12',
): boolean {
  const halfLength = halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regTotal = halfLength * 2;
  if (!Number.isFinite(round) || round < halfLength) return false;
  if (round === halfLength) return true;
  const firstOtHalfSwitch = regTotal + 3;
  return round >= firstOtHalfSwitch && (round - firstOtHalfSwitch) % 3 === 0;
}

export function evaluateAutoSideSwap(
  prev: AutoSideSwapTrackerState,
  input: AutoSideSwapInput,
): AutoSideSwapResult {
  const cleanMap = (input.mapName ?? '').trim().toLowerCase();
  const prevCleanMap = (prev.prevMapName ?? '').trim().toLowerCase();
  const isMapChanged = Boolean(cleanMap && prevCleanMap && cleanMap !== prevCleanMap);
  const nextMap = cleanMap || prevCleanMap;
  const round = Math.max(0, Math.floor(Number.isFinite(input.round) ? input.round : 0));
  const ctScore = Math.max(0, Math.floor(Number.isFinite(input.ctScore) ? input.ctScore : 0));
  const tScore = Math.max(0, Math.floor(Number.isFinite(input.tScore) ? input.tScore : 0));
  const effectiveRound = resolveCanonicalCompletedRounds(round, ctScore, tScore);
  const halftimeFormat: HalftimeFormat =
    input.halftimeFormat === 'CSGO_MR15' ? 'CSGO_MR15' : 'CS2_MR12';
  const halfLength = halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const segment = resolveHalfSegmentIndex(effectiveRound, halftimeFormat);
  const prevSegment =
    prev.prevEffectiveRound !== undefined
      ? resolveHalfSegmentIndex(prev.prevEffectiveRound, halftimeFormat)
      : undefined;

  const isWarmupEntry =
    input.mapPhase === 'warmup' &&
    prev.prevMapPhase !== undefined &&
    prev.prevMapPhase !== 'warmup';
  const isScoreZeroRestart =
    prev.prevEffectiveRound !== undefined &&
    prev.prevEffectiveRound > 0 &&
    ctScore === 0 &&
    tScore === 0 &&
    round === 0;
  const isResetCondition = isMapChanged || isWarmupEntry || isScoreZeroRestart;

  let lastSwappedHalfKey = isResetCondition ? null : prev.lastSwappedHalfKey;
  let syncedSlotEvidenceHalfKey = isResetCondition ? null : prev.syncedSlotEvidenceHalfKey ?? null;
  const manualLockedHalfKey = isResetCondition ? null : prev.manualLockedHalfKey ?? null;
  const halfKey = `${nextMap || 'default'}:${halftimeFormat}:${segment}`;

  const nextBaseTracker = {
    prevMapName: nextMap,
    prevEffectiveRound: effectiveRound,
    prevMapPhase: input.mapPhase ?? prev.prevMapPhase,
    syncedSlotEvidenceHalfKey,
    manualLockedHalfKey,
  };

  if (input.mapPhase === 'gameover') {
    return {
      tracker: { lastSwappedHalfKey, ...nextBaseTracker },
      swapped: false,
      nextTeamASide: input.currentTeamASide,
    };
  }

  // Respect an explicit operator side swap for the entire active half — never snap back
  // on round end, warmup -> live transition, or newly arrived observer slot evidence.
  if (manualLockedHalfKey === halfKey) {
    return {
      tracker: {
        lastSwappedHalfKey: halfKey,
        ...nextBaseTracker,
        syncedSlotEvidenceHalfKey: halfKey,
      },
      swapped: false,
      nextTeamASide: input.currentTeamASide,
    };
  }

  // Wait for halftime swap confirmation if still in the ending round's celebration (`over`) right on a boundary round,
  // because CS2 GSI continues reporting pre-swap CT/T teams and scores until next half's freezetime starts.
  if (
    input.roundPhase === 'over' &&
    isHalfSwitchBoundaryRound(effectiveRound, halftimeFormat)
  ) {
    return {
      tracker: { lastSwappedHalfKey, ...nextBaseTracker },
      swapped: false,
      nextTeamASide: input.currentTeamASide,
    };
  }

  const demoObserverLeftSide = inferLeftSideFromObserverSlots({
    rawAllPlayers: input.rawAllPlayers,
    livePlayers: input.livePlayers,
    gameSource: input.gameSource,
  });
  const shouldSyncNewlyArrivedSlotEvidence =
    demoObserverLeftSide !== null && syncedSlotEvidenceHalfKey !== halfKey;

  if (lastSwappedHalfKey === halfKey && !shouldSyncNewlyArrivedSlotEvidence) {
    return {
      tracker: { lastSwappedHalfKey, ...nextBaseTracker },
      swapped: false,
      nextTeamASide: input.currentTeamASide,
    };
  }

  // 1. Registered Team A / Team B SteamID (primary + alt accounts) & name matching
  let observedTeamASide: TeamSide | null = null;
  if (Array.isArray(input.players) && input.players.length > 0) {
    const teamAPlayers = input.teamAId
      ? input.players.filter((p) => p.teamId === input.teamAId)
      : [];
    const teamBPlayers = input.teamBId
      ? input.players.filter((p) => p.teamId === input.teamBId)
      : [];
    const teamAIds = new Set(teamAPlayers.flatMap((p) => getAllPlayerSteamId64s(p)));
    const teamBIds = new Set(teamBPlayers.flatMap((p) => getAllPlayerSteamId64s(p)));
    const teamALookup = buildPlayerLookupIndex(teamAPlayers);
    const teamBLookup = buildPlayerLookupIndex(teamBPlayers);

    if (teamAPlayers.length > 0 || teamBPlayers.length > 0) {
      let ctEvidence = 0;
      let tEvidence = 0;
      const tallyPlayer = (steamId: string, side: string | undefined, name?: string) => {
        const inA =
          teamAIds.has(steamId) ||
          Boolean(name && resolveRegisteredPlayerForLive({ steamId64: steamId, name }, teamALookup));
        const inB =
          teamBIds.has(steamId) ||
          Boolean(name && resolveRegisteredPlayerForLive({ steamId64: steamId, name }, teamBLookup));
        if (inA && !inB) {
          if (side === 'CT') ctEvidence += 1;
          else if (side === 'T') tEvidence += 1;
        }
        if (inB && !inA) {
          // Team B on T implies Team A is CT; Team B on CT implies Team A is T
          if (side === 'T') ctEvidence += 1;
          else if (side === 'CT') tEvidence += 1;
        }
      };

      if (input.rawAllPlayers) {
        for (const [steamId, rp] of Object.entries(input.rawAllPlayers)) {
          tallyPlayer(steamId, rp?.team, rp?.name);
        }
      } else if (input.livePlayers) {
        for (const lp of input.livePlayers) {
          tallyPlayer(lp.steamId64, lp.teamSide);
        }
      }

      if (ctEvidence !== tEvidence && (ctEvidence > 0 || tEvidence > 0)) {
        observedTeamASide = ctEvidence > tEvidence ? 'CT' : 'T';
      }
    }
  }

  // 2. Fallback inference via GSI map.team_ct.name / map.team_t.name if SteamIDs weren't matched
  if (!observedTeamASide) {
    const norm = (v?: string | null) => (v ?? '').trim().toLowerCase();
    const ctName = norm(input.ctTeamName);
    const tName = norm(input.tTeamName);
    const aCandidates = [norm(input.teamAName), norm(input.teamAShortName)].filter(Boolean);
    const bCandidates = [norm(input.teamBName), norm(input.teamBShortName)].filter(Boolean);
    const matchesAny = (target: string, candidates: string[]) =>
      Boolean(target) && candidates.some((c) => target === c || target.includes(c) || c.includes(target));

    if (ctName && matchesAny(ctName, aCandidates)) {
      observedTeamASide = 'CT';
    } else if (tName && matchesAny(tName, aCandidates)) {
      observedTeamASide = 'T';
    } else if (ctName && matchesAny(ctName, bCandidates)) {
      observedTeamASide = 'T';
    } else if (tName && matchesAny(tName, bCandidates)) {
      observedTeamASide = 'CT';
    }
  }

  // 3. Live demo/GOTV observer_slot alignment: when no registered teams/names matched,
  //    follow whichever side holds canonical keyboard slots 1–5 on CS2's actual scoreboard
  //    so Left (1–5) and Right (6–0) match the demo directly without forcing CT/T sides.
  if (!observedTeamASide && demoObserverLeftSide) {
    observedTeamASide = demoObserverLeftSide;
  }

  // 4. Unassigned match automatic side binding & halftime/OT progression (fallback when no players present):
  //    - Half 1 (Rounds 1-12 MR12 / 1-15 MR15): starting CT -> Team A (Left), T -> Team B (Right)
  //    - Consecutive half boundary (H1->H2 at round 12/15, OT switches): flips current side (or matches H2=T / OT parity)
  //    - Fresh connect / demo seek / map switch: binds canonical half parity (`CT` in H1, `T` in H2, etc.)
  const isConsecutiveForwardHalf =
    !isResetCondition &&
    prevSegment !== undefined &&
    lastSwappedHalfKey !== null &&
    segment === prevSegment + 1;

  const expectedUnassignedSide = resolveExpectedUnassignedTeamASide(effectiveRound, halftimeFormat);
  const unassignedTargetSide: TeamSide = isConsecutiveForwardHalf
    ? input.currentTeamASide === 'CT'
      ? 'T'
      : 'CT'
    : expectedUnassignedSide;

  // Guard against firing halftime flip prematurely while still before halfLength unless entering H1 unassigned
  const targetSide: TeamSide =
    observedTeamASide ??
    (effectiveRound >= halfLength || segment === 0 ? unassignedTargetSide : input.currentTeamASide);

  lastSwappedHalfKey = halfKey;
  if (demoObserverLeftSide !== null) {
    syncedSlotEvidenceHalfKey = halfKey;
  }
  return {
    tracker: {
      lastSwappedHalfKey,
      ...nextBaseTracker,
      syncedSlotEvidenceHalfKey,
    },
    swapped: targetSide !== input.currentTeamASide,
    nextTeamASide: targetSide,
  };
}

export interface RoundWinWingStateInput {
  roundPhase: string | null | undefined;
  mapPhase: string | null | undefined;
  winTeam: TeamSide | string | null | undefined;
  winReason: string | null | undefined;
  bombState: string | null | undefined;
}

export interface RoundWinWingStateResult {
  isRoundOver: boolean;
  isDefusedLive: boolean;
  isExplodedLive: boolean;
}

/**
 * Resolves round-over & bomb resolution wing callout flags without suppressing
 * the final map-clinching round celebration when CS2 GSI flips `map.phase` to `"gameover"`.
 */
export function resolveRoundWinWingState(
  input: RoundWinWingStateInput,
): RoundWinWingStateResult {
  const isWarmup = input.mapPhase === 'warmup';
  const isFreezetime = input.roundPhase === 'freezetime';
  const hasWinTeam = input.winTeam === 'CT' || input.winTeam === 'T';
  const normalizedReason = (input.winReason ?? '').trim().toLowerCase();

  const isRoundOver = !isWarmup && input.roundPhase === 'over' && hasWinTeam;
  if (isWarmup || isFreezetime) {
    return {
      isRoundOver,
      isDefusedLive: false,
      isExplodedLive: false,
    };
  }

  let isDefusedLive =
    input.bombState === 'defused' ||
    (input.roundPhase === 'over' && normalizedReason === 'bomb_defused');
  let isExplodedLive =
    input.bombState === 'exploded' ||
    (input.roundPhase === 'over' && normalizedReason === 'bomb_exploded');

  // Reconcile conflicting bomb/winTeam/winReason signals so both teams can never win at once.
  if (isRoundOver && normalizedReason === 'bomb_defused') {
    isDefusedLive = true;
    isExplodedLive = false;
  } else if (isRoundOver && normalizedReason === 'bomb_exploded') {
    isDefusedLive = false;
    isExplodedLive = true;
  } else if (isRoundOver && input.winTeam === 'CT' && isExplodedLive) {
    isExplodedLive = false;
  } else if (isRoundOver && input.winTeam === 'T' && isDefusedLive) {
    isDefusedLive = false;
  }

  if (isDefusedLive && isExplodedLive) {
    if (input.bombState === 'defused') {
      isExplodedLive = false;
    } else if (input.bombState === 'exploded') {
      isDefusedLive = false;
    } else {
      isDefusedLive = false;
      isExplodedLive = false;
    }
  }

  return {
    isRoundOver,
    isDefusedLive,
    isExplodedLive,
  };
}

export interface ScoreboardMatchPausedOptions {
  pauseBugMode?: 'OFF' | 'TECH_PAUSE' | 'TACTICAL_PAUSE' | 'ADMIN_PAUSE' | 'TIMEOUT' | null;
  timeoutActive?: boolean;
  timeoutCallingSide?: 'CT' | 'T' | 'PAUSED' | 'ADMIN_PAUSE' | null;
  roundPhase?: string | null;
  excludeTeamTimeouts?: boolean;
}

/**
 * Returns true when the top scorebar center clock box should switch from
 * `Round X/Y` + countdown timer into the stacked `MATCH / PAUSED` readout.
 */
export function isScoreboardMatchPausedState(
  phaseCountdownType?: string | null,
  testMatchPausedPreview = false,
  options?: ScoreboardMatchPausedOptions,
): boolean {
  if (testMatchPausedPreview) {
    return true;
  }
  if (options?.pauseBugMode === 'ADMIN_PAUSE') {
    return true;
  }
  if (
    options?.timeoutActive &&
    (options.timeoutCallingSide === 'PAUSED' || options.timeoutCallingSide === 'ADMIN_PAUSE')
  ) {
    return true;
  }
  const normalized = (phaseCountdownType ?? '').trim().toLowerCase();
  const normalizedRound = (options?.roundPhase ?? '').trim().toLowerCase();
  return (
    normalized === 'paused' ||
    normalized === 'pause' ||
    normalized === 'admin_pause' ||
    normalized === 'admin_paused' ||
    (!options?.excludeTeamTimeouts &&
      (normalized === 'timeout_ct' || normalized === 'timeout_t')) ||
    normalizedRound === 'paused' ||
    normalizedRound === 'pause' ||
    normalizedRound === 'admin_pause' ||
    normalizedRound === 'admin_paused'
  );
}

/**
 * Returns true if `teamScore` is exactly one round away from winning the current map
 * in MR12 / MR15 regulation or any subsequent MR6 overtime block.
 */
export function isTeamOnMapPoint(
  teamScore: number,
  opponentScore: number,
  halftimeFormat: HalftimeFormat = 'CS2_MR12',
): boolean {
  const score = Math.max(0, Math.floor(Number.isFinite(teamScore) ? teamScore : 0));
  const opp = Math.max(0, Math.floor(Number.isFinite(opponentScore) ? opponentScore : 0));
  const halfRounds = halftimeFormat === 'CSGO_MR15' ? 15 : 12;

  if (score < halfRounds) {
    return false;
  }

  // Regulation match point (12 vs 0..11 in MR12, 15 vs 0..14 in MR15)
  if (opp < halfRounds) {
    return score === halfRounds;
  }

  // Overtime (MR6: 3 rounds per half; winning target advances by 3 each OT segment: 16, 19, 22... MR12 / 19, 22, 25... MR15)
  const otSegmentIndex = Math.floor((Math.min(score, opp) - halfRounds) / 3);
  const otWinTarget = halfRounds + otSegmentIndex * 3 + 4;
  return score === otWinTarget - 1;
}

/**
 * Returns true when any stage / season / fixture string indicates a Final / Grand Final / Championship
 * (explicitly excluding Semifinal / Semi-Final / Quarterfinal / Quarter-Final).
 */
export function isStageChampionshipMatch(
  stageStrings: Array<string | null | undefined>,
): boolean {
  for (const raw of stageStrings) {
    if (!raw || typeof raw !== 'string') continue;
    const cleaned = raw
      .toLowerCase()
      .replace(/\b(?:semi|quarter)[\s-]*finals?\b/g, ' ');
    if (/\b(?:grand\s*)?finals?\b|\bchampionship\b/.test(cleaned)) {
      return true;
    }
  }
  return false;
}

export interface MatchPointCalloutInput {
  teamScore: number;
  opponentScore: number;
  teamSeriesScore: number;
  seriesFormat: SeriesFormat | string | null | undefined;
  halftimeFormat?: HalftimeFormat;
  stageStrings: Array<string | null | undefined>;
}

export interface MatchPointCalloutResult {
  labelTop: 'MAP' | 'SERIES' | 'CHAMPIONSHIP';
  labelBottom: 'POINT';
}

export function resolveMatchPointCallout(
  input: MatchPointCalloutInput,
): MatchPointCalloutResult | null {
  if (!isTeamOnMapPoint(input.teamScore, input.opponentScore, input.halftimeFormat ?? 'CS2_MR12')) {
    return null;
  }

  const normalizedSeriesFormat: SeriesFormat =
    input.seriesFormat === 'BO1' ||
    input.seriesFormat === 'BO2' ||
    input.seriesFormat === 'BO3' ||
    input.seriesFormat === 'BO5'
      ? input.seriesFormat
      : 'BO3';
  const winsNeeded = getSeriesWinsNeeded(normalizedSeriesFormat);
  const seriesScore = Math.max(0, Math.floor(Number.isFinite(input.teamSeriesScore) ? input.teamSeriesScore : 0));

  if (seriesScore + 1 >= winsNeeded) {
    return {
      labelTop: isStageChampionshipMatch(input.stageStrings) ? 'CHAMPIONSHIP' : 'SERIES',
      labelBottom: 'POINT',
    };
  }

  return {
    labelTop: 'MAP',
    labelBottom: 'POINT',
  };
}

export const WING_CALLOUT_SLIDE_DURATION_MS = 500;
/** Smooth End Only (pure deceleration) — brisk entrance that settles cleanly to rest */
export const WING_CALLOUT_SLIDE_IN_EASING = 'cubic-bezier(0.0, 0.0, 0.22, 1.0)';
/** Smooth Start Only (pure acceleration) — smooth lift-off from rest that accelerates cleanly out */
export const WING_CALLOUT_SLIDE_OUT_EASING = 'cubic-bezier(0.55, 0.0, 1.0, 1.0)';

export function getWingCalloutSlideEasing(shown: boolean): string {
  return shown ? WING_CALLOUT_SLIDE_IN_EASING : WING_CALLOUT_SLIDE_OUT_EASING;
}

export interface ScoreboardOvertimeInput {
  displayRound: number;
  regulationMaxRounds: number;
  leftScore: number;
  rightScore: number;
  roundPhase?: string | null;
  mapPhase?: string | null;
  otRoundsPerSet?: number;
}

export interface ScoreboardOvertimeInfo {
  isOvertime: boolean;
  overtimeNumber: number;
  winThreshold: number;
  otRoundsPerSet: number;
  otRoundInSet: number;
}

export const OVERTIME_PANEL_SLIDE_MS = 380;
export const FREEZETIME_SUBPANEL_EXIT_MS = 450;

/**
 * Computes Counter-Strike overtime period metadata for the Top Scoreboard Overtime bar:
 * - Supports standard MR3 overtime (6 rounds per OT set, must win 4/6 -> +3 target per OT period).
 * - CS2 MR12 (regulation 24, draw 12-12): OT #1 -> First to 16, OT #2 -> First to 19, OT #3 -> First to 22.
 * - CS:GO MR15 (regulation 30, draw 15-15): OT #1 -> First to 19, OT #2 -> First to 22, OT #3 -> First to 25.
 */
export function resolveScoreboardOvertimeInfo(
  input: ScoreboardOvertimeInput,
): ScoreboardOvertimeInfo {
  const regMax = Math.max(2, Math.floor(Number.isFinite(input.regulationMaxRounds) ? input.regulationMaxRounds : 24));
  const halfReg = Math.floor(regMax / 2);
  const otSet = Math.max(2, Math.floor(Number.isFinite(input.otRoundsPerSet) ? (input.otRoundsPerSet as number) : 6));
  const halfOt = Math.floor(otSet / 2);
  const winsNeededInOt = halfOt + 1;

  const normalizedMap = (input.mapPhase ?? '').trim().toLowerCase();
  const normalizedRound = (input.roundPhase ?? '').trim().toLowerCase();

  if (normalizedMap === 'warmup') {
    return {
      isOvertime: false,
      overtimeNumber: 0,
      winThreshold: halfReg + 1,
      otRoundsPerSet: otSet,
      otRoundInSet: 0,
    };
  }

  const safeLeft = Math.max(0, Math.floor(Number.isFinite(input.leftScore) ? input.leftScore : 0));
  const safeRight = Math.max(0, Math.floor(Number.isFinite(input.rightScore) ? input.rightScore : 0));
  const totalCompleted = safeLeft + safeRight;
  const safeDisplayRound = Math.max(0, Math.floor(Number.isFinite(input.displayRound) ? input.displayRound : 0));
  const isPhaseOver = normalizedRound === 'over' || normalizedMap === 'gameover';
  const effectiveRound = Math.max(safeDisplayRound, totalCompleted + (isPhaseOver ? 0 : 1));

  const hasTeamScores = safeLeft > 0 || safeRight > 0;
  if (effectiveRound <= regMax || (hasTeamScores && Math.min(safeLeft, safeRight) < halfReg)) {
    return {
      isOvertime: false,
      overtimeNumber: 0,
      winThreshold: halfReg + 1,
      otRoundsPerSet: otSet,
      otRoundInSet: 0,
    };
  }

  const otOffset = effectiveRound - regMax; // 1-indexed round into overtime
  const overtimeNumber = Math.floor((otOffset - 1) / otSet) + 1;
  const otRoundInSet = ((otOffset - 1) % otSet) + 1;
  const winThreshold = halfReg + (overtimeNumber - 1) * halfOt + winsNeededInOt;

  return {
    isOvertime: true,
    overtimeNumber,
    winThreshold,
    otRoundsPerSet: otSet,
    otRoundInSet,
  };
}

export const MATCH_POINT_STANDARD_DELAY_MS = 1000;
export const MATCH_POINT_CHAMPIONSHIP_DELAY_MS = 5000;

export function getMatchPointFreezetimeDelayMs(
  callout: MatchPointCalloutResult | null | undefined,
): number {
  if (callout?.labelTop === 'CHAMPIONSHIP') {
    return MATCH_POINT_CHAMPIONSHIP_DELAY_MS;
  }
  return MATCH_POINT_STANDARD_DELAY_MS;
}

export interface MatchPointWingVisibilityInput {
  callout: MatchPointCalloutResult | null;
  roundPhase?: string | null;
  mapPhase?: string | null;
  freezetimeElapsedMs: number;
  isMatchEndActive?: boolean;
  hasUrgentWingCallout?: boolean;
  isTimeoutActive?: boolean;
}

/**
 * Resolves whether a team's `matchpoint` wing callout should currently be visible:
 * - Only during `freezetime` (never `live`, `over`, `warmup`, or `gameover`)
 * - Slides in 1.0s into `freezetime` for `MAP / POINT` and `SERIES / POINT`
 * - Slides in 5.0s into `freezetime` for `CHAMPIONSHIP / POINT`
 * - Remains visible for the remainder of `freezetime` unless superseded by an urgent callout or active timeout
 * - Slides cleanly back out the moment `freezetime` ends (`live`)
 */
export function shouldShowMatchPointWingCallout(
  input: MatchPointWingVisibilityInput,
): boolean {
  if (!input.callout) return false;
  if (input.isMatchEndActive || input.hasUrgentWingCallout || input.isTimeoutActive) {
    return false;
  }

  const normalizedRound = (input.roundPhase ?? '').trim().toLowerCase();
  const normalizedMap = (input.mapPhase ?? '').trim().toLowerCase();
  if (normalizedRound !== 'freezetime') return false;
  if (normalizedMap === 'warmup' || normalizedMap === 'gameover') return false;

  const elapsedMs = Number.isFinite(input.freezetimeElapsedMs)
    ? Math.max(0, input.freezetimeElapsedMs)
    : 0;
  return elapsedMs >= getMatchPointFreezetimeDelayMs(input.callout);
}

export const MATCH_WIN_ROUND_HOLD_MS = 5000;
export const MATCH_WIN_RETRACT_MS = 850;

/**
 * Computes perceived luminance (YIQ) from a hex or rgb color and returns strict
 * high-contrast broadcast foreground text color (`#000000` on bright accents, `#FFFFFF` on dark).
 */
export function resolveHighContrastTextColor(
  accentColor?: string | null,
): '#FFFFFF' | '#000000' {
  const raw = (accentColor ?? '').trim();
  let r = 0;
  let g = 0;
  let b = 0;
  let parsed = false;

  const hexMatch = raw.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const digits = hexMatch[1];
    const fullHex =
      digits.length === 3
        ? digits
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : digits;
    r = parseInt(fullHex.slice(0, 2), 16);
    g = parseInt(fullHex.slice(2, 4), 16);
    b = parseInt(fullHex.slice(4, 6), 16);
    parsed = true;
  } else {
    const rgbMatch = raw.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
    if (rgbMatch) {
      r = Math.min(255, Math.max(0, Number(rgbMatch[1])));
      g = Math.min(255, Math.max(0, Number(rgbMatch[2])));
      b = Math.min(255, Math.max(0, Number(rgbMatch[3])));
      parsed = true;
    }
  }

  if (!parsed) {
    return '#FFFFFF';
  }

  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150 ? '#000000' : '#FFFFFF';
}

/**
 * Resolves a team's configured Broadcast Name (`displayShortName` -> stripped/long `name` -> `shortName`),
 * uppercased for the `[TEAM BROADCAST NAME] WINS THE MATCH` scoreboard banner.
 */
export function resolveTeamBroadcastName(
  team?: {
    displayShortName?: string | null;
    name?: string | null;
    shortName?: string | null;
  } | null,
): string {
  if (!team) return 'TEAM';
  const explicit = (team.displayShortName ?? '').trim();
  if (explicit.length > 0) {
    return explicit.toUpperCase();
  }
  const full = (team.name ?? '').trim();
  if (full.length > 0) {
    return resolveTeamShortName({
      name: full,
      shortName: team.shortName ?? '',
      displayShortName: '',
    });
  }
  const tag = (team.shortName ?? '').trim();
  return tag.length > 0 ? tag.toUpperCase() : 'TEAM';
}

/**
 * Returns true if `teamScore` vs `opponentScore` has clinched map victory
 * in MR12 / MR15 regulation or MR6 overtime.
 */
export function hasTeamWonCurrentMap(
  teamScore: number,
  opponentScore: number,
  halftimeFormat: HalftimeFormat = 'CS2_MR12',
): boolean {
  const score = Math.max(0, Math.floor(Number.isFinite(teamScore) ? teamScore : 0));
  const opp = Math.max(0, Math.floor(Number.isFinite(opponentScore) ? opponentScore : 0));
  if (score <= opp) {
    return false;
  }
  const halfRounds = halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regulationWinTarget = halfRounds + 1;

  if (opp < halfRounds) {
    return score >= regulationWinTarget;
  }

  const otSegmentIndex = Math.floor((Math.min(score, opp) - halfRounds) / 3);
  const otWinTarget = halfRounds + otSegmentIndex * 3 + 4;
  return score >= otWinTarget;
}

export interface MatchEndWinnerBannerInput {
  mapPhase?: string | null;
  roundPhase?: string | null;
  roundWinTeam?: TeamSide | string | null;
  bombState?: string | null;
  winReason?: string | null;
  leftTeam: {
    side: TeamSide;
    roundScore: number;
    seriesScore?: number;
    meta: {
      name?: string | null;
      shortName?: string | null;
      displayShortName?: string | null;
      primaryColor?: string | null;
      logoBgColor?: string | null;
    };
  };
  rightTeam: {
    side: TeamSide;
    roundScore: number;
    seriesScore?: number;
    meta: {
      name?: string | null;
      shortName?: string | null;
      displayShortName?: string | null;
      primaryColor?: string | null;
      logoBgColor?: string | null;
    };
  };
  halftimeFormat?: HalftimeFormat;
}

export interface MatchEndWinnerBannerResult {
  side: 'left' | 'right' | 'draw';
  isDraw?: boolean;
  roundWinnerSide?: 'left' | 'right' | null;
  winnerBroadcastName: string;
  accentColor: string;
  textColor: '#FFFFFF' | '#000000';
  bannerText: string;
}

/**
 * Detects `map.phase === 'gameover'` or a match-clinching round win (`round.phase === 'over'`)
 * and resolves either a MATCH DRAW banner (on tied map-end scores) or the winning team's
 * broadcast name, accent fill, and automatic high-contrast text color.
 */
export function resolveMatchEndWinnerBanner(
  input: MatchEndWinnerBannerInput,
): MatchEndWinnerBannerResult | null {
  if (input.mapPhase === 'warmup') {
    return null;
  }

  const { leftTeam, rightTeam } = input;
  let winningDisplaySide: 'left' | 'right' | null = null;

  const roundWinSide: TeamSide | null =
    input.roundWinTeam === 'CT' || input.roundWinTeam === 'T'
      ? input.roundWinTeam
      : input.bombState === 'defused' || input.winReason === 'bomb_defused'
      ? 'CT'
      : input.bombState === 'exploded' || input.winReason === 'bomb_exploded'
      ? 'T'
      : null;

  if (input.mapPhase === 'gameover') {
    if (leftTeam.roundScore > rightTeam.roundScore) {
      winningDisplaySide = 'left';
    } else if (rightTeam.roundScore > leftTeam.roundScore) {
      winningDisplaySide = 'right';
    } else if (leftTeam.roundScore > 0) {
      const roundWinnerSide: 'left' | 'right' | null = roundWinSide
        ? leftTeam.side === roundWinSide
          ? 'left'
          : 'right'
        : null;
      return {
        side: 'draw',
        isDraw: true,
        roundWinnerSide,
        winnerBroadcastName: 'DRAW',
        accentColor: '#282828',
        textColor: '#FFFFFF',
        bannerText: 'MATCH DRAW',
      };
    } else if ((leftTeam.seriesScore ?? 0) > (rightTeam.seriesScore ?? 0)) {
      winningDisplaySide = 'left';
    } else if ((rightTeam.seriesScore ?? 0) > (leftTeam.seriesScore ?? 0)) {
      winningDisplaySide = 'right';
    }
  } else if (input.roundPhase === 'over' && roundWinSide) {
    const candidateSide: 'left' | 'right' =
      leftTeam.side === roundWinSide ? 'left' : 'right';
    const winnerScore =
      candidateSide === 'left' ? leftTeam.roundScore : rightTeam.roundScore;
    const loserScore =
      candidateSide === 'left' ? rightTeam.roundScore : leftTeam.roundScore;
    if (
      hasTeamWonCurrentMap(
        winnerScore,
        loserScore,
        input.halftimeFormat ?? 'CS2_MR12',
      )
    ) {
      winningDisplaySide = candidateSide;
    }
  }

  if (!winningDisplaySide) {
    return null;
  }

  const winnerTeam = winningDisplaySide === 'left' ? leftTeam : rightTeam;
  const fallbackColor = winnerTeam.side === 'CT' ? '#0086F8' : '#BF8008';
  const accentColor = normalizeHexColor(
    winnerTeam.meta.primaryColor || winnerTeam.meta.logoBgColor,
    fallbackColor,
  );
  const textColor = resolveHighContrastTextColor(accentColor);
  const winnerBroadcastName = resolveTeamBroadcastName(winnerTeam.meta);

  return {
    side: winningDisplaySide,
    winnerBroadcastName,
    accentColor,
    textColor,
    bannerText: `${winnerBroadcastName} WINS THE MATCH`,
  };
}

export interface ResolvedFixtureSceneSide {
  isTbd: boolean;
  displayName: string;
  shortName: string;
  tileBgColor: string;
  logoUrl: string;
  teamMeta: TeamMetadata | null;
}

export function computeMaxWidthScaleX(naturalWidthPx: number, maxWidthPx = 307): number {
  if (!Number.isFinite(naturalWidthPx) || naturalWidthPx <= 0 || maxWidthPx <= 0) {
    return 1;
  }
  if (naturalWidthPx <= maxWidthPx) {
    return 1;
  }
  return maxWidthPx / naturalWidthPx;
}

export function resolveFixtureSceneTimeLabel(
  row: Pick<FixturesSceneRow, 'scheduledTime' | 'status' | 'scoreA' | 'scoreB'>,
): string {
  if (
    (row.status === 'COMPLETED' || row.status === 'LIVE') &&
    typeof row.scoreA === 'number' &&
    typeof row.scoreB === 'number' &&
    Number.isFinite(row.scoreA) &&
    Number.isFinite(row.scoreB)
  ) {
    return `${row.scoreA}:${row.scoreB}`;
  }
  const raw = (row.scheduledTime ?? '').trim();
  if (!raw) return '--:--';
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(raw)) {
    return formatFixtureTimeHHMM(raw);
  }
  return raw;
}

export function resolveFixtureSceneSideDisplay(params: {
  teamId?: string;
  teamName?: string;
  explicitLogoUrl?: string;
  teamById: Map<string, TeamMetadata>;
  fallbackAccentHex: string;
}): ResolvedFixtureSceneSide {
  const registered = params.teamId ? params.teamById.get(params.teamId) ?? null : null;
  const resolvedName = (registered?.name || params.teamName || '').trim();
  const isTbd = !registered && isTbdTeamSelection(params.teamId, resolvedName);

  if (isTbd) {
    return {
      isTbd: true,
      displayName: TBD_TEAM_DISPLAY_NAME,
      shortName: TBD_TEAM_SHORT_NAME,
      tileBgColor: '#000000',
      logoUrl: '',
      teamMeta: null,
    };
  }

  const displayName = (resolvedName || TBD_TEAM_DISPLAY_NAME).toUpperCase();
  const shortName = (
    registered?.shortName ||
    displayName.slice(0, 3) ||
    TBD_TEAM_SHORT_NAME
  ).toUpperCase();
  const logoUrl = (registered?.logoUrl || params.explicitLogoUrl || '').trim();
  const tileBgColor = registered
    ? resolveTeamLogoBgColor(registered, params.fallbackAccentHex)
    : params.fallbackAccentHex;

  return {
    isTbd: false,
    displayName,
    shortName,
    tileBgColor,
    logoUrl,
    teamMeta:
      registered ??
      ({
        id: params.teamId || displayName,
        name: displayName,
        shortName,
        logoUrl,
        primaryColor: tileBgColor,
        country: '--',
      } satisfies TeamMetadata),
  };
}

export function convertScheduledFixturesToSceneRows(
  fixtures: FixtureItem[],
  teamById: Map<string, TeamMetadata>,
  defaultTimezone = 'BRT',
): FixturesSceneRow[] {
  return [...fixtures]
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .map((fixture) => {
      const teamA = teamById.get(fixture.teamAId);
      const teamB = teamById.get(fixture.teamBId);
      const aIsTbd = !teamA && isTbdTeamSelection(fixture.teamAId, fixture.teamAId);
      const bIsTbd = !teamB && isTbdTeamSelection(fixture.teamBId, fixture.teamBId);
      return {
        id: fixture.id,
        teamAId: fixture.teamAId,
        teamBId: fixture.teamBId,
        teamAName: aIsTbd ? TBD_TEAM_DISPLAY_NAME : teamA?.name || fixture.teamAId,
        teamBName: bIsTbd ? TBD_TEAM_DISPLAY_NAME : teamB?.name || fixture.teamBId,
        ...(teamA?.logoUrl ? { teamALogoUrl: teamA.logoUrl } : {}),
        ...(teamB?.logoUrl ? { teamBLogoUrl: teamB.logoUrl } : {}),
        scheduledTime: formatFixtureTimeHHMM(fixture.scheduledAt),
        timezone: defaultTimezone || 'BRT',
        seriesFormat: fixture.seriesFormat,
        stageLabel: fixture.stageSubtitle || fixture.stageGroup,
        status: fixture.status,
        scoreA: fixture.scoreA,
        scoreB: fixture.scoreB,
      };
    });
}

// ============================================================================
// Batch #26: Broadcast Face-Off Stinger & 16.0s /stinger.mp3 + /GAMEON.mp4 Sync
// ============================================================================

export const FACE_OFF_STINGER_AUDIO_URL = '/stinger.mp3';
export const FACE_OFF_GAMEON_VIDEO_URL = '/GAMEON.mp4';
export const FACE_OFF_GAMEON_TRIGGER_SEC = 16.0;
export const FACE_OFF_STINGER_EXIT_OFFSET_SEC = 2.0;
export const FACE_OFF_STINGER_EXIT_DURATION_MS = 1000;

export function resolveFaceOffRosterSlots(
  players: ReadonlyArray<Pick<HydratedPlayer, 'alias' | 'steamId64'>>,
  limit = 5,
): string[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  return players
    .slice(0, safeLimit)
    .map((p) => (p.alias || p.steamId64 || 'PLAYER').trim().toUpperCase())
    .filter(Boolean);
}

/**
 * Batch #27: Resolve a team's stacked Face-Off roster directly from configured Players metadata
 * so rosters render cleanly offline without a live GSI server, supplementing up to `limit` slots
 * with any extra live hydrated players on that team if needed.
 */
export interface FaceOffRosterEntry {
  alias: string;
  steamId64: string;
  avatarUrl?: string;
}

export function resolveFaceOffTeamRosterEntries(params: {
  teamId?: string;
  configuredPlayers: ReadonlyArray<Pick<PlayerMetadata, 'alias' | 'steamId64' | 'teamId' | 'avatarUrl'>>;
  liveHydratedPlayers: ReadonlyArray<Pick<HydratedPlayer, 'alias' | 'steamId64' | 'teamId' | 'avatarUrl'>>;
  limit?: number;
}): FaceOffRosterEntry[] {
  const safeLimit = Math.max(0, Math.floor(params.limit ?? 5));
  const targetTeamId = (params.teamId ?? '').trim();

  const configuredMatches = targetTeamId
    ? params.configuredPlayers.filter((p) => (p.teamId ?? '').trim() === targetTeamId)
    : [];

  const avatarBySteamId = new Map<string, string>();
  for (const cp of params.configuredPlayers) {
    if (cp.steamId64 && cp.avatarUrl) {
      avatarBySteamId.set(cp.steamId64.trim(), cp.avatarUrl);
    }
  }

  const combined: FaceOffRosterEntry[] = configuredMatches.map((p) => ({
    alias: p.alias,
    steamId64: p.steamId64,
    ...(p.avatarUrl ? { avatarUrl: p.avatarUrl } : {}),
  }));

  const seenSteamIds = new Set(
    configuredMatches.map((p) => (p.steamId64 ?? '').trim()).filter(Boolean),
  );
  const seenAliases = new Set(
    configuredMatches.map((p) => (p.alias || '').trim().toUpperCase()).filter(Boolean),
  );

  for (const livePlayer of params.liveHydratedPlayers) {
    if (combined.length >= safeLimit) break;
    const cleanId = (livePlayer.steamId64 ?? '').trim();
    const cleanAlias = (livePlayer.alias || '').trim().toUpperCase();
    if ((cleanId && seenSteamIds.has(cleanId)) || (cleanAlias && seenAliases.has(cleanAlias))) {
      continue;
    }
    const avatarUrl = livePlayer.avatarUrl || (cleanId ? avatarBySteamId.get(cleanId) : undefined);
    combined.push({
      alias: livePlayer.alias,
      steamId64: livePlayer.steamId64,
      ...(avatarUrl ? { avatarUrl } : {}),
    });
    if (cleanId) seenSteamIds.add(cleanId);
    if (cleanAlias) seenAliases.add(cleanAlias);
  }

  const aliases = resolveFaceOffRosterSlots(combined, safeLimit);
  const entryByAlias = new Map<string, FaceOffRosterEntry>();
  for (const item of combined) {
    const key = (item.alias || '').trim().toUpperCase();
    if (key && !entryByAlias.has(key)) entryByAlias.set(key, item);
  }
  return aliases.map((alias, idx) => {
    const matched = entryByAlias.get(alias.trim().toUpperCase());
    return matched ? { ...matched, alias } : { alias, steamId64: `slot-${idx + 1}` };
  });
}

export function resolveFaceOffTeamPlayers(params: {
  teamId?: string;
  configuredPlayers: ReadonlyArray<Pick<PlayerMetadata, 'alias' | 'steamId64' | 'teamId' | 'avatarUrl'>>;
  liveHydratedPlayers: ReadonlyArray<Pick<HydratedPlayer, 'alias' | 'steamId64' | 'teamId' | 'avatarUrl'>>;
  limit?: number;
}): string[] {
  return resolveFaceOffTeamRosterEntries(params).map((entry) => entry.alias);
}

/**
 * Batch #27: Given the visible filtered roster list and the SteamID64 just updated,
 * return the next player in sequence (or null if adding new or finishing the final row).
 */
export function resolveNextPlayerAfterEdit<T extends { steamId64: string }>(
  filteredPlayers: ReadonlyArray<T>,
  editedSteamId: string | null,
): T | null {
  if (!editedSteamId) return null;
  const currentIdx = filteredPlayers.findIndex((p) => p.steamId64 === editedSteamId);
  if (currentIdx < 0 || currentIdx + 1 >= filteredPlayers.length) {
    return null;
  }
  return filteredPlayers[currentIdx + 1] ?? null;
}

/**
 * Given the visible teams list and the team ID just updated, return the next team
 * in sequence (or null if creating a new team or finishing the final row).
 */
export function resolveNextTeamAfterEdit<T extends { id: string }>(
  teamsList: ReadonlyArray<T>,
  editedTeamId: string | null,
): T | null {
  if (!editedTeamId) return null;
  const currentIdx = teamsList.findIndex((t) => t.id === editedTeamId);
  if (currentIdx < 0 || currentIdx + 1 >= teamsList.length) {
    return null;
  }
  return teamsList[currentIdx + 1] ?? null;
}

export interface FaceOffStingerTimelineState {
  isActive: boolean;
  hasTriggeredGameon: boolean;
  isGameonVisible: boolean;
  hasTriggeredFaceOffExit: boolean;
  faceOffExitStartedAtMs: number | null;
  isFaceOffHidden: boolean;
  gameonTriggeredAtAudioSec: number | null;
}

export interface FaceOffStingerTimelineSample {
  stingerAudioTimeSec: number;
  stingerAudioEnded: boolean;
  stingerAudioError: boolean;
  stingerAudioStalled?: boolean;
  gameonVideoTimeSec: number;
  gameonVideoEnded: boolean;
  gameonVideoError: boolean;
  gameonVideoStalled?: boolean;
  elapsedWallMs: number;
  nowMs: number;
  startOffsetSec?: number;
}

export interface FaceOffStingerTimelineDecision {
  shouldTriggerGameon: boolean;
  shouldTriggerFaceOffExit: boolean;
  shouldHideFaceOffNow: boolean;
  shouldFinishSession: boolean;
  effectiveTimelineSec: number;
  effectiveGameonSec: number;
}

export function createInitialFaceOffTimelineState(): FaceOffStingerTimelineState {
  return {
    isActive: false,
    hasTriggeredGameon: false,
    isGameonVisible: false,
    hasTriggeredFaceOffExit: false,
    faceOffExitStartedAtMs: null,
    isFaceOffHidden: false,
    gameonTriggeredAtAudioSec: null,
  };
}

export function evaluateFaceOffStingerTimelineTick(
  state: FaceOffStingerTimelineState,
  sample: FaceOffStingerTimelineSample,
): FaceOffStingerTimelineDecision {
  if (!state.isActive) {
    return {
      shouldTriggerGameon: false,
      shouldTriggerFaceOffExit: false,
      shouldHideFaceOffNow: false,
      shouldFinishSession: false,
      effectiveTimelineSec: 0,
      effectiveGameonSec: 0,
    };
  }

  const startOffset = Math.max(0, sample.startOffsetSec ?? 0);
  const wallFallbackSec = startOffset + Math.max(0, sample.elapsedWallMs) / 1000;
  const audioCurrent = Math.max(0, Number.isFinite(sample.stingerAudioTimeSec) ? sample.stingerAudioTimeSec : 0);

  const effectiveTimelineSec =
    !sample.stingerAudioError && !sample.stingerAudioStalled
      ? audioCurrent
      : Math.max(audioCurrent, wallFallbackSec);

  const shouldTriggerGameon =
    !state.hasTriggeredGameon &&
    !sample.gameonVideoError &&
    effectiveTimelineSec >= FACE_OFF_GAMEON_TRIGGER_SEC;

  const gameonStartedAtSec =
    state.gameonTriggeredAtAudioSec ??
    (shouldTriggerGameon ? effectiveTimelineSec : FACE_OFF_GAMEON_TRIGGER_SEC);

  const videoCurrent = Math.max(
    0,
    Number.isFinite(sample.gameonVideoTimeSec) ? sample.gameonVideoTimeSec : 0,
  );

  const effectiveGameonSec =
    state.hasTriggeredGameon || shouldTriggerGameon
      ? !sample.gameonVideoError && !sample.gameonVideoStalled
        ? videoCurrent
        : Math.max(videoCurrent, effectiveTimelineSec - gameonStartedAtSec)
      : 0;

  const shouldTriggerFaceOffExit =
    (state.hasTriggeredGameon || shouldTriggerGameon) &&
    !state.hasTriggeredFaceOffExit &&
    effectiveGameonSec >= FACE_OFF_STINGER_EXIT_OFFSET_SEC;

  const exitStartedMs = state.faceOffExitStartedAtMs;
  const shouldHideFaceOffNow =
    !state.isFaceOffHidden &&
    state.hasTriggeredFaceOffExit &&
    exitStartedMs !== null &&
    sample.nowMs - exitStartedMs >= FACE_OFF_STINGER_EXIT_DURATION_MS;

  const faceOffCleared = state.isFaceOffHidden || shouldHideFaceOffNow;
  const videoDone =
    !state.hasTriggeredGameon ||
    sample.gameonVideoEnded ||
    sample.gameonVideoError ||
    !state.isGameonVisible;
  const audioDone = sample.stingerAudioEnded || sample.stingerAudioError;

  const shouldFinishSession = faceOffCleared && videoDone && audioDone;

  return {
    shouldTriggerGameon,
    shouldTriggerFaceOffExit,
    shouldHideFaceOffNow,
    shouldFinishSession,
    effectiveTimelineSec,
    effectiveGameonSec,
  };
}

export interface ActivePauseBugState {
  isActive: boolean;
  mode: 'TECH_PAUSE' | 'TACTICAL_PAUSE' | 'ADMIN_PAUSE' | 'TIMEOUT';
  topLine: string;
  bottomLine: string;
}

const PAUSE_BUG_LABELS: Record<
  ActivePauseBugState['mode'],
  { topLine: string; bottomLine: string }
> = {
  TECH_PAUSE: { topLine: 'TECH', bottomLine: 'PAUSE' },
  TACTICAL_PAUSE: { topLine: 'TACTICAL', bottomLine: 'PAUSE' },
  ADMIN_PAUSE: { topLine: 'ADMIN', bottomLine: 'PAUSE' },
  TIMEOUT: { topLine: 'TACTICAL', bottomLine: 'TIMEOUT' },
};

/**
 * Resolves whether the ESL Rio 2023 bottom-left lower-third pause bug should display
 * and determines its exact two-line uppercase label (`TECH / PAUSE`, `TACTICAL / PAUSE`,
 * `ADMIN / PAUSE`, or `TACTICAL / TIMEOUT`).
 */
export function resolveActivePauseBugState(params: {
  pauseBugMode?: 'OFF' | 'TECH_PAUSE' | 'TACTICAL_PAUSE' | 'ADMIN_PAUSE' | 'TIMEOUT' | null;
  testMatchPausedPreview?: boolean;
  timeoutActive?: boolean;
  timeoutCallingSide?: 'CT' | 'T' | 'PAUSED' | 'ADMIN_PAUSE' | null;
  gsiPhaseCountdownType?: string | null;
  gsiRoundPhase?: string | null;
}): ActivePauseBugState {
  if (
    params.pauseBugMode === 'TECH_PAUSE' ||
    params.pauseBugMode === 'TACTICAL_PAUSE' ||
    params.pauseBugMode === 'ADMIN_PAUSE' ||
    params.pauseBugMode === 'TIMEOUT'
  ) {
    return {
      isActive: true,
      mode: params.pauseBugMode,
      ...PAUSE_BUG_LABELS[params.pauseBugMode],
    };
  }

  const phaseType = (params.gsiPhaseCountdownType ?? '').trim().toLowerCase();
  const roundType = (params.gsiRoundPhase ?? '').trim().toLowerCase();
  const isGsiAdminPaused =
    phaseType === 'admin_pause' ||
    phaseType === 'admin_paused' ||
    roundType === 'admin_pause' ||
    roundType === 'admin_paused';
  const isGsiPaused =
    phaseType === 'paused' ||
    phaseType === 'pause' ||
    roundType === 'paused' ||
    roundType === 'pause';

  if (
    isGsiAdminPaused ||
    (params.timeoutActive && params.timeoutCallingSide === 'ADMIN_PAUSE')
  ) {
    return {
      isActive: true,
      mode: 'ADMIN_PAUSE',
      ...PAUSE_BUG_LABELS.ADMIN_PAUSE,
    };
  }

  if (
    params.testMatchPausedPreview ||
    isGsiPaused ||
    (params.timeoutActive && params.timeoutCallingSide === 'PAUSED')
  ) {
    return {
      isActive: true,
      mode: 'TECH_PAUSE',
      ...PAUSE_BUG_LABELS.TECH_PAUSE,
    };
  }

  return {
    isActive: false,
    mode: 'TECH_PAUSE',
    ...PAUSE_BUG_LABELS.TECH_PAUSE,
  };
}

export interface ScoreboardBombBarAlignment {
  bombSide: 'left' | 'right';
  defuseSide: 'left' | 'right';
  bombOrigin: 'left center' | 'right center';
  defuseOrigin: 'left center' | 'right center';
  bombFillGradient: string;
}

/**
 * Aligns the Top Scoreboard Bomb Countdown Bar directly beneath the active Terrorist (T) side
 * and the Defuse Clock / Progress Bar directly beneath the active Counter-Terrorist (CT) side.
 * Both progress tracks shrink symmetrically inward toward the centered C4 icon beneath the
 * A SITE / B SITE center module, swapping seamlessly on halftime / overtime side swaps.
 */
export function resolveScoreboardBombBarAlignment(
  leftTeamSide: TeamSide,
  rightTeamSide?: TeamSide,
): ScoreboardBombBarAlignment {
  const isTerroristOnLeft = leftTeamSide === 'T' || (leftTeamSide !== 'CT' && rightTeamSide === 'CT');

  if (isTerroristOnLeft) {
    return {
      bombSide: 'left',
      defuseSide: 'right',
      bombOrigin: 'right center',
      defuseOrigin: 'left center',
      bombFillGradient: 'linear-gradient(270deg, #E85D15 0%, #F26518 100%)',
    };
  }

  return {
    bombSide: 'right',
    defuseSide: 'left',
    bombOrigin: 'left center',
    defuseOrigin: 'right center',
    bombFillGradient: 'linear-gradient(90deg, #E85D15 0%, #F26518 100%)',
  };
}

export { normalizePlayerMatchName };

export function getAllPlayerSteamIds(
  player:
    | {
        steamId64?: string;
        additionalSteamId64s?: string[];
        additionalSteamIds?: string[];
      }
    | null
    | undefined,
): string[] {
  if (!player) return [];
  const primary = (player.steamId64 ?? '').trim();
  const mergedAlts = [
    ...(Array.isArray(player.additionalSteamId64s) ? player.additionalSteamId64s : []),
    ...(Array.isArray(player.additionalSteamIds) ? player.additionalSteamIds : []),
  ];
  const normalizedAlts = normalizeAdditionalSteamId64s(mergedAlts, primary);
  return primary ? [primary, ...normalizedAlts] : normalizedAlts;
}

export function playerHasSteamId(
  player:
    | {
        steamId64?: string;
        additionalSteamId64s?: string[];
        additionalSteamIds?: string[];
      }
    | null
    | undefined,
  targetSteamId64?: string | null,
): boolean {
  const cleanTarget = (targetSteamId64 ?? '').trim();
  if (!player || !cleanTarget) return false;
  return getAllPlayerSteamIds(player).includes(cleanTarget);
}

export function findRegisteredPlayerForLive(
  players: ReadonlyArray<PlayerMetadata>,
  steamId64?: string | null,
  name?: string | null,
  preferredTeamId?: string | null,
): PlayerMetadata | undefined {
  if (!players || players.length === 0) return undefined;
  const matchCfg = preferredTeamId
    ? { teamAId: preferredTeamId, teamBId: '', teamASide: 'CT' as TeamSide }
    : undefined;
  const hit = resolveRegisteredPlayerForLive(
    {
      steamId64,
      name,
      teamSide: preferredTeamId ? 'CT' : undefined,
    },
    players,
    matchCfg,
  );
  return hit?.player;
}

export interface HudViewportScaleMetrics {
  scale: number;
  scaledWidthPx: number;
  scaledHeightPx: number;
  isExact1080p: boolean;
  adaptiveStageWidthPx: number;
  adaptiveStageHeightPx: number;
  isAdaptiveViewport: boolean;
}

export type HudComponentAnchorPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface HudComponentAnchorPlacement {
  anchor: HudComponentAnchorPosition;
  top?: number | string;
  bottom?: number | string;
  left?: number | string;
  right?: number | string;
  width: number;
  height: number;
  transformOrigin: string;
  transform?: string;
}

/**
 * Computes responsive scale and stage dimensions so 16:9 broadcast scenes scale uniformly
 * while IN_GAME_HUD spans the real viewport and scales individual edge-anchored components
 * cleanly across 720p, 1080p, 1440p, 4K, 4:3, 16:10, and ultrawide screens.
 */
export function computeHudViewportScale(
  viewportWidth: number,
  viewportHeight: number,
  paddingPx: number = 0,
): HudViewportScaleMetrics {
  if (
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return {
      scale: 1,
      scaledWidthPx: 1920,
      scaledHeightPx: 1080,
      isExact1080p: true,
      adaptiveStageWidthPx: 1920,
      adaptiveStageHeightPx: 1080,
      isAdaptiveViewport: false,
    };
  }

  const safePad = Math.max(0, Number.isFinite(paddingPx) ? paddingPx : 0);
  if (
    safePad === 0 &&
    Math.abs(viewportWidth - 1920) < 0.5 &&
    Math.abs(viewportHeight - 1080) < 0.5
  ) {
    return {
      scale: 1,
      scaledWidthPx: 1920,
      scaledHeightPx: 1080,
      isExact1080p: true,
      adaptiveStageWidthPx: 1920,
      adaptiveStageHeightPx: 1080,
      isAdaptiveViewport: false,
    };
  }

  const availW = Math.max(100, viewportWidth - safePad);
  const availH = Math.max(60, viewportHeight - safePad);
  const scale = Math.max(0.1, Math.min(availW / 1920, availH / 1080));
  const scaledWidthPx = Math.round(1920 * scale);
  const scaledHeightPx = Math.round(1080 * scale);
  const adaptiveStageWidthPx = Math.round(availW);
  const adaptiveStageHeightPx = Math.round(availH);
  const isExact1080p =
    safePad === 0 &&
    Math.abs(scale - 1) < 0.0005 &&
    Math.abs(viewportWidth - 1920) < 0.5 &&
    Math.abs(viewportHeight - 1080) < 0.5;

  return {
    scale,
    scaledWidthPx,
    scaledHeightPx,
    isExact1080p,
    adaptiveStageWidthPx,
    adaptiveStageHeightPx,
    isAdaptiveViewport:
      Math.abs(adaptiveStageWidthPx - scaledWidthPx) > 1 ||
      Math.abs(adaptiveStageHeightPx - scaledHeightPx) > 1,
  };
}

/**
 * Computes edge/corner anchor coordinates and local scale transform for an individual
 * IN_GAME_HUD component inside an adaptive viewport stage (keeping its 1920x1080
 * internal layout coordinates and animations intact).
 */
export function computeHudComponentAnchorPlacement(
  anchor: HudComponentAnchorPosition,
  componentScale: number,
): HudComponentAnchorPlacement {
  const safeScale =
    Number.isFinite(componentScale) && componentScale > 0
      ? Math.max(0.1, componentScale)
      : 1;
  const scaleSuffix = Math.abs(safeScale - 1) < 0.0005 ? '' : `scale(${safeScale})`;

  switch (anchor) {
    case 'top-left':
      return {
        anchor,
        top: 0,
        left: 0,
        width: 1920,
        height: 1080,
        transformOrigin: 'top left',
        transform: scaleSuffix || undefined,
      };
    case 'top-center':
      return {
        anchor,
        top: 0,
        left: '50%',
        width: 1920,
        height: 1080,
        transformOrigin: 'top center',
        transform: scaleSuffix ? `translateX(-50%) ${scaleSuffix}` : 'translateX(-50%)',
      };
    case 'top-right':
      return {
        anchor,
        top: 0,
        right: 0,
        width: 1920,
        height: 1080,
        transformOrigin: 'top right',
        transform: scaleSuffix || undefined,
      };
    case 'bottom-left':
      return {
        anchor,
        bottom: 0,
        left: 0,
        width: 1920,
        height: 1080,
        transformOrigin: 'bottom left',
        transform: scaleSuffix || undefined,
      };
    case 'bottom-center':
      return {
        anchor,
        bottom: 0,
        left: '50%',
        width: 1920,
        height: 1080,
        transformOrigin: 'bottom center',
        transform: scaleSuffix ? `translateX(-50%) ${scaleSuffix}` : 'translateX(-50%)',
      };
    case 'bottom-right':
      return {
        anchor,
        bottom: 0,
        right: 0,
        width: 1920,
        height: 1080,
        transformOrigin: 'bottom right',
        transform: scaleSuffix || undefined,
      };
  }
}

export interface GsiRoundSyncPolicyInput {
  autoSideSwapped: boolean;
  didAutoSeriesOrVetoChange: boolean;
  streakChanged: boolean;
  timeoutChanged: boolean;
  recordedHistoryRound: boolean;
  matchHistoryChanged: boolean;
  mapPhase?: string | null;
}

export interface GsiRoundSyncPolicyResult {
  /** Whether to broadcast the full StageXDatabaseSnapshot over `stagex:sync`. */
  emitAuthoritativeSync: boolean;
  /** Whether to broadcast `stagex:match_history` over Socket.io. */
  emitMatchHistory: boolean;
  /** Whether to flush the lightweight `gsi:payload` immediately (0ms). */
  forceImmediateGsiBroadcast: boolean;
}

/**
 * Decides which Socket.io broadcasts a live CS2 GSI tick requires.
 * Routine round-end win-streak changes are already delivered at 0ms inside `gsi:payload.winStreaks`,
 * so they must NOT trigger full-database `stagex:sync` blasts or no-op `stagex:match_history`
 * broadcasts that cause HUD re-render and feedback-loop stalls on round end / freezetime.
 */
export function resolveGsiRoundSyncPolicy(
  input: GsiRoundSyncPolicyInput,
): GsiRoundSyncPolicyResult {
  const isGameOver = (input.mapPhase ?? '').trim().toLowerCase() === 'gameover';
  const emitAuthoritativeSync = Boolean(
    input.autoSideSwapped || input.didAutoSeriesOrVetoChange,
  );
  const emitMatchHistory = Boolean(
    input.didAutoSeriesOrVetoChange ||
      (input.matchHistoryChanged && (input.recordedHistoryRound || isGameOver)),
  );
  const forceImmediateGsiBroadcast = Boolean(
    emitAuthoritativeSync ||
      emitMatchHistory ||
      input.streakChanged ||
      input.timeoutChanged,
  );
  return {
    emitAuthoritativeSync,
    emitMatchHistory,
    forceImmediateGsiBroadcast,
  };
}

