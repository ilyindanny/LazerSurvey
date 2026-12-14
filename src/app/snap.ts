// Прилипание и выбор под курсором. Чистые функции: экранные расстояния — в пикселях, мир — в координатах вида (мм).
import { dot, type V3 } from '../engine/vec.ts';
import { newell, project, unproject, type Basis, type Cam } from './camera.ts';

export interface Pt { id: string; q: V3 }
export interface Seg { id: string; a: V3; b: V3 }

export interface Snap { q: V3; node?: string; kind: 'node' | 'ortho' | 'grid' | 'free' }

/**
 * Куда встанет новый узел. Сначала — к стоящему узлу (если узлы на экране совпали — к тому, что ближе к рабочей
 * плоскости); потом — к ортогонали от предыдущего узла; потом — к шагу сетки. В 3D — только к узлам.
 * workD — глубина рабочей плоскости вдоль f.
 */
export function snapPoint(cam: Cam, B: Basis, nodes: Pt[], x: number, y: number, workD: number, opts: { prev?: V3; step: number; nodePx: number; orthoPx: number; grid: boolean; prefer?: Set<string> }): Snap | null {
  let best: { p: Pt; d: number; z: number; own: boolean } | null = null;
  for (const p of nodes) {
    const s = project(cam, B, p.q); const d = Math.hypot(s.x - x, s.y - y); if (d > opts.nodePx) continue;
    const z = Math.abs(s.d - workD), own = !!opts.prefer?.has(p.id);
    // узлы выбранного — первыми; потом ближе на экране; совпали на экране — ближе к рабочей плоскости
    if (!best || (own && !best.own) || (own === best.own && (d < best.d - 1 || (Math.abs(d - best.d) <= 1 && z < best.z)))) best = { p, d, z, own };
  }
  if (best) return { q: best.p.q, node: best.p.id, kind: 'node' };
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

/** Что выбрано и его части: узлы выбранного (у линии — концы, у грани — углы) и линии (у грани — её рёбра). */
export interface Parts { nodes: Set<string>; lines: Set<string> }

/**
 * Что под курсором: узел (ближе nodePx) или линия (ближе linePx), ближайшее на экране. Части выбранного (prefer) —
 * первыми: сначала его узлы, потом его линии, потом всё остальное. Так в месте, где на экране сошлось много узлов
 * и линий, берётся то, с чем работаешь.
 */
export function pick(cam: Cam, B: Basis, nodes: Pt[], segs: Seg[], x: number, y: number, nodePx = 10, linePx = 6, prefer?: Parts): { kind: 'node' | 'line'; id: string } | null {
  const near = (ns: Pt[], ls: Seg[]) => {
    let best: { kind: 'node' | 'line'; id: string; d: number } | null = null;
    for (const p of ns) { const s = project(cam, B, p.q); const d = Math.hypot(s.x - x, s.y - y); if (d <= nodePx && (!best || d < best.d)) best = { kind: 'node', id: p.id, d }; }
    if (best) return { kind: best.kind, id: best.id };
    for (const l of ls) {
      const a = project(cam, B, l.a), b = project(cam, B, l.b); const ex = b.x - a.x, ey = b.y - a.y; const L2 = ex * ex + ey * ey;
      const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / L2)) : 0;
      const d = Math.hypot(a.x + t * ex - x, a.y + t * ey - y);
      if (d <= linePx && (!best || d < best.d)) best = { kind: 'line', id: l.id, d };
    }
    return best ? { kind: best.kind, id: best.id } : null;
  };
  if (prefer) { const own = near(nodes.filter(p => prefer.nodes.has(p.id)), segs.filter(l => prefer.lines.has(l.id))); if (own) return own; }
  return near(nodes, segs);
}

/**
 * Грань под курсором: внутри её проекции (вырожденные — ребром к зрителю — не берутся), ближайшая к зрителю.
 * cutDepth — плоский вид как разрез по рабочей плоскости: грани между зрителем и плоскостью (стена позади, потолок
 * на виде сверху) уступают тем, что на ней и за ней; если под курсором только они — берутся они.
 */
export function pickFace(cam: Cam, B: Basis, faces: { id: string; pts: V3[] }[], x: number, y: number, cutDepth?: number): string | null {
  let best: { id: string; d: number; back: boolean; ar: number } | null = null;
  for (const f of faces) {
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
