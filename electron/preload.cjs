'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stagexDesktop', {
  isDesktop: true,
  platform: process.platform,
  getServerInfo: () => ipcRenderer.invoke('stagex:get-server-info'),
  openHudWindow: (routePath) => ipcRenderer.invoke('stagex:open-hud-window', routePath),
  toggleHudOverlay: (routePath) => ipcRenderer.invoke('stagex:toggle-hud-overlay', routePath),
  getHudOverlayState: () => ipcRenderer.invoke('stagex:get-hud-overlay-state'),
  setOverlayIgnoreMouseEvents: (ignore) =>
    ipcRenderer.send('stagex:set-overlay-ignore-mouse', Boolean(ignore)),
  setOverlayInteractive: (active) =>
    ipcRenderer.send('stagex:set-overlay-interactive', Boolean(active)),
  toggleOverlayInteractive: () => ipcRenderer.invoke('stagex:toggle-overlay-interactive'),
  onHudOverlayStateChange: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('stagex:hud-overlay-state', handler);
    return () => {
      ipcRenderer.removeListener('stagex:hud-overlay-state', handler);
    };
  },
  copyObsHudUrl: () => ipcRenderer.invoke('stagex:copy-obs-hud-url'),
  openDataFolder: () => ipcRenderer.invoke('stagex:open-data-folder'),
  installGsiConfig: () => ipcRenderer.invoke('stagex:install-gsi-config'),
  openExternalUrl: (url) => ipcRenderer.invoke('stagex:open-external-url', url),
  syncGlobalHotkeys: (bindings) => ipcRenderer.invoke('stagex:sync-global-hotkeys', bindings),
  onGlobalHotkeyTriggered: (callback) => {
    const handler = (_event, actionId) => callback(actionId);
    ipcRenderer.on('stagex:global-hotkey', handler);
    return () => {
      ipcRenderer.removeListener('stagex:global-hotkey', handler);
    };
  },
  onWindowHiddenChange: (callback) => {
    const handler = (_event, isHidden) => callback(Boolean(isHidden));
    ipcRenderer.on('stagex:window-hidden', handler);
    return () => {
      ipcRenderer.removeListener('stagex:window-hidden', handler);
    };
  },
});
