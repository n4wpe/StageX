import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CT_VERTICAL_GRADIENT,
  T_VERTICAL_GRADIENT,
  resolveSideVerticalGradient,
} from './hudGradients';

test('Batch #15: CT and T vertical gradients strictly enforce 180deg top-to-bottom hex stops', () => {
  assert.equal(CT_VERTICAL_GRADIENT, 'linear-gradient(180deg, #0461b9 0%, #0086f8 100%)');
  assert.equal(T_VERTICAL_GRADIENT, 'linear-gradient(180deg, #8e6208 0%, #bf8008 100%)');

  assert.equal(resolveSideVerticalGradient('CT'), CT_VERTICAL_GRADIENT);
  assert.equal(resolveSideVerticalGradient('T'), T_VERTICAL_GRADIENT);
});
