import { Scene } from '../../src/engine/scene.ts';
import { solveField as solve } from '../../src/engine/solve.ts';
import { pushIn } from '../../src/engine/edit.ts';
const f = (p: number[]) => '(' + p.map(v => v.toFixed(1)).join(', ') + ')';
const bbox = (s: Scene, o: string) => { const P = s.objs.get(o)!.nodes.map(n => s.p(n)); const lo = [0, 1, 2].map(a => Math.min(...P.map(p => p[a]!))), hi = [0, 1, 2].map(a => Math.max(...P.map(p => p[a]!))); return `b ${lo[0]!.toFixed(1)}…${hi[0]!.toFixed(1)} g ${lo[1]!.toFixed(1)}…${hi[1]!.toFixed(1)} h ${lo[2]!.toFixed(1)}…${hi[2]!.toFixed(1)}`; };
// 1. вдвинуть: стена с выпуклостью
for (const turn of ['none', 'yaw', 'tilt'] as const) {
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000); const [BL, BR, TR, TL] = s.faces.get(W)!.loop as string[];
  const MID = s.pointOnFace(W, 1000, 1000), RM = s.pointOnFace(W, 1800, 1000);
  for (const [n, v] of [[BL, 1000], [TL, 1000], [BR, 1060], [TR, 1060], [MID, 960]] as const) s.coord(n!, 0, v);
  const { scene } = solve(s);
  const box = scene.box([800, -800, 900], [0, 1, 0], [-1, 0, 0], [80, 30, 80]);
  const r = pushIn(scene, box, { turn });
  console.log('вдвинуть', turn, r.ok, r.face === W, 'сдвиг', r.shift.toFixed(1), 'утоплено', r.sunk.map(v => v.toFixed(1)).join(' '), bbox(scene, box));
  // потом стену двигают: розетка едет со стеной
  const s2 = scene.clone(); s2.coord(MID, 0, 900); const r2 = solve(s2);
  console.log('   стену у середины прижали на 60: розетка', bbox(r2.scene, box), 'итер', r2.report.iterations);
}
// 2. свободный кубик: один угол замерен; потом противоположный
{
  const s = new Scene(); const c = s.box([500, -200, 0], [0, 1, 0], [-1, 0, 0], [400, 300, 700]);
  const n = s.objs.get(c)!.nodes; s.coord(n[0]!, 0, 520);
  const r = solve(s); console.log('кубик, угол b 520:', bbox(r.scene, c));
  const s2 = r.scene.clone(); s2.coord(n[2]!, 0, 240); const r2 = solve(s2); console.log('   + передний угол b 240 (глубина 280):', bbox(r2.scene, c));
}
// 3. кубик на кубике
{
  const s = new Scene(); const A = s.box([800, -300, 0], [0, 1, 0], [-1, 0, 0], [600, 500, 800]);
  const topA = s.objs.get(A)!.faces[5]!;
  const B = s.box([800, -200, 800], [0, 1, 0], [-1, 0, 0], [300, 300, 300], { attach: { parent: { face: topA }, contact: 'bottom' } });
  s.coord(s.objs.get(A)!.nodes[4]!, 2, 850);   // верх нижнего кубика 850
  const r = solve(s); console.log('кубик на кубике: нижний', bbox(r.scene, A), '| верхний', bbox(r.scene, B), r.report.problems);
}
// 5. комната с полом и потолком; угол замерен
{
  const s = new Scene(); const room = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2500, { floor: true, ceiling: true });
  const F = room.walls[1]!; const lp = s.faces.get(F)!.loop;
  s.coord(lp[0]!, 0, 1050); s.coord(lp[1]!, 0, 1050);
  const r = solve(s); const ids = [...s.nodes.keys()];
  console.log('комната, фронт на 1050:', ids.map(id => f(r.scene.p(id))).join(' '), 'итер', r.report.iterations, r.report.ms.toFixed(0) + 'мс');
  const s2 = r.scene.clone(); s2.coord(lp[2]!, 2, 2600); const r2 = solve(s2);
  console.log('   + верх фронта справа 2600:', ids.map(id => f(r2.scene.p(id))).join(' '));
}
// 7. вектор вдоль той же стены
{
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000);
  s.coord(A, 1, -500); s.vector(A, B, 1, 1100); const r = solve(s);
  console.log('вектор вдоль стены 1100: B', f(r.scene.p(B)), 'углы', s.faces.get(W)!.loop.map(n => f(r.scene.p(n))).join(' '));
}
// 8–11
{
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000); const A = s.pointOnFace(W, 500, 1000), B = s.pointOnFace(W, 1500, 1000), C = s.pointOnFace(W, 1800, 500);
  s.vector(A, B, 1, null); let r = solve(s); console.log('вектор без длины: B', f(r.scene.p(B)));
  const s2 = new Scene(); const W2 = s2.wall([1000, -1000], [1000, 1000], 2000); const A2 = s2.pointOnFace(W2, 500, 1000), B2 = s2.pointOnFace(W2, 1500, 1000);
  s2.vector(A2, B2, 1, 1200); s2.vector(B2, A2, 1, 1300); r = solve(s2); console.log('кольцо:', r.report.problems, r.report.checks.map(c => c.meas + ' ' + c.diff.toFixed(1)));
  const s3 = s.clone(); s3.vector(A, C, 0, 100); r = solve(s3); console.log('короткий:', r.report.problems);
  const s4 = s.clone(); s4.setLength(s4.meas[0]!.id, 1100); s4.vector(B, C, 1, 400); r = solve(s4);
  console.log('цепочка: B', f(r.scene.p(B)), 'C', f(r.scene.p(C)), 'уровни', r.report.levels);
}
// 12. опечатка и исправление
{
  const s = new Scene(); const room = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
  const F = room.walls[1]!; const P = s.pointOnFace(F, 1500, 1000); const win = s.boxOnFace(F, 300, 900, [500, 80, 600]);
  const before = [...s.nodes.keys()].map(id => [...s.p(id)]);
  s.coord(P, 0, 1000);
  const r0 = solve(s);
  const s1 = r0.scene.clone(); s1.coord(P, 1, 5000); const r1 = solve(s1);      // опечатка: g 5000 вместо 500
  const s2 = r1.scene.clone(); s2.coord(P, 1, 500); const r2 = solve(s2);       // исправил
  const ok = r0.scene.clone(); ok.coord(P, 1, 500); const r3 = solve(ok);       // сразу верно
  const ids = [...s.nodes.keys()]; let md = 0; for (const id of ids) md = Math.max(md, Math.hypot(...r2.scene.p(id).map((v, k) => v - r3.scene.p(id)[k]!)));
  console.log('опечатка 5000 → 500: расхождение с «сразу верно» до', md.toFixed(2), 'мм; окно', bbox(r2.scene, win), 'vs', bbox(r3.scene, win));
}
