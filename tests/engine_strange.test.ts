// Движок: странные случаи — пустой чертёж, одинокий узел, два отдельных тела, точка в углу, огромная опечатка,
// кольцо через тела, вектор от основы к приклеенному, невыпуклая грань с точками.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solveField as solve } from '../src/engine/solve.ts';
import { box, dist, near, nearV, wall } from './engine_util.ts';

test('пустой чертёж и одинокий узел: считается без ошибок; замеренный узел встаёт по числу', () => {
  assert.deepEqual(solve(new Scene()).report.problems, []);
  const s = new Scene(); const n = s.node([100, 200, 300]); const m = s.node([0, 0, 0]); s.coord(n, 2, 350);
  const { scene } = solve(s); nearV(scene.p(n), [100, 200, 350], 1e-9, 'n'); nearV(scene.p(m), [0, 0, 0], 1e-9, 'm');
});

test('точка, поставленная в угол, — это сам угол (прилипание), а не новый узел', () => {
  const { s, W, BL } = wall(); assert.equal(s.pointOnFace(W, 0, 0), BL); assert.equal(s.faces.get(W)!.loop.length, 4);
});

test('два отдельных тела: замер одного не трогает другое; вектор между ними переносит второе целиком', () => {
  const s = new Scene(); const A = s.wall([1000, -2000], [1000, -500], 2000); const B = s.wall([1000, 500], [1000, 2000], 2000);
  const a = s.faces.get(A)!.loop[1]!, b = s.faces.get(B)!.loop[0]!;
  s.coord(a, 0, 1100);
  let r = solve(s);
  for (const id of s.faces.get(B)!.loop) nearV(r.scene.p(id), s.p(id), 1e-3, `B ${id}`);
  s.coord(a, 1, -500); s.vector(a, b, 1, 1100);
  r = solve(s);
  // длина вектора — в пространстве: a стоит на b = 1100, цель на b = 1000, поэтому по g уходит √(1100² − 100²)
  const dg = -500 + Math.sqrt(1100 ** 2 - 100 ** 2) - 500;
  for (const id of s.faces.get(B)!.loop) near(r.scene.p(id)[1] - s.p(id)[1], dg, 1e-3, `B ${id} g`);
});

test('кольцо через тела: вектор из тела 1 в тело 2 и обратно — второй только проверка', () => {
  const s = new Scene(); const A = s.wall([1000, -2000], [1000, -500], 2000); const B = s.wall([1000, 500], [1000, 2000], 2000);
  const a1 = s.faces.get(A)!.loop[1]!, a2 = s.faces.get(A)!.loop[2]!, b1 = s.faces.get(B)!.loop[0]!, b2 = s.faces.get(B)!.loop[3]!;
  const v1 = s.vector(a1, b1, 1, 1100); const v2 = s.vector(b2, a2, 1, 1000);
  const { report } = solve(s);
  assert.ok(report.setters.includes(v1) && !report.setters.includes(v2));
  assert.ok(report.problems.some(p => p.includes(v2)));
});

test('вектор от основы к приклеенному разрешён: розетка встаёт по вектору целиком', () => {
  const { s, W } = wall(); const sock = s.boxOnFace(W, 900, 900, [80, 30, 80]); const P = s.pointOnFace(W, 300, 900);
  s.coord(P, 1, -700); s.vector(P, s.objs.get(sock)!.nodes[0]!, 1, 650);
  const { scene, report } = solve(s);
  assert.deepEqual(report.problems, []);
  const b = box(scene, sock); near(b.lo[1], -50, 1e-3, 'g'); near(b.hi[1] - b.lo[1], 80, 0.05, 'ширина');
});

test('огромная опечатка не ломает счёт: всё конечно, повторный ввод верного числа возвращает на место', () => {
  const { s, W, BL } = wall(); const win = s.boxOnFace(W, 700, 800, [600, 100, 800]); s.coord(BL, 0, 1e7);
  const r1 = solve(s); for (const id of s.nodes.keys()) assert.ok(r1.scene.p(id).every(Number.isFinite), id);
  const s2 = r1.scene.clone(); s2.coord(BL, 0, 1000);
  const r2 = solve(s2); nearV(box(r2.scene, win).lo, [900, -300, 800], 1e-3, 'окно на месте');
});

test('невыпуклая грань (Г) с точками внутри: точки скользят, грань цела; замер по нормали переносит грань', () => {
  const s = new Scene();
  const L = [[0, 0], [2000, 0], [2000, 800], [800, 800], [800, 2000], [0, 2000]].map(([g, h]) => s.node([1500, g! - 1000, h!]));
  const f = s.face(L); const p1 = s.pointOnFace(f, 300, 1500), p2 = s.pointOnFace(f, 1500, 300);
  s.coord(p1, 1, -600); s.coord(p2, 0, 1520);
  const { scene, report } = solve(s);
  assert.deepEqual(report.problems, []);
  nearV(scene.p(p1), [1520, -600, 1500], 1e-3, 'p1');
  for (const id of L) { near(scene.p(id)[0], 1520, 0.05, `${id} b`); near(scene.p(id)[1], s.p(id)[1], 0.05, `${id} g`); }
});

test('наклонная стена (не по осям лазера): замер по нормали переносит её по нормали, вдоль — точка скользит', () => {
  const s = new Scene(); const W = s.wall([1200, -1000], [800, 1000], 2400);
  const P = s.pointOnFace(W, 1000, 1200); const n0 = s.p(P);
  s.coord(P, 0, n0[0] + 50);
  const { scene } = solve(s);
  for (const id of s.faces.get(W)!.loop) near(scene.p(id)[0] - s.p(id)[0], 50, 0.05, `${id} b`);
  near(dist(scene.p(P), n0), 50, 0.05, 'точка ушла на 50');
});
