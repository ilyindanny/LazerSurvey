// «Вектор» (этап 5; решения 001, 003, 017, 019, 078, 087, 088; docs/ui/tools/vector.md) — инструмент образмерки:
// прострел от известной точки до цели. Три стрелки (синяя, зелёная, сиреневая) — какую ось вектор задаёт цели; в меню
// вектора ось переключается, горит другая стрелка. Касание по точке, линии или стене — источник; второе касание — цель:
// точка, линия или место на стене (там встаёт точка). После постановки вектор выбран, курсор в его длине: набрал,
// Enter — пересчёт. Пока инструмент нажат, конец выбранного вектора можно повести — цель встаёт заново (052).
// Ось точки держит один — число или вектор, кто первый начал мерить; второй — проверка, перехватить нельзя (088).
import { plan } from '../../engine/solve.ts';
import type { Meas, Scene } from '../../engine/scene.ts';
import { norm, sub } from '../../engine/vec.ts';
import type { App } from '../app.ts';
import { colAt, makeVectorCol } from '../column.ts';
import { fmtNum } from '../field.ts';
import type { Field } from '../numbers.ts';
import type { Snap } from '../snap.ts';
import type { Tool } from './tool.ts';

export type VecMeas = Extract<Meas, { kind: 'vector' }>;
export const vecOf = (sc: Scene, id: string): VecMeas | undefined => sc.meas.find((m): m is VecMeas => m.kind === 'vector' && m.id === id);


/**
 * Вектор в пересчёте: задаёт ли он ось цели; может ли задавать (ось держит другой — число или вектор — нет, пока тот не
 * отпустит, 088; замкнул бы кольцо — нет; у вектора без длины — каким будет с длиной); кто держит; сколько сейчас от
 * источника до цели и расхождение с длиной (у проверки — то, что не сошлось).
 */
export function vectorState(sc: Scene, id: string): { setter: boolean; canSet: boolean; held: 'vector' | 'number' | null; actual: number; diff: number | null } {
  const m = vecOf(sc, id)!, set = plan(sc).setters, setter = m.length !== null && set.has(id);
  const by = sc.meas.find(o => o.id !== id && set.has(o.id) && (o.kind === 'coord' ? o.node : o.to) === m.to && o.axis === m.axis);
  const held = by ? (by.kind === 'coord' ? 'number' : 'vector') : null;
  const t = sc.clone(), mt = vecOf(t, id)!; mt.setter = true; if (mt.length === null) mt.length = 1;
  const actual = norm(sub(sc.p(m.to), sc.p(m.from)));
  return { setter, canSet: !held && plan(t).setters.has(id), held, actual, diff: m.length === null ? null : m.length - actual };
}

/** По каким осям вектор мог бы задавать цели (089): ось никто другой не держит и кольцо не замкнётся. */
export function vectorAxes(sc: Scene, id: string): boolean[] {
  const m = vecOf(sc, id)!, set = plan(sc).setters;
  return ([0, 1, 2] as const).map(a => {
    if (sc.meas.some(o => o.id !== id && set.has(o.id) && (o.kind === 'coord' ? o.node : o.to) === m.to && o.axis === a)) return false;
    const t = sc.clone(); patchVector(t, id, { axis: a, setter: true }); if (vecOf(t, id)!.length === null) vecOf(t, id)!.length = 1;
    return vectorState(t, id).setter;
  });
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
  click(app: App, x: number, y: number) {
    if (!app.chain) {                                                   // по линии вертикали — вектор во всю вертикаль (100)
      const h = colAt(app, x, y); if (h) { app.startChain({ q: h.q, kind: 'face', guides: [] }); app.chain!.col = h.col; app.chain!.at = h.q[2]; app.render(); return; }
    } else if (app.chain.col) {                                         // цель — стоящая вертикаль (109): ответная — она
      const h = colAt(app, x, y); if (h && h.col !== app.chain.col) { if (makeVectorCol(app, app.chain.col, { q: h.q, kind: 'face' }, app.chain.at ?? 0, h.col)) { app.chain = null; app.held.clear(); app.render(); } return; }
    }
    const s = app.chain ? app.stepAt(x, y) : app.placeOf(x, y); if (s) vectorTool.at(app, s); else if (!app.chain) app.note('Вектор начинается от точки, линии или стены'); },
  at(app: App, s0: Snap) {
    // касание по точке — эта точка, на какой бы глубине она ни была (на плане видна и точка на высоте)
    const s: Snap = s0.kind === 'proj' && s0.of && app.sc.nodes.has(s0.of) ? { q: app.viewOf(s0.of), node: s0.of, kind: 'node' } : s0;
    if (!app.chain) {
      // начало — точка, линия или стена (087): на линии и на стене точка встанет вместе с вектором (один шаг)
      if (!s.node && !s.lines?.length && !app.onFace(s.q)) { app.note('Вектор начинается от точки, линии или стены'); return; }
      app.startChain(s); return;
    }
    if (app.chain.col) {                                                // в точку вертикали — в эту вертикаль (109)
      const c = app.chain.col, at = app.chain.at ?? 0, tc = s.node ? [...app.sc.cols.values()].find(x => x.id !== c && x.pts.includes(s.node!))?.id : undefined;
      if (makeVectorCol(app, c, s, at, tc)) { app.chain = null; app.held.clear(); app.render(); } return;
    }
    const from0 = app.chain.node; if (s.node && s.node === from0) { app.endChain(); return; }
    // цель — во что упёрся: точка, линия, стена; в воздух вектор не ставится (091), кроме набранной длины
    if (s.kind !== 'held' && !app.touches(s)) { app.note('Цель — точка, линия или стена: в воздух вектор не ставится'); return; }
    const src = { q: app.chain.q, lines: app.chain.on ?? [] };
    if (app.retarget) {                                                // повёл конец выбранного вектора — цель заново
      const id = app.retarget, old = vecOf(app.sc, id)?.to, from = from0!;
      app.recount(() => {
        const m = vecOf(app.sc, id), to = app.place(s); if (!m || to === from) return false;
        m.to = to; m.axis = app.vecAxis;
        if (old && old !== to) app.dropEmpty(old);                        // прежняя цель осталась пустой — уходит
      });
      app.endChain(); if (!vecOf(app.sc, id)) return;
      app.sel = new Set([`v:${id}`]); if (vecOf(app.sc, id)!.length === null) app.edit.open('vlen', '', true); app.render(); return;
    }
    const len = s.kind === 'held' ? app.held.get('len') ?? null : null; let id = '';
    // цель и вектор — один шаг отмены; с длиной — сразу пересчёт
    const done = app.recount(() => {
      const from = from0 ?? app.place(src), to = app.place(s); if (to === from) return false;
      id = app.sc.vector(from, to, app.vecAxis, len);
    });
    app.endChain(); if (!done || !vecOf(app.sc, id)) return;
    app.sel = new Set([`v:${id}`]); app.edit.open('vlen', len === null ? '' : fmtNum(len), true); app.render();
  },
  /** Длина выбранного вектора; стёр — вектор без длины: ничего не задаёт, в поле серым — расстояние по чертежу, «поле» (088). */
  selFields(app: App): Field[] {
    const v = selVector(app); if (!v) return [];
    return [{ key: 'vlen', label: 'длина', value: v.length ?? norm(sub(app.sc.p(v.to), app.sc.p(v.from))), ...(v.length === null ? { state: 'field' as const } : {}), end: true,
      set: x => app.setVector(v.id, { length: x }), clear: () => app.setVector(v.id, { length: null }) }];
  },
};

/** Изменить вектор: длину, ось, «задаёт». Длина — больше нуля. */
export function patchVector(sc: Scene, id: string, p: { length?: number | null; axis?: 0 | 1 | 2; setter?: boolean }): string | void {
  const m = vecOf(sc, id); if (!m) return 'Вектора уже нет';
  if (p.length !== undefined && p.length !== null && p.length <= 0) return 'Длина больше нуля';
  if (p.length !== undefined) { sc.lengthOf(m, p.length); delete m.head; }     // своя длина — не от шапки (100)
  if (p.axis !== undefined) m.axis = p.axis;
  if (p.setter !== undefined) m.setter = p.setter;
}
