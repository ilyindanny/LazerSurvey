// Движок: ровные объекты — окно стоит, пока его не мерили; «вдвинуть». Как объект едет за основой, поворачивается и
// держится приклейкой — этап 7 (в растяжке по осям; прежние правила поля 071 удалены, решение 077).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushIn } from '../src/engine/edit.ts';
import { solve } from '../src/engine/solve.ts';
import { box, nearV, wall } from './engine_util.ts';

test('окно не связано с уехавшим углом стены — стоит точно (держит расстояние до ближнего края и до низа)', () => {
  const { s, W, BL, BR, TR, TL } = wall(); const win = s.boxOnFace(W, 700, 800, [600, 100, 800]);
  for (const [n, p] of [[BL, [1000, -1000, 0]], [BR, [1000, 1000, 0]], [TL, [1000, -1000, 2000]], [TR, [1000, 1400, 2000]]] as const) for (let a = 0; a < 3; a++) s.coord(n, a as 0 | 1 | 2, p[a]!);
  const { scene } = solve(s); const b = box(scene, win);
  nearV(b.lo, [900, -300, 800], 0.05, 'низ'); nearV(b.hi, [1000, 300, 1600], 0.05, 'верх');
});

test('вдвинуть: объект едет к кривой стене, пока ни один угол не торчит; с поворотом — прилегает всеми углами', () => {
  const build = () => {
    const { s, W, BL, BR, TR, TL } = wall(); const MID = s.pointOnFace(W, 1000, 1000);
    for (const [n, v] of [[BL, 1000], [TL, 1000], [BR, 1060], [TR, 1060], [MID, 960]] as const) s.coord(n, 0, v);
    const sc = solve(s).scene; const o = sc.box([800, -800, 900], [0, 1, 0], [-1, 0, 0], [80, 30, 80]);
    return { sc, o, W };
  };
  for (const turn of ['none', 'yaw', 'tilt'] as const) {
    const { sc, o, W } = build();
    const r = pushIn(sc, o, { turn });
    assert.ok(r.ok); assert.equal(r.face, W); assert.equal(sc.objs.get(o)!.attach?.parent && 'face' in sc.objs.get(o)!.attach!.parent ? (sc.objs.get(o)!.attach!.parent as { face: string }).face : '', W);
    assert.ok(Math.min(...r.sunk) <= 1e-6, 'последний угол касается');
    if (turn === 'none') assert.ok(Math.max(...r.sunk) > 1, 'без поворота часть углов утоплена');
    else assert.ok(Math.max(...r.sunk) < 0.5, `с поворотом прилегает: ${r.sunk.map(v => v.toFixed(2)).join(' ')}`);
  }
});
