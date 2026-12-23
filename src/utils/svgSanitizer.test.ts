import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBlobLikelySvg,
  isSvgDataUrl,
  isSvgFilename,
  isSvgMimeType,
  isSvgUrlPath,
  looksLikeSvgText,
  sanitizeSvgBlob,
  sanitizeSvgBytes,
  sanitizeSvgMarkup,
  svgMarkupToDataUrl,
} from './svgSanitizer';
import { encodeImageBlobToDataUrl, optimizeImageBlob } from './mediaUpload';

test('SVG helpers detect filenames, MIME types, data URLs, and paths accurately', () => {
  assert.equal(isSvgFilename('team-logo.svg'), true);
  assert.equal(isSvgFilename('AVATAR.SVG'), true);
  assert.equal(isSvgFilename('logo.png'), false);

  assert.equal(isSvgMimeType('image/svg+xml'), true);
  assert.equal(isSvgMimeType('image/svg+xml; charset=utf-8'), true);
  assert.equal(isSvgMimeType('image/png'), false);

  assert.equal(isSvgDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), true);
  assert.equal(isSvgDataUrl('data:image/png;base64,AAAA'), false);

  assert.equal(isSvgUrlPath('/uploads/team-123.svg'), true);
  assert.equal(isSvgUrlPath('https://cdn.example.com/icon.svg?v=2'), true);
  assert.equal(isSvgUrlPath('data:image/svg+xml;base64,PHN2Zz4='), true);
  assert.equal(isSvgUrlPath('/uploads/photo.png'), false);
});

test('looksLikeSvgText accepts Figma, Illustrator, and Inkscape SVGs and rejects HTML', () => {
  const figmaSvg = '<svg width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#FFE314"/></svg>';
  const illustratorSvg =
    '\uFEFF<?xml version="1.0" encoding="utf-8"?>\n' +
    '<!-- Generator: Adobe Illustrator 28.0.0 -->\n' +
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n' +
    '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>';
  const htmlDoc = '<!DOCTYPE html><html><head><title>403</title></head><body><svg></svg></body></html>';

  assert.equal(looksLikeSvgText(figmaSvg), true);
  assert.equal(looksLikeSvgText(illustratorSvg), true);
  assert.equal(looksLikeSvgText(htmlDoc), false);
  assert.equal(looksLikeSvgText('not an svg at all'), false);
});

test('sanitizeSvgMarkup preserves safe artwork, internal gradient refs, and injects missing xmlns/viewBox', () => {
  const raw =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<!-- Exported from editor -->' +
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">' +
    '<svg width="200px" height="100px">' +
    '<defs><linearGradient id="brandGrad"><stop offset="0%" stop-color="#FFE314"/><stop offset="100%" stop-color="#030918"/></linearGradient></defs>' +
    '<style>.cls-1 { fill: url(#brandGrad); stroke: #fff; }</style>' +
    '<rect class="cls-1" width="200" height="100"/>' +
    '<use xlink:href="#brandGrad"/>' +
    '</svg>';

  const result = sanitizeSvgMarkup(raw);
  assert.equal(result.valid, true);
  if (!result.valid) return;

  assert.match(result.svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(result.svg, /xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/);
  assert.match(result.svg, /viewBox="0 0 200 100"/);
  assert.match(result.svg, /url\(#brandGrad\)/);
  assert.match(result.svg, /xlink:href="#brandGrad"/);
  assert.equal(result.svg.includes('<!DOCTYPE'), false);
});

test('sanitizeSvgMarkup strips scripts, event handlers, foreignObject, unsafe URIs, and malicious CSS', () => {
  const malicious =
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)" viewBox="0 0 50 50">' +
    '<script>alert("xss")</script>' +
    '<foreignObject width="50" height="50"><body xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(2)"/></body></foreignObject>' +
    '<style>@import url("https://evil.example/a.css"); .a { fill: url(javascript:alert(3)); } .b { fill: url(#okGrad); }</style>' +
    '<a href="javascript:alert(4)" onclick="alert(5)"><rect width="50" height="50" style="background:url(https://evil.example/t.png); fill:#FFE314"/></a>' +
    '<image href="https://evil.example/leak.png" width="10" height="10"/>' +
    '<animate attributeName="href" to="javascript:alert(6)"/>' +
    '<circle cx="25" cy="25" r="20" fill="#FFE314"/>' +
    '</svg>';

  const result = sanitizeSvgMarkup(malicious);
  assert.equal(result.valid, true);
  if (!result.valid) return;

  assert.equal(/<script/i.test(result.svg), false);
  assert.equal(/<foreignObject/i.test(result.svg), false);
  assert.equal(/\bonload\s*=/i.test(result.svg), false);
  assert.equal(/\bonclick\s*=/i.test(result.svg), false);
  assert.equal(/javascript:/i.test(result.svg), false);
  assert.equal(/@import/i.test(result.svg), false);
  assert.equal(/evil\.example/i.test(result.svg), false);
  assert.equal(/<animate/i.test(result.svg), false);
  // Safe vector content and internal fragment ref remain intact
  assert.match(result.svg, /url\(#okGrad\)/);
  assert.match(result.svg, /<circle cx="25" cy="25" r="20" fill="#FFE314"\/>/);
});

test('sanitizeSvgMarkup rejects HTML documents and invalid XML', () => {
  const html = '<!DOCTYPE html><html><body><p>Not SVG</p></body></html>';
  assert.equal(sanitizeSvgMarkup(html).valid, false);
  assert.equal(sanitizeSvgMarkup('').valid, false);
  assert.equal(sanitizeSvgMarkup('<svg><rect').valid, false);
});

test('encodeImageBlobToDataUrl and optimizeImageBlob handle .svg files with empty or text/xml MIME types', async () => {
  const svgSource = '<svg viewBox="0 0 64 64"><polygon points="32,4 60,60 4,60" fill="#FFE314"/></svg>';

  // Simulate Windows/Linux browsers providing empty file.type or text/xml for .svg uploads
  const emptyMimeSvg = new Blob([svgSource], { type: '' });
  const xmlMimeSvg = new Blob([svgSource], { type: 'text/xml' });

  assert.equal(await isBlobLikelySvg(emptyMimeSvg), true);
  assert.equal(await isBlobLikelySvg(xmlMimeSvg), true);

  const optimized = await optimizeImageBlob(emptyMimeSvg);
  assert.equal(optimized.type, 'image/svg+xml');

  const dataUrl = await encodeImageBlobToDataUrl(emptyMimeSvg);
  assert.equal(dataUrl.startsWith('data:image/svg+xml;base64,'), true);

  const decoded = Buffer.from(dataUrl.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8');
  assert.match(decoded, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(decoded, /<polygon points="32,4 60,60 4,60" fill="#FFE314"\/>/);

  const sanitizedBlob = await sanitizeSvgBlob(xmlMimeSvg);
  assert.equal(sanitizedBlob.blob.type, 'image/svg+xml');
  assert.equal(sanitizedBlob.dataUrl, svgMarkupToDataUrl(sanitizedBlob.svg));

  const byteRes = sanitizeSvgBytes(new TextEncoder().encode(svgSource));
  assert.equal(byteRes.valid, true);
});
