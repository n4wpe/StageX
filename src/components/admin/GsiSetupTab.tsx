import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import {
  buildGsiCfgContent,
  buildGsiEndpointUrl,
  CS2_DEATHNOTICES_CMD,
  CS2_GSI_PATH,
  CSGO_LEGACY_GSI_PATH,
  downloadGsiConfigFile,
} from '../../utils/gsiConfig';
import {
  POOF_DOCS_URL,
  POOF_WEBSITE_URL,
  REMOVE_BG_CONFIG_EVENT,
  fetchRemoveBgServerStatus,
  getAutoRemoveBgPreference,
  isRemoveBgConfigured,
  savePoofApiKeyOnServer,
  setAutoRemoveBgPreference,
  type RemoveBgServerStatus,
} from '../../utils/removeBg';

interface GsiSetupTabProps {
  onOpenWelcomeWizard?: () => void;
  poofKeyDraft?: string;
  onChangePoofKey?: (next: string) => void;
  onPoofKeySaved?: () => void;
  autoRemoveBgDraft?: boolean;
  onChangeAutoRemoveBg?: (next: boolean) => void;
}

export function GsiSetupTab({
  onOpenWelcomeWizard,
  poofKeyDraft,
  onChangePoofKey,
  onPoofKeySaved,
  autoRemoveBgDraft,
  onChangeAutoRemoveBg,
}: GsiSetupTabProps = {}) {
  const {
    sharedPreferences,
    updateSharedPreferences,
    showCs2Ui,
    showCsgoUi,
  } = useStageX();
  const { ui } = useLanguage();

  const [copiedCfg, setCopiedCfg] = useState(false);

  const [localPoofKeyInput, setLocalPoofKeyInput] = useState<string>('');
  const poofKeyInput = poofKeyDraft !== undefined ? poofKeyDraft : localPoofKeyInput;
  const setPoofKeyInput = (next: string) => {
    if (onChangePoofKey) {
      onChangePoofKey(next);
    } else {
      setLocalPoofKeyInput(next);
    }
  };
  const [showPoofKey, setShowPoofKey] = useState(false);
  const [localAutoRemoveBgDefault, setLocalAutoRemoveBgDefault] = useState<boolean>(
    () => sharedPreferences.autoRemoveBgOnUpload ?? getAutoRemoveBgPreference(),
  );
  const autoRemoveBgDefault =
    autoRemoveBgDraft !== undefined ? autoRemoveBgDraft : localAutoRemoveBgDefault;
  const [poofServerStatus, setPoofServerStatus] = useState<RemoveBgServerStatus>({
    configured: false,
    source: 'none',
    provider: 'none',
  });
  const [isSavingPoofKey, setIsSavingPoofKey] = useState(false);
  const [poofFeedback, setPoofFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (autoRemoveBgDraft !== undefined) return;
    setLocalAutoRemoveBgDefault(sharedPreferences.autoRemoveBgOnUpload);
    setAutoRemoveBgPreference(sharedPreferences.autoRemoveBgOnUpload);
  }, [sharedPreferences.autoRemoveBgOnUpload, autoRemoveBgDraft]);

  useEffect(() => {
    let active = true;
    const syncStatus = () => {
      void fetchRemoveBgServerStatus().then((status) => {
        if (active) setPoofServerStatus(status);
      });
      if (autoRemoveBgDraft === undefined) {
        setLocalAutoRemoveBgDefault(sharedPreferences.autoRemoveBgOnUpload ?? getAutoRemoveBgPreference());
      }
    };
    syncStatus();
    window.addEventListener(REMOVE_BG_CONFIG_EVENT, syncStatus);
    return () => {
      active = false;
      window.removeEventListener(REMOVE_BG_CONFIG_EVENT, syncStatus);
    };
  }, [sharedPreferences.autoRemoveBgOnUpload, autoRemoveBgDraft]);

  const poofConnected = isRemoveBgConfigured(poofServerStatus.configured);
  const gen = ui.settings.general;

  const handleSavePoofKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPoofKey) return;
    const trimmed = poofKeyInput.trim();
    setIsSavingPoofKey(true);
    setPoofFeedback(null);

    try {
      const result = await savePoofApiKeyOnServer(trimmed);
      if (result.ok && result.status) {
        setPoofServerStatus(result.status);
        setPoofKeyInput('');
        onPoofKeySaved?.();
        setPoofFeedback({
          type: trimmed ? 'success' : 'info',
          text: trimmed ? gen.poofKeySavedMsg : gen.poofKeyClearedMsg,
        });
      } else {
        setPoofFeedback({
          type: 'error',
          text: result.error || 'Failed to save Poof API key.',
        });
      }
    } finally {
      setIsSavingPoofKey(false);
    }
  };

  const handleClearPoofKey = async () => {
    if (isSavingPoofKey) return;
    setPoofKeyInput('');
    setIsSavingPoofKey(true);
    setPoofFeedback(null);

    try {
      const result = await savePoofApiKeyOnServer('');
      if (result.ok && result.status) {
        setPoofServerStatus(result.status);
        onPoofKeySaved?.();
        setPoofFeedback({
          type: 'info',
          text: gen.poofKeyClearedMsg,
        });
      } else {
        setPoofFeedback({
          type: 'error',
          text: result.error || 'Failed to clear Poof API key.',
        });
      }
    } finally {
      setIsSavingPoofKey(false);
    }
  };

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
  const activeGsiTarget = showCsgoUi && !showCs2Ui ? 'CSGO_LEGACY' : 'CS2';
  const liveGsiEndpoint = buildGsiEndpointUrl(currentOrigin);
  const liveGsiCfgContent = buildGsiCfgContent(activeGsiTarget, currentOrigin);

  const copyCfg = async () => {
    try {
      await navigator.clipboard.writeText(liveGsiCfgContent);
      setCopiedCfg(true);
      window.setTimeout(() => setCopiedCfg(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      {/* CS2 & CS:GO Legacy GSI Config */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              {showCs2Ui && showCsgoUi
                ? `CS2 / CS:GO ${gen.gsiConfigTitle}`
                : showCsgoUi
                ? `CS:GO ${gen.gsiConfigTitle}`
                : `CS2 ${gen.gsiConfigTitle}`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
              {gen.endpointLabel}: {liveGsiEndpoint}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenWelcomeWizard && (
              <button
                type="button"
                data-testid="gsi-open-steam-wizard-btn"
                onClick={onOpenWelcomeWizard}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{ui.sidebar.actions.setupWizard}</span>
              </button>
            )}
            {showCs2Ui && (
              <button
                type="button"
                data-testid="download-gsi-config-btn"
                onClick={() => downloadGsiConfigFile('CS2', currentOrigin)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{ui.setupGuide.downloadCs2Cfg}</span>
              </button>
            )}
            {showCsgoUi && (
              <button
                type="button"
                data-testid={!showCs2Ui ? 'download-gsi-config-btn' : 'download-csgo-gsi-config-btn'}
                onClick={() => downloadGsiConfigFile('CSGO_LEGACY', currentOrigin)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors whitespace-nowrap cursor-pointer ${
                  !showCs2Ui
                    ? 'bg-[#0F172A] hover:bg-slate-800 text-white font-semibold'
                    : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium'
                }`}
              >
                <Download className={`w-3.5 h-3.5 ${!showCs2Ui ? '' : 'text-slate-400'}`} />
                <span>{ui.setupGuide.downloadCsgoCfg}</span>
              </button>
            )}
            <button
              type="button"
              onClick={copyCfg}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedCfg ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
              <span>{copiedCfg ? ui.common.copied : ui.common.copy}</span>
            </button>
          </div>
        </div>

        <div className="text-[11px] font-mono-tabular text-slate-600 space-y-1 border-y border-slate-100 py-2.5">
          {showCs2Ui && (
            <div className="truncate" title={CS2_GSI_PATH}>
              <span className="font-semibold text-[#0F172A]">CS2:</span> {CS2_GSI_PATH}
            </div>
          )}
          {showCsgoUi && (
            <div className="truncate" title={CSGO_LEGACY_GSI_PATH}>
              <span className="font-semibold text-[#0F172A]">CS:GO:</span> {CSGO_LEGACY_GSI_PATH}
            </div>
          )}
          <div>
            <span className="font-semibold text-[#0F172A]">{gen.consoleLabel}:</span>{' '}
            <code className="text-[#0F172A]">{CS2_DEATHNOTICES_CMD}</code>
          </div>
        </div>

        <pre
          data-testid="gsi-cfg-preview"
          className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono-tabular text-[#0F172A] overflow-x-auto leading-relaxed"
        >
          {liveGsiCfgContent}
        </pre>
      </section>

      {/* Poof (poof.bg) AI Background Removal Integration */}
      <section
        data-testid="gsi-poof-section"
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <KeyRound className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                {ui.settings.removeBgSectionTitle}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{gen.removeBgHint}</p>
            </div>
          </div>

          <span
            data-testid="gsi-poof-status-badge"
            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap ${
              poofConnected ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {poofConnected
                ? `${gen.removeBgConnected}${poofServerStatus.maskedKey ? ` (${poofServerStatus.maskedKey})` : ''}`
                : gen.removeBgNotConfigured}
            </span>
          </span>
        </div>

        {/* How to get a Poof API Key */}
        <div
          data-testid="poof-how-to-guide"
          className="rounded-lg border border-sky-200 bg-sky-50/70 p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#0F172A]">{gen.poofGuideTitle}</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <a
                href={POOF_WEBSITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-semibold transition-colors"
              >
                <span>{gen.poofOpenSiteBtn}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={POOF_DOCS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-medium transition-colors"
              >
                <span>{gen.poofDocsBtn}</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            </div>
          </div>

          <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-700 leading-relaxed">
            <li>{gen.poofGuideStep1}</li>
            <li>{gen.poofGuideStep2}</li>
            <li>{gen.poofGuideStep3}</li>
          </ol>
        </div>

        <form onSubmit={handleSavePoofKey} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <input
                id="poof-api-key-input"
                data-testid="poof-api-key-input"
                type={showPoofKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                value={poofKeyInput}
                onChange={(e) => {
                  setPoofKeyInput(e.target.value);
                  setPoofFeedback(null);
                }}
                placeholder={gen.removeBgPlaceholder}
                className="w-full pl-3 pr-9 py-2 bg-white border border-slate-200 rounded-md text-xs font-mono-tabular text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7]"
              />
              <button
                type="button"
                aria-label={showPoofKey ? ui.common.close : ui.common.open}
                onClick={() => setShowPoofKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPoofKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            <button
              type="submit"
              data-testid="save-poof-key-btn"
              disabled={isSavingPoofKey || !poofKeyInput.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              {isSavingPoofKey ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>{isSavingPoofKey ? ui.common.loading : ui.common.save}</span>
            </button>

            {(poofKeyInput.trim().length > 0 || poofServerStatus.source === 'settings') && (
              <button
                type="button"
                data-testid="clear-poof-key-btn"
                disabled={isSavingPoofKey}
                onClick={() => void handleClearPoofKey()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-xs font-medium text-slate-700 hover:text-rose-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{ui.common.clear}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="gsi-auto-removebg-toggle"
                checked={autoRemoveBgDefault}
                onChange={(e) => {
                  const next = e.target.checked;
                  if (onChangeAutoRemoveBg) {
                    onChangeAutoRemoveBg(next);
                  } else {
                    setLocalAutoRemoveBgDefault(next);
                    setAutoRemoveBgPreference(next);
                    updateSharedPreferences({ autoRemoveBgOnUpload: next });
                  }
                }}
                className="rounded border-slate-300 accent-[#0284C7]"
              />
              <span>{ui.settings.autoRemoveBgLabel}</span>
            </label>

            <span className="text-[11px] font-mono-tabular text-slate-500">
              {gen.poofStoredServerNote}{' '}
              <code className="text-[#0F172A]">POOF_API_KEY</code>
            </span>
          </div>

          {poofFeedback && (
            <div
              data-testid="poof-config-status"
              className={`text-xs rounded-md px-3 py-2 border ${
                poofFeedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : poofFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}
            >
              {poofFeedback.text}
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
