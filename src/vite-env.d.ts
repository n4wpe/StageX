/// <reference types="vite/client" />

declare module '*.m4a' {
  const src: string;
  export default src;
}

export interface StageXDesktopServerInfo {
  port: number;
  baseUrl: string;
  directorUrl: string;
  obsHudUrl: string;
  minimapUrl: string;
  gsiUrl: string;
  dataDir: string;
  uploadsDir: string;
  isPackaged: boolean;
}

export interface StageXDesktopGsiInstallResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  error?: string;
}

export interface StageXDesktopOverlayState {
  isOpen: boolean;
  interactive?: boolean;
}

export interface StageXDesktopBridge {
  isDesktop: true;
  platform: string;
  getServerInfo: () => Promise<StageXDesktopServerInfo>;
  openHudWindow: (routePath?: string) => Promise<boolean>;
  toggleHudOverlay: (routePath?: string) => Promise<StageXDesktopOverlayState>;
  getHudOverlayState: () => Promise<StageXDesktopOverlayState>;
  setOverlayIgnoreMouseEvents?: (ignore: boolean) => void;
  setOverlayInteractive?: (active: boolean) => void;
  toggleOverlayInteractive?: () => Promise<StageXDesktopOverlayState>;
  onHudOverlayStateChange: (callback: (state: StageXDesktopOverlayState) => void) => () => void;
  copyObsHudUrl: () => Promise<string>;
  openDataFolder: () => Promise<void>;
  installGsiConfig: () => Promise<StageXDesktopGsiInstallResult>;
  openExternalUrl: (url: string) => Promise<boolean>;
  syncGlobalHotkeys?: (
    bindings: Record<string, string>,
  ) => Promise<{ ok: boolean; registered: string[]; failed?: string[] }>;
  onGlobalHotkeyTriggered?: (callback: (actionId: string) => void) => () => void;
  onWindowHiddenChange?: (callback: (hidden: boolean) => void) => () => void;
}

declare global {
  interface Window {
    stagexDesktop?: StageXDesktopBridge;
  }
}
