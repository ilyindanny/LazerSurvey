// Движок: базовая математика — повороты, разреженная система, триангуляция, вектор, подгонка.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minimalRotation, rayHit, rigidFit } from '../src/engine/field.ts';
import { triangulate } from '../src/engine/surface.ts';
import { vectorTarget } from '../src/engine/solve.ts';
import { Skyline } from '../src/engine/sparse.ts';
import { det, mm, mv, nearestRotation, rotVec, tr, type M3, type V3 } from '../src/engine/vec.ts';
import { near } from './engine_util.ts';

test('ближайший поворот: из повёрнутой и растянутой матрицы достаёт поворот', () => {
  const R = rotVec([0.3, -0.2, 0.9]);
  const S: M3 = [2, 0, 0, 0, 0.5, 0, 0, 0, 1.3];
  const Q = nearestRotation(mm(R, S));
  for (let k = 0; k < 9; k++) near(Q[k]!, R[k]!, 1e-9, `R${k}`);
  near(det(Q), 1, 1e-12, 'det');
  // вырожденная (плоская) матрица — всё равно поворот с det = +1
  const flat = nearestRotation(mm(R, [1, 0, 0, 0, 1, 0, 0, 0, 0]));
  near(det(flat), 1, 1e-9, 'det плоской');
  const I = mm(tr(flat), flat); for (let k = 0; k < 9; k++) near(I[k]!, k % 4 === 0 ? 1 : 0, 1e-9, 'ортонормальность');
});

test('разреженная система (профильный Холецкий) решает так же, как плотная', () => {
  const n = 60; const A = Array.from({ length: n }, () => new Array(n).fill(0) as number[]);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) A[i]![i]! += 4;
  for (let e = 0; e < 150; e++) {
    const i = Math.floor(rnd() * n), j = Math.floor(rnd() * n); if (i === j) continue; const w = rnd();
    A[i]![i]! += w; A[j]![j]! += w; A[i]![j]! -= w; A[j]![i]! -= w;
  }
  const pairs: [number, number][] = []; for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) if (A[i]![j]) pairs.push([i, j]);
  const sky = new Skyline(n, pairs); const val = new Float64Array(sky.size);
  for (const [i, j] of pairs) val[sky.slot(i, j)] += A[i]![j]!;
  assert.ok(sky.factor(val));
  const b = new Float64Array(n).map(() => rnd() - 0.5);
  const x = sky.solve(val, b);
  for (let i = 0; i < n; i++) near(A[i]!.reduce((s, a, j) => s + a * x[j]!, 0), b[i]!, 1e-9, `строка ${i}`);
});

test('триангуляция: невыпуклый Г-образный многоугольник и точки внутри', () => {
  const L: [number, number][] = [[0, 0], [2000, 0], [2000, 800], [800, 800], [800, 2000], [0, 2000]];
  const area = (t: [number, number, number], P: [number, number][]) => { const [a, b, c] = t.map(i => P[i]!) as [[number, number], [number, number], [number, number]]; return ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2; };
  const tris = triangulate(L, []);
  near(tris.reduce((s, t) => s + Math.abs(area(t, L)), 0), 2000 * 800 + 800 * 1200, 1e-6, 'площадь');
  for (const t of tris) { const c = t.map(i => L[i]!).reduce((s, p) => [s[0] + p[0] / 3, s[1] + p[1] / 3], [0, 0]); assert.ok(!(c[0] > 800 && c[1] > 800), 'треугольник вне многоугольника'); }
  const inner: [number, number][] = [[400, 400], [1500, 400], [400, 1500]];
  const t2 = triangulate(L, inner);
  for (let k = 0; k < inner.length; k++) assert.ok(t2.some(t => t.includes(L.length + k)), `точка ${k} — вершина треугольников`);
  near(t2.reduce((s, t) => s + Math.abs(area(t, [...L, ...inner])), 0), 2000 * 800 + 800 * 1200, 1e-6, 'площадь с точками');
});

test('вектор: общий трёхмерный случай — одна координата цели из трёх координат источника, двух цели и длины', () => {
  const S: V3 = [100, -200, 300], T: V3 = [400, 50, 0];
  // ось h: h = S.h ± √(L² − Δb² − Δg²), знак — с той стороны, где цель стоит сейчас (ниже источника)
  const out = vectorTarget(S, T, 2, 500)!;
  near(out[2], 300 - Math.sqrt(500 ** 2 - 300 ** 2 - 250 ** 2), 1e-9, 'h');
  assert.equal(out[0], 400); assert.equal(out[1], 50);
  near(Math.hypot(out[0] - S[0], out[1] - S[1], out[2] - S[2]), 500, 1e-9, 'длина');
  assert.equal(vectorTarget(S, T, 2, 300), null, 'короче расстояния по двум другим осям — не сходится');
  // ось g, цель слева от источника
  near(vectorTarget([0, 0, 0], [0, -500, 0], 1, 600)![1], -600, 1e-12, 'знак');
});

test('кратчайший поворот переводит a в b и не крутит вокруг них', () => {
  const a: V3 = [1, 0, 0], b: V3 = [0.6, 0.8, 0];
  const R = minimalRotation(a, b); const x = mv(R, a); for (let k = 0; k < 3; k++) near(x[k]!, b[k]!, 1e-12, 'a→b');
  const z = mv(R, [0, 0, 1]); near(z[2], 1, 1e-12, 'ось поворота ⟂ a, b');
  const back = mv(minimalRotation(a, [-1, 0, 0]), a); near(back[0], -1, 1e-9, 'на 180°');
});

test('жёсткая подгонка: два числа по глубине у низа стены — поворот вокруг вертикали; без наклона', () => {
  const P: V3[] = [[1000, -1000, 0], [1000, 1000, 0], [1000, 1000, 2000], [1000, -1000, 2000]];
  const f = rigidFit(P, [{ k: 0, a: 0, v: 1100 }, { k: 1, a: 0, v: 1300 }], 2828, true);
  const top = mv(f.R, P[2]!).map((v, k) => v + f.t[k]!);
  near(top[0], 1300, 1e-3, 'верх правый b'); near(top[2], 2000, 1e-6, 'верх правый h — без наклона');
  // числа, которых поворот вокруг вертикали не объясняет (косой верх) — подгонка их не выполняет
  const g = rigidFit(P, [{ k: 2, a: 2, v: 2100 }, { k: 3, a: 2, v: 1900 }], 2828, true);
  near(mv(g.R, P[2]!)[2] + g.t[2], 2000, 1e-3, 'наклона нет');
});

test('луч до края многоугольника: расстояние со знаком, ребро и доля', () => {
  const sq: [number, number][] = [[0, 0], [2000, 0], [2000, 2000], [0, 2000]];
  const l = rayHit([300, 500], [-1, 0], sq)!; near(l.s, -300, 1e-12, 'влево'); assert.equal(l.k, 3); near(l.tau, 0.75, 1e-12, 'доля');
  const d = rayHit([300, 500], [0, -1], sq)!; near(d.s, -500, 1e-12, 'вниз'); assert.equal(d.k, 0);
});
