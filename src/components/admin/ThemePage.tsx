import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Image,
  Layers,
  Loader2,
  Palette,
  Save,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { LogoColorMode } from '../../types/stagex';
import {
  BLOCKED_EXTERNAL_IMAGE_WARNING,
  isExternalHttpImageUrl,
} from '../../utils/imageProxyValidation';
import {
  LOGO_COLOR_MODE_OPTIONS,
  normalizeLogoColorMode,
} from '../../utils/logoColorMode';
import { proxyExternalImageUrlToServer } from '../../utils/mediaUpload';
import {
  AdminSubNav,
  usePersistedSubTab,
  type AdminSubNavItem,
} from '../shared/AdminSubNav';
import { HudThemeColorsSection } from './HudThemeColorsSection';
import { ImageUploader } from '../shared/ImageUploader';
import { MasterHudBgUploader } from '../shared/MasterHudBgUploader';
import { MultiSponsorUploader } from '../shared/MultiSponsorUploader';
import { VerticalRailSceneBgUploader } from '../shared/VerticalRailSceneBgUploader';

type ThemeSectionId = 'colors' | 'opacity' | 'backgrounds' | 'logos' | 'all';

const THEME_SECTION_IDS: readonly ThemeSectionId[] = [
  'colors',
  'opacity',
  'backgrounds',
  'logos',
  'all',
] as const;

export function ThemePage() {
  const {
    branding,
    updateBranding,
    saveAllSettingsNow,
    exportFullTournamentBundleJson,
    importTournamentDbJson,
  } = useStageX();
  const { ui, isZh, tr } = useUiTranslation();

  const [activeSection, setActiveSection] = usePersistedSubTab<ThemeSectionId>(
    'theme_v3',
    THEME_SECTION_IDS,
    'colors',
  );
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [saveState, setSaveState] = useState<'IDLE' | 'SAVING' | 'SAVED'>('IDLE');

  const [masterHudBgWarning, setMasterHudBgWarning] = useState<string | null>(null);
  const [verticalRailSceneBgWarning, setVerticalRailSceneBgWarning] = useState<string | null>(null);
  const [tournamentLogoWarning, setTournamentLogoWarning] = useState<string | null>(null);
  const [trophyIconWarning, setTrophyIconWarning] = useState<string | null>(null);
  const [organizerLogoWarning, setOrganizerLogoWarning] = useState<string | null>(null);
  const [sponsorLogoWarning, setSponsorLogoWarning] = useState<string | null>(null);

  const [isExportingBundle, setIsExportingBundle] = useState(false);
  const [bundleNotice, setBundleNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const importBundleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (saveState !== 'SAVED') return;
    const id = window.setTimeout(() => setSaveState('IDLE'), 2500);
    return () => window.clearTimeout(id);
  }, [saveState]);

  useEffect(() => {
    if (!bundleNotice) return;
    const id = window.setTimeout(() => setBundleNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [bundleNotice]);

  const markDirtyBranding = (patch: Parameters<typeof updateBranding>[0]) => {
    updateBranding(patch);
    setHasUnsaved(true);
    setSaveState('IDLE');
  };

  const handleSaveThemeSettings = async () => {
    setSaveState('SAVING');
    let nextTournamentWarning: string | null = null;
    let nextMasterHudBgWarning: string | null = null;
    let nextVerticalRailSceneBgWarning: string | null = null;
    let nextTrophyWarning: string | null = null;
    let nextOrganizerWarning: string | null = null;
    let nextSponsorWarning: string | null = null;

    let resolvedKeyArtUrl = branding.keyArtUrl;
    let resolvedMasterHudBgUrl = branding.masterHudBgUrl ?? '';
    let resolvedVerticalRailSceneBgUrl = branding.verticalRailSceneBgUrl ?? '';
    let resolvedTrophyIconUrl = branding.trophyIconUrl ?? '';
    let resolvedOrganizerLogoUrl = branding.organizerLogoUrl ?? '';

    if (resolvedKeyArtUrl && isExternalHttpImageUrl(resolvedKeyArtUrl)) {
      const res = await proxyExternalImageUrlToServer(resolvedKeyArtUrl);
      if (res.ok) {
        resolvedKeyArtUrl = res.url;
      } else {
        nextTournamentWarning = res.error || BLOCKED_EXTERNAL_IMAGE_WARNING;
        resolvedKeyArtUrl = '';
      }
    }

    if (resolvedMasterHudBgUrl && isExternalHttpImageUrl(resolvedMasterHudBgUrl)) {
      const res = await proxyExternalImageUrlToServer(resolvedMasterHudBgUrl);
      if (res.ok) {
        resolvedMasterHudBgUrl = res.url;
      } else {
        nextMasterHudBgWarning = res.error || BLOCKED_EXTERNAL_IMAGE_WARNING;
        resolvedMasterHudBgUrl = '';
      }
    }

    if (resolvedVerticalRailSceneBgUrl && isExternalHttpImageUrl(resolvedVerticalRailSceneBgUrl)) {
      const res = await proxyExternalImageUrlToServer(resolvedVerticalRailSceneBgUrl);
      if (res.ok) {
        resolvedVerticalRailSceneBgUrl = res.url;
      } else {
        nextVerticalRailSceneBgWarning = res.error || BLOCKED_EXTERNAL_IMAGE_WARNING;
        resolvedVerticalRailSceneBgUrl = '';
      }
    }

    if (resolvedTrophyIconUrl && isExternalHttpImageUrl(resolvedTrophyIconUrl)) {
      const res = await proxyExternalImageUrlToServer(resolvedTrophyIconUrl);
      if (res.ok) {
        resolvedTrophyIconUrl = res.url;
      } else {
        nextTrophyWarning = res.error || BLOCKED_EXTERNAL_IMAGE_WARNING;
        resolvedTrophyIconUrl = '';
      }
    }

    if (resolvedOrganizerLogoUrl && isExternalHttpImageUrl(resolvedOrganizerLogoUrl)) {
      const res = await proxyExternalImageUrlToServer(resolvedOrganizerLogoUrl);
      if (res.ok) {
        resolvedOrganizerLogoUrl = res.url;
      } else {
        nextOrganizerWarning = res.error || BLOCKED_EXTERNAL_IMAGE_WARNING;
        resolvedOrganizerLogoUrl = '';
      }
    }

    const nextSponsorLogos = [];
    for (const item of branding.sponsorLogos ?? []) {
      if (item.logoUrl && isExternalHttpImageUrl(item.logoUrl)) {
        const res = await proxyExternalImageUrlToServer(item.logoUrl);
        if (res.ok) {
          nextSponsorLogos.push({ ...item, logoUrl: res.url });
        } else {
          nextSponsorWarning = res.error || BLOCKED_EXTERNAL_IMAGE_WARNING;
        }
      } else {
        nextSponsorLogos.push(item);
      }
    }

    let resolvedLegacySponsorUrl = branding.sponsorLogoUrl;
    if (resolvedLegacySponsorUrl && isExternalHttpImageUrl(resolvedLegacySponsorUrl)) {
      const res = await proxyExternalImageUrlToServer(resolvedLegacySponsorUrl);
      if (res.ok) {
        resolvedLegacySponsorUrl = res.url;
      } else {
        nextSponsorWarning = res.error || BLOCKED_EXTERNAL_IMAGE_WARNING;
        resolvedLegacySponsorUrl = '';
      }
    }

    const resolvedBranding = {
      ...branding,
      keyArtUrl: resolvedKeyArtUrl,
      masterHudBgUrl: resolvedMasterHudBgUrl,
      verticalRailSceneBgUrl: resolvedVerticalRailSceneBgUrl,
      trophyIconUrl: resolvedTrophyIconUrl,
      organizerLogoUrl: resolvedOrganizerLogoUrl,
      sponsorLogos: nextSponsorLogos,
      sponsorLogoUrl: nextSponsorLogos[0]?.logoUrl ?? resolvedLegacySponsorUrl,
    };

    setTournamentLogoWarning(nextTournamentWarning);
    setMasterHudBgWarning(nextMasterHudBgWarning);
    setVerticalRailSceneBgWarning(nextVerticalRailSceneBgWarning);
    setTrophyIconWarning(nextTrophyWarning);
    setOrganizerLogoWarning(nextOrganizerWarning);
    setSponsorLogoWarning(nextSponsorWarning);
    updateBranding(resolvedBranding);
    await saveAllSettingsNow({ branding: resolvedBranding });
    setHasUnsaved(false);
    setSaveState('SAVED');
  };

  const handleExportTournamentBundle = async () => {
    if (isExportingBundle) return;
    setIsExportingBundle(true);
    setBundleNotice(null);
    try {
      if (hasUnsaved) {
        await handleSaveThemeSettings();
      }
      const { snapshot, bundledFileCount } = await exportFullTournamentBundleJson();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeSlug = (snapshot.tournament.name || 'stagex-tournament')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      a.href = url;
      a.download = `${safeSlug || 'stagex'}-db.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBundleNotice({
        kind: 'ok',
        text:
          bundledFileCount > 0
            ? isZh
              ? `已导出主题 JSON + ${bundledFileCount} 个已上传媒体文件`
              : `Exported JSON with themes + ${bundledFileCount} uploaded file${bundledFileCount === 1 ? '' : 's'}`
            : tr('Exported tournament JSON with color & HUD themes', '已导出包含配色与 HUD 主题的赛事 JSON'),
      });
    } catch (err) {
      setBundleNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : tr('Failed to export tournament JSON', '导出赛事 JSON 失败'),
      });
    } finally {
      setIsExportingBundle(false);
    }
  };

  const handleImportTournamentBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBundleNotice(null);
    try {
      const text = await file.text();
      const result = await importTournamentDbJson(text);
      setHasUnsaved(false);
      setSaveState('SAVED');
      setBundleNotice({
        kind: 'ok',
        text:
          result.restoredFilesCount > 0
            ? isZh
              ? `已加载主题 + ${result.restoredFilesCount} 个已上传媒体文件`
              : `Loaded themes + ${result.restoredFilesCount} uploaded file${result.restoredFilesCount === 1 ? '' : 's'}`
            : tr('Loaded tournament themes & settings', '已加载赛事主题与设置'),
      });
    } catch (err) {
      setBundleNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : tr('Invalid StageX JSON file', '无效的 StageX JSON 文件'),
      });
    }
  };

  const navItems: ReadonlyArray<AdminSubNavItem<ThemeSectionId>> = [
    { id: 'colors', label: ui.theme.tabs.colors, icon: SlidersHorizontal },
    { id: 'opacity', label: ui.theme.tabs.opacity ?? 'Opacity', icon: Layers },
    { id: 'backgrounds', label: ui.theme.tabs.backgrounds, icon: Image },
    { id: 'logos', label: ui.theme.tabs.logos, icon: Sparkles },
    { id: 'all', label: ui.theme.tabs.all, icon: Palette },
  ];

  const showColorsOrOpacity =
    activeSection === 'all' || activeSection === 'colors' || activeSection === 'opacity';
  const colorSectionFilter: 'all' | 'colors' | 'opacity' =
    activeSection === 'colors' ? 'colors' : activeSection === 'opacity' ? 'opacity' : 'all';
  const showBackgrounds = activeSection === 'all' || activeSection === 'backgrounds';
  const showLogos = activeSection === 'all' || activeSection === 'logos';

  return (
    <main
      data-testid="theme-page"
      className="stagex-admin-panel font-sans min-h-screen bg-[#FAFAFA] text-[#0F172A]"
    >
      <AdminSubNav
        pageKey="theme"
        items={navItems}
        activeId={activeSection}
        onChange={setActiveSection}
        maxWidthClass="max-w-[1440px]"
        rightSlot={
          <div className="flex items-center gap-2.5">
            {hasUnsaved && saveState !== 'SAVED' && (
              <span
                data-testid="theme-unsaved-badge"
                className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-xs font-semibold text-[#B45309]"
              >
                {tr('Unsaved Changes', '有未保存的更改')}
              </span>
            )}
            {saveState === 'SAVED' && (
              <span
                data-testid="theme-saved-badge"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-xs font-semibold text-emerald-700"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{ui.common.saved}</span>
              </span>
            )}
            {bundleNotice && (
              <span
                data-testid="theme-bundle-notice"
                className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                  bundleNotice.kind === 'ok'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {bundleNotice.text}
              </span>
            )}
            <input
              ref={importBundleInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleImportTournamentBundle}
            />
            <button
              type="button"
              data-testid="theme-import-json-btn"
              onClick={() => importBundleInputRef.current?.click()}
              title={tr(
                'Import tournament JSON (restores color themes, HUD settings, and uploaded files)',
                '导入赛事 JSON（恢复配色主题、HUD 设置与已上传媒体文件）',
              )}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-slate-500" />
              <span>{ui.theme.importThemeBtn}</span>
            </button>
            <button
              type="button"
              data-testid="theme-export-json-btn"
              onClick={handleExportTournamentBundle}
              disabled={isExportingBundle}
              title={tr(
                'Export tournament JSON including color themes, opacity, backgrounds, and uploaded logos',
                '导出赛事 JSON（包含配色主题、透明度、背景图与已上传 Logo）',
              )}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-60 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              {isExportingBundle ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />
              ) : (
                <Download className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span>{isExportingBundle ? ui.common.loading : ui.theme.exportThemeBtn}</span>
            </button>
            <button
              type="button"
              data-testid="theme-save-settings-btn"
              onClick={handleSaveThemeSettings}
              disabled={saveState === 'SAVING'}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saveState === 'SAVING' ? ui.common.loading : ui.common.save}</span>
            </button>
          </div>
        }
      />

      <div className="max-w-[1440px] mx-auto px-6 py-5 space-y-5">
        {/* Section 1 & 2: HUD Colors & Opacity */}
        {showColorsOrOpacity && (
          <HudThemeColorsSection
            value={branding.hudTheme}
            sectionFilter={colorSectionFilter}
            onChange={(hudTheme) => markDirtyBranding({ hudTheme })}
          />
        )}

        {/* Section 3: Backgrounds */}
        {showBackgrounds && (
          <section
            data-testid="theme-section-backgrounds"
            className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                {ui.theme.backgroundsTitle}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                {tr(
                  'Upload 1920 × 1080 artwork for coordinate-locked in-game HUD panels and full-screen vertical-railed broadcast scenes.',
                  '上传 1920 × 1080 背景素材，用于坐标对齐的游戏内 HUD 面板和全屏侧栏直播场景。',
                )}
              </p>
            </div>

            <div className="space-y-4">
              <MasterHudBgUploader
                id="theme-master-hud-bg-url"
                value={branding.masterHudBgUrl ?? ''}
                onChange={(val) => markDirtyBranding({ masterHudBgUrl: val })}
                testIdPrefix="theme-master-hud-bg-uploader"
                externalWarning={masterHudBgWarning}
                onClearExternalWarning={() => setMasterHudBgWarning(null)}
              />

              <VerticalRailSceneBgUploader
                id="theme-vertical-rail-scene-bg-url"
                value={branding.verticalRailSceneBgUrl ?? ''}
                onChange={(val) => markDirtyBranding({ verticalRailSceneBgUrl: val })}
                testIdPrefix="theme-vertical-rail-scene-bg-uploader"
                externalWarning={verticalRailSceneBgWarning}
                onClearExternalWarning={() => setVerticalRailSceneBgWarning(null)}
              />
            </div>
          </section>
        )}

        {/* Section 4: Logo & Sponsor */}
        {showLogos && (
          <section
            data-testid="theme-section-logos"
            className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-6"
          >
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                {ui.theme.logosTitle}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                {tr(
                  'Upload tournament, trophy, organizer, and rotating sponsor marks with independent 3-mode color tint controls.',
                  '上传赛事、奖杯、主办方及轮播赞助商标识，并独立控制 3 种着色模式。',
                )}
              </p>
            </div>

            <div className="space-y-2">
              <ImageUploader
                id="theme-tourn-logo-url"
                label={tr(
                  'Tournament Logo (Timeout Overlay, Starting Soon & Scenes)',
                  '赛事主 Logo（暂停遮罩、即将开始与全屏场景）',
                )}
                value={branding.keyArtUrl}
                onChange={(val) => markDirtyBranding({ keyArtUrl: val })}
                placeholder={tr('https://... or upload Tournament PNG/SVG', 'https://... 或上传赛事 PNG/SVG')}
                testIdPrefix="theme-tourn-logo-uploader"
                externalWarning={tournamentLogoWarning}
                onClearExternalWarning={() => setTournamentLogoWarning(null)}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2">
                <span className="text-[11px] font-medium text-[#475569]">
                  {tr('Tournament Logo Tint Mode', '赛事 Logo 着色模式')}
                </span>
                <div className="inline-flex items-center gap-1">
                  {LOGO_COLOR_MODE_OPTIONS.map((opt) => {
                    const active = normalizeLogoColorMode(branding.tournamentLogoColorMode) === opt.value;
                    const optLabel =
                      opt.value === 'ORIGINAL'
                        ? ui.hudDisplay.logoOriginal
                        : opt.value === 'MONO_WHITE'
                        ? ui.hudDisplay.logoWhite
                        : opt.value === 'MONO_BLACK'
                        ? ui.hudDisplay.logoBlack
                        : opt.shortLabel;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`theme-tourn-logo-mode-${opt.value.toLowerCase()}`}
                        onClick={() =>
                          markDirtyBranding({ tournamentLogoColorMode: opt.value as LogoColorMode })
                        }
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0284C7] text-white'
                            : 'bg-white shadow-sm text-slate-700 hover:bg-slate-200 border border-slate-200'
                        }`}
                      >
                        {optLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-slate-100">
              <div className="space-y-2">
                <ImageUploader
                  id="theme-trophy-icon-url"
                  label={tr('Trophy Icon (Grand Final & Champions)', '奖杯图标（总决赛与冠军画面）')}
                  value={branding.trophyIconUrl ?? ''}
                  onChange={(val) => markDirtyBranding({ trophyIconUrl: val })}
                  placeholder={tr('https://... or upload Trophy PNG/SVG', 'https://... 或上传奖杯 PNG/SVG')}
                  testIdPrefix="theme-trophy-icon-uploader"
                  externalWarning={trophyIconWarning}
                  onClearExternalWarning={() => setTrophyIconWarning(null)}
                />

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2">
                  <span className="text-[11px] font-medium text-[#475569]">
                    {tr('Trophy Icon Tint Mode', '奖杯图标着色模式')}
                  </span>
                  <div className="inline-flex items-center gap-1">
                    {LOGO_COLOR_MODE_OPTIONS.map((opt) => {
                      const active = normalizeLogoColorMode(branding.trophyIconColorMode) === opt.value;
                      const optLabel =
                        opt.value === 'ORIGINAL'
                          ? ui.hudDisplay.logoOriginal
                          : opt.value === 'MONO_WHITE'
                          ? ui.hudDisplay.logoWhite
                          : opt.value === 'MONO_BLACK'
                          ? ui.hudDisplay.logoBlack
                          : opt.shortLabel;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          data-testid={`theme-trophy-icon-mode-${opt.value.toLowerCase()}`}
                          onClick={() =>
                            markDirtyBranding({ trophyIconColorMode: opt.value as LogoColorMode })
                          }
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0284C7] text-white'
                              : 'bg-white shadow-sm text-slate-700 hover:bg-slate-200 border border-slate-200'
                          }`}
                        >
                          {optLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <ImageUploader
                  id="theme-organizer-logo-url"
                  label={tr('Organizer / Host Brand Logo', '主办方 / 承办品牌 Logo')}
                  value={branding.organizerLogoUrl ?? ''}
                  onChange={(val) => markDirtyBranding({ organizerLogoUrl: val })}
                  placeholder={tr('https://... or upload Organizer PNG/SVG', 'https://... 或上传主办方 PNG/SVG')}
                  testIdPrefix="theme-organizer-logo-uploader"
                  externalWarning={organizerLogoWarning}
                  onClearExternalWarning={() => setOrganizerLogoWarning(null)}
                />

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2">
                  <span className="text-[11px] font-medium text-[#475569]">
                    {tr('Organizer Logo Tint Mode', '主办方 Logo 着色模式')}
                  </span>
                  <div className="inline-flex items-center gap-1">
                    {LOGO_COLOR_MODE_OPTIONS.map((opt) => {
                      const active = normalizeLogoColorMode(branding.organizerLogoColorMode) === opt.value;
                      const optLabel =
                        opt.value === 'ORIGINAL'
                          ? ui.hudDisplay.logoOriginal
                          : opt.value === 'MONO_WHITE'
                          ? ui.hudDisplay.logoWhite
                          : opt.value === 'MONO_BLACK'
                          ? ui.hudDisplay.logoBlack
                          : opt.shortLabel;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          data-testid={`theme-organizer-logo-mode-${opt.value.toLowerCase()}`}
                          onClick={() =>
                            markDirtyBranding({ organizerLogoColorMode: opt.value as LogoColorMode })
                          }
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0284C7] text-white'
                              : 'bg-white shadow-sm text-slate-700 hover:bg-slate-200 border border-slate-200'
                          }`}
                        >
                          {optLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <MultiSponsorUploader
                logos={branding.sponsorLogos ?? []}
                legacySponsorLogoUrl={branding.sponsorLogoUrl ?? ''}
                sponsorName={branding.sponsorName}
                rotationIntervalMs={branding.sponsorRotationIntervalMs}
                onChange={(patch) => markDirtyBranding(patch)}
                testIdPrefix="theme-multi-sponsor-uploader"
                externalWarning={sponsorLogoWarning}
                onClearExternalWarning={() => setSponsorLogoWarning(null)}
              />
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
