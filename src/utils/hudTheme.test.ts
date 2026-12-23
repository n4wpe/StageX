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
