import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FOCUSED_AVATAR_REF_HEIGHT,
  FOCUSED_AVATAR_REF_WIDTH,
  classifyAvatarShot,
  computeDefaultAvatarFraming,
  computeFocusedAvatarImgStyle,
  extractAvatarBoundsFromRgba,
  normalizePlayerAvatarFraming,
  serializePlayerAvatarFraming,
} from './avatarFraming';

function buildCutoutRgba(
  w: number,
  h: number,
  drawMask: (x: number, y: number) => boolean,
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (drawMask(x, y)) {
        const idx = (y * w + x) * 4;
        data[idx] = 200;
        data[idx + 1] = 200;
        data[idx + 2] = 200;
        data[idx + 3] = 255;
      }
    }
  }
  return data;
}

test('detects transparent head-to-chest cutout and displays it fully anchored to bottom', () => {
  const w = 64;
  const h = 64;
  // Head in y=10..34 (narrow), wide shoulders/chest in y=35..58 (wide)
  const rgba = buildCutoutRgba(w, h, (x, y) => {
    if (y >= 10 && y <= 34) return x >= 22 && x <= 42;
    if (y >= 35 && y <= 58) return x >= 8 && x <= 56;
    return false;
  });
  const bounds = extractAvatarBoundsFromRgba(rgba, w, h, 400, 400);
  assert.equal(bounds.hasTransparency, true);
  const analysis = classifyAvatarShot(bounds);
  assert.equal(analysis.shotType, 'HEAD_TO_CHEST');
  assert.equal(analysis.cropHeightFrac, 1);

  const style = computeFocusedAvatarImgStyle(analysis, 320, 175);
  assert.equal(style.position, 'absolute');
  const renderH = parseFloat(String(style.height));
  const top = parseFloat(String(style.top));
  const subjectBottom = top + bounds.contentBottom * renderH;
  const subjectTop = top + bounds.contentTop * renderH;
  // Subject fits completely inside 0..175 and sits flush at bottom 175
  assert.ok(subjectTop >= -0.5, `subjectTop ${subjectTop} should not be clipped`);
  assert.ok(Math.abs(subjectBottom - 175) < 1, `subjectBottom ${subjectBottom} should align to bottom`);
});

test('detects transparent head-to-waist cutout and crops below chest while keeping full head', () => {
  const w = 64;
  const h = 96;
  // Head in y=6..24 (narrow), wide shoulders/torso/waist in y=25..92 (tall)
  const rgba = buildCutoutRgba(w, h, (x, y) => {
    if (y >= 6 && y <= 24) return x >= 24 && x <= 40;
    if (y >= 25 && y <= 92) return x >= 10 && x <= 54;
    return false;
  });
  const bounds = extractAvatarBoundsFromRgba(rgba, w, h, 600, 900);
  assert.equal(bounds.hasTransparency, true);
  const analysis = classifyAvatarShot(bounds);
  assert.equal(analysis.shotType, 'HEAD_TO_WAIST');
  assert.ok(analysis.cropHeightFrac >= 0.5 && analysis.cropHeightFrac <= 0.68);

  const style = computeFocusedAvatarImgStyle(analysis, 320, 175);
  assert.equal(style.position, 'absolute');
  const renderH = parseFloat(String(style.height));
  const top = parseFloat(String(style.top));
  const subjectTop = top + bounds.contentTop * renderH;
  const subjectBottom = top + bounds.contentBottom * renderH;
  // Head stays visible near top (~4px headroom) while waist extends below 175px (cropped off)
  assert.ok(subjectTop >= 2 && subjectTop <= 8, `subjectTop ${subjectTop} should keep headroom`);
  assert.ok(subjectBottom > 220, `subjectBottom ${subjectBottom} should crop off the waist`);
});

test('falls back cleanly to natural aspect ratio for opaque photos', () => {
  const squareOpaque = classifyAvatarShot({
    naturalWidth: 500,
    naturalHeight: 500,
    contentLeft: 0,
    contentTop: 0,
    contentRight: 1,
    contentBottom: 1,
    hasTransparency: false,
    shoulderYFrac: 0.55,
  });
  assert.equal(squareOpaque.shotType, 'HEAD_TO_CHEST');
  const squareStyle = computeFocusedAvatarImgStyle(squareOpaque, 320, 175);
  assert.equal(squareStyle.objectFit, 'contain');
  assert.equal(squareStyle.objectPosition, 'bottom center');

  const tallOpaque = classifyAvatarShot({
    naturalWidth: 400,
    naturalHeight: 650,
    contentLeft: 0,
    contentTop: 0,
    contentRight: 1,
    contentBottom: 1,
    hasTransparency: false,
    shoulderYFrac: 0.35,
  });
  assert.equal(tallOpaque.shotType, 'HEAD_TO_WAIST');
});

test('normalizes, serializes, and applies custom focus-card avatar framing 1:1 on 320x175 viewport', () => {
  assert.equal(normalizePlayerAvatarFraming('auto'), undefined);
  assert.equal(normalizePlayerAvatarFraming('default'), undefined);
  assert.equal(normalizePlayerAvatarFraming(null), undefined);
  assert.equal(serializePlayerAvatarFraming(undefined), 'auto');

  const raw = { x: -60, y: 31, width: 148, height: 206 };
  const normalized = normalizePlayerAvatarFraming(raw);
  assert.deepEqual(normalized, {
    x: -60,
    y: 31,
    width: 148,
    height: 206,
    refWidth: FOCUSED_AVATAR_REF_WIDTH,
    refHeight: FOCUSED_AVATAR_REF_HEIGHT,
  });

  const serialized = serializePlayerAvatarFraming(normalized);
  assert.deepEqual(normalizePlayerAvatarFraming(serialized), normalized);

  const style = computeFocusedAvatarImgStyle(null, 320, 175, normalized);
  assert.equal(style.position, 'absolute');
  assert.equal(style.left, '-60px');
  assert.equal(style.top, '31px');
  assert.equal(style.width, '148px');
  assert.equal(style.height, '206px');
  assert.equal(style.objectFit, 'fill');

  const def = computeDefaultAvatarFraming(400, 400);
  assert.equal(def.refWidth, 320);
  assert.equal(def.refHeight, 175);
  assert.equal(def.width, 175);
  assert.equal(def.height, 175);
  assert.equal(def.x, 73);
  assert.equal(def.y, 0);
});
