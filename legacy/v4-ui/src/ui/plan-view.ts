// Вид сверху: кадр, прилипания, рисование сцены.
// Методы App: подмешиваются в прототип в app.ts.
import scene from '../config/scene.json';
import defaults from '../config/defaults.json';
import type { Marker } from '../core/doc.ts';
import { groupOf } from '../core/doc.ts';
import type { P2 } from '../core/plan.ts';
import { nearestOnWalls, nearestVertex, snapOrtho, vectorAxis } from '../core/plan.ts';
import type { Axis } from '../core/types.ts';
import { AXES } from '../core/types.ts';
import { boxRect } from './selection.ts';
import type { App } from './app.ts';

/** Луч из o по единичному u пересекает отрезок ab: расстояние вдоль луча или null. */
function rayHit(o: P2, u: P2, a: P2, b: P2): number | null {
  const ex = b.x - a.x, ey = b.y - a.y;
  const den = u.x * ey - u.y * ex;
  if (Math.abs(den) < 1e-9) return null;
  const wx = a.x - o.x, wy = a.y - o.y;
  const t = (wx * ey - wy * ex) / den;
  const s = (wx * u.y - wy * u.x) / den;
  return s >= -1e-9 && s <= 1 + 1e-9 ? t : null;
}

export const planView = {
  render(this: App): void {
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const c = this.colors;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = this.canvas.width / dpr, H = this.canvas.height / dpr;
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (this.view === 'front') { this.renderFront(W, H); this.drawBox(); return; }
    if (this.arch) this.drawGrid(W, H);

    // выделенные отрезки стен — подсветкой под линией
    const keys = this.selKeys();
    ctx.strokeStyle = c.selectHalo; ctx.lineWidth = 11;
    for (const w of this.doc.walls) for (let i = 0; i + 1 < w.pts.length; i++) {
      if (keys.has(`w:${w.id}:${i}`)) this.path([w.pts[i]!, w.pts[i + 1]!]);
    }
    // стены
    ctx.strokeStyle = c.archLine;
    ctx.lineWidth = 5;
    for (const w of this.doc.walls) this.path(w.pts);
    if (this.wallDraft.length) {
      ctx.setLineDash([8, 6]);
      const pts = [...this.wallDraft];
      if (this.hover) pts.push(this.hover);
      this.path(pts);
      ctx.setLineDash([]);
      ctx.fillStyle = c.archLine;
      for (const p of this.wallDraft) { const s = this.toScreen(p); ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, Math.PI * 2); ctx.fill(); }
    }

    // лазер и лучи
    const l = this.doc.laser;
    if (l && keys.has('laser')) {
      const s0 = this.toScreen(l);
      ctx.strokeStyle = c.selectHalo; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(s0.x, s0.y, 20, 0, Math.PI * 2); ctx.stroke();
    }
    if (l) this.drawLaser(l);

    this.drawVectors();
    // источник: выбран касанием (vecFrom) или его сейчас тянут пальцем (drag 'vec')
    const vsrc = this.vecFrom ?? (this.drag?.kind === 'vec' && this.drag.moved ? this.drag.id ?? null : null);
    if (this.tool === 'vector' && vsrc && this.hover) {
      const src = this.doc.markers.find(m => m.id === vsrc);
      if (src) {
        // стрелка идёт туда, где встанет: по ортогонали, в стену или в стоящую точку
        const hs = this.toScreen(this.hover);
        const vt = this.vectorTarget(src, hs);
        const a = this.toScreen(src), b = vt ? this.toScreen(vt.to) : hs;
        ctx.strokeStyle = c.vectorArrow; ctx.lineWidth = 2; ctx.setLineDash(vt ? [] : [6, 5]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.setLineDash([]);
        if (vt) this.drawSnapRing(b, vt.ortho);
      }
    }
    if (this.tool === 'point' && this.hover && !this.drag) {
      const sw = this.snapOnWall(this.hover);
      if (sw) this.drawSnapRing(this.toScreen(sw.p), sw.corner);
    }

    // значки точек
    for (const m of this.shownMarkers()) this.drawMarker(m, keys.has(`m:${m.id}`));
    this.drawBox();
  },

  /** Где на экране лежат стрелки: по одной на вектор или колонку. Вдоль стены и друг рядом с другом — со сдвигом. */
  arrows(this: App): { group: string; x1: number; y1: number; x2: number; y2: number }[] {
    const out: { group: string; x1: number; y1: number; x2: number; y2: number }[] = [];
    if (this.arch) return out; // в построении архитектуры векторов не видно
    const seen = new Set<string>();
    const pairs = new Map<string, number>();
    for (const v of this.doc.model.vectors.values()) {
      const group = groupOf(v);
      if (seen.has(group)) continue;
      seen.add(group);
      const sm = this.doc.markerOfPoint(v.from), tm = this.doc.markerOfPoint(v.to);
      if (!sm || !tm) continue;
      const a = this.toScreen(sm), b = this.toScreen(tm);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 12) continue;
      const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
      let nx = -uy, ny = ux;
      const pad = Math.min(defaults.pointRadiusPx + 10, len / 3);
      const key = [sm.id, tm.id].sort().join('>');
      const k = pairs.get(key) ?? 0;
      pairs.set(key, k + 1);
      // лежит на стене — сдвигаем внутрь (к лазеру), чтобы и стену, и стрелку можно было выбрать
      const onWall = this.alongWall(sm, tm);
      if (onWall && this.doc.laser) {
        const l = this.toScreen(this.doc.laser);
        if ((l.x - a.x) * nx + (l.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
      }
      const off = (onWall ? defaults.vectorOffsetPx : 0) + k * defaults.vectorOffsetPx;
      out.push({ group, x1: a.x + ux * pad + nx * off, y1: a.y + uy * pad + ny * off, x2: b.x - ux * pad + nx * off, y2: b.y - uy * pad + ny * off });
    }
    return out;
  },

  alongWall(this: App, a: P2, b: P2): boolean {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return [a, mid, b].every(p => nearestOnWalls(this.doc.walls, p, defaults.wallMatchMm) !== null);
  },

  vectorAt(this: App, p: P2): string | null {
    let best: string | null = null;
    let bd = defaults.vectorHitPx;
    for (const a of this.arrows()) {
      const dx = a.x2 - a.x1, dy = a.y2 - a.y1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x1) * dx + (p.y - a.y1) * dy) / (dx * dx + dy * dy || 1)));
      const dist = Math.hypot(p.x - a.x1 - dx * t, p.y - a.y1 - dy * t);
      if (dist <= bd) { bd = dist; best = a.group; }
    }
    return best;
  },

  drawVectors(this: App): void {
    const ctx = this.ctx, c = this.colors;
    for (const { group, x1, y1, x2, y2 } of this.arrows()) {
      const vs = this.doc.groupVectors(group);
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      if (group === this.selVec || this.extra.has(`v:${group}`)) {
        ctx.strokeStyle = c.selectHalo; ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      ctx.strokeStyle = c.vectorArrow; ctx.fillStyle = c.vectorArrow; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - ux * 10 - uy * 5, y2 - uy * 10 + ux * 5);
      ctx.lineTo(x2 - ux * 10 + uy * 5, y2 - uy * 10 - ux * 5);
      ctx.closePath(); ctx.fill();
      const lens = vs.filter(v => v.length !== null).map(v => v.length!);
      const lo = Math.min(...lens), hi = Math.max(...lens);
      const text = lens.length === 0 ? '?' : (lo === hi ? this.fmt(lo) : `${this.fmt(lo)}…${this.fmt(hi)}`) + (lens.length < vs.length ? ' …?' : '');
      ctx.font = `${lens.length ? 12 : 15}px -apple-system, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(text, (x1 + x2) / 2 - (Math.abs(uy) > 0.7 ? 16 : 0), (y1 + y2) / 2 - 4);
      ctx.textAlign = 'start';
    }
  },

  path(this: App, pts: P2[]): void {
    if (pts.length < 2) return;
    const ctx = this.ctx;
    ctx.beginPath();
    pts.forEach((p, i) => { const s = this.toScreen(p); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
    ctx.stroke();
  },

  drawLaser(this: App, l: { x: number; y: number; theta: number }): void {
    const ctx = this.ctx, c = this.colors;
    const s = this.toScreen(l);
    const L = defaults.beamLengthMm * this.scale;
    const cs = Math.cos(l.theta), sn = Math.sin(l.theta);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 6]);
    // луч вдоль g — след фронтальной (синей) плоскости; вдоль b — боковой (зелёной)
    ctx.strokeStyle = c.blueAxis;
    ctx.beginPath(); ctx.moveTo(s.x - cs * L, s.y - sn * L); ctx.lineTo(s.x + cs * L, s.y + sn * L); ctx.stroke();
    ctx.strokeStyle = c.greenAxis;
    ctx.beginPath(); ctx.moveTo(s.x + sn * L, s.y - cs * L); ctx.lineTo(s.x - sn * L, s.y + cs * L); ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(l.theta);
    ctx.fillStyle = c.laserBody;
    ctx.fillRect(-9, -9, 18, 18);
    ctx.fillStyle = c.blueAxis; ctx.fillRect(9, -2.5, 8, 5);
    ctx.fillStyle = c.greenAxis; ctx.fillRect(-2.5, 9, 5, 8);
    ctx.restore();
  },

  /** Вертикаль раскрыта стопкой только выбранная; остальные видны одним значком (решение 031). */
  expanded(this: App, m: Marker): boolean {
    return m.pointIds.length > 1 && this.selected === m.id;
  },

  /** Где на экране значки точек значка (снизу вверх). Свёрнутая вертикаль — один значок в месте значка. */
  stackYs(this: App, m: Marker): number[] {
    const s = this.toScreen(m);
    const step = defaults.pointRadiusPx * 2 + 3;
    if (!this.expanded(m)) return [s.y];
    return m.pointIds.map((_, i) => s.y + (1 - i) * step);
  },

  drawMarker(this: App, m: Marker, selected: boolean): void {
    const ctx = this.ctx, c = this.colors;
    const s = this.toScreen(m);
    const r = defaults.pointRadiusPx;
    const ys = this.stackYs(m);
    if (m.pointIds.length > 1 && !this.expanded(m)) {
      // свёрнутая вертикаль: один значок со всеми её запросами и второй обводкой — видно, что это не одна точка
      if (selected) { ctx.strokeStyle = c.selectHalo; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(s.x, s.y, r + 9, 0, Math.PI * 2); ctx.stroke(); }
      ctx.strokeStyle = c.textMuted; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s.x, s.y, r + 4.5, 0, Math.PI * 2); ctx.stroke();
      const pts = m.pointIds.map(pid => this.doc.model.points.get(pid)!).filter(Boolean);
      const reqs = AXES.filter(a => pts.some(p => p.axes[a].request));
      const filled = (a: Axis) => m.pointIds.every(pid => !this.doc.model.points.get(pid)?.axes[a].request || this.doc.model.authored(pid, a) !== null);
      this.drawShape(s.x, s.y, reqs, filled, this.heightUp(m.pointIds[m.pointIds.length - 1]!));
      return;
    }
    const n = ys.length;
    if (n > 1) {
      ctx.strokeStyle = c.verticalGuide;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(s.x, ys[n - 1]!); ctx.lineTo(s.x, ys[0]!); ctx.stroke();
    }
    if (selected) {
      ctx.strokeStyle = c.selectHalo;
      ctx.lineWidth = 3;
      const top = ys[n - 1]! - r - 5, bot = ys[0]! + r + 5;
      const x = s.x - r - 5, w = (r + 5) * 2;
      ctx.beginPath(); ctx.roundRect(x, top, w, bot - top, r + 5); ctx.stroke();
    }
    m.pointIds.forEach((pid, i) => this.drawBadge(s.x, ys[i]!, pid, this.heightUp(pid)));
    // в раскрытой стопке видно, какая точка сейчас в поле ввода
    const f = this.focus;
    if (n > 1 && f?.kind === 'cell') {
      const i = m.pointIds.indexOf(f.cell.point);
      if (i >= 0) { ctx.strokeStyle = c.selectHalo; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s.x, ys[i]!, r + 3.5, 0, Math.PI * 2); ctx.stroke(); }
    }
  },

  /** Точка раскрытой стопки под пальцем (по высоте значка). */
  pointAt(this: App, m: Marker, y: number): string | null {
    if (!this.expanded(m)) return null;
    const ys = this.stackYs(m);
    let best = -1, bd = Infinity;
    ys.forEach((yy, i) => { const dd = Math.abs(yy - y); if (dd < bd) { bd = dd; best = i; } });
    return best >= 0 ? m.pointIds[best]! : null;
  },

  /** Выше горизонта лазера (по числу автора, иначе по эскизу) — пирамидкой; на горизонте и ниже — остриём вниз. */
  heightUp(this: App, pid: string, solved?: Map<string, { h: { value: number } }>): boolean {
    const dRef = this.doc.model.heightsInfo().dRef;
    const v = solved?.get(pid)?.h.value ?? this.doc.model.authored(pid, 'h') ?? this.doc.model.points.get(pid)?.sketch[2] ?? 0;
    return v > dRef;
  },

  /** Значок точки: кружок оси (половинками для сине-зелёной), треугольник высоты; пустой — белый, заполненный — залит. */
  drawBadge(this: App, x: number, y: number, pid: string, up: boolean): void {
    const ctx = this.ctx, c = this.colors;
    const p = this.doc.model.points.get(pid);
    if (!p) return;
    const r = defaults.pointRadiusPx;
    const reqs = AXES.filter(a => p.axes[a].request);
    this.drawShape(x, y, reqs, a => this.doc.model.authored(pid, a) !== null, up);
    const nums = reqs.map(a => this.doc.model.authored(pid, a)).filter((v): v is number => v !== null);
    if (nums.length) {
      ctx.fillStyle = c.textMuted;
      ctx.font = '11px -apple-system, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(nums.map(v => this.fmt(v)).join(' · '), x + r + 8, y);
    }
  },

  /** Форма значка по запросам: кружок оси (половинками для двух осей), треугольник высоты; пустой — белый, заполненный — залит. */
  drawShape(this: App, x: number, y: number, reqs: Axis[], filled: (a: Axis) => boolean, up: boolean): void {
    const ctx = this.ctx, c = this.colors;
    const r = defaults.pointRadiusPx;
    const col = (a: Axis) => (a === 'b' ? c.blueAxis : a === 'g' ? c.greenAxis : c.heightTriangle);
    ctx.lineWidth = 2.5;
    if (reqs.length === 1 && reqs[0] === 'h') {
      const k = r * 1.15;
      ctx.strokeStyle = c.heightTriangle; ctx.fillStyle = filled('h') ? c.heightTriangle : c.pointEmpty;
      ctx.beginPath();
      if (up) { ctx.moveTo(x, y - k); ctx.lineTo(x + k, y + k * 0.8); ctx.lineTo(x - k, y + k * 0.8); }
      else { ctx.moveTo(x, y + k); ctx.lineTo(x + k, y - k * 0.8); ctx.lineTo(x - k, y - k * 0.8); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (reqs.length === 0) {
      ctx.strokeStyle = c.textMuted; ctx.fillStyle = c.pointEmpty;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (reqs.length === 1) {
      const a = reqs[0]!;
      ctx.strokeStyle = col(a); ctx.fillStyle = filled(a) ? col(a) : c.pointEmpty;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else {
      // сине-зелёная: левая половина — синяя ось, правая — зелёная; заливка по половинам
      const halves: [Axis, number, number][] = [[reqs[0]!, Math.PI / 2, Math.PI * 1.5], [reqs[1]!, -Math.PI / 2, Math.PI / 2]];
      for (const [a, from, to] of halves) {
        ctx.fillStyle = filled(a) ? col(a) : c.pointEmpty;
        ctx.strokeStyle = col(a);
        ctx.beginPath(); ctx.arc(x, y, r, from, to); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
  },

  drawBox(this: App): void {
    const bx = this.box;
    if (!bx) return;
    const ctx = this.ctx, r = boxRect(bx);
    ctx.save();
    ctx.strokeStyle = this.colors.selectHalo; ctx.fillStyle = this.colors.selectHalo;
    ctx.globalAlpha = 0.15; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1; ctx.lineWidth = 1.5;
    // справа налево — пунктир: берёт всё, чего коснулась
    if (bx.x1 < bx.x0) ctx.setLineDash([5, 4]);
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  },

  /** Вписать всю сцену (стены, значки, лазер) в свободную часть экрана. Пустая сцена — исходный масштаб. */
  fitPlan(this: App): void {
    const pts: P2[] = [];
    for (const w of this.doc.walls) pts.push(...w.pts);
    for (const m of this.doc.markers) pts.push({ x: m.x, y: m.y });
    if (this.doc.laser) pts.push(this.doc.laser);
    const f = this.freeArea();
    if (!pts.length) { this.scale = defaults.initialScalePxPerMm; this.ox = f.x + 20; this.oy = f.y + 20; this.refresh(); return; }
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const w = Math.max(x1 - x0, 500), h = Math.max(y1 - y0, 500);
    this.scale = Math.max(0.02, Math.min(2, Math.min(f.w / w, f.h / h)));
    this.ox = f.x + f.w / 2 - ((x0 + x1) / 2) * this.scale;
    this.oy = f.y + f.h / 2 - ((y0 + y1) / 2) * this.scale;
    this.refresh();
  },

  /** Свободная часть холста: между панелью высот слева, верхними кнопками и правым меню, с полями. */
  freeArea(this: App): { x: number; y: number; w: number; h: number } {
    const c = this.canvas.getBoundingClientRect();
    const hp = this.hpanel.hidden ? null : this.hpanel.getBoundingClientRect();
    const tp = this.top.getBoundingClientRect();
    const mn = this.menu.getBoundingClientRect();
    const pad = 40;
    const x = (hp && hp.width ? hp.right - c.left : 0) + pad;
    const y = tp.bottom - c.top + pad;
    // меню справа на iPad/Mac; на узком экране оно снизу (тогда ограничивает высоту)
    const right = mn.left > c.left + c.width / 2 ? mn.left - c.left - pad : c.width - pad;
    const bottom = mn.top > c.top + c.height / 2 ? mn.top - c.top - pad : c.height - pad;
    return { x, y, w: Math.max(150, right - x), h: Math.max(150, bottom - y) };
  },

  zoomAt(this: App, x: number, y: number, k: number): void {
    if (this.view === 'front') {
      const u = (x - this.fox) / this.fs, H = (this.foy - y) / this.fs;
      this.fs = Math.max(0.02, Math.min(2, this.fs * k));
      this.fox = x - u * this.fs; this.foy = y + H * this.fs;
      this.render();
      return;
    }
    const w = this.toWorld(x, y);
    this.scale = Math.max(0.02, Math.min(2, this.scale * k));
    this.ox = x - w.x * this.scale;
    this.oy = y - w.y * this.scale;
    this.render();
  },

  panBy(this: App, dx: number, dy: number): void {
    if (this.view === 'front') { this.fox += dx; this.foy += dy; } else { this.ox += dx; this.oy += dy; }
    this.render();
  },

  markerAt(this: App, x: number, y: number): Marker | null {
    const pad = defaults.hitPaddingPx;
    const r = defaults.pointRadiusPx;
    for (const m of [...this.shownMarkers()].reverse()) {
      const s = this.toScreen(m);
      const ys = this.stackYs(m);
      const top = Math.min(...ys) - r - pad, bot = Math.max(...ys) + r + pad;
      if (Math.abs(x - s.x) <= r + pad && y >= top && y <= bot) return m;
    }
    return null;
  },

  laserHit(this: App, x: number, y: number): boolean {
    const l = this.doc.laser;
    if (!l) return false;
    const s = this.toScreen(l);
    return Math.hypot(x - s.x, y - s.y) <= 20;
  },

  wallPoint(this: App, world: P2): P2 {
    const v = nearestVertex(this.doc.walls, world, defaults.vertexSnapPx / this.scale);
    if (v) return v;
    // в построении архитектуры узел стены прилипает к точкам сетки (шаг — scene.json)
    const g = this.arch ? this.snapGrid(world) : world;
    const prev = this.wallDraft[this.wallDraft.length - 1];
    return prev ? snapOrtho(prev, g, defaults.orthoSnapDeg) : g;
  },

  /** Кружок «сюда прилипнет»; strong — угол или ортогональ (жирнее). */
  drawSnapRing(this: App, s: P2, strong: boolean): void {
    const ctx = this.ctx;
    ctx.strokeStyle = this.colors.snapGuide; ctx.lineWidth = strong ? 3 : 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, strong ? 9 : 7, 0, Math.PI * 2); ctx.stroke();
  },

  /** Ближайшая точка прилипания сетки: шаг snapStepMm от нуля мира. */
  snapGrid(this: App, p: P2): P2 {
    const s = scene.snapStepMm;
    return { x: Math.round(p.x / s) * s, y: Math.round(p.y / s) * s };
  },

  /** Разлиновка режима архитектуры: основные линии через 1000, вспомогательные через 500, точки прилипания через 100.
   *  Мелкое прячется, когда на экране сливается (пороги — scene.json). */
  drawGrid(this: App, W: number, H: number): void {
    const ctx = this.ctx, c = this.colors;
    const a = this.toWorld(0, 0), b = this.toWorld(W, H);
    const lines = (step: number, color: string) => {
      if (step * this.scale < scene.gridLinesMinPx) return;
      ctx.strokeStyle = color; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = Math.ceil(a.x / step) * step; x <= b.x; x += step) { const sx = Math.round(this.toScreen({ x, y: 0 }).x) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, H); }
      for (let y = Math.ceil(a.y / step) * step; y <= b.y; y += step) { const sy = Math.round(this.toScreen({ x: 0, y }).y) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(W, sy); }
      ctx.stroke();
    };
    lines(scene.gridMinorMm, c.gridMinor);
    lines(scene.gridMajorMm, c.gridMajor);
    const s = scene.snapStepMm;
    if (s * this.scale >= scene.gridDotsMinPx) {
      ctx.fillStyle = c.gridDot;
      for (let x = Math.ceil(a.x / s) * s; x <= b.x; x += s) for (let y = Math.ceil(a.y / s) * s; y <= b.y; y += s) {
        const p = this.toScreen({ x, y });
        ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 2, 2);
      }
    }
  },

  finishWall(this: App): void {
    const pts: P2[] = [];
    for (const p of this.wallDraft) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1]!.x, p.y - pts[pts.length - 1]!.y) > 1) pts.push(p);
    this.wallDraft = [];
    if (pts.length >= 2) this.mutate(() => { this.doc.addWall(pts); this.doc.syncSketch(); });
    else this.refresh();
  },

  /** Вектор от значка к стене или к другому значку. Ось — по направлению, если не выбрана вручную. */
  /** Куда встанет точка на стене: сначала угол (узел стены), потом линия стены. */
  snapOnWall(this: App, world: P2): { p: P2; corner: boolean } | null {
    const v = nearestVertex(this.doc.walls, world, defaults.cornerSnapPx / this.scale);
    if (v) return { p: v, corner: true };
    const h = nearestOnWalls(this.doc.walls, world, defaults.wallSnapPx / this.scale);
    return h ? { p: h.point, corner: false } : null;
  },

  /** Стоящий значок рядом с местом на экране — умеренное прилипание (markerSnapPx). */
  markerNear(this: App, at: P2, except: string): Marker | null {
    const s = this.toScreen(at);
    let best: Marker | null = null, bd = defaults.markerSnapPx;
    for (const m of this.shownMarkers()) {
      if (m.id === except) continue;
      const q = this.toScreen(m), dd = Math.hypot(q.x - s.x, q.y - s.y);
      if (dd <= bd) { bd = dd; best = m; }
    }
    return best;
  },

  /**
   * Куда придёт вектор от значка src, если отпустить в точке экрана p. По порядку:
   * значок под пальцем; почти вдоль луча лазера — ровно по ортогонали до стены на этой линии (и к значку рядом с местом удара);
   * иначе ближайшее место стены (сначала угол) или значок рядом с ним.
   */
  vectorTarget(this: App, src: Marker, p: P2): { marker: Marker | null; to: P2; ortho: boolean } | null {
    const d = this.doc;
    const tm = this.markerAt(p.x, p.y);
    if (tm && tm.id !== src.id) return { marker: tm, to: tm, ortho: false };
    const world = this.toWorld(p.x, p.y);
    const l = d.laser;
    const dx = world.x - src.x, dy = world.y - src.y, len = Math.hypot(dx, dy);
    if (l && len > 1) {
      const c = Math.cos(l.theta), s = Math.sin(l.theta);
      let u = { x: c, y: s }, best = -2;
      for (const a of [{ x: c, y: s }, { x: -c, y: -s }, { x: -s, y: c }, { x: s, y: -c }]) {
        const cos = (a.x * dx + a.y * dy) / len;
        if (cos > best) { best = cos; u = a; }
      }
      if (Math.acos(Math.min(1, best)) * 180 / Math.PI <= defaults.vectorOrthoSnapDeg) {
        const tw = u.x * dx + u.y * dy;
        let hit: P2 | null = null, hd = defaults.vectorOrthoReachPx / this.scale;
        for (const w of d.walls) for (let i = 0; i + 1 < w.pts.length; i++) {
          const t = rayHit(src, u, w.pts[i]!, w.pts[i + 1]!);
          if (t !== null && t > 20 && Math.abs(t - tw) <= hd) { hd = Math.abs(t - tw); hit = { x: src.x + u.x * t, y: src.y + u.y * t }; }
        }
        if (hit) {
          const near = this.markerNear(hit, src.id);
          return near ? { marker: near, to: near, ortho: true } : { marker: null, to: hit, ortho: true };
        }
      }
    }
    const sw = this.snapOnWall(world);
    if (!sw) return null;
    const near = this.markerNear(sw.p, src.id);
    return near ? { marker: near, to: near, ortho: false } : { marker: null, to: sw.p, ortho: false };
  },

  dropVector(this: App, srcId: string, p: P2): void {
    const d = this.doc;
    const src = d.markers.find(m => m.id === srcId);
    this.vecFrom = null;
    if (!src) { this.refresh(); return; }
    if (!d.laser) { this.say('Вектору нужен лазер: поставьте его'); return; }
    const vt = this.vectorTarget(src, p);
    if (!vt) { this.say('Вектор ведут к стене или к точке: отпустите на линии стены'); return; }
    const target: { marker: string } | { at: P2 } = vt.marker ? { marker: vt.marker.id } : { at: vt.to };
    const to = vt.to;
    const auto = vectorAxis(d.laser, src, to, defaults.vectorDirectionThresholdDeg);
    const axis = this.vecAxis ?? auto.axis;
    const sign: 1 | -1 = axis === auto.axis ? auto.sign : vectorAxis(d.laser, src, to, axis === 'g' ? 90 : 0).sign;
    this.mutate(() => {
      const res = d.addVectorFrom(src.id, target, axis, sign);
      this.selectVector(groupOf(res.vectors[0]!));
    });
  },
};

export type PlanView = typeof planView;
