// Точка на грани держится за неё (решение 066): труба, нарисованная на стене, — точки стены; замер двигает стену —
// труба едет с ней (место от ближнего края и от низа, как окно); правка стены как стены везёт её; сдвинул рукой с
// грани — отпустила.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdOnFaces, newScene, releaseOffFaces, seat, wallSeats, type WallRec } from '../src/app/doc.ts';
import { wallSegment } from '../src/app/tools/ops.ts';
import { solveField as solve } from '../src/engine/solve.ts';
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

test('стену поправили как стену (угол на плане) — труба на ней на прежнем месте от ближнего угла; сдвинул рукой — отпустила', () => {
  const { sc, w, a, b, pipe, wall } = room(); holdOnFaces(sc);
  const seats = wallSeats(sc, [w]); sc.moveNode(b, [3000, -1300, 0]); sc.moveNode(w.top[1]!, [3000, -1300, 2700]); seat(sc, seats);
  const u = sub(sc.p(b), sc.p(a)), L = Math.hypot(u[0], u[1]); const e: V3 = [u[0] / L, u[1] / L, 0];
  const d = (p: string) => dot(sub(sc.p(p), sc.p(b)), e);
  near(d(pipe[1]!), -800, 1e-6, 'дальний от a край трубы — в 800 от ближнего угла b, как было');
  nearV(sc.p(pipe[1]!), [sc.p(b)[0] - e[0] * 800, sc.p(b)[1] - e[1] * 800, 1500], 1e-6, 'на стене и на прежней высоте');
  sc.moveNode(pipe[0]!, [2000, -800, 1500]); releaseOffFaces(sc, [], [pipe[0]!]);
  assert.ok(!sc.faces.get(wall)!.inner.includes(pipe[0]!), 'точку сняли с грани — грань её отпустила');
});
