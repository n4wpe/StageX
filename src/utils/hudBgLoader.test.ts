import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMasterCanvasWindowStyle,
  buildVerticalRailSceneBgStyle,
  computeAdaptiveCanvasBackgroundMetrics,
  computeCanvasLockedBackgroundOffset,
  DEFAULT_VERTICAL_RAIL_SCENE_BG_URL,
  DEFAULT_VERTICAL_RAIL_SCENE_GRADIENT,
  MASTER_HUD_CANVAS_HEIGHT,
  MASTER_HUD_CANVAS_WIDTH,
} from './hudBgLoader';

test('computeCanvasLockedBackgroundOffset returns exact 1920x1080 coordinates at native 1:1 OBS scale', () => {
  const canvasRect = { left: 0, top: 0, width: 1920, height: 1080 };
  const eyebrowRect = { left: 605.5, top: 13, width: 709, height: 23 };
  const offset = computeCanvasLockedBackgroundOffset(eyebrowRect, canvasRect);
  assert.deepEqual(offset, { x: 605.5, y: 13 });
});

test('computeCanvasLockedBackgroundOffset stays invariant under scaled /hud preview and Director Monitor', () => {
  // 50% scaled preview positioned at viewport (120, 48)
  const canvasRect = { left: 120, top: 48, width: 960, height: 540 };
  // Map Info bar at native (41, 20), 349x23 -> scaled by 0.5 => (+20.5, +10), 174.5x11.5
  const mapInfoRect = { left: 140.5, top: 58, width: 174.5, height: 11.5 };
  const offset = computeCanvasLockedBackgroundOffset(mapInfoRect, canvasRect);
  assert.deepEqual(offset, { x: 41, y: 20 });

  // 33.33% Director Monitor preview positioned at (40, 80)
  const smallCanvas = { left: 40, top: 80, width: 640, height: 360 };
  // Focused Player L-shape at native (606, 975), 708x99 -> scaled by 1/3 => (+202, +325)
  const focusedRect = { left: 242, top: 405, width: 236, height: 33 };
  const focusedOffset = computeCanvasLockedBackgroundOffset(focusedRect, smallCanvas);
  assert.deepEqual(focusedOffset, { x: 606, y: 975 });
});

test('computeCanvasLockedBackgroundOffset returns null for hidden / zero-size panels', () => {
  const canvasRect = { left: 0, top: 0, width: 1920, height: 1080 };
  assert.equal(
    computeCanvasLockedBackgroundOffset({ left: 0, top: 0, width: 0, height: 0 }, canvasRect),
    null,
  );
  assert.equal(
    computeCanvasLockedBackgroundOffset(
      { left: 41, top: 20, width: 349, height: 23 },
      { left: 0, top: 0, width: 0, height: 0 },
    ),
    null,
  );
});

test('buildMasterCanvasWindowStyle locks backgroundSize to 1920px 1080px and shifts backgroundPosition by (-x, -y)', () => {
  const style = buildMasterCanvasWindowStyle(
    '/uploads/master-hud-theme.png',
    { x: 905, y: 36 },
    '#282828',
  );
  assert.deepEqual(style, {
    backgroundColor: '#282828',
    backgroundImage: 'url("/uploads/master-hud-theme.png")',
    backgroundSize: `${MASTER_HUD_CANVAS_WIDTH}px ${MASTER_HUD_CANVAS_HEIGHT}px`,
    backgroundPosition: '-905.00px -36.00px',
    backgroundRepeat: 'no-repeat',
  });
});

test('buildMasterCanvasWindowStyle supports SVG data URLs seamlessly', () => {
  const svgUrl = 'data:image/svg+xml;base64,PHN2Zy8+';
  const style = buildMasterCanvasWindowStyle(svgUrl, { x: 41, y: 20 });
  assert.equal(style.backgroundImage, `url("${svgUrl}")`);
  assert.equal(style.backgroundSize, '1920px 1080px');
  assert.equal(style.backgroundPosition, '-41.00px -20.00px');
  assert.equal(style.backgroundRepeat, 'no-repeat');
});

test('buildVerticalRailSceneBgStyle uses default /scenebg.png when empty and custom URL when provided', () => {
  const defaultStyle = buildVerticalRailSceneBgStyle('');
  assert.equal(defaultStyle.borderRadius, '13px');
  assert.equal(defaultStyle.backgroundSize, 'cover');
  assert.equal(
    defaultStyle.backgroundImage,
    `url('${DEFAULT_VERTICAL_RAIL_SCENE_BG_URL}'), ${DEFAULT_VERTICAL_RAIL_SCENE_GRADIENT}`,
  );

  const customStyle = buildVerticalRailSceneBgStyle('/uploads/custom-arena-bg.webp');
  assert.equal(
    customStyle.backgroundImage,
    `url("/uploads/custom-arena-bg.webp"), ${DEFAULT_VERTICAL_RAIL_SCENE_GRADIENT}`,
  );
});

test('computeAdaptiveCanvasBackgroundMetrics maps edge-anchored panels accurately across 4:3, 720p, and 21:9', () => {
  // 4:3 1440x1080 stage with componentScale = 0.75, panel anchored bottom-left at local (20, bottom: 38.1 -> height 452.5)
  const fourByThree = computeAdaptiveCanvasBackgroundMetrics(
    { left: 15, top: 1080 - (38.1 + 452.5) * 0.75, width: 289 * 0.75, height: 452.5 * 0.75 },
    { left: 0, top: 0, width: 1440, height: 1080 },
    0.75,
  );
  assert.deepEqual(fourByThree, {
    offset: { x: 20, y: 949.4 },
    canvasWidth: 1920,
    canvasHeight: 1440,
  });

  // 21:9 2560x1080 stage with componentScale = 1, panel anchored top-right (right: 41, width: 152 -> x = 2367)
  const ultrawide = computeAdaptiveCanvasBackgroundMetrics(
    { left: 2560 - 41 - 152, top: 20, width: 152, height: 75 },
    { left: 0, top: 0, width: 2560, height: 1080 },
    1,
  );
  assert.deepEqual(ultrawide, {
    offset: { x: 2367, y: 20 },
    canvasWidth: 2560,
    canvasHeight: 1080,
  });
});

