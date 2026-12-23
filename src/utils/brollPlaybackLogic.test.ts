import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_BRANDING } from './defaultData';
import {
  applyBrollAdvanceAction,
  applyBrollSelectAction,
  formatBrollPlaybackStatusBadges,
  pickNonRepeatingShuffleIndex,
  resolveActiveBrollClip,
  shouldAcceptIncomingBrollState,
} from './brollPlaybackLogic';
import type { BrollPlaylistItem, TournamentBranding } from '../types/stagex';

const SAMPLE_PLAYLIST: BrollPlaylistItem[] = [
  { id: 'clip-1', title: 'Arena Intro', url: '/uploads/clip-1.mp4', sourceType: 'FILE' },
  { id: 'clip-2', title: 'Crowd Pan', url: '/uploads/clip-2.mp4', sourceType: 'FILE' },
  { id: 'clip-3', title: 'Trophy Cam', url: '/uploads/clip-3.mp4', sourceType: 'FILE' },
];

function makeBranding(overrides: Partial<TournamentBranding> = {}): TournamentBranding {
  return {
    ...DEFAULT_BRANDING,
    brollPlaylist: SAMPLE_PLAYLIST,
    brollActiveIndex: 0,
    brollActiveVideoId: 'clip-1',
    brollVideoUrl: SAMPLE_PLAYLIST[0].url,
    brollIsPlaying: true,
    brollLoopMode: 'REPEAT_ALL',
    brollShuffle: false,
    brollVersion: 5,
    brollPlaybackNonce: 1,
    brollRestartNonce: 1,
    brollLastTransitionToken: null,
    ...overrides,
  };
}

test('shouldAcceptIncomingBrollState enforces monotonic brollVersion guard', () => {
  assert.equal(shouldAcceptIncomingBrollState({ brollVersion: 5 }, { brollVersion: 4 }), false);
  assert.equal(shouldAcceptIncomingBrollState({ brollVersion: 5 }, { brollVersion: 5 }), true);
  assert.equal(shouldAcceptIncomingBrollState({ brollVersion: 5 }, { brollVersion: 6 }), true);
  assert.equal(shouldAcceptIncomingBrollState({ brollVersion: 0 }, { brollVersion: 0 }), true);
});

test('resolveActiveBrollClip prefers stable brollActiveVideoId over index', () => {
  const resolved = resolveActiveBrollClip(SAMPLE_PLAYLIST, {
    brollActiveVideoId: 'clip-3',
    brollActiveIndex: 0,
  });
  assert.equal(resolved.index, 2);
  assert.equal(resolved.videoId, 'clip-3');
  assert.equal(resolved.item?.url, '/uploads/clip-3.mp4');
});

test('applyBrollAdvanceAction ignores stale endedVideoId and duplicate transition tokens', () => {
  const base = makeBranding({ brollActiveIndex: 1, brollActiveVideoId: 'clip-2' });

  const stale = applyBrollAdvanceAction(base, {
    trigger: 'ENDED',
    endedVideoId: 'clip-1',
    transitionToken: 'tok-stale',
  });
  assert.equal(stale.changed, false);
  assert.equal(stale.reason, 'STALE_VIDEO_ID');

  const valid = applyBrollAdvanceAction(base, {
    trigger: 'ENDED',
    endedVideoId: 'clip-2',
    transitionToken: 'tok-valid-1',
  });
  assert.equal(valid.changed, true);
  assert.equal(valid.branding.brollActiveVideoId, 'clip-3');
  assert.equal(valid.branding.brollActiveIndex, 2);
  assert.equal(valid.branding.brollVersion, 6);

  const dup = applyBrollAdvanceAction(valid.branding, {
    trigger: 'ENDED',
    endedVideoId: 'clip-3',
    transitionToken: 'tok-valid-1',
  });
  assert.equal(dup.changed, false);
  assert.equal(dup.reason, 'DUPLICATE_TOKEN');
});

test('applyBrollAdvanceAction supports REPEAT_ONE, REPEAT_ALL, OFF, SHUFFLE, NEXT, and PREV', () => {
  // REPEAT_ONE keeps same clip and bumps playback nonce
  const repeatOneBase = makeBranding({ brollLoopMode: 'REPEAT_ONE' });
  const repeatOneRes = applyBrollAdvanceAction(repeatOneBase, {
    trigger: 'ENDED',
    endedVideoId: 'clip-1',
    transitionToken: 'tok-r1',
  });
  assert.equal(repeatOneRes.changed, true);
  assert.equal(repeatOneRes.reason, 'REPEAT_ONE');
  assert.equal(repeatOneRes.branding.brollActiveVideoId, 'clip-1');
  assert.equal(repeatOneRes.branding.brollPlaybackNonce, 2);

  // OFF stops at end of playlist
  const offAtEnd = makeBranding({
    brollLoopMode: 'OFF',
    brollActiveIndex: 2,
    brollActiveVideoId: 'clip-3',
  });
  const offRes = applyBrollAdvanceAction(offAtEnd, {
    trigger: 'ENDED',
    endedVideoId: 'clip-3',
    transitionToken: 'tok-off',
  });
  assert.equal(offRes.changed, true);
  assert.equal(offRes.reason, 'STOPPED_AT_END');
  assert.equal(offRes.branding.brollIsPlaying, false);

  // SHUFFLE never repeats current clip when playlist length > 1
  for (let i = 0; i < 3; i += 1) {
    const nextIdx = pickNonRepeatingShuffleIndex(3, i, () => 0);
    assert.notEqual(nextIdx, i);
  }

  // PREV wraps cleanly from 0 -> last
  const prevRes = applyBrollAdvanceAction(makeBranding(), { trigger: 'PREV' });
  assert.equal(prevRes.branding.brollActiveIndex, 2);
  assert.equal(prevRes.branding.brollActiveVideoId, 'clip-3');
});

test('applyBrollSelectAction and formatBrollPlaybackStatusBadges stay in sync', () => {
  const base = makeBranding();
  const selected = applyBrollSelectAction(base, { videoId: 'clip-2' });
  assert.equal(selected.brollActiveVideoId, 'clip-2');
  assert.equal(selected.brollActiveIndex, 1);
  assert.equal(selected.brollVersion, 6);
  assert.equal(selected.brollIsPlaying, true);

  assert.deepEqual(
    formatBrollPlaybackStatusBadges({ brollIsPlaying: true, brollLoopMode: 'REPEAT_ONE', brollShuffle: true }),
    { stateLabel: 'PLAYING', modeLabel: 'REPEAT ONE' },
  );
  assert.deepEqual(
    formatBrollPlaybackStatusBadges({ brollIsPlaying: false, brollLoopMode: 'REPEAT_ALL', brollShuffle: true }),
    { stateLabel: 'PAUSED', modeLabel: 'SHUFFLE' },
  );
});
