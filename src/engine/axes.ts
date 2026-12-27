// Растяжка по осям — поле приложения (решения 074, 083, 088, 112; модель, стенд и вопросы — research/021-axes).
//
// Лазер неподвижен: чертёж живёт в системе лазера, экран — тоже. Каждое число — расстояние от луча по одной оси,
// и каждая ось считается отдельно, линейно: Δ_a(узел) — насколько узел сдвинется по оси a. Число по ширине меняет
// только ширины; что нарисовано, как нарисовано, так и стоит, пока числа не заставят; лишние координаты не трогаются.
//
// Один закон (112): оболочку ставят заданные точки — числа (и луч: это число 0); всё, что лежит на поверхности и
// ничего не задаёт, её не держит и потом находит её. По оси a:
//  - грань ближе к поперечной оси (нормаль ближе к оси, чем к плоскости; как цвет вектора — по тому, к чему ближе) —
//    плита. Её поверхность — через её числа: между ними натянута через них, как парус (гладко по их охвату, числа
//    внутри — поправкой), за крайними — едет как край («за крайним замеренным — едет как оно»), наклон, которого числа не дают
//    (одно число, числа на одной прямой), — как нарисована. На стене — по вертикалям (116): число говорит о своей
//    вертикали, наклон по высоте — только у вертикали с двумя числами, между вертикалями — по прямой; незамеренное
//    стоит, как его ставит первое число вертикали: за крайним числом — по прямой до следующей точки стены (по высоте —
//    точки вертикали, вбок — следующая вертикаль), дальше — по первому числу (117, 119, 120). Её точки без
//    числа — углы, края примыкающего (балки),
//    точки на ней — поверхность не меняют и стоят на ней там, где они сейчас по двум другим осям: стену отвернули и
//    уточнили — край балки на ней. Плита без чисел — как нарисована: её двигает оболочка, точки на ней едут с ней;
//  - грань ближе к продольной — срезы: замеренная точка грани (угол, точка на ребре, точка на стене) держит всю
//    поперечину грани через себя — на стене по ширине вертикаль, по высоте горизонталь. Срез идёт дальше по граням с
//    общим ребром — через всю комнату. Её точки без чисел (и у их куска их нет) — розетка, контур, задние углы кубика —
//    едут за ней долями по углам полосы между соседними срезами (луч — тоже срез), нарисованное одним куском — прямо;
//  - оболочка — сетка пружин (лапласиан) без этих точек: ребро без протяжённости по a — жёсткое (связанное так едет
//    целиком; числа спорят — гнётся, вертикали стоят), ребро вдоль оси — пружина 1/(длина по a): между замеренными
//    местами — растяжка пропорционально, за крайним — едет как оно. Точка на линии — точка линии: делит её;
//  - луч — неподвижный разрез: ребро, пересекающее луч, закреплено в точке пересечения, по другую сторону ничего не
//    двигается. Точка, которую упор остановил на луче (067), помнит сторону;
//  - то, чему в оболочке не за что держаться (перед кубика, дно ниши), — вторым проходом за точками на поверхностях,
//    жёсткое — целиком; кусок без чисел и без связей стоит, как нарисован (отдельная колонна);
//  - ровный объект — одно тело: по каждой оси едет целиком (его повороты и приклейка — этап 7);
//  - вектор (088) — связь концов: по своей оси цель встаёт от источника как число, поперёк конец, который может
//    скользить, идёт за другим; ведущий ведомым не тянется (решается без него и стоит). Подробно — у solveAxes.
import { SAME_MM, faceFrame, inPolygon, sideOf, to2, type Axis, type Scene } from './scene.ts';
import { mvc, triangulate } from './surface.ts';
import type { V3 } from './vec.ts';

export interface AxesCfg { iters: number }
export const AXES: AxesCfg = { iters: 20 };

/** Чертёж для растяжки: узлы по номерам (положения — на начало пересчёта); грань — обход и её точки; свободные линии — не рёбра граней и не рёбра ровных объектов. */
function graphOf(sc: Scene) {
  const ids = [...sc.nodes.keys()], nodeVert = new Map(ids.map((id, i) => [id, i] as const));
  const verts = ids.map(id => ({ node: id, p0: [...sc.p(id)] as V3 }));
  const faces = [...sc.faces.values()].map(f => {
    const fr = faceFrame(f.loop.map(n => sc.p(n))), loop = f.loop.map(n => nodeVert.get(n)!);
    const inner = f.obj ? [] : f.inner.filter(n => nodeVert.has(n)).map(n => nodeVert.get(n)!);
    return { id: f.id, obj: f.obj, fr, loop, inner };
  });
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`), covered = new Set<string>();
  for (const f of sc.faces.values()) f.loop.forEach((n, k) => covered.add(key(n, f.loop[(k + 1) % f.loop.length]!)));
  const objLines = new Set([...sc.objs.values()].flatMap(o => o.lines));
  const freeLines = [...sc.lines.values()].filter(l => !covered.has(key(l.a, l.b)) && !objLines.has(l.id)).map(l => ({ a: nodeVert.get(l.a)!, b: nodeVert.get(l.b)! }));
  return { verts, nodeVert, faces, freeLines };
}

/** Заданные точки плиты (по двум другим осям): в одном месте (0), на одной прямой (1) или по плоскости (2) — тогда их
 *  охват и треугольники через них. Одно место — 0,01 мм, как везде. */
type Sail = { dim: 0 | 1 | 2; hull: number[]; tri: [number, number, number][] };
/** Центр и главные направления разброса точек: [ex, ey, Σ(разброс²)], первое — по наибольшему. */
function spread(P: [number, number][]): { m: [number, number]; dirs: [number, number, number][] } {
  const n = P.length, mx = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of P) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const tr = sxx + syy, df = Math.sqrt((sxx - syy) ** 2 + 4 * sxy * sxy);
  let ex = sxy, ey = (tr + df) / 2 - sxx; if (Math.hypot(ex, ey) < 1e-9) { ex = (tr + df) / 2 - syy; ey = sxy; } if (Math.hypot(ex, ey) < 1e-9) { ex = 1; ey = 0; }
  const e = Math.hypot(ex, ey); ex /= e; ey /= e;
  return { m: [mx, my], dirs: [[ex, ey, (tr + df) / 2], [-ey, ex, Math.max(0, (tr - df) / 2)]] };
}
function shapeOf(P: [number, number][]): Sail {
  const n = P.length, [l1, l2] = spread(P).dirs.map(d => Math.sqrt(d[2] / n));
  const dim = l1! <= SAME_MM ? 0 : l2! <= SAME_MM ? 1 : 2;
  if (dim < 2) return { dim, hull: [], tri: [] };
  const o = [...P.keys()].sort((i, j) => P[i]![0] - P[j]![0] || P[i]![1] - P[j]![1]);
  const cr = (a: number, b: number, c: number) => (P[b]![0] - P[a]![0]) * (P[c]![1] - P[a]![1]) - (P[b]![1] - P[a]![1]) * (P[c]![0] - P[a]![0]);
  const half = (ix: number[]) => { const h: number[] = []; for (const i of ix) { while (h.length > 1 && cr(h[h.length - 2]!, h[h.length - 1]!, i) <= 1e-9) h.pop(); h.push(i); } h.pop(); return h; };
  const hull = [...half(o), ...half([...o].reverse())], rest = [...P.keys()].filter(i => !hull.includes(i)), ids = [...hull, ...rest];
  return { dim, hull, tri: triangulate(hull.map(i => P[i]!), rest.map(i => P[i]!)).map(t => t.map(k => ids[k]!) as [number, number, number]) };
}
/** Доли заданных точек P в месте q (сумма — 1): между ними — натянута через них (по прямой, если они на прямой; одно
 *  место — целиком); за краем их охвата — как в ближайшем месте края («за крайним замеренным — едет как оно», 074).
 *  inside — место внутри охвата точек, разнесённых по плоскости: там поверхность задана ими целиком. */
function sailWeights(P: [number, number][], sh: Sail, q: [number, number]): { w: number[]; inside: boolean } {
  const n = P.length, out = new Array<number>(n).fill(sh.dim === 0 ? 1 / n : 0);
  if (sh.dim === 1) {
    const { m, dirs } = spread(P), [ex, ey] = dirs[0]!, t = P.map(p => (p[0] - m[0]) * ex + (p[1] - m[1]) * ey), tq = (q[0] - m[0]) * ex + (q[1] - m[1]) * ey;
    const o = [...P.keys()].sort((i, j) => t[i]! - t[j]!), lo = o[0]!, hi = o[o.length - 1]!;
    if (tq <= t[lo]!) out[lo] = 1; else if (tq >= t[hi]!) out[hi] = 1;
    else for (let k = 0; k + 1 < o.length; k++) { const i = o[k]!, j = o[k + 1]!; if (tq >= t[i]! && tq <= t[j]! && t[j]! - t[i]! > 1e-12) { const s = (tq - t[i]!) / (t[j]! - t[i]!); out[i] = 1 - s; out[j] = s; break; } }
  } else if (sh.dim === 2) {
    // за краем охвата — как в ближайшем месте края
    let best = Infinity, near: [number, number] = q, edge: [number, number, number] | undefined;
    sh.hull.forEach((i, k) => {
      const j = sh.hull[(k + 1) % sh.hull.length]!, A = P[i]!, B = P[j]!, ux = B[0] - A[0], uy = B[1] - A[1], L2 = ux * ux + uy * uy;
      const s = L2 > 1e-12 ? Math.max(0, Math.min(1, ((q[0] - A[0]) * ux + (q[1] - A[1]) * uy) / L2)) : 0, c: [number, number] = [A[0] + s * ux, A[1] + s * uy], dd = Math.hypot(c[0] - q[0], c[1] - q[1]);
      if (dd < best) { best = dd; near = c; edge = [i, j, s]; }
    });
    const cr = (k: number) => { const A = P[sh.hull[k]!]!, B = P[sh.hull[(k + 1) % sh.hull.length]!]!; return (B[0] - A[0]) * (q[1] - A[1]) - (B[1] - A[1]) * (q[0] - A[0]); };
    const inside = sh.hull.every((_, k) => cr(k) > -1e-6), x = inside ? q : near;
    // натянута через числа, как парус: по углам охвата — гладко (средние значения, mvc); на крае — по нему; числа внутри
    // и на краях — поправкой по треугольникам через все числа
    const mv = new Array<number>(n).fill(0);
    if (best < 1e-6 || !inside) { const [i, j, s] = edge!; mv[i] = 1 - s; mv[j]! += s; }
    else mvc(sh.hull.map(i => P[i]!), x).forEach((w, k) => { mv[sh.hull[k]!] = w; });
    const tri = (y: [number, number]): [number, number][] => {
      for (const [a, b, c] of sh.tri) {
        const A = P[a]!, B = P[b]!, C = P[c]!, ar = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(ar) < 1e-12) continue;
        const u = ((B[0] - y[0]) * (C[1] - y[1]) - (B[1] - y[1]) * (C[0] - y[0])) / ar, v = ((C[0] - y[0]) * (A[1] - y[1]) - (C[1] - y[1]) * (A[0] - y[0])) / ar;
        if (u >= -1e-9 && v >= -1e-9 && 1 - u - v >= -1e-9) return [[a, u], [b, v], [c, 1 - u - v]];
      }
      return [];
    };
    const hullW = (y: [number, number]) => { const r = new Array<number>(n).fill(0), on = sh.hull.findIndex((_, k) => { const A = P[sh.hull[k]!]!, B = P[sh.hull[(k + 1) % sh.hull.length]!]!, ux = B[0] - A[0], uy = B[1] - A[1], L2 = ux * ux + uy * uy, s = ((y[0] - A[0]) * ux + (y[1] - A[1]) * uy) / L2; return L2 > 1e-12 && s >= -1e-9 && s <= 1 + 1e-9 && Math.abs(ux * (y[1] - A[1]) - uy * (y[0] - A[0])) / Math.sqrt(L2) < 1e-6; });
      if (on >= 0) { const i = sh.hull[on]!, j = sh.hull[(on + 1) % sh.hull.length]!, A = P[i]!, B = P[j]!, L2 = (B[0] - A[0]) ** 2 + (B[1] - A[1]) ** 2, s = ((y[0] - A[0]) * (B[0] - A[0]) + (y[1] - A[1]) * (B[1] - A[1])) / L2; r[i] = 1 - s; r[j]! += s; }
      else mvc(sh.hull.map(i => P[i]!), y).forEach((w, k) => { r[sh.hull[k]!] = w; });
      return r;
    };
    for (let k = 0; k < n; k++) out[k] = mv[k]!;
    for (const [j, b] of tri(x)) { if (sh.hull.includes(j)) continue; const hj = hullW(P[j]!); out[j] += b; for (let k = 0; k < n; k++) out[k] -= b * hj[k]!; }
    return { w: out, inside };
  }
  return { w: out, inside: false };
}

/** Стена по вертикалям (116, 117, 119, 120): заданные точки P (по горизонтали стены и по высоте) собраны в вертикали cols
 *  (слева направо). Число говорит о своей вертикали: по высоте между её числами — по прямой; одно число — вертикаль как
 *  нарисована. Между вертикалями — по прямой. Незамеренное стоит, как его ставит первое число вертикали (first): за
 *  крайним числом — по прямой до следующей точки стены, дальше — по первому числу; по высоте следующая — точка этой
 *  вертикали (knots), вбок — следующая вертикаль стены (hknots). inside — место, где стена задана числами целиком: на
 *  вертикали или между двумя вертикалями, в пределах их чисел. */
function columnWeights(P: [number, number][], cols: number[][], first: number[], hknots: number[], knots: number[][], q: [number, number]): { w: number[]; inside: boolean } {
  const w = new Array<number>(P.length).fill(0), hs = cols.map(c => c.reduce((t, k) => t + P[k]![0], 0) / c.length), [h, z] = q;
  const prof = (c: number[], k: number): boolean => {                               // доли по высоте; ответ — между числами
    const o = [...c].sort((i, j) => P[i]![1] - P[j]![1]), lo = o[0]!, hi = o[o.length - 1]!, ci = cols.indexOf(c), f = first[ci]!;
    // выше и ниже чисел вертикаль — там, где её ставит первое число (119): от крайнего числа до следующей нарисованной
    // точки вертикали — по прямой, дальше — как первое число; нарисованных точек там нет — как крайнее число
    const beyond = (e: number, up: boolean) => {
      const zs = knots[ci]!.filter(x => (up ? x > P[e]![1] + SAME_MM : x < P[e]![1] - SAME_MM)), nk = zs.length ? (up ? Math.min(...zs) : Math.max(...zs)) : null;
      if (nk === null) { w[e]! += k; return Math.abs(z - P[e]![1]) <= SAME_MM; }
      const s = Math.max(0, Math.min(1, (z - P[e]![1]) / (nk - P[e]![1]))); w[e]! += k * (1 - s); w[f]! += k * s; return s === 0;
    };
    if (z <= P[lo]![1]) return beyond(lo, false);
    if (z >= P[hi]![1]) return beyond(hi, true);
    for (let m = 0; m + 1 < o.length; m++) { const i = o[m]!, j = o[m + 1]!, zi = P[i]![1], zj = P[j]![1];
      if (z >= zi && z <= zj && zj - zi > 1e-12) { const s = (z - zi) / (zj - zi); w[i]! += k * (1 - s); w[j]! += k * s; return true; } }
    w[lo]! += k; return false;
  };
  const on = hs.findIndex(x => Math.abs(h - x) <= SAME_MM);
  if (on >= 0) return { w, inside: prof(cols[on]!, 1) };
  const last = cols.length - 1;
  const out = (c: number, left: boolean) => {                                      // за крайней: до следующей вертикали стены
    const ks = hknots.filter(x => (left ? x < hs[c]! - SAME_MM : x > hs[c]! + SAME_MM)), e = ks.length ? (left ? Math.max(...ks) : Math.min(...ks)) : null;
    const t = e === null ? 0 : Math.max(0, Math.min(1, (h - hs[c]!) / (e - hs[c]!)));
    prof(cols[c]!, 1 - t); w[first[c]!]! += t; return { w, inside: false };
  };
  if (h < hs[0]!) return out(0, true);
  if (h > hs[last]!) return out(last, false);
  const m = hs.findIndex((x, k) => k < last && h > x && h < hs[k + 1]!), t = (h - hs[m]!) / (hs[m + 1]! - hs[m]!);
  const a = prof(cols[m]!, 1 - t), b = prof(cols[m + 1]!, t);
  return { w, inside: a && b };
}
/** Вертикали из точек P: одна горизонталь (в пределах 0,01 мм) — одна вертикаль; слева направо. */
function columnsOf(P: [number, number][]): number[][] {
  const o = [...P.keys()].sort((i, j) => P[i]![0] - P[j]![0]), cols: number[][] = [];
  for (const k of o) { const c = cols[cols.length - 1]; if (c && Math.abs(P[k]![0] - P[c[0]!]![0]) <= SAME_MM) c.push(k); else cols.push([k]); }
  return cols;
}

/** Ключ ребра между точками i и j (в любом порядке). */
const ek = (i: number, j: number) => (i < j ? `${i}|${j}` : `${j}|${i}`);
/** Контур плиты — рёбра её граней, у которых нет соседа в плите, одним обходом; не обходится одним — обходы граней. */
function outlineOf(loops: number[][]): number[][] {
  const cnt = new Map<string, [number, number, number]>();
  for (const lp of loops) lp.forEach((i, m) => { const j = lp[(m + 1) % lp.length]!, k = ek(i, j); const c = cnt.get(k); cnt.set(k, c ? [c[0], c[1], c[2] + 1] : [i, j, 1]); });
  const nb = new Map<number, number[]>(); for (const [i, j, c] of cnt.values()) if (c === 1) { nb.set(i, [...(nb.get(i) ?? []), j]); nb.set(j, [...(nb.get(j) ?? []), i]); }
  if (![...nb.values()].every(v => v.length === 2) || !nb.size) return loops;
  const start = nb.keys().next().value!, lp = [start]; let prev = start, at0 = nb.get(start)![0]!;
  while (at0 !== start && lp.length <= nb.size) { lp.push(at0); const nx = nb.get(at0)!.find(x => x !== prev)!; prev = at0; at0 = nx; }
  return lp.length === nb.size ? [lp] : loops;
}
/** Прогиб плиты к её числам внутри (114; числа на контуре — не прогиб, они ставят плиту): треугольники через углы
 *  контура и эти числа (точки на прямом ребре контура — не углы: треугольники идут мимо них); rim — точки контура: на
 *  нём прогиба нет. q — место точки на плите. */
type Dent = { tris: [number, number, number][]; rim: Set<number> };
function dentMesh(loops: number[][], dents: number[], q: (i: number) => [number, number]): Dent {
  const rim = new Set<number>();
  const tris = !dents.length ? [] : outlineOf(loops).flatMap(full => {
    for (const i of full) rim.add(i);
    const keep = [...full];
    for (let ch = true; ch && keep.length > 3;) { ch = false;
      for (let m = 0; m < keep.length && keep.length > 3; m++) {
        const i = keep[m]!, A = q(keep[(m + keep.length - 1) % keep.length]!), B = q(keep[(m + 1) % keep.length]!), P = q(i), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
        if (L < 1e-9 || Math.abs((B[0] - A[0]) * (P[1] - A[1]) - (B[1] - A[1]) * (P[0] - A[0])) / L > SAME_MM) continue;
        keep.splice(m, 1); ch = true; m--;
      }
    }
    const poly = keep.map(q), inner = dents.filter(k => inPolygon(q(k), poly)), ids = [...keep, ...inner];
    return dents.some(k => ids.includes(k)) ? triangulate(poly, inner.map(q)).map(t => t.map(x => ids[x]!) as [number, number, number]) : [];
  });
  return { tris, rim };
}
/** Прогиб в точке i по прогибам чисел val: у числа — его; на контуре — ноль; внутри — по треугольнику (места — pos). */
function dentValue(m: Dent, val: Map<number, number>, pos: (i: number) => [number, number]): (i: number) => number {
  return (i: number) => {
    if (val.has(i) || !m.tris.length || m.rim.has(i)) return val.get(i) ?? 0;
    const q = pos(i);
    for (const [x, y, z] of m.tris) {
      const A = pos(x), B = pos(y), C = pos(z), ar = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(ar) < 1e-12) continue;
      const u = ((B[0] - q[0]) * (C[1] - q[1]) - (B[1] - q[1]) * (C[0] - q[0])) / ar, v = ((C[0] - q[0]) * (A[1] - q[1]) - (C[1] - q[1]) * (A[0] - q[0])) / ar;
      if (u >= -1e-9 && v >= -1e-9 && 1 - u - v >= -1e-9) return u * (val.get(x) ?? 0) + v * (val.get(y) ?? 0) + (1 - u - v) * (val.get(z) ?? 0);
    }
    return 0;
  };
}

/** Вектор для растяжки: от узла к узлу, ось, длина. */
export interface AxesVector { id: string; from: string; to: string; axis: Axis; length: number }

/** Связь конца вектора по одной оси (088): ведомый = ведущий + c. pull — встаёт как число и тянет своё (цель по оси
 *  вектора; конец без числа, уступивший недолёту); иначе скользит по своей стене или линии, не держа их; ведущий
 *  ведомым не тянется. */
type Link = { lead: number; c: number; pull: boolean };

/**
 * Решение по осям: новые положения узлов (сцена не меняется). setters — какие координаты задают (по умолчанию все; у
 * одной оси точки — первая); vectors — задающие векторы (088). Вектор по своей оси ставит цель от источника — циркулем:
 * по длине и двум другим осям, с той стороны, где цель нарисована; цель встаёт как число, источник ею не тянется. По
 * двум другим осям держит нарисованное направление там, где конец может скользить (по стене вдоль, по линии вдоль, точка
 * без опор): цель идёт за источником, а если она стоит (угол, ребро поперёк, число) — источник за ней; стоят оба —
 * бьёт как есть, чуть косо. Не дотягивается — уступает пустая координата (без числа), хоть до слипания; мешают только
 * числа — вектор не дотянулся (bad). Оси решаются по кругу, пока не сойдутся. stops — узлы, остановленные на луче (067).
 */
export function solveAxes(sc: Scene, cfg: AxesCfg = AXES, setters?: Set<string>, vectors: AxesVector[] = [], held: Set<string> = new Set()): { p: Map<string, V3>; report: { stops: { node: string; beam: Axis }[]; bad: string[] } } {
  const g = graphOf(sc), N = g.verts.length, p0 = (i: number) => g.verts[i]!.p0, side = (i: number, a: Axis) => sideOf(sc.nodes.get(g.verts[i]!.node)!, a);
  const coords = [0, 1, 2].map(() => new Map<number, number>()), hold = new Set([...held].map(n => g.nodeVert.get(n)).filter((i): i is number => i !== undefined));
  for (const m of sc.meas) if (m.kind === 'coord' && (setters ? setters.has(m.id) : true)) { const i = g.nodeVert.get(m.node); if (i !== undefined && (setters || !coords[m.axis]!.has(i))) coords[m.axis]!.set(i, m.value); }
  // порядок ввода: какое число по оси пришло к узлу первым (на контуре чисел нет — первое ставит плиту целиком, 114)
  const rank = [0, 1, 2].map(() => new Map<number, number>());
  const colPt = new Set([...sc.cols.values()].flatMap(c => c.pts).map(id => g.nodeVert.get(id)).filter((i): i is number => i !== undefined));   // точки вертикалей образмерки
  // порядок ввода (114, 118): число — когда поставлено (номер в его имени), длина вектора — когда введена (since)
  const when = (m: (typeof sc.meas)[number]) => (m.kind === 'vector' ? (m.length === null ? Infinity : m.since ?? (Number(m.id.slice(1)) || 0)) : Number(m.id.slice(1)) || 0);
  for (const m of sc.meas) { const i = g.nodeVert.get(m.kind === 'coord' ? m.node : m.to), t = when(m); if (i !== undefined) for (const b of m.kind === 'coord' ? [m.axis] : [0, 1, 2] as Axis[]) if (t < (rank[b]!.get(i) ?? Infinity)) rank[b]!.set(i, t); }
  const on = new Map<number, { from: number; to: number }>();
  for (const r of sc.rels) if (r.kind === 'on') { const a = g.nodeVert.get(r.a), f = g.nodeVert.get(r.from), t = g.nodeVert.get(r.to); if (a !== undefined && f !== undefined && t !== undefined) on.set(a, { from: f, to: t }); }
  // предмет — кусок (рёбра граней, линии, точки на линиях), касающийся грани другого куска своими точками
  const tp = [...Array(N).keys()], tf = (x: number): number => (tp[x] === x ? x : (tp[x] = tf(tp[x]!)));
  for (const f of g.faces) for (let k = 0; k < f.loop.length; k++) tp[tf(f.loop[k]!)] = tf(f.loop[(k + 1) % f.loop.length]!);
  for (const l of g.freeLines) tp[tf(l.a)] = tf(l.b);
  for (const [x, o] of on) { tp[tf(x)] = tf(o.from); tp[tf(x)] = tf(o.to); }
  const things = new Set<number>();
  for (const f of g.faces) for (const i of f.inner) if (tf(i) !== tf(f.loop[0]!) && [...Array(N).keys()].some(j => j !== i && tf(j) === tf(i))) things.add(tf(i));
  const thing = (i: number) => things.has(tf(i));

  /** Одна ось с закреплёнными узлами pin (узел → координата) и скользящими концами векторов (ведомый → ведущий + c):
   *  сдвиги узлов и кто упёрся в луч. P — где узлы сейчас по другим осям (оси считаются по кругу). */
  const solveAxis = (a: Axis, pin: Map<number, number>, links: Map<number, Link> = new Map()): { d: number[]; stops: number[] } => {
    if (!pin.size && !links.size) return { d: new Array<number>(N).fill(0), stops: [] };          // по оси без чисел ничего не едет
    const slide = new Set(links.keys());
    // точки срезов на рёбрах граней — номера N… (срезы — в заголовке файла)
    const Q: { p: V3; i: number; j: number }[] = [];
    const at = (i: number): V3 => (i < N ? p0(i) : Q[i - N]!.p);
    const pinned = (i: number) => (i < N ? pin.get(i) : undefined);
    const E: { i: number; j: number; w: number; rigid: boolean; vert: boolean }[] = []; const seen = new Set<string>();
    const mk = (i: number, j: number) => {
      const pi = at(i), pj = at(j), u = [0, 1, 2].map(q => pj[q]! - pi[q]!), L = Math.hypot(u[0]!, u[1]!, u[2]!); if (L < 1e-9) return undefined;
      const vert = a < 2 && Math.hypot(u[0]!, u[1]!) < SAME_MM;
      return Math.abs(u[a]!) < SAME_MM ? { i, j, w: 1 / L, rigid: true, vert } : { i, j, w: 1 / Math.abs(u[a]!), rigid: false, vert: false };
    };
    const edge = (i: number, j: number): void => {
      const k = i < j ? `${i}|${j}` : `${j}|${i}`; if (i === j || seen.has(k)) return; seen.add(k);
      const e = mk(i, j); if (e) E.push(e);
    };
    // грань ближе к поперечной этой оси (нормаль ближе к оси, чем к плоскости) — плита; ближе к продольной — тянется
    // срезами (как цвет вектора — по тому, к чему ближе)
    const perp = new Set<string>(), along: typeof g.faces = [];
    for (const f of g.faces) { if (f.obj) continue; if (Math.abs(f.fr.n[a]!) >= Math.SQRT1_2) perp.add(f.id); else along.push(f); }
    // плита: соседние грани одной плоскости (общее ребро) — одна плита; её узлы — обходы и точки на ней
    const pfs = g.faces.filter(f => perp.has(f.id)), pu = pfs.map((_, k) => k), pr = (x: number): number => (pu[x] === x ? x : (pu[x] = pr(pu[x]!)));
    for (let x = 0; x < pfs.length; x++) for (let y = x + 1; y < pfs.length; y++) {
      const A = pfs[x]!, B = pfs[y]!; if (A.loop.filter(i => B.loop.includes(i)).length < 2) continue;
      if (B.loop.every(i => Math.abs([0, 1, 2].reduce((t, q) => t + (p0(i)[q]! - A.fr.o[q]!) * A.fr.n[q]!, 0)) <= SAME_MM)) pu[pr(x)] = pr(y);
    }
    const plates = new Map<number, { fr: typeof g.faces[number]['fr']; loops: number[][]; ring: number[]; inner: number[] }>();
    pfs.forEach((f, x) => {
      const r = pr(x); if (!plates.has(r)) plates.set(r, { fr: f.fr, loops: [], ring: [], inner: [] }); const P = plates.get(r)!;
      P.loops.push(f.loop); for (const i of f.loop) if (!P.ring.includes(i)) P.ring.push(i);
      for (const i of f.inner) if (!P.inner.includes(i)) P.inner.push(i);
    });
    for (const P of plates.values()) P.inner = P.inner.filter(i => !P.ring.includes(i));
    const x0 = (i: number) => p0(i)[a]!;
    // уровни срезов: у грани — её замеренные точки (углы, точки на рёбрах, свои точки внутри) и луч; дальше — по общим рёбрам
    const levels: number[] = [], lvOf = (x: number) => { let k = levels.findIndex(v => Math.abs(v - x) <= SAME_MM); if (k < 0) { levels.push(x); k = levels.length - 1; } return k; };
    const mine = (f: typeof g.faces[number]) => [...f.loop, ...f.inner.filter(i => !(thing(i) && tf(i) !== tf(f.loop[0]!)))];
    const lv = new Map(along.map(f => [f.id, new Set<number>()] as const)), byEdge = new Map<string, typeof along>();
    for (const f of along) {
      f.loop.forEach((i, k) => { const key = ek(i, f.loop[(k + 1) % f.loop.length]!); if (!byEdge.has(key)) byEdge.set(key, []); byEdge.get(key)!.push(f); });
      for (const i of mine(f)) if (pin.has(i) && !hold.has(i)) lv.get(f.id)!.add(lvOf(x0(i)));   // стоящее рукой не режет — режут числа
      const xs = f.loop.map(x0); if (Math.min(...xs) < -SAME_MM && Math.max(...xs) > SAME_MM) lv.get(f.id)!.add(lvOf(0));
    }
    const inside = (k: number, i: number, j: number) => levels[k]! > Math.min(x0(i), x0(j)) + SAME_MM && levels[k]! < Math.max(x0(i), x0(j)) - SAME_MM;
    for (let todo = [...along]; todo.length;) {
      const f = todo.pop()!;
      f.loop.forEach((i, k) => { const j = f.loop[(k + 1) % f.loop.length]!;
        for (const L of lv.get(f.id)!) if (inside(L, i, j)) for (const h of byEdge.get(ek(i, j))!) if (!lv.get(h.id)!.has(L)) { lv.get(h.id)!.add(L); todo.push(h); } });
    }
    const cuts = new Map<string, number[]>();
    for (const f of along) f.loop.forEach((i, k) => {
      const j = f.loop[(k + 1) % f.loop.length]!, key = ek(i, j); if (!cuts.has(key)) cuts.set(key, []);
      for (const L of lv.get(f.id)!) if (inside(L, i, j) && !cuts.get(key)!.some(v => Math.abs(Q[v - N]!.p[a]! - levels[L]!) <= 1e-9)) {
        const t = (levels[L]! - x0(i)) / (x0(j) - x0(i)); Q.push({ p: [0, 1, 2].map(q => p0(i)[q]! + t * (p0(j)[q]! - p0(i)[q]!)) as V3, i, j }); cuts.get(key)!.push(N + Q.length - 1);
      }
    });
    const NN = N + Q.length;
    const split = new Map<string, number[]>();
    for (const [x, o] of on) { if (slide.has(x)) continue; const k = `${o.from}|${o.to}`; if (!split.has(k)) split.set(k, []); split.get(k)!.push(x); }
    /** Ребро с точками на нём (точки на линии, срезы) — цепочкой. */
    const onEdge = (i: number, j: number) => {
      const pts = [...(split.get(`${i}|${j}`) ?? []), ...(split.get(`${j}|${i}`) ?? []), ...(cuts.get(ek(i, j)) ?? [])];
      const u = [0, 1, 2].map(q => p0(j)[q]! - p0(i)[q]!), t = (x: number) => [0, 1, 2].reduce((s, q) => s + (at(x)[q]! - p0(i)[q]!) * u[q]!, 0);
      return [i, ...pts.sort((x, y) => t(x) - t(y)), j];
    };
    const chain = (i: number, j: number) => { const seq = onEdge(i, j); for (let k = 0; k + 1 < seq.length; k++) edge(seq[k]!, seq[k + 1]!); };
    for (const l of sc.lines.values()) { const i = g.nodeVert.get(l.a), j = g.nodeVert.get(l.b); if (i !== undefined && j !== undefined) chain(i, j); }
    // ровный объект — одно тело: по каждой оси едет целиком (поворот и приклейка — этап 7)
    for (const o of sc.objs.values()) { const ix = o.nodes.map(n => g.nodeVert.get(n)).filter((i): i is number => i !== undefined); for (let k = 1; k < ix.length; k++) E.push({ i: ix[0]!, j: ix[k]!, w: 1, rigid: true, vert: false }); }
    for (const f of g.faces) if (!f.obj) for (let k = 0; k < f.loop.length; k++) chain(f.loop[k]!, f.loop[(k + 1) % f.loop.length]!);
    // грань вдоль оси: обход со срезами; на уровне среза её точки связаны поперёк оси (внутри грани)
    const rings = new Map<string, number[]>();
    for (const f of along) {
      const ring = f.loop.flatMap((i, k) => onEdge(i, f.loop[(k + 1) % f.loop.length]!).slice(0, -1)); rings.set(f.id, ring);
      const P2 = (i: number) => to2(f.fr, at(i)), poly = ring.map(P2), ua = [f.fr.t1[a]!, f.fr.t2[a]!];
      const pts = [...new Set([...ring, ...mine(f).filter(i => pin.has(i))])], across = (i: number) => { const q = P2(i); return ua[0]! * q[1] - ua[1]! * q[0]; };
      for (const L of lv.get(f.id)!) {
        const row = pts.filter(i => Math.abs(at(i)[a]! - levels[L]!) <= SAME_MM).sort((i, j) => across(i) - across(j));
        for (let k = 0; k + 1 < row.length; k++) { const p = P2(row[k]!), q = P2(row[k + 1]!); if (inPolygon([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], poly)) edge(row[k]!, row[k + 1]!); }
      }
    }
    // точки на грани вдоль оси, у куска которых по этой оси нет своих чисел (розетка, контур, задние углы кубика), едут
    // за гранью — доли по углам её полосы между соседними срезами (луч — тоже срез); замеренная стоит по числу и тянет грань
    const ownPiece = new Set<number>(); for (const i of pin.keys()) ownPiece.add(tf(i));
    const fol = new Map<number, [number, number][]>();
    for (const f of along) {
      const ring = rings.get(f.id)!, rx = ring.map(i => at(i)[a]!), L = [...lv.get(f.id)!].map(k => levels[k]!), mine3: number[] = [];
      for (const i of f.inner) {
        if (pinned(i) !== undefined || slide.has(i) || Math.abs(x0(i)) < SAME_MM) continue;
        if (ownPiece.has(tf(i))) continue;                                 // кусок со своим числом по этой оси едет по нему
        const x = x0(i), lo = Math.max(Math.min(...rx), ...L.filter(v => v <= x + SAME_MM)), hi = Math.min(Math.max(...rx), ...L.filter(v => v > x + SAME_MM));
        let who = ring.filter((_, k) => rx[k]! >= lo - SAME_MM && rx[k]! <= hi + SAME_MM); if (who.length < 3) who = ring;
        const w = mvc(who.map(v => to2(f.fr, at(v))), to2(f.fr, p0(i)));          // доли углов полосы по месту точки
        fol.set(i, who.map((v, k) => [v, w[k]!] as [number, number])); mine3.push(i);
      }
      // вдоль оси (089) нарисованное одним куском (контур, кубик) едет прямо: его точки берут прямую по своим долям — сдвиг
      // и растяжение по этой оси, вертикали и горизонтали держатся, в трапецию оно не косится; одиночная точка — по своим
      const byPiece = new Map<number, number[]>(); for (const i of mine3) { const r = tf(i); if (!byPiece.has(r)) byPiece.set(r, []); byPiece.get(r)!.push(i); }
      for (const ps of byPiece.values()) {
        if (ps.length < 2) continue;
        const xs = ps.map(x0), m = xs.reduce((t, v) => t + v, 0) / xs.length, sxx = xs.reduce((t, v) => t + (v - m) ** 2, 0);
        const own = new Map(ps.map(i => [i, fol.get(i)!] as const));
        for (const [k, i] of ps.entries()) {
          const acc = new Map<number, number>();
          ps.forEach((j, l) => { const c = 1 / ps.length + (sxx > 1e-9 ? ((xs[k]! - m) * (xs[l]! - m)) / sxx : 0); for (const [v, w] of own.get(j)!) acc.set(v, (acc.get(v) ?? 0) + c * w); });
          fol.set(i, [...acc]);
        }
      }
    }
    // скользящий конец вектора стену не держит: его рёбра — не пружины
    const gone = new Map<number, number[]>();
    for (let k = E.length - 1; k >= 0; k--) {
      const e = E[k]!; if (!slide.has(e.i) && !slide.has(e.j)) continue;
      E.splice(k, 1); for (const [x, y] of [[e.i, e.j], [e.j, e.i]] as const) if (slide.has(x) && !slide.has(y)) { if (!gone.has(x)) gone.set(x, []); gone.get(x)!.push(y); }
    }
    /** Соседи точки по её линии (точка на линии ничего не держит — линия под ней не рвётся). */
    const lineNb = (i: number, nb: number[]): [number, number] | undefined => {
      const o = on.get(i); if (!o) return undefined;
      const u = [0, 1, 2].map(q => p0(o.to)[q]! - p0(o.from)[q]!), lu = Math.hypot(u[0]!, u[1]!, u[2]!), t = (x: number) => [0, 1, 2].reduce((z, q) => z + (at(x)[q]! - at(i)[q]!) * u[q]! / lu, 0);
      const off = (x: number) => Math.sqrt(Math.max(0, [0, 1, 2].reduce((z, q) => z + (at(x)[q]! - at(i)[q]!) ** 2, 0) - t(x) ** 2));
      const ln = nb.filter(x => off(x) < 1), lo = ln.filter(x => t(x) < 0).sort((x, y) => t(y) - t(x))[0], hi = ln.filter(x => t(x) > 0).sort((x, y) => t(x) - t(y))[0];
      return lo !== undefined && hi !== undefined ? [lo, hi] : undefined;
    };
    for (const [i, nb] of gone) { const b = lineNb(i, nb); if (b) { seen.delete(ek(b[0], b[1])); edge(b[0], b[1]); } }
    const [ob, oc] = ([0, 1, 2] as Axis[]).filter(b => b !== a) as [Axis, Axis], two = (q: V3): [number, number] => [q[ob]!, q[oc]!];
    const cur = (i: number): V3 => [0, 1, 2].map(b => (b === a ? p0(i)[b]! : P[i]![b]!)) as V3;
    // точка, которую числа увели бы за луч, останавливается на нём (067): держится там, как числом
    const stops = new Set<number>(), d = new Array<number>(NN).fill(0);
    for (let pass = 0; pass < 8; pass++) {
    const fixedOf = (i: number): number | undefined => { const v = pinned(i); if (v !== undefined) return v - at(i)[a]!; if (stops.has(i)) return -at(i)[a]!; return Math.abs(at(i)[a]!) < SAME_MM && (i >= N || side(i, a) === 0) ? 0 : undefined; };   // на луче — на нём; помнит сторону — её держит упор
    // плита (114) — поверхность через числа на её контуре (углы и точки рёбер; и луч, и упор — как число): между ними
    // натянута через них, за крайними — едет как край, наклон, которого числа не дают, — как нарисована. Числа внутри
    // плиты контур не держат: каждое держит свою точку, плита прогибается к нему, к контуру прогиб сходит на нет. На
    // контуре чисел нет — первое число ставит плиту целиком. Точки плиты без числа поверхность не меняют и стоят на ней
    // там, где они сейчас по двум другим осям. Плита без чисел — как нарисована: её двигает оболочка
    const dep = new Map<number, { off: number; w: [number, number][] }[]>(), rankOf = (i: number) => rank[a]!.get(i) ?? Infinity;
    for (const Pl of plates.values()) {
      const fr = Pl.fr, D = (q: [number, number]) => fr.o[a]! - (fr.n[ob]! * (q[0] - fr.o[ob]!) + fr.n[oc]! * (q[1] - fr.o[oc]!)) / fr.n[a]!;   // как нарисована
      const ray: { q0: [number, number]; qn: [number, number] }[] = [];                  // луч режет плиту — линия на нём стоит
      for (const lp of Pl.loops) lp.forEach((i, m) => { const j = lp[(m + 1) % lp.length]!, xi = x0(i), xj = x0(j);
        if ((xi < -SAME_MM && xj > SAME_MM) || (xi > SAME_MM && xj < -SAME_MM)) { const t = xi / (xi - xj), mid = (p: (k: number) => V3) => two([0, 1, 2].map(q => p(i)[q]! + t * (p(j)[q]! - p(i)[q]!)) as V3); ray.push({ q0: mid(p0), qn: mid(cur) }); } });
      const ns = [...Pl.ring, ...Pl.inner].filter(i => !slide.has(i)), nums = ns.filter(i => fixedOf(i) !== undefined), has = nums.length > 0 || ray.length > 0;
      const corners = nums.filter(i => Pl.ring.includes(i));
      const base = !has ? Pl.ring.filter(i => !slide.has(i)) : corners.length || ray.length ? corners : [nums.reduce((x, y) => (rankOf(y) < rankOf(x) ? y : x))];
      const dents = has ? nums.filter(i => !base.includes(i)) : [], deps = has ? ns.filter(i => fixedOf(i) === undefined) : Pl.inner.filter(i => !slide.has(i) && fixedOf(i) === undefined);
      if (!deps.length) continue;
      const P0 = [...base.map(i => two(p0(i))), ...ray.map(r => r.q0)], Pn = [...base.map(i => two(cur(i))), ...ray.map(r => r.qn)], v0 = [...base.map(x0), ...ray.map(() => 0)];
      // поверхность: S = как нарисована (D) + отклонения заданных точек от неё, по их долям; vn — значения сейчас
      // на стене — по вертикалям (116: число говорит о своей вертикали); пол и потолок — парусом через числа
      const sh = shapeOf(P0), vn = [...base.map(k => x0(k) + (fixedOf(k) ?? 0)), ...ray.map(() => 0)], cols = has && a !== 2 && P0.length ? columnsOf(P0) : null;
      const rk = (k: number) => (k < base.length ? rankOf(base[k]!) : Infinity), first = (cols ?? []).map(c => c.reduce((x, y) => (rk(y) < rk(x) ? y : x)));
      // точки стены, до которых числа держат: контур стены и точки вертикалей образмерки; нарисованное на стене (край
      // балки, кубик) стену не меняет — его здесь нет (112). По высоте — точки своей вертикали, вбок — все вертикали
      const own = [...Pl.ring, ...Pl.inner.filter(i => colPt.has(i))].map(i => two(p0(i))), hknots = own.map(q => q[0]);
      const knots = (cols ?? []).map(c => { const hc = c.reduce((t, k) => t + P0[k]![0], 0) / c.length; return own.filter(q => Math.abs(q[0] - hc) <= SAME_MM).map(q => q[1]); });
      const S = (Pt: [number, number][], v: number[], q: [number, number]) => { const f = cols ? columnWeights(Pt, cols, first, hknots, knots, q) : sailWeights(Pt, sh, q); return { ...f, s: D(q) + f.w.reduce((t, m, k) => t + m * (v[k]! - D(Pt[k]!)), 0) }; };
      // прогиб к числам внутри (dentMesh): сколько число уводит свою точку от паруса — у числа; к контуру сходит на нет
      const mesh = dentMesh(Pl.loops, dents, i => two(p0(i)));
      const dentAt = (now: boolean) => {
        const pos = (i: number) => two(now ? cur(i) : p0(i));
        return dentValue(mesh, new Map(dents.map(k => [k, (now ? x0(k) + fixedOf(k)! : x0(k)) - S(now ? Pn : P0, now ? vn : v0, pos(k)).s])), pos);
      };
      const dn = dentAt(true), d0 = dentAt(false);
      for (const i of deps) {
        const now = S(Pn, vn, two(cur(i)));
        // внутри замеренного — встаёт на поверхность; за ним (и где числа наклона не дают) едет с ней, как нарисована
        const t = has ? { off: now.inside ? now.s + dn(i) - x0(i) : now.s + dn(i) - S(P0, v0, two(p0(i))).s - d0(i), w: [] as [number, number][] }
          : { off: now.s - S(P0, v0, two(p0(i))).s, w: base.map((k, m) => [k, now.w[m]!] as [number, number]) };   // и сдвиги её углов
        if (!dep.has(i)) dep.set(i, []); dep.get(i)!.push(t);
      }
    }
    for (const i of fol.keys()) if (!dep.has(i)) dep.set(i, [{ off: 0, w: fol.get(i)! }]);
    // точка на поверхности ничего не держит: её рёбра — не пружины, пока решается оболочка (линия под ней не рвётся)
    const free = (e: typeof E[number]) => !dep.has(e.i) && !dep.has(e.j), E0 = E.filter(free);
    for (const i of dep.keys()) {
      const b = lineNb(i, E.filter(e => e.i === i || e.j === i).map(e => (e.i === i ? e.j : e.i)));
      if (b && !dep.has(b[0]) && !dep.has(b[1]) && !seen.has(ek(b[0], b[1]))) { const e = mk(b[0], b[1]); if (e) E0.push(e); }
    }
    d.fill(0);
    /** Решение по рёбрам es: fix — что стоит (число, луч, точка на поверхности, поставленное раньше); скользящий конец
     *  вектора — за своим ведущим; остальное — пружины; кусок, которому не за что держаться, стоит. Возвращает, что
     *  поставлено (было за что держаться). */
    const run = (es: typeof E, fix: (i: number) => number | undefined): Set<number> => {
      const groups = (use: (e: typeof E[number]) => boolean) => {
        const pr = [...Array(NN).keys()], f = (x: number): number => (pr[x] === x ? x : (pr[x] = f(pr[x]!)));
        for (const e of es) if (use(e)) pr[f(e.i)] = f(e.j);
        const vals = new Map<number, Set<number>>();
        for (let i = 0; i < NN; i++) { const v = fix(i); if (v === undefined) continue; const r = f(i); if (!vals.has(r)) vals.set(r, new Set()); vals.get(r)!.add(Math.round(v * 1e9) / 1e9); }
        return { f, calm: (i: number) => (vals.get(f(i))?.size ?? 0) <= 1 };
      };
      // жёсткий кусок (рёбра поперёк оси), у которого числа не тянут в разные стороны, — одно неизвестное; иначе он гнётся
      // между ними, но его вертикали (по b и g) — одно неизвестное: стена стоит прямо
      const rig = groups(e => e.rigid), ver = groups(e => e.rigid && e.vert);
      const varOf = new Array<number>(NN); let nv = 0; const key = new Map<string, number>();
      for (let i = 0; i < NN; i++) { const k = rig.calm(i) ? `r${rig.f(i)}` : ver.calm(i) ? `v${ver.f(i)}` : `n${i}`; if (!key.has(k)) key.set(k, nv++); varOf[i] = key.get(k)!; }
      const nodesOf = new Map<number, number[]>(); for (let i = 0; i < NN; i++) { const u = varOf[i]!; if (!nodesOf.has(u)) nodesOf.set(u, []); nodesOf.get(u)!.push(i); }
      // пружины между неизвестными; пересекающие луч — к нулю в точке пересечения
      const act: ({ u: number; v: number; w: number } | { u: number; w: number; zero: true })[] = [];
      for (const e of es) {
        const u = varOf[e.i]!, v = varOf[e.j]!; if (u === v) continue;
        const ai = at(e.i)[a]!, aj = at(e.j)[a]!;
        if (ai * aj < 0 && Math.abs(ai) >= SAME_MM && Math.abs(aj) >= SAME_MM) { const t = ai / (ai - aj); act.push({ u, w: e.w / t, zero: true }, { u: v, w: e.w / (1 - t), zero: true }); }
        else act.push({ u, v, w: e.w });
      }
      const vpar = [...Array(nv).keys()], vf = (x: number): number => (vpar[x] === x ? x : (vpar[x] = vf(vpar[x]!)));
      for (const sp of act) if (!('zero' in sp)) vpar[vf(sp.u)] = vf(sp.v);
      const parts = new Map<number, number[]>(); for (let u = 0; u < nv; u++) { const r = vf(u); if (!parts.has(r)) parts.set(r, []); parts.get(r)!.push(u); }
      const zero = new Set(act.filter(sp => 'zero' in sp).map(sp => vf(sp.u))), X = new Array(nv).fill(0), done = new Set<number>();
      const held = (u: number) => nodesOf.get(u)!.some(i => fix(i) !== undefined || slide.has(i));
      for (const [r, vs] of parts) if (zero.has(r) || vs.some(held)) for (const u of vs) for (const i of nodesOf.get(u)!) done.add(i);
      for (let it = 0; it < cfg.iters; it++) {
        let change = 0;
        for (const [r, vs] of parts) {
          const fx = new Map<number, number>();
          for (const u of vs) {
            const ns = nodesOf.get(u)!, own = ns.map(fix).find(v => v !== undefined), sl = ns.find(i => slide.has(i));
            if (own !== undefined) fx.set(u, own);
            else if (sl !== undefined) { const l = links.get(sl)!; fx.set(u, X[varOf[l.lead]!] + l.c - (at(sl)[a]! - at(l.lead)[a]!)); }
          }
          const fr = vs.filter(u => !fx.has(u)), col = new Map(fr.map((u, k) => [u, k])), n = fr.length;
          for (const [u, v] of fx) X[u] = v;
          if (!n) continue;
          if (!fx.size && !zero.has(r)) { for (const u of fr) X[u] = 0; continue; }          // кусок без чисел — стоит
          const inPart = new Set(vs), M = new Array(n * n).fill(0), b = new Array(n).fill(0);
          for (const sp of act) {
            if (!inPart.has(sp.u)) continue;
            const cu = col.get(sp.u);
            if ('zero' in sp) { if (cu !== undefined) M[cu * n + cu] += sp.w; continue; }
            const cv = col.get(sp.v);
            if (cu !== undefined) M[cu * n + cu] += sp.w; if (cv !== undefined) M[cv * n + cv] += sp.w;
            if (cu !== undefined && cv !== undefined) { M[cu * n + cv] -= sp.w; M[cv * n + cu] -= sp.w; }
            else if (cu !== undefined) b[cu] += sp.w * fx.get(sp.v)!; else if (cv !== undefined) b[cv] += sp.w * fx.get(sp.u)!;
          }
          const x = dense(M, b, n); fr.forEach((u, k) => { X[u] = x[k]!; });
        }
        for (let i = 0; i < NN; i++) { const v = Math.abs(X[varOf[i]!]) < 1e-9 ? 0 : X[varOf[i]!]; change = Math.max(change, Math.abs(v - d[i]!)); d[i] = v; }
        if (change < 1e-9) break;
      }
      return done;
    };
    // два прохода: оболочка (точки на поверхностях её не держат), потом то, чему в ней не за что держаться (перед кубика,
    // дно ниши), — за точками на поверхностях, жёсткое — целиком, с оболочкой на месте
    const target = (i: number) => { const t = dep.get(i)!; return t.reduce((s0, { off, w }) => s0 + off + w.reduce((x, [c, k]) => x + d[c]! * k, 0), 0) / t.length; };
    const set0 = run(E0, i => fixedOf(i) ?? (dep.has(i) ? target(i) : undefined));
    const was = d.slice(); run(E, i => fixedOf(i) ?? (dep.has(i) ? target(i) : set0.has(i) ? was[i] : undefined));
    const add: number[] = [];
    for (let i = 0; i < N; i++) { const sd = side(i, a); if (pinned(i) === undefined && !slide.has(i) && !stops.has(i) && sd !== 0 && sd * (p0(i)[a]! + d[i]!) < 0) add.push(i); }
    if (!add.length) break;
    for (const i of add) stops.add(i); d.fill(0);
    }
    return { d: d.slice(0, N), stops: [...stops] };
  };

  // концы векторов: что может скользить по оси b — точка без числа по b (и не на луче), не угол и не конец линии: на
  // стене вдоль b (не плита по b), на линии вдоль b, точка без опор
  const vecs = vectors.map(v => ({ ...v, s: g.nodeVert.get(v.from)!, t: g.nodeVert.get(v.to)! })).filter(v => v.s !== undefined && v.t !== undefined);
  const numbered = (i: number, b: Axis) => coords[b]!.has(i) || vecs.some(v => v.axis === b && v.t === i) || (Math.abs(p0(i)[b]!) < SAME_MM && side(i, b) === 0);
  const bound = new Set<number>(), deg = new Map<number, number>();
  for (const l of sc.lines.values()) for (const n of [l.a, l.b]) { const i = g.nodeVert.get(n); if (i !== undefined) deg.set(i, (deg.get(i) ?? 0) + 1); }
  for (const [i, k] of deg) if (!on.has(i) || k > 2) bound.add(i);                  // точка на линии — не угол, пока к ней не пришло своё
  for (const f of g.faces) if (!f.obj) for (const i of f.loop) if (!on.has(i)) bound.add(i);
  for (const o of sc.objs.values()) for (const n of o.nodes) { const i = g.nodeVert.get(n); if (i !== undefined) bound.add(i); }
  const slides = (i: number, b: Axis): boolean => {
    if (bound.has(i) || numbered(i, b)) return false;
    const o = on.get(i); if (o) { const u = [0, 1, 2].map(q => p0(o.to)[q]! - p0(o.from)[q]!); return Math.abs(u[b]!) >= Math.SQRT1_2 * Math.hypot(u[0]!, u[1]!, u[2]!); }
    return g.faces.every(f => f.obj || !f.inner.includes(i) || Math.abs(f.fr.n[b]!) < Math.SQRT1_2);
  };
  // оси по кругу: вектору нужны две другие оси готовыми
  const ties = sc.tieMap();                                       // высоты ответных точек (100, 108)
  const P = g.verts.map(v => [...v.p0] as V3), stopsBy = [0, 1, 2].map(() => [] as number[]), bad = new Set<string>(), nat = new Map<string, number>();
  for (let round = 0; round < 8; round++) {                      // круги: векторам нужны две другие оси, плитам — место по ним
    bad.clear();
    const links = [0, 1, 2].map(() => new Map<number, Link>());
    // точка на ножке (093) едет за соседкой — по каждой оси, где у неё нет своего числа
    for (const [k, m] of sc.stalks) {
      const i = g.nodeVert.get(k), j = g.nodeVert.get(m); if (i === undefined || j === undefined) continue;
      for (const b of [0, 1, 2] as Axis[]) if (!coords[b]!.has(i)) links[b]!.set(i, { lead: j, c: p0(i)[b]! - p0(j)[b]!, pull: false });
    }
    // ответная точка вектора во всю вертикаль (100) — на высоте своей точки-источника, намертво (без своего числа высоты)
    for (const [k, m] of ties) {
      const i = g.nodeVert.get(k), j = g.nodeVert.get(m); if (i === undefined || j === undefined || coords[2]!.has(i)) continue;
      links[2]!.set(i, { lead: j, c: 0, pull: false });
    }
    for (const v of vecs) {
      const a = v.axis, cr = ([0, 1, 2] as Axis[]).filter(b => b !== a), L2 = v.length * v.length;
      const who = cr.map(b => (slides(v.t, b) && !links[b]!.has(v.t) ? v.t : slides(v.s, b) && !links[b]!.has(v.s) ? v.s : null));
      // поперёк: у скользящего — как нарисовано; у стоящих — как вышло (уступившая — как вышла до того, как уступила)
      const cross = cr.map((b, k) => (who[k] !== null ? p0(v.t)[b]! - p0(v.s)[b]! : nat.get(`${v.id}:${b}`) ?? P[v.t]![b]! - P[v.s]![b]!));
      const give = cr.map((b, k) => who[k] !== null || !numbered(v.t, b) || !numbered(v.s, b));
      const fixed = cross.reduce((t, x, k) => t + (give[k] ? 0 : x * x), 0), loose = cross.reduce((t, x, k) => t + (give[k] ? x * x : 0), 0);
      // не дотягивается — уступают пустые координаты, сначала самая большая, сколько нужно (хоть до слипания): лишние не
      // трогаются; мешают числа — не дотянулся, цель как можно ближе
      const w = [...cross]; let rad = L2 - fixed - loose;
      if (rad < 0) {
        if (fixed <= L2) {
          let need = -rad;
          for (const k of [0, 1].filter(q => give[q]).sort((p, q) => Math.abs(cross[q]!) - Math.abs(cross[p]!))) {
            if (need <= 0) break; const c2 = cross[k]! ** 2;
            w[k] = c2 > need ? Math.sign(cross[k]!) * Math.sqrt(c2 - need) : 0; need -= c2;
            if (who[k] === null) nat.set(`${v.id}:${cr[k]}`, cross[k]!);
          }
        } else bad.add(v.id);
        rad = 0;
      }
      cr.forEach((b, k) => {
        let f = who[k];
        if (f === null && w[k] !== cross[k]) f = !numbered(v.t, b) ? v.t : v.s;          // стоит, но без числа — уступает, тянет своё
        if (f === null || links[b]!.has(f) || hold.has(f)) return;                     // стоящее рукой вектор не двигает
        const lead = f === v.t ? v.s : v.t;
        for (let x: number | undefined = lead, n = 0; x !== undefined && n < 64; x = links[b]!.get(x)?.lead, n++) if (x === f) return;   // по кругу не водят
        links[b]!.set(f, { lead, c: f === v.t ? w[k]! : -w[k]!, pull: who[k] === null });
      });
      if (!hold.has(v.t)) links[a]!.set(v.t, { lead: v.s, c: (p0(v.t)[a]! - p0(v.s)[a]! < 0 ? -1 : 1) * Math.sqrt(rad), pull: true });
    }
    let change = 0;
    for (const a of [2, 0, 1] as Axis[]) {
      // ведущий ведомым не тянется: ведущий без числа решается без своих ведомых (и их ведомых) и стоит там; ведомый,
      // который тянет, — число от ведущего; скользящий едет за ведущим
      const lk = links[a]!, kids = new Map<number, number[]>();
      for (const [f, l] of lk) { if (!kids.has(l.lead)) kids.set(l.lead, []); kids.get(l.lead)!.push(f); }
      const desc = (n: number, out = new Set<number>()): Set<number> => { for (const f of kids.get(n) ?? []) if (!out.has(f)) { out.add(f); desc(f, out); } return out; };
      const roots = [...kids.keys()].filter(n => !coords[a]!.has(n) && !lk.has(n) && [...desc(n)].some(f => lk.get(f)!.pull));
      const at0 = new Map<number, number>();
      const value = (n: number, seen = 0): number => {
        const c = coords[a]!.get(n); if (c !== undefined) return c;
        const l = lk.get(n); if (l && seen < 64) return value(l.lead, seen + 1) + l.c;
        return at0.get(n) ?? P[n]![a]!;
      };
      const pins = (skip: Set<number>) => {
        const pin = new Map(coords[a]!);
        for (const n of roots) if (!skip.has(n)) pin.set(n, value(n));
        for (const [f, l] of lk) if (l.pull && !skip.has(f)) pin.set(f, value(f));
        return pin;
      };
      const only = (skip: Set<number>) => new Map([...lk].filter(([f, l]) => !l.pull && !skip.has(f)));
      // ведущие одного жёсткого куска (связаны рёбрами без протяжённости по оси — вертикаль, стена поперёк оси) едут
      // вместе — и ставятся вместе, без ведомых их всех: держать друг друга там, где стояли, им не за что (118)
      const rp = [...Array(N).keys()], rf = (x: number): number => (rp[x] === x ? x : (rp[x] = rf(rp[x]!)));
      const tie = (i: number, j: number) => { if (Math.abs(p0(i)[a]! - p0(j)[a]!) < SAME_MM) rp[rf(i)] = rf(j); };
      for (const f of g.faces) f.loop.forEach((i, k) => tie(i, f.loop[(k + 1) % f.loop.length]!));
      for (const l of g.freeLines) tie(l.a, l.b);
      for (const [x, o] of on) { tie(x, o.from); tie(x, o.to); }
      const groups = new Map<number, number[]>(); for (const n of roots) { const r = rf(n); if (!groups.has(r)) groups.set(r, []); groups.get(r)!.push(n); }
      for (const G of groups.values()) {
        const sk = new Set<number>(G); for (const n of G) desc(n, sk);
        const d = solveAxis(a, pins(sk), only(sk)).d; for (const n of G) at0.set(n, p0(n)[a]! + d[n]!);
      }
      const r = solveAxis(a, pins(new Set()), only(new Set())); stopsBy[a] = r.stops;
      g.verts.forEach((_, i) => { const x = p0(i)[a]! + r.d[i]!; change = Math.max(change, Math.abs(x - P[i]![a]!)); P[i]![a] = x; });
    }
    if (round > 0 && change < 1e-9) break;
  }
  const out = new Map<string, V3>(); g.verts.forEach((v, i) => out.set(v.node, P[i]!));
  const stops = ([0, 1, 2] as Axis[]).flatMap(a => stopsBy[a]!.map(i => ({ node: g.verts[i]!.node, beam: a })));
  return { p: out, report: { stops, bad: [...bad] } };
}

function dense(A: number[], b: number[], n: number): number[] {
  const M = A.slice(), x = b.slice();
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r * n + c]!) > Math.abs(M[p * n + c]!)) p = r;
    if (p !== c) { for (let k = 0; k < n; k++) [M[c * n + k], M[p * n + k]] = [M[p * n + k]!, M[c * n + k]!]; [x[c], x[p]] = [x[p]!, x[c]!]; }
    const piv = M[c * n + c]!; if (Math.abs(piv) < 1e-300) continue;
    for (let r = c + 1; r < n; r++) { const f = M[r * n + c]! / piv; if (!f) continue; for (let k = c; k < n; k++) M[r * n + k] -= f * M[c * n + k]!; x[r] -= f * x[c]!; }
  }
  for (let c = n - 1; c >= 0; c--) { let s = x[c]!; for (let k = c + 1; k < n; k++) s -= M[c * n + k]! * x[k]!; x[c] = M[c * n + c]! === 0 ? 0 : s / M[c * n + c]!; }
  return x;
}
