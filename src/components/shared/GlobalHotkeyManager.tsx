import { useCallback, useEffect, useRef } from 'react';
import { useStageX } from '../../context/StageXContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { buildTriggerHudComponentPatch } from '../../utils/hudComponentTriggers';
import {
  DEFAULT_HOTKEYS,
  GLOBAL_DESKTOP_HOTKEY_ACTION_IDS,
  HOTKEY_ACTION_IDS,
  isTypingTargetElement,
  matchesHotkeyEvent,
  toElectronAccelerator,
  type HotkeyActionId,
} from '../../utils/hotkeys';

export const STAGEX_HOTKEY_CUT_TO_AIR_EVENT = 'stagex:hotkey-cut-to-air';

interface GlobalHotkeyManagerProps {
  disabled?: boolean;
}

export function GlobalHotkeyManager({ disabled = false }: GlobalHotkeyManagerProps) {
  const {
    sharedPreferences,
    overlayFlags,
    swapSides,
    updateOverlayFlags,
    forceSyncObs,
  } = useStageX();
  const { markObsHighlight, saveObsReplay, playObsReplay } = useSmartObserver();

  const hotkeysEnabled = sharedPreferences.hotkeysEnabled ?? true;
  const globalHotkeysEnabled = sharedPreferences.globalHotkeysEnabled ?? true;
  const hotkeys = sharedPreferences.hotkeys ?? DEFAULT_HOTKEYS;

  const latestRef = useRef({
    overlayFlags,
    swapSides,
    updateOverlayFlags,
    forceSyncObs,
    markObsHighlight,
    saveObsReplay,
    playObsReplay,
  });
  latestRef.current = {
    overlayFlags,
    swapSides,
    updateOverlayFlags,
    forceSyncObs,
    markObsHighlight,
    saveObsReplay,
    playObsReplay,
  };

  const executeHotkeyAction = useCallback((actionId: HotkeyActionId) => {
    const {
      overlayFlags: flags,
      swapSides: doSwapSides,
      updateOverlayFlags: patchFlags,
      forceSyncObs: doForceSync,
      markObsHighlight: doMarkHighlight,
      saveObsReplay: doSaveReplay,
      playObsReplay: doPlayReplay,
    } = latestRef.current;

    switch (actionId) {
      case 'swapSides':
        doSwapSides();
        break;
      case 'toggleHudOverlay':
        void window.stagexDesktop?.toggleHudOverlay('/hud?obs=true&overlay=true');
        break;
      case 'toggleScoreboard':
        patchFlags({ showScoreboard: !(flags.showScoreboard ?? true) });
        break;
      case 'togglePlayerCards':
        patchFlags({ showPlayerCards: !(flags.showPlayerCards ?? true) });
        break;
      case 'toggleRadar':
        patchFlags({ showRadar: !(flags.showRadar ?? true) });
        break;
      case 'toggleKillfeed':
        patchFlags({ showKillfeed: !(flags.showKillfeed ?? true) });
        break;
      case 'toggleLowerThird':
        patchFlags({ showLowerThird: !(flags.showLowerThird ?? false) });
        break;
      case 'toggleAuto1v1':
        patchFlags({ auto1v1Mode: !(flags.auto1v1Mode ?? true) });
        break;
      case 'cutToAir':
        window.dispatchEvent(new CustomEvent(STAGEX_HOTKEY_CUT_TO_AIR_EVENT));
        break;
      case 'forceSyncObs':
        void doForceSync();
        break;
      case 'retriggerAllHud':
        patchFlags(buildTriggerHudComponentPatch(flags, 'ALL'));
        break;
      case 'obsMarkHighlight':
        void doMarkHighlight();
        break;
      case 'obsSaveReplay':
        void doSaveReplay();
        break;
      case 'obsPlayLastReplay':
        void doPlayReplay();
        break;
      default:
        break;
    }
  }, []);

  // In-window keyboard shortcut listener (active across all operator admin views)
  useEffect(() => {
    if (disabled || !hotkeysEnabled) return undefined;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (isTypingTargetElement(document.activeElement)) return;

      for (const actionId of HOTKEY_ACTION_IDS) {
        const combo = hotkeys[actionId];
        if (!combo) continue;
        if (matchesHotkeyEvent(combo, e)) {
          e.preventDefault();
          executeHotkeyAction(actionId);
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disabled, hotkeysEnabled, hotkeys, executeHotkeyAction]);

  // Electron global shortcuts (works even while CS2 is focused in fullscreen/borderless)
  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.stagexDesktop : undefined;
    if (disabled || !bridge?.syncGlobalHotkeys) return undefined;

    const payload: Partial<Record<HotkeyActionId, string>> = {};
    if (hotkeysEnabled && globalHotkeysEnabled) {
      for (const actionId of GLOBAL_DESKTOP_HOTKEY_ACTION_IDS) {
        const accel = toElectronAccelerator(hotkeys[actionId]);
        if (accel) {
          payload[actionId] = accel;
        }
      }
    }

    void bridge.syncGlobalHotkeys(payload);
    return undefined;
  }, [disabled, hotkeysEnabled, globalHotkeysEnabled, hotkeys]);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.stagexDesktop : undefined;
    if (disabled || !bridge?.onGlobalHotkeyTriggered) return undefined;

    return bridge.onGlobalHotkeyTriggered((actionId) => {
      executeHotkeyAction(actionId as HotkeyActionId);
    });
  }, [disabled, executeHotkeyAction]);

  return null;
}
