// Случайные комнаты для стенда поля: «само не портит». Комната (прямоугольная, Г, ниша, одна стена) с кривизной
// чертежа в пару сантиметров, точки на стенах, иногда нарисованный кубик на стене, числа на случайных точках.
// Меры — по всем комнатам: числа как на чертеже — ничего не едет; пересчёт без новых чисел — ничего не едет;
// число чуть меняется — чертёж едет плавно, без скачков; за луч без чисел никто не уходит.
// Отдельно: node --experimental-strip-types --no-warnings research/020-field/fuzz.ts [комнат] [зерно]
import { Scene } from '../../src/engine/scene.ts';
import { solveField as solve0 } from '../../src/engine/solve.ts';
import type { FieldCfg } from '../../src/engine/field.ts';
import type { Axis } from '../../src/engine/scene.ts';

const d3 = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const maxMove = (a: Scene, b: Scene) => Math.max(0, ...[...a.nodes.keys()].map(id => d3(a.p(id), b.p(id))));

/** Простой генератор с зерном (mulberry32): одно зерно — одни и те же комнаты. */
function rng(seed: number) {
  let t = seed >>> 0;
  const r = () => { t = (t + 0x6d2b79f5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  return { r, u: (a: number, b: number) => a + (b - a) * r(), i: (n: number) => Math.floor(r() * n), pick: <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]! };
}

/** Одна случайная комната: чертёж без чисел. */
export function room(seed: number): Scene {
  const R = rng(seed), s = new Scene(), H = R.u(2400, 3000), j = () => R.u(-20, 20);
  const x0 = -R.u(400, 2500), x1 = R.u(400, 2500), y0 = -R.u(400, 2500), y1 = R.u(400, 2500);
  const kind = R.i(4);
  let walls: string[];
  if (kind === 0) walls = s.room([[x0 + j(), y0 + j()], [x1 + j(), y0 + j()], [x1 + j(), y1 + j()], [x0 + j(), y1 + j()]], H, { floor: R.r() < 0.5, ceiling: R.r() < 0.5 }).walls;
  else if (kind === 1) { const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
    walls = s.room([[x0 + j(), y0 + j()], [x1 + j(), y0 + j()], [x1 + j(), ym + j()], [xm + j(), ym + j()], [xm + j(), y1 + j()], [x0 + j(), y1 + j()]], H, { floor: R.r() < 0.5 }).walls; }
  else if (kind === 2) walls = s.room([[x0 + j(), y0 + j()], [x1 + j(), y0 + j()], [x1 + j(), y1 + j()], [x0 + j(), y1 + j()]], H, { closed: false }).walls;
  else walls = [s.wall([x1 + j(), y0 + j()], [x1 + j(), y1 + j()], H)];
  // точки на стенах
  for (let k = R.i(6); k > 0; k--) { const w = R.pick(walls), f = s.faces.get(w)!, P = f.loop.map(id => s.p(id)), L = Math.hypot(P[1]![0] - P[0]![0], P[1]![1] - P[0]![1]);
    s.pointOnFace(w, R.u(0.1, 0.9) * L, R.u(0.1, 0.9) * H); }
  // нарисованный кубик на стене: задняя рамка — точки стены
  if (R.r() < 0.5) {
    const w = R.pick(walls), f = s.faces.get(w)!, P = f.loop.map(id => s.p(id));
    const t = [P[1]![0] - P[0]![0], P[1]![1] - P[0]![1]], L = Math.hypot(t[0]!, t[1]!), e = [t[0]! / L, t[1]! / L], n = [-e[1]!, e[0]!];
    const into = n[0]! * -P[0]![0] + n[1]! * -P[0]![1] >= 0 ? 1 : -1;               // наружу — к лазеру
    const a = R.u(0.15, 0.6) * L, wd = R.u(200, 0.3 * L), h0 = R.u(300, H - 900), hh = R.u(150, 600), dp = R.u(100, 600);
    const at = (g: number, h: number, out: number) => s.node([P[0]![0] + e[0]! * g + n[0]! * into * out, P[0]![1] + e[1]! * g + n[1]! * into * out, h]);
    const back = [at(a, h0, 0), at(a + wd, h0, 0), at(a + wd, h0 + hh, 0), at(a, h0 + hh, 0)].map(id => { f.inner.push(id); return id; });
    const front = [at(a, h0, dp), at(a + wd, h0, dp), at(a + wd, h0 + hh, dp), at(a, h0 + hh, dp)];
    for (let i = 0; i < 4; i++) s.face([back[i]!, back[(i + 1) % 4]!, front[(i + 1) % 4]!, front[i]!]);
    s.face(front);
  }
  return s;
}

/** Случайные числа на комнате: доля узлов, по случайным осям; значение — чертёж плюс разброс. */
function numbers(s: Scene, seed: number, share: number, spread: number): void {
  const R = rng(seed);
  for (const id of s.nodes.keys()) if (R.r() < share) { const a = R.i(3) as Axis; s.coord(id, a, s.p(id)[a]! + R.u(-spread, spread)); }
}

export type Fuzz = { same: number; again: number; lever: number; crossed: number; worst: Record<string, number>; ms: number };

/** Меры по n комнатам. worst — зерно худшей комнаты по каждой мере (чтобы разобрать её отдельно). */
export function fuzz(cfg: FieldCfg, n: number, seed0 = 1): Fuzz {
  const solve = (s: Scene) => solve0(s, cfg);
  const out: Fuzz = { same: 0, again: 0, lever: 0, crossed: 0, worst: {}, ms: 0 };
  const worse = (k: 'same' | 'again' | 'lever' | 'crossed', v: number, seed: number) => { if (v > out[k]) { out[k] = v; out.worst[k] = seed; } };
  const t0 = performance.now();
  for (let k = 0; k < n; k++) {
    const seed = seed0 + k;
    // числа как на чертеже — ничего не едет
    { const s = room(seed); numbers(s, seed * 7 + 1, 0.4, 0); worse('same', maxMove(s, solve(s).scene), seed); }
    // числа с разбросом: пересчёт без новых чисел ничего не двигает; число чуть меняется — плавно; за луч — никто
    { const s = room(seed); numbers(s, seed * 7 + 2, 0.25, 60);
      const r1 = solve(s), s1 = r1.scene; worse('again', maxMove(s1, solve(s1).scene), seed);
      // плавность: число на 0,5 и 1 мм — середина ответа там, где середина (рычаг геометрии бывает любым, скачков — нет)
      const m = s.meas.find(x => x.kind === 'coord');
      if (m && m.kind === 'coord') {
        const at = (dv: number) => { const s2 = s.clone(); s2.coord(m.node, m.axis, m.value + dv); return solve(s2).scene; };
        const a = s1, b = at(0.5), c = at(1);
        worse('lever', Math.max(0, ...[...s.nodes.keys()].map(id => d3(b.p(id), a.p(id).map((v, q) => (v + c.p(id)[q]!) / 2)))), seed);
      }
      const pinned = new Set(s.meas.flatMap(x => (x.kind === 'coord' ? [`${x.axis}:${x.node}`] : [])));
      let c = 0; for (const nd of s1.nodes.values()) for (const a of [0, 1, 2] as Axis[]) if (!pinned.has(`${a}:${nd.id}`) && s.p(nd.id)[a]! * nd.p[a]! < -1e-3 && Math.abs(s.p(nd.id)[a]!) > 0.5) c++;
      worse('crossed', c, seed); }
  }
  out.ms = (performance.now() - t0) / n;
  return out;
}

if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1] ?? '').href) {
  const { FIELD } = await import('../../src/engine/field.ts');
  const f = fuzz({ ...FIELD, ...JSON.parse(process.env.FIELD ?? '{}') }, Number(process.argv[2] ?? 200), Number(process.argv[3] ?? 1));
  console.log(JSON.stringify(f));
}
