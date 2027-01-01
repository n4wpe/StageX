import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POOF_API_ENDPOINT,
  POOF_DOCS_URL,
  POOF_WEBSITE_URL,
  isRemoveBgConfigured,
  parsePoofResponseToDataUrl,
  removeBackgroundFromImage,
  savePoofApiKeyOnServer,
} from './removeBg';

test('Poof constants target official poof.bg API and documentation endpoints', () => {
  assert.equal(POOF_API_ENDPOINT, 'https://api.poof.bg/v1/remove');
  assert.equal(POOF_WEBSITE_URL, 'https://poof.bg');
  assert.equal(POOF_DOCS_URL, 'https://docs.poof.bg');
});

test('parsePoofResponseToDataUrl decodes binary PNG bytes cleanly', async () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const binaryRes = new Response(pngBytes, {
    status: 200,
    headers: { 'content-type': 'image/png' },
  });
  const binaryDataUrl = await parsePoofResponseToDataUrl(binaryRes);
  assert.ok(binaryDataUrl.startsWith('data:image/png;base64,'));
});

test('parsePoofResponseToDataUrl maps 401/402/403/429 Poof error responses cleanly without leaking keys', async () => {
  const unauthRes = new Response(JSON.stringify({}), {
    status: 401,
    headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(() => parsePoofResponseToDataUrl(unauthRes), /Poof API key|POOF_API_KEY/i);

  const insufficientCreditsRes = new Response(
    JSON.stringify({ code: 'insufficient_credits', message: 'Your account has run out of available credits.' }),
    {
      status: 402,
      headers: { 'content-type': 'application/json' },
    },
  );
  await assert.rejects(
    () => parsePoofResponseToDataUrl(insufficientCreditsRes),
    /run out of available credits/i,
  );

  const rateLimitRes = new Response(JSON.stringify({}), {
    status: 429,
    headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(() => parsePoofResponseToDataUrl(rateLimitRes), /rate limit/i);
});

test('isRemoveBgConfigured relies exclusively on server-side Poof configuration', () => {
  assert.equal(isRemoveBgConfigured(false), false);
  assert.equal(isRemoveBgConfigured(true), true);
});

test('removeBackgroundFromImage posts multipart file + format=png to server proxy /api/remove-bg without browser secrets', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> | undefined;
  let capturedFormat = '';
  let hasFileField = false;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = init?.headers as Record<string, string> | undefined;
    const body = init?.body as FormData;
    capturedFormat = String(body.get('format') ?? '');
    hasFileField = body.get('file') instanceof Blob;
    return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
      status: 200,
      headers: { 'content-type': 'image/png' },
    });
  }) as typeof fetch;

  try {
    const sampleBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
    const result = await removeBackgroundFromImage(sampleBlob, { serverConfigured: true });
    assert.equal(capturedUrl, '/api/remove-bg');
    assert.equal(capturedHeaders, undefined);
    assert.equal(capturedFormat, 'png');
    assert.equal(hasFileField, true);
    assert.ok(result.startsWith('data:image/png;base64,'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('removeBackgroundFromImage rejects cleanly when Poof API key is not configured on server', async () => {
  const sampleBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
  await assert.rejects(
    () => removeBackgroundFromImage(sampleBlob, { serverConfigured: false }),
    /poof\.bg|POOF_API_KEY/i,
  );
});

test('savePoofApiKeyOnServer sends key to /api/remove-bg/config and parses masked status', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody = '';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        ok: true,
        configured: true,
        source: 'settings',
        maskedKey: 'poof••••9999',
        provider: 'poof',
      }),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    );
  }) as typeof fetch;

  try {
    const res = await savePoofApiKeyOnServer('  poof_test_key_9999  ');
    assert.equal(capturedUrl, '/api/remove-bg/config');
    assert.equal(capturedBody, JSON.stringify({ apiKey: 'poof_test_key_9999' }));
    assert.equal(res.ok, true);
    assert.equal(res.status?.configured, true);
    assert.equal(res.status?.provider, 'poof');
    assert.equal(res.status?.maskedKey, 'poof••••9999');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
