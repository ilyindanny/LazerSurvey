// Вектор как объект (T014, docs/ui/tools/vector.md): фокус после постановки, порядок Enter, цвет, галочки.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc, groupOf } from '../src/core/doc.ts';

const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000 };

function column() {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 1200 }, { x: 0, y: 0 }, { x: 1800, y: 0 }, { x: 1800, y: 1200 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  const left = d.addPointMarker({ x: 0, y: 600 }, 'green');
  d.makeVertical(left.id);
  d.setHeader(left.id, 'b', 600);
  left.pointIds.forEach((pid, i) => d.setCell({ point: pid, axis: 'g' }, 15 + i));
  const { target, vectors } = d.addVectorFrom(left.id, { at: { x: 1800, y: 600 } }, 'g', 1);
  return { d, left, target, vectors, group: groupOf(vectors[0]!) };
}

const snapshot = (d: Doc, ids: string[]) => JSON.stringify(ids.map(id => d.model.points.get(id)));

test('после постановки курсор в длине: у колонки — в общей, у одиночного — в его длине', () => {
  const { d, group } = column();
  assert.deepEqual(d.vectorFocus(group), { kind: 'vgroup', group });
  const one = d.addPointMarker({ x: 900, y: 0 }, 'green');
  d.setCell({ point: one.pointIds[0]!, axis: 'g' }, 900);
  const r = d.addVectorFrom(one.id, { at: { x: 1800, y: 300 } }, 'g', 1);
  assert.deepEqual(d.vectorFocus(groupOf(r.vectors[0]!)), { kind: 'vlen', vector: r.vectors[0]!.id });
});

test('Enter: по пустым длинам колонки снизу вверх, потом следующий пустой запрос сцены', () => {
  const { d, target, vectors, group } = column();
  const later = d.addPointMarker({ x: 900, y: 0 }, 'blue');
  assert.deepEqual(d.groupVectors(group).map(v => v.to), target.pointIds, 'порядок снизу вверх');
  d.model.setVectorLength(vectors[1]!.id, 1801); // середина уже есть
  assert.deepEqual(d.afterVector(group, null), { kind: 'vlen', vector: vectors[0]!.id }, 'с низа');
  d.model.setVectorLength(vectors[0]!.id, 1800);
  assert.deepEqual(d.afterVector(group, vectors[0]!.id), { kind: 'vlen', vector: vectors[2]!.id }, 'заполненную пропускаем');
  d.model.setVectorLength(vectors[2]!.id, 1802);
  assert.deepEqual(d.afterVector(group, vectors[2]!.id), { kind: 'cell', cell: { point: later.pointIds[0]!, axis: 'b' } });
});

test('смена цвета: ось и запрос цели переезжают, источник не меняется', () => {
  const { d, left, target, group } = column();
  d.setGroupLength(group, 1785);
  const before = snapshot(d, left.pointIds);
  d.setGroupAxis(group, 'b');
  for (const pid of target.pointIds) {
    const p = d.model.points.get(pid)!;
    assert.equal(p.axes.g.source, null);
    assert.equal(p.axes.g.request, false);
    assert.equal(p.axes.b.request, true);
    assert.equal(p.axes.b.source?.kind, 'vector');
  }
  assert.ok(d.groupVectors(group).every(v => v.axis === 'b' && v.length === 1785));
  d.setGroupAxis(group, 'g');
  assert.ok(target.pointIds.every(pid => d.model.points.get(pid)!.axes.g.source?.kind === 'vector'));
  assert.equal(snapshot(d, left.pointIds), before);
});

test('галочка «задающий»: снятая остаётся снятой после ввода длины; включённая забирает ось у своего числа', () => {
  const { d, left, target, group } = column();
  const before = snapshot(d, left.pointIds);
  assert.equal(d.groupSetter(group), true, 'в пустое место — задающий');
  d.setGroupSetter(group, false);
  d.setGroupLength(group, 1785);
  assert.equal(d.groupSetter(group), false);
  assert.ok(target.pointIds.every(pid => d.model.authored(pid, 'g') === null));
  d.setCell({ point: target.pointIds[0]!, axis: 'g' }, 1810);
  d.setGroupSetter(group, true);
  assert.equal(d.model.solve().get(target.pointIds[0]!)!.g.value, 15 + 1785);
  assert.equal(d.model.solve().get(target.pointIds[0]!)!.g.checks.length, 1, 'своё число стало проверкой');
  assert.equal(snapshot(d, left.pointIds), before);
});

test('кольцо прячет галочку', () => {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 0 }, { x: 1800, y: 0 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  const a = d.addPointMarker({ x: 100, y: 0 }, 'green');
  const b = d.addPointMarker({ x: 900, y: 0 }, 'green');
  const ab = d.addVectorFrom(a.id, { marker: b.id }, 'g', 1).vectors[0]!;
  d.model.setVectorLength(ab.id, 800);
  const ba = d.addVectorFrom(b.id, { marker: a.id }, 'g', -1).vectors[0]!;
  assert.equal(d.groupSetter(groupOf(ab)), true);
  assert.equal(d.groupSetter(groupOf(ba)), null);
});

test('«прямой»: выключен — поперечная ось цели не передаётся', () => {
  const { d, target, group } = column();
  d.setGroupLength(group, 1785);
  assert.equal(d.model.authored(target.pointIds[0]!, 'b'), 600);
  d.setGroupDirect(group, false);
  assert.equal(d.model.authored(target.pointIds[0]!, 'b'), null);
  assert.equal(d.model.solve().get(target.pointIds[0]!)!.b.origin, 'field');
});

test('никакое действие с вектором не меняет источник; убрать вектор — точки остаются', () => {
  const { d, left, group } = column();
  const state = () => JSON.stringify(left.pointIds.map(id => [d.model.points.get(id), d.model.solve().get(id)!.g.value, d.model.solve().get(id)!.b.value]));
  const before = state();
  d.setGroupLength(group, 1785);
  d.setGroupAxis(group, 'b');
  d.setGroupDirect(group, false);
  d.setGroupSetter(group, false);
  d.setGroupSetter(group, true);
  assert.equal(state(), before);
  const markers = d.markers.length;
  d.removeGroup(group);
  assert.equal(d.markers.length, markers);
  assert.equal(d.groupVectors(group).length, 0);
  assert.equal(state(), before);
});
