import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  Cs2CommandBridge,
  SERVERDATA_AUTH,
  SERVERDATA_AUTH_RESPONSE,
  SERVERDATA_EXECCOMMAND,
  SERVERDATA_RESPONSE_VALUE,
  decodeSourceRconPackets,
  encodeSourceRconPacket,
  normalizeNetconPort,
  sanitizeCs2Command,
  splitNetconCommandLines,
} from './cs2CommandBridge';
import { inferGameSourceFromNetconLine } from '../src/utils/stagexLogic';
import { getCommandCompatWarning } from '../src/utils/csConsoleCommands';

test('sanitizeCs2Command accepts allowlisted observer, camera, and demo commands', () => {
  const valid = [
    'spec_player 3',
    'spec_player 10',
    'spec_player "s1mple"',
    'spec_player "NiKo"',
    'spec_player_by_name "m0NESY"',
    'spec_player_by_name PlayerA',
    'spec_autodirector 0; spec_mode 4',
    'spec_autodirector 0; spec_mode 4; spec_player_by_accountid 52079950',
    'spec_replay_autostart 0; spec_mode 4',
    'spec_mode 4',
    'demo_timescale 0.5',
    'demo_gototick 12800',
    'spec_mode 6; spec_goto -150 -1680 180 28 140',
    'cl_draw_only_deathnotices 1; spec_autodirector 0',
    'cl_obs_interp_enable 0',
    'apply_crosshair_code CSGO-yETJj-4nmYh-Usyvb-nPnFp-cSeZH',
    'apply_crosshair_code CSKMESuMCjkQGv6fnA8ypUAO2zLXRxatBLE9yRBifhuKUU',
    'viewmodel_fov 68',
    'viewmodel_offset_x 2.5',
    'viewmodel_offset_y 2',
    'viewmodel_offset_z -1',
    'demo_togglepause',
    'switchhands',
    'cl_righthand 0',
    'demo_goto 12800',
    'demo_goto +500 relative',
    'volume 0.5',
    'r_fullscreen_gamma 2.2',
    'cl_hud_telemetry_frametime_show 2',
    'cq_netgraph 1',
  ];

  for (const cmd of valid) {
    const res = sanitizeCs2Command(cmd);
    assert.equal(res.ok, true, `Expected "${cmd}" to be allowed`);
  }

  // Exact Windows backslash demo path reported by user
  const userDemo = sanitizeCs2Command(
    'playdemo D:\\ESL-Pro-League-Season10-Finals-astralis-vs-mousesports-bo3\\astralis-vs-mousesports-m1-train.dem',
  );
  assert.deepEqual(userDemo, {
    ok: true,
    cmd: 'playdemo D:/ESL-Pro-League-Season10-Finals-astralis-vs-mousesports-bo3/astralis-vs-mousesports-m1-train.dem',
  });

  // Path with spaces gets normalized and quoted automatically
  const spacedDemo = sanitizeCs2Command('playdemo D:\\My Demos\\astralis train.dem');
  assert.deepEqual(spacedDemo, {
    ok: true,
    cmd: 'playdemo "D:/My Demos/astralis train.dem"',
  });

  // Compatibility mismatch warnings between CS:GO Legacy and CS2
  assert.ok(getCommandCompatWarning('cl_righthand', 'CS2', 'UNKNOWN'));
  assert.ok(getCommandCompatWarning('switchhands', 'CSGO_LEGACY', 'UNKNOWN'));
  assert.equal(getCommandCompatWarning('playdemo', 'CS2', 'UNKNOWN'), null);
  assert.equal(getCommandCompatWarning('playdemo', 'CSGO_LEGACY', 'UNKNOWN'), null);
});

test('sanitizeCs2Command blocks disallowed commands, injection attempts, and invalid arguments', () => {
  const blocked = [
    '',
    '   ',
    'quit',
    'exit',
    'exec evil.cfg',
    'bind F11 "quit"',
    'spec_player 3; quit',
    'spec_player 0',
    'spec_mode 4; spec_player 6',
    'spec_autodirector 0; spec_mode 4; spec_player 0',
    'spec_autodirector 0; spec_mode 4; spec_player "s1mple"',
    'spec_replay_autostart 0; spec_mode 4; spec_player 2',
    'spec_player "bad;quit"',
    'spec_player "unbalanced',
    'spec_player ""',
    'spec_mode 4; spec_player_by_name "m0NESY"',
    'spec_player_by_name ""',
    'spec_player_by_name "bad;quit"',
    'spec_player 3\nquit',
    'spec_player 999',
    'spec_player_by_accountid -5',
    'spec_player_by_accountid 5000000000',
    'demo_gototick -1',
    'spec_mode 9',
    'demo_timescale 99',
    'spec_goto 1 2',
    'echo $(whoami)',
    'echo `id`',
    'sv_cheats 1',
    'rcon_password secret',
    'playdemo',
    'playdemo ..\\secret.dem',
    'playdemo \\\\server\\share\\match.dem',
    'playdemo http://example.com/match.dem',
    'playdemo D:\\match.dem; quit',
  ];

  for (const cmd of blocked) {
    const res = sanitizeCs2Command(cmd);
    assert.equal(res.ok, false, `Expected "${cmd}" to be rejected`);
  }
});

test('splitNetconCommandLines splits unquoted semicolons into individual console lines', () => {
  assert.deepEqual(
    splitNetconCommandLines('spec_autodirector 0; spec_mode 4; spec_player_by_accountid 12345'),
    ['spec_autodirector 0', 'spec_mode 4', 'spec_player_by_accountid 12345'],
  );
  assert.deepEqual(splitNetconCommandLines('echo "a;b"; spec_mode 4'), [
    'echo "a;b"',
    'spec_mode 4',
  ]);
});

test('Cs2CommandBridge dispatches multi-line commands over NetCon TCP, tracks RX telemetry, and auto-reconnects', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-data-'));
  const receivedLines: string[] = [];
  const activeSockets: net.Socket[] = [];

  const server = net.createServer((socket) => {
    activeSockets.push(socket);
    socket.write('CS:GO NetCon Ready\n');
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const parts = buffer.split('\n');
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        if (line.trim()) receivedLines.push(line);
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    commandToken: 'test-secret',
    netconTimeoutMs: 250,
  });

  try {
    assert.equal(bridge.isTokenValid('wrong'), false);
    assert.equal(bridge.isTokenValid('test-secret'), true);

    bridge.updateConfig({
      netconPort: port,
      minDispatchIntervalMs: 40,
    });

    const refreshed = await bridge.refreshStatus('CSGO_LEGACY');
    assert.equal(refreshed.transportMode, 'NETCON');
    assert.equal(refreshed.netconConnected, true);

    const probe = await bridge.testNetconConnection('CSGO_LEGACY');
    assert.equal(probe.ok, true);
    assert.equal(probe.connected, true);
    assert.equal(probe.port, port);

    const res1 = await bridge.executeCommand(
      'spec_autodirector 0; spec_mode 4; spec_player_by_accountid 52079950',
      'smart_observer',
      'CS2',
    );
    assert.equal(res1.ok, true);
    assert.equal(res1.transport, 'netcon');
    assert.equal(res1.written, false);
    assert.equal(res1.keypressStatus, 'not_needed_netcon');

    await new Promise((r) => setTimeout(r, 35));
    assert.deepEqual(receivedLines, [
      'spec_autodirector 0',
      'spec_mode 4',
      'spec_player_by_accountid 52079950',
    ]);
    assert.equal(bridge.getStatus('CS2').netconLastRxText, 'CS:GO NetCon Ready');

    // Simulate transient socket drop, then verify automatic reconnect on next command
    for (const sock of activeSockets) {
      sock.destroy();
    }
    await new Promise((r) => setTimeout(r, 25));

    const res2 = await bridge.executeCommand('demo_togglepause', 'manual', 'CSGO_LEGACY');
    assert.equal(res2.ok, true);
    assert.equal(res2.transport, 'netcon');

    await new Promise((r) => setTimeout(r, 35));
    assert.deepEqual(receivedLines, [
      'spec_autodirector 0',
      'spec_mode 4',
      'spec_player_by_accountid 52079950',
      'demo_togglepause',
    ]);

    // Disallowed command must still be blocked even with NetCon live
    const blocked = await bridge.executeCommand('quit', 'manual', 'CSGO_LEGACY');
    assert.equal(blocked.ok, false);
    assert.equal(receivedLines.length, 4);
  } finally {
    bridge.destroyNetconSocket();
    for (const sock of activeSockets) {
      sock.destroy();
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge returns ok: false with clear -netconport guidance when NetCon port is closed', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-closed-data-'));

  const tempServer = net.createServer();
  await new Promise<void>((resolve) => tempServer.listen(0, '127.0.0.1', () => resolve()));
  const closedPort = (tempServer.address() as net.AddressInfo).port;
  await new Promise<void>((resolve) => tempServer.close(() => resolve()));

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 150,
  });

  try {
    assert.equal(normalizeNetconPort(0), null);
    assert.equal(normalizeNetconPort(65536), null);
    assert.equal(normalizeNetconPort(2121), 2121);

    bridge.updateConfig({
      netconPort: closedPort,
      minDispatchIntervalMs: 40,
    });
    // Invalid port update should be ignored
    bridge.updateConfig({ netconPort: 99999 });
    assert.equal(bridge.getStatus().netconPort, closedPort);

    const probe = await bridge.testNetconConnection();
    assert.equal(probe.ok, false);
    assert.equal(probe.connected, false);
    assert.ok(probe.detail.includes(`-netconport ${closedPort}`));

    const res = await bridge.executeCommand('spec_mode 4', 'smart_observer', 'CSGO_LEGACY');
    assert.equal(res.ok, false);
    assert.equal(res.transport, 'netcon');
    assert.equal(res.written, false);
    assert.equal(res.keypressStatus, 'failed');
    assert.ok(res.error?.includes(`-netconport ${closedPort}`));
    assert.equal(bridge.getStatus().netconConnected, false);
  } finally {
    bridge.destroyNetconSocket();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge authenticates and dispatches zero-keybind observer relay commands over Source RCON TCP', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-rcon-data-'));
  const receivedRconCommands: string[] = [];
  const sockets: net.Socket[] = [];

  const rconServer = net.createServer((socket) => {
    sockets.push(socket);
    let rx: Buffer = Buffer.alloc(0);
    let authed = false;

    socket.on('data', (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      const { packets, remainder } = decodeSourceRconPackets(rx);
      rx = remainder;

      for (const pkt of packets) {
        if (pkt.type === SERVERDATA_AUTH) {
          socket.write(encodeSourceRconPacket(pkt.id, SERVERDATA_RESPONSE_VALUE, ''));
          if (pkt.body === 'stage-rcon-secret') {
            authed = true;
            socket.write(encodeSourceRconPacket(pkt.id, SERVERDATA_AUTH_RESPONSE, ''));
          } else {
            authed = false;
            socket.write(encodeSourceRconPacket(-1, SERVERDATA_AUTH_RESPONSE, ''));
          }
        } else if (pkt.type === SERVERDATA_EXECCOMMAND) {
          if (!authed) {
            socket.destroy();
            return;
          }
          receivedRconCommands.push(pkt.body);
          socket.write(encodeSourceRconPacket(pkt.id, SERVERDATA_RESPONSE_VALUE, `Executed: ${pkt.body}`));
        }
      }
    });
  });

  await new Promise<void>((resolve) => rconServer.listen(0, '127.0.0.1', () => resolve()));
  const rconPort = (rconServer.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    rconTimeoutMs: 600,
  });

  try {
    bridge.updateConfig({
      transportMode: 'SERVER_RCON',
      rconHost: '127.0.0.1',
      rconPort,
      rconPassword: 'wrong-password',
      rconRelayCommand: 'stagex_obs',
      minDispatchIntervalMs: 40,
    });

    const badProbe = await bridge.testRconConnection('CS2');
    assert.equal(badProbe.ok, false);
    assert.equal(badProbe.connected, false);
    assert.ok(badProbe.detail.includes('authentication failed'));

    bridge.updateConfig({
      rconPassword: 'stage-rcon-secret',
    });

    // Verify write-only password security: status must never leak raw rconPassword
    const statusJson = JSON.stringify(bridge.getStatus('CS2'));
    assert.equal(statusJson.includes('stage-rcon-secret'), false);
    assert.equal(bridge.getStatus('CS2').rconPasswordConfigured, true);

    const goodProbe = await bridge.testRconConnection('CS2');
    assert.equal(goodProbe.ok, true);
    assert.equal(goodProbe.connected, true);

    // Without configured observerSteamId AND before live GSI provider.steamid, return clear guidance
    const missingSid = await bridge.executeCommand('spec_player 3', 'smart_observer', 'CS2');
    assert.equal(missingSid.ok, false);
    assert.ok(missingSid.error?.includes('SteamID64'));

    // Passing live GSI provider.steamid auto-resolves the observer client for RCON relay
    const resMode = await bridge.executeCommand(
      'spec_autodirector 0; spec_mode 4',
      'smart_observer',
      'CS2',
      '76561198012345678',
    );
    assert.equal(resMode.ok, true);
    assert.equal(resMode.transport, 'rcon');
    assert.equal(resMode.keypressStatus, 'not_needed_rcon');

    await new Promise((r) => setTimeout(r, 50));

    const resPlayer = await bridge.executeCommand(
      'spec_player 3',
      'smart_observer',
      'CS2',
      '76561198012345678',
    );
    assert.equal(resPlayer.ok, true);
    assert.equal(resPlayer.transport, 'rcon');
    assert.equal(resPlayer.keypressStatus, 'not_needed_rcon');
    assert.deepEqual(receivedRconCommands.slice(-3), [
      'stagex_obs 76561198012345678 "spec_autodirector 0"',
      'stagex_obs 76561198012345678 "spec_mode 4"',
      'stagex_obs 76561198012345678 "spec_player 3"',
    ]);
  } finally {
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => rconServer.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge sends long HLAE command batches sequentially one command per TCP write', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-onebyone-data-'));
  const rawWriteChunks: string[] = [];
  const receivedLines: string[] = [];
  const sockets: net.Socket[] = [];

  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      rawWriteChunks.push(text);
      for (const line of text.split('\n')) {
        if (line.trim()) receivedLines.push(line.trim());
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 250,
    netconInterCommandDelayMs: 12,
  });

  try {
    bridge.updateConfig({
      netconPort: port,
      minDispatchIntervalMs: 40,
    });

    const longBatch = [
      'mirv_replace_name byXuid clear',
      'mirv_replace_name byUserId clear',
      'mirv_replace_name byXuid add x76561198010511021 "AST gla1ve"',
      'mirv_replace_name byXuid add x76561197990682262 "AST Xyp9x"',
      'mirv_replace_name byXuid add x76561197979669175 "AST k0nfig"',
      'mirv_replace_name byXuid add x76561198040000001 "AST farlig"',
    ];

    const res = await bridge.executeValidatedHlaeCommands(longBatch, 'hlae_names', 'CS2');
    assert.equal(res.ok, true);
    await new Promise((r) => setTimeout(r, 40));

    assert.deepEqual(receivedLines, longBatch);
    assert.equal(rawWriteChunks.length, longBatch.length);
    for (let i = 0; i < longBatch.length; i += 1) {
      assert.equal(rawWriteChunks[i], `${longBatch[i]}\n`);
    }
  } finally {
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge onNetconLine detects CS:GO Legacy vs CS2 console banners', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-gamever-'));
  const sockets: net.Socket[] = [];
  let banner = 'CS:GO NetCon Ready\n';

  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.write(banner);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 250,
  });

  const inferredGames: string[] = [];
  bridge.onNetconLine((line) => {
    const inferred = inferGameSourceFromNetconLine(line);
    if (inferred !== 'UNKNOWN') inferredGames.push(inferred);
  });

  try {
    bridge.updateConfig({ netconPort: port });
    await bridge.testNetconConnection();
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(inferredGames.includes('CSGO_LEGACY'));

    banner = 'AfxHookSource2 initialized\n';
    bridge.destroyNetconSocket();
    await bridge.testNetconConnection();
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(inferredGames.includes('CS2'));
  } finally {
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge schedules HLAE startup commands, flushes once on NetCon connect, and reapplies once on first GSI packet', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-startup-'));
  const receivedLines: string[] = [];
  const sockets: net.Socket[] = [];

  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on('data', (chunk) => {
      for (const line of chunk.toString('utf8').split('\n')) {
        if (line.trim()) receivedLines.push(line.trim());
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 250,
    netconInterCommandDelayMs: 5,
  });

  const startupCmds = [
    'cl_drawhud 1',
    'cl_draw_only_deathnotices 1',
    'cl_drawhud_force_deathnotices -1',
    'fps_max 0',
    'snd_mute_losefocus 0',
    'engine_no_focus_sleep 0',
  ];

  try {
    bridge.updateConfig({
      netconPort: port,
      minDispatchIntervalMs: 40,
    });

    bridge.scheduleStartupCommands(startupCmds, 'CS2', 60_000);
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(receivedLines, startupCmds);

    // First GSI packet after launch triggers one-shot reapply
    bridge.notifyGsiPacketForStartup();
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(receivedLines, [...startupCmds, ...startupCmds]);

    // Subsequent GSI packets must NOT re-apply again
    bridge.notifyGsiPacketForStartup();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(receivedLines.length, startupCmds.length * 2);
  } finally {
    bridge.clearStartupTimers();
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge sends spec_mode 5 and spec_mode 4 atomically in one TCP packet to prevent 3rd-person flicker', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-eyelock-'));
  const receivedChunks: string[] = [];
  const sockets: net.Socket[] = [];

  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on('data', (chunk) => {
      receivedChunks.push(chunk.toString('utf8'));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 250,
    netconInterCommandDelayMs: 45,
  });

  try {
    bridge.updateConfig({ netconPort: port, minDispatchIntervalMs: 40 });
    const res = await bridge.executeCommand(
      'cl_spec_mode 4; spec_mode 5; spec_mode 4',
      'smart_observer',
      'CSGO_LEGACY',
    );
    assert.equal(res.ok, true);
    await new Promise((r) => setTimeout(r, 70));

    const combined = receivedChunks.join('');
    assert.equal(combined, 'cl_spec_mode 4\nspec_mode 5\nspec_mode 4\n');
    assert.ok(
      receivedChunks.some((chunk) => chunk.includes('spec_mode 5\nspec_mode 4\n')),
      `Expected spec_mode 5 + spec_mode 4 in single TCP write, got chunks: ${JSON.stringify(receivedChunks)}`,
    );

    receivedChunks.length = 0;
    const cs2Res = await bridge.executeCommand(
      'cl_spec_mode 2; spec_mode 3; spec_mode 2',
      'smart_observer',
      'CS2',
    );
    assert.equal(cs2Res.ok, true);
    await new Promise((r) => setTimeout(r, 70));

    const cs2Combined = receivedChunks.join('');
    assert.equal(cs2Combined, 'cl_spec_mode 2\nspec_mode 3\nspec_mode 2\n');
    assert.ok(
      receivedChunks.some((chunk) => chunk.includes('spec_mode 3\nspec_mode 2\n')),
      `Expected spec_mode 3 + spec_mode 2 in single TCP write, got chunks: ${JSON.stringify(receivedChunks)}`,
    );
  } finally {
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('sanitizeCs2Command allows safe mirv_* and diagnostic commands while still rejecting unsafe or batched spec_player', () => {
  const mirvGlow = sanitizeCs2Command('mirv_glow 1');
  assert.equal(mirvGlow.ok, true);
  if (mirvGlow.ok) {
    assert.equal(mirvGlow.cmd, 'mirv_glow 1');
  }

  const mirvReplace = sanitizeCs2Command('mirv_replace_name byXuid add x76561198010511021 "a;b"');
  assert.equal(mirvReplace.ok, true);
  if (mirvReplace.ok) {
    assert.equal(mirvReplace.cmd, 'mirv_replace_name byXuid add x76561198010511021 "a;b"');
    assert.deepEqual(splitNetconCommandLines(mirvReplace.cmd), [
      'mirv_replace_name byXuid add x76561198010511021 "a;b"',
    ]);
  }

  const mirvColors = sanitizeCs2Command('mirv_colors glow ct 0 180 255 255; status; demoui');
  assert.equal(mirvColors.ok, true);
  if (mirvColors.ok) {
    assert.deepEqual(splitNetconCommandLines(mirvColors.cmd), [
      'mirv_colors glow ct 0 180 255 255',
      'status',
      'demoui',
    ]);
  }

  assert.equal(sanitizeCs2Command('quit').ok, false);
  assert.equal(sanitizeCs2Command('sv_cheats 1').ok, false);
  assert.equal(sanitizeCs2Command('spec_mode 4; spec_player 6').ok, false);
});

test('Cs2CommandBridge coalesces concurrent NetCon connection attempts onto one socket', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-coalesce-'));
  let connectCount = 0;
  const sockets: net.Socket[] = [];

  const server = net.createServer((socket) => {
    connectCount += 1;
    sockets.push(socket);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 300,
    netconInterCommandDelayMs: 10,
  });

  try {
    bridge.updateConfig({ netconPort: port });
    const [statusA, statusB, testRes] = await Promise.all([
      bridge.refreshStatus(),
      bridge.refreshStatus(),
      bridge.testNetconConnection(),
    ]);
    assert.equal(statusA.netconConnected, true);
    assert.equal(statusB.netconConnected, true);
    assert.equal(testRes.ok, true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(connectCount, 1);
  } finally {
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge recovers queue cleanly after stalled/dropped NetCon socket without deadlocking', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-recover-'));
  const receivedAfterRecover: string[] = [];
  let connectionIdx = 0;
  const sockets: net.Socket[] = [];

  const server = net.createServer((socket) => {
    connectionIdx += 1;
    sockets.push(socket);
    const idx = connectionIdx;
    socket.on('data', (chunk) => {
      if (idx === 1) {
        // Simulate a half-open/stalled socket that closes right after receiving partial traffic
        socket.destroy();
        return;
      }
      receivedAfterRecover.push(chunk.toString('utf8'));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 120,
    netconInterCommandDelayMs: 10,
  });

  try {
    bridge.updateConfig({ netconPort: port, minDispatchIntervalMs: 40 });
    // First command writes to connection #1 (which destroys socket), wait briefly, then send follow-up
    const first = await bridge.executeCommand('spec_player 2', 'manual', 'CS2');
    assert.equal(first.ok, true);
    await new Promise((r) => setTimeout(r, 60));

    const second = await bridge.executeCommand('spec_player 5', 'manual', 'CS2');
    assert.equal(second.ok, true);
    await new Promise((r) => setTimeout(r, 60));

    assert.ok(
      receivedAfterRecover.join('').includes('spec_player 5\n'),
      `Expected recovered connection to receive spec_player 5, got: ${JSON.stringify(receivedAfterRecover)}`,
    );
  } finally {
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge skips redundant mirv_pgl/mirv_script_load on GSI reapply when MIRV is already connected', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-mirv-skip-'));
  const receivedLines: string[] = [];
  const sockets: net.Socket[] = [];

  const server = net.createServer((socket) => {
    sockets.push(socket);
    let buf = '';
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const parts = buf.split('\n');
      buf = parts.pop() ?? '';
      for (const p of parts) {
        if (p.trim()) receivedLines.push(p.trim());
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 250,
    netconInterCommandDelayMs: 5,
  });

  const startupCmds = [
    'cl_drawhud 1',
    'mirv_pgl url "ws://127.0.0.1:3000/mirv"',
    'mirv_pgl events enable 1',
    'mirv_pgl start',
  ];

  try {
    bridge.updateConfig({ netconPort: port, minDispatchIntervalMs: 40 });
    bridge.scheduleStartupCommands(startupCmds, 'CSGO_LEGACY', 60_000);
    await new Promise((r) => setTimeout(r, 140));
    assert.deepEqual(receivedLines, startupCmds);

    // When MIRV WebSocket is already connected, GSI reapply only re-sends non-mirv startup cvars
    bridge.notifyGsiPacketForStartup({ skipMirvReapply: true });
    await new Promise((r) => setTimeout(r, 140));
    assert.deepEqual(receivedLines, [...startupCmds, 'cl_drawhud 1']);
  } finally {
    bridge.clearStartupTimers();
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Cs2CommandBridge.executeCommandBatch dispatches atomic CS2 POV switch burst and rejects disallowed or compound spec_player entries', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-netcon-batch-'));
  const receivedLines: string[] = [];
  const sockets: net.Socket[] = [];

  const server = net.createServer((socket) => {
    sockets.push(socket);
    let buf = '';
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const parts = buf.split('\n');
      buf = parts.pop() ?? '';
      for (const p of parts) {
        if (p.trim()) receivedLines.push(p.trim());
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;

  const bridge = new Cs2CommandBridge({
    dataDir,
    netconTimeoutMs: 300,
    netconInterCommandDelayMs: 5,
  });

  try {
    bridge.updateConfig({ netconPort: port, minDispatchIntervalMs: 40 });

    const okBatch = await bridge.executeCommandBatch(
      ['spec_autodirector 0', 'spec_player 3', 'spec_mode 4'],
      'manual',
      'CS2',
    );
    assert.equal(okBatch.ok, true);
    assert.equal(okBatch.transport, 'netcon');
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(receivedLines, ['spec_autodirector 0', 'spec_player 3', 'spec_mode 4']);

    // Batch containing a disallowed command must fail atomically without writing anything
    const badBatch = await bridge.executeCommandBatch(
      ['spec_autodirector 0', 'quit', 'spec_player 4'],
      'manual',
      'CS2',
    );
    assert.equal(badBatch.ok, false);

    // Batch containing a compound spec_player entry must also remain rejected
    const compoundBatch = await bridge.executeCommandBatch(
      ['spec_autodirector 0; spec_player 4'],
      'manual',
      'CS2',
    );
    assert.equal(compoundBatch.ok, false);
    assert.equal(receivedLines.length, 3);
  } finally {
    bridge.destroyNetconSocket();
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
