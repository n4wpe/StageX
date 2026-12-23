import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderSearch,
  Gamepad2,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  Rocket,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import type { ScreenshotGameVersion } from '../../utils/stagexLogic';
import { buildGsiEndpointUrl, buildObsHudUrl, downloadGsiConfigFile } from '../../utils/gsiConfig';

export const WELCOME_WIZARD_STORAGE_KEY = 'stagex:welcomeWizardDismissed_v1';

export interface DetectedSteamCsInstall {
  id: string;
  game: 'CS2' | 'CSGO_LEGACY';
  label: string;
  gameDir: string;
  cfgDir: string;
  gsiFilePath: string;
  gsiInstalled: boolean;
  gsiSynced: boolean;
  existingUri: string | null;
  source: 'auto' | 'custom';
}

interface WelcomeSetupWizardModalProps {
  isOpen: boolean;
  onClose: (suppressNextTime?: boolean) => void;
  onNavigate?: (route: '/fixtures' | '/match' | '/hud' | '/settings') => void;
}

type WizardStep = 1 | 2 | 3;

export function hasDismissedWelcomeWizard(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(WELCOME_WIZARD_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setWelcomeWizardDismissed(dismissed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (dismissed) {
      window.localStorage.setItem(WELCOME_WIZARD_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(WELCOME_WIZARD_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function markWelcomeWizardCompletedOnServer(reason = 'wizard_completed'): Promise<void> {
  setWelcomeWizardDismissed(true);
  if (typeof window === 'undefined') return;
  try {
    await fetch('/api/setup/first-run/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
      keepalive: true,
    });
  } catch {
    // ignore transient network errors; localStorage fallback already persisted
  }
}

export function WelcomeSetupWizardModal({
  isOpen,
  onClose,
  onNavigate,
}: WelcomeSetupWizardModalProps) {
  const {
    preferredCsVersion,
    setPreferredCsVersion,
    socketUrl,
  } = useStageX();
  const {
    uiLanguage,
    setUiLanguage,
    setHudLanguage,
    languages,
  } = useLanguage();

  const [step, setStep] = useState<WizardStep>(1);
  const [selectedGame, setSelectedGame] = useState<ScreenshotGameVersion | null>(preferredCsVersion);
  const [isDetecting, setIsDetecting] = useState(false);
  const [installations, setInstallations] = useState<DetectedSteamCsInstall[]>([]);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [customDirInput, setCustomDirInput] = useState('');
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installFeedback, setInstallFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [copiedObs, setCopiedObs] = useState(false);

  const gsiEndpoint = buildGsiEndpointUrl(socketUrl);
  const obsHudUrl = buildObsHudUrl(socketUrl);

  useEffect(() => {
    setSelectedGame(preferredCsVersion);
  }, [preferredCsVersion]);

  const scanSteamLibraries = useCallback(
    async (customPath?: string) => {
      setIsDetecting(true);
      setDetectError(null);
      try {
        const params = new URLSearchParams();
        params.set('endpoint', gsiEndpoint);
        if (customPath && customPath.trim()) {
          params.set('customPath', customPath.trim());
        }
        const res = await fetch(`/api/setup/detect-steam?${params.toString()}`);
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || 'Could not scan Steam libraries.');
        }
        setInstallations(Array.isArray(data.installations) ? data.installations : []);
      } catch (err) {
        setDetectError(
          err instanceof Error
            ? err.message
            : 'Steam auto-detection unavailable on this host. You can still download the .cfg below.',
        );
      } finally {
        setIsDetecting(false);
      }
    },
    [gsiEndpoint],
  );

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setInstallFeedback(null);
    void scanSteamLibraries();
  }, [isOpen, scanSteamLibraries]);

  if (!isOpen) return null;

  const handleSelectGame = async (next: ScreenshotGameVersion | null) => {
    setSelectedGame(next);
    await setPreferredCsVersion(next);
  };

  const handleInstallGsi = async (targetDir: string, game: 'CS2' | 'CSGO_LEGACY', keyId: string) => {
    if (!targetDir.trim() || installingId) return;
    setInstallingId(keyId);
    setInstallFeedback(null);
    try {
      const res = await fetch('/api/setup/install-gsi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetDir: targetDir.trim(),
          game,
          endpointUri: gsiEndpoint,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Failed to install GSI config.');
      }
      setInstallFeedback({
        kind: 'ok',
        text: `Installed gamestate_integration_stagex.cfg into ${data.cfgDir}`,
      });
      await scanSteamLibraries(customDirInput);
    } catch (err) {
      setInstallFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to install GSI config.',
      });
    } finally {
      setInstallingId(null);
    }
  };

  const handleCopyObs = async () => {
    try {
      await navigator.clipboard.writeText(obsHudUrl);
      setCopiedObs(true);
      window.setTimeout(() => setCopiedObs(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleFinish = (targetRoute?: '/fixtures' | '/match' | '/hud' | '/settings') => {
    try {
      window.sessionStorage.setItem('stagex:sessionCsVersionPicked', '1');
    } catch {
      // ignore
    }
    void markWelcomeWizardCompletedOnServer('wizard_completed');
    onClose(true);
    if (targetRoute && onNavigate) {
      onNavigate(targetRoute);
    }
  };

  return (
    <div
      data-testid="welcome-setup-wizard-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-wizard-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden text-[#0F172A]">
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-[#0B1220] via-[#101C33] to-[#162542] text-white flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-widest text-amber-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>StageX Broadcast Quick Setup · Step {step} of 3</span>
            </div>
            <h2 id="welcome-wizard-title" className="text-xl font-bold tracking-tight">
              Welcome to StageX Broadcast HUD
            </h2>
            <p className="text-xs text-slate-300">
              Configure your game edition, install the Counter-Strike GSI config in one click, and connect OBS.
            </p>
          </div>
          <button
            type="button"
            data-testid="welcome-wizard-close-btn"
            onClick={() => handleFinish()}
            aria-label="Close setup wizard"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stepper Bar */}
        <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold">
          {[
            { id: 1 as WizardStep, label: '1. Game & Language', icon: Gamepad2 },
            { id: 2 as WizardStep, label: '2. Steam Auto-Detect GSI', icon: Wrench },
            { id: 3 as WizardStep, label: '3. OBS & Ready', icon: Rocket },
          ].map((item) => {
            const Icon = item.icon;
            const active = step === item.id;
            const completed = step > item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStep(item.id)}
                className={`flex items-center justify-center gap-1.5 py-3 px-3 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0284C7] text-[#0284C7] bg-white'
                    : completed
                    ? 'border-emerald-500 text-emerald-700'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                {completed ? <Check className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[65vh] overflow-y-auto">
          {step === 1 && (
            <div data-testid="welcome-wizard-step-1" className="space-y-5">
              {/* Language picker */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                  <Globe className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>Manager &amp; HUD Language</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {languages.map((lang) => {
                    const active = uiLanguage === lang.code;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => {
                          setUiLanguage(lang.code);
                          setHudLanguage(lang.code);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0284C7] border-[#0284C7] text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {lang.nativeName}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Game Edition */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                  <Gamepad2 className="w-3.5 h-3.5 text-[#D97706]" />
                  <span>Select Counter-Strike Edition</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    {
                      id: 'CS2' as const,
                      title: 'Counter-Strike 2',
                      desc: 'MR12 rules, CS2 maps & Source 2 GSI.',
                    },
                    {
                      id: 'CSGO_LEGACY' as const,
                      title: 'CS:GO Legacy',
                      desc: 'MR15 rules, classic maps & legacy cfg.',
                    },
                    {
                      id: null,
                      title: 'Both Editions',
                      desc: 'Keep both CS2 & CS:GO controls visible.',
                    },
                  ].map((opt) => {
                    const active = selectedGame === opt.id;
                    return (
                      <button
                        key={opt.title}
                        type="button"
                        data-testid={`welcome-game-${opt.id ?? 'both'}`}
                        onClick={() => void handleSelectGame(opt.id)}
                        className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-sky-50 border-[#0284C7] ring-2 ring-[#0284C7]/20'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#0F172A]">{opt.title}</span>
                          {active && <CheckCircle2 className="w-4 h-4 text-[#0284C7] shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div data-testid="welcome-wizard-step-2" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F172A]">
                    One-Click Steam Library Auto-Detect
                  </h3>
                  <p className="text-xs text-slate-500">
                    Scans Steam <code className="font-mono-tabular">libraryfolders.vdf</code> and writes{' '}
                    <code className="font-mono-tabular">gamestate_integration_stagex.cfg</code> pointing to{' '}
                    <code className="font-mono-tabular text-[#0284C7]">{gsiEndpoint}</code>.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="welcome-rescan-steam-btn"
                  onClick={() => void scanSteamLibraries(customDirInput)}
                  disabled={isDetecting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isDetecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Scan Steam</span>
                </button>
              </div>

              {detectError && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                  {detectError}
                </div>
              )}

              {installFeedback && (
                <div
                  data-testid="welcome-gsi-install-feedback"
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    installFeedback.kind === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {installFeedback.text}
                </div>
              )}

              {/* Detected installations */}
              {isDetecting ? (
                <div className="flex items-center justify-center gap-2 py-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
                  <span>Scanning local Steam libraries for CS2 / CS:GO...</span>
                </div>
              ) : installations.length > 0 ? (
                <div className="space-y-2.5">
                  {installations.map((inst) => {
                    const isBusy = installingId === inst.id;
                    return (
                      <div
                        key={inst.id}
                        data-testid={`detected-steam-install-${inst.game.toLowerCase()}`}
                        className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-[#0F172A]">{inst.label}</span>
                            {inst.gsiInstalled && inst.gsiSynced ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold uppercase">
                                Installed &amp; Synced
                              </span>
                            ) : inst.gsiInstalled ? (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                                Needs URI Update
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold uppercase">
                                Ready to Install
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-slate-500 truncate" title={inst.cfgDir}>
                            {inst.cfgDir}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleInstallGsi(inst.cfgDir, inst.game, inst.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                            inst.gsiInstalled && inst.gsiSynced
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-[#0284C7] hover:bg-[#0369A1] text-white'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {inst.gsiInstalled && inst.gsiSynced
                              ? 'Re-Install GSI'
                              : '1-Click Install GSI'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <FolderSearch className="w-4 h-4 text-slate-500" />
                    <span>No local Steam CS2/CS:GO folder auto-detected on this machine.</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Paste your Counter-Strike install folder below (e.g.{' '}
                    <code className="font-mono-tabular">D:\SteamLibrary\steamapps\common\Counter-Strike Global Offensive</code>)
                    or download the ready-to-use <code className="font-mono-tabular">.cfg</code> file.
                  </p>
                </div>
              )}

              {/* Custom Path Installer + Manual Download Fallback */}
              <div className="pt-2 border-t border-slate-200 space-y-2.5">
                <label
                  htmlFor="welcome-custom-cs-path"
                  className="block text-xs font-semibold text-[#0F172A]"
                >
                  Custom CS2 / CS:GO Folder Path
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="welcome-custom-cs-path"
                    data-testid="welcome-custom-cs-path-input"
                    type="text"
                    value={customDirInput}
                    onChange={(e) => setCustomDirInput(e.target.value)}
                    placeholder="C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive"
                    className="flex-1 min-w-[220px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                  <button
                    type="button"
                    data-testid="welcome-install-custom-btn"
                    disabled={!customDirInput.trim() || installingId !== null}
                    onClick={() =>
                      void handleInstallGsi(
                        customDirInput,
                        selectedGame === 'CSGO_LEGACY' ? 'CSGO_LEGACY' : 'CS2',
                        'custom',
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-40 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {installingId === 'custom' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wrench className="w-3.5 h-3.5" />
                    )}
                    <span>Install Here</span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500">
                    Running CS2 on a separate gaming PC? Download the file and drop it into <code className="font-mono-tabular">game/csgo/cfg/</code>.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadGsiConfigFile(
                        selectedGame === 'CSGO_LEGACY' ? 'CSGO_LEGACY' : 'CS2',
                        socketUrl,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .cfg</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div data-testid="welcome-wizard-step-3" className="space-y-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0284C7]">
                  <Monitor className="w-4 h-4" />
                  <span>OBS Browser Source (1920 × 1080 Transparent)</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-white border border-sky-200 text-xs font-mono-tabular text-[#0F172A] truncate">
                    {obsHudUrl}
                  </code>
                  <button
                    type="button"
                    data-testid="welcome-copy-obs-url-btn"
                    onClick={() => void handleCopyObs()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    {copiedObs ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedObs ? 'Copied!' : 'Copy OBS URL'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-600">
                  In OBS Studio, add a <strong>Browser</strong> source set to <strong>1920 × 1080</strong> and paste this URL.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="font-bold text-[#0F172A]">1. Fixtures Tab</div>
                  <p className="text-[11px] text-slate-500">
                    Create matches &amp; click <strong>Use for HUD</strong> to push a series live.
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="font-bold text-[#0F172A]">2. Match Tab</div>
                  <p className="text-[11px] text-slate-500">
                    Manage the live series score, map veto, label styles &amp; HUD toggles.
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="font-bold text-[#0F172A]">3. Theme Tab</div>
                  <p className="text-[11px] text-slate-500">
                    Customize HUD colors, opacity, backgrounds &amp; tournament sponsor logos.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            Shown once on first install. You can reopen it anytime from Settings.
          </span>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as WizardStep) : s))}
                className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                Back
              </button>
            )}
            {step < 3 ? (
              <button
                type="button"
                data-testid="welcome-wizard-next-btn"
                onClick={() => setStep((s) => (s < 3 ? ((s + 1) as WizardStep) : s))}
                className="px-4 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Continue
              </button>
            ) : (
              <div className="flex items-center gap-2">
                {onNavigate && (
                  <button
                    type="button"
                    data-testid="welcome-wizard-open-fixtures-btn"
                    onClick={() => handleFinish('/fixtures')}
                    className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
                  >
                    Create Match in Fixtures
                  </button>
                )}
                <button
                  type="button"
                  data-testid="welcome-wizard-finish-btn"
                  onClick={() => handleFinish()}
                  className="px-4 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Start Broadcasting
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
