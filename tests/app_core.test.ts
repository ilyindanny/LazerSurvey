// Приложение: камера видов, прилипание, выбор под курсором, документ зоны и отмена, удаление узла.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AXES, axisView, basis, fit, hint3d, lookCandidates, orthoView, project, spanOf, turnAlong, unproject, wheelPx, wheelZooms, zoomAt, type Cam, type Turn } from '../src/app/camera.ts';
import { History, newScene, newZone, pruneWalls, setWallHeight, wallRegular, zoneFromText, zoneToText, type WallRec } from '../src/app/doc.ts';
import { fillLoop, loopOf, wallSegment } from '../src/app/tools/ops.ts';
import { onScreen } from '../src/app/render.ts';
import { gridStep, pick, pickFace, pickList, snapPoint } from '../src/app/snap.ts';
import { deleteFace, deleteNode } from '../src/engine/edit.ts';
import { Scene } from '../src/engine/scene.ts';
import { toView, viewFrame } from '../src/engine/view.ts';
import type { V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

const STD: Turn = { yaw: -0.5, pitch: 0.4 }, TOP: Turn = { yaw: 0, pitch: Math.PI / 2 }, FRONT: Turn = { yaw: 0, pitch: 0 };
const cam = (t: Turn, extra: Partial<Cam> = {}): Cam => ({ ...t, s: 0.1, cx: 400, cy: 300, ...extra });

test('камера: одна на все виды; экран → вид → экран без потерь; сверху фронт наверху, спереди высота вверх', () => {
  const sc = newScene(); const a = sc.node([1000, -800, 0]), b = sc.node([1300, 900, 0]); const l = sc.line(a, b);
  const f = viewFrame(sc); const line = turnAlong([0.3, -1, 0]); void l;
  for (const [name, t] of [['top', TOP], ['front', FRONT], ['line', line], ['3d', STD]] as const) {
    const c = cam(t); const B = basis(c);
    const q: V3 = [123, -456, 789]; const s = project(c, B, q);
    nearV(unproject(c, B, s.x, s.y, s.d), q, 1e-9, name);
  }
  nearV(basis(AXES.top).f, [0, 0, -1], 1e-12, 'сверху — вниз');
  const top = basis(TOP), front = basis(FRONT);
  assert.ok(project(cam(TOP), top, toView(f, [1000, 0, 0])).y < project(cam(TOP), top, toView(f, [0, 0, 0])).y, 'сверху: фронт (дальше от лазера) выше на экране');
  assert.ok(project(cam(FRONT), front, [0, 0, 2000]).y < project(cam(FRONT), front, [0, 0, 0]).y, 'спереди: высота вверх');
  near(basis(line).u[2], 1, 1e-9, 'по линии высота вверх');
  for (const t of [TOP, FRONT, line, STD]) { const back = turnAlong(basis(t).f); nearV(basis(back).f, basis(t).f, 1e-9, 'поворот по направлению взгляда'); }
});

test('«Орто» без выбора: ближайший прямой вид вдоль осей, поворот выровнен к 90°', () => {
  const name = (t: Turn) => axisView(t).name;
  assert.equal(name(STD), 'Спереди'); assert.equal(name(TOP), 'Сверху');
  assert.equal(name({ yaw: 1.3, pitch: -1.0 }), 'Снизу'); assert.equal(name({ yaw: 2.9, pitch: 0.3 }), 'Сзади');
  assert.equal(name({ yaw: 1.5, pitch: 0.2 }), 'Слева'); assert.equal(name({ yaw: -1.4, pitch: 0.1 }), 'Справа');
  const v = axisView({ yaw: 1.3, pitch: -1.0 }).turn; near(v.yaw, Math.PI / 2, 1e-12, 'поворот к 90°'); near(v.pitch, -Math.PI / 2, 1e-12, 'снизу');
  nearV(basis(axisView({ yaw: 0.2, pitch: 0.3 }).turn).f, [0, -1, 0], 1e-12, 'спереди — от лазера на фронт');
});

test('«Орто» на линию (050): с той стороны, куда смотришь сейчас, наименьшим поворотом; направление линии роли не играет', () => {
  // как в чертеже автора: верх и низ стены, нарисованные в разные стороны; граней нет
  const lo: V3[] = [[1000, 0, 0], [2000, 0, 0]], hi: V3[] = [[2000, 0, 900], [1000, 0, 900]];
  const fOf = (S: V3[], from: Turn) => basis(orthoView(S, [], from).turn).f;
  nearV(fOf(lo, STD), fOf(hi, STD), 1e-9, 'нижняя и верхняя — один вид'); nearV(fOf(lo, STD), [0, -1, 0], 1e-9, 'из обычного 3D — спереди');
  nearV(fOf(lo, TOP), [0, -1, 0], 1e-9, 'с плана — вертикальная плоскость через линию (как стена): спереди');
  nearV(fOf([[0, 0, 0], [1000, 1000, 0]], TOP), [Math.SQRT1_2, -Math.SQRT1_2, 0], 1e-9, 'косая линия на плане — прямо на её стену');
  nearV(fOf(lo, { yaw: 3, pitch: 0.4 }), [0, 1, 0], 1e-9, 'смотришь сзади — сзади и покажет');
  // вертикальная линия без граней: ровно сбоку или спереди — что ближе, без косого вида
  const vert: V3[] = [[2000, -500, 0], [2000, -500, 2400]];
  nearV(fOf(vert, { yaw: -1.0, pitch: 0.3 }), [-1, 0, 0], 1e-9, 'больше смотришь справа — ровно справа'); assert.equal(orthoView(vert, [], { yaw: -1.0, pitch: 0.3 }).name, 'Справа');
  nearV(fOf(vert, { yaw: -0.4, pitch: 0.3 }), [0, -1, 0], 1e-9, 'больше спереди — ровно спереди');
  // та же линия на боковой стене: плоскость стены и берётся, даже если смотришь больше спереди
  const side = { n: [1, 0, 0] as V3, p: [2000, 0, 0] as V3 };
  nearV(basis(orthoView(vert, [side], { yaw: -0.4, pitch: 0.3 }).turn).f, [-1, 0, 0], 1e-9, 'линия на стене — вид на стену');
});

test('«Орто» (050): выбранное после поворота лежит плоско, поворот наименьший, вертикаль вверх, второй раз — то же', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const sets: V3[][] = [
    [], [[100, 200, 300]], [[0, 0, 0], [1000, 0, 0]], [[0, 0, 0], [0, 0, 2000]], [[0, 0, 0], [700, 700, 0]], [[0, 0, 0], [1000, 0, 500]],
    [[0, 0, 0], [1000, 0, 0], [1000, 0, 2000], [0, 0, 2000]], [[0, 0, 0], [0, 800, 0], [0, 800, 900]], [[0, 0, 0], [1000, 0, 0], [0, 1000, 0], [0, 0, 1000]],
    [[0, 0, 0], [1000, 1000, 0], [1000, 1000, 2000]],
  ];
  for (let k = 0; k < 300; k++) {
    const S = sets[k % sets.length]!, from: Turn = { yaw: rnd() * Math.PI, pitch: rnd() * Math.PI / 2 };
    const v = orthoView(S, [], from), B = basis(v.turn), f0 = basis(from).f, cands = lookCandidates(S, []);
    const best = Math.max(...cands.map(c => c[0] * f0[0] + c[1] * f0[1] + c[2] * f0[2]));
    near(B.f[0] * f0[0] + B.f[1] * f0[1] + B.f[2] * f0[2], best, 1e-9, 'наименьший поворот: ближайший к взгляду из возможных');
    if (S.length && spanOf(S).rank < 3) { const d = S.map(q => q[0] * B.f[0] + q[1] * B.f[1] + q[2] * B.f[2]); assert.ok(Math.max(...d) - Math.min(...d) <= 0.5, 'выбранное лежит плоско'); }
    if (Math.abs(B.f[2]) < 0.999) { assert.ok(B.u[2] > 0, 'вертикаль вверх'); near(B.r[2], 0, 1e-9, 'горизонталь — по горизонтали'); }
    const again = orthoView(S, [], v.turn); nearV(basis(again.turn).f, B.f, 1e-9, 'второй раз — тот же вид');
  }
  assert.equal(spanOf([]).rank, 0); assert.equal(spanOf([[0, 0, 0], [0, 0, 0.3]]).rank, 0); assert.equal(spanOf([[0, 0, 0], [5, 0, 0], [10, 0, 0.2]]).rank, 1);
  assert.equal(spanOf([[0, 0, 0], [5, 0, 0], [0, 5, 0]]).rank, 2); assert.equal(spanOf([[0, 0, 0], [5, 0, 0], [0, 5, 0], [0, 0, 5]]).rank, 3);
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
  const c = cam(TOP); const B = basis(c);
  const q = unproject(c, B, 250, 180, 0); zoomAt(c, 2.5, 250, 180); const s = project(c, B, q); near(s.x, 250, 1e-9, 'x'); near(s.y, 180, 1e-9, 'y');
  const qs: V3[] = [[-3000, -2000, 0], [4000, 1500, 0]]; fit(c, B, qs, 0, 0, 800, 600);
  for (const v of qs) { const p = project(c, B, v); assert.ok(p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 600); }
});

test('прилипание: к узлу, к ортогонали от предыдущего, к шагу сетки; в 3D — только к узлам', () => {
  const c = cam(TOP, { s: 0.2 }); const B = basis(c);
  const nodes = [{ id: 'a', q: [1000, -500, 0] as V3 }, { id: 'b', q: [1000, -500, 2000] as V3 }];
  const at = (q: V3) => project(c, B, q);
  // узлы друг над другом: берётся тот, что ближе к рабочей плоскости (у пола — нижний)
  const s0 = at(nodes[0]!.q); assert.equal(snapPoint(c, B, nodes, s0.x + 3, s0.y, 0, { refs: [], step: 100, nodePx: 12, trackPx: 8, grid: true })!.node, 'a');
  assert.equal(snapPoint(c, B, nodes, s0.x + 3, s0.y, -2000, { refs: [], step: 100, nodePx: 12, trackPx: 8, grid: true })!.node, 'b');
  const g = snapPoint(c, B, nodes, at([1234, -2567, 0]).x, at([1234, -2567, 0]).y, 0, { refs: [], step: 100, nodePx: 12, trackPx: 8, grid: true })!;
  nearV(g.q, [1200, -2600, 0], 1e-9, 'сетка'); assert.equal(g.kind, 'grid');
  const o = snapPoint(c, B, [], at([1730, -2567, 0]).x, at([1730, -2567, 0]).y, 0, { refs: [[1712, 0, 0]], step: 100, nodePx: 12, trackPx: 8, grid: true })!;
  near(o.q[0], 1712, 1e-9, 'по ортогонали от предыдущего'); assert.equal(o.kind, 'track');
  assert.equal(snapPoint(cam(STD), basis(STD), nodes, 10, 10, 0, { refs: [], step: 100, nodePx: 12, trackPx: 8, grid: false }), null);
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
  assert.equal(zoneToText(back), t); assert.deepEqual(back.sc.zero, z.sc.zero); assert.equal(back.walls[0]!.height, 2900);
  assert.equal(zoneFromText('{"walls":[]}'), null); assert.equal(zoneFromText('мусор'), null); assert.equal(zoneFromText(null), null);
  const h = new History(); h.push('A'); h.push('B');
  assert.equal(h.undo('C'), 'B'); assert.equal(h.undo('B'), 'A'); assert.equal(h.undo('A'), null);
  assert.equal(h.redo('A'), 'B'); assert.ok(h.canRedo); h.push('X'); assert.ok(!h.canRedo, 'новая правка стирает возврат');
});

test('лазер в зоне: у нового чертежа стоит над нулём на высоте горизонта; зона, записанная до лазера, открывается с ним же, чертёж на месте', () => {
  const z = newZone(); nearV(toView(viewFrame(z.sc), [0, 0, 0]), [0, 0, 130], 1e-9, 'лазер над нулём');
  // зона до лазера: система лазера совпадала с нулём (лазер стоял в нуле на полу), записи о лазере нет
  // (и ноль тогда был узлом чертежа — до 069: знак встаёт на его место, узел остаётся, если на нём что-то есть)
  const old = new Scene(); const o = old.node([0, 0, 0], 'zero'); old.zero = { at: [0, 0, 0], angle: 0 }; const a = old.node([1000, -800, 0]); old.line(o, a);
  const d = JSON.parse(JSON.stringify({ format: 'laser-survey-zone', version: 1, scene: old.toJSON(), walls: [] })); delete d.scene.laser; d.scene.zero = { node: 'zero', dir: 'zero' };
  const back = zoneFromText(JSON.stringify(d))!, f = viewFrame(back.sc);
  nearV(toView(f, [0, 0, 0]), [0, 0, 130], 1e-9, 'лазер поднят на высоту по умолчанию');
  nearV(toView(f, back.sc.p(a)), toView(viewFrame(old), old.p(a)), 1e-9, 'узел в виде там же, где был');
  assert.ok(back.sc.nodes.has('zero'), 'бывший узел нуля с линией — обычная точка');
});

test('зона до 069: ноль был узлом — знак встаёт на его место; узел, на котором ничего нет, уходит (069)', () => {
  const old = new Scene(); old.node([500, 300, 0], 'zero'); const a = old.node([1500, -800, 0]), b = old.node([2500, -800, 0]); old.line(a, b);
  const d = JSON.parse(JSON.stringify({ format: 'laser-survey-zone', version: 1, scene: old.toJSON(), walls: [] })); d.scene.zero = { node: 'zero', dir: 'zero', angle: 0.25 };
  const back = zoneFromText(JSON.stringify(d))!;
  assert.deepEqual(back.sc.zero, { at: [500, 300, 0], angle: 0.25 }); assert.ok(!back.sc.nodes.has('zero'), 'пустой узел нуля ушёл');
  assert.equal(back.sc.nodes.size, 2);
});

test('стена: змейка на плане поднимается на высоту, отрезки делят узлы, замыкается; поднять целиком; дёрнули узел — уже не стена', () => {
  const sc = newScene(); const w = { id: 'w1', bottom: [] as string[], top: [] as string[], faces: [] as string[], height: 2900, closed: false };
  const p = [[1000, -1000], [1000, 1000], [300, 1000], [300, -1000]].map(([b, g]) => sc.node([b!, g!, 0]));
  for (let i = 0; i < 3; i++) { sc.line(p[i]!, p[i + 1]!); wallSegment(sc, w, p[i]!, p[i + 1]!); }
  assert.equal(w.faces.length, 3); assert.ok(wallRegular(sc, w));
  sc.line(p[3]!, p[0]!); wallSegment(sc, w, p[3]!, p[0]!);
  assert.ok(w.closed); assert.equal(w.faces.length, 4); assert.equal(sc.nodes.size, 8, '8 углов: отрезки делят узлы (ноль — знак, не узел)');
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

test('удаление узла: уносит его линии, грань с этим ребром, связи и замеры (069); узел объекта не удаляется', () => {
  const sc = new Scene(); const W = sc.wall([1000, -1000], [1000, 1000], 2000); const [BL, BR] = sc.faces.get(W)!.loop as [string, string];
  const P = sc.pointOnFace(W, 500, 500); sc.coord(BL, 0, 1100); sc.vector(BL, P, 1, 500); sc.coord(BR, 0, 1000);
  const box = sc.box([500, 0, 0], [0, 1, 0], [-1, 0, 0], [100, 100, 100]);
  assert.ok(deleteNode(sc, BL).ok);
  assert.ok(!sc.faces.has(W)); assert.equal([...sc.lines.values()].filter(l => l.a === BL || l.b === BL).length, 0);
  assert.deepEqual(sc.meas.map(m => m.kind === 'coord' && m.node), [BR], 'ушли замеры точки (и вектор от неё), чужие — на месте');
  assert.ok(!deleteNode(sc, sc.objs.get(box)!.nodes[0]!).ok, 'узел объекта');
});

test('грань: прямо на неё с той стороны, откуда выбрали (изнутри, снаружи, снизу); выбор в плоском виде — по разрезу; удаление оставляет линии', () => {
  const sc = newScene(); const w = { id: 'w1', bottom: [] as string[], top: [] as string[], faces: [] as string[], height: 2900, closed: false };
  // комната в координатах вида: x 0..2000, y 0..1500 (к лазеру), передняя стена y=0 проходит через ноль
  const fr0 = viewFrame(sc); const at = (x: number, y: number) => sc.node(fromViewPt(fr0, [x, y, 0]));
  const p = [at(0, 0), at(2000, 0), at(2000, 1500), at(0, 1500)];
  for (let i = 0; i < 4; i++) { sc.line(p[i]!, p[(i + 1) % 4]!); wallSegment(sc, w, p[i]!, p[(i + 1) % 4]!); }
  const fr = viewFrame(sc); const centre: V3 = [1000, 750, 1450];
  const planeOf = (fid: string) => { const P = sc.faces.get(fid)!.loop.map(id => toView(fr, sc.p(id))); return { P, pl: { n: unitV(newellV(P)), p: P[0]! } }; };
  for (const fid of w.faces) {
    const { P, pl } = planeOf(fid); const q0 = P[0]!, q1 = P[2]!;
    const mid: V3 = [(q0[0] + q1[0]) / 2, (q0[1] + q1[1]) / 2, 1450]; const out: V3 = [mid[0] - centre[0], mid[1] - centre[1], 0];
    const inside = basis(orthoView(P, [pl], turnAlong(out)).turn), outside = basis(orthoView(P, [pl], turnAlong([-out[0], -out[1], 0])).turn);
    assert.ok(inside.f[0] * out[0] + inside.f[1] * out[1] > 0, `на ${fid} изнутри: смотришь изнутри — изнутри и показывает`);
    assert.ok(outside.f[0] * out[0] + outside.f[1] * out[1] < 0, `на ${fid} снаружи: смотришь снаружи — снаружи и показывает`);
    near(inside.u[2], 1, 1e-9, 'высота вверх');
  }
  const floor = fillLoop(sc, p)!; const fl = planeOf(floor);
  nearV(basis(orthoView(fl.P, [fl.pl], STD).turn).f, [0, 0, -1], 1e-9, 'на пол сверху — сверху');
  nearV(basis(orthoView(fl.P, [fl.pl], { yaw: 0.3, pitch: -0.4 }).turn).f, [0, 0, 1], 1e-9, 'на пол снизу — снизу');
  // выбор спереди: без разреза — ближняя к зрителю (задняя, y=1500); разрез по рабочей плоскости (через ноль) — передняя
  const cam: Cam = { ...FRONT, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam);
  const faces = [...sc.faces.values()].map(f => ({ id: f.id, pts: f.loop.map(id => toView(fr, sc.p(id))) }));
  const yOf = (fid: string) => toView(fr, sc.p(sc.faces.get(fid)!.loop[0]!))[1];
  const m = project(cam, B, [1000, 0, 1000]);
  near(yOf(pickFace(cam, B, faces, m.x, m.y)!), 1500, 1e-6, 'ближняя к зрителю — задняя стена');
  const got = pickFace(cam, B, faces, m.x, m.y, 0)!; near(yOf(got), 0, 1e-6, 'разрез по плоскости через ноль — передняя стена');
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

test('выбор грани: фигура, нарисованная на стене, берётся поверх стены; ближняя — по глубине под курсором, а не по середине', () => {
  // стена в плоскости x = 1000 и треугольник на ней (как в чертеже автора), вид прямо на стену
  const P = (g: number, h: number): V3 => [1000, g, h];
  const wall = { id: 'wall', pts: [P(0, 0), P(500, 0), P(500, 1500), P(0, 1500)] }, tri = { id: 'tri', pts: [P(100, 700), P(300, 900), P(300, 700)] };
  const c = cam({ yaw: Math.PI / 2, pitch: 0 }, { s: 0.5 }); const B = basis(c);
  const m = project(c, B, P(250, 760));
  for (const order of [[wall, tri], [tri, wall]]) assert.equal(pickFace(c, B, order, m.x, m.y, project(c, B, P(0, 0)).d), 'tri', 'на стене — фигура поверх неё');
  const out = project(c, B, P(450, 200)); assert.equal(pickFace(c, B, [wall, tri], out.x, out.y), 'wall', 'мимо фигуры — стена');
  // большая наклонная грань: по середине она ближе маленькой, а под курсором — дальше; решает глубина под курсором
  const big = { id: 'big', pts: [[-1000, 500, -1000], [3000, -1500, -1000], [3000, -1500, 1000], [-1000, 500, 1000]] as V3[] };
  const near1 = { id: 'near', pts: [[1900, -700, -100], [2100, -700, -100], [2100, -700, 100], [1900, -700, 100]] as V3[] };
  const c2 = cam(FRONT, { s: 0.1 }); const B2 = basis(c2); const p2 = project(c2, B2, [2000, -700, 0]);
  assert.equal(pickFace(c2, B2, [big, near1], p2.x, p2.y), 'near');
});

test('выбор: части выбранного — первыми; прилипание в плоском виде — к узлам этой плоскости, остальное — проекцией', () => {
  // две линии одна над другой на виде спереди: ближняя (y = 500) и дальняя (y = -500) — на экране совпадают
  const c = cam(FRONT, { s: 0.2 }); const B = basis(c);
  const nodes = [{ id: 'a1', q: [0, 500, 0] as V3 }, { id: 'b1', q: [1000, 500, 0] as V3 }, { id: 'a2', q: [0, -500, 0] as V3 }, { id: 'b2', q: [1000, -500, 0] as V3 }];
  const segs = [{ id: 'near', a: nodes[0]!.q, b: nodes[1]!.q }, { id: 'far', a: nodes[2]!.q, b: nodes[3]!.q }];
  const mid = project(c, B, [500, 0, 0]), end = project(c, B, [0, 0, 0]);
  assert.equal(pick(c, B, nodes, segs, mid.x, mid.y)!.id, 'near', 'без выбора — первая попавшаяся');
  const far = { nodes: new Set(['a2', 'b2']), lines: new Set(['far']) };
  assert.equal(pick(c, B, nodes, segs, mid.x, mid.y, 10, 6, far)!.id, 'far', 'выбрана дальняя — её линия');
  assert.equal(pick(c, B, nodes, segs, end.x, end.y, 10, 6, far)!.id, 'a2', 'и её узел — ручка');
  // совпали на экране (стена ребром): по порядку — ближняя, потом дальняя; разрез по дальней — ближняя срезана, уходит в конец
  assert.deepEqual(pickList(c, B, nodes, segs, [], mid.x, mid.y, { nodePx: 10, linePx: 6 }).map(h => h.id), ['near', 'far'], 'ближняя к зрителю — первой, касание ещё раз — дальняя');
  assert.deepEqual(pickList(c, B, nodes, segs, [], mid.x, mid.y, { nodePx: 10, linePx: 6, cut: 500 }).map(h => h.id), ['far', 'near'], 'работаешь на дальней плоскости — она первой');
  // прилипание в плоском виде: узел на рабочей плоскости — соединиться; узел с другой глубины — только его проекция
  const on = snapPoint(c, B, nodes, end.x, end.y, -500, { refs: [], step: 100, nodePx: 12, trackPx: 8, grid: true });
  assert.equal(on!.node, 'a1', 'на плоскости (глубина −500 — это y = 500) — тот узел, что на ней');
  const off = snapPoint(c, B, nodes, end.x, end.y, -200, { refs: [], step: 100, nodePx: 12, trackPx: 8, grid: true });
  assert.equal(off!.node, undefined, 'на другой глубине узла нет — не соединяемся'); assert.equal(off!.kind, 'proj');
  nearV(off!.q, [0, 200, 0], 1e-9, 'точка — проекция угла на рабочую плоскость: линия не уходит из плоскости');
});

test('колесо: на Windows и Linux мышью приближает, на Mac и iPad — двигает (там это трекпад); строки Firefox — всегда колесо', () => {
  assert.ok(wheelZooms(0, 'Win32')); assert.ok(wheelZooms(0, 'Linux x86_64'));
  assert.ok(!wheelZooms(0, 'MacIntel')); assert.ok(!wheelZooms(0, 'iPad')); assert.ok(wheelZooms(1, 'MacIntel'));
  assert.equal(wheelPx(3, 1), 99); assert.equal(wheelPx(1000, 0), 300); assert.equal(wheelPx(-100, 0), -100);
  const c = cam(TOP, { s: 0.2 }); zoomAt(c, Math.exp(-wheelPx(-100, 0) * 0.0018), 300, 300); assert.ok(c.s > 0.2 && c.s < 0.25, 'щелчок колеса — около 1,2 раза');
});

const newellV = (P: V3[]): V3 => { const n: V3 = [0, 0, 0]; for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); } return n; };
const unitV = (v: V3): V3 => { const L = Math.hypot(...v); return [v[0] / L, v[1] / L, v[2] / L]; };

test('шаг сетки (053): самый мелкий видимый — к нему липнет точка и его рисует сетка', () => {
  const steps = [100, 500, 1000];
  assert.equal(gridStep(0.2, 10, steps), 100, '100 мм — 20 пикселей: видно, липнет к 100');
  assert.equal(gridStep(0.05, 10, steps), 500, '100 мм — 5 пикселей, мелко: липнет к 500');
  assert.equal(gridStep(0.005, 10, steps), 1000, 'совсем мелко — к 1000');
  assert.equal(gridStep(0.2, 30, steps), 500, 'пальцем порог крупнее — 500');
});

test('линия на экране обрезается по экрану: след луча «насквозь» — не миллионы пикселей, пунктир не плывёт', () => {
  const v = onScreen(-1e6, 300, 1e6, 300, 800, 600)!;                 // горизонталь через весь экран и далеко за него
  near(v.x0, -4, 1e-9, 'начало у края'); near(v.x1, 804, 1e-9, 'конец у края'); near(v.skip, 1e6 - 4, 1e-6, 'отрезано от начала');
  assert.equal(onScreen(-100, -50, 900, -60, 800, 600), null, 'мимо экрана — ничего');
  const d = onScreen(100, 100, 200, 150, 800, 600)!; assert.deepEqual([d.x0, d.y0, d.x1, d.y1, d.skip], [100, 100, 200, 150, 0], 'внутри — как есть');
  const k = onScreen(400, 300, 400, 300 + 1e7, 800, 600)!; near(k.y1, 604, 1e-6, 'вниз до края'); near(k.skip, 0, 1e-9);
});

test('«Орто» с плана на то, что видно ребром, — из середины чертежа (076): сколько бы стен ни было и где бы ни стоял лазер', () => {
  const mid: V3 = [0, -1000, 1350];                                   // фронт на y = −2000 и правая стена — середина чертежа
  const right: V3[] = [[1500, -2000, 0], [1500, 0, 0], [1500, 0, 2700], [1500, -2000, 2700]];
  nearV(basis(orthoView(right, [], AXES.top, undefined, mid).turn).f, [1, 0, 0], 1e-9, 'правая стена — изнутри, взгляд вправо');
  const left = right.map(q => [-q[0]!, q[1]!, q[2]!] as V3);
  nearV(basis(orthoView(left, [], AXES.top, undefined, mid).turn).f, [-1, 0, 0], 1e-9, 'левая — изнутри, взгляд влево');
  // лазер в 100 мм от фронта, кубик на фронте глубиной 200: его передняя грань ближе к середине, чем лазер, — всё равно изнутри
  const cube: V3[] = [[-100, -1800, 1000], [100, -1800, 1000], [100, -1800, 1200], [-100, -1800, 1200]];
  nearV(basis(orthoView(cube, [], AXES.top, undefined, mid).turn).f, [0, -1, 0], 1e-9, 'перед кубика — вглубь, как на фронт');
  const back = basis(axisView(AXES.back).turn);
  nearV(basis(orthoView(right, [], AXES.top, axisView(AXES.left).turn, mid).turn).f, [1, 0, 0], 1e-9, 'пришёл с вида, где поровну, — середина решает');
  nearV(basis(orthoView(cube, [], AXES.top, axisView(AXES.back).turn, mid).turn).f, back.f, 1e-9, 'пришёл с вида на неё — с той же стороны');
});
