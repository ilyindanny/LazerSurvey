/**
 * Пересчёт (каждый Enter, решение 074): замеры → новые положения узлов чертежа. Поле — растяжка по осям (axes.ts):
 * каждая ось отдельно и линейно. Экран — система лазера: вид пересчёт не трогает.
 *
 * 1. Кто задаёт (решения 001, 019, 088). У каждой оси точки один задающий: то, чем начали мерить, — первая по времени
 *    координата или вектор; перехватить нельзя — сначала отпусти (у вектора снять «задаёт», у числа — убрать его).
 *    Вектор задающим не становится, если замкнул бы кольцо (как в Excel): по точкам (цель уже в цепочке, от которой
 *    зависит источник) или по кускам (вектор из куска в кусок и обратно). Остальное — проверки с расхождением.
 * 1а. Вектор (088) даёт цели одну ось: от источника, по длине и двум другим осям, с той стороны, где цель нарисована;
 *    поперёк держит нарисованное направление там, где конец может скользить; ведущий ведомым не тянется. Не
 *    дотягивается — уступает пустая координата; мешают числа — не дотянулся (в отчёт, вектор красный). axes.ts.
 * 2. Четверти лазера (решения 067, 074): луч — неподвижный разрез. Числа толкают узел за луч — он останавливается на
 *    луче (stops) и помнит сторону (side); числа отпустили — отходит на свою сторону. Узел, который числа сами ставят за
 *    луч, — противоречие чертежу: в отчёт, число не трогаем. Сторону меняет только рука.
 */
import { SAME_MM, sideOf, type Axis, type Meas, type Scene } from './scene.ts';
import { AXES, solveAxes, type AxesCfg, type AxesVector } from './axes.ts';
import { carrierOf } from './edit.ts';
import type { V3 } from './vec.ts';

export interface Report {
  /** Задающие замеры. */
  setters: string[];
  problems: string[];
  /** Узлы, которые числа толкали за луч: остановлены на нём (067). */
  stops: { node: string; beam: Axis }[];
  /** Проверочные векторы: длина, какая вышла, расхождение (длина минус вышло). */
  checks: { meas: string; expected: number; actual: number; diff: number }[];
  ms: number;
}

type VecMeas = Extract<Meas, { kind: 'vector' }>;

/** Куски чертежа: связанное обходами граней, линиями и точками на линиях; точка на грани — в куске грани. */
function pieces(sc: Scene): (n: string) => string {
  const up = new Map<string, string>(), find = (x: string): string => { const r = up.get(x); if (r === undefined || r === x) return x; const t = find(r); up.set(x, t); return t; };
  const join = (a: string, b: string) => { const x = find(a), y = find(b); if (x !== y) up.set(x, y); };
  for (const f of sc.faces.values()) { f.loop.forEach((id, k) => join(id, f.loop[(k + 1) % f.loop.length]!)); for (const id of f.inner) join(id, f.loop[0]!); }
  for (const l of sc.lines.values()) join(l.a, l.b);
  for (const r of sc.rels) if (r.kind === 'on') { join(r.a, r.from); join(r.a, r.to); }
  return find;
}

/** Кто задаёт: координаты и векторы по оси точки, запрет колец. */
export function plan(sc: Scene): { setters: Set<string>; vectors: AxesVector[]; problems: string[] } {
  const problems: string[] = [], owner = new Map<string, Meas>(), piece = pieces(sc);
  const into = new Map<string, VecMeas[]>(), edges = new Map<string, Set<string>>();
  const reach = (from: string, to: string): boolean => {
    const st = [from], seen = new Set<string>();
    while (st.length) { const u = st.pop()!; if (u === to) return true; if (seen.has(u)) continue; seen.add(u); for (const v of edges.get(u) ?? []) st.push(v); }
    return false;
  };
  const nodeRing = (v: VecMeas): boolean => {
    const st = [v.from], seen = new Set<string>();
    while (st.length) { const n = st.pop()!; if (n === v.to) return true; if (seen.has(n)) continue; seen.add(n); for (const w of into.get(n) ?? []) st.push(w.from); }
    return false;
  };
  for (const m of sc.meas) {
    if (m.kind === 'coord') { const k = `${m.node}:${m.axis}`; if (!owner.has(k)) owner.set(k, m); continue; }
    if (m.length === null || m.setter === false) continue;
    if (m.from === m.to) { problems.push(`вектор ${m.id}: из точки в неё же — не считается`); continue; }
    const k = `${m.to}:${m.axis}`, prev = owner.get(k);
    if (prev) continue;                // ось точки держит один: кто первый начал мерить; перехватить нельзя — сначала отпусти (088)
    const pf = piece(m.from), pt = piece(m.to);
    if (nodeRing(m) || (pf !== pt && reach(pt, pf))) { problems.push(`вектор ${m.id}: замкнул бы кольцо — только проверка`); continue; }
    owner.set(k, m); if (!into.has(m.to)) into.set(m.to, []); into.get(m.to)!.push(m);
    if (pf !== pt) { if (!edges.has(pf)) edges.set(pf, new Set()); edges.get(pf)!.add(pt); }
  }
  const setters = new Set([...owner.values()].map(m => m.id));
  const vectors = [...owner.values()].filter((m): m is VecMeas => m.kind === 'vector').map(v => ({ id: v.id, from: v.from, to: v.to, axis: v.axis, length: v.length! }));
  return { setters, vectors, problems };
}

const BEAM_NAME = ['синий', 'зелёный', 'горизонт'];
const points = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'точка' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'точки' : 'точек'}`;

/** Пересчёт: новый чертёж (входной не меняется — отмена это прежний чертёж) и отчёт. */
export function solve(input: Scene, axes: AxesCfg = AXES): { scene: Scene; report: Report } {
  const t0 = performance.now();
  const side0 = new Map<string, V3>(); for (const n of input.nodes.values()) side0.set(n.id, [sideOf(n, 0), sideOf(n, 1), sideOf(n, 2)]);
  const pl = plan(input), r = solveAxes(input, axes, pl.setters, pl.vectors), sc = input.clone();
  for (const [id, p] of r.p) sc.nodes.get(id)!.p.splice(0, 3, ...p);
  const problems = [...pl.problems, ...r.report.bad.map(id => `вектор ${id}: не дотягивается — мешают заданные числа по другим осям`)], numbered = new Set(input.meas.flatMap(m => (m.kind === 'coord' && pl.setters.has(m.id) ? [`${m.axis}:${m.node}`] : [])));
  const by = ([0, 1, 2] as Axis[]).map(b => [b, r.report.stops.filter(x => x.beam === b).length] as const).filter(([, n]) => n);
  if (by.length) problems.push(`упёрлись в луч: ${by.map(([b, n]) => `${BEAM_NAME[b]} — ${points(n)}`).join(', ')} (числа толкали за луч, стоят на нём)`);
  for (const n of sc.nodes.values()) {
    const s = side0.get(n.id)!;
    for (const a of [0, 1, 2] as Axis[]) if (numbered.has(`${a}:${n.id}`) && s[a]! * n.p[a]! < -SAME_MM) problems.push(`точка ${n.id}: по числам она за лучом «${BEAM_NAME[a]}», на чертеже — с другой стороны`);
    delete n.side; const keep = [0, 1, 2].map(a => (Math.abs(n.p[a]!) <= SAME_MM ? s[a]! : 0)) as V3;
    if (keep.some(v => v !== 0)) n.side = keep;
  }
  const checks = input.meas.filter((m): m is VecMeas => m.kind === 'vector' && m.length !== null && m.from !== m.to && !pl.setters.has(m.id))
    .map(m => { const actual = Math.hypot(...[0, 1, 2].map(a => sc.p(m.to)[a]! - sc.p(m.from)[a]!)); return { meas: m.id, expected: m.length!, actual, diff: m.length! - actual }; });
  return { scene: sc, report: { setters: [...pl.setters], problems, stops: r.report.stops, checks, ms: performance.now() - t0 } };
}

/**
 * Рука двигает узлы moving (089, 091): нарисованное на гранях едет за ними тем же расчётом, что и от чисел (с векторами), — вдоль грани по
 * каждой оси сдвиг и растяжение по одной прямой (вертикали и горизонтали держатся), поперёк — на её плоскости;
 * отведённое от грани (перед кубика, купол) держит свой отступ. Стоит, что рука не двигает: углы граней, концы линий
 * вне граней, объекты. И стоящее, и взятое рукой держат, но стену не режут — режут только числа (числа точек держат, 068). Ответ — «поставить за рукой»: звать после каждого сдвига руки.
 */
export function followOf(sc: Scene, moving: Iterable<string>): () => void {
  const start = sc.clone(), M = new Set(moving), objN = new Set([...sc.objs.values()].flatMap(o => o.nodes)), pl = plan(sc);
  // точки образмерки едут, как в пересчёте (098): концы векторов на линии и на стене — вектор держит нарисованное
  // направление и длину (091), точка на ножке — за соседкой (093)
  const vecEnd = new Set(pl.vectors.flatMap(v => [v.from, v.to]));
  const rides = (id: string) => { const c = carrierOf(sc, id); return c?.on === 'stalk' || ((c?.on === 'line' || c?.on === 'wall') && vecEnd.has(id)); };
  // точки на гранях и предметы — куски, касающиеся чужой грани своими точками (контур, кубик), — едут; остальное стоит
  const up = new Map<string, string>(), find = (x: string): string => { const r = up.get(x); if (r === undefined || r === x) return x; const t = find(r); up.set(x, t); return t; };
  const join = (a: string, b: string) => { const x = find(a), y = find(b); if (x !== y) up.set(x, y); };
  for (const f of sc.faces.values()) if (!f.obj) f.loop.forEach((id, k) => join(id, f.loop[(k + 1) % f.loop.length]!));
  for (const l of sc.lines.values()) join(l.a, l.b);
  for (const r of sc.rels) if (r.kind === 'on') { join(r.a, r.from); join(r.a, r.to); }
  const onFace = new Set<string>(), things = new Set<string>();
  for (const f of sc.faces.values()) if (!f.obj) for (const id of f.inner) { onFace.add(id); if (find(id) !== find(f.loop[0]!)) things.add(find(id)); }
  const moves = (id: string) => !M.has(id) && !objN.has(id) && (onFace.has(id) || things.has(find(id)) || rides(id));
  const free = new Set([...sc.nodes.keys()].filter(moves)), held = new Set([...sc.nodes.keys()].filter(id => !free.has(id)));   // рука не мерит — стену не режет
  return () => {
    if (!free.size) return;
    const t = start.clone(); t.meas = start.meas.filter(m => m.kind === 'coord' && free.has(m.node));
    for (const id of t.nodes.keys()) if (!free.has(id)) for (const a of [0, 1, 2] as Axis[]) t.coord(id, a, sc.p(id)[a]!);
    const p = solveAxes(t, AXES, undefined, pl.vectors, held).p;
    for (const id of free) if (sc.nodes.has(id)) sc.moveNode(id, p.get(id)!, true);
  };
}
