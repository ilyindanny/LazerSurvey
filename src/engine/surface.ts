// Поверхность грани и что на ней (решение 074). Одна для всех: экран, выбор, прилипание, лучи, DXF, растяжка.
//
// Грань — её углы и её точки: точка на стене — точка стены. Плоская грань (углы в одной плоскости и все её точки в
// ней) — сам обход по углам. Гнутая (углы не в одной плоскости или её точку числа увели из плоскости углов) —
// треугольники через углы и все её точки: поверхность проходит через каждую свою точку, оторванной точки не бывает.
//
// Рука двигает углы грани — что на ней нарисовано, стоит на своём месте на грани (вдоль и вверх — как нарисовано) и
// едет за гранью только поперёк неё: доли сдвигов углов поперёк грани (средние значения, как в растяжке по осям).
// Предмет, стоящий на грани своими точками (контур, кубик), — так же, каждый узел по своему месту: кубик остаётся
// целым. Стену опустили — линия на ней стоит; стену развернули на плане — точки на ней едут вглубь вместе с ней.
import { SAME_MM, faceFrame, flatness, inPolygon, to2, type Face, type Scene } from './scene.ts';
import { add, dot, norm, scale, sub, type V3 } from './vec.ts';

/** Средние значения (mean value coordinates) точки q в многоугольнике P: веса углов, сумма 1. */
export function mvc(P: [number, number][], q: [number, number]): number[] {
  const n = P.length, w = new Array(n).fill(0);
  const d = P.map(p => [p[0] - q[0], p[1] - q[1]] as [number, number]), r = d.map(v => Math.hypot(v[0], v[1]));
  for (let i = 0; i < n; i++) if (r[i]! < 1e-9) { w[i] = 1; return w; }
  const tan = (i: number) => { const j = (i + 1) % n, a = d[i]!, b = d[j]!; return Math.tan(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) / 2); };
  let s = 0;
  for (let i = 0; i < n; i++) { w[i] = (tan((i + n - 1) % n) + tan(i)) / r[i]!; s += w[i]; }
  return Math.abs(s) > 1e-12 ? w.map(v => v / s) : w;
}

/**
 * Форма грани — её углы: точки обхода, лежащие на прямой между соседями (точка на кромке: к стене пришла линия), формы
 * не меняют и в грань DXF не идут — стена остаётся одним четырёхугольником; линии у такой точки делятся, как в чертеже.
 */
export function corners(sc: Scene, loop: string[]): string[] {
  let L = [...loop];
  for (let changed = true; changed && L.length > 3;) {
    changed = false;
    for (let i = 0; i < L.length && L.length > 3; i++) {
      const a = sc.p(L[(i - 1 + L.length) % L.length]!), p = sc.p(L[i]!), b = sc.p(L[(i + 1) % L.length]!), u = sub(b, a), L2 = dot(u, u);
      const t = L2 > 1e-12 ? dot(sub(p, a), u) / L2 : -1;
      if (t > 0 && t < 1 && norm(sub(p, add(a, scale(u, t)))) <= SAME_MM) { L.splice(i, 1); changed = true; break; }
    }
  }
  return L;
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

/** Поверхность грани: ids — узлы (первые n — углы формы), tris — треугольники по индексам ids; flat — плоская. */
export interface Surface { flat: boolean; ids: string[]; n: number; tris: [number, number, number][] }

/** Поверхность грани (без узла skip — так проверяют, лежит ли он на ней сам по себе). */
export function faceSurface(sc: Scene, f: Face, skip?: string): Surface {
  const shape = corners(sc, f.loop), Pc = shape.map(id => sc.p(id)), fr = faceFrame(Pc), n = shape.length;
  const inner = f.inner.filter(id => id !== skip && sc.nodes.has(id) && !shape.includes(id));
  const flat = flatness(Pc) <= SAME_MM && inner.every(id => Math.abs(dot(sub(sc.p(id), fr.o), fr.n)) <= SAME_MM);
  const ids = flat ? shape : [...shape, ...inner];
  return { flat, ids, n, tris: triangulate(ids.slice(0, n).map(id => to2(fr, sc.p(id))), ids.slice(n).map(id => to2(fr, sc.p(id)))) };
}
/** Куски поверхности для рисования и выбора: плоская — один многоугольник по углам, гнутая — её треугольники. at —
 *  где узел (по умолчанию в чертеже; экран даёт координаты вида). */
export function surfacePieces(sc: Scene, f: Face, at: (id: string) => V3 = id => sc.p(id)): V3[][] {
  const s = faceSurface(sc, f);
  return s.flat ? [s.ids.map(at)] : s.tris.map(t => t.map(i => at(s.ids[i]!)));
}

/** Проверка «лежит на грани»: внутри обхода (кромка — тоже) и не дальше SAME_MM от её поверхности без узла skip.
 *  Поверхность строится один раз — проверять можно много точек. */
export function surfaceTest(sc: Scene, f: Face, skip?: string): (p: V3) => boolean {
  const P = f.loop.map(id => sc.p(id)), fr = faceFrame(P), P2 = P.map(v => to2(fr, v));
  const s = faceSurface(sc, f, skip), V = s.ids.map(id => sc.p(id));
  const planes = s.flat ? [] : s.tris.map(([a, b, c]) => { const T = [V[a]!, V[b]!, V[c]!], ft = faceFrame(T); return { ft, T2: T.map(v => to2(ft, v)) }; });
  const flat = s.flat ? faceFrame(V) : null;
  return (p: V3) => {
    if (!inPolygon(to2(fr, p), P2)) return false;
    if (flat) return Math.abs(dot(sub(p, flat.o), flat.n)) <= SAME_MM;
    return planes.some(({ ft, T2 }) => { const q = to2(ft, p); return (inPolygon(q, T2) || T2.some((v, k) => onSeg(q, v, T2[(k + 1) % 3]!))) && Math.abs(dot(sub(p, ft.o), ft.n)) <= SAME_MM; });
  };
}
const onSeg = (q: [number, number], a: [number, number], b: [number, number]): boolean => {
  const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey; if (L2 < 1e-12) return false;
  const t = ((q[0] - a[0]) * ex + (q[1] - a[1]) * ey) / L2; return t >= -1e-9 && t <= 1 + 1e-9 && Math.hypot(a[0] + t * ex - q[0], a[1] + t * ey - q[1]) <= 1e-6;
};
/** Отступ точки от плоскости грани (по её углам), со знаком. */
export function offsetFrom(sc: Scene, f: Face, p: V3): number { const fr = faceFrame(f.loop.map(id => sc.p(id))); return dot(sub(p, fr.o), fr.n); }

/**
 * Рука двигает узлы moving: точки граней, у которых двигается угол, и предметы, стоящие на них своими точками, едут за
 * гранью по одной оси — той, поперёк которой грань стоит (к которой ближе её нормаль); две другие координаты держат
 * (084). Место по этой оси — с грани: доли её углов по месту точки в двух других осях; точка, которую рука не отводила
 * от грани, встаёт на неё, отведённая (купол, перед кубика) — держит свой отступ. Ответ — «поставить по углам»: звать
 * после каждого сдвига руки. Замеренные оси узлов держат числа (moveNode); связи «на линии» остаются.
 */
export function followOf(sc: Scene, moving: Iterable<string>): () => void {
  const M = new Set(moving), taken = new Set(M);
  // куски: связанное обходами граней, линиями и точками на линиях
  const up = new Map<string, string>(), find = (x: string): string => { const r = up.get(x); if (r === undefined || r === x) return x; const t = find(r); up.set(x, t); return t; };
  const join = (a: string, b: string) => { const x = find(a), y = find(b); if (x !== y) up.set(x, y); };
  for (const f of sc.faces.values()) f.loop.forEach((id, k) => join(id, f.loop[(k + 1) % f.loop.length]!));
  for (const l of sc.lines.values()) join(l.a, l.b);
  for (const r of sc.rels) if (r.kind === 'on') { join(r.a, r.from); join(r.a, r.to); }
  const piece = new Map<string, string[]>(); for (const id of sc.nodes.keys()) { const r = find(id); if (!piece.has(r)) piece.set(r, []); piece.get(r)!.push(id); }
  const objN = new Set([...sc.objs.values()].flatMap(o => o.nodes));
  // ось, поперёк которой стоит грань (к которой ближе её нормаль, 084): по ней точка и едет, две другие держит
  const rules: { id: string; loop: string[]; a: number; ax: [number, number]; off: number }[] = [];
  const two = (a: number) => [0, 1, 2].filter(k => k !== a) as [number, number], at2 = (p: V3, ax: [number, number]): [number, number] => [p[ax[0]]!, p[ax[1]]!];
  const onWall = (loop: string[], a: number, ax: [number, number], p: V3) => { const w = mvc(loop.map(c => at2(sc.p(c), ax)), at2(p, ax)); return loop.reduce((t, c, k) => t + w[k]! * sc.p(c)[a]!, 0); };
  for (const f of sc.faces.values()) {
    if (f.obj || !f.loop.some(id => M.has(id))) continue;
    const n = faceFrame(f.loop.map(id => sc.p(id))).n, a = [0, 1, 2].reduce((b, k) => (Math.abs(n[k]!) > Math.abs(n[b]!) ? k : b), 0), ax = two(a), own = find(f.loop[0]!);
    // отступ от грани по этой оси: у точки, которую рука не отводила, — ноль (стоит на грани и встанет на неё снова)
    const follow = (id: string) => {
      if (taken.has(id) || objN.has(id) || !sc.nodes.has(id)) return; taken.add(id);
      const p = sc.p(id); let off = p[a]! - onWall(f.loop, a, ax, p); if (Math.abs(off) <= SAME_MM) off = 0;
      rules.push({ id, loop: f.loop, a, ax, off });
    };
    for (const id of f.inner) follow(id);
    for (const id of f.inner) {                                     // предмет на грани — весь, если рука его не взяла
      const r = find(id); if (r === own) continue; const ns = piece.get(r) ?? [];
      if (!ns.some(n => M.has(n))) ns.forEach(follow);
    }
  }
  return () => {
    for (let pass = 0; pass < 2; pass++) for (const r of rules) {    // угол грани сам может ехать за другой гранью
      const p = sc.p(r.id), v = onWall(r.loop, r.a, r.ax, p) + r.off;
      if (Math.abs(v - p[r.a]!) > 1e-9) { const to = [...p] as V3; to[r.a] = v; sc.moveNode(r.id, to, true); }
    }
  };
}

