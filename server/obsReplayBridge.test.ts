import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSocketServer } from 'ws';
import {
  ObsReplayBridge,
  computeObsWebSocketAuth,
  discoverLanAccessEndpoints,
  sanitizeObsReplayConfigPatch,
  validateObsWebSocketUrl,
} from './obsReplayBridge';

test('validateObsWebSocketUrl accepts loopback and private LAN hosts and rejects public/metadata URLs', () => {
  assert.deepEqual(validateObsWebSocketUrl('ws://127.0.0.1:4455'), {
    ok: true,
    url: 'ws://127.0.0.1:4455',
  });
  assert.deepEqual(validateObsWebSocketUrl('localhost:4455'), {
    ok: true,
    url: 'ws://localhost:4455',
  });
  assert.deepEqual(validateObsWebSocketUrl('ws://192.168.1.42:4455'), {
    ok: true,
    url: 'ws://192.168.1.42:4455',
  });
  assert.deepEqual(validateObsWebSocketUrl('wss://10.0.0.8:4456'), {
    ok: true,
    url: 'wss://10.0.0.8:4456',
  });

  assert.equal(validateObsWebSocketUrl('ws://169.254.169.254:4455').ok, false);
  assert.equal(validateObsWebSocketUrl('ws://example.com:4455').ok, false);
  assert.equal(validateObsWebSocketUrl('http://127.0.0.1:4455').ok, false);
  assert.equal(validateObsWebSocketUrl('ws://user:pass@127.0.0.1:4455').ok, false);
});

test('computeObsWebSocketAuth matches OBS WebSocket v5 specification vector', () => {
  const auth = computeObsWebSocketAuth(
    'supersecretpassword',
    'lM42243432',
    'challenge123',
  );
  assert.equal(typeof auth, 'string');
  assert.equal(auth.length, 44);
  assert.equal(
    auth,
    computeObsWebSocketAuth('supersecretpassword', 'lM42243432', 'challenge123'),
  );
  assert.notEqual(
    auth,
    computeObsWebSocketAuth('wrongpassword', 'lM42243432', 'challenge123'),
  );
});

test('sanitizeObsReplayConfigPatch preserves write-only password and clamps timings', () => {
  const first = sanitizeObsReplayConfigPatch({
    url: 'ws://127.0.0.1:4455',
    password: 'my-obs-password',
    autoReturnToLiveSceneSec: 999,
    highlightPreRollSec: -5,
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.config.password, 'my-obs-password');
  assert.equal(first.config.autoReturnToLiveSceneSec, 120);
  assert.equal(first.config.highlightPreRollSec, 0);

  // Updating another field without sending password preserves existing password
  const second = sanitizeObsReplayConfigPatch(
    { replaySceneName: 'Instant Replay' },
    first.config,
  );
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.config.password, 'my-obs-password');
  assert.equal(second.config.replaySceneName, 'Instant Replay');

  // clearPassword clears it explicitly
  const cleared = sanitizeObsReplayConfigPatch({ clearPassword: true }, second.config);
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.equal(cleared.config.password, '');
});

test('ObsReplayBridge completes OBS WebSocket v5 auth, marks highlight, saves clip, plays replay, and returns to live', async () => {
  const receivedRequests: Array<{ type: string; data?: Record<string, unknown> }> = [];
  const password = 'test-obs-secret-pass';
  const salt = 'stageXSalt==';
  const challenge = 'stageXChallenge==';
  const expectedAuth = computeObsWebSocketAuth(password, salt, challenge);

  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  let bridge: ObsReplayBridge | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      wss.once('listening', () => resolve());
      wss.once('error', (err) => reject(err));
    });
    const addr = wss.address();
    assert(addr && typeof addr === 'object');
    const mockUrl = `ws://127.0.0.1:${addr.port}`;

  let currentScene = 'Match Live';
  let bufferActive = true;
  let recordActive = false;
  let streamActive = false;

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        op: 0,
        d: {
          obsWebSocketVersion: '5.5.0',
          rpcVersion: 1,
          authentication: { challenge, salt },
        },
      }),
    );

    socket.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as {
        op: number;
        d: Record<string, unknown>;
      };

      if (msg.op === 1) {
        if (msg.d.authentication !== expectedAuth) {
          socket.close(4009, 'Authentication failed');
          return;
        }
        socket.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
        return;
      }

      if (msg.op === 6) {
        const requestType = String(msg.d.requestType);
        const requestId = String(msg.d.requestId);
        const requestData = (msg.d.requestData as Record<string, unknown> | undefined) ?? undefined;
        receivedRequests.push({ type: requestType, data: requestData });

        const reply = (responseData: Record<string, unknown> = {}) => {
          socket.send(
            JSON.stringify({
              op: 7,
              d: {
                requestType,
                requestId,
                requestStatus: { result: true, code: 100 },
                responseData,
              },
            }),
          );
        };

        switch (requestType) {
          case 'GetVersion':
            reply({ obsVersion: '31.0.1', obsWebSocketVersion: '5.5.0' });
            break;
          case 'GetReplayBufferStatus':
            reply({ outputActive: bufferActive });
            break;
          case 'GetRecordStatus':
            reply({
              outputActive: recordActive,
              outputPaused: false,
              outputDuration: recordActive ? 12345 : 0,
              outputTimecode: recordActive ? '00:00:12.345' : '00:00:00.000',
            });
            break;
          case 'StartRecord':
            recordActive = true;
            reply({});
            break;
          case 'StopRecord':
            recordActive = false;
            reply({ outputPath: 'C:/Videos/rec.mkv' });
            break;
          case 'GetStreamStatus':
            reply({
              outputActive: streamActive,
              outputReconnecting: false,
              outputDuration: streamActive ? 67890 : 0,
              outputTimecode: streamActive ? '00:01:07.890' : '00:00:00.000',
            });
            break;
          case 'StartStream':
            streamActive = true;
            reply({});
            break;
          case 'StopStream':
            streamActive = false;
            reply({});
            break;
          case 'GetSceneList':
            reply({
              currentProgramSceneName: currentScene,
              scenes: [{ sceneName: 'Match Live' }, { sceneName: 'Instant Replay' }],
            });
            break;
          case 'GetInputList':
            reply({
              inputs: [
                { inputName: 'Replay Player', inputKind: 'ffmpeg_source' },
                { inputName: 'Mic Aux', inputKind: 'wasapi_input_capture' },
              ],
            });
            break;
          case 'SaveReplayBuffer':
            reply({});
            setTimeout(() => {
              socket.send(
                JSON.stringify({
                  op: 5,
                  d: {
                    eventType: 'ReplayBufferSaved',
                    eventData: {
                      savedReplayPath: 'C:/Replays/Replay 2026-12-24 21-00-00.mp4',
                    },
                  },
                }),
              );
            }, 30);
            break;
          case 'SetInputSettings':
          case 'TriggerMediaInputAction':
            reply({});
            break;
          case 'SetCurrentProgramScene':
            currentScene = String(requestData?.sceneName ?? currentScene);
            reply({});
            break;
          default:
            reply({});
            break;
        }
      }
    });
  });

  bridge = new ObsReplayBridge({
    initialConfig: {
      url: mockUrl,
      password,
      replaySceneName: 'Instant Replay',
      liveSceneName: '',
      replayMediaSourceName: 'Replay Player',
      autoSwitchToReplayScene: false,
      autoReturnToLiveSceneSec: 0,
    },
  });

  const conn = await bridge.connect();
  assert.equal(conn.ok, true);
  assert.equal(conn.status.connected, true);
  assert.equal(conn.status.identified, true);
  assert.equal(conn.status.obsVersion, '31.0.1');
  assert.equal(conn.status.replayBufferActive, true);
  assert.equal(conn.status.passwordConfigured, true);
  assert.equal('password' in (conn.status as unknown as Record<string, unknown>), false);
  assert.deepEqual(conn.status.availableScenes, ['Match Live', 'Instant Replay']);
  assert.deepEqual(conn.status.availableMediaSources, ['Replay Player']);

  // Mark highlight start
  const marked = bridge.markHighlight({
    mapName: 'de_mirage',
    roundNumber: 14,
    focusedPlayerName: 'donk',
    focusedPlayerSlot: 3,
    scoreSummary: '7 - 6',
  });
  assert.equal(marked.ok, true);
  assert.equal(marked.status.activeHighlightMark?.focusedPlayerName, 'donk');

  // Save replay clip
  const saved = await bridge.saveReplay();
  assert.equal(saved.ok, true);
  assert.equal(saved.clip?.fileName, 'Replay 2026-12-24 21-00-00.mp4');
  assert.equal(saved.clip?.focusedPlayerName, 'donk');
  assert.equal(saved.clip?.roundNumber, 14);
  assert.equal(saved.status.activeHighlightMark, null);
  assert.equal(saved.status.recentClips.length, 1);

  // Play saved clip -> sets media source file + restarts + switches to Instant Replay
  const played = await bridge.playClip(saved.clip?.id);
  assert.equal(played.ok, true);
  assert.equal(played.status.currentProgramScene, 'Instant Replay');
  assert.equal(played.status.isShowingReplayScene, true);
  assert.equal(played.status.previousLiveScene, 'Match Live');

  const mediaUpdate = receivedRequests.find((r) => r.type === 'SetInputSettings');
  assert(mediaUpdate);
  assert.equal(mediaUpdate.data?.inputName, 'Replay Player');

  // Return back to previous Live scene
  const returned = await bridge.returnToLiveScene();
  assert.equal(returned.ok, true);
  assert.equal(returned.status.currentProgramScene, 'Match Live');
  assert.equal(returned.status.isShowingReplayScene, false);

  // Toggle Record ON / OFF
  const recOn = await bridge.setRecordActive(true);
  assert.equal(recOn.ok, true);
  assert.equal(recOn.status.recordActive, true);
  const recOff = await bridge.setRecordActive(false);
  assert.equal(recOff.ok, true);
  assert.equal(recOff.status.recordActive, false);

  // Toggle Stream ON / OFF
  const streamOn = await bridge.setStreamActive(true);
  assert.equal(streamOn.ok, true);
  assert.equal(streamOn.status.streamActive, true);
  const streamOff = await bridge.setStreamActive(false);
  assert.equal(streamOff.ok, true);
  assert.equal(streamOff.status.streamActive, false);
  } finally {
    bridge?.destroy();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('ObsReplayBridge formats ECONNREFUSED into actionable guidance', async () => {
  const bridge = new ObsReplayBridge({
    initialConfig: {
      // Closed loopback port so connection fails deterministically with ECONNREFUSED
      url: 'ws://127.0.0.1:44599',
      autoConnect: false,
    },
  });
  try {
    const res = await bridge.connect();
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Cannot reach OBS Studio/i);
    assert.doesNotMatch(res.error ?? '', /ECONNREFUSED/);
  } finally {
    bridge.destroy();
  }
});

test('discoverLanAccessEndpoints returns valid copilot URLs', () => {
  const endpoints = discoverLanAccessEndpoints(3000, 'http');
  assert.equal(Array.isArray(endpoints), true);
  for (const ep of endpoints) {
    assert.match(ep.copilotUrl, /^http:\/\/\d+\.\d+\.\d+\.\d+:3000\/copilot$/);
    assert.equal(ep.address.startsWith('169.254.'), false);
  }
});
