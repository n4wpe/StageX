import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGsiCfgContent,
  buildGsiEndpointUrl,
  normalizeGsiLoopbackOrigin,
  resolveDynamicGsiOrigin,
} from './gsiConfig';

test('normalizeGsiLoopbackOrigin converts localhost to 127.0.0.1 and preserves Railway/Render HTTPS origins', () => {
  assert.equal(normalizeGsiLoopbackOrigin('http://localhost:3000'), 'http://127.0.0.1:3000');
  assert.equal(
    normalizeGsiLoopbackOrigin('https://stagex-hud.up.railway.app/'),
    'https://stagex-hud.up.railway.app',
  );
  assert.equal(
    normalizeGsiLoopbackOrigin('https://stagex-hud.onrender.com///'),
    'https://stagex-hud.onrender.com',
  );
});

test('buildGsiCfgContent injects production Railway/Render origin + /gsi cleanly', () => {
  const railwayCfg = buildGsiCfgContent('CS2', 'https://stagex-hud.up.railway.app');
  assert.match(railwayCfg, /"uri" "https:\/\/stagex-hud\.up\.railway\.app\/gsi"/);
  assert.match(railwayCfg, /"StageX CS2 Broadcast Integration"/);
  assert.match(railwayCfg, /"timeout" "5\.0"/);
  assert.match(railwayCfg, /"heartbeat" "5\.0"/);

  const renderCfg = buildGsiCfgContent('CSGO_LEGACY', 'https://stagex-hud.onrender.com/');
  assert.match(renderCfg, /"uri" "https:\/\/stagex-hud\.onrender\.com\/gsi"/);
  assert.match(renderCfg, /"StageX CS:GO Legacy Broadcast Integration"/);
});

test('resolveDynamicGsiOrigin and buildGsiEndpointUrl fall back cleanly when window is absent', () => {
  assert.equal(resolveDynamicGsiOrigin(), 'http://127.0.0.1:3000');
  assert.equal(buildGsiEndpointUrl(), 'http://127.0.0.1:3000/gsi');
  assert.equal(
    buildGsiEndpointUrl('https://my-broadcast.up.railway.app'),
    'https://my-broadcast.up.railway.app/gsi',
  );
});
