// Точки образмерки (решение 087): три кнопки без подписей — синяя, зелёная, сиреневая; нажатый цвет — ось, которую
// меряешь. Касание по точке, у линии или по стене — точка (на линии она делит линию, на стене — точка стены), у неё
// запрос этой оси («ждёт замера»), курсор — в её числе: набрал — Enter, пересчёт. Не набрал — ждёт; ткнул другим
// цветом — второе число, точка двухцветная. Кнопка нажата, пока не отожмёшь (как «Вектор»).
import { addToCol, colAt, makeVertical, openCol } from '../column.ts';
import { liesOn } from '../doc.ts';
import type { App } from '../app.ts';
import type { Snap } from '../snap.ts';
import type { Tool } from './tool.ts';

const AXES = [{ id: 'pb', axis: 0, name: 'синий' }, { id: 'pg', axis: 1, name: 'зелёный' }, { id: 'ph', axis: 2, name: 'высота' }] as const;

/** Точка по касанию: на точке — она, у линии — на линии, на стене — на стене; в воздухе не ставится. */
function placeAt(app: App, s0: Snap, axis: 0 | 1 | 2): void {
  // касание по точке — эта точка, на какой бы глубине она ни была (на плане видна и точка на высоте)
  const s: Snap = s0.kind === 'proj' && s0.of && app.sc.nodes.has(s0.of) ? { q: app.viewOf(s0.of), node: s0.of, kind: 'node' } : s0;
  let id: string | null = null;
  const done = app.change(() => {
    id = app.place(s); if (!id) return false;
    if (!s.node && !s.lines?.length && ![...app.sc.faces.keys()].some(f => liesOn(app.sc, f, id!))) return false;
    if (app.measured(id, axis) === null) app.sc.request(id, axis, true);
  });
  if (!done || !id || !app.sc.nodes.has(id)) { app.note('Точка встаёт на точку, на линию или на стену'); return; }
  app.numbers.commitPending(); app.sel = new Set([`n:${id}`]); app.snap = null; app.notice = ''; app.render();   // курсор — в ждущей оси (121)
}

export const pointTools: Tool[] = AXES.map(({ id, axis, name }) => ({
  id, name: `Точка: ${name}`, mode: 'meas' as const, dot: axis,
  hint: () => `Касание по точке, у линии или по стене — там точка, ждёт замера «${name}», курсор в её числе: набрал — Enter. Другой цвет — другая ось`,
  click(app: App, x: number, y: number) {
    // по линии вертикали — точка в неё (099); вертикаль видна торцом (вид сверху) — она выбрана: место по высоте не показать
    const h = colAt(app, x, y); if (h) { if (h.stack) openCol(app, h.col); else addToCol(app, h, axis); return; }
    const s = app.placeOf(x, y); if (!s) { app.note('Точка встаёт на точку, на линию или на стену'); return; }
    if (app.vert.on && makeVertical(app, s, axis)) return;                              // «Вертикаль» — от пола до верха
    placeAt(app, s, axis);
  },
  at(app: App, s: Snap) { placeAt(app, s, axis); },
}));

/** Кнопка точки по оси (поле m0…m2 в меню выбранной точки переключает нажатый цвет). */
export const pointToolOf = (axis: number): string => AXES[axis]!.id;
export const isPointTool = (id: string | null): boolean => AXES.some(a => a.id === id);
