import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKED_EXTERNAL_IMAGE_WARNING,
  isExternalHttpImageUrl,
  validateAndSniffImageBuffer,
} from './imageProxyValidation';

test('isExternalHttpImageUrl accepts http/https external URLs and rejects local/data/blob URLs', () => {
  assert.equal(isExternalHttpImageUrl('https://liquipedia.net/commons/images/team.png'), true);
  assert.equal(isExternalHttpImageUrl('  http://example.com/logo.webp  '), true);
  assert.equal(isExternalHttpImageUrl('/uploads/logo.png'), false);
  assert.equal(isExternalHttpImageUrl('data:image/png;base64,AAA'), false);
  assert.equal(isExternalHttpImageUrl('blob:http://localhost:3000/123'), false);
  assert.equal(isExternalHttpImageUrl(''), false);
  assert.equal(isExternalHttpImageUrl(undefined), false);
});

test('validateAndSniffImageBuffer detects valid PNG, JPEG, GIF, WebP, and SVG buffers', () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const pngRes = validateAndSniffImageBuffer(pngBytes, 'image/png');
  assert.equal(pngRes.valid, true);
  if (pngRes.valid) {
    assert.equal(pngRes.ext, '.png');
    assert.equal(pngRes.mimeType, 'image/png');
  }

  const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const jpgRes = validateAndSniffImageBuffer(jpgBytes, 'image/jpeg');
  assert.equal(jpgRes.valid, true);
  if (jpgRes.valid) {
    assert.equal(jpgRes.ext, '.jpg');
  }

  const webpBytes = new TextEncoder().encode('RIFF\x24\x00\x00\x00WEBP');
  const webpRes = validateAndSniffImageBuffer(webpBytes, 'image/webp');
  assert.equal(webpRes.valid, true);
  if (webpRes.valid) {
    assert.equal(webpRes.ext, '.webp');
  }

  const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></svg>');
  const svgRes = validateAndSniffImageBuffer(svgBytes, 'image/svg+xml');
  assert.equal(svgRes.valid, true);
  if (svgRes.valid) {
    assert.equal(svgRes.ext, '.svg');
  }

  const illustratorSvgBytes = new TextEncoder().encode(
    '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe Illustrator -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>',
  );
  const illustratorRes = validateAndSniffImageBuffer(illustratorSvgBytes, 'image/svg+xml');
  assert.equal(illustratorRes.valid, true);
  if (illustratorRes.valid) {
    assert.equal(illustratorRes.ext, '.svg');
    assert.equal(illustratorRes.mimeType, 'image/svg+xml');
  }
});

test('validateAndSniffImageBuffer rejects anti-hotlink HTML pages and invalid bodies', () => {
  const htmlHotlinkBlock = new TextEncoder().encode(
    '<!DOCTYPE html><html><head><title>403 Forbidden</title></head><body>Hotlinking not allowed</body></html>',
  );
  const blockedRes = validateAndSniffImageBuffer(htmlHotlinkBlock, 'text/html; charset=utf-8');
  assert.equal(blockedRes.valid, false);

  // Spoofed image/png content-type serving HTML block page
  const spoofedPng = validateAndSniffImageBuffer(htmlHotlinkBlock, 'image/png');
  assert.equal(spoofedPng.valid, false);

  const emptyRes = validateAndSniffImageBuffer(new Uint8Array(0), 'image/png');
  assert.equal(emptyRes.valid, false);

  assert.equal(
    BLOCKED_EXTERNAL_IMAGE_WARNING,
    'External host blocked direct download—please upload or paste the image file directly',
  );
});
