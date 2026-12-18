// Прилипание к линиям (решения 060, 063): от опорных точек — прямые по осям и по направлениям линий, вокруг которых
// работаешь (вдоль и поперёк), сами линии чертежа; пересечение двух — точно; один — на нём; дальше порога — сетка. Из
// узлов рядом — тот, к которому линия от предыдущей ляжет по такому направлению.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basis, project, type Cam, type Turn } from '../src/app/camera.ts';
import { drawDirs, snap3d, snapPoint, type Seg } from '../src/app/snap.ts';
import { cross, dot, norm, sub, type V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

const TOP: Turn = { yaw: 0, pitch: Math.PI / 2 };
const plan = () => { const c: Cam = { ...TOP, s: 0.2, cx: 400, cy: 300 }, B = basis(c); return { c, B, at: (q: V3) => project(c, B, q) }; };
const C: V3 = [0, 0, 0], W: V3 = [2000, -1500, 0];                   // косая стена 2500 мм (3 : 4 : 5)
const wall: Seg = { id: 'w', a: C, b: W };
/** Расстояние от точки до прямой a–b. */
const off = (q: V3, a: V3, b: V3) => norm(cross(sub(q, a), sub(b, a))) / norm(sub(b, a));
/** Точка плана в mm мм от стены по нормали к ней (в комнату). */
const aside = (q: V3, mm: number): V3 => [q[0] + 0.6 * mm, q[1] + 0.8 * mm, q[2]];
const O = { refs: [] as V3[], step: 50, nodePx: 12, trackPx: 8, linePx: 10, grid: true };

test('направления чертежа: оси, вдоль и поперёк косой линии; параллельные линии — одно направление', () => {
  const { B } = plan();
  const d = drawDirs([B.r, B.u], [wall, { id: 'p', a: [0, 500, 0], b: [2000, -1000, 0] }, { id: 'x', a: [0, 0, 0], b: [1000, 0, 0] }], B.f, true);
  assert.equal(d.length, 4, 'две оси + вдоль и поперёк стены (параллельная и осевая новых не дают)');
  assert.ok(d.filter(x => !x.axis).every(x => x.par.length + x.perp.length === 2), 'у косых — обе параллельные линии');
  assert.equal(drawDirs([B.r, B.u], [{ id: 'v', a: [0, 0, 0], b: [0, 0, 2500] }], B.f, true).length, 2, 'вертикаль на плане — точка, направления не даёт');
});

test('план: к косой стене — точка на линии (соединится), шаг от ближнего конца; дальше порога — сетка', () => {
  const { c, B, at } = plan();
  const p = at(aside([1210, -907.5, 0], 30));                       // 30 мм = 6 пикселей от стены
  const s = snapPoint(c, B, [], p.x, p.y, 0, { ...O, segs: [wall] })!;
  assert.equal(s.kind, 'line'); assert.deepEqual(s.lines, ['w'], 'точка соединится со стеной');
  near(off(s.q, C, W), 0, 1e-9, 'точно на линии'); near(norm(sub(s.q, W)) % 50, 0, 1e-6, 'длина от ближнего конца — по шагу');
  assert.equal(s.hl!.length, 1); assert.equal(s.hl![0]!.kind, 'on', 'стена горит: точка на ней');
  const f = at(aside([1210, -907.5, 0], 75));                       // 15 пикселей — дальше порога
  const g = snapPoint(c, B, [], f.x, f.y, 0, { ...O, segs: [wall] })!;
  assert.equal(g.kind, 'grid', 'мимо стены — сетка'); assert.equal(g.lines, undefined);
});

test('план: линия с другой глубины ведёт проекцией, но не соединяется', () => {
  const { c, B, at } = plan();
  const top: Seg = { id: 't', a: [0, 0, 2500], b: [2000, -1500, 2500] };
  const p = at(aside([800, -600, 0], 20));
  const s = snapPoint(c, B, [], p.x, p.y, 0, { ...O, segs: [top] })!;
  assert.equal(s.kind, 'line'); assert.equal(s.lines, undefined, 'не соединится');
  near(off(s.q, C, W), 0, 1e-9, 'на проекции'); near(dot(s.q, B.f), 0, 1e-9, 'точка на рабочей плоскости');
  assert.equal(s.hl![0]!.kind, 'see', 'ведёт проекцией — пунктир');
  const both = snapPoint(c, B, [], p.x, p.y, 0, { ...O, segs: [top, wall] })!;
  assert.deepEqual(both.lines, ['w'], 'низ и верх на экране совпали — соединится с низом');
});

test('план: от предыдущей — перпендикуляр и параллель к линии, вокруг которой работаешь; без неё — только оси', () => {
  const { c, B, at } = plan();
  const prev: V3 = [800, -600, 0], perp = at([800 + 600 + 8, -600 + 800, 0]);
  const s = snapPoint(c, B, [], perp.x, perp.y, 0, { ...O, refs: [prev], prev, segs: [wall], dirLines: [wall] })!;
  assert.equal(s.kind, 'track'); near(dot(sub(s.q, prev), sub(W, C)), 0, 1e-6, 'перпендикуляр к стене');
  near(norm(sub(s.q, prev)), 1000, 1e-6, 'длина — по шагу от точки');
  assert.equal(s.hl, undefined, 'перпендикуляр: стена не горит — она не параллельна');
  assert.equal(s.marks!.length, 1, 'знак прямого угла у стены'); nearV(s.marks![0]!.at, prev, 1e-9, 'в точке, откуда перпендикуляр');
  const p20: V3 = [12, 16, 0], par = at([p20[0] + 1000 + 10, p20[1] - 750, 0]);   // фартук: 20 мм от стены, вдоль неё
  const t = snapPoint(c, B, [], par.x, par.y, 0, { ...O, refs: [p20], prev: p20, segs: [wall], dirLines: [wall] })!;
  near(off(t.q, C, W), 20, 1e-6, 'параллель: 20 мм от стены по всей длине');
  assert.ok(t.hl!.every(h => h.kind === 'par') && t.hl!.length === 1, 'параллель: горит сама стена'); assert.equal(t.marks, undefined);
  const free = snapPoint(c, B, [], par.x, par.y, 0, { ...O, refs: [p20], prev: p20, segs: [wall] })!;
  assert.ok(Math.abs(off(free.q, C, W) - 20) > 1, 'стену не навёл и не от неё рисуешь — её направление не ведёт');
});

test('план: параллельно стене и «напротив» точки — поперёк стены от неё; продолжение линии от её конца', () => {
  const { c, B, at } = plan();
  const p20: V3 = [12, 16, 0], R: V3 = [1500, 200, 0];               // R: от неё поперёк стены — до параллели
  const foot = (() => { const u: V3 = [0.8, -0.6, 0], v = dot(sub(R, p20), u); return [p20[0] + u[0] * v, p20[1] + u[1] * v, 0] as V3; })();
  const p = at([foot[0] + 4, foot[1] + 3, 0]);
  const s = snapPoint(c, B, [], p.x, p.y, 0, { ...O, refs: [p20, R], prev: p20, segs: [wall], dirLines: [wall] })!;
  nearV(s.q, foot, 1e-6, 'на параллели ровно напротив опорной точки');
  assert.ok(s.guides!.length >= 2, 'направляющие: параллель и перпендикуляр'); assert.equal(s.marks!.length, 1, 'перпендикуляр — от стены, со знаком прямого угла');
  assert.ok(s.hl!.some(h => h.kind === 'par'), 'параллель — стена горит');
  const e = at([2000 + 0.8 * 520, -1500 - 0.6 * 520 + 4, 0]);       // за концом стены
  const ex = snapPoint(c, B, [], e.x, e.y, 0, { ...O, refs: [W], segs: [wall], dirLines: [wall] })!;
  near(off(ex.q, C, W), 0, 1e-9, 'конец стены опорный — продолжение'); near(norm(sub(ex.q, W)), 500, 1e-6, 'от конца — по шагу');
  assert.equal(ex.lines, undefined, 'продолжение только ведёт');
  const none = snapPoint(c, B, [], e.x, e.y, 0, { ...O, segs: [wall], dirLines: [wall] })!;
  assert.equal(none.kind, 'grid', 'мимо конца не вёл — продолжения нет');
});

test('план: что держит точку — держит дальше (пальцем не соскакиваешь), и на ней ловится «напротив»', () => {
  const { c, B, at } = plan();
  const p20: V3 = [12, 16, 0], u: V3 = [0.8, -0.6, 0], n: V3 = [0.6, 0.8, 0];
  const on = (L: number, side: number): V3 => [p20[0] + u[0] * L + n[0] * side, p20[1] + u[1] * L + n[1] * side, 0];
  const a = at(on(1000, 5)), first = snapPoint(c, B, [], a.x, a.y, 0, { ...O, refs: [p20], prev: p20, segs: [wall], dirLines: [wall] })!;
  near(off(first.q, C, W), 20, 1e-6, 'поймал параллель'); assert.equal(first.keys!.length, 1);
  const b = at(on(1600, 60));                                         // 12 пикселей мимо — дальше порога, но ближе двух
  const loose = snapPoint(c, B, [], b.x, b.y, 0, { ...O, refs: [p20], prev: p20, segs: [wall], dirLines: [wall] })!;
  assert.ok(Math.abs(off(loose.q, C, W) - 20) > 1, 'без удержания — соскочил');
  const held = snapPoint(c, B, [], b.x, b.y, 0, { ...O, refs: [p20], prev: p20, segs: [wall], dirLines: [wall], hold: first.keys })!;
  near(off(held.q, C, W), 20, 1e-6, 'держит — всё ещё параллель');
  const R: V3 = [1500, 200, 0], v = dot(sub(R, p20), u), foot = on(v, 0), f = at(on(v + 15, 55));   // ведёшь по параллели мимо «напротив R»
  const both = snapPoint(c, B, [], f.x, f.y, 0, { ...O, refs: [p20, R], prev: p20, segs: [wall], dirLines: [wall], hold: first.keys })!;
  nearV(both.q, foot, 1e-6, 'на удержанной параллели ловится перпендикуляр от опорной');
});

test('план: пересечения — след опорной точки со стеной, две линии', () => {
  const { c, B, at } = plan();
  const R: V3 = [1000, 500, 0], p = at([1004, -745, 0]);              // след R по оси пересекает стену в y = −750
  const s = snapPoint(c, B, [], p.x, p.y, 0, { ...O, refs: [R], segs: [wall] })!;
  nearV(s.q, [1000, -750, 0], 1e-9, 'точно на пересечении'); assert.deepEqual(s.lines, ['w']);
  const cr: Seg = { id: 'x', a: [0, -1500, 0], b: [2000, 0, 0] };   // крест-накрест со стеной в [1000, −750]
  const x = snapPoint(c, B, [], p.x, p.y, 0, { ...O, segs: [wall, cr] })!;
  nearV(x.q, [1000, -750, 0], 1e-9, 'две линии'); assert.deepEqual([...x.lines!].sort(), ['w', 'x'], 'соединится с обеими');
});

test('план: из двух узлов рядом — тот, к которому линия от предыдущей ляжет вдоль стены (фартук до конца)', () => {
  const { c, B, at } = plan();
  const prev: V3 = [0, -20, 0], wallEnd: V3 = [3000, 0, 0], offEnd: V3 = [3000, -20, 0];   // стена по оси, фартук в 20 мм
  const nodes = [{ id: 'we', q: wallEnd }, { id: 'oe', q: offEnd }];
  const p = at([3000, -2, 0]);                                       // курсор у самой стены: до её конца ближе
  const s = snapPoint(c, B, nodes, p.x, p.y, 0, { ...O, refs: [prev], prev, segs: [{ id: 'w', a: [0, 0, 0], b: wallEnd }] })!;
  assert.equal(s.node, 'oe', 'узел на направлении от предыдущей — его и имел в виду');
  const q = snapPoint(c, B, nodes, p.x, p.y, 0, { ...O, segs: [] })!;
  assert.equal(q.node, 'we', 'без предыдущей — ближний');
});

test('3D: на уровне — на косую линию; по оси от точки — там, где ось её пересекла', () => {
  const cam: Cam = { yaw: -0.5, pitch: 0.6, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam), sc = (q: V3) => project(cam, B, q);
  const from: V3 = [0, -3000, 0], p = sc([1200, -900, 0]);
  const s = snap3d(cam, B, [], [], p.x + 3, p.y + 2, { refs: [from], from, step: 100, nodePx: 12, axisPx: 10, trackPx: 8, linePx: 10, segs: [wall] })!;
  assert.equal(s.kind, 'line'); near(off(s.q, C, W), 0, 1e-6, 'на линии'); near(s.q[2], 0, 1e-9); assert.deepEqual(s.lines, ['w']);
  const up: Seg = { id: 'v', a: [3000, -1000, 0], b: [3000, -1000, 2500] };
  const v = snap3d(cam, B, [], [], p.x + 3, p.y + 2, { refs: [from], from, step: 100, nodePx: 12, axisPx: 10, trackPx: 8, linePx: 10, segs: [wall, up] })!;
  near(off(v.q, C, W), 0, 1e-6, 'вертикаль направлений на полу не даёт — точка всё так же на стене');
  const ax = sc([800 + 3, -3000 + 2400, 0]);                         // от точки по y: стена в y = −600 при x = 800
  const a = snap3d(cam, B, [], [], ax.x, ax.y, { refs: [], from: [800, -3000, 0], step: 100, nodePx: 12, axisPx: 10, trackPx: 8, linePx: 10, segs: [wall] })!;
  assert.equal(a.kind, 'line'); assert.equal(a.axis, 1); nearV(a.q, [800, -600, 0], 1e-6, 'ось × стена'); assert.deepEqual(a.lines, ['w']);
});
