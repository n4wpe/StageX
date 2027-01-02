import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Award,
  BarChart3,
  Calendar,
  Check,
  Clock,
  Film,
  Flame,
  GitCompare,
  Layers,
  ListChecks,
  Loader2,
  Map,
  Megaphone,
  Mic,
  Music,
  Newspaper,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  RotateCcw,
  Save,
  Shuffle,
  SkipForward,
  Sparkles,
  Swords,
  Target,
  Trash2,
  Trophy,
  Tv,
  Upload,
  UserCheck,
  Users,
  Video,
  Volume2,
  VolumeX,
  Youtube,
  Zap,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import { STAGEX_HOTKEY_CUT_TO_AIR_EVENT } from '../shared/GlobalHotkeyManager';
import { formatHotkeyDisplay } from '../../utils/hotkeys';
import type {
  BroadcastScene,
  MusicCategoryDefinition,
  MusicCategoryId,
  MusicTrack,
} from '../../types/stagex';
import {
  getNextPlayersAliveTestPreview,
  isBuiltInMusicCategoryId,
  isBuiltInTimeoutTrack,
  resolveEffectiveMusicCategories,
  SIGNATURE_WEAPON_OPTIONS,
} from '../../utils/defaultData';
import {
  isCustomStingerGifUrl,
  normalizeStingerCutPointMs,
  resolveEffectiveBrollPlaylist,
  validateBrollVideoUrl,
} from '../../utils/stagexLogic';
import {
  buildHideAllHudComponentsPatch,
  buildTriggerHudComponentPatch,
} from '../../utils/hudComponentTriggers';
import { HudCanvas } from '../hud/HudCanvas';
import { BreakCountdownClock } from '../shared/BreakCountdownClock';
import { DraftInput } from '../shared/DraftInput';
import {
  convertYouTubeToAudio,
  extractYouTubeVideoId,
  isAudioFileUrl,
  isYouTubeUrl,
} from '../../utils/youtubeAudio';
import { ChromaKeyControlsPanel } from './ChromaKeyControlsPanel';
import { StatsScenesControlCard } from './StatsScenesControlCard';
import { BrollPlayerDeck } from './BrollPlayerDeck';

interface MusicTrackRowProps {
  track: MusicTrack;
  isSelected: boolean;
  categories: MusicCategoryDefinition[];
  onPlay: (trackId: string) => void;
  onSave: (trackId: string, trackName: string, trackAuthor: string) => void;
  onMoveCategory: (trackId: string, targetCategory: MusicCategoryId) => void;
  onRemove: (trackId: string) => void;
}

export type DirectorDeckId =
  | 'scene'
  | 'announcement'
  | 'champions'
  | 'tournament_mvp'
  | 'elements'
  | 'controls'
  | 'music'
  | 'stingers'
  | 'break'
  | 'gsi';

function MusicTrackRow({
  track,
  isSelected,
  categories,
  onPlay,
  onSave,
  onMoveCategory,
  onRemove,
}: MusicTrackRowProps) {
  const { ui, tr } = useUiTranslation();
  const initialName = track.trackName ?? track.title;
  const initialAuthor = track.trackAuthor ?? '';
  const [draftName, setDraftName] = useState(initialName);
  const [draftAuthor, setDraftAuthor] = useState(initialAuthor);
  const [justSaved, setJustSaved] = useState(false);
  const isEditingNameRef = useRef(false);
  const isEditingAuthorRef = useRef(false);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isEditingNameRef.current) {
      setDraftName(track.trackName ?? track.title);
    }
  }, [track.trackName, track.title]);

  useEffect(() => {
    if (!isEditingAuthorRef.current) {
      setDraftAuthor(track.trackAuthor ?? '');
    }
  }, [track.trackAuthor]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const handleSave = () => {
    onSave(track.id, draftName.trim(), draftAuthor.trim());
    setJustSaved(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setJustSaved(false);
    }, 2000);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    }
  };

  return (
    <div
      data-testid={`music-track-row-${track.id}`}
      className={`flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg border ${
        isSelected
          ? 'bg-amber-50 border-amber-300 text-[#0F172A]'
          : 'bg-[#F8FAFC] border-slate-200 text-slate-700'
      }`}
    >
      <button
        type="button"
        onClick={() => onPlay(track.id)}
        className="flex items-center gap-2 shrink-0 text-left max-w-[160px]"
      >
        <Play className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
        <span className="text-xs font-semibold truncate">{track.title}</span>
      </button>

      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          data-testid={`music-track-name-${track.id}`}
          aria-label={`Track Name for ${track.title}`}
          placeholder={ui.director.trackNamePlaceholder}
          value={draftName}
          onFocus={() => {
            isEditingNameRef.current = true;
          }}
          onBlur={() => {
            isEditingNameRef.current = false;
          }}
          onChange={(e) => {
            setDraftName(e.target.value);
            if (justSaved) setJustSaved(false);
          }}
          onKeyDown={handleKeyDown}
          className="flex-1 min-w-[130px] px-2.5 py-1.5 bg-white shadow-sm border border-slate-300 rounded text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
        />
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          data-testid={`music-track-author-${track.id}`}
          aria-label={`Track Author for ${track.title}`}
          placeholder={ui.director.trackAuthorPlaceholder}
          value={draftAuthor}
          onFocus={() => {
            isEditingAuthorRef.current = true;
          }}
          onBlur={() => {
            isEditingAuthorRef.current = false;
          }}
          onChange={(e) => {
            setDraftAuthor(e.target.value);
            if (justSaved) setJustSaved(false);
          }}
          onKeyDown={handleKeyDown}
          className="flex-1 min-w-[130px] px-2.5 py-1.5 bg-white shadow-sm border border-slate-300 rounded text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
        />
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <select
          data-testid={`music-track-category-${track.id}`}
          aria-label={`Category for ${track.title}`}
          value={track.category}
          disabled={isBuiltInTimeoutTrack(track)}
          onChange={(e) => onMoveCategory(track.id, e.target.value as MusicCategoryId)}
          title={
            isBuiltInTimeoutTrack(track)
              ? tr(
                  'Timeout music is reserved exclusively for tactical timeouts',
                  '暂停音乐仅用于战术暂停',
                )
              : tr('Move track to another category', '移动曲目到其他分类')
          }
          className="px-2 py-1.5 bg-white border border-slate-300 rounded text-[11px] font-medium text-slate-700 focus:outline-none focus:border-[#0284C7] max-w-[136px] disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.shortLabel}
            </option>
          ))}
        </select>

        <button
          type="button"
          data-testid={`music-track-save-${track.id}`}
          onClick={handleSave}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-bold transition-colors cursor-pointer ${
            justSaved
              ? 'bg-emerald-600 text-white'
              : 'bg-[#D97706] hover:bg-[#B45309] text-white'
          }`}
        >
          {justSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
          <span>{justSaved ? ui.common.saved : ui.common.save}</span>
        </button>

        <button
          type="button"
          onClick={() => onRemove(track.id)}
          aria-label={`Remove ${track.title}`}
          className="p-1.5 text-[#475569] hover:text-rose-700 shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

const SCENE_OPTIONS: Array<{
  id: BroadcastScene;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'IN_GAME_HUD',
    label: 'In-Game HUD',
    description: 'Live scoreboard, sidebars & focused player card',
    icon: Tv,
  },
  {
    id: 'STARTING_SOON',
    label: 'Starting Soon / Break',
    description: 'Transparent-center lower-third bar, ticker & clock',
    icon: Clock,
  },
  {
    id: 'MAP_VETO',
    label: 'Map Veto',
    description: 'Active Duty pick and ban board',
    icon: Map,
  },
  {
    id: 'ANNOUNCEMENT',
    label: 'Announcement',
    description: 'Clean full-screen ESL Rio headline & body slate',
    icon: Megaphone,
  },
  {
    id: 'CASTER_CAM',
    label: 'Caster Cam',
    description: 'Live VDO.Ninja caster cameras with broadcast audio & lower-thirds',
    icon: Mic,
  },
  {
    id: 'TEAM_CAM',
    label: 'Team Cam',
    description: '5-player 3+2 pyramid webcam grid for team reactions & timeouts',
    icon: Users,
  },
  {
    id: 'PLAYER_CAM',
    label: 'Player Cam',
    description: 'Individual player spotlight or interview webcam with live stats',
    icon: Video,
  },
  {
    id: 'DYNAMIC_SCENE',
    label: 'Scene Composer',
    description: 'Freeform scratch-built dynamic graphic from Title & Context',
    icon: Sparkles,
  },
  {
    id: 'MATCHUP_VS',
    label: 'Matchup VS',
    description: 'Team logos & starting 5-man lineups',
    icon: Swords,
  },
  {
    id: 'HALFTIME_SCORE',
    label: 'Halftime Score',
    description: 'Full-screen halftime round score & series monument',
    icon: Layers,
  },
  {
    id: 'FINAL_MAP_SCORE',
    label: 'Final Map Score',
    description: 'Full-screen final map score & series tally',
    icon: Trophy,
  },
  {
    id: 'POST_MAP',
    label: 'Post-Map',
    description: 'Series maps, opening duels & per-map SX Rating / Kills / ADR',
    icon: BarChart3,
  },
  {
    id: 'SERIES_WINNER',
    label: 'Series Winner',
    description: 'ESL Rio VICTORY railed scene with winning 5-man roster',
    icon: Trophy,
  },
  {
    id: 'CHAMPIONS',
    label: 'CHAMPIONS!',
    description: 'Grand Final winning team, logo tile & 5-player roster',
    icon: Trophy,
  },
  {
    id: 'TOURNAMENT_MVP',
    label: 'Tournament MVP',
    description: 'MVP portrait showcase & two-column tournament stats',
    icon: Award,
  },
  {
    id: 'POST_MATCH_MVP',
    label: 'Post-Match MVP',
    description: 'Map box score & Map MVP spotlight',
    icon: Award,
  },
  {
    id: 'MATCH_SUMMARY',
    label: 'Match Summary',
    description: 'Series outcome, map breakdowns & combat stats',
    icon: ListChecks,
  },
  {
    id: 'TOURNAMENT_INFO',
    label: 'Tournament Info',
    description: 'Format rules, prize pool, groups & teams',
    icon: Trophy,
  },
  {
    id: 'STANDINGS_BRACKET',
    label: 'Standings & Bracket',
    description: 'Group tables & playoff elimination bracket',
    icon: BarChart3,
  },
  {
    id: 'PLAYER_STATS',
    label: 'Player Stats',
    description: 'Featured player weapon & 6 configurable stats',
    icon: UserCheck,
  },
  {
    id: 'TEAM_STATS',
    label: 'Team Stats',
    description: 'Single team roster & 6 configurable team stats',
    icon: Users,
  },
  {
    id: 'PLAYER_COMPARISON',
    label: 'Player Comparison',
    description: 'Head-to-head Player A vs B across 6 metrics',
    icon: Target,
  },
  {
    id: 'MAP_COMPARISON',
    label: 'Map Comparison',
    description: 'Active map filtered Team A vs Team B comparison',
    icon: GitCompare,
  },
  {
    id: 'FIXTURES',
    label: 'Matchups / Fixtures',
    description: '5-column broadcast schedule & matchups card',
    icon: Calendar,
  },
  {
    id: 'THANKS_FOR_WATCHING',
    label: 'Thanks For Watching',
    description: "Broadcast outro, today's results & next schedule",
    icon: Sparkles,
  },
];

const SCENE_LABEL_ZH: Record<BroadcastScene, string> = {
  IN_GAME_HUD: '游戏内 HUD',
  STARTING_SOON: '即将开始 / 休息',
  MAP_VETO: '地图 BP',
  ANNOUNCEMENT: '公告板',
  DYNAMIC_SCENE: '场景编辑器',
  MATCHUP_VS: '对阵预告',
  HALFTIME_SCORE: '半场比分',
  FINAL_MAP_SCORE: '单图终局比分',
  POST_MAP: '单图赛后',
  SERIES_WINNER: '系列赛胜者',
  CHAMPIONS: '总冠军！',
  TOURNAMENT_MVP: '赛事 MVP',
  POST_MATCH_MVP: '单场 MVP',
  MATCH_SUMMARY: '比赛总结',
  TOURNAMENT_INFO: '赛事信息',
  STANDINGS_BRACKET: '积分榜与对阵图',
  PLAYER_STATS: '选手数据',
  TEAM_STATS: '战队数据',
  PLAYER_COMPARISON: '选手对比',
  MAP_COMPARISON: '地图对比',
  FIXTURES: '赛程与对阵',
  THANKS_FOR_WATCHING: '感谢收看',
  CASTER_CAM: '解说席镜头',
  TEAM_CAM: '战队五人镜头',
  PLAYER_CAM: '单人选手镜头',
};

export function DirectorTab({ activeDeck = 'scene' }: { activeDeck?: DirectorDeckId }) {
  const { ui, tr } = useUiTranslation();
  const {
    activeScene,
    setActiveScene,
    breakTimer,
    startBreakTimer,
    pauseBreakTimer,
    resetBreakTimer,
    updateBreakTimer,
    branding,
    addBrollFiles,
    addBrollUrl,
    removeBrollItem,
    selectBrollIndex,
    nextBrollVideo,
    moveBrollItem,
    clearBrollPlaylist,
    autoDirector,
    updateAutoDirector,
    hydratedTeamA,
    hydratedTeamB,
    players,
    sceneSettings,
    updateSceneSettings,
    audioConfig,
    updateAudioConfig,
    addMusicCategory,
    updateMusicCategory,
    deleteMusicCategory,
    toggleSceneForMusicCategory,
    addMusicFiles,
    addMusicUrl,
    removeMusicTrack,
    updateMusicTrack,
    selectMusicCategory,
    playMusicTrack,
    toggleMusicPlayPause,
    playNextMusicTrack,
    triggerFadeOut2s,
    triggerManualMapWin,
    setStingerLocalFile,
    setStingerVideoUrl,
    triggerStingerNow,
    triggerFaceOffStinger,
    triggerSceneWithStinger,
    stopStingerAudio,
    overlayFlags,
    updateOverlayFlags,
    replayVetoAnimation,
    matchConfig,
    swapSides,
    setTeamWinStreak,
    resetWinStreaks,
    isMediaUploading,
    mediaUploadError,
    clientStats,
    timeoutState,
    triggerTacticalTimeout,
    stopTacticalTimeout,
    setTimeoutCarouselSlide,
    setRemainingTimeoutsCount,
    hudMode,
    setHudMode,
    socketUrl,
    killfeedEvents,
    killfeedStatus,
    triggerTestKillfeed,
    clearKillfeed,
    sharedPreferences,
  } = useStageX();
  const swapSidesHotkeyLabel =
    (sharedPreferences.hotkeysEnabled ?? true) && sharedPreferences.hotkeys?.swapSides
      ? formatHotkeyDisplay(sharedPreferences.hotkeys.swapSides)
      : '';

  const [previewScene, setPreviewScene] = useState<BroadcastScene>(activeScene);
  const [monitorMode, setMonitorMode] = useState<'PROGRAM' | 'PREVIEW'>('PROGRAM');
  const [cutWithCustomStinger, setCutWithCustomStinger] = useState<boolean>(false);

  const [minutesInput, setMinutesInput] = useState(() => Math.floor(breakTimer.durationSeconds / 60));
  const [secondsInput, setSecondsInput] = useState(() => breakTimer.durationSeconds % 60);
  const [newHeadline, setNewHeadline] = useState('');
  const [newTickerItem, setNewTickerItem] = useState('');
  const [brollUrlInput, setBrollUrlInput] = useState('');
  const [brollUrlError, setBrollUrlError] = useState('');
  const [newMusicTrackName, setNewMusicTrackName] = useState('');
  const [newMusicTrackAuthor, setNewMusicTrackAuthor] = useState('');
  const [newMusicUrl, setNewMusicUrl] = useState('');
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryRenameDraft, setCategoryRenameDraft] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const musicFilesInputRef = useRef<HTMLInputElement | null>(null);
  const stingerFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPreviewScene(activeScene);
  }, [activeScene]);

  const hasPendingChange = previewScene !== activeScene;
  const canRetriggerMapVeto = previewScene === 'MAP_VETO' && activeScene === 'MAP_VETO';
  const stagedSceneOption = SCENE_OPTIONS.find((s) => s.id === previewScene) ?? SCENE_OPTIONS[0];
  const liveSceneOption = SCENE_OPTIONS.find((s) => s.id === activeScene) ?? SCENE_OPTIONS[0];
  const getSceneLabel = (scene: (typeof SCENE_OPTIONS)[number]) =>
    tr(scene.label, SCENE_LABEL_ZH[scene.id] ?? scene.label);

  const handleStageScene = (sceneId: BroadcastScene) => {
    setPreviewScene(sceneId);
    setMonitorMode('PREVIEW');
  };

  const hasUploadedCustomStinger = Boolean(
    audioConfig.stingerVideoUrl.trim() && !/^blob:/i.test(audioConfig.stingerVideoUrl.trim()),
  );

  const handleConfirmCutToAir = useCallback(() => {
    if (previewScene === activeScene) {
      if (previewScene === 'MAP_VETO') {
        replayVetoAnimation();
        setMonitorMode('PROGRAM');
      }
      return;
    }
    if (cutWithCustomStinger) {
      triggerSceneWithStinger(previewScene);
    } else {
      setActiveScene(previewScene);
    }
    setMonitorMode('PROGRAM');
  }, [
    previewScene,
    activeScene,
    cutWithCustomStinger,
    triggerSceneWithStinger,
    setActiveScene,
    replayVetoAnimation,
  ]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName?.toUpperCase();
      const isTypingTarget =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        activeEl?.isContentEditable;

      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (previewScene === activeScene) return;
      if (isTypingTarget || tag === 'BUTTON') {
        return;
      }

      e.preventDefault();
      handleConfirmCutToAir();
    };

    const handleGlobalCutToAir = () => {
      if (previewScene === activeScene) return;
      handleConfirmCutToAir();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener(STAGEX_HOTKEY_CUT_TO_AIR_EVENT, handleGlobalCutToAir);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener(STAGEX_HOTKEY_CUT_TO_AIR_EVENT, handleGlobalCutToAir);
    };
  }, [previewScene, activeScene, handleConfirmCutToAir]);

  const handleApplyDuration = (e: React.FormEvent) => {
    e.preventDefault();
    const total = Math.max(0, Number(minutesInput) * 60 + Number(secondsInput));
    resetBreakTimer(total);
  };

  const handleAddHeadline = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newHeadline.trim();
    if (!trimmed) return;
    updateBreakTimer({
      rotatingHeadlines: [...breakTimer.rotatingHeadlines, trimmed],
    });
    setNewHeadline('');
  };

  const handleEditHeadline = (idx: number, value: string) => {
    const next = [...breakTimer.rotatingHeadlines];
    next[idx] = value;
    updateBreakTimer({ rotatingHeadlines: next });
  };

  const handleRemoveHeadline = (idx: number) => {
    updateBreakTimer({
      rotatingHeadlines: breakTimer.rotatingHeadlines.filter((_, i) => i !== idx),
    });
  };

  const handleAddTickerItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTickerItem.trim();
    if (!trimmed) return;
    updateBreakTimer({
      tickerItems: [...breakTimer.tickerItems, trimmed],
    });
    setNewTickerItem('');
  };

  const handleEditTickerItem = (idx: number, value: string) => {
    const next = [...breakTimer.tickerItems];
    next[idx] = value;
    updateBreakTimer({ tickerItems: next });
  };

  const handleRemoveTickerItem = (idx: number) => {
    updateBreakTimer({
      tickerItems: breakTimer.tickerItems.filter((_, i) => i !== idx),
    });
  };

  const handleVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await addBrollFiles(files);
      setBrollUrlError('');
    }
    e.target.value = '';
  };

  const handleAddBrollUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateBrollVideoUrl(brollUrlInput);
    if (!check.valid) {
      setBrollUrlError(check.reason ?? 'Invalid video URL.');
      return;
    }
    addBrollUrl(brollUrlInput);
    setBrollUrlInput('');
    setBrollUrlError('');
  };

  const [isConvertingMusicYoutube, setIsConvertingMusicYoutube] = useState(false);
  const [musicYoutubeFeedback, setMusicYoutubeFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [stingerUrlInput, setStingerUrlInput] = useState(() =>
    audioConfig.stingerVideoUrl.startsWith('blob:') ? '' : audioConfig.stingerVideoUrl,
  );
  const [isConvertingStingerYoutube, setIsConvertingStingerYoutube] = useState(false);
  const [stingerYoutubeFeedback, setStingerYoutubeFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const clean = audioConfig.stingerVideoUrl.startsWith('blob:') ? '' : audioConfig.stingerVideoUrl;
    if (!isConvertingStingerYoutube && !isYouTubeUrl(stingerUrlInput)) {
      setStingerUrlInput(clean);
    }
  }, [audioConfig.stingerVideoUrl, isConvertingStingerYoutube]);

  const handleMusicFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await addMusicFiles(audioConfig.activeCategory, files, {
        trackName: newMusicTrackName,
        trackAuthor: newMusicTrackAuthor,
      });
      setNewMusicTrackName('');
      setNewMusicTrackAuthor('');
    }
    e.target.value = '';
  };

  const handleAddMusicUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawUrl = newMusicUrl.trim();
    if (!rawUrl || isConvertingMusicYoutube) return;

    if (isYouTubeUrl(rawUrl)) {
      if (!extractYouTubeVideoId(rawUrl)) {
        setMusicYoutubeFeedback({
          kind: 'error',
          message: 'Invalid YouTube URL. Paste a valid youtube.com or youtu.be video link.',
        });
        return;
      }

      setIsConvertingMusicYoutube(true);
      setMusicYoutubeFeedback(null);
      try {
        const result = await convertYouTubeToAudio(rawUrl, socketUrl);
        if (!result.ok) {
          setMusicYoutubeFeedback({ kind: 'error', message: result.error });
          return;
        }
        const resolvedTitle = newMusicTrackName.trim() || result.title;
        const resolvedAuthor = newMusicTrackAuthor.trim() || result.author;
        addMusicUrl(
          audioConfig.activeCategory,
          resolvedTitle,
          result.url,
          resolvedTitle,
          resolvedAuthor,
        );
        setNewMusicTrackName('');
        setNewMusicTrackAuthor('');
        setNewMusicUrl('');
        const effectiveCats = resolveEffectiveMusicCategories(audioConfig);
        const categoryLabel =
          effectiveCats.find((c) => c.id === audioConfig.activeCategory)?.label ?? 'category';
        setMusicYoutubeFeedback({
          kind: 'success',
          message: `Converted "${resolvedTitle}" to local audio and added to ${categoryLabel}.`,
        });
      } finally {
        setIsConvertingMusicYoutube(false);
      }
      return;
    }

    setMusicYoutubeFeedback(null);
    addMusicUrl(
      audioConfig.activeCategory,
      newMusicTrackName,
      rawUrl,
      newMusicTrackName,
      newMusicTrackAuthor,
    );
    setNewMusicTrackName('');
    setNewMusicTrackAuthor('');
    setNewMusicUrl('');
  };

  const handleConvertStingerYouTube = async (candidateUrl?: string) => {
    const rawUrl = (candidateUrl ?? stingerUrlInput).trim();
    if (!rawUrl || isConvertingStingerYoutube) return;
    if (!extractYouTubeVideoId(rawUrl)) {
      setStingerYoutubeFeedback({
        kind: 'error',
        message: 'Invalid YouTube URL. Paste a valid youtube.com or youtu.be video link.',
      });
      return;
    }

    setIsConvertingStingerYoutube(true);
    setStingerYoutubeFeedback(null);
    try {
      const result = await convertYouTubeToAudio(rawUrl, socketUrl);
      if (!result.ok) {
        setStingerYoutubeFeedback({ kind: 'error', message: result.error });
        return;
      }
      setStingerVideoUrl(result.url);
      setStingerUrlInput(result.url);
      updateAudioConfig({
        stingerHasAudio: true,
        ...(result.durationSec > 0
          ? { stingerDurationSec: Number(result.durationSec.toFixed(1)) }
          : {}),
      });
      setStingerYoutubeFeedback({
        kind: 'success',
        message: `Converted "${result.title}" to local audio stinger (${result.url}).`,
      });
    } finally {
      setIsConvertingStingerYoutube(false);
    }
  };

  const probeMediaDuration = (mediaSrc: string, isAudio: boolean): Promise<number> =>
    new Promise((resolve) => {
      const el = document.createElement(isAudio ? 'audio' : 'video');
      el.preload = 'metadata';
      el.muted = true;
      const cleanup = () => {
        el.onloadedmetadata = null;
        el.onerror = null;
      };
      el.onloadedmetadata = () => {
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? Number(el.duration.toFixed(1)) : 0;
        cleanup();
        resolve(dur);
      };
      el.onerror = () => {
        cleanup();
        resolve(0);
      };
      el.src = mediaSrc;
    });

  const handleStingerFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;
    const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    if (isGif) {
      setStingerLocalFile(file, 2.5);
      return;
    }
    const isAudio = file.type.startsWith('audio/') || isAudioFileUrl(file.name);
    const tempUrl = URL.createObjectURL(file);
    let detected = 0;
    try {
      detected = await probeMediaDuration(tempUrl, isAudio);
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
    setStingerLocalFile(file, detected > 0 ? detected : 4);
    if (isAudio) {
      updateAudioConfig({ stingerHasAudio: true });
    }
  };

  const monitorScene = monitorMode === 'PREVIEW' ? previewScene : activeScene;
  const brollPlaylist = resolveEffectiveBrollPlaylist(branding);
  const safeBrollIndex =
    brollPlaylist.length > 0
      ? ((branding.brollActiveIndex ?? 0) % brollPlaylist.length + brollPlaylist.length) %
        brollPlaylist.length
      : 0;
  const effectiveMusicCategories = resolveEffectiveMusicCategories(audioConfig);
  const activeCategoryDef =
    effectiveMusicCategories.find((c) => c.id === audioConfig.activeCategory) ??
    effectiveMusicCategories[0];
  const activeCategoryTracks = audioConfig.tracks.filter(
    (t) => t.category === audioConfig.activeCategory,
  );
  const currentPlayingTrack =
    audioConfig.tracks.find((t) => t.id === audioConfig.currentTrackId) ?? null;

  useEffect(() => {
    setCategoryRenameDraft(activeCategoryDef?.label ?? '');
  }, [activeCategoryDef?.id, activeCategoryDef?.label]);

  const handleCreateMusicCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    addMusicCategory(trimmed);
    setNewCategoryName('');
    setIsAddingCategory(false);
  };

  return (
    <div data-testid={`director-deck-${activeDeck}`} className="space-y-4">
      {/* Deck 1: Broadcast Scene Switcher + Dual Program/Preview Monitor */}
      {activeDeck === 'scene' && (
      <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-4 items-start">
        {/* Scene Switcher Grid */}
        <section className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {ui.director.sceneSwitcherTitle}
            </h2>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
            {SCENE_OPTIONS.map((scene) => {
              const Icon = scene.icon;
              const isLive = activeScene === scene.id;
              const isPreview = previewScene === scene.id;
              const isStagedOnly = isPreview && !isLive;

              const cardStyle = isStagedOnly
                ? 'bg-[#00D2FF]/12 border-[#0284C7] text-[#0F172A]'
                : isLive
                ? 'bg-[#FFB800]/12 border-[#D97706] text-[#0F172A]'
                : 'bg-[#F8FAFC] border-slate-200 text-slate-700 hover:border-slate-400 hover:text-[#0F172A]';

              const iconStyle = isStagedOnly
                ? 'bg-[#0284C7] text-white'
                : isLive
                ? 'bg-[#D97706] text-white'
                : 'bg-slate-100 text-slate-600';

              return (
                <button
                  key={scene.id}
                  type="button"
                  data-testid={`scene-card-${scene.id}`}
                  onClick={() => handleStageScene(scene.id)}
                  aria-pressed={isPreview}
                  className={`flex items-center gap-2.5 p-2.5 rounded-[10px] border text-left transition-colors cursor-pointer ${cardStyle}`}
                >
                  <div className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${iconStyle}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-xs text-[#0F172A] truncate">
                        {getSceneLabel(scene)}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {isStagedOnly && (
                          <span
                            data-testid={`badge-preview-${scene.id}`}
                            className="text-[10px] font-mono-tabular font-bold uppercase text-[#0284C7]"
                          >
                            {tr('PRV', '预览')}
                          </span>
                        )}
                        {isLive && (
                          <span
                            data-testid={`badge-onair-${scene.id}`}
                            className="text-[10px] font-mono-tabular font-bold uppercase text-[#D97706]"
                          >
                            {tr('AIR', '播出')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Two-Step Confirm / Cut to Air Button */}
          <button
            type="button"
            data-testid="confirm-cut-to-air"
            disabled={!hasPendingChange && !canRetriggerMapVeto}
            onClick={handleConfirmCutToAir}
            className={`w-full py-3 px-4 rounded-[10px] border flex items-center justify-between gap-3 transition-colors ${
              hasPendingChange || canRetriggerMapVeto
                ? 'bg-[#D97706] hover:bg-[#B45309] border-[#D97706] text-white cursor-pointer'
                : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A]/40 cursor-not-allowed'
            }`}
          >
            <div className="flex items-center gap-2">
              <Radio className={`w-4 h-4 ${hasPendingChange || canRetriggerMapVeto ? 'text-white' : 'text-[#475569]'}`} />
              <span className="font-display text-sm font-bold tracking-wider uppercase">
                {hasPendingChange
                  ? `${tr('CUT TO AIR', '切换播出')}: ${getSceneLabel(stagedSceneOption).toUpperCase()}`
                  : canRetriggerMapVeto
                  ? tr('SHOW / START MAP VETO', '显示 / 启动地图 BP')
                  : `${tr('ON AIR', '正在播出')}: ${getSceneLabel(liveSceneOption).toUpperCase()}`}
              </span>
            </div>
            {hasPendingChange && (
              <span className="hidden sm:inline-block text-[10px] font-mono-tabular font-bold uppercase opacity-75">
                {tr('ENTER / SPACE', '回车 / 空格')}
              </span>
            )}
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 text-[#0F172A] cursor-pointer">
              <input
                type="checkbox"
                data-testid="toggle-cut-with-custom-stinger"
                checked={cutWithCustomStinger}
                onChange={(e) => setCutWithCustomStinger(e.target.checked)}
                className="rounded border-slate-300 bg-white text-[#0284C7]"
              />
              <span className="font-medium">
                {hasUploadedCustomStinger
                  ? tr(
                      `Play uploaded stinger on cut (switch at ${normalizeStingerCutPointMs(
                        audioConfig.stingerCutPointMs,
                      )}ms)`,
                      `切场时播放已上传转场（${normalizeStingerCutPointMs(
                        audioConfig.stingerCutPointMs,
                      )}ms 处切换）`,
                    )
                  : tr(
                      'Play built-in broadcast stinger on cut (silent sweep · switch at 650ms)',
                      '切场时播放内置导播转场（静音扫光 · 650ms 处切换）',
                    )}
              </span>
            </label>
          </div>
        </section>

        {/* Dual Program / Preview Monitor */}
        <section className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
                {tr('Monitor', '监看')} ·{' '}
                {monitorMode === 'PREVIEW'
                  ? getSceneLabel(stagedSceneOption)
                  : getSceneLabel(liveSceneOption)}
              </h2>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-[10px]">
              <button
                type="button"
                data-testid="monitor-mode-program"
                onClick={() => setMonitorMode('PROGRAM')}
                className={`px-2.5 py-1 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                  monitorMode === 'PROGRAM'
                    ? 'bg-[#D97706] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tr('Program', '主播出')}
              </button>
              <button
                type="button"
                data-testid="monitor-mode-preview"
                onClick={() => setMonitorMode('PREVIEW')}
                className={`px-2.5 py-1 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                  monitorMode === 'PREVIEW'
                    ? 'bg-[#0284C7] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tr('Preview', '预监')}
              </button>
            </div>
          </div>

          <div
            data-testid="director-monitor-frame"
            data-monitor-mode={monitorMode}
            data-monitor-scene={monitorScene}
            className={`border rounded-[10px] overflow-hidden ${
              monitorMode === 'PREVIEW' ? 'border-[#00D2FF]/70' : 'border-[#FFB800]/70'
            }`}
          >
            <HudCanvas embedded backdrop="STUDIO_DARK" sceneOverride={monitorScene} />
          </div>
        </section>
      </div>
      <StatsScenesControlCard />
      </div>
      )}

      {/* Deck 2: Element Toggles — Immediate 1-Click HUD Component Triggers & Switches */}
      {activeDeck === 'elements' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {ui.director.hudComponentsTitle}
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="director-trigger-hud-all"
                onClick={() => updateOverlayFlags(buildTriggerHudComponentPatch(overlayFlags, 'ALL'))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-bold uppercase transition-colors cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>{ui.match.showAllBtn}</span>
              </button>
              <button
                type="button"
                data-testid="director-hide-hud-all"
                onClick={() => updateOverlayFlags(buildHideAllHudComponentsPatch())}
                className="px-2.5 py-1 rounded-[8px] bg-[#F8FAFC] hover:bg-slate-200 border border-slate-200 text-[#475569] text-[11px] font-bold uppercase transition-colors cursor-pointer"
              >
                {ui.match.hideAllBtn}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              { key: 'showScoreboard' as const, triggerId: 'SCOREBOARD' as const, label: ui.match.hudElements.scoreboard, defaultOn: true },
              { key: 'showPlayerCards' as const, triggerId: 'PLAYER_CARDS' as const, label: ui.match.hudElements.playerCards, defaultOn: true },
              { key: 'showFocusedPlayer' as const, triggerId: 'FOCUSED_PLAYER' as const, label: ui.match.hudElements.focusedPlayer, defaultOn: true },
              { key: 'showRadar' as const, triggerId: 'RADAR' as const, label: ui.match.hudElements.radar, defaultOn: true },
              { key: 'showTopRightPanel' as const, triggerId: 'TOP_RIGHT' as const, label: ui.match.hudElements.topRight, defaultOn: true },
              { key: 'showKillfeed' as const, triggerId: 'KILLFEED' as const, label: ui.match.hudElements.killfeed, defaultOn: true },
              { key: 'showLowerThird' as const, triggerId: 'LOWER_THIRD' as const, label: ui.match.hudElements.lowerThird, defaultOn: false },
            ].map((item) => {
              const active = overlayFlags[item.key] ?? item.defaultOn;
              return (
                <div
                  key={item.key}
                  className={`flex items-center justify-between gap-1.5 px-3 py-2.5 rounded-[10px] border transition-colors ${
                    active
                      ? 'bg-sky-50 border-[#00D2FF]/60 text-[#0F172A]'
                      : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`director-toggle-${item.key}`}
                    aria-pressed={active}
                    onClick={() => updateOverlayFlags({ [item.key]: !active })}
                    className="flex-1 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <span className="text-xs font-semibold">{item.label}</span>
                    <span
                      className={`text-[11px] font-mono-tabular font-bold uppercase ${
                        active ? 'text-[#0284C7]' : 'text-[#475569]'
                      }`}
                    >
                      {active ? ui.common.on : ui.common.off}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid={`director-trigger-hud-${item.triggerId.toLowerCase()}`}
                    title={`Trigger ${item.label} entrance`}
                    onClick={() =>
                      updateOverlayFlags(buildTriggerHudComponentPatch(overlayFlags, item.triggerId))
                    }
                    className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] bg-white border border-slate-200 text-[#0284C7] hover:bg-[#0284C7] hover:text-white hover:border-[#0284C7] transition-colors cursor-pointer shrink-0"
                  >
                    <Play className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="p-3 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider">
                {tr('In-Game HUD Mode', '游戏内 HUD 模式')}
              </span>
              <span className="text-[11px] font-mono-tabular font-semibold text-[#475569]">
                {hudMode === 'REPLAY' ? tr('REPLAY', '回放') : tr('LIVE', '直播')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="director-hud-mode-live"
                aria-pressed={hudMode === 'LIVE'}
                onClick={() => void setHudMode('LIVE')}
                className={`py-1.5 px-3 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                  hudMode === 'LIVE'
                    ? 'bg-[#0284C7] text-white'
                    : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {ui.sidebar.hudMode.live}
              </button>
              <button
                type="button"
                data-testid="director-hud-mode-replay"
                aria-pressed={hudMode === 'REPLAY'}
                onClick={() => void setHudMode('REPLAY')}
                className={`py-1.5 px-3 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                  hudMode === 'REPLAY'
                    ? 'bg-[#D97706] text-white'
                    : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {ui.sidebar.hudMode.replay}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">
              {tr(
                'Replay Mode shows Top Scoreboard (no tourney/match title panel, pip placeholder panel with no pips), Minimap (flushed top, no map info header), Players Alive panel, Focused Card (no sponsor bar), and compact Side Player Cards (no money row, ADR, or slot circles).',
                '回放模式会精简顶部记分牌（隐藏赛事/场次栏与胜场点）、贴顶雷达（无地图标题栏）、存活人数面板、焦点选手卡（无赞助栏）及精简侧边选手卡（隐藏经济行、ADR 与编号圆点）。',
              )}
            </p>
          </div>

          <div className="p-3 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#475569] uppercase tracking-wider">
                {tr('Custom Killfeed Live Feed', '自定义击杀提示实时源')}
              </span>
              <span className="text-[11px] font-mono-tabular text-slate-600 tabular-nums">
                {tr(`${killfeedEvents.length} active`, `${killfeedEvents.length} 条显示中`)} ·{' '}
                {killfeedStatus?.mirvConnected
                  ? tr('HLAE mirv WebSocket live', 'HLAE mirv WebSocket 实时连接')
                  : killfeedStatus?.gsiLastRxAtMs &&
                    !killfeedStatus?.consoleLogWatching &&
                    !killfeedStatus?.netconConnected &&
                    !killfeedStatus?.serverLogLastRxAtMs
                  ? tr('GSI auto-feed active', 'GSI 自动击杀源已启用')
                  : killfeedStatus?.hasActiveSource
                  ? tr('Killfeed feed connected', '击杀数据源已连接')
                  : tr('Test / waiting for feed', '测试 / 等待数据源')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="director-test-killfeed-btn"
                onClick={() => void triggerTestKillfeed('AWP_TRICKSHOT')}
                className="px-2.5 py-1 rounded-[8px] bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-bold transition-colors cursor-pointer"
              >
                {tr('Test Kill', '测试击杀')}
              </button>
              <button
                type="button"
                data-testid="director-test-killfeed-hs-btn"
                onClick={() => void triggerTestKillfeed('RIFLE_HEADSHOT')}
                className="px-2.5 py-1 rounded-[8px] bg-white hover:bg-slate-100 border border-slate-200 text-[#0F172A] text-[11px] font-semibold transition-colors cursor-pointer"
              >
                {tr('Test Rifle HS', '测试步枪爆头')}
              </button>
              <button
                type="button"
                data-testid="director-clear-killfeed-btn"
                onClick={() => void clearKillfeed()}
                className="px-2.5 py-1 rounded-[8px] bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold transition-colors cursor-pointer"
              >
                {tr('Clear Feed', '清空提示')}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">
              {tr(
                'Supports HLAE WebSocket (ws://127.0.0.1:3001/mirv), automatic GSI kill diffing, -condebug logs, NetCon, or server HTTP logs with cl_drawhud 0 / cl_drawhud_force_deathnotices -1. For native fallback, use cl_draw_only_deathnotices 1 with Killfeed OFF.',
                '支持 HLAE WebSocket（ws://127.0.0.1:3001/mirv）、GSI 自动击杀识别、-condebug 日志、NetCon 或服务端 HTTP 日志（配合 cl_drawhud 0 / cl_drawhud_force_deathnotices -1）。如需使用游戏原生击杀提示，请关闭自定义击杀并设置 cl_draw_only_deathnotices 1。',
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-200">
            {/* Minimap Mode */}
            <div className="p-3 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2">
              <span className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider">
                {tr('Minimap Mode', '小地图模式')}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'CUSTOM', label: tr('Custom Radar', '自定义雷达') },
                    { id: 'CUTOUT', label: tr('OBS Cutout', 'OBS 镂空') },
                  ] as const
                ).map((opt) => {
                  const isSelected = (overlayFlags.minimapMode ?? 'CUSTOM') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`director-minimap-mode-${opt.id.toLowerCase()}`}
                      onClick={() => updateOverlayFlags({ minimapMode: opt.id })}
                      className={`py-1.5 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0284C7] text-white'
                          : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Standby Scene Quick Presets */}
            <div
              data-testid="director-break-mode-selector"
              className="p-3 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2"
            >
              <span className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider">
                {tr('Standby / Break Preset', '待机 / 休息预设')}
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'START', label: tr('Starting Soon', '即将开始') },
                    { id: 'BREAK', label: tr('Intermission', '中场休息') },
                    { id: 'TECH_BREAK', label: tr('Tech Break', '技术暂停') },
                  ] as const
                ).map((modeOpt) => {
                  const isSelected = (breakTimer.sceneMode ?? 'START') === modeOpt.id;
                  return (
                    <button
                      key={modeOpt.id}
                      type="button"
                      data-testid={`break-scene-mode-${modeOpt.id.toLowerCase()}`}
                      aria-pressed={isSelected}
                      onClick={() => updateBreakTimer({ sceneMode: modeOpt.id })}
                      className={`py-1.5 px-2 rounded-[8px] text-[11px] font-bold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#D97706] text-white'
                          : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {modeOpt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Player Sidebar Style */}
            <div className="sm:col-span-2 p-3 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider">
                  {tr('Player Sidebar Style', '侧边栏样式')}
                </span>
                <span className="text-[11px] text-slate-500">
                  {tr(
                    'Choose full-size sidebars with avatars or compact sidebars without avatars',
                    '选择带头像的标准侧边栏或不带头像的紧凑侧边栏',
                  )}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'STANDARD', label: tr('Standard (With Avatars)', '标准（带头像）') },
                    { id: 'COMPACT', label: tr('Compact (No Avatars)', '紧凑（无头像）') },
                  ] as const
                ).map((opt) => {
                  const isSelected =
                    (overlayFlags.sidebarStyle ?? 'STANDARD') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`director-sidebar-style-${opt.id.toLowerCase()}`}
                      onClick={() => updateOverlayFlags({ sidebarStyle: opt.id })}
                      className={`py-1.5 px-2 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0284C7] text-white'
                          : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Player Avatar Fallback */}
            <div className="sm:col-span-2 p-3 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider">
                  {tr('Player Avatar Placeholder', '选手头像占位图')}
                </span>
                <span className="text-[11px] text-slate-500">
                  {tr(
                    'Shown on player cards when no uploaded player avatar is set',
                    '未上传选手头像时显示在选手卡片上',
                  )}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'SILHOUETTE', label: tr('Silhouette', '剪影') },
                    { id: 'TEAM_LOGO', label: tr('Team Logo (Primary Accent)', '战队 Logo（主题主色）') },
                  ] as const
                ).map((opt) => {
                  const isSelected =
                    (overlayFlags.playerAvatarFallback ?? 'SILHOUETTE') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`director-avatar-fallback-${opt.id.toLowerCase()}`}
                      onClick={() => updateOverlayFlags({ playerAvatarFallback: opt.id })}
                      className={`py-1.5 px-2 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0284C7] text-white'
                          : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Focused & 1v1 Cam Placeholder Fallback */}
            <div className="sm:col-span-2 p-3 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-[11px] font-semibold text-[#475569] uppercase tracking-wider">
                  {tr('Cam Placeholder Fallback', '摄像头占位回退')}
                </span>
                <span className="text-[11px] text-slate-500">
                  {tr(
                    'Used on Focused & 1v1 cams when no VDO.Ninja feed or avatar is available',
                    '无 VDO.Ninja 画面或头像时，用于焦点视角和 1v1 摄像头框',
                  )}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'SILHOUETTE', label: tr('Silhouette', '剪影') },
                    { id: 'TEAM_LOGO', label: tr('Team Logo', '战队 Logo') },
                    { id: 'TRANSPARENT', label: tr('OBS Cutout', 'OBS 镂空') },
                  ] as const
                ).map((opt) => {
                  const isSelected =
                    (overlayFlags.focusedPlaceholderFallback ?? 'SILHOUETTE') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`director-focused-fallback-${opt.id.toLowerCase()}`}
                      onClick={() => updateOverlayFlags({ focusedPlaceholderFallback: opt.id })}
                      className={`py-1.5 px-2 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0284C7] text-white'
                          : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Lower-Third Banner Copy */}
        <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {tr('Lower-Third Banner Text', '下沿字幕条文本')}
            </h2>
            <span className="text-[11px] font-mono-tabular font-semibold uppercase text-slate-500">
              {overlayFlags.showLowerThird ? tr('VISIBLE ON HUD', 'HUD 显示中') : tr('HIDDEN', '已隐藏')}
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="director-lower-third-headline" className="block text-xs text-[#475569] mb-1">
                {tr('Headline', '主标题')}
              </label>
              <DraftInput
                id="director-lower-third-headline"
                type="text"
                value={overlayFlags.lowerThirdHeadline}
                onValueChange={(val) => updateOverlayFlags({ lowerThirdHeadline: val })}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-[10px] text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
            </div>

            <div>
              <label htmlFor="director-lower-third-subtext" className="block text-xs text-[#475569] mb-1">
                {tr('Subtext', '副标题')}
              </label>
              <DraftInput
                id="director-lower-third-subtext"
                type="text"
                value={overlayFlags.lowerThirdSubtext}
                onValueChange={(val) => updateOverlayFlags({ lowerThirdSubtext: val })}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-[10px] text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
            </div>
          </div>
        </section>
      </div>
      )}

      {/* Deck 3: Live Match Controls (TO, Tech Pause, WTR Streak, Halftime Swap, Scene Graphics & Auto-Director) */}
      {activeDeck === 'controls' && (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        {/* Card A: Tactical Timeouts (TO) & Technical Pause */}
        <section
          data-testid="director-tactical-timeout-card"
          className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {ui.director.broadcastControlsTitle}
            </h2>
            <span className="text-[11px] font-mono-tabular text-[#0284C7] uppercase">
              {timeoutState.isActive ? `${tr('ACTIVE', '进行中')}: ${timeoutState.callingSide}` : tr('STANDBY', '待机')}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <button
              type="button"
              data-testid="director-timeout-ct"
              onClick={() => void triggerTacticalTimeout('CT', 30)}
              className={`py-2 px-3 rounded-[10px] text-xs font-bold uppercase border transition-colors cursor-pointer ${
                timeoutState.isActive && timeoutState.callingSide === 'CT'
                  ? 'bg-[#0284C7] text-white border-[#0284C7]'
                  : 'bg-[#F8FAFC] hover:bg-sky-50 text-[#0284C7] border-sky-300'
              }`}
            >
              {tr('CT Timeout', 'CT 暂停')}
            </button>
            <button
              type="button"
              data-testid="director-timeout-t"
              onClick={() => void triggerTacticalTimeout('T', 30)}
              className={`py-2 px-3 rounded-[10px] text-xs font-bold uppercase border transition-colors cursor-pointer ${
                timeoutState.isActive && timeoutState.callingSide === 'T'
                  ? 'bg-[#D97706] text-white border-[#D97706]'
                  : 'bg-[#F8FAFC] hover:bg-amber-50 text-[#D97706] border-amber-300'
              }`}
            >
              {tr('T Timeout', 'T 暂停')}
            </button>
            <button
              type="button"
              data-testid="director-tech-pause"
              onClick={() => void triggerTacticalTimeout('PAUSED', 0)}
              className={`py-2 px-3 rounded-[10px] text-xs font-bold uppercase border transition-colors cursor-pointer ${
                timeoutState.isActive && timeoutState.callingSide === 'PAUSED'
                  ? 'bg-rose-600 text-white border-rose-400'
                  : 'bg-[#F8FAFC] hover:bg-rose-100 text-rose-700 border-rose-300'
              }`}
            >
              {tr('Tech Pause', '技术暂停')}
            </button>
            <button
              type="button"
              data-testid="director-admin-pause"
              onClick={() => void triggerTacticalTimeout('ADMIN_PAUSE', 0)}
              className={`py-2 px-3 rounded-[10px] text-xs font-bold uppercase border transition-colors cursor-pointer ${
                timeoutState.isActive && timeoutState.callingSide === 'ADMIN_PAUSE'
                  ? 'bg-amber-500 text-[#0B0E14] border-amber-400'
                  : 'bg-[#F8FAFC] hover:bg-amber-100 text-amber-800 border-amber-300'
              }`}
            >
              {tr('Admin Pause', '裁判暂停')}
            </button>
            <button
              type="button"
              data-testid="director-timeout-stop"
              onClick={() => {
                void stopTacticalTimeout();
                updateOverlayFlags({ pauseBugMode: 'OFF', testMatchPausedPreview: false });
              }}
              className="py-2 px-3 rounded-[10px] text-xs font-bold uppercase bg-[#F8FAFC] hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
            >
              {tr('End Pause', '结束暂停')}
            </button>
          </div>

          <div className="pt-2.5 border-t border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                {tr('Lower-Third Pause Bug (Bottom-Left)', '左下角暂停角标')}
              </span>
              <span className="text-[11px] font-mono-tabular uppercase text-[#0284C7]">
                {overlayFlags.pauseBugMode && overlayFlags.pauseBugMode !== 'OFF'
                  ? overlayFlags.pauseBugMode.replace('_', ' ')
                  : tr('AUTO', '自动')}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {(
                [
                  { id: 'OFF', label: tr('Auto / Off', '自动 / 关闭') },
                  { id: 'TECH_PAUSE', label: tr('Tech Pause', '技术暂停') },
                  { id: 'TACTICAL_PAUSE', label: tr('Tactical Pause', '战术暂停') },
                  { id: 'ADMIN_PAUSE', label: tr('Admin Pause', '裁判暂停') },
                  { id: 'TIMEOUT', label: tr('Timeout', '暂停中') },
                ] as const
              ).map((opt) => {
                const active = (overlayFlags.pauseBugMode ?? 'OFF') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`director-pause-bug-${opt.id.toLowerCase()}`}
                    onClick={() => updateOverlayFlags({ pauseBugMode: opt.id })}
                    className={`py-1.5 px-2 rounded-[8px] text-[11px] font-bold uppercase border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? opt.id === 'OFF'
                          ? 'bg-slate-800 text-white border-slate-800'
                          : 'bg-[#FFE314] text-[#0B0E14] border-[#EAB308]'
                        : 'bg-[#F8FAFC] hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200">
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1.5 bg-[#F8FAFC] border border-slate-200 rounded-[8px] px-2.5 py-1">
                <span className="text-[11px] font-bold text-[#0284C7] tabular-nums">
                  CT {timeoutState.ctTimeoutsRemaining}/{timeoutState.maxTimeouts}
                </span>
                <button
                  type="button"
                  data-testid="director-timeout-ct-dec"
                  onClick={() =>
                    void setRemainingTimeoutsCount(
                      Math.max(0, timeoutState.ctTimeoutsRemaining - 1),
                      timeoutState.tTimeoutsRemaining,
                    )
                  }
                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0F172A] cursor-pointer"
                >
                  -
                </button>
                <button
                  type="button"
                  data-testid="director-timeout-ct-inc"
                  onClick={() =>
                    void setRemainingTimeoutsCount(
                      Math.min(timeoutState.maxTimeouts, timeoutState.ctTimeoutsRemaining + 1),
                      timeoutState.tTimeoutsRemaining,
                    )
                  }
                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0F172A] cursor-pointer"
                >
                  +
                </button>
              </div>

              <div className="inline-flex items-center gap-1.5 bg-[#F8FAFC] border border-slate-200 rounded-[8px] px-2.5 py-1">
                <span className="text-[11px] font-bold text-[#D97706] tabular-nums">
                  T {timeoutState.tTimeoutsRemaining}/{timeoutState.maxTimeouts}
                </span>
                <button
                  type="button"
                  data-testid="director-timeout-t-dec"
                  onClick={() =>
                    void setRemainingTimeoutsCount(
                      timeoutState.ctTimeoutsRemaining,
                      Math.max(0, timeoutState.tTimeoutsRemaining - 1),
                    )
                  }
                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0F172A] cursor-pointer"
                >
                  -
                </button>
                <button
                  type="button"
                  data-testid="director-timeout-t-inc"
                  onClick={() =>
                    void setRemainingTimeoutsCount(
                      timeoutState.ctTimeoutsRemaining,
                      Math.min(timeoutState.maxTimeouts, timeoutState.tTimeoutsRemaining + 1),
                    )
                  }
                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0F172A] cursor-pointer"
                >
                  +
                </button>
              </div>

              <div className="inline-flex items-center gap-1.5 bg-[#F8FAFC] border border-slate-200 rounded-[8px] px-2.5 py-1">
                <span className="text-[11px] font-bold text-slate-700 tabular-nums">
                  {tr('Circles', '暂停次数')} {timeoutState.maxTimeouts}
                </span>
                <button
                  type="button"
                  data-testid="director-timeout-max-dec"
                  onClick={() => {
                    const nextMax = Math.max(1, timeoutState.maxTimeouts - 1);
                    void setRemainingTimeoutsCount(
                      Math.min(nextMax, timeoutState.ctTimeoutsRemaining),
                      Math.min(nextMax, timeoutState.tTimeoutsRemaining),
                      nextMax,
                    );
                  }}
                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0F172A] cursor-pointer"
                >
                  -
                </button>
                <button
                  type="button"
                  data-testid="director-timeout-max-inc"
                  onClick={() => {
                    const nextMax = Math.min(6, timeoutState.maxTimeouts + 1);
                    const delta = nextMax - timeoutState.maxTimeouts;
                    void setRemainingTimeoutsCount(
                      Math.min(nextMax, timeoutState.ctTimeoutsRemaining + delta),
                      Math.min(nextMax, timeoutState.tTimeoutsRemaining + delta),
                      nextMax,
                    );
                  }}
                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0F172A] cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {[
                { idx: 0, label: tr('Slide 1: Economy', '卡片 1：经济') },
                { idx: 1, label: tr('Slide 2: Streak', '卡片 2：连胜') },
              ].map((slide) => {
                const selected = timeoutState.carouselSlideIndex === slide.idx;
                return (
                  <button
                    key={slide.idx}
                    type="button"
                    data-testid={`director-timeout-slide-${slide.idx}`}
                    onClick={() => void setTimeoutCarouselSlide(slide.idx)}
                    className={`px-2.5 py-1 rounded-[8px] text-[11px] font-bold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#D97706] text-white'
                        : 'bg-[#F8FAFC] border border-slate-200 text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {slide.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Card B: Wins The Round (WTR) Streak & Halftime CT/T Auto-Swap */}
        <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {tr('WTR Win-Streak & Halftime Side Swap', '连胜火焰与半场换边')}
            </h2>
            <button
              type="button"
              data-testid="director-fire-reset-all"
              onClick={resetWinStreaks}
              className="px-2.5 py-1 rounded-[8px] bg-[#F8FAFC] hover:bg-slate-200 border border-slate-200 text-[11px] font-semibold text-slate-700 uppercase transition-colors cursor-pointer"
            >
              {tr('Reset Streaks', '重置连胜')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex items-center justify-between gap-1.5 bg-[#F8FAFC] border border-slate-200 rounded-[10px] px-3 py-2">
              <span className="text-[11px] font-bold text-[#0284C7] uppercase truncate tabular-nums">
                {hydratedTeamA.meta.shortName || 'Team A'} ({matchConfig.teamAWinStreak ?? 0}W)
              </span>
              <div className="flex items-center gap-1">
                {[0, 5, 7, 10].map((streakVal) => (
                  <button
                    key={`a-${streakVal}`}
                    type="button"
                    data-testid={`director-fire-team-a-${streakVal}`}
                    onClick={() => setTeamWinStreak('A', streakVal)}
                    className={`px-2 py-1 rounded-[6px] text-[11px] font-mono-tabular font-bold transition-colors cursor-pointer ${
                      (matchConfig.teamAWinStreak ?? 0) === streakVal
                        ? streakVal >= 5
                          ? 'bg-[#D97706] text-white'
                          : 'bg-slate-200 text-[#0F172A]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {streakVal === 0 ? '0' : `${streakVal}W`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-1.5 bg-[#F8FAFC] border border-slate-200 rounded-[10px] px-3 py-2">
              <span className="text-[11px] font-bold text-[#D97706] uppercase truncate tabular-nums">
                {hydratedTeamB.meta.shortName || 'Team B'} ({matchConfig.teamBWinStreak ?? 0}W)
              </span>
              <div className="flex items-center gap-1">
                {[0, 5, 7, 10].map((streakVal) => (
                  <button
                    key={`b-${streakVal}`}
                    type="button"
                    data-testid={`director-fire-team-b-${streakVal}`}
                    onClick={() => setTeamWinStreak('B', streakVal)}
                    className={`px-2 py-1 rounded-[6px] text-[11px] font-mono-tabular font-bold transition-colors cursor-pointer ${
                      (matchConfig.teamBWinStreak ?? 0) === streakVal
                        ? streakVal >= 5
                          ? 'bg-[#D97706] text-white'
                          : 'bg-slate-200 text-[#0F172A]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {streakVal === 0 ? '0' : `${streakVal}W`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            data-testid="director-on-fire-vfx-status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-amber-200 bg-amber-50/50 px-3 py-1.5 text-[11px]"
          >
            <div className="flex items-center gap-1.5 text-[#0F172A] min-w-0">
              <Flame className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
              <span className="font-semibold uppercase tracking-wide text-[10.5px] text-amber-900">
                {tr('Logo Header VFX:', '队标火焰特效：')}
              </span>
              <span className="truncate font-mono text-[11px] text-[#475569]">
                {branding.onFireVideoUrl
                  ? branding.onFireVideoFileName || branding.onFireVideoUrl
                  : tr('Built-in SVG Flames (set video in Theme & Branding)', '内置 SVG 火焰（可在主题与品牌中设置视频）')}
              </span>
            </div>
            <span className="shrink-0 font-mono text-[10.5px] font-bold uppercase text-emerald-700">
              {branding.onFireChromaKey?.enabled === false
                ? tr('Chroma Off', '抠像关闭')
                : `${tr('Chroma', '抠像')} ${branding.onFireChromaKey?.keyColor ?? '#00FF00'}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200">
            <div className="flex items-center gap-2 bg-[#F8FAFC] border border-slate-200 rounded-[10px] px-2.5 py-1.5">
              <span className="text-[11px] font-semibold text-[#475569] uppercase">
                {tr('Auto Halftime Swap:', '自动半场换边：')}
              </span>
              <span className="text-[11px] font-bold text-[#0284C7]">
                {audioConfig.halftimeFormat === 'CSGO_MR15'
                  ? tr('CS:GO MR15 (After R15)', 'CS:GO MR15（第 15 回合后）')
                  : tr('CS2 MR12 (After R12)', 'CS2 MR12（第 12 回合后）')}
              </span>
            </div>

            <button
              type="button"
              data-testid="director-swap-sides-btn"
              onClick={swapSides}
              title={
                swapSidesHotkeyLabel && swapSidesHotkeyLabel !== 'Unbound'
                  ? `${ui.director.swapSidesBtn} (${swapSidesHotkeyLabel})`
                  : ui.director.swapSidesBtn
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>{ui.director.swapSidesBtn}</span>
              {swapSidesHotkeyLabel && swapSidesHotkeyLabel !== 'Unbound' && (
                <kbd className="ml-0.5 rounded bg-white/20 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold leading-none text-white">
                  {swapSidesHotkeyLabel}
                </kbd>
              )}
            </button>
          </div>
        </section>

        {/* Card C: Scene Graphics Overrides */}
        <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
            {tr('Scene Graphics', '场景图形控制')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Standings / Bracket Toggle + Bracket Mode */}
            <div className="p-2.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2">
              <span className="block text-[11px] font-semibold text-[#475569] uppercase">
                {tr('Standings View', '积分榜视图')}
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(['STANDINGS', 'BRACKET'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`standings-mode-${mode.toLowerCase()}`}
                    onClick={() => updateSceneSettings({ standingsViewMode: mode })}
                    className={`py-1.5 rounded-[8px] text-[11px] font-bold transition-colors cursor-pointer ${
                      sceneSettings.standingsViewMode === mode
                        ? 'bg-[#D97706] text-white'
                        : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {mode === 'STANDINGS' ? tr('Table', '积分表') : tr('Bracket', '对阵图')}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                {([
                  { id: 'ROUND_ROBIN_MATRIX', label: ui.tournament.bracketModesShort.roundRobinMatrix },
                  { id: 'GSL', label: ui.tournament.bracketModesShort.gsl },
                  { id: 'SINGLE_ELIM_4', label: ui.tournament.bracketModesShort.singleElim4 },
                  { id: 'SINGLE_ELIM_8', label: ui.tournament.bracketModesShort.singleElim8 },
                  { id: 'DOUBLE_ELIM_8', label: ui.tournament.bracketModesShort.doubleElim8 },
                  { id: 'SWISS_8', label: ui.tournament.bracketModesShort.swiss8 },
                  { id: 'SWISS_16', label: ui.tournament.bracketModesShort.swiss16 },
                ] as const).map((bMode) => (
                  <button
                    key={bMode.id}
                    type="button"
                    data-testid={`director-bracket-mode-${bMode.id.toLowerCase()}`}
                    onClick={() => updateSceneSettings({ bracketMode: bMode.id })}
                    className={`py-1 px-1 rounded-[7px] text-[10px] font-bold transition-colors cursor-pointer truncate ${
                      (sceneSettings.bracketMode ?? 'SINGLE_ELIM_8') === bMode.id
                        ? 'bg-[#0284C7] text-white'
                        : 'bg-white shadow-sm text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {bMode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Player Spotlight Selector */}
            <div className="p-2.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 space-y-2">
              <label
                htmlFor="director-spotlight-player"
                className="block text-[11px] font-semibold text-[#475569] uppercase"
              >
                {tr('Player Stats', '选手聚焦')}
              </label>
              <div className="grid grid-cols-2 gap-1">
                <select
                  id="director-spotlight-player"
                  value={sceneSettings.spotlightSteamId64}
                  onChange={(e) => {
                    updateSceneSettings({
                      spotlightSteamId64: e.target.value,
                      spotlightWeaponKey: '',
                    });
                  }}
                  className="px-2 py-1.5 bg-white shadow-sm border border-slate-200 rounded-[8px] text-[11px] text-[#0F172A] focus:outline-none"
                >
                  <option value="">{tr('Auto', '自动')}</option>
                  {players.map((p) => (
                    <option key={p.steamId64} value={p.steamId64}>
                      {p.alias}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Spotlight Signature Weapon"
                  value={sceneSettings.spotlightWeaponKey}
                  onChange={(e) => updateSceneSettings({ spotlightWeaponKey: e.target.value })}
                  className="px-2 py-1.5 bg-white shadow-sm border border-slate-200 rounded-[8px] text-[11px] text-[#0F172A] focus:outline-none"
                >
                  <option value="">{tr('Auto Gun', '自动武器')}</option>
                  {SIGNATURE_WEAPON_OPTIONS.map((w) => (
                    <option key={w.key} value={w.key}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Match Win Banner Preview & Final Map Auto-Switch */}
            <div className="p-2.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#475569] uppercase">
                  {tr('Match Win Banner', '比赛获胜横幅')}
                </span>
                <span className="text-[10px] font-bold text-[#0284C7] uppercase">
                  {tr('5s → Split', '5秒 → 分屏')}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="director-test-match-win-banner-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testMatchWinBannerNonce: (overlayFlags.testMatchWinBannerNonce ?? 0) + 1,
                    })
                  }
                  className="flex-1 py-1.5 px-2.5 rounded-[8px] bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap"
                >
                  {tr('Test Match Win Banner', '测试获胜横幅')}
                </button>
                <button
                  type="button"
                  data-testid="director-clear-match-win-banner-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testMatchWinClearNonce: (overlayFlags.testMatchWinClearNonce ?? 0) + 1,
                    })
                  }
                  className="py-1.5 px-2 rounded-[8px] bg-white hover:bg-slate-200 border border-slate-200 text-slate-600 text-[11px] font-bold uppercase transition-colors cursor-pointer whitespace-nowrap"
                >
                  {tr('Reset', '重置')}
                </button>
              </div>
            </div>

            {/* Scorebar Round Win, Planting, Defusing, Point & Pause Simulation Previews */}
            <div className="col-span-full p-2.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#475569] uppercase">
                  {tr('Scorebar Callout & Pause Simulation', '记分牌提示与暂停模拟')}
                </span>
                <span className="text-[10px] font-bold text-[#475569] uppercase tabular-nums">
                  {overlayFlags.testRoundWinPreview === 'left'
                    ? tr('Active: Left Win', '模拟中：左侧获胜')
                    : overlayFlags.testRoundWinPreview === 'right'
                    ? tr('Active: Right Win', '模拟中：右侧获胜')
                    : overlayFlags.testPlantingPreview
                    ? tr('Active: T Planting', '模拟中：T 下包')
                    : overlayFlags.testDefusingPreview
                    ? tr('Active: CT Defusing', '模拟中：CT 拆包')
                    : overlayFlags.testMatchPausedPreview
                    ? tr('Active: Match Paused', '模拟中：比赛暂停')
                    : overlayFlags.testMatchPointPreview
                    ? `${tr('Active', '模拟中')}: ${overlayFlags.testMatchPointPreview} POINT (${(
                        overlayFlags.testMatchPointSidePreview ?? 'left'
                      ).toUpperCase()})`
                    : overlayFlags.testPlayersAlivePreview
                    ? tr(
                        `Active: ${overlayFlags.testPlayersAlivePreview.left} vs ${overlayFlags.testPlayersAlivePreview.right} Alive`,
                        `模拟中：${overlayFlags.testPlayersAlivePreview.left} vs ${overlayFlags.testPlayersAlivePreview.right} 存活`,
                      )
                    : tr('Live Telemetry', '实时遥测')}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                <button
                  type="button"
                  data-testid="director-test-round-win-left-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testRoundWinPreview:
                        overlayFlags.testRoundWinPreview === 'left' ? null : 'left',
                      testMatchPausedPreview: false,
                      testPlantingPreview: false,
                      testDefusingPreview: false,
                      testMatchPointPreview: null,
                    })
                  }
                  className={`py-1.5 px-2.5 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                    overlayFlags.testRoundWinPreview === 'left'
                      ? 'bg-[#0284C7] border-[#0284C7] text-white'
                      : 'bg-white hover:bg-sky-50 border-slate-200 text-[#0F172A]'
                  }`}
                >
                  {tr('Test Round Win (Left)', '测试回合胜利（左）')}
                </button>
                <button
                  type="button"
                  data-testid="director-test-round-win-right-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testRoundWinPreview:
                        overlayFlags.testRoundWinPreview === 'right' ? null : 'right',
                      testMatchPausedPreview: false,
                      testPlantingPreview: false,
                      testDefusingPreview: false,
                      testMatchPointPreview: null,
                    })
                  }
                  className={`py-1.5 px-2.5 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                    overlayFlags.testRoundWinPreview === 'right'
                      ? 'bg-[#D97706] border-[#D97706] text-white'
                      : 'bg-white hover:bg-amber-50 border-slate-200 text-[#0F172A]'
                  }`}
                >
                  {tr('Test Round Win (Right)', '测试回合胜利（右）')}
                </button>
                <button
                  type="button"
                  data-testid="director-test-planting-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testPlantingPreview: !overlayFlags.testPlantingPreview,
                      testDefusingPreview: false,
                      testRoundWinPreview: null,
                      testMatchPausedPreview: false,
                      testMatchPointPreview: null,
                    })
                  }
                  className={`py-1.5 px-2.5 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                    overlayFlags.testPlantingPreview
                      ? 'bg-[#D97706] border-[#D97706] text-white'
                      : 'bg-white hover:bg-amber-50 border-slate-200 text-[#0F172A]'
                  }`}
                >
                  {tr('Test Planting (T)', '测试下包（T）')}
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="director-test-defusing-btn"
                    onClick={() =>
                      updateOverlayFlags({
                        testDefusingPreview: !overlayFlags.testDefusingPreview,
                        testPlantingPreview: false,
                        testRoundWinPreview: null,
                        testMatchPausedPreview: false,
                        testMatchPointPreview: null,
                      })
                    }
                    className={`flex-1 py-1.5 px-2.5 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                      overlayFlags.testDefusingPreview
                        ? 'bg-[#0284C7] border-[#0284C7] text-white'
                        : 'bg-white hover:bg-sky-50 border-slate-200 text-[#0F172A]'
                    }`}
                  >
                    {tr('Test Defusing (CT)', '测试拆包（CT）')}
                  </button>
                  <button
                    type="button"
                    data-testid="director-test-defusing-kit-btn"
                    title={tr('Toggle Defuse Kit icon on CT Defusing simulation', '切换 CT 拆包模拟时的拆弹器图标')}
                    onClick={() =>
                      updateOverlayFlags({
                        testDefusingHasKitPreview: !overlayFlags.testDefusingHasKitPreview,
                      })
                    }
                    className={`py-1.5 px-2 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                      overlayFlags.testDefusingHasKitPreview
                        ? 'bg-cyan-600 border-cyan-600 text-white'
                        : 'bg-white hover:bg-cyan-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    {tr('Kit', '拆弹器')}
                  </button>
                </div>
                <button
                  type="button"
                  data-testid="director-test-match-paused-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testMatchPausedPreview: !overlayFlags.testMatchPausedPreview,
                      testRoundWinPreview: null,
                      testPlantingPreview: false,
                      testDefusingPreview: false,
                      testMatchPointPreview: null,
                    })
                  }
                  className={`py-1.5 px-2.5 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                    overlayFlags.testMatchPausedPreview
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'bg-white hover:bg-rose-50 border-slate-200 text-[#0F172A]'
                  }`}
                >
                  {tr('Test Match Paused', '测试比赛暂停')}
                </button>
                <button
                  type="button"
                  data-testid="director-test-point-wing-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testMatchPointSidePreview:
                        (overlayFlags.testMatchPointSidePreview ?? 'left') === 'left'
                          ? 'right'
                          : 'left',
                    })
                  }
                  className={`py-1.5 px-2.5 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                    (overlayFlags.testMatchPointSidePreview ?? 'left') === 'right'
                      ? 'bg-[#D97706] border-[#D97706] text-white'
                      : 'bg-[#0284C7] border-[#0284C7] text-white'
                  }`}
                >
                  {tr('Point Wing', '赛点侧翼')}:{' '}
                  {(overlayFlags.testMatchPointSidePreview ?? 'left') === 'right'
                    ? tr('Right', '右侧')
                    : tr('Left', '左侧')}
                </button>
                {(
                  [
                    { key: 'MAP', label: tr('Map Point', '图点') },
                    { key: 'MATCH', label: tr('Match Point', '赛点') },
                    { key: 'SERIES', label: tr('Series Point', '系列赛点') },
                    { key: 'CHAMPIONSHIP', label: tr('Championship Point', '冠军点') },
                  ] as const
                ).map((pt) => {
                  const active = overlayFlags.testMatchPointPreview === pt.key;
                  const isRight = (overlayFlags.testMatchPointSidePreview ?? 'left') === 'right';
                  return (
                    <button
                      key={pt.key}
                      type="button"
                      data-testid={`director-test-point-${pt.key.toLowerCase()}-btn`}
                      onClick={() =>
                        updateOverlayFlags({
                          testMatchPointPreview: active ? null : pt.key,
                          testRoundWinPreview: null,
                          testPlantingPreview: false,
                          testDefusingPreview: false,
                          testMatchPausedPreview: false,
                        })
                      }
                      className={`py-1.5 px-2.5 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? isRight
                            ? 'bg-[#D97706] border-[#D97706] text-white'
                            : 'bg-[#0284C7] border-[#0284C7] text-white'
                          : 'bg-white hover:bg-slate-100 border-slate-200 text-[#0F172A]'
                      }`}
                    >
                      {pt.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-testid="director-test-players-alive-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testPlayersAlivePreview: getNextPlayersAliveTestPreview(
                        overlayFlags.testPlayersAlivePreview,
                      ),
                    })
                  }
                  className={`py-1.5 px-2.5 rounded-[8px] border text-[11px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    overlayFlags.testPlayersAlivePreview
                      ? 'bg-[#0284C7] border-[#0284C7] text-white'
                      : 'bg-white hover:bg-sky-50 border-slate-200 text-[#0F172A]'
                  }`}
                >
                  {overlayFlags.testPlayersAlivePreview
                    ? `${tr('Test Alive', '测试存活')} (${overlayFlags.testPlayersAlivePreview.left}v${overlayFlags.testPlayersAlivePreview.right})`
                    : tr('Test Players Alive', '测试存活人数')}
                </button>
                <button
                  type="button"
                  data-testid="director-reset-scorebar-preview-btn"
                  onClick={() =>
                    updateOverlayFlags({
                      testRoundWinPreview: null,
                      testMatchPausedPreview: false,
                      testPlantingPreview: false,
                      testDefusingPreview: false,
                      testMatchPointPreview: null,
                      testPlayersAlivePreview: null,
                    })
                  }
                  className="py-1.5 px-2.5 rounded-[8px] bg-white hover:bg-slate-200 border border-slate-200 text-slate-600 text-[11px] font-bold uppercase transition-colors cursor-pointer whitespace-nowrap"
                >
                  {tr('Clear Preview', '清除模拟')}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Card D: Auto-Director Rules */}
        <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0284C7]" />
            <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {tr('Auto-Director (GSI Triggers)', '自动导播（GSI 触发规则）')}
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2 p-2.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 cursor-pointer hover:border-slate-400">
              <input
                type="checkbox"
                checked={autoDirector.autoSwitchInGameOnRoundStart}
                onChange={(e) =>
                  updateAutoDirector({ autoSwitchInGameOnRoundStart: e.target.checked })
                }
                className="rounded border-slate-300 bg-white shadow-sm text-[#D97706]"
              />
              <span className="text-xs text-slate-700">{tr('In-Game HUD on Round Start', '回合开始时切回游戏内 HUD')}</span>
            </label>

            <label className="flex items-center gap-2 p-2.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 cursor-pointer hover:border-slate-400">
              <input
                type="checkbox"
                checked={autoDirector.autoSwitchMvpOnGameOver}
                onChange={(e) =>
                  updateAutoDirector({ autoSwitchMvpOnGameOver: e.target.checked })
                }
                className="rounded border-slate-300 bg-white shadow-sm text-[#D97706]"
              />
              <span className="text-xs text-slate-700">{tr('Post-Match MVP on Gameover', '比赛结束时切换单场 MVP')}</span>
            </label>

            <label className="flex items-center gap-2 p-2.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 cursor-pointer hover:border-slate-400">
              <input
                type="checkbox"
                data-testid="toggle-auto-winner-gameover"
                checked={autoDirector.autoSwitchWinnerOnGameOver}
                onChange={(e) =>
                  updateAutoDirector({ autoSwitchWinnerOnGameOver: e.target.checked })
                }
                className="rounded border-slate-300 bg-white shadow-sm text-[#D97706]"
              />
              <span className="text-xs text-slate-700">{tr('Final Map Score on Gameover', '比赛结束时切换单图终局比分')}</span>
            </label>

            <label className="flex items-center gap-2 p-2.5 rounded-[10px] bg-[#F8FAFC] border border-slate-200 cursor-pointer hover:border-slate-400">
              <input
                type="checkbox"
                data-testid="toggle-auto-choose-winner-mode"
                checked={autoDirector.autoChooseWinnerModeOnGameOver ?? true}
                onChange={(e) =>
                  updateAutoDirector({ autoChooseWinnerModeOnGameOver: e.target.checked })
                }
                className="rounded border-slate-300 bg-white shadow-sm text-[#D97706]"
              />
              <span className="text-xs text-slate-700">{tr('Auto-Tier Winner Mode', '自动分级胜者展示')}</span>
            </label>
          </div>
        </section>
      </div>
      )}

      {/* Deck 3: Broadcast Music Deck */}
      {activeDeck === 'music' && (
        <section
          data-testid="broadcast-music-deck"
          className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Music className="w-4 h-4 text-[#D97706] shrink-0" />
                <div>
                  <h2 className="text-lg font-semibold text-[#0F172A]">{ui.director.musicDeckTitle}</h2>
                  <p className="text-xs text-[#475569]">
                    {tr(
                      'Automatic phase-driven music playback synced live to OBS (/hud?obs=true).',
                      '按比赛阶段自动切换背景音乐，并实时同步到 OBS（/hud?obs=true）。',
                    )}
                  </p>
                </div>
              </div>
              <div
                data-testid="music-now-playing-summary"
                className="text-xs font-mono-tabular text-slate-700 text-right"
              >
                {currentPlayingTrack ? (
                  <span className="text-emerald-700">
                    {audioConfig.isPlaying ? '▶ ' : '⏸ '}
                    {(currentPlayingTrack.trackName ?? '').trim() || currentPlayingTrack.title}
                    {(currentPlayingTrack.trackAuthor ?? '').trim()
                      ? ` — ${(currentPlayingTrack.trackAuthor ?? '').trim()}`
                      : ''}
                  </span>
                ) : (
                  <span className="text-slate-500">{tr('No track selected', '未选择曲目')}</span>
                )}
              </div>
            </div>

            {/* Header Controls: Auto-Play Phase Tracks Toggle, Sequential / Shuffle Selector & Mute Local Preview (OBS Only) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-[#F8FAFC] border border-slate-200">
              {/* Auto-Play Phase Tracks Switch */}
              <button
                type="button"
                role="switch"
                aria-checked={audioConfig.autoPlayPhaseTracks}
                data-testid="toggle-auto-play-phase-tracks"
                onClick={() =>
                  updateAudioConfig({ autoPlayPhaseTracks: !audioConfig.autoPlayPhaseTracks })
                }
                className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  audioConfig.autoPlayPhaseTracks
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-[#F1F5F9] border-slate-200 text-[#475569] hover:border-slate-400'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    audioConfig.autoPlayPhaseTracks ? 'bg-emerald-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                      audioConfig.autoPlayPhaseTracks ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
                <span>{tr('Auto-Play Phase Tracks', '自动播放阶段音乐')}</span>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                    audioConfig.autoPlayPhaseTracks
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {audioConfig.autoPlayPhaseTracks ? ui.common.on : ui.common.off}
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {/* Sequential / Shuffle Selector */}
                <div
                  role="group"
                  aria-label="Track Selection Mode"
                  className="inline-flex items-center p-0.5 rounded-lg bg-white shadow-sm border border-slate-200"
                >
                  <button
                    type="button"
                    data-testid="music-mode-sequential"
                    aria-pressed={!audioConfig.shuffle}
                    onClick={() => updateAudioConfig({ shuffle: false })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      !audioConfig.shuffle
                        ? 'bg-[#D97706] text-white'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {tr('Sequential', '顺序播放')}
                  </button>
                  <button
                    type="button"
                    data-testid="music-mode-shuffle"
                    aria-pressed={audioConfig.shuffle}
                    onClick={() => updateAudioConfig({ shuffle: true })}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      audioConfig.shuffle
                        ? 'bg-[#0284C7] text-white'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    <Shuffle className="w-3 h-3" />
                    <span>{tr('Shuffle', '随机播放')}</span>
                  </button>
                </div>

                {/* Mute Local Preview (OBS Only) Toggle */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={audioConfig.muteLocalPreview}
                  data-testid="toggle-mute-local-preview"
                  onClick={() =>
                    updateAudioConfig({ muteLocalPreview: !audioConfig.muteLocalPreview })
                  }
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                    audioConfig.muteLocalPreview
                      ? 'bg-sky-50 border-sky-300 text-[#0369A1]'
                      : 'bg-[#F1F5F9] border-slate-200 text-[#475569] hover:border-slate-400'
                  }`}
                  title={tr(
                    'Mute local /hud browser tab so audio plays exclusively inside OBS Browser Source (/hud?obs=true) with zero echo',
                    '静音本地 /hud 浏览器标签页，仅在 OBS 浏览器源（/hud?obs=true）中播放音频，避免回音',
                  )}
                >
                  {audioConfig.muteLocalPreview ? (
                    <VolumeX className="w-3.5 h-3.5 text-[#0284C7]" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#475569]" />
                  )}
                  <span>{tr('Mute Local Preview (OBS Only)', '静音本地预览（仅 OBS 发声）')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Dynamic Music Categories (Built-In + Custom) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {effectiveMusicCategories.map((cat) => {
                const count = audioConfig.tracks.filter((t) => t.category === cat.id).length;
                const active = audioConfig.activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`music-cat-${cat.id}`}
                    onClick={() => selectMusicCategory(cat.id)}
                    title={`${cat.label} (${cat.scenes.length} assigned scene${cat.scenes.length === 1 ? '' : 's'})`}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#D97706] text-white border-[#D97706]'
                        : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {cat.shortLabel} ({count})
                    {cat.scenes.length > 0 ? ` · ${cat.scenes.length}s` : ''}
                  </button>
                );
              })}

              {!isAddingCategory && (
                <button
                  type="button"
                  data-testid="music-add-category-btn"
                  onClick={() => setIsAddingCategory(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 bg-white hover:border-[#0284C7] hover:text-[#0284C7] text-xs font-semibold text-slate-600 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tr('New Category', '新建分类')}</span>
                </button>
              )}
            </div>

            {isAddingCategory && (
              <form
                onSubmit={handleCreateMusicCategory}
                className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-[#F8FAFC] border border-slate-200"
              >
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                  data-testid="music-new-category-input"
                  placeholder={tr(
                    'New category name (e.g. Analyst Desk, Intermission Chill)...',
                    '新分类名称（如 评论席、中场轻松音乐）...',
                  )}
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="flex-1 min-w-[200px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
                <button
                  type="submit"
                  data-testid="music-new-category-submit"
                  disabled={!newCategoryName.trim()}
                  className="px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {tr('Create Category', '创建分类')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingCategory(false);
                    setNewCategoryName('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  {tr('Cancel', '取消')}
                </button>
              </form>
            )}
          </div>

          {/* Transport Bar */}
          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="music-play-pause-btn"
                onClick={toggleMusicPlayPause}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
              >
                {audioConfig.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{audioConfig.isPlaying ? tr('Pause', '暂停') : tr('Play', '播放')}</span>
              </button>

              <button
                type="button"
                onClick={playNextMusicTrack}
                className="flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] transition-colors"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>{tr('Next', '下一首')}</span>
              </button>

              <button
                type="button"
                onClick={() => updateAudioConfig({ loop: !audioConfig.loop })}
                className={`p-2 rounded-lg border transition-colors ${
                  audioConfig.loop
                    ? 'bg-sky-100 border-sky-300 text-[#0284C7]'
                    : 'bg-[#F1F5F9] border-slate-200 text-[#475569]'
                }`}
                title={tr('Loop Category', '循环播放当前分类')}
              >
                <Repeat className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => updateAudioConfig({ shuffle: !audioConfig.shuffle })}
                className={`p-2 rounded-lg border transition-colors ${
                  audioConfig.shuffle
                    ? 'bg-sky-100 border-sky-300 text-[#0284C7]'
                    : 'bg-[#F1F5F9] border-slate-200 text-[#475569]'
                }`}
                title={tr('Shuffle Category', '随机播放当前分类')}
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="music-fadeout-btn"
                onClick={triggerFadeOut2s}
                className="px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-semibold text-rose-700 transition-colors cursor-pointer"
              >
                {tr('Fade Out (2s)', '淡出（2秒）')}
              </button>

              <button
                type="button"
                data-testid="music-trigger-map-win-btn"
                onClick={triggerManualMapWin}
                className="px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-xs font-semibold text-amber-800 transition-colors cursor-pointer"
                title={tr(
                  'Fade-in Winner music immediately (and auto-switch OBS to Winner Scene after 1.5s if Auto: Winner Scene is ON)',
                  '立即淡入胜利音乐（若开启自动切换终局场景，将在 1.5 秒后切换 OBS 画面）',
                )}
              >
                {tr('Trigger Map Win', '触发单图胜利')}
              </button>
            </div>

            <div className="flex items-center gap-2 min-w-[160px]">
              {audioConfig.masterVolume === 0 ? (
                <VolumeX className="w-4 h-4 text-rose-600" />
              ) : (
                <Volume2 className="w-4 h-4 text-slate-700" />
              )}
              <input
                type="range"
                aria-label="Master Music Volume"
                min={0}
                max={100}
                value={Math.round(audioConfig.masterVolume * 100)}
                onChange={(e) => updateAudioConfig({ masterVolume: Number(e.target.value) / 100 })}
                className="w-28 accent-amber-500"
              />
              <span className="text-xs font-mono-tabular text-slate-700 w-9 text-right">
                {Math.round(audioConfig.masterVolume * 100)}%
              </span>
            </div>
          </div>

          {/* Multi-file Upload & URL Track Adder */}
          <div className="grid grid-cols-1 sm:grid-cols-[auto_minmax(0,1fr)] gap-3 items-center">
            <input
              ref={musicFilesInputRef}
              type="file"
              accept="audio/*,.mp3,.m4a,.wav,.ogg"
              multiple
              onChange={handleMusicFilesChange}
              className="hidden"
              data-testid="music-files-input"
            />
            <button
              type="button"
              disabled={isMediaUploading}
              onClick={() => musicFilesInputRef.current?.click()}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-60 border border-slate-200 text-xs font-semibold text-[#0F172A] transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-[#D97706]" />
              <span>
                {isMediaUploading
                  ? tr('Uploading to Server...', '正在上传到服务器...')
                  : tr('Upload Audio (.mp3 / .m4a / .wav)', '上传音频（.mp3 / .m4a / .wav）')}
              </span>
            </button>

            <form onSubmit={handleAddMusicUrl} autoComplete="off" className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                placeholder={ui.director.trackNamePlaceholder}
                value={newMusicTrackName}
                onChange={(e) => setNewMusicTrackName(e.target.value)}
                className="w-32 px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                placeholder={ui.director.trackAuthorPlaceholder}
                value={newMusicTrackAuthor}
                onChange={(e) => setNewMusicTrackAuthor(e.target.value)}
                className="w-32 px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                data-testid="music-url-input"
                placeholder={tr('Or paste audio / YouTube URL...', '或粘贴音频 / YouTube 链接...')}
                value={newMusicUrl}
                disabled={isConvertingMusicYoutube}
                onChange={(e) => {
                  setNewMusicUrl(e.target.value);
                  if (musicYoutubeFeedback) setMusicYoutubeFeedback(null);
                }}
                className="flex-1 min-w-[180px] px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7] disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isConvertingMusicYoutube || !newMusicUrl.trim()}
                data-testid="music-url-submit-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {isConvertingMusicYoutube ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{tr('Converting YouTube to audio...', '正在将 YouTube 转为音频...')}</span>
                  </>
                ) : isYouTubeUrl(newMusicUrl) ? (
                  <>
                    <Youtube className="w-3.5 h-3.5" />
                    <span>{tr('Convert & Add', '转换并添加')}</span>
                  </>
                ) : (
                  <span>{tr('Add', '添加')}</span>
                )}
              </button>
            </form>
          </div>

          {isConvertingMusicYoutube && (
            <div
              data-testid="music-youtube-converting-status"
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-sky-50 border border-sky-200 text-xs font-medium text-sky-900"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0284C7] shrink-0" />
              <span>Converting YouTube to audio... saving local file for instant native playback.</span>
            </div>
          )}

          {musicYoutubeFeedback && !isConvertingMusicYoutube && (
            <div
              data-testid={`music-youtube-feedback-${musicYoutubeFeedback.kind}`}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-medium ${
                musicYoutubeFeedback.kind === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {musicYoutubeFeedback.kind === 'error' ? (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                ) : (
                  <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                )}
                <span className="truncate">{musicYoutubeFeedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setMusicYoutubeFeedback(null)}
                className="text-[11px] font-semibold opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Tracklist with Per-Track Inline Metadata Editors, Category Reassignment + Explicit Save */}
          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {activeCategoryTracks.length === 0 ? (
              <div className="py-5 text-center rounded-lg bg-[#F8FAFC] border border-dashed border-slate-200 text-xs text-slate-500">
                {tr(`No tracks uploaded for ${activeCategoryDef?.label}.`, `当前分类「${activeCategoryDef?.label}」尚未上传曲目。`)}
              </div>
            ) : (
              activeCategoryTracks.map((trk) => (
                <MusicTrackRow
                  key={trk.id}
                  track={trk}
                  isSelected={trk.id === audioConfig.currentTrackId}
                  categories={effectiveMusicCategories}
                  onPlay={playMusicTrack}
                  onSave={(trackId, trackName, trackAuthor) =>
                    updateMusicTrack(
                      trackId,
                      {
                        title: trackName || trk.title,
                        trackName,
                        trackAuthor,
                      },
                      true,
                    )
                  }
                  onMoveCategory={(trackId, targetCategory) =>
                    updateMusicTrack(trackId, { category: targetCategory }, true)
                  }
                  onRemove={removeMusicTrack}
                />
              ))
            )}
          </div>

          {/* Per-Category Settings & Assigned Scene Group */}
          {activeCategoryDef && activeCategoryDef.id === 'TACTICAL_TIMEOUT' ? (
            <div
              data-testid="music-category-timeout-exclusive"
              className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs text-amber-950">
                <div className="font-bold uppercase tracking-wider text-amber-900">
                  {tr('Timeouts Only — Exclusive Audio Pool', '仅限暂停 — 专属曲库')}
                </div>
                <p className="text-[11px] text-amber-900/90">
                  {tr(
                    "Timeout tracks (timeout01, timeout02, timeout03) are reserved exclusively for active tactical timeouts. They start when a timeout is called, continue through the end of the next round's freezetime, then fade out smoothly over 0.5s — and are never assigned to broadcast scenes or pauses.",
                    '暂停曲目（timeout01、timeout02、timeout03）仅用于战术暂停期间：在呼叫暂停时自动起播，持续至下一回合冻结时间结束并在 0.5 秒内平滑淡出，不会分配给常规转播场景。',
                  )}
                </p>
              </div>
            </div>
          ) : activeCategoryDef ? (
            <div
              data-testid="music-category-scene-assignment"
              className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <Layers className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                    {tr(
                      `Assigned Scenes for "${activeCategoryDef.label}"`,
                      `「${activeCategoryDef.label}」关联的转播场景`,
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label="Rename active music category"
                    data-testid="music-rename-category-input"
                    value={categoryRenameDraft}
                    onChange={(e) => setCategoryRenameDraft(e.target.value)}
                    onBlur={() => {
                      const clean = categoryRenameDraft.trim();
                      if (clean && clean !== activeCategoryDef.label) {
                        updateMusicCategory(activeCategoryDef.id, { label: clean });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const clean = categoryRenameDraft.trim();
                        if (clean && clean !== activeCategoryDef.label) {
                          updateMusicCategory(activeCategoryDef.id, { label: clean });
                        }
                      }
                    }}
                    className="w-44 px-2.5 py-1 bg-white border border-slate-300 rounded text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />

                  <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      data-testid={`music-cat-autoplay-${activeCategoryDef.id}`}
                      checked={activeCategoryDef.autoPlayEnabled !== false}
                      onChange={(e) =>
                        updateMusicCategory(activeCategoryDef.id, {
                          autoPlayEnabled: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300 bg-white text-amber-500"
                    />
                    <span>{tr('Auto-Play on Scene', '切场自动播放')}</span>
                  </label>

                  {!isBuiltInMusicCategoryId(activeCategoryDef.id) && (
                    <button
                      type="button"
                      data-testid={`music-delete-category-${activeCategoryDef.id}`}
                      onClick={() => deleteMusicCategory(activeCategoryDef.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{tr('Delete Category', '删除分类')}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
                <span>
                  {tr(
                    'Switching live output onto any checked scene automatically crossfades into this category. Moving between scenes in the same group keeps playback uninterrupted.',
                    '主播出切换至已勾选的场景时会自动交叉淡入本分类音乐；在同一组场景之间切换则保持音乐无缝续播。',
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updateMusicCategory(activeCategoryDef.id, {
                        scenes: ['STARTING_SOON', 'HALFTIME_SCORE'],
                      })
                    }
                    className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:border-slate-400 text-[11px] font-medium text-slate-700 whitespace-nowrap cursor-pointer"
                  >
                    {tr('Standby & Halftime', '待机与半场')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateMusicCategory(activeCategoryDef.id, {
                        scenes: [
                          'MAP_VETO',
                          'MATCHUP_VS',
                          'TOURNAMENT_INFO',
                          'STANDINGS_BRACKET',
                          'PLAYER_STATS',
                          'TEAM_STATS',
                          'PLAYER_COMPARISON',
                          'MAP_COMPARISON',
                          'FIXTURES',
                          'ANNOUNCEMENT',
                        ],
                      })
                    }
                    className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:border-slate-400 text-[11px] font-medium text-slate-700 whitespace-nowrap cursor-pointer"
                  >
                    {tr('Pre-Match & Desk', '赛前与评论席')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateMusicCategory(activeCategoryDef.id, {
                        scenes: ['POST_MAP', 'POST_MATCH_MVP', 'MATCH_SUMMARY', 'THANKS_FOR_WATCHING'],
                      })
                    }
                    className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:border-slate-400 text-[11px] font-medium text-slate-700 whitespace-nowrap cursor-pointer"
                  >
                    {tr('Post-Match', '赛后')}
                  </button>
                  <button
                    type="button"
                    data-testid="music-scene-assign-all"
                    onClick={() =>
                      updateMusicCategory(activeCategoryDef.id, {
                        scenes: SCENE_OPTIONS.map((s) => s.id),
                      })
                    }
                    className="px-2 py-0.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-semibold text-amber-900 whitespace-nowrap cursor-pointer"
                  >
                    {tr('Assign All', '全选场景')}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateMusicCategory(activeCategoryDef.id, { scenes: [] })}
                    className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:border-rose-300 text-[11px] font-medium text-slate-600 hover:text-rose-700 whitespace-nowrap cursor-pointer"
                  >
                    {tr('Clear All', '清空')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-1.5">
                {SCENE_OPTIONS.map((sceneOpt) => {
                  const isAssignedHere = activeCategoryDef.scenes.includes(sceneOpt.id);
                  const ownerOther = !isAssignedHere
                    ? effectiveMusicCategories.find((c) => c.scenes.includes(sceneOpt.id))
                    : undefined;

                  return (
                    <button
                      key={sceneOpt.id}
                      type="button"
                      data-testid={`music-scene-assign-${sceneOpt.id}`}
                      aria-pressed={isAssignedHere}
                      onClick={() =>
                        toggleSceneForMusicCategory(activeCategoryDef.id, sceneOpt.id)
                      }
                      title={
                        isAssignedHere
                          ? `Remove ${sceneOpt.label} from ${activeCategoryDef.label}`
                          : ownerOther
                          ? `Move ${sceneOpt.label} from ${ownerOther.label} to ${activeCategoryDef.label}`
                          : `Assign ${sceneOpt.label} to ${activeCategoryDef.label}`
                      }
                      className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-[11px] transition-colors cursor-pointer ${
                        isAssignedHere
                          ? 'bg-amber-50 border-[#D97706] text-[#0F172A] font-semibold'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      <span className="truncate">{getSceneLabel(sceneOpt)}</span>
                      {isAssignedHere ? (
                        <Check className="w-3 h-3 text-[#D97706] shrink-0" />
                      ) : ownerOther ? (
                        <span className="text-[9px] font-medium text-slate-400 truncate max-w-[56px] shrink-0">
                          {ownerOther.shortLabel}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Auto-Trigger Rules Summary & Per-Event Overrides */}
          <div
            className={`space-y-2.5 pt-3 border-t border-slate-200 transition-opacity ${
              audioConfig.autoPlayPhaseTracks ? 'opacity-100' : 'opacity-45'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
              <span>
                {tr(
                  'Phase Automation: 1.2s ease-out fade-in · 1.75s–2.0s crossfade · Timeout Only (plays timeout01–03 during tactical timeouts through next freezetime, then 0.5s fade out) · Winner (auto music + optional 1.5s scene switch)',
                  '阶段自动化：1.2秒平滑淡入 · 1.75–2.0秒交叉淡化 · 仅限暂停（战术暂停期间播放 timeout01–03 至下一回合冻结结束，随后 0.5秒淡出）· 胜利时刻（自动起播音乐 + 可选 1.5秒后切换终局场景）',
                )}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="toggle-auto-stream-wait"
                  disabled={!audioConfig.autoPlayPhaseTracks}
                  checked={audioConfig.autoPlayOnStartingSoon}
                  onChange={(e) => updateAudioConfig({ autoPlayOnStartingSoon: e.target.checked })}
                  className="rounded border-slate-300 bg-white text-amber-500"
                />
                <span>{tr('Auto: Stream Wait / Break', '自动：开播等待 / 休息')}</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="toggle-auto-pre-match"
                  disabled={!audioConfig.autoPlayPhaseTracks}
                  checked={audioConfig.autoPlayOnPreMatch !== false}
                  onChange={(e) => updateAudioConfig({ autoPlayOnPreMatch: e.target.checked })}
                  className="rounded border-slate-300 bg-white text-amber-500"
                />
                <span>{tr('Auto: Pre-Match Desk', '自动：赛前评论席')}</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="toggle-auto-tactical-timeout"
                  disabled={!audioConfig.autoPlayPhaseTracks}
                  checked={audioConfig.autoPlayOnTimeout}
                  onChange={(e) => updateAudioConfig({ autoPlayOnTimeout: e.target.checked })}
                  className="rounded border-slate-300 bg-white text-amber-500"
                />
                <span>{tr('Auto: Tactical Timeout', '自动：战术暂停')}</span>
              </label>
              <label
                className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                title={tr(
                  'ON: Auto-switch OBS to Final Map Score 1.5s after map completion. OFF: Play Winner music while keeping the current scene untouched.',
                  '开启：单图结束 1.5 秒后自动切换至终局比分场景。关闭：仅播放胜利音乐，保持当前画面不变。',
                )}
              >
                <input
                  type="checkbox"
                  data-testid="toggle-auto-winner-scene"
                  checked={autoDirector.autoSwitchWinnerOnGameOver}
                  onChange={(e) =>
                    updateAutoDirector({ autoSwitchWinnerOnGameOver: e.target.checked })
                  }
                  className="rounded border-slate-300 bg-[#F1F5F9] text-amber-500"
                />
                <span>{tr('Auto: Final Map Score', '自动：单图终局比分')}</span>
              </label>
            </div>
          </div>
        </section>
      )}

      {/* Deck 4: Custom Uploaded Broadcast Stingers Only */}
      {activeDeck === 'stingers' && (
        <section className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#0284C7]" />
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A]">
                  {ui.director.stingersTitle}
                </h2>
                <p className="text-xs text-[#475569]">
                  {tr(
                    'Uses the silent built-in royal-blue ESL sweep stinger by default, or upload a custom transparent .webm, green-screen .mp4, or animated .gif stinger below to override it.',
                    '默认使用内置静音蓝光转场，也可在下方上传透明 .webm、绿幕 .mp4 或 .gif 动图转场进行替换。',
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Custom Uploaded Stinger Controls */}
          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#0284C7]">
                  {tr('Uploaded Custom Stinger (.webm / .mp4 / .gif)', '自定义上传转场（.webm / .mp4 / .gif）')}
                </div>
                <div className="text-[11px] font-mono-tabular text-[#475569] mt-0.5">
                  {hasUploadedCustomStinger
                    ? `${
                        isCustomStingerGifUrl(audioConfig.stingerVideoUrl)
                          ? tr('Animated GIF', 'GIF 动图')
                          : isAudioFileUrl(audioConfig.stingerVideoUrl)
                          ? tr('Audio', '音频')
                          : tr('Video', '视频')
                      } ${tr('ready', '就绪')} · ${tr('Cut-Point', '切换点')}: ${normalizeStingerCutPointMs(
                        audioConfig.stingerCutPointMs,
                      )}ms · ${tr('Duration', '时长')}: ${audioConfig.stingerDurationSec.toFixed(1)}s`
                    : tr(
                        'Using synced Broadcast Face-Off Stinger (/stinger.mp3 + /GAMEON.mp4 @ 16.0s -> 1.0s exit).',
                        '当前使用内置同步开场转场（/stinger.mp3 + /GAMEON.mp4 @ 16.0s -> 1.0s 退场）。',
                      )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[auto_minmax(0,1fr)] gap-3 items-center">
              <input
                ref={stingerFileInputRef}
                type="file"
                accept="video/webm,video/mp4,.gif,image/gif,video/*,audio/*,.mp3,.m4a,.wav,.ogg"
                onChange={handleStingerFileChange}
                className="hidden"
                data-testid="stinger-file-input"
              />
              <button
                type="button"
                onClick={() => stingerFileInputRef.current?.click()}
                className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#0284C7]" />
                <span>{tr('Upload Stinger (.webm / .mp4 / .gif / .mp3)', '上传转场素材（.webm / .mp4 / .gif / .mp3）')}</span>
              </button>

              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 min-w-0">
                <span className="text-xs font-mono-tabular text-slate-700 truncate">
                  {audioConfig.stingerFileName
                    ? `${tr('Uploaded', '已上传')}: ${audioConfig.stingerFileName}`
                    : audioConfig.stingerVideoUrl
                    ? `URL: ${audioConfig.stingerVideoUrl}`
                    : tr('No custom stinger file uploaded', '尚未上传自定义转场文件')}
                </span>
                {(audioConfig.stingerFileName || audioConfig.stingerVideoUrl) && (
                  <button
                    type="button"
                    data-testid="clear-custom-stinger-btn"
                    onClick={() => {
                      setStingerLocalFile(null);
                      setStingerUrlInput('');
                      setStingerYoutubeFeedback(null);
                    }}
                    className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 shrink-0 cursor-pointer"
                  >
                    {tr('Clear', '清除')}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px_160px] gap-3">
              <div>
                <label htmlFor="stinger-url-input" className="block text-xs font-medium text-[#475569] mb-1">
                  {tr('Or Custom Stinger URL (.webm / .mp4 / .gif / .mp3 / YouTube)', '或自定义转场链接（.webm / .mp4 / .gif / .mp3 / YouTube）')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="stinger-url-input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    disabled={isConvertingStingerYoutube}
                    placeholder={tr('https://example.com/stinger.webm or YouTube URL...', 'https://example.com/stinger.webm 或 YouTube 链接...')}
                    value={stingerUrlInput}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setStingerUrlInput(nextVal);
                      if (stingerYoutubeFeedback) setStingerYoutubeFeedback(null);
                      if (!isYouTubeUrl(nextVal)) {
                        setStingerVideoUrl(nextVal);
                      }
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text').trim();
                      if (isYouTubeUrl(pasted) && extractYouTubeVideoId(pasted)) {
                        e.preventDefault();
                        setStingerUrlInput(pasted);
                        void handleConvertStingerYouTube(pasted);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && isYouTubeUrl(stingerUrlInput)) {
                        e.preventDefault();
                        void handleConvertStingerYouTube(stingerUrlInput);
                      }
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7] disabled:opacity-60"
                  />
                  {(isYouTubeUrl(stingerUrlInput) || isConvertingStingerYoutube) && (
                    <button
                      type="button"
                      disabled={isConvertingStingerYoutube}
                      data-testid="stinger-convert-youtube-btn"
                      onClick={() => void handleConvertStingerYouTube(stingerUrlInput)}
                      className="inline-flex shrink-0 items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                    >
                      {isConvertingStingerYoutube ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{tr('Converting...', '转换中...')}</span>
                        </>
                      ) : (
                        <>
                          <Youtube className="w-3.5 h-3.5" />
                          <span>{tr('Convert Audio', '转换音频')}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                {isConvertingStingerYoutube && (
                  <div
                    data-testid="stinger-youtube-converting-status"
                    className="mt-2 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-xs font-medium text-sky-900"
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0284C7] shrink-0" />
                    <span>{tr('Converting YouTube to audio...', '正在将 YouTube 转为音频...')}</span>
                  </div>
                )}
                {stingerYoutubeFeedback && !isConvertingStingerYoutube && (
                  <div
                    data-testid={`stinger-youtube-feedback-${stingerYoutubeFeedback.kind}`}
                    className={`mt-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium ${
                      stingerYoutubeFeedback.kind === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {stingerYoutubeFeedback.kind === 'error' ? (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                      ) : (
                        <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                      )}
                      <span className="truncate">{stingerYoutubeFeedback.message}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStingerYoutubeFeedback(null)}
                      className="text-[11px] font-semibold opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
                    >
                      {tr('Dismiss', '关闭')}
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="stinger-duration-input" className="block text-xs font-medium text-[#475569] mb-1">
                  {tr('Duration (sec)', '时长（秒）')}
                </label>
                <input
                  id="stinger-duration-input"
                  type="number"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  step="0.1"
                  min={0}
                  value={audioConfig.stingerDurationSec}
                  onChange={(e) =>
                    updateAudioConfig({ stingerDurationSec: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label htmlFor="stinger-cut-point-input" className="block text-xs font-medium text-[#475569] mb-1">
                  {tr('Cut-Point (ms)', '切换点（毫秒）')}
                </label>
                <input
                  id="stinger-cut-point-input"
                  data-testid="stinger-cut-point-input"
                  type="number"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  step="50"
                  min={0}
                  max={15000}
                  value={audioConfig.stingerCutPointMs ?? 0}
                  onChange={(e) =>
                    updateAudioConfig({
                      stingerCutPointMs: normalizeStingerCutPointMs(Number(e.target.value)),
                    })
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="test-stinger-btn"
                onClick={triggerStingerNow}
                className="flex-1 min-w-[190px] py-2.5 px-4 rounded-lg border text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 bg-[#0284C7] hover:bg-[#0369A1] text-white border-sky-300 cursor-pointer"
              >
                <Zap className="w-4 h-4" />
                <span>
                  {hasUploadedCustomStinger
                    ? tr('Play Custom Stinger on /hud', '在 /hud 播放自定义转场')
                    : tr('Play Face-Off Stinger on /hud', '在 /hud 播放对阵开场转场')}
                </span>
              </button>
              {hasUploadedCustomStinger && (
                <button
                  type="button"
                  data-testid="fire-faceoff-stinger-btn"
                  onClick={() => triggerFaceOffStinger(0)}
                  className="py-2.5 px-3.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-xs font-bold uppercase tracking-wider text-amber-800 transition-colors cursor-pointer shrink-0"
                  title={tr('Fire synced Matchup Face-Off Stinger (/stinger.mp3 + /GAMEON.mp4)', '触发同步对阵开场转场（/stinger.mp3 + /GAMEON.mp4）')}
                >
                  {tr('Fire Face-Off Stinger', '播放对阵开场转场')}
                </button>
              )}
              <button
                type="button"
                data-testid="test-16s-drop-stinger-btn"
                onClick={() => triggerFaceOffStinger(16.0)}
                className="py-2.5 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 border border-emerald-500 text-xs font-bold uppercase tracking-wider text-white transition-colors cursor-pointer shrink-0"
                title={tr('Jump /stinger.mp3 straight to 16.0s drop to preview /GAMEON.mp4 + 2.0s -> 1.0s exit', '直接跳到 16.0 秒高潮点预览 /GAMEON.mp4 转场效果')}
              >
                {tr('Test 16s Drop', '测试 16 秒高潮点')}
              </button>
              <button
                type="button"
                data-testid="stop-stinger-audio-btn"
                onClick={() => stopStingerAudio(true)}
                className="py-2.5 px-3.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-semibold text-rose-700 transition-colors cursor-pointer shrink-0"
                title={tr('Fade out and stop stinger playback', '淡出并停止转场播放')}
              >
                {tr('Stop / Fade Audio', '停止 / 淡出音频')}
              </button>
            </div>
          </div>

          {/* Automatic Round-Start Stinger Cue (Custom Stinger Only) */}
          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#0F172A]">
                  {tr('Auto-Play Custom Stinger Before Live Round Start', '回合开打前自动播放自定义转场')}
                </div>
                <div className="text-[11px] text-[#475569] mt-0.5">
                  {tr(
                    'Requires an uploaded custom stinger above. Triggers during pistol-round freezetime so it finishes right as 0:00 goes live.',
                    '需先在上方上传自定义转场。将在手枪局冻结时间末尾自动触发，确保 0:00 正式开打时刚好结束。',
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                data-testid="toggle-pistol-round-stinger"
                checked={audioConfig.pistolRoundAutoStinger}
                onChange={(e) => {
                  updateAudioConfig({ pistolRoundAutoStinger: e.target.checked });
                }}
                className="rounded border-slate-300 bg-[#F1F5F9] text-[#D97706]"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 pt-2 border-t border-slate-200">
              <div>
                <label
                  htmlFor="pistol-stinger-mode"
                  className="block text-[11px] font-medium text-[#475569] mb-1"
                >
                  {tr('Auto-Sync Stinger Mode', '自动同步转场模式')}
                </label>
                <select
                  id="pistol-stinger-mode"
                  data-testid="select-pistol-stinger-mode"
                  value={audioConfig.pistolRoundStingerMode}
                  onChange={(e) =>
                    updateAudioConfig({
                      pistolRoundStingerMode: e.target.value as
                        | 'CUSTOM_STINGER'
                        | 'COUNTDOWN_SHOWTIME',
                    })
                  }
                  className="w-full px-3 py-2 bg-white shadow-sm border border-slate-300 rounded-lg text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                >
                  <option value="CUSTOM_STINGER">{tr('Uploaded Custom Stinger (Exact Lead-In)', '自定义上传转场（精确提前触发）')}</option>
                  <option value="COUNTDOWN_SHOWTIME">{tr('Countdown Showtime Video (Custom File)', '倒计时开场视频（自定义文件）')}</option>
                </select>
              </div>
            </div>

            <div
              data-testid="pistol-stinger-leadin-readout"
              className="text-[11px] font-mono-tabular text-[#0284C7]"
            >
              {hasUploadedCustomStinger && audioConfig.stingerDurationSec > 0
                ? tr(
                    `Calculated Lead-In: T - ${audioConfig.stingerDurationSec.toFixed(1)}s (fires at phase_ends_in ≤ ${audioConfig.stingerDurationSec.toFixed(1)}s -> live at 0:00)`,
                    `计算提前量：T - ${audioConfig.stingerDurationSec.toFixed(1)}s（在冻结剩余 ≤ ${audioConfig.stingerDurationSec.toFixed(1)}s 时触发 -> 0:00 准时开打）`,
                  )
                : tr(
                    'Upload a custom stinger (.webm / .mp4 / .gif) and set Duration > 0s to arm auto-sync.',
                    '请上传自定义转场（.webm / .mp4 / .gif）并设置时长 > 0 秒以启用自动同步。',
                  )}
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-200">
              <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-white border border-slate-200 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-[#0F172A]">
                    {tr('Enable Round 1 Intro Video Auto-Sync (0:05 Finish)', '启用第 1 回合开场视频自动同步（0:05 结束）')}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[#0284C7] mt-0.5">
                    {tr(
                      `Fires at phase_ends_in ≤ ${(audioConfig.stingerDurationSec + 5).toFixed(1)}s on Round 1 freezetime (when uploaded).`,
                      `第 1 回合冻结剩余 ≤ ${(audioConfig.stingerDurationSec + 5).toFixed(1)} 秒时自动触发（需已上传视频）。`,
                    )}
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="toggle-stinger-autosync"
                  checked={audioConfig.stingerAutoSync}
                  onChange={(e) => updateAudioConfig({ stingerAutoSync: e.target.checked })}
                  className="rounded border-slate-300 bg-white text-[#0284C7]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-white border border-slate-200 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-[#0F172A]">
                    {tr('Stinger Video Has Built-In Audio', '转场视频自带音轨')}
                  </div>
                  <div className="text-[11px] text-[#475569] mt-0.5">
                    {tr(
                      'Uncheck to mute embedded video audio (stinger overlays stay silent unless enabled).',
                      '取消勾选将静音视频内置音轨（默认仅在启用时播放声音）。',
                    )}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={audioConfig.stingerHasAudio}
                  onChange={(e) => updateAudioConfig({ stingerHasAudio: e.target.checked })}
                  className="rounded border-slate-300 bg-white text-[#0284C7]"
                />
              </label>
            </div>

            {!isCustomStingerGifUrl(audioConfig.stingerVideoUrl) && (
              <ChromaKeyControlsPanel
                label={audioConfig.stingerVideoUrl ? 'Custom Stinger' : 'GAMEON.mp4'}
                videoUrl={audioConfig.stingerVideoUrl || '/GAMEON.mp4'}
                config={audioConfig.stingerChromaKey}
                onChange={(next) => updateAudioConfig({ stingerChromaKey: next })}
                testIdPrefix="stinger"
              />
            )}
          </div>
        </section>
      )}

      {/* Deck 5: Break Countdown, Rotating Headlines, News Ticker & B-Roll */}
      {activeDeck === 'break' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Break Countdown & Rotating Headlines */}
        <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#0F172A]">
                {ui.director.breakBrollTitle}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                {tr(
                  'Configure countdown timer, headlines, and standby schedule visibility.',
                  '配置休息倒计时、轮播标题及待机赛程的显示状态。',
                )}
              </p>
            </div>
            <BreakCountdownClock
              timer={breakTimer}
              testId="director-timer-readout"
              className="font-mono-tabular text-3xl font-bold text-[#D97706] tabular-nums"
            />
          </div>

          {/* Quick Presets: Starting Soon | Intermission | Tech Break */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  id: 'START',
                  label: tr('Starting Soon', '即将开始'),
                  sub: 'SHOW STARTS IN',
                  defaultHeadline: 'BROADCAST STARTING SOON',
                },
                {
                  id: 'BREAK',
                  label: tr('Intermission', '中场休息'),
                  sub: 'NEXT MAP IN',
                  defaultHeadline: 'INTERMISSION — NEXT MAP COMING UP',
                },
                {
                  id: 'TECH_BREAK',
                  label: tr('Tech Break', '技术暂停'),
                  sub: 'TECH BREAK',
                  defaultHeadline: 'TECHNICAL PAUSE — WE WILL BE RIGHT BACK',
                },
              ] as const
            ).map((preset) => {
              const isSelected = (breakTimer.sceneMode ?? 'START') === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`break-preset-${preset.id.toLowerCase()}`}
                  onClick={() =>
                    updateBreakTimer({
                      sceneMode: preset.id,
                      statusLabel: preset.sub,
                      headline: preset.defaultHeadline,
                    })
                  }
                  className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#D97706] bg-amber-50 text-[#0F172A]'
                      : 'border-slate-200 bg-[#F8FAFC] text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <span className="text-xs font-bold">{preset.label}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#475569]">
                    {preset.sub}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Timer Controls */}
          <div className="flex flex-wrap items-end gap-3">
            <form onSubmit={handleApplyDuration} autoComplete="off" className="flex items-end gap-2">
              <div>
                <label htmlFor="timer-mins" className="block text-[11px] font-medium text-[#475569] mb-1">
                  {tr('Minutes', '分钟')}
                </label>
                <input
                  id="timer-mins"
                  type="number"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  min={0}
                  max={120}
                  value={minutesInput}
                  onChange={(e) => setMinutesInput(Math.max(0, Number(e.target.value)))}
                  className="w-20 px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label htmlFor="timer-secs" className="block text-[11px] font-medium text-[#475569] mb-1">
                  {tr('Seconds', '秒钟')}
                </label>
                <input
                  id="timer-secs"
                  type="number"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  min={0}
                  max={59}
                  value={secondsInput}
                  onChange={(e) => setSecondsInput(Math.max(0, Math.min(59, Number(e.target.value))))}
                  className="w-20 px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] border border-slate-200 transition-colors"
              >
                {tr('Set Time', '设定时间')}
              </button>
            </form>

            <div className="flex items-center gap-2 ml-auto">
              {breakTimer.isRunning ? (
                <button
                  type="button"
                  onClick={pauseBreakTimer}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D97706] text-white text-xs font-semibold hover:bg-[#B45309] transition-colors"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>{tr('Pause Timer', '暂停计时')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startBreakTimer}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{tr('Start Timer', '开始计时')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => resetBreakTimer()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] border border-slate-200 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{tr('Reset Timer', '重置计时')}</span>
              </button>
            </div>
          </div>

          {/* Countdown Status Label, Static Headline & Subtext */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="break-status-label" className="block text-xs font-medium text-[#475569] mb-1">
                {tr('Countdown Status Label', '倒计时状态标签')}
              </label>
              <DraftInput
                id="break-status-label"
                data-testid="break-status-label-input"
                type="text"
                placeholder="SHOW STARTS IN / NEXT MAP IN"
                value={breakTimer.statusLabel ?? ''}
                onValueChange={(val) => updateBreakTimer({ statusLabel: val })}
                className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
            </div>
            <div>
              <label htmlFor="break-headline" className="block text-xs font-medium text-[#475569] mb-1">
                {tr('Fallback Static Headline', '默认静态主标题')}
              </label>
              <DraftInput
                id="break-headline"
                type="text"
                value={breakTimer.headline}
                onValueChange={(val) => updateBreakTimer({ headline: val })}
                className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
            </div>
            <div>
              <label htmlFor="break-subtext" className="block text-xs font-medium text-[#475569] mb-1">
                {tr('Banner Subtext', '横幅副标题')}
              </label>
              <DraftInput
                id="break-subtext"
                type="text"
                value={breakTimer.subtext}
                onValueChange={(val) => updateBreakTimer({ subtext: val })}
                className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
            </div>
          </div>

          {/* Rotating Headlines List */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ListChecks className="w-4 h-4 text-[#D97706]" />
                  <h3 className="text-sm font-semibold text-[#0F172A]">{tr('Rotating Headlines', '轮播标题')}</h3>
                </div>
                <p className="text-xs text-[#475569] mt-0.5">
                  {tr('Add titles that cycle automatically on the break screen.', '添加在休息画面自动轮播展示的标题。')}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={breakTimer.autoRotateHeadlines}
                    onChange={(e) => updateBreakTimer({ autoRotateHeadlines: e.target.checked })}
                    className="rounded border-slate-300 bg-white text-amber-500 focus:ring-[#0284C7]/20"
                  />
                  <span>{tr('Auto-Rotate', '自动轮播')}</span>
                </label>

                <div className="flex items-center gap-1.5">
                  <label htmlFor="headline-cycle-sec" className="text-[11px] text-[#475569]">
                    {tr('Cycle (s):', '切换间隔 (秒)：')}
                  </label>
                  <input
                    id="headline-cycle-sec"
                    type="number"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    min={2}
                    max={60}
                    value={breakTimer.headlineCycleSeconds}
                    onChange={(e) =>
                      updateBreakTimer({
                        headlineCycleSeconds: Math.max(2, Number(e.target.value) || 6),
                      })
                    }
                    className="w-14 px-2 py-1 bg-[#F8FAFC] border border-slate-300 rounded text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {breakTimer.rotatingHeadlines.map((item, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="font-mono-tabular text-[11px] text-slate-500 w-5 text-right shrink-0">
                    {idx + 1}.
                  </span>
                  <DraftInput
                    type="text"
                    aria-label={`Rotating headline ${idx + 1}`}
                    value={item}
                    onValueChange={(val) => handleEditHeadline(idx, val)}
                    className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium text-[#0F172A] uppercase focus:outline-none focus:border-[#0284C7]"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveHeadline(idx)}
                    aria-label={`Remove headline ${idx + 1}`}
                    className="p-1.5 rounded-lg bg-[#F8FAFC] border border-slate-200 text-[#475569] hover:text-rose-700 hover:border-rose-300 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddHeadline} autoComplete="off" className="flex items-center gap-2">
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                placeholder={tr('Add rotating headline...', '添加轮播标题...')}
                value={newHeadline}
                onChange={(e) => setNewHeadline(e.target.value)}
                className="flex-1 px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-[#0F172A] placeholder:text-slate-500 focus:outline-none focus:border-[#0284C7]"
              />
              <button
                type="submit"
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr('Add Headline', '添加标题')}</span>
              </button>
            </form>
          </div>

          {/* Starting Soon Sidebar Schedule & Now Playing Toggles */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-[#F8FAFC] border border-slate-200 cursor-pointer hover:border-slate-400">
              <div>
                <div className="text-xs font-semibold text-[#0F172A]">{tr('Show "Now Playing" Panel', '显示「正在播放」音乐面板')}</div>
                <div className="text-[11px] text-[#475569] mt-0.5">
                  {tr(
                    'Display the Broadcast Music Deck track title and artist on the Starting Soon / Break scene.',
                    '在「即将开始 / 休息」场景中显示当前播放的曲名与歌手。',
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                data-testid="toggle-show-now-playing"
                checked={breakTimer.showNowPlaying !== false}
                onChange={(e) => updateBreakTimer({ showNowPlaying: e.target.checked })}
                className="rounded border-slate-300 bg-white text-amber-500 focus:ring-[#0284C7]/20"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-[#F8FAFC] border border-slate-200 cursor-pointer hover:border-slate-400">
              <div>
                <div className="text-xs font-semibold text-[#0F172A]">{tr("Show Today's Fixtures", '显示今日赛程')}</div>
                <div className="text-[11px] text-[#475569] mt-0.5">
                  {tr(
                    'Display same-day scheduled matches inside the Starting Soon right sidebar.',
                    '在「即将开始」场景右侧栏展示当日赛程列表。',
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                data-testid="toggle-show-today-fixtures"
                checked={breakTimer.showTodayFixtures}
                onChange={(e) => updateBreakTimer({ showTodayFixtures: e.target.checked })}
                className="rounded border-slate-300 bg-white text-amber-500 focus:ring-[#0284C7]/20"
              />
            </label>
          </div>
        </section>

        {/* News Ticker Feed & B-Roll Video Player */}
        <div className="space-y-6">
          {/* News Ticker Feed Editor */}
          <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Newspaper className="w-4 h-4 text-[#0284C7]" />
                <div>
                  <h2 className="text-lg font-semibold text-[#0F172A]">{tr('News Ticker', '滚动资讯条')}</h2>
                  <p className="text-xs text-[#475569]">
                    {tr('Add scrolling announcements shown beneath the break title.', '添加显示在休息画面底部的滚动通知。')}
                  </p>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={breakTimer.showTicker}
                  onChange={(e) => updateBreakTimer({ showTicker: e.target.checked })}
                  className="rounded border-slate-300 bg-white text-amber-500 focus:ring-[#0284C7]/20"
                />
                <span>{tr('Show Ticker', '显示滚动条')}</span>
              </label>
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {breakTimer.tickerItems.map((item, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="font-mono-tabular text-[11px] text-[#D97706] font-bold shrink-0">
                    //
                  </span>
                  <DraftInput
                    type="text"
                    aria-label={`Ticker item ${idx + 1}`}
                    value={item}
                    onValueChange={(val) => handleEditTickerItem(idx, val)}
                    className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveTickerItem(idx)}
                    aria-label={`Remove ticker item ${idx + 1}`}
                    className="p-1.5 rounded-lg bg-[#F8FAFC] border border-slate-200 text-[#475569] hover:text-rose-700 hover:border-rose-300 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddTickerItem} autoComplete="off" className="flex items-center gap-2">
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                placeholder={tr('Add live announcement or schedule update...', '添加实时公告或赛程更新...')}
                value={newTickerItem}
                onChange={(e) => setNewTickerItem(e.target.value)}
                className="flex-1 px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-[#0F172A] placeholder:text-slate-500 focus:outline-none focus:border-[#0284C7]"
              />
              <button
                type="submit"
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr('Add Item', '添加条文')}</span>
              </button>
            </form>
          </section>

          {/* Built-In B-Roll Video Playlist & OBS Cutout */}
          <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4">
            <BrollPlayerDeck />
          </section>
        </div>
      </div>
      )}
    </div>
  );
}
