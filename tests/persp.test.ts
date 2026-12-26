// Перспектива (решение 057, research/015-perspective): камера с углом обзора; параллельный вид — частный случай.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basis, clipPoly, clipSeg, eye, NEAR_MM, project, ray, regauge, unproject, zoomAt, type Cam } from '../src/app/camera.ts';
import { add, cross, dot, norm, scale, sub, type V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const persp = (extra: Partial<Cam> = {}): Cam => ({ yaw: -0.6, pitch: 0.45, s: 0.15, cx: 420, cy: 330, fov: Math.PI / 3, fd: 800, px: 500, py: 300, ...extra });
const pts = (n: number): V3[] => Array.from({ length: n }, () => [rnd() * 6000 - 3000, rnd() * 6000 - 3000, rnd() * 3000] as V3);

test('угол 0 — ровно прежний параллельный вид: экран, луч, точка на глубине', () => {
  const c: Cam = { yaw: -0.6, pitch: 0.45, s: 0.15, cx: 420, cy: 330, fov: 0, px: 500, py: 300 }, B = basis(c);
  assert.equal(eye(c, B), null);
  for (const q of pts(50)) {
    const p = project(c, B, q); near(p.x, c.cx + c.s * dot(q, B.r), 1e-9); near(p.y, c.cy - c.s * dot(q, B.u), 1e-9);
    nearV(unproject(c, B, p.x, p.y, p.d), q, 1e-6, 'экран → глубина → та же точка');
    nearV(ray(c, B, p.x, p.y).dir, B.f, 1e-12, 'лучи параллельны');
  }
});

test('перспектива: экран → мир → экран без потерь; луч под точкой экрана проходит через то, что там видно', () => {
  const c = persp(), B = basis(c), P = eye(c, B)!;
  for (const q of pts(200)) {
    const p = project(c, B, q); if (p.z <= NEAR_MM) continue;
    nearV(unproject(c, B, p.x, p.y, p.d), q, 1e-6, 'точка на своей глубине');
    const r = ray(c, B, p.x, p.y), w = sub(q, r.o);
    assert.ok(norm(cross(w, r.dir)) / norm(r.dir) < 1e-6, 'луч проходит через точку');
    near(p.z, dot(sub(q, P.E), B.f), 1e-9, 'глубина от глаза');
  }
  // на плоскости резкости — как в параллельном виде
  const q = unproject(c, B, 640, 210, c.fd!); const p = project(c, B, q);
  near(p.x, c.cx + c.s * dot(q, B.r), 1e-6); near(p.y, c.cy - c.s * dot(q, B.u), 1e-6);
  // середина экрана — прямо по взгляду: луч под ней идёт вдоль f
  nearV(ray(c, B, c.px!, c.py!).dir, B.f, 1e-12);
});

test('перекалибровка: плоскость резкости на другую глубину — на экране ничего не сдвинулось', () => {
  for (let i = 0; i < 20; i++) {
    const c = persp({ yaw: rnd() * 6, pitch: rnd() * 2 - 1, fd: rnd() * 2000 }), B = basis(c), qs = pts(30);
    const before = qs.map(q => project(c, B, q)), E0 = eye(c, B)!.E;
    regauge(c, B, rnd() * 4000 - 1000);
    nearV(eye(c, B)!.E, E0, 1e-6, 'глаз на месте');
    qs.forEach((q, k) => { const a = before[k]!, b = project(c, B, q); if (a.z > NEAR_MM) { near(b.x, a.x, 1e-6); near(b.y, a.y, 1e-6); } });
  }
});

test('приблизил — глаз ближе во столько же раз, угол тот же: перспектива не пропадает', () => {
  const c = persp(), B = basis(c), D0 = eye(c, B)!.D;
  zoomAt(c, 2, c.px!, c.py!); near(eye(c, B)!.D, D0 / 2, 1e-9);
  // то, что заполняет экран, выглядит одинаково: ящик, приближенный вдвое и уменьшенный вдвое, — те же отношения на экране
  const a = persp({ fd: 0 }), b = persp({ fd: 0 }); const Ba = basis(a); zoomAt(b, 2, b.px!, b.py!);
  const F = eye(a, Ba)!.F;                                          // приблизил к середине экрана — её точка на месте
  const box = (k: number): V3[] => [[0, 0, 0], [1000, 0, 0], [1000, 0, 1000], [0, 0, 1000], [0, 1000, 0], [1000, 1000, 1000]].map(v => add(F, scale(sub(v as V3, F), k)));
  const pa = box(1).map(q => project(a, Ba, q)), pb = box(0.5).map(q => project(b, Ba, q));
  const w = (P: { x: number; y: number }[], i: number, j: number) => Math.hypot(P[i]!.x - P[j]!.x, P[i]!.y - P[j]!.y);
  near(w(pb, 4, 5) / w(pb, 0, 1), w(pa, 4, 5) / w(pa, 0, 1), 1e-9, 'отношения дальнего и ближнего — те же');
});

test('за спиной глаза: отрезок и многоугольник отсекаются ближней плоскостью', () => {
  const c = persp(), B = basis(c), P = eye(c, B)!;
  const front = add(P.E, scale(B.f, 1000)), back = add(P.E, scale(B.f, -1000));
  const s = clipSeg(c, B, back, front)!; near(dot(sub(s[0], P.E), B.f), NEAR_MM, 1e-9, 'обрезан у ближней плоскости'); nearV(s[1], front, 1e-9);
  assert.equal(clipSeg(c, B, back, add(back, B.r)), null, 'целиком за спиной — нет');
  const poly = clipPoly(c, B, [back, add(front, B.r), add(front, B.u)]);
  assert.ok(poly.length >= 3 && poly.every(q => dot(sub(q, P.E), B.f) >= NEAR_MM - 1e-9), 'многоугольник — только перед глазом');
});

test('прилипание в перспективе: ось вверх, уровень по шагу, «напротив» опорной — там, куда показывает курсор', async () => {
  const { snap3d } = await import('../src/app/snap.ts');
  const c = persp({ s: 0.2, fd: 0 }), B = basis(c), sc = (q: V3) => project(c, B, q), from: V3 = [1000, -500, 0];
  const up = sc([1000, -500, 1234]); const s1 = snap3d(c, B, [], [], up.x, up.y, { from, refs: [from], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s1.kind, 'axis'); assert.equal(s1.axis, 2); nearV(s1.q, [1000, -500, 1200], 1e-6, 'ось высоты, по шагу');
  const fl = sc([2345, 678, 0]); const s2 = snap3d(c, B, [], [], fl.x, fl.y, { from, refs: [from], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  nearV(s2.q, [2300, 700, 0], 1e-6, 'уровень — по шагу');
  const R: V3 = [2345, 900, 1500], tr = sc([2349, 896, 0]);
  const s3 = snap3d(c, B, [], [], tr.x, tr.y, { from, refs: [from, R], step: 100, nodePx: 12, axisPx: 10, trackPx: 8 })!;
  assert.equal(s3.kind, 'track'); nearV(s3.q, [2345, 900, 0], 1e-6, 'опорная выше — «напротив» неё на уровне (089)');
});
