import React, { useMemo, useState } from 'react';
import { Check, Copy, Radio, UserCheck, UserPlus, Users } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { LivePlayerState, PlayerMetadata } from '../../types/stagex';
import {
  buildPlayerFromGsiTelemetry,
  computeGsiConnectionStatus,
  detectZeroIndexedObserverSlots,
  formatGsiStatusLabel,
  formatObserverHotkey,
  normalizeObserverSlot,
  resolveCanonicalObserverSlot,
  resolveDefaultTeamForLivePlayer,
} from '../../utils/stagexLogic';
import {
  buildPlayerLookupIndex,
  normalizeAdditionalSteamId64s,
  resolveRegisteredPlayerForLive,
} from '../../utils/playerMatcher';

export function LiveGsiPlayerScanner() {
  const {
    live,
    players,
    latestGsiPlayerStats,
    teams,
    matchConfig,
    gsiLastPacketMs,
    socketStatus,
    upsertPlayer,
    upsertPlayersBatch,
  } = useStageX();
  const { ui, tr } = useUiTranslation();

  const [teamOverrides, setTeamOverrides] = useState<Record<string, string>>({});
  const [copiedSteamId, setCopiedSteamId] = useState<string | null>(null);

  const playerLookupIndex = useMemo(() => buildPlayerLookupIndex(players), [players]);
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const { sortedLivePlayers, canonicalSlotBySteamId } = useMemo(() => {
    const isZeroIndexed = detectZeroIndexedObserverSlots(
      live.players.map((p) => ({
        teamSide: p.teamSide,
        rawSlot: typeof p.rawObserverSlot === 'number' ? p.rawObserverSlot : p.observerSlot,
      })),
      live.gameSource,
    );
    const slotMap = new Map<string, number>();
    for (const p of live.players) {
      const slot =
        isZeroIndexed && typeof p.rawObserverSlot === 'number'
          ? resolveCanonicalObserverSlot(p.rawObserverSlot, true, p.observerSlot)
          : normalizeObserverSlot(p.observerSlot);
      slotMap.set(p.steamId64, slot);
    }
    return {
      sortedLivePlayers: [...live.players].sort(
        (a, b) =>
          (slotMap.get(a.steamId64) ?? normalizeObserverSlot(a.observerSlot)) -
          (slotMap.get(b.steamId64) ?? normalizeObserverSlot(b.observerSlot)),
      ),
      canonicalSlotBySteamId: slotMap,
    };
  }, [live.players, live.gameSource]);

  const resolveMatch = (lp: LivePlayerState) =>
    resolveRegisteredPlayerForLive(
      { steamId64: lp.steamId64, name: lp.name, teamSide: lp.teamSide },
      playerLookupIndex,
      matchConfig,
    );

  const unregisteredPlayers = useMemo(
    () =>
      sortedLivePlayers.filter(
        (p) =>
          !resolveRegisteredPlayerForLive(
            { steamId64: p.steamId64, name: p.name, teamSide: p.teamSide },
            playerLookupIndex,
            matchConfig,
          ),
      ),
    [sortedLivePlayers, playerLookupIndex, matchConfig],
  );

  const gsiHealth = computeGsiConnectionStatus(socketStatus, gsiLastPacketMs);
  const gsiLabel = formatGsiStatusLabel(gsiHealth, live.gameSource);

  const getAssignedTeamId = (livePlayer: LivePlayerState): string => {
    if (Object.prototype.hasOwnProperty.call(teamOverrides, livePlayer.steamId64)) {
      return teamOverrides[livePlayer.steamId64];
    }
    return resolveDefaultTeamForLivePlayer(livePlayer.teamSide, matchConfig, teams);
  };

  const handleCopySteamId = async (steamId64: string) => {
    try {
      await navigator.clipboard?.writeText(steamId64);
    } catch {
      // Ignore clipboard failure in headless/restricted contexts
    }
    setCopiedSteamId(steamId64);
    window.setTimeout(() => {
      setCopiedSteamId((prev) => (prev === steamId64 ? null : prev));
    }, 1500);
  };

  const toTrackedPlayerRecord = (lp: LivePlayerState): PlayerMetadata => {
    const base = buildPlayerFromGsiTelemetry(lp, getAssignedTeamId(lp));
    const tracked = latestGsiPlayerStats[lp.steamId64];
    if (!tracked) return base;
    return {
      ...base,
      signatureWeapon: tracked.signatureWeapon,
      statKills: tracked.statKills,
      statDeaths: tracked.statDeaths,
      statHeadshots: tracked.statHeadshots,
      statDamage: tracked.statDamage,
      statRoundsPlayed: tracked.statRoundsPlayed,
      statWeaponKills: tracked.statWeaponKills,
      statAdr: tracked.statAdr,
      statKd: tracked.statKd,
      statHsPercent: tracked.statHsPercent,
    };
  };

  const handleQuickAddSingle = (livePlayer: LivePlayerState) => {
    upsertPlayer(toTrackedPlayerRecord(livePlayer));
  };

  const handleLinkAltSteamId = (existingPlayer: PlayerMetadata, newSteamId64: string) => {
    const nextAltIds = normalizeAdditionalSteamId64s(
      [...(existingPlayer.additionalSteamId64s ?? []), newSteamId64],
      existingPlayer.steamId64,
    );
    upsertPlayer({
      ...existingPlayer,
      additionalSteamId64s: nextAltIds,
    });
  };

  const handleRegisterAllUnregistered = () => {
    if (unregisteredPlayers.length === 0) return;
    const batch = unregisteredPlayers.map((lp) => toTrackedPlayerRecord(lp));
    upsertPlayersBatch(batch);
  };

  return (
    <section
      data-testid="live-gsi-player-scanner"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Radio
            className={`w-4 h-4 mt-1 shrink-0 ${
              gsiHealth === 'LIVE' ? 'text-emerald-600' : 'text-[#0284C7]'
            }`}
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#0F172A]">
                {ui.match.scannerTitle}
              </h2>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono-tabular font-bold uppercase border ${
                  gsiHealth === 'LIVE'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : gsiHealth === 'IDLE'
                    ? 'bg-sky-50 text-[#0284C7] border-sky-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {gsiLastPacketMs ? gsiLabel : 'DEMO / SEEDED SERVER TELEMETRY'}
              </span>
            </div>
            <p className="text-xs text-[#475569] mt-0.5">{ui.match.scannerSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono-tabular text-xs text-[#475569]">
            {sortedLivePlayers.length} Detected ·{' '}
            <span
              className={
                unregisteredPlayers.length > 0 ? 'text-[#D97706] font-semibold' : 'text-emerald-700 font-semibold'
              }
            >
              {unregisteredPlayers.length} Unregistered
            </span>
          </span>

          <button
            type="button"
            data-testid="gsi-scanner-register-all"
            disabled={unregisteredPlayers.length === 0}
            onClick={handleRegisterAllUnregistered}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold transition-colors shadow-xs"
          >
            <Users className="w-3.5 h-3.5" />
            <span>{ui.match.scannerImportAll}</span>
          </button>
        </div>
      </div>

      {sortedLivePlayers.length === 0 ? (
        <div className="py-8 px-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-center text-xs text-[#475569]">
          {ui.match.scannerEmpty}
        </div>
      ) : (
        <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
          {sortedLivePlayers.map((lp, idx) => {
            const match = resolveMatch(lp);
            const registered = match?.player;
            const matchMethod = match?.method;
            const registeredTeam = registered?.teamId ? teamMap.get(registered.teamId) : undefined;
            const canonicalSlot =
              canonicalSlotBySteamId.get(lp.steamId64) ?? lp.observerSlot;
            const slotLabel = formatObserverHotkey(canonicalSlot, idx, lp.teamSide === 'CT');
            const selectedTeamId = getAssignedTeamId(lp);
            const isCopied = copiedSteamId === lp.steamId64;

            return (
              <div
                key={lp.steamId64}
                data-testid={`gsi-scanner-row-${lp.steamId64}`}
                className={`px-3.5 py-2.5 rounded-lg border flex flex-wrap items-center justify-between gap-3 ${
                  registered
                    ? 'bg-[#F8FAFC] border-slate-200'
                    : 'bg-amber-50/70 border-amber-200'
                }`}
              >
                {/* Left: Slot, Side Badge, Name, SteamID64 + Copy */}
                <div className="flex flex-wrap items-center gap-3 min-w-0">
                  <span
                    title={`Observer Slot ${slotLabel}`}
                    className="w-6 h-6 rounded bg-white border border-slate-300 font-mono-tabular text-xs font-bold text-slate-700 flex items-center justify-center shrink-0 tabular-nums"
                  >
                    {slotLabel}
                  </span>

                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono-tabular font-bold uppercase border shrink-0 ${
                      lp.teamSide === 'CT'
                        ? 'bg-sky-50 text-[#0284C7] border-sky-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {lp.teamSide}
                  </span>

                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#0F172A] truncate">{lp.name}</div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="font-mono-tabular text-[11px] text-[#475569] tabular-nums">
                        {lp.steamId64}
                      </span>
                      <button
                        type="button"
                        aria-label={`Copy SteamID64 for ${lp.name}`}
                        onClick={() => handleCopySteamId(lp.steamId64)}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[10px] font-mono-tabular text-slate-700 transition-colors"
                      >
                        {isCopied ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-700 font-semibold">{ui.common.copied}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>{ui.common.copy}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Right: Registration Status / Quick-Add Controls */}
                {registered ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="text-xs text-slate-700 font-mono-tabular">
                      {registered.alias}
                      {registeredTeam ? ` · ${registeredTeam.shortName}` : ` · ${tr('No Team', '无战队')}`}
                    </span>
                    {matchMethod === 'NAME_MATCH' && /^\d{17}$/.test(lp.steamId64) && (
                      <button
                        type="button"
                        data-testid={`gsi-scanner-link-alt-${lp.steamId64}`}
                        onClick={() => handleLinkAltSteamId(registered, lp.steamId64)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[11px] font-semibold text-[#0284C7] transition-colors cursor-pointer"
                      >
                        <UserPlus className="w-3 h-3" />
                        <span>{ui.match.scannerSaveAltId}</span>
                      </button>
                    )}
                    <span
                      data-testid={`gsi-scanner-status-${lp.steamId64}`}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-mono-tabular font-bold uppercase ${
                        matchMethod === 'NAME_MATCH'
                          ? 'bg-sky-50 border-sky-200 text-[#0284C7]'
                          : matchMethod === 'ALT_ID'
                          ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      }`}
                    >
                      <UserCheck className="w-3 h-3" />
                      <span>
                        {matchMethod === 'NAME_MATCH'
                          ? ui.match.scannerNameMatch
                          : matchMethod === 'ALT_ID'
                          ? ui.match.scannerAltIdMatch
                          : ui.match.scannerInDb}
                      </span>
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      data-testid={`gsi-scanner-status-${lp.steamId64}`}
                      className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-mono-tabular font-bold text-amber-800 uppercase"
                    >
                      UNREGISTERED
                    </span>

                    <select
                      aria-label={`Assign team for ${lp.name}`}
                      data-testid={`gsi-scanner-team-${lp.steamId64}`}
                      value={selectedTeamId}
                      onChange={(e) =>
                        setTeamOverrides((prev) => ({ ...prev, [lp.steamId64]: e.target.value }))
                      }
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    >
                      <option value="">{tr('No Team', '无战队')}</option>
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.shortName} · {t.name}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      data-testid={`gsi-scanner-add-${lp.steamId64}`}
                      onClick={() => handleQuickAddSingle(lp)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors shadow-xs"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>+ {ui.match.scannerRegisterBtn}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
