// Приложение: камера видов, прилипание, выбор под курсором, документ зоны и отмена, удаление узла.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basis, fit, project, unproject, zoomAt, type Cam } from '../src/app/camera.ts';
import { History, newScene, zoneFromText, zoneToText } from '../src/app/doc.ts';
import { pick, snapPoint } from '../src/app/snap.ts';
import { deleteNode } from '../src/engine/edit.ts';
import { Scene } from '../src/engine/scene.ts';
import { toView, viewFrame } from '../src/engine/view.ts';
import type { V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

const cam = (kind: Cam['kind'], extra: Partial<Cam> = {}): Cam => ({ kind, s: 0.1, cx: 400, cy: 300, yaw: -0.5, pitch: 0.4, ...extra });

test('камера: экран → вид → экран без потерь во всех видах; сверху фронт наверху, спереди высота вверх', () => {
  const sc = newScene(); const a = sc.node([1000, -800, 0]), b = sc.node([1300, 900, 0]); const l = sc.line(a, b);
  const f = viewFrame(sc);
  for (const kind of ['top', 'front', 'line', '3d'] as const) {
    const c = cam(kind, { line: l }); const B = basis(c, sc, f);
    const q: V3 = [123, -456, 789]; const s = project(c, B, q);
    nearV(unproject(c, B, s.x, s.y, s.d), q, 1e-9, kind);
  }
  const top = basis(cam('top'), sc, f), front = basis(cam('front'), sc, f);
  assert.ok(project(cam('top'), top, toView(f, [1000, 0, 0])).y < project(cam('top'), top, toView(f, [0, 0, 0])).y, 'сверху: фронт (дальше от лазера) выше на экране');
  assert.ok(project(cam('front'), front, [0, 0, 2000]).y < project(cam('front'), front, [0, 0, 0]).y, 'спереди: высота вверх');
  // вид по линии смотрит с той стороны, где лазер
  const Bl = basis(cam('line', { line: l }), sc, f); const laser = toView(f, [0, 0, 0]);
  assert.ok(project(cam('line'), Bl, laser).d < project(cam('line'), Bl, toView(f, sc.p(a))).d, 'лазер ближе к зрителю, чем линия');
});

test('камера: приближение к курсору не сдвигает точку под курсором; кадрирование вмещает чертёж', () => {
  const sc = newScene(); const f = viewFrame(sc); const c = cam('top'); const B = basis(c, sc, f);
  const q = unproject(c, B, 250, 180, 0); zoomAt(c, 2.5, 250, 180); const s = project(c, B, q); near(s.x, 250, 1e-9, 'x'); near(s.y, 180, 1e-9, 'y');
  const qs: V3[] = [[-3000, -2000, 0], [4000, 1500, 0]]; fit(c, B, qs, 0, 0, 800, 600);
  for (const v of qs) { const p = project(c, B, v); assert.ok(p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 600); }
});

test('прилипание: к узлу, к ортогонали от предыдущего, к шагу сетки; в 3D — только к узлам', () => {
  const c = cam('top', { s: 0.2 }); const sc = newScene(); const B = basis(c, sc, viewFrame(sc));
  const nodes = [{ id: 'a', q: [1000, -500, 0] as V3 }, { id: 'b', q: [1000, -500, 2000] as V3 }];
  const at = (q: V3) => project(c, B, q);
  // узлы друг над другом: берётся тот, что ближе к рабочей плоскости (у пола — нижний)
  const s0 = at(nodes[0]!.q); assert.equal(snapPoint(c, B, nodes, s0.x + 3, s0.y, 0, { step: 100, nodePx: 12, orthoPx: 8, grid: true })!.node, 'a');
  assert.equal(snapPoint(c, B, nodes, s0.x + 3, s0.y, -2000, { step: 100, nodePx: 12, orthoPx: 8, grid: true })!.node, 'b');
  const g = snapPoint(c, B, nodes, at([1234, -2567, 0]).x, at([1234, -2567, 0]).y, 0, { step: 100, nodePx: 12, orthoPx: 8, grid: true })!;
  nearV(g.q, [1200, -2600, 0], 1e-9, 'сетка'); assert.equal(g.kind, 'grid');
  const o = snapPoint(c, B, [], at([1730, -2567, 0]).x, at([1730, -2567, 0]).y, 0, { prev: [1712, 0, 0], step: 100, nodePx: 12, orthoPx: 8, grid: true })!;
  near(o.q[0], 1712, 1e-9, 'по ортогонали от предыдущего'); assert.equal(o.kind, 'ortho');
  assert.equal(snapPoint(cam('3d'), basis(cam('3d'), sc, viewFrame(sc)), nodes, 10, 10, 0, { step: 100, nodePx: 12, orthoPx: 8, grid: false }), null);
});

test('выбор под курсором: узел важнее линии, линия — по расстоянию до отрезка', () => {
  const c = cam('front'); const sc = newScene(); const B = basis(c, sc, viewFrame(sc));
  const nodes = [{ id: 'n1', q: [0, 0, 0] as V3 }, { id: 'n2', q: [2000, 0, 0] as V3 }];
  const segs = [{ id: 'l1', a: nodes[0]!.q, b: nodes[1]!.q }];
  const p0 = project(c, B, nodes[0]!.q), pm = project(c, B, [1000, 0, 0]);
  assert.deepEqual(pick(c, B, nodes, segs, p0.x + 2, p0.y), { kind: 'node', id: 'n1' });
  assert.deepEqual(pick(c, B, nodes, segs, pm.x, pm.y + 4), { kind: 'line', id: 'l1' });
  assert.equal(pick(c, B, nodes, segs, pm.x, pm.y + 40), null);
});

test('документ зоны: туда-обратно без потерь; старый или чужой формат — пустая зона; отмена и возврат', () => {
  const sc = newScene(); const a = sc.node([1, 2, 3]); const b = sc.node([4, 5, 6]); sc.line(a, b); sc.wall([1000, -1000], [1000, 1000], 2000);
  const t = zoneToText(sc); const back = zoneFromText(t)!;
  assert.equal(zoneToText(back), t); assert.equal(back.zero!.node, 'zero');
  assert.equal(zoneFromText('{"walls":[]}'), null); assert.equal(zoneFromText('мусор'), null); assert.equal(zoneFromText(null), null);
  const id = back.node([7, 7, 7]); assert.ok(!sc.nodes.has(id) || sc.p(id)[0] !== 7, 'новые номера не повторяются');
  const h = new History(); h.push('A'); h.push('B');
  assert.equal(h.undo('C'), 'B'); assert.equal(h.undo('B'), 'A'); assert.equal(h.undo('A'), null);
  assert.equal(h.redo('A'), 'B'); assert.ok(h.canRedo); h.push('X'); assert.ok(!h.canRedo, 'новая правка стирает возврат');
});

test('удаление узла: уносит его линии, грань с этим ребром, связи и замеры; ноль и узел объекта не удаляются', () => {
  const sc = new Scene(); const W = sc.wall([1000, -1000], [1000, 1000], 2000); const [BL, BR] = sc.faces.get(W)!.loop as [string, string];
  const P = sc.pointOnFace(W, 500, 500); sc.coord(BL, 0, 1100); sc.vector(BL, P, 1, 500);
  const box = sc.box([500, 0, 0], [0, 1, 0], [-1, 0, 0], [100, 100, 100]); sc.zero = { node: BR, dir: BR };
  assert.ok(deleteNode(sc, BL).ok);
  assert.ok(!sc.faces.has(W)); assert.equal([...sc.lines.values()].filter(l => l.a === BL || l.b === BL).length, 0); assert.equal(sc.meas.length, 0);
  assert.ok(!deleteNode(sc, BR).ok, 'ноль'); assert.ok(!deleteNode(sc, sc.objs.get(box)!.nodes[0]!).ok, 'узел объекта');
});
