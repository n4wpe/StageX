import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  fetchAndPersistSteamAvatar,
  normalizeSteamId64,
  parseSteamProfileXml,
  validateSafeSteamAvatarUrl,
} from './steamAvatarService';
import {
  listPersistedUploadFiles,
  readPersistedMediaManifest,
  verifySnapshotUploadedMedia,
} from './mediaPersistence';
import type { StageXDatabaseSnapshot } from '../src/types/stagex';

// Minimal valid JPEG header + EOI bytes recognized by validateAndSniffImageBuffer
const SAMPLE_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0x00, 0x48, 0x00, 0x00, 0xff, 0xd9,
]);

test('normalizeSteamId64 accepts only exact 17-digit numeric SteamID64 values', () => {
  assert.equal(normalizeSteamId64('76561198012345678'), '76561198012345678');
  assert.equal(normalizeSteamId64('  76561198012345678  '), '76561198012345678');
  assert.equal(normalizeSteamId64('7656119801234567'), null);
  assert.equal(normalizeSteamId64('765611980123456789'), null);
  assert.equal(normalizeSteamId64('../76561198012345678'), null);
  assert.equal(normalizeSteamId64('7656119801234567a'), null);
  assert.equal(normalizeSteamId64(''), null);
});

test('parseSteamProfileXml extracts CDATA avatarFull and steamID persona name cleanly', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <profile>
    <steamID64>76561198012345678</steamID64>
    <steamID><![CDATA[s1mple]]></steamID>
    <avatarFull><![CDATA[https://avatars.steamstatic.com/abcdef123456_full.jpg]]></avatarFull>
  </profile>`;
  const parsed = parseSteamProfileXml(xml);
  assert.equal(parsed.personaName, 's1mple');
  assert.equal(parsed.avatarFullUrl, 'https://avatars.steamstatic.com/abcdef123456_full.jpg');
  assert.equal(parsed.errorMessage, null);
});

test('validateSafeSteamAvatarUrl allows official Steam CDNs and blocks arbitrary or private hosts', () => {
  assert.equal(
    validateSafeSteamAvatarUrl('https://avatars.steamstatic.com/a1b2c3_full.jpg').valid,
    true,
  );
  assert.equal(
    validateSafeSteamAvatarUrl('https://avatars.akamai.steamstatic.com/a1b2c3_full.jpg').valid,
    true,
  );
  assert.equal(
    validateSafeSteamAvatarUrl('http://127.0.0.1/avatar.jpg').valid,
    false,
  );
  assert.equal(
    validateSafeSteamAvatarUrl('http://169.254.169.254/latest/meta-data/').valid,
    false,
  );
  assert.equal(
    validateSafeSteamAvatarUrl('https://evil.example.com/avatar.jpg').valid,
    false,
  );
});

test('fetchAndPersistSteamAvatar downloads XML avatarFull into uploads/avatars/<id>.jpg and registers in media-manifest.json', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-steam-avatar-'));
  const steamId64 = '76561198012345678';
  const expectedAvatarCdn = 'https://avatars.steamstatic.com/test1234_full.jpg';

  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === `https://steamcommunity.com/profiles/${steamId64}/?xml=1`) {
      return new Response(
        `<profile><steamID><![CDATA[ZywOo]]></steamID><avatarFull><![CDATA[${expectedAvatarCdn}]]></avatarFull></profile>`,
        { status: 200, headers: { 'content-type': 'application/xml' } },
      );
    }
    if (url === expectedAvatarCdn) {
      return new Response(SAMPLE_JPEG_BYTES, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    }
    return new Response('Not Found', { status: 404 });
  };

  try {
    const result = await fetchAndPersistSteamAvatar(steamId64, {
      uploadsDir: tmpDir,
      fetchImpl: mockFetch,
    });

    assert.equal(result.steamId64, steamId64);
    assert.equal(result.avatarUrl, `/uploads/avatars/${steamId64}.jpg`);
    assert.equal(result.personaName, 'ZywOo');
    assert.equal(result.source, 'xml');
    assert.equal(result.size, SAMPLE_JPEG_BYTES.byteLength);

    const savedFilePath = path.join(tmpDir, 'avatars', `${steamId64}.jpg`);
    assert.equal(fs.existsSync(savedFilePath), true);
    assert.deepEqual(new Uint8Array(fs.readFileSync(savedFilePath)), SAMPLE_JPEG_BYTES);

    const manifest = readPersistedMediaManifest(tmpDir);
    assert.equal(manifest.avatars[steamId64]?.url, `/uploads/avatars/${steamId64}.jpg`);
    assert.equal(manifest.avatars[steamId64]?.personaName, 'ZywOo');

    const listed = listPersistedUploadFiles(tmpDir);
    assert.equal(
      listed.some((file) => file.url === `/uploads/avatars/${steamId64}.jpg`),
      true,
    );

    const verification = verifySnapshotUploadedMedia(
      {
        players: [{ steamId64, avatarUrl: `/uploads/avatars/${steamId64}.jpg` }],
      } as unknown as StageXDatabaseSnapshot,
      tmpDir,
    );
    assert.deepEqual(verification.verified, [`/uploads/avatars/${steamId64}.jpg`]);
    assert.deepEqual(verification.missing, []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('fetchAndPersistSteamAvatar falls back to Steam Web API when XML fails and STEAM_API_KEY is set', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-steam-fallback-'));
  const steamId64 = '76561198099999999';
  const expectedAvatarCdn = 'https://avatars.cloudflare.steamstatic.com/fallback99_full.jpg';

  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('steamcommunity.com/profiles/')) {
      return new Response('Service Unavailable', { status: 503 });
    }
    if (url.includes('api.steampowered.com/ISteamUser/GetPlayerSummaries')) {
      return new Response(
        JSON.stringify({
          response: {
            players: [
              {
                steamid: steamId64,
                personaname: 'donk',
                avatarfull: expectedAvatarCdn,
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url === expectedAvatarCdn) {
      return new Response(SAMPLE_JPEG_BYTES, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    }
    return new Response('Not Found', { status: 404 });
  };

  try {
    const result = await fetchAndPersistSteamAvatar(steamId64, {
      uploadsDir: tmpDir,
      steamApiKey: 'test-steam-key',
      fetchImpl: mockFetch,
    });
    assert.equal(result.source, 'steam-api');
    assert.equal(result.personaName, 'donk');
    assert.equal(result.avatarUrl, `/uploads/avatars/${steamId64}.jpg`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
