// Запросы точек (решение 014): галочка «эту ось мерю» живёт в чертеже, пересчёт её не читает; с точкой — сводится,
// удаляется, хранится; запрошенная точка идёт в DXF и не срастается как пустая.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { deleteNode, healNode, mergeNodes, splitLine } from '../src/engine/edit.ts';
import { exportDxf3d } from '../src/engine/dxf3d.ts';
import { solveField as solve } from '../src/engine/solve.ts';
import { wall } from './engine_util.ts';

test('запрос: ставится и снимается по оси, хранится в файле, пересчёт его не читает', () => {
  const { s, BL, TR } = wall();
  s.request(BL, 0, true); s.request(BL, 2, true); s.request(TR, 1, true); s.request(TR, 1, false);
  assert.ok(s.requested(BL, 0) && !s.requested(BL, 1) && s.requested(BL, 2));
  assert.ok(!s.req.has(TR), 'снял последний запрос — точки в списке нет');
  const back = Scene.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
  assert.ok(back.requested(BL, 0) && back.requested(BL, 2) && !back.requested(BL, 1), 'файл хранит запросы');
  assert.equal(Scene.fromJSON(JSON.parse(JSON.stringify(new Scene().toJSON()))).req.size, 0, 'чертёж без запросов — как был');
  const a = solve(s).scene, b = solve(wall().s).scene;
  for (const id of s.nodes.keys()) assert.deepEqual(a.p(id), b.p(id), 'запросы не двигают чертёж');
  assert.ok(a.requested(BL, 0), 'пересчёт запросы не теряет');
});

test('запрос с точкой: удалил — ушёл, свёл две точки — запросы вместе, точка с запросом не срастается в линию', () => {
  const { s, BL, BR, TR } = wall();
  s.request(BL, 0, true); deleteNode(s, BL); assert.ok(!s.req.has(BL));
  const n = s.node([1000, 300, 0]); s.request(n, 1, true); s.request(BR, 2, true);
  assert.ok(mergeNodes(s, BR, n)); assert.ok(s.requested(BR, 1) && s.requested(BR, 2) && !s.req.has(n), 'запросы сводимой точки — на оставшейся');
  const lid = [...s.lines.values()].find(l => (l.a === BR && l.b === TR) || (l.a === TR && l.b === BR))!.id;
  const m = splitLine(s, lid, [1000, 1000, 800])!; s.request(m, 0, true);
  assert.ok(!healNode(s, m) && s.nodes.has(m), 'запрошенная точка на ребре нужна — не срастается');
  s.request(m, 0, false); assert.ok(healNode(s, m), 'без запроса — срастается, как пустая');
});

test('DXF: запрошенная точка идёт слоем POINTS, точка без запросов и чисел — нет (014)', () => {
  const { s } = wall(); const p = s.node([700, 0, 900]), q = s.node([700, 200, 900]);
  s.request(p, 0, true);
  assert.equal(exportDxf3d(s).counts.points, 1, 'одна точка — запрошенная'); void q;
});
