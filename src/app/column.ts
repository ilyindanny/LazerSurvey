// Вертикаль в приложении (решение 099, автор 2026-12-26). У кнопок точек в меню — «Вертикаль» и три высоты, каждая
// нажимается и отжимается (отжатая не работает, стирать не нужно). «Вертикаль» нажата — касание по стене ставит точки
// от пола до верха этой поверхности: низ, верх, все пересечения с линиями на ней и нажатые высоты от пола чертежа; все
// ждут оси нажатой кнопки. Вертикаль — линия через её точки (свои числа ломают её — так и рисуется); касание по линии —
// выбрана, в меню шапка (одно число всем по синей или зелёной оси) и столбик ячеек — числа точек, перебить можно любую.
// Касание кнопкой точки по линии вертикали — новая точка в ней, на своём месте по порядку.
import appCfg from '../config/app.json' with { type: 'json' };
import { surfaceTest } from '../engine/surface.ts';
import { faceFrame, type Scene } from '../engine/scene.ts';
import { add, dot, scale, sub, type V3 } from '../engine/vec.ts';
import { fromView, toView } from '../engine/view.ts';
import type { App } from './app.ts';
import { NEAR_MM, project } from './camera.ts';
import type { Field } from './numbers.ts';
import type { Hit, Snap } from './snap.ts';
import { vectorInto } from './tools/vector.ts';
import { verticalPoints } from './vertical.ts';

const KEY = 'ls.vertical';
/** «Вертикаль» и три высоты у кнопок точек: значение и нажата ли. */
export interface VertSet { on: boolean; hs: { v: number | null; on: boolean }[] }
export function loadVert(): VertSet {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (v && typeof v.on === 'boolean' && Array.isArray(v.hs) && v.hs.length === 3) return v; } catch { /* нет хранилища */ }
  return { on: false, hs: [{ v: 900, on: true }, { v: 1500, on: true }, { v: null, on: false }] };
}
export function saveVert(v: VertSet): void { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* не запомнится — не беда */ } }

/** Грань под местом q (координаты вида): из тех, на которых q лежит, — самая лицом к тебе. */
function faceAt(app: App, q: V3): string | null {
  const sc = app.sc, f = app.frame(), p = fromView(f, q), B = app.B();
  let best: { id: string; c: number } | null = null;
  for (const fc of sc.faces.values()) {
    if (fc.obj || !surfaceTest(sc, fc)(p)) continue;
    const c = Math.abs(dot(faceFrame(fc.loop.map(id => toView(f, sc.p(id)))).n, B.f)); if (!best || c > best.c) best = { id: fc.id, c };
  }
  return best?.id ?? null;
}

/**
 * «Вертикаль» нажата: касание по стене — точки по ней от пола до верха, ждут оси axis, одна вертикаль; выбрана она,
 * курсор — в верхней ждущей ячейке (Enter — вниз по столбику). Не по стене (пол, воздух) — false: ставится одна точка.
 */
export function makeVertical(app: App, s: Snap, axis: 0 | 1 | 2): boolean {
  const fid = faceAt(app, s.q); if (!fid) return false;
  const hs = app.vert.hs.filter(h => h.on && h.v !== null).map(h => h.v!);
  const vp = verticalPoints(app.polys(), app.segs(), fid, s.q, hs); if (vp.length < 2) return false;
  let cid = '';
  app.change(() => {
    const sc = app.sc, ids: string[] = [];
    for (const p of vp) { const id = app.place({ q: p.q, lines: p.lines }); if (!ids.includes(id)) ids.push(id); }
    for (const id of ids) if (app.measured(id, axis) === null) sc.request(id, axis, true);
    cid = sc.newId('c'); sc.cols.set(cid, { id: cid, pts: ids, head: [null, null] });
  });
  if (!app.sc.cols.has(cid)) return false;
  openCol(app, cid);
  return true;
}

/** Выбрать вертикаль: курсор — в первой ждущей ячейке (сверху по столбцу оси), если такая есть. */
export function openCol(app: App, cid: string): void {
  app.sel = new Set([`c:${cid}`]); app.snap = null; app.notice = '';
  const f = colFields(app).find(x => x.state === 'wait');
  if (f) app.numbers.focusField(f.key); else app.render();
}

/** Линия вертикали под касанием (не у её точки): вертикаль, отрезок k (между k-й и следующей точкой) и место на нём. */
export function colAt(app: App, x: number, y: number): { col: string; k: number; q: V3 } | null {
  const sc = app.sc, B = app.B(), f = app.frame(), r = app.hitPx(appCfg.pickLinePx), np = app.hitPx(appCfg.pickNodePx);
  let best: { col: string; k: number; q: V3; d: number } | null = null;
  for (const c of sc.cols.values()) {
    const V = c.pts.map(id => toView(f, sc.p(id))), P = V.map(v => project(app.cam, B, v));
    if (P.some(p => p.z > NEAR_MM && Math.hypot(p.x - x, p.y - y) <= np)) continue;            // у точки — это точка
    for (let k = 0; k + 1 < P.length; k++) {
      const a = P[k]!, b = P[k + 1]!; if (a.z <= NEAR_MM || b.z <= NEAR_MM) continue;
      const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy, t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L2)) : 0;
      const d = Math.hypot(x - a.x - t * vx, y - a.y - t * vy);
      if (d <= r && (!best || d < best.d)) best = { col: c.id, k, q: add(V[k]!, scale(sub(V[k + 1]!, V[k]!), t)), d };
    }
  }
  return best && { col: best.col, k: best.k, q: best.q };
}
export const colHits = (app: App, x: number, y: number): Hit[] => { const h = colAt(app, x, y); return h ? [{ kind: 'column', id: h.col }] : []; };

/** Касание кнопкой точки по линии вертикали — новая точка в ней на своём месте; ждёт оси axis, курсор — в её числе. */
export function addToCol(app: App, h: { col: string; k: number; q: V3 }, axis: 0 | 1 | 2): void {
  let id = '';
  app.change(() => {
    const sc = app.sc, c = sc.cols.get(h.col); if (!c) return false;
    id = sc.node(fromView(app.frame(), h.q)); if (c.pts.includes(id)) return false;
    c.pts.splice(h.k + 1, 0, id); if (app.measured(id, axis) === null) sc.request(id, axis, true);
  });
  if (!id || !app.sc.nodes.has(id)) return;
  app.sel = new Set([`n:${id}`]); app.snap = null; app.notice = ''; app.numbers.focusField(`m${axis}`);
}

/** Число точки по оси: своё, от шапки, от вектора или нет. */
function stateOf(sc: Scene, id: string, a: 0 | 1 | 2): { m: number | null; head: boolean } {
  const m = sc.meas.find(x => x.kind === 'coord' && x.node === id && x.axis === a);
  return m && m.kind === 'coord' ? { m: m.value, head: !!m.col } : { m: null, head: false };
}

/**
 * Поля выбранной вертикали — как у одной точки, только столбцами (синий, зелёный, высота): шапка синего и зелёного
 * (одно число всем; пусто — у каждой своё) и ячейки точек сверху вниз — своё число (перебивает шапку), от шапки, от
 * поля или ждёт; ось даёт вектор — ячейки нет. По столбцам: Enter идёт вниз по оси.
 */
export function colFields(app: App): Field[] {
  const cid = app.selCol(); if (!cid) return [];
  const sc = app.sc, c = sc.cols.get(cid)!, out: Field[] = [], rows = [...c.pts].reverse();
  for (const a of [0, 1] as const) out.push({ key: `ch${a}`, label: 'шапка', value: c.head[a], set: v => app.setHead(cid, a, v), clear: c.head[a] === null ? undefined : () => app.setHead(cid, a, null) });
  for (const a of [0, 1, 2] as const) for (const id of rows) {
    if (vectorInto(sc, id, a)) continue;
    const { m, head } = stateOf(sc, id, a);
    out.push({ key: `cc:${id}:${a}`, label: ['синий', 'зелёный', 'высота'][a]!, axis: a, value: Math.abs(m ?? sc.p(id)[a]!),
      state: m !== null ? (head ? 'head' : 'meas') : sc.requested(id, a) ? 'wait' : 'field',
      set: v => app.measure(id, a, v), clear: m !== null && !head ? () => app.unmeasure(id, a) : undefined });
  }
  return out;
}

/** Кружок оси над столбцом: ждёт ли вся вертикаль этой оси (как запрос у одной точки, 014). */
export function colReq(app: App, cid: string, a: 0 | 1 | 2): 'meas' | 'wait' | 'field' {
  const sc = app.sc, pts = sc.cols.get(cid)?.pts ?? [];
  if (pts.length && pts.every(id => app.measured(id, a) !== null || !!vectorInto(sc, id, a))) return 'meas';
  return pts.some(id => sc.requested(id, a)) ? 'wait' : 'field';
}

/** Высоты у кнопок точек: три поля; пусто — высоты нет. */
export function vertFields(app: App): Field[] {
  return app.vert.hs.map((h, i) => ({ key: `vh${i}`, label: 'высота', value: h.v,
    set: (v: number) => { app.vert.hs[i]!.v = v; app.vert.hs[i]!.on = true; saveVert(app.vert); app.render(); },
    clear: () => { app.vert.hs[i]!.v = null; saveVert(app.vert); app.render(); } }));
}
