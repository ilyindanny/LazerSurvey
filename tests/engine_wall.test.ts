// Движок: одна стена в 3D (растяжка по осям, 074) — сдвиг, разворот, продолжение, точки на стене, повторная координата,
// повторный пересчёт. Векторы — этап 5 (прежние проверки векторов удалены вместе с полем 071, решение 077).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../src/engine/solve.ts';
import type { Scene } from '../src/engine/scene.ts';
import { dist, near, nearV, wall } from './engine_util.ts';

const all = (s: Scene) => [...s.nodes.keys()];

test('одно число у угла — стена сдвигается целиком, точно', () => {
  const { s, BL } = wall(); s.coord(BL, 0, 1100);
  const { scene, report } = solve(s);
  for (const id of all(s)) nearV(scene.p(id), [s.p(id)[0] + 100, s.p(id)[1], s.p(id)[2]], 1e-3, id);
  assert.deepEqual(report.problems, []);
});

test('два числа по глубине у низа — стена разворачивается сдвигом по глубине (074): углы по числам, вертикали прямые, вдоль и по высоте — как была', () => {
  const { s, BL, BR, TR, TL } = wall(); s.coord(BL, 0, 1100); s.coord(BR, 0, 1300);
  const { scene } = solve(s);
  near(scene.p(BL)[0], 1100, 1e-6, 'BL'); near(scene.p(BR)[0], 1300, 1e-6, 'BR');
  near(scene.p(TL)[0], 1100, 1e-6, 'TL над BL'); near(scene.p(TR)[0], 1300, 1e-6, 'TR над BR');
  for (const id of [BL, BR, TR, TL]) { near(scene.p(id)[1], s.p(id)[1], 1e-9, `${id} вдоль`); near(scene.p(id)[2], s.p(id)[2], 1e-9, `${id} высота`); }
  near(dist(scene.p(BL), scene.p(BR)), Math.hypot(2000, 200), 1e-6, 'длина — гипотенуза: плата за то, что оси не мешают друг другу');
});

test('продолжение: угол и точка на середине низа — дальний угол на продолжении прямой', { todo: 'открытый вопрос растяжки (research/021-axes, 077): грань, которую числа разворачивают, — плоскость через свои точки' }, () => {
  const { s, W, BL, BR } = wall(); const M = s.pointOnFace(W, 1000, 0);
  assert.ok(s.faces.get(W)!.loop.includes(M), 'точка на ребре входит в обход грани');
  s.coord(BL, 0, 1100); s.coord(M, 0, 1150);
  const { scene } = solve(s);
  near(scene.p(BR)[0], 1200, 0.3, 'BR b');
  near(dist(scene.p(BL), scene.p(M)), 1000, 0.3, 'точка держит расстояние от ближнего конца');
});

test('точка внутри одинокой стены, замеренная по нормали, переносит стену', () => {
  const { s, W } = wall(); const P = s.pointOnFace(W, 700, 900); s.coord(P, 0, 1080);
  const { scene } = solve(s);
  for (const id of all(s)) near(scene.p(id)[0], 1080, 0.05, `b ${id}`);
});

test('стена держится углами, точку внутри прижали — стена ломается по точке, углы на месте', () => {
  const { s, W, BL, BR, TR, TL } = wall(); const P = s.pointOnFace(W, 1000, 1000);
  for (const c of [BL, BR, TR, TL]) for (let a = 0; a < 3; a++) s.coord(c, a as 0 | 1 | 2, s.p(c)[a]!);
  s.coord(P, 0, 950);
  const { scene } = solve(s);
  nearV(scene.p(P), [950, 0, 1000], 0.05, 'точка');
  for (const c of [BL, BR, TR, TL]) nearV(scene.p(c), s.p(c), 1e-3, c);
});

test('повторная координата той же оси заменяет прежнюю', () => {
  const { s, BL } = wall(); s.coord(BL, 0, 1100); s.coord(BL, 0, 1050);
  assert.equal(s.meas.length, 1); near(solve(s).scene.p(BL)[0], 1050, 1e-3, 'BL');
});

test('пересчёт не трогает входной чертёж (отмена — это прежний чертёж); повторный пересчёт ничего не сдвигает', () => {
  const { s, W, BL, BR } = wall(); const P = s.pointOnFace(W, 300, 700); s.coord(BL, 0, 1100); s.coord(BR, 0, 1300); s.coord(P, 2, 750);
  const before = all(s).map(id => [...s.p(id)]);
  const r1 = solve(s);
  all(s).forEach((id, k) => nearV(s.p(id), before[k] as [number, number, number], 0, `вход ${id}`));
  const r2 = solve(r1.scene);
  for (const id of all(s)) nearV(r2.scene.p(id), r1.scene.p(id), 0.02, `повтор ${id}`);
});

test('опечатка и исправление числом при сдвиге — точно как сразу верно', () => {
  const { s, BL } = wall(); s.coord(BL, 0, 11000);
  const typo = solve(s).scene; typo.coord(BL, 0, 1100);
  const fixed = solve(typo).scene;
  const ok = wall().s; ok.coord(BL, 0, 1100); const good = solve(ok).scene;
  for (const id of all(s)) nearV(fixed.p(id), good.p(id), 1e-3, id);
});
