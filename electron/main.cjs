'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  powerSaveBlocker,
  screen,
  shell,
} = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

// Keep timers accurate for HUD/overlay windows without forcing the background Director UI
// to compete with CS2 and OBS Studio for GPU scheduling while recording.
app.commandLine.appendSwitch('disable-background-timer-throttling');

function getDesktopSettingsPath() {
  return path.join(app.getPath('userData'), 'desktop-settings.json');
}

function loadDesktopSettings() {
  // Default OFF so StageX Desktop uses 0% GPU and leaves full GPU/NVENC headroom
  // for CS2 and OBS Studio recording on single-PC setups.
  const defaults = { hardwareAcceleration: false };
  try {
    const filePath = getDesktopSettingsPath();
    if (!fs.existsSync(filePath)) return defaults;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      hardwareAcceleration:
        typeof parsed?.hardwareAcceleration === 'boolean' ? parsed.hardwareAcceleration : false,
    };
  } catch {
    return defaults;
  }
}

function saveDesktopSettings(nextSettings) {
  try {
    const filePath = getDesktopSettingsPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(nextSettings, null, 2)}\n`, 'utf8');
  } catch {
    // Ignore disk write errors
  }
}

const desktopSettings = loadDesktopSettings();
const isHardwareAccelerationEnabled =
  process.env.STAGEX_ENABLE_HW_ACCEL === '1' ||
  (process.env.STAGEX_DISABLE_HW_ACCEL !== '1' && desktopSettings.hardwareAcceleration === true);

if (isHardwareAccelerationEnabled) {
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-accelerated-2d-canvas');
  app.commandLine.appendSwitch('enable-accelerated-video-decode');
} else {
  app.disableHardwareAcceleration();
}

const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const DEV_SERVER_URL = (process.env.STAGEX_DEV_SERVER_URL || '').trim();

let mainWindow = null;
let splashWindow = null;
let hudWindow = null;
let overlayWindow = null;
let serverProcess = null;
let powerSaveBlockerId = null;
let activePort = DEFAULT_PORT;
let isQuitting = false;
let serverLogTail = [];

function recordServerLog(chunk) {
  const text = String(chunk || '').trim();
  if (!text) return;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    serverLogTail.push(line);
    if (serverLogTail.length > 40) {
      serverLogTail.shift();
    }
  }
}

function getAppRoot() {
  return app.getAppPath();
}

function getUserDataDirs() {
  const base = app.getPath('userData');
  const dataDir = path.join(base, 'db');
  const uploadsDir = path.join(base, 'uploads');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });
  return { dataDir, uploadsDir };
}

function getIconPath() {
  const root = getAppRoot();
  const candidates = [
    path.join(root, 'public', 'favicon.ico'),
    path.join(root, 'public', 'sx.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function getServerInfo() {
  const baseUrl = DEV_SERVER_URL
    ? DEV_SERVER_URL.replace(/\/+$/, '')
    : `http://127.0.0.1:${activePort}`;
  const { dataDir, uploadsDir } = getUserDataDirs();
  return {
    port: activePort,
    baseUrl,
    directorUrl: `${baseUrl}/director`,
    obsHudUrl: `${baseUrl}/hud?obs=true`,
    minimapUrl: `${baseUrl}/minimap`,
    gsiUrl: `${baseUrl}/gsi`,
    dataDir,
    uploadsDir,
    isPackaged: app.isPackaged,
    version: app.getVersion(),
    hardwareAcceleration: isHardwareAccelerationEnabled,
  };
}

function canBindPortOnHost(port, host) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', () => resolve(false))
      .once('listening', () => {
        tester.close(() => resolve(true));
      })
      .listen({ port, host, exclusive: true });
  });
}

async function isPortAvailable(port) {
  const canBindAny = await canBindPortOnHost(port, '0.0.0.0');
  if (!canBindAny) return false;
  return canBindPortOnHost(port, '127.0.0.1');
}

async function resolveAvailablePort(preferredPort) {
  for (let candidate = preferredPort; candidate < preferredPort + 25; candidate += 1) {
    // Reserve 3001 for the companion GSI bridge so the primary UI port never collides with it
    if (candidate === 3001 && preferredPort === 3000) continue;
    if (await isPortAvailable(candidate)) {
      return candidate;
    }
  }
  return preferredPort;
}

function checkHealth(port, expectedPid) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port,
        path: '/health',
        timeout: 1500,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          if (res.statusCode !== 200) {
            resolve(false);
            return;
          }
          try {
            const parsed = JSON.parse(body);
            const isStageXBridge =
              parsed && parsed.ok === true && parsed.service === 'stagex-gsi-bridge';
            const pidMatches =
              typeof expectedPid !== 'number' ||
              expectedPid <= 0 ||
              typeof parsed.pid !== 'number' ||
              parsed.pid === expectedPid;
            resolve(Boolean(isStageXBridge && pidMatches));
          } catch {
            resolve(false);
          }
        });
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function checkDirectorRouteReady(port) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port,
        path: '/director',
        timeout: 2000,
      },
      (res) => {
        const contentType = String(res.headers['content-type'] || '').toLowerCase();
        res.resume();
        resolve(res.statusCode === 200 && contentType.includes('text/html'));
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServerReady(port, expectedPid, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (serverProcess && serverProcess.exitCode !== null) {
      throw new Error(
        `Local StageX server exited unexpectedly (code ${serverProcess.exitCode}).\n\n${serverLogTail.slice(-12).join('\n')}`,
      );
    }
    if ((await checkHealth(port, expectedPid)) && (await checkDirectorRouteReady(port))) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    `Timed out waiting for StageX server on http://127.0.0.1:${port}.\n\n${serverLogTail.slice(-12).join('\n')}`,
  );
}

async function startEmbeddedServer() {
  if (DEV_SERVER_URL) {
    try {
      const parsed = new URL(DEV_SERVER_URL);
      activePort = Number(parsed.port) || DEFAULT_PORT;
    } catch {
      activePort = DEFAULT_PORT;
    }
    return;
  }

  const appRoot = getAppRoot();
  const serverEntry = path.join(appRoot, 'dist-server', 'gsi-server.mjs');
  if (!fs.existsSync(serverEntry)) {
    throw new Error(
      `Missing compiled server bundle at:\n${serverEntry}\n\nPlease run "npm run build" before starting StageX Desktop.`,
    );
  }

  activePort = await resolveAvailablePort(DEFAULT_PORT);
  const { dataDir, uploadsDir } = getUserDataDirs();

  serverLogTail = [];
  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: appRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      PORT: String(activePort),
      STAGEX_APP_ROOT: appRoot,
      STAGEX_DB_DIR: dataDir,
      STAGEX_UPLOADS_DIR: uploadsDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  if (typeof serverProcess.pid === 'number' && serverProcess.pid > 0) {
    try {
      os.setPriority(serverProcess.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL);
    } catch {
      // Ignore if OS restricts process priority changes
    }
  }

  if (serverProcess.stdout) {
    serverProcess.stdout.on('data', recordServerLog);
  }
  if (serverProcess.stderr) {
    serverProcess.stderr.on('data', recordServerLog);
  }

  serverProcess.on('exit', (code) => {
    if (!isQuitting && code !== 0 && code !== null) {
      recordServerLog(`[server] exited with code ${code}`);
    }
  });

  await waitForServerReady(activePort, serverProcess.pid);
}

function stopEmbeddedServer() {
  if (!serverProcess || serverProcess.killed) return;
  const proc = serverProcess;
  serverProcess = null;
  try {
    proc.kill('SIGTERM');
  } catch {
    // Ignore if already exited
  }
  setTimeout(() => {
    try {
      if (proc.exitCode === null) {
        proc.kill('SIGKILL');
      }
    } catch {
      // Ignore
    }
  }, 2000).unref();
}

function createSplashWindow() {
  const icon = getIconPath();
  splashWindow = new BrowserWindow({
    width: 460,
    height: 260,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: '#090C12',
    icon,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #090C12;
    color: #F8FAFC;
    font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    user-select: none;
  }
  .card {
    width: 390px;
    padding: 28px 30px;
    border-radius: 14px;
    background: linear-gradient(155deg, #111827 0%, #0B0F19 100%);
    border: 1px solid rgba(245, 158, 11, 0.35);
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55);
  }
  .eyebrow {
    font-size: 11px;
    letter-spacing: 0.22em;
    color: #F59E0B;
    font-weight: 700;
    text-transform: uppercase;
  }
  h1 {
    margin: 6px 0 10px;
    font-size: 26px;
    letter-spacing: 0.04em;
  }
  p {
    margin: 0 0 18px;
    font-size: 13px;
    color: #94A3B8;
    line-height: 1.5;
  }
  .bar {
    height: 4px;
    border-radius: 999px;
    background: rgba(148, 163, 184, 0.2);
    overflow: hidden;
  }
  .bar > span {
    display: block;
    width: 42%;
    height: 100%;
    background: linear-gradient(90deg, #D97706, #FBBF24);
    border-radius: 999px;
    animation: slide 1.15s ease-in-out infinite alternate;
  }
  @keyframes slide {
    from { transform: translateX(0%); }
    to { transform: translateX(140%); }
  }
</style>
</head>
<body>
  <div class="card">
    <div class="eyebrow">CS2 Broadcast Suite</div>
    <h1>STAGEX HUD</h1>
    <p>Starting local broadcast engine &amp; GSI receiver...<br/>正在启动本地直播引擎，请稍候...</p>
    <div class="bar"><span></span></div>
  </div>
</body>
</html>`;

  void splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  splashWindow.on('closed', () => {
    splashWindow = null;
  });
}

function createMainWindow() {
  const info = getServerInfo();
  const icon = getIconPath();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'StageX HUD — CS2 Broadcast Director',
    backgroundColor: '#090C12',
    icon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // Allow the Director control panel to throttle naturally when occluded behind CS2
      // so it does not steal CPU/GPU headroom from the game or OBS Studio recording.
      backgroundThrottling: true,
    },
  });

  let mainLoadRetries = 0;
  let mainLoadRetryTimer = null;
  let mainWindowRevealed = false;
  let lastMainFrameStatusCode = 0;

  const revealMainWindow = () => {
    if (mainWindowRevealed) return;
    mainWindowRevealed = true;
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  };

  const scheduleMainLoadRetry = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainLoadRetries >= 8) {
      revealMainWindow();
      return;
    }
    mainLoadRetries += 1;
    if (mainLoadRetryTimer) {
      clearTimeout(mainLoadRetryTimer);
    }
    mainLoadRetryTimer = setTimeout(() => {
      mainLoadRetryTimer = null;
      if (mainWindow && !mainWindow.isDestroyed()) {
        void mainWindow.loadURL(info.directorUrl);
      }
    }, 350);
  };

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    scheduleMainLoadRetry();
  });

  mainWindow.webContents.session.webRequest.onCompleted(
    { urls: [`${info.baseUrl}/*`] },
    (details) => {
      if (details.resourceType === 'mainFrame') {
        lastMainFrameStatusCode = details.statusCode;
      }
    },
  );

  mainWindow.webContents.on('did-finish-load', () => {
    if (lastMainFrameStatusCode >= 400) {
      scheduleMainLoadRetry();
      return;
    }
    mainLoadRetries = 0;
    revealMainWindow();
  });

  mainWindow.once('ready-to-show', () => {
    if (lastMainFrameStatusCode >= 200 && lastMainFrameStatusCode < 400) {
      revealMainWindow();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore malformed URLs
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    if (mainLoadRetryTimer) {
      clearTimeout(mainLoadRetryTimer);
      mainLoadRetryTimer = null;
    }
    closeHudOverlayWindow();
    mainWindow = null;
  });

  void mainWindow.loadURL(info.directorUrl);
}

function openHudPreviewWindow(routePath = '/hud?obs=true') {
  const info = getServerInfo();
  const safePath =
    typeof routePath === 'string' && routePath.startsWith('/') ? routePath : '/hud?obs=true';
  const targetUrl = `${info.baseUrl}${safePath}`;

  if (hudWindow && !hudWindow.isDestroyed()) {
    void hudWindow.loadURL(targetUrl);
    hudWindow.focus();
    return true;
  }

  hudWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 640,
    minHeight: 360,
    title: 'StageX HUD Preview (16:9)',
    backgroundColor: '#090C12',
    icon: getIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  hudWindow.webContents.setBackgroundThrottling(false);

  hudWindow.on('closed', () => {
    hudWindow = null;
  });

  void hudWindow.loadURL(targetUrl);
  return true;
}

function getHudOverlayState() {
  return {
    isOpen: Boolean(overlayWindow && !overlayWindow.isDestroyed()),
  };
}

function broadcastHudOverlayState() {
  const state = getHudOverlayState();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('stagex:hud-overlay-state', state);
  }
}

function syncOverlayBounds() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  overlayWindow.setBounds({ x, y, width, height });
}

function closeHudOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
  }
  overlayWindow = null;
  broadcastHudOverlayState();
  return { isOpen: false };
}

function openHudOverlayWindow(routePath = '/hud?obs=true&overlay=true') {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    syncOverlayBounds();
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    overlayWindow.showInactive();
    broadcastHudOverlayState();
    return getHudOverlayState();
  }

  const info = getServerInfo();
  const safePath =
    typeof routePath === 'string' && routePath.startsWith('/')
      ? routePath
      : '/hud?obs=true&overlay=true';
  const targetUrl = `${info.baseUrl}${safePath}`;
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;

  overlayWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    title: 'StageX HUD Overlay',
    icon: getIconPath(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      paintWhenInitiallyHidden: false,
      spellcheck: false,
    },
  });

  overlayWindow.webContents.setBackgroundThrottling(false);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  overlayWindow.once('ready-to-show', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.showInactive();
      overlayWindow.setAlwaysOnTop(true, 'screen-saver');
      overlayWindow.setIgnoreMouseEvents(true, { forward: true });
      broadcastHudOverlayState();
    }
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    broadcastHudOverlayState();
  });

  void overlayWindow.loadURL(targetUrl);
  broadcastHudOverlayState();
  return { isOpen: true };
}

function toggleHudOverlayWindow(routePath = '/hud?obs=true&overlay=true') {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return closeHudOverlayWindow();
  }
  return openHudOverlayWindow(routePath);
}

function buildLocalGsiConfig(gsiUrl) {
  return [
    '"StageX CS2 Broadcast Integration"',
    '{',
    `  "uri" "${gsiUrl}"`,
    '  "timeout" "5.0"',
    '  "buffer" "0.05"',
    '  "throttle" "0.05"',
    '  "heartbeat" "5.0"',
    '  "auth"',
    '  {',
    '    "token" "stagexezreal"',
    '  }',
    '  "data"',
    '  {',
    '    "provider" "1"',
    '    "map" "1"',
    '    "round" "1"',
    '    "player_id" "1"',
    '    "player_state" "1"',
    '    "player_weapons" "1"',
    '    "player_match_stats" "1"',
    '    "player_position" "1"',
    '    "allplayers_id" "1"',
    '    "allplayers_state" "1"',
    '    "allplayers_match_stats" "1"',
    '    "allplayers_weapons" "1"',
    '    "allplayers_position" "1"',
    '    "allgrenades" "1"',
    '    "bomb" "1"',
    '    "phase_countdowns" "1"',
    '  }',
    '}',
    '',
  ].join('\n');
}

function collectSteamLibraryRoots() {
  const roots = new Set();
  const envRoots = [
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Steam'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Steam'),
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    'C:\\Steam',
    'D:\\Steam',
    'D:\\SteamLibrary',
    'E:\\Steam',
    'E:\\SteamLibrary',
    'F:\\Steam',
    'F:\\SteamLibrary',
    'G:\\SteamLibrary',
  ].filter(Boolean);

  for (const dir of envRoots) {
    if (fs.existsSync(dir)) {
      roots.add(dir);
    }
  }

  for (const steamRoot of Array.from(roots)) {
    const vdfPath = path.join(steamRoot, 'steamapps', 'libraryfolders.vdf');
    if (!fs.existsSync(vdfPath)) continue;
    try {
      const content = fs.readFileSync(vdfPath, 'utf8');
      const regex = /"path"\s+"([^"]+)"/gi;
      let match;
      while ((match = regex.exec(content)) !== null) {
        const libPath = match[1].replace(/\\\\/g, '\\');
        if (fs.existsSync(libPath)) {
          roots.add(libPath);
        }
      }
    } catch {
      // Ignore unreadable VDF files
    }
  }

  return Array.from(roots);
}

function findCs2CfgDirectory() {
  for (const root of collectSteamLibraryRoots()) {
    const cfgDir = path.join(
      root,
      'steamapps',
      'common',
      'Counter-Strike Global Offensive',
      'game',
      'csgo',
      'cfg',
    );
    if (fs.existsSync(cfgDir)) {
      return cfgDir;
    }
  }
  return null;
}

function resolvePickedCfgDirectory(selectedDir) {
  const normalized = path.resolve(selectedDir);
  if (fs.existsSync(path.join(normalized, 'game', 'csgo', 'cfg'))) {
    return path.join(normalized, 'game', 'csgo', 'cfg');
  }
  if (fs.existsSync(path.join(normalized, 'csgo', 'cfg'))) {
    return path.join(normalized, 'csgo', 'cfg');
  }
  if (fs.existsSync(path.join(normalized, 'cfg'))) {
    return path.join(normalized, 'cfg');
  }
  return normalized;
}

async function handleInstallGsiConfig() {
  try {
    let targetCfgDir = findCs2CfgDirectory();
    if (!targetCfgDir) {
      const picked = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'Select CS2 Folder or game/csgo/cfg Directory (选择 CS2 目录或 cfg 文件夹)',
        properties: ['openDirectory'],
      });
      if (picked.canceled || !picked.filePaths.length) {
        return { ok: false, canceled: true };
      }
      targetCfgDir = resolvePickedCfgDirectory(picked.filePaths[0]);
    }

    fs.mkdirSync(targetCfgDir, { recursive: true });
    const destination = path.join(targetCfgDir, 'gamestate_integration_stagex.cfg');
    const info = getServerInfo();
    fs.writeFileSync(destination, buildLocalGsiConfig(info.gsiUrl), 'utf8');

    return { ok: true, path: destination };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function openChineseSetupGuidePdf() {
  const pdfPath = path.join(getAppRoot(), 'public', 'docs', 'StageX-Setup-Guide-ZH.pdf');
  if (fs.existsSync(pdfPath)) {
    const err = await shell.openPath(pdfPath);
    if (!err) return;
  }
  const info = getServerInfo();
  await shell.openExternal(`${info.baseUrl}/docs/StageX-Setup-Guide-ZH.pdf`);
}

function installAppMenu() {
  const template = [
    {
      label: 'StageX',
      submenu: [
        {
          label: 'Toggle In-Game HUD Overlay',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => toggleHudOverlayWindow('/hud?obs=true&overlay=true'),
        },
        {
          label: 'Open HUD Preview (16:9)',
          accelerator: 'CmdOrCtrl+Shift+H',
          click: () => openHudPreviewWindow('/hud?obs=true'),
        },
        {
          label: 'Copy OBS HUD URL',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => {
            const info = getServerInfo();
            clipboard.writeText(info.obsHudUrl);
          },
        },
        {
          label: 'Install CS2 GSI Config',
          click: async () => {
            const result = await handleInstallGsiConfig();
            if (result.ok && result.path) {
              await dialog.showMessageBox(mainWindow || undefined, {
                type: 'info',
                title: 'CS2 GSI Installed',
                message: 'StageX GSI configuration installed successfully.',
                detail: `${result.path}\n\nPlease restart CS2 if it is currently running.`,
              });
            } else if (!result.canceled && result.error) {
              await dialog.showMessageBox(mainWindow || undefined, {
                type: 'error',
                title: 'CS2 GSI Install Failed',
                message: result.error,
              });
            }
          },
        },
        {
          label: 'Open Data & Uploads Folder',
          click: () => {
            const { dataDir } = getUserDataDirs();
            void shell.openPath(path.dirname(dataDir));
          },
        },
        {
          label: 'Hardware Acceleration (GPU)',
          type: 'checkbox',
          checked: desktopSettings.hardwareAcceleration === true,
          click: async (menuItem) => {
            desktopSettings.hardwareAcceleration = Boolean(menuItem.checked);
            saveDesktopSettings(desktopSettings);
            const res = await dialog.showMessageBox(mainWindow || undefined, {
              type: 'info',
              buttons: ['Restart Now', 'Later'],
              defaultId: 0,
              cancelId: 1,
              title: 'Hardware Acceleration Updated',
              message: `Hardware acceleration has been turned ${
                desktopSettings.hardwareAcceleration ? 'ON' : 'OFF'
              }.`,
              detail: 'Restart StageX HUD for this GPU setting to take effect.',
            });
            if (res.response === 0) {
              app.relaunch();
              app.exit(0);
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Open Setup Guide (中文新手教程 PDF)',
          click: () => {
            void openChineseSetupGuidePdf();
          },
        },
        { type: 'separator' },
        {
          label: `Version ${app.getVersion()}`,
          enabled: false,
        },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpcHandlers() {
  ipcMain.handle('stagex:get-server-info', () => getServerInfo());

  ipcMain.handle('stagex:open-hud-window', (_event, routePath) => {
    return openHudPreviewWindow(routePath);
  });

  ipcMain.handle('stagex:toggle-hud-overlay', (_event, routePath) => {
    return toggleHudOverlayWindow(routePath);
  });

  ipcMain.handle('stagex:get-hud-overlay-state', () => {
    return getHudOverlayState();
  });

  ipcMain.handle('stagex:copy-obs-hud-url', () => {
    const info = getServerInfo();
    clipboard.writeText(info.obsHudUrl);
    return info.obsHudUrl;
  });

  ipcMain.handle('stagex:open-data-folder', async () => {
    const { dataDir } = getUserDataDirs();
    await shell.openPath(path.dirname(dataDir));
  });

  ipcMain.handle('stagex:install-gsi-config', () => handleInstallGsiConfig());

  ipcMain.handle('stagex:open-external-url', async (_event, url) => {
    if (typeof url !== 'string') return false;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return false;
      }
      await shell.openExternal(parsed.toString());
      return true;
    } catch {
      return false;
    }
  });

  const registeredGlobalAccelerators = new Set();

  ipcMain.handle('stagex:sync-global-hotkeys', (_event, bindings) => {
    for (const accel of registeredGlobalAccelerators) {
      try {
        globalShortcut.unregister(accel);
      } catch {
        // Ignore
      }
    }
    registeredGlobalAccelerators.clear();

    if (!bindings || typeof bindings !== 'object') {
      return { ok: true, registered: [] };
    }

    const registered = [];
    for (const [actionId, rawAccel] of Object.entries(bindings)) {
      if (typeof rawAccel !== 'string') continue;
      const accel = rawAccel.trim();
      if (!accel) continue;
      // Avoid duplicate accelerator collisions in Electron globalShortcut
      if (registeredGlobalAccelerators.has(accel)) continue;
      try {
        const ok = globalShortcut.register(accel, () => {
          if (actionId === 'toggleHudOverlay') {
            toggleHudOverlayWindow('/hud?obs=true&overlay=true');
            return;
          }
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('stagex:global-hotkey', actionId);
          }
        });
        if (ok) {
          registeredGlobalAccelerators.add(accel);
          registered.push(`${actionId}:${accel}`);
        }
      } catch {
        // Ignore unsupported accelerator format
      }
    }

    return { ok: true, registered };
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  function stopPowerSaveBlocker() {
    if (powerSaveBlockerId !== null) {
      try {
        if (powerSaveBlocker.isStarted(powerSaveBlockerId)) {
          powerSaveBlocker.stop(powerSaveBlockerId);
        }
      } catch {
        // Ignore
      }
      powerSaveBlockerId = null;
    }
  }

  app.whenReady().then(async () => {
    try {
      powerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension');
    } catch {
      powerSaveBlockerId = null;
    }
    screen.on('display-metrics-changed', syncOverlayBounds);
    registerIpcHandlers();
    installAppMenu();
    createSplashWindow();

    try {
      await startEmbeddedServer();
      createMainWindow();
    } catch (err) {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.close();
      }
      await dialog.showMessageBox({
        type: 'error',
        title: 'StageX HUD Startup Error',
        message: 'StageX HUD failed to start its local broadcast server.',
        detail: err instanceof Error ? err.message : String(err),
      });
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopPowerSaveBlocker();
    stopEmbeddedServer();
  });

  app.on('will-quit', () => {
    isQuitting = true;
    try {
      globalShortcut.unregisterAll();
    } catch {
      // Ignore
    }
    stopPowerSaveBlocker();
    stopEmbeddedServer();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
}
