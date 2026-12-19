/**
 * Пересчёт (каждый Enter): замеры → точные числа → поле → новые положения узлов чертежа.
 *
 * 1. Зависимости. Задающим по оси точки становится то, чем начали мерить (первый по времени), если автор не отметил
 *    иначе (setter). Остальное — проверки. Кольца запрещены (как в Excel): вектор, который замкнул бы кольцо
 *    по точкам или по телам (основа → приклеенное, источник → цель), задающим не становится.
 * 2. Уровни. Координаты — уровень 0. Вектор — на единицу выше вектора, давшего его источник.
 * 3. На каждом уровне: математика (вектор берёт одну координату цели: три координаты источника, две другие координаты
 *    цели — замер или поле — и длина) → поле по ярусам (основы раньше приклеенного, приклеенное основу не тянет).
 * Поле на каждом уровне считается от положения на начало пересчёта со всеми точными числами, известными к этому уровню.
 * 4. Четверти лазера (решение 067): пересчёт не переводит узел через луч — синий, зелёный, горизонт. Числа толкают узел
 *    за луч — он останавливается на луче (держится там, как числом), пересчёт повторяется, пока за луч никто не
 *    уходит. Кого вытолкнуло, тот стоит на луче — от порядка не зависит. Остановленный узел помнит свою сторону (side).
 *    Сторону меняет только рука.
 *    Это правило узлов чертежа; ровный объект подчинится ему телом, когда объекты придут в приложение.
 */
import { buildGraph, FaceDeformer, FIELD, innerAnchorOf, minimalRotation, ObjDeformer, solveDepth, type Deformer, type FieldCfg, type FieldGraph, type GlueTarget } from './field.ts';
import { to2 } from './scene.ts';
import { BEAM_MM, sideOf, type Axis, type Meas, type Scene } from './scene.ts';
import { AXES, solveAxes, type AxesCfg } from './axes.ts';
import { add, dist, dot, mean, mv, scale, type M3, type V3 } from './vec.ts';

export interface Check { meas: string; kind: 'coord' | 'vector'; expected: number; actual: number; diff: number }
export interface Report {
  levels: number;
  setters: string[];
  checks: Check[];
  problems: string[];
  /** Узлы, которые числа толкали за луч: остановлены на нём (067). */
  stops: { node: string; beam: Axis }[];
  iterations: number;
  ms: number;
}

type VecMeas = Extract<Meas, { kind: 'vector' }>;

/** Тела: связные куски граней и линий поля; каждый ровный объект — своё тело. */
export function bodies(sc: Scene, g: FieldGraph): { bodyOf: (node: string) => string; parentBody: Map<string, string>; depth: Map<string, number> } {
  const par = g.verts.map((_, i) => i);
  const find = (i: number): number => { while (par[i] !== i) { par[i] = par[par[i]!]!; i = par[i]!; } return i; };
  for (const [i, m] of g.adj) for (const j of m) if (!g.verts[i]!.obj && !g.verts[j]!.obj) par[find(i)] = find(j);
  const bodyOfVert = (i: number): string => { const v = g.verts[i]!; return v.obj ? `o:${v.obj}` : `b:${find(i)}`; };
  const bodyOf = (node: string): string => bodyOfVert(g.nodeVert.get(node)!);
  const parentBody = new Map<string, string>();
  for (const o of sc.objs.values()) {
    if (!o.attach) continue;
    const p = o.attach.parent;
    if ('obj' in p) parentBody.set(`o:${o.id}`, `o:${p.obj}`);
    else { const f = sc.faces.get(p.face)!; parentBody.set(`o:${o.id}`, f.obj ? `o:${f.obj}` : bodyOf(f.loop[0]!)); }
  }
  const depth = new Map<string, number>();
  const dep = (b: string, seen: Set<string> = new Set()): number => {
    if (depth.has(b)) return depth.get(b)!;
    if (seen.has(b)) throw new Error(`кольцо приклейки через ${b}`);
    seen.add(b); const p = parentBody.get(b); const d = p ? dep(p, seen) + 1 : 0; depth.set(b, d); return d;
  };
  g.verts.forEach((v, i) => dep(v.obj ? `o:${v.obj}` : bodyOfVert(i)));
  return { bodyOf, parentBody, depth };
}

export interface Plan { setters: Set<string>; level: Map<string, number>; problems: string[] }

/** Кто задающий, уровни, запрет колец. */
export function plan(sc: Scene, bodyOf: (n: string) => string, parentBody: Map<string, string>): Plan {
  const problems: string[] = [];
  const owner = new Map<string, string>();               // «узел:ось» → задающий замер
  const setters = new Set<string>();
  const vecs = sc.meas.filter((m): m is VecMeas => m.kind === 'vector' && m.length !== null);
  const level = new Map<string, number>();
  // граф тел: основа → приклеенное, источник → цель
  const bodyEdges = new Map<string, Set<string>>();
  const addEdge = (a: string, b: string) => { if (a === b) return; if (!bodyEdges.has(a)) bodyEdges.set(a, new Set()); bodyEdges.get(a)!.add(b); };
  for (const [child, parent] of parentBody) addEdge(parent, child);
  const reach = (from: string, to: string): boolean => {
    const st = [from]; const seen = new Set<string>();
    while (st.length) { const u = st.pop()!; if (u === to) return true; if (seen.has(u)) continue; seen.add(u); for (const v of bodyEdges.get(u) ?? []) st.push(v); }
    return false;
  };
  // зависимость по точкам: вектор зависит от задающих векторов, пришедших в его источник
  const into = new Map<string, VecMeas[]>();
  const nodeRing = (v: VecMeas): boolean => {
    const st = [v.from]; const seen = new Set<string>();
    while (st.length) { const n = st.pop()!; if (n === v.to) return true; if (seen.has(n)) continue; seen.add(n); for (const w of into.get(n) ?? []) st.push(w.from); }
    return false;
  };
  for (const m of sc.meas) {
    if (m.kind === 'coord') {
      const k = `${m.node}:${m.axis}`;
      if (!owner.has(k)) { owner.set(k, m.id); setters.add(m.id); level.set(m.id, 0); }
      continue;
    }
    if (m.length === null) continue;
    if (m.from === m.to) { problems.push(`вектор ${m.id}: из точки в неё же — не считается`); continue; }
    const k = `${m.to}:${m.axis}`;
    if (m.setter === false) continue;
    const prev = owner.get(k);
    if (prev && m.setter !== true) continue;            // начали мерить другим способом — этот вектор проверка
    const bf = bodyOf(m.from), bt = bodyOf(m.to);
    if (nodeRing(m) || (bf !== bt && reach(bt, bf))) { problems.push(`вектор ${m.id}: замкнул бы кольцо — только проверка`); continue; }
    if (prev) { setters.delete(prev); }
    owner.set(k, m.id); setters.add(m.id);
    if (!into.has(m.to)) into.set(m.to, []); into.get(m.to)!.push(m);
    addEdge(bf, bt);
  }
  // уровни векторов
  const lv = (v: VecMeas, seen: Set<string> = new Set()): number => {
    if (level.has(v.id)) return level.get(v.id)!;
    if (seen.has(v.id)) return 1; seen.add(v.id);
    const up = (into.get(v.from) ?? []).filter(w => setters.has(w.id));
    const l = 1 + Math.max(0, ...up.map(w => lv(w, seen)));
    level.set(v.id, l); return l;
  };
  for (const v of vecs) if (setters.has(v.id)) lv(v);
  return { setters, level, problems };
}

/** Вектор берёт координату axis цели: по длине, от источника, в сторону того места, где цель стоит. */
export function vectorTarget(S: V3, T: V3, axis: Axis, L: number): V3 | null {
  let rad = L * L;
  for (let a = 0; a < 3; a++) if (a !== axis) rad -= (T[a]! - S[a]!) ** 2;
  if (rad < 0) return null;
  const out = [...T] as V3; const sgn = T[axis]! - S[axis]! < 0 ? -1 : 1;
  out[axis] = S[axis]! + sgn * Math.sqrt(rad);
  return out;
}

const BEAM_NAME = ['синий', 'зелёный', 'горизонт'];
/** Перешёл луч — ушёл за него дальше этого (мм): буквально, с запасом только на дрожание счёта. */
const CROSS_MM = 1e-3;
const points = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'точка' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'точки' : 'точек'}`;

/**
 * Пересчёт приложения (решение 074): растяжка по осям — каждая ось отдельно и линейно (axes.ts). Экран — система
 * лазера: вид пересчёт не трогает. Пока ровные объекты и векторы не перенесены в растяжку (этапы 5 и 7), чертёж с
 * ними считается прежним полем (solveField).
 */
export function solve(input: Scene, cfg: FieldCfg = FIELD, axes: AxesCfg = AXES): { scene: Scene; report: Report } {
  if (input.objs.size || input.meas.some(m => m.kind === 'vector')) return solveField(input, cfg);
  const t0 = performance.now();
  const side0 = new Map<string, V3>(); for (const n of input.nodes.values()) side0.set(n.id, [sideOf(n, 0), sideOf(n, 1), sideOf(n, 2)]);
  const { bodyOf, parentBody } = bodies(input, buildGraph(input)), pl = plan(input, bodyOf, parentBody);
  const r = solveAxes(input, axes, pl.setters), sc = input.clone();
  for (const [id, p] of r.p) sc.nodes.get(id)!.p.splice(0, 3, ...p);
  const problems = [...pl.problems], numbered = new Set(input.meas.flatMap(m => (m.kind === 'coord' && pl.setters.has(m.id) ? [`${m.axis}:${m.node}`] : [])));
  const by = ([0, 1, 2] as Axis[]).map(b => [b, r.report.stops.filter(x => x.beam === b).length] as const).filter(([, n]) => n);
  if (by.length) problems.push(`упёрлись в луч: ${by.map(([b, n]) => `${BEAM_NAME[b]} — ${points(n)}`).join(', ')} (числа толкали за луч, стоят на нём)`);
  for (const n of sc.nodes.values()) {
    const s = side0.get(n.id)!;
    for (const a of [0, 1, 2] as Axis[]) if (numbered.has(`${a}:${n.id}`) && s[a]! * n.p[a]! < -CROSS_MM) problems.push(`точка ${n.id}: по числам она за лучом «${BEAM_NAME[a]}», на чертеже — с другой стороны`);
    delete n.side; const keep = [0, 1, 2].map(a => (Math.abs(n.p[a]!) <= BEAM_MM ? s[a]! : 0)) as V3;
    if (keep.some(v => v !== 0)) n.side = keep;
  }
  return { scene: sc, report: { levels: 0, setters: [...pl.setters], checks: [], problems, stops: r.report.stops, iterations: 0, ms: performance.now() - t0 } };
}

/** Прежнее поле 071/073 — для ровных объектов и векторов, пока они не перенесены в растяжку, и для старых тестов. */
export function solveField(input: Scene, cfg: FieldCfg = FIELD): { scene: Scene; report: Report } {
  const t0 = performance.now();
  // сторона каждого узла от каждого луча — какой её поставила рука (067)
  // (узлы чертежа; ровный объект — одно тело: остановка по узлу его сплющила бы; его правило — телом, с объектами в
  // приложении, этап 6)
  const side0 = new Map<string, V3>(), objN = new Set([...input.objs.values()].flatMap(o => o.nodes));
  for (const n of input.nodes.values()) if (!objN.has(n.id)) side0.set(n.id, [sideOf(n, 0), sideOf(n, 1), sideOf(n, 2)]);
  type Pass = ReturnType<typeof pass>;
  let iterations = 0;
  const run = (stops: Set<string>): Pass => { const r = pass(input, cfg, stops); iterations += r.iterations; return r; };
  /** Кто перешёл луч: по числам — противоречие (в отчёт); без чисел по этой оси — остановить. */
  const crossed = (r: Pass) => {
    const free: string[] = [], byNumbers: string[] = [];
    for (const n of r.scene.nodes.values()) {
      const s = side0.get(n.id); if (!s) continue;
      for (const a of [0, 1, 2] as Axis[]) if (s[a]! * n.p[a]! < -CROSS_MM) (r.numbered.has(`${a}:${n.id}`) ? byNumbers : free).push(`${a}:${n.id}`);
    }
    return { free, byNumbers };
  };
  const stops = new Set<string>();
  let r = run(stops);
  for (let c = crossed(r); ; c = crossed(r)) {
    const add = c.free.filter(k => !stops.has(k)); if (!add.length) break;
    for (const k of add) stops.add(k); r = run(stops);
  }
  const sc = r.scene, problems = [...r.problems];
  const list = [...stops].map(k => ({ node: k.slice(k.indexOf(':') + 1), beam: Number(k[0]) as Axis }));
  const by = ([0, 1, 2] as Axis[]).map(b => [b, list.filter(x => x.beam === b).length] as const).filter(([, n]) => n);
  if (by.length) problems.push(`упёрлись в луч: ${by.map(([b, n]) => `${BEAM_NAME[b]} — ${points(n)}`).join(', ')} (числа толкали за луч, стоят на нём)`);
  for (const k of crossed(r).byNumbers) problems.push(`точка ${k.slice(k.indexOf(':') + 1)}: по числам она за лучом «${BEAM_NAME[Number(k[0])]}», на чертеже — с другой стороны`);
  // на луче узел помнит сторону, какой её поставила рука
  for (const n of sc.nodes.values()) {
    const s = side0.get(n.id); delete n.side; if (!s) continue;
    const keep = [0, 1, 2].map(a => (Math.abs(n.p[a]!) <= BEAM_MM ? s[a]! : 0)) as V3;
    if (keep.some(v => v !== 0)) n.side = keep;
  }
  return { scene: sc, report: { levels: r.levels, setters: r.setters, checks: r.checks, problems, stops: list, iterations, ms: performance.now() - t0 } };
}

/** Один пересчёт; stops — узлы, остановленные на луче («ось:узел»): держатся там, как числом, если ось не задана числом. */
function pass(input: Scene, cfg: FieldCfg, stops: Set<string>) {
  const sc = input.clone();
  const g = buildGraph(sc);
  const { bodyOf, parentBody, depth } = bodies(sc, g);
  const pl = plan(sc, bodyOf, parentBody);
  const problems = [...pl.problems];
  const vidx = (n: string) => g.nodeVert.get(n)!;
  const vertDepth = g.verts.map(v => (v.obj ? depth.get(`o:${v.obj}`) ?? 0 : 0));
  const maxDepth = Math.max(0, ...vertDepth);
  const pins = new Map<number, (number | undefined)[]>();
  const pin = (n: string, a: number, v: number) => { const i = vidx(n); if (!pins.has(i)) pins.set(i, [undefined, undefined, undefined]); pins.get(i)![a] = v; };
  /** Оси, заданные числами («ось:узел»): их луч не останавливает. */
  const numbered = new Set<string>();
  const pinN = (n: string, a: number, v: number) => { pin(n, a, v); numbered.add(`${a}:${n}`); };
  for (const m of sc.meas) if (m.kind === 'coord' && pl.setters.has(m.id)) pinN(m.node, m.axis, m.value);
  for (const k of stops) { const n = k.slice(k.indexOf(':') + 1), a = Number(k[0]); if (sc.nodes.has(n) && pins.get(vidx(n))?.[a] === undefined) pin(n, a, 0); }
  const vecs = sc.meas.filter((m): m is VecMeas => m.kind === 'vector' && pl.setters.has(m.id));
  const maxLevel = Math.max(0, ...vecs.map(v => pl.level.get(v.id) ?? 1));

  let X = new Map<number, V3>(); g.verts.forEach((v, i) => X.set(i, [...v.p0] as V3));
  let iterations = 0;
  const cur = (n: string): V3 => X.get(vidx(n))!;

  for (let k = 0; k <= maxLevel; k++) {
    if (k > 0) {
      for (const v of vecs.filter(v => pl.level.get(v.id) === k)) {
        const S = cur(v.from), T = cur(v.to);
        const T1 = vectorTarget(S, T, v.axis, v.length!);
        if (!T1) { problems.push(`вектор ${v.id}: длина ${v.length} короче расстояния по двум другим осям — не сходится`); continue; }
        for (let a = 0; a < 3; a++) { if (pins.get(vidx(v.from))?.[a] === undefined) pinN(v.from, a, S[a]!); pinN(v.to, a, T1[a]!); }
      }
    }
    // поле по ярусам
    const next = new Map<number, V3>();
    const deformers = new Map<string, Deformer>();
    for (let d = 0; d <= maxDepth; d++) {
      const active = g.verts.map((_, i) => i).filter(i => vertDepth[i] === d);
      if (!active.length) continue;
      const glue: GlueTarget[] = []; const parentR = new Map<string, M3>();
      for (const o of sc.objs.values()) {
        if (!o.attach || (depth.get(`o:${o.id}`) ?? 0) !== d) continue;
        const gt = glueTarget(sc, g, o.id, deformers, cfg);
        if (gt) { glue.push(gt); if (o.turn === 'parent') parentR.set(o.id, gt.R); }
      }
      const fixed = new Map<number, V3>(); for (const [i, x] of next) fixed.set(i, x);
      const res = solveDepth(g, sc, cfg, active, X, fixed, pins, glue, parentR);
      iterations += res.iters;
      for (const [i, x] of res.X) next.set(i, x);
      // деформации яруса — для приклеенного следующего яруса
      const pos = (i: number): V3 => next.get(i) ?? g.verts[i]!.p0;
      for (const f of g.faces.values()) {
        if (f.obj || !res.plateR.has(f.id)) continue;
        deformers.set(`f:${f.id}`, new FaceDeformer(g, f, pos, res.plateR.get(f.id)!, res.plateS.get(f.id)!));
      }
      for (const [oid, R] of res.objR) {
        const ci = g.objCenter.get(oid)!; const o = sc.objs.get(oid)!;
        for (const fid of o.faces) deformers.set(`f:${fid}`, new ObjDeformer(g.verts[ci]!.p0, res.X.get(ci)!, R, o.axes, res.objS.get(oid)!, g.faces.get(fid), g));
      }
    }
    X = next;
  }

  // проверки: невзятые векторы и перебитые координаты
  const checks: Check[] = [];
  for (const m of sc.meas) {
    if (pl.setters.has(m.id)) continue;
    if (m.kind === 'vector' && m.length !== null) { const d = dist(cur(m.from), cur(m.to)); checks.push({ meas: m.id, kind: 'vector', expected: m.length, actual: d, diff: m.length - d }); }
    if (m.kind === 'coord') { const a = cur(m.node)[m.axis]!; checks.push({ meas: m.id, kind: 'coord', expected: m.value, actual: a, diff: m.value - a }); }
  }
  for (const n of sc.nodes.values()) n.p = [...cur(n.id)] as V3;
  return { scene: sc, levels: maxLevel, setters: [...pl.setters], checks, problems, iterations, numbered };
}

/**
 * Цель приклейки: объект держит расстояние до ближнего края основы по её горизонтали и до низа (или верха — у
 * приклеенного к потолку) по её вертикали (у горизонтальной основы — до ближних краёв по обеим осям); по нормали —
 * прилегает к поверхности под собой. Поворот — наклон основы под объектом, кратчайшим путём (в плоскости основы
 * объект не крутится: вертикали остаются вертикалями).
 */
function glueTarget(sc: Scene, g: FieldGraph, oid: string, deformers: Map<string, Deformer>, cfg: FieldCfg): GlueTarget | null {
  const o = sc.objs.get(oid)!; if (!o.attach) return null;
  const contactFace = sc.faces.get(o.faces[{ back: 0, bottom: 4, top: 5 }[o.attach.contact]]!)!;
  const contact = contactFace.loop.map(n => g.nodeVert.get(n)!);
  const pc = mean(contact.map(i => g.verts[i]!.p0));
  const p = o.attach.parent;
  const face = 'face' in p ? p.face : sc.objs.get(p.obj)!.faces[{ back: 1, bottom: 5, top: 4 }[o.attach.contact]]!;
  const def = deformers.get(`f:${face}`); const fi = g.faces.get(face);
  if (!def || !fi) return null;
  const at = def.at(pc);
  const Rf = minimalRotation(fi.fr.n, mv(at.R, fi.fr.n));
  const dirs = [mv(Rf, fi.fr.t1), mv(Rf, fi.fr.t2), mv(Rf, fi.fr.n)];
  const touch = [false, fi.vertical && o.attach.contact !== 'back', true];
  if (cfg.anchor !== 'edges' || !def.edgePoint) return { obj: oid, contact, target: at.x, R: Rf, dirs, touch };
  const an = innerAnchorOf(to2(fi.fr, pc), fi.cornerPoly, fi.vertical, o.attach.contact);
  const T1 = mv(Rf, fi.fr.t1), T2 = mv(Rf, fi.fr.t2), N = mv(Rf, fi.fr.n);
  // по каждой оси основы — прежнее расстояние до своей опоры; нет опоры — как ведёт поверхность под объектом
  const c1 = an.h1 ? dot(def.edgePoint(an.h1), T1) - an.h1.s : dot(at.x, T1);
  const c2 = an.h2 ? dot(def.edgePoint(an.h2), T2) - an.h2.s : dot(at.x, T2);
  const target = add(add(scale(T1, c1), scale(T2, c2)), scale(N, dot(at.x, N)));
  return { obj: oid, contact, target, R: Rf, dirs, touch };
}
