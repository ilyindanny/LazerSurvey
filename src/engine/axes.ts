// Растяжка по осям — поле приложения (решения 074, 083; модель, стенд и вопросы — research/021-axes).
//
// Лазер неподвижен: чертёж живёт в системе лазера, экран — тоже. Каждое число — расстояние от луча по одной оси,
// и каждая ось считается отдельно, линейно: Δ_a(узел) — насколько узел сдвинется по оси a. Число по ширине меняет
// только ширины; что нарисовано, как нарисовано, так и стоит, пока числа не заставят; лишние координаты не трогаются.
//
// По оси a чертёж — сетка пружин (лапласиан):
//  - ребро без протяжённости по a — жёсткое: всё, что так связано, едет целиком. С протяжённостью хоть в долю
//    миллиметра — уже вдоль, со своей долей;
//  - ребро вдоль оси — тянется: пружина 1/(длина по a). Между замеренными местами — растяжка пропорционально,
//    за крайним замеренным — едет как оно (низ ведёт: вертикаль ниже замеренной точки стоит под ней; квартира за
//    отодвинутой стеной едет целиком);
//  - луч — неподвижный разрез: ребро, пересекающее луч, закреплено в точке пересечения, точка на луче — на нём (луч
//    её видит: это как число 0); поэтому по другую сторону луча ничего не двигается. Точка, которую упор остановил на
//    луче (067), помнит сторону: числа отпустили — отходит туда, толкают дальше — снова упирается;
//  - числа — точно; кусок без чисел и без связей с ними стоит, как нарисован (отдельная колонна);
//  - грань держат её углы и её замеренные точки. Грань ближе к поперечной оси (нормаль ближе к оси, чем к плоскости;
//    как цвет вектора — по тому, к чему ближе) — плита, одно целое с ними (замер точки на стене тянет стену); ближе к
//    продольной — срезы: замеренная точка грани, вдоль которой идёт ось (угол, точка на ребре, точка на стене), держит всю
//    поперечину грани через себя — на стене по ширине вертикаль, по высоте горизонталь. Срез идёт дальше по граням с
//    общим ребром — через всю комнату: что за ним и свободно, едет целиком, между ним и лучом (или другим числом) —
//    тянется. Точка на линии — точка линии: делит её;
//  - точка на грани без своих чисел (и у её куска их нет) — розетка, контур, задние углы кубика — едет за гранью:
//    доли по углам полосы грани между соседними срезами (луч — тоже срез; у грани поперёк оси — весь обход), и грань
//    не держит. Остальное у куска, стоящего на грани (перед кубика, дно ниши), едет за этими точками по тем же
//    правилам. Кусок со своими числами едет по ним, грань не трогает;
//  - ровный объект — одно тело: по каждой оси едет целиком (его повороты и приклейка — этап 7).
import { SAME_MM, faceFrame, inPolygon, sideOf, to2, type Axis, type Scene } from './scene.ts';
import { mvc, triangulate } from './surface.ts';
import type { V3 } from './vec.ts';

export interface AxesCfg { iters: number }
export const AXES: AxesCfg = { iters: 20 };

/** Чертёж для растяжки: узлы по номерам (положения — на начало пересчёта); грань — обход, её точки и треугольники через
 *  них; свободные линии — не рёбра граней и не рёбра ровных объектов. */
function graphOf(sc: Scene) {
  const ids = [...sc.nodes.keys()], nodeVert = new Map(ids.map((id, i) => [id, i] as const));
  const verts = ids.map(id => ({ node: id, p0: [...sc.p(id)] as V3 }));
  const faces = [...sc.faces.values()].map(f => {
    const fr = faceFrame(f.loop.map(n => sc.p(n))), loop = f.loop.map(n => nodeVert.get(n)!);
    const inner = f.obj ? [] : f.inner.filter(n => nodeVert.has(n)).map(n => nodeVert.get(n)!), all = [...loop, ...inner];
    const tris = triangulate(loop.map(i => to2(fr, verts[i]!.p0)), inner.map(i => to2(fr, verts[i]!.p0))).map(t => t.map(k => all[k]!) as [number, number, number]);
    return { id: f.id, obj: f.obj, fr, loop, inner, tris };
  });
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`), covered = new Set<string>();
  for (const f of sc.faces.values()) f.loop.forEach((n, k) => covered.add(key(n, f.loop[(k + 1) % f.loop.length]!)));
  const objLines = new Set([...sc.objs.values()].flatMap(o => o.lines));
  const freeLines = [...sc.lines.values()].filter(l => !covered.has(key(l.a, l.b)) && !objLines.has(l.id)).map(l => ({ a: nodeVert.get(l.a)!, b: nodeVert.get(l.b)! }));
  return { verts, nodeVert, faces, freeLines };
}

/** Вектор для растяжки: от узла к узлу, ось, длина; level — порядок (источник задан векторами младших уровней). */
export interface AxesVector { id: string; from: string; to: string; axis: Axis; length: number; level: number }

/**
 * Решение по осям: новые положения узлов (сцена не меняется). setters — какие координаты задают (по умолчанию все; у
 * одной оси точки — первая); vectors — задающие векторы (этап 5): вектор даёт цели одну ось — от источника, по длине и
 * двум другим осям, с той стороны, где цель стоит (как координату); источник при этом стоит — цель его не тянет.
 * Другие оси нужны вектору готовыми, поэтому оси решаются по кругу, пока не сойдутся (у прямого вектора — сразу).
 * stops — узлы, остановленные на луче (067); short — векторы короче расстояния по двум другим осям.
 */
export function solveAxes(sc: Scene, cfg: AxesCfg = AXES, setters?: Set<string>, vectors: AxesVector[] = []): { p: Map<string, V3>; report: { stops: { node: string; beam: Axis }[]; short: string[] } } {
  const g = graphOf(sc), N = g.verts.length, p0 = (i: number) => g.verts[i]!.p0, side = (i: number, a: Axis) => sideOf(sc.nodes.get(g.verts[i]!.node)!, a);
  const coords = [0, 1, 2].map(() => new Map<number, number>());
  for (const m of sc.meas) if (m.kind === 'coord' && (setters ? setters.has(m.id) : true)) { const i = g.nodeVert.get(m.node); if (i !== undefined && (setters || !coords[m.axis]!.has(i))) coords[m.axis]!.set(i, m.value); }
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

  /** Одна ось с закреплёнными узлами pin (узел → координата): сдвиги узлов и кто упёрся в луч. */
  const solveAxis = (a: Axis, pin: Map<number, number>): { d: number[]; stops: number[] } => {
    // точки срезов на рёбрах граней — номера N… (срезы — в заголовке файла)
    const Q: { p: V3; i: number; j: number }[] = [];
    const at = (i: number): V3 => (i < N ? p0(i) : Q[i - N]!.p);
    const isThing = (i: number): boolean => (i < N ? thing(i) : isThing(Q[i - N]!.i) && isThing(Q[i - N]!.j));
    const pinned = (i: number) => (i < N ? pin.get(i) : undefined);
    const E: { i: number; j: number; w: number; rigid: boolean; vert: boolean }[] = []; const seen = new Set<string>();
    const edge = (i: number, j: number): void => {
      if (i === j) return;
      const k = i < j ? `${i}|${j}` : `${j}|${i}`; if (seen.has(k)) return; seen.add(k);
      const pi = at(i), pj = at(j), u = [0, 1, 2].map(q => pj[q]! - pi[q]!), L = Math.hypot(u[0]!, u[1]!, u[2]!); if (L < 1e-9) return;
      const vert = a < 2 && Math.hypot(u[0]!, u[1]!) < SAME_MM;
      if (Math.abs(u[a]!) < SAME_MM) E.push({ i, j, w: 1 / L, rigid: true, vert });
      else E.push({ i, j, w: 1 / Math.abs(u[a]!), rigid: false, vert: false });
    };
    const perp = new Set<string>(), along: typeof g.faces = [];
    // грань поперёк оси — все её углы на одном уровне по оси
    // грань ближе к поперечной этой оси (нормаль ближе к оси, чем к плоскости) — плита: её точки с ней одно целое;
    // ближе к продольной — тянется срезами (как цвет вектора — по тому, к чему ближе)
    for (const f of g.faces) { if (f.obj) continue; if (Math.abs(f.fr.n[a]!) >= Math.SQRT1_2) perp.add(f.id); else along.push(f); }
    const ek = (i: number, j: number) => (i < j ? `${i}|${j}` : `${j}|${i}`), x0 = (i: number) => p0(i)[a]!;
    // уровни срезов: у грани — её замеренные точки (углы, точки на рёбрах, свои точки внутри) и луч; дальше — по общим рёбрам
    const levels: number[] = [], lvOf = (x: number) => { let k = levels.findIndex(v => Math.abs(v - x) <= SAME_MM); if (k < 0) { levels.push(x); k = levels.length - 1; } return k; };
    const mine = (f: typeof g.faces[number]) => [...f.loop, ...f.inner.filter(i => !(thing(i) && tf(i) !== tf(f.loop[0]!)))];
    const lv = new Map(along.map(f => [f.id, new Set<number>()] as const)), byEdge = new Map<string, typeof along>();
    for (const f of along) {
      f.loop.forEach((i, k) => { const key = ek(i, f.loop[(k + 1) % f.loop.length]!); if (!byEdge.has(key)) byEdge.set(key, []); byEdge.get(key)!.push(f); });
      for (const i of mine(f)) if (pin.has(i)) lv.get(f.id)!.add(lvOf(x0(i)));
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
    for (const [x, o] of on) { const k = `${o.from}|${o.to}`; if (!split.has(k)) split.set(k, []); split.get(k)!.push(x); }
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
    for (const f of g.faces) {
      if (f.obj) continue;
      for (let k = 0; k < f.loop.length; k++) chain(f.loop[k]!, f.loop[(k + 1) % f.loop.length]!);
      if (perp.has(f.id)) for (const [x, y, z] of f.tris) { edge(x, y); edge(y, z); edge(z, x); }
    }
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
    // точки на грани, у куска которых по этой оси нет своих чисел (розетка, контур, задние углы кубика), едут за
    // гранью — доли по углам её полосы между соседними срезами (луч — тоже срез; у грани поперёк оси — весь обход)
    // и грань не держат; замеренная стоит по числу и тянет грань
    const ownPiece = new Set<number>(); for (const i of pin.keys()) ownPiece.add(tf(i));
    const fol = new Map<number, [number, number][]>(), folFace = new Map<number, Set<number>>();
    for (const f of [...along, ...g.faces.filter(h => !h.obj && perp.has(h.id))]) {
      if (!rings.has(f.id)) rings.set(f.id, f.loop.flatMap((i, k) => onEdge(i, f.loop[(k + 1) % f.loop.length]!).slice(0, -1)));
      if (!lv.has(f.id)) lv.set(f.id, new Set());
      const ring = rings.get(f.id)!, rx = ring.map(i => at(i)[a]!), L = [...lv.get(f.id)!].map(k => levels[k]!);
      const inFace = new Set([...ring, ...f.inner]);
      for (const i of f.inner) {
        if (pinned(i) !== undefined || Math.abs(x0(i)) < SAME_MM) continue;
        if (ownPiece.has(tf(i))) continue;                                 // кусок со своим числом по этой оси едет по нему
        const x = x0(i), lo = Math.max(Math.min(...rx), ...L.filter(v => v <= x + SAME_MM)), hi = Math.min(Math.max(...rx), ...L.filter(v => v > x + SAME_MM));
        let who = ring.filter((_, k) => rx[k]! >= lo - SAME_MM && rx[k]! <= hi + SAME_MM); if (who.length < 3) who = ring;
        const w = mvc(who.map(v => to2(f.fr, at(v))), to2(f.fr, p0(i)));
        fol.set(i, who.map((v, k) => [v, w[k]!] as [number, number])); folFace.set(i, inFace);
      }
    }
    // ведомая точка стену не держит: её рёбра внутри своей грани — не пружины
    for (let k = E.length - 1; k >= 0; k--) { const e = E[k]!; if (folFace.get(e.i)?.has(e.j) || folFace.get(e.j)?.has(e.i)) E.splice(k, 1); }
    // жёсткие куски: связанное рёбрами поперёк оси. Кусок, у которого числа (и луч) не тянут в разные стороны, —
    // одно неизвестное: едет целиком ровно, без долей миллиметра. Иначе он гнётся между числами, но его вертикали
    // (по b и g), не растянутые числами, — тоже одно неизвестное: стена стоит прямо
    // точка, которую числа увели бы за луч, останавливается на нём (067): держится там, как числом
    const stops = new Set<number>(), d = new Array<number>(NN).fill(0);
    for (let pass = 0; pass < 8; pass++) {
    const fixedOf = (i: number): number | undefined => { const v = pinned(i); if (v !== undefined) return v - at(i)[a]!; if (stops.has(i)) return -at(i)[a]!; return Math.abs(at(i)[a]!) < SAME_MM && (i >= N || side(i, a) === 0) ? 0 : undefined; };   // на луче — на нём; помнит сторону — её держит упор
    const groups = (use: (e: typeof E[number]) => boolean) => {
      const pr = [...Array(NN).keys()], f = (x: number): number => (pr[x] === x ? x : (pr[x] = f(pr[x]!)));
      for (const e of E) if (use(e)) pr[f(e.i)] = f(e.j);
      const vals = new Map<number, Set<number>>();
      for (let i = 0; i < NN; i++) { const v = fixedOf(i); if (v === undefined) continue; const r = f(i); if (!vals.has(r)) vals.set(r, new Set()); vals.get(r)!.add(Math.round(v * 1e9) / 1e9); }
      return { f, calm: (i: number) => (vals.get(f(i))?.size ?? 0) <= 1 };
    };
    const rig = groups(e => e.rigid), ver = groups(e => e.rigid && e.vert);
    const varOf = new Array<number>(NN); let nv = 0; const key = new Map<string, number>();
    for (let i = 0; i < NN; i++) {
      const k = rig.calm(i) ? `r${rig.f(i)}` : ver.calm(i) ? `v${ver.f(i)}` : `n${i}`;
      if (!key.has(k)) key.set(k, nv++); varOf[i] = key.get(k)!;
    }
    const nodesOf = new Map<number, number[]>(); for (let i = 0; i < NN; i++) { const u = varOf[i]!; if (!nodesOf.has(u)) nodesOf.set(u, []); nodesOf.get(u)!.push(i); }
    const isThingVar = (u: number) => nodesOf.get(u)!.every(isThing);
    // пружины между неизвестными; пересекающие луч — к нулю в точке пересечения
    type S = { u: number; v: number; w: number; light: boolean } | { u: number; w: number; zero: true; light: boolean };
    const springs: S[] = [];
    for (const e of E) {
      const u = varOf[e.i]!, v = varOf[e.j]!; if (u === v) continue;
      const ai = at(e.i)[a]!, aj = at(e.j)[a]!, light = !e.rigid && isThing(e.i) && isThing(e.j);
      if (ai * aj < 0 && Math.abs(ai) >= SAME_MM && Math.abs(aj) >= SAME_MM) { const t = ai / (ai - aj); springs.push({ u, w: e.w / t, zero: true, light }, { u: v, w: e.w / (1 - t), zero: true, light }); }
      else springs.push({ u, v, w: e.w, light });
    }
    const X = new Array(nv).fill(0); d.fill(0);
    const target = (i: number) => fol.get(i)!.reduce((s0, [c, w]) => s0 + d[c]! * w, 0);
    // два прохода: оболочка (предметы её не тянут), потом предметы — с оболочкой на месте
    let rounds = 0;
    for (const phase of [0, 1]) {
      const act = springs.filter(sp => phase === 1 || !sp.light);
      const vpar = [...Array(nv).keys()], vf = (x: number): number => (vpar[x] === x ? x : (vpar[x] = vf(vpar[x]!)));
      for (const sp of act) if (!('zero' in sp)) vpar[vf(sp.u)] = vf(sp.v);
      const parts = new Map<number, number[]>(); for (let u = 0; u < nv; u++) { const r = vf(u); if (!parts.has(r)) parts.set(r, []); parts.get(r)!.push(u); }
      for (let it = 0; it < cfg.iters; it++, rounds++) {
        let change = 0;
        for (const vs of parts.values()) {
          if (phase === 1 && !vs.some(isThingVar)) continue;
          // закреплено: числа, точки на луче; во втором проходе — оболочка, как решена; у куска без своих чисел —
          // ещё его точки на гранях (едут за гранью)
          const fx = new Map<number, number>(); let own = false;
          for (const u of vs) {
            if (phase === 1 && !isThingVar(u)) { fx.set(u, X[u]); continue; }
            for (const i of nodesOf.get(u)!) { const v = fixedOf(i); if (v !== undefined) { fx.set(u, v); if (pinned(i) !== undefined) own = true; } }
          }
          if (!own) for (const u of vs) { if (fx.has(u)) continue; const ts = nodesOf.get(u)!.filter(i => fol.has(i)).map(target); if (ts.length) fx.set(u, ts.reduce((x, y) => x + y, 0) / ts.length); }
          const free = vs.filter(u => !fx.has(u)), col = new Map(free.map((u, k) => [u, k])), n = free.length;
          for (const [u, v] of fx) X[u] = v;
          if (!n) continue;
          const inPart = new Set(vs), M = new Array(n * n).fill(0), b = new Array(n).fill(0); let anchored = fx.size > 0;
          for (const sp of act) {
            if (!inPart.has(sp.u)) continue;
            const cu = col.get(sp.u);
            if ('zero' in sp) { anchored = true; if (cu !== undefined) M[cu * n + cu] += sp.w; continue; }
            const cv = col.get(sp.v);
            if (cu !== undefined) M[cu * n + cu] += sp.w; if (cv !== undefined) M[cv * n + cv] += sp.w;
            if (cu !== undefined && cv !== undefined) { M[cu * n + cv] -= sp.w; M[cv * n + cu] -= sp.w; }
            else if (cu !== undefined) b[cu] += sp.w * fx.get(sp.v)!; else if (cv !== undefined) b[cv] += sp.w * fx.get(sp.u)!;
          }
          if (!anchored) { for (const u of free) X[u] = 0; continue; }                     // кусок без чисел — стоит
          const x = dense(M, b, n); free.forEach((u, k) => { X[u] = x[k]!; });
        }
        for (let i = 0; i < NN; i++) { const v = Math.abs(X[varOf[i]!]) < 1e-9 ? 0 : X[varOf[i]!]; change = Math.max(change, Math.abs(v - d[i]!)); d[i] = v; }
        if (change < 1e-9) break;
      }
    }
    const add: number[] = [];
    for (let i = 0; i < N; i++) { const sd = side(i, a); if (pinned(i) === undefined && !stops.has(i) && sd !== 0 && sd * (p0(i)[a]! + d[i]!) < 0) add.push(i); }
    if (!add.length) break;
    for (const i of add) stops.add(i); d.fill(0);
    }
    return { d: d.slice(0, N), stops: [...stops] };
  };

  // оси по кругу: вектор берёт у цели свою ось по длине и двум другим осям, какие они вышли; источник решён без цели
  // (младшие уровни раньше) и стоит; у прямых векторов (поперёк — ноль) хватает одного круга
  const P = g.verts.map(v => [...v.p0] as V3), stopsBy = [0, 1, 2].map(() => [] as number[]), short = new Set<string>();
  const vecs = vectors.map(v => ({ ...v, s: g.nodeVert.get(v.from)!, t: g.nodeVert.get(v.to)! })).filter(v => v.s !== undefined && v.t !== undefined);
  for (let round = 0; round < (vecs.length ? 4 : 1); round++) {
    short.clear();
    for (const a of [2, 0, 1] as Axis[]) {
      const pin = new Map(coords[a]!), mine = vecs.filter(v => v.axis === a).sort((x, y) => x.level - y.level);
      for (const lv of [...new Set(mine.map(v => v.level))]) {
        const { d } = solveAxis(a, pin);
        for (const v of mine.filter(x => x.level === lv)) {
          const S = P[v.s]!, T = P[v.t]!, xs = p0(v.s)[a]! + d[v.s]!;
          let rad = v.length * v.length; for (const b of [0, 1, 2]) if (b !== a) rad -= (T[b]! - S[b]!) ** 2;
          if (rad < 0) { short.add(v.id); continue; }
          const sg = p0(v.t)[a]! - p0(v.s)[a]! < 0 ? -1 : 1;
          pin.set(v.s, xs); pin.set(v.t, xs + sg * Math.sqrt(rad));
        }
      }
      const r = solveAxis(a, pin); stopsBy[a] = r.stops;
      g.verts.forEach((_, i) => { P[i]![a] = p0(i)[a]! + r.d[i]!; });
    }
  }
  const out = new Map<string, V3>(); g.verts.forEach((v, i) => out.set(v.node, P[i]!));
  const stops = ([0, 1, 2] as Axis[]).flatMap(a => stopsBy[a]!.map(i => ({ node: g.verts[i]!.node, beam: a })));
  return { p: out, report: { stops, short: [...short] } };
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
