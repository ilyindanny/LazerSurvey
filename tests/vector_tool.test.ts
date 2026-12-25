// Инструмент «Вектор» без экрана (tools/vector.ts): ось по направлению (порог 45°), задаёт ли и может ли задавать
// (кольцо — нет), расхождение у проверки, ось точки «по вектору», правка вектора.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { axisOf, patchVector, vectorInto, vectorState } from '../src/app/tools/vector.ts';

test('ось по направлению на плане: ближе к синему лучу — синяя, к зелёному — зелёная, порог 45°; высота не в счёт', () => {
  assert.equal(axisOf([1000, 200, 0]), 0); assert.equal(axisOf([-300, 1000, 0]), 1);
  assert.equal(axisOf([1000, 1001, 0]), 1); assert.equal(axisOf([1000, -999, 5000]), 0);
});

test('вектор в пустое место задаёт; второй в ту же ось — проверка с расхождением; «по вектору» — задающий', () => {
  const s = new Scene(); const A = s.node([1000, -500, 0]), B = s.node([1000, 700, 0]);
  s.coord(A, 1, 500); const v1 = s.vector(A, B, 1, 1300), v2 = s.vector(A, B, 1, 1305);
  const sc = solve(s).scene;
  assert.equal(sc.p(B)[1], 1800);
  const st1 = vectorState(sc, v1), st2 = vectorState(sc, v2);
  assert.ok(st1.setter && st1.canSet); assert.ok(Math.abs(st1.diff!) < 1e-9);
  assert.ok(!st2.setter && st2.canSet); assert.ok(Math.abs(st2.diff! - 5) < 1e-9, `расхождение ${st2.diff}`);
  assert.equal(vectorInto(sc, B, 1)?.id, v1); assert.equal(vectorInto(sc, B, 0), undefined);
});

test('задавать не может, если замкнёт кольцо; без длины — каким будет с длиной', () => {
  const s = new Scene(); const A = s.node([1000, -500, 0]), B = s.node([1000, 700, 0]);
  s.coord(A, 1, 500); const v1 = s.vector(A, B, 1, 1200), back = s.vector(B, A, 1, 1200);
  const st = vectorState(s, back); assert.ok(!st.setter && !st.canSet, 'обратный вектор — кольцо');
  const free = s.vector(A, B, 0, null); const sf = vectorState(s, free);
  assert.ok(!sf.setter && sf.canSet && sf.diff === null, 'без длины не задаёт, но сможет'); assert.ok(vectorState(s, v1).setter);
});

test('правка вектора: длина больше нуля, ось, «задаёт»; стёртая длина — без длины', () => {
  const s = new Scene(); const A = s.node([0, 0, 0]), B = s.node([0, 900, 0]); const v = s.vector(A, B, 1, 900);
  assert.match(String(patchVector(s, v, { length: 0 })), /больше нуля/);
  patchVector(s, v, { length: 950, axis: 0, setter: false });
  assert.deepEqual(s.meas.find(m => m.id === v), { kind: 'vector', id: v, from: A, to: B, length: 950, axis: 0, setter: false });
  patchVector(s, v, { length: null }); assert.equal((s.meas.find(m => m.id === v) as { length: number | null }).length, null);
  assert.match(String(patchVector(s, 'нет', { length: 1 })), /уже нет/);
});
