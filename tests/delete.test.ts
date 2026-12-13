// Удаление стены (целиком и отрезками) и лазера: ничего не тянет за собой (решение 002).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/core/doc.ts';

const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000 };
const P = (x: number, y: number) => ({ x, y });

test('удаление среднего отрезка делит стену на две, крайнего — укорачивает', () => {
  const d = new Doc(opts);
  const w = d.addWall([P(0, 1000), P(0, 0), P(2000, 0), P(2000, 1000)]);
  d.removeWallSegments(w.id, [1]);
  assert.equal(d.walls.length, 2);
  assert.deepEqual(d.walls[0]!.pts, [P(0, 1000), P(0, 0)]);
  assert.deepEqual(d.walls[1]!.pts, [P(2000, 0), P(2000, 1000)]);
  d.removeWallSegments(d.walls[1]!.id, [0]);
  assert.equal(d.walls.length, 1);
});

test('все отрезки удалены — стены нет; точки на ней остаются', () => {
  const d = new Doc(opts);
  const w = d.addWall([P(0, 0), P(2000, 0)]);
  d.setLaser({ x: 0, y: 500, theta: 0 });
  const m = d.addPointMarker(P(1000, 0), 'blue');
  d.removeWallSegments(w.id, [0]);
  assert.equal(d.walls.length, 0);
  assert.ok(d.markers.includes(m));
});

test('удаление лазера оставляет точки и числа автора', () => {
  const d = new Doc(opts);
  d.addWall([P(0, 0), P(2000, 0)]);
  d.setLaser({ x: 0, y: 500, theta: 0 });
  const m = d.addPointMarker(P(1000, 0), 'blue');
  d.setCell({ point: m.pointIds[0]!, axis: 'b' }, 480);
  d.removeLaser();
  assert.equal(d.laser, null);
  assert.equal(Math.abs(d.model.authored(m.pointIds[0]!, 'b')!), 480);
  const back = Doc.fromJSON(d.toJSON(), opts);
  assert.equal(back.laser, null);
  assert.equal(back.markers.length, 1);
});
