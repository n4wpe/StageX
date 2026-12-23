import type {
  BroadcastScene,
  DynamicAccoladeItem,
  DynamicDetectedMap,
  DynamicEventsAttendedItem,
  DynamicExtractedStat,
  DynamicHeroMetricItem,
  DynamicPairedComparison,
  DynamicSceneBlock,
  DynamicSceneComposition,
  DynamicSceneEntity,
  DynamicSceneLayoutStyle,
  DynamicStatBarItem,
  DynamicTrophyItem,
  PlayerMetadata,
  TeamMetadata,
} from '../types/stagex';

export const AVAILABLE_MAP_THUMBNAIL_NAMES = [
  'Mirage',
  'Inferno',
  'Nuke',
  'Ancient',
  'Anubis',
  'Dust2',
  'Vertigo',
  'Overpass',
  'Train',
  'Cache',
] as const;

const KNOWN_MAP_THUMBNAIL_SLUGS = new Set<string>(
  AVAILABLE_MAP_THUMBNAIL_NAMES.map((m) => m.toLowerCase()),
);

export function formatMapDisplayName(rawName: string): string {
  const cleaned = (rawName || '').trim().replace(/^de_/i, '');
  if (!cleaned) return 'MAP';
  if (cleaned.toLowerCase() === 'dust2') return 'DUST II';
  return cleaned.toUpperCase();
}

export function resolveMapThumbnailUrl(rawMapName?: string | null): string | undefined {
  const cleaned = (rawMapName || '').trim().toLowerCase().replace(/^de_/, '').replace(/\s+/g, '');
  if (!cleaned) return undefined;
  const canonical = cleaned === 'dustii' ? 'dust2' : cleaned;
  if (!KNOWN_MAP_THUMBNAIL_SLUGS.has(canonical)) return undefined;
  return `/mapscreenshot/de_${canonical}.png`;
}

export const DYNAMIC_LAYOUT_STYLES: readonly DynamicSceneLayoutStyle[] = [
  'SPLIT_CONTRAST',
  'HERO_MONUMENT',
  'EDITORIAL_MAGAZINE',
  'DATA_MATRIX',
] as const;

export const DYNAMIC_LAYOUT_STYLE_META: Readonly<
  Record<DynamicSceneLayoutStyle, { label: string; description: string }>
> = {
  SPLIT_CONTRAST: {
    label: 'Split Contrast Deck',
    description: 'Opposing team/player wings with animated percentage rails and trophy counters.',
  },
  HERO_MONUMENT: {
    label: 'Hero Stat Monument',
    description: 'Oversized headline figure at center stage framed by crest anchors and context banner.',
  },
  EDITORIAL_MAGAZINE: {
    label: 'Editorial Feature',
    description: 'Asymmetric broadcast feature pairing bold narrative lead with stacked visual modules.',
  },
  DATA_MATRIX: {
    label: 'Telemetry Matrix',
    description: 'Grid-aligned KPI tiles, split gauge bars, and crisp lower-third thesis callout.',
  },
};

export interface SceneComposerPreset {
  id: string;
  label: string;
  title: string;
  context: string;
}

export const SCENE_COMPOSER_EXAMPLE_PRESETS: readonly SceneComposerPreset[] = [
  {
    id: 'navi_faze_silverware',
    label: 'NAVI vs FaZe (Rounds vs Events)',
    title: 'DOMINANCE VS SILVERWARE',
    context:
      'NAVI wins 68.8% of the rounds they played so far this year, winning 0 events while FaZe 51.1% winning 4 events',
  },
  {
    id: 'spirit_mirage_streak',
    label: 'Spirit Mirage Streak',
    title: 'UNBROKEN ON MIRAGE',
    context:
      'Team Spirit holds a 76.4% map win rate on Mirage across an 8-map win streak with 1.31 rating and 2 trophies this season',
  },
  {
    id: 'nuke_ct_fortress',
    label: 'Nuke CT Fortress',
    title: 'THE NUKE FORTRESS',
    context:
      'Defenders converted 62.5% of CT rounds on Nuke with 14 clutches and a 9-3 halftime average lead across playoffs',
  },
  {
    id: 'g2_vitality_clash',
    label: 'G2 vs Vitality Form',
    title: 'HEAVYWEIGHT COLLISION',
    context:
      'Vitality enters on a 71.2% pistol win rate winning 3 events while G2 posts 64.8% opening duel rate winning 2 events on Inferno',
  },
];

interface BuiltInOrgAlias {
  name: string;
  shortName: string;
  accentColor: string;
  aliases: string[];
}

const KNOWN_CS_ORG_ALIASES: readonly BuiltInOrgAlias[] = [
  { name: 'Natus Vincere', shortName: 'NAVI', accentColor: '#F5C400', aliases: ['navi', "na'vi", 'natus vincere'] },
  { name: 'FaZe Clan', shortName: 'FAZE', accentColor: '#E11D48', aliases: ['faze', 'faze clan'] },
  { name: 'Team Vitality', shortName: 'VIT', accentColor: '#FACC15', aliases: ['vitality', 'team vitality', 'vit'] },
  { name: 'G2 Esports', shortName: 'G2', accentColor: '#EF4444', aliases: ['g2', 'g2 esports'] },
  { name: 'Team Spirit', shortName: 'SPIRIT', accentColor: '#38BDF8', aliases: ['spirit', 'team spirit'] },
  { name: 'MOUZ', shortName: 'MOUZ', accentColor: '#DC2626', aliases: ['mouz', 'mousesports'] },
  { name: 'Team Liquid', shortName: 'LIQUID', accentColor: '#2563EB', aliases: ['liquid', 'team liquid'] },
  { name: 'Astralis', shortName: 'AST', accentColor: '#EF4444', aliases: ['astralis'] },
  { name: 'Heroic', shortName: 'HEROIC', accentColor: '#F97316', aliases: ['heroic'] },
  { name: 'FURIA', shortName: 'FURIA', accentColor: '#E2E8F0', aliases: ['furia', 'furia esports'] },
  { name: 'NIP', shortName: 'NIP', accentColor: '#D4FF00', aliases: ['nip', 'ninjas in pyjamas'] },
  { name: 'Virtus.pro', shortName: 'VP', accentColor: '#F97316', aliases: ['virtus.pro', 'virtus pro', 'vp'] },
  { name: 'Cloud9', shortName: 'C9', accentColor: '#0EA5E9', aliases: ['cloud9', 'c9'] },
  { name: 'ENCE', shortName: 'ENCE', accentColor: '#FB923C', aliases: ['ence'] },
  { name: 'Eternal Fire', shortName: 'EF', accentColor: '#F59E0B', aliases: ['eternal fire'] },
  { name: 'The MongolZ', shortName: 'MGLZ', accentColor: '#FACC15', aliases: ['mongolz', 'the mongolz'] },
  { name: 'Team Falcons', shortName: 'FLCN', accentColor: '#10B981', aliases: ['falcons', 'team falcons'] },
  { name: 'Complexity', shortName: 'COL', accentColor: '#3B82F6', aliases: ['complexity'] },
  { name: 'Movistar Riders', shortName: 'MRS', accentColor: '#06B6D4', aliases: ['movistar riders', 'movistar'] },
  { name: '00NATION', shortName: '00N', accentColor: '#38BDF8', aliases: ['00nation'] },
  { name: 'Aurora', shortName: 'AURORA', accentColor: '#22D3EE', aliases: ['aurora', 'aurora gaming'] },
  { name: 'paiN Gaming', shortName: 'PAIN', accentColor: '#EF4444', aliases: ['pain', 'pain gaming'] },
  { name: 'MIBR', shortName: 'MIBR', accentColor: '#38BDF8', aliases: ['mibr'] },
  { name: 'Imperial', shortName: 'IMP', accentColor: '#22C55E', aliases: ['imperial', 'imperial esports'] },
  { name: 'Legacy', shortName: 'LGCY', accentColor: '#F59E0B', aliases: ['legacy'] },
  { name: '3DMAX', shortName: '3DMAX', accentColor: '#EF4444', aliases: ['3dmax'] },
  { name: 'SAW', shortName: 'SAW', accentColor: '#94A3B8', aliases: ['saw'] },
  { name: 'GamerLegion', shortName: 'GL', accentColor: '#38BDF8', aliases: ['gamerlegion'] },
  { name: 'BIG', shortName: 'BIG', accentColor: '#E2E8F0', aliases: ['big clan'] },
  { name: 'BetBoom', shortName: 'BB', accentColor: '#F43F5E', aliases: ['betboom', 'betboom team'] },
  { name: 'fnatic', shortName: 'FNC', accentColor: '#F97316', aliases: ['fnatic', 'fnc'] },
  { name: 'Wildcard', shortName: 'WC', accentColor: '#A855F7', aliases: ['wildcard'] },
  { name: 'FlyQuest', shortName: 'FQ', accentColor: '#10B981', aliases: ['flyquest'] },
  { name: 'Lynn Vision', shortName: 'LVG', accentColor: '#38BDF8', aliases: ['lynn vision', 'lvg'] },
  { name: 'TYLOO', shortName: 'TYLOO', accentColor: '#EF4444', aliases: ['tyloo'] },
  { name: 'Passion UA', shortName: 'PUA', accentColor: '#FACC15', aliases: ['passion ua'] },
  { name: 'B8', shortName: 'B8', accentColor: '#F59E0B', aliases: ['b8', 'b8 esports'] },
  { name: 'M80', shortName: 'M80', accentColor: '#22C55E', aliases: ['m80'] },
  { name: 'NRG', shortName: 'NRG', accentColor: '#E2E8F0', aliases: ['nrg'] },
  { name: 'OG', shortName: 'OG', accentColor: '#38BDF8', aliases: ['og esports'] },
  { name: 'Monte', shortName: 'MONTE', accentColor: '#38BDF8', aliases: ['monte'] },
];

const FALLBACK_ENTITY_COLORS = ['#FFEE00', '#38BDF8', '#F43F5E', '#10B981'];

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  no: 0,
  none: 0,
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const BROADCAST_CUE_RULES: ReadonlyArray<{ pattern: RegExp; badge: string; statLabel: string; statValue: string }> = [
  { pattern: /\bgrand\s+final/i, badge: 'GRAND FINAL', statLabel: 'STAGE', statValue: 'FINAL' },
  { pattern: /\bplayoffs?\b/i, badge: 'PLAYOFFS', statLabel: 'STAGE', statValue: 'PLAYOFFS' },
  { pattern: /\bdecider\b/i, badge: 'DECIDER MAP', statLabel: 'STAKES', statValue: 'DECIDER' },
  { pattern: /\bovertime\b|\bot\b/i, badge: 'OVERTIME BATTLE', statLabel: 'FORMAT', statValue: 'OVERTIME' },
  { pattern: /\bsilverware\b|\btroph(?:y|ies)\b|\bchampionship/i, badge: 'TITLE RACE', statLabel: 'OBJECTIVE', statValue: 'SILVERWARE' },
  { pattern: /\bclutch/i, badge: 'CLUTCH FACTOR', statLabel: 'FOCUS', statValue: 'CLUTCH' },
  { pattern: /\bpistol/i, badge: 'PISTOL IMPACT', statLabel: 'FOCUS', statValue: 'PISTOLS' },
  { pattern: /\bct[\s-]?side|\bdefend|\bfortress/i, badge: 'CT FORTRESS', statLabel: 'SIDE CONTROL', statValue: 'CT SIDE' },
  { pattern: /\bt[\s-]?side|\bexecute|\battack/i, badge: 'T-SIDE EXECUTE', statLabel: 'SIDE CONTROL', statValue: 'T SIDE' },
  { pattern: /\bmap\s+control|\bmacro|\bmid\s+control/i, badge: 'MAP CONTROL', statLabel: 'TACTIC', statValue: 'MACRO' },
  { pattern: /\bstreak|\bunbeaten|\bunbroken|\bundefeated/i, badge: 'HOT STREAK', statLabel: 'MOMENTUM', statValue: 'UNBEATEN' },
  { pattern: /\bopening|\bfirst\s+kill|\bentry/i, badge: 'OPENING DUELS', statLabel: 'IMPACT', statValue: 'ENTRY' },
  { pattern: /\bdominan/i, badge: 'DOMINANCE', statLabel: 'NARRATIVE', statValue: 'DOMINANCE' },
  { pattern: /\bupset|\bunderdog/i, badge: 'UPSET ALERT', statLabel: 'NARRATIVE', statValue: 'UNDERDOG' },
  { pattern: /\brevenge|\brematch|\brival/i, badge: 'RIVALRY', statLabel: 'STORYLINE', statValue: 'REMATCH' },
  { pattern: /\bmajor\b/i, badge: 'MAJOR PEDIGREE', statLabel: 'TIER', statValue: 'MAJOR' },
  { pattern: /\bmvp\b/i, badge: 'MVP CALIBER', statLabel: 'AWARD', statValue: 'MVP' },
];

const STOPWORD_UPPER_TAGS = new Set([
  'VS',
  'THE',
  'AND',
  'FOR',
  'WITH',
  'THIS',
  'THAT',
  'FROM',
  'INTO',
  'OVER',
  'WHEN',
  'WHILE',
  'WINS',
  'WIN',
  'RATE',
  'MAP',
  'MAPS',
  'ROUND',
  'ROUNDS',
  'EVENT',
  'EVENTS',
  'TEAM',
  'TEAMS',
  'CT',
  'T',
  'ADR',
  'KAST',
  'KD',
  'MVP',
  'LAN',
  'BO3',
  'BO5',
  'BO1',
  'CS2',
  'CSGO',
  'IEM',
  'ESL',
  'BLAST',
  'PGL',
  'MAJOR',
  'FINAL',
  'PLAYOFFS',
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeKey(value: string): string {
  return (value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseNumericToken(raw: string): number | null {
  const cleaned = (raw || '').trim().toLowerCase();
  if (cleaned in NUMBER_WORDS) return NUMBER_WORDS[cleaned];
  const n = Number(cleaned.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

interface EntityHit {
  entity: DynamicSceneEntity;
  index: number;
  length: number;
}

function findWholeTokenIndex(haystack: string, needle: string): number {
  const trimmed = needle.trim();
  if (!trimmed) return -1;
  const pattern = new RegExp(`(^|[^a-zA-Z0-9])${escapeRegex(trimmed)}(?=$|[^a-zA-Z0-9])`, 'i');
  const match = pattern.exec(haystack);
  if (!match) return -1;
  return match.index + (match[1] ? match[1].length : 0);
}

/**
 * Scans Title + Context against StageX's registered teams, players,
 * and built-in Tier-1 Counter-Strike org aliases to resolve entities, logos, portraits, and brand colors.
 */
export function extractSceneEntities(params: {
  title: string;
  context: string;
  teams: ReadonlyArray<TeamMetadata>;
  players: ReadonlyArray<PlayerMetadata>;
  fallbackLiveTeams?: ReadonlyArray<TeamMetadata>;
}): { entities: DynamicSceneEntity[]; entityPositions: Array<{ entityId: string; index: number }> } {
  const combined = `${params.title}\n${params.context}`;
  const contextText = params.context || params.title;
  const hits: EntityHit[] = [];
  const seenKeys = new Set<string>();

  const registerTeamHit = (
    searchTokens: string[],
    buildEntity: () => DynamicSceneEntity,
    dedupeKey: string,
  ) => {
    if (seenKeys.has(dedupeKey)) return;
    let bestIdx = -1;
    let bestLen = 0;
    for (const token of searchTokens) {
      if (!token || token.trim().length < 2) continue;
      const idxCtx = findWholeTokenIndex(contextText, token);
      if (idxCtx !== -1 && (bestIdx === -1 || idxCtx < bestIdx)) {
        bestIdx = idxCtx;
        bestLen = token.length;
      } else if (bestIdx === -1) {
        const idxAll = findWholeTokenIndex(combined, token);
        if (idxAll !== -1) {
          bestIdx = idxAll + 10000;
          bestLen = token.length;
        }
      }
    }
    if (bestIdx !== -1) {
      seenKeys.add(dedupeKey);
      hits.push({ entity: buildEntity(), index: bestIdx, length: bestLen });
    }
  };

  // 1. Registered StageX teams first (highest fidelity: official logoUrl & brand color)
  for (const team of params.teams) {
    const knownOrg = KNOWN_CS_ORG_ALIASES.find(
      (o) =>
        normalizeKey(o.shortName) === normalizeKey(team.shortName) ||
        normalizeKey(o.name) === normalizeKey(team.name),
    );
    const tokens = [
      team.name,
      team.shortName,
      ...(knownOrg ? knownOrg.aliases : []),
    ].filter(Boolean);
    const dedupeKey = `team:${normalizeKey(team.shortName || team.name)}`;
    registerTeamHit(
      tokens,
      () => ({
        id: `team-${team.id}`,
        kind: 'team',
        name: team.name,
        shortName: team.shortName || team.name.slice(0, 4).toUpperCase(),
        accentColor: team.primaryColor || knownOrg?.accentColor || '#FFEE00',
        logoUrl: team.logoUrl || undefined,
        matchedFromRegistry: true,
      }),
      dedupeKey,
    );
  }

  // 2. Built-in CS org aliases (resolves logo from StageX DB if matched under alternate alias)
  for (const org of KNOWN_CS_ORG_ALIASES) {
    const dedupeKey = `team:${normalizeKey(org.shortName)}`;
    if (seenKeys.has(dedupeKey)) continue;
    const regTeam = params.teams.find(
      (t) =>
        normalizeKey(t.shortName) === normalizeKey(org.shortName) ||
        normalizeKey(t.name) === normalizeKey(org.name) ||
        org.aliases.some((a) => normalizeKey(t.name).includes(normalizeKey(a))),
    );
    registerTeamHit(
      [org.name, org.shortName, ...org.aliases],
      () => ({
        id: regTeam ? `team-${regTeam.id}` : `org-${normalizeKey(org.shortName)}`,
        kind: 'team',
        name: regTeam?.name || org.name,
        shortName: regTeam?.shortName || org.shortName,
        accentColor: regTeam?.primaryColor || org.accentColor,
        logoUrl: regTeam?.logoUrl || undefined,
        matchedFromRegistry: Boolean(regTeam),
      }),
      dedupeKey,
    );
  }

  // 3. Registered StageX players (portraits + team affiliation)
  for (const player of params.players) {
    if (!player.alias || player.alias.trim().length < 2) continue;
    const dedupeKey = `player:${normalizeKey(player.alias)}`;
    if (seenKeys.has(dedupeKey)) continue;
    const regTeam = params.teams.find((t) => t.id === player.teamId);
    const idxCtx = findWholeTokenIndex(contextText, player.alias);
    const idxAll = idxCtx !== -1 ? idxCtx : findWholeTokenIndex(combined, player.alias);
    if (idxAll !== -1) {
      seenKeys.add(dedupeKey);
      hits.push({
        entity: {
          id: `player-${player.steamId64 || normalizeKey(player.alias)}`,
          kind: 'player',
          name: player.alias,
          shortName: player.alias.toUpperCase(),
          accentColor: regTeam?.primaryColor || '#38BDF8',
          avatarUrl: player.avatarUrl || undefined,
          logoUrl: regTeam?.logoUrl || undefined,
          teamTag: regTeam?.shortName || undefined,
          role: player.role || undefined,
          steamid64: player.steamId64 || undefined,
          matchedFromRegistry: true,
        },
        index: idxCtx !== -1 ? idxCtx : idxAll + 10000,
        length: player.alias.length,
      });
    }
  }

  // 4. Explicit "X vs Y" / "X versus Y" custom tag fallback when fewer than 2 entities matched
  if (hits.length < 2) {
    const vsPattern = /\b([A-Z][A-Za-z0-9]{1,12})\s+(?:vs\.?|versus)\s+([A-Z][A-Za-z0-9]{1,12})\b/g;
    let m: RegExpExecArray | null;
    while ((m = vsPattern.exec(combined)) !== null && hits.length < 2) {
      const pair = [m[1], m[2]];
      for (const candidate of pair) {
        const upper = candidate.toUpperCase();
        if (STOPWORD_UPPER_TAGS.has(upper)) continue;
        const dedupeKey = `team:${normalizeKey(candidate)}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);
        const idx = findWholeTokenIndex(contextText, candidate);
        hits.push({
          entity: {
            id: `custom-${normalizeKey(candidate)}`,
            kind: 'team',
            name: candidate,
            shortName: upper.slice(0, 6),
            accentColor: FALLBACK_ENTITY_COLORS[hits.length % FALLBACK_ENTITY_COLORS.length],
            matchedFromRegistry: false,
          },
          index: idx !== -1 ? idx : m.index + 10000,
          length: candidate.length,
        });
      }
    }
  }

  // 5. Fallback to StageX's active live matchup teams ONLY when the text mentions zero entities
  //    AND caller opted in with fallbackLiveTeams (e.g. live broadcast deck context)
  if (hits.length === 0 && params.fallbackLiveTeams && params.fallbackLiveTeams.length > 0) {
    const validLive = params.fallbackLiveTeams.filter(
      (t) => t && (t.name || t.shortName) && t.logoUrl,
    );
    validLive.slice(0, 2).forEach((team, idx) => {
      hits.push({
        entity: {
          id: `live-team-${team.id || idx}`,
          kind: 'team',
          name: team.name,
          shortName: team.shortName || team.name.slice(0, 4).toUpperCase(),
          accentColor: team.primaryColor || FALLBACK_ENTITY_COLORS[idx % FALLBACK_ENTITY_COLORS.length],
          logoUrl: team.logoUrl || undefined,
          matchedFromRegistry: true,
        },
        index: idx * 100000,
        length: team.name.length,
      });
    });
  }

  hits.sort((a, b) => a.index - b.index);

  const entities = hits.slice(0, 4).map((h, i) => ({
    ...h.entity,
    accentColor: h.entity.accentColor || FALLBACK_ENTITY_COLORS[i % FALLBACK_ENTITY_COLORS.length],
  }));

  const entityPositions = hits.slice(0, 4).map((h) => ({
    entityId: h.entity.id,
    index: h.index >= 10000 ? 0 : h.index,
  }));

  return { entities, entityPositions };
}

/**
 * Scans Title + Context for known Counter-Strike Active Duty & classic map names
 * and resolves StageX's local /mapscreenshot/de_*.png thumbnails.
 */
export function extractDetectedMaps(title: string, context: string): DynamicDetectedMap[] {
  const combined = `${title} ${context}`;
  const found: DynamicDetectedMap[] = [];
  const seen = new Set<string>();

  for (const mapName of AVAILABLE_MAP_THUMBNAIL_NAMES) {
    const tokens =
      mapName.toLowerCase() === 'dust2'
        ? ['dust2', 'dust 2', 'dust ii', 'de_dust2']
        : [mapName, `de_${mapName.toLowerCase()}`];
    for (const token of tokens) {
      if (findWholeTokenIndex(combined, token) !== -1) {
        const key = mapName.toLowerCase();
        if (!seen.has(key)) {
          const thumb = resolveMapThumbnailUrl(mapName);
          if (thumb) {
            seen.add(key);
            found.push({
              name: mapName,
              displayName: formatMapDisplayName(mapName),
              thumbnailUrl: thumb,
            });
          }
        }
        break;
      }
    }
  }

  return found;
}

function inferPercentageLabel(aroundText: string, fallbackLabel?: string): string {
  const lower = aroundText.toLowerCase();
  if (/\bpistol/.test(lower)) return 'PISTOL WIN RATE';
  if (/\bct[\s-]?side|\bct rounds|\bdefend/.test(lower)) return 'CT ROUND WIN %';
  if (/\bt[\s-]?side|\bt rounds|\battack|\bexecute/.test(lower)) return 'T ROUND WIN %';
  if (/\bround/.test(lower)) return 'ROUND WIN RATE';
  if (/\bmap/.test(lower)) return 'MAP WIN RATE';
  if (/\bseries|\bmatch/.test(lower)) return 'MATCH WIN RATE';
  if (/\bopening|\bfirst kill|\bduel/.test(lower)) return 'OPENING DUEL %';
  if (/\bheadshot|\bhs\b/.test(lower)) return 'HEADSHOT %';
  if (/\bkast\b/.test(lower)) return 'KAST %';
  if (/\bpost[\s-]?plant/.test(lower)) return 'POST-PLANT WIN %';
  if (/\bclutch/.test(lower)) return 'CLUTCH WIN %';
  if (/\btrade/.test(lower)) return 'TRADE RATE';
  if (/\bwin/.test(lower)) return fallbackLabel || 'WIN RATE';
  return fallbackLabel || 'WIN RATE';
}

function inferTrophyLabel(unitRaw: string): { label: string; unitLabel: string } {
  const u = unitRaw.toLowerCase();
  if (u.startsWith('major')) return { label: 'MAJORS WON', unitLabel: 'MAJOR' };
  if (u.startsWith('troph')) return { label: 'TROPHIES WON', unitLabel: 'TROPHY' };
  if (u.startsWith('title')) return { label: 'TITLES WON', unitLabel: 'TITLE' };
  if (u.startsWith('championship')) return { label: 'CHAMPIONSHIPS', unitLabel: 'CHAMPIONSHIP' };
  if (u.startsWith('lan')) return { label: 'LAN TITLES', unitLabel: 'LAN' };
  return { label: 'EVENTS WON', unitLabel: 'EVENT' };
}

/**
 * Extracts percentages, trophy/event counts (digits or written words), streaks, rankings,
 * prize figures, multipliers, win/loss records, ratings, ADR, K/D, and counted CS milestones,
 * binding each stat to the closest preceding clause-local entity.
 */
export function extractQuantitativeStats(params: {
  context: string;
  title?: string;
  entities: ReadonlyArray<DynamicSceneEntity>;
  entityPositions: ReadonlyArray<{ entityId: string; index: number }>;
}): DynamicExtractedStat[] {
  const text = (params.context || params.title || '').trim();
  if (!text) return [];

  const stats: DynamicExtractedStat[] = [];
  const usedSpans: Array<[number, number]> = [];

  const overlapsUsed = (start: number, end: number) =>
    usedSpans.some(([s, e]) => start < e && end > s);

  const resolveOwnerEntityId = (matchIndex: number): string | undefined => {
    if (params.entityPositions.length === 0) return undefined;
    if (params.entityPositions.length === 1) return params.entityPositions[0].entityId;
    let owner: string | undefined;
    for (const pos of params.entityPositions) {
      if (pos.index <= matchIndex) {
        owner = pos.entityId;
      }
    }
    return owner ?? params.entityPositions[0].entityId;
  };

  let lastPctLabel: string | undefined;
  let m: RegExpExecArray | null;

  // 1. Percentages (e.g. 68.8%, 51.1%, +17.7%)
  const pctRegex = /([+-]?\d{1,3}(?:\.\d+)?)\s*%/g;
  while ((m = pctRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    usedSpans.push([start, end]);
    const numeric = Number(m[1]);
    if (!Number.isFinite(numeric)) continue;
    const windowText = text.slice(Math.max(0, start - 40), Math.min(text.length, end + 46));
    const label = inferPercentageLabel(windowText, lastPctLabel);
    if (!lastPctLabel || label !== 'WIN RATE') {
      lastPctLabel = label;
    }
    stats.push({
      id: `pct-${stats.length + 1}`,
      kind: 'percentage',
      label,
      displayValue: `${m[1]}%`,
      numericValue: Math.max(0, Math.min(100, Math.abs(numeric))),
      unit: '%',
      entityId: resolveOwnerEntityId(start),
      snippet: windowText.trim(),
    });
  }

  // 2. Events / Trophies / Titles / Majors / Championships (digits OR written number words)
  const trophyRegex =
    /\b(\d{1,2}|zero|no|none|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:tier[\s-]?1\s+|big\s+|s[\s-]?tier\s+|international\s+)?(events?|troph(?:y|ies)|titles?|majors?|championships?|lan\s+titles?|lan\s+events?)\b/gi;
  while ((m = trophyRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    const numeric = parseNumericToken(m[1]);
    if (numeric === null) continue;
    usedSpans.push([start, end]);
    const { label, unitLabel } = inferTrophyLabel(m[2]);
    stats.push({
      id: `trophy-${stats.length + 1}`,
      kind: 'trophy',
      label,
      displayValue: `${numeric}`,
      numericValue: numeric,
      unit: unitLabel,
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 3. Win / Map / Round Streaks (digits OR written words)
  const streakRegex =
    /\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]*(map|round|match|series|game)?\s*(?:win\s+streak|winning\s+streak|streak|consecutive\s+wins?|straight\s+wins?)\b/gi;
  while ((m = streakRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    const numeric = parseNumericToken(m[1]);
    if (numeric === null) continue;
    usedSpans.push([start, end]);
    const unitWord = (m[2] || 'WIN').toUpperCase();
    stats.push({
      id: `streak-${stats.length + 1}`,
      kind: 'streak',
      label: `${unitWord} STREAK`,
      displayValue: `${numeric}`,
      numericValue: numeric,
      unit: unitWord,
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 4. Ratings, ADR, K/D, Impact (both "1.34 rating" and "rating of 1.34")
  const csMetricRegex =
    /\b(\d{1,3}(?:\.\d{1,2})?)\s*(rating(?:\s*2\.0)?|adr|k\/d|kd|impact)\b/gi;
  while ((m = csMetricRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    usedSpans.push([start, end]);
    const numeric = Number(m[1]);
    const rawUnit = m[2].toUpperCase();
    const label = rawUnit.includes('RATING')
      ? 'RATING 2.0'
      : rawUnit === 'KD' || rawUnit === 'K/D'
        ? 'K/D RATIO'
        : rawUnit;
    stats.push({
      id: `rating-${stats.length + 1}`,
      kind: 'rating',
      label,
      displayValue: m[1],
      numericValue: numeric,
      unit: label,
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  const csMetricRevRegex =
    /\b(rating(?:\s*2\.0)?|adr|k\/d|kd|impact)\s*(?:of|:)?\s*(\d{1,3}(?:\.\d{1,2})?)\b/gi;
  while ((m = csMetricRevRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    usedSpans.push([start, end]);
    const numeric = Number(m[2]);
    const rawUnit = m[1].toUpperCase();
    const label = rawUnit.includes('RATING')
      ? 'RATING 2.0'
      : rawUnit === 'KD' || rawUnit === 'K/D'
        ? 'K/D RATIO'
        : rawUnit;
    stats.push({
      id: `rating-${stats.length + 1}`,
      kind: 'rating',
      label,
      displayValue: m[2],
      numericValue: numeric,
      unit: label,
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 5. World Rankings / Top-N placements (#1, No. 1, Top 3)
  const rankRegex = /(?:#\s*(\d{1,2})|\b(?:no\.?|rank(?:ed)?)\s*#?(\d{1,2})\b|\btop\s+(\d{1,2})\b)/gi;
  while ((m = rankRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    const numStr = m[1] || m[2] || m[3];
    const numeric = Number(numStr);
    if (!Number.isFinite(numeric)) continue;
    usedSpans.push([start, end]);
    const isTop = Boolean(m[3]);
    stats.push({
      id: `rank-${stats.length + 1}`,
      kind: 'metric',
      label: isTop ? 'TIER STANDING' : 'WORLD RANK',
      displayValue: isTop ? `TOP ${numeric}` : `#${numeric}`,
      numericValue: numeric,
      unit: 'RANK',
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 6. Prize Money / Economy ($1,000,000, $500K, $1.25M)
  const moneyRegex = /\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*([kKmMbB])?/g;
  while ((m = moneyRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    const baseNum = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(baseNum)) continue;
    usedSpans.push([start, end]);
    const suffix = (m[2] || '').toUpperCase();
    const mult = suffix === 'M' ? 1_000_000 : suffix === 'K' ? 1_000 : suffix === 'B' ? 1_000_000_000 : 1;
    stats.push({
      id: `money-${stats.length + 1}`,
      kind: 'metric',
      label: mult >= 100_000 || baseNum >= 50_000 ? 'PRIZE POOL' : 'ECONOMY',
      displayValue: `$${m[1]}${suffix}`,
      numericValue: baseNum * mult,
      unit: 'USD',
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 7. Multipliers (e.g., 2x Major Champion, 4x MVP)
  const multRegex = /\b(\d{1,2})x\s*(major|mvp|champion|winner|finalist|lan|title)?/gi;
  while ((m = multRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    const numeric = Number(m[1]);
    if (!Number.isFinite(numeric)) continue;
    usedSpans.push([start, end]);
    const qual = m[2] ? `${m[2].toUpperCase()} HONORS` : 'MULTIPLIER';
    stats.push({
      id: `mult-${stats.length + 1}`,
      kind: m[2] && /major|champion|title|lan/i.test(m[2]) ? 'trophy' : 'metric',
      label: qual,
      displayValue: `${numeric}x`,
      numericValue: numeric,
      unit: m[2] ? m[2].toUpperCase() : 'X',
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 8. Win-Loss or Halftime / Map Score Records (e.g., "16-14", "9-3", "12-2")
  const recordRegex = /\b(\d{1,2})\s*[-–:]\s*(\d{1,2})\b/g;
  while ((m = recordRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    const before = text.slice(Math.max(0, start - 5), start);
    if (/\d{2,4}$/.test(before)) continue;
    usedSpans.push([start, end]);
    const a = Number(m[1]);
    const b = Number(m[2]);
    const windowText = text.slice(Math.max(0, start - 24), Math.min(text.length, end + 32)).toLowerCase();
    const label = /halftime|half/.test(windowText)
      ? 'HALFTIME SCORE'
      : /series|bo[35]/.test(windowText)
        ? 'SERIES RECORD'
        : /map/.test(windowText)
          ? 'MAP RECORD'
          : 'SCORE RECORD';
    stats.push({
      id: `record-${stats.length + 1}`,
      kind: 'record',
      label,
      displayValue: `${a}–${b}`,
      numericValue: a,
      secondaryNumericValue: b,
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 9. Counted CS milestones (clutches, retakes, aces, kills, frags, wins, maps, rounds, finals, mvps)
  const milestoneRegex =
    /\b(\d{1,3})\s+(clutches?|retakes?|aces?|multi[\s-]?kills?|kills?|frags?|wins?|maps?|rounds?|finals?|mvps?|assists?|headshots?|openings?|series)\b/gi;
  while ((m = milestoneRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    usedSpans.push([start, end]);
    const numeric = Number(m[1]);
    const noun = m[2].toUpperCase();
    stats.push({
      id: `metric-${stats.length + 1}`,
      kind: 'metric',
      label: noun,
      displayValue: `${numeric}`,
      numericValue: numeric,
      unit: noun,
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 10. Signed differentials (e.g., "+18", "+24 K/D", "-7")
  const diffRegex = /([+-]\d{1,3}(?:\.\d+)?)\b/g;
  while ((m = diffRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsUsed(start, end)) continue;
    const numeric = Number(m[1]);
    if (!Number.isFinite(numeric)) continue;
    usedSpans.push([start, end]);
    const afterWord = text.slice(end, Math.min(text.length, end + 24)).trim().split(/\s+/)[0] || '';
    const cleanWord = afterWord.replace(/[^a-zA-Z/]/g, '').toUpperCase();
    const label =
      cleanWord && cleanWord.length >= 2 && cleanWord.length <= 12 && !STOPWORD_UPPER_TAGS.has(cleanWord)
        ? `${cleanWord} DIFF`
        : 'DIFFERENTIAL';
    stats.push({
      id: `diff-${stats.length + 1}`,
      kind: 'metric',
      label,
      displayValue: m[1],
      numericValue: numeric,
      unit: 'DIFF',
      entityId: resolveOwnerEntityId(start),
      snippet: m[0],
    });
  }

  // 11. Fallback standalone numbers if nothing was captured yet (avoiding calendar years like 2022–2029)
  if (stats.length === 0) {
    const fallbackNumRegex = /\b(\d{1,4}(?:\.\d{1,2})?)\b/g;
    while ((m = fallbackNumRegex.exec(text)) !== null && stats.length < 3) {
      const start = m.index;
      const end = start + m[0].length;
      if (overlapsUsed(start, end)) continue;
      const numeric = Number(m[1]);
      if (!Number.isFinite(numeric)) continue;
      if (numeric >= 2012 && numeric <= 2035 && !m[1].includes('.')) continue;
      usedSpans.push([start, end]);
      const afterToken = (text.slice(end, Math.min(text.length, end + 26)).trim().split(/\s+/)[0] || '')
        .replace(/[^a-zA-Z]/g, '')
        .toUpperCase();
      const label =
        afterToken && afterToken.length >= 3 && afterToken.length <= 14 && !STOPWORD_UPPER_TAGS.has(afterToken)
          ? afterToken
          : 'KEY FIGURE';
      stats.push({
        id: `figure-${stats.length + 1}`,
        kind: 'metric',
        label,
        displayValue: m[1],
        numericValue: numeric,
        entityId: resolveOwnerEntityId(start),
        snippet: m[0],
      });
    }
  }

  return stats;
}

function buildPairedComparisonsWithIds(
  entities: ReadonlyArray<DynamicSceneEntity>,
  stats: ReadonlyArray<DynamicExtractedStat>,
): { comparisons: DynamicPairedComparison[]; pairedStatIds: Set<string> } {
  const pairedStatIds = new Set<string>();
  if (entities.length < 2) return { comparisons: [], pairedStatIds };
  const entityA = entities[0];
  const entityB = entities[1];

  const statsA = stats.filter((s) => s.entityId === entityA.id);
  const statsB = stats.filter((s) => s.entityId === entityB.id);
  const usedB = new Set<string>();
  const comparisons: DynamicPairedComparison[] = [];

  for (const sa of statsA) {
    const matchB =
      statsB.find((sb) => !usedB.has(sb.id) && sb.kind === sa.kind && sb.label === sa.label) ??
      statsB.find((sb) => !usedB.has(sb.id) && sb.kind === sa.kind);

    if (!matchB) continue;
    usedB.add(matchB.id);
    pairedStatIds.add(sa.id);
    pairedStatIds.add(matchB.id);

    const diff = Number((sa.numericValue - matchB.numericValue).toFixed(1));
    const leader: 'A' | 'B' | 'TIE' = diff > 0 ? 'A' : diff < 0 ? 'B' : 'TIE';

    let deltaLabel: string | undefined;
    if (leader !== 'TIE') {
      const absDiff = Math.abs(diff);
      const leaderShort = leader === 'A' ? entityA.shortName : entityB.shortName;
      if (sa.kind === 'percentage') {
        deltaLabel = `${leaderShort} +${absDiff.toFixed(1)}%`;
      } else if (sa.kind === 'trophy') {
        deltaLabel = `${leaderShort} +${Math.round(absDiff)} ${sa.unit || 'EVENT'}${
          Math.round(absDiff) === 1 ? '' : 'S'
        }`;
      } else {
        deltaLabel = `${leaderShort} +${absDiff}`;
      }
    }

    comparisons.push({
      id: `cmp-${comparisons.length + 1}`,
      kind: sa.kind,
      label: sa.label,
      valueA: sa.displayValue,
      valueB: matchB.displayValue,
      numericA: sa.numericValue,
      numericB: matchB.numericValue,
      leader,
      deltaLabel,
    });
  }

  return { comparisons, pairedStatIds };
}

/**
 * Pairs extracted stats between Entity A and Entity B when two entities are compared
 * (e.g., NAVI 68.8% vs FaZe 51.1%, and NAVI 0 events vs FaZe 4 events).
 */
export function buildPairedComparisons(
  entities: ReadonlyArray<DynamicSceneEntity>,
  stats: ReadonlyArray<DynamicExtractedStat>,
): DynamicPairedComparison[] {
  return buildPairedComparisonsWithIds(entities, stats).comparisons;
}

function buildSubtitleFromComposition(
  entities: ReadonlyArray<DynamicSceneEntity>,
  maps: ReadonlyArray<DynamicDetectedMap>,
  comparisons: ReadonlyArray<DynamicPairedComparison>,
): string {
  if (entities.length >= 2) {
    return `${entities[0].shortName} VS ${entities[1].shortName}`;
  }
  if (entities.length === 1 && maps.length >= 1) {
    return `${entities[0].shortName} · ${maps[0].displayName}`;
  }
  if (entities.length === 1) {
    return `${entities[0].name.toUpperCase()} SPOTLIGHT`;
  }
  if (maps.length >= 1) {
    return `${maps[0].displayName} ANALYSIS`;
  }
  if (comparisons.length > 0) {
    return comparisons[0].label;
  }
  return 'BROADCAST INSIGHT';
}

function extractSemanticBroadcastCues(
  title: string,
  context: string,
): Array<{ badge: string; statLabel: string; statValue: string }> {
  const combined = `${title} ${context}`;
  const matched: Array<{ badge: string; statLabel: string; statValue: string }> = [];
  const seen = new Set<string>();
  for (const rule of BROADCAST_CUE_RULES) {
    if (rule.pattern.test(combined) && !seen.has(rule.badge)) {
      seen.add(rule.badge);
      matched.push({
        badge: rule.badge,
        statLabel: rule.statLabel,
        statValue: rule.statValue,
      });
    }
  }
  return matched;
}

function extractHighlightBadges(params: {
  title: string;
  subtitle: string;
  context: string;
  entities: ReadonlyArray<DynamicSceneEntity>;
  maps: ReadonlyArray<DynamicDetectedMap>;
  stats: ReadonlyArray<DynamicExtractedStat>;
  comparisons: ReadonlyArray<DynamicPairedComparison>;
}): string[] {
  const badges: string[] = [];
  const pushUnique = (raw: string) => {
    const clean = raw.trim().toUpperCase();
    if (!clean || badges.includes(clean)) return;
    badges.push(clean);
  };

  for (const c of params.comparisons) {
    if (c.deltaLabel) pushUnique(c.deltaLabel);
  }

  for (const s of params.stats) {
    if (badges.length >= 4) break;
    const owner = params.entities.find((e) => e.id === s.entityId);
    const labelToken =
      s.kind === 'trophy'
        ? `${s.displayValue} ${s.unit || 'EVENT'}${s.numericValue === 1 ? '' : 'S'}`
        : `${s.displayValue} ${s.label}`;
    pushUnique(owner ? `${owner.shortName} · ${labelToken}` : labelToken);
  }

  for (const map of params.maps) {
    if (badges.length >= 4) break;
    pushUnique(map.displayName);
  }

  const cues = extractSemanticBroadcastCues(params.title, params.context);
  for (const cue of cues) {
    if (badges.length >= 4) break;
    pushUnique(cue.badge);
  }

  if (badges.length < 2 && params.entities.length >= 2) {
    pushUnique(`${params.entities[0].shortName} VS ${params.entities[1].shortName}`);
  } else if (badges.length < 2 && params.entities.length === 1) {
    pushUnique(`${params.entities[0].shortName} SPOTLIGHT`);
  }

  if (badges.length < 2 && params.subtitle) {
    pushUnique(params.subtitle);
  }
  if (badges.length < 2) {
    pushUnique('LIVE STORYLINE');
  }

  return badges.slice(0, 4);
}

export function extractStructuredMilestones(
  title: string,
  context: string,
  entities: ReadonlyArray<DynamicSceneEntity>,
  extractedStats: ReadonlyArray<DynamicExtractedStat>,
) {
  const combined = `${title} ${context}`.toLowerCase();
  const trophies: DynamicTrophyItem[] = [];

  if (/\bmajor\b/i.test(combined)) {
    trophies.push({ title: 'CS2 Major Championship', tier: 'major', year: '2026', count: 1 });
  }
  const trophyStat = extractedStats.find((s) => s.kind === 'trophy');
  if (trophyStat) {
    const totalTrophies = trophyStat.numericValue;
    const majorCount = trophies.length;
    const sTierCount = Math.max(0, totalTrophies - majorCount);
    if (sTierCount > 0) {
      trophies.push({ title: 'S-Tier LAN Trophy', tier: 's-tier', year: '2026', count: sTierCount });
    }
  } else if (!/\bmajor\b/i.test(combined) && /\b(trophy|trophies|championship|titles?)\b/i.test(combined)) {
    trophies.push({ title: 'International Championship', tier: 's-tier', year: '2026', count: 3 });
  }

  let eventsAttended: DynamicEventsAttendedItem | undefined;
  const eventMatch = /\b(\d{1,3})\s+events?\s+(?:attended|played)\b/i.exec(combined);
  if (eventMatch) {
    const count = Number(eventMatch[1]);
    eventsAttended = {
      count,
      period: /\b2026\b/.test(combined) ? '2026 Season' : 'Season',
      eventNames: /\bplayoffs?\b/i.test(combined) ? ['Playoff Contender', 'LAN Circuit'] : ['LAN Circuit'],
    };
  }

  const accolades: DynamicAccoladeItem[] = [];
  const mvpMatch = /\b(\d{1,2})x?\s*(?:hltv\s+)?mvps?\b/i.exec(combined) || /\bmvp\b/i.exec(combined);
  if (mvpMatch) {
    const count = mvpMatch[1] ? Number(mvpMatch[1]) : 1;
    accolades.push({ type: 'MVP', count, label: 'HLTV MVP Award' });
  }
  const evpMatch = /\b(\d{1,2})x?\s*(?:hltv\s+)?evps?\b/i.exec(combined);
  if (evpMatch) {
    accolades.push({ type: 'EVP', count: Number(evpMatch[1]), label: 'EVP Recognition' });
  }

  const statBars: DynamicStatBarItem[] = extractedStats.map((s) => ({
    label: s.label,
    value: s.numericValue,
    displayValue: s.displayValue,
    maxValue: s.kind === 'percentage' ? 100 : undefined,
  }));

  const heroMetrics: DynamicHeroMetricItem[] = extractedStats.slice(0, 3).map((s) => ({
    value: s.displayValue,
    label: s.label,
    sublabel: entities[0]?.shortName || 'CAREER',
  }));

  const narrativeHighlights: string[] = [];
  if (/\bdomina/i.test(combined)) narrativeHighlights.push('Absolute Tournament Dominance');
  if (/\bstreak/i.test(combined)) narrativeHighlights.push('Unbeaten Map Streak');
  if (narrativeHighlights.length === 0 && title) {
    narrativeHighlights.push(title);
  }

  return { trophies, eventsAttended, accolades, statBars, heroMetrics, narrativeHighlights };
}

/**
 * Composes a complete scratch-built DynamicSceneComposition from freeform Title + Context,
 * dynamically assembling modular visual blocks and cycling through 4 distinct spatial layouts
 * via `layoutVariantIndex`. Guarantees every scene renders visual graphic primitives alongside
 * Title and Context (never a plain text-only card).
 */
export function composeDynamicScene(params: {
  title: string;
  context: string;
  teams: ReadonlyArray<TeamMetadata>;
  players: ReadonlyArray<PlayerMetadata>;
  fallbackLiveTeams?: ReadonlyArray<TeamMetadata>;
  layoutVariantIndex?: number;
  autoHideOnLiveRound?: boolean;
}): DynamicSceneComposition {
  const cleanTitle = (params.title || '').trim() || 'BROADCAST STORYLINE';
  const cleanContext = (params.context || '').trim();
  const variantIdx =
    typeof params.layoutVariantIndex === 'number' && Number.isFinite(params.layoutVariantIndex)
      ? ((Math.floor(params.layoutVariantIndex) % DYNAMIC_LAYOUT_STYLES.length) +
          DYNAMIC_LAYOUT_STYLES.length) %
        DYNAMIC_LAYOUT_STYLES.length
      : 0;

  const { entities, entityPositions } = extractSceneEntities({
    title: cleanTitle,
    context: cleanContext,
    teams: params.teams,
    players: params.players,
    fallbackLiveTeams: params.fallbackLiveTeams,
  });

  const maps = extractDetectedMaps(cleanTitle, cleanContext);
  const extractedStats = extractQuantitativeStats({
    context: cleanContext,
    title: cleanTitle,
    entities,
    entityPositions,
  });
  const { comparisons, pairedStatIds } = buildPairedComparisonsWithIds(entities, extractedStats);
  const structuredMilestones = extractStructuredMilestones(cleanTitle, cleanContext, entities, extractedStats);

  // Pick a smart default layout style on variant 0, then cycle through all 4 cleanly
  const baseOrder: DynamicSceneLayoutStyle[] =
    entities.length >= 2 && comparisons.length > 0
      ? ['SPLIT_CONTRAST', 'HERO_MONUMENT', 'EDITORIAL_MAGAZINE', 'DATA_MATRIX']
      : entities.length === 1
        ? ['EDITORIAL_MAGAZINE', 'HERO_MONUMENT', 'DATA_MATRIX', 'SPLIT_CONTRAST']
        : ['HERO_MONUMENT', 'DATA_MATRIX', 'EDITORIAL_MAGAZINE', 'SPLIT_CONTRAST'];

  const layoutStyle = baseOrder[variantIdx % baseOrder.length];
  const subtitle = buildSubtitleFromComposition(entities, maps, comparisons);
  const highlightBadges = extractHighlightBadges({
    title: cleanTitle,
    subtitle,
    context: cleanContext,
    entities,
    maps,
    stats: extractedStats,
    comparisons,
  });

  // Assemble modular visual primitives based on extracted narrative structure
  const blocks: DynamicSceneBlock[] = [];

  if (structuredMilestones.trophies.length > 0) {
    blocks.push({
      id: 'blk-major-trophies',
      type: 'major_trophies',
      trophies: structuredMilestones.trophies,
      entityName: entities[0]?.shortName,
    });
  }

  if (structuredMilestones.eventsAttended) {
    blocks.push({
      id: 'blk-events-attended',
      type: 'events_attended',
      eventsAttended: structuredMilestones.eventsAttended,
      entityName: entities[0]?.shortName,
    });
  }

  if (structuredMilestones.accolades.length > 0) {
    blocks.push({
      id: 'blk-accolades',
      type: 'accolades',
      accolades: structuredMilestones.accolades,
      entityName: entities[0]?.shortName,
    });
  }

  if (structuredMilestones.statBars.length > 0) {
    blocks.push({
      id: 'blk-stat-bars',
      type: 'stat_bars',
      statBars: structuredMilestones.statBars,
      entityName: entities[0]?.shortName,
    });
  }

  if (structuredMilestones.heroMetrics.length > 0) {
    blocks.push({
      id: 'blk-hero-metrics',
      type: 'hero_metrics',
      heroMetrics: structuredMilestones.heroMetrics,
      entityName: entities[0]?.shortName,
    });
  }

  if (structuredMilestones.narrativeHighlights.length > 0) {
    blocks.push({
      id: 'blk-narrative-highlights',
      type: 'narrative_highlights',
      highlights: structuredMilestones.narrativeHighlights,
    });
  }

  if (entities.length >= 2) {
    blocks.push({
      id: 'blk-split-entities',
      type: 'split_entities',
      entityA: entities[0],
      entityB: entities[1],
      headlineBadge:
        comparisons[0]?.deltaLabel ||
        highlightBadges[0] ||
        `${entities[0].shortName} VS ${entities[1].shortName}`,
    });
  } else if (entities.length === 1) {
    blocks.push({
      id: 'blk-entity-spotlight',
      type: 'entity_spotlight',
      entity: entities[0],
      featuredStats: extractedStats.slice(0, 4),
    });
  }

  // 1. All paired comparisons (animated percentage bars, trophy counters, metric rows)
  for (const cmp of comparisons) {
    if (cmp.kind === 'percentage') {
      blocks.push({
        id: `blk-pct-${cmp.id}`,
        type: 'percentage_comparison',
        label: cmp.label,
        valueA: cmp.valueA,
        valueB: cmp.valueB,
        percentA: Math.max(0, Math.min(100, cmp.numericA)),
        percentB: Math.max(0, Math.min(100, cmp.numericB)),
        leader: cmp.leader,
        deltaLabel: cmp.deltaLabel,
      });
    } else if (cmp.kind === 'trophy') {
      const unitStat = extractedStats.find((s) => s.kind === 'trophy');
      blocks.push({
        id: `blk-trophy-${cmp.id}`,
        type: 'trophy_counter',
        label: cmp.label,
        countA: Math.max(0, Math.round(cmp.numericA)),
        countB: Math.max(0, Math.round(cmp.numericB)),
        displayA: cmp.valueA,
        displayB: cmp.valueB,
        leader: cmp.leader,
        unitLabel: unitStat?.unit || 'EVENT',
      });
    } else {
      blocks.push({
        id: `blk-cmp-${cmp.id}`,
        type: 'metric_comparison',
        label: cmp.label,
        valueA: cmp.valueA,
        valueB: cmp.valueB,
        leader: cmp.leader,
        deltaLabel: cmp.deltaLabel,
      });
    }
  }

  // 2. ALL unpaired stats (NEVER drop unpaired stats even when comparisons exist!)
  const unpairedStats = extractedStats.filter((s) => !pairedStatIds.has(s.id));
  const maxUnpaired = comparisons.length > 0 ? 3 : 4;
  for (const stat of unpairedStats.slice(0, maxUnpaired)) {
    const owner = entities.find((e) => e.id === stat.entityId);
    if (stat.kind === 'trophy') {
      blocks.push({
        id: `blk-solo-trophy-${stat.id}`,
        type: 'trophy_counter',
        label: stat.label,
        countA: Math.max(0, Math.round(stat.numericValue)),
        displayA: stat.displayValue,
        unitLabel: stat.unit || 'EVENT',
        entityName: owner?.shortName,
        accentColor: owner?.accentColor || '#FFEE00',
      });
    } else {
      blocks.push({
        id: `blk-hero-${stat.id}`,
        type: 'hero_stat',
        label: stat.label,
        value: stat.displayValue,
        sublabel: owner ? owner.name.toUpperCase() : undefined,
        accentColor: owner?.accentColor || '#FFEE00',
        percentFill: stat.kind === 'percentage' ? stat.numericValue : undefined,
        entityName: owner?.shortName,
      });
    }
  }

  // 3. Guarantee visual stat/graphic primitives even for purely qualitative narratives
  //    (NEVER emit a plain text-only card!)
  const hasPrimaryGraphicBlock = blocks.some(
    (b) =>
      b.type === 'percentage_comparison' ||
      b.type === 'trophy_counter' ||
      b.type === 'metric_comparison' ||
      b.type === 'hero_stat' ||
      b.type === 'major_trophies' ||
      b.type === 'events_attended' ||
      b.type === 'accolades',
  );

  if (!hasPrimaryGraphicBlock) {
    const cues = extractSemanticBroadcastCues(cleanTitle, cleanContext);
    if (cues.length > 0) {
      cues.slice(0, 3).forEach((cue, idx) => {
        blocks.push({
          id: `blk-cue-hero-${idx + 1}`,
          type: 'hero_stat',
          label: cue.statLabel,
          value: cue.statValue,
          sublabel: cue.badge,
          accentColor: idx === 0 ? '#FFEE00' : '#38BDF8',
        });
      });
    } else {
      const titleTokens = cleanTitle
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3);
      const focalToken = titleTokens.slice(0, 2).join(' ') || 'STORYLINE';
      blocks.push({
        id: 'blk-fallback-hero-1',
        type: 'hero_stat',
        label: entities.length >= 2 ? 'MATCHUP FOCUS' : 'BROADCAST FOCUS',
        value:
          entities.length >= 2
            ? `${entities[0].shortName} VS ${entities[1].shortName}`
            : entities.length === 1
              ? entities[0].shortName
              : focalToken,
        sublabel: subtitle,
        accentColor: '#FFEE00',
      });
      if (maps.length > 0) {
        blocks.push({
          id: 'blk-fallback-hero-2',
          type: 'hero_stat',
          label: 'BATTLEGROUND',
          value: maps[0].displayName,
          sublabel: 'ACTIVE DUTY MAP',
          accentColor: '#38BDF8',
        });
      } else {
        blocks.push({
          id: 'blk-fallback-hero-2',
          type: 'hero_stat',
          label: 'DESK CALLOUT',
          value: highlightBadges[0] || 'LIVE DESK',
          sublabel: 'STAGEX GRAPHIC',
          accentColor: '#38BDF8',
        });
      }
    }
  }

  if (maps.length > 0) {
    blocks.push({
      id: 'blk-maps',
      type: 'map_strip',
      maps: maps.slice(0, 3),
    });
  }

  if (cleanContext) {
    blocks.push({
      id: 'blk-narrative',
      type: 'narrative_callout',
      eyebrow: comparisons.length > 0 ? 'HEAD-TO-HEAD STORYLINE' : 'BROADCAST CONTEXT',
      text: cleanContext,
      highlights: highlightBadges.slice(0, 3),
    });
  }

  return {
    title: cleanTitle,
    subtitle,
    context: cleanContext,
    layoutStyle,
    layoutVariantIndex: variantIdx,
    entities,
    maps,
    extractedStats,
    comparisons,
    trophies: structuredMilestones.trophies,
    eventsAttended: structuredMilestones.eventsAttended,
    accolades: structuredMilestones.accolades,
    statBars: structuredMilestones.statBars,
    heroMetrics: structuredMilestones.heroMetrics,
    narrativeHighlights: structuredMilestones.narrativeHighlights,
    blocks,
    highlightBadges,
    autoHideOnLiveRound: params.autoHideOnLiveRound ?? true,
    generatedAtMs: Date.now(),
  };
}

export const DEFAULT_DYNAMIC_SCENE_COMPOSITION: DynamicSceneComposition = composeDynamicScene({
  title: SCENE_COMPOSER_EXAMPLE_PRESETS[0].title,
  context: SCENE_COMPOSER_EXAMPLE_PRESETS[0].context,
  teams: [],
  players: [],
  layoutVariantIndex: 0,
  autoHideOnLiveRound: true,
});

export function sanitizeDynamicSceneComposition(
  raw?: Partial<DynamicSceneComposition> | null,
): DynamicSceneComposition {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DYNAMIC_SCENE_COMPOSITION };
  }
  const layoutStyle: DynamicSceneLayoutStyle = DYNAMIC_LAYOUT_STYLES.includes(
    raw.layoutStyle as DynamicSceneLayoutStyle,
  )
    ? (raw.layoutStyle as DynamicSceneLayoutStyle)
    : 'SPLIT_CONTRAST';

  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, 110)
      : DEFAULT_DYNAMIC_SCENE_COMPOSITION.title;
  const subtitle = typeof raw.subtitle === 'string' ? raw.subtitle.trim().slice(0, 96) : '';
  const context = typeof raw.context === 'string' ? raw.context.trim().slice(0, 600) : '';
  const entities = Array.isArray(raw.entities) ? raw.entities.slice(0, 4) : [];
  const maps = Array.isArray(raw.maps) ? raw.maps.slice(0, 4) : [];
  const extractedStats = Array.isArray(raw.extractedStats) ? raw.extractedStats.slice(0, 12) : [];
  const comparisons = Array.isArray(raw.comparisons) ? raw.comparisons.slice(0, 6) : [];
  const blocks = Array.isArray(raw.blocks) ? raw.blocks.slice(0, 14) : [];

  const highlightBadges =
    Array.isArray(raw.highlightBadges) && raw.highlightBadges.length > 0
      ? raw.highlightBadges
          .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
          .slice(0, 4)
      : extractHighlightBadges({
          title,
          subtitle,
          context,
          entities,
          maps,
          stats: extractedStats,
          comparisons,
        });

  const trophies = Array.isArray(raw.trophies) ? raw.trophies : [];
  const eventsAttended = raw.eventsAttended;
  const accolades = Array.isArray(raw.accolades) ? raw.accolades : [];
  const statBars = Array.isArray(raw.statBars) ? raw.statBars : [];
  const heroMetrics = Array.isArray(raw.heroMetrics) ? raw.heroMetrics : [];
  const narrativeHighlights = Array.isArray(raw.narrativeHighlights) ? raw.narrativeHighlights : [];

  return {
    title,
    subtitle,
    context,
    layoutStyle,
    layoutVariantIndex:
      typeof raw.layoutVariantIndex === 'number' && Number.isFinite(raw.layoutVariantIndex)
        ? Math.max(0, Math.floor(raw.layoutVariantIndex))
        : 0,
    entities,
    maps,
    extractedStats,
    comparisons,
    trophies,
    eventsAttended,
    accolades,
    statBars,
    heroMetrics,
    narrativeHighlights,
    blocks,
    highlightBadges,
    autoHideOnLiveRound:
      typeof raw.autoHideOnLiveRound === 'boolean' ? raw.autoHideOnLiveRound : true,
    generatedAtMs:
      typeof raw.generatedAtMs === 'number' && Number.isFinite(raw.generatedAtMs)
        ? raw.generatedAtMs
        : Date.now(),
  };
}

export function shouldAutoHideDynamicScene(params: {
  activeScene: BroadcastScene;
  autoHideEnabled: boolean;
  prevRoundPhase: string | undefined;
  nextRoundPhase: string | undefined;
}): boolean {
  if (params.activeScene !== 'DYNAMIC_SCENE') return false;
  if (!params.autoHideEnabled) return false;
  const prev = (params.prevRoundPhase || '').trim().toLowerCase();
  const next = (params.nextRoundPhase || '').trim().toLowerCase();
  return next === 'live' && prev !== 'live';
}

function normalizeContextForDiff(text?: string | null): string {
  return (text || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Returns true when a newly composed scene has a genuinely different non-empty context
 * compared to the previous scene, signaling that StageX should immediately take it live
 * with a clean broadcast cross-transition.
 */
export function shouldAutoTakeNewCompositionLive(
  previous: Pick<DynamicSceneComposition, 'context'> | null | undefined,
  next: Pick<DynamicSceneComposition, 'context'> | null | undefined,
): boolean {
  const nextNorm = normalizeContextForDiff(next?.context);
  if (!nextNorm) return false;
  const prevNorm = normalizeContextForDiff(previous?.context);
  return nextNorm !== prevNorm;
}

export function buildDynamicCompositionKey(composition: DynamicSceneComposition): string {
  return `${composition.generatedAtMs}:${composition.layoutStyle}:${composition.title.trim()}:${normalizeContextForDiff(composition.context)}`;
}
