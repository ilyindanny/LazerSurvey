// Движок: ровные объекты — окно, балка, розетки, кубики, кубик на кубике, поворот вместе со стеной, «вдвинуть».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushIn, surfaceTris, hit } from '../src/engine/edit.ts';
import { Scene } from '../src/engine/scene.ts';
import { solveField as solve } from '../src/engine/solve.ts';
import { cross, dot, sub, unit, type V3 } from '../src/engine/vec.ts';
import { box, dist, near, nearV, wall } from './engine_util.ts';

test('окно не связано с уехавшим углом стены — стоит точно (держит расстояние до ближнего края и до низа)', () => {
  const { s, W, BL, BR, TR, TL } = wall(); const win = s.boxOnFace(W, 700, 800, [600, 100, 800]);
  for (const [n, p] of [[BL, [1000, -1000, 0]], [BR, [1000, 1000, 0]], [TL, [1000, -1000, 2000]], [TR, [1000, 1400, 2000]]] as const) for (let a = 0; a < 3; a++) s.coord(n, a as 0 | 1 | 2, p[a]!);
  const { scene } = solve(s); const b = box(scene, win);
  nearV(b.lo, [900, -300, 800], 0.05, 'низ'); nearV(b.hi, [1000, 300, 1600], 0.05, 'верх');
});

test('окно идёт за стеной, когда стену поворачивают числами: прилегает, держит место вдоль стены и размер', () => {
  const { s, W, BL, BR } = wall(); const win = s.boxOnFace(W, 700, 800, [600, 100, 800]);
  s.coord(BL, 0, 1100); s.coord(BR, 0, 1300);
  const { scene } = solve(s);
  const o = scene.objs.get(win)!; const back = [0, 1, 4, 5].map(k => scene.p(o.nodes[k]!));
  const a = scene.p(BL), b = scene.p(BR), n = unit(cross(sub(b, a), [0, 0, 1]));
  for (const p of back) near(dot(sub(p, a), n), 0, 0.1, 'задняя грань в плоскости стены');
  near(dist(back[0]!, back[1]!), 600, 0.1, 'ширина');
  near(dist(a, back[0]!) ** 2 - (back[0]![2] - a[2]) ** 2, 700 ** 2, 700 * 2 * 0.5, 'место от левого края вдоль стены');
  near(back[0]![2], 800, 0.05, 'высота низа');
});

test('балка под потолком (касается верха стены): низ замерили — балка вытянулась, верх у потолка; розетки стоят', () => {
  const { s, W, TR, TL } = wall();
  const beam = s.boxOnFace(W, 0, 1800, [1000, 300, 200], { contact: 'top' });
  const s1 = s.boxOnFace(W, 900, 900, [80, 30, 80]); const s2 = s.boxOnFace(W, 960, 1300, [80, 30, 80]);
  s.coord(s.objs.get(beam)!.nodes[0]!, 2, 1700); s.coord(s.objs.get(s1)!.nodes[0]!, 2, 900);
  const { scene } = solve(s);
  const bb = box(scene, beam); near(bb.lo[2], 1700, 1e-3, 'низ балки'); near(bb.hi[2], 2000, 0.05, 'верх балки');
  nearV(box(scene, s1).lo, box(s, s1).lo, 0.05, 'розетка 900'); nearV(box(scene, s2).lo, box(s, s2).lo, 0.05, 'розетка под балкой');
  near(scene.p(TR)[2], 2000, 0.05, 'стена'); near(scene.p(TL)[2], 2000, 0.05, 'стена');
});

test('розетку замерили вдоль стены — она переезжает целиком (место по числу сильнее догадки), размер тот же', () => {
  const { s, W } = wall(); const sock = s.boxOnFace(W, 900, 900, [80, 30, 80]);
  const n0 = s.objs.get(sock)!.nodes[0]!; s.coord(n0, 1, -50);
  const { scene } = solve(s); const b = box(scene, sock);
  nearV(b.lo, [970, -50, 900], 0.05, 'низ'); nearV(b.hi, [1000, 30, 980], 0.05, 'верх');
});

test('свободный кубик: один угол замерили — едет целиком; противоположный угол — меняет глубину', () => {
  const s = new Scene(); const c = s.box([500, -200, 0], [0, 1, 0], [-1, 0, 0], [400, 300, 700]);
  const n = s.objs.get(c)!.nodes; s.coord(n[0]!, 0, 520);
  const r1 = solve(s); const b1 = box(r1.scene, c); nearV(b1.lo, [220, -200, 0], 1e-3, 'низ'); nearV(b1.hi, [520, 200, 700], 1e-3, 'верх');
  const s2 = r1.scene.clone(); s2.coord(n[2]!, 0, 240);
  const b2 = box(solve(s2).scene, c); nearV(b2.lo, [240, -200, 0], 0.05, 'низ'); nearV(b2.hi, [520, 200, 700], 0.05, 'верх');
});

test('кубик на кубике: верх нижнего замерили — верхний едет за ним, нижний не тянет за собой ничего лишнего', () => {
  const s = new Scene(); const A = s.box([800, -300, 0], [0, 1, 0], [-1, 0, 0], [600, 500, 800]);
  const B = s.box([800, -200, 800], [0, 1, 0], [-1, 0, 0], [300, 300, 300], { attach: { parent: { face: s.objs.get(A)!.faces[5]! }, contact: 'bottom' } });
  s.coord(s.objs.get(A)!.nodes[4]!, 2, 850);
  const { scene } = solve(s);
  nearV(box(scene, A).lo, [300, -300, 50], 1e-3, 'нижний'); nearV(box(scene, B).lo, [500, -200, 850], 1e-3, 'верхний низ'); near(box(scene, B).hi[2], 1150, 1e-3, 'верхний верх');
});

test('приклеенное основу не тянет: замер розетки по нормали меняет её глубину, стена стоит', () => {
  const { s, W } = wall(); const sock = s.boxOnFace(W, 900, 900, [80, 30, 80]);
  const front = s.objs.get(sock)!.nodes[2]!; s.coord(front, 0, 950);
  const { scene } = solve(s);
  for (const id of s.faces.get(W)!.loop) nearV(scene.p(id), s.p(id), 1e-3, `стена ${id}`);
  const b = box(scene, sock); near(b.lo[0], 950, 1e-3, 'лицо розетки'); near(b.hi[0], 1000, 0.05, 'зад у стены');
});

test('вектор от приклеенного к основе запрещён (кольцо через приклейку) — только проверка', () => {
  const { s, W } = wall(); const sock = s.boxOnFace(W, 900, 900, [80, 30, 80]); const P = s.pointOnFace(W, 1500, 900);
  const v = s.vector(s.objs.get(sock)!.nodes[0]!, P, 1, 700);
  const { report } = solve(s);
  assert.ok(!report.setters.includes(v)); assert.ok(report.problems.some(p => p.includes(v) && p.includes('кольцо')));
});

test('вдвинуть: объект едет к кривой стене, пока ни один угол не торчит; с поворотом — прилегает всеми углами', () => {
  const build = () => {
    const { s, W, BL, BR, TR, TL } = wall(); const MID = s.pointOnFace(W, 1000, 1000);
    for (const [n, v] of [[BL, 1000], [TL, 1000], [BR, 1060], [TR, 1060], [MID, 960]] as const) s.coord(n, 0, v);
    const sc = solve(s).scene; const o = sc.box([800, -800, 900], [0, 1, 0], [-1, 0, 0], [80, 30, 80]);
    return { sc, o, W, MID };
  };
  for (const turn of ['none', 'yaw', 'tilt'] as const) {
    const { sc, o, W, MID } = build();
    const r = pushIn(sc, o, { turn });
    assert.ok(r.ok); assert.equal(r.face, W); assert.equal(sc.objs.get(o)!.attach?.parent && 'face' in sc.objs.get(o)!.attach!.parent ? (sc.objs.get(o)!.attach!.parent as { face: string }).face : '', W);
    assert.ok(Math.min(...r.sunk) <= 1e-6, 'последний угол касается');
    if (turn === 'none') assert.ok(Math.max(...r.sunk) > 1, 'без поворота часть углов утоплена');
    else assert.ok(Math.max(...r.sunk) < 0.5, `с поворотом прилегает: ${r.sunk.map(v => v.toFixed(2)).join(' ')}`);
    // стену у середины прижали ещё на 60 — объект едет со стеной и прилегает
    const s2 = sc.clone(); s2.coord(MID, 0, 900); const after = solve(s2).scene;
    const tris = surfaceTris(after, new Set([o])); const back = after.faces.get(after.objs.get(o)!.faces[0]!)!.loop;
    const gaps = back.map(id => hit(after.p(id), [1, 0, 0] as V3, tris)!.t);
    assert.ok(Math.max(...gaps.map(Math.abs)) < (turn === 'none' ? 4 : 1), `после пересчёта у стены: ${gaps.map(v => v.toFixed(2)).join(' ')}`);
  }
});
