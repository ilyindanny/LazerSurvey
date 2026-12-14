// Куда встанет точка и что под курсором. Чистые функции: экранные расстояния — в пикселях, мир — в координатах вида (мм).
import { add, dot, scale, type V3 } from '../engine/vec.ts';
import { newell, project, unproject, type Basis, type Cam } from './camera.ts';
import { triangulate } from '../engine/field.ts';
import { FLAT_MM, faceFrame, flatness, to2 } from '../engine/scene.ts';

export interface Pt { id: string; q: V3 }
export interface Seg { id: string; a: V3; b: V3 }
export interface Poly { id: string; pts: V3[] }

/**
 * Точка для рисования и перетаскивания. node — стоящий узел (соединиться с ним); proj — проекция узла с другой глубины
 * на рабочую плоскость (новая точка, с тем узлом не соединена); axis — по оси от предыдущей точки (axis: 0 вдоль,
 * 1 вглубь, 2 высота); ortho — по ортогонали от предыдущей; face — на грани; grid — по шагу сетки; free — как есть.
 */
export interface Snap { q: V3; node?: string; kind: 'node' | 'proj' | 'axis' | 'ortho' | 'face' | 'grid' | 'free'; axis?: 0 | 1 | 2; of?: string }

/** Точка на луче взгляда под курсором, где он пересекает плоскость n·p = c (null — луч вдоль плоскости). */
export function rayPlane(cam: Cam, B: Basis, x: number, y: number, n: V3, c: number): V3 | null {
  const a = (x - cam.cx) / cam.s, b = (cam.cy - y) / cam.s, nf = dot(n, B.f);
  if (Math.abs(nf) < 1e-9) return null;
  const d = (c - a * dot(n, B.r) - b * dot(n, B.u)) / nf;
  return [0, 1, 2].map(k => a * B.r[k]! + b * B.u[k]! + d * B.f[k]!) as V3;
}

/** Узел под курсором: ближе всех на экране; совпали на экране (в пределах пикселя) — ближе к глубине pref. */
function nearNode(cam: Cam, B: Basis, nodes: Pt[], x: number, y: number, px: number, pref: number): { p: Pt; d: number; z: number } | null {
  let best: { p: Pt; d: number; z: number } | null = null;
  for (const p of nodes) {
    const s = project(cam, B, p.q); const d = Math.hypot(s.x - x, s.y - y); if (d > px) continue;
    const z = Math.abs(s.d - pref);
    if (!best || d < best.d - 1 || (Math.abs(d - best.d) <= 1 && z < best.z)) best = { p, d, z };
  }
  return best;
}

/**
 * Плоский вид: новая точка всегда в рабочей плоскости (глубина workD), как набросок на плоскости. Узел на этой плоскости
 * — соединиться с ним; узел с другой глубины — его проекция на плоскость (линия не уходит из плоскости, а точка
 * совпадает с узлом на экране). Иначе — ортогональ от предыдущей точки, потом шаг сетки.
 */
export function snapPoint(cam: Cam, B: Basis, nodes: Pt[], x: number, y: number, workD: number, opts: { prev?: V3; step: number; nodePx: number; orthoPx: number; grid: boolean }): Snap | null {
  const onPlane = nodes.filter(p => Math.abs(dot(p.q, B.f) - workD) <= 1);
  const own = nearNode(cam, B, onPlane, x, y, opts.nodePx, workD);
  if (own) return { q: own.p.q, node: own.p.id, kind: 'node' };
  const other = nearNode(cam, B, nodes, x, y, opts.nodePx, workD);
  if (other) return { q: add(other.p.q, scale(B.f, workD - dot(other.p.q, B.f))), kind: 'proj', of: other.p.id };
  if (!opts.grid) return null;
  const raw = unproject(cam, B, x, y, workD);
  let a = dot(raw, B.r), b = dot(raw, B.u); let kind: Snap['kind'] = 'free';
  if (opts.step > 0) { a = Math.round(a / opts.step) * opts.step; b = Math.round(b / opts.step) * opts.step; kind = 'grid'; }
  if (opts.prev) {
    const pa = dot(opts.prev, B.r), pb = dot(opts.prev, B.u);
    if (Math.abs(dot(raw, B.r) - pa) * cam.s <= opts.orthoPx) { a = pa; kind = 'ortho'; }
    if (Math.abs(dot(raw, B.u) - pb) * cam.s <= opts.orthoPx) { b = pb; kind = 'ortho'; }
  }
  return { q: [0, 1, 2].map(k => B.r[k]! * a + B.u[k]! * b + B.f[k]! * workD) as V3, kind };
}

const AX: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** Глубина «у самого зрителя»: при совпадении на экране выигрывает ближний к тебе. */
export const NEAR = -1e9;

/**
 * 3D: стоящий узел; от предыдущей точки — по оси (вдоль, вглубь, высота), если курсор у её следа на экране, длина — по
 * шагу сетки; иначе — на грани под курсором; иначе — на уровне предыдущей точки (горизонталь через неё, по шагу сетки;
 * если смотришь почти горизонтально — вертикаль лицом к тебе).
 */
export function snap3d(cam: Cam, B: Basis, nodes: Pt[], faces: Poly[], x: number, y: number, opts: { from?: V3; step: number; nodePx: number; axisPx: number }): Snap | null {
  const n = nearNode(cam, B, nodes, x, y, opts.nodePx, NEAR);  // совпали на экране — ближний к тебе
  if (n) return { q: n.p.q, node: n.p.id, kind: 'node' };
  const from = opts.from, step = opts.step;
  if (from) {
    const P0 = project(cam, B, from); let best: { k: 0 | 1 | 2; d: number; t: number } | null = null;
    AX.forEach((e, k) => {
      const sx = cam.s * dot(e, B.r), sy = -cam.s * dot(e, B.u), L2 = sx * sx + sy * sy; if (L2 < (0.05 * cam.s) ** 2) return;   // ось смотрит на тебя
      const t = ((x - P0.x) * sx + (y - P0.y) * sy) / L2, d = Math.abs((x - P0.x) * sy - (y - P0.y) * sx) / Math.sqrt(L2);
      if (d <= opts.axisPx && (!best || d < best.d)) best = { k: k as 0 | 1 | 2, d, t };
    });
    if (best) { const b = best as { k: 0 | 1 | 2; t: number }; const t = step > 0 ? Math.round(b.t / step) * step : b.t; return { q: add(from, scale(AX[b.k]!, t)), kind: 'axis', axis: b.k }; }
  }
  const f = pickFace(cam, B, faces, x, y);
  if (f) { const pts = faces.find(p => p.id === f)!.pts; const nn = newell(pts); const q = rayPlane(cam, B, x, y, nn, dot(nn, pts[0]!)); if (q) return { q, kind: 'face' }; }
  const o = from ?? [0, 0, 0];
  if (Math.abs(B.f[2]) > 0.1) {                               // горизонталь на уровне предыдущей точки
    const q = rayPlane(cam, B, x, y, [0, 0, 1], o[2]); if (!q) return null;
    return { q: step > 0 ? [Math.round(q[0] / step) * step, Math.round(q[1] / step) * step, o[2]] : q, kind: step > 0 ? 'grid' : 'free' };
  }
  const h: V3 = [B.f[0], B.f[1], 0]; const q = rayPlane(cam, B, x, y, h, dot(h, o)); if (!q) return null;
  return { q: [q[0], q[1], step > 0 ? Math.round(q[2] / step) * step : q[2]], kind: 'free' };
}

/** Что выбрано и его части: узлы выбранного (у линии — концы, у грани — углы) и линии (у грани — её рёбра). */
export interface Parts { nodes: Set<string>; lines: Set<string> }

/**
 * Что под курсором: узел (ближе nodePx) или линия (ближе linePx), ближайшее на экране; совпали на экране — ближе к
 * глубине pref (в плоском виде — к рабочей плоскости). Части выбранного (prefer) — первыми: его узлы, потом его линии,
 * потом всё остальное. Узел only берётся только как часть выбранного (ноль: сам не выбирается, а конец линии в нём — ручка).
 */
export function pick(cam: Cam, B: Basis, nodes: Pt[], segs: Seg[], x: number, y: number, nodePx = 10, linePx = 6, prefer?: Parts, pref = NEAR, only?: string): { kind: 'node' | 'line'; id: string } | null {
  const near = (ns: Pt[], ls: Seg[]) => {
    const n = nearNode(cam, B, ns, x, y, nodePx, pref); if (n) return { kind: 'node' as const, id: n.p.id };
    // совпали на экране — ближе к глубине pref; лежат одна на другой — короткая (нарисованная поверх длинной)
    let best: { id: string; d: number; z: number; L: number } | null = null;
    for (const l of ls) {
      const a = project(cam, B, l.a), b = project(cam, B, l.b); const ex = b.x - a.x, ey = b.y - a.y; const L2 = ex * ex + ey * ey;
      const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / L2)) : 0;
      const d = Math.hypot(a.x + t * ex - x, a.y + t * ey - y), z = Math.abs((a.d + b.d) / 2 - pref), L = Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1], l.b[2] - l.a[2]);
      const tie = best && Math.abs(d - best.d) <= 1, zTie = best && Math.abs(z - best.z) <= 1;
      if (d <= linePx && (!best || d < best.d - 1 || (tie && z < best.z - 1) || (tie && zTie && L < best.L))) best = { id: l.id, d, z, L };
    }
    return best ? { kind: 'line' as const, id: best.id } : null;
  };
  if (prefer) { const own = near(nodes.filter(p => prefer.nodes.has(p.id)), segs.filter(l => prefer.lines.has(l.id))); if (own) return own; }
  return near(only ? nodes.filter(p => p.id !== only) : nodes, segs);
}

/**
 * Грань под курсором: внутри её проекции (вырожденные — ребром к зрителю — не берутся), ближайшая к зрителю.
 * cutDepth — плоский вид как разрез по рабочей плоскости: грани между зрителем и плоскостью (стена позади, потолок
 * на виде сверху) уступают тем, что на ней и за ней; если под курсором только они — берутся они.
 */
/** Плоские куски грани: плоская — она сама; неплоская — треугольниками, как в DXF (видна и выбирается с любой стороны). */
export function pieces(P: V3[]): V3[][] {
  if (flatness(P) <= FLAT_MM) return [P];
  const fr = faceFrame(P); return triangulate(P.map(p => to2(fr, p)), []).map(t => t.map(i => P[i]!));
}

export function pickFace(cam: Cam, B: Basis, faces: Poly[], x: number, y: number, cutDepth?: number): string | null {
  let best: { id: string; d: number; back: boolean; ar: number } | null = null;
  for (const f of faces.flatMap(f => pieces(f.pts).map(pts => ({ id: f.id, pts })))) {
    const P = f.pts.map(q => project(cam, B, q));
    let area = 0; for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; area += a.x * b.y - b.x * a.y; }
    if (Math.abs(area) / 2 < 20) continue;
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[i]!, b = P[j]!;
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    if (!inside) continue;
    // глубина самой грани под курсором (не средняя по углам): где луч взгляда пересекает её плоскость
    const n = newell(f.pts), nf = dot(n, B.f), u = (x - cam.cx) / cam.s, v = (cam.cy - y) / cam.s;
    const d = Math.abs(nf) > 1e-12 ? (dot(n, f.pts[0]!) - u * dot(n, B.r) - v * dot(n, B.u)) / nf : P.reduce((s, p) => s + p.d, 0) / P.length;
    const back = cutDepth !== undefined && d < cutDepth - 1, ar = Math.abs(area);
    // впереди — ближняя; в одной плоскости (фигура, нарисованная на стене) — меньшая: она лежит поверх
    if (!best || (best.back && !back) || (best.back === back && (d < best.d - 0.5 || (Math.abs(d - best.d) <= 0.5 && ar < best.ar)))) best = { id: f.id, d, back, ar };
  }
  return best?.id ?? null;
}
