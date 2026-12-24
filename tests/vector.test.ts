// Вектор в растяжке по осям (этап 5, решения 001, 017, 019; docs/spec/vector.md): прострел от известной точки до цели —
// длина даёт цели одну ось; кто начал мерить первым, тот задаёт; кольца запрещены; источник стоит.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { near, nearV, wall } from './engine_util.ts';

const all = (s: Scene) => [...s.nodes.keys()];

test('точка на стене по вектору вдоль стены: встаёт по длине и держит свою вертикаль — край стены за ней едет; источник и край за лучом стоят', () => {
  const { s, W, BL, BR, TR, TL } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.coord(A, 1, -500); const v = s.vector(A, B, 1, 1100);                                             // B: g 500 → 600
  const { scene, report } = solve(s);
  nearV(scene.p(B), [1000, 600, 1000], 1e-9, 'B'); nearV(scene.p(A), [1000, -500, 1000], 1e-9, 'A');
  for (const id of [BR, TR]) nearV(scene.p(id), [1000, 1100, s.p(id)[2]], 1e-9, `${id}: +100`);
  for (const id of [BL, TL]) nearV(scene.p(id), s.p(id), 1e-9, `${id} стоит`);
  assert.ok(report.setters.includes(v)); assert.deepEqual(report.problems, []);
});

test('вертикальный вектор — точно; источник стоит', () => {
  const { s, W, BL } = wall(); const lo = s.pointOnFace(W, 1500, 0), hi = s.pointOnFace(W, 1500, 1800);
  s.coord(lo, 2, 0); s.coord(BL, 2, 0); s.vector(lo, hi, 2, 1750);
  const { scene } = solve(s);
  nearV(scene.p(hi), [1000, 500, 1750], 1e-9, 'hi'); nearV(scene.p(lo), [1000, 500, 0], 1e-9, 'lo');
});

test('косой вектор: цель берёт одну ось — корень из длины и разницы по двум другим осям', () => {
  const s = new Scene(); const S = s.node([500, 0, 100]), T = s.node([1200, 300, 100]);
  s.coord(S, 0, 500); s.vector(S, T, 0, 800);
  const { scene } = solve(s);
  nearV(scene.p(T), [500 + Math.sqrt(800 ** 2 - 300 ** 2), 300, 100], 1e-9, 'T');
});

test('вектор без длины ничего не делает', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.vector(A, B, 1, null);
  const { scene, report } = solve(s);
  for (const id of all(s)) nearV(scene.p(id), s.p(id), 1e-9, id);
  assert.deepEqual(report.setters, []);
});

test('вектор короче расстояния по двум другим осям — сообщение, цель не трогается', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), C = s.pointOnFace(W, 1800, 500);
  s.vector(A, C, 0, 100);
  const { scene, report } = solve(s);
  assert.ok(report.problems.some(p => p.includes('короче')), report.problems.join('; '));
  nearV(scene.p(C), s.p(C), 1e-9, 'C');
});

test('вектор из точки в неё же — не считается', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000); s.vector(A, A, 1, 300);
  const { scene, report } = solve(s);
  assert.ok(report.problems.some(p => p.includes('в неё же'))); nearV(scene.p(A), s.p(A), 1e-9, 'A');
});

test('кольцо запрещено (как в Excel): обратный вектор — только проверка с расхождением', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  const v1 = s.vector(A, B, 1, 1200), v2 = s.vector(B, A, 1, 1300);
  const { scene, report } = solve(s);
  assert.ok(report.setters.includes(v1) && !report.setters.includes(v2));
  assert.ok(report.problems.some(p => p.includes(v2) && p.includes('кольцо')));
  near(scene.p(B)[1], 700, 1e-9, 'B по первому вектору');
  near(report.checks.find(c => c.meas === v2)!.diff, 100, 1e-9, 'расхождение проверки');
});

test('кто первый начал мерить, тот задаёт; второе — проверка; отметка «задаёт» перебивает', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.coord(A, 1, -500); s.coord(B, 1, 520); const v = s.vector(A, B, 1, 1000);
  let r = solve(s);
  near(r.scene.p(B)[1], 520, 1e-9, 'B по своей координате'); near(r.report.checks.find(c => c.meas === v)!.diff, -20, 1e-9, 'вектор — проверка');
  const s2 = s.clone(); s2.meas = s2.meas.filter(m => m.id !== v); s2.vector(A, B, 1, 1000, { setter: true });
  r = solve(s2); near(r.scene.p(B)[1], 500, 1e-9, 'вектор с отметкой «задаёт»');
  const s3 = s.clone(); s3.meas = s3.meas.filter(m => m.id !== v && !(m.kind === 'coord' && m.node === B)); s3.vector(A, B, 1, 1000, { setter: false });
  r = solve(s3); near(r.scene.p(B)[1], 500, 1e-9, 'с отметкой «не задаёт» — проверка: B не трогает (стоит как нарисован)');
});

test('цепочка уровней: источник второго вектора сам задан первым вектором', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000), C = s.pointOnFace(W, 1900, 1000);
  s.coord(A, 1, -500); s.vector(B, C, 1, 350); s.vector(A, B, 1, 1100);      // порядок записи — не порядок счёта
  const { scene } = solve(s);
  near(scene.p(B)[1], 600, 1e-9, 'B'); near(scene.p(C)[1], 950, 1e-9, 'C от нового места B');
});

test('цель слева от источника — вектор кладёт её влево', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 1500, 1000), B = s.pointOnFace(W, 500, 1000);
  s.coord(A, 1, 500); s.vector(A, B, 1, 1200);
  near(solve(s).scene.p(B)[1], -700, 1e-9, 'B');
});

test('вектор от стены к отдельной колонне — колонна встаёт по длине целиком; стена стоит', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 1000, 0);
  const c0 = s.node([600, 0, 0]), c1 = s.node([600, 0, 2000]); s.line(c0, c1);
  s.coord(A, 0, 1000); s.vector(A, c0, 0, 300);
  const { scene, report } = solve(s);
  near(scene.p(c0)[0], 700, 1e-9, 'низ колонны'); near(scene.p(c1)[0], 700, 1e-9, 'верх колонны — над низом');
  for (const id of s.faces.get(W)!.loop) nearV(scene.p(id), s.p(id), 1e-9, `угол ${id}`);
  assert.deepEqual(report.problems, []);
});

test('кольцо через куски: из стены в колонну и обратно — второй вектор только проверка', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 1000, 0), B = s.pointOnFace(W, 1000, 1500);
  const c0 = s.node([600, 0, 0]), c1 = s.node([600, 0, 1500]); s.line(c0, c1);
  s.coord(A, 0, 1000); const v1 = s.vector(A, c0, 0, 300), v2 = s.vector(c1, B, 0, 450);
  const { scene, report } = solve(s);
  assert.ok(report.setters.includes(v1) && !report.setters.includes(v2)); assert.ok(report.problems.some(p => p.includes(v2) && p.includes('кольцо')));
  near(scene.p(c1)[0], 700, 1e-9, 'колонна по первому'); near(report.checks.find(c => c.meas === v2)!.diff, 150, 1e-9, 'расхождение второго');
});

test('повторный пересчёт с векторами ничего не меняет', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.coord(A, 1, -500); s.vector(A, B, 1, 1100);
  const once = solve(s).scene, twice = solve(once).scene;
  for (const id of all(s)) nearV(twice.p(id), once.p(id), 1e-9, id);
});
