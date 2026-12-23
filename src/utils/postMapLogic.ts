import type {
  ForfeitWinnerSlot,
  HalftimeFormat,
  HydratedPlayer,
  HydratedTeamView,
  LiveGsiTelemetry,
  LiveMatchPlayerLedger,
  MapHistoryRecord,
  MatchConfig,
  MatchHistoryDatabase,
  PlayerMetadata,
  PlayerRoundTelemetryRecord,
  TeamSide,
  VetoSidePick,
  VetoStep,
} from '../types/stagex';
import {
  MAP_DISPLAY_NAMES,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
} from './defaultData';
import {
  resolveVetoStepPickerSlot,
  resolveVetoStepSidePickerSlot,
} from './mapVetoLogic';
import { computeSxRating2FromTotals } from './matchHistoryTracker';
import {
  computeLivePlayerRating,
  normalizeMapKey,
  resolveForfeitSeriesScores,
  resolveMapScreenshot,
  resolveMapScreenshotGameVersion,
  type ScreenshotGameVersion,
} from './stagexLogic';

export interface PostMapPlayerRow {
  steamId64: string;
  alias: string;
  sxRating: number;
  kills: number;
  adr: number;
  isTopRated: boolean;
}

export interface PostMapSeriesCard {
  id: string;
  mapKey: string;
  displayName: string;
  screenshotUrl: string;
  action: 'PICK' | 'DECIDER';
  pickerSlot: 'TEAM_A' | 'TEAM_B' | 'DECIDER';
  sidePick: VetoSidePick | null;
  teamAStartingSide: TeamSide;
  teamBStartingSide: TeamSide;
  scoreA: number | null;
  scoreB: number | null;
  defaultWinner: ForfeitWinnerSlot;
  defaultWinLabel: string | null;
  isJustPlayed: boolean;
  isPlayed: boolean;
  isUpcoming: boolean;
}

export interface PostMapViewModel {
  justPlayedMapKey: string;
  justPlayedMapTitle: string;
  justPlayedMapIndex: number;
  seriesScoreA: number;
  seriesScoreB: number;
  teamAOpeningWon: number;
  teamBOpeningWon: number;
  totalOpeningDuels: number;
  seriesMaps: PostMapSeriesCard[];
  teamAPlayers: PostMapPlayerRow[];
  teamBPlayers: PostMapPlayerRow[];
}

export interface ResolvePostMapParams {
  matchConfig: MatchConfig;
  matchHistory: MatchHistoryDatabase;
  hydratedTeamA: HydratedTeamView;
  hydratedTeamB: HydratedTeamView;
  live: LiveGsiTelemetry;
  liveLedger: Record<string, LiveMatchPlayerLedger>;
  players: PlayerMetadata[];
  activeFixtureId?: string | null;
  halftimeFormat?: HalftimeFormat | null;
  screenshotGameVersion?: ScreenshotGameVersion | null;
}

function formatMapTitle(rawMapName: string): string {
  const key = normalizeMapKey(rawMapName);
  if (key && MAP_DISPLAY_NAMES[key]) {
    return MAP_DISPLAY_NAMES[key].toUpperCase();
  }
  return (rawMapName || 'MIRAGE')
    .replace(/^workshop\/\d+\//i, '')
    .replace(/^(de_|cs_)/i, '')
    .replace(/_/g, ' ')
    .trim()
    .toUpperCase();
}

function resolveActiveSeriesId(params: {
  activeFixtureId?: string | null;
  teamAId: string;
  teamBId: string;
  matchHistory: MatchHistoryDatabase;
}): string {
  if (params.matchHistory.activeSeriesId) {
    return params.matchHistory.activeSeriesId;
  }
  if (params.activeFixtureId && params.activeFixtureId.trim()) {
    return `series-fix-${params.activeFixtureId.trim()}`;
  }
  return `series-${params.teamAId || 'teamA'}-vs-${params.teamBId || 'teamB'}`;
}

function hasRecordedMapData(rec: MapHistoryRecord): boolean {
  return (
    Object.keys(rec.rounds ?? {}).length > 0 ||
    rec.scoreA > 0 ||
    rec.scoreB > 0 ||
    rec.isCompleted
  );
}

function resolveCandidateMapsForSeries(params: {
  matchHistory: MatchHistoryDatabase;
  activeSeriesId: string;
  teamAId: string;
  teamBId: string;
}): MapHistoryRecord[] {
  const allMaps = Object.values(params.matchHistory.maps ?? {});
  const bySeries = allMaps.filter((m) => m.seriesId === params.activeSeriesId);
  if (bySeries.length > 0) return bySeries;
  const byTeams = allMaps.filter(
    (m) =>
      (m.teamAId === params.teamAId && m.teamBId === params.teamBId) ||
      (params.matchHistory.activeMatchId && m.matchId === params.matchHistory.activeMatchId),
  );
  if (byTeams.length > 0) return byTeams;
  if (params.matchHistory.activeMatchId && params.matchHistory.maps?.[params.matchHistory.activeMatchId]) {
    return [params.matchHistory.maps[params.matchHistory.activeMatchId]];
  }
  return [];
}

function pickMostRecentMapRecord(
  maps: MapHistoryRecord[],
  activeMatchId: string | null,
): MapHistoryRecord | null {
  if (maps.length === 0) return null;
  const played = maps.filter(hasRecordedMapData);
  const pool = played.length > 0 ? played : maps;
  return [...pool].sort((a, b) => {
    const aHasRounds = Object.keys(a.rounds ?? {}).length > 0 ? 1 : 0;
    const bHasRounds = Object.keys(b.rounds ?? {}).length > 0 ? 1 : 0;
    if (b.updatedAtMs !== a.updatedAtMs) {
      return b.updatedAtMs - a.updatedAtMs;
    }
    if (bHasRounds !== aHasRounds) return bHasRounds - aHasRounds;
    const aActive = a.matchId === activeMatchId ? 1 : 0;
    const bActive = b.matchId === activeMatchId ? 1 : 0;
    return bActive - aActive;
  })[0];
}

function pickBestHistoryRecordForMapKey(
  maps: MapHistoryRecord[],
  mapKey: string,
  activeMatchId: string | null,
): MapHistoryRecord | null {
  const matching = maps.filter((m) => normalizeMapKey(m.mapName) === mapKey);
  if (matching.length === 0) return null;
  return pickMostRecentMapRecord(matching, activeMatchId);
}

function sortPlayerRows(rows: PostMapPlayerRow[]): PostMapPlayerRow[] {
  const sorted = [...rows]
    .sort((a, b) => {
      if (b.sxRating !== a.sxRating) return b.sxRating - a.sxRating;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.adr !== a.adr) return b.adr - a.adr;
      return a.alias.localeCompare(b.alias);
    })
    .slice(0, 5);
  return sorted.map((row, idx) => ({
    ...row,
    isTopRated: idx === 0,
  }));
}

interface PlayerAccumulator {
  steamId64: string;
  alias: string;
  teamId: string;
  side?: TeamSide;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  rounds: number;
  kastRounds: number;
  survivedRounds: number;
  openingKills: number;
  openingDeaths: number;
  multiKillRounds: number;
  clutchesWon: number;
}

export function resolvePostMapViewModel(params: ResolvePostMapParams): PostMapViewModel {
  const {
    matchConfig,
    matchHistory,
    hydratedTeamA,
    hydratedTeamB,
    live,
    liveLedger,
    players,
    activeFixtureId,
  } = params;

  const teamAId = hydratedTeamA.meta.id || matchConfig.teamAId || 'team-a';
  const teamBId = hydratedTeamB.meta.id || matchConfig.teamBId || 'team-b';

  const forfeitWinner = normalizeForfeitWinner(matchConfig.forfeitWinner);
  const forfeitScores = resolveForfeitSeriesScores(matchConfig.seriesFormat, forfeitWinner);
  const seriesScoreA = forfeitScores ? forfeitScores.teamASeriesScore : hydratedTeamA.seriesScore;
  const seriesScoreB = forfeitScores ? forfeitScores.teamBSeriesScore : hydratedTeamB.seriesScore;

  const activeSeriesId = resolveActiveSeriesId({
    activeFixtureId,
    teamAId,
    teamBId,
    matchHistory,
  });
  const seriesRecord = matchHistory.series?.[activeSeriesId];
  const candidateMaps = resolveCandidateMapsForSeries({
    matchHistory,
    activeSeriesId,
    teamAId,
    teamBId,
  });

  const justPlayedMapRecord = pickMostRecentMapRecord(
    candidateMaps,
    matchHistory.activeMatchId ?? null,
  );

  const rawVetoSteps: VetoStep[] =
    Array.isArray(matchConfig.vetoSteps) && matchConfig.vetoSteps.length > 0
      ? matchConfig.vetoSteps
      : seriesRecord?.vetoSteps ?? [];

  const pickedOrDecider = rawVetoSteps.filter(
    (s) => s.action === 'PICK' || s.action === 'DECIDER',
  );

  const liveMapKey = normalizeMapKey(live.map.name);
  const configMapKey = normalizeMapKey(matchConfig.currentMapName);
  const recordMapKey = justPlayedMapRecord ? normalizeMapKey(justPlayedMapRecord.mapName) : '';
  const liveHasScoreOrEnded =
    live.map.ctScore + live.map.tScore > 0 ||
    live.map.phase === 'gameover' ||
    live.map.phase === 'intermission';

  let justPlayedStepIndex = -1;
  if (pickedOrDecider.length > 0) {
    if (recordMapKey) {
      justPlayedStepIndex = pickedOrDecider.findIndex(
        (s) => normalizeMapKey(s.mapName) === recordMapKey,
      );
    }
    if (justPlayedStepIndex < 0) {
      justPlayedStepIndex = pickedOrDecider.findIndex((s) => s.status === 'LIVE');
    }
    if (justPlayedStepIndex < 0 && liveMapKey && liveHasScoreOrEnded) {
      justPlayedStepIndex = pickedOrDecider.findIndex(
        (s) => normalizeMapKey(s.mapName) === liveMapKey,
      );
    }
    if (justPlayedStepIndex < 0) {
      for (let i = pickedOrDecider.length - 1; i >= 0; i -= 1) {
        const s = pickedOrDecider[i];
        const hasScore = (s.scoreA ?? 0) + (s.scoreB ?? 0) > 0;
        const hasDefaultWin = normalizeForfeitWinner(s.defaultWinner) !== null;
        if (s.status === 'COMPLETED' || hasScore || hasDefaultWin) {
          justPlayedStepIndex = i;
          break;
        }
      }
    }
    if (justPlayedStepIndex < 0 && configMapKey) {
      justPlayedStepIndex = pickedOrDecider.findIndex(
        (s) => normalizeMapKey(s.mapName) === configMapKey,
      );
    }
    if (justPlayedStepIndex < 0 && liveMapKey) {
      justPlayedStepIndex = pickedOrDecider.findIndex(
        (s) => normalizeMapKey(s.mapName) === liveMapKey,
      );
    }
    if (justPlayedStepIndex < 0) {
      justPlayedStepIndex = 0;
    }
  }

  const vetoTeamCtx = {
    teamAId,
    teamBId,
    teamAMeta: hydratedTeamA.meta,
    teamBMeta: hydratedTeamB.meta,
  };

  const resolveStepSides = (
    step: VetoStep | null,
    matchedRecord: MapHistoryRecord | null,
    isJustPlayed: boolean,
  ): { teamAStartingSide: TeamSide; teamBStartingSide: TeamSide } => {
    if (matchedRecord && (matchedRecord.initialTeamASide === 'CT' || matchedRecord.initialTeamASide === 'T')) {
      const aSide = matchedRecord.initialTeamASide;
      return {
        teamAStartingSide: aSide,
        teamBStartingSide: aSide === 'CT' ? 'T' : 'CT',
      };
    }
    if (step && (step.sidePick === 'CT' || step.sidePick === 'T')) {
      const sidePickerSlot = resolveVetoStepSidePickerSlot(step, vetoTeamCtx);
      const aSide: TeamSide =
        sidePickerSlot === 'TEAM_A'
          ? step.sidePick
          : step.sidePick === 'CT'
          ? 'T'
          : 'CT';
      return {
        teamAStartingSide: aSide,
        teamBStartingSide: aSide === 'CT' ? 'T' : 'CT',
      };
    }
    if (isJustPlayed) {
      return {
        teamAStartingSide: hydratedTeamA.side,
        teamBStartingSide: hydratedTeamB.side,
      };
    }
    const fallbackA: TeamSide = matchConfig.teamASide === 'T' ? 'T' : 'CT';
    return {
      teamAStartingSide: fallbackA,
      teamBStartingSide: fallbackA === 'CT' ? 'T' : 'CT',
    };
  };

  const effectiveScreenshotGameVersion: ScreenshotGameVersion =
    params.screenshotGameVersion === 'CSGO_LEGACY' || params.screenshotGameVersion === 'CS2'
      ? params.screenshotGameVersion
      : resolveMapScreenshotGameVersion({
          liveGameSource: live.gameSource,
          halftimeFormat: params.halftimeFormat,
        });

  let seriesMaps: PostMapSeriesCard[];
  if (pickedOrDecider.length > 0) {
    seriesMaps = pickedOrDecider.map((step, idx) => {
      const mapKey = normalizeMapKey(step.mapName) || step.mapName;
      const matchedRecord = pickBestHistoryRecordForMapKey(
        candidateMaps,
        mapKey,
        matchHistory.activeMatchId ?? null,
      );
      const isJustPlayed = idx === justPlayedStepIndex;
      const defaultWinner = normalizeForfeitWinner(step.defaultWinner);
      const defaultWinLabel = defaultWinner
        ? normalizeMapDefaultWinLabel(step.defaultWinLabel)
        : null;

      let scoreA: number | null = null;
      let scoreB: number | null = null;

      if (!defaultWinner) {
        if (
          typeof step.scoreA === 'number' &&
          typeof step.scoreB === 'number' &&
          (step.scoreA > 0 || step.scoreB > 0 || step.status === 'COMPLETED')
        ) {
          scoreA = step.scoreA;
          scoreB = step.scoreB;
        } else if (
          matchedRecord &&
          (matchedRecord.scoreA > 0 ||
            matchedRecord.scoreB > 0 ||
            matchedRecord.isCompleted ||
            Object.keys(matchedRecord.rounds ?? {}).length > 0)
        ) {
          scoreA = matchedRecord.scoreA;
          scoreB = matchedRecord.scoreB;
        } else if (
          isJustPlayed ||
          (liveMapKey === mapKey &&
            (step.status === 'LIVE' ||
              (idx <= justPlayedStepIndex && liveHasScoreOrEnded)))
        ) {
          if (hydratedTeamA.roundScore > 0 || hydratedTeamB.roundScore > 0 || isJustPlayed) {
            scoreA = hydratedTeamA.roundScore;
            scoreB = hydratedTeamB.roundScore;
          }
        }
      }

      const { teamAStartingSide, teamBStartingSide } = resolveStepSides(
        step,
        matchedRecord,
        isJustPlayed,
      );

      const isPlayed =
        isJustPlayed ||
        step.status === 'COMPLETED' ||
        Boolean(defaultWinner) ||
        (scoreA !== null && scoreB !== null && (scoreA > 0 || scoreB > 0));

      return {
        id: step.id || `${mapKey}-${idx}`,
        mapKey,
        displayName: formatMapTitle(step.mapName),
        screenshotUrl: resolveMapScreenshot(step.mapName, effectiveScreenshotGameVersion),
        action: step.action === 'DECIDER' ? 'DECIDER' : 'PICK',
        pickerSlot: resolveVetoStepPickerSlot(step, vetoTeamCtx),
        sidePick: step.sidePick ?? null,
        teamAStartingSide,
        teamBStartingSide,
        scoreA,
        scoreB,
        defaultWinner,
        defaultWinLabel,
        isJustPlayed,
        isPlayed,
        isUpcoming: !isPlayed,
      };
    });
  } else {
    const fallbackMapName =
      justPlayedMapRecord?.mapName ||
      live.map.name ||
      matchConfig.currentMapName ||
      'de_mirage';
    const mapKey = normalizeMapKey(fallbackMapName) || fallbackMapName;
    const scoreA = justPlayedMapRecord ? justPlayedMapRecord.scoreA : hydratedTeamA.roundScore;
    const scoreB = justPlayedMapRecord ? justPlayedMapRecord.scoreB : hydratedTeamB.roundScore;
    const { teamAStartingSide, teamBStartingSide } = resolveStepSides(
      null,
      justPlayedMapRecord,
      true,
    );
    justPlayedStepIndex = 0;
    seriesMaps = [
      {
        id: `single-${mapKey}`,
        mapKey,
        displayName: formatMapTitle(fallbackMapName),
        screenshotUrl: resolveMapScreenshot(fallbackMapName, effectiveScreenshotGameVersion),
        action: 'DECIDER',
        pickerSlot: 'DECIDER',
        sidePick: null,
        teamAStartingSide,
        teamBStartingSide,
        scoreA,
        scoreB,
        defaultWinner: null,
        defaultWinLabel: null,
        isJustPlayed: true,
        isPlayed: true,
        isUpcoming: false,
      },
    ];
  }

  const activeCard = seriesMaps[justPlayedStepIndex] ?? seriesMaps[0];
  const justPlayedMapKey = activeCard?.mapKey || recordMapKey || liveMapKey || configMapKey || 'de_mirage';
  const justPlayedMapTitle = activeCard?.displayName || formatMapTitle(justPlayedMapKey);

  // Resolve the exact MapHistoryRecord matching the highlighted just-played map
  const statsMapRecord =
    pickBestHistoryRecordForMapKey(
      candidateMaps,
      justPlayedMapKey,
      matchHistory.activeMatchId ?? null,
    ) ??
    (justPlayedMapRecord && normalizeMapKey(justPlayedMapRecord.mapName) === justPlayedMapKey
      ? justPlayedMapRecord
      : null);

  const playerMetaById = new Map<string, PlayerMetadata>();
  for (const pm of players) {
    playerMetaById.set(pm.steamId64, pm);
  }
  const teamASteamIds = new Set<string>([
    ...hydratedTeamA.players.map((p) => p.steamId64),
    ...players.filter((p) => p.teamId === teamAId).map((p) => p.steamId64),
  ]);
  const teamBSteamIds = new Set<string>([
    ...hydratedTeamB.players.map((p) => p.steamId64),
    ...players.filter((p) => p.teamId === teamBId).map((p) => p.steamId64),
  ]);

  const resolvePlayerTeamSlot = (
    steamId64: string,
    recordTeamId?: string,
    recordSide?: TeamSide,
    roundTeamASide?: TeamSide,
  ): 'teamA' | 'teamB' | null => {
    const metaTeamId = playerMetaById.get(steamId64)?.teamId;
    if (metaTeamId === teamAId) return 'teamA';
    if (metaTeamId === teamBId) return 'teamB';
    if (recordTeamId === teamAId) return 'teamA';
    if (recordTeamId === teamBId) return 'teamB';
    if (teamASteamIds.has(steamId64)) return 'teamA';
    if (teamBSteamIds.has(steamId64)) return 'teamB';
    if (recordSide && roundTeamASide) {
      return recordSide === roundTeamASide ? 'teamA' : 'teamB';
    }
    return null;
  };

  const mapRounds = Object.values(statsMapRecord?.rounds ?? {});
  let teamAOpeningWon = 0;
  let teamBOpeningWon = 0;
  let teamAPlayers: PostMapPlayerRow[] = [];
  let teamBPlayers: PostMapPlayerRow[] = [];

  if (mapRounds.length > 0) {
    const accMap = new Map<string, PlayerAccumulator>();
    const mapTeamAId = statsMapRecord?.teamAId || teamAId;
    const mapTeamBId = statsMapRecord?.teamBId || teamBId;

    for (const round of mapRounds) {
      if (!round) continue;
      let openingWinnerSlot: 'teamA' | 'teamB' | null = null;
      if (round.openingKillTeamId) {
        if (round.openingKillTeamId === teamAId || round.openingKillTeamId === mapTeamAId) {
          openingWinnerSlot = 'teamA';
        } else if (round.openingKillTeamId === teamBId || round.openingKillTeamId === mapTeamBId) {
          openingWinnerSlot = 'teamB';
        }
      }
      if (!openingWinnerSlot && round.openingKillSteamId) {
        openingWinnerSlot = resolvePlayerTeamSlot(
          round.openingKillSteamId,
          round.players?.[round.openingKillSteamId]?.teamId,
          round.players?.[round.openingKillSteamId]?.side,
          round.teamASide,
        );
      }
      if (!openingWinnerSlot) {
        const openingEntry = Object.values(round.players ?? {}).find((p) => p?.openingKill);
        if (openingEntry) {
          openingWinnerSlot = resolvePlayerTeamSlot(
            openingEntry.steamId64,
            openingEntry.teamId,
            openingEntry.side,
            round.teamASide,
          );
        }
      }

      if (openingWinnerSlot === 'teamA') {
        teamAOpeningWon += 1;
      } else if (openingWinnerSlot === 'teamB') {
        teamBOpeningWon += 1;
      }

      for (const [steamId64, pRec] of Object.entries(round.players ?? {}) as Array<
        [string, PlayerRoundTelemetryRecord]
      >) {
        if (!steamId64 || !pRec) continue;
        const meta = playerMetaById.get(steamId64);
        const existing = accMap.get(steamId64) ?? {
          steamId64,
          alias: (meta?.alias || pRec.alias || steamId64).trim(),
          teamId: meta?.teamId || pRec.teamId || '',
          side: pRec.side,
          kills: 0,
          deaths: 0,
          assists: 0,
          damage: 0,
          rounds: 0,
          kastRounds: 0,
          survivedRounds: 0,
          openingKills: 0,
          openingDeaths: 0,
          multiKillRounds: 0,
          clutchesWon: 0,
        };
        existing.rounds += 1;
        existing.kills += pRec.kills ?? 0;
        existing.deaths += pRec.deaths ?? 0;
        existing.assists += pRec.assists ?? 0;
        existing.damage += pRec.damage ?? 0;
        if (pRec.kast) existing.kastRounds += 1;
        if (pRec.survived) existing.survivedRounds += 1;
        if (pRec.openingKill) existing.openingKills += 1;
        if (pRec.openingDeath) existing.openingDeaths += 1;
        if ((pRec.kills ?? 0) >= 2) existing.multiKillRounds += 1;
        if (pRec.clutchWonAny) existing.clutchesWon += 1;
        accMap.set(steamId64, existing);
      }
    }

    const teamARawRows: PostMapPlayerRow[] = [];
    const teamBRawRows: PostMapPlayerRow[] = [];

    for (const acc of accMap.values()) {
      const slot = resolvePlayerTeamSlot(
        acc.steamId64,
        acc.teamId,
        acc.side,
        statsMapRecord?.initialTeamASide,
      );
      if (!slot) continue;
      const sxRating =
        acc.rounds > 0
          ? computeSxRating2FromTotals({
              kills: acc.kills,
              deaths: acc.deaths,
              assists: acc.assists,
              damage: acc.damage,
              rounds: acc.rounds,
              kastRounds: acc.kastRounds,
              survivedRounds: acc.survivedRounds,
              openingKills: acc.openingKills,
              openingDeaths: acc.openingDeaths,
              multiKillRounds: acc.multiKillRounds,
              clutchesWon: acc.clutchesWon,
            })
          : 1.0;
      const adr = acc.rounds > 0 ? Number((acc.damage / acc.rounds).toFixed(1)) : 0;
      const row: PostMapPlayerRow = {
        steamId64: acc.steamId64,
        alias: acc.alias,
        sxRating,
        kills: acc.kills,
        adr,
        isTopRated: false,
      };
      if (slot === 'teamA') teamARawRows.push(row);
      else teamBRawRows.push(row);
    }

    const padRoster = (rows: PostMapPlayerRow[], teamPlayers: HydratedPlayer[], regTeamId: string) => {
      const seen = new Set(rows.map((r) => r.steamId64));
      for (const hp of teamPlayers) {
        if (rows.length >= 5) break;
        if (seen.has(hp.steamId64)) continue;
        seen.add(hp.steamId64);
        rows.push({
          steamId64: hp.steamId64,
          alias: hp.alias,
          sxRating: 1.0,
          kills: 0,
          adr: 0,
          isTopRated: false,
        });
      }
      for (const pm of players) {
        if (rows.length >= 5) break;
        if (pm.teamId !== regTeamId || seen.has(pm.steamId64)) continue;
        seen.add(pm.steamId64);
        rows.push({
          steamId64: pm.steamId64,
          alias: pm.alias || pm.steamId64,
          sxRating: 1.0,
          kills: 0,
          adr: 0,
          isTopRated: false,
        });
      }
    };

    padRoster(teamARawRows, hydratedTeamA.players, teamAId);
    padRoster(teamBRawRows, hydratedTeamB.players, teamBId);

    teamAPlayers = sortPlayerRows(teamARawRows);
    teamBPlayers = sortPlayerRows(teamBRawRows);
  } else {
    // Fallback to live telemetry / liveLedger / registered metadata when map history has no rounds recorded yet
    const buildFallbackTeamData = (
      teamView: HydratedTeamView,
      regTeamId: string,
    ): { rows: PostMapPlayerRow[]; openingWins: number } => {
      const hydratedById = new Map(teamView.players.map((p) => [p.steamId64, p]));
      const orderedIds: string[] = [];
      for (const p of teamView.players) {
        if (!orderedIds.includes(p.steamId64)) orderedIds.push(p.steamId64);
      }
      for (const pm of players) {
        if (pm.teamId === regTeamId && !orderedIds.includes(pm.steamId64)) {
          orderedIds.push(pm.steamId64);
        }
      }

      const completedRounds = Math.max(
        1,
        (activeCard?.scoreA ?? hydratedTeamA.roundScore) +
          (activeCard?.scoreB ?? hydratedTeamB.roundScore),
      );
      let openingWins = 0;
      const rows: PostMapPlayerRow[] = [];

      for (const steamId64 of orderedIds.slice(0, 5)) {
        const hp = hydratedById.get(steamId64);
        const pm = playerMetaById.get(steamId64);
        const led = liveLedger[steamId64];

        const alias = (hp?.alias || pm?.alias || led?.name || steamId64).trim();
        const kills = hp ? hp.kills : led ? led.kills : pm?.statKills ?? 0;
        const deaths = hp ? hp.deaths : led ? led.deaths : pm?.statDeaths ?? 0;
        const assists = hp ? hp.assists : led ? led.assists : 0;
        const adr = hp
          ? Number((hp.adr ?? 0).toFixed(1))
          : led && led.roundsPlayed > 0
          ? Number((led.damage / led.roundsPlayed).toFixed(1))
          : Number((pm?.statAdr ?? 0).toFixed(1));

        let sxRating = 1.0;
        if (led) {
          sxRating = computeLivePlayerRating(led);
        } else if (hp && (hp.kills > 0 || hp.deaths > 0 || hp.adr > 0)) {
          sxRating = computeLivePlayerRating({
            steamId64,
            name: alias,
            teamSide: teamView.side,
            kills,
            deaths,
            assists,
            mvps: hp.mvps ?? 0,
            damage: hp.damage ?? Math.round(adr * completedRounds),
            hsKills: Math.round((kills * (hp.hsPercent ?? 0)) / 100),
            ecoKills: 0,
            roundsPlayed: completedRounds,
            kastRounds: Math.min(completedRounds, Math.max(kills + assists, Math.round(completedRounds * 0.7))),
            k2: 0,
            k3: 0,
            k4: 0,
            k5: 0,
            openingKills: 0,
            openingDeaths: 0,
            clutchesWon: 0,
            clutchAttempts: 0,
          });
        } else if (typeof pm?.statRating === 'number' && Number.isFinite(pm.statRating)) {
          sxRating = Number(pm.statRating.toFixed(2));
        }

        openingWins += led?.openingKills ?? pm?.statOpeningKills ?? 0;

        rows.push({
          steamId64,
          alias,
          sxRating,
          kills,
          adr,
          isTopRated: false,
        });
      }

      return {
        rows: sortPlayerRows(rows),
        openingWins,
      };
    };

    const teamAFallback = buildFallbackTeamData(hydratedTeamA, teamAId);
    const teamBFallback = buildFallbackTeamData(hydratedTeamB, teamBId);
    teamAPlayers = teamAFallback.rows;
    teamBPlayers = teamBFallback.rows;
    teamAOpeningWon = teamAFallback.openingWins;
    teamBOpeningWon = teamBFallback.openingWins;
  }

  const totalOpeningDuels = teamAOpeningWon + teamBOpeningWon;

  return {
    justPlayedMapKey,
    justPlayedMapTitle,
    justPlayedMapIndex: justPlayedStepIndex,
    seriesScoreA,
    seriesScoreB,
    teamAOpeningWon,
    teamBOpeningWon,
    totalOpeningDuels,
    seriesMaps,
    teamAPlayers,
    teamBPlayers,
  };
}
