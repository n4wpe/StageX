/**
 * Match Statistics, KAST (5-second trade window), ADR, HS%, Opening K/D,
 * Utility Damage, and Half-Time Score calculator for CS:GO & CS2 parsed demos.
 */

import type {
  DemoCombatEventRecord,
  DemoMatchMetadata,
  DemoPlayerMatchStats,
  DemoRoundSummary,
  DemoUtilityAndBombEvent,
} from '../../src/types/demoParser';
import type { TeamSide } from '../../src/types/stagex';

const UTILITY_WEAPON_NAMES = new Set([
  'hegrenade',
  'inferno',
  'molotov',
  'incgrenade',
  'flashbang',
  'smokegrenade',
  'decoy',
]);

export function isUtilityWeapon(weapon: string): boolean {
  const normalized = weapon.trim().replace(/^weapon_/i, '').toLowerCase();
  return UTILITY_WEAPON_NAMES.has(normalized);
}

export interface RosterSeedPlayer {
  steamId64: string;
  name: string;
  isBot?: boolean;
  team?: TeamSide | 'SPEC';
}

export function calculateHalfTimeScore(
  rounds: ReadonlyArray<DemoRoundSummary>,
): DemoMatchMetadata['halfTimeScore'] {
  const liveRounds = rounds.filter((r) => !r.isWarmup && r.roundNumber > 0);
  if (liveRounds.length < 2) return null;
  // Detect CS2 MR12 (halftime after round 12) vs CS:GO MR15 (halftime after round 15)
  const targetHalfRound =
    liveRounds.length >= 25
      ? 15
      : liveRounds.length >= 13
      ? 12
      : Math.floor(liveRounds.length / 2);
  const halfRound =
    liveRounds.find((r) => r.roundNumber === targetHalfRound) ??
    liveRounds[Math.min(liveRounds.length - 1, Math.max(0, targetHalfRound - 1))];
  if (!halfRound) return null;
  return {
    ct: halfRound.ctScoreAfter,
    t: halfRound.tScoreAfter,
    roundNumber: halfRound.roundNumber,
  };
}

export function computePlayerMatchStats(options: {
  roster: ReadonlyArray<RosterSeedPlayer>;
  rounds: ReadonlyArray<DemoRoundSummary>;
  combatEvents: ReadonlyArray<DemoCombatEventRecord>;
  utilityAndBombEvents?: ReadonlyArray<DemoUtilityAndBombEvent>;
  tickRate: number;
}): DemoPlayerMatchStats[] {
  const tickRate = Math.max(1, Math.round(options.tickRate || 64));
  const tradeWindowTicks = Math.round(5.0 * tickRate);

  const warmupRoundNumbers = new Set<number>();
  const liveRounds: DemoRoundSummary[] = [];
  for (const r of options.rounds) {
    if (r.isWarmup || r.roundNumber <= 0) {
      warmupRoundNumbers.add(r.roundNumber);
    } else {
      liveRounds.push(r);
    }
  }

  const isWarmupEvent = (roundNumber: number): boolean =>
    roundNumber <= 0 || warmupRoundNumbers.has(roundNumber);

  const playerMap = new Map<
    string,
    {
      steamId64: string;
      name: string;
      isBot: boolean;
      team: TeamSide | 'SPEC';
      kills: number;
      deaths: number;
      assists: number;
      headshots: number;
      totalDamage: number;
      utilityDamage: number;
      openingKills: number;
      openingDeaths: number;
      roundsPlayed: number;
      kastRounds: number;
    }
  >();

  const ensurePlayer = (
    steamId64: string | null | undefined,
    fallbackName?: string | null,
    fallbackTeam?: TeamSide | 'SPEC',
    isBot = false,
  ) => {
    const id = (steamId64 ?? '').trim();
    if (!id || id === '0') return null;
    let existing = playerMap.get(id);
    if (!existing) {
      existing = {
        steamId64: id,
        name: (fallbackName || '').trim() || `Player ${playerMap.size + 1}`,
        isBot: isBot || id.startsWith('BOT'),
        team: fallbackTeam || 'SPEC',
        kills: 0,
        deaths: 0,
        assists: 0,
        headshots: 0,
        totalDamage: 0,
        utilityDamage: 0,
        openingKills: 0,
        openingDeaths: 0,
        roundsPlayed: 0,
        kastRounds: 0,
      };
      playerMap.set(id, existing);
    } else {
      if (fallbackName && fallbackName.trim() && existing.name.startsWith('Player ')) {
        existing.name = fallbackName.trim();
      }
      if (fallbackTeam && fallbackTeam !== 'SPEC' && existing.team === 'SPEC') {
        existing.team = fallbackTeam;
      }
    }
    return existing;
  };

  for (const seed of options.roster) {
    ensurePlayer(seed.steamId64, seed.name, seed.team ?? 'SPEC', Boolean(seed.isBot));
  }

  for (const ev of options.combatEvents) {
    if (ev.attackerSteamId64) ensurePlayer(ev.attackerSteamId64, ev.attackerName);
    if (ev.victimSteamId64) ensurePlayer(ev.victimSteamId64, ev.victimName);
    if (ev.assisterSteamId64) ensurePlayer(ev.assisterSteamId64, ev.assisterName);
  }

  // Group live combat events by roundNumber (exclude pre-match warmup segment)
  const eventsByRound = new Map<number, DemoCombatEventRecord[]>();
  for (const ev of options.combatEvents) {
    if (isWarmupEvent(ev.roundNumber)) continue;
    const roundNum = ev.roundNumber > 0 ? ev.roundNumber : 1;
    const list = eventsByRound.get(roundNum);
    if (list) list.push(ev);
    else eventsByRound.set(roundNum, [ev]);
  }

  // Tally combat totals & round KAST/openings
  const roundNumbers =
    liveRounds.length > 0
      ? liveRounds.map((r) => r.roundNumber)
      : Array.from(eventsByRound.keys()).sort((a, b) => a - b);

  for (const roundNum of roundNumbers) {
    const roundEvents = (eventsByRound.get(roundNum) ?? []).slice().sort((a, b) => a.tick - b.tick);
    const roundKills = roundEvents.filter((e) => e.kind === 'kill');
    const roundDamages = roundEvents.filter((e) => e.kind === 'damage');

    const killOrAssistSet = new Set<string>();
    const diedInRound = new Map<string, { deathTick: number; killerId: string | null }>();

    // Opening duel (first valid PvP kill of the round)
    const firstKill = roundKills.find(
      (k) => k.victimSteamId64 && k.attackerSteamId64 && k.victimSteamId64 !== k.attackerSteamId64,
    );
    if (firstKill) {
      const opener = ensurePlayer(firstKill.attackerSteamId64, firstKill.attackerName);
      const opened = ensurePlayer(firstKill.victimSteamId64, firstKill.victimName);
      if (opener) opener.openingKills += 1;
      if (opened) opened.openingDeaths += 1;
    }

    for (const k of roundKills) {
      const attacker = ensurePlayer(k.attackerSteamId64, k.attackerName);
      const victim = ensurePlayer(k.victimSteamId64, k.victimName);
      const assister = ensurePlayer(k.assisterSteamId64, k.assisterName);

      if (attacker && victim && attacker.steamId64 !== victim.steamId64) {
        attacker.kills += 1;
        if (k.headshot) attacker.headshots += 1;
        killOrAssistSet.add(attacker.steamId64);
      }
      if (victim) {
        victim.deaths += 1;
        diedInRound.set(victim.steamId64, {
          deathTick: k.tick,
          killerId: attacker?.steamId64 ?? null,
        });
      }
      if (assister && victim && assister.steamId64 !== victim.steamId64) {
        assister.assists += 1;
        killOrAssistSet.add(assister.steamId64);
      }
    }

    for (const d of roundDamages) {
      const attacker = ensurePlayer(d.attackerSteamId64, d.attackerName);
      const victim = ensurePlayer(d.victimSteamId64, d.victimName);
      if (!attacker || !victim || attacker.steamId64 === victim.steamId64) continue;
      const dmg = Math.max(0, Math.round(d.damage));
      attacker.totalDamage += dmg;
      if (isUtilityWeapon(d.weapon)) {
        attacker.utilityDamage += dmg;
      }
    }

    // Determine traded players: victim's killer dies within tradeWindowTicks after victim's death
    const tradedPlayers = new Set<string>();
    for (const [victimId, info] of diedInRound.entries()) {
      if (!info.killerId) continue;
      const killerDeath = diedInRound.get(info.killerId);
      if (
        killerDeath &&
        killerDeath.deathTick >= info.deathTick &&
        killerDeath.deathTick <= info.deathTick + tradeWindowTicks
      ) {
        tradedPlayers.add(victimId);
      }
    }

    for (const p of playerMap.values()) {
      if (p.team === 'SPEC' && !killOrAssistSet.has(p.steamId64) && !diedInRound.has(p.steamId64)) {
        continue;
      }
      p.roundsPlayed += 1;
      const survived = !diedInRound.has(p.steamId64);
      const gotKillOrAssist = killOrAssistSet.has(p.steamId64);
      const wasTraded = tradedPlayers.has(p.steamId64);
      if (survived || gotKillOrAssist || wasTraded) {
        p.kastRounds += 1;
      }
    }
  }

  // Fallback ADR if only kill events were recorded without player_hurt events
  for (const p of playerMap.values()) {
    if (p.totalDamage === 0 && p.kills > 0) {
      p.totalDamage = p.kills * 100;
    }
  }

  return Array.from(playerMap.values())
    .map((p): DemoPlayerMatchStats => {
      const roundsDenom = Math.max(1, p.roundsPlayed || options.rounds.length || 1);
      return {
        steamId64: p.steamId64,
        name: p.name,
        isBot: p.isBot,
        team: p.team,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        headshots: p.headshots,
        totalDamage: p.totalDamage,
        utilityDamage: p.utilityDamage,
        adr: Number((p.totalDamage / roundsDenom).toFixed(1)),
        kastPercent:
          p.roundsPlayed > 0 ? Number(((p.kastRounds / p.roundsPlayed) * 100).toFixed(1)) : 0,
        hsPercent: p.kills > 0 ? Number(((p.headshots / p.kills) * 100).toFixed(1)) : 0,
        openingKills: p.openingKills,
        openingDeaths: p.openingDeaths,
        roundsPlayed: p.roundsPlayed,
        kastRounds: p.kastRounds,
      };
    })
    .sort((a, b) => {
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.adr !== a.adr) return b.adr - a.adr;
      return a.deaths - b.deaths;
    });
}
