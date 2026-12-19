// Движок: скорость на комнате с сотней точек, розетками и векторами; повторный пересчёт ничего не сдвигает.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solveField as solve } from '../src/engine/solve.ts';
import { dist } from './engine_util.ts';

function bigRoom() {
  const s = new Scene();
  const r = s.room([[-500, -2000], [3000, -2000], [3000, 2000], [-500, 2000]], 2700, { floor: true, ceiling: true });
  const pts: string[] = [];
  r.walls.forEach((w, k) => {
    const len = k % 2 === 0 ? 3500 : 4000;
    for (let i = 1; i <= 5; i++) for (let j = 1; j <= 5; j++) pts.push(s.pointOnFace(w, (len * i) / 6, (2700 * j) / 6));
    for (let i = 1; i <= 2; i++) s.boxOnFace(w, (len * i) / 3, 300, [80, 30, 80]);
  });
  // замеры: углы фронта, по точке на каждой стене по нормали, несколько векторов вдоль стен
  const F = s.faces.get(r.walls[1]!)!.loop;
  s.coord(F[0]!, 0, 3020); s.coord(F[1]!, 0, 3045); s.coord(F[0]!, 1, -1990); s.coord(F[0]!, 2, -10);
  s.coord(pts[12]!, 1, -2015); s.coord(pts[62]!, 1, 2030); s.coord(pts[87]!, 0, -520);
  s.vector(pts[25]!, pts[26]!, 2, 460); s.vector(pts[30]!, pts[35]!, 1, 600);
  return s;
}

test('комната: 100 точек на стенах, 8 розеток, числа и векторы — считается быстро и устойчиво', () => {
  const s = bigRoom();
  const t0 = performance.now(); const { scene, report } = solve(s); const ms = performance.now() - t0;
  assert.deepEqual(report.problems, []);
  assert.ok(ms < 3000, `${ms.toFixed(0)} мс`);
  assert.ok(report.iterations < 120, `итераций ${report.iterations}`);
  // числа выполнены точно
  for (const m of s.meas) {
    if (m.kind === 'coord') assert.ok(Math.abs(scene.p(m.node)[m.axis] - m.value) < 1e-3, m.id);
    else assert.ok(Math.abs(dist(scene.p(m.from), scene.p(m.to)) - m.length!) < 1e-3, m.id);
  }
  const again = solve(scene);
  let worst = 0; for (const id of s.nodes.keys()) worst = Math.max(worst, dist(again.scene.p(id), scene.p(id)));
  assert.ok(worst < 0.05, `повторный пересчёт сдвинул на ${worst.toFixed(3)} мм`);
  console.log(`  комната: ${s.nodes.size} узлов, ${ms.toFixed(0)} мс, итераций ${report.iterations}; повтор — ${again.report.ms.toFixed(0)} мс`);
});
