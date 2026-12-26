// Вертикаль по стене (099): низ, верх, все пересечения, высоты от пола; кончается, где кончается плоскость.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verticalPoints } from '../src/app/vertical.ts';
import type { Poly, Seg } from '../src/app/snap.ts';
import type { V3 } from '../src/engine/vec.ts';

// стена на y = −2000 от x −1500 до 1500, высота 2700; кубик на стене (контур 0…600 по x, 1000…1400 по высоте)
const wall: Poly = { id: 'W', pts: [[-1500, -2000, 0], [1500, -2000, 0], [1500, -2000, 2700], [-1500, -2000, 2700]] };
const seg = (id: string, a: V3, b: V3): Seg => ({ id, a, b });
const edges: Seg[] = [seg('bot', [-1500, -2000, 0], [1500, -2000, 0]), seg('top', [-1500, -2000, 2700], [1500, -2000, 2700]),
  seg('cb', [0, -2000, 1000], [600, -2000, 1000]), seg('ct', [0, -2000, 1400], [600, -2000, 1400]), seg('cl', [0, -2000, 1000], [0, -2000, 1400]),
  seg('front', [0, -1800, 1000], [600, -1800, 1000])];                   // ребро кубика спереди — не на стене

test('низ, верх, пересечения с контуром кубика на стене, высоты от пола; по порядку снизу вверх', () => {
  const v = verticalPoints([wall], edges, 'W', [300, -2000, 500], [900, 1500, 3000]);
  assert.deepEqual(v.map(p => Math.round(p.q[2]!)), [0, 900, 1000, 1400, 1500, 2700]);
  assert.deepEqual(v.map(p => p.lines), [['bot'], [], ['cb'], ['ct'], [], ['top']]);
  for (const p of v) assert.ok(Math.abs(p.q[0]! - 300) < 1e-9 && Math.abs(p.q[1]! + 2000) < 1e-9);
});

test('по краю нарисованного (вертикаль идёт вдоль ребра) и по краю стены — с обеих сторон одинаково (автор 2026-12-26)', () => {
  // прямоугольник на стене 200…400 по x, 450…750 по высоте; вертикали по его левому и правому краю, по краям стены
  const rect: Seg[] = [seg('rb', [200, -2000, 450], [400, -2000, 450]), seg('rr', [400, -2000, 450], [400, -2000, 750]),
    seg('rt', [400, -2000, 750], [200, -2000, 750]), seg('rl', [200, -2000, 750], [200, -2000, 450])];
  for (const x of [200, 400]) assert.deepEqual(verticalPoints([wall], rect, 'W', [x, -2000, 1000], []).map(p => Math.round(p.q[2]!)), [0, 450, 750, 2700], `по краю x=${x}`);
  for (const x of [-1500, 1500]) assert.deepEqual(verticalPoints([wall], [], 'W', [x, -2000, 1000], []).map(p => Math.round(p.q[2]!)), [0, 2700], `край стены x=${x}`);
});

test('кончается, где кончается плоскость: выше — балка другой плоскостью, дальше не идёт', () => {
  const low: Poly = { id: 'L', pts: [[-1500, -2000, 0], [1500, -2000, 0], [1500, -2000, 2400], [-1500, -2000, 2400]] };
  const beam: Poly = { id: 'B', pts: [[-1500, -1700, 2400], [1500, -1700, 2400], [1500, -1700, 2700], [-1500, -1700, 2700]] };
  const v = verticalPoints([low, beam], [], 'L', [0, -2000, 1000], []);
  assert.deepEqual(v.map(p => Math.round(p.q[2]!)), [0, 2400]);
});

test('та же плоскость, поделённая на грани, — одна поверхность; пол — вертикали нет', () => {
  const a: Poly = { id: 'A', pts: [[-1500, -2000, 0], [1500, -2000, 0], [1500, -2000, 1200], [-1500, -2000, 1200]] };
  const b: Poly = { id: 'B', pts: [[-1500, -2000, 1200], [1500, -2000, 1200], [1500, -2000, 2700], [-1500, -2000, 2700]] };
  assert.deepEqual(verticalPoints([a, b], [seg('mid', [-1500, -2000, 1200], [1500, -2000, 1200])], 'B', [0, -2000, 2000], []).map(p => Math.round(p.q[2]!)), [0, 1200, 2700]);
  const floor: Poly = { id: 'F', pts: [[0, 0, 0], [1000, 0, 0], [1000, 1000, 0], [0, 1000, 0]] };
  assert.deepEqual(verticalPoints([floor], [], 'F', [500, 500, 0], [900]), []);
});

// шапка вертикали (099) — в модели
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { deleteNode } from '../src/engine/edit.ts';
import { wall as wallScene } from './engine_util.ts';

const column = () => {
  const { s, W } = wallScene(); const pts = [0, 900, 1500].map(z => s.pointOnFace(W, 1000, z)), id = 'c1';
  s.cols.set(id, { id, pts, head: [null, null] }); return { s, W, pts, id };
};
const coordOf = (s: Scene, n: string, a: 0 | 1 | 2) => s.meas.find(m => m.kind === 'coord' && m.node === n && m.axis === a);

test('шапка — число всем точкам вертикали; своё число точки главнее; вектор держит свою ось', () => {
  const { s, pts, id } = column(); s.cols.get(id)!.head[1] = 300;
  const [a, b, c] = pts as [string, string, string]; s.coord(b, 1, 320); const t = s.node([0, 0, 1500]); s.vector(t, c, 1, 1000);
  s.syncCols();
  assert.equal((coordOf(s, a, 1) as { col?: string }).col, id); assert.equal((coordOf(s, a, 1) as { value: number }).value, 300);
  assert.equal((coordOf(s, b, 1) as { col?: string }).col, undefined, 'своё число — не от шапки');
  assert.equal(coordOf(s, c, 1), undefined, 'ось даёт вектор — шапки там нет');
  const { scene } = solve(s); assert.ok(Math.abs(scene.p(a)[1] - 300) < 1e-9 && Math.abs(scene.p(b)[1] - 320) < 1e-9);
  s.cols.get(id)!.head[1] = null; s.syncCols(); assert.equal(coordOf(s, a, 1), undefined, 'шапку стёр — её числа ушли');
});

test('вертикаль сохраняется; ушедшая точка уходит из неё; пустая вертикаль уходит', () => {
  const { s, pts, id } = column(); s.cols.get(id)!.head[0] = 1000; s.syncCols();
  const r = Scene.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
  assert.deepEqual(r.cols.get(id)!.pts, pts); assert.equal(r.cols.get(id)!.head[0], 1000);
  assert.equal((coordOf(r, pts[0]!, 0) as { col?: string }).col, id);
  deleteNode(s, pts[1]!); s.syncCols(); assert.deepEqual(s.cols.get(id)!.pts, [pts[0], pts[2]]);
  for (const p of [pts[0]!, pts[2]!]) deleteNode(s, p); s.syncCols(); assert.equal(s.cols.size, 0);
});

// вектор во всю вертикаль (100): пары, шапка длины, высоты намертво
import { niche } from './engine_util.ts';

test('вектор во всю вертикаль: каждая пара — свой вектор; шапка — длина всем без своей; ответные точки на высотах источника', () => {
  const { s, L, R } = niche();
  const src = [500, 1500].map(z => s.pointOnFace(L, 300, z)), tgt = [500, 1500].map(z => s.pointOnFace(R, 400, z));   // напротив — та же глубина
  const pairs = src.map((a, k) => { s.ties.set(tgt[k]!, a); const id = s.vector(a, tgt[k]!, 1, null); (s.meas.find(m => m.id === id) as { grp?: string }).grp = 'g1'; return id; });
  s.vcols.set('g1', { id: 'g1', pairs, head: 2010, at: 1000, seen: [...src] }); s.syncCols();
  const g0 = s.p(src[0]!)[1];
  let r = solve(s).scene;
  for (const t of tgt) assert.ok(Math.abs(r.p(t)[1] - g0 - 2010) < 1e-6, 'шапка 2010 — у обеих');
  s.setLength(pairs[1]!, 2020); const m = s.meas.find(x => x.id === pairs[1]) as { head?: boolean }; delete m.head; s.syncCols();
  r = solve(s).scene; assert.ok(Math.abs(r.p(tgt[1]!)[1] - g0 - 2020) < 1e-6 && Math.abs(r.p(tgt[0]!)[1] - g0 - 2010) < 1e-6, 'своя длина главнее шапки');
  s.coord(src[1]!, 2, 1700); r = solve(s).scene;
  assert.ok(Math.abs(r.p(tgt[1]!)[2] - 1700) < 1e-6, `ответная — на высоте источника намертво: ${r.p(tgt[1]!)[2]}`);
  const j = Scene.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
  assert.deepEqual(j.vcols.get('g1')!.pairs, pairs); assert.equal(j.ties.get(tgt[0]!), src[0]);
  s.meas = s.meas.filter(m => m.id !== pairs[0]); s.syncCols(); assert.ok(!s.ties.has(tgt[0]!) && s.ties.has(tgt[1]!), 'вектора нет — высота не связана');
});
