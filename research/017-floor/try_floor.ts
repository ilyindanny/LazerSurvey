// Как движок сейчас ведёт пол и потолок, если они затянуты гранями (sc.room с полом и потолком): что будет с полом,
// углами, стенами и потолком при точках на полу с высотами. Запуск: node --experimental-strip-types research/017-floor/try_floor.ts
import { Scene } from '../../src/engine/scene.ts';
import { solveField as solve } from '../../src/engine/solve.ts';

const r1 = (v: number) => Math.round(v * 10) / 10;
function room() {
  const s = new Scene();
  const r = s.room([[-2000, -1500], [2000, -1500], [2000, 1500], [-2000, 1500]], 2700, { floor: true, ceiling: true });
  for (const n of s.nodes.values()) n.p[2] -= 1100;                     // лазер на 1100 над полом
  return { s, ...r };
}
function show(title: string, s: Scene, sc: Scene, floor: string, ceiling: string, pts: string[]) {
  console.log(`\n${title}`);
  console.log('  углы пола (b, g → h):', s.faces.get(floor)!.loop.map(id => `${sc.p(id)[0]},${sc.p(id)[1]}→${r1(sc.p(id)[2])}`).join('  '));
  console.log('  углы потолка (h):', s.faces.get(ceiling)!.loop.map(id => r1(sc.p(id)[2])).join(' '));
  console.log('  точки:', pts.map(id => sc.p(id).map(r1).join(',')).join('  |  '));
}

{ // 1. одна точка пола в середине на 5 мм выше эскиза
  const { s, floor, ceiling } = room(); const p = s.pointOnFaceAt(floor!, [0, 0, -1100]); s.coord(p, 2, -1095);
  const { scene } = solve(s); show('1. одна точка пола на 5 мм выше эскиза', s, scene, floor!, ceiling!, [p]);
}
{ // 2. три точки пола в одном углу, наклон 10 мм на метр по b
  const { s, floor, ceiling } = room();
  const ps = [[-1500, -1000], [-500, -1000], [-1500, 0]].map(([b, g]) => s.pointOnFaceAt(floor!, [b!, g!, -1100]));
  s.coord(ps[0]!, 2, -1100); s.coord(ps[1]!, 2, -1090); s.coord(ps[2]!, 2, -1100);
  const { scene } = solve(s); show('2. три точки в углу: наклон 10 мм на метр вдоль b', s, scene, floor!, ceiling!, ps);
  console.log('  ждём по правилу автора (снаружи — ровно от крайней точки): угол b=2000 → −1090 (как у точки b=−500), угол b=−2000 → −1100');
}
{ // 3. потолок от точки пола дальномером вверх: 2705
  const { s, floor, ceiling } = room(); const f = s.pointOnFaceAt(floor!, [0, 0, -1100]); s.coord(f, 2, -1100);
  const c = s.pointOnFaceAt(ceiling!, [0, 0, 1600]); s.vector(f, c, 2, 2705);
  const { scene } = solve(s); show('3. потолок дальномером от точки пола: 2705 (эскиз 2700)', s, scene, floor!, ceiling!, [f, c]);
}
