import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHROMA_KEY_PRESETS,
  DEFAULT_CHROMA_KEY_CONFIG,
  applyChromaKeyToImageData,
  evaluateChromaKeyPixel,
  normalizeChromaHex,
  normalizeChromaKeyConfig,
  parseHexColorToRgb,
} from './chromaKey';

test('normalizeChromaHex and parseHexColorToRgb handle 6-digit, 3-digit, and invalid hex inputs cleanly', () => {
  assert.equal(normalizeChromaHex('#00ff00'), '#00FF00');
  assert.equal(normalizeChromaHex('00b140'), '#00B140');
  assert.equal(normalizeChromaHex('#0f0'), '#00FF00');
  assert.equal(normalizeChromaHex('not-a-color'), '#00FF00');

  const [r, g, b] = parseHexColorToRgb('#00FF00');
  assert.equal(r, 0);
  assert.equal(g, 1);
  assert.equal(b, 0);
});

test('normalizeChromaKeyConfig clamps similarity/smoothness to 0..100 and preserves defaults', () => {
  const cfg = normalizeChromaKeyConfig({
    enabled: true,
    keyColor: '#00b140',
    similarity: 140,
    smoothness: -15,
  });
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.keyColor, '#00B140');
  assert.equal(cfg.similarity, 100);
  assert.equal(cfg.smoothness, 0);
  assert.equal(cfg.spillReduction, 65);

  assert.equal(CHROMA_KEY_PRESETS.length, 3);
  assert.equal(DEFAULT_CHROMA_KEY_CONFIG.similarity, 38);
  assert.equal(DEFAULT_CHROMA_KEY_CONFIG.smoothness, 12);
});

test('evaluateChromaKeyPixel keys pure & compressed green-screen pixels to alpha=0 while keeping foreground opaque', () => {
  const cfg = DEFAULT_CHROMA_KEY_CONFIG;

  // Pure green background -> transparent
  const pureGreen = evaluateChromaKeyPixel(0, 1, 0, cfg);
  assert.equal(pureGreen.a, 0);

  // Compressed / shaded green background -> transparent
  const shadedGreen = evaluateChromaKeyPixel(0.08, 0.72, 0.1, cfg);
  assert.equal(shadedGreen.a, 0);

  // Electric Cyan (#00D2FF) and Tactical Amber (#FFB800) broadcast foreground stay 100% opaque
  const cyanFg = evaluateChromaKeyPixel(0, 0.824, 1, cfg);
  assert.equal(cyanFg.a, 1);

  const amberFg = evaluateChromaKeyPixel(1, 0.722, 0, cfg);
  assert.equal(amberFg.a, 1);

  const whiteFg = evaluateChromaKeyPixel(0.95, 0.96, 0.98, cfg);
  assert.equal(whiteFg.a, 1);
});

test('evaluateChromaKeyPixel supports Chroma Blue (#0047BB) preset cleanly', () => {
  const blueCfg = {
    enabled: true,
    keyColor: '#0047BB',
    similarity: 38,
    smoothness: 12,
    spillReduction: 65,
  };

  const [br, bg, bb] = parseHexColorToRgb('#0047BB');
  const blueBg = evaluateChromaKeyPixel(br, bg, bb, blueCfg);
  assert.equal(blueBg.a, 0);

  const amberFg = evaluateChromaKeyPixel(1, 0.72, 0, blueCfg);
  assert.equal(amberFg.a, 1);
});

test('evaluateChromaKeyPixel applies smooth feathering and green spill suppression on anti-aliased border pixels', () => {
  const cfg = {
    enabled: true,
    keyColor: '#00FF00',
    similarity: 35,
    smoothness: 25,
    spillReduction: 80,
  };

  // A semi-green border pixel (white logo anti-aliased against green screen)
  const edgePixel = evaluateChromaKeyPixel(0.45, 0.78, 0.45, cfg);
  assert.ok(edgePixel.a > 0 && edgePixel.a < 1, `Expected feathered alpha, got ${edgePixel.a}`);
  // Green channel should be significantly suppressed toward red/blue average
  assert.ok(edgePixel.g < 0.78, `Expected green spill reduction below 0.78, got ${edgePixel.g}`);

  // When disabled, returns untouched pixel with alpha = 1
  const disabledRes = evaluateChromaKeyPixel(0, 1, 0, { ...cfg, enabled: false });
  assert.deepEqual(disabledRes, { r: 0, g: 1, b: 0, a: 1 });
});

test('applyChromaKeyToImageData matches evaluateChromaKeyPixel across green, edge, foreground, blue, and disabled configs', () => {
  const samplePixels: Array<[number, number, number]> = [
    [0, 255, 0],     // pure green background
    [20, 184, 26],   // shaded green background
    [115, 199, 115], // feathered green-screen border
    [0, 210, 255],   // cyan foreground
    [255, 184, 0],   // amber foreground
    [0, 71, 187],    // chroma blue key
    [242, 245, 250], // near-white foreground
  ];

  const configs = [
    DEFAULT_CHROMA_KEY_CONFIG,
    { enabled: true, keyColor: '#00FF00', similarity: 35, smoothness: 25, spillReduction: 80 },
    { enabled: true, keyColor: '#0047BB', similarity: 38, smoothness: 12, spillReduction: 65 },
  ];

  for (const cfg of configs) {
    const buf = new Uint8ClampedArray(samplePixels.length * 4);
    samplePixels.forEach(([r, g, b], idx) => {
      buf[idx * 4] = r;
      buf[idx * 4 + 1] = g;
      buf[idx * 4 + 2] = b;
      buf[idx * 4 + 3] = 255;
    });

    applyChromaKeyToImageData(buf, cfg);

    samplePixels.forEach(([r, g, b], idx) => {
      const expected = evaluateChromaKeyPixel(r / 255, g / 255, b / 255, cfg);
      const base = idx * 4;
      assert.ok(Math.abs(buf[base] - Math.round(expected.r * 255)) <= 1);
      assert.ok(Math.abs(buf[base + 1] - Math.round(expected.g * 255)) <= 1);
      assert.ok(Math.abs(buf[base + 2] - Math.round(expected.b * 255)) <= 1);
      assert.ok(Math.abs(buf[base + 3] - Math.round(expected.a * 255)) <= 1);
    });
  }

  // Disabled config leaves pixel buffer untouched
  const raw = new Uint8ClampedArray([0, 255, 0, 255, 12, 34, 56, 255]);
  const copy = new Uint8ClampedArray(raw);
  applyChromaKeyToImageData(raw, { ...DEFAULT_CHROMA_KEY_CONFIG, enabled: false });
  assert.deepEqual(raw, copy);
});

