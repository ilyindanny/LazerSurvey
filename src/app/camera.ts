// Камера — одна на всё приложение. Поворот (yaw — вокруг вертикали, pitch — наклон вниз), масштаб и сдвиг; без
// перспективы. Плоские виды («Орто») — та же камера, повёрнутая точно на плоскость; 3D — та же камера, повёрнутая
// свободно. Поэтому переход между видами — просто плавный поворот этой камеры.
import type { Scene } from '../engine/scene.ts';
import { dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';
import { toView, type ViewFrame } from '../engine/view.ts';

/** Поворот камеры. */
export interface Turn { yaw: number; pitch: number }
/** Камера: поворот, масштаб (пикселей на мм) и где на экране начало координат вида. */
export interface Cam extends Turn { s: number; cx: number; cy: number }

/** Оси экрана в координатах вида: r — вправо, u — вверх, f — в глубину экрана (от зрителя). */
export interface Basis { r: V3; u: V3; f: V3 }

const rotZ = (v: V3, t: number): V3 => [v[0] * Math.cos(t) - v[1] * Math.sin(t), v[0] * Math.sin(t) + v[1] * Math.cos(t), v[2]];

/** Оси экрана при повороте: yaw 0, pitch 0 — спереди (от лазера на фронт), pitch 90° — сверху (фронт наверху экрана). */
export function basis(t: Turn): Basis {
  const c = Math.cos(t.pitch), s = Math.sin(t.pitch);
  return { r: rotZ([1, 0, 0], t.yaw), u: rotZ([0, -s, c], t.yaw), f: rotZ([0, -c, -s], t.yaw) };
}

/** Поворот, при котором смотрим вдоль f. Почти вертикально — как сверху (фронт наверху). */
export function turnAlong(f: V3): Turn {
  const n = unit(f);
  if (Math.abs(n[2]) > 0.999) return { yaw: 0, pitch: n[2] < 0 ? Math.PI / 2 : -Math.PI / 2 };
  return { yaw: Math.atan2(n[0], -n[1]), pitch: Math.asin(-n[2]) };
}

/** Что показывает плоский вид: план, фронт, вертикальная плоскость вдоль линии или плоскость грани. */
export type Look = { kind: 'top' } | { kind: 'front' } | { kind: 'line'; id: string } | { kind: 'face'; id: string };
export const LOOK_NAME = { top: 'Сверху', front: 'Спереди', line: 'По линии', face: 'По грани' } as const;

/**
 * С какой стороны плоскости смотреть (n — её нормаль, p0 — точка на ней). По порядку, пока не станет ясно:
 * со стороны лазера; со стороны, где больше чертежа (изнутри комнаты); с той стороны, откуда смотрит обычный 3D.
 * Возвращает направление взгляда f.
 */
export function facing(n: V3, p0: V3, sc: Scene, frame: ViewFrame, std: Turn): V3 {
  const f = unit(n);
  const side = (eye: V3) => dot(sub(eye, p0), f);
  const laser = side(toView(frame, [0, 0, 0]));
  if (Math.abs(laser) > 1) return laser > 0 ? scale(f, -1) : f;
  const qs = [...sc.nodes.values()].map(x => toView(frame, x.p)); const c: V3 = [0, 0, 0];
  for (const q of qs) for (let k = 0; k < 3; k++) c[k] += q[k]! / qs.length;
  const mid = side(c);
  if (Math.abs(mid) > 1) return mid > 0 ? scale(f, -1) : f;
  return dot(f, basis(std).f) < 0 ? scale(f, -1) : f;
}

/** Плоский вид: поворот камеры и точка плоскости, в которой рисуем. null — того, на что смотреть, уже нет. */
export function lookTurn(look: Look, sc: Scene, frame: ViewFrame, std: Turn): { turn: Turn; at: V3 } | null {
  if (look.kind === 'top') return { turn: { yaw: 0, pitch: Math.PI / 2 }, at: [0, 0, 0] };
  if (look.kind === 'front') return { turn: { yaw: 0, pitch: 0 }, at: [0, 0, 0] };
  if (look.kind === 'line') {
    const l = sc.lines.get(look.id); if (!l) return null;
    const a = toView(frame, sc.p(l.a)), b = toView(frame, sc.p(l.b)); const d: V3 = [b[0] - a[0], b[1] - a[1], 0];
    const n: V3 = norm(d) > 1e-6 ? [d[1], -d[0], 0] : [0, -1, 0];           // вертикальная плоскость вдоль линии
    return { turn: turnAlong(facing(n, a, sc, frame, std)), at: a };
  }
  const fc = sc.faces.get(look.id); if (!fc) return null;
  const P = fc.loop.map(id => toView(frame, sc.p(id))); const n: V3 = [0, 0, 0];
  for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
  if (norm(n) < 1e-9) return null;
  if (Math.abs(unit(n)[2]) > 0.9) return { turn: { yaw: 0, pitch: Math.PI / 2 }, at: P[0]! };   // пол, потолок — как сверху
  return { turn: turnAlong(facing(n, P[0]!, sc, frame, std)), at: P[0]! };
}

/** Из плоского вида в 3D: тот же взгляд, чуть подкрученный к обычному 3D (k — доля пути, 0 — без поворота). */
export function hint3d(from: Turn, std: Turn, k: number): Turn {
  return { yaw: from.yaw + k * std.yaw, pitch: from.pitch + k * (std.pitch - from.pitch) };
}

/** Угол поворота кратчайшим путём (для плавного перехода). */
export const angleDiff = (a: number, b: number): number => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };

/** Координаты вида → экран; d — глубина вдоль f (чем больше, тем дальше от зрителя). */
export function project(cam: Cam, B: Basis, q: V3): { x: number; y: number; d: number } {
  return { x: cam.cx + cam.s * dot(q, B.r), y: cam.cy - cam.s * dot(q, B.u), d: dot(q, B.f) };
}

/** Экран → координаты вида на глубине d. */
export function unproject(cam: Cam, B: Basis, x: number, y: number, d: number): V3 {
  const a = (x - cam.cx) / cam.s, b = (cam.cy - y) / cam.s;
  return [0, 1, 2].map(k => B.r[k]! * a + B.u[k]! * b + B.f[k]! * d) as V3;
}


/** Приблизить или отдалить в k раз так, чтобы точка экрана (x, y) осталась на месте. */
export function zoomAt(cam: Cam, k: number, x: number, y: number): void {
  const s = Math.min(5, Math.max(0.005, cam.s * k)); const kk = s / cam.s;
  cam.cx = x - (x - cam.cx) * kk; cam.cy = y - (y - cam.cy) * kk; cam.s = s;
}

/** Кадрировать: всё видно в прямоугольнике [x0, x0 + w] × [y0, y0 + h] с полями. Пусто — ноль в центре, по ширине emptyMm. */
export function fit(cam: Cam, B: Basis, qs: V3[], x0: number, y0: number, w: number, h: number, emptyMm = 6500): void {
  const a = qs.map(q => dot(q, B.r)), b = qs.map(q => dot(q, B.u));
  const amin = Math.min(0, ...a), amax = Math.max(0, ...a), bmin = Math.min(0, ...b), bmax = Math.max(0, ...b);
  if (amax - amin < 1 && bmax - bmin < 1) { const s0 = w / emptyMm; cam.s = s0; cam.cx = x0 + w / 2 - s0 * amin; cam.cy = y0 + h / 2 + s0 * bmin; return; }
  const s = Math.min(5, Math.max(0.005, Math.min((w * 0.8) / Math.max(amax - amin, 500), (h * 0.8) / Math.max(bmax - bmin, 500))));
  cam.s = s; cam.cx = x0 + w / 2 - s * (amin + amax) / 2; cam.cy = y0 + h / 2 + s * (bmin + bmax) / 2;
}
