// Движок: несколько граней (растяжка по осям, 074) — комната с полом и потолком, косой потолок, Г-образная комната
// поперёк луча, ниша, угол не прямой.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import type { V3 } from '../src/engine/vec.ts';
import { box, near, nearV, niche } from './engine_util.ts';

function closedRoom() {
  const s = new Scene(); const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2500, { floor: true, ceiling: true });
  return { s, walls: r.walls as [string, string, string, string], floor: r.floor!, ceiling: r.ceiling! };
}

test('закрытая комната с полом и потолком: фронт развернули числами по глубине — едет только глубина (074): вдоль и высоты не тронуты, вертикали прямые', () => {
  const { s, walls, floor } = closedRoom(); const F = s.faces.get(walls[1])!.loop;
  s.coord(F[0]!, 0, 1050); s.coord(F[1]!, 0, 1110);
  const { scene, report } = solve(s);
  near(scene.p(F[0]!)[0], 1050, 1e-6, 'угол фронта'); near(scene.p(F[1]!)[0], 1110, 1e-6, 'другой угол фронта');
  for (const id of s.nodes.keys()) { near(scene.p(id)[1], s.p(id)[1], 1e-9, `${id} вдоль`); near(scene.p(id)[2], s.p(id)[2], 1e-9, `${id} высота`); }
  for (const id of s.faces.get(floor)!.loop) near(scene.p(id)[2], 0, 1e-9, `пол ${id} h`);
  for (const w of walls) { const l = s.faces.get(w)!.loop; near(scene.p(l[3]!)[0], scene.p(l[0]!)[0], 1e-6, `${w}: ребро над углом`); }
  assert.deepEqual(report.problems, []);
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

test('Г-образная комната с полом поперёк зелёного луча: один угол сдвинули — едет его сторона, за лучом стоит (074)', () => {
  const s = new Scene();
  const plan: [number, number][] = [[300, -1500], [1500, -1500], [1500, 0], [900, 0], [900, 1500], [300, 1500]];
  const r = s.room(plan, 2600, { floor: true });
  const c = s.faces.get(r.walls[1]!)!.loop[0]!; s.coord(c, 1, -1480);
  const { scene, report } = solve(s);
  near(scene.p(c)[1], -1480, 1e-6, 'угол — по числу');
  for (const id of s.nodes.keys()) {
    near(scene.p(id)[0], s.p(id)[0], 1e-9, `${id} глубина`); near(scene.p(id)[2], s.p(id)[2], 1e-9, `${id} высота`);
    if (s.p(id)[1] >= 0) near(scene.p(id)[1], s.p(id)[1], 1e-9, `${id}: за лучом стоит`);
  }
  assert.deepEqual(report.problems, []);
});

test('фронт развернули числами — боковая стена тянется за ним, её дальний край стоит (074: что можно не двигать — стоит)', () => {
  const { s, L, F } = niche(); const f = s.faces.get(F)!.loop;
  s.coord(f[0]!, 0, 1000); s.coord(f[1]!, 0, 1100);
  const { scene } = solve(s);
  const l = s.faces.get(L)!.loop;
  near(scene.p(f[0]!)[0], 1000, 1e-6, 'угол фронта'); near(scene.p(f[1]!)[0], 1100, 1e-6, 'другой угол');
  const far = l.filter(id => s.p(id)[0] < 400);
  assert.ok(far.length > 0); for (const id of far) nearV(scene.p(id), s.p(id), 1e-9, `дальний край ${id} стоит`);
  for (const id of s.nodes.keys()) { near(scene.p(id)[1], s.p(id)[1], 1e-9, `${id} вдоль`); near(scene.p(id)[2], s.p(id)[2], 1e-9, `${id} высота`); }
});

test('угол не прямой: боковую стену замерили в двух точках под своим углом — она встаёт по своим числам, а не по фронту', { todo: 'открытый вопрос растяжки (research/021-axes, 077): грань, которую числа разворачивают, — плоскость через свои точки' }, () => {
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
