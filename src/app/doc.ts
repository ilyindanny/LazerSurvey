// Документ зоны и отмена. Документ — чертёж движка (одна правда) в виде текста; отмена — прежний текст.
import { Scene, type SceneData } from '../engine/scene.ts';

export const ZONE_FORMAT = 'laser-survey-zone';

export interface ZoneDoc { format: typeof ZONE_FORMAT; version: 1; scene: SceneData }

/** Новый чертёж: только узел нуля (неподвижный крестик). Пока лазер не поставлен, система лазера совпадает с нулём. */
export function newScene(): Scene {
  const s = new Scene(); const z = s.node([0, 0, 0], 'zero'); s.zero = { node: z, dir: z };
  return s;
}

export function zoneToText(sc: Scene): string {
  const d: ZoneDoc = { format: ZONE_FORMAT, version: 1, scene: sc.toJSON() };
  return JSON.stringify(d);
}

/** Текст зоны → чертёж. Чужой или старый формат — null (зона откроется пустой). */
export function zoneFromText(text: string | null): Scene | null {
  if (!text) return null;
  try {
    const d = JSON.parse(text) as ZoneDoc;
    if (d.format !== ZONE_FORMAT || d.version !== 1) return null;
    return Scene.fromJSON(d.scene);
  } catch { return null; }
}

/** Отмена и возврат: каждый шаг — чертёж до правки. Живёт до закрытия зоны. */
export class History {
  private past: string[] = [];
  private future: string[] = [];
  private limit: number;
  constructor(limit = 300) { this.limit = limit; }
  /** Запомнить чертёж до правки. */
  push(before: string): void { this.past.push(before); if (this.past.length > this.limit) this.past.shift(); this.future = []; }
  undo(current: string): string | null { const p = this.past.pop(); if (p === undefined) return null; this.future.push(current); return p; }
  redo(current: string): string | null { const f = this.future.pop(); if (f === undefined) return null; this.past.push(current); return f; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
}
