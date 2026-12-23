import type { BrollLoopMode, BrollPlaylistItem, TournamentBranding } from '../types/stagex';

export interface ResolvedActiveBrollClip {
  item: BrollPlaylistItem | null;
  index: number;
  videoId: string | null;
}

export interface BrollAdvanceAction {
  endedVideoId?: string | null;
  transitionToken?: string | null;
  trigger?: 'ENDED' | 'NEXT' | 'PREV';
  nowMs?: number;
}

export interface BrollSelectionOutcome {
  index: number;
  item: BrollPlaylistItem;
  videoId: string;
  shouldLoopSelf: boolean;
  shouldStop: boolean;
}

export interface ApplyBrollAdvanceResult {
  changed: boolean;
  branding: TournamentBranding;
  reason?:
    | 'EMPTY_PLAYLIST'
    | 'DUPLICATE_TOKEN'
    | 'STALE_VIDEO_ID'
    | 'REPEAT_ONE'
    | 'STOPPED_AT_END'
    | 'ADVANCED';
}

export const BROLL_STATE_KEYS = [
  'brollVideoUrl',
  'brollFileName',
  'brollPlaylist',
  'brollActiveIndex',
  'brollActiveVideoId',
  'brollTransparentCutout',
  'brollIsPlaying',
  'brollVolume',
  'brollLoop',
  'brollLoopMode',
  'brollShuffle',
  'brollVersion',
  'brollPlaybackNonce',
  'brollRestartNonce',
  'brollLastTransitionToken',
] as const;

export function hasBrollPatchField(patch: Partial<TournamentBranding> | null | undefined): boolean {
  if (!patch || typeof patch !== 'object') return false;
  return BROLL_STATE_KEYS.some((key) => Object.prototype.hasOwnProperty.call(patch, key));
}

export function normalizeBrollVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

export function nextMonotonicBrollVersion(currentVersion?: number): number {
  return normalizeBrollVersion(currentVersion) + 1;
}

export function resolveBrollLoopMode(
  branding?: Pick<TournamentBranding, 'brollLoopMode' | 'brollLoop'> | null,
): BrollLoopMode {
  const mode = branding?.brollLoopMode;
  if (mode === 'REPEAT_ONE' || mode === 'REPEAT_ALL' || mode === 'OFF') {
    return mode;
  }
  return branding?.brollLoop === false ? 'OFF' : 'REPEAT_ALL';
}

export function resolveBrollEffectivePlaylist(
  branding?: Pick<TournamentBranding, 'brollPlaylist' | 'brollVideoUrl' | 'brollFileName'> | null,
): BrollPlaylistItem[] {
  if (!branding) return [];
  const rawList = Array.isArray(branding.brollPlaylist) ? branding.brollPlaylist : [];
  const cleaned = rawList.filter(
    (item): item is BrollPlaylistItem =>
      Boolean(item) && typeof item.url === 'string' && item.url.trim().length > 0,
  );
  if (cleaned.length > 0) return cleaned;
  const legacyUrl = typeof branding.brollVideoUrl === 'string' ? branding.brollVideoUrl.trim() : '';
  if (!legacyUrl) return [];
  return [
    {
      id: 'legacy-broll',
      title: branding.brollFileName || legacyUrl.split('/').pop() || 'B-Roll Video',
      url: legacyUrl,
      fileName: branding.brollFileName || undefined,
      sourceType: legacyUrl.startsWith('/uploads/') ? 'FILE' : 'URL',
    },
  ];
}

export function resolveActiveBrollClip(
  playlist: BrollPlaylistItem[],
  branding?: Pick<TournamentBranding, 'brollActiveVideoId' | 'brollActiveIndex'> | null,
): ResolvedActiveBrollClip {
  if (!Array.isArray(playlist) || playlist.length === 0) {
    return { item: null, index: 0, videoId: null };
  }

  const targetId =
    typeof branding?.brollActiveVideoId === 'string' && branding.brollActiveVideoId.trim()
      ? branding.brollActiveVideoId.trim()
      : null;

  if (targetId) {
    const byIdIndex = playlist.findIndex((item) => item.id === targetId);
    if (byIdIndex !== -1) {
      return {
        item: playlist[byIdIndex],
        index: byIdIndex,
        videoId: playlist[byIdIndex].id,
      };
    }
  }

  const rawIndex =
    typeof branding?.brollActiveIndex === 'number' && Number.isFinite(branding.brollActiveIndex)
      ? Math.floor(branding.brollActiveIndex)
      : 0;
  const safeIndex = ((rawIndex % playlist.length) + playlist.length) % playlist.length;
  const item = playlist[safeIndex];
  return {
    item,
    index: safeIndex,
    videoId: item.id,
  };
}

export function shouldAcceptIncomingBrollState(
  localBranding?: Pick<TournamentBranding, 'brollVersion'> | null,
  incomingBranding?: Pick<TournamentBranding, 'brollVersion'> | null,
): boolean {
  const localVersion = normalizeBrollVersion(localBranding?.brollVersion);
  const incomingVersion = normalizeBrollVersion(incomingBranding?.brollVersion);
  if (localVersion > 0 && incomingVersion < localVersion) {
    return false;
  }
  return true;
}

export function pickNonRepeatingShuffleIndex(
  length: number,
  currentIndex: number,
  randomFn: () => number = Math.random,
): number {
  if (length <= 1) return 0;
  const candidates: number[] = [];
  for (let i = 0; i < length; i += 1) {
    if (i !== currentIndex) candidates.push(i);
  }
  const raw = randomFn();
  const clamped = Number.isFinite(raw) ? Math.min(0.999999, Math.max(0, raw)) : 0;
  return candidates[Math.floor(clamped * candidates.length)] ?? ((currentIndex + 1) % length);
}

export function computeNextBrollSelection(params: {
  playlist: BrollPlaylistItem[];
  currentVideoId?: string | null;
  currentIndex?: number;
  loopMode: BrollLoopMode;
  shuffle: boolean;
  trigger: 'ENDED' | 'NEXT' | 'PREV';
  randomFn?: () => number;
}): BrollSelectionOutcome | null {
  const { playlist, currentVideoId, currentIndex = 0, loopMode, shuffle, trigger, randomFn } = params;
  if (!Array.isArray(playlist) || playlist.length === 0) return null;

  const active = resolveActiveBrollClip(playlist, {
    brollActiveVideoId: currentVideoId ?? null,
    brollActiveIndex: currentIndex,
  });
  const currIdx = active.index;

  if (trigger === 'PREV') {
    const prevIdx = (currIdx - 1 + playlist.length) % playlist.length;
    const item = playlist[prevIdx];
    return {
      index: prevIdx,
      item,
      videoId: item.id,
      shouldLoopSelf: playlist.length === 1,
      shouldStop: false,
    };
  }

  if (trigger === 'NEXT') {
    if (playlist.length === 1) {
      const item = playlist[0];
      return {
        index: 0,
        item,
        videoId: item.id,
        shouldLoopSelf: true,
        shouldStop: false,
      };
    }
    const nextIdx = shuffle
      ? pickNonRepeatingShuffleIndex(playlist.length, currIdx, randomFn)
      : (currIdx + 1) % playlist.length;
    const item = playlist[nextIdx];
    return {
      index: nextIdx,
      item,
      videoId: item.id,
      shouldLoopSelf: false,
      shouldStop: false,
    };
  }

  // trigger === 'ENDED'
  if (loopMode === 'REPEAT_ONE') {
    const item = playlist[currIdx];
    return {
      index: currIdx,
      item,
      videoId: item.id,
      shouldLoopSelf: true,
      shouldStop: false,
    };
  }

  if (playlist.length === 1) {
    const item = playlist[0];
    if (loopMode === 'OFF') {
      return {
        index: 0,
        item,
        videoId: item.id,
        shouldLoopSelf: false,
        shouldStop: true,
      };
    }
    return {
      index: 0,
      item,
      videoId: item.id,
      shouldLoopSelf: true,
      shouldStop: false,
    };
  }

  if (shuffle) {
    const nextIdx = pickNonRepeatingShuffleIndex(playlist.length, currIdx, randomFn);
    const item = playlist[nextIdx];
    return {
      index: nextIdx,
      item,
      videoId: item.id,
      shouldLoopSelf: false,
      shouldStop: false,
    };
  }

  if (loopMode === 'OFF' && currIdx >= playlist.length - 1) {
    const item = playlist[currIdx];
    return {
      index: currIdx,
      item,
      videoId: item.id,
      shouldLoopSelf: false,
      shouldStop: true,
    };
  }

  const nextIdx = (currIdx + 1) % playlist.length;
  const item = playlist[nextIdx];
  return {
    index: nextIdx,
    item,
    videoId: item.id,
    shouldLoopSelf: false,
    shouldStop: false,
  };
}

export function applyBrollAdvanceAction(
  currentBranding: TournamentBranding,
  action: BrollAdvanceAction,
  randomFn: () => number = Math.random,
): ApplyBrollAdvanceResult {
  const playlist = resolveBrollEffectivePlaylist(currentBranding);
  if (playlist.length === 0) {
    return { changed: false, branding: currentBranding, reason: 'EMPTY_PLAYLIST' };
  }

  const trigger = action.trigger ?? 'ENDED';
  const token =
    typeof action.transitionToken === 'string' && action.transitionToken.trim()
      ? action.transitionToken.trim()
      : null;

  if (token && token === currentBranding.brollLastTransitionToken) {
    return { changed: false, branding: currentBranding, reason: 'DUPLICATE_TOKEN' };
  }

  const active = resolveActiveBrollClip(playlist, currentBranding);

  // Strict stale ended-event guard: ignore any ended event whose videoId !== currentActiveVideoId
  if (
    trigger === 'ENDED' &&
    typeof action.endedVideoId === 'string' &&
    action.endedVideoId.trim().length > 0 &&
    active.videoId &&
    action.endedVideoId.trim() !== active.videoId
  ) {
    return { changed: false, branding: currentBranding, reason: 'STALE_VIDEO_ID' };
  }

  const loopMode = resolveBrollLoopMode(currentBranding);
  const shuffle = Boolean(currentBranding.brollShuffle);
  const selection = computeNextBrollSelection({
    playlist,
    currentVideoId: active.videoId,
    currentIndex: active.index,
    loopMode,
    shuffle,
    trigger,
    randomFn,
  });

  if (!selection) {
    return { changed: false, branding: currentBranding, reason: 'EMPTY_PLAYLIST' };
  }

  const nextVersion = nextMonotonicBrollVersion(currentBranding.brollVersion);
  const nextNonce =
    Math.max(
      normalizeBrollVersion(currentBranding.brollPlaybackNonce),
      normalizeBrollVersion(currentBranding.brollRestartNonce),
    ) + 1;

  if (selection.shouldStop) {
    return {
      changed: true,
      reason: 'STOPPED_AT_END',
      branding: {
        ...currentBranding,
        brollActiveIndex: selection.index,
        brollActiveVideoId: selection.videoId,
        brollVideoUrl: selection.item.url,
        brollFileName: selection.item.fileName ?? '',
        brollIsPlaying: false,
        brollVersion: nextVersion,
        brollLastTransitionToken: token ?? currentBranding.brollLastTransitionToken ?? null,
      },
    };
  }

  return {
    changed: true,
    reason: selection.shouldLoopSelf && trigger === 'ENDED' ? 'REPEAT_ONE' : 'ADVANCED',
    branding: {
      ...currentBranding,
      brollActiveIndex: selection.index,
      brollActiveVideoId: selection.videoId,
      brollVideoUrl: selection.item.url,
      brollFileName: selection.item.fileName ?? '',
      brollIsPlaying: true,
      brollVersion: nextVersion,
      brollPlaybackNonce: nextNonce,
      brollRestartNonce: nextNonce,
      brollLastTransitionToken: token ?? currentBranding.brollLastTransitionToken ?? null,
    },
  };
}

export function applyBrollSelectAction(
  currentBranding: TournamentBranding,
  target: { videoId?: string | null; index?: number },
): TournamentBranding {
  const playlist = resolveBrollEffectivePlaylist(currentBranding);
  if (playlist.length === 0) return currentBranding;

  let resolvedIndex = -1;
  if (typeof target.videoId === 'string' && target.videoId.trim()) {
    resolvedIndex = playlist.findIndex((item) => item.id === target.videoId?.trim());
  }
  if (resolvedIndex === -1 && typeof target.index === 'number' && Number.isFinite(target.index)) {
    resolvedIndex = ((Math.floor(target.index) % playlist.length) + playlist.length) % playlist.length;
  }
  if (resolvedIndex === -1) return currentBranding;

  const active = playlist[resolvedIndex];
  const nextVersion = nextMonotonicBrollVersion(currentBranding.brollVersion);
  const nextNonce =
    Math.max(
      normalizeBrollVersion(currentBranding.brollPlaybackNonce),
      normalizeBrollVersion(currentBranding.brollRestartNonce),
    ) + 1;

  return {
    ...currentBranding,
    brollActiveIndex: resolvedIndex,
    brollActiveVideoId: active.id,
    brollVideoUrl: active.url,
    brollFileName: active.fileName ?? '',
    brollTransparentCutout: false,
    brollIsPlaying: true,
    brollVersion: nextVersion,
    brollPlaybackNonce: nextNonce,
    brollRestartNonce: nextNonce,
  };
}

export function formatBrollPlaybackStatusBadges(
  branding?: Pick<
    TournamentBranding,
    'brollIsPlaying' | 'brollLoopMode' | 'brollLoop' | 'brollShuffle'
  > | null,
): { stateLabel: 'PLAYING' | 'PAUSED'; modeLabel: 'REPEAT ONE' | 'REPEAT ALL' | 'SHUFFLE' | 'PLAY ONCE' } {
  const stateLabel = branding?.brollIsPlaying === false ? 'PAUSED' : 'PLAYING';
  const loopMode = resolveBrollLoopMode(branding);
  if (branding?.brollShuffle && loopMode !== 'REPEAT_ONE') {
    return { stateLabel, modeLabel: 'SHUFFLE' };
  }
  if (loopMode === 'REPEAT_ONE') {
    return { stateLabel, modeLabel: 'REPEAT ONE' };
  }
  if (loopMode === 'REPEAT_ALL') {
    return { stateLabel, modeLabel: 'REPEAT ALL' };
  }
  return { stateLabel, modeLabel: 'PLAY ONCE' };
}
