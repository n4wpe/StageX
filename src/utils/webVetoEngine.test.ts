import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyWebVetoAction,
  buildWebVetoInviteUrls,
  convertWebVetoRoomToStageXVetoSteps,
  createWebVetoRoom,
  getCurrentVetoTurn,
  resolveEffectiveCoinTossStatus,
  resolveFirstPlayableMapFromRoom,
  resolveWebVetoRole,
  sanitizeWebVetoLogoUrl,
  WEB_VETO_COIN_TOSS_DURATION_MS,
} from './webVetoEngine';
import type {
  SeriesFormat,
  WebVetoRole,
  WebVetoRoomState,
  WebVetoRoomTokens,
  WebVetoTeamSlot,
} from '../types/stagex';

function slotToRole(slot: WebVetoTeamSlot): WebVetoRole {
  return slot === 'A' ? 'TEAM_A' : 'TEAM_B';
}

function makeTestRoom(seriesFormat: SeriesFormat = 'BO3'): {
  room: WebVetoRoomState;
  tokens: WebVetoRoomTokens;
} {
  return createWebVetoRoom({
    matchTitle: 'IEM RIO PLAYOFFS — GRAND FINAL',
    seriesFormat,
    teamA: {
      id: 'team-heroic',
      name: 'HEROIC',
      shortName: 'HER',
      primaryColor: '#E11D48',
      logoBgColor: '#E11D48',
      logoUrl: '/uploads/heroic.png',
      logoColorMode: 'MONO_WHITE',
      country: 'DK',
    },
    teamB: {
      id: 'team-mouz',
      name: 'MOUZ',
      shortName: 'MOUZ',
      primaryColor: '#EF4444',
      logoBgColor: '#EF4444',
      logoUrl: '/uploads/mouz.png',
      logoColorMode: 'ORIGINAL',
      country: 'EU',
    },
    nowMs: 1_700_000_000_000,
  });
}

function advanceThroughCoinToss(
  room: WebVetoRoomState,
  winnerOrderChoice: 'BAN_FIRST' | 'BAN_SECOND' = 'BAN_FIRST',
): { room: WebVetoRoomState; firstSlot: WebVetoTeamSlot; secondSlot: WebVetoTeamSlot } {
  const flipped = applyWebVetoAction(room, { type: 'START_COIN_TOSS' }, 'TEAM_A', 1_700_000_001_000);
  assert.equal(flipped.ok, true);
  assert.equal(flipped.room.coinToss.status, 'FLIPPING');
  const winner = flipped.room.coinToss.winnerSlot;
  assert.ok(winner === 'A' || winner === 'B');

  // During animation window, effective status is FLIPPING
  assert.equal(
    resolveEffectiveCoinTossStatus(flipped.room.coinToss, 1_700_000_001_500),
    'FLIPPING',
  );
  // After animation completes, effective status is DECIDING_ORDER
  const afterFlipMs = 1_700_000_001_000 + WEB_VETO_COIN_TOSS_DURATION_MS + 100;
  assert.equal(resolveEffectiveCoinTossStatus(flipped.room.coinToss, afterFlipMs), 'DECIDING_ORDER');

  // Loser must be rejected from deciding veto order
  const loserSlot: WebVetoTeamSlot = winner === 'A' ? 'B' : 'A';
  const loserAttempt = applyWebVetoAction(
    flipped.room,
    { type: 'DECIDE_VETO_ORDER', orderChoice: 'BAN_FIRST' },
    slotToRole(loserSlot),
    afterFlipMs,
  );
  assert.equal(loserAttempt.ok, false);

  // Winner decides veto order
  const decided = applyWebVetoAction(
    flipped.room,
    { type: 'DECIDE_VETO_ORDER', orderChoice: winnerOrderChoice },
    slotToRole(winner),
    afterFlipMs,
  );
  assert.equal(decided.ok, true);
  assert.equal(decided.room.phase, 'VETO_LIVE');
  assert.ok(decided.room.coinToss.firstBanSlot && decided.room.coinToss.secondBanSlot);

  return {
    room: decided.room,
    firstSlot: decided.room.coinToss.firstBanSlot!,
    secondSlot: decided.room.coinToss.secondBanSlot!,
  };
}

describe('webVetoEngine', () => {
  it('stores only hashed tokens in synced room state and resolves roles accurately', () => {
    const { room, tokens } = makeTestRoom('BO3');

    // Plaintext tokens must never be embedded in room JSON
    const serialized = JSON.stringify(room);
    assert.equal(serialized.includes(tokens.teamAToken), false);
    assert.equal(serialized.includes(tokens.teamBToken), false);
    assert.equal(serialized.includes(tokens.operatorToken), false);

    assert.equal(resolveWebVetoRole(room, tokens.teamAToken), 'TEAM_A');
    assert.equal(resolveWebVetoRole(room, tokens.teamBToken), 'TEAM_B');
    assert.equal(resolveWebVetoRole(room, tokens.operatorToken), 'OPERATOR');
    assert.equal(resolveWebVetoRole(room, 'wrong-token'), 'SPECTATOR');
    assert.equal(resolveWebVetoRole(room, null), 'SPECTATOR');
  });

  it('rejects spectator coin toss and assigns BAN_SECOND order properly', () => {
    const { room } = makeTestRoom('BO3');
    const spectatorTry = applyWebVetoAction(room, { type: 'START_COIN_TOSS' }, 'SPECTATOR', 1_700_000_001_000);
    assert.equal(spectatorTry.ok, false);

    const { room: liveRoom, firstSlot, secondSlot } = advanceThroughCoinToss(room, 'BAN_SECOND');
    assert.equal(liveRoom.coinToss.orderChoice, 'BAN_SECOND');
    assert.equal(secondSlot, liveRoom.coinToss.winnerSlot);
    assert.notEqual(firstSlot, secondSlot);
  });

  it('enforces full ESL BO1 flow: 6 alternating bans -> auto DECIDER -> 2nd Side -> COMPLETED', () => {
    const { room: initial } = makeTestRoom('BO1');
    let { room, firstSlot, secondSlot } = advanceThroughCoinToss(initial, 'BAN_FIRST');
    const maps = [...room.mapPool];
    let now = 1_700_000_010_000;

    // 6 alternating bans: 1st, 2nd, 1st, 2nd, 1st, 2nd
    const expectedBanOrder: WebVetoTeamSlot[] = [
      firstSlot,
      secondSlot,
      firstSlot,
      secondSlot,
      firstSlot,
      secondSlot,
    ];
    for (let i = 0; i < 6; i++) {
      const turn = getCurrentVetoTurn(room, now);
      assert.equal(turn.kind, 'MAP_BAN');
      assert.equal(turn.actorSlot, expectedBanOrder[i]);

      // Off-turn captain must be blocked
      const wrongSlot: WebVetoTeamSlot = expectedBanOrder[i] === 'A' ? 'B' : 'A';
      const blocked = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[i] }, slotToRole(wrongSlot), now);
      assert.equal(blocked.ok, false);

      const res = applyWebVetoAction(
        room,
        { type: 'SELECT_MAP', mapName: maps[i] },
        slotToRole(expectedBanOrder[i]),
        now,
      );
      assert.equal(res.ok, true);
      room = res.room;
      now += 1000;
    }

    // 7th map auto-revealed as DECIDER and awaiting 2nd team starting side pick
    assert.equal(room.steps.length, 7);
    assert.equal(room.steps[6].action, 'DECIDER');
    assert.equal(room.steps[6].mapName, maps[6]);
    assert.equal(room.pendingSidePick?.sidePickerSlot, secondSlot);
    assert.equal(room.phase, 'VETO_LIVE');

    // First ban team cannot steal decider side pick
    const stolenSide = applyWebVetoAction(room, { type: 'SELECT_SIDE', side: 'CT' }, slotToRole(firstSlot), now);
    assert.equal(stolenSide.ok, false);

    // Second ban team chooses CT starting side
    const sideRes = applyWebVetoAction(room, { type: 'SELECT_SIDE', side: 'CT' }, slotToRole(secondSlot), now);
    assert.equal(sideRes.ok, true);
    room = sideRes.room;

    const secondTeamId = secondSlot === 'A' ? room.teamA.id : room.teamB.id;
    assert.equal(room.phase, 'COMPLETED');
    assert.equal(room.pendingSidePick, null);
    assert.equal(room.steps[6].sidePick, 'CT');
    assert.equal(room.steps[6].sidePickTeamId, secondTeamId);

    // Verify StageX broadcast sync mapping marks Decider (Map 1) as LIVE
    const stageXSteps = convertWebVetoRoomToStageXVetoSteps(room);
    assert.equal(stageXSteps.length, 7);
    assert.equal(stageXSteps[6].status, 'LIVE');
    assert.equal(stageXSteps[6].sidePick, 'CT');
    assert.equal(resolveFirstPlayableMapFromRoom(room), maps[6]);
  });

  it('enforces full ESL BO3 flow with opposing team side picks and turn locks', () => {
    const { room: initial } = makeTestRoom('BO3');
    let { room, firstSlot, secondSlot } = advanceThroughCoinToss(initial, 'BAN_FIRST');
    const maps = [...room.mapPool];
    let now = 1_700_000_020_000;

    // 1. 1st Ban
    let r = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[0] }, slotToRole(firstSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;

    // 2. 2nd Ban
    r = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[1] }, slotToRole(secondSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;

    // Duplicate map must be rejected
    const dupTry = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[0] }, slotToRole(firstSlot), now++);
    assert.equal(dupTry.ok, false);

    // 3. 1st Pick -> triggers 2nd Side modal
    r = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[2] }, slotToRole(firstSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;
    assert.equal(room.pendingSidePick?.sidePickerSlot, secondSlot);

    // Cannot pick next map while side modal is pending
    const prematureMap = applyWebVetoAction(
      room,
      { type: 'SELECT_MAP', mapName: maps[3] },
      slotToRole(secondSlot),
      now++,
    );
    assert.equal(prematureMap.ok, false);

    // 4. 2nd Side (CT)
    r = applyWebVetoAction(room, { type: 'SELECT_SIDE', side: 'CT' }, slotToRole(secondSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;
    assert.equal(room.pendingSidePick, null);

    // 5. 2nd Pick -> triggers 1st Side modal
    r = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[3] }, slotToRole(secondSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;
    assert.equal(room.pendingSidePick?.sidePickerSlot, firstSlot);

    // 6. 1st Side (T)
    r = applyWebVetoAction(room, { type: 'SELECT_SIDE', side: 'T' }, slotToRole(firstSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;

    // 7. 1st Ban
    r = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[4] }, slotToRole(firstSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;

    // 8. 2nd Ban -> auto reveals 7th map as DECIDER -> triggers 2nd Side modal
    r = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[5] }, slotToRole(secondSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;
    assert.equal(room.steps.length, 7);
    assert.equal(room.steps[6].action, 'DECIDER');
    assert.equal(room.steps[6].mapName, maps[6]);
    assert.equal(room.pendingSidePick?.sidePickerSlot, secondSlot);

    // 9. 2nd Side for Decider (T) -> COMPLETED
    r = applyWebVetoAction(room, { type: 'SELECT_SIDE', side: 'T' }, slotToRole(secondSlot), now++);
    assert.equal(r.ok, true);
    room = r.room;
    assert.equal(room.phase, 'COMPLETED');

    const stageXSteps = convertWebVetoRoomToStageXVetoSteps(room);
    assert.equal(stageXSteps[0].action, 'BAN');
    assert.equal(stageXSteps[0].sidePick, null);
    assert.equal(stageXSteps[2].action, 'PICK');
    assert.equal(stageXSteps[2].status, 'LIVE'); // Map 1 queued LIVE
    assert.equal(stageXSteps[2].sidePick, 'CT');
    assert.equal(stageXSteps[3].action, 'PICK');
    assert.equal(stageXSteps[3].status, 'UPCOMING');
    assert.equal(stageXSteps[3].sidePick, 'T');
    assert.equal(stageXSteps[6].action, 'DECIDER');
    assert.equal(stageXSteps[6].status, 'UPCOMING');
    assert.equal(stageXSteps[6].sidePick, 'T');
    assert.equal(resolveFirstPlayableMapFromRoom(room), maps[2]);
  });

  it('enforces full ESL BO5 flow: 2 bans, 4 picks+sides, auto DECIDER + 2nd side', () => {
    const { room: initial } = makeTestRoom('BO5');
    let { room, firstSlot, secondSlot } = advanceThroughCoinToss(initial, 'BAN_FIRST');
    const maps = [...room.mapPool];
    let now = 1_700_000_030_000;

    // 2 bans
    room = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[0] }, slotToRole(firstSlot), now++).room;
    room = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: maps[1] }, slotToRole(secondSlot), now++).room;

    // 4 picks with opposing side picks
    const pickPlan: Array<{
      picker: WebVetoTeamSlot;
      sider: WebVetoTeamSlot;
      map: string;
      side: 'CT' | 'T';
    }> = [
      { picker: firstSlot, sider: secondSlot, map: maps[2], side: 'CT' },
      { picker: secondSlot, sider: firstSlot, map: maps[3], side: 'T' },
      { picker: firstSlot, sider: secondSlot, map: maps[4], side: 'CT' },
      { picker: secondSlot, sider: firstSlot, map: maps[5], side: 'T' },
    ];

    for (const item of pickPlan) {
      const pRes = applyWebVetoAction(room, { type: 'SELECT_MAP', mapName: item.map }, slotToRole(item.picker), now++);
      assert.equal(pRes.ok, true);
      room = pRes.room;
      assert.equal(room.pendingSidePick?.sidePickerSlot, item.sider);

      const sRes = applyWebVetoAction(room, { type: 'SELECT_SIDE', side: item.side }, slotToRole(item.sider), now++);
      assert.equal(sRes.ok, true);
      room = sRes.room;
    }

    // 7th map auto-revealed as DECIDER awaiting 2nd team side pick
    assert.equal(room.steps.length, 7);
    assert.equal(room.steps[6].action, 'DECIDER');
    assert.equal(room.pendingSidePick?.sidePickerSlot, secondSlot);

    const finalSide = applyWebVetoAction(room, { type: 'SELECT_SIDE', side: 'CT' }, slotToRole(secondSlot), now++);
    assert.equal(finalSide.ok, true);
    assert.equal(finalSide.room.phase, 'COMPLETED');
  });

  it('allows only operator to RESET_VETO and builds valid invite links + sanitized logo URLs', () => {
    const { room: initial, tokens } = makeTestRoom('BO3');
    const { room: liveRoom } = advanceThroughCoinToss(initial, 'BAN_FIRST');

    const captainReset = applyWebVetoAction(liveRoom, { type: 'RESET_VETO' }, 'TEAM_A', 1_700_000_050_000);
    assert.equal(captainReset.ok, false);

    const opReset = applyWebVetoAction(liveRoom, { type: 'RESET_VETO' }, 'OPERATOR', 1_700_000_050_000);
    assert.equal(opReset.ok, true);
    assert.equal(opReset.room.phase, 'COIN_TOSS');
    assert.equal(opReset.room.steps.length, 0);
    assert.equal(opReset.room.coinToss.status, 'IDLE');

    const urls = buildWebVetoInviteUrls('https://tacam-veto.pages.dev/', liveRoom.roomId, tokens);
    assert.ok(urls.teamAUrl.startsWith('https://tacam-veto.pages.dev/veto?room='));
    assert.ok(urls.teamAUrl.includes(`token=${encodeURIComponent(tokens.teamAToken)}`));
    assert.ok(urls.teamBUrl.includes(`token=${encodeURIComponent(tokens.teamBToken)}`));
    assert.equal(urls.spectatorUrl.includes('token='), false);

    assert.equal(sanitizeWebVetoLogoUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeWebVetoLogoUrl('https://cdn.example.com/logo.png'), 'https://cdn.example.com/logo.png');
    assert.equal(sanitizeWebVetoLogoUrl('/uploads/team.png'), '/uploads/team.png');
  });
});
