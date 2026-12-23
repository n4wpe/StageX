'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stagexDesktop', {
  isDesktop: true,
  platform: process.platform,
  getServerInfo: () => ipcRenderer.invoke('stagex:get-server-info'),
  openHudWindow: (routePath) => ipcRenderer.invoke('stagex:open-hud-window', routePath),
  copyObsHudUrl: () => ipcRenderer.invoke('stagex:copy-obs-hud-url'),
  openDataFolder: () => ipcRenderer.invoke('stagex:open-data-folder'),
  installGsiConfig: () => ipcRenderer.invoke('stagex:install-gsi-config'),
  openExternalUrl: (url) => ipcRenderer.invoke('stagex:open-external-url', url),
});
