import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Model } from '../src/core/model.ts';

function twoPoints() {
  const m = new Model();
  m.addPoint('A', [0, 0, 0]);
  m.addPoint('B', [0, 1000, 0], ['g']);
  m.setOwn('A', 'g', 100);
  return m;
}

test('019: начал с вектора — задаёт вектор, своё число становится проверкой', () => {
  const m = twoPoints();
  m.addVector({ id: 'V', from: 'A', to: 'B', axis: 'g', length: 1000 });
  m.setOwn('B', 'g', 1105);
  const g = m.solve().get('B')!.g;
  assert.equal(g.value, 1100);
  assert.equal(g.source?.kind, 'vector');
  assert.deepEqual(g.checks.map(c => [c.kind, c.diff]), [['own', 5]]);
});

test('019: начал с собственного числа — оно задаёт, вектор проверка', () => {
  const m = twoPoints();
  m.setOwn('B', 'g', 1105);
  m.addVector({ id: 'V', from: 'A', to: 'B', axis: 'g', length: 1000 });
  const g = m.solve().get('B')!.g;
  assert.equal(g.value, 1105);
  assert.equal(g.source?.kind, 'own');
  assert.deepEqual(g.checks.map(c => [c.kind, c.diff]), [['vector', -5]]);
});

test('галочка «задающий» исключающая: переключение на другой вектор', () => {
  const m = twoPoints();
  m.addPoint('C', [0, 0, 0]);
  m.setOwn('C', 'g', 200);
  m.addVector({ id: 'V1', from: 'A', to: 'B', axis: 'g', length: 1000 });
  m.addVector({ id: 'V2', from: 'C', to: 'B', axis: 'g', length: 900 });
  assert.equal(m.solve().get('B')!.g.value, 1100);
  assert.equal(m.setSetter('V2'), true);
  const g = m.solve().get('B')!.g;
  assert.equal(g.value, 1100);
  assert.equal(g.source?.kind === 'vector' && g.source.vector, 'V2');
  assert.deepEqual(g.checks.map(c => c.vector), ['V1']);
});

test('кольца запрещены по графу: галочки нет там, где она замкнула бы кольцо', () => {
  const m = new Model();
  m.addPoint('A', [0, 0, 0]);
  m.addPoint('B', [0, 500, 0]);
  m.setOwn('A', 'g', 0);
  m.addVector({ id: 'AB', from: 'A', to: 'B', axis: 'g', length: 500 });
  // обратный вектор B→A по той же оси: A.g задана своим числом, поэтому он проверка; а как задающий замкнул бы кольцо
  m.addVector({ id: 'BA', from: 'B', to: 'A', axis: 'g', length: -500 });
  assert.equal(m.canBeSetter('BA'), false);
  assert.equal(m.setSetter('BA'), false);
  const a = m.solve().get('A')!.g;
  assert.equal(a.value, 0);
  assert.equal(a.source?.kind, 'own');
  // два вектора по кругу без собственных чисел: второй не становится задающим
  const k = new Model();
  k.addPoint('P', [0, 0, 0]);
  k.addPoint('Q', [0, 0, 0]);
  k.addVector({ id: 'PQ', from: 'P', to: 'Q', axis: 'g', length: 10 });
  k.addVector({ id: 'QP', from: 'Q', to: 'P', axis: 'g', length: -10 });
  assert.equal(k.canBeSetter('QP'), false);
  assert.equal(k.solve().get('P')!.g.source, null);
});

test('удаление вектора с собственным числом у цели: ось падает на своё число', () => {
  const m = twoPoints();
  m.addVector({ id: 'V', from: 'A', to: 'B', axis: 'g', length: 1000 });
  m.setOwn('B', 'g', 1105);
  m.removeVector('V');
  const g = m.solve().get('B')!.g;
  assert.equal(g.value, 1105);
  assert.equal(g.source?.kind, 'own');
});

test('шапка линии даёт число всем точкам, одно число — один источник', () => {
  const m = new Model();
  for (const i of [0, 1, 2]) m.addPoint(`P${i}`, [500, 0, i * 900]);
  m.addLine('L', 'vertical', ['P0', 'P1', 'P2']);
  m.setHeader('L', 'b', 600);
  const res = m.solve();
  for (const i of [0, 1, 2]) {
    assert.equal(res.get(`P${i}`)!.b.value, 600);
    assert.equal(res.get(`P${i}`)!.b.source?.kind, 'own');
  }
});

test('точка без запросов и без чисел допустима; запрос без числа — неисполненный', () => {
  const m = new Model();
  m.addPoint('X', [1, 2, 3]);
  m.addPoint('Y', [1, 2, 3], ['b']);
  assert.deepEqual(m.unmetRequests(), [{ point: 'Y', axis: 'b' }]);
  const r = m.solve().get('X')!;
  assert.deepEqual([r.b.value, r.g.value, r.h.value], [1, 2, 3]);
  assert.equal(r.b.origin, 'field');
});

test('число есть всегда: единственная точка с числом автора сдвигает остальные поле', () => {
  const m = new Model();
  m.addPoint('A', [0, 0, 0], ['b']);
  m.addPoint('B', [0, 1000, 0]);
  m.setOwn('A', 'b', 30);
  const r = m.solve();
  assert.equal(r.get('A')!.b.value, 30);
  assert.ok(Number.isFinite(r.get('B')!.b.value));
  assert.equal(r.get('B')!.b.origin, 'field');
});
