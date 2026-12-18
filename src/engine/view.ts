/**
 * Вид: математика всегда в системе лазера, автор видит только сдвиг и поворот готовой картинки.
 * Ноль (решение 069) — знак вида: начало и поворот вида в системе лазера (zero.at, zero.angle), не точка чертежа.
 * После пересчёта ноль переносится с чертежом (keepView): чертёж на экране в целом стоит, двигается лазер.
 *
 * Оси вида: x — по горизонтали, повёрнут от зелёной оси на угол нуля; z — вверх; y = z × x (в глубину, от фронта к
 * лазеру). Без нуля: начало — лазер, x — по зелёной оси, y — к лазеру, z — вверх (DXF пишет Y = −y, вглубь: см.
 * dxf3d.ts).
 */
import type { Scene } from './scene.ts';
import { cross, dot, norm, sub, unit, UP, type V3 } from './vec.ts';

export interface ViewFrame { origin: V3; x: V3; y: V3; z: V3 }

export function viewFrame(sc: Scene): ViewFrame {
  let origin: V3 = [0, 0, 0]; let x: V3 = [0, 1, 0];
  if (sc.zero) { origin = [...sc.zero.at] as V3; const a = sc.zero.angle; x = [-Math.sin(a), Math.cos(a), 0]; }
  const z = UP; return { origin, x, y: cross(z, x), z };
}

/**
 * Перенести ноль с чертежом (069): after — тот же чертёж после пересчёта. Ноль сдвигается и поворачивается вокруг
 * вертикали так же, как чертёж в целом, — лучшим жёстким совмещением всех узлов (наименьшие квадраты): на экране
 * чертёж стоит как можно неподвижнее, едет лазер. Плавно: малое изменение чертежа — малое изменение вида.
 */
export function keepView(before: Scene, after: Scene): void {
  if (!after.zero) return;
  const ids = [...before.nodes.keys()].filter(id => after.nodes.has(id)); if (!ids.length) return;
  const P = ids.map(id => before.p(id)), R = ids.map(id => after.p(id)), n = ids.length;
  const mean = (A: V3[]) => [0, 1, 2].map(a => A.reduce((s, p) => s + p[a]!, 0) / n) as V3;
  const c0 = mean(P), c1 = mean(R); let d = 0, c = 0;
  for (let i = 0; i < n; i++) {
    const a = sub(P[i]!, c0), b = sub(R[i]!, c1); d += a[0] * b[0] + a[1] * b[1]; c += a[0] * b[1] - a[1] * b[0];
  }
  const th = Math.hypot(d, c) > 1e-9 ? Math.atan2(c, d) : 0, cs = Math.cos(th), sn = Math.sin(th), r = sub(after.zero.at, c0);
  after.zero.at = [c1[0] + cs * r[0] - sn * r[1], c1[1] + sn * r[0] + cs * r[1], c1[2] + r[2]];
  after.zero.angle += th;
}

/** Точка системы лазера → координаты вида. */
export const toView = (f: ViewFrame, p: V3): V3 => { const r = sub(p, f.origin); return [dot(r, f.x), dot(r, f.y), dot(r, f.z)]; };
/** Координаты вида → система лазера. */
export const fromView = (f: ViewFrame, q: V3): V3 => [0, 1, 2].map(a => f.origin[a]! + q[0] * f.x[a]! + q[1] * f.y[a]! + q[2] * f.z[a]!) as V3;
/** Где лазер в виде. */
export const laserInView = (f: ViewFrame): V3 => toView(f, [0, 0, 0]);

/**
 * Проекция для правки: фронт (смотрим в глубину), план (сверху) или по выбранной линии (вертикальная плоскость
 * вдоль линии). u, v — оси экрана в системе лазера, n — глубина; правка в проекции меняет u и v, глубина остаётся.
 */
export type Projection = 'front' | 'top' | { line: string };
export function projectionAxes(sc: Scene, f: ViewFrame, pr: Projection): { u: V3; v: V3; n: V3 } {
  if (pr === 'front') return { u: f.x, v: f.z, n: f.y };
  if (pr === 'top') return { u: f.x, v: f.y, n: f.z };
  const l = sc.lines.get(pr.line); if (!l) throw new Error(`нет линии ${pr.line}`);
  const d = sub(sc.p(l.b), sc.p(l.a)); const h: V3 = [d[0], d[1], 0];
  const u = norm(h) > 1e-6 ? unit(h) : f.x;                   // вертикальная линия — по фронту
  return { u, v: UP, n: cross(u, UP) };
}

/** Точка в проекции: экранные (u, v) от нуля вида; глубина берётся у опорной точки (у правимого узла). */
export function fromProjection(sc: Scene, f: ViewFrame, pr: Projection, uv: [number, number], depthOf: V3): V3 {
  const { u, v, n } = projectionAxes(sc, f, pr);
  const dn = dot(sub(depthOf, f.origin), n);
  return [0, 1, 2].map(a => f.origin[a]! + uv[0] * u[a]! + uv[1] * v[a]! + dn * n[a]!) as V3;
}
export function toProjection(sc: Scene, f: ViewFrame, pr: Projection, p: V3): [number, number] {
  const { u, v } = projectionAxes(sc, f, pr); const r = sub(p, f.origin); return [dot(r, u), dot(r, v)];
}
