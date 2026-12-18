// Документ зоны и отмена. Документ — чертёж движка (одна правда) плюс то, что помнят инструменты о ровных фигурах
// (стена помнит высоту, пока её не сломали). Отмена — прежний текст документа.
import appCfg from '../config/app.json' with { type: 'json' };
import { laserPose, placeLaser } from '../engine/laser.ts';
import { Scene, type SceneData } from '../engine/scene.ts';
import { add, dist, type V3 } from '../engine/vec.ts';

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
 * Новый чертёж: узел нуля (неподвижный крестик) и лазер. Лазер стоит над нулём ровно, на полу (горизонт на высоте
 * корпуса — laserHeightMm); дальше его переставляют, поворачивают и поднимают туда, где он стоял на замере
 * (research/016-laser).
 */
export function newScene(): Scene {
  const s = new Scene(); const z = s.node([0, 0, 0], 'zero'); s.zero = { node: z, dir: z };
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

/** Стена ещё ровная: все узлы и грани на месте, свой верх точно над низом на высоте стены (стык со старой — её). */
export function wallRegular(sc: Scene, w: WallRec, walls: WallRec[] = [w]): boolean {
  if (w.top.length !== w.bottom.length || w.faces.length !== w.bottom.length - (w.closed ? 0 : 1)) return false;
  for (let i = 0; i < w.bottom.length; i++) {
    const b = w.bottom[i]!, t = w.top[i]!; if (!sc.nodes.has(b) || !sc.nodes.has(t)) return false;
    if (ownTop(walls, w, t) && dist(add(sc.p(b), [0, 0, w.height]), sc.p(t)) > 0.01) return false;
  }
  // грань отрезка — ровно четыре угла змейки: низ i, низ i+1, верх i+1, верх i (точку на ребре дала правка — уже не ровная)
  return w.faces.every((fid, k) => {
    const f = sc.faces.get(fid), j = (k + 1) % w.bottom.length, want = [w.bottom[k], w.bottom[j], w.top[j], w.top[k]];
    return !!f && f.loop.length === 4 && f.loop.every((x, m) => x === want[m]);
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

/**
 * Поднять или опустить ровную стену целиком: свой верх встаёт на новую высоту над низом. Стык со старой стеной
 * остаётся на её высоте — первый отрезок новой стены идёт к нему наклонно.
 */
export function setWallHeight(sc: Scene, w: WallRec, h: number, walls: WallRec[] = [w]): void {
  for (let i = 0; i < w.bottom.length; i++) if (ownTop(walls, w, w.top[i]!)) sc.moveNode(w.top[i]!, add(sc.p(w.bottom[i]!), [0, 0, h]) as V3);
  w.height = h;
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
