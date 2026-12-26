// Движок: ровные объекты — окно стоит, пока его не мерили. Как объект едет за основой, поворачивается и
// держится приклейкой — этап 7 (в растяжке по осям; прежние правила поля 071 удалены, решение 077).
import { test } from 'node:test';
import { solve } from '../src/engine/solve.ts';
import { box, nearV, wall } from './engine_util.ts';

test('окно не связано с уехавшим углом стены — стоит точно (держит расстояние до ближнего края и до низа)', () => {
  const { s, W, BL, BR, TR, TL } = wall(); const win = s.boxOnFace(W, 700, 800, [600, 100, 800]);
  for (const [n, p] of [[BL, [1000, -1000, 0]], [BR, [1000, 1000, 0]], [TL, [1000, -1000, 2000]], [TR, [1000, 1400, 2000]]] as const) for (let a = 0; a < 3; a++) s.coord(n, a as 0 | 1 | 2, p[a]!);
  const { scene } = solve(s); const b = box(scene, win);
  nearV(b.lo, [900, -300, 800], 0.05, 'низ'); nearV(b.hi, [1000, 300, 1600], 0.05, 'верх');
});
