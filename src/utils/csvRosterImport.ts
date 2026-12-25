import type { LogoColorMode, PlayerMetadata, TeamMetadata } from '../types/stagex';
import {
  normalizeCtSideSubrole,
  normalizePlayerRole,
  normalizeTSideSubrole,
} from './playerRoles';
import {
  deriveDefaultTeamShortName,
  normalizeHexColor,
  normalizeTeamMetadata,
} from './stagexLogic';
import {
  deduplicatePlayersByName,
  getAllPlayerSteamId64s,
  normalizeAdditionalSteamId64s,
  normalizePlayerMatchName,
} from './playerMatcher';

export const STAGEX_TEAMS_CSV_HEADERS = [
  'team_tag',
  'team_name',
  'display_short_name',
  'country',
  'accent_color',
  'logo_url',
  'logo_tint',
] as const;

export const STAGEX_PLAYERS_CSV_HEADERS = [
  'team_tag',
  'player_alias',
  'real_name',
  'steamid64',
  'country',
  'role',
  'slot',
  'avatar_url',
] as const;

export const STAGEX_ROSTER_CSV_HEADERS = [
  'record_type',
  'team_tag',
  'team_name',
  'accent_color',
  'logo_url',
  'logo_tint',
  'player_alias',
  'steamid64',
  'slot',
  'avatar_url',
] as const;

export const STAGEX_TEAMS_CSV_FILENAME = 'stagex_teams.csv';
export const STAGEX_PLAYERS_CSV_FILENAME = 'stagex_players.csv';
export const STAGEX_ROSTER_CSV_FILENAME = 'stagex_roster.csv';

export type CsvImportMode = 'all' | 'teams' | 'players';

export type DetectedCsvFormat = 'UNIFIED' | 'TEAMS_ONLY' | 'PLAYERS_ONLY' | 'INVALID';

export interface CsvRosterImportResult {
  format: DetectedCsvFormat;
  nextTeams: TeamMetadata[];
  nextPlayers: PlayerMetadata[];
  importedTeamsCount: number;
  importedPlayersCount: number;
  warnings: string[];
  errors: string[];
  summaryText: string;
}

/**
 * Generates a ready-to-edit standalone Teams CSV template (`stagex_teams.csv`).
 */
export function buildTeamsCsvTemplate(): string {
  const rows: string[][] = [
    [...STAGEX_TEAMS_CSV_HEADERS],
    ['ALPH', 'Alpha Esports', 'ALPHA', 'eu', '#00D2FF', '', 'white'],
    ['BRVO', 'Bravo Gaming', 'BRAVO', 'us', '#FFB800', '', 'original'],
  ];
  return `${rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n')}\n`;
}

/**
 * Generates a ready-to-edit standalone Players CSV template (`stagex_players.csv`).
 */
export function buildPlayersCsvTemplate(): string {
  const rows: string[][] = [
    [...STAGEX_PLAYERS_CSV_HEADERS],
    ['ALPH', 'Kestrel', 'Alex Kestrel', '76561198000000001', 'fr', 'AWPer', '1', ''],
    ['ALPH', 'Vortex', 'Liam Vortex', '76561198000000002', 'dk', 'IGL', '2', ''],
    ['ALPH', 'Cipher', 'Noah Cipher', '76561198000000003', 'se', 'Entry Fragger', '3', ''],
    ['ALPH', 'Nox', 'Erik Nox', '76561198000000004', 'fi', 'Rifler', '4', ''],
    ['ALPH', 'Rift', 'Marek Rift', '76561198000000005', 'pl', 'Anchor', '5', ''],
    ['BRVO', 'Atlas', 'Owen Atlas', '76561198000000006', 'us', 'AWPer', '1', ''],
    ['BRVO', 'Pulse', 'Cole Pulse', '76561198000000007', 'ca', 'IGL', '2', ''],
    ['BRVO', 'Zenith', 'Lucas Zenith', '76561198000000008', 'br', 'Entry Fragger', '3', ''],
    ['BRVO', 'Drift', 'Mateo Drift', '76561198000000009', 'ar', 'Lurker', '4', ''],
    ['BRVO', 'Echo', 'Ethan Echo', '76561198000000010', 'gb', 'Rifler', '5', ''],
  ];
  return `${rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n')}\n`;
}

function serializeCsvLogoTint(mode?: LogoColorMode): string {
  if (mode === 'MONO_WHITE') return 'white';
  if (mode === 'MONO_BLACK') return 'black';
  return 'original';
}

/**
 * Exports registered teams to standalone `stagex_teams.csv` format.
 */
export function exportTeamsToCsv(teams: ReadonlyArray<TeamMetadata>): string {
  const rows: string[][] = [[...STAGEX_TEAMS_CSV_HEADERS]];
  for (const team of teams) {
    rows.push([
      team.shortName || '',
      team.name || '',
      team.displayShortName || deriveDefaultTeamShortName(team.name || '', team.shortName || ''),
      team.country || '',
      team.primaryColor || '#00D2FF',
      team.logoUrl || '',
      serializeCsvLogoTint(team.logoColorMode),
    ]);
  }
  return `${rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n')}\n`;
}

/**
 * Exports registered players to standalone `stagex_players.csv` format,
 * resolving each player's `team_tag` from the registered teams directory.
 */
export function exportPlayersToCsv(
  players: ReadonlyArray<PlayerMetadata>,
  teams: ReadonlyArray<TeamMetadata>,
): string {
  const tagByTeamId = new Map<string, string>();
  teams.forEach((t) => tagByTeamId.set(t.id, t.shortName));
  const slotCounterByTeam = new Map<string, number>();

  const rows: string[][] = [[...STAGEX_PLAYERS_CSV_HEADERS]];
  for (const player of players) {
    const teamTag = player.teamId ? tagByTeamId.get(player.teamId) ?? '' : '';
    let slotStr = '';
    if (player.teamId) {
      const nextSlot = (slotCounterByTeam.get(player.teamId) ?? 0) + 1;
      slotCounterByTeam.set(player.teamId, nextSlot);
      if (nextSlot <= 5) {
        slotStr = String(nextSlot);
      }
    }
    rows.push([
      teamTag,
      player.alias || '',
      player.realName || '',
      player.steamId64 || '',
      (player.countryCode || player.country || '').toLowerCase(),
      player.role || 'Rifler',
      slotStr,
      player.avatarUrl || '',
    ]);
  }
  return `${rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n')}\n`;
}

/**
 * Generates a ready-to-edit CSV template in StageX's legacy unified schema
 * (`stagex_roster.csv`), demonstrating both `team` and `player` rows.
 */
export function buildNativeRosterCsvTemplate(): string {
  const rows: string[][] = [
    [...STAGEX_ROSTER_CSV_HEADERS],
    ['team', 'ALPH', 'Alpha Esports', '#00D2FF', '', 'white', '', '', '', ''],
    ['team', 'BRVO', 'Bravo Gaming', '#FFB800', '', 'original', '', '', '', ''],
    ['player', 'ALPH', '', '', '', '', 'Kestrel', '76561198000000001', '1', ''],
    ['player', 'ALPH', '', '', '', '', 'Vortex', '76561198000000002', '2', ''],
    ['player', 'ALPH', '', '', '', '', 'Cipher', '76561198000000003', '3', ''],
    ['player', 'ALPH', '', '', '', '', 'Nox', '76561198000000004', '4', ''],
    ['player', 'ALPH', '', '', '', '', 'Rift', '76561198000000005', '5', ''],
    ['player', 'BRVO', '', '', '', '', 'Atlas', '76561198000000006', '1', ''],
    ['player', 'BRVO', '', '', '', '', 'Pulse', '76561198000000007', '2', ''],
    ['player', 'BRVO', '', '', '', '', 'Zenith', '76561198000000008', '3', ''],
    ['player', 'BRVO', '', '', '', '', 'Drift', '76561198000000009', '4', ''],
    ['player', 'BRVO', '', '', '', '', 'Echo', '76561198000000010', '5', ''],
  ];

  return `${rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n')}\n`;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * RFC-4180 compliant CSV parser handling quoted/unquoted values, escaped quotes (""),
 * UTF-8 BOM, CRLF/LF line endings, and semicolon fallback when headers use semicolons.
 */
export function parseCsvMatrix(rawCsv: string): string[][] {
  const cleaned = rawCsv.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  const firstNewlineIdx = cleaned.search(/\r?\n|\r/);
  const firstLine = firstNewlineIdx === -1 ? cleaned : cleaned.slice(0, firstNewlineIdx);
  const delimiter = !firstLine.includes(',') && firstLine.includes(';') ? ';' : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
      continue;
    }
    if (ch === '\r') {
      if (cleaned[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      continue;
    }
    if (ch === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      continue;
    }
    currentField += ch;
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim() !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Validates a SteamID64 strictly as an exact 17-digit string so precision is never lost
 * to IEEE-754 floating-point or Excel scientific-notation rounding.
 */
export function validateCsvSteamId64(
  raw: string,
): { ok: true; steamId64: string } | { ok: false; error: string } {
  let clean = (raw ?? '').trim();
  if (!clean) {
    return { ok: false, error: 'steamid64 is required.' };
  }

  // Unwrap safe Excel text formula wrappers such as ="76561198000000001"
  const excelTextMatch = /^="(\d+)"$/.exec(clean);
  if (excelTextMatch) {
    clean = excelTextMatch[1];
  } else if (clean.startsWith("'")) {
    clean = clean.slice(1).trim();
  }

  if (/[eE][+-]?\d+/.test(clean) || /[.,]/.test(clean)) {
    return {
      ok: false,
      error: `SteamID64 "${raw.trim()}" appears rounded in scientific/decimal notation; format the column as Text to preserve all 17 digits.`,
    };
  }

  if (!/^\d{17}$/.test(clean)) {
    return {
      ok: false,
      error: `SteamID64 "${raw.trim()}" must be an exact 17-digit number.`,
    };
  }

  return { ok: true, steamId64: clean };
}

export function parseCsvLogoTint(raw: string): LogoColorMode {
  const norm = (raw ?? '').trim().toLowerCase();
  if (norm === 'white' || norm === 'mono_white' || norm === 'monochrome_white') {
    return 'MONO_WHITE';
  }
  if (norm === 'black' || norm === 'mono_black' || norm === 'monochrome_black') {
    return 'MONO_BLACK';
  }
  return 'ORIGINAL';
}

function normalizeTeamTag(raw: string): string {
  return (raw ?? '').trim().toUpperCase().slice(0, 4);
}

function detectFormatFromHeaders(headers: string[]): DetectedCsvFormat {
  const set = new Set(headers);
  if (set.has('record_type')) {
    return 'UNIFIED';
  }
  const hasPlayerFields = set.has('steamid64') && set.has('player_alias');
  const hasTeamFields = set.has('team_tag') || set.has('team_name');

  if (hasPlayerFields) return 'PLAYERS_ONLY';
  if (hasTeamFields) return 'TEAMS_ONLY';
  return 'INVALID';
}

export function formatCsvImportSummary(
  teamsCount: number,
  playersCount: number,
  mode: CsvImportMode = 'all',
): string {
  const teamLabel = teamsCount === 1 ? 'team' : 'teams';
  const playerLabel = playersCount === 1 ? 'player' : 'players';
  if (mode === 'teams') {
    return `${teamsCount} ${teamLabel} imported`;
  }
  if (mode === 'players') {
    return `${playersCount} ${playerLabel} imported`;
  }
  return `${teamsCount} ${teamLabel}, ${playersCount} ${playerLabel} imported`;
}

/**
 * Parses standalone `stagex_teams.csv`, standalone `stagex_players.csv`, or legacy unified CSV (`stagex_roster.csv`)
 * into merged `TeamMetadata[]` and `PlayerMetadata[]`, preserving existing IDs/stats and ordering
 * slotted players `1-5` per team.
 * Pass `mode = 'teams'` or `mode = 'players'` to restrict import strictly to that domain.
 */
export function parseAndPlanCsvRosterImport(
  rawCsv: string,
  existingTeams: ReadonlyArray<TeamMetadata>,
  existingPlayers: ReadonlyArray<PlayerMetadata>,
  mode: CsvImportMode = 'all',
): CsvRosterImportResult {
  const matrix = parseCsvMatrix(rawCsv);
  if (matrix.length === 0) {
    return {
      format: 'INVALID',
      nextTeams: [...existingTeams],
      nextPlayers: [...existingPlayers],
      importedTeamsCount: 0,
      importedPlayersCount: 0,
      warnings: [],
      errors: ['CSV file is empty.'],
      summaryText: formatCsvImportSummary(0, 0, mode),
    };
  }

  const rawHeaders = matrix[0].map((h) => h.trim().toLowerCase());
  const format = detectFormatFromHeaders(rawHeaders);

  if (format === 'INVALID') {
    const expectedHeaders =
      mode === 'teams'
        ? STAGEX_TEAMS_CSV_HEADERS
        : mode === 'players'
          ? STAGEX_PLAYERS_CSV_HEADERS
          : STAGEX_ROSTER_CSV_HEADERS;
    return {
      format: 'INVALID',
      nextTeams: [...existingTeams],
      nextPlayers: [...existingPlayers],
      importedTeamsCount: 0,
      importedPlayersCount: 0,
      warnings: [],
      errors: [`Unrecognized CSV headers. Expected: ${expectedHeaders.join(',')}`],
      summaryText: formatCsvImportSummary(0, 0, mode),
    };
  }

  if (mode === 'teams' && format === 'PLAYERS_ONLY') {
    return {
      format: 'INVALID',
      nextTeams: [...existingTeams],
      nextPlayers: [...existingPlayers],
      importedTeamsCount: 0,
      importedPlayersCount: 0,
      warnings: [],
      errors: [
        'This file is a Players CSV. Please import it on the Players tab instead.',
      ],
      summaryText: formatCsvImportSummary(0, 0, mode),
    };
  }

  if (mode === 'players' && format === 'TEAMS_ONLY') {
    return {
      format: 'INVALID',
      nextTeams: [...existingTeams],
      nextPlayers: [...existingPlayers],
      importedTeamsCount: 0,
      importedPlayersCount: 0,
      warnings: [],
      errors: [
        'This file is a Teams CSV. Please import it on the Teams tab instead.',
      ],
      summaryText: formatCsvImportSummary(0, 0, mode),
    };
  }

  const colIdx = new Map<string, number>();
  rawHeaders.forEach((h, idx) => {
    if (h && !colIdx.has(h)) colIdx.set(h, idx);
  });

  const getCell = (row: string[], header: string): string => {
    const idx = colIdx.get(header);
    if (idx === undefined || idx >= row.length) return '';
    return (row[idx] ?? '').trim();
  };

  const warnings: string[] = [];
  const errors: string[] = [];

  interface PendingTeamRow {
    rowNumber: number;
    tag: string;
    name: string;
    displayShortNameRaw: string;
    countryRaw: string;
    accentColorRaw: string;
    logoUrlRaw: string;
    logoTintRaw: string;
  }

  interface PendingPlayerRow {
    rowNumber: number;
    teamTag: string;
    alias: string;
    realNameRaw: string;
    steamIdRaw: string;
    additionalSteamIdsRaw: string;
    countryRaw: string;
    slotRaw: string;
    avatarUrlRaw: string;
    roleRaw: string;
    tSubroleRaw: string;
    ctSubroleRaw: string;
  }

  const pendingTeams: PendingTeamRow[] = [];
  const pendingPlayers: PendingPlayerRow[] = [];
  let skippedUnifiedPlayerRows = 0;
  let skippedUnifiedTeamRows = 0;

  for (let i = 1; i < matrix.length; i += 1) {
    const row = matrix[i];
    const rowNumber = i + 1;

    if (format === 'TEAMS_ONLY') {
      pendingTeams.push({
        rowNumber,
        tag: normalizeTeamTag(getCell(row, 'team_tag')),
        name: getCell(row, 'team_name'),
        displayShortNameRaw: getCell(row, 'display_short_name') || getCell(row, 'short_name'),
        countryRaw: getCell(row, 'country') || getCell(row, 'country_code'),
        accentColorRaw: getCell(row, 'accent_color'),
        logoUrlRaw: getCell(row, 'logo_url'),
        logoTintRaw: getCell(row, 'logo_tint'),
      });
      continue;
    }

    if (format === 'PLAYERS_ONLY') {
      pendingPlayers.push({
        rowNumber,
        teamTag: normalizeTeamTag(getCell(row, 'team_tag')),
        alias: getCell(row, 'player_alias'),
        realNameRaw: getCell(row, 'real_name'),
        steamIdRaw: getCell(row, 'steamid64'),
        additionalSteamIdsRaw:
          getCell(row, 'additional_steamids') || getCell(row, 'alt_steamids'),
        countryRaw: getCell(row, 'country') || getCell(row, 'country_code'),
        slotRaw: getCell(row, 'slot'),
        avatarUrlRaw: getCell(row, 'avatar_url'),
        roleRaw: getCell(row, 'role'),
        tSubroleRaw: getCell(row, 't_subrole'),
        ctSubroleRaw: getCell(row, 'ct_subrole'),
      });
      continue;
    }

    const recordType = getCell(row, 'record_type').toLowerCase();
    if (recordType === 'team') {
      if (mode === 'players') {
        skippedUnifiedTeamRows += 1;
        continue;
      }
      pendingTeams.push({
        rowNumber,
        tag: normalizeTeamTag(getCell(row, 'team_tag')),
        name: getCell(row, 'team_name'),
        displayShortNameRaw: getCell(row, 'display_short_name') || getCell(row, 'short_name'),
        countryRaw: getCell(row, 'country') || getCell(row, 'country_code'),
        accentColorRaw: getCell(row, 'accent_color'),
        logoUrlRaw: getCell(row, 'logo_url'),
        logoTintRaw: getCell(row, 'logo_tint'),
      });
    } else if (recordType === 'player') {
      if (mode === 'teams') {
        skippedUnifiedPlayerRows += 1;
        continue;
      }
      pendingPlayers.push({
        rowNumber,
        teamTag: normalizeTeamTag(getCell(row, 'team_tag')),
        alias: getCell(row, 'player_alias'),
        realNameRaw: getCell(row, 'real_name'),
        steamIdRaw: getCell(row, 'steamid64'),
        additionalSteamIdsRaw:
          getCell(row, 'additional_steamids') || getCell(row, 'alt_steamids'),
        countryRaw: getCell(row, 'country') || getCell(row, 'country_code'),
        slotRaw: getCell(row, 'slot'),
        avatarUrlRaw: getCell(row, 'avatar_url'),
        roleRaw: getCell(row, 'role'),
        tSubroleRaw: getCell(row, 't_subrole'),
        ctSubroleRaw: getCell(row, 'ct_subrole'),
      });
    } else {
      errors.push(
        `Row ${rowNumber}: Unknown record_type "${recordType || '(empty)'}" (expected "team" or "player").`,
      );
    }
  }

  if (skippedUnifiedPlayerRows > 0) {
    warnings.push(
      `Skipped ${skippedUnifiedPlayerRows} player row${skippedUnifiedPlayerRows === 1 ? '' : 's'} — import players on the Players tab.`,
    );
  }
  if (skippedUnifiedTeamRows > 0) {
    warnings.push(
      `Skipped ${skippedUnifiedTeamRows} team row${skippedUnifiedTeamRows === 1 ? '' : 's'} — import teams on the Teams tab.`,
    );
  }

  // Pass 1: Upsert all teams by normalized shortName (team_tag)
  const workingTeams: TeamMetadata[] = existingTeams.map((t) => ({ ...t }));
  const teamIdByTag = new Map<string, string>();
  workingTeams.forEach((t) => {
    const key = t.shortName.trim().toUpperCase();
    if (key) teamIdByTag.set(key, t.id);
  });

  const importedTeamTags = new Set<string>();
  const nowBase = Date.now();
  let createdTeamCounter = 0;

  for (const row of pendingTeams) {
    if (!row.tag) {
      errors.push(`Row ${row.rowNumber}: team_tag is required for team records.`);
      continue;
    }

    let logoUrl = row.logoUrlRaw;
    if (logoUrl.startsWith('blob:')) {
      warnings.push(
        `Row ${row.rowNumber}: Skipped ephemeral blob: logo_url for team "${row.tag}".`,
      );
      logoUrl = '';
    }

    const existingTeamId = teamIdByTag.get(row.tag);
    const existingIdx = existingTeamId
      ? workingTeams.findIndex((t) => t.id === existingTeamId)
      : -1;
    const existing = existingIdx >= 0 ? workingTeams[existingIdx] : null;

    const cleanAccent = normalizeHexColor(
      row.accentColorRaw,
      existing?.primaryColor || '#00D2FF',
    );
    const cleanTint = row.logoTintRaw
      ? parseCsvLogoTint(row.logoTintRaw)
      : existing?.logoColorMode ?? 'ORIGINAL';
    const cleanName = row.name || existing?.name || row.tag;
    const resolvedId =
      existing?.id ??
      `team-csv-${row.tag.toLowerCase().replace(/[^a-z0-9]/g, '') || 't'}-${nowBase}-${createdTeamCounter++}`;

    const cleanDisplayShort = (
      row.displayShortNameRaw ||
      existing?.displayShortName ||
      deriveDefaultTeamShortName(cleanName, row.tag)
    ).toUpperCase();
    const cleanCountry = (row.countryRaw || existing?.country || 'eu').trim().toLowerCase();

    const mergedTeam = normalizeTeamMetadata({
      id: resolvedId,
      name: cleanName,
      shortName: row.tag,
      displayShortName: cleanDisplayShort,
      logoUrl: logoUrl || existing?.logoUrl || '',
      logoColorMode: cleanTint,
      logoBgColor: row.accentColorRaw ? cleanAccent : existing?.logoBgColor || cleanAccent,
      primaryColor: cleanAccent,
      country: cleanCountry,
    });

    if (existingIdx >= 0) {
      workingTeams[existingIdx] = mergedTeam;
    } else {
      workingTeams.push(mergedTeam);
    }
    teamIdByTag.set(row.tag, mergedTeam.id);
    importedTeamTags.add(row.tag);
  }

  // Pass 2: Validate and upsert all players linked by team_tag
  const workingPlayers: PlayerMetadata[] = existingPlayers.map((p) => ({ ...p }));
  const playerSlotBySteamId = new Map<string, number>();
  const importedSteamIds = new Set<string>();

  for (const row of pendingPlayers) {
    const idCheck = validateCsvSteamId64(row.steamIdRaw);
    if (!idCheck.ok) {
      errors.push(`Row ${row.rowNumber}: ${idCheck.error}`);
      continue;
    }
    if (!row.alias) {
      errors.push(
        `Row ${row.rowNumber}: player_alias is required for SteamID64 ${idCheck.steamId64}.`,
      );
      continue;
    }

    let parsedSlot: number | undefined;
    if (row.slotRaw) {
      const slotNum = Number.parseInt(row.slotRaw, 10);
      if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > 5 || String(slotNum) !== row.slotRaw) {
        warnings.push(
          `Row ${row.rowNumber}: Invalid slot "${row.slotRaw}" for "${row.alias}" (expected 1-5); slot order ignored.`,
        );
      } else {
        parsedSlot = slotNum;
      }
    }

    let resolvedTeamId = '';
    if (row.teamTag) {
      const matchedId = teamIdByTag.get(row.teamTag);
      if (matchedId) {
        resolvedTeamId = matchedId;
      } else {
        warnings.push(
          `Row ${row.rowNumber}: Team tag "${row.teamTag}" not found; "${row.alias}" imported as Unassigned.`,
        );
      }
    }

    const normIncomingAlias = normalizePlayerMatchName(row.alias);
    const existingIdx = workingPlayers.findIndex(
      (p) =>
        p.steamId64 === idCheck.steamId64 ||
        getAllPlayerSteamId64s(p).includes(idCheck.steamId64) ||
        (normIncomingAlias !== '' && normalizePlayerMatchName(p.alias) === normIncomingAlias),
    );
    const existing = existingIdx >= 0 ? workingPlayers[existingIdx] : null;
    const isNameCollisionMerge =
      Boolean(existing) &&
      existing!.steamId64 !== idCheck.steamId64 &&
      !getAllPlayerSteamId64s(existing!).includes(idCheck.steamId64);
    const resolvedPrimarySteamId = isNameCollisionMerge
      ? existing!.steamId64
      : idCheck.steamId64;

    let cleanAvatarUrl = row.avatarUrlRaw;
    if (cleanAvatarUrl.startsWith('blob:')) {
      warnings.push(
        `Row ${row.rowNumber}: Skipped ephemeral blob: avatar_url for player "${row.alias}".`,
      );
      cleanAvatarUrl = '';
    }
    const resolvedAvatarUrl = cleanAvatarUrl || existing?.avatarUrl || '';

    const resolvedRole = row.roleRaw
      ? normalizePlayerRole(row.roleRaw, existing?.role || 'Rifler')
      : existing?.role || 'Rifler';
    const resolvedTSubrole = row.tSubroleRaw
      ? normalizeTSideSubrole(row.tSubroleRaw)
      : existing?.tSubrole;
    const resolvedCtSubrole = row.ctSubroleRaw
      ? normalizeCtSideSubrole(row.ctSubroleRaw)
      : existing?.ctSubrole;

    const mergedAdditionalSteamIds = normalizeAdditionalSteamId64s(
      [
        ...(existing ? getAllPlayerSteamId64s(existing) : []),
        idCheck.steamId64,
        ...normalizeAdditionalSteamId64s(row.additionalSteamIdsRaw, resolvedPrimarySteamId),
      ],
      resolvedPrimarySteamId,
    );

    const cleanPlayerCountry = (row.countryRaw || existing?.countryCode || existing?.country || '')
      .trim()
      .toUpperCase();

    const mergedPlayer: PlayerMetadata = {
      steamId64: resolvedPrimarySteamId,
      ...(mergedAdditionalSteamIds.length > 0
        ? { additionalSteamId64s: mergedAdditionalSteamIds }
        : {}),
      alias: row.alias,
      realName: row.realNameRaw || existing?.realName || row.alias,
      teamId: resolvedTeamId || existing?.teamId || '',
      country: cleanPlayerCountry ? cleanPlayerCountry.toLowerCase() : existing?.country || '',
      ...(cleanPlayerCountry
        ? { countryCode: cleanPlayerCountry }
        : existing?.countryCode
          ? { countryCode: existing.countryCode }
          : {}),
      role: resolvedRole,
      ...(resolvedTSubrole ? { tSubrole: resolvedTSubrole } : {}),
      ...(resolvedCtSubrole ? { ctSubrole: resolvedCtSubrole } : {}),
      ...(resolvedAvatarUrl ? { avatarUrl: resolvedAvatarUrl } : {}),
      ...(existing?.avatarFraming ? { avatarFraming: existing.avatarFraming } : {}),
      ...(existing?.vdoNinjaUrl ? { vdoNinjaUrl: existing.vdoNinjaUrl } : {}),
      ...(existing?.signatureWeapon ? { signatureWeapon: existing.signatureWeapon } : {}),
      ...(existing?.statAdr !== undefined ? { statAdr: existing.statAdr } : {}),
      ...(existing?.statKd !== undefined ? { statKd: existing.statKd } : {}),
      ...(existing?.statHsPercent !== undefined
        ? { statHsPercent: existing.statHsPercent }
        : {}),
      ...(existing?.statKills !== undefined ? { statKills: existing.statKills } : {}),
      ...(existing?.statDeaths !== undefined ? { statDeaths: existing.statDeaths } : {}),
      ...(existing?.statHeadshots !== undefined
        ? { statHeadshots: existing.statHeadshots }
        : {}),
      ...(existing?.statDamage !== undefined ? { statDamage: existing.statDamage } : {}),
      ...(existing?.statRoundsPlayed !== undefined
        ? { statRoundsPlayed: existing.statRoundsPlayed }
        : {}),
      ...(existing?.statWeaponKills ? { statWeaponKills: existing.statWeaponKills } : {}),
      ...(existing?.statRating !== undefined ? { statRating: existing.statRating } : {}),
      ...(existing?.statKast !== undefined ? { statKast: existing.statKast } : {}),
      ...(existing?.statMultiKills !== undefined
        ? { statMultiKills: existing.statMultiKills }
        : {}),
      ...(existing?.statOpeningKills !== undefined
        ? { statOpeningKills: existing.statOpeningKills }
        : {}),
      ...(existing?.statClutches !== undefined ? { statClutches: existing.statClutches } : {}),
    };

    if (existingIdx >= 0) {
      workingPlayers[existingIdx] = mergedPlayer;
    } else {
      workingPlayers.push(mergedPlayer);
    }

    if (parsedSlot !== undefined) {
      playerSlotBySteamId.set(resolvedPrimarySteamId, parsedSlot);
    } else {
      playerSlotBySteamId.delete(resolvedPrimarySteamId);
    }
    importedSteamIds.add(resolvedPrimarySteamId);
  }

  const dedupedWorkingPlayers = deduplicatePlayersByName(workingPlayers);

  // Order imported slotted players (1-5) deterministically within each team so rosters & face-off match slot order
  const originalOrder = new Map<string, number>();
  dedupedWorkingPlayers.forEach((p, idx) => originalOrder.set(p.steamId64, idx));

  const nextPlayers = [...dedupedWorkingPlayers].sort((a, b) => {
    if (a.teamId === b.teamId) {
      const slotA = playerSlotBySteamId.get(a.steamId64);
      const slotB = playerSlotBySteamId.get(b.steamId64);
      if (slotA !== undefined && slotB !== undefined && slotA !== slotB) {
        return slotA - slotB;
      }
      if (slotA !== undefined && slotB === undefined) return -1;
      if (slotA === undefined && slotB !== undefined) return 1;
    }
    return (originalOrder.get(a.steamId64) ?? 0) - (originalOrder.get(b.steamId64) ?? 0);
  });

  const importedTeamsCount = importedTeamTags.size;
  const importedPlayersCount = importedSteamIds.size;

  return {
    format,
    nextTeams: workingTeams,
    nextPlayers,
    importedTeamsCount,
    importedPlayersCount,
    warnings,
    errors,
    summaryText: formatCsvImportSummary(importedTeamsCount, importedPlayersCount, mode),
  };
}
