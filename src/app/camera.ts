// Камера — одна на всё приложение. Поворот (yaw — вокруг вертикали, pitch — наклон вниз), масштаб и сдвиг; в 3D —
// перспектива (решение 057, research/015-perspective). Плоские виды («Орто») — та же камера, повёрнутая точно на
// плоскость, без перспективы; 3D — та же камера, повёрнутая свободно. Переход между видами — плавный поворот этой камеры.
import { add, cross, dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';

/** Поворот камеры. */
export interface Turn { yaw: number; pitch: number }
/**
 * Камера: поворот, масштаб s (пикселей на мм) и где на экране начало координат вида (cx, cy) — так видна плоскость
 * резкости. Перспектива (057): fov — угол обзора по ширине экрана, радианы (0 или нет — параллельный вид); fd — глубина
 * плоскости резкости (на ней масштаб ровно s); px, py — середина места под чертёж, куда смотрит глаз; pw — половина
 * его ширины (по ней угол обзора; нет — px).
 */
export interface Cam extends Turn { s: number; cx: number; cy: number; fov?: number; fd?: number; px?: number; py?: number; pw?: number }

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

/** Нормаль многоугольника (по Ньюэллу; длина — удвоенная площадь). */
export function newell(P: V3[]): V3 {
  const n: V3 = [0, 0, 0];
  for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
  return n;
}

/**
 * Плоский вид: как повёрнута камера, как он называется и точка плоскости, в которой рисуем. cut — вид открыт на выбранное:
 * разрез по этой плоскости (что перед ней — светлее и не мешает), держится, пока ты в этом виде.
 */
/** Плоский вид: поворот, плоскость рисования через at; cut — разрез по ней; face — грань, по которой открыт вид (рисуешь
 *  на ней: гнутая — точка ложится на её поверхность, 076). */
export interface View { name: string; turn: Turn; at: V3; cut?: boolean; face?: string }

const Q = Math.PI / 2;
/** Прямые виды вдоль осей. Спереди — от лазера на фронт; слева — с левой стороны вправо и т. д. */
export const AXES = {
  top: { yaw: 0, pitch: Q }, bottom: { yaw: 0, pitch: -Q }, front: { yaw: 0, pitch: 0 },
  back: { yaw: 2 * Q, pitch: 0 }, left: { yaw: Q, pitch: 0 }, right: { yaw: -Q, pitch: 0 },
} as const satisfies Record<string, Turn>;
const AXIS_NAME = ['Спереди', 'Слева', 'Сзади', 'Справа'];
/** Горизонтальное направление взгляда: куда смотришь, если опустить или поднять голову (на плане — вверх по экрану). */
const ahead = (t: Turn): V3 => rotZ([0, -1, 0], t.yaw);
const yaw90 = (yaw: number) => Math.round(yaw / Q) * Q;

/** Ближайший прямой вид вдоль осей: наклон — к 0 или ±90°, поворот вокруг вертикали — к ближайшим 90°. */
export function axisView(t: Turn): View {
  const yaw = yaw90(t.yaw), pitch = Math.abs(t.pitch) >= Q / 2 ? Math.sign(t.pitch) * Q : 0;
  const name = pitch > 0 ? 'Сверху' : pitch < 0 ? 'Снизу' : AXIS_NAME[(((Math.round(yaw / Q)) % 4) + 4) % 4]!;
  return { name, turn: { yaw, pitch }, at: [0, 0, 0] };
}

/** Как лежат точки: 0 — одна точка (или ничего), 1 — на одной прямой (dir), 2 — в одной плоскости (n), 3 — объёмом. */
export function spanOf(P: V3[], tol = 0.5): { rank: 0 | 1 | 2 | 3; dir: V3; n: V3 } {
  const zero: V3 = [0, 0, 0]; if (!P.length) return { rank: 0, dir: zero, n: zero };
  const p0 = P[0]!, far = (fn: (p: V3) => number) => P.reduce((a, p) => (fn(p) > fn(a) ? p : a));
  const p1 = far(p => norm(sub(p, p0))); if (norm(sub(p1, p0)) <= tol) return { rank: 0, dir: zero, n: zero };
  const dir = unit(sub(p1, p0)), off = (p: V3) => norm(cross(sub(p, p0), dir));
  const p2 = far(off); if (off(p2) <= tol) return { rank: 1, dir, n: zero };
  const n = unit(cross(dir, sub(p2, p0)));
  return { rank: P.every(p => Math.abs(dot(sub(p, p0), n)) <= tol) ? 2 : 3, dir, n };
}

const AXIS_DIRS: V3[] = [[0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, -1], [0, 0, 1]];
const VIEW_NAME = ['Спереди', 'Сзади', 'Слева', 'Справа', 'Сверху', 'Снизу'];   // куда смотришь: вглубь, к лазеру, вправо (стоишь слева)…

/**
 * Откуда можно смотреть прямо, чтобы выбранное лежало плоско (решение 050). В плоскости — две стороны её нормали.
 * Линия — вертикальная плоскость через неё (как стена, к которой она относится); у вертикальной линии таких много:
 * плоскость грани, на которой она лежит, а если такой нет — ровно по осям. Точка, ничего или объём — шесть осей.
 * planes — плоскости граней (нормаль и точка).
 */
export function lookCandidates(S: V3[], planes: { n: V3; p: V3 }[], tol = 0.5): V3[] {
  const sp = spanOf(S, tol), both = (v: V3): V3[] => [v, scale(v, -1)];
  if (sp.rank === 2) return both(sp.n);
  if (sp.rank !== 1) return AXIS_DIRS;
  if (Math.abs(sp.dir[2]) < 0.999) return both(unit(cross(sp.dir, [0, 0, 1])));
  const own = planes.filter(pl => Math.abs(pl.n[2]) < 1e-3 && S.every(q => Math.abs(dot(sub(q, pl.p), pl.n)) <= tol)).flatMap(pl => both(pl.n));
  const raw = own.length ? own : AXIS_DIRS.slice(0, 4);
  return raw.filter((v, i) => raw.findIndex(w => dot(v, w) > 1 - 1e-9) === i);
}

/**
 * «Орто» (решение 050): наименьший поворот к прямому виду, в котором выбранное лежит плоско. Из кандидатов — тот, что
 * ближе всего к нынешнему взгляду. Если выбранное видно ребром (поровну: с плана на стену) — с той стороны, откуда
 * пришёл (back — вид, с которого ушёл на план); и там поровну — с той стороны, где середина чертежа (mid): на стену
 * смотришь изнутри, оттуда, где нарисовано остальное, сколько бы стен ни было и где бы ни стоял лазер (076); середина в
 * плоскости выбранного — куда смотришь по горизонтали.
 * Вертикаль остаётся вверх; прямо сверху или снизу — поворот вокруг вертикали к ближайшим 90° (план не крутится).
 * Плоскость рисования — через выбранное (не лежит плоско — через его дальнюю точку), без выбранного — через ноль.
 */
export function orthoView(S: V3[], planes: { n: V3; p: V3 }[], from: Turn, back?: Turn, mid?: V3): View {
  const f0 = basis(from).f, fb = back ? basis(back).f : null, ah = ahead(from);
  const c = S.length ? scale(S.reduce((a, q) => add(a, q), [0, 0, 0] as V3), 1 / S.length) : ([0, 0, 0] as V3);
  const inward = (v: V3) => (mid ? dot(v, sub(c, mid)) : 0);           // взгляд от середины чертежа к выбранному
  const better = (v: V3, a: V3) => {
    const d = dot(v, f0) - dot(a, f0); if (Math.abs(d) > 1e-6) return d > 0;
    const b = fb ? dot(v, fb) - dot(a, fb) : 0; if (Math.abs(b) > 1e-6) return b > 0;
    const m = inward(v) - inward(a); if (Math.abs(m) > 1) return m > 0;
    return dot(v, ah) > dot(a, ah) + 1e-6;
  };
  const f = lookCandidates(S, planes).reduce((a, v) => (better(v, a) ? v : a));
  const turn = Math.abs(f[2]) > 0.999 ? { yaw: yaw90(from.yaw), pitch: f[2] < 0 ? Q : -Q } : turnAlong(f);
  const k = AXIS_DIRS.findIndex(a => dot(a, f) > 0.9999);
  const at = S.length ? S.reduce((a, q) => (dot(q, f) > dot(a, f) ? q : a)) : ([0, 0, 0] as V3);
  return { name: k >= 0 ? VIEW_NAME[k]! : 'По выбранному', turn, at, cut: S.length > 0 };
}

/** Тот же плоский вид: поворот камеры и плоскость совпадают. */
export function sameView(a: View, b: View): boolean {
  const f = basis(a.turn).f;
  return Math.abs(angleDiff(a.turn.yaw, b.turn.yaw)) < 1e-6 && Math.abs(a.turn.pitch - b.turn.pitch) < 1e-6 && Math.abs(dot(f, a.at) - dot(f, b.at)) < 1;
}

/** Вид на плане: смотрим сверху (на нём рисуется стена). */
export const isPlan = (v: View | null): boolean => !!v && Math.abs(v.turn.pitch - Q) < 1e-9;

/** Из плоского вида в 3D: тот же взгляд, чуть подкрученный к обычному 3D (k — доля пути, 0 — без поворота). */
export function hint3d(from: Turn, std: Turn, k: number): Turn {
  return { yaw: from.yaw + k * std.yaw, pitch: from.pitch + k * (std.pitch - from.pitch) };
}

/**
 * Колесо без клавиш: приближает (мышь — Windows, Linux; строки вместо пикселей — колесо в Firefox) или двигает сцену
 * (Mac и iPad: там это два пальца по трекпаду). Отличить мышь от трекпада браузер не даёт, поэтому — по системе.
 */
export const wheelZooms = (deltaMode: number, platform: string): boolean => deltaMode !== 0 || !/Mac|iPhone|iPad|iPod/.test(platform);
/** Прокрутка колеса в пикселях (строки и страницы — в пиксели), не больше 300 за раз. */
export const wheelPx = (dy: number, mode: number): number => Math.max(-300, Math.min(300, mode === 1 ? dy * 33 : mode === 2 ? dy * 800 : dy));

/** Угол поворота кратчайшим путём (для плавного перехода). */
export const angleDiff = (a: number, b: number): number => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };

/** Ближе этого к глазу (мм) не рисуется и не выбирается: то, что за спиной или вплотную, отсекается. */
export const NEAR_MM = 20;

/**
 * Перспектива камеры: D — от глаза до плоскости резкости (мм), E — глаз, F — середина экрана на плоскости резкости
 * (координаты вида); null — параллельный вид. Глаз стоит напротив середины места под чертёж на D = pw / (s · tg(fov/2)): угол
 * обзора по ширине места под чертёж постоянен, приблизил (s больше) — глаз ближе, перспектива не пропадает.
 */
export function eye(cam: Cam, B: Basis): { D: number; E: V3; F: V3 } | null {
  const fov = cam.fov ?? 0, px = cam.px ?? 0, py = cam.py ?? 0; if (fov < 1e-4 || px <= 0) return null;
  const D = (cam.pw ?? px) / (cam.s * Math.tan(fov / 2)), a = (px - cam.cx) / cam.s, b = (cam.cy - py) / cam.s;
  const F = add(add(scale(B.r, a), scale(B.u, b)), scale(B.f, cam.fd ?? 0));
  return { D, E: sub(F, scale(B.f, D)), F };
}

/**
 * Координаты вида → экран. d — глубина вдоль f (чем больше, тем дальше от зрителя: по ней порядок и разрез); z — от
 * глаза (в параллельном виде — бесконечность); видно только z > NEAR_MM. На плоскости резкости — как в параллельном виде.
 */
export function project(cam: Cam, B: Basis, q: V3): { x: number; y: number; d: number; z: number } {
  const P = eye(cam, B), d = dot(q, B.f);
  if (!P) return { x: cam.cx + cam.s * dot(q, B.r), y: cam.cy - cam.s * dot(q, B.u), d, z: Infinity };
  const z = d - dot(P.E, B.f), k = P.D / Math.max(z, 1e-6), w = sub(q, P.F);
  return { x: (cam.px ?? 0) + cam.s * k * dot(w, B.r), y: (cam.py ?? 0) - cam.s * k * dot(w, B.u), d, z };
}

/** Луч взгляда под точкой экрана: начало o и направление dir (dir · f = 1). Параллельный вид — лучи параллельны f. */
export function ray(cam: Cam, B: Basis, x: number, y: number): { o: V3; dir: V3 } {
  const P = eye(cam, B);
  if (!P) return { o: add(scale(B.r, (x - cam.cx) / cam.s), scale(B.u, (cam.cy - y) / cam.s)), dir: B.f };
  const k = cam.s * P.D;
  return { o: P.E, dir: add(B.f, add(scale(B.r, (x - (cam.px ?? 0)) / k), scale(B.u, ((cam.py ?? 0) - y) / k))) };
}

/** Экран → точка на глубине d (вдоль f) под этой точкой экрана. */
export function unproject(cam: Cam, B: Basis, x: number, y: number, d: number): V3 {
  const r = ray(cam, B, x, y); return add(r.o, scale(r.dir, d - dot(r.o, B.f)));
}

/**
 * Перенести плоскость резкости на глубину fd так, чтобы на экране ничего не сдвинулось: глаз и угол те же, меняются
 * масштаб и сдвиг (в параллельном виде — только запись fd). Так при повороте середина выбранного стоит на месте, а
 * плавный переход между видами ведёт её ровно. Глубина за спиной глаза — не переносится.
 */
export function regauge(cam: Cam, B: Basis, fd: number): void {
  const P = eye(cam, B); if (!P) { cam.fd = fd; return; }
  const D = fd - dot(P.E, B.f); if (D <= NEAR_MM) return;
  const s = (cam.s * P.D) / D, px = cam.px ?? 0, py = cam.py ?? 0;
  cam.s = s; cam.cx = px - s * dot(P.E, B.r); cam.cy = py + s * dot(P.E, B.u); cam.fd = fd;
}

/** Отрезок a–b, видимый глазу: отсечённый по ближней плоскости (null — целиком за спиной). Параллельный вид — как есть. */
export function clipSeg(cam: Cam, B: Basis, a: V3, b: V3): [V3, V3] | null {
  const P = eye(cam, B); if (!P) return [a, b];
  const c = dot(P.E, B.f) + NEAR_MM, da = dot(a, B.f) - c, db = dot(b, B.f) - c;
  if (da <= 0 && db <= 0) return null; if (da > 0 && db > 0) return [a, b];
  const m = add(a, scale(sub(b, a), da / (da - db)));
  return da > 0 ? [a, m] : [m, b];
}

/** Многоугольник, видимый глазу: отсечённый по ближней плоскости (Сазерленд — Ходжмен; пусто — за спиной). */
export function clipPoly(cam: Cam, B: Basis, P: V3[]): V3[] {
  const e = eye(cam, B); if (!e) return P;
  const c = dot(e.E, B.f) + NEAR_MM, out: V3[] = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[i]!, b = P[(i + 1) % P.length]!, da = dot(a, B.f) - c, db = dot(b, B.f) - c;
    if (da > 0) out.push(a);
    if ((da > 0) !== (db > 0)) out.push(add(a, scale(sub(b, a), da / (da - db))));
  }
  return out;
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
  const d = qs.map(q => dot(q, B.f)); cam.fd = (Math.min(...d) + Math.max(...d)) / 2;   // плоскость резкости — через середину
}
