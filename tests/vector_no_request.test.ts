// Решение 028: вектор не ставит ожиданий (vectorSetsRequest: false); способность ядра при true не тронута.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/core/doc.ts';

const P = (x: number, y: number) => ({ x, y });
const base = { verticalHeights: [100, 1000, 2000], singleHeight: 1000 };
function room(vectorSetsRequest: boolean) {
  const d = new Doc({ ...base, vectorSetsRequest });
  d.addWall([P(0, 1500), P(0, 0), P(2000, 0), P(2000, 1500)]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  return d;
}
const req = (d: Doc, pid: string) => { const a = d.model.points.get(pid)!.axes; return [a.b.request, a.g.request, a.h.request]; };

test('выключено: точка, рождённая вектором, без ожиданий; вектор задаёт ось после ввода длины', () => {
  const d = room(false);
  const src = d.addPointMarker(P(0, 600), 'green');
  const { target, vectors } = d.addVectorFrom(src.id, { at: P(2000, 600) }, 'g', 1);
  assert.deepEqual(req(d, target.pointIds[0]!), [false, false, false]);
  d.setCell({ point: src.pointIds[0]!, axis: 'g' }, 15);
  d.model.setVectorLength(vectors[0]!.id, 1985);
  assert.equal(d.model.authored(target.pointIds[0]!, 'g'), 2000);
});

test('выключено: синий вектор в зелёную точку не добавляет ожидания синей; зелёная пометка автора остаётся', () => {
  const d = room(false);
  const src = d.addPointMarker(P(1000, 1500), 'blue');
  const green = d.addPointMarker(P(1000, 0), 'green');
  const { vectors } = d.addVectorFrom(src.id, { marker: green.id }, 'b', -1);
  assert.deepEqual(req(d, green.pointIds[0]!), [false, true, false]);
  // смена цвета вектора тоже ничего не ставит и не снимает
  d.setGroupAxis(vectors[0]!.id, 'g');
  assert.deepEqual(req(d, green.pointIds[0]!), [false, true, false]);
});

test('включено: прежняя способность — вектор ставит ожидание своей оси', () => {
  const d = room(true);
  const src = d.addPointMarker(P(0, 600), 'green');
  const { target } = d.addVectorFrom(src.id, { at: P(2000, 600) }, 'g', 1);
  assert.deepEqual(req(d, target.pointIds[0]!), [false, true, false]);
});
