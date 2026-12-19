import { Scene } from '../../src/engine/scene.ts';
import { solveField as solve } from '../../src/engine/solve.ts';
const f = (p: number[]) => '(' + p.map(v => v.toFixed(1)).join(', ') + ')';
// стена 2×2 м, на глубине b=1000 (синий луч), вдоль g от −1000 до 1000
function wall() {
  const s = new Scene();
  const w = s.wall([1000, -1000], [1000, 1000], 2000);
  const loop = s.faces.get(w)!.loop;
  return { s, w, BL: loop[0]!, BR: loop[1]!, TR: loop[2]!, TL: loop[3]! };
}
{
  const { s, BL, BR, TR, TL } = wall();
  s.coord(BL, 0, 1100);
  const { scene, report } = solve(s);
  console.log('один размер BL b=1100:', [BL, BR, TR, TL].map(n => f(scene.p(n))).join(' '), report.iterations, report.ms.toFixed(0) + 'мс');
  const s2 = scene.clone(); s2.coord(BR, 0, 1300);
  const r2 = solve(s2);
  console.log('+ BR b=1300:', [BL, BR, TR, TL].map(n => f(r2.scene.p(n))).join(' '), r2.report.iterations, r2.report.ms.toFixed(0) + 'мс');
}
{
  const { s, w, BL, BR } = wall();
  const M = s.pointOnFace(w, 1000, 0);
  s.coord(BL, 0, 1100); s.coord(M, 0, 1150);
  const { scene, report } = solve(s);
  console.log('BL 1100, центр низа 1150 → BR:', f(scene.p(BR)), report.iterations);
}
