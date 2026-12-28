import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  buildAllHlaeNetconCommands,
  buildCs2VacSteamLaunchBat,
  buildDirectHlaeReleaseFallback,
  buildHlaeCampathXml,
  buildHlaeCsgoLaunchArguments,
  buildHlaeKillfeedStartupCommands,
  buildHlaeLaunchArguments,
  buildHlaeNameOverrideCommands,
  buildHlaeStartupCommands,
  buildHlaeXrayCommands,
  buildWindowsLaunchBatContent,
  CS2_CROSSHAIR_CVAR_PAIRS,
  CS2_CROSSHAIR_GAME_START_COMMANDS,
  CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND,
  CSGO_CROSSHAIR_CVAR_PAIRS,
  CSGO_CROSSHAIR_GAME_START_COMMANDS,
  CSGO_STARTUP_CROSSHAIR_COMMAND,
  CURATED_HLAE_RELEASES,
  DEFAULT_HLAE_CONFIG,
  ensureCs2MirvScriptSnippet,
  extractZipBufferSafely,
  getCs2BuildProfile,
  getCsgoBuildProfile,
  hasToolsLaunchFlag,
  HLAE_GAME_START_COMMANDS,
  HlaeManager,
  inferCs2BuildFromPatchVersion,
  inspectCs2GsiConfig,
  inspectCsgoGsiConfig,
  inspectGameSteamInf,
  inspectHlaeDirectory,
  normalizeCs2BuildVersion,
  normalizeCsgoBuildVersion,
  normalizeHlaeLaunchArgs,
  parseHlaeCampathXml,
  parseHlaeReleaseTag,
  resolveHlaeInstallDirFromInput,
  sanitizeHlaeCommandBatch,
  sanitizeOverrideDisplayName,
  validateSafeHlaeInstallTarget,
  validateSafeHttpsGithubUrl,
} from './hlaeManager';

function buildTestZip(entries: Array<{ name: string; content: Buffer; compressed?: boolean }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const method = entry.compressed ? 8 : 0;
    const payload = entry.compressed ? zlib.deflateRawSync(entry.content) : entry.content;

    const local = Buffer.alloc(30 + nameBuf.length + payload.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(entry.content.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    payload.copy(local, 30 + nameBuf.length);
    localChunks.push(local);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(entry.content.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralChunks.push(central);

    offset += local.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

describe('HLAE Manager & Installer Security/Behavior', () => {
  it('allows only HTTPS GitHub release domains in SSRF validator', () => {
    assert.ok(validateSafeHttpsGithubUrl('https://api.github.com/repos/advancedfx/advancedfx/releases/latest'));
    assert.ok(validateSafeHttpsGithubUrl('https://objects.githubusercontent.com/github-production-release-asset/123.zip'));
    assert.equal(validateSafeHttpsGithubUrl('http://github.com/advancedfx/advancedfx'), null);
    assert.equal(validateSafeHttpsGithubUrl('https://127.0.0.1/hlae.zip'), null);
    assert.equal(validateSafeHttpsGithubUrl('https://169.254.169.254/latest/meta-data/'), null);
    assert.equal(validateSafeHttpsGithubUrl('https://user:pass@github.com/foo'), null);
    assert.equal(validateSafeHttpsGithubUrl('https://evil.example.com/hlae.zip'), null);
  });

  it('extracts valid deflated ZIP entries cleanly and blocks Zip-Slip traversal', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-hlae-zip-'));
    try {
      const safeZip = buildTestZip([
        { name: 'HLAE.exe', content: Buffer.from('MZ-stub-hlae'), compressed: true },
        { name: 'x64/AfxHookSource2.dll', content: Buffer.from('MZ-stub-dll'), compressed: false },
      ]);
      const res = extractZipBufferSafely(safeZip, tmpDir);
      assert.equal(res.extractedFiles.length, 2);
      assert.equal(fs.readFileSync(path.join(tmpDir, 'HLAE.exe'), 'utf8'), 'MZ-stub-hlae');
      assert.equal(
        fs.readFileSync(path.join(tmpDir, 'x64', 'AfxHookSource2.dll'), 'utf8'),
        'MZ-stub-dll',
      );

      const evilZip = buildTestZip([
        { name: '../outside.txt', content: Buffer.from('pwned') },
      ]);
      assert.throws(() => extractZipBufferSafely(evilZip, tmpDir), /traversal|escape/i);

      const absZip = buildTestZip([
        { name: '/etc/passwd', content: Buffer.from('bad') },
      ]);
      assert.throws(() => extractZipBufferSafely(absZip, tmpDir), /absolute/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('resolves HLAE install directory from folder or .exe input and guards system roots', () => {
    const dirFromExe = resolveHlaeInstallDirFromInput('/tmp/tools/hlae/HLAE.exe');
    assert.equal(dirFromExe, path.resolve('/tmp/tools/hlae'));
    assert.equal(validateSafeHlaeInstallTarget('/').ok, false);
    assert.equal(validateSafeHlaeInstallTarget('/etc').ok, false);
    assert.equal(validateSafeHlaeInstallTarget('/tmp/stagex-hlae-test').ok, true);
  });

  it('builds accurate CT/T spectator X-ray and glow commands', () => {
    const ctOnly = buildHlaeXrayCommands({
      mode: 'CT_ONLY',
      useCustomColors: true,
      ctColor: { r: 80, g: 170, b: 255, a: 255 },
      tColor: { r: 245, g: 168, b: 64, a: 255 },
      selectedPlayerGlow: 0,
      silentFactor: 0.35,
    });
    assert.ok(ctOnly.includes('spec_show_xray 1'));
    assert.ok(ctOnly.includes('mirv_colors glow ct 80 170 255 255'));
    assert.ok(ctOnly.includes('mirv_colors glow t 0 0 0 0'));
    assert.ok(ctOnly.includes('mirv_fix selectedPlayerGlow 0'));

    const off = buildHlaeXrayCommands({
      mode: 'OFF',
      useCustomColors: false,
      ctColor: { r: 96, g: 182, b: 255, a: 255 },
      tColor: { r: 245, g: 168, b: 64, a: 255 },
      selectedPlayerGlow: 1,
      silentFactor: 0.4,
    });
    assert.ok(off.includes('spec_show_xray 0'));
  });

  it('sanitizes player override names and emits mirv_replace_name byXuid commands', () => {
    assert.equal(sanitizeOverrideDisplayName('s1mple"; quit'), 's1mple quit');
    const cmds = buildHlaeNameOverrideCommands([
      {
        id: '1',
        matchBy: 'xuid',
        identifier: '76561198000000001',
        originalName: 'player1',
        overrideName: 'ZywOo"; exec evil',
        teamSide: 'CT',
        enabled: true,
      },
      {
        id: '2',
        matchBy: 'userId',
        identifier: '7',
        originalName: 'DisabledPlayer',
        overrideName: 'Hidden',
        enabled: false,
      },
    ]);
    assert.equal(cmds[0], 'mirv_replace_name byXuid clear');
    assert.equal(
      cmds[2],
      'mirv_replace_name byXuid add x76561198000000001 "ZywOo exec evil"',
    );
    assert.equal(cmds.length, 3);
  });

  it('builds & safely parses Campath XML while blocking DOCTYPE/ENTITY payloads', () => {
    const xml = buildHlaeCampathXml([
      { id: 'a', timeSec: 4.5, x: 120, y: -340, z: 210, rx: 12, ry: 85, rz: 0, fov: 85 },
      { id: 'b', timeSec: 1.0, x: 0, y: 10, z: 64, rx: 0, ry: 0, rz: 0, fov: 90 },
    ]);
    const parsed = parseHlaeCampathXml(xml);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].timeSec, 1);
    assert.equal(parsed[1].timeSec, 4.5);
    assert.equal(parsed[1].fov, 85);

    assert.throws(
      () => parseHlaeCampathXml('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><campath></campath>'),
      /DOCTYPE|ENTITY/i,
    );
  });

  it('validates HLAE command batches and blocks unsafe commands', () => {
    const okRes = sanitizeHlaeCommandBatch(
      'spec_show_xray 1; mirv_colors glow ct 96 182 255 255; mirv_campath add',
    );
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.commands.length, 3);
    }

    assert.equal(sanitizeHlaeCommandBatch('exec autoexec.cfg').ok, false);
    assert.equal(sanitizeHlaeCommandBatch('mirv_campath add; quit').ok, false);
    assert.equal(sanitizeHlaeCommandBatch('mirv_replace_name byXuid add x123\nquit').ok, false);
    assert.equal(sanitizeHlaeCommandBatch('mirv_replace_name byXuid add x123 "unbalanced').ok, false);
  });

  it('persists configuration and detects mock local HLAE directory cleanly', () => {
    const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-hlae-mgr-'));
    const mockHlaeDir = path.join(tmpData, 'hlae');
    fs.mkdirSync(path.join(mockHlaeDir, 'x64'), { recursive: true });
    fs.writeFileSync(path.join(mockHlaeDir, 'HLAE.exe'), 'stub');
    fs.writeFileSync(path.join(mockHlaeDir, 'x64', 'AfxHookSource2.dll'), 'stub');

    try {
      const mgr = new HlaeManager({ dataDir: tmpData });
      const status = mgr.getStatus();
      assert.equal(status.resolved.exeExists, true);
      assert.equal(status.resolved.hookSource2Exists, true);
      assert.equal(status.resolved.installDir, mockHlaeDir);

      const updateRes = mgr.updateConfig({
        xray: {
          mode: 'T_ONLY',
          useCustomColors: true,
          ctColor: { r: 0, g: 0, b: 0, a: 0 },
          tColor: { r: 255, g: 120, b: 0, a: 255 },
          selectedPlayerGlow: 0,
          silentFactor: 0.5,
        },
      });
      assert.equal(updateRes.ok, true);
      if (updateRes.ok) {
        assert.ok(updateRes.status.xrayCommands.includes('mirv_colors glow ct 0 0 0 0'));
      }
    } finally {
      fs.rmSync(tmpData, { recursive: true, force: true });
    }
  });

  it('includes -steam, -insecure, -tools, -windowed -noborder -w 1920 -h 1080 by default in HLAE CS2 launch args and avoids duplicates', () => {
    const defaultArgs = buildHlaeLaunchArguments({
      hookSource2DllPath: 'C:\\HLAE\\x64\\AfxHookSource2.dll',
      cs2ExePath: 'C:\\CS2\\game\\bin\\win64\\cs2.exe',
      launchArgs: DEFAULT_HLAE_CONFIG.launchArgs,
    });
    const cmdLineIdx = defaultArgs.indexOf('-cmdLine');
    assert.ok(cmdLineIdx >= 0);
    const cmdLine = defaultArgs[cmdLineIdx + 1];
    assert.ok(cmdLine.startsWith('-steam '), `expected -steam first in "${cmdLine}"`);
    assert.ok(cmdLine.includes('-insecure'), `expected -insecure in CS2 "${cmdLine}"`);
    assert.ok(cmdLine.includes('-tools'), `expected -tools in "${cmdLine}"`);
    assert.ok(cmdLine.includes('-console'));
    assert.ok(cmdLine.includes('-netconport 2121'));
    assert.ok(cmdLine.includes('-windowed -noborder -w 1920 -h 1080'), `expected borderless 1080p flags in "${cmdLine}"`);

    // Legacy saved launchArgs without steam/tools/autoKillVconsole2 fields should default all to true
    const migrated = normalizeHlaeLaunchArgs({ insecure: true, console: true, netconPort: 2121 });
    assert.equal(migrated.steam, true);
    assert.equal(migrated.insecure, true);
    assert.equal(migrated.tools, true);
    assert.equal(migrated.autoKillVconsole2, true);

    // Explicit steam: false / insecure: false / tools: false omits those flags; -fullscreen suppresses -windowed/-noborder
    const customArgs = buildHlaeLaunchArguments({
      hookSource2DllPath: 'C:\\HLAE\\x64\\AfxHookSource2.dll',
      cs2ExePath: 'C:\\CS2\\game\\bin\\win64\\cs2.exe',
      launchArgs: {
        ...DEFAULT_HLAE_CONFIG.launchArgs,
        steam: false,
        insecure: false,
        tools: false,
        extraArgs: '-fullscreen -w 1280 -h 720',
      },
    });
    const customCmdLine = customArgs[customArgs.indexOf('-cmdLine') + 1];
    assert.ok(!customCmdLine.includes('-steam'));
    assert.ok(!customCmdLine.includes('-insecure'));
    assert.ok(!customCmdLine.includes('-tools'));
    assert.ok(!customCmdLine.includes('-windowed'));
    assert.ok(!customCmdLine.includes('-noborder'));
    assert.ok(!customCmdLine.includes('-w 1920'));
    assert.ok(!customCmdLine.includes('-h 1080'));

    const dedupArgs = buildHlaeLaunchArguments({
      hookSource2DllPath: 'C:\\HLAE\\x64\\AfxHookSource2.dll',
      cs2ExePath: 'C:\\CS2\\game\\bin\\win64\\cs2.exe',
      launchArgs: {
        ...DEFAULT_HLAE_CONFIG.launchArgs,
        extraArgs: '-steam -insecure -tools -windowed -noborder -w 1920 -h 1080 -novid',
      },
    });
    const dedupCmdLine = dedupArgs[dedupArgs.indexOf('-cmdLine') + 1];
    assert.equal(dedupCmdLine.match(/-steam\b/g)?.length, 1);
    assert.equal(dedupCmdLine.match(/-insecure\b/g)?.length, 1);
    assert.equal(dedupCmdLine.match(/-tools\b/g)?.length, 1);
    assert.equal(dedupCmdLine.match(/-windowed\b/g)?.length, 1);
    assert.equal(dedupCmdLine.match(/-noborder\b/g)?.length, 1);
    assert.equal(dedupCmdLine.match(/-w\b/g)?.length, 1);
    assert.equal(dedupCmdLine.match(/-h\b/g)?.length, 1);
  });

  it('inspects CS2 gamestate_integration_stagex.cfg and installs/syncs local URI + 5s heartbeat', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-hlae-gsi-'));
    const dataDir = path.join(tmpRoot, 'data');
    const cs2BinDir = path.join(tmpRoot, 'cs2', 'game', 'bin', 'win64');
    const cs2CfgDir = path.join(tmpRoot, 'cs2', 'game', 'csgo', 'cfg');
    const cs2ExePath = path.join(cs2BinDir, 'cs2.exe');
    fs.mkdirSync(cs2BinDir, { recursive: true });
    fs.mkdirSync(cs2CfgDir, { recursive: true });
    fs.writeFileSync(cs2ExePath, 'stub');

    try {
      // Missing cfg -> needsSync
      const missingStatus = inspectCs2GsiConfig(cs2ExePath, 3000);
      assert.equal(missingStatus.cfgDir, cs2CfgDir);
      assert.equal(missingStatus.installed, false);
      assert.equal(missingStatus.needsSync, true);

      // Remote/stale URI -> needsSync
      const gsiFile = path.join(cs2CfgDir, 'gamestate_integration_stagex.cfg');
      fs.writeFileSync(
        gsiFile,
        `"StageX"\n{\n  "uri" "https://stale-cloud.example.com/gsi"\n  "heartbeat" "10.0"\n}\n`,
        'utf8',
      );
      const staleStatus = inspectCs2GsiConfig(cs2ExePath, 3000);
      assert.equal(staleStatus.installed, true);
      assert.equal(staleStatus.uriMatchesLocal, false);
      assert.equal(staleStatus.needsSync, true);

      // Install/sync via HlaeManager -> writes local URI and 5.0s heartbeat
      const mgr = new HlaeManager({ dataDir, gsiPort: 3000 });
      mgr.updateConfig({ cs2ExePath });
      const syncRes = mgr.installOrSyncGsiConfig();
      assert.equal(syncRes.ok, true);
      assert.equal(syncRes.uri, 'http://127.0.0.1:3000/gsi');

      const afterStatus = inspectCs2GsiConfig(cs2ExePath, 3000);
      assert.equal(afterStatus.installed, true);
      assert.equal(afterStatus.uriMatchesLocal, true);
      assert.equal(afterStatus.heartbeatSec, 5);
      assert.equal(afterStatus.needsSync, false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('builds CS:GO Legacy HLAE launch args for both customLoader and csgoLauncher modes', () => {
    const customArgs = buildHlaeCsgoLaunchArguments({
      hookSource1DllPath: 'C:\\HLAE\\AfxHookSource.dll',
      csgoExePath: 'C:\\CSGO\\csgo.exe',
      launchArgs: DEFAULT_HLAE_CONFIG.launchArgs,
    });
    assert.ok(customArgs.includes('-customLoader'));
    assert.equal(customArgs[customArgs.indexOf('-hookDllPath') + 1], 'C:\\HLAE\\AfxHookSource.dll');
    assert.equal(customArgs[customArgs.indexOf('-programPath') + 1], 'C:\\CSGO\\csgo.exe');
    const cmdLine = customArgs[customArgs.indexOf('-cmdLine') + 1];
    assert.ok(cmdLine.includes('-steam'));
    assert.ok(cmdLine.includes('-game csgo'));
    assert.ok(cmdLine.includes('-insecure'));
    assert.ok(cmdLine.includes('-netconport 2121'));

    const launcherArgs = buildHlaeCsgoLaunchArguments({
      hookSource1DllPath: 'C:\\HLAE\\AfxHookSource.dll',
      csgoExePath: 'C:\\CSGO\\csgo.exe',
      launchArgs: { ...DEFAULT_HLAE_CONFIG.launchArgs, customLoader: false },
    });
    assert.ok(launcherArgs.includes('-csgoLauncher'));
    assert.ok(launcherArgs.includes('-autoStart'));
    assert.equal(launcherArgs[launcherArgs.indexOf('-csgoExe') + 1], 'C:\\CSGO\\csgo.exe');
  });

  it('detects root AfxHookSource.dll and inspects/syncs CS:GO Legacy GSI config', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-hlae-csgo-'));
    const dataDir = path.join(tmpRoot, 'data');
    const hlaeDir = path.join(tmpRoot, 'hlae');
    const csgoRoot = path.join(tmpRoot, 'Counter-Strike Global Offensive');
    const csgoCfgDir = path.join(csgoRoot, 'csgo', 'cfg');
    const csgoExePath = path.join(csgoRoot, 'csgo.exe');

    fs.mkdirSync(path.join(hlaeDir, 'x64'), { recursive: true });
    fs.mkdirSync(csgoCfgDir, { recursive: true });
    fs.writeFileSync(path.join(hlaeDir, 'HLAE.exe'), 'stub');
    fs.writeFileSync(path.join(hlaeDir, 'AfxHookSource.dll'), 'stub-src1');
    fs.writeFileSync(path.join(hlaeDir, 'x64', 'AfxHookSource2.dll'), 'stub-src2');
    fs.writeFileSync(csgoExePath, 'stub-csgo');

    try {
      const inspected = inspectHlaeDirectory(hlaeDir, hlaeDir, 'Test Local');
      assert.equal(inspected.hookSource1Exists, true);
      assert.equal(inspected.hookSource1DllPath, path.join(hlaeDir, 'AfxHookSource.dll'));
      assert.equal(inspected.hookSource2Exists, true);

      const before = inspectCsgoGsiConfig(csgoExePath, 3000);
      assert.equal(before.cfgDir, csgoCfgDir);
      assert.equal(before.installed, false);
      assert.equal(before.needsSync, true);

      const mgr = new HlaeManager({ dataDir, gsiPort: 3000 });
      mgr.updateConfig({
        hlaeDir,
        csgoExePath,
      });
      const status = mgr.getStatus();
      assert.equal(status.resolved.csgoExeExists, true);
      assert.equal(status.resolved.readyToInjectCsgo, true);
      assert.ok(status.csgoLaunchCommandPreview.includes('AfxHookSource.dll'));

      const syncRes = mgr.installOrSyncGsiConfig('CSGO_LEGACY');
      assert.equal(syncRes.ok, true);
      assert.equal(syncRes.filePath, path.join(csgoCfgDir, 'gamestate_integration_stagex.cfg'));

      const after = inspectCsgoGsiConfig(csgoExePath, 3000);
      assert.equal(after.installed, true);
      assert.equal(after.uriMatchesLocal, true);
      assert.equal(after.heartbeatSec, 5);
      assert.equal(after.needsSync, false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('builds combined HLAE NetCon command batch and validates batches larger than 48 commands', () => {
    const overrides = Array.from({ length: 55 }, (_, i) => ({
      id: `p-${i}`,
      matchBy: 'xuid' as const,
      identifier: `76561198000000${String(i).padStart(3, '0')}`,
      originalName: `Orig${i}`,
      overrideName: `Player${i}`,
      enabled: true,
    }));

    const config = {
      ...DEFAULT_HLAE_CONFIG,
      xray: {
        ...DEFAULT_HLAE_CONFIG.xray,
        mode: 'CT_ONLY' as const,
        useCustomColors: true,
      },
      nameOverrides: overrides,
      campath: {
        ...DEFAULT_HLAE_CONFIG.campath,
        enabled: true,
        drawEnabled: false,
        drawKeyframes: true,
      },
    };

    const cmdsWithCampath = buildAllHlaeNetconCommands(config, 'mirv_campath load "stagex_campath.xml"');
    assert.ok(cmdsWithCampath.includes('spec_show_xray 1'));
    assert.ok(cmdsWithCampath.includes('mirv_replace_name byXuid clear'));
    assert.ok(cmdsWithCampath.includes('mirv_campath load "stagex_campath.xml"'));
    assert.ok(cmdsWithCampath.includes('mirv_campath draw enabled 0'));
    assert.ok(cmdsWithCampath.includes('mirv_campath enabled 1'));
    assert.ok(cmdsWithCampath.length > 60);

    const validated = sanitizeHlaeCommandBatch(cmdsWithCampath);
    assert.equal(validated.ok, true);
    if (validated.ok) {
      assert.equal(validated.commands.length, cmdsWithCampath.length);
    }

    const cmdsWithoutCampath = buildAllHlaeNetconCommands(
      { ...config, nameOverrides: [] },
      undefined,
    );
    assert.ok(!cmdsWithoutCampath.some((c) => c.startsWith('mirv_campath load')));
    assert.ok(cmdsWithoutCampath.includes('mirv_campath enabled 1'));
  });

  it('omits mirv_colors glow, uses mirv_replace_name filter, and rejects CS2-only commands in CSGO_LEGACY mode', () => {
    const csgoXray = buildHlaeXrayCommands(
      {
        ...DEFAULT_HLAE_CONFIG.xray,
        mode: 'CT_ONLY',
        useCustomColors: true,
        selectedPlayerGlow: 1,
        silentFactor: 0.35,
      },
      'CSGO_LEGACY',
    );
    assert.deepEqual(csgoXray, [
      'spec_show_xray 1',
      'spec_glow_silent_factor 0.35',
      'mirv_fix selectedPlayerGlow 1',
    ]);
    assert.ok(!csgoXray.some((c) => c.startsWith('mirv_colors')));

    const csgoNames = buildHlaeNameOverrideCommands(
      [
        {
          id: 'p1',
          matchBy: 'xuid',
          identifier: '76561198010511021',
          originalName: 'gla1ve',
          overrideName: 'AST gla1ve',
          enabled: true,
        },
        {
          id: 'p2',
          matchBy: 'userId',
          identifier: '4',
          originalName: 'Xyp9x',
          overrideName: 'AST Xyp9x',
          enabled: true,
        },
      ],
      'CSGO_LEGACY',
    );
    assert.deepEqual(csgoNames, [
      'mirv_replace_name filter clear',
      'mirv_replace_name filter add x76561198010511021 "AST gla1ve"',
      'mirv_replace_name filter add 4 "AST Xyp9x"',
    ]);

    const rejectedGlow = sanitizeHlaeCommandBatch('mirv_colors glow ct 0 0 0 0', 'CSGO_LEGACY');
    assert.equal(rejectedGlow.ok, false);
    const rejectedByXuid = sanitizeHlaeCommandBatch(
      'mirv_replace_name byXuid add x76561198010511021 "AST gla1ve"',
      'CSGO_LEGACY',
    );
    assert.equal(rejectedByXuid.ok, false);
    const acceptedFilter = sanitizeHlaeCommandBatch(
      ['mirv_replace_name filter clear', 'mirv_replace_name filter add x76561198010511021 "AST gla1ve"'],
      'CSGO_LEGACY',
    );
    assert.equal(acceptedFilter.ok, true);

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-hlae-csgo-cfg-'));
    const dataDir = path.join(tmpRoot, 'data');
    const csgoCfgDir = path.join(tmpRoot, 'csgo', 'cfg');
    fs.mkdirSync(csgoCfgDir, { recursive: true });
    try {
      const mgr = new HlaeManager({ dataDir, gsiPort: 3001 });
      const upd = mgr.updateConfig(
        {
          targetGame: 'CSGO_LEGACY',
          xray: { ...DEFAULT_HLAE_CONFIG.xray, mode: 'T_ONLY', useCustomColors: true },
          nameOverrides: [
            {
              id: 'n1',
              matchBy: 'xuid',
              identifier: '76561198010511021',
              originalName: 'gla1ve',
              overrideName: 'AST gla1ve',
              enabled: true,
            },
          ],
        },
        'CS2',
      );
      assert.equal(upd.ok, true);
      if (upd.ok) {
        assert.equal(upd.status.effectiveGame, 'CSGO_LEGACY');
        assert.equal(upd.status.detectedGameSource, 'CS2');
        assert.ok(!upd.status.xrayCommands.some((c) => c.startsWith('mirv_colors')));
        assert.ok(upd.status.nameOverrideCommands.includes('mirv_replace_name filter clear'));
      }
      const cfgWrite = mgr.writeHlaeCfgToCs2CfgDir(csgoCfgDir, 'CSGO_LEGACY');
      assert.equal(cfgWrite.ok, true);
      assert.ok(cfgWrite.cfgContent.includes('AfxHookSource (CS:GO Legacy)'));
      assert.ok(!cfgWrite.cfgContent.includes('mirv_colors'));
      assert.ok(cfgWrite.cfgContent.includes('mirv_replace_name filter add x76561198010511021 "AST gla1ve"'));
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('includes all game-start cvars and conditional crosshair commands for CS:GO and CS2 -tools without duplicating extraArgs', () => {
    assert.equal(DEFAULT_HLAE_CONFIG.xray.mode, 'BOTH');

    const cs2Args = buildHlaeLaunchArguments({
      hookSource2DllPath: 'C:\\HLAE\\x64\\AfxHookSource2.dll',
      cs2ExePath: 'C:\\CS2\\game\\bin\\win64\\cs2.exe',
      launchArgs: DEFAULT_HLAE_CONFIG.launchArgs,
    });
    const cs2CmdLine = cs2Args[cs2Args.indexOf('-cmdLine') + 1];
    assert.ok(!cs2CmdLine.includes('+cl_spec_mode 4'), `CS2 must not pass +cl_spec_mode 4 (Free Roam): ${cs2CmdLine}`);
    for (const pair of [
      '+cl_drawhud 1',
      '+cl_draw_only_deathnotices 1',
      '+cl_drawhud_force_deathnotices -1',
      '+cl_spec_mode 2',
      '+spec_show_xray 1',
      '+cl_trueview_show_status 0',
      '+fps_max 0',
      '+snd_mute_losefocus 0',
      '+engine_no_focus_sleep 0',
      '+cl_obs_interp_enable 0',
      '+viewmodel_fov 68',
      '+viewmodel_offset_x 2.5',
      '+viewmodel_offset_y 2',
      '+viewmodel_offset_z -1',
      ...CS2_CROSSHAIR_CVAR_PAIRS.map(([cvar, val]) => `+${cvar} ${val}`),
    ]) {
      assert.ok(cs2CmdLine.includes(pair), `Missing ${pair} in CS2 cmdLine: ${cs2CmdLine}`);
    }

    const csgoArgs = buildHlaeCsgoLaunchArguments({
      hookSource1DllPath: 'C:\\HLAE\\AfxHookSource.dll',
      csgoExePath: 'C:\\CSGO\\csgo.exe',
      launchArgs: { ...DEFAULT_HLAE_CONFIG.launchArgs, customLoader: false },
    });
    const csgoCmdLine = csgoArgs[csgoArgs.indexOf('-customLaunchOptions') + 1];
    assert.ok(!csgoCmdLine.includes('cl_trueview_show_status'));
    assert.ok(!csgoCmdLine.includes('+cl_spec_mode 2'));
    for (const pair of [
      '+cl_drawhud 1',
      '+cl_draw_only_deathnotices 1',
      '+cl_drawhud_force_deathnotices -1',
      '+cl_spec_mode 4',
      '+spec_show_xray 1',
      '+fps_max 0',
      '+snd_mute_losefocus 0',
      '+engine_no_focus_sleep 0',
      '+cl_obs_interp_enable 0',
      '+viewmodel_fov 68',
      '+viewmodel_offset_x 2.5',
      '+viewmodel_offset_y 2',
      '+viewmodel_offset_z -1',
      ...CSGO_CROSSHAIR_CVAR_PAIRS.map(([cvar, val]) => `+${cvar} ${val}`),
    ]) {
      assert.ok(csgoCmdLine.includes(pair), `Missing ${pair} in CS:GO cmdLine: ${csgoCmdLine}`);
    }

    const dedupArgs = buildHlaeLaunchArguments({
      hookSource2DllPath: 'C:\\HLAE\\x64\\AfxHookSource2.dll',
      cs2ExePath: 'C:\\CS2\\game\\bin\\win64\\cs2.exe',
      launchArgs: {
        ...DEFAULT_HLAE_CONFIG.launchArgs,
        extraArgs: '+fps_max 300 +cl_trueview_show_status 1 +cl_crosshair_gap 2',
      },
    });
    const dedupCmdLine = dedupArgs[dedupArgs.indexOf('-cmdLine') + 1];
    assert.equal(dedupCmdLine.match(/\+fps_max\b/gi)?.length, 1);
    assert.equal(dedupCmdLine.match(/\+cl_trueview_show_status\b/gi)?.length, 1);
    assert.equal(dedupCmdLine.match(/\+cl_crosshair_gap\b/gi)?.length, 1);

    assert.equal(hasToolsLaunchFlag('-world -tools -novid'), true);
    assert.equal(hasToolsLaunchFlag('-novid -high'), false);

    const csgoStartup = buildHlaeStartupCommands('CSGO_LEGACY', { extraArgs: '' });
    assert.ok(csgoStartup.includes(CSGO_STARTUP_CROSSHAIR_COMMAND));
    assert.ok(csgoStartup.includes('cl_spec_mode 4'));
    assert.ok(csgoStartup.includes('spec_show_xray 1'));
    assert.ok(!csgoStartup.includes('cl_spec_mode 2'));
    assert.ok(!csgoStartup.includes(CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND));
    assert.ok(!csgoStartup.includes('cl_trueview_show_status 0'));
    for (const crosshairCmd of CSGO_CROSSHAIR_GAME_START_COMMANDS) {
      assert.ok(csgoStartup.includes(crosshairCmd), `Missing CS:GO crosshair cmd: ${crosshairCmd}`);
    }
    const csgoCodeIdx = csgoStartup.indexOf(CSGO_STARTUP_CROSSHAIR_COMMAND);
    const firstCsgoCrosshairIdx = csgoStartup.indexOf(CSGO_CROSSHAIR_GAME_START_COMMANDS[0]);
    assert.ok(
      firstCsgoCrosshairIdx > csgoCodeIdx,
      'Explicit CS:GO cl_crosshair* cvars must run after apply_crosshair_code so they take precedence',
    );

    const cs2PlainStartup = buildHlaeStartupCommands('CS2', { extraArgs: '-novid' });
    assert.ok(cs2PlainStartup.includes('cl_spec_mode 2'));
    assert.ok(cs2PlainStartup.includes('spec_show_xray 1'));
    assert.ok(!cs2PlainStartup.includes('cl_spec_mode 4'));
    assert.ok(cs2PlainStartup.includes('cl_trueview_show_status 0'));
    assert.ok(!cs2PlainStartup.includes(CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND));
    assert.ok(!cs2PlainStartup.includes(CSGO_STARTUP_CROSSHAIR_COMMAND));
    for (const crosshairCmd of CS2_CROSSHAIR_GAME_START_COMMANDS) {
      assert.ok(cs2PlainStartup.includes(crosshairCmd), `Missing CS2 crosshair cmd: ${crosshairCmd}`);
    }

    const cs2ToolsStartup = buildHlaeStartupCommands('CS2', { extraArgs: '-tools -novid' });
    assert.ok(cs2ToolsStartup.includes('cl_spec_mode 2'));
    assert.ok(cs2ToolsStartup.includes('spec_show_xray 1'));
    assert.ok(cs2ToolsStartup.includes('cl_trueview_show_status 0'));
    assert.ok(cs2ToolsStartup.includes(CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND));
    assert.ok(!cs2ToolsStartup.includes(CSGO_STARTUP_CROSSHAIR_COMMAND));
    const toolsCodeIdx = cs2ToolsStartup.indexOf(CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND);
    const firstExplicitCrosshairIdx = cs2ToolsStartup.indexOf(CS2_CROSSHAIR_GAME_START_COMMANDS[0]);
    assert.ok(
      firstExplicitCrosshairIdx > toolsCodeIdx,
      'Explicit CS2 cl_crosshair* cvars must run after apply_crosshair_code so they take precedence',
    );

    const cs2ToolsFlagStartup = buildHlaeStartupCommands('CS2', { tools: true, extraArgs: '' });
    assert.ok(cs2ToolsFlagStartup.includes(CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND));

    assert.equal(sanitizeHlaeCommandBatch([...csgoStartup]).ok, true);
    assert.equal(sanitizeHlaeCommandBatch([...cs2ToolsStartup]).ok, true);
    assert.equal(sanitizeHlaeCommandBatch([...HLAE_GAME_START_COMMANDS]).ok, true);

    const vacBat = buildCs2VacSteamLaunchBat();
    assert.ok(vacBat.includes('start "" "steam://rungameid/730"'));
    assert.ok(vacBat.includes('timeout /t 8 /nobreak >nul'));
    assert.ok(vacBat.includes('taskkill /f /im vconsole2.exe >nul 2>&1'));

    const hlaeBatNoKill = buildWindowsLaunchBatContent('"C:\\HLAE\\HLAE.exe"', { killVconsole2: false });
    assert.ok(!hlaeBatNoKill.includes('vconsole2.exe'));
  });

  it('validates HLAE release tags safely and exposes curated release presets', () => {
    assert.deepEqual(parseHlaeReleaseTag(''), { ok: true, tag: '' });
    assert.deepEqual(parseHlaeReleaseTag('latest'), { ok: true, tag: '' });
    assert.deepEqual(parseHlaeReleaseTag('2.155.1'), { ok: true, tag: 'v2.155.1' });
    assert.deepEqual(parseHlaeReleaseTag('v2.45.2'), { ok: true, tag: 'v2.45.2' });

    assert.equal(parseHlaeReleaseTag('../etc/passwd').ok, false);
    assert.equal(parseHlaeReleaseTag('v2.45.2?evil=1').ok, false);
    assert.equal(parseHlaeReleaseTag('https://evil.com/hlae.zip').ok, false);
    assert.ok(CURATED_HLAE_RELEASES.some((r) => r.tagName === 'v2.45.2'));
    assert.ok(CURATED_HLAE_RELEASES.some((r) => r.tagName === 'v2.155.1'));
  });

  it('adapts CS:GO launch arguments and startup commands to CS:GO build era (2017 Scaleform vs 2023 Legacy)', () => {
    assert.equal(normalizeCsgoBuildVersion('CSGO_2017_SCALEFORM'), 'CSGO_2017_SCALEFORM');
    assert.equal(normalizeCsgoBuildVersion('UNKNOWN_ERA'), 'CSGO_2023_LEGACY');
    assert.equal(getCsgoBuildProfile('CSGO_2017_SCALEFORM').recommendedHlaeTag, 'v2.45.2');

    // 2017 Scaleform must force -csgoLauncher even when customLoader is enabled, and omit post-2017 cvars
    const scaleformArgs = buildHlaeCsgoLaunchArguments({
      hookSource1DllPath: 'C:\\HLAE\\AfxHookSource.dll',
      csgoExePath: 'C:\\CSGO2017\\csgo.exe',
      launchArgs: { ...DEFAULT_HLAE_CONFIG.launchArgs, customLoader: true },
      csgoBuild: 'CSGO_2017_SCALEFORM',
    });
    assert.ok(scaleformArgs.includes('-csgoLauncher'));
    assert.ok(!scaleformArgs.includes('-customLoader'));
    const scaleformCmdLine = scaleformArgs[scaleformArgs.indexOf('-customLaunchOptions') + 1];
    assert.ok(scaleformCmdLine.includes('+cl_drawhud 1'));
    assert.ok(scaleformCmdLine.includes('+cl_draw_only_deathnotices 1'));
    assert.ok(scaleformCmdLine.includes('+viewmodel_fov 68'));
    assert.ok(!scaleformCmdLine.includes('+cl_obs_interp_enable'));
    assert.ok(!scaleformCmdLine.includes('+cl_drawhud_force_deathnotices'));

    const scaleformStartup = buildHlaeStartupCommands(
      'CSGO_LEGACY',
      { extraArgs: '' },
      'CSGO_2017_SCALEFORM',
    );
    assert.ok(!scaleformStartup.includes(CSGO_STARTUP_CROSSHAIR_COMMAND));
    assert.ok(!scaleformStartup.includes('cl_obs_interp_enable 0'));
    assert.ok(!scaleformStartup.includes('cl_drawhud_force_deathnotices -1'));
    assert.ok(scaleformStartup.includes('cl_draw_only_deathnotices 1'));

    const panoramaStartup = buildHlaeStartupCommands(
      'CSGO_LEGACY',
      { extraArgs: '' },
      'CSGO_2018_PANORAMA',
    );
    assert.ok(!panoramaStartup.includes(CSGO_STARTUP_CROSSHAIR_COMMAND));
    assert.ok(!panoramaStartup.includes('cl_obs_interp_enable 0'));
    assert.ok(panoramaStartup.includes('cl_drawhud_force_deathnotices -1'));

    const legacy2023Startup = buildHlaeStartupCommands(
      'CSGO_LEGACY',
      { extraArgs: '' },
      'CSGO_2023_LEGACY',
    );
    assert.ok(legacy2023Startup.includes(CSGO_STARTUP_CROSSHAIR_COMMAND));
    assert.ok(legacy2023Startup.includes('cl_obs_interp_enable 0'));
    assert.ok(legacy2023Startup.includes('cl_drawhud_force_deathnotices -1'));
  });

  it('persists csgoBuild + selectedReleaseTag and reads installed version marker in HlaeManager', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-hlae-ver-'));
    const dataDir = path.join(tmpRoot, 'data');
    const hlaeDir = path.join(tmpRoot, 'hlae-2017');
    const csgoExePath = path.join(tmpRoot, 'csgo2017', 'csgo.exe');
    fs.mkdirSync(hlaeDir, { recursive: true });
    fs.mkdirSync(path.dirname(csgoExePath), { recursive: true });
    fs.writeFileSync(path.join(hlaeDir, 'HLAE.exe'), 'stub');
    fs.writeFileSync(
      path.join(hlaeDir, '.stagex-hlae-version.json'),
      JSON.stringify({ tagName: 'v2.45.2', version: '2.45.2' }),
    );
    fs.writeFileSync(csgoExePath, 'stub-csgo');

    try {
      const mgr = new HlaeManager({ dataDir });
      const badTagRes = mgr.updateConfig({ selectedReleaseTag: '../bad-tag' });
      assert.equal(badTagRes.ok, false);

      const updRes = mgr.updateConfig({
        hlaeDir,
        csgoExePath,
        csgoBuild: 'CSGO_2017_SCALEFORM',
        selectedReleaseTag: '2.45.2',
      });
      assert.equal(updRes.ok, true);
      if (updRes.ok) {
        assert.equal(updRes.status.config.csgoBuild, 'CSGO_2017_SCALEFORM');
        assert.equal(updRes.status.config.selectedReleaseTag, 'v2.45.2');
        assert.equal(updRes.status.resolved.installedVersion, 'v2.45.2');
        assert.equal(updRes.status.resolved.readyToInjectCsgo, true);
        assert.ok(updRes.status.csgoLaunchCommandPreview.includes('-csgoLauncher'));
      }

      const reloaded = new HlaeManager({ dataDir });
      const status = reloaded.getStatus();
      assert.equal(status.config.csgoBuild, 'CSGO_2017_SCALEFORM');
      assert.equal(status.config.selectedReleaseTag, 'v2.45.2');
      assert.equal(status.resolved.installedVersion, 'v2.45.2');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('automatically includes mirv_pgl (CS:GO) and mirv_script_load + stagex_killfeed.js (CS2) killfeed log sources on launch', () => {
    const csgoKillfeed = buildHlaeKillfeedStartupCommands({
      game: 'CSGO_LEGACY',
      mirvWsUrl: 'ws://127.0.0.1:3000/mirv',
    });
    assert.deepEqual(csgoKillfeed, [
      'mirv_pgl stop',
      'mirv_pgl dataStop',
      'mirv_pgl url "ws://127.0.0.1:3000/mirv"',
      'mirv_pgl events useCache 1',
      'mirv_pgl events enable 1',
      'mirv_pgl start',
    ]);

    const csgoStartup = buildHlaeStartupCommands(
      'CSGO_LEGACY',
      { extraArgs: '' },
      'CSGO_2023_LEGACY',
      { mirvWsUrl: 'ws://127.0.0.1:3000/mirv' },
    );
    for (const cmd of csgoKillfeed) {
      assert.ok(csgoStartup.includes(cmd), `Missing CS:GO killfeed command: ${cmd}`);
    }
    assert.equal(sanitizeHlaeCommandBatch(csgoStartup, 'CSGO_LEGACY').ok, true);

    const cs2Startup = buildHlaeStartupCommands('CS2', { extraArgs: '' }, 'CSGO_2023_LEGACY', {
      mirvWsUrl: 'ws://127.0.0.1:3000/mirv',
    });
    assert.ok(cs2Startup.includes('mirv_script_load "stagex_killfeed.js"'));
    assert.equal(sanitizeHlaeCommandBatch(cs2Startup, 'CS2').ok, true);

    const tmpHlae = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-mirv-snippet-'));
    try {
      const snippetRes = ensureCs2MirvScriptSnippet(tmpHlae, 'ws://127.0.0.1:3000/mirv');
      assert.equal(snippetRes.ok, true);
      assert.ok(snippetRes.filePath);
      const scriptText = fs.readFileSync(snippetRes.filePath!, 'utf8');
      assert.ok(scriptText.includes('ws://127.0.0.1:3000/mirv'));
      assert.ok(scriptText.includes('__stageXKillfeedState'));
      assert.ok(scriptText.includes('listenerRegistered'));
      assert.ok(scriptText.includes('player_death'));
    } finally {
      fs.rmSync(tmpHlae, { recursive: true, force: true });
    }
  });

  it('adapts CS2 launch args and startup commands across CS2 build eras and persists cs2Build', () => {
    assert.equal(normalizeCs2BuildVersion('CS2_2023_LAUNCH'), 'CS2_2023_LAUNCH');
    assert.equal(normalizeCs2BuildVersion('UNKNOWN_CS2_ERA'), 'CS2_LATEST');
    assert.equal(getCs2BuildProfile('CS2_2023_LAUNCH').recommendedHlaeTag, 'v2.159.0');
    assert.equal(getCs2BuildProfile('CS2_2024_MID2025').recommendedHlaeTag, 'v2.172.0');

    // 2023 Launch / Limited Test omits -tools, cl_trueview_show_status, cl_crosshair_screen_height, cl_crosshair_recoil, and mirv_script_load
    const launch2023Args = buildHlaeLaunchArguments({
      hookSource2DllPath: 'C:\\HLAE\\x64\\AfxHookSource2.dll',
      cs2ExePath: 'C:\\CS2_2023\\game\\bin\\win64\\cs2.exe',
      launchArgs: { ...DEFAULT_HLAE_CONFIG.launchArgs, tools: true },
      cs2Build: 'CS2_2023_LAUNCH',
    });
    const launch2023CmdLine = launch2023Args[launch2023Args.indexOf('-cmdLine') + 1];
    assert.ok(!launch2023CmdLine.includes('-tools'), `CS2_2023_LAUNCH must omit -tools: ${launch2023CmdLine}`);
    assert.ok(!launch2023CmdLine.includes('cl_trueview_show_status'));
    assert.ok(!launch2023CmdLine.includes('cl_crosshair_screen_height'));
    assert.ok(!launch2023CmdLine.includes('cl_crosshair_recoil'));

    const startup2023 = buildHlaeStartupCommands('CS2', { tools: true, extraArgs: '' }, 'CSGO_2023_LEGACY', {
      cs2Build: 'CS2_2023_LAUNCH',
      mirvWsUrl: 'ws://127.0.0.1:3000/mirv',
    });
    assert.ok(!startup2023.includes('cl_trueview_show_status 0'));
    assert.ok(!startup2023.includes(CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND));
    assert.ok(!startup2023.some((c) => c.startsWith('cl_crosshair_screen_height ')));
    assert.ok(!startup2023.some((c) => c.startsWith('cl_crosshair_recoil ')));
    assert.ok(!startup2023.some((c) => c.includes('mirv_script_load')));

    // 2024–Mid 2025 omits cl_trueview_show_status while keeping -tools
    const launch2024Args = buildHlaeLaunchArguments({
      hookSource2DllPath: 'C:\\HLAE\\x64\\AfxHookSource2.dll',
      cs2ExePath: 'C:\\CS2_2024\\game\\bin\\win64\\cs2.exe',
      launchArgs: { ...DEFAULT_HLAE_CONFIG.launchArgs, tools: true },
      cs2Build: 'CS2_2024_MID2025',
    });
    const launch2024CmdLine = launch2024Args[launch2024Args.indexOf('-cmdLine') + 1];
    assert.ok(launch2024CmdLine.includes('-tools'));
    assert.ok(!launch2024CmdLine.includes('cl_trueview_show_status'));

    const startup2024 = buildHlaeStartupCommands('CS2', { tools: true, extraArgs: '' }, 'CSGO_2023_LEGACY', {
      cs2Build: 'CS2_2024_MID2025',
      mirvWsUrl: 'ws://127.0.0.1:3000/mirv',
    });
    assert.ok(!startup2024.includes('cl_trueview_show_status 0'));

    // Direct GitHub fallback stays on allowlisted HTTPS GitHub releases host
    const fallback = buildDirectHlaeReleaseFallback('v2.159.0');
    assert.equal(fallback.tagName, 'v2.159.0');
    assert.equal(fallback.assetName, 'hlae_2_159_0.zip');
    assert.ok(validateSafeHttpsGithubUrl(fallback.downloadUrl));
    assert.ok(fallback.downloadUrl.startsWith('https://github.com/advancedfx/advancedfx/releases/download/v2.159.0/'));

    // Persists cs2Build across HlaeManager reload
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-hlae-cs2era-'));
    try {
      const mgr = new HlaeManager({ dataDir: tmpRoot });
      const upd = mgr.updateConfig({ cs2Build: 'CS2_2023_LAUNCH' });
      assert.equal(upd.ok, true);
      if (upd.ok) {
        assert.equal(upd.status.config.cs2Build, 'CS2_2023_LAUNCH');
      }
      const reloaded = new HlaeManager({ dataDir: tmpRoot });
      assert.equal(reloaded.getStatus().config.cs2Build, 'CS2_2023_LAUNCH');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('maps every Steam CS2 & CS:GO beta branch and detects PatchVersion from steam.inf', () => {
    // CS2 Steam beta branches -> official HLAE release pins
    assert.equal(getCs2BuildProfile('CS2_1_40_8_8').recommendedHlaeTag, 'v2.185.4');
    assert.equal(getCs2BuildProfile('CS2_1_40_8_8').supportsTrueViewCvar, false);
    assert.equal(getCs2BuildProfile('CS2_1_41_2_9').recommendedHlaeTag, 'v2.188.0');
    assert.equal(getCs2BuildProfile('CS2_1_41_4_1').recommendedHlaeTag, 'v2.189.7');
    assert.equal(getCs2BuildProfile('CS2_1_41_6_7').recommendedHlaeTag, 'v2.191.1');
    assert.equal(getCs2BuildProfile('CS2_1_41_8_1').recommendedHlaeTag, 'v2.192.10');
    assert.equal(getCs2BuildProfile('CS2_1_42_0_0').recommendedHlaeTag, 'v2.193.1');
    assert.equal(getCs2BuildProfile('CS2_1_42_0_1').recommendedHlaeTag, 'v2.193.2');

    // CS:GO Steam beta branches: csgo_legacy, csgo, demo_viewer
    assert.equal(normalizeCsgoBuildVersion('CSGO_STEAM_BRANCH'), 'CSGO_STEAM_BRANCH');
    assert.equal(getCsgoBuildProfile('CSGO_STEAM_BRANCH').recommendedHlaeTag, 'v2.185.4');
    assert.equal(getCsgoBuildProfile('CSGO_DEMO_VIEWER').steamBetaBranch, 'demo_viewer');
    assert.equal(getCsgoBuildProfile('CSGO_DEMO_VIEWER').supportsCustomLoader, false);
    assert.equal(getCsgoBuildProfile('CSGO_DEMO_VIEWER').supportsCrosshairCode, false);

    // PatchVersion inference
    assert.equal(inferCs2BuildFromPatchVersion('1.40.8.8'), 'CS2_1_40_8_8');
    assert.equal(inferCs2BuildFromPatchVersion('1.41.4.1'), 'CS2_1_41_4_1');
    assert.equal(inferCs2BuildFromPatchVersion('1.41.8.1'), 'CS2_1_41_8_1');
    assert.equal(inferCs2BuildFromPatchVersion('1.42.0.0'), 'CS2_1_42_0_0');
    assert.equal(inferCs2BuildFromPatchVersion('1.42.0.1'), 'CS2_1_42_0_1');
    assert.equal(inferCs2BuildFromPatchVersion('1.39.9.9'), 'CS2_2023_LAUNCH');

    // steam.inf inspection
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-steaminf-'));
    try {
      const binDir = path.join(tmpRoot, 'game', 'bin', 'win64');
      const csgoDir = path.join(tmpRoot, 'game', 'csgo');
      const cfgDir = path.join(csgoDir, 'cfg');
      fs.mkdirSync(binDir, { recursive: true });
      fs.mkdirSync(cfgDir, { recursive: true });
      const exePath = path.join(binDir, 'cs2.exe');
      fs.writeFileSync(exePath, 'stub');
      fs.writeFileSync(
        path.join(csgoDir, 'steam.inf'),
        'ClientVersion=2000432\nPatchVersion=1.41.4.1\nappID=730\n',
        'utf8',
      );
      const info = inspectGameSteamInf(exePath, 'CS2');
      assert.equal(info.patchVersion, '1.41.4.1');
      assert.equal(info.clientVersion, '2000432');
      assert.equal(info.suggestedCs2Build, 'CS2_1_41_4_1');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});


