import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_HUD_FONTS_CONFIG,
  HUD_FONT_CATEGORIES,
  MAX_FONT_JUSTIFICATION_SCALE,
  MIN_FONT_JUSTIFICATION_SCALE,
  buildHudFontCssVars,
  buildHudFontScaleCss,
  buildUploadedFontFaceCss,
  buildUploadedFontFamilyId,
  computeFontWidthJustificationScale,
  hasCustomHudFontScales,
  hasCustomHudFonts,
  mergeSystemFontLists,
  normalizeHudFontSlotConfig,
  normalizeHudFontsConfig,
  resolveEffectiveSlotScale,
  resolveGlobalHudFontScalePct,
  resolveSlotFontStack,
  sanitizeFontFamilyName,
  sanitizeFontFileUrl,
} from './hudFonts';

test('HUD_FONT_CATEGORIES covers all 4 distinct HUD font families independently', () => {
  assert.deepEqual(
    HUD_FONT_CATEGORIES.map((c) => c.id),
    ['legend', 'calps', 'stratum', 'intel'],
  );
  for (const category of HUD_FONT_CATEGORIES) {
    assert.ok(category.usedIn.length >= 2);
    assert.ok(category.defaultStack.length > 0);
  }
});

test('sanitizeFontFamilyName strips quotes, braces, semicolons, and CSS injection chars', () => {
  assert.equal(sanitizeFontFamilyName("Barlow Condensed'; body{display:none}"), 'Barlow Condensed body display none');
  assert.equal(sanitizeFontFamilyName('  "DejaVu Sans"  '), 'DejaVu Sans');
  assert.equal(sanitizeFontFamilyName("Segoe\nUI\0/*x*/"), 'Segoe UI x');
});

test('sanitizeFontFileUrl permits safe uploads/fonts/http URLs and rejects blob/javascript/data', () => {
  assert.equal(sanitizeFontFileUrl('/uploads/myfont-123.ttf'), '/uploads/myfont-123.ttf');
  assert.equal(sanitizeFontFileUrl('/fonts/legend-regular.otf'), '/fonts/legend-regular.otf');
  assert.equal(sanitizeFontFileUrl('https://cdn.example.com/font.woff2'), 'https://cdn.example.com/font.woff2');
  assert.equal(sanitizeFontFileUrl('blob:http://localhost:3000/abc'), '');
  assert.equal(sanitizeFontFileUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeFontFileUrl("'/uploads/bad.ttf')}"), '');
});

test('normalizeHudFontSlotConfig falls back to default when system/uploaded target is missing', () => {
  assert.deepEqual(normalizeHudFontSlotConfig({ source: 'system', systemFamily: '' }), {
    source: 'default',
    systemFamily: '',
    uploadedUrl: '',
    uploadedFileName: '',
    uploadedBoldUrl: '',
    uploadedBoldFileName: '',
  });
  assert.deepEqual(normalizeHudFontSlotConfig({ source: 'uploaded', uploadedUrl: 'blob:123' }), {
    source: 'default',
    systemFamily: '',
    uploadedUrl: '',
    uploadedFileName: '',
    uploadedBoldUrl: '',
    uploadedBoldFileName: '',
  });
});

test('replacing one font category leaves other categories at their original defaults', () => {
  const cfg = normalizeHudFontsConfig({
    calps: {
      source: 'system',
      systemFamily: 'Arial',
    },
  });

  assert.equal(hasCustomHudFonts(cfg), true);
  assert.equal(hasCustomHudFonts(DEFAULT_HUD_FONTS_CONFIG), false);

  const vars = buildHudFontCssVars(cfg) as Record<string, string>;
  assert.equal(vars['--stagex-hud-font-calps'], "'Arial', ui-sans-serif, system-ui, sans-serif");
  assert.ok(vars['--stagex-hud-font-legend'].includes("'Legend'"));
  assert.ok(vars['--stagex-hud-font-stratum'].includes("'Stratum 2'"));
  assert.ok(vars['--stagex-hud-font-intel-bold'].includes("'Intel Clear Bold'"));
});

test('buildUploadedFontFaceCss generates single-file 100..900 and dual-file 100..500 / 600..900 rules', () => {
  const cfg = normalizeHudFontsConfig({
    legend: {
      source: 'uploaded',
      uploadedUrl: '/uploads/custom-reg.woff2',
      uploadedFileName: 'custom-reg.woff2',
    },
    stratum: {
      source: 'uploaded',
      uploadedUrl: '/uploads/strat-reg.ttf',
      uploadedBoldUrl: '/uploads/strat-bold.otf',
    },
  });

  const css = buildUploadedFontFaceCss(cfg);
  const legendId = buildUploadedFontFamilyId('legend', cfg.legend);
  const stratumId = buildUploadedFontFamilyId('stratum', cfg.stratum);

  assert.ok(css.includes(`font-family: '${legendId}';`));
  assert.ok(css.includes('font-weight: 100 900;'));
  assert.ok(css.includes("url('/uploads/custom-reg.woff2') format('woff2')"));

  assert.ok(css.includes(`font-family: '${stratumId}';`));
  assert.ok(css.includes('font-weight: 100 500;'));
  assert.ok(css.includes("url('/uploads/strat-reg.ttf') format('truetype')"));
  assert.ok(css.includes('font-weight: 600 900;'));
  assert.ok(css.includes("url('/uploads/strat-bold.otf') format('opentype')"));

  assert.ok(resolveSlotFontStack('legend', cfg).includes(legendId));
});

test('mergeSystemFontLists deduplicates case-insensitively and sorts cleanly', () => {
  const merged = mergeSystemFontLists(['roboto', 'Arial', 'DejaVu Sans'], ['ARIAL', 'Liberation Sans']);
  assert.deepEqual(merged, ['Arial', 'DejaVu Sans', 'Liberation Sans', 'roboto']);
});

test('computeFontWidthJustificationScale matches TEAM A width and clamps extremes safely', () => {
  // Wider replacement font (e.g. 400px vs 320px default) shrinks proportionally to 0.8x
  assert.equal(computeFontWidthJustificationScale(320, 400), 0.8);
  // Narrower replacement font (e.g. 250px vs 320px default) scales up to 1.28x
  assert.equal(computeFontWidthJustificationScale(320, 250), 1.28);
  // Extreme narrow/wide fonts clamp cleanly
  assert.equal(computeFontWidthJustificationScale(320, 80), MAX_FONT_JUSTIFICATION_SCALE);
  assert.equal(computeFontWidthJustificationScale(320, 1200), MIN_FONT_JUSTIFICATION_SCALE);
  assert.equal(computeFontWidthJustificationScale(0, 300), 1);
  assert.equal(computeFontWidthJustificationScale(300, 0), 1);
});

test('resolveEffectiveSlotScale respects matchDefaultWidth toggle, live measurement, and sizeAdjustPct', () => {
  const autoSlot = normalizeHudFontSlotConfig({
    source: 'system',
    systemFamily: 'Arial',
    justifiedScale: 0.9,
  });
  assert.equal(resolveEffectiveSlotScale(autoSlot), 0.9);
  assert.equal(resolveEffectiveSlotScale(autoSlot, 0.85), 0.85);

  const fineTuned = normalizeHudFontSlotConfig({
    source: 'system',
    systemFamily: 'Arial',
    justifiedScale: 0.8,
    sizeAdjustPct: 110,
  });
  assert.equal(resolveEffectiveSlotScale(fineTuned), 0.88);

  const manualOnly = normalizeHudFontSlotConfig({
    source: 'system',
    systemFamily: 'Arial',
    matchDefaultWidth: false,
    justifiedScale: 0.8,
    sizeAdjustPct: 110,
  });
  assert.equal(resolveEffectiveSlotScale(manualOnly, 0.75), 1.1);
});

test('buildHudFontScaleCss emits scoped HUD scale variables and skips admin panel', () => {
  assert.equal(buildHudFontScaleCss(DEFAULT_HUD_FONTS_CONFIG), '');

  const cfg = normalizeHudFontsConfig({
    legend: {
      source: 'system',
      systemFamily: 'Impact',
      justifiedScale: 1.25,
    },
    calps: {
      source: 'system',
      systemFamily: 'Montserrat',
      justifiedScale: 0.84,
    },
  });

  const css = buildHudFontScaleCss(cfg);
  assert.ok(css.includes('--stagex-hud-scale-legend: 1.25;'));
  assert.ok(css.includes('--stagex-hud-scale-calps: 0.84;'));
  assert.ok(css.includes('[data-stagex-hud-canvas="true"] .font-legend.text-\\[24px\\]'));
  assert.ok(css.includes('[data-stagex-minimap-canvas="true"] .font-calps.text-\\[22px\\]'));
  assert.ok(css.includes('.text-\\[11\\.5px\\]'));
  assert.ok(!css.includes('stagex-admin-panel'));
});

test('default HUD fonts default to 100% scale and support per-category and global font scale sliders', () => {
  assert.equal(resolveGlobalHudFontScalePct(DEFAULT_HUD_FONTS_CONFIG), 100);
  assert.equal(hasCustomHudFontScales(DEFAULT_HUD_FONTS_CONFIG), false);
  assert.equal(resolveEffectiveSlotScale(DEFAULT_HUD_FONTS_CONFIG.legend), 1);

  const scaledDefaultCfg = normalizeHudFontsConfig({
    globalScalePct: 110,
    legend: { source: 'default', sizeAdjustPct: 120 },
    calps: { source: 'default', sizeAdjustPct: 80 },
    stratum: { source: 'default', sizeAdjustPct: 100 },
  });

  assert.equal(hasCustomHudFonts(scaledDefaultCfg), false);
  assert.equal(hasCustomHudFontScales(scaledDefaultCfg), true);
  assert.equal(scaledDefaultCfg.globalScalePct, 110);
  assert.equal(scaledDefaultCfg.legend.sizeAdjustPct, 120);
  assert.equal(scaledDefaultCfg.calps.sizeAdjustPct, 80);
  assert.equal(scaledDefaultCfg.stratum.sizeAdjustPct, undefined);

  assert.equal(resolveEffectiveSlotScale(scaledDefaultCfg.legend, undefined, 110), 1.32);
  assert.equal(resolveEffectiveSlotScale(scaledDefaultCfg.calps, undefined, 110), 0.88);
  assert.equal(resolveEffectiveSlotScale(scaledDefaultCfg.stratum, undefined, 110), 1.1);

  const css = buildHudFontScaleCss(scaledDefaultCfg);
  assert.ok(css.includes('--stagex-hud-scale-legend: 1.32;'));
  assert.ok(css.includes('--stagex-hud-scale-calps: 0.88;'));
  assert.ok(css.includes('--stagex-hud-scale-stratum: 1.1;'));
  assert.ok(css.includes('--stagex-hud-scale-intel: 1.1;'));
  assert.ok(
    css.includes(
      '[data-stagex-hud-canvas="true"] .text-\\[21px\\]:not(.font-calps):not(.font-stratum):not(.font-intel-clear):not(.font-intel-regular)',
    ),
  );
  assert.ok(!css.includes('stagex-admin-panel'));
});

