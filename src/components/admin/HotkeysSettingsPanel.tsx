import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Keyboard, RotateCcw, Trash2 } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import {
  DEFAULT_HOTKEYS,
  HOTKEY_ACTION_DEFS,
  eventToHotkeyCombo,
  findHotkeyConflicts,
  formatHotkeyDisplay,
  getCs2HotkeyWarning,
  hasSingleKeyWithoutModifier,
  type HotkeyActionDef,
  type HotkeyActionId,
  type HotkeyCategory,
} from '../../utils/hotkeys';

const CATEGORY_ORDER: ReadonlyArray<{ id: HotkeyCategory; label: string }> = [
  { id: 'MATCH', label: 'Match Controls' },
  { id: 'BROADCAST', label: 'Broadcast & Desktop' },
  { id: 'HUD_VISIBILITY', label: 'HUD Visibility' },
];

export const HotkeysSettingsPanel: React.FC = () => {
  const { sharedPreferences, updateSharedPreferences } = useStageX();
  const [recordingId, setRecordingId] = useState<HotkeyActionId | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const isDesktop = typeof window !== 'undefined' && Boolean(window.stagexDesktop?.isDesktop);
  const hotkeysEnabled = sharedPreferences.hotkeysEnabled ?? true;
  const globalHotkeysEnabled = sharedPreferences.globalHotkeysEnabled ?? true;
  const hotkeys = sharedPreferences.hotkeys ?? DEFAULT_HOTKEYS;

  const conflicts = useMemo(() => findHotkeyConflicts(hotkeys), [hotkeys]);

  const conflictIds = useMemo(() => {
    const set = new Set<HotkeyActionId>();
    for (const ids of Object.values(conflicts)) {
      for (const id of ids) set.add(id);
    }
    return set;
  }, [conflicts]);

  useEffect(() => {
    if (!recordingId) return undefined;

    const handleCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setRecordingId(null);
        setRecordError(null);
        return;
      }

      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        updateSharedPreferences({
          hotkeys: {
            ...hotkeys,
            [recordingId]: '',
          },
        });
        setRecordingId(null);
        setRecordError(null);
        return;
      }

      const combo = eventToHotkeyCombo(e);
      if (!combo) {
        return;
      }

      setRecordError(null);
      updateSharedPreferences({
        hotkeys: {
          ...hotkeys,
          [recordingId]: combo,
        },
      });
      setRecordingId(null);
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [recordingId, hotkeys, updateSharedPreferences]);

  const handleClear = (id: HotkeyActionId) => {
    setRecordingId(null);
    setRecordError(null);
    updateSharedPreferences({
      hotkeys: {
        ...hotkeys,
        [id]: '',
      },
    });
  };

  const handleResetOne = (def: HotkeyActionDef) => {
    setRecordingId(null);
    setRecordError(null);
    updateSharedPreferences({
      hotkeys: {
        ...hotkeys,
        [def.id]: def.defaultCombo,
      },
    });
  };

  const handleResetAll = () => {
    setRecordingId(null);
    setRecordError(null);
    updateSharedPreferences({
      hotkeysEnabled: true,
      globalHotkeysEnabled: true,
      hotkeys: { ...DEFAULT_HOTKEYS },
    });
  };

  return (
    <section
      data-testid="settings-hotkeys-panel"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#0284C7]" />
            <h2 className="text-sm font-semibold text-[#0F172A]">Keyboard Hotkeys</h2>
          </div>
          <p className="text-xs text-slate-500">
            Click any keybind and press a new shortcut. Changes apply immediately and sync across windows.
            {isDesktop
              ? ' Actions marked Global work even while CS2 is focused.'
              : ' On the desktop app, Global actions also work while CS2 is focused.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="hotkeys-master-toggle"
            onClick={() => updateSharedPreferences({ hotkeysEnabled: !hotkeysEnabled })}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              hotkeysEnabled
                ? 'bg-[#0284C7] border-[#0284C7] text-white'
                : 'bg-slate-50 border-slate-300 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {hotkeysEnabled ? 'Hotkeys: ON' : 'Hotkeys: OFF'}
          </button>

          <button
            type="button"
            data-testid="hotkeys-global-toggle"
            disabled={!hotkeysEnabled}
            onClick={() => updateSharedPreferences({ globalHotkeysEnabled: !globalHotkeysEnabled })}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              globalHotkeysEnabled && hotkeysEnabled
                ? 'bg-emerald-600 border-emerald-600 text-white'
                : 'bg-slate-50 border-slate-300 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {globalHotkeysEnabled ? 'Global (In-Game): ON' : 'Global (In-Game): OFF'}
          </button>

          <button
            type="button"
            data-testid="hotkeys-reset-all-btn"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>
      </div>

      {recordError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {recordError}
        </div>
      )}

      <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
        Tip for CS2: <strong>Alt+S</strong> can conflict with CS2&apos;s in-game nicknames/equipment overlay.
        Swap Sides now defaults to <strong>Alt+Y</strong> (and you can rebind it to <strong>Alt+F</strong>, <strong>F8</strong>, or any combo below).
      </div>

      <div className="space-y-5">
        {CATEGORY_ORDER.map((category) => {
          const items = HOTKEY_ACTION_DEFS.filter((def) => def.category === category.id);
          return (
            <div key={category.id} className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {category.label}
              </div>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {items.map((def) => {
                  const combo = hotkeys[def.id] ?? '';
                  const isRecording = recordingId === def.id;
                  const isConflict = conflictIds.has(def.id);
                  const cs2Warning = getCs2HotkeyWarning(combo);
                  const bareKeyWarning = hasSingleKeyWithoutModifier(combo);
                  const isModified = combo !== def.defaultCombo;

                  return (
                    <div
                      key={def.id}
                      data-testid={`hotkey-row-${def.id}`}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                        hotkeysEnabled ? 'bg-white' : 'bg-slate-50/80 opacity-65'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#0F172A]">{def.label}</span>
                          {def.supportsGlobalDesktop && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                              Global
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">{def.description}</p>
                        {isConflict && (
                          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 pt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Duplicate shortcut assigned to another action.</span>
                          </div>
                        )}
                        {!isConflict && cs2Warning && (
                          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 pt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{cs2Warning}</span>
                          </div>
                        )}
                        {!isConflict && !cs2Warning && bareKeyWarning && (
                          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 pt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Consider adding Alt/Ctrl/Shift so this does not conflict with typing or CS2 binds.</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          data-testid={`hotkey-record-${def.id}`}
                          onClick={() => {
                            setRecordError(null);
                            setRecordingId((cur) => (cur === def.id ? null : def.id));
                          }}
                          className={`min-w-[128px] px-3 py-1.5 rounded-lg border font-mono-tabular text-xs font-bold transition-colors cursor-pointer ${
                            isRecording
                              ? 'bg-[#0284C7] border-[#0284C7] text-white'
                              : combo
                                ? isConflict
                                  ? 'bg-rose-50 border-rose-300 text-rose-700'
                                  : 'bg-slate-50 border-slate-300 text-[#0F172A] hover:border-[#0284C7] hover:bg-sky-50'
                                : 'bg-white border-dashed border-slate-300 text-slate-400 hover:border-slate-400'
                          }`}
                        >
                          {isRecording ? 'Press keys…' : formatHotkeyDisplay(combo)}
                        </button>

                        <button
                          type="button"
                          data-testid={`hotkey-clear-${def.id}`}
                          title="Clear hotkey"
                          disabled={!combo && !isRecording}
                          onClick={() => handleClear(def.id)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          data-testid={`hotkey-reset-${def.id}`}
                          title={`Reset to ${def.defaultCombo}`}
                          disabled={!isModified}
                          onClick={() => handleResetOne(def)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {recordingId && (
        <div className="text-[11px] text-slate-500">
          Recording shortcut — press <strong>Esc</strong> to cancel or <strong>Backspace</strong> to unbind.
        </div>
      )}
    </section>
  );
};
