// Вид сверху: вертикаль по панели высот; кисть по стоящей точке добавляет запросы, повтор ничего не меняет.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/core/doc.ts';

const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000, wallHeight: 2900 };
const P = (x: number, y: number) => ({ x, y });
function room() {
  const d = new Doc(opts);
  d.addWall([P(0, 1500), P(0, 0), P(2000, 0), P(2000, 1500)]);
  d.setLaser({ x: 100, y: 100, theta: 0 });
  return d;
}

test('пустая панель — вертикали нет', () => {
  assert.equal(room().addPanelVertical(P(1000, 0), 'blue'), null);
});

test('панель 130, 900, 1500 (с пропусками) — три точки снизу вверх, каждая на своей горизонтали', () => {
  const d = room();
  d.setSlot(0, 900); d.setSlot(2, 130); d.setSlot(4, 1500);
  const m = d.addPanelVertical(P(1000, 0), 'blue')!;
  assert.equal(m.pointIds.length, 3);
  assert.ok(m.lineId);
  const hs = m.pointIds.map(id => d.model.points.get(id)!.sketch[2]);
  assert.deepEqual(hs, [130, 900, 1500]);
  for (const id of m.pointIds) {
    assert.ok(d.model.points.get(id)!.hline, 'точка стоит на горизонтали панели');
    assert.equal(d.model.points.get(id)!.axes.b.request, true);
  }
});

test('одна заполненная высота — одна точка на ней', () => {
  const d = room();
  d.setSlot(1, 900);
  const m = d.addPanelVertical(P(1000, 0), 'green')!;
  assert.equal(m.pointIds.length, 1);
  assert.equal(m.lineId, null);
  assert.equal(d.model.points.get(m.pointIds[0]!)!.sketch[2], 900);
});

test('синяя в угол, потом зелёная туда же — обе оси; повтор ничего не меняет', () => {
  const d = room();
  const m = d.addPointMarker(P(0, 0), 'blue');
  assert.equal(d.addRequests(m.id, ['g']), true);
  const ax = d.model.points.get(m.pointIds[0]!)!.axes;
  assert.equal(ax.b.request && ax.g.request, true);
  assert.equal(d.addRequests(m.id, ['g']), false);
  assert.equal(d.addRequests(m.id, ['b', 'g']), false);
});
