// Опорные точки и направляющие (решение 054, research/013-snap): координата берётся у опорной точки, если курсор у её
// следа; иначе — шаг сетки; шаг мельчает при приближении. Опорных точек немного — не магнитит всё ко всему.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basis, project, type Cam, type Turn } from '../src/app/camera.ts';
import { gridStep, snap3d, snapPoint } from '../src/app/snap.ts';
import type { V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

const TOP: Turn = { yaw: 0, pitch: Math.PI / 2 };
const STEPS = [10, 50, 100, 500, 1000];

test('шаг мельчает при приближении: 100 → 50 → 10 мм, к чему видно, к тому и липнет', () => {
  assert.equal(gridStep(0.1, 10, STEPS), 100, 'комната на экране — 100');
  assert.equal(gridStep(0.2, 10, STEPS), 50, 'ближе — 50');
  assert.equal(gridStep(1, 10, STEPS), 10, 'деталь — 10');
  assert.equal(gridStep(0.01, 10, STEPS), 1000, 'издалека — 1000');
});

test('план: отступ 20 мм от стены — линия чувствует его от опорной точки; без опорной — шаг сетки', () => {
  const c: Cam = { ...TOP, s: 0.2, cx: 400, cy: 300 }, B = basis(c), at = (q: V3) => project(c, B, q);
  const R: V3 = [1500, -1980, 0];                                   // конец отрезка 20 мм от стены y = −2000
  const p = at([2610, -1990, 0]);                                   // курсор в 2 пикселях от следа отступа
  const s = snapPoint(c, B, [], p.x, p.y, 0, { refs: [R], step: 50, nodePx: 12, trackPx: 8, grid: true })!;
  assert.equal(s.kind, 'track'); near(s.q[1], -1980, 1e-9, 'отступ 20 мм взят у опорной'); near(s.q[0], 2600, 1e-9, 'другая координата — по шагу 50');
  assert.equal(s.guides!.length, 1, 'направляющая от опорной'); nearV(s.guides![0]![0], R, 1e-9, 'идёт от опорной точки');
  const g = snapPoint(c, B, [], p.x, p.y, 0, { refs: [], step: 50, nodePx: 12, trackPx: 8, grid: true })!;
  assert.equal(g.kind, 'grid'); near(g.q[1], -2000, 1e-9, 'без опорной — шаг сетки');
});

test('план: две опорные — точка на пересечении их следов; далеко от следов — не липнет', () => {
  const c: Cam = { ...TOP, s: 0.2, cx: 400, cy: 300 }, B = basis(c), at = (q: V3) => project(c, B, q);
  const refs: V3[] = [[1234, 0, 0], [0, -777, 0]];
  const p = at([1240, -770, 0]);
  const s = snapPoint(c, B, [], p.x, p.y, 0, { refs, step: 50, nodePx: 12, trackPx: 8, grid: true })!;
  nearV(s.q, [1234, -777, 0], 1e-9, 'пересечение следов'); assert.equal(s.guides!.length, 2);
  const far = at([1234 + 60, -777 - 60, 0]);                        // 12 пикселей от обоих следов
  const f = snapPoint(c, B, [], far.x, far.y, 0, { refs, step: 50, nodePx: 12, trackPx: 8, grid: true })!;
  assert.equal(f.kind, 'grid'); nearV(f.q, [1300, -850, 0], 1e-9, 'дальше порога — шаг сетки');
  // опорная с другой глубины ведёт так же: координаты на плоскости вида
  const d = snapPoint(c, B, [], p.x, p.y, 0, { refs: [[1234, 0, 2500], [0, -777, -300]], step: 50, nodePx: 12, trackPx: 8, grid: true })!;
  nearV(d.q, [1234, -777, 0], 1e-9, 'опорные на других высотах — точка всё равно на рабочей плоскости');
});

test('3D: ведёшь по оси вверх — ловится высота опорной точки, где бы она ни стояла', () => {
  const cam: Cam = { yaw: -0.5, pitch: 0.4, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam), sc = (q: V3) => project(cam, B, q);
  const from: V3 = [1000, -500, 0], R: V3 = [3000, -2000, 735];
  const up = sc([1000, -500, 745]);
  const s = snap3d(cam, B, [], [], up.x, up.y, { from, refs: [from, R], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s.kind, 'axis'); assert.equal(s.axis, 2); nearV(s.q, [1000, -500, 735], 1e-9, 'высота опорной');
  assert.equal(s.guides!.length, 1); nearV(s.guides![0]![0], R, 1e-9, 'направляющая от опорной');
  const n = snap3d(cam, B, [], [], up.x, up.y, { from, refs: [from], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  nearV(n.q, [1000, -500, 700], 1e-9, 'без опорной — по шагу');
});

test('3D: на уровне и на стене — координаты опорных точек и шаг; на стене точка не уходит с её плоскости', () => {
  const cam: Cam = { yaw: -0.5, pitch: 0.4, s: 0.2, cx: 500, cy: 400 }; const B = basis(cam), sc = (q: V3) => project(cam, B, q);
  const from: V3 = [1000, -500, 0], R: V3 = [2345, 900, 1500];
  const fl = sc([2352, 310, 0]);
  const s = snap3d(cam, B, [], [], fl.x, fl.y, { from, refs: [from, R], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s.kind, 'track'); nearV(s.q, [2345, 300, 0], 1e-9, 'x — у опорной (она выше), y — по шагу');
  assert.ok(s.guides!.some(([a]) => near3(a, [2345, 900, 0])), 'направляющая по уровню от основания опорной');
  assert.ok(s.guides!.some(([a, b]) => near3(a, R) && near3(b, [2345, 900, 0])), 'и вниз от самой опорной');
  const wall = { id: 'w', pts: [[0, -2000, 0], [3000, -2000, 0], [3000, -2000, 2500], [0, -2000, 2500]] as V3[] };
  const w = sc([1711, -2000, 1490]);
  const f = snap3d(cam, B, [], [wall], w.x, w.y, { from, refs: [from, R], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(f.kind, 'face'); nearV(f.q, [1700, -2000, 1500], 1e-9, 'на стене: высота опорной, вдоль — по шагу');
});

function near3(a: V3, b: V3): boolean { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6; }
