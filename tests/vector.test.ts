// Вектор в растяжке по осям (этап 5, решения 001, 017, 019; docs/spec/vector.md): прострел от известной точки до цели —
// длина даёт цели одну ось; кто начал мерить первым, тот задаёт; кольца запрещены; ведущий ведомым не тянется (088).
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

test('не дотягивается: пустые координаты уступают, бо́льшая первой, — цель скользит по стене к источнику, длина выходит (088)', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), C = s.pointOnFace(W, 1800, 500);
  s.vector(A, C, 0, 100);                                                    // поперёк стены 100, а по стене между ними 1393
  const { scene, report } = solve(s);                                        // уступает бо́льшая (по стене 1300 — до нуля), потом высота
  nearV(scene.p(C), [1000, -500, 900], 1e-6, 'C под A, на длину вектора'); nearV(scene.p(A), s.p(A), 1e-9, 'A стоит');
  assert.deepEqual(report.problems, []);
});

test('не дотягивается, и мешают числа — не дотянулся: цель как можно ближе, сообщение (088)', () => {
  const s = new Scene(); const S = s.node([200, 500, 500]), T = s.node([300, 800, 500]);
  s.coord(S, 1, 500); s.coord(S, 2, 500); s.coord(T, 1, 800); s.coord(T, 2, 500); s.vector(S, T, 0, 100);
  const { scene, report } = solve(s);
  nearV(scene.p(T), [200, 800, 500], 1e-9, 'T по своей оси — у источника');
  assert.ok(report.problems.some(p => p.includes('не дотягивается')), report.problems.join('; '));
});

test('поперёк оси цель на стене идёт за источником: прострел остаётся горизонтальным (088)', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 900);
  s.coord(A, 1, -500); s.coord(A, 2, 1200); s.vector(A, B, 1, 1100);        // A поднялась на 200
  const { scene } = solve(s);
  nearV(scene.p(B), [1000, -500 + Math.sqrt(1100 ** 2 - 100 ** 2), 1100], 1e-9, 'B на 100 ниже A, как нарисовано; длина — с этим наклоном');
});

test('поперёк оси цель в углу стоит — вектор чуть косой, циркуль по тому, что вышло (088)', () => {
  const { s, W, TR, BR } = wall(); const A = s.pointOnFace(W, 500, 1000);
  s.coord(A, 1, -500); s.coord(A, 2, 1200); s.vector(A, TR, 1, 1600);       // верх стены едет за A: 2200
  const { scene } = solve(s), g = -500 + Math.sqrt(1600 ** 2 - 1000 ** 2);
  nearV(scene.p(TR), [1000, g, 2200], 1e-9, 'TR'); near(scene.p(BR)[1], g, 1e-9, 'край стены — под ним');
});

test('источник на линии скользит вдоль неё за заданной целью; линия под ним целая (088)', () => {
  const s = new Scene(); const P1 = s.node([500, 100, 1000]), P2 = s.node([500, 2100, 1000]); s.line(P1, P2);
  const S = s.splitEdge(P1, P2, 0.25), T = s.node([500, 700, 200]);          // S: g 600; T на 100 правее
  s.coord(P1, 1, 200); s.coord(T, 1, 750); s.vector(S, T, 2, 1000);
  const { scene } = solve(s);
  nearV(scene.p(S), [500, 650, 1000], 1e-9, 'S за T по линии'); nearV(scene.p(T), [500, 750, 1000 - Math.sqrt(1000 ** 2 - 100 ** 2)], 1e-9, 'T');
  near(scene.p(P2)[1], 2200, 1e-9, 'конец линии едет с началом — линия не порвалась');
});

test('источник без чисел целью не тянется: стоит, где стоял, стена тянется от него (088)', () => {
  const s = new Scene(); const W = s.wall([1000, 100], [1000, 2100], 2000), [BL] = s.faces.get(W)!.loop as [string];
  const A = s.pointOnFace(W, 400, 1000), B = s.pointOnFace(W, 1400, 1000);
  s.coord(BL, 1, 100); s.vector(A, B, 1, 1200);
  const { scene } = solve(s);
  near(scene.p(A)[1], 500, 1e-9, 'A'); near(scene.p(B)[1], 1700, 1e-9, 'B');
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

test('кто первый начал мерить, тот задаёт; второе — проверка; перехватить нельзя — сначала отпусти (088)', () => {
  const { s, W } = wall(); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.coord(A, 1, -500); s.coord(B, 1, 520); const v = s.vector(A, B, 1, 1000);
  let r = solve(s);
  near(r.scene.p(B)[1], 520, 1e-9, 'B по своей координате'); near(r.report.checks.find(c => c.meas === v)!.diff, -20, 1e-9, 'вектор — проверка');
  const s2 = s.clone(); s2.meas = s2.meas.filter(m => m.id !== v); s2.vector(A, B, 1, 1000, { setter: true });
  r = solve(s2); near(r.scene.p(B)[1], 520, 1e-9, 'отметка «задаёт» число не перебивает — вектор проверяет');
  s2.meas = s2.meas.filter(m => !(m.kind === 'coord' && m.node === B));
  r = solve(s2); near(r.scene.p(B)[1], 500, 1e-9, 'число убрали — вектор задаёт');
  const s3 = s.clone(); s3.meas = s3.meas.filter(m => m.id !== v && !(m.kind === 'coord' && m.node === B)); s3.vector(A, B, 1, 1000, { setter: false });
  r = solve(s3); near(r.scene.p(B)[1], 500, 1e-9, 'с отметкой «не задаёт» — проверка: B не трогает (стоит как нарисован)');
});

test('цепочка: источник второго вектора сам задан первым вектором', () => {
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
