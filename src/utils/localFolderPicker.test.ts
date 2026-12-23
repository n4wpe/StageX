import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractWindowsDrivePrefix,
  inferWindowsPathFromPickedFolder,
  inspectRelativeFilePaths,
  isLinuxContainerPath,
  isRemoteCloudHost,
  replaceWindowsDrivePrefix,
} from './localFolderPicker.ts';

test('isRemoteCloudHost distinguishes localhost from published Cloud Run domains', () => {
  assert.equal(isRemoteCloudHost('localhost'), false);
  assert.equal(isRemoteCloudHost('127.0.0.1'), false);
  assert.equal(isRemoteCloudHost('::1'), false);
  assert.equal(isRemoteCloudHost('stagex-hud.run.app'), true);
  assert.equal(
    isRemoteCloudHost('ais-pre-awxirjxswkujnpvvhymbls-671141308228.asia-east1.run.app'),
    true,
  );
});

test('isLinuxContainerPath flags Cloud Run container paths and ignores Windows paths', () => {
  assert.equal(isLinuxContainerPath('/workspace/db'), true);
  assert.equal(isLinuxContainerPath('/workspace/db/hlae'), true);
  assert.equal(isLinuxContainerPath('/app/applet'), true);
  assert.equal(isLinuxContainerPath('C:\\Program Files (x86)\\HLAE'), false);
  assert.equal(isLinuxContainerPath('D:\\Games\\HLAE'), false);
});

test('inspectRelativeFilePaths detects HLAE, CS2, and CS:GO binaries and cfg directories', () => {
  const hlaeCheck = inspectRelativeFilePaths(
    ['HLAE.exe', 'x64/AfxHookSource2.dll', 'AfxHookSource.dll'],
    'hlae',
  );
  assert.equal(hlaeCheck.hlaeExeFound, true);
  assert.equal(hlaeCheck.hookSource2Found, true);
  assert.equal(hlaeCheck.hookSource1Found, true);
  assert.equal(hlaeCheck.detectedRelativeExePath, 'HLAE.exe');

  const cs2Check = inspectRelativeFilePaths(
    ['game/bin/win64/cs2.exe', 'game/csgo/cfg/autoexec.cfg'],
    'cs2',
  );
  assert.equal(cs2Check.cs2ExeFound, true);
  assert.equal(cs2Check.cfgDirFound, true);
  assert.equal(cs2Check.detectedRelativeExePath, 'game/bin/win64/cs2.exe');
  assert.equal(cs2Check.detectedRelativeCfgPath, 'game/csgo/cfg');

  const csgoCheck = inspectRelativeFilePaths(['csgo.exe', 'csgo/cfg/config.cfg'], 'csgo');
  assert.equal(csgoCheck.csgoExeFound, true);
  assert.equal(csgoCheck.cfgDirFound, true);
  assert.equal(csgoCheck.detectedRelativeExePath, 'csgo.exe');
  assert.equal(csgoCheck.detectedRelativeCfgPath, 'csgo/cfg');
});

test('inferWindowsPathFromPickedFolder preserves existing drive/parent prefix and resolves subpaths', () => {
  const cs2FromRoot = inferWindowsPathFromPickedFolder({
    kind: 'cs2',
    rootFolderName: 'Counter-Strike Global Offensive',
    verification: {
      cs2ExeFound: true,
      detectedRelativeExePath: 'game/bin/win64/cs2.exe',
    },
    existingPath: 'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
  });
  assert.equal(
    cs2FromRoot,
    'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
  );

  const hlaeDefault = inferWindowsPathFromPickedFolder({
    kind: 'hlae',
    rootFolderName: 'HLAE',
    verification: { hlaeExeFound: true, detectedRelativeExePath: 'HLAE.exe' },
    existingPath: '/workspace/db',
  });
  assert.equal(hlaeDefault, 'C:\\Program Files (x86)\\HLAE');

  assert.equal(extractWindowsDrivePrefix('E:\\Games\\HLAE'), 'E:');
  assert.equal(replaceWindowsDrivePrefix('C:\\Program Files (x86)\\HLAE', 'D:'), 'D:\\Program Files (x86)\\HLAE');
});
