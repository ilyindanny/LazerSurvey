// Граница внутри плоскости (решение 061): удалил линию между двумя гранями одной плоскости — грани слились в одну;
// точка, что только делила прямую, срастается; ровная стена, у которой так ушёл угол, остаётся ровной.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newScene, pruneWalls, wallRegular, type WallRec } from '../src/app/doc.ts';
import { fillLoop, wallSegment, wallSplit } from '../src/app/tools/ops.ts';
import { deleteLine, healNode } from '../src/engine/edit.ts';
import type { V3 } from '../src/engine/vec.ts';

const lineOf = (sc: ReturnType<typeof newScene>, a: string, b: string) => [...sc.lines.values()].find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a))?.id;

test('удалил линию между двумя гранями в одной плоскости — одна грань; не в одной — обе перестают быть гранями', () => {
  const sc = newScene(); const p = [[0, 0, 0], [1000, 0, 0], [2000, 0, 0], [2000, -1000, 0], [1000, -1000, 0], [0, -1000, 0]].map(v => sc.node(v as V3));
  const f1 = fillLoop(sc, [p[0]!, p[1]!, p[4]!, p[5]!])!, f2 = fillLoop(sc, [p[1]!, p[2]!, p[3]!, p[4]!])!;
  const r = deleteLine(sc, lineOf(sc, p[1]!, p[4]!)!);
  assert.deepEqual(r.facesRemoved, [f2], 'ушла вторая грань'); assert.ok(sc.faces.has(f1), 'первая осталась');
  assert.deepEqual(sc.faces.get(f1)!.loop, [p[0], p[1], p[2], p[3], p[4], p[5]], 'обход — по обеим, с начала первой');
  assert.ok(healNode(sc, p[1]!) && healNode(sc, p[4]!), 'точки, что только делили прямые, срослись');
  assert.deepEqual(sc.faces.get(f1)!.loop, [p[0], p[2], p[3], p[5]], 'грань — прямоугольник'); assert.ok(lineOf(sc, p[0]!, p[2]!), 'линия срослась');
  // сгиб: вторая грань поднята — не одна плоскость
  const s2 = newScene(); const q = [[0, 0, 0], [1000, 0, 0], [1000, -1000, 0], [0, -1000, 0], [2000, 0, 500], [2000, -1000, 500]].map(v => s2.node(v as V3));
  fillLoop(s2, [q[0]!, q[1]!, q[2]!, q[3]!]); fillLoop(s2, [q[1]!, q[4]!, q[5]!, q[2]!]);
  assert.equal(deleteLine(s2, lineOf(s2, q[1]!, q[2]!)!).facesRemoved.length, 2, 'на сгибе граней не стало');
});

test('срастается только точка, что ничего не держит: не на прямой, с третьей линией, с замером — остаётся', () => {
  const sc = newScene(); const a = sc.node([0, 0, 0]), m = sc.node([500, 0, 0]), b = sc.node([1000, 0, 0]), k = sc.node([700, 300, 0]);
  sc.line(a, m); sc.line(m, b); sc.line(b, k); sc.line(k, a);
  assert.ok(!healNode(sc, k), 'угол — не на прямой');
  sc.meas.push({ kind: 'coord', id: 'm1', node: m, axis: 0, value: 500 });
  assert.ok(!healNode(sc, m), 'с замером — остаётся'); sc.meas = [];
  const x = sc.node([500, -400, 0]); const lx = sc.line(m, x);
  assert.ok(!healNode(sc, m), 'с третьей линией — остаётся'); sc.lines.delete(lx);
  assert.ok(healNode(sc, m) && lineOf(sc, a, b) && !sc.nodes.has(m), 'ничего не держит — срослась');
});

test('срослась точка, на половине которой стоит другая точка: та остаётся на сросшейся линии (как при разрезе — на половине)', () => {
  const sc = newScene(); const a = sc.node([0, 0, 0]), b = sc.node([1000, 0, 0]), m = sc.node([300, 0, 0]), n = sc.node([700, 0, 0]);
  sc.line(a, m); sc.line(m, n); sc.line(n, b);
  sc.rels.push({ kind: 'on', a: m, from: a, to: b, d: 300 }, { kind: 'on', a: n, from: m, to: b, d: 400 });   // n — на половине m–b
  sc.meas.push({ kind: 'coord', id: 'c1', node: n, axis: 0, value: 700 });                       // n замерена — нужна
  assert.ok(healNode(sc, m), 'm ничего не держит — срослась, хоть n и стоит на её половине');
  assert.deepEqual(sc.rels.find(r => r.a === n), { kind: 'on', a: n, from: b, to: a, d: 300 }, 'n — на сросшейся линии a–b, от ближнего конца');
  assert.ok(lineOf(sc, a, n) && lineOf(sc, n, b) && !sc.nodes.has(m));
});

test('ровная стена: удалил ребро угла, который делил прямой отрезок, — плоскость одна, стена снова ровная', () => {
  const sc = newScene(); const w: WallRec = { id: 'w1', bottom: [], top: [], faces: [], height: 2500, closed: false };
  const p = [[0, 0], [3000, 0], [3000, -2000]].map(([x, y]) => sc.node([x!, y!, 0]));
  for (let i = 0; i < 2; i++) { sc.line(p[i]!, p[i + 1]!); wallSegment(sc, w, p[i]!, p[i + 1]!); }
  const nb = wallSplit(sc, w, 0, 0.4)!, nt = w.top[1]!;
  assert.equal(w.faces.length, 3); const edge = lineOf(sc, nb, nt)!;
  deleteLine(sc, edge); healNode(sc, nb); healNode(sc, nt);
  const [r] = pruneWalls(sc, [w]);
  assert.ok(r && wallRegular(sc, r), 'стена ровная'); assert.equal(r!.bottom.length, 3, 'угол ушёл'); assert.equal(r!.faces.length, 2);
  assert.deepEqual(sc.faces.get(r!.faces[0]!)!.loop, [p[0], p[1], w.top[2], w.top[0]], 'грань отрезка — четыре угла змейки');
});
