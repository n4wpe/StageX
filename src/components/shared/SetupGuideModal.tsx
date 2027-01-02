import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Check,
  Clapperboard,
  Copy,
  Download,
  Palette,
  Settings,
  Shield,
  Swords,
  Terminal,
  Trophy,
  Tv,
  Video,
  X,
} from 'lucide-react';
import { useUiTranslation } from '../../context/LanguageContext';
import { useOptionalStageX } from '../../context/StageXContext';
import {
  buildObsHudUrl,
  CS2_DEATHNOTICES_CMD,
  CS2_GSI_PATH,
  CSGO_LEGACY_GSI_PATH,
  downloadGsiConfigFile,
} from '../../utils/gsiConfig';
import { navigatePersistedSubTab } from './AdminSubNav';
import type { StageXRoute } from './TopSwitcherBar';

interface SetupGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (next: StageXRoute) => void;
}

type GuideTabId = 'quickstart' | 'tabs' | 'console';

const NATIVE_DEATHNOTICES_COMBO_CMD =
  'cl_drawhud 1; cl_draw_only_deathnotices 1; cl_drawhud_force_deathnotices -1';
const CS2_LAUNCH_FLAGS =
  '-tools -console -netconport 2121 -windowed -noborder -w 1920 -h 1080';
const CS2_HLAE_TOOLS_FLAGS =
  '-insecure -tools -console -netconport 2121 -condebug -windowed -noborder -w 1920 -h 1080';
const CS2_MIRV_KILLFEED_CMD = 'mirv_script_load "stagex_killfeed.js"';
const CS2_VAC_VCONSOLE_BAT = [
  '@echo off',
  'start "" "steam://rungameid/730"',
  'timeout /t 8 /nobreak >nul',
  'taskkill /f /im vconsole2.exe >nul 2>&1',
].join('\r\n');

interface TabGuideEntry {
  route: StageXRoute;
  title: string;
  subtitle: string;
  subTabs: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  persistedNav?: { pageKey: string; tabId: string };
}

export function SetupGuideModal({ isOpen, onClose, onNavigate }: SetupGuideModalProps) {
  const { ui, format } = useUiTranslation();
  const stagex = useOptionalStageX();
  const showCs2Ui = stagex?.showCs2Ui ?? true;
  const showCsgoUi = stagex?.showCsgoUi ?? true;
  const guide = ui.setupGuide;

  const [activeTab, setActiveTab] = useState<GuideTabId>('quickstart');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [gsiInstallNote, setGsiInstallNote] = useState<string | null>(null);

  const isDesktop = typeof window !== 'undefined' && Boolean(window.stagexDesktop?.isDesktop);
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
  const obsUrl =
    typeof window !== 'undefined' ? buildObsHudUrl(origin) : '/hud?obs=true';
  const gsiEndpointUrl = `${origin.replace(/\/+$/, '')}/gsi`;
  const mirvWsUrl = `${origin.replace(/^http/i, 'ws').replace(/\/+$/, '')}/mirv`;
  const csgoMirvCmd = `mirv_pgl stop; mirv_pgl dataStop; mirv_pgl url "${mirvWsUrl}"; mirv_pgl events useCache 1; mirv_pgl events enable 1; mirv_pgl start`;

  const tabGuideEntries: readonly TabGuideEntry[] = [
    {
      route: '/hud',
      title: guide.tabCards.hudTitle,
      subtitle: guide.tabCards.hudSubtitle,
      subTabs: guide.tabCards.hudSubTabs,
      description: guide.tabCards.hudDesc,
      icon: Tv,
    },
    {
      route: '/director',
      title: guide.tabCards.directorTitle,
      subtitle: guide.tabCards.directorSubtitle,
      subTabs: guide.tabCards.directorSubTabs,
      description: guide.tabCards.directorDesc,
      icon: Clapperboard,
      persistedNav: { pageKey: 'director_v2', tabId: 'scenes' },
    },
    {
      route: '/live',
      title: guide.tabCards.liveTitle,
      subtitle: guide.tabCards.liveSubtitle,
      subTabs: guide.tabCards.liveSubTabs,
      description: guide.tabCards.liveDesc,
      icon: Activity,
      persistedNav: { pageKey: 'live', tabId: 'roster' },
    },
    {
      route: '/match',
      title: guide.tabCards.matchTitle,
      subtitle: guide.tabCards.matchSubtitle,
      subTabs: guide.tabCards.matchSubTabs,
      description: guide.tabCards.matchDesc,
      icon: Swords,
      persistedNav: { pageKey: 'match', tabId: 'setup' },
    },
    {
      route: '/tournament',
      title: guide.tabCards.eventTitle,
      subtitle: guide.tabCards.eventSubtitle,
      subTabs: guide.tabCards.eventSubTabs,
      description: guide.tabCards.eventDesc,
      icon: Trophy,
      persistedNav: { pageKey: 'tournament', tabId: 'event' },
    },
    {
      route: '/teams',
      title: guide.tabCards.teamsTitle,
      subtitle: guide.tabCards.teamsSubtitle,
      subTabs: guide.tabCards.teamsSubTabs,
      description: guide.tabCards.teamsDesc,
      icon: Shield,
      persistedNav: { pageKey: 'teams', tabId: 'teams' },
    },
    {
      route: '/theme',
      title: guide.tabCards.themeTitle,
      subtitle: guide.tabCards.themeSubtitle,
      subTabs: guide.tabCards.themeSubTabs,
      description: guide.tabCards.themeDesc,
      icon: Palette,
      persistedNav: { pageKey: 'theme_v3', tabId: 'colors' },
    },
    {
      route: '/hlae',
      title: guide.tabCards.hlaeTitle,
      subtitle: guide.tabCards.hlaeSubtitle,
      subTabs: guide.tabCards.hlaeSubTabs,
      description: guide.tabCards.hlaeDesc,
      icon: Video,
      persistedNav: { pageKey: 'hlae', tabId: 'setup' },
    },
    {
      route: '/settings',
      title: guide.tabCards.settingsTitle,
      subtitle: guide.tabCards.settingsSubtitle,
      subTabs: guide.tabCards.settingsSubTabs,
      description: guide.tabCards.settingsDesc,
      icon: Settings,
      persistedNav: { pageKey: 'settings_v1', tabId: 'bridge' },
    },
  ];

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      // Clipboard API fallback ignored if denied
    }
  };

  const jumpTo = (route: StageXRoute, pageKey?: string, subTabId?: string) => {
    if (pageKey && subTabId) {
      navigatePersistedSubTab(pageKey, subTabId);
    }
    onNavigate?.(route);
    onClose();
  };

  const copiedObs = copiedKey === 'obs';
  const copiedDeathnotices = copiedKey === 'deathnotices';
  const copiedCombo = copiedKey === 'combo';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-guide-title"
      data-testid="setup-guide-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] bg-slate-950/60 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        {/* Sticky Modal Header + Section Switcher */}
        <div className="bg-[#F8FAFC] border-b border-slate-200 shrink-0">
          <div className="px-6 pt-4 pb-3 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-widest text-[#D97706]">
                {guide.eyebrow}
              </div>
              <h2
                id="setup-guide-title"
                className="font-display text-2xl font-bold tracking-wide text-[#0F172A] uppercase mt-0.5"
              >
                {guide.title}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">{guide.subtitle}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href="/docs/StageX-Setup-Guide-ZH.pdf?download=1"
                download="StageX_新手安装与使用教程_中文版.pdf"
                data-testid="download-zh-setup-pdf-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>中文新手教程 PDF</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                aria-label={guide.closeAria}
                className="p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-[#0F172A] transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label={guide.title}
            className="px-6 flex items-center gap-1 border-t border-slate-200/80 bg-white overflow-x-auto no-scrollbar"
          >
            {(
              [
                { id: 'quickstart', label: guide.tabQuickstart },
                { id: 'tabs', label: guide.tabTabs },
                { id: 'console', label: guide.tabConsole },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[#D97706] text-[#0F172A]'
                      : 'border-transparent text-slate-500 hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {activeTab === 'quickstart' && (
            <div className="space-y-4">
              {/* Step 1: OBS Browser Source */}
              <section className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-[#D97706] text-white font-mono-tabular text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      1
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
                        <Tv className="w-4 h-4 text-[#D97706]" />
                        <span>{guide.step1Title}</span>
                      </h3>
                      <p className="text-xs text-[#475569] mt-0.5">{guide.step1Desc}</p>
                    </div>
                  </div>
                  {copiedObs && (
                    <span
                      data-testid="obs-url-copied-badge"
                      className="text-[11px] font-semibold text-emerald-700 shrink-0 whitespace-nowrap"
                    >
                      {guide.copiedClipboard}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    aria-label="OBS Browser Source HUD URL"
                    value={obsUrl}
                    className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono-tabular text-[#0F172A]"
                  />
                  <button
                    type="button"
                    data-testid="setup-copy-obs-url"
                    onClick={() => void copyText('obs', obsUrl)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedObs ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{guide.copyObsUrl}</span>
                  </button>
                  {isDesktop && (
                    <button
                      type="button"
                      onClick={() => void window.stagexDesktop?.openHudWindow('/hud?obs=true')}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Tv className="w-3.5 h-3.5" />
                      <span>{guide.previewHud}</span>
                    </button>
                  )}
                </div>
              </section>

              {/* Step 2: Dual-Game GSI Config */}
              <section className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-md bg-emerald-600 text-white font-mono-tabular text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    2
                  </span>
                  <div className="min-w-0 flex-1 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#0F172A]">{guide.step2Title}</h3>
                      <p className="text-xs text-[#475569] mt-0.5">
                        {format(guide.step2Desc, { url: gsiEndpointUrl })}
                      </p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
                      {showCs2Ui && (
                        <div className="p-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-[#0284C7]">
                              {guide.cs2PathLabel}
                            </div>
                            <code className="block text-[11px] font-mono-tabular text-slate-700 break-all mt-0.5">
                              {CS2_GSI_PATH}
                            </code>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {isDesktop && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await window.stagexDesktop?.installGsiConfig();
                                  if (res?.ok && res.path) {
                                    setGsiInstallNote(res.path);
                                  } else if (res && !res.canceled && res.error) {
                                    setGsiInstallNote(res.error);
                                  }
                                }}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>{guide.installToCs2}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              data-testid="download-gsi-cfg-btn"
                              onClick={() => downloadGsiConfigFile('CS2')}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>{guide.downloadCs2Cfg}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {showCsgoUi && (
                        <div className="p-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-[#D97706]">
                              {guide.csgoPathLabel}
                            </div>
                            <code className="block text-[11px] font-mono-tabular text-slate-700 break-all mt-0.5">
                              {CSGO_LEGACY_GSI_PATH}
                            </code>
                          </div>
                          <button
                            type="button"
                            data-testid="download-csgo-gsi-cfg-btn"
                            onClick={() => downloadGsiConfigFile('CSGO_LEGACY')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              !showCs2Ui
                                ? 'bg-[#0F172A] hover:bg-slate-800 text-white'
                                : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{guide.downloadCsgoCfg}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {gsiInstallNote && (
                      <div className="text-[11px] font-mono-tabular text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-1.5 break-all">
                        {gsiInstallNote}
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Step 3: HLAE Version, CS:GO Era & One-Click Launch */}
              <section className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-6 h-6 rounded-md bg-[#0F172A] text-white font-mono-tabular text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      3
                    </span>
                    <div className="space-y-1.5">
                      <h3 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
                        <Video className="w-4 h-4 text-[#0284C7]" />
                        <span>{guide.step3Title}</span>
                      </h3>
                      <p className="text-xs text-[#475569] leading-relaxed">{guide.step3Desc1}</p>
                      <p className="text-xs text-[#475569] leading-relaxed">{guide.step3Desc2}</p>
                    </div>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => jumpTo('/hlae', 'hlae_v1', 'setup')}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{guide.openHlaeSetup}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#0284C7]" />
                    </button>
                  )}
                </div>
              </section>

              {/* Step 4: Killfeed Mode & Console HUD Command */}
              <section className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-6 h-6 rounded-md bg-[#0284C7] text-white font-mono-tabular text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      4
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
                        <Terminal className="w-4 h-4 text-[#0284C7]" />
                        <span>{guide.step4Title}</span>
                      </h3>
                      <p className="text-xs text-[#475569] mt-0.5 leading-relaxed">{guide.step4Desc}</p>
                    </div>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => jumpTo('/settings', 'settings_v1', 'killfeed')}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{guide.killfeedSettingsBtn}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#0284C7]" />
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <code className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono-tabular text-[#0284C7] font-semibold break-all">
                      {CS2_DEATHNOTICES_CMD}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyText('deathnotices', CS2_DEATHNOTICES_CMD)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedDeathnotices ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>{copiedDeathnotices ? ui.common.copied : guide.copyCommand}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <code className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono-tabular text-slate-700 break-all">
                      {NATIVE_DEATHNOTICES_COMBO_CMD}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyText('combo', NATIVE_DEATHNOTICES_COMBO_CMD)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedCombo ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>{copiedCombo ? ui.common.copied : guide.copyFullPreset}</span>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'tabs' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <p className="text-xs text-[#475569]">{guide.tabsIntro}</p>
                <span className="text-[11px] font-mono-tabular text-slate-500">
                  {guide.tabsUtilitiesNote}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {tabGuideEntries.map((entry) => {
                  const Icon = entry.icon;
                  return (
                    <article
                      key={entry.route}
                      className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Icon className="w-4 h-4 text-[#D97706] shrink-0" />
                            <h3 className="text-sm font-bold text-[#0F172A]">{entry.title}</h3>
                            <span className="text-[11px] font-medium text-slate-500">
                              · {entry.subtitle}
                            </span>
                          </div>
                          {onNavigate && (
                            <button
                              type="button"
                              onClick={() =>
                                jumpTo(
                                  entry.route,
                                  entry.persistedNav?.pageKey,
                                  entry.persistedNav?.tabId,
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span>{ui.common.open}</span>
                              <ArrowUpRight className="w-3 h-3 text-[#0284C7]" />
                            </button>
                          )}
                        </div>

                        <div className="text-[11px] font-mono-tabular text-[#0284C7]">
                          {entry.subTabs}
                        </div>

                        <p className="text-xs text-[#475569] leading-relaxed">
                          {entry.description}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'console' && (
            <div className="space-y-4">
              <div
                className={`grid grid-cols-1 ${showCs2Ui && showCsgoUi ? 'md:grid-cols-2' : ''} gap-4`}
              >
                {/* CS2 Reference */}
                {showCs2Ui && (
                <section className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#0284C7]">
                      {guide.cs2RefEyebrow}
                    </div>
                    <h3 className="text-sm font-bold text-[#0F172A] mt-0.5">
                      {guide.cs2RefTitle}
                    </h3>
                  </div>

                  <div className="space-y-2 text-xs text-[#475569]">
                    <p>{guide.cs2RefBody1}</p>
                    <p>{guide.cs2RefBody2}</p>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-600 mb-1">
                        {guide.cs2LaunchFlagsLabel}
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-slate-300 rounded text-[11px] font-mono-tabular text-[#0F172A] break-all">
                          {CS2_LAUNCH_FLAGS}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyText('cs2-flags', CS2_LAUNCH_FLAGS)}
                          className="px-2.5 py-1.5 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedKey === 'cs2-flags' ? ui.common.copied : ui.common.copy}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-600 mb-1">
                        {guide.cs2ToolsFlagsLabel}
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-slate-300 rounded text-[11px] font-mono-tabular text-[#0F172A] break-all">
                          {CS2_HLAE_TOOLS_FLAGS}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyText('cs2-tools', CS2_HLAE_TOOLS_FLAGS)}
                          className="px-2.5 py-1.5 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedKey === 'cs2-tools' ? ui.common.copied : ui.common.copy}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-600 mb-1">
                        {guide.cs2MirvCmdLabel}
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-slate-300 rounded text-[11px] font-mono-tabular text-[#0284C7] break-all">
                          {CS2_MIRV_KILLFEED_CMD}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyText('cs2-mirv', CS2_MIRV_KILLFEED_CMD)}
                          className="px-2.5 py-1.5 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedKey === 'cs2-mirv' ? ui.common.copied : ui.common.copy}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-600 mb-1">
                        VAC / Steam Launch (.bat — keeps -tools, kills vconsole2.exe after 8s to restore in-game console)
                      </div>
                      <div className="flex items-start gap-2">
                        <pre className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-slate-300 rounded text-[10px] leading-relaxed font-mono-tabular text-[#0F172A] overflow-x-auto whitespace-pre">
                          {CS2_VAC_VCONSOLE_BAT}
                        </pre>
                        <div className="flex flex-col gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void copyText('cs2-vac-bat', CS2_VAC_VCONSOLE_BAT)}
                            className="px-2.5 py-1.5 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap cursor-pointer"
                          >
                            {copiedKey === 'cs2-vac-bat' ? ui.common.copied : ui.common.copy}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const blob = new Blob([`${CS2_VAC_VCONSOLE_BAT}\r\n`], {
                                type: 'application/octet-stream',
                              });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = 'Launch-CS2-Steam-KillVConsole2.bat';
                              document.body.appendChild(a);
                              a.click();
                              document.body.removeChild(a);
                              URL.revokeObjectURL(url);
                            }}
                            className="px-2.5 py-1.5 rounded bg-[#0284C7] hover:bg-[#0369A1] text-[11px] font-semibold text-white whitespace-nowrap cursor-pointer"
                          >
                            .bat
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
                )}

                {/* CS:GO Legacy Reference */}
                {showCsgoUi && (
                <section className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#D97706]">
                      {guide.csgoRefEyebrow}
                    </div>
                    <h3 className="text-sm font-bold text-[#0F172A] mt-0.5">
                      {guide.csgoRefTitle}
                    </h3>
                  </div>

                  <div className="space-y-2 text-xs text-[#475569]">
                    <p>{guide.csgoRefBody1}</p>
                    <p>{guide.csgoRefBody2}</p>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-600 mb-1">
                        {guide.csgoMirvCmdLabel}
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-slate-300 rounded text-[11px] font-mono-tabular text-[#D97706] break-all">
                          {csgoMirvCmd}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyText('csgo-mirv', csgoMirvCmd)}
                          className="px-2.5 py-1.5 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedKey === 'csgo-mirv' ? ui.common.copied : ui.common.copy}
                        </button>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded p-2.5 text-[11px] text-[#475569] space-y-1">
                      <div className="font-semibold text-[#0F172A]">{guide.autoCvarsTitle}</div>
                      <div className="font-mono-tabular text-slate-600">
                        spec_autodirector 0 · sv_cheats 1 · cl_obs_interp_enable 0 · mirv_fix selectedPlayerGlow 1
                      </div>
                    </div>
                  </div>
                </section>
                )}
              </div>

              {/* Troubleshooting Checklist */}
              <section className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#0F172A]">{guide.troubleshootingTitle}</h3>
                  {onNavigate && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => jumpTo('/settings', 'settings_v1', 'bridge')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-[#0F172A] cursor-pointer"
                      >
                        <span>{guide.testBridgeBtn}</span>
                        <ArrowUpRight className="w-3 h-3 text-[#0284C7]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpTo('/settings', 'settings_v1', 'diagnostics')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-[#0F172A] cursor-pointer"
                      >
                        <span>{guide.gsiDiagnosticsBtn}</span>
                        <ArrowUpRight className="w-3 h-3 text-[#0284C7]" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                  <div className="p-3">
                    <span className="font-semibold text-[#0F172A]">{guide.troubleWatchQ} </span>
                    <span className="text-[#475569]">{guide.troubleWatchA}</span>
                  </div>
                  <div className="p-3">
                    <span className="font-semibold text-[#0F172A]">{guide.troubleKillfeedQ} </span>
                    <span className="text-[#475569]">{guide.troubleKillfeedA}</span>
                  </div>
                  <div className="p-3">
                    <span className="font-semibold text-[#0F172A]">{guide.troubleEraQ} </span>
                    <span className="text-[#475569]">{guide.troubleEraA}</span>
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

