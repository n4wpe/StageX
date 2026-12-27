import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Keyboard, RotateCcw, Trash2 } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import {
  DEFAULT_HOTKEYS,
  HOTKEY_ACTION_DEFS,
  SPEC_PLAYER_FKEY_PRESET,
  SPEC_PLAYER_HOTKEY_IDS,
  eventToHotkeyCombo,
  findHotkeyConflicts,
  formatHotkeyDisplay,
  getCs2HotkeyWarning,
  hasSingleKeyWithoutModifier,
  type HotkeyActionDef,
  type HotkeyActionId,
  type HotkeyCategory,
} from '../../utils/hotkeys';

const CATEGORY_ORDER: ReadonlyArray<{ id: HotkeyCategory; label: string; labelZh: string }> = [
  { id: 'SPECTATING', label: 'Spectating POV (1–10 · CS2 6v6 Safe)', labelZh: '观战视角切换（1–10 · 支持 6v6 跳过教练）' },
  { id: 'MATCH', label: 'Match Controls', labelZh: '比赛控制' },
  { id: 'BROADCAST', label: 'Broadcast & Desktop', labelZh: '直播与桌面' },
  { id: 'HUD_VISIBILITY', label: 'HUD Visibility', labelZh: 'HUD 显示开关' },
];

const HOTKEY_ACTION_ZH: Record<HotkeyActionId, { label: string; description: string }> = {
  swapSides: {
    label: '互换阵营（CT / T）',
    description: '在不交换左右屏幕位置的前提下，立即互换 A 队与 B 队的 CT/T 阵营。',
  },
  toggleHudOverlay: {
    label: '切换游戏内 HUD 悬浮层',
    description: '在 CS2 画面上方开启或关闭透明鼠标穿透桌面 HUD 悬浮层。',
  },
  toggleHudOverlayInteract: {
    label: '切换悬浮层鼠标交互模式',
    description: '在无边框 CS:GO/CS2 画面上直接解锁鼠标点击悬浮层面板，无需切屏（按 Esc 或再次按键返回游戏）。',
  },
  cutToAir: {
    label: '将预览场景切入直播',
    description: '将导播台当前待命的预览场景立即推送至直播画面。',
  },
  forceSyncObs: {
    label: '强制同步 OBS / HUD',
    description: '向所有已连接的 OBS 浏览器源与悬浮覆盖层推送完整状态刷新。',
  },
  retriggerAllHud: {
    label: '重播 HUD 入场动画',
    description: '重新触发当前所有可见直播 HUD 模块的入场动画。',
  },
  toggleScoreboard: {
    label: '显示 / 隐藏顶部记分板',
    description: '切换 HUD 顶部中央比赛记分板横幅的显示状态。',
  },
  togglePlayerCards: {
    label: '显示 / 隐藏选手侧边栏',
    description: '切换左右两侧 5 人选手血量与装备侧边栏的显示状态。',
  },
  toggleRadar: {
    label: '显示 / 隐藏小地图雷达',
    description: '切换左上角战术小地图雷达面板的显示状态。',
  },
  toggleKillfeed: {
    label: '显示 / 隐藏自定义击杀提示',
    description: '切换直播画面中自定义击杀信息栏的显示状态。',
  },
  toggleLowerThird: {
    label: '显示 / 隐藏底部字幕条',
    description: '切换底部播报字幕条的显示状态。',
  },
  toggleAuto1v1: {
    label: '切换自动 1v1 决胜面板',
    description: '开启或关闭残局 1v1 自动焦点决胜对阵面板。',
  },
  obsMarkHighlight: {
    label: 'OBS 回放：打点高光起点',
    description: '在精彩交火开始前打点记录当前回合与视角上下文，配合保存回放使用。',
  },
  obsSaveReplay: {
    label: 'OBS 回放：保存精彩片段',
    description: '立即触发 OBS 回放缓冲（SaveReplayBuffer）保存当前精彩片段。',
  },
  obsPlayLastReplay: {
    label: 'OBS 回放：播放最新片段',
    description: '将刚保存的回放视频载入 OBS 媒体源并切换至回放场景。',
  },
  specPlayer1: {
    label: '观战 HUD 选手 [1]（左侧 #1）',
    description: '按 Steam AccountID 直接切至左侧第 1 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer2: {
    label: '观战 HUD 选手 [2]（左侧 #2）',
    description: '按 Steam AccountID 直接切至左侧第 2 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer3: {
    label: '观战 HUD 选手 [3]（左侧 #3）',
    description: '按 Steam AccountID 直接切至左侧第 3 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer4: {
    label: '观战 HUD 选手 [4]（左侧 #4）',
    description: '按 Steam AccountID 直接切至左侧第 4 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer5: {
    label: '观战 HUD 选手 [5]（左侧 #5）',
    description: '按 Steam AccountID 直接切至左侧第 5 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer6: {
    label: '观战 HUD 选手 [6]（右侧 #1）',
    description: '按 Steam AccountID 直接切至右侧第 1 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer7: {
    label: '观战 HUD 选手 [7]（右侧 #2）',
    description: '按 Steam AccountID 直接切至右侧第 2 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer8: {
    label: '观战 HUD 选手 [8]（右侧 #3）',
    description: '按 Steam AccountID 直接切至右侧第 3 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer9: {
    label: '观战 HUD 选手 [9]（右侧 #4）',
    description: '按 Steam AccountID 直接切至右侧第 4 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
  specPlayer10: {
    label: '观战 HUD 选手 [0]（右侧 #5）',
    description: '按 Steam AccountID 直接切至右侧第 5 名活跃选手视角（自动跳过教练，绕过 CS2 6v6 限制）。',
  },
};

export const HotkeysSettingsPanel: React.FC = () => {
  const { sharedPreferences, updateSharedPreferences } = useStageX();
  const { isZh, tr } = useUiTranslation();
  const [recordingId, setRecordingId] = useState<HotkeyActionId | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const isDesktop = typeof window !== 'undefined' && Boolean(window.stagexDesktop?.isDesktop);
  const hotkeysEnabled = sharedPreferences.hotkeysEnabled ?? true;
  const globalHotkeysEnabled = sharedPreferences.globalHotkeysEnabled ?? true;
  const spectatorSwitchingEnabled = sharedPreferences.spectatorSwitchingEnabled ?? false;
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

  const handleBindSpectateFKeys = () => {
    setRecordingId(null);
    setRecordError(null);
    updateSharedPreferences({
      hotkeys: {
        ...hotkeys,
        ...SPEC_PLAYER_FKEY_PRESET,
      },
    });
  };

  const handleClearSpectateKeys = () => {
    setRecordingId(null);
    setRecordError(null);
    const cleared: Partial<Record<HotkeyActionId, string>> = {};
    for (const id of SPEC_PLAYER_HOTKEY_IDS) {
      cleared[id] = '';
    }
    updateSharedPreferences({
      hotkeys: {
        ...hotkeys,
        ...cleared,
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
            <h2 className="text-sm font-semibold text-[#0F172A]">
              {tr('Keyboard Hotkeys', '键盘快捷键')}
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            {tr(
              'Click any keybind and press a new shortcut. Changes apply immediately and sync across windows.',
              '点击任意键位并按下新的组合键即可修改，更改会立即生效并同步到所有窗口。',
            )}
            {isDesktop
              ? tr(
                  ' Actions marked Global work even while CS2 is focused.',
                  ' 带有“全局”标记的操作在 CS2 游戏窗口处于前台时同样有效。',
                )
              : tr(
                  ' On the desktop app, Global actions also work while CS2 is focused.',
                  ' 在桌面客户端中，带有“全局”标记的操作在 CS2 处于前台时同样有效。',
                )}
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
            {hotkeysEnabled
              ? tr('Hotkeys: ON', '快捷键：开启')
              : tr('Hotkeys: OFF', '快捷键：关闭')}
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
            {globalHotkeysEnabled
              ? tr('Global (In-Game): ON', '全局（游戏内生效）：开启')
              : tr('Global (In-Game): OFF', '全局（游戏内生效）：关闭')}
          </button>

          <button
            type="button"
            data-testid="hotkeys-reset-all-btn"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr('Reset Defaults', '恢复默认')}</span>
          </button>
        </div>
      </div>

      {recordError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {recordError}
        </div>
      )}

      <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
        {isZh ? (
          <>
            CS2 提示：<strong>Alt+S</strong> 会与 CS2 内置的昵称/装备显示键位冲突。
            互换阵营现已默认绑定为 <strong>Alt+Y</strong>（你也可以在下方重新绑定为 <strong>Alt+F</strong>、<strong>F8</strong> 或任意组合键）。
          </>
        ) : (
          <>
            Tip for CS2: <strong>Alt+S</strong> can conflict with CS2&apos;s in-game nicknames/equipment overlay.
            Swap Sides now defaults to <strong>Alt+Y</strong> (and you can rebind it to <strong>Alt+F</strong>, <strong>F8</strong>, or any combo below).
          </>
        )}
      </div>

      <div className="space-y-5">
        {CATEGORY_ORDER.filter(
          (category) => spectatorSwitchingEnabled || category.id !== 'SPECTATING',
        ).map((category) => {
          const items = HOTKEY_ACTION_DEFS.filter((def) => def.category === category.id);
          return (
            <div key={category.id} className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {isZh ? category.labelZh : category.label}
                </div>
                {category.id === 'SPECTATING' && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="hotkeys-bind-f1-f10-btn"
                      onClick={handleBindSpectateFKeys}
                      className="px-2.5 py-1 rounded-md bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[11px] font-semibold text-sky-800 transition-colors cursor-pointer"
                    >
                      {tr('Bind F1–F10 (Recommended for 6v6)', '一键绑定 F1–F10（推荐 6v6）')}
                    </button>
                    <button
                      type="button"
                      data-testid="hotkeys-clear-spectate-btn"
                      onClick={handleClearSpectateKeys}
                      className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600 transition-colors cursor-pointer"
                    >
                      {tr('Clear 1–10', '清空 1–10')}
                    </button>
                  </div>
                )}
              </div>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {items.map((def) => {
                  const combo = hotkeys[def.id] ?? '';
                  const isRecording = recordingId === def.id;
                  const isConflict = conflictIds.has(def.id);
                  const cs2Warning = getCs2HotkeyWarning(combo);
                  const bareKeyWarning = hasSingleKeyWithoutModifier(combo);
                  const isModified = combo !== def.defaultCombo;
                  const zhCopy = HOTKEY_ACTION_ZH[def.id];
                  const displayLabel = isZh && zhCopy ? zhCopy.label : def.label;
                  const displayDesc = isZh && zhCopy ? zhCopy.description : def.description;
                  const displayCs2Warning =
                    cs2Warning && isZh
                      ? combo.toUpperCase() === 'ALT+S'
                        ? 'Alt+S 可能与 CS2 游戏内昵称/装备快捷键冲突，建议改用 Alt+Y 或 Alt+F。'
                        : '该组合键可能与 CS2 内置观战快捷键冲突，建议更换组合键。'
                      : cs2Warning;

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
                          <span className="text-xs font-semibold text-[#0F172A]">{displayLabel}</span>
                          {def.supportsGlobalDesktop && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                              {tr('Global', '全局')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">{displayDesc}</p>
                        {isConflict && (
                          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 pt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>
                              {tr('Duplicate shortcut assigned to another action.', '该快捷键已分配给其他操作，存在冲突。')}
                            </span>
                          </div>
                        )}
                        {!isConflict && displayCs2Warning && (
                          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 pt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{displayCs2Warning}</span>
                          </div>
                        )}
                        {!isConflict && !displayCs2Warning && bareKeyWarning && (
                          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 pt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>
                              {tr(
                                'Consider adding Alt/Ctrl/Shift so this does not conflict with typing or CS2 binds.',
                                '建议配合 Alt/Ctrl/Shift 使用，避免与打字或 CS2 游戏按键冲突。',
                              )}
                            </span>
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
                          {isRecording
                            ? tr('Press keys…', '请按下组合键…')
                            : combo
                              ? formatHotkeyDisplay(combo)
                              : tr('Unbound', '未绑定')}
                        </button>

                        <button
                          type="button"
                          data-testid={`hotkey-clear-${def.id}`}
                          title={tr('Clear hotkey', '清除快捷键')}
                          disabled={!combo && !isRecording}
                          onClick={() => handleClear(def.id)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          data-testid={`hotkey-reset-${def.id}`}
                          title={isZh ? `恢复默认（${def.defaultCombo}）` : `Reset to ${def.defaultCombo}`}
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
          {isZh ? (
            <>
              正在录制快捷键 — 按 <strong>Esc</strong> 取消，按 <strong>Backspace</strong> 清除绑定。
            </>
          ) : (
            <>
              Recording shortcut — press <strong>Esc</strong> to cancel or <strong>Backspace</strong> to unbind.
            </>
          )}
        </div>
      )}
    </section>
  );
};

