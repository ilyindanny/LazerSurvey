// Поле ввода и табло калькулятора (решения 027, 029).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Calc, FieldEdit, fmtNum } from '../src/app/field.ts';

test('поле: при фокусе число выделено целиком — набор заменяет его, ⌫ стирает всё; дальше набор дописывается; Esc возвращает', () => {
  const e = new FieldEdit(); e.open('x', '2900');
  assert.ok(e.sel && !e.dirty);
  e.press('3'); assert.equal(e.input, '3'); assert.ok(!e.sel && e.dirty);
  e.press('0'); e.press('0'); e.press('0'); assert.equal(e.value(), 3000);
  e.revert(); assert.equal(e.input, '2900'); assert.ok(e.sel && !e.dirty);
  e.press('back'); assert.equal(e.input, '', '⌫ по выделенному стирает всё поле');
  e.close(); assert.equal(e.key, null);
});

test('поле: выражение считается; пустое поле — без выделения, набор с минуса', () => {
  const e = new FieldEdit(); e.open('x', '');
  assert.ok(!e.sel);
  for (const k of ['1', '0', '0', '0', '+', '2', '0', '0']) e.press(k);
  assert.equal(e.value(), 1200);
  e.open('y', ''); e.press('−'); e.press('5'); assert.equal(e.value(), -5);
  assert.equal(fmtNum(-12.34), '−12.3'); assert.equal(fmtNum(2900), '2900');
});

test('табло: обычный калькулятор, Enter — равно, итог в истории', () => {
  const c = new Calc(); for (const k of ['2', '×', '3']) c.press(k); c.equals();
  assert.equal(c.input, '6'); assert.equal(c.hist[0], '2×3 = 6');
});
