import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  FileUp,
  FolderOpen,
  Loader2,
  RotateCcw,
  Upload,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { ParsedDemoMatchReport } from '../../types/demoParser';
import {
  parseLocalDemoPath,
  uploadDemoFileToParser,
} from '../../services/demoParserClient';
import {
  buildDemoImportPlayersBatch,
  extractDemoPlayerCandidates,
} from '../../utils/demoPlayerImport';

function formatWeaponDisplay(weapon: string | null): string {
  if (!weapon) return '—';
  const upperMap: Record<string, string> = {
    ak47: 'AK-47',
    m4a1: 'M4A4',
    m4a1_s: 'M4A1-S',
    awp: 'AWP',
    deagle: 'Deagle',
    usp_silencer: 'USP-S',
    glock: 'Glock-18',
    famas: 'FAMAS',
    galilar: 'Galil AR',
    ssg08: 'SSG 08',
    mac10: 'MAC-10',
    mp9: 'MP9',
    mp7: 'MP7',
    p90: 'P90',
    p250: 'P250',
    fiveseven: 'Five-SeveN',
    tec9: 'Tec-9',
    cz75a: 'CZ75-Auto',
    aug: 'AUG',
    sg556: 'SG 553',
    hegrenade: 'HE',
    inferno: 'Molotov',
    molotov: 'Molotov',
  };
  return upperMap[weapon.toLowerCase()] ?? weapon.toUpperCase();
}

export interface DemoPlayerRosterImporterProps {
  onViewDirectory?: () => void;
}

export function DemoPlayerRosterImporter({
  onViewDirectory,
}: DemoPlayerRosterImporterProps = {}) {
  const { players, teams, matchConfig, upsertPlayersBatch } = useStageX();
  const { config, commandToken, pickLocalDemoFile } = useSmartObserver();
  const { tr } = useUiTranslation();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isPickingLocal, setIsPickingLocal] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const [report, setReport] = useState<ParsedDemoMatchReport | null>(null);
  const [selectedSteamIds, setSelectedSteamIds] = useState<Set<string>>(new Set());
  const [aliasOverrides, setAliasOverrides] = useState<Record<string, string>>({});
  const [teamOverrides, setTeamOverrides] = useState<Record<string, string>>({});
  const [autoImportOnExtract, setAutoImportOnExtract] = useState(true);
  const [hideBots, setHideBots] = useState(true);
  const [updateExistingStats, setUpdateExistingStats] = useState(true);
  const [updateExistingTeam, setUpdateExistingTeam] = useState(false);
  const [copiedSteamId, setCopiedSteamId] = useState<string | null>(null);

  const apiOpts = useMemo(
    () => ({
      endpointUrl: config.commandEndpoint,
      token: commandToken,
    }),
    [config.commandEndpoint, commandToken],
  );

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const candidates = useMemo(() => {
    if (!report) return [];
    return extractDemoPlayerCandidates(report, players, matchConfig, teams);
  }, [report, players, matchConfig, teams]);

  const botCount = useMemo(
    () => candidates.filter((c) => c.isBot).length,
    [candidates],
  );

  const visibleCandidates = useMemo(
    () => (hideBots ? candidates.filter((c) => !c.isBot) : candidates),
    [candidates, hideBots],
  );

  const newCandidatesCount = useMemo(
    () => candidates.filter((c) => !c.isBot && !c.existingPlayer).length,
    [candidates],
  );

  const selectedVisibleCount = useMemo(
    () => visibleCandidates.filter((c) => selectedSteamIds.has(c.steamId64)).length,
    [visibleCandidates, selectedSteamIds],
  );

  const applyParsedReport = (parsed: ParsedDemoMatchReport) => {
    setReport(parsed);
    setAliasOverrides({});
    setTeamOverrides({});
    setImportNotice(null);
    const extracted = extractDemoPlayerCandidates(parsed, players, matchConfig, teams);
    const nonBotCandidates = extracted.filter((c) => !c.isBot);

    if (extracted.length === 0) {
      setSelectedSteamIds(new Set());
      setErrorMessage(
        tr(
          `Demo parsed (${parsed.matchMetadata.mapName}, ${parsed.matchMetadata.engine}), but no player records were found in this .dem file.`,
          `录像已解析（${parsed.matchMetadata.mapName}，${parsed.matchMetadata.engine}），但未在该 .dem 文件中找到选手记录。`,
        ),
      );
      return;
    }

    if (autoImportOnExtract && nonBotCandidates.length > 0) {
      const autoSelected = new Set(nonBotCandidates.map((c) => c.steamId64));
      const { batch, createdCount, updatedCount, linkedAltIdCount } =
        buildDemoImportPlayersBatch({
          candidates: nonBotCandidates,
          selectedSteamIds: autoSelected,
          aliasOverrides: {},
          teamOverrides: {},
          existingPlayers: players,
          updateExistingStats,
          updateExistingTeam,
        });

      if (batch.length > 0) {
        upsertPlayersBatch(batch);
        const parts: string[] = [];
        if (createdCount > 0) {
          parts.push(tr(`${createdCount} added`, `新增 ${createdCount} 名`));
        }
        if (updatedCount > 0) {
          parts.push(tr(`${updatedCount} updated`, `更新 ${updatedCount} 名`));
        }
        if (linkedAltIdCount > 0) {
          parts.push(tr(`${linkedAltIdCount} alt ID linked`, `关联 ${linkedAltIdCount} 个备用 ID`));
        }
        setImportNotice(
          tr(
            `Extracted & saved ${batch.length} player${batch.length === 1 ? '' : 's'} to Player Directory (${parts.join(', ')}). You can still edit aliases/teams below and re-apply.`,
            `已提取并自动保存 ${batch.length} 名选手至选手目录（${parts.join('，')}）。您仍可在下方修改昵称或战队并重新应用。`,
          ),
        );
      }
      // Keep all extracted non-bot players selected so the operator can easily tweak teams/aliases and click Apply again
      setSelectedSteamIds(autoSelected);
      return;
    }

    const defaults = new Set<string>();
    for (const c of extracted) {
      if (!c.isBot && !c.existingPlayer) {
        defaults.add(c.steamId64);
      }
    }
    setSelectedSteamIds(defaults);
  };

  const handleParseFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.dem')) {
      setErrorMessage(
        tr(
          'Select a valid CS2 or CS:GO .dem replay file.',
          '请选择有效的 CS2 或 CS:GO .dem 录像文件。',
        ),
      );
      return;
    }

    setErrorMessage(null);
    setImportNotice(null);
    setIsParsing(true);
    setUploadPct(0);
    try {
      const res = await uploadDemoFileToParser(file, {
        ...apiOpts,
        includeTelemetry: false,
        syncSmartObserver: false,
        persistReport: false,
        onUploadProgress: (pct) => setUploadPct(pct),
      });
      if (!res.ok || !res.report) {
        setErrorMessage(
          res.error ||
            tr('Failed to extract players from .dem file.', '从 .dem 文件提取选手失败。'),
        );
        return;
      }
      applyParsedReport(res.report);
    } finally {
      setIsParsing(false);
    }
  };

  const handlePickLocalPath = async () => {
    setErrorMessage(null);
    setImportNotice(null);
    setIsPickingLocal(true);
    try {
      const picked = await pickLocalDemoFile();
      if (picked.cancelled || !picked.path) {
        if (!picked.ok && picked.error) {
          setErrorMessage(picked.error);
        }
        return;
      }
      setIsParsing(true);
      setUploadPct(100);
      const res = await parseLocalDemoPath(picked.path, {
        ...apiOpts,
        includeTelemetry: false,
        syncSmartObserver: false,
        persistReport: false,
      });
      if (!res.ok || !res.report) {
        setErrorMessage(
          res.error ||
            tr('Failed to extract players from local .dem file.', '从本地 .dem 文件提取选手失败。'),
        );
        return;
      }
      applyParsedReport(res.report);
    } finally {
      setIsPickingLocal(false);
      setIsParsing(false);
    }
  };

  const handleToggleSelect = (steamId64: string) => {
    setSelectedSteamIds((prev) => {
      const next = new Set(prev);
      if (next.has(steamId64)) next.delete(steamId64);
      else next.add(steamId64);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    setSelectedSteamIds((prev) => {
      const next = new Set(prev);
      for (const c of visibleCandidates) {
        next.add(c.steamId64);
      }
      return next;
    });
  };

  const handleSelectNewOnly = () => {
    const next = new Set<string>();
    for (const c of visibleCandidates) {
      if (!c.existingPlayer) next.add(c.steamId64);
    }
    setSelectedSteamIds(next);
  };

  const handleClearSelection = () => {
    setSelectedSteamIds(new Set());
  };

  const handleBulkAssignSideTeam = (side: 'CT' | 'T', teamId: string) => {
    setTeamOverrides((prev) => {
      const next = { ...prev };
      for (const c of candidates) {
        if (c.team === side && !c.isBot) {
          next[c.steamId64] = teamId;
        }
      }
      return next;
    });
  };

  const handleCopySteamId = async (steamId64: string) => {
    try {
      await navigator.clipboard?.writeText(steamId64);
    } catch {
      // Ignore clipboard restriction
    }
    setCopiedSteamId(steamId64);
    window.setTimeout(() => {
      setCopiedSteamId((prev) => (prev === steamId64 ? null : prev));
    }, 1500);
  };

  const handleImportSelected = () => {
    const visibleSelectedSet = new Set(
      visibleCandidates
        .filter((c) => selectedSteamIds.has(c.steamId64))
        .map((c) => c.steamId64),
    );
    if (visibleSelectedSet.size === 0) return;

    const { batch, createdCount, updatedCount, linkedAltIdCount } =
      buildDemoImportPlayersBatch({
        candidates: visibleCandidates,
        selectedSteamIds: visibleSelectedSet,
        aliasOverrides,
        teamOverrides,
        existingPlayers: players,
        updateExistingStats,
        updateExistingTeam,
      });

    if (batch.length === 0) return;
    upsertPlayersBatch(batch);

    const parts: string[] = [];
    if (createdCount > 0) {
      parts.push(tr(`${createdCount} added`, `新增 ${createdCount} 名`));
    }
    if (updatedCount > 0) {
      parts.push(tr(`${updatedCount} updated`, `更新 ${updatedCount} 名`));
    }
    if (linkedAltIdCount > 0) {
      parts.push(tr(`${linkedAltIdCount} alt ID linked`, `关联 ${linkedAltIdCount} 个备用 ID`));
    }

    setImportNotice(
      tr(
        `Imported ${batch.length} player${batch.length === 1 ? '' : 's'} (${parts.join(', ')}). Existing avatars, roles, countries, and VDO.Ninja links were preserved.`,
        `已导入 ${batch.length} 名选手（${parts.join('，')}）。已有头像、位置、国家及 VDO.Ninja 链接均已保留。`,
      ),
    );
    setSelectedSteamIds(new Set());
  };

  const handleReset = () => {
    setReport(null);
    setSelectedSteamIds(new Set());
    setAliasOverrides({});
    setTeamOverrides({});
    setErrorMessage(null);
    setImportNotice(null);
    setUploadPct(0);
  };

  return (
    <section
      data-testid="demo-player-roster-importer"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <FileUp className="w-4 h-4 mt-1 shrink-0 text-[#0284C7]" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#0F172A]">
                {tr('Import Players from .dem Replay', '从 .dem 录像导入选手')}
              </h2>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono-tabular font-bold uppercase border bg-sky-50 text-[#0284C7] border-sky-200">
                CS2 / CS:GO
              </span>
            </div>
            <p className="text-xs text-[#475569] mt-0.5">
              {tr(
                'Upload a .dem file to extract player aliases, SteamID64s, sides, weapon kills, and match stats without overwriting your active Director demo report.',
                '上传 .dem 文件以提取选手昵称、SteamID64、阵营、武器击杀与比赛数据，不会覆盖当前导播录像报告。',
              )}
            </p>
          </div>
        </div>

        {report && (
          <button
            type="button"
            data-testid="demo-player-importer-reset"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-slate-700 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr('Upload Another .dem', '重新上传 .dem')}</span>
          </button>
        )}
      </div>

      {/* Upload Dropzone */}
      <div
        data-testid="demo-player-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          if (!isParsing) setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          if (isParsing) return;
          const file = e.dataTransfer.files?.[0];
          if (file) void handleParseFile(file);
        }}
        className={`rounded-xl border-2 border-dashed p-5 transition-colors ${
          isDragOver
            ? 'border-[#0284C7] bg-sky-50/70'
            : 'border-slate-300 bg-[#F8FAFC]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".dem"
          data-testid="demo-player-file-input"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void handleParseFile(file);
          }}
        />

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
              {isParsing ? (
                <Loader2 className="w-5 h-5 text-[#0284C7] animate-spin" />
              ) : (
                <Upload className="w-5 h-5 text-[#0284C7]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#0F172A]">
                {isParsing
                  ? tr(
                      uploadPct < 100
                        ? `Uploading .dem (${uploadPct}%)...`
                        : 'Extracting player profiles from .dem...',
                      uploadPct < 100
                        ? `正在上传 .dem (${uploadPct}%)...`
                        : '正在从 .dem 提取选手档案...',
                    )
                  : tr(
                      'Drop a .dem file here or choose from disk',
                      '拖拽 .dem 文件到此处，或从本地选择',
                    )}
              </div>
              <div className="text-[11px] text-[#475569] mt-0.5">
                {tr(
                  'Extracts names, SteamID64s, CT/T sides, K/D/A, ADR, HS%, KAST%, opening kills, multi-kills, and signature weapons.',
                  '提取昵称、SteamID64、CT/T 阵营、K/D/A、ADR、爆头率、KAST%、首杀、多杀及招牌武器。',
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isParsing || isPickingLocal}
              data-testid="demo-player-browse-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:bg-slate-300 text-white text-xs font-bold transition-colors shadow-xs"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{tr('Choose .dem File', '选择 .dem 文件')}</span>
            </button>

            <button
              type="button"
              disabled={isParsing || isPickingLocal}
              data-testid="demo-player-local-pick-btn"
              onClick={() => void handlePickLocalPath()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{tr('Local Path', '本地路径')}</span>
            </button>
          </div>
        </div>

        {isParsing && (
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full bg-[#0284C7] transition-all duration-200"
              style={{ width: `${Math.max(8, uploadPct)}%` }}
            />
          </div>
        )}
        <div className="mt-3 pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-[#0F172A] font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="demo-player-auto-import-toggle"
              checked={autoImportOnExtract}
              onChange={(e) => setAutoImportOnExtract(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            <span>
              {tr(
                'Automatically add extracted players to Player Directory',
                '提取完成后自动将选手保存到选手目录',
              )}
            </span>
          </label>
          <span className="text-[11px] text-[#475569]">
            {tr(
              'Preserves existing avatars, roles, countries & VDO.Ninja links',
              '自动保留已有头像、位置、国家及 VDO.Ninja 链接',
            )}
          </span>
        </div>
      </div>

      {/* Notices */}
      {errorMessage && (
        <div
          data-testid="demo-player-error"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      {importNotice && (
        <div
          data-testid="demo-player-import-notice"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{importNotice}</span>
          </div>
          {onViewDirectory && (
            <button
              type="button"
              data-testid="demo-player-view-directory-btn"
              onClick={onViewDirectory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors shrink-0 cursor-pointer"
            >
              <span>{tr('View in Directory', '前往选手目录')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Parsed Match Summary + Review List */}
      {report && (
        <div className="space-y-3">
          {/* Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] border border-slate-200 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#0F172A]">
              <span className="font-semibold truncate max-w-[260px]" title={report.matchMetadata.fileName}>
                {report.matchMetadata.fileName}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono-tabular text-[10px] font-bold text-slate-700">
                {report.matchMetadata.mapName}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono-tabular text-[10px] font-bold text-slate-600">
                {report.matchMetadata.magic}
              </span>
              <span className="font-mono-tabular text-slate-600 tabular-nums">
                CT {report.matchMetadata.ctScore} : {report.matchMetadata.tScore} T · {report.rounds.length}{' '}
                {tr('rounds', '回合')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular text-[#475569]">
              <span>
                {candidates.length - botCount} {tr('Players', '名选手')}
                {botCount > 0 ? ` · ${botCount} ${tr('Bots', 'Bot')}` : ''}
              </span>
              <span className={newCandidatesCount > 0 ? 'text-[#D97706] font-semibold' : 'text-emerald-700 font-semibold'}>
                {newCandidatesCount} {tr('New', '未入库')}
              </span>
            </div>
          </div>

          {/* Options & Bulk Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
              {botCount > 0 && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hideBots}
                    onChange={(e) => setHideBots(e.target.checked)}
                    className="rounded border-slate-300 text-[#0284C7]"
                  />
                  <span>{tr('Hide Bots', '隐藏 Bot')}</span>
                </label>
              )}

              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={updateExistingStats}
                  onChange={(e) => setUpdateExistingStats(e.target.checked)}
                  className="rounded border-slate-300 text-[#0284C7]"
                />
                <span>{tr('Update stats for existing players', '更新已有选手数据')}</span>
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={updateExistingTeam}
                  onChange={(e) => setUpdateExistingTeam(e.target.checked)}
                  className="rounded border-slate-300 text-[#0284C7]"
                />
                <span>{tr('Overwrite team for existing', '覆盖已有选手战队')}</span>
              </label>
            </div>

            {teams.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0284C7]">
                  <span>CT →</span>
                  <select
                    aria-label="Bulk assign CT team"
                    defaultValue=""
                    onChange={(e) => handleBulkAssignSideTeam('CT', e.target.value)}
                    className="px-2 py-1 bg-white border border-slate-300 rounded-md text-xs text-[#0F172A] font-normal"
                  >
                    <option value="">{tr('No Team', '无战队')}</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.shortName} · {t.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700">
                  <span>T →</span>
                  <select
                    aria-label="Bulk assign T team"
                    defaultValue=""
                    onChange={(e) => handleBulkAssignSideTeam('T', e.target.value)}
                    className="px-2 py-1 bg-white border border-slate-300 rounded-md text-xs text-[#0F172A] font-normal"
                  >
                    <option value="">{tr('No Team', '无战队')}</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.shortName} · {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          {/* Selection Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleSelectNewOnly}
                className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[11px] font-semibold text-slate-700 transition-colors"
              >
                {tr('Select New', '全选未入库')}
              </button>
              <button
                type="button"
                onClick={handleSelectAllVisible}
                className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[11px] font-semibold text-slate-700 transition-colors"
              >
                {tr('Select All', '全选')}
              </button>
              <button
                type="button"
                onClick={handleClearSelection}
                className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[11px] font-semibold text-slate-700 transition-colors"
              >
                {tr('Clear', '清空选择')}
              </button>
            </div>

            <button
              type="button"
              data-testid="demo-player-import-submit"
              disabled={selectedVisibleCount === 0}
              onClick={handleImportSelected}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold transition-colors shadow-xs"
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                {tr(
                  `Import Selected (${selectedVisibleCount})`,
                  `导入选中选手 (${selectedVisibleCount})`,
                )}
              </span>
            </button>
          </div>

          {/* Player Candidates List */}
          {visibleCandidates.length === 0 ? (
            <div className="py-8 px-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-center text-xs text-[#475569] space-y-2">
              {candidates.length > 0 && hideBots ? (
                <>
                  <div>
                    {tr(
                      `Found ${candidates.length} bot player${candidates.length === 1 ? '' : 's'} (currently hidden by "Hide Bots").`,
                      `检测到 ${candidates.length} 名 Bot 选手（当前被“隐藏 Bot”过滤）。`,
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setHideBots(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
                  >
                    {tr('Show Bots', '显示 Bot')}
                  </button>
                </>
              ) : (
                <div>
                  {tr(
                    'No players found in this .dem file.',
                    '未在此 .dem 文件中检测到选手记录。',
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {visibleCandidates.map((c) => {
                const isSelected = selectedSteamIds.has(c.steamId64);
                const aliasValue = Object.prototype.hasOwnProperty.call(
                  aliasOverrides,
                  c.steamId64,
                )
                  ? aliasOverrides[c.steamId64]
                  : c.name;
                const selectedTeamId = Object.prototype.hasOwnProperty.call(
                  teamOverrides,
                  c.steamId64,
                )
                  ? teamOverrides[c.steamId64]
                  : c.existingPlayer && !updateExistingTeam
                  ? c.existingPlayer.teamId
                  : c.suggestedTeamId;
                const existingTeam = c.existingPlayer?.teamId
                  ? teamMap.get(c.existingPlayer.teamId)
                  : undefined;
                const isCopied = copiedSteamId === c.steamId64;

                return (
                  <div
                    key={c.steamId64}
                    data-testid={`demo-player-row-${c.steamId64}`}
                    className={`px-3.5 py-2.5 rounded-lg border flex flex-wrap items-center justify-between gap-3 transition-colors ${
                      isSelected
                        ? 'bg-sky-50/60 border-sky-300'
                        : c.existingPlayer
                        ? 'bg-[#F8FAFC] border-slate-200'
                        : 'bg-amber-50/60 border-amber-200'
                    }`}
                  >
                    {/* Left: Checkbox, Side, Editable Alias, SteamID64, Stats */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.name}`}
                        checked={isSelected}
                        onChange={() => handleToggleSelect(c.steamId64)}
                        className="mt-1.5 rounded border-slate-300 text-[#0284C7] shrink-0"
                      />

                      <span
                        className={`mt-1 px-2 py-0.5 rounded text-[10px] font-mono-tabular font-bold uppercase border shrink-0 ${
                          c.isBot
                            ? 'bg-slate-100 text-slate-600 border-slate-300'
                            : c.team === 'CT'
                            ? 'bg-sky-50 text-[#0284C7] border-sky-200'
                            : c.team === 'T'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {c.isBot ? 'BOT' : c.team}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            aria-label={`Alias for ${c.steamId64}`}
                            value={aliasValue}
                            onChange={(e) =>
                              setAliasOverrides((prev) => ({
                                ...prev,
                                [c.steamId64]: e.target.value,
                              }))
                            }
                            className="px-2 py-0.5 rounded border border-slate-300 bg-white text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7] w-44 max-w-full"
                          />

                          <span className="font-mono-tabular text-[11px] text-[#475569] tabular-nums">
                            {c.steamId64}
                          </span>

                          <button
                            type="button"
                            aria-label={`Copy SteamID64 for ${c.name}`}
                            onClick={() => void handleCopySteamId(c.steamId64)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[10px] font-mono-tabular text-slate-700 transition-colors"
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span className="text-emerald-700 font-semibold">
                                  {tr('Copied', '已复制')}
                                </span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{tr('Copy', '复制')}</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono-tabular text-slate-600 tabular-nums">
                          <span>
                            K/D/A <strong className="text-[#0F172A]">{c.kills}/{c.deaths}/{c.assists}</strong>
                          </span>
                          <span>
                            ADR <strong className="text-[#0F172A]">{c.adr.toFixed(1)}</strong>
                          </span>
                          <span>
                            HS <strong className="text-[#0F172A]">{c.hsPercent}%</strong>
                          </span>
                          <span>
                            KAST <strong className="text-[#0F172A]">{c.kastPercent}%</strong>
                          </span>
                          {c.openingKills > 0 && (
                            <span>
                              FK <strong className="text-[#0F172A]">{c.openingKills}</strong>
                            </span>
                          )}
                          {c.multiKills > 0 && (
                            <span>
                              MK <strong className="text-[#0F172A]">{c.multiKills}</strong>
                            </span>
                          )}
                          {c.signatureWeapon && (
                            <span>
                              {tr('Top', '主力')}{' '}
                              <strong className="text-[#0F172A]">
                                {formatWeaponDisplay(c.signatureWeapon)}
                              </strong>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Status Badge + Team Assignment */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {c.existingPlayer ? (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono-tabular font-bold uppercase ${
                            c.matchMethod === 'NAME_MATCH'
                              ? 'bg-sky-50 border-sky-200 text-[#0284C7]'
                              : c.matchMethod === 'ALT_ID'
                              ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          }`}
                        >
                          <UserCheck className="w-3 h-3" />
                          <span>
                            {c.matchMethod === 'NAME_MATCH'
                              ? tr('Name Match', '昵称匹配')
                              : c.matchMethod === 'ALT_ID'
                              ? tr('Alt ID', '备用 ID')
                              : tr('In Roster', '已在库中')}
                            {existingTeam ? ` · ${existingTeam.shortName}` : ''}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-mono-tabular font-bold text-amber-800 uppercase">
                          <UserPlus className="w-3 h-3" />
                          <span>{tr('New', '未入库')}</span>
                        </span>
                      )}

                      <select
                        aria-label={`Assign team for ${c.name}`}
                        data-testid={`demo-player-team-${c.steamId64}`}
                        value={selectedTeamId}
                        disabled={Boolean(c.existingPlayer && !updateExistingTeam)}
                        onChange={(e) =>
                          setTeamOverrides((prev) => ({
                            ...prev,
                            [c.steamId64]: e.target.value,
                          }))
                        }
                        className="px-2.5 py-1.5 bg-white border border-slate-300 disabled:bg-slate-100 disabled:text-slate-500 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                      >
                        <option value="">{tr('No Team', '无战队')}</option>
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.shortName} · {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
