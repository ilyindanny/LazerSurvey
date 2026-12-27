// Вертикаль в приложении (решение 099, автор 2026-12-26). У кнопок точек в меню — «Вертикаль» и три высоты, каждая
// нажимается и отжимается (отжатая не работает, стирать не нужно). «Вертикаль» нажата — касание по стене ставит точки
// от пола до верха этой поверхности: низ, верх, все пересечения с линиями на ней и нажатые высоты от пола чертежа; все
// ждут оси нажатой кнопки. Вертикаль — линия через её точки (свои числа ломают её — так и рисуется); касание по линии —
// выбрана, в меню шапка (одно число всем по синей или зелёной оси) и столбик ячеек — числа точек, перебить можно любую.
// Касание кнопкой точки по линии вертикали — новая точка в ней, на своём месте по порядку.
import appCfg from '../config/app.json' with { type: 'json' };
import { removePoint } from '../engine/edit.ts';
import { surfaceTest } from '../engine/surface.ts';
import { faceFrame, inPolygon, to2, type Scene } from '../engine/scene.ts';
import { add, dot, norm, scale, sub, type V3 } from '../engine/vec.ts';
import { fromView, toView, type ViewFrame } from '../engine/view.ts';
import type { App } from './app.ts';
import { NEAR_MM, project } from './camera.ts';
import type { Field } from './numbers.ts';
import type { Snap } from './snap.ts';
import { vecOf, vectorInto } from './tools/vector.ts';
import { columnAt, verticalPoints } from './vertical.ts';

const KEY = 'ls.vertical';
/** «Вертикаль» и три высоты у кнопок точек: значение и нажата ли. */
export interface VertSet { on: boolean; hs: { v: number | null; on: boolean }[] }
export function loadVert(): VertSet {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (v && typeof v.on === 'boolean' && Array.isArray(v.hs) && v.hs.length === 3) return v; } catch { /* нет хранилища */ }
  return { on: false, hs: [{ v: 900, on: true }, { v: 1500, on: true }, { v: null, on: false }] };
}
export function saveVert(v: VertSet): void { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* не запомнится — не беда */ } }

/**
 * Стена под местом q (координаты вида): из стоящих граней, на которых q лежит (и на крае — край стены тоже стена), —
 * самая лицом к тебе. Лежачие (пол, потолок, низ балки) вертикали не несут: на виде сверху под пальцем низ балки, а
 * вертикаль — по стене под ней.
 */
export function faceAt(app: App, q: V3): string | null {
  const sc = app.sc, f = app.frame(), p = fromView(f, q), B = app.B();
  let best: { id: string; c: number } | null = null;
  for (const fc of sc.faces.values()) {
    if (fc.obj) continue;
    const P = fc.loop.map(id => toView(f, sc.p(id))), fr = faceFrame(P); if (Math.abs(fr.n[2]!) > Math.sqrt(3) / 2) continue;
    // погнутая замерами стена — в пределах своей погнутости от средней плоскости (на виде сверху глубины касания нет)
    const m = scale(P.reduce((s, v) => add(s, v), [0, 0, 0] as V3), 1 / P.length), off = (v: V3) => Math.abs(dot(sub(v, m), fr.n)), tol = 1 + Math.max(...P.map(off));
    const P2 = P.map(v => to2(fr, v)), q2 = to2(fr, q);
    const onEdge = () => P2.some((a, i) => { const b = P2[(i + 1) % P2.length]!, wx = b[0] - a[0], wy = b[1] - a[1], k = Math.max(0, Math.min(1, ((q2[0] - a[0]) * wx + (q2[1] - a[1]) * wy) / Math.max(wx * wx + wy * wy, 1e-9))); return Math.hypot(a[0] + k * wx - q2[0], a[1] + k * wy - q2[1]) <= 1; });
    if (!surfaceTest(sc, fc)(p) && !(off(q) <= tol && (inPolygon(q2, P2) || onEdge()))) continue;
    const c = Math.abs(dot(fr.n, B.f)); if (!best || c > best.c) best = { id: fc.id, c };
  }
  return best?.id ?? null;
}

/**
 * «Вертикаль» нажата: касание по стене — точки по ней от пола до верха, ждут оси axis, одна вертикаль; выбрана она,
 * курсор — в верхней ждущей ячейке (Enter — вниз по столбику). Коснулся точки (угол на виде сверху, точка на стене) —
 * вертикаль через неё, она в ней. Вертикаль тут уже стоит — выбрана она, второй нет. Не по стене (пол, воздух) —
 * false: ставится одна точка.
 */
export function makeVertical(app: App, s: Snap, axis: 0 | 1 | 2): boolean {
  const sc = app.sc, f = app.frame(), node = s.node ?? (s.kind === 'proj' && s.of && sc.nodes.has(s.of) ? s.of : null);
  const q = node ? toView(f, sc.p(node)) : s.q;
  const fid = faceAt(app, q); if (!fid) return false;
  const hs = app.vert.hs.filter(h => h.on && h.v !== null).map(h => h.v!);
  const vp: { q: V3; lines: string[]; node?: string }[] = verticalPoints(app.polys(), app.segs(), fid, q, hs); if (vp.length < 2) return false;
  if (node && !vp.some(p => norm(sub(p.q, q)) <= 0.5)) { vp.push({ q, lines: [], node }); vp.sort((a, b) => a.q[2]! - b.q[2]!); }
  const at = (x: V3) => [...sc.nodes.keys()].find(id => norm(sub(toView(f, sc.p(id)), x)) <= 0.5);
  const lo = at(vp[0]!.q), hi = at(vp[vp.length - 1]!.q);
  const old = lo && hi ? [...sc.cols.values()].find(c => c.pts.includes(lo) && c.pts.includes(hi)) : undefined;
  if (old) { openCol(app, old.id); return true; }
  let cid = '';
  app.change(() => {
    const sc = app.sc, ids: string[] = [];
    for (const p of vp) { const id = app.place({ q: p.q, node: p.node, lines: p.lines }); if (!ids.includes(id)) ids.push(id); }
    for (const id of ids) if (app.measured(id, axis) === null) sc.request(id, axis, true);
    cid = sc.newId('c'); sc.cols.set(cid, { id: cid, pts: ids, head: [null, null] });
  });
  if (!app.sc.cols.has(cid)) return false;
  openCol(app, cid);
  return true;
}

/** Выбрать вертикаль: курсор — где поставит его меню (ждущая ячейка запрошенного столбика, с той стороны, откуда Enter, 121). */
export function openCol(app: App, cid: string): void {
  app.numbers.commitPending(); app.sel = new Set([`c:${cid}`]); app.snap = null; app.notice = ''; app.render();
}

/**
 * Линия вертикали под касанием (не у её точки): вертикаль, отрезок k (между k-й и следующей точкой) и место на нём.
 * Вертикаль видна торцом (вид сверху: на экране её высота короче касания) — под пальцем она вся, у какой бы её точки
 * ни коснулся (точки могли разойтись по замерам), stack; место — середина по высоте (там встанет вектор во всю вертикаль).
 */
export function colAt(app: App, x: number, y: number): { col: string; k: number; q: V3; stack: boolean } | null {
  const sc = app.sc, B = app.B(), f = app.frame(), r = app.hitPx(appCfg.pickLinePx), np = app.hitPx(appCfg.pickNodePx);
  let best: { col: string; k: number; q: V3; d: number; stack: boolean } | null = null;
  for (const c of sc.cols.values()) {
    const V = c.pts.map(id => toView(f, sc.p(id))), P = V.map(v => project(app.cam, B, v));
    const near = P.map(p => (p.z > NEAR_MM ? Math.hypot(p.x - x, p.y - y) : Infinity)).filter(d => d <= np);
    const lo = V[0]!, up = project(app.cam, B, add(lo, [0, 0, V[V.length - 1]![2]! - lo[2]!])), endOn = V.length > 1 && Math.hypot(up.x - P[0]!.x, up.y - P[0]!.y) <= r;
    if (endOn && near.length) {
      const d = Math.min(...near), zm = (V[0]![2]! + V[V.length - 1]![2]!) / 2;
      const k = Math.max(0, V.findIndex((v, i) => i + 1 < V.length && v[2]! <= zm && zm <= V[i + 1]![2]!)), a = V[k]!, b = V[Math.min(k + 1, V.length - 1)]!;
      const t = Math.abs(b[2]! - a[2]!) > 1e-9 ? (zm - a[2]!) / (b[2]! - a[2]!) : 0;
      if (!best || d < best.d) best = { col: c.id, k, q: add(a, scale(sub(b, a), t)), d, stack: true };
      continue;
    }
    if (near.length) continue;                                                                  // у точки — это точка
    for (let k = 0; k + 1 < P.length; k++) {
      const a = P[k]!, b = P[k + 1]!; if (a.z <= NEAR_MM || b.z <= NEAR_MM) continue;
      const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy, t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L2)) : 0;
      const d = Math.hypot(x - a.x - t * vx, y - a.y - t * vy);
      if (d <= r && (!best || d < best.d)) best = { col: c.id, k, q: add(V[k]!, scale(sub(V[k + 1]!, V[k]!), t)), d, stack: false };
    }
  }
  return best && { col: best.col, k: best.k, q: best.q, stack: best.stack };
}

/** Касание кнопкой точки по линии вертикали — новая точка в ней на своём месте; ждёт оси axis, курсор — в её числе. */
export function addToCol(app: App, h: { col: string; k: number; q: V3 }, axis: 0 | 1 | 2): void {
  let id = '';
  app.change(() => {
    const sc = app.sc, c = sc.cols.get(h.col); if (!c) return false;
    id = sc.node(fromView(app.frame(), h.q)); if (c.pts.includes(id)) return false;
    c.pts.splice(h.k + 1, 0, id); if (app.measured(id, axis) === null) sc.request(id, axis, true);
  });
  if (!id || !app.sc.nodes.has(id)) return;
  app.numbers.commitPending(); app.sel = new Set([`n:${id}`]); app.snap = null; app.notice = ''; app.render();   // курсор — в ждущей оси (121)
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
  for (const a of [0, 1] as const) out.push({ key: `ch${a}`, label: `${['синий', 'зелёный'][a]} — всем точкам`, value: c.head[a], set: v => app.setHead(cid, a, v), clear: c.head[a] === null ? undefined : () => app.setHead(cid, a, null) });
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

// ——— Вектор во всю вертикаль (решение 100) ———
// Вектор, начатый по линии вертикали (пунктир между точками), — во всю вертикаль: касание по стене — там ответная
// вертикаль на высотах её точек (точки на ножке не в счёт), высоты намертво; на экране один вектор, в меню — столбик
// длин сверху вниз и шапка (одна длина всем без своей). Кружок у длины — ждёт ли её ответная точка (как запрос).

/**
 * Ответная точка, чья пара ушла (104) — убрали вектор, удалили или поставили на ножку её точку-источник: запрос этой
 * оси, который ставил сам вектор, снимается; дальше — как у концов любого вектора (095): есть своё (свои числа, запросы
 * других осей, другие векторы в неё или из неё) — остаётся, ось падает на своё число или на поле, высота больше не
 * связана; нет — уходит. Угол чертежа стоит всегда. Ответ — ушла.
 */
export function releaseTarget(sc: Scene, to: string, axis: 0 | 1 | 2): boolean {
  if (!sc.nodes.has(to)) return false;
  if (!sc.meas.some(m => m.kind === 'vector' && m.to === to && m.axis === axis)) sc.request(to, axis, false);
  return !sc.own(to) && removePoint(sc, to);
}

/** Один выбранный вектор во всю вертикаль (рядом может быть выбрана и его ответная вертикаль). */
export function selVCol(app: App): string | undefined {
  const k = [...app.sel].filter(x => x.startsWith('g:')); return k.length === 1 && app.sc.vcols.has(k[0]!.slice(2)) ? k[0]!.slice(2) : undefined;
}

/**
 * От вертикали cid касанием s по стене: ответная вертикаль — вертикаль, как любая (099): от пола до верха этой стены,
 * её пересечения, а высоты — от источника (109); пары — от точек источника к точкам ответной на их высотах, ось —
 * нажатая стрелка, длин нет. Все точки ответной ждут этой оси (у верха над балкой источника пары нет — свой замер).
 * Там уже стоит вертикаль — точки в ней (одна на месте, 108). Выбраны вектор и ответная вертикаль; курсор — в верхней
 * ждущей длине. Ответ — встал.
 */
export function makeVectorCol(app: App, cid: string, s: Snap, at: number, tcol?: string): boolean {
  const c = app.sc.cols.get(cid); if (!c) return false;
  const f = app.frame(), src = c.pts.filter(id => !app.sc.stalks.has(id)), zs = src.map(id => toView(f, app.sc.p(id))[2]!);
  const T = tcol ? app.sc.cols.get(tcol) : undefined;
  let vp: { q: V3; lines: string[]; node?: string }[];
  if (T) {
    // цель — стоящая вертикаль: её точки; высоты источника, которых в ней нет, — на ней (на её отрезке, по линии под ним)
    const V = T.pts.map(id => ({ id, q: toView(f, app.sc.p(id)) })); vp = V.map(v => ({ q: v.q, lines: [], node: v.id }));
    for (const z of zs) {
      if (vp.some(p => Math.abs(p.q[2]! - z) <= 0.5)) continue;
      const k = V.findIndex((v, i) => i + 1 < V.length && v.q[2]! < z && z < V[i + 1]!.q[2]!); if (k < 0) continue;
      const a = V[k]!, b = V[k + 1]!, t = (z - a.q[2]!) / (b.q[2]! - a.q[2]!), q = add(a.q, scale(sub(b.q, a.q), t));
      const l = [...app.sc.lines.values()].find(l => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id));
      vp.push({ q, lines: l ? [l.id] : [] });
    }
    vp.sort((p, q) => p.q[2]! - q.q[2]!);
  } else {
    const fid = faceAt(app, s.q); if (!fid) { app.note('Вектор во всю вертикаль бьёт в стену: коснись стены'); return false; }
    vp = verticalPoints(app.polys(), app.segs(), fid, s.q, zs);
  }
  const tg = zs.map(z => vp.findIndex(p => Math.abs(p.q[2]! - z) <= 0.5));
  if (!tg.some(k => k >= 0)) { app.note('На этих высотах там стены нет'); return false; }
  const axis = app.vecAxis; let gid = '', tcid = '';
  const done = app.recount(() => {
    const sc = app.sc, pairs: string[] = [], ids = vp.map(p => app.place({ q: p.q, node: p.node, lines: p.lines }));
    const tpts = [...new Set(ids)].filter(id => !c.pts.includes(id));
    // ждут оси: новая ответная — вся (она для этого замера); стоящая — точки пар
    for (const [k, id] of ids.entries()) if (!c.pts.includes(id) && (!T || tg.includes(k)) && app.measured(id, axis) === null) sc.request(id, axis, true);
    src.forEach((a, k) => { const id = tg[k]! >= 0 ? ids[tg[k]!]! : null; if (id && tpts.includes(id)) pairs.push(sc.vector(a, id, axis, null)); });
    if (!pairs.length) return false;
    gid = sc.newId('g'); sc.vcols.set(gid, { id: gid, pairs, head: null, at, seen: [...c.pts] });
    for (const id of pairs) { const m = vecOf(sc, id); if (m) m.grp = gid; }
    // на одном месте — одна вертикаль (108): там уже стоит (угол меряют с двух сторон) — точки в неё, по высоте
    const old = T ?? [...sc.cols.values()].find(x => x.id !== cid && x.pts.some(id => tpts.includes(id)));
    if (old) { for (const id of tpts) if (!old.pts.includes(id)) old.pts.push(id); old.pts.sort((p, q) => toView(f, sc.p(p))[2]! - toView(f, sc.p(q))[2]!); tcid = old.id; }
    else { tcid = sc.newId('c'); sc.cols.set(tcid, { id: tcid, pts: tpts, head: [null, null] }); }
  });
  if (!done || !app.sc.vcols.has(gid)) return false;
  app.numbers.commitPending(); app.sel = new Set([`g:${gid}`, `c:${tcid}`]); app.snap = null; app.notice = ''; app.render();   // курсор — в ждущей длине (121)
  return true;
}

/** Поля вектора во всю вертикаль: шапка длины и длины пар сверху вниз (подпись — высота пары от пола). */
export function vcolFields(app: App): Field[] {
  const gid = selVCol(app); if (!gid) return [];
  const sc = app.sc, g = sc.vcols.get(gid)!, f = app.frame(), out: Field[] = [];
  out.push({ key: 'gh', label: 'длина — всем парам', value: g.head, set: v => app.setVHead(gid, v), clear: g.head === null ? undefined : () => app.setVHead(gid, null) });
  for (const vid of [...g.pairs].reverse()) {
    const m = vecOf(sc, vid); if (!m || !sc.nodes.has(m.from) || !sc.nodes.has(m.to)) continue;
    out.push({ key: `gl:${vid}`, label: `${Math.round(toView(f, sc.p(m.from))[2]!)}`, value: m.length ?? norm(sub(sc.p(m.to), sc.p(m.from))),
      state: m.length !== null ? (m.head ? 'head' : 'meas') : sc.requested(m.to, m.axis) ? 'wait' : 'field',
      set: x => app.setVector(vid, { length: x }), clear: m.length !== null && !m.head ? () => app.setVector(vid, { length: null }) : undefined });
  }
  return out;
}

/** Сдвиг на рожках (101) из системы лазера в координаты вида: направление, без переноса. */
export const offView = (f: ViewFrame, at: V3, off: V3 | undefined): V3 => (off ? sub(toView(f, add(at, off)), toView(f, at)) : [0, 0, 0]);

/**
 * Где на экране вектор во всю вертикаль: на высоте at — от линии источника до линии ответной (fa, fb — там его концы);
 * отодвинут на рожках (101) — нарисован со сдвигом (a, b), к концам ведут рожки.
 */
export function vcolDraw(app: App): { id: string; a: V3; b: V3; fa: V3; fb: V3; axis: 0 | 1 | 2; setter: boolean; length: number | null; actual: number; bad: boolean; key: string; lines: (number | null)[] }[] {
  const sc = app.sc, f = app.frame(), out: ReturnType<typeof vcolDraw> = [];
  const along = (V: V3[], z: number): V3 => {                         // точка ломаной на высоте z (за краем — край)
    if (z <= V[0]![2]!) return V[0]!; for (let k = 0; k + 1 < V.length; k++) { const a = V[k]!, b = V[k + 1]!; if (z <= b[2]!) { const t = (z - a[2]!) / Math.max(b[2]! - a[2]!, 1e-9); return add(a, scale(sub(b, a), t)); } }
    return V[V.length - 1]!;
  };
  for (const g of sc.vcols.values()) {
    const ms = g.pairs.map(id => vecOf(sc, id)).filter(m => !!m && sc.nodes.has(m.from) && sc.nodes.has(m.to)) as NonNullable<ReturnType<typeof vecOf>>[]; if (!ms.length) continue;
    const A = along(ms.map(m => toView(f, sc.p(m.from))), g.at), B = along(ms.map(m => toView(f, sc.p(m.to))), g.at), o = offView(f, fromView(f, A), g.off);
    out.push({ id: g.id, key: `g:${g.id}`, a: add(A, o), b: add(B, o), fa: A, fb: B, axis: ms[0]!.axis, setter: ms.some(m => m.length !== null), length: g.head, actual: norm(sub(B, A)), bad: false,
      lines: [...ms].reverse().map(m => m.length) });   // подпись — все длины столбиком, сверху вниз, как в меню; пустая — прочерк (121)
  }
  return out;
}

/**
 * Вектор во всю вертикаль идёт за своей вертикалью (101): новая точка в ней — новая длина и ответная точка на своём
 * месте по высоте; точка ушла на ножку или из вертикали — её длина уходит, ответная — тоже, если своего числа у неё нет.
 * Ответную, удалённую рукой, назад не ставит: вертикаль её уже видела (seen). Порядок — снизу вверх, как у источника.
 */
export function syncVCols(app: App): void {
  const sc = app.sc, f = app.frame();
  for (const g of [...sc.vcols.values()]) {
    const ms = () => g.pairs.map(id => vecOf(sc, id)).filter((m): m is NonNullable<ReturnType<typeof vecOf>> => !!m);
    const first = ms()[0]; if (!first) continue;
    const src = sc.colOf(first.from), tgt = sc.colOf(first.to); if (!src) continue;
    const live = src.pts.filter(id => !sc.stalks.has(id));
    for (const m of ms()) if (!live.includes(m.from)) {                 // ушла с вертикали или на ножку — ответная по общему правилу (104)
      sc.meas = sc.meas.filter(x => x.id !== m.id); releaseTarget(sc, m.to, m.axis);
    }
    g.pairs = g.pairs.filter(id => !!vecOf(sc, id));
    for (const id of live) {
      if (g.seen.includes(id)) continue; g.seen.push(id);
      const z = toView(f, sc.p(id))[2]!, cur = ms().filter(m => sc.nodes.has(m.to));
      const near = cur.sort((a, b) => Math.abs(toView(f, sc.p(a.from))[2]! - z) - Math.abs(toView(f, sc.p(b.from))[2]! - z))[0]; if (!near) continue;
      const aq = toView(f, sc.p(near.to)), fid = faceAt(app, aq); if (!fid) continue;
      const [t] = columnAt(app.polys(), app.segs(), fid, aq, [z]); if (!t) continue;
      const to = app.place({ q: t.q, lines: t.lines }); if (to === id || ms().some(m => m.to === to)) continue;
      if (sc.requested(near.to, near.axis)) sc.request(to, near.axis, true);
      const vid = sc.vector(id, to, near.axis, null), m = vecOf(sc, vid); if (m) m.grp = g.id;
      g.pairs.push(vid); if (tgt && !tgt.pts.includes(to)) tgt.pts.push(to);
    }
    const order = (n: string) => live.indexOf(n), fromOf = new Map(ms().map(m => [m.to, m.from] as const));
    g.pairs.sort((a, b) => order(vecOf(sc, a)?.from ?? '') - order(vecOf(sc, b)?.from ?? ''));
    if (tgt) tgt.pts.sort((a, b) => (fromOf.has(a) && fromOf.has(b) ? order(fromOf.get(a)!) - order(fromOf.get(b)!) : 0));
  }
}

