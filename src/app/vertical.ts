// Вертикаль по стене (решение 099, автор 2026-12-26): касание точкой по стене — через это место вверх и вниз по её
// плоскости, по соседним граням той же плоскости, пока поверхность не кончится (под балкой — конец). Точки: низ, верх,
// все пересечения с линиями на этой плоскости (кубик на стене — по его контуру), и высоты из меню точки — от пола
// чертежа (высота вида), где бы ни стоял лазер. Чистая геометрия в координатах вида, без приложения.
import { add, cross, dot, norm, scale, sub, type V3 } from '../engine/vec.ts';
import type { Poly, Seg } from './snap.ts';

/** Сколько миллиметров — ещё та же плоскость и то же место (рисунок, не замер). */
const TOL = 1;

/** Нормаль многоугольника (Ньюэлл), единичная. */
function normal(P: V3[]): V3 {
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; n = add(n, cross(a, b)); }
  const L = norm(n); return L > 1e-9 ? scale(n, 1 / L) : [0, 0, 0];
}

/**
 * Прямая вверх через q по плоскости грани face и где она на поверхности этой плоскости: t от низа до верха. Стена,
 * погнутая замерами (углы на разных местах), — плоскость по ней в среднем, «на ней» — в пределах её погнутости.
 */
function runOf(faces: Poly[], face: string, q: V3): { u: V3; on: (p: V3) => boolean; st: (p: V3) => [number, number]; t0: number; t1: number } | null {
  const F = faces.find(f => f.id === face); if (!F || F.pts.length < 3) return null;
  const n = normal(F.pts), c = scale(F.pts.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / F.pts.length), d = dot(n, c);
  const tol = TOL + Math.max(...F.pts.map(p => Math.abs(dot(p, n) - d)));
  const up = sub([0, 0, 1], scale(n, n[2]!)), L = norm(up); if (L < 0.5) return null;
  const u = scale(up, 1 / L), e = cross(n, u);
  const on = (p: V3) => Math.abs(dot(p, n) - d) <= tol;
  const st = (p: V3): [number, number] => [dot(sub(p, q), e), dot(sub(p, q), u)];
  // где прямая s = 0 на гранях этой плоскости (и по их краю — край стены тоже стена): отрезки по t, сросшиеся — одна
  // поверхность. Точки, где прямая встречает край грани (пересекает, проходит через угол, идёт вдоль), делят её на
  // куски; кусок внутри грани или на её крае — на поверхности
  const iv: [number, number][] = [];
  for (const f of faces) {
    if (f.id !== face && !f.pts.every(on)) continue;
    const P = f.pts.map(st), ts = hits(P, true);
    for (let k = 0; k + 1 < ts.length; k++) if (insideOrOn([0, (ts[k]! + ts[k + 1]!) / 2], P)) iv.push([ts[k]!, ts[k + 1]!]);
  }
  iv.sort((x, y) => x[0] - y[0]);
  const run: [number, number][] = [];
  for (const r of iv) { const last = run[run.length - 1]; if (last && r[0] <= last[1] + TOL) last[1] = Math.max(last[1], r[1]); else run.push([r[0], r[1]]); }
  const span = run.find(([a, b]) => a - TOL <= 0 && 0 <= b + TOL); if (!span) return null;
  return { u, on, st, t0: span[0], t1: span[1] };
}
/**
 * Где прямая s = 0 встречает ломаную P (в координатах s, t; closed — замкнутая): пересекает ребро, проходит через
 * вершину, идёт вдоль ребра (оба его конца). По возрастанию t, без повторов.
 */
function hits(P: [number, number][], closed: boolean): number[] {
  const out: number[] = [], n = closed ? P.length : P.length - 1;
  for (let i = 0; i < n; i++) {
    const [sa, ta] = P[i]!, [sb, tb] = P[(i + 1) % P.length]!;
    if (Math.abs(sa) <= TOL) out.push(ta); if (Math.abs(sb) <= TOL) out.push(tb);
    if ((sa > TOL && sb < -TOL) || (sa < -TOL && sb > TOL)) out.push(ta + (tb - ta) * (sa / (sa - sb)));
  }
  out.sort((x, y) => x - y); return out.filter((t, i) => i === 0 || t - out[i - 1]! > 1e-6);
}
/** Точка внутри многоугольника или на его крае (с допуском). */
function insideOrOn(p: [number, number], P: [number, number][]): boolean {
  for (let i = 0; i < P.length; i++) {
    const a = P[i]!, b = P[(i + 1) % P.length]!, wx = b[0] - a[0], wy = b[1] - a[1], L2 = wx * wx + wy * wy;
    const k = L2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * wx + (p[1] - a[1]) * wy) / L2)) : 0;
    if (Math.hypot(a[0] + k * wx - p[0], a[1] + k * wy - p[1]) <= TOL) return true;
  }
  let inn = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i]!, [xj, yj] = P[j]!;
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inn = !inn;
  }
  return inn;
}

/**
 * Точки вертикали через q на грани face, снизу вверх: где (q) и на каких линиях (lines — линия делится в точке).
 * Пусто — грань лежит (пол, потолок): вертикали по ней нет.
 */
export function verticalPoints(faces: Poly[], segs: Seg[], face: string, q: V3, hs: number[]): { q: V3; lines: string[] }[] {
  const r = runOf(faces, face, q); if (!r) return [];
  const { u, on, st, t0, t1 } = r, inside = (t: number) => t > t0 + TOL && t < t1 - TOL;
  // низ, верх, пересечения с линиями этой плоскости (вдоль самой вертикали — не пересечение), высоты от пола
  const ts: number[] = [t0, t1];
  const flat = segs.filter(s => on(s.a) && on(s.b));
  for (const s of flat) for (const t of hits([st(s.a), st(s.b)], false)) if (inside(t)) ts.push(t);   // насквозь, концом, вдоль
  for (const h of hs) { const t = (h - q[2]!) / u[2]!; if (inside(t)) ts.push(t); }
  ts.sort((x, y) => x - y);
  const out: { q: V3; lines: string[] }[] = [];
  for (const t of ts) {
    const at = onLines(flat, st, t), p = at?.p ?? add(q, scale(u, t)); if (out.length && norm(sub(out[out.length - 1]!.q, p)) <= TOL) continue;
    out.push({ q: p, lines: at?.lines ?? [] });
  }
  return out;
}
/**
 * Линии плоскости через место t вертикали (в её координатах s, t — так и на погнутой стене) и точка на самой линии
 * (её делит точка вертикали).
 */
function onLines(flat: Seg[], st: (p: V3) => [number, number], t: number): { p: V3; lines: string[] } | null {
  let p: V3 | null = null; const ids: string[] = [];
  for (const s of flat) {
    const A = st(s.a), B = st(s.b), wx = B[0] - A[0], wy = B[1] - A[1], L2 = wx * wx + wy * wy;
    const k = L2 > 1e-12 ? Math.max(0, Math.min(1, (-A[0] * wx + (t - A[1]) * wy) / L2)) : 0;
    if (Math.hypot(A[0] + k * wx, A[1] + k * wy - t) > TOL) continue;
    ids.push(s.id); p ??= add(s.a, scale(sub(s.b, s.a), k));
  }
  return p ? { p, lines: ids } : null;
}

/**
 * Ответная вертикаль вектора (100): через q на грани face — точки на высотах zs (высота вида); где поверхности на этой
 * высоте нет — null (той пары нет).
 */
export function columnAt(faces: Poly[], segs: Seg[], face: string, q: V3, zs: number[]): ({ q: V3; lines: string[] } | null)[] {
  const r = runOf(faces, face, q); if (!r) return zs.map(() => null);
  const flat = segs.filter(s => r.on(s.a) && r.on(s.b));
  return zs.map(z => { const t = (z - q[2]!) / r.u[2]!; if (t < r.t0 - TOL || t > r.t1 + TOL) return null; const at = onLines(flat, r.st, t); return { q: at?.p ?? add(q, scale(r.u, t)), lines: at?.lines ?? [] }; });
}
