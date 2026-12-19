// Движок: несколько граней — ниша, комната с полом и потолком, косой потолок, Г-образная комната.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solveField as solve } from '../src/engine/solve.ts';
import { sub, unit, dot, type V3 } from '../src/engine/vec.ts';
import { box, dist, near, nearV, niche } from './engine_util.ts';

test('ниша, ортогональ: боковые стены едут целиком за своими точками, фронт растягивается', () => {
  const { s, L, F, R } = niche();
  const PL = s.pointOnFace(L, 400, 1000), F0 = s.pointOnFace(F, 1000, 1000), PR = s.pointOnFace(R, 300, 1000);
  s.coord(PL, 1, -1050); s.coord(F0, 0, 1000); s.vector(PL, PR, 1, 2200);
  const { scene, report } = solve(s);
  nearV(scene.p(PR), [700, 1150, 1000], 1e-3, 'PR');
  for (const id of s.faces.get(R)!.loop) near(scene.p(id)[1], 1150, 0.5, `правая ${id} g`);
  for (const id of s.faces.get(L)!.loop) near(scene.p(id)[1], -1050, 0.5, `левая ${id} g`);
  for (const id of s.faces.get(F)!.loop) near(scene.p(id)[0], 1000, 0.05, `фронт ${id} b`);
  for (const id of [...s.faces.get(L)!.loop, ...s.faces.get(R)!.loop]) assert.ok([300, 1000].some(b => Math.abs(scene.p(id)[0] - b) < 0.05), `глубина ${id}`);
  assert.deepEqual(report.problems, []);
});

test('ниша, косой вектор: цель получает одну координату по формуле, источник стоит', () => {
  const { s, L, F, R } = niche();
  const PL = s.pointOnFace(L, 400, 1000), F0 = s.pointOnFace(F, 1000, 1000), PR2 = s.pointOnFace(R, 500, 1000);
  s.coord(PL, 1, -1050); s.coord(F0, 0, 1000); s.coord(PR2, 1, 1100); s.vector(PL, PR2, 0, 2160);
  const { scene } = solve(s);
  const pl = scene.p(PL), pr = scene.p(PR2);
  nearV(pl, [700, -1050, 1000], 0.05, 'PL стоит');
  near(pr[0], pl[0] - Math.sqrt(2160 ** 2 - (1100 - pl[1]) ** 2 - (pr[2] - pl[2]) ** 2), 1e-3, 'PR2 b');
  near(dist(pl, pr), 2160, 1e-3, 'длина');
});

function closedRoom() {
  const s = new Scene(); const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2500, { floor: true, ceiling: true });
  return { s, walls: r.walls as [string, string, string, string], floor: r.floor!, ceiling: r.ceiling! };
}

test('закрытая комната с полом и потолком: фронт повернули — вся коробка поворачивается, углы и размеры держатся', () => {
  const { s, walls, floor } = closedRoom(); const F = s.faces.get(walls[1])!.loop;
  s.coord(F[0]!, 0, 1050); s.coord(F[1]!, 0, 1110);
  const { scene, report } = solve(s);
  const dir = (f: string) => { const l = s.faces.get(f)!.loop; return unit(sub(scene.p(l[1]!), scene.p(l[0]!))); };
  near(Math.abs(dot(dir(walls[1]), dir(walls[0]))), 0, 1e-3, 'фронт ⟂ левой');
  near(Math.abs(dot(dir(walls[1]), dir(walls[2]))), 0, 1e-3, 'фронт ⟂ правой');
  near(Math.abs(dot(dir(walls[1]), dir(walls[3]))), 1, 1e-6, 'зад ∥ фронту');
  for (const id of s.faces.get(floor)!.loop) near(scene.p(id)[2], 0, 0.05, `пол ${id} h`);
  for (const w of walls) { const l = s.faces.get(w)!.loop; near(dist(scene.p(l[0]!), scene.p(l[1]!)), dist(s.p(l[0]!), s.p(l[1]!)), 0.5, `длина ${w}`); }
  assert.ok(report.iterations < 60, `итераций ${report.iterations}`);
});

test('косой потолок: углы потолка на разной высоте — пол и низ стен стоят, окно стоит от низа и ближнего края', () => {
  const { s, walls, floor, ceiling } = closedRoom();
  const win = s.boxOnFace(walls[1], 300, 900, [600, 80, 800]);
  const C = s.faces.get(ceiling)!.loop; const hs = [2400, 2400, 2550, 2550];
  C.forEach((id, k) => s.coord(id, 2, hs[k]!));
  const { scene } = solve(s);
  C.forEach((id, k) => near(scene.p(id)[2], hs[k]!, 1e-3, `потолок ${id}`));
  for (const id of s.faces.get(floor)!.loop) nearV(scene.p(id), s.p(id), 0.5, `пол ${id}`);
  const b0 = box(s, win), b1 = box(scene, win);
  nearV(b1.lo, b0.lo, 0.5, 'окно низ'); nearV(b1.hi, b0.hi, 0.5, 'окно верх');
});

test('Г-образная комната с полом: один угол сдвинули — сдвигается всё; пол цел', () => {
  const s = new Scene();
  const plan: [number, number][] = [[300, -1500], [1500, -1500], [1500, 0], [900, 0], [900, 1500], [300, 1500]];
  const r = s.room(plan, 2600, { floor: true });
  const c = s.faces.get(r.walls[1]!)!.loop[0]!; s.coord(c, 1, -1480);
  const { scene, report } = solve(s);
  for (const id of s.nodes.keys()) nearV(scene.p(id), [s.p(id)[0], s.p(id)[1] + 20, s.p(id)[2]], 0.05, id);
  assert.deepEqual(report.problems, []);
});

test('угол между стенами держится: фронт повернули числами, свободный дальний край боковой стены идёт за ним под прямым углом', () => {
  const { s, L, F } = niche(); const f = s.faces.get(F)!.loop;
  s.coord(f[0]!, 0, 1000); s.coord(f[1]!, 0, 1100);
  const { scene } = solve(s);
  const fd = unit(sub(scene.p(f[1]!), scene.p(f[0]!))); const l = s.faces.get(L)!.loop;
  const ld = unit(sub(scene.p(l[1]!), scene.p(l[0]!)));
  near(dot(fd, ld), 0, 1e-3, 'прямой угол'); near(dist(scene.p(l[0]!), scene.p(l[1]!)), 700, 0.5, 'длина левой');
  const v: V3 = scene.p(l[0]!); assert.ok(v[0] < 400, 'дальний край остался у лазера');
});

test('угол не прямой: боковую стену замерили в двух точках под своим углом — она встаёт по своим числам, а не по фронту', () => {
  const { s, L, F } = niche(); const f = s.faces.get(F)!.loop;
  s.coord(f[0]!, 0, 1000); s.coord(f[1]!, 0, 1000);                                // фронт прямо
  const P1 = s.pointOnFace(L, 150, 1000), P2 = s.pointOnFace(L, 550, 1000);         // точки на левой стене (b 450 и 850)
  s.coord(P1, 1, -1010); s.coord(P2, 1, -1050);                                      // к фронту стена уходит наружу: 40 мм на 400
  const { scene } = solve(s);
  const l = s.faces.get(L)!.loop; const a = scene.p(l[0]!), b = scene.p(l[1]!);       // дальний край и угол у фронта
  const off = (p: V3) => ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
  // стена проходит через свои точки; от прямой по её углам они отходят на изгиб — доли миллиметра: числа двух точек
  // объясняет поворот, не изгиб
  near(off(scene.p(P1)), 0, 1, 'P1 у прямой по углам'); near(off(scene.p(P2)), 0, 1, 'P2 у прямой по углам');
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; assert.ok(ang < -5.5 && ang > -6.5, `левая стена повёрнута на ${ang.toFixed(2)}°`);
  for (const id of f) near(scene.p(id)[0], 1000, 0.05, `фронт ${id}`);
});
