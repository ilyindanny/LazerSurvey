// Общие заготовки для проверок движка (src/engine). Всё в системе лазера, мм: b — синий луч (глубина), g — зелёный, h — высота.
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import type { V3 } from '../src/engine/vec.ts';

export const near = (actual: number, expected: number, tol: number, what = ''): void => {
  assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual.toFixed(3)} вместо ${expected.toFixed(3)} (допуск ${tol})`);
};
export const nearV = (a: V3, e: V3, tol: number, what = ''): void => { for (let k = 0; k < 3; k++) near(a[k]!, e[k]!, tol, `${what}[${'bgh'[k]}]`); };
export const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Стена 2×2 м на глубине b = 1000, вдоль g от −1000 до 1000. Углы: BL, BR, TR, TL. */
export function wall(): { s: Scene; W: string; BL: string; BR: string; TR: string; TL: string } {
  const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000);
  const [BL, BR, TR, TL] = s.faces.get(W)!.loop as [string, string, string, string];
  return { s, W, BL, BR, TR, TL };
}

/** П-ниша: фронт на b = 1000 (g −1000…1000), боковые стены к лазеру до b = 300, высота 2000. */
export function niche(): { s: Scene; L: string; F: string; R: string } {
  const s = new Scene(); const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
  const [L, F, R] = r.walls as [string, string, string];
  return { s, L, F, R };
}

/** Габарит объекта: [низ, верх] по осям. */
export function box(s: Scene, o: string): { lo: V3; hi: V3 } {
  const P = s.objs.get(o)!.nodes.map(n => s.p(n));
  return { lo: [0, 1, 2].map(a => Math.min(...P.map(p => p[a]!))) as V3, hi: [0, 1, 2].map(a => Math.max(...P.map(p => p[a]!))) as V3 };
}
