// Сценарий 03 целиком через ядро: вектор от вертикали в правую стену и выгрузка DXF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/core/doc.ts';
import { exportDxf } from '../src/core/dxf.ts';
import { vectorAxis } from '../src/core/plan.ts';

const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000 };

function niche() {
  const d = new Doc(opts);
  // П-ниша в мире: левая стена x=0, фронтальная y=0, правая x=1800; глубина вниз
  d.addWall([{ x: 0, y: 1200 }, { x: 0, y: 0 }, { x: 1800, y: 0 }, { x: 1800, y: 1200 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  // левая вертикаль на глубине 600, зелёная кисть: расстояние от бокового луча 15, 16, 17
  const left = d.addPointMarker({ x: 0, y: 600 }, 'green');
  d.makeVertical(left.id);
  d.setHeader(left.id, 'b', 600);
  left.pointIds.forEach((pid, i) => d.setCell({ point: pid, axis: 'g' }, 15 + i));
  return { d, left };
}

test('ось вектора по направлению: порог 45°', () => {
  const l = { x: 0, y: 0, theta: 0 };
  assert.deepEqual(vectorAxis(l, { x: 0, y: 0 }, { x: 1800, y: 100 }, 45), { axis: 'g', sign: 1 });
  assert.deepEqual(vectorAxis(l, { x: 500, y: 0 }, { x: 100, y: 50 }, 45), { axis: 'g', sign: -1 });
  assert.deepEqual(vectorAxis(l, { x: 0, y: 0 }, { x: 100, y: 900 }, 45), { axis: 'b', sign: 1 });
  assert.deepEqual(vectorAxis(l, { x: 0, y: 900 }, { x: 100, y: 0 }, 45), { axis: 'b', sign: -1 });
});

test('вектор от вертикали в стену даёт вертикаль цели и колонку длин; длины приходят через Enter', () => {
  const { d, left } = niche();
  const { target, vectors } = d.addVectorFrom(left.id, { at: { x: 1800, y: 600 } }, 'g', 1);
  assert.equal(target.pointIds.length, 3);
  assert.equal(vectors.length, 3);
  assert.ok(vectors.every(v => v.group === vectors[0]!.group && v.length === null));
  // запрос цели заменён ячейкой длины
  let c = d.nextEmpty(null)!;
  assert.equal(c.vector, vectors[0]!.id);
  const lens = [1800, 1801, 1802];
  for (const len of lens) {
    assert.ok(c.vector);
    d.setCell(c, len);
    const n = d.nextEmpty(c);
    if (n) c = n;
  }
  assert.equal(d.nextEmpty(null), null);
  const res = d.model.solve();
  target.pointIds.forEach((pid, i) => {
    const r = res.get(pid)!;
    assert.equal(r.b.value, 600, 'поперечная ось от источника');
    assert.equal(r.g.value, 15 + i + lens[i]!);
    assert.equal(r.h.origin, 'field');
    assert.equal(r.g.origin, 'author');
  });
  // высоты цели — как у источника (прострел горизонтальный)
  assert.deepEqual(target.pointIds.map(id => d.model.points.get(id)!.sketch[2]), [100, 1000, 2000]);
});

test('шапка вектора: одна длина на всю колонку', () => {
  const { d, left } = niche();
  const { target, vectors } = d.addVectorFrom(left.id, { at: { x: 1800, y: 600 } }, 'g', 1);
  d.setGroupLength(vectors[0]!.group!, 1785);
  assert.deepEqual([...d.model.solve()].filter(([id]) => target.pointIds.includes(id)).map(([, r]) => r.g.value), [1785 + 16, 1785 + 15, 1785 + 17]);
});

test('вектор в уже стоящую точку: цель получает проверку, а не вторую задающую', () => {
  const { d, left } = niche();
  const right = d.addPointMarker({ x: 1800, y: 600 }, 'green');
  d.setCell({ point: right.pointIds[0]!, axis: 'g' }, 1810);
  const { vectors } = d.addVectorFrom(left.id, { marker: right.id }, 'g', 1);
  d.setCell({ point: vectors[0]!.to, axis: 'g', vector: vectors[0]!.id }, 1795);
  const r = d.model.solve().get(right.pointIds[0]!)!;
  assert.equal(r.g.value, 1810);
  assert.equal(r.g.source?.kind, 'own');
  assert.equal(r.g.checks.length, 1);
});

test('DXF R12: структура, стены линиями, точки с подписями, лишние точки не выгружаются', () => {
  const { d, left } = niche();
  const { vectors } = d.addVectorFrom(left.id, { at: { x: 1800, y: 600 } }, 'g', 1);
  d.setGroupLength(vectors[0]!.group!, 1785);
  d.addPointMarker({ x: 900, y: 0 }, 'blue'); // пустой запрос — не выгружается
  const free = d.addMarker({ x: 300, y: 0 }, []); // без запросов и без чисел
  const out = exportDxf(d);
  const t = out.text;
  assert.match(t, /^0\nSECTION\n2\nHEADER\n9\n\$ACADVER\n1\nAC1009\n/);
  assert.ok(t.endsWith('0\nEOF\n'));
  assert.equal((t.match(/\n0\nLINE\n/g) ?? []).length, 6, 'три звена стены: линия пола и верх');
  assert.equal(out.pointsOut.length, 6, 'три слева и три справа');
  assert.equal((t.match(/\n0\nPOINT\n8\nPOINTS\n/g) ?? []).length, 6);
  assert.ok(out.skipped.some(s => s.point === free.pointIds[0] && s.why.includes('нет запросов')));
  assert.ok(out.skipped.some(s => s.why === 'запрос не заполнен'));
  // координаты правых точек: X = g = 15+1785, Y = −b = −600
  const target = d.markers[1]!;
  const p = d.model.solve().get(target.pointIds[0]!)!;
  assert.equal(p.g.value, 1800);
  assert.ok(t.includes('\n10\n1800.000\n20\n-600.000\n'));
  // нет юникода: R12 его не знает
  assert.ok(![...t].some(ch => ch.charCodeAt(0) > 127));
});
