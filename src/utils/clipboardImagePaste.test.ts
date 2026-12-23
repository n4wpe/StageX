import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveScopedPasteZone } from './clipboardImagePaste';

test('resolveScopedPasteZone never hijacks text Ctrl+V in inputs or when clipboard has no image', () => {
  assert.equal(
    resolveScopedPasteZone({
      hoveredZoneId: 'zone-a',
      focusedZoneId: 'zone-a',
      activeElementTag: 'INPUT',
      activeElementIsContentEditable: false,
      activeElementZoneId: 'zone-a',
      hasImageInClipboard: false,
    }),
    null,
  );

  assert.equal(
    resolveScopedPasteZone({
      hoveredZoneId: 'zone-a',
      focusedZoneId: null,
      activeElementTag: 'INPUT',
      activeElementIsContentEditable: false,
      activeElementZoneId: null, // focused in an unrelated input
      hasImageInClipboard: true,
    }),
    null,
  );

  assert.equal(
    resolveScopedPasteZone({
      hoveredZoneId: 'zone-a',
      focusedZoneId: null,
      activeElementTag: 'TEXTAREA',
      activeElementIsContentEditable: false,
      activeElementZoneId: null,
      hasImageInClipboard: true,
    }),
    null,
  );
});

test('resolveScopedPasteZone routes image paste strictly to the single hovered or focused dropzone', () => {
  // Hovering zone-b while nothing focused
  assert.equal(
    resolveScopedPasteZone({
      hoveredZoneId: 'zone-b',
      focusedZoneId: null,
      activeElementTag: 'BODY',
      activeElementIsContentEditable: false,
      activeElementZoneId: null,
      hasImageInClipboard: true,
    }),
    'zone-b',
  );

  // Focusing zone-a without hover
  assert.equal(
    resolveScopedPasteZone({
      hoveredZoneId: null,
      focusedZoneId: 'zone-a',
      activeElementTag: 'DIV',
      activeElementIsContentEditable: false,
      activeElementZoneId: 'zone-a',
      hasImageInClipboard: true,
    }),
    'zone-a',
  );

  // Focused inside zone-a's own URL input while pasting an image -> targets zone-a only
  assert.equal(
    resolveScopedPasteZone({
      hoveredZoneId: 'zone-b',
      focusedZoneId: 'zone-a',
      activeElementTag: 'INPUT',
      activeElementIsContentEditable: false,
      activeElementZoneId: 'zone-a',
      hasImageInClipboard: true,
    }),
    'zone-a',
  );

  // Neither hovered nor focused -> no uploader fires
  assert.equal(
    resolveScopedPasteZone({
      hoveredZoneId: null,
      focusedZoneId: null,
      activeElementTag: 'BODY',
      activeElementIsContentEditable: false,
      activeElementZoneId: null,
      hasImageInClipboard: true,
    }),
    null,
  );
});
