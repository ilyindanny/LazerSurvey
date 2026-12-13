import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcEval, calcPress } from '../src/shell/calc.ts';

test('ввод цифр, точки и стирание', () => {
  let s = '';
  for (const k of ['1', '2', '.', '5', '.', '3']) s = calcPress(s, k);
  assert.equal(s, '12.53');
  assert.equal(calcPress(s, 'back'), '12.5');
  assert.equal(calcPress('', '.'), '0.');
  assert.equal(calcPress('7', 'clear'), '');
});

test('операции: замена оператора, минус в начале', () => {
  assert.equal(calcPress('5', '+'), '5+');
  assert.equal(calcPress('5+', '×'), '5×');
  assert.equal(calcPress('', '+'), '');
  assert.equal(calcPress('', '−'), '−');
});

test('вычисление с приоритетом и округлением до 0.01', () => {
  assert.equal(calcEval('600'), 600);
  assert.equal(calcEval('1800+25'), 1825);
  assert.equal(calcEval('2+3×4'), 14);
  assert.equal(calcEval('100÷3'), 33.33);
  assert.equal(calcEval('−5+2'), -3);
  assert.equal(calcEval(''), null);
  assert.equal(calcEval('5+'), null);
  assert.equal(calcEval('1÷0'), null);
});
