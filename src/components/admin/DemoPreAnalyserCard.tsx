import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bomb,
  Camera,
  CheckCircle2,
  Clock,
  Crosshair,
  Eye,
  FileJson,
  Flame,
  Lock,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Wind,
  Zap,
} from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { MAP_DISPLAY_NAMES } from '../../utils/defaultData';
import { normalizeMapKey } from '../../utils/stagexLogic';
import {
  getFreezetimePresetsForMap,
  parseFreezetimeCameraCoords,
} from '../../utils/smartObserverEngine';
import { ensureRoundBroadcastAnalytics } from '../../utils/jsonTimelineAnalytics';
import type {
  DemoFightHeatBucket,
  DemoTimelineCut,
  DemoTimelineCutKind,
  DemoUtilityKind,
  DemoUtilityTimelineItem,
  DirectorTimeline,
} from '../../types/directorTimeline';

type AnalysisSubTab = 'CAMERA_CUTS' | 'FIGHT_HEATS' | 'UTILITY_TIMELINE';
type UtilityFilterKind = 'ALL' | DemoUtilityKind;

const CUT_KIND_STYLES: Record<DemoTimelineCutKind, { label: string; className: string }> = {
  FREEZETIME_CAM: {
    label: 'Freezetime Cam',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  QUEUED_CAM_ANGLE: {
    label: 'Queued Cam',
    className: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  OPENING_DUELIST: {
    label: 'Opening Duel',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  COMBAT_ENCOUNTER: {
    label: 'Combat',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  DEATH_FOLLOWUP: {
    label: 'Death Cut',
    className: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  OBJECTIVE_PLANT: {
    label: 'Bomb Plant',
    className: 'bg-yellow-50 text-yellow-900 border-yellow-300',
  },
  OBJECTIVE_DEFUSE: {
    label: 'Defuse',
    className: 'bg-cyan-50 text-cyan-800 border-cyan-300',
  },
  CLUTCH_LOCK: {
    label: 'Clutch Lock',
    className: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  IDLE_ROTATION: {
    label: 'Rotation',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const UTILITY_KIND_META: Record<
  DemoUtilityKind,
  {
    label: string;
    shortLabel: string;
    laneTitle: string;
    dotClass: string;
    badgeClass: string;
  }
> = {
  smoke: {
    label: 'Smoke',
    shortLabel: 'SMK',
    laneTitle: 'Smokes',
    dotClass: 'bg-slate-500 border-slate-700',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  flash: {
    label: 'Flashbang',
    shortLabel: 'FLS',
    laneTitle: 'Flashes',
    dotClass: 'bg-sky-400 border-sky-700',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  he: {
    label: 'HE Grenade',
    shortLabel: 'HE',
    laneTitle: 'HE Nades',
    dotClass: 'bg-emerald-500 border-emerald-700',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  molotov: {
    label: 'Molotov / Incendiary',
    shortLabel: 'MOL',
    laneTitle: 'Molotovs',
    dotClass: 'bg-orange-500 border-orange-700',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  blind: {
    label: 'Player Blinded',
    shortLabel: 'BLD',
    laneTitle: 'Blinds',
    dotClass: 'bg-amber-400 border-amber-700',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  bomb: {
    label: 'Bomb Objective',
    shortLabel: 'C4',
    laneTitle: 'Bomb / C4',
    dotClass: 'bg-rose-500 border-rose-700',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

const SWIMLANE_KINDS: DemoUtilityKind[] = ['smoke', 'flash', 'he', 'molotov', 'blind', 'bomb'];

function formatSourceFormatBadge(format?: DirectorTimeline['sourceFormat']): string {
  switch (format) {
    case 'parsed_demo_report':
      return 'Parsed Match Report JSON';
    case 'director_timeline':
      return 'Director Timeline JSON';
    case 'generic_events_json':
      return 'Events JSON';
    case 'demo_binary':
      return 'Demo Timeline';
    default:
      return 'Pre-Parsed JSON';
  }
}

function getHeatBarColorClass(score: number): string {
  if (score >= 78) return 'bg-rose-500 hover:bg-rose-600';
  if (score >= 52) return 'bg-orange-500 hover:bg-orange-600';
  if (score >= 28) return 'bg-amber-400 hover:bg-amber-500';
  if (score > 0) return 'bg-sky-400 hover:bg-sky-500';
  return 'bg-slate-200 hover:bg-slate-300';
}

function getHeatChipClass(score: number): string {
  if (score >= 78) return 'bg-rose-50 text-rose-700 border-rose-200';
  if (score >= 52) return 'bg-orange-50 text-orange-700 border-orange-200';
  if (score >= 28) return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function formatClockSec(sec: number): string {
  const safe = Number.isFinite(sec) ? sec : 0;
  if (safe < 0) return `FZ ${safe.toFixed(1)}s`;
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

export function DemoPreAnalyserCard() {
  const { players } = useStageX();
  const {
    config,
    updateConfig,
    decision,
    directorTimeline,
    demoAnalysisProgress,
    isAnalysingDemo,
    uploadAndAnalyseJsonFile,
    setRoundManualOverride,
    queueCamAngleCut,
    removeQueuedCamAngleCut,
    clearDirectorTimeline,
    fireDemoCutTest,
    specPlayer,
    isSendingCommand,
  } = useSmartObserver();
  const { t } = useTranslation();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedRoundNumber, setSelectedRoundNumber] = useState<number>(1);
  const [activeTab, setActiveTab] = useState<AnalysisSubTab>('CAMERA_CUTS');
  const [selectedHeatBucketIndex, setSelectedHeatBucketIndex] = useState<number | null>(null);
  const [utilityFilter, setUtilityFilter] = useState<UtilityFilterKind>('ALL');
  const [overridePlayerId, setOverridePlayerId] = useState<string>('');
  const [isSavingOverride, setIsSavingOverride] = useState(false);
  const [lastTestedCutId, setLastTestedCutId] = useState<string | null>(null);
  const [camPresetId, setCamPresetId] = useState<string>('');
  const [camLabel, setCamLabel] = useState<string>('');
  const [camCustomCoords, setCamCustomCoords] = useState<string>('');
  const [camTriggerSec, setCamTriggerSec] = useState<string>('-6.0');
  const [camReason, setCamReason] = useState<string>('');
  const [isQueueingCam, setIsQueueingCam] = useState(false);
  const [camNotice, setCamNotice] = useState<string | null>(null);
  const [removingCutId, setRemovingCutId] = useState<string | null>(null);

  const playerAliasMap = useMemo(
    () => new Map(players.map((p) => [p.steamId64, p.alias])),
    [players],
  );

  // Enrich rounds client-side on read so legacy timelines also show fight heats + utility timelines
  const enrichedRounds = useMemo(() => {
    if (!directorTimeline) return [];
    return directorTimeline.rounds.map((r) => ({
      ...r,
      ...ensureRoundBroadcastAnalytics(r),
    }));
  }, [directorTimeline]);

  useEffect(() => {
    if (enrichedRounds.length === 0) {
      setSelectedRoundNumber(1);
      return;
    }
    if (typeof decision.activeDemoRoundNumber === 'number') {
      const exists = enrichedRounds.some((r) => r.roundNumber === decision.activeDemoRoundNumber);
      if (exists) {
        setSelectedRoundNumber(decision.activeDemoRoundNumber);
        return;
      }
    }
    const stillExists = enrichedRounds.some((r) => r.roundNumber === selectedRoundNumber);
    if (!stillExists) {
      setSelectedRoundNumber(enrichedRounds[0].roundNumber);
    }
  }, [enrichedRounds, decision.activeDemoRoundNumber, selectedRoundNumber]);

  const activeRound = useMemo(() => {
    if (enrichedRounds.length === 0) return null;
    return (
      enrichedRounds.find((r) => r.roundNumber === selectedRoundNumber) ?? enrichedRounds[0]
    );
  }, [enrichedRounds, selectedRoundNumber]);

  useEffect(() => {
    if (!activeRound) {
      setOverridePlayerId('');
      setSelectedHeatBucketIndex(null);
      return;
    }
    if (activeRound.manualOverride?.targetSteamId64) {
      setOverridePlayerId(activeRound.manualOverride.targetSteamId64);
    } else if (activeRound.players.length > 0) {
      setOverridePlayerId(activeRound.players[0].steamId64);
    } else {
      setOverridePlayerId('');
    }
    const buckets = activeRound.fightHeat?.buckets ?? [];
    if (buckets.length > 0) {
      let hottestIdx = 0;
      for (let i = 1; i < buckets.length; i += 1) {
        if (buckets[i].heatScore > buckets[hottestIdx].heatScore) {
          hottestIdx = i;
        }
      }
      setSelectedHeatBucketIndex(hottestIdx);
    } else {
      setSelectedHeatBucketIndex(null);
    }
  }, [activeRound]);

  const activeMode = decision.activeObserverStrategy;
  const strategySetting = config.observerStrategy ?? 'AUTO';

  const timelineMapDisplay = useMemo(() => {
    if (!directorTimeline?.mapName) return t('demoPreNoLoaded');
    const key = normalizeMapKey(directorTimeline.mapName);
    return MAP_DISPLAY_NAMES[key] ?? directorTimeline.mapName;
  }, [directorTimeline?.mapName, t]);

  const mapCamPresets = useMemo(() => {
    if (!directorTimeline?.mapName) return [];
    return getFreezetimePresetsForMap(
      directorTimeline.mapName,
      config.customFreezetimePresets,
    );
  }, [directorTimeline?.mapName, config.customFreezetimePresets]);

  useEffect(() => {
    if (mapCamPresets.length === 0) return;
    if (camPresetId === '__custom__') return;
    const stillValid = mapCamPresets.some((p) => p.id === camPresetId);
    if (!stillValid) {
      setCamPresetId(mapCamPresets[0].id);
      setCamLabel(mapCamPresets[0].label);
    }
  }, [mapCamPresets, camPresetId]);

  const displayKillsCount = useMemo(() => {
    if (!directorTimeline) return 0;
    if (typeof directorTimeline.killsCount === 'number') {
      return directorTimeline.killsCount;
    }
    return enrichedRounds.reduce(
      (sum, r) => sum + r.events.filter((ev) => ev.kind === 'player_death').length,
      0,
    );
  }, [directorTimeline, enrichedRounds]);

  const displayUtilityCount = useMemo(() => {
    if (!directorTimeline) return 0;
    if (typeof directorTimeline.totalUtilityEvents === 'number') {
      return directorTimeline.totalUtilityEvents;
    }
    return enrichedRounds.reduce((sum, r) => sum + (r.utilityTimeline?.length ?? 0), 0);
  }, [directorTimeline, enrichedRounds]);

  const hottestRoundInfo = useMemo(() => {
    let best: { roundNumber: number; peakHeat: number } | null = null;
    for (const r of enrichedRounds) {
      const peak = r.fightHeat?.peakHeat ?? 0;
      if (!best || peak > best.peakHeat) {
        best = { roundNumber: r.roundNumber, peakHeat: peak };
      }
    }
    return best;
  }, [enrichedRounds]);

  const roundQuickMoments = useMemo(() => {
    if (!activeRound) return [] as Array<{ label: string; sec: number; reason: string }>;
    const moments: Array<{ label: string; sec: number; reason: string }> = [
      { label: 'Freeze -6s', sec: -6.0, reason: 'Freezetime establish shot' },
      { label: 'Live 0s', sec: 0.0, reason: 'Round live start' },
    ];
    if (activeRound.fightHeat && activeRound.fightHeat.peakHeat > 0) {
      const prePeak = Number(Math.max(0, activeRound.fightHeat.peakLiveSec - 2.5).toFixed(1));
      moments.push({
        label: `Peak Heat (${prePeak}s)`,
        sec: prePeak,
        reason: `Pre-position for R${activeRound.roundNumber} fight spike`,
      });
    }
    if (activeRound.utilityWaves && activeRound.utilityWaves.length > 0) {
      const firstWave = activeRound.utilityWaves[0];
      const preWave = Number(Math.max(0, firstWave.startLiveSec - 1.5).toFixed(1));
      moments.push({
        label: `${firstWave.teamSide ?? 'Util'} Wave (${preWave}s)`,
        sec: preWave,
        reason: firstWave.label,
      });
    }
    const bombPlant = activeRound.events.find((ev) => ev.kind === 'bomb_planted');
    if (bombPlant) {
      const plantSec = Number(Math.max(0, bombPlant.liveElapsedSec - 2.0).toFixed(1));
      moments.push({
        label: `Plant ${bombPlant.site || ''} (${plantSec}s)`.trim(),
        sec: plantSec,
        reason: `Bomb plant${bombPlant.site ? ` Site ${bombPlant.site}` : ''} angle`,
      });
    }
    return moments;
  }, [activeRound]);

  const activeHeatBuckets = activeRound?.fightHeat?.buckets ?? [];
  const selectedHeatBucket: DemoFightHeatBucket | null =
    selectedHeatBucketIndex !== null && activeHeatBuckets[selectedHeatBucketIndex]
      ? activeHeatBuckets[selectedHeatBucketIndex]
      : activeHeatBuckets[0] ?? null;

  const activeUtilityItems = useMemo(
    () => activeRound?.utilityTimeline ?? [],
    [activeRound?.utilityTimeline],
  );
  const filteredUtilityItems = useMemo(() => {
    if (utilityFilter === 'ALL') return activeUtilityItems;
    return activeUtilityItems.filter((item) => item.utilityType === utilityFilter);
  }, [activeUtilityItems, utilityFilter]);

  const utilityKindCounts = useMemo(() => {
    const counts: Record<DemoUtilityKind, number> = {
      smoke: 0,
      flash: 0,
      he: 0,
      molotov: 0,
      blind: 0,
      bomb: 0,
    };
    for (const item of activeUtilityItems) {
      counts[item.utilityType] = (counts[item.utilityType] ?? 0) + 1;
    }
    return counts;
  }, [activeUtilityItems]);

  const acceptJsonFile = (file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      setActionError('Select a pre-parsed .json file (StageX Demo Parser export, Director Timeline, or parsed match events JSON).');
      return;
    }
    setActionError(null);
    setSelectedFile(file);
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    acceptJsonFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    acceptJsonFile(file);
  };

  const handleAnalyseJson = async () => {
    setActionError(null);
    if (!selectedFile) {
      setActionError('Choose or drop a pre-parsed .json file first.');
      return;
    }
    const res = await uploadAndAnalyseJsonFile(selectedFile);
    if (!res.ok && res.error) {
      setActionError(res.error);
    }
  };

  const handleSaveOverride = async (targetSteamId64: string | null) => {
    if (!activeRound) return;
    setIsSavingOverride(true);
    setActionError(null);
    try {
      const res = await setRoundManualOverride(activeRound.roundNumber, targetSteamId64);
      if (!res.ok && res.error) {
        setActionError(res.error);
      }
    } finally {
      setIsSavingOverride(false);
    }
  };

  const handleTestFireCut = async (cut: DemoTimelineCut) => {
    setLastTestedCutId(cut.id);
    await fireDemoCutTest(cut);
  };

  const handleQuickQueueFromAnalytics = (triggerSec: number, reason: string) => {
    setCamTriggerSec(String(Number(Math.max(-15, triggerSec).toFixed(1))));
    setCamReason(reason);
    setActiveTab('CAMERA_CUTS');
    setCamNotice(`Pre-filled camera cue at ${formatClockSec(triggerSec)} — pick a preset and click Queue Cam.`);
  };

  const handleSpecPlayerFromAnalytics = async (
    playerName: string | null | undefined,
    steamId64: string | null | undefined,
  ) => {
    if (!activeRound) return;
    const matched = activeRound.players.find(
      (p) =>
        (steamId64 && p.steamId64 === steamId64) ||
        (playerName && p.name.toLowerCase() === playerName.toLowerCase()),
    );
    if (!matched) return;
    await specPlayer(matched.observerSlot, matched.name, matched.steamId64);
  };

  const handleQueueCamAngle = async () => {
    if (!activeRound) return;
    setActionError(null);
    setCamNotice(null);

    const parsedSec = Number(camTriggerSec);
    if (!Number.isFinite(parsedSec) || parsedSec < -30 || parsedSec > 300) {
      setActionError('Enter a trigger time between -30 and 300 seconds relative to live start.');
      return;
    }

    const selectedPreset =
      camPresetId === '__custom__'
        ? null
        : mapCamPresets.find((p) => p.id === camPresetId) ?? null;

    const rawArgs = selectedPreset ? selectedPreset.specGotoArgs : camCustomCoords;
    const cleanArgs = parseFreezetimeCameraCoords(rawArgs);
    if (!cleanArgs) {
      setActionError(
        'Enter valid coordinates ("x y z pitch yaw") or paste CS2 console `getpos` output.',
      );
      return;
    }

    const finalLabel = camLabel.trim() || selectedPreset?.label || 'Custom Cam Angle';
    setIsQueueingCam(true);
    try {
      const res = await queueCamAngleCut({
        roundNumber: activeRound.roundNumber,
        triggerAtLiveSec: parsedSec,
        label: finalLabel,
        specGotoArgs: cleanArgs,
        reason: camReason.trim() || 'Queued Camera Angle',
      });
      if (!res.ok) {
        setActionError(res.error || 'Failed to queue camera angle.');
      } else {
        setCamNotice(
          `Queued "${finalLabel}" on R${activeRound.roundNumber} at ${res.cut?.displayClock ?? `${parsedSec}s`}`,
        );
        setCamReason('');
      }
    } finally {
      setIsQueueingCam(false);
    }
  };

  const handleRemoveQueuedCut = async (cut: DemoTimelineCut) => {
    if (!activeRound) return;
    setActionError(null);
    setCamNotice(null);
    setRemovingCutId(cut.id);
    try {
      const res = await removeQueuedCamAngleCut(activeRound.roundNumber, cut.id);
      if (!res.ok && res.error) {
        setActionError(res.error);
      }
    } finally {
      setRemovingCutId(null);
    }
  };

  const handleClearTimeline = async () => {
    setActionError(null);
    setSelectedFile(null);
    const res = await clearDirectorTimeline();
    if (!res.ok && res.error) {
      setActionError(res.error);
    }
  };

  const progressError = actionError || demoAnalysisProgress.error;
  const swimlaneMaxSec = Math.max(
    15,
    activeRound?.liveDurationSec ?? 45,
    ...activeUtilityItems.map((u) => u.liveElapsedSec + 2),
  );

  return (
    <section
      data-testid="demo-pre-analyser-card"
      className="bg-white shadow-sm border border-slate-200 rounded-xl p-5 space-y-4"
    >
      {/* Header + Summary Badges + Strategy Toggle */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <FileJson className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
                {t('demoPreTitle')}
              </h2>
              <span
                data-testid="director-strategy-mode-badge"
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                  activeMode === 'PRE_SCRIPTED'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                    : 'bg-sky-50 text-sky-700 border-sky-300'
                }`}
              >
                <Radio className="w-3 h-3" />
                {activeMode === 'PRE_SCRIPTED' ? 'JSON TIMELINE ACTIVE' : 'LIVE REACTIVE'}
              </span>
              {directorTimeline?.sourceFormat && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                  {formatSourceFormatBadge(directorTimeline.sourceFormat)}
                </span>
              )}
              {typeof decision.demoClockSec === 'number' && activeMode === 'PRE_SCRIPTED' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono-tabular tabular-nums text-slate-700">
                  <Clock className="w-3 h-3 text-slate-500" />
                  Sync{' '}
                  {decision.demoClockSec >= 0
                    ? `+${decision.demoClockSec.toFixed(1)}s`
                    : `${decision.demoClockSec.toFixed(1)}s`}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{t('demoPreDesc')}</p>
          </div>
        </div>

        {/* Summary Metrics Badges */}
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Map
            </span>
            <span data-testid="demo-summary-map" className="font-bold text-[#0F172A]">
              {timelineMapDisplay}
            </span>
          </div>

          <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Rounds
            </span>
            <span
              data-testid="demo-summary-rounds"
              className="font-mono-tabular font-bold text-[#0F172A]"
            >
              {directorTimeline?.totalRounds ?? 0}
            </span>
          </div>

          <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Cuts
            </span>
            <span
              data-testid="demo-summary-cuts"
              className="font-mono-tabular font-bold text-[#0284C7]"
            >
              {directorTimeline?.totalCuts ?? 0}
            </span>
          </div>

          <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Utility
            </span>
            <span
              data-testid="demo-summary-utility"
              className="font-mono-tabular font-bold text-amber-700"
            >
              {displayUtilityCount}
            </span>
          </div>

          {hottestRoundInfo && hottestRoundInfo.peakHeat > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedRoundNumber(hottestRoundInfo.roundNumber);
                setActiveTab('FIGHT_HEATS');
              }}
              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 flex items-center gap-1.5 cursor-pointer"
              title="Jump to highest fight-heat round"
            >
              <Flame className="w-3.5 h-3.5 text-rose-600" />
              <span className="font-mono-tabular font-bold text-rose-700">
                Hot R{hottestRoundInfo.roundNumber} ({hottestRoundInfo.peakHeat})
              </span>
            </button>
          )}

          {directorTimeline && (
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              {(
                [
                  { id: 'AUTO', label: 'Auto' },
                  { id: 'PRE_SCRIPTED', label: 'JSON Timeline' },
                  { id: 'LIVE_REACTIVE', label: 'Live Reactive' },
                ] as const
              ).map((opt) => {
                const active = strategySetting === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`observer-strategy-${opt.id.toLowerCase()}`}
                    onClick={() => updateConfig({ observerStrategy: opt.id })}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {directorTimeline && (
            <button
              type="button"
              data-testid="demo-clear-timeline-btn"
              onClick={() => void handleClearTimeline()}
              title="Clear analysed JSON timeline and revert to Live Reactive mode"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('btnClear')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pre-Parsed JSON Upload Dropzone + Analyse Button */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-3.5 transition-colors flex flex-wrap items-center justify-between gap-3 ${
          isDragOver
            ? 'border-[#0284C7] bg-sky-50/70'
            : selectedFile
            ? 'border-emerald-300 bg-emerald-50/40'
            : 'border-slate-200 bg-slate-50/60'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          data-testid="json-file-input"
          onChange={handleFileSelected}
          className="hidden"
        />

        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            data-testid="json-choose-file-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isAnalysingDemo}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-[#0F172A] shrink-0 cursor-pointer shadow-xs"
          >
            <Upload className="w-3.5 h-3.5 text-[#0284C7]" />
            <span>Upload Pre-Parsed .json</span>
          </button>

          <div className="min-w-0">
            {selectedFile ? (
              <div className="text-xs font-semibold text-[#0F172A] truncate">
                {selectedFile.name}{' '}
                <span className="font-mono-tabular tabular-nums text-slate-500 font-normal">
                  ({(selectedFile.size / 1024).toFixed(1)} KB)
                </span>
              </div>
            ) : (
              <div className="text-xs font-medium text-slate-600">
                Drop a pre-parsed match <code className="font-mono text-[#0F172A]">.json</code>{' '}
                here — supports StageX Demo Parser reports, Director Timelines, and parsed
                CS2/CS:GO event JSONs.
              </div>
            )}
            <div className="text-[11px] text-slate-400">
              Extracts scheduled F11 camera cuts, 3-second fight heat maps, and multi-lane utility
              execute timelines.
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="json-analyse-btn"
          disabled={isAnalysingDemo || !selectedFile}
          onClick={() => void handleAnalyseJson()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-bold transition-colors shrink-0 cursor-pointer"
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>{isAnalysingDemo ? 'Analysing JSON...' : 'Analyse JSON'}</span>
        </button>
      </div>

      {/* Progress Bar & Status */}
      {(isAnalysingDemo || demoAnalysisProgress.status === 'READY' || progressError) && (
        <div className="space-y-1.5">
          {isAnalysingDemo && (
            <div className="space-y-1" data-testid="demo-analysis-progress">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
                <span>{demoAnalysisProgress.stageLabel}</span>
                <span className="font-mono-tabular tabular-nums font-bold text-[#0284C7]">
                  {demoAnalysisProgress.progressPct}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-[#0284C7] transition-all duration-200"
                  style={{ width: `${Math.max(2, demoAnalysisProgress.progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {!isAnalysingDemo && demoAnalysisProgress.status === 'READY' && directorTimeline && (
            <div className="space-y-1.5">
              <div
                data-testid="demo-analysis-ready-bar"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    <span className="font-bold">{directorTimeline.fileName}</span> ·{' '}
                    <span className="font-mono-tabular tabular-nums">
                      {directorTimeline.tickRate} tick
                    </span>{' '}
                    ·{' '}
                    <span className="font-mono-tabular tabular-nums">
                      {directorTimeline.totalRounds} rounds
                    </span>{' '}
                    ·{' '}
                    <span className="font-mono-tabular tabular-nums">
                      {displayKillsCount} kills
                    </span>{' '}
                    ·{' '}
                    <span className="font-mono-tabular tabular-nums">
                      {displayUtilityCount} utility
                    </span>{' '}
                    ·{' '}
                    <span className="font-mono-tabular tabular-nums">
                      {directorTimeline.totalCuts} cuts
                    </span>
                  </span>
                </div>
                <span className="text-[11px] text-emerald-700 font-medium">
                  {config.mode === 'AUTO'
                    ? 'Auto-Switch armed — timeline cuts sync automatically during live playback'
                    : 'Switch Smart Observer to Auto-Switch to fire timeline cuts automatically'}
                </span>
              </div>
              {directorTimeline.parserWarning && (
                <div
                  data-testid="demo-parser-warning"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900"
                >
                  {directorTimeline.parserWarning}
                </div>
              )}
            </div>
          )}

          {progressError && (
            <div
              data-testid="demo-analysis-error"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {progressError}
            </div>
          )}
        </div>
      )}

      {/* Interactive Round-by-Round Analyser */}
      {directorTimeline && enrichedRounds.length > 0 && activeRound && (
        <div
          data-testid="demo-round-timeline"
          className="border-t border-slate-100 pt-4 space-y-3"
        >
          {/* Round Selector Strip + Round Target Lock */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 max-w-full">
              {enrichedRounds.map((r) => {
                const isSelected = r.roundNumber === activeRound.roundNumber;
                const isLiveRound = decision.activeDemoRoundNumber === r.roundNumber;
                const isLocked = Boolean(r.manualOverride);
                const peakHeat = r.fightHeat?.peakHeat ?? 0;
                return (
                  <button
                    key={r.roundNumber}
                    type="button"
                    data-testid={`demo-round-tab-${r.roundNumber}`}
                    onClick={() => setSelectedRoundNumber(r.roundNumber)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-mono-tabular tabular-nums font-bold transition-colors shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F172A] border-[#0F172A] text-white'
                        : isLiveRound
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>R{r.roundNumber}</span>
                    <span
                      className={`text-[10px] font-normal ${
                        isSelected ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      ({r.cuts.length})
                    </span>
                    {peakHeat >= 70 && (
                      <Flame
                        className={`w-3 h-3 ${isSelected ? 'text-rose-300' : 'text-rose-500'}`}
                      />
                    )}
                    {isLocked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                  </button>
                );
              })}
            </div>

            {/* Manual Round Target Override / Lock */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500">
                R{activeRound.roundNumber} Target Lock:
              </span>
              <select
                data-testid="demo-round-override-select"
                value={overridePlayerId}
                onChange={(e) => setOverridePlayerId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              >
                {activeRound.players.map((p) => {
                  const display = playerAliasMap.get(p.steamId64) || p.name;
                  return (
                    <option key={p.steamId64} value={p.steamId64}>
                      [{p.observerSlot}] {display} ({p.teamSide})
                    </option>
                  );
                })}
              </select>

              <button
                type="button"
                data-testid="demo-round-lock-btn"
                disabled={isSavingOverride || !overridePlayerId}
                onClick={() => void handleSaveOverride(overridePlayerId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 text-xs font-semibold cursor-pointer"
              >
                <Lock className="w-3 h-3" />
                <span>{activeRound.manualOverride ? 'Update Lock' : 'Lock Round'}</span>
              </button>

              {activeRound.manualOverride && (
                <button
                  type="button"
                  data-testid="demo-round-unlock-btn"
                  disabled={isSavingOverride}
                  onClick={() => void handleSaveOverride(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold cursor-pointer"
                >
                  <Unlock className="w-3 h-3" />
                  <span>Unlock</span>
                </button>
              )}
            </div>
          </div>

          {/* Round Metadata + 3-Tab Analysis Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
              {(
                [
                  {
                    id: 'CAMERA_CUTS' as const,
                    label: 'Camera Cuts',
                    count: activeRound.cuts.length,
                    icon: Camera,
                  },
                  {
                    id: 'FIGHT_HEATS' as const,
                    label: 'Fight Heats',
                    count: activeRound.fightHeat?.peakHeat ?? 0,
                    suffix: ' peak',
                    icon: Flame,
                  },
                  {
                    id: 'UTILITY_TIMELINE' as const,
                    label: 'Utility Timelines',
                    count: activeUtilityItems.length,
                    icon: Wind,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`json-analysis-tab-${tab.id.toLowerCase()}`}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                    <span className="font-mono-tabular tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {tab.count}
                      {'suffix' in tab ? tab.suffix : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 font-mono-tabular tabular-nums">
              <span>
                CT {activeRound.ctScoreBefore}–{activeRound.tScoreBefore} T
                {activeRound.winnerSide ? ` → ${activeRound.winnerSide} Win` : ''}
              </span>
              <span>·</span>
              <span>{activeRound.liveDurationSec.toFixed(1)}s live</span>
              <span>·</span>
              <span>{activeRound.fightHeat?.totalKills ?? 0} kills</span>
              <span>·</span>
              <span>{activeRound.utilityWaves?.length ?? 0} util waves</span>
            </div>
          </div>

          {activeRound.manualOverride && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Manual Override Locked for Round {activeRound.roundNumber}: camera stays on{' '}
                <span className="font-bold">
                  [{activeRound.manualOverride.targetSlot}]{' '}
                  {playerAliasMap.get(activeRound.manualOverride.targetSteamId64) ||
                    activeRound.manualOverride.targetName}
                </span>{' '}
                unless eliminated.
              </span>
              <button
                type="button"
                onClick={() => void handleSaveOverride(null)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900 hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restore Timeline</span>
              </button>
            </div>
          )}

          {/* TAB 1: CAMERA CUTS */}
          {activeTab === 'CAMERA_CUTS' && (
            <div className="space-y-3" data-testid="json-panel-camera-cuts">
              {/* Queue Camera Angle Composer */}
              <div
                data-testid="demo-queue-cam-angle-bar"
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                    <Camera className="w-3.5 h-3.5 text-teal-600" />
                    <span>Queue Camera Angle on R{activeRound.roundNumber}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {roundQuickMoments.map((m) => (
                      <button
                        key={m.label}
                        type="button"
                        onClick={() => {
                          setCamTriggerSec(String(m.sec));
                          setCamReason(m.reason);
                        }}
                        className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-mono-tabular tabular-nums text-slate-600 cursor-pointer"
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <select
                    data-testid="demo-cam-preset-select"
                    value={camPresetId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setCamPresetId(nextId);
                      const found = mapCamPresets.find((p) => p.id === nextId);
                      if (found) {
                        setCamLabel(found.label);
                      } else if (nextId === '__custom__') {
                        setCamLabel('Custom Angle');
                      }
                    }}
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {mapCamPresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                    <option value="__custom__">Custom spec_goto / getpos...</option>
                  </select>

                  <input
                    type="text"
                    data-testid="demo-cam-label-input"
                    value={camLabel}
                    onChange={(e) => setCamLabel(e.target.value)}
                    placeholder="Angle label (e.g. A Site Balcony)"
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7]"
                  />

                  <div className="sm:col-span-2 flex items-center gap-1">
                    <input
                      type="number"
                      step="0.5"
                      min={-30}
                      max={300}
                      data-testid="demo-cam-trigger-sec-input"
                      value={camTriggerSec}
                      onChange={(e) => setCamTriggerSec(e.target.value)}
                      title="Trigger seconds relative to round live start (negative = freezetime)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-tabular tabular-nums text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />
                    <span className="text-[11px] text-slate-400 shrink-0">sec</span>
                  </div>

                  <input
                    type="text"
                    data-testid="demo-cam-reason-input"
                    value={camReason}
                    onChange={(e) => setCamReason(e.target.value)}
                    placeholder="Optional note (e.g. Pre-execute wide)"
                    className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7]"
                  />

                  <button
                    type="button"
                    data-testid="demo-queue-cam-submit-btn"
                    disabled={isQueueingCam}
                    onClick={() => void handleQueueCamAngle()}
                    className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isQueueingCam ? 'Queueing...' : 'Queue Cam'}</span>
                  </button>
                </div>

                {camPresetId === '__custom__' && (
                  <input
                    type="text"
                    data-testid="demo-cam-custom-coords-input"
                    value={camCustomCoords}
                    onChange={(e) => setCamCustomCoords(e.target.value)}
                    placeholder="Paste CS2 `getpos` (setpos x y z;setang pitch yaw) or `x y z pitch yaw`"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-tabular text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7]"
                  />
                )}

                {camNotice && (
                  <div className="text-[11px] font-medium text-teal-700">{camNotice}</div>
                )}
              </div>

              {/* Chronological Cut Timeline Rows */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 max-h-[300px] overflow-y-auto pr-1">
                {activeRound.cuts.map((cut) => {
                  const style = CUT_KIND_STYLES[cut.kind] ?? CUT_KIND_STYLES.COMBAT_ENCOUNTER;
                  const isCameraCut =
                    cut.kind === 'FREEZETIME_CAM' || cut.kind === 'QUEUED_CAM_ANGLE';
                  const isRemovableQueued =
                    cut.kind === 'QUEUED_CAM_ANGLE' || Boolean(cut.isUserQueued);
                  const targetDisplay =
                    (cut.targetSteamId64 && playerAliasMap.get(cut.targetSteamId64)) ||
                    cut.targetName;
                  const isNextCut = decision.nextPlannedCut?.id === cut.id;
                  const wasJustTested = lastTestedCutId === cut.id;

                  return (
                    <div
                      key={cut.id}
                      data-testid={`demo-cut-row-${cut.id}`}
                      className={`rounded-lg border px-3 py-2.5 transition-colors flex items-center justify-between gap-2 ${
                        isNextCut
                          ? 'border-emerald-400 bg-emerald-50/70'
                          : wasJustTested
                          ? 'border-[#0284C7] bg-sky-50/60'
                          : cut.kind === 'QUEUED_CAM_ANGLE'
                          ? 'border-teal-200 bg-teal-50/40 hover:bg-white hover:border-teal-300'
                          : 'border-slate-200 bg-slate-50/60 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isSendingCommand}
                        onClick={() => void handleTestFireCut(cut)}
                        title={`Test-fire F11: ${cut.command}`}
                        className="min-w-0 flex-1 text-left space-y-1 cursor-pointer disabled:opacity-60"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-tabular tabular-nums text-xs font-bold text-[#0F172A]">
                            {cut.displayClock}
                          </span>
                          <span className="text-slate-400 text-xs">→</span>
                          <span className="text-xs font-bold text-[#0F172A] truncate">
                            {isCameraCut ? cut.targetName : `Cut to ${targetDisplay}`}
                          </span>
                          {!isCameraCut && (
                            <span className="text-[10px] font-mono-tabular text-slate-500">
                              [slot {cut.targetSlot}]
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wide ${style.className}`}
                          >
                            {style.label}
                          </span>
                          <span className="text-[11px] text-slate-500 truncate">
                            ({cut.reason})
                          </span>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isSendingCommand}
                          onClick={() => void handleTestFireCut(cut)}
                          title={`Test-fire F11: ${cut.command}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 hover:border-slate-300 text-[10px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                        >
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>F11</span>
                        </button>
                        {isRemovableQueued && (
                          <button
                            type="button"
                            data-testid={`demo-remove-cut-${cut.id}`}
                            disabled={removingCutId === cut.id}
                            onClick={() => void handleRemoveQueuedCut(cut)}
                            title="Remove queued camera angle"
                            aria-label={`Remove queued camera angle ${cut.targetName}`}
                            className="inline-flex items-center justify-center p-1 rounded bg-white border border-slate-200 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-500 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: FIGHT HEATS */}
          {activeTab === 'FIGHT_HEATS' && activeRound.fightHeat && (
            <div className="space-y-3" data-testid="json-panel-fight-heats">
              {/* Round Fight Heat KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 tabular-nums">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Peak Heat
                  </div>
                  <div className="text-sm font-mono-tabular font-bold text-rose-600">
                    {activeRound.fightHeat.peakHeat}/100
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Peak Moment
                  </div>
                  <div className="text-sm font-mono-tabular font-bold text-[#0F172A]">
                    {activeRound.fightHeat.peakClock}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Avg Heat
                  </div>
                  <div className="text-sm font-mono-tabular font-bold text-[#0F172A]">
                    {activeRound.fightHeat.averageHeat}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Kills / HS
                  </div>
                  <div className="text-sm font-mono-tabular font-bold text-[#0F172A]">
                    {activeRound.fightHeat.totalKills} / {activeRound.fightHeat.headshotKills}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Special Kills
                  </div>
                  <div className="text-sm font-mono-tabular font-bold text-amber-700">
                    {activeRound.fightHeat.specialKillsCount}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Round Damage
                  </div>
                  <div className="text-sm font-mono-tabular font-bold text-[#0F172A]">
                    {activeRound.fightHeat.totalDamage} HP
                  </div>
                </div>
              </div>

              {/* 3-Second Bucket Interactive Fight Heat Bar Chart */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                    <Flame className="w-3.5 h-3.5 text-rose-500" />
                    <span>
                      R{activeRound.roundNumber} Fight Heat Timeline (3s buckets)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-xs bg-sky-400" /> Skirmish
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-xs bg-amber-400" /> Duel
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-xs bg-orange-500" /> Execute
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-xs bg-rose-500" /> Peak Clash
                    </span>
                  </div>
                </div>

                <div className="h-32 flex items-end gap-1 pt-2 px-1 bg-white rounded-lg border border-slate-200 overflow-x-auto">
                  {activeHeatBuckets.map((bucket) => {
                    const isSelected = selectedHeatBucket?.bucketIndex === bucket.bucketIndex;
                    const heightPct = Math.max(8, bucket.heatScore);
                    return (
                      <button
                        key={bucket.bucketIndex}
                        type="button"
                        onClick={() => setSelectedHeatBucketIndex(bucket.bucketIndex)}
                        title={`${bucket.displayClock} · Heat ${bucket.heatScore} · ${bucket.kills} kills · ${bucket.damage} dmg`}
                        className={`flex-1 min-w-[16px] h-full flex flex-col justify-end items-center pb-1 rounded-t transition-all cursor-pointer ${
                          isSelected ? 'ring-2 ring-[#0F172A] bg-slate-50' : ''
                        }`}
                      >
                        {bucket.kills > 0 && (
                          <span className="text-[9px] font-mono-tabular font-bold text-rose-600 mb-0.5">
                            {bucket.kills}K
                          </span>
                        )}
                        <div
                          className={`w-full max-w-[26px] rounded-t-sm transition-all ${getHeatBarColorClass(
                            bucket.heatScore,
                          )}`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Bucket Inspector */}
                {selectedHeatBucket && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular tabular-nums text-xs font-bold text-[#0F172A]">
                          Window {selectedHeatBucket.displayClock} ({selectedHeatBucket.startLiveSec}s–
                          {selectedHeatBucket.endLiveSec}s)
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono-tabular font-bold ${getHeatChipClass(
                            selectedHeatBucket.heatScore,
                          )}`}
                        >
                          Heat {selectedHeatBucket.heatScore}/100
                        </span>
                        <span className="text-xs text-slate-600 font-mono-tabular tabular-nums">
                          {selectedHeatBucket.kills} kills · {selectedHeatBucket.damage} dmg ·{' '}
                          {selectedHeatBucket.utilityCount} utility
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        {selectedHeatBucket.leadPlayerName && (
                          <span className="font-semibold text-[#0F172A]">
                            Lead: {selectedHeatBucket.leadPlayerName}
                          </span>
                        )}
                        {selectedHeatBucket.highlights.map((h) => (
                          <span
                            key={h}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800"
                          >
                            <Sparkles className="w-2.5 h-2.5" />
                            {h}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {selectedHeatBucket.leadPlayerName && (
                        <button
                          type="button"
                          disabled={isSendingCommand}
                          onClick={() =>
                            void handleSpecPlayerFromAnalytics(
                              selectedHeatBucket.leadPlayerName,
                              selectedHeatBucket.leadPlayerSteamId64,
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#0F172A] cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Spec {selectedHeatBucket.leadPlayerName}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          handleQuickQueueFromAnalytics(
                            selectedHeatBucket.startLiveSec - 2.5,
                            `Pre-position before ${selectedHeatBucket.displayClock} fight (Heat ${selectedHeatBucket.heatScore})`,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Camera className="w-3 h-3" />
                        <span>Queue Cam (-2.5s)</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Match-Wide Round Heat Strip */}
              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Match Heat Overview (click any round to inspect)
                </div>
                <div className="flex items-end gap-1.5 h-16 overflow-x-auto pb-1">
                  {enrichedRounds.map((r) => {
                    const peak = r.fightHeat?.peakHeat ?? 0;
                    const isCur = r.roundNumber === activeRound.roundNumber;
                    return (
                      <button
                        key={r.roundNumber}
                        type="button"
                        onClick={() => setSelectedRoundNumber(r.roundNumber)}
                        title={`Round ${r.roundNumber}: Peak Heat ${peak}/100 · ${r.fightHeat?.totalKills ?? 0} kills`}
                        className={`flex flex-col items-center justify-end gap-0.5 min-w-[26px] h-full rounded px-0.5 cursor-pointer ${
                          isCur ? 'bg-slate-100 ring-1 ring-[#0F172A]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`w-4 rounded-t-xs ${getHeatBarColorClass(peak)}`}
                          style={{ height: `${Math.max(12, Math.round(peak * 0.42))}px` }}
                        />
                        <span className="text-[9px] font-mono-tabular tabular-nums font-bold text-slate-600">
                          R{r.roundNumber}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: UTILITY TIMELINES */}
          {activeTab === 'UTILITY_TIMELINE' && (
            <div className="space-y-3" data-testid="json-panel-utility-timeline">
              {/* Utility Count Filter Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setUtilityFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                    utilityFilter === 'ALL'
                      ? 'bg-[#0F172A] border-[#0F172A] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  All ({activeUtilityItems.length})
                </button>
                {(Object.keys(UTILITY_KIND_META) as DemoUtilityKind[]).map((kind) => {
                  const meta = UTILITY_KIND_META[kind];
                  const count = utilityKindCounts[kind] ?? 0;
                  const active = utilityFilter === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setUtilityFilter(kind)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                        active
                          ? 'bg-[#0F172A] border-[#0F172A] text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                      <span>{meta.label}</span>
                      <span className="font-mono-tabular tabular-nums text-[10px] opacity-75">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Detected Execute Waves */}
              {activeRound.utilityWaves && activeRound.utilityWaves.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {activeRound.utilityWaves.map((wave) => (
                    <div
                      key={wave.id}
                      className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                          <Zap className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span className="truncate">{wave.label}</span>
                        </div>
                        <div className="text-[11px] font-mono-tabular tabular-nums text-amber-800">
                          {wave.displayClock} ({formatClockSec(wave.startLiveSec)} –{' '}
                          {formatClockSec(wave.endLiveSec)}) · {wave.utilityCount} tactical throws
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleQuickQueueFromAnalytics(
                            wave.startLiveSec - 1.5,
                            wave.label,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-amber-300 hover:bg-amber-100 text-[11px] font-semibold text-amber-900 shrink-0 cursor-pointer"
                      >
                        <Camera className="w-3 h-3" />
                        <span>Queue Cam</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Visual Utility Swimlane Timeline */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-[#0F172A]">
                  <span className="inline-flex items-center gap-1.5">
                    <Wind className="w-3.5 h-3.5 text-[#0284C7]" />
                    R{activeRound.roundNumber} Utility Swimlane (0.0s →{' '}
                    {swimlaneMaxSec.toFixed(0)}s)
                  </span>
                  <span className="text-[10px] font-normal text-slate-500">
                    Click any marker to spec thrower
                  </span>
                </div>

                <div className="space-y-1.5">
                  {SWIMLANE_KINDS.map((kind) => {
                    const meta = UTILITY_KIND_META[kind];
                    const laneItems = activeUtilityItems.filter((u) => u.utilityType === kind);
                    return (
                      <div key={kind} className="flex items-center gap-2">
                        <div className="w-20 shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          {meta.laneTitle}
                        </div>
                        <div className="relative flex-1 h-7 rounded-md bg-white border border-slate-200 overflow-hidden">
                          {/* Subtle 25/50/75% grid lines */}
                          <div className="absolute inset-y-0 left-1/4 w-px bg-slate-100" />
                          <div className="absolute inset-y-0 left-1/2 w-px bg-slate-100" />
                          <div className="absolute inset-y-0 left-3/4 w-px bg-slate-100" />
                          {laneItems.map((item: DemoUtilityTimelineItem) => {
                            const leftPct = Math.max(
                              1,
                              Math.min(97, (Math.max(0, item.liveElapsedSec) / swimlaneMaxSec) * 100),
                            );
                            const actorDisplay =
                              (item.actorSteamId64 &&
                                playerAliasMap.get(item.actorSteamId64)) ||
                              item.actorName;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() =>
                                  void handleSpecPlayerFromAnalytics(
                                    item.actorName,
                                    item.actorSteamId64,
                                  )
                                }
                                title={`${item.displayClock} · ${actorDisplay} (${item.actorTeamSide ?? '?'}) · ${item.detail}`}
                                style={{ left: `${leftPct}%` }}
                                className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border shadow-xs transition-transform hover:scale-125 cursor-pointer ${meta.dotClass}`}
                              />
                            );
                          })}
                        </div>
                        <span className="w-7 text-right font-mono-tabular tabular-nums text-[10px] font-bold text-slate-500">
                          {laneItems.length}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Chronological Utility Event List */}
              {filteredUtilityItems.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-5 text-center text-xs text-slate-500">
                  No utility events recorded for this filter in Round {activeRound.roundNumber}.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 max-h-[260px] overflow-y-auto pr-1">
                  {filteredUtilityItems.map((item) => {
                    const meta = UTILITY_KIND_META[item.utilityType];
                    const actorDisplay =
                      (item.actorSteamId64 && playerAliasMap.get(item.actorSteamId64)) ||
                      item.actorName;
                    return (
                      <div
                        key={item.id}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono-tabular tabular-nums text-xs font-bold text-[#0F172A]">
                              {item.displayClock}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${meta.badgeClass}`}
                            >
                              {meta.shortLabel}
                            </span>
                            <span className="text-xs font-bold text-[#0F172A] truncate">
                              {actorDisplay}
                            </span>
                            {item.actorTeamSide && (
                              <span
                                className={`text-[9px] font-bold px-1 rounded ${
                                  item.actorTeamSide === 'CT'
                                    ? 'bg-sky-50 text-sky-700'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {item.actorTeamSide}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                            {item.utilityType === 'blind' ? (
                              <Eye className="w-3 h-3 text-amber-500 shrink-0" />
                            ) : (
                              <Bomb className="w-3 h-3 text-slate-400 shrink-0" />
                            )}
                            <span className="truncate">{item.detail}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isSendingCommand}
                          onClick={() =>
                            void handleSpecPlayerFromAnalytics(
                              item.actorName,
                              item.actorSteamId64,
                            )
                          }
                          title={`Spec ${actorDisplay}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-50 border border-slate-200 hover:bg-slate-100 text-[10px] font-semibold text-slate-700 shrink-0 cursor-pointer"
                        >
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>Spec</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
