// Случайные комнаты для стендов (перенесено из research/020-field/fuzz.ts, решение 077): прямоугольная, Г, ниша,
// одна стена, с кривизной чертежа в пару сантиметров, точки на стенах, иногда нарисованный кубик на стене.
import { Scene } from '../../src/engine/scene.ts';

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

