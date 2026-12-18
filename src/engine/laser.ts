/**
 * Лазер (research/016-laser). В математике лазер — ноль, его лучи — оси: синяя (0) — от лазера к фронту, зелёная (1) —
 * вдоль, высота (2) — вверх от горизонта. Плоскость луча — там, где его ось равна нулю: синий луч — b = 0, зелёный —
 * g = 0, горизонт — h = 0. Цвет — по роли (автор, 2026-12-09): синий — тот вертикальный луч, что ближе к фронту чертежа.
 *
 * На экране чертёж стоит, едет лазер: поставить или повернуть лазер — пересчитать все узлы в его систему так, чтобы в
 * координатах вида ничего не сдвинулось (placeLaser). Прибор — корпус в одной четверти от перекрестия и три лампы,
 * откуда светит каждый луч (laserGeom). Луч виден только там, куда падает: на гранях, до первого, что его заслоняет
 * (beamPrints) — за кубиком на стене остаётся тень.
 */
import device from './laser.json' with { type: 'json' };
import { triangulate } from './field.ts';
import { faceFrame, to2, type Scene } from './scene.ts';
import { add, dist, dot, lerp, scale, type V3 } from './vec.ts';
import { toView, viewFrame } from './view.ts';

/** Прибор: корпус (вдоль синей линии, вдоль зелёной, высота), зазор до линий и горизонта, в какой четверти корпус. */
export interface Device { bodyMm: number[]; gapMm: number; side: number[] }
export const DEVICE: Device = device;

/** Луч — по номеру оси, которую его плоскость обнуляет: 0 — синий, 1 — зелёный, 2 — горизонт. */
export type Beam = 0 | 1 | 2;

const Q = Math.PI / 2;
/** Поворот на k четвертей вокруг вертикали — точно, без синусов. */
function quarter(v: V3, k: number): V3 {
  const [b, g, h] = v;
  return k === 1 ? [-g, b, h] : k === 2 ? [-b, -g, h] : k === 3 ? [g, -b, h] : [b, g, h];
}
const mod4 = (k: number) => ((Math.round(k) % 4) + 4) % 4;

/** Как лазер стоит на чертеже: перекрестие (координаты вида), поворот прибора psi (радианы, в осях вида; 0 — стоит ровно, длинной стороной вдоль фронта) и на сколько четвертей прибор повёрнут от цветов. */
export interface LaserPose { at: V3; psi: number; turn: number }

export function laserPose(sc: Scene): LaserPose {
  const f = viewFrame(sc), g: V3 = [0, 1, 0], turn = mod4(sc.laser.turn);
  return { at: toView(f, [0, 0, 0]), psi: Math.atan2(dot(g, f.y), dot(g, f.x)) + turn * Q, turn };
}

/**
 * Поставить лазер: перекрестие — в точку вида at, прибор повёрнут на psi. Чертёж на экране не двигается: все узлы
 * пересчитываются в новую систему лазера, оси ровных объектов поворачиваются с ними, ноль — тоже (место и поворот вида).
 * Цвета — по роли: синим становится вертикальный луч, что ближе к фронту, поэтому вид поворачивается не больше чем на
 * 45°, а остальное — четверти оборота самого прибора. Замеры не трогаются: их числа — от лазера, и если лазер поставили
 * после них, значит, его нарисовали не там.
 */
export function placeLaser(sc: Scene, at: V3, psi: number): void {
  if (!sc.zero) throw new Error('нет нуля: лазер ставится на чертёж с нулём');
  const F = viewFrame(sc), k = Math.round(psi / Q), beta = psi - k * Q;
  // оси вида в новой системе лазера: зелёная ось видна под углом beta к x вида
  const x: V3 = [Math.sin(beta), Math.cos(beta), 0], y: V3 = [-Math.cos(beta), Math.sin(beta), 0], z: V3 = [0, 0, 1];
  const lin = (q: V3): V3 => add(add(scale(x, q[0]), scale(y, q[1])), scale(z, q[2]));
  const o = scale(lin(at), -1);
  for (const n of sc.nodes.values()) { n.p.splice(0, 3, ...add(o, lin(toView(F, n.p)))); delete n.side; }   // сторону от лучей ставит рука (067)
  const dir = (a: V3): V3 => lin([dot(a, F.x), dot(a, F.y), dot(a, F.z)]);
  for (const ob of sc.objs.values()) {
    const m = ob.axes, c = [0, 1, 2].map(j => dir([m[j]!, m[3 + j]!, m[6 + j]!]));
    ob.axes = [c[0]![0], c[1]![0], c[2]![0], c[0]![1], c[1]![1], c[2]![1], c[0]![2], c[1]![2], c[2]![2]];
  }
  sc.zero = { at: o.map(v => v || 0) as V3, angle: -beta || 0 }; sc.laser = { turn: mod4(k) };   // начало вида — в новой системе лазера (без «−0»)
}

/** На сколько горизонт выше дна корпуса (мм): прибор ставят дном — на пол, на кубик, на штатив. */
export const horizonAboveFoot = (dev: Device = DEVICE): number => dev.gapMm + dev.bodyMm[2]!;

/** Прибор в системе лазера: 8 углов корпуса (номер угла — биты: по синей, по зелёной, по высоте) и лампа каждого луча (лежит в его плоскости). */
export interface LaserGeom { box: V3[]; lamps: [V3, V3, V3] }

export function laserGeom(sc: Scene, dev: Device = DEVICE): LaserGeom {
  const [L, W, H] = dev.bodyMm as [number, number, number], g0 = dev.gapMm, [sg, sb] = dev.side as [number, number], k = mod4(sc.laser.turn);
  const box: V3[] = [];
  for (let i = 0; i < 8; i++) box.push(quarter([sb * (i & 1 ? g0 + W : g0), sg * (i & 2 ? g0 + L : g0), i & 4 ? -g0 : -(g0 + H)], k));
  // лампы — из середин граней корпуса, обращённых к линиям лучей, на зазор — до самой линии
  const long = quarter([0, sg * (g0 + L / 2), -(g0 + H / 2)], k), short = quarter([sb * (g0 + W / 2), 0, -(g0 + H / 2)], k);
  const top = quarter([sb * (g0 + W / 2), sg * (g0 + L / 2), 0], k);
  // лампа у длинной стороны светит синим, пока прибор стоит ровно; повёрнут на четверть — зелёным
  return { box, lamps: k % 2 ? [short, long, top] : [long, short, top] };
}

/** Отпечаток луча на грани — отрезок в системе лазера. */
export interface Print { beam: Beam; face: string; a: V3; b: V3 }
/**
 * Касание и стык не заслоняют: точка должна уйти за прямую заслона дальше, чем на столько мм (грани, сошедшиеся в
 * углу или лежащие одна на другой). По краям угла, под которым виден заслон, допуска нет: луч, скользнувший по низу
 * стены, на пол за ней не попадает — иначе за стеной оставалась бы полоска света.
 */
const EPS = 0.5, EDGE = 1e-6;
/** Отпечатки короче этого (мм) не показываются. */
const MIN_MM = 1;

/**
 * Где лучи ложатся на грани. Плоскость луча режет каждую грань (по её треугольникам) — получаются отрезки в этой
 * плоскости; лампа светит из своей точки во все стороны плоскости, и от каждого отрезка остаются только куски, до
 * которых луч доходит, ничего не задев. Грань, лежащая в плоскости луча, отпечатка не даёт (луч скользит по ней).
 * extra — плоские многоугольники не из чертежа, которые ведут себя как грани (пол чертежа, где пол не нарисован).
 */
export function beamPrints(sc: Scene, dev: Device = DEVICE, extra: { id: string; P: V3[] }[] = []): Print[] {
  const { lamps } = laserGeom(sc, dev);
  const tris: { face: string; P: V3[] }[] = [];
  const polys = [...[...sc.faces.values()].map(f => ({ id: f.id, P: f.loop.map(id => sc.p(id)), I: f.inner.map(id => sc.p(id)) })), ...extra.map(e => ({ ...e, I: [] as V3[] }))];
  for (const f of polys) {
    const { P, I } = f; if (P.length < 3) continue;
    if (P.length === 3 && !I.length) { tris.push({ face: f.id, P }); continue; }
    const fr = faceFrame(P), all = [...P, ...I];
    for (const t of triangulate(P.map(p => to2(fr, p)), I.map(p => to2(fr, p)))) tris.push({ face: f.id, P: t.map(i => all[i]!) });
  }
  const out: Print[] = [];
  for (const beam of [0, 1, 2] as const) {
    const [u, v] = beam === 0 ? [1, 2] : beam === 1 ? [0, 2] : [0, 1];
    const S: P2 = [lamps[beam][u]!, lamps[beam][v]!];
    const segs: { face: string; a: V3; b: V3; A: P2; B: P2 }[] = [];
    for (const t of tris) { const k = cut(t.P, beam); if (k) segs.push({ face: t.face, a: k[0], b: k[1], A: [k[0][u]!, k[0][v]!], B: [k[1][u]!, k[1][v]!] }); }
    for (const s of segs) {
      const hidden: [number, number][] = [];
      for (const o of segs) if (o !== s) { const h = shadow(S, s.A, s.B, o.A, o.B); if (h) hidden.push(h); }
      for (const [t0, t1] of open(hidden, dist(s.a, s.b))) out.push({ beam, face: s.face, a: lerp(s.a, s.b, t0), b: lerp(s.a, s.b, t1) });
    }
  }
  return out;
}

type P2 = [number, number];
const cr = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0];
const d2 = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];

/** Треугольник и плоскость луча (ось ax = 0): отрезок пересечения или ничего (не задел, задел углом, лежит в ней). */
function cut(P: V3[], ax: number): [V3, V3] | null {
  const d = P.map(p => p[ax]!), tiny = 1e-9;
  if (d.every(x => Math.abs(x) < tiny)) return null;
  const pts: V3[] = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, di = d[i]!, dj = d[j]!;
    if (Math.abs(di) < tiny) pts.push(P[i]!);
    else if (Math.abs(dj) >= tiny && di * dj < 0) pts.push(lerp(P[i]!, P[j]!, di / (di - dj)));
  }
  const a = pts[0], b = pts.find(p => a && dist(p, a) > 1e-6);
  return a && b ? [a, b] : null;
}

/**
 * Какую часть отрезка a0→a1 (доли от 0 до 1) заслоняет отрезок b0–b1 от лампы S: точка внутри угла, под которым виден
 * заслон, и за его прямой. Каждое условие линейно по доле, поэтому ответ — один промежуток или ничего.
 */
function shadow(S: P2, a0: P2, a1: P2, b0: P2, b1: P2): [number, number] | null {
  let p = d2(b0, S), q = d2(b1, S); const lp = Math.hypot(...p), lq = Math.hypot(...q);
  if (lp < 1e-9 || lq < 1e-9) return null;
  let c = cr(p, q) / (lp * lq); if (Math.abs(c) < 1e-9) return null;      // заслон виден ребром — ничего не заслоняет
  let P0 = b0, P1 = b1; if (c < 0) { [p, q] = [q, p]; [P0, P1] = [P1, P0]; c = -c; }
  const up: P2 = [p[0] / Math.hypot(...p), p[1] / Math.hypot(...p)], uq: P2 = [q[0] / Math.hypot(...q), q[1] / Math.hypot(...q)];
  const e = d2(P1, P0), le = Math.hypot(...e), sS = Math.sign(cr(e, d2(S, P0)));
  const f = [
    (X: P2) => cr(up, d2(X, S)),                        // против часовой от края p
    (X: P2) => cr(d2(X, S), uq),                        // по часовой от края q
    (X: P2) => (-sS * cr(e, d2(X, P0))) / le,           // за прямой заслона, не с той стороны, где лампа
  ];
  let lo = 0, hi = 1;
  for (const [i, fn] of f.entries()) {
    const e = i < 2 ? EDGE : EPS, v0 = fn(a0) - e, v1 = fn(a1) - e, k = v1 - v0;    // fn(t) − e = v0 + k·t ≥ 0
    if (Math.abs(k) < 1e-12) { if (v0 < 0) return null; continue; }
    const t = -v0 / k; if (k > 0) lo = Math.max(lo, t); else hi = Math.min(hi, t);
    if (hi <= lo) return null;
  }
  return [lo, hi];
}

/** Что осталось открытым от [0, 1] за вычетом заслонённого; куски короче MIN_MM (длина отрезка — len) не в счёт. */
function open(hidden: [number, number][], len: number): [number, number][] {
  hidden.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = []; let t = 0;
  for (const [a, b] of hidden) { if (a > t) out.push([t, a]); t = Math.max(t, b); }
  if (t < 1) out.push([t, 1]);
  return out.filter(([a, b]) => (b - a) * len > MIN_MM);
}
