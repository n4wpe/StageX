import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Lock,
  Radio,
  Shield,
  Swords,
  Users,
} from 'lucide-react';
import type {
  VetoSidePick,
  VetoStep,
  WebVetoOrderChoice,
  WebVetoPresenceState,
  WebVetoRole,
  WebVetoRoomState,
  WebVetoTeamSlot,
  WebVetoTeamSnapshot,
} from '../types/stagex';
import {
  vetoSyncService,
  type VetoRoomSubscriptionHandle,
} from '../services/vetoSyncService';
import { resolveTeamLogoBgColor } from '../utils/logoColorMode';
import {
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
} from '../utils/defaultData';
import {
  resolveForfeitSeriesScores,
  resolveMapScreenshot,
} from '../utils/stagexLogic';
import {
  buildVetoSequencePlan,
  canRoleActOnTurn,
  createEmptyPresenceState,
  getCurrentVetoTurn,
  getOppositeSlot,
  getTeamBySlot,
  isValidWebVetoRoomId,
  resolveEffectiveCoinTossStatus,
  resolveWebVetoRole,
} from '../utils/webVetoEngine';
import { TeamLogo } from '../components/shared/TeamLogo';

const CLEAN_MAP_NAMES: Record<string, string> = {
  de_mirage: 'MIRAGE',
  de_inferno: 'INFERNO',
  de_nuke: 'NUKE',
  de_overpass: 'OVERPASS',
  de_vertigo: 'VERTIGO',
  de_ancient: 'ANCIENT',
  de_anubis: 'ANUBIS',
  de_dust2: 'DUST 2',
  de_train: 'TRAIN',
  de_cache: 'CACHE',
};

function formatMapLabel(raw: string): string {
  const key = raw.trim().toLowerCase();
  if (CLEAN_MAP_NAMES[key]) return CLEAN_MAP_NAMES[key];
  return raw
    .replace(/^(de_|cs_)/i, '')
    .replace(/_/g, ' ')
    .trim()
    .toUpperCase();
}

function toTeamLogoInput(team: WebVetoTeamSnapshot) {
  return {
    id: team.id,
    name: team.name,
    shortName: team.shortName,
    logoUrl: team.logoUrl,
    logoColorMode: team.logoColorMode ?? 'ORIGINAL',
    logoBgColor: team.logoBgColor,
    primaryColor: team.primaryColor,
    country: team.country,
  };
}

const HOLD_LOCK_DURATION_MS = 5000;

export function WebVetoPage() {
  const searchParams = useMemo(() => {
    if (typeof window === 'undefined') return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, []);

  const roomIdParam = (searchParams.get('room') ?? '').trim();
  const tokenParam = (searchParams.get('token') ?? '').trim();
  const gameParam = (searchParams.get('game') ?? '').trim().toUpperCase();

  const [room, setRoom] = useState<WebVetoRoomState | null>(null);
  const [presence, setPresence] = useState<WebVetoPresenceState>(() =>
    createEmptyPresenceState(),
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [holdingMap, setHoldingMap] = useState<string | null>(null);
  const [holdProgress, setHoldProgress] = useState<number>(0);
  const [lockedFlashMap, setLockedFlashMap] = useState<string | null>(null);
  const subRef = useRef<VetoRoomSubscriptionHandle | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);
  const holdingMapRef = useRef<string | null>(null);
  const lockedFlashTimerRef = useRef<number | null>(null);

  const callerRole: WebVetoRole = useMemo(() => {
    if (!room) return 'SPECTATOR';
    return resolveWebVetoRole(room, tokenParam);
  }, [room, tokenParam]);

  const effectiveGameVersion: 'CS2' | 'CSGO_LEGACY' = useMemo(() => {
    if (gameParam === 'CSGO' || gameParam === 'CSGO_LEGACY' || gameParam === 'CSGO_MR15') {
      return 'CSGO_LEGACY';
    }
    if (gameParam === 'CS2' || gameParam === 'CS2_MR12') {
      return 'CS2';
    }
    return room?.gameVersion === 'CSGO_LEGACY' ? 'CSGO_LEGACY' : 'CS2';
  }, [gameParam, room?.gameVersion]);

  // Initial room hydration (works for late-joining captains/spectators via Supabase veto_rooms or local backend)
  useEffect(() => {
    let cancelled = false;
    if (!isValidWebVetoRoomId(roomIdParam)) {
      setLoading(false);
      setErrorMsg('No valid veto room ID found in the URL. Open an invite link from the StageX HUD Manager.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    void vetoSyncService.fetchRoom(roomIdParam).then((res) => {
      if (cancelled) return;
      if (res.room) {
        setRoom(res.room);
      } else {
        setErrorMsg(res.error ?? 'Veto room not found.');
      }
      if (res.presence) {
        setPresence(res.presence);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [roomIdParam]);

  // Subscribe to Realtime channel (`tacam-veto-<roomId>`) with authenticated role for live Presence
  useEffect(() => {
    if (!room?.roomId) return;

    const handle = vetoSyncService.subscribeToRoom(room.roomId, callerRole, {
      onState: (incoming) => {
        setRoom((prev) => {
          if (prev && prev.roomId === incoming.roomId && prev.version > incoming.version) {
            return prev;
          }
          return incoming;
        });
        setActionError(null);
      },
      onPresence: (nextPresence) => {
        setPresence(nextPresence);
      },
    });
    subRef.current = handle;

    return () => {
      handle.disconnect();
      if (subRef.current === handle) {
        subRef.current = null;
      }
    };
  }, [room?.roomId, callerRole]);

  // Tick timer while coin toss is flipping so UI automatically unlocks order decision at revealAtMs
  useEffect(() => {
    if (!room || room.phase !== 'COIN_TOSS' || room.coinToss.status !== 'FLIPPING') {
      return undefined;
    }
    const revealAt = room.coinToss.revealAtMs ?? Date.now();
    if (Date.now() >= revealAt) {
      setNowMs(Date.now());
      return undefined;
    }
    const id = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      if (t >= revealAt) {
        window.clearInterval(id);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [room?.phase, room?.coinToss.status, room?.coinToss.revealAtMs]);

  useEffect(() => {
    if (!actionError) return undefined;
    const id = window.setTimeout(() => setActionError(null), 4000);
    return () => window.clearTimeout(id);
  }, [actionError]);

  const cancelHold = () => {
    if (holdRafRef.current !== null) {
      window.cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdingMapRef.current = null;
    setHoldingMap(null);
    setHoldProgress(0);
  };

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) {
        window.cancelAnimationFrame(holdRafRef.current);
      }
      if (lockedFlashTimerRef.current !== null) {
        window.clearTimeout(lockedFlashTimerRef.current);
      }
    };
  }, []);

  // Cancel any in-progress press-and-hold if room state / turn / forfeit changes
  useEffect(() => {
    if (
      !room ||
      room.phase !== 'VETO_LIVE' ||
      Boolean(room.pendingSidePick) ||
      Boolean(room.forfeitWinner)
    ) {
      cancelHold();
    }
  }, [room?.phase, room?.pendingSidePick, room?.forfeitWinner, room?.steps.length]);

  const sendAction = async (
    payload:
      | { type: 'START_COIN_TOSS' }
      | { type: 'DECIDE_VETO_ORDER'; orderChoice: WebVetoOrderChoice }
      | { type: 'SELECT_MAP'; mapName: string }
      | { type: 'SELECT_SIDE'; side: VetoSidePick },
  ) => {
    if (!room || isSubmitting) return;
    setIsSubmitting(true);
    setActionError(null);
    try {
      const res = await vetoSyncService.dispatchAction({
        room,
        action: payload,
        token: tokenParam,
        subscription: subRef.current,
      });
      if (res.ok) {
        setRoom(res.room);
      } else {
        setActionError(res.error ?? 'Action could not be completed.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const startHoldLock = (mapName: string) => {
    if (holdingMapRef.current === mapName) return;
    cancelHold();
    holdingMapRef.current = mapName;
    holdStartRef.current = performance.now();
    setHoldingMap(mapName);
    setHoldProgress(0);

    const stepFrame = (now: number) => {
      if (holdingMapRef.current !== mapName) return;
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(100, (elapsed / HOLD_LOCK_DURATION_MS) * 100);
      setHoldProgress(pct);

      if (pct >= 100) {
        holdRafRef.current = null;
        holdingMapRef.current = null;
        setHoldingMap(null);
        setHoldProgress(0);
        setLockedFlashMap(mapName);
        if (lockedFlashTimerRef.current !== null) {
          window.clearTimeout(lockedFlashTimerRef.current);
        }
        lockedFlashTimerRef.current = window.setTimeout(() => {
          setLockedFlashMap((curr) => (curr === mapName ? null : curr));
        }, 900);
        void sendAction({ type: 'SELECT_MAP', mapName });
        return;
      }

      holdRafRef.current = window.requestAnimationFrame(stepFrame);
    };

    holdRafRef.current = window.requestAnimationFrame(stepFrame);
  };

  if (loading) {
    return (
      <main
        data-testid="web-veto-loading"
        className="min-h-screen w-full bg-[#030918] text-white flex items-center justify-center p-6"
      >
        <div className="w-full max-w-md border border-[#1E2E52] bg-[#060F26] p-8 text-center space-y-4">
          <div className="font-legend text-2xl font-bold uppercase tracking-[0.08em] text-[#FFE314]">
            SYNCING VETO ROOM
          </div>
          <p className="font-calps text-sm text-[#9FB0D1]">
            Hydrating live match configuration and captain presence...
          </p>
        </div>
      </main>
    );
  }

  if (errorMsg || !room) {
    return (
      <main
        data-testid="web-veto-error"
        className="min-h-screen w-full bg-[#030918] text-white flex items-center justify-center p-6"
      >
        <div className="w-full max-w-lg border border-[#1E2E52] bg-[#060F26] p-8 space-y-5">
          <div className="text-xs font-legend uppercase tracking-[0.14em] text-[#FFE314]">
            TACAM BROADCAST VETO PORTAL
          </div>
          <h1 className="font-legend text-3xl font-bold uppercase tracking-[0.04em] text-white">
            VETO ROOM UNAVAILABLE
          </h1>
          <p className="font-calps text-base text-[#B6C5E3] leading-relaxed">
            {errorMsg ?? 'The requested veto room does not exist or has expired.'}
          </p>
          <div className="pt-2">
            <a
              href="/match"
              className="inline-flex items-center gap-2 bg-[#FFE314] text-[#0B0E14] font-legend text-sm font-bold uppercase tracking-[0.06em] px-5 py-3 hover:bg-[#F5D800] transition-colors"
            >
              OPEN HUD MANAGER
            </a>
          </div>
        </div>
      </main>
    );
  }

  const teamABg = resolveTeamLogoBgColor(room.teamA, '#0086F8');
  const teamBBg = resolveTeamLogoBgColor(room.teamB, '#BF8008');

  const effectiveCoinStatus = resolveEffectiveCoinTossStatus(room.coinToss, nowMs);
  const currentTurn = getCurrentVetoTurn(room, nowMs);
  const isMyTurn = canRoleActOnTurn(callerRole, currentTurn);

  const coinWinnerTeam = room.coinToss.winnerSlot
    ? getTeamBySlot(room, room.coinToss.winnerSlot)
    : null;
  const isCoinWinnerCaptain =
    room.coinToss.winnerSlot !== null &&
    ((room.coinToss.winnerSlot === 'A' && callerRole === 'TEAM_A') ||
      (room.coinToss.winnerSlot === 'B' && callerRole === 'TEAM_B') ||
      callerRole === 'OPERATOR');

  const firstBanSlot: WebVetoTeamSlot = room.coinToss.firstBanSlot ?? 'A';
  const secondBanSlot: WebVetoTeamSlot =
    room.coinToss.secondBanSlot ?? getOppositeSlot(firstBanSlot);
  const sequencePlan = buildVetoSequencePlan(room.seriesFormat, firstBanSlot, secondBanSlot);

  const stepByMap = new Map<string, { step: VetoStep; index: number }>();
  room.steps.forEach((s, idx) => {
    stepByMap.set(s.mapName, { step: s, index: idx });
  });

  const activeTurnTeam =
    currentTurn.actorSlot === 'A'
      ? room.teamA
      : currentTurn.actorSlot === 'B'
      ? room.teamB
      : null;

  const roleDisplayLabel =
    callerRole === 'TEAM_A'
      ? `${room.teamA.shortName} CAPTAIN`
      : callerRole === 'TEAM_B'
      ? `${room.teamB.shortName} CAPTAIN`
      : callerRole === 'OPERATOR'
      ? 'ADMIN / OPERATOR'
      : 'SPECTATOR VIEW';

  const forfeitWinner = normalizeForfeitWinner(room.forfeitWinner);
  const forfeitLabel = normalizeForfeitLabel(room.forfeitLabel);
  const isForfeitActive = forfeitWinner !== null;
  const forfeitScores = resolveForfeitSeriesScores(room.seriesFormat, forfeitWinner) ?? {
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
  };
  const forfeitWinnerTeam =
    forfeitWinner === 'teamB' ? room.teamB : forfeitWinner === 'teamA' ? room.teamA : null;
  const forfeitLoserTeam =
    forfeitWinner === 'teamB' ? room.teamA : forfeitWinner === 'teamA' ? room.teamB : null;
  const forfeitWinnerBg =
    forfeitWinner === 'teamB' ? teamBBg : teamABg;
  const forfeitLoserBg =
    forfeitWinner === 'teamB' ? teamABg : teamBBg;

  const pendingSidePick = isForfeitActive ? null : room.pendingSidePick;
  const sidePickerTeam = pendingSidePick
    ? getTeamBySlot(room, pendingSidePick.sidePickerSlot)
    : null;
  const canPickSideNow =
    !isForfeitActive &&
    Boolean(pendingSidePick) &&
    canRoleActOnTurn(callerRole, currentTurn) &&
    currentTurn.kind === 'SIDE_PICK';

  const playableMaps = room.steps.filter(
    (s) => s.action === 'PICK' || s.action === 'DECIDER',
  );

  return (
    <div
      data-testid="web-veto-page"
      data-veto-phase={room.phase}
      data-veto-role={callerRole}
      className="min-h-screen w-full bg-[#030918] text-white selection:bg-[#FFE314] selection:text-[#0B0E14]"
    >
      {/* Top Broadcast Matchup Header — Pure ESL Rio 2023 / TacAM Geometry (Zero Drop Shadows) */}
      <header className="w-full border-b border-[#162340] bg-[#060F26]">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-4">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] items-center gap-4">
            {/* Team A Tile + Presence */}
            <div
              className={`flex items-center gap-4 min-w-0 transition-opacity ${
                forfeitWinner === 'teamB' ? 'opacity-45 grayscale' : ''
              }`}
            >
              <div
                style={{ backgroundColor: teamABg }}
                className="h-[68px] w-[68px] shrink-0 flex items-center justify-center p-2"
              >
                <TeamLogo
                  team={toTeamLogoInput(room.teamA)}
                  size={48}
                  colorModeOverride={room.teamA.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-legend text-2xl font-bold uppercase tracking-[0.04em] text-white truncate">
                    {room.teamA.name}
                  </span>
                  {forfeitWinner === 'teamA' && (
                    <span className="bg-[#FFE314] text-[#0B0E14] font-legend text-[11px] font-bold uppercase tracking-[0.06em] px-2 py-0.5">
                      {forfeitLabel}
                    </span>
                  )}
                  {forfeitWinner === 'teamB' && (
                    <span className="bg-white/10 text-white/70 font-legend text-[11px] font-bold uppercase tracking-[0.06em] px-2 py-0.5">
                      FORFEITED
                    </span>
                  )}
                  {room.coinToss.firstBanSlot === 'A' && (
                    <span className="bg-[#FFE314] text-[#0B0E14] font-legend text-[11px] font-bold uppercase tracking-[0.06em] px-2 py-0.5">
                      1ST BAN
                    </span>
                  )}
                  {room.coinToss.secondBanSlot === 'A' && (
                    <span className="bg-[#162340] text-[#D8E2F7] font-legend text-[11px] font-bold uppercase tracking-[0.06em] px-2 py-0.5">
                      2ND BAN
                    </span>
                  )}
                </div>
                <div
                  data-testid="veto-presence-team-a"
                  className="flex items-center gap-2 text-xs font-calps tracking-[0.06em] uppercase"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      presence.teamAOnline ? 'bg-[#22C55E]' : 'bg-[#64748B]'
                    }`}
                  />
                  <span
                    className={
                      presence.teamAOnline ? 'text-[#4ADE80] font-bold' : 'text-[#8496BA]'
                    }
                  >
                    {presence.teamAOnline ? 'CAPTAIN ONLINE' : 'WAITING FOR CAPTAIN'}
                  </span>
                </div>
              </div>
            </div>

            {/* Center Match & Role Readout */}
            <div className="flex flex-col items-center text-center px-4 py-1 border-y lg:border-y-0 lg:border-x border-[#162340] min-w-[260px]">
              <div className="font-legend text-[11px] font-bold uppercase tracking-[0.16em] text-[#FFE314]">
                {room.tournamentName} · {room.seriesFormat}
              </div>
              <div className="font-legend text-xl font-bold uppercase tracking-[0.06em] text-white mt-1">
                MAP VETO
              </div>
              <div className="flex items-center gap-2 mt-1.5 text-xs font-calps text-[#A7B7D9] uppercase tracking-[0.06em]">
                <span className="text-[#FFE314] font-bold">{roleDisplayLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">ROOM {room.roomId}</span>
              </div>
            </div>

            {/* Team B Tile + Presence */}
            <div
              className={`flex items-center justify-end gap-4 min-w-0 transition-opacity ${
                forfeitWinner === 'teamA' ? 'opacity-45 grayscale' : ''
              }`}
            >
              <div className="min-w-0 space-y-1 text-right">
                <div className="flex items-center justify-end gap-2.5 flex-wrap">
                  {forfeitWinner === 'teamB' && (
                    <span className="bg-[#FFE314] text-[#0B0E14] font-legend text-[11px] font-bold uppercase tracking-[0.06em] px-2 py-0.5">
                      {forfeitLabel}
                    </span>
                  )}
                  {forfeitWinner === 'teamA' && (
                    <span className="bg-white/10 text-white/70 font-legend text-[11px] font-bold uppercase tracking-[0.06em] px-2 py-0.5">
                      FORFEITED
                    </span>
                  )}
                  {room.coinToss.firstBanSlot === 'B' && (
                    <span className="bg-[#FFE314] text-[#0B0E14] font-legend text-[11px] font-bold uppercase tracking-[0.06em] px-2 py-0.5">
                      1ST BAN
                    </span>
                  )}
                  {room.coinToss.secondBanSlot === 'B' && (
                    <span className="bg-[#162340] text-[#D8E2F7] font-legend text-[11px] font-bold uppercase tracking-[0.06em] px-2 py-0.5">
                      2ND BAN
                    </span>
                  )}
                  <span className="font-legend text-2xl font-bold uppercase tracking-[0.04em] text-white truncate">
                    {room.teamB.name}
                  </span>
                </div>
                <div
                  data-testid="veto-presence-team-b"
                  className="flex items-center justify-end gap-2 text-xs font-calps tracking-[0.06em] uppercase"
                >
                  <span
                    className={
                      presence.teamBOnline ? 'text-[#4ADE80] font-bold' : 'text-[#8496BA]'
                    }
                  >
                    {presence.teamBOnline ? 'CAPTAIN ONLINE' : 'WAITING FOR CAPTAIN'}
                  </span>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      presence.teamBOnline ? 'bg-[#22C55E]' : 'bg-[#64748B]'
                    }`}
                  />
                </div>
              </div>
              <div
                style={{ backgroundColor: teamBBg }}
                className="h-[68px] w-[68px] shrink-0 flex items-center justify-center p-2"
              >
                <TeamLogo
                  team={toTeamLogoInput(room.teamB)}
                  size={48}
                  colorModeOverride={room.teamB.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-6">
        {actionError && (
          <div
            role="alert"
            data-testid="web-veto-action-error"
            className="border border-[#EF4444] bg-[#2B0C14] px-4 py-3 text-sm font-calps text-[#FECACA] flex items-center justify-between"
          >
            <span>{actionError}</span>
          </div>
        )}

        {/* ================================================================
            FORFEIT / WIN BY DEFAULT LOCK BANNER (LOCKS ALL CAPTAIN TURNS)
           ================================================================ */}
        {isForfeitActive && forfeitWinnerTeam && forfeitLoserTeam && (
          <section
            data-testid="web-veto-forfeit-banner"
            className="border-t-4 border-l-8 border-[#FFE314] bg-[#060F26] overflow-hidden"
          >
            <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr_auto_auto] items-stretch">
              <div
                style={{ backgroundColor: forfeitWinnerBg }}
                className="flex h-[156px] lg:w-[156px] shrink-0 items-center justify-center p-5"
              >
                <TeamLogo
                  team={toTeamLogoInput(forfeitWinnerTeam)}
                  size={104}
                  colorModeOverride={forfeitWinnerTeam.logoColorMode ?? 'ORIGINAL'}
                />
              </div>

              <div className="flex flex-col justify-center gap-3 px-6 py-5 min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    data-testid="web-veto-forfeit-badge"
                    className="bg-[#FFE314] text-[#0B0E14] font-legend text-sm font-bold uppercase tracking-[0.12em] px-3 py-1"
                  >
                    {forfeitLabel}
                  </span>
                  <span className="font-legend text-xs font-bold uppercase tracking-[0.14em] text-[#9FB0D1] inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#FFE314]" />
                    VETO LOCKED BY TOURNAMENT ADMIN
                  </span>
                </div>
                <h1 className="font-legend text-3xl sm:text-4xl font-bold uppercase tracking-[0.04em] text-white truncate">
                  {forfeitWinnerTeam.name} WINS THE SERIES
                </h1>
                <p className="font-calps text-sm text-[#B6C5E3]">
                  Map veto turns are locked. Series result ({forfeitScores.teamASeriesScore}–{forfeitScores.teamBSeriesScore}) has been synced live to the broadcast HUD.
                </p>
              </div>

              <div className="flex flex-col items-center justify-center border-t lg:border-t-0 lg:border-l border-[#162340] bg-[#030918] px-8 py-5 tabular-nums">
                <span className="font-legend text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFE314]">
                  {room.seriesFormat} SCORE
                </span>
                <div className="mt-2 flex items-center gap-3 font-legend text-5xl font-bold leading-none">
                  <span
                    className={
                      forfeitWinner === 'teamA' ? 'text-[#FFE314]' : 'text-white/35'
                    }
                  >
                    {forfeitScores.teamASeriesScore}
                  </span>
                  <span className="text-white/35">–</span>
                  <span
                    className={
                      forfeitWinner === 'teamB' ? 'text-[#FFE314]' : 'text-white/35'
                    }
                  >
                    {forfeitScores.teamBSeriesScore}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center gap-2 border-t lg:border-t-0 lg:border-l border-[#162340] bg-[#020611] px-7 py-5 opacity-55">
                <div
                  style={{
                    backgroundColor: forfeitLoserBg,
                    filter: 'grayscale(100%) brightness(0.75)',
                  }}
                  className="h-14 w-14 flex items-center justify-center p-2"
                >
                  <TeamLogo
                    team={toTeamLogoInput(forfeitLoserTeam)}
                    size={38}
                    colorModeOverride={forfeitLoserTeam.logoColorMode ?? 'ORIGINAL'}
                  />
                </div>
                <span className="font-legend text-sm font-bold uppercase text-white/70 line-through">
                  {forfeitLoserTeam.shortName}
                </span>
                <span className="bg-white/10 px-2 py-0.5 font-legend text-[10px] font-bold uppercase tracking-[0.12em] text-white/75">
                  FORFEITED
                </span>
              </div>
            </div>
          </section>
        )}

        {/* ================================================================
            PHASE 1: LIVE ANIMATED COIN TOSS & BAN ORDER DECISION
           ================================================================ */}
        {!isForfeitActive && room.phase === 'COIN_TOSS' && (
          <section
            data-testid="web-veto-coin-toss-stage"
            className="border border-[#162340] bg-[#060F26] p-6 sm:p-10"
          >
            <div className="max-w-3xl mx-auto flex flex-col items-center text-center space-y-8">
              <div className="space-y-2">
                <div className="font-legend text-xs font-bold uppercase tracking-[0.18em] text-[#FFE314]">
                  PRE-VETO COIN TOSS · 50 / 50
                </div>
                <h1 className="font-legend text-3xl sm:text-4xl font-bold uppercase tracking-[0.04em] text-white">
                  {effectiveCoinStatus === 'IDLE'
                    ? 'FLIP FOR VETO ORDER'
                    : effectiveCoinStatus === 'FLIPPING'
                    ? 'COIN IN THE AIR...'
                    : `${coinWinnerTeam?.name ?? 'WINNER'} WON THE COIN TOSS`}
                </h1>
              </div>

              {/* ESL Rio 2023 #FFE314 Yellow vs #030918 Cobalt 3D Coin */}
              <div className="tacam-coin-stage flex items-center justify-center py-2">
                <div
                  key={`coin-${room.coinToss.flippingStartedAtMs ?? 'idle'}-${room.coinToss.winnerFace ?? 'none'}`}
                  data-testid="web-veto-coin-disc"
                  data-coin-status={effectiveCoinStatus}
                  data-coin-face={room.coinToss.winnerFace ?? 'IDLE'}
                  style={
                    effectiveCoinStatus === 'DECIDING_ORDER'
                      ? {
                          transform:
                            room.coinToss.winnerFace === 'COBALT'
                              ? 'rotateY(180deg)'
                              : 'rotateY(0deg)',
                        }
                      : undefined
                  }
                  className={`tacam-coin-body h-[184px] w-[184px] ${
                    room.coinToss.status === 'FLIPPING'
                      ? room.coinToss.winnerFace === 'COBALT'
                        ? 'animate-tacam-coin-cobalt'
                        : 'animate-tacam-coin-yellow'
                      : ''
                  }`}
                >
                  {/* Front Face: Solid #FFE314 ESL Rio Yellow (Team A) */}
                  <div className="tacam-coin-face bg-[#FFE314] border-[6px] border-[#0B0E14] flex flex-col items-center justify-center p-4">
                    <div className="w-full h-full rounded-full border-2 border-[#0B0E14] flex flex-col items-center justify-center gap-1.5">
                      <TeamLogo
                        team={toTeamLogoInput(room.teamA)}
                        size={56}
                        colorModeOverride="MONO_BLACK"
                      />
                      <span className="font-legend text-sm font-bold uppercase tracking-[0.08em] text-[#0B0E14]">
                        {room.teamA.shortName}
                      </span>
                    </div>
                  </div>

                  {/* Back Face: Solid #030918 Midnight Cobalt (Team B) */}
                  <div className="tacam-coin-face tacam-coin-face-back bg-[#030918] border-[6px] border-[#FFE314] flex flex-col items-center justify-center p-4">
                    <div className="w-full h-full rounded-full border-2 border-[#FFE314] flex flex-col items-center justify-center gap-1.5">
                      <TeamLogo
                        team={toTeamLogoInput(room.teamB)}
                        size={56}
                        colorModeOverride="MONO_WHITE"
                      />
                      <span className="font-legend text-sm font-bold uppercase tracking-[0.08em] text-[#FFE314]">
                        {room.teamB.shortName}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Legend: Yellow = Team A, Cobalt = Team B */}
              <div className="grid grid-cols-2 gap-4 w-full max-w-md">
                <div className="border border-[#1E2E52] bg-[#030918] px-4 py-3 flex items-center gap-3">
                  <span className="h-4 w-4 rounded-full bg-[#FFE314] shrink-0" />
                  <div className="text-left min-w-0">
                    <div className="font-legend text-xs font-bold uppercase text-[#FFE314]">
                      YELLOW
                    </div>
                    <div className="font-calps text-xs text-white truncate">
                      {room.teamA.name}
                    </div>
                  </div>
                </div>
                <div className="border border-[#1E2E52] bg-[#030918] px-4 py-3 flex items-center gap-3">
                  <span className="h-4 w-4 rounded-full bg-[#030918] border-2 border-[#FFE314] shrink-0" />
                  <div className="text-left min-w-0">
                    <div className="font-legend text-xs font-bold uppercase text-[#D8E2F7]">
                      COBALT
                    </div>
                    <div className="font-calps text-xs text-white truncate">
                      {room.teamB.name}
                    </div>
                  </div>
                </div>
              </div>

              {/* Step 1: Flip Coin Trigger */}
              {effectiveCoinStatus === 'IDLE' && (
                <div className="space-y-3 w-full max-w-md">
                  {callerRole !== 'SPECTATOR' ? (
                    <button
                      type="button"
                      data-testid="web-veto-flip-coin-btn"
                      disabled={isSubmitting}
                      onClick={() => void sendAction({ type: 'START_COIN_TOSS' })}
                      className="w-full py-4 px-6 bg-[#FFE314] hover:bg-[#F5D800] text-[#0B0E14] font-legend text-lg font-bold uppercase tracking-[0.08em] transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
                    >
                      <Coins className="w-5 h-5" />
                      <span>FLIP COIN TOSS</span>
                    </button>
                  ) : (
                    <div className="border border-[#1E2E52] bg-[#030918] py-3.5 px-5 font-legend text-sm uppercase tracking-[0.08em] text-[#9FB0D1]">
                      WAITING FOR CAPTAINS TO START THE COIN TOSS...
                    </div>
                  )}
                  {(!presence.teamAOnline || !presence.teamBOnline) && (
                    <p className="font-calps text-xs text-[#9FB0D1]">
                      {presence.teamAOnline && !presence.teamBOnline
                        ? `${room.teamA.shortName} Captain is online · Waiting for ${room.teamB.shortName} Captain (or flip now).`
                        : !presence.teamAOnline && presence.teamBOnline
                        ? `${room.teamB.shortName} Captain is online · Waiting for ${room.teamA.shortName} Captain (or flip now).`
                        : 'Waiting for both captains to connect — either captain or HUD Manager may flip.'}
                    </p>
                  )}
                </div>
              )}

              {/* Step 2: Coin Winner Chooses BAN FIRST or BAN SECOND */}
              {effectiveCoinStatus === 'DECIDING_ORDER' && coinWinnerTeam && (
                <div
                  data-testid="web-veto-order-decision"
                  className="w-full max-w-xl border border-[#FFE314] bg-[#030918] p-6 space-y-5"
                >
                  {isCoinWinnerCaptain ? (
                    <>
                      <div className="font-legend text-base sm:text-lg font-bold uppercase tracking-[0.06em] text-[#FFE314]">
                        YOU WON THE COIN TOSS — DECIDE YOUR VETO ORDER
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <button
                          type="button"
                          data-testid="web-veto-ban-first-btn"
                          disabled={isSubmitting}
                          onClick={() =>
                            void sendAction({
                              type: 'DECIDE_VETO_ORDER',
                              orderChoice: 'BAN_FIRST',
                            })
                          }
                          className="py-4 px-5 bg-[#FFE314] hover:bg-[#F5D800] text-[#0B0E14] font-legend text-lg font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer disabled:opacity-60"
                        >
                          BAN FIRST
                        </button>
                        <button
                          type="button"
                          data-testid="web-veto-ban-second-btn"
                          disabled={isSubmitting}
                          onClick={() =>
                            void sendAction({
                              type: 'DECIDE_VETO_ORDER',
                              orderChoice: 'BAN_SECOND',
                            })
                          }
                          className="py-4 px-5 bg-[#0A1734] hover:bg-[#132652] border-2 border-[#FFE314] text-white font-legend text-lg font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer disabled:opacity-60"
                        >
                          BAN SECOND
                        </button>
                      </div>
                    </>
                  ) : (
                    <div
                      data-testid="web-veto-waiting-order"
                      className="py-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 font-legend text-base uppercase tracking-[0.06em] text-[#D8E2F7]"
                    >
                      <span>WAITING FOR</span>{' '}
                      <span className="text-[#FFE314]">{coinWinnerTeam.name}</span>{' '}
                      <span>TO DECIDE BAN FIRST OR SECOND...</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ================================================================
            PHASE 2: LIVE TURN-BASED MAP VETO & COMPLETED SERIES LINEUP
           ================================================================ */}
        {!isForfeitActive && room.phase !== 'COIN_TOSS' && (
          <>
            {/* Active Turn Banner */}
            <section
              data-testid="web-veto-turn-banner"
              className={`border px-5 py-4 flex flex-wrap items-center justify-between gap-4 ${
                room.phase === 'COMPLETED'
                  ? 'border-[#22C55E] bg-[#071F17]'
                  : isMyTurn
                  ? 'border-[#FFE314] bg-[#1A1A09]'
                  : 'border-[#162340] bg-[#060F26]'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                {room.phase === 'COMPLETED' ? (
                  <CheckCircle2 className="w-6 h-6 text-[#4ADE80] shrink-0" />
                ) : isMyTurn ? (
                  <Swords className="w-6 h-6 text-[#FFE314] shrink-0" />
                ) : (
                  <Lock className="w-5 h-5 text-[#8496BA] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-legend text-xs font-bold uppercase tracking-[0.14em] text-[#9FB0D1] tabular-nums">
                    {room.phase === 'COMPLETED'
                      ? `${room.seriesFormat} VETO COMPLETE · SYNCED TO BROADCAST HUD`
                      : `STEP ${String(currentTurn.stepNumber).padStart(2, '0')} / ${String(
                          currentTurn.totalSteps,
                        ).padStart(2, '0')} · ${room.seriesFormat}`}
                  </div>
                  <div className="font-legend text-xl sm:text-2xl font-bold uppercase tracking-[0.04em] text-white mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {room.phase === 'COMPLETED' ? (
                      <span>ALL MAPS &amp; STARTING SIDES LOCKED</span>
                    ) : currentTurn.kind === 'SIDE_PICK' && pendingSidePick && sidePickerTeam ? (
                      <>
                        {canPickSideNow ? (
                          <>
                            <span className="text-[#FFE314]">{sidePickerTeam.name}</span>{' '}
                            <span className="text-white/50">—</span>{' '}
                            <span>CHOOSE STARTING SIDE ON</span>{' '}
                            <span className="text-[#FFE314]">
                              {formatMapLabel(pendingSidePick.mapName)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-[#9FB0D1]">WAITING FOR</span>{' '}
                            <span className="text-[#FFE314]">{sidePickerTeam.name}</span>{' '}
                            <span>TO CHOOSE STARTING SIDE ON</span>{' '}
                            <span className="text-[#FFE314]">
                              {formatMapLabel(pendingSidePick.mapName)}
                            </span>
                          </>
                        )}
                      </>
                    ) : activeTurnTeam ? (
                      <>
                        {isMyTurn ? (
                          <span className="text-[#FFE314]">YOUR TURN:</span>
                        ) : (
                          <span className="text-[#9FB0D1]">WAITING FOR</span>
                        )}{' '}
                        <span className={isMyTurn ? 'text-white' : 'text-[#FFE314]'}>
                          {activeTurnTeam.name}
                        </span>{' '}
                        <span>
                          TO {currentTurn.kind === 'MAP_PICK' ? 'PICK A MAP' : 'BAN A MAP'}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs font-calps uppercase tracking-[0.06em] text-[#9FB0D1]">
                <span>
                  1ST BAN:{' '}
                  <strong className="text-white">
                    {getTeamBySlot(room, firstBanSlot).shortName}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  2ND BAN:{' '}
                  <strong className="text-white">
                    {getTeamBySlot(room, secondBanSlot).shortName}
                  </strong>
                </span>
                {presence.spectatorCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Users className="w-3.5 h-3.5" />
                      {presence.spectatorCount}
                    </span>
                  </>
                )}
              </div>
            </section>

            {/* Chronological Veto Sequence Strip */}
            <section
              data-testid="web-veto-sequence-strip"
              className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2"
            >
              {Array.from({ length: room.mapPool.length }).map((_, idx) => {
                const completedStep = room.steps[idx];
                const planned = sequencePlan[idx];
                const isDeciderSlot = idx === room.mapPool.length - 1;
                const isActiveSlot =
                  room.phase === 'VETO_LIVE' &&
                  ((pendingSidePick && idx === room.steps.length - 1) ||
                    (!pendingSidePick && idx === room.steps.length));

                const labelTeam = completedStep
                  ? completedStep.action === 'DECIDER'
                    ? 'DECIDER'
                    : completedStep.teamId === room.teamA.id
                    ? room.teamA.shortName
                    : room.teamB.shortName
                  : isDeciderSlot
                  ? room.seriesFormat === 'BO2'
                    ? 'LEFTOVER'
                    : 'DECIDER'
                  : planned
                  ? getTeamBySlot(room, planned.actorSlot).shortName
                  : '—';

                const actionText = completedStep
                  ? completedStep.action
                  : isDeciderSlot
                  ? room.seriesFormat === 'BO2'
                    ? 'BAN'
                    : 'DECIDER'
                  : planned?.action ?? 'BAN';

                return (
                  <div
                    key={idx}
                    className={`border px-3 py-2.5 ${
                      isActiveSlot
                        ? 'border-[#FFE314] bg-[#16180B]'
                        : completedStep
                        ? completedStep.action === 'BAN'
                          ? 'border-[#1E2E52] bg-[#060F26] opacity-75'
                          : 'border-[#FFE314]/60 bg-[#0A1734]'
                        : 'border-[#162340] bg-[#060F26]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-legend font-bold uppercase tracking-[0.08em] tabular-nums">
                      <span className="text-[#8496BA]">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span
                        className={
                          actionText === 'PICK' || actionText === 'DECIDER'
                            ? 'text-[#FFE314]'
                            : 'text-[#CBD5E1]'
                        }
                      >
                        {actionText}
                      </span>
                    </div>
                    <div className="font-legend text-sm font-bold uppercase text-white truncate mt-1">
                      {completedStep ? formatMapLabel(completedStep.mapName) : '—'}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] font-calps text-[#9FB0D1] uppercase">
                      <span className="truncate">{labelTeam}</span>
                      {completedStep?.defaultWinner ? (
                        <span className="font-legend font-bold text-[#FFE314] shrink-0">
                          W / FF
                        </span>
                      ) : completedStep?.sidePick ? (
                        <span
                          className={`font-legend font-bold shrink-0 ${
                            completedStep.sidePick === 'CT'
                              ? 'text-[#27BFEF]'
                              : completedStep.sidePick === 'KNIFE'
                              ? 'text-[#FFE314]'
                              : 'text-[#EEBB26]'
                          }`}
                        >
                          {completedStep.sidePick === 'KNIFE' ? 'KNIFE' : completedStep.sidePick}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Interactive 7-Map Pool Grid */}
            <section
              data-testid="web-veto-map-grid"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3.5"
            >
              {room.mapPool.map((mapName) => {
                const entry = stepByMap.get(mapName);
                const step = entry?.step ?? null;
                const isActed = Boolean(step);
                const isBan = step?.action === 'BAN';
                const isPick = step?.action === 'PICK';
                const isDecider = step?.action === 'DECIDER';
                const canClickMap =
                  room.phase === 'VETO_LIVE' &&
                  !isActed &&
                  !pendingSidePick &&
                  isMyTurn &&
                  !isSubmitting;

                const mapShot = resolveMapScreenshot(mapName, effectiveGameVersion);
                const mapLabel = formatMapLabel(mapName);

                const actorTeam =
                  step && step.teamId
                    ? step.teamId === room.teamA.id
                      ? room.teamA
                      : room.teamB
                    : null;
                const actorBg = actorTeam
                  ? resolveTeamLogoBgColor(
                      actorTeam,
                      actorTeam.id === room.teamB.id ? '#BF8008' : '#0086F8',
                    )
                  : '#0086F8';

                const sideTeam =
                  step?.sidePickTeamId === room.teamA.id
                    ? room.teamA
                    : step?.sidePickTeamId === room.teamB.id
                    ? room.teamB
                    : null;
                const sideTeamBg = sideTeam
                  ? resolveTeamLogoBgColor(
                      sideTeam,
                      sideTeam.id === room.teamB.id ? '#BF8008' : '#0086F8',
                    )
                  : '#0086F8';

                const mapDefaultWinner =
                  isPick || isDecider ? normalizeForfeitWinner(step?.defaultWinner) : null;
                const mapDefaultWinLabel = mapDefaultWinner
                  ? normalizeMapDefaultWinLabel(step?.defaultWinLabel)
                  : null;
                const mapDefaultWinTeam =
                  mapDefaultWinner === 'teamA'
                    ? room.teamA
                    : mapDefaultWinner === 'teamB'
                    ? room.teamB
                    : null;
                const mapDefaultWinBg = mapDefaultWinTeam
                  ? resolveTeamLogoBgColor(
                      mapDefaultWinTeam,
                      mapDefaultWinner === 'teamB' ? '#BF8008' : '#0086F8',
                    )
                  : '#0086F8';

                const isHoldingThis = holdingMap === mapName && canClickMap;
                const isLockedFlashThis = lockedFlashMap === mapName;
                const holdPctInt = isHoldingThis ? Math.round(holdProgress) : 0;
                const holdActionVerb = currentTurn.kind === 'MAP_PICK' ? 'PICK' : 'BAN';

                return (
                  <button
                    key={mapName}
                    type="button"
                    data-testid={`web-veto-map-card-${mapName}`}
                    data-map-state={step ? step.action : 'AVAILABLE'}
                    data-hold-active={isHoldingThis ? 'true' : 'false'}
                    data-hold-progress={holdPctInt}
                    disabled={!canClickMap}
                    onMouseDown={(e) => {
                      if (e.button !== 0 || !canClickMap) return;
                      startHoldLock(mapName);
                    }}
                    onMouseUp={() => {
                      if (holdingMapRef.current === mapName) cancelHold();
                    }}
                    onMouseLeave={() => {
                      if (holdingMapRef.current === mapName) cancelHold();
                    }}
                    onTouchStart={(e) => {
                      if (!canClickMap) return;
                      e.preventDefault();
                      startHoldLock(mapName);
                    }}
                    onTouchEnd={() => {
                      if (holdingMapRef.current === mapName) cancelHold();
                    }}
                    onTouchCancel={() => {
                      if (holdingMapRef.current === mapName) cancelHold();
                    }}
                    onKeyDown={(e) => {
                      if (!canClickMap || e.repeat) return;
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault();
                        startHoldLock(mapName);
                      }
                    }}
                    onKeyUp={(e) => {
                      if (e.key === ' ' || e.key === 'Enter') {
                        if (holdingMapRef.current === mapName) cancelHold();
                      }
                    }}
                    onContextMenu={(e) => {
                      if (canClickMap) e.preventDefault();
                    }}
                    style={{
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      touchAction: 'manipulation',
                      transform: isHoldingThis
                        ? `scale(${(1 + (holdProgress / 100) * 0.032).toFixed(4)})`
                        : undefined,
                    }}
                    className={`group relative h-[240px] w-full overflow-hidden text-left transition-transform duration-75 select-none ${
                      isLockedFlashThis
                        ? 'border-4 border-[#FFFFFF] cursor-default'
                        : isHoldingThis
                        ? 'border-[3px] border-[#FFE314] cursor-pointer z-20'
                        : isActed
                        ? isBan
                          ? 'border border-[#1E2E52] cursor-default'
                          : 'border border-[#FFE314] cursor-default'
                        : canClickMap
                        ? 'border border-[#2B4373] hover:border-[#FFE314] hover:-translate-y-0.5 cursor-pointer'
                        : 'border border-[#162340] cursor-not-allowed opacity-90'
                    } bg-[#060C18]`}
                  >
                    {/* Full-bleed map artwork */}
                    {mapShot && (
                      <img
                        src={mapShot}
                        alt={mapLabel}
                        draggable={false}
                        className="absolute inset-0 h-full w-full object-cover transition-[filter] duration-300 pointer-events-none"
                        style={{
                          filter: isBan
                            ? 'grayscale(100%) brightness(0.45)'
                            : isHoldingThis
                            ? 'grayscale(0%) brightness(0.75)'
                            : 'grayscale(0%) brightness(0.95)',
                        }}
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background: isBan
                          ? 'linear-gradient(180deg, rgba(3,9,24,0.45) 0%, rgba(3,9,24,0.78) 100%)'
                          : 'linear-gradient(180deg, rgba(3,9,24,0.22) 0%, rgba(3,9,24,0.68) 100%)',
                      }}
                    />

                    {/* 5-Second Click-and-Hold Charging Fill Overlay (0% -> 100%) */}
                    {isHoldingThis && (
                      <>
                        <div
                          aria-hidden="true"
                          className="absolute left-0 right-0 bottom-0 z-20 bg-[#FFE314] pointer-events-none"
                          style={{
                            height: `${holdProgress}%`,
                            opacity: 0.22 + (holdProgress / 100) * 0.48,
                          }}
                        />
                        <div
                          aria-hidden="true"
                          className="absolute top-0 left-0 z-30 h-[5px] bg-[#FFE314] pointer-events-none"
                          style={{ width: `${holdProgress}%` }}
                        />
                        <div
                          aria-hidden="true"
                          className="absolute bottom-0 right-0 z-30 h-[5px] bg-[#FFE314] pointer-events-none"
                          style={{ width: `${holdProgress}%` }}
                        />
                      </>
                    )}

                    {/* Lock-In Flash Overlay at 100% */}
                    {isLockedFlashThis && (
                      <div
                        data-testid={`web-veto-locked-flash-${mapName}`}
                        className="absolute inset-0 z-40 bg-[#FFE314]/90 flex flex-col items-center justify-center gap-1.5 pointer-events-none"
                      >
                        <span className="bg-[#030918] text-[#FFE314] font-legend text-sm font-bold uppercase tracking-[0.14em] px-3 py-1">
                          LOCKED IN
                        </span>
                        <span className="font-legend text-xl font-bold uppercase tracking-[0.06em] text-[#0B0E14]">
                          {mapLabel}
                        </span>
                      </div>
                    )}

                    {/* Top Front Action Header Bar (Matches ESL Rio 2023 Map Veto Card) */}
                    {step && (
                      <div className="absolute top-0 left-0 right-0 z-20 h-[46px] flex items-stretch">
                        {isDecider ? (
                          <div className="flex-1 bg-[#FFE314] flex items-center justify-center">
                            <span className="font-legend text-base font-bold uppercase tracking-[0.08em] text-[#0B0E14]">
                              DECIDER
                            </span>
                          </div>
                        ) : (
                          <>
                            <div
                              style={{ backgroundColor: actorBg }}
                              className="w-[46px] h-[46px] shrink-0 flex items-center justify-center p-1.5"
                            >
                              {actorTeam && (
                                <TeamLogo
                                  team={toTeamLogoInput(actorTeam)}
                                  size={30}
                                  colorModeOverride={actorTeam.logoColorMode ?? 'ORIGINAL'}
                                />
                              )}
                            </div>
                            <div
                              className={`flex-1 flex items-center justify-center ${
                                isBan ? 'bg-[#FFFFFF]' : 'bg-[#FFE314]'
                              }`}
                            >
                              <span className="font-legend text-base font-bold uppercase tracking-[0.08em] text-[#0B0E14]">
                                {isBan ? 'BAN' : 'PICK'}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Center Map Name / Active Hold Counter */}
                    <div
                      className="relative z-30 h-full w-full flex flex-col items-center justify-center px-2.5 text-center pointer-events-none"
                      style={{ paddingTop: step ? '26px' : '0px' }}
                    >
                      {isHoldingThis ? (
                        <div
                          data-testid={`web-veto-hold-overlay-${mapName}`}
                          className="w-full bg-[#030918] border-2 border-[#FFE314] px-2.5 py-2.5 space-y-2"
                        >
                          <div className="font-legend text-[11px] font-bold uppercase tracking-[0.06em] text-[#FFE314] tabular-nums leading-tight">
                            HOLD TO {holdActionVerb}: {mapLabel} • {holdPctInt}%
                          </div>
                          <div className="w-full h-2 bg-[#0A1734] overflow-hidden">
                            <div
                              className="h-full bg-[#FFE314]"
                              style={{ width: `${holdProgress}%` }}
                            />
                          </div>
                          <div className="font-calps text-[10px] uppercase tracking-[0.08em] text-[#D8E2F7]">
                            RELEASE TO CANCEL
                          </div>
                        </div>
                      ) : (
                        <>
                          <span
                            className={`font-legend text-2xl font-bold uppercase tracking-[0.06em] ${
                              isBan ? 'text-white/55' : 'text-white'
                            }`}
                          >
                            {mapLabel}
                          </span>

                          {!step && canClickMap && (
                            <span className="mt-3 px-2.5 py-1 bg-[#FFE314] text-[#0B0E14] font-legend text-[11px] font-bold uppercase tracking-[0.06em] opacity-95 group-hover:opacity-100">
                              HOLD 5S TO {holdActionVerb}
                            </span>
                          )}

                          {!step && !canClickMap && room.phase === 'VETO_LIVE' && (
                            <span className="mt-3 px-2.5 py-1 bg-[#030918]/85 border border-[#1E2E52] text-[#9FB0D1] font-calps text-[11px] uppercase tracking-[0.06em]">
                              LOCKED
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    {/* Mode A: Single-Map Default Win / Forfeit Strip */}
                    {mapDefaultWinner && mapDefaultWinTeam ? (
                      <div
                        data-testid={`web-veto-map-default-win-${mapName}`}
                        className="absolute left-0 right-0 bottom-0 z-25 bg-[#FFE314] text-[#0B0E14] flex items-stretch h-[34px]"
                      >
                        <div
                          style={{ backgroundColor: mapDefaultWinBg }}
                          className="w-[34px] h-[34px] shrink-0 flex items-center justify-center p-1"
                        >
                          <TeamLogo
                            team={toTeamLogoInput(mapDefaultWinTeam)}
                            size={22}
                            colorModeOverride={mapDefaultWinTeam.logoColorMode ?? 'ORIGINAL'}
                          />
                        </div>
                        <div className="flex-1 px-2 flex items-center justify-between gap-1.5 min-w-0">
                          <span className="font-legend text-[10px] font-bold uppercase tracking-[0.05em] truncate">
                            {mapDefaultWinLabel}
                          </span>
                          <span className="font-legend text-[10px] font-bold uppercase shrink-0">
                            {mapDefaultWinTeam.shortName} · W
                          </span>
                        </div>
                      </div>
                    ) : (isPick || isDecider) && step?.sidePick === 'KNIFE' ? (
                      <div
                        data-testid={`web-veto-map-side-badge-${mapName}`}
                        data-side-pick="KNIFE"
                        className="absolute right-2 bottom-2 z-20 h-[26px] flex items-center gap-1.5 bg-[#FFE314] text-[#0B0E14] px-2.5"
                      >
                        <Swords className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-legend text-[11px] font-bold uppercase tracking-[0.06em]">
                          KNIFE FOR SIDES
                        </span>
                      </div>
                    ) : (isPick || isDecider) && step?.sidePick ? (
                      <div
                        data-testid={`web-veto-map-side-badge-${mapName}`}
                        data-side-pick={step.sidePick}
                        className="absolute right-2 bottom-2 z-20 h-[26px] flex items-stretch bg-[#030918]"
                      >
                        <div
                          style={{ backgroundColor: sideTeamBg }}
                          className="w-[26px] h-[26px] shrink-0 flex items-center justify-center p-0.5"
                        >
                          {sideTeam && (
                            <TeamLogo
                              team={toTeamLogoInput(sideTeam)}
                              size={18}
                              colorModeOverride={sideTeam.logoColorMode ?? 'ORIGINAL'}
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-1 px-2">
                          <img
                            src={
                              step.sidePick === 'CT'
                                ? '/icons/ct_logo.svg'
                                : '/icons/t_logo.svg'
                            }
                            alt={step.sidePick}
                            className="h-3.5 w-3.5 object-contain"
                          />
                          <span
                            className={`font-legend text-xs font-bold uppercase ${
                              step.sidePick === 'CT'
                                ? 'text-[#27BFEF]'
                                : 'text-[#EEBB26]'
                            }`}
                          >
                            {step.sidePick}
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </section>

            {/* Completed Series Playable Lineup Summary */}
            {playableMaps.length > 0 && (
              <section
                data-testid="web-veto-series-lineup"
                className="border border-[#162340] bg-[#060F26] p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="font-legend text-sm font-bold uppercase tracking-[0.12em] text-[#FFE314]">
                    SERIES MAP LINEUP ({room.seriesFormat})
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-calps text-[#4ADE80] uppercase">
                    <Radio className="w-3.5 h-3.5" />
                    <span>LIVE SYNCED TO TACAM HUD</span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
                  {playableMaps.map((m, idx) => {
                    const picker =
                      m.action === 'DECIDER'
                        ? null
                        : m.teamSlot === 'teamA' || m.teamId === room.teamA.id
                        ? room.teamA
                        : room.teamB;
                    const sideChooser =
                      m.sidePickSlot === 'teamA' || m.sidePickTeamId === room.teamA.id
                        ? room.teamA
                        : m.sidePickSlot === 'teamB' || m.sidePickTeamId === room.teamB.id
                        ? room.teamB
                        : null;
                    const lineupDefaultWinner = normalizeForfeitWinner(m.defaultWinner);
                    const lineupDefaultTeam =
                      lineupDefaultWinner === 'teamA'
                        ? room.teamA
                        : lineupDefaultWinner === 'teamB'
                        ? room.teamB
                        : null;
                    const lineupDefaultLabel = lineupDefaultWinner
                      ? normalizeMapDefaultWinLabel(m.defaultWinLabel)
                      : null;

                    return (
                      <div
                        key={m.id}
                        className={`border p-3.5 flex flex-col gap-1.5 ${
                          lineupDefaultWinner
                            ? 'border-[#FFE314] bg-[#060F26]'
                            : 'border-[#1E2E52] bg-[#030918]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-legend font-bold uppercase tracking-[0.08em] tabular-nums">
                          <span className="text-[#FFE314]">
                            MAP {idx + 1}{' '}
                            {lineupDefaultWinner
                              ? '· W / FF'
                              : m.status === 'LIVE'
                              ? '· LIVE QUEUED'
                              : ''}
                          </span>
                          <span className="text-[#8496BA]">{m.action}</span>
                        </div>
                        <div className="font-legend text-lg font-bold uppercase text-white">
                          {formatMapLabel(m.mapName)}
                        </div>
                        <div className="text-xs font-calps text-[#9FB0D1]">
                          {picker ? `Picked by ${picker.shortName}` : 'Decider Map'}
                        </div>
                        <div className="text-xs font-calps text-[#D8E2F7]">
                          {lineupDefaultWinner && lineupDefaultTeam ? (
                            <span className="inline-flex items-center gap-1.5 bg-[#FFE314] text-[#0B0E14] font-legend text-[10px] font-bold uppercase px-2 py-0.5">
                              <span>{lineupDefaultTeam.shortName}</span>{' '}
                              <span>·</span>{' '}
                              <span>{lineupDefaultLabel}</span>
                            </span>
                          ) : m.sidePick === 'KNIFE' ? (
                            <span className="inline-flex items-center gap-1.5 bg-[#FFE314] text-[#0B0E14] font-legend text-[10px] font-bold uppercase px-2 py-0.5">
                              <Swords className="w-3 h-3" />
                              <span>KNIFE FOR SIDES</span>
                            </span>
                          ) : m.sidePick && sideChooser ? (
                            <span className="inline-flex flex-wrap items-center gap-x-1">
                              <span>{sideChooser.shortName} starts</span>{' '}
                              <strong
                                className={
                                  m.sidePick === 'CT'
                                    ? 'text-[#27BFEF]'
                                    : 'text-[#EEBB26]'
                                }
                              >
                                {m.sidePick}
                              </strong>
                            </span>
                          ) : (
                            <span className="text-[#8496BA]">Choosing starting side...</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {/* ====================================================================
          STARTING SIDE MODAL (`CHOOSE STARTING SIDE: [ CT ] | [ T ]`)
         ==================================================================== */}
      {!isForfeitActive && room.phase === 'VETO_LIVE' && pendingSidePick && sidePickerTeam && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="web-veto-side-modal"
          className="fixed inset-0 z-50 bg-[#030918]/88 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl border-2 border-[#FFE314] bg-[#060F26] overflow-hidden">
            {/* Map banner header */}
            <div className="relative h-36 w-full overflow-hidden border-b border-[#1E2E52] bg-[#030918]">
              {resolveMapScreenshot(pendingSidePick.mapName, effectiveGameVersion) && (
                <img
                  src={resolveMapScreenshot(pendingSidePick.mapName, effectiveGameVersion)}
                  alt={formatMapLabel(pendingSidePick.mapName)}
                  className="h-full w-full object-cover opacity-55"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#060F26] via-[#060F26]/55 to-transparent" />
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                <span className="font-legend text-xs font-bold uppercase tracking-[0.16em] text-[#FFE314]">
                  {pendingSidePick.action === 'DECIDER'
                    ? 'DECIDER MAP REVEALED'
                    : 'MAP PICKED'}
                </span>
                <h2 className="font-legend text-3xl sm:text-4xl font-bold uppercase tracking-[0.06em] text-white mt-1">
                  {formatMapLabel(pendingSidePick.mapName)}
                </h2>
              </div>
            </div>

            <div className="p-6 sm:p-8 text-center space-y-6">
              <div className="flex items-center justify-center gap-3">
                <div
                  style={{
                    backgroundColor: resolveTeamLogoBgColor(
                      sidePickerTeam,
                      pendingSidePick.sidePickerSlot === 'B' ? '#BF8008' : '#0086F8',
                    ),
                  }}
                  className="h-11 w-11 flex items-center justify-center p-1.5"
                >
                  <TeamLogo
                    team={toTeamLogoInput(sidePickerTeam)}
                    size={30}
                    colorModeOverride={sidePickerTeam.logoColorMode ?? 'ORIGINAL'}
                  />
                </div>
                <div className="text-left">
                  <div className="font-legend text-xs uppercase tracking-[0.12em] text-[#9FB0D1]">
                    STARTING SIDE PICK
                  </div>
                  <div className="font-legend text-xl font-bold uppercase text-white">
                    {sidePickerTeam.name}
                  </div>
                </div>
              </div>

              {canPickSideNow ? (
                <div className="space-y-4">
                  <div className="font-legend text-sm font-bold uppercase tracking-[0.12em] text-[#FFE314]">
                    {pendingSidePick.action === 'DECIDER'
                      ? 'CHOOSE STARTING SIDE OR KNIFE FOR SIDES'
                      : 'CHOOSE STARTING SIDE'}
                  </div>
                  <div
                    className={`grid gap-4 ${
                      pendingSidePick.action === 'DECIDER'
                        ? 'grid-cols-1 sm:grid-cols-3'
                        : 'grid-cols-2'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid="web-veto-choose-ct-btn"
                      disabled={isSubmitting}
                      onClick={() => void sendAction({ type: 'SELECT_SIDE', side: 'CT' })}
                      className="py-5 px-4 bg-[#005DA8] hover:bg-[#0074D4] border-2 border-[#27BFEF] text-white flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <img
                        src="/icons/ct_logo.svg"
                        alt="Counter-Terrorists"
                        className="h-10 w-10 object-contain"
                      />
                      <span className="font-legend text-2xl font-bold uppercase tracking-[0.08em]">
                        CT
                      </span>
                      <span className="font-calps text-[11px] uppercase tracking-[0.08em] text-[#BAE6FD]">
                        COUNTER-TERRORIST
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid="web-veto-choose-t-btn"
                      disabled={isSubmitting}
                      onClick={() => void sendAction({ type: 'SELECT_SIDE', side: 'T' })}
                      className="py-5 px-4 bg-[#8E6208] hover:bg-[#B07A0B] border-2 border-[#FFE314] text-white flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <img
                        src="/icons/t_logo.svg"
                        alt="Terrorists"
                        className="h-10 w-10 object-contain"
                      />
                      <span className="font-legend text-2xl font-bold uppercase tracking-[0.08em]">
                        T
                      </span>
                      <span className="font-calps text-[11px] uppercase tracking-[0.08em] text-[#FEF08A]">
                        TERRORIST
                      </span>
                    </button>

                    {pendingSidePick.action === 'DECIDER' && (
                      <button
                        type="button"
                        data-testid="web-veto-choose-knife-btn"
                        disabled={isSubmitting}
                        onClick={() =>
                          void sendAction({ type: 'SELECT_SIDE', side: 'KNIFE' })
                        }
                        className="py-5 px-4 bg-[#0A1734] hover:bg-[#132652] border-2 border-[#FFE314] text-white flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Swords className="h-10 w-10 text-[#FFE314]" />
                        <span className="font-legend text-2xl font-bold uppercase tracking-[0.08em] text-[#FFE314]">
                          KNIFE
                        </span>
                        <span className="font-calps text-[11px] uppercase tracking-[0.08em] text-[#D8E2F7]">
                          KNIFE FOR SIDES
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  data-testid="web-veto-waiting-side"
                  className="border border-[#1E2E52] bg-[#030918] py-4 px-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm font-legend uppercase tracking-[0.08em] text-[#D8E2F7]"
                >
                  <Shield className="w-4 h-4 text-[#FFE314] shrink-0" />
                  <span>WAITING FOR</span>{' '}
                  <span className="text-[#FFE314]">{sidePickerTeam.name}</span>{' '}
                  <span>
                    {pendingSidePick.action === 'DECIDER'
                      ? 'TO CHOOSE STARTING SIDE OR KNIFE...'
                      : 'TO CHOOSE CT OR T...'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
