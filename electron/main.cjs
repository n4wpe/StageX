'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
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

// Keep timers accurate for HUD/overlay windows and permanently disable Chromium
// hardware acceleration so StageX Desktop uses zero GPU headroom on weak machines
// and single-PC CS2 + OBS setups.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.disableHardwareAcceleration();

const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const DEV_SERVER_URL = (process.env.STAGEX_DEV_SERVER_URL || '').trim();

let mainWindow = null;
let splashWindow = null;
let hudWindow = null;
let overlayWindow = null;
let overlayInteractive = false;
let tray = null;
let hasShownTrayBalloon = false;
let serverProcess = null;
let powerSaveBlockerId = null;
let activePort = DEFAULT_PORT;
let isQuitting = false;
let serverLogTail = [];

const DEFAULT_GLOBAL_DESKTOP_HOTKEYS = {
  swapSides: 'Alt+Y',
  toggleHudOverlay: 'Ctrl+Shift+O',
  toggleHudOverlayInteract: 'Alt+I',
  forceSyncObs: 'Alt+R',
  obsMarkHighlight: 'Alt+Left',
  obsSaveReplay: 'Alt+Right',
  obsPlayLastReplay: 'Alt+P',
  specPlayer1: '',
  specPlayer2: '',
  specPlayer3: '',
  specPlayer4: '',
  specPlayer5: '',
  specPlayer6: '',
  specPlayer7: '',
  specPlayer8: '',
  specPlayer9: '',
  specPlayer10: '',
};

const HOTKEY_MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'];
const HOTKEY_MODIFIER_ALIASES = {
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
const HOTKEY_KEY_ALIASES = {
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

let desiredGlobalBindings = {};
// Maps Electron accelerator string -> actionId
const registeredGlobalAccelerators = new Map();
let hotkeyRetryTimer = null;
let hotkeyRetryAttempt = 0;
const HOTKEY_RETRY_DELAYS_MS = [600, 1500, 3000];

function normalizeHotkeyComboForMain(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  const modifiers = new Set();
  let mainKey = null;
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (HOTKEY_MODIFIER_ALIASES[lower]) {
      modifiers.add(HOTKEY_MODIFIER_ALIASES[lower]);
      continue;
    }
    if (
      lower === 'control' ||
      lower === 'ctrl' ||
      lower === 'alt' ||
      lower === 'altgraph' ||
      lower === 'shift' ||
      lower === 'meta' ||
      lower === 'os' ||
      lower === 'command' ||
      lower === 'super'
    ) {
      return '';
    }
    if (HOTKEY_KEY_ALIASES[lower]) {
      mainKey = HOTKEY_KEY_ALIASES[lower];
    } else if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(part)) {
      mainKey = part.toUpperCase();
    } else if (/^[a-z0-9]$/i.test(part)) {
      mainKey = part.toUpperCase();
    } else if (/^numpad[0-9]$/i.test(part)) {
      mainKey = `Num${part.slice(6)}`;
    } else if (/^[`\-=[\]\\;',./]$/.test(part)) {
      mainKey = part;
    } else {
      return '';
    }
  }
  if (!mainKey) return '';
  const orderedMods = HOTKEY_MODIFIER_ORDER.filter((m) => modifiers.has(m));
  return [...orderedMods, mainKey].join('+');
}

function toElectronAcceleratorForMain(combo) {
  const normalized = normalizeHotkeyComboForMain(combo);
  if (!normalized) return null;
  return normalized
    .split('+')
    .map((part) => {
      if (part === 'Ctrl') return 'CommandOrControl';
      if (part === 'Meta') return 'Super';
      if (part === 'Esc') return 'Escape';
      if (part === 'Enter') return 'Return';
      if (/^Num([0-9])$/.test(part)) return `num${part.slice(3)}`;
      return part;
    })
    .join('+');
}

function loadStartupGlobalHotkeyBindings() {
  let hotkeysEnabled = true;
  let globalHotkeysEnabled = true;
  const rawHotkeys = { ...DEFAULT_GLOBAL_DESKTOP_HOTKEYS };

  try {
    const { dataDir } = getUserDataDirs();
    const prefsPath = path.join(dataDir, 'stagex-preferences.json');
    if (fs.existsSync(prefsPath)) {
      const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.hotkeysEnabled === 'boolean') {
          hotkeysEnabled = parsed.hotkeysEnabled;
        }
        if (typeof parsed.globalHotkeysEnabled === 'boolean') {
          globalHotkeysEnabled = parsed.globalHotkeysEnabled;
        }
        if (parsed.hotkeys && typeof parsed.hotkeys === 'object') {
          for (const actionId of Object.keys(DEFAULT_GLOBAL_DESKTOP_HOTKEYS)) {
            if (Object.prototype.hasOwnProperty.call(parsed.hotkeys, actionId)) {
              const val = parsed.hotkeys[actionId];
              if (val === '' || val === null) {
                rawHotkeys[actionId] = '';
              } else if (typeof val === 'string') {
                rawHotkeys[actionId] = val;
              }
            }
          }
        }
      }
    }
  } catch {
    // Fall back to canonical default global desktop hotkeys if preferences cannot be read yet
  }

  if (!hotkeysEnabled || !globalHotkeysEnabled) {
    return {};
  }

  const bindings = {};
  for (const [actionId, combo] of Object.entries(rawHotkeys)) {
    const accel = toElectronAcceleratorForMain(combo);
    if (accel) {
      bindings[actionId] = accel;
    }
  }
  return bindings;
}

function clearHotkeyRetryTimer() {
  if (hotkeyRetryTimer) {
    clearTimeout(hotkeyRetryTimer);
    hotkeyRetryTimer = null;
  }
}

function dispatchGlobalHotkey(actionId) {
  if (actionId === 'toggleHudOverlay') {
    toggleHudOverlayWindow('/hud?obs=true&overlay=true&scene=IN_GAME_HUD');
    return;
  }
  if (actionId === 'toggleHudOverlayInteract') {
    toggleHudOverlayInteractive();
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('stagex:global-hotkey', actionId);
  }
}

function applyGlobalHotkeys(bindings, { isRetry = false } = {}) {
  clearHotkeyRetryTimer();
  if (!isRetry) {
    hotkeyRetryAttempt = 0;
  }

  const nextMap = new Map();
  if (bindings && typeof bindings === 'object') {
    for (const [actionId, rawAccel] of Object.entries(bindings)) {
      if (typeof rawAccel !== 'string') continue;
      const accel = rawAccel.trim();
      if (!accel) continue;
      // Avoid duplicate accelerator collisions in Electron globalShortcut
      if (nextMap.has(accel)) continue;
      nextMap.set(accel, actionId);
    }
  }

  desiredGlobalBindings = {};
  for (const [accel, actionId] of nextMap.entries()) {
    desiredGlobalBindings[actionId] = accel;
  }

  // Unregister accelerators that are no longer desired or now map to a different action
  for (const [existingAccel, existingActionId] of Array.from(registeredGlobalAccelerators.entries())) {
    if (nextMap.get(existingAccel) !== existingActionId) {
      try {
        globalShortcut.unregister(existingAccel);
      } catch {
        // Ignore
      }
      registeredGlobalAccelerators.delete(existingAccel);
    }
  }

  const registered = [];
  const failed = [];

  for (const [accel, actionId] of nextMap.entries()) {
    if (registeredGlobalAccelerators.get(accel) === actionId && globalShortcut.isRegistered(accel)) {
      registered.push(`${actionId}:${accel}`);
      continue;
    }
    try {
      const ok = globalShortcut.register(accel, () => dispatchGlobalHotkey(actionId));
      if (ok) {
        registeredGlobalAccelerators.set(accel, actionId);
        registered.push(`${actionId}:${accel}`);
      } else {
        failed.push(`${actionId}:${accel}`);
      }
    } catch {
      failed.push(`${actionId}:${accel}`);
    }
  }

  if (failed.length > 0 && !isQuitting && hotkeyRetryAttempt < HOTKEY_RETRY_DELAYS_MS.length) {
    const delayMs = HOTKEY_RETRY_DELAYS_MS[hotkeyRetryAttempt];
    hotkeyRetryAttempt += 1;
    hotkeyRetryTimer = setTimeout(() => {
      hotkeyRetryTimer = null;
      if (!isQuitting) {
        applyGlobalHotkeys(desiredGlobalBindings, { isRetry: true });
      }
    }, delayMs);
    if (typeof hotkeyRetryTimer.unref === 'function') {
      hotkeyRetryTimer.unref();
    }
  }

  return { ok: true, registered, failed };
}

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

  function getChromeCompatibleUserAgent(rawUa) {
    return String(rawUa || '')
      .replace(/\sElectron\/[^\s]+/gi, '')
      .replace(/\sStageX[^\s]*/gi, '')
      .replace(/\sstagex-hud\/[^\s]+/gi, '')
      .trim();
  }

  function isAllowedAuthPopupUrl(rawUrl) {
    if (!rawUrl || rawUrl === 'about:blank') {
      return true;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.origin === info.baseUrl) {
        return true;
      }
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'google.com' ||
        host.endsWith('.google.com') ||
        host.endsWith('.firebaseapp.com') ||
        host.endsWith('.web.app') ||
        host.endsWith('.googleusercontent.com') ||
        host.endsWith('.gstatic.com')
      );
    } catch {
      return false;
    }
  }

  // IMPORTANT: sandbox must match mainWindow's sandbox: false. Mismatched sandbox flags
  // cause Electron to open the popup window visually while returning null to window.open(),
  // which triggers Firebase auth/popup-blocked and breaks window.opener postMessage.
  const buildAuthPopupResponse = () => ({
    action: 'allow',
    overrideBrowserWindowOptions: {
      width: 520,
      height: 680,
      autoHideMenuBar: true,
      modal: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    },
  });

  const handleExternalOrAuthWindowOpen = ({ url }) => {
    if (isAllowedAuthPopupUrl(url)) {
      return buildAuthPopupResponse();
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore malformed URLs
    }
    return { action: 'deny' };
  };

  const attachAuthPopupHandlers = (childWindow) => {
    if (!childWindow || childWindow.isDestroyed()) return;
    const cleanUa = getChromeCompatibleUserAgent(childWindow.webContents.getUserAgent());
    if (cleanUa) {
      childWindow.webContents.setUserAgent(cleanUa);
    }
    childWindow.webContents.setWindowOpenHandler(handleExternalOrAuthWindowOpen);
    childWindow.webContents.on('did-create-window', (nestedChild, nestedDetails) => {
      if (isAllowedAuthPopupUrl(nestedDetails.url)) {
        attachAuthPopupHandlers(nestedChild);
      }
    });
  };

  mainWindow.webContents.on('did-create-window', (childWindow, details) => {
    if (isAllowedAuthPopupUrl(details.url)) {
      attachAuthPopupHandlers(childWindow);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(handleExternalOrAuthWindowOpen);

  mainWindow.on('hide', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('stagex:window-hidden', true);
    }
  });

  mainWindow.on('minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('stagex:window-hidden', true);
    }
  });

  mainWindow.on('show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('stagex:window-hidden', false);
    }
    if (Object.keys(desiredGlobalBindings).length > 0) {
      applyGlobalHotkeys(desiredGlobalBindings, { isRetry: true });
    }
  });

  mainWindow.on('restore', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('stagex:window-hidden', false);
    }
  });

  mainWindow.on('focus', () => {
    if (Object.keys(desiredGlobalBindings).length > 0) {
      applyGlobalHotkeys(desiredGlobalBindings, { isRetry: true });
    }
  });

  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    if (tray && !tray.isDestroyed()) {
      event.preventDefault();
      mainWindow.hide();
      if (process.platform === 'win32' && !hasShownTrayBalloon) {
        hasShownTrayBalloon = true;
        try {
          tray.displayBalloon({
            title: 'StageX HUD is still running',
            content:
              'Minimized to system tray to keep CS2 GSI and OBS HUD live. Right-click the tray icon to quit.',
          });
        } catch {
          // Ignore if OS suppresses tray balloons
        }
      }
    }
  });

  mainWindow.on('closed', () => {
    if (mainLoadRetryTimer) {
      clearTimeout(mainLoadRetryTimer);
      mainLoadRetryTimer = null;
    }
    if (isQuitting) {
      closeHudOverlayWindow();
    }
    mainWindow = null;
  });

  void mainWindow.loadURL(info.directorUrl);
}

function showMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
    mainWindow.focus();
    return;
  }
  if (!isQuitting) {
    createMainWindow();
  }
}

function quitApp() {
  isQuitting = true;
  app.quit();
}

function createTrayIcon() {
  const iconPath = getIconPath();
  if (!iconPath) {
    return nativeImage.createEmpty();
  }
  const img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) {
    return img;
  }
  if (process.platform !== 'win32' || !iconPath.toLowerCase().endsWith('.ico')) {
    return img.resize({ width: 16, height: 16 });
  }
  return img;
}

function refreshTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const overlayState = getHudOverlayState();
  const overlayOpen = overlayState.isOpen;
  const template = [
    {
      label: 'Open StageX Director',
      click: () => showMainWindow(),
    },
    { type: 'separator' },
    {
      label: 'In-Game HUD Overlay',
      type: 'checkbox',
      checked: overlayOpen,
      click: () => toggleHudOverlayWindow('/hud?obs=true&overlay=true&scene=IN_GAME_HUD'),
    },
    {
      label: 'Overlay Cursor / Interact Mode (Alt+I)',
      type: 'checkbox',
      enabled: overlayOpen,
      checked: Boolean(overlayState.interactive),
      click: () => toggleHudOverlayInteractive(),
    },
    {
      label: 'Open HUD Preview (16:9)',
      click: () => openHudPreviewWindow('/hud?obs=true'),
    },
    {
      label: 'Copy OBS HUD URL',
      click: () => {
        const info = getServerInfo();
        clipboard.writeText(info.obsHudUrl);
      },
    },
    {
      label: 'Open Data & Uploads Folder',
      click: () => {
        const { dataDir } = getUserDataDirs();
        void shell.openPath(path.dirname(dataDir));
      },
    },
    { type: 'separator' },
    {
      label: `StageX HUD v${app.getVersion()} (Port ${activePort})`,
      enabled: false,
    },
    {
      label: 'Quit StageX HUD',
      click: () => quitApp(),
    },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
  tray.setToolTip(`StageX HUD — GSI & OBS Broadcast Running (Port ${activePort})`);
}

function createTray() {
  if (tray && !tray.isDestroyed()) {
    refreshTrayMenu();
    return;
  }
  tray = new Tray(createTrayIcon());
  tray.on('click', () => showMainWindow());
  tray.on('double-click', () => showMainWindow());
  refreshTrayMenu();
}

function destroyTray() {
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
  }
  tray = null;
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
      // Allow the optional HUD Preview window to throttle when behind CS2/OBS
      // so it does not burn CPU rendering a duplicate HUD in software mode.
      backgroundThrottling: true,
    },
  });

  hudWindow.on('closed', () => {
    hudWindow = null;
  });

  void hudWindow.loadURL(targetUrl);
  return true;
}

function getHudOverlayState() {
  const isOpen = Boolean(overlayWindow && !overlayWindow.isDestroyed());
  return {
    isOpen,
    interactive: isOpen && overlayInteractive,
  };
}

function broadcastHudOverlayState() {
  const state = getHudOverlayState();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('stagex:hud-overlay-state', state);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('stagex:hud-overlay-state', state);
  }
  refreshTrayMenu();
}

function syncOverlayBounds() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  overlayWindow.setBounds({ x, y, width, height });
}

function setHudOverlayInteractive(active) {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    overlayInteractive = false;
    broadcastHudOverlayState();
    return getHudOverlayState();
  }
  overlayInteractive = Boolean(active);
  syncOverlayBounds();
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  if (overlayInteractive) {
    // Allow OS focus & free cursor directly over borderless CS:GO/CS2 without alt-tabbing
    overlayWindow.setFocusable(true);
    overlayWindow.setIgnoreMouseEvents(false);
    overlayWindow.show();
    overlayWindow.focus();
  } else {
    // Restore click-through and return foreground focus back to the game
    overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    overlayWindow.blur();
    overlayWindow.setFocusable(false);
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  }
  broadcastHudOverlayState();
  return getHudOverlayState();
}

function toggleHudOverlayInteractive() {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return getHudOverlayState();
  }
  return setHudOverlayInteractive(!overlayInteractive);
}

function closeHudOverlayWindow() {
  overlayInteractive = false;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
  }
  overlayWindow = null;
  broadcastHudOverlayState();
  return { isOpen: false, interactive: false };
}

const HUD_OVERLAY_DEFAULT_ROUTE = '/hud?obs=true&overlay=true&scene=IN_GAME_HUD';

function openHudOverlayWindow(_routePath = HUD_OVERLAY_DEFAULT_ROUTE) {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    syncOverlayBounds();
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    if (overlayInteractive) {
      overlayWindow.setFocusable(true);
      overlayWindow.setIgnoreMouseEvents(false);
      overlayWindow.show();
      overlayWindow.focus();
    } else {
      overlayWindow.setIgnoreMouseEvents(true, { forward: true });
      overlayWindow.showInactive();
    }
    broadcastHudOverlayState();
    return getHudOverlayState();
  }

  const info = getServerInfo();
  const targetUrl = `${info.baseUrl}${HUD_OVERLAY_DEFAULT_ROUTE}`;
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
    overlayInteractive = false;
    overlayWindow = null;
    broadcastHudOverlayState();
  });

  void overlayWindow.loadURL(targetUrl);
  broadcastHudOverlayState();
  return { isOpen: true, interactive: false };
}

function toggleHudOverlayWindow(routePath = HUD_OVERLAY_DEFAULT_ROUTE) {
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
          click: () => toggleHudOverlayWindow(HUD_OVERLAY_DEFAULT_ROUTE),
        },
        {
          label: 'Toggle Overlay Cursor / Interact Mode',
          accelerator: 'Alt+I',
          click: () => toggleHudOverlayInteractive(),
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
          label: 'Hide to System Tray',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.hide();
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
        {
          label: 'Quit StageX HUD',
          accelerator: 'CmdOrCtrl+Q',
          click: () => quitApp(),
        },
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

  ipcMain.handle('stagex:sync-global-hotkeys', (event, bindings) => {
    // Only allow the main Director window to update OS-wide global shortcuts
    if (mainWindow && !mainWindow.isDestroyed() && event.sender !== mainWindow.webContents) {
      return { ok: false, registered: [], failed: [] };
    }
    return applyGlobalHotkeys(bindings);
  });

  ipcMain.on('stagex:set-overlay-ignore-mouse', (event, ignore) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    if (event.sender !== overlayWindow.webContents) return;
    // Never let hover-leave lock out clicks while Interact/Cursor Mode is pinned ON
    if (overlayInteractive) return;
    if (ignore) {
      overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      overlayWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('stagex:set-overlay-interactive', (event, active) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    const fromOverlay = event.sender === overlayWindow.webContents;
    const fromMain = mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents;
    if (!fromOverlay && !fromMain) return;
    setHudOverlayInteractive(Boolean(active));
  });

  ipcMain.handle('stagex:toggle-overlay-interactive', () => {
    return toggleHudOverlayInteractive();
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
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
      createTray();
      applyGlobalHotkeys(loadStartupGlobalHotkeyBindings());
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
      quitApp();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    clearHotkeyRetryTimer();
    closeHudOverlayWindow();
    if (hudWindow && !hudWindow.isDestroyed()) {
      hudWindow.close();
    }
    destroyTray();
    stopPowerSaveBlocker();
    stopEmbeddedServer();
  });

  app.on('will-quit', () => {
    isQuitting = true;
    clearHotkeyRetryTimer();
    registeredGlobalAccelerators.clear();
    try {
      globalShortcut.unregisterAll();
    } catch {
      // Ignore
    }
    destroyTray();
    stopPowerSaveBlocker();
    stopEmbeddedServer();
  });

  app.on('window-all-closed', () => {
    if (!isQuitting && tray && !tray.isDestroyed()) {
      return;
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    showMainWindow();
  });
}
