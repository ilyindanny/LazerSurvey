// Точка на линии (решение 056): линия делится, грани с этим ребром получают точку; ровная стена на плане — новый угол.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newScene, seat, setWallHeight, wallRegular, wallSeats, type WallRec } from '../src/app/doc.ts';
import { fillLoop, wallSegment, wallSplit } from '../src/app/tools/ops.ts';
import { exportDxf3d } from '../src/engine/dxf3d.ts';
import { splitLine } from '../src/engine/edit.ts';
import { flatness } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { cross, norm, sub, type V3 } from '../src/engine/vec.ts';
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
  assert.equal(splitLine(sc, lineOf(sc, p[1]!, p[2]!)!, [1000, -0.005, 0]), null, 'ближе сотой к концу — это уже конец (083)');
  assert.ok(splitLine(sc, lineOf(sc, p[1]!, p[2]!)!, [1000, -0.1, 0]), 'десятая от конца — уже своё место');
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
  // точка только на низу (линия к стене, точка на других видах) — лежит на кромке, стена ровная (064)
  const lb = lineOf(sc, w.bottom[2]!, w.bottom[3]!)!; const e = splitLine(sc, lb, [3000, -1000, 0])!;
  assert.ok(wallRegular(sc, w), 'точка на кромке стену не ломает');
  const c = wallSplit(sc, w, 2, 0.25)!; nearV(sc.p(c), [3000, -500, 0], 1e-9, 'новый угол рядом с точкой на кромке');
  assert.ok(wallRegular(sc, w) && w.faces.length === 7, 'угол на кромке с точкой — стена ровная, точка осталась на своей части');
  sc.moveNode(e, [3100, -1000, 0]); assert.ok(!wallRegular(sc, w), 'точку сдвинули с кромки — стена становится линиями и гранями');
});

test('точка на линии держится за линию (064); рукой двигаешь только то, что взял (065)', () => {
  const sc = newScene(); const a = sc.node([0, 0, 0]), b = sc.node([1000, 0, 0]); const l = sc.line(a, b);
  const n = splitLine(sc, l, [300, 0, 0])!; const r = sc.rels.find(x => x.a === n)!;
  assert.ok(r.kind === 'on' && r.from === a && r.to === b); if (r.kind === 'on') near(r.d, 300, 1e-9, 'от ближнего конца');
  sc.moveNode(a, [0, 600, 0]);
  nearV(sc.p(n), [300, 0, 0], 1e-9, 'конец потянул рукой — точка на линии стоит на месте');
  assert.ok(!sc.rels.some(x => x.a === n), 'её связь с той прямой снята: линия теперь другая');
});

test('случай автора: точка на ребре угла стены, угол потянул к балке — точка стоит, стена не плывёт', () => {
  const sc = newScene(); const w: WallRec = { id: 'w1', bottom: [], top: [], faces: [], height: 2700, closed: false };
  const p = [[0, -750], [0, 0], [2000, 0]].map(([x, y]) => sc.node([x!, y!, 0]));
  for (let i = 0; i < 2; i++) { sc.line(p[i]!, p[i + 1]!); wallSegment(sc, w, p[i]!, p[i + 1]!); }
  const t1 = w.top[1]!, at2400 = splitLine(sc, lineOf(sc, p[1]!, t1)!, [0, 0, 2400])!;   // двойное касание по ребру
  sc.moveNode(t1, [0, -173.649, 2400]);                                  // верхний угол — к балке
  nearV(sc.p(at2400), [0, 0, 2400], 1e-9, 'точка на 2400 там, где поставил');
  nearV(sc.p(p[1]!), [0, 0, 0], 1e-9, 'низ угла на месте');
});

test('ровная стена держит точки на кромках, когда правишь её как стену: высота и угол на плане (065)', () => {
  const sc = newScene(); const w: WallRec = { id: 'w1', bottom: [], top: [], faces: [], height: 2500, closed: false };
  const p = [[0, 0], [3000, 0], [3000, -2000]].map(([x, y]) => sc.node([x!, y!, 0]));
  for (let i = 0; i < 2; i++) { sc.line(p[i]!, p[i + 1]!); wallSegment(sc, w, p[i]!, p[i + 1]!); }
  const low = splitLine(sc, lineOf(sc, p[0]!, p[1]!)!, [1000, 0, 0])!;          // линия на полу пришла к стене
  const side = splitLine(sc, lineOf(sc, p[1]!, w.top[1]!)!, [3000, 0, 900])!;   // спереди — к ребру угла на 900
  const top = splitLine(sc, lineOf(sc, w.top[1]!, w.top[2]!)!, [3000, -500, 2500])!;
  assert.ok(wallRegular(sc, w), 'точки на кромках — стена ровная');
  setWallHeight(sc, w, 2700);
  nearV(sc.p(side), [3000, 0, 900], 1e-9, 'на ребре угла — прежние 900 от низа'); nearV(sc.p(top), [3000, -500, 2700], 1e-9, 'на верху — с верхом');
  assert.ok(wallRegular(sc, w), 'стену подняли — ровная');
  const seats = wallSeats(sc, [w]);                                       // угол на плане тянется ребром (как в input)
  sc.moveNode(p[0]!, [0, 300, 0]); sc.moveNode(w.top[0]!, [0, 300, 2700]); seat(sc, seats);
  const u = [3000, -300, 0].map(v => v / Math.hypot(3000, 300)) as V3;
  nearV(sc.p(low), [u[0] * 1000, 300 + u[1] * 1000, 0] as V3, 1e-6, 'точка на низу — на прежних 1000 от своего угла, на кромке');
  assert.ok(wallRegular(sc, w), 'угол потянули — стена ровная, точка с ней');
  assert.ok(sc.rels.some(r => r.kind === 'on' && r.a === low), 'и держится за кромку');
});

test('DXF: стена с точкой на кромке — одна грань-четырёхугольник (3DFACE), линия низа — две, по точке', () => {
  const sc = newScene(); const w: WallRec = { id: 'w1', bottom: [], top: [], faces: [], height: 2500, closed: false };
  const a = sc.node([0, 0, 0]), b = sc.node([3000, 0, 0]); sc.line(a, b); wallSegment(sc, w, a, b);
  splitLine(sc, lineOf(sc, a, b)!, [1000, 0, 0]);
  const t = exportDxf3d(sc).text;
  assert.equal((t.match(/\n0\n3DFACE\n/g) ?? []).length, 1, 'грань — одним 3DFACE'); assert.equal((t.match(/\n0\nPOLYLINE\n/g) ?? []).length, 0);
  assert.equal((t.match(/\n0\nLINE\n/g) ?? []).length, sc.lines.size, 'линии — как в чертеже, низ двумя кусками');
});

test('замер двигает стену — точка на её кромке плывёт вместе с ней, остаётся на кромке', () => {
  const sc = newScene(); const w: WallRec = { id: 'w1', bottom: [], top: [], faces: [], height: 2500, closed: false };
  const a = sc.node([0, -1000, 0]), b = sc.node([3000, -1000, 0]); sc.line(a, b); wallSegment(sc, w, a, b);
  const e = splitLine(sc, lineOf(sc, a, b)!, [1000, -1000, 0])!;
  sc.coord(a, 1, -1040); sc.coord(b, 1, -1040);                       // стену намерили на 40 мм дальше
  const { scene } = solve(sc), A = scene.p(a), Bq = scene.p(b), E = scene.p(e), u = sub(Bq, A);
  near(norm(cross(sub(E, A), u)) / norm(u), 0, 0.05, 'точка на прямой низа стены');
  near(E[1], -1040, 0.05, 'и уехала со стеной');
});
