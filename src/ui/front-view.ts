// Вид спереди: стена, точки по высотам, жесты.
// Методы App: подмешиваются в прототип в app.ts.
import defaults from '../config/defaults.json';
import type { Brush, Marker } from '../core/doc.ts';
import { Doc, BRUSH_REQUESTS } from '../core/doc.ts';
import type { P2 } from '../core/plan.ts';
import { toLaser } from '../core/plan.ts';
import type { Axis } from '../core/types.ts';
import { boxRect, inRect } from './selection.ts';
import type { App } from './app.ts';

export const frontView = {
  /** Стена для вида спереди, если ничего не выбрано: самый длинный отрезок вдоль фронта лазера (зелёной оси), иначе самый длинный. */
  defaultFrontWall(this: App): { wall: string; seg: number } | null {
    let best: { wall: string; seg: number } | null = null, bestLen = 0, bestFront = false;
    const l = this.doc.laser;
    for (const w of this.doc.walls) for (let i = 0; i + 1 < w.pts.length; i++) {
      const a = w.pts[i]!, b = w.pts[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1) continue;
      const front = l ? Math.abs(((b.x - a.x) * Math.cos(l.theta) + (b.y - a.y) * Math.sin(l.theta)) / len) >= Math.SQRT1_2 : false;
      if ((front && !bestFront) || (front === bestFront && len > bestLen)) { best = { wall: w.id, seg: i }; bestLen = len; bestFront = front; }
    }
    return best;
  },

  frontSeg(this: App): { a: P2; b: P2; len: number } | null {
    const sel = this.selWall;
    if (!sel) return null;
    const w = this.doc.walls.find(x => x.id === sel.wall);
    const a = w?.pts[sel.seg], b = w?.pts[sel.seg + 1];
    if (!a || !b) return null;
    return { a, b, len: Math.hypot(b.x - a.x, b.y - a.y) };
  },

  enterFront(this: App): void {
    const g = this.frontSeg();
    if (!g || g.len < 1) {
      this.history.unshift('Вид спереди: выберите стену (инструмент «Выбор», касание по стене)');
      this.renderMenu();
      return;
    }
    this.view = 'front';
    this.renderHeightPanel();
    const f = this.freeArea();
    // место под подписи высот слева от стены
    const lab = 50;
    this.fs = Math.min((f.w - lab) / g.len, f.h / this.doc.wallHeight);
    this.fox = f.x + lab + (f.w - lab - g.len * this.fs) / 2;
    this.foy = f.y + f.h - (f.h - this.doc.wallHeight * this.fs) / 2;
    this.refresh();
  },

  fScreen(this: App, u: number, h: number): P2 { return { x: this.fox + u * this.fs, y: this.foy - h * this.fs }; },

  fModel(this: App, x: number, y: number): { u: number; h: number } { return { u: (x - this.fox) / this.fs, h: (this.foy - y) / this.fs }; },

  planAt(this: App, g: { a: P2; b: P2; len: number }, u: number): P2 {
    const t = u / g.len;
    return { x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t };
  },

  /** Значки, стоящие на выбранной стене, и их место вдоль неё. */
  frontMarkers(this: App): { m: Marker; u: number }[] {
    const g = this.frontSeg();
    if (!g) return [];
    const out: { m: Marker; u: number }[] = [];
    const dx = (g.b.x - g.a.x) / g.len, dy = (g.b.y - g.a.y) / g.len;
    for (const m of this.shownMarkers()) {
      const rx = m.x - g.a.x, ry = m.y - g.a.y;
      const u = rx * dx + ry * dy, off = Math.abs(-rx * dy + ry * dx);
      if (off <= defaults.wallMatchMm && u >= -defaults.wallMatchMm && u <= g.len + defaults.wallMatchMm) out.push({ m, u: Math.max(0, Math.min(g.len, u)) });
    }
    return out;
  },

  /** Прилипание высоты к направляющим панели (на них встаёт общая горизонталь) и к горизонту лазера. */
  snapHeight(this: App, h: number): { h: number; line: number | null } {
    const tol = defaults.heightSnapPx / this.fs;
    let best: { h: number; line: number | null } | null = null;
    let bd = tol;
    for (const v of this.doc.slots) if (v !== null && Math.abs(v - h) <= bd) { bd = Math.abs(v - h); best = { h: v, line: v }; }
    const hor = this.doc.model.heightsInfo().dRef;
    if (Math.abs(hor - h) <= bd) best = { h: hor, line: null };
    return best ?? { h: Math.round(h), line: null };
  },

  frontHit(this: App, x: number, y: number, solved: ReturnType<Doc['model']['solve']>): { m: Marker; pid: string } | null {
    const pad = defaults.frontHitPaddingPx, r = defaults.pointRadiusPx; // в виде спереди точки стоят плотно: зона нажатия уже
    for (const { m, u } of this.frontMarkers()) for (const pid of m.pointIds) {
      const hh = solved.get(pid)?.h.value ?? 0;
      const sp = this.fScreen(u, hh);
      if (Math.abs(x - sp.x) <= r + pad && Math.abs(y - sp.y) <= r + pad) return { m, pid };
    }
    return null;
  },

  focusPoint(this: App, m: Marker, pid: string): void {
    this.resetExtra();
    this.selVec = null;
    this.selected = m.id;
    this.resetEdit();
    const p = this.doc.model.points.get(pid)!;
    const cells = this.doc.cells().filter(c => c.point === pid);
    const c = cells.find(x => this.doc.isEmpty(x)) ?? cells[0];
    this.focus = c ? { kind: 'cell', cell: c } : null;
    void p;
  },

  fdown(this: App, e: PointerEvent): void {
    const p = this.pos(e);
    this.ptrs.set(e.pointerId, p);
    if (e.pointerType === 'mouse' && e.button !== 0) { this.drag = { kind: 'fpan', moved: true, sx: p.x, sy: p.y }; return; }
    if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()] as [P2, P2];
      this.drag = { kind: 'pinch', moved: true, sx: 0, sy: 0, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), scale: this.fs, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, wx: ((a.x + b.x) / 2 - this.fox) / this.fs, wy: (this.foy - (a.y + b.y) / 2) / this.fs } };
      return;
    }
    const base = { moved: false, sx: p.x, sy: p.y };
    const hit = this.frontHit(p.x, p.y, this.doc.model.solve());
    if (hit) {
      if (e.shiftKey && this.tool === 'select') { this.toggleSel(`m:${hit.m.id}`); this.promoteSingle(); this.refresh(); this.drag = null; return; }
      if (this.selected !== hit.m.id || !(this.focus?.kind === 'cell' && this.focus.cell.point === hit.pid)) { this.focusPoint(hit.m, hit.pid); this.refresh(); }
      this.drag = { kind: 'fpoint', id: hit.pid, ...base };
      return;
    }
    // пустое место: в «Выборе» — рамка, иначе касание; сцену двигают правой кнопкой или двумя пальцами
    this.drag = { kind: this.tool === 'select' ? 'fbox' : 'tap', ...base, shift: e.shiftKey };
  },

  fmove(this: App, e: PointerEvent): void {
    const p = this.pos(e);
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, p);
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'pinch' && d.pinch && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()] as [P2, P2];
      const k = Math.hypot(a.x - b.x, a.y - b.y) / d.pinch.d;
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      this.fs = Math.max(0.02, Math.min(2, d.pinch.scale * k));
      this.fox = cx - d.pinch.wx * this.fs; this.foy = cy + d.pinch.wy * this.fs;
      this.render();
      return;
    }
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < 6) return;
    if (d.kind === 'fbox') {
      d.moved = true;
      this.box = { x0: d.sx, y0: d.sy, x1: p.x, y1: p.y };
      this.render();
    } else if (d.kind === 'tap') {
      d.moved = true;
    } else if (d.kind === 'fpan') {
      this.fox += p.x - d.sx; this.foy += p.y - d.sy;
      d.sx = p.x; d.sy = p.y; d.moved = true;
      this.render();
    } else if (d.kind === 'fpoint' && d.id) {
      const pid = d.id;
      const m = this.doc.markerOfPoint(pid);
      if (!m) return;
      // тянуть можно точку, чью высоту даёт поле; точка с числом автора стоит там, куда её вынесли числа
      if (this.doc.model.authored(pid, 'h') !== null && !this.doc.model.points.get(pid)!.hline) return;
      if (!d.moved) this.pushUndo();
      d.moved = true;
      const sn = this.snapHeight(this.fModel(p.x, p.y).h);
      let h = sn.h;
      // соседей не двигаем: точка упирается в соседнюю и встаёт вплотную
      const others = m.pointIds.filter(x => x !== pid).map(x => this.doc.model.points.get(x)!.sketch[2]);
      const idx = m.pointIds.indexOf(pid);
      const lo = idx > 0 ? this.doc.model.points.get(m.pointIds[idx - 1]!)!.sketch[2] + defaults.pointMinGapMm : -Infinity;
      const hi = idx < m.pointIds.length - 1 ? this.doc.model.points.get(m.pointIds[idx + 1]!)!.sketch[2] - defaults.pointMinGapMm : Infinity;
      void others;
      h = Math.max(lo, Math.min(hi, h));
      this.doc.setSketchHeight(pid, h);
      if (sn.line !== null && h === sn.h) this.doc.placeOnHeightLine(pid, sn.line);
      else this.doc.model.detachFromHeightLine(pid);
      this.render();
    }
  },

  fup(this: App, e: PointerEvent): void {
    const p = this.pos(e);
    this.ptrs.delete(e.pointerId);
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'pinch') { if (this.ptrs.size === 0) this.drag = null; return; }
    this.drag = null;
    if (d.kind === 'fpoint') { if (d.moved) this.afterChange(); return; }
    if (d.kind === 'fbox') {
      const bx = this.box;
      this.box = null;
      if (d.moved && bx) { this.applyFrontBox(bx, !!d.shift); this.refresh(); } else this.ftap(p);
      return;
    }
    if (d.kind === 'tap') { if (!d.moved) this.ftap(p); return; }
    if (d.kind === 'fpan' && !d.moved) this.ftap(p);
  },

  /** Рамка на виде спереди: значки этой стены, чьи точки внутри (слева направо — все, справа налево — хоть одна). */
  applyFrontBox(this: App, bx: { x0: number; y0: number; x1: number; y1: number }, additive: boolean): void {
    const r = boxRect(bx);
    const touch = bx.x1 < bx.x0;
    const solved = this.doc.model.solve();
    if (!additive) this.clearSel();
    for (const { m, u } of this.frontMarkers()) {
      const ins = m.pointIds.map(pid => inRect(this.fScreen(u, solved.get(pid)?.h.value ?? 0), r));
      if (touch ? ins.some(Boolean) : ins.every(Boolean)) this.extra.add(`m:${m.id}`);
    }
    this.promoteSingle();
  },

  /** Касание в виде спереди: по вертикали — точка на ней, по пустому месту стены — новая вертикаль с одной точкой. */
  ftap(this: App, p: P2): void {
    const g = this.frontSeg();
    if (!g) { this.say('Вид спереди: стена не выбрана — нажмите «Вид спереди»'); return; }
    const { u, h } = this.fModel(p.x, p.y);
    const inside = u >= 0 && u <= g.len && h >= -200 && h <= this.doc.wallHeight + 200;
    if (this.tool !== 'point') {
      if (this.tool === 'select') { this.clearSel(); this.refresh(); }
      return;
    }
    if (!this.doc.laser) { this.say('Сначала поставьте лазер на виде сверху: от него считаются числа точек'); return; }
    if (!inside) { this.say('Точку ставят на стену: коснитесь внутри прямоугольника стены'); return; }
    const floor = this.brush === 'floor';
    const requests = floor ? (['h'] as Axis[]) : BRUSH_REQUESTS[this.brush as Brush];
    const sn = floor ? { h: 0, line: null } : this.snapHeight(h);
    // существующая вертикаль рядом по горизонтали?
    const near = floor ? null : this.frontMarkers().find(x => Math.abs(this.fScreen(x.u, 0).x - p.x) <= defaults.hitPaddingPx + defaults.pointRadiusPx);
    this.mutate(() => {
      let pid: string;
      let m: Marker;
      if (near) { m = near.m; pid = this.doc.addPointToMarker(m.id, sn.h, requests); }
      else {
        const at = this.planAt(g, Math.max(0, Math.min(g.len, u)));
        m = floor ? this.doc.addFloorMarker(at) : this.doc.addPointMarker(at, this.brush as Brush);
        pid = m.pointIds[0]!;
        if (!floor) this.doc.setSketchHeight(pid, sn.h);
      }
      if (sn.line !== null) this.doc.placeOnHeightLine(pid, sn.line);
      this.focusPoint(m, pid);
    });
  },

  renderFront(this: App, W: number, H: number): void {
    const ctx = this.ctx, c = this.colors;
    const g = this.frontSeg();
    if (!g) { this.view = 'plan'; this.refresh(); return; }
    const d = this.doc;
    const info = d.model.heightsInfo();
    const solved = d.model.solve();
    const laser = d.laser;
    const floorAt = (u: number) => {
      if (!laser) return 0;
      const { g: gg, b } = toLaser(laser, this.planAt(g, u));
      return info.floorH(b, gg);
    };
    const tl = this.fScreen(0, d.wallHeight), br = this.fScreen(g.len, 0);
    // стена
    ctx.fillStyle = c.archPlane;
    ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
    ctx.strokeStyle = c.archLine; ctx.lineWidth = 3;
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
    ctx.font = '12px -apple-system, system-ui, sans-serif';
    ctx.fillStyle = c.textMuted; ctx.textBaseline = 'bottom'; ctx.textAlign = 'right';
    ctx.fillText(`верх стены ${this.fmt(d.wallHeight)}`, br.x, tl.y - 4);
    // пол по замерам
    ctx.strokeStyle = c.textMuted; ctx.lineWidth = 2; ctx.setLineDash([]);
    const f0 = this.fScreen(0, floorAt(0)), f1 = this.fScreen(g.len, floorAt(g.len));
    ctx.beginPath(); ctx.moveTo(f0.x - 20, f0.y); ctx.lineTo(f1.x + 20, f1.y); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(info.floorsUsed ? `пол для отсчёта 0 · замеров пола ${info.floorsUsed}` : 'пол для отсчёта 0 · замеров пола нет', tl.x, br.y + 8);
    // горизонт лазера
    const hz = this.fScreen(0, info.dRef);
    ctx.strokeStyle = c.heightTriangle; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(tl.x - 30, hz.y); ctx.lineTo(br.x + 30, hz.y); ctx.stroke();
    ctx.fillStyle = c.heightTriangle; ctx.textBaseline = 'bottom';
    ctx.fillText(`горизонт ${this.fmt(info.dRef)}`, br.x + 34, hz.y + 5);
    // направляющие панели высот
    ctx.strokeStyle = c.snapGuide; ctx.lineWidth = 1.5; ctx.setLineDash([8, 5]);
    ctx.fillStyle = c.textMuted;
    for (const v of d.slots) {
      if (v === null) continue;
      const y = this.fScreen(0, v).y;
      ctx.beginPath(); ctx.moveTo(tl.x - 30, y); ctx.lineTo(br.x + 30, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(this.fmt(v), tl.x - 34, y);
    }
    ctx.setLineDash([]);
    ctx.textAlign = 'start';
    // вертикали и точки
    const r = defaults.pointRadiusPx;
    for (const { m, u } of this.frontMarkers()) {
      const hs = m.pointIds.map(pid => solved.get(pid)?.h.value ?? 0);
      const x = this.fScreen(u, 0).x;
      if (m.pointIds.length > 1) {
        ctx.strokeStyle = c.verticalGuide; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x, this.fScreen(0, Math.min(...hs)).y); ctx.lineTo(x, this.fScreen(0, Math.max(...hs)).y); ctx.stroke();
      }
      if (m.id === this.selected || this.extra.has(`m:${m.id}`)) {
        ctx.strokeStyle = c.selectHalo; ctx.lineWidth = 3;
        const top = this.fScreen(0, Math.max(...hs)).y - r - 6, bot = this.fScreen(0, Math.min(...hs)).y + r + 6;
        ctx.beginPath(); ctx.roundRect(x - r - 6, top, (r + 6) * 2, bot - top, r + 6); ctx.stroke();
      }
      m.pointIds.forEach((pid, i) => {
        const y = this.fScreen(0, hs[i]!).y;
        this.drawBadge(x, y, pid, this.heightUp(pid, solved));
        const fld = solved.get(pid)?.h.origin === 'field';
        ctx.fillStyle = c.textMuted; ctx.font = '11px -apple-system, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.fillText(`${this.fmt(hs[i]!)}${fld ? '*' : ''}`, x - r - 8 - 34, y);
      });
    }
    void W; void H;
  },
};

export type FrontView = typeof frontView;
