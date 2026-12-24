import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Flame,
  Loader2,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { LogoColorMode } from '../../types/stagex';
import { normalizeChromaKeyConfig } from '../../utils/chromaKey';
import {
  DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG,
  DEFAULT_ON_FIRE_VIDEO_FILENAME,
  DEFAULT_ON_FIRE_VIDEO_URL,
  DEFAULT_ON_FIRE_YOUTUBE_URL,
} from '../../utils/defaultData';
import {
  LOGO_COLOR_MODE_OPTIONS,
  normalizeLogoColorMode,
  resolveTeamLogoBgColor,
} from '../../utils/logoColorMode';
import { uploadAssetToServer } from '../../utils/mediaUpload';
import {
  buildCanonicalYouTubeUrl,
  convertYouTubeToVideo,
  isYouTubeUrl,
} from '../../utils/youtubeAudio';
import { ChromaKeyControlsPanel } from './ChromaKeyControlsPanel';
import { DraftInput } from '../shared/DraftInput';
import { TeamLogo } from '../shared/TeamLogo';

export function LabelTeamStylesSection() {
  const {
    tournament,
    teams,
    matchConfig,
    hydratedTeamA,
    hydratedTeamB,
    branding,
    updateBranding,
    upsertTeam,
    saveAllSettingsNow,
    socketUrl,
  } = useStageX();
  const { ui, tr } = useUiTranslation();

  const onFireFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isFetchingOnFireYt, setIsFetchingOnFireYt] = useState(false);
  const [isUploadingOnFireFile, setIsUploadingOnFireFile] = useState(false);
  const [onFireStatusMsg, setOnFireStatusMsg] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [saveState, setSaveState] = useState<'IDLE' | 'SAVING' | 'SAVED'>('IDLE');

  useEffect(() => {
    if (saveState !== 'SAVED') return;
    const id = window.setTimeout(() => setSaveState('IDLE'), 2500);
    return () => window.clearTimeout(id);
  }, [saveState]);

  const markDirtyBranding = (patch: Parameters<typeof updateBranding>[0]) => {
    updateBranding(patch);
    setHasUnsaved(true);
    setSaveState('IDLE');
  };

  const handleSaveStyles = async () => {
    setSaveState('SAVING');
    await saveAllSettingsNow({ branding });
    setHasUnsaved(false);
    setSaveState('SAVED');
  };

  const handleFetchOnFireYouTube = async (overrideUrl?: string) => {
    const rawCandidate = (
      overrideUrl ??
      branding.onFireYoutubeUrl ??
      DEFAULT_ON_FIRE_YOUTUBE_URL
    ).trim();
    if (!isYouTubeUrl(rawCandidate)) {
      setOnFireStatusMsg({
        type: 'error',
        text: 'Enter a valid youtube.com or youtu.be URL for the ON FIRE effect video.',
      });
      return;
    }

    setIsFetchingOnFireYt(true);
    setOnFireStatusMsg(null);
    const res = await convertYouTubeToVideo(rawCandidate, socketUrl);
    setIsFetchingOnFireYt(false);

    if (!res.ok) {
      setOnFireStatusMsg({ type: 'error', text: res.error });
      return;
    }

    const canonical = buildCanonicalYouTubeUrl(rawCandidate) ?? rawCandidate;
    const nextBranding = {
      ...branding,
      onFireYoutubeUrl: canonical,
      onFireVideoUrl: res.url,
      onFireVideoFileName: res.filename || res.title,
      onFireChromaKey: normalizeChromaKeyConfig(branding.onFireChromaKey, true),
    };
    updateBranding(nextBranding);
    await saveAllSettingsNow({ branding: nextBranding });
    setHasUnsaved(false);
    setSaveState('SAVED');
    setOnFireStatusMsg({
      type: 'info',
      text: `Loaded "${res.title}" (${res.filename || res.url}) with chroma key active.`,
    });
  };

  const handleOnFireFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isSupported =
      file.type.startsWith('video/') ||
      file.type === 'image/gif' ||
      /\.(mp4|webm|mov|m4v|gif)$/i.test(file.name);
    if (!isSupported) {
      setOnFireStatusMsg({
        type: 'error',
        text: 'Unsupported file format. Upload an MP4, WEBM, MOV, M4V, or GIF ON FIRE loop.',
      });
      return;
    }

    setIsUploadingOnFireFile(true);
    setOnFireStatusMsg(null);
    try {
      const uploadedUrl = await uploadAssetToServer(file, file.name);
      const nextBranding = {
        ...branding,
        onFireVideoUrl: uploadedUrl,
        onFireVideoFileName: file.name,
        onFireChromaKey: normalizeChromaKeyConfig(branding.onFireChromaKey, true),
      };
      updateBranding(nextBranding);
      await saveAllSettingsNow({ branding: nextBranding });
      setHasUnsaved(false);
      setSaveState('SAVED');
      setOnFireStatusMsg({
        type: 'info',
        text: `Uploaded "${file.name}" to ${uploadedUrl} — live on Team Logo Headers.`,
      });
    } catch (err) {
      setOnFireStatusMsg({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : 'Failed to upload ON FIRE effect video to server.',
      });
    } finally {
      setIsUploadingOnFireFile(false);
    }
  };

  return (
    <section
      data-testid="theme-section-identity"
      className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#0F172A]">
            {ui.theme.identityTitle}
          </h2>
          <p className="text-xs text-[#475569] mt-0.5">
            {tr(
              'Configure tournament titles, stage subtitles, right-rail labels, B-roll credits, and active matchup logo backdrops.',
              '配置赛事标题、阶段副标题、右侧边栏标签、过场署名以及当前对阵战队徽标底色。',
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {hasUnsaved && saveState !== 'SAVED' && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-xs font-semibold text-[#B45309]">
              {tr('Unsaved Changes', '有未保存更改')}
            </span>
          )}
          {saveState === 'SAVED' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-xs font-semibold text-emerald-700">
              <Check className="w-3.5 h-3.5" />
              <span>{ui.common.saved}</span>
            </span>
          )}
          <button
            type="button"
            data-testid="match-styles-save-btn"
            onClick={() => void handleSaveStyles()}
            disabled={saveState === 'SAVING'}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saveState === 'SAVING' ? ui.common.loading : ui.common.save}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
        <div>
          <label htmlFor="theme-brand-title" className="block text-xs font-medium text-[#475569] mb-1">
            {tr('Tournament Title', '赛事标题')}
          </label>
          <DraftInput
            id="theme-brand-title"
            type="text"
            value={branding.tournamentTitle}
            onValueChange={(val) => markDirtyBranding({ tournamentTitle: val })}
            className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
          />
        </div>

        <div>
          <label htmlFor="theme-brand-stage" className="block text-xs font-medium text-[#475569] mb-1">
            {tr('Season / Stage Subtitle', '赛季 / 阶段副标题')}
          </label>
          <DraftInput
            id="theme-brand-stage"
            type="text"
            value={branding.stageSubtitle}
            onValueChange={(val) => markDirtyBranding({ stageSubtitle: val })}
            className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
          />
        </div>

        <div>
          <label htmlFor="theme-brand-sponsor" className="block text-xs font-medium text-[#475569] mb-1">
            {tr('Sponsor Name', '赞助商名称')}
          </label>
          <DraftInput
            id="theme-brand-sponsor"
            type="text"
            value={branding.sponsorName}
            onValueChange={(val) => markDirtyBranding({ sponsorName: val })}
            className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
          />
        </div>

        <div>
          <label htmlFor="theme-brand-broll" className="block text-xs font-medium text-[#475569] mb-1">
            {tr('B-Roll Credit Caption Overlay', '过场画面署名文字')}
          </label>
          <DraftInput
            id="theme-brand-broll"
            type="text"
            value={branding.brollCredit}
            onValueChange={(val) => markDirtyBranding({ brollCredit: val })}
            className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="theme-panel-season" className="block text-xs font-medium text-[#475569] mb-1">
            {tr('Tourney Panel Season Label (Right Rail Top)', '赛事面板赛季标签（右侧边栏顶部）')}
          </label>
          <DraftInput
            id="theme-panel-season"
            data-testid="theme-tourney-panel-season-input"
            type="text"
            placeholder={branding.stageSubtitle || tournament.season || 'SEASON 1 / FALL 2026'}
            value={branding.tourneyPanelSeasonLabel ?? ''}
            onValueChange={(val) => markDirtyBranding({ tourneyPanelSeasonLabel: val })}
            className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="theme-panel-title" className="block text-xs font-medium text-[#475569] mb-1">
            {tr('Tourney Panel Tournament Label (Right Rail Middle)', '赛事面板名称标签（右侧边栏中部）')}
          </label>
          <DraftInput
            id="theme-panel-title"
            data-testid="theme-tourney-panel-title-input"
            type="text"
            placeholder={branding.tournamentTitle || tournament.name || 'STAGEX CHAMPIONSHIP'}
            value={branding.tourneyPanelTournamentLabel ?? ''}
            onValueChange={(val) => markDirtyBranding({ tourneyPanelTournamentLabel: val })}
            className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
          />
        </div>
      </div>

      {/* Active Team A & Team B: Solid Team Logo Accent Background Color + 3-Mode Logo Tint */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
        {[
          {
            key: 'teamA',
            label: tr('Team A Logo Accent Background & Tint', 'A 队徽标背景色与着色模式'),
            team: teams.find((t) => t.id === matchConfig.teamAId) ?? hydratedTeamA.meta,
            fallbackHex: '#00D2FF',
          },
          {
            key: 'teamB',
            label: tr('Team B Logo Accent Background & Tint', 'B 队徽标背景色与着色模式'),
            team: teams.find((t) => t.id === matchConfig.teamBId) ?? hydratedTeamB.meta,
            fallbackHex: '#FFB800',
          },
        ].map(({ key, label, team, fallbackHex }) => {
          const currentBg = resolveTeamLogoBgColor(team, fallbackHex);
          const currentMode = normalizeLogoColorMode(team.logoColorMode);
          const isEditableTeam = teams.some((t) => t.id === team.id);

          return (
            <div
              key={key}
              data-testid={`theme-${key}-logo-style-card`}
              className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    style={{ backgroundColor: currentBg }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[7px] p-1.5 shadow"
                  >
                    <TeamLogo team={team} size={30} fill />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold uppercase tracking-wider text-[#0F172A] truncate">
                      {team.name}
                    </div>
                    <div className="text-[11px] text-[#475569]">{label}</div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!isEditableTeam}
                  onClick={() => {
                    if (!isEditableTeam) return;
                    upsertTeam({
                      ...team,
                      logoBgColor: fallbackHex,
                      logoColorMode: 'ORIGINAL',
                    });
                  }}
                  className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-[10px] font-semibold uppercase tracking-wider text-slate-700 transition-colors cursor-pointer"
                >
                  {tr('Reset', '重置')}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">
                    {tr('Team Logo Accent Background', '战队徽标底色')}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label={`${team.name} logo accent background`}
                      data-testid={`theme-${key}-logo-bg-picker`}
                      disabled={!isEditableTeam}
                      value={currentBg}
                      onChange={(e) => {
                        if (!isEditableTeam) return;
                        upsertTeam({
                          ...team,
                          logoBgColor: e.target.value.toUpperCase(),
                        });
                      }}
                      className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white shadow-sm px-1 py-1 disabled:opacity-40"
                    />
                    <span className="font-mono-tabular text-xs font-semibold uppercase text-[#0F172A]">
                      {currentBg.toUpperCase()}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">
                    {tr('Logo Tint Mode', '徽标着色模式')}
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {LOGO_COLOR_MODE_OPTIONS.map((opt) => {
                      const active = currentMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={!isEditableTeam}
                          data-testid={`theme-${key}-logo-mode-${opt.value.toLowerCase()}`}
                          onClick={() => {
                            if (!isEditableTeam) return;
                            upsertTeam({
                              ...team,
                              logoColorMode: opt.value as LogoColorMode,
                            });
                          }}
                          className={`px-2 py-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                            active
                              ? 'bg-[#0284C7] text-white'
                              : 'bg-white shadow-sm text-slate-700 hover:bg-slate-200 border border-slate-200'
                          }`}
                        >
                          {opt.value === 'ORIGINAL'
                            ? tr(opt.shortLabel, '原色')
                            : opt.value === 'MONO_WHITE'
                            ? tr(opt.shortLabel, '纯白')
                            : tr(opt.shortLabel, '纯黑')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ON FIRE Team Logo Header Video Effect & Chroma Key */}
      <div
        data-testid="theme-on-fire-vfx-card"
        className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-[#D97706]" />
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                {tr('Team Logo Header — ON FIRE Effect Video & Chroma Key', '顶部战队徽标 — 连胜烈焰特效视频与抠像')}
              </h3>
              <p className="text-[11px] text-[#475569]">
                {tr(
                  'Loops behind the Team A / Team B logo on the Top Scoreboard whenever a team reaches a 5+ round win streak (or preview ON FIRE in Director).',
                  '当任意战队达成 5+ 连胜（或在导播台预览连胜特效）时，将在顶部计分板战队徽标后方循环播放。',
                )}
              </p>
            </div>
          </div>
          <span
            data-testid="theme-on-fire-vfx-badge"
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
              branding.onFireVideoUrl
                ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                : 'bg-amber-100/80 border-amber-300 text-amber-800'
            }`}
          >
            {branding.onFireVideoUrl ? tr('Video VFX Active', '视频特效已启用') : tr('SVG Flame Fallback', 'SVG 火焰备用')}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-end">
          <div>
            <label
              htmlFor="theme-on-fire-youtube-url"
              className="block text-[11px] font-medium text-[#475569] mb-1"
            >
              {tr('YouTube Green-Screen VFX Source URL', 'YouTube 绿幕特效源链接')}
            </label>
            <div className="flex items-center gap-2">
              <DraftInput
                id="theme-on-fire-youtube-url"
                data-testid="theme-on-fire-youtube-input"
                type="text"
                placeholder={DEFAULT_ON_FIRE_YOUTUBE_URL}
                value={branding.onFireYoutubeUrl ?? DEFAULT_ON_FIRE_YOUTUBE_URL}
                onValueChange={(val) => markDirtyBranding({ onFireYoutubeUrl: val })}
                className="flex-1 min-w-0 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
              <button
                type="button"
                data-testid="theme-on-fire-fetch-btn"
                disabled={isFetchingOnFireYt || isUploadingOnFireFile}
                onClick={() => void handleFetchOnFireYouTube()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
              >
                {isFetchingOnFireYt ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>{isFetchingOnFireYt ? tr('Fetching...', '获取中...') : tr('Fetch YouTube VFX', '抓取 YouTube 特效')}</span>
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="theme-on-fire-video-url"
              className="block text-[11px] font-medium text-[#475569] mb-1"
            >
              {tr('Playable Local Video / GIF Asset (.mp4, .webm, .gif)', '可播放本地视频 / GIF 素材（.mp4、.webm、.gif）')}
            </label>
            <div className="flex items-center gap-2">
              <DraftInput
                id="theme-on-fire-video-url"
                data-testid="theme-on-fire-video-url-input"
                type="text"
                placeholder="/uploads/video/fire-green-screen.mp4 or upload file ->"
                value={branding.onFireVideoUrl ?? ''}
                onValueChange={(val) => {
                  const trimmed = val.trim();
                  if (isYouTubeUrl(trimmed)) {
                    markDirtyBranding({ onFireYoutubeUrl: trimmed });
                    void handleFetchOnFireYouTube(trimmed);
                    return;
                  }
                  markDirtyBranding({
                    onFireVideoUrl: trimmed,
                    onFireVideoFileName: trimmed
                      ? trimmed.split('/').pop()?.split('?')[0] ?? 'Custom VFX'
                      : '',
                  });
                }}
                className="flex-1 min-w-0 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
              />
              <input
                ref={onFireFileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,image/gif,.mp4,.webm,.mov,.m4v,.gif"
                onChange={(e) => void handleOnFireFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                data-testid="theme-on-fire-upload-btn"
                disabled={isUploadingOnFireFile || isFetchingOnFireYt}
                onClick={() => onFireFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
              >
                {isUploadingOnFireFile ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{isUploadingOnFireFile ? tr('Uploading...', '上传中...') : tr('Upload MP4', '上传 MP4')}</span>
              </button>
              {branding.onFireVideoUrl !== DEFAULT_ON_FIRE_VIDEO_URL && (
                <button
                  type="button"
                  data-testid="theme-on-fire-clear-btn"
                  title={tr('Restore built-in firevfx.mp4 with #00A900 chroma key', '恢复内置 firevfx.mp4 与 #00A900 绿幕抠像')}
                  onClick={() => {
                    setOnFireStatusMsg({
                      type: 'info',
                      text: tr(
                        'Restored built-in firevfx.mp4 with #00A900 green-screen chroma key.',
                        '已恢复内置 firevfx.mp4 及 #00A900 绿幕抠像配置。',
                      ),
                    });
                    markDirtyBranding({
                      onFireVideoUrl: DEFAULT_ON_FIRE_VIDEO_URL,
                      onFireVideoFileName: DEFAULT_ON_FIRE_VIDEO_FILENAME,
                      onFireChromaKey: { ...DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG },
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-slate-300 hover:border-amber-300 text-xs font-semibold text-slate-700 hover:text-amber-800 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {branding.onFireVideoFileName && (
          <div className="text-[11px] text-[#475569]">
            {tr('Active file:', '当前素材：')}{' '}
            <span className="font-mono font-semibold text-[#0F172A]">
              {branding.onFireVideoFileName}
            </span>
          </div>
        )}

        {onFireStatusMsg && (
          <div
            data-testid="theme-on-fire-status"
            className={`rounded-lg border px-3 py-2 text-xs font-medium ${
              onFireStatusMsg.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {onFireStatusMsg.text}
          </div>
        )}

        {!/\.gif(?:[?#]|$)/i.test(branding.onFireVideoUrl ?? '') && (
          <ChromaKeyControlsPanel
            label="ON FIRE Team Header"
            videoUrl={branding.onFireVideoUrl ?? ''}
            config={branding.onFireChromaKey}
            onChange={(next) => markDirtyBranding({ onFireChromaKey: next })}
            testIdPrefix="theme-on-fire"
          />
        )}
      </div>
    </section>
  );
}
