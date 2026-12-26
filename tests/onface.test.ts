// Точка на грани держится за неё (решения 066, 074): труба, нарисованная на стене, — точки стены; замер двигает стену —
// труба едет с ней; рука двигает угол стены — нарисованное на ней едет за ней тем же расчётом, что от чисел (089); стена проходит через
// свои точки — плоскость через свои числа (111), гнутая — где числа в плоскость не ложатся; сдвинул точку рукой поперёк стены или за край — отпустила, вдоль — нет.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdOnFaces, newScene, releaseIfLeft, seat, seatsOnFaces, setWallHeight, wallSeats, zoneFromText, type WallRec } from '../src/app/doc.ts';
import { wallSegment } from '../src/app/tools/ops.ts';
import { solve } from '../src/engine/solve.ts';
import { faceSurface, surfacePieces } from '../src/engine/surface.ts';
import { followOf } from '../src/engine/solve.ts';
import { dot, sub, type V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

/** Стена по y = −1000 длиной 3000 и на ней труба 200 × 200 от 2000 вдоль и на 1500 от пола. */
function room() {
  const sc = newScene(); const w: WallRec = { id: 'w1', bottom: [], top: [], faces: [], height: 2700, closed: false };
  const a = sc.node([0, -1000, 0]), b = sc.node([3000, -1000, 0]); sc.line(a, b); wallSegment(sc, w, a, b);
  const pipe = [[2000, 1500], [2200, 1500], [2200, 1700], [2000, 1700]].map(([x, z]) => sc.node([x!, -1000, z!]));
  pipe.forEach((p, i) => sc.line(p, pipe[(i + 1) % 4]!));
  return { sc, w, a, b, pipe, wall: w.faces[0]! };
}

test('труба на стене — точки стены; вне стены — нет', () => {
  const { sc, pipe, wall } = room(); const off = sc.node([2000, -1300, 1500]);
  holdOnFaces(sc);
  assert.deepEqual([...sc.faces.get(wall)!.inner].sort(), [...pipe].sort(), 'все четыре точки трубы — на стене'); assert.ok(!sc.faces.get(wall)!.inner.includes(off));
});

test('замер сдвинул стену — труба едет с ней, на прежнем месте от края и от пола', () => {
  const { sc, a, b, pipe, wall } = room(); holdOnFaces(sc);
  sc.coord(a, 1, -1050); sc.coord(b, 1, -1050);                       // стену намерили на 50 мм дальше
  const { scene } = solve(sc);
  for (const [i, p] of pipe.entries()) near(scene.p(p)[1], -1050, 0.05, `точка трубы ${i} — со стеной`);
  near(scene.p(pipe[0]!)[0], 2000, 0.05, 'вдоль — на месте'); near(scene.p(pipe[0]!)[2], 1500, 0.05, 'по высоте — на месте');
  assert.ok(scene.faces.get(wall)!.inner.length === 4);
});

test('стену поправили как стену (угол на плане) — труба держит место вдоль и по высоте, едет вглубь вместе со стеной', () => {
  const { sc, w, a, b, pipe, wall } = room(); holdOnFaces(sc);
  const seats = wallSeats(sc, [w]), follow = followOf(sc, [b, w.top[1]!]);
  sc.moveNode(b, [3000, -1300, 0]); sc.moveNode(w.top[1]!, [3000, -1300, 2700]); seat(sc, seats); follow();
  const u = sub(sc.p(b), sc.p(a)), L = Math.hypot(u[0], u[1]); const e: V3 = [u[0] / L, u[1] / L, 0];
  nearV(sc.p(pipe[1]!), [2200, -1000 + e[1] * L * 2200 / 3000, 1500], 1e-6, 'край трубы — там же вдоль и по высоте, вглубь — со стеной');
  near(Math.abs(dot(sub(sc.p(pipe[3]!), sc.p(a)), [-e[1], e[0], 0])), 0, 1e-6, 'и другие точки — на стене');
  assert.equal(sc.faces.get(wall)!.inner.length, 4, 'все четыре — точки стены');
});

test('тянешь саму точку стены — стена держит её и гнётся за ней (купол); ручкой невыбранная стена отпускает; за край — не на ней', () => {
  const { sc, pipe, wall } = room(); holdOnFaces(sc);
  let was = seatsOnFaces(sc, pipe[0]!); sc.moveNode(pipe[0]!, [1800, -1000, 1400]); releaseIfLeft(sc, pipe[0]!, was);
  assert.ok(sc.faces.get(wall)!.inner.includes(pipe[0]!), 'вдоль — точка стены');
  was = seatsOnFaces(sc, pipe[0]!); sc.moveNode(pipe[0]!, [1800, -800, 1400]); releaseIfLeft(sc, pipe[0]!, was);
  const f = sc.faces.get(wall)!, s = faceSurface(sc, f);
  assert.ok(f.inner.includes(pipe[0]!) && !s.flat && s.ids.includes(pipe[0]!), 'поперёк — стена гнётся через неё, точка её');
  was = seatsOnFaces(sc, pipe[1]!); sc.moveNode(pipe[1]!, [2200, -700, 1500]); releaseIfLeft(sc, pipe[1]!, was, new Set([wall]));
  assert.ok(!f.inner.includes(pipe[1]!), 'ручкой, стена не выбрана — отпустила');
  was = seatsOnFaces(sc, pipe[2]!); sc.moveNode(pipe[2]!, [3300, -1000, 1700]); releaseIfLeft(sc, pipe[2]!, was);
  assert.ok(!f.inner.includes(pipe[2]!), 'за край — уже не на ней');
});

test('стена — плоскость через свои числа (111): точку намерили вне плоскости углов — стена наклоняется через неё; числа не в одну плоскость — гнётся через замеренную', () => {
  { const { sc, w, a, b, pipe, wall } = room(); holdOnFaces(sc);
    sc.coord(a, 1, -1000); sc.coord(b, 1, -1000); sc.coord(pipe[0]!, 1, -950);   // низ на месте, точку трубы на 1500 — на 50 ближе
    const { scene } = solve(sc); const f = scene.faces.get(wall)!, s = faceSurface(scene, f);
    near(scene.p(pipe[0]!)[1], -950, 1e-6, 'точка — по числу');
    assert.ok(s.flat, 'стена ровная — наклонилась');
    for (const id of [...w.top, ...pipe]) near(scene.p(id)[1], -1000 + 50 * scene.p(id)[2] / 1500, 1e-6, `${id} — на плоскости через числа`);
    holdOnFaces(scene); assert.equal(f.inner.length, 4, 'никого не отпустили'); }
  { const { sc, w, a, b, pipe, wall } = room(); holdOnFaces(sc);
    for (const id of [a, b, ...w.top]) sc.coord(id, 1, -1000); sc.coord(pipe[0]!, 1, -950);   // все углы на месте, точка трубы — ближе
    const { scene } = solve(sc); const f = scene.faces.get(wall)!, s = faceSurface(scene, f);
    near(scene.p(pipe[0]!)[1], -950, 1e-6, 'точка — по числу');
    assert.ok(!s.flat && s.ids.includes(pipe[0]!), 'стена гнутая — её поверхность через замеренную точку');
    for (const id of pipe.slice(1)) assert.ok(scene.p(id)[1] > -1000 && scene.p(id)[1] < -980, `${id} — на плоскости через числа стены: ${scene.p(id)[1]}`);
    holdOnFaces(scene); assert.equal(f.inner.length, 4, 'никого не отпустили'); }
});

test('наклонённую числами стену потянули за угол — точки едут за ней, замеренная держит; предмет на стене едет целиком', () => {
  const { sc, w, a, b, pipe, wall } = room();
  // кубик 200 × 200 × 200 стоит на стене задней гранью (её углы — точки стены)
  const back = [[600, 1000], [800, 1000], [800, 1200], [600, 1200]].map(([x, z]) => sc.node([x!, -1000, z!]));
  const front = back.map(id => sc.node([sc.p(id)[0], -800, sc.p(id)[2]]));
  sc.face(back); sc.face(front); for (let k = 0; k < 4; k++) sc.face([back[k]!, back[(k + 1) % 4]!, front[(k + 1) % 4]!, front[k]!]);
  holdOnFaces(sc); assert.ok(back.every(id => sc.faces.get(wall)!.inner.includes(id)), 'кубик стоит на стене');
  sc.coord(a, 1, -1000); sc.coord(b, 1, -1000); sc.coord(pipe[0]!, 1, -950); const bent = solve(sc).scene;   // стена наклонилась
  near(bent.p(w.top[0]!)[1], -1000 + 50 * 2700 / 1500, 1e-6, 'стена наклонилась через числа');
  bent.meas = bent.meas.filter(m => m.kind !== 'coord' || m.node !== b);   // угол b — без числа: его потянут рукой
  const p1 = bent.p(pipe[1]!)[1]!, follow = followOf(bent, [b, w.top[1]!]), b0 = [...bent.p(back[1]!)];
  bent.moveNode(b, [3000, -1300, 0]); bent.moveNode(w.top[1]!, [3000, -1300, 2700]); follow();
  assert.equal(bent.faces.get(wall)!.inner.length, 8, 'все точки — по-прежнему точки стены');
  near(bent.p(pipe[0]!)[1], -950, 1e-9, 'замеренная ось точки держит число');
  assert.ok(bent.p(pipe[1]!)[1] < p1 - 30, `незамеренные точки трубы поехали со стеной (замеренная соседка их держит, как от чисел): ${bent.p(pipe[1]!)[1]}`);
  const dy = bent.p(back[1]!)[1] - b0[1]!;
  assert.ok(dy < -1, `кубик поехал со стеной: ${dy}`);
  const fy = front.map(id => bent.p(id)[1]!), f0 = front.map(id => [...bent.p(id)]);
  assert.ok(Math.max(...fy) - Math.min(...fy) < 1e-6 && fy[0]! < -801, `перед кубика — ровный, поехал со стеной (как от чисел, 089): ${fy}`);
  for (const k of [0, 2]) near(f0[k + 1]![0]! - f0[k]![0]!, k === 0 ? 200 : -200, 1e-6, 'ширина переда держится');
  near(f0[2]![2]! - f0[1]![2]!, 200, 1e-6, 'высота переда держится');
});

test('файл автора (2026-12-25): контур на гнутой стене — каждая его точка лежит на нарисованной стене', () => {
  const o = JSON.parse(readFileSync(new URL('../research/021-axes/author-2026-12-25-wall-points.json', import.meta.url), 'utf8'));
  const sc = zoneFromText(o.object.zones[0].doc)!.sc, f = sc.faces.get('f378')!;
  const parts = surfacePieces(sc, f);
  assert.ok(parts.length > 1, 'стена гнутая — рисуется треугольниками');
  for (const id of f.inner) assert.ok(parts.some(t => t.some(v => v.every((x, i) => x === sc.p(id)[i]))), `точка ${id} — угол куска нарисованной стены`);
});

test('стену опустили (089) — нарисованное на ней сжимается с ней по высоте (от луча), вдоль стоит, со стены не сходит; число держит', () => {
  const { sc, w, pipe, wall } = room(); holdOnFaces(sc); sc.coord(pipe[3]!, 2, 1700);
  const line = [sc.node([500, -1000, 2400]), sc.node([2500, -1000, 2400])]; sc.line(line[0]!, line[1]!); holdOnFaces(sc);
  setWallHeight(sc, w, 1600);
  near(sc.p(line[0]!)[2], 2400 * 1600 / 2700, 1e-6, 'линия у верха — у верха'); near(sc.p(line[0]!)[0], 500, 1e-9, 'вдоль — на месте');
  near(sc.p(pipe[3]!)[2], 1700, 1e-9, 'замеренная по высоте точка держит число');
  near(sc.p(pipe[0]!)[2], sc.p(pipe[1]!)[2], 1e-9, 'горизонталь трубы держится');
  const inner = sc.faces.get(wall)!.inner;
  assert.ok(inner.includes(line[0]!) && inner.includes(pipe[0]!), 'нарисованное — на стене');
});

test('угол стены рукой туда-сюда (автор 2026-12-26): квадрат на стене держит ширину и высоту, едет только по глубине и стоит на стене; угол вернули — квадрат на месте', () => {
  const sc = newScene(); const C = [[-100, -130], [900, -130], [900, 870], [-100, 870]].map(([g, h]) => sc.node([100, g!, h!]));
  C.forEach((c, i) => sc.line(c, C[(i + 1) % 4]!)); const f = sc.face(C);
  const sq = [[200, 670], [200, 270], [600, 270], [600, 670]].map(([g, h]) => sc.pointOnFaceAt(f, [100, g!, h!]));
  sq.forEach((p, i) => sc.line(p, sq[(i + 1) % 4]!));
  const drag = (b: number) => { const go = followOf(sc, [C[2]!]); const p = [...sc.p(C[2]!)] as V3; p[0] = b; sc.moveNode(C[2]!, p); go(); };
  for (const b of [300, 0, 250, 50, 200]) {
    drag(b);
    sq.forEach((id, k) => { near(sc.p(id)[1], [200, 200, 600, 600][k]!, 1e-9, 'ширина держится'); near(sc.p(id)[2], [670, 270, 270, 670][k]!, 1e-9, 'высота держится'); });
  }
  drag(100); sq.forEach(id => near(sc.p(id)[0], 100, 1e-9, 'стена снова ровная — квадрат на ней'));
});

/** Стена 3000 × 2700 поперёк синей оси и квадрат 600 × 600 на ней (089). */
function squareWall(slant = 0) {
  const s = newScene(); const W = s.wall([2000, -1500], [2000, 1500], 2700); const [, BR, TR] = s.faces.get(W)!.loop as [string, string, string, string];
  if (slant) s.moveNode(TR, [2000, 1500 + slant, 2700]);
  const q = [[-300, 1000], [300, 1000], [300, 1600], [-300, 1600]].map(([g, h]) => s.pointOnFaceAt(W, [2000, g!, h!]));
  for (let k = 0; k < 4; k++) s.line(q[k]!, q[(k + 1) % 4]!);
  return { s, BR, TR, q };
}
const rect = (s: { p(id: string): V3 }, q: string[], what: string) => {
  near(s.p(q[0]!)[1], s.p(q[3]!)[1], 1e-9, `${what}: левая — вертикаль`); near(s.p(q[1]!)[1], s.p(q[2]!)[1], 1e-9, `${what}: правая — вертикаль`);
  near(s.p(q[0]!)[2], s.p(q[1]!)[2], 1e-9, `${what}: низ — горизонталь`); near(s.p(q[2]!)[2], s.p(q[3]!)[2], 1e-9, `${what}: верх — горизонталь`);
};

test('числом: нарисованное на стене тянется со стеной вдоль неё прямо — в трапецию не косится (089)', () => {
  const { s, TR, q } = squareWall(100); s.coord(TR, 1, 2000);
  const r = solve(s).scene; rect(r, q, 'квадрат');
  assert.ok(r.p(q[1]!)[1] > 300 + 1, `правая сторона поехала со стеной: ${r.p(q[1]!)[1]}`); near(r.p(q[0]!)[1], -300, 1e-9, 'левая — за лучом, стоит');
});

test('рукой — тот же расчёт: угол стены вбок — квадрат растёт со стеной, прямой; угол вернули — почти на месте (089)', () => {
  const { s, TR, q } = squareWall();
  const drag = (g: number) => { const go = followOf(s, [TR]); s.moveNode(TR, [2000, g, 2700]); go(); };
  drag(1900); rect(s, q, 'вбок');
  assert.ok(s.p(q[1]!)[1] > 301 && Math.abs(s.p(q[0]!)[1] + 300) < 1e-9, `правая сторона поехала, левая (за лучом) стоит: ${s.p(q[1]!)[1]}`);
  drag(1500); rect(s, q, 'вернули');
  for (const [k, g] of [[0, -300], [1, 300], [2, 300], [3, -300]] as const) near(s.p(q[k]!)[1], g, 3, 'вернули угол — квадрат почти на месте (дрейф допустим)');
});

test('угол стены рукой далеко вбок и обратно (автор 2026-12-26): окно на стене не въезжает в угол и не схлопывается (089)', () => {
  const s = newScene(); const W = s.wall([2000, -100], [2000, 2900], 2700); const [, BR] = s.faces.get(W)!.loop as [string, string];
  const q = [[1400, 900], [2000, 900], [2000, 1700], [1400, 1700]].map(([g, h]) => s.pointOnFaceAt(W, [2000, g!, h!]));
  for (let k = 0; k < 4; k++) s.line(q[k]!, q[(k + 1) % 4]!);
  const drag = (g: number) => { const go = followOf(s, [BR]); const p0 = [...s.p(BR)] as V3; for (let k = 1; k <= 8; k++) { s.moveNode(BR, [p0[0], p0[1] + (g - p0[1]) * k / 8, p0[2]]); go(); } };
  drag(200); drag(2900);
  rect(s, q, 'окно');
  const w = s.p(q[1]!)[1] - s.p(q[0]!)[1]; assert.ok(w > 400 && s.p(q[1]!)[1] < 2900 - 300, `окно целое и в стене: ${s.p(q[0]!)[1]}…${s.p(q[1]!)[1]}`);
  assert.ok(s.faces.get(W)!.inner.length === 4, 'окно — на стене');
});

test('рукой — и с векторами, как в пересчёте (091): стену подняли — источник поехал, цель на другой стене держит горизонталь', () => {
  const s = newScene(); const W1 = s.wall([0, -1000], [1000, -1000], 2700), W2 = s.wall([0, 1000], [1000, 1000], 2700);
  const S = s.pointOnFaceAt(W1, [500, -1000, 1000]), T = s.pointOnFaceAt(W2, [500, 1000, 1000]); s.vector(S, T, 1, 2000);
  const tops = s.faces.get(W1)!.loop.filter(id => s.p(id)[2] > 1000);
  const go = followOf(s, tops); for (const id of tops) s.moveNode(id, [s.p(id)[0], s.p(id)[1], 3200]); go();
  assert.ok(s.p(S)[2] > 1100, `источник поехал со стеной: ${s.p(S)[2]}`); near(s.p(T)[2], s.p(S)[2], 1e-6, 'цель — на той же высоте (вектор не скосился)');
  near(s.p(T)[1] - s.p(S)[1], 2000, 1e-6, 'длина держится');
});
