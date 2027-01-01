import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlayerMetadata } from '../types/stagex';
import {
  sanitizeCasterCamConfig,
  sanitizePlayerCamConfig,
  sanitizeTeamCamConfig,
} from './defaultData';
import { sanitizeBroadcastScene } from './stagexLogic';
import {
  buildVdoNinjaCasterPushUrl,
  buildVdoNinjaPushUrl,
  ensureNewPlayerVdoNinjaUrl,
  ensureNewPlayersBatchVdoNinjaUrls,
  generatePlayerVdoNinjaLinks,
  generateVdoNinjaCasterRoomAssignments,
  generateVdoNinjaRoomAssignments,
  normalizeVdoNinjaCasterEmbedUrl,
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
  assert.equal(normalizeVdoNinjaCasterEmbedUrl('javascript:alert(1)'), '');
  assert.equal(buildVdoNinjaCasterPushUrl('data:text/html,xss'), '');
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

test('normalizeVdoNinjaCasterEmbedUrl enables stereo audio by default and supports mute/preview/audioOnly modes', () => {
  const liveUrl = normalizeVdoNinjaCasterEmbedUrl('spunj_caster', { defaultRoom: 'StageX_Casters' });
  assert.equal(
    liveUrl,
    'https://vdo.ninja/?view=spunj_caster&room=StageX_Casters&cleanoutput&autostart&transparent&stereo&bitrate=2500&fps=30&audiobitrate=128',
  );
  assert.equal(liveUrl.includes('muted'), false);
  assert.equal(liveUrl.includes('noaudio'), false);

  const customVolUrl = normalizeVdoNinjaCasterEmbedUrl('https://vdo.ninja/?view=machine_caster&room=Desk', {
    volume: 75,
  });
  assert.ok(customVolUrl.includes('&stereo&volume=75&bitrate=2500&fps=30&audiobitrate=128'));

  const mutedPreviewUrl = normalizeVdoNinjaCasterEmbedUrl('spunj_caster', {
    defaultRoom: 'Desk',
    mutedPreview: true,
  });
  assert.ok(mutedPreviewUrl.includes('&muted&noaudio&bitrate=2500&fps=30'));
  assert.equal(mutedPreviewUrl.includes('audiobitrate='), false);

  const audioOnlyUrl = normalizeVdoNinjaCasterEmbedUrl('spunj_caster', {
    defaultRoom: 'Desk',
    audioOnly: true,
    volume: 85,
  });
  assert.equal(
    audioOnlyUrl,
    'https://vdo.ninja/?view=spunj_caster&room=Desk&cleanoutput&autostart&novideo&stereo&audiobitrate=128&volume=85',
  );
});

test('buildVdoNinjaCasterPushUrl enables webcam + stereo microphone audio without noaudio', () => {
  const pushUrl = buildVdoNinjaCasterPushUrl('https://vdo.ninja/?view=spunj_caster&room=StageX_Casters', {
    label: 'SPUNJ',
  });
  assert.equal(
    pushUrl,
    'https://vdo.ninja/?push=spunj_caster&room=StageX_Casters&label=SPUNJ&webcam&autostart&stereo&audiobitrate=128',
  );
  assert.equal(pushUrl.includes('noaudio'), false);
});

test('generateVdoNinjaCasterRoomAssignments generates unique audio-on view and push links', () => {
  const assignments = generateVdoNinjaCasterRoomAssignments(
    [
      { id: 'c1', name: 'SPUNJ', audioEnabled: true, volume: 100 },
      { id: 'c2', name: 'SPUNJ', audioEnabled: true, volume: 80 },
      { id: 'c3', name: 'Machine', audioEnabled: false, volume: 100 },
    ],
    { roomName: 'Main Desk 2026' },
  );

  assert.equal(assignments.length, 3);
  assert.equal(assignments[0].streamId, 'spunj_caster');
  assert.equal(assignments[1].streamId, 'spunj_2_caster');
  assert.equal(assignments[2].streamId, 'machine_caster');
  assert.ok(assignments[0].viewUrl.includes('room=Main_Desk_2026'));
  assert.ok(assignments[0].viewUrl.includes('&stereo&bitrate=2500&fps=30&audiobitrate=128'));
  assert.ok(assignments[0].pushUrl.includes('&webcam&autostart&stereo&audiobitrate=128'));
  assert.ok(assignments[1].viewUrl.includes('&volume=80'));
  assert.ok(assignments[2].viewUrl.includes('&muted&noaudio'));
});

test('sanitizeCasterCamConfig clamps slots/volume, strips unsafe URLs, and preserves audio-on defaults', () => {
  const sanitized = sanitizeCasterCamConfig({
    roomName: 'Bad Room Name!!!',
    layout: 'DUO',
    keepAudioAliveOffScene: true,
    casters: [
      {
        id: 'caster-1',
        name: '  SPUNJ  ',
        role: 'Analyst',
        handle: '@SPUNJ',
        countryCode: 'au',
        vdoNinjaUrl: 'javascript:alert(1)',
        audioEnabled: true,
        volume: 180,
        enabled: true,
      },
      {
        id: 'caster-2',
        name: 'Machine',
        role: 'Play-by-Play',
        handle: '',
        countryCode: 'gb',
        vdoNinjaUrl: 'machine_caster',
        audioEnabled: true,
        volume: -20,
        enabled: true,
      },
    ],
  });

  assert.equal(sanitized.roomName, 'Bad_Room_Name');
  assert.equal(sanitized.layout, 'DUO');
  assert.equal(sanitized.casters.length, 2);
  assert.equal(sanitized.casters[0].name, 'SPUNJ');
  assert.equal(sanitized.casters[0].countryCode, 'AU');
  assert.equal(sanitized.casters[0].vdoNinjaUrl, '');
  assert.equal(sanitized.casters[0].volume, 100);
  assert.equal(sanitized.casters[1].volume, 0);
  assert.equal(sanitized.casters[1].audioEnabled, true);
  assert.ok(sanitized.casters[1].vdoNinjaUrl.includes('view=machine_caster'));
});

test('sanitizeBroadcastScene supports CASTER_CAM, TEAM_CAM, PLAYER_CAM and legacy aliases', () => {
  assert.equal(sanitizeBroadcastScene('CASTER_CAM'), 'CASTER_CAM');
  assert.equal(sanitizeBroadcastScene('caster_desk'), 'CASTER_CAM');
  assert.equal(sanitizeBroadcastScene('CASTERS'), 'CASTER_CAM');
  assert.equal(sanitizeBroadcastScene('TEAM_CAM'), 'TEAM_CAM');
  assert.equal(sanitizeBroadcastScene('team_cams'), 'TEAM_CAM');
  assert.equal(sanitizeBroadcastScene('PLAYER_CAM'), 'PLAYER_CAM');
  assert.equal(sanitizeBroadcastScene('individual_player_cam'), 'PLAYER_CAM');
});

test('sanitizeTeamCamConfig and sanitizePlayerCamConfig clamp and validate defaults cleanly', () => {
  const teamCam = sanitizeTeamCamConfig({
    targetMode: 'AUTO_WINNER',
    layout: 'PYRAMID_3_2',
    transparentBackground: true,
    titleOverride: '  TEAM REACTION  ',
  });
  assert.equal(teamCam.targetMode, 'AUTO_WINNER');
  assert.equal(teamCam.layout, 'PYRAMID_3_2');
  assert.equal(teamCam.transparentBackground, true);
  assert.equal(teamCam.titleOverride, 'TEAM REACTION');
  assert.equal(teamCam.showNames, true);

  const playerCam = sanitizePlayerCamConfig({
    targetMode: 'SELECTED',
    steamId64: '  76561198000000001  ',
    enableAudio: true,
    volume: 140,
  });
  assert.equal(playerCam.targetMode, 'SELECTED');
  assert.equal(playerCam.steamId64, '76561198000000001');
  assert.equal(playerCam.enableAudio, true);
  assert.equal(playerCam.volume, 100);

  const playerCamDefault = sanitizePlayerCamConfig(null);
  assert.equal(playerCamDefault.targetMode, 'FOLLOW_OBSERVED');
  assert.equal(playerCamDefault.enableAudio, false);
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

test('generatePlayerVdoNinjaLinks creates unique muted view and push links without leaking SteamID64', () => {
  const existing: PlayerMetadata[] = [
    {
      steamId64: '76561198000000001',
      alias: 'm0NESY',
      realName: 'Ilya Osipov',
      teamId: 'team-a',
      country: 'ru',
      role: 'AWPer',
      vdoNinjaUrl:
        'https://vdo.ninja/?view=m0nesy_cam&room=StageX&cleanoutput&autostart&muted&noaudio&transparent&bitrate=800&fps=30',
    },
  ];

  const links = generatePlayerVdoNinjaLinks(
    { steamId64: '76561198000000002', alias: 'm0NESY' },
    existing,
    { roomName: 'Blast Fall' },
  );

  assert.equal(links.streamId, 'm0nesy_2_cam');
  assert.equal(links.room, 'Blast_Fall');
  assert.equal(
    links.viewUrl,
    'https://vdo.ninja/?view=m0nesy_2_cam&room=Blast_Fall&cleanoutput&autostart&muted&noaudio&transparent&bitrate=800&fps=30',
  );
  assert.equal(
    links.pushUrl,
    'https://vdo.ninja/?push=m0nesy_2_cam&room=Blast_Fall&label=m0NESY&webcam&noaudio&autostart',
  );
  assert.equal(links.viewUrl.includes('76561198000000002'), false);
  assert.equal(links.pushUrl.includes('76561198000000002'), false);
});

test('ensureNewPlayerVdoNinjaUrl auto-generates links for new players while preserving explicit URLs and cleared edits', () => {
  const existing: PlayerMetadata[] = [
    {
      steamId64: '76561198000000010',
      alias: 'donk',
      realName: 'Danil Kryshkovets',
      teamId: 'team-a',
      country: 'ru',
      role: 'Entry',
      vdoNinjaUrl:
        'https://vdo.ninja/?view=donk_cam&room=StageX&cleanoutput&autostart&muted&noaudio&transparent&bitrate=800&fps=30',
    },
  ];

  // Brand-new player without vdoNinjaUrl -> auto-generated view + derivable push URL
  const added = ensureNewPlayerVdoNinjaUrl(
    {
      steamId64: '76561198000000011',
      alias: 'sh1ro',
      realName: 'Dmitry Sokolov',
      teamId: 'team-a',
      country: 'ru',
      role: 'AWPer',
    },
    existing,
  );
  assert.ok(added.generatedLinks);
  assert.equal(added.generatedLinks.streamId, 'sh1ro_cam');
  assert.equal(added.player.vdoNinjaUrl, added.generatedLinks.viewUrl);
  assert.equal(
    buildVdoNinjaPushUrl(added.player.vdoNinjaUrl, { label: added.player.alias }),
    added.generatedLinks.pushUrl,
  );

  // Brand-new player with explicit custom URL -> preserved untouched
  const customUrl = normalizeVdoNinjaEmbedUrl('custom_cam', 'CustomRoom');
  const explicit = ensureNewPlayerVdoNinjaUrl(
    {
      steamId64: '76561198000000012',
      alias: 'zont1x',
      realName: 'Myroslav Plakhotia',
      teamId: 'team-a',
      country: 'ua',
      role: 'Rifler',
      vdoNinjaUrl: customUrl,
    },
    existing,
  );
  assert.equal(explicit.generatedLinks, null);
  assert.equal(explicit.player.vdoNinjaUrl, customUrl);

  // Editing an existing player after clicking "Clear Cam" -> stays cleared (not re-populated)
  const clearedEdit = ensureNewPlayerVdoNinjaUrl(
    {
      steamId64: '76561198000000010',
      alias: 'donk',
      realName: 'Danil Kryshkovets',
      teamId: 'team-a',
      country: 'ru',
      role: 'Entry',
      vdoNinjaUrl: '',
    },
    existing,
    { previousSteamId64: '76561198000000010' },
  );
  assert.equal(clearedEdit.generatedLinks, null);
  assert.equal(clearedEdit.player.vdoNinjaUrl, '');
});

test('ensureNewPlayersBatchVdoNinjaUrls deduplicates newly added batch profiles and respects existing players', () => {
  const existing: PlayerMetadata[] = [
    {
      steamId64: '76561198000000020',
      alias: 'NiKo',
      realName: 'Nikola Kovac',
      teamId: 'team-a',
      country: 'ba',
      role: 'Rifler',
      vdoNinjaUrl: '',
    },
  ];

  const batch: PlayerMetadata[] = [
    {
      steamId64: '76561198000000020',
      alias: 'NiKo',
      realName: 'Nikola Kovac',
      teamId: 'team-a',
      country: 'ba',
      role: 'Rifler',
    },
    {
      steamId64: '76561198000000021',
      alias: 'ropz',
      realName: 'Robin Kool',
      teamId: 'team-b',
      country: 'ee',
      role: 'Lurker',
    },
    {
      steamId64: '76561198000000022',
      alias: 'ropz',
      realName: 'Robin Alt',
      teamId: 'team-c',
      country: 'ee',
      role: 'Lurker',
    },
  ];

  const enriched = ensureNewPlayersBatchVdoNinjaUrls(batch, existing, { roomName: 'StageX' });
  // Existing player untouched
  assert.equal(enriched[0].vdoNinjaUrl, undefined);
  // Two new players with same alias get distinct stream IDs
  assert.equal(parseVdoNinjaInput(enriched[1].vdoNinjaUrl)?.streamId, 'ropz_cam');
  assert.equal(parseVdoNinjaInput(enriched[2].vdoNinjaUrl)?.streamId, 'ropz_2_cam');
  assert.ok(
    buildVdoNinjaPushUrl(enriched[1].vdoNinjaUrl, { label: 'ropz' }).includes('push=ropz_cam'),
  );
  assert.ok(
    buildVdoNinjaPushUrl(enriched[2].vdoNinjaUrl, { label: 'ropz' }).includes('push=ropz_2_cam'),
  );
});

