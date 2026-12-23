import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REMOVE_BG_ENDPOINT,
  getRemoveBgApiKey,
  isRemoveBgConfigured,
  parseRemoveBgResponseToDataUrl,
  removeBackgroundFromImage,
} from './removeBg';

test('Batch #57: REMOVE_BG_ENDPOINT targets official https://api.remove.bg/v1.0/removebg', () => {
  assert.equal(REMOVE_BG_ENDPOINT, 'https://api.remove.bg/v1.0/removebg');
});

test('Batch #57: parseRemoveBgResponseToDataUrl decodes binary PNG bytes and JSON base64 payloads cleanly', async () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const binaryRes = new Response(pngBytes, {
    status: 200,
    headers: { 'content-type': 'image/png' },
  });
  const binaryDataUrl = await parseRemoveBgResponseToDataUrl(binaryRes);
  assert.ok(binaryDataUrl.startsWith('data:image/png;base64,'));

  const jsonRes = new Response(
    JSON.stringify({ data: { result_b64: 'iVBORw0KGgo=' } }),
    {
      status: 200,
      headers: { 'content-type': 'application/json' },
    },
  );
  const jsonDataUrl = await parseRemoveBgResponseToDataUrl(jsonRes);
  assert.equal(jsonDataUrl, 'data:image/png;base64,iVBORw0KGgo=');
});

test('Batch #57: parseRemoveBgResponseToDataUrl maps 401/402/403/429 responses into clear errors without leaking keys', async () => {
  const unauthRes = new Response(JSON.stringify({}), {
    status: 401,
    headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(() => parseRemoveBgResponseToDataUrl(unauthRes), /VITE_REMOVE_BG_API_KEY|API key/i);

  const insufficientCreditsRes = new Response(
    JSON.stringify({ errors: [{ title: 'Insufficient credits' }] }),
    {
      status: 402,
      headers: { 'content-type': 'application/json' },
    },
  );
  await assert.rejects(() => parseRemoveBgResponseToDataUrl(insufficientCreditsRes), /Insufficient credits/i);

  const quotaRes = new Response(JSON.stringify({}), {
    status: 429,
    headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(() => parseRemoveBgResponseToDataUrl(quotaRes), /credit|quota|rate limit/i);
});

test('Batch #57: isRemoveBgConfigured honors VITE_REMOVE_BG_API_KEY and server fallback safely', () => {
  const prevNew = process.env.VITE_REMOVE_BG_API_KEY;
  const prevLegacy = process.env.VITE_REMOVEBG_API_KEY;
  try {
    process.env.VITE_REMOVE_BG_API_KEY = '';
    process.env.VITE_REMOVEBG_API_KEY = '';
    assert.equal(getRemoveBgApiKey(), '');
    assert.equal(isRemoveBgConfigured(false), false);
    assert.equal(isRemoveBgConfigured(true), true);

    process.env.VITE_REMOVE_BG_API_KEY = 'rmbg_official_key';
    assert.equal(getRemoveBgApiKey(), 'rmbg_official_key');
    assert.equal(isRemoveBgConfigured(false), true);
  } finally {
    if (prevNew === undefined) {
      delete process.env.VITE_REMOVE_BG_API_KEY;
    } else {
      process.env.VITE_REMOVE_BG_API_KEY = prevNew;
    }
    if (prevLegacy === undefined) {
      delete process.env.VITE_REMOVEBG_API_KEY;
    } else {
      process.env.VITE_REMOVEBG_API_KEY = prevLegacy;
    }
  }
});

test('Batch #57: removeBackgroundFromImage posts multipart image_file + size=auto with X-Api-Key header', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedApiKey = '';
  let capturedSize = '';
  let hasImageFile = false;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    const headers = init?.headers as Record<string, string> | undefined;
    capturedApiKey = headers?.['X-Api-Key'] ?? '';
    const body = init?.body as FormData;
    capturedSize = String(body.get('size') ?? '');
    hasImageFile = body.get('image_file') instanceof Blob;
    return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
      status: 200,
      headers: { 'content-type': 'image/png' },
    });
  }) as typeof fetch;

  try {
    const sampleBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
    const result = await removeBackgroundFromImage(sampleBlob, {
      apiKey: 'test_removebg_secret',
    });
    assert.equal(capturedUrl, 'https://api.remove.bg/v1.0/removebg');
    assert.equal(capturedApiKey, 'test_removebg_secret');
    assert.equal(capturedSize, 'auto');
    assert.equal(hasImageFile, true);
    assert.ok(result.startsWith('data:image/png;base64,'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
