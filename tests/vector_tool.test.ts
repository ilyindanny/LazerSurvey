// Инструмент «Вектор» без экрана (tools/vector.ts): ось по направлению (порог 45°), задаёт ли и может ли задавать
// (кольцо — нет), расхождение у проверки, ось точки «по вектору», правка вектора.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { patchVector, vectorAxes, vectorInto, vectorState } from '../src/app/tools/vector.ts';

test('вектор в пустое место задаёт; второй в ту же ось — проверка с расхождением; «по вектору» — задающий', () => {
  const s = new Scene(); const A = s.node([1000, -500, 0]), B = s.node([1000, 700, 0]);
  s.coord(A, 1, 500); const v1 = s.vector(A, B, 1, 1300), v2 = s.vector(A, B, 1, 1305);
  const sc = solve(s).scene;
  assert.equal(sc.p(B)[1], 1800);
  const st1 = vectorState(sc, v1), st2 = vectorState(sc, v2);
  assert.ok(st1.setter && st1.canSet); assert.ok(Math.abs(st1.diff!) < 1e-9);
  assert.ok(!st2.setter && !st2.canSet && st2.held === 'vector'); assert.ok(Math.abs(st2.diff! - 5) < 1e-9, `расхождение ${st2.diff}`);
  assert.equal(vectorInto(sc, B, 1)?.id, v1); assert.equal(vectorInto(sc, B, 0), undefined);
});

test('второй вектор в ту же ось цели: галочки нет, пока первый держит; первый отпустил — можно (088)', () => {
  const s = new Scene(); const A = s.node([1000, -500, 0]), B = s.node([1000, 700, 0]);
  s.coord(A, 1, 500); const v1 = s.vector(A, B, 1, 1300), v2 = s.vector(A, B, 1, 1305);
  let st2 = vectorState(s, v2); assert.ok(!st2.setter && !st2.canSet && st2.held === 'vector', 'держит первый');
  patchVector(s, v2, { setter: true }); assert.ok(vectorState(s, v1).setter && !vectorState(s, v2).setter, 'отметка не перехватывает');
  patchVector(s, v2, { setter: false }); patchVector(s, v1, { setter: false });
  st2 = vectorState(s, v2); assert.ok(st2.canSet && st2.held === null, 'первый отпустил — второй может');
  patchVector(s, v2, { setter: true }); assert.ok(vectorState(s, v2).setter);
  const st1 = vectorState(s, v1); assert.ok(!st1.canSet && st1.held === 'vector', 'теперь держит второй');
  assert.deepEqual(vectorAxes(s, v1), [true, false, true], 'кнопки осей у первого: зелёную держит второй — тусклая (089)');
  const C = s.node([0, 0, 0]); s.coord(C, 0, 10); const v3 = s.vector(A, C, 0, 900);
  const st3 = vectorState(s, v3); assert.ok(!st3.canSet && st3.held === 'number', 'ось держит число');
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
