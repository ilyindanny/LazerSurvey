// Линии (research/010-lines): точка расщепляется и сводится; 3D — оси, грани, уровень.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basis, type Cam } from '../src/app/camera.ts';
import { project } from '../src/app/camera.ts';
import { snap3d } from '../src/app/snap.ts';
import { detachNode, mergeNodes, weldNodes } from '../src/engine/edit.ts';
import { FLAT_MM, flatness, Scene } from '../src/engine/scene.ts';
import type { V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

test('расщепить точку: выбранная линия уходит на новую точку, стена остаётся целой со своим ребром', () => {
  const sc = new Scene(); const w = sc.wall([0, 0], [1000, 0], 2000);                    // грань с рёбрами
  const corner = sc.node([0, 0, 2000]); const far = sc.node([0, 1500, 2000]); const beam = sc.line(corner, far);
  const before = sc.lines.size;
  const nid = detachNode(sc, corner, [beam], [])!;
  assert.ok(nid && nid !== corner); nearV(sc.p(nid), sc.p(corner), 0, 'в той же точке');
  assert.equal(sc.lines.get(beam)!.a === nid || sc.lines.get(beam)!.b === nid, true, 'балка — на новой точке');
  assert.ok(sc.faces.get(w)!.loop.includes(corner), 'грань стены — на старой');
  assert.equal(sc.lines.size, before, 'линий столько же');
  sc.moveNode(nid, [0, 0, 1800]); near(sc.p(corner)[2], 2000, 0, 'угол стены не поехал');
  // грань выбрана, а её ребро общее с соседней — у каждой своё ребро
  const sc2 = new Scene(); const a = sc2.wall([0, 0], [1000, 0], 2000), b = sc2.wall([1000, 0], [1000, 1000], 2000);
  const shared = sc2.faces.get(a)!.loop.find(id => sc2.faces.get(b)!.loop.includes(id) && sc2.p(id)[2] === 0)!;
  const edgeLines = [...sc2.lines.values()].filter(l => (l.a === shared || l.b === shared)).map(l => l.id);
  const n2 = detachNode(sc2, shared, edgeLines.filter(id => { const l = sc2.lines.get(id)!; const o = l.a === shared ? l.b : l.a; return sc2.faces.get(a)!.loop.includes(o); }), [a])!;
  for (const f of [a, b]) { const L = sc2.faces.get(f)!.loop; for (let i = 0; i < L.length; i++) assert.ok([...sc2.lines.values()].some(l => (l.a === L[i] && l.b === L[(i + 1) % L.length]) || (l.b === L[i] && l.a === L[(i + 1) % L.length])), `у грани ${f} все рёбра на месте`); }
  assert.ok(sc2.faces.get(a)!.loop.includes(n2) && sc2.faces.get(b)!.loop.includes(shared));
});

test('свести точки: бросил конец на узел — соединились; повторы и линии-точки уходят; ноль остаётся нулём', () => {
  const sc = new Scene(); const z = sc.node([0, 0, 0], 'zero'); sc.zero = { node: z, dir: z };
  const a = sc.node([1000, 0, 0]), b = sc.node([1000, 0, 5]); const l1 = sc.line(z, a), l2 = sc.line(z, b), l3 = sc.line(a, b);
  assert.ok(mergeNodes(sc, a, b));
  assert.ok(!sc.nodes.has(b)); assert.ok(sc.lines.has(l1)); assert.ok(!sc.lines.has(l3), 'линия a–b сжалась в точку — ушла');
  assert.equal([...sc.lines.values()].filter(l => [l.a, l.b].sort().join() === [z, a].sort().join()).length, 1, 'повтор z–a ушёл');
  assert.ok(!sc.lines.has(l2) || sc.lines.size === 1);
  const c = sc.node([2000, 0, 0]); sc.line(a, c); assert.ok(mergeNodes(sc, c, z), 'бросили ноль на узел — остаётся ноль'); assert.ok(sc.nodes.has('zero') && !sc.nodes.has(c));
});

test('3D: над точкой — ось высоты по шагу; вдоль — ось вдоль; на грани — точка на её плоскости; иначе — уровень точки', () => {
  const cam: Cam = { yaw: -0.5, pitch: 0.4, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam);
  const from: V3 = [1000, -500, 0]; const sc = (q: V3) => project(cam, B, q);
  const up = sc([1000, -500, 1234]); const s1 = snap3d(cam, B, [], [], up.x, up.y, { from, step: 100, nodePx: 12, axisPx: 10 })!;
  assert.equal(s1.kind, 'axis'); assert.equal(s1.axis, 2); nearV(s1.q, [1000, -500, 1200], 1e-6, 'ось высоты, по шагу 100');
  const along = sc([1777, -500, 0]); const s2 = snap3d(cam, B, [], [], along.x, along.y, { from, step: 100, nodePx: 12, axisPx: 10 })!;
  assert.equal(s2.axis, 0); nearV(s2.q, [1800, -500, 0], 1e-6, 'ось вдоль');
  const wall = { id: 'w', pts: [[0, -2000, 0], [3000, -2000, 0], [3000, -2000, 2500], [0, -2000, 2500]] as V3[] };
  const onw = sc([2300, -2000, 1700]); const s3 = snap3d(cam, B, [], [wall], onw.x, onw.y, { from, step: 100, nodePx: 12, axisPx: 10 })!;
  assert.equal(s3.kind, 'face'); nearV(s3.q, [2300, -2000, 1700], 1e-6, 'на плоскости стены');
  const fl = sc([2345, 678, 0]); const s4 = snap3d(cam, B, [], [], fl.x, fl.y, { from, step: 100, nodePx: 12, axisPx: 10 })!;
  assert.equal(s4.kind, 'grid'); nearV(s4.q, [2300, 700, 0], 1e-6, 'на уровне точки, по шагу');
  const nodes = [{ id: 'n', q: [2000, 0, 900] as V3 }]; const pn = sc([2000, 0, 900]);
  assert.equal(snap3d(cam, B, nodes, [wall], pn.x, pn.y, { from, step: 100, nodePx: 12, axisPx: 10 })!.node, 'n', 'стоящий узел — первым');
});

test('одна точка на одно место: узлы в одной точке сводятся, линии-двойники уходят; ноль остаётся нулём', () => {
  const sc = new Scene(); const z = sc.node([0, 0, 0], 'zero'); sc.zero = { node: z, dir: z };
  const a = sc.node([1000, 0, 0]), c = sc.node([1000, 1000, 0]); sc.line(z, a); sc.line(a, c);
  const twin = sc.newId('n'); sc.nodes.set(twin, { id: twin, p: [1000, 0, 0.2] }); sc.lines.set('lt', { id: 'lt', a: twin, b: c } as never);
  const zt = sc.newId('n'); sc.nodes.set(zt, { id: zt, p: [0, 0, 0] }); sc.lines.set('lz', { id: 'lz', a: zt, b: c } as never);
  assert.equal(weldNodes(sc), 2);
  assert.ok(!sc.nodes.has(twin) && !sc.nodes.has(zt) && sc.nodes.has('zero'));
  assert.equal(sc.lines.size, 3, 'a–c и двойник свелись в одну; z–c осталась своя');
  assert.equal(weldNodes(sc), 0, 'второй раз сводить нечего');
});

test('плоскость грани: нарисованное по привязкам — ровно плоское; сдвинутый угол — видно, на сколько', () => {
  const sq: V3[] = [[0, 0, 0], [1000, 0, 0], [1000, 0, 2000], [0, 0, 2000]];
  assert.ok(flatness(sq) < 1e-9);
  const bent = sq.map((p, i) => (i === 2 ? [p[0], p[1] + 3, p[2]] : p) as V3);
  assert.ok(Math.abs(flatness(bent) - 3) < 1e-6 && flatness(bent) > FLAT_MM, `угол сдвинут на 3 мм — так и видно: ${flatness(bent).toFixed(2)}`);
});
