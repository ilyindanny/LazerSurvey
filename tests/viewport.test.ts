import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNarrowPhone, viewportContent } from '../src/core/viewport.ts';

test('телефон узнаётся по короткой стороне, iPad и Mac не меняются', () => {
  assert.equal(isNarrowPhone(390, 844, 5, 600), true, 'iPhone');
  assert.equal(isNarrowPhone(844, 390, 5, 600), true, 'iPhone боком');
  assert.equal(isNarrowPhone(820, 1180, 5, 600), false, 'iPad');
  assert.equal(isNarrowPhone(744, 1133, 5, 600), false, 'iPad mini');
  assert.equal(isNarrowPhone(1512, 982, 0, 600), false, 'Mac');
  assert.equal(viewportContent(true, 1180), 'width=1180, viewport-fit=cover');
  assert.match(viewportContent(false, 1180), /width=device-width/);
});
