// Лазер (research/016-laser): поставить и повернуть — чертёж в виде стоит; цвета по роли; прибор; отпечатки лучей с тенью
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beamPrints, laserGeom, laserPose, placeLaser, type Beam } from '../src/engine/laser.ts';
import { Scene } from '../src/engine/scene.ts';
import { dot, type V3 } from '../src/engine/vec.ts';
import { toView, viewFrame } from '../src/engine/view.ts';
import { near, nearV } from './engine_util.ts';

const deg = (d: number) => (d * Math.PI) / 180;

/** Комната 4000 × 3000 вокруг лазера, пол на 1100 ниже горизонта, высота 2700; ноль — в левом дальнем углу пола. */
function room(): { s: Scene; walls: string[]; floor: string } {
  const s = new Scene();
  const r = s.room([[-2000, -1500], [2000, -1500], [2000, 1500], [-2000, 1500]], 2700, { floor: true, ceiling: true });
  for (const n of s.nodes.values()) n.p[2] -= 1100;
  const z = [...s.nodes.values()].find(n => n.p[0] === 2000 && n.p[1] === -1500 && n.p[2] === -1100)!.id;
  s.zero = { node: z, dir: z };
  return { s, walls: r.walls, floor: r.floor! };
}

test('поставил и повернул лазер — в виде ничего не сдвинулось, лазер стоит, где поставили', () => {
  const { s } = room(); s.box([500, -300, -1100], [0, 1, 0], [-1, 0, 0], [400, 300, 700]);
  const view = (sc: Scene) => { const f = viewFrame(sc); return [...sc.nodes.values()].map(n => toView(f, n.p)); };
  const axes = (sc: Scene) => { const f = viewFrame(sc), m = [...sc.objs.values()][0]!.axes; return [0, 1, 2].map(j => toView({ ...f, origin: [0, 0, 0] }, [m[j]!, m[3 + j]!, m[6 + j]!])); };
  const v0 = view(s), a0 = axes(s);
  for (const [at, psi] of [[[1500, 1800, 1100], 0], [[700, 2100, 1300], deg(17)], [[2500, 900, 400], deg(100)], [[-300, 400, 1200], deg(-140)], [[1000, 1000, 1000], deg(44.9)], [[1000, 1000, 1000], deg(45.1)]] as [V3, number][]) {
    placeLaser(s, at, psi);
    view(s).forEach((q, i) => nearV(q, v0[i]!, 1e-6, `узел ${i} в виде`));
    axes(s).forEach((q, i) => nearV(q, a0[i]!, 1e-9, `ось объекта ${i} в виде`));
    const p = laserPose(s); nearV(p.at, at, 1e-6, 'лазер там, где поставили');
    near(Math.cos(p.psi), Math.cos(psi), 1e-9, 'поворот'); near(Math.sin(p.psi), Math.sin(psi), 1e-9, 'поворот');
  }
});

test('цвет по роли: синий — вертикальный луч, что ближе к фронту; остальное — четверти оборота прибора', () => {
  const { s } = room();
  for (const [d, turn] of [[10, 0], [44, 0], [46, 1], [100, 1], [180, 2], [-100, 3], [-30, 0]] as [number, number][]) {
    placeLaser(s, [1000, 1500, 1100], deg(d));
    assert.equal(laserPose(s).turn, turn, `${d}°`);
    const f = viewFrame(s), blue: V3 = [dot([1, 0, 0], f.x), dot([1, 0, 0], f.y), 0];  // синяя ось в виде
    assert.ok(-blue[1] >= Math.cos(deg(45)) - 1e-9, `${d}°: синяя ось смотрит к фронту (не дальше 45°)`);
  }
});

test('прибор: корпус в своей четверти в 10 мм от линий, лампа каждого луча — в его плоскости, горизонт — на 10 над корпусом', () => {
  const { s } = room();
  for (const d of [0, 90, 180, 270]) {
    placeLaser(s, [1000, 1500, 1100], deg(d));
    const { box, lamps } = laserGeom(s);
    for (const beam of [0, 1, 2] as Beam[]) near(lamps[beam][beam], 0, 1e-12, `${d}°: лампа луча ${beam} в его плоскости`);
    for (const p of box) assert.ok(Math.abs(p[0]) >= 10 - 1e-9 && Math.abs(p[1]) >= 10 - 1e-9 && p[2] <= -10 + 1e-9 && p[2] >= -130 - 1e-9, `${d}°: угол корпуса ${p}`);
    const sb = Math.sign(box[0]![0]), sg = Math.sign(box[0]![1]);
    assert.ok(box.every(p => Math.sign(p[0]) === sb && Math.sign(p[1]) === sg), 'весь корпус в одной четверти');
    const span = (a: number) => Math.max(...box.map(p => Math.abs(p[a]!))) - Math.min(...box.map(p => Math.abs(p[a]!)));
    near(span(d % 180 ? 0 : 1), 120, 1e-9, 'длинная сторона вдоль синей линии (у ровного прибора), у повёрнутого — вдоль зелёной');
    near(lamps[2][2], 0, 1e-12, 'лампа горизонта на горизонте'); near(Math.max(...box.map(p => p[2])), -10, 1e-9, 'горизонт на 10 над корпусом');
  }
});

const along = (ps: { a: V3; b: V3 }[], ax: number): [number, number][] => ps.map(p => [Math.min(p.a[ax]!, p.b[ax]!), Math.max(p.a[ax]!, p.b[ax]!)] as [number, number]).sort((a, b) => a[0] - b[0]);

test('отпечатки в пустой комнате: горизонт обходит все стены, синий и зелёный — по полу, стенам и потолку', () => {
  const { s, walls, floor } = room();
  const pr = beamPrints(s);
  const len = (beam: Beam) => pr.filter(p => p.beam === beam).reduce((t, p) => t + Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]), 0);
  near(len(2), 2 * (4000 + 3000), 1, 'горизонт по всем стенам, без разрывов');
  near(len(0), 2 * 2700 + 2 * 3000, 1, 'синий: две стены во всю высоту, пол и потолок поперёк');
  near(len(1), 2 * 2700 + 2 * 4000, 1, 'зелёный: две стены, пол и потолок вдоль');
  assert.ok(pr.some(p => p.face === floor && p.beam === 0), 'на полу виден синий');
  assert.ok(walls.every(w => pr.some(p => p.face === w && p.beam === 2)), 'горизонт на каждой стене');
});

test('кубик перед фронтом: на стене за ним тень, на самом кубике отпечаток', () => {
  const { s, walls } = room();
  // фронт — стена b = 2000; кубик b 1000…1400, g −200…200, от пола до 200 над горизонтом
  const o = s.box([1000, -200, -1100], [0, 1, 0], [1, 0, 0], [400, 400, 1300]);
  const front = walls.find(w => s.faces.get(w)!.loop.every(id => Math.abs(s.p(id)[0] - 2000) < 1e-9))!;
  const pr = beamPrints(s), { lamps } = laserGeom(s);
  // горизонт: лампа в (b, g) = S; тень от кубика на стене — по крайним лучам через его углы
  const S = lamps[2]; const slope = (b: number, g: number) => (g - S[1]) / (b - S[0]);
  const ks = [[1000, -200], [1000, 200], [1400, -200], [1400, 200]].map(([b, g]) => slope(b!, g!));
  const g0 = S[1] + (2000 - S[0]) * Math.min(...ks), g1 = S[1] + (2000 - S[0]) * Math.max(...ks);
  const h = along(pr.filter(p => p.beam === 2 && p.face === front), 1);
  assert.equal(h.length, 2, `горизонт на фронте — два куска: ${JSON.stringify(h)}`);
  near(h[0]![0], -1500, 0.01, 'от левого угла'); near(h[0]![1], g0, 0.01, 'до тени'); near(h[1]![0], g1, 0.01, 'после тени'); near(h[1]![1], 1500, 0.01, 'до правого угла');
  assert.ok(pr.some(p => p.beam === 2 && s.objs.get(o)!.faces.includes(p.face)), 'горизонт лёг на кубик');
  // зелёный (g = 0): на фронте виден только выше тени от верха кубика
  const G = lamps[1]; const top = G[2] + ((200 - G[2]) * (2000 - G[0])) / (1000 - G[0]);
  const gr = along(pr.filter(p => p.beam === 1 && p.face === front), 2);
  assert.equal(gr.length, 1); near(gr[0]![0], top, 0.01, 'низ видимого — по краю тени'); near(gr[0]![1], 1600, 0.01, 'до потолка');
  // синий (b = 0) кубика не задевает — на фронте его нет, а на боковых стенах он во всю высоту
  assert.ok(!pr.some(p => p.beam === 0 && p.face === front), 'синий фронт не задевает');
});

test('грань в плоскости луча отпечатка не даёт; стена заслоняет то, что за ней', () => {
  const s = new Scene(); const z = s.node([0, 0, -1100]); s.zero = { node: z, dir: z };
  s.wall([-1000, 500], [1000, 500], 2000, -1100);        // стена вдоль синей оси (g = 500) — поперёк зелёного луча нет
  s.wall([0, -1000], [0, 1000], 2000, -1100);             // стена в плоскости синего луча (b = 0)
  const pr = beamPrints(s);
  assert.ok(!pr.some(p => p.beam === 0 && Math.abs(p.a[0]) < 1e-9 && Math.abs(p.b[0]) < 1e-9 && p.face === [...s.faces.keys()][1]), 'стена в плоскости синего — без синего');
  const h = pr.filter(p => p.beam === 2 && p.face === [...s.faces.keys()][0]);
  assert.ok(h.length && h.every(p => Math.max(p.a[0], p.b[0]) <= 0.5 + 1e-6), 'горизонт на первой стене — только до второй (за ней тень)');
});

test('пол чертежа, где пол не нарисован: лучи ложатся на него до стен, за кубиком на полу — тень', () => {
  const s = new Scene(); const r = s.room([[-2000, -1500], [2000, -1500], [2000, 1500], [-2000, 1500]], 2700);
  for (const n of s.nodes.values()) n.p[2] -= 130;                        // лазер стоит на полу: горизонт в 130 над ним
  const z = s.node([2000, -1500, -130]); s.zero = { node: z, dir: z }; void r;
  const floor = { id: 'пол', P: [[-2500, -2000, -130], [2500, -2000, -130], [2500, 2000, -130], [-2500, 2000, -130]] as V3[] };
  const on = (pr: ReturnType<typeof beamPrints>, beam: Beam) => along(pr.filter(p => p.face === 'пол' && p.beam === beam), beam === 0 ? 1 : 0);
  let pr = beamPrints(s, undefined, [floor]);
  const g = on(pr, 0), b = on(pr, 1);                                     // синий (b = 0) идёт по полу вдоль g, зелёный — вдоль b
  // у стены — допуск стыка 0,5 мм (пол заходит под стену не дальше)
  near(g[0]![0], -1500, 0.6, 'синий на полу — от стены'); near(g[g.length - 1]![1], 1500, 0.6, 'до стены: за стеной пола не видно');
  near(b[0]![0], -2000, 0.6, 'зелёный — от стены'); near(b[b.length - 1]![1], 2000, 0.6, 'до стены');
  s.box([1000, -200, -130], [0, 1, 0], [1, 0, 0], [400, 400, 300]);    // кубик на полу на пути зелёного
  pr = beamPrints(s, undefined, [floor]);
  const b2 = on(pr, 1), far = Math.max(...b2.map(x => x[1]));
  assert.ok(b2.every(([lo, hi]) => hi <= 1000 + 0.6 || lo >= 2000 - 0.6) && far < 1000 + 0.6, `за кубиком на полу тень до самой стены: ${JSON.stringify(b2)}`);
});
