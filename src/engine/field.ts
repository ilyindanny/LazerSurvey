/**
 * Поле: как едет то, что не измерено. Неизвестные — только узлы чертежа (и центры ровных объектов).
 *
 * Грань — «плита»: один поворот и растяжение вдоль своих двух осей на всю грань. Её форму держат углы грани
 * (узлы, где обход поворачивает): рёбра между углами стараются остаться такими, как были, повёрнутыми и растянутыми
 * вместе с плитой (цена cfg.face). Растяжение стоит мало (cfg.stretch), поворот чуть дороже сдвига (cfg.turn),
 * соседние по ребру плиты поворачиваются вместе (cfg.corner) — угол между стенами держится, а растяжению это не мешает.
 *
 * Точки на грани — не углы:
 *  - точка внутри грани касается грани: по нормали она и грань держат друг друга (грань ломается по точке или
 *    встаёт по ней), а вдоль грани точка скользит: своё место держит от ближнего края по горизонтали и от низа
 *    (как приклеенный объект), грань за собой вдоль не тянет;
 *  - точка на ребре (поставлена на линию) держит расстояние от ближнего конца вдоль линии и вдоль неё скользит;
 *    поперёк линии ребро идёт через неё.
 * Ровный объект — одно тело: центр, поворот, три размера вдоль своих осей (держит размер с ценой cfg.size).
 *
 * Решение — чередование: локальный шаг (поворот и растяжение каждой плиты, поворот и размеры объектов),
 * глобальный шаг (одна разреженная система на все оси; матрица от поворотов не зависит и раскладывается один раз —
 * члены «по направлению» берут направление по чертежу, поправка на поворот идёт в правую часть).
 */
import { faceFrame, to2, type Scene } from './scene.ts';
import { SkylineCholesky, SymBuilder } from './sparse.ts';
import { add, addOuter, cols, cross, dist, dot, I3, mean, mm, mtv, mv, nearestRotation, norm, rotVec, scale, sub, unit, Z3, type M3, type V3 } from './vec.ts';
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

/** Точка на ребре грани (поставлена на линию from → to): на прямой; вдоль неё держит расстояние d от ближнего конца. */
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
 * Триангуляция многоугольника (отсечение ушей — годится и для невыпуклых) с точками внутри
 * (каждая делит содержащий её треугольник, потом рёбра перебрасываются по Делоне).
 */
export function triangulate(poly: [number, number][], inner: [number, number][]): [number, number, number][] {
  const n = poly.length; const pts = [...poly, ...inner];
  const area2 = (a: number, b: number, c: number) => (pts[b]![0] - pts[a]![0]) * (pts[c]![1] - pts[a]![1]) - (pts[c]![0] - pts[a]![0]) * (pts[b]![1] - pts[a]![1]);
  let ccw = 0; for (let i = 0; i < n; i++) { const a = poly[i]!, b = poly[(i + 1) % n]!; ccw += a[0] * b[1] - b[0] * a[1]; }
  const idx = [...Array(n).keys()]; if (ccw < 0) idx.reverse();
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
  for (let pass = 0; pass < 20; pass++) {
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
 * Цены поворота и сдвига почти нулевые — только чтобы выбрать, когда чисел мало: поворот дороже сдвига.
 * yawOnly — поворот только вокруг вертикали (лазер самовыравнивающийся: стены и пол не наклоняются как целое).
 */
export function rigidFit(P: V3[], pins: { k: number; a: number; v: number }[], scale0: number, yawOnly = false): { R: M3; t: V3 } {
  let R = I3(); let t: V3 = [0, 0, 0];
  if (!pins.length) return { R, t };
  const step = Math.max(1, Math.floor(P.length / 64)); const Q = P.filter((_, i) => i % step === 0);
  const c = mean(Q);
  const epsMove = 1e-12 / Q.length, epsRot = 1e-6 * scale0 * scale0;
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
  const posOf = (i: number): V3 => fixed.get(i) ?? X.get(i)!;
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

  // 1. Начальное положение тела — самое простое объяснение его чисел: сдвиг и поворот вокруг вертикали, если числа
  //    их объясняют без заметного остатка; иначе сдвиг по тем осям, где числа согласованы. От него отсчитывается
  //    «стоять на месте».
  {
    const par = new Map<number, number>(); const find = (i: number): number => { let r = i; while (par.get(r) !== r) r = par.get(r)!; return r; };
    for (const i of active) if (!g.verts[i]!.obj) par.set(i, i);
    for (const i of par.keys()) for (const j of g.adj.get(i) ?? []) if (par.has(j)) par.set(find(i), find(j));
    const groups = new Map<number, number[]>(); for (const i of par.keys()) { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r)!.push(i); }
    for (const ids of groups.values()) {
      const sum: V3 = [0, 0, 0], cnt: V3 = [0, 0, 0];
      for (const i of ids) for (let a = 0; a < 3; a++) { const v = pinned(i, a); if (v !== undefined && firm(i, a)) { sum[a] += v - g.verts[i]!.p0[a]!; cnt[a]++; } }
      // по оси, где числа между собой не согласованы (деформация), тело не сдвигается
      const spread = [0, 1, 2].map(a => { const d: number[] = []; for (const i of ids) { const v = pinned(i, a); if (v !== undefined && firm(i, a)) d.push(v - g.verts[i]!.p0[a]!); } return d.length ? Math.max(...d) - Math.min(...d) : 0; });
      const t: V3 = [0, 1, 2].map(a => (cnt[a]! && spread[a]! <= cfg.hint ? sum[a]! / cnt[a]! : 0)) as V3;
      for (const i of ids) X.set(i, add(g.verts[i]!.p0, t));
      // поворот вокруг вертикали — если горизонтальные числа тела его требуют и с ним согласованы
      const P = ids.map(i => g.verts[i]!.p0); const hor: { k: number; a: number; v: number }[] = [];
      ids.forEach((i, k) => { for (const a of [0, 1]) { const v = pinned(i, a); if (v !== undefined && firm(i, a)) hor.push({ k, a, v }); } });
      if (hor.length >= 2) {
        const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
        for (const p of P) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a]!, p[a]!); hi[a] = Math.max(hi[a]!, p[a]!); }
        const fit = rigidFit(P, hor, Math.max(1, dist(lo, hi)), true);
        const r = Math.max(...hor.map(({ k, a, v }) => Math.abs(add(mv(fit.R, P[k]!), fit.t)[a]! - v)));
        const dlt = Math.max(...hor.map(({ k, a, v }) => Math.abs(P[k]![a]! + t[a]! - v)));
        if (r <= cfg.hint + 0.1 * dlt) ids.forEach((i, k) => { const x = add(mv(fit.R, P[k]!), fit.t); X.set(i, [x[0], x[1], P[k]![2] + t[2]]); });
      }
    }
  }
  // ровный объект: сдвиг по своим согласованным числам, а где их нет — к месту приклейки
  for (const oid of objs) {
    const o = sc.objs.get(oid)!; const ids = [...o.nodes.map(n => g.nodeVert.get(n)!), g.objCenter.get(oid)!];
    const gt = glue.find(x => x.obj === oid); const pc0 = gt ? mean(gt.contact.map(i => g.verts[i]!.p0)) : null;
    const t: V3 = [0, 1, 2].map(a => {
      const d: number[] = []; for (const i of ids) { const v = pinned(i, a); if (v !== undefined) d.push(v - g.verts[i]!.p0[a]!); }
      if (d.length && Math.max(...d) - Math.min(...d) <= cfg.hint) return d.reduce((s0, v) => s0 + v, 0) / d.length;
      return !d.length && gt && pc0 ? gt.target[a]! - pc0[a]! : 0;
    }) as V3;
    for (const i of ids) X.set(i, add(g.verts[i]!.p0, t));
  }
  const X0 = new Map<number, V3>(); for (const i of active) X0.set(i, [...X.get(i)!] as V3);
  for (const i of active) { for (let a = 0; a < 3; a++) { const v = pinned(i, a); if (v !== undefined) X.get(i)![a] = v; } }

  // 2. Плиты: грани поля (форма — по углам) и свободные линии
  type Plate = { id: string; edges: [number, number, number][]; U: M3 };
  const plates: Plate[] = [];
  for (const f of fieldFaces) {
    const es = new Map<string, [number, number, number]>();
    for (const [a, b, c] of f.cornerTris) for (const [p, q] of [[a, b], [b, c], [c, a]] as [number, number][]) es.set(p < q ? `${p},${q}` : `${q},${p}`, [p, q, cfg.face]);
    if (!f.cornerTris.length) for (let k = 0; k + 1 < f.corners.length; k++) es.set(`${k}`, [f.corners[k]!, f.corners[k + 1]!, cfg.face]);
    plates.push({ id: f.id, edges: [...es.values()], U: cols(f.fr.t1, f.fr.t2, f.fr.n) });
  }
  for (const l of g.freeLines) {
    if (!(A.has(l.a) || A.has(l.b)) || !has(l.a) || !has(l.b)) continue;
    const d = unit(sub(g.verts[l.b]!.p0, g.verts[l.a]!.p0)); const o = unit(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    plates.push({ id: `line:${l.id}`, edges: [[l.a, l.b, cfg.line]], U: cols(d, o, cross(d, o)) });
  }
  const plateIds = new Set(plates.map(p => p.id));
  const plateTrc = new Map<string, number>();
  for (const pl of plates) plateTrc.set(pl.id, pl.edges.reduce((s0, [i, j, w]) => { const e = sub(g.verts[j]!.p0, g.verts[i]!.p0); return s0 + w * dot(e, e); }, 0));
  const Rp = new Map<string, M3>(); const Sp = new Map<string, V3>();
  // Что требуют собственные горизонтальные числа плиты (b, g): сдвиг и поворот вокруг вертикали (лазер
  // самовыравнивающийся: стены и пол как целое не наклоняются). Берётся, только если числа это объясняют без заметного
  // остатка; иначе это деформация.
  //  - поворот вокруг вертикали — если он числами определён (есть плечо) и согласован: к нему плита тянется (cfg.turn);
  //  - согласованные числа плита несёт целиком: углы держат прежнее положение относительно замеренной точки по оси
  //    замера, с нынешним поворотом и растяжением плиты (cfg.follow) — стена едет за своей точкой, не мешая повороту.
  const Rhint = new Map<string, M3 | null>(); const follow: Term[] = []; const hintPts = new Map<string, number[]>();
  for (const pl of plates) {
    const f = g.faces.get(pl.id);
    const ids = f ? [...new Set([...f.loop, ...f.tris.flat()])] : [...new Set(pl.edges.flatMap(([i, j]) => [i, j]))];
    const P = ids.map(i => g.verts[i]!.p0); const pp: { k: number; a: number; v: number }[] = [];
    ids.forEach((i, k) => { for (let a = 0; a < 3; a++) { const v = pinned(i, a); if (v !== undefined && firm(i, a)) pp.push({ k, a, v }); } });
    let R: M3 | null = null;
    const hor = pp.filter(x => x.a < 2);
    let horOk = false;
    if (hor.length) {
      const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
      for (const p of P) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a]!, p[a]!); hi[a] = Math.max(hi[a]!, p[a]!); }
      const fit = rigidFit(P, hor, Math.max(1, dist(lo, hi)), true);
      const r = Math.max(...hor.map(({ k, a, v }) => Math.abs(add(mv(fit.R, P[k]!), fit.t)[a]! - v)));
      const sh = [0, 1].map(a => { const q = hor.filter(x => x.a === a); return q.length ? q.reduce((s0, x) => s0 + x.v - P[x.k]![a]!, 0) / q.length : 0; });
      const dlt = Math.max(...hor.map(({ k, a, v }) => Math.abs(P[k]![a]! + sh[a]! - v)));
      horOk = r <= cfg.hint + 0.1 * dlt;
      // плечо для поворота: разброс «рычагов» по каждой оси после вычета сдвига
      const c = mean(hor.map(x => P[x.k]!)); let lever = 0;
      for (const a of [0, 1]) {
        const arms = hor.filter(x => x.a === a).map(x => (a === 0 ? -(P[x.k]![1] - c[1]) : P[x.k]![0] - c[0]));
        if (arms.length) { const m = arms.reduce((s0, v) => s0 + v, 0) / arms.length; lever += arms.reduce((s0, v) => s0 + (v - m) ** 2, 0); }
      }
      if (horOk && lever > 100 * 100) { R = fit.R; hintPts.set(pl.id, [...new Set(hor.map(x => ids[x.k]!))]); }
    }
    // по высоте плита за своими числами целиком не ходит: стены стоят на полу, числа у потолка их вытягивают
    // точка, которая скользит по грани, держит грань только по нормали: грань проходит через неё
    const doneSlide = new Set<number>();
    for (const x of hor) {
      if (!horOk) continue;
      const ip = ids[x.k]!; const cs = f ? f.corners : ids; const U = pl.U;
      if (f && slideOf.has(ip)) {
        if (doneSlide.has(ip)) continue; doneSlide.add(ip); const n0 = f.fr.n;
        for (const cn of cs) {
          if (!A.has(cn)) continue; const e = sub(g.verts[cn]!.p0, g.verts[ip]!.p0);
          follow.push({ v: [cn, ip], c: [1, -1], w: cfg.follow, d: n0, rhs: () => {
            const R = Rp.get(pl.id)!; return dot(n0, scaleIn(U, Sp.get(pl.id)!, e)) + dot(sub(n0, mv(R, n0)), sub(posOf(cn), posOf(ip)));
          } });
        }
        continue;
      }
      for (const cn of cs) {
        if (cn === ip || !A.has(cn)) continue; const e = sub(g.verts[cn]!.p0, g.verts[ip]!.p0);
        follow.push({ v: [cn, ip], c: [1, -1], w: cfg.follow, axes: [x.a], rhs: a => mv(Rp.get(pl.id)!, scaleIn(U, Sp.get(pl.id)!, e))[a]! });
      }
    }
    Rhint.set(pl.id, R); Rp.set(pl.id, R ?? I3()); Sp.set(pl.id, [1, 1, 1]);
  }

  // 3. Члены энергии
  const terms: Term[] = [...follow];
  // рёбра плиты: по горизонтали — полная цена; по высоте у стены — мягко (cfg.tall: стена тянется вверх-вниз, не таща пол),
  // у пола и потолка — полная (не наклоняются). Поворот плиты только вокруг вертикали — высота остаётся осью h.
  for (const pl of plates) {
    const nh = pl.U[8]; const wh = nh * nh + (1 - nh * nh) * cfg.tall;
    for (const [i, j, w] of pl.edges) {
      const e = sub(g.verts[j]!.p0, g.verts[i]!.p0);
      const rhs = (a: number) => mv(Rp.get(pl.id)!, scaleIn(pl.U, Sp.get(pl.id)!, e))[a]!;
      terms.push({ v: [j, i], c: [1, -1], w, axes: [0, 1], rhs });
      terms.push({ v: [j, i], c: [1, -1], w: w * wh, axes: [2], rhs });
    }
  }
  for (const f of fieldFaces) {
    const U = cols(f.fr.t1, f.fr.t2, f.fr.n); const done = new Set<string>();
    // рёбра треугольников к точкам на грани держат только поперёк скольжения (по нормали; у точки на ребре — и поперёк линии)
    for (const [a, b, c] of f.tris) for (const [i, j] of [[a, b], [b, c], [c, a]] as [number, number][]) {
      const k = i < j ? `${i},${j}` : `${j},${i}`; if (done.has(k)) continue; done.add(k);
      if (!f.slide.has(i) && !f.slide.has(j)) continue;          // угол — угол: форму держит плита
      const dirs = holdDirs([...(f.slide.get(i) ?? []), ...(f.slide.get(j) ?? [])]);
      if (!dirs || !dirs.length) continue;
      const e = sub(g.verts[j]!.p0, g.verts[i]!.p0);
      for (const d0 of dirs) terms.push({ v: [j, i], c: [1, -1], w: cfg.touch, d: d0, rhs: () => {
        // нужно (R·d0)·(x_j − x_i) = d0·(S·e); в матрице стоит d0 — поправка на поворот в правой части
        const R = Rp.get(f.id)!, S = Sp.get(f.id)!; const dR = mv(R, d0);
        return dot(d0, scaleIn(U, S, e)) + dot(sub(d0, dR), sub(posOf(j), posOf(i)));
      } });
    }
    // своё место точки внутри грани: от ближнего края по горизонтали грани и от низа. Только пока точка вдоль этого
    // направления не замерена — замеренная точка вдоль грани стоит по числу и края не тянет.
    for (const [i, an] of f.innerAnchor) {
      if (!A.has(i)) continue;
      for (const [h, t0] of [[an.h1, f.fr.t1], [an.h2, f.fr.t2]] as [RayHit | null, V3][]) {
        if (!h || measuredAlong(i, t0)) continue;
        const ck = f.corners[h.k]!, ck1 = f.corners[(h.k + 1) % f.corners.length]!; if (!has(ck) || !has(ck1)) continue;
        // нужно: T·(x_i − x_края) = −s, T = R·t0 — нынешняя ось грани; в матрице t0, поправка на поворот справа
        terms.push({ v: [i, ck, ck1], c: [1, -(1 - h.tau), -h.tau], w: cfg.place, d: t0, rhs: () => {
          const T = mv(Rp.get(f.id)!, t0); const r = sub(posOf(i), add(scale(posOf(ck), 1 - h.tau), scale(posOf(ck1), h.tau)));
          return -h.s + dot(sub(t0, T), r);
        } });
      }
    }
  }
  for (const i of active) {
    if (g.verts[i]!.center) continue; const x0 = X0.get(i)!;
    terms.push({ v: [i], c: [1], w: cfg.rest, rhs: a => x0[a]! });
  }
  const objR = new Map<string, M3>(); const objS = new Map<string, V3>();
  for (const oid of objs) {
    const o = sc.objs.get(oid)!; const c = g.objCenter.get(oid)!; const c0 = g.verts[c]!.p0;
    objR.set(oid, parentR.get(oid) ?? I3()); objS.set(oid, [1, 1, 1]);
    for (const n of o.nodes) {
      const i = g.nodeVert.get(n)!; const r = sub(g.verts[i]!.p0, c0);
      terms.push({ v: [i, c], c: [1, -1], w: cfg.object, rhs: a => mv(objR.get(oid)!, scaleIn(o.axes, objS.get(oid)!, r))[a]! });
    }
  }
  for (const gt of glue) {
    const k = 1 / gt.contact.length; const nodes = sc.objs.get(gt.obj)!.nodes.map(n => g.nodeVert.get(n)!);
    for (const [k2, d] of gt.dirs.entries()) {
      if (!gt.touch[k2] && nodes.some(i => measuredAlong(i, d))) continue;     // место замерено — стоит по числу
      terms.push({ v: gt.contact, c: gt.contact.map(() => k), w: cfg.glue, d, rhs: () => dot(d, gt.target) });
    }
  }
  // точки на рёбрах граней: поперёк линии — на прямой (точка и линия держат друг друга), вдоль — своё место от ближнего
  // конца, пока точка вдоль линии не замерена. Направления — по чертежу, поправка на поворот линии — в правой части.
  for (const [i, ep] of g.edgePts) {
    if (!A.has(i) || !has(ep.from) || !has(ep.to)) continue;
    const L0 = dist(g.verts[ep.to]!.p0, g.verts[ep.from]!.p0); if (L0 < 1e-9) continue; const t0 = ep.d / L0;
    const cur = () => { const a0 = posOf(ep.from), e = sub(posOf(ep.to), a0); const L = norm(e); const u = L > 1e-9 ? scale(e, 1 / L) : ep.u0; return { a0, e, L, u, R: minimalRotation(ep.u0, u) }; };
    const M = () => sub(sub(posOf(i), scale(posOf(ep.from), 1 - t0)), scale(posOf(ep.to), t0));
    // вдоль линии — прежнее расстояние от ближнего конца, пока точка вдоль линии не замерена
    if (!measuredAlong(i, ep.u0)) terms.push({ v: [i, ep.from, ep.to], c: [1, -(1 - t0), -t0], w: cfg.place, d: ep.u0, rhs: () => {
      const { a0, L, u } = cur(); return dot(ep.u0, M()) - (dot(u, sub(posOf(i), a0)) - Math.min(ep.d, L));
    } });
    const p1 = unit(cross(ep.u0, Math.abs(ep.u0[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])); const p2 = cross(ep.u0, p1);
    for (const w0 of [p1, p2]) terms.push({ v: [i, ep.from, ep.to], c: [1, -(1 - t0), -t0], w: cfg.snap, d: w0, rhs: () => {
      // нужно: w·(x_i − x_from − (d/L)(x_to − x_from)) = 0, w — нынешнее направление; в матрице w0 и доля t0
      const { a0, e, L, R } = cur(); const w = mv(R, w0);
      const r = sub(sub(posOf(i), a0), scale(e, Math.min(ep.d, L) / L));
      return dot(w0, M()) - dot(w, r);
    } });
  }
  const onFace = new Set(g.edgePts.keys());
  for (const r of sc.rels) {
    const ia = g.nodeVert.get(r.a), ib = g.nodeVert.get(r.kind === 'on' ? r.from : r.b);
    if (ia === undefined || ib === undefined || !(A.has(ia) || A.has(ib)) || !has(ia) || !has(ib)) continue;
    if (r.kind === 'on') {
      if (onFace.has(ia)) continue;                                  // точка на ребре грани — своё место держит выше
      // точка на свободной линии: x_a = x_from + (d/L)(x_to − x_from); доля по чертежу — в матрице, поправка — справа
      const ic = g.nodeVert.get(r.to); if (ic === undefined || !has(ic)) continue; const d = r.d;
      const L0 = dist(g.verts[ic]!.p0, g.verts[ib]!.p0); if (L0 < 1e-9) continue; const t0 = d / L0;
      terms.push({ v: [ia, ib, ic], c: [1, -(1 - t0), -t0], w: cfg.snap, rhs: a => {
        const e = sub(posOf(ic), posOf(ib)); const L = norm(e); return L > 1e-9 ? (Math.min(d, L) / L - t0) * e[a]! : 0;
      } });
      continue;
    }
    const d0 = sub(g.verts[ia]!.p0, g.verts[ib]!.p0);
    terms.push({ v: [ia, ib], c: [1, -1], w: cfg.snap, axes: r.kind === 'vertical' ? [0, 1] : [2], rhs: a => d0[a]! });
  }

  // 4. Одна система на все оси: неизвестные — свободные пары (узел, ось). Каждая пара разных ячеек входит один раз.
  const dof = new Map<number, number>(); const dofs: [number, number][] = [];
  for (const i of active) for (let a = 0; a < 3; a++) if (pinned(i, a) === undefined) { dof.set(3 * i + a, dofs.length); dofs.push([i, a]); }
  const sb = new SymBuilder(Math.max(dofs.length, 1));
  const cells = (t: Term, a: number | null): [number, number][] => {
    const out: [number, number][] = [];
    if (t.d) { for (let p = 0; p < t.v.length; p++) for (let b = 0; b < 3; b++) { const k = dof.get(3 * t.v[p]! + b); if (k !== undefined && t.d[b]) out.push([k, t.c[p]! * t.d[b]!]); } }
    else for (let p = 0; p < t.v.length; p++) { const k = dof.get(3 * t.v[p]! + a!); if (k !== undefined) out.push([k, t.c[p]!]); }
    return out;
  };
  const addCells = (w: number, ent: [number, number][]) => { for (const [k1, c1] of ent) for (const [k2, c2] of ent) if (k2 <= k1) sb.add(k1, k2, w * c1 * c2); };
  for (const t of terms) {
    if (t.d) addCells(t.w, cells(t, null));
    else for (let a = 0; a < 3; a++) if (!t.axes || t.axes.includes(a)) addCells(t.w, cells(t, a));
  }
  const chol = dofs.length ? new SkylineCholesky(dofs.length, sb.entries()) : null;

  const flat = (): number[] => dofs.map(([i, a]) => X.get(i)![a]!);
  const hist: { gx: number[]; f: number[] }[] = []; let lastF = Infinity;
  let iters = 0;
  for (; iters < cfg.iterations; iters++) {
    // локальный шаг: поворот плиты — только вокруг вертикали (лазер самовыравнивающийся): свои числа сильнее соседей
    // по стыку, соседи сильнее рёбер; растяжение плиты вдоль её осей — по рёбрам (чередуются)
    for (const pl of plates) {
      let S = Sp.get(pl.id)!; let R = Rp.get(pl.id)!;
      const ys = pl.edges.map(([i, j, w]) => ({ e: sub(g.verts[j]!.p0, g.verts[i]!.p0), y: sub(posOf(j), posOf(i)), w }));
      for (let it = 0; it < 3; it++) {
        const C = Z3(); let trc = 0;
        for (const { e, y, w } of ys) { const es = scaleIn(pl.U, S, e); addOuter(C, y, es, w); trc += w * dot(es, es); }
        for (const nb of g.faceNb.get(pl.id) ?? []) {
          if (!plateIds.has(nb)) continue; const Rn = Rp.get(nb)!; const w = cfg.corner * Math.min(trc, plateTrc.get(nb)!);
          for (let k = 0; k < 9; k++) C[k] += w * Rn[k]!;
        }
        // свой поворот по числам — сильнее соседей; чисел нет — плита стоит, пока соседи не повернут
        // поворот по своим числам — по тому, где замеренные точки грани стоят сейчас (точка на грани могла
        // проскользнуть вдоль неё): лучший поворот вокруг вертикали от их мест по чертежу к нынешним
        const hp = hintPts.get(pl.id); let Rh = Rhint.get(pl.id) ?? null;
        if (hp && hp.length >= 2) {
          const c0 = mean(hp.map(i => g.verts[i]!.p0)), c1 = mean(hp.map(posOf)); let sn = 0, cs = 0;
          for (const i of hp) { const q0 = sub(g.verts[i]!.p0, c0), q1 = sub(posOf(i), c1); sn += q0[0] * q1[1] - q0[1] * q1[0]; cs += q0[0] * q1[0] + q0[1] * q1[1]; }
          const t = Math.atan2(sn, cs); Rh = [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1];
        }
        const b = (Rh ? cfg.turn : cfg.still) * trc; const T = Rh ?? I3();
        for (let k = 0; k < 9; k++) C[k] += b * T[k]!;
        R = yawOf(C);
        const num: V3 = [0, 0, 0], den: V3 = [0, 0, 0];
        for (const { e, y, w } of ys) { const q = mtv(pl.U, e), z = mtv(pl.U, mtv(R, y)); for (let a = 0; a < 2; a++) { num[a] += w * q[a]! * z[a]!; den[a] += w * q[a]! * q[a]!; } }
        // растяжение по вертикали у стены почти бесплатно (как и рёбра по высоте), по горизонтали — cfg.stretch
        S = [0, 1].map(a => { const v = pl.U[6 + a]! ** 2; const st = cfg.stretch * (1 - v + v * cfg.tall); return den[a]! > 1e-9 ? (num[a]! + st * den[a]!) / ((1 + st) * den[a]!) : 1; }).concat([1]) as V3;
      }
      Rp.set(pl.id, R); Sp.set(pl.id, S);
    }
    // локальный шаг: объекты
    for (const oid of objs) {
      const o = sc.objs.get(oid)!; const ci = g.objCenter.get(oid)!; const c0 = g.verts[ci]!.p0; const c1 = X.get(ci)!;
      const U = o.axes; let S = objS.get(oid)!; let R = objR.get(oid)!;
      const ys = o.nodes.map(n => { const i = g.nodeVert.get(n)!; return { r: sub(g.verts[i]!.p0, c0), y: sub(X.get(i)!, c1) }; });
      for (let it = 0; it < 4; it++) {
        if (!parentR.has(oid)) {
          if (o.turn === 'free') {
            const C = Z3(); let trc = 0; for (const { r, y } of ys) { const rs = scaleIn(U, S, r); addOuter(C, y, rs, 1); trc += dot(rs, rs); }
            const b = cfg.objectTurn * trc; C[0] += b; C[4] += b; C[8] += b; R = nearestRotation(C);
          } else if (o.turn === 'yaw') {
            let sn = 0, cs = 0; for (const { r, y } of ys) { const rs = scaleIn(U, S, r); sn += rs[0] * y[1] - rs[1] * y[0]; cs += rs[0] * y[0] + rs[1] * y[1]; }
            const t = Math.atan2(sn, cs + cfg.objectTurn * ys.reduce((s0, { r }) => s0 + r[0] * r[0] + r[1] * r[1], 0));
            R = [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1];
          } else R = I3();
        }
        const num: V3 = [0, 0, 0], den: V3 = [0, 0, 0];
        for (const { r, y } of ys) { const q = mtv(U, r), z = mtv(U, mtv(R, y)); for (let a = 0; a < 3; a++) { num[a] += q[a]! * z[a]!; den[a] += q[a]! * q[a]!; } }
        S = [0, 1, 2].map(a => (den[a]! > 1e-9 ? (num[a]! + cfg.size * den[a]!) / ((1 + cfg.size) * den[a]!) : 1)) as V3;
      }
      objR.set(oid, R); objS.set(oid, S);
    }
    // глобальный шаг
    if (!chol) break;
    const rhs = new Float64Array(dofs.length);
    for (const t of terms) {
      if (t.d) {
        let gEff = t.rhs(0);
        for (let p = 0; p < t.v.length; p++) for (let b = 0; b < 3; b++) if (t.d[b] && !dof.has(3 * t.v[p]! + b)) gEff -= t.c[p]! * t.d[b]! * posOf(t.v[p]!)[b]!;
        for (const [k, cp] of cells(t, null)) rhs[k] += t.w * cp * gEff;
      } else for (let a = 0; a < 3; a++) {
        if (t.axes && !t.axes.includes(a)) continue;
        let gEff = t.rhs(a);
        for (let p = 0; p < t.v.length; p++) if (!dof.has(3 * t.v[p]! + a)) gEff -= t.c[p]! * posOf(t.v[p]!)[a]!;
        for (const [k, cp] of cells(t, a)) rhs[k] += t.w * cp * gEff;
      }
    }
    const gx = Array.from(chol.solve(rhs));
    // ускорение Андерсона: смесь последних шагов неподвижной точки (стандарт для таких чередований)
    const xk = flat(); const f = gx.map((v, k) => v - xk[k]!);
    const fn = Math.sqrt(f.reduce((s0, v) => s0 + v * v, 0));
    let xn = gx;
    if (hist.length && fn > 2 * lastF) hist.length = 0;
    hist.push({ gx, f }); if (hist.length > 6) hist.shift();
    if (hist.length >= 2) {
      const m = hist.length - 1; const dF: number[][] = [], dG: number[][] = [];
      for (let k = 0; k < m; k++) { dF.push(hist[k + 1]!.f.map((v, q) => v - hist[k]!.f[q]!)); dG.push(hist[k + 1]!.gx.map((v, q) => v - hist[k]!.gx[q]!)); }
      const M: number[] = []; const rhs2: number[] = [];
      for (let a = 0; a < m; a++) { rhs2.push(dF[a]!.reduce((s0, v, q) => s0 + v * f[q]!, 0)); for (let b = 0; b < m; b++) M.push(dF[a]!.reduce((s0, v, q) => s0 + v * dF[b]![q]!, 0) + (a === b ? 1e-12 : 0)); }
      const gam = solveDense(M, rhs2, m);
      if (gam.every(Number.isFinite)) xn = gx.map((v, q) => { let r = v; for (let k = 0; k < m; k++) r -= gam[k]! * dG[k]![q]!; return r; });
    }
    lastF = fn;
    dofs.forEach(([i, a], k) => { X.get(i)![a] = xn[k]!; });
    if (fn < cfg.tolerance) { iters++; break; }
  }
  return { X, objR, objS, iters, plateR: Rp, plateS: Sp };
}
