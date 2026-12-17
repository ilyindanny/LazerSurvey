// Куда встанет точка и что под курсором. Чистые функции: экранные расстояния — в пикселях, мир — в координатах вида (мм).
import { add, cross, dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';
import { clipPoly, clipSeg, newell, NEAR_MM, project, ray, unproject, type Basis, type Cam } from './camera.ts';
import { triangulate } from '../engine/field.ts';
import { FLAT_MM, faceFrame, flatness, to2 } from '../engine/scene.ts';

export interface Pt { id: string; q: V3 }
export interface Seg { id: string; a: V3; b: V3 }
export interface Poly { id: string; pts: V3[] }

/**
 * Точка для рисования и перетаскивания. node — стоящий узел (соединиться с ним); proj — проекция узла с другой глубины
 * на рабочую плоскость (новая точка, с тем узлом не соединена); axis — по оси от предыдущей точки (axis: 0 вдоль,
 * 1 вглубь, 2 высота); track — на плоскости, координата взята у опорной точки; face — на грани; grid — по шагу сетки;
 * free — как есть; held — точка шага по набранным числам, aim — куда показывает указатель (решение 055). guides —
 * направляющие: отрезки от опорных точек (решение 054).
 */
export interface Snap { q: V3; node?: string; kind: 'node' | 'proj' | 'axis' | 'track' | 'face' | 'grid' | 'free' | 'held'; axis?: 0 | 1 | 2; of?: string; guides?: [V3, V3][]; aim?: V3 }

/** Точка на луче взгляда под курсором, где он пересекает плоскость n·p = c (null — луч вдоль плоскости или за спиной). */
export function rayPlane(cam: Cam, B: Basis, x: number, y: number, n: V3, c: number): V3 | null {
  const r = ray(cam, B, x, y), nd = dot(n, r.dir); if (Math.abs(nd) < 1e-9) return null;
  const q = add(r.o, scale(r.dir, (c - dot(n, r.o)) / nd));
  return project(cam, B, q).z > NEAR_MM ? q : null;
}

/**
 * Как на экране видна прямая через T вдоль dir: расстояние до неё от точки экрана (x, y) в пикселях; не видна —
 * бесконечность. Прямая и в перспективе видна прямой — хватает двух её точек.
 */
export function screenDist(cam: Cam, B: Basis, x: number, y: number, T: V3, dir: V3): number {
  const a = project(cam, B, T); if (a.z <= NEAR_MM) return Infinity;
  const k = 10 / Math.max(norm(dir), 1e-12); let b = project(cam, B, add(T, scale(dir, k)));
  if (b.z <= NEAR_MM) b = project(cam, B, add(T, scale(dir, -k)));
  const vx = b.x - a.x, vy = b.y - a.y, L = Math.hypot(vx, vy);
  return L < 1e-9 ? Math.hypot(x - a.x, y - a.y) : Math.abs((x - a.x) * vy - (y - a.y) * vx) / L;
}

/** Где на прямой p0 + e·t ближе всего к лучу взгляда под (x, y): t; null — прямая идёт вдоль луча. */
export function alongRay(cam: Cam, B: Basis, x: number, y: number, p0: V3, e: V3): number | null {
  const r = ray(cam, B, x, y), w = sub(p0, r.o), a = dot(e, e), b = dot(e, r.dir), c = dot(r.dir, r.dir), d = dot(e, w), f = dot(r.dir, w);
  const den = a * c - b * b; return den < 1e-12 * a * c ? null : (b * f - c * d) / den;
}

/** Узел под курсором: ближе всех на экране; совпали на экране (в пределах пикселя) — ближе к глубине pref. */
function nearNode(cam: Cam, B: Basis, nodes: Pt[], x: number, y: number, px: number, pref: number): { p: Pt; d: number; z: number } | null {
  let best: { p: Pt; d: number; z: number } | null = null;
  for (const p of nodes) {
    const s = project(cam, B, p.q); const d = Math.hypot(s.x - x, s.y - y); if (d > px || s.z <= NEAR_MM) continue;   // за спиной не видно
    const z = Math.abs(s.d - pref);
    if (!best || d < best.d - 1 || (Math.abs(d - best.d) <= 1 && z < best.z)) best = { p, d, z };
  }
  return best;
}

/**
 * Точка на плоскости-носителе (решение 054): рабочая плоскость вида, уровень в 3D, грань. raw — точка плоскости под
 * курсором, n — единичная нормаль, axes — направления в плоскости, по которым координата не свободна. По каждому
 * направлению координата берётся у опорной точки, если курсор на экране у её следа (ближе trackPx; след — прямая в
 * плоскости, где эта координата та же, что у опорной), иначе — по шагу сетки от нуля. Направляющая — от опорной точки
 * (её основания на плоскости) к найденной.
 */
export function onPlane(cam: Cam, B: Basis, raw: V3, n: V3, axes: V3[], refs: V3[], step: number, trackPx: number): { q: V3; guides: [V3, V3][]; tracked: boolean } {
  let q = raw; const from: V3[] = [], s = project(cam, B, raw);
  for (const e of axes) {
    const c = dot(raw, e), along = cross(n, e);                                // след опорной — прямая в плоскости вдоль along
    let best: { R: V3; d: number } | null = null;
    for (const R of refs) { const d = screenDist(cam, B, s.x, s.y, add(raw, scale(e, dot(R, e) - c)), along); if (d <= trackPx && (!best || d < best.d - 1e-9)) best = { R, d }; }
    const v = best ? dot(best.R, e) : step > 0 ? Math.round(c / step) * step : c;
    q = add(q, scale(e, v - c)); if (best) from.push(best.R);
  }
  const guides: [V3, V3][] = [];
  for (const R of from) {
    const foot = add(R, scale(n, dot(q, n) - dot(R, n)));                     // опорная, опущенная на плоскость
    guides.push([foot, q]); if (norm(sub(foot, R)) > 0.5) guides.push([R, foot]);
  }
  return { q, guides, tracked: from.length > 0 };
}

/**
 * Плоский вид: новая точка всегда в рабочей плоскости (глубина workD), как набросок на плоскости. Узел на этой плоскости
 * — соединиться с ним; узел с другой глубины — его проекция на плоскость (линия не уходит из плоскости, а точка
 * совпадает с узлом на экране). Иначе — по координатам опорных точек (предыдущая точка — первая из них), потом по шагу.
 */
export function snapPoint(cam: Cam, B: Basis, nodes: Pt[], x: number, y: number, workD: number, opts: { refs: V3[]; step: number; nodePx: number; trackPx: number; grid: boolean }): Snap | null {
  const onPlaneNodes = nodes.filter(p => Math.abs(dot(p.q, B.f) - workD) <= 1);
  const own = nearNode(cam, B, onPlaneNodes, x, y, opts.nodePx, workD);
  if (own) return { q: own.p.q, node: own.p.id, kind: 'node' };
  const other = nearNode(cam, B, nodes, x, y, opts.nodePx, workD);
  if (other) return { q: add(other.p.q, scale(B.f, workD - dot(other.p.q, B.f))), kind: 'proj', of: other.p.id };
  if (!opts.grid) return null;
  const r = onPlane(cam, B, unproject(cam, B, x, y, workD), B.f, [B.r, B.u], opts.refs, opts.step, opts.trackPx);
  return { q: r.q, kind: r.tracked ? 'track' : opts.step > 0 ? 'grid' : 'free', guides: r.guides };
}

const AX: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** Оси мира, лежащие в плоскости с нормалью n: по ним на плоскости работают опорные точки и сетка. */
const axesIn = (n: V3): V3[] => AX.filter(e => Math.abs(dot(e, n)) < 1e-3);
/** Глубина «у самого зрителя»: при совпадении на экране выигрывает ближний к тебе. */
export const NEAR = -1e9;

/**
 * 3D: стоящий узел; от предыдущей точки — по оси (вдоль, вглубь, высота), если курсор у её следа на экране: длина — до
 * уровня опорной точки, если курсор у него, иначе по шагу; иначе — на грани под курсором; иначе — на уровне предыдущей
 * точки (если смотришь почти горизонтально — на вертикали лицом к тебе). На грани и на уровне — по координатам опорных
 * точек и шагу сетки (onPlane), по тем осям мира, что лежат в этой плоскости; на косой грани — как есть.
 */
export function snap3d(cam: Cam, B: Basis, nodes: Pt[], faces: Poly[], x: number, y: number, opts: { from?: V3; refs: V3[]; step: number; nodePx: number; axisPx: number; trackPx: number }): Snap | null {
  const n = nearNode(cam, B, nodes, x, y, opts.nodePx, NEAR);  // совпали на экране — ближний к тебе
  if (n) return { q: n.p.q, node: n.p.id, kind: 'node' };
  const from = opts.from, step = opts.step;
  const P0 = from ? project(cam, B, from) : null;
  if (from && P0 && P0.z > NEAR_MM) {
    const scr = (q: V3) => project(cam, B, q), px = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    const ks = px(P0, scr(add(from, scale(B.r, 10)))) / 10;          // пикселей на мм у предыдущей точки
    let best: { k: 0 | 1 | 2; d: number; t: number } | null = null;
    AX.forEach((e, k) => {
      const P1 = scr(add(from, scale(e, 10))); if (P1.z <= NEAR_MM || px(P0, P1) < 0.05 * ks * 10) return;   // ось смотрит на тебя
      const d = screenDist(cam, B, x, y, from, e), t = alongRay(cam, B, x, y, from, e);
      if (t !== null && d <= opts.axisPx && (!best || d < best.d)) best = { k: k as 0 | 1 | 2, d, t };
    });
    if (best) {
      const b = best as { k: 0 | 1 | 2; t: number }, at = scr(add(from, scale(AX[b.k]!, b.t))); let ref: V3 | null = null, dr = Infinity;
      for (const R of opts.refs) {                                    // длина до уровня опорной точки по этой оси
        const tR = R[b.k] - from[b.k], pR = scr(add(from, scale(AX[b.k]!, tR))), d = px(pR, at);
        if (Math.abs(tR) > 0.5 && pR.z > NEAR_MM && d <= opts.trackPx && d < dr) { ref = R; dr = d; }
      }
      const t = ref ? ref[b.k] - from[b.k] : step > 0 ? Math.round(b.t / step) * step : b.t, q = add(from, scale(AX[b.k]!, t));
      return { q, kind: 'axis', axis: b.k, guides: ref ? [[ref, q]] : [] };
    }
  }
  const at = (raw: V3 | null, nn: V3, kind: 'face' | 'plane'): Snap | null => {
    if (!raw) return null;
    const r = onPlane(cam, B, raw, nn, axesIn(nn), opts.refs, step, opts.trackPx);
    return { q: r.q, kind: kind === 'face' ? 'face' : r.tracked ? 'track' : step > 0 ? 'grid' : 'free', guides: r.guides };
  };
  const f = pickFace(cam, B, faces, x, y);
  if (f) { const pts = faces.find(p => p.id === f)!.pts; const nn = unit(newell(pts)); const s = at(rayPlane(cam, B, x, y, nn, dot(nn, pts[0]!)), nn, 'face'); if (s) return s; }
  const o = from ?? [0, 0, 0], v = unit(ray(cam, B, x, y).dir);       // луч взгляда под курсором (в перспективе свой у каждой точки)
  if (Math.abs(v[2]) > 0.1) return at(rayPlane(cam, B, x, y, [0, 0, 1], o[2]), [0, 0, 1], 'plane');   // уровень предыдущей точки
  const h = unit([v[0], v[1], 0]); return at(rayPlane(cam, B, x, y, h, dot(h, o)), h, 'plane');       // вертикаль лицом к тебе
}

/** Что выбрано и его части: узлы выбранного (у линии — концы, у грани — углы) и линии (у грани — её рёбра). */
export interface Parts { nodes: Set<string>; lines: Set<string> }

/**
 * Шаг сетки, к которому прилипает точка (решение 053): самый мелкий из шагов сетки, который на экране не мельче minPx.
 * Тот же шаг рисуется сеткой — к чему видно, к тому и липнет. s — пикселей на мм.
 */
export function gridStep(s: number, minPx: number, steps: number[]): number {
  return steps.find(st => st * s >= minPx) ?? steps[steps.length - 1]!;
}

/** Что под курсором. */
export type Hit = { kind: 'node' | 'line' | 'face' | 'laser'; id: string };
/** Ключ выбора: «n:», «l:», «f:» и id; лазер один — «L:laser». */
export const LASER_KEY = 'L:laser';
export const hitKey = (h: Hit): string => (h.kind === 'laser' ? LASER_KEY : `${h.kind[0]}:${h.id}`);

/**
 * Всё, что под курсором, по порядку (решение 050). Ряды: части выбранного (prefer: его узлы, потом линии — ручки),
 * узлы, линии, грани. В ряду: что не срезано раньше срезанного (целиком перед рабочей плоскостью cut), потом ближе на
 * экране, потом ближе к зрителю, потом короче (у граней — меньше). Узел skip (ноль) берётся только как часть выбранного.
 * Касание в то же место ещё раз берёт следующее из списка — так достаётся то, что лежит под другим.
 */
export function pickList(cam: Cam, B: Basis, nodes: Pt[], segs: Seg[], faces: Poly[], x: number, y: number,
  o: { nodePx: number; linePx: number; prefer?: Parts; cut?: number; skip?: string }): Hit[] {
  type C = { hit: Hit; cut: boolean; d: number; z: number; L: number };
  const away = (z: number) => o.cut !== undefined && z < o.cut - 1;
  const cmp = (a: C, b: C) => (a.cut !== b.cut ? (a.cut ? 1 : -1) : Math.abs(a.d - b.d) > 1 ? a.d - b.d : Math.abs(a.z - b.z) > 1 ? a.z - b.z : a.L - b.L);
  const ns: C[] = [], ls: C[] = [], fs: C[] = [];
  for (const p of nodes) {
    const s = project(cam, B, p.q), d = Math.hypot(s.x - x, s.y - y);
    if (d <= o.nodePx && s.z > NEAR_MM) ns.push({ hit: { kind: 'node', id: p.id }, cut: away(s.d), d, z: s.d, L: 0 });
  }
  for (const l of segs) {
    const c = clipSeg(cam, B, l.a, l.b); if (!c) continue;            // видимая часть: за спиной глаза — отсечено
    const a = project(cam, B, c[0]), b = project(cam, B, c[1]), ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / L2)) : 0, d = Math.hypot(a.x + t * ex - x, a.y + t * ey - y);
    if (d <= o.linePx) ls.push({ hit: { kind: 'line', id: l.id }, cut: away(Math.max(dot(l.a, B.f), dot(l.b, B.f))), d, z: a.d + t * (b.d - a.d), L: Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1], l.b[2] - l.a[2]) });
  }
  for (const f of faces) for (const pts of pieces(f.pts)) {
    const P = clipPoly(cam, B, pts).map(q => project(cam, B, q)); if (P.length < 3) continue;
    let area = 0; for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; area += a.x * b.y - b.x * a.y; }
    if (Math.abs(area) / 2 < 20) continue;
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i]!, b = P[j]!; if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside; }
    if (!inside) continue;
    const n = newell(pts), hitq = rayPlane(cam, B, x, y, n, dot(n, pts[0]!));   // глубина самой грани под курсором: где луч её пересекает
    const z = hitq ? dot(hitq, B.f) : P.reduce((s, p) => s + p.d, 0) / P.length;
    fs.push({ hit: { kind: 'face', id: f.id }, cut: away(z), d: 0, z, L: Math.abs(area) });
  }
  const own = o.prefer ? [...ns.filter(c => o.prefer!.nodes.has(c.hit.id)).sort(cmp), ...ls.filter(c => o.prefer!.lines.has(c.hit.id)).sort(cmp)] : [];
  const all = [...own, ...ns.filter(c => c.hit.id !== o.skip).sort(cmp), ...ls.sort(cmp), ...fs.sort(cmp)].map(c => c.hit);
  return all.filter((h, i) => all.findIndex(g => g.kind === h.kind && g.id === h.id) === i);
}

/**
 * Рамка выбора (решение 051), как в AutoCAD и SketchUp: тянешь слева направо — берётся то, что целиком внутри; справа
 * налево — всё, что рамка задела. Берёт линии и грани (их узлы — ручки) — всё, что в ней, и срезанное тоже: разрез
 * решает, что видно и что касание берёт первым, но не прячет от рамки (иначе «выбрал всё и удалил» оставляло части).
 */
export function boxPick(cam: Cam, B: Basis, segs: Seg[], faces: Poly[], x0: number, y0: number, x1: number, y1: number): Hit[] {
  const crossing = x1 < x0, l = Math.min(x0, x1), r = Math.max(x0, x1), t = Math.min(y0, y1), b = Math.max(y0, y1);
  const inR = (p: { x: number; y: number }) => p.x >= l && p.x <= r && p.y >= t && p.y <= b;
  const cross = (p: { x: number; y: number }, q: { x: number; y: number }, a: { x: number; y: number }, c: { x: number; y: number }) => {
    const o = (u: typeof p, v: typeof p, w: typeof p) => Math.sign((v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x));
    return o(p, q, a) * o(p, q, c) <= 0 && o(a, c, p) * o(a, c, q) <= 0;
  };
  const corners = [{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }];
  const segHits = (p: { x: number; y: number }, q: { x: number; y: number }) => inR(p) || inR(q) || corners.some((c, i) => cross(p, q, c, corners[(i + 1) % 4]!));
  const out: Hit[] = [];
  for (const s of segs) {                                          // видимые части (за спиной глаза — отсечено)
    const c = clipSeg(cam, B, s.a, s.b); if (!c) continue; const p = project(cam, B, c[0]), q = project(cam, B, c[1]);
    if (crossing ? segHits(p, q) : inR(p) && inR(q)) out.push({ kind: 'line', id: s.id });
  }
  for (const f of faces) {
    const P = clipPoly(cam, B, f.pts).map(q => project(cam, B, q)); if (P.length < 3) continue;
    const inside = (x: number, y: number) => { let k = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i]!, c = P[j]!; if ((a.y > y) !== (c.y > y) && x < ((c.x - a.x) * (y - a.y)) / (c.y - a.y) + a.x) k = !k; } return k; };
    const hit = crossing ? P.some((p, i) => segHits(p, P[(i + 1) % P.length]!)) || inside((l + r) / 2, (t + b) / 2) : P.every(inR);
    if (hit) out.push({ kind: 'face', id: f.id });
  }
  return out;
}

/** Первое под курсором из узлов и линий (pickList без граней). */
export function pick(cam: Cam, B: Basis, nodes: Pt[], segs: Seg[], x: number, y: number, nodePx = 10, linePx = 6, prefer?: Parts, cut?: number, skip?: string): { kind: 'node' | 'line'; id: string } | null {
  return (pickList(cam, B, nodes, segs, [], x, y, { nodePx, linePx, prefer, cut, skip })[0] as { kind: 'node' | 'line'; id: string } | undefined) ?? null;
}

/** Плоские куски грани: плоская — она сама; неплоская — треугольниками, как в DXF (видна и выбирается с любой стороны). */
export function pieces(P: V3[]): V3[][] {
  if (flatness(P) <= FLAT_MM) return [P];
  const fr = faceFrame(P); return triangulate(P.map(p => to2(fr, p)), []).map(t => t.map(i => P[i]!));
}

/**
 * Грань под курсором (первая из pickList): внутри её проекции (ребром к зрителю — не берётся), ближайшая к зрителю, из
 * лежащих в одной плоскости — меньшая (фигура на стене — поверх стены); перед разрезом cutDepth — после остальных.
 */
export function pickFace(cam: Cam, B: Basis, faces: Poly[], x: number, y: number, cutDepth?: number): string | null {
  return pickList(cam, B, [], [], faces, x, y, { nodePx: 0, linePx: 0, cut: cutDepth })[0]?.id ?? null;
}
