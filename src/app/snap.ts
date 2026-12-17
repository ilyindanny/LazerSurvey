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
 * 1 вглубь, 2 высота); track — на плоскости, по направляющей (опорной точки, параллели, продолжения); line — на линии
 * чертежа (lines — какие линии разделить, чтобы точка с ними соединилась; hl — подсветить); face — на грани; grid — по
 * шагу сетки; free — как есть; held — точка шага по набранным числам, aim — куда показывает указатель (решение 055).
 * guides — направляющие: отрезки от того, что ведёт (решения 054, 059).
 */
export interface Snap { q: V3; node?: string; kind: 'node' | 'proj' | 'axis' | 'track' | 'line' | 'face' | 'grid' | 'free' | 'held'; axis?: 0 | 1 | 2; of?: string; guides?: [V3, V3][]; aim?: V3; lines?: string[]; hl?: Lit[] }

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

/** Линия чертежа для прилипания: id, концы в координатах вида; own — лежит в плоскости точки (точка на ней с ней соединится). */
export interface PlaneLine { id: string; a: V3; b: V3; own: boolean }
/** Линии, на которых лежит точка q (не дальше 0,5 мм): с ними она соединится. */
export function through(q: V3, ls: { id: string; a: V3; b: V3 }[]): { id: string; a: V3; b: V3 }[] {
  return ls.filter(l => { const u = sub(l.b, l.a), L2 = dot(u, u), t = L2 > 1e-12 ? dot(sub(q, l.a), u) / L2 : 0;
    return t >= 0 && t <= 1 && norm(sub(q, add(l.a, scale(u, t)))) <= 0.5; });
}
/** Подсветка линии, по которой встала точка: own — точка с ней соединится (сплошная), иначе только ведёт (пунктир). */
export interface Lit { a: V3; b: V3; own: boolean }
/**
 * Что ведёт точку на плоскости (решения 054, 059). refs — опорные точки; prev — предыдущая точка; dirs — линии, по
 * направлению которых от предыдущей идут параллель и перпендикуляр; ext — линии, у которых ведёт продолжение за концы;
 * lines — линии чертежа (на них точка встаёт). flat — плоский вид: всё берётся, как видно (проекцией на плоскость); в 3D
 * — как есть в пространстве: направление — если линия параллельна плоскости, продолжение — если лежит в ней.
 */
export interface PlaneCtx { refs: V3[]; prev?: V3; dirs?: [V3, V3][]; ext?: [V3, V3][]; lines?: PlaneLine[]; flat?: boolean; step: number; trackPx: number; linePx?: number }
/**
 * Носитель — прямая или отрезок на плоскости, на который может лечь точка: o + d·t, t в [lo, hi]. Шаг сетки на нём: вдоль
 * оси мира — от нуля, как везде; косой — от ближнего из его якорей (начало и конец линии, предыдущая точка). from —
 * откуда к точке направляющая; line — линия чертежа; src — линия, от которой взято направление (её подсветить).
 */
interface Carrier { o: V3; d: V3; lo: number; hi: number; anchors: number[]; px: number; from?: V3[]; line?: PlaneLine; src?: [V3, V3] }

/**
 * Точка на плоскости (решения 054, 059): рабочая плоскость вида, уровень в 3D, грань. raw — точка плоскости под курсором,
 * n — нормаль, axes — оси мира, лежащие в плоскости. Одна схема, как в чертёжных программах:
 *   носители — следы опорных точек по осям (054), от предыдущей точки — параллель и перпендикуляр к линиям dirs,
 *   продолжения линий ext, сами линии чертежа;
 *   у курсора пересеклись два носителя — точка на пересечении; один — на нём, по шагу; никого — шаг сетки по осям.
 * Геометрия сильнее сетки: сетка — только когда ничего не ведёт.
 */
export function onPlane(cam: Cam, B: Basis, raw: V3, n: V3, axes: V3[], c: PlaneCtx): { q: V3; kind: 'line' | 'track' | 'grid' | 'free'; guides: [V3, V3][]; lines: string[]; hl: Lit[] } {
  const toP = (v: V3) => sub(v, scale(n, dot(sub(v, raw), n)));          // на плоскость вдоль нормали (плоский вид — как видно)
  const inPlane = (v: V3) => Math.abs(dot(sub(v, raw), n)) <= 0.5;
  const axisOf = (d: V3) => axes.findIndex(e => Math.abs(dot(e, d)) > 1 - 1e-9);
  const INF = Infinity, cs: Carrier[] = [], linePx = c.linePx ?? c.trackPx;
  const add1 = (k: Omit<Carrier, 'd'> & { d: V3 }) => { const L = norm(k.d); if (L > 1e-9) cs.push({ ...k, d: scale(k.d, 1 / L) }); };
  for (const R of c.refs) { const o = toP(R); for (const e of axes) add1({ o, d: cross(n, e), lo: -INF, hi: INF, anchors: [], px: c.trackPx, from: [R] }); }
  if (c.prev) {                                                           // от предыдущей — параллель и перпендикуляр
    const o = toP(c.prev), seen: V3[] = [...axes];                        // вдоль осей у предыдущей уже есть следы
    for (const [a, b] of c.dirs ?? []) {
      const u0 = sub(b, a), u = c.flat ? sub(u0, scale(n, dot(u0, n))) : u0;
      if (norm(u) < 1e-9 || Math.abs(dot(unit(u), n)) > 1e-3) continue;  // в 3D — только линии, параллельные плоскости
      for (const d of [unit(u), unit(cross(n, u))]) {
        if (seen.some(v => Math.abs(dot(v, d)) > 1 - 1e-9)) continue;
        seen.push(d); add1({ o, d, lo: -INF, hi: INF, anchors: [0], px: c.trackPx, from: [c.prev], src: [a, b] });
      }
    }
  }
  for (const [a, b] of c.ext ?? []) {                                     // продолжения за концы
    if (!c.flat && !(inPlane(a) && inPlane(b))) continue;
    const A = toP(a), Z = toP(b); add1({ o: A, d: sub(Z, A), lo: -INF, hi: INF, anchors: [0, norm(sub(Z, A))], px: c.trackPx, from: [A, Z], src: [a, b] });
  }
  for (const L of c.lines ?? []) { const A = toP(L.a), Z = toP(L.b), len = norm(sub(Z, A)); add1({ o: A, d: sub(Z, A), lo: 0, hi: len, anchors: [0, len], px: linePx, line: L }); }
  // у курсора — по расстоянию на экране до видимой части; при равном — линия на плоскости, потом линия, потом след
  const S = project(cam, B, raw), at = (k: Carrier, t: number) => add(k.o, scale(k.d, t));
  const scrDist = (k: Carrier): number => {
    if (k.hi === INF) return screenDist(cam, B, S.x, S.y, k.o, k.d);
    const cl = clipSeg(cam, B, at(k, k.lo), at(k, k.hi)); if (!cl) return INF;
    const a = project(cam, B, cl[0]), b = project(cam, B, cl[1]), ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((S.x - a.x) * ex + (S.y - a.y) * ey) / L2)) : 0;
    return Math.hypot(a.x + t * ex - S.x, a.y + t * ey - S.y);
  };
  const rank = (k: Carrier) => (k.line ? (k.line.own ? 0 : 1) : 2);
  const near = cs.map(k => ({ k, d: scrDist(k) })).filter(x => x.d <= x.k.px).sort((a, b) => (Math.abs(a.d - b.d) > 0.5 ? a.d - b.d : rank(a.k) - rank(b.k)));
  // точка соединится со всеми линиями плоскости, на которых оказалась (как бы ни встала); они — сплошной подсветкой
  const own = (c.lines ?? []).filter(l => l.own);
  const result = (q: V3, used: Carrier[]) => {
    const guides: [V3, V3][] = [], on = through(q, own), hl: Lit[] = on.map(l => ({ a: l.a, b: l.b, own: true }));
    for (const k of used) {
      if (k.line) { if (!k.line.own) hl.push({ a: at(k, k.lo), b: at(k, k.hi), own: false }); continue; }
      if (k.src) hl.push({ a: k.src[0], b: k.src[1], own: false });
      const F = k.from!.reduce((m, v) => (norm(sub(toP(v), q)) < norm(sub(toP(m), q)) ? v : m)), foot = toP(F);
      guides.push([foot, q]); if (norm(sub(foot, F)) > 0.5) guides.push([F, foot]);
    }
    return { q, kind: used.some(k => k.line) ? 'line' as const : 'track' as const, guides, lines: on.map(l => l.id), hl };
  };
  let best: { q: V3; d: number; ks: Carrier[] } | null = null;           // пересечение двух носителей у курсора
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
    const a = near[i]!.k, b = near[j]!.k, den = dot(cross(a.d, b.d), n); if (Math.abs(den) < 1e-6) continue;   // параллельны
    const w = sub(b.o, a.o), ta = dot(cross(w, b.d), n) / den, tb = dot(cross(w, a.d), n) / den;
    if (ta < a.lo - 1e-6 || ta > a.hi + 1e-6 || tb < b.lo - 1e-6 || tb > b.hi + 1e-6) continue;
    const q = at(a, ta), p = project(cam, B, q), d = Math.hypot(p.x - S.x, p.y - S.y);
    if (p.z > NEAR_MM && d <= Math.max(a.px, b.px) && (!best || d < best.d - 1e-9)) best = { q, d, ks: [a, b] };
  }
  if (best) return result(best.q, best.ks);
  if (near.length) {                                                      // один носитель — на нём, по шагу
    const k = near[0]!.k, st = c.step, ax = axisOf(k.d);
    let t = Math.max(k.lo, Math.min(k.hi, dot(sub(raw, k.o), k.d)));
    if (st > 0) {
      let t2 = t;
      if (ax >= 0) { const e = axes[ax]!, v = dot(at(k, t), e); t2 = t + (Math.round(v / st) * st - v) / dot(k.d, e); }
      else if (k.anchors.length) { const a0 = k.anchors.reduce((m, a) => (Math.abs(a - t) < Math.abs(m - t) ? a : m)); t2 = a0 + Math.round((t - a0) / st) * st; }
      if (t2 >= k.lo - 1e-9 && t2 <= k.hi + 1e-9) t = t2;
    }
    return result(at(k, t), [k]);
  }
  let q = raw;                                                            // никого — шаг сетки по осям
  for (const e of axes) { const v = dot(raw, e); if (c.step > 0) q = add(q, scale(e, Math.round(v / c.step) * c.step - v)); }
  return { ...result(q, []), kind: axes.length && c.step > 0 ? 'grid' : 'free' };
}

/** Снимок прилипания из точки на плоскости. */
const fromPlane = (r: ReturnType<typeof onPlane>, kind: Snap['kind']): Snap =>
  ({ q: r.q, kind, guides: r.guides, ...(r.lines.length ? { lines: r.lines } : {}), ...(r.hl.length ? { hl: r.hl } : {}) });

/**
 * Плоский вид: новая точка всегда в рабочей плоскости (глубина workD), как набросок на плоскости. Узел на этой плоскости
 * — соединиться с ним; узел с другой глубины — его проекция на плоскость (линия не уходит из плоскости, а точка
 * совпадает с узлом на экране). Дальше — носители (onPlane), как видно: линии на рабочей плоскости (точка на них
 * соединится), линии с другой глубины — проекцией (только ведут), опорные, шаг сетки.
 */
export function snapPoint(cam: Cam, B: Basis, nodes: Pt[], x: number, y: number, workD: number, opts: Omit<PlaneCtx, 'lines' | 'flat'> & { nodePx: number; grid: boolean; segs?: Seg[] }): Snap | null {
  const onPlaneNodes = nodes.filter(p => Math.abs(dot(p.q, B.f) - workD) <= 1);
  const own = nearNode(cam, B, onPlaneNodes, x, y, opts.nodePx, workD);
  if (own) return { q: own.p.q, node: own.p.id, kind: 'node' };
  const at = (v: V3) => Math.abs(dot(v, B.f) - workD) <= 1;
  const lines = (opts.segs ?? []).map(l => ({ ...l, own: at(l.a) && at(l.b) }));
  const other = nearNode(cam, B, nodes, x, y, opts.nodePx, workD);
  if (other) { const q = add(other.p.q, scale(B.f, workD - dot(other.p.q, B.f))), on = through(q, lines.filter(l => l.own));
    return { q, kind: 'proj', of: other.p.id, ...(on.length ? { lines: on.map(l => l.id), hl: on.map(l => ({ a: l.a, b: l.b, own: true })) } : {}) }; }
  if (!opts.grid) return null;
  const r = onPlane(cam, B, unproject(cam, B, x, y, workD), B.f, [B.r, B.u], { ...opts, lines, flat: true });
  return fromPlane(r, r.kind);
}

const AX: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** Оси мира, лежащие в плоскости с нормалью n: по ним на плоскости работают опорные точки и сетка. */
const axesIn = (n: V3): V3[] => AX.filter(e => Math.abs(dot(e, n)) < 1e-3);
/** Глубина «у самого зрителя»: при совпадении на экране выигрывает ближний к тебе. */
export const NEAR = -1e9;

/**
 * 3D: стоящий узел; от предыдущей точки — по оси (вдоль, вглубь, высота), если курсор у её следа на экране: там, где
 * ось пересекла линию чертежа (у курсора), иначе длина — до уровня опорной точки, если курсор у него, иначе по шагу;
 * иначе — на грани под курсором; иначе — на уровне предыдущей точки (если смотришь почти горизонтально — на вертикали
 * лицом к тебе). На грани и на уровне — носители (onPlane) в пространстве: линии, лежащие в этой плоскости, опорные,
 * шаг сетки по осям мира в плоскости.
 */
export function snap3d(cam: Cam, B: Basis, nodes: Pt[], faces: Poly[], x: number, y: number, opts: Omit<PlaneCtx, 'lines' | 'prev' | 'flat'> & { from?: V3; nodePx: number; axisPx: number; segs?: Seg[] }): Snap | null {
  const n = nearNode(cam, B, nodes, x, y, opts.nodePx, NEAR);  // совпали на экране — ближний к тебе
  if (n) return { q: n.p.q, node: n.p.id, kind: 'node' };
  const from = opts.from, step = opts.step, segs = opts.segs ?? [], linePx = opts.linePx ?? opts.trackPx;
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
      const b = best as { k: 0 | 1 | 2; t: number }, e = AX[b.k]!, at = scr(add(from, scale(e, b.t)));
      let hit: { q: V3; d: number } | null = null;            // ось пересекла линию чертежа у курсора — там
      for (const l of segs) {
        const u = sub(l.b, l.a), w = sub(l.a, from), m = cross(e, u), mm = dot(m, m); if (mm < 1e-12) continue;
        const t = dot(cross(w, u), m) / mm, s = dot(cross(w, e), m) / mm, q = add(from, scale(e, t));
        if (s < -1e-9 || s > 1 + 1e-9 || Math.abs(t) < 0.5 || norm(sub(q, add(l.a, scale(u, s)))) > 0.5) continue;
        const p = scr(q), d = px(p, at); if (p.z > NEAR_MM && d <= linePx && (!hit || d < hit.d)) hit = { q, d };
      }
      if (hit) { const on = through(hit.q, segs); return { q: hit.q, kind: 'line', axis: b.k, lines: on.map(l => l.id), hl: on.map(l => ({ a: l.a, b: l.b, own: true })), guides: [] }; }
      let ref: V3 | null = null, dr = Infinity;
      for (const R of opts.refs) {                                    // длина до уровня опорной точки по этой оси
        const tR = R[b.k] - from[b.k], pR = scr(add(from, scale(e, tR))), d = px(pR, at);
        if (Math.abs(tR) > 0.5 && pR.z > NEAR_MM && d <= opts.trackPx && d < dr) { ref = R; dr = d; }
      }
      const t = ref ? ref[b.k] - from[b.k] : step > 0 ? Math.round(b.t / step) * step : b.t, q = add(from, scale(e, t)), on = through(q, segs);
      return { q, kind: 'axis', axis: b.k, guides: ref ? [[ref, q]] : [], ...(on.length ? { lines: on.map(l => l.id), hl: on.map(l => ({ a: l.a, b: l.b, own: true })) } : {}) };
    }
  }
  const at = (raw: V3 | null, nn: V3, kind: 'face' | 'plane'): Snap | null => {
    if (!raw) return null;
    const on = (v: V3) => Math.abs(dot(nn, sub(v, raw))) <= 0.5;
    const r = onPlane(cam, B, raw, nn, axesIn(nn), { ...opts, prev: from, lines: segs.filter(l => on(l.a) && on(l.b)).map(l => ({ ...l, own: true })) });
    return fromPlane(r, r.kind === 'line' ? 'line' : kind === 'face' ? 'face' : r.kind);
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
