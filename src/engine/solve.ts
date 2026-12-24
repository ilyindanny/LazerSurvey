/**
 * Пересчёт (каждый Enter, решение 074): замеры → новые положения узлов чертежа. Поле — растяжка по осям (axes.ts):
 * каждая ось отдельно и линейно. Экран — система лазера: вид пересчёт не трогает.
 *
 * 1. Кто задаёт. Задающая по оси точки — первая её координата по времени (новая координата той же оси заменяет прежнюю,
 *    Scene.coord). Векторы — этап 5: пока не считаются.
 * 2. Четверти лазера (решения 067, 074): луч — неподвижный разрез. Числа толкают узел за луч — он останавливается на
 *    луче (stops) и помнит сторону (side); числа отпустили — отходит на свою сторону. Узел, который числа сами ставят за
 *    луч, — противоречие чертежу: в отчёт, число не трогаем. Сторону меняет только рука.
 */
import { BEAM_MM, sideOf, type Axis, type Meas, type Scene } from './scene.ts';
import { AXES, solveAxes, type AxesCfg } from './axes.ts';
import type { V3 } from './vec.ts';

export interface Report {
  /** Задающие замеры. */
  setters: string[];
  problems: string[];
  /** Узлы, которые числа толкали за луч: остановлены на нём (067). */
  stops: { node: string; beam: Axis }[];
  ms: number;
}

type CoordMeas = Extract<Meas, { kind: 'coord' }>;

/** Кто задающий: по оси точки — первая координата; векторы пока не считаются (этап 5). */
export function plan(sc: Scene): { setters: Set<string>; problems: string[] } {
  const owner = new Map<string, CoordMeas>(), problems: string[] = [];
  for (const m of sc.meas) {
    if (m.kind !== 'coord') { problems.push(`вектор ${m.id}: векторы пока не считаются (этап 5)`); continue; }
    const k = `${m.node}:${m.axis}`; if (!owner.has(k)) owner.set(k, m);
  }
  return { setters: new Set([...owner.values()].map(m => m.id)), problems };
}

const BEAM_NAME = ['синий', 'зелёный', 'горизонт'];
/** Перешёл луч — ушёл за него дальше этого (мм): буквально, с запасом только на дрожание счёта. */
const CROSS_MM = 1e-3;
const points = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'точка' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'точки' : 'точек'}`;

/** Пересчёт: новый чертёж (входной не меняется — отмена это прежний чертёж) и отчёт. */
export function solve(input: Scene, axes: AxesCfg = AXES): { scene: Scene; report: Report } {
  const t0 = performance.now();
  const side0 = new Map<string, V3>(); for (const n of input.nodes.values()) side0.set(n.id, [sideOf(n, 0), sideOf(n, 1), sideOf(n, 2)]);
  const pl = plan(input), r = solveAxes(input, axes, pl.setters), sc = input.clone();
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
  return { scene: sc, report: { setters: [...pl.setters], problems, stops: r.report.stops, ms: performance.now() - t0 } };
}
