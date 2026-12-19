// Движок: одна стена в 3D — сдвиг, поворот, продолжение, точки на стене, векторы, кольца, уровни, повторный пересчёт.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveField as solve } from '../src/engine/solve.ts';
import type { Scene } from '../src/engine/scene.ts';
import { dist, near, nearV, wall } from './engine_util.ts';

const all = (s: Scene) => [...s.nodes.keys()];

test('одно число у угла — стена сдвигается целиком, точно', () => {
  const { s, BL } = wall(); s.coord(BL, 0, 1100);
  const { scene, report } = solve(s);
  for (const id of all(s)) nearV(scene.p(id), [s.p(id)[0] + 100, s.p(id)[1], s.p(id)[2]], 1e-3, id);
  assert.deepEqual(report.problems, []);
});

test('два числа по глубине у низа — стена поворачивается вокруг вертикали, длина и вертикальность держатся', () => {
  const { s, BL, BR, TR, TL } = wall(); s.coord(BL, 0, 1100); s.coord(BR, 0, 1300);
  const { scene } = solve(s);
  near(dist(scene.p(BL), scene.p(BR)), 2000, 0.5, 'длина низа');
  near(scene.p(TL)[0], 1100, 0.2, 'TL над BL'); near(scene.p(TR)[0], 1300, 0.2, 'TR над BR');
  near(scene.p(TL)[1], scene.p(BL)[1], 0.2, 'левое ребро вертикально'); near(scene.p(TR)[2], 2000, 0.2, 'высота');
});

test('продолжение: угол и точка на середине низа — дальний угол на продолжении прямой', () => {
  const { s, W, BL, BR } = wall(); const M = s.pointOnFace(W, 1000, 0);
  assert.ok(s.faces.get(W)!.loop.includes(M), 'точка на ребре входит в обход грани');
  s.coord(BL, 0, 1100); s.coord(M, 0, 1150);
  const { scene } = solve(s);
  near(scene.p(BR)[0], 1200, 0.3, 'BR b');
  near(dist(scene.p(BL), scene.p(M)), 1000, 0.3, 'точка держит расстояние от ближнего конца');
});

test('точка внутри стены, замеренная вдоль стены, скользит по стене; стена стоит', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.coord(A, 1, -500); s.vector(A, B, 1, 1100);
  const { scene } = solve(s);
  nearV(scene.p(B), [1000, 600, 1000], 1e-3, 'B');
  for (const id of s.faces.get(W)!.loop) nearV(scene.p(id), s.p(id), 0.05, `угол ${id}`);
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

test('вертикальный вектор — точно; источник стоит', () => {
  const { s, W, BL } = wall(); const lo = s.pointOnFace(W, 1500, 0), hi = s.pointOnFace(W, 1500, 1800);
  s.coord(lo, 2, 0); s.coord(BL, 2, 0); s.vector(lo, hi, 2, 1750);
  const { scene } = solve(s);
  nearV(scene.p(hi), [1000, 500, 1750], 1e-3, 'hi'); nearV(scene.p(lo), [1000, 500, 0], 1e-3, 'lo');
});

test('вектор без длины ничего не делает', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.vector(A, B, 1, null);
  const { scene, report } = solve(s);
  for (const id of all(s)) nearV(scene.p(id), s.p(id), 1e-3, id);
  assert.deepEqual(report.setters, []);
});

test('вектор короче расстояния по двум другим осям — сообщение, цель не трогается', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), C = s.pointOnFace(W, 1800, 500);
  s.vector(A, C, 0, 100);
  const { scene, report } = solve(s);
  assert.ok(report.problems.some(p => p.includes('короче')), report.problems.join('; '));
  nearV(scene.p(C), s.p(C), 1e-3, 'C');
});

test('вектор из точки в неё же — не считается', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000); s.vector(A, A, 1, 300);
  const { scene, report } = solve(s);
  assert.ok(report.problems.some(p => p.includes('в неё же')));
  nearV(scene.p(A), s.p(A), 1e-3, 'A');
});

test('кольцо запрещено (как в Excel): обратный вектор — только проверка с расхождением', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  const v1 = s.vector(A, B, 1, 1200); const v2 = s.vector(B, A, 1, 1300);
  const { scene, report } = solve(s);
  assert.ok(report.setters.includes(v1) && !report.setters.includes(v2));
  assert.ok(report.problems.some(p => p.includes(v2) && p.includes('кольцо')));
  near(scene.p(B)[1], 700, 1e-3, 'B по первому вектору');
  near(report.checks.find(c => c.meas === v2)!.diff, 100, 1e-3, 'расхождение проверки');
});

test('кто первый начал мерить, тот задаёт; второе — проверка (координата, потом вектор; и наоборот с отметкой)', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.coord(A, 1, -500); s.coord(B, 1, 520); const v = s.vector(A, B, 1, 1000);
  let r = solve(s);
  near(r.scene.p(B)[1], 520, 1e-3, 'B по своей координате'); near(r.report.checks.find(c => c.meas === v)!.diff, -20, 1e-3, 'вектор — проверка');
  const s2 = s.clone(); s2.meas = s2.meas.filter(m => m.id !== v); s2.vector(A, B, 1, 1000, { setter: true });
  r = solve(s2); near(r.scene.p(B)[1], 500, 1e-3, 'вектор с отметкой «задаёт»');
});

test('цепочка уровней: источник второго вектора сам задан первым вектором', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000), C = s.pointOnFace(W, 1900, 1000);
  s.coord(A, 1, -500); s.vector(A, B, 1, 1100); s.vector(B, C, 1, 350);
  const { scene, report } = solve(s);
  assert.equal(report.levels, 2);
  near(scene.p(B)[1], 600, 1e-3, 'B'); near(scene.p(C)[1], 950, 1e-3, 'C от нового места B');
});

test('цель слева от источника — вектор кладёт её влево', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 1500, 1000), B = s.pointOnFace(W, 500, 1000);
  s.coord(A, 1, 500); s.vector(A, B, 1, 1200);
  near(solve(s).scene.p(B)[1], -700, 1e-3, 'B');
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
