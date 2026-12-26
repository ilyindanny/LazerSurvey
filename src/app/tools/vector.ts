// «Вектор» (этап 5; решения 001, 003, 017, 019, 078; docs/ui/tools/vector.md) — инструмент образмерки: прострел от
// известной точки до цели. Касание по точке — источник; второе касание — цель: стоящая точка или место на стене (там
// встаёт новая точка). Ось, которую вектор даёт цели, — его цвет: догадка по направлению на плане (порог 45°), две
// кнопки в меню вектора переключают; выбранный рукой цвет держится на следующие векторы, пока инструмент нажат. Сразу
// после постановки вектор выбран, курсор калькулятора — в его длине: набрал, Enter — пересчёт. Набранная длина до цели
// откладывает цель от источника в сторону, куда показываешь. Пока инструмент нажат, конец выбранного вектора — прицел:
// повёл — цель встаёт заново (последний шаг поправляется, 052). Кто задаёт — по тому, чем начали мерить (019); галочка
// «задаёт» перебивает, кольца нет (001).
import { plan } from '../../engine/solve.ts';
import type { Meas, Scene } from '../../engine/scene.ts';
import { norm, sub, type V3 } from '../../engine/vec.ts';
import type { App } from '../app.ts';
import { fmtNum } from '../field.ts';
import type { Field } from '../numbers.ts';
import type { Snap } from '../snap.ts';
import type { Tool } from './tool.ts';

export type VecMeas = Extract<Meas, { kind: 'vector' }>;
export const vecOf = (sc: Scene, id: string): VecMeas | undefined => sc.meas.find((m): m is VecMeas => m.kind === 'vector' && m.id === id);

/** Ось по направлению прострела на плане (решение 003): ближе к синему лучу — синяя, к зелёному — зелёная; поровну — синяя. */
export const axisOf = (d: V3): 0 | 1 => (Math.abs(d[1]) > Math.abs(d[0]) ? 1 : 0);

/**
 * Вектор в пересчёте: задаёт ли он ось цели; может ли задавать (замкнул бы кольцо — нет; у вектора без длины — каким
 * будет с длиной); сколько сейчас от источника до цели и расхождение с длиной (у проверки — то, что не сошлось).
 */
export function vectorState(sc: Scene, id: string): { setter: boolean; canSet: boolean; actual: number; diff: number | null } {
  const m = vecOf(sc, id)!, setter = m.length !== null && plan(sc).setters.has(id);
  const t = sc.clone(), mt = vecOf(t, id)!; mt.setter = true; if (mt.length === null) mt.length = 1;
  const actual = norm(sub(sc.p(m.to), sc.p(m.from)));
  return { setter, canSet: plan(t).setters.has(id), actual, diff: m.length === null ? null : m.length - actual };
}

/** Вектор, который задаёт точке ось, если есть. */
export function vectorInto(sc: Scene, node: string, axis: 0 | 1 | 2): VecMeas | undefined {
  const set = plan(sc).setters;
  return sc.meas.find((m): m is VecMeas => m.kind === 'vector' && m.to === node && m.axis === axis && set.has(m.id));
}

/** Один выбранный вектор. */
export const selVector = (app: App): VecMeas | undefined => {
  const ids = [...app.sel].filter(k => k.startsWith('v:')); return ids.length === 1 && app.sel.size === 1 ? vecOf(app.sc, ids[0]!.slice(2)) : undefined;
};

export const vectorTool: Tool = {
  id: 'vector',
  name: 'Вектор',
  mode: 'meas',
  hint: app => (app.chain ? 'Касание — цель: точка, линия или место на стене, там встанет точка. Длина — отложить от источника' : 'Касание по точке, у линии или по стене — откуда прострел'),
  click(app: App, x: number, y: number) { const s = app.chain ? app.stepAt(x, y) : app.placeOf(x, y); if (s) vectorTool.at(app, s); else if (!app.chain) app.note('Вектор начинается от точки, линии или стены'); },
  at(app: App, s0: Snap) {
    // касание по точке — эта точка, на какой бы глубине она ни была (на плане видна и точка на высоте)
    const s: Snap = s0.kind === 'proj' && s0.of && app.sc.nodes.has(s0.of) ? { q: app.viewOf(s0.of), node: s0.of, kind: 'node' } : s0;
    if (!app.chain) {
      // начало — точка, линия или стена (087): на линии и на стене точка встанет вместе с вектором (один шаг)
      if (!s.node && !s.lines?.length && !app.onFace(s.q)) { app.note('Вектор начинается от точки, линии или стены'); return; }
      app.startChain(s); return;
    }
    const from0 = app.chain.node; if (s.node && s.node === from0) { app.endChain(); return; }
    const src = { q: app.chain.q, lines: app.chain.on ?? [] };
    if (app.retarget) {                                                // повёл конец выбранного вектора — цель заново
      const id = app.retarget, old = vecOf(app.sc, id)?.to, from = from0!;
      app.recount(() => {
        const m = vecOf(app.sc, id), to = app.place(s); if (!m || to === from) return false;
        m.to = to; m.axis = app.vecAxis ?? axisOf(sub(app.sc.p(to), app.sc.p(from)));
        if (old && old !== to) app.dropEmpty(old);                        // прежняя цель осталась пустой — уходит
      });
      app.endChain(); if (!vecOf(app.sc, id)) return;
      app.sel = new Set([`v:${id}`]); if (vecOf(app.sc, id)!.length === null) app.edit.open('vlen', ''); app.render(); return;
    }
    const len = s.kind === 'held' ? app.held.get('len') ?? null : null; let id = '';
    // цель и вектор — один шаг отмены; с длиной — сразу пересчёт
    const done = app.recount(() => {
      const from = from0 ?? app.place(src), to = app.place(s); if (to === from) return false;
      id = app.sc.vector(from, to, app.vecAxis ?? axisOf(sub(app.sc.p(to), app.sc.p(from))), len);
    });
    app.endChain(); if (!done || !vecOf(app.sc, id)) return;
    app.sel = new Set([`v:${id}`]); app.edit.open('vlen', len === null ? '' : fmtNum(len)); app.render();
  },
  /** Длина выбранного вектора; стёр — вектор без длины («?»), ничего не задаёт. */
  selFields(app: App): Field[] {
    const v = selVector(app); if (!v) return [];
    return [{ key: 'vlen', label: 'длина', value: v.length, end: true, set: x => app.setVector(v.id, { length: x }), clear: () => app.setVector(v.id, { length: null }) }];
  },
};

/** Изменить вектор: длину, ось, «задаёт». Длина — больше нуля. */
export function patchVector(sc: Scene, id: string, p: { length?: number | null; axis?: 0 | 1; setter?: boolean }): string | void {
  const m = vecOf(sc, id); if (!m) return 'Вектора уже нет';
  if (p.length !== undefined && p.length !== null && p.length <= 0) return 'Длина больше нуля';
  if (p.length !== undefined) m.length = p.length;
  if (p.axis !== undefined) m.axis = p.axis;
  if (p.setter !== undefined) m.setter = p.setter;
}
