// Сценарии инструментов над примитивами движка (правило чистоты, решение 036): движок о стенах и затяжке не знает.
import type { Scene } from '../engine/scene.ts';
import { add, type V3 } from '../engine/vec.ts';
import type { WallRec } from './doc.ts';

/** Выбранные линии образуют ровно один замкнутый обход — узлы по порядку; иначе null. */
export function loopOf(sc: Scene, lineIds: string[]): string[] | null {
  const ls = lineIds.map(id => sc.lines.get(id)).filter((l): l is NonNullable<typeof l> => !!l);
  if (ls.length < 3) return null;
  const adj = new Map<string, string[]>();
  for (const l of ls) for (const [a, b] of [[l.a, l.b], [l.b, l.a]] as [string, string][]) { if (!adj.has(a)) adj.set(a, []); adj.get(a)!.push(b); }
  if ([...adj.values()].some(v => v.length !== 2)) return null;
  const start = ls[0]!.a; const loop = [start]; let prev = '', cur = start;
  for (;;) {
    const nx = adj.get(cur)!.find(n => n !== prev) ?? adj.get(cur)![0]!;
    if (nx === start) break;
    if (loop.includes(nx)) return null;
    loop.push(nx); prev = cur; cur = nx;
  }
  return loop.length === adj.size ? loop : null;
}

/** Затянуть обход в грань (если такой грани ещё нет). */
export function fillLoop(sc: Scene, loop: string[]): string | null {
  const key = [...loop].sort().join('|');
  for (const f of sc.faces.values()) if ([...f.loop].sort().join('|') === key) return null;
  return sc.face(loop);
}

/**
 * Отрезок стены от узла a до узла b (низ): верх над каждым на высоте стены, линии низа, верха и вертикалей, грань.
 * Запись стены пополняется; первый отрезок заводит её.
 */
export function wallSegment(sc: Scene, w: WallRec, a: string, b: string): string {
  const top = (n: string) => sc.node(add(sc.p(n), [0, 0, w.height]) as V3);
  if (!w.bottom.length) { w.bottom.push(a); w.top.push(top(a)); }
  const ta = w.top[w.top.length - 1]!;
  const closing = b === w.bottom[0];
  const tb = closing ? w.top[0]! : top(b);
  sc.line(a, ta); sc.line(b, tb);
  const f = sc.face([a, b, tb, ta]);
  w.faces.push(f);
  if (closing) w.closed = true; else { w.bottom.push(b); w.top.push(tb); }
  return f;
}
