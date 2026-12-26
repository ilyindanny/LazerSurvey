// Точка на ножке (093, spec/point.md, решение 015): точка в точку не входит; подведённая вплотную может стать точкой на
// ножке у соседки — едет за ней, свои числа двигают только её, стену не держит, ни с кем не сводится.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { carrierOf, deleteNode, leaveLine, removePoint, weldNodes } from '../src/engine/edit.ts';
import { holdOnFaces } from '../src/app/doc.ts';
import { nearV, wall } from './engine_util.ts';

const glued = () => {
  const { s, W, BL, BR, TR, TL } = wall(); const P = s.pointOnFace(W, 1000, 1000), S = s.node([1000, 20, 1000]);
  s.stalks.set(S, P); return { s, W, P, S, BL, BR, TR, TL };
};

test('едет за соседкой: соседку подвинуло её число — точка на ножке с тем же отступом', () => {
  const { s, P, S } = glued(); s.coord(P, 2, 1200); s.coord(P, 1, 100);
  const { scene } = solve(s);
  nearV(scene.p(P), [1000, 100, 1200], 1e-9, 'P'); nearV(scene.p(S), [1000, 120, 1200], 1e-9, 'S за P');
});

test('своё число двигает только её; стену она не держит и не тянет', () => {
  const { s, W, P, S, BL, BR, TR, TL } = glued(); s.coord(S, 2, 1100); s.coord(S, 0, 950);
  const { scene } = solve(s);
  nearV(scene.p(S), [950, 20, 1100], 1e-9, 'S'); nearV(scene.p(P), s.p(P), 1e-9, 'P стоит');
  for (const id of [BL, BR, TR, TL]) nearV(scene.p(id), s.p(id), 1e-9, `${id} стоит`);
  holdOnFaces(s); assert.ok(!s.faces.get(W)!.inner.includes(S), 'не точка стены, хоть и лежит на ней');
});

test('ни с кем не сводится, даже стоя на месте соседки', () => {
  const { s, P, S } = glued(); s.moveNode(S, [...s.p(P)] as [number, number, number], true);
  assert.equal(weldNodes(s), 0); assert.ok(s.nodes.has(S) && s.nodes.has(P));
});

test('сохраняется в файле; соседку удалили — становится обычной точкой', () => {
  const { s, P, S } = glued();
  assert.equal(Scene.fromJSON(JSON.parse(JSON.stringify(s.toJSON()))).stalks.get(S), P);
  assert.equal(s.clone().stalks.get(S), P);
  deleteNode(s, P); assert.ok(s.nodes.has(S)); assert.equal(s.stalks.size, 0);
});

test('сходит с линии: линия под ней срастается, её числа остаются', () => {
  const s = new Scene(); const a = s.node([0, 0, 0]), b = s.node([0, 0, 2000]); s.line(a, b);
  const n = s.splitEdge(a, b, 0.5); s.coord(n, 2, 1000);
  assert.equal(s.lines.size, 2);
  assert.ok(leaveLine(s, n));
  const ls = [...s.lines.values()]; assert.equal(ls.length, 1); assert.deepEqual([ls[0]!.a, ls[0]!.b].sort(), [a, b].sort());
  assert.ok(s.nodes.has(n)); assert.ok(!s.rels.some(r => r.a === n)); assert.ok(s.meas.some(m => m.kind === 'coord' && m.node === n));
});

test('носитель (098): на стене, на линии, на ножке, в воздухе; угол — узел чертежа', () => {
  const { s, W, P, S, BL } = glued(); const a = s.node([0, 0, 0]), b = s.node([0, 0, 2000]); s.line(a, b);
  const L = s.splitEdge(a, b, 0.5), air = s.node([500, 500, 500]);
  assert.equal(carrierOf(s, P)?.on, 'wall'); assert.equal(carrierOf(s, L)?.on, 'line'); assert.equal(carrierOf(s, S)?.on, 'stalk');
  assert.equal(carrierOf(s, air)?.on, 'air'); assert.equal(carrierOf(s, BL), null); assert.equal(carrierOf(s, a), null);
  assert.ok(removePoint(s, L) && s.lines.size === 4 + 1, 'с линии — линия срослась'); assert.ok(!removePoint(s, BL) && s.nodes.has(BL), 'угол стоит');
  void W;
});

test('точки образмерки ни с чем не сводятся, даже совпав числами; углы чертежа сводятся (093, 098)', () => {
  const { s, W } = wall(); const a = s.pointOnFace(W, 500, 1000), b = s.pointOnFace(W, 700, 1000);
  s.moveNode(b, [...s.p(a)] as [number, number, number], true);
  const c1 = s.node([0, 0, 0]), e = s.node([0, 1000, 0]), f = s.node([0, -1000, 0]), c2 = s.newId('n');
  s.nodes.set(c2, { id: c2, p: [0, 0, 0.004] }); s.line(c1, e); s.line(c2, f);                       // угол, нарисованный дважды
  assert.equal(weldNodes(s), 1); assert.ok(s.nodes.has(a) && s.nodes.has(b), 'обе точки на месте'); assert.ok(!(s.nodes.has(c1) && s.nodes.has(c2)), 'углы свелись');
});
