import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/core/doc.ts';

const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000 };

function room() {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 0 }, { x: 2000, y: 0 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  return d;
}

test('точку без лазера ставить нельзя', () => {
  const d = new Doc(opts);
  assert.throws(() => d.addPointMarker({ x: 0, y: 0 }, 'blue'));
});

test('кисть задаёт запросы, эскиз точки — в системе лазера', () => {
  const d = room();
  const m = d.addPointMarker({ x: 500, y: 40 }, 'both');
  const p = d.model.points.get(m.pointIds[0]!)!;
  assert.deepEqual(p.sketch, [40, 500, 1000]);
  assert.equal(p.axes.b.request && p.axes.g.request && !p.axes.h.request, true);
});

test('двойной клик делает вертикаль: три точки снизу вверх с теми же запросами', () => {
  const d = room();
  const m = d.addPointMarker({ x: 500, y: 0 }, 'blue');
  assert.equal(d.makeVertical(m.id), true);
  assert.equal(d.makeVertical(m.id), false);
  const hs = m.pointIds.map(id => d.model.points.get(id)!.sketch[2]);
  assert.deepEqual(hs, [100, 1000, 2000]);
  for (const id of m.pointIds) assert.equal(d.model.points.get(id)!.axes.b.request, true);
  assert.ok(m.lineId);
});

test('Enter идёт к следующему пустому запросу, затем на следующую вертикаль, по кругу', () => {
  const d = room();
  const m1 = d.addPointMarker({ x: 300, y: 0 }, 'blue');
  d.makeVertical(m1.id);
  const m2 = d.addPointMarker({ x: 900, y: 0 }, 'blue');
  let c = d.nextEmpty(null)!;
  assert.deepEqual(c, { point: m1.pointIds[0], axis: 'b' });
  const seen: string[] = [];
  for (let i = 0; i < 4; i++) {
    seen.push(c.point);
    d.setCell(c, 30 + i);
    const n = d.nextEmpty(c);
    if (!n) break;
    c = n;
  }
  assert.deepEqual(seen, [...m1.pointIds, m2.pointIds[0]]);
  assert.equal(d.nextEmpty(c), null);
});

test('шапка вертикали закрывает запросы всех её точек разом', () => {
  const d = room();
  const m = d.addPointMarker({ x: 300, y: 0 }, 'blue');
  d.makeVertical(m.id);
  d.setHeader(m.id, 'b', 600);
  assert.equal(d.nextEmpty(null), null);
  assert.equal(d.model.solve().get(m.pointIds[2]!)!.b.value, 600);
});

test('лазер двигается — эскиз точек пересчитывается, высота остаётся', () => {
  const d = room();
  const m = d.addPointMarker({ x: 500, y: 40 }, 'blue');
  d.setLaser({ x: 100, y: 0, theta: 0 });
  assert.deepEqual(d.model.points.get(m.pointIds[0]!)!.sketch, [40, 400, 1000]);
});

test('сохранение и загрузка возвращают то же состояние', () => {
  const d = room();
  const m = d.addPointMarker({ x: 500, y: 40 }, 'blue');
  d.makeVertical(m.id);
  d.setCell({ point: m.pointIds[0]!, axis: 'b' }, 42);
  const e = Doc.fromJSON(d.toJSON(), opts);
  assert.equal(e.toJSON(), d.toJSON());
  assert.equal(e.model.solve().get(m.pointIds[0]!)!.b.value, 42);
});

test('удаление значка убирает его точки и ничего больше', () => {
  const d = room();
  const a = d.addPointMarker({ x: 300, y: 0 }, 'blue');
  const b = d.addPointMarker({ x: 900, y: 0 }, 'blue');
  d.removeMarker(a.id);
  assert.equal(d.markers.length, 1);
  assert.equal(d.model.points.size, 1);
  assert.ok(d.model.points.has(b.pointIds[0]!));
});
