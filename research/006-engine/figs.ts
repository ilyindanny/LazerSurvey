// Сцены для рисунков архитектуры движка: чертёж (до) и результат пересчёта (после). Пишет figs.json рядом.
import { writeFileSync } from 'node:fs';
import { Scene } from '../../src/engine/scene.ts';
import { solveField as solve } from '../../src/engine/solve.ts';
import { pushIn } from '../../src/engine/edit.ts';

type Out = { title: string; before: unknown; after: unknown; pins: string[] };
const dump = (s: Scene) => ({
  faces: [...s.faces.values()].map(f => ({ obj: !!f.obj, loop: f.loop.map(n => s.p(n)) })),
  lines: [...s.lines.values()].map(l => [s.p(l.a), s.p(l.b)]),
});
const out: Out[] = [];
const pinsOf = (s: Scene) => [...new Set(s.meas.flatMap(m => (m.kind === 'coord' ? [m.node] : [m.from, m.to])))];
const add = (title: string, s: Scene, r: Scene) => out.push({ title, before: dump(s), after: dump(r), pins: pinsOf(s).map(id => JSON.stringify(r.p(id))) });

{ // ниша: боковые стены за своими точками
  const s = new Scene(); const rm = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
  const [L, F, R] = rm.walls as [string, string, string];
  const PL = s.pointOnFace(L, 400, 1000), F0 = s.pointOnFace(F, 1000, 1000), PR = s.pointOnFace(R, 300, 1000);
  s.boxOnFace(F, 1400, 800, [400, 80, 700]);
  s.coord(PL, 1, -1150); s.coord(F0, 0, 1000); s.vector(PL, PR, 1, 2500);
  add('Ниша: PL по g −1150, вектор PL→PR 2500', s, solve(s).scene);
}
{ // комната: фронт повернули, косой потолок
  const s = new Scene(); const rm = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2500, { floor: true, ceiling: true });
  s.boxOnFace(rm.walls[1]!, 300, 900, [600, 80, 800]);
  const C = s.faces.get(rm.ceiling!)!.loop; [2400, 2400, 2650, 2650].forEach((h, k) => s.coord(C[k]!, 2, h));
  const F = s.faces.get(rm.walls[1]!)!.loop; s.coord(F[0]!, 0, 1000); s.coord(F[1]!, 0, 1150);
  add('Комната: фронт повернут числами, потолок косой', s, solve(s).scene);
}
{ // стена: дальний угол уехал, окно стоит
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000); const [BL, BR, TR, TL] = s.faces.get(W)!.loop as string[];
  s.boxOnFace(W, 700, 800, [600, 100, 800]); s.boxOnFace(W, 1500, 300, [80, 30, 80]);
  for (const [n, p] of [[BL, [1000, -1000, 0]], [BR, [1000, 1000, 0]], [TL, [1000, -1000, 2000]], [TR, [1000, 1500, 2300]]] as const) for (let a = 0; a < 3; a++) s.coord(n!, a as 0 | 1 | 2, p[a]!);
  add('Стена: правый верхний угол уехал, окно и розетка стоят', s, solve(s).scene);
}
{ // вдвинуть с поворотом на кривую стену, потом стену прижали
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000); const [BL, BR, TR, TL] = s.faces.get(W)!.loop as string[];
  const MID = s.pointOnFace(W, 1000, 1000);
  for (const [n, v] of [[BL, 1000], [TL, 1000], [BR, 1120], [TR, 1120], [MID, 940]] as const) s.coord(n!, 0, v);
  const sc = solve(s).scene; const o = sc.box([700, -700, 800], [0, 1, 0], [-1, 0, 0], [300, 60, 300]);
  pushIn(sc, o, { turn: 'yaw' });
  const s2 = sc.clone(); s2.coord(MID, 0, 880);
  add('Вдвинуть с поворотом, потом середину стены прижали ещё на 60', sc, solve(s2).scene);
}
writeFileSync(new URL('./figs.json', import.meta.url), JSON.stringify(out));
console.log('сцен:', out.length);
