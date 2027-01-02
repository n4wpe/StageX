import type {
  AnnouncementConfig,
  AudioDirectorConfig,
  AutoDirectorRules,
  BreakTimerState,
  BroadcastScene,
  BuiltInMusicCategoryId,
  CasterCamConfig,
  CasterCamLayout,
  CasterSlot,
  ChampionRosterSlot,
  ChampionsSceneConfig,
  FixtureItem,
  FixturesSceneConfig,
  FixturesSceneRow,
  FixtureStatus,
  ForfeitWinnerSlot,
  HudMode,
  HudTriggerComponentId,
  LiveGsiTelemetry,
  MatchConfig,
  MusicCategoryDefinition,
  MusicCategoryId,
  MusicTrack,
  OverlayFlags,
  PlayerCamConfig,
  PlayerCamTargetMode,
  PlayerMetadata,
  PlayerStatMetricKey,
  SceneSettings,
  SeriesFormat,
  TeamCamConfig,
  TeamCamLayoutMode,
  TeamCamTargetMode,
  TeamMetadata,
  TeamStatMetricKey,
  TournamentBranding,
  TournamentConfig,
  TournamentFormat,
  TournamentMvpSceneConfig,
  VetoStep,
} from '../types/stagex';
import { DEFAULT_CHROMA_KEY_CONFIG } from './chromaKey';
import { DEFAULT_HUD_THEME_CONFIG } from './hudTheme';
import { DEFAULT_HUD_FONTS_CONFIG } from './hudFonts';
import { normalizeLogoColorMode } from './logoColorMode';
import {
  DEFAULT_DYNAMIC_SCENE_COMPOSITION,
  sanitizeDynamicSceneComposition,
} from './sceneComposerEngine';
import {
  DEFAULT_VDO_NINJA_CASTER_ROOM,
  normalizeVdoNinjaCasterEmbedUrl,
  sanitizeVdoNinjaRoomName,
} from './vdoNinja';

export interface MapPoolEntry {
  id: string;
  name: string;
  codename: string;
}

export const UNIVERSAL_MAP_POOL: MapPoolEntry[] = [
  { id: 'de_ancient', name: 'Ancient', codename: 'ancient' },
  { id: 'de_anubis', name: 'Anubis', codename: 'anubis' },
  { id: 'de_cache', name: 'Cache', codename: 'cache' },
  { id: 'de_dust2', name: 'Dust II', codename: 'dust2' },
  { id: 'de_inferno', name: 'Inferno', codename: 'inferno' },
  { id: 'de_mirage', name: 'Mirage', codename: 'mirage' },
  { id: 'de_nuke', name: 'Nuke', codename: 'nuke' },
  { id: 'de_overpass', name: 'Overpass', codename: 'overpass' },
  { id: 'de_train', name: 'Train', codename: 'train' },
  { id: 'de_vertigo', name: 'Vertigo', codename: 'vertigo' },
];

export const DEFAULT_ACTIVE_7_MAPS: string[] = [
  'de_ancient',
  'de_anubis',
  'de_dust2',
  'de_inferno',
  'de_mirage',
  'de_nuke',
  'de_train',
];

export const ACTIVE_DUTY_MAPS = DEFAULT_ACTIVE_7_MAPS;

export const MAP_DISPLAY_NAMES: Record<string, string> = {
  de_ancient: 'Ancient',
  de_anubis: 'Anubis',
  de_cache: 'Cache',
  de_dust2: 'Dust II',
  de_inferno: 'Inferno',
  de_mirage: 'Mirage',
  de_nuke: 'Nuke',
  de_overpass: 'Overpass',
  de_train: 'Train',
  de_vertigo: 'Vertigo',
};

export const TOURNAMENT_FORMAT_LABELS: Record<TournamentFormat, string> = {
  GROUP_PLAYOFFS: 'Group Stage + Playoffs',
  SWISS: 'Swiss System',
  SINGLE_ELIM: 'Single Elimination',
  DOUBLE_ELIM: 'Double Elimination',
};

export const MUSIC_CATEGORIES: Array<{
  id: BuiltInMusicCategoryId;
  label: string;
  shortLabel: string;
  defaultScenes: BroadcastScene[];
}> = [
  {
    id: 'STREAM_WAIT',
    label: 'Stream Wait / Break',
    shortLabel: 'Stream Wait',
    defaultScenes: ['STARTING_SOON', 'HALFTIME_SCORE'],
  },
  {
    id: 'PRE_MATCH_VETO',
    label: 'Pre-Match & Veto',
    shortLabel: 'Pre-Match',
    defaultScenes: [
      'MAP_VETO',
      'MATCHUP_VS',
      'TOURNAMENT_INFO',
      'STANDINGS_BRACKET',
      'PLAYER_STATS',
      'TEAM_STATS',
      'PLAYER_COMPARISON',
      'MAP_COMPARISON',
      'FIXTURES',
      'ANNOUNCEMENT',
    ],
  },
  {
    id: 'MATCH_START',
    label: 'Match Start',
    shortLabel: 'Match Start',
    defaultScenes: ['IN_GAME_HUD'],
  },
  {
    id: 'TACTICAL_TIMEOUT',
    label: 'Tactical Timeout',
    shortLabel: 'Timeout',
    defaultScenes: [],
  },

  {
    id: 'WINNER_CELEBRATION',
    label: 'Winner Celebration',
    shortLabel: 'Winner',
    defaultScenes: ['FINAL_MAP_SCORE', 'SERIES_WINNER', 'CHAMPIONS', 'TOURNAMENT_MVP'],
  },
  {
    id: 'POST_MATCH_RECAP',
    label: 'Post-Match Recap',
    shortLabel: 'Recap',
    defaultScenes: ['POST_MAP', 'POST_MATCH_MVP', 'MATCH_SUMMARY', 'THANKS_FOR_WATCHING'],
  },
];

export const BUILT_IN_MUSIC_CATEGORY_ID_SET: ReadonlySet<string> = new Set(
  MUSIC_CATEGORIES.map((c) => c.id),
);

export function isBuiltInMusicCategoryId(categoryId: MusicCategoryId | string): boolean {
  return BUILT_IN_MUSIC_CATEGORY_ID_SET.has(categoryId);
}

const VALID_SCENE_SET: ReadonlySet<string> = new Set<BroadcastScene>([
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
]);

export const DEFAULT_MUSIC_CATEGORY_DEFINITIONS: MusicCategoryDefinition[] = MUSIC_CATEGORIES.map(
  (c) => ({
    id: c.id,
    label: c.label,
    shortLabel: c.shortLabel,
    scenes: [...c.defaultScenes],
    isBuiltIn: true,
    autoPlayEnabled: true,
  }),
);

export function normalizeMusicCategories(raw: unknown): MusicCategoryDefinition[] {
  const claimedScenes = new Set<BroadcastScene>();
  const rawList = Array.isArray(raw) ? raw : [];
  const byId = new Map<string, MusicCategoryDefinition>();
  const customOrder: string[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<MusicCategoryDefinition>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    if (!id || byId.has(id)) continue;

    const builtInMeta = MUSIC_CATEGORIES.find((m) => m.id === id);
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim()
        : builtInMeta?.label ?? id;
    const shortLabel =
      typeof obj.shortLabel === 'string' && obj.shortLabel.trim()
        ? obj.shortLabel.trim()
        : builtInMeta?.shortLabel ?? label.slice(0, 18);

    const isTimeoutCategory = id === 'TACTICAL_TIMEOUT';
    const rawScenes = isTimeoutCategory ? [] : Array.isArray(obj.scenes) ? obj.scenes : [];
    const uniqueScenes: BroadcastScene[] = [];
    for (const s of rawScenes) {
      if (typeof s !== 'string') continue;
      const trimmed = s.trim().toUpperCase() as BroadcastScene;
      if (!VALID_SCENE_SET.has(trimmed) || claimedScenes.has(trimmed)) continue;
      claimedScenes.add(trimmed);
      uniqueScenes.push(trimmed);
    }

    const def: MusicCategoryDefinition = {
      id,
      label,
      shortLabel,
      scenes: isTimeoutCategory ? [] : uniqueScenes,
      isBuiltIn: Boolean(builtInMeta),
      autoPlayEnabled: obj.autoPlayEnabled !== false,
    };
    byId.set(id, def);
    if (!builtInMeta) {
      customOrder.push(id);
    }
  }

  const result: MusicCategoryDefinition[] = [];
  for (const builtIn of MUSIC_CATEGORIES) {
    const existing = byId.get(builtIn.id);
    if (existing) {
      result.push(existing);
    } else {
      const fallbackScenes: BroadcastScene[] = [];
      for (const s of builtIn.defaultScenes) {
        if (!claimedScenes.has(s)) {
          claimedScenes.add(s);
          fallbackScenes.push(s);
        }
      }
      result.push({
        id: builtIn.id,
        label: builtIn.label,
        shortLabel: builtIn.shortLabel,
        scenes: fallbackScenes,
        isBuiltIn: true,
        autoPlayEnabled: true,
      });
    }
  }

  for (const customId of customOrder) {
    const customDef = byId.get(customId);
    if (customDef) result.push(customDef);
  }

  return result;
}

export function resolveEffectiveMusicCategories(
  audioConfig: Partial<AudioDirectorConfig> | null | undefined,
): MusicCategoryDefinition[] {
  return normalizeMusicCategories(audioConfig?.categories);
}

export const BUILT_IN_TIMEOUT_TRACKS: MusicTrack[] = [
  {
    id: 'builtin-timeout-01',
    category: 'TACTICAL_TIMEOUT',
    title: 'timeout01.mp3',
    fileName: 'timeout01.mp3',
    trackName: 'Timeout Theme 01',
    trackAuthor: 'StageX Broadcast',
    url: '/timeout01.mp3',
  },
  {
    id: 'builtin-timeout-02',
    category: 'TACTICAL_TIMEOUT',
    title: 'timeout02.mp3',
    fileName: 'timeout02.mp3',
    trackName: 'Timeout Theme 02',
    trackAuthor: 'StageX Broadcast',
    url: '/timeout02.mp3',
  },
  {
    id: 'builtin-timeout-03',
    category: 'TACTICAL_TIMEOUT',
    title: 'timeout03.mp3',
    fileName: 'timeout03.mp3',
    trackName: 'Timeout Theme 03',
    trackAuthor: 'StageX Broadcast',
    url: '/timeout03.mp3',
  },
];

const BUILTIN_TIMEOUT_TRACK_PATTERN = /timeout0([123])(?:[-_.\s][^/]*)?(?:\.mp3)?$/i;

export function isBuiltInTimeoutTrack(
  track: Pick<MusicTrack, 'id' | 'url' | 'fileName' | 'title'> | null | undefined,
): boolean {
  if (!track) return false;
  if (typeof track.id === 'string' && track.id.startsWith('builtin-timeout-')) {
    return true;
  }
  for (const candidate of [track.url, track.fileName, track.title]) {
    if (typeof candidate !== 'string') continue;
    const clean = candidate.trim().split(/[?#]/, 1)[0];
    if (BUILTIN_TIMEOUT_TRACK_PATTERN.test(clean)) {
      return true;
    }
  }
  return false;
}

export function isTimeoutMusicTrack(
  track: Pick<MusicTrack, 'id' | 'category' | 'url' | 'fileName' | 'title'> | null | undefined,
): boolean {
  if (!track) return false;
  return track.category === 'TACTICAL_TIMEOUT' || isBuiltInTimeoutTrack(track);
}

export function ensureBuiltInTimeoutTracks(
  audioConfig: AudioDirectorConfig,
): AudioDirectorConfig {
  const rawTracks = Array.isArray(audioConfig.tracks) ? audioConfig.tracks : [];
  // Keep built-in timeout01..03 tracks strictly locked to TACTICAL_TIMEOUT
  const tracks = rawTracks.map((t) =>
    t && isBuiltInTimeoutTrack(t) && t.category !== 'TACTICAL_TIMEOUT'
      ? { ...t, category: 'TACTICAL_TIMEOUT' as MusicCategoryId }
      : t,
  );
  const hasTimeout = tracks.some((t) => t && t.category === 'TACTICAL_TIMEOUT');
  const normalizedCategories = normalizeMusicCategories(audioConfig.categories);
  if (hasTimeout) {
    return {
      ...audioConfig,
      categories: normalizedCategories,
      tracks,
      startRoundPoolInitialized: true,
    };
  }
  const nextTracks = [...tracks, ...BUILT_IN_TIMEOUT_TRACKS.map((t) => ({ ...t }))];
  return {
    ...audioConfig,
    categories: normalizedCategories,
    tracks: nextTracks,
    startRoundPoolInitialized: true,
  };
}

export const ensureBuiltInStartRoundTracks = ensureBuiltInTimeoutTracks;

export const SIGNATURE_WEAPON_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'ak47', label: 'AK-47' },
  { key: 'awp', label: 'AWP' },
  { key: 'm4a1_silencer', label: 'M4A1-S' },
  { key: 'm4a1', label: 'M4A4' },
  { key: 'deagle', label: 'Desert Eagle' },
  { key: 'usp_silencer', label: 'USP-S' },
  { key: 'glock', label: 'Glock-18' },
  { key: 'ssg08', label: 'SSG 08' },
  { key: 'galilar', label: 'Galil AR' },
  { key: 'famas', label: 'FAMAS' },
  { key: 'mp9', label: 'MP9' },
  { key: 'mac10', label: 'MAC-10' },
  { key: 'knife_karambit', label: 'Karambit' },
  { key: 'knife_butterfly', label: 'Butterfly Knife' },
];

export const PLAYOFF_STAGE_OPTIONS = ['Quarterfinal', 'Semifinal', 'Grand Final'] as const;

export const DEFAULT_TEAMS: TeamMetadata[] = [];

export const DEFAULT_PLAYERS: PlayerMetadata[] = [];

export const DEFAULT_FIXTURES: FixtureItem[] = [];

export const TBD_TEAM_ID = 'TBD';
export const TBD_TEAM_DISPLAY_NAME = 'TO BE DECIDED';
export const TBD_TEAM_SHORT_NAME = 'TBD';

export function isTbdTeamSelection(teamId?: string | null, teamName?: string | null): boolean {
  const cleanId = (teamId ?? '').trim().toUpperCase();
  const cleanName = (teamName ?? '').trim().toUpperCase();
  return cleanId === TBD_TEAM_ID || cleanName === 'TBD' || cleanName === TBD_TEAM_DISPLAY_NAME;
}

export const DEFAULT_FIXTURES_SCENE: FixturesSceneConfig = {
  streamSubtitle: 'A STREAM',
  sceneTitle: 'MATCHUPS',
  stageHeading: 'GROUP STAGE',
  defaultTimezone: 'BRT',
  rows: [
    {
      id: 'matchup-elim-1',
      teamAId: TBD_TEAM_ID,
      teamBId: TBD_TEAM_ID,
      teamAName: TBD_TEAM_DISPLAY_NAME,
      teamBName: TBD_TEAM_DISPLAY_NAME,
      scheduledTime: '16:00',
      timezone: 'BRT',
      seriesFormat: 'BO3',
      stageLabel: 'ELIMINATION MATCH 1',
      status: 'SCHEDULED',
    },
    {
      id: 'matchup-elim-2',
      teamAId: TBD_TEAM_ID,
      teamBId: TBD_TEAM_ID,
      teamAName: TBD_TEAM_DISPLAY_NAME,
      teamBName: TBD_TEAM_DISPLAY_NAME,
      scheduledTime: '19:00',
      timezone: 'BRT',
      seriesFormat: 'BO3',
      stageLabel: 'ELIMINATION MATCH 2',
      status: 'SCHEDULED',
    },
  ],
};

function sanitizeFixtureSceneRow(
  raw: unknown,
  fallbackIndex: number,
  defaultTimezone: string,
): FixturesSceneRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const id =
    typeof record.id === 'string' && record.id.trim().length > 0
      ? record.id.trim()
      : `fixture-row-${fallbackIndex + 1}`;
  const teamAId = typeof record.teamAId === 'string' ? record.teamAId : undefined;
  const teamBId = typeof record.teamBId === 'string' ? record.teamBId : undefined;
  const rawTeamAName =
    typeof record.teamAName === 'string'
      ? record.teamAName
      : typeof teamAId === 'string'
      ? teamAId
      : '';
  const rawTeamBName =
    typeof record.teamBName === 'string'
      ? record.teamBName
      : typeof teamBId === 'string'
      ? teamBId
      : '';
  const teamAName =
    isTbdTeamSelection(teamAId, rawTeamAName) && !rawTeamAName.trim()
      ? TBD_TEAM_DISPLAY_NAME
      : isTbdTeamSelection(teamAId, rawTeamAName) && rawTeamAName.trim().toUpperCase() === 'TBD'
      ? TBD_TEAM_DISPLAY_NAME
      : rawTeamAName;
  const teamBName =
    isTbdTeamSelection(teamBId, rawTeamBName) && !rawTeamBName.trim()
      ? TBD_TEAM_DISPLAY_NAME
      : isTbdTeamSelection(teamBId, rawTeamBName) && rawTeamBName.trim().toUpperCase() === 'TBD'
      ? TBD_TEAM_DISPLAY_NAME
      : rawTeamBName;
  const scheduledTime =
    typeof record.scheduledTime === 'string'
      ? record.scheduledTime
      : typeof record.scheduledAt === 'string'
      ? record.scheduledAt
      : '';
  const timezone =
    typeof record.timezone === 'string' && record.timezone.trim().length > 0
      ? record.timezone
      : defaultTimezone;
  const seriesFormat: SeriesFormat | undefined =
    record.seriesFormat === 'BO1' ||
    record.seriesFormat === 'BO2' ||
    record.seriesFormat === 'BO3' ||
    record.seriesFormat === 'BO5'
      ? record.seriesFormat
      : undefined;
  const status: FixtureStatus | undefined =
    record.status === 'SCHEDULED' || record.status === 'LIVE' || record.status === 'COMPLETED'
      ? record.status
      : undefined;
  const stageLabel =
    typeof record.stageLabel === 'string'
      ? record.stageLabel
      : typeof record.stageSubtitle === 'string'
      ? record.stageSubtitle
      : undefined;

  return {
    id,
    ...(teamAId !== undefined ? { teamAId } : {}),
    ...(teamBId !== undefined ? { teamBId } : {}),
    teamAName,
    teamBName,
    ...(typeof record.teamALogoUrl === 'string' ? { teamALogoUrl: record.teamALogoUrl } : {}),
    ...(typeof record.teamBLogoUrl === 'string' ? { teamBLogoUrl: record.teamBLogoUrl } : {}),
    scheduledTime,
    timezone,
    ...(seriesFormat ? { seriesFormat } : {}),
    ...(stageLabel !== undefined ? { stageLabel } : {}),
    ...(status ? { status } : {}),
    ...(typeof record.scoreA === 'number' && Number.isFinite(record.scoreA)
      ? { scoreA: record.scoreA }
      : {}),
    ...(typeof record.scoreB === 'number' && Number.isFinite(record.scoreB)
      ? { scoreB: record.scoreB }
      : {}),
  };
}

export function sanitizeFixturesSceneConfig(
  raw?: Partial<FixturesSceneConfig> | Record<string, unknown> | null,
): FixturesSceneConfig {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const defaultTimezone =
    typeof source.defaultTimezone === 'string' && source.defaultTimezone.trim().length > 0
      ? source.defaultTimezone
      : DEFAULT_FIXTURES_SCENE.defaultTimezone;

  const rawRows = Array.isArray(source.rows)
    ? source.rows
    : Array.isArray(source.fixtures)
    ? source.fixtures
    : null;

  const rows: FixturesSceneRow[] = rawRows
    ? rawRows
        .map((entry, idx) => sanitizeFixtureSceneRow(entry, idx, defaultTimezone))
        .filter((row): row is FixturesSceneRow => row !== null)
    : DEFAULT_FIXTURES_SCENE.rows.map((row) => ({ ...row }));

  return {
    streamSubtitle:
      typeof source.streamSubtitle === 'string'
        ? source.streamSubtitle
        : DEFAULT_FIXTURES_SCENE.streamSubtitle,
    sceneTitle:
      typeof source.sceneTitle === 'string'
        ? source.sceneTitle
        : DEFAULT_FIXTURES_SCENE.sceneTitle,
    stageHeading:
      typeof source.stageHeading === 'string'
        ? source.stageHeading
        : DEFAULT_FIXTURES_SCENE.stageHeading,
    defaultTimezone,
    rows,
  };
}

export const DEFAULT_TOURNAMENT: TournamentConfig = {
  id: '',
  name: '',
  season: '',
  location: '',
  dates: '',
  prizePool: '',
  format: 'GROUP_PLAYOFFS',
  advancementRuleText: '',
  activeMapPool: DEFAULT_ACTIVE_7_MAPS,
  groups: [],
};

export const DEFAULT_VETO_STEPS: VetoStep[] = [];

export const DEFAULT_FORFEIT_LABEL = 'WIN BY DEFAULT';

export const FORFEIT_LABEL_PRESETS: readonly string[] = [
  'WIN BY DEFAULT',
  'FORFEIT',
  'WALKOVER (W/O)',
];

export const MAP_DEFAULT_WIN_LABEL_PRESETS: readonly string[] = [
  'WIN BY DEFAULT',
  'FORFEIT',
  'MAP ADVANTAGE',
];

export function normalizeForfeitWinner(raw: unknown): ForfeitWinnerSlot {
  if (raw === 'teamA' || raw === 'teamB') return raw;
  return null;
}

export function normalizeForfeitLabel(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_FORFEIT_LABEL;
  const trimmed = raw.trim().slice(0, 48);
  return trimmed.length > 0 ? trimmed.toUpperCase() : DEFAULT_FORFEIT_LABEL;
}

export function normalizeMapDefaultWinLabel(raw: unknown): string {
  return normalizeForfeitLabel(raw);
}

export function normalizeVetoSidePick(
  raw: unknown,
  allowKnife = true,
): 'CT' | 'T' | 'KNIFE' | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'CT' || upper === 'T') return upper;
  if (upper === 'KNIFE') return allowKnife ? 'KNIFE' : null;
  return null;
}

export const DEFAULT_ANNOUNCEMENT_CONFIG: AnnouncementConfig = {
  tag: 'OFFICIAL ANNOUNCEMENT',
  headline: 'TOURNAMENT BROADCAST UPDATE',
  body: 'Stand by for the latest schedule update and ruling from the tournament administration desk.',
  footerNote: 'STREAM CONTINUES SHORTLY • FOLLOW @TACAM',
  showMatchupStrip: false,
  matchupTimeLabel: 'UP NEXT',
  updatedAtMs: 0,
};

export interface AnnouncementPresetItem {
  id: string;
  label: string;
  tag: string;
  headline: string;
  body: string;
  footerNote: string;
  showMatchupStrip: boolean;
  matchupTimeLabel: string;
}

export const ANNOUNCEMENT_PRESETS: readonly AnnouncementPresetItem[] = [
  {
    id: 'official',
    label: 'Official Announcement',
    tag: 'OFFICIAL ANNOUNCEMENT',
    headline: 'TOURNAMENT BROADCAST UPDATE',
    body: 'Thank you for tuning in to today’s broadcast. Please stand by for an official update from the tournament administration team.',
    footerNote: 'STREAM CONTINUES SHORTLY • FOLLOW @TACAM',
    showMatchupStrip: false,
    matchupTimeLabel: 'LIVE SOON',
  },
  {
    id: 'schedule',
    label: 'Schedule Update',
    tag: 'SCHEDULE UPDATE',
    headline: 'ADJUSTED MATCH START TIME',
    body: 'Due to extended overtime in the previous series, our upcoming match has been shifted back by 15 minutes. Players are currently warming up on the match server.',
    footerNote: 'UPDATED SCHEDULE • STAY TUNED TO THE BROADCAST',
    showMatchupStrip: true,
    matchupTimeLabel: 'STARTING IN 15 MIN',
  },
  {
    id: 'forfeit',
    label: 'Match Forfeit Ruling',
    tag: 'ADMIN RULING',
    headline: 'MATCH DECIDED BY WALKOVER (W/O)',
    body: 'Following official tournament rules, one team was unable to field an eligible five-player roster before the check-in deadline. The series has been awarded by default.',
    footerNote: 'OFFICIAL TOURNAMENT ADMINISTRATION RULING',
    showMatchupStrip: true,
    matchupTimeLabel: 'WIN BY DEFAULT',
  },
  {
    id: 'tech-pause',
    label: 'Technical Pause',
    tag: 'TECHNICAL PAUSE',
    headline: 'SERVER & HARDWARE CHECK IN PROGRESS',
    body: 'Play has been temporarily paused while match administrators resolve a player hardware and server connectivity issue. Action will resume immediately once all ten players confirm ready.',
    footerNote: 'WE APOLOGIZE FOR THE DELAY • RESUMING SHORTLY',
    showMatchupStrip: true,
    matchupTimeLabel: 'MATCH PAUSED',
  },
  {
    id: 'up-next',
    label: 'Up Next',
    tag: 'UP NEXT',
    headline: 'FEATURED SERIES COMING UP LIVE',
    body: 'Both teams have locked in their rosters and are entering the veto phase. Stay with us for live map selection and full tactical coverage.',
    footerNote: 'BROADCAST CONTINUES SHORTLY • FOLLOW @TACAM',
    showMatchupStrip: true,
    matchupTimeLabel: 'UP NEXT',
  },
];

export function sanitizeAnnouncementConfig(raw?: Partial<AnnouncementConfig> | null): AnnouncementConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const cleanTag =
    typeof src.tag === 'string' ? src.tag.trim().toUpperCase().slice(0, 64) : '';
  return {
    tag: cleanTag || DEFAULT_ANNOUNCEMENT_CONFIG.tag,
    headline:
      typeof src.headline === 'string'
        ? src.headline.trim().slice(0, 140)
        : DEFAULT_ANNOUNCEMENT_CONFIG.headline,
    body:
      typeof src.body === 'string'
        ? src.body.slice(0, 900)
        : DEFAULT_ANNOUNCEMENT_CONFIG.body,
    footerNote:
      typeof src.footerNote === 'string'
        ? src.footerNote.trim().slice(0, 180)
        : DEFAULT_ANNOUNCEMENT_CONFIG.footerNote,
    showMatchupStrip:
      typeof src.showMatchupStrip === 'boolean'
        ? src.showMatchupStrip
        : DEFAULT_ANNOUNCEMENT_CONFIG.showMatchupStrip,
    matchupTimeLabel:
      typeof src.matchupTimeLabel === 'string'
        ? src.matchupTimeLabel.trim().slice(0, 48)
        : DEFAULT_ANNOUNCEMENT_CONFIG.matchupTimeLabel,
    updatedAtMs:
      typeof src.updatedAtMs === 'number' && Number.isFinite(src.updatedAtMs)
        ? src.updatedAtMs
        : 0,
  };
}

export function createEmptyChampionRoster(): ChampionRosterSlot[] {
  return Array.from({ length: 5 }, (_, idx) => ({
    id: `champ-slot-${idx + 1}`,
    playerId: '',
    alias: `PLAYER ${idx + 1}`,
    avatarUrl: '',
  }));
}

export const DEFAULT_CHAMPIONS_CONFIG: ChampionsSceneConfig = {
  teamId: '',
  teamNameOverride: '',
  runnerUpTeamId: '',
  showSeriesScore: true,
  seriesScoreLabel: '2–0',
  roster: createEmptyChampionRoster(),
  updatedAtMs: 0,
};

export function sanitizeChampionsConfig(
  raw?: Partial<ChampionsSceneConfig> | null,
): ChampionsSceneConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawRoster = Array.isArray(src.roster) ? src.roster : [];
  const roster: ChampionRosterSlot[] = Array.from({ length: 5 }, (_, idx) => {
    const entry = rawRoster[idx];
    const cleanId =
      entry && typeof entry.id === 'string' && entry.id.trim().length > 0
        ? entry.id.trim()
        : `champ-slot-${idx + 1}`;
    const cleanPlayerId =
      entry && typeof entry.playerId === 'string' ? entry.playerId.trim().slice(0, 64) : '';
    const cleanAlias =
      entry && typeof entry.alias === 'string' && entry.alias.trim().length > 0
        ? entry.alias.trim().slice(0, 36)
        : `PLAYER ${idx + 1}`;
    const cleanAvatar =
      entry && typeof entry.avatarUrl === 'string' ? entry.avatarUrl.trim() : '';
    return {
      id: cleanId,
      playerId: cleanPlayerId,
      alias: cleanAlias,
      avatarUrl: cleanAvatar,
    };
  });

  return {
    teamId: typeof src.teamId === 'string' ? src.teamId.trim().slice(0, 64) : '',
    teamNameOverride:
      typeof src.teamNameOverride === 'string'
        ? src.teamNameOverride.trim().slice(0, 64)
        : '',
    runnerUpTeamId:
      typeof src.runnerUpTeamId === 'string' ? src.runnerUpTeamId.trim().slice(0, 64) : '',
    showSeriesScore:
      typeof src.showSeriesScore === 'boolean'
        ? src.showSeriesScore
        : DEFAULT_CHAMPIONS_CONFIG.showSeriesScore,
    seriesScoreLabel:
      typeof src.seriesScoreLabel === 'string' && src.seriesScoreLabel.trim().length > 0
        ? src.seriesScoreLabel.trim().slice(0, 24)
        : DEFAULT_CHAMPIONS_CONFIG.seriesScoreLabel,
    roster,
    updatedAtMs:
      typeof src.updatedAtMs === 'number' && Number.isFinite(src.updatedAtMs)
        ? src.updatedAtMs
        : 0,
  };
}

export const DEFAULT_TOURNAMENT_MVP_CONFIG: TournamentMvpSceneConfig = {
  playerId: '',
  teamId: '',
  alias: 'MVP PLAYER',
  teamName: 'CHAMPION TEAM',
  portraitUrl: '',
  rating2: '1.34',
  adr: '89.4',
  kdRatio: '1.42',
  kills: '214',
  hsPct: '54%',
  mapsPlayed: '9',
  updatedAtMs: 0,
};

export function sanitizeTournamentMvpConfig(
  raw?: Partial<TournamentMvpSceneConfig> | null,
): TournamentMvpSceneConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const cleanField = (val: unknown, fallback: string, maxLen = 24): string =>
    typeof val === 'string' && val.trim().length > 0 ? val.trim().slice(0, maxLen) : fallback;

  return {
    playerId: typeof src.playerId === 'string' ? src.playerId.trim().slice(0, 64) : '',
    teamId: typeof src.teamId === 'string' ? src.teamId.trim().slice(0, 64) : '',
    alias: cleanField(src.alias, DEFAULT_TOURNAMENT_MVP_CONFIG.alias, 36),
    teamName: cleanField(src.teamName, DEFAULT_TOURNAMENT_MVP_CONFIG.teamName, 64),
    portraitUrl: typeof src.portraitUrl === 'string' ? src.portraitUrl.trim() : '',
    rating2: cleanField(src.rating2, DEFAULT_TOURNAMENT_MVP_CONFIG.rating2, 16),
    adr: cleanField(src.adr, DEFAULT_TOURNAMENT_MVP_CONFIG.adr, 16),
    kdRatio: cleanField(src.kdRatio, DEFAULT_TOURNAMENT_MVP_CONFIG.kdRatio, 16),
    kills: cleanField(src.kills, DEFAULT_TOURNAMENT_MVP_CONFIG.kills, 16),
    hsPct: cleanField(src.hsPct, DEFAULT_TOURNAMENT_MVP_CONFIG.hsPct, 16),
    mapsPlayed: cleanField(src.mapsPlayed, DEFAULT_TOURNAMENT_MVP_CONFIG.mapsPlayed, 16),
    updatedAtMs:
      typeof src.updatedAtMs === 'number' && Number.isFinite(src.updatedAtMs)
        ? src.updatedAtMs
        : 0,
  };
}

export function createDefaultCasterSlots(): CasterSlot[] {
  return [
    {
      id: 'caster-1',
      name: 'CASTER 1',
      role: 'Play-by-Play',
      handle: '',
      countryCode: '',
      vdoNinjaUrl: '',
      audioEnabled: true,
      volume: 100,
      enabled: true,
    },
    {
      id: 'caster-2',
      name: 'CASTER 2',
      role: 'Color Caster',
      handle: '',
      countryCode: '',
      vdoNinjaUrl: '',
      audioEnabled: true,
      volume: 100,
      enabled: true,
    },
  ];
}

export const DEFAULT_CASTER_CAM_CONFIG: CasterCamConfig = {
  roomName: DEFAULT_VDO_NINJA_CASTER_ROOM,
  layout: 'DUO',
  deskTitle: '',
  deskSubtitle: '',
  showMatchBar: true,
  showLowerThirds: true,
  keepAudioAliveOffScene: true,
  casters: createDefaultCasterSlots(),
  updatedAtMs: 0,
};

export function sanitizeCasterCamConfig(
  raw?: Partial<CasterCamConfig> | null,
): CasterCamConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const roomName = sanitizeVdoNinjaRoomName(src.roomName || DEFAULT_VDO_NINJA_CASTER_ROOM);
  const layout: CasterCamLayout =
    src.layout === 'SOLO' || src.layout === 'TRIO' || src.layout === 'DUO'
      ? src.layout
      : DEFAULT_CASTER_CAM_CONFIG.layout;

  const rawCasters = Array.isArray(src.casters) ? src.casters : null;
  const seenIds = new Set<string>();
  const sanitizedCasters: CasterSlot[] = [];

  if (rawCasters && rawCasters.length > 0) {
    for (let i = 0; i < Math.min(4, rawCasters.length); i += 1) {
      const entry = rawCasters[i];
      if (!entry || typeof entry !== 'object') continue;
      const rawId = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim().slice(0, 40) : `caster-${i + 1}`;
      const id = seenIds.has(rawId) ? `caster-${i + 1}-${sanitizedCasters.length + 1}` : rawId;
      seenIds.add(id);

      const rawName = typeof entry.name === 'string' ? entry.name.trim().slice(0, 40) : '';
      const rawRole = typeof entry.role === 'string' ? entry.role.trim().slice(0, 36) : '';
      const rawHandle = typeof entry.handle === 'string' ? entry.handle.trim().slice(0, 36) : '';
      const rawCountry =
        typeof entry.countryCode === 'string'
          ? entry.countryCode.trim().replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 2)
          : '';
      const audioEnabled = entry.audioEnabled !== false;
      const volume =
        typeof entry.volume === 'number' && Number.isFinite(entry.volume)
          ? Math.max(0, Math.min(100, Math.round(entry.volume)))
          : 100;
      const rawUrl = typeof entry.vdoNinjaUrl === 'string' ? entry.vdoNinjaUrl.trim() : '';
      const vdoNinjaUrl = rawUrl
        ? normalizeVdoNinjaCasterEmbedUrl(rawUrl, {
            defaultRoom: roomName,
            audioEnabled,
            volume,
          })
        : '';

      sanitizedCasters.push({
        id,
        name: rawName || `CASTER ${sanitizedCasters.length + 1}`,
        role: rawRole,
        handle: rawHandle,
        countryCode: rawCountry,
        vdoNinjaUrl,
        audioEnabled,
        volume,
        enabled: entry.enabled !== false,
      });
    }
  }

  return {
    roomName,
    layout,
    deskTitle: typeof src.deskTitle === 'string' ? src.deskTitle.trim().slice(0, 48) : '',
    deskSubtitle: typeof src.deskSubtitle === 'string' ? src.deskSubtitle.trim().slice(0, 40) : '',
    showMatchBar: src.showMatchBar !== false,
    showLowerThirds: src.showLowerThirds !== false,
    keepAudioAliveOffScene: src.keepAudioAliveOffScene !== false,
    casters: sanitizedCasters.length > 0 ? sanitizedCasters : createDefaultCasterSlots(),
    updatedAtMs:
      typeof src.updatedAtMs === 'number' && Number.isFinite(src.updatedAtMs)
        ? src.updatedAtMs
        : 0,
  };
}

export const DEFAULT_TEAM_CAM_CONFIG: TeamCamConfig = {
  targetMode: 'TEAM_A',
  customTeamId: '',
  layout: 'PYRAMID_3_2',
  titleOverride: '',
  subtitleOverride: '',
  showNames: true,
  showStats: true,
  showTeamHeader: true,
  showMatchBar: true,
  transparentBackground: false,
  updatedAtMs: 0,
};

export function sanitizeTeamCamConfig(
  raw?: Partial<TeamCamConfig> | null,
): TeamCamConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const targetMode: TeamCamTargetMode =
    src.targetMode === 'TEAM_A' ||
    src.targetMode === 'TEAM_B' ||
    src.targetMode === 'AUTO_WINNER' ||
    src.targetMode === 'CUSTOM'
      ? src.targetMode
      : DEFAULT_TEAM_CAM_CONFIG.targetMode;
  const layout: TeamCamLayoutMode =
    src.layout === 'ROW_5' || src.layout === 'PYRAMID_3_2'
      ? src.layout
      : DEFAULT_TEAM_CAM_CONFIG.layout;
  return {
    targetMode,
    customTeamId: typeof src.customTeamId === 'string' ? src.customTeamId.trim().slice(0, 64) : '',
    layout,
    titleOverride: typeof src.titleOverride === 'string' ? src.titleOverride.trim().slice(0, 48) : '',
    subtitleOverride:
      typeof src.subtitleOverride === 'string' ? src.subtitleOverride.trim().slice(0, 40) : '',
    showNames: src.showNames !== false,
    showStats: src.showStats !== false,
    showTeamHeader: src.showTeamHeader !== false,
    showMatchBar: src.showMatchBar !== false,
    transparentBackground: Boolean(src.transparentBackground),
    updatedAtMs:
      typeof src.updatedAtMs === 'number' && Number.isFinite(src.updatedAtMs)
        ? src.updatedAtMs
        : 0,
  };
}

export const DEFAULT_PLAYER_CAM_CONFIG: PlayerCamConfig = {
  targetMode: 'FOLLOW_OBSERVED',
  steamId64: '',
  titleOverride: '',
  subtitleOverride: '',
  showStats: true,
  showMatchBar: true,
  enableAudio: false,
  volume: 100,
  transparentBackground: false,
  updatedAtMs: 0,
};

export function sanitizePlayerCamConfig(
  raw?: Partial<PlayerCamConfig> | null,
): PlayerCamConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const targetMode: PlayerCamTargetMode =
    src.targetMode === 'SELECTED' || src.targetMode === 'FOLLOW_OBSERVED'
      ? src.targetMode
      : DEFAULT_PLAYER_CAM_CONFIG.targetMode;
  const volume =
    typeof src.volume === 'number' && Number.isFinite(src.volume)
      ? Math.max(0, Math.min(100, Math.round(src.volume)))
      : 100;
  return {
    targetMode,
    steamId64: typeof src.steamId64 === 'string' ? src.steamId64.trim().slice(0, 64) : '',
    titleOverride: typeof src.titleOverride === 'string' ? src.titleOverride.trim().slice(0, 48) : '',
    subtitleOverride:
      typeof src.subtitleOverride === 'string' ? src.subtitleOverride.trim().slice(0, 40) : '',
    showStats: src.showStats !== false,
    showMatchBar: src.showMatchBar !== false,
    enableAudio: Boolean(src.enableAudio),
    volume,
    transparentBackground: Boolean(src.transparentBackground),
    updatedAtMs:
      typeof src.updatedAtMs === 'number' && Number.isFinite(src.updatedAtMs)
        ? src.updatedAtMs
        : 0,
  };
}

export function sanitizeCoachSteamIds(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    const clean = typeof entry === 'string' ? entry.trim() : '';
    if (!clean || clean.length > 64 || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function toggleCoachSteamId(
  current: readonly string[] | undefined,
  steamId64: string,
): string[] {
  const cleanId = typeof steamId64 === 'string' ? steamId64.trim() : '';
  const sanitized = sanitizeCoachSteamIds(current);
  if (!cleanId) return sanitized;
  if (sanitized.includes(cleanId)) {
    return sanitized.filter((id) => id !== cleanId);
  }
  return [...sanitized, cleanId];
}

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  teamAId: '',
  teamBId: '',
  teamASide: 'CT',
  hudTeamOrder: 'TEAM_A_LEFT',
  seriesFormat: 'BO3',
  teamASeriesScore: 0,
  teamBSeriesScore: 0,
  teamAWinStreak: 0,
  teamBWinStreak: 0,
  currentMapName: 'de_mirage',
  vetoSteps: DEFAULT_VETO_STEPS,
  manualSlotMap: {},
  coachSteamIds: [],
  deciderUsesKnife: false,
  forfeitWinner: null,
  forfeitLabel: DEFAULT_FORFEIT_LABEL,
};

export const DEFAULT_OVERLAY_FLAGS: OverlayFlags = {
  showRadar: true,
  showScoreboard: true,
  showPlayerCards: true,
  showFocusedPlayer: true,
  showTopRightPanel: true,
  showKillfeed: true,
  showKillfeedTeamTags: true,
  showOverlayDemoSpeed: true,
  showOverlayObsCompanion: true,
  broadcastEdition: 'WORLD',
  sidebarStyle: 'STANDARD',
  minimapMode: 'CUSTOM',
  radarAutoZoom: false,
  radarAutoZoomMax: 1.85,
  playerAvatarFallback: 'SILHOUETTE',
  focusedPlaceholderFallback: 'SILHOUETTE',
  mapsPanelLogoMode: 'ORIGINAL',
  scoreboardNoTagMode: false,
  auto1v1Mode: true,
  showVetoBar: true,
  showRoundHistory: false,
  testRoundHistoryMode: 'AUTO',
  testFreezetimePanel: 'AUTO',
  showLowerThird: false,
  lowerThirdHeadline: '',
  lowerThirdSubtext: '',
  testMatchWinBannerNonce: 0,
  testMatchWinClearNonce: 0,
  testRoundWinPreview: null,
  testMatchPausedPreview: false,
  testPlantingPreview: false,
  testDefusingPreview: false,
  testDefusingHasKitPreview: false,
  testMatchPointPreview: null,
  testMatchPointSidePreview: 'left',
  testPlayersAlivePreview: null,
  pauseBugMode: 'OFF',
  vetoReplayNonce: 0,
  hudTriggerNonce: 0,
  hudTriggerTarget: 'ALL',
};

export const PLAYERS_ALIVE_TEST_SEQUENCE: ReadonlyArray<{ left: number; right: number }> = [
  { left: 4, right: 5 },
  { left: 3, right: 4 },
  { left: 1, right: 3 },
  { left: 1, right: 1 },
  { left: 5, right: 5 },
];

export function getNextPlayersAliveTestPreview(
  current?: { left: number; right: number } | null,
): { left: number; right: number } {
  if (!current) return PLAYERS_ALIVE_TEST_SEQUENCE[0];
  const idx = PLAYERS_ALIVE_TEST_SEQUENCE.findIndex(
    (s) => s.left === current.left && s.right === current.right,
  );
  if (idx < 0) return PLAYERS_ALIVE_TEST_SEQUENCE[0];
  return PLAYERS_ALIVE_TEST_SEQUENCE[(idx + 1) % PLAYERS_ALIVE_TEST_SEQUENCE.length];
}

const VALID_HUD_TRIGGER_TARGETS = new Set<HudTriggerComponentId>([
  'ALL',
  'SCOREBOARD',
  'PLAYER_CARDS',
  'FOCUSED_PLAYER',
  'RADAR',
  'TOP_RIGHT',
  'KILLFEED',
  'LOWER_THIRD',
]);

export function sanitizeOverlayFlags(raw?: Partial<OverlayFlags> | null): OverlayFlags {
  const validPauseBugMode =
    raw?.pauseBugMode === 'TECH_PAUSE' ||
    raw?.pauseBugMode === 'TACTICAL_PAUSE' ||
    raw?.pauseBugMode === 'ADMIN_PAUSE' ||
    raw?.pauseBugMode === 'TIMEOUT'
      ? raw.pauseBugMode
      : 'OFF';
  const validTriggerTarget: HudTriggerComponentId =
    typeof raw?.hudTriggerTarget === 'string' &&
    VALID_HUD_TRIGGER_TARGETS.has(raw.hudTriggerTarget as HudTriggerComponentId)
      ? (raw.hudTriggerTarget as HudTriggerComponentId)
      : 'ALL';
  const rawAliveTest = raw?.testPlayersAlivePreview;
  const sanitizedAliveTest =
    rawAliveTest &&
    typeof rawAliveTest === 'object' &&
    typeof rawAliveTest.left === 'number' &&
    typeof rawAliveTest.right === 'number' &&
    Number.isFinite(rawAliveTest.left) &&
    Number.isFinite(rawAliveTest.right)
      ? {
          left: Math.max(0, Math.min(5, Math.floor(rawAliveTest.left))),
          right: Math.max(0, Math.min(5, Math.floor(rawAliveTest.right))),
        }
      : null;
  return {
    showRadar: raw?.showRadar ?? DEFAULT_OVERLAY_FLAGS.showRadar,
    showScoreboard: raw?.showScoreboard ?? true,
    showPlayerCards: raw?.showPlayerCards ?? true,
    showFocusedPlayer: raw?.showFocusedPlayer ?? true,
    showTopRightPanel: raw?.showTopRightPanel ?? true,
    showKillfeed: raw?.showKillfeed ?? true,
    showKillfeedTeamTags: raw?.showKillfeedTeamTags ?? true,
    showOverlayDemoSpeed: raw?.showOverlayDemoSpeed ?? true,
    showOverlayObsCompanion: raw?.showOverlayObsCompanion ?? true,
    broadcastEdition: raw?.broadcastEdition === 'CHINA' ? 'CHINA' : 'WORLD',
    sidebarStyle: raw?.sidebarStyle === 'COMPACT' ? 'COMPACT' : 'STANDARD',
    minimapMode: raw?.minimapMode === 'CUTOUT' ? 'CUTOUT' : 'CUSTOM',
    radarAutoZoom: Boolean(raw?.radarAutoZoom),
    radarAutoZoomMax:
      typeof raw?.radarAutoZoomMax === 'number' && Number.isFinite(raw.radarAutoZoomMax)
        ? Math.max(1.2, Math.min(2.4, Number(raw.radarAutoZoomMax.toFixed(2))))
        : 1.85,
    playerAvatarFallback:
      raw?.playerAvatarFallback === 'TEAM_LOGO' ? 'TEAM_LOGO' : 'SILHOUETTE',
    focusedPlaceholderFallback:
      raw?.focusedPlaceholderFallback === 'TRANSPARENT'
        ? 'TRANSPARENT'
        : raw?.focusedPlaceholderFallback === 'TEAM_LOGO'
        ? 'TEAM_LOGO'
        : 'SILHOUETTE',
    mapsPanelLogoMode: normalizeLogoColorMode(raw?.mapsPanelLogoMode),
    scoreboardNoTagMode: Boolean(raw?.scoreboardNoTagMode),
    auto1v1Mode: raw?.auto1v1Mode ?? true,
    showVetoBar: raw?.showVetoBar ?? DEFAULT_OVERLAY_FLAGS.showVetoBar,
    showRoundHistory: Boolean(raw?.showRoundHistory),
    testRoundHistoryMode:
      raw?.testRoundHistoryMode === 'MR12' ||
      raw?.testRoundHistoryMode === 'MR15' ||
      raw?.testRoundHistoryMode === 'OT'
        ? raw.testRoundHistoryMode
        : 'AUTO',
    testFreezetimePanel:
      raw?.testFreezetimePanel === 'ROUND_HISTORY' ||
      raw?.testFreezetimePanel === 'OPENER_EFFICIENCY' ||
      raw?.testFreezetimePanel === 'ECONOMY_TREND' ||
      raw?.testFreezetimePanel === 'MULTI_CLUTCH' ||
      raw?.testFreezetimePanel === 'TOP_FRAGGERS_H2H' ||
      raw?.testFreezetimePanel === 'TEAM_UTILS_IMPACT'
        ? raw.testFreezetimePanel
        : 'AUTO',
    showLowerThird: raw?.showLowerThird ?? DEFAULT_OVERLAY_FLAGS.showLowerThird,
    lowerThirdHeadline:
      typeof raw?.lowerThirdHeadline === 'string'
        ? raw.lowerThirdHeadline
        : DEFAULT_OVERLAY_FLAGS.lowerThirdHeadline,
    lowerThirdSubtext:
      typeof raw?.lowerThirdSubtext === 'string'
        ? raw.lowerThirdSubtext
        : DEFAULT_OVERLAY_FLAGS.lowerThirdSubtext,
    testMatchWinBannerNonce:
      typeof raw?.testMatchWinBannerNonce === 'number' &&
      Number.isFinite(raw.testMatchWinBannerNonce) &&
      raw.testMatchWinBannerNonce >= 0
        ? Math.floor(raw.testMatchWinBannerNonce)
        : 0,
    testMatchWinClearNonce:
      typeof raw?.testMatchWinClearNonce === 'number' &&
      Number.isFinite(raw.testMatchWinClearNonce) &&
      raw.testMatchWinClearNonce >= 0
        ? Math.floor(raw.testMatchWinClearNonce)
        : 0,
    testRoundWinPreview:
      raw?.testRoundWinPreview === 'left' || raw?.testRoundWinPreview === 'right'
        ? raw.testRoundWinPreview
        : null,
    testMatchPausedPreview: Boolean(raw?.testMatchPausedPreview),
    testPlantingPreview: Boolean(raw?.testPlantingPreview),
    testDefusingPreview: Boolean(raw?.testDefusingPreview),
    testDefusingHasKitPreview: Boolean(raw?.testDefusingHasKitPreview),
    testMatchPointPreview:
      raw?.testMatchPointPreview === 'MAP' ||
      raw?.testMatchPointPreview === 'MATCH' ||
      raw?.testMatchPointPreview === 'SERIES' ||
      raw?.testMatchPointPreview === 'CHAMPIONSHIP'
        ? raw.testMatchPointPreview
        : null,
    testMatchPointSidePreview:
      raw?.testMatchPointSidePreview === 'right' ? 'right' : 'left',
    testPlayersAlivePreview: sanitizedAliveTest,
    pauseBugMode: validPauseBugMode,
    vetoReplayNonce:
      typeof raw?.vetoReplayNonce === 'number' &&
      Number.isFinite(raw.vetoReplayNonce) &&
      raw.vetoReplayNonce >= 0
        ? Math.floor(raw.vetoReplayNonce)
        : 0,
    hudTriggerNonce:
      typeof raw?.hudTriggerNonce === 'number' &&
      Number.isFinite(raw.hudTriggerNonce) &&
      raw.hudTriggerNonce >= 0
        ? Math.floor(raw.hudTriggerNonce)
        : 0,
    hudTriggerTarget: validTriggerTarget,
    ...(typeof raw?.hudLanguage === 'string' && raw.hudLanguage.trim()
      ? { hudLanguage: raw.hudLanguage.trim().toLowerCase() as OverlayFlags['hudLanguage'] }
      : {}),
  };
}

export const DEFAULT_ON_FIRE_YOUTUBE_URL = 'https://www.youtube.com/watch?v=Q7qRh-PE3AM';
export const DEFAULT_ON_FIRE_VIDEO_URL = '/firevfx.mp4';
export const DEFAULT_ON_FIRE_VIDEO_FILENAME = 'firevfx.mp4';
export const DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG = {
  enabled: true,
  keyColor: '#00A900',
  similarity: 38,
  smoothness: 14,
  spillReduction: 75,
} as const;

export function resolveOnFireChromaKeyWithBuiltinUpgrade(
  raw?: Partial<import('../types/stagex').ChromaKeyConfig> | null,
  videoUrl?: string,
) {
  if (!raw) {
    return { ...DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG };
  }
  const normalizedKey = (raw.keyColor ?? '').trim().toUpperCase();
  const isUntouchedPreviousDefault =
    normalizedKey === '#00FF00' &&
    raw.similarity === 38 &&
    raw.smoothness === 12 &&
    (raw.spillReduction ?? 65) === 65 &&
    raw.enabled !== false;
  if (isUntouchedPreviousDefault && (!videoUrl || videoUrl === DEFAULT_ON_FIRE_VIDEO_URL)) {
    return { ...DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG };
  }
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG.enabled,
    keyColor: normalizedKey && /^#[0-9A-F]{6}$/.test(normalizedKey)
      ? normalizedKey
      : DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG.keyColor,
    similarity: typeof raw.similarity === 'number' && Number.isFinite(raw.similarity)
      ? Math.max(0, Math.min(100, Math.round(raw.similarity)))
      : DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG.similarity,
    smoothness: typeof raw.smoothness === 'number' && Number.isFinite(raw.smoothness)
      ? Math.max(0, Math.min(100, Math.round(raw.smoothness)))
      : DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG.smoothness,
    spillReduction: typeof raw.spillReduction === 'number' && Number.isFinite(raw.spillReduction)
      ? Math.max(0, Math.min(100, Math.round(raw.spillReduction)))
      : DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG.spillReduction,
  };
}

export const LEGACY_DEFAULT_MASTER_HUD_BG_URL = '/stained-glass-bg.jpg';

export function resolveMasterHudBgUrlWithDefaultMigration(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed || trimmed === LEGACY_DEFAULT_MASTER_HUD_BG_URL || trimmed === '/scenebg.png') {
    return '';
  }
  return trimmed;
}

export const DEFAULT_BRANDING: TournamentBranding = {
  tournamentTitle: '',
  stageSubtitle: '',
  keyArtUrl: '',
  masterHudBgUrl: '',
  verticalRailSceneBgUrl: '/stained-glass-bg.jpg',
  trophyIconUrl: '',
  trophyIconColorMode: 'ORIGINAL',
  organizerLogoUrl: '',
  organizerLogoColorMode: 'ORIGINAL',
  tourneyPanelSeasonLabel: '',
  tourneyPanelTournamentLabel: '',
  sponsorName: '',
  sponsorLogoUrl: '',
  sponsorLogos: [],
  sponsorRotationIntervalMs: 10000,
  brollCredit: '',
  brollVideoUrl: '',
  brollFileName: '',
  brollPlaylist: [],
  brollActiveIndex: 0,
  brollActiveVideoId: null,
  brollTransparentCutout: true,
  brollIsPlaying: true,
  brollVolume: 1.0,
  brollLoop: true,
  brollLoopMode: 'REPEAT_ALL',
  brollShuffle: false,
  brollVersion: 0,
  brollPlaybackNonce: 0,
  brollRestartNonce: 0,
  brollLastTransitionToken: null,
  onFireYoutubeUrl: DEFAULT_ON_FIRE_YOUTUBE_URL,
  onFireVideoUrl: DEFAULT_ON_FIRE_VIDEO_URL,
  onFireVideoFileName: DEFAULT_ON_FIRE_VIDEO_FILENAME,
  onFireChromaKey: { ...DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG },
  hudTheme: { ...DEFAULT_HUD_THEME_CONFIG },
  hudFonts: { ...DEFAULT_HUD_FONTS_CONFIG },
};

export const DEFAULT_BREAK_TIMER: BreakTimerState = {
  durationSeconds: 300,
  pausedRemainingSeconds: 300,
  startedAtMs: null,
  isRunning: false,
  sceneMode: 'START',
  statusLabel: '',
  headline: '',
  subtext: '',
  trackName: '',
  trackAuthor: '',
  rotatingHeadlines: [],
  autoRotateHeadlines: true,
  headlineCycleSeconds: 6,
  tickerItems: [],
  showTicker: true,
  showTodayFixtures: true,
  showNowPlaying: true,
};

export const DEFAULT_AUTO_DIRECTOR: AutoDirectorRules = {
  autoSwitchInGameOnRoundStart: false,
  autoSwitchMvpOnGameOver: false,
  autoSwitchWinnerOnGameOver: false,
  autoChooseWinnerModeOnGameOver: true,
};

export const DEFAULT_TEAM_STATS_METRICS: TeamStatMetricKey[] = [
  'SX_RATING',
  'SERIES_WL',
  'MAP_WL',
  'ROUND_DIFF',
  'MOST_BANNED_MAP',
  'MOST_PLAYED_MAP',
];

export const DEFAULT_MAP_COMPARE_METRICS: TeamStatMetricKey[] = [
  'MAP_WIN_RECORD',
  'PREFERRED_SIDE_VETO',
  'SX_RATING',
  'PISTOL_WIN_PCT',
  'POST_PLANT_RETAKE_PCT',
  'AVG_ROUND_MARGIN',
];

export const DEFAULT_PLAYER_STATS_METRICS: PlayerStatMetricKey[] = [
  'SX_RATING',
  'KD',
  'KPR',
  'KAST_PCT',
  'ADR',
  'OPENING_KILLS',
];

export const ALL_TEAM_STAT_METRIC_KEYS: TeamStatMetricKey[] = [
  'SX_RATING',
  'SERIES_WL',
  'MAP_WL',
  'MAP_WIN_RECORD',
  'PREFERRED_SIDE_VETO',
  'ROUND_DIFF',
  'AVG_ROUND_MARGIN',
  'MOST_BANNED_MAP',
  'MOST_PLAYED_MAP',
  'PISTOL_WIN_PCT',
  'CT_T_WIN_PCT',
  'AVG_ROUND_TIME',
  'CLUTCHES_WON',
  'WR_5V4',
  'WR_4V5',
  'ECO_WIN_PCT',
  'SECOND_ROUND_WIN_PCT',
  'POST_PLANT_WIN_PCT',
  'RETAKE_WIN_PCT',
  'POST_PLANT_RETAKE_PCT',
  'BOMB_PLANT_RATE_PCT',
  'FORCE_BUY_WIN_PCT',
  'FULL_BUY_WIN_PCT',
  'SAVE_RATE',
  'TRADE_KILL_PCT',
  'LONGEST_WIN_STREAK',
  'OT_RECORD_WIN_PCT',
  'AVG_EQUIP_VALUE',
];

export const ALL_PLAYER_STAT_METRIC_KEYS: PlayerStatMetricKey[] = [
  'SX_RATING',
  'KD',
  'KPR',
  'KAST_PCT',
  'ADR',
  'OPENING_KILLS',
  'CLUTCHES_WON',
  'MULTIKILL_ROUNDS',
  'UTIL_DMG_PER_ROUND',
  'FLASH_ASSISTS',
  'HS_PCT',
  'KD_DIFF',
  'OPENING_DUEL_WIN_PCT',
  'OPENING_DEATHS',
  'DPR',
  'APR',
  'SURVIVAL_PCT',
  'TRADE_KILLS',
  'CLUTCH_1V1_WIN_PCT',
  'AWP_RIFLE_KILLS',
  'BLIND_KILLS',
  'ENEMIES_FLASHED_PER_ROUND',
  'BOMB_PLANTS_DEFUSES',
  'ACES_5K',
  'MULTI_KILL_PCT',
];

const TEAM_STAT_METRIC_KEY_SET = new Set<TeamStatMetricKey>(ALL_TEAM_STAT_METRIC_KEYS);
const PLAYER_STAT_METRIC_KEY_SET = new Set<PlayerStatMetricKey>(ALL_PLAYER_STAT_METRIC_KEYS);

export function sanitizeMetricSlots<K extends string>(
  raw: unknown,
  allowed: Set<K>,
  defaults: K[],
): K[] {
  const arr = Array.isArray(raw)
    ? raw.filter((item): item is K => typeof item === 'string' && allowed.has(item as K))
    : [];
  const next: K[] = [];
  for (let i = 0; i < 6; i += 1) {
    next.push(arr[i] ?? defaults[i] ?? defaults[0]);
  }
  return next;
}

export const DEFAULT_SCENE_SETTINGS: SceneSettings = {
  standingsViewMode: 'STANDINGS',
  bracketMode: 'SINGLE_ELIM_8',
  standingsOverrides: {},
  bracketOverrides: {},
  spotlightSteamId64: '',
  spotlightWeaponKey: '',
  statsScope: 'TOURNAMENT',
  teamStatsTeamId: '',
  playerStatsMetrics: [...DEFAULT_PLAYER_STATS_METRICS],
  teamStatsMetrics: [...DEFAULT_TEAM_STATS_METRICS],
  playerCompareSteamIdA: '',
  playerCompareSteamIdB: '',
  playerCompareMetrics: [...DEFAULT_PLAYER_STATS_METRICS],
  teamCompareIdA: '',
  teamCompareIdB: '',
  mapCompareMetrics: [...DEFAULT_MAP_COMPARE_METRICS],
  mapOverviewDurationSec: 20,
  mapOverviewAutoAdvancePaused: false,
  mapOverviewOverrides: {},
  winnerMode: 'MAP_WINNER',
  winnerTeamOverride: 'AUTO',
  winnerCustomLabel: '',
  announcement: { ...DEFAULT_ANNOUNCEMENT_CONFIG },
  champions: { ...DEFAULT_CHAMPIONS_CONFIG, roster: createEmptyChampionRoster() },
  tournamentMvp: { ...DEFAULT_TOURNAMENT_MVP_CONFIG },
  casterCam: { ...DEFAULT_CASTER_CAM_CONFIG, casters: createDefaultCasterSlots() },
  teamCam: { ...DEFAULT_TEAM_CAM_CONFIG },
  playerCam: { ...DEFAULT_PLAYER_CAM_CONFIG },
  dynamicScene: sanitizeDynamicSceneComposition(DEFAULT_DYNAMIC_SCENE_COMPOSITION),
};

export function sanitizeSceneSettings(
  raw?: (Partial<SceneSettings> & { teamCompareMetrics?: unknown }) | null,
): SceneSettings {
  const source = raw && typeof raw === 'object' ? raw : {};
  const rawDuration =
    typeof source.mapOverviewDurationSec === 'number' && Number.isFinite(source.mapOverviewDurationSec)
      ? Math.max(5, Math.min(120, Math.round(source.mapOverviewDurationSec)))
      : DEFAULT_SCENE_SETTINGS.mapOverviewDurationSec;

  const cleanOverrides: SceneSettings['mapOverviewOverrides'] = {};
  if (source.mapOverviewOverrides && typeof source.mapOverviewOverrides === 'object') {
    for (const [scopeKey, playerMap] of Object.entries(source.mapOverviewOverrides)) {
      if (!playerMap || typeof playerMap !== 'object') continue;
      const cleanPlayers: Record<string, { x: number; y: number; startX?: number; startY?: number }> = {};
      for (const [pid, pt] of Object.entries(playerMap)) {
        if (!pt || typeof pt !== 'object') continue;
        const x = typeof pt.x === 'number' && Number.isFinite(pt.x) ? Math.max(20, Math.min(980, pt.x)) : null;
        const y = typeof pt.y === 'number' && Number.isFinite(pt.y) ? Math.max(20, Math.min(980, pt.y)) : null;
        if (x === null || y === null) continue;
        cleanPlayers[pid] = {
          x,
          y,
          ...(typeof pt.startX === 'number' && Number.isFinite(pt.startX)
            ? { startX: Math.max(20, Math.min(980, pt.startX)) }
            : {}),
          ...(typeof pt.startY === 'number' && Number.isFinite(pt.startY)
            ? { startY: Math.max(20, Math.min(980, pt.startY)) }
            : {}),
        };
      }
      if (Object.keys(cleanPlayers).length > 0) {
        cleanOverrides[scopeKey] = cleanPlayers;
      }
    }
  }

  const cleanStandingsOverrides: SceneSettings['standingsOverrides'] = {};
  if (source.standingsOverrides && typeof source.standingsOverrides === 'object') {
    for (const [groupId, teamMap] of Object.entries(source.standingsOverrides)) {
      if (!teamMap || typeof teamMap !== 'object') continue;
      const cleanTeams: Record<string, NonNullable<SceneSettings['standingsOverrides']>[string][string]> = {};
      for (const [teamId, entry] of Object.entries(teamMap)) {
        if (!entry || typeof entry !== 'object') continue;
        const cleanedEntry: NonNullable<SceneSettings['standingsOverrides']>[string][string] = {};
        if (typeof entry.played === 'number' && Number.isFinite(entry.played)) {
          cleanedEntry.played = Math.max(0, Math.round(entry.played));
        }
        if (typeof entry.wins === 'number' && Number.isFinite(entry.wins)) {
          cleanedEntry.wins = Math.max(0, Math.round(entry.wins));
        }
        if (typeof entry.losses === 'number' && Number.isFinite(entry.losses)) {
          cleanedEntry.losses = Math.max(0, Math.round(entry.losses));
        }
        if (typeof entry.roundDiff === 'number' && Number.isFinite(entry.roundDiff)) {
          cleanedEntry.roundDiff = Math.round(entry.roundDiff);
        }
        if (typeof entry.points === 'number' && Number.isFinite(entry.points)) {
          cleanedEntry.points = Math.max(0, Math.round(entry.points));
        }
        if (Object.keys(cleanedEntry).length > 0) {
          cleanTeams[teamId] = cleanedEntry;
        }
      }
      if (Object.keys(cleanTeams).length > 0) {
        cleanStandingsOverrides[groupId] = cleanTeams;
      }
    }
  }

  const cleanBracketOverrides: SceneSettings['bracketOverrides'] = {};
  if (source.bracketOverrides && typeof source.bracketOverrides === 'object') {
    for (const [nodeId, entry] of Object.entries(source.bracketOverrides)) {
      if (!entry || typeof entry !== 'object') continue;
      const cleanedEntry: NonNullable<SceneSettings['bracketOverrides']>[string] = {};
      if (entry.teamAId === null || typeof entry.teamAId === 'string') {
        cleanedEntry.teamAId = entry.teamAId;
      }
      if (entry.teamBId === null || typeof entry.teamBId === 'string') {
        cleanedEntry.teamBId = entry.teamBId;
      }
      if (typeof entry.scoreA === 'number' && Number.isFinite(entry.scoreA)) {
        cleanedEntry.scoreA = Math.max(0, Math.round(entry.scoreA));
      }
      if (typeof entry.scoreB === 'number' && Number.isFinite(entry.scoreB)) {
        cleanedEntry.scoreB = Math.max(0, Math.round(entry.scoreB));
      }
      if (entry.status === 'SCHEDULED' || entry.status === 'LIVE' || entry.status === 'COMPLETED') {
        cleanedEntry.status = entry.status;
      }
      if (typeof entry.label === 'string') {
        cleanedEntry.label = entry.label;
      }
      if (Object.keys(cleanedEntry).length > 0) {
        cleanBracketOverrides[nodeId] = cleanedEntry;
      }
    }
  }

  const bracketMode =
    source.bracketMode === 'GSL' ||
    source.bracketMode === 'ROUND_ROBIN_MATRIX' ||
    source.bracketMode === 'SINGLE_ELIM_4' ||
    source.bracketMode === 'SINGLE_ELIM_8' ||
    source.bracketMode === 'DOUBLE_ELIM_8' ||
    source.bracketMode === 'SWISS_8' ||
    source.bracketMode === 'SWISS_16'
      ? source.bracketMode
      : DEFAULT_SCENE_SETTINGS.bracketMode;

  return {
    ...DEFAULT_SCENE_SETTINGS,
    ...source,
    standingsViewMode: source.standingsViewMode === 'BRACKET' ? 'BRACKET' : 'STANDINGS',
    bracketMode,
    standingsOverrides: cleanStandingsOverrides,
    bracketOverrides: cleanBracketOverrides,
    spotlightSteamId64:
      typeof source.spotlightSteamId64 === 'string' ? source.spotlightSteamId64 : '',
    spotlightWeaponKey:
      typeof source.spotlightWeaponKey === 'string' ? source.spotlightWeaponKey : '',
    statsScope: source.statsScope === 'CURRENT_MATCH' ? 'CURRENT_MATCH' : 'TOURNAMENT',
    teamStatsTeamId: typeof source.teamStatsTeamId === 'string' ? source.teamStatsTeamId : '',
    playerStatsMetrics: sanitizeMetricSlots(
      source.playerStatsMetrics,
      PLAYER_STAT_METRIC_KEY_SET,
      DEFAULT_PLAYER_STATS_METRICS,
    ),
    teamStatsMetrics: sanitizeMetricSlots(
      source.teamStatsMetrics,
      TEAM_STAT_METRIC_KEY_SET,
      DEFAULT_TEAM_STATS_METRICS,
    ),
    playerCompareSteamIdA:
      typeof source.playerCompareSteamIdA === 'string' ? source.playerCompareSteamIdA : '',
    playerCompareSteamIdB:
      typeof source.playerCompareSteamIdB === 'string' ? source.playerCompareSteamIdB : '',
    playerCompareMetrics: sanitizeMetricSlots(
      source.playerCompareMetrics,
      PLAYER_STAT_METRIC_KEY_SET,
      DEFAULT_PLAYER_STATS_METRICS,
    ),
    teamCompareIdA: typeof source.teamCompareIdA === 'string' ? source.teamCompareIdA : '',
    teamCompareIdB: typeof source.teamCompareIdB === 'string' ? source.teamCompareIdB : '',
    mapCompareMetrics: sanitizeMetricSlots(
      source.mapCompareMetrics ?? source.teamCompareMetrics,
      TEAM_STAT_METRIC_KEY_SET,
      DEFAULT_MAP_COMPARE_METRICS,
    ),
    mapOverviewDurationSec: rawDuration,
    mapOverviewAutoAdvancePaused: Boolean(source.mapOverviewAutoAdvancePaused),
    mapOverviewOverrides: cleanOverrides,
    winnerMode:
      source.winnerMode === 'SERIES_WINNER' || source.winnerMode === 'TOURNAMENT_WINNER'
        ? source.winnerMode
        : 'MAP_WINNER',
    winnerTeamOverride:
      source.winnerTeamOverride === 'TEAM_A' || source.winnerTeamOverride === 'TEAM_B'
        ? source.winnerTeamOverride
        : 'AUTO',
    winnerCustomLabel:
      typeof source.winnerCustomLabel === 'string' ? source.winnerCustomLabel : '',
    announcement: sanitizeAnnouncementConfig(source.announcement),
    champions: sanitizeChampionsConfig(source.champions),
    tournamentMvp: sanitizeTournamentMvpConfig(source.tournamentMvp),
    casterCam: sanitizeCasterCamConfig(source.casterCam),
    teamCam: sanitizeTeamCamConfig(source.teamCam),
    playerCam: sanitizePlayerCamConfig(source.playerCam),
    dynamicScene: sanitizeDynamicSceneComposition(source.dynamicScene),
  };
}

export const DEFAULT_AUDIO_CONFIG: AudioDirectorConfig = {
  categories: DEFAULT_MUSIC_CATEGORY_DEFINITIONS.map((c) => ({ ...c, scenes: [...c.scenes] })),
  tracks: BUILT_IN_TIMEOUT_TRACKS.map((t) => ({ ...t })),
  activeCategory: 'STREAM_WAIT',
  currentTrackId: null,
  isPlaying: false,
  loop: true,
  shuffle: false,
  masterVolume: 0.75,
  fadeOutNonce: 0,
  autoPlayPhaseTracks: true,
  muteLocalPreview: true,
  categoryTrackCursor: {},
  autoPlayOnStartingSoon: true,
  autoPlayOnPreMatch: true,
  autoPlayOnWinnerScene: true,
  autoPlayOnTimeout: true,
  stingerVideoUrl: '',
  stingerFileName: '',
  stingerDurationSec: 0,
  stingerCutPointMs: 0,
  stingerAutoSync: false,
  stingerHasAudio: false,
  stingerChromaKey: {
    enabled: true,
    keyColor: '#00FF00',
    similarity: 38,
    smoothness: 12,
    spillReduction: 65,
  },
  stingerTriggerNonce: 0,
  pistolRoundAutoStinger: false,
  pistolRoundStingerMode: 'CUSTOM_STINGER',
  halftimeFormat: 'CS2_MR12',
  startRoundPoolInitialized: true,
};

export function createInitialLiveTelemetry(mapName = 'de_mirage'): LiveGsiTelemetry {
  return {
    gameSource: 'UNKNOWN',
    map: {
      name: mapName,
      phase: 'warmup',
      round: 0,
      ctScore: 0,
      tScore: 0,
    },
    round: {
      phase: 'freezetime',
      winTeam: null,
      bombState: null,
      bombPlantedAtMs: null,
      bombPosition: null,
      phaseEndsInSec: 0,
      phaseCountdownType: 'freezetime',
    },
    players: [],
    focusedSteamId64: null,
    grenades: [],
  };
}

export const DEFAULT_HUD_MODE: HudMode = 'LIVE';
