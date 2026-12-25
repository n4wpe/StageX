import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  X,
} from 'lucide-react';
import type {
  PlayerAvatarFraming,
  PlayerMetadata,
  TeamMetadata,
  TeamSide,
} from '../../types/stagex';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import {
  FOCUSED_AVATAR_REF_HEIGHT,
  FOCUSED_AVATAR_REF_WIDTH,
  computeDefaultAvatarFraming,
  normalizePlayerAvatarFraming,
} from '../../utils/avatarFraming';
import {
  deriveSideGradientMiddleColor,
  hexWithOpacityPct,
  resolveHudTheme,
  resolveThemedSideVerticalGradient,
} from '../../utils/hudTheme';
import { PlayerFlag } from '../shared/PlayerFlag';
import { PlayerAvatar } from '../shared/PlayerAvatar';
import { UploadedWeaponIcon } from '../shared/UploadedWeaponIcon';

const CARD_WIDTH = 330;
const AVATAR_FRAME_HEIGHT = 185;
const AVATAR_BORDER = 5;
const INNER_W = FOCUSED_AVATAR_REF_WIDTH; // 320
const INNER_H = FOCUSED_AVATAR_REF_HEIGHT; // 175
const NAMEPLATE_HEIGHT = 43;

const MIN_DIM = 24;
const MAX_DIM = 1600;
const MIN_COORD = -900;
const MAX_COORD = 900;

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface DragSession {
  handle: DragHandle;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  origin: PlayerAvatarFraming;
  aspectRatio: number;
}

export interface AvatarFramingEditorProps {
  isOpen: boolean;
  onClose: () => void;
  avatarUrl: string;
  playerAlias: string;
  countryCode?: string;
  currentSteamId64: string;
  currentTeamId: string;
  initialFraming?: PlayerAvatarFraming;
  allPlayers: PlayerMetadata[];
  teams: TeamMetadata[];
  onSave: (framing: PlayerAvatarFraming | undefined) => void;
  onSyncToPlayers: (targetSteamIds: string[], framing: PlayerAvatarFraming | undefined) => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function AvatarFramingEditor({
  isOpen,
  onClose,
  avatarUrl,
  playerAlias,
  countryCode,
  currentSteamId64,
  currentTeamId,
  initialFraming,
  allPlayers,
  teams,
  onSave,
  onSyncToPlayers,
}: AvatarFramingEditorProps) {
  const { branding } = useStageX();
  const { tr } = useUiTranslation();

  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);
  const ctMiddleColor = useMemo(
    () => deriveSideGradientMiddleColor(hudTheme.ctTopColor, hudTheme.ctBottomColor),
    [hudTheme.ctTopColor, hudTheme.ctBottomColor],
  );
  const tMiddleColor = useMemo(
    () => deriveSideGradientMiddleColor(hudTheme.tTopColor, hudTheme.tBottomColor),
    [hudTheme.tTopColor, hudTheme.tBottomColor],
  );

  const [previewSide, setPreviewSide] = useState<TeamSide>('CT');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: INNER_H,
    h: INNER_H,
  });

  const normalizedInitial = useMemo(
    () => normalizePlayerAvatarFraming(initialFraming),
    [initialFraming],
  );

  const [framing, setFraming] = useState<PlayerAvatarFraming>(
    () =>
      normalizedInitial ??
      computeDefaultAvatarFraming(INNER_H, INNER_H, INNER_W, INNER_H),
  );
  const [isUsingDefault, setIsUsingDefault] = useState<boolean>(() => !normalizedInitial);
  const hasUserEditedRef = useRef(false);

  // Sync-to-other-players selector state
  const [selectedSyncIds, setSelectedSyncIds] = useState<string[]>([]);
  const [isSyncDropdownOpen, setIsSyncDropdownOpen] = useState(false);
  const [syncSearch, setSyncSearch] = useState('');
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const syncDropdownRef = useRef<HTMLDivElement | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  const dragSessionRef = useRef<DragSession | null>(null);
  const [activeHandle, setActiveHandle] = useState<DragHandle | null>(null);

  // Reset editor state every time the modal opens for a player/avatar
  useEffect(() => {
    if (!isOpen) return;
    const init = normalizePlayerAvatarFraming(initialFraming);
    hasUserEditedRef.current = Boolean(init);
    setIsUsingDefault(!init);
    setFraming(init ?? computeDefaultAvatarFraming(naturalSize.w, naturalSize.h, INNER_W, INNER_H));
    setSelectedSyncIds([]);
    setIsSyncDropdownOpen(false);
    setSyncSearch('');
    setSyncFeedback(null);
  }, [isOpen, avatarUrl, initialFraming]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isSyncDropdownOpen) {
          setIsSyncDropdownOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSyncDropdownOpen, onClose]);

  // Close sync dropdown when clicking outside
  useEffect(() => {
    if (!isSyncDropdownOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        syncDropdownRef.current &&
        !syncDropdownRef.current.contains(e.target as Node)
      ) {
        setIsSyncDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isSyncDropdownOpen]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  const teamMap = useMemo(() => {
    const map = new Map<string, TeamMetadata>();
    for (const t of teams) map.set(t.id, t);
    return map;
  }, [teams]);

  const otherPlayers = useMemo(() => {
    const cleanCurrent = currentSteamId64.trim();
    return allPlayers
      .filter((p) => p.steamId64.trim() !== cleanCurrent)
      .sort((a, b) => {
        const aSameTeam = currentTeamId && a.teamId === currentTeamId ? 0 : 1;
        const bSameTeam = currentTeamId && b.teamId === currentTeamId ? 0 : 1;
        if (aSameTeam !== bSameTeam) return aSameTeam - bSameTeam;
        return a.alias.localeCompare(b.alias);
      });
  }, [allPlayers, currentSteamId64, currentTeamId]);

  const filteredOtherPlayers = useMemo(() => {
    const q = syncSearch.trim().toLowerCase();
    if (!q) return otherPlayers;
    return otherPlayers.filter((p) => {
      const team = teamMap.get(p.teamId);
      return (
        p.alias.toLowerCase().includes(q) ||
        p.realName.toLowerCase().includes(q) ||
        p.steamId64.includes(q) ||
        (team?.name.toLowerCase().includes(q) ?? false) ||
        (team?.shortName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [otherPlayers, syncSearch, teamMap]);

  const sameTeamOtherIds = useMemo(() => {
    if (!currentTeamId) return [];
    return otherPlayers
      .filter((p) => p.teamId === currentTeamId)
      .map((p) => p.steamId64);
  }, [otherPlayers, currentTeamId]);

  const defaultFraming = useMemo(
    () => computeDefaultAvatarFraming(naturalSize.w, naturalSize.h, INNER_W, INNER_H),
    [naturalSize.w, naturalSize.h],
  );

  // Slider scale percentage relative to defaultFraming.width (range 35%..300%)
  const sliderMinPct = 35;
  const sliderMaxPct = 300;
  const currentScalePct = useMemo(() => {
    const baseW = Math.max(1, defaultFraming.width);
    return clamp(Math.round((framing.width / baseW) * 100), sliderMinPct, sliderMaxPct);
  }, [framing.width, defaultFraming.width]);

  const commitManualChange = useCallback(
    (updater: (prev: PlayerAvatarFraming) => PlayerAvatarFraming) => {
      hasUserEditedRef.current = true;
      setIsUsingDefault(false);
      setFraming((prev) => {
        const next = updater(prev);
        return {
          x: Math.round(clamp(next.x, MIN_COORD, MAX_COORD)),
          y: Math.round(clamp(next.y, MIN_COORD, MAX_COORD)),
          width: Math.round(clamp(next.width, MIN_DIM, MAX_DIM)),
          height: Math.round(clamp(next.height, MIN_DIM, MAX_DIM)),
          refWidth: INNER_W,
          refHeight: INNER_H,
        };
      });
    },
    [],
  );

  const handleImageLoaded = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const nw = Math.max(1, e.currentTarget.naturalWidth || INNER_H);
    const nh = Math.max(1, e.currentTarget.naturalHeight || INNER_H);
    setNaturalSize({ w: nw, h: nh });
    if (!hasUserEditedRef.current) {
      setFraming(computeDefaultAvatarFraming(nw, nh, INNER_W, INNER_H));
    }
  }, []);

  const handleStartDrag = useCallback(
    (handle: DragHandle, e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      dragSessionRef.current = {
        handle,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origin: { ...framing },
        aspectRatio:
          framing.height > 0 ? framing.width / framing.height : naturalSize.w / Math.max(1, naturalSize.h),
      };
      setActiveHandle(handle);
    },
    [framing, naturalSize.w, naturalSize.h],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || session.pointerId !== e.pointerId) return;
      e.preventDefault();
      const dx = e.clientX - session.startClientX;
      const dy = e.clientY - session.startClientY;
      const { handle, origin, aspectRatio } = session;

      if (handle === 'move') {
        commitManualChange(() => ({
          ...origin,
          x: origin.x + dx,
          y: origin.y + dy,
        }));
        return;
      }

      // Corner resize: preserve aspect ratio by default; hold Shift for independent W/H
      const freeform = e.shiftKey;
      const signX = handle === 'ne' || handle === 'se' ? 1 : -1;
      const signY = handle === 'sw' || handle === 'se' ? 1 : -1;

      if (freeform) {
        const nextW = clamp(origin.width + signX * dx, MIN_DIM, MAX_DIM);
        const nextH = clamp(origin.height + signY * dy, MIN_DIM, MAX_DIM);
        const nextX = signX < 0 ? origin.x + (origin.width - nextW) : origin.x;
        const nextY = signY < 0 ? origin.y + (origin.height - nextH) : origin.y;
        commitManualChange(() => ({
          ...origin,
          x: nextX,
          y: nextY,
          width: nextW,
          height: nextH,
        }));
        return;
      }

      const deltaFromW = (signX * dx) / Math.max(1, origin.width);
      const deltaFromH = (signY * dy) / Math.max(1, origin.height);
      const dominantDelta = Math.abs(deltaFromW) >= Math.abs(deltaFromH) ? deltaFromW : deltaFromH;
      const scaleFactor = Math.max(
        MIN_DIM / Math.max(1, Math.min(origin.width, origin.height)),
        Math.min(
          MAX_DIM / Math.max(1, Math.max(origin.width, origin.height)),
          1 + dominantDelta,
        ),
      );

      const nextW = clamp(Math.round(origin.width * scaleFactor), MIN_DIM, MAX_DIM);
      const nextH = clamp(Math.round(nextW / Math.max(0.05, aspectRatio)), MIN_DIM, MAX_DIM);
      const nextX = signX < 0 ? origin.x + (origin.width - nextW) : origin.x;
      const nextY = signY < 0 ? origin.y + (origin.height - nextH) : origin.y;

      commitManualChange(() => ({
        ...origin,
        x: nextX,
        y: nextY,
        width: nextW,
        height: nextH,
      }));
    },
    [commitManualChange],
  );

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;
    if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    }
    dragSessionRef.current = null;
    setActiveHandle(null);
  }, []);

  const handleCanvasWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.05 : 1 / 1.05;
      commitManualChange((prev) => {
        const aspect = prev.height > 0 ? prev.width / prev.height : naturalSize.w / Math.max(1, naturalSize.h);
        const nextW = clamp(Math.round(prev.width * factor), MIN_DIM, MAX_DIM);
        const nextH = clamp(Math.round(nextW / Math.max(0.05, aspect)), MIN_DIM, MAX_DIM);
        const cx = prev.x + prev.width / 2;
        const cy = prev.y + prev.height / 2;
        return {
          ...prev,
          x: Math.round(cx - nextW / 2),
          y: Math.round(cy - nextH / 2),
          width: nextW,
          height: nextH,
        };
      });
    },
    [commitManualChange, naturalSize.w, naturalSize.h],
  );

  const handleSizeSliderChange = useCallback(
    (pct: number) => {
      const clampedPct = clamp(pct, sliderMinPct, sliderMaxPct);
      commitManualChange((prev) => {
        const aspect = prev.height > 0 ? prev.width / prev.height : naturalSize.w / Math.max(1, naturalSize.h);
        const nextW = clamp(Math.round((defaultFraming.width * clampedPct) / 100), MIN_DIM, MAX_DIM);
        const nextH = clamp(Math.round(nextW / Math.max(0.05, aspect)), MIN_DIM, MAX_DIM);
        const cx = prev.x + prev.width / 2;
        const cy = prev.y + prev.height / 2;
        return {
          ...prev,
          x: Math.round(cx - nextW / 2),
          y: Math.round(cy - nextH / 2),
          width: nextW,
          height: nextH,
        };
      });
    },
    [commitManualChange, defaultFraming.width, naturalSize.w, naturalSize.h],
  );

  const handleNumericFieldChange = useCallback(
    (field: 'x' | 'y' | 'width' | 'height', raw: string) => {
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isFinite(parsed)) return;
      commitManualChange((prev) => ({
        ...prev,
        [field]: parsed,
      }));
    },
    [commitManualChange],
  );

  const handleResetDefault = useCallback(() => {
    hasUserEditedRef.current = false;
    setIsUsingDefault(true);
    setFraming(computeDefaultAvatarFraming(naturalSize.w, naturalSize.h, INNER_W, INNER_H));
  }, [naturalSize.w, naturalSize.h]);

  const handleCenterHorizontal = useCallback(() => {
    commitManualChange((prev) => ({
      ...prev,
      x: Math.round((INNER_W - prev.width) / 2),
    }));
  }, [commitManualChange]);

  const resolveOutputFraming = useCallback((): PlayerAvatarFraming | undefined => {
    if (isUsingDefault) return undefined;
    return normalizePlayerAvatarFraming({
      ...framing,
      refWidth: INNER_W,
      refHeight: INNER_H,
    });
  }, [framing, isUsingDefault]);

  const handleSaveClick = useCallback(() => {
    onSave(resolveOutputFraming());
    onClose();
  }, [onSave, onClose, resolveOutputFraming]);

  const handleSyncClick = useCallback(() => {
    if (selectedSyncIds.length === 0) return;
    const payload = resolveOutputFraming();
    onSyncToPlayers(selectedSyncIds, payload);
    const count = selectedSyncIds.length;
    setSyncFeedback(
      tr(
        `Synced focus card framing to ${count} player${count === 1 ? '' : 's'}`,
        `已同步聚焦卡片构图至 ${count} 名选手`,
      ),
    );
    setIsSyncDropdownOpen(false);
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      setSyncFeedback(null);
    }, 3500);
  }, [selectedSyncIds, resolveOutputFraming, onSyncToPlayers, tr]);

  const toggleSyncPlayer = useCallback((steamId: string) => {
    setSelectedSyncIds((prev) =>
      prev.includes(steamId) ? prev.filter((id) => id !== steamId) : [...prev, steamId],
    );
  }, []);

  if (!isOpen) return null;

  const sideGradient = resolveThemedSideVerticalGradient(previewSide, hudTheme);
  const accentColor = previewSide === 'CT' ? hudTheme.ctTopColor : hudTheme.tTopColor;
  const sliderFillPct = ((currentScalePct - sliderMinPct) / (sliderMaxPct - sliderMinPct)) * 100;

  return (
    <div
      data-testid="avatar-framing-editor-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative flex w-full max-w-[1040px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#1B181E] text-[#F5EFF4] shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#211D25] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm font-bold tracking-wide text-white">
              {tr('Focus Card Avatar Framing', '聚焦卡片头像构图')}
            </h2>
            <span className="rounded-md border border-[#F4A6B8]/30 bg-[#F4A6B8]/10 px-2 py-0.5 text-[11px] font-semibold text-[#F7BAC8]">
              {tr('Focus Card Only · 320×175', '仅应用于聚焦卡片 · 320×175')}
            </span>
            <span className="text-xs text-white/50">
              {playerAlias.trim() || tr('Player Preview', '选手预览')}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              data-testid="avatar-framing-save-btn"
              onClick={handleSaveClick}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#F4A6B8] px-5 py-1.5 text-xs font-bold text-[#2B121B] shadow-md transition-colors hover:bg-[#F8BCC9]"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{tr('Save', '保存')}</span>
            </button>
            <button
              type="button"
              data-testid="avatar-framing-close-btn"
              onClick={onClose}
              title={tr('Close (Esc)', '关闭 (Esc)')}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main 2-Pane Studio Body */}
        <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(420px,1.05fr)_minmax(360px,1fr)]">
          {/* LEFT PANE: Interactive Coordinate Grid + Live Focus Card Preview */}
          <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#141217] p-3">
            {/* Canvas Mini Controls */}
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#1F1C24] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setPreviewSide('CT')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 transition-colors ${
                    previewSide === 'CT'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  CT
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSide('T')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 transition-colors ${
                    previewSide === 'T'
                      ? 'bg-[#D97706] text-white'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  T
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCenterHorizontal}
                  className="cursor-pointer rounded-md border border-white/10 bg-[#1F1C24] px-2.5 py-1 text-[11px] font-medium text-white/75 transition-colors hover:border-white/20 hover:text-white"
                >
                  {tr('Center X', '水平居中')}
                </button>
                <span className="hidden text-[11px] text-white/40 sm:inline">
                  {tr('Drag · Resize corners · Wheel zoom', '拖动平移 · 拖拽四角缩放 · 滚轮缩放')}
                </span>
              </div>
            </div>

            {/* Coordinate Grid Canvas */}
            <div
              data-testid="avatar-framing-canvas"
              onWheel={handleCanvasWheel}
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.045) 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
              className="relative flex min-h-[370px] flex-1 select-none items-center justify-center overflow-hidden rounded-xl border border-white/[0.07] bg-[#18151C]"
            >
              {/* Exact 330px StageX Focused Player Card Preview */}
              <div
                style={{ width: `${CARD_WIDTH}px` }}
                className="relative flex flex-col items-center"
              >
                {/* 330x185 Avatar Box with 5px CT->T Gradient Border */}
                <div
                  style={{
                    width: `${CARD_WIDTH}px`,
                    height: `${AVATAR_FRAME_HEIGHT}px`,
                  }}
                  className="relative shrink-0"
                >
                  {/* Unclipped faint ghost image so overflow outside card remains visible while dragging */}
                  <div
                    style={{
                      left: `${AVATAR_BORDER}px`,
                      top: `${AVATAR_BORDER}px`,
                      width: `${INNER_W}px`,
                      height: `${INNER_H}px`,
                    }}
                    className="pointer-events-none absolute z-0 overflow-visible"
                  >
                    <img
                      src={avatarUrl}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      referrerPolicy="no-referrer"
                      style={{
                        position: 'absolute',
                        left: `${framing.x}px`,
                        top: `${framing.y}px`,
                        width: `${framing.width}px`,
                        height: `${framing.height}px`,
                        maxWidth: 'none',
                        maxHeight: 'none',
                        objectFit: 'fill',
                        opacity: 0.24,
                      }}
                      className="block"
                    />
                  </div>

                  {/* Gradient Border SVG matching FocusedPlayerCard.tsx */}
                  <svg
                    aria-hidden="true"
                    width={CARD_WIDTH}
                    height={AVATAR_FRAME_HEIGHT}
                    viewBox={`0 0 ${CARD_WIDTH} ${AVATAR_FRAME_HEIGHT}`}
                    className="pointer-events-none absolute inset-0 z-20"
                  >
                    <defs>
                      <linearGradient
                        id="framing-editor-focus-stroke"
                        x1="0%"
                        y1="0%"
                        x2="100%"
                        y2="0%"
                      >
                        <stop offset="0%" stopColor={ctMiddleColor} />
                        <stop offset="100%" stopColor={tMiddleColor} />
                      </linearGradient>
                    </defs>
                    <path
                      d={`M ${AVATAR_BORDER / 2} ${AVATAR_FRAME_HEIGHT - AVATAR_BORDER / 2} L ${AVATAR_BORDER / 2} ${AVATAR_BORDER / 2 + 3.5} Q ${AVATAR_BORDER / 2} ${AVATAR_BORDER / 2} ${AVATAR_BORDER / 2 + 3.5} ${AVATAR_BORDER / 2} L ${CARD_WIDTH - AVATAR_BORDER / 2 - 3.5} ${AVATAR_BORDER / 2} Q ${CARD_WIDTH - AVATAR_BORDER / 2} ${AVATAR_BORDER / 2} ${CARD_WIDTH - AVATAR_BORDER / 2} ${AVATAR_BORDER / 2 + 3.5} L ${CARD_WIDTH - AVATAR_BORDER / 2} ${AVATAR_FRAME_HEIGHT - AVATAR_BORDER / 2} Z`}
                      fill="none"
                      stroke="url(#framing-editor-focus-stroke)"
                      strokeWidth={AVATAR_BORDER}
                    />
                  </svg>

                  {/* Clipped 320x175 Focus Card Avatar Viewport */}
                  <div
                    style={{
                      inset: `${AVATAR_BORDER}px`,
                      backgroundColor: '#3E4C54',
                    }}
                    className="pointer-events-none absolute z-10 overflow-hidden rounded-t-[3px] rounded-b-none"
                  >
                    <img
                      src={avatarUrl}
                      alt={playerAlias || 'Player'}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      onLoad={handleImageLoaded}
                      style={{
                        position: 'absolute',
                        left: `${framing.x}px`,
                        top: `${framing.y}px`,
                        width: `${framing.width}px`,
                        height: `${framing.height}px`,
                        maxWidth: 'none',
                        maxHeight: 'none',
                        objectFit: 'fill',
                      }}
                      className="block"
                    />
                    <div
                      aria-hidden="true"
                      style={{
                        background: `linear-gradient(180deg, transparent 22%, ${hexWithOpacityPct(accentColor, 20)} 100%)`,
                      }}
                      className="pointer-events-none absolute inset-0"
                    />
                  </div>

                  {/* Sample Bottom-Left Utility Icons (mirrors live Focus Card overlay zone) */}
                  <div
                    style={{ filter: 'drop-shadow(0 1px 3px rgba(0, 0, 0, 0.9))' }}
                    className="pointer-events-none absolute bottom-[10px] left-[12px] z-20 flex items-center gap-[6px] opacity-85"
                  >
                    {(['smoke', 'flash', 'he'] as const).map((key) => (
                      <div
                        key={key}
                        className="flex h-[22px] w-[18px] items-center justify-center"
                      >
                        <UploadedWeaponIcon
                          weaponKey={key}
                          className="max-h-full max-w-full object-contain brightness-0 invert"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Sample Bottom-Right Ammo Readout (mirrors live Focus Card overlay zone) */}
                  <div
                    style={{ textShadow: '0 1px 4px rgba(0, 0, 0, 0.95)' }}
                    className="pointer-events-none absolute right-[12px] bottom-[9px] z-20 flex items-baseline gap-1 font-mono tabular-nums text-white"
                  >
                    <span className="text-[20px] font-bold leading-none">30</span>
                    <span className="text-[13px] font-semibold leading-none text-white/65">
                      / 90
                    </span>
                  </div>

                  {/* Interactive Bounding Box + 4 Corner Handles (exact 1:1 coordinate space of inner 320x175 viewport) */}
                  <div
                    style={{
                      left: `${AVATAR_BORDER}px`,
                      top: `${AVATAR_BORDER}px`,
                      width: `${INNER_W}px`,
                      height: `${INNER_H}px`,
                    }}
                    className="pointer-events-none absolute z-30 overflow-visible"
                  >
                    <div
                      data-testid="avatar-framing-bbox"
                      onPointerDown={(e) => handleStartDrag('move', e)}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      style={{
                        left: `${framing.x}px`,
                        top: `${framing.y}px`,
                        width: `${framing.width}px`,
                        height: `${framing.height}px`,
                      }}
                      className={`pointer-events-auto absolute border-[1.5px] border-[#F4A6B8] shadow-[0_0_0_1px_rgba(0,0,0,0.45)] ${
                        activeHandle === 'move' ? 'cursor-grabbing' : 'cursor-grab'
                      }`}
                    >
                      {/* Corner Resize Handles */}
                      {(
                        [
                          { id: 'nw', pos: '-left-[5px] -top-[5px] cursor-nwse-resize' },
                          { id: 'ne', pos: '-right-[5px] -top-[5px] cursor-nesw-resize' },
                          { id: 'sw', pos: '-left-[5px] -bottom-[5px] cursor-nesw-resize' },
                          { id: 'se', pos: '-right-[5px] -bottom-[5px] cursor-nwse-resize' },
                        ] as const
                      ).map((corner) => (
                        <div
                          key={corner.id}
                          data-testid={`avatar-framing-handle-${corner.id}`}
                          onPointerDown={(e) => handleStartDrag(corner.id, e)}
                          onPointerMove={handlePointerMove}
                          onPointerUp={handlePointerUp}
                          onPointerCancel={handlePointerUp}
                          className={`absolute h-[10px] w-[10px] rounded-[2px] border border-[#2B121B] bg-[#F4A6B8] shadow-sm transition-transform hover:scale-125 ${corner.pos}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* 330x43 Nameplate Row matching FocusedPlayerCard.tsx */}
                <div
                  style={{
                    width: `${CARD_WIDTH}px`,
                    height: `${NAMEPLATE_HEIGHT}px`,
                    background: sideGradient,
                  }}
                  className="pointer-events-none relative z-20 flex items-center justify-between px-3 text-white shadow-lg"
                >
                  <span className="w-[52px] text-left text-[26px] font-black leading-none tabular-nums">
                    100
                  </span>
                  <span className="min-w-0 flex-1 truncate text-center text-[22px] font-bold uppercase tracking-tight">
                    {playerAlias.trim() || 'PLAYER'}
                  </span>
                  <div className="flex w-[52px] items-center justify-end">
                    {countryCode ? (
                      <PlayerFlag
                        countryCode={countryCode}
                        className="h-[16px] w-[26px] rounded-[1px] object-cover shadow-sm"
                      />
                    ) : (
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/75">
                        {previewSide}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Image Coordinates Controls (matching screenshot layout) */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#211D25] p-5">
            <div className="space-y-4">
              {/* Section Heading */}
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">
                  {tr('Image Coordinates', '图像坐标')}
                </h3>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    isUsingDefault
                      ? 'bg-white/10 text-white/65'
                      : 'bg-[#F4A6B8]/15 text-[#F4A6B8]'
                  }`}
                >
                  {isUsingDefault
                    ? tr('Auto Default', '默认构图')
                    : tr('Custom Framing', '自定义构图')}
                </span>
              </div>

              {/* 2x2 Coordinate Inputs: X, Y, Width, Height */}
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-white/65">X</span>
                  <input
                    type="number"
                    data-testid="avatar-framing-input-x"
                    value={framing.x}
                    onChange={(e) => handleNumericFieldChange('x', e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#29252E] px-3.5 py-2.5 text-sm font-medium text-white tabular-nums transition-colors focus:border-[#F4A6B8] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-white/65">Y</span>
                  <input
                    type="number"
                    data-testid="avatar-framing-input-y"
                    value={framing.y}
                    onChange={(e) => handleNumericFieldChange('y', e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#29252E] px-3.5 py-2.5 text-sm font-medium text-white tabular-nums transition-colors focus:border-[#F4A6B8] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-white/65">
                    {tr('Width', '宽度')}
                  </span>
                  <input
                    type="number"
                    min={MIN_DIM}
                    max={MAX_DIM}
                    data-testid="avatar-framing-input-width"
                    value={framing.width}
                    onChange={(e) => handleNumericFieldChange('width', e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#29252E] px-3.5 py-2.5 text-sm font-medium text-white tabular-nums transition-colors focus:border-[#F4A6B8] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-white/65">
                    {tr('Height', '高度')}
                  </span>
                  <input
                    type="number"
                    min={MIN_DIM}
                    max={MAX_DIM}
                    data-testid="avatar-framing-input-height"
                    value={framing.height}
                    onChange={(e) => handleNumericFieldChange('height', e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#29252E] px-3.5 py-2.5 text-sm font-medium text-white tabular-nums transition-colors focus:border-[#F4A6B8] focus:outline-none"
                  />
                </label>
              </div>

              {/* Image Size Slider + Live W x H Badge */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-white/75">
                    {tr('Image Size', '图片尺寸')}
                  </span>
                  <span
                    data-testid="avatar-framing-size-badge"
                    className="rounded-md bg-[#4A2D36] px-2.5 py-0.5 text-xs font-bold text-[#F9C6D2] tabular-nums"
                  >
                    {framing.width} × {framing.height}
                  </span>
                </div>

                <div className="relative flex items-center py-1">
                  <input
                    type="range"
                    data-testid="avatar-framing-size-slider"
                    min={sliderMinPct}
                    max={sliderMaxPct}
                    step={1}
                    value={currentScalePct}
                    onChange={(e) => handleSizeSliderChange(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(to right, #F4A6B8 0%, #F4A6B8 ${sliderFillPct}%, rgba(255,255,255,0.14) ${sliderFillPct}%, rgba(255,255,255,0.14) 100%)`,
                    }}
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-full accent-[#F4A6B8]"
                  />
                </div>
              </div>

              {/* Reset Default Framing Full-Width Button */}
              <button
                type="button"
                data-testid="avatar-framing-reset-btn"
                onClick={handleResetDefault}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#4E323A] px-4 py-2.5 text-xs font-bold text-[#FCE8EE] transition-colors hover:bg-[#5F3D47]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{tr('Reset Default Framing', '恢复默认构图')}</span>
              </button>
            </div>

            {/* Bottom Sync-to-Other-Players Section */}
            <div className="space-y-2 border-t border-white/[0.08] pt-4">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
                {/* Multi-select Player Dropdown */}
                <div ref={syncDropdownRef} className="relative min-w-0 flex-1">
                  <button
                    type="button"
                    data-testid="avatar-framing-sync-dropdown-btn"
                    disabled={otherPlayers.length === 0}
                    onClick={() => setIsSyncDropdownOpen((prev) => !prev)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-white/15 bg-[#29252E] px-3 py-2 text-left transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Copy className="h-4 w-4 shrink-0 text-white/45" />
                      <div className="min-w-0">
                        <div className="text-[10px] font-medium text-white/45">
                          {tr('Sync to Other Players', '同步到其他选手')}
                        </div>
                        <div className="truncate text-xs font-semibold text-white/90">
                          {otherPlayers.length === 0
                            ? tr('No other players in roster', '暂无其他选手')
                            : selectedSyncIds.length === 0
                              ? tr('Select other players', '选择其他选手')
                              : tr(
                                  `${selectedSyncIds.length} player${selectedSyncIds.length === 1 ? '' : 's'} selected`,
                                  `已选 ${selectedSyncIds.length} 名选手`,
                                )}
                        </div>
                      </div>
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-white/55 transition-transform ${
                        isSyncDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isSyncDropdownOpen && otherPlayers.length > 0 && (
                    <div
                      data-testid="avatar-framing-sync-menu"
                      className="absolute right-0 bottom-full left-0 z-40 mb-2 overflow-hidden rounded-xl border border-white/15 bg-[#231F28] shadow-2xl"
                    >
                      {/* Quick Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-[#1B1820] px-2.5 py-2">
                        {sameTeamOtherIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedSyncIds(sameTeamOtherIds)}
                            className="cursor-pointer rounded-md bg-white/10 px-2 py-1 text-[11px] font-semibold text-white/85 transition-colors hover:bg-[#F4A6B8]/20 hover:text-[#F8BCC9]"
                          >
                            {tr(
                              `Same Team (${sameTeamOtherIds.length})`,
                              `同队选手 (${sameTeamOtherIds.length})`,
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedSyncIds(otherPlayers.map((p) => p.steamId64))
                          }
                          className="cursor-pointer rounded-md bg-white/10 px-2 py-1 text-[11px] font-semibold text-white/85 transition-colors hover:bg-[#F4A6B8]/20 hover:text-[#F8BCC9]"
                        >
                          {tr(
                            `All (${otherPlayers.length})`,
                            `全部 (${otherPlayers.length})`,
                          )}
                        </button>
                        {selectedSyncIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedSyncIds([])}
                            className="ml-auto cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium text-white/55 transition-colors hover:text-white"
                          >
                            {tr('Clear', '清空')}
                          </button>
                        )}
                      </div>

                      {/* Search filter */}
                      {otherPlayers.length > 5 && (
                        <div className="relative border-b border-white/10 px-2.5 py-1.5">
                          <Search className="pointer-events-none absolute top-1/2 left-4 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
                          <input
                            type="text"
                            value={syncSearch}
                            onChange={(e) => setSyncSearch(e.target.value)}
                            placeholder={tr('Filter players...', '搜索选手...')}
                            className="w-full rounded-lg bg-[#18151C] py-1 pr-2.5 pl-7 text-xs text-white placeholder:text-white/35 focus:outline-none"
                          />
                        </div>
                      )}

                      {/* Player checklist */}
                      <div className="max-h-48 overflow-y-auto p-1.5">
                        {filteredOtherPlayers.length === 0 ? (
                          <div className="px-3 py-4 text-center text-xs text-white/45">
                            {tr('No matching players', '未找到匹配选手')}
                          </div>
                        ) : (
                          filteredOtherPlayers.map((p) => {
                            const checked = selectedSyncIds.includes(p.steamId64);
                            const team = teamMap.get(p.teamId);
                            return (
                              <button
                                key={p.steamId64}
                                type="button"
                                onClick={() => toggleSyncPlayer(p.steamId64)}
                                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                                  checked
                                    ? 'bg-[#F4A6B8]/15 text-white'
                                    : 'text-white/80 hover:bg-white/[0.06]'
                                }`}
                              >
                                <span
                                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                    checked
                                      ? 'border-[#F4A6B8] bg-[#F4A6B8] text-[#2B121B]'
                                      : 'border-white/25 bg-transparent'
                                  }`}
                                >
                                  {checked && <Check className="h-3 w-3 stroke-[3]" />}
                                </span>
                                <PlayerAvatar
                                  avatarUrl={p.avatarUrl}
                                  alt={p.alias}
                                  className="h-6 w-6 shrink-0 rounded border border-white/10 bg-black/40"
                                  iconClassName="h-3.5 w-3.5 text-white/35"
                                />
                                <span className="min-w-0 flex-1 truncate text-xs font-semibold">
                                  {p.alias}
                                </span>
                                {team && (
                                  <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white/65">
                                    {team.shortName || team.name}
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Sync Framing Action Button */}
                <button
                  type="button"
                  data-testid="avatar-framing-sync-btn"
                  disabled={selectedSyncIds.length === 0}
                  onClick={handleSyncClick}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#322C38] px-4 py-2 text-xs font-bold text-white/90 transition-colors hover:border-[#F4A6B8]/40 hover:bg-[#44333D] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{tr('Sync Framing', '同步构图')}</span>
                </button>
              </div>

              {syncFeedback && (
                <div
                  data-testid="avatar-framing-sync-feedback"
                  className="flex items-center gap-1.5 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{syncFeedback}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
