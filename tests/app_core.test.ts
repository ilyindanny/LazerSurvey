// Приложение: камера видов, прилипание, выбор под курсором, документ зоны и отмена, удаление узла.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basis, fit, hint3d, lookTurn, project, turnAlong, unproject, zoomAt, type Cam, type Turn } from '../src/app/camera.ts';
import { History, newScene, newZone, pruneWalls, setWallHeight, wallRegular, zoneFromText, zoneToText, type WallRec } from '../src/app/doc.ts';
import { fillLoop, loopOf, wallSegment } from '../src/app/tools.ts';
import { pick, pickFace, snapPoint } from '../src/app/snap.ts';
import { deleteFace, deleteNode } from '../src/engine/edit.ts';
import { Scene } from '../src/engine/scene.ts';
import { toView, viewFrame } from '../src/engine/view.ts';
import type { V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

const STD: Turn = { yaw: -0.5, pitch: 0.4 }, TOP: Turn = { yaw: 0, pitch: Math.PI / 2 }, FRONT: Turn = { yaw: 0, pitch: 0 };
const cam = (t: Turn, extra: Partial<Cam> = {}): Cam => ({ ...t, s: 0.1, cx: 400, cy: 300, ...extra });

test('камера: одна на все виды; экран → вид → экран без потерь; сверху фронт наверху, спереди высота вверх, по линии — со стороны лазера', () => {
  const sc = newScene(); const a = sc.node([1000, -800, 0]), b = sc.node([1300, 900, 0]); const l = sc.line(a, b);
  const f = viewFrame(sc); const line = lookTurn({ kind: 'line', id: l }, sc, f, STD)!.turn;
  for (const [name, t] of [['top', TOP], ['front', FRONT], ['line', line], ['3d', STD]] as const) {
    const c = cam(t); const B = basis(c);
    const q: V3 = [123, -456, 789]; const s = project(c, B, q);
    nearV(unproject(c, B, s.x, s.y, s.d), q, 1e-9, name);
  }
  nearV(basis(lookTurn({ kind: 'top' }, sc, f, STD)!.turn).f, [0, 0, -1], 1e-12, 'сверху — вниз');
  const top = basis(TOP), front = basis(FRONT);
  assert.ok(project(cam(TOP), top, toView(f, [1000, 0, 0])).y < project(cam(TOP), top, toView(f, [0, 0, 0])).y, 'сверху: фронт (дальше от лазера) выше на экране');
  assert.ok(project(cam(FRONT), front, [0, 0, 2000]).y < project(cam(FRONT), front, [0, 0, 0]).y, 'спереди: высота вверх');
  const Bl = basis(line); const laser = toView(f, [0, 0, 0]);
  assert.ok(project(cam(line), Bl, laser).d < project(cam(line), Bl, toView(f, sc.p(a))).d, 'лазер ближе к зрителю, чем линия');
  near(Bl.u[2], 1, 1e-9, 'по линии высота вверх');
  for (const t of [TOP, FRONT, line, STD]) { const back = turnAlong(basis(t).f); nearV(basis(back).f, basis(t).f, 1e-9, 'поворот по направлению взгляда'); }
});

test('по линии через сам лазер: куда бы ни шла линия, вид один — с той стороны, откуда смотрит обычный 3D', () => {
  // как в чертеже автора: верх и низ стены в плоскости нуля, лазер ещё в нуле, весь чертёж в той же плоскости
  const sc = newScene(); const p = (x: number, z: number) => sc.node(fromViewPt(viewFrame(sc), [x, 0, z]));
  const lo = sc.line(p(1000, 0), p(2000, 0)), hi = sc.line(p(2000, 900), p(1000, 900));
  const f = viewFrame(sc);
  const a = basis(lookTurn({ kind: 'line', id: lo }, sc, f, STD)!.turn), b = basis(lookTurn({ kind: 'line', id: hi }, sc, f, STD)!.turn);
  nearV(a.f, b.f, 1e-9, 'нижняя и верхняя — один вид'); nearV(a.f, [0, -1, 0], 1e-9, 'как спереди');
});

test('из плоского вида в 3D: тот же взгляд, чуть подкрученный к обычному 3D', () => {
  const side: Turn = { yaw: Math.PI / 2, pitch: 0 };
  for (const t of [TOP, FRONT, side]) {
    const h = hint3d(t, STD, 0.3); const ang = Math.acos(Math.min(1, basis(h).f.reduce((s, v, i) => s + v * basis(t).f[i]!, 0)));
    assert.ok(ang > 0.05 && ang < 0.6, `подкрутка заметная, но небольшая: ${ang.toFixed(2)} рад`);
  }
  nearV(basis(hint3d(FRONT, STD, 1)).f, basis(STD).f, 1e-9, 'вся доля пути — обычный 3D');
  nearV(basis(hint3d(FRONT, STD, 0)).f, basis(FRONT).f, 1e-9, 'нулевая — без поворота');
});

test('камера: приближение к курсору не сдвигает точку под курсором; кадрирование вмещает чертёж', () => {
  const sc = newScene(); const f = viewFrame(sc); const c = cam(TOP); const B = basis(c);
  const q = unproject(c, B, 250, 180, 0); zoomAt(c, 2.5, 250, 180); const s = project(c, B, q); near(s.x, 250, 1e-9, 'x'); near(s.y, 180, 1e-9, 'y');
  const qs: V3[] = [[-3000, -2000, 0], [4000, 1500, 0]]; fit(c, B, qs, 0, 0, 800, 600);
  for (const v of qs) { const p = project(c, B, v); assert.ok(p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 600); }
});

test('прилипание: к узлу, к ортогонали от предыдущего, к шагу сетки; в 3D — только к узлам', () => {
  const c = cam(TOP, { s: 0.2 }); const B = basis(c);
  const nodes = [{ id: 'a', q: [1000, -500, 0] as V3 }, { id: 'b', q: [1000, -500, 2000] as V3 }];
  const at = (q: V3) => project(c, B, q);
  // узлы друг над другом: берётся тот, что ближе к рабочей плоскости (у пола — нижний)
  const s0 = at(nodes[0]!.q); assert.equal(snapPoint(c, B, nodes, s0.x + 3, s0.y, 0, { step: 100, nodePx: 12, orthoPx: 8, grid: true })!.node, 'a');
  assert.equal(snapPoint(c, B, nodes, s0.x + 3, s0.y, -2000, { step: 100, nodePx: 12, orthoPx: 8, grid: true })!.node, 'b');
  const g = snapPoint(c, B, nodes, at([1234, -2567, 0]).x, at([1234, -2567, 0]).y, 0, { step: 100, nodePx: 12, orthoPx: 8, grid: true })!;
  nearV(g.q, [1200, -2600, 0], 1e-9, 'сетка'); assert.equal(g.kind, 'grid');
  const o = snapPoint(c, B, [], at([1730, -2567, 0]).x, at([1730, -2567, 0]).y, 0, { prev: [1712, 0, 0], step: 100, nodePx: 12, orthoPx: 8, grid: true })!;
  near(o.q[0], 1712, 1e-9, 'по ортогонали от предыдущего'); assert.equal(o.kind, 'ortho');
  assert.equal(snapPoint(cam(STD), basis(STD), nodes, 10, 10, 0, { step: 100, nodePx: 12, orthoPx: 8, grid: false }), null);
});

test('выбор под курсором: узел важнее линии, линия — по расстоянию до отрезка', () => {
  const c = cam(FRONT); const B = basis(c);
  const nodes = [{ id: 'n1', q: [0, 0, 0] as V3 }, { id: 'n2', q: [2000, 0, 0] as V3 }];
  const segs = [{ id: 'l1', a: nodes[0]!.q, b: nodes[1]!.q }];
  const p0 = project(c, B, nodes[0]!.q), pm = project(c, B, [1000, 0, 0]);
  assert.deepEqual(pick(c, B, nodes, segs, p0.x + 2, p0.y), { kind: 'node', id: 'n1' });
  assert.deepEqual(pick(c, B, nodes, segs, pm.x, pm.y + 4), { kind: 'line', id: 'l1' });
  assert.equal(pick(c, B, nodes, segs, pm.x, pm.y + 40), null);
});

test('документ зоны: туда-обратно без потерь (со стенами); старый или чужой формат — пустая зона; отмена и возврат', () => {
  const z = newZone(); const sc = z.sc; const a = sc.node([1, 2, 3]); const b = sc.node([4, 5, 6]); sc.line(a, b);
  const w = { id: 'w1', bottom: [], top: [], faces: [], height: 2900, closed: false }; wallSegment(sc, w, sc.node([1000, 0, 0]), sc.node([1000, 2000, 0])); z.walls.push(w);
  const t = zoneToText(z); const back = zoneFromText(t)!;
  assert.equal(zoneToText(back), t); assert.equal(back.sc.zero!.node, 'zero'); assert.equal(back.walls[0]!.height, 2900);
  assert.equal(zoneFromText('{"walls":[]}'), null); assert.equal(zoneFromText('мусор'), null); assert.equal(zoneFromText(null), null);
  const h = new History(); h.push('A'); h.push('B');
  assert.equal(h.undo('C'), 'B'); assert.equal(h.undo('B'), 'A'); assert.equal(h.undo('A'), null);
  assert.equal(h.redo('A'), 'B'); assert.ok(h.canRedo); h.push('X'); assert.ok(!h.canRedo, 'новая правка стирает возврат');
});

test('стена: змейка на плане поднимается на высоту, отрезки делят узлы, замыкается; поднять целиком; дёрнули узел — уже не стена', () => {
  const sc = newScene(); const w = { id: 'w1', bottom: [] as string[], top: [] as string[], faces: [] as string[], height: 2900, closed: false };
  const p = [[1000, -1000], [1000, 1000], [300, 1000], [300, -1000]].map(([b, g]) => sc.node([b!, g!, 0]));
  for (let i = 0; i < 3; i++) { sc.line(p[i]!, p[i + 1]!); wallSegment(sc, w, p[i]!, p[i + 1]!); }
  assert.equal(w.faces.length, 3); assert.ok(wallRegular(sc, w));
  sc.line(p[3]!, p[0]!); wallSegment(sc, w, p[3]!, p[0]!);
  assert.ok(w.closed); assert.equal(w.faces.length, 4); assert.equal(sc.nodes.size, 1 + 8, 'ноль и 8 углов: отрезки делят узлы');
  assert.equal(sc.lines.size, 12, 'низ, верх и вертикали — по 4'); assert.ok(wallRegular(sc, w));
  setWallHeight(sc, w, 3000); for (const t of w.top) near(sc.p(t)[2], 3000, 1e-9, 'верх'); assert.ok(wallRegular(sc, w));
  sc.moveNode(w.top[1]!, [1000, 1000, 2950]); assert.ok(!wallRegular(sc, w), 'дёрнули узел — уже не ровная стена');
});

test('затянуть в грань: выбранные линии — один замкнутый обход; незамкнутое и развилки — нет; повторно та же грань не появляется', () => {
  const sc = newScene(); const p = [[0, 0, 0], [0, 1000, 0], [0, 1000, 1000], [0, 0, 1000]].map(v => sc.node(v as V3));
  const ls = [0, 1, 2, 3].map(i => sc.line(p[i]!, p[(i + 1) % 4]!));
  const loop = loopOf(sc, [ls[2]!, ls[0]!, ls[3]!, ls[1]!])!; assert.equal(loop.length, 4);
  assert.equal(loopOf(sc, ls.slice(0, 3)), null, 'незамкнутое');
  const extra = sc.line(p[0]!, sc.node([500, 0, 0])); assert.equal(loopOf(sc, [...ls, extra]), null, 'развилка');
  const f = fillLoop(sc, loop)!; assert.ok(sc.faces.has(f)); assert.equal(sc.lines.size, 5, 'грань легла на те же линии');
  assert.equal(fillLoop(sc, [...loop].reverse()), null, 'вторая такая же грань не появляется');
});

test('удаление узла: уносит его линии, грань с этим ребром, связи и замеры; ноль и узел объекта не удаляются', () => {
  const sc = new Scene(); const W = sc.wall([1000, -1000], [1000, 1000], 2000); const [BL, BR] = sc.faces.get(W)!.loop as [string, string];
  const P = sc.pointOnFace(W, 500, 500); sc.coord(BL, 0, 1100); sc.vector(BL, P, 1, 500);
  const box = sc.box([500, 0, 0], [0, 1, 0], [-1, 0, 0], [100, 100, 100]); sc.zero = { node: BR, dir: BR };
  assert.ok(deleteNode(sc, BL).ok);
  assert.ok(!sc.faces.has(W)); assert.equal([...sc.lines.values()].filter(l => l.a === BL || l.b === BL).length, 0); assert.equal(sc.meas.length, 0);
  assert.ok(!deleteNode(sc, BR).ok, 'ноль'); assert.ok(!deleteNode(sc, sc.objs.get(box)!.nodes[0]!).ok, 'узел объекта');
});

test('грань: вид прямо на грань изнутри (и когда стена идёт через ноль), горизонтальная — как сверху; выбор ближней; удаление оставляет линии', () => {
  const sc = newScene(); const w = { id: 'w1', bottom: [] as string[], top: [] as string[], faces: [] as string[], height: 2900, closed: false };
  // комната в координатах вида: x 0..2000, y 0..1500 (к лазеру), передняя стена y=0 проходит через ноль
  const fr0 = viewFrame(sc); const at = (x: number, y: number) => sc.node(fromViewPt(fr0, [x, y, 0]));
  const p = [at(0, 0), at(2000, 0), at(2000, 1500), at(0, 1500)];
  for (let i = 0; i < 4; i++) { sc.line(p[i]!, p[(i + 1) % 4]!); wallSegment(sc, w, p[i]!, p[(i + 1) % 4]!); }
  const fr = viewFrame(sc); const centre: V3 = [1000, 750, 1450];
  for (const fid of w.faces) {
    const B = basis(lookTurn({ kind: 'face', id: fid }, sc, fr, STD)!.turn); const q0 = toView(fr, sc.p(sc.faces.get(fid)!.loop[0]!));
    assert.ok((centre[0] - q0[0]) * B.f[0] + (centre[1] - q0[1]) * B.f[1] < 0, `на ${fid} смотрим изнутри`);
    near(B.u[2], 1, 1e-9, 'высота вверх');
  }
  const floor = fillLoop(sc, p)!;
  const Bf = basis(lookTurn({ kind: 'face', id: floor }, sc, fr, STD)!.turn); nearV(Bf.f, [0, 0, -1], 1e-9, 'пол — как сверху');
  // выбор спереди: без глаза лазера — ближняя к зрителю (задняя, y=1500); глазами лазера (он в нуле) — передняя, что перед ним
  const cam: Cam = { ...FRONT, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam);
  const faces = [...sc.faces.values()].map(f => ({ id: f.id, pts: f.loop.map(id => toView(fr, sc.p(id))) }));
  const yOf = (fid: string) => toView(fr, sc.p(sc.faces.get(fid)!.loop[0]!))[1];
  const m = project(cam, B, [1000, 0, 1000]);
  near(yOf(pickFace(cam, B, faces, m.x, m.y)!), 1500, 1e-6, 'ближняя к зрителю — задняя стена');
  const eye = toView(fr, [0, 0, 0])[0] * B.f[0] + toView(fr, [0, 0, 0])[1] * B.f[1] + toView(fr, [0, 0, 0])[2] * B.f[2];
  const got = pickFace(cam, B, faces, m.x, m.y, eye)!; near(yOf(got), 0, 1e-6, 'глазами лазера — передняя стена');
  const nl = sc.lines.size; assert.ok(deleteFace(sc, got)); assert.equal(sc.lines.size, nl, 'линии остались'); assert.ok(!sc.faces.has(got));
});

const fromViewPt = (f: ReturnType<typeof viewFrame>, q: V3): V3 => [0, 1, 2].map(a => f.origin[a]! + q[0] * f.x[a]! + q[1] * f.y[a]! + q[2] * f.z[a]!) as V3;

test('стена от стены: стык на той же высоте — общий и остаётся за старой; новая высота у новой — наклон на её первом отрезке', () => {
  const sc = newScene(); const rec = (id: string, h: number): WallRec => ({ id, bottom: [], top: [], faces: [], height: h, closed: false });
  const n = (x: number) => sc.node([x, 0, 0]); const a0 = n(1000), a1 = n(2000), b1 = n(3000), b2 = n(4000);
  const A = rec('A', 900); wallSegment(sc, A, a0, a1);
  const B = rec('B', 900); wallSegment(sc, B, a1, b1); wallSegment(sc, B, b1, b2);
  const walls = [A, B]; assert.equal(B.top[0], A.top[1], 'стык верха общий');
  setWallHeight(sc, B, 1200, walls);
  near(sc.p(A.top[1]!)[2], 900, 1e-9, 'стык остался на высоте старой стены');
  near(sc.p(B.top[1]!)[2], 1200, 1e-9, 'своя часть новой — на новой высоте');
  assert.equal(pruneWalls(sc, walls).length, 2, 'обе стены ровные: старая не тронута, у новой наклонный первый отрезок');
  setWallHeight(sc, A, 1000, walls); near(sc.p(B.top[0]!)[2], 1000, 1e-9, 'старая стена тянет свой стык');
  assert.equal(pruneWalls(sc, walls).length, 2);
  sc.moveNode(A.top[0]!, [1000, 0, 950]); assert.deepEqual(pruneWalls(sc, walls).map(w => w.id), [], 'сломали старую — стык переходит к новой, а он не на её высоте: обе стали линиями');
});
