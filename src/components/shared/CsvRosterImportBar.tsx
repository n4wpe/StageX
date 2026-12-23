import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileDown,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import {
  buildNativeRosterCsvTemplate,
  buildPlayersCsvTemplate,
  buildTeamsCsvTemplate,
  exportPlayersToCsv,
  exportTeamsToCsv,
  STAGEX_PLAYERS_CSV_FILENAME,
  STAGEX_PLAYERS_CSV_HEADERS,
  STAGEX_ROSTER_CSV_FILENAME,
  STAGEX_ROSTER_CSV_HEADERS,
  STAGEX_TEAMS_CSV_FILENAME,
  STAGEX_TEAMS_CSV_HEADERS,
  type CsvImportMode,
  type CsvRosterImportResult,
} from '../../utils/csvRosterImport';

interface CsvRosterImportBarProps {
  mode?: CsvImportMode;
  testIdPrefix?: string;
}

function triggerCsvDownload(csvContent: string, filename: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export const CsvRosterImportBar: React.FC<CsvRosterImportBarProps> = ({
  mode = 'all',
  testIdPrefix = 'csv-roster',
}) => {
  const { teams, players, importCsvRoster } = useStageX();
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [lastResult, setLastResult] = useState<CsvRosterImportResult | null>(null);

  const isTeamsMode = mode === 'teams';
  const isPlayersMode = mode === 'players';

  const headers = isTeamsMode
    ? STAGEX_TEAMS_CSV_HEADERS
    : isPlayersMode
    ? STAGEX_PLAYERS_CSV_HEADERS
    : STAGEX_ROSTER_CSV_HEADERS;

  const titleText = isTeamsMode
    ? 'Teams CSV Import / Export'
    : isPlayersMode
    ? 'Players CSV Import / Export'
    : t('csvTitle');

  const descriptionText = isTeamsMode
    ? `Upload or export teams (${headers.join(', ')}). Updates existing teams by tag or creates new ones.`
    : isPlayersMode
    ? `Upload or export players (${headers.join(', ')}). Links players to registered teams by team_tag & SteamID64.`
    : t('csvDesc', { headers: headers.join(',') });

  const templateLabel = isTeamsMode
    ? 'Teams CSV Template'
    : isPlayersMode
    ? 'Players CSV Template'
    : t('csvDownloadTemplate');

  const importLabel = isImporting
    ? t('csvImportingBtn')
    : isTeamsMode
    ? 'Import Teams CSV'
    : isPlayersMode
    ? 'Import Players CSV'
    : t('csvImportBtn');

  const exportLabel = isTeamsMode ? 'Export Teams CSV' : 'Export Players CSV';
  const canExport = isTeamsMode ? teams.length > 0 : isPlayersMode ? players.length > 0 : false;

  const handleDownloadTemplate = () => {
    if (isTeamsMode) {
      triggerCsvDownload(buildTeamsCsvTemplate(), STAGEX_TEAMS_CSV_FILENAME);
    } else if (isPlayersMode) {
      triggerCsvDownload(buildPlayersCsvTemplate(), STAGEX_PLAYERS_CSV_FILENAME);
    } else {
      triggerCsvDownload(buildNativeRosterCsvTemplate(), STAGEX_ROSTER_CSV_FILENAME);
    }
  };

  const handleExportCurrent = () => {
    if (isTeamsMode) {
      triggerCsvDownload(exportTeamsToCsv(teams), STAGEX_TEAMS_CSV_FILENAME);
    } else if (isPlayersMode) {
      triggerCsvDownload(exportPlayersToCsv(players, teams), STAGEX_PLAYERS_CSV_FILENAME);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isImporting) return;
    setIsImporting(true);
    try {
      const text = await file.text();
      const result = await importCsvRoster(text, mode);
      setLastResult(result);
    } catch (err) {
      setLastResult({
        format: 'INVALID',
        nextTeams: [],
        nextPlayers: [],
        importedTeamsCount: 0,
        importedPlayersCount: 0,
        warnings: [],
        errors: [err instanceof Error ? err.message : 'Failed to read CSV file.'],
        summaryText: isTeamsMode
          ? '0 teams imported'
          : isPlayersMode
          ? '0 players imported'
          : '0 teams, 0 players imported',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const hasImported =
    lastResult !== null &&
    (lastResult.importedTeamsCount > 0 || lastResult.importedPlayersCount > 0);
  const hasErrors = lastResult !== null && lastResult.errors.length > 0;

  return (
    <section
      data-testid={`${testIdPrefix}-bar`}
      data-csv-mode={mode}
      className="bg-white shadow-sm border border-slate-200 rounded-xl px-5 py-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
            <FileSpreadsheet className="w-4 h-4 text-[#0284C7] shrink-0" />
            <span>{titleText}</span>
          </div>
          <p className="text-xs text-[#475569]">{descriptionText}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="download-csv-template-btn"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{templateLabel}</span>
          </button>

          {(isTeamsMode || isPlayersMode) && (
            <button
              type="button"
              disabled={!canExport}
              data-testid={`${testIdPrefix}-export-btn`}
              onClick={handleExportCurrent}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-slate-600" />
              <span>{exportLabel}</span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            data-testid="import-csv-file-input"
            onChange={handleFileSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={isImporting}
            data-testid="import-csv-btn"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{importLabel}</span>
          </button>
        </div>
      </div>

      {lastResult && (
        <div
          data-testid="csv-import-summary"
          className={`rounded-lg border px-3.5 py-2.5 text-xs space-y-1.5 ${
            hasImported && !hasErrors
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : hasImported && hasErrors
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              {hasImported && !hasErrors ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle
                  className={`w-4 h-4 shrink-0 ${
                    hasImported ? 'text-amber-600' : 'text-rose-600'
                  }`}
                />
              )}
              <span>
                {hasImported
                  ? `${lastResult.summaryText} & synced live to HUD.`
                  : 'CSV import skipped — fix validation errors below.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastResult(null)}
              className="text-[11px] font-semibold underline opacity-75 hover:opacity-100 cursor-pointer"
            >
              {t('btnDismiss')}
            </button>
          </div>

          {lastResult.errors.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-rose-800">
              {lastResult.errors.slice(0, 6).map((err, idx) => (
                <li key={`err-${idx}`}>{err}</li>
              ))}
              {lastResult.errors.length > 6 && (
                <li>+{lastResult.errors.length - 6} more validation errors</li>
              )}
            </ul>
          )}

          {lastResult.warnings.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-amber-800">
              {lastResult.warnings.slice(0, 4).map((warn, idx) => (
                <li key={`warn-${idx}`}>{warn}</li>
              ))}
              {lastResult.warnings.length > 4 && (
                <li>+{lastResult.warnings.length - 4} more warnings</li>
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};
