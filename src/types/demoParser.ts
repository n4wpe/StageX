import type { TeamSide, WorldVec3 } from './stagex';

export type DemoEngineKind = 'SOURCE1' | 'SOURCE2';

export interface DemoMatchMetadata {
  engine: DemoEngineKind;
  magic: 'HL2DEMO' | 'PBDEMS2';
  fileName: string;
  mapName: string;
  serverName?: string;
  clientName?: string;
  gameDirectory?: string;
  serverTickrate: number;
  playbackTimeSec: number;
  durationSec: number;
  totalTicks: number;
  ctScore: number;
  tScore: number;
  halfTimeScore: {
    ct: number;
    t: number;
    roundNumber: number;
  } | null;
  reconstructionNotice?: string | null;
  parsedAt: string;
}

export interface DemoRoundEconomySummary {
  ctEquipmentValue: number;
  tEquipmentValue: number;
  ctCashSpent: number;
  tCashSpent: number;
}

export type DemoRoundReconstructionSource =
  | 'native_events'
  | 'engine_reset'
  | 'action_gap'
  | 'warmup_split';

export interface DemoRoundSummary {
  roundNumber: number;
  winner: TeamSide | null;
  winReason: string | null;
  startTick: number;
  freezeEndTick: number;
  endTick: number;
  durationSec: number;
  ctScoreBefore: number;
  tScoreBefore: number;
  ctScoreAfter: number;
  tScoreAfter: number;
  teamEconomy: DemoRoundEconomySummary;
  isWarmup?: boolean;
  reconstructionSource?: DemoRoundReconstructionSource;
}

export interface DemoPlayerTelemetryFrame {
  tick: number;
  subtickOffset: number;
  steamId64: string;
  name: string;
  team: TeamSide | 'SPEC';
  position: WorldVec3;
  angles: {
    pitch: number;
    yaw: number;
  };
  velocity: WorldVec3;
  health: number;
  armor: number;
  hasHelmet: boolean;
  activeWeapon: string;
  ammoClip: number;
  ammoReserve: number;
  flashDuration: number;
  isScoped: boolean;
  isCrouching: boolean;
  isAirborne: boolean;
  isAlive: boolean;
}

export interface DemoCombatEventRecord {
  tick: number;
  subtickOffset: number;
  roundNumber: number;
  kind: 'kill' | 'damage' | 'weapon_fire';
  attackerSteamId64: string | null;
  attackerName: string | null;
  victimSteamId64: string | null;
  victimName: string | null;
  assisterSteamId64: string | null;
  assisterName: string | null;
  weapon: string;
  damage: number;
  headshot: boolean;
  wallbangCount: number;
  throughSmoke: boolean;
  blind: boolean;
  noScope: boolean;
  flashAssist?: boolean;
  attackerInAir?: boolean;
  hitgroup: string;
}

export type DemoUtilityBombEventKind =
  | 'smoke_throw'
  | 'smoke_detonate'
  | 'flash_throw'
  | 'flash_detonate'
  | 'he_throw'
  | 'he_detonate'
  | 'molotov_throw'
  | 'molotov_detonate'
  | 'player_blind'
  | 'bomb_plant'
  | 'bomb_begin_defuse'
  | 'bomb_defuse'
  | 'bomb_explode';

export interface DemoUtilityAndBombEvent {
  tick: number;
  subtickOffset: number;
  roundNumber: number;
  kind: DemoUtilityBombEventKind;
  actorSteamId64: string | null;
  actorName: string | null;
  victimSteamId64?: string | null;
  victimName?: string | null;
  position?: WorldVec3 | null;
  blindDurationSec?: number;
  site?: string;
  hasKit?: boolean;
}

export interface DemoPlayerMatchStats {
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
  adr: number;
  kastPercent: number;
  hsPercent: number;
  openingKills: number;
  openingDeaths: number;
  roundsPlayed: number;
  kastRounds: number;
}

export interface DemoParserDiagnostics {
  framesDecoded: number;
  packetsDecoded: number;
  compressedPackets: number;
  bitsRead: number;
  stringTablesFound: string[];
  userInfoCount: number;
  instanceBaselineCount: number;
  sendTablesCount: number;
  flattenedSerializersCount: number;
  fieldPathOpsDecoded: number;
  entityUpdatesCount: number;
  gameEventDescriptorsCount: number;
  gameEventsDecoded: number;
  subtickSamplesExtracted: number;
  trackedEntityClasses: Record<string, number>;
  nativeBackendUsed: 'pure_ts' | 'demoparser2_hybrid' | 'demofile_hybrid';
}

export interface ParsedDemoMatchReport {
  version: 1;
  matchMetadata: DemoMatchMetadata;
  players: DemoPlayerMatchStats[];
  rounds: DemoRoundSummary[];
  playerTelemetry: DemoPlayerTelemetryFrame[];
  combatEvents: DemoCombatEventRecord[];
  utilityAndBombEvents: DemoUtilityAndBombEvent[];
  diagnostics: DemoParserDiagnostics;
}
