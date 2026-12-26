/**
 * Вид: математика всегда в системе лазера, автор видит только сдвиг и поворот готовой картинки.
 * Ноль (решение 069) — знак вида: начало и поворот вида в системе лазера (zero.at, zero.angle), не точка чертежа.
 * Пересчёт вид не трогает (решение 074): экран — система лазера; вид меняется, только когда автор двигает лазер или ноль.
 *
 * Оси вида: x — по горизонтали, повёрнут от зелёной оси на угол нуля; z — вверх; y = z × x (в глубину, от фронта к
 * лазеру). Без нуля: начало — лазер, x — по зелёной оси, y — к лазеру, z — вверх (DXF пишет Y = −y, вглубь: см.
 * dxf3d.ts).
 */
import type { Scene } from './scene.ts';
import { cross, dot, sub, UP, type V3 } from './vec.ts';

export interface ViewFrame { origin: V3; x: V3; y: V3; z: V3 }

export function viewFrame(sc: Scene): ViewFrame {
  let origin: V3 = [0, 0, 0]; let x: V3 = [0, 1, 0];
  if (sc.zero) { origin = [...sc.zero.at] as V3; const a = sc.zero.angle; x = [-Math.sin(a), Math.cos(a), 0]; }
  const z = UP; return { origin, x, y: cross(z, x), z };
}

/** Точка системы лазера → координаты вида. */
export const toView = (f: ViewFrame, p: V3): V3 => { const r = sub(p, f.origin); return [dot(r, f.x), dot(r, f.y), dot(r, f.z)]; };
/** Координаты вида → система лазера. */
export const fromView = (f: ViewFrame, q: V3): V3 => [0, 1, 2].map(a => f.origin[a]! + q[0] * f.x[a]! + q[1] * f.y[a]! + q[2] * f.z[a]!) as V3;
