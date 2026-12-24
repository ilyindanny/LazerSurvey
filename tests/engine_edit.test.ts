// Движок: точки на рёбрах, связи прилипания, правки чертежа (линия между узлами, удаление линии), вид от нуля, DXF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteLine } from '../src/engine/edit.ts';
import { exportDxf3d } from '../src/engine/dxf3d.ts';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { fromProjection, fromView, laserInView, toProjection, toView, viewFrame } from '../src/engine/view.ts';
import type { V3 } from '../src/engine/vec.ts';
import { box, dist, near, nearV, wall } from './engine_util.ts';

test('точка на ребре остаётся на прямой, когда конец ребра уезжает, и едет с ним своей долей (резина)', () => {
  const { s, W, BL, BR, TR, TL } = wall(); const ML = s.pointOnFace(W, 0, 1200);   // на левом ребре, ближе к TL
  assert.ok(s.rels.some(r => r.kind === 'on' && r.a === ML));
  for (const [n, p] of [[BL, [1000, -1000, 0]], [BR, [1000, 1000, 0]], [TL, [1000, -1000, 2100]], [TR, [1000, 1400, 2000]]] as const) for (let a = 0; a < 3; a++) s.coord(n, a as 0 | 1 | 2, p[a]!);
  const { scene } = solve(s);
  near(scene.p(ML)[0], 1000, 1e-3, 'b'); near(scene.p(ML)[1], -1000, 1e-3, 'g'); near(scene.p(ML)[2], 1200 * 2100 / 2000, 1e-3, 'на своей доле ребра: 1200 из 2000 → из 2100');
});

test('точка на ребре, замеренная вдоль ребра, держит свою вертикаль: что за ней — едет целиком, до луча — тянется, за лучом стоит', () => {
  const { s, W, BL, BR, TR, TL } = wall(); const M = s.pointOnFace(W, 1500, 0); s.coord(M, 1, 750);   // g 500 → 750
  const mid = s.pointOnFace(W, 1250, 1000), far = s.pointOnFace(W, 1800, 1500);                     // на стене: g 250 и 800
  const { scene } = solve(s);
  nearV(scene.p(M), [1000, 750, 0], 1e-9, 'M');
  for (const id of [BR, TR]) nearV(scene.p(id), [1000, 1250, s.p(id)[2]], 1e-9, `${id}: +250`);
  for (const id of [BL, TL]) nearV(scene.p(id), s.p(id), 1e-9, `${id} за лучом стоит`);
  near(scene.p(mid)[1], 375, 1e-9, 'между лучом и срезом — пропорционально: 250 → 375');
  near(scene.p(far)[1], 1050, 1e-9, 'за срезом — целиком: +250');
});

test('связи прилипания: одна вертикаль и один уровень держатся; сдвиг рукой связь снимает', () => {
  const s = new Scene(); const W1 = s.wall([1000, -1000], [1000, 0], 2000); const W2 = s.wall([700, 300], [700, 1300], 2000);
  const a = s.faces.get(W1)!.loop[2]!, b = s.faces.get(W2)!.loop[3]!;            // верх правый первой, верх левый второй
  s.relate('level', a, b);
  s.coord(s.faces.get(W1)!.loop[0]!, 2, 0); s.coord(a, 2, 2080);
  let r = solve(s); near(r.scene.p(b)[2], 2080, 0.01, 'тот же уровень');
  const s2 = s.clone(); s2.moveNode(b, [700, 300, 1990]); assert.equal(s2.rels.length, 0, 'связь снята');
  r = solve(s2); near(r.scene.p(b)[2], 1990, 0.01, 'без связи стоит');
  const s3 = new Scene(); const P = s3.node([800, -500, 0]), Q = s3.node([800, -500, 1500]); s3.lineBetween(P, Q);
  const R0 = s3.node([400, 200, 0]), R1 = s3.node([800, -500, 300]); s3.lineBetween(R0, R1); s3.relate('vertical', R1, P);
  s3.coord(P, 0, 850); s3.coord(P, 1, -520);
  r = solve(s3); near(r.scene.p(R1)[0], 850, 0.01, 'вертикаль b'); near(r.scene.p(R1)[1], -520, 0.01, 'вертикаль g');
});

test('линия между двумя узлами в 3D: живёт своей плитой — длину держит, за концом едет', () => {
  const { s, W, BL } = wall(); const far = s.node([400, -600, 900]); const top = s.faces.get(W)!.loop[3]!;
  const l = s.lineBetween(top, far); assert.ok(s.lines.has(l));
  s.coord(BL, 0, 1100);
  const { scene } = solve(s);
  near(dist(scene.p(top), scene.p(far)), dist(s.p(top), s.p(far)), 0.05, 'длина'); near(scene.p(far)[0], 500, 0.05, 'едет со стеной');
});

test('удаление линии: грань с этим ребром перестаёт быть гранью, приклеенное к ней становится свободным; линию объекта не удалить', () => {
  const { s, W, BL, BR } = wall(); const win = s.boxOnFace(W, 700, 800, [600, 100, 800]);
  const edge = [...s.lines.values()].find(l => (l.a === BL && l.b === BR) || (l.a === BR && l.b === BL))!.id;
  const r = deleteLine(s, edge);
  assert.ok(r.ok); assert.deepEqual(r.facesRemoved, [W]); assert.ok(!s.faces.has(W)); assert.equal(s.objs.get(win)!.attach, undefined);
  assert.ok(!deleteLine(s, s.objs.get(win)!.lines[0]!).ok);
  s.coord(BL, 0, 1100); const out = solve(s);                                        // чертёж без грани считается
  assert.deepEqual(out.report.problems, []); near(box(out.scene, win).lo[0], 900, 1e-3, 'окно стоит');
});

test('вид от нуля: ноль в начале, фронт по x; после пересчёта вид и лазер стоят (074)', () => {
  const { s, BL, BR } = wall(); s.zero = { at: [...s.p(BL)] as V3, angle: 0 };   // фронт по x: от BL к BR
  const f0 = viewFrame(s); nearV(toView(f0, s.p(BL)), [0, 0, 0], 1e-9, 'ноль'); nearV(toView(f0, s.p(BR)), [2000, 0, 0], 1e-9, 'фронт по x');
  const q: V3 = [123, -45, 678]; nearV(fromView(f0, toView(f0, q)), q, 1e-9, 'туда-обратно');
  s.coord(BL, 0, 1100); s.coord(BL, 1, -950);
  const { scene } = solve(s); const f1 = viewFrame(scene);
  nearV(laserInView(f1), laserInView(f0), 0, 'лазер стоит'); near(dist(scene.p(BL), [1100, -950, s.p(BL)[2]]), 0, 1e-9, 'угол по числам');
});

test('проекции для правки: фронт, план, по линии — точка туда и обратно, глубина остаётся', () => {
  const { s } = wall(); s.zero = { at: [1000, -1000, 0], angle: 0 }; const f = viewFrame(s);
  const diag = s.lineBetween(s.node([500, 0, 0]), s.node([900, 400, 0]));
  const p: V3 = [950, 120, 1333];
  for (const pr of ['front', 'top', { line: diag }] as const) {
    const uv = toProjection(s, f, pr, p); nearV(fromProjection(s, f, pr, uv, p), p, 1e-9, JSON.stringify(pr));
  }
  const moved = fromProjection(s, f, 'front', [500, 900], p); near(moved[0], p[0], 1e-9, 'глубина фронта сохранена');
});

test('DXF: трёхмерные линии, грани (многоугольник — треугольниками), точки замеров, лазер; координаты вида', () => {
  const s = new Scene(); s.room([[300, -1500], [1500, -1500], [1500, 0], [900, 0], [900, 1500], [300, 1500]], 2600, { floor: true });
  const w = [...s.faces.keys()][0]!; const P = s.pointOnFace(w, 300, 1000); s.coord(P, 2, 1000);
  const { text, counts } = exportDxf3d(s);
  assert.ok(text.startsWith('0\nSECTION\n2\nHEADER')); assert.ok(text.trimEnd().endsWith('EOF'));
  assert.equal(counts.lines, s.lines.size); assert.equal(counts.points, 1);
  // каждая грань — один объект: стены-четырёхугольники — 3DFACE, и та, на которой точка (плоская — точка формы не
  // меняет, решение 066; точка — отдельно, POINT); пол-шестиугольник — сетью
  assert.equal(counts.faces, s.faces.size);
  assert.equal(text.split('\n0\n3DFACE\n').length - 1, 6); assert.equal(text.split('\n0\nPOLYLINE\n').length - 1, 1);
  const bent = s.clone(); const P0 = bent.faces.get(w)!.loop.map(id => bent.p(id)), nrm = [P0[1]![1]! - P0[0]![1]!, P0[0]![0]! - P0[1]![0]!, 0], L = Math.hypot(nrm[0]!, nrm[1]!);
  bent.p(P).splice(0, 3, ...bent.p(P).map((v, k) => v + (nrm[k]! / L) * 30));   // точку вдавили на 30 мм — стена гнётся через неё
  const tb = exportDxf3d(bent).text; assert.equal(tb.split('\n0\nPOLYLINE\n').length - 1, 2, 'гнутая через точку стена — сетью');
  assert.ok(text.includes('\n8\nLASER\n'));
  const f = viewFrame(s); const v = toView(f, s.p(P)); assert.ok(text.includes(`10\n${v[0].toFixed(3)}\n20\n${(-v[1]).toFixed(3)}\n30\n${v[2].toFixed(3)}`), 'точка: X вдоль, Y вглубь (−y вида), Z высота');
});

test('DXF без зеркала: X вдоль, Y вглубь, Z вверх — правая тройка, как в AutoCAD (план — фронт наверху, «спереди» — от лазера)', () => {
  // фронт — на 1000 впереди лазера, правая стена справа; в DXF фронт должен быть при Y > 0, правая стена — при X > 0
  const s = new Scene(); s.zero = { at: [1000, 0, 0], angle: 0 };
  const f = viewFrame(s); const front = s.node(fromView(f, [0, -800, 0])), right = s.node(fromView(f, [600, 0, 0])); s.line(front, right);
  const t = exportDxf3d(s, f).text; const vals = t.split('\nLINE\n8\nARCH\n')[1]!.split('\n');
  const c = (code: number) => Number(vals[vals.indexOf(String(code)) + 1]);
  assert.equal(c(20), 800, 'точка на 800 вглубь (к фронту) — Y = +800'); assert.equal(c(11), 600, 'справа — X > 0');
  // тройка правая: вдоль × вглубь = вверх
  const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0]; assert.deepEqual([X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]], [0, 0, 1]);
});

test('DXF: плоский четырёхугольник — 3DFACE, неплоский — одной сетью из двух треугольников с невидимой диагональю', () => {
  const mk = (dx: number) => { const s = new Scene(); s.zero = { at: [1000, 0, 0], angle: 0 };
    s.face([s.node([0, 0, 0]), s.node([0, 1000, 0]), s.node([0, 1000, 1000]), s.node([dx, 0, 1000])]); return exportDxf3d(s); };
  const flat = mk(0); assert.equal(flat.counts.faces, 1); assert.ok(flat.text.includes('\n0\n3DFACE\n'));
  const bent = mk(5); assert.equal(bent.counts.faces, 1); assert.ok(!bent.text.includes('3DFACE'));
  assert.ok(bent.text.includes('\n0\nPOLYLINE\n') && bent.text.includes('\n70\n64\n') && bent.text.includes('\n72\n2\n'), 'сеть: 4 вершины, 2 треугольника');
  assert.equal(bent.text.match(/\n7[123]\n-\d+\n/g)?.length, 2, 'диагональ невидима с обеих сторон, края видны');
});
