// Ввод: мышь, касания, клавиатура, калькулятор.
// Методы App: подмешиваются в прототип в app.ts.
import defaults from '../config/defaults.json';
import { calcEval, calcPress } from '../core/calc.ts';
import type { Cell } from '../core/doc.ts';
import { groupOf } from '../core/doc.ts';
import type { P2 } from '../core/plan.ts';
import { defaultTheta, nearestOnWalls, nearestVertex, snapAngle } from '../core/plan.ts';
import type { Focus } from './types.ts';
import type { App } from './app.ts';

export const inputMethods = {
  bindCanvas(this: App): void {
    const c = this.canvas;
    c.addEventListener('pointerdown', e => this.down(e));
    c.addEventListener('pointermove', e => this.move(e));
    c.addEventListener('pointerup', e => this.up(e));
    c.addEventListener('pointercancel', e => { this.ptrs.delete(e.pointerId); this.drag = null; });
    // правая кнопка двигает сцену — своего меню у холста нет
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const p = this.pos(e as unknown as PointerEvent);
      // щипок трекпада приходит как колесо с Ctrl; ⌘ или Ctrl с колесом — тоже приближение
      if (e.ctrlKey || e.metaKey) { this.zoomAt(p.x, p.y, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01)); return; }
      // без клавиш — сдвиг сцены (два пальца по трекпаду, колесо мыши)
      const k = e.deltaMode === 1 ? 16 : 1;
      this.panBy(-e.deltaX * k, -e.deltaY * k);
    }, { passive: false });
  },

  down(this: App, e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId);
    if (this.view === 'front') { this.fdown(e); return; }
    const p = this.pos(e);
    this.ptrs.set(e.pointerId, p);
    // правая и средняя кнопки мыши двигают сцену
    if (e.pointerType === 'mouse' && e.button !== 0) { this.drag = { kind: 'pan', moved: true, sx: p.x, sy: p.y }; return; }
    if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()] as [P2, P2];
      this.drag = { kind: 'pinch', moved: true, sx: 0, sy: 0, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), scale: this.scale, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, ...(() => { const w = this.toWorld((a.x + b.x) / 2, (a.y + b.y) / 2); return { wx: w.x, wy: w.y }; })() } };
      return;
    }
    const world = this.toWorld(p.x, p.y);
    const base = { moved: false, sx: p.x, sy: p.y };
    if (this.tool === 'laser') {
      const v = nearestVertex(this.doc.walls, world, defaults.vertexSnapPx / this.scale) ?? (this.arch ? this.snapGrid(world) : world);
      this.pushUndo();
      this.doc.setLaser({ x: v.x, y: v.y, theta: defaultTheta(this.doc.walls, v) });
      this.drag = { kind: 'rotate', ...base };
      this.refresh();
      return;
    }
    const mk = this.tool !== 'wall' ? this.markerAt(p.x, p.y) : null;
    if (mk && this.tool === 'vector') {
      this.drag = { kind: 'vec', id: mk.id, ...base };
      return;
    }
    if (mk) {
      if (e.shiftKey && this.tool === 'select') { this.toggleSel(`m:${mk.id}`); this.promoteSingle(); this.refresh(); this.drag = null; return; }
      if (this.selected !== mk.id) { this.selectMarker(mk.id); this.refresh(); }
      this.drag = { kind: 'marker', id: mk.id, ...base };
      return;
    }
    if (this.tool === 'select' && this.laserHit(p.x, p.y)) {
      if (e.shiftKey) { this.toggleSel('laser'); this.refresh(); this.drag = null; return; }
      this.clearSel(); this.selLaser = true; this.refresh();
      this.drag = { kind: 'laser', ...base };
      return;
    }
    // пустое место: в «Выборе» — рамка, в других инструментах — касание (тянуть сцену — правой кнопкой или двумя пальцами)
    this.drag = { kind: this.tool === 'select' ? 'box' : 'tap', ...base, shift: e.shiftKey };
  },

  move(this: App, e: PointerEvent): void {
    if (this.view === 'front') { this.fmove(e); return; }
    const p = this.pos(e);
    const had = this.ptrs.has(e.pointerId);
    if (had) this.ptrs.set(e.pointerId, p);
    const world = this.toWorld(p.x, p.y);
    const d = this.drag;
    if (!d) {
      if (this.tool === 'wall' && this.wallDraft.length) { this.hover = this.wallPoint(world); this.render(); }
      else if (this.tool === 'vector' && this.vecFrom) { this.hover = world; this.render(); }
      else if (this.tool === 'point' && this.view === 'plan') { this.hover = world; this.render(); }
      return;
    }
    if (d.kind === 'pinch' && d.pinch && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()] as [P2, P2];
      const k = Math.hypot(a.x - b.x, a.y - b.y) / d.pinch.d;
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      // точка сцены под пальцами запомнена в начале щипка и остаётся под их серединой
      this.scale = Math.max(0.02, Math.min(2, d.pinch.scale * k));
      this.ox = cx - d.pinch.wx * this.scale;
      this.oy = cy - d.pinch.wy * this.scale;
      this.render();
      return;
    }
    if (!had) return;
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < 6) return;
    if (d.kind === 'box') {
      d.moved = true;
      this.box = { x0: d.sx, y0: d.sy, x1: p.x, y1: p.y };
      this.render();
    } else if (d.kind === 'tap') {
      d.moved = true;
    } else if (d.kind === 'vec') {
      d.moved = true;
      this.hover = world;
      this.render();
    } else if (d.kind === 'pan') {
      this.ox += p.x - d.sx; this.oy += p.y - d.sy;
      d.sx = p.x; d.sy = p.y; d.moved = true;
      this.render();
    } else if (d.kind === 'marker' && d.id) {
      const hit = this.snapOnWall(world);
      if (!d.moved) this.pushUndo();
      d.moved = true;
      if (hit) { this.doc.moveMarker(d.id, hit.p); this.render(); this.renderMenu(); }
    } else if (d.kind === 'laser' && this.doc.laser) {
      if (!d.moved) this.pushUndo();
      d.moved = true;
      const v = nearestVertex(this.doc.walls, world, defaults.vertexSnapPx / this.scale) ?? (this.arch ? this.snapGrid(world) : world);
      this.doc.setLaser({ ...this.doc.laser, x: v.x, y: v.y });
      this.render();
    } else if (d.kind === 'rotate' && this.doc.laser) {
      d.moved = true;
      const l = this.doc.laser;
      const th = Math.atan2(world.y - l.y, world.x - l.x);
      this.doc.setLaser({ ...l, theta: snapAngle(th, this.doc.walls, defaults.laserSnapDeg) });
      this.render();
    }
  },

  up(this: App, e: PointerEvent): void {
    if (this.view === 'front') { this.fup(e); return; }
    const p = this.pos(e);
    this.ptrs.delete(e.pointerId);
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'pinch') { if (this.ptrs.size === 0) this.drag = null; return; }
    this.drag = null;
    if (d.kind === 'rotate' || d.kind === 'laser') { this.afterChange(); return; }
    if (d.kind === 'vec') {
      this.hover = null;
      if (d.moved) { this.dropVector(d.id!, p); return; }
      if (this.vecFrom && this.vecFrom !== d.id) { this.dropVector(this.vecFrom, p); return; }
      if (this.vecFrom === d.id) this.vecFrom = null;
      else { this.vecFrom = d.id!; this.selectMarker(d.id!); }
      this.refresh();
      return;
    }
    if (d.kind === 'marker') { if (d.moved) this.afterChange(); else this.tap(p, true); return; }
    if (d.kind === 'box') {
      const bx = this.box;
      this.box = null;
      if (d.moved && bx) { this.applyBox(bx, !!d.shift); this.refresh(); } else this.tap(p, false, !!d.shift);
      return;
    }
    if (d.kind === 'tap') { if (!d.moved) this.tap(p, false); return; }
    if (d.kind === 'pan' && !d.moved) this.tap(p, false);
  },

  /** Касание без перетаскивания: действие инструмента; второе касание рядом — двойное. */
  tap(this: App, p: P2, onMarker: boolean, shift = false): void {
    const now = performance.now();
    const dbl = now - this.lastTap.t < defaults.doubleTapMs && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < defaults.doubleTapPx;
    this.lastTap = dbl ? { t: 0, x: 0, y: 0 } : { t: now, x: p.x, y: p.y };
    const world = this.toWorld(p.x, p.y);
    if (this.tool === 'wall') {
      if (dbl) { this.wallDraft.push(this.wallPoint(world)); this.finishWall(); return; }
      this.wallDraft.push(this.wallPoint(world));
      this.hover = null;
      this.refresh();
      return;
    }
    if (this.tool === 'point') {
      const mk = this.markerAt(p.x, p.y);
      if (mk) {
        // касание по стоящей точке выделяет её (это сделал down). Двойное: кисть «Высота» — следующая точка вверх
        // на ближайшем пересечении форм; остальные кисти — вертикаль из одиночной точки
        if (dbl && this.brush === 'height') {
          let added: string | null = null;
          this.mutate(() => { added = this.doc.addHeightUp(mk.id); this.selectMarker(mk.id); });
          if (!added) this.say('Выше этой точки форм нет');
        } else if (dbl && mk.pointIds.length === 1) this.mutate(() => { this.doc.makeVertical(mk.id); this.selectMarker(mk.id); });
        return;
      }
      if (!this.doc.laser) { this.say('Сначала поставьте лазер: от него считаются числа точек'); return; }
      // сначала угол, потом линия стены; мимо стены — точка на полу
      const hit = this.snapOnWall(world);
      const at = hit ? hit.p : world;
      this.mutate(() => {
        // «Высота» ставит запрос высоты на нижнее, что видно сверху, — на пол (это и есть замер пола)
        const m = this.brush === 'height' || this.brush === 'floor' ? this.doc.addFloorMarker(at)
          : this.doc.addPointMarker(at, this.brush, hit ? undefined : 0);
        this.selectMarker(m.id);
      });
      return;
    }
    if (this.tool === 'vector') {
      if (this.vecFrom) { this.dropVector(this.vecFrom, p); return; }
      const g = this.vectorAt(p);
      if (g) { this.selectVector(g); this.refresh(); return; }
      this.say('Вектор: коснитесь точки-источника, затем стены или точки, куда стреляете');
      return;
    }
    if (this.tool === 'select' && !onMarker) {
      const g = this.vectorAt(p);
      if (g) {
        if (shift) { this.toggleSel(`v:${g}`); this.promoteSingle(); } else this.selectVector(g);
        this.refresh();
        return;
      }
      const hit = nearestOnWalls(this.doc.walls, world, defaults.wallSnapPx / this.scale);
      if (hit && shift) this.toggleSel(`w:${hit.wall.id}:${hit.seg}`);
      else if (hit) { this.clearSel(); this.selWall = { wall: hit.wall.id, seg: hit.seg }; this.wallPicked = true; }
      else if (!shift) this.clearSel();
      this.refresh();
    }
  },

  bindKeys(this: App): void {
    window.addEventListener('keydown', e => {
      if (this.modal) return;
      // ⌘Z — отменить, ⌘⇧Z или ⌘Y — вернуть (на Windows то же с Ctrl)
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z') { e.preventDefault(); if (e.shiftKey) this.doRedo(); else this.doUndo(); }
        else if (key === 'y') { e.preventDefault(); this.doRedo(); }
        return;
      }
      if (e.altKey) return;
      // Delete — удалить выделенное; Backspace удаляет, только когда калькулятор ни во что не вводит
      if (e.key === 'Delete' || (e.key === 'Backspace' && this.input === '' && !this.focus)) {
        if (this.hasSel()) { e.preventDefault(); this.deleteSelection(); return; }
      }
      let k: string | null = null;
      if (/^[0-9]$/.test(e.key)) k = e.key;
      else if (e.key === '.' || e.key === ',') k = '.';
      else if (e.key === '+') k = '+';
      else if (e.key === '-') k = '−';
      else if (e.key === '*') k = '×';
      else if (e.key === '/') k = '÷';
      else if (e.key === 'Backspace') k = 'back';
      else if (e.key === 'Enter') k = 'enter';
      else if (e.key === 'Escape') { e.preventDefault(); this.escape(); return; }
      if (k) { e.preventDefault(); this.press(k); }
    });
  },

  /** Esc (и кнопка «Снять»): закончить стену, бросить начатый вектор, стереть ввод, иначе снять выделение. */
  escape(this: App): void {
    if (this.tool === 'wall' && this.wallDraft.length) { this.finishWall(); return; }
    if (this.vecFrom) { this.vecFrom = null; this.hover = null; this.refresh(); return; }
    if (this.input !== '') { this.input = ''; this.renderMenu(); return; }
    this.clearSel();
    this.notice = '';
    this.refresh();
  },

  press(this: App, key: string): void {
    if (key === 'enter') { this.commitInput(); return; }
    this.input = calcPress(this.input, key);
    this.renderMenu();
  },

  /** Enter: записать число в ячейку и перейти к следующему пустому запросу. Пустой ввод только переходит. */
  commitInput(this: App): void {
    const val = calcEval(this.input);
    const f = this.focus;
    if (val !== null && f) {
      const label = this.focusLabel();
      this.mutate(() => {
        if (f.kind === 'header') this.doc.setHeader(f.marker, f.axis, val);
        else if (f.kind === 'vgroup') this.doc.setGroupLength(f.group, val);
        else if (f.kind === 'vlen') this.doc.model.setVectorLength(f.vector, val);
        else if (f.kind === 'slot') this.doc.setSlot(f.index, val > 0 ? val : null);
        else if (f.kind === 'wallh') { if (val > 0) this.doc.wallHeight = val; }
        else this.doc.setCell(f.cell, val, f.cell.axis === 'h' ? this.hmode : undefined);
      });
      this.history.unshift(`${label} = ${this.fmt(val)}`);
      this.input = '';
      this.advance(f);
    } else if (this.input === '') {
      this.advance(f);
    }
    this.refresh();
  },

  advance(this: App, from: Focus): void {
    const d = this.doc;
    // в построении архитектуры Enter не уводит к запросам образмерки
    if (this.arch) { this.focus = null; return; }
    if (from?.kind === 'vgroup') { this.applyFocus(d.afterVector(from.group, null)); return; }
    if (from?.kind === 'vlen') {
      const v = d.model.vectors.get(from.vector);
      this.applyFocus(v ? d.afterVector(groupOf(v), v.id) : d.focusOf(d.nextEmpty(null)));
      return;
    }
    let next: Cell | null = null;
    if (!from || from.kind === 'slot' || from.kind === 'wallh') next = d.nextEmpty(null);
    else if (from.kind === 'cell') next = d.nextEmpty(from.cell);
    else {
      const m = d.marker(from.marker);
      next = d.cells().find(c => m.pointIds.includes(c.point) && d.isEmpty(c)) ?? d.nextEmpty({ point: m.pointIds[m.pointIds.length - 1]!, axis: 'h' });
    }
    this.applyFocus(d.focusOf(next));
  },
};

export type Input = typeof inputMethods;
