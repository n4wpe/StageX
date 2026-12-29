import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useUiTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';

import type { OverlayFlags } from '../../types/stagex';

interface HudDisplayOptionsPanelProps {
  compact?: boolean;
  testIdPrefix?: string;
  values?: Partial<OverlayFlags>;
  onChange?: (patch: Partial<OverlayFlags>) => void;
}

export function HudDisplayOptionsPanel({
  compact = false,
  testIdPrefix = 'match-',
  values,
  onChange,
}: HudDisplayOptionsPanelProps) {
  const { overlayFlags: liveOverlayFlags, updateOverlayFlags: liveUpdateOverlayFlags } = useStageX();
  const overlayFlags = values ? { ...liveOverlayFlags, ...values } : liveOverlayFlags;
  const updateOverlayFlags = onChange ?? liveUpdateOverlayFlags;
  const { ui, tr } = useUiTranslation();
  const hd = ui.hudDisplay;

  const mapsTestIdPrefix = testIdPrefix === 'match-' ? 'maps-panel-logo-mode-' : `${testIdPrefix}maps-panel-logo-mode-`;

  const controls = (
    <div className={compact ? 'space-y-3' : 'grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4'}>
      {/* Minimap Mode */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <span className="block text-xs font-medium text-[#0F172A]">{hd.minimapMode}</span>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { id: 'CUSTOM', label: hd.customMinimap },
              { id: 'CUTOUT', label: hd.cutout },
            ] as const
          ).map((opt) => {
            const active = (overlayFlags.minimapMode ?? 'CUSTOM') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testIdPrefix}minimap-mode-${opt.id.toLowerCase()}`}
                onClick={() => updateOverlayFlags({ minimapMode: opt.id })}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Radar Dynamic Auto-Zoom */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-medium text-[#0F172A]">
              {hd.radarAutoZoom}
            </span>
            {!compact && (
              <span className="block text-[11px] text-slate-500 mt-0.5">
                {hd.radarAutoZoomHint}
              </span>
            )}
          </div>
          {Boolean(overlayFlags.radarAutoZoom) && (overlayFlags.minimapMode ?? 'CUSTOM') === 'CUSTOM' && (
            <span className="font-mono-tabular text-[11px] font-bold text-[#0284C7]">
              {(overlayFlags.radarAutoZoomMax ?? 1.85).toFixed(2)}x
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { value: false, id: 'off', label: ui.common.off },
              { value: true, id: 'on', label: ui.common.on },
            ] as const
          ).map((opt) => {
            const active = Boolean(overlayFlags.radarAutoZoom) === opt.value;
            const disabled = (overlayFlags.minimapMode ?? 'CUSTOM') === 'CUTOUT';
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                data-testid={`${testIdPrefix}radar-auto-zoom-${opt.id}`}
                onClick={() => updateOverlayFlags({ radarAutoZoom: opt.value })}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        {Boolean(overlayFlags.radarAutoZoom) && (overlayFlags.minimapMode ?? 'CUSTOM') === 'CUSTOM' && (
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-50 border border-slate-200 rounded-lg">
            {[
              { value: 1.5, label: hd.zoomSubtle },
              { value: 1.85, label: hd.zoomPro },
              { value: 2.2, label: hd.zoomTight },
            ].map((preset) => {
              const currentMax = overlayFlags.radarAutoZoomMax ?? 1.85;
              const active = Math.abs(currentMax - preset.value) < 0.05;
              return (
                <button
                  key={preset.value}
                  type="button"
                  data-testid={`${testIdPrefix}radar-auto-zoom-max-${preset.value}`}
                  onClick={() => updateOverlayFlags({ radarAutoZoomMax: preset.value })}
                  className={`py-1 px-1.5 rounded text-[11px] font-mono-tabular font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0F172A] text-white'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Scoreboard Team Name Wing */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <div>
          <span className="block text-xs font-medium text-[#0F172A]">{hd.scoreboardWing}</span>
          {!compact && <span className="block text-[11px] text-slate-500 mt-0.5">{hd.scoreboardWingHint}</span>}
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { value: false, id: 'auto', label: hd.autoNameTag },
              { value: true, id: 'no-tag', label: hd.noTagFullName },
            ] as const
          ).map((opt) => {
            const active = Boolean(overlayFlags.scoreboardNoTagMode) === opt.value;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testIdPrefix}scoreboard-wing-${opt.id}`}
                onClick={() => updateOverlayFlags({ scoreboardNoTagMode: opt.value })}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors truncate cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
                title={opt.label}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1v1 Auto-Switch Mode */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <div>
          <span className="block text-xs font-medium text-[#0F172A]">{hd.auto1v1Mode}</span>
          {!compact && (
            <span className="block text-[11px] text-slate-500 mt-0.5">
              {hd.auto1v1ModeHint}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { value: true, id: 'on', label: ui.common.on },
              { value: false, id: 'off', label: ui.common.off },
            ] as const
          ).map((opt) => {
            const active = (overlayFlags.auto1v1Mode ?? true) === opt.value;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testIdPrefix}auto-1v1-mode-${opt.id}`}
                onClick={() => updateOverlayFlags({ auto1v1Mode: opt.value })}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Killfeed Team Tags */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <div>
          <span className="block text-xs font-medium text-[#0F172A]">{hd.killfeedTags}</span>
          {!compact && <span className="block text-[11px] text-slate-500 mt-0.5">{hd.killfeedTagsHint}</span>}
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { value: true, id: 'show', label: hd.showTeamTags },
              { value: false, id: 'hide', label: hd.namesOnly },
            ] as const
          ).map((opt) => {
            const active = (overlayFlags.showKillfeedTeamTags ?? true) === opt.value;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testIdPrefix}killfeed-tags-${opt.id}`}
                onClick={() => updateOverlayFlags({ showKillfeedTeamTags: opt.value })}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Player Sidebar Style */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <div>
          <span className="block text-xs font-medium text-[#0F172A]">
            {tr('Player Sidebar Style', '侧边栏样式')}
          </span>
          {!compact && (
            <span className="block text-[11px] text-slate-500 mt-0.5">
              {tr(
                'Choose full-size sidebars with avatars or compact sidebars without avatars.',
                '选择带头像的标准侧边栏或不带头像的紧凑侧边栏。',
              )}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { id: 'STANDARD', label: tr('Standard (With Avatars)', '标准（带头像）') },
              { id: 'COMPACT', label: tr('Compact (No Avatars)', '紧凑（无头像）') },
            ] as const
          ).map((opt) => {
            const active = (overlayFlags.sidebarStyle ?? 'STANDARD') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testIdPrefix}sidebar-style-${opt.id.toLowerCase()}`}
                onClick={() => updateOverlayFlags({ sidebarStyle: opt.id })}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors truncate cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
                title={opt.label}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Player Avatar Placeholder */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <div>
          <span className="block text-xs font-medium text-[#0F172A]">{hd.avatarPlaceholder}</span>
          {!compact && <span className="block text-[11px] text-slate-500 mt-0.5">{hd.avatarPlaceholderHint}</span>}
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { id: 'SILHOUETTE', label: hd.silhouette },
              { id: 'TEAM_LOGO', label: hd.teamLogoAccent },
            ] as const
          ).map((opt) => {
            const active = (overlayFlags.playerAvatarFallback ?? 'SILHOUETTE') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testIdPrefix}avatar-fallback-${opt.id.toLowerCase()}`}
                onClick={() => updateOverlayFlags({ playerAvatarFallback: opt.id })}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors truncate cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
                title={opt.label}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cam Placeholder Fallback */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <div>
          <span className="block text-xs font-medium text-[#0F172A]">{hd.camPlaceholder}</span>
          {!compact && <span className="block text-[11px] text-slate-500 mt-0.5">{hd.camPlaceholderHint}</span>}
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { id: 'SILHOUETTE', label: hd.silhouette },
              { id: 'TEAM_LOGO', label: hd.teamLogo },
              { id: 'TRANSPARENT', label: hd.transparent },
            ] as const
          ).map((opt) => {
            const active = (overlayFlags.focusedPlaceholderFallback ?? 'SILHOUETTE') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testIdPrefix}focused-fallback-${opt.id.toLowerCase()}`}
                onClick={() => updateOverlayFlags({ focusedPlaceholderFallback: opt.id })}
                className={`py-1.5 px-1.5 rounded-md text-xs font-semibold transition-colors truncate cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
                title={opt.label}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Maps Panel Logo Mode */}
      <div className={compact ? 'pt-2 border-t border-slate-200 space-y-2' : 'space-y-1.5'}>
        <div>
          <span className="block text-xs font-medium text-[#0F172A]">{hd.mapsPanelLogos}</span>
          {!compact && <span className="block text-[11px] text-slate-500 mt-0.5">{hd.mapsPanelLogosHint}</span>}
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100/80 border border-slate-200 rounded-lg">
          {(
            [
              { value: 'ORIGINAL', label: hd.logoOriginal },
              { value: 'MONO_WHITE', label: hd.logoWhite },
              { value: 'MONO_BLACK', label: hd.logoBlack },
            ] as const
          ).map((opt) => {
            const active = (overlayFlags.mapsPanelLogoMode ?? 'ORIGINAL') === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`${mapsTestIdPrefix}${opt.value.toLowerCase()}`}
                onClick={() => updateOverlayFlags({ mapsPanelLogoMode: opt.value })}
                className={`py-1.5 px-1.5 rounded-md text-xs font-semibold transition-colors truncate cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
                title={opt.label}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (compact) {
    return controls;
  }

  return (
    <section
      data-testid="settings-hud-display-section"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
    >
      <div className="flex items-start gap-2.5">
        <SlidersHorizontal className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">{hd.cardTitle}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{hd.cardSubtitle}</p>
        </div>
      </div>
      {controls}
    </section>
  );
}
