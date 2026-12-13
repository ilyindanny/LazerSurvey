// Ввод: мышь, касания, клавиатура, калькулятор.
// Методы App: подмешиваются в прототип в app.ts.
import defaults from '../config/defaults.json';
import { calcEval, calcPress } from '../core/calc.ts';
import type { Brush, Marker, VFocus } from '../core/doc.ts';
import { BRUSH_REQUESTS, SLOT_COUNT, groupOf } from '../core/doc.ts';
import type { Axis } from '../core/types.ts';
import { AXES } from '../core/types.ts';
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
      // первое касание выделяет значок (вертикаль раскрывается стопкой); касание по раскрытой стопке выбирает точку
      const wasSel = this.selected === mk.id;
      if (!wasSel) { this.selectMarker(mk.id); this.refresh(); }
      this.drag = { kind: 'marker', id: mk.id, ...base, wasSel };
      return;
    }
    if (this.tool === 'select' && this.arch && this.laserHit(p.x, p.y)) {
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
    if (d.kind === 'marker') {
      if (d.moved) { this.afterChange(); return; }
      if (d.wasSel && d.id) this.pickPoint(d.id, p.y);
      this.tap(p, true);
      return;
    }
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
        // Кисть «Высота» (метка пола) — по-своему: двойное касание ставит следующую точку вверх.
        if (this.brush === 'height' || this.brush === 'floor') {
          if (dbl) {
            let added: string | null = null;
            this.mutate(() => { added = this.doc.addHeightUp(mk.id); this.selectMarker(mk.id); });
            if (!added) this.say('Выше этой точки форм нет');
          }
          return;
        }
        // Остальные кисти по стоящей точке добавляют свои запросы (синяя, потом зелёная — обе оси); повтор ничего не меняет.
        // Метку пола кисти не трогают. Двойное касание на виде сверху ничего не делает.
        const isFloor = mk.pointIds.some(pid => this.doc.model.points.get(pid)?.floor);
        if (!isFloor && this.doc.marker(mk.id).pointIds.some(pid => BRUSH_REQUESTS[this.brush as Brush].some(a => !this.doc.model.points.get(pid)!.axes[a].request))) {
          this.mutate(() => { this.doc.addRequests(mk.id, BRUSH_REQUESTS[this.brush as Brush]); this.selectMarker(mk.id); });
        }
        return;
      }
      if (!this.doc.laser) { this.say('Сначала поставьте лазер: от него считаются числа точек'); return; }
      // сначала угол, потом линия стены; мимо стены — точка на полу
      const hit = this.snapOnWall(world);
      const at = hit ? hit.p : world;
      this.mutate(() => {
        // «Высота» ставит запрос высоты на нижнее, что видно сверху, — на пол (это и есть замер пола)
        // на стене — вертикаль по панели высот (пустая панель — одна точка); мимо стены — точка на полу
        const m = this.brush === 'height' || this.brush === 'floor' ? this.doc.addFloorMarker(at)
          : (hit ? this.doc.addPanelVertical(at, this.brush) : null) ?? this.doc.addPointMarker(at, this.brush, hit ? undefined : 0);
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
      // в образмерке стена кликом не выделяется (решение 030)
      const hit = this.arch ? nearestOnWalls(this.doc.walls, world, defaults.wallSnapPx / this.scale) : null;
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
      // Delete и Backspace: в поле — правка поля, как в любом поле ввода; без поля — удалить выделенное
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (this.calcMode || this.focus) this.press('back');
        else if (this.hasSel()) this.deleteSelection();
        return;
      }
      // стрелки и Tab — по полям меню, как в таблице (решение 031)
      const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      if (!this.calcMode && (arrows[e.key] || e.key === 'Tab')) {
        const moved = e.key === 'Tab' ? this.stepFocus(e.shiftKey ? -1 : 1) : this.moveFocus(...arrows[e.key]!);
        if (moved || e.key === 'Tab') e.preventDefault();
        return;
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
    if (this.calcMode) { if (this.calcInput !== '') this.calcInput = ''; else this.calcMode = false; this.renderMenu(); return; }
    // в поле: первый Esc отменяет правку, второй выходит из поля (тогда Delete удаляет выделенное)
    if (this.focus) {
      if (this.editDirty()) { this.input = this.inputOrig; this.inputSel = this.input !== ''; this.refresh(); return; }
      this.focus = null; this.resetEdit(); this.refresh(); return;
    }
    // снимать нечего — Esc отжимает инструмент (как «Закончить»)
    if (!this.hasSel() && this.tool !== 'select') { this.setTool('select'); return; }
    this.clearSel();
    this.notice = '';
    this.refresh();
  },

  press(this: App, key: string): void {
    if (this.calcMode) {
      // табло калькулятора: обычный калькулятор, Enter — «равно»
      if (key === 'enter') {
        const v = calcEval(this.calcInput);
        if (v !== null && this.calcInput !== '') { this.history.unshift(`${this.calcInput} = ${this.fmt(v)}`); this.calcInput = String(Math.round(v * 10) / 10); }
      } else this.calcInput = calcPress(this.calcInput, key);
      this.renderMenu();
      return;
    }
    if (key === 'enter') { this.commitInput(); return; }
    if (!this.focus) return;
    this.syncEdit();
    // как в обычном поле: число выделено целиком — набор заменяет его, ⌫ и C стирают целиком
    if (this.inputSel) { this.inputSel = false; if (key === 'back' || key === 'clear') this.input = ''; else this.input = calcPress('', key); }
    else this.input = calcPress(this.input, key);
    this.renderMenu();
    this.renderHeightPanel();
  },

  /** Ключ поля в фокусе — чтобы понять, что фокус сменился и правку надо начать заново. */
  focusKey(this: App): string | null {
    return this.focus ? JSON.stringify(this.focus) : null;
  },

  /** Число, которое сейчас записано в поле фокуса (без минуса, как на экране); пусто — ничего не записано. */
  focusText(this: App): string {
    const f = this.focus, d = this.doc;
    if (!f) return '';
    let v: number | null | undefined = null;
    if (f.kind === 'cell') v = f.cell.vector ? d.model.vectors.get(f.cell.vector)?.length : d.model.points.get(f.cell.point)?.axes[f.cell.axis].own;
    else if (f.kind === 'header') { const m = d.markers.find(x => x.id === f.marker); const l = m?.lineId ? d.model.lines.get(m.lineId) : undefined; v = l && l.axis === f.axis ? l.value : null; }
    else if (f.kind === 'vlen') v = d.model.vectors.get(f.vector)?.length;
    else if (f.kind === 'vgroup') { const vs = d.groupVectors(f.group); v = vs.length && vs.every(x => x.length === vs[0]!.length) ? vs[0]!.length : null; }
    else if (f.kind === 'slot') v = d.slots[f.index];
    else if (f.kind === 'wallh') v = d.wallHeight;
    return v === null || v === undefined ? '' : this.fmt(v);
  },

  /** Фокус сменился — правка начинается заново: в поле его число, выделенное целиком. */
  syncEdit(this: App): void {
    const k = this.focusKey();
    if (k === this.editKey) return;
    this.editKey = k;
    this.input = this.inputOrig = this.focusText();
    this.inputSel = this.input !== '';
  },

  /** Правка закончена или брошена: следующее касание поля начнёт её заново. */
  resetEdit(this: App): void {
    this.editKey = null;
    this.input = '';
    this.inputOrig = '';
    this.inputSel = false;
  },

  /** Изменил ли автор поле (набрал другое число или стёр). */
  editDirty(this: App): boolean {
    this.syncEdit();
    return this.input !== this.inputOrig;
  },

  /** Записать число в поле фокуса (общая часть Enter и ухода с поля). */
  writeFocus(this: App, f: NonNullable<Focus>, val: number): void {
    if (f.kind === 'header') this.doc.setHeader(f.marker, f.axis, val);
    else if (f.kind === 'vgroup') this.doc.setGroupLength(f.group, val);
    else if (f.kind === 'vlen') this.doc.model.setVectorLength(f.vector, val);
    else if (f.kind === 'slot') this.doc.setSlot(f.index, val > 0 ? val : null);
    else if (f.kind === 'wallh') { if (val > 0) this.doc.wallHeight = val; }
    else this.doc.setCell(f.cell, val, f.cell.axis === 'h' ? this.hmode : undefined);
  },

  /** Стереть число в поле фокуса (поле очищено и записано). Высоту стены стереть нельзя. */
  clearFocus(this: App, f: NonNullable<Focus>): void {
    if (f.kind === 'header') this.doc.clearHeader(f.marker);
    else if (f.kind === 'vgroup') for (const v of this.doc.groupVectors(f.group)) this.doc.model.setVectorLength(v.id, null);
    else if (f.kind === 'vlen') this.doc.model.setVectorLength(f.vector, null);
    else if (f.kind === 'slot') this.doc.setSlot(f.index, null);
    else if (f.kind === 'cell') this.doc.clearCell(f.cell);
  },

  /** Записать правку поля, если она есть: число — записать, пусто — стереть. Без перехода дальше. */
  applyEdit(this: App, f: NonNullable<Focus>): boolean {
    if (!this.editDirty()) return false;
    const label = this.focusLabel();
    if (this.input === '') {
      this.mutate(() => this.clearFocus(f));
      this.history.unshift(`${label} — стёрто`);
      return true;
    }
    const val = calcEval(this.input);
    if (val === null) return false;
    this.mutate(() => this.writeFocus(f, val));
    this.history.unshift(`${label} = ${this.fmt(val)}`);
    return true;
  },

  /** Ушли с поля, где что-то изменено, — изменение записывается (иначе то, что видно в поле, пропало бы). */
  commitPending(this: App): void {
    const f = this.focus;
    if (f && !this.calcMode) this.applyEdit(f);
    this.resetEdit();
  },

  /** Enter: записать правку поля (число или «стёрто») и перейти к следующему пустому запросу. Без правки — только переход. */
  commitInput(this: App): void {
    const f = this.focus;
    if (f) this.applyEdit(f);
    this.resetEdit();
    this.advance(f);
    this.refresh();
  },

  /**
   * Enter: следующее поле — только внутри того же значка (решение 031). В меню точки — вниз по колонке
   * по запрошенным ячейкам, потом в следующую колонку с запросами; в меню вектора — вниз по длинам;
   * в панели высот — следующий слот. Дальше некуда — курсор остаётся на месте, на другие значки не прыгает.
   */
  advance(this: App, from: Focus): void {
    const next = this.nextField(from);
    if (next) {
      if (next.kind === 'cell' || next.kind === 'vgroup' || next.kind === 'vlen') this.applyFocus(next);
      else this.focus = next;
      return;
    }
    this.focus = from;
    if (from?.kind === 'cell') {
      const m = this.doc.markerOfPoint(from.cell.point);
      if (m) this.say(m.pointIds.length > 1 ? 'Запросы этой вертикали пройдены' : 'Запросы этой точки пройдены');
    }
  },

  /** Куда Enter ведёт из поля (null — дальше некуда): следующая цель после этого поля в порядке его значка. */
  nextField(this: App, from: Focus): Focus {
    const d = this.doc;
    if (!from) {
      const m = this.selMarker();
      return m ? this.enterOrder(m)[0] ?? null : this.selVec ? this.vectorStart(this.selVec) : null;
    }
    if (from.kind === 'slot') return from.index + 1 < SLOT_COUNT ? { kind: 'slot', index: from.index + 1 } : null;
    if (from.kind === 'wallh') return null;
    // шапку автор выбрал сам — Enter записывает и оставляет курсор в ней (scene.json, решение 033)
    if ((from.kind === 'header' || from.kind === 'vgroup') && !this.fields.enterFromHeader) return null;
    let order: { f: NonNullable<Focus>; target: boolean }[];
    if (from.kind === 'vgroup' || from.kind === 'vlen') {
      const g = from.kind === 'vgroup' ? from.group : (() => { const v = d.model.vectors.get(from.vector); return v ? groupOf(v) : null; })();
      if (!g) return null;
      order = this.vectorOrder(g);
    } else {
      const m = from.kind === 'cell' ? d.markerOfPoint(from.cell.point) : d.markers.find(x => x.id === from.marker);
      if (!m) return null;
      order = this.markerOrder(m);
    }
    const at = order.findIndex(x => fieldKey(x.f) === fieldKey(from));
    return order.slice(at + 1).find(x => x.target)?.f ?? null;
  },

  /** Точки значка в порядке Enter: сверху вниз или снизу вверх (scene.json). */
  pointsInOrder(this: App, m: Marker): string[] {
    return this.fields.order === 'bottomUp' ? [...m.pointIds] : [...m.pointIds].reverse();
  },

  /**
   * Все поля меню значка в порядке Enter: по колонкам (синяя, зелёная, высота); в колонке шапка «Вся вертикаль»,
   * потом точки по направлению. target — куда Enter может прийти: запрошенные ячейки (кроме ждущих вектор);
   * шапка — только если так в scene.json.
   */
  markerOrder(this: App, m: Marker): { f: NonNullable<Focus>; target: boolean }[] {
    const d = this.doc, out: { f: NonNullable<Focus>; target: boolean }[] = [];
    for (const a of AXES) {
      if (m.lineId) out.push({ f: { kind: 'header', marker: m.id, axis: a }, target: this.fields.enterIntoHeader && !!d.model.points.get(m.pointIds[0]!)?.axes[a].request });
      for (const pid of this.pointsInOrder(m)) {
        if (this.waitsVector(pid, a)) continue;
        out.push({ f: { kind: 'cell', cell: { point: pid, axis: a } }, target: !!d.model.points.get(pid)?.axes[a].request });
      }
    }
    return out;
  },

  /** Цели Enter в меню значка (см. markerOrder). */
  enterOrder(this: App, m: Marker): Focus[] {
    return this.markerOrder(m).filter(x => x.target).map(x => x.f);
  },

  /** Поля меню вектора в порядке Enter: «вся колонка» (цель — только если так в scene.json), потом длины по направлению. */
  vectorOrder(this: App, g: string): { f: NonNullable<Focus>; target: boolean }[] {
    const vs = this.doc.groupVectors(g); // снизу вверх
    const out: { f: NonNullable<Focus>; target: boolean }[] = vs.length > 1 ? [{ f: { kind: 'vgroup', group: g }, target: this.fields.enterIntoHeader }] : [];
    for (const v of this.fields.order === 'bottomUp' ? vs : [...vs].reverse()) out.push({ f: { kind: 'vlen', vector: v.id }, target: true });
    return out;
  },

  /** Первое поле, когда выбран значок: шапка (если так в scene.json), иначе первая пустая отдельная ячейка в порядке Enter. Всё заполнено — без курсора. */
  markerStart(this: App, m: Marker): Focus {
    if (this.fields.startInHeader && m.lineId) {
      const a = AXES.find(x => this.doc.model.points.get(m.pointIds[0]!)?.axes[x].request);
      if (a) return { kind: 'header', marker: m.id, axis: a };
    }
    const c = this.enterOrder(m).find(f => f?.kind === 'cell' && this.doc.isEmpty(f.cell));
    return c ?? null;
  },

  /** Первое поле, когда выбрана колонка векторов: «вся колонка» (если так в scene.json), иначе первая пустая длина по направлению, иначе первая. */
  vectorStart(this: App, g: string): VFocus {
    const order = this.vectorOrder(g);
    if (this.fields.startInHeader && order[0]?.f.kind === 'vgroup') return { kind: 'vgroup', group: g };
    const lens = order.filter(x => x.f.kind === 'vlen').map(x => x.f as { kind: 'vlen'; vector: string });
    return lens.find(f => this.doc.model.vectors.get(f.vector)?.length === null) ?? lens[0] ?? null;
  },

  /** В эту ось точки пришёл вектор без длины: ячейка ведёт в меню вектора, поля ввода в ней нет. */
  waitsVector(this: App, pid: string, a: Axis): boolean {
    for (const v of this.doc.model.vectors.values()) if (v.to === pid && v.axis === a && v.length === null) return true;
    return false;
  },

  /** Поля меню вектора сверху вниз: «вся колонка» (если векторов несколько), потом длины. */
  vectorRows(this: App, g: string): Focus[] {
    const vs = this.doc.groupVectors(g);
    const rows: Focus[] = vs.length > 1 ? [{ kind: 'vgroup', group: g }] : [];
    for (const v of [...vs].reverse()) rows.push({ kind: 'vlen', vector: v.id });
    return rows;
  },

  /** Поля открытого меню таблицей, как они стоят на экране (null — в клетке нет поля ввода). */
  fieldGrid(this: App): Focus[][] {
    const f = this.focus;
    if (f?.kind === 'slot') return Array.from({ length: SLOT_COUNT }, (_, i) => [{ kind: 'slot', index: i }]);
    if (f?.kind === 'wallh') return [[f]];
    if (this.selVec) return this.vectorRows(this.selVec).map(x => [x]);
    const m = this.selMarker();
    if (!m) return [];
    const rows: Focus[][] = [];
    if (m.lineId) rows.push(AXES.map(a => ({ kind: 'header', marker: m.id, axis: a })));
    for (const pid of [...m.pointIds].reverse()) rows.push(AXES.map(a => (this.waitsVector(pid, a) ? null : { kind: 'cell', cell: { point: pid, axis: a } })));
    return rows;
  },

  /** Перейти в поле: правка прежнего поля записывается, как при касании другого поля. */
  goField(this: App, f: NonNullable<Focus>): void {
    this.commitPending();
    this.focus = f;
    this.resetEdit();
    this.refresh();
  },

  /** Стрелка: соседнее поле по строке или колонке; у края — остаёмся. Без поля — первое поле меню. */
  moveFocus(this: App, dr: number, dc: number): boolean {
    const grid = this.fieldGrid();
    if (!grid.length) return false;
    const key = fieldKey(this.focus);
    let r = -1, c = -1;
    grid.forEach((row, i) => row.forEach((f, j) => { if (f && fieldKey(f) === key) { r = i; c = j; } }));
    if (r < 0) { const first = grid.flat().find(Boolean); if (first) this.goField(first); return !!first; }
    for (let i = r + dr, j = c + dc; i >= 0 && i < grid.length && j >= 0 && j < (grid[i]?.length ?? 0); i += dr, j += dc) {
      const f = grid[i]![j];
      if (f) { this.goField(f); return true; }
    }
    return true; // у края: стрелка поглощена, поле не меняется
  },

  /** Tab / Shift+Tab: следующее / предыдущее поле меню по строкам. */
  stepFocus(this: App, dir: 1 | -1): boolean {
    const list = this.fieldGrid().flat().filter((f): f is NonNullable<Focus> => !!f);
    if (!list.length) return false;
    const at = list.findIndex(f => fieldKey(f) === fieldKey(this.focus));
    const next = at < 0 ? list[0]! : list[(at + dir + list.length) % list.length]!;
    this.goField(next);
    return true;
  },

  /** Касание по точке раскрытой стопки: в меню — строка этой точки (первая запрошенная ячейка). */
  pickPoint(this: App, markerId: string, y: number): void {
    const m = this.doc.markers.find(x => x.id === markerId);
    if (!m) return;
    const pid = this.pointAt(m, y);
    if (!pid) return;
    const p = this.doc.model.points.get(pid)!;
    const a = AXES.find(x => p.axes[x].request && !this.waitsVector(pid, x)) ?? AXES.find(x => !this.waitsVector(pid, x));
    if (a) this.goField({ kind: 'cell', cell: { point: pid, axis: a } });
  },
};

export type Input = typeof inputMethods;

/** Ключ поля для сравнения (без лишних свойств вроде vector у ячейки). */
export function fieldKey(f: Focus): string {
  if (!f) return '';
  switch (f.kind) {
    case 'cell': return `c:${f.cell.point}:${f.cell.axis}`;
    case 'header': return `h:${f.marker}:${f.axis}`;
    case 'vgroup': return `g:${f.group}`;
    case 'vlen': return `v:${f.vector}`;
    case 'slot': return `s:${f.index}`;
    case 'wallh': return 'w';
  }
}
