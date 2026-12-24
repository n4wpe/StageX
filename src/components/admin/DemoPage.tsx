import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FileCode2,
  FolderOpen,
  Search,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { useUiTranslation } from '../../context/LanguageContext';
import {
  getFreezetimePresetsForMap,
  parseFreezetimeCameraCoords,
} from '../../utils/smartObserverEngine';
import { formatMoneyUsd } from '../../utils/stagexLogic';
import type {
  DemoCombatEventRecord,
  DemoPlayerMatchStats,
  DemoPlayerTelemetryFrame,
  DemoUtilityAndBombEvent,
  ParsedDemoMatchReport,
} from '../../types/demoParser';
import {
  clearParsedDemoReport,
  fetchParsedDemoReport,
  parseLocalDemoPath,
  uploadDemoFileToParser,
} from '../../services/demoParserClient';
import { DemoPreAnalyserCard } from './DemoPreAnalyserCard';

type DemoSectionTab =
  | 'overview'
  | 'players'
  | 'rounds'
  | 'combat'
  | 'utility'
  | 'telemetry'
  | 'observer';

type CombatFilter = 'all' | 'kill' | 'damage' | 'weapon_fire';
type UtilityFilter = 'all' | 'smoke' | 'flash' | 'he' | 'molotov' | 'blind' | 'bomb';

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function formatMoney(amount: number): string {
  return formatMoneyUsd(amount);
}

function formatCombatFlags(ev: DemoCombatEventRecord): string {
  const parts: string[] = [];
  if (ev.headshot) parts.push('HS');
  if (ev.wallbangCount > 0) parts.push(`WB x${ev.wallbangCount}`);
  if (ev.throughSmoke) parts.push('Smoke');
  if (ev.blind) parts.push('Blind');
  if (ev.noScope) parts.push('No-Scope');
  return parts.length > 0 ? parts.join(' · ') : '—';
}

function utilityKindLabel(kind: DemoUtilityAndBombEvent['kind']): string {
  switch (kind) {
    case 'smoke_throw':
      return 'Smoke Throw';
    case 'smoke_detonate':
      return 'Smoke Detonate';
    case 'flash_throw':
      return 'Flash Throw';
    case 'flash_detonate':
      return 'Flash Detonate';
    case 'he_throw':
      return 'HE Throw';
    case 'he_detonate':
      return 'HE Detonate';
    case 'molotov_throw':
      return 'Molotov Throw';
    case 'molotov_detonate':
      return 'Molotov Burn';
    case 'player_blind':
      return 'Player Blinded';
    case 'bomb_plant':
      return 'Bomb Planted';
    case 'bomb_begin_defuse':
      return 'Defuse Started';
    case 'bomb_defuse':
      return 'Bomb Defused';
    case 'bomb_explode':
      return 'Bomb Exploded';
  }
}

interface QuickCamQueueDraft {
  sourceSummary: string;
  roundNumber: number;
  baseLiveSec: number;
  triggerAtLiveSec: string;
  presetId: string;
  label: string;
  reason: string;
  derivedCoords: string | null;
  derivedLabel: string | null;
  customCoords: string;
}

export function DemoPage({ embedded = false }: { embedded?: boolean }) {
  const {
    config,
    commandToken,
    pickLocalDemoFile,
    directorTimeline,
    queueCamAngleCut,
  } = useSmartObserver();
  const { ui, tr } = useUiTranslation();

  const [activeTab, setActiveTab] = useState<DemoSectionTab>('overview');
  const [report, setReport] = useState<ParsedDemoMatchReport | null>(null);
  const [isLoadingReport, setIsLoadingReport] = useState(true);
  const [isParsing, setIsParsing] = useState(false);
  const [isPickingFile, setIsPickingFile] = useState(false);
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPathInput, setLocalPathInput] = useState('');
  const [telemetryStep, setTelemetryStep] = useState<number>(16);
  const [includeTelemetry, setIncludeTelemetry] = useState<boolean>(true);
  const [syncSmartObserver, setSyncSmartObserver] = useState<boolean>(true);

  const [playerSortKey, setPlayerSortKey] = useState<
    'kills' | 'adr' | 'kastPercent' | 'hsPercent' | 'utilityDamage'
  >('kills');
  const [combatFilter, setCombatFilter] = useState<CombatFilter>('kill');
  const [combatSearch, setCombatSearch] = useState('');
  const [utilityFilter, setUtilityFilter] = useState<UtilityFilter>('all');
  const [telemetryPlayerFilter, setTelemetryPlayerFilter] = useState<string>('ALL');
  const [quickQueueDraft, setQuickQueueDraft] = useState<QuickCamQueueDraft | null>(null);
  const [isSubmittingQuickCam, setIsSubmittingQuickCam] = useState(false);

  const apiOpts = useMemo(
    () => ({
      endpointUrl: config.commandEndpoint,
      token: commandToken,
    }),
    [config.commandEndpoint, commandToken],
  );

  useEffect(() => {
    let cancelled = false;
    setIsLoadingReport(true);
    void fetchParsedDemoReport(apiOpts).then((res) => {
      if (cancelled) return;
      if (res.ok && res.report) {
        setReport(res.report);
      }
      setIsLoadingReport(false);
    });
    return () => {
      cancelled = true;
    };
  }, [apiOpts]);

  const handleBrowseLocal = async () => {
    setErrorMessage(null);
    setIsPickingFile(true);
    try {
      const initialDir = localPathInput.trim()
        ? localPathInput.trim().replace(/[\\/][^\\/]+$/, '')
        : undefined;
      const res = await pickLocalDemoFile(initialDir);
      if (res.ok && res.path) {
        setLocalPathInput(res.path);
        setSelectedFile(null);
      } else if (res.unsupported) {
        fileInputRef.current?.click();
      } else if (!res.cancelled && res.error) {
        setErrorMessage(res.error);
      }
    } finally {
      setIsPickingFile(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.dem')) {
      setErrorMessage('Select a CS:GO (HL2DEMO) or CS2 (PBDEMS2) .dem file.');
      return;
    }
    setErrorMessage(null);
    setSelectedFile(file);
    setLocalPathInput('');
  };

  const handleParse = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!localPathInput.trim() && !selectedFile) {
      setErrorMessage('Select a .dem file or enter a local .dem file path first.');
      return;
    }

    setIsParsing(true);
    setUploadPct(0);
    try {
      const res = localPathInput.trim()
        ? await parseLocalDemoPath(localPathInput.trim(), {
            ...apiOpts,
            telemetryStep,
            includeTelemetry,
            syncSmartObserver,
          })
        : await uploadDemoFileToParser(selectedFile!, {
            ...apiOpts,
            telemetryStep,
            includeTelemetry,
            syncSmartObserver,
            onUploadProgress: (pct) => setUploadPct(pct),
          });

      if (!res.ok || !res.report) {
        setErrorMessage(res.error || 'Failed to parse .dem file.');
        return;
      }

      setReport(res.report);
      const syncSuffix = res.syncedSmartObserver
        ? ` · Synced ${res.timelineCutsCount ?? 0} Smart Observer cuts`
        : '';
      setStatusMessage(
        `Parsed ${res.report.matchMetadata.fileName} (${res.report.matchMetadata.magic})${syncSuffix}`,
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handleExportJson = () => {
    if (!report) return;
    const stem =
      (report.matchMetadata.fileName || 'match')
        .replace(/\.dem$/i, '')
        .replace(/[^a-z0-9_-]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'stagex-demo';
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stem}.parsed.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClearReport = async () => {
    setErrorMessage(null);
    const res = await clearParsedDemoReport(apiOpts);
    if (res.ok) {
      setReport(null);
      setStatusMessage('Cleared stored demo report.');
    } else if (res.error) {
      setErrorMessage(res.error);
    }
  };

  const mapCamPresets = useMemo(() => {
    const mapName = directorTimeline?.mapName || report?.matchMetadata.mapName || 'de_mirage';
    return getFreezetimePresetsForMap(mapName, config.customFreezetimePresets);
  }, [directorTimeline?.mapName, report?.matchMetadata.mapName, config.customFreezetimePresets]);

  const resolveTimelineClockForTick = (
    tick: number,
    hintRoundNumber?: number,
  ): { roundNumber: number; liveElapsedSec: number } | null => {
    if (!directorTimeline || directorTimeline.rounds.length === 0) return null;
    const tickRate =
      Number.isFinite(directorTimeline.tickRate) && directorTimeline.tickRate > 0
        ? directorTimeline.tickRate
        : report?.matchMetadata.serverTickrate || 64;

    const matched =
      (typeof hintRoundNumber === 'number'
        ? directorTimeline.rounds.find((r) => r.roundNumber === hintRoundNumber)
        : undefined) ??
      directorTimeline.rounds.find((r) => tick >= r.startTick && tick <= r.endTick) ??
      directorTimeline.rounds.reduce((best, r) =>
        Math.abs(r.freezeEndTick - tick) < Math.abs(best.freezeEndTick - tick) ? r : best,
      );

    const rawSec = (tick - matched.freezeEndTick) / tickRate;
    const clampedSec = Math.max(-30, Math.min(300, Number(rawSec.toFixed(1))));
    return {
      roundNumber: matched.roundNumber,
      liveElapsedSec: clampedSec,
    };
  };

  const openQuickCamForCombat = (ev: DemoCombatEventRecord) => {
    const timing = resolveTimelineClockForTick(ev.tick, ev.roundNumber);
    if (!timing) {
      setErrorMessage('Sync the Smart Observer timeline first to queue camera angles.');
      return;
    }
    const leadSec = Number(Math.max(-25, timing.liveElapsedSec - 2.0).toFixed(1));
    const defaultPreset = mapCamPresets[0];
    setErrorMessage(null);
    setQuickQueueDraft({
      sourceSummary: `R${timing.roundNumber} · Tick ${ev.tick} · ${ev.attackerName ?? 'Unknown'} → ${ev.victimName ?? 'Target'} (${ev.weapon || ev.kind})`,
      roundNumber: timing.roundNumber,
      baseLiveSec: timing.liveElapsedSec,
      triggerAtLiveSec: String(leadSec),
      presetId: defaultPreset?.id ?? '__custom__',
      label: defaultPreset?.label ?? 'Combat Angle',
      reason: `${ev.attackerName ?? 'Action'} ${ev.kind}${ev.weapon ? ` (${ev.weapon})` : ''}`,
      derivedCoords: null,
      derivedLabel: null,
      customCoords: '',
    });
  };

  const openQuickCamForUtility = (ev: DemoUtilityAndBombEvent) => {
    const timing = resolveTimelineClockForTick(ev.tick, ev.roundNumber);
    if (!timing) {
      setErrorMessage('Sync the Smart Observer timeline first to queue camera angles.');
      return;
    }
    const leadSec = Number(Math.max(-25, timing.liveElapsedSec - 1.5).toFixed(1));
    const hasCoords =
      ev.position &&
      Number.isFinite(ev.position.x) &&
      Number.isFinite(ev.position.y) &&
      Number.isFinite(ev.position.z);
    const derivedCoords = hasCoords
      ? `${ev.position!.x.toFixed(1)} ${ev.position!.y.toFixed(1)} ${(ev.position!.z + 240).toFixed(1)} 55 0`
      : null;
    const derivedLabel = hasCoords
      ? `${utilityKindLabel(ev.kind)} Overhead`
      : null;
    const defaultPreset = mapCamPresets[0];
    setErrorMessage(null);
    setQuickQueueDraft({
      sourceSummary: `R${timing.roundNumber} · Tick ${ev.tick} · ${utilityKindLabel(ev.kind)}${ev.site ? ` (Site ${ev.site})` : ''}`,
      roundNumber: timing.roundNumber,
      baseLiveSec: timing.liveElapsedSec,
      triggerAtLiveSec: String(leadSec),
      presetId: derivedCoords ? '__derived__' : defaultPreset?.id ?? '__custom__',
      label: derivedLabel ?? defaultPreset?.label ?? utilityKindLabel(ev.kind),
      reason: `${utilityKindLabel(ev.kind)}${ev.actorName ? ` · ${ev.actorName}` : ''}`,
      derivedCoords,
      derivedLabel,
      customCoords: derivedCoords ?? '',
    });
  };

  const openQuickCamForTelemetry = (frame: DemoPlayerTelemetryFrame) => {
    const timing = resolveTimelineClockForTick(frame.tick);
    if (!timing) {
      setErrorMessage('Sync the Smart Observer timeline first to queue camera angles.');
      return;
    }
    const derivedCoords = `${frame.position.x.toFixed(1)} ${frame.position.y.toFixed(1)} ${(frame.position.z + 160).toFixed(1)} ${Math.max(15, Math.min(75, Number((frame.angles.pitch + 20).toFixed(1))))} ${frame.angles.yaw.toFixed(1)}`;
    const derivedLabel = `${frame.name} Overhead`;
    setErrorMessage(null);
    setQuickQueueDraft({
      sourceSummary: `R${timing.roundNumber} · Tick ${frame.tick} · ${frame.name} (${frame.team})`,
      roundNumber: timing.roundNumber,
      baseLiveSec: timing.liveElapsedSec,
      triggerAtLiveSec: String(timing.liveElapsedSec),
      presetId: '__derived__',
      label: derivedLabel,
      reason: `Telemetry angle · ${frame.name}`,
      derivedCoords,
      derivedLabel,
      customCoords: derivedCoords,
    });
  };

  const handleSubmitQuickCam = async () => {
    if (!quickQueueDraft) return;
    setErrorMessage(null);

    const parsedSec = Number(quickQueueDraft.triggerAtLiveSec);
    if (!Number.isFinite(parsedSec) || parsedSec < -30 || parsedSec > 300) {
      setErrorMessage('Trigger time must be between -30 and 300 seconds.');
      return;
    }

    let rawCoords = quickQueueDraft.customCoords;
    if (quickQueueDraft.presetId === '__derived__' && quickQueueDraft.derivedCoords) {
      rawCoords = quickQueueDraft.derivedCoords;
    } else if (quickQueueDraft.presetId !== '__custom__') {
      const preset = mapCamPresets.find((p) => p.id === quickQueueDraft.presetId);
      if (preset) rawCoords = preset.specGotoArgs;
    }

    const cleanArgs = parseFreezetimeCameraCoords(rawCoords);
    if (!cleanArgs) {
      setErrorMessage('Provide valid numeric "x y z pitch yaw" or CS2 `getpos` coordinates.');
      return;
    }

    setIsSubmittingQuickCam(true);
    try {
      const res = await queueCamAngleCut({
        roundNumber: quickQueueDraft.roundNumber,
        triggerAtLiveSec: parsedSec,
        label: quickQueueDraft.label.trim() || 'Queued Cam Angle',
        specGotoArgs: cleanArgs,
        reason: quickQueueDraft.reason.trim() || 'Queued from Parsed Demo',
      });
      if (!res.ok) {
        setErrorMessage(res.error || 'Failed to queue camera angle.');
      } else {
        setStatusMessage(
          `Queued "${quickQueueDraft.label.trim() || 'Queued Cam Angle'}" on R${quickQueueDraft.roundNumber} (${res.cut?.displayClock ?? `${parsedSec}s`}) in Smart Observer`,
        );
        setQuickQueueDraft(null);
      }
    } finally {
      setIsSubmittingQuickCam(false);
    }
  };

  const sortedPlayers = useMemo<DemoPlayerMatchStats[]>(() => {
    if (!report) return [];
    return [...report.players].sort((a, b) => b[playerSortKey] - a[playerSortKey]);
  }, [report, playerSortKey]);

  const filteredCombat = useMemo(() => {
    if (!report) return [];
    const q = combatSearch.trim().toLowerCase();
    return report.combatEvents
      .filter((ev) => {
        if (combatFilter !== 'all' && ev.kind !== combatFilter) return false;
        if (!q) return true;
        return (
          (ev.attackerName ?? '').toLowerCase().includes(q) ||
          (ev.victimName ?? '').toLowerCase().includes(q) ||
          ev.weapon.toLowerCase().includes(q) ||
          ev.hitgroup.toLowerCase().includes(q)
        );
      })
      .slice(0, 500);
  }, [report, combatFilter, combatSearch]);

  const filteredUtility = useMemo(() => {
    if (!report) return [];
    return report.utilityAndBombEvents
      .filter((ev) => {
        if (utilityFilter === 'all') return true;
        if (utilityFilter === 'smoke') return ev.kind.startsWith('smoke_');
        if (utilityFilter === 'flash') return ev.kind.startsWith('flash_');
        if (utilityFilter === 'he') return ev.kind.startsWith('he_');
        if (utilityFilter === 'molotov') return ev.kind.startsWith('molotov_');
        if (utilityFilter === 'blind') return ev.kind === 'player_blind';
        if (utilityFilter === 'bomb') return ev.kind.startsWith('bomb_');
        return true;
      })
      .slice(0, 500);
  }, [report, utilityFilter]);

  const filteredTelemetry = useMemo(() => {
    if (!report) return [];
    return report.playerTelemetry
      .filter((frame) =>
        telemetryPlayerFilter === 'ALL' ? true : frame.steamId64 === telemetryPlayerFilter,
      )
      .slice(0, 400);
  }, [report, telemetryPlayerFilter]);

  const liveRoundsCount = useMemo(
    () => (report ? report.rounds.filter((r) => !r.isWarmup && r.roundNumber > 0).length : 0),
    [report],
  );

  const sectionTabs: Array<{ id: DemoSectionTab; label: string }> = [
    { id: 'overview', label: ui.live.demoTabs.overview },
    { id: 'players', label: `${ui.live.demoTabs.players} (${report?.players.length ?? 0})` },
    { id: 'rounds', label: `${ui.live.demoTabs.rounds} (${liveRoundsCount})` },
    { id: 'combat', label: `${ui.live.demoTabs.combat} (${report?.combatEvents.length ?? 0})` },
    { id: 'utility', label: `${ui.live.demoTabs.utility} (${report?.utilityAndBombEvents.length ?? 0})` },
    { id: 'telemetry', label: `${ui.live.demoTabs.telemetry} (${report?.playerTelemetry.length ?? 0})` },
    {
      id: 'observer',
      label: `${ui.live.demoTabs.smartObserver}${directorTimeline ? ` (${directorTimeline.totalCuts})` : ''}`,
    },
  ];

  return (
    <main
      data-testid="demo-parser-page"
      className={
        embedded
          ? 'space-y-4 text-[#0F172A]'
          : 'max-w-[1380px] mx-auto px-6 py-5 space-y-5 text-[#0F172A]'
      }
    >
      {/* Top Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3.5">
        <div className="min-w-0">
          <h1 className={embedded ? 'text-lg font-bold tracking-tight text-[#0F172A]' : 'text-xl font-bold tracking-tight text-[#0F172A]'}>
            {ui.live.demoTitle}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="demo-export-json-btn"
            disabled={!report}
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {ui.common.exportLabel}
          </button>
          {report && (
            <button
              type="button"
              data-testid="demo-clear-report-btn"
              onClick={() => void handleClearReport()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-xs font-medium text-slate-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {ui.common.clear}
            </button>
          )}
        </div>
      </header>

      {/* Ingestion Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <input
          ref={fileInputRef}
          type="file"
          accept=".dem"
          onChange={handleFileChange}
          className="hidden"
          data-testid="demo-file-input"
        />

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="demo-choose-file-btn"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            {tr('Upload .dem', '上传 .dem 文件')}
          </button>

          <button
            type="button"
            data-testid="demo-browse-local-btn"
            disabled={isPickingFile}
            onClick={() => void handleBrowseLocal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
            {isPickingFile ? tr('Opening...', '正在打开...') : tr('Browse Local', '浏览本地文件')}
          </button>

          <div className="flex-1 min-w-[240px]">
            <label htmlFor="demo-local-path" className="sr-only">
              Local .dem file path
            </label>
            <input
              id="demo-local-path"
              data-testid="demo-local-path-input"
              type="text"
              value={localPathInput}
              onChange={(e) => {
                setLocalPathInput(e.target.value);
                if (e.target.value.trim()) setSelectedFile(null);
              }}
              placeholder={
                selectedFile
                  ? tr(
                      `Selected file: ${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB)`,
                      `已选文件：${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB)`,
                    )
                  : tr(
                      'Paste local .dem path (e.g. C:\\Program Files (x86)\\Steam\\...\\match.dem)',
                      '粘贴本地 .dem 文件路径（例如 C:\\Program Files (x86)\\Steam\\...\\match.dem）',
                    )
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0284C7] focus:outline-none text-xs font-mono-tabular text-[#0F172A]"
            />
          </div>

          <button
            type="button"
            data-testid="demo-parse-submit-btn"
            disabled={isParsing || (!selectedFile && !localPathInput.trim())}
            onClick={() => void handleParse()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-xs font-semibold text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            {isParsing ? tr('Parsing...', '解析中...') : tr('Parse Demo', '解析 Demo')}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeTelemetry}
                onChange={(e) => setIncludeTelemetry(e.target.checked)}
                className="rounded border-slate-300 text-[#0284C7] focus:ring-[#0284C7]"
              />
              <span>{tr('Extract per-tick player telemetry', '提取逐帧选手遥测数据')}</span>
            </label>

            {includeTelemetry && (
              <div className="inline-flex items-center gap-2">
                <span className="text-slate-500">{tr('Sampling step:', '采样间隔：')}</span>
                <select
                  value={telemetryStep}
                  onChange={(e) => setTelemetryStep(Number(e.target.value))}
                  className="px-2 py-1 rounded border border-slate-200 bg-white text-xs font-mono-tabular text-[#0F172A]"
                >
                  <option value={1}>{tr('Every 1 tick', '每 1 tick')}</option>
                  <option value={8}>{tr('Every 8 ticks', '每 8 ticks')}</option>
                  <option value={16}>{tr('Every 16 ticks', '每 16 ticks')}</option>
                  <option value={64}>{tr('Every 64 ticks (1 Hz)', '每 64 ticks (1 Hz)')}</option>
                </select>
              </div>
            )}

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={syncSmartObserver}
                onChange={(e) => setSyncSmartObserver(e.target.checked)}
                className="rounded border-slate-300 text-[#0284C7] focus:ring-[#0284C7]"
              />
              <span>{tr('Sync Smart Observer director timeline', '同步智能 OB 导播时间轴')}</span>
            </label>
          </div>

          {isParsing && (
            <div className="flex items-center gap-2 font-mono-tabular tabular-nums text-[#0284C7] font-medium">
              <span>
                {uploadPct > 0 && uploadPct < 100
                  ? tr(`Uploading ${uploadPct}%`, `正在上传 ${uploadPct}%`)
                  : tr('Decoding bitstream...', '正在解码 Demo 数据流...')}
              </span>
            </div>
          )}
          {!isParsing && statusMessage && (
            <div className="text-emerald-700 font-medium">{statusMessage}</div>
          )}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
          >
            {errorMessage}
          </div>
        )}
      </section>

      {/* Sub-Navigation Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Demo parser views"
        className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
      >
        {sectionTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`demo-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'observer' ? (
        <DemoPreAnalyserCard />
      ) : isLoadingReport ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          {tr('Loading saved demo report...', '正在加载已保存的 Demo 报告...')}
        </div>
      ) : !report ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-[#0F172A]">
              {tr('No demo parsed yet', '尚未解析 Demo')}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {tr(
                'Upload or select a CS:GO (`HL2DEMO`) or CS2 (`PBDEMS2`) `.dem` replay above to decode bitstreams, protobuf packets, string tables, entity updates, sub-tick offsets, KAST / ADR statistics, and automatically sync Smart Observer cuts.',
                '请在上方上传或选择 CS:GO (HL2DEMO) 或 CS2 (PBDEMS2) 的 .dem 录像，以解析回合经济、击杀与道具事件、KAST / ADR 数据并自动同步智能 OB 切镜。',
              )}
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono-tabular text-slate-700">
            <Terminal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>CLI: npm run parse-demo -- match.dem -o match.parsed.json --pretty</span>
          </div>
        </section>
      ) : (
        <>
          {quickQueueDraft && activeTab !== 'overview' && activeTab !== 'players' && activeTab !== 'rounds' && (
            <section
              data-testid="demo-quick-cam-queue-drawer"
              className="bg-white border border-teal-300 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2 text-xs">
                  <Camera className="w-4 h-4 text-teal-600 shrink-0" />
                  <span className="font-semibold text-[#0F172A]">
                    {tr('Queue Camera Angle to Smart Observer', '向智能 OB 排队机位')}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono-tabular text-slate-600">
                    {quickQueueDraft.sourceSummary}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickQueueDraft(null)}
                  aria-label="Close camera queue drawer"
                  className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center text-xs">
                <select
                  data-testid="demo-quick-cam-preset"
                  value={quickQueueDraft.presetId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const found = mapCamPresets.find((p) => p.id === nextId);
                    setQuickQueueDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            presetId: nextId,
                            label:
                              nextId === '__derived__'
                                ? prev.derivedLabel ?? prev.label
                                : found?.label ?? prev.label,
                          }
                        : null,
                    );
                  }}
                  className="md:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                >
                  {quickQueueDraft.derivedCoords && (
                    <option value="__derived__">
                      Event Coords ({quickQueueDraft.derivedLabel ?? 'Overhead'})
                    </option>
                  )}
                  {mapCamPresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  <option value="__custom__">Custom spec_goto / getpos...</option>
                </select>

                <input
                  type="text"
                  data-testid="demo-quick-cam-label"
                  value={quickQueueDraft.label}
                  onChange={(e) =>
                    setQuickQueueDraft((prev) => (prev ? { ...prev, label: e.target.value } : null))
                  }
                  placeholder="Camera label"
                  className="md:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />

                <div className="md:col-span-2 flex items-center gap-1">
                  <input
                    type="number"
                    step="0.5"
                    min={-30}
                    max={300}
                    data-testid="demo-quick-cam-sec"
                    value={quickQueueDraft.triggerAtLiveSec}
                    onChange={(e) =>
                      setQuickQueueDraft((prev) =>
                        prev ? { ...prev, triggerAtLiveSec: e.target.value } : null,
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono-tabular tabular-nums text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setQuickQueueDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              triggerAtLiveSec: String(
                                Number(Math.max(-25, prev.baseLiveSec - 2.0).toFixed(1)),
                              ),
                            }
                          : null,
                      )
                    }
                    title="Set 2.0s lead before event"
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-mono-tabular text-[11px] text-slate-600 shrink-0 cursor-pointer"
                  >
                    -2s
                  </button>
                </div>

                <input
                  type="text"
                  value={quickQueueDraft.reason}
                  onChange={(e) =>
                    setQuickQueueDraft((prev) => (prev ? { ...prev, reason: e.target.value } : null))
                  }
                  placeholder="Note"
                  className="md:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />

                <button
                  type="button"
                  data-testid="demo-quick-cam-confirm"
                  disabled={isSubmittingQuickCam}
                  onClick={() => void handleSubmitQuickCam()}
                  className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-45 text-white font-semibold cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{isSubmittingQuickCam ? 'Saving...' : 'Queue Angle'}</span>
                </button>
              </div>

              {quickQueueDraft.presetId === '__custom__' && (
                <input
                  type="text"
                  value={quickQueueDraft.customCoords}
                  onChange={(e) =>
                    setQuickQueueDraft((prev) =>
                      prev ? { ...prev, customCoords: e.target.value } : null,
                    )
                  }
                  placeholder="Paste CS2 `getpos` (setpos x y z;setang pitch yaw) or `x y z pitch yaw`"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              )}
            </section>
          )}

          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Match Metadata Summary Row */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#0F172A]">
                      {report.matchMetadata.mapName}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                      <span>{report.matchMetadata.fileName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{report.matchMetadata.engine}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{report.matchMetadata.magic}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {report.matchMetadata.serverTickrate} tick
                      </span>
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular tabular-nums">
                    <div className="text-lg font-bold text-[#0F172A]">
                      CT {report.matchMetadata.ctScore} — {report.matchMetadata.tScore} T
                    </div>
                    {report.matchMetadata.halfTimeScore && (
                      <div className="text-xs text-slate-500">
                        Half-time (R{report.matchMetadata.halfTimeScore.roundNumber}): CT{' '}
                        {report.matchMetadata.halfTimeScore.ct} —{' '}
                        {report.matchMetadata.halfTimeScore.t} T
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-6 font-mono-tabular tabular-nums">
                  <div>
                    <div className="text-xs text-slate-500">{tr('Duration', '比赛时长')}</div>
                    <div className="text-lg font-semibold text-[#0F172A] mt-0.5">
                      {formatDuration(report.matchMetadata.durationSec)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">{tr('Total Ticks', '总 Tick 数')}</div>
                    <div className="text-lg font-semibold text-[#0F172A] mt-0.5">
                      {report.matchMetadata.totalTicks.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">{tr('Rounds / Players', '回合数 / 选手数')}</div>
                    <div className="text-lg font-semibold text-[#0F172A] mt-0.5">
                      {liveRoundsCount} / {report.players.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">{tr('Combat / Utility Events', '交火 / 道具事件')}</div>
                    <div className="text-lg font-semibold text-[#0F172A] mt-0.5">
                      {report.combatEvents.length.toLocaleString()} /{' '}
                      {report.utilityAndBombEvents.length.toLocaleString()}
                    </div>
                  </div>
                </div>
                {report.matchMetadata.reconstructionNotice && (
                  <p className="text-xs text-slate-500 border-t border-slate-100 pt-3">
                    {report.matchMetadata.reconstructionNotice}
                  </p>
                )}
              </section>

              {/* Low-Level Engine & Bitstream Diagnostics */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-semibold text-[#0F172A]">
                    {tr('Bitstream, Protobuf & Entity Pipeline Diagnostics', '比特流、Protobuf 与实体解析诊断')}
                  </h3>
                  <span className="text-xs font-mono-tabular text-slate-500">
                    {tr('Backend:', '解析后端：')} {report.diagnostics.nativeBackendUsed}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-y-4 gap-x-6 text-xs font-mono-tabular tabular-nums">
                  <div>
                    <div className="text-slate-500">{tr('Frames Decoded', '已解码帧数')}</div>
                    <div className="text-sm font-semibold text-[#0F172A] mt-0.5">
                      {report.diagnostics.framesDecoded.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{tr('Packets / Snappy', '数据包 / 压缩包')}</div>
                    <div className="text-sm font-semibold text-[#0F172A] mt-0.5">
                      {report.diagnostics.packetsDecoded.toLocaleString()} /{' '}
                      {report.diagnostics.compressedPackets.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{tr('UserInfo / Baselines', '用户信息 / 基线')}</div>
                    <div className="text-sm font-semibold text-[#0F172A] mt-0.5">
                      {report.diagnostics.userInfoCount} /{' '}
                      {report.diagnostics.instanceBaselineCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{tr('SendTables / Serializers', '发送表 / 序列化器')}</div>
                    <div className="text-sm font-semibold text-[#0F172A] mt-0.5">
                      {report.diagnostics.sendTablesCount} /{' '}
                      {report.diagnostics.flattenedSerializersCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{tr('FieldPath Ops / Sub-ticks', '字段路径 / Sub-tick')}</div>
                    <div className="text-sm font-semibold text-[#0F172A] mt-0.5">
                      {report.diagnostics.fieldPathOpsDecoded.toLocaleString()} /{' '}
                      {report.diagnostics.subtickSamplesExtracted.toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div>
                    {tr('String tables:', '字符串表：')}{' '}
                    <span className="font-mono-tabular text-slate-700">
                      {report.diagnostics.stringTablesFound.length > 0
                        ? report.diagnostics.stringTablesFound.join(', ')
                        : '—'}
                    </span>
                  </div>
                  <div className="font-mono-tabular">
                    CLI: npm run parse-demo -- &lt;file.dem&gt; -o report.json --pretty
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'players' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {tr('Player Match Statistics', '选手单场数据统计')}
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500">{tr('Sort by:', '排序方式：')}</span>
                  <select
                    value={playerSortKey}
                    onChange={(e) =>
                      setPlayerSortKey(e.target.value as typeof playerSortKey)
                    }
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white text-xs text-[#0F172A]"
                  >
                    <option value="kills">{tr('Kills', '击杀数')}</option>
                    <option value="adr">ADR</option>
                    <option value="kastPercent">KAST %</option>
                    <option value="hsPercent">{tr('HS %', '爆头率')}</option>
                    <option value="utilityDamage">{tr('Utility Damage', '道具伤害')}</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                      <th className="py-2.5 px-4">{tr('Player', '选手')}</th>
                      <th className="py-2.5 px-3">{tr('Team', '阵营')}</th>
                      <th className="py-2.5 px-3 text-right">K</th>
                      <th className="py-2.5 px-3 text-right">D</th>
                      <th className="py-2.5 px-3 text-right">A</th>
                      <th className="py-2.5 px-3 text-right">K/D</th>
                      <th className="py-2.5 px-3 text-right">ADR</th>
                      <th className="py-2.5 px-3 text-right">KAST</th>
                      <th className="py-2.5 px-3 text-right">HS%</th>
                      <th className="py-2.5 px-3 text-right">FK / FD</th>
                      <th className="py-2.5 px-4 text-right">{tr('Util DMG', '道具伤害')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-tabular tabular-nums">
                    {sortedPlayers.map((p) => {
                      const kd = p.deaths > 0 ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2);
                      return (
                        <tr key={p.steamId64} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-sans">
                            <div className="font-semibold text-[#0F172A]">{p.name}</div>
                            <div className="text-[11px] font-mono-tabular text-slate-400">
                              {p.steamId64}
                              {p.isBot ? ' · BOT' : ''}
                            </div>
                          </td>
                          <td
                            className={`py-2.5 px-3 font-semibold ${
                              p.team === 'CT'
                                ? 'text-sky-700'
                                : p.team === 'T'
                                ? 'text-amber-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {p.team}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#0F172A]">
                            {p.kills}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-600">{p.deaths}</td>
                          <td className="py-2.5 px-3 text-right text-slate-600">{p.assists}</td>
                          <td className="py-2.5 px-3 text-right text-slate-700">{kd}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#0F172A]">
                            {p.adr.toFixed(1)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-700">
                            {p.kastPercent.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-700">
                            {p.hsPercent.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-700">
                            {p.openingKills} / {p.openingDeaths}
                          </td>
                          <td className="py-2.5 px-4 text-right text-slate-700">
                            {p.utilityDamage}
                          </td>
                        </tr>
                      );
                    })}
                    {sortedPlayers.length === 0 && (
                      <tr>
                        <td colSpan={11} className="py-8 text-center text-slate-400 font-sans">
                          No player statistics recorded in this demo.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'rounds' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {tr('Round Summaries & Team Economy', '回合概览与战队经济')}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                      <th className="py-2.5 px-4">{tr('Round', '回合')}</th>
                      <th className="py-2.5 px-3">{tr('Winner', '胜方')}</th>
                      <th className="py-2.5 px-3">{tr('Win Reason', '获胜方式')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('Score', '比分')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('Start → End Tick', '起止 Tick')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('Duration', '耗时')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('CT Equip / Spent', 'CT 装备 / 花费')}</th>
                      <th className="py-2.5 px-4 text-right">{tr('T Equip / Spent', 'T 装备 / 花费')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-tabular tabular-nums">
                    {report.rounds.map((r) => (
                      <tr
                        key={r.isWarmup ? 'warmup' : r.roundNumber}
                        className={r.isWarmup ? 'bg-slate-50/60 hover:bg-slate-50' : 'hover:bg-slate-50/70'}
                      >
                        <td className="py-2.5 px-4 font-semibold text-[#0F172A]">
                          {r.isWarmup || r.roundNumber === 0 ? 'Warmup' : `R${r.roundNumber}`}
                        </td>
                        <td
                          className={`py-2.5 px-3 font-semibold ${
                            r.winner === 'CT'
                              ? 'text-sky-700'
                              : r.winner === 'T'
                              ? 'text-amber-700'
                              : 'text-slate-400'
                          }`}
                        >
                          {r.winner ?? '—'}
                        </td>
                        <td className="py-2.5 px-3 font-sans text-slate-600">
                          {r.winReason ?? '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#0F172A]">
                          {r.ctScoreAfter} – {r.tScoreAfter}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-500">
                          {r.startTick.toLocaleString()} → {r.endTick.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700">
                          {r.durationSec.toFixed(1)}s
                        </td>
                        <td className="py-2.5 px-3 text-right text-sky-800">
                          {formatMoney(r.teamEconomy.ctEquipmentValue)} /{' '}
                          {formatMoney(r.teamEconomy.ctCashSpent)}
                        </td>
                        <td className="py-2.5 px-4 text-right text-amber-800">
                          {formatMoney(r.teamEconomy.tEquipmentValue)} /{' '}
                          {formatMoney(r.teamEconomy.tCashSpent)}
                        </td>
                      </tr>
                    ))}
                    {report.rounds.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-400 font-sans">
                          No rounds decoded in this demo.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'combat' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100">
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  {(['kill', 'damage', 'weapon_fire', 'all'] as CombatFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setCombatFilter(f)}
                      className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                        combatFilter === f
                          ? 'bg-white text-[#0F172A] shadow-sm'
                          : 'text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {f === 'kill'
                        ? tr('Kills', '击杀')
                        : f === 'damage'
                        ? tr('Damage', '伤害')
                        : f === 'weapon_fire'
                        ? tr('Shots', '开火')
                        : tr('All', '全部')}
                    </button>
                  ))}
                </div>

                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={combatSearch}
                    onChange={(e) => setCombatSearch(e.target.value)}
                    placeholder={tr('Filter player, weapon, hitgroup...', '筛选选手、武器、命中部位...')}
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:border-[#0284C7] focus:outline-none"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                      <th className="py-2.5 px-4">Tick (+Sub-tick)</th>
                      <th className="py-2.5 px-3">{tr('Rd', '回合')}</th>
                      <th className="py-2.5 px-3">{tr('Type', '类型')}</th>
                      <th className="py-2.5 px-3">{tr('Attacker', '攻击者')}</th>
                      <th className="py-2.5 px-3">{tr('Victim (Assister)', '受击者 (助攻)')}</th>
                      <th className="py-2.5 px-3">{tr('Weapon', '武器')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('DMG', '伤害')}</th>
                      <th className="py-2.5 px-3">{tr('Hitgroup', '部位')}</th>
                      <th className="py-2.5 px-3">{tr('Modifiers', '状态')}</th>
                      <th className="py-2.5 px-4 text-right">{tr('Observer', '导播机位')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-tabular tabular-nums">
                    {filteredCombat.map((ev, idx) => (
                      <tr key={`${ev.tick}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="py-2 px-4 text-slate-700">
                          {ev.tick}
                          {ev.subtickOffset > 0 && (
                            <span className="text-[#0284C7] ml-1">
                              +{ev.subtickOffset.toFixed(4)}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-500">
                          {ev.roundNumber === 0 ? 'Warmup' : `R${ev.roundNumber}`}
                        </td>
                        <td className="py-2 px-3 font-sans font-medium text-slate-700">
                          {ev.kind}
                        </td>
                        <td className="py-2 px-3 font-sans font-semibold text-[#0F172A]">
                          {ev.attackerName ?? ev.attackerSteamId64 ?? '—'}
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-700">
                          {ev.victimName ?? ev.victimSteamId64 ?? '—'}
                          {ev.assisterName && (
                            <span className="text-slate-400"> (+{ev.assisterName})</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{ev.weapon || '—'}</td>
                        <td className="py-2 px-3 text-right font-semibold text-[#0F172A]">
                          {ev.damage > 0 ? ev.damage : '—'}
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-600">{ev.hitgroup}</td>
                        <td className="py-2 px-3 font-sans text-slate-600">
                          {formatCombatFlags(ev)}
                        </td>
                        <td className="py-2 px-4 text-right font-sans">
                          <button
                            type="button"
                            disabled={!directorTimeline}
                            onClick={() => openQuickCamForCombat(ev)}
                            title={
                              directorTimeline
                                ? 'Queue a Smart Observer camera angle at this combat tick'
                                : 'Enable "Sync Smart Observer director timeline" when parsing to queue cam angles'
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 hover:border-teal-300 text-[11px] font-medium text-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                          >
                            <Camera className="w-3 h-3 text-teal-600" />
                            <span>Queue Cam</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredCombat.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-slate-400 font-sans">
                          No combat events match the active filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'utility' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {tr('Utility & Bomb Events', '道具与 C4 事件')}
                </h2>
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  {(['all', 'smoke', 'flash', 'he', 'molotov', 'blind', 'bomb'] as UtilityFilter[]).map(
                    (f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setUtilityFilter(f)}
                        className={`px-2.5 py-1 rounded text-xs font-medium capitalize cursor-pointer ${
                          utilityFilter === f
                            ? 'bg-white text-[#0F172A] shadow-sm'
                            : 'text-slate-600 hover:text-[#0F172A]'
                        }`}
                      >
                        {f === 'all'
                          ? tr('all', '全部')
                          : f === 'smoke'
                          ? tr('smoke', '烟雾')
                          : f === 'flash'
                          ? tr('flash', '闪光')
                          : f === 'he'
                          ? tr('he', '手雷')
                          : f === 'molotov'
                          ? tr('molotov', '燃烧瓶')
                          : f === 'blind'
                          ? tr('blind', '致盲')
                          : tr('bomb', 'C4')}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                      <th className="py-2.5 px-4">Tick</th>
                      <th className="py-2.5 px-3">{tr('Rd', '回合')}</th>
                      <th className="py-2.5 px-3">{tr('Event', '事件')}</th>
                      <th className="py-2.5 px-3">{tr('Actor', '执行者')}</th>
                      <th className="py-2.5 px-3">{tr('Details', '详情')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('Coordinates (X, Y, Z)', '坐标 (X, Y, Z)')}</th>
                      <th className="py-2.5 px-4 text-right">{tr('Observer', '导播机位')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-tabular tabular-nums">
                    {filteredUtility.map((ev, idx) => (
                      <tr key={`${ev.tick}-${ev.kind}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="py-2 px-4 text-slate-700">{ev.tick}</td>
                        <td className="py-2 px-3 text-slate-500">
                          {ev.roundNumber === 0 ? 'Warmup' : `R${ev.roundNumber}`}
                        </td>
                        <td className="py-2 px-3 font-sans font-semibold text-[#0F172A]">
                          {utilityKindLabel(ev.kind)}
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-700">
                          {ev.actorName ?? ev.actorSteamId64 ?? '—'}
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-600">
                          {ev.kind === 'player_blind'
                            ? `${ev.victimName ?? ev.victimSteamId64 ?? 'Player'} blinded ${ev.blindDurationSec ?? 0}s`
                            : ev.site
                            ? `Site ${ev.site}${ev.hasKit !== undefined ? (ev.hasKit ? ' · Kit' : ' · No Kit') : ''}`
                            : ev.hasKit !== undefined
                            ? ev.hasKit
                              ? 'Has Defuse Kit'
                              : 'No Kit'
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-600">
                          {ev.position
                            ? `${ev.position.x.toFixed(0)}, ${ev.position.y.toFixed(0)}, ${ev.position.z.toFixed(0)}`
                            : '—'}
                        </td>
                        <td className="py-2 px-4 text-right font-sans">
                          <button
                            type="button"
                            disabled={!directorTimeline}
                            onClick={() => openQuickCamForUtility(ev)}
                            title={
                              directorTimeline
                                ? 'Queue a Smart Observer camera angle at this utility/bomb tick'
                                : 'Enable "Sync Smart Observer director timeline" when parsing to queue cam angles'
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 hover:border-teal-300 text-[11px] font-medium text-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                          >
                            <Camera className="w-3 h-3 text-teal-600" />
                            <span>Queue Cam</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredUtility.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400 font-sans">
                          No utility or bomb events match this filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'telemetry' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {tr('Per-Tick Player Telemetry Inspector', '逐帧选手遥测检查器')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {tr(
                      `Showing first ${filteredTelemetry.length.toLocaleString()} of ${report.playerTelemetry.length.toLocaleString()} sampled frames (full dataset included in JSON export).`,
                      `显示前 ${filteredTelemetry.length.toLocaleString()} / ${report.playerTelemetry.length.toLocaleString()} 个采样帧（完整数据可在导出 JSON 中查看）。`,
                    )}
                  </p>
                </div>
                <select
                  value={telemetryPlayerFilter}
                  onChange={(e) => setTelemetryPlayerFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white text-xs text-[#0F172A]"
                >
                  <option value="ALL">{tr('All Players', '全部选手')}</option>
                  {report.players.map((p) => (
                    <option key={p.steamId64} value={p.steamId64}>
                      {p.name} ({p.team})
                    </option>
                  ))}
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                      <th className="py-2.5 px-4">Tick</th>
                      <th className="py-2.5 px-3">{tr('Player', '选手')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('Position (X, Y, Z)', '位置 (X, Y, Z)')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('Pitch / Yaw', '俯仰 / 偏航')}</th>
                      <th className="py-2.5 px-3 text-right">{tr('HP / Armor', '血量 / 护甲')}</th>
                      <th className="py-2.5 px-3">{tr('Weapon', '武器')}</th>
                      <th className="py-2.5 px-3">{tr('States', '状态')}</th>
                      <th className="py-2.5 px-4 text-right">{tr('Observer', '导播机位')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-tabular tabular-nums">
                    {filteredTelemetry.map((f, idx) => {
                      const states: string[] = [];
                      if (f.isScoped) states.push('Scoped');
                      if (f.isCrouching) states.push('Crouch');
                      if (f.isAirborne) states.push('Air');
                      if (f.flashDuration > 0) states.push(`Flash ${f.flashDuration.toFixed(1)}s`);
                      if (!f.isAlive) states.push('Dead');
                      return (
                        <tr key={`${f.tick}-${f.steamId64}-${idx}`} className="hover:bg-slate-50/70">
                          <td className="py-2 px-4 text-slate-700">{f.tick}</td>
                          <td className="py-2 px-3 font-sans font-medium text-[#0F172A]">
                            {f.name}{' '}
                            <span className="text-slate-400 font-mono-tabular">({f.team})</span>
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600">
                            {f.position.x.toFixed(0)}, {f.position.y.toFixed(0)},{' '}
                            {f.position.z.toFixed(0)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600">
                            {f.angles.pitch.toFixed(1)}° / {f.angles.yaw.toFixed(1)}°
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700">
                            {f.health} / {f.armor}
                            {f.hasHelmet ? '+H' : ''}
                          </td>
                          <td className="py-2 px-3 text-slate-700">
                            {f.activeWeapon || '—'}
                            {f.ammoClip > 0 ? ` (${f.ammoClip}/${f.ammoReserve})` : ''}
                          </td>
                          <td className="py-2 px-3 font-sans text-slate-500">
                            {states.length > 0 ? states.join(' · ') : 'Standing'}
                          </td>
                          <td className="py-2 px-4 text-right font-sans">
                            <button
                              type="button"
                              disabled={!directorTimeline}
                              onClick={() => openQuickCamForTelemetry(f)}
                              title={
                                directorTimeline
                                  ? 'Queue a Smart Observer camera angle using this player position/tick'
                                  : 'Enable "Sync Smart Observer director timeline" when parsing to queue cam angles'
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 hover:border-teal-300 text-[11px] font-medium text-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                            >
                              <Camera className="w-3 h-3 text-teal-600" />
                              <span>Queue Cam</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredTelemetry.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-400 font-sans">
                          No telemetry frames captured (enable telemetry extraction above and re-parse).
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
