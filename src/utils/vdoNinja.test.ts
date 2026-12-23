import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlayerMetadata } from '../types/stagex';
import {
  buildVdoNinjaPushUrl,
  generateVdoNinjaRoomAssignments,
  normalizeVdoNinjaEmbedUrl,
  parseVdoNinjaInput,
  parseVdoNinjaMessageEvent,
} from './vdoNinja';

test('normalizeVdoNinjaEmbedUrl accepts bare stream ID and appends clean broadcast flags', () => {
  const url = normalizeVdoNinjaEmbedUrl('b1t_cam');
  assert.equal(
    url,
    'https://vdo.ninja/?view=b1t_cam&cleanoutput&autostart&muted&noaudio&transparent&bitrate=800&fps=30',
  );
});

test('normalizeVdoNinjaEmbedUrl accepts full VDO.Ninja view URL, preserves room, and normalizes flags', () => {
  const url = normalizeVdoNinjaEmbedUrl('https://vdo.ninja/?view=b1t_cam&room=StageX&bitrate=5000&audio=1');
  assert.equal(
    url,
    'https://vdo.ninja/?view=b1t_cam&room=StageX&cleanoutput&autostart&muted&noaudio&transparent&bitrate=800&fps=30',
  );
});

test('normalizeVdoNinjaEmbedUrl converts pasted push URL cleanly into broadcast view URL', () => {
  const url = normalizeVdoNinjaEmbedUrl('https://vdo.ninja/?push=s1mple_cam&room=RioMajor');
  assert.equal(
    url,
    'https://vdo.ninja/?view=s1mple_cam&room=RioMajor&cleanoutput&autostart&muted&noaudio&transparent&bitrate=800&fps=30',
  );
});

test('parseVdoNinjaInput rejects unsafe protocols and malformed inputs', () => {
  assert.equal(parseVdoNinjaInput('javascript:alert(1)'), null);
  assert.equal(parseVdoNinjaInput('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(parseVdoNinjaInput('http://evil.example/?view=test'), null);
  assert.equal(parseVdoNinjaInput('   '), null);
  assert.equal(normalizeVdoNinjaEmbedUrl('javascript:alert(1)'), '');
});

test('buildVdoNinjaPushUrl generates player camera push link from view URL or stream ID', () => {
  assert.equal(
    buildVdoNinjaPushUrl('https://vdo.ninja/?view=b1t_cam&room=StageX', { label: 'b1t' }),
    'https://vdo.ninja/?push=b1t_cam&room=StageX&label=b1t&webcam&noaudio&autostart',
  );
  assert.equal(
    buildVdoNinjaPushUrl('zywoo_cam', { defaultRoom: 'Rio2022', label: 'ZywOo' }),
    'https://vdo.ninja/?push=zywoo_cam&room=Rio2022&label=ZywOo&webcam&noaudio&autostart',
  );
});

test('generateVdoNinjaRoomAssignments prioritizes active Team A + Team B players (10 max) and deduplicates aliases without leaking SteamID64', () => {
  const makePlayer = (idx: number, teamId: string, alias: string): PlayerMetadata => ({
    steamId64: `765611980000000${String(idx).padStart(2, '0')}`,
    alias,
    realName: alias,
    teamId,
    country: 'ua',
    role: 'Rifler',
  });

  const roster: PlayerMetadata[] = [
    makePlayer(1, 'team-other', 'BenchGuy'),
    makePlayer(2, 'team-a', 'b1t'),
    makePlayer(3, 'team-a', 's1mple'),
    makePlayer(4, 'team-a', 'electronic'),
    makePlayer(5, 'team-a', 'sdy'),
    makePlayer(6, 'team-a', 'Perfecto'),
    makePlayer(7, 'team-b', 'ZywOo'),
    makePlayer(8, 'team-b', 'apEX'),
    makePlayer(9, 'team-b', 'dupreeh'),
    makePlayer(10, 'team-b', 'Spinx'),
    makePlayer(11, 'team-b', 'b1t'), // duplicate alias across teams
  ];

  const assignments = generateVdoNinjaRoomAssignments(roster, {
    roomName: 'StageX Rio',
    teamAId: 'team-a',
    teamBId: 'team-b',
  });

  assert.equal(assignments.length, 10);
  // Bench player on team-other should not displace active Team A/B 10 players
  assert.equal(
    assignments.some((a) => a.alias === 'BenchGuy'),
    false,
  );

  const streamIds = assignments.map((a) => a.streamId);
  assert.equal(new Set(streamIds).size, 10);
  assert.equal(assignments[0].streamId, 'b1t_cam');
  assert.equal(assignments[9].streamId, 'b1t_2_cam');
  for (const item of assignments) {
    assert.ok(item.viewUrl.includes('&cleanoutput&autostart&muted&noaudio&transparent&bitrate=800&fps=30'));
    assert.ok(item.viewUrl.includes('room=StageX_Rio'));
    assert.ok(item.pushUrl.includes(`push=${item.streamId}`));
    assert.equal(item.viewUrl.includes(item.steamId64), false);
    assert.equal(item.pushUrl.includes(item.steamId64), false);
  }
});

test('parseVdoNinjaMessageEvent detects live and offline stream signals', () => {
  assert.deepEqual(
    parseVdoNinjaMessageEvent({ action: 'view-connection', value: true, streamID: 'b1t_cam' }),
    { streamId: 'b1t_cam', status: 'live' },
  );
  assert.deepEqual(
    parseVdoNinjaMessageEvent({ action: 'view-connection', value: false, streamID: 'b1t_cam' }),
    { streamId: 'b1t_cam', status: 'offline' },
  );
  assert.deepEqual(
    parseVdoNinjaMessageEvent({ action: 'end-view-connection', streamID: 's1mple_cam' }),
    { streamId: 's1mple_cam', status: 'offline' },
  );
  assert.deepEqual(
    parseVdoNinjaMessageEvent({ action: 'remote-track-added', streamID: 's1mple_cam' }),
    { streamId: 's1mple_cam', status: 'live' },
  );
  assert.equal(parseVdoNinjaMessageEvent({ action: 'unknown-event' }), null);
});
