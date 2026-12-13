// Знак по эскизу (решение 013) и кисть «Высота»: низ — пол, двойное касание — верх стены.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/core/doc.ts';

const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000, wallHeight: 2900 };
const P = (x: number, y: number) => ({ x, y });

function room() {
  const d = new Doc(opts);
  d.addWall([P(-1000, 1500), P(-1000, 0), P(1000, 0), P(1000, 1500)]);
  d.setLaser({ x: 0, y: 700, theta: 0 }); // лазер посреди комнаты
  return d;
}

test('величина получает знак по стороне от лазера на эскизе', () => {
  const d = room();
  const left = d.addPointMarker(P(-1000, 700), 'green');   // слева от лазера: g < 0
  const right = d.addPointMarker(P(1000, 700), 'green');   // справа: g > 0
  const front = d.addPointMarker(P(0, 0), 'blue');         // впереди: b < 0
  d.setCell({ point: left.pointIds[0]!, axis: 'g' }, 990);
  d.setCell({ point: right.pointIds[0]!, axis: 'g' }, 1010);
  d.setCell({ point: front.pointIds[0]!, axis: 'b' }, -705); // минус с клавиатуры не важен: берётся величина
  assert.equal(d.model.authored(left.pointIds[0]!, 'g'), -990);
  assert.equal(d.model.authored(right.pointIds[0]!, 'g'), 1010);
  assert.equal(d.model.authored(front.pointIds[0]!, 'b'), -705);
});

test('шапка вертикали тоже получает знак по эскизу', () => {
  const d = room();
  const m = d.addPointMarker(P(-1000, 700), 'green');
  d.makeVertical(m.id);
  d.setHeader(m.id, 'g', 995);
  for (const pid of m.pointIds) assert.equal(d.model.authored(pid, 'g'), -995);
});

test('«Высота»: первая — замер пола, двойное — верх стены, выше — ничего', () => {
  const d = room();
  const m = d.addFloorMarker(P(-1000, 0)); // угол
  assert.equal(d.model.points.get(m.pointIds[0]!)!.floor, true);
  const up = d.addHeightUp(m.id);
  assert.ok(up);
  assert.equal(d.model.points.get(up!)!.sketch[2], 2900);
  assert.deepEqual(d.model.points.get(up!)!.axes.h.request, true);
  assert.equal(d.addHeightUp(m.id), null);
});

test('точка не на стене — на полу; вверх от неё форм нет', () => {
  const d = room();
  const m = d.addFloorMarker(P(0, 300));
  assert.equal(d.addHeightUp(m.id), null);
});
