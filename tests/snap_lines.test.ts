// Прилипание к линиям (решение 059): точка встаёт на линию чертежа (и с ней соединится), на пересечение направляющих
// с линиями, от предыдущей точки — параллельно и перпендикулярно линиям, на продолжение опорной линии. Геометрия сильнее
// сетки; дальше порога — сетка, ничего не магнитит.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basis, project, type Cam, type Turn } from '../src/app/camera.ts';
import { snap3d, snapPoint, type Seg } from '../src/app/snap.ts';
import { cross, dot, norm, sub, type V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

const TOP: Turn = { yaw: 0, pitch: Math.PI / 2 };
const plan = () => { const c: Cam = { ...TOP, s: 0.2, cx: 400, cy: 300 }, B = basis(c); return { c, B, at: (q: V3) => project(c, B, q) }; };
const C: V3 = [0, 0, 0], W: V3 = [2000, -1500, 0];                   // косая стена 2500 мм (3 : 4 : 5)
const wall: Seg = { id: 'w', a: C, b: W };
/** Расстояние от точки до прямой a–b. */
const off = (q: V3, a: V3, b: V3) => norm(cross(sub(q, a), sub(b, a))) / norm(sub(b, a));
/** Сдвиг точки плана на px пикселей по нормали к косой стене (в плане). */
const aside = (q: V3, mm: number): V3 => [q[0] + 0.6 * mm, q[1] + 0.8 * mm, q[2]];
const O = { refs: [] as V3[], step: 50, nodePx: 12, trackPx: 8, linePx: 10, grid: true };

test('план: к косой стене — точка на линии (соединится), шаг от ближнего конца; дальше порога — сетка', () => {
  const { c, B, at } = plan();
  const p = at(aside([1210, -907.5, 0], 30));                       // 30 мм = 6 пикселей от стены
  const s = snapPoint(c, B, [], p.x, p.y, 0, { ...O, segs: [wall] })!;
  assert.equal(s.kind, 'line'); assert.deepEqual(s.lines, ['w'], 'точка соединится со стеной');
  near(off(s.q, C, W), 0, 1e-9, 'точно на линии'); near(norm(sub(s.q, W)) % 50, 0, 1e-6, 'длина от ближнего конца — по шагу');
  assert.equal(s.hl!.length, 1); assert.equal(s.hl![0]!.own, true, 'стена подсвечена сплошной');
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
  assert.equal(s.hl![0]!.own, false, 'подсвечена пунктиром');
  // низ и верх стены на экране совпали — выигрывает линия рабочей плоскости
  const both = snapPoint(c, B, [], p.x, p.y, 0, { ...O, segs: [top, wall] })!;
  assert.deepEqual(both.lines, ['w'], 'низ стены — соединится');
});

test('план: от точки на стене — перпендикуляр и параллель к ней', () => {
  const { c, B, at } = plan();
  const prev: V3 = [800, -600, 0], perp = at([800 + 0.6 * 1000 + 8, -600 + 0.8 * 1000, 0]);
  const s = snapPoint(c, B, [], perp.x, perp.y, 0, { ...O, prev, dirs: [[C, W]] })!;
  assert.equal(s.kind, 'track'); near(dot(sub(s.q, prev), sub(W, C)), 0, 1e-6, 'перпендикуляр к стене');
  near(norm(sub(s.q, prev)), 1000, 1e-6, 'длина — по шагу от точки');
  assert.ok(s.hl!.some(h => !h.own), 'стена, от которой направление, подсвечена пунктиром');
  const off20: V3 = [12, 16, 0], par = at([off20[0] + 1000 + 10, off20[1] - 750, 0]);   // фартук: 20 мм от стены, вдоль неё
  const t = snapPoint(c, B, [], par.x, par.y, 0, { ...O, prev: off20, dirs: [[C, W]] })!;
  near(off(t.q, C, W), 20, 1e-6, 'параллель: 20 мм от стены по всей длине');
  // направления по осям не дублируются: у оси от предыдущей уже есть след
  const ax = at([800 + 1003, -600 + 2, 0]);
  const a = snapPoint(c, B, [], ax.x, ax.y, 0, { ...O, refs: [prev], prev, dirs: [[[0, 0, 0], [1000, 0, 0]]] })!;
  near(a.q[1], -600, 1e-9, 'вдоль оси — след предыдущей');
});

test('план: пересечения — след опорной точки со стеной, две линии, продолжение', () => {
  const { c, B, at } = plan();
  const R: V3 = [1000, 500, 0];                                     // её след по x = 1000 пересекает стену в y = −750
  const p = at([1004, -745, 0]);
  const s = snapPoint(c, B, [], p.x, p.y, 0, { ...O, refs: [R], segs: [wall] })!;
  nearV(s.q, [1000, -750, 0], 1e-9, 'точно на пересечении'); assert.deepEqual(s.lines, ['w']);
  const cr: Seg = { id: 'x', a: [0, -1500, 0], b: [2000, 0, 0] };   // крест-накрест со стеной в [1000, −750]
  const x = snapPoint(c, B, [], p.x, p.y, 0, { ...O, segs: [wall, cr] })!;
  nearV(x.q, [1000, -750, 0], 1e-9, 'две линии'); assert.deepEqual([...x.lines!].sort(), ['w', 'x'], 'соединится с обеими');
  const e = at([2000 + 0.8 * 520, -1500 - 0.6 * 520 + 4, 0]);       // за концом стены
  const ex = snapPoint(c, B, [], e.x, e.y, 0, { ...O, ext: [[C, W]] })!;
  near(off(ex.q, C, W), 0, 1e-9, 'на продолжении'); near(norm(sub(ex.q, W)), 500, 1e-6, 'от конца — по шагу');
  assert.equal(ex.lines, undefined, 'продолжение только ведёт');
  const none = snapPoint(c, B, [], e.x, e.y, 0, { ...O })!;
  assert.equal(none.kind, 'grid', 'не взял стену — продолжения нет');
});

test('3D: на уровне — на косую линию; по оси от точки — там, где ось её пересекла', () => {
  const cam: Cam = { yaw: -0.5, pitch: 0.6, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam), sc = (q: V3) => project(cam, B, q);
  const from: V3 = [0, -3000, 0], q0: V3 = [1200, -900, 0], p = sc(q0);
  const s = snap3d(cam, B, [], [], p.x + 3, p.y + 2, { refs: [from], from, step: 100, nodePx: 12, axisPx: 10, trackPx: 8, linePx: 10, segs: [wall] })!;
  assert.equal(s.kind, 'line'); near(off(s.q, C, W), 0, 1e-6, 'на линии'); near(s.q[2], 0, 1e-9); assert.deepEqual(s.lines, ['w']);
  const up: Seg = { id: 'v', a: [3000, -1000, 0], b: [3000, -1000, 2500] };
  const v = snap3d(cam, B, [], [], p.x + 3, p.y + 2, { refs: [from], from, dirs: [[up.a, up.b]], step: 100, nodePx: 12, axisPx: 10, trackPx: 8, linePx: 10, segs: [wall, up] })!;
  near(off(v.q, C, W), 0, 1e-6, 'вертикаль не даёт направлений на полу — точка всё так же на стене');
  const ax = sc([800 + 3, -3000 + 2400, 0]);                         // от from по y: стена в y = −600 при x = 800
  const a = snap3d(cam, B, [], [], ax.x, ax.y, { refs: [from], from: [800, -3000, 0], step: 100, nodePx: 12, axisPx: 10, trackPx: 8, linePx: 10, segs: [wall] })!;
  assert.equal(a.kind, 'line'); assert.equal(a.axis, 1); nearV(a.q, [800, -600, 0], 1e-6, 'ось × стена'); assert.deepEqual(a.lines, ['w']);
});
