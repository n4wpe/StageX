import type { TeamSide, WorldVec3 } from './stagex';

export type ObserverStrategyMode = 'PRE_SCRIPTED' | 'LIVE_REACTIVE';

export interface DemoPlayerSlotInfo {
  steamId64: string;
  name: string;
  userId: number;
  entityIndex: number;
  teamSide: TeamSide;
  /** CS:GO Source 1 spectator slot (1..10): CT 1..5, T 6..10 */
  observerSlot: number;
  hasAwp?: boolean;
  hasBomb?: boolean;
}

export type DemoCombatEventKind =
  | 'player_hurt'
  | 'player_death'
  | 'bomb_planted'
  | 'bomb_begindefuse'
  | 'bomb_defused'
  | 'bomb_exploded'
  | 'flashbang_detonate'
  | 'hegrenade_detonate';

export interface DemoParsedCombatEvent {
  id: string;
  kind: DemoCombatEventKind;
  tick: number;
  /** Seconds relative to round_freeze_end (negative during freezetime, >= 0 during live play) */
  liveElapsedSec: number;
  actorSteamId64: string | null;
  actorName: string | null;
  actorSlot: number | null;
  actorTeamSide: TeamSide | null;
  victimSteamId64?: string | null;
  victimName?: string | null;
  victimSlot?: number | null;
  victimTeamSide?: TeamSide | null;
  weapon?: string;
  damage?: number;
  headshot?: boolean;
  wallbang?: boolean;
  throughSmoke?: boolean;
  noScope?: boolean;
  attackerBlind?: boolean;
  attackerInAir?: boolean;
  flashAssist?: boolean;
  flashAssistSteamId64?: string | null;
  flashAssistName?: string | null;
  assisterSteamId64?: string | null;
  assisterName?: string | null;
  assisterTeamSide?: TeamSide | null;
  site?: string;
  hasKit?: boolean;
  effectiveUtility?: boolean;
}

export interface DemoCombatEncounter {
  id: string;
  startLiveSec: number;
  endLiveSec: number;
  startTick: number;
  endTick: number;
  leadPlayerSteamId64: string;
  leadPlayerName: string;
  leadPlayerSlot: number;
  leadPlayerTeamSide: TeamSide | null;
  reason: string;
  killCount: number;
  totalDamage: number;
  involvedSteamIds: string[];
}

export type DemoTimelineCutKind =
  | 'FREEZETIME_CAM'
  | 'QUEUED_CAM_ANGLE'
  | 'OPENING_DUELIST'
  | 'COMBAT_ENCOUNTER'
  | 'DEATH_FOLLOWUP'
  | 'OBJECTIVE_PLANT'
  | 'OBJECTIVE_DEFUSE'
  | 'CLUTCH_LOCK'
  | 'IDLE_ROTATION';

export interface DemoTimelineCut {
  id: string;
  kind: DemoTimelineCutKind;
  /** Seconds relative to round_freeze_end. Negative during freezetime (e.g. -2.0 = 2.0s before freeze end). */
  triggerAtLiveSec: number;
  triggerTick: number;
  /** Formatted round clock display, e.g. "1:42" or "FREEZE -2.0s" */
  displayClock: string;
  targetSlot: number;
  targetSteamId64: string | null;
  targetName: string;
  targetTeamSide: TeamSide | null;
  command: string;
  reason: string;
  encounterId?: string;
  /** True when explicitly scheduled by an operator from the Smart Observer or Demo tab */
  isUserQueued?: boolean;
  /** Sanitized numeric spec_goto coordinates (`x y z [pitch yaw]`) for camera angle cuts */
  specGotoArgs?: string;
}

export interface DemoRoundManualOverride {
  targetSteamId64: string;
  targetSlot: number;
  targetName: string;
  lockedAtMs: number;
}

export type DemoUtilityKind = 'smoke' | 'flash' | 'he' | 'molotov' | 'blind' | 'bomb';

export interface DemoUtilityTimelineItem {
  id: string;
  tick: number;
  liveElapsedSec: number;
  displayClock: string;
  utilityType: DemoUtilityKind;
  rawKind: string;
  actorSteamId64: string | null;
  actorName: string;
  actorSlot: number | null;
  actorTeamSide: TeamSide | null;
  victimName?: string | null;
  blindDurationSec?: number;
  site?: string;
  effective?: boolean;
  detail: string;
}

export interface DemoUtilityExecuteWave {
  id: string;
  startLiveSec: number;
  endLiveSec: number;
  displayClock: string;
  teamSide: TeamSide | null;
  utilityCount: number;
  types: DemoUtilityKind[];
  label: string;
}

export interface DemoFightHeatBucket {
  bucketIndex: number;
  startLiveSec: number;
  endLiveSec: number;
  displayClock: string;
  /** Normalized 0..100 combat intensity score */
  heatScore: number;
  kills: number;
  headshots: number;
  damage: number;
  utilityCount: number;
  hasBombObjective: boolean;
  leadPlayerName: string | null;
  leadPlayerSteamId64: string | null;
  leadPlayerSlot: number | null;
  leadPlayerTeamSide: TeamSide | null;
  highlights: string[];
}

export interface DemoRoundFightHeatSummary {
  peakHeat: number;
  averageHeat: number;
  peakClock: string;
  peakLiveSec: number;
  totalKills: number;
  totalDamage: number;
  headshotKills: number;
  specialKillsCount: number;
  hotWindowsCount: number;
  buckets: DemoFightHeatBucket[];
}

export interface DemoTimelineRound {
  roundNumber: number;
  ctScoreBefore: number;
  tScoreBefore: number;
  ctScoreAfter: number;
  tScoreAfter: number;
  winnerSide: TeamSide | null;
  winReason?: string;
  startTick: number;
  freezeEndTick: number;
  endTick: number;
  officiallyEndedTick?: number;
  freezetimeDurationSec: number;
  liveDurationSec: number;
  players: DemoPlayerSlotInfo[];
  events: DemoParsedCombatEvent[];
  encounters: DemoCombatEncounter[];
  cuts: DemoTimelineCut[];
  fightHeat?: DemoRoundFightHeatSummary;
  utilityTimeline?: DemoUtilityTimelineItem[];
  utilityWaves?: DemoUtilityExecuteWave[];
  manualOverride?: DemoRoundManualOverride | null;
}

export interface DirectorTimeline {
  version: number;
  generatedAt: string;
  fileName: string;
  mapName: string;
  tickRate: number;
  totalTicks: number;
  totalRounds: number;
  totalCuts: number;
  rawEventsCount?: number;
  killsCount?: number;
  totalUtilityEvents?: number;
  hottestRoundNumber?: number | null;
  sourceFormat?: 'parsed_demo_report' | 'director_timeline' | 'generic_events_json' | 'demo_binary';
  parserWarning?: string | null;
  players: DemoPlayerSlotInfo[];
  rounds: DemoTimelineRound[];
}

export interface DemoAnalysisProgress {
  status: 'IDLE' | 'ANALYSING' | 'READY' | 'ERROR';
  progressPct: number;
  stageLabel: string;
  fileName?: string;
  error?: string | null;
}

export interface DemoPlayerPositionSample {
  liveElapsedSec: number;
  tick: number;
  positionsBySteamId: Record<
    string,
    {
      teamSide: TeamSide;
      pos: WorldVec3;
      hasAwp: boolean;
      hasUtility: boolean;
      isAlive: boolean;
    }
  >;
}

export interface DemoClutchSegment {
  startLiveSec: number;
  endLiveSec: number;
  startTick: number;
  clutcherSteamId64: string;
  clutcherName: string;
  clutcherSlot: number;
  clutcherTeamSide: TeamSide;
  opponentsCount: number;
  isSavingOutOfAction: boolean;
}
