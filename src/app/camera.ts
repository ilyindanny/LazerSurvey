// Камера: как координаты вида (от нуля, см. engine/view.ts) ложатся на экран. Одна камера на все виды:
// проекции (сверху, спереди, по линии) — без перспективы и без вращения; 3D — та же камера с поворотом.
import type { Scene } from '../engine/scene.ts';
import { cross, dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';
import { fromView, toView, type ViewFrame } from '../engine/view.ts';

export type ViewKind = 'top' | 'front' | 'line' | '3d';

/** Состояние вида: масштаб (пикселей на мм), где на экране начало вида, поворот 3D, линия или грань для вида «по выбранному». */
export interface Cam { kind: ViewKind; s: number; cx: number; cy: number; yaw: number; pitch: number; line?: string; face?: string }

/** Оси экрана в координатах вида: r — вправо, u — вверх, f — в глубину экрана (от зрителя). */
export interface Basis { r: V3; u: V3; f: V3 }

const rotZ = (v: V3, t: number): V3 => [v[0] * Math.cos(t) - v[1] * Math.sin(t), v[0] * Math.sin(t) + v[1] * Math.cos(t), v[2]];

/**
 * С какой стороны плоскости смотреть: со стороны лазера; если лазер почти в самой плоскости (пока лазер не поставлен,
 * он в нуле, а ноль часто в углу комнаты) — со стороны, где больше чертежа (изнутри комнаты).
 */
function viewerSide(sc: Scene, frame: ViewFrame, p0: V3, f: V3): V3 {
  const laser = toView(frame, [0, 0, 0]);
  if (Math.abs(dot(sub(laser, p0), f)) > 1) return laser;
  const qs = [...sc.nodes.values()].map(n => toView(frame, n.p)); const c: V3 = [0, 0, 0];
  for (const q of qs) for (let k = 0; k < 3; k++) c[k] += q[k]! / qs.length;
  return c;
}

export function basis(cam: Cam, sc: Scene, frame: ViewFrame): Basis {
  if (cam.kind === 'top') return { r: [1, 0, 0], u: [0, -1, 0], f: [0, 0, -1] };
  if (cam.kind === 'line' && cam.face && sc.faces.has(cam.face)) {
    // смотрим прямо на грань с той стороны, где лазер; горизонтальная грань — как сверху
    const P = sc.faces.get(cam.face)!.loop.map(id => toView(frame, sc.p(id)));
    const n: V3 = [0, 0, 0];
    for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
    if (norm(n) < 1e-9 || Math.abs(unit(n)[2]) > 0.9) return { r: [1, 0, 0], u: [0, -1, 0], f: [0, 0, -1] };
    let f = unit(n); const eye = viewerSide(sc, frame, P[0]!, f);
    if (dot(sub(eye, P[0]!), f) > 0) f = scale(f, -1);
    const u = unit(sub([0, 0, 1], scale(f, f[2]))); return { r: cross(u, f), u, f };
  }
  if (cam.kind === 'line' && cam.line && sc.lines.has(cam.line)) {
    // вертикальная плоскость вдоль линии; смотрим с той стороны, где лазер
    const l = sc.lines.get(cam.line)!; const a = toView(frame, sc.p(l.a)), b = toView(frame, sc.p(l.b));
    const d0: V3 = [b[0] - a[0], b[1] - a[1], 0];
    let r: V3 = norm(d0) > 1e-6 ? unit(d0) : [1, 0, 0]; const u: V3 = [0, 0, 1]; let f = cross(r, u);
    const eye = viewerSide(sc, frame, a, f);
    if (dot(sub(eye, a), f) > 1e-6) { r = scale(r, -1); f = scale(f, -1); }
    return { r, u, f };
  }
  if (cam.kind === '3d') {
    const c = Math.cos(cam.pitch), s = Math.sin(cam.pitch);
    return { r: rotZ([1, 0, 0], cam.yaw), u: rotZ([0, -s, c], cam.yaw), f: rotZ([0, -c, -s], cam.yaw) };
  }
  return { r: [1, 0, 0], u: [0, 0, 1], f: [0, -1, 0] };          // спереди: смотрим от лазера на фронт
}

/** Координаты вида → экран; d — глубина вдоль f (чем больше, тем дальше от зрителя). */
export function project(cam: Cam, B: Basis, q: V3): { x: number; y: number; d: number } {
  return { x: cam.cx + cam.s * dot(q, B.r), y: cam.cy - cam.s * dot(q, B.u), d: dot(q, B.f) };
}

/** Экран → координаты вида на глубине d. */
export function unproject(cam: Cam, B: Basis, x: number, y: number, d: number): V3 {
  const a = (x - cam.cx) / cam.s, b = (cam.cy - y) / cam.s;
  return [0, 1, 2].map(k => B.r[k]! * a + B.u[k]! * b + B.f[k]! * d) as V3;
}

export const screenOf = (cam: Cam, B: Basis, frame: ViewFrame, p: V3) => project(cam, B, toView(frame, p));
export const worldAt = (cam: Cam, B: Basis, frame: ViewFrame, x: number, y: number, d: number): V3 => fromView(frame, unproject(cam, B, x, y, d));

/** Приблизить или отдалить в k раз так, чтобы точка экрана (x, y) осталась на месте. */
export function zoomAt(cam: Cam, k: number, x: number, y: number): void {
  const s = Math.min(5, Math.max(0.005, cam.s * k)); const kk = s / cam.s;
  cam.cx = x - (x - cam.cx) * kk; cam.cy = y - (y - cam.cy) * kk; cam.s = s;
}

/** Кадрировать: всё видно в прямоугольнике [x0, x0 + w] × [y0, y0 + h] с полями. Пусто — ноль в центре, 1 мм = 0,12 пикселя. */
export function fit(cam: Cam, B: Basis, qs: V3[], x0: number, y0: number, w: number, h: number): void {
  const a = qs.map(q => dot(q, B.r)), b = qs.map(q => dot(q, B.u));
  const amin = Math.min(0, ...a), amax = Math.max(0, ...a), bmin = Math.min(0, ...b), bmax = Math.max(0, ...b);
  if (amax - amin < 1 && bmax - bmin < 1) { cam.s = 0.12; cam.cx = x0 + w / 2 - 0.12 * amin; cam.cy = y0 + h / 2 + 0.12 * bmin; return; }
  const s = Math.min(5, Math.max(0.005, Math.min((w * 0.8) / Math.max(amax - amin, 500), (h * 0.8) / Math.max(bmax - bmin, 500))));
  cam.s = s; cam.cx = x0 + w / 2 - s * (amin + amax) / 2; cam.cy = y0 + h / 2 + s * (bmin + bmax) / 2;
}
