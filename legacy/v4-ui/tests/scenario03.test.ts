// Приёмочный тест первого среза: сценарий 03 «Шкаф в П-образной нише»
// (research/002-scenarios/03-p-niche-wardrobe.md). Лазер в левом дальнем углу.
// Оси: b — синяя, глубина от фронтального луча; g — зелёная, вдоль фронтальной стены; h — высота.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Model } from '../src/core/model.ts';

const NICHE_WIDTH = 1800; // длина прострела от левой стены в правую, параллельно фронтальному лучу
const HEIGHTS = [100, 1000, 2000]; // низ, середина, верх — на глаз

function buildNiche() {
  const m = new Model();

  // 1. Фронтальная стена: 3 вертикали × 3 точки, у каждой синий запрос и синие числа (расстояние от луча до стены)
  const frontG = [100, 900, 1700]; // эскиз: у левого угла, по центру, у правого угла
  const frontB = [[40, 42, 41], [43, 45, 44], [38, 39, 40]];
  frontG.forEach((g, vi) => {
    const ids = HEIGHTS.map((h, pi) => {
      const id = `F${vi}${pi}`;
      m.addPoint(id, [40, g, h], ['b']);
      m.setOwn(id, 'b', frontB[vi]![pi]!);
      return id;
    });
    m.addLine(`FV${vi}`, 'vertical', ids);
  });

  // 3. Левая стена: вертикаль у дальнего угла и вертикаль на глубине шкафа с шапкой 600
  const leftNear: string[] = [];
  const leftDeep: string[] = [];
  HEIGHTS.forEach((h, pi) => {
    const a = `L0${pi}`;
    m.addPoint(a, [40, 12, h], ['g']);
    m.setOwn(a, 'g', 12 + pi); // расстояние от бокового луча
    leftNear.push(a);
    const b = `L1${pi}`;
    m.addPoint(b, [600, 12, h], ['g']);
    m.setOwn(b, 'g', 15 + pi);
    leftDeep.push(b);
  });
  m.addLine('LV0', 'vertical', leftNear);
  m.addLine('LV1', 'vertical', leftDeep);
  m.setHeader('LV1', 'b', 600); // «600» один раз на вертикаль
  m.setHeader('LV0', 'b', 40);

  // 4. Ширина ниши: векторы от левых точек в правую стену параллельно фронтальному лучу (цвет — зелёный, ось g)
  const right: string[] = [];
  leftDeep.forEach((src, pi) => {
    const id = `R${pi}`;
    m.addPoint(id, [600, 1800, HEIGHTS[pi]!], ['g']); // правая стена: ждём только длину
    m.addVector({ id: `V${pi}`, from: src, to: id, axis: 'g', length: NICHE_WIDTH + pi });
    right.push(id);
  });
  return { m, right, leftDeep, leftNear };
}

test('правая стена: поперечная ось = 600, g = g источника + длина вектора', () => {
  const { m, right, leftDeep } = buildNiche();
  const res = m.solve();
  right.forEach((id, pi) => {
    const r = res.get(id)!;
    assert.equal(r.b.value, 600, `${id}.b`);
    assert.equal(r.b.origin, 'author');
    const src = res.get(leftDeep[pi]!)!;
    assert.equal(r.g.value, src.g.value + NICHE_WIDTH + pi, `${id}.g`);
    assert.equal(r.g.origin, 'author');
    assert.equal(r.g.source?.kind, 'vector');
  });
});

test('левая стена: числа автора — шапка 600 и расстояния от бокового луча', () => {
  const { m, leftDeep, leftNear } = buildNiche();
  const res = m.solve();
  for (const id of leftDeep) {
    assert.equal(res.get(id)!.b.value, 600);
    assert.equal(res.get(id)!.b.source?.kind, 'own');
  }
  for (const id of leftNear) assert.equal(res.get(id)!.b.value, 40);
  assert.equal(res.get('L12')!.g.value, 17);
});

test('фронтальная стена: синие числа автора, зелёную и высоту даёт поле', () => {
  const { m } = buildNiche();
  const res = m.solve();
  const f = res.get('F11')!;
  assert.equal(f.b.value, 45);
  assert.equal(f.b.origin, 'author');
  assert.equal(f.g.origin, 'field');
  assert.equal(f.h.origin, 'field');
});

test('высоты всех точек даёт поле: число есть всегда, происхождение — поле', () => {
  const { m } = buildNiche();
  const res = m.solve();
  for (const [id, r] of res) {
    assert.equal(r.h.origin, 'field', `${id}.h`);
    assert.ok(Number.isFinite(r.h.value), `${id}.h конечна`);
  }
  // эскиз 100 / 1000 / 2000 поле не ломает: низ < середина < верх на каждой вертикали
  for (const col of [['F00', 'F01', 'F02'], ['F10', 'F11', 'F12'], ['L10', 'L11', 'L12'], ['R0', 'R1', 'R2']]) {
    const hs = col.map(id => res.get(id)!.h.value);
    assert.ok(hs[0]! < hs[1]! && hs[1]! < hs[2]!, `порядок высот ${col.join(',')}: ${hs.join(' < ')}`);
  }
});

test('запросы закрыты числами автора: фронт по b, левая и правая стены по g', () => {
  const { m } = buildNiche();
  assert.deepEqual(m.unmetRequests(), []);
});

test('проверочный размер не перебивает задающий', () => {
  const { m, right } = buildNiche();
  const before = m.solve().get(right[0]!)!.g.value;
  // страховочный размер: ещё один вектор в ту же точку по той же оси, на 7 мм длиннее
  m.addVector({ id: 'Vcheck', from: 'L10', to: right[0]!, axis: 'g', length: NICHE_WIDTH + 7 });
  const after = m.solve().get(right[0]!)!;
  assert.equal(after.g.value, before, 'задающее число то же');
  assert.equal(after.g.source?.kind === 'vector' && after.g.source.vector, 'V0');
  assert.equal(after.g.checks.length, 1);
  assert.equal(after.g.checks[0]!.vector, 'Vcheck');
  assert.equal(after.g.checks[0]!.diff, 7);
});

test('удаление вектора не удаляет точки; ось падает на поле', () => {
  const { m, right } = buildNiche();
  const nPoints = m.points.size;
  m.removeVector('V1');
  assert.equal(m.points.size, nPoints, 'точки на месте');
  assert.equal(m.vectors.has('V1'), false);
  const r = m.solve().get(right[1]!)!;
  assert.equal(r.g.origin, 'field');
  assert.equal(r.g.source, null);
  // поперечная ось от прямого вектора ушла вместе с ним, но у остальных правых точек она на месте
  assert.equal(m.solve().get(right[0]!)!.b.value, 600);
  assert.deepEqual(m.unmetRequests(), [{ point: right[1]!, axis: 'g' }]);
});
