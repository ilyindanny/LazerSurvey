// Ноль — знак вида, не точка чертежа (решение 069): новый чертёж без узлов. Пересчёт вид не трогает (074): экран —
// система лазера; что не двигалось в числах, не двигается на экране, лазер стоит.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newScene } from '../src/app/doc.ts';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { toView, viewFrame } from '../src/engine/view.ts';
import { near, nearV } from './engine_util.ts';

test('новый чертёж: узлов нет, ноль — знак вида, лазер над ним', () => {
  const sc = newScene(); assert.equal(sc.nodes.size, 0); nearV(toView(viewFrame(sc), [0, 0, 0]), [0, 0, 130], 1e-9);
});

test('пересчёт: вид и лазер стоят, на экране двигается только то, что двигалось в числах', () => {
  const s = new Scene(); s.zero = { at: [3000, 2000, -500], angle: 0.3 };            // ноль в стороне от чертежа
  const W = s.wall([1000, -1000], [1000, 1000], 2000, -130); const [BL] = s.faces.get(W)!.loop as [string];
  const far = s.node([-1500, 500, 0]);                                            // отдельно, ничем не связан
  s.coord(BL, 0, 1100);                                                           // одно число: стена на 100 глубже
  const f0 = viewFrame(s), { scene } = solve(s), f1 = viewFrame(scene);
  nearV(toView(f1, [0, 0, 0]), toView(f0, [0, 0, 0]), 0, 'лазер на экране на месте');
  for (const id of s.faces.get(W)!.loop) near(scene.p(id)[0] - s.p(id)[0], 100, 1e-9, `${id}: стена на 100 глубже`);
  nearV(toView(f1, scene.p(far)), toView(f0, s.p(far)), 0, 'несвязанный узел на экране на месте');
});
