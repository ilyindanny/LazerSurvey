/**
 * Поле: как едет то, что не измерено (решение 071, «как можно жёстче»). Одна энергия — сумма квадратов невязок с ценами
 * (field.json); решение — Гаусс — Ньютон (Левенберг — Марквардт): положения, повороты кусков, растяжения граней,
 * поворот и размеры ровных объектов — одним шагом.
 *
 * Форма. Грань по своим углам — треугольники («куски»), у каждого свой поворот в любую сторону; рёбра куска держат
 * форму (face); соседние куски в одной плоскости держат её (bend): грань гнётся, только когда её числа не ложатся в
 * плоскость. Свободная линия — кусок из одного ребра (line). Цена поворота — по сдвигу, который он даёт рёбрам куска
 * (мм², как у рёбер): растянуть грань, чтобы «смягчить» навязанный числами наклон, невыгодно.
 *
 * Две роли — по чертежу. Предмет — кусок (грани и линии, связанные рёбрами), касающийся грани другого куска (кубик,
 * труба на стене): держит форму твёрже рельефа под ним (thing), размеры тянет своими числами; своего «на месте» нет —
 * его место от точек, которыми он стоит на грани (решение 073: ярусов касания нет, всё на стене — точка стены). Числа
 * предмета вдоль грани везут его по ней (его догадка), поперёк — двигают и гнут грань. Остальное — оболочка:
 *  - грань несёт свои числа целиком (own): поперёк себя стоит там, где её ставят её собственные числа (сдвиг, у стены —
 *    и поворот вокруг вертикали), насколько они согласны и определяют это; вдоль себя тянется (stretch) — держит свою
 *    проекцию: ширину в плане, у стены высоту (по высоте стена тянется почти даром — stretchUp, трапецией — tall);
 *  - стена стоит прямо (upright) — слабо, это догадка;
 *  - без чисел всё стоит на месте — от самого простого объяснения чисел тела в плане (rest, по высоте — restUp).
 *
 * Точки на грани (и точки касания предмета) живут в координатах своего треугольника каркаса: доли вдоль грани
 * (slide — держат свою долю, пока вдоль не замерены) и отступ поперёк — рельеф (relief — точки грани держат его между
 * собой, у краёв ноль): замеренная точка тянет грань, а где грань держат её числа — гнёт её, что рядом едет с изгибом.
 * Точка на ребре лежит на прямой (snap) и держит свою долю вдоль неё. Ровный объект — одно тело: центр, поворот, размеры.
 *
 * Разбивки — по чертежу и устойчивые: углы грани — по обходу от первого угла (у прямоугольника обе диагонали
 * равноправны), точка на общей стороне треугольников — к первому: повторный пересчёт ничего не сдвигает.
 */
import { faceFrame, to2, type Scene } from './scene.ts';
import { Skyline } from './sparse.ts';
import { add, cols, cross, dist, dot, I3, mean, mm, mtv, mv, nearestRotation, norm, rotVec, scale, sub, unit, Z3, type M3, type V3 } from './vec.ts';
import defaults from './field.json' with { type: 'json' };

export type FieldCfg = typeof defaults;
export const FIELD: FieldCfg = defaults;

export interface Vert { key: string; p0: V3; node?: string; obj?: string; center?: boolean }

/** Луч от точки до края грани: s — расстояние со знаком (по оси грани), k — ребро углов (угол k → k+1), tau — доля. */
export interface RayHit { s: number; k: number; tau: number }
/** Место точки на грани: до ближнего края по горизонтали грани (h1) и до низа или ближнего края по вертикали (h2). */
export interface InnerAnchor { h1: RayHit | null; h2: RayHit | null }

export interface FaceInfo {
  id: string;
  obj?: string;
  /** Рамка грани по чертежу. */
  fr: { o: V3; t1: V3; t2: V3; n: V3 };
  vertical: boolean;
  loop: number[];
  corners: number[];
  cornerPoly: [number, number][];
  /** Треугольники по углам — форма плиты. */
  cornerTris: [number, number, number][];
  /** Треугольники по всем узлам грани — касание точек и вид грани. */
  tris: [number, number, number][];
  /** Точки грани, которые не углы (на рёбрах и внутри): рёбра треугольников к ним держат только по нормали грани. */
  slide: Map<number, V3[]>;
  innerAnchor: Map<number, InnerAnchor>;
}

/** Точка на ребре грани (поставлена на линию from → to): на прямой; вдоль неё — своя доля (d — от ближнего конца по чертежу). */
export interface EdgePoint { from: number; to: number; d: number; u0: V3 }

export class FieldGraph {
  verts: Vert[] = [];
  idx = new Map<string, number>();
  nodeVert = new Map<string, number>();
  /** Связность для тел и начального сдвига (рёбра граней, линии, связи). */
  adj = new Map<number, Set<number>>();
  faces = new Map<string, FaceInfo>();
  /** Соседи по стыку: грани поля с общим ребром (две общие вершины и больше). */
  faceNb = new Map<string, Set<string>>();
  /** Свободные линии (не рёбра граней и не рёбра объектов): своя плита у каждой. */
  freeLines: { id: string; a: number; b: number }[] = [];
  edgePts = new Map<number, EdgePoint>();
  objCenter = new Map<string, number>();

  vert(key: string, p0: V3, extra: Partial<Vert> = {}): number {
    const k = this.idx.get(key); if (k !== undefined) return k;
    const i = this.verts.length;
    this.verts.push({ key, p0: [...p0] as V3, node: extra.node, obj: extra.obj, center: extra.center });
    this.idx.set(key, i); if (extra.node) this.nodeVert.set(extra.node, i);
    return i;
  }
  link(i: number, j: number): void {
    if (i === j) return;
    if (!this.adj.has(i)) this.adj.set(i, new Set()); if (!this.adj.has(j)) this.adj.set(j, new Set());
    this.adj.get(i)!.add(j); this.adj.get(j)!.add(i);
  }
}

/** Граф по чертежу (положения — на начало пересчёта). */
export function buildGraph(sc: Scene): FieldGraph {
  const g = new FieldGraph();
  const V = (id: string, obj?: string) => g.vert(`n:${id}`, sc.p(id), { node: id, obj });
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const covered = new Set<string>(); const objNodes = new Set<string>();
  for (const o of sc.objs.values()) {
    for (const n of o.nodes) { objNodes.add(n); V(n, o.id); }
    g.objCenter.set(o.id, g.vert(`c:${o.id}`, mean(o.nodes.map(n => sc.p(n))), { obj: o.id, center: true }));
  }
  const onRel = new Map<string, { from: string; to: string; d: number }>();
  for (const r of sc.rels) if (r.kind === 'on') onRel.set(r.a, { from: r.from, to: r.to, d: r.d });
  for (const f of sc.faces.values()) {
    const loop = f.loop.map(n => V(n, f.obj)); const inner = f.inner.map(n => V(n, f.obj));
    for (let k = 0; k < f.loop.length; k++) { covered.add(pairKey(f.loop[k]!, f.loop[(k + 1) % f.loop.length]!)); g.link(loop[k]!, loop[(k + 1) % loop.length]!); }
    const P = f.loop.map(n => sc.p(n)); const fr = faceFrame(P);
    // точки на рёбрах: поставлены на линию, оба конца которой — в обходе этой грани
    const slide = new Map<number, V3[]>();
    if (!f.obj) f.loop.forEach((n, k) => {
      const r = onRel.get(n); if (!r || !f.loop.includes(r.from) || !f.loop.includes(r.to)) return;
      slide.set(loop[k]!, [fr.t1, fr.t2]);
      g.edgePts.set(loop[k]!, { from: V(r.from), to: V(r.to), d: r.d, u0: unit(sub(sc.p(r.to), sc.p(r.from))) });
    });
    const corners = loop.filter(i => !slide.has(i));
    const cornerPoly = corners.map(i => to2(fr, g.verts[i]!.p0));
    const cornerTris = corners.length >= 3 ? triangulate(cornerPoly, []).map(([a, b, c]) => [corners[a]!, corners[b]!, corners[c]!] as [number, number, number]) : [];
    const all = [...loop, ...inner];
    const tris = triangulate(f.loop.map(n => to2(fr, sc.p(n))), f.inner.map(n => to2(fr, sc.p(n)))).map(([a, b, c]) => [all[a]!, all[b]!, all[c]!] as [number, number, number]);
    for (const [a, b, c] of tris) { g.link(a, b); g.link(b, c); g.link(c, a); }
    const vertical = Math.abs(fr.n[2]) < 0.7;
    const innerAnchor = new Map<number, InnerAnchor>();
    if (!f.obj) for (const i of inner) {
      slide.set(i, [fr.t1, fr.t2]);
      innerAnchor.set(i, innerAnchorOf(to2(fr, g.verts[i]!.p0), cornerPoly, vertical, 'bottom'));
    }
    g.faces.set(f.id, { id: f.id, obj: f.obj, fr, vertical, loop, corners, cornerPoly, cornerTris, tris, slide, innerAnchor });
  }
  const fieldFaces = [...g.faces.values()].filter(f => !f.obj);
  for (const f of fieldFaces) g.faceNb.set(f.id, new Set());
  for (let x = 0; x < fieldFaces.length; x++) for (let y = x + 1; y < fieldFaces.length; y++) {
    const A = fieldFaces[x]!, B = new Set(fieldFaces[y]!.loop);
    if (A.loop.filter(i => B.has(i)).length >= 2) { g.faceNb.get(A.id)!.add(fieldFaces[y]!.id); g.faceNb.get(fieldFaces[y]!.id)!.add(A.id); }
  }
  for (const l of sc.lines.values()) {
    if (covered.has(pairKey(l.a, l.b)) || (objNodes.has(l.a) && objNodes.has(l.b))) continue;
    const ia = V(l.a), ib = V(l.b); g.link(ia, ib); g.freeLines.push({ id: l.id, a: ia, b: ib });
  }
  for (const r of sc.rels) { const a = g.nodeVert.get(r.a), b = g.nodeVert.get(r.kind === 'on' ? r.from : r.b); if (a !== undefined && b !== undefined) g.link(a, b); }
  for (const n of sc.nodes.values()) V(n.id);
  return g;
}

/**
 * Место точки на грани: расстояние до ближнего края по горизонтали грани и до низа (у приклеенного к потолку — до
 * верха) по её вертикали; у горизонтальной грани — до ближнего края по обеим осям.
 */
export function innerAnchorOf(q: [number, number], poly: [number, number][], vertical: boolean, contact: 'back' | 'bottom' | 'top'): InnerAnchor {
  const pick = (a: RayHit | null, b: RayHit | null) => (a && (!b || Math.abs(a.s) <= Math.abs(b.s)) ? a : b);
  const h1 = pick(rayHit(q, [-1, 0], poly), rayHit(q, [1, 0], poly));
  const h2 = vertical ? rayHit(q, [0, contact === 'top' ? 1 : -1], poly) : pick(rayHit(q, [0, -1], poly), rayHit(q, [0, 1], poly));
  return { h1, h2 };
}

/** Луч из q по оси (d — единичный вдоль оси грани) до границы многоугольника. */
export function rayHit(q: [number, number], d: [number, number], poly: [number, number][]): RayHit | null {
  let best: RayHit | null = null; let bt = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const ex = b[0] - a[0], ey = b[1] - a[1]; const den = d[0] * ey - d[1] * ex; if (Math.abs(den) < 1e-12) continue;
    const t = ((a[0] - q[0]) * ey - (a[1] - q[1]) * ex) / den; const u = ((a[0] - q[0]) * d[1] - (a[1] - q[1]) * d[0]) / den;
    if (t > -1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && t < bt) { bt = t; best = { s: t * (d[0] + d[1]), k: i, tau: Math.min(1, Math.max(0, u)) }; }
  }
  return best;
}

/**
 * Триангуляция многоугольника (отсечение ушей от первого угла — годится и для невыпуклых) с точками внутри
 * (каждая делит содержащий её треугольник, потом рёбра перебрасываются по Делоне).
 */
export function triangulate(poly: [number, number][], inner: [number, number][]): [number, number, number][] {
  const n = poly.length; const pts = [...poly, ...inner];
  const area2 = (a: number, b: number, c: number) => (pts[b]![0] - pts[a]![0]) * (pts[c]![1] - pts[a]![1]) - (pts[c]![0] - pts[a]![0]) * (pts[b]![1] - pts[a]![1]);
  let ccw = 0; for (let i = 0; i < n; i++) { const a = poly[i]!, b = poly[(i + 1) % n]!; ccw += a[0] * b[1] - b[0] * a[1]; }
  // обход против часовой, первое ухо — у первого угла при любой ориентации рамки: разбивка не зависит от мелких сдвигов
  const idx = ccw < 0 ? [0, ...[...Array(n).keys()].slice(1).reverse()] : [...Array(n).keys()];
  const inTri = (p: number, a: number, b: number, c: number) => area2(a, b, p) >= -1e-9 && area2(b, c, p) >= -1e-9 && area2(c, a, p) >= -1e-9;
  const tris: [number, number, number][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length]!, b = idx[k]!, c = idx[(k + 1) % idx.length]!;
      if (area2(a, b, c) <= 1e-9) continue;
      // ухо годится, если внутри треугольника и на его диагонали нет других вершин
      const same = (q: number, r: number) => pts[q]![0] === pts[r]![0] && pts[q]![1] === pts[r]![1];
      if (idx.some(q => q !== a && q !== b && q !== c && !same(q, a) && !same(q, b) && !same(q, c) && inTri(q, a, b, c))) continue;
      tris.push([a, b, c]); idx.splice(k, 1); cut = true; break;
    }
    if (!cut) { tris.push([idx[idx.length - 1]!, idx[0]!, idx[1]!]); idx.splice(0, 1); }
  }
  if (idx.length === 3 && area2(idx[0]!, idx[1]!, idx[2]!) > 1e-9) tris.push([idx[0]!, idx[1]!, idx[2]!]);
  for (let q = n; q < pts.length; q++) {
    const t = tris.findIndex(([a, b, c]) => inTri(q, a, b, c));
    if (t < 0) continue;
    const [a, b, c] = tris[t]!; tris.splice(t, 1, [a, b, q], [b, c, q], [c, a, q]);
  }
  // перебрасывание по Делоне — только с точками внутри (качество треугольников у точек). Без них разбивка — по обходу:
  // у прямоугольника обе диагонали равноправны, и выбор «по Делоне» решали бы доли миллиметра — повторный пересчёт
  // менял бы поверхность скрученной грани (071)
  for (let pass = 0; pass < 20 && inner.length; pass++) {
    let flipped = false;
    for (let i = 0; i < tris.length && !flipped; i++) for (let j = i + 1; j < tris.length && !flipped; j++) {
      const A = tris[i]!, Bt = tris[j]!; const sh = A.filter(v => Bt.includes(v)); if (sh.length !== 2) continue;
      const p = A.find(v => !sh.includes(v))!, q = Bt.find(v => !sh.includes(v))!; const [u, v] = sh as [number, number];
      if (u < n && v < n && (Math.abs(u - v) === 1 || Math.abs(u - v) === n - 1)) continue;   // ребро обхода не трогаем
      const [ax, ay] = pts[p]!, [bx, by] = pts[u]!, [cx, cy] = pts[v]!, [dx, dy] = pts[q]!;
      const m = [[ax - dx, ay - dy, (ax - dx) ** 2 + (ay - dy) ** 2], [bx - dx, by - dy, (bx - dx) ** 2 + (by - dy) ** 2], [cx - dx, cy - dy, (cx - dx) ** 2 + (cy - dy) ** 2]];
      let det3 = m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) - m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!) + m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!);
      if (area2(p, u, v) < 0) det3 = -det3;
      if (det3 > 1e-6 && area2(p, u, q) * area2(p, q, v) > 0) {
        const o1: [number, number, number] = area2(p, u, q) > 0 ? [p, u, q] : [p, q, u];
        const o2: [number, number, number] = area2(p, q, v) > 0 ? [p, q, v] : [p, v, q];
        tris.splice(j, 1); tris.splice(i, 1, o1, o2); flipped = true;
      }
    }
    if (!flipped) break;
  }
  return tris;
}

/**
 * Жёсткая подгонка тела к точным числам: поворот ω и сдвиг t (Гаусс — Ньютон, 6 неизвестных).
 * Сдвиг почти даром, поворот — turnCost на квадрат размаха тела (scale0): по близким точкам большое тело не крутится,
 * по далёким — да (071). yawOnly — поворот только вокруг вертикали (лазер самовыравнивающийся).
 */
export function rigidFit(P: V3[], pins: { k: number; a: number; v: number }[], scale0: number, yawOnly = false, turnCost = 1e-6): { R: M3; t: V3 } {
  let R = I3(); let t: V3 = [0, 0, 0];
  if (!pins.length) return { R, t };
  const step = Math.max(1, Math.floor(P.length / 64)); const Q = P.filter((_, i) => i % step === 0);
  const c = mean(Q);
  const epsMove = 1e-12 / Q.length, epsRot = turnCost * scale0 * scale0;
  for (let it = 0; it < 40; it++) {
    const JtJ = new Array(36).fill(0) as number[]; const Jtr = new Array(6).fill(0) as number[];
    const addRow = (J: number[], r: number, w: number) => { for (let i = 0; i < 6; i++) { Jtr[i]! += w * J[i]! * r; for (let j = 0; j < 6; j++) JtJ[6 * i + j]! += w * J[i]! * J[j]!; } };
    const rowsFor = (p: V3, a: number, target: number, w: number) => {
      const q = mv(R, sub(p, c)); const x = add(add(c, q), t); const r = x[a]! - target;
      const cx: V3[] = [[0, q[2], -q[1]], [-q[2], 0, q[0]], [q[1], -q[0], 0]];
      addRow([cx[a]![0], cx[a]![1], cx[a]![2], a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0], r, w);
    };
    for (const { k, a, v } of pins) rowsFor(P[k]!, a, v, 1);
    for (const p of Q) for (let a = 0; a < 3; a++) rowsFor(p, a, p[a]!, epsMove);
    const w0 = rotLog(R);
    for (let i = 0; i < 3; i++) { const J = [0, 0, 0, 0, 0, 0]; J[i] = 1; addRow(J, w0[i]!, yawOnly && i < 2 ? 1e9 * scale0 * scale0 : epsRot); }
    const dx = solveDense(JtJ, Jtr.map(x => -x), 6);
    R = mm(rotVec([dx[0]!, dx[1]!, dx[2]!]), R); t = [t[0] + dx[3]!, t[1] + dx[4]!, t[2] + dx[5]!];
    if (Math.max(...dx.map(Math.abs)) < 1e-10) break;
  }
  return { R, t: add(sub(c, mv(R, c)), t) };
}

/** Вектор поворота матрицы (логарифм). */
export function rotLog(R: M3): V3 {
  const c = Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)); const th = Math.acos(c);
  if (th < 1e-12) return [(R[7] - R[5]) / 2, (R[2] - R[6]) / 2, (R[3] - R[1]) / 2];
  const k = th / (2 * Math.sin(th));
  return [k * (R[7] - R[5]), k * (R[2] - R[6]), k * (R[3] - R[1])];
}

export function solveDense(A: number[], b: number[], n: number): number[] {
  const M = A.map(x => x); const y = [...b];
  for (let i = 0; i < n; i++) M[i * n + i]! += 1e-15;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r * n + c]!) > Math.abs(M[p * n + c]!)) p = r;
    if (p !== c) { for (let j = 0; j < n; j++) [M[c * n + j], M[p * n + j]] = [M[p * n + j]!, M[c * n + j]!]; [y[c], y[p]] = [y[p]!, y[c]!]; }
    const d = M[c * n + c]!; if (Math.abs(d) < 1e-300) continue;
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r * n + c]! / d; if (!f) continue; for (let j = c; j < n; j++) M[r * n + j]! -= f * M[c * n + j]!; y[r]! -= f * y[c]!; }
  }
  return y.map((v, i) => v / (M[i * n + i]! || 1));
}

/** Кратчайший поворот, переводящий единичный вектор a в b. */
export function minimalRotation(a: V3, b: V3): M3 {
  const v = cross(a, b); const s = norm(v), c = dot(a, b);
  if (s < 1e-12) return c > 0 ? I3() : rotVec(scale(unit(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), Math.PI));
  return rotVec(scale(v, Math.atan2(s, c) / s));
}

/** Деформация основы в точке: положение и поворот (для приклейки объектов). */
export interface Deformer { at(p: V3): { x: V3; R: M3 }; edgePoint?(h: RayHit): V3 }

/** Грань после решения яруса: положение — по треугольникам грани, поворот — наклон своего треугольника. */
export class FaceDeformer implements Deformer {
  private f: FaceInfo; private g: FieldGraph; private X: (i: number) => V3; private Rp: M3; private Sp: V3;
  constructor(g: FieldGraph, f: FaceInfo, X: (i: number) => V3, Rp: M3, Sp: V3) { this.g = g; this.f = f; this.X = X; this.Rp = Rp; this.Sp = Sp; }
  at(p: V3): { x: V3; R: M3 } {
    const fr = this.f.fr; const q = to2(fr, p);
    for (const [a, b, c] of this.f.tris) {
      const A2 = to2(fr, this.g.verts[a]!.p0), B2 = to2(fr, this.g.verts[b]!.p0), C2 = to2(fr, this.g.verts[c]!.p0);
      const d = (B2[1] - C2[1]) * (A2[0] - C2[0]) + (C2[0] - B2[0]) * (A2[1] - C2[1]); if (Math.abs(d) < 1e-9) continue;
      const l1 = ((B2[1] - C2[1]) * (q[0] - C2[0]) + (C2[0] - B2[0]) * (q[1] - C2[1])) / d;
      const l2 = ((C2[1] - A2[1]) * (q[0] - C2[0]) + (A2[0] - C2[0]) * (q[1] - C2[1])) / d; const l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const xa = this.X(a), xb = this.X(b), xc = this.X(c);
      // наклон своего треугольника: нормаль по чертежу → нормаль сейчас (кратчайшим поворотом)
      const n0 = unit(cross(sub(this.g.verts[b]!.p0, this.g.verts[a]!.p0), sub(this.g.verts[c]!.p0, this.g.verts[a]!.p0)));
      const n1 = unit(cross(sub(xb, xa), sub(xc, xa)));
      const R = minimalRotation(n0, n1);
      // отступ точки от своего треугольника (по чертежу) — переносится по его нынешней нормали
      const s0 = dot(n0, fr.n) < 0 ? -1 : 1; const off = dot(sub(p, this.g.verts[a]!.p0), n0) * s0;
      const x = add(add(scale(xa, l1), scale(xb, l2)), scale(xc, l3));
      return { x: add(x, scale(n1, off * s0)), R };
    }
    return { x: this.byPlate(p), R: this.Rp };
  }
  /** Вне треугольников — по плите от ближайшего угла. */
  private byPlate(p: V3): V3 {
    let best = this.f.corners[0]!; let bd = Infinity;
    for (const i of this.f.corners) { const d = dist(this.g.verts[i]!.p0, p); if (d < bd) { bd = d; best = i; } }
    return add(this.X(best), mv(this.Rp, scaleIn(cols(this.f.fr.t1, this.f.fr.t2, this.f.fr.n), this.Sp, sub(p, this.g.verts[best]!.p0))));
  }
  /** Точка на ребре углов (k, tau) — сейчас. */
  edgePoint(h: RayHit): V3 {
    const c = this.f.corners; const a = this.X(c[h.k]!), b = this.X(c[(h.k + 1) % c.length]!);
    return add(a, scale(sub(b, a), h.tau));
  }
}

export class ObjDeformer implements Deformer {
  private c0: V3; private c: V3; private R: M3; private U: M3; private S: V3; private f?: FaceInfo; private g?: FieldGraph;
  constructor(c0: V3, c: V3, R: M3, U: M3, S: V3, f?: FaceInfo, g?: FieldGraph) { this.c0 = c0; this.c = c; this.R = R; this.U = U; this.S = S; this.f = f; this.g = g; }
  at(p: V3): { x: V3; R: M3 } { return { x: add(this.c, mv(this.R, scaleIn(this.U, this.S, sub(p, this.c0)))), R: this.R }; }
  edgePoint(h: RayHit): V3 {
    const c = this.f!.corners; const a = this.g!.verts[c[h.k]!]!.p0, b = this.g!.verts[c[(h.k + 1) % c.length]!]!.p0;
    return this.at(add(a, scale(sub(b, a), h.tau))).x;
  }
}

/** U·diag(S)·Uᵀ·r — растяжение вдоль осей U. */
export function scaleIn(U: M3, S: V3, r: V3): V3 {
  const q = mtv(U, r); return mv(U, [q[0] * S[0], q[1] * S[1], q[2] * S[2]]);
}

/** Постоянная цель для приклеенного объекта: центр грани касания должен прийти в target, поворот — R. */
/**
 * Цель для приклеенного объекта: центр грани касания должен прийти в target по осям основы dirs (вдоль, вверх, нормаль),
 * поворот — R. touch[k] — по этой оси объект касается (по нормали — всегда; у висящего под верхом стены или стоящего
 * на её низу — и по вертикали). Ось, где касания нет, — только догадка о месте: если вдоль неё у объекта есть свои
 * числа, она из привязки выпадает (замер сильнее догадки).
 */
export interface GlueTarget { obj: string; contact: number[]; target: V3; R: M3; dirs: V3[]; touch: boolean[] }

export interface DepthResult { X: Map<number, V3>; objR: Map<string, M3>; objS: Map<string, V3>; iters: number; plateR: Map<string, M3>; plateS: Map<string, V3> }

/** Соседние куски в одной плоскости (нормали расходятся меньше чем на ~1°): гнутся, а не держат угол. */
const COPLANAR = 0.9998;

/** Член энергии. По осям: невязка_a = Σ c_p·x_p[a] − rhs(a). По направлению d: невязка = Σ c_p·(d·x_p) − rhs(0). */
type Term = { v: number[]; c: number[]; w: number; d?: V3; axes?: number[]; rhs: (a: number) => number };

/** Поворот вокруг вертикали Rz(θ), дающий наибольшее tr(Rzᵀ·C) — лучший по сумме C. */
function yawOf(C: M3): M3 { const t = Math.atan2(C[3] - C[1], C[0] + C[4]); const c = Math.cos(t), s0 = Math.sin(t); return [c, -s0, 0, s0, c, 0, 0, 0, 1]; }

/** Ортонормальный базис линейной оболочки направлений. */
function span(dirs: V3[]): V3[] {
  const B: V3[] = [];
  for (const s of dirs) { let v = s; for (const b of B) v = sub(v, scale(b, dot(v, b))); if (norm(v) > 1e-6) B.push(unit(v)); }
  return B;
}
/** Направления, по которым ребро держит: всё, что поперёк направлений скольжения его концов. null — держит по всем осям. */
function holdDirs(slides: V3[]): V3[] | null {
  const B = span(slides);
  if (!B.length) return null;
  if (B.length === 1) { const a = unit(cross(B[0]!, Math.abs(B[0]![0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])); return [a, cross(B[0]!, a)]; }
  if (B.length === 2) return [unit(cross(B[0]!, B[1]!))];
  return [];
}

/**
 * Решение поля для одного яруса (основы раньше приклеенного).
 * active — вершины яруса; fixed — уже решённые вершины нижних ярусов; pins — точные числа по осям.
 */
export function solveDepth(
  g: FieldGraph, sc: Scene, cfg: FieldCfg, active: number[], start: Map<number, V3>, fixed: Map<number, V3>,
  pins: Map<number, (number | undefined)[]>, glue: GlueTarget[], parentR: Map<string, M3>,
): DepthResult {
  const A = new Set(active);
  const objs = [...new Set(active.map(i => g.verts[i]!.obj).filter((x): x is string => !!x))];
  const X = new Map<number, V3>();
  for (const i of active) X.set(i, [...(start.get(i) ?? g.verts[i]!.p0)] as V3);
  const pinned = (i: number, a: number): number | undefined => (fixed.has(i) ? fixed.get(i)![a] : pins.get(i)?.[a]);
  const has = (i: number) => A.has(i) || fixed.has(i);
  /**
   * Точка на грани (072-б) живёт в координатах своего треугольника каркаса: доли вдоль грани и отступ поперёк — рельеф.
   * Её место — от нынешних углов треугольника: едет с гранью пропорционально, гнётся с рельефом.
   */
  /** Доли (у a, у b) и отступ по нормали точки x в треугольнике a, b, c — обратное к posOf. */
  const chart = (xa: V3, xb: V3, xc: V3, x: V3): V3 => {
    const n = unit(cross(sub(xb, xa), sub(xc, xa))), d = dot(n, sub(x, xa)), r = sub(sub(x, scale(n, d)), xc), u = sub(xa, xc), v = sub(xb, xc);
    const uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), det = uu * vv - uv * uv;
    return [(vv * dot(r, u) - uv * dot(r, v)) / det, (uu * dot(r, v) - uv * dot(r, u)) / det, d];
  };
  const onFace = new Map<number, { a: number; b: number; c: number; l0: [number, number]; d0: number; L: number; face: string }>();
  const par = new Map<number, V3>();
  const posOf = (i: number, depth = 0): V3 => {
    const fx = fixed.get(i); if (fx) return fx;
    const o = onFace.get(i), q = par.get(i);
    if (!o || !q || depth > 4) return X.get(i)!;
    const xa = posOf(o.a, depth + 1), xb = posOf(o.b, depth + 1), xc = posOf(o.c, depth + 1), n = unit(cross(sub(xb, xa), sub(xc, xa)));
    return add(add(add(scale(xa, q[0]), scale(xb, q[1])), scale(xc, 1 - q[0] - q[1])), scale(n, q[2]));
  };
  const fieldFaces = [...g.faces.values()].filter(f => !f.obj && f.loop.some(i => A.has(i)) && f.loop.every(has));
  // вдоль чего число у точки не держит грань: у точки на ребре — вдоль линии, у точки внутри — вдоль грани
  const slideOf = new Map<number, V3[]>();
  for (const f of fieldFaces) for (const [i, s] of f.slide) { if (g.edgePts.has(i)) continue; if (!slideOf.has(i)) slideOf.set(i, []); slideOf.get(i)!.push(...s); }
  for (const [i, ep] of g.edgePts) slideOf.set(i, [ep.u0]);
  /** Число по оси a держит грань (участвует в выборе сдвига и поворота), если ось не лежит в основном вдоль скольжения. */
  const firm = (i: number, a: number): boolean => {
    const S = slideOf.get(i); if (!S) return true;
    let along = 0; for (const b of span(S)) along += b[a]! ** 2;
    return along < 0.5;
  };
  /** Точка замерена по оси, которая идёт в основном вдоль направления d. */
  const measuredAlong = (i: number, d: V3): boolean => [0, 1, 2].some(a => pinned(i, a) !== undefined && d[a]! ** 2 > 0.5);

  // 1. Начальное положение тела — самое простое объяснение его чисел: сдвиг и поворот вокруг вертикали — тем полнее,
  //    чем лучше числа их объясняют (согласие плавно: soft); иначе это деформация. От него отсчитывается «стоять на
  //    месте» и к его повороту тянутся куски без своих чисел. Порогов нет (071): малое изменение числа — малое изменение.
  const soft = (r: number) => 1 / (1 + (r / cfg.hint) ** 2);
  const groupOf = new Map<number, number>(), groupR = new Map<number, M3>();
  const rz = (t: number): M3 => { const c = Math.cos(t), s0 = Math.sin(t); return [c, -s0, 0, s0, c, 0, 0, 0, 1]; };
  /**
   * Поворот вокруг вертикали, который объясняет горизонтальные числа точек ids (их положения — base), и его вес w:
   * согласие (остаток мал против того, что поворот объясняет) × определённость (числа далеко друг от друга поперёк
   * поворота; по близким точкам большое тело не крутится). Порогов нет. null — для поворота нет и двух чисел.
   */
  const yawFit = (ids: number[], base: (i: number) => V3, t: V3) => {
    const P = ids.map(base); const hor: { k: number; a: number; v: number }[] = [];
    ids.forEach((i, k) => { for (const a of [0, 1]) { const v = pinned(i, a); if (v !== undefined && firm(i, a)) hor.push({ k, a, v }); } });
    if (hor.length < 2) return null;
    const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (const p of P) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a]!, p[a]!); hi[a] = Math.max(hi[a]!, p[a]!); }
    const L = Math.max(1, dist(lo, hi)), fit = rigidFit(P, hor, L, true, 1e-9);
    const r = Math.max(...hor.map(({ k, a, v }) => Math.abs(add(mv(fit.R, P[k]!), fit.t)[a]! - v)));
    const dlt = Math.max(...hor.map(({ k, a, v }) => Math.abs(P[k]![a]! + t[a]! - v)));
    // сколько поворота в числах: плечи поперёк поворота за вычетом того, что объясняет сдвиг (дополнение Шура)
    const c = mean(hor.map(h => P[h.k]!)), arm = hor.map(({ k, a }) => (a === 0 ? -(P[k]![1] - c[1]) : P[k]![0] - c[0]));
    let info = arm.reduce((s0, j) => s0 + j * j, 0);
    for (const a of [0, 1]) { const js = arm.filter((_, q) => hor[q]!.a === a); if (js.length) info -= js.reduce((s0, j) => s0 + j, 0) ** 2 / js.length; }
    const det = info / (info + cfg.turnFit * L * L), phi = Math.exp(-((r / (cfg.hint + 0.1 * dlt)) ** 2));
    return { P, fit, th: Math.atan2(fit.R[3], fit.R[0]), w: phi * det, phi };
  };
  // предметы: куски (связаны рёбрами граней, линиями и связями «на линии»), касающиеся грани другого куска
  const part = new Map<number, number>(); const top = (i: number): number => { let r = i; while (part.has(r) && part.get(r) !== r) r = part.get(r)!; return r; };
  const join = (i: number, j: number) => { if (!part.has(i)) part.set(i, i); if (!part.has(j)) part.set(j, j); const a = top(i), b = top(j); if (a !== b) part.set(a, b); };
  for (const f of g.faces.values()) for (let k = 0; k < f.loop.length; k++) join(f.loop[k]!, f.loop[(k + 1) % f.loop.length]!);
  for (const l of g.freeLines) join(l.a, l.b);
  for (const [i, ep] of g.edgePts) { join(i, ep.from); join(i, ep.to); }
  const things = new Set<number>();
  for (const f of g.faces.values()) for (const i of f.innerAnchor.keys()) if (top(i) !== top(f.loop[0]!)) things.add(top(i));
  const isThing = (i: number) => part.has(i) && things.has(top(i));
  {
    const par = new Map<number, number>(); const find = (i: number): number => { let r = i; while (par.get(r) !== r) r = par.get(r)!; return r; };
    for (const i of active) if (!g.verts[i]!.obj) par.set(i, i);
    for (const i of par.keys()) for (const j of g.adj.get(i) ?? []) if (par.has(j)) par.set(find(i), find(j));
    const groups = new Map<number, number[]>(); for (const i of par.keys()) { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r)!.push(i); }
    for (const ids of groups.values()) {
      const sum: V3 = [0, 0, 0], cnt: V3 = [0, 0, 0];
      // числа предметов (кубик на стене) тело не двигают: кубик едет по стене своими числами, стена стоит
      const shell = ids.filter(i => !isThing(i));
      for (const i of shell) for (let a = 0; a < 3; a++) { const v = pinned(i, a); if (v !== undefined && firm(i, a)) { sum[a] += v - g.verts[i]!.p0[a]!; cnt[a]++; } }
      // по оси, где числа между собой не согласованы (деформация), тело не сдвигается
      const spread = [0, 1, 2].map(a => { const d: number[] = []; for (const i of shell) { const v = pinned(i, a); if (v !== undefined && firm(i, a)) d.push(v - g.verts[i]!.p0[a]!); } return d.length ? Math.max(...d) - Math.min(...d) : 0; });
      const t: V3 = [0, 1, 2].map(a => (a < 2 && cnt[a]! ? soft(spread[a]!) * sum[a]! / cnt[a]! : 0)) as V3;
      for (const i of ids) { X.set(i, add(g.verts[i]!.p0, t)); groupOf.set(i, ids[0]!); }
      groupR.set(ids[0]!, I3());
      // поворот вокруг вертикали — если горизонтальные числа тела его требуют и с ним согласованы
      const yw = yawFit(shell, i => g.verts[i]!.p0, t);
      if (yw) {
        ids.forEach(i => { const p = g.verts[i]!.p0, x = add(mv(yw.fit.R, p), yw.fit.t), y = X.get(i)!; X.set(i, [y[0] + yw.w * (x[0] - y[0]), y[1] + yw.w * (x[1] - y[1]), p[2] + t[2]]); });
        groupR.set(ids[0]!, rz(yw.th * yw.w));
      }
    }
  }
  // предмет — тело на теле: его догадка — сдвиг по своим согласованным числам от места, куда его везёт основа. По ней
  // кубик едет вдоль стены своими числами (место на стене — от неё), не таща стену за собой
  const thingT = new Map<number, V3>();
  { const by = new Map<number, number[]>(); for (const i of active) if (isThing(i)) { const r = top(i); if (!by.has(r)) by.set(r, []); by.get(r)!.push(i); }
    for (const [r, ids] of by) {
      const t: V3 = [0, 0, 0];
      for (let a = 0; a < 3; a++) {
        const d: number[] = []; for (const i of ids) { const v = pinned(i, a); if (v !== undefined) d.push(v - X.get(i)![a]!); }
        if (d.length) t[a] = soft(Math.max(...d) - Math.min(...d)) * d.reduce((s0, v) => s0 + v, 0) / d.length;
      }
      // поперёк грани, на которой стоит, предмет сам не едет: туда его ставит грань (касание) — его числа поперёк
      // двигают и гнут её
      for (const f of fieldFaces) if ([...f.innerAnchor.keys()].some(i => ids.includes(i))) { const n = f.fr.n, k = dot(t, n); for (let a = 0; a < 3; a++) t[a] -= k * n[a]!; }
      thingT.set(r, t); for (const i of ids) X.set(i, add(X.get(i)!, t));
    } }
  // ровный объект: сдвиг по своим согласованным числам, а где их нет — к месту приклейки
  for (const oid of objs) {
    const o = sc.objs.get(oid)!; const ids = [...o.nodes.map(n => g.nodeVert.get(n)!), g.objCenter.get(oid)!];
    const gt = glue.find(x => x.obj === oid); const pc0 = gt ? mean(gt.contact.map(i => g.verts[i]!.p0)) : null;
    const t: V3 = [0, 1, 2].map(a => {
      const d: number[] = []; for (const i of ids) { const v = pinned(i, a); if (v !== undefined) d.push(v - g.verts[i]!.p0[a]!); }
      if (d.length) return soft(Math.max(...d) - Math.min(...d)) * d.reduce((s0, v) => s0 + v, 0) / d.length;
      return gt && pc0 ? gt.target[a]! - pc0[a]! : 0;
    }) as V3;
    for (const i of ids) X.set(i, add(g.verts[i]!.p0, t));
  }
  const X0 = new Map<number, V3>(); for (const i of active) X0.set(i, [...X.get(i)!] as V3);
  for (const i of active) { for (let a = 0; a < 3; a++) { const v = pinned(i, a); if (v !== undefined) X.get(i)![a] = v; } }

  // 2. Куски (071): треугольники граней по углам и свободные линии; у каждого свой поворот Re
  // size — площадь треугольника по чертежу (у линии — квадрат длины): вес куска в повороте всей грани (plateR)
  type Elem = { id: string; face?: string; edges: [number, number, number][]; n0: V3 | null; wh: number; size: number; R0: M3; nb: [number, number][]; thing: boolean };
  const elems: Elem[] = [], triElem = new Map<string, number>(), p0 = (i: number) => g.verts[i]!.p0;
  const triKey = (a: number, b: number, c: number) => [a, b, c].sort((x, y) => x - y).join(',');
  const R0of = (i: number) => groupR.get(groupOf.get(i) ?? -1) ?? I3();
  const yaw = (R: M3) => Math.atan2(R[3] - R[1], R[0] + R[4]);
  // грань оболочки несёт свои числа целиком: её место — самое простое объяснение её собственных чисел (сдвиг и у стены
  // поворот вокруг вертикали — насколько числа с ними согласны и их определяют), поверх догадки тела. Стена несёт числа
  // по горизонтали (по высоте она тянется), пол и потолок — по высоте. Вес по оси — насколько ось задана своими числами.
  const facePsi = new Map<string, number>(), facePlace = new Map<string, { n: V3; D: number; x: Map<number, V3> }>();
  for (const f of fieldFaces) {
    if (isThing(f.loop[0]!) || !f.loop.every(i => A.has(i))) continue;
    // свои точки: углы, одиночные точки на грани и точки предметов с числом поперёк грани
    const own = [...new Set([...f.loop, ...[...f.innerAnchor.keys()].filter(i => A.has(i) && (!part.has(i) || measuredAlong(i, f.fr.n)))])];
    const carry = f.vertical ? [0, 1] : [2], t: V3 = [0, 0, 0], Dt: V3 = [0, 0, 0];
    for (const a of carry) {
      const d: number[] = []; for (const i of own) { const v = pinned(i, a); if (v !== undefined && firm(i, a)) d.push(v - X0.get(i)![a]!); }
      // сдвиг — насколько числа согласны (плавно); вес «несёт» — так же плавно, но без длинного хвоста: рассогласованные
      // числа (деформация) грань не держат
      if (d.length) { const sp = Math.max(...d) - Math.min(...d); t[a] = soft(sp) * d.reduce((s0, v) => s0 + v, 0) / d.length; Dt[a] = Math.exp(-((sp / cfg.hint) ** 2)); }
    }
    const yw = f.vertical ? yawFit(own, i => X0.get(i)!, t) : null, x = new Map<number, V3>();
    for (const i of f.loop) {
      const y = add(X0.get(i)!, t), k = own.indexOf(i);
      // место — с поворотом, насколько числа с ним согласны и его определяют: поворот по близким точкам (по плечу
      // в пару миллиметров) не определён — угол от их остатков был бы любым, и грань ехала бы по нему на метры
      if (yw && yw.w > 0) { const z = add(mv(yw.fit.R, yw.P[k]!), yw.fit.t); for (const a of carry) y[a] += yw.w * (z[a]! - y[a]!); }
      x.set(i, y);
    }
    // несёт — поперёк себя (вдоль себя грань тянется): у стены — по горизонтальной нормали, у пола и потолка — по высоте
    const n = f.vertical ? unit([f.fr.n[0], f.fr.n[1], 0]) : [0, 0, 1] as V3;
    const across = carry.filter(a => n[a]! ** 2 > 0.5 && own.some(i => pinned(i, a) !== undefined && firm(i, a)));
    const D = across.length ? Math.max(...across.map(a => Dt[a]!), yw ? yw.w : 0) : 0;
    if (D > 0) facePlace.set(f.id, { n, D, x });
    if (yw && yw.w > 0) facePsi.set(f.id, yaw(R0of(f.loop[0]!)) + yw.w * yw.th);
  }
  const mk = (id: string, edges: [number, number, number][], n0: V3 | null, wh: number, face?: string) => {
    const e1 = sub(p0(edges[0]![1]), p0(edges[0]![0])), size = edges.length === 3 ? norm(cross(e1, sub(p0(edges[1]![1]), p0(edges[0]![0])))) / 2 : dot(e1, e1);
    const thing = isThing(edges[0]![0]), psi = face !== undefined ? facePsi.get(face) : undefined, R0 = psi !== undefined ? rz(psi) : R0of(edges[0]![0]);
    elems.push({ id, face, edges, n0, wh: thing ? 1 : wh, size, R0, nb: [], thing }); return elems.length - 1;
  };
  for (const f of fieldFaces) {
    const wh = f.fr.n[2] ** 2 + (1 - f.fr.n[2] ** 2) * cfg.tall;                       // стена по высоте тянется легко
    // каркас грани — треугольники по её углам: держат форму стены (плоскость, размеры, угол)
    f.cornerTris.forEach(([a, b, c], k) => {
      const n0 = unit(cross(sub(p0(b), p0(a)), sub(p0(c), p0(a))));
      triElem.set(`${f.id}:${triKey(a, b, c)}`, mk(`${f.id}#${k}`, [[a, b, cfg.face], [b, c, cfg.face], [c, a, cfg.face]], n0, wh, f.id));
    });
    if (!f.cornerTris.length) for (let k = 0; k + 1 < f.corners.length; k++) mk(`${f.id}~${k}`, [[f.corners[k]!, f.corners[k + 1]!, cfg.face]], null, wh, f.id);
  }
  for (const l of g.freeLines) {
    if (!(A.has(l.a) || A.has(l.b)) || !has(l.a) || !has(l.b)) continue;
    const dz = unit(sub(p0(l.b), p0(l.a)))[2]; mk(`line:${l.id}`, [[l.a, l.b, cfg.line]], null, 1 - dz * dz * (1 - cfg.tall));
  }
  // соседи по общему ребру: в одной плоскости (одна грань или стена, поделённая точкой) — держат плоскость, гнутся
  // по числам (bend); у предмета — все углы между его кусками (thing). Угол между гранями оболочки держат её числа
  // и общие углы, своего правила у него нет
  { const byEdge = new Map<string, number[]>();
    elems.forEach((el, k) => { if (el.n0) for (const [i, j] of el.edges) { const key = i < j ? `${i},${j}` : `${j},${i}`; if (!byEdge.has(key)) byEdge.set(key, []); byEdge.get(key)!.push(k); } });
    for (const ks of byEdge.values()) for (const x of ks) for (const y of ks) if (x < y) {
      const flat = elems[x]!.face === elems[y]!.face || Math.abs(dot(elems[x]!.n0!, elems[y]!.n0!)) > COPLANAR, thing = elems[x]!.thing && elems[y]!.thing;
      if (!flat && !thing) continue;
      const w = flat ? cfg.bend : cfg.thing;
      elems[x]!.nb.push([y, w]); elems[y]!.nb.push([x, w]);
    } }
  // 3. Точки на гранях: в каком треугольнике каркаса лежат по чертежу, с какими долями и каким отступом (рельеф по
  //    чертежу — нарисовал кривое, оно и есть). Первый треугольник, в котором точка лежит с допуском: точка на общей
  //    стороне — к первому по разбивке, иначе выбор решали бы доли миллиметра.
  for (const f of fieldFaces) for (const i of f.innerAnchor.keys()) {
    if (onFace.has(i) || !A.has(i) || g.verts[i]!.obj) continue;
    const q = to2(f.fr, p0(i)); let best: { a: number; b: number; c: number; l: [number, number, number] } | null = null, bm = -Infinity;
    for (const [a, b, c] of f.cornerTris) {
      if (a === i || b === i || c === i) continue;
      const A2 = to2(f.fr, p0(a)), B2 = to2(f.fr, p0(b)), C2 = to2(f.fr, p0(c));
      const d = (B2[1] - C2[1]) * (A2[0] - C2[0]) + (C2[0] - B2[0]) * (A2[1] - C2[1]); if (Math.abs(d) < 1e-9) continue;
      const l1 = ((B2[1] - C2[1]) * (q[0] - C2[0]) + (C2[0] - B2[0]) * (q[1] - C2[1])) / d, l2 = ((C2[1] - A2[1]) * (q[0] - C2[0]) + (A2[0] - C2[0]) * (q[1] - C2[1])) / d, l3 = 1 - l1 - l2;
      const m = Math.min(l1, l2, l3); if (bm < -1e-3 && m > bm) { bm = m; best = { a, b, c, l: [l1, l2, l3] }; }
    }
    if (!best) continue;
    // доли и отступ — в плоскости самого треугольника (у кривой грани она не плоскость грани): по чертежу точка там,
    // где нарисована, точно — иначе каждый пересчёт сдвигал бы её на разницу
    const { a, b, c } = best, q0 = chart(p0(a), p0(b), p0(c), p0(i));
    // своё место на грани — по чертежу; у предмета — сдвинутое его догадкой вдоль грани (поперёк — рельеф чертежа)
    const tt = isThing(i) ? thingT.get(top(i)) : undefined, q1 = tt ? chart(p0(a), p0(b), p0(c), add(p0(i), tt)) : q0;
    onFace.set(i, { a, b, c, l0: [q1[0], q1[1]], d0: q0[2], L: Math.sqrt(norm(cross(sub(p0(a), p0(c)), sub(p0(b), p0(c))))), face: f.id });
  }
  // начальное место — как у остальных узлов: по догадке тела (доли и рельеф чертежа на углах догадки), по замеренным
  // осям — число
  for (const [i, o] of onFace) par.set(i, [o.l0[0], o.l0[1], o.d0]);
  for (const [i, o] of onFace) {
    const x = [...posOf(i)] as V3; let pin = false;
    for (let a = 0; a < 3; a++) { const v = pinned(i, a); if (v !== undefined) { x[a] = v; pin = true; } }
    if (pin) par.set(i, chart(posOf(o.a), posOf(o.b), posOf(o.c), x));
  }

  // 4. Энергия — сумма квадратов невязок с ценами. Неизвестные яруса: положения (свободные оси), повороты кусков,
  //    растяжения граней, поворот и размеры ровных объектов. Решение — Гаусс — Ньютон (Левенберг — Марквардт):
  //    все неизвестные одним шагом, производные — разностями.
  const Re: M3[] = elems.map(el => el.R0);
  const faceU = new Map(fieldFaces.map(f => [f.id, cols(f.fr.t1, f.fr.t2, f.fr.n)] as const));
  const Sf = new Map(fieldFaces.map(f => [f.id, [1, 1, 1] as V3] as const));
  const shape = (k: number, e: V3): V3 => { const f = elems[k]!.face; return f ? scaleIn(faceU.get(f)!, Sf.get(f)!, e) : e; };
  const objR = new Map<string, M3>(), objS = new Map<string, V3>();
  for (const oid of objs) { objR.set(oid, parentR.get(oid) ?? I3()); objS.set(oid, [1, 1, 1]); }
  const objTurn = (oid: string): 'free' | 'yaw' | null => (parentR.has(oid) ? null : sc.objs.get(oid)!.turn === 'free' ? 'free' : sc.objs.get(oid)!.turn === 'yaw' ? 'yaw' : null);
  /** Разница поворотов вокруг вертикали как невязка: 2√2·sin(Δ/2) — квадрат равен ‖I − Rz(Δ)‖². */
  const dyaw = (a: number, b: number) => 2 * Math.SQRT2 * Math.sin((a - b) / 2);
  const triN = (a: V3, b: V3, c: V3) => unit(cross(sub(b, a), sub(c, a)));
  const mm3sub = (P: M3, Q: M3): M3 => P.map((v, q) => v - Q[q]!) as M3;
  /**
   * Цена поворота — по сдвигу, который он даёт рёбрам куска (как у самих рёбер, мм²): разница поворотов M,
   * приложенная к рёбрам куска (с растяжением грани), с их ценами. Не зависит от размера куска при том же сдвиге —
   * растянуть или вытянуть грань, чтобы «смягчить» навязанный числами наклон, невыгодно.
   */
  const disp = (k: number, M: M3): number[] => elems[k]!.edges.flatMap(([i, j, w]) => { const v = mv(M, shape(k, sub(p0(j), p0(i)))), q = Math.sqrt(w); return [q * v[0], q * v[1], q * v[2]]; });

  type Term = { u: number[]; w: number[]; f: () => number[] };
  let iters = 0;
  solve: {
    const act = A;
    const ok = (vs: number[]) => vs.every(has) && vs.some(i => act.has(i));
    // неизвестные: вид (0 — ось узла, 1 — поворот куска, 2 — растяжение грани, 3 — поворот объекта, 4 — размер объекта)
    const U: [number, number | string, number][] = [];
    const ux = new Map<number, number>(), ur = new Map<number, number>(), us = new Map<string, number>(), uo = new Map<string, number[]>(), uz = new Map<string, number>();
    const up = new Map<number, number>();
    for (const i of act) {
      if (par.has(i)) { up.set(i, U.length); for (let c = 0; c < 3; c++) U.push([5, i, c]); continue; }   // доли и рельеф
      for (let a = 0; a < 3; a++) if (pinned(i, a) === undefined) { ux.set(3 * i + a, U.length); U.push([0, i, a]); }
    }
    elems.forEach((_, k) => { ur.set(k, U.length); for (let c = 0; c < 3; c++) U.push([1, k, c]); });
    for (const f of fieldFaces) if (elems.some(el => el.face === f.id)) { us.set(f.id, U.length); U.push([2, f.id, 0], [2, f.id, 1]); }
    for (const oid of objs) {
      if (!act.has(g.objCenter.get(oid)!)) continue;
      const tt = objTurn(oid); uo.set(oid, tt === 'free' ? [0, 1, 2].map(c => (U.push([3, oid, c]), U.length - 1)) : tt === 'yaw' ? [(U.push([3, oid, 2]), U.length - 1)] : []);
      uz.set(oid, U.length); for (let a = 0; a < 3; a++) U.push([4, oid, a]);
    }
    if (!U.length) break solve;
    const xd = (i: number) => [0, 1, 2].map(a => ux.get(3 * i + a)).filter((x): x is number => x !== undefined);
    // неизвестные, от которых зависит место точки: свои оси, а у точки на грани — её доли, рельеф и углы её треугольника
    const uX = (vs: number[]) => vs.flatMap(i => { const o = onFace.get(i), k = up.get(i); return o && k !== undefined ? [k, k + 1, k + 2, ...xd(o.a), ...xd(o.b), ...xd(o.c)] : xd(i); });
    const uR = (k: number) => (ur.has(k) ? [ur.get(k)!, ur.get(k)! + 1, ur.get(k)! + 2] : []);
    const uS = (f?: string) => (f && us.has(f) ? [us.get(f)!, us.get(f)! + 1] : []);
    const terms: Term[] = [];
    const put = (u: number[], w: number[] | number, f: () => number[]) => { if (u.length) terms.push({ u: [...new Set(u)], w: typeof w === 'number' ? f().map(() => w) : w, f }); };

    // куски: рёбра держат форму (растяжение — общее на грань), соседи — плоскость или угол, оболочка стоит прямо
    elems.forEach((el, k) => {
      for (const [i, j, w] of el.edges) {
        const e = sub(p0(j), p0(i));
        // предмет держит форму твёрже, чем гнётся грань под ним (рельеф): поставил на стену — он цел, гнётся стена
        const wt = el.thing ? w * cfg.thing : w;
        put([...uX([i, j]), ...uR(k), ...uS(el.face)], [wt, wt, wt * el.wh], () => sub(sub(posOf(j), posOf(i)), mv(Re[k]!, shape(k, e))));
      }
      // соседи в одной плоскости (или куски предмета) — один поворот
      for (const [n, w] of el.nb) if (n > k) put([...uR(k), ...uR(n)], w, () => [...disp(k, mm3sub(Re[k]!, Re[n]!)), ...disp(n, mm3sub(Re[k]!, Re[n]!))]);
      // стена стоит прямо (лазер самовыравнивающийся: вертикаль — его вертикальная плоскость); наклон пола и потолка
      // ничем не «запрещён» — их высоту держат свои числа и место
      if (!el.thing && (!el.n0 || Math.abs(el.n0[2]) < 0.7)) put(uR(k), cfg.upright, () => disp(k, mm3sub(Re[k]!, rz(yaw(Re[k]!)))));
    });
    // растяжение грани вдоль её осей: грань держит свою проекцию — ширину в плане (и у стены высоту); наклонённая числами
    // грань тянется вдоль наклона даром (скошенный потолок длиннее по скату, стена с завалом — по завалу). Цена — доля
    // энергии рёбер при том же сдвиге.
    for (const [fid] of us) {
      const F = g.faces.get(fid)!, Uf = faceU.get(fid)!, den: V3 = [0, 0, 0], ks: number[] = [];
      elems.forEach((el, k) => { if (el.face !== fid) return; ks.push(k); for (const [i, j, w] of el.edges) { const q = mtv(Uf, sub(p0(j), p0(i))); for (let a = 0; a < 2; a++) den[a] += w * q[a]! ** 2; } });
      // предмет нарисован на глаз: размеры его числа меняют легко, держит он форму (углы, плоскость) — тянется вдоль своих осей
      if (elems[ks[0]!]!.thing) { put(uS(fid), [cfg.stretch * den[0], cfg.stretch * den[1]], () => [Sf.get(fid)![0] - 1, Sf.get(fid)![1] - 1]); continue; }
      const proj = (v: V3, a: number) => (a === 1 && F.vertical ? Math.abs(v[2]) : Math.hypot(v[0], v[1]));
      const p1 = proj(F.fr.t1, 0), p2 = proj(F.fr.t2, 1);
      // стена по высоте тянется почти даром (лазер не знает высоту, пока её не замерили): потолок подняли — стена
      // вытянулась, пол стоит; неравномерно (трапецией) — по рёбрам, ценой tall
      put([...uS(fid), ...ks.flatMap(uR)], [cfg.stretch * den[0], (F.vertical ? cfg.stretchUp : cfg.stretch) * den[1]], () => {
        const C = Z3(); for (const k of ks) for (let q = 0; q < 9; q++) C[q] += elems[k]!.size * Re[k]![q]!;
        const Rf = nearestRotation(C), S = Sf.get(fid)!;
        return [S[0] - p1 / Math.max(1e-6, proj(mv(Rf, F.fr.t1), 0)), S[1] - p2 / Math.max(1e-6, proj(mv(Rf, F.fr.t2), 1))];
      });
    }
    // точка на ребре грани (поставлена на линию) лежит на прямой — точно; вдоль неё — на своей доле, пока не замерена
    for (const [i, ep] of g.edgePts) {
      if (!ok([i, ep.from, ep.to])) continue;
      put(uX([i, ep.from, ep.to]), cfg.snap, () => { const a0 = posOf(ep.from), e = sub(posOf(ep.to), a0), L = norm(e), d = L > 1e-9 ? scale(e, 1 / L) : ep.u0, r = sub(posOf(i), a0); return sub(r, scale(d, dot(d, r))); });
      const L0 = dist(p0(ep.to), p0(ep.from)), t0 = L0 > 1e-9 ? dot(sub(p0(i), p0(ep.from)), sub(p0(ep.to), p0(ep.from))) / (L0 * L0) : 0;
      if (!measuredAlong(i, ep.u0)) put(uX([i, ep.from, ep.to]), cfg.slide, () => { const a0 = posOf(ep.from), e = sub(posOf(ep.to), a0); return [dot(e, sub(posOf(i), a0)) / Math.max(1e-9, norm(e)) - t0 * norm(e)]; });
    }
    const onEdge = new Set(g.edgePts.keys());
    for (const r of sc.rels) {
      const ia = g.nodeVert.get(r.a), ib = g.nodeVert.get(r.kind === 'on' ? r.from : r.b); if (ia === undefined || ib === undefined) continue;
      if (r.kind === 'on') {
        if (onEdge.has(ia)) continue;
        const ic = g.nodeVert.get(r.to); if (ic === undefined || !ok([ia, ib, ic])) continue; const d = r.d;
        put(uX([ia, ib, ic]), cfg.snap, () => { const e = sub(posOf(ic), posOf(ib)), L = norm(e); return sub(sub(posOf(ia), posOf(ib)), L > 1e-9 ? scale(e, Math.min(d, L) / L) : [0, 0, 0]); });
        continue;
      }
      if (!ok([ia, ib])) continue;
      const d0 = sub(g.verts[ia]!.p0, g.verts[ib]!.p0), ax = r.kind === 'vertical' ? [0, 1] : [2];
      put(uX([ia, ib]), cfg.snap, () => ax.map(a => posOf(ia)[a]! - posOf(ib)[a]! - d0[a]!));
    }
    // точка на грани: её числа — точно; вдоль грани — на своей доле (едет с гранью пропорционально), пока вдоль не
    // замерена; поперёк — рельеф: гнётся в замеренных точках и плавно сходит к краям грани (что рядом — едет с изгибом)
    for (const [i, o] of onFace) {
      if (!act.has(i)) continue;
      for (let a = 0; a < 3; a++) { const v = pinned(i, a); if (v !== undefined) put(uX([i]), cfg.snap, () => [posOf(i)[a]! - v]); }
      // доля — догадка о месте: по оси, замеренной вдоль грани, точка стоит по числу, и догадка по ней выпадает
      const along = [0, 1, 2].filter(a => pinned(i, a) !== undefined && g.faces.get(o.face)!.fr.n[a]! ** 2 < 0.5);
      // сдвиг от своей доли — в мм по чертежу треугольника, во все стороны одинаково; от самих долей: держит точку
      // на её месте в грани, а грань за точкой не тянет (что тащит точку вдоль грани, тащит точку, не стену)
      const xa = p0(o.a), xb = p0(o.b), xc = p0(o.c), n = unit(cross(sub(xb, xa), sub(xc, xa)));
      const ts = along.map(a => { const e: V3 = [0, 0, 0]; e[a] = 1; return unit(sub(e, scale(n, dot(n, e)))); });
      if (along.length < 2) put([up.get(i)!, up.get(i)! + 1], cfg.slide, () => {
        const q = par.get(i)!; let v = add(add(scale(xa, q[0] - o.l0[0]), scale(xb, q[1] - o.l0[1])), scale(xc, o.l0[0] + o.l0[1] - q[0] - q[1]));
        for (const t of ts) v = sub(v, scale(t, dot(t, v)));
        return v;
      });
    }
    const relief = (v: number) => { const q = par.get(v), o = onFace.get(v); return q && o ? q[2] - o.d0 : 0; };
    for (const f of fieldFaces) {
      const seen = new Set<string>();
      for (const t of f.tris) for (let k = 0; k < 3; k++) {
        const u = t[k]!, v = t[(k + 1) % 3]!, key = u < v ? `${u},${v}` : `${v},${u}`;
        if (seen.has(key) || (!par.has(u) && !par.has(v)) || !ok([u, v])) continue; seen.add(key);
        const ku = up.get(u), kv = up.get(v), dep = [...(ku !== undefined ? [ku + 2] : []), ...(kv !== undefined ? [kv + 2] : [])];
        put(dep, cfg.relief, () => [relief(u) - relief(v)]);
      }
    }
    // без чисел — на месте (по догадке); у ровного объекта место держит его тело (форма, приклейка), не узлы;
    // точки на гранях и рёбрах — не на месте, а со своей гранью; предмет — за точками, которыми стоит на грани
    for (const i of act) { if (g.verts[i]!.obj || par.has(i) || g.edgePts.has(i) || isThing(i)) continue; const x0 = X0.get(i)!; put(uX([i]), [cfg.rest, cfg.rest, cfg.restUp], () => sub(posOf(i), x0)); }
    // грань несёт свои числа: углы поперёк грани — к её месту по своим числам
    for (const [fid, pl] of facePlace) {
      for (const [i, y] of pl.x) put(uX([i]), cfg.own * pl.D, () => [dot(pl.n, sub(posOf(i), y))]);
    }
    // ровные объекты: форма (поворот и размеры вдоль своих осей), поворот и размеры — с ценой, приклейка
    for (const [oid, ro] of uo) {
      const o = sc.objs.get(oid)!, c = g.objCenter.get(oid)!, c0 = g.verts[c]!.p0, rz0 = uz.get(oid)!, uSz = [rz0, rz0 + 1, rz0 + 2];
      const den: V3 = [0, 0, 0]; let r2 = 0, rxy = 0;
      for (const n of o.nodes) {
        const i = g.nodeVert.get(n)!, r = sub(g.verts[i]!.p0, c0), q = mtv(o.axes, r);
        for (let a = 0; a < 3; a++) den[a] += q[a]! ** 2; r2 += dot(r, r); rxy += r[0] ** 2 + r[1] ** 2;
        put([...uX([i, c]), ...ro, ...uSz], cfg.object, () => sub(sub(posOf(i), posOf(c)), mv(objR.get(oid)!, scaleIn(o.axes, objS.get(oid)!, r))));
      }
      if (objTurn(oid) === 'free') put(ro, cfg.object * cfg.objectTurn * r2, () => mm3sub(objR.get(oid)!, I3()));
      if (objTurn(oid) === 'yaw') put(ro, 2 * cfg.object * cfg.objectTurn * rxy, () => [dyaw(yaw(objR.get(oid)!), 0)]);
      put(uSz, den.map(d => cfg.object * cfg.size * d), () => objS.get(oid)!.map(s0 => s0 - 1));
    }
    for (const gt of glue) {
      if (!act.has(gt.contact[0]!)) continue;
      const k = 1 / gt.contact.length, nodes = sc.objs.get(gt.obj)!.nodes.map(n => g.nodeVert.get(n)!);
      gt.dirs.forEach((d, k2) => {
        if (!gt.touch[k2] && nodes.some(i => measuredAlong(i, d))) return;      // место замерено — стоит по числу
        put(uX(gt.contact), cfg.glue, () => [gt.contact.reduce((s0, i) => s0 + k * dot(d, posOf(i)), 0) - dot(d, gt.target)]);
      });
    }

    // шаг неизвестной: ось и растяжение — прибавкой, поворот — слева малым поворотом
    const H0 = [1e-5, 1e-7, 1e-7, 1e-7, 1e-7, 1e-7];
    const nudge = (u: number, h: number): (() => void) => {
      const [kind, id, c] = U[u]!;
      if (kind === 0) { const x = X.get(id as number)!; const old = x[c]!; x[c] = old + h; return () => { x[c] = old; }; }
      if (kind === 1) { const old = Re[id as number]!; const w: V3 = [0, 0, 0]; w[c] = h; Re[id as number] = mm(rotVec(w), old); return () => { Re[id as number] = old; }; }
      if (kind === 2) { const s0 = Sf.get(id as string)!; const old = s0[c]!; s0[c] = old + h; return () => { s0[c] = old; }; }
      if (kind === 3) { const old = objR.get(id as string)!; const w: V3 = [0, 0, 0]; w[c] = h; objR.set(id as string, mm(rotVec(w), old)); return () => { objR.set(id as string, old); }; }
      if (kind === 5) { const q = par.get(id as number)!; const old = q[c]!; q[c] = old + h; return () => { q[c] = old; }; }
      const s0 = objS.get(id as string)!; const old = s0[c]!; s0[c] = old + h; return () => { s0[c] = old; };
    };
    const apply = (dx: Float64Array) => {
      const rot = new Map<string, V3>();
      dx.forEach((v, u) => {
        const [kind, id, c] = U[u]!;
        if (kind === 1 || kind === 3) { const key = `${kind}:${id}`; if (!rot.has(key)) rot.set(key, [0, 0, 0]); rot.get(key)![c] = v; return; }
        nudge(u, v);
      });
      for (const [key, w] of rot) { const id = key.slice(2); if (key[0] === '1') Re[+id] = mm(rotVec(w), Re[+id]!); else objR.set(id, mm(rotVec(w), objR.get(id)!)); }
    };
    const snapshot = () => {
      const ps = [...par].map(([i, q]) => [i, [...q]] as const), xs = [...act].map(i => [i, [...X.get(i)!]] as const), rs = [...Re], ss = [...Sf].map(([f, s0]) => [f, [...s0]] as const), ors = new Map(objR), oss = [...objS].map(([o, s0]) => [o, [...s0]] as const);
      return () => { for (const [i, q] of ps) par.set(i, [...q] as V3); for (const [i, x] of xs) X.set(i, [...x] as V3); rs.forEach((R, k) => { Re[k] = R; }); for (const [f, s0] of ss) Sf.set(f, [...s0] as V3); for (const [o, R] of ors) objR.set(o, R); for (const [o, s0] of oss) objS.set(o, [...s0] as V3); };
    };
    const energy = () => { let E = 0; for (const tm of terms) { const r = tm.f(); for (let q = 0; q < r.length; q++) E += tm.w[q]! * r[q]! * r[q]!; } return E; };

    const n = U.length;
    const pairs: [number, number][] = []; for (let u = 0; u < n; u++) pairs.push([u, u]);
    for (const tm of terms) for (const p of tm.u) for (const q of tm.u) if (q < p) pairs.push([p, q]);
    const sky = new Skyline(n, pairs);
    const slots = terms.map(tm => tm.u.map(p => tm.u.map(q => sky.slot(p, q))));
    const diag = Int32Array.from({ length: n }, (_, u) => sky.slot(u, u));
    const Hm = new Float64Array(sky.size), work = new Float64Array(sky.size), grad = new Float64Array(n);
    let E = energy(), lam = 1e-9, nu = 2;
    for (let it = 0; it < cfg.iterations; it++) {
      iters++;
      Hm.fill(0); grad.fill(0);
      terms.forEach((tm, ti) => {
        const r0 = tm.f(), m = r0.length, J: number[][] = [];
        for (const u of tm.u) { const h = H0[U[u]![0]]!, undo = nudge(u, h), r1 = tm.f(); undo(); J.push(r1.map((v, q) => (v - r0[q]!) / h)); }
        const sl = slots[ti]!;
        for (let p = 0; p < tm.u.length; p++) {
          const Jp = J[p]!; let gp = 0; for (let q = 0; q < m; q++) gp += tm.w[q]! * Jp[q]! * r0[q]!; grad[tm.u[p]!] += gp;
          for (let p2 = 0; p2 <= p; p2++) { const Jq = J[p2]!; let hpq = 0; for (let q = 0; q < m; q++) hpq += tm.w[q]! * Jp[q]! * Jq[q]!; Hm[sl[p]![p2]!] += hpq; }
        }
      });
      // шаг Левенберга — Марквардта: Гаусс — Ньютон; насколько энергия упала против обещанного линейной моделью —
      // настолько смелее следующий шаг (Нильсен): у крутого изгиба модель обещает больше, чем есть, — шаг осторожнее,
      // и решение не скачет зигзагом по дну оврага. Посчитано — шаг меньше tolerance (поворот — по сдвигу на метре)
      // или энергию уже не снизить
      let accepted = false, step = 0;
      for (let tries = 0; tries < 16 && !accepted; tries++) {
        work.set(Hm); for (let u = 0; u < n; u++) work[diag[u]!] += lam * Hm[diag[u]!]! + 1e-12;
        if (!sky.factor(work)) { lam = Math.max(lam * nu, 1e-6); nu *= 2; continue; }
        const dx = sky.solve(work, grad.map(v => -v));
        let pred = 0; for (let u = 0; u < n; u++) pred += -grad[u]! * dx[u]! + (lam * Hm[diag[u]!]! + 1e-12) * dx[u]! * dx[u]!;
        const restore = snapshot(); apply(dx); const E1 = energy(), rho = pred > 0 ? (E - E1) / pred : -1;
        if (E1 <= E * (1 + 1e-12) + 1e-12 && (rho > 0 || E - E1 >= 0)) {
          accepted = true; E = E1; lam = Math.max(lam * Math.max(1 / 3, 1 - (2 * rho - 1) ** 3), 1e-12); nu = 2;
          step = 0; dx.forEach((v, u) => { const k = U[u]![0]; step = Math.max(step, Math.abs(v) * (k === 0 ? 1 : k === 5 ? (onFace.get(U[u]![1] as number)?.L ?? 1000) : 1000)); });
        } else { restore(); lam = Math.max(lam * nu, 1e-6); nu *= 2; }
      }
      if (!accepted || step < cfg.tolerance) break;
    }
  }
  for (const i of par.keys()) X.set(i, [...posOf(i)] as V3);         // точки на гранях — на своих местах
  const plateR = new Map<string, M3>(), plateS = new Map<string, V3>();
  for (const f of fieldFaces) {
    const C = Z3(); elems.forEach((el, k) => { if (el.face === f.id) for (let q = 0; q < 9; q++) C[q] += el.size * Re[k]![q]!; });
    plateR.set(f.id, nearestRotation(C)); plateS.set(f.id, Sf.get(f.id)!);
  }
  return { X, objR, objS, iters, plateR, plateS };
}
