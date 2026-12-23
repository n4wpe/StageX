import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import { SquareWarpText } from '../shared/SquareWarpText';
import type { NormalizedPlayer } from '../../utils/gsiDataHandler';
import {
  normalizeVdoNinjaEmbedUrl,
  parseVdoNinjaInput,
  parseVdoNinjaMessageEvent,
} from '../../utils/vdoNinja';

interface VdoNinjaPoolEntry {
  steamId64: string;
  alias: string;
  streamId: string;
  embedUrl: string;
}

type StreamHealthState = 'ready' | 'live' | 'offline';

interface VdoNinjaCamFrameProps {
  players: NormalizedPlayer[];
  focusedPlayer: NormalizedPlayer | null;
  isCardVisible: boolean;
  embedded: boolean;
  suppressCamFrame?: boolean;
  onCamActiveChange?: (active: boolean) => void;
}

/**
 * VDO.Ninja Live Player Webcam Frame + Zero-Lag Pre-Mounted Pool inside the Focused Player Placeholder.
 *
 * Pre-mounts a persistent pool of muted WebRTC iframes for every active match player
 * who has a VDO.Ninja link configured so switching spectators (1-0) swaps feeds in 0ms
 * with zero black frames or reconnect delay. Falls back cleanly to avatar/silhouette when offline.
 */
export const VdoNinjaCamFrame = React.memo(function VdoNinjaCamFrame({
  players,
  focusedPlayer,
  isCardVisible,
  embedded,
  suppressCamFrame = false,
  onCamActiveChange,
}: VdoNinjaCamFrameProps) {
  const iframeRefs = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const [streamStatusBySteamId, setStreamStatusBySteamId] = useState<
    Record<string, StreamHealthState>
  >({});

  // Build deterministic pool of all active match players with valid VDO.Ninja links
  const poolEntries = useMemo<VdoNinjaPoolEntry[]>(() => {
    const bySteamId = new Map<string, VdoNinjaPoolEntry>();

    const register = (player: NormalizedPlayer | null | undefined) => {
      if (!player || !player.steamId64 || !player.vdoNinjaUrl) return;
      if (bySteamId.has(player.steamId64)) return;
      const embedUrl = normalizeVdoNinjaEmbedUrl(player.vdoNinjaUrl);
      if (!embedUrl) return;
      const parsed = parseVdoNinjaInput(embedUrl);
      if (!parsed) return;
      bySteamId.set(player.steamId64, {
        steamId64: player.steamId64,
        alias: player.alias || player.name || 'Player',
        streamId: parsed.streamId,
        embedUrl,
      });
    };

    for (const p of players) {
      register(p);
    }
    register(focusedPlayer);

    return Array.from(bySteamId.values()).sort((a, b) =>
      a.steamId64.localeCompare(b.steamId64),
    );
  }, [players, focusedPlayer]);

  // Reset status for players whose embed URL changed or were removed
  const poolSignature = useMemo(
    () => poolEntries.map((e) => `${e.steamId64}=${e.embedUrl}`).join('|'),
    [poolEntries],
  );

  useEffect(() => {
    setStreamStatusBySteamId((prev) => {
      const next: Record<string, StreamHealthState> = {};
      for (const entry of poolEntries) {
        next[entry.steamId64] = prev[entry.steamId64] ?? 'ready';
      }
      return next;
    });
  }, [poolSignature, poolEntries]);

  // Listen to VDO.Ninja postMessage events to collapse the frame cleanly when a player is not streaming
  useEffect(() => {
    if (embedded || poolEntries.length === 0) return;

    const handleMessage = (event: MessageEvent) => {
      const signal = parseVdoNinjaMessageEvent(event.data);
      if (!signal) return;

      let matchedSteamId: string | null = null;
      if (event.source) {
        for (const [steamId, iframeEl] of iframeRefs.current.entries()) {
          if (iframeEl.contentWindow === event.source) {
            matchedSteamId = steamId;
            break;
          }
        }
      }

      if (!matchedSteamId && signal.streamId) {
        const lowerTarget = signal.streamId.toLowerCase();
        const found = poolEntries.find(
          (entry) => entry.streamId.toLowerCase() === lowerTarget,
        );
        if (found) {
          matchedSteamId = found.steamId64;
        }
      }

      if (!matchedSteamId) return;

      setStreamStatusBySteamId((prev) => {
        if (prev[matchedSteamId!] === signal.status) return prev;
        return {
          ...prev,
          [matchedSteamId!]: signal.status,
        };
      });
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [embedded, poolEntries]);

  const focusedSteamId = focusedPlayer?.steamId64 ?? null;
  const activeEntry = focusedSteamId
    ? poolEntries.find((entry) => entry.steamId64 === focusedSteamId) ?? null
    : null;

  const activeStatus: StreamHealthState = activeEntry
    ? streamStatusBySteamId[activeEntry.steamId64] ?? 'ready'
    : 'offline';

  const isCamFrameVisible =
    isCardVisible && !suppressCamFrame && Boolean(activeEntry) && activeStatus !== 'offline';

  const onCamActiveChangeRef = useRef(onCamActiveChange);
  onCamActiveChangeRef.current = onCamActiveChange;

  useEffect(() => {
    onCamActiveChangeRef.current?.(isCamFrameVisible);
  }, [isCamFrameVisible]);

  // If no player in the active match has a VDO.Ninja link configured, render nothing at all
  if (poolEntries.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="hud-vdo-ninja-cam-frame"
      data-cam-visible={String(isCamFrameVisible)}
      data-pool-size={String(poolEntries.length)}
      aria-hidden={!isCamFrameVisible}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        backgroundColor: isCamFrameVisible ? '#030918' : 'transparent',
        borderRadius: '0px',
        border: 'none',
        boxShadow: 'none',
        opacity: isCamFrameVisible ? 1 : 0,
        visibility: isCamFrameVisible ? 'visible' : 'hidden',
        pointerEvents: 'none',
        transition: 'none',
        animation: 'none',
        overflow: 'hidden',
        zIndex: isCamFrameVisible ? 5 : 0,
      }}
      className="select-none rounded-none border-0 shadow-none"
    >
      {/* Pre-mounted persistent WebRTC iframe pool (0ms spectator switch, zero black frames) */}
      {!embedded ? (
        poolEntries.map((entry) => {
          const isCurrent =
            isCamFrameVisible && entry.steamId64 === focusedSteamId;
          return (
            <iframe
              key={`${entry.steamId64}::${entry.embedUrl}`}
              ref={(el) => {
                if (el) {
                  iframeRefs.current.set(entry.steamId64, el);
                } else {
                  iframeRefs.current.delete(entry.steamId64);
                }
              }}
              data-testid={`hud-vdo-cam-iframe-${entry.streamId}`}
              data-cam-active={String(isCurrent)}
              src={entry.embedUrl}
              title={`Live webcam ${entry.alias}`}
              allow="autoplay; camera; microphone; fullscreen; picture-in-picture"
              referrerPolicy="no-referrer"
              loading="eager"
              tabIndex={-1}
              onError={() => {
                setStreamStatusBySteamId((prev) => ({
                  ...prev,
                  [entry.steamId64]: 'offline',
                }));
              }}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                border: 'none',
                backgroundColor: 'transparent',
                opacity: isCurrent ? 1 : 0,
                visibility: isCurrent ? 'visible' : 'hidden',
                pointerEvents: 'none',
                zIndex: isCurrent ? 2 : 0,
              }}
            />
          );
        })
      ) : (
        <div
          data-testid="hud-vdo-cam-embedded-preview"
          className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#030918] text-white/75"
        >
          <Video
            className="h-7 w-7"
            style={{ color: 'var(--stagex-map-score-accent, #FFE314)' }}
          />
          <span className="font-legend text-[13px] font-bold uppercase tracking-[0.08em] text-white/90">
            VDO.NINJA CAM
          </span>
          {activeEntry && (
            <SquareWarpText
              text={activeEntry.alias}
              align="center"
              availableWidthPx={240}
              sidePaddingPx={4}
              containerClassName="max-w-[240px]"
              style={{ lineHeight: 1.15 }}
              className="text-[11px] font-medium uppercase tracking-wider text-white/60"
              innerClassName=""
            />
          )}
        </div>
      )}
    </div>
  );
});
