import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Laptop,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import type {
  HudFontSlotConfig,
  HudFontSlotId,
  HudFontsConfig,
} from '../../types/stagex';
import {
  COMMON_SYSTEM_FONT_FALLBACKS,
  DEFAULT_FONT_SCALE_PCT,
  DEFAULT_HUD_FONTS_CONFIG,
  DEFAULT_HUD_FONT_SLOT,
  HUD_FONT_CATEGORIES,
  HUD_FONT_REFERENCE_METRICS,
  HUD_FONT_WIDTH_BENCHMARK,
  MAX_FONT_SIZE_ADJUST_PCT,
  MIN_FONT_SIZE_ADJUST_PCT,
  clampFontSizeAdjustPct,
  hasCustomHudFontScales,
  isSlotMatchDefaultWidth,
  measureSlotFontWidthMetric,
  mergeSystemFontLists,
  normalizeHudFontSlotConfig,
  normalizeHudFontsConfig,
  resolveGlobalHudFontScalePct,
  resolveSlotFontStack,
  sanitizeFontFamilyName,
  type HudFontCategoryDefinition,
  type HudSlotWidthMetric,
} from '../../utils/hudFonts';
import { useHudFontsMetrics } from '../../utils/useHudFontsMetrics';
import { uploadFontToServer } from '../../utils/mediaUpload';

interface LocalFontDataEntry {
  family?: string;
}

declare global {
  interface Window {
    queryLocalFonts?: () => Promise<LocalFontDataEntry[]>;
  }
}

export interface HudThemeFontsSectionProps {
  value: HudFontsConfig | undefined;
  onChange: (next: HudFontsConfig) => void;
}

interface FontCategoryCardProps {
  category: HudFontCategoryDefinition;
  slot: HudFontSlotConfig;
  fullConfig: HudFontsConfig;
  metric: HudSlotWidthMetric;
  computerFonts: readonly string[];
  onChangeSlot: (nextSlot: HudFontSlotConfig) => void;
}

const FontCategoryCard: React.FC<FontCategoryCardProps> = ({
  category,
  slot,
  fullConfig,
  metric,
  computerFonts,
  onChangeSlot,
}) => {
  const { t } = useTranslation();
  const regularFileInputRef = useRef<HTMLInputElement | null>(null);
  const boldFileInputRef = useRef<HTMLInputElement | null>(null);
  const latestSlotRef = useRef(slot);
  latestSlotRef.current = slot;

  const [selectedMode, setSelectedMode] = useState<'default' | 'system' | 'uploaded'>(slot.source);
  const [fontFilter, setFontFilter] = useState('');
  const [manualFontInput, setManualFontInput] = useState(slot.systemFamily || '');
  const [isUploadingRegular, setIsUploadingRegular] = useState(false);
  const [isUploadingBold, setIsUploadingBold] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedMode(slot.source);
  }, [slot.source]);

  useEffect(() => {
    setManualFontInput(slot.systemFamily || '');
  }, [slot.systemFamily]);

  const filteredComputerFonts = useMemo(() => {
    const q = fontFilter.trim().toLowerCase();
    if (!q) return computerFonts;
    return computerFonts.filter((name) => name.toLowerCase().includes(q));
  }, [computerFonts, fontFilter]);

  const activeFontStack = useMemo(
    () => resolveSlotFontStack(category.id, fullConfig),
    [category.id, fullConfig],
  );

  const matchDefaultWidth = isSlotMatchDefaultWidth(slot);
  const globalScalePct = resolveGlobalHudFontScalePct(fullConfig);
  const effectiveScale = metric.effectiveScale;
  const effectiveScalePct = Math.round(effectiveScale * 100);
  const widthMatchPct = Math.round(metric.widthMatchScale * 100);
  const refMetrics = HUD_FONT_REFERENCE_METRICS[category.id];

  const activeSummary = useMemo(() => {
    if (slot.source === 'system' && slot.systemFamily) {
      return `Computer: ${slot.systemFamily}`;
    }
    if (slot.source === 'uploaded' && (slot.uploadedUrl || slot.uploadedBoldUrl)) {
      const regName = slot.uploadedFileName || 'Custom Font';
      return slot.uploadedBoldFileName
        ? `Uploaded: ${regName} + ${slot.uploadedBoldFileName}`
        : `Uploaded: ${regName}`;
    }
    return `Default (${category.originalFontName})`;
  }, [slot, category.originalFontName]);

  const handleModeClick = (mode: 'default' | 'system' | 'uploaded') => {
    setUploadError(null);
    setSelectedMode(mode);
    if (mode === 'default') {
      onChangeSlot({ ...DEFAULT_HUD_FONT_SLOT });
      return;
    }
    if (mode === 'system') {
      const candidate = sanitizeFontFamilyName(slot.systemFamily || manualFontInput);
      if (candidate) {
        applyComputerFont(candidate);
      }
      return;
    }
    if (mode === 'uploaded' && (slot.uploadedUrl || slot.uploadedBoldUrl)) {
      const next = normalizeHudFontSlotConfig({
        ...slot,
        source: 'uploaded',
      });
      onChangeSlot(next);
      window.requestAnimationFrame(() => {
        void measureSlotFontWidthMetric(category.id, next).then((measured) => {
          if (
            measured.resolved &&
            latestSlotRef.current.source === 'uploaded' &&
            latestSlotRef.current.uploadedUrl === next.uploadedUrl
          ) {
            onChangeSlot(
              normalizeHudFontSlotConfig({
                ...latestSlotRef.current,
                justifiedScale: measured.widthMatchScale,
              }),
            );
          }
        });
      });
    }
  };

  const applyComputerFont = (familyRaw: string) => {
    const clean = sanitizeFontFamilyName(familyRaw);
    if (!clean) return;
    setUploadError(null);
    setManualFontInput(clean);
    setSelectedMode('system');
    const nextSlot = normalizeHudFontSlotConfig({
      ...slot,
      source: 'system',
      systemFamily: clean,
      justifiedScale: undefined,
    });
    onChangeSlot(nextSlot);
    void measureSlotFontWidthMetric(category.id, nextSlot).then((measured) => {
      if (
        measured.resolved &&
        latestSlotRef.current.source === 'system' &&
        latestSlotRef.current.systemFamily === clean
      ) {
        onChangeSlot(
          normalizeHudFontSlotConfig({
            ...latestSlotRef.current,
            justifiedScale: measured.widthMatchScale,
          }),
        );
      }
    });
  };

  const handleFontFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    weightKind: 'regular' | 'bold',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    if (weightKind === 'regular') setIsUploadingRegular(true);
    else setIsUploadingBold(true);

    try {
      const uploaded = await uploadFontToServer(file);
      const nextPatch: Partial<HudFontSlotConfig> =
        weightKind === 'regular'
          ? {
              source: 'uploaded',
              uploadedUrl: uploaded.url,
              uploadedFileName: uploaded.originalName,
              justifiedScale: undefined,
            }
          : {
              source: 'uploaded',
              uploadedUrl: slot.uploadedUrl || uploaded.url,
              uploadedFileName: slot.uploadedFileName || uploaded.originalName,
              uploadedBoldUrl: uploaded.url,
              uploadedBoldFileName: uploaded.originalName,
              justifiedScale: undefined,
            };
      setSelectedMode('uploaded');
      const nextSlot = normalizeHudFontSlotConfig({ ...slot, ...nextPatch });
      onChangeSlot(nextSlot);
      window.setTimeout(() => {
        void measureSlotFontWidthMetric(category.id, nextSlot).then((measured) => {
          if (
            measured.resolved &&
            latestSlotRef.current.source === 'uploaded' &&
            latestSlotRef.current.uploadedUrl === nextSlot.uploadedUrl
          ) {
            onChangeSlot(
              normalizeHudFontSlotConfig({
                ...latestSlotRef.current,
                justifiedScale: measured.widthMatchScale,
              }),
            );
          }
        });
      }, 60);
    } catch (err) {
      setUploadError(
        err instanceof Error && err.message
          ? err.message
          : 'Failed to upload custom font file.',
      );
    } finally {
      if (weightKind === 'regular') setIsUploadingRegular(false);
      else setIsUploadingBold(false);
    }
  };

  const isCustomized = slot.source !== 'default';

  return (
    <div
      data-testid={`hud-font-card-${category.id}`}
      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-4"
    >
      <div className="space-y-3.5">
        {/* Card Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-[#0F172A] leading-tight">
                {category.title}
              </h3>
              <span className="text-[11px] font-mono text-[#64748B]">
                {category.cssClassLabel}
              </span>
            </div>
            <p className="text-xs text-[#475569] mt-1 leading-relaxed">
              {category.description}
            </p>
          </div>

          <button
            type="button"
            data-testid={`hud-font-reset-${category.id}`}
            disabled={!isCustomized}
            onClick={() => {
              setUploadError(null);
              setSelectedMode('default');
              onChangeSlot({ ...DEFAULT_HUD_FONT_SLOT });
            }}
            className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334155] hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-default"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{t('btnReset')}</span>
          </button>
        </div>

        {/* Categorized HUD Scope List */}
        <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#475569] mb-1.5">
            HUD Elements Using This Font
          </div>
          <ul className="space-y-1 text-xs text-[#334155]">
            {category.usedIn.map((item) => (
              <li key={item} className="flex items-start gap-2 leading-snug">
                <span className="text-[#94A3B8] select-none">—</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Source Mode Switcher */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
              Font Source
            </span>
            <span
              data-testid={`hud-font-active-label-${category.id}`}
              className="text-[11px] font-medium text-[#0F172A] truncate max-w-[260px]"
              title={activeSummary}
            >
              {activeSummary}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
            {(
              [
                { id: 'default', label: `Default (${category.originalFontName})` },
                { id: 'system', label: 'Computer Font' },
                { id: 'uploaded', label: 'Upload File' },
              ] as const
            ).map((opt) => {
              const active = selectedMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`hud-font-mode-${category.id}-${opt.id}`}
                  onClick={() => handleModeClick(opt.id)}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer truncate ${
                    active
                      ? 'bg-white text-[#0F172A] border border-slate-200/80'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Mode Panel: Default */}
        {selectedMode === 'default' && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs text-[#475569]">
            Using StageX built-in <span className="font-semibold text-[#0F172A]">{category.originalFontName}</span> font metrics and cap-height alignment.
          </div>
        )}

        {/* Mode Panel: Computer / Local Fonts */}
        {selectedMode === 'system' && (
          <div
            data-testid={`hud-font-system-panel-${category.id}`}
            className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid={`hud-font-filter-${category.id}`}
                  value={fontFilter}
                  onChange={(e) => setFontFilter(e.target.value)}
                  placeholder="Search detected computer fonts..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#D97706]"
                />
              </div>
              <span className="text-[11px] text-[#64748B] tabular-nums">
                {filteredComputerFonts.length} fonts
              </span>
            </div>

            <div
              data-testid={`hud-font-list-${category.id}`}
              className="max-h-[156px] overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100"
            >
              {filteredComputerFonts.length > 0 ? (
                filteredComputerFonts.map((fontName) => {
                  const isCurrent =
                    slot.source === 'system' &&
                    slot.systemFamily?.toLowerCase() === fontName.toLowerCase();
                  return (
                    <button
                      key={fontName}
                      type="button"
                      data-testid={`hud-font-option-${category.id}-${fontName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                      onClick={() => applyComputerFont(fontName)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-amber-50 text-[#0F172A]'
                          : 'hover:bg-slate-50 text-[#334155]'
                      }`}
                    >
                      <span
                        style={{ fontFamily: `'${fontName}', sans-serif` }}
                        className="text-xs font-medium truncate"
                      >
                        {fontName}
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span
                          style={{ fontFamily: `'${fontName}', sans-serif` }}
                          className="text-[11px] text-[#64748B] tabular-nums"
                        >
                          13:11
                        </span>
                        {isCurrent && <Check className="w-3.5 h-3.5 text-[#D97706]" />}
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-4 text-center text-xs text-[#64748B]">
                  No matching font found in scanned list. Enter an exact installed font name below.
                </div>
              )}
            </div>

            {/* Direct / Manual Computer Font Family Name Input */}
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                data-testid={`hud-font-manual-input-${category.id}`}
                value={manualFontInput}
                onChange={(e) => setManualFontInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    applyComputerFont(manualFontInput);
                  }
                }}
                placeholder="Or enter installed family name (e.g. Bahnschrift)"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#D97706]"
              />
              <button
                type="button"
                data-testid={`hud-font-manual-apply-${category.id}`}
                disabled={!sanitizeFontFamilyName(manualFontInput)}
                onClick={() => applyComputerFont(manualFontInput)}
                className="px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
              >
                Use Font
              </button>
            </div>
          </div>
        )}

        {/* Mode Panel: Custom Font File Upload */}
        {selectedMode === 'uploaded' && (
          <div
            data-testid={`hud-font-upload-panel-${category.id}`}
            className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3"
          >
            {/* Primary Font File (Regular / All Weights) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0F172A]">
                  Primary Font File (Regular / All Weights)
                </div>
                <div className="text-[11px] text-[#64748B] truncate max-w-[260px]">
                  {slot.uploadedFileName
                    ? slot.uploadedFileName
                    : 'Supports .ttf, .otf, .woff, .woff2'}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  ref={regularFileInputRef}
                  type="file"
                  accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                  onChange={(e) => void handleFontFileUpload(e, 'regular')}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid={`hud-font-upload-regular-${category.id}`}
                  disabled={isUploadingRegular || isUploadingBold}
                  onClick={() => regularFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {isUploadingRegular ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{slot.uploadedUrl ? 'Replace File' : 'Upload Font'}</span>
                </button>
              </div>
            </div>

            {/* Optional Dedicated Bold Weight File */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#334155]">
                  Bold Weight File (Optional)
                </div>
                <div className="text-[11px] text-[#64748B] truncate max-w-[260px]">
                  {slot.uploadedBoldFileName
                    ? slot.uploadedBoldFileName
                    : 'Leave empty to apply primary file to all weights'}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  ref={boldFileInputRef}
                  type="file"
                  accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                  onChange={(e) => void handleFontFileUpload(e, 'bold')}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid={`hud-font-upload-bold-${category.id}`}
                  disabled={isUploadingRegular || isUploadingBold}
                  onClick={() => boldFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-[#0F172A] text-xs font-semibold transition-colors cursor-pointer"
                >
                  {isUploadingBold ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-[#475569]" />
                  )}
                  <span>{slot.uploadedBoldUrl ? 'Replace Bold' : 'Add Bold File'}</span>
                </button>
                {slot.uploadedBoldUrl && (
                  <button
                    type="button"
                    aria-label="Remove bold weight file"
                    onClick={() =>
                      onChangeSlot(
                        normalizeHudFontSlotConfig({
                          ...slot,
                          uploadedBoldUrl: '',
                          uploadedBoldFileName: '',
                        }),
                      )
                    }
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-[#64748B] hover:text-rose-700 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {uploadError && (
              <div
                data-testid={`hud-font-upload-error-${category.id}`}
                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-800"
              >
                {uploadError}
              </div>
            )}
          </div>
        )}
        {/* Width Justification Toggle for Replaced Fonts ("TEAM A" Word-Width Parity) */}
        {isCustomized && (
          <div
            data-testid={`hud-font-justify-controls-${category.id}`}
            className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid={`hud-font-match-width-${category.id}`}
                  checked={matchDefaultWidth}
                  onChange={(e) =>
                    onChangeSlot(
                      normalizeHudFontSlotConfig({
                        ...slot,
                        matchDefaultWidth: e.target.checked,
                      }),
                    )
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0284C7] cursor-pointer"
                />
                <span>{t('themeMatchDefaultWidth', { word: HUD_FONT_WIDTH_BENCHMARK })}</span>
              </label>

              <span
                data-testid={`hud-font-scale-badge-${category.id}`}
                className="text-[11px] font-semibold text-[#0369A1] tabular-nums"
              >
                {matchDefaultWidth
                  ? metric.resolved
                    ? globalScalePct !== DEFAULT_FONT_SCALE_PCT
                      ? `${effectiveScalePct}% (${widthMatchPct}% auto × ${globalScalePct}%)`
                      : `${effectiveScalePct}% (${widthMatchPct}% auto)`
                    : `${effectiveScalePct}%`
                  : `${effectiveScalePct}%`}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Live Preview Strip */}
      <div
        data-testid={`hud-font-preview-${category.id}`}
        data-stagex-hud-font-preview="true"
        data-stagex-custom-fonts={isCustomized ? 'true' : 'false'}
        data-stagex-font-scaled={Math.abs(effectiveScale - 1) > 0.001 ? 'true' : 'false'}
        style={{ fontFamily: activeFontStack }}
        className="rounded-lg border border-slate-800 bg-[#0B0E14] px-3.5 py-3 text-white space-y-2 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-slate-400 font-sans">
          <span>{t('themeLiveSamplePreview')}</span>
          <span className="tabular-nums">
            {category.originalFontName} Slot · {effectiveScalePct}%
          </span>
        </div>

        {isCustomized && (
          <div
            data-testid={`hud-font-width-compare-${category.id}`}
            className="rounded border border-slate-800/90 bg-slate-950/70 px-2.5 py-2 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-3">
              <span
                style={{
                  fontFamily: category.defaultStack,
                  fontWeight: refMetrics.weight,
                  fontSize: '18px',
                  lineHeight: 1,
                  textBoxTrim: 'trim-both',
                  textBoxEdge: 'cap alphabetic',
                }}
                className="uppercase text-slate-400 tracking-normal whitespace-nowrap"
              >
                {HUD_FONT_WIDTH_BENCHMARK}
              </span>
              <span className="text-[10px] font-sans text-slate-500 uppercase tracking-wider shrink-0">
                Default ({category.originalFontName})
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span
                style={{
                  fontFamily: activeFontStack,
                  fontWeight: refMetrics.weight,
                  fontSize: `${(18 * effectiveScale).toFixed(2)}px`,
                  lineHeight: 1,
                  textBoxTrim: 'trim-both',
                  textBoxEdge: 'cap alphabetic',
                }}
                className="uppercase text-white tracking-normal whitespace-nowrap"
              >
                {HUD_FONT_WIDTH_BENCHMARK}
              </span>
              <span className="text-[10px] font-sans text-sky-400 uppercase tracking-wider shrink-0 tabular-nums">
                Active · {effectiveScalePct}%
              </span>
            </div>
          </div>
        )}

        <div className="space-y-1">
          <div
            style={{
              fontFamily: activeFontStack,
              fontSize: `${(18 * effectiveScale).toFixed(2)}px`,
              lineHeight: 1,
              textBoxTrim: 'trim-both',
              textBoxEdge: 'cap alphabetic',
            }}
            className="font-bold tracking-wide text-white truncate tabular-nums"
          >
            {category.samplePrimary}
          </div>
          <div
            style={{
              fontFamily: activeFontStack,
              fontSize: `${(12 * effectiveScale).toFixed(2)}px`,
              lineHeight: 1.15,
              textBoxTrim: 'trim-both',
              textBoxEdge: 'cap alphabetic',
            }}
            className="font-normal tracking-wide text-slate-300 truncate tabular-nums"
          >
            {category.sampleSecondary}
          </div>
        </div>
      </div>
    </div>
  );
};

export const HudThemeFontsSection: React.FC<HudThemeFontsSectionProps> = ({
  value,
  onChange,
}) => {
  const { t } = useTranslation();
  const hudFonts = useMemo(() => normalizeHudFontsConfig(value), [value]);
  const hudFontMetrics = useHudFontsMetrics(hudFonts);

  const [serverFonts, setServerFonts] = useState<string[]>([]);
  const [browserLocalFonts, setBrowserLocalFonts] = useState<string[]>([]);
  const [isScanningLocal, setIsScanningLocal] = useState(false);
  const [scanStatusMsg, setScanStatusMsg] = useState<string | null>(null);

  const supportsLocalFontApi =
    typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function';

  useEffect(() => {
    let cancelled = false;
    fetch('/api/fonts/system')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; fonts?: unknown } | null) => {
        if (cancelled || !data?.ok || !Array.isArray(data.fonts)) return;
        const clean = data.fonts.filter((x): x is string => typeof x === 'string');
        setServerFonts(clean);
      })
      .catch(() => {
        // Fallback list remains available if offline
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const computerFonts = useMemo(
    () => mergeSystemFontLists(COMMON_SYSTEM_FONT_FALLBACKS, serverFonts, browserLocalFonts),
    [serverFonts, browserLocalFonts],
  );

  const handleScanComputerFonts = async () => {
    setIsScanningLocal(true);
    setScanStatusMsg(null);
    let nextServerFonts = serverFonts;
    let nextBrowserFonts = browserLocalFonts;

    try {
      const res = await fetch('/api/fonts/system?refresh=1');
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; fonts?: unknown };
        if (data?.ok && Array.isArray(data.fonts)) {
          nextServerFonts = data.fonts.filter((x): x is string => typeof x === 'string');
          setServerFonts(nextServerFonts);
        }
      }
    } catch {
      // ignore network error, keep existing list
    }

    let browserDenied = false;
    if (typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function') {
      try {
        const localEntries = await window.queryLocalFonts();
        const families = localEntries
          .map((entry) => (typeof entry.family === 'string' ? entry.family : ''))
          .filter(Boolean);
        nextBrowserFonts = mergeSystemFontLists(families);
        setBrowserLocalFonts(nextBrowserFonts);
      } catch {
        browserDenied = true;
      }
    }

    const totalMerged = mergeSystemFontLists(
      COMMON_SYSTEM_FONT_FALLBACKS,
      nextServerFonts,
      nextBrowserFonts,
    ).length;

    setIsScanningLocal(false);
    if (browserDenied) {
      setScanStatusMsg(
        `Browser font permission was declined. Showing ${totalMerged} host & standard fonts — or type any font name manually.`,
      );
    } else if (nextBrowserFonts.length > 0) {
      setScanStatusMsg(
        `Scanned ${nextBrowserFonts.length} fonts directly from your computer (${totalMerged} total available).`,
      );
    } else {
      setScanStatusMsg(
        `Loaded ${totalMerged} host & standard fonts. ${
          supportsLocalFontApi
            ? 'Click again if browser permission prompt was dismissed.'
            : 'In Chromium/OBS/Edge, full local font enumeration is also supported, or you can upload any font file.'
        }`,
      );
    }
  };

  const handleUpdateSlot = (slotId: HudFontSlotId, nextSlot: HudFontSlotConfig) => {
    onChange(
      normalizeHudFontsConfig({
        ...hudFonts,
        [slotId]: nextSlot,
      }),
    );
  };

  const globalScalePct = resolveGlobalHudFontScalePct(hudFonts);
  const customizedCount = HUD_FONT_CATEGORIES.filter(
    (c) => hudFonts[c.id].source !== 'default',
  ).length;
  const hasAnyFontOrScaleOverride = customizedCount > 0 || hasCustomHudFontScales(hudFonts);

  const handleGlobalScaleChange = (nextPct: number) => {
    const clamped = clampFontSizeAdjustPct(nextPct);
    onChange(
      normalizeHudFontsConfig({
        legend: { ...hudFonts.legend, sizeAdjustPct: undefined },
        calps: { ...hudFonts.calps, sizeAdjustPct: undefined },
        stratum: { ...hudFonts.stratum, sizeAdjustPct: undefined },
        intel: { ...hudFonts.intel, sizeAdjustPct: undefined },
        globalScalePct: clamped,
      }),
    );
  };

  return (
    <section
      data-testid="theme-section-fonts"
      className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5"
    >
      {/* Header + Scan + Reset All */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <Type className="w-4 h-4 text-[#0284C7]" />
            <h2 className="text-base font-semibold text-[#0F172A]">
              {t('themeFontsTitle')}
            </h2>
          </div>
          <p className="text-xs text-[#475569] mt-1">
            {t('themeFontsDesc')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="hud-fonts-scan-computer-btn"
            disabled={isScanningLocal}
            onClick={() => void handleScanComputerFonts()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {isScanningLocal ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#0284C7]" />
            ) : (
              <Laptop className="w-3.5 h-3.5 text-[#0284C7]" />
            )}
            <span>
              {isScanningLocal ? t('hlaeScanning') : 'Scan Computer Fonts'}
            </span>
          </button>

          <button
            type="button"
            data-testid="hud-fonts-reset-all-btn"
            disabled={!hasAnyFontOrScaleOverride}
            onClick={() => onChange({ ...DEFAULT_HUD_FONTS_CONFIG })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-default"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#475569]" />
            <span>{t('themeResetAllFonts')}</span>
          </button>
        </div>
      </div>

      {/* Universal HUD Font Scale Slider (100% = Default HUD Sizes) */}
      <div
        data-testid="hud-fonts-global-scale-panel"
        className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#0284C7]" />
            <div>
              <h3 className="text-xs font-semibold text-[#0F172A]">
                {t('themeFontScaleTitle')}
              </h3>
              <p className="text-[11px] text-[#475569]">
                {t('themeFontScaleDesc')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="hud-fonts-global-scale-value"
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#0369A1] tabular-nums"
            >
              {globalScalePct}%
            </span>
            {globalScalePct !== DEFAULT_FONT_SCALE_PCT && (
              <button
                type="button"
                data-testid="hud-fonts-global-scale-reset"
                onClick={() => handleGlobalScaleChange(DEFAULT_FONT_SCALE_PCT)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>100%</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-medium text-[#64748B] tabular-nums shrink-0">
            {MIN_FONT_SIZE_ADJUST_PCT}%
          </span>
          <input
            type="range"
            min={MIN_FONT_SIZE_ADJUST_PCT}
            max={MAX_FONT_SIZE_ADJUST_PCT}
            step={1}
            data-testid="hud-fonts-global-scale-slider"
            value={globalScalePct}
            onChange={(e) => handleGlobalScaleChange(Number(e.target.value))}
            className="flex-1 accent-[#0284C7] cursor-pointer"
          />
          <span className="text-[11px] font-medium text-[#64748B] tabular-nums shrink-0">
            {MAX_FONT_SIZE_ADJUST_PCT}%
          </span>
        </div>
      </div>

      {scanStatusMsg && (
        <div
          data-testid="hud-fonts-scan-status"
          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-[#334155]"
        >
          {scanStatusMsg}
        </div>
      )}

      {/* 4 Categorized Font Slots (Each replaced independently) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {HUD_FONT_CATEGORIES.map((category) => (
          <FontCategoryCard
            key={category.id}
            category={category}
            slot={hudFonts[category.id]}
            fullConfig={hudFonts}
            metric={hudFontMetrics[category.id]}
            computerFonts={computerFonts}
            onChangeSlot={(nextSlot) => handleUpdateSlot(category.id, nextSlot)}
          />
        ))}
      </div>
    </section>
  );
};
