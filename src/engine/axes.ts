// Растяжка по осям — поле приложения (решения 074, 083, 088, 111; модель, стенд и вопросы — research/021-axes).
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
//    как цвет вектора — по тому, к чему ближе) — плита: одна плоскость (111), всё на ней лежит на ней. Её ставят её
//    опоры (числа, луч, то, что на ней уже поставлено); точки без чисел (углы, края примыкающего — балки) — на этой
//    плоскости там, где они сейчас по двум другим осям: стену отвернули и уточнили — всё на ней с ней. Плиту без опор
//    двигают соседи — сдвигом и, где она нарисована наискось, наклоном; ближе к продольной — срезы: замеренная точка грани, вдоль которой идёт ось (угол, точка на ребре, точка на стене), держит всю
//    поперечину грани через себя — на стене по ширине вертикаль, по высоте горизонталь. Срез идёт дальше по граням с
//    общим ребром — через всю комнату: что за ним и свободно, едет целиком, между ним и лучом (или другим числом) —
//    тянется. Точка на линии — точка линии: делит её;
//  - точка на грани без своих чисел (и у её куска их нет) — розетка, контур, задние углы кубика — едет за гранью:
//    доли по углам полосы грани между соседними срезами (луч — тоже срез; у грани поперёк оси — весь обход), и грань
//    не держит. Остальное у куска, стоящего на грани (перед кубика, дно ниши), едет за этими точками по тем же
//    правилам. Кусок со своими числами едет по ним, грань не трогает;
//  - ровный объект — одно тело: по каждой оси едет целиком (его повороты и приклейка — этап 7);
//  - вектор (088) — связь концов: по своей оси цель встаёт от источника как число, поперёк конец, который может
//    скользить, идёт за другим; ведущий ведомым не тянется (решается без него и стоит). Подробно — у solveAxes.
import { SAME_MM, faceFrame, inPolygon, sideOf, to2, type Axis, type Scene } from './scene.ts';
import { mvc } from './surface.ts';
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

/** Опоры поворачивают плоскость плиты только там, где разнесены по ней: от двадцатой доли её размаха (СКО) — на
 *  трёхметровой стене две точки от 30 см друг от друга. Кучка опор плиту не крутит (лишний наклон от неточности замера). */
const SPREAD = 0.05;
/** Разнос опор P по плите (all — её точки): центр и направления, по которым они разнесены: [ex, ey, Σ(разнос²)]. */
function spreadOf(P: [number, number][], all: [number, number][]): { m: [number, number]; dirs: [number, number, number][] } {
  const n = P.length, mx = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of P) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const tr = sxx + syy, df = Math.sqrt((sxx - syy) ** 2 + 4 * sxy * sxy), dirs: [number, number, number][] = [];
  // главные направления разноса: первое — по наибольшему, второе — поперёк него
  let ex = sxy, ey = (tr + df) / 2 - sxx; if (Math.hypot(ex, ey) < 1e-9) { ex = (tr + df) / 2 - syy; ey = sxy; } if (Math.hypot(ex, ey) < 1e-9) { ex = 1; ey = 0; }
  const e = Math.hypot(ex, ey); ex /= e; ey /= e;
  for (const [l, x, y] of [[(tr + df) / 2, ex, ey], [(tr - df) / 2, -ey, ex]] as [number, number, number][]) {
    const t = all.map(([u, v]) => u * x + v * y);
    if (l > n && Math.sqrt(l / n) >= SPREAD * (Math.max(...t) - Math.min(...t))) dirs.push([x, y, l]);   // и не меньше мм
  }
  return { m: [mx, my], dirs };
}
/** Доли точки q на плоскости через опоры P (наименьшие квадраты; по направлению, где опоры не разнесены, — без наклона).
 *  Одна опора — её сдвиг целиком. */
function planeWeights(P: [number, number][], q: [number, number], all: [number, number][]): number[] {
  const { m: [mx, my], dirs } = spreadOf(P, all), qx = q[0] - mx, qy = q[1] - my;
  return P.map(([x, y]) => 1 / P.length + dirs.reduce((s, [ex, ey, l]) => s + ((qx * ex + qy * ey) * ((x - mx) * ex + (y - my) * ey)) / l, 0));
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
   *  сдвиги узлов и кто упёрся в луч. */
  const solveAxis = (a: Axis, pin: Map<number, number>, links: Map<number, Link> = new Map()): { d: number[]; stops: number[] } => {
    if (!pin.size && !links.size) return { d: new Array<number>(N).fill(0), stops: [] };          // по оси без чисел ничего не едет
    const slide = new Set(links.keys());
    // точки срезов на рёбрах граней — номера N… (срезы — в заголовке файла)
    const Q: { p: V3; i: number; j: number }[] = [];
    const at = (i: number): V3 => (i < N ? p0(i) : Q[i - N]!.p);
    const isThing = (i: number): boolean => (i < N ? thing(i) : isThing(Q[i - N]!.i) && isThing(Q[i - N]!.j));
    const pinned = (i: number) => (i < N ? pin.get(i) : undefined);
    const E: { i: number; j: number; w: number; rigid: boolean; vert: boolean }[] = []; const seen = new Set<string>();
    const edge = (i: number, j: number): void => {
      if (i === j || samePlate(i, j)) return;                              // внутри плиты точки держит её плоскость (111)
      const k = i < j ? `${i}|${j}` : `${j}|${i}`; if (seen.has(k)) return; seen.add(k);
      const pi = at(i), pj = at(j), u = [0, 1, 2].map(q => pj[q]! - pi[q]!), L = Math.hypot(u[0]!, u[1]!, u[2]!); if (L < 1e-9) return;
      const vert = a < 2 && Math.hypot(u[0]!, u[1]!) < SAME_MM;
      if (Math.abs(u[a]!) < SAME_MM) E.push({ i, j, w: 1 / L, rigid: true, vert });
      else E.push({ i, j, w: 1 / Math.abs(u[a]!), rigid: false, vert: false });
    };
    const perp = new Set<string>(), along: typeof g.faces = [];
    const plOf = (i: number): number[] => (i < N ? platesOf.get(i) ?? [] : []);          // точка среза на ребре плиты держится рёбрами за её узлы
    const samePlate = (i: number, j: number) => plOf(i).some(k => plOf(j).includes(k));
    // грань поперёк оси — все её углы на одном уровне по оси
    // грань ближе к поперечной этой оси (нормаль ближе к оси, чем к плоскости) — плита: её точки с ней одно целое;
    // ближе к продольной — тянется срезами (как цвет вектора — по тому, к чему ближе)
    for (const f of g.faces) { if (f.obj) continue; if (Math.abs(f.fr.n[a]!) >= Math.SQRT1_2) perp.add(f.id); else along.push(f); }
    // плита (111) — плоскость: грань поперёк оси; соседние грани одной плоскости (общее ребро) — одна плита. Её узлы —
    // обходы и все точки на ней (и точки предметов на ней); по этой оси они встают на плоскость плиты
    const pfs = g.faces.filter(f => !f.obj && perp.has(f.id)), pu = pfs.map((_, k) => k), pr = (x: number): number => (pu[x] === x ? x : (pu[x] = pr(pu[x]!)));
    for (let x = 0; x < pfs.length; x++) for (let y = x + 1; y < pfs.length; y++) {
      const A = pfs[x]!, B = pfs[y]!; if (A.loop.filter(i => B.loop.includes(i)).length < 2) continue;
      if (B.loop.every(i => Math.abs([0, 1, 2].reduce((t, q) => t + (p0(i)[q]! - A.fr.o[q]!) * A.fr.n[q]!, 0)) <= SAME_MM)) pu[pr(x)] = pr(y);
    }
    const plates: { ns: number[]; loops: number[][] }[] = [], byRoot = new Map<number, number>();
    pfs.forEach((f, x) => {
      const r = pr(x); if (!byRoot.has(r)) { byRoot.set(r, plates.length); plates.push({ ns: [], loops: [] }); }
      const P = plates[byRoot.get(r)!]!; P.loops.push(f.loop);
      for (const i of [...f.loop, ...f.inner]) if (!P.ns.includes(i)) P.ns.push(i);
    });
    const platesOf = new Map<number, number[]>(); plates.forEach((P, k) => { for (const i of P.ns) { if (!platesOf.has(i)) platesOf.set(i, []); platesOf.get(i)!.push(k); } });
    const ek = (i: number, j: number) => (i < j ? `${i}|${j}` : `${j}|${i}`), x0 = (i: number) => p0(i)[a]!;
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
    for (const f of g.faces) {
      if (f.obj) continue;
      for (let k = 0; k < f.loop.length; k++) chain(f.loop[k]!, f.loop[(k + 1) % f.loop.length]!);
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
    // точки на грани вдоль оси, у куска которых по этой оси нет своих чисел (розетка, контур, задние углы кубика), едут
    // за гранью — доли по углам её полосы между соседними срезами (луч — тоже срез) — и грань не держат; замеренная стоит
    // по числу и тянет грань (точки на плите — на её плоскости, там своё)
    const ownPiece = new Set<number>(); for (const i of pin.keys()) ownPiece.add(tf(i));
    const fol = new Map<number, [number, number][]>(), folFace = new Map<number, Set<number>>();
    for (const f of along) {
      const ring = rings.get(f.id)!, rx = ring.map(i => at(i)[a]!), L = [...lv.get(f.id)!].map(k => levels[k]!);
      const inFace = new Set([...ring, ...f.inner]), mine3: number[] = [];
      for (const i of f.inner) {
        if (pinned(i) !== undefined || Math.abs(x0(i)) < SAME_MM) continue;
        if (ownPiece.has(tf(i))) continue;                                 // кусок со своим числом по этой оси едет по нему
        const x = x0(i), lo = Math.max(Math.min(...rx), ...L.filter(v => v <= x + SAME_MM)), hi = Math.min(Math.max(...rx), ...L.filter(v => v > x + SAME_MM));
        let who = ring.filter((_, k) => rx[k]! >= lo - SAME_MM && rx[k]! <= hi + SAME_MM); if (who.length < 3) who = ring;
        const w = mvc(who.map(v => to2(f.fr, at(v))), to2(f.fr, p0(i)));          // доли углов полосы по месту точки
        fol.set(i, who.map((v, k) => [v, w[k]!] as [number, number])); folFace.set(i, inFace); mine3.push(i);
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
    // ведомая точка стену не держит: её рёбра внутри своей грани — не пружины; скользящий конец вектора — ничего
    const gone = new Map<number, number[]>();
    for (let k = E.length - 1; k >= 0; k--) {
      const e = E[k]!; if (!(folFace.get(e.i)?.has(e.j) || folFace.get(e.j)?.has(e.i) || slide.has(e.i) || slide.has(e.j))) continue;
      E.splice(k, 1); for (const [x, y] of [[e.i, e.j], [e.j, e.i]] as const) if (slide.has(x) && !slide.has(y)) { if (!gone.has(x)) gone.set(x, []); gone.get(x)!.push(y); }
    }
    // скользящая точка на линии: линия под ней не рвётся — её соседи по линии связаны напрямую
    for (const [i, nb] of gone) {
      const o = on.get(i); if (!o) continue;
      const u = [0, 1, 2].map(q => p0(o.to)[q]! - p0(o.from)[q]!), lu = Math.hypot(u[0]!, u[1]!, u[2]!), t = (x: number) => [0, 1, 2].reduce((z, q) => z + (at(x)[q]! - at(i)[q]!) * u[q]! / lu, 0);
      const off = (x: number) => Math.sqrt(Math.max(0, [0, 1, 2].reduce((z, q) => z + (at(x)[q]! - at(i)[q]!) ** 2, 0) - t(x) ** 2));
      const ln = nb.filter(x => off(x) < 1), lo = ln.filter(x => t(x) < 0).sort((x, y) => t(y) - t(x))[0], hi = ln.filter(x => t(x) > 0).sort((x, y) => t(x) - t(y))[0];
      if (lo !== undefined && hi !== undefined) { seen.delete(lo < hi ? `${lo}|${hi}` : `${hi}|${lo}`); edge(lo, hi); }
    }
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
    // плита — плоскость (111). Плоскость, как нарисована, стоит там, куда её ставят опоры: числа, луч, скользящие концы
    // векторов, точки предметов на чужой грани (едут за ней) и то, что уже поставила соседняя плита. Сдвиг ставит любая
    // опора, наклон — опоры, разнесённые по плите в этом направлении; где не разнесены — наклона нет: плита со своими
    // опорами едет по ним, соседи её не крутят (как кусок со своими числами). Плиту без опор двигают соседи (пружины):
    // сдвиг и наклоны, но наклон — только по направлению, где она нарисована наискось (с протяжённостью по этой оси):
    // нарисованная ровно поперёк так и стоит ровно, как жёсткое ребро. Точки плиты без своего — на её плоскости, в том
    // месте плиты, где они сейчас по двум другим осям (стену отвернули — край балки на ней едет с ней)
    const det = new Set<number>(); for (let i = 0; i < NN; i++) if (fixedOf(i) !== undefined || slide.has(i) || fol.has(i)) det.add(i);
    const key = new Map<string, number>(); let nv = 0; const V = (k: string) => { if (!key.has(k)) key.set(k, nv++); return key.get(k)!; };
    // точка плиты: свой сдвиг от опор (off + доли опор) и неизвестные плиты (неизвестное, доля)
    const pfol = new Map<number, { off: number; w: [number, number][]; free: [number, number][] }>(), tilt = new Map<number, number>();
    const [ob, oc] = ([0, 1, 2] as Axis[]).filter(b => b !== a) as [Axis, Axis], two = (q: V3): [number, number] => [q[ob]!, q[oc]!];
    const cur = (i: number): V3 => [0, 1, 2].map(b => (b === a ? p0(i)[b]! : P[i]![b]!)) as V3, uvc = (i: number) => two(cur(i));
    // плоскость, как нарисована (a = l0 + l1·u + l2·v): по всем точкам плиты, поправленная по её точкам без опор
    const fitPlane = (P: [number, number][], v: number[]) => {
      const w = [[0, 0], [1, 0], [0, 1]].map(q => planeWeights(P, q as [number, number], P)), c = w.map(ws => ws.reduce((t, x, k) => t + x * v[k]!, 0));
      return (q: [number, number]) => c[0]! + (c[1]! - c[0]!) * q[0] + (c[2]! - c[0]!) * q[1];
    };
    const drawnPlane = (ns: number[], fl: number[]) => {
      const all = fitPlane(ns.map(i => two(p0(i))), ns.map(i => p0(i)[a]!)); if (!fl.length) return all;
      const P = fl.map(i => two(p0(i))), e = fl.map(i => p0(i)[a]! - all(two(p0(i))));
      return (q: [number, number]) => all(q) + planeWeights(P, q, ns.map(i => two(p0(i)))).reduce((t, w, k) => t + w * e[k]!, 0);
    };
    const done = new Set<number>();
    for (let more = true; more;) {
      more = false;
      for (let k = 0; k < plates.length; k++) {
        if (done.has(k)) continue; const Pl = plates[k]!;
        // луч режет плиту — линия пересечения стоит на нём (опора, как число)
        const ray: [number, number][] = [];
        for (const lp of Pl.loops) lp.forEach((i, m) => { const j = lp[(m + 1) % lp.length]!, xi = x0(i), xj = x0(j);
          if ((xi < -SAME_MM && xj > SAME_MM) || (xi > SAME_MM && xj < -SAME_MM)) { const t = xi / (xi - xj); ray.push(two([0, 1, 2].map(q => cur(i)[q]! + t * (cur(j)[q]! - cur(i)[q]!)) as V3)); } });
        const dr = Pl.ns.filter(i => det.has(i)); if (!dr.length && !ray.length) continue;
        const L = drawnPlane(Pl.ns, Pl.ns.filter(i => !det.has(i))), lazy = (i: number) => L(uvc(i)) - p0(i)[a]!;
        const sup = [...dr.map(uvc), ...ray], all = Pl.ns.map(uvc);
        for (const f of Pl.ns) {
          if (det.has(f)) continue;
          const w = planeWeights(sup, uvc(f), all);
          pfol.set(f, { off: lazy(f) - dr.reduce((t, c, m) => t + w[m]! * lazy(c), 0) - ray.reduce((t, q, m) => t + w[dr.length + m]! * L(q), 0), w: dr.map((c, m) => [c, w[m]!]), free: [] });
          det.add(f);
        }
        done.add(k); more = true;
      }
    }
    // плиты без опор (с общими точками — вместе): двигают их только соседи
    const rest = plates.map((_, k) => k).filter(k => !done.has(k)), ru = new Map(rest.map(k => [k, k])), rf = (x: number): number => (ru.get(x) === x ? x : rf(ru.get(x)!));
    for (const x of rest) for (const y of rest) if (x < y && plates[x]!.ns.some(i => plates[y]!.ns.includes(i))) ru.set(rf(x), rf(y));
    for (const r of new Set(rest.map(rf))) {
      const ns = [...new Set(rest.filter(k => rf(k) === r).flatMap(k => plates[k]!.ns))], L = drawnPlane(ns, ns);
      // неизвестные: сдвиг и наклоны вокруг середины (доля — на метр), по оси, по которой плита нарисована наискось
      const all = ns.map(uvc), tl: [number, 0 | 1, number][] = [];
      for (const q of [0, 1] as const) {
        const t = all.map(v => v[q]), c = t.reduce((x, y) => x + y, 0) / t.length, slope = L(q ? [0, 1] : [1, 0]) - L([0, 0]);
        if (Math.abs(slope) * (Math.max(...t) - Math.min(...t)) <= SAME_MM) continue;
        const u = V(`p${r}:${q}`); tl.push([u, q, c]); tilt.set(u, t.reduce((x, v) => x + ((v - c) / 1000) ** 2, 0));
      }
      for (const i of ns) pfol.set(i, { off: L(uvc(i)) - L(two(p0(i))), w: [], free: [[V(`p${r}`), 1], ...tl.map(([u, q, c]) => [u, (uvc(i)[q] - c) / 1000] as [number, number])] });
    }
    const ptarget = (i: number) => { const f = pfol.get(i)!; return f.off + f.w.reduce((t, [c, w]) => t + d[c]! * w, 0); };
    // жёсткие куски — без точек, которые ставит плита: плоскость плиты главнее, те рёбра — просто пружины
    const rig = groups(e => e.rigid && !pfol.has(e.i) && !pfol.has(e.j)), ver = groups(e => e.rigid && e.vert && !pfol.has(e.i) && !pfol.has(e.j));
    // неизвестные: у узла — строка (неизвестное, доля); первое — своё
    const row: [number, number][][] = new Array(NN);
    const rowOf = (i: number): [number, number][] => {
      const f = pfol.get(i); if (f) return [[V(`n${i}`), 1], ...f.free];
      return [[V(rig.calm(i) ? `r${rig.f(i)}` : ver.calm(i) ? `v${ver.f(i)}` : `n${i}`), 1]];
    };
    for (let i = 0; i < NN; i++) row[i] = rowOf(i);
    const head = (i: number) => row[i]![0]![0];                                               // своё неизвестное узла
    const nodesOf = new Map<number, number[]>(); for (let i = 0; i < NN; i++) for (const [u] of row[i]!) { if (!nodesOf.has(u)) nodesOf.set(u, []); nodesOf.get(u)!.push(i); }
    const isThingVar = (u: number) => (nodesOf.get(u) ?? []).every(isThing);
    const val = (i: number, X: number[]) => row[i]!.reduce((t, [u, c]) => t + X[u]! * c, 0);
    // пружины: сдвиг узла — его строка; пересекающие луч — к нулю в точке пересечения
    type S = { g: [number, number][]; w: number; light: boolean; zero: boolean };
    const springs: S[] = [];
    const diff = (i: number, j: number): [number, number][] => { const m = new Map<number, number>(); for (const [u, c] of row[i]!) m.set(u, (m.get(u) ?? 0) + c); for (const [u, c] of row[j]!) m.set(u, (m.get(u) ?? 0) - c); return [...m].filter(([, c]) => Math.abs(c) > 1e-15); };
    for (const e of E) {
      const ai = at(e.i)[a]!, aj = at(e.j)[a]!, light = !e.rigid && isThing(e.i) && isThing(e.j);
      if (ai * aj < 0 && Math.abs(ai) >= SAME_MM && Math.abs(aj) >= SAME_MM) { const t = ai / (ai - aj); springs.push({ g: row[e.i]!, w: e.w / t, zero: true, light }, { g: row[e.j]!, w: e.w / (1 - t), zero: true, light }); continue; }
      const g = diff(e.i, e.j); if (g.length) springs.push({ g, w: e.w, zero: false, light });
    }
    const X = new Array(nv).fill(0); d.fill(0);
    const target = (i: number) => fol.get(i)!.reduce((s0, [c, w]) => s0 + d[c]! * w, 0);
    // два прохода: оболочка (предметы её не тянут), потом предметы — с оболочкой на месте
    for (const phase of [0, 1]) {
      const act = springs.filter(sp => phase === 1 || !sp.light);
      const vpar = [...Array(nv).keys()], vf = (x: number): number => (vpar[x] === x ? x : (vpar[x] = vf(vpar[x]!)));
      const link = (us: number[]) => { for (let k = 1; k < us.length; k++) vpar[vf(us[k]!)] = vf(us[0]!); };
      for (const sp of act) if (!sp.zero) link(sp.g.map(([u]) => u));
      for (const r of row) link(r.map(([u]) => u));
      const parts = new Map<number, number[]>(); for (let u = 0; u < nv; u++) { const r = vf(u); if (!parts.has(r)) parts.set(r, []); parts.get(r)!.push(u); }
      for (let it = 0; it < cfg.iters; it++) {
        let change = 0;
        for (const vs of parts.values()) {
          if (phase === 1 && !vs.some(isThingVar)) continue;
          // закреплено: числа, точки на луче; во втором проходе — оболочка, как решена; у куска без своих чисел —
          // ещё его точки на гранях (едут за гранью); скользящий конец вектора — за своим ведущим всегда; точка плиты —
          // на её плоскости
          const fx = new Map<number, number>(); let own = false;
          for (const u of vs) {
            if (phase === 1 && !isThingVar(u)) { fx.set(u, X[u]); continue; }
            for (const i of nodesOf.get(u) ?? []) { const v = fixedOf(i); if (v !== undefined && head(i) === u) { fx.set(u, v); if (pinned(i) !== undefined) own = true; } }
          }
          for (const u of vs) {
            if (fx.has(u)) continue; const ns = (nodesOf.get(u) ?? []).filter(i => head(i) === u), sl = ns.find(i => slide.has(i));
            if (sl !== undefined) { const l = links.get(sl)!; fx.set(u, val(l.lead, X) + l.c - (at(sl)[a]! - at(l.lead)[a]!)); continue; }
            const pf = ns.filter(i => pfol.has(i)); if (pf.length) { fx.set(u, pf.map(ptarget).reduce((x, y) => x + y, 0) / pf.length); continue; }
            if (own) continue; const ts = ns.filter(i => fol.has(i)).map(target); if (ts.length) fx.set(u, ts.reduce((x, y) => x + y, 0) / ts.length);
          }
          const free = vs.filter(u => !fx.has(u)), col = new Map(free.map((u, k) => [u, k])), n = free.length;
          for (const [u, v] of fx) X[u] = v;
          if (!n) continue;
          const inPart = new Set(vs), M = new Array(n * n).fill(0), b = new Array(n).fill(0); let anchored = fx.size > 0;
          for (const sp of act) {
            if (!sp.g.some(([u]) => inPart.has(u))) continue;
            if (sp.zero) anchored = true;
            // w·(g·X)² → по свободным: M += w·g gᵀ, b −= w·g·(закреплённая часть)
            const fixedPart = sp.g.reduce((t, [u, c]) => t + (fx.has(u) ? c * fx.get(u)! : 0), 0);
            const fr = sp.g.filter(([u]) => col.has(u)).map(([u, c]) => [col.get(u)!, c] as [number, number]);
            for (const [p, cp] of fr) { b[p] -= sp.w * cp * fixedPart; for (const [q, cq] of fr) M[p * n + q] += sp.w * cp * cq; }
          }
          for (const [u, w] of tilt) { const c = col.get(u); if (c !== undefined) M[c * n + c] += 1e-12 * Math.max(w, 1e-12); }   // наклона никто не держит — стоит, как нарисован
          if (!anchored) { for (const u of free) X[u] = 0; continue; }                     // кусок без чисел — стоит
          const x = dense(M, b, n); free.forEach((u, k) => { X[u] = x[k]!; });
        }
        for (let i = 0; i < NN; i++) { const x = val(i, X), v = Math.abs(x) < 1e-9 ? 0 : x; change = Math.max(change, Math.abs(v - d[i]!)); d[i] = v; }
        if (change < 1e-9) break;
      }
    }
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
      for (const n of roots) {
        const sk = desc(n); sk.add(n);
        at0.set(n, p0(n)[a]! + solveAxis(a, pins(sk), only(sk)).d[n]!);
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
