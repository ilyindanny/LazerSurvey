// Документ зоны и отмена. Документ — чертёж движка (одна правда) плюс то, что помнят инструменты о ровных фигурах
// (стена помнит высоту, пока её не сломали). Отмена — прежний текст документа.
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

/** Новый чертёж: только узел нуля (неподвижный крестик). Пока лазер не поставлен, система лазера совпадает с нулём. */
export function newScene(): Scene {
  const s = new Scene(); const z = s.node([0, 0, 0], 'zero'); s.zero = { node: z, dir: z };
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
    return { sc: Scene.fromJSON(d.scene), walls: (d.walls ?? []).map(w => ({ ...w, bottom: [...w.bottom], top: [...w.top], faces: [...w.faces] })) };
  } catch { return null; }
}

/** Стена ещё ровная: все узлы и грани на месте, верх точно над низом на высоте стены. */
export function wallRegular(sc: Scene, w: WallRec): boolean {
  if (w.top.length !== w.bottom.length || w.faces.length !== w.bottom.length - (w.closed ? 0 : 1)) return false;
  for (let i = 0; i < w.bottom.length; i++) {
    const b = w.bottom[i]!, t = w.top[i]!; if (!sc.nodes.has(b) || !sc.nodes.has(t)) return false;
    if (dist(add(sc.p(b), [0, 0, w.height]), sc.p(t)) > 0.01) return false;
  }
  return w.faces.every(f => sc.faces.has(f));
}

/** Поднять или опустить ровную стену целиком: верх встаёт на новую высоту над низом. */
export function setWallHeight(sc: Scene, w: WallRec, h: number): void {
  for (let i = 0; i < w.bottom.length; i++) sc.moveNode(w.top[i]!, add(sc.p(w.bottom[i]!), [0, 0, h]) as V3);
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
