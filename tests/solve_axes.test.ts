// Пересчёт приложения — растяжка по осям (решение 074): что сверх стенда research/021-axes — отчёт и память стороны.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { near } from './engine_util.ts';

test('растяжка: точку, которую число увело бы за луч, держит луч; в отчёте сказано; на луче она помнит сторону', () => {
  // стена поперёк синего луча (жёсткая по b) в 30 мм перед ним, но наклонена в плане: правый край в 10 мм от луча
  const s = new Scene(); const A = s.node([30, -1000, 0]), B = s.node([10, 1000, 0]); s.line(A, B);
  s.coord(A, 0, 15);                                                          // стену глубже к лучу на 15
  const { scene, report } = solve(s);
  near(scene.p(A)[0], 15, 1e-9, 'по числу'); near(scene.p(B)[0], 0, 1e-9, 'край — на луче, не за ним');
  assert.deepEqual(report.stops, [{ node: B, beam: 0 }]);
  assert.ok(report.problems.some(p => p.startsWith('упёрлись в луч: синий — 1 точка')), report.problems.join('; '));
  assert.deepEqual(scene.nodes.get(B)!.side, [1, 0, 0]);
});

test('растяжка: число по другую сторону луча — противоречие в отчёте; высоты и ширины не тронуты', () => {
  const s = new Scene(); const A = s.node([200, 300, -100]), B = s.node([200, 900, -100]); s.line(A, B);
  s.coord(A, 0, -50);
  const { scene, report } = solve(s);
  assert.ok(report.problems.some(p => p.includes(`точка ${A}: по числам она за лучом «синий»`)), report.problems.join('; '));
  for (const id of [A, B]) { near(scene.p(id)[1], s.p(id)[1], 0, 'g'); near(scene.p(id)[2], s.p(id)[2], 0, 'h'); }
});
