import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { resolveDbDirectory } from './dbDirectory';
import { resolveWritableDirectory } from './writableDir';
import type {
  FixtureItem,
  FixturesSceneConfig,
  MatchHistoryDatabase,
  OverlayFlags,
  PlayerMetadata,
  StageXDatabaseSnapshot,
  TeamMetadata,
  TournamentGroup,
  TournamentProfileRecord,
  TournamentProfilesPayload,
  TournamentProfileSummary,
  VetoStep,
} from '../src/types/stagex';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_FIXTURES_SCENE,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TOURNAMENT,
  resolveMasterHudBgUrlWithDefaultMigration,
  sanitizeCoachSteamIds,
  sanitizeFixturesSceneConfig,
  sanitizeOverlayFlags,
  sanitizeSceneSettings,
} from '../src/utils/defaultData';
import { normalizeHudThemeConfig } from '../src/utils/hudTheme';
import { normalizeHudFontsConfig } from '../src/utils/hudFonts';
import {
  normalizePlayerAvatarFraming,
  serializePlayerAvatarFraming,
} from '../src/utils/avatarFraming';
import {
  deriveDefaultTeamShortName,
  normalizeTeamMetadata,
  sanitizeBroadcastScene,
  sortMapIdsAlphabetically,
} from '../src/utils/stagexLogic';
import {
  createEmptyMatchHistoryDatabase,
  sanitizeMatchHistoryDatabase,
} from '../src/utils/matchHistoryTracker';
import {
  createTournamentProfileId,
  summarizeTournamentProfile,
} from '../src/utils/tournamentProfileLogic';
import {
  deduplicatePlayersByName,
  normalizeAdditionalSteamId64s,
} from '../src/utils/playerMatcher';

export class StageXDatabase {
  private db: DatabaseSync;

  private configureAndValidateDb(db: DatabaseSync, isMemory: boolean): void {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('PRAGMA busy_timeout = 5000');

    if (!isMemory) {
      const modeRow = db.prepare('PRAGMA journal_mode').get() as
        | { journal_mode?: string }
        | undefined;
      const currentMode = String(modeRow?.journal_mode ?? '').toLowerCase();
      if (currentMode === 'wal') {
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        } catch {
          // If checkpoint fails on an orphaned WAL, quick_check/recovery handles it below
        }
      }
      // Single-process StageX server uses DELETE mode instead of WAL so no fragile
      // -wal/-shm sidecar files remain on disk (preventing disk I/O errors in containers,
      // synced folders, and manual desktop backups).
      db.exec('PRAGMA journal_mode = DELETE');
      db.exec('PRAGMA synchronous = NORMAL');

      const checkRows = db.prepare('PRAGMA quick_check').all() as Array<{
        quick_check?: string;
      }>;
      const ok =
        checkRows.length === 1 &&
        String(checkRows[0]?.quick_check ?? '').toLowerCase() === 'ok';
      if (!ok) {
        const detail = checkRows
          .map((r) => String(r?.quick_check ?? 'unknown'))
          .join('; ');
        throw new Error(`SQLite integrity check failed: ${detail}`);
      }
    }
  }

  private static removeWalSidecars(dbPath: string): void {
    for (const suffix of ['-wal', '-shm', '-journal']) {
      try {
        const sidecar = `${dbPath}${suffix}`;
        if (fs.existsSync(sidecar)) {
          fs.unlinkSync(sidecar);
        }
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  constructor(
    dbPath =
      process.env.STAGEX_DB_PATH ||
      path.join(resolveDbDirectory(process.cwd(), process.env).dir, 'stagex.db'),
  ) {
    const isMemory = dbPath === ':memory:';
    if (isMemory) {
      this.db = new DatabaseSync(':memory:');
      this.configureAndValidateDb(this.db, true);
      this.initSchema();
      return;
    }

    const requestedDir = path.dirname(dbPath);
    const { dir: writableDir } = resolveWritableDirectory([requestedDir]);
    const finalDbPath =
      writableDir === path.resolve(requestedDir)
        ? dbPath
        : path.join(writableDir, path.basename(dbPath) || 'stagex.db');
    fs.mkdirSync(path.dirname(finalDbPath), { recursive: true });

    let opened: DatabaseSync | null = null;
    try {
      opened = new DatabaseSync(finalDbPath);
      this.configureAndValidateDb(opened, false);
      this.db = opened;
      this.initSchema();
      StageXDatabase.removeWalSidecars(finalDbPath);
    } catch (err) {
      if (opened) {
        try {
          opened.close();
        } catch {
          // Ignore close error on damaged handle
        }
      }
      const message = err instanceof Error ? err.message : String(err);
      const backupPath = `${finalDbPath}.corrupt-${Date.now()}`;
      try {
        if (fs.existsSync(finalDbPath)) {
          fs.renameSync(finalDbPath, backupPath);
        }
      } catch {
        try {
          fs.unlinkSync(finalDbPath);
        } catch {
          // Ignore unlink error if file cannot be moved/deleted
        }
      }
      StageXDatabase.removeWalSidecars(finalDbPath);
      console.warn(
        `[StageX DB] Recovered from SQLite error (${message}). Backed up old DB to ${path.basename(backupPath)} and initialized a clean database.`,
      );
      this.db = new DatabaseSync(finalDbPath);
      this.configureAndValidateDb(this.db, false);
      this.initSchema();
    }
  }

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if no transaction is active
      }
      throw err;
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tournaments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        season TEXT NOT NULL,
        location TEXT NOT NULL,
        prize_pool TEXT NOT NULL,
        format TEXT NOT NULL,
        advancement_rule_text TEXT NOT NULL,
        branding_json TEXT NOT NULL,
        active_map_pool_json TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        tournament_id TEXT NOT NULL,
        name TEXT NOT NULL,
        team_ids_json TEXT NOT NULL,
        advance_count INTEGER NOT NULL DEFAULT 2,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS teams (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        display_short_name TEXT,
        logo_url TEXT NOT NULL,
        logo_color_mode TEXT,
        logo_bg_color TEXT,
        primary_color TEXT NOT NULL,
        country TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS players (
        steam_id64 TEXT PRIMARY KEY,
        additional_steam_ids_json TEXT,
        alias TEXT NOT NULL,
        real_name TEXT NOT NULL,
        team_id TEXT NOT NULL,
        country TEXT NOT NULL,
        avatar_url TEXT NOT NULL,
        avatar_framing TEXT,
        vdo_ninja_url TEXT,
        role TEXT NOT NULL,
        t_subrole TEXT,
        ct_subrole TEXT,
        signature_weapon TEXT,
        stat_adr REAL,
        stat_kd REAL,
        stat_hs_percent REAL,
        stat_kills INTEGER,
        stat_deaths INTEGER,
        stat_headshots INTEGER,
        stat_damage REAL,
        stat_rounds_played INTEGER,
        stat_weapon_kills_json TEXT,
        stat_rating REAL,
        stat_kast REAL,
        stat_multi_kills INTEGER,
        stat_opening_kills INTEGER,
        stat_clutches INTEGER
      );

      CREATE TABLE IF NOT EXISTS fixtures (
        id TEXT PRIMARY KEY,
        team_a_id TEXT NOT NULL,
        team_b_id TEXT NOT NULL,
        scheduled_at TEXT NOT NULL,
        series_format TEXT NOT NULL,
        stage_subtitle TEXT NOT NULL,
        stage_group TEXT,
        broadcast_headline TEXT NOT NULL,
        status TEXT NOT NULL,
        score_a INTEGER,
        score_b INTEGER,
        rounds_a INTEGER,
        rounds_b INTEGER
      );

      CREATE TABLE IF NOT EXISTS veto_maps (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        map_name TEXT NOT NULL,
        action TEXT NOT NULL,
        team_id TEXT,
        status TEXT NOT NULL,
        score_a INTEGER,
        score_b INTEGER,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS director_settings (
        id TEXT PRIMARY KEY,
        active_scene TEXT NOT NULL,
        active_fixture_id TEXT,
        match_config_json TEXT NOT NULL,
        overlay_flags_json TEXT NOT NULL,
        break_timer_json TEXT NOT NULL,
        auto_director_json TEXT NOT NULL,
        scene_settings_json TEXT NOT NULL,
        audio_config_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tournament_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        snapshot_json TEXT NOT NULL,
        match_history_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    this.ensureColumn('tournaments', 'dates', 'TEXT');
    this.ensureColumn('tournaments', 'active_map_pool_json', 'TEXT');
    this.ensureColumn('teams', 'display_short_name', 'TEXT');
    this.ensureColumn('teams', 'logo_color_mode', 'TEXT');
    this.ensureColumn('teams', 'logo_bg_color', 'TEXT');
    this.ensureColumn('players', 'stat_rating', 'REAL');
    this.ensureColumn('players', 'stat_kast', 'REAL');
    this.ensureColumn('players', 'stat_multi_kills', 'INTEGER');
    this.ensureColumn('players', 'stat_opening_kills', 'INTEGER');
    this.ensureColumn('players', 'stat_clutches', 'INTEGER');
    this.ensureColumn('players', 'stat_kills', 'INTEGER');
    this.ensureColumn('players', 'stat_deaths', 'INTEGER');
    this.ensureColumn('players', 'stat_headshots', 'INTEGER');
    this.ensureColumn('players', 'stat_damage', 'REAL');
    this.ensureColumn('players', 'stat_rounds_played', 'INTEGER');
    this.ensureColumn('players', 'avatar_framing', 'TEXT');
    this.ensureColumn('players', 'stat_weapon_kills_json', 'TEXT');
    this.ensureColumn('players', 'additional_steam_ids_json', 'TEXT');
    this.ensureColumn('players', 't_subrole', 'TEXT');
    this.ensureColumn('players', 'ct_subrole', 'TEXT');
    this.ensureColumn('players', 'vdo_ninja_url', 'TEXT');
    this.ensureColumn('director_settings', 'fixtures_scene_json', 'TEXT');
    this.ensureColumn('veto_maps', 'side_pick', 'TEXT');
    this.ensureColumn('veto_maps', 'side_pick_team_id', 'TEXT');
    this.purgeLegacySeedRows();
  }

  private purgeLegacySeedRows(): void {
    const legacyTeamIds = [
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
    ];
    const placeholders = legacyTeamIds.map(() => '?').join(',');

    // Collect any legacy seeded team IDs matching Vitality/VIT/Spirit/Falcons/StarPro names or logos
    const matchedRows = this.db
      .prepare(
        `SELECT id FROM teams
         WHERE LOWER(id) IN (${placeholders})
            OR LOWER(TRIM(short_name)) IN ('vit')
            OR LOWER(TRIM(COALESCE(display_short_name, ''))) IN ('vit', 'vitality')
            OR LOWER(TRIM(logo_url)) LIKE '%/logos/vitality.svg'
            OR LOWER(name) LIKE '%vitality%'
            OR LOWER(name) LIKE '%spirit%'
            OR LOWER(name) LIKE '%falcons%'
            OR LOWER(name) LIKE '%starpro%'`,
      )
      .all(...legacyTeamIds) as Array<{ id: string }>;

    const allPurgeTeamIds = Array.from(
      new Set([...legacyTeamIds, ...matchedRows.map((r) => r.id)]),
    );
    const allPlaceholders = allPurgeTeamIds.map(() => '?').join(',');

    this.db.prepare(`DELETE FROM teams WHERE id IN (${allPlaceholders})`).run(...allPurgeTeamIds);
    this.db
      .prepare(
        `DELETE FROM players
         WHERE team_id IN (${allPlaceholders})
            OR LOWER(alias) LIKE '%starpro%'
            OR LOWER(real_name) LIKE '%alex star%'`,
      )
      .run(...allPurgeTeamIds);
    this.db
      .prepare(
        `DELETE FROM fixtures
         WHERE team_a_id IN (${allPlaceholders})
            OR team_b_id IN (${allPlaceholders})
            OR id IN ('fix-grp-1','fix-grp-2','fix-grp-3','fix-active-match','fix-sf-1','fix-gf-1')`,
      )
      .run(...allPurgeTeamIds, ...allPurgeTeamIds);
    this.db.prepare(`DELETE FROM groups WHERE id IN ('grp-a','grp-b')`).run();
    this.db.prepare(`DELETE FROM tournaments WHERE id = 'stagex-main-event'`).run();
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  public getState(): StageXDatabaseSnapshot {
    const tournamentRow = this.db
      .prepare('SELECT * FROM tournaments LIMIT 1')
      .get() as
      | {
          id: string;
          name: string;
          season: string;
          location: string;
          dates?: string | null;
          prize_pool: string;
          format: string;
          advancement_rule_text: string;
          branding_json: string;
          active_map_pool_json: string | null;
          updated_at: string;
        }
      | undefined;

    const groupRows = this.db
      .prepare('SELECT * FROM groups ORDER BY sort_order ASC')
      .all() as Array<{
      id: string;
      tournament_id: string;
      name: string;
      team_ids_json: string;
      advance_count: number;
    }>;

    const teamRows = this.db
      .prepare('SELECT * FROM teams')
      .all() as Array<{
      id: string;
      name: string;
      short_name: string;
      display_short_name: string | null;
      logo_url: string;
      logo_color_mode: string | null;
      logo_bg_color: string | null;
      primary_color: string;
      country: string;
    }>;

    const playerRows = this.db
      .prepare('SELECT * FROM players')
      .all() as Array<{
      steam_id64: string;
      additional_steam_ids_json?: string | null;
      alias: string;
      real_name: string;
      team_id: string;
      country: string;
      avatar_url?: string | null;
      vdo_ninja_url?: string | null;
      role: PlayerMetadata['role'];
      t_subrole?: PlayerMetadata['tSubrole'] | null;
      ct_subrole?: PlayerMetadata['ctSubrole'] | null;
      signature_weapon: string | null;
      stat_adr: number | null;
      stat_kd: number | null;
      stat_hs_percent: number | null;
      stat_kills: number | null;
      stat_deaths: number | null;
      stat_headshots: number | null;
      stat_damage: number | null;
      stat_rounds_played: number | null;
      stat_weapon_kills_json: string | null;
      stat_rating: number | null;
      stat_kast: number | null;
      stat_multi_kills: number | null;
      stat_opening_kills: number | null;
      stat_clutches: number | null;
    }>;

    const fixtureRows = this.db
      .prepare('SELECT * FROM fixtures ORDER BY scheduled_at ASC')
      .all() as Array<{
      id: string;
      team_a_id: string;
      team_b_id: string;
      scheduled_at: string;
      series_format: FixtureItem['seriesFormat'];
      stage_subtitle: string;
      stage_group: string | null;
      broadcast_headline: string;
      status: FixtureItem['status'];
      score_a: number | null;
      score_b: number | null;
      rounds_a: number | null;
      rounds_b: number | null;
    }>;

    const vetoRows = this.db
      .prepare('SELECT * FROM veto_maps ORDER BY sort_order ASC')
      .all() as Array<{
      id: string;
      map_name: string;
      action: VetoStep['action'];
      team_id: string | null;
      status: VetoStep['status'];
      score_a: number | null;
      score_b: number | null;
      side_pick: string | null;
      side_pick_team_id: string | null;
    }>;

    const directorRow = this.db
      .prepare('SELECT * FROM director_settings WHERE id = ?')
      .get('primary') as
      | {
          active_scene: StageXDatabaseSnapshot['activeScene'];
          active_fixture_id: string | null;
          match_config_json: string;
          overlay_flags_json: string;
          break_timer_json: string;
          auto_director_json: string;
          scene_settings_json: string;
          fixtures_scene_json?: string | null;
          audio_config_json: string;
          updated_at: string;
        }
      | undefined;

    const groups: TournamentGroup[] = groupRows.map((g) => ({
      id: g.id,
      name: g.name,
      teamIds: JSON.parse(g.team_ids_json) as string[],
      advanceCount: g.advance_count,
    }));

    const teams: TeamMetadata[] = teamRows.map((t) =>
      normalizeTeamMetadata({
        id: t.id,
        name: t.name,
        shortName: t.short_name,
        displayShortName: t.display_short_name ?? '',
        logoUrl: t.logo_url,
        logoColorMode:
          t.logo_color_mode === 'MONO_WHITE' ||
          t.logo_color_mode === 'MONO_BLACK' ||
          t.logo_color_mode === 'ORIGINAL'
            ? t.logo_color_mode
            : undefined,
        logoBgColor: t.logo_bg_color ?? undefined,
        primaryColor: t.primary_color,
        country: t.country,
      }),
    );

    const players: PlayerMetadata[] = playerRows.map((p) => {
      let parsedWeaponKills: Record<string, number> | undefined;
      if (p.stat_weapon_kills_json) {
        try {
          const parsed = JSON.parse(p.stat_weapon_kills_json) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            parsedWeaponKills = parsed as Record<string, number>;
          }
        } catch {
          parsedWeaponKills = undefined;
        }
      }
      let parsedAdditionalSteamIds: string[] = [];
      if (p.additional_steam_ids_json) {
        try {
          parsedAdditionalSteamIds = normalizeAdditionalSteamId64s(
            JSON.parse(p.additional_steam_ids_json) as unknown,
            p.steam_id64,
          );
        } catch {
          parsedAdditionalSteamIds = [];
        }
      }
      const normalizedCountry = (p.country || '').trim().toLowerCase();
      const parsedAvatarFraming = normalizePlayerAvatarFraming(
        (p as { avatar_framing?: string | null }).avatar_framing,
      );
      return {
        steamId64: p.steam_id64,
        ...(parsedAdditionalSteamIds.length > 0
          ? { additionalSteamId64s: parsedAdditionalSteamIds }
          : {}),
        alias: p.alias,
        realName: p.real_name,
        teamId: p.team_id,
        country: normalizedCountry,
        countryCode: /^[a-z]{2}(?:-[a-z]{2,3})?$/.test(normalizedCountry) ? normalizedCountry : '',
        role: p.role,
        ...(p.t_subrole ? { tSubrole: p.t_subrole } : {}),
        ...(p.ct_subrole ? { ctSubrole: p.ct_subrole } : {}),
        ...(p.avatar_url ? { avatarUrl: p.avatar_url } : {}),
        ...(parsedAvatarFraming ? { avatarFraming: parsedAvatarFraming } : {}),
        ...(p.vdo_ninja_url ? { vdoNinjaUrl: p.vdo_ninja_url } : {}),
        signatureWeapon: p.signature_weapon ?? undefined,
        statAdr: p.stat_adr ?? undefined,
        statKd: p.stat_kd ?? undefined,
        statHsPercent: p.stat_hs_percent ?? undefined,
        statKills: p.stat_kills ?? undefined,
        statDeaths: p.stat_deaths ?? undefined,
        statHeadshots: p.stat_headshots ?? undefined,
        statDamage: p.stat_damage ?? undefined,
        statRoundsPlayed: p.stat_rounds_played ?? undefined,
        statWeaponKills: parsedWeaponKills,
        statRating: p.stat_rating ?? undefined,
        statKast: p.stat_kast ?? undefined,
        statMultiKills: p.stat_multi_kills ?? undefined,
        statOpeningKills: p.stat_opening_kills ?? undefined,
        statClutches: p.stat_clutches ?? undefined,
      };
    });

    const fixtures: FixtureItem[] = fixtureRows.map((f) => ({
      id: f.id,
      teamAId: f.team_a_id,
      teamBId: f.team_b_id,
      scheduledAt: f.scheduled_at,
      seriesFormat: f.series_format,
      stageSubtitle: f.stage_subtitle,
      stageGroup: f.stage_group ?? undefined,
      broadcastHeadline: f.broadcast_headline,
      status: f.status,
      scoreA: f.score_a ?? undefined,
      scoreB: f.score_b ?? undefined,
      roundsA: f.rounds_a ?? undefined,
      roundsB: f.rounds_b ?? undefined,
    }));

    const baseMatchConfig = directorRow
      ? { ...DEFAULT_MATCH_CONFIG, ...(JSON.parse(directorRow.match_config_json) as object) }
      : DEFAULT_MATCH_CONFIG;
    const baseVetoById = new Map<string, VetoStep>();
    if (Array.isArray(baseMatchConfig.vetoSteps)) {
      for (const s of baseMatchConfig.vetoSteps) {
        if (s && typeof s.id === 'string') {
          baseVetoById.set(s.id, s);
        }
      }
    }

    const vetoSteps: VetoStep[] = vetoRows.map((v) => {
      const extra = baseVetoById.get(v.id);
      const resolvedSidePick =
        v.side_pick === 'CT' || v.side_pick === 'T' || v.side_pick === 'KNIFE'
          ? v.side_pick
          : extra?.sidePick;
      return {
        id: v.id,
        mapName: v.map_name,
        action: v.action,
        teamId: v.team_id,
        ...(extra?.teamSlot !== undefined ? { teamSlot: extra.teamSlot } : {}),
        status: v.status,
        scoreA: v.score_a ?? undefined,
        scoreB: v.score_b ?? undefined,
        sidePick: resolvedSidePick,
        sidePickTeamId: v.side_pick_team_id ?? extra?.sidePickTeamId ?? undefined,
        ...(extra?.sidePickSlot !== undefined ? { sidePickSlot: extra.sidePickSlot } : {}),
        ...(extra?.defaultWinner !== undefined ? { defaultWinner: extra.defaultWinner } : {}),
        ...(extra?.defaultWinLabel !== undefined ? { defaultWinLabel: extra.defaultWinLabel } : {}),
      };
    });

    let parsedActiveMapPool: string[] | undefined;
    if (tournamentRow?.active_map_pool_json) {
      try {
        const parsed = JSON.parse(tournamentRow.active_map_pool_json) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) {
          const filtered = parsed.filter((m): m is string => typeof m === 'string');
          if (filtered.length > 0) {
            parsedActiveMapPool = sortMapIdsAlphabetically(filtered);
          }
        }
      } catch {
        parsedActiveMapPool = undefined;
      }
    }

    const rawBrandingObj = tournamentRow
      ? ({ ...DEFAULT_BRANDING, ...(JSON.parse(tournamentRow.branding_json) as object) } as StageXDatabaseSnapshot['branding'] & {
          mapScreenshots?: unknown;
        })
      : { ...DEFAULT_BRANDING };
    delete (rawBrandingObj as { mapScreenshots?: unknown }).mapScreenshots;

    const parsedAudioConfig = directorRow
      ? ({ ...DEFAULT_AUDIO_CONFIG, ...(JSON.parse(directorRow.audio_config_json) as Record<string, unknown>) })
      : { ...DEFAULT_AUDIO_CONFIG };
    delete (parsedAudioConfig as Record<string, unknown>).h2hVideoUrl;
    delete (parsedAudioConfig as Record<string, unknown>).h2hVideoFileName;
    delete (parsedAudioConfig as Record<string, unknown>).h2hVideoDurationSec;
    delete (parsedAudioConfig as Record<string, unknown>).h2hVideoHasAudio;
    delete (parsedAudioConfig as Record<string, unknown>).h2hChromaKey;
    delete (parsedAudioConfig as Record<string, unknown>).h2hStingerTriggerNonce;

    return {
      version: 2,
      exportedAt: directorRow?.updated_at ?? tournamentRow?.updated_at ?? new Date().toISOString(),
      tournament: tournamentRow
        ? {
            id: tournamentRow.id,
            name: tournamentRow.name,
            season: tournamentRow.season,
            location: tournamentRow.location,
            dates: tournamentRow.dates ?? '',
            prizePool: tournamentRow.prize_pool,
            format: tournamentRow.format as StageXDatabaseSnapshot['tournament']['format'],
            advancementRuleText: tournamentRow.advancement_rule_text,
            activeMapPool: parsedActiveMapPool ?? sortMapIdsAlphabetically(DEFAULT_TOURNAMENT.activeMapPool ?? []),
            groups,
          }
        : {
            ...DEFAULT_TOURNAMENT,
            activeMapPool: sortMapIdsAlphabetically(DEFAULT_TOURNAMENT.activeMapPool ?? []),
            groups,
          },
      teams,
      players: deduplicatePlayersByName(players),
      fixtures,
      activeFixtureId: directorRow?.active_fixture_id ?? null,
      matchConfig: {
        ...baseMatchConfig,
        coachSteamIds: sanitizeCoachSteamIds(baseMatchConfig.coachSteamIds),
        vetoSteps: vetoSteps.length > 0 ? vetoSteps : baseMatchConfig.vetoSteps,
      },
      overlayFlags: directorRow
        ? sanitizeOverlayFlags(JSON.parse(directorRow.overlay_flags_json) as Partial<OverlayFlags>)
        : DEFAULT_OVERLAY_FLAGS,
      branding: {
        ...rawBrandingObj,
        masterHudBgUrl: resolveMasterHudBgUrlWithDefaultMigration(rawBrandingObj.masterHudBgUrl),
        hudTheme: normalizeHudThemeConfig(rawBrandingObj.hudTheme),
        hudFonts: normalizeHudFontsConfig(rawBrandingObj.hudFonts),
      },
      breakTimer: directorRow
        ? { ...DEFAULT_BREAK_TIMER, ...(JSON.parse(directorRow.break_timer_json) as object) }
        : DEFAULT_BREAK_TIMER,
      autoDirector: directorRow
        ? { ...DEFAULT_AUTO_DIRECTOR, ...(JSON.parse(directorRow.auto_director_json) as object) }
        : DEFAULT_AUTO_DIRECTOR,
      activeScene: sanitizeBroadcastScene(directorRow?.active_scene),
      sceneSettings: directorRow
        ? sanitizeSceneSettings(JSON.parse(directorRow.scene_settings_json) as Partial<import('../src/types/stagex').SceneSettings>)
        : DEFAULT_SCENE_SETTINGS,
      fixturesScene: directorRow?.fixtures_scene_json
        ? sanitizeFixturesSceneConfig(
            JSON.parse(directorRow.fixtures_scene_json) as Partial<FixturesSceneConfig>,
          )
        : DEFAULT_FIXTURES_SCENE,
      audioConfig: parsedAudioConfig as StageXDatabaseSnapshot['audioConfig'],
    };
  }

  public syncState(snapshot: StageXDatabaseSnapshot): StageXDatabaseSnapshot {
    const nowIso = new Date().toISOString();

    this.runInTransaction(() => {
      const cleanBrandingObj = { ...(snapshot.branding as StageXDatabaseSnapshot['branding'] & { mapScreenshots?: unknown }) };
      delete cleanBrandingObj.mapScreenshots;
      const sortedMapPool =
        Array.isArray(snapshot.tournament.activeMapPool) && snapshot.tournament.activeMapPool.length > 0
          ? sortMapIdsAlphabetically(snapshot.tournament.activeMapPool)
          : sortMapIdsAlphabetically(DEFAULT_TOURNAMENT.activeMapPool ?? []);

      this.db.prepare('DELETE FROM tournaments').run();
      this.db
        .prepare(
          `INSERT INTO tournaments (id, name, season, location, dates, prize_pool, format, advancement_rule_text, branding_json, active_map_pool_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          snapshot.tournament.id || '',
          snapshot.tournament.name || '',
          snapshot.tournament.season || '',
          snapshot.tournament.location || '',
          snapshot.tournament.dates || '',
          snapshot.tournament.prizePool || '',
          snapshot.tournament.format || 'GROUP_PLAYOFFS',
          snapshot.tournament.advancementRuleText || '',
          JSON.stringify(cleanBrandingObj),
          JSON.stringify(sortedMapPool),
          nowIso,
        );

      this.db.prepare('DELETE FROM groups').run();
      const insertGroup = this.db.prepare(
        `INSERT INTO groups (id, tournament_id, name, team_ids_json, advance_count, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      snapshot.tournament.groups.forEach((g, idx) => {
        insertGroup.run(
          g.id,
          snapshot.tournament.id || '',
          g.name,
          JSON.stringify(g.teamIds),
          g.advanceCount,
          idx,
        );
      });

      this.db.prepare('DELETE FROM teams').run();
      const insertTeam = this.db.prepare(
        `INSERT INTO teams (id, name, short_name, display_short_name, logo_url, logo_color_mode, logo_bg_color, primary_color, country)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const t of snapshot.teams) {
        const normalized = normalizeTeamMetadata(t);
        insertTeam.run(
          normalized.id,
          normalized.name,
          normalized.shortName,
          normalized.displayShortName ?? '',
          normalized.logoUrl,
          normalized.logoColorMode ?? null,
          normalized.logoBgColor ?? null,
          normalized.primaryColor,
          normalized.country,
        );
      }

      this.db.prepare('DELETE FROM players').run();
      const insertPlayer = this.db.prepare(
        `INSERT INTO players (steam_id64, additional_steam_ids_json, alias, real_name, team_id, country, avatar_url, avatar_framing, vdo_ninja_url, role, t_subrole, ct_subrole, signature_weapon, stat_adr, stat_kd, stat_hs_percent, stat_kills, stat_deaths, stat_headshots, stat_damage, stat_rounds_played, stat_weapon_kills_json, stat_rating, stat_kast, stat_multi_kills, stat_opening_kills, stat_clutches)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const deduplicatedPlayers = deduplicatePlayersByName(snapshot.players ?? []);
      for (const p of deduplicatedPlayers) {
        const persistedCountry = (p.countryCode ?? p.country ?? '').trim().toLowerCase();
        const persistedVdoNinja =
          typeof p.vdoNinjaUrl === 'string' && p.vdoNinjaUrl.trim() && !/^(javascript|data|blob|file):/i.test(p.vdoNinjaUrl.trim())
            ? p.vdoNinjaUrl.trim()
            : null;
        const additionalIds = normalizeAdditionalSteamId64s(p.additionalSteamId64s, p.steamId64);
        insertPlayer.run(
          p.steamId64,
          additionalIds.length > 0 ? JSON.stringify(additionalIds) : null,
          p.alias,
          p.realName,
          p.teamId ?? '',
          persistedCountry,
          p.avatarUrl && !/^blob:/i.test(p.avatarUrl.trim()) ? p.avatarUrl.trim() : '',
          serializePlayerAvatarFraming(p.avatarFraming),
          persistedVdoNinja,
          p.role,
          p.tSubrole ?? null,
          p.ctSubrole ?? null,
          p.signatureWeapon ?? null,
          p.statAdr ?? null,
          p.statKd ?? null,
          p.statHsPercent ?? null,
          p.statKills ?? null,
          p.statDeaths ?? null,
          p.statHeadshots ?? null,
          p.statDamage ?? null,
          p.statRoundsPlayed ?? null,
          p.statWeaponKills ? JSON.stringify(p.statWeaponKills) : null,
          p.statRating ?? null,
          p.statKast ?? null,
          p.statMultiKills ?? null,
          p.statOpeningKills ?? null,
          p.statClutches ?? null,
        );
      }

      this.db.prepare('DELETE FROM fixtures').run();
      const insertFixture = this.db.prepare(
        `INSERT INTO fixtures (id, team_a_id, team_b_id, scheduled_at, series_format, stage_subtitle, stage_group, broadcast_headline, status, score_a, score_b, rounds_a, rounds_b)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const f of snapshot.fixtures) {
        insertFixture.run(
          f.id,
          f.teamAId,
          f.teamBId,
          f.scheduledAt,
          f.seriesFormat,
          f.stageSubtitle,
          f.stageGroup ?? null,
          f.broadcastHeadline,
          f.status,
          f.scoreA ?? null,
          f.scoreB ?? null,
          f.roundsA ?? null,
          f.roundsB ?? null,
        );
      }

      this.db.prepare('DELETE FROM veto_maps').run();
      const insertVeto = this.db.prepare(
        `INSERT INTO veto_maps (id, match_id, map_name, action, team_id, status, score_a, score_b, side_pick, side_pick_team_id, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      snapshot.matchConfig.vetoSteps.forEach((v, idx) => {
        insertVeto.run(
          v.id,
          snapshot.activeFixtureId ?? 'current',
          v.mapName,
          v.action,
          v.teamId ?? null,
          v.status,
          v.scoreA ?? null,
          v.scoreB ?? null,
          v.sidePick ?? null,
          v.sidePickTeamId ?? null,
          idx,
        );
      });

      this.db.prepare('DELETE FROM director_settings').run();
      this.db
        .prepare(
          `INSERT INTO director_settings (id, active_scene, active_fixture_id, match_config_json, overlay_flags_json, break_timer_json, auto_director_json, scene_settings_json, fixtures_scene_json, audio_config_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'primary',
          sanitizeBroadcastScene(snapshot.activeScene),
          snapshot.activeFixtureId ?? null,
          JSON.stringify(snapshot.matchConfig),
          JSON.stringify(snapshot.overlayFlags),
          JSON.stringify(snapshot.breakTimer),
          JSON.stringify(snapshot.autoDirector),
          JSON.stringify(sanitizeSceneSettings(snapshot.sceneSettings)),
          JSON.stringify(sanitizeFixturesSceneConfig(snapshot.fixturesScene)),
          JSON.stringify(snapshot.audioConfig),
          nowIso,
        );
    });

    return this.getState();
  }

  public hasAnyData(): boolean {
    const counts = this.db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM teams) AS teamsCnt,
          (SELECT COUNT(*) FROM players) AS playersCnt,
          (SELECT COUNT(*) FROM fixtures) AS fixturesCnt,
          (SELECT COUNT(*) FROM groups) AS groupsCnt,
          (SELECT COUNT(*) FROM veto_maps) AS vetoCnt,
          (SELECT COUNT(*) FROM tournaments WHERE TRIM(name) != '') AS namedTourneysCnt`,
      )
      .get() as {
      teamsCnt: number;
      playersCnt: number;
      fixturesCnt: number;
      groupsCnt: number;
      vetoCnt: number;
      namedTourneysCnt: number;
    };
    if (
      counts.teamsCnt > 0 ||
      counts.playersCnt > 0 ||
      counts.fixturesCnt > 0 ||
      counts.groupsCnt > 0 ||
      counts.vetoCnt > 0 ||
      counts.namedTourneysCnt > 0
    ) {
      return true;
    }

    const mediaRow = this.db
      .prepare(
        `SELECT
          (SELECT branding_json FROM tournaments LIMIT 1) AS brandingJson,
          (SELECT audio_config_json FROM director_settings WHERE id = 'primary') AS audioJson`,
      )
      .get() as { brandingJson?: string | null; audioJson?: string | null } | undefined;

    if (mediaRow?.brandingJson) {
      try {
        const b = JSON.parse(mediaRow.brandingJson) as Partial<StageXDatabaseSnapshot['branding']>;
        if (
          Boolean(b.organizerLogoUrl?.trim()) ||
          Boolean(b.keyArtUrl?.trim()) ||
          Boolean(b.sponsorLogoUrl?.trim()) ||
          Boolean(b.brollVideoUrl?.trim()) ||
          (Array.isArray(b.sponsorLogos) && b.sponsorLogos.length > 0) ||
          (Array.isArray(b.brollPlaylist) && b.brollPlaylist.length > 0)
        ) {
          return true;
        }
      } catch {
        // Ignore malformed branding JSON
      }
    }

    if (mediaRow?.audioJson) {
      try {
        const a = JSON.parse(mediaRow.audioJson) as Partial<StageXDatabaseSnapshot['audioConfig']>;
        const hasCustomTrack =
          Array.isArray(a.tracks) &&
          a.tracks.some((t) => t && !String(t.id ?? '').startsWith('builtin-'));
        if (Boolean(a.stingerVideoUrl?.trim()) || hasCustomTrack) {
          return true;
        }
      } catch {
        // Ignore malformed audio JSON
      }
    }

    return false;
  }

  public getActiveProfileId(): string | null {
    const row = this.db
      .prepare("SELECT value FROM app_meta WHERE key = 'active_profile_id'")
      .get() as { value: string } | undefined;
    const val = row?.value?.trim();
    return val ? val : null;
  }

  public setActiveProfileId(profileId: string | null): void {
    if (!profileId || !profileId.trim()) {
      this.db.prepare("DELETE FROM app_meta WHERE key = 'active_profile_id'").run();
      return;
    }
    this.db
      .prepare(
        `INSERT INTO app_meta (key, value) VALUES ('active_profile_id', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(profileId.trim());
  }

  public listTournamentProfiles(): TournamentProfileSummary[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, description, snapshot_json, created_at, updated_at
         FROM tournament_profiles
         ORDER BY updated_at DESC, created_at DESC`,
      )
      .all() as Array<{
      id: string;
      name: string;
      description: string;
      snapshot_json: string;
      created_at: string;
      updated_at: string;
    }>;

    const summaries: TournamentProfileSummary[] = [];
    for (const row of rows) {
      try {
        const snapshot = JSON.parse(row.snapshot_json) as StageXDatabaseSnapshot;
        summaries.push(
          summarizeTournamentProfile({
            id: row.id,
            name: row.name,
            description: row.description,
            snapshot,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          }),
        );
      } catch {
        // Skip malformed profile rows
      }
    }
    return summaries;
  }

  public getTournamentProfile(id: string): TournamentProfileRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, name, description, snapshot_json, match_history_json, created_at, updated_at
         FROM tournament_profiles WHERE id = ?`,
      )
      .get(id) as
      | {
          id: string;
          name: string;
          description: string;
          snapshot_json: string;
          match_history_json: string | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!row) return null;
    try {
      const snapshot = JSON.parse(row.snapshot_json) as StageXDatabaseSnapshot;
      let matchHistory: MatchHistoryDatabase | undefined;
      if (row.match_history_json) {
        try {
          matchHistory = sanitizeMatchHistoryDatabase(JSON.parse(row.match_history_json));
        } catch {
          matchHistory = createEmptyMatchHistoryDatabase();
        }
      }
      const summary = summarizeTournamentProfile({
        id: row.id,
        name: row.name,
        description: row.description,
        snapshot,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });
      return {
        ...summary,
        snapshot,
        matchHistory,
      };
    } catch {
      return null;
    }
  }

  public upsertTournamentProfile(params: {
    id: string;
    name: string;
    description?: string;
    snapshot: StageXDatabaseSnapshot;
    matchHistory?: MatchHistoryDatabase;
    createdAt?: string;
    updatedAt?: string;
  }): TournamentProfileSummary {
    const existing = this.db
      .prepare('SELECT created_at FROM tournament_profiles WHERE id = ?')
      .get(params.id) as { created_at: string } | undefined;
    const nowIso = params.updatedAt ?? new Date().toISOString();
    const createdAt = existing?.created_at ?? params.createdAt ?? nowIso;
    const cleanName = (params.name || params.snapshot.tournament?.name || 'Untitled Tournament').trim();
    const cleanDesc = (params.description ?? '').trim();

    this.db
      .prepare(
        `INSERT INTO tournament_profiles (id, name, description, snapshot_json, match_history_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           snapshot_json = excluded.snapshot_json,
           match_history_json = excluded.match_history_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        params.id,
        cleanName,
        cleanDesc,
        JSON.stringify(params.snapshot),
        params.matchHistory ? JSON.stringify(params.matchHistory) : null,
        createdAt,
        nowIso,
      );

    return summarizeTournamentProfile({
      id: params.id,
      name: cleanName,
      description: cleanDesc,
      snapshot: params.snapshot,
      createdAt,
      updatedAt: nowIso,
    });
  }

  public updateTournamentProfileMeta(
    id: string,
    patch: { name?: string; description?: string },
  ): TournamentProfileSummary | null {
    const existing = this.getTournamentProfile(id);
    if (!existing) return null;
    const nextName =
      typeof patch.name === 'string' && patch.name.trim()
        ? patch.name.trim()
        : existing.name;
    const nextDescription =
      typeof patch.description === 'string' ? patch.description.trim() : existing.description;
    const nowIso = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE tournament_profiles
         SET name = ?, description = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextName, nextDescription, nowIso, id);

    return summarizeTournamentProfile({
      id,
      name: nextName,
      description: nextDescription,
      snapshot: existing.snapshot,
      createdAt: existing.createdAt,
      updatedAt: nowIso,
    });
  }

  public deleteTournamentProfile(id: string): boolean {
    const res = this.db.prepare('DELETE FROM tournament_profiles WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  public getProfilesPayload(): TournamentProfilesPayload {
    const profiles = this.listTournamentProfiles();
    let activeProfileId = this.getActiveProfileId();
    if (activeProfileId && !profiles.some((p) => p.id === activeProfileId)) {
      activeProfileId = profiles[0]?.id ?? null;
      this.setActiveProfileId(activeProfileId);
    }
    return { activeProfileId, profiles };
  }

  public ensureDefaultProfile(
    currentSnapshot: StageXDatabaseSnapshot,
    currentMatchHistory?: MatchHistoryDatabase,
  ): TournamentProfilesPayload {
    const existing = this.listTournamentProfiles();
    if (existing.length === 0) {
      const defaultName =
        (currentSnapshot.tournament?.name || '').trim() ||
        (currentSnapshot.branding?.tournamentTitle || '').trim() ||
        'Default Tournament';
      const defaultId = createTournamentProfileId(defaultName);
      this.upsertTournamentProfile({
        id: defaultId,
        name: defaultName,
        description: (currentSnapshot.tournament?.season || '').trim(),
        snapshot: currentSnapshot,
        matchHistory: currentMatchHistory ?? createEmptyMatchHistoryDatabase(),
      });
      this.setActiveProfileId(defaultId);
      return this.getProfilesPayload();
    }

    const activeId = this.getActiveProfileId();
    if (!activeId || !existing.some((p) => p.id === activeId)) {
      this.setActiveProfileId(existing[0].id);
    }
    return this.getProfilesPayload();
  }

  public getAppMetaValue(key: string): string | null {
    const cleanKey = key.trim();
    if (!cleanKey) return null;
    const row = this.db
      .prepare('SELECT value FROM app_meta WHERE key = ?')
      .get(cleanKey) as { value: string } | undefined;
    return row?.value ?? null;
  }

  public setAppMetaValue(key: string, value: string | null): void {
    const cleanKey = key.trim();
    if (!cleanKey) return;
    if (!value || !value.trim()) {
      this.db.prepare('DELETE FROM app_meta WHERE key = ?').run(cleanKey);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO app_meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(cleanKey, value.trim());
  }

  public close(): void {
    this.db.close();
  }
}
