// Приложение: состояние, хранение, отмена, кадр. Остальное — по модулям рядом:
// plan-view (вид сверху), front-view (вид спереди), menu, input, selection, zones.
import defaults from '../config/defaults.json';
import theme from '../config/theme.json';
import scene from '../config/scene.json';
import type { Marker } from '../core/doc.ts';
import { Doc } from '../core/doc.ts';
import { Library } from '../core/library.ts';
import type { HMode } from '../core/model.ts';
import type { P2 } from '../core/plan.ts';
import { IdbKv, requestPersistent } from './idb.ts';
import type { Tool, Focus, BrushX, View, DragKind, Colors } from './types.ts';
import { docOpts } from './types.ts';
import { planView } from './plan-view.ts';
import type { PlanView } from './plan-view.ts';
import { frontView } from './front-view.ts';
import type { FrontView } from './front-view.ts';
import { menuMethods } from './menu.ts';
import type { Menu } from './menu.ts';
import { inputMethods } from './input.ts';
import type { Input } from './input.ts';
import { selectionMethods } from './selection.ts';
import type { Selection } from './selection.ts';
import { zonesMethods } from './zones.ts';
import type { Zones } from './zones.ts';

const OLD_STORE_KEY = 'laser-survey-doc-v1'; // прежнее хранение в localStorage: переносим один раз

// Методы из соседних модулей видны как методы App.
export interface App extends PlanView, FrontView, Menu, Input, Selection, Zones {}
export class App {
  doc: Doc;
  lib: Library;
  objectId: string;
  zoneId: string;
  modal = false;
  snaps: { seq: number; savedAt: number | null; valid: boolean }[] = [];
  pending: Promise<unknown> = Promise.resolve();
  tool: Tool = 'select';
  /** Режим построения архитектуры (кнопка слева нажата). Отжата — образмеривание. Меняется только то, что видно. */
  arch = false;
  brush: BrushX = 'blue';
  view: View = 'plan';
  selWall: { wall: string; seg: number } | null = null;
  hmode: HMode = 'horizon';
  fs = 0.1; fox = 80; foy = 560;
  presetsOpen = false;
  selected: string | null = null;
  focus: Focus = null;
  /** Набранное для поля в фокусе: видно прямо в поле, записывается по Enter или при переходе к другому полю. */
  input = '';
  /** Калькулятор как калькулятор: табло нажато — набор идёт в табло, Enter считает; поля не трогает. */
  calcMode = false;
  /** Порядок полей для Enter и первого курсора (scene.json, решение 033). Копия — можно пробовать иначе, не трогая код. */
  fields = {
    order: scene.fieldOrder as 'topDown' | 'bottomUp',
    enterIntoHeader: scene.enterIntoHeader,
    startInHeader: scene.startInHeader,
    enterFromHeader: scene.enterFromHeader,
  };
  calcInput = '';
  /** Правка поля как в обычном поле ввода: для какого поля начата (ключ фокуса), что было, выделено ли целиком. */
  editKey: string | null = null;
  inputOrig = '';
  inputSel = false;
  history: string[] = [];
  wallDraft: P2[] = [];
  vecFrom: string | null = null;
  /** Выделенный вектор (стрелка целиком: группа колонки или одиночный). */
  selVec: string | null = null;
  /** Дополнительное выделение (рамка, Shift): «m:ID» значок, «v:GROUP» вектор, «w:WALL:SEG» отрезок стены, «laser». */
  extra = new Set<string>();
  /** Отрезок selWall выделен как объект (его можно удалить), а не только запомнен как стена для вида спереди. */
  wallPicked = false;
  /** Выделен лазер. */
  selLaser = false;
  /** Почему последнее действие ничего не сделало — первая строка меню, пока не случится следующее действие. */
  notice = '';
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  vecAxis: 'b' | 'g' | null = null;
  hover: P2 | null = null;
  scale = defaults.initialScalePxPerMm;
  ox = 60;
  oy = 110;
  undo: string[] = [];
  redo: string[] = [];
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  top: HTMLElement;
  menu: HTMLElement;
  modalEl!: HTMLElement;
  hpanel!: HTMLElement;
  colors: Colors = theme.light;
  dark = matchMedia('(prefers-color-scheme: dark)');
  ptrs = new Map<number, { x: number; y: number }>();
  drag: null | { kind: DragKind; moved: boolean; sx: number; sy: number; id?: string; shift?: boolean; wasSel?: boolean; pinch?: { d: number; scale: number; cx: number; cy: number; wx: number; wy: number } } = null;
  lastTap = { t: 0, x: 0, y: 0 };

  /** Запуск: открыть хранилище, перенести старое, найти последнюю зону и загрузить её документ. */
  static async start(root: HTMLElement): Promise<App> {
    const lib = new Library(new IdbKv());
    await lib.init();
    void requestPersistent();
    if (lib.index.objects.length === 0) {
      const o = await lib.createObject('Объект 1');
      try {
        const old = localStorage.getItem(OLD_STORE_KEY);
        if (old) { Doc.fromJSON(old, docOpts); await lib.saveZone(o.zones[0]!.id, old); localStorage.removeItem(OLD_STORE_KEY); }
      } catch { /* старого документа нет или он не читается */ }
    }
    let act = lib.index.active;
    if (!act || !lib.index.objects.some(o => o.id === act!.object)) {
      const o = lib.index.objects[0]!;
      act = { object: o.id, zone: o.zones[0]!.id };
      await lib.setActive(act.object, act.zone);
    }
    let doc: Doc | null = null;
    try { const j = await lib.loadZone(act.zone); doc = j ? Doc.fromJSON(j, docOpts) : null; } catch { doc = null; }
    return new App(root, lib, act.object, act.zone, doc ?? new Doc(docOpts));
  }

  private constructor(root: HTMLElement, lib: Library, objectId: string, zoneId: string, doc: Doc) {
    this.lib = lib;
    this.objectId = objectId;
    this.zoneId = zoneId;
    this.doc = doc;
    // пустая зона открывается в построении: сначала рисуют стены
    this.arch = doc.walls.length === 0;
    root.innerHTML = '<canvas id="plan"></canvas><div id="top"></div><div id="hpanel" hidden></div><div id="menu"></div><div id="modal" hidden></div>';
    this.canvas = root.querySelector('#plan') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.top = root.querySelector('#top') as HTMLElement;
    this.menu = root.querySelector('#menu') as HTMLElement;
    this.modalEl = root.querySelector('#modal') as HTMLElement;
    this.hpanel = root.querySelector('#hpanel') as HTMLElement;
    this.applyTheme();
    this.dark.addEventListener('change', () => { this.applyTheme(); this.render(); });
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    this.bindCanvas();
    this.bindMenu();
    this.bindKeys();
    this.resize();
    this.refresh();
  }

  /** Запись зоны: каждое изменение уходит сразу новым снимком, записи идут по очереди. */
  save(): Promise<unknown> {
    const json = this.doc.toJSON();
    const zone = this.zoneId;
    this.pending = this.pending.then(() => this.lib.saveZone(zone, json)).catch(() => {
      this.history.unshift('Не удалось сохранить — повторю при следующем изменении');
      this.renderMenu();
    });
    return this.pending;
  }

  /** Любое изменение документа идёт через неё: снимок для «Отменить», сохранение, перерисовка. */
  mutate(fn: () => void): void {
    this.notice = '';
    this.pushUndo();
    fn();
    this.afterChange();
  }

  pushUndo(): void {
    this.undo.push(this.doc.toJSON());
    if (this.undo.length > defaults.undoDepth) this.undo.shift();
    this.redo = [];
  }

  afterChange(): void {
    if (this.selected && !this.doc.markers.some(m => m.id === this.selected)) { this.selected = null; this.focus = null; }
    if (this.selVec && this.doc.groupVectors(this.selVec).length === 0) { this.selVec = null; this.focus = null; }
    this.pruneSelection();
    this.save();
    this.refresh();
  }

  doUndo(): void {
    const s = this.undo.pop();
    if (!s) return;
    this.redo.push(this.doc.toJSON());
    this.doc = Doc.fromJSON(s, docOpts);
    this.afterChange();
  }

  doRedo(): void {
    const s = this.redo.pop();
    if (!s) return;
    this.undo.push(this.doc.toJSON());
    this.doc = Doc.fromJSON(s, docOpts);
    this.afterChange();
  }

  refresh(): void {
    this.renderTop();
    this.renderMenu();
    this.renderHeightPanel();
    this.render();
  }

  applyTheme(): void {
    this.colors = this.dark.matches ? theme.dark : theme.light;
    const st = document.documentElement.style;
    for (const [k, v] of Object.entries(this.colors)) st.setProperty(`--${k}`, v);
    st.setProperty('--menuW', `${defaults.rightMenuWidthPx}px`);
  }

  toScreen(p: P2): P2 { return { x: p.x * this.scale + this.ox, y: p.y * this.scale + this.oy }; }

  toWorld(x: number, y: number): P2 { return { x: (x - this.ox) / this.scale, y: (y - this.oy) / this.scale }; }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.render();
  }

  pos(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** Значки точек, которые видны и ловят касания: в режиме архитектуры — никакие. */
  shownMarkers(): Marker[] {
    return this.arch ? [] : this.doc.markers;
  }

  /** Кнопка слева: построение архитектуры ↔ образмеривание. Данные и функции не меняются, только видимость. */
  setArch(on: boolean): void {
    if (this.arch === on) return;
    if (this.tool === 'wall') this.finishWall();
    this.arch = on;
    this.clearSel();
    this.vecFrom = null;
    this.notice = '';
    // инструмент чужого режима не остаётся включённым
    if (on ? this.tool === 'point' || this.tool === 'vector' : this.tool === 'wall' || this.tool === 'laser') this.tool = 'select';
    this.refresh();
  }

  setTool(t: Tool): void {
    if (this.tool === 'wall' && t !== 'wall') this.finishWall();
    if (this.view === 'front' && (t === 'wall' || t === 'laser' || t === 'vector')) this.view = 'plan';
    this.vecFrom = null;
    this.notice = '';
    this.tool = t;
    this.refresh();
  }

  /** Сообщение в первой строке меню: почему действие ничего не сделало. Гаснет при следующем изменении. */
  say(text: string): void {
    this.notice = text;
    this.refresh();
  }

  selMarker(): Marker | null {
    return this.selected ? this.doc.markers.find(m => m.id === this.selected) ?? null : null;
  }

  /** Число для показа: без минуса — сторону автор видит по лучу лазера (знак хранит ядро, решение 013). */
  fmt(v: number): string {
    const r = Math.round(Math.abs(v) * 10) / 10 + 0; // +0 убирает «−0»
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }

  esc(t: string): string {
    return t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  }
}

Object.assign(App.prototype, planView, frontView, menuMethods, inputMethods, selectionMethods, zonesMethods);
