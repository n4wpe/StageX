import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  FIRST_RUN_MARKER_FILENAME,
  getFirstRunStatus,
  installStageXGsiConfig,
  markFirstRunCompleted,
  parseSteamLibraryPathsFromVdf,
  sanitizeGsiEndpointUri,
  STAGEX_GSI_FILENAME,
} from './steamGsiSetup';

test('parseSteamLibraryPathsFromVdf extracts escaped Windows and POSIX Steam library roots', () => {
  const sampleVdf = `
"libraryfolders"
{
\t"0"
\t{
\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"
\t}
\t"1"
\t{
\t\t"path"\t\t"D:\\\\SteamLibrary"
\t}
}
`;
  const paths = parseSteamLibraryPathsFromVdf(sampleVdf);
  assert.equal(paths.length, 2);
  assert.equal(paths[0], 'C:\\Program Files (x86)\\Steam');
  assert.equal(paths[1], 'D:\\SteamLibrary');
});

test('sanitizeGsiEndpointUri allows local/http(s) URIs and rejects injection or non-http schemes', () => {
  assert.equal(
    sanitizeGsiEndpointUri('http://127.0.0.1:3000/gsi'),
    'http://127.0.0.1:3000/gsi',
  );
  assert.equal(
    sanitizeGsiEndpointUri('https://hud.example.com/gsi'),
    'https://hud.example.com/gsi',
  );
  assert.equal(sanitizeGsiEndpointUri('file:///etc/passwd'), null);
  assert.equal(sanitizeGsiEndpointUri('http://127.0.0.1:3000/gsi"\n"injected'), null);
  assert.equal(sanitizeGsiEndpointUri('javascript:alert(1)'), null);
});

test('installStageXGsiConfig writes gamestate_integration_stagex.cfg strictly inside a valid CS2 cfg dir and blocks invalid paths', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-gsi-test-'));
  try {
    const cs2Root = path.join(tmpRoot, 'Counter-Strike Global Offensive');
    const cfgDir = path.join(cs2Root, 'game', 'csgo', 'cfg');
    fs.mkdirSync(cfgDir, { recursive: true });

    const res = installStageXGsiConfig({
      targetDir: cs2Root,
      game: 'CS2',
      endpointUri: 'http://127.0.0.1:3000/gsi',
    });

    assert.equal(res.ok, true);
    assert.equal(res.cfgDir, cfgDir);
    assert.equal(res.filePath, path.join(cfgDir, STAGEX_GSI_FILENAME));
    const written = fs.readFileSync(res.filePath!, 'utf8');
    assert.match(written, /"uri"\s+"http:\/\/127\.0\.0\.1:3000\/gsi"/);
    assert.ok(written.includes('StageX'));

    // Reject a non-CS folder / arbitrary path
    const badRes = installStageXGsiConfig({
      targetDir: path.join(tmpRoot, 'not-a-cs-folder'),
      game: 'CS2',
      endpointUri: 'http://127.0.0.1:3000/gsi',
    });
    assert.equal(badRes.ok, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('getFirstRunStatus triggers only on fresh installs and persists completion across startups', () => {
  const tmpFresh = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-firstrun-fresh-'));
  const tmpExisting = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-firstrun-existing-'));
  try {
    // 1. Fresh install with empty DB -> should open Welcome Wizard
    const freshBefore = getFirstRunStatus({ dataDir: tmpFresh, hasExistingDbData: false });
    assert.equal(freshBefore.isFirstInstallStartup, true);
    assert.equal(freshBefore.completed, false);

    // 2. After completing/closing wizard -> never opens again on startup
    const marked = markFirstRunCompleted({ dataDir: tmpFresh, reason: 'wizard_completed' });
    assert.equal(marked.ok, true);
    assert.equal(fs.existsSync(path.join(tmpFresh, FIRST_RUN_MARKER_FILENAME)), true);

    const freshAfter = getFirstRunStatus({ dataDir: tmpFresh, hasExistingDbData: false });
    assert.equal(freshAfter.isFirstInstallStartup, false);
    assert.equal(freshAfter.completed, true);

    // 3. Existing install (already has DB data) -> skips first-install wizard automatically
    const existingRes = getFirstRunStatus({ dataDir: tmpExisting, hasExistingDbData: true });
    assert.equal(existingRes.isFirstInstallStartup, false);
    assert.equal(existingRes.completed, true);
    assert.equal(fs.existsSync(path.join(tmpExisting, FIRST_RUN_MARKER_FILENAME)), true);
  } finally {
    fs.rmSync(tmpFresh, { recursive: true, force: true });
    fs.rmSync(tmpExisting, { recursive: true, force: true });
  }
});

