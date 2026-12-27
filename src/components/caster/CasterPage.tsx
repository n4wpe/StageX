import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Layers, Map as MapIcon, Maximize2, Minimize2, Radio, Shield } from 'lucide-react';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { useStageX } from '../../context/StageXContext';
import type { TeamSide, WorldVec3 } from '../../types/stagex';
import { MAP_DISPLAY_NAMES } from '../../utils/defaultData';
import { buildDemoHudRoster } from '../../utils/demoHudPlayers';
import type { NormalizedPlayer } from '../../utils/gsiDataHandler';
import {
  buildHudFontCssVars,
  hasCustomHudFonts,
  hasCustomHudFontScales,
  resolveHudFonts,
} from '../../utils/hudFonts';
import {
  resolveHudTheme,
  resolveThemedSideVerticalGradient,
} from '../../utils/hudTheme';
import {
  hasLowerRadarLevel,
  MAP_RADAR_CALIBRATIONS,
  normalizeRadarMapName,
  resolveEntityRadarLevel,
} from '../../utils/radarCalibration';
import {
  resolvePlayerUtilityLoadout,
  resolveSidebarWeaponSlots,
} from '../../utils/sidebarWeapons';
import { formatMoneyUsd } from '../../utils/stagexLogic';
import {
  computeDualTeamTimeoutEconomy,
  type TeamTimeoutEconomySummary,
} from '../../utils/tacticalTimeoutLogic';
import { BroadcastMinimap } from '../hud/BroadcastMinimap';
import { UploadedWeaponIcon } from '../shared/UploadedWeaponIcon';

const CASTER_MAP_OPTIONS: ReadonlyArray<{ value: string; label: string; dualLevel?: boolean }> = [
  { value: 'AUTO', label: 'Live Map (Auto)' },
  { value: 'de_nuke', label: 'Nuke · 2 Levels', dualLevel: true },
  { value: 'de_vertigo', label: 'Vertigo · 2 Levels', dualLevel: true },
  { value: 'de_train', label: 'Train' },
  { value: 'de_mirage', label: 'Mirage' },
  { value: 'de_inferno', label: 'Inferno' },
  { value: 'de_dust2', label: 'Dust 2' },
  { value: 'de_ancient', label: 'Ancient' },
  { value: 'de_anubis', label: 'Anubis' },
  { value: 'de_overpass', label: 'Overpass' },
  { value: 'de_cache', label: 'Cache' },
];

type DualDeckViewMode = 'dual' | 'upper' | 'lower';

interface PreviewMapPositions {
  teamA: Array<{ pos: WorldVec3; fwd: WorldVec3 }>;
  teamB: Array<{ pos: WorldVec3; fwd: WorldVec3 }>;
  c4: WorldVec3;
}

const PREVIEW_POSITIONS_BY_MAP: Record<string, PreviewMapPositions> = {
  de_nuke: {
    teamA: [
      { pos: { x: 420, y: -560, z: -380 }, fwd: { x: -0.7, y: 0.7, z: 0 } },
      { pos: { x: 1050, y: -1150, z: -410 }, fwd: { x: -0.9, y: 0.4, z: 0 } },
      { pos: { x: 640, y: -920, z: -760 }, fwd: { x: -0.6, y: 0.8, z: 0 } },
      { pos: { x: 260, y: -620, z: -760 }, fwd: { x: 0.8, y: -0.6, z: 0 } },
      { pos: { x: -120, y: -880, z: -410 }, fwd: { x: 0.9, y: 0.4, z: 0 } },
    ],
    teamB: [
      { pos: { x: 180, y: -1280, z: -410 }, fwd: { x: 0.6, y: 0.8, z: 0 } },
      { pos: { x: 460, y: -220, z: -410 }, fwd: { x: 0.2, y: -0.98, z: 0 } },
      { pos: { x: 320, y: -1020, z: -760 }, fwd: { x: 0.9, y: 0.3, z: 0 } },
      { pos: { x: 960, y: -380, z: -720 }, fwd: { x: -0.7, y: -0.7, z: 0 } },
      { pos: { x: -340, y: -1080, z: -410 }, fwd: { x: 0.8, y: 0.6, z: 0 } },
    ],
    c4: { x: 615, y: -915, z: -760 },
  },
  de_vertigo: {
    teamA: [
      { pos: { x: -560, y: -620, z: 11780 }, fwd: { x: -0.5, y: -0.85, z: 0 } },
      { pos: { x: -1950, y: 640, z: 11780 }, fwd: { x: 0.3, y: -0.95, z: 0 } },
      { pos: { x: -1120, y: 120, z: 11520 }, fwd: { x: -0.8, y: -0.6, z: 0 } },
      { pos: { x: -480, y: -1120, z: 11520 }, fwd: { x: 0.1, y: -0.99, z: 0 } },
      { pos: { x: -1380, y: 420, z: 11780 }, fwd: { x: 0, y: -1, z: 0 } },
    ],
    teamB: [
      { pos: { x: -720, y: -1350, z: 11780 }, fwd: { x: 0.4, y: 0.9, z: 0 } },
      { pos: { x: -2220, y: -180, z: 11520 }, fwd: { x: 0.1, y: 0.99, z: 0 } },
      { pos: { x: -1460, y: -680, z: 11520 }, fwd: { x: 0.6, y: 0.8, z: 0 } },
      { pos: { x: -1880, y: 360, z: 11780 }, fwd: { x: -0.3, y: 0.95, z: 0 } },
      { pos: { x: -1100, y: -980, z: 11520 }, fwd: { x: 0.5, y: 0.85, z: 0 } },
    ],
    c4: { x: -390, y: -590, z: 11776 },
  },
  de_train: {
    teamA: [
      { pos: { x: 160, y: 180, z: -90 }, fwd: { x: -0.8, y: 0.6, z: 0 } },
      { pos: { x: 540, y: -420, z: -90 }, fwd: { x: -0.6, y: 0.8, z: 0 } },
      { pos: { x: 240, y: -1120, z: -260 }, fwd: { x: -0.9, y: 0.4, z: 0 } },
      { pos: { x: -240, y: -1240, z: -260 }, fwd: { x: 0.8, y: 0.6, z: 0 } },
      { pos: { x: 780, y: -180, z: -90 }, fwd: { x: -0.9, y: 0.3, z: 0 } },
    ],
    teamB: [
      { pos: { x: -580, y: 520, z: -90 }, fwd: { x: 0.85, y: -0.5, z: 0 } },
      { pos: { x: -180, y: 840, z: -90 }, fwd: { x: 0.4, y: -0.9, z: 0 } },
      { pos: { x: -720, y: -880, z: -260 }, fwd: { x: 0.9, y: -0.4, z: 0 } },
      { pos: { x: -180, y: -960, z: -260 }, fwd: { x: 0.7, y: -0.7, z: 0 } },
      { pos: { x: -940, y: 210, z: -90 }, fwd: { x: 0.9, y: 0.2, z: 0 } },
    ],
    c4: { x: 51, y: -1236, z: -200 },
  },
};

function buildDefaultPreviewPositions(mapName: string): PreviewMapPositions {
  const normalized = normalizeRadarMapName(mapName);
  if (PREVIEW_POSITIONS_BY_MAP[normalized]) {
    return PREVIEW_POSITIONS_BY_MAP[normalized];
  }
  const cal = MAP_RADAR_CALIBRATIONS[normalized] ?? MAP_RADAR_CALIBRATIONS.de_mirage;
  const centerX = cal.pos_x + 512 * cal.scale;
  const centerY = cal.pos_y - 512 * cal.scale;
  const span = 180 * cal.scale;
  return {
    teamA: [
      { pos: { x: centerX + span * 0.5, y: centerY + span * 0.55, z: 0 }, fwd: { x: -0.7, y: -0.7, z: 0 } },
      { pos: { x: centerX + span * 0.15, y: centerY + span * 0.1, z: 0 }, fwd: { x: -0.9, y: -0.4, z: 0 } },
      { pos: { x: centerX - span * 0.45, y: centerY + span * 0.6, z: 0 }, fwd: { x: 0.4, y: -0.9, z: 0 } },
      { pos: { x: centerX + span * 0.65, y: centerY - span * 0.15, z: 0 }, fwd: { x: -0.95, y: 0.2, z: 0 } },
      { pos: { x: centerX, y: centerY + span * 0.4, z: 0 }, fwd: { x: 0, y: -1, z: 0 } },
    ],
    teamB: [
      { pos: { x: centerX - span * 0.55, y: centerY - span * 0.45, z: 0 }, fwd: { x: 0.7, y: 0.7, z: 0 } },
      { pos: { x: centerX - span * 0.1, y: centerY - span * 0.5, z: 0 }, fwd: { x: 0.4, y: 0.9, z: 0 } },
      { pos: { x: centerX + span * 0.4, y: centerY - span * 0.65, z: 0 }, fwd: { x: -0.2, y: 0.98, z: 0 } },
      { pos: { x: centerX - span * 0.65, y: centerY + span * 0.05, z: 0 }, fwd: { x: 0.9, y: 0.4, z: 0 } },
      { pos: { x: centerX - span * 0.25, y: centerY - span * 0.75, z: 0 }, fwd: { x: 0.5, y: 0.85, z: 0 } },
    ],
    c4: { x: centerX + span * 0.45, y: centerY + span * 0.35, z: 0 },
  };
}

interface CasterTeamEconomyHeaderProps {
  teamName: string;
  teamTag: string;
  teamLogoUrl?: string;
  side: TeamSide;
  align: 'left' | 'right';
  aliveCount: number;
  totalCount: number;
  economy: TeamTimeoutEconomySummary;
  ctColor: string;
  tColor: string;
  moneyColor: string;
}

const CasterTeamEconomyHeader: React.FC<CasterTeamEconomyHeaderProps> = ({
  teamName,
  teamTag,
  teamLogoUrl,
  side,
  align,
  aliveCount,
  totalCount,
  economy,
  ctColor,
  tColor,
  moneyColor,
}) => {
  const isLeft = align === 'left';
  const sideColor = side === 'CT' ? ctColor : tColor;
  const displayName = (teamName || teamTag || (isLeft ? 'Team A' : 'Team B')).trim();

  return (
    <section
      data-testid={`caster-economy-header-${align}`}
      className="relative w-full shrink-0 overflow-hidden border border-white/[0.07] bg-[#0B0F17]"
    >
      <div
        aria-hidden="true"
        style={{ backgroundColor: sideColor }}
        className="h-[2px] w-full"
      />

      <div
        className={`flex items-center justify-between gap-2 border-b border-white/[0.06] px-2.5 py-1.5 ${
          isLeft ? 'flex-row' : 'flex-row-reverse'
        }`}
      >
        <div
          className={`flex min-w-0 items-center gap-1.5 ${
            isLeft ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          {teamLogoUrl && (
            <img
              src={teamLogoUrl}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="h-4 w-4 shrink-0 object-contain"
              draggable={false}
            />
          )}
          <span className="truncate font-calps text-[13px] font-bold tracking-[0.03em] text-white">
            {displayName}
          </span>
          <span
            style={{ color: sideColor }}
            className="shrink-0 font-legend text-[11px] font-semibold"
          >
            {side}
          </span>
        </div>

        <span
          data-testid={`caster-alive-count-${align}`}
          className="shrink-0 font-legend text-[11px] font-medium tabular-nums text-white/60"
        >
          {aliveCount}/{totalCount}
        </span>
      </div>

      <div className="grid grid-cols-2 divide-x divide-white/[0.06]">
        <div className={`px-2.5 py-1.5 ${isLeft ? 'text-left' : 'text-right'}`}>
          <div className="text-[10px] font-medium text-white/45">Team Bank</div>
          <div
            data-testid={`caster-team-money-${align}`}
            style={{ color: moneyColor }}
            className="mt-0.5 font-legend text-[16px] font-normal leading-none tabular-nums"
          >
            {formatMoneyUsd(economy.teamBank)}
          </div>
          <div className="mt-1 font-legend text-[10px] leading-none tabular-nums text-white/45">
            Eqp {formatMoneyUsd(economy.equipmentValue)}
          </div>
        </div>

        <div className={`px-2.5 py-1.5 ${isLeft ? 'text-left' : 'text-right'}`}>
          <div className="text-[10px] font-medium text-white/45">Loss Bonus</div>
          <div
            data-testid={`caster-loss-bonus-${align}`}
            className="mt-0.5 font-legend text-[16px] font-normal leading-none tabular-nums text-white"
          >
            {formatMoneyUsd(economy.lossBonus)}
          </div>
          <div
            data-testid={`caster-loss-bonus-tier-${align}`}
            data-tier={economy.lossBonusTier}
            className={`mt-1.5 flex items-center gap-[2px] ${
              isLeft ? 'justify-start' : 'justify-end'
            }`}
            aria-label={`Loss bonus tier ${economy.lossBonusTier} of 5`}
          >
            {[1, 2, 3, 4, 5].map((tierIdx) => {
              const filled = tierIdx <= economy.lossBonusTier;
              return (
                <span
                  key={tierIdx}
                  style={{
                    backgroundColor: filled ? sideColor : 'rgba(255, 255, 255, 0.14)',
                  }}
                  className="h-[4px] w-[12px] transition-colors duration-200"
                />
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};

type ResolvedHudTheme = ReturnType<typeof resolveHudTheme>;

interface CompactCasterPlayerRowProps {
  player: NormalizedPlayer;
  side: TeamSide;
  align: 'left' | 'right';
  hudTheme: ResolvedHudTheme;
  onFocus: () => void;
}

const CompactCasterPlayerRow: React.FC<CompactCasterPlayerRowProps> = ({
  player,
  side,
  align,
  hudTheme,
  onFocus,
}) => {
  const isLeft = align === 'left';
  const isCt = side === 'CT';
  const sideColor = isCt ? hudTheme.ctTopColor : hudTheme.tTopColor;
  const hpGradient = resolveThemedSideVerticalGradient(side, hudTheme);
  const hpPercent = player.isAlive ? Math.max(0, Math.min(100, player.hp)) : 0;

  const weaponDisplay = resolveSidebarWeaponSlots(player.weapons, player.activeWeapon);
  const utilityLoadout = resolvePlayerUtilityLoadout(player.utility, player.weapons);
  const hasObjective = player.isAlive && (isCt ? player.hasDefuseKit : player.hasBomb);

  const carriedUtilities: Array<{
    key: string;
    weaponKey: 'incgrenade' | 'molotov' | 'smoke' | 'flash' | 'he' | 'decoy';
  }> = [];
  if (utilityLoadout.incgrenadeCount > 0) {
    carriedUtilities.push({ key: 'inc', weaponKey: 'incgrenade' });
  }
  if (utilityLoadout.molotovCount > 0) {
    carriedUtilities.push({ key: 'mol', weaponKey: 'molotov' });
  }
  if (utilityLoadout.smokeCount > 0) {
    carriedUtilities.push({ key: 'smk', weaponKey: 'smoke' });
  }
  if (utilityLoadout.flashCount >= 1) {
    carriedUtilities.push({ key: 'fl1', weaponKey: 'flash' });
  }
  if (utilityLoadout.flashCount >= 2) {
    carriedUtilities.push({ key: 'fl2', weaponKey: 'flash' });
  }
  if (utilityLoadout.heCount > 0) {
    carriedUtilities.push({ key: 'he', weaponKey: 'he' });
  }
  if (utilityLoadout.decoyCount > 0) {
    carriedUtilities.push({ key: 'dec', weaponKey: 'decoy' });
  }

  return (
    <button
      type="button"
      onClick={onFocus}
      data-testid={`caster-player-row-${player.steamId64}`}
      data-alive={String(player.isAlive)}
      data-focused={String(player.isSpectated)}
      style={{
        borderColor: player.isSpectated ? sideColor : 'rgba(255, 255, 255, 0.07)',
      }}
      className={`group relative flex w-full flex-col overflow-hidden border bg-[#0B0F17] text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-white cursor-pointer ${
        player.isAlive ? 'opacity-100 hover:bg-[#101624]' : 'opacity-45 hover:opacity-65'
      }`}
    >
      {/* Top Strip: Draining HP Bar + Hotkey + Alias + HP */}
      <div className="relative flex h-[26px] w-full items-center overflow-hidden bg-[#121826]">
        {player.isAlive && (
          <div
            aria-hidden="true"
            style={{
              width: `${hpPercent}%`,
              background: hpGradient,
              ...(isLeft ? { left: 0 } : { right: 0 }),
            }}
            className="pointer-events-none absolute top-0 bottom-0 opacity-85 transition-[width] duration-150 ease-out"
          />
        )}

        <div
          className={`relative z-10 flex w-full items-center justify-between gap-1.5 px-2 ${
            isLeft ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          <div
            className={`flex min-w-0 items-center gap-1.5 ${
              isLeft ? 'flex-row' : 'flex-row-reverse'
            }`}
          >
            {player.hotkeyLabel && (
              <span className="shrink-0 font-mono text-[10px] font-semibold tabular-nums text-white/75">
                {player.hotkeyLabel}
              </span>
            )}
            <span className="truncate font-calps text-[13px] font-bold leading-none text-white">
              {player.alias}
            </span>
          </div>

          <span className="shrink-0 font-legend text-[14px] font-bold leading-none tabular-nums text-white">
            {player.isAlive ? player.hp : '×'}
          </span>
        </div>
      </div>

      {/* Bottom Strip: Weapon + Utility + K/D + Money */}
      <div
        className={`flex h-[28px] w-full items-center justify-between gap-1.5 px-2 ${
          isLeft ? 'flex-row' : 'flex-row-reverse'
        }`}
      >
        <div
          className={`flex min-w-0 items-center gap-1.5 ${
            isLeft ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-white/75">
            {player.kills}/{player.deaths}
          </span>
          <span
            style={{ color: hudTheme.moneyColor }}
            className="shrink-0 font-mono text-[11px] font-medium tabular-nums"
          >
            {formatMoneyUsd(player.money)}
          </span>
          {player.isAlive && player.armor > 0 && (
            <Shield
              aria-label={player.helmet ? 'Kevlar and Helmet' : 'Kevlar'}
              className={`h-3 w-3 shrink-0 ${
                player.helmet ? 'text-white/85 fill-white/25' : 'text-white/50'
              }`}
            />
          )}
          {hasObjective && (
            <UploadedWeaponIcon
              weaponKey={isCt ? 'defusekit' : 'c4'}
              isActive
              tintColor={isCt ? '#7DD3FC' : '#FBBF24'}
              className="h-3.5 w-3.5 shrink-0"
            />
          )}
        </div>

        {player.isAlive ? (
          <div
            className={`flex shrink-0 items-center gap-1.5 ${
              isLeft ? 'flex-row' : 'flex-row-reverse'
            }`}
          >
            {carriedUtilities.length > 0 && (
              <div className="flex items-center gap-0.5">
                {carriedUtilities.slice(0, 4).map((u) => (
                  <UploadedWeaponIcon
                    key={u.key}
                    weaponKey={u.weaponKey}
                    isActive
                    style={{
                      height: '13px',
                      width: 'auto',
                      maxWidth: '12px',
                      objectFit: 'contain',
                      display: 'block',
                    }}
                  />
                ))}
              </div>
            )}
            {weaponDisplay.row1Weapon && (
              <div className="flex h-[18px] w-[54px] shrink-0 items-center justify-end overflow-hidden">
                <UploadedWeaponIcon
                  weaponKey={weaponDisplay.row1Weapon}
                  isActive={weaponDisplay.row1Active}
                  flipHorizontal={!isLeft}
                  style={{
                    maxWidth: '54px',
                    maxHeight: '16px',
                    width: 'auto',
                    height: 'auto',
                    objectFit: 'contain',
                    display: 'block',
                  }}
                />
              </div>
            )}
          </div>
        ) : (
          <span className="font-mono text-[10px] tabular-nums text-white/35">
            {player.adr > 0 ? `${Math.round(player.adr)} ADR` : 'ELIM'}
          </span>
        )}
      </div>
    </button>
  );
};

interface DeckCountSummary {
  ctAlive: number;
  tAlive: number;
}

function countPlayersOnDeck(
  players: NormalizedPlayer[],
  mapName: string,
  deck: 'upper' | 'lower',
): DeckCountSummary {
  const cal =
    MAP_RADAR_CALIBRATIONS[normalizeRadarMapName(mapName)] ?? MAP_RADAR_CALIBRATIONS.de_mirage;
  let ctAlive = 0;
  let tAlive = 0;
  for (const p of players) {
    if (!p.isAlive || !p.position) continue;
    if (resolveEntityRadarLevel(p.position.z, cal) !== deck) continue;
    if (p.teamSide === 'CT') ctAlive += 1;
    else tAlive += 1;
  }
  return { ctAlive, tAlive };
}

function formatClockMmSs(totalSec: number): string {
  const clamped = Number.isFinite(totalSec) ? Math.max(0, Math.ceil(totalSec)) : 0;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const CasterPage: React.FC = () => {
  const {
    live,
    matchConfig,
    players: configuredPlayers,
    normalizedHud,
    branding,
    setFocusedPlayer,
    sharedPreferences,
  } = useStageX();
  const spectatorSwitchingEnabled = sharedPreferences.spectatorSwitchingEnabled ?? false;

  const { specPlayer, bridgeStatus, testNetconConnection } = useSmartObserver();

  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);
  const hudFonts = useMemo(() => resolveHudFonts(branding), [branding]);
  const hudFontVars = useMemo(() => buildHudFontCssVars(hudFonts), [hudFonts]);
  const customFontsActive = hasCustomHudFonts(hudFonts);
  const fontScalesActive = hasCustomHudFontScales(hudFonts);

  const [mapSelection, setMapSelection] = useState<string>('AUTO');
  const [dualDeckMode, setDualDeckMode] = useState<DualDeckViewMode>('dual');
  const [radarFocusMode, setRadarFocusMode] = useState<boolean>(false);
  const [previewRosterEnabled, setPreviewRosterEnabled] = useState<boolean>(true);
  const [focusedPreviewSteamId, setFocusedPreviewSteamId] = useState<string | null>(null);
  const [casterSwitchFeedback, setCasterSwitchFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [isTestingCasterNetcon, setIsTestingCasterNetcon] = useState(false);
  const feedbackTimerRef = useRef<number | null>(null);
  const radarAreaRef = useRef<HTMLDivElement | null>(null);
  const [radarAreaDims, setRadarAreaDims] = useState<{ w: number; h: number }>({
    w: 1120,
    h: 860,
  });

  const showCasterFeedback = useCallback((ok: boolean, text: string) => {
    setCasterSwitchFeedback({ ok, text });
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setCasterSwitchFeedback(null);
      feedbackTimerRef.current = null;
    }, ok ? 3000 : 5500);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const el = radarAreaRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setRadarAreaDims({ w: rect.width, h: rect.height });
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [radarFocusMode]);

  const hasLivePlayers = normalizedHud.players1To10.length > 0;
  const usingPreviewRoster = !hasLivePlayers && previewRosterEnabled;

  const liveMapName = live.map.name || matchConfig.currentMapName || 'de_nuke';
  const effectiveMapName =
    mapSelection === 'AUTO'
      ? normalizeRadarMapName(liveMapName)
      : normalizeRadarMapName(mapSelection);

  const isDualLevel = hasLowerRadarLevel(effectiveMapName);
  const effectiveDeckMode: DualDeckViewMode = isDualLevel ? dualDeckMode : 'dual';
  const showSplitDualDecks = isDualLevel && effectiveDeckMode === 'dual';

  const mapDisplayName =
    MAP_DISPLAY_NAMES[effectiveMapName] ??
    effectiveMapName.replace(/^de_/, '').toUpperCase();

  const previewData = useMemo(() => {
    if (!usingPreviewRoster) return null;
    const roster = buildDemoHudRoster({
      teamASide: normalizedHud.teamA.side,
      teamBSide: normalizedHud.teamB.side,
      teamAId: normalizedHud.teamA.meta.id || matchConfig.teamAId,
      teamBId: normalizedHud.teamB.meta.id || matchConfig.teamBId,
      configuredPlayers,
      focusedDemoSteamId: focusedPreviewSteamId,
      mapName: effectiveMapName,
    });

    const positions = buildDefaultPreviewPositions(effectiveMapName);
    const teamAPlayers = roster.teamAPlayers.map((p, idx) => {
      const preset = positions.teamA[idx];
      const noArmorDemo = idx === 3 && p.isAlive;
      return {
        ...p,
        ...(noArmorDemo ? { armor: 0, helmet: false } : {}),
        position: preset ? { ...preset.pos } : p.position,
        forward: preset ? { ...preset.fwd } : p.forward,
      };
    });
    const teamBPlayers = roster.teamBPlayers.map((p, idx) => {
      const preset = positions.teamB[idx];
      const noArmorDemo = idx === 3 && p.isAlive;
      return {
        ...p,
        ...(noArmorDemo ? { armor: 0, helmet: false } : {}),
        position: preset ? { ...preset.pos } : p.position,
        forward: preset ? { ...preset.fwd } : p.forward,
      };
    });
    return {
      teamAPlayers,
      teamBPlayers,
      allPlayers: [...teamAPlayers, ...teamBPlayers],
      c4: { state: 'carried', position: positions.c4 },
    };
  }, [
    usingPreviewRoster,
    normalizedHud.teamA.side,
    normalizedHud.teamB.side,
    normalizedHud.teamA.meta.id,
    normalizedHud.teamB.meta.id,
    matchConfig.teamAId,
    matchConfig.teamBId,
    configuredPlayers,
    focusedPreviewSteamId,
    effectiveMapName,
  ]);

  const teamAPlayers = previewData ? previewData.teamAPlayers : normalizedHud.teamA.players;
  const teamBPlayers = previewData ? previewData.teamBPlayers : normalizedHud.teamB.players;
  const allDisplayPlayers = previewData ? previewData.allPlayers : normalizedHud.players1To10;

  const handleCasterSelectPlayer = useCallback(
    async (player: NormalizedPlayer) => {
      if (!spectatorSwitchingEnabled) {
        return;
      }
      if (usingPreviewRoster) {
        setFocusedPreviewSteamId(player.steamId64);
        showCasterFeedback(
          false,
          `Preview roster (${player.alias}) — connect a live CS2/CS:GO GSI feed to switch in-game camera.`,
        );
        return;
      }
      setFocusedPlayer(player.steamId64);
      const res = await specPlayer(player.canonicalSlot, player.alias, player.steamId64);
      if (res.ok) {
        showCasterFeedback(true, `POV -> [${player.hotkeyLabel}] ${player.alias}`);
      } else {
        showCasterFeedback(
          false,
          res.error ? `NetCon: ${res.error}` : `Unable to switch to ${player.alias}`,
        );
      }
    },
    [setFocusedPlayer, showCasterFeedback, specPlayer, spectatorSwitchingEnabled, usingPreviewRoster],
  );

  const handleCasterTestNetcon = useCallback(async () => {
    setIsTestingCasterNetcon(true);
    try {
      const res = await testNetconConnection();
      showCasterFeedback(
        res.ok && res.connected,
        res.detail || (res.ok ? `NetCon :${res.port} Live` : 'NetCon Offline'),
      );
    } finally {
      setIsTestingCasterNetcon(false);
    }
  }, [showCasterFeedback, testNetconConnection]);

  // 1-0 and F1-F10 keyboard hotkeys on Caster Desk to switch active CS2/CS:GO player camera
  useEffect(() => {
    if (!spectatorSwitchingEnabled) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      let canonicalSlot: number | null = null;
      if (/^[0-9]$/.test(event.key)) {
        canonicalSlot = event.key === '0' ? 10 : Number(event.key);
      } else {
        const fMatch = /^F([1-9]|10)$/i.exec(event.key);
        if (fMatch) {
          canonicalSlot = Number(fMatch[1]);
        }
      }
      if (canonicalSlot !== null) {
        const hotkeyChar = canonicalSlot === 10 ? '0' : String(canonicalSlot);
        const matched =
          allDisplayPlayers.find((p) => p.canonicalSlot === canonicalSlot) ??
          allDisplayPlayers.find((p) => p.hotkeyLabel === hotkeyChar);
        if (matched) {
          event.preventDefault();
          void handleCasterSelectPlayer(matched);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allDisplayPlayers, handleCasterSelectPlayer, spectatorSwitchingEnabled]);

  const isCasterBridgeLive =
    bridgeStatus?.transportMode === 'SERVER_RCON'
      ? Boolean(bridgeStatus?.rconConnected)
      : Boolean(bridgeStatus?.netconConnected);

  const teamASide = normalizedHud.teamA.side;
  const teamBSide = normalizedHud.teamB.side;

  const economy = useMemo(
    () =>
      computeDualTeamTimeoutEconomy({
        teamAPlayers,
        teamBPlayers,
        teamASide,
        ctConsecutiveRoundLosses: hasLivePlayers
          ? normalizedHud.map.ctConsecutiveRoundLosses
          : 1,
        tConsecutiveRoundLosses: hasLivePlayers
          ? normalizedHud.map.tConsecutiveRoundLosses
          : 2,
      }),
    [
      teamAPlayers,
      teamBPlayers,
      teamASide,
      hasLivePlayers,
      normalizedHud.map.ctConsecutiveRoundLosses,
      normalizedHud.map.tConsecutiveRoundLosses,
    ],
  );

  const teamAAlive = teamAPlayers.filter((p) => p.isAlive).length;
  const teamBAlive = teamBPlayers.filter((p) => p.isAlive).length;

  const upperDeckCounts = useMemo(
    () => (isDualLevel ? countPlayersOnDeck(allDisplayPlayers, effectiveMapName, 'upper') : null),
    [isDualLevel, allDisplayPlayers, effectiveMapName],
  );
  const lowerDeckCounts = useMemo(
    () => (isDualLevel ? countPlayersOnDeck(allDisplayPlayers, effectiveMapName, 'lower') : null),
    [isDualLevel, allDisplayPlayers, effectiveMapName],
  );

  const isBombPlanted =
    normalizedHud.c4.state === 'planted' || normalizedHud.c4.state === 'defusing';
  const bombRemaining = normalizedHud.c4.bombRemainingSec;
  const clockDisplay = isBombPlanted
    ? typeof bombRemaining === 'number' && Number.isFinite(bombRemaining)
      ? `${Math.max(0, bombRemaining).toFixed(1)}s`
      : 'C4 LIVE'
    : formatClockMmSs(normalizedHud.round.phaseEndsInSec);

  const roundNumber = Math.max(1, normalizedHud.map.round || 1);
  const phaseLabel = isBombPlanted
    ? normalizedHud.c4.state === 'defusing'
      ? 'Defusing'
      : normalizedHud.round.bombSite
        ? `C4 · Site ${normalizedHud.round.bombSite}`
        : 'C4 Planted'
    : normalizedHud.round.phase === 'freezetime'
      ? 'Freezetime'
      : normalizedHud.round.phase === 'over'
        ? 'Round Over'
        : `Round ${roundNumber}`;

  const upperDeckLabel =
    effectiveMapName === 'de_nuke' ? 'Upper · A Site' : 'Upper Deck';
  const lowerDeckLabel =
    effectiveMapName === 'de_nuke' ? 'Lower · B Site' : 'Lower Deck';

  // Pick horizontal vs vertical dual-deck layout dynamically to maximize pixel area for the minimap
  const dualHorizontalW = Math.max(240, Math.floor((radarAreaDims.w - 28) / 2));
  const dualHorizontalH = Math.max(240, Math.floor(radarAreaDims.h - 36));
  const dualVerticalW = Math.max(240, Math.floor(radarAreaDims.w - 16));
  const dualVerticalH = Math.max(240, Math.floor((radarAreaDims.h - 72) / 2));
  const useVerticalDualDecks =
    Math.min(dualVerticalW, dualVerticalH) > Math.min(dualHorizontalW, dualHorizontalH);

  const dualDeckMaxW = useVerticalDualDecks ? dualVerticalW : dualHorizontalW;
  const dualDeckMaxH = useVerticalDualDecks ? dualVerticalH : dualHorizontalH;

  // Maximize single-deck radar to fill the entire hero stage edge-to-edge
  const singleDeckMaxW = Math.max(320, Math.floor(radarAreaDims.w - 12));
  const singleDeckMaxH = Math.max(320, Math.floor(radarAreaDims.h - (isDualLevel ? 38 : 12)));

  const teamASideColor = teamASide === 'CT' ? hudTheme.ctTopColor : hudTheme.tTopColor;
  const teamBSideColor = teamBSide === 'CT' ? hudTheme.ctTopColor : hudTheme.tTopColor;

  return (
    <main
      data-testid="caster-page"
      data-caster-map={effectiveMapName}
      data-caster-dual-level={String(isDualLevel)}
      data-caster-radar-focus={String(radarFocusMode)}
      data-stagex-custom-fonts={customFontsActive ? 'true' : 'false'}
      data-stagex-font-scaled={fontScalesActive ? 'true' : 'false'}
      style={hudFontVars}
      className="flex h-screen w-full flex-col overflow-hidden bg-[#06080D] text-white select-none"
    >
      {/* Slim Broadcast Top Control & Score Bar */}
      <header className="flex h-[48px] shrink-0 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#0A0E16] px-4">
        {/* Left: Map Selector + Dual-Level Deck Switch */}
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-white/80 whitespace-nowrap shrink-0">
            <MapIcon className="h-3.5 w-3.5 text-white/55" />
            <span>Caster Radar</span>
          </div>
          <span aria-hidden="true" className="h-4 w-px bg-white/10" />
          <label htmlFor="caster-map-select" className="sr-only">
            Radar Map View
          </label>
          <select
            id="caster-map-select"
            data-testid="caster-map-select"
            value={mapSelection}
            onChange={(e) => setMapSelection(e.target.value)}
            className="h-7 rounded border border-white/15 bg-[#121824] px-2 text-[12px] font-medium text-white focus:border-white/40 focus:outline-none cursor-pointer"
          >
            {CASTER_MAP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-[#0B0F17] text-white">
                {opt.label}
              </option>
            ))}
          </select>

          {isDualLevel && (
            <div
              data-testid="caster-dual-level-indicator"
              className="flex items-center gap-0.5 rounded border border-white/10 bg-[#121824] p-0.5"
              role="group"
              aria-label="Map level view"
            >
              {(
                [
                  { id: 'dual', label: 'Dual' },
                  { id: 'upper', label: 'Upper' },
                  { id: 'lower', label: 'Lower' },
                ] as const
              ).map((tab) => {
                const active = effectiveDeckMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDualDeckMode(tab.id)}
                    className={`flex h-6 items-center gap-1 rounded-sm px-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-white/15 text-white'
                        : 'text-white/55 hover:text-white'
                    }`}
                  >
                    {tab.id === 'dual' && <Layers className="h-3 w-3" />}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Center: Crisp Live Score & Round Clock */}
        <div
          data-testid="caster-scoreboard-strip"
          className="flex items-center gap-3.5"
        >
          <div className="flex items-center gap-2">
            {normalizedHud.teamA.meta.logoUrl && (
              <img
                src={normalizedHud.teamA.meta.logoUrl}
                alt={normalizedHud.teamA.meta.name}
                referrerPolicy="no-referrer"
                className="h-5 w-5 object-contain"
                draggable={false}
              />
            )}
            <span className="font-calps text-[15px] font-bold tracking-[0.03em] text-white whitespace-nowrap">
              {normalizedHud.teamA.meta.shortName || normalizedHud.teamA.meta.name}
            </span>
            <span
              style={{ color: teamASideColor }}
              className="font-legend text-[24px] font-normal leading-none tabular-nums"
            >
              {normalizedHud.teamA.roundScore}
            </span>
          </div>

          <div className="flex min-w-[120px] flex-col items-center justify-center border-x border-white/[0.08] px-3.5">
            <span
              className={`font-legend text-[18px] font-normal leading-none tabular-nums ${
                isBombPlanted ? 'text-[#FF2A4B]' : 'text-white'
              }`}
            >
              {clockDisplay}
            </span>
            <span className="mt-0.5 text-[10px] font-medium text-white/50 whitespace-nowrap">
              {phaseLabel} · {mapDisplayName}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              style={{ color: teamBSideColor }}
              className="font-legend text-[24px] font-normal leading-none tabular-nums"
            >
              {normalizedHud.teamB.roundScore}
            </span>
            <span className="font-calps text-[15px] font-bold tracking-[0.03em] text-white whitespace-nowrap">
              {normalizedHud.teamB.meta.shortName || normalizedHud.teamB.meta.name}
            </span>
            {normalizedHud.teamB.meta.logoUrl && (
              <img
                src={normalizedHud.teamB.meta.logoUrl}
                alt={normalizedHud.teamB.meta.name}
                referrerPolicy="no-referrer"
                className="h-5 w-5 object-contain"
                draggable={false}
              />
            )}
          </div>
        </div>

        {/* Right: Radar Focus Toggle + Preview Toggle + Quiet Status */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="caster-radar-focus-toggle"
            aria-pressed={radarFocusMode}
            onClick={() => setRadarFocusMode((prev) => !prev)}
            className={`flex h-7 items-center gap-1.5 rounded border px-2.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              radarFocusMode
                ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                : 'border-white/15 bg-white/[0.04] text-white/80 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            {radarFocusMode ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Show Rosters</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Full Radar</span>
              </>
            )}
          </button>

          {!hasLivePlayers && (
            <button
              type="button"
              data-testid="caster-preview-roster-toggle"
              aria-pressed={previewRosterEnabled}
              onClick={() => setPreviewRosterEnabled((prev) => !prev)}
              className={`flex h-7 items-center gap-1.5 rounded border px-2.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                previewRosterEnabled
                  ? 'border-white/25 bg-white/10 text-white'
                  : 'border-white/10 bg-transparent text-white/55 hover:text-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{previewRosterEnabled ? 'Preview Roster' : 'Empty Roster'}</span>
            </button>
          )}

          {casterSwitchFeedback && (
            <span
              data-testid="caster-switch-feedback-indicator"
              className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0 ${
                casterSwitchFeedback.ok
                  ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                  : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
              }`}
            >
              {casterSwitchFeedback.ok ? 'Sent' : 'Error'}
            </span>
          )}

          <button
            type="button"
            data-testid="caster-netcon-status-btn"
            disabled={isTestingCasterNetcon}
            onClick={() => void handleCasterTestNetcon()}
            title="Click to test CS2 NetCon connection. Click any player row, radar dot, or press 1-0 / F1-F10 to switch camera (uses Steam AccountID in CS2, 6v6 safe)."
            className={`flex h-7 items-center gap-1.5 rounded border px-2.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
              isCasterBridgeLive
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-amber-400/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
            }`}
          >
            <Radio className={`h-3.5 w-3.5 ${isTestingCasterNetcon ? 'animate-pulse' : ''}`} />
            <span>
              {isTestingCasterNetcon
                ? 'Testing…'
                : bridgeStatus?.transportMode === 'SERVER_RCON'
                ? isCasterBridgeLive
                  ? 'RCON Live'
                  : 'RCON Offline'
                : isCasterBridgeLive
                ? `NetCon :${bridgeStatus?.netconPort ?? 2121}`
                : 'NetCon Offline'}
            </span>
          </button>

          <span className="text-[11px] font-medium text-white/45 whitespace-nowrap shrink-0">
            {hasLivePlayers ? 'Live' : 'Standby'}
          </span>
        </div>
      </header>

      {casterSwitchFeedback && (
        <div
          data-testid="caster-switch-feedback"
          role="status"
          className={`flex shrink-0 items-center justify-between gap-3 border-b px-4 py-1.5 text-[12px] font-medium ${
            casterSwitchFeedback.ok
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-400/30 bg-rose-500/15 text-rose-100'
          }`}
        >
          <span className="break-words">{casterSwitchFeedback.text}</span>
          <button
            type="button"
            onClick={() => setCasterSwitchFeedback(null)}
            className="shrink-0 text-[10px] font-bold uppercase tracking-wider opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Minimap-First Caster Desk: Compact Subordinate Roster Wings | Dominant Hero Radar Stage */}
      <div className="flex min-h-0 flex-1 items-stretch gap-2.5 overflow-hidden px-3 py-2.5">
        {/* LEFT WING: Compact Team A Economy + 5 Tactical Player Rows */}
        {!radarFocusMode && (
          <aside
            data-testid="caster-left-column"
            className="flex w-[224px] xl:w-[244px] shrink-0 flex-col justify-center gap-2 overflow-y-auto"
          >
            <CasterTeamEconomyHeader
              teamName={normalizedHud.teamA.meta.name}
              teamTag={normalizedHud.teamA.meta.shortName}
              teamLogoUrl={normalizedHud.teamA.meta.logoUrl}
              side={teamASide}
              align="left"
              aliveCount={teamAAlive}
              totalCount={Math.max(5, teamAPlayers.length)}
              economy={economy.teamA}
              ctColor={hudTheme.ctTopColor}
              tColor={hudTheme.tTopColor}
              moneyColor={hudTheme.moneyColor}
            />

            <div
              data-testid="caster-left-player-cards"
              className="flex w-full flex-col gap-1.5"
            >
              {teamAPlayers.map((player) => (
                <CompactCasterPlayerRow
                  key={player.steamId64}
                  player={player}
                  side={teamASide}
                  align="left"
                  hudTheme={hudTheme}
                  onFocus={() => {
                    void handleCasterSelectPlayer(player);
                  }}
                />
              ))}
            </div>
          </aside>
        )}

        {/* HERO STAGE: Dominant Full-Canvas Minimap (Single or Side-by-Side/Stacked Dual Deck) */}
        <section
          ref={radarAreaRef}
          data-testid="caster-minimap-stage"
          style={{
            background:
              'radial-gradient(circle at 50% 48%, rgba(22, 32, 52, 0.42) 0%, rgba(7, 10, 17, 0.94) 72%, rgba(5, 7, 12, 1) 100%)',
          }}
          className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden border border-white/[0.07]"
        >
          {showSplitDualDecks ? (
            <div
              data-testid="caster-dual-level-container"
              className={`flex h-full w-full items-center justify-center gap-3 p-1.5 ${
                useVerticalDualDecks ? 'flex-col' : 'flex-row'
              }`}
            >
              {/* UPPER LEVEL */}
              <div
                data-testid="caster-radar-upper"
                className="flex flex-col items-center justify-center gap-1.5"
              >
                <div className="flex w-full items-center justify-between gap-3 border-b border-white/[0.08] px-1 pb-1">
                  <span className="font-calps text-[12px] font-bold tracking-[0.06em] text-white/90">
                    {upperDeckLabel}
                  </span>
                  {upperDeckCounts && (
                    <span className="font-legend text-[12px] tabular-nums text-white/60">
                      <span style={{ color: hudTheme.ctTopColor }}>
                        {upperDeckCounts.ctAlive} CT
                      </span>
                      <span className="mx-1.5 text-white/25">/</span>
                      <span style={{ color: hudTheme.tTopColor }}>
                        {upperDeckCounts.tAlive} T
                      </span>
                    </span>
                  )}
                </div>
                <BroadcastMinimap
                  sizePx={dualDeckMaxW}
                  maxHeightPx={dualDeckMaxH}
                  modeOverride="CUSTOM"
                  standalone
                  hideHeaderBar
                  mapOverride={effectiveMapName}
                  levelOverride="upper"
                  levelFilter="upper"
                  playersOverride={previewData ? previewData.allPlayers : undefined}
                  c4Override={previewData ? previewData.c4 : undefined}
                  onSelectPlayer={(p) => void handleCasterSelectPlayer(p)}
                />
              </div>

              <div
                aria-hidden="true"
                className={
                  useVerticalDualDecks
                    ? 'mx-6 h-px self-stretch bg-white/[0.08]'
                    : 'my-6 w-px self-stretch bg-white/[0.08]'
                }
              />

              {/* LOWER LEVEL */}
              <div
                data-testid="caster-radar-lower"
                className="flex flex-col items-center justify-center gap-1.5"
              >
                <div className="flex w-full items-center justify-between gap-3 border-b border-white/[0.08] px-1 pb-1">
                  <span className="font-calps text-[12px] font-bold tracking-[0.06em] text-white/90">
                    {lowerDeckLabel}
                  </span>
                  {lowerDeckCounts && (
                    <span className="font-legend text-[12px] tabular-nums text-white/60">
                      <span style={{ color: hudTheme.ctTopColor }}>
                        {lowerDeckCounts.ctAlive} CT
                      </span>
                      <span className="mx-1.5 text-white/25">/</span>
                      <span style={{ color: hudTheme.tTopColor }}>
                        {lowerDeckCounts.tAlive} T
                      </span>
                    </span>
                  )}
                </div>
                <BroadcastMinimap
                  sizePx={dualDeckMaxW}
                  maxHeightPx={dualDeckMaxH}
                  modeOverride="CUSTOM"
                  standalone
                  hideHeaderBar
                  mapOverride={effectiveMapName}
                  levelOverride="lower"
                  levelFilter="lower"
                  playersOverride={previewData ? previewData.allPlayers : undefined}
                  c4Override={previewData ? previewData.c4 : undefined}
                  onSelectPlayer={(p) => void handleCasterSelectPlayer(p)}
                />
              </div>
            </div>
          ) : (
            <div
              data-testid="caster-radar-single"
              className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-1"
            >
              {isDualLevel && (
                <div className="flex items-center gap-3 text-[12px] font-semibold text-white/85">
                  <span>
                    {effectiveDeckMode === 'upper' ? upperDeckLabel : lowerDeckLabel}
                  </span>
                  {effectiveDeckMode === 'upper' && upperDeckCounts && (
                    <span className="font-legend tabular-nums text-white/60">
                      <span style={{ color: hudTheme.ctTopColor }}>
                        {upperDeckCounts.ctAlive} CT
                      </span>
                      <span className="mx-1.5 text-white/25">/</span>
                      <span style={{ color: hudTheme.tTopColor }}>
                        {upperDeckCounts.tAlive} T
                      </span>
                    </span>
                  )}
                  {effectiveDeckMode === 'lower' && lowerDeckCounts && (
                    <span className="font-legend tabular-nums text-white/60">
                      <span style={{ color: hudTheme.ctTopColor }}>
                        {lowerDeckCounts.ctAlive} CT
                      </span>
                      <span className="mx-1.5 text-white/25">/</span>
                      <span style={{ color: hudTheme.tTopColor }}>
                        {lowerDeckCounts.tAlive} T
                      </span>
                    </span>
                  )}
                </div>
              )}
              <BroadcastMinimap
                sizePx={singleDeckMaxW}
                maxHeightPx={singleDeckMaxH}
                modeOverride="CUSTOM"
                standalone
                hideHeaderBar
                mapOverride={effectiveMapName}
                levelOverride={
                  isDualLevel && effectiveDeckMode !== 'dual'
                    ? effectiveDeckMode
                    : undefined
                }
                levelFilter={
                  isDualLevel && effectiveDeckMode !== 'dual'
                    ? effectiveDeckMode
                    : 'all'
                }
                playersOverride={previewData ? previewData.allPlayers : undefined}
                c4Override={previewData ? previewData.c4 : undefined}
                onSelectPlayer={(p) => void handleCasterSelectPlayer(p)}
              />
            </div>
          )}
        </section>

        {/* RIGHT WING: Compact Team B Economy + 5 Tactical Player Rows */}
        {!radarFocusMode && (
          <aside
            data-testid="caster-right-column"
            className="flex w-[224px] xl:w-[244px] shrink-0 flex-col justify-center gap-2 overflow-y-auto"
          >
            <CasterTeamEconomyHeader
              teamName={normalizedHud.teamB.meta.name}
              teamTag={normalizedHud.teamB.meta.shortName}
              teamLogoUrl={normalizedHud.teamB.meta.logoUrl}
              side={teamBSide}
              align="right"
              aliveCount={teamBAlive}
              totalCount={Math.max(5, teamBPlayers.length)}
              economy={economy.teamB}
              ctColor={hudTheme.ctTopColor}
              tColor={hudTheme.tTopColor}
              moneyColor={hudTheme.moneyColor}
            />

            <div
              data-testid="caster-right-player-cards"
              className="flex w-full flex-col gap-1.5"
            >
              {teamBPlayers.map((player) => (
                <CompactCasterPlayerRow
                  key={player.steamId64}
                  player={player}
                  side={teamBSide}
                  align="right"
                  hudTheme={hudTheme}
                  onFocus={() => {
                    void handleCasterSelectPlayer(player);
                  }}
                />
              ))}
            </div>
          </aside>
        )}
      </div>
    </main>
  );
};
