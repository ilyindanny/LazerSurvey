// Рисование чертежа на canvas: сетка проекции, грани, линии, узлы, крестик нуля, выделение, прилипание.
import type { Scene } from '../engine/scene.ts';
import type { V3 } from '../engine/vec.ts';
import { toView, type ViewFrame } from '../engine/view.ts';
import sceneCfg from '../config/scene.json' with { type: 'json' };
import { project, type Basis, type Cam } from './camera.ts';
import type { Snap } from './snap.ts';

export type Colors = Record<string, string>;

export interface DrawState {
  sc: Scene; frame: ViewFrame; cam: Cam; B: Basis; c: Colors; w: number; h: number;
  /** Плоский вид: сетка рабочей плоскости; иначе (3D) — пол метровой сеткой. */
  ortho: boolean;
  sel: Set<string>;
  workD: number;
  snap: Snap | null;
  /** Начатая линия: откуда тянется резинка. */
  from: V3 | null;
  prev: V3 | null;
  /** Начало цепочки: видно сразу после первого касания (на касании резинки нет). */
  start: V3 | null;
  /** Плоский вид — разрез по рабочей плоскости (глубина): что между тобой и ней — без заливки и бледнее. 3D — нет. */
  cut?: number;
  /** Узлы выбранного — ручки: видны и берутся первыми. */
  grips: Set<string>;
  /** Во сколько раз крупнее рисовать ручки и начало цепочки (пальцем на уменьшенной раскладке телефона — крупнее). */
  mark: number;
}

export function draw(ctx: CanvasRenderingContext2D, st: DrawState): void {
  const { sc, frame, cam, B, c } = st;
  ctx.fillStyle = c.canvasBg!; ctx.fillRect(0, 0, st.w, st.h);
  const q = new Map<string, V3>(); for (const n of sc.nodes.values()) q.set(n.id, toView(frame, n.p));
  const P = (v: V3) => project(cam, B, v);
  if (st.ortho) grid(ctx, st); else floor3d(ctx, st, [...q.values()]);

  // разрез: что целиком между тобой и рабочей плоскостью — перед разрезом
  const front = (ds: number[]) => st.cut !== undefined && ds.every(d => d < st.cut! - 1);
  // грани: от дальних к ближним; перед разрезом — без заливки (не закрывают то, на что смотришь)
  const faces = [...sc.faces.values()].map(f => ({ f, pts: f.loop.map(id => P(q.get(id)!)) }))
    .map(x => ({ ...x, d: x.pts.reduce((s, p) => s + p.d, 0) / x.pts.length })).sort((a, b) => b.d - a.d);
  for (const { f, pts } of faces) {
    const sel = st.sel.has(`f:${f.id}`), cut = front(pts.map(p => p.d)); if (cut && !sel) continue;
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
    if (!cut) { ctx.fillStyle = sel ? c.archPlaneSelected! : c.archPlane!; ctx.fill(); }
    if (sel) { ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = 3; ctx.stroke(); }
  }
  // линии: сначала подсветка выделенных, потом сами; перед разрезом — бледнее (выбрать их можно)
  for (const l of sc.lines.values()) {
    if (!st.sel.has(`l:${l.id}`)) continue; const a = P(q.get(l.a)!), b = P(q.get(l.b)!);
    ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.strokeStyle = c.archLine!; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
  for (const l of sc.lines.values()) {
    const a = P(q.get(l.a)!), b = P(q.get(l.b)!); ctx.globalAlpha = front([a.d, b.d]) ? 0.3 : 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  // узлы; узлы выбранного — ручки
  const zero = sc.zero?.node;
  for (const n of sc.nodes.values()) {
    if (n.id === zero) continue; const p = P(q.get(n.id)!);
    if (st.grips.has(n.id)) continue;
    ctx.globalAlpha = front([p.d]) ? 0.3 : 1;
    ctx.fillStyle = c.archLine!; ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const g = 4.5 * st.mark;
  for (const id of st.grips) {
    const v = q.get(id); if (!v || id === zero) continue; const p = P(v);
    ctx.fillStyle = c.selectHalo!; ctx.fillRect(p.x - g - 2, p.y - g - 2, 2 * g + 4, 2 * g + 4);
    ctx.fillStyle = c.canvasBg!; ctx.fillRect(p.x - g, p.y - g, 2 * g, 2 * g);
    ctx.strokeStyle = c.archLine!; ctx.lineWidth = 1.5; ctx.strokeRect(p.x - g, p.y - g, 2 * g, 2 * g);
  }
  if (st.start) {                                                    // начало цепочки
    const p = P(st.start); ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 2.5 * st.mark; ctx.beginPath(); ctx.arc(p.x, p.y, 6 * st.mark, 0, Math.PI * 2); ctx.stroke();
  }
  // крестик нуля — неподвижный
  const z = P([0, 0, 0]); ctx.strokeStyle = c.textMuted!; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(z.x - 12, z.y); ctx.lineTo(z.x + 12, z.y); ctx.moveTo(z.x, z.y - 12); ctx.lineTo(z.x, z.y + 12); ctx.stroke();
  ctx.beginPath(); ctx.arc(z.x, z.y, 5, 0, Math.PI * 2); ctx.stroke();
  if (zero && st.sel.has(`n:${zero}`)) { ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(z.x, z.y, 8, 0, Math.PI * 2); ctx.stroke(); }

  // прилипание и резинка
  if (st.snap) {
    const s = P(st.snap.q);
    if (st.snap.kind === 'ortho' && st.prev) {
      const p = P(st.prev); ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(s.x, s.y); ctx.stroke(); ctx.setLineDash([]);
    }
    if (st.from) {
      const f = P(st.from); ctx.strokeStyle = c.archLine!; ctx.lineWidth = 1.4; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(s.x, s.y); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(s.x, s.y, st.snap.node ? 8 : 5, 0, Math.PI * 2); ctx.stroke();
  }
}

/** Сетка проекции в рабочей плоскости: основные линии, вспомогательные, точки шага прилипания. Мелкое прячется. */
function grid(ctx: CanvasRenderingContext2D, st: DrawState): void {
  const { cam, c } = st;
  const a0 = -cam.cx / cam.s, a1 = (st.w - cam.cx) / cam.s, b0 = (cam.cy - st.h) / cam.s, b1 = cam.cy / cam.s;
  const lines = (step: number, color: string) => {
    if (step * cam.s < sceneCfg.gridLinesMinPx) return;
    ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath();
    for (let a = Math.ceil(a0 / step) * step; a <= a1; a += step) { const x = cam.cx + a * cam.s; ctx.moveTo(x, 0); ctx.lineTo(x, st.h); }
    for (let b = Math.ceil(b0 / step) * step; b <= b1; b += step) { const y = cam.cy - b * cam.s; ctx.moveTo(0, y); ctx.lineTo(st.w, y); }
    ctx.stroke();
  };
  lines(sceneCfg.gridMinorMm, c.gridMinor!); lines(sceneCfg.gridMajorMm, c.gridMajor!);
  const step = sceneCfg.snapStepMm;
  if (step * cam.s >= sceneCfg.gridDotsMinPx) {
    ctx.fillStyle = c.gridDot!;
    for (let a = Math.ceil(a0 / step) * step; a <= a1; a += step) for (let b = Math.ceil(b0 / step) * step; b <= b1; b += step) {
      ctx.fillRect(cam.cx + a * cam.s - 0.75, cam.cy - b * cam.s - 0.75, 1.5, 1.5);
    }
  }
}

/** В 3D — пол по метровой сетке вокруг чертежа, для ориентира. */
function floor3d(ctx: CanvasRenderingContext2D, st: DrawState, qs: V3[]): void {
  const xs = qs.map(v => v[0]), ys = qs.map(v => v[1]);
  const step = sceneCfg.gridMajorMm; const pad = 2 * step;
  const x0 = Math.floor((Math.min(0, ...xs) - pad) / step) * step, x1 = Math.ceil((Math.max(0, ...xs) + pad) / step) * step;
  const y0 = Math.floor((Math.min(0, ...ys) - pad) / step) * step, y1 = Math.ceil((Math.max(0, ...ys) + pad) / step) * step;
  ctx.strokeStyle = st.c.gridMinor!; ctx.lineWidth = 1; ctx.beginPath();
  const P = (v: V3) => project(st.cam, st.B, v);
  for (let x = x0; x <= x1; x += step) { const a = P([x, y0, 0]), b = P([x, y1, 0]); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
  for (let y = y0; y <= y1; y += step) { const a = P([x0, y, 0]), b = P([x1, y, 0]); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
  ctx.stroke();
}
