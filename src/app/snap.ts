// Куда встанет точка и что под курсором. Чистые функции: экранные расстояния — в пикселях, мир — в координатах вида (мм).
import { add, cross, dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';
import { clipPoly, clipSeg, newell, NEAR_MM, project, ray, unproject, type Basis, type Cam } from './camera.ts';
import { triangulate } from '../engine/surface.ts';
import { SAME_MM, faceFrame, flatness, inPolygon, to2 } from '../engine/scene.ts';

export interface Pt { id: string; q: V3 }
export interface Seg { id: string; a: V3; b: V3 }
/** Грань на экране: обход (pts) и куски её поверхности (parts: плоская — сам обход, гнутая — треугольники через её
 *  точки, 074); без parts — куски по обходу. */
export interface Poly { id: string; pts: V3[]; parts?: V3[][] }

/**
 * Точка для рисования и перетаскивания. node — стоящий узел (соединиться с ним); proj — проекция узла с другой глубины
 * на рабочую плоскость (новая точка, с тем узлом не соединена); axis — по оси от предыдущей точки (axis: 0 вдоль,
 * 1 вглубь, 2 высота); track — на плоскости, по направляющей; line — на линии чертежа (lines — какие линии разделить,
 * чтобы точка с ними соединилась); face — на грани; grid — по шагу сетки; free — как есть; held — точка шага по
 * набранным числам, aim — куда показывает указатель (решение 055). Что видно (решения 054, 062): guides — направляющие
 * (от опорной точки к точке, рисуются навылет в обе стороны), drops — от опорной точки на плоскость, hl — линии
 * (на которой точка, вдоль которой идёшь, что ведёт проекцией), marks — знаки прямого угла. keys — что держит точку
 * сейчас: следующее движение держит их дальше (onPlane, hold).
 */
export interface Snap { q: V3; node?: string; kind: 'node' | 'proj' | 'axis' | 'track' | 'line' | 'face' | 'grid' | 'free' | 'held'; faces?: string[]; axis?: 0 | 1 | 2; of?: string; guides?: [V3, V3][]; drops?: [V3, V3][]; beams?: { q: V3; axis: 0 | 1 | 2 }[]; horizon?: Seg[]; aim?: V3; lines?: string[]; hl?: Lit[]; marks?: Square[]; keys?: string[] }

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

/** Линия чертежа для прилипания: id, концы в координатах вида; own — лежит в плоскости точки (точка на ней с ней соединится). */
export interface PlaneLine { id: string; a: V3; b: V3; own: boolean; face?: boolean }
/** Линии, на которых лежит точка q (не дальше 0,5 мм): с ними она соединится. */
export function through<T extends { id: string; a: V3; b: V3 }>(q: V3, ls: T[]): T[] {
  return ls.filter(l => { const u = sub(l.b, l.a), L2 = dot(u, u), t = L2 > 1e-12 ? dot(sub(q, l.a), u) / L2 : 0;
    return t >= 0 && t <= 1 && norm(sub(q, add(l.a, scale(u, t)))) <= 0.5; });
}
/**
 * Подсветка линии (решение 062): on — точка на ней и с ней соединится; par — идёшь параллельно ей (линия горит сама);
 * see — линия с другой глубины ведёт проекцией.
 */
export interface Lit { a: V3; b: V3; kind: 'on' | 'par' | 'see' }
/** Знак прямого угла: в точке at между линией (u) и перпендикуляром к ней (v), u и v — единичные. */
export interface Square { at: V3; u: V3; v: V3 }
/** Во сколько раз дальше порога держит направляющая или линия, которая уже держит точку: пальцем не соскакиваешь. */
const HOLD = 2;
/**
 * Направление (решения 060, 063): ось мира или направление линий — само и поперёк (в плоскости). par — линии вдоль
 * него, perp — поперёк (у осей — нет).
 */
export interface Dir { d: V3; axis: boolean; par: [V3, V3][]; perp: [V3, V3][] }

/**
 * Направления на плоскости с нормалью n (n = null — в пространстве): оси мира и направления данных линий; на плоскости —
 * и поперёк каждой. flat — плоский вид: линии берутся, как видно (проекцией); иначе — только параллельные плоскости.
 */
export function drawDirs(axes: V3[], segs: Seg[], n: V3 | null, flat: boolean): Dir[] {
  const out: Dir[] = axes.map(d => ({ d, axis: true, par: [], perp: [] }));
  const put = (d: V3, s: [V3, V3], along: boolean) => {
    let k = out.find(x => Math.abs(dot(x.d, d)) > 1 - 1e-9); if (!k) out.push(k = { d, axis: false, par: [], perp: [] });
    if (!k.axis) (along ? k.par : k.perp).push(s);
  };
  for (const l of segs) {
    let u = sub(l.b, l.a); if (n && flat) u = sub(u, scale(n, dot(u, n)));
    const L = norm(u); if (L < 1e-6 || (n && Math.abs(dot(u, n)) > 1e-3 * L)) continue;
    u = scale(u, 1 / L); put(u, [l.a, l.b], true); if (n) put(unit(cross(n, u)), [l.a, l.b], false);
  }
  return out;
}

/**
 * Что ведёт точку на плоскости (решения 054, 063): опорные точки; segs — линии чертежа (точка встаёт на них); dirLines —
 * линии, вокруг которых работаешь (у предыдущей точки, в цепочке, которые навёл): их направления, вдоль и поперёк,
 * ведут вместе с осями; шаг сетки; пороги на экране; hold — что держало точку прошлым движением (Snap.keys): держит до
 * HOLD порогов.
 */
export interface PlaneCtx { refs: V3[]; segs?: Seg[]; dirLines?: Seg[]; flat?: boolean; step: number; trackPx: number; linePx?: number; hold?: string[]; cuts?: Seg[] }
/**
 * Носитель — прямая или отрезок на плоскости, на который может лечь точка: o + d·t, t в [lo, hi]. Шаг на нём: вдоль оси
 * мира — от нуля, как везде; косой — от ближнего якоря (опорная точка, концы линии). from — опорная точка, от которой он
 * идёт; dir — его направление чертежа; line — линия чертежа.
 */
interface Carrier { o: V3; d: V3; lo: number; hi: number; anchors: number[]; px: number; from?: V3; dir?: Dir; line?: PlaneLine }

/**
 * Точка на плоскости (решения 054, 063): рабочая плоскость вида, уровень в 3D, грань. raw — точка плоскости под курсором,
 * n — нормаль, axes — оси мира, лежащие в плоскости. Одна схема: носители — от каждой опорной точки прямые по осям и по
 * направлениям линий, вокруг которых работаешь (вдоль и поперёк: параллель, перпендикуляр, продолжение, «напротив»), и
 * сами линии чертежа; у курсора пересеклись два — точка на пересечении; один — на нём, по шагу; никого — шаг сетки по
 * осям. Геометрия сильнее сетки. На плоском виде линии — как видно (с другой глубины ведут, но не соединяются); в 3D —
 * лежащие в плоскости.
 */
export function onPlane(cam: Cam, B: Basis, raw: V3, n: V3, axes: V3[], c: PlaneCtx): { q: V3; kind: 'line' | 'face' | 'track' | 'grid' | 'free'; guides: [V3, V3][]; drops: [V3, V3][]; lines: string[]; faces: string[]; hl: Lit[]; marks: Square[]; keys: string[] } {
  const toP = (v: V3) => sub(v, scale(n, dot(sub(v, raw), n)));          // на плоскость вдоль нормали (плоский вид — как видно)
  const onIt = (v: V3) => Math.abs(dot(sub(v, raw), n)) <= 1;
  const axisOf = (d: V3) => axes.findIndex(e => Math.abs(dot(e, d)) > 1 - 1e-9);
  const INF = Infinity, cs: Carrier[] = [], linePx = c.linePx ?? c.trackPx, segs = c.segs ?? [];
  const add1 = (k: Carrier) => { const L = norm(k.d); if (L > 1e-9) cs.push({ ...k, d: scale(k.d, 1 / L) }); };
  const dirs = drawDirs(axes, c.dirLines ?? [], n, !!c.flat);
  // опорная точка ведёт по направлениям чертежа; в 3D — только лежащая на этой плоскости: с другой плоскости приходит
  // одно «напротив» — она, перенесённая на плоскость по перпендикуляру (089)
  const feet: { R: V3; f: V3 }[] = [];
  for (const R of c.refs) {
    if (!c.flat && !onIt(R)) { feet.push({ R, f: toP(R) }); continue; }
    const o = toP(R); for (const D of dirs) add1({ o, d: D.d, lo: -INF, hi: INF, anchors: D.axis ? [] : [0], px: c.trackPx, from: R, dir: D });
  }
  // грани, срезанные плоскостью (cuts), — тоже линии на ней: точка на срезе — на грани (стена с плана на уровне точки)
  const lines: PlaneLine[] = [...segs.map(l => ({ ...l, own: onIt(l.a) && onIt(l.b) })).filter(l => c.flat || l.own), ...(c.cuts ?? []).filter(l => c.flat || (onIt(l.a) && onIt(l.b))).map(l => ({ ...l, own: true, face: true }))];
  for (const L of lines) { const A = toP(L.a), Z = toP(L.b), len = norm(sub(Z, A)); add1({ o: A, d: sub(Z, A), lo: 0, hi: len, anchors: [0, len], px: linePx, line: L }); }
  // у курсора — по расстоянию на экране до видимой части; при равном — линия на плоскости, потом линия, потом направляющая
  const S = project(cam, B, raw), at = (k: Carrier, t: number) => add(k.o, scale(k.d, t));
  const scrDist = (k: Carrier): number => {
    if (k.hi === INF) return screenDist(cam, B, S.x, S.y, k.o, k.d);
    const cl = clipSeg(cam, B, at(k, k.lo), at(k, k.hi)); if (!cl) return INF;
    const a = project(cam, B, cl[0]), b = project(cam, B, cl[1]), ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((S.x - a.x) * ex + (S.y - a.y) * ey) / L2)) : 0;
    return Math.hypot(a.x + t * ex - S.x, a.y + t * ey - S.y);
  };
  const rank = (k: Carrier) => (k.line ? (k.line.own ? 0 : 1) : 2);
  const keyOf = (k: Carrier) => (k.line ? `${k.line.face ? 'c' : 'l'}:${k.line.id}:${k.o.map(Math.round).join(',')}` : `t:${[...k.from!, ...k.d].map(v => Math.round(v * 1e4)).join(',')}`);
  const hold = new Set(c.hold ?? []);
  for (const k of cs) if (hold.has(keyOf(k))) k.px *= HOLD;               // уже держит — держит дальше
  const near = cs.map(k => ({ k, d: scrDist(k) })).filter(x => x.d <= x.k.px).sort((a, b) => (Math.abs(a.d - b.d) > 0.5 ? a.d - b.d : rank(a.k) - rank(b.k)));
  // точка соединится со всеми линиями плоскости, на которых оказалась (как бы ни встала); они — сплошной подсветкой
  const own = lines.filter(l => l.own);
  const result = (q: V3, used: Carrier[]) => {
    const on = through(q, own), hl: Lit[] = on.map(l => ({ a: l.a, b: l.b, kind: 'on' as const }));
    const guides: [V3, V3][] = [], drops: [V3, V3][] = [], marks: Square[] = [];
    for (const k of used) {
      if (k.line) { if (!k.line.own) hl.push({ a: at(k, k.lo), b: at(k, k.hi), kind: 'see' }); continue; }
      const R = k.from!, foot = toP(R), D = k.dir!;
      guides.push([foot, q]); if (norm(sub(foot, R)) > 0.5) drops.push([R, foot]);
      for (const [a, b] of D.par) hl.push({ a, b, kind: 'par' });       // параллельно — линия горит сама
      for (const [a, b] of D.perp) {                                     // поперёк — перпендикуляр от линии и знак прямого угла
        if (!c.flat && !(onIt(a) && onIt(b))) continue;                  // в 3D знак — только у линии на этой плоскости (089)
        const A = toP(a), Z = toP(b), L = norm(sub(Z, A)), u = scale(sub(Z, A), 1 / L), t = dot(sub(foot, A), u);
        if (t < -0.5 || t > L + 0.5) continue;                           // перпендикуляр мимо самой линии
        const F = add(A, scale(u, t)), v = sub(q, F); if (norm(sub(F, foot)) > 0.5 && !guides.some(([g]) => norm(sub(g, F)) <= 0.5)) guides.push([F, foot]);
        if (norm(v) > 0.5 && !marks.some(m => norm(sub(m.at, F)) <= 0.5)) marks.push({ at: F, u: t > L / 2 ? scale(u, -1) : u, v: unit(v) });   // низ и верх стены — один знак
      }
    }
    const kind = used.some(k => k.line && !k.line.face) ? 'line' as const : used.some(k => k.line) ? 'face' as const : 'track' as const;
    return { q, kind, guides, drops, lines: on.filter(l => !l.face).map(l => l.id), faces: [...new Set(on.filter(l => l.face).map(l => l.id))], hl, marks, keys: used.map(keyOf) };
  };
  let best: { q: V3; d: number; ks: Carrier[] } | null = null;           // пересечение двух носителей у курсора
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
    const a = near[i]!.k, b = near[j]!.k, den = dot(cross(a.d, b.d), n); if (Math.abs(den) < 1e-6) continue;   // параллельны
    const w = sub(b.o, a.o), ta = dot(cross(w, b.d), n) / den, tb = dot(cross(w, a.d), n) / den;
    if (ta < a.lo - 1e-6 || ta > a.hi + 1e-6 || tb < b.lo - 1e-6 || tb > b.hi + 1e-6) continue;
    const q = at(a, ta), p = project(cam, B, q), d = Math.hypot(p.x - S.x, p.y - S.y);
    if (p.z > NEAR_MM && d <= Math.max(a.px, b.px) && (!best || d < best.d - 1e-9)) best = { q, d, ks: [a, b] };
  }
  // «напротив» точки с другой плоскости (089): у курсора — туда; пересечение двух носителей ближе — оно
  const footKey = (f: V3) => `f:${f.map(Math.round).join(',')}`;
  const foot = feet.map(x => { const p = project(cam, B, x.f); return { ...x, z: p.z, d: Math.hypot(p.x - S.x, p.y - S.y) }; })
    .filter(x => x.z > NEAR_MM && x.d <= c.trackPx * (hold.has(footKey(x.f)) ? HOLD : 1)).sort((a, b) => a.d - b.d)[0];
  if (foot && (!best || foot.d < best.d) && (best || !near.length || foot.d <= near[0]!.d)) {
    const r0 = result(foot.f, []);
    return { ...r0, kind: r0.lines.length ? 'line' : 'track', drops: [[foot.R, foot.f]], keys: [footKey(foot.f)] };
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

/**
 * Срез граней плоскостью (нормаль n, глубина d): отрезки, где поверхность грани (плоская — по углам, гнутая — по
 * треугольникам) её пересекает. Грань в самой плоскости не режется — её края и так линии на ней.
 */
export function sections(faces: Poly[], n: V3, d: number): Seg[] {
  const out: Seg[] = [];
  for (const f of faces) {
    if (f.pts.every(p => Math.abs(dot(p, n) - d) <= 1)) continue;
    const piece = (P: V3[]) => {
      const xs: V3[] = [];
      for (let i = 0; i < P.length; i++) {
        const a = P[i]!, b = P[(i + 1) % P.length]!, da = dot(a, n) - d, db = dot(b, n) - d;
        if ((da < 0) !== (db < 0)) xs.push(add(a, scale(sub(b, a), da / (da - db))));
      }
      if (xs.length < 2) return;
      const u = sub(xs[1]!, xs[0]!); xs.sort((p, q) => dot(sub(p, xs[0]!), u) - dot(sub(q, xs[0]!), u));   // невыпуклая — парами по порядку
      for (let i = 0; i + 1 < xs.length; i += 2) if (norm(sub(xs[i + 1]!, xs[i]!)) > 0.5) out.push({ id: f.id, a: xs[i]!, b: xs[i + 1]! });
    };
    for (const P of f.parts?.length ? f.parts : [f.pts]) piece(P);
  }
  return out;
}

/** Снимок прилипания из точки на плоскости. */
const fromPlane = (r: ReturnType<typeof onPlane>, kind: Snap['kind']): Snap => ({ q: r.q, kind, guides: r.guides,
  ...(r.drops.length ? { drops: r.drops } : {}), ...(r.lines.length ? { lines: r.lines } : {}), ...(r.faces.length ? { faces: r.faces } : {}), ...(r.hl.length ? { hl: r.hl } : {}), ...(r.marks.length ? { marks: r.marks } : {}), ...(r.keys.length ? { keys: r.keys } : {}) });

/**
 * Какой из узлов у курсора (решения 060, 063): ближе px на экране; из них — тот, к которому линия от предыдущей точки
 * ляжет по оси или вдоль или поперёк линии, вокруг которой работаешь, — его ты и имел в виду; при равном — ближний на экране, из
 * совпавших — ближний к глубине pref. q — где встанет точка (у проекции узла — на рабочей плоскости).
 */
function pickNode(cam: Cam, B: Basis, nodes: { p: Pt; q: V3 }[], x: number, y: number, px: number, pref: number, prev: V3 | undefined, dirs: Dir[], n: V3 | null): { p: Pt; q: V3 } | null {
  const aligned = (q: V3) => {
    if (!prev) return false;
    let v = sub(q, prev); if (n) v = sub(v, scale(n, dot(v, n)));
    return norm(v) > 0.5 && dirs.some(D => norm(sub(v, scale(D.d, dot(v, D.d)))) <= 0.5);
  };
  let best: { c: { p: Pt; q: V3 }; al: boolean; d: number; z: number } | null = null;
  for (const c of nodes) {
    const s = project(cam, B, c.p.q), d = Math.hypot(s.x - x, s.y - y); if (d > px || s.z <= NEAR_MM) continue;   // за спиной не видно
    const al = aligned(c.q), z = Math.abs(s.d - pref);
    if (!best || (al && !best.al) || (al === best.al && (d < best.d - 1 || (Math.abs(d - best.d) <= 1 && z < best.z)))) best = { c, al, d, z };
  }
  return best?.c ?? null;
}

/**
 * Плоский вид: новая точка всегда в рабочей плоскости (глубина workD), как набросок на плоскости. Узел на этой плоскости
 * — соединиться с ним; узел с другой глубины — его проекция на плоскость (линия не уходит из плоскости, а точка
 * совпадает с узлом на экране). Дальше — носители (onPlane), как видно; шаг сетки.
 */
export function snapPoint(cam: Cam, B: Basis, nodes: Pt[], x: number, y: number, workD: number, opts: Omit<PlaneCtx, 'flat'> & { prev?: V3; nodePx: number; grid: boolean }): Snap | null {
  const segs = opts.segs ?? [], dirs = drawDirs([B.r, B.u], opts.dirLines ?? [], B.f, true), onW = (q: V3) => Math.abs(dot(q, B.f) - workD) <= 1;
  const own = pickNode(cam, B, nodes.filter(p => onW(p.q)).map(p => ({ p, q: p.q })), x, y, opts.nodePx, workD, opts.prev, dirs, B.f);
  if (own) return { q: own.q, node: own.p.id, kind: 'node' };
  const other = pickNode(cam, B, nodes.map(p => ({ p, q: add(p.q, scale(B.f, workD - dot(p.q, B.f))) })), x, y, opts.nodePx, workD, opts.prev, dirs, B.f);
  if (other) {
    const on = through(other.q, segs.filter(l => onW(l.a) && onW(l.b)));
    return { q: other.q, kind: 'proj', of: other.p.id, ...(on.length ? { lines: on.map(l => l.id), hl: on.map(l => ({ a: l.a, b: l.b, kind: 'on' as const })) } : {}) };
  }
  if (!opts.grid) return null;
  const r = onPlane(cam, B, unproject(cam, B, x, y, workD), B.f, [B.r, B.u], { ...opts, flat: true });
  return fromPlane(r, r.kind);
}

const AX: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** Оси мира, лежащие в плоскости с нормалью n: по ним на плоскости работают опорные точки и сетка. */
const axesIn = (n: V3): V3[] => AX.filter(e => Math.abs(dot(e, n)) < 1e-3);
/** Глубина «у самого зрителя»: при совпадении на экране выигрывает ближний к тебе. */
export const NEAR = -1e9;

/**
 * 3D: стоящий узел; от предыдущей точки — по оси (вдоль, вглубь, высота), если курсор у её следа на экране: там, где
 * ось пересекла линию чертежа или упёрлась в стену (у курсора), иначе длина — до уровня опорной точки, если курсор у него, иначе по шагу;
 * иначе — на грани под курсором; иначе — на уровне предыдущей точки (если смотришь почти горизонтально — на вертикали
 * лицом к тебе). На грани и на уровне — носители (onPlane) в пространстве: линии, лежащие в этой плоскости, опорные
 * по направлениям чертежа, шаг сетки по осям мира в плоскости. Из узлов у курсора — тот, к которому линия от предыдущей
 * ляжет по оси или вдоль линии чертежа.
 */
export function snap3d(cam: Cam, B: Basis, nodes: Pt[], faces: Poly[], x: number, y: number, opts: Omit<PlaneCtx, 'flat'> & { from?: V3; nodePx: number; axisPx: number; solid?: boolean }): Snap | null {
  // лазер в предыдущей точке (091): где её три оси проходят стены — точки в цвете оси; её горизонт по всем стенам —
  // жёлтый пунктир. Видно сразу, ещё не поймав ось; у курсора — туда (точка на стене)
  const from = opts.from;
  if (!from) return snap3dAt(cam, B, nodes, faces, x, y, opts, [], []);
  const beams: { q: V3; axis: 0 | 1 | 2 }[] = [];
  AX.forEach((e, k) => { for (const F of faces) for (const pts of F.parts ?? pieces(F.pts)) {
    const nn = unit(newell(pts)), den = dot(nn, e); if (Math.abs(den) < 1e-6) continue;
    const t = dot(nn, sub(pts[0]!, from)) / den; if (Math.abs(t) < 0.5) continue;
    const q = add(from, scale(e, t)), fr = faceFrame(pts); if (inPolygon(to2(fr, q), pts.map(v => to2(fr, v))) && project(cam, B, q).z > NEAR_MM) beams.push({ q, axis: k as 0 | 1 | 2 });
  } });
  const horizon = sections(faces, [0, 0, 1], from[2]);
  const out = snap3dAt(cam, B, nodes, faces, x, y, { ...opts, cuts: horizon }, beams, horizon);
  return out ? { ...out, ...(beams.length ? { beams } : {}), ...(horizon.length ? { horizon } : {}) } : null;
}

function snap3dAt(cam: Cam, B: Basis, nodes: Pt[], faces: Poly[], x: number, y: number, opts: Omit<PlaneCtx, 'flat'> & { from?: V3; nodePx: number; axisPx: number; solid?: boolean }, beams: { q: V3; axis: 0 | 1 | 2 }[], horizon: Seg[]): Snap | null {
  const from = opts.from, step = opts.step, segs = opts.segs ?? [], linePx = opts.linePx ?? opts.trackPx;
  const n = pickNode(cam, B, nodes.map(p => ({ p, q: p.q })), x, y, opts.nodePx, NEAR, from, drawDirs(AX, opts.dirLines ?? [], null, false), null);   // совпали — ближний к тебе
  if (n) return { q: n.q, node: n.p.id, kind: 'node' };
  let bh: { q: V3; axis: 0 | 1 | 2; d: number } | null = null;         // точка оси на стене у курсора
  for (const b of beams) { const p = project(cam, B, b.q), d = Math.hypot(p.x - x, p.y - y); if (d <= opts.trackPx * 1.5 && (!bh || d < bh.d)) bh = { ...b, d }; }
  if (bh) { const on = through(bh.q, [...segs, ...horizon]); const ls = on.filter(l => segs.includes(l)); return { q: bh.q, kind: 'face', axis: bh.axis, guides: [], ...(ls.length ? { lines: ls.map(l => l.id) } : {}), ...(on.length ? { hl: on.map(l => ({ a: l.a, b: l.b, kind: 'on' as const })) } : {}) }; }
  const P0 = from ? project(cam, B, from) : null;
  if (from && P0 && P0.z > NEAR_MM && !opts.solid) {                 // solid (вектор): по оси в воздух не ведёт — только её точки на стенах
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
      // ось упёрлась в стену у курсора — там (089): луч как прострел
      let wall: { q: V3; d: number } | null = null;
      for (const F of faces) for (const pts of F.parts ?? pieces(F.pts)) {
        const nn = unit(newell(pts)), den = dot(nn, e); if (Math.abs(den) < 1e-6) continue;
        const t = dot(nn, sub(pts[0]!, from)) / den; if (Math.abs(t) < 0.5) continue;
        const q = add(from, scale(e, t)), fr = faceFrame(pts); if (!inPolygon(to2(fr, q), pts.map(v => to2(fr, v)))) continue;
        const p = scr(q); if (p.z <= NEAR_MM) continue;
        const d = px(p, at); if (d <= linePx && (!wall || d < wall.d)) wall = { q, d };
      }
      if (hit && (!wall || hit.d <= wall.d + 0.5)) { const on = through(hit.q, segs); return { q: hit.q, kind: 'line', axis: b.k, lines: on.map(l => l.id), hl: on.map(l => ({ a: l.a, b: l.b, kind: 'on' as const })), guides: [] }; }
      if (wall) { const on = through(wall.q, segs); return { q: wall.q, kind: 'face', axis: b.k, guides: [], ...(on.length ? { lines: on.map(l => l.id), hl: on.map(l => ({ a: l.a, b: l.b, kind: 'on' as const })) } : {}) }; }
      let ref: V3 | null = null, dr = Infinity;
      for (const R of opts.refs) {                                    // длина до уровня опорной точки по этой оси
        const tR = R[b.k] - from[b.k], pR = scr(add(from, scale(e, tR))), d = px(pR, at);
        if (Math.abs(tR) > 0.5 && pR.z > NEAR_MM && d <= opts.trackPx && d < dr) { ref = R; dr = d; }
      }
      const t = ref ? ref[b.k] - from[b.k] : step > 0 ? Math.round(b.t / step) * step : b.t, q = add(from, scale(e, t)), on = through(q, segs);
      return { q, kind: 'axis', axis: b.k, guides: ref ? [[ref, q]] : [], ...(on.length ? { lines: on.map(l => l.id), hl: on.map(l => ({ a: l.a, b: l.b, kind: 'on' as const })) } : {}) };
    }
  }
  const at = (raw: V3 | null, nn: V3, kind: 'face' | 'plane'): Snap | null => {
    if (!raw) return null;
    const r = onPlane(cam, B, raw, nn, axesIn(nn), opts);
    return fromPlane(r, r.kind === 'line' ? 'line' : kind === 'face' ? 'face' : r.kind);
  };
  const f = pickFace(cam, B, faces, x, y);
  if (f) {                                                          // на грани — по её куску под курсором (гнутая — треугольник)
    const F = faces.find(p => p.id === f)!, pts = (F.parts ?? pieces(F.pts)).find(q => cursorIn(cam, B, q, x, y)) ?? F.pts;
    const nn = unit(newell(pts)); const s = at(rayPlane(cam, B, x, y, nn, dot(nn, pts[0]!)), nn, 'face'); if (s) return s;
  }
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
export type Hit = { kind: 'node' | 'line' | 'face' | 'laser' | 'vector' | 'column' | 'group'; id: string };
/** Ключ выбора: «n:», «l:», «f:», «v:» (вектор), «c:» (вертикаль, 099), «g:» (вектор во всю вертикаль, 100) и id; лазер — «L:laser». */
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
  for (const f of faces) for (const pts of f.parts ?? pieces(f.pts)) {
    const under = cursorIn(cam, B, pts, x, y); if (!under) continue;
    const n = newell(pts), hitq = rayPlane(cam, B, x, y, n, dot(n, pts[0]!));   // глубина самой грани под курсором: где луч её пересекает
    const z = hitq ? dot(hitq, B.f) : under.d;
    fs.push({ hit: { kind: 'face', id: f.id }, cut: away(z), d: 0, z, L: under.area });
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
export function boxPick(cam: Cam, B: Basis, segs: Seg[], faces: Poly[], x0: number, y0: number, x1: number, y1: number, free: Pt[] = []): Hit[] {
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
  for (const p of free) {                                           // свободные точки (ни линий, ни граней, 069): внутри рамки
    const s = project(cam, B, p.q); if (s.z > NEAR_MM && inR(s)) out.push({ kind: 'node', id: p.id });
  }
  return out;
}

/** Первое под курсором из узлов и линий (pickList без граней). */
export function pick(cam: Cam, B: Basis, nodes: Pt[], segs: Seg[], x: number, y: number, nodePx = 10, linePx = 6, prefer?: Parts, cut?: number, skip?: string): { kind: 'node' | 'line'; id: string } | null {
  return (pickList(cam, B, nodes, segs, [], x, y, { nodePx, linePx, prefer, cut, skip })[0] as { kind: 'node' | 'line'; id: string } | undefined) ?? null;
}

/** Курсор над куском грани (видимым, не ребром к тебе): площадь куска на экране и средняя глубина; иначе null. */
function cursorIn(cam: Cam, B: Basis, pts: V3[], x: number, y: number): { area: number; d: number } | null {
  const P = clipPoly(cam, B, pts).map(q => project(cam, B, q)); if (P.length < 3) return null;
  let area = 0; for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; area += a.x * b.y - b.x * a.y; }
  if (Math.abs(area) / 2 < 20) return null;
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i]!, b = P[j]!; if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside; }
  return inside ? { area: Math.abs(area), d: P.reduce((s, p) => s + p.d, 0) / P.length } : null;
}

/** Плоские куски обхода без её точек: плоский — он сам; неплоский — треугольниками (виден и выбирается с любой стороны). */
export function pieces(P: V3[]): V3[][] {
  if (flatness(P) <= SAME_MM) return [P];
  const fr = faceFrame(P); return triangulate(P.map(p => to2(fr, p)), []).map(t => t.map(i => P[i]!));
}

/**
 * Грань под курсором (первая из pickList): внутри её проекции (ребром к зрителю — не берётся), ближайшая к зрителю, из
 * лежащих в одной плоскости — меньшая (фигура на стене — поверх стены); перед разрезом cutDepth — после остальных.
 */
export function pickFace(cam: Cam, B: Basis, faces: Poly[], x: number, y: number, cutDepth?: number): string | null {
  return pickList(cam, B, [], [], faces, x, y, { nodePx: 0, linePx: 0, cut: cutDepth })[0]?.id ?? null;
}
