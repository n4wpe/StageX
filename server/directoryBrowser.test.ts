import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  listDirectoriesAtPath,
  normalizePickTargetKind,
  openNativeDirectoryPicker,
} from './directoryBrowser';

test('listDirectoriesAtPath lists subdirectories only, flags cfg folders, and omits files', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-dir-browser-'));
  try {
    const csgoDir = path.join(tmpRoot, 'csgo');
    const cfgDir = path.join(csgoDir, 'cfg');
    const otherDir = path.join(csgoDir, 'maps');
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.mkdirSync(otherDir, { recursive: true });
    fs.writeFileSync(path.join(csgoDir, 'secret.txt'), 'do not expose files', 'utf8');

    const result = listDirectoriesAtPath(csgoDir);
    assert.equal(result.ok, true);
    assert.equal(result.currentPath, path.resolve(csgoDir));
    assert.equal(result.parentPath, path.resolve(tmpRoot));

    const names = result.directories.map((d) => d.name);
    assert.deepEqual(names, ['cfg', 'maps']);
    assert.equal(result.directories[0].isCfgFolder, true);
    assert.equal(result.directories[1].isCfgFolder, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('listDirectoriesAtPath rejects control characters and falls back cleanly on missing subpath', () => {
  const invalid = listDirectoriesAtPath('/tmp/bad\0path');
  assert.equal(invalid.ok, false);
  assert.match(invalid.error || '', /invalid characters/i);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-dir-fallback-'));
  try {
    const missingChild = path.join(tmpRoot, 'does', 'not', 'exist');
    const fallback = listDirectoriesAtPath(missingChild);
    assert.equal(fallback.ok, true);
    assert.equal(fallback.currentPath, path.resolve(tmpRoot));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('normalizePickTargetKind and headless Linux picker handle invalid kinds and headless safely', async () => {
  assert.equal(normalizePickTargetKind('cs2'), 'cs2');
  assert.equal(normalizePickTargetKind('csgo'), 'csgo');
  assert.equal(normalizePickTargetKind('arbitrary; rm -rf /'), 'generic');

  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    const res = await openNativeDirectoryPicker({ targetKind: 'cs2', platform: 'linux' });
    assert.equal(res.ok, false);
    assert.equal(res.unsupported, true);
    assert.equal(res.path, null);
  }
});
