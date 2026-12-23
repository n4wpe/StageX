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

export interface StageXDesktopBridge {
  isDesktop: true;
  platform: string;
  getServerInfo: () => Promise<StageXDesktopServerInfo>;
  openHudWindow: (routePath?: string) => Promise<boolean>;
  copyObsHudUrl: () => Promise<string>;
  openDataFolder: () => Promise<void>;
  installGsiConfig: () => Promise<StageXDesktopGsiInstallResult>;
  openExternalUrl: (url: string) => Promise<boolean>;
}

declare global {
  interface Window {
    stagexDesktop?: StageXDesktopBridge;
  }
}
