// Документ зоны и отмена. Документ — чертёж движка (одна правда) плюс то, что помнят инструменты о ровных фигурах
// (стена помнит высоту, пока её не сломали). Отмена — прежний текст документа.
import appCfg from '../config/app.json' with { type: 'json' };
import { laserPose, placeLaser } from '../engine/laser.ts';
import { faceFrame, inPolygon, Scene, to2, type SceneData } from '../engine/scene.ts';
import { add, dist, dot, norm, scale, sub, type V3 } from '../engine/vec.ts';

export const ZONE_FORMAT = 'laser-survey-zone';

/**
 * Стена — инструмент, не объект движка. Змейка на плане: низ (узлы по порядку), верх (над каждым узлом низа), грань на
 * каждый отрезок. Пока верх стоит точно над низом на одной высоте, стену можно поднять или опустить целиком; дёрнули
 * узел — запись пропадает, остаются обычные линии и грани.
 */
export interface WallRec { id: string; bottom: string[]; top: string[]; faces: string[]; height: number; closed: boolean }

export interface Zone { sc: Scene; walls: WallRec[] }
interface ZoneDoc { format: typeof ZONE_FORMAT; version: 1; scene: SceneData; walls?: WallRec[] }

/**
 * Новый чертёж: ноль (знак вида, 069) и лазер. Лазер стоит над нулём ровно, на полу (горизонт на высоте
 * корпуса — laserHeightMm); дальше его переставляют, поворачивают и поднимают туда, где он стоял на замере
 * (research/016-laser).
 */
export function newScene(): Scene {
  const s = new Scene(); s.zero = { at: [0, 0, 0], angle: 0 };
  placeLaser(s, [0, 0, appCfg.laserHeightMm], 0);
  return s;
}
export const newZone = (): Zone => ({ sc: newScene(), walls: [] });

export function zoneToText(z: Zone): string {
  const d: ZoneDoc = { format: ZONE_FORMAT, version: 1, scene: z.sc.toJSON(), walls: z.walls };
  return JSON.stringify(d);
}

/** Текст зоны → зона. Чужой или старый формат — null (зона откроется пустой). */
export function zoneFromText(text: string | null): Zone | null {
  if (!text) return null;
  try {
    const d = JSON.parse(text) as ZoneDoc;
    if (d.format !== ZONE_FORMAT || d.version !== 1) return null;
    const sc = Scene.fromJSON(d.scene);
    // до 069 ноль был узлом: знак встал на его место (Scene.fromJSON); узел, на котором ничего нет, уходит
    const z0 = d.scene.zero && 'node' in d.scene.zero ? d.scene.zero.node : null;
    if (z0 && sc.nodes.has(z0) && ![...sc.lines.values()].some(l => l.a === z0 || l.b === z0) && ![...sc.faces.values()].some(f => f.loop.includes(z0) || f.inner.includes(z0))
      && !sc.meas.some(m => (m.kind === 'coord' ? m.node === z0 : m.from === z0 || m.to === z0)) && ![...sc.objs.values()].some(o => o.nodes.includes(z0))) sc.nodes.delete(z0);
    // зона, записанная до лазера: лазер стоял в нуле ниже пола (горизонт на полу) — ставим на пол, чертёж стоит
    if (!d.scene.laser && sc.zero) { const p = laserPose(sc); placeLaser(sc, add(p.at, [0, 0, appCfg.laserHeightMm]), p.psi); }
    return { sc, walls: (d.walls ?? []).map(w => ({ ...w, bottom: [...w.bottom], top: [...w.top], faces: [...w.faces] })) };
  } catch { return null; }
}

/**
 * Чей узел верха: стены, которая завела его первой. Новая стена, начатая от старой на той же высоте, делит с ней узел
 * верха на стыке — он остаётся за старой стеной.
 */
const ownTop = (walls: WallRec[], w: WallRec, t: string): boolean => walls.find(x => x.top.includes(t)) === w;

/**
 * Стена ещё ровная: все узлы и грани на месте, свой верх точно над низом на высоте стены (стык со старой — её), у грани
 * отрезка — четыре угла змейки по порядку, а остальные точки её обхода лежат на кромках между углами (точка, поставленная
 * на стену, стену не ломает; сдвинули её с кромки — стена становится линиями и гранями).
 */
export function wallRegular(sc: Scene, w: WallRec, walls: WallRec[] = [w]): boolean {
  if (w.top.length !== w.bottom.length || w.faces.length !== w.bottom.length - (w.closed ? 0 : 1)) return false;
  for (let i = 0; i < w.bottom.length; i++) {
    const b = w.bottom[i]!, t = w.top[i]!; if (!sc.nodes.has(b) || !sc.nodes.has(t)) return false;
    if (ownTop(walls, w, t) && dist(add(sc.p(b), [0, 0, w.height]), sc.p(t)) > 0.01) return false;
  }
  return w.faces.every((fid, k) => {
    const f = sc.faces.get(fid), j = (k + 1) % w.bottom.length, want = [w.bottom[k]!, w.bottom[j]!, w.top[j]!, w.top[k]!];
    if (!f) return false;
    const at = want.map(c => f.loop.indexOf(c)); if (at.some(i => i < 0)) return false;
    for (let m = 0; m < 4; m++) {                                     // углы по порядку, между ними — точки на кромке
      const i0 = at[m]!, i1 = at[(m + 1) % 4]!, n = f.loop.length, span = (i1 - i0 + n) % n;
      const A = sc.p(want[m]!), Z = sc.p(want[(m + 1) % 4]!), u = sub(Z, A), L2 = dot(u, u);
      for (let s = 1; s < span; s++) {
        const p = sc.p(f.loop[(i0 + s) % n]!), t = L2 > 1e-12 ? dot(sub(p, A), u) / L2 : -1;
        if (t <= 0 || t >= 1 || norm(sub(p, add(A, scale(u, t)))) > 0.5) return false;
      }
    }
    return at.reduce((s, _, m) => s + ((at[(m + 1) % 4]! - at[m]! + f.loop.length) % f.loop.length), 0) === f.loop.length;   // обошли один раз
  });
}

/**
 * Запись стены сверяется со сценой: угол, у которого ушли оба узла (грани по обе стороны слились в одну, 061), и
 * ушедшие грани уходят из записи; остальное должно сходиться (wallRegular). Сломанные стены — уже просто линии и грани.
 * По кругу: со сломанной стеной её стык переходит к следующей.
 */
export function pruneWalls(sc: Scene, walls: WallRec[]): WallRec[] {
  let cur = walls.map(w => {
    const keep = w.bottom.map((b, i) => sc.nodes.has(b) || sc.nodes.has(w.top[i]!));
    return { ...w, bottom: w.bottom.filter((_, i) => keep[i]), top: w.top.filter((_, i) => keep[i]), faces: w.faces.filter(f => sc.faces.has(f)) };
  });
  for (;;) { const next = cur.filter(w => wallRegular(sc, w, cur)); if (next.length === cur.length) return next; cur = next; }
}

/** Высота стены замерена (068): у её верха есть число по высоте — высоту держит число, рукой не меняется. */
export function wallHeightMeasured(sc: Scene, w: WallRec, walls: WallRec[] = [w]): boolean {
  return w.top.some(t => ownTop(walls, w, t) && sc.measuredAxes(t).includes(2));
}

/**
 * Поднять или опустить ровную стену целиком: свой верх встаёт на новую высоту над низом. Стык со старой стеной
 * остаётся на её высоте — первый отрезок новой стены идёт к нему наклонно.
 */
export function setWallHeight(sc: Scene, w: WallRec, h: number, walls: WallRec[] = [w]): void {
  if (wallHeightMeasured(sc, w, walls)) return;
  const seats = wallSeats(sc, [w]);
  for (let i = 0; i < w.bottom.length; i++) if (ownTop(walls, w, w.top[i]!)) sc.moveNode(w.top[i]!, add(sc.p(w.bottom[i]!), [0, 0, h]) as V3);
  seat(sc, seats); w.height = h;
}

/**
 * Место точки на стене: на кромке — на прямой от угла c к углу o, в d от c (c — ближний угол); внутри грани (h задано)
 * — от ближнего нижнего угла c вдоль низа к o на d и на h выше, как окно.
 */
export interface Seat { n: string; c: string; o: string; d: number; h?: number }
/**
 * Точки ровных стен (решения 065, 066): на кромках — ближний угол и расстояние до него; на самой стене (точки грани) —
 * ближний нижний угол, расстояние вдоль низа и высота, как у окна. Правка стены как стены — высота, угол на плане
 * ребром — держит их на местах (seat), стена остаётся ровной; точку, взятую рукой, двигаешь только её.
 */
export function wallSeats(sc: Scene, walls: WallRec[]): Seat[] {
  const out = new Map<string, Seat>();
  for (const w of walls) {
    const corner = new Set([...w.bottom, ...w.top]);
    w.faces.forEach((fid, k) => {
      const f = sc.faces.get(fid); if (!f) return;
      const b0 = w.bottom[k]!, b1 = w.bottom[(k + 1) % w.bottom.length]!, A = sc.p(b0), e = sub(sc.p(b1), A), u = [e[0], e[1], 0] as V3, Lh = norm(u);
      if (Lh > 1e-9) for (const x of f.inner) {                       // точки на самой стене — как окно
        if (out.has(x)) continue; const p = sc.p(x), t = dot(sub(p, A), u) / Lh;
        out.set(x, t <= Lh / 2 ? { n: x, c: b0, o: b1, d: t, h: p[2] - A[2] } : { n: x, c: b1, o: b0, d: Lh - t, h: p[2] - sc.p(b1)[2] });
      }
    });
    for (const fid of w.faces) {
      const L = sc.faces.get(fid)?.loop; if (!L) continue; const m = L.length;
      L.forEach((x, i) => {
        if (corner.has(x) || out.has(x)) return;
        let a = i; while (!corner.has(L[a]!)) a = (a - 1 + m) % m;
        let b = i; while (!corner.has(L[b]!)) b = (b + 1) % m;
        const da = dist(sc.p(x), sc.p(L[a]!)), db = dist(sc.p(x), sc.p(L[b]!));
        out.set(x, da <= db ? { n: x, c: L[a]!, o: L[b]!, d: da } : { n: x, c: L[b]!, o: L[a]!, d: db });
      });
    }
  }
  return [...out.values()];
}
/** Поставить точки на их кромки (после правки стены): в d от ближнего угла; точка держится за кромку (связь on). */
export function seat(sc: Scene, seats: Seat[]): void {
  for (const t of seats) {
    if (![t.n, t.c, t.o].every(id => sc.nodes.has(id))) continue;
    const A = sc.p(t.c), e = sub(sc.p(t.o), A);
    if (t.h !== undefined) {                                           // на стене: вдоль низа и вверх, грань её держит
      const u = [e[0], e[1], 0] as V3, L = norm(u); if (L < 1e-9) continue;
      sc.moveNode(t.n, add(add(A, scale(u, t.d / L)), [0, 0, t.h])); continue;
    }
    const L = norm(e); if (L < 1e-9) continue;
    const d = Math.min(t.d, L), at = add(A, scale(e, d / L)); sc.moveNode(t.n, at);
    if (dist(sc.p(t.n), at) > sc.snapTol) continue;                   // замеренное число держит точку не на кромке (068)
    sc.rels = sc.rels.filter(r => r.a !== t.n || r.kind !== 'on'); sc.rels.push({ kind: 'on', a: t.n, from: t.c, to: t.o, d });
  }
}

/** Отмена и возврат: каждый шаг — документ до правки. Живёт до закрытия зоны. */
export class History {
  private past: string[] = [];
  private future: string[] = [];
  private limit: number;
  constructor(limit = 300) { this.limit = limit; }
  /** Запомнить документ до правки. */
  push(before: string): void { this.past.push(before); if (this.past.length > this.limit) this.past.shift(); this.future = []; }
  undo(current: string): string | null { const p = this.past.pop(); if (p === undefined) return null; this.future.push(current); return p; }
  redo(current: string): string | null { const f = this.future.pop(); if (f === undefined) return null; this.past.push(current); return f; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
}

/** Точка лежит на грани: в её плоскости (до 0,5 мм) и внутри контура (на кромке — тоже: кромка держит своё, 064). */
export function liesOn(sc: Scene, fid: string, id: string): boolean {
  const f = sc.faces.get(fid); if (!f || f.obj || f.loop.includes(id)) return false;
  const P = f.loop.map(n => sc.p(n)), fr = faceFrame(P), p = sc.p(id);
  return Math.abs(dot(sub(p, fr.o), fr.n)) <= 0.5 && inPolygon(to2(fr, p), P.map(q => to2(fr, q)));
}
/**
 * Точка на грани держится за неё (решение 066, движок 4.5): узел, оказавшийся на грани, — в её точках (inner): поле
 * держит его на грани, едет с ней, место — от ближнего края и от низа, как окно. Узлы ids (по умолчанию все), кроме
 * узлов ровных объектов.
 */
export function holdOnFaces(sc: Scene, ids?: Iterable<string>): void {
  const objN = new Set([...sc.objs.values()].flatMap(o => o.nodes)), list = [...(ids ?? sc.nodes.keys())].filter(id => sc.nodes.has(id) && !objN.has(id));
  for (const f of sc.faces.values()) {
    if (f.obj) continue;
    for (const id of list) if (!f.inner.includes(id) && liesOn(sc, f.id, id)) f.inner.push(id);
  }
}
/** Правка рукой (065): точки, что уже не лежат на своих гранях (сдвинули точку или саму грань), их отпускают. */
export function releaseOffFaces(sc: Scene, faces: Iterable<string>, nodes: Iterable<string> = []): void {
  const ns = new Set(nodes);
  for (const f of sc.faces.values()) {
    if (f.obj) continue;
    const touched = [...faces].includes(f.id);
    f.inner = f.inner.filter(id => sc.nodes.has(id) && (!(touched || ns.has(id)) || liesOn(sc, f.id, id)));
  }
}
