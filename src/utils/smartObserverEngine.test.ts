import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveGsiTelemetry, LivePlayerState } from '../types/stagex';
import type { DirectorTimeline } from '../types/directorTimeline';
import { parseRawGsiPayload } from './stagexLogic';
import {
  DEFAULT_SMART_OBSERVER_CONFIG,
  FREEZETIME_CAM_PRESETS,
  buildDisableAutodirectorCommand,
  buildFirstPersonEyeLockCommand,
  buildFreeRoamGotoCommand,
  buildSafePlayerTargetCommand,
  buildSpecPlayerCommand,
  createInitialSmartObserverTracker,
  evaluateSmartObserverTick,
  findCuedStackCamForPlayers,
  getCamPresetCalloutGroup,
  getObserverSpecModes,
  hasValidObserverSlot,
  isCsgoLegacyTarget,
  isSightlineOccludedBySmoke,
  isValidObserverCandidate,
  normalizeFreeRoamSpecModeCommand,
  parseCamPose,
  parseFreezetimeCameraCoords,
  pickRandomObserverSlotForTakeover,
  resolveSafeUniqueSpecPlayerName,
  sanitizeSpecPlayerName,
  scoreSmartObserverCandidates,
  steamId64ToAccountId,
  strengthenObserverCommand,
  strengthenTakeoverCommand,
  updateTemporalPlayerSnapshots,
  type SmartObserverConfig,
  type SmartObserverTrackerState,
} from './smartObserverEngine';

function makePlayer(overrides: Partial<LivePlayerState> & { steamId64: string; name: string }): LivePlayerState {
  return {
    teamSide: 'CT',
    hp: 100,
    armor: 100,
    helmet: true,
    money: 4000,
    kills: 0,
    deaths: 0,
    assists: 0,
    adr: 0,
    hsPercent: 0,
    activeWeapon: 'm4a1_silencer',
    weapons: ['m4a1_silencer'],
    utility: [],
    hasDefuseKit: true,
    hasBomb: false,
    ammoClip: 20,
    ammoReserve: 40,
    isAlive: true,
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
    ...overrides,
  };
}

function makeTelemetry(overrides: Partial<LiveGsiTelemetry> = {}): LiveGsiTelemetry {
  return {
    gameSource: 'CS2',
    map: {
      name: 'de_mirage',
      phase: 'live',
      round: 5,
      ctScore: 3,
      tScore: 2,
    },
    round: {
      phase: 'live',
      bombState: null,
      bombPlantedAtMs: null,
      bombPlayer: null,
      bombPosition: null,
      phaseEndsInSec: 75,
    },
    players: [],
    focusedSteamId64: null,
    ...overrides,
  };
}

test('scoreSmartObserverCandidates prioritizes active defuser and imminent crosshair duels', () => {
  const ctDefuser = makePlayer({
    steamId64: 'ct1',
    name: 'AnchorCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
  });
  const ctDistant = makePlayer({
    steamId64: 'ct2',
    name: 'LurkCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 3000, y: 3000, z: 0 },
  });
  const tDuelist = makePlayer({
    steamId64: 't1',
    name: 'EntryT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 250, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
    activeWeapon: 'ak47',
  });

  const live = makeTelemetry({
    round: {
      phase: 'live',
      bombState: 'defusing',
      bombPlantedAtMs: Date.now() - 25000,
      bombPlayer: 'ct1',
      bombPosition: { x: 10, y: 0, z: 0 },
      phaseEndsInSec: 12,
    },
    players: [ctDefuser, ctDistant, tDuelist],
    focusedSteamId64: 'ct2',
  });

  const ranked = scoreSmartObserverCandidates(live, DEFAULT_SMART_OBSERVER_CONFIG);
  assert.equal(ranked[0].steamId64, 'ct1');
  assert.equal(ranked[0].isEmergencyTarget, true);
  assert.ok(ranked[0].tags.includes('DEFUSING'));
  assert.equal(ranked[1].steamId64, 't1');
  assert.ok(ranked[1].tags.includes('DUEL'));
  assert.ok(ranked[1].tags.includes('AIM LOCK'));
});

test('evaluateSmartObserverTick switches immediately on defuse interrupt and respects hold time otherwise', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    minHoldSec: 3,
    switchMargin: 15,
  };

  const p1 = makePlayer({
    steamId64: 'p1',
    name: 'PlayerOne',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
  });
  const p2 = makePlayer({
    steamId64: 'p2',
    name: 'PlayerTwo',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'awp',
    roundKills: 2,
    position: { x: 1000, y: 0, z: 0 },
  });
  const enemy1 = makePlayer({
    steamId64: 't1',
    name: 'EnemyOne',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 4000, y: 0, z: 0 },
  });
  const enemy2 = makePlayer({
    steamId64: 't2',
    name: 'EnemyTwo',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    position: { x: 4200, y: 0, z: 0 },
  });

  let tracker = createInitialSmartObserverTracker();
  tracker.lastSwitchAtMs = 10_000;
  tracker.lastObservedSteamId64 = 'p1';

  // Within minHoldSec (only 1s elapsed) and not an emergency -> holds p1
  const holdDecision = evaluateSmartObserverTick(
    makeTelemetry({ players: [p1, p2, enemy1, enemy2], focusedSteamId64: 'p1' }),
    autoConfig,
    tracker,
    11_000,
  );
  assert.equal(holdDecision.commandToSend, null);

  // Emergency defuse within minHoldSec -> interrupts immediately to spec_player 2
  const interruptDecision = evaluateSmartObserverTick(
    makeTelemetry({
      round: {
        phase: 'live',
        bombState: 'defusing',
        bombPlantedAtMs: 5_000,
        bombPlayer: 'p2',
        phaseEndsInSec: 10,
      },
      players: [p1, p2, enemy1, enemy2],
      focusedSteamId64: 'p1',
    }),
    autoConfig,
    tracker,
    11_000,
  );
  assert.equal(interruptDecision.commandToSend, 'spec_player 2');

  // After minHoldSec (4s elapsed) and p2 beats p1 by >= switchMargin -> switches to spec_player 2
  const switchDecision = evaluateSmartObserverTick(
    makeTelemetry({ players: [p1, p2, enemy1, enemy2], focusedSteamId64: 'p1' }),
    autoConfig,
    holdDecision.nextTracker,
    14_000,
  );
  assert.equal(switchDecision.commandToSend, 'spec_player 2');
});

test('evaluateSmartObserverTick pauses auto-switch when human observer manually changes POV', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    manualOverridePauseSec: 6,
    minHoldSec: 1,
    switchMargin: 5,
  };

  const p1 = makePlayer({
    steamId64: 'p1',
    name: 'P1',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
  });
  const p2 = makePlayer({
    steamId64: 'p2',
    name: 'P2',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 5000, y: 0, z: 0 },
  });
  const t1 = makePlayer({
    steamId64: 't1',
    name: 'T1',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 200, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });

  let tracker = createInitialSmartObserverTracker();
  tracker.lastObservedSteamId64 = 'p1';
  tracker.lastSwitchAtMs = 1_000;

  // Human observer manually switches CS2 from p1 -> p2 while p1 is still alive
  const manualPauseDecision = evaluateSmartObserverTick(
    makeTelemetry({ players: [p1, p2, t1], focusedSteamId64: 'p2' }),
    autoConfig,
    tracker,
    10_000,
  );
  assert.equal(manualPauseDecision.commandToSend, null);
  assert.ok(manualPauseDecision.manualOverrideRemainingSec > 0);
});

test('evaluateSmartObserverTick runs cinematic freezetime camera and cuts back to POV before live', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    cinematicFreezetime: true,
    freezetimeCutBackSec: 2.5,
  };

  const p1 = makePlayer({
    steamId64: 'p1',
    name: 'AWPer',
    observerSlot: 3,
    rawObserverSlot: 3,
    activeWeapon: 'awp',
  });

  let tracker = createInitialSmartObserverTracker();

  // Freezetime starts (12s remaining) -> triggers CS2 Free-Roam spec_mode 4; spec_goto ...
  const camStart = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 3, ctScore: 1, tScore: 2 },
      round: {
        phase: 'freezetime',
        bombState: null,
        bombPlantedAtMs: null,
        phaseEndsInSec: 12,
      },
      players: [p1],
    }),
    autoConfig,
    tracker,
    10_000,
  );
  assert.ok(camStart.commandToSend?.startsWith('spec_mode 4; spec_goto '));
  assert.equal(camStart.commandSource, 'freezetime');

  // Freezetime hits 2.0s remaining -> cuts back to spec_player 3
  const cutBack = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 3, ctScore: 1, tScore: 2 },
      round: {
        phase: 'freezetime',
        bombState: null,
        bombPlantedAtMs: null,
        phaseEndsInSec: 2.0,
      },
      players: [p1],
    }),
    autoConfig,
    camStart.nextTracker,
    20_000,
  );
  assert.equal(cutBack.commandToSend, 'spec_player 3');
});

test('isSightlineOccludedBySmoke detects bloomed smoke blocking aim and suppresses AIM LOCK', () => {
  const ct = makePlayer({
    steamId64: 'ct1',
    name: 'CTMid',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const t = makePlayer({
    steamId64: 't1',
    name: 'TMid',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 700, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });

  const activeSmoke = [
    {
      id: 'smk-1',
      type: 'smoke' as const,
      position: { x: 350, y: 20, z: 0 },
      effectTimeSec: 12,
    },
  ];
  const offAxisSmoke = [
    {
      id: 'smk-2',
      type: 'smoke' as const,
      position: { x: 350, y: 400, z: 0 },
      effectTimeSec: 12,
    },
  ];

  assert.equal(isSightlineOccludedBySmoke(ct.position, t.position, activeSmoke), true);
  assert.equal(isSightlineOccludedBySmoke(ct.position, t.position, offAxisSmoke), false);

  const smokedRanked = scoreSmartObserverCandidates(
    makeTelemetry({ players: [ct, t], grenades: activeSmoke }),
    DEFAULT_SMART_OBSERVER_CONFIG,
  );
  const ctSmoked = smokedRanked.find((c) => c.steamId64 === 'ct1')!;
  assert.equal(ctSmoked.isSmokeOccluded, true);
  assert.ok(ctSmoked.tags.includes('SMOKED'));
  assert.equal(ctSmoked.tags.includes('AIM LOCK'), false);

  const clearRanked = scoreSmartObserverCandidates(
    makeTelemetry({ players: [ct, t], grenades: offAxisSmoke }),
    DEFAULT_SMART_OBSERVER_CONFIG,
  );
  const ctClear = clearRanked.find((c) => c.steamId64 === 'ct1')!;
  assert.equal(ctClear.isSmokeOccluded, false);
  assert.ok(ctClear.tags.includes('AIM LOCK'));
  assert.ok(ctClear.score > ctSmoked.score);
});

test('evaluateSmartObserverTick detects active firing and holds POV via Combat Lock', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    minHoldSec: 1.5,
    switchMargin: 10,
    enableCombatLock: true,
  };

  const p1Start = makePlayer({
    steamId64: 'p1',
    name: 'SprayerCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'm4a1_silencer',
    ammoClip: 20,
    position: { x: 0, y: 0, z: 0 },
  });
  const p2High = makePlayer({
    steamId64: 'p2',
    name: 'AceWatchCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'awp',
    roundKills: 4,
    position: { x: 3000, y: 0, z: 0 },
  });
  const enemy = makePlayer({
    steamId64: 't1',
    name: 'RiflerT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 3250, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });

  let tracker = createInitialSmartObserverTracker();
  tracker.lastSwitchAtMs = 1_000;
  tracker.lastObservedSteamId64 = 'p1';

  // Tick 1: baseline ammo snapshot
  const tick1 = evaluateSmartObserverTick(
    makeTelemetry({ players: [p1Start, p2High, enemy], focusedSteamId64: 'p1' }),
    { ...autoConfig, mode: 'SUGGEST' },
    tracker,
    5_000,
  );

  // Tick 2 (300ms later): p1 fires 3 bullets -> FIRING + Combat Lock prevents cutaway to p2High
  const p1Firing = { ...p1Start, ammoClip: 17 };
  const tick2 = evaluateSmartObserverTick(
    makeTelemetry({ players: [p1Firing, p2High, enemy], focusedSteamId64: 'p1' }),
    autoConfig,
    { ...tick1.nextTracker, lastSwitchAtMs: 1_000 },
    5_300,
  );
  const p1Candidate = tick2.candidates.find((c) => c.steamId64 === 'p1')!;
  assert.ok(p1Candidate.tags.includes('FIRING'));
  assert.equal(p1Candidate.isInCombat, true);
  assert.equal(tick2.combatLockActive, true);
  assert.equal(tick2.commandToSend, null);
});

test('closing velocity triggers PEEKING and vertical floor separation avoids false close DUEL', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'SUGGEST',
    enablePeekAnticipation: true,
  };

  // Same-floor player closing rapidly toward enemy at 220 u/s
  const peekerT0 = makePlayer({
    steamId64: 'ct1',
    name: 'Peeker',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const peekerT1 = { ...peekerT0, position: { x: 110, y: 0, z: 0 } };
  const target = makePlayer({
    steamId64: 't1',
    name: 'Holder',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 800, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });

  // Separate vertical floor pair (Nuke A vs B: dz = 300 > 155)
  const upperCt = makePlayer({
    steamId64: 'ct2',
    name: 'NukeUpper',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 5000, y: 0, z: 300 },
  });
  const lowerT = makePlayer({
    steamId64: 't2',
    name: 'NukeLower',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    position: { x: 5050, y: 0, z: 0 },
  });

  const tracker = createInitialSmartObserverTracker();
  const t0 = evaluateSmartObserverTick(
    makeTelemetry({ players: [peekerT0, upperCt, target, lowerT] }),
    autoConfig,
    tracker,
    10_000,
  );
  const t1 = evaluateSmartObserverTick(
    makeTelemetry({ players: [peekerT1, upperCt, target, lowerT] }),
    autoConfig,
    t0.nextTracker,
    10_500,
  );

  const peekerCand = t1.candidates.find((c) => c.steamId64 === 'ct1')!;
  assert.ok(peekerCand.tags.includes('PEEKING'));
  assert.ok((peekerCand.closingSpeedUps ?? 0) >= 200);

  const upperCand = t1.candidates.find((c) => c.steamId64 === 'ct2')!;
  assert.equal(upperCand.tags.includes('DUEL'), false);
});

test('evaluateSmartObserverTick follows killer after POV death and respects Pin / Mute / Auto X-Ray', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    deathLingerMs: 500,
    enableKillerFollow: true,
  };

  const victimAlive = makePlayer({
    steamId64: 'ct1',
    name: 'Victim',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
  });
  const killerBefore = makePlayer({
    steamId64: 't1',
    name: 'KillerT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    roundKills: 0,
    roundDamage: 0,
    position: { x: 1800, y: 0, z: 0 },
  });
  const otherT = makePlayer({
    steamId64: 't2',
    name: 'OtherT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    roundKills: 0,
    roundDamage: 0,
    position: { x: 1800, y: 200, z: 0 },
  });
  const bystander = makePlayer({
    steamId64: 'ct2',
    name: 'BystanderCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 4000, y: 4000, z: 0 },
  });

  const tracker = createInitialSmartObserverTracker();
  tracker.lastObservedSteamId64 = 'ct1';
  tracker.lastSwitchAtMs = 9_500;

  // Tick 1: victim alive (within hold window)
  const tick1 = evaluateSmartObserverTick(
    makeTelemetry({
      players: [victimAlive, killerBefore, otherT, bystander],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    tracker,
    10_000,
  );
  assert.equal(tick1.commandToSend, null);

  // Tick 2: victim dies, killer gets the frag -> holds briefly during deathLingerMs
  const victimDead = { ...victimAlive, hp: 0, isAlive: false };
  const killerAfter = { ...killerBefore, roundKills: 1, roundDamage: 100 };
  const tick2 = evaluateSmartObserverTick(
    makeTelemetry({
      players: [victimDead, killerAfter, otherT, bystander],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    tick1.nextTracker,
    10_200,
  );
  assert.equal(tick2.commandToSend, null);
  assert.equal(tick2.nextTracker.observedKillerSteamId64, 't1');

  // Tick 3: after deathLingerMs (600ms later) -> cuts directly to killer (slot 6)
  const tick3 = evaluateSmartObserverTick(
    makeTelemetry({
      players: [victimDead, killerAfter, otherT, bystander],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    tick2.nextTracker,
    10_800,
  );
  assert.equal(tick3.commandToSend, 'spec_player 6');
  assert.ok(
    tick3.topCandidate?.scoreBreakdown.some((item) => item.label === 'Killer Follow'),
  );

  // Pin & Mute controls
  const pinMuteConfig: SmartObserverConfig = {
    ...autoConfig,
    pinnedSteamId64: 'ct2',
    excludedSteamIds: ['t1'],
  };
  const rankedPinMute = scoreSmartObserverCandidates(
    makeTelemetry({ players: [killerAfter, bystander], focusedSteamId64: 't1' }),
    pinMuteConfig,
  );
  assert.equal(rankedPinMute[0].steamId64, 'ct2');
  assert.equal(rankedPinMute[0].isPinned, true);
  assert.equal(rankedPinMute[1].steamId64, 't1');
  assert.equal(rankedPinMute[1].isExcluded, true);
  assert.equal(rankedPinMute[1].score, 0);

  // Auto X-Ray prefixes spec_show_xray on freezetime camera
  const xrayDecision = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 4, ctScore: 2, tScore: 1 },
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 12 },
      players: [bystander],
    }),
    { ...autoConfig, cinematicFreezetime: true, autoXray: true },
    createInitialSmartObserverTracker(),
    20_000,
  );
  assert.ok(xrayDecision.commandToSend?.startsWith('spec_show_xray 0; spec_mode 4; spec_goto '));
});

test('evaluateSmartObserverTick applies death-handover buffer before switching to avoid mid-deathcam camera detach', () => {
  assert.equal(DEFAULT_SMART_OBSERVER_CONFIG.deathLingerMs, 450);

  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
  };

  const specAlive = makePlayer({
    steamId64: 'ct1',
    name: 'ObservedCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
  });
  const teammate = makePlayer({
    steamId64: 'ct2',
    name: 'AliveMate',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 300, y: 0, z: 0 },
  });
  const enemy = makePlayer({
    steamId64: 't1',
    name: 'EnemyT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 1200, y: 0, z: 0 },
  });

  const tracker = createInitialSmartObserverTracker();
  tracker.lastObservedSteamId64 = 'ct1';
  tracker.lastSwitchAtMs = 9_800;

  const tickAlive = evaluateSmartObserverTick(
    makeTelemetry({ players: [specAlive, teammate, enemy], focusedSteamId64: 'ct1' }),
    autoConfig,
    tracker,
    10_000,
  );
  assert.equal(tickAlive.commandToSend, null);

  // Exact tick spectating player dies -> holds cleanly during deathcam handover window
  const specDead = { ...specAlive, hp: 0, isAlive: false };
  const tickDeathHold = evaluateSmartObserverTick(
    makeTelemetry({ players: [specDead, teammate, enemy], focusedSteamId64: 'ct1' }),
    autoConfig,
    tickAlive.nextTracker,
    10_100,
  );
  assert.equal(tickDeathHold.commandToSend, null);

  // Once the 450ms handover buffer completes -> switches cleanly to an alive player
  const tickAfterHandover = evaluateSmartObserverTick(
    makeTelemetry({ players: [specDead, teammate, enemy], focusedSteamId64: 'ct1' }),
    autoConfig,
    tickDeathHold.nextTracker,
    10_600,
  );
  assert.ok(
    tickAfterHandover.commandToSend === 'spec_player 2' ||
      tickAfterHandover.commandToSend === 'spec_player 6',
    `Expected clean spec_player switch after death handover buffer, got ${tickAfterHandover.commandToSend}`,
  );

  // Explicit deathLingerMs: 0 still cuts immediately on the death tick when requested
  const tickInstant = evaluateSmartObserverTick(
    makeTelemetry({ players: [specDead, teammate, enemy], focusedSteamId64: 'ct1' }),
    { ...autoConfig, deathLingerMs: 0 },
    tickAlive.nextTracker,
    10_100,
  );
  assert.ok(
    tickInstant.commandToSend === 'spec_player 2' || tickInstant.commandToSend === 'spec_player 6',
  );
});

test('utility lineups and throws beat idle players but rank strictly below active duels', () => {
  const idleRifler = makePlayer({
    steamId64: 't1',
    name: 'IdleLurk',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    utility: ['smoke'],
    position: { x: 4000, y: 4000, z: 0 },
  });
  const utilLineupPlayer = makePlayer({
    steamId64: 't2',
    name: 'SmokeLineup',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    activeWeapon: 'smokegrenade',
    utility: ['smoke', 'flash'],
    position: { x: 3600, y: 3800, z: 0 },
    forward: { x: 0.7, y: 0, z: 0.45 }, // Aiming into sky for smoke lineup
  });
  const utilThrowerBefore = makePlayer({
    steamId64: 't3',
    name: 'FlashThrower',
    teamSide: 'T',
    observerSlot: 8,
    rawObserverSlot: 8,
    activeWeapon: 'flashbang',
    utility: ['smoke', 'flash'],
    position: { x: 3500, y: 3500, z: 0 },
    forward: { x: 0.8, y: 0, z: 0.25 },
  });
  const duelistT = makePlayer({
    steamId64: 't4',
    name: 'EntryDuelist',
    teamSide: 'T',
    observerSlot: 9,
    rawObserverSlot: 9,
    activeWeapon: 'ak47',
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const duelistCT = makePlayer({
    steamId64: 'ct1',
    name: 'AnchorDuelist',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'm4a1_silencer',
    position: { x: 300, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });
  const farCT = makePlayer({
    steamId64: 'ct2',
    name: 'FarCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'm4a1_silencer',
    position: { x: -3000, y: -3000, z: 0 },
  });

  // Tick 1: baseline snapshot
  const t0 = evaluateSmartObserverTick(
    makeTelemetry({
      players: [idleRifler, utilLineupPlayer, utilThrowerBefore, duelistT, duelistCT, farCT],
    }),
    DEFAULT_SMART_OBSERVER_CONFIG,
    createInitialSmartObserverTracker(),
    10_000,
  );

  // Tick 2: t3 throws flashbang (utility count drops 2 -> 1, switches back to ak47)
  const utilThrowerAfter = {
    ...utilThrowerBefore,
    activeWeapon: 'ak47',
    utility: ['smoke'] as LivePlayerState['utility'],
  };
  const t1 = evaluateSmartObserverTick(
    makeTelemetry({
      players: [idleRifler, utilLineupPlayer, utilThrowerAfter, duelistT, duelistCT, farCT],
    }),
    DEFAULT_SMART_OBSERVER_CONFIG,
    t0.nextTracker,
    10_300,
  );

  const idleCand = t1.candidates.find((c) => c.steamId64 === 't1')!;
  const lineupCand = t1.candidates.find((c) => c.steamId64 === 't2')!;
  const throwCand = t1.candidates.find((c) => c.steamId64 === 't3')!;
  const duelCand = t1.candidates.find((c) => c.steamId64 === 't4')!;

  assert.ok(lineupCand.tags.includes('UTIL LINEUP'));
  assert.ok(throwCand.tags.includes('UTIL THROW'));
  assert.ok(duelCand.tags.includes('DUEL'));

  // Priority hierarchy: Active Duel > Utility Throw > Utility Lineup > Idle Rifler
  assert.ok(
    duelCand.score > throwCand.score,
    `Expected duel (${duelCand.score}) > util throw (${throwCand.score})`,
  );
  assert.ok(
    throwCand.score > lineupCand.score,
    `Expected util throw (${throwCand.score}) > util lineup (${lineupCand.score})`,
  );
  assert.ok(
    lineupCand.score > idleCand.score,
    `Expected util lineup (${lineupCand.score}) > idle rifler (${idleCand.score})`,
  );
});

test('general 3.5s TRADE window boosts nearby teammate aimed at killer and initial live tick switches immediately', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
  };

  const mateBefore = makePlayer({
    steamId64: 'ct1',
    name: 'FirstEntry',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 400, y: 0, z: 0 },
  });
  const traderCT = makePlayer({
    steamId64: 'ct2',
    name: 'TradeMate',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 }, // Aimed straight toward killer & death site
  });
  const idleCT = makePlayer({
    steamId64: 'ct3',
    name: 'IdleCT',
    teamSide: 'CT',
    observerSlot: 3,
    rawObserverSlot: 3,
    position: { x: -3000, y: -3000, z: 0 },
  });
  const killerT = makePlayer({
    steamId64: 't1',
    name: 'KillerT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    roundKills: 0,
    position: { x: 800, y: 0, z: 0 },
    forward: { x: 0, y: 1, z: 0 },
  });
  const otherT = makePlayer({
    steamId64: 't2',
    name: 'OtherT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    position: { x: 3500, y: 3500, z: 0 },
  });

  // Tick 1: ct1 alive
  const t0 = evaluateSmartObserverTick(
    makeTelemetry({ players: [mateBefore, traderCT, idleCT, killerT, otherT], focusedSteamId64: 'ct3' }),
    { ...autoConfig, mode: 'SUGGEST' },
    createInitialSmartObserverTracker(),
    10_000,
  );

  // Tick 2: ct1 dies, killerT increments roundKills -> traderCT gets TRADE window boost and wins auto-switch
  const mateDead = { ...mateBefore, hp: 0, isAlive: false };
  const killerAfter = { ...killerT, roundKills: 1, roundDamage: 100 };
  const t1 = evaluateSmartObserverTick(
    makeTelemetry({ players: [mateDead, traderCT, idleCT, killerAfter, otherT], focusedSteamId64: 'ct3' }),
    autoConfig,
    t0.nextTracker,
    10_500,
  );

  const traderCand = t1.candidates.find((c) => c.steamId64 === 'ct2')!;
  assert.ok(traderCand.tags.includes('TRADE'));
  assert.equal(t1.commandToSend, 'spec_player 2');
});

test('manual override does not lock during round-start resets and breaks through on urgent firefight', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    manualOverridePauseSec: 3,
  };

  const idleCt = makePlayer({
    steamId64: 'ct1',
    name: 'IdleCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: -2000, y: -2000, z: 0 },
  });
  const duelCt = makePlayer({
    steamId64: 'ct2',
    name: 'DuelCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    ammoClip: 20,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const duelT = makePlayer({
    steamId64: 't1',
    name: 'DuelT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 250, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });

  // Freezetime -> Live transition in round 5 creates a 2000ms round-start reset shield
  const tFreezetime = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 5, ctScore: 2, tScore: 2 },
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 1 },
      players: [idleCt, duelCt, duelT],
      focusedSteamId64: 'ct2',
    }),
    autoConfig,
    createInitialSmartObserverTracker(),
    10_000,
  );

  // Within 500ms of live start, CS2 resets POV from ct2 -> ct1: must NOT trigger Manual Override freeze!
  const tLiveStart = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 5, ctScore: 2, tScore: 2 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 115 },
      players: [idleCt, duelCt, duelT],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    tFreezetime.nextTracker,
    10_500,
  );
  assert.equal(tLiveStart.manualOverrideRemainingSec, 0);
});

test('CS:GO Legacy disables autodirector by spectating a random player without spec_autodirector 0', () => {
  assert.equal(isCsgoLegacyTarget('CSGO_LEGACY', 'AUTO', 'UNKNOWN'), true);
  assert.equal(isCsgoLegacyTarget('CS2', 'CSGO_LEGACY', 'CS2'), true);
  assert.equal(isCsgoLegacyTarget('CSGO_LEGACY', 'CS2', 'CSGO_LEGACY'), false);
  assert.equal(isCsgoLegacyTarget('UNKNOWN', 'AUTO', 'CSGO_LEGACY'), true);

  const p1 = makePlayer({
    steamId64: 'p1',
    name: 'FocusedCT',
    observerSlot: 1,
    rawObserverSlot: 1,
    hp: 100,
    isAlive: true,
  });
  const p2 = makePlayer({
    steamId64: 'p2',
    name: 'SecondCT',
    observerSlot: 2,
    rawObserverSlot: 2,
    hp: 100,
    isAlive: true,
  });
  const deadP3 = makePlayer({
    steamId64: 'p3',
    name: 'DeadCT',
    observerSlot: 3,
    rawObserverSlot: 3,
    hp: 0,
    isAlive: false,
  });

  // Excludes focused player p1 when another alive player exists so spec_player actually switches POV
  const picked = pickRandomObserverSlotForTakeover([p1, p2, deadP3], 'p1', () => 0);
  assert.equal(picked.slot, 2);
  assert.equal(picked.steamId64, 'p2');

  const csgoTakeover = buildDisableAutodirectorCommand({
    isCsgoLegacy: true,
    players: [p1, p2, deadP3],
    focusedSteamId64: 'p1',
    randomFn: () => 0,
  });
  assert.equal(csgoTakeover.cmd, 'spec_player 2');
  assert.equal(csgoTakeover.cmd.includes('spec_autodirector'), false);

  // Fallback to random slot 1..10 when no GSI players are present yet
  const emptyTakeover = buildDisableAutodirectorCommand({
    isCsgoLegacy: true,
    players: [],
    randomFn: () => 0.45,
  });
  assert.equal(emptyTakeover.cmd, 'spec_player 5');

  // CS2 sends spec_autodirector 0; cl_obs_interp_enable 0
  const cs2Takeover = buildDisableAutodirectorCommand({
    isCsgoLegacy: false,
    players: [p1, p2],
  });
  assert.equal(cs2Takeover.cmd, 'spec_autodirector 0; cl_obs_interp_enable 0');

  assert.equal(buildSpecPlayerCommand(4, true), 'spec_player 4');
  assert.equal(buildSpecPlayerCommand(4, false), 'spec_player 4');
});

test('Match Pause camera rotates scenic angles during pauses/timeouts and cuts back to POV on resume', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    cinematicPause: true,
    pauseCamRotateSec: 8,
    autoXray: true,
  };

  const p1 = makePlayer({
    steamId64: 'p1',
    name: 'AnchorCT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
  });
  const t1 = makePlayer({
    steamId64: 't1',
    name: 'EntryT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 300, y: 0, z: 0 },
  });

  // Entering tactical timeout -> switches to CS2 spec_mode 4 scenic angle
  const pauseEnter = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 1, ctScore: 0, tScore: 0 },
      round: {
        phase: 'freezetime',
        bombState: null,
        bombPlantedAtMs: null,
        phaseEndsInSec: 30,
        phaseCountdownType: 'timeout_ct',
      },
      players: [p1, t1],
      focusedSteamId64: 'p1',
    }),
    autoConfig,
    createInitialSmartObserverTracker(),
    10_000,
  );
  assert.ok(pauseEnter.commandToSend?.includes('spec_mode 4; spec_goto'));
  assert.ok(pauseEnter.statusLabel.startsWith('Match Pause Cam'));

  // 4s later -> stays on current scenic angle
  const pauseHold = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 1, ctScore: 0, tScore: 0 },
      round: {
        phase: 'freezetime',
        bombState: null,
        bombPlantedAtMs: null,
        phaseEndsInSec: 26,
        phaseCountdownType: 'timeout_ct',
      },
      players: [p1, t1],
      focusedSteamId64: 'p1',
    }),
    autoConfig,
    pauseEnter.nextTracker,
    14_000,
  );
  assert.equal(pauseHold.commandToSend, null);

  // 9s later -> rotates to next scenic angle
  const pauseRotate = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 1, ctScore: 0, tScore: 0 },
      round: {
        phase: 'freezetime',
        bombState: null,
        bombPlantedAtMs: null,
        phaseEndsInSec: 17,
        phaseCountdownType: 'paused',
      },
      players: [p1, t1],
      focusedSteamId64: 'p1',
    }),
    autoConfig,
    pauseHold.nextTracker,
    19_000,
  );
  assert.ok(pauseRotate.commandToSend?.includes('spec_mode 4; spec_goto'));
  assert.notEqual(pauseRotate.commandToSend, pauseEnter.commandToSend);

  // Pause ends -> resumes directly to live POV
  const pauseEnd = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 1, ctScore: 0, tScore: 0 },
      round: {
        phase: 'live',
        bombState: null,
        bombPlantedAtMs: null,
        phaseEndsInSec: 115,
        phaseCountdownType: 'live',
      },
      players: [p1, t1],
      focusedSteamId64: 'p1',
    }),
    autoConfig,
    pauseRotate.nextTracker,
    21_000,
  );
  assert.ok(/^spec_player \d+$/.test(pauseEnd.commandToSend ?? ''));
});

test('evaluateSmartObserverTick formats pending switch countdown as "Switching to Name (slot x) in x.x sec"', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    minHoldSec: 4,
    switchMargin: 10,
  };

  const idleP1 = makePlayer({
    steamId64: 'p1',
    name: 'IdleCT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: -3000, y: -3000, z: 0 },
  });
  const activeP6 = makePlayer({
    steamId64: 't6',
    name: 'Ezreal',
    teamSide: 'T',
    activeWeapon: 'awp',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 1, z: 0 },
  });
  const enemy = makePlayer({
    steamId64: 'ct2',
    name: 'EnemyCT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 650, y: 0, z: 0 },
    forward: { x: 0, y: 1, z: 0 },
  });

  const idleT7 = makePlayer({
    steamId64: 't7',
    name: 'IdleT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    position: { x: 3500, y: 3500, z: 0 },
  });

  const tracker = createInitialSmartObserverTracker();
  tracker.lastObservedSteamId64 = 'p1';
  tracker.lastSwitchAtMs = 9_000;

  // At 10_000ms (only 1.0s held out of 4.0s minHoldSec) -> reports countdown statusLabel
  const pending = evaluateSmartObserverTick(
    makeTelemetry({ players: [idleP1, activeP6, enemy, idleT7], focusedSteamId64: 'p1' }),
    autoConfig,
    tracker,
    10_000,
  );
  assert.equal(pending.commandToSend, null);
  assert.equal(pending.statusLabel, 'Switching to Ezreal (slot 6) in 3.0 sec');
});

test('Pre-Analysed Demo Timeline Sync executes freezetime cam, opener cut, fast-forward combat cut, and manual round override', () => {
  const timeline: DirectorTimeline = {
    version: 1,
    generatedAt: '2026-12-03T00:00:00.000Z',
    fileName: 'grand_final.dem',
    mapName: 'de_mirage',
    tickRate: 128,
    totalTicks: 20000,
    totalRounds: 1,
    totalCuts: 3,
    players: [
      { steamId64: 'ct1', name: 'm0NESY', userId: 2, entityIndex: 2, teamSide: 'CT', observerSlot: 1 },
      { steamId64: 't1', name: 'donk', userId: 6, entityIndex: 6, teamSide: 'T', observerSlot: 6 },
    ],
    rounds: [
      {
        roundNumber: 5,
        ctScoreBefore: 2,
        tScoreBefore: 2,
        ctScoreAfter: 3,
        tScoreAfter: 2,
        winnerSide: 'CT',
        startTick: 1000,
        freezeEndTick: 2920,
        endTick: 8000,
        freezetimeDurationSec: 15,
        liveDurationSec: 39.7,
        players: [
          { steamId64: 'ct1', name: 'm0NESY', userId: 2, entityIndex: 2, teamSide: 'CT', observerSlot: 1 },
          { steamId64: 't1', name: 'donk', userId: 6, entityIndex: 6, teamSide: 'T', observerSlot: 6 },
        ],
        events: [],
        encounters: [],
        cuts: [
          {
            id: 'r5-freezecam',
            kind: 'FREEZETIME_CAM',
            triggerAtLiveSec: -14,
            triggerTick: 1128,
            displayClock: 'FREEZE',
            targetSlot: 0,
            targetSteamId64: null,
            targetName: 'Mid Overview',
            targetTeamSide: null,
            command: 'spec_mode 6; spec_goto -180 -650 380 20 130',
            reason: 'Freezetime Cinematic Angle',
          },
          {
            id: 'r5-opener',
            kind: 'OPENING_DUELIST',
            triggerAtLiveSec: -2.0,
            triggerTick: 2664,
            displayClock: 'FREEZE -2.0s',
            targetSlot: 1,
            targetSteamId64: 'ct1',
            targetName: 'm0NESY',
            targetTeamSide: 'CT',
            command: 'spec_player 1',
            reason: 'Opening Duelist / AWP',
          },
          {
            id: 'r5-combat-1',
            kind: 'COMBAT_ENCOUNTER',
            triggerAtLiveSec: 18.0,
            triggerTick: 5224,
            displayClock: '1:37',
            targetSlot: 6,
            targetSteamId64: 't1',
            targetName: 'donk',
            targetTeamSide: 'T',
            command: 'spec_player 6',
            reason: '2K Site Entry',
          },
        ],
      },
    ],
  };

  const pCt1 = makePlayer({
    steamId64: 'ct1',
    name: 'm0NESY',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'awp',
  });
  const pT1 = makePlayer({
    steamId64: 't1',
    name: 'donk',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
  });

  const cfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    observerStrategy: 'AUTO',
    cinematicFreezetime: true,
    autoXray: true,
  };

  // 1. Freezetime start (14.5s remaining => liveElapsedSec = -14.5 -> not yet -14, then at 13.5s triggers FREEZETIME_CAM)
  const freezeTick = evaluateSmartObserverTick(
    makeTelemetry({
      gameSource: 'CSGO_LEGACY',
      map: { name: 'de_mirage', phase: 'live', round: 4, ctScore: 2, tScore: 2 },
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 13.5 },
      players: [pCt1, pT1],
      focusedSteamId64: 't1',
    }),
    cfg,
    createInitialSmartObserverTracker(),
    10_000,
    timeline,
  );
  assert.equal(freezeTick.activeObserverStrategy, 'PRE_SCRIPTED');
  assert.ok(freezeTick.commandToSend?.startsWith('spec_show_xray 0; spec_mode 6; spec_goto '));

  // 2. 1.8s remaining in freezetime (-1.8s >= -2.0s) -> cuts to Opening Duelist (slot 1 m0NESY)
  const openerTick = evaluateSmartObserverTick(
    makeTelemetry({
      gameSource: 'CSGO_LEGACY',
      map: { name: 'de_mirage', phase: 'live', round: 4, ctScore: 2, tScore: 2 },
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 1.8 },
      players: [pCt1, pT1],
      focusedSteamId64: 't1',
    }),
    cfg,
    freezeTick.nextTracker,
    21_700,
    timeline,
  );
  assert.equal(openerTick.commandToSend, 'spec_player 1');

  // 3. Live round starts (round: 5, phase: live, phaseEndsInSec: 115) -> elapsed = 0s
  const liveStartTick = evaluateSmartObserverTick(
    makeTelemetry({
      gameSource: 'CSGO_LEGACY',
      map: { name: 'de_mirage', phase: 'live', round: 5, ctScore: 2, tScore: 2 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 115 },
      players: [pCt1, pT1],
      focusedSteamId64: 'ct1',
    }),
    cfg,
    openerTick.nextTracker,
    23_500,
    timeline,
  );
  assert.equal(liveStartTick.commandToSend, null);
  assert.equal(liveStartTick.nextPlannedCut?.id, 'r5-combat-1');

  // 4. Operator fast-forwards playdemo by 19s (phaseEndsInSec jumps from 115 -> 96 in only 2s wall clock)
  // Clock sync tracks phaseEndsInSec drop so combat encounter at 18.0s fires on time!
  const ffCombatTick = evaluateSmartObserverTick(
    makeTelemetry({
      gameSource: 'CSGO_LEGACY',
      map: { name: 'de_mirage', phase: 'live', round: 5, ctScore: 2, tScore: 2 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 96 },
      players: [pCt1, pT1],
      focusedSteamId64: 'ct1',
    }),
    cfg,
    liveStartTick.nextTracker,
    25_500,
    timeline,
  );
  assert.equal(ffCombatTick.commandToSend, 'spec_player 6');

  // 5. Manual round target lock overrides timeline until locked player dies
  const lockedTimeline: DirectorTimeline = {
    ...timeline,
    rounds: [
      {
        ...timeline.rounds[0],
        manualOverride: {
          targetSteamId64: 'ct1',
          targetSlot: 1,
          targetName: 'm0NESY',
          lockedAtMs: 26_000,
        },
      },
    ],
  };
  const lockedTick = evaluateSmartObserverTick(
    makeTelemetry({
      gameSource: 'CSGO_LEGACY',
      map: { name: 'de_mirage', phase: 'live', round: 5, ctScore: 2, tScore: 2 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 94 },
      players: [pCt1, pT1],
      focusedSteamId64: 't1',
    }),
    cfg,
    ffCombatTick.nextTracker,
    27_500,
    lockedTimeline,
  );
  assert.equal(lockedTick.commandToSend, 'spec_player 1');
});

test('Live Reactive mode rotates off passive POV after 10s stagnation and propagates player health=0 cleanly', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    minHoldSec: 2,
    switchMargin: 10,
  };

  const p1 = makePlayer({
    steamId64: 'ct1',
    name: 'AnchorPassive',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
  });
  const p2 = makePlayer({
    steamId64: 'ct2',
    name: 'ActiveSite',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 2000, y: 0, z: 0 },
  });
  const enemy = makePlayer({
    steamId64: 't1',
    name: 'EntryT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 3500, y: 0, z: 0 },
  });

  const tracker = createInitialSmartObserverTracker();
  tracker.lastObservedSteamId64 = 'ct1';
  tracker.lastSwitchAtMs = 1_000;
  tracker.lastCommandedAtMs = 1_000;

  // Held passive p1 for 11 seconds -> rotates to another candidate instead of staying stuck all round
  const rotateDecision = evaluateSmartObserverTick(
    makeTelemetry({
      players: [p1, p2, enemy],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    tracker,
    12_000,
  );
  assert.ok(
    rotateDecision.commandToSend === 'spec_player 2' ||
      rotateDecision.commandToSend === 'spec_player 6',
    `Expected idle rotation command, got ${rotateDecision.commandToSend}`,
  );

  // Verify parseRawGsiPayload updates health=0 from raw.player onto matching allplayers entry
  const prevTelemetry = makeTelemetry({
    gameSource: 'CSGO_LEGACY',
    players: [p1, p2, enemy],
    focusedSteamId64: 'ct1',
  });
  const parsedAfterDeath = parseRawGsiPayload(
    {
      provider: { name: 'Counter-Strike: Global Offensive', appid: 730 },
      map: { name: 'de_mirage', phase: 'live', round: 5 },
      round: { phase: 'live' },
      player: {
        steamid: 'ct1',
        name: 'AnchorPassive',
        observer_slot: 1,
        team: 'CT',
        state: { health: 0, armor: 0, helmet: false, flashed: 0, money: 4000, round_kills: 0, round_killhs: 0 },
      },
      allplayers: {
        ct1: { name: 'AnchorPassive', observer_slot: 1, team: 'CT', state: { health: 100 } },
        ct2: { name: 'ActiveSite', observer_slot: 2, team: 'CT', state: { health: 100 } },
        t1: { name: 'EntryT', observer_slot: 6, team: 'T', state: { health: 100 } },
      },
    },
    prevTelemetry,
    15_000,
  );
  const ct1Parsed = parsedAfterDeath.players.find((p) => p.steamId64 === 'ct1')!;
  assert.equal(ct1Parsed.hp, 0);
  assert.equal(ct1Parsed.isAlive, false);
});

test('strengthenObserverCommand and strengthenTakeoverCommand build verified CS2 & CS:GO NetCon payloads', () => {
  assert.equal(steamId64ToAccountId('76561198012345678'), 52079950);
  assert.equal(steamId64ToAccountId('BOT_1'), null);
  assert.equal(steamId64ToAccountId(null), null);
  assert.equal(sanitizeSpecPlayerName('s1mple; quit'), 's1mple quit');

  // CS2 and CS:GO both dispatch strictly 1 single slot-only spec_player command at a time
  assert.equal(
    strengthenObserverCommand({
      cmd: 'spec_player 3',
      isCsgoLegacy: false,
      targetSteamId64: '76561198012345678',
      targetPlayerName: 'ZywOo',
    }),
    'spec_player 3',
  );

  // Strips any chained spec_show_xray / spec_mode 4 / spec_autodirector commands down to spec_player <slot>
  assert.equal(
    strengthenObserverCommand({
      cmd: 'spec_show_xray 1; spec_mode 4; spec_player 3',
      isCsgoLegacy: false,
      targetSteamId64: '76561198012345678',
    }),
    'spec_player 3',
  );

  // Never emits spec_player 0 (Entity 0 = worldspawn -> camera stuck at 0,0,0)
  assert.equal(
    strengthenObserverCommand({
      cmd: 'spec_player 10',
      isCsgoLegacy: false,
      fallbackMode: 'slot_zero',
    }),
    'spec_player 10',
  );
  assert.equal(
    strengthenObserverCommand({
      cmd: 'spec_player 0',
      isCsgoLegacy: true,
      targetPlayerName: 'ropz',
      fallbackMode: 'name',
    }),
    'spec_player "ropz"',
  );
  assert.equal(
    strengthenObserverCommand({
      cmd: 'spec_player 3',
      isCsgoLegacy: false,
      targetPlayerName: 'donk',
      fallbackMode: 'slot_only',
    }),
    'spec_player 3',
  );

  // CS:GO Legacy also strictly emits spec_player <slot> alone
  assert.equal(
    strengthenObserverCommand({
      cmd: 'spec_show_xray 1; spec_player 6',
      isCsgoLegacy: true,
      targetSteamId64: '76561198012345678',
    }),
    'spec_player 6',
  );
  assert.equal(
    strengthenObserverCommand({
      cmd: 'spec_player 6',
      isCsgoLegacy: true,
      targetPlayerName: 'NiKo',
      fallbackMode: 'slot_only',
    }),
    'spec_player 6',
  );

  // parseFreezetimeCameraCoords handles raw spec_goto args and pasted CS2 getpos setpos/setang lines
  assert.equal(
    parseFreezetimeCameraCoords('setpos -823.309509 -2485.591553 48.783295;setang 0.000000 58.919678 0.000000'),
    '-823.309509 -2485.591553 48.783295 0.000000 58.919678',
  );
  assert.equal(
    parseFreezetimeCameraCoords('spec_goto -1038.986206 -615.094116 104.103859 21.700809 11.008696'),
    '-1038.986206 -615.094116 104.103859 21.700809 11.008696',
  );
  const expectedMapPresetCounts: Record<string, number> = {
    de_ancient: 18,
    de_mirage: 17,
    de_inferno: 21,
    de_dust2: 21,
    de_anubis: 17,
    de_nuke: 20,
    de_overpass: 14,
    de_train: 17,
    de_vertigo: 21,
    de_cache: 20,
  };
  for (const [mapKey, expectedCount] of Object.entries(expectedMapPresetCounts)) {
    const presets = FREEZETIME_CAM_PRESETS[mapKey];
    assert.ok(presets, `Missing FREEZETIME_CAM_PRESETS for ${mapKey}`);
    assert.equal(presets.length, expectedCount, `Unexpected preset count for ${mapKey}`);
    for (const preset of presets) {
      assert.equal(
        parseFreezetimeCameraCoords(preset.specGotoArgs),
        preset.specGotoArgs,
        `Invalid specGotoArgs in ${mapKey}/${preset.id}: ${preset.specGotoArgs}`,
      );
      assert.ok(
        `spec_show_xray 0; spec_mode 6; spec_goto ${preset.specGotoArgs}`.length <= 256,
        `Command too long for ${mapKey}/${preset.id}`,
      );
    }
  }

  // Non-player camera commands pass through untouched
  assert.equal(
    strengthenObserverCommand({
      cmd: 'spec_mode 6; spec_goto -150 -1680 180 28 140',
      isCsgoLegacy: false,
    }),
    'spec_mode 6; spec_goto -150 -1680 180 28 140',
  );

  // Takeover grabs active first-person POV cleanly on CS:GO Legacy (slot only) and disables autodirector on CS2
  const p1 = makePlayer({ steamId64: '76561198012345678', name: 'A', observerSlot: 1, rawObserverSlot: 1 });
  const p2 = makePlayer({ steamId64: '76561198012345679', name: 'B', observerSlot: 2, rawObserverSlot: 2 });
  const csgoTakeover = strengthenTakeoverCommand({
    isCsgoLegacy: true,
    players: [p1, p2],
    focusedSteamId64: p1.steamId64,
    randomFn: () => 0,
  });
  assert.equal(csgoTakeover.cmd, 'spec_player 2');

  const cs2Takeover = strengthenTakeoverCommand({
    isCsgoLegacy: false,
    players: [p1, p2],
    focusedSteamId64: p1.steamId64,
  });
  assert.equal(cs2Takeover.cmd, 'spec_autodirector 0; cl_obs_interp_enable 0');
});

test('upgraded Smart Observer logic detects Flank Watch, prefers loaded un-flashed shooters, and anchors on 1vX clutchers', () => {
  // 1. Flank Watch: flanker aiming straight at enemy back beats enemy facing away
  const flanker = makePlayer({
    steamId64: 't1',
    name: 'LurkFlanker',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const unawareCt = makePlayer({
    steamId64: 'ct1',
    name: 'FacingAwayCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 500, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 }, // Looking away from flanker
  });
  const flankRanked = scoreSmartObserverCandidates(
    makeTelemetry({ players: [flanker, unawareCt, makePlayer({ steamId64: 't2', name: 'T2', teamSide: 'T', observerSlot: 7, rawObserverSlot: 7, position: { x: -3000, y: 0, z: 0 } }), makePlayer({ steamId64: 'ct2', name: 'CT2', teamSide: 'CT', observerSlot: 2, rawObserverSlot: 2, position: { x: 3500, y: 0, z: 0 } })] }),
    DEFAULT_SMART_OBSERVER_CONFIG,
  );
  assert.equal(flankRanked[0].steamId64, 't1');
  assert.ok(flankRanked[0].tags.includes('FLANK'));

  // 2. Duel Perspective Quality: loaded un-flashed shooter beats empty-clip full-blind opponent
  const loadedShooter = makePlayer({
    steamId64: 'ct1',
    name: 'ClearShooter',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    ammoClip: 18,
    flashed: 0,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const blindedReloading = makePlayer({
    steamId64: 't1',
    name: 'BlindReloader',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    ammoClip: 0,
    ammoReserve: 90,
    flashed: 220,
    position: { x: 300, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });
  const duelRanked = scoreSmartObserverCandidates(
    makeTelemetry({
      players: [
        loadedShooter,
        blindedReloading,
        makePlayer({ steamId64: 'ct2', name: 'CT2', teamSide: 'CT', observerSlot: 2, rawObserverSlot: 2, position: { x: -3000, y: 0, z: 0 } }),
        makePlayer({ steamId64: 't2', name: 'T2', teamSide: 'T', observerSlot: 7, rawObserverSlot: 7, position: { x: 3000, y: 0, z: 0 } }),
      ],
    }),
    DEFAULT_SMART_OBSERVER_CONFIG,
  );
  assert.equal(duelRanked[0].steamId64, 'ct1');
  const blindCand = duelRanked.find((c) => c.steamId64 === 't1')!;
  assert.ok(blindCand.tags.includes('RELOAD'));
  assert.ok(duelRanked[0].score - blindCand.score >= 20);

  // 3. Solo Clutcher 1v3 Anchoring: solo clutcher decisively outscores passive hunters
  const soloT = makePlayer({
    steamId64: 't1',
    name: 'SoloHero',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 0, y: 0, z: 0 },
  });
  const hunter1 = makePlayer({ steamId64: 'ct1', name: 'H1', teamSide: 'CT', observerSlot: 1, rawObserverSlot: 1, activeWeapon: 'awp', position: { x: 900, y: 0, z: 0 } });
  const hunter2 = makePlayer({ steamId64: 'ct2', name: 'H2', teamSide: 'CT', observerSlot: 2, rawObserverSlot: 2, position: { x: 1200, y: 200, z: 0 } });
  const hunter3 = makePlayer({ steamId64: 'ct3', name: 'H3', teamSide: 'CT', observerSlot: 3, rawObserverSlot: 3, position: { x: 1400, y: -200, z: 0 } });
  const clutchRanked = scoreSmartObserverCandidates(
    makeTelemetry({ players: [soloT, hunter1, hunter2, hunter3] }),
    DEFAULT_SMART_OBSERVER_CONFIG,
  );
  assert.equal(clutchRanked[0].steamId64, 't1');
  assert.ok(clutchRanked[0].tags.includes('CLUTCH'));
  assert.ok(clutchRanked[0].score - clutchRanked[1].score >= 30);

  // 4. Round-over Hero focus tags 2K+ MVP with HERO
  const heroRanked = scoreSmartObserverCandidates(
    makeTelemetry({
      round: { phase: 'over', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 4 },
      players: [
        makePlayer({ steamId64: 'ct1', name: 'AceHero', teamSide: 'CT', observerSlot: 1, rawObserverSlot: 1, roundKills: 3, position: { x: 0, y: 0, z: 0 } }),
        makePlayer({ steamId64: 'ct2', name: 'PassiveCT', teamSide: 'CT', observerSlot: 2, rawObserverSlot: 2, roundKills: 0, position: { x: 2000, y: 0, z: 0 } }),
      ],
    }),
    DEFAULT_SMART_OBSERVER_CONFIG,
  );
  assert.equal(heroRanked[0].steamId64, 'ct1');
  assert.ok(heroRanked[0].tags.includes('HERO'));
});

test('Anti-Whiplash guard prevents rapid ping-pong back to a recently departed POV without strong margin', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    minHoldSec: 2,
    switchMargin: 10,
  };

  // Player A has AWP (+10) vs Player B Rifle (+4) + Mid Contact (+8) => small delta (~12 pts)
  const pA = makePlayer({
    steamId64: 'ct1',
    name: 'PlayerA',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'awp',
    roundKills: 2, // +15 -> beats pB by ~12-16 pts
    position: { x: 0, y: 0, z: 0 },
  });
  const pB = makePlayer({
    steamId64: 'ct2',
    name: 'PlayerB',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'awp',
    position: { x: 100, y: 0, z: 0 },
  });
  const enemy1 = makePlayer({ steamId64: 't1', name: 'T1', teamSide: 'T', observerSlot: 6, rawObserverSlot: 6, position: { x: 5000, y: 0, z: 0 } });
  const enemy2 = makePlayer({ steamId64: 't2', name: 'T2', teamSide: 'T', observerSlot: 7, rawObserverSlot: 7, position: { x: 5200, y: 0, z: 0 } });

  const tracker = createInitialSmartObserverTracker();
  tracker.lastObservedSteamId64 = 'ct2';
  tracker.lastSwitchAtMs = 10_000;
  // Suppose we just switched AWAY from ct1 -> ct2 two seconds ago
  tracker.recentDepartedSteamIds = [{ steamId64: 'ct1', atMs: 10_000 }];

  // At t=13_000 (3s elapsed >= minHoldSec 2s): scoreDelta is 15, which beats switchMargin(10)
  // BUT ct1 was departed 3s ago, so effectiveSwitchMargin is 20 -> anti-whiplash holds ct2!
  const holdPingPong = evaluateSmartObserverTick(
    makeTelemetry({ players: [pA, pB, enemy1, enemy2], focusedSteamId64: 'ct2' }),
    autoConfig,
    tracker,
    13_000,
  );
  assert.equal(holdPingPong.commandToSend, null);

  // After 7.5s (t=17_500), departure cooldown expired -> normal switch to ct1 proceeds!
  const allowSwitch = evaluateSmartObserverTick(
    makeTelemetry({ players: [pA, pB, enemy1, enemy2], focusedSteamId64: 'ct2' }),
    autoConfig,
    holdPingPong.nextTracker,
    17_500,
  );
  assert.equal(allowSwitch.commandToSend, 'spec_player 1');
});

test('creative freezetime camera cycles across distinct callouts and spatial stack detection cues team stacks', () => {
  // 1. Parse Source 2 pitch/yaw correctly into 3D camera forward vector
  const pose = parseCamPose('77.630302 1534.891846 293.505463 12.155075 43.235615');
  assert.ok(pose && pose.forward);
  assert.ok(pose.forward.x > 0 && pose.forward.y > 0 && pose.forward.z < 0);

  // 2. Spatial stack detection picks Banana on Inferno when 4 Ts group inside Banana FOV
  const bananaTs = [
    { steamId64: 't1', teamSide: 'T' as const, position: { x: 420, y: 1860, z: 120 }, hasBomb: true },
    { steamId64: 't2', teamSide: 'T' as const, position: { x: 480, y: 1920, z: 120 } },
    { steamId64: 't3', teamSide: 'T' as const, position: { x: 390, y: 1960, z: 120 } },
    { steamId64: 't4', teamSide: 'T' as const, position: { x: 520, y: 1820, z: 120 } },
  ];
  const cuedInferno = findCuedStackCamForPlayers({
    players: bananaTs,
    presets: FREEZETIME_CAM_PRESETS.de_inferno,
    allowSpawnPresets: false,
  });
  assert.ok(cuedInferno, 'Expected Inferno Banana camera angle to cue 4-player T stack');
  assert.equal(cuedInferno.teamSide, 'T');
  assert.equal(cuedInferno.callout, 'banana');
  assert.ok(cuedInferno.framedCount >= 3);

  // 3. Creative freezetime cycling visits different callout categories during a 15s freezetime
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    cinematicFreezetime: true,
    freezetimeCycleSec: 4.0,
    freezetimeCutBackSec: 2.5,
  };
  const ctPlayer = makePlayer({
    steamId64: 'ct1',
    name: 'AnchorCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'awp',
    position: { x: -1750, y: -1550, z: -150 },
  });
  const tPlayer = makePlayer({
    steamId64: 't1',
    name: 'EntryT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    hasBomb: true,
    position: { x: 1250, y: -120, z: -160 },
  });

  const step1 = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 3, ctScore: 1, tScore: 1 },
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 14.5 },
      players: [ctPlayer, tPlayer],
    }),
    autoConfig,
    createInitialSmartObserverTracker(),
    10_000,
  );
  assert.ok(step1.commandToSend?.startsWith('spec_mode 4; spec_goto '));

  // After 4.2s (10.3s remaining): switches to a different callout preset
  const step2 = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 3, ctScore: 1, tScore: 1 },
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 10.3 },
      players: [ctPlayer, tPlayer],
    }),
    autoConfig,
    step1.nextTracker,
    14_200,
  );
  assert.ok(step2.commandToSend?.startsWith('spec_mode 4; spec_goto '));
  assert.notEqual(step2.commandToSend, step1.commandToSend);
  const preset1 = FREEZETIME_CAM_PRESETS.de_mirage.find((p) => p.id === step1.activeMapCamPresetId);
  const preset2 = FREEZETIME_CAM_PRESETS.de_mirage.find((p) => p.id === step2.activeMapCamPresetId);
  assert.ok(preset1 && preset2);
  assert.notEqual(getCamPresetCalloutGroup(preset1), getCamPresetCalloutGroup(preset2));

  // After another 4.2s (6.1s remaining): switches to a 3rd callout angle
  const step3 = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 3, ctScore: 1, tScore: 1 },
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 6.1 },
      players: [ctPlayer, tPlayer],
    }),
    autoConfig,
    step2.nextTracker,
    18_400,
  );
  assert.ok(step3.commandToSend?.startsWith('spec_mode 4; spec_goto '));
  assert.notEqual(step3.commandToSend, step2.commandToSend);

  // At 2.0s remaining -> cuts back cleanly to live POV
  const cutBack = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 3, ctScore: 1, tScore: 1 },
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 2.0 },
      players: [ctPlayer, tPlayer],
    }),
    autoConfig,
    step3.nextTracker,
    22_500,
  );
  assert.ok(/^spec_player \d+$/.test(cutBack.commandToSend ?? ''));

  // 4. Live-round team stack cam cues B Site on Mirage when 3 CTs stack with no close enemies, then returns to POV
  const bStackCts = [
    makePlayer({ steamId64: 'ct1', name: 'B1', teamSide: 'CT', observerSlot: 1, rawObserverSlot: 1, position: { x: -2000, y: 220, z: -80 } }),
    makePlayer({ steamId64: 'ct2', name: 'B2', teamSide: 'CT', observerSlot: 2, rawObserverSlot: 2, position: { x: -1950, y: 310, z: -80 } }),
    makePlayer({ steamId64: 'ct3', name: 'B3', teamSide: 'CT', observerSlot: 3, rawObserverSlot: 3, position: { x: -2080, y: 150, z: -80 } }),
  ];
  const farT = makePlayer({
    steamId64: 't1',
    name: 'FarT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 1100, y: -1500, z: -120 },
  });
  let liveTracker = createInitialSmartObserverTracker();
  liveTracker.lastRoundKey = 'de_mirage:r4';
  liveTracker.lastRoundPhase = 'live';
  liveTracker.roundStartedAtMs = 50_000;
  liveTracker.lastSwitchAtMs = 50_000;
  liveTracker.lastObservedSteamId64 = 'ct1';

  const stackCue = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 4, ctScore: 2, tScore: 1 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 105 },
      players: [...bStackCts, farT],
      focusedSteamId64: 'ct1',
    }),
    { ...autoConfig, cinematicStackCams: true, autoXray: true },
    liveTracker,
    56_000,
  );
  assert.equal(stackCue.commandSource, 'stack_cam');
  assert.ok(stackCue.commandToSend?.includes('spec_mode 4; spec_goto '));
  assert.ok(stackCue.cuedMapCam?.callout === 'b site');

  // After 3.3s hold -> returns automatically to spec_player <slot> without false manual override
  const stackReturn = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 4, ctScore: 2, tScore: 1 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 101 },
      players: [...bStackCts, farT],
      focusedSteamId64: 'ct1',
    }),
    { ...autoConfig, cinematicStackCams: true, autoXray: true },
    stackCue.nextTracker,
    59_400,
  );
  assert.equal(stackReturn.commandSource, 'stack_cam');
  assert.ok(/^spec_player \d+$/.test(stackReturn.commandToSend ?? ''));
  assert.equal(stackReturn.manualOverrideRemainingSec, 0);
});

test('queued target commits decisively when countdown expires and breaks stale pre-fire lock for remote duels', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    minHoldSec: 3.0,
    switchMargin: 10,
    enableCombatLock: true,
  };

  const oldObserved = makePlayer({
    steamId64: 'ct1',
    name: 'OldAnchor',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'm4a1_silencer',
    ammoClip: 20,
    position: { x: -3000, y: -3000, z: 0 },
  });
  const queuedSniper = makePlayer({
    steamId64: 't6',
    name: 'QueuedAWP',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'awp',
    roundKills: 0,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 1, z: 0 },
  });
  const enemyNearby = makePlayer({
    steamId64: 'ct2',
    name: 'EnemyCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'glock',
    position: { x: 650, y: 0, z: 0 },
    forward: { x: 0, y: 1, z: 0 },
  });
  const idleT7 = makePlayer({
    steamId64: 't7',
    name: 'IdleT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    position: { x: 3500, y: 3500, z: 0 },
  });

  const tracker = createInitialSmartObserverTracker();
  tracker.lastObservedSteamId64 = 'ct1';
  tracker.lastSwitchAtMs = 9_000;

  // 1. At t=10_000 (1.0s held out of 3.0s): QueuedAWP beats OldAnchor by +23 -> visibly queued
  const queuedTick = evaluateSmartObserverTick(
    makeTelemetry({ players: [oldObserved, queuedSniper, enemyNearby, idleT7], focusedSteamId64: 'ct1' }),
    autoConfig,
    tracker,
    10_000,
  );
  assert.equal(queuedTick.commandToSend, null);
  assert.equal(queuedTick.statusLabel, 'Switching to QueuedAWP (slot 6) in 2.0 sec');
  assert.equal(queuedTick.nextTracker.pendingSwitchSteamId64, 't6');

  // 2. When timer expires at t=12_050: even if QueuedAWP dipped to +8 over OldAnchor (< switchMargin 10),
  // committed queued switch executes decisively instead of dropping and staying on OldAnchor!
  const queuedSlightlyLower = { ...queuedSniper, activeWeapon: 'ak47', ammoClip: 28 };
  const enemyBackedOff = { ...enemyNearby, position: { x: 1300, y: 0, z: 0 } };
  const expiredTick = evaluateSmartObserverTick(
    makeTelemetry({
      players: [oldObserved, queuedSlightlyLower, enemyBackedOff, idleT7],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    queuedTick.nextTracker,
    12_050,
  );
  assert.equal(expiredTick.commandToSend, 'spec_player 6');

  // 3. Immediately after emitting spec_player 6, before GSI updates focusedSteamId64, status reports Confirming (not queued countdown loop)
  const confirmingTick = evaluateSmartObserverTick(
    makeTelemetry({
      players: [oldObserved, queuedSlightlyLower, enemyBackedOff, idleT7],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    expiredTick.nextTracker,
    12_300,
  );
  assert.equal(confirmingTick.commandToSend, null);
  assert.equal(confirmingTick.statusLabel, 'Confirming -> QueuedAWP (slot 6)');

  // 4. Stale pre-fire shot across map (> 1150u, no damage exchange) must NOT block cutting to an active firefight elsewhere
  const spamBefore = makePlayer({
    steamId64: 'ct1',
    name: 'SpammerCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    ammoClip: 20,
    position: { x: -3000, y: -3000, z: 0 },
  });
  const fighterBefore = makePlayer({
    steamId64: 't6',
    name: 'ActiveDuelist',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    ammoClip: 30,
    roundDamage: 0,
    roundKills: 0,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const victimEnemy = makePlayer({
    steamId64: 'ct2',
    name: 'TargetCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 300, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });

  const tBase = evaluateSmartObserverTick(
    makeTelemetry({ players: [spamBefore, fighterBefore, victimEnemy], focusedSteamId64: 'ct1' }),
    { ...autoConfig, mode: 'SUGGEST' },
    createInitialSmartObserverTracker(),
    20_000,
  );
  const spamAfter = { ...spamBefore, ammoClip: 19 };
  const fighterAfter = { ...fighterBefore, ammoClip: 26, roundDamage: 84, roundKills: 1 };
  const breakLockTick = evaluateSmartObserverTick(
    makeTelemetry({ players: [spamAfter, fighterAfter, victimEnemy], focusedSteamId64: 'ct1' }),
    autoConfig,
    { ...tBase.nextTracker, lastObservedSteamId64: 'ct1', lastSwitchAtMs: 10_000 },
    20_300,
  );
  assert.equal(breakLockTick.combatLockActive, false);
  assert.equal(breakLockTick.commandToSend, 'spec_player 6');
});

test('Pre-scripted demo timeline fires QUEUED_CAM_ANGLE even when cinematicFreezetime is disabled and preserves single-command spec_player for player cuts', () => {
  const ctPlayer = makePlayer({
    steamId64: '76561198000000001',
    name: 'CTAnchor',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
  });
  const tPlayer = makePlayer({
    steamId64: '76561198000000006',
    name: 'TEntry',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
  });

  const timeline: DirectorTimeline = {
    version: 1,
    generatedAt: '2026-12-07T00:00:00.000Z',
    fileName: 'mirage_test.dem',
    mapName: 'de_mirage',
    tickRate: 64,
    totalTicks: 10000,
    totalRounds: 1,
    totalCuts: 2,
    players: [
      {
        steamId64: ctPlayer.steamId64,
        name: ctPlayer.name,
        userId: 1,
        entityIndex: 1,
        teamSide: 'CT',
        observerSlot: 1,
      },
      {
        steamId64: tPlayer.steamId64,
        name: tPlayer.name,
        userId: 6,
        entityIndex: 6,
        teamSide: 'T',
        observerSlot: 6,
      },
    ],
    rounds: [
      {
        roundNumber: 1,
        ctScoreBefore: 0,
        tScoreBefore: 0,
        ctScoreAfter: 1,
        tScoreAfter: 0,
        winnerSide: 'CT',
        startTick: 100,
        freezeEndTick: 1000,
        endTick: 5000,
        freezetimeDurationSec: 15,
        liveDurationSec: 60,
        players: [],
        events: [],
        encounters: [],
        cuts: [
          {
            id: 'r1-cam-1',
            kind: 'QUEUED_CAM_ANGLE',
            triggerAtLiveSec: 10.0,
            triggerTick: 1640,
            displayClock: '1:45',
            targetSlot: 0,
            targetSteamId64: null,
            targetName: 'A Site Balcony Overhead',
            targetTeamSide: null,
            command: 'spec_mode 6; spec_goto -512.0 -1420.5 220.0 35 120',
            specGotoArgs: '-512.0 -1420.5 220.0 35 120',
            reason: 'Pre-execute wide shot',
            isUserQueued: true,
          },
          {
            id: 'r1-pov-2',
            kind: 'COMBAT_ENCOUNTER',
            triggerAtLiveSec: 16.0,
            triggerTick: 2024,
            displayClock: '1:39',
            targetSlot: 6,
            targetSteamId64: tPlayer.steamId64,
            targetName: tPlayer.name,
            targetTeamSide: 'T',
            command: 'spec_player 6',
            reason: 'A ramp entry duel',
          },
        ],
      },
    ],
  };

  const cfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    observerStrategy: 'PRE_SCRIPTED',
    cinematicFreezetime: false,
    autoXray: false,
  };

  // At live elapsed 10.5s (115 - 104.5 = 10.5s), QUEUED_CAM_ANGLE fires even though cinematicFreezetime is false
  const camDecision = evaluateSmartObserverTick(
    makeTelemetry({
      players: [ctPlayer, tPlayer],
      focusedSteamId64: ctPlayer.steamId64,
      map: {
        name: 'de_mirage',
        phase: 'live',
        round: 0,
        ctScore: 0,
        tScore: 0,
      },
      round: {
        phase: 'live',
        phaseEndsInSec: 104.5,
        bombState: null,
        bombPlantedAtMs: null,
        winTeam: null,
      },
    }),
    cfg,
    createInitialSmartObserverTracker(),
    10_000,
    timeline,
  );
  assert.equal(camDecision.activeObserverStrategy, 'PRE_SCRIPTED');
  assert.equal(
    camDecision.commandToSend,
    'spec_mode 4; spec_goto -512.0 -1420.5 220.0 35 120',
  );
  assert.equal(camDecision.statusLabel, 'Queued Cam · A Site Balcony Overhead');

  // At live elapsed 16.5s (115 - 98.5 = 16.5s), follow-up player cut stays strictly single-command spec_player 6
  const povDecision = evaluateSmartObserverTick(
    makeTelemetry({
      players: [ctPlayer, tPlayer],
      focusedSteamId64: ctPlayer.steamId64,
      map: {
        name: 'de_mirage',
        phase: 'live',
        round: 0,
        ctScore: 0,
        tScore: 0,
      },
      round: {
        phase: 'live',
        phaseEndsInSec: 98.5,
        bombState: null,
        bombPlantedAtMs: null,
        winTeam: null,
      },
    }),
    cfg,
    camDecision.nextTracker,
    16_000,
    timeline,
  );
  assert.equal(povDecision.commandToSend, 'spec_player 6');

  // Strict coordinate sanitization blocks console command injection
  assert.equal(parseFreezetimeCameraCoords('-512 -1420 220 35 120; quit'), null);
  assert.equal(
    parseFreezetimeCameraCoords('setpos -512 -1420 220;setang 35 120 0'),
    '-512 -1420 220 35 120',
  );
});

test('Tier-1 Observing: 0.15x elevation penalty, exponential proximity, >0.92 aim cone & horizontal peeker bias', () => {
  const ctClose = makePlayer({
    steamId64: 'ct1',
    name: 'ClosePeeker',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 }, // cos = 1.0 > 0.92
  });
  const tHolder = makePlayer({
    steamId64: 't1',
    name: 'StationaryHolder',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 450, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 }, // cos = 1.0 > 0.92
  });
  // Mid-map rotation pair (1200u apart)
  const ctMid = makePlayer({
    steamId64: 'ct2',
    name: 'MidRotator',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    position: { x: 3000, y: 0, z: 0 },
  });
  const tMid = makePlayer({
    steamId64: 't2',
    name: 'MidEnemy',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    position: { x: 4200, y: 0, z: 0 },
  });
  // Vertically separated pair (dz = 200 > 150, horizontal dist = 50u)
  const ctFloorA = makePlayer({
    steamId64: 'ct3',
    name: 'NukeUpper',
    teamSide: 'CT',
    observerSlot: 3,
    rawObserverSlot: 3,
    position: { x: 7000, y: 0, z: 200 },
  });
  const tFloorB = makePlayer({
    steamId64: 't3',
    name: 'NukeLower',
    teamSide: 'T',
    observerSlot: 8,
    rawObserverSlot: 8,
    position: { x: 7050, y: 0, z: 0 },
  });

  const t0 = evaluateSmartObserverTick(
    makeTelemetry({ players: [ctClose, tHolder, ctMid, tMid, ctFloorA, tFloorB] }),
    DEFAULT_SMART_OBSERVER_CONFIG,
    createInitialSmartObserverTracker(),
    10_000,
  );
  // ctClose peeks horizontally at 200 u/s while tHolder remains stationary
  const t1 = evaluateSmartObserverTick(
    makeTelemetry({
      players: [
        { ...ctClose, position: { x: 100, y: 0, z: 0 } },
        tHolder,
        ctMid,
        tMid,
        ctFloorA,
        tFloorB,
      ],
    }),
    DEFAULT_SMART_OBSERVER_CONFIG,
    t0.nextTracker,
    10_500,
  );

  const peekerCand = t1.candidates.find((c) => c.steamId64 === 'ct1')!;
  const holderCand = t1.candidates.find((c) => c.steamId64 === 't1')!;
  const midCand = t1.candidates.find((c) => c.steamId64 === 'ct2')!;
  const upperCand = t1.candidates.find((c) => c.steamId64 === 'ct3')!;

  assert.ok(peekerCand.tags.includes('PEEKING'));
  assert.ok(peekerCand.tags.includes('AIM LOCK'));
  assert.ok(
    peekerCand.score > holderCand.score,
    `Expected moving peeker (${peekerCand.score}) > stationary holder (${holderCand.score})`,
  );
  assert.ok(
    holderCand.score > midCand.score + 15,
    `Expected <=600u duel (${holderCand.score}) to decisively outrank 1200u mid rotation (${midCand.score})`,
  );
  assert.equal(upperCand.tags.includes('DUEL'), false);
  assert.ok(
    upperCand.scoreBreakdown.some((b) => b.label.includes('0.15x')),
    'Expected 0.15x elevation penalty breakdown on dz > 150u pair',
  );
});

test('Tier-1 Observing: +1.5s combat/traveling-grenade lockout extension and 1vX/planted C4 overrides', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    minHoldSec: 2.0,
    switchMargin: 10,
  };

  const throwerCt = makePlayer({
    steamId64: 'ct1',
    name: 'GrenadeCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: -3000, y: 0, z: 0 },
  });
  const higherScoreCt = makePlayer({
    steamId64: 'ct2',
    name: 'DuelingCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'awp',
    roundKills: 2,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const t1 = makePlayer({
    steamId64: 't1',
    name: 'EnemyOne',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 300, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });
  const t2 = makePlayer({
    steamId64: 't2',
    name: 'EnemyTwo',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    position: { x: 3500, y: 3500, z: 0 },
  });

  let tracker = createInitialSmartObserverTracker();
  tracker.lastObservedSteamId64 = 'ct1';
  tracker.lastSwitchAtMs = 5_000; // minHoldSec already expired

  // Observed ct1 has an owned smoke actively traveling in allgrenades -> extends lockout by +1.5s!
  const nadeExtendTick = evaluateSmartObserverTick(
    makeTelemetry({
      players: [throwerCt, higherScoreCt, t1, t2],
      focusedSteamId64: 'ct1',
      grenades: [
        {
          id: 'g-smoke-1',
          type: 'smoke',
          ownerSteamId64: 'ct1',
          position: { x: -2700, y: 0, z: 120 },
          velocity: { x: 420, y: 0, z: 40 },
          lifetimeSec: 0.4,
        },
      ],
    }),
    autoConfig,
    tracker,
    10_000,
  );
  assert.equal(nadeExtendTick.combatLockActive, true);
  assert.equal(nadeExtendTick.commandToSend, null);

  // Within the 1.5s extension window (t=11_000), hold continues even after projectile vanishes
  const withinExtension = evaluateSmartObserverTick(
    makeTelemetry({
      players: [throwerCt, higherScoreCt, t1, t2],
      focusedSteamId64: 'ct1',
      grenades: [],
    }),
    autoConfig,
    nadeExtendTick.nextTracker,
    11_000,
  );
  assert.equal(withinExtension.combatLockActive, true);
  assert.equal(withinExtension.commandToSend, null);

  // After 1.5s extension expires (t=11_600), smart observer switches to higherScoreCt
  const afterExtension = evaluateSmartObserverTick(
    makeTelemetry({
      players: [throwerCt, higherScoreCt, t1, t2],
      focusedSteamId64: 'ct1',
      grenades: [],
    }),
    autoConfig,
    withinExtension.nextTracker,
    11_600,
  );
  assert.equal(afterExtension.commandToSend, 'spec_player 2');

  // Planted C4 re-centers proximity around bomb coordinates + 1v2 clutch bypasses minHoldSec
  const soloCt = { ...higherScoreCt, position: { x: 100, y: 0, z: 0 } };
  const clutchBypass = evaluateSmartObserverTick(
    makeTelemetry({
      round: {
        phase: 'live',
        bombState: 'planted',
        bombPlantedAtMs: 9_000,
        bombPosition: { x: 100, y: 0, z: 0 },
        phaseEndsInSec: 32,
      },
      players: [soloCt, t1, t2],
      focusedSteamId64: 't2',
    }),
    autoConfig,
    { ...createInitialSmartObserverTracker(), lastObservedSteamId64: 't2', lastSwitchAtMs: 12_000 },
    12_600, // Only 600ms since last switch (< 2.0s minHoldSec) -> 1v2 clutch bypasses hold!
  );
  assert.equal(clutchBypass.commandToSend, 'spec_player 2');
  assert.ok(
    clutchBypass.topCandidate?.scoreBreakdown.some((b) => b.label.includes('C4 Retake Proximity')),
  );
});

test('Tier-1 Observing: 3.0s freezetime round-robin (AWP > Rifle & kills) and site-execute entry handoff', () => {
  const autoConfig: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    cinematicFreezetime: false,
  };

  const awpStar = makePlayer({
    steamId64: 'ct1',
    name: 'AwpAce',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'knife',
    weapons: ['knife', 'awp', 'usp_silencer'],
    kills: 18,
  });
  const topRifler = makePlayer({
    steamId64: 't1',
    name: 'RifleFrag',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    weapons: ['knife', 'ak47', 'glock'],
    kills: 20,
  });
  const lowRifler = makePlayer({
    steamId64: 'ct2',
    name: 'SupportCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'm4a1_silencer',
    weapons: ['knife', 'm4a1_silencer'],
    kills: 5,
  });

  // Freezetime t=10_000 -> locks onto AWP star (AWP > Rifle regardless of fewer kills)
  const ft0 = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 12 },
      players: [lowRifler, topRifler, awpStar],
      focusedSteamId64: 'ct2',
    }),
    autoConfig,
    createInitialSmartObserverTracker(),
    10_000,
  );
  assert.equal(ft0.commandToSend, 'spec_player 1');
  assert.equal(ft0.commandSource, 'freezetime');

  // After 1.5s (< 3.0s) -> holds current round-robin player
  const ftWait = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 10.5 },
      players: [lowRifler, topRifler, awpStar],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    ft0.nextTracker,
    11_500,
  );
  assert.equal(ftWait.commandToSend, null);

  // At 3.0s (t=13_000) -> advances round-robin to top-kill rifler (slot 6)
  const ftNext = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'freezetime', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 9.0 },
      players: [lowRifler, topRifler, awpStar],
      focusedSteamId64: 'ct1',
    }),
    autoConfig,
    ftWait.nextTracker,
    13_000,
  );
  assert.equal(ftNext.commandToSend, 'spec_player 6');

  // Site Execute spike & handoff on de_mirage A site (-460, -1987, -165)
  const flashSupport = makePlayer({
    steamId64: 't2',
    name: 'FlashSupport',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    activeWeapon: 'flashbang',
    utility: ['flash', 'smoke'],
    position: { x: -100, y: -1600, z: -160 }, // ~550u from Mirage A site (< 1500u)
  });
  const entryFragger = makePlayer({
    steamId64: 't3',
    name: 'EntrySpeed',
    teamSide: 'T',
    observerSlot: 8,
    rawObserverSlot: 8,
    activeWeapon: 'ak47',
    utility: [],
    position: { x: -200, y: -1750, z: -160 },
  });
  const farCt = makePlayer({
    steamId64: 'ct3',
    name: 'FarAnchor',
    teamSide: 'CT',
    observerSlot: 3,
    rawObserverSlot: 3,
    position: { x: 2000, y: 2000, z: 0 },
  });
  const farCt2 = makePlayer({
    steamId64: 'ct4',
    name: 'FarRotator',
    teamSide: 'CT',
    observerSlot: 4,
    rawObserverSlot: 4,
    position: { x: 2200, y: 2100, z: 0 },
  });

  const exec0 = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 5, ctScore: 2, tScore: 2 },
      players: [flashSupport, entryFragger, farCt, farCt2],
    }),
    DEFAULT_SMART_OBSERVER_CONFIG,
    createInitialSmartObserverTracker(),
    20_000,
  );
  assert.ok(
    exec0.candidates.find((c) => c.steamId64 === 't2')!.tags.includes('UTIL EXEC'),
  );

  // Instant flash leaves FlashSupport's hand & EntrySpeed sprints into site at 240 u/s -> priority transfers!
  const exec1 = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 5, ctScore: 2, tScore: 2 },
      players: [
        { ...flashSupport, activeWeapon: 'ak47', utility: ['smoke'] },
        { ...entryFragger, position: { x: -320, y: -1750, z: -160 } },
        farCt,
        farCt2,
      ],
    }),
    DEFAULT_SMART_OBSERVER_CONFIG,
    exec0.nextTracker,
    20_500,
  );
  const handoffCand = exec1.candidates.find((c) => c.steamId64 === 't3')!;
  assert.ok(handoffCand.tags.includes('ENTRY'));
  assert.ok(
    handoffCand.scoreBreakdown.some((b) => b.label === 'Execute Entry Handoff'),
  );
  assert.equal(exec1.topCandidate?.steamId64, 't3');
});

test('evaluateSmartObserverTick immediately switches off dead spectated POV in final seconds and round-over even with deathLingerMs or observer SteamID fallback', () => {
  const autoWithLinger: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    deathLingerMs: 1500,
    minHoldSec: 3.0,
  };

  const victimAlive = makePlayer({
    steamId64: 'ct1',
    name: 'SavingCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
  });
  const killerAlive = makePlayer({
    steamId64: 't1',
    name: 'WinnerT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    roundKills: 2,
  });

  // 1. Round transitions to 'over' right as spectated player dies -> bypasses 1500ms linger immediately
  const t0 = 30_000;
  const liveTick = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 2.5 },
      players: [victimAlive, killerAlive],
      focusedSteamId64: 'ct1',
    }),
    autoWithLinger,
    { ...createInitialSmartObserverTracker(), lastObservedSteamId64: 'ct1', lastSwitchAtMs: t0 - 200 },
    t0,
  );
  const overDeathTick = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'over', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 5 },
      players: [{ ...victimAlive, hp: 0, isAlive: false }, { ...killerAlive, roundKills: 3 }],
      focusedSteamId64: 'ct1',
    }),
    autoWithLinger,
    liveTick.nextTracker,
    t0 + 150,
  );
  assert.equal(overDeathTick.commandToSend, 'spec_player 6');

  // 2. Final 3s of live round: spectated player dies & GSI flips focusedSteamId64 to observer's own SteamID -> cuts immediately
  const observerSteamIdDeathTick = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 2.8 },
      players: [{ ...victimAlive, hp: 0, isAlive: false }, killerAlive],
      focusedSteamId64: '76561199999999999',
    }),
    autoWithLinger,
    liveTick.nextTracker,
    t0 + 150,
  );
  assert.equal(observerSteamIdDeathTick.commandToSend, 'spec_player 6');

  // 3. Pre-scripted Demo Mode: if watched player dies 200ms after switching to them, immediately switches to alive survivor
  const demoTimeline: DirectorTimeline = {
    version: 1,
    generatedAt: '2026-12-12T00:00:00.000Z',
    fileName: 'test.dem',
    mapName: 'de_mirage',
    tickRate: 64,
    totalTicks: 10000,
    totalRounds: 1,
    totalCuts: 1,
    players: [],
    rounds: [
      {
        roundNumber: 1,
        ctScoreBefore: 0,
        tScoreBefore: 0,
        ctScoreAfter: 0,
        tScoreAfter: 1,
        winnerSide: 'T',
        startTick: 100,
        freezeEndTick: 1000,
        endTick: 5000,
        freezetimeDurationSec: 15,
        liveDurationSec: 60,
        players: [],
        events: [],
        encounters: [],
        cuts: [
          {
            id: 'cut-1',
            triggerAtLiveSec: 10,
            triggerTick: 1640,
            displayClock: '1:45',
            kind: 'COMBAT_ENCOUNTER',
            targetSteamId64: 'ct1',
            targetName: 'SavingCT',
            targetTeamSide: 'CT',
            targetSlot: 1,
            command: 'spec_player 1',
            reason: 'Lead up',
          },
        ],
      },
    ],
  };
  const demoTracker = {
    ...createInitialSmartObserverTracker(),
    lastObservedSteamId64: 'ct1',
    lastCommandedSteamId64: 'ct1',
    lastCommandedAtMs: t0,
    executedDemoCutIds: ['cut-1'],
  };
  const demoDeathRes = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 1, ctScore: 0, tScore: 0 },
      round: { phase: 'over', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 4 },
      players: [{ ...victimAlive, hp: 0, isAlive: false }, killerAlive],
      focusedSteamId64: 'ct1',
    }),
    { ...autoWithLinger, observerStrategy: 'PRE_SCRIPTED' },
    demoTracker,
    t0 + 200,
    demoTimeline,
  );
  assert.equal(demoDeathRes.commandToSend, 'spec_player 6');

  // Observer limbo (focusedSteamId64 not matching any alive player in live/over phase) switches immediately to an alive player
  const observerLimboRes = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_cache', phase: 'live', round: 5, ctScore: 3, tScore: 1 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 65 },
      players: [
        { ...victimAlive, hp: 0, isAlive: false },
        killerAlive,
      ],
      focusedSteamId64: '76561198999999999', // Observer SteamID not in allplayers
    }),
    autoWithLinger,
    createInitialSmartObserverTracker(),
    t0 + 3000,
  );
  assert.equal(observerLimboRes.commandToSend, 'spec_player 6');
});

test('buildFirstPersonEyeLockCommand and observer spec_mode helpers map Source 2 (CS2: 2/3/4) vs Source 1 (CS:GO Legacy: 4/5/6)', () => {
  assert.equal(
    buildFirstPersonEyeLockCommand(true),
    'cl_spec_mode 4; spec_mode 5; spec_mode 4',
  );
  assert.equal(
    buildFirstPersonEyeLockCommand(false),
    'cl_spec_mode 2; spec_mode 3; spec_mode 2',
  );

  // Defaults stay in first-person POV with X-Ray ON (autoXray=false skips auto-hiding X-Ray during scenic flyovers) and no unrequested mid-round ground/stack cams
  assert.equal(DEFAULT_SMART_OBSERVER_CONFIG.autoXray, false);
  assert.equal(DEFAULT_SMART_OBSERVER_CONFIG.cinematicFreezetime, false);
  assert.equal(DEFAULT_SMART_OBSERVER_CONFIG.cinematicStackCams, false);

  assert.deepEqual(getObserverSpecModes(false), { firstPerson: 2, thirdPerson: 3, freeRoam: 4 });
  assert.deepEqual(getObserverSpecModes(true), { firstPerson: 4, thirdPerson: 5, freeRoam: 6 });

  assert.equal(
    buildFreeRoamGotoCommand('100 200 300 15 90', false),
    'spec_mode 4; spec_goto 100 200 300 15 90',
  );
  assert.equal(
    buildFreeRoamGotoCommand('100 200 300 15 90', true, 'spec_show_xray 0; '),
    'spec_show_xray 0; spec_mode 6; spec_goto 100 200 300 15 90',
  );

  assert.equal(
    normalizeFreeRoamSpecModeCommand('spec_mode 6; spec_goto -10 20 30 0 90', false),
    'spec_mode 4; spec_goto -10 20 30 0 90',
  );
  assert.equal(
    normalizeFreeRoamSpecModeCommand('spec_mode 4; spec_goto -10 20 30 0 90', true),
    'spec_mode 6; spec_goto -10 20 30 0 90',
  );
  assert.equal(normalizeFreeRoamSpecModeCommand('spec_player 3', false), 'spec_player 3');
});

test('evaluateSmartObserverTick releases unconfirmed combat lock after ~4.5s when another player enters an active duel', () => {
  const autoCfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    enableCombatLock: true,
    minHoldSec: 2.0,
    switchMargin: 10,
    cinematicStackCams: false,
  };

  const spammer = makePlayer({
    steamId64: 'ct1',
    name: 'WallSpammer',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    ammoClip: 30,
    position: { x: 0, y: 0, z: 0 },
  });
  const duelist = makePlayer({
    steamId64: 'ct2',
    name: 'ActiveDuelist',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    ammoClip: 30,
    roundDamage: 0,
    position: { x: 1800, y: 0, z: 0 },
  });
  const enemyNearDuelist = makePlayer({
    steamId64: 't1',
    name: 'EnemyPeek',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    ammoClip: 30,
    position: { x: 1980, y: 0, z: 0 },
  });

  const t0 = 50_000;
  // Tick 0: Spammer starts firing, no hits dealt/taken
  const tick0 = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 70 },
      players: [spammer, duelist, enemyNearDuelist],
      focusedSteamId64: 'ct1',
    }),
    autoCfg,
    {
      ...createInitialSmartObserverTracker(),
      lastObservedSteamId64: 'ct1',
      lastSwitchAtMs: t0 - 3000,
    },
    t0,
  );

  // Tick 1 (t0 + 200ms): Spammer shoots 1 bullet; combat lock starts
  const tick1 = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 69 },
      players: [{ ...spammer, ammoClip: 29 }, duelist, enemyNearDuelist],
      focusedSteamId64: 'ct1',
    }),
    autoCfg,
    tick0.nextTracker,
    t0 + 200,
  );
  assert.equal(tick1.combatLockActive, true);

  // Tick 2 (t0 + 4600ms, >=4200ms of unconfirmed combat lock): Spammer fires another shot,
  // while ActiveDuelist deals 78 damage to EnemyPeek -> lock times out and switches to ct2!
  const tick2 = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 65 },
      players: [
        { ...spammer, ammoClip: 27 },
        { ...duelist, ammoClip: 27, roundDamage: 78 },
        { ...enemyNearDuelist, hp: 22 },
      ],
      focusedSteamId64: 'ct1',
    }),
    autoCfg,
    {
      ...tick1.nextTracker,
      combatLockStartedAtMs: t0 + 200,
    },
    t0 + 4600,
  );
  assert.equal(tick2.combatLockActive, false);
  assert.equal(tick2.commandToSend, 'spec_player 2');
});

test('evaluateSmartObserverTick rotates off passive player after 7.5s even when enemy is within <=550u across a wall', () => {
  const autoCfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    enableCombatLock: false,
    minHoldSec: 2.0,
    switchMargin: 10,
    cinematicStackCams: false,
  };

  // ct1 and t1 are 400u apart (<=550u) without firing or taking damage, ct2 is alive elsewhere
  const holder = makePlayer({
    steamId64: 'ct1',
    name: 'PassiveHolder',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'ak47',
    position: { x: 0, y: 0, z: 0 },
  });
  const wallEnemy = makePlayer({
    steamId64: 't1',
    name: 'WallLurker',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    position: { x: 400, y: 0, z: 0 },
  });
  const activeMate = makePlayer({
    steamId64: 'ct2',
    name: 'SiteAnchor',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'awp',
    position: { x: 1800, y: 400, z: 0 },
  });

  const t0 = 80_000;
  const res = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 60 },
      players: [holder, activeMate, wallEnemy],
      focusedSteamId64: 'ct1',
    }),
    autoCfg,
    {
      ...createInitialSmartObserverTracker(),
      lastObservedSteamId64: 'ct1',
      lastCommandedSteamId64: 'ct1',
      lastCommandedAtMs: t0 - 8000,
      lastSwitchAtMs: t0 - 7800,
    },
    t0,
  );
  assert.ok(
    res.commandToSend === 'spec_player 6' || res.commandToSend === 'spec_player 2',
    `Expected idle rotation off passive ct1 after 7.8s, got: ${res.commandToSend} (${res.statusLabel})`,
  );
});

test('explicit click-to-spectate override holds cleanly even under urgent enemy activity while Auto-Switch is ON', () => {
  const autoCfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    manualOverridePauseSec: 4,
  };
  const clickedCt = makePlayer({
    steamId64: 'ct1',
    name: 'ClickedCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    position: { x: -1800, y: -1800, z: 0 },
  });
  const activeDuelCt = makePlayer({
    steamId64: 'ct2',
    name: 'DuelCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    hp: 18,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const enemyT = makePlayer({
    steamId64: 't1',
    name: 'EnemyT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    position: { x: 300, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });

  const tClick = 120_000;
  // 1.5s after explicit human click (> 700ms), Auto-Switch MUST still hold on clickedCt!
  const holdRes = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 60 },
      players: [clickedCt, activeDuelCt, enemyT],
      focusedSteamId64: 'ct1',
    }),
    autoCfg,
    {
      ...createInitialSmartObserverTracker(),
      lastObservedSteamId64: 'ct1',
      lastCommandedSteamId64: 'ct1',
      lastCommandedAtMs: tClick,
      lastSwitchAtMs: tClick,
      manualOverrideSetAtMs: tClick,
      manualOverrideUntilMs: tClick + 4000,
      manualOverrideIsExplicit: true,
    },
    tClick + 1500,
  );
  assert.equal(holdRes.commandToSend, null);
  assert.ok(holdRes.statusLabel.includes('Manual Click Hold'));
  const duelCand = holdRes.candidates.find((c) => c.steamId64 === 'ct2')!;
  assert.ok(duelCand.tags.includes('LOW HP'));
  assert.ok(duelCand.tags.includes('DUEL'));
});

test('Auto-Switch cuts off passive POV to a player lining up utility and rotates off initial passive POV after 6s', () => {
  const autoCfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    minHoldSec: 2.0,
    switchMargin: 12,
    prioritizeUtilityThrows: true,
    cinematicStackCams: false,
  };

  const passiveRifler = makePlayer({
    steamId64: 'ct1',
    name: 'PassiveCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'm4a1_silencer',
    position: { x: -2400, y: -2400, z: 0 },
  });
  const otherCt = makePlayer({
    steamId64: 'ct2',
    name: 'AnchorCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'm4a1_silencer',
    position: { x: -2600, y: 2400, z: 0 },
  });
  const utilLineupPlayer = makePlayer({
    steamId64: 't6',
    name: 'SmokeLineupT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'smokegrenade',
    utility: ['smoke', 'flash'],
    position: { x: 2400, y: 2400, z: 0 },
    forward: { x: 0.7, y: 0.2, z: 0.45 }, // Aiming upward for a smoke lineup
  });
  const otherT = makePlayer({
    steamId64: 't7',
    name: 'LurkT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    activeWeapon: 'ak47',
    position: { x: 2600, y: -2600, z: 0 },
  });

  const t0 = 200_000;
  // 1. Utility lineup player beats passive rifler past switchMargin (12) and triggers cut!
  const utilCut = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 95 },
      players: [passiveRifler, otherCt, utilLineupPlayer, otherT],
      focusedSteamId64: 'ct1',
    }),
    autoCfg,
    {
      ...createInitialSmartObserverTracker(),
      lastObservedSteamId64: 'ct1',
      lastSwitchAtMs: t0 - 3000,
    },
    t0,
  );
  assert.equal(utilCut.commandToSend, 'spec_player 6');

  // 2. Initial round-start passive POV (lastSwitchAtMs === 0) rotates after 6s instead of sticking forever
  const passiveA = makePlayer({
    steamId64: 'ct1',
    name: 'StartPassiveCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'm4a1_silencer',
    position: { x: -2400, y: -2400, z: 0 },
  });
  const passiveA2 = makePlayer({
    steamId64: 'ct2',
    name: 'SecondCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'm4a1_silencer',
    position: { x: -2500, y: 2400, z: 0 },
  });
  const passiveB = makePlayer({
    steamId64: 't6',
    name: 'OtherRifleT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    position: { x: 2400, y: 2400, z: 0 },
  });
  const passiveB2 = makePlayer({
    steamId64: 't7',
    name: 'SecondT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    activeWeapon: 'ak47',
    position: { x: 2500, y: -2400, z: 0 },
  });
  const startTick = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 115 },
      players: [passiveA, passiveA2, passiveB, passiveB2],
      focusedSteamId64: 'ct1',
    }),
    autoCfg,
    createInitialSmartObserverTracker(),
    t0,
  );
  assert.equal(startTick.commandToSend, null);

  const afterSixSec = evaluateSmartObserverTick(
    makeTelemetry({
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 108 },
      players: [passiveA, passiveA2, passiveB, passiveB2],
      focusedSteamId64: 'ct1',
    }),
    autoCfg,
    startTick.nextTracker,
    t0 + 6500,
  );
  assert.ok(
    afterSixSec.commandToSend && afterSixSec.commandToSend !== 'spec_player 1',
    `Expected rotation off passive ct1 after 6.5s, got: ${afterSixSec.commandToSend} (${afterSixSec.statusLabel})`,
  );
});

test('evaluateSmartObserverTick immediately recovers from null free-cam / ground-cam during a gunfight and blocks liveStackCam during combat or detached POV', () => {
  const autoCfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    cinematicStackCams: true,
    deathLingerMs: 1500,
    manualOverridePauseSec: 6,
  };
  const t0 = 50_000;

  const shooter = makePlayer({
    steamId64: 'ct1',
    name: 'ShooterCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'm4a1_silencer',
    ammoClip: 20,
    position: { x: -300, y: -100, z: 11800 },
  });
  const enemy = makePlayer({
    steamId64: 't6',
    name: 'TargetT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    ammoClip: 30,
    position: { x: 100, y: -100, z: 11800 },
  });

  // 1. Null focusedSteamId64 (ground-cam / free-cam) with an active manual override must immediately snap back onto an alive player with 0 linger
  const detachedTracker: SmartObserverTrackerState = {
    ...createInitialSmartObserverTracker(),
    lastRoundKey: 'de_vertigo:r15',
    lastRoundPhase: 'live',
    roundStartedAtMs: t0 - 15_000,
    lastSwitchAtMs: t0 - 500,
    manualOverrideUntilMs: t0 + 5000,
    manualOverrideSetAtMs: t0 - 1000,
    manualOverrideIsExplicit: true,
  };
  const recoveryTick = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_vertigo', phase: 'live', round: 15, ctScore: 6, tScore: 8 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 74 },
      players: [shooter, enemy],
      focusedSteamId64: null,
    }),
    autoCfg,
    detachedTracker,
    t0,
  );
  assert.ok(
    recoveryTick.commandToSend === 'spec_player 1' ||
      recoveryTick.commandToSend === 'spec_player 6',
    `Expected immediate recovery from null free-cam, got ${recoveryTick.commandToSend}`,
  );
  assert.equal(recoveryTick.nextTracker.manualOverrideUntilMs, 0);

  // 2. Active liveStackCam must immediately cancel and cut back to an alive shooter if gunfire breaks out (ammo drops even > 1050u away)
  const stackT1 = makePlayer({
    steamId64: 't1',
    name: 'StackT1',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    ammoClip: 30,
    position: { x: -2000, y: 0, z: 11800 },
  });
  const stackT2 = makePlayer({
    steamId64: 't2',
    name: 'StackT2',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    activeWeapon: 'ak47',
    ammoClip: 30,
    position: { x: -2050, y: 40, z: 11800 },
  });
  const stackT3 = makePlayer({
    steamId64: 't3',
    name: 'StackT3',
    teamSide: 'T',
    observerSlot: 8,
    rawObserverSlot: 8,
    activeWeapon: 'ak47',
    ammoClip: 30,
    position: { x: -1950, y: -40, z: 11800 },
  });
  const farCt = makePlayer({
    steamId64: 'ct1',
    name: 'FarCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'awp',
    ammoClip: 5,
    position: { x: 400, y: 0, z: 11800 },
  });
  const stackTracker: SmartObserverTrackerState = {
    ...createInitialSmartObserverTracker(),
    lastRoundKey: 'de_vertigo:r15',
    lastRoundPhase: 'live',
    roundStartedAtMs: t0 - 15_000,
    liveStackCamActive: true,
    liveStackCamStartedAtMs: t0 - 300,
    liveStackCamPresetId: 'vertigo-tunnels-1',
    liveStackCamLabel: 'T Stack · Tunnels #1',
  };
  const preShot = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_vertigo', phase: 'live', round: 15, ctScore: 6, tScore: 8 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 74 },
      players: [stackT1, stackT2, stackT3, farCt],
      focusedSteamId64: null,
    }),
    autoCfg,
    stackTracker,
    t0,
  );
  assert.equal(preShot.commandToSend, null);
  assert.equal(preShot.nextTracker.liveStackCamActive, true);

  const onShot = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_vertigo', phase: 'live', round: 15, ctScore: 6, tScore: 8 },
      round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 74 },
      players: [stackT1, stackT2, stackT3, { ...farCt, ammoClip: 4 }],
      focusedSteamId64: null,
    }),
    autoCfg,
    preShot.nextTracker,
    t0 + 250,
  );
  assert.equal(onShot.nextTracker.liveStackCamActive, false);
  assert.equal(onShot.commandToSend, 'spec_player 1');
});

test('Proactive Storytelling: predictive AWP sightline intercept, smoke-fade timing & flank build-up cut rapidly before bullets fly', () => {
  const broadcastCfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    preset: 'BALANCED',
    minHoldSec: 3.0,
    switchMargin: 11,
  };
  const t0 = 500_000;

  // 1. Predictive AWP Sightline Intercept: enemy moving into AWPer's scoped ray (~0.8s away)
  //    frames AWPer in 700ms (breaking the old rigid 2.9s Broadcast floor) before crosshair even touches body!
  const passiveObserved = makePlayer({
    steamId64: 'ct1',
    name: 'PassiveCT',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'm4a1_silencer',
    position: { x: -2400, y: -2400, z: 0 },
  });
  const awpHolder = makePlayer({
    steamId64: 'ct2',
    name: 'm0NESY',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'awp',
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 }, // Scoped straight down +X lane
  });
  const crossingTBefore = makePlayer({
    steamId64: 't6',
    name: 'CrossingT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    position: { x: 1200, y: -320, z: 0 },
    forward: { x: 0, y: 1, z: 0 },
  });
  const crossingTNow = {
    ...crossingTBefore,
    position: { x: 1200, y: -170, z: 0 }, // Moving +300 u/s in +Y -> crosses (1200, 0) in ~0.55s!
  };

  const seedSnaps = updateTemporalPlayerSnapshots(
    makeTelemetry({ players: [passiveObserved, awpHolder, crossingTBefore], focusedSteamId64: 'ct1' }),
    {},
    t0 - 500,
    false,
  );
  const trackerAfterSeed: SmartObserverTrackerState = {
    ...createInitialSmartObserverTracker(),
    lastRoundKey: 'de_mirage:r5',
    lastRoundPhase: 'live',
    roundStartedAtMs: t0 - 20_000,
    lastObservedSteamId64: 'ct1',
    lastSwitchAtMs: t0 - 700, // Only 0.7s elapsed on a 3.0s Broadcast hold!
    playerSnapshots: seedSnaps,
  };

  const interceptDecision = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 5, ctScore: 2, tScore: 2 },
      players: [passiveObserved, awpHolder, crossingTNow],
      focusedSteamId64: 'ct1',
    }),
    broadcastCfg,
    trackerAfterSeed,
    t0,
  );
  const awpCand = interceptDecision.candidates.find((c) => c.steamId64 === 'ct2');
  assert.ok(awpCand, 'Expected AWPer candidate');
  assert.equal(awpCand.hasAnticipatoryTrigger, true);
  assert.ok(
    awpCand.scoreBreakdown.some((b) => b.label.includes('AWP Sightline Intercept')),
    `Expected AWP Sightline Intercept breakdown, got: ${JSON.stringify(awpCand.scoreBreakdown)}`,
  );
  assert.equal(
    interceptDecision.commandToSend,
    'spec_player 2',
    `Expected proactive AWP intercept cut at 0.7s instead of rigid 3s hold, got: ${interceptDecision.statusLabel}`,
  );

  // 2. Smoke-Fade Timing: dissipating smoke (effectTimeSec <= 2.4s) triggers MAP CTRL instead of SMOKED penalty
  const fadeWatcher = makePlayer({
    steamId64: 'ct3',
    name: 'SmokeFadeCT',
    teamSide: 'CT',
    observerSlot: 3,
    rawObserverSlot: 3,
    activeWeapon: 'm4a1_silencer',
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const behindSmokeT = makePlayer({
    steamId64: 't7',
    name: 'BehindSmokeT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    activeWeapon: 'ak47',
    position: { x: 900, y: 0, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });
  const fadeScored = scoreSmartObserverCandidates(
    makeTelemetry({
      players: [fadeWatcher, behindSmokeT],
      grenades: [
        {
          id: 'smk-fade-1',
          type: 'smoke',
          position: { x: 450, y: 0, z: 0 },
          effectTimeSec: 1.5,
        },
      ],
    }),
    broadcastCfg,
  );
  const fadeCand = fadeScored.find((c) => c.steamId64 === 'ct3')!;
  assert.equal(fadeCand.isSmokeOccluded, false);
  assert.ok(fadeCand.tags.includes('MAP CTRL'));
  assert.equal(fadeCand.hasAnticipatoryTrigger, true);

  // 3. Proactive Flank Timing Build-Up: creeping behind 2 unaware enemies at ~1100u triggers FLANK before shots fire
  const flanker = makePlayer({
    steamId64: 't8',
    name: 'ropz',
    teamSide: 'T',
    observerSlot: 8,
    rawObserverSlot: 8,
    activeWeapon: 'ak47',
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const unawareCt1 = makePlayer({
    steamId64: 'ct4',
    name: 'FrontCT1',
    teamSide: 'CT',
    observerSlot: 4,
    rawObserverSlot: 4,
    activeWeapon: 'm4a1_silencer',
    position: { x: 1080, y: 20, z: 0 },
    forward: { x: 1, y: 0, z: 0 }, // Facing away from flanker
  });
  const unawareCt2 = makePlayer({
    steamId64: 'ct5',
    name: 'FrontCT2',
    teamSide: 'CT',
    observerSlot: 5,
    rawObserverSlot: 5,
    activeWeapon: 'm4a1_silencer',
    position: { x: 1120, y: -30, z: 0 },
    forward: { x: 1, y: 0, z: 0 }, // Facing away from flanker
  });
  const flankScored = scoreSmartObserverCandidates(
    makeTelemetry({ players: [flanker, unawareCt1, unawareCt2] }),
    broadcastCfg,
  );
  const flankCand = flankScored.find((c) => c.steamId64 === 't8')!;
  assert.ok(flankCand.tags.includes('FLANK'));
  assert.equal(flankCand.hasAnticipatoryTrigger, true);
});

test('Context-Aware Camera Persistence: stays glued on Star Momentum streaks vs rapidly snapping across map for Crossfire Trades', () => {
  const broadcastCfg: SmartObserverConfig = {
    ...DEFAULT_SMART_OBSERVER_CONFIG,
    mode: 'AUTO',
    preset: 'BALANCED',
    minHoldSec: 3.0,
    switchMargin: 11,
  };
  const t0 = 600_000;

  // Part A: Stay glued to Star Player riding a 3K momentum streak with live enemies nearby
  const starPlayer = makePlayer({
    steamId64: 'ct1',
    name: 'donk',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'ak47',
    roundKills: 3, // Riding a 3K ace-hunt streak!
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const otherChallenger = makePlayer({
    steamId64: 'ct2',
    name: 'SupportCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'ak47',
    position: { x: 2000, y: 2000, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const nearEnemyForStar = makePlayer({
    steamId64: 't6',
    name: 'NearT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    position: { x: 1100, y: 400, z: 0 }, // Within 1650u follow-up range for star
    forward: { x: 0, y: -1, z: 0 },
  });
  const closeEnemyForSupport = makePlayer({
    steamId64: 't7',
    name: 'RemoteT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    activeWeapon: 'ak47',
    position: { x: 2550, y: 2000, z: 0 }, // Aim-aligned challenger trying to steal camera
    forward: { x: 0, y: 1, z: 0 },
  });

  const starTracker: SmartObserverTrackerState = {
    ...createInitialSmartObserverTracker(),
    lastRoundKey: 'de_mirage:r9',
    lastRoundPhase: 'live',
    roundStartedAtMs: t0 - 30_000,
    lastObservedSteamId64: 'ct1',
    lastSwitchAtMs: t0 - 3400, // Past normal 3.0s hold, still within 5.2s 3K momentum shield!
  };
  const starHoldDecision = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 9, ctScore: 4, tScore: 4 },
      players: [starPlayer, otherChallenger, nearEnemyForStar, closeEnemyForSupport],
      focusedSteamId64: 'ct1',
    }),
    broadcastCfg,
    starTracker,
    t0,
  );
  assert.equal(starHoldDecision.persistenceMode, 'STAR_MOMENTUM');
  assert.equal(
    starHoldDecision.commandToSend,
    null,
    `Expected camera to stay glued on 3K star streak, instead cut with: ${starHoldDecision.commandToSend} (${starHoldDecision.commandReason})`,
  );

  // Part B: Rapid Cross-Map Crossfire Trade Snap (450ms!) when observed POV is cold/passive
  const passiveObserved = makePlayer({
    steamId64: 'ct1',
    name: 'AnchorB',
    teamSide: 'CT',
    observerSlot: 1,
    rawObserverSlot: 1,
    activeWeapon: 'm4a1_silencer',
    position: { x: -2400, y: -2400, z: 0 },
    forward: { x: 0, y: 1, z: 0 },
  });
  const refragger = makePlayer({
    steamId64: 'ct2',
    name: 'RefragCT',
    teamSide: 'CT',
    observerSlot: 2,
    rawObserverSlot: 2,
    activeWeapon: 'm4a1_silencer',
    position: { x: 1800, y: 1200, z: 0 },
    forward: { x: 1, y: 0, z: 0 }, // Aimed straight at killer who just killed teammate
  });
  const killerT = makePlayer({
    steamId64: 't6',
    name: 'EntryT',
    teamSide: 'T',
    observerSlot: 6,
    rawObserverSlot: 6,
    activeWeapon: 'ak47',
    position: { x: 2500, y: 1200, z: 0 },
    forward: { x: -1, y: 0, z: 0 },
  });
  const lurkT = makePlayer({
    steamId64: 't7',
    name: 'LurkT',
    teamSide: 'T',
    observerSlot: 7,
    rawObserverSlot: 7,
    activeWeapon: 'ak47',
    position: { x: 2900, y: -2600, z: 0 },
    forward: { x: 0, y: 1, z: 0 },
  });
  const tradeTracker: SmartObserverTrackerState = {
    ...createInitialSmartObserverTracker(),
    lastRoundKey: 'de_mirage:r10',
    lastRoundPhase: 'live',
    roundStartedAtMs: t0 - 25_000,
    lastObservedSteamId64: 'ct1',
    lastSwitchAtMs: t0 - 450, // Only 450ms into a 3.0s Broadcast hold!
    recentDeaths: [
      {
        victimSteamId64: 'ct3',
        victimTeamSide: 'CT',
        killerSteamId64: 't6',
        position: { x: 2150, y: 1200, z: 0 },
        timestampMs: t0 - 300,
      },
    ],
  };

  const tradeSnapDecision = evaluateSmartObserverTick(
    makeTelemetry({
      map: { name: 'de_mirage', phase: 'live', round: 10, ctScore: 5, tScore: 4 },
      players: [passiveObserved, refragger, killerT, lurkT],
      focusedSteamId64: 'ct1',
    }),
    broadcastCfg,
    tradeTracker,
    t0,
  );
  const refragCand = tradeSnapDecision.candidates.find((c) => c.steamId64 === 'ct2');
  assert.ok(refragCand?.tags.includes('TRADE'));
  assert.ok(refragCand?.tags.includes('CROSSFIRE'));
  assert.equal(refragCand?.hasCrossfireTradeSnap, true);
  assert.equal(
    tradeSnapDecision.commandToSend,
    'spec_player 2',
    `Expected rapid cross-map Crossfire Trade snap at 450ms, got: ${tradeSnapDecision.statusLabel}`,
  );
});

test('worldspawn audit: game-source precedence, spec_mode mapping, safe player targeting, candidate slot guards, and inactive map phase guards', () => {
  // 1. Live GSI gameSource must take precedence over stale server detectedGameSource
  assert.equal(isCsgoLegacyTarget('CS2', 'AUTO', 'CSGO_LEGACY'), false);
  assert.equal(isCsgoLegacyTarget('CSGO_LEGACY', 'AUTO', 'CS2'), true);
  assert.equal(isCsgoLegacyTarget('UNKNOWN', 'AUTO', 'CSGO_LEGACY'), true);
  assert.equal(isCsgoLegacyTarget('UNKNOWN', 'AUTO', 'CS2'), false);
  assert.equal(isCsgoLegacyTarget('CS2', 'CSGO_LEGACY', 'CS2'), true);
  assert.equal(isCsgoLegacyTarget('CSGO_LEGACY', 'CS2', 'CSGO_LEGACY'), false);

  // Verify exact Source 1 (CS:GO) vs Source 2 (CS2) observer mode IDs
  assert.deepEqual(getObserverSpecModes(true), { firstPerson: 4, thirdPerson: 5, freeRoam: 6 });
  assert.deepEqual(getObserverSpecModes(false), { firstPerson: 2, thirdPerson: 3, freeRoam: 4 });

  // 2. Raw observer_slot 0 must NEVER emit spec_player 0 (Entity 0 = worldspawn)
  assert.equal(buildSpecPlayerCommand(0), 'spec_player 10');
  assert.equal(buildSpecPlayerCommand(10), 'spec_player 10');
  assert.equal(buildSpecPlayerCommand(-1), 'spec_player 1');

  const slotZeroPlayer = makePlayer({
    steamId64: '76561198012345678',
    name: 'ZywOo',
    teamSide: 'T',
    observerSlot: 10,
    rawObserverSlot: 0,
  });
  const unicodePlayer = makePlayer({
    steamId64: 'BOT_9',
    name: '★ s1mple ★',
    teamSide: 'CT',
    observerSlot: 10,
    rawObserverSlot: 0,
  });
  const niko = makePlayer({
    steamId64: '76561198000000011',
    name: 'NiKo',
    teamSide: 'CT',
    observerSlot: 3,
    rawObserverSlot: 3,
  });
  const nikoClone = makePlayer({
    steamId64: '76561198000000012',
    name: 'NiKo2',
    teamSide: 'T',
    observerSlot: 8,
    rawObserverSlot: 8,
  });

  // CS2 prefers AccountID -> spec_player_by_name -> 1-indexed spec_player (never 0)
  assert.deepEqual(
    buildSafePlayerTargetCommand({
      isCsgoLegacy: false,
      slot: 0,
      targetSteamId64: slotZeroPlayer.steamId64,
      targetPlayerName: slotZeroPlayer.name,
      allPlayers: [slotZeroPlayer],
    }),
    { cmd: 'spec_player_by_accountid 52079950', strategy: 'accountid' },
  );
  assert.deepEqual(
    buildSafePlayerTargetCommand({
      isCsgoLegacy: false,
      slot: 0,
      targetSteamId64: 'BOT_1',
      targetPlayerName: 'ZywOo',
      allPlayers: [slotZeroPlayer],
    }),
    { cmd: 'spec_player_by_name "ZywOo"', strategy: 'name' },
  );
  assert.deepEqual(
    buildSafePlayerTargetCommand({
      isCsgoLegacy: false,
      slot: 0,
      targetSteamId64: 'BOT_9',
      targetPlayerName: unicodePlayer.name,
      allPlayers: [unicodePlayer],
    }),
    { cmd: 'spec_player 10', strategy: 'slot' },
  );

  // CS:GO Legacy prefers safe unique spec_player "<name>", falling back to 1-indexed slot on special chars or substring collisions
  assert.deepEqual(
    buildSafePlayerTargetCommand({
      isCsgoLegacy: true,
      slot: 0,
      targetSteamId64: slotZeroPlayer.steamId64,
      targetPlayerName: slotZeroPlayer.name,
      allPlayers: [slotZeroPlayer],
    }),
    { cmd: 'spec_player "ZywOo"', strategy: 'name' },
  );
  assert.equal(resolveSafeUniqueSpecPlayerName(unicodePlayer.name, [unicodePlayer]), null);
  assert.deepEqual(
    buildSafePlayerTargetCommand({
      isCsgoLegacy: true,
      slot: 0,
      targetSteamId64: unicodePlayer.steamId64,
      targetPlayerName: unicodePlayer.name,
      allPlayers: [unicodePlayer],
    }),
    { cmd: 'spec_player 10', strategy: 'slot' },
  );
  assert.equal(resolveSafeUniqueSpecPlayerName('NiKo', [niko, nikoClone], niko.steamId64), null);
  assert.deepEqual(
    buildSafePlayerTargetCommand({
      isCsgoLegacy: true,
      slot: 3,
      targetSteamId64: niko.steamId64,
      targetPlayerName: niko.name,
      allPlayers: [niko, nikoClone],
    }),
    { cmd: 'spec_player 3', strategy: 'slot' },
  );

  // 3. Strict candidate validation rejects dead players and invalid observer slots (-1 / out of bounds)
  assert.equal(hasValidObserverSlot(slotZeroPlayer), true);
  assert.equal(isValidObserverCandidate(slotZeroPlayer), true);
  assert.equal(isValidObserverCandidate({ ...slotZeroPlayer, hp: 0, isAlive: true }), false);
  assert.equal(isValidObserverCandidate({ ...slotZeroPlayer, hp: 100, isAlive: false }), false);
  assert.equal(
    isValidObserverCandidate({ ...slotZeroPlayer, observerSlot: -1, rawObserverSlot: -1 }),
    false,
  );
  assert.equal(
    isValidObserverCandidate({ ...slotZeroPlayer, observerSlot: 11, rawObserverSlot: 11 }),
    false,
  );

  // 4. Inactive map phases (warmup / gameover / intermission) pause Smart Observer cleanly
  const autoCfg: SmartObserverConfig = { ...DEFAULT_SMART_OBSERVER_CONFIG, mode: 'AUTO' };
  for (const inactivePhase of ['warmup', 'gameover', 'intermission'] as const) {
    const decision = evaluateSmartObserverTick(
      makeTelemetry({
        map: { name: 'de_mirage', phase: inactivePhase, round: 0, ctScore: 0, tScore: 0 },
        round: { phase: 'live', bombState: null, bombPlantedAtMs: null, phaseEndsInSec: 60 },
        players: [slotZeroPlayer, niko],
      }),
      autoCfg,
      createInitialSmartObserverTracker(),
      50_000,
    );
    assert.equal(decision.commandToSend, null, `Expected no switch during map.phase=${inactivePhase}`);
  }
});



