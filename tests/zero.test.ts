// Ноль — знак вида, не точка чертежа (решение 069): новый чертёж без узлов; после пересчёта ноль переносится с чертежом
// (лучшее жёсткое совмещение) — на экране чертёж стоит, едет лазер; где бы ноль ни стоял.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newScene } from '../src/app/doc.ts';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { keepView, laserInView, toView, viewFrame } from '../src/engine/view.ts';
import { near, nearV } from './engine_util.ts';

test('новый чертёж: узлов нет, ноль — знак вида, лазер над ним', () => {
  const sc = newScene(); assert.equal(sc.nodes.size, 0); nearV(laserInView(viewFrame(sc)), [0, 0, 130], 1e-9);
});

test('пересчёт сдвинул чертёж — на экране он стоит, едет лазер, хотя ноль ни на чём не стоит', () => {
  const s = new Scene(); s.zero = { at: [3000, 2000, -500], angle: 0.3 };            // ноль в стороне от чертежа
  const W = s.wall([1000, -1000], [1000, 1000], 2000, -130); const [BL] = s.faces.get(W)!.loop as [string];
  s.coord(BL, 0, 1100);                                                           // одно число: стена на 100 глубже
  const f0 = viewFrame(s), { scene } = solve(s), f1 = viewFrame(scene);
  for (const id of s.nodes.keys()) nearV(toView(f1, scene.p(id)), toView(f0, s.p(id)), 1e-6, `узел ${id} на экране на месте`);
  near(Math.hypot(...laserInView(f1).map((v, i) => v - laserInView(f0)[i]!)), 100, 1e-6, 'лазер уехал на 100');
});

test('чертёж повернули числами — вид поворачивается с ним: жёсткий поворот на экране не виден', () => {
  const before = new Scene(); before.zero = { at: [0, 0, 0], angle: 0 };
  const ids = [[1000, -1000, 0], [1000, 1000, 0], [1500, 1000, 2000]].map(p => before.node(p as [number, number, number]));
  const after = before.clone(), a = 0.2, c = Math.cos(a), sn = Math.sin(a);
  for (const id of ids) { const p = after.p(id); after.p(id).splice(0, 2, c * p[0]! - sn * p[1]! + 70, sn * p[0]! + c * p[1]! - 40); }
  keepView(before, after);
  const f0 = viewFrame(before), f1 = viewFrame(after);
  for (const id of ids) nearV(toView(f1, after.p(id)), toView(f0, before.p(id)), 1e-9, id);
  near(after.zero!.angle, 0.2, 1e-12, 'поворот вида — как у чертежа');
});
