import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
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
  REMOVE_BG_CONFIG_EVENT,
  emitRemoveBgConfigChanged,
  fetchRemoveBgServerStatus,
  getAutoRemoveBgPreference,
  getSavedRemoveBgApiKey,
  isRemoveBgConfigured,
  saveRemoveBgApiKey,
  setAutoRemoveBgPreference,
  type RemoveBgServerStatus,
} from '../../utils/removeBg';

interface GsiSetupTabProps {
  onOpenWelcomeWizard?: () => void;
  removeBgKeyDraft?: string;
  onChangeRemoveBgKey?: (next: string) => void;
  onRemoveBgKeySaved?: (savedTrimmedKey: string) => void;
  autoRemoveBgDraft?: boolean;
  onChangeAutoRemoveBg?: (next: boolean) => void;
}

export function GsiSetupTab({
  onOpenWelcomeWizard,
  removeBgKeyDraft,
  onChangeRemoveBgKey,
  onRemoveBgKeySaved,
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

  const [localRemoveBgKeyInput, setLocalRemoveBgKeyInput] = useState<string>(() => getSavedRemoveBgApiKey());
  const removeBgKeyInput = removeBgKeyDraft !== undefined ? removeBgKeyDraft : localRemoveBgKeyInput;
  const setRemoveBgKeyInput = (next: string) => {
    if (onChangeRemoveBgKey) {
      onChangeRemoveBgKey(next);
    } else {
      setLocalRemoveBgKeyInput(next);
    }
  };
  const [showRemoveBgKey, setShowRemoveBgKey] = useState(false);
  const [localAutoRemoveBgDefault, setLocalAutoRemoveBgDefault] = useState<boolean>(
    () => sharedPreferences.autoRemoveBgOnUpload ?? getAutoRemoveBgPreference(),
  );
  const autoRemoveBgDefault =
    autoRemoveBgDraft !== undefined ? autoRemoveBgDraft : localAutoRemoveBgDefault;
  const [removeBgServerStatus, setRemoveBgServerStatus] = useState<RemoveBgServerStatus>({
    configured: false,
    source: 'none',
    provider: 'none',
  });
  const [isSavingRemoveBgKey, setIsSavingRemoveBgKey] = useState(false);
  const [removeBgFeedback, setRemoveBgFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [clearBackdropKeyInput, setClearBackdropKeyInput] = useState('');
  const [showClearBackdropKey, setShowClearBackdropKey] = useState(false);
  const [isSavingClearBackdropKey, setIsSavingClearBackdropKey] = useState(false);
  const [clearBackdropFeedback, setClearBackdropFeedback] = useState<{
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
        if (active) setRemoveBgServerStatus(status);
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

  const hasSavedLocalKey = getSavedRemoveBgApiKey().length > 0;
  const removeBgConnected = isRemoveBgConfigured(removeBgServerStatus.configured);

  const handleSaveRemoveBgKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingRemoveBgKey) return;
    const trimmed = removeBgKeyInput.trim();
    setIsSavingRemoveBgKey(true);
    setRemoveBgFeedback(null);

    saveRemoveBgApiKey(trimmed);

    try {
      const res = await fetch('/api/remove-bg/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<RemoveBgServerStatus> & { ok?: boolean; error?: string })
        | null;

      if (res.ok && data?.ok) {
        setRemoveBgServerStatus({
          configured: Boolean(data.configured),
          source: data.source ?? (data.configured ? 'settings' : 'none'),
          maskedKey: data.maskedKey,
        });
        onRemoveBgKeySaved?.(trimmed);
        setRemoveBgFeedback({
          type: 'success',
          text: trimmed ? ui.common.saved : ui.common.clear,
        });
      } else {
        onRemoveBgKeySaved?.(trimmed);
        setRemoveBgFeedback({
          type: 'info',
          text: trimmed ? ui.common.saved : ui.common.clear,
        });
      }
    } catch {
      onRemoveBgKeySaved?.(trimmed);
      setRemoveBgFeedback({
        type: 'info',
        text: trimmed ? ui.common.saved : ui.common.clear,
      });
    } finally {
      setIsSavingRemoveBgKey(false);
    }
  };

  const handleClearRemoveBgKey = async () => {
    if (isSavingRemoveBgKey) return;
    setRemoveBgKeyInput('');
    setIsSavingRemoveBgKey(true);
    setRemoveBgFeedback(null);
    saveRemoveBgApiKey('');
    try {
      const res = await fetch('/api/remove-bg/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: '' }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<RemoveBgServerStatus> & { ok?: boolean })
        | null;
      if (res.ok && data?.ok) {
        setRemoveBgServerStatus({
          configured: Boolean(data.configured),
          source: data.source ?? 'none',
          maskedKey: data.maskedKey,
        });
      }
    } catch {
      // Ignore offline backend clear failure
    } finally {
      onRemoveBgKeySaved?.('');
      setIsSavingRemoveBgKey(false);
      setRemoveBgFeedback({
        type: 'info',
        text: ui.common.clear,
      });
    }
  };

  const clearBackdropConfigured = Boolean(removeBgServerStatus.clearbackdrop?.configured);
  const clearBackdropMasked = removeBgServerStatus.clearbackdrop?.maskedKey || '';
  const clearBackdropSource = removeBgServerStatus.clearbackdrop?.source || 'none';

  const handleSaveClearBackdropKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingClearBackdropKey) return;
    const trimmed = clearBackdropKeyInput.trim();
    setIsSavingClearBackdropKey(true);
    setClearBackdropFeedback(null);

    try {
      const res = await fetch('/api/clearbackdrop/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && data?.ok) {
        setClearBackdropKeyInput('');
        emitRemoveBgConfigChanged();
        const refreshed = await fetchRemoveBgServerStatus();
        setRemoveBgServerStatus(refreshed);
        setClearBackdropFeedback({
          type: 'success',
          text: trimmed ? 'ClearBackdrop API key saved on server.' : 'ClearBackdrop API key cleared.',
        });
      } else {
        setClearBackdropFeedback({
          type: 'error',
          text: data?.error || 'Failed to save ClearBackdrop API key.',
        });
      }
    } catch {
      setClearBackdropFeedback({
        type: 'error',
        text: 'Could not reach StageX backend to save ClearBackdrop API key.',
      });
    } finally {
      setIsSavingClearBackdropKey(false);
    }
  };

  const handleClearClearBackdropKey = async () => {
    if (isSavingClearBackdropKey) return;
    setClearBackdropKeyInput('');
    setIsSavingClearBackdropKey(true);
    setClearBackdropFeedback(null);
    try {
      const res = await fetch('/api/clearbackdrop/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: '' }),
      });
      if (res.ok) {
        emitRemoveBgConfigChanged();
        const refreshed = await fetchRemoveBgServerStatus();
        setRemoveBgServerStatus(refreshed);
        setClearBackdropFeedback({ type: 'info', text: 'ClearBackdrop API key cleared.' });
      }
    } catch {
      setClearBackdropFeedback({
        type: 'error',
        text: 'Could not reach StageX backend to clear ClearBackdrop API key.',
      });
    } finally {
      setIsSavingClearBackdropKey(false);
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

  const gen = ui.settings.general;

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

      {/* remove.bg API Key Integration */}
      <section
        data-testid="gsi-removebg-section"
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
            data-testid="gsi-removebg-status-badge"
            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap ${
              removeBgConnected ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {removeBgConnected
                ? `${gen.removeBgConnected}${removeBgServerStatus.maskedKey ? ` (${removeBgServerStatus.maskedKey})` : ''}`
                : gen.removeBgNotConfigured}
            </span>
          </span>
        </div>

        <form onSubmit={handleSaveRemoveBgKey} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <input
                id="remove-bg-api-key-input"
                data-testid="remove-bg-api-key-input"
                type={showRemoveBgKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                value={removeBgKeyInput}
                onChange={(e) => {
                  setRemoveBgKeyInput(e.target.value);
                  setRemoveBgFeedback(null);
                }}
                placeholder={gen.removeBgPlaceholder}
                className="w-full pl-3 pr-9 py-2 bg-white border border-slate-200 rounded-md text-xs font-mono-tabular text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7]"
              />
              <button
                type="button"
                aria-label={showRemoveBgKey ? ui.common.close : ui.common.open}
                onClick={() => setShowRemoveBgKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showRemoveBgKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            <button
              type="submit"
              data-testid="save-remove-bg-key-btn"
              disabled={isSavingRemoveBgKey}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              {isSavingRemoveBgKey ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>{isSavingRemoveBgKey ? ui.common.loading : ui.common.save}</span>
            </button>

            {(removeBgKeyInput.trim().length > 0 ||
              hasSavedLocalKey ||
              removeBgServerStatus.source === 'settings') && (
              <button
                type="button"
                data-testid="clear-remove-bg-key-btn"
                disabled={isSavingRemoveBgKey}
                onClick={() => void handleClearRemoveBgKey()}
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
              <code className="text-[#0F172A]">VITE_REMOVE_BG_API_KEY</code>
            </span>
          </div>

          {removeBgFeedback && (
            <div
              data-testid="remove-bg-config-status"
              className={`text-xs rounded-md px-3 py-2 border ${
                removeBgFeedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : removeBgFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}
            >
              {removeBgFeedback.text}
            </div>
          )}
        </form>

        {/* ClearBackdrop Server-Side API Key */}
        <form
          onSubmit={handleSaveClearBackdropKey}
          data-testid="gsi-clearbackdrop-section"
          className="space-y-3 pt-4 border-t border-slate-200"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#0F172A]">ClearBackdrop API Key</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Stored server-side only (preferred over remove.bg when set). You can also set{' '}
                <code className="font-mono-tabular text-[#0F172A]">CLEARBACKDROP_API_KEY</code> in your gitignored{' '}
                <code className="font-mono-tabular text-[#0F172A]">.env</code> file.
              </p>
            </div>
            <span
              data-testid="gsi-clearbackdrop-status-badge"
              className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap ${
                clearBackdropConfigured ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>
                {clearBackdropConfigured
                  ? `Connected${clearBackdropMasked ? ` (${clearBackdropMasked})` : ''}`
                  : 'Not set'}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <input
                id="clearbackdrop-api-key-input"
                data-testid="clearbackdrop-api-key-input"
                type={showClearBackdropKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                value={clearBackdropKeyInput}
                onChange={(e) => {
                  setClearBackdropKeyInput(e.target.value);
                  setClearBackdropFeedback(null);
                }}
                placeholder="Paste ClearBackdrop API key..."
                className="w-full pl-3 pr-9 py-2 bg-white border border-slate-200 rounded-md text-xs font-mono-tabular text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7]"
              />
              <button
                type="button"
                aria-label={showClearBackdropKey ? ui.common.close : ui.common.open}
                onClick={() => setShowClearBackdropKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showClearBackdropKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            <button
              type="submit"
              data-testid="save-clearbackdrop-key-btn"
              disabled={isSavingClearBackdropKey || !clearBackdropKeyInput.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              {isSavingClearBackdropKey ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>{isSavingClearBackdropKey ? ui.common.loading : ui.common.save}</span>
            </button>

            {(clearBackdropKeyInput.trim().length > 0 || clearBackdropSource === 'settings') && (
              <button
                type="button"
                data-testid="clear-clearbackdrop-key-btn"
                disabled={isSavingClearBackdropKey}
                onClick={() => void handleClearClearBackdropKey()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-xs font-medium text-slate-700 hover:text-rose-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{ui.common.clear}</span>
              </button>
            )}
          </div>

          <div className="text-[11px] font-mono-tabular text-slate-500">
            Env: <code className="text-[#0F172A]">CLEARBACKDROP_API_KEY</code> · Optional endpoint:{' '}
            <code className="text-[#0F172A]">CLEARBACKDROP_API_URL</code>
          </div>

          {clearBackdropFeedback && (
            <div
              data-testid="clearbackdrop-config-status"
              className={`text-xs rounded-md px-3 py-2 border ${
                clearBackdropFeedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : clearBackdropFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}
            >
              {clearBackdropFeedback.text}
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
