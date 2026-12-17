// Действия инструментов над примитивами движка — чистые функции без экрана (правило чистоты, решение 036): движок
// о стенах и затяжке не знает. Проверяются тестами без браузера.
import { splitLine } from '../../engine/edit.ts';
import { FLAT_MM, faceFrame, flatness, to2, type Scene } from '../../engine/scene.ts';
import { add, cross, dot, norm, scale, sub, unit, type V3 } from '../../engine/vec.ts';
import type { WallRec } from '../doc.ts';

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

/**
 * Что затянется из выбранных линий: каждая плоская ячейка — замкнутый обход в одной плоскости, внутри которого нет
 * других линий. Обход идёт по выбранным линиям и по стоящим линиям между их точками (сгиб, проведённый поперёк, режет
 * контур на плоские части). Неплоских граней «Затянуть» не делает; уже затянутое не повторяет. Узлы ячеек — по порядку.
 */
export function flatCells(sc: Scene, lineIds: string[]): string[][] {
  const sel = new Set(lineIds.filter(id => sc.lines.has(id)));
  if (sel.size < 3 || sel.size > 80) return [];
  const nodes = new Set([...sel].flatMap(id => { const l = sc.lines.get(id)!; return [l.a, l.b]; }));
  const edges = [...sc.lines.values()].filter(l => nodes.has(l.a) && nodes.has(l.b));
  const adj = new Map<string, string[]>(); for (const l of edges) for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) adj.set(a!, [...(adj.get(a!) ?? []), b!]);
  const order = new Map([...nodes].map((id, i) => [id, i])), P = (id: string) => sc.p(id);
  const isSel = (a: string, b: string) => edges.some(l => sel.has(l.id) && ((l.a === a && l.b === b) || (l.a === b && l.b === a)));
  const done = new Set([...sc.faces.values()].map(f => [...f.loop].sort().join('|')));
  const found = new Map<string, string[]>(); let budget = 50000;
  // обходы в одной плоскости: плоскость задают первые три точки не на одной прямой, дальше — только точки на ней
  const walk = (path: string[], plane: { n: V3; d: number } | null): void => {
    if (--budget < 0) return;
    const cur = path[path.length - 1]!, s = path[0]!;
    for (const nb of adj.get(cur) ?? []) {
      if (nb === s && path.length >= 3 && plane) { const k = [...path].sort().join('|'); if (!found.has(k)) found.set(k, [...path]); continue; }
      if (order.get(nb)! <= order.get(s)! || path.includes(nb) || path.length >= 24) continue;
      let pl = plane;
      if (pl) { if (Math.abs(dot(P(nb), pl.n) - pl.d) > FLAT_MM) continue; }
      else if (path.length >= 2) {
        const u = sub(P(path[1]!), P(s)), v = sub(P(nb), P(s)), c = cross(u, v);
        if (norm(c) > 1e-3 * norm(u) * norm(v)) { const n = unit(c); pl = { n, d: dot(P(s), n) }; }
      }
      walk([...path, nb], pl);
    }
  };
  for (const s of nodes) walk([s], null);
  const inside = (pts2: [number, number][], q: [number, number]) => {
    let inn = false;
    for (let i = 0, j = pts2.length - 1; i < pts2.length; j = i++) {
      const a = pts2[i]!, b = pts2[j]!;
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1)));
      if (Math.hypot(q[0] - a[0] - t * (b[0] - a[0]), q[1] - a[1] - t * (b[1] - a[1])) <= FLAT_MM) return false;   // на границе — не внутри
      if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) inn = !inn;
    }
    return inn;
  };
  const cells: string[][] = [];
  for (const [k, loop] of found) {
    const pts = loop.map(P);
    if (done.has(k) || flatness(pts) > FLAT_MM || !loop.some((a, i) => isSel(a, loop[(i + 1) % loop.length]!))) continue;
    const fr = faceFrame(pts), on = (v: V3) => Math.abs(dot(sub(v, fr.o), fr.n)) <= FLAT_MM, pts2 = pts.map(v => to2(fr, v));
    const inLoop = (a: string, b: string) => loop.some((x, i) => (x === a && loop[(i + 1) % loop.length] === b) || (x === b && loop[(i + 1) % loop.length] === a));
    const cut = edges.some(l => !inLoop(l.a, l.b) && on(P(l.a)) && on(P(l.b)) && inside(pts2, to2(fr, scale(add(P(l.a), P(l.b)), 0.5))))
      || [...nodes].some(id => !loop.includes(id) && on(P(id)) && inside(pts2, to2(fr, P(id))));
    if (!cut) cells.push(loop);
  }
  return cells;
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

/** Линия между узлами (любым порядком). */
const lineOf = (sc: Scene, a: string, b: string): string | undefined => [...sc.lines.values()].find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a))?.id;

/**
 * Точка на ровной стене на плане (решение 056): новый угол змейки — вертикальное ребро, как угол, что тянется ребром
 * (052). Отрезок i (низ i → i+1) делится на доле t: новый низ и верх над ним, грань отрезка — две; грани с теми же
 * рёбрами (пол, потолок) получают новые точки (splitLine). Ответ — новый узел низа; стена остаётся ровной.
 */
export function wallSplit(sc: Scene, w: WallRec, i: number, t: number): string | null {
  const n = w.bottom.length, j = (i + 1) % n, f = w.faces[i];
  const b0 = w.bottom[i]!, b1 = w.bottom[j]!, t0 = w.top[i]!, t1 = w.top[j]!;
  const lb = lineOf(sc, b0, b1), lt = lineOf(sc, t0, t1); if (!f || !lb || !lt) return null;
  const at = (a: string, b: string) => add(sc.p(a), scale(sub(sc.p(b), sc.p(a)), t));
  const nb = splitLine(sc, lb, at(b0, b1)); if (!nb) return null;
  const nt = splitLine(sc, lt, at(t0, t1)); if (!nt) return null;
  sc.faces.delete(f);
  const f1 = sc.face([b0, nb, nt, t0]), f2 = sc.face([nb, b1, t1, nt]);
  w.bottom.splice(i + 1, 0, nb); w.top.splice(i + 1, 0, nt); w.faces.splice(i, 1, f1, f2);
  return nb;
}
