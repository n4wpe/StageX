import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLoopbackHostname,
  isPrivateLanHostname,
  resolveCommandApiOrigin,
  resolveCommandEndpointUrl,
} from './cs2CommandClient';

test('isLoopbackHostname identifies localhost and IPv4/IPv6 loopback hosts', () => {
  assert.equal(isLoopbackHostname('localhost'), true);
  assert.equal(isLoopbackHostname('127.0.0.1'), true);
  assert.equal(isLoopbackHostname('127.0.1.1'), true);
  assert.equal(isLoopbackHostname('::1'), true);
  assert.equal(isLoopbackHostname('[::1]'), true);
  assert.equal(isLoopbackHostname('192.168.1.50'), false);
  assert.equal(isLoopbackHostname('stagex.example.com'), false);
});

test('isPrivateLanHostname identifies RFC1918, mDNS, and local hostnames only', () => {
  assert.equal(isPrivateLanHostname('192.168.1.50'), true);
  assert.equal(isPrivateLanHostname('10.0.0.12'), true);
  assert.equal(isPrivateLanHostname('172.16.0.9'), true);
  assert.equal(isPrivateLanHostname('172.31.255.1'), true);
  assert.equal(isPrivateLanHostname('169.254.10.2'), true);
  assert.equal(isPrivateLanHostname('100.64.1.2'), true);
  assert.equal(isPrivateLanHostname('gaming-pc.local'), true);
  assert.equal(isPrivateLanHostname('gaming-pc'), true);

  assert.equal(isPrivateLanHostname('localhost'), false);
  assert.equal(isPrivateLanHostname('127.0.0.1'), false);
  assert.equal(isPrivateLanHostname('172.32.0.1'), false);
  assert.equal(isPrivateLanHostname('8.8.8.8'), false);
  assert.equal(isPrivateLanHostname('app.stagex.gg'), false);
});

test('resolveCommandEndpointUrl rewrites synced localhost override to LAN origin for Mobile Copilot', () => {
  const lanPhoneLocation = {
    origin: 'http://192.168.1.50:3000',
    hostname: '192.168.1.50',
  };

  assert.equal(
    resolveCommandEndpointUrl('http://localhost:3000/command', lanPhoneLocation),
    'http://192.168.1.50:3000/command',
  );
  assert.equal(
    resolveCommandEndpointUrl('http://127.0.0.1:3000', lanPhoneLocation),
    'http://192.168.1.50:3000/command',
  );
  assert.equal(
    resolveCommandApiOrigin('http://localhost:3000/command', lanPhoneLocation),
    'http://192.168.1.50:3000',
  );
  assert.equal(
    resolveCommandEndpointUrl('', lanPhoneLocation),
    'http://192.168.1.50:3000/command',
  );
});

test('resolveCommandEndpointUrl preserves explicit non-loopback overrides and cloud-to-local overrides', () => {
  const lanPhoneLocation = {
    origin: 'http://192.168.1.50:3000',
    hostname: '192.168.1.50',
  };
  const cloudLocation = {
    origin: 'https://stagex.example.com',
    hostname: 'stagex.example.com',
  };
  const desktopLocalhost = {
    origin: 'http://localhost:3000',
    hostname: 'localhost',
  };

  assert.equal(
    resolveCommandEndpointUrl('http://192.168.1.99:3000/command', lanPhoneLocation),
    'http://192.168.1.99:3000/command',
  );
  assert.equal(
    resolveCommandEndpointUrl('http://localhost:3000/command', cloudLocation),
    'http://localhost:3000/command',
  );
  assert.equal(
    resolveCommandEndpointUrl('http://127.0.0.1:3000/command', desktopLocalhost),
    'http://127.0.0.1:3000/command',
  );
});
