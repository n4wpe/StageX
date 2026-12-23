import type {
  ChampionRosterSlot,
  ChampionsSceneConfig,
  FixtureItem,
  LiveGsiTelemetry,
  MatchConfig,
  MatchHistoryDatabase,
  PlayerMetadata,
  TeamMetadata,
  TournamentMvpSceneConfig,
} from '../types/stagex';
import { computeSxRating2FromTotals } from './matchHistoryTracker';
import { sanitizeChampionsConfig, sanitizeTournamentMvpConfig } from './defaultData';

export interface TournamentMvpCandidate {
  playerId: string;
  teamId: string;
  alias: string;
  teamName: string;
  portraitUrl: string;
  rating2Num: number;
  rating2: string;
  adrNum: number;
  adr: string;
  kdRatioNum: number;
  kdRatio: string;
  killsNum: number;
  kills: string;
  hsPctNum: number;
  hsPct: string;
  mapsPlayedNum: number;
  mapsPlayed: string;
  roundsPlayed: number;
  source: 'MATCH_HISTORY' | 'LIVE_TELEMETRY' | 'ROSTER_BASELINE';
}

export function buildChampionRosterForTeam(
  teamId: string,
  players: PlayerMetadata[],
): ChampionRosterSlot[] {
  const teamPlayers = teamId
    ? players.filter((p) => p.teamId === teamId).slice(0, 5)
    : [];

  return Array.from({ length: 5 }, (_, idx) => {
    const p = teamPlayers[idx];
    return {
      id: `champ-slot-${idx + 1}`,
      playerId: p?.steamId64 ?? '',
      alias: (p?.alias ?? '').trim() || `PLAYER ${idx + 1}`,
      avatarUrl: (p?.avatarUrl ?? '').trim(),
    };
  });
}

function isGrandFinalLabel(label?: string | null): boolean {
  const upper = (label ?? '').trim().toUpperCase();
  return upper.includes('GRAND FINAL') || upper === 'FINAL' || upper === 'FINALS';
}

/**
 * Auto-suggests the Grand Final winner, runner-up, series score, and 5-player roster
 * from tournament fixtures, match_history.json, or the currently active matchConfig.
 * Strictly omits country codes, player roles, and SteamID64 from displayed slot data.
 */
export function suggestChampionFromTournament(params: {
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  fixtures: FixtureItem[];
  matchConfig: MatchConfig;
  matchHistory: MatchHistoryDatabase;
}): ChampionsSceneConfig {
  const { teams, players, fixtures, matchConfig, matchHistory } = params;
  const teamSet = new Set(teams.map((t) => t.id));

  let winnerTeamId = '';
  let runnerUpTeamId = '';
  let scoreWin = 0;
  let scoreLose = 0;

  // 1. Check completed Grand Final fixture first
  const grandFinalFixture = fixtures.find(
    (f) =>
      isGrandFinalLabel(f.stageSubtitle) &&
      f.status === 'COMPLETED' &&
      (f.scoreA ?? 0) !== (f.scoreB ?? 0),
  );

  if (grandFinalFixture) {
    const sA = Math.max(0, grandFinalFixture.scoreA ?? 0);
    const sB = Math.max(0, grandFinalFixture.scoreB ?? 0);
    if (sA >= sB) {
      winnerTeamId = grandFinalFixture.teamAId;
      runnerUpTeamId = grandFinalFixture.teamBId;
      scoreWin = sA;
      scoreLose = sB;
    } else {
      winnerTeamId = grandFinalFixture.teamBId;
      runnerUpTeamId = grandFinalFixture.teamAId;
      scoreWin = sB;
      scoreLose = sA;
    }
  }

  // 2. Check completed series in match_history.json (preferring Grand Final fixture match, else most recent completed series)
  if (!winnerTeamId) {
    const completedSeries = Object.values(matchHistory.series ?? {})
      .filter((s) => s.isCompleted && Boolean(s.winnerTeamId))
      .sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));

    const gfSeries = completedSeries.find((s) => {
      if (!s.fixtureId) return false;
      const fx = fixtures.find((f) => f.id === s.fixtureId);
      return Boolean(fx && isGrandFinalLabel(fx.stageSubtitle));
    });

    const chosenSeries = gfSeries ?? completedSeries[0];
    if (chosenSeries && chosenSeries.winnerTeamId) {
      winnerTeamId = chosenSeries.winnerTeamId;
      const isTeamAWinner = chosenSeries.winnerTeamId === chosenSeries.teamAId;
      runnerUpTeamId = isTeamAWinner ? chosenSeries.teamBId : chosenSeries.teamAId;
      scoreWin = isTeamAWinner
        ? Math.max(chosenSeries.scoreA, chosenSeries.scoreB)
        : Math.max(chosenSeries.scoreB, chosenSeries.scoreA);
      scoreLose = Math.min(chosenSeries.scoreA, chosenSeries.scoreB);
    }
  }

  // 3. Fallback to active matchConfig leader/forfeit winner
  if (!winnerTeamId && (matchConfig.teamAId || matchConfig.teamBId)) {
    const sA = Math.max(0, matchConfig.teamASeriesScore ?? 0);
    const sB = Math.max(0, matchConfig.teamBSeriesScore ?? 0);
    if (matchConfig.forfeitWinner === 'teamA' || sA > sB) {
      winnerTeamId = matchConfig.teamAId;
      runnerUpTeamId = matchConfig.teamBId;
      scoreWin = Math.max(1, sA);
      scoreLose = sB;
    } else if (matchConfig.forfeitWinner === 'teamB' || sB > sA) {
      winnerTeamId = matchConfig.teamBId;
      runnerUpTeamId = matchConfig.teamAId;
      scoreWin = Math.max(1, sB);
      scoreLose = sA;
    } else {
      winnerTeamId = matchConfig.teamAId || teams[0]?.id || '';
      runnerUpTeamId = matchConfig.teamBId || teams[1]?.id || '';
      scoreWin = sA;
      scoreLose = sB;
    }
  }

  // 4. Final fallback to first registered team
  if (!winnerTeamId && teams.length > 0) {
    winnerTeamId = teams[0].id;
    runnerUpTeamId = teams[1]?.id ?? '';
  }

  const resolvedWinnerId = teamSet.has(winnerTeamId) ? winnerTeamId : winnerTeamId;
  const resolvedRunnerUpId =
    runnerUpTeamId && runnerUpTeamId !== resolvedWinnerId ? runnerUpTeamId : '';
  const hasRealScore = scoreWin > 0 || scoreLose > 0;
  const seriesScoreLabel = hasRealScore ? `${scoreWin}–${scoreLose}` : '2–0';

  return sanitizeChampionsConfig({
    teamId: resolvedWinnerId,
    teamNameOverride: '',
    runnerUpTeamId: resolvedRunnerUpId,
    showSeriesScore: Boolean(resolvedRunnerUpId || hasRealScore),
    seriesScoreLabel,
    roster: buildChampionRosterForTeam(resolvedWinnerId, players),
    updatedAtMs: Date.now(),
  });
}

/**
 * Aggregates tournament-wide player statistics from match_history.json across all recorded maps
 * (with fallback to live telemetry or registered player baseline stats when history is empty),
 * ranked by Rating 2.0 descending so the HUD Manager can pick or auto-fill the Tournament MVP.
 */
export function aggregateTournamentMvpCandidates(params: {
  teams: TeamMetadata[];
  players: PlayerMetadata[];
  matchHistory: MatchHistoryDatabase;
  live?: LiveGsiTelemetry | null;
}): TournamentMvpCandidate[] {
  const { teams, players, matchHistory, live } = params;
  const teamById = new Map<string, TeamMetadata>();
  for (const t of teams) {
    teamById.set(t.id, t);
  }
  const playerById = new Map<string, PlayerMetadata>();
  for (const p of players) {
    playerById.set(p.steamId64, p);
  }

  interface Accumulator {
    playerId: string;
    alias: string;
    teamId: string;
    kills: number;
    deaths: number;
    assists: number;
    headshots: number;
    damage: number;
    rounds: number;
    kastRounds: number;
    survivedRounds: number;
    openingKills: number;
    openingDeaths: number;
    multiKillRounds: number;
    clutchesWon: number;
    mapIds: Set<string>;
  }

  const accBySteamId = new Map<string, Accumulator>();
  const allMaps = Object.values(matchHistory.maps ?? {});

  for (const mapRec of allMaps) {
    const roundsObj = mapRec.rounds ?? {};
    for (const roundRec of Object.values(roundsObj)) {
      const playersInRound = roundRec.players ?? {};
      for (const [steamId64, pRec] of Object.entries(playersInRound)) {
        if (!steamId64 || !pRec) continue;
        let acc = accBySteamId.get(steamId64);
        if (!acc) {
          const meta = playerById.get(steamId64);
          acc = {
            playerId: steamId64,
            alias: (meta?.alias || pRec.alias || steamId64).trim(),
            teamId: meta?.teamId || pRec.teamId || '',
            kills: 0,
            deaths: 0,
            assists: 0,
            headshots: 0,
            damage: 0,
            rounds: 0,
            kastRounds: 0,
            survivedRounds: 0,
            openingKills: 0,
            openingDeaths: 0,
            multiKillRounds: 0,
            clutchesWon: 0,
            mapIds: new Set<string>(),
          };
          accBySteamId.set(steamId64, acc);
        }
        acc.rounds += 1;
        acc.kills += pRec.kills;
        acc.deaths += pRec.deaths;
        acc.assists += pRec.assists;
        acc.headshots += pRec.headshots;
        acc.damage += pRec.damage;
        if (pRec.kast) acc.kastRounds += 1;
        if (pRec.survived) acc.survivedRounds += 1;
        if (pRec.openingKill) acc.openingKills += 1;
        if (pRec.openingDeath) acc.openingDeaths += 1;
        if (pRec.kills >= 2) acc.multiKillRounds += 1;
        if (pRec.clutchWonAny) acc.clutchesWon += 1;
        acc.mapIds.add(mapRec.matchId);
      }
    }
  }

  const results: TournamentMvpCandidate[] = [];
  const seenIds = new Set<string>();

  for (const acc of accBySteamId.values()) {
    if (acc.rounds <= 0) continue;
    seenIds.add(acc.playerId);
    const meta = playerById.get(acc.playerId);
    const resolvedTeamId = meta?.teamId || acc.teamId;
    const team = resolvedTeamId ? teamById.get(resolvedTeamId) : undefined;
    const rating2Num = computeSxRating2FromTotals({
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
    });
    const adrNum = acc.damage / Math.max(1, acc.rounds);
    const kdRatioNum = acc.deaths > 0 ? acc.kills / acc.deaths : acc.kills;
    const hsPctNum = acc.kills > 0 ? Math.min(100, (acc.headshots / acc.kills) * 100) : 0;
    const mapsPlayedNum = Math.max(1, acc.mapIds.size);

    results.push({
      playerId: acc.playerId,
      teamId: resolvedTeamId,
      alias: (meta?.alias || acc.alias).trim() || 'MVP PLAYER',
      teamName: team?.name || 'CHAMPION TEAM',
      portraitUrl: (meta?.avatarUrl ?? '').trim(),
      rating2Num,
      rating2: rating2Num.toFixed(2),
      adrNum,
      adr: adrNum.toFixed(1),
      kdRatioNum,
      kdRatio: kdRatioNum.toFixed(2),
      killsNum: acc.kills,
      kills: String(acc.kills),
      hsPctNum,
      hsPct: `${Math.round(hsPctNum)}%`,
      mapsPlayedNum,
      mapsPlayed: String(mapsPlayedNum),
      roundsPlayed: acc.rounds,
      source: 'MATCH_HISTORY',
    });
  }

  // Include registered players not yet present in match_history.json using live telemetry or baseline metadata
  const liveMap = new Map((live?.players ?? []).map((lp) => [lp.steamId64, lp]));
  const liveRounds = Math.max(1, (live?.map?.ctScore ?? 0) + (live?.map?.tScore ?? 0));

  for (const p of players) {
    if (seenIds.has(p.steamId64)) continue;
    seenIds.add(p.steamId64);
    const team = p.teamId ? teamById.get(p.teamId) : undefined;
    const lp = liveMap.get(p.steamId64);
    const hasLive = Boolean(lp && (lp.kills > 0 || lp.deaths > 0 || lp.adr > 0));

    if (hasLive && lp) {
      const rounds = liveRounds;
      const kills = lp.kills;
      const deaths = lp.deaths;
      const damage = lp.damage ?? Math.round((lp.adr || 0) * rounds);
      const adrNum = rounds > 0 ? damage / rounds : lp.adr || 0;
      const kdRatioNum = deaths > 0 ? kills / deaths : kills;
      const hsPctNum = Math.max(0, Math.min(100, lp.hsPercent || 0));
      const rating2Num = computeSxRating2FromTotals({
        kills,
        deaths,
        assists: lp.assists,
        damage,
        rounds,
        kastRounds: Math.round(rounds * 0.72),
        survivedRounds: Math.max(0, rounds - deaths),
        openingKills: 0,
        openingDeaths: 0,
        multiKillRounds: 0,
        clutchesWon: 0,
      });

      results.push({
        playerId: p.steamId64,
        teamId: p.teamId || '',
        alias: p.alias.trim() || 'MVP PLAYER',
        teamName: team?.name || 'CHAMPION TEAM',
        portraitUrl: (p.avatarUrl ?? '').trim(),
        rating2Num,
        rating2: rating2Num.toFixed(2),
        adrNum,
        adr: adrNum.toFixed(1),
        kdRatioNum,
        kdRatio: kdRatioNum.toFixed(2),
        killsNum: kills,
        kills: String(kills),
        hsPctNum,
        hsPct: `${Math.round(hsPctNum)}%`,
        mapsPlayedNum: 1,
        mapsPlayed: '1',
        roundsPlayed: rounds,
        source: 'LIVE_TELEMETRY',
      });
    } else {
      const rounds = Math.max(1, p.statRoundsPlayed ?? 24);
      const kills = p.statKills ?? Math.round((p.statKd ?? 1.15) * 16);
      const deaths = p.statDeaths ?? 16;
      const adrNum = p.statAdr ?? (p.statDamage ? p.statDamage / rounds : 80);
      const kdRatioNum = p.statKd ?? (deaths > 0 ? kills / deaths : kills);
      const hsPctNum = Math.max(0, Math.min(100, p.statHsPercent ?? 48));
      const rating2Num =
        p.statRating ??
        computeSxRating2FromTotals({
          kills,
          deaths,
          assists: Math.round(rounds * 0.18),
          damage: Math.round(adrNum * rounds),
          rounds,
          kastRounds: Math.round(((p.statKast ?? 72) / 100) * rounds),
          survivedRounds: Math.max(0, rounds - deaths),
          openingKills: p.statOpeningKills ?? 0,
          openingDeaths: 0,
          multiKillRounds: 0,
          clutchesWon: p.statClutches ?? 0,
        });
      const mapsPlayedNum = Math.max(1, Math.round(rounds / 22));

      results.push({
        playerId: p.steamId64,
        teamId: p.teamId || '',
        alias: p.alias.trim() || 'MVP PLAYER',
        teamName: team?.name || 'CHAMPION TEAM',
        portraitUrl: (p.avatarUrl ?? '').trim(),
        rating2Num,
        rating2: rating2Num.toFixed(2),
        adrNum,
        adr: adrNum.toFixed(1),
        kdRatioNum,
        kdRatio: kdRatioNum.toFixed(2),
        killsNum: kills,
        kills: String(kills),
        hsPctNum,
        hsPct: `${Math.round(hsPctNum)}%`,
        mapsPlayedNum,
        mapsPlayed: String(mapsPlayedNum),
        roundsPlayed: rounds,
        source: 'ROSTER_BASELINE',
      });
    }
  }

  return results.sort((a, b) => {
    // Prefer real match history entries over baseline entries
    if (a.source === 'MATCH_HISTORY' && b.source !== 'MATCH_HISTORY') return -1;
    if (b.source === 'MATCH_HISTORY' && a.source !== 'MATCH_HISTORY') return 1;
    if (b.rating2Num !== a.rating2Num) return b.rating2Num - a.rating2Num;
    if (b.adrNum !== a.adrNum) return b.adrNum - a.adrNum;
    return b.killsNum - a.killsNum;
  });
}

export function buildTournamentMvpConfigFromCandidate(
  candidate: TournamentMvpCandidate,
): TournamentMvpSceneConfig {
  return sanitizeTournamentMvpConfig({
    playerId: candidate.playerId,
    teamId: candidate.teamId,
    alias: candidate.alias,
    teamName: candidate.teamName,
    portraitUrl: candidate.portraitUrl,
    rating2: candidate.rating2,
    adr: candidate.adr,
    kdRatio: candidate.kdRatio,
    kills: candidate.kills,
    hsPct: candidate.hsPct,
    mapsPlayed: candidate.mapsPlayed,
    updatedAtMs: Date.now(),
  });
}
