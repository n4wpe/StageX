import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useUiTranslation } from '../../context/LanguageContext';
import { interpolate } from '../../i18n/translations';
import type { ScreenshotGameVersion } from '../../utils/stagexLogic';

interface CsVersionLaunchModalProps {
  isOpen: boolean;
  currentVersion: ScreenshotGameVersion;
  lastSavedVersion: ScreenshotGameVersion | null;
  onSelect: (version: ScreenshotGameVersion) => void | Promise<void>;
  onUseBoth?: () => void | Promise<void>;
  onDismiss: () => void;
}

interface VersionOption {
  id: ScreenshotGameVersion;
  shortTitle: string;
  metaLine: string;
  backdropSrc: string;
  fallbackGradient: string;
  accentRing: string;
  shortcut: string;
}

const VERSION_OPTIONS: readonly VersionOption[] = [
  {
    id: 'CS2',
    shortTitle: 'CS2',
    metaLine: 'MR12 · Source 2 · AfxHookSource2',
    backdropSrc: '/mapscreenshot/de_inferno.png',
    fallbackGradient: 'from-slate-800 via-sky-950 to-slate-950',
    accentRing: 'hover:border-[#0284C7] focus-visible:ring-[#0284C7]',
    shortcut: '1',
  },
  {
    id: 'CSGO_LEGACY',
    shortTitle: 'CS:GO',
    metaLine: 'MR15 · Source 1 · AfxHookSource',
    backdropSrc: '/csgomapscreenshots/de_inferno.webp',
    fallbackGradient: 'from-slate-800 via-amber-950 to-slate-950',
    accentRing: 'hover:border-[#D97706] focus-visible:ring-[#D97706]',
    shortcut: '2',
  },
];

export function CsVersionLaunchModal({
  isOpen,
  currentVersion,
  lastSavedVersion,
  onSelect,
  onUseBoth,
  onDismiss,
}: CsVersionLaunchModalProps) {
  const { ui } = useUiTranslation();
  const m = ui.csVersionModal;
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [selectingId, setSelectingId] = useState<ScreenshotGameVersion | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDismiss();
      } else if (event.key === '1') {
        setSelectingId('CS2');
        void Promise.resolve(onSelect('CS2')).finally(() => setSelectingId(null));
      } else if (event.key === '2') {
        setSelectingId('CSGO_LEGACY');
        void Promise.resolve(onSelect('CSGO_LEGACY')).finally(() => setSelectingId(null));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onDismiss, onSelect]);

  if (!isOpen) return null;

  const handleChoose = async (version: ScreenshotGameVersion) => {
    if (selectingId) return;
    setSelectingId(version);
    try {
      await onSelect(version);
    } finally {
      setSelectingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cs-version-launch-title"
      data-testid="cs-version-launch-modal"
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-5 pb-4 flex items-start justify-between gap-4 border-b border-slate-100">
          <div className="space-y-1 min-w-0">
            <h2
              id="cs-version-launch-title"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#0F172A] [text-wrap:balance]"
            >
              {m.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">{m.subtitle}</p>
          </div>
          <button
            type="button"
            data-testid="cs-version-modal-close"
            onClick={onDismiss}
            aria-label={m.closeAria}
            className="p-2 rounded-lg text-slate-400 hover:text-[#0F172A] hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Version Selection Cards */}
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
          {VERSION_OPTIONS.map((option) => {
            const isCurrent = currentVersion === option.id;
            const isLastUsed = lastSavedVersion === option.id;
            const isBusy = selectingId === option.id;
            const imgFailed = Boolean(failedImages[option.id]);
            const fullName =
              option.id === 'CS2' ? ui.sidebar.csVersion.cs2 : ui.sidebar.csVersion.csgo;
            const description = option.id === 'CS2' ? m.cs2Desc : m.csgoDesc;

            return (
              <button
                key={option.id}
                type="button"
                data-testid={option.id === 'CS2' ? 'select-cs2-btn' : 'select-csgo-btn'}
                disabled={selectingId !== null}
                onClick={() => void handleChoose(option.id)}
                className={`group text-left rounded-xl border transition-all duration-150 overflow-hidden flex flex-col bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 cursor-pointer disabled:opacity-70 ${
                  isCurrent
                    ? 'border-[#0F172A] shadow-sm'
                    : 'border-slate-200 hover:shadow-md'
                } ${option.accentRing}`}
              >
                {/* Visual Backdrop Header */}
                <div
                  className={`relative h-32 w-full overflow-hidden bg-gradient-to-br ${option.fallbackGradient} shrink-0`}
                >
                  {!imgFailed && (
                    <img
                      src={option.backdropSrc}
                      alt={fullName}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [option.id]: true }))
                      }
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/15" />
                  <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-2">
                    <div>
                      <div className="text-xl font-bold tracking-tight text-white leading-none">
                        {option.shortTitle}
                      </div>
                      <div className="text-xs text-slate-200 mt-1 font-medium">{fullName}</div>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-slate-300">
                      {interpolate(m.keyHint, { key: option.shortcut })}
                    </span>
                  </div>
                </div>

                {/* Body */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-mono-tabular text-slate-500">
                      {option.metaLine}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600">{description}</p>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-semibold">
                    <span
                      className={
                        option.id === 'CS2'
                          ? 'text-[#0284C7] group-hover:text-[#0369A1]'
                          : 'text-[#B45309] group-hover:text-[#92400E]'
                      }
                    >
                      {isBusy
                        ? m.applying
                        : interpolate(m.useToday, { game: option.shortTitle })}
                    </span>
                    {isLastUsed && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        {m.lastUsed}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-500">{m.footerHint}</span>
          <div className="flex items-center gap-2 shrink-0">
            {onUseBoth && (
              <button
                type="button"
                data-testid="select-both-cs-btn"
                onClick={() => void onUseBoth()}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {m.showBoth}
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-[#0F172A] hover:bg-slate-200/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {m.skip}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
