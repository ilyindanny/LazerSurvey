// Точка на линии (решение 056): линия делится, грани с этим ребром получают точку; ровная стена на плане — новый угол.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newScene, wallRegular, type WallRec } from '../src/app/doc.ts';
import { fillLoop, wallSegment, wallSplit } from '../src/app/tools/ops.ts';
import { splitLine } from '../src/engine/edit.ts';
import { flatness } from '../src/engine/scene.ts';
import type { V3 } from '../src/engine/vec.ts';
import { near, nearV } from './engine_util.ts';

const lineOf = (sc: ReturnType<typeof newScene>, a: string, b: string) => [...sc.lines.values()].find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a))?.id;

test('точка на линии: квадрат, затянутый гранью, — точка встаёт в обход грани, плоскость тянется и за ней', () => {
  const sc = newScene(); const p = [[0, 0, 0], [1000, 0, 0], [1000, -1000, 0], [0, -1000, 0]].map(v => sc.node(v as V3));
  const f = fillLoop(sc, p)!; const lines0 = sc.lines.size;
  const n = splitLine(sc, lineOf(sc, p[0]!, p[1]!)!, [400, 3, 0])!;
  nearV(sc.p(n), [400, 0, 0], 1e-9, 'на самой линии — ближайшая её точка');
  assert.equal(sc.lines.size, lines0 + 1, 'линия стала двумя');
  assert.ok(lineOf(sc, p[0]!, n) && lineOf(sc, n, p[1]!) && !lineOf(sc, p[0]!, p[1]!), 'концы — через новую точку');
  assert.deepEqual(sc.faces.get(f)!.loop, [p[0], n, p[1], p[2], p[3]], 'грань — пять углов, новая точка на своём месте обхода');
  sc.moveNode(n, [400, 300, 0]);
  assert.ok(flatness(sc.faces.get(f)!.loop.map(id => sc.p(id))) < 1e-9, 'потянул точку в плоскости — грань за ней, плоская');
  assert.equal(splitLine(sc, lineOf(sc, p[1]!, p[2]!)!, [1000, -0.2, 0]), null, 'у самого конца — это уже конец');
});

test('точка на линии: связь «узел на линии» переходит на ту половину, где узел стоит; линию объекта не разделить', () => {
  const sc = newScene(); const a = sc.node([0, 0, 0]), b = sc.node([1000, 0, 0]), m = sc.node([700, 0, 0]);
  const l = sc.line(a, b); sc.rels.push({ kind: 'on', a: m, from: a, to: b, d: 700 });
  const n = splitLine(sc, l, [300, 0, 0])!;
  const r = sc.rels[0]!; assert.ok(r.kind === 'on' && r.from === n && r.to === b); if (r.kind === 'on') near(r.d, 400, 1e-9, 'от новой точки 400');
  const o = sc.box([2000, 0, 0], [1, 0, 0], [0, -1, 0], [500, 500, 500]);
  const ol = sc.objs.get(o)!.lines[0]!; const e = sc.lines.get(ol)!;
  const mid = sc.p(e.a).map((v, k) => (v + sc.p(e.b)[k]!) / 2) as V3;
  assert.equal(splitLine(sc, ol, mid), null, 'линия ровного объекта не делится');
});

test('ровная стена на плане: точка — новый угол змейки ребром, стена остаётся ровной; пол под комнатой получает точку', () => {
  const sc = newScene(); const w: WallRec = { id: 'w1', bottom: [], top: [], faces: [], height: 2500, closed: false };
  const p = [[0, 0], [3000, 0], [3000, -2000], [0, -2000]].map(([x, y]) => sc.node([x!, y!, 0]));
  for (let i = 0; i < 4; i++) { const a = p[i]!, b = p[(i + 1) % 4]!; sc.line(a, b); wallSegment(sc, w, a, b); }
  const floor = fillLoop(sc, p)!; assert.ok(w.closed && wallRegular(sc, w));
  const nb = wallSplit(sc, w, 0, 0.4)!;
  nearV(sc.p(nb), [1200, 0, 0], 1e-9, 'низ на доле 0,4'); const nt = w.top[1]!;
  nearV(sc.p(nt), [1200, 0, 2500], 1e-9, 'верх над ним'); assert.ok(lineOf(sc, nb, nt), 'вертикальное ребро');
  assert.equal(w.bottom.length, 5); assert.equal(w.faces.length, 5); assert.ok(wallRegular(sc, w), 'стена ровная');
  assert.ok(sc.faces.get(floor)!.loop.includes(nb), 'пол получил точку');
  const last = wallSplit(sc, w, 4, 0.5)!;                         // замыкающий отрезок: от (0, −2000) к (0, 0)
  nearV(sc.p(last), [0, -1000, 0], 1e-9); assert.equal(w.faces.length, 6); assert.ok(wallRegular(sc, w), 'и на замыкающем — ровная');
  // точка только на низу (на других видах) — у грани пять углов, это уже не ровная стена
  const lb = lineOf(sc, w.bottom[2]!, w.bottom[3]!)!; splitLine(sc, lb, [3000, -1000, 0]);
  assert.ok(!wallRegular(sc, w), 'точка на ребре без угла — стена становится линиями и гранями');
});
