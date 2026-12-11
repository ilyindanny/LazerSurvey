import type { Axis } from '../core/types.ts';
import { SurveyModel } from '../core/model.ts';

export interface HeightPreset {
  id: string;
  nameEn: string;
  nameRu: string;
  slots: (number | null)[]; // 6 fixed positions
}

export const DEFAULT_HEIGHT_PRESETS: HeightPreset[] = [
  { id: 'kitchen', nameEn: 'Kitchen', nameRu: 'Кухня', slots: [null, 130, 900, 1500, 2700, null] },
  { id: 'kitchen_plinth', nameEn: 'Kitchen + plinth', nameRu: 'Кухня с плинтусом', slots: [60, 130, 900, 1500, 2700, null] },
  { id: 'wardrobe', nameEn: 'Wardrobe', nameRu: 'Шкафы', slots: [null, 130, 1500, 2700, null, null] },
  { id: 'wardrobe_plinth', nameEn: 'Wardrobe + plinth', nameRu: 'Шкафы с плинтусом', slots: [60, 130, 1500, 2700, null, null] },
];

export interface KeypadFocus {
  pointId: string;
  axis: Axis;
}

/**
 * Finds the next empty requested slot for Enter-key traversal:
 * within current vertical (bottom-up or top-down), then clockwise to next vertical.
 */
export function nextRequestedSlot(
  m: SurveyModel,
  verticalOrder: string[][], // ordered clockwise; each inner array is point IDs bottom-to-top
  current: KeypadFocus | null,
  bottomUp = true
): KeypadFocus | null {
  const orderedPts: string[] = [];
  for (const v of verticalOrder) {
    const seq = bottomUp ? v : [...v].reverse();
    orderedPts.push(...seq);
  }
  const slotsOrder: KeypadFocus[] = [];
  for (const pid of orderedPts) {
    for (const ax of ['x', 'y', 'z'] as const) {
      const sl = m.slots.get(m.sid(pid, ax));
      if (sl && sl.request && !sl.filler) {
        slotsOrder.push({ pointId: pid, axis: ax });
      }
    }
  }
  if (!slotsOrder.length) return null;
  if (!current) return slotsOrder[0];
  const idx = slotsOrder.findIndex(s => s.pointId === current.pointId && s.axis === current.axis);
  return idx >= 0 && idx + 1 < slotsOrder.length ? slotsOrder[idx + 1] : slotsOrder[0];
}
