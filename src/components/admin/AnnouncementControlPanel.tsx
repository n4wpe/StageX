import React, { useEffect, useState } from 'react';
import { Check, Megaphone, Radio, RotateCcw, Send, Sparkles } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { AnnouncementConfig } from '../../types/stagex';
import {
  ANNOUNCEMENT_PRESETS,
  DEFAULT_ANNOUNCEMENT_CONFIG,
  sanitizeAnnouncementConfig,
} from '../../utils/defaultData';
import { HudCanvas } from '../hud/HudCanvas';

export function AnnouncementControlPanel() {
  const { ui, tr } = useUiTranslation();
  const {
    sceneSettings,
    updateSceneSettings,
    saveAllSettingsNow,
    activeScene,
    setActiveScene,
  } = useStageX();

  const currentLive = sanitizeAnnouncementConfig(sceneSettings.announcement);

  const [draft, setDraft] = useState<AnnouncementConfig>(currentLive);
  const [pushState, setPushState] = useState<'IDLE' | 'PUSHING' | 'PUSHED'>('IDLE');

  useEffect(() => {
    setDraft(sanitizeAnnouncementConfig(sceneSettings.announcement));
  }, [sceneSettings.announcement?.headline, sceneSettings.announcement?.body]);

  useEffect(() => {
    if (pushState !== 'PUSHED') return undefined;
    const id = window.setTimeout(() => setPushState('IDLE'), 2200);
    return () => window.clearTimeout(id);
  }, [pushState]);

  const hasUnsavedChanges =
    draft.headline !== currentLive.headline || draft.body !== currentLive.body;

  const isAnnouncementOnAir = activeScene === 'ANNOUNCEMENT';

  const commitAnnouncement = async (nextConfig: AnnouncementConfig) => {
    const sanitized = sanitizeAnnouncementConfig({
      ...nextConfig,
      updatedAtMs: Date.now(),
    });
    setPushState('PUSHING');
    setDraft(sanitized);
    updateSceneSettings({ announcement: sanitized });
    await saveAllSettingsNow({
      sceneSettings: {
        ...sceneSettings,
        announcement: sanitized,
      },
    });
    setPushState('PUSHED');
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = ANNOUNCEMENT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      headline: preset.headline,
      body: preset.body,
    }));
    setPushState('IDLE');
  };

  const handleClearReset = async () => {
    await commitAnnouncement(DEFAULT_ANNOUNCEMENT_CONFIG);
  };

  const handleGoLiveWithAnnouncement = async () => {
    if (hasUnsavedChanges) {
      await commitAnnouncement(draft);
    }
    setActiveScene('ANNOUNCEMENT');
  };

  return (
    <div
      data-testid="director-deck-announcement"
      className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-start"
    >
      {/* Left: Streamlined Headline & Body Editor */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-[8px] bg-[#030918] text-[#FFE314] flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
                {ui.director.announcementTitle}
              </h2>
              <p className="text-xs text-[#475569]">
                {tr(
                  'Clean full-screen broadcast background typography — Headline & Body only.',
                  '简洁全屏公告排版画面 — 仅显示主标题与公告正文。',
                )}
              </p>
            </div>
          </div>

          <span
            data-testid="announcement-air-status"
            className={`px-2.5 py-1 rounded-md text-[11px] font-mono-tabular font-bold uppercase ${
              isAnnouncementOnAir
                ? 'bg-amber-100 text-[#B45309] border border-amber-300'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            {isAnnouncementOnAir ? tr('ON AIR · /HUD', '播出中 · /HUD') : tr('STANDBY', '待机')}
          </span>
        </div>

        {/* Quick-Fill Preset Chips */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#475569]">
            <Sparkles className="w-3.5 h-3.5 text-[#D97706]" />
            <span>{tr('Quick-Fill Presets', '快捷预设模板')}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ANNOUNCEMENT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`announcement-preset-${preset.id}`}
                onClick={() => handleApplyPreset(preset.id)}
                className="px-3 py-1.5 rounded-[8px] border border-slate-200 bg-[#F8FAFC] hover:bg-[#030918] hover:text-[#FFE314] hover:border-[#030918] text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Editable Fields: Headline & Body Only */}
        <div className="space-y-3.5">
          <div>
            <label
              htmlFor="announcement-headline-input"
              className="block text-xs font-semibold text-[#475569] uppercase tracking-wider mb-1"
            >
              {tr('Main Headline', '主标题')}
            </label>
            <input
              id="announcement-headline-input"
              data-testid="announcement-headline-input"
              type="text"
              maxLength={140}
              value={draft.headline}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, headline: e.target.value }));
                setPushState('IDLE');
              }}
              placeholder={tr('TOURNAMENT BROADCAST UPDATE', '赛事直播公告')}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="announcement-body-input"
                className="block text-xs font-semibold text-[#475569] uppercase tracking-wider"
              >
                {tr('Announcement Body (Auto-Scales on 1920×1080)', '公告正文（1920×1080 自动缩放适配）')}
              </label>
              <span className="text-[11px] font-mono-tabular text-slate-400">
                {draft.body.length}/900
              </span>
            </div>
            <textarea
              id="announcement-body-input"
              data-testid="announcement-body-input"
              rows={5}
              maxLength={900}
              value={draft.body}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, body: e.target.value }));
                setPushState('IDLE');
              }}
              placeholder={tr(
                'Enter official tournament ruling, schedule update, or broadcast message...',
                '输入官方赛事裁定、赛程变更或直播通知内容…',
              )}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm text-[#0F172A] leading-relaxed focus:outline-none focus:border-[#0284C7] resize-y"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200">
          <button
            type="button"
            data-testid="announcement-reset-btn"
            onClick={() => void handleClearReset()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[8px] border border-slate-300 bg-[#F8FAFC] hover:bg-slate-200 text-xs font-bold text-slate-700 uppercase tracking-wider transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr('Clear / Reset', '清空 / 重置')}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="announcement-push-btn"
              disabled={pushState === 'PUSHING'}
              onClick={() => void commitAnnouncement(draft)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                pushState === 'PUSHED'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#030918] hover:bg-[#0D1C3D] text-[#FFE314]'
              }`}
            >
              {pushState === 'PUSHED' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {pushState === 'PUSHING'
                  ? tr('Syncing...', '同步中…')
                  : pushState === 'PUSHED'
                  ? tr('Synced to OBS', '已同步至 OBS')
                  : tr('Push / Update Announcement', '推送 / 更新公告')}
              </span>
            </button>

            <button
              type="button"
              data-testid="announcement-go-live-btn"
              onClick={() => void handleGoLiveWithAnnouncement()}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                isAnnouncementOnAir
                  ? 'bg-amber-100 border border-amber-400 text-[#B45309]'
                  : 'bg-[#D97706] hover:bg-[#B45309] text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>
                {isAnnouncementOnAir
                  ? tr('Live on /hud', '正在 /hud 播出')
                  : tr('Cut Announcement Live', '切换至公告画面')}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Right: Live 1920x1080 Broadcast Monitor */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-[12px] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
              {tr('Live Broadcast Preview · Announcement', '直播预览 · 公告画面')}
            </h3>
            <p className="text-[11px] text-[#475569]">
              {hasUnsavedChanges
                ? tr(
                    'Unpushed edits in form — click Push / Update Announcement to sync /hud?obs=true.',
                    '表单有未推送的修改 — 点击“推送 / 更新公告”同步至 /hud?obs=true。',
                  )
                : tr(
                    'Synced with /hud?obs=true (1920×1080).',
                    '已与 /hud?obs=true（1920×1080）同步。',
                  )}
            </p>
          </div>
        </div>

        <div
          data-testid="announcement-preview-frame"
          className="border border-slate-300 rounded-[10px] overflow-hidden bg-[#030918]"
        >
          <HudCanvas embedded backdrop="STUDIO_DARK" sceneOverride="ANNOUNCEMENT" />
        </div>
      </section>
    </div>
  );
}
