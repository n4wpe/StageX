import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Layers, RotateCcw, Sliders } from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import type { HudThemeConfig } from '../../types/stagex';
import {
  DEFAULT_HUD_THEME_CONFIG,
  HUD_THEME_PRESETS,
  calculateSmartSideGradient,
  clampOpacityPct,
  deriveSideGradientMiddleColor,
  hexWithOpacityPct,
  normalizeHudThemeConfig,
  resolveThemedSideVerticalGradient,
  sanitizeHexColor,
} from '../../utils/hudTheme';

export interface HudThemeColorsSectionProps {
  value: HudThemeConfig | undefined;
  onChange: (next: HudThemeConfig) => void;
  sectionFilter?: 'all' | 'colors' | 'opacity';
}

interface ColorControlProps {
  id: string;
  label: string;
  hint: string;
  color: string;
  onCommit: (hex: string) => void;
  testId: string;
}

const ColorSwatchControl: React.FC<ColorControlProps> = ({
  id,
  label,
  hint,
  color,
  onCommit,
  testId,
}) => {
  const [draft, setDraft] = useState(color);

  useEffect(() => {
    setDraft(color);
  }, [color]);

  const handleTextChange = (raw: string) => {
    setDraft(raw);
    if (/^#?[0-9A-Fa-f]{6}$/.test(raw.trim())) {
      onCommit(sanitizeHexColor(raw, color));
    }
  };

  const commitDraft = () => {
    const normalized = sanitizeHexColor(draft, color);
    setDraft(normalized);
    if (normalized !== color) {
      onCommit(normalized);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 py-2.5 border-b border-slate-100 last:border-b-0">
      <div className="min-w-0">
        <label
          htmlFor={id}
          className="block text-xs font-semibold text-[#0F172A] leading-tight"
        >
          {label}
        </label>
        <p className="text-[11px] text-[#64748B] leading-snug mt-0.5 truncate" title={hint}>
          {hint}
        </p>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <input
          id={id}
          data-testid={`${testId}-picker`}
          type="color"
          value={sanitizeHexColor(color, '#000000')}
          onChange={(e) => onCommit(sanitizeHexColor(e.target.value, color))}
          aria-label={`${label} color picker`}
          className="h-7 w-8 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
        />
        <input
          data-testid={`${testId}-hex`}
          type="text"
          value={draft}
          maxLength={7}
          spellCheck={false}
          aria-label={`${label} hex value`}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitDraft();
              e.currentTarget.blur();
            }
          }}
          className="w-[78px] rounded border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-mono uppercase text-[#0F172A] tabular-nums focus:border-[#D97706] focus:bg-white focus:outline-none"
        />
      </div>
    </div>
  );
};

interface SmartSideGradientControlProps {
  id: string;
  sideLabel: 'CT' | 'T';
  topColor: string;
  bottomColor: string;
  currentAccent: string;
  onApplyGradient: (next: { top: string; bottom: string }) => void;
  onApplyAccent: (accentHex: string) => void;
  testId: string;
}

const SmartSideGradientControl: React.FC<SmartSideGradientControlProps> = ({
  id,
  sideLabel,
  topColor,
  bottomColor,
  currentAccent,
  onApplyGradient,
  onApplyAccent,
  testId,
}) => {
  const { t } = useTranslation();
  const derivedMid = useMemo(
    () => deriveSideGradientMiddleColor(topColor, bottomColor),
    [topColor, bottomColor],
  );
  const [draft, setDraft] = useState(derivedMid);

  useEffect(() => {
    setDraft(derivedMid);
  }, [derivedMid]);

  const preview = useMemo(() => calculateSmartSideGradient(derivedMid), [derivedMid]);

  const commitMiddle = (rawHex: string) => {
    const normalized = sanitizeHexColor(rawHex, derivedMid);
    const calc = calculateSmartSideGradient(normalized);
    setDraft(normalized);
    onApplyGradient({ top: calc.top, bottom: calc.bottom });
  };

  const handleTextChange = (raw: string) => {
    setDraft(raw);
    if (/^#?[0-9A-Fa-f]{6}$/.test(raw.trim())) {
      commitMiddle(raw);
    }
  };

  return (
    <div className="py-2.5 border-b border-slate-200 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <label
            htmlFor={id}
            className="block text-xs font-semibold text-[#0F172A] leading-tight"
          >
            {sideLabel} Smart Gradient Middle Color
          </label>
          <p className="text-[11px] text-[#64748B] leading-snug mt-0.5 truncate">
            Auto-calculates darkest Top &amp; brightest Bottom stops from one base color
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <input
            id={id}
            data-testid={`${testId}-picker`}
            type="color"
            value={derivedMid}
            onChange={(e) => commitMiddle(e.target.value)}
            aria-label={`${sideLabel} smart gradient middle color picker`}
            className="h-7 w-8 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
          />
          <input
            data-testid={`${testId}-hex`}
            type="text"
            value={draft}
            maxLength={7}
            spellCheck={false}
            aria-label={`${sideLabel} smart gradient middle hex`}
            onChange={(e) => handleTextChange(e.target.value)}
            onBlur={() => {
              const normalized = sanitizeHexColor(draft, derivedMid);
              setDraft(normalized);
              if (normalized !== derivedMid) {
                commitMiddle(normalized);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitMiddle(draft);
                e.currentTarget.blur();
              }
            }}
            className="w-[78px] rounded border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-mono uppercase text-[#0F172A] tabular-nums focus:border-[#D97706] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div
            style={{
              background: `linear-gradient(90deg, ${topColor} 0%, ${derivedMid} 50%, ${bottomColor} 100%)`,
            }}
            className="h-2.5 flex-1 rounded-sm border border-slate-200/80"
            title={`Top ${topColor} -> Mid ${derivedMid} -> Bottom ${bottomColor}`}
          />
          <span className="text-[10px] font-mono text-[#64748B] tabular-nums whitespace-nowrap shrink-0">
            Top {topColor} / Bot {bottomColor}
          </span>
        </div>

        {currentAccent !== preview.suggestedAccent && (
          <button
            type="button"
            data-testid={`${testId}-suggest-accent`}
            onClick={() => onApplyAccent(preview.suggestedAccent)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-[#0F172A] hover:bg-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title={`Set ${sideLabel} Text & Icon Accent to ${preview.suggestedAccent}`}
          >
            <span
              style={{ backgroundColor: preview.suggestedAccent }}
              className="h-2.5 w-2.5 rounded-xs border border-slate-300 shrink-0"
            />
            <span>{t('themeMatchAccent')}</span>
          </button>
        )}
      </div>
    </div>
  );
};

interface OpacityControlProps {
  id: string;
  label: string;
  hint: string;
  value: number;
  onChange: (pct: number) => void;
  testId: string;
}

const OpacitySliderControl: React.FC<OpacityControlProps> = ({
  id,
  label,
  hint,
  value,
  onChange,
  testId,
}) => {
  const safeVal = clampOpacityPct(value, 100);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[minmax(200px,1.2fr)_minmax(180px,1.4fr)_84px] items-center gap-3 py-2.5 border-b border-slate-100 last:border-b-0">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-xs font-semibold text-[#0F172A]">
          {label}
        </label>
        <p className="text-[11px] text-[#64748B] mt-0.5">{hint}</p>
      </div>

      <input
        id={id}
        data-testid={`${testId}-slider`}
        type="range"
        min={0}
        max={100}
        step={1}
        value={safeVal}
        onChange={(e) => onChange(clampOpacityPct(Number(e.target.value), safeVal))}
        className="w-full accent-[#D97706] cursor-pointer"
      />

      <div className="flex items-center justify-end gap-1">
        <input
          data-testid={`${testId}-input`}
          type="number"
          min={0}
          max={100}
          step={1}
          value={safeVal}
          aria-label={`${label} percentage`}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (Number.isFinite(parsed)) {
              onChange(clampOpacityPct(parsed, safeVal));
            }
          }}
          className="w-[58px] rounded border border-slate-300 bg-slate-50 px-2 py-1 text-right text-xs font-semibold text-[#0F172A] tabular-nums focus:border-[#D97706] focus:bg-white focus:outline-none"
        />
        <span className="text-xs font-semibold text-[#475569] tabular-nums">%</span>
      </div>
    </div>
  );
};

export const HudThemeColorsSection: React.FC<HudThemeColorsSectionProps> = ({
  value,
  onChange,
  sectionFilter = 'all',
}) => {
  const showColorControls = sectionFilter !== 'opacity';
  const showOpacityControls = sectionFilter !== 'colors';
  const { t } = useTranslation();
  const theme = useMemo(() => normalizeHudThemeConfig(value), [value]);
  const [previewTimerMode, setPreviewTimerMode] = useState<'normal' | 'warning' | 'bomb'>('normal');

  const patchTheme = (patch: Partial<HudThemeConfig>) => {
    onChange(normalizeHudThemeConfig({ ...theme, ...patch }));
  };

  const activePresetId = useMemo(() => {
    const keys = Object.keys(DEFAULT_HUD_THEME_CONFIG) as Array<keyof HudThemeConfig>;
    return (
      HUD_THEME_PRESETS.find((preset) =>
        keys.every((k) => preset.theme[k] === theme[k]),
      )?.id ?? null
    );
  }, [theme]);

  const ctGradient = resolveThemedSideVerticalGradient('CT', theme);
  const tGradient = resolveThemedSideVerticalGradient('T', theme);

  const previewClockStyle: React.CSSProperties =
    previewTimerMode === 'bomb'
      ? {
          backgroundColor: theme.bombActiveColor,
          color: '#FFFFFF',
        }
      : {
          backgroundColor: hexWithOpacityPct(
            theme.panelSurfaceColor,
            theme.scoreboardBgOpacity,
            1,
          ),
          color:
            previewTimerMode === 'warning' ? theme.timerWarningColor : theme.timerTextColor,
        };

  return (
    <section
      data-testid="theme-section-colors"
      className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-6"
    >
      {/* Header + Reset */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-base font-semibold text-[#0F172A]">
            {t('themeColorsTitle')}
          </h2>
          <p className="text-xs text-[#475569] mt-0.5">
            {t('themeColorsDesc')}
          </p>
        </div>

        <button
          type="button"
          data-testid="hud-theme-reset-btn"
          onClick={() => onChange({ ...DEFAULT_HUD_THEME_CONFIG })}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#475569]" />
          <span>{t('themeResetDefaults')}</span>
        </button>
      </div>

      {/* Presets Strip */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
            Broadcast Presets
          </span>
          <span className="text-[11px] text-[#64748B] tabular-nums">
            {activePresetId
              ? `Active: ${HUD_THEME_PRESETS.find((p) => p.id === activePresetId)?.name}`
              : 'Custom Palette'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {HUD_THEME_PRESETS.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`hud-theme-preset-${preset.id}`}
                onClick={() => onChange({ ...preset.theme })}
                className={`text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-[#D97706] bg-amber-50/50'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex h-2 w-full overflow-hidden rounded-sm mb-2">
                  <span
                    style={{ backgroundColor: preset.theme.ctBottomColor }}
                    className="flex-1"
                  />
                  <span
                    style={{ backgroundColor: preset.theme.mapScoreAccentColor }}
                    className="w-4"
                  />
                  <span
                    style={{ backgroundColor: preset.theme.tBottomColor }}
                    className="flex-1"
                  />
                </div>
                <div className="text-xs font-semibold text-[#0F172A] leading-tight">
                  {preset.name}
                </div>
                <div className="text-[10px] text-[#64748B] mt-0.5 line-clamp-2 leading-snug">
                  {preset.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Compact HUD Preview Canvas */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#475569]">
            <Eye className="w-3.5 h-3.5" />
            <span>{t('themePreviewTitle')}</span>
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
            {(
              [
                { id: 'normal', label: 'Normal Clock' },
                { id: 'warning', label: '<10s Warning' },
                { id: 'bomb', label: 'C4 Planted' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                data-testid={`hud-theme-preview-mode-${mode.id}`}
                onClick={() => setPreviewTimerMode(mode.id)}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  previewTimerMode === mode.id
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        <div
          data-testid="hud-theme-live-preview"
          style={{
            backgroundImage:
              'linear-gradient(135deg, #1E293B 25%, #0F172A 25%, #0F172A 50%, #1E293B 50%, #1E293B 75%, #0F172A 75%, #0F172A 100%)',
            backgroundSize: '28px 28px',
          }}
          className="relative overflow-hidden rounded-lg border border-slate-300 p-4 select-none"
        >
          <div
            data-testid="hud-theme-preview-master"
            style={{ opacity: theme.masterHudOpacity / 100 }}
            className="space-y-3"
          >
            {/* Preview Top Row: Map Header + Top Scoreboard + Players Alive */}
            <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr_140px] items-start gap-3">
              {/* Mini Map Header */}
              <div
                style={{
                  backgroundColor: hexWithOpacityPct(
                    theme.mapInfoBgColor,
                    theme.overlaysBgOpacity,
                  ),
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-white flex items-center justify-between gap-1.5"
              >
                <span className="truncate">Playing on Mirage</span>
                <span style={{ color: theme.mapInfoAccentColor }} className="shrink-0">
                  Decider
                </span>
              </div>

              {/* Mini Scoreboard */}
              <div className="mx-auto flex items-stretch h-9 w-full max-w-[440px] text-white font-bold text-xs">
                <div
                  style={{ background: ctGradient }}
                  className="flex-1 flex items-center justify-center uppercase tracking-wide px-2 truncate"
                >
                  CT SIDE
                </div>
                <div
                  style={{
                    backgroundColor: hexWithOpacityPct(
                      theme.panelSurfaceColor,
                      theme.scoreboardBgOpacity,
                      1,
                    ),
                  }}
                  className="w-9 flex items-center justify-center tabular-nums text-sm"
                >
                  11
                </div>
                <div
                  style={{
                    backgroundColor: hexWithOpacityPct(
                      theme.panelSurfaceColor,
                      theme.scoreboardBgOpacity,
                      1,
                    ),
                  }}
                  className="w-3.5 flex flex-col items-center justify-center gap-1"
                >
                  <span
                    style={{ backgroundColor: theme.mapScoreAccentColor }}
                    className="h-2.5 w-1.5 block"
                  />
                  <span className="h-2.5 w-1.5 block bg-white/15" />
                </div>
                <div
                  data-testid="hud-theme-preview-clock"
                  style={previewClockStyle}
                  className="w-16 flex items-center justify-center tabular-nums text-sm tracking-tight"
                >
                  {previewTimerMode === 'bomb'
                    ? 'C4'
                    : previewTimerMode === 'warning'
                    ? '0:07'
                    : '1:24'}
                </div>
                <div
                  style={{
                    backgroundColor: hexWithOpacityPct(
                      theme.panelSurfaceColor,
                      theme.scoreboardBgOpacity,
                      1,
                    ),
                  }}
                  className="w-3.5 flex flex-col items-center justify-center gap-1"
                >
                  <span className="h-2.5 w-1.5 block bg-white/15" />
                  <span className="h-2.5 w-1.5 block bg-white/15" />
                </div>
                <div
                  style={{
                    backgroundColor: hexWithOpacityPct(
                      theme.panelSurfaceColor,
                      theme.scoreboardBgOpacity,
                      1,
                    ),
                  }}
                  className="w-9 flex items-center justify-center tabular-nums text-sm"
                >
                  9
                </div>
                <div
                  style={{ background: tGradient }}
                  className="flex-1 flex items-center justify-center uppercase tracking-wide px-2 truncate"
                >
                  T SIDE
                </div>
              </div>

              {/* Mini Players Alive / Clutch */}
              <div
                style={{
                  backgroundColor: hexWithOpacityPct(
                    theme.panelSurfaceColor,
                    theme.overlaysBgOpacity,
                    1,
                  ),
                }}
                className="px-2 py-1 text-center text-white ml-auto w-full"
              >
                <div
                  style={{ color: theme.mapScoreAccentColor }}
                  className="text-[10px] font-semibold uppercase tracking-wide"
                >
                  Clutch Situation
                </div>
                <div className="flex items-center justify-center gap-2 text-sm font-bold tabular-nums leading-tight">
                  <span style={{ color: theme.ctAccentColor }}>1</span>
                  <span className="text-[10px] text-white/80">VS</span>
                  <span style={{ color: theme.tAccentColor }}>2</span>
                </div>
              </div>
            </div>

            {/* Preview Bottom Row: CT Card + Focused Card + T Card */}
            <div className="grid grid-cols-1 md:grid-cols-[240px_1fr_240px] items-end gap-3 pt-1">
              {/* CT Alive Card (Spectated + Damage Ghost + Money) */}
              <div
                style={{
                  backgroundColor: hexWithOpacityPct(theme.cardSurfaceColor, theme.sidebarsBgOpacity),
                  outline: `2px solid ${theme.focusBorderColor}`,
                }}
                className="overflow-hidden text-white"
              >
                <div className="relative h-5 bg-white/5 flex items-center justify-between px-2 text-[11px] font-bold">
                  <div
                    style={{ background: ctGradient, width: '64%' }}
                    className="absolute inset-y-0 left-0"
                  />
                  <div
                    style={{
                      backgroundColor: theme.damageColor,
                      left: '64%',
                      width: '18%',
                    }}
                    className="absolute inset-y-0"
                  />
                  <span className="relative z-10 tabular-nums">64</span>
                  <span className="relative z-10 truncate">s1mple</span>
                </div>
                <div className="flex items-center justify-between px-2 py-1 text-[11px]">
                  <span style={{ color: theme.moneyColor }} className="font-bold tabular-nums">
                    $4,750
                  </span>
                  <span className="text-white/75 tabular-nums">K 18 / D 11</span>
                </div>
              </div>

              {/* Focused Player Dock */}
              <div
                style={{
                  backgroundColor: hexWithOpacityPct(
                    theme.panelSurfaceColor,
                    theme.focusedCardBgOpacity,
                  ),
                }}
                className="mx-auto w-full max-w-[270px] px-3 py-1.5 text-white flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    style={{ backgroundColor: theme.ctAccentColor }}
                    className="h-6 w-1 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold uppercase truncate">s1mple</div>
                    <div
                      style={{ color: theme.ctAccentColor }}
                      className="text-[10px] font-semibold tabular-nums"
                    >
                      100 HP · AK-47
                    </div>
                  </div>
                </div>
                <span className="text-xs font-bold tabular-nums text-white/85">24 / 90</span>
              </div>

              {/* T Alive Card */}
              <div
                style={{
                  backgroundColor: hexWithOpacityPct(theme.cardSurfaceColor, theme.sidebarsBgOpacity),
                }}
                className="overflow-hidden text-white"
              >
                <div className="relative h-5 bg-white/5 flex items-center justify-between px-2 text-[11px] font-bold">
                  <div
                    style={{ background: tGradient, width: '100%' }}
                    className="absolute inset-y-0 right-0"
                  />
                  <span className="relative z-10 truncate">ZywOo</span>
                  <span className="relative z-10 tabular-nums">100</span>
                </div>
                <div className="flex items-center justify-between px-2 py-1 text-[11px]">
                  <span className="text-white/75 tabular-nums">K 16 / D 12</span>
                  <span style={{ color: theme.moneyColor }} className="font-bold tabular-nums">
                    $3,400
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Group 1: Team Side Colors (CT & T) */}
      {showColorControls && (
      <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
        <div className="rounded-lg border border-slate-200 p-4">
          <div className="flex items-center gap-2 pb-2 mb-1 border-b border-slate-200">
            <span
              style={{ background: ctGradient }}
              className="h-3.5 w-3.5 rounded-sm shrink-0"
            />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              {t('themeCtColorsTitle')}
            </h3>
          </div>
          <SmartSideGradientControl
            id="hud-color-ct-middle"
            sideLabel="CT"
            topColor={theme.ctTopColor}
            bottomColor={theme.ctBottomColor}
            currentAccent={theme.ctAccentColor}
            onApplyGradient={({ top, bottom }) =>
              patchTheme({ ctTopColor: top, ctBottomColor: bottom })
            }
            onApplyAccent={(accent) => patchTheme({ ctAccentColor: accent })}
            testId="hud-color-ct-middle"
          />
          <ColorSwatchControl
            id="hud-color-ct-top"
            label="CT Gradient Top"
            hint="Top stop of scoreboard wing, HP bar, bomb pips & timeout frame"
            color={theme.ctTopColor}
            onCommit={(hex) => patchTheme({ ctTopColor: hex })}
            testId="hud-color-ct-top"
          />
          <ColorSwatchControl
            id="hud-color-ct-bottom"
            label="CT Gradient Bottom"
            hint="Bottom gradient stop, minimap pointer & team logo fallback"
            color={theme.ctBottomColor}
            onCommit={(hex) => patchTheme({ ctBottomColor: hex })}
            testId="hud-color-ct-bottom"
          />
          <ColorSwatchControl
            id="hud-color-ct-accent"
            label="CT Text & Icon Accent"
            hint="Killfeed CT names, alive numerals, focused dock & timeout accent"
            color={theme.ctAccentColor}
            onCommit={(hex) => patchTheme({ ctAccentColor: hex })}
            testId="hud-color-ct-accent"
          />
        </div>

        <div className="rounded-lg border border-slate-200 p-4">
          <div className="flex items-center gap-2 pb-2 mb-1 border-b border-slate-200">
            <span
              style={{ background: tGradient }}
              className="h-3.5 w-3.5 rounded-sm shrink-0"
            />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              {t('themeTColorsTitle')}
            </h3>
          </div>
          <SmartSideGradientControl
            id="hud-color-t-middle"
            sideLabel="T"
            topColor={theme.tTopColor}
            bottomColor={theme.tBottomColor}
            currentAccent={theme.tAccentColor}
            onApplyGradient={({ top, bottom }) =>
              patchTheme({ tTopColor: top, tBottomColor: bottom })
            }
            onApplyAccent={(accent) => patchTheme({ tAccentColor: accent })}
            testId="hud-color-t-middle"
          />
          <ColorSwatchControl
            id="hud-color-t-top"
            label="T Gradient Top"
            hint="Top stop of scoreboard wing, HP bar, bomb pips & timeout frame"
            color={theme.tTopColor}
            onCommit={(hex) => patchTheme({ tTopColor: hex })}
            testId="hud-color-t-top"
          />
          <ColorSwatchControl
            id="hud-color-t-bottom"
            label="T Gradient Bottom"
            hint="Bottom gradient stop, minimap pointer & team logo fallback"
            color={theme.tBottomColor}
            onCommit={(hex) => patchTheme({ tBottomColor: hex })}
            testId="hud-color-t-bottom"
          />
          <ColorSwatchControl
            id="hud-color-t-accent"
            label="T Text & Icon Accent"
            hint="Killfeed T names, alive numerals, lower-third highlight & timeout accent"
            color={theme.tAccentColor}
            onCommit={(hex) => patchTheme({ tAccentColor: hex })}
            testId="hud-color-t-accent"
          />
        </div>
      </div>

      {/* Group 2: HUD Accents, Clock/Bomb & Panel Surfaces */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Map Score & Map Info */}
        <div className="rounded-lg border border-slate-200 p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] pb-2 mb-1 border-b border-slate-200">
            {t('themeMapScoreTitle')}
          </h3>
          <ColorSwatchControl
            id="hud-color-map-score-accent"
            label="Map Score & Clutch Accent"
            hint="Vertical series pips, trophy badge, Clutch header & Pause bug"
            color={theme.mapScoreAccentColor}
            onCommit={(hex) => patchTheme({ mapScoreAccentColor: hex })}
            testId="hud-color-map-score-accent"
          />
          <ColorSwatchControl
            id="hud-color-map-info-bg"
            label="Map Info Bar & Row Base"
            hint="Top-left radar header bar, map tag pill & decider badge"
            color={theme.mapInfoBgColor}
            onCommit={(hex) => patchTheme({ mapInfoBgColor: hex })}
            testId="hud-color-map-info-bg"
          />
          <ColorSwatchControl
            id="hud-color-map-info-accent"
            label="Map Info & Radar Accent"
            hint="Decider header highlight & minimap reveal blade accent"
            color={theme.mapInfoAccentColor}
            onCommit={(hex) => patchTheme({ mapInfoAccentColor: hex })}
            testId="hud-color-map-info-accent"
          />
        </div>

        {/* Timer & Bomb */}
        <div className="rounded-lg border border-slate-200 p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] pb-2 mb-1 border-b border-slate-200">
            {t('themeClockBombTitle')}
          </h3>
          <ColorSwatchControl
            id="hud-color-timer-text"
            label="Round Timer Numerals"
            hint="Standard countdown numerals inside top scoreboard clock"
            color={theme.timerTextColor}
            onCommit={(hex) => patchTheme({ timerTextColor: hex })}
            testId="hud-color-timer-text"
          />
          <ColorSwatchControl
            id="hud-color-timer-warning"
            label="<10s Timer Warning Color"
            hint="Low-time critical countdown tint below 10 seconds"
            color={theme.timerWarningColor}
            onCommit={(hex) => patchTheme({ timerWarningColor: hex })}
            testId="hud-color-timer-warning"
          />
          <ColorSwatchControl
            id="hud-color-bomb-active"
            label="Bomb Planted / Exploded Box"
            hint="Solid center scoreboard cell fill when C4 is active or detonated"
            color={theme.bombActiveColor}
            onCommit={(hex) => patchTheme({ bombActiveColor: hex })}
            testId="hud-color-bomb-active"
          />
        </div>

        {/* Economy, Damage & Panel Surfaces */}
        <div className="rounded-lg border border-slate-200 p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] pb-2 mb-1 border-b border-slate-200">
            {t('themeCombatSurfacesTitle')}
          </h3>
          <ColorSwatchControl
            id="hud-color-money"
            label="Player Cash & Economy"
            hint="Sidebar cash values & freezetime equip/loss figures"
            color={theme.moneyColor}
            onCommit={(hex) => patchTheme({ moneyColor: hex })}
            testId="hud-color-money"
          />
          <ColorSwatchControl
            id="hud-color-damage"
            label="Lost-HP Damage Wipe"
            hint="Delayed 1s red damage ghost bar on sidebar player cards"
            color={theme.damageColor}
            onCommit={(hex) => patchTheme({ damageColor: hex })}
            testId="hud-color-damage"
          />
          <ColorSwatchControl
            id="hud-color-focus-border"
            label="Spectated Card Border"
            hint="Outline around the currently observed sidebar player card"
            color={theme.focusBorderColor}
            onCommit={(hex) => patchTheme({ focusBorderColor: hex })}
            testId="hud-color-focus-border"
          />
          <ColorSwatchControl
            id="hud-color-card-surface"
            label="Player Card Backdrop"
            hint="Base fill behind side cards, sponsor strip & vs-scores"
            color={theme.cardSurfaceColor}
            onCommit={(hex) => patchTheme({ cardSurfaceColor: hex })}
            testId="hud-color-card-surface"
          />
          <ColorSwatchControl
            id="hud-color-panel-surface"
            label="Scoreboard & Dock Surface"
            hint="Backing fill for score cells, focused dock & tactical overlays"
            color={theme.panelSurfaceColor}
            onCommit={(hex) => patchTheme({ panelSurfaceColor: hex })}
            testId="hud-color-panel-surface"
          />
        </div>
      </div>
      </>
      )}

      {/* Group 3: Opacity Controls */}
      {showOpacityControls && (
      <div className="rounded-lg border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-2 pb-2 mb-1 border-b border-slate-200">
          <div className="flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-[#D97706]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              {t('themeOpacityTitle')}
            </h3>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
            <Layers className="w-3 h-3" />
            <span>Text &amp; player icons stay crisp when panel backgrounds fade</span>
          </span>
        </div>

        <OpacitySliderControl
          id="hud-opacity-master"
          label="Master In-Game HUD Opacity"
          hint="Global transparency multiplier across the entire /hud scene"
          value={theme.masterHudOpacity}
          onChange={(pct) => patchTheme({ masterHudOpacity: pct })}
          testId="hud-opacity-master"
        />
        <OpacitySliderControl
          id="hud-opacity-scoreboard"
          label="Top Scoreboard Background Opacity"
          hint="Controls round score boxes, timer backdrop, eyebrow bar (80% base) & bomb bars"
          value={theme.scoreboardBgOpacity}
          onChange={(pct) => patchTheme({ scoreboardBgOpacity: pct })}
          testId="hud-opacity-scoreboard"
        />
        <OpacitySliderControl
          id="hud-opacity-sidebars"
          label="Side Player Cards Opacity"
          hint="Controls alive/dead card backgrounds and team utility bar headers"
          value={theme.sidebarsBgOpacity}
          onChange={(pct) => patchTheme({ sidebarsBgOpacity: pct })}
          testId="hud-opacity-sidebars"
        />
        <OpacitySliderControl
          id="hud-opacity-focused"
          label="Focused Player & Sponsor Dock Opacity"
          hint="Controls bottom-center spectated player L-frame & sponsor plate"
          value={theme.focusedCardBgOpacity}
          onChange={(pct) => patchTheme({ focusedCardBgOpacity: pct })}
          testId="hud-opacity-focused"
        />
        <OpacitySliderControl
          id="hud-opacity-overlays"
          label="Tactical Overlays Background Opacity"
          hint="Controls map info bar, series map stack, players alive, economy & timeout panels"
          value={theme.overlaysBgOpacity}
          onChange={(pct) => patchTheme({ overlaysBgOpacity: pct })}
          testId="hud-opacity-overlays"
        />
      </div>
      )}
    </section>
  );
};
