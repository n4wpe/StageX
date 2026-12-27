export type HotkeyActionId =
  | 'swapSides'
  | 'toggleHudOverlay'
  | 'toggleHudOverlayInteract'
  | 'toggleScoreboard'
  | 'togglePlayerCards'
  | 'toggleRadar'
  | 'toggleKillfeed'
  | 'toggleLowerThird'
  | 'toggleAuto1v1'
  | 'cutToAir'
  | 'forceSyncObs'
  | 'retriggerAllHud'
  | 'obsMarkHighlight'
  | 'obsSaveReplay'
  | 'obsPlayLastReplay'
  | 'specPlayer1'
  | 'specPlayer2'
  | 'specPlayer3'
  | 'specPlayer4'
  | 'specPlayer5'
  | 'specPlayer6'
  | 'specPlayer7'
  | 'specPlayer8'
  | 'specPlayer9'
  | 'specPlayer10';

export type HotkeyCategory = 'SPECTATING' | 'MATCH' | 'HUD_VISIBILITY' | 'BROADCAST';

export interface HotkeyActionDef {
  id: HotkeyActionId;
  label: string;
  description: string;
  category: HotkeyCategory;
  defaultCombo: string;
  supportsGlobalDesktop: boolean;
}

export const HOTKEY_ACTION_DEFS: ReadonlyArray<HotkeyActionDef> = [
  {
    id: 'swapSides',
    label: 'Swap CT / T Sides',
    description: 'Flip CT and T sides for Team A and Team B without switching screen positions.',
    category: 'MATCH',
    defaultCombo: 'Alt+Y',
    supportsGlobalDesktop: true,
  },
  {
    id: 'toggleHudOverlay',
    label: 'Toggle In-Game HUD Overlay',
    description: 'Open or close the transparent click-through desktop HUD overlay over CS2.',
    category: 'BROADCAST',
    defaultCombo: 'Ctrl+Shift+O',
    supportsGlobalDesktop: true,
  },
  {
    id: 'toggleHudOverlayInteract',
    label: 'Overlay Cursor / Interact Mode',
    description: 'Unlock the mouse cursor directly over borderless CS:GO/CS2 to click overlay panels without alt-tabbing (Esc or press again to return).',
    category: 'BROADCAST',
    defaultCombo: 'Alt+I',
    supportsGlobalDesktop: true,
  },
  {
    id: 'cutToAir',
    label: 'Cut Preview Scene to Air',
    description: 'Push the staged Director preview scene live to broadcast.',
    category: 'BROADCAST',
    defaultCombo: 'Alt+Enter',
    supportsGlobalDesktop: false,
  },
  {
    id: 'forceSyncObs',
    label: 'Force Sync OBS / HUD',
    description: 'Push a full state refresh to all connected OBS and overlay browser sources.',
    category: 'BROADCAST',
    defaultCombo: 'Alt+R',
    supportsGlobalDesktop: true,
  },
  {
    id: 'retriggerAllHud',
    label: 'Replay HUD Entrance Animations',
    description: 'Re-trigger the entrance animations for all visible broadcast HUD modules.',
    category: 'BROADCAST',
    defaultCombo: 'Alt+T',
    supportsGlobalDesktop: false,
  },
  {
    id: 'obsMarkHighlight',
    label: 'OBS Replay: Mark Highlight Start',
    description: 'Tag the start of a highlight engagement before saving an OBS Replay Buffer clip.',
    category: 'BROADCAST',
    defaultCombo: 'Alt+Left',
    supportsGlobalDesktop: true,
  },
  {
    id: 'obsSaveReplay',
    label: 'OBS Replay: Save Replay Clip',
    description: 'Trigger OBS Studio SaveReplayBuffer to capture the current instant replay clip.',
    category: 'BROADCAST',
    defaultCombo: 'Alt+Right',
    supportsGlobalDesktop: true,
  },
  {
    id: 'obsPlayLastReplay',
    label: 'OBS Replay: Play Last Replay',
    description: 'Load the most recently saved replay clip into your OBS Media Source and switch to the Replay Scene.',
    category: 'BROADCAST',
    defaultCombo: 'Alt+P',
    supportsGlobalDesktop: true,
  },
  {
    id: 'toggleScoreboard',
    label: 'Toggle Top Scoreboard',
    description: 'Show or hide the top match scoreboard bar on the HUD.',
    category: 'HUD_VISIBILITY',
    defaultCombo: 'Alt+1',
    supportsGlobalDesktop: false,
  },
  {
    id: 'togglePlayerCards',
    label: 'Toggle Player Sidebars',
    description: 'Show or hide the left and right 5-player sidebar stacks.',
    category: 'HUD_VISIBILITY',
    defaultCombo: 'Alt+2',
    supportsGlobalDesktop: false,
  },
  {
    id: 'toggleRadar',
    label: 'Toggle Minimap Radar',
    description: 'Show or hide the top-left tactical minimap radar.',
    category: 'HUD_VISIBILITY',
    defaultCombo: 'Alt+3',
    supportsGlobalDesktop: false,
  },
  {
    id: 'toggleKillfeed',
    label: 'Toggle Custom Killfeed',
    description: 'Show or hide the broadcast killfeed overlay.',
    category: 'HUD_VISIBILITY',
    defaultCombo: 'Alt+4',
    supportsGlobalDesktop: false,
  },
  {
    id: 'toggleLowerThird',
    label: 'Toggle Lower-Third Banner',
    description: 'Show or hide the producer lower-third broadcast banner.',
    category: 'HUD_VISIBILITY',
    defaultCombo: 'Alt+5',
    supportsGlobalDesktop: false,
  },
  {
    id: 'toggleAuto1v1',
    label: 'Toggle 1v1 Auto-Switch Mode',
    description: 'Enable or disable automatic transition into the 1v1 clutch layout.',
    category: 'HUD_VISIBILITY',
    defaultCombo: 'Alt+C',
    supportsGlobalDesktop: false,
  },
  ...(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
  ).map<HotkeyActionDef>((slot) => {
    const hudKey = slot === 10 ? '0' : String(slot);
    const sideLabel = slot <= 5 ? 'Left Team' : 'Right Team';
    const indexInTeam = slot <= 5 ? slot : slot - 5;
    return {
      id: `specPlayer${slot}` as HotkeyActionId,
      label: `Spectate HUD Player [${hudKey}] (${sideLabel} #${indexInTeam})`,
      description: `Switch CS2 camera directly to active HUD slot ${hudKey} via Steam AccountID (excludes coaches, bypasses 6v6 10-slot limit).`,
      category: 'SPECTATING',
      defaultCombo: '',
      supportsGlobalDesktop: true,
    };
  }),
];

export const SPEC_PLAYER_HOTKEY_IDS: ReadonlyArray<HotkeyActionId> = [
  'specPlayer1',
  'specPlayer2',
  'specPlayer3',
  'specPlayer4',
  'specPlayer5',
  'specPlayer6',
  'specPlayer7',
  'specPlayer8',
  'specPlayer9',
  'specPlayer10',
];

export const SPEC_PLAYER_FKEY_PRESET: Partial<HotkeysMap> = {
  specPlayer1: 'F1',
  specPlayer2: 'F2',
  specPlayer3: 'F3',
  specPlayer4: 'F4',
  specPlayer5: 'F5',
  specPlayer6: 'F6',
  specPlayer7: 'F7',
  specPlayer8: 'F8',
  specPlayer9: 'F9',
  specPlayer10: 'F10',
};

export type HotkeysMap = Record<HotkeyActionId, string>;

export const DEFAULT_HOTKEYS: HotkeysMap = HOTKEY_ACTION_DEFS.reduce((acc, def) => {
  acc[def.id] = def.defaultCombo;
  return acc;
}, {} as HotkeysMap);

export const HOTKEY_ACTION_IDS: ReadonlyArray<HotkeyActionId> = HOTKEY_ACTION_DEFS.map(
  (def) => def.id,
);

export const GLOBAL_DESKTOP_HOTKEY_ACTION_IDS: ReadonlyArray<HotkeyActionId> =
  HOTKEY_ACTION_DEFS.filter((def) => def.supportsGlobalDesktop).map((def) => def.id);

const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const;

const MODIFIER_ALIASES: Record<string, (typeof MODIFIER_ORDER)[number]> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  cmdorctrl: 'Ctrl',
  commandorcontrol: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
  cmd: 'Meta',
  command: 'Meta',
  win: 'Meta',
  super: 'Meta',
};

const KEY_ALIASES: Record<string, string> = {
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Esc',
  esc: 'Esc',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  ins: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  arrowup: 'Up',
  up: 'Up',
  arrowdown: 'Down',
  down: 'Down',
  arrowleft: 'Left',
  left: 'Left',
  arrowright: 'Right',
  right: 'Right',
};

const MODIFIER_ONLY_KEYS = new Set([
  'control',
  'ctrl',
  'alt',
  'altgraph',
  'shift',
  'meta',
  'os',
  'command',
  'super',
]);

function normalizeMainKey(rawKey: string): string | null {
  const trimmed = rawKey.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (MODIFIER_ONLY_KEYS.has(lower)) return null;
  if (KEY_ALIASES[lower]) return KEY_ALIASES[lower];
  if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^[a-z0-9]$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^numpad[0-9]$/i.test(trimmed)) {
    return `Num${trimmed.slice(6)}`;
  }
  if (/^[`\-=[\]\\;',./]$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function normalizeHotkeyCombo(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  const modifiers = new Set<(typeof MODIFIER_ORDER)[number]>();
  let mainKey: string | null = null;

  for (const part of parts) {
    const mod = MODIFIER_ALIASES[part.toLowerCase()];
    if (mod) {
      modifiers.add(mod);
    } else {
      const normalized = normalizeMainKey(part);
      if (!normalized) return '';
      mainKey = normalized;
    }
  }

  if (!mainKey) return '';
  const orderedMods = MODIFIER_ORDER.filter((m) => modifiers.has(m));
  return [...orderedMods, mainKey].join('+');
}

export function sanitizeHotkeysMap(raw: unknown, base: HotkeysMap = DEFAULT_HOTKEYS): HotkeysMap {
  const out: HotkeysMap = { ...base };
  if (!raw || typeof raw !== 'object') return out;
  const record = raw as Record<string, unknown>;
  for (const id of HOTKEY_ACTION_IDS) {
    if (Object.prototype.hasOwnProperty.call(record, id)) {
      const val = record[id];
      if (val === '' || val === null) {
        out[id] = '';
      } else if (typeof val === 'string') {
        const normalized = normalizeHotkeyCombo(val);
        out[id] = normalized;
      }
    }
  }
  return out;
}

/**
 * Converts a browser KeyboardEvent into a canonical hotkey string like "Alt+Y" or "Ctrl+Shift+O".
 * Returns null if only modifier keys are held or the key is unsupported.
 */
export function eventToHotkeyCombo(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  let rawKey = e.key || '';
  // Use physical KeyA..KeyZ / Digit0..Digit9 when Alt/Option modifies printable chars (e.g. macOS or non-US layouts)
  if (e.code) {
    if (/^Key[A-Z]$/.test(e.code)) {
      rawKey = e.code.slice(3);
    } else if (/^Digit[0-9]$/.test(e.code)) {
      rawKey = e.code.slice(5);
    } else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) {
      rawKey = e.code;
    }
  }
  const mainKey = normalizeMainKey(rawKey);
  if (!mainKey) return null;

  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Meta');
  return [...mods, mainKey].join('+');
}

export function matchesHotkeyEvent(
  combo: string | undefined | null,
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'repeat'>,
): boolean {
  if (!combo || e.repeat) return false;
  const normalizedTarget = normalizeHotkeyCombo(combo);
  if (!normalizedTarget) return false;
  const actual = eventToHotkeyCombo(e);
  if (!actual) return false;
  return actual === normalizedTarget;
}

/**
 * Converts a StageX canonical combo (e.g. "Ctrl+Shift+O", "Alt+Y") to an Electron accelerator string.
 * Returns null when empty or invalid.
 */
export function toElectronAccelerator(combo: string | undefined | null): string | null {
  const normalized = normalizeHotkeyCombo(combo);
  if (!normalized) return null;
  const parts = normalized.split('+');
  const mapped = parts.map((part) => {
    if (part === 'Ctrl') return 'CommandOrControl';
    if (part === 'Meta') return 'Super';
    if (part === 'Esc') return 'Escape';
    if (part === 'Enter') return 'Return';
    if (/^Num([0-9])$/.test(part)) return `num${part.slice(3)}`;
    return part;
  });
  return mapped.join('+');
}

export function buildGlobalDesktopHotkeyPayload(
  hotkeysEnabled: boolean,
  globalHotkeysEnabled: boolean,
  hotkeys?: Partial<HotkeysMap> | null,
  spectatorSwitchingEnabled = true,
): Partial<Record<HotkeyActionId, string>> {
  const payload: Partial<Record<HotkeyActionId, string>> = {};
  if (!hotkeysEnabled || !globalHotkeysEnabled) {
    return payload;
  }
  const source = hotkeys ?? DEFAULT_HOTKEYS;
  for (const actionId of GLOBAL_DESKTOP_HOTKEY_ACTION_IDS) {
    if (!spectatorSwitchingEnabled && actionId.startsWith('specPlayer')) {
      continue;
    }
    const rawCombo = Object.prototype.hasOwnProperty.call(source, actionId)
      ? source[actionId]
      : DEFAULT_HOTKEYS[actionId];
    const accel = toElectronAccelerator(rawCombo);
    if (accel) {
      payload[actionId] = accel;
    }
  }
  return payload;
}

export function formatHotkeyDisplay(combo: string | undefined | null): string {
  const normalized = normalizeHotkeyCombo(combo);
  return normalized || 'Unbound';
}

export function isTypingTargetElement(el: Element | null): boolean {
  if (!el) return false;
  const htmlEl = el as HTMLElement;
  const tag = htmlEl.tagName?.toUpperCase();
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(htmlEl.isContentEditable)
  );
}

/**
 * Detects duplicate hotkey combos assigned to multiple actions.
 * Returns a map from normalized combo string -> array of conflicting action IDs.
 */
export function findHotkeyConflicts(hotkeys: HotkeysMap): Record<string, HotkeyActionId[]> {
  const byCombo = new Map<string, HotkeyActionId[]>();
  for (const id of HOTKEY_ACTION_IDS) {
    const normalized = normalizeHotkeyCombo(hotkeys[id]);
    if (!normalized) continue;
    const list = byCombo.get(normalized) ?? [];
    list.push(id);
    byCombo.set(normalized, list);
  }
  const conflicts: Record<string, HotkeyActionId[]> = {};
  for (const [combo, ids] of byCombo.entries()) {
    if (ids.length > 1) {
      conflicts[combo] = ids;
    }
  }
  return conflicts;
}

/**
 * Warns about combos known to conflict with CS2 default in-game binds (bare Alt, Alt+S chicken/equipment).
 */
export function getCs2HotkeyWarning(combo: string | undefined | null): string | null {
  const normalized = normalizeHotkeyCombo(combo);
  if (!normalized) return null;
  if (normalized === 'Alt+S') {
    return 'Alt+S can trigger CS2 in-game nicknames/equipment overlay instead of StageX.';
  }
  if (normalized === 'Alt+F4') {
    return 'Alt+F4 closes the active window on Windows.';
  }
  if (normalized === 'Alt+Tab') {
    return 'Alt+Tab is reserved by the operating system.';
  }
  return null;
}

export function hasSingleKeyWithoutModifier(combo: string | undefined | null): boolean {
  const normalized = normalizeHotkeyCombo(combo);
  if (!normalized) return false;
  const parts = normalized.split('+');
  if (parts.length !== 1) return false;
  // Function keys F1-F24 are safe without modifiers
  return !/^F([1-9]|1[0-9]|2[0-4])$/.test(parts[0]);
}
