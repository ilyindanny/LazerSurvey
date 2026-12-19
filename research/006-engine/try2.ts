import { Scene } from '../../src/engine/scene.ts';
import { solveField as solve } from '../../src/engine/solve.ts';
const f = (p: number[]) => '(' + p.map(v => v.toFixed(1)).join(', ') + ')';
const bbox = (s: Scene, o: string) => { const P = s.objs.get(o)!.nodes.map(n => s.p(n)); const lo = [0, 1, 2].map(a => Math.min(...P.map(p => p[a]!))), hi = [0, 1, 2].map(a => Math.max(...P.map(p => p[a]!))); return `b ${lo[0]!.toFixed(0)}…${hi[0]!.toFixed(0)} g ${lo[1]!.toFixed(0)}…${hi[1]!.toFixed(0)} h ${lo[2]!.toFixed(0)}…${hi[2]!.toFixed(0)}`; };
// П-ниша: фронт на глубине b=1000 от g=−1000 до 1000; боковые стены от b=1000 к лазеру до b=300. Высота 2000. С полом.
function niche() {
  const s = new Scene();
  const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
  const [L, F, R] = r.walls as [string, string, string];
  return { s, L, F, R };
}
{
  const { s, L, F, R } = niche();
  const PL = s.pointOnFace(L, 400, 1000), F0 = s.pointOnFace(F, 1000, 1000), PR = s.pointOnFace(R, 300, 1000);
  console.log('нарисовано PL', f(s.p(PL)), 'PR', f(s.p(PR)));
  s.coord(PL, 1, -1050); s.coord(F0, 0, 1000); s.vector(PL, PR, 1, 2200);
  const { scene, report } = solve(s);
  const RL = s.faces.get(R)!.loop;
  console.log('НИША ортогональ: PL', f(scene.p(PL)), 'PR', f(scene.p(PR)), '|PR-PL|', Math.hypot(...scene.p(PR).map((v, i) => v - scene.p(PL)[i]!)).toFixed(2), 'дальний край правой', f(scene.p(RL[1]!)), f(scene.p(RL[2]!)), 'итер', report.iterations, report.ms.toFixed(0) + 'мс', report.problems);
}
{
  const { s, L, F, R } = niche();
  const PL = s.pointOnFace(L, 400, 1000), F0 = s.pointOnFace(F, 1000, 1000), PR2 = s.pointOnFace(R, 500, 1000);
  s.coord(PL, 1, -1050); s.coord(F0, 0, 1000); s.coord(PR2, 1, 1100); s.vector(PL, PR2, 0, 2160);
  const { scene, report } = solve(s);
  const pl = scene.p(PL), pr = scene.p(PR2);
  console.log('КОСОЙ: PL', f(pl), 'PR2', f(pr), '|d|', Math.hypot(...pr.map((v, i) => v - pl[i]!)).toFixed(2), 'ожид. b', (pl[0] + Math.sign(pr[0] - pl[0]) * Math.sqrt(2160 ** 2 - (1100 - pl[1]) ** 2 - (pr[2] - pl[2]) ** 2)).toFixed(1), report.problems);
}
{
  // окно посередине фронта, правый верхний угол уехал вдоль стены на 400
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000); const [BL, BR, TR, TL] = s.faces.get(W)!.loop as [string, string, string, string];
  const win = s.boxOnFace(W, 700, 800, [600, 100, 800]);
  for (const [n, b, g, h] of [[BL, 1000, -1000, 0], [BR, 1000, 1000, 0], [TL, 1000, -1000, 2000], [TR, 1000, 1400, 2000]] as const) { s.coord(n, 0, b); s.coord(n, 1, g); s.coord(n, 2, h); }
  const { scene, report } = solve(s);
  console.log('ОКНО при углу +400 (нарисовано g −300…300, h 800…1600):', bbox(scene, win), 'итер', report.iterations, report.ms.toFixed(0) + 'мс');
}
{
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000); const [BL, BR, TR, TL] = s.faces.get(W)!.loop as [string, string, string, string];
  const win = s.boxOnFace(W, 700, 800, [600, 100, 800]);
  for (const [n, h] of [[BL, 0], [BR, 0], [TL, 1900], [TR, 2100]] as const) { s.coord(n, 2, h); s.coord(n, 0, 1000); }
  const M = s.pointOnFace(W, 1000, 2000);
  const { scene } = solve(s);
  console.log('ПОТОЛОК 1900/2100: окно', bbox(scene, win), '| верх по середине h', scene.p(M)[2].toFixed(1));
}
{
  // балка у потолка, приклеена к верху стены; розетка на уровне 900 и розетка под балкой
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000);
  const beam = s.boxOnFace(W, 0, 1800, [1000, 300, 200], { contact: 'top' });
  const s1 = s.boxOnFace(W, 900, 900, [80, 30, 80]); const s2 = s.boxOnFace(W, 960, 1300, [80, 30, 80]);
  const bottom = s.objs.get(beam)!.nodes[0]!; s.coord(bottom, 2, 1700); s.coord(s.objs.get(s1)!.nodes[0]!, 2, 900);
  const { scene, report } = solve(s);
  const loop = s.faces.get(W)!.loop;
  console.log('БАЛКА низ 1700:', bbox(scene, beam), '| розетка 900:', bbox(scene, s1), '| под балкой:', bbox(scene, s2), '| верх стены h', scene.p(loop[2]!)[2].toFixed(1), scene.p(loop[3]!)[2].toFixed(1), report.problems);
}
{
  // вертикальный вектор от пола вверх 1750 до точки, нарисованной на 1800
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000); const lo = s.pointOnFace(W, 1500, 0), hi = s.pointOnFace(W, 1500, 1800);
  s.coord(lo, 2, 0); s.coord(s.faces.get(W)!.loop[0]!, 2, 0); s.vector(lo, hi, 2, 1750);
  const { scene } = solve(s); console.log('ВЕРТИКАЛЬНЫЙ: hi', f(scene.p(hi)), 'lo', f(scene.p(lo)));
}
