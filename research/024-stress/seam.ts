// Шов под 45° (research/024-stress): стена под 45° в плотном объекте, её конец двигаем по b так, что угол переходит
// через 45°; числа те же (взяты у одного варианта). Одна логика для любой стены — места её точек меняются плавно.
// Запуск: node --experimental-strip-types --no-warnings research/024-stress/seam.ts
import { solve } from '../../src/engine/solve.ts';
import { solveAxes } from '../../src/engine/axes.ts';
import { dense } from './make.ts';

const base = dense(7, [-2040, 4000]);
const at = (b: number, vectors: boolean) => {
  const s = dense(7, [b, 4000]); s.meas = base.meas.map(m => ({ ...m }));
  if (!vectors) s.meas = s.meas.filter(m => m.kind !== 'vector');
  const P = vectors ? new Map([...solve(s).scene.nodes].map(([id, n]) => [id, n.p])) : solveAxes(s).p;
  const f = [...s.faces.values()][14]!; return { P, ids: [...new Set([...f.loop, ...f.inner])] };
};
for (const vectors of [false, true]) {
  const A = at(-2022, vectors), B = at(-2018, vectors);
  const jump = Math.max(...A.ids.map(id => Math.max(...[0, 1, 2].map(a => Math.abs(A.P.get(id)![a]! - B.P.get(id)![a]!)))));
  console.log(`${vectors ? 'с векторами' : 'без векторов'}: конец стены на 4 мм через 45° — точки стены прыгают на ${jump.toFixed(1)} мм`);
}
