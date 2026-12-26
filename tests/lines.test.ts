// Линии (research/010-lines): точка расщепляется и сводится; 3D — оси, грани, уровень.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basis, type Cam } from '../src/app/camera.ts';
import { project } from '../src/app/camera.ts';
import { pieces, snap3d } from '../src/app/snap.ts';
import { fillLoop, flatCells } from '../src/app/tools/ops.ts';
import { detachNode, mergeNodes, seatOnLines, weldNodes } from '../src/engine/edit.ts';
import { SAME_MM, flatness, Scene } from '../src/engine/scene.ts';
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

test('свести точки: бросил конец на узел — соединились; повторы и линии-точки уходят; остаётся тот, на который бросили', () => {
  const sc = new Scene(); const z = sc.node([0, 0, 0]);
  const a = sc.node([1000, 0, 0]), b = sc.node([1000, 0, 5]); const l1 = sc.line(z, a), l2 = sc.line(z, b), l3 = sc.line(a, b);
  assert.ok(mergeNodes(sc, a, b));
  assert.ok(!sc.nodes.has(b)); assert.ok(sc.lines.has(l1)); assert.ok(!sc.lines.has(l3), 'линия a–b сжалась в точку — ушла');
  assert.equal([...sc.lines.values()].filter(l => [l.a, l.b].sort().join() === [z, a].sort().join()).length, 1, 'повтор z–a ушёл');
  assert.ok(!sc.lines.has(l2) || sc.lines.size === 1);
  const c = sc.node([2000, 0, 0]); sc.line(a, c); assert.ok(mergeNodes(sc, c, z)); assert.ok(sc.nodes.has(c) && !sc.nodes.has(z), 'бросили z на c — остался c');
});

test('3D: над точкой — ось высоты по шагу; вдоль — ось вдоль; на грани — точка на её плоскости; иначе — уровень точки', () => {
  const cam: Cam = { yaw: -0.5, pitch: 0.4, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam);
  const from: V3 = [1000, -500, 0]; const sc = (q: V3) => project(cam, B, q);
  const up = sc([1000, -500, 1234]); const s1 = snap3d(cam, B, [], [], up.x, up.y, { from, refs: [], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s1.kind, 'axis'); assert.equal(s1.axis, 2); nearV(s1.q, [1000, -500, 1200], 1e-6, 'ось высоты, по шагу 100');
  const along = sc([1777, -500, 0]); const s2 = snap3d(cam, B, [], [], along.x, along.y, { from, refs: [], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s2.axis, 0); nearV(s2.q, [1800, -500, 0], 1e-6, 'ось вдоль');
  const wall = { id: 'w', pts: [[0, -2000, 0], [3000, -2000, 0], [3000, -2000, 2500], [0, -2000, 2500]] as V3[] };
  const onw = sc([2300, -2000, 1700]); const s3 = snap3d(cam, B, [], [wall], onw.x, onw.y, { from, refs: [], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s3.kind, 'face'); nearV(s3.q, [2300, -2000, 1700], 1e-6, 'на плоскости стены');
  const fl = sc([2345, 678, 0]); const s4 = snap3d(cam, B, [], [], fl.x, fl.y, { from, refs: [], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s4.kind, 'grid'); nearV(s4.q, [2300, 700, 0], 1e-6, 'на уровне точки, по шагу');
  const nodes = [{ id: 'n', q: [2000, 0, 900] as V3 }]; const pn = sc([2000, 0, 900]);
  assert.equal(snap3d(cam, B, nodes, [wall], pn.x, pn.y, { from, refs: [], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!.node, 'n', 'стоящий узел — первым');
});

test('3D: по оси от точки — упёрлась в стену у курсора: там, на стене (089)', () => {
  const cam: Cam = { yaw: -0.5, pitch: 0.4, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam);
  const from: V3 = [1000, -500, 1000]; const sc = (q: V3) => project(cam, B, q);
  const wall = { id: 'w', pts: [[0, -2000, 0], [3000, -2000, 0], [3000, -2000, 2500], [0, -2000, 2500]] as V3[] };
  const hit = sc([1000, -2000, 1000]); const s = snap3d(cam, B, [], [wall], hit.x + 2, hit.y + 1, { from, refs: [], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s.kind, 'face'); assert.equal(s.axis, 1); nearV(s.q, [1000, -2000, 1000], 1e-6, 'точка, где ось вглубь упёрлась в стену');
  assert.ok(s.beams?.some(b => b.axis === 1 && Math.hypot(...[0, 1, 2].map(k => b.q[k]! - [1000, -2000, 1000][k]!)) < 1e-6), 'место, где ось проходит стену, — точкой');
  const mid = sc([1000, -1300, 1000]); const m = snap3d(cam, B, [], [wall], mid.x, mid.y, { from, refs: [], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(m.kind, 'axis'); nearV(m.q, [1000, -1300, 1000], 1e-6, 'не у стены — по оси, по шагу');
  assert.equal(m.beams?.length, 1, 'и курсор не у стены — место, где ось её пройдёт, видно заранее');
  assert.equal(m.horizon?.length, 1, 'горизонт точки по стене — виден');
});

test('3D (091): горизонт предыдущей точки на стене — к нему липнет; цель на той же высоте', () => {
  const cam: Cam = { yaw: -0.5, pitch: 0.4, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam);
  const from: V3 = [1000, -500, 1234]; const sc = (q: V3) => project(cam, B, q);
  const wall = { id: 'w', pts: [[0, -2000, 0], [3000, -2000, 0], [3000, -2000, 2500], [0, -2000, 2500]] as V3[] };
  const c = sc([2200, -2000, 1250]); const s = snap3d(cam, B, [], [wall], c.x, c.y, { from, refs: [], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s.kind, 'face'); near(s.q[2], 1234, 1e-6, 'на горизонте точки'); near(s.q[1], -2000, 1e-6, 'на стене');
  assert.ok(s.hl?.some(h => h.kind === 'on'), 'горизонт под точкой светится');
});

test('одна точка на одно место: узлы в одной точке сводятся, линии-двойники уходят', () => {
  const sc = new Scene(); const z = sc.node([0, 0, 0]);
  const a = sc.node([1000, 0, 0]), c = sc.node([1000, 1000, 0]); sc.line(z, a); sc.line(a, c);
  const twin = sc.newId('n'); sc.nodes.set(twin, { id: twin, p: [1000, 0, 0.005] });                  // ближе сотой — то же место (083)
  sc.lines.set('lt', { id: 'lt', a: twin, b: c } as never);                                             // двойник линии a–c
  const zt = sc.newId('n'); sc.nodes.set(zt, { id: zt, p: [0, 0, 0] }); sc.lines.set('lz', { id: 'lz', a: zt, b: c } as never);
  assert.equal(weldNodes(sc), 2);
  assert.ok(!sc.nodes.has(twin) && !sc.nodes.has(zt) && sc.nodes.has(z));
  assert.equal(sc.lines.size, 3, 'a–c и двойник свелись в одну; z–c осталась своя');
  assert.equal(weldNodes(sc), 0, 'второй раз сводить нечего');
  const tenth = sc.node([1000, 1000, 0]); const t2 = sc.newId('n'); sc.nodes.set(t2, { id: t2, p: [1000, 1000.1, 0] });
  assert.equal(weldNodes(sc), 0, 'десятая миллиметра — уже другое место'); assert.ok(sc.nodes.has(tenth) && sc.nodes.has(t2));
});

test('плоскость грани: нарисованное по привязкам — ровно плоское; сдвинутый угол — видно, на сколько', () => {
  const sq: V3[] = [[0, 0, 0], [1000, 0, 0], [1000, 0, 2000], [0, 0, 2000]];
  assert.ok(flatness(sq) < 1e-9);
  const bent = sq.map((p, i) => (i === 2 ? [p[0], p[1] + 3, p[2]] : p) as V3);
  assert.ok(Math.abs(flatness(bent) - 3) < 1e-6 && flatness(bent) > SAME_MM, `угол сдвинут на 3 мм — так и видно: ${flatness(bent).toFixed(2)}`);
});

test('«Затянуть» — только плоские ячейки: контур по сгибу режется стоящей линией, без неё — не затягивается', () => {
  const L = (fold: boolean) => {
    const sc = new Scene(); const n = (p: V3) => sc.node(p);
    const a = n([0, 0, 0]), b = n([2000, 0, 0]), c = n([2000, 500, 0]), d = n([0, 500, 0]), e = n([0, 500, 300]), f = n([2000, 500, 300]);
    const contour = [sc.line(a, b), sc.line(b, c), sc.line(c, f), sc.line(f, e), sc.line(e, d), sc.line(d, a)];
    const crease = fold ? sc.line(c, d) : null; return { sc, contour, crease };
  };
  const { sc, contour, crease } = L(true);
  const cells = flatCells(sc, contour);
  assert.equal(cells.length, 2, 'пол и бортик'); assert.ok(cells.every(c => c.length === 4 && flatness(c.map(id => sc.p(id))) === 0));
  assert.equal(flatCells(sc, [...contour, crease!]).length, 2, 'и сгиб выбран вместе с контуром — то же');
  const bare = L(false); assert.equal(flatCells(bare.sc, bare.contour).length, 0, 'сгиба нет — неплоскую грань не делает');
  for (const c of cells) fillLoop(sc, c);
  assert.equal(flatCells(sc, contour).length, 0, 'затянутое не повторяется');
});

test('«Затянуть»: плоская ячейка — без линий внутри (общая сторона и диагональ режут), один контур — одна грань', () => {
  const sc = new Scene(); const n = (p: V3) => sc.node(p);
  const a = n([0, 0, 0]), b = n([1000, 0, 0]), c = n([1000, 0, 1000]), d = n([0, 0, 1000]), e = n([2000, 0, 0]), f = n([2000, 0, 1000]);
  const one = [sc.line(a, b), sc.line(b, c), sc.line(c, d), sc.line(d, a)];
  assert.equal(flatCells(sc, one).length, 1, 'прямоугольник — одна грань');
  const two = [...one, sc.line(b, e), sc.line(e, f), sc.line(f, c)];
  const cells = flatCells(sc, two); assert.equal(cells.length, 2, 'два прямоугольника с общей стороной — две грани, не одна большая');
  const outer = [one[0]!, two[4]!, two[5]!, two[6]!, one[2]!, one[3]!];
  assert.equal(flatCells(sc, outer).length, 2, 'выбран внешний контур — общая сторона внутри режет его');
  sc.line(a, c); assert.equal(flatCells(sc, one).length, 2, 'диагональ внутри — два треугольника');
});

test('неплоская грань рисуется и выбирается треугольниками, плоская — целиком', () => {
  const flat: V3[] = [[0, 0, 0], [1000, 0, 0], [1000, 0, 1000], [0, 0, 1000]];
  assert.equal(pieces(flat).length, 1);
  const bentL: V3[] = [[0, 0, 0], [2000, 0, 0], [2000, 500, 0], [2000, 500, 300], [0, 500, 300], [0, 500, 0]];
  const t = pieces(bentL); assert.equal(t.length, 4); assert.ok(t.every(x => x.length === 3));
});

test('узел на чужой линии — в линии (106): ребро, проведённое поверх узла, делится в нём; стены по обе стороны его знают; двойная линия — одна', () => {
  const sc = new Scene();
  // две стены углом: передняя (y = 0) и правая (x = 1000), высота 1000; ребро угла у каждой — своя линия (как нарисовано заново)
  const p0 = sc.node([0, 0, 0]), p1 = sc.node([1000, 0, 0]), p2 = sc.node([1000, 0, 1000]), p3 = sc.node([0, 0, 1000]);
  const r1 = sc.node([1000, 800, 0]), r2 = sc.node([1000, 800, 1000]);
  sc.line(p0, p1); sc.line(p1, p2); sc.line(p2, p3); sc.line(p3, p0); sc.line(p1, r1); sc.line(r1, r2); sc.line(r2, p2);
  sc.faces.set('F', { id: 'F', loop: [p0, p1, p2, p3], inner: [] }); sc.faces.set('R', { id: 'R', loop: [p1, r1, r2, p2], inner: [] });
  // балка: узел на ребре угла (на 700) и линия от него по правой стене — ребро угла не разрезано
  const b = sc.node([1000, 0, 700]), c = sc.node([1000, 100, 700]); sc.line(b, c);
  assert.equal(seatOnLines(sc).cuts, 1);
  assert.ok(sc.faces.get('F')!.loop.includes(b) && sc.faces.get('R')!.loop.includes(b), 'и передняя, и правая стена получили узел');
  const keys = [...sc.lines.values()].map(l => [l.a, l.b].sort().join('|')); assert.equal(new Set(keys).size, keys.length, 'двойных линий нет');
  // точка образмерки (без своих линий) на линии — не трогает
  const m = sc.node([500, 0, 0]); const before = sc.lines.size; assert.equal(seatOnLines(sc).cuts, 0); assert.equal(sc.lines.size, before); void m;
});
