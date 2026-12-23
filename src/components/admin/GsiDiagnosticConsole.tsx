import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Radio,
  Server,
  Terminal,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useLanguage, useTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import { interpolate } from '../../i18n/translations';
import { buildGsiEndpointUrl } from '../../utils/gsiConfig';
import { computeGsiConnectionStatus, formatGsiStatusLabel } from '../../utils/stagexLogic';

export function GsiDiagnosticConsole() {
  const { gsiDebugLogs, gsiLastPacketMs, socketStatus, live, clearGsiDebugLogs } = useStageX();
  const { t } = useTranslation();
  const { ui } = useLanguage();
  const diag = ui.settings.diagnosticsUi;
  const [isExpanded, setIsExpanded] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const gsiHealth = computeGsiConnectionStatus(socketStatus, gsiLastPacketMs);
  const gsiLabel = formatGsiStatusLabel(gsiHealth, live.gameSource);
  const last10Packets = gsiDebugLogs.slice(0, 10);
  const lastPacketAgeSec =
    typeof gsiLastPacketMs === 'number'
      ? Math.max(0, Math.floor((nowMs - gsiLastPacketMs) / 1000))
      : null;

  return (
    <section
      data-testid="gsi-diagnostic-console"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Clean Header Bar */}
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Terminal className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">{t('gsiDiagTitle')}</h2>
              <span
                className={`text-[11px] font-mono-tabular font-semibold uppercase ${
                  gsiHealth === 'LIVE'
                    ? 'text-emerald-700'
                    : gsiHealth === 'IDLE'
                    ? 'text-amber-700'
                    : 'text-rose-700'
                }`}
              >
                · {gsiLabel}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{diag.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-50 border border-slate-200 text-xs font-mono-tabular tabular-nums">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-500">{t('liveLastPacket')}</span>
            {lastPacketAgeSec !== null ? (
              <span
                className={`font-semibold ${
                  lastPacketAgeSec <= 10 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {interpolate(diag.agoSec, { sec: lastPacketAgeSec })}
              </span>
            ) : (
              <span className="text-slate-500">{t('gsiDiagNoneYet')}</span>
            )}
          </div>

          <button
            type="button"
            data-testid="gsi-diagnostic-clear-btn"
            onClick={clearGsiDebugLogs}
            disabled={gsiDebugLogs.length === 0}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-200 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
            <span>{ui.common.clear}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="p-1.5 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 transition-colors cursor-pointer"
            aria-label={isExpanded ? ui.common.close : ui.common.open}
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="p-5 space-y-4">
          {/* Compact Connection Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono-tabular border-b border-slate-100 pb-4">
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-slate-500 flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[#0284C7]" />
                {diag.socketBridge}
              </span>
              <span
                className={`font-semibold uppercase ${
                  socketStatus === 'CONNECTED' ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {socketStatus}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-slate-500 flex items-center gap-1.5 shrink-0">
                <Server className="w-3.5 h-3.5 text-[#D97706]" />
                {diag.gsiEndpoint}
              </span>
              <span className="font-semibold text-[#0F172A] truncate" title={buildGsiEndpointUrl()}>
                {buildGsiEndpointUrl()}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-slate-500 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-600" />
                {diag.packetsCached}
              </span>
              <span className="font-semibold text-[#0F172A] tabular-nums">
                {interpolate(diag.entriesUnit, { count: gsiDebugLogs.length })}
              </span>
            </div>
          </div>

          {/* Diagnostic Feed (Last 10 Packets) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 font-mono-tabular">
              <span className="font-semibold text-slate-700">{diag.feedHeader}</span>
              <span>{t('gsiDiagSortedNewest')}</span>
            </div>

            {last10Packets.length === 0 ? (
              <div
                data-testid="gsi-diagnostic-empty"
                className="py-8 text-center text-xs font-mono-tabular text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg flex flex-col items-center justify-center gap-1.5"
              >
                <WifiOff className="w-5 h-5 text-slate-400" />
                <span className="text-[#0F172A] font-semibold">{t('gsiDiagEmpty')}</span>
                <span className="text-[11px] text-slate-500">
                  <code className="text-[#0284C7]">gamestate_integration_stagex.cfg</code> →{' '}
                  <code className="text-[#0F172A]">{buildGsiEndpointUrl()}</code>
                </span>
              </div>
            ) : (
              <div
                data-testid="gsi-diagnostic-feed"
                className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white overflow-hidden"
              >
                {last10Packets.map((entry, index) => {
                  const packetDate = new Date(entry.receivedAtMs);
                  const timeFormatted = packetDate.toLocaleTimeString();
                  const msPart = String(packetDate.getMilliseconds()).padStart(3, '0');
                  const ageSec = Math.max(0, Math.floor((nowMs - entry.receivedAtMs) / 1000));
                  const appid = entry.appid ?? 730;

                  return (
                    <div
                      key={entry.id}
                      data-testid="gsi-diagnostic-entry"
                      className="px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs font-mono-tabular tabular-nums hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-slate-400 font-semibold text-[11px]">
                          #{index + 1}
                        </span>

                        <span
                          data-testid="gsi-diagnostic-timestamp"
                          className="font-semibold text-[#0F172A] flex items-center gap-1.5"
                        >
                          <span>{timeFormatted}.{msPart}</span>
                          <span className="text-[10px] text-slate-500 font-normal">
                            ({interpolate(diag.agoSec, { sec: ageSec })})
                          </span>
                        </span>

                        <span
                          data-testid="gsi-diagnostic-appid"
                          className="text-[#0284C7] font-semibold text-[11px]"
                        >
                          AppID: {appid}
                        </span>

                        <span
                          className={`font-semibold uppercase text-[10px] ${
                            entry.gameSource === 'CSGO_LEGACY'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {entry.gameSource === 'CSGO_LEGACY' ? 'CS:GO' : 'CS2'}
                        </span>

                        {entry.port && (
                          <span className="text-slate-400 text-[11px]">:{entry.port}</span>
                        )}

                        <span className="text-[#0F172A] font-medium truncate">
                          {entry.mapName || 'menu/lobby'}
                        </span>

                        {entry.roundPhase && (
                          <span className="text-emerald-700 font-semibold uppercase text-[10px]">
                            [{entry.roundPhase}]
                          </span>
                        )}

                        {entry.bombState && (
                          <span className="text-rose-700 font-semibold uppercase text-[10px]">
                            C4: {entry.bombState}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-slate-500 shrink-0 text-[11px]">
                        <span>{interpolate(diag.playersCount, { count: entry.playerCount })}</span>
                        <span className="text-slate-400 truncate max-w-[180px]">
                          {entry.payloadKeys.slice(0, 4).join(', ')}
                          {entry.payloadKeys.length > 4 ? '...' : ''}
                        </span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>OK</span>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
