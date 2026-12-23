import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_DB_FOLDER_NAME,
  migrateLegacyDatabaseFilesIntoDbDir,
  resolveDbDirectory,
} from './dbDirectory';
import { resolveUploadsDirectories } from './mediaPersistence';

test('resolveDbDirectory and resolveUploadsDirectories place db/ and uploads/ out in the open at appRoot', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-open-dirs-'));
  try {
    assert.equal(DEFAULT_DB_FOLDER_NAME, 'db');

    const dbRes = resolveDbDirectory(tmpRoot, {});
    const uploadsRes = resolveUploadsDirectories(tmpRoot, '');

    assert.equal(dbRes.dir, path.join(tmpRoot, 'db'));
    assert.equal(dbRes.usedFallback, false);
    assert.equal(uploadsRes.primaryUploadsDir, path.join(tmpRoot, 'uploads'));
    assert.equal(fs.existsSync(dbRes.dir), true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('migrateLegacyDatabaseFilesIntoDbDir migrates root, data/, and legacy DB/ files cleanly into db/', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-db-migrate-'));
  try {
    const legacyDataDir = path.join(tmpRoot, 'data');
    const legacyUpperDbDir = path.join(tmpRoot, 'DB');
    const openDbDir = path.join(tmpRoot, 'db');

    fs.mkdirSync(path.join(legacyDataDir, 'demo-uploads'), { recursive: true });
    fs.mkdirSync(legacyUpperDbDir, { recursive: true });

    fs.writeFileSync(path.join(tmpRoot, 'stagex-state.json'), '{"legacy":"root"}');
    fs.writeFileSync(path.join(legacyDataDir, 'stagex.db'), 'sqlite-bytes');
    fs.writeFileSync(path.join(legacyDataDir, 'demo-uploads', 'match.dem'), 'demo-bytes');
    fs.writeFileSync(path.join(legacyUpperDbDir, 'stagex-preferences.json'), '{"uiLanguage":"vi"}');

    const report = migrateLegacyDatabaseFilesIntoDbDir(tmpRoot, openDbDir);
    assert.equal(report.migratedFiles.includes('stagex-state.json'), true);
    assert.equal(report.migratedFiles.includes('stagex.db'), true);
    assert.equal(report.migratedFiles.includes('stagex-preferences.json'), true);
    assert.equal(report.migratedFiles.includes('demo-uploads/match.dem'), true);

    assert.equal(fs.readFileSync(path.join(openDbDir, 'stagex-state.json'), 'utf-8'), '{"legacy":"root"}');
    assert.equal(fs.readFileSync(path.join(openDbDir, 'stagex.db'), 'utf-8'), 'sqlite-bytes');
    assert.equal(
      fs.readFileSync(path.join(openDbDir, 'stagex-preferences.json'), 'utf-8'),
      '{"uiLanguage":"vi"}',
    );
    assert.equal(
      fs.readFileSync(path.join(openDbDir, 'demo-uploads', 'match.dem'), 'utf-8'),
      'demo-bytes',
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
