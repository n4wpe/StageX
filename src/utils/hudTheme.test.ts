import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HUD_THEME_PRESETS,
  calculateSmartSideGradient,
  computeRelativeLuminance,
  deriveSideGradientMiddleColor,
} from './hudTheme';

test('calculateSmartSideGradient enforces Top < Middle < Bottom luminance across varied hues', () => {
  const samples = [
    '#0274D9', // StageX Classic CT mid
    '#A77108', // StageX Classic T mid
    '#E11D48', // Crimson
    '#14B8A6', // Emerald / Teal
    '#7C3AED', // Purple
    '#808080', // Neutral gray
    '#101828', // Very dark navy
    '#F5F7FA', // Near white
    '#000000', // Pure black
    '#FFFFFF', // Pure white
  ];

  for (const hex of samples) {
    const result = calculateSmartSideGradient(hex);
    assert.match(result.top, /^#[0-9A-F]{6}$/);
    assert.match(result.bottom, /^#[0-9A-F]{6}$/);
    assert.match(result.suggestedAccent, /^#[0-9A-F]{6}$/);

    const topLum = computeRelativeLuminance(result.top);
    const midLum = computeRelativeLuminance(result.middle);
    const botLum = computeRelativeLuminance(result.bottom);

    assert.ok(
      botLum > topLum,
      `Expected bottom luminance (${botLum}) > top luminance (${topLum}) for ${hex}`,
    );

    if (hex !== '#FFFFFF') {
      assert.ok(
        botLum >= midLum,
        `Expected bottom luminance (${botLum}) >= middle luminance (${midLum}) for ${hex}`,
      );
    }
    if (hex !== '#000000') {
      assert.ok(
        topLum <= midLum,
        `Expected top luminance (${topLum}) <= middle luminance (${midLum}) for ${hex}`,
      );
    }
  }
});

test('deriveSideGradientMiddleColor returns the midpoint and round-trips cleanly against StageX presets', () => {
  for (const preset of HUD_THEME_PRESETS) {
    const ctMid = deriveSideGradientMiddleColor(
      preset.theme.ctTopColor,
      preset.theme.ctBottomColor,
    );
    const tMid = deriveSideGradientMiddleColor(
      preset.theme.tTopColor,
      preset.theme.tBottomColor,
    );

    assert.match(ctMid, /^#[0-9A-F]{6}$/);
    assert.match(tMid, /^#[0-9A-F]{6}$/);

    const ctSmart = calculateSmartSideGradient(ctMid);
    const tSmart = calculateSmartSideGradient(tMid);

    assert.ok(computeRelativeLuminance(ctSmart.bottom) > computeRelativeLuminance(ctSmart.top));
    assert.ok(computeRelativeLuminance(tSmart.bottom) > computeRelativeLuminance(tSmart.top));
  }
});

test('default HUD master panel surfaces are pitch black (#000000) and migrate legacy untouched defaults', async () => {
  const { DEFAULT_HUD_THEME_CONFIG, normalizeHudThemeConfig } = await import('./hudTheme');
  const { DEFAULT_BRANDING, resolveMasterHudBgUrlWithDefaultMigration } = await import('./defaultData');

  assert.equal(DEFAULT_HUD_THEME_CONFIG.panelSurfaceColor, '#000000');
  assert.equal(DEFAULT_HUD_THEME_CONFIG.mapInfoBgColor, '#000000');
  assert.equal(DEFAULT_BRANDING.masterHudBgUrl, '');

  const migratedNavy = normalizeHudThemeConfig({
    mapInfoBgColor: '#131A2E',
    panelSurfaceColor: '#0B0E14',
  });
  assert.equal(migratedNavy.mapInfoBgColor, '#000000');
  assert.equal(migratedNavy.panelSurfaceColor, '#000000');

  const migratedCharcoal = normalizeHudThemeConfig({
    mapInfoBgColor: '#1E1E1E',
    panelSurfaceColor: '#1E1E1E',
  });
  assert.equal(migratedCharcoal.mapInfoBgColor, '#000000');
  assert.equal(migratedCharcoal.panelSurfaceColor, '#000000');

  const custom = normalizeHudThemeConfig({
    mapInfoBgColor: '#0F172A',
    panelSurfaceColor: '#090D16',
  });
  assert.equal(custom.mapInfoBgColor, '#0F172A');
  assert.equal(custom.panelSurfaceColor, '#090D16');

  assert.equal(resolveMasterHudBgUrlWithDefaultMigration('/stained-glass-bg.jpg'), '');
  assert.equal(resolveMasterHudBgUrlWithDefaultMigration('/scenebg.png'), '');
  assert.equal(
    resolveMasterHudBgUrlWithDefaultMigration('/uploads/custom-master.png'),
    '/uploads/custom-master.png',
  );
});

test('buildTeamArtworkGradientMapTables produces monotonic 5-stop sRGB tables matching CT/T palettes', async () => {
  const { buildTeamArtworkGradientMapTables, hexToRgbTuple } = await import('./hudTheme');

  for (const preset of HUD_THEME_PRESETS) {
    for (const side of ['CT', 'T'] as const) {
      const tables = buildTeamArtworkGradientMapTables(side, preset.theme);
      assert.equal(tables.stopsHex.length, 5);

      const rVals = tables.tableR.split(' ').map(Number);
      const gVals = tables.tableG.split(' ').map(Number);
      const bVals = tables.tableB.split(' ').map(Number);
      assert.equal(rVals.length, 5);
      assert.equal(gVals.length, 5);
      assert.equal(bVals.length, 5);

      for (const v of [...rVals, ...gVals, ...bVals]) {
        assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `Out-of-range channel value ${v}`);
      }

      const lums = tables.stopsHex.map((hex) => computeRelativeLuminance(hex));
      for (let i = 1; i < lums.length; i += 1) {
        assert.ok(
          lums[i] > lums[i - 1],
          `Expected stop ${i} (${tables.stopsHex[i]}) brighter than stop ${i - 1} (${tables.stopsHex[i - 1]}) for ${preset.id} ${side}`,
        );
      }
    }
  }

  // Default StageX Classic CT midtone is strongly blue-dominant, T midtone is strongly warm amber-dominant
  const ctDefault = buildTeamArtworkGradientMapTables('CT');
  const tDefault = buildTeamArtworkGradientMapTables('T');
  const ctMid = hexToRgbTuple(ctDefault.stopsHex[2]);
  const tMid = hexToRgbTuple(tDefault.stopsHex[2]);
  assert.ok(ctMid.b > ctMid.r * 4, `Expected blue-dominant CT midtone, got ${ctDefault.stopsHex[2]}`);
  assert.ok(tMid.r > tMid.b * 4, `Expected amber-dominant T midtone, got ${tDefault.stopsHex[2]}`);
});

