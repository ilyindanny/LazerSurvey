// Сценарий 04 — высоты в П-нише (research/002-scenarios/04-heights.md). Высоты в мм от пола для отсчёта.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/core/doc.ts';
import { FloorSurface } from '../src/core/cloud.ts';

const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000, fallbackHorizon: 1100, wallHeight: 2900 };
const close = (a: number, b: number, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) < eps, `${msg} ${a} ≈ ${b}`);

function niche() {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 1200 }, { x: 0, y: 0 }, { x: 1800, y: 0 }, { x: 1800, y: 1200 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  // 2. Пол: три замера «горизонт → пол»: у лазера 1100, у правого ближнего 1108, у левого ближнего 1095
  const floorNear = d.addFloorMarker({ x: 50, y: 50 });
  const floorRight = d.addFloorMarker({ x: 1750, y: 50 });
  const floorLeft = d.addFloorMarker({ x: 50, y: 450 });
  d.setCell({ point: floorNear.pointIds[0]!, axis: 'h' }, 1100);
  d.setCell({ point: floorRight.pointIds[0]!, axis: 'h' }, 1108);
  d.setCell({ point: floorLeft.pointIds[0]!, axis: 'h' }, 1095);
  // вертикали фронтальной стены из сценария 03: синие числа, высоты от поля
  const front = [100, 900, 1700].map((g, i) => {
    const m = d.addPointMarker({ x: g, y: 0 }, 'blue');
    d.makeVertical(m.id);
    m.pointIds.forEach((pid, j) => d.setCell({ point: pid, axis: 'b' }, 40 + i + j));
    return m;
  });
  // 3. Линия 900: по точке-щупу на каждой вертикали, высоту даёт линия, вводится только глубина
  const line900 = [100, 900, 1700].map((g, i) => {
    const pid = d.addPointToMarker(front[i]!.id, 900, ['b']);
    d.placeOnHeightLine(pid, 900);
    d.setCell({ point: pid, axis: 'b' }, 43);
    return pid;
  });
  // 4. Потолок: дальномер на полу у середины фронтальной стены, выстрел вверх 2712
  const ceil = d.addMarker({ x: 900, y: 0 }, ['h'], 2700);
  d.model.setOwn(ceil.pointIds[0]!, 'h', 2712, 'under');
  return { d, floorNear, floorRight, floorLeft, front, line900, ceil };
}

test('пол для отсчёта — замер, ближайший к перекрестию лазера; горизонт лазера = его значение', () => {
  const { d, floorNear } = niche();
  const info = d.model.heightsInfo();
  assert.equal(info.refPoint, floorNear.pointIds[0]);
  assert.equal(info.dRef, 1100);
  assert.equal(info.floorsUsed, 3);
});

test('замеры пола в высотах от пола для отсчёта: ближний 0, правый −8, левый +5', () => {
  const { d, floorNear, floorRight, floorLeft } = niche();
  const r = d.model.solve();
  close(r.get(floorNear.pointIds[0]!)!.h.value, 0);
  close(r.get(floorRight.pointIds[0]!)!.h.value, -8);
  close(r.get(floorLeft.pointIds[0]!)!.h.value, 5);
});

test('линия 900: высота даёт линия, Z = 900 в высотах от пола для отсчёта', () => {
  const { d, line900 } = niche();
  const r = d.model.solve();
  for (const pid of line900) {
    assert.equal(r.get(pid)!.h.value, 900);
    assert.equal(r.get(pid)!.h.origin, 'author');
    assert.equal(r.get(pid)!.h.source?.kind, 'own');
  }
  assert.deepEqual(d.model.unmetRequests(), []);
});

test('потолочная точка: пол под ней относительно пола для отсчёта + 2712', () => {
  const { d, ceil } = niche();
  const surf = new FloorSurface();
  surf.fit([[50, 50, -1100], [1750, 50, -1108], [50, 450, -1095]]); // [g, b, z от горизонта]
  const p = d.model.points.get(ceil.pointIds[0]!)!;
  const floorUnder = surf.heightAt(p.sketch[1], p.sketch[0]) + 1100;
  const z = d.model.solve().get(ceil.pointIds[0]!)!.h.value;
  close(z, floorUnder + 2712, 1e-6, 'потолок');
  assert.ok(z > 2700 && z < 2730);
});

test('высоты остальных точек от поля правдоподобны: между полом и потолком, порядок снизу вверх', () => {
  const { d, front } = niche();
  const r = d.model.solve();
  const ceilingZ = r.get(d.markers.at(-1)!.pointIds[0]!)!.h.value;
  for (const m of front) {
    const hs = m.pointIds.map(id => r.get(id)!.h);
    for (const h of hs) assert.ok(h.value > -50 && h.value < ceilingZ + 50, `между полом и потолком: ${h.value}`);
    const fieldOnes = m.pointIds.filter(id => r.get(id)!.h.origin === 'field').map(id => r.get(id)!.h.value);
    assert.ok(fieldOnes.length >= 3);
    for (let i = 1; i < fieldOnes.length; i++) assert.ok(fieldOnes[i]! > fieldOnes[i - 1]!, 'снизу вверх');
  }
});

test('от горизонта: знак по эскизу, ниже горизонта минус, выше плюс', () => {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 0 }, { x: 2000, y: 0 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  const f = d.addFloorMarker({ x: 30, y: 30 });
  d.setCell({ point: f.pointIds[0]!, axis: 'h' }, 1100);
  const above = d.addMarker({ x: 500, y: 0 }, ['h'], 1500);
  const below = d.addMarker({ x: 900, y: 0 }, ['h'], 700);
  d.model.setOwn(above.pointIds[0]!, 'h', 400, 'horizon');
  d.model.setOwn(below.pointIds[0]!, 'h', 300, 'horizon');
  const r = d.model.solve();
  assert.equal(r.get(above.pointIds[0]!)!.h.value, 1100 + 400);
  assert.equal(r.get(below.pointIds[0]!)!.h.value, 1100 - 300);
});

test('нет замеров пола: горизонт берётся из запасного значения', () => {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 0 }, { x: 2000, y: 0 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  const m = d.addMarker({ x: 500, y: 0 }, ['h'], 1500);
  d.model.setOwn(m.pointIds[0]!, 'h', 400, 'horizon');
  assert.equal(d.model.heightsInfo().refPoint, null);
  assert.equal(d.model.solve().get(m.pointIds[0]!)!.h.value, 1500);
});

test('кто начал, тот задаёт: свой замер от горизонта по высоте не перебивается линией', () => {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 0 }, { x: 2000, y: 0 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  const m = d.addMarker({ x: 500, y: 0 }, ['h'], 950);
  d.model.setOwn(m.pointIds[0]!, 'h', 150, 'horizon'); // 1100 − 150 = 950
  d.placeOnHeightLine(m.pointIds[0]!, 900);
  const h = d.model.solve().get(m.pointIds[0]!)!.h;
  assert.equal(h.value, 950);
  assert.equal(h.checks.length, 1);
  close(h.checks[0]!.diff, -50);
});

test('панель высот: слоты, горизонталь одна на значение, сохранение и загрузка', () => {
  const { d } = niche();
  d.setSlot(0, 130); d.setSlot(2, 900);
  assert.equal(d.slots.length, 6);
  assert.equal(d.heightLine(900), d.heightLine(900));
  const e = Doc.fromJSON(d.toJSON(), opts);
  assert.deepEqual(e.slots, d.slots);
  assert.equal(e.toJSON(), d.toJSON());
  const ceil = e.markers.at(-1)!.pointIds[0]!;
  assert.equal(e.model.solve().get(ceil)!.h.value, d.model.solve().get(ceil)!.h.value);
});

test('удаление значка с точкой на линии убирает её из линии', () => {
  const { d, front, line900 } = niche();
  d.removeMarker(front[0]!.id);
  const line = [...d.model.lines.values()].find(l => l.kind === 'horizontal')!;
  assert.ok(!line.points.includes(line900[0]!));
  assert.equal(line.points.length, 2);
});
