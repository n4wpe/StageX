import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Film,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useTranslation } from '../../context/LanguageContext';
import {
  formatBrollPlaybackStatusBadges,
  resolveActiveBrollClip,
  resolveBrollLoopMode,
} from '../../utils/brollPlaybackLogic';
import { resolveEffectiveBrollPlaylist, validateBrollVideoUrl } from '../../utils/stagexLogic';

interface BrollPlayerDeckProps {
  compact?: boolean;
}

export function BrollPlayerDeck({ compact = false }: BrollPlayerDeckProps) {
  const {
    branding,
    updateBranding,
    addBrollFiles,
    addBrollUrl,
    removeBrollItem,
    selectBrollClip,
    nextBrollVideo,
    prevBrollVideo,
    setBrollLoopMode,
    toggleBrollShuffle,
    moveBrollItem,
    clearBrollPlaylist,
    isMediaUploading,
    mediaUploadError,
  } = useStageX();

  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [brollUrlInput, setBrollUrlInput] = useState('');
  const [brollUrlError, setBrollUrlError] = useState('');

  const brollPlaylist = resolveEffectiveBrollPlaylist(branding);
  const activeClip = resolveActiveBrollClip(brollPlaylist, branding);
  const loopMode = resolveBrollLoopMode(branding);
  const isShuffle = Boolean(branding.brollShuffle);
  const isPlaying = branding.brollIsPlaying ?? true;
  const { stateLabel, modeLabel } = formatBrollPlaybackStatusBadges(branding);

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      addBrollFiles(files);
    }
    e.target.value = '';
  };

  const handleAddBrollUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateBrollVideoUrl(brollUrlInput);
    if (!check.valid) {
      setBrollUrlError(check.reason ?? 'Enter a direct .mp4 or .webm URL.');
      return;
    }
    setBrollUrlError('');
    addBrollUrl(brollUrlInput.trim());
    setBrollUrlInput('');
  };

  const handleRestart = () => {
    const nextNonce = Math.max(branding.brollPlaybackNonce ?? 0, branding.brollRestartNonce ?? 0) + 1;
    updateBranding({
      brollPlaybackNonce: nextNonce,
      brollRestartNonce: nextNonce,
      brollIsPlaying: true,
    });
  };

  return (
    <section
      data-testid="broll-player-deck"
      className="bg-[#0B1328] border border-[#1E2E52] rounded-[10px] p-3.5 space-y-3 text-white"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-[6px] bg-[#030918] border border-[#233763] text-[#FFE314] flex items-center justify-center shrink-0">
            <Film className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-white">
                {t('brollDeckTitle')}
              </h3>
              <span className="px-1.5 py-0.5 rounded bg-[#030918] border border-[#233763] text-[10px] font-mono-tabular font-bold text-[#9FB0D1] tabular-nums">
                {brollPlaylist.length} {brollPlaylist.length === 1 ? 'CLIP' : 'CLIPS'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[6px] bg-[#030918] border border-[#233763] cursor-pointer text-[11px] font-semibold text-[#CBD5E1] hover:border-[#FFE314]/60 whitespace-nowrap shrink-0">
            <input
              type="checkbox"
              data-testid="toggle-broll-cutout"
              checked={branding.brollTransparentCutout}
              onChange={(e) => updateBranding({ brollTransparentCutout: e.target.checked })}
              className="accent-[#FFE314] rounded"
            />
            <span>{t('brollCutoutLabel')}</span>
          </label>

          {brollPlaylist.length > 0 && (
            <button
              type="button"
              data-testid="broll-clear-all-btn"
              onClick={clearBrollPlaylist}
              className="h-8 px-2.5 rounded-[6px] bg-[#1E1020] hover:bg-[#311526] border border-rose-500/40 text-[11px] font-bold text-rose-300 uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('btnClear')}
            </button>
          )}
        </div>
      </div>

      {/* Transport + Repeat One / Repeat All / Shuffle Bar */}
      <div className="p-2.5 rounded-[8px] bg-[#030918] border border-[#1E2E52] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="broll-play-pause-btn"
            onClick={() => updateBranding({ brollIsPlaying: !isPlaying })}
            className={`h-8 px-3 rounded-[6px] text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isPlaying
                ? 'bg-[#FFE314] text-[#030918] hover:bg-[#F5D600]'
                : 'bg-[#162447] text-white border border-[#2B4373] hover:bg-[#1E3263]'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? t('brollPause') : t('brollPlay')}</span>
          </button>

          <button
            type="button"
            data-testid="broll-prev-btn"
            disabled={brollPlaylist.length === 0}
            onClick={prevBrollVideo}
            title="Previous B-Roll Clip"
            aria-label="Previous B-Roll Clip"
            className="h-8 w-8 rounded-[6px] bg-[#0B1328] hover:bg-[#162447] border border-[#233763] text-[#CBD5E1] hover:text-white disabled:opacity-40 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="broll-next-btn"
            disabled={brollPlaylist.length === 0}
            onClick={nextBrollVideo}
            title="Next B-Roll Clip"
            aria-label="Next B-Roll Clip"
            className="h-8 w-8 rounded-[6px] bg-[#0B1328] hover:bg-[#162447] border border-[#233763] text-[#CBD5E1] hover:text-white disabled:opacity-40 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="broll-restart-btn"
            disabled={brollPlaylist.length === 0}
            onClick={handleRestart}
            title="Restart Active Clip from 0:00"
            aria-label="Restart Active Clip"
            className="h-8 w-8 rounded-[6px] bg-[#0B1328] hover:bg-[#162447] border border-[#233763] text-[#CBD5E1] hover:text-[#FFE314] disabled:opacity-40 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <span className="h-5 w-px bg-[#1E2E52] mx-0.5 hidden sm:inline-block" aria-hidden="true" />

          {/* Repeat One (1) */}
          <button
            type="button"
            data-testid="broll-repeat-one-btn"
            aria-pressed={loopMode === 'REPEAT_ONE'}
            onClick={() =>
              setBrollLoopMode(loopMode === 'REPEAT_ONE' ? 'OFF' : 'REPEAT_ONE')
            }
            title="Repeat One — loop the current clip continuously"
            className={`h-8 px-2.5 rounded-[6px] border text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              loopMode === 'REPEAT_ONE'
                ? 'bg-[#FFE314] border-[#FFE314] text-[#030918]'
                : 'bg-[#0B1328] border-[#233763] text-[#9FB0D1] hover:text-white hover:border-[#3B5998]'
            }`}
          >
            <Repeat1 className="w-3.5 h-3.5 shrink-0" />
            <span>1</span>
          </button>

          {/* Repeat All (ALL) */}
          <button
            type="button"
            data-testid="broll-repeat-all-btn"
            aria-pressed={loopMode === 'REPEAT_ALL'}
            onClick={() =>
              setBrollLoopMode(loopMode === 'REPEAT_ALL' ? 'OFF' : 'REPEAT_ALL')
            }
            title="Repeat All — play sequentially and wrap back to first clip"
            className={`h-8 px-2.5 rounded-[6px] border text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              loopMode === 'REPEAT_ALL'
                ? 'bg-[#FFE314] border-[#FFE314] text-[#030918]'
                : 'bg-[#0B1328] border-[#233763] text-[#9FB0D1] hover:text-white hover:border-[#3B5998]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5 shrink-0" />
            <span>ALL</span>
          </button>

          {/* Shuffle (SHUF) */}
          <button
            type="button"
            data-testid="broll-shuffle-btn"
            aria-pressed={isShuffle}
            onClick={toggleBrollShuffle}
            title="Shuffle — pick a random non-repeating next clip"
            className={`h-8 px-2.5 rounded-[6px] border text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isShuffle
                ? 'bg-[#FFE314] border-[#FFE314] text-[#030918]'
                : 'bg-[#0B1328] border-[#233763] text-[#9FB0D1] hover:text-white hover:border-[#3B5998]'
            }`}
          >
            <Shuffle className="w-3.5 h-3.5 shrink-0" />
            <span>SHUF</span>
          </button>
        </div>

        {/* Volume */}
        <div className="flex items-center gap-2 shrink-0">
          <Volume2 className="w-3.5 h-3.5 text-[#FFE314]" />
          <input
            type="range"
            aria-label="B-Roll Volume"
            min={0}
            max={100}
            value={Math.round((branding.brollVolume ?? 1.0) * 100)}
            onChange={(e) => updateBranding({ brollVolume: Number(e.target.value) / 100 })}
            className="w-20 accent-[#FFE314] cursor-pointer"
          />
          <span className="text-[11px] font-mono-tabular font-bold text-[#CBD5E1] w-8 text-right tabular-nums">
            {Math.round((branding.brollVolume ?? 1.0) * 100)}%
          </span>
        </div>
      </div>

      {/* Upload & URL Row */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/mp4,video/webm,video/*"
          onChange={handleVideoFileChange}
          className="hidden"
          data-testid="broll-file-input"
        />
        <button
          type="button"
          data-testid="broll-upload-btn"
          disabled={isMediaUploading}
          onClick={() => fileInputRef.current?.click()}
          className="h-8 px-3 rounded-[6px] bg-[#101C3B] hover:bg-[#192B57] disabled:opacity-50 border border-[#2B4373] text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 text-[#FFE314]" />
          <span>{isMediaUploading ? 'Uploading...' : 'Upload Video(s)'}</span>
        </button>

        <form onSubmit={handleAddBrollUrl} autoComplete="off" className="flex-1 min-w-[200px] flex items-center gap-1.5">
          <input
            id="broll-video-url"
            data-testid="broll-url-input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste .mp4 / .webm URL..."
            value={brollUrlInput}
            onChange={(e) => {
              const nextVal = e.target.value;
              setBrollUrlInput(nextVal);
              if (!nextVal.trim()) {
                setBrollUrlError('');
              } else {
                const check = validateBrollVideoUrl(nextVal);
                setBrollUrlError(check.valid ? '' : check.reason ?? '');
              }
            }}
            className="flex-1 h-8 px-2.5 bg-[#030918] border border-[#233763] rounded-[6px] text-xs text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#FFE314]"
          />
          <button
            type="submit"
            data-testid="broll-add-url-btn"
            className="h-8 px-3 rounded-[6px] bg-[#FFE314] hover:bg-[#F5D600] text-[#030918] text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('btnAdd')}</span>
          </button>
        </form>
      </div>

      {(brollUrlError || mediaUploadError) && (
        <div
          data-testid={brollUrlError ? 'broll-url-error' : 'media-upload-error'}
          className="text-[11px] text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-[6px] px-2.5 py-1.5"
        >
          {brollUrlError || mediaUploadError}
        </div>
      )}

      {/* Playlist Queue */}
      {brollPlaylist.length === 0 ? (
        <div
          data-testid="broll-playlist-empty"
          className="py-4 px-3 rounded-[8px] bg-[#030918] border border-dashed border-[#233763] text-center text-xs text-[#8FA2C7]"
        >
          No B-roll clips queued. Upload MP4/WebM files or paste a direct URL above.
        </div>
      ) : (
        <div
          data-testid="broll-playlist-list"
          className={`space-y-1.5 overflow-y-auto pr-0.5 ${compact ? 'max-h-44' : 'max-h-60'}`}
        >
          {brollPlaylist.map((item, idx) => {
            const isActive = activeClip.videoId === item.id;
            return (
              <div
                key={item.id}
                data-testid={`broll-playlist-item-${idx}`}
                data-active={isActive ? 'true' : 'false'}
                className={`px-2.5 py-1.5 rounded-[7px] border flex items-center justify-between gap-2 transition-colors ${
                  isActive
                    ? 'bg-[#122042] border-[#FFE314]'
                    : 'bg-[#030918] border-[#1E2E52] hover:border-[#2E467A]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectBrollClip(item.id)}
                  title={`Play ${item.title}`}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span
                    className={`w-6 h-6 rounded-[5px] flex items-center justify-center shrink-0 ${
                      isActive
                        ? 'bg-[#FFE314] text-[#030918]'
                        : 'bg-[#101C3B] text-[#9FB0D1]'
                    }`}
                  >
                    <Play className="w-3 h-3" />
                  </span>
                  <span className="text-xs font-semibold text-white truncate">
                    {item.title}
                  </span>
                  {isActive && (
                    <span className="flex items-center gap-1 shrink-0">
                      <span
                        data-testid="broll-active-state-badge"
                        className="px-1.5 py-0.5 rounded bg-[#FFE314] text-[#030918] font-mono-tabular text-[10px] font-bold uppercase tracking-wider"
                      >
                        {stateLabel}
                      </span>
                      <span
                        data-testid="broll-active-mode-badge"
                        className="px-1.5 py-0.5 rounded bg-[#030918] border border-[#FFE314]/50 text-[#FFE314] font-mono-tabular text-[10px] font-bold uppercase tracking-wider"
                      >
                        {modeLabel}
                      </span>
                    </span>
                  )}
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Move ${item.title} up`}
                    disabled={idx === 0}
                    onClick={() => moveBrollItem(idx, 'UP')}
                    className="w-6 h-6 rounded bg-[#0B1328] hover:bg-[#192B57] text-[#9FB0D1] hover:text-white disabled:opacity-30 flex items-center justify-center cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${item.title} down`}
                    disabled={idx === brollPlaylist.length - 1}
                    onClick={() => moveBrollItem(idx, 'DOWN')}
                    className="w-6 h-6 rounded bg-[#0B1328] hover:bg-[#192B57] text-[#9FB0D1] hover:text-white disabled:opacity-30 flex items-center justify-center cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${item.title}`}
                    onClick={() => removeBrollItem(item.id)}
                    className="w-6 h-6 rounded bg-[#0B1328] hover:bg-rose-950 text-[#9FB0D1] hover:text-rose-300 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
