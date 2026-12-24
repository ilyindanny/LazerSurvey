// Движок: базовая математика — триангуляция грани с точками внутри (поверхность грани, растяжка).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { triangulate } from '../src/engine/surface.ts';
import { near } from './engine_util.ts';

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

