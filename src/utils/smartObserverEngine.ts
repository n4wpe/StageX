import type {
  GsiGameSource,
  LiveGrenadeState,
  LiveGsiTelemetry,
  LivePlayerState,
  TeamSide,
  WorldVec3,
} from '../types/stagex';
import type {
  DemoTimelineCut,
  DemoTimelineRound,
  DirectorTimeline,
  ObserverStrategyMode,
} from '../types/directorTimeline';
import {
  computeDisplayRoundNumber,
  isScoreboardMatchPausedState,
  normalizeMapKey,
  normalizeObserverSlot,
} from './stagexLogic';
import { MAP_BOMBSITE_COORDS, normalizeRadarMapName } from './radarCalibration';

export type SmartObserverMode = 'OFF' | 'SUGGEST' | 'AUTO';

export type SmartObserverPresetId = 'BALANCED' | 'ACTION' | 'CLUTCH' | 'DEMO_REVIEW' | 'CUSTOM';

export type SmartObserverFocusBias = 'BOTH' | 'CT' | 'T';

export type SmartObserverTag =
  | 'DEFUSING'
  | 'PLANTING'
  | 'FIRING'
  | 'IN COMBAT'
  | 'HOT HAND'
  | 'PEEKING'
  | 'FLANK'
  | 'ENTRY'
  | 'UTIL LINEUP'
  | 'UTIL THROW'
  | 'UTIL EXEC'
  | 'CLUTCH'
  | 'DUEL'
  | 'AIM LOCK'
  | 'MULTIKILL'
  | 'HERO'
  | 'AWP'
  | 'BOMB'
  | 'RETAKE'
  | 'TRADE'
  | 'CROSSFIRE'
  | 'MOMENTUM'
  | 'MAP CTRL'
  | 'LOW HP'
  | 'RELOAD'
  | 'SMOKED'
  | 'SAVING'
  | 'STACK'
  | 'PINNED';

export interface ScoreBreakdownItem {
  label: string;
  delta: number;
}

export interface FreezetimeCamPreset {
  id: string;
  label: string;
  /** CS2 `spec_goto x y z pitch yaw` arguments */
  specGotoArgs: string;
  isCustom?: boolean;
}

export interface SmartObserverConfig {
  mode: SmartObserverMode;
  observerStrategy?: 'AUTO' | ObserverStrategyMode;
  preset: SmartObserverPresetId;
  focusBias: SmartObserverFocusBias;
  commandEndpoint: string;
  minHoldSec: number;
  switchMargin: number;
  deathLingerMs: number;
  manualOverridePauseSec: number;
  cinematicFreezetime: boolean;
  cinematicPause: boolean;
  cinematicStackCams?: boolean;
  pauseCamRotateSec: number;
  freezetimeCycleSec?: number;
  freezetimeCutBackSec: number;
  autoXray: boolean;
  prioritizeBombActions: boolean;
  prioritizeClutches: boolean;
  prioritizeAwps: boolean;
  prioritizeMultiKills: boolean;
  prioritizeUtilityThrows: boolean;
  enableSmokeOcclusion: boolean;
  enableCombatLock: boolean;
  enableKillerFollow: boolean;
  enablePeekAnticipation: boolean;
  pinnedSteamId64: string | null;
  excludedSteamIds: string[];
  customFreezetimePresets: Record<string, FreezetimeCamPreset[]>;
}

export interface SmartObserverStylePreset {
  id: Exclude<SmartObserverPresetId, 'CUSTOM'>;
  label: string;
  description: string;
  patch: Partial<SmartObserverConfig>;
}

export const SMART_OBSERVER_STYLE_PRESETS: ReadonlyArray<SmartObserverStylePreset> = [
  {
    id: 'BALANCED',
    label: 'Broadcast',
    description: 'Tier-1 anticipatory broadcast director — reads AWP sightlines, map control, utility setups & flanks before shots fire; stays glued on star streaks/1vX clutches while snapping rapidly for crossfire trades.',
    patch: {
      preset: 'BALANCED',
      minHoldSec: 3.0,
      switchMargin: 11,
      deathLingerMs: 500,
      manualOverridePauseSec: 4,
      enableSmokeOcclusion: true,
      enableCombatLock: true,
      enableKillerFollow: true,
      enablePeekAnticipation: true,
      prioritizeBombActions: true,
      prioritizeClutches: true,
      prioritizeAwps: true,
      prioritizeMultiKills: true,
      prioritizeUtilityThrows: true,
    },
  },
  {
    id: 'ACTION',
    label: 'Action',
    description: 'Fast-paced frag & entry hunter — tight 1.2s holds, rapid death handover & aggressive peek cuts.',
    patch: {
      preset: 'ACTION',
      minHoldSec: 1.2,
      switchMargin: 7,
      deathLingerMs: 350,
      manualOverridePauseSec: 1.5,
      enableSmokeOcclusion: true,
      enableCombatLock: true,
      enableKillerFollow: true,
      enablePeekAnticipation: true,
      prioritizeBombActions: true,
      prioritizeClutches: true,
      prioritizeAwps: true,
      prioritizeMultiKills: true,
      prioritizeUtilityThrows: true,
    },
  },
  {
    id: 'CLUTCH',
    label: 'Tactical',
    description: 'Storyline camera — steady 3.0s holds, clean death handover, heavy clutch, utility & AWP focus.',
    patch: {
      preset: 'CLUTCH',
      minHoldSec: 3.0,
      switchMargin: 15,
      deathLingerMs: 500,
      manualOverridePauseSec: 3,
      enableSmokeOcclusion: true,
      enableCombatLock: true,
      enableKillerFollow: true,
      enablePeekAnticipation: true,
      prioritizeBombActions: true,
      prioritizeClutches: true,
      prioritizeAwps: true,
      prioritizeMultiKills: true,
      prioritizeUtilityThrows: true,
    },
  },
  {
    id: 'DEMO_REVIEW',
    label: 'Replay',
    description: 'Demo & highlight capture — ultra-responsive frag tracking and clean killer follow.',
    patch: {
      preset: 'DEMO_REVIEW',
      minHoldSec: 1.0,
      switchMargin: 6,
      deathLingerMs: 350,
      manualOverridePauseSec: 1.5,
      enableSmokeOcclusion: true,
      enableCombatLock: true,
      enableKillerFollow: true,
      enablePeekAnticipation: true,
      prioritizeBombActions: true,
      prioritizeClutches: true,
      prioritizeAwps: true,
      prioritizeMultiKills: true,
      prioritizeUtilityThrows: true,
    },
  },
];

export const DEFAULT_SMART_OBSERVER_CONFIG: SmartObserverConfig = {
  mode: 'SUGGEST',
  observerStrategy: 'AUTO',
  preset: 'BALANCED',
  focusBias: 'BOTH',
  commandEndpoint: '',
  minHoldSec: 3.0,
  switchMargin: 11,
  deathLingerMs: 450,
  manualOverridePauseSec: 4,
  cinematicFreezetime: false,
  cinematicPause: true,
  cinematicStackCams: false,
  pauseCamRotateSec: 8,
  freezetimeCycleSec: 4.0,
  freezetimeCutBackSec: 3.0,
  autoXray: false,
  prioritizeBombActions: true,
  prioritizeClutches: true,
  prioritizeAwps: true,
  prioritizeMultiKills: true,
  prioritizeUtilityThrows: true,
  enableSmokeOcclusion: true,
  enableCombatLock: true,
  enableKillerFollow: true,
  enablePeekAnticipation: true,
  pinnedSteamId64: null,
  excludedSteamIds: [],
  customFreezetimePresets: {},
};

export interface SmartObserverCandidate {
  steamId64: string;
  name: string;
  teamSide: TeamSide;
  hp: number;
  activeWeapon: string;
  specSlot: number;
  score: number;
  scoreBreakdown: ScoreBreakdownItem[];
  tags: SmartObserverTag[];
  nearestEnemyDist: number | null;
  nearestEnemyName: string | null;
  aimDot: number | null;
  closingSpeedUps: number | null;
  isCurrentlyObserved: boolean;
  isEmergencyTarget: boolean;
  isInCombat: boolean;
  isSmokeOccluded: boolean;
  isStarMomentum?: boolean;
  hasCrossfireTradeSnap?: boolean;
  hasAnticipatoryTrigger?: boolean;
  isPinned: boolean;
  isExcluded: boolean;
  reasonSummary: string;
}

export interface PlayerTickSnapshot {
  hp: number;
  ammoClip: number;
  activeWeapon: string;
  roundDamage: number;
  roundKills: number;
  utilityCount: number;
  position?: WorldVec3;
  sampledAtMs: number;
  lastFiredAtMs: number;
  lastDamageDealtAtMs: number;
  lastDamageTakenAtMs: number;
  lastKillAtMs: number;
  lastUtilThrowAtMs: number;
  wasHoldingSiteExecuteUtil?: boolean;
  siteExecuteUtilPos?: WorldVec3;
  lastSiteExecuteThrowAtMs?: number;
  lastSiteExecuteThrowPos?: WorldVec3;
  velocity?: WorldVec3;
}

export interface RecentDeathRecord {
  victimSteamId64: string;
  victimTeamSide: TeamSide;
  killerSteamId64: string | null;
  position?: WorldVec3;
  timestampMs: number;
}

export interface DemoPlaybackClockState {
  roundKey: string;
  roundPhase: string;
  liveElapsedSec: number;
  lastWallMs: number;
  lastPhaseEndsInSec: number | null;
  lastPhaseAdvanceWallMs: number;
  bombPlantedAtLiveSec: number | null;
}

export interface SmartObserverTrackerState {
  lastSwitchAtMs: number;
  lastObservedSteamId64: string | null;
  observedSinceMs?: number;
  lastObservedDeathPos?: WorldVec3 | null;
  lastCommandedSteamId64: string | null;
  lastCommandedAtMs: number;
  recentAutoSteamIds?: Array<{ steamId64: string; atMs: number }>;
  recentDepartedSteamIds?: Array<{ steamId64: string; atMs: number }>;
  observedDiedAtMs: number | null;
  observedKillerSteamId64: string | null;
  manualOverrideUntilMs: number;
  manualOverrideSetAtMs: number;
  manualOverrideIsExplicit?: boolean;
  freezetimeCamTriggeredRoundKey: string | null;
  freezetimeCutBackDoneRoundKey: string | null;
  freezetimeCamLastSwitchAtMs?: number;
  freezetimeCamStepCount?: number;
  freezetimeUsedPresetIds?: string[];
  recentFreezetimePresetIds?: string[];
  lastFreezetimePresetId: string | null;
  liveStackCamActive?: boolean;
  liveStackCamStartedAtMs?: number;
  liveStackCamPresetId?: string | null;
  liveStackCamLabel?: string | null;
  liveStackCamCooldownUntilMs?: number;
  liveStackCamUsedPresetIds?: string[];
  liveStackCamReturnGraceUntilMs?: number;
  pauseCamActive: boolean;
  pauseCamLastSwitchAtMs: number;
  pauseCamAngleIndex: number;
  lastRoundKey: string | null;
  roundStartedAtMs: number;
  lastRoundPhase: string | null;
  wasClutchActive: boolean;
  recentDeaths: RecentDeathRecord[];
  playerSnapshots: Record<string, PlayerTickSnapshot>;
  executedDemoCutIds?: string[];
  lastDemoRoundKey?: string | null;
  demoClockState?: DemoPlaybackClockState | null;
  pendingSwitchSteamId64?: string | null;
  pendingSwitchArmedAtMs?: number;
  combatLockoutUntilMs?: number;
  combatLockStartedAtMs?: number;
  freezetimeRoundRobinIndex?: number;
  freezetimeRoundRobinLastSwitchAtMs?: number;
}

export interface ActiveDuelAlert {
  playerA: string;
  playerB: string;
  distUnits: number;
  isSmoked: boolean;
  isFirefight: boolean;
}

export interface CuedMapCamRecommendation {
  preset: FreezetimeCamPreset;
  teamSide: TeamSide | 'BOTH';
  stackCount: number;
  framedCount: number;
  callout: string;
  clusterRadiusUnits: number;
  isSpawn: boolean;
  score: number;
  reason: string;
}

export interface SmartObserverDecision {
  candidates: SmartObserverCandidate[];
  topCandidate: SmartObserverCandidate | null;
  observedCandidate: SmartObserverCandidate | null;
  commandToSend: string | null;
  commandReason: string | null;
  commandSource: 'smart_observer' | 'freezetime' | 'stack_cam' | null;
  manualOverrideRemainingSec: number;
  holdElapsedSec: number;
  holdRequiredSec: number;
  holdProgressPct: number;
  scoreDeltaToTop: number;
  combatLockActive: boolean;
  persistenceMode?: 'COMBAT_LOCK' | 'CLUTCH_HOLD' | 'STAR_MOMENTUM' | 'PROACTIVE_READY';
  activeDuelAlert: ActiveDuelAlert | null;
  cuedMapCam?: CuedMapCamRecommendation | null;
  activeMapCamPresetId?: string | null;
  statusLabel: string;
  activeObserverStrategy?: ObserverStrategyMode;
  demoClockSec?: number | null;
  activeDemoRoundNumber?: number | null;
  nextPlannedCut?: DemoTimelineCut | null;
  nextTracker: SmartObserverTrackerState;
}

export const FREEZETIME_CAM_PRESETS: Record<string, FreezetimeCamPreset[]> = {
  de_mirage: [
    { id: 'mirage-mid-1', label: 'Middle #1', specGotoArgs: '-1038.986206 -615.094116 104.103859 21.700809 11.008696' },
    { id: 'mirage-mid-2', label: 'Middle #2', specGotoArgs: '-1060.470825 -400.884705 4.050375 0.000000 335.950928' },
    { id: 'mirage-mid-3', label: 'Middle #3', specGotoArgs: '467.124146 -172.978333 128.488449 0.000000 202.911987' },
    { id: 'mirage-mid-4', label: 'Middle #4', specGotoArgs: '546.129578 -921.184082 88.281799 0.000000 185.515137' },
    { id: 'mirage-tspawn-1', label: 'T Spawn #1', specGotoArgs: '1094.577637 -258.434387 95.851936 0.000000 11.716919' },
    { id: 'mirage-tspawn-2', label: 'T Spawn #2', specGotoArgs: '1371.311523 622.700928 53.177345 0.000000 246.549683' },
    { id: 'mirage-tspawn-3', label: 'T Spawn #3', specGotoArgs: '1353.679688 196.709946 -217.135300 0.000000 254.553223' },
    { id: 'mirage-tspawn-4', label: 'T Spawn #4', specGotoArgs: '1400.932251 -505.160980 -146.220001 0.000000 106.232300' },
    { id: 'mirage-a-1', label: 'A Site #1', specGotoArgs: '-853.528076 -2563.213379 142.597870 0.000000 19.611816' },
    { id: 'mirage-a-2', label: 'A Site #2', specGotoArgs: '-497.583038 -1508.454468 -87.791183 0.000000 290.588379' },
    { id: 'mirage-backalley-1', label: 'Back Alley', specGotoArgs: '-196.500748 935.982117 125.300888 0.000000 233.915405' },
    { id: 'mirage-b-1', label: 'B Site #1', specGotoArgs: '-2398.843262 -177.330276 150.926773 0.000000 43.934326' },
    { id: 'mirage-b-2', label: 'B Site #2', specGotoArgs: '-1564.115845 -241.665649 76.617935 0.000000 127.622681' },
    { id: 'mirage-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '-1888.306152 -1216.945801 26.450537 0.000000 298.416138' },
    { id: 'mirage-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '-2035.602661 -1763.947754 -53.097843 0.000000 294.461060' },
    { id: 'mirage-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '-1517.951050 -1583.460693 24.299274 0.000000 236.640015' },
    { id: 'mirage-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '-1417.146118 -2224.236328 -44.944210 0.000000 132.692871' },
  ],
  de_inferno: [
    { id: 'inferno-tspawn-1', label: 'T Spawn #1', specGotoArgs: '-1987.513916 938.717590 357.257813 32.518185 -45.264576' },
    { id: 'inferno-tspawn-2', label: 'T Spawn #2', specGotoArgs: '-1394.290161 884.786865 380.849365 32.003422 -113.561333' },
    { id: 'inferno-tspawn-3', label: 'T Spawn #3', specGotoArgs: '-1743.315552 -14.185854 -23.115623 1.601626 68.460793' },
    { id: 'inferno-tspawn-4', label: 'T Spawn #4', specGotoArgs: '-1470.511230 -10.605621 296.524353 40.697845 96.889244' },
    { id: 'inferno-bottommid-1', label: 'Bottom Mid', specGotoArgs: '-686.302673 455.159668 302.932129 33.376282 53.903427' },
    { id: 'inferno-mid-1', label: 'Mid #1', specGotoArgs: '48.521389 717.689392 276.370544 13.013080 -11.933777' },
    { id: 'inferno-mid-2', label: 'Mid #2', specGotoArgs: '-217.903397 509.212585 446.682129 21.192703 0.707411' },
    { id: 'inferno-secondmid-1', label: 'Second Mid #1', specGotoArgs: '799.437744 -219.997406 457.923523 21.650312 174.035156' },
    { id: 'inferno-secondmid-2', label: 'Second Mid #2', specGotoArgs: '-921.145813 -108.302383 408.573425 22.279490 0.793314' },
    { id: 'inferno-topmid-1', label: 'Top Mid', specGotoArgs: '1342.010498 -105.847481 443.334412 28.800180 77.755684' },
    { id: 'inferno-banana-1', label: 'Banana #1', specGotoArgs: '77.630302 1534.891846 293.505463 12.155075 43.235615' },
    { id: 'inferno-banana-2', label: 'Banana #2', specGotoArgs: '799.657471 2350.029541 435.889618 19.047663 -124.703606' },
    { id: 'inferno-banana-3', label: 'Banana #3', specGotoArgs: '156.525024 1963.118164 526.169373 39.582462 -83.834244' },
    { id: 'inferno-a-1', label: 'A Site #1', specGotoArgs: '2585.201660 -306.791321 368.511658 19.562378 133.497070' },
    { id: 'inferno-a-2', label: 'A Site #2', specGotoArgs: '2110.676270 -400.052887 489.435791 34.691776 79.242783' },
    { id: 'inferno-b-1', label: 'B Site #1', specGotoArgs: '855.498962 2370.306152 462.283356 17.131350 132.467331' },
    { id: 'inferno-b-2', label: 'B Site #2', specGotoArgs: '205.509399 3146.125977 453.612579 39.982761 -49.125851' },
    { id: 'inferno-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '2021.883789 3120.397461 483.392426 15.586959 -80.986214' },
    { id: 'inferno-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '2597.252441 2101.989990 657.707642 49.106167 178.227402' },
    { id: 'inferno-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '2287.303955 2514.055664 880.825012 70.355934 -96.230042' },
    { id: 'inferno-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '2457.226563 1780.799561 164.241150 3.546318 102.408768' },
  ],
  de_dust2: [
    { id: 'dust2-tspawn-1', label: 'T Spawn #1', specGotoArgs: '365.205719 -643.575989 215.175827 3.800609 -172.474503' },
    { id: 'dust2-tspawn-2', label: 'T Spawn #2', specGotoArgs: '-229.886749 -909.404602 447.120270 29.769478 172.367477' },
    { id: 'dust2-tspawn-3', label: 'T Spawn #3', specGotoArgs: '-1006.137207 -985.423523 323.457367 24.650089 17.956005' },
    { id: 'dust2-tspawn-4', label: 'T Spawn #4', specGotoArgs: '-1225.167358 -675.312927 411.687958 24.678686 -14.962598' },
    { id: 'dust2-longdoors-1', label: 'Long Doors', specGotoArgs: '569.041870 358.952698 395.849365 54.743587 50.845875' },
    { id: 'dust2-along-1', label: 'A Long #1', specGotoArgs: '548.456665 807.840698 303.610352 28.860586 21.559464' },
    { id: 'dust2-along-2', label: 'A Long #2', specGotoArgs: '527.994995 1117.514526 276.438660 18.593174 -36.326912' },
    { id: 'dust2-along-3', label: 'A Long #3', specGotoArgs: '1266.732300 459.783966 221.194733 6.346004 84.994232' },
    { id: 'dust2-mid-1', label: 'Middle #1', specGotoArgs: '-466.698059 272.033966 385.258087 36.719185 84.565269' },
    { id: 'dust2-mid-2', label: 'Middle #2', specGotoArgs: '-150.370056 290.254730 302.829102 22.647972 96.949089' },
    { id: 'dust2-mid-3', label: 'Middle #3', specGotoArgs: '-417.358215 1672.035156 426.238770 22.361959 -94.682640' },
    { id: 'dust2-mid-4', label: 'Middle #4', specGotoArgs: '-479.787506 1527.943237 247.019592 21.475344 -83.785988' },
    { id: 'dust2-uppertunnels-1', label: 'Upper Tunnels', specGotoArgs: '-1617.299683 1043.748413 303.782440 37.005138 137.217697' },
    { id: 'dust2-a-1', label: 'A Site #1', specGotoArgs: '310.595490 2655.422852 466.575165 32.085934 -23.382984' },
    { id: 'dust2-a-2', label: 'A Site #2', specGotoArgs: '1266.142822 2034.266846 323.940216 16.556139 138.876556' },
    { id: 'dust2-b-1', label: 'B Site #1', specGotoArgs: '-2098.244141 2701.187988 414.718872 39.353600 -60.443432' },
    { id: 'dust2-b-2', label: 'B Site #2', specGotoArgs: '-1390.272095 2736.157471 342.444702 45.731396 -153.507904' },
    { id: 'dust2-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '-51.756794 2069.895508 -111.681198 -5.462641 38.340931' },
    { id: 'dust2-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '494.146027 2332.592041 26.247742 30.315964 137.051270' },
    { id: 'dust2-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '449.388550 2076.924561 -32.305984 11.296957 112.312233' },
    { id: 'dust2-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '107.610802 2541.038330 -80.911575 3.060135 -55.998844' },
  ],
  de_ancient: [
    { id: 'ancient-tspawn-1', label: 'T Spawn #1', specGotoArgs: '-823.309509 -2485.591553 48.783295 0.000000 58.919678' },
    { id: 'ancient-tspawn-2', label: 'T Spawn #2', specGotoArgs: '-829.156616 -2316.521484 163.867508 0.000000 42.604980' },
    { id: 'ancient-tspawn-3', label: 'T Spawn #3', specGotoArgs: '-808.344238 -1471.501099 174.058472 0.000000 294.158936' },
    { id: 'ancient-tspawn-4', label: 'T Spawn #4', specGotoArgs: '-217.902573 -1559.406860 138.220551 0.000000 237.612305' },
    { id: 'ancient-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '121.483780 1675.609741 405.210999 0.000000 209.399414' },
    { id: 'ancient-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '74.432854 1337.919434 275.297516 0.000000 192.343140' },
    { id: 'ancient-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '-79.251862 1012.498901 80.723602 0.000000 126.628418' },
    { id: 'ancient-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '-680.306335 1289.234131 308.163910 0.000000 21.423340' },
    { id: 'ancient-mid-1', label: 'Middle #1', specGotoArgs: '-615.356567 -880.408020 294.817841 0.000000 66.313477' },
    { id: 'ancient-mid-2', label: 'Middle #2', specGotoArgs: '-259.901001 -889.303223 257.940186 0.000000 91.631470' },
    { id: 'ancient-mid-3', label: 'Middle #3', specGotoArgs: '-656.637512 -86.355080 277.741119 0.000000 261.046143' },
    { id: 'ancient-mid-4', label: 'Middle #4', specGotoArgs: '-245.669235 28.098623 335.151978 0.000000 233.069458' },
    { id: 'ancient-temple-1', label: 'Temple', specGotoArgs: '-1330.025513 1436.093872 175.139862 0.000000 227.672729' },
    { id: 'ancient-tramp-1', label: 'T Ramp', specGotoArgs: '3.273141 -856.695007 278.562927 0.000000 356.967773' },
    { id: 'ancient-b-1', label: 'B Site #1', specGotoArgs: '1257.834351 208.017441 230.167557 0.000000 201.796875' },
    { id: 'ancient-b-2', label: 'B Site #2', specGotoArgs: '804.150513 369.689056 329.598206 34.399197 -71.664093' },
    { id: 'ancient-a-1', label: 'A Site #1', specGotoArgs: '-1984.497070 1243.131714 285.802399 18.691202 -76.891304' },
    { id: 'ancient-a-2', label: 'A Site #2', specGotoArgs: '-1136.208740 571.853943 389.715881 31.785597 149.683167' },
  ],
  de_anubis: [
    { id: 'anubis-tspawn-1', label: 'T Spawn #1', specGotoArgs: '-786.777893 -1707.090210 456.288544 27.026983 34.897572' },
    { id: 'anubis-tspawn-2', label: 'T Spawn #2', specGotoArgs: '182.415314 -1759.352051 250.265671 27.198576 119.696541' },
    { id: 'anubis-tspawn-3', label: 'T Spawn #3', specGotoArgs: '708.004578 -1494.533325 337.094238 21.990196 172.005936' },
    { id: 'anubis-tspawn-4', label: 'T Spawn #4', specGotoArgs: '-63.115810 -1265.192261 228.816620 32.257557 -85.949081' },
    { id: 'anubis-mid-1', label: 'Middle #1', specGotoArgs: '66.786041 -494.477264 424.398407 33.687546 110.361275' },
    { id: 'anubis-mid-2', label: 'Middle #2', specGotoArgs: '-242.273193 -284.345764 459.787750 42.667965 70.435623' },
    { id: 'anubis-mid-3', label: 'Middle #3', specGotoArgs: '110.311028 430.854431 573.193604 56.087803 -130.107559' },
    { id: 'anubis-water-1', label: 'Water #1', specGotoArgs: '1169.522827 352.807007 323.843231 49.109406 -158.490570' },
    { id: 'anubis-water-2', label: 'Water #2', specGotoArgs: '900.229431 892.071655 156.632233 26.715584 -108.869530' },
    { id: 'anubis-a-1', label: 'A Site #1', specGotoArgs: '729.322876 1265.631592 202.765900 26.057783 48.585278' },
    { id: 'anubis-a-2', label: 'A Site #2', specGotoArgs: '1032.332031 2178.357422 258.187836 46.849979 -64.155891' },
    { id: 'anubis-b-1', label: 'B Site #1', specGotoArgs: '-1570.505615 570.114319 479.246460 39.328156 -2.437179' },
    { id: 'anubis-b-2', label: 'B Site #2', specGotoArgs: '-1192.239746 326.956818 346.698059 25.199755 76.699051' },
    { id: 'anubis-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '-1013.856812 1809.887695 447.947357 38.241295 25.676664' },
    { id: 'anubis-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '-942.205566 2075.998291 381.824280 39.413902 10.204087' },
    { id: 'anubis-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '-141.716965 1925.503418 86.907867 2.119494 132.051788' },
    { id: 'anubis-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '-576.808044 2776.983887 275.243042 24.112911 -87.207535' },
  ],
  de_nuke: [
    { id: 'nuke-tspawn-1', label: 'T Spawn #1', specGotoArgs: '-839.033997 -1245.362793 18.509510 25.711382 167.875427' },
    { id: 'nuke-tspawn-2', label: 'T Spawn #2', specGotoArgs: '-1268.031372 -1313.385742 -61.902061 26.941181 151.459106' },
    { id: 'nuke-tspawn-3', label: 'T Spawn #3', specGotoArgs: '-2287.519531 -913.516541 -238.136566 13.238596 -29.350077' },
    { id: 'nuke-tspawn-4', label: 'T Spawn #4', specGotoArgs: '-1257.321899 -1174.062744 -391.307159 5.201976 168.716690' },
    { id: 'nuke-alobby-1', label: 'A Lobby #1', specGotoArgs: '-286.798920 -1098.133911 -387.432465 4.372588 38.088715' },
    { id: 'nuke-alobby-2', label: 'A Lobby #2', specGotoArgs: '180.084290 -685.572571 -243.413635 24.363979 -155.430740' },
    { id: 'nuke-bramp-1', label: 'B Ramp #1', specGotoArgs: '543.502258 679.812134 -178.639374 22.333395 -106.598785' },
    { id: 'nuke-bramp-2', label: 'B Ramp #2', specGotoArgs: '974.280823 -172.958862 -144.500427 32.715195 142.747787' },
    { id: 'nuke-outside-1', label: 'Outside #1', specGotoArgs: '-176.174652 -2296.573730 -124.506348 20.245602 12.691932' },
    { id: 'nuke-outside-2', label: 'Outside #2', specGotoArgs: '1226.160522 -1809.921265 -147.000351 16.584806 -162.368668' },
    { id: 'nuke-outside-3', label: 'Outside #3', specGotoArgs: '1222.363892 -2514.490723 -164.187256 11.551207 154.159332' },
    { id: 'nuke-outside-4', label: 'Outside #4', specGotoArgs: '-1.567987 -1881.035645 14.356724 26.165808 -18.167486' },
    { id: 'nuke-a-1', label: 'A Site #1', specGotoArgs: '393.604523 -1434.032959 -65.918228 33.976803 64.107506' },
    { id: 'nuke-a-2', label: 'A Site #2', specGotoArgs: '865.748230 -1402.270264 -112.239044 34.177006 112.298508' },
    { id: 'nuke-b-1', label: 'B Site #1', specGotoArgs: '934.104187 -1305.190308 -480.611755 27.452787 110.639763' },
    { id: 'nuke-b-2', label: 'B Site #2', specGotoArgs: '415.237183 -161.492706 -480.662903 29.740791 -67.578484' },
    { id: 'nuke-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '3203.097900 -654.209412 -184.002365 4.544195 162.548798' },
    { id: 'nuke-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '1391.761841 -368.542511 117.183884 21.732796 -5.402080' },
    { id: 'nuke-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '3191.180420 -645.789795 -318.194794 1.598415 166.712692' },
    { id: 'nuke-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '3307.808838 -450.783997 -229.269836 4.887423 -177.843216' },
  ],
  de_overpass: [
    { id: 'overpass-tspawn-1', label: 'T Spawn #1', specGotoArgs: '-1702.747437 -3228.929688 446.790833 18.446989 13.339713' },
    { id: 'overpass-tspawn-2', label: 'T Spawn #2', specGotoArgs: '-1427.110718 -3442.525146 402.522125 20.191586 74.772499' },
    { id: 'overpass-tspawn-3', label: 'T Spawn #3', specGotoArgs: '-1386.817261 -3445.000977 314.249268 5.923380 84.553696' },
    { id: 'overpass-tspawn-4', label: 'T Spawn #4', specGotoArgs: '-524.647156 -2597.510254 375.807434 8.611773 -142.113052' },
    { id: 'overpass-fountain-1', label: 'Fountain', specGotoArgs: '-1914.717773 -2062.007568 595.882385 5.551554 152.907898' },
    { id: 'overpass-upperpark-1', label: 'Upper Park', specGotoArgs: '-3526.253418 -2481.857910 773.469604 9.097955 94.163712' },
    { id: 'overpass-lowerpark-1', label: 'Lower Park', specGotoArgs: '-2122.880859 -99.629906 606.972900 21.281553 -129.271149' },
    { id: 'overpass-a-1', label: 'A Site #1', specGotoArgs: '-3018.751221 1046.838379 741.789063 24.942354 -34.576519' },
    { id: 'overpass-a-2', label: 'A Site #2', specGotoArgs: '-1907.031860 782.447449 673.275330 16.247957 -179.263947' },
    { id: 'overpass-water-1', label: 'Water', specGotoArgs: '-1734.334595 -360.613342 304.541962 24.027140 -57.027443' },
    { id: 'overpass-b-1', label: 'B Site #1', specGotoArgs: '-1601.113037 560.428040 360.980438 21.310144 -50.821301' },
    { id: 'overpass-b-2', label: 'B Site #2', specGotoArgs: '-468.260071 330.042633 277.106079 21.967939 -131.844986' },
    { id: 'overpass-window-1', label: 'Window', specGotoArgs: '-2233.371094 936.451294 352.287415 13.931306 -43.516693' },
    { id: 'overpass-undera-1', label: 'Under A', specGotoArgs: '-1816.372803 619.338196 215.145569 18.021116 -127.498131' },
  ],
  de_train: [
    { id: 'train-tspawn-1', label: 'T Spawn #1', specGotoArgs: '-2218.380615 1315.817871 90.362617 24.481594 -1.209226' },
    { id: 'train-tspawn-2', label: 'T Spawn #2', specGotoArgs: '-1921.568237 1192.515015 -13.538719 19.619583 19.725975' },
    { id: 'train-tspawn-3', label: 'T Spawn #3', specGotoArgs: '-1149.185791 1456.619507 87.848106 21.650200 -168.359375' },
    { id: 'train-tspawn-4', label: 'T Spawn #4', specGotoArgs: '-1018.834229 1281.340332 15.214325 16.359190 168.503204' },
    { id: 'train-ivy-1', label: 'Ivy', specGotoArgs: '1353.848145 1386.176392 -88.774277 10.982401 -96.214401' },
    { id: 'train-btunnels-1', label: 'B Tunnels', specGotoArgs: '-1013.482788 -1706.224731 22.517193 10.095815 83.834427' },
    { id: 'train-popdog-1', label: 'Pop Dog', specGotoArgs: '-727.237244 -318.350677 -74.695313 40.411747 -18.679716' },
    { id: 'train-atunnels-1', label: 'A Tunnels #1', specGotoArgs: '1952.721924 399.940186 -46.627480 19.419369 162.158081' },
    { id: 'train-atunnels-2', label: 'A Tunnels #2', specGotoArgs: '1953.350098 -91.992149 -72.444183 12.812766 169.250870' },
    { id: 'train-a-1', label: 'A Site #1', specGotoArgs: '904.771606 -247.064163 172.240204 27.770559 138.105453' },
    { id: 'train-a-2', label: 'A Site #2', specGotoArgs: '954.069824 706.147461 169.393906 18.732962 -148.049347' },
    { id: 'train-b-1', label: 'B Site #1', specGotoArgs: '1260.193481 -968.546082 152.555420 29.629568 -162.864075' },
    { id: 'train-b-2', label: 'B Site #2', specGotoArgs: '-11.106292 -1594.201172 216.502197 45.931618 52.334030' },
    { id: 'train-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '2063.027100 -1582.880371 89.488525 32.632587 124.549034' },
    { id: 'train-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '1469.109741 -1523.306152 185.408585 43.214588 35.030983' },
    { id: 'train-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '1759.812378 -1078.933350 -42.317909 40.926590 -112.385193' },
    { id: 'train-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '1959.689941 -953.810059 334.072571 61.118195 -130.231689' },
  ],
  de_vertigo: [
    { id: 'vertigo-tspawn-1', label: 'T Spawn #1', specGotoArgs: '-2359.317871 -1403.789063 11896.660156 24.135195 49.735847' },
    { id: 'vertigo-tspawn-2', label: 'T Spawn #2', specGotoArgs: '-2086.885254 -934.600098 11683.024414 18.243582 -28.399349' },
    { id: 'vertigo-tspawn-3', label: 'T Spawn #3', specGotoArgs: '-1314.844971 -1535.496216 11717.708008 38.349369 114.457588' },
    { id: 'vertigo-tspawn-4', label: 'T Spawn #4', specGotoArgs: '-1842.686523 -1023.075623 11504.345703 6.345963 -33.604675' },
    { id: 'vertigo-tunnels-1', label: 'Tunnels #1', specGotoArgs: '-2035.834106 -346.631500 11714.359375 31.113585 67.181778' },
    { id: 'vertigo-tunnels-2', label: 'Tunnels #2', specGotoArgs: '-1831.611084 154.914902 11596.452148 -0.804005 -99.625214' },
    { id: 'vertigo-mid-1', label: 'Middle #1', specGotoArgs: '-2032.926270 444.208801 11969.486328 13.495990 -19.602503' },
    { id: 'vertigo-mid-2', label: 'Middle #2', specGotoArgs: '-2013.613403 75.413361 12049.941406 33.544598 12.029115' },
    { id: 'vertigo-mid-3', label: 'Middle #3', specGotoArgs: '-837.003052 348.738892 11985.737305 22.218994 -168.534363' },
    { id: 'vertigo-mid-4', label: 'Middle #4', specGotoArgs: '-910.261292 94.091202 11938.847656 25.765388 167.155701' },
    { id: 'vertigo-ramp-1', label: 'Ramp #1', specGotoArgs: '-636.488098 -61.979923 11509.342773 -1.776409 -146.712463' },
    { id: 'vertigo-ramp-2', label: 'Ramp #2', specGotoArgs: '-652.738647 -89.961746 11725.563477 47.015190 -136.056366' },
    { id: 'vertigo-a-1', label: 'A Site #1', specGotoArgs: '-360.476929 -1069.603516 12067.801758 36.347378 61.381134' },
    { id: 'vertigo-a-2', label: 'A Site #2', specGotoArgs: '-135.564896 -183.185181 12171.831055 46.557579 -112.489929' },
    { id: 'vertigo-b-1', label: 'B Site #1', specGotoArgs: '-1658.224976 975.497620 12014.087891 20.445780 -154.017105' },
    { id: 'vertigo-b-2', label: 'B Site #2', specGotoArgs: '-2506.718262 888.036621 11930.646484 19.330379 -83.060509' },
    { id: 'vertigo-tcorridor-1', label: 'T Corridor', specGotoArgs: '-1360.750244 -477.422699 11899.217773 24.621393 157.019669' },
    { id: 'vertigo-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '-682.067993 876.138306 11978.400391 34.145184 -142.090851' },
    { id: 'vertigo-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '-947.959473 612.877319 11802.955078 2.913977 129.134613' },
    { id: 'vertigo-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '-1063.631226 940.969238 12020.855469 47.329792 -93.642517' },
    { id: 'vertigo-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '-1238.404053 434.280304 11980.362305 29.340385 48.310978' },
  ],
  de_cache: [
    { id: 'cache-tspawn-1', label: 'T Spawn #1', specGotoArgs: '3225.315186 377.335968 1969.095703 32.232208 -145.896194' },
    { id: 'cache-tspawn-2', label: 'T Spawn #2', specGotoArgs: '3274.738770 -478.540924 1949.299072 29.829823 131.278137' },
    { id: 'cache-tspawn-3', label: 'T Spawn #3', specGotoArgs: '2747.226563 380.763885 1672.821533 13.470617 -84.737671' },
    { id: 'cache-tspawn-4', label: 'T Spawn #4', specGotoArgs: '2026.883057 -678.440674 2093.782959 23.337627 38.614120' },
    { id: 'cache-mid-1', label: 'Middle #1', specGotoArgs: '756.089661 -122.512131 1930.333984 21.421442 160.307175' },
    { id: 'cache-mid-2', label: 'Middle #2', specGotoArgs: '788.074707 506.875122 1896.271729 13.156036 -160.711060' },
    { id: 'cache-mid-3', label: 'Middle #3', specGotoArgs: '-277.598297 -41.156551 2000.088623 29.086226 15.533951' },
    { id: 'cache-mid-4', label: 'Middle #4', specGotoArgs: '92.131577 470.799957 1806.479004 27.198620 -22.475414' },
    { id: 'cache-longhall-1', label: 'Long Hall', specGotoArgs: '1437.008179 -593.298584 1836.465820 26.798220 -155.122269' },
    { id: 'cache-garage-1', label: 'Garage #1', specGotoArgs: '1672.396606 529.684448 1935.004395 24.824831 137.438751' },
    { id: 'cache-garage-2', label: 'Garage #2', specGotoArgs: '1556.641602 -107.134598 1830.586914 13.956836 157.287140' },
    { id: 'cache-warehouse-1', label: 'Warehouse', specGotoArgs: '766.633972 835.651428 1911.270508 31.917635 104.234093' },
    { id: 'cache-a-1', label: 'A Site #1', specGotoArgs: '434.240112 1987.072632 1984.850830 37.122833 -134.730576' },
    { id: 'cache-a-2', label: 'A Site #2', specGotoArgs: '-365.281128 2243.725830 2025.079346 27.227243 -54.221561' },
    { id: 'cache-b-1', label: 'B Site #1', specGotoArgs: '434.240112 1987.072632 1984.850830 37.122833 -134.730576' },
    { id: 'cache-b-2', label: 'B Site #2', specGotoArgs: '-365.281128 2243.725830 2025.079346 27.227243 -54.221561' },
    { id: 'cache-ctspawn-1', label: 'CT Spawn #1', specGotoArgs: '-1238.581787 -329.984680 1813.219482 18.590050 109.227615' },
    { id: 'cache-ctspawn-2', label: 'CT Spawn #2', specGotoArgs: '-1739.148682 -272.918762 1887.501221 24.853445 52.885571' },
    { id: 'cache-ctspawn-3', label: 'CT Spawn #3', specGotoArgs: '-1725.083984 996.082275 1857.973145 24.596045 -77.256134' },
    { id: 'cache-ctspawn-4', label: 'CT Spawn #4', specGotoArgs: '-1458.149780 1084.564697 1624.819336 4.118448 -94.358803' },
  ],
};

const SMOKE_RADIUS_UNITS = 152;
const VERTICAL_FLOOR_SEPARATION_UNITS = 160; // Above Vertigo/Nuke ramp & heaven sightlines (<=155u), below stacked floors
const ELEVATION_PENALTY_FACTOR = 0.15;
const PROXIMITY_ENGAGEMENT_MAX_DIST = 1350; // IEM Cologne 2022 6-map pooled kill dist3d p95 = 1342u
const CONVERGING_SIGHTLINE_COS_THRESHOLD = 0.951; // < 18 deg Tier-1 sightline collision
const AIM_CONE_COS_THRESHOLD = 0.92;
const FIREFIGHT_WINDOW_MS = 2250; // Matches 6-map pooled involved-pair dmg-to-kill mean = 2224ms
const DAMAGE_COMBAT_WINDOW_MS = 2250;
const COMBAT_LOCK_WINDOW_MS = 1900; // Brackets 6-map pooled multi-hit dmg-to-kill p90 = 1851ms
const COMBAT_EXTENSION_MS = 1600;
const KILL_MOMENTUM_WINDOW_MS = 3750; // Matches 6-map pooled inter-kill median = 3750ms
const TRADE_WINDOW_MS = 4500; // Captures >95% of 6-map isTradeKill deltas (p95 = 4430ms; non-trade revenges >5200ms)
const UTIL_THROW_WINDOW_MS = 2450; // Matches 6-map pooled blind-to-kill median = 2414ms
const FREEZETIME_ROUND_ROBIN_INTERVAL_MS = 3000;
const SITE_EXECUTE_BOMBSITE_RADIUS = 1500;
const SITE_EXECUTE_HANDOFF_WINDOW_MS = 2700; // Matches 6-map pooled blind-to-kill mean = 2678ms

export function createInitialSmartObserverTracker(): SmartObserverTrackerState {
  return {
    lastSwitchAtMs: 0,
    lastObservedSteamId64: null,
    lastObservedDeathPos: null,
    lastCommandedSteamId64: null,
    lastCommandedAtMs: 0,
    recentAutoSteamIds: [],
    recentDepartedSteamIds: [],
    observedDiedAtMs: null,
    observedKillerSteamId64: null,
    manualOverrideUntilMs: 0,
    manualOverrideSetAtMs: 0,
    manualOverrideIsExplicit: false,
    freezetimeCamTriggeredRoundKey: null,
    freezetimeCutBackDoneRoundKey: null,
    freezetimeCamLastSwitchAtMs: 0,
    freezetimeCamStepCount: 0,
    freezetimeUsedPresetIds: [],
    recentFreezetimePresetIds: [],
    lastFreezetimePresetId: null,
    liveStackCamActive: false,
    liveStackCamStartedAtMs: 0,
    liveStackCamPresetId: null,
    liveStackCamLabel: null,
    liveStackCamCooldownUntilMs: 0,
    liveStackCamUsedPresetIds: [],
    liveStackCamReturnGraceUntilMs: 0,
    pauseCamActive: false,
    pauseCamLastSwitchAtMs: 0,
    pauseCamAngleIndex: 0,
    lastRoundKey: null,
    roundStartedAtMs: 0,
    lastRoundPhase: null,
    wasClutchActive: false,
    recentDeaths: [],
    playerSnapshots: {},
    executedDemoCutIds: [],
    demoClockState: null,
    pendingSwitchSteamId64: null,
    pendingSwitchArmedAtMs: 0,
    combatLockoutUntilMs: 0,
    combatLockStartedAtMs: 0,
    freezetimeRoundRobinIndex: 0,
    freezetimeRoundRobinLastSwitchAtMs: 0,
  };
}

/**
 * Verifies a player holds a valid broadcast observer slot (raw GSI 0..9 / canonical 1..10).
 * Rejects unassigned spectators/coaches (`-1`, out-of-range, or missing slots) so Smart Observer
 * never targets invalid entities or worldspawn.
 */
export function hasValidObserverSlot(
  player: Pick<LivePlayerState, 'observerSlot' | 'rawObserverSlot'>,
): boolean {
  const raw = player.rawObserverSlot;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const truncRaw = Math.trunc(raw);
    if (truncRaw >= 0 && truncRaw <= 10) return true;
    if (truncRaw < 0) return false;
  }
  const obs = player.observerSlot;
  if (typeof obs === 'number' && Number.isFinite(obs)) {
    const truncObs = Math.trunc(obs);
    return truncObs >= 1 && truncObs <= 10;
  }
  return false;
}

/**
 * Strict target validation guard: player must be alive (`health > 0`), on an active side (`CT`/`T`),
 * and mapped to a valid observer slot (`0..9` raw / `1..10` canonical).
 */
export function isValidObserverCandidate(player: LivePlayerState | null | undefined): boolean {
  if (!player) return false;
  if (!player.isAlive) return false;
  if (typeof player.hp !== 'number' || !Number.isFinite(player.hp) || player.hp <= 0) return false;
  if (player.teamSide !== 'CT' && player.teamSide !== 'T') return false;
  return hasValidObserverSlot(player);
}

export function resolveSpecPlayerSlot(
  player: Pick<LivePlayerState, 'observerSlot' | 'rawObserverSlot'>,
): number {
  if (typeof player.observerSlot === 'number' && Number.isFinite(player.observerSlot)) {
    const resolved = normalizeObserverSlot(player.observerSlot);
    return resolved === 0 ? 10 : Math.max(1, Math.min(10, resolved));
  }
  const raw =
    typeof player.rawObserverSlot === 'number' && Number.isFinite(player.rawObserverSlot)
      ? Math.trunc(player.rawObserverSlot)
      : 1;
  if (raw === 0) return 10;
  const resolved = normalizeObserverSlot(raw);
  return resolved === 0 ? 10 : Math.max(1, Math.min(10, resolved));
}

export function getFreezetimePresetsForMap(
  mapName: string,
  customMapPresets?: Record<string, FreezetimeCamPreset[]>,
): FreezetimeCamPreset[] {
  const key = normalizeMapKey(mapName);
  const builtIn = FREEZETIME_CAM_PRESETS[key] ?? FREEZETIME_CAM_PRESETS.de_mirage;
  const custom = customMapPresets?.[key] ?? [];
  return [...custom, ...builtIn];
}

/**
 * Parses either raw `x y z [pitch yaw]` coordinates (`spec_goto ...`) OR full CS2 `getpos`
 * output (`setpos x y z;setang pitch yaw [roll]`) into clean `spec_goto` numeric args.
 */
export function parseFreezetimeCameraCoords(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const setposMatch = trimmed.match(
    /^setpos\s+([^\s;]+)\s+([^\s;]+)\s+([^\s;]+)\s*(?:;\s*setang\s+([^\s;]+)\s+([^\s;]+)(?:\s+[^\s;]+)?)?$/i,
  );
  if (setposMatch) {
    const rawTokens = setposMatch.slice(1).filter((t): t is string => Boolean(t));
    const nums = rawTokens.map(Number);
    if (nums.length >= 3 && nums.length <= 5 && nums.every((n) => Number.isFinite(n))) {
      return rawTokens.join(' ');
    }
    return null;
  }

  const cleanArgs = trimmed.replace(/^spec_goto\s+/i, '').replace(/\s+/g, ' ');
  const tokens = cleanArgs.split(' ').filter(Boolean);
  const nums = tokens.map(Number);
  if (tokens.length < 3 || tokens.length > 5 || nums.some((n) => !Number.isFinite(n))) {
    return null;
  }
  return tokens.join(' ');
}

export function isCsgoLegacyTarget(
  gameSource?: GsiGameSource,
  targetGame?: string,
  detectedGameSource?: GsiGameSource,
): boolean {
  if (targetGame === 'CSGO_LEGACY') return true;
  if (targetGame === 'CS2') return false;
  // Live GSI gameSource always wins over a stale server-cached detectedGameSource so a CS2 match
  // never inherits a previous CS:GO session's spec_mode (where spec_mode 4 = CS2 free-cam!).
  if (gameSource === 'CSGO_LEGACY') return true;
  if (gameSource === 'CS2') return false;
  return detectedGameSource === 'CSGO_LEGACY';
}

export function pickRandomObserverSlotForTakeover(
  players: ReadonlyArray<LivePlayerState>,
  focusedSteamId64?: string | null,
  randomFn: () => number = Math.random,
): { slot: number; steamId64: string | null; name: string | null } {
  const alive = players.filter((p) => isValidObserverCandidate(p));
  const slotted = players.filter((p) => hasValidObserverSlot(p));
  const pool = alive.length > 0 ? alive : slotted;
  if (pool.length > 0) {
    const alternate =
      focusedSteamId64 && pool.length > 1
        ? pool.filter((p) => p.steamId64 !== focusedSteamId64)
        : pool;
    const candidates = alternate.length > 0 ? alternate : pool;
    const clampedRand = Math.min(0.999999999, Math.max(0, randomFn()));
    const chosen = candidates[Math.floor(clampedRand * candidates.length)];
    return {
      slot: resolveSpecPlayerSlot(chosen),
      steamId64: chosen.steamId64,
      name: chosen.name,
    };
  }
  const clampedRand = Math.min(0.999999999, Math.max(0, randomFn()));
  return {
    slot: Math.floor(clampedRand * 10) + 1,
    steamId64: null,
    name: null,
  };
}

export function buildDisableAutodirectorCommand(options: {
  isCsgoLegacy: boolean;
  players: ReadonlyArray<LivePlayerState>;
  focusedSteamId64?: string | null;
  randomFn?: () => number;
}): {
  cmd: string;
  reason: string;
  targetSteamId64: string | null;
  slot: number | null;
} {
  if (options.isCsgoLegacy) {
    const target = pickRandomObserverSlotForTakeover(
      options.players,
      options.focusedSteamId64,
      options.randomFn,
    );
    return {
      cmd: buildSpecPlayerCommand(target.slot, true),
      reason: target.name
        ? `CS:GO Legacy Takeover -> [${target.slot}] ${target.name}`
        : `CS:GO Legacy Takeover -> Random Slot ${target.slot}`,
      targetSteamId64: target.steamId64,
      slot: target.slot,
    };
  }
  return {
    cmd: 'spec_autodirector 0; cl_obs_interp_enable 0',
    reason: 'Smart Observer Armed -> Autodirector Disabled',
    targetSteamId64: null,
    slot: null,
  };
}

/**
 * Formats a safe 1-indexed `spec_player <slot>` command.
 * NEVER emits `spec_player 0` (which targets Entity 0 `worldspawn` at `(0, 0, 0)` in Source 1 CS:GO):
 * raw observer_slot `0` (the 10th player) maps to 1-indexed slot `10`.
 */
export function buildSpecPlayerCommand(slot: number, _isCsgoLegacy?: boolean): string {
  const rounded = Number.isFinite(slot) ? Math.round(slot) : 1;
  const mappedSlot = rounded === 0 ? 10 : rounded;
  const cleanSlot = Math.max(1, Math.min(64, mappedSlot));
  return `spec_player ${cleanSlot}`;
}

export interface ObserverSpecModeMap {
  firstPerson: number;
  thirdPerson: number;
  freeRoam: number;
}

/**
 * Source 2 (CS2) removed OBS_MODE_DEATHCAM (1) and OBS_MODE_FREEZECAM (2) from ObserverMode_t,
 * shifting spectator mode numbers down by 2 compared to Source 1 (CS:GO Legacy):
 * - First-Person (OBS_MODE_IN_EYE): CS2 = 2, CS:GO = 4
 * - Third-Person (OBS_MODE_CHASE):  CS2 = 3, CS:GO = 5
 * - Free Roam (OBS_MODE_ROAMING):   CS2 = 4, CS:GO = 6
 */
export function getObserverSpecModes(isCsgoLegacy: boolean): ObserverSpecModeMap {
  return isCsgoLegacy
    ? { firstPerson: 4, thirdPerson: 5, freeRoam: 6 }
    : { firstPerson: 2, thirdPerson: 3, freeRoam: 4 };
}

/**
 * Forces an atomic `OBS_MODE_CHASE -> OBS_MODE_IN_EYE` transition inside a single `Cbuf_Execute` frame
 * alongside the engine-appropriate `cl_spec_mode` default (`4` on Source 1 CS:GO, `2` on Source 2 CS2).
 * Because `SetObserverMode(IN_EYE)` early-returns as a no-op when `m_iObserverMode` is already `IN_EYE`
 * (leaving cameras stuck at the target player's feet / ground `z=0` origin after PVS entry, deathcam breaks,
 * or free-roam `spec_goto` cutbacks), pairing `CHASE -> IN_EYE` atomically re-latches `m_vecViewOffset`
 * (`+64u` eye height) with zero 3rd-person flicker.
 */
export function buildFirstPersonEyeLockCommand(isCsgoLegacy: boolean): string {
  return isCsgoLegacy
    ? 'cl_spec_mode 4; spec_mode 5; spec_mode 4'
    : 'cl_spec_mode 2; spec_mode 3; spec_mode 2';
}

export function buildFreeRoamGotoCommand(
  specGotoArgs: string,
  isCsgoLegacy: boolean,
  xrayPrefix = '',
): string {
  const { freeRoam } = getObserverSpecModes(isCsgoLegacy);
  return `${xrayPrefix}spec_mode ${freeRoam}; spec_goto ${specGotoArgs}`;
}

export function normalizeFreeRoamSpecModeCommand(cmd: string, isCsgoLegacy: boolean): string {
  if (!/\bspec_goto\b/i.test(cmd)) return cmd;
  const { freeRoam } = getObserverSpecModes(isCsgoLegacy);
  return cmd.replace(/\bspec_mode\s+\d+\b/gi, `spec_mode ${freeRoam}`);
}

const STEAM_ID64_BASE = 76561197960265728n;

export function steamId64ToAccountId(steamId64?: string | null): number | null {
  const trimmed = typeof steamId64 === 'string' ? steamId64.trim() : '';
  if (!/^7656119\d{10}$/.test(trimmed)) return null;
  try {
    const diff = BigInt(trimmed) - STEAM_ID64_BASE;
    if (diff < 1n || diff > 4294967295n) return null;
    return Number(diff);
  } catch {
    return null;
  }
}

export type ObserverFallbackMode = 'slot_only' | 'name' | 'slot_zero';

export function sanitizeSpecPlayerName(name?: string | null): string | null {
  if (typeof name !== 'string') return null;
  const cleaned = name
    .replace(/["\\;\r\n\t`$<>|]/g, '')
    .replace(/[^a-zA-Z0-9_.\-\s':/+\[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 44);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Returns a sanitized player name ONLY if it safely matches the player's actual in-game name
 * (no stripped special/Unicode chars that could break CS:GO/CS2 name lookup) and has no
 * case-insensitive substring collision with any other player in the match.
 * Returns `null` when special characters or duplicate/prefix names exist so callers cleanly
 * fall back to `spec_player_by_accountid` (CS2) or 1-indexed `spec_player <1-10>` (never `0`).
 */
export function resolveSafeUniqueSpecPlayerName(
  name?: string | null,
  allPlayers?: ReadonlyArray<Pick<LivePlayerState, 'name' | 'steamId64'>>,
  targetSteamId64?: string | null,
): string | null {
  if (typeof name !== 'string') return null;
  const rawTrimmed = name.replace(/\s+/g, ' ').trim();
  if (!rawTrimmed || rawTrimmed.length > 44) return null;
  const sanitized = sanitizeSpecPlayerName(rawTrimmed);
  // If sanitization stripped characters (quotes, Unicode, symbols), skip name targeting so
  // we don't send a mismatched/truncated string to the game engine.
  if (!sanitized || sanitized !== rawTrimmed) return null;

  if (allPlayers && allPlayers.length > 1) {
    const lowerTarget = sanitized.toLowerCase();
    for (const other of allPlayers) {
      if (targetSteamId64 && other.steamId64 === targetSteamId64) continue;
      const otherNorm = (other.name || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (!otherNorm) continue;
      // CS:GO `spec_player "<name>"` uses substring matching; reject if ambiguous with another player
      if (
        otherNorm === lowerTarget ||
        otherNorm.includes(lowerTarget) ||
        lowerTarget.includes(otherNorm)
      ) {
        return null;
      }
    }
  }

  return sanitized;
}

/**
 * Builds the safest player-targeting console command for either CS2 or CS:GO Legacy,
 * guaranteeing `spec_player 0` (Entity 0 / `worldspawn`) is NEVER emitted:
 * - CS2: `spec_player_by_accountid <id>` (primary) -> `spec_player_by_name "<name>"` (fallback/retry) -> `spec_player <1-10>`
 * - CS:GO Legacy: `spec_player "<sanitizedName>"` (primary when safe & unique, bypassing observer_slot 0/worldspawn) -> `spec_player <1-10>`
 */
export function buildSafePlayerTargetCommand(options: {
  slot: number;
  isCsgoLegacy: boolean;
  targetSteamId64?: string | null;
  targetPlayerName?: string | null;
  allPlayers?: ReadonlyArray<Pick<LivePlayerState, 'name' | 'steamId64'>>;
  preferFallback?: boolean;
}): { cmd: string; strategy: 'accountid' | 'name' | 'slot' } {
  const safeSlotCmd = buildSpecPlayerCommand(options.slot, options.isCsgoLegacy);
  const safeName = resolveSafeUniqueSpecPlayerName(
    options.targetPlayerName,
    options.allPlayers,
    options.targetSteamId64,
  );

  if (options.isCsgoLegacy) {
    if (!options.preferFallback && safeName) {
      return { cmd: `spec_player "${safeName}"`, strategy: 'name' };
    }
    if (options.preferFallback) {
      // Retry flips to 1-indexed slot (never 0) when primary used name, or name if slot was primary
      return { cmd: safeSlotCmd, strategy: 'slot' };
    }
    return { cmd: safeSlotCmd, strategy: 'slot' };
  }

  const accountId = steamId64ToAccountId(options.targetSteamId64);
  if (!options.preferFallback && accountId !== null) {
    return { cmd: `spec_player_by_accountid ${accountId}`, strategy: 'accountid' };
  }
  if (safeName) {
    return { cmd: `spec_player_by_name "${safeName}"`, strategy: 'name' };
  }
  if (accountId !== null) {
    return { cmd: `spec_player_by_accountid ${accountId}`, strategy: 'accountid' };
  }
  return { cmd: safeSlotCmd, strategy: 'slot' };
}

export interface Cs2BindPlayerEntry {
  canonicalSlot: number;
  hotkeyLabel?: string;
  alias?: string;
  name: string;
  steamId64: string;
}

/**
 * Generates ready-to-paste CS2 console/autoexec binds (`F1`–`F10`) targeting the exact 10 active
 * non-coach HUD players by either 32-bit Steam AccountID (`spec_player_by_accountid`) or in-game
 * name (`spec_player_by_name`), bypassing CS2's broken 6v6 10-slot and `spec_next` alternation.
 */
export function buildCs2PlayerBindScript(
  players: ReadonlyArray<Cs2BindPlayerEntry>,
  mode: 'accountid' | 'name' = 'accountid',
): string {
  const ordered = [...players]
    .filter((p) => Number.isInteger(p.canonicalSlot) && p.canonicalSlot >= 1 && p.canonicalSlot <= 10)
    .sort((a, b) => a.canonicalSlot - b.canonicalSlot);

  const lines: string[] = [];
  for (const player of ordered) {
    const key = `F${player.canonicalSlot}`;
    const accountId = steamId64ToAccountId(player.steamId64);
    const rawInGameName = (player.name || player.alias || '').replace(/["\\;\r\n\t]/g, '').trim();
    const safeAsciiName = sanitizeSpecPlayerName(player.name) ?? sanitizeSpecPlayerName(player.alias);

    if (mode === 'accountid' && accountId !== null) {
      lines.push(`bind "${key}" "spec_player_by_accountid ${accountId}" // ${player.alias || player.name}`);
    } else if (rawInGameName) {
      lines.push(`bind "${key}" "spec_player_by_name ${rawInGameName}"`);
    } else if (accountId !== null) {
      lines.push(`bind "${key}" "spec_player_by_accountid ${accountId}"`);
    } else if (safeAsciiName) {
      lines.push(`bind "${key}" "spec_player_by_name ${safeAsciiName}"`);
    }
  }
  return lines.join('\n');
}

export function strengthenObserverCommand(options: {
  cmd: string;
  isCsgoLegacy: boolean;
  targetSteamId64?: string | null;
  targetPlayerName?: string | null;
  allPlayers?: ReadonlyArray<Pick<LivePlayerState, 'name' | 'steamId64'>>;
  fallbackToSlotOnly?: boolean;
  fallbackMode?: ObserverFallbackMode;
}): string {
  const rawParts = options.cmd
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);

  if (rawParts.length === 0) return options.cmd;

  const specPlayerPart = rawParts.find((part) => /^spec_player\s+\d+$/i.test(part));
  if (!specPlayerPart) {
    return options.cmd;
  }

  const parsedSlot = Number(specPlayerPart.split(/\s+/)[1]);
  const safeSlot = Number.isFinite(parsedSlot)
    ? parsedSlot === 0
      ? 10
      : Math.max(1, Math.min(64, Math.round(parsedSlot)))
    : 1;

  // Never emit `spec_player 0` (Entity 0 / worldspawn). If name fallback is requested
  // (or legacy `'slot_zero'` was requested on slot 10), resolve via safe player name / AccountID
  // and fall back to valid 1-indexed `spec_player <1-64>`.
  if (options.fallbackMode === 'name' || options.fallbackMode === 'slot_zero') {
    const safeName = resolveSafeUniqueSpecPlayerName(
      options.targetPlayerName,
      options.allPlayers,
      options.targetSteamId64,
    );
    if (options.isCsgoLegacy) {
      if (safeName) return `spec_player "${safeName}"`;
      return `spec_player ${safeSlot}`;
    }
    const accountId = steamId64ToAccountId(options.targetSteamId64);
    if (accountId !== null) return `spec_player_by_accountid ${accountId}`;
    if (safeName) return `spec_player_by_name "${safeName}"`;
    return `spec_player ${safeSlot}`;
  }

  return `spec_player ${safeSlot}`;
}

export function strengthenTakeoverCommand(options: {
  isCsgoLegacy: boolean;
  players: ReadonlyArray<LivePlayerState>;
  focusedSteamId64?: string | null;
  randomFn?: () => number;
}): {
  cmd: string;
  reason: string;
  targetSteamId64: string | null;
  slot: number | null;
} {
  const base = buildDisableAutodirectorCommand(options);
  if (options.isCsgoLegacy) {
    const slot = base.slot ?? 1;
    return {
      ...base,
      cmd: `spec_player ${slot}`,
    };
  }

  return {
    ...base,
    cmd: 'spec_autodirector 0; cl_obs_interp_enable 0',
    targetSteamId64: null,
    slot: null,
    reason: 'CS2 Takeover -> Autodirector Disabled',
  };
}

function distance3d(a?: WorldVec3 | null, b?: WorldVec3 | null): number | null {
  if (!a || !b) return null;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function computeAimDot(
  observerPos?: WorldVec3 | null,
  observerForward?: WorldVec3 | null,
  targetPos?: WorldVec3 | null,
): number | null {
  if (!observerPos || !observerForward || !targetPos) return null;
  const dx = targetPos.x - observerPos.x;
  const dy = targetPos.y - observerPos.y;
  const dz = targetPos.z - observerPos.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 1) return null;
  const fLen = Math.sqrt(
    observerForward.x * observerForward.x +
      observerForward.y * observerForward.y +
      observerForward.z * observerForward.z,
  );
  if (fLen < 0.001) return null;
  return (
    (dx * observerForward.x + dy * observerForward.y + dz * observerForward.z) / (dist * fLen)
  );
}

export interface ParsedCamPose {
  pos: WorldVec3;
  pitchDeg: number | null;
  yawDeg: number | null;
  forward: WorldVec3 | null;
}

export function parseCamPose(specGotoArgs: string): ParsedCamPose | null {
  const tokens = specGotoArgs.trim().split(/\s+/).map(Number);
  if (tokens.length < 3 || tokens.slice(0, 3).some((n) => !Number.isFinite(n))) {
    return null;
  }
  const pos: WorldVec3 = { x: tokens[0], y: tokens[1], z: tokens[2] };
  if (tokens.length >= 5 && Number.isFinite(tokens[3]) && Number.isFinite(tokens[4])) {
    const pitchDeg = tokens[3];
    const yawDeg = tokens[4];
    const pitchRad = (pitchDeg * Math.PI) / 180;
    const yawRad = (yawDeg * Math.PI) / 180;
    const forward: WorldVec3 = {
      x: Math.cos(pitchRad) * Math.cos(yawRad),
      y: Math.cos(pitchRad) * Math.sin(yawRad),
      z: -Math.sin(pitchRad),
    };
    return { pos, pitchDeg, yawDeg, forward };
  }
  return { pos, pitchDeg: null, yawDeg: null, forward: null };
}

export function getCamPresetCalloutGroup(preset: Pick<FreezetimeCamPreset, 'label'>): string {
  return preset.label.replace(/\s*#\d+$/i, '').trim().toLowerCase();
}

export function isSpawnCamPreset(preset: Pick<FreezetimeCamPreset, 'id' | 'label'>): boolean {
  const hay = `${preset.id} ${preset.label}`.toLowerCase();
  return hay.includes('tspawn') || hay.includes('t spawn') || hay.includes('ctspawn') || hay.includes('ct spawn');
}

export function getPresetSpawnSide(preset: Pick<FreezetimeCamPreset, 'id' | 'label'>): TeamSide | null {
  const hay = `${preset.id} ${preset.label}`.toLowerCase();
  if (hay.includes('tspawn') || hay.includes('t spawn')) return 'T';
  if (hay.includes('ctspawn') || hay.includes('ct spawn')) return 'CT';
  return null;
}

export interface SpatialPlayerPoint {
  steamId64?: string;
  teamSide: TeamSide;
  position?: WorldVec3 | null;
  hasBomb?: boolean;
  isAwp?: boolean;
}

interface TeamStackCluster {
  teamSide: TeamSide;
  members: Array<SpatialPlayerPoint & { position: WorldVec3 }>;
  centroid: WorldVec3;
  radiusUnits: number;
}

function findTightestTeamCluster(
  teamSide: TeamSide,
  players: ReadonlyArray<SpatialPlayerPoint>,
  maxClusterDistUnits = 620,
): TeamStackCluster | null {
  const valid = players.filter(
    (p): p is SpatialPlayerPoint & { position: WorldVec3 } =>
      p.teamSide === teamSide && Boolean(p.position),
  );
  if (valid.length === 0) return null;

  let bestMembers: Array<SpatialPlayerPoint & { position: WorldVec3 }> = [valid[0]];
  let bestAvgDist = Infinity;

  for (const seed of valid) {
    const group = valid.filter((other) => {
      const d = distance3d(seed.position, other.position);
      const dz = Math.abs(seed.position.z - other.position.z);
      return d !== null && d <= maxClusterDistUnits && dz <= 220;
    });
    const avgDist =
      group.reduce((sum, p) => sum + (distance3d(seed.position, p.position) ?? 0), 0) /
      Math.max(1, group.length);

    if (group.length > bestMembers.length || (group.length === bestMembers.length && avgDist < bestAvgDist)) {
      bestMembers = group;
      bestAvgDist = avgDist;
    }
  }

  const centroid: WorldVec3 = {
    x: bestMembers.reduce((s, p) => s + p.position.x, 0) / bestMembers.length,
    y: bestMembers.reduce((s, p) => s + p.position.y, 0) / bestMembers.length,
    z: bestMembers.reduce((s, p) => s + p.position.z, 0) / bestMembers.length,
  };
  const radiusUnits = Math.round(
    Math.max(
      0,
      ...bestMembers.map((p) => distance3d(centroid, p.position) ?? 0),
    ),
  );

  return {
    teamSide,
    members: bestMembers,
    centroid,
    radiusUnits,
  };
}

export function scoreCamPresetForPlayers(
  preset: FreezetimeCamPreset,
  players: ReadonlyArray<SpatialPlayerPoint>,
): { score: number; framedCount: number } {
  const pose = parseCamPose(preset.specGotoArgs);
  if (!pose) return { score: 0, framedCount: 0 };

  let framedCount = 0;
  let score = 0;

  for (const p of players) {
    if (!p.position) continue;
    const eyePos: WorldVec3 = { x: p.position.x, y: p.position.y, z: p.position.z + 45 };
    const dist = distance3d(pose.pos, eyePos);
    if (dist === null || dist < 90 || dist > 1650) continue;

    const dz = Math.abs(pose.pos.z - eyePos.z);
    // Reject flat cameras far above/below multi-level floors (e.g. Nuke A vs B)
    if (pose.pitchDeg !== null && Math.abs(pose.pitchDeg) < 12 && dz > 220) {
      continue;
    }
    if (dz > 620) continue;

    const dot = pose.forward ? computeAimDot(pose.pos, pose.forward, eyePos) : 0.85;
    if (dot === null || dot < 0.42) continue;

    framedCount += 1;
    // Ideal broadcast framing distance: ~240u..1050u
    const distQuality =
      dist <= 240
        ? (dist / 240) * 10
        : dist <= 1050
        ? 15
        : Math.max(2, 15 - ((dist - 1050) / 600) * 13);
    const alignQuality = dot >= 0.86 ? 15 : dot >= 0.68 ? 10 : 5;
    const roleBonus = (p.hasBomb ? 5 : 0) + (p.isAwp ? 4 : 0);

    score += 22 + distQuality + alignQuality + roleBonus;
  }

  // Slight elevation overview bonus when framing 2+ players cleanly
  if (framedCount >= 2 && pose.pitchDeg !== null && pose.pitchDeg >= 12 && pose.pitchDeg <= 55) {
    score += 6;
  }

  return {
    score: Math.round(score),
    framedCount,
  };
}

export function findCuedStackCamForPlayers(options: {
  players: ReadonlyArray<SpatialPlayerPoint>;
  presets: ReadonlyArray<FreezetimeCamPreset>;
  allowSpawnPresets?: boolean;
  focusBias?: SmartObserverFocusBias;
  excludePresetIds?: ReadonlySet<string>;
  minStackCount?: number;
  minFramedCount?: number;
}): CuedMapCamRecommendation | null {
  const allowSpawn = options.allowSpawnPresets ?? false;
  const minStack = options.minStackCount ?? 3;
  const minFramed = options.minFramedCount ?? 2;
  const excludeIds = options.excludePresetIds;

  const candidateTeams: TeamSide[] =
    options.focusBias === 'CT'
      ? ['CT', 'T']
      : options.focusBias === 'T'
      ? ['T', 'CT']
      : ['T', 'CT'];

  let best: CuedMapCamRecommendation | null = null;

  for (const side of candidateTeams) {
    const cluster = findTightestTeamCluster(side, options.players, 620);
    if (!cluster || cluster.members.length < minStack) continue;

    for (const preset of options.presets) {
      if (excludeIds?.has(preset.id)) continue;
      const isSpawn = isSpawnCamPreset(preset);
      if (!allowSpawn && isSpawn) continue;

      const evalCluster = scoreCamPresetForPlayers(preset, cluster.members);
      if (evalCluster.framedCount < minFramed) continue;

      const biasBonus =
        options.focusBias && options.focusBias === side ? 12 : 0;
      const multiStackBonus = cluster.members.length * 10;
      const totalScore = evalCluster.score + multiStackBonus + biasBonus;

      if (!best || totalScore > best.score) {
        const callout = getCamPresetCalloutGroup(preset);
        best = {
          preset,
          teamSide: side,
          stackCount: cluster.members.length,
          framedCount: evalCluster.framedCount,
          callout,
          clusterRadiusUnits: cluster.radiusUnits,
          isSpawn,
          score: totalScore,
          reason: `${side} Stack (${cluster.members.length}) · ${preset.label}`,
        };
      }
    }
  }

  return best;
}

export function pickCreativeFreezetimeCamPreset(options: {
  presets: ReadonlyArray<FreezetimeCamPreset>;
  players: ReadonlyArray<SpatialPlayerPoint>;
  roundNumber: number;
  stepIndex: number;
  usedIdsInRound?: ReadonlySet<string>;
  recentIds?: ReadonlyArray<string>;
}): { preset: FreezetimeCamPreset; reason: string } | null {
  const { presets, players, roundNumber, stepIndex, usedIdsInRound, recentIds } = options;
  if (presets.length === 0) return null;

  const usedSet = usedIdsInRound ?? new Set<string>();
  const usedCallouts = new Set<string>(
    presets.filter((p) => usedSet.has(p.id)).map((p) => getCamPresetCalloutGroup(p)),
  );
  const recentSet = new Set(recentIds ?? []);

  const tSpawns = presets.filter((p) => getPresetSpawnSide(p) === 'T');
  const ctSpawns = presets.filter((p) => getPresetSpawnSide(p) === 'CT');
  const arenaPresets = presets.filter((p) => !isSpawnCamPreset(p));

  const tPlayers = players.filter((p) => p.teamSide === 'T');
  const ctPlayers = players.filter((p) => p.teamSide === 'CT');

  // Decide desired beat for this freezetime cycle step:
  // Alternate opening beat by round so every round opens differently (T cluster -> CT cluster -> Map Arena)
  const openingOrder: Array<'T_SPAWN' | 'CT_SPAWN' | 'ARENA'> =
    Math.abs(roundNumber) % 3 === 0
      ? ['T_SPAWN', 'CT_SPAWN', 'ARENA']
      : Math.abs(roundNumber) % 3 === 1
      ? ['CT_SPAWN', 'T_SPAWN', 'ARENA']
      : ['ARENA', 'T_SPAWN', 'CT_SPAWN'];

  const desiredBeat =
    stepIndex < openingOrder.length
      ? openingOrder[stepIndex]
      : stepIndex % 2 === 1
      ? 'ARENA'
      : 'ANY';

  const pickBestFromPool = (
    pool: ReadonlyArray<FreezetimeCamPreset>,
    focusPlayers: ReadonlyArray<SpatialPlayerPoint>,
  ): { preset: FreezetimeCamPreset; framedCount: number } | null => {
    const freshCalloutPool = pool.filter(
      (p) => !usedSet.has(p.id) && !usedCallouts.has(getCamPresetCalloutGroup(p)),
    );
    const fallbackPool = freshCalloutPool.length > 0 ? freshCalloutPool : pool.filter((p) => !usedSet.has(p.id));
    const finalPool = fallbackPool.length > 0 ? fallbackPool : pool;
    if (finalPool.length === 0) return null;

    let chosen: FreezetimeCamPreset = finalPool[Math.abs(roundNumber + stepIndex) % finalPool.length];
    let bestScore = -Infinity;
    let bestFramed = 0;

    for (let i = 0; i < finalPool.length; i += 1) {
      const p = finalPool[i];
      const spatial = focusPlayers.length > 0 ? scoreCamPresetForPlayers(p, focusPlayers) : { score: 0, framedCount: 0 };
      const recentPenalty = recentSet.has(p.id) ? -28 : 0;
      // Rotate tie-breaker cleanly across rounds/steps so multiple angles (#1/#2/#3/#4) get spotlighted
      const rotationBias = ((i + Math.abs(roundNumber) + stepIndex * 3) % finalPool.length) * 0.5;
      const total = spatial.score + recentPenalty + rotationBias;
      if (total > bestScore) {
        bestScore = total;
        chosen = p;
        bestFramed = spatial.framedCount;
      }
    }

    return { preset: chosen, framedCount: bestFramed };
  };

  if (desiredBeat === 'T_SPAWN' && tSpawns.length > 0) {
    const picked = pickBestFromPool(tSpawns, tPlayers);
    if (picked) {
      return {
        preset: picked.preset,
        reason:
          picked.framedCount >= 2
            ? `${picked.preset.label} (${picked.framedCount} T framed)`
            : picked.preset.label,
      };
    }
  }

  if (desiredBeat === 'CT_SPAWN') {
    if (ctSpawns.length > 0) {
      const picked = pickBestFromPool(ctSpawns, ctPlayers);
      if (picked) {
        return {
          preset: picked.preset,
          reason:
            picked.framedCount >= 2
              ? `${picked.preset.label} (${picked.framedCount} CT framed)`
              : picked.preset.label,
        };
      }
    } else if (arenaPresets.length > 0) {
      // Maps without a dedicated CT Spawn preset (e.g. Overpass, Cobble) cut to a CT-side arena angle
      const picked = pickBestFromPool(arenaPresets, ctPlayers);
      if (picked) {
        return {
          preset: picked.preset,
          reason: picked.preset.label,
        };
      }
    }
  }

  if (desiredBeat === 'ARENA' && arenaPresets.length > 0) {
    const picked = pickBestFromPool(arenaPresets, players);
    if (picked) {
      return {
        preset: picked.preset,
        reason: picked.preset.label,
      };
    }
  }

  const fallback = pickBestFromPool(presets, players);
  return fallback ? { preset: fallback.preset, reason: fallback.preset.label } : null;
}

/**
 * Computes minimum 3D distance from point P to segment AB.
 * Used to detect whether an active smoke cloud blocks the sightline between two players.
 */
function pointToSegmentDistance3d(p: WorldVec3, a: WorldVec3, b: WorldVec3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  if (abLenSq < 1e-6) {
    return Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
  }
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / abLenSq),
  );
  const cx = a.x + t * abx;
  const cy = a.y + t * aby;
  const cz = a.z + t * abz;
  return Math.hypot(p.x - cx, p.y - cy, p.z - cz);
}

export function isSightlineOccludedBySmoke(
  a?: WorldVec3 | null,
  b?: WorldVec3 | null,
  grenades?: LiveGrenadeState[],
): boolean {
  if (!a || !b || !grenades || grenades.length === 0) return false;
  for (const nade of grenades) {
    if (nade.type !== 'smoke' || !nade.position) continue;
    // Active bloomed smokes have effectTimeSec > 0 (or undefined on static mocks)
    if (typeof nade.effectTimeSec === 'number' && nade.effectTimeSec <= 0) continue;
    const smokeCenter: WorldVec3 = {
      x: nade.position.x,
      y: nade.position.y,
      z: nade.position.z + 55,
    };
    const eyeA: WorldVec3 = { x: a.x, y: a.y, z: a.z + 60 };
    const eyeB: WorldVec3 = { x: b.x, y: b.y, z: b.z + 60 };
    if (pointToSegmentDistance3d(smokeCenter, eyeA, eyeB) <= SMOKE_RADIUS_UNITS) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true when an active smoke along the sightline is in its final dissipating window (<= 2.4s)
 * and no fresh full-duration smoke blocks the same line, allowing the observer to frame smoke-fade timing plays.
 */
function isSmokeFadingBetween(
  a?: WorldVec3 | null,
  b?: WorldVec3 | null,
  grenades?: LiveGrenadeState[],
): boolean {
  if (!a || !b || !grenades || grenades.length === 0) return false;
  let hasFadingSmoke = false;
  const eyeA: WorldVec3 = { x: a.x, y: a.y, z: a.z + 60 };
  const eyeB: WorldVec3 = { x: b.x, y: b.y, z: b.z + 60 };
  for (const nade of grenades) {
    if (nade.type !== 'smoke' || !nade.position) continue;
    if (typeof nade.effectTimeSec === 'number' && nade.effectTimeSec <= 0) continue;
    const smokeCenter: WorldVec3 = {
      x: nade.position.x,
      y: nade.position.y,
      z: nade.position.z + 55,
    };
    if (pointToSegmentDistance3d(smokeCenter, eyeA, eyeB) <= SMOKE_RADIUS_UNITS) {
      if (typeof nade.effectTimeSec === 'number' && nade.effectTimeSec > 0 && nade.effectTimeSec <= 2.4) {
        hasFadingSmoke = true;
      } else {
        return false;
      }
    }
  }
  return hasFadingSmoke;
}

/**
 * Projects a moving enemy along their 3D velocity vector (0.25s..1.15s) to predict whether
 * they are about to step into an observer's scoped/pre-aimed sightline ray before bullets fly.
 */
function computePredictedSightlineIntercept(
  observerPos: WorldVec3 | undefined | null,
  observerForward: WorldVec3 | undefined | null,
  enemyPos: WorldVec3 | undefined | null,
  enemyVel: WorldVec3 | undefined | null,
  grenades: LiveGrenadeState[],
  enableSmokeOcclusion: boolean,
): { ttcSec: number; futureDist: number; futureDot: number } | null {
  if (!observerPos || !observerForward || !enemyPos || !enemyVel) return null;
  const enemyHorizSpeed = Math.hypot(enemyVel.x, enemyVel.y);
  if (enemyHorizSpeed < 75) return null;
  if (Math.abs(observerPos.z - enemyPos.z) > VERTICAL_FLOOR_SEPARATION_UNITS) return null;

  const currentDist = distance3d(observerPos, enemyPos);
  if (currentDist === null || currentDist > 2400 || currentDist < 120) return null;
  const currentDot = computeAimDot(observerPos, observerForward, enemyPos) ?? -1;

  for (const t of [0.25, 0.55, 0.85, 1.15]) {
    const futurePos: WorldVec3 = {
      x: enemyPos.x + enemyVel.x * t,
      y: enemyPos.y + enemyVel.y * t,
      z: enemyPos.z + enemyVel.z * t,
    };
    const futureDist = distance3d(observerPos, futurePos);
    if (futureDist === null || futureDist > 2350) continue;
    const futureDot = computeAimDot(observerPos, observerForward, futurePos);
    if (futureDot === null || futureDot < 0.94) continue;
    const perpDist = futureDist * Math.sqrt(Math.max(0, 1 - futureDot * futureDot));
    const convergingIntoRay = futureDot >= 0.965 || (futureDot >= 0.94 && perpDist <= 115);
    const movingCloserToRay = futureDot > currentDot + 0.015 || currentDot >= 0.92;
    if (!convergingIntoRay || !movingCloserToRay) continue;
    if (
      enableSmokeOcclusion &&
      futureDist > 320 &&
      isSightlineOccludedBySmoke(observerPos, futurePos, grenades) &&
      !isSmokeFadingBetween(observerPos, futurePos, grenades)
    ) {
      continue;
    }
    return { ttcSec: t, futureDist, futureDot };
  }
  return null;
}

/**
 * Computes cosine of the angle between two teammates' sightlines onto the same target.
 * Values <= 0.88 indicate >= 28 deg angular separation (a genuine crossfire pinch).
 */
function computeCrossfireAngleCos(
  playerPos: WorldVec3,
  matePos: WorldVec3,
  targetPos: WorldVec3,
): number | null {
  const ax = targetPos.x - playerPos.x;
  const ay = targetPos.y - playerPos.y;
  const aLen = Math.hypot(ax, ay);
  const bx = targetPos.x - matePos.x;
  const by = targetPos.y - matePos.y;
  const bLen = Math.hypot(bx, by);
  if (aLen < 1 || bLen < 1) return null;
  return (ax * bx + ay * by) / (aLen * bLen);
}

function isSniperWeapon(weaponName: string): boolean {
  const w = weaponName.toLowerCase();
  return w.includes('awp') || w.includes('ssg08') || w.includes('scar20') || w.includes('g3sg1');
}

function isRifleWeapon(weaponName: string): boolean {
  const w = weaponName.toLowerCase();
  return (
    w.includes('ak47') ||
    w.includes('m4a1') ||
    w.includes('aug') ||
    w.includes('sg556') ||
    w.includes('famas') ||
    w.includes('galil')
  );
}

export function isTacticalUtilityWeapon(weaponName: string): boolean {
  const w = weaponName.toLowerCase();
  if (!w) return false;
  return (
    w.includes('smokegrenade') ||
    w === 'smoke' ||
    w.includes('flashbang') ||
    w === 'flash' ||
    w.includes('hegrenade') ||
    w === 'he' ||
    w.includes('molotov') ||
    w.includes('incgrenade')
  );
}

function isNonCombatTool(weaponName: string): boolean {
  const w = weaponName.toLowerCase();
  if (!w) return false;
  return (
    w.includes('knife') ||
    w.includes('bayonet') ||
    w.includes('c4') ||
    w.includes('decoy') ||
    isTacticalUtilityWeapon(w)
  );
}

function computeClosingSpeed(
  pos?: WorldVec3 | null,
  velocity?: WorldVec3 | null,
  targetPos?: WorldVec3 | null,
): number | null {
  if (!pos || !velocity || !targetPos) return null;
  const dx = targetPos.x - pos.x;
  const dy = targetPos.y - pos.y;
  const dz = targetPos.z - pos.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 1) return null;
  return (velocity.x * dx + velocity.y * dy + velocity.z * dz) / dist;
}

function isFlashOrSmokeWeapon(weaponName: string): boolean {
  const w = weaponName.toLowerCase();
  return w.includes('flashbang') || w === 'flash' || w.includes('smokegrenade') || w === 'smoke';
}

function hasTravelingOwnedGrenade(
  player: Pick<LivePlayerState, 'steamId64' | 'isAlive'>,
  grenades: LiveGrenadeState[],
): boolean {
  if (!player.isAlive || grenades.length === 0) return false;
  return grenades.some((g) => {
    if (g.ownerSteamId64 !== player.steamId64) return false;
    if (
      g.type !== 'smoke' &&
      g.type !== 'flash' &&
      g.type !== 'inferno' &&
      g.type !== 'firebomb' &&
      g.type !== 'he'
    ) {
      return false;
    }
    const speed = g.velocity
      ? Math.hypot(g.velocity.x, g.velocity.y, g.velocity.z)
      : 0;
    return speed > 30;
  });
}

function getNearestBombsiteDistance(
  mapName: string,
  pos?: WorldVec3 | null,
): { site: 'A' | 'B'; dist: number; sitePos: WorldVec3 } | null {
  if (!pos) return null;
  const sites = MAP_BOMBSITE_COORDS[normalizeRadarMapName(mapName)];
  if (!sites) return null;
  const distA = distance3d(pos, sites.A);
  const distB = distance3d(pos, sites.B);
  if (distA === null && distB === null) return null;
  if (distB === null || (distA !== null && distA <= distB)) {
    return { site: 'A', dist: distA!, sitePos: sites.A };
  }
  return { site: 'B', dist: distB, sitePos: sites.B };
}

function computeExponentialProximityPoints(dist: number, dz: number): number {
  if (!Number.isFinite(dist) || dist > PROXIMITY_ENGAGEMENT_MAX_DIST) return 0;
  const ratio = Math.max(0, Math.min(1, dist / PROXIMITY_ENGAGEMENT_MAX_DIST));
  const expDenom = 1 - Math.exp(-2.0);
  const expFactor = (Math.exp(-2.0 * ratio) - Math.exp(-2.0)) / expDenom;
  const rawPts = 4 + 38 * expFactor;
  return dz > VERTICAL_FLOOR_SEPARATION_UNITS ? rawPts * ELEVATION_PENALTY_FACTOR : rawPts;
}

function computeFreezetimeLoadoutRank(player: LivePlayerState): {
  tierScore: number;
  tierLabel: string;
} {
  const owned = [
    player.activeWeapon || '',
    ...(Array.isArray(player.weapons) ? player.weapons : []),
  ];
  if (owned.some((w) => isSniperWeapon(w))) {
    return { tierScore: 40, tierLabel: 'AWP Loadout' };
  }
  if (owned.some((w) => isRifleWeapon(w))) {
    return { tierScore: 24, tierLabel: 'Rifle Loadout' };
  }
  const hasAnyGun = owned.some((w) => w && !isNonCombatTool(w));
  if (hasAnyGun) {
    return {
      tierScore: 10 + Math.min(6, Math.round((player.equipValue ?? 0) / 1000)),
      tierLabel: 'Pistol / Eco',
    };
  }
  return { tierScore: 2, tierLabel: 'Base Loadout' };
}

/**
 * Updates per-player temporal snapshots (firing, damage dealt/taken, kills, 3D velocity, site-execute utility handoffs)
 * across ticks so Smart Observer can detect live firefights, peeks, and killers.
 */
export function updateTemporalPlayerSnapshots(
  live: LiveGsiTelemetry,
  prevSnapshots: Record<string, PlayerTickSnapshot>,
  nowMs: number,
  resetForNewRound: boolean,
): Record<string, PlayerTickSnapshot> {
  const next: Record<string, PlayerTickSnapshot> = {};
  const grenades = live.grenades ?? [];

  for (const player of live.players) {
    const prev = resetForNewRound ? undefined : prevSnapshots[player.steamId64];
    const currWeapon = (player.activeWeapon || '').toLowerCase();
    const currAmmo = typeof player.ammoClip === 'number' ? player.ammoClip : 0;
    const currDmg = typeof player.roundDamage === 'number' ? player.roundDamage : 0;
    const currKills = typeof player.roundKills === 'number' ? player.roundKills : 0;
    const currUtilCount = (player.utility ?? []).filter((u) => u !== 'decoy').length;

    let lastFiredAtMs = prev?.lastFiredAtMs ?? 0;
    let lastDamageDealtAtMs = prev?.lastDamageDealtAtMs ?? 0;
    let lastDamageTakenAtMs = prev?.lastDamageTakenAtMs ?? 0;
    let lastKillAtMs = prev?.lastKillAtMs ?? 0;
    let lastUtilThrowAtMs = prev?.lastUtilThrowAtMs ?? 0;
    let lastSiteExecuteThrowAtMs = prev?.lastSiteExecuteThrowAtMs ?? 0;
    let lastSiteExecuteThrowPos = prev?.lastSiteExecuteThrowPos;
    let velocity: WorldVec3 | undefined = prev?.velocity;

    const nearestSite = getNearestBombsiteDistance(live.map.name, player.position);
    const wasHoldingSiteExecuteUtil = Boolean(
      live.round.phase === 'live' &&
        player.isAlive &&
        isFlashOrSmokeWeapon(currWeapon) &&
        nearestSite &&
        nearestSite.dist <= SITE_EXECUTE_BOMBSITE_RADIUS,
    );
    const siteExecuteUtilPos = wasHoldingSiteExecuteUtil
      ? player.position
        ? { ...player.position }
        : prev?.siteExecuteUtilPos
      : undefined;

    // Detect fresh airborne / just-thrown tactical grenade owned by this player
    const hasFreshOwnedProjectile =
      player.isAlive &&
      grenades.some((g) => {
        if (g.ownerSteamId64 !== player.steamId64 || g.type === 'decoy') return false;
        const speed = g.velocity
          ? Math.hypot(g.velocity.x, g.velocity.y, g.velocity.z)
          : 0;
        const freshLifetime =
          typeof g.lifetimeSec === 'number' && g.lifetimeSec > 0 && g.lifetimeSec <= 2.0;
        return speed > 40 || freshLifetime;
      });

    if (hasFreshOwnedProjectile) {
      lastUtilThrowAtMs = nowMs;
    }

    if (prev) {
      // Weapon fired: same firearm, ammo clip decreased
      if (
        player.isAlive &&
        currWeapon &&
        currWeapon === prev.activeWeapon &&
        !isNonCombatTool(currWeapon) &&
        currAmmo < prev.ammoClip &&
        prev.ammoClip - currAmmo <= 12
      ) {
        lastFiredAtMs = nowMs;
      }

      // Utility thrown: tactical grenade count dropped while alive in live round
      const utilDropped =
        player.isAlive &&
        live.round.phase === 'live' &&
        currUtilCount < prev.utilityCount;
      if (utilDropped) {
        lastUtilThrowAtMs = nowMs;
      }

      // Site execute handoff: player holding flash/smoke within 1500u of bombsite just released it
      const airborneFlashOrSmoke = grenades.some(
        (g) =>
          g.ownerSteamId64 === player.steamId64 &&
          (g.type === 'flash' || g.type === 'smoke') &&
          ((g.velocity ? Math.hypot(g.velocity.x, g.velocity.y, g.velocity.z) : 0) > 30 ||
            (typeof g.lifetimeSec === 'number' && g.lifetimeSec > 0 && g.lifetimeSec <= 1.2)),
      );
      if (
        player.isAlive &&
        live.round.phase === 'live' &&
        prev.wasHoldingSiteExecuteUtil &&
        (utilDropped || (!isFlashOrSmokeWeapon(currWeapon) && airborneFlashOrSmoke))
      ) {
        lastSiteExecuteThrowAtMs = nowMs;
        lastSiteExecuteThrowPos =
          prev.siteExecuteUtilPos ?? (player.position ? { ...player.position } : undefined);
      }

      // Dealt damage this tick
      if (currDmg > prev.roundDamage) {
        lastDamageDealtAtMs = nowMs;
      }

      // Took damage this tick
      if (player.hp < prev.hp) {
        lastDamageTakenAtMs = nowMs;
      }

      // Scored a frag this tick
      if (currKills > prev.roundKills) {
        lastKillAtMs = nowMs;
      }

      // Estimate 3D velocity vector (units/sec) if position moved over a reasonable interval
      const dtSec = (nowMs - prev.sampledAtMs) / 1000;
      if (player.position && prev.position && dtSec >= 0.05 && dtSec <= 2.5) {
        const vx = (player.position.x - prev.position.x) / dtSec;
        const vy = (player.position.y - prev.position.y) / dtSec;
        const vz = (player.position.z - prev.position.z) / dtSec;
        const speed = Math.hypot(vx, vy, vz);
        // Ignore teleports / spawn resets (> 700 u/s)
        if (speed <= 700) {
          velocity = { x: vx, y: vy, z: vz };
        }
      }
    }

    next[player.steamId64] = {
      hp: player.hp,
      ammoClip: currAmmo,
      activeWeapon: currWeapon,
      roundDamage: currDmg,
      roundKills: currKills,
      utilityCount: currUtilCount,
      position: player.position ? { ...player.position } : undefined,
      sampledAtMs: nowMs,
      lastFiredAtMs,
      lastDamageDealtAtMs,
      lastDamageTakenAtMs,
      lastKillAtMs,
      lastUtilThrowAtMs,
      wasHoldingSiteExecuteUtil,
      siteExecuteUtilPos,
      lastSiteExecuteThrowAtMs,
      lastSiteExecuteThrowPos,
      velocity,
    };
  }

  return next;
}

export interface ScoreOptions {
  nowMs?: number;
  snapshots?: Record<string, PlayerTickSnapshot>;
  killerFollowSteamId64?: string | null;
  deathPos?: WorldVec3 | null;
  recentDeaths?: RecentDeathRecord[];
  clutchJustStarted?: boolean;
  roundElapsedSec?: number | null;
  observedInOneVsOne?: boolean;
}

export function scoreSmartObserverCandidates(
  live: LiveGsiTelemetry,
  config: SmartObserverConfig,
  options?: ScoreOptions,
): SmartObserverCandidate[] {
  const alivePlayers = live.players.filter((p) => isValidObserverCandidate(p));
  if (alivePlayers.length === 0) return [];

  const nowMs = options?.nowMs ?? live.updatedAt ?? Date.now();
  const snapshots = options?.snapshots ?? {};
  const excludedSet = new Set(config.excludedSteamIds ?? []);
  const grenades = live.grenades ?? [];

  const aliveCt = alivePlayers.filter((p) => p.teamSide === 'CT');
  const aliveT = alivePlayers.filter((p) => p.teamSide === 'T');
  const bombState = live.round.bombState ?? null;
  const bombPlayer = live.round.bombPlayer ?? null;
  const bombPosition = live.round.bombPosition ?? null;

  // Precompute Site Execute entry fragger handoff targets (when flash/smoke leaves thrower's hand within 1500u of site)
  const siteExecuteHandoffTargetByTeam: Partial<Record<TeamSide, string>> = {};
  const siteExecuteThrowerIds = new Set<string>();
  if (config.prioritizeUtilityThrows && live.round.phase === 'live') {
    for (const side of ['CT', 'T'] as const) {
      const sidePlayers = side === 'CT' ? aliveCt : aliveT;
      const recentThrower = sidePlayers.find((p) => {
        const s = snapshots[p.steamId64];
        return Boolean(
          s &&
            (s.lastSiteExecuteThrowAtMs ?? 0) > 0 &&
            nowMs - (s.lastSiteExecuteThrowAtMs ?? 0) <= SITE_EXECUTE_HANDOFF_WINDOW_MS,
        );
      });
      if (!recentThrower) continue;
      const throwSnap = snapshots[recentThrower.steamId64];
      const throwOrigin = throwSnap?.lastSiteExecuteThrowPos ?? recentThrower.position;
      let bestEntry: { steamId64: string; rank: number } | null = null;
      for (const mate of sidePlayers) {
        if (excludedSet.has(mate.steamId64) && config.pinnedSteamId64 !== mate.steamId64) continue;
        if (isNonCombatTool(mate.activeWeapon || '')) continue;
        const mateSnap = snapshots[mate.steamId64];
        const horizSpeed = mateSnap?.velocity
          ? Math.hypot(mateSnap.velocity.x, mateSnap.velocity.y)
          : 0;
        if (horizSpeed < 120) continue;
        const distFromThrower =
          throwOrigin && mate.position ? distance3d(mate.position, throwOrigin) ?? 9999 : 0;
        if (distFromThrower > 1400) continue;
        const entryRank = horizSpeed - distFromThrower * 0.12 + (mate.steamId64 !== recentThrower.steamId64 ? 40 : 0);
        if (!bestEntry || entryRank > bestEntry.rank) {
          bestEntry = { steamId64: mate.steamId64, rank: entryRank };
        }
      }
      if (bestEntry) {
        siteExecuteHandoffTargetByTeam[side] = bestEntry.steamId64;
        if (bestEntry.steamId64 !== recentThrower.steamId64) {
          siteExecuteThrowerIds.add(recentThrower.steamId64);
        }
      }
    }
  }

  const scored: SmartObserverCandidate[] = alivePlayers.map((player) => {
    const enemies = player.teamSide === 'CT' ? aliveT : aliveCt;
    const teammates = player.teamSide === 'CT' ? aliveCt : aliveT;
    const snap = snapshots[player.steamId64];

    let score = 10;
    const breakdown: ScoreBreakdownItem[] = [];
    const tags: SmartObserverTag[] = [];
    const reasons: string[] = [];
    let isEmergencyTarget = false;
    let isInCombat = false;
    let isSmokeOccluded = false;
    let isStarMomentum = false;
    let hasCrossfireTradeSnap = false;
    let hasAnticipatoryTrigger = false;

    const addScore = (delta: number, label: string) => {
      if (delta === 0) return;
      score += delta;
      breakdown.push({ label, delta: Math.round(delta) });
    };

    const isPinned = config.pinnedSteamId64 === player.steamId64;
    const isExcluded = !isPinned && excludedSet.has(player.steamId64);

    if (isPinned) {
      addScore(200, 'Pinned POV');
      tags.push('PINNED');
      reasons.push('Pinned by Operator');
    }

    // Freezetime Phase Modifier: Zero out combat weights; rank strictly by loadout value (AWP > Rifle) and match_stats.kills
    if (live.round.phase === 'freezetime') {
      const loadoutRank = computeFreezetimeLoadoutRank(player);
      addScore(loadoutRank.tierScore, loadoutRank.tierLabel);
      if (loadoutRank.tierScore >= 40) tags.push('AWP');
      const totalMatchKills = Math.max(0, player.kills ?? 0);
      if (totalMatchKills > 0) {
        addScore(Math.min(30, totalMatchKills * 2), `Match Kills (${totalMatchKills})`);
      }
      if (player.hasBomb) {
        addScore(2, 'C4 Carrier');
        tags.push('BOMB');
      }
      if (config.focusBias === 'CT' && player.teamSide === 'CT') {
        addScore(22, 'CT Side Focus');
      } else if (config.focusBias === 'T' && player.teamSide === 'T') {
        addScore(22, 'T Side Focus');
      }
      if (isExcluded) {
        score = 0;
        breakdown.push({ label: 'Muted by Operator', delta: -100 });
      }
      const isCurrentlyObserved = live.focusedSteamId64 === player.steamId64;
      return {
        steamId64: player.steamId64,
        name: player.name,
        teamSide: player.teamSide,
        hp: player.hp,
        activeWeapon: player.activeWeapon || '',
        specSlot: resolveSpecPlayerSlot(player),
        score: Math.max(0, Math.round(score)),
        scoreBreakdown: breakdown.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 5),
        tags: Array.from(new Set(tags)).slice(0, 4),
        nearestEnemyDist: null,
        nearestEnemyName: null,
        aimDot: null,
        closingSpeedUps: null,
        isCurrentlyObserved,
        isEmergencyTarget: false,
        isInCombat: false,
        isSmokeOccluded: false,
        isPinned,
        isExcluded,
        reasonSummary: isPinned ? 'Pinned by Operator' : loadoutRank.tierLabel,
      };
    }

    // 1. Active bomb defuse / plant (highest broadcast priority)
    if (config.prioritizeBombActions) {
      const matchesBombPlayer =
        Boolean(bombPlayer) &&
        (bombPlayer === player.steamId64 || bombPlayer === player.name);

      if (bombState === 'defusing' && matchesBombPlayer) {
        const tightDefuseWire =
          typeof live.round.bombRemainingSec === 'number' &&
          Number.isFinite(live.round.bombRemainingSec) &&
          live.round.bombRemainingSec <= (player.hasDefuseKit ? 6.5 : 11.5);
        addScore(tightDefuseWire ? 136 : 118, tightDefuseWire ? 'Defusing C4 (Wire)' : 'Defusing C4');
        isEmergencyTarget = true;
        tags.push('DEFUSING');
        tags.push('BOMB');
        reasons.push(tightDefuseWire ? 'Defusing on Wire' : 'Defusing C4');
      } else if (bombState === 'planting' && matchesBombPlayer) {
        addScore(128, 'Planting C4');
        isEmergencyTarget = true;
        tags.push('PLANTING');
        tags.push('BOMB');
        reasons.push('Planting C4');
      } else if (player.hasBomb && bombState !== 'planted' && live.round.phase === 'live') {
        const carrierSpeed = snap?.velocity
          ? Math.hypot(snap.velocity.x, snap.velocity.y)
          : 0;
        const carrierAggressive =
          carrierSpeed >= 130 ||
          enemies.some((en) => {
            const d = distance3d(player.position, en.position);
            return d !== null && d <= 850;
          });
        addScore(carrierAggressive ? 20 : 12, carrierAggressive ? 'C4 Carrier Execute' : 'C4 Carrier');
        tags.push('BOMB');
        reasons.push(carrierAggressive ? 'C4 Execute' : 'C4 Carrier');
      }
    }

    // 2. Temporal Combat Signals (Live firing, damage exchange, fresh kill momentum)
    if (snap) {
      const sinceFiredMs = snap.lastFiredAtMs > 0 ? nowMs - snap.lastFiredAtMs : Infinity;
      const sinceDmgDealtMs =
        snap.lastDamageDealtAtMs > 0 ? nowMs - snap.lastDamageDealtAtMs : Infinity;
      const sinceDmgTakenMs =
        snap.lastDamageTakenAtMs > 0 ? nowMs - snap.lastDamageTakenAtMs : Infinity;
      const sinceKillMs = snap.lastKillAtMs > 0 ? nowMs - snap.lastKillAtMs : Infinity;

      if (sinceFiredMs <= FIREFIGHT_WINDOW_MS) {
        const decay = 1 - sinceFiredMs / FIREFIGHT_WINDOW_MS;
        const pts = Math.round(16 + decay * 20);
        addScore(pts, 'Firing Weapon');
        tags.push('FIRING');
        reasons.push('Active Firefight');
        if (sinceFiredMs <= COMBAT_LOCK_WINDOW_MS) isInCombat = true;
      }

      const minCombatMs = Math.min(sinceDmgDealtMs, sinceDmgTakenMs);
      if (minCombatMs <= DAMAGE_COMBAT_WINDOW_MS) {
        const decay = 1 - minCombatMs / DAMAGE_COMBAT_WINDOW_MS;
        const pts = Math.round(15 + decay * 20);
        addScore(pts, sinceDmgDealtMs <= sinceDmgTakenMs ? 'Dealt Damage' : 'Taking Fire');
        tags.push('IN COMBAT');
        reasons.push(sinceDmgDealtMs <= sinceDmgTakenMs ? 'Landing Hits' : 'Under Fire');
        if (minCombatMs <= COMBAT_LOCK_WINDOW_MS) isInCombat = true;
      }

      if (sinceKillMs <= KILL_MOMENTUM_WINDOW_MS) {
        const isAlreadyObserved = live.focusedSteamId64 === player.steamId64;
        const hasFollowupThreat = enemies.some((en) => {
          const d = distance3d(player.position, en.position);
          return d !== null && d <= 850;
        });
        // Anti-Post-Kill Chasing: only award full frag momentum if already on POV or another duel is imminent
        if (isAlreadyObserved || isInCombat || hasFollowupThreat) {
          const decay = 1 - sinceKillMs / KILL_MOMENTUM_WINDOW_MS;
          const pts = Math.round(14 + decay * 18);
          addScore(pts, 'Fresh Frag Momentum');
          tags.push('HOT HAND');
          reasons.push('Fresh Frag');
        }
      }
    }

    // 3. Killer / Trade Follow-up when observed POV died + general 4.5s Trade Window
    if (config.enableKillerFollow) {
      if (options?.killerFollowSteamId64 && options.killerFollowSteamId64 === player.steamId64) {
        addScore(28, 'Killer Follow');
        reasons.push('Follow Killer');
      } else if (options?.deathPos && player.position) {
        const distToDeath = distance3d(player.position, options.deathPos);
        if (distToDeath !== null && distToDeath <= 520) {
          addScore(16, 'Trade Ready');
          reasons.push('Trade Position');
        }
      }

      const activeDeaths = options?.recentDeaths ?? [];
      if (activeDeaths.length > 0 && player.position) {
        const tradeMatch = activeDeaths.find((death) => {
          if (death.victimTeamSide !== player.teamSide || !death.position) return false;
          const deathAgeMs = Math.max(0, nowMs - death.timestampMs);
          const distDeath = distance3d(player.position, death.position);
          const killer = death.killerSteamId64
            ? enemies.find((e) => e.steamId64 === death.killerSteamId64)
            : null;
          const distKiller = killer?.position ? distance3d(player.position, killer.position) : null;
          const inStandardRange = distDeath !== null && distDeath <= 950;
          const inHotCrossMapTradeRange =
            deathAgeMs <= 2600 &&
            ((distDeath !== null && distDeath <= 1150) || (distKiller !== null && distKiller <= 1350));
          if (!inStandardRange && !inHotCrossMapTradeRange) return false;
          const aimPos = killer?.position ?? death.position;
          if (
            config.enableSmokeOcclusion &&
            isSightlineOccludedBySmoke(player.position, aimPos, grenades) &&
            !isSmokeFadingBetween(player.position, aimPos, grenades)
          ) {
            return false;
          }
          const dot = computeAimDot(player.position, player.forward, aimPos);
          return dot !== null && dot >= 0.72;
        });
        if (tradeMatch) {
          addScore(40, 'Trade Window (4.5s)');
          tags.push('TRADE');
          tags.push('CROSSFIRE');
          reasons.push('Crossfire Trade Ready');
          hasCrossfireTradeSnap = true;
        }
      }
    }

    // 4. Spatial Proximity & Elevation Filtering (Exponential <=1400u, 0.15x penalty for dz > 150u, planted C4 re-centering)
    let nearestEnemyDist: number | null = null;
    let nearestEnemyName: string | null = null;
    let bestAimDot: number | null = null;
    let bestAimEnemy: LivePlayerState | null = null;
    let bestAimDist: number | null = null;
    let nearestEnemy: LivePlayerState | null = null;
    let nearestIsDifferentFloor = false;
    let bestEnemyProximityPts = 0;

    for (const enemy of enemies) {
      const dist = distance3d(player.position, enemy.position);
      if (dist !== null) {
        const dz =
          player.position && enemy.position ? Math.abs(player.position.z - enemy.position.z) : 0;
        const differentFloor = dz > VERTICAL_FLOOR_SEPARATION_UNITS;
        const pairProxPts = computeExponentialProximityPoints(dist, dz);
        if (pairProxPts > bestEnemyProximityPts) {
          bestEnemyProximityPts = pairProxPts;
        }
        // Weight different-floor enemies farther so same-floor duels win on Nuke/Vertigo
        const effectiveDist = differentFloor ? dist + 550 : dist;

        if (nearestEnemyDist === null || effectiveDist < (nearestIsDifferentFloor ? nearestEnemyDist + 550 : nearestEnemyDist)) {
          nearestEnemyDist = dist;
          nearestEnemyName = enemy.name;
          nearestEnemy = enemy;
          nearestIsDifferentFloor = differentFloor;
        }

        if (dist <= 1850 && !differentFloor) {
          const dot = computeAimDot(player.position, player.forward, enemy.position);
          if (dot !== null && (bestAimDot === null || dot > bestAimDot)) {
            bestAimDot = dot;
            bestAimEnemy = enemy;
            bestAimDist = dist;
          }
        }
      }
    }

    const isPostPlantCentered =
      (bombState === 'planted' || bombState === 'defusing') && bombPosition !== null;

    if (isPostPlantCentered && player.position) {
      const distToBomb = distance3d(player.position, bombPosition);
      if (distToBomb !== null) {
        const bombDz = Math.abs(player.position.z - bombPosition.z);
        const bombProxPts = computeExponentialProximityPoints(distToBomb, bombDz);
        const urgencyMultiplier = live.round.phaseEndsInSec <= 15 ? 1.25 : 1.0;
        const centeredPts = Math.round(bombProxPts * urgencyMultiplier);
        if (centeredPts > 0) {
          addScore(
            centeredPts,
            bombDz > VERTICAL_FLOOR_SEPARATION_UNITS
              ? 'C4 Elevation Filtered (0.15x)'
              : player.teamSide === 'CT'
              ? 'C4 Retake Proximity'
              : 'C4 Post-Plant Hold',
          );
        }
        if (!nearestIsDifferentFloor && nearestEnemyDist !== null && nearestEnemyDist <= 600) {
          tags.push('DUEL');
          reasons.push('Close Duel');
        } else if (player.teamSide === 'CT' && distToBomb <= 950 && bombDz <= VERTICAL_FLOOR_SEPARATION_UNITS) {
          tags.push('RETAKE');
          reasons.push('Site Retake');
        }
      }
    } else if (nearestEnemyDist !== null) {
      const roundedProx = Math.round(bestEnemyProximityPts);
      if (nearestIsDifferentFloor) {
        if (roundedProx > 0) {
          addScore(roundedProx, 'Adjacent Floor (0.15x)');
        }
      } else if (nearestEnemyDist <= 600) {
        addScore(Math.max(12, roundedProx), 'Close Duel');
        tags.push('DUEL');
        reasons.push('Close Duel');
      } else if (nearestEnemyDist <= PROXIMITY_ENGAGEMENT_MAX_DIST) {
        if (roundedProx > 0) {
          addScore(roundedProx, 'Engagement Range');
        }
        if (nearestEnemyDist <= 950) {
          tags.push('DUEL');
          reasons.push('Engagement Range');
        }
      } else if (nearestEnemyDist <= 1650) {
        addScore(4, 'Mid Range Contact');
      }
    }

    // Smoke line-of-sight occlusion & dissipating smoke-fade timing check
    const aimTarget = bestAimEnemy ?? nearestEnemy;
    const aimDist = bestAimDist ?? nearestEnemyDist;
    const isSmokeFadingOnSightline = Boolean(
      config.enableSmokeOcclusion &&
        aimTarget &&
        aimDist !== null &&
        aimDist > 320 &&
        aimDist <= 1550 &&
        isSmokeFadingBetween(player.position, aimTarget.position, grenades),
    );
    if (
      config.enableSmokeOcclusion &&
      aimTarget &&
      aimDist !== null &&
      aimDist > 320 &&
      !isSmokeFadingOnSightline &&
      isSightlineOccludedBySmoke(player.position, aimTarget.position, grenades)
    ) {
      isSmokeOccluded = true;
    }

    if (bestAimDot !== null && aimDist !== null && aimDist <= 1750) {
      if (isSmokeOccluded) {
        addScore(-12, 'Smoke Blocked');
        tags.push('SMOKED');
      } else {
        if (isSmokeFadingOnSightline && bestAimDot >= 0.84 && !isNonCombatTool(player.activeWeapon || '')) {
          addScore(16, 'Smoke Fade Timing');
          tags.push('MAP CTRL');
          reasons.push('Smoke Fade Break');
          hasAnticipatoryTrigger = true;
        }
        if (bestAimDot >= 0.966) {
          // <= 15 deg tight crosshair convergence
          addScore(38, 'Crosshair Alignment (<=15 deg)');
          tags.push('AIM LOCK');
          if (aimDist <= 1450) {
            tags.push('DUEL');
            hasAnticipatoryTrigger = true;
          }
          reasons.push('Imminent Sightline Duel');
        } else if (bestAimDot >= CONVERGING_SIGHTLINE_COS_THRESHOLD) {
          // < 18 deg Tier-1 converging sightline cone
          addScore(34, 'Crosshair Alignment (<18 deg)');
          tags.push('AIM LOCK');
          if (aimDist <= 1450) {
            tags.push('DUEL');
            hasAnticipatoryTrigger = true;
          }
          reasons.push('Converging Sightline');
        } else if (bestAimDot > AIM_CONE_COS_THRESHOLD) {
          addScore(25, 'Crosshair Alignment (>0.92)');
          tags.push('AIM LOCK');
          reasons.push('Crosshair on Target');
        } else if (bestAimDot >= 0.86) {
          addScore(14, 'Holding Line');
          tags.push('AIM LOCK');
          reasons.push('Holding Line');
        }
      }

      // Mutual duel check & Proactive Flank / Trigger-Discipline detection
      if (!isSmokeOccluded && aimTarget) {
        const enemyDot = computeAimDot(aimTarget.position, aimTarget.forward, player.position);
        if (enemyDot !== null && enemyDot >= 0.89 && bestAimDot >= 0.89) {
          addScore(20, 'Mutual Sightline Duel');
          if (aimDist <= 1450) {
            tags.push('DUEL');
            hasAnticipatoryTrigger = true;
          }
        } else if (
          enemyDot !== null &&
          enemyDot < 0.25 &&
          bestAimDot >= 0.9 &&
          aimDist <= 950 &&
          live.round.phase === 'live'
        ) {
          const unawareBacklineCount = enemies.filter((en) => {
            if (!en.position || !player.position) return false;
            const d = distance3d(player.position, en.position);
            if (d === null || d > 1100 || Math.abs(player.position.z - en.position.z) > VERTICAL_FLOOR_SEPARATION_UNITS) {
              return false;
            }
            const enDot = computeAimDot(en.position, en.forward, player.position);
            return enDot !== null && enDot < 0.35;
          }).length;
          addScore(unawareBacklineCount >= 2 ? 32 : 24, unawareBacklineCount >= 2 ? 'Multi-Flank Watch' : 'Flank Watch');
          tags.push('FLANK');
          reasons.push(unawareBacklineCount >= 2 ? 'Multi-Flank Timing' : 'Flank Watch');
          hasAnticipatoryTrigger = true;
        }
      }
    }

    // Proactive Flank Timing Build-Up: catch flankers rounding behind unaware enemies before they pull the trigger
    if (
      live.round.phase === 'live' &&
      !tags.includes('FLANK') &&
      !isSmokeOccluded &&
      !isNonCombatTool(player.activeWeapon || '') &&
      player.position &&
      enemies.length > 0
    ) {
      let bestFlankDist = Infinity;
      let unawareCount = 0;
      let flankClosing = false;
      for (const en of enemies) {
        if (!en.position) continue;
        const d = distance3d(player.position, en.position);
        if (d === null || d > 1350 || Math.abs(player.position.z - en.position.z) > VERTICAL_FLOOR_SEPARATION_UNITS) {
          continue;
        }
        const enDot = computeAimDot(en.position, en.forward, player.position);
        if (enDot === null || enDot >= 0.32) continue;
        const pDot = computeAimDot(player.position, player.forward, en.position);
        const pClose = snap?.velocity ? computeClosingSpeed(player.position, snap.velocity, en.position) : null;
        if ((pDot !== null && pDot >= 0.80) || ((pClose ?? 0) >= 55 && (pDot ?? 0) >= 0.68)) {
          if (
            config.enableSmokeOcclusion &&
            d > 320 &&
            isSightlineOccludedBySmoke(player.position, en.position, grenades) &&
            !isSmokeFadingBetween(player.position, en.position, grenades)
          ) {
            continue;
          }
          unawareCount += 1;
          if (d < bestFlankDist) bestFlankDist = d;
          if ((pClose ?? 0) >= 55) flankClosing = true;
        }
      }
      if (unawareCount >= 1 && (flankClosing || bestFlankDist <= 1150)) {
        addScore(unawareCount >= 2 ? 22 : 16, unawareCount >= 2 ? 'Multi-Flank Build-Up' : 'Flank Timing');
        tags.push('FLANK');
        reasons.push('Flank Timing');
        if (bestFlankDist <= 1100 || unawareCount >= 2) {
          hasAnticipatoryTrigger = true;
        }
      }
    }

    // Live Crossfire & Active Refrag Readiness (pre-shot pinch OR covering a teammate currently taking fire)
    if (
      live.round.phase === 'live' &&
      !isSmokeOccluded &&
      !isNonCombatTool(player.activeWeapon || '') &&
      player.position &&
      teammates.length >= 2 &&
      aimTarget?.position &&
      aimDist !== null &&
      aimDist <= 1450 &&
      (bestAimDot ?? 0) >= 0.84
    ) {
      let teammateUnderFireNearby = false;
      let hasCrossfirePinchPartner = false;
      for (const mate of teammates) {
        if (mate.steamId64 === player.steamId64 || !mate.position) continue;
        const mateDist = distance3d(player.position, mate.position);
        if (mateDist === null || mateDist > 950) continue;
        const mateSnap = snapshots[mate.steamId64];
        const mateTakingHeat = Boolean(
          mateSnap &&
            ((mateSnap.lastDamageTakenAtMs > 0 && nowMs - mateSnap.lastDamageTakenAtMs <= 1600) ||
              (mateSnap.lastFiredAtMs > 0 && nowMs - mateSnap.lastFiredAtMs <= 1400)),
        );
        if (mateTakingHeat && mateDist <= 820) {
          teammateUnderFireNearby = true;
          break;
        }
        const mateDistToTarget = distance3d(mate.position, aimTarget.position);
        const mateDotToTarget = computeAimDot(mate.position, mate.forward, aimTarget.position);
        if (
          mateDistToTarget !== null &&
          mateDistToTarget <= 1400 &&
          mateDotToTarget !== null &&
          mateDotToTarget >= 0.84
        ) {
          const angleCos = computeCrossfireAngleCos(player.position, mate.position, aimTarget.position);
          if (angleCos !== null && angleCos <= 0.88) {
            hasCrossfirePinchPartner = true;
          }
        }
      }

      if (teammateUnderFireNearby && !tags.includes('TRADE')) {
        addScore(24, 'Crossfire Refrag Ready');
        tags.push('CROSSFIRE');
        reasons.push('Crossfire Refrag Ready');
        hasCrossfireTradeSnap = true;
      } else if (hasCrossfirePinchPartner && !tags.includes('CROSSFIRE')) {
        addScore(14, 'Crossfire Pinch');
        tags.push('CROSSFIRE');
        reasons.push('Crossfire Setup');
        hasAnticipatoryTrigger = true;
      }
    }

    // 5. Kinematic Peeker Bias (horizontal velocity + crosshair alignment) & Coordinated Site Execute Point-Man
    let closingSpeedUps: number | null = null;
    const horizSpeed = snap?.velocity
      ? Math.hypot(snap.velocity.x, snap.velocity.y)
      : 0;
    if (config.enablePeekAnticipation && snap?.velocity && nearestEnemy?.position && !nearestIsDifferentFloor) {
      const closing = computeClosingSpeed(player.position, snap.velocity, nearestEnemy.position);
      if (closing !== null) {
        closingSpeedUps = Math.round(closing);
        if (
          horizSpeed >= 95 &&
          closing >= 70 &&
          (bestAimDot ?? 0) > AIM_CONE_COS_THRESHOLD &&
          nearestEnemyDist !== null &&
          nearestEnemyDist <= PROXIMITY_ENGAGEMENT_MAX_DIST &&
          !isSmokeOccluded
        ) {
          addScore(20, 'Kinematic Peeker Bias');
          tags.push('PEEKING');
          reasons.push('Active Peeker');
        } else if (
          closing >= 85 &&
          nearestEnemyDist !== null &&
          nearestEnemyDist <= 1200 &&
          (bestAimDot ?? 0) >= 0.72 &&
          !isSmokeOccluded
        ) {
          addScore(16, 'Closing Peek');
          tags.push('PEEKING');
          reasons.push('Aggressive Peek');
        }
      }
    }

    // Contested Map Control & Time-to-Contact (TTC) Convergence before bullets fly
    if (
      config.enablePeekAnticipation &&
      live.round.phase === 'live' &&
      !isSmokeOccluded &&
      !isNonCombatTool(player.activeWeapon || '') &&
      player.position &&
      nearestEnemy?.position &&
      !nearestIsDifferentFloor &&
      nearestEnemyDist !== null &&
      nearestEnemyDist <= 1450
    ) {
      const enemySnap = snapshots[nearestEnemy.steamId64];
      const selfClosing = closingSpeedUps ?? 0;
      const enemyClosing =
        enemySnap?.velocity
          ? computeClosingSpeed(nearestEnemy.position, enemySnap.velocity, player.position) ?? 0
          : 0;
      const relativeClosing = Math.max(0, selfClosing) + Math.max(0, enemyClosing);
      const ttcSec = relativeClosing >= 90 ? nearestEnemyDist / relativeClosing : Infinity;
      if (ttcSec <= 2.8 && (bestAimDot ?? 0) >= 0.65 && !tags.includes('PEEKING')) {
        const mapCtrlPts = ttcSec <= 1.6 ? 18 : 14;
        addScore(mapCtrlPts, `Map Control Clash (~${ttcSec.toFixed(1)}s)`);
        tags.push('MAP CTRL');
        reasons.push('Map Control Clash');
        if (ttcSec <= 1.9) {
          hasAnticipatoryTrigger = true;
        }
      }
    }

    const activeWep = player.activeWeapon || '';
    const holdingTacticalUtil = isTacticalUtilityWeapon(activeWep);
    const isSiteExecuteHandoffWinner =
      siteExecuteHandoffTargetByTeam[player.teamSide] === player.steamId64;

    if (isSiteExecuteHandoffWinner) {
      addScore(30, 'Execute Entry Handoff');
      tags.push('ENTRY');
      reasons.push('Site Execute Entry');
      hasCrossfireTradeSnap = true;
    }

    // Site Entry Point-Man: front-most armed player leading a multi-player push toward defenders
    if (
      !isSiteExecuteHandoffWinner &&
      live.round.phase === 'live' &&
      teammates.length >= 2 &&
      player.position &&
      nearestEnemy?.position &&
      !nearestIsDifferentFloor &&
      nearestEnemyDist !== null &&
      nearestEnemyDist <= 1150 &&
      (closingSpeedUps ?? 0) >= 70 &&
      !isNonCombatTool(activeWep) &&
      !isSmokeOccluded
    ) {
      const trailingTeammates = teammates.filter((mate) => {
        if (mate.steamId64 === player.steamId64 || !mate.position) return false;
        const distToPoint = distance3d(player.position, mate.position);
        const mateDistToEnemy = distance3d(mate.position, nearestEnemy.position);
        return (
          distToPoint !== null &&
          distToPoint <= 480 &&
          mateDistToEnemy !== null &&
          mateDistToEnemy > nearestEnemyDist + 45
        );
      }).length;
      if (trailingTeammates >= 1) {
        addScore(18, 'Entry Point-Man');
        tags.push('ENTRY');
        reasons.push('Site Entry');
      }
    }

    // 6. Utility Lineups, Site Execute Spikes (flash/smoke within 1500u of bombsite) & Throws
    if (config.prioritizeUtilityThrows && live.round.phase === 'live' && !siteExecuteThrowerIds.has(player.steamId64)) {
      const sinceUtilThrowMs =
        snap && snap.lastUtilThrowAtMs > 0 ? nowMs - snap.lastUtilThrowAtMs : Infinity;
      const hasAirborneOwnedNade = grenades.some((g) => {
        if (g.ownerSteamId64 !== player.steamId64 || g.type === 'decoy') return false;
        const speed = g.velocity
          ? Math.hypot(g.velocity.x, g.velocity.y, g.velocity.z)
          : 0;
        const freshLifetime =
          typeof g.lifetimeSec === 'number' && g.lifetimeSec > 0 && g.lifetimeSec <= 2.0;
        return speed > 40 || freshLifetime;
      });

      const nearestSiteForUtil = isFlashOrSmokeWeapon(activeWep)
        ? getNearestBombsiteDistance(live.map.name, player.position)
        : null;
      const holdingSiteExecuteUtil = Boolean(
        nearestSiteForUtil && nearestSiteForUtil.dist <= SITE_EXECUTE_BOMBSITE_RADIUS,
      );

      let taggedUtilThrow = false;
      if (sinceUtilThrowMs <= UTIL_THROW_WINDOW_MS) {
        const decay = 1 - sinceUtilThrowMs / UTIL_THROW_WINDOW_MS;
        const pts = Math.round(14 + decay * 8); // +14..+22 (beats passive POVs, strictly below duels)
        addScore(pts, 'Utility Throw');
        tags.push('UTIL THROW');
        reasons.push('Throwing Utility');
        taggedUtilThrow = true;
      } else if (hasAirborneOwnedNade) {
        addScore(18, 'Utility Throw');
        tags.push('UTIL THROW');
        reasons.push('Throwing Utility');
        taggedUtilThrow = true;
      } else if (holdingSiteExecuteUtil) {
        const stagedEntryTeammates = teammates.filter((mate) => {
          if (mate.steamId64 === player.steamId64 || !mate.position || !player.position) return false;
          if (isNonCombatTool(mate.activeWeapon || '')) return false;
          const d = distance3d(player.position, mate.position);
          return d !== null && d <= 650;
        }).length;
        addScore(
          stagedEntryTeammates >= 1 ? 32 : 24,
          stagedEntryTeammates >= 1 ? 'Coordinated Execute Setup' : 'Site Execute Utility',
        );
        tags.push('UTIL EXEC');
        reasons.push(stagedEntryTeammates >= 1 ? 'Coordinated Execute' : 'Site Execute Setup');
        if (stagedEntryTeammates >= 1) {
          hasAnticipatoryTrigger = true;
        }
      } else if (holdingTacticalUtil) {
        const aimingUpward = (player.forward?.z ?? 0) >= 0.18;
        if (aimingUpward) {
          addScore(20, 'Utility Lineup');
          tags.push('UTIL LINEUP');
          reasons.push('Lining Up Utility');
        } else {
          addScore(16, 'Utility Ready');
          tags.push('UTIL LINEUP');
          reasons.push('Prepping Utility');
        }
      }

      // Staged Entry Fragger next to a teammate prepping/throwing execute utility near a bombsite
      if (
        !holdingTacticalUtil &&
        !isNonCombatTool(activeWep) &&
        !isSiteExecuteHandoffWinner &&
        !tags.includes('ENTRY') &&
        !isSmokeOccluded &&
        player.position
      ) {
        const hasNearbyExecuteSupport = teammates.some((mate) => {
          if (mate.steamId64 === player.steamId64 || !mate.position) return false;
          const d = distance3d(player.position, mate.position);
          if (d === null || d > 650) return false;
          const mateSnap = snapshots[mate.steamId64];
          const mateHoldingExec =
            isFlashOrSmokeWeapon(mate.activeWeapon || '') &&
            Boolean(getNearestBombsiteDistance(live.map.name, mate.position)?.dist ?? 9999 <= SITE_EXECUTE_BOMBSITE_RADIUS);
          const mateJustThrew =
            Boolean(mateSnap && mateSnap.lastUtilThrowAtMs > 0 && nowMs - mateSnap.lastUtilThrowAtMs <= 1600);
          return mateHoldingExec || mateJustThrew;
        });
        if (hasNearbyExecuteSupport && (horizSpeed >= 90 || (bestAimDot ?? 0) >= 0.78)) {
          addScore(14, 'Staged Entry Execute');
          tags.push('ENTRY');
          reasons.push('Execute Entry Ready');
          hasAnticipatoryTrigger = true;
        }
      }

      // Active utility execute (owner of flash/HE/molly landing near enemies)
      if (grenades.length > 0 && enemies.length > 0) {
        const activeExecNade = grenades.find((g) => {
          if (g.ownerSteamId64 !== player.steamId64 || !g.position) return false;
          if (
            g.type !== 'flash' &&
            g.type !== 'he' &&
            g.type !== 'inferno' &&
            g.type !== 'firebomb'
          ) {
            return false;
          }
          return enemies.some((en) => {
            const d = distance3d(g.position, en.position);
            return d !== null && d <= 650;
          });
        });
        if (activeExecNade) {
          addScore(taggedUtilThrow ? 8 : 14, 'Utility Execute');
          tags.push('UTIL EXEC');
          reasons.push('Site Execute');
        }
      }
    }

    // 7. Clutch situation (1vX) — Tier-1 top storyline priority: anchor on the solo clutcher & bypass normal hold timers
    if (config.prioritizeClutches && teammates.length === 1 && enemies.length >= 1) {
      const clutchBase = enemies.length === 1 ? 46 : 50;
      const clutchTension =
        bombState === 'planted' || bombState === 'defusing'
          ? 8
          : 0;
      addScore(clutchBase + clutchTension, `1v${enemies.length} Clutch`);
      if (
        live.round.phase === 'live' &&
        (enemies.length >= 2 || options?.clutchJustStarted || !options?.observedInOneVsOne)
      ) {
        isEmergencyTarget = true;
      }
      tags.push('CLUTCH');
      reasons.push(`1v${enemies.length} Clutch`);
    } else if (
      config.prioritizeClutches &&
      live.round.phase === 'live' &&
      teammates.length >= 2 &&
      enemies.length === 1 &&
      !isEmergencyTarget &&
      !isInCombat &&
      (nearestEnemyDist ?? 9999) > 420
    ) {
      addScore(-12, 'Hunting Solo Clutcher');
    }

    // 7b. Site Stack / Heavy Execute collision (4-5 man execute onto a stacked site)
    if (
      live.round.phase === 'live' &&
      player.position &&
      teammates.length >= 3 &&
      enemies.length >= 3
    ) {
      const playerSite = getNearestBombsiteDistance(live.map.name, player.position);
      if (playerSite && playerSite.dist <= 1150) {
        const matesNearSite = teammates.filter((m) => {
          const d = m.position ? getNearestBombsiteDistance(live.map.name, m.position) : null;
          return d && d.site === playerSite.site && d.dist <= 1250;
        }).length;
        const enemiesNearSite = enemies.filter((e) => {
          const d = e.position ? getNearestBombsiteDistance(live.map.name, e.position) : null;
          return d && d.site === playerSite.site && d.dist <= 1250;
        }).length;
        if (matesNearSite >= 3 && enemiesNearSite >= 3) {
          addScore(16, `Site ${playerSite.site} Stack Execute`);
          tags.push('STACK');
          reasons.push(`${playerSite.site}-Site Stack Clash`);
        }
      }
    }

    // 8. Multi-kill streak watch (2K / 3K / 4K / Ace potential) & round-over hero / exit-frag focus
    const roundKills = player.roundKills ?? 0;
    if (config.prioritizeMultiKills && roundKills >= 2) {
      addScore(Math.min(45, (roundKills - 1) * 15), `${roundKills}K Round`);
      tags.push('MULTIKILL');
      reasons.push(`${roundKills}K Round`);
    }
    if (live.round.phase === 'over') {
      if (roundKills >= 2) {
        addScore(roundKills * 14, 'Round Hero Watch');
        tags.push('HERO');
        reasons.push(`Round Hero (${roundKills}K)`);
      } else if (roundKills === 1) {
        addScore(12, 'Round MVP Watch');
      }
      if (nearestEnemyDist !== null && nearestEnemyDist <= 650 && !nearestIsDifferentFloor) {
        addScore(18, 'Exit Frag Watch');
        reasons.push('Exit Frag Watch');
      }
    }

    // 9. Weapon priority, Narrative Round-Arc Pacing (Opening <=35s / Mid 35-65s / Late >65s MR12-calibrated), AWP sightlines
    const roundElapsedSec = options?.roundElapsedSec ?? null;
    const isOpeningPhase =
      live.round.phase === 'live' &&
      roundElapsedSec !== null &&
      roundElapsedSec >= 0 &&
      roundElapsedSec <= 35;
    const isMidRoundPhase =
      live.round.phase === 'live' &&
      roundElapsedSec !== null &&
      roundElapsedSec > 35 &&
      roundElapsedSec <= 65;
    const isLateRoundPhase =
      live.round.phase === 'live' &&
      roundElapsedSec !== null &&
      roundElapsedSec > 65 &&
      bombState !== 'planted' &&
      bombState !== 'defusing';

    if (config.prioritizeAwps && isSniperWeapon(activeWep)) {
      addScore(10, 'Sniper Angle');
      tags.push('AWP');
      reasons.push('Sniper Angle');

      // Predictive AWP Sightline Intercept: project moving enemies onto the AWPer's scoped ray before they cross!
      let predictedIntercept: { ttcSec: number; futureDist: number; futureDot: number } | null = null;
      if (live.round.phase === 'live' && player.position && player.forward) {
        for (const en of enemies) {
          const enSnap = snapshots[en.steamId64];
          const hit = computePredictedSightlineIntercept(
            player.position,
            player.forward,
            en.position,
            enSnap?.velocity,
            grenades,
            config.enableSmokeOcclusion,
          );
          if (hit && (!predictedIntercept || hit.ttcSec < predictedIntercept.ttcSec)) {
            predictedIntercept = hit;
          }
        }
      }

      if (predictedIntercept) {
        addScore(24, `AWP Sightline Intercept (~${predictedIntercept.ttcSec.toFixed(1)}s)`);
        tags.push('AIM LOCK');
        reasons.push(`AWP Intercept (~${predictedIntercept.ttcSec.toFixed(1)}s)`);
        hasAnticipatoryTrigger = true;
      } else if (
        !isSmokeOccluded &&
        bestAimDot !== null &&
        bestAimDot >= 0.9 &&
        aimDist !== null &&
        aimDist <= 2200
      ) {
        const isTightScopeLine = bestAimDot >= 0.955;
        addScore(isTightScopeLine ? 18 : 12, isTightScopeLine ? 'AWP Sightline Lock' : 'AWP Sightline');
        if (isTightScopeLine) {
          hasAnticipatoryTrigger = true;
        }
      } else if (isOpeningPhase && (bestAimDot ?? 0) >= 0.78) {
        addScore(12, 'Early AWP Opening Pick');
      }
    } else if (isRifleWeapon(activeWep)) {
      addScore(4, 'Rifle Equipped');
      if (isOpeningPhase && (closingSpeedUps ?? 0) >= 120 && !isSmokeOccluded) {
        addScore(8, 'Opening Push');
      } else if (isMidRoundPhase && tags.includes('FLANK')) {
        addScore(6, 'Mid-Round Timing Gap');
      } else if (isLateRoundPhase && (tags.includes('ENTRY') || player.hasBomb)) {
        addScore(10, 'Late Execute Push');
      }
    } else if (
      isNonCombatTool(activeWep) &&
      !(config.prioritizeUtilityThrows && holdingTacticalUtil && live.round.phase === 'live') &&
      !isEmergencyTarget &&
      !player.hasBomb &&
      (nearestEnemyDist ?? 9999) > 450
    ) {
      addScore(-10, 'Knife / Tool Out');
    }

    // Duel perspective quality: penalize empty clip / reloading firearm so camera prefers the active shooter
    if (
      activeWep &&
      !isNonCombatTool(activeWep) &&
      typeof player.ammoClip === 'number' &&
      player.ammoClip === 0 &&
      (player.ammoReserve ?? 0) > 0 &&
      !isEmergencyTarget &&
      live.round.phase === 'live'
    ) {
      addScore(-14, 'Reloading / Empty');
      tags.push('RELOAD');
    }

    // 10. Post-plant save detection, C4 sightline & defuse contest
    if (bombState === 'planted' && bombPosition) {
      const distToBomb = distance3d(player.position, bombPosition);
      if (
        distToBomb !== null &&
        distToBomb >= 1650 &&
        player.teamSide === 'CT' &&
        teammates.length < enemies.length &&
        (nearestEnemyDist ?? 9999) > 1200
      ) {
        addScore(-22, 'Likely Saving');
        tags.push('SAVING');
      }

      // Post-plant T watching the planted C4 with clear line of sight
      if (
        player.teamSide === 'T' &&
        distToBomb !== null &&
        distToBomb <= 1150 &&
        !isSightlineOccludedBySmoke(player.position, bombPosition, grenades)
      ) {
        const bombAimDot = computeAimDot(player.position, player.forward, bombPosition);
        if (bombAimDot !== null && bombAimDot >= 0.9) {
          addScore(12, 'Bomb Sightline');
          reasons.push('Watching C4');
        }
      }
    } else if (bombState === 'defusing' && bombPosition && player.teamSide === 'T') {
      const distToBomb = distance3d(player.position, bombPosition);
      const bombAimDot = computeAimDot(player.position, player.forward, bombPosition);
      if (distToBomb !== null && distToBomb <= 650 && (bombAimDot ?? 0) >= 0.85) {
        addScore(22, 'Defuse Contest');
        reasons.push('Contesting Defuse');
      }
    }

    // 11. Low-HP hero survival tension (<25 HP holding angle near contact)
    if (player.hp < 25 && nearestEnemyDist !== null && nearestEnemyDist <= 1400) {
      addScore(player.hp <= 15 ? 18 : 14, 'Low HP Hero Survival');
      tags.push('LOW HP');
      reasons.push(`Low HP (${player.hp}) Survival`);
    }

    // 12. Flash/blindness duel perspective penalty (prefer un-flashed shooter over blinded target)
    if ((player.flashed ?? 0) >= 160 && !isEmergencyTarget && !isInCombat) {
      addScore(-14, 'Full Blind');
    } else if (
      (player.flashed ?? 0) >= 100 &&
      !isEmergencyTarget &&
      !isInCombat &&
      (nearestEnemyDist ?? 9999) > 350
    ) {
      addScore(-7, 'Half Flashed');
    }

    // 13. Side focus bias (operator preference)
    if (config.focusBias === 'CT' && player.teamSide === 'CT') {
      addScore(22, 'CT Side Focus');
    } else if (config.focusBias === 'T' && player.teamSide === 'T') {
      addScore(22, 'T Side Focus');
    }

    // 14. Excluded player suppression (still visible in list, never chosen unless nobody else alive)
    if (isExcluded) {
      score = 0;
      breakdown.push({ label: 'Muted by Operator', delta: -100 });
    }

    // Star Momentum Streak Detection (context-aware persistence for 2K/3K/4K ace runs or active multi-kill chains)
    const sinceKillForMomentumMs =
      snap && snap.lastKillAtMs > 0 ? nowMs - snap.lastKillAtMs : Infinity;
    const isReloadingEmpty = tags.includes('RELOAD');
    const isSaving = tags.includes('SAVING');
    const isFullBlinded = (player.flashed ?? 0) >= 160;
    const hasLiveMomentumThreat =
      (nearestEnemyDist !== null && nearestEnemyDist <= 1650 && !nearestIsDifferentFloor) ||
      bombState === 'planted' ||
      bombState === 'defusing' ||
      sinceKillForMomentumMs <= 6500;
    if (
      live.round.phase === 'live' &&
      !isSmokeOccluded &&
      !isReloadingEmpty &&
      !isSaving &&
      !isFullBlinded &&
      ((config.prioritizeMultiKills && roundKills >= 2 && hasLiveMomentumThreat) ||
        (sinceKillForMomentumMs <= KILL_MOMENTUM_WINDOW_MS &&
          nearestEnemyDist !== null &&
          nearestEnemyDist <= 1150 &&
          !nearestIsDifferentFloor))
    ) {
      isStarMomentum = true;
      if (roundKills >= 2 && !tags.includes('MOMENTUM')) {
        tags.push('MOMENTUM');
      }
    }

    const uniqueTags = Array.from(new Set(tags)).slice(0, 4);
    const isCurrentlyObserved = live.focusedSteamId64 === player.steamId64;

    return {
      steamId64: player.steamId64,
      name: player.name,
      teamSide: player.teamSide,
      hp: player.hp,
      activeWeapon: activeWep,
      specSlot: resolveSpecPlayerSlot(player),
      score: Math.max(0, Math.round(score)),
      scoreBreakdown: breakdown.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 5),
      tags: uniqueTags,
      nearestEnemyDist: nearestEnemyDist !== null ? Math.round(nearestEnemyDist) : null,
      nearestEnemyName,
      aimDot: bestAimDot !== null ? Number(bestAimDot.toFixed(2)) : null,
      closingSpeedUps,
      isCurrentlyObserved,
      isEmergencyTarget,
      isInCombat,
      isSmokeOccluded,
      isStarMomentum,
      hasCrossfireTradeSnap,
      hasAnticipatoryTrigger,
      isPinned,
      isExcluded,
      reasonSummary: reasons[0] || (isCurrentlyObserved ? 'Active POV' : 'Holding Position'),
    };
  });

  return scored.sort((a, b) => {
    if (a.isExcluded !== b.isExcluded) return a.isExcluded ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    if (a.isCurrentlyObserved !== b.isCurrentlyObserved) {
      return a.isCurrentlyObserved ? -1 : 1;
    }
    return a.specSlot - b.specSlot;
  });
}

function detectActiveDuelAlert(candidates: SmartObserverCandidate[]): ActiveDuelAlert | null {
  let best: ActiveDuelAlert | null = null;
  for (const cand of candidates) {
    if (cand.isExcluded || cand.nearestEnemyDist === null || !cand.nearestEnemyName) continue;
    const isFirefight = cand.isInCombat || cand.tags.includes('FIRING');
    if (!isFirefight && cand.nearestEnemyDist > 750) continue;
    if (
      !best ||
      (isFirefight && !best.isFirefight) ||
      (isFirefight === best.isFirefight && cand.nearestEnemyDist < best.distUnits)
    ) {
      best = {
        playerA: cand.name,
        playerB: cand.nearestEnemyName,
        distUnits: cand.nearestEnemyDist,
        isSmoked: cand.isSmokeOccluded,
        isFirefight,
      };
    }
  }
  return best;
}

function matchDemoTimelineRound(
  live: LiveGsiTelemetry,
  timeline?: DirectorTimeline | null,
): DemoTimelineRound | null {
  if (!timeline || !Array.isArray(timeline.rounds) || timeline.rounds.length === 0) {
    return null;
  }
  const liveMapKey = normalizeMapKey(live.map.name || '');
  const demoMapKey = normalizeMapKey(timeline.mapName || '');
  if (liveMapKey && demoMapKey && liveMapKey !== demoMapKey) {
    return null;
  }

  const displayRound = computeDisplayRoundNumber(live.map.round, live.round.phase, {
    ctScore: live.map.ctScore,
    tScore: live.map.tScore,
    mapPhase: live.map.phase,
  });
  const byRoundNum = timeline.rounds.find((r) => r.roundNumber === displayRound);
  if (byRoundNum) return byRoundNum;

  const byScore = timeline.rounds.find(
    (r) => r.ctScoreBefore === live.map.ctScore && r.tScoreBefore === live.map.tScore,
  );
  return byScore ?? null;
}

function advanceDemoPlaybackClock(
  live: LiveGsiTelemetry,
  prevClock: DemoPlaybackClockState | null | undefined,
  roundKey: string,
  nowMs: number,
  isPaused: boolean,
): DemoPlaybackClockState {
  const phase = live.round.phase;
  const phaseEndsIn = Number.isFinite(live.round.phaseEndsInSec)
    ? Math.max(0, live.round.phaseEndsInSec)
    : null;
  const isBombPlanted =
    live.round.bombState === 'planted' || live.round.bombState === 'defusing';

  if (phase === 'freezetime') {
    const freezeElapsed = phaseEndsIn !== null ? -phaseEndsIn : -10;
    return {
      roundKey,
      roundPhase: phase,
      liveElapsedSec: Number(freezeElapsed.toFixed(2)),
      lastWallMs: nowMs,
      lastPhaseEndsInSec: phaseEndsIn,
      lastPhaseAdvanceWallMs: nowMs,
      bombPlantedAtLiveSec: null,
    };
  }

  if (phase === 'over') {
    const prevElapsed =
      prevClock && prevClock.roundKey === roundKey ? Math.max(0, prevClock.liveElapsedSec) : 0;
    return {
      roundKey,
      roundPhase: phase,
      liveElapsedSec: prevElapsed,
      lastWallMs: nowMs,
      lastPhaseEndsInSec: phaseEndsIn,
      lastPhaseAdvanceWallMs: prevClock?.lastPhaseAdvanceWallMs ?? nowMs,
      bombPlantedAtLiveSec: prevClock?.bombPlantedAtLiveSec ?? null,
    };
  }

  const sameLiveRound =
    prevClock && prevClock.roundKey === roundKey && prevClock.roundPhase === 'live';

  if (!sameLiveRound) {
    const initialElapsed =
      !isBombPlanted && phaseEndsIn !== null && phaseEndsIn <= 115
        ? Math.max(0, 115 - phaseEndsIn)
        : 0;
    return {
      roundKey,
      roundPhase: 'live',
      liveElapsedSec: Number(initialElapsed.toFixed(2)),
      lastWallMs: nowMs,
      lastPhaseEndsInSec: phaseEndsIn,
      lastPhaseAdvanceWallMs: nowMs,
      bombPlantedAtLiveSec: isBombPlanted ? initialElapsed : null,
    };
  }

  if (isPaused) {
    return {
      ...prevClock,
      lastWallMs: nowMs,
    };
  }

  const prevElapsed = prevClock.liveElapsedSec;
  let plantedAt = prevClock.bombPlantedAtLiveSec;
  if (isBombPlanted && plantedAt === null) {
    plantedAt = prevElapsed;
  }

  const wallDeltaSec = Math.max(0, Math.min(2.0, (nowMs - prevClock.lastWallMs) / 1000));
  const phaseChanged =
    phaseEndsIn !== null &&
    prevClock.lastPhaseEndsInSec !== null &&
    Math.abs(phaseEndsIn - prevClock.lastPhaseEndsInSec) >= 0.05;

  const lastAdvanceWallMs = phaseChanged ? nowMs : prevClock.lastPhaseAdvanceWallMs;
  const gsiPausedDemo =
    !phaseChanged &&
    phaseEndsIn !== null &&
    prevClock.lastPhaseEndsInSec !== null &&
    nowMs - prevClock.lastPhaseAdvanceWallMs > 1800;

  let nextElapsed = prevElapsed;
  if (!isBombPlanted && phaseEndsIn !== null && phaseEndsIn <= 115) {
    const gsiExpectedElapsed = Math.max(0, 115 - phaseEndsIn);
    if (phaseChanged) {
      // Snap cleanly on GSI phase_ends_in ticks so fast-forward / scrub stays locked
      nextElapsed = gsiExpectedElapsed;
    } else if (!gsiPausedDemo) {
      // Smoothly interpolate within 1s window above GSI base
      nextElapsed = Math.min(gsiExpectedElapsed + 0.95, prevElapsed + wallDeltaSec);
    }
  } else if (isBombPlanted && plantedAt !== null && phaseEndsIn !== null && phaseEndsIn <= 40) {
    const bombElapsed = plantedAt + Math.max(0, 40 - phaseEndsIn);
    nextElapsed = phaseChanged ? bombElapsed : Math.min(bombElapsed + 0.95, prevElapsed + wallDeltaSec);
  } else if (!gsiPausedDemo) {
    nextElapsed = prevElapsed + wallDeltaSec;
  }

  return {
    roundKey,
    roundPhase: 'live',
    liveElapsedSec: Number(nextElapsed.toFixed(2)),
    lastWallMs: nowMs,
    lastPhaseEndsInSec: phaseEndsIn,
    lastPhaseAdvanceWallMs: lastAdvanceWallMs,
    bombPlantedAtLiveSec: plantedAt,
  };
}

export function resolveLivePlayerForDemoTarget(
  livePlayers: ReadonlyArray<LivePlayerState>,
  steamId64?: string | null,
  playerName?: string | null,
  fallbackSlot?: number | null,
): { player: LivePlayerState | null; slot: number } {
  if (steamId64) {
    const byId = livePlayers.find((p) => p.steamId64 === steamId64);
    if (byId) {
      return { player: byId, slot: resolveSpecPlayerSlot(byId) };
    }
  }
  if (playerName) {
    const cleanName = playerName.trim().toLowerCase();
    const byName = livePlayers.find((p) => p.name.trim().toLowerCase() === cleanName);
    if (byName) {
      return { player: byName, slot: resolveSpecPlayerSlot(byName) };
    }
  }
  if (typeof fallbackSlot === 'number' && fallbackSlot >= 1 && fallbackSlot <= 10) {
    const bySlot = livePlayers.find((p) => resolveSpecPlayerSlot(p) === fallbackSlot);
    return { player: bySlot ?? null, slot: fallbackSlot };
  }
  return { player: null, slot: 1 };
}

export function evaluateSmartObserverTick(
  live: LiveGsiTelemetry,
  config: SmartObserverConfig,
  tracker: SmartObserverTrackerState,
  nowMs: number,
  demoTimeline?: DirectorTimeline | null,
  isCsgoLegacyOverride?: boolean,
): SmartObserverDecision {
  const isCsgoLegacy =
    typeof isCsgoLegacyOverride === 'boolean'
      ? isCsgoLegacyOverride
      : isCsgoLegacyTarget(live.gameSource);
  const roundKey = `${normalizeMapKey(live.map.name)}:r${live.map.round}`;
  const isNewRound = tracker.lastRoundKey !== null && tracker.lastRoundKey !== roundKey;
  const becameLiveRound =
    tracker.lastRoundPhase !== null &&
    tracker.lastRoundPhase !== 'live' &&
    live.round.phase === 'live';

  // Update per-player temporal snapshots first
  const nextSnapshots = updateTemporalPlayerSnapshots(
    live,
    tracker.playerSnapshots ?? {},
    nowMs,
    isNewRound,
  );

  const prevSnapshots = tracker.playerSnapshots ?? {};
  const alivePlayersNow = live.players.filter((p) => isValidObserverCandidate(p));
  const aliveCtCount = alivePlayersNow.filter((p) => p.teamSide === 'CT').length;
  const aliveTCount = alivePlayersNow.filter((p) => p.teamSide === 'T').length;
  const isClutchActiveNow =
    live.round.phase === 'live' &&
    ((aliveCtCount === 1 && aliveTCount >= 1) || (aliveTCount === 1 && aliveCtCount >= 1));

  // Retain 4.0s recentDeaths for MR12/MR15 Trade Window detection (P90 trade delay: 3.63s Nuke / 3.94s Ancient)
  let nextRecentDeaths = (isNewRound ? [] : tracker.recentDeaths ?? []).filter(
    (d) => nowMs - d.timestampMs <= TRADE_WINDOW_MS,
  );
  let hadDeathThisTick = false;
  if (!isNewRound) {
    for (const p of live.players) {
      const prevSnap = prevSnapshots[p.steamId64];
      if (prevSnap && prevSnap.hp > 0 && (!p.isAlive || p.hp <= 0)) {
        hadDeathThisTick = true;
        const inferredKiller = live.players.find((cand) => {
          if (!cand.isAlive || cand.teamSide === p.teamSide) return false;
          const prevCand = prevSnapshots[cand.steamId64];
          return Boolean(prevCand && (cand.roundKills ?? 0) > prevCand.roundKills);
        });
        nextRecentDeaths.push({
          victimSteamId64: p.steamId64,
          victimTeamSide: p.teamSide,
          killerSteamId64: inferredKiller?.steamId64 ?? null,
          position: p.position ? { ...p.position } : undefined,
          timestampMs: nowMs,
        });
      }
    }
    if (nextRecentDeaths.length > 10) {
      nextRecentDeaths = nextRecentDeaths.slice(-10);
    }
  }

  const clutchJustStarted =
    !isNewRound &&
    hadDeathThisTick &&
    isClutchActiveNow &&
    !tracker.wasClutchActive &&
    config.prioritizeClutches;

  const prevRecentAuto = (isNewRound ? [] : tracker.recentAutoSteamIds ?? []).filter(
    (entry) => nowMs - entry.atMs <= 4500,
  );
  const prevRecentDeparted = (isNewRound ? [] : tracker.recentDepartedSteamIds ?? []).filter(
    (entry) => nowMs - entry.atMs <= 7000,
  );

  const isMatchPaused = isScoreboardMatchPausedState(live.round.phaseCountdownType);
  const matchedDemoRound = matchDemoTimelineRound(live, demoTimeline);
  const activeObserverStrategy: ObserverStrategyMode =
    config.observerStrategy !== 'LIVE_REACTIVE' && matchedDemoRound
      ? 'PRE_SCRIPTED'
      : 'LIVE_REACTIVE';
  const demoRoundKey = matchedDemoRound
    ? `${normalizeMapKey(live.map.name)}:demoR${matchedDemoRound.roundNumber}`
    : null;
  const isNewDemoRound = Boolean(
    demoRoundKey &&
      tracker.lastDemoRoundKey !== undefined &&
      tracker.lastDemoRoundKey !== null &&
      tracker.lastDemoRoundKey !== demoRoundKey,
  );
  const nextDemoClock =
    matchedDemoRound && demoRoundKey
      ? advanceDemoPlaybackClock(live, tracker.demoClockState, demoRoundKey, nowMs, isMatchPaused)
      : null;

  const nextTracker: SmartObserverTrackerState = {
    ...tracker,
    lastRoundKey: roundKey,
    lastDemoRoundKey: demoRoundKey,
    lastRoundPhase: live.round.phase,
    roundStartedAtMs:
      isNewRound || becameLiveRound ? nowMs : tracker.roundStartedAtMs,
    wasClutchActive: isClutchActiveNow,
    recentDeaths: nextRecentDeaths,
    playerSnapshots: nextSnapshots,
    recentAutoSteamIds: prevRecentAuto,
    recentDepartedSteamIds: prevRecentDeparted,
    executedDemoCutIds:
      demoRoundKey === null || isNewDemoRound
        ? []
        : [...(tracker.executedDemoCutIds ?? [])],
    demoClockState: nextDemoClock,
  };

  // Detect observed player death + identify likely killer for instant follow-up
  const prevObserved = tracker.lastObservedSteamId64;
  const currObserved = live.focusedSteamId64;
  const observedRawPlayer = live.players.find((p) => p.steamId64 === currObserved) ?? null;
  const prevObservedPlayer = prevObserved
    ? live.players.find((p) => p.steamId64 === prevObserved) ?? null
    : null;
  const prevObservedDiedThisTick = Boolean(
    prevObserved &&
      (prevSnapshots[prevObserved]?.hp ?? 0) > 0 &&
      (!prevObservedPlayer || !prevObservedPlayer.isAlive || prevObservedPlayer.hp <= 0),
  );
  const isObservedDead = Boolean(
    (observedRawPlayer && (!observedRawPlayer.isAlive || observedRawPlayer.hp <= 0)) ||
      (!observedRawPlayer &&
        alivePlayersNow.length > 0 &&
        (live.round.phase === 'live' || live.round.phase === 'over') &&
        !nextTracker.liveStackCamActive &&
        !nextTracker.pauseCamActive &&
        (prevObservedDiedThisTick ||
          tracker.observedDiedAtMs !== null ||
          live.round.phase === 'live' ||
          live.round.phase === 'over')),
  );
  const deadObservedPlayer = observedRawPlayer ?? (prevObservedDiedThisTick ? prevObservedPlayer : null);

  if (isObservedDead) {
    // Never let an old manual override hold the camera on a dead player
    nextTracker.manualOverrideUntilMs = 0;
    nextTracker.manualOverrideSetAtMs = 0;
    nextTracker.manualOverrideIsExplicit = false;

    if (nextTracker.observedDiedAtMs === null) {
      nextTracker.observedDiedAtMs = nowMs;
      nextTracker.lastObservedDeathPos = deadObservedPlayer?.position
        ? { ...deadObservedPlayer.position }
        : null;

      // Identify likely killer: opposing alive player who scored a kill or dealt damage within 1.5s
      const killerCandidate = live.players
        .filter((p) => p.isAlive && p.teamSide !== deadObservedPlayer?.teamSide)
        .map((p) => ({
          steamId64: p.steamId64,
          snap: nextSnapshots[p.steamId64],
          dist: distance3d(p.position, deadObservedPlayer?.position) ?? 9999,
        }))
        .filter(
          (item) =>
            item.snap &&
            (nowMs - item.snap.lastKillAtMs <= 1600 ||
              nowMs - item.snap.lastDamageDealtAtMs <= 1600),
        )
        .sort((a, b) => {
          const aKill = nowMs - a.snap.lastKillAtMs <= 1600 ? 0 : 1;
          const bKill = nowMs - b.snap.lastKillAtMs <= 1600 ? 0 : 1;
          if (aKill !== bKill) return aKill - bKill;
          return a.dist - b.dist;
        })[0];

      nextTracker.observedKillerSteamId64 = killerCandidate?.steamId64 ?? null;
    }
  } else {
    nextTracker.observedDiedAtMs = null;
    nextTracker.observedKillerSteamId64 = null;
    nextTracker.lastObservedDeathPos = null;
  }

  const liveRoundElapsedSec =
    live.round.phase === 'live' && nextTracker.roundStartedAtMs > 0
      ? Math.max(0, (nowMs - nextTracker.roundStartedAtMs) / 1000)
      : null;

  const observedInOneVsOne = Boolean(
    live.round.phase === 'live' &&
      aliveCtCount === 1 &&
      aliveTCount === 1 &&
      currObserved &&
      alivePlayersNow.some((p) => p.steamId64 === currObserved),
  );

  const candidates = scoreSmartObserverCandidates(live, config, {
    nowMs,
    snapshots: nextSnapshots,
    killerFollowSteamId64: isObservedDead ? nextTracker.observedKillerSteamId64 : null,
    deathPos: isObservedDead ? nextTracker.lastObservedDeathPos : null,
    recentDeaths: nextRecentDeaths,
    clutchJustStarted,
    roundElapsedSec: liveRoundElapsedSec,
    observedInOneVsOne,
  });

  const nonExcludedCandidates = candidates.filter((c) => !c.isExcluded);
  const topCandidate = nonExcludedCandidates[0] ?? candidates[0] ?? null;
  const observedCandidate =
    candidates.find((c) => c.steamId64 === live.focusedSteamId64) ?? null;
  const activeDuelAlert = detectActiveDuelAlert(candidates);

  const mapPresets = getFreezetimePresetsForMap(live.map.name, config.customFreezetimePresets);
  const spatialPoints: SpatialPlayerPoint[] = alivePlayersNow.map((p) => ({
    steamId64: p.steamId64,
    teamSide: p.teamSide,
    position: p.position,
    hasBomb: p.hasBomb,
    isAwp: isSniperWeapon(p.activeWeapon || ''),
  }));
  const liveStackUsedSet = new Set(
    isNewRound ? [] : tracker.liveStackCamUsedPresetIds ?? [],
  );
  if (isNewRound) {
    nextTracker.liveStackCamActive = false;
    nextTracker.liveStackCamStartedAtMs = 0;
    nextTracker.liveStackCamPresetId = null;
    nextTracker.liveStackCamLabel = null;
    nextTracker.liveStackCamCooldownUntilMs = 0;
    nextTracker.liveStackCamUsedPresetIds = [];
    nextTracker.liveStackCamReturnGraceUntilMs = 0;
    nextTracker.freezetimeUsedPresetIds = [];
    nextTracker.freezetimeCamStepCount = 0;
    nextTracker.freezetimeCamLastSwitchAtMs = 0;
    nextTracker.combatLockoutUntilMs = 0;
    nextTracker.combatLockStartedAtMs = 0;
    nextTracker.freezetimeRoundRobinIndex = 0;
    nextTracker.freezetimeRoundRobinLastSwitchAtMs = 0;
  }
  if (live.round.phase !== 'freezetime') {
    nextTracker.freezetimeRoundRobinLastSwitchAtMs = 0;
  }

  const cuedMapCam = findCuedStackCamForPlayers({
    players: spatialPoints,
    presets: mapPresets,
    allowSpawnPresets: live.round.phase === 'freezetime',
    focusBias: config.focusBias,
    excludePresetIds: live.round.phase === 'live' ? liveStackUsedSet : undefined,
    minStackCount: live.round.phase === 'freezetime' ? 2 : 3,
    minFramedCount: live.round.phase === 'freezetime' ? 2 : 3,
  });

  // Detect manual observer switch in CS2/CS:GO (only mid-round, outside round-start resets, pauses, stack-cam returns, or recent auto commands)
  const prevObservedStillAlive =
    Boolean(prevObserved) && candidates.some((c) => c.steamId64 === prevObserved);
  const inRoundStartResetWindow =
    live.round.phase !== 'live' ||
    isMatchPaused ||
    tracker.pauseCamActive ||
    Boolean(tracker.liveStackCamActive) ||
    nowMs < (tracker.liveStackCamReturnGraceUntilMs ?? 0) ||
    isNewRound ||
    nowMs - nextTracker.roundStartedAtMs < 2000;
  const wasRecentAutoCommandTarget = Boolean(
    currObserved &&
      ((tracker.lastCommandedSteamId64 === currObserved &&
        nowMs - tracker.lastCommandedAtMs < 4500) ||
        prevRecentAuto.some((entry) => entry.steamId64 === currObserved)),
  );

  if (
    config.mode === 'AUTO' &&
    config.manualOverridePauseSec > 0 &&
    activeObserverStrategy !== 'PRE_SCRIPTED' &&
    !inRoundStartResetWindow &&
    !isObservedDead &&
    prevObserved &&
    currObserved &&
    currObserved !== prevObserved &&
    prevObservedStillAlive &&
    !wasRecentAutoCommandTarget
  ) {
    nextTracker.manualOverrideUntilMs = Math.max(
      nextTracker.manualOverrideUntilMs,
      nowMs + config.manualOverridePauseSec * 1000,
    );
    nextTracker.manualOverrideSetAtMs = nowMs;
    nextTracker.manualOverrideIsExplicit = false;
  }

  if (nowMs >= nextTracker.manualOverrideUntilMs) {
    nextTracker.manualOverrideIsExplicit = false;
  }

  nextTracker.lastObservedSteamId64 = currObserved;
  nextTracker.observedSinceMs =
    currObserved && currObserved === prevObserved && (tracker.observedSinceMs ?? 0) > 0
      ? tracker.observedSinceMs
      : currObserved
      ? nowMs
      : 0;

  const manualOverrideRemainingMs = Math.max(0, nextTracker.manualOverrideUntilMs - nowMs);
  const manualOverrideRemainingSec = Number((manualOverrideRemainingMs / 1000).toFixed(1));
  const manualOverrideAgeMs =
    nextTracker.manualOverrideSetAtMs > 0 ? Math.max(0, nowMs - nextTracker.manualOverrideSetAtMs) : Infinity;

  const timeSinceLastSwitchMs = Math.max(0, nowMs - tracker.lastSwitchAtMs);
  const minHoldMs = Math.max(500, config.minHoldSec * 1000);
  const holdElapsedSec = Number((Math.min(timeSinceLastSwitchMs, minHoldMs) / 1000).toFixed(1));
  const holdRequiredSec = Number((minHoldMs / 1000).toFixed(1));
  const holdProgressPct = Math.min(100, Math.round((timeSinceLastSwitchMs / minHoldMs) * 100));

  const currentScore = observedCandidate?.score ?? 0;
  const scoreDelta = topCandidate ? topCandidate.score - currentScore : 0;
  const observedSnap = observedCandidate ? nextSnapshots[observedCandidate.steamId64] : undefined;
  const executeHandoffTransfer = Boolean(
    topCandidate &&
      topCandidate.steamId64 !== currObserved &&
      topCandidate.scoreBreakdown.some((item) => item.label === 'Execute Entry Handoff'),
  );
  if (
    config.enableCombatLock &&
    live.round.phase === 'live' &&
    observedRawPlayer &&
    !isObservedDead &&
    observedSnap &&
    !executeHandoffTransfer
  ) {
    const firedThisTick = observedSnap.lastFiredAtMs === nowMs;
    const damagedThisTick = observedSnap.lastDamageTakenAtMs === nowMs;
    const travelingOwnedGrenade = hasTravelingOwnedGrenade(
      observedRawPlayer,
      live.grenades ?? [],
    );
    if (firedThisTick || damagedThisTick || travelingOwnedGrenade) {
      nextTracker.combatLockoutUntilMs = nowMs + COMBAT_EXTENSION_MS;
    }
  } else if (isObservedDead || live.round.phase !== 'live') {
    nextTracker.combatLockoutUntilMs = 0;
  }

  const observedConfirmedHitExchange = Boolean(
    observedSnap &&
      ((observedSnap.lastDamageDealtAtMs > 0 && nowMs - observedSnap.lastDamageDealtAtMs <= COMBAT_LOCK_WINDOW_MS) ||
        (observedSnap.lastDamageTakenAtMs > 0 && nowMs - observedSnap.lastDamageTakenAtMs <= COMBAT_LOCK_WINDOW_MS)),
  );
  const topActiveDuelChallenger = Boolean(
    topCandidate &&
      (topCandidate.isInCombat || topCandidate.tags.includes('HOT HAND')) &&
      scoreDelta >= Math.max(20, config.switchMargin * 2 - 2),
  );
  const stalePrefireBreak = Boolean(
    !observedConfirmedHitExchange &&
      (observedCandidate?.nearestEnemyDist ?? 9999) > 900 &&
      topActiveDuelChallenger,
  );
  const topIsBombOrClutchStartEmergency = Boolean(
    topCandidate &&
      (topCandidate.tags.includes('DEFUSING') ||
        topCandidate.tags.includes('PLANTING') ||
        (topCandidate.tags.includes('CLUTCH') && clutchJustStarted)),
  );
  const rawCombatLockActive = Boolean(
    config.enableCombatLock &&
      observedCandidate &&
      (observedCandidate.isInCombat || nowMs < (nextTracker.combatLockoutUntilMs ?? 0)) &&
      !isObservedDead &&
      !topIsBombOrClutchStartEmergency &&
      !topCandidate?.isPinned &&
      !stalePrefireBreak &&
      !executeHandoffTransfer,
  );
  const prevCombatLockStart =
    currObserved && currObserved === prevObserved ? tracker.combatLockStartedAtMs ?? 0 : 0;
  const effectiveCombatLockStart = rawCombatLockActive
    ? prevCombatLockStart > 0
      ? prevCombatLockStart
      : nowMs
    : 0;
  const combatLockHeldMs =
    effectiveCombatLockStart > 0 ? Math.max(0, nowMs - effectiveCombatLockStart) : 0;
  const combatLockTimedOut =
    rawCombatLockActive &&
    !observedConfirmedHitExchange &&
    ((combatLockHeldMs >= 3600 && scoreDelta >= Math.max(8, config.switchMargin)) ||
      (combatLockHeldMs >= 5500 && scoreDelta >= 4));
  if (combatLockTimedOut) {
    nextTracker.combatLockoutUntilMs = 0;
    nextTracker.combatLockStartedAtMs = 0;
  } else {
    nextTracker.combatLockStartedAtMs = effectiveCombatLockStart;
  }
  const combatLockActive = rawCombatLockActive && !combatLockTimedOut;

  // Context-Aware Camera Persistence: know when to stay glued to a star riding momentum or 1vX clutch
  const observedClutchHoldActive = Boolean(
    live.round.phase === 'live' &&
      !isObservedDead &&
      observedCandidate &&
      observedCandidate.tags.includes('CLUTCH'),
  );
  const observedStarMomentumActive = Boolean(
    live.round.phase === 'live' &&
      !isObservedDead &&
      observedCandidate?.isStarMomentum &&
      !executeHandoffTransfer,
  );
  const persistenceMode: SmartObserverDecision['persistenceMode'] = combatLockActive
    ? 'COMBAT_LOCK'
    : observedClutchHoldActive
    ? 'CLUTCH_HOLD'
    : observedStarMomentumActive
    ? 'STAR_MOMENTUM'
    : 'PROACTIVE_READY';

  const executedSet = new Set(nextTracker.executedDemoCutIds ?? []);
  const nextPlannedCut =
    matchedDemoRound && nextDemoClock
      ? matchedDemoRound.cuts.find(
          (c) => !executedSet.has(c.id) && c.triggerAtLiveSec > nextDemoClock.liveElapsedSec,
        ) ?? null
      : null;

  const recordAutoSwitch = (steamId64: string | null) => {
    nextTracker.lastSwitchAtMs = nowMs;
    nextTracker.lastCommandedAtMs = nowMs;
    nextTracker.pendingSwitchSteamId64 = null;
    nextTracker.pendingSwitchArmedAtMs = 0;
    if (currObserved && steamId64 && currObserved !== steamId64 && !isObservedDead) {
      nextTracker.recentDepartedSteamIds = [
        ...(nextTracker.recentDepartedSteamIds ?? []).filter((e) => e.steamId64 !== currObserved),
        { steamId64: currObserved, atMs: nowMs },
      ].slice(-6);
    }
    if (steamId64) {
      nextTracker.lastCommandedSteamId64 = steamId64;
      nextTracker.recentAutoSteamIds = [
        ...(nextTracker.recentAutoSteamIds ?? []).filter((e) => e.steamId64 !== steamId64),
        { steamId64, atMs: nowMs },
      ].slice(-6);
    }
  };

  const makeDecision = (
    overrides: Partial<SmartObserverDecision> & { statusLabel: string },
  ): SmartObserverDecision => ({
    candidates,
    topCandidate,
    observedCandidate,
    commandToSend: null,
    commandReason: null,
    commandSource: null,
    manualOverrideRemainingSec,
    holdElapsedSec,
    holdRequiredSec,
    holdProgressPct,
    scoreDeltaToTop: scoreDelta,
    combatLockActive,
    persistenceMode,
    activeDuelAlert,
    cuedMapCam,
    activeMapCamPresetId: nextTracker.liveStackCamActive
      ? nextTracker.liveStackCamPresetId ?? null
      : nextTracker.pauseCamActive ||
        (live.round.phase === 'freezetime' && nextTracker.freezetimeCamTriggeredRoundKey === roundKey)
      ? nextTracker.lastFreezetimePresetId ?? null
      : null,
    activeObserverStrategy,
    demoClockSec: nextDemoClock ? nextDemoClock.liveElapsedSec : null,
    activeDemoRoundNumber: matchedDemoRound ? matchedDemoRound.roundNumber : null,
    nextPlannedCut,
    nextTracker,
    ...overrides,
  });

  // Mode: OFF
  if (config.mode === 'OFF') {
    return makeDecision({
      manualOverrideRemainingSec: 0,
      statusLabel: 'Smart Observer Off',
    });
  }

  // Mode: SUGGEST (never dispatches commands automatically)
  if (config.mode === 'SUGGEST') {
    return makeDecision({
      manualOverrideRemainingSec: 0,
      statusLabel: topCandidate
        ? `Suggesting [${topCandidate.specSlot}] ${topCandidate.name} (${topCandidate.reasonSummary})`
        : 'Suggest Mode · Awaiting Alive Players',
    });
  }

  // Guard: never fire auto-switches during warmup, gameover, or intermission map phases
  // (players respawn/disconnect mid-tick, causing observer commands to detach into world origin).
  const rawMapPhase = (live.map.phase ?? '').toLowerCase();
  if (rawMapPhase === 'warmup' || rawMapPhase === 'gameover' || rawMapPhase === 'intermission') {
    nextTracker.pendingSwitchSteamId64 = null;
    nextTracker.pendingSwitchArmedAtMs = 0;
    nextTracker.observedDiedAtMs = null;
    return makeDecision({
      statusLabel:
        rawMapPhase === 'warmup'
          ? 'Warmup · Auto-Switch Paused'
          : 'Match Intermission · Auto-Switch Paused',
    });
  }

  // Mode: AUTO — Cinematic Match Pause / Timeout Camera handling (rotates scenic map angles while paused)
  if (config.cinematicPause && isMatchPaused) {
    const presets = getFreezetimePresetsForMap(live.map.name, config.customFreezetimePresets);
    const rotateMs = Math.max(3000, Math.round((config.pauseCamRotateSec ?? 8) * 1000));
    const enteringPause = !nextTracker.pauseCamActive;
    const dueForRotation =
      nextTracker.pauseCamActive &&
      presets.length > 1 &&
      nowMs - nextTracker.pauseCamLastSwitchAtMs >= rotateMs;

    if ((enteringPause || dueForRotation) && presets.length > 0) {
      const nextAngleIndex = enteringPause
        ? Math.abs(live.map.round) % presets.length
        : (nextTracker.pauseCamAngleIndex + 1) % presets.length;
      const preset = presets[nextAngleIndex];
      nextTracker.pauseCamActive = true;
      nextTracker.pauseCamAngleIndex = nextAngleIndex;
      nextTracker.pauseCamLastSwitchAtMs = nowMs;
      nextTracker.lastFreezetimePresetId = preset.id;
      nextTracker.lastSwitchAtMs = nowMs;
      const xrayPrefix = config.autoXray ? 'spec_show_xray 0; ' : '';
      return makeDecision({
        commandToSend: buildFreeRoamGotoCommand(preset.specGotoArgs, isCsgoLegacy, xrayPrefix),
        commandReason: `Match Pause Cam: ${preset.label}`,
        commandSource: 'freezetime',
        statusLabel: `Match Pause Cam · ${preset.label}`,
      });
    }

    nextTracker.pauseCamActive = true;
    return makeDecision({
      statusLabel: 'Match Pause Cam Active',
    });
  }

  // Mode: AUTO — Pre-Analysed Demo Timeline Sync Mode
  if (activeObserverStrategy === 'PRE_SCRIPTED' && matchedDemoRound && nextDemoClock) {
    // 1. Respect operator's manual round target lock (unless locked player died -> fall back cleanly)
    if (matchedDemoRound.manualOverride) {
      const ov = matchedDemoRound.manualOverride;
      const resolvedOv = resolveLivePlayerForDemoTarget(
        live.players,
        ov.targetSteamId64,
        ov.targetName,
        ov.targetSlot,
      );
      const ovAlive = !resolvedOv.player || (resolvedOv.player.isAlive && resolvedOv.player.hp > 0);
      if (ovAlive) {
        const alreadyWatchingOv =
          resolvedOv.player && currObserved === resolvedOv.player.steamId64;
        if (!alreadyWatchingOv && nowMs - tracker.lastCommandedAtMs >= 900) {
          recordAutoSwitch(resolvedOv.player?.steamId64 ?? ov.targetSteamId64);
          return makeDecision({
            commandToSend: `spec_player ${resolvedOv.slot}`,
            commandReason: `Round ${matchedDemoRound.roundNumber} Locked -> [${resolvedOv.slot}] ${ov.targetName}`,
            commandSource: 'smart_observer',
            statusLabel: `Timeline Lock -> [${resolvedOv.slot}] ${ov.targetName}`,
          });
        }
        return makeDecision({
          statusLabel: `Timeline Locked · R${matchedDemoRound.roundNumber} [${resolvedOv.slot}] ${ov.targetName}`,
        });
      }
    }

    // 2. Check all scheduled timeline cuts whose triggerAtLiveSec <= playback clock
    const dueCuts = matchedDemoRound.cuts
      .filter((c) => !executedSet.has(c.id) && c.triggerAtLiveSec <= nextDemoClock.liveElapsedSec)
      .sort((a, b) => a.triggerAtLiveSec - b.triggerAtLiveSec);

    if (dueCuts.length > 0) {
      // Mark all obsolete earlier due cuts executed, and dispatch only the latest due cut
      for (const c of dueCuts) {
        executedSet.add(c.id);
      }
      nextTracker.executedDemoCutIds = Array.from(executedSet);

      const latestCut = dueCuts[dueCuts.length - 1];

      if (latestCut.kind === 'FREEZETIME_CAM') {
        if (config.cinematicFreezetime) {
          const xrayPrefix = config.autoXray ? 'spec_show_xray 0; ' : '';
          nextTracker.freezetimeCamTriggeredRoundKey = roundKey;
          recordAutoSwitch(null);
          return makeDecision({
            commandToSend: `${xrayPrefix}${normalizeFreeRoamSpecModeCommand(latestCut.command, isCsgoLegacy)}`,
            commandReason: `Demo R${matchedDemoRound.roundNumber}: ${latestCut.reason}`,
            commandSource: 'freezetime',
            statusLabel: `Demo Freezetime · ${latestCut.targetName}`,
          });
        }
      } else if (latestCut.kind === 'QUEUED_CAM_ANGLE') {
        const xrayPrefix = config.autoXray ? 'spec_show_xray 0; ' : '';
        recordAutoSwitch(null);
        return makeDecision({
          commandToSend: `${xrayPrefix}${normalizeFreeRoamSpecModeCommand(latestCut.command, isCsgoLegacy)}`,
          commandReason: `Queued Cam ${latestCut.displayClock} -> ${latestCut.targetName} (${latestCut.reason})`,
          commandSource: 'smart_observer',
          statusLabel: `Queued Cam · ${latestCut.targetName}`,
        });
      } else {
        const resolved = resolveLivePlayerForDemoTarget(
          live.players,
          latestCut.targetSteamId64,
          latestCut.targetName,
          latestCut.targetSlot,
        );
        const isAliveTarget =
          !resolved.player || (resolved.player.isAlive && resolved.player.hp > 0);
        if (isAliveTarget) {
          recordAutoSwitch(resolved.player?.steamId64 ?? latestCut.targetSteamId64 ?? null);
          return makeDecision({
            commandToSend: `spec_player ${resolved.slot}`,
            commandReason: `Demo ${latestCut.displayClock} -> [${resolved.slot}] ${latestCut.targetName} (${latestCut.reason})`,
            commandSource:
              latestCut.kind === 'OPENING_DUELIST' ? 'freezetime' : 'smart_observer',
            statusLabel: `Demo Cut ${latestCut.displayClock} -> ${latestCut.targetName} (slot ${resolved.slot})`,
          });
        }
      }
    }

    // 3. Safety net in Demo Mode: if watched player died before next scheduled cut, respect deathcam handover buffer then cut to best alive player
    const sameDemoTargetCooldownMs =
      tracker.lastCommandedSteamId64 === topCandidate?.steamId64 ? 400 : 0;
    const demoInRoundEnd =
      live.round.phase === 'over' ||
      (live.round.phase === 'live' &&
        Number.isFinite(live.round.phaseEndsInSec) &&
        live.round.phaseEndsInSec > 0 &&
        live.round.phaseEndsInSec <= 4.0);
    const demoDeathBufferMs =
      demoInRoundEnd || !observedRawPlayer ? 0 : Math.max(0, config.deathLingerMs);
    const demoDeadForMs =
      nextTracker.observedDiedAtMs !== null
        ? nowMs - nextTracker.observedDiedAtMs
        : demoDeathBufferMs;
    if (isObservedDead && topCandidate && nowMs - tracker.lastCommandedAtMs >= sameDemoTargetCooldownMs) {
      if (demoDeathBufferMs <= 0 || demoDeadForMs >= demoDeathBufferMs) {
        recordAutoSwitch(topCandidate.steamId64);
        nextTracker.observedDiedAtMs = null;
        return makeDecision({
          commandToSend: `spec_player ${topCandidate.specSlot}`,
          commandReason: `Demo Death Fallback -> [${topCandidate.specSlot}] ${topCandidate.name}`,
          commandSource: 'smart_observer',
          statusLabel: `Switched -> [${topCandidate.specSlot}] ${topCandidate.name}`,
        });
      }
      return makeDecision({
        statusLabel: 'Deathcam Handover...',
      });
    }

    if (nextPlannedCut) {
      const waitSec = Math.max(
        0.1,
        nextPlannedCut.triggerAtLiveSec - nextDemoClock.liveElapsedSec,
      ).toFixed(1);
      return makeDecision({
        statusLabel: `Pre-Scripted R${matchedDemoRound.roundNumber} · Next: ${nextPlannedCut.targetName} (${nextPlannedCut.reason}) in ${waitSec}s`,
      });
    }

    return makeDecision({
      statusLabel: `Pre-Scripted R${matchedDemoRound.roundNumber} · ${nextDemoClock.liveElapsedSec.toFixed(1)}s`,
    });
  }

  // Mode: AUTO — Pause / Timeout just ended -> either hand off to freezetime cam or cut back to POV
  if (nextTracker.pauseCamActive && !isMatchPaused) {
    nextTracker.pauseCamActive = false;
    nextTracker.pauseCamLastSwitchAtMs = 0;
    const keepFreezetimeScenic =
      config.cinematicFreezetime &&
      live.round.phase === 'freezetime' &&
      live.round.phaseEndsInSec > config.freezetimeCutBackSec;
    if (keepFreezetimeScenic) {
      nextTracker.freezetimeCamTriggeredRoundKey = roundKey;
    } else {
      if (live.round.phase === 'freezetime') {
        nextTracker.freezetimeCamTriggeredRoundKey = roundKey;
        nextTracker.freezetimeCutBackDoneRoundKey = roundKey;
      }
      if (topCandidate) {
        recordAutoSwitch(topCandidate.steamId64);
        return makeDecision({
          commandToSend: `spec_player ${topCandidate.specSlot}`,
          commandReason: `Pause Ended -> [${topCandidate.specSlot}] ${topCandidate.name}`,
          commandSource: 'freezetime',
          statusLabel: `Pause Ended · ${topCandidate.name}`,
        });
      }
    }
  }

  // Mode: AUTO — Cinematic Freezetime Camera handling (creative multi-angle cycling across teams & callouts)
  if (config.cinematicFreezetime && live.round.phase === 'freezetime') {
    const remainingSec = live.round.phaseEndsInSec;
    const cycleSec = config.freezetimeCycleSec ?? 4.0;
    const isInitialTrigger =
      remainingSec > config.freezetimeCutBackSec &&
      nextTracker.freezetimeCamTriggeredRoundKey !== roundKey &&
      mapPresets.length > 0;
    const dueForCycle =
      cycleSec >= 2.5 &&
      remainingSec > config.freezetimeCutBackSec + 1.8 &&
      nextTracker.freezetimeCamTriggeredRoundKey === roundKey &&
      nextTracker.freezetimeCutBackDoneRoundKey !== roundKey &&
      mapPresets.length > 1 &&
      (nextTracker.freezetimeCamStepCount ?? 1) < 4 &&
      nowMs - (nextTracker.freezetimeCamLastSwitchAtMs ?? 0) >= cycleSec * 1000;

    if (isInitialTrigger || dueForCycle) {
      const stepIndex = isInitialTrigger ? 0 : nextTracker.freezetimeCamStepCount ?? 1;
      const usedInRound = new Set(
        isInitialTrigger ? [] : nextTracker.freezetimeUsedPresetIds ?? [],
      );
      const picked = pickCreativeFreezetimeCamPreset({
        presets: mapPresets,
        players: spatialPoints,
        roundNumber: live.map.round,
        stepIndex,
        usedIdsInRound: usedInRound,
        recentIds: nextTracker.recentFreezetimePresetIds ?? [],
      });
      if (picked) {
        usedInRound.add(picked.preset.id);
        nextTracker.freezetimeCamTriggeredRoundKey = roundKey;
        nextTracker.freezetimeCamLastSwitchAtMs = nowMs;
        nextTracker.freezetimeCamStepCount = stepIndex + 1;
        nextTracker.freezetimeUsedPresetIds = Array.from(usedInRound);
        nextTracker.recentFreezetimePresetIds = [
          ...(nextTracker.recentFreezetimePresetIds ?? []).filter((id) => id !== picked.preset.id),
          picked.preset.id,
        ].slice(-8);
        nextTracker.lastFreezetimePresetId = picked.preset.id;
        nextTracker.lastSwitchAtMs = nowMs;
        const xrayPrefix = config.autoXray ? 'spec_show_xray 0; ' : '';
        return makeDecision({
          commandToSend: buildFreeRoamGotoCommand(
            picked.preset.specGotoArgs,
            isCsgoLegacy,
            xrayPrefix,
          ),
          commandReason: `Freezetime Cam (${stepIndex + 1}): ${picked.reason}`,
          commandSource: 'freezetime',
          statusLabel: `Freezetime Cam (${stepIndex + 1}) · ${picked.reason}`,
        });
      }
    }

    if (
      remainingSec <= config.freezetimeCutBackSec &&
      nextTracker.freezetimeCamTriggeredRoundKey === roundKey &&
      nextTracker.freezetimeCutBackDoneRoundKey !== roundKey &&
      topCandidate
    ) {
      nextTracker.freezetimeCutBackDoneRoundKey = roundKey;
      recordAutoSwitch(topCandidate.steamId64);
      return makeDecision({
        commandToSend: `spec_player ${topCandidate.specSlot}`,
        commandReason: `Freezetime Cut-Back -> [${topCandidate.specSlot}] ${topCandidate.name}`,
        commandSource: 'freezetime',
        statusLabel: `Cutting to [${topCandidate.specSlot}] ${topCandidate.name}`,
      });
    }

    return makeDecision({
      statusLabel: nextTracker.lastFreezetimePresetId
        ? `Freezetime Cam Active (${nextTracker.freezetimeCamStepCount ?? 1})`
        : 'Freezetime Camera Active',
    });
  }

  // Mode: AUTO — Freezetime 3.0s Player Round-Robin Scheduler (when Cinematic Freezetime is OFF)
  if (!config.cinematicFreezetime && live.round.phase === 'freezetime' && nonExcludedCandidates.length > 0) {
    if (topCandidate?.isPinned) {
      if (currObserved !== topCandidate.steamId64 && nowMs - tracker.lastCommandedAtMs >= 500) {
        recordAutoSwitch(topCandidate.steamId64);
        return makeDecision({
          commandToSend: `spec_player ${topCandidate.specSlot}`,
          commandReason: `Pinned Freezetime POV -> [${topCandidate.specSlot}] ${topCandidate.name}`,
          commandSource: 'freezetime',
          statusLabel: `Pinned -> [${topCandidate.specSlot}] ${topCandidate.name}`,
        });
      }
      return makeDecision({
        statusLabel: `Pinned Freezetime · [${topCandidate.specSlot}] ${topCandidate.name}`,
      });
    }

    const lastRrMs = nextTracker.freezetimeRoundRobinLastSwitchAtMs ?? 0;
    const isInitialRr = lastRrMs === 0;
    const isDetachedInFreezetime =
      !currObserved && nowMs - tracker.lastCommandedAtMs >= 900;
    const dueForRr =
      nonExcludedCandidates.length > 1 &&
      nowMs - lastRrMs >= FREEZETIME_ROUND_ROBIN_INTERVAL_MS;

    if (isInitialRr || isDetachedInFreezetime || dueForRr) {
      const nextIdx =
        isInitialRr || isDetachedInFreezetime
          ? (nextTracker.freezetimeRoundRobinIndex ?? 0) % nonExcludedCandidates.length
          : ((nextTracker.freezetimeRoundRobinIndex ?? 0) + 1) % nonExcludedCandidates.length;
      const target = nonExcludedCandidates[nextIdx];
      nextTracker.freezetimeRoundRobinIndex = nextIdx;
      nextTracker.freezetimeRoundRobinLastSwitchAtMs = nowMs;
      if (target && target.steamId64 !== currObserved) {
        recordAutoSwitch(target.steamId64);
        return makeDecision({
          commandToSend: `spec_player ${target.specSlot}`,
          commandReason: `Freezetime Round-Robin (${nextIdx + 1}/${nonExcludedCandidates.length}) -> [${target.specSlot}] ${target.name}`,
          commandSource: 'freezetime',
          statusLabel: `Freezetime Round-Robin · [${target.specSlot}] ${target.name}`,
        });
      }
    }

    const currentIdx = (nextTracker.freezetimeRoundRobinIndex ?? 0) % nonExcludedCandidates.length;
    const activeTarget = nonExcludedCandidates[currentIdx] ?? topCandidate;
    return makeDecision({
      statusLabel: activeTarget
        ? `Freezetime Round-Robin · [${activeTarget.specSlot}] ${activeTarget.name}`
        : 'Freezetime Round-Robin',
    });
  }

  // If freezetime ended without hitting the cutback window, ensure we return to first-person POV once live starts
  const needsLiveCutBackFromFreezetime =
    config.cinematicFreezetime &&
    live.round.phase === 'live' &&
    nextTracker.freezetimeCamTriggeredRoundKey === roundKey &&
    nextTracker.freezetimeCutBackDoneRoundKey !== roundKey;

  if (needsLiveCutBackFromFreezetime && topCandidate) {
    nextTracker.freezetimeCutBackDoneRoundKey = roundKey;
    recordAutoSwitch(topCandidate.steamId64);
    return makeDecision({
      commandToSend: `spec_player ${topCandidate.specSlot}`,
      commandReason: `Round Live Cut-Back -> [${topCandidate.specSlot}] ${topCandidate.name}`,
      commandSource: 'freezetime',
      statusLabel: `Live Cut-Back · ${topCandidate.name}`,
    });
  }

  if (!topCandidate) {
    return makeDecision({
      statusLabel: 'Auto-Switch Armed · Waiting for Alive Players',
    });
  }

  // Strict active round phase guard: live POV auto-switching only runs during active live
  // (including post-plant/defuse) or round-over survivor states.
  if (live.round.phase !== 'live' && live.round.phase !== 'over') {
    nextTracker.pendingSwitchSteamId64 = null;
    nextTracker.pendingSwitchArmedAtMs = 0;
    return makeDecision({
      statusLabel: `Round Phase (${live.round.phase || 'idle'}) · Holding POV`,
    });
  }

  // Live Round Team Stack Establishing Shot (briefly cue callout cam where 3+ Ts/CTs stack with zero active firefight)
  const hasPlayerPositions = spatialPoints.some((p) => Boolean(p.position));
  const minEnemyContactDist = candidates.reduce<number>(
    (minD, c) => (c.nearestEnemyDist !== null && c.nearestEnemyDist < minD ? c.nearestEnemyDist : minD),
    9999,
  );
  const anyActiveCombatOrUtil = candidates.some(
    (c) =>
      c.isInCombat ||
      c.tags.includes('FIRING') ||
      c.tags.includes('UTIL THROW') ||
      c.tags.includes('UTIL EXEC'),
  );
  const stackActionDangerNow = Boolean(
    hadDeathThisTick ||
      nextRecentDeaths.length > 0 ||
      isObservedDead ||
      combatLockActive ||
      activeDuelAlert !== null ||
      anyActiveCombatOrUtil ||
      topCandidate.tags.includes('DEFUSING') ||
      topCandidate.tags.includes('PLANTING') ||
      clutchJustStarted ||
      topCandidate.isPinned ||
      topCandidate.isInCombat ||
      live.round.bombState === 'planting' ||
      live.round.bombState === 'planted' ||
      live.round.bombState === 'defusing' ||
      minEnemyContactDist <= 1050,
  );

  if (nextTracker.liveStackCamActive) {
    const stackElapsedMs = Math.max(0, nowMs - (nextTracker.liveStackCamStartedAtMs ?? nowMs));
    if (
      live.round.phase !== 'live' ||
      stackActionDangerNow ||
      manualOverrideRemainingMs > 0 ||
      stackElapsedMs >= 3200
    ) {
      nextTracker.liveStackCamActive = false;
      nextTracker.liveStackCamCooldownUntilMs = nowMs + 18_000;
      nextTracker.liveStackCamReturnGraceUntilMs = nowMs + 2500;
      nextTracker.liveStackCamPresetId = null;
      const endedLabel = nextTracker.liveStackCamLabel ?? 'Stack Cam';
      nextTracker.liveStackCamLabel = null;
      recordAutoSwitch(topCandidate.steamId64);
      return makeDecision({
        commandToSend: `spec_player ${topCandidate.specSlot}`,
        commandReason: `${endedLabel} -> [${topCandidate.specSlot}] ${topCandidate.name}`,
        commandSource: 'stack_cam',
        statusLabel: `Stack Cut-Back -> [${topCandidate.specSlot}] ${topCandidate.name}`,
      });
    }
    const remSec = Math.max(0.1, (3200 - stackElapsedMs) / 1000).toFixed(1);
    return makeDecision({
      statusLabel: `Stack Cam · ${nextTracker.liveStackCamLabel ?? 'Callout'} (${remSec}s)`,
    });
  }

  if (
    config.cinematicStackCams === true &&
    live.round.phase === 'live' &&
    hasPlayerPositions &&
    Boolean(observedRawPlayer && !isObservedDead) &&
    !stackActionDangerNow &&
    minEnemyContactDist > 1100 &&
    manualOverrideRemainingMs === 0 &&
    timeSinceLastSwitchMs >= 1500 &&
    nowMs >= (nextTracker.liveStackCamCooldownUntilMs ?? 0) &&
    (liveRoundElapsedSec === null || liveRoundElapsedSec >= 4.5) &&
    cuedMapCam &&
    !cuedMapCam.isSpawn &&
    cuedMapCam.stackCount >= 3 &&
    cuedMapCam.framedCount >= 3
  ) {
    nextTracker.liveStackCamActive = true;
    nextTracker.liveStackCamStartedAtMs = nowMs;
    nextTracker.liveStackCamPresetId = cuedMapCam.preset.id;
    nextTracker.liveStackCamLabel = `${cuedMapCam.teamSide} Stack · ${cuedMapCam.preset.label}`;
    nextTracker.liveStackCamUsedPresetIds = [
      ...(nextTracker.liveStackCamUsedPresetIds ?? []).filter((id) => id !== cuedMapCam.preset.id),
      cuedMapCam.preset.id,
    ];
    nextTracker.lastSwitchAtMs = nowMs;
    nextTracker.lastCommandedAtMs = nowMs;
    const xrayPrefix = config.autoXray ? 'spec_show_xray 1; ' : '';
    return makeDecision({
      commandToSend: buildFreeRoamGotoCommand(
        cuedMapCam.preset.specGotoArgs,
        isCsgoLegacy,
        xrayPrefix,
      ),
      commandReason: `${cuedMapCam.teamSide} Stack (${cuedMapCam.stackCount}) -> ${cuedMapCam.preset.label}`,
      commandSource: 'stack_cam',
      statusLabel: `Stack Cam · ${cuedMapCam.teamSide} (${cuedMapCam.stackCount}) @ ${cuedMapCam.preset.label}`,
    });
  }

  // Live Reactive Stagnation / Idle Breaker: if holding a passive non-combat POV for >= 6s
  // (or >= 7.5s even with a nearby wall-separated opponent without action), rotate smoothly
  // to another active player so Smart Observer never sticks on 1 POV too long
  const observedRecentAction = Boolean(
    observedSnap &&
      ((observedSnap.lastFiredAtMs > 0 && nowMs - observedSnap.lastFiredAtMs <= 3500) ||
        (observedSnap.lastDamageDealtAtMs > 0 && nowMs - observedSnap.lastDamageDealtAtMs <= 4000) ||
        (observedSnap.lastDamageTakenAtMs > 0 && nowMs - observedSnap.lastDamageTakenAtMs <= 4000) ||
        (observedSnap.lastUtilThrowAtMs > 0 && nowMs - observedSnap.lastUtilThrowAtMs <= 3000)),
  );
  const idleHoldElapsedMs =
    tracker.lastSwitchAtMs > 0
      ? timeSinceLastSwitchMs
      : (nextTracker.observedSinceMs ?? 0) > 0
      ? Math.max(0, nowMs - (nextTracker.observedSinceMs ?? nowMs))
      : 0;
  const isIdleRoundStagnation =
    live.round.phase === 'live' &&
    !isObservedDead &&
    !combatLockActive &&
    !observedStarMomentumActive &&
    !observedRecentAction &&
    idleHoldElapsedMs >= 6000 &&
    !observedCandidate?.isPinned &&
    !observedCandidate?.tags.includes('DEFUSING') &&
    !observedCandidate?.tags.includes('PLANTING') &&
    !observedCandidate?.tags.includes('CLUTCH') &&
    ((observedCandidate?.nearestEnemyDist ?? 9999) > 550 || idleHoldElapsedMs >= 7500);

  if (topCandidate.steamId64 === currObserved) {
    nextTracker.pendingSwitchSteamId64 = null;
    nextTracker.pendingSwitchArmedAtMs = 0;
    if (isIdleRoundStagnation && nonExcludedCandidates.length > 1 && nowMs - tracker.lastCommandedAtMs >= 1000) {
      const departedSet = new Set(
        (nextTracker.recentDepartedSteamIds ?? []).map((entry) => entry.steamId64),
      );
      const nextActiveAlternate =
        nonExcludedCandidates.find(
          (c) => c.steamId64 !== currObserved && !departedSet.has(c.steamId64),
        ) ?? nonExcludedCandidates.find((c) => c.steamId64 !== currObserved);
      if (nextActiveAlternate && nextActiveAlternate.score >= 8) {
        recordAutoSwitch(nextActiveAlternate.steamId64);
        return makeDecision({
          commandToSend: `spec_player ${nextActiveAlternate.specSlot}`,
          commandReason: `Idle Rotation -> [${nextActiveAlternate.specSlot}] ${nextActiveAlternate.name} (${nextActiveAlternate.reasonSummary})`,
          commandSource: 'smart_observer',
          statusLabel: `Idle Rotate -> [${nextActiveAlternate.specSlot}] ${nextActiveAlternate.name}`,
        });
      }
    }
    return makeDecision({
      statusLabel: topCandidate.isPinned
        ? `Pinned on [${topCandidate.specSlot}] ${topCandidate.name}`
        : `Locked on [${topCandidate.specSlot}] ${topCandidate.name} (${topCandidate.score} pts)`,
    });
  }

  // Respect manual observer override pause:
  // - Explicit human click-to-spectate strictly holds for the full cooldown unless observed player dies or a player is pinned.
  // - Implicit GSI focus shifts yield on emergency bomb/clutch or urgent firefight after 700ms.
  const isExplicitHumanOverride = Boolean(nextTracker.manualOverrideIsExplicit);
  const canBreakManualOverrideForUrgency =
    !isExplicitHumanOverride &&
    manualOverrideAgeMs >= 700 &&
    Boolean(
      topCandidate.isEmergencyTarget ||
        (topCandidate.isInCombat && !observedCandidate?.isInCombat) ||
        scoreDelta >= Math.max(22, config.switchMargin * 2),
    );
  const isImmediateBombOrClutchInterrupt =
    !isExplicitHumanOverride &&
    Boolean(
      topCandidate.tags.includes('DEFUSING') ||
        topCandidate.tags.includes('PLANTING') ||
        clutchJustStarted,
    );
  if (
    manualOverrideRemainingMs > 0 &&
    !isObservedDead &&
    !topCandidate.isPinned &&
    !isImmediateBombOrClutchInterrupt &&
    !canBreakManualOverrideForUrgency
  ) {
    nextTracker.pendingSwitchSteamId64 = null;
    nextTracker.pendingSwitchArmedAtMs = 0;
    return makeDecision({
      statusLabel: isExplicitHumanOverride
        ? `Manual Click Hold (${manualOverrideRemainingSec}s)`
        : `Manual Override (${manualOverrideRemainingSec}s)`,
    });
  }

  // Prevent sending the exact same player switch repeatedly while closed-loop GSI verification confirms/retries it
  const inRoundEndFinalWindow =
    live.round.phase === 'over' ||
    (live.round.phase === 'live' &&
      Number.isFinite(live.round.phaseEndsInSec) &&
      live.round.phaseEndsInSec > 0 &&
      live.round.phaseEndsInSec <= 4.0);
  const sameTargetDedupeMs = isObservedDead ? (inRoundEndFinalWindow ? 350 : 450) : 950;
  if (
    tracker.lastCommandedSteamId64 === topCandidate.steamId64 &&
    nowMs - tracker.lastCommandedAtMs < sameTargetDedupeMs
  ) {
    return makeDecision({
      statusLabel: `Confirming -> ${topCandidate.name} (slot ${topCandidate.specSlot})`,
    });
  }

  // Case A: Observed player died (or observer POV dropped out of alive players) -> switch immediately or after linger
  if (isObservedDead) {
    const effectiveDeathLingerMs =
      inRoundEndFinalWindow || !observedRawPlayer ? 0 : config.deathLingerMs;
    const deadForMs =
      nextTracker.observedDiedAtMs !== null
        ? nowMs - nextTracker.observedDiedAtMs
        : effectiveDeathLingerMs;
    if (effectiveDeathLingerMs <= 0 || deadForMs >= effectiveDeathLingerMs) {
      recordAutoSwitch(topCandidate.steamId64);
      nextTracker.observedDiedAtMs = null;
      return makeDecision({
        commandToSend: `spec_player ${topCandidate.specSlot}`,
        commandReason: `POV Died -> [${topCandidate.specSlot}] ${topCandidate.name} (${topCandidate.reasonSummary})`,
        commandSource: 'smart_observer',
        statusLabel: `Switched -> [${topCandidate.specSlot}] ${topCandidate.name}`,
      });
    }
    return makeDecision({
      statusLabel: 'Holding on Frag...',
    });
  }

  // Case B: Pinned player or true Bomb/Clutch-Entry emergency interrupt (bypasses normal hold time, never interrupts an already-watched clutcher)
  const canSubHoldEmergencyCut =
    topCandidate.isPinned ||
    topCandidate.tags.includes('DEFUSING') ||
    topCandidate.tags.includes('PLANTING') ||
    (topCandidate.isEmergencyTarget && !observedCandidate?.tags.includes('CLUTCH'));
  if (canSubHoldEmergencyCut && timeSinceLastSwitchMs >= 500) {
    recordAutoSwitch(topCandidate.steamId64);
    return makeDecision({
      commandToSend: `spec_player ${topCandidate.specSlot}`,
      commandReason: topCandidate.isPinned
        ? `Pinned POV -> [${topCandidate.specSlot}] ${topCandidate.name}`
        : `Priority Interrupt: ${topCandidate.reasonSummary} ([${topCandidate.specSlot}] ${topCandidate.name})`,
      commandSource: 'smart_observer',
      statusLabel: topCandidate.isPinned
        ? `Pinned -> [${topCandidate.specSlot}] ${topCandidate.name}`
        : `Interrupt -> [${topCandidate.specSlot}] ${topCandidate.name}`,
    });
  }

  // Case B2: Active Combat Lock — never cut away while current POV is mid-spray / exchanging hits!
  if (combatLockActive) {
    return makeDecision({
      statusLabel: `Combat Lock · Holding [${observedCandidate!.specSlot}] ${observedCandidate!.name}`,
    });
  }

  // Case C: Context-Aware Proactive & Rapid Crossfire Trade Switching
  // Eliminates rigid 2.9s broadcast walls for genuine live crossfire trades, AWP intercepts, flank timings,
  // utility execute handoffs, and firefights — while staying glued to star momentum streaks & 1vX clutches!
  const observedRoundKills = observedRawPlayer?.roundKills ?? 0;
  const observedIsActivelyAnticipating = Boolean(
    observedCandidate &&
      (observedCandidate.hasAnticipatoryTrigger || observedCandidate.hasCrossfireTradeSnap),
  );
  const topIsRemoteEmergencyOverride = Boolean(
    topCandidate.isInCombat &&
      scoreDelta >= 48 &&
      (observedCandidate?.nearestEnemyDist ?? 9999) > 1250,
  );
  const observedPersistenceProtected =
    (observedStarMomentumActive || observedClutchHoldActive) && !topIsRemoteEmergencyOverride;

  // Tier 1: Rapid Crossfire Trade / Execute Entry Handoff Snap (350ms reaction floor)
  const isCrossfireTradeSnap =
    !observedPersistenceProtected &&
    Boolean(topCandidate.hasCrossfireTradeSnap) &&
    scoreDelta >= Math.max(14, config.switchMargin + 3);
  if (isCrossfireTradeSnap && timeSinceLastSwitchMs >= 350) {
    recordAutoSwitch(topCandidate.steamId64);
    return makeDecision({
      commandToSend: `spec_player ${topCandidate.specSlot}`,
      commandReason: `Crossfire Trade Snap (+${scoreDelta}) -> [${topCandidate.specSlot}] ${topCandidate.name} (${topCandidate.reasonSummary})`,
      commandSource: 'smart_observer',
      statusLabel: `Trade Snap -> [${topCandidate.specSlot}] ${topCandidate.name}`,
    });
  }

  // Tier 2: Urgent Live Firefight / Clutch / Bomb Action Snap (500ms reaction floor)
  const isUrgentCombatSnap =
    !observedPersistenceProtected &&
    Boolean(
      topCandidate.isInCombat ||
        topCandidate.isEmergencyTarget ||
        topCandidate.tags.includes('CLUTCH') ||
        topCandidate.tags.includes('BOMB'),
    ) &&
    scoreDelta >= Math.max(22, config.switchMargin * 2 - 2);
  if (isUrgentCombatSnap && timeSinceLastSwitchMs >= 500) {
    recordAutoSwitch(topCandidate.steamId64);
    return makeDecision({
      commandToSend: `spec_player ${topCandidate.specSlot}`,
      commandReason: `Urgent Action (+${scoreDelta}) -> [${topCandidate.specSlot}] ${topCandidate.name} (${topCandidate.reasonSummary})`,
      commandSource: 'smart_observer',
      statusLabel: `Action Cut -> [${topCandidate.specSlot}] ${topCandidate.name}`,
    });
  }

  // Tier 3: Anticipatory Pre-Contact Storytelling Snap (650ms floor — AWP intercept, flank timing, map control, smoke-fade, execute, converging duel)
  const isAnticipatoryBuildUpSnap =
    !observedPersistenceProtected &&
    !observedIsActivelyAnticipating &&
    Boolean(topCandidate.hasAnticipatoryTrigger) &&
    scoreDelta >= Math.max(18, Math.round(config.switchMargin * 1.5));
  if (isAnticipatoryBuildUpSnap && timeSinceLastSwitchMs >= 650) {
    recordAutoSwitch(topCandidate.steamId64);
    return makeDecision({
      commandToSend: `spec_player ${topCandidate.specSlot}`,
      commandReason: `Anticipated Play (+${scoreDelta}) -> [${topCandidate.specSlot}] ${topCandidate.name} (${topCandidate.reasonSummary})`,
      commandSource: 'smart_observer',
      statusLabel: `Anticipating -> [${topCandidate.specSlot}] ${topCandidate.name}`,
    });
  }

  // Anti-Whiplash, 1vX Clutch Tension & Star Momentum Persistence Shield
  const isReturningToRecentDeparted = Boolean(
    (nextTracker.recentDepartedSteamIds ?? []).some(
      (entry) => entry.steamId64 === topCandidate.steamId64,
    ) &&
      !topCandidate.isEmergencyTarget &&
      !topCandidate.isPinned &&
      !topCandidate.isInCombat &&
      !topCandidate.hasCrossfireTradeSnap &&
      !topCandidate.tags.includes('HOT HAND') &&
      !topCandidate.tags.includes('CLUTCH'),
  );
  const isOneVsOneClutch =
    live.round.phase === 'live' && aliveCtCount === 1 && aliveTCount === 1;
  const starMomentumMarginShield = observedPersistenceProtected
    ? observedClutchHoldActive && !isOneVsOneClutch
      ? 36
      : observedRoundKills >= 3
      ? 26
      : observedStarMomentumActive
      ? 20
      : 0
    : 0;
  const effectiveSwitchMargin =
    config.switchMargin +
    (isReturningToRecentDeparted ? 14 : 0) +
    (isOneVsOneClutch && !topCandidate.isInCombat && !topCandidate.isEmergencyTarget ? 12 : 0) +
    starMomentumMarginShield;
  const effectiveHoldMs = observedPersistenceProtected
    ? Math.max(
        minHoldMs,
        observedClutchHoldActive ? 4500 : observedRoundKills >= 3 ? 5200 : 4200,
      )
    : minHoldMs;

  // Queued-Target Commitment: if a challenger was already visibly queued ("Switching to X in Y sec")
  // and the hold countdown expired, execute decisively if it still leads current POV (don't silently stall on minor jitter)
  const queuedTargetId = tracker.pendingSwitchSteamId64 ?? null;
  const queuedCandidate = queuedTargetId
    ? nonExcludedCandidates.find((c) => c.steamId64 === queuedTargetId && c.steamId64 !== currObserved) ?? null
    : null;
  const queuedConfirmMargin = Math.max(2, Math.floor(config.switchMargin * 0.4));

  // Case D: Routine priority upgrade after effectiveHoldMs + effective score margin (or committed queued countdown expiry)
  if (
    timeSinceLastSwitchMs >= effectiveHoldMs &&
    (scoreDelta >= effectiveSwitchMargin ||
      (queuedCandidate !== null &&
        !observedPersistenceProtected &&
        !observedCandidate?.isPinned &&
        !observedCandidate?.tags.includes('DEFUSING') &&
        !observedCandidate?.tags.includes('PLANTING') &&
        scoreDelta >= queuedConfirmMargin))
  ) {
    recordAutoSwitch(topCandidate.steamId64);
    return makeDecision({
      commandToSend: `spec_player ${topCandidate.specSlot}`,
      commandReason: `Auto-Switch (+${scoreDelta}) -> [${topCandidate.specSlot}] ${topCandidate.name} (${topCandidate.reasonSummary})`,
      commandSource: 'smart_observer',
      statusLabel: `Switched -> [${topCandidate.specSlot}] ${topCandidate.name}`,
    });
  }

  // Case E: Live Reactive Stagnation Rotation (6+ sec passive hold with lower margin)
  if (
    isIdleRoundStagnation &&
    !isReturningToRecentDeparted &&
    (scoreDelta >= 3 || timeSinceLastSwitchMs >= 7500)
  ) {
    recordAutoSwitch(topCandidate.steamId64);
    return makeDecision({
      commandToSend: `spec_player ${topCandidate.specSlot}`,
      commandReason: `Active Shift (+${scoreDelta}) -> [${topCandidate.specSlot}] ${topCandidate.name} (${topCandidate.reasonSummary})`,
      commandSource: 'smart_observer',
      statusLabel: `Active Shift -> [${topCandidate.specSlot}] ${topCandidate.name}`,
    });
  }

  let pendingSwitchWaitMs: number | null = null;
  if (topCandidate.isPinned || topCandidate.isEmergencyTarget) {
    pendingSwitchWaitMs = Math.max(0, 500 - timeSinceLastSwitchMs);
  } else if (isCrossfireTradeSnap) {
    pendingSwitchWaitMs = Math.max(0, 350 - timeSinceLastSwitchMs);
  } else if (isUrgentCombatSnap) {
    pendingSwitchWaitMs = Math.max(0, 500 - timeSinceLastSwitchMs);
  } else if (isAnticipatoryBuildUpSnap) {
    pendingSwitchWaitMs = Math.max(0, 650 - timeSinceLastSwitchMs);
  } else if (
    scoreDelta >= effectiveSwitchMargin ||
    (!observedPersistenceProtected &&
      queuedCandidate !== null &&
      queuedCandidate.steamId64 === topCandidate.steamId64 &&
      scoreDelta >= queuedConfirmMargin)
  ) {
    pendingSwitchWaitMs = Math.max(0, effectiveHoldMs - timeSinceLastSwitchMs);
  }

  if (pendingSwitchWaitMs !== null && pendingSwitchWaitMs > 0) {
    nextTracker.pendingSwitchSteamId64 = topCandidate.steamId64;
    nextTracker.pendingSwitchArmedAtMs =
      tracker.pendingSwitchSteamId64 === topCandidate.steamId64 && (tracker.pendingSwitchArmedAtMs ?? 0) > 0
        ? tracker.pendingSwitchArmedAtMs
        : nowMs;
    const waitSec = Math.max(0.1, pendingSwitchWaitMs / 1000).toFixed(1);
    return makeDecision({
      statusLabel: `Switching to ${topCandidate.name} (slot ${topCandidate.specSlot}) in ${waitSec} sec`,
    });
  }

  nextTracker.pendingSwitchSteamId64 = null;
  nextTracker.pendingSwitchArmedAtMs = 0;

  return makeDecision({
    statusLabel: observedCandidate
      ? observedClutchHoldActive
        ? `Clutch Hold [${observedCandidate.specSlot}] ${observedCandidate.name} (${observedCandidate.score} pts)`
        : observedStarMomentumActive
        ? `Momentum Hold [${observedCandidate.specSlot}] ${observedCandidate.name} (${observedCandidate.score} pts)`
        : `Holding [${observedCandidate.specSlot}] ${observedCandidate.name} (${observedCandidate.score} pts)`
      : `Monitoring (${candidates.length} alive)`,
  });
}
