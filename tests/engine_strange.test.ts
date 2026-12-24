// Движок: странные случаи — пустой чертёж, одинокий узел, точка в углу, огромная опечатка, невыпуклая грань с точками,
// наклонная стена (открытый вопрос растяжки).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { box, dist, near, nearV, wall } from './engine_util.ts';

test('пустой чертёж и одинокий узел: считается без ошибок; замеренный узел встаёт по числу', () => {
  assert.deepEqual(solve(new Scene()).report.problems, []);
  const s = new Scene(); const n = s.node([100, 200, 300]); const m = s.node([0, 0, 0]); s.coord(n, 2, 350);
  const { scene } = solve(s); nearV(scene.p(n), [100, 200, 350], 1e-9, 'n'); nearV(scene.p(m), [0, 0, 0], 1e-9, 'm');
});

test('точка, поставленная в угол, — это сам угол (прилипание), а не новый узел', () => {
  const { s, W, BL } = wall(); assert.equal(s.pointOnFace(W, 0, 0), BL); assert.equal(s.faces.get(W)!.loop.length, 4);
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

test('наклонная стена (не по осям лазера): замер по нормали переносит её по нормали, вдоль — точка скользит', { todo: 'открытый вопрос растяжки (research/021-axes, 077): стена не по осям лазера — числа действуют вдоль лучей' }, () => {
  const s = new Scene(); const W = s.wall([1200, -1000], [800, 1000], 2400);
  const P = s.pointOnFace(W, 1000, 1200); const n0 = s.p(P);
  s.coord(P, 0, n0[0] + 50);
  const { scene } = solve(s);
  for (const id of s.faces.get(W)!.loop) near(scene.p(id)[0] - s.p(id)[0], 50, 0.05, `${id} b`);
  near(dist(scene.p(P), n0), 50, 0.05, 'точка ушла на 50');
});
