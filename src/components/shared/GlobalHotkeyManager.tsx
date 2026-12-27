import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useStageX } from '../../context/StageXContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { buildTriggerHudComponentPatch } from '../../utils/hudComponentTriggers';
import {
  buildGlobalDesktopHotkeyPayload,
  DEFAULT_HOTKEYS,
  HOTKEY_ACTION_IDS,
  isTypingTargetElement,
  matchesHotkeyEvent,
  type HotkeyActionId,
} from '../../utils/hotkeys';

export const STAGEX_HOTKEY_CUT_TO_AIR_EVENT = 'stagex:hotkey-cut-to-air';

interface GlobalHotkeyManagerProps {
  disabled?: boolean;
}

export function GlobalHotkeyManager({ disabled = false }: GlobalHotkeyManagerProps) {
  const {
    sharedPreferences,
    isServerHydrated,
    socketStatus,
    overlayFlags,
    swapSides,
    updateOverlayFlags,
    forceSyncObs,
  } = useStageX();
  const { markObsHighlight, saveObsReplay, playObsReplay, specHudSlot } = useSmartObserver();

  const hotkeysEnabled = sharedPreferences.hotkeysEnabled ?? true;
  const globalHotkeysEnabled = sharedPreferences.globalHotkeysEnabled ?? true;
  const spectatorSwitchingEnabled = sharedPreferences.spectatorSwitchingEnabled ?? false;
  const hotkeys = sharedPreferences.hotkeys ?? DEFAULT_HOTKEYS;

  const globalPayload = useMemo(
    () =>
      buildGlobalDesktopHotkeyPayload(
        hotkeysEnabled,
        globalHotkeysEnabled,
        hotkeys,
        spectatorSwitchingEnabled,
      ),
    [hotkeysEnabled, globalHotkeysEnabled, hotkeys, spectatorSwitchingEnabled],
  );
  const globalPayloadSignature = useMemo(
    () => JSON.stringify(globalPayload),
    [globalPayload],
  );
  const globalPayloadRef = useRef(globalPayload);
  globalPayloadRef.current = globalPayload;
  const lastSyncedSignatureRef = useRef<string | null>(null);

  const latestRef = useRef({
    overlayFlags,
    swapSides,
    updateOverlayFlags,
    forceSyncObs,
    markObsHighlight,
    saveObsReplay,
    playObsReplay,
    specHudSlot,
    spectatorSwitchingEnabled,
  });
  latestRef.current = {
    overlayFlags,
    swapSides,
    updateOverlayFlags,
    forceSyncObs,
    markObsHighlight,
    saveObsReplay,
    playObsReplay,
    specHudSlot,
    spectatorSwitchingEnabled,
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
      specHudSlot: doSpecHudSlot,
    } = latestRef.current;

    if (actionId.startsWith('specPlayer')) {
      if (!latestRef.current.spectatorSwitchingEnabled) {
        return;
      }
      const slotNum = Number(actionId.slice('specPlayer'.length));
      if (Number.isInteger(slotNum) && slotNum >= 1 && slotNum <= 10) {
        void doSpecHudSlot(slotNum);
      }
      return;
    }

    switch (actionId) {
      case 'swapSides':
        doSwapSides();
        break;
      case 'toggleHudOverlay':
        void window.stagexDesktop?.toggleHudOverlay('/hud?obs=true&overlay=true&scene=IN_GAME_HUD');
        break;
      case 'toggleHudOverlayInteract':
        void window.stagexDesktop?.toggleOverlayInteractive?.();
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
    if (!bridge?.syncGlobalHotkeys) return undefined;

    let cancelled = false;
    let retryTimer: number | null = null;

    const pushBindings = async (force: boolean) => {
      if (!force && lastSyncedSignatureRef.current === globalPayloadSignature) {
        return;
      }
      lastSyncedSignatureRef.current = globalPayloadSignature;
      try {
        const result = await bridge.syncGlobalHotkeys?.(
          globalPayloadRef.current as Record<string, string>,
        );
        if (!cancelled && result?.failed && result.failed.length > 0) {
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (!cancelled) {
              void pushBindings(true);
            }
          }, 1500);
        }
      } catch {
        if (!cancelled) {
          lastSyncedSignatureRef.current = null;
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (!cancelled) {
              void pushBindings(true);
            }
          }, 1500);
        }
      }
    };

    void pushBindings(true);

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [globalPayloadSignature, isServerHydrated, socketStatus]);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.stagexDesktop : undefined;
    if (!bridge?.onGlobalHotkeyTriggered) return undefined;

    return bridge.onGlobalHotkeyTriggered((actionId) => {
      executeHotkeyAction(actionId as HotkeyActionId);
    });
  }, [executeHotkeyAction]);

  return null;
}
