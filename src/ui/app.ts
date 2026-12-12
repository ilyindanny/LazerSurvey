import theme from '../config/theme.json';
import defaults from '../config/defaults.json';
import { Doc, BRUSH_REQUESTS, SLOT_COUNT, groupOf } from '../core/doc.ts';
import type { Brush, Cell, Marker, VFocus } from '../core/doc.ts';
import type { HMode } from '../core/model.ts';
import { calcEval, calcPress } from '../core/calc.ts';
import { defaultTheta, nearestOnWalls, nearestVertex, snapAngle, snapOrtho, toLaser, vectorAxis } from '../core/plan.ts';
import { exportDxf } from '../core/dxf.ts';
import { Library } from '../core/library.ts';
import { IdbKv, requestPersistent } from './idb.ts';
import { ipadView, phone, setIpadView } from './viewport.ts';
import type { P2 } from '../core/plan.ts';
import { AXES } from '../core/types.ts';
import type { Axis } from '../core/types.ts';

type Tool = 'select' | 'wall' | 'laser' | 'point' | 'vector';
type Focus = { kind: 'cell'; cell: Cell } | { kind: 'header'; marker: string; axis: Axis } | { kind: 'vgroup'; group: string } | { kind: 'vlen'; vector: string }
  | { kind: 'slot'; index: number } | { kind: 'wallh' } | null;
type BrushX = Brush | 'floor';
type View = 'plan' | 'front';
type DragKind = 'pan' | 'marker' | 'laser' | 'rotate' | 'pinch' | 'vec' | 'fpan' | 'fpoint' | 'box' | 'tap' | 'fbox';
type Colors = typeof theme.light;

const OLD_STORE_KEY = 'laser-survey-doc-v1'; // прежнее хранение в localStorage: переносим один раз
const AXIS_NAME: Record<Axis, string> = { b: 'синяя', g: 'зелёная', h: 'высота' };
const TOOL_HINT: Record<Tool, string> = {
  select: 'Выбор: касание — выделить, по пустому месту — рамка',
  wall: 'Стена: касания ставят углы, двойное касание — конец',
  laser: 'Лазер: нажмите и тяните, поворот прилипает к стенам',
  point: 'Точка: касание по стене ставит, двойное по точке — вертикаль',
  vector: 'Вектор: коснитесь источника, затем стены или точки',
};

const docOpts = {
  verticalHeights: defaults.verticalHeightsMm,
  singleHeight: defaults.singleHeightMm,
  fallbackHorizon: defaults.fallbackHorizonMm,
  wallHeight: defaults.wallHeightMm,
};

type Rect = { x: number; y: number; w: number; h: number };
const boxRect = (b: { x0: number; y0: number; x1: number; y1: number }): Rect =>
  ({ x: Math.min(b.x0, b.x1), y: Math.min(b.y0, b.y1), w: Math.abs(b.x1 - b.x0), h: Math.abs(b.y1 - b.y0) });
const inRect = (p: P2, r: Rect): boolean => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
/** Отрезок касается прямоугольника: конец внутри или пересекает одну из сторон. */
function segTouchesRect(a: P2, b: P2, r: Rect): boolean {
  if (inRect(a, r) || inRect(b, r)) return true;
  const c = [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
  const cross = (p: P2, q: P2, s: P2) => (q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x);
  const hit = (p1: P2, p2: P2, p3: P2, p4: P2) =>
    cross(p1, p2, p3) * cross(p1, p2, p4) <= 0 && cross(p3, p4, p1) * cross(p3, p4, p2) <= 0;
  return c.some((p, i) => hit(a, b, p, c[(i + 1) % 4]!));
}

export class App {
  doc: Doc;
  lib: Library;
  objectId: string;
  zoneId: string;
  modal = false;
  snaps: { seq: number; savedAt: number | null; valid: boolean }[] = [];
  private pending: Promise<unknown> = Promise.resolve();
  tool: Tool = 'select';
  brush: BrushX = 'blue';
  view: View = 'plan';
  selWall: { wall: string; seg: number } | null = null;
  hmode: HMode = 'horizon';
  fs = 0.1; fox = 80; foy = 560;
  presetsOpen = false;
  selected: string | null = null;
  focus: Focus = null;
  input = '';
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
  private box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  vecAxis: 'b' | 'g' | null = null;
  hover: P2 | null = null;
  scale = defaults.initialScalePxPerMm;
  ox = 60;
  oy = 110;

  private undo: string[] = [];
  private redo: string[] = [];
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private top: HTMLElement;
  private menu: HTMLElement;
  private modalEl!: HTMLElement;
  private hpanel!: HTMLElement;
  private colors: Colors = theme.light;
  private dark = matchMedia('(prefers-color-scheme: dark)');
  private ptrs = new Map<number, { x: number; y: number }>();
  private drag: null | { kind: DragKind; moved: boolean; sx: number; sy: number; id?: string; shift?: boolean; pinch?: { d: number; scale: number; cx: number; cy: number; wx: number; wy: number } } = null;
  private lastTap = { t: 0, x: 0, y: 0 };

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

  // ---------- состояние ----------

  /** Запись зоны: каждое изменение уходит сразу новым снимком, записи идут по очереди. */
  private save(): Promise<unknown> {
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

  private pushUndo(): void {
    this.undo.push(this.doc.toJSON());
    if (this.undo.length > defaults.undoDepth) this.undo.shift();
    this.redo = [];
  }

  private afterChange(): void {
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

  // ---------- тема ----------

  private applyTheme(): void {
    this.colors = this.dark.matches ? theme.dark : theme.light;
    const st = document.documentElement.style;
    for (const [k, v] of Object.entries(this.colors)) st.setProperty(`--${k}`, v);
    st.setProperty('--menuW', `${defaults.rightMenuWidthPx}px`);
  }

  // ---------- вид: преобразования ----------

  private toScreen(p: P2): P2 { return { x: p.x * this.scale + this.ox, y: p.y * this.scale + this.oy }; }
  private toWorld(x: number, y: number): P2 { return { x: (x - this.ox) / this.scale, y: (y - this.oy) / this.scale }; }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.render();
  }

  private pos(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---------- верхние кнопки ----------

  private renderTop(): void {
    const c = this.colors;
    const tb = (label: string, cls: string, act: string, extra = '') =>
      `<button class="tb ${cls}" data-act="${act}" ${extra}>${label}</button>`;
    const sw = (col: string) => `<span class="sw" style="border-color:${col};background:${col}"></span>`;
    const half = `<span class="sw" style="border-color:${c.blueAxis};background:linear-gradient(90deg,${c.blueAxis} 50%,${c.greenAxis} 50%)"></span>`;
    const brush = (b: BrushX, label: string, s: string) =>
      tb(`${s}${label}`, this.tool === 'point' && this.brush === b ? 'on' : '', 'brush', `data-brush="${b}"`);
    const tri = (col: string, down: boolean) => `<span class="tri ${down ? 'down' : 'up'}" style="color:${col}"></span>`;
    const o = this.lib.index.objects.find(x => x.id === this.objectId);
    const z = o?.zones.find(x => x.id === this.zoneId);
    this.top.innerHTML =
      tb(`${this.esc(o?.name ?? '')} · ${this.esc(z?.name ?? '')}`, '', 'modal') + '<span class="sep"></span>' +
      tb('Выбор', this.tool === 'select' ? 'on' : '', 'tool', 'data-tool="select"') +
      tb('Стена', this.tool === 'wall' ? 'on' : '', 'tool', 'data-tool="wall"') +
      tb('Лазер', this.tool === 'laser' ? 'on' : '', 'tool', 'data-tool="laser"') +
      '<span class="sep"></span>' +
      brush('blue', 'Синяя', sw(c.blueAxis)) + brush('green', 'Зелёная', sw(c.greenAxis)) + brush('both', 'Обе', half) +
      brush('height', 'Высота', tri(c.heightTriangle, false)) + brush('floor', 'Пол', tri(c.heightTriangle, true)) +
      '<span class="sep"></span>' +
      tb('Сверху', this.view === 'plan' ? 'on' : '', 'view-plan') + tb('Вид спереди', this.view === 'front' ? 'on' : this.doc.walls.length ? '' : 'dim', 'view-front') +
      tb('Вектор', this.tool === 'vector' ? 'on' : '', 'tool', 'data-tool="vector"') +
      (this.tool === 'vector'
        ? tb('Авто', this.vecAxis === null ? 'on' : '', 'vaxis', 'data-axis=""') +
          tb(`${sw(c.blueAxis)}Синий`, this.vecAxis === 'b' ? 'on' : '', 'vaxis', 'data-axis="b"') +
          tb(`${sw(c.greenAxis)}Зелёный`, this.vecAxis === 'g' ? 'on' : '', 'vaxis', 'data-axis="g"')
        : '') +
      '<span class="sep"></span>' + tb('Выгрузить DXF', '', 'dxf');
  }

  // ---------- правое меню ----------

  private selMarker(): Marker | null {
    return this.selected ? this.doc.markers.find(m => m.id === this.selected) ?? null : null;
  }

  private fmt(v: number): string {
    const r = Math.round(v * 10) / 10 + 0; // +0 убирает «−0»
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }

  private focusLabel(): string {
    const f = this.focus;
    if (!f) return '';
    if (f.kind === 'header') return `Вся вертикаль · ${AXIS_NAME[f.axis]}`;
    if (f.kind === 'vgroup') return '↗ Длина вектора · вся колонка';
    if (f.kind === 'vlen') {
      const v = this.doc.model.vectors.get(f.vector);
      const mk = v && this.doc.markerOfPoint(v.to);
      return mk && mk.pointIds.length > 1 ? `↗ Длина вектора · ${this.doc.pointLabel(mk, v!.to)}` : '↗ Длина вектора';
    }
    if (f.kind === 'slot') return `Панель высот · слот ${f.index + 1}`;
    if (f.kind === 'wallh') return 'Высота стены';
    const m = this.doc.markerOfPoint(f.cell.point);
    return `${m ? this.doc.pointLabel(m, f.cell.point) : 'Точка'} · ${AXIS_NAME[f.cell.axis]}`;
  }

  private renderMenu(): void {
    const d = this.doc;
    const m = this.selMarker();
    const empty = d.cells().filter(c => d.isEmpty(c)).length;
    const hinfo = d.model.heightsInfo();
    const l2 = this.view === 'front' ? `Горизонт лазера: ${this.fmt(hinfo.dRef)} над полом${hinfo.refPoint ? '' : ' (запас, замеров пола нет)'}` : !d.laser ? 'Лазера нет — поставьте его' : this.selVec ? 'Вектор' : m ? (m.pointIds.length > 1 ? `Вертикаль · ${m.pointIds.length} точки` : 'Точка') : 'Ничего не выбрано';
    const l3 = d.cells().length === 0 ? 'Запросов пока нет' : empty ? `Пустых запросов: ${empty}` : 'Все запросы заполнены';
    const ks = this.selKeys();
    const selLine = ks.size > 1 ? `Выделено объектов: ${ks.size}` : this.selLaser ? 'Лазер' : this.wallPicked && this.selWall ? 'Отрезок стены' : null;
    const line2 = this.view === 'plan' && d.laser && selLine ? selLine : l2;
    const first = this.notice ? `<div class="notice">${this.esc(this.notice)}</div>` : `<div>${TOOL_HINT[this.tool]}</div>`;
    // при выделенном векторе подсказки убраны: его меню должно помещаться целиком (сообщение «почему не вышло» остаётся)
    let html = this.selVec ? (this.notice ? `<div id="info">${first}</div>` : '') : `<div id="info">${first}<div class="m">${line2}</div><div class="m">${l3}</div></div>`;
    if (this.tool === 'wall' && this.wallDraft.length) html += '<button class="finish" data-act="finish">Закончить — Стена</button>';
    if (this.view === 'front') {
      const wf = this.focus?.kind === 'wallh';
      html += `<div class="prow hdr"><span class="lbl">Высота стены</span><div class="pcell h ${wf ? 'focus' : ''}"><button class="pv" data-act="wallh">${this.fmt(d.wallHeight)}</button></div></div>`;
    }

    if (m) {
      html += '<div id="props"><div class="axh"><span></span><span>синяя</span><span>зелёная</span><span>высота</span></div>';
      if (m.lineId) {
        const line = d.model.lines.get(m.lineId)!;
        html += '<div class="prow hdr"><span class="lbl">Вся вертикаль</span>';
        for (const a of AXES) {
          const foc = this.focus?.kind === 'header' && this.focus.marker === m.id && this.focus.axis === a;
          const v = line.axis === a && line.value !== null ? this.fmt(line.value) : '—';
          html += `<div class="pcell ${a} ${foc ? 'focus' : ''}"><button class="pv ${v === '—' ? 'ghost' : ''}" data-act="focus-h" data-m="${m.id}" data-axis="${a}">${v}</button></div>`;
        }
        html += '</div>';
      }
      const solved = d.model.solve();
      const cells = d.cells();
      for (const pid of [...m.pointIds].reverse()) {
        const p = d.model.points.get(pid)!;
        html += `<div class="prow"><span class="lbl">${d.pointLabel(m, pid)}</span>`;
        for (const a of AXES) {
          const auth = d.model.authored(pid, a);
          const foc = this.focus?.kind === 'cell' && this.focus.cell.point === pid && this.focus.cell.axis === a;
          const wv = cells.find(c => c.point === pid && c.axis === a)?.vector;
          const res = solved.get(pid)![a];
          const val = auth !== null ? this.fmt(auth) : wv ? '—' : this.fmt(res.value);
          // происхождение числа; пометка с вектором — кнопка, выделяющая этот вектор
          const src = res.source?.kind === 'vector' ? d.model.vectors.get(res.source.vector) : undefined;
          const via = wv ? d.model.vectors.get(wv) : src;
          const tag = wv ? 'ждёт вектор' : src ? (auth === null ? 'ждёт источник' : src.axis === a ? 'по вектору' : 'поперёк,<br>прямой')
            : res.source ? 'своё' : auth === null ? 'поле' : 'своё';
          // пока вектор ждёт длину, ячейка ведёт в его меню: в точке длину не вводят
          const act = wv ? `data-act="selvec" data-g="${groupOf(via!)}"` : `data-act="focus" data-p="${pid}" data-axis="${a}"`;
          html += `<div class="pwrap"><div class="pcell ${a} ${foc ? 'focus' : ''}">` +
            `<button class="rq ${a} ${p.axes[a].request ? 'on' : ''}" data-act="req" data-p="${pid}" data-axis="${a}" title="запрос"><i></i></button>` +
            `<button class="pv ${auth === null ? 'ghost' : ''}" ${act}>${val}</button></div>` +
            (via ? `<button class="tag link" data-act="selvec" data-g="${groupOf(via)}">${tag} ›</button>` : `<span class="tag">${tag}</span>`) + '</div>';
        }
        html += '</div>';
      }
      html += '</div>';
    }
    if (this.selVec) html += this.vectorMenu(this.selVec);

    if (this.focus?.kind === 'cell' && this.focus.cell.axis === 'h' && !this.focus.cell.vector) {
      const fp = d.model.points.get(this.focus.cell.point);
      if (fp?.floor) html += '<div class="note">Замер пола: число от горизонта вниз до пола</div>';
      else {
        const chip = (mode: HMode, label: string) => `<button class="chip ${this.hmode === mode ? 'on' : ''}" data-act="hmode" data-mode="${mode}">${label}</button>`;
        html += `<div class="chips">${chip('horizon', 'от горизонта')}${chip('ref', 'от пола')}${chip('under', 'от пола под точкой')}</div>`;
      }
    }
    const disp = this.input === '' ? '' : this.input;
    html += `<div id="calc"><div id="hist">${this.history.slice(0, 3).map(h => `<div>${h}</div>`).join('')}</div>` +
      `<div id="disp"><small>${this.focusLabel() || 'выберите ячейку'}</small>${disp || '&nbsp;'}</div>` +
      '<div id="keys">' +
      ['clear:C:op', 'back:⌫:op', '÷:÷:op', '×:×:op',
        '7:7', '8:8', '9:9', '−:−:op',
        '4:4', '5:5', '6:6', '+:+:op',
        '1:1', '2:2', '3:3', 'enter:⏎:enter',
        '0:0:zero', '.:.'].map(k => {
        const [key, label, cls] = k.split(':');
        return `<button class="${cls ?? ''}" data-act="key" data-key="${key}">${label}</button>`;
      }).join('') + '</div></div>';
    html += `<div id="bottom"><button data-act="undo" ${this.undo.length ? '' : 'disabled'} title="⌘Z">Отменить</button>` +
      `<button data-act="redo" ${this.redo.length ? '' : 'disabled'} title="⌘⇧Z">Вернуть</button>` +
      `<button data-act="deselect" ${this.hasSel() || this.input || this.vecFrom || this.wallDraft.length ? '' : 'disabled'} title="Esc">Снять</button>` +
      `<button data-act="delete" ${this.hasSel() ? '' : 'disabled'} title="Delete">Удалить</button></div>`;
    this.menu.innerHTML = html;
  }

  /** Меню вектора: цвет, галочки, длины (только здесь) и «Убрать». */
  private vectorMenu(gid: string): string {
    const d = this.doc;
    const vs = d.groupVectors(gid);
    const first = vs[0];
    if (!first) return '';
    const axis = first.axis as 'b' | 'g';
    const color = (a: 'b' | 'g', label: string) => `<button class="chip ${axis === a ? 'on ' + a : ''}" data-act="vcolor" data-g="${gid}" data-axis="${a}">${label}</button>`;
    const check = (on: boolean, act: string, label: string) =>
      `<button class="check ${on ? 'on' : ''}" data-act="${act}" data-g="${gid}"><i>${on ? '✓' : ''}</i>${label}</button>`;
    const row = (label: string, value: number | null | undefined, foc: boolean, attrs: string) =>
      `<div class="vrow"><span class="lbl">${label}</span><div class="pcell ${axis} ${foc ? 'focus' : ''}"><button class="pv ${value == null ? 'ghost' : ''}" ${attrs}>${value == null ? '—' : this.fmt(value)}</button></div></div>`;
    const setter = d.groupSetter(gid);
    let html = `<div id="props" class="vec"><div class="chips">${color('b', 'Синий')}${color('g', 'Зелёный')}</div>`;
    html += '<div class="checks">';
    if (setter !== null) html += check(setter, 'vsetter', 'задающий');
    html += check(vs.every(v => v.direct), 'vdirect', 'прямой (параллельно лучу)') + '</div>';
    html += `<div class="vhead">↗ Длина вектора<button class="mini" data-act="delvec" data-g="${gid}">Убрать вектор</button></div>`;
    if (vs.length > 1) {
      const common = vs.every(v => v.length !== null && v.length === first.length) ? first.length : null;
      html += row('вся колонка', common, this.focus?.kind === 'vgroup' && this.focus.group === gid, `data-act="focus-g" data-g="${gid}"`);
    }
    for (const v of [...vs].reverse()) {
      const mk = d.markerOfPoint(v.to)!;
      html += row(vs.length > 1 ? d.pointLabel(mk, v.to) : 'длина', v.length, this.focus?.kind === 'vlen' && this.focus.vector === v.id, `data-act="focus-v" data-v="${v.id}"`);
    }
    return html + '</div>';
  }

  private selectVector(gid: string): void {
    this.resetExtra();
    this.selVec = gid;
    this.selected = null;
    this.input = '';
    this.applyFocus(this.doc.vectorFocus(gid));
  }

  /** Курсор из ядра: длина вектора открывает меню вектора, ячейка точки — меню точки. */
  private applyFocus(f: VFocus): void {
    if (!f) { this.focus = null; return; }
    if (f.kind === 'cell') {
      this.focus = f;
      this.selVec = null;
      this.selected = this.doc.markerOfPoint(f.cell.point)?.id ?? null;
      return;
    }
    this.focus = f;
    this.selected = null;
    this.selVec = f.kind === 'vgroup' ? f.group : groupOf(this.doc.model.vectors.get(f.vector)!);
  }

  private bindMenu(): void {
    const onTap = (e: Event) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      this.act(el.dataset.act!, el.dataset);
    };
    this.menu.addEventListener('click', onTap);
    this.top.addEventListener('click', onTap);
    this.hpanel.addEventListener('click', onTap);
    this.modalEl.addEventListener('click', e => {
      if (e.target === this.modalEl) { this.act('modal-close', {}); return; }
      onTap(e);
    });
  }

  private act(a: string, ds: DOMStringMap): void {
    switch (a) {
      case 'tool': this.setTool(ds.tool as Tool); break;
      case 'brush': this.brush = ds.brush as BrushX; this.setTool('point'); break;
      // кнопки видов — ещё и кадрирование: повторное нажатие вписывает всё в экран
      // кнопки видов всегда вписывают всё в экран: потерять сцену нельзя
      case 'view-plan': this.view = 'plan'; this.fitPlan(); break;
      case 'view-front':
        if (!this.doc.walls.length) { this.say('Вид спереди: сначала нарисуйте стены'); break; }
        this.selVec = null;
        if (!this.frontSeg()) this.selWall = this.defaultFrontWall();
        this.enterFront();
        break;
      case 'deselect': this.escape(); break;
      case 'selvec': this.selectVector(ds.g!); this.refresh(); break;
      case 'vcolor': this.mutate(() => this.doc.setGroupAxis(ds.g!, ds.axis as 'b' | 'g')); break;
      case 'vsetter': this.mutate(() => this.doc.setGroupSetter(ds.g!, !this.doc.groupSetter(ds.g!))); break;
      case 'vdirect': { const on = this.doc.groupVectors(ds.g!).every(v => v.direct); this.mutate(() => this.doc.setGroupDirect(ds.g!, !on)); break; }
      case 'focus-v': this.focus = { kind: 'vlen', vector: ds.v! }; this.input = ''; this.refresh(); break;
      case 'presets': this.presetsOpen = !this.presetsOpen; this.renderHeightPanel(); break;
      case 'preset': {
        const pr = defaults.heightPresets[Number(ds.i)];
        if (pr) this.mutate(() => { for (let i = 0; i < SLOT_COUNT; i++) this.doc.setSlot(i, pr.values[i] ?? null); });
        this.presetsOpen = false;
        break;
      }
      case 'slot': this.focus = { kind: 'slot', index: Number(ds.i) }; this.input = ''; this.refresh(); break;
      case 'wallh': this.focus = { kind: 'wallh' }; this.input = ''; this.refresh(); break;
      case 'hmode': this.hmode = ds.mode as HMode; this.refresh(); break;
      case 'modal': void this.openModal(); break;
      case 'ipad-view': setIpadView(!ipadView()); void this.openModal(); break;
      case 'modal-close': this.modal = false; this.modalEl.hidden = true; this.refresh(); break;
      case 'obj-open': void this.openZone(ds.o!, this.lib.object(ds.o!).zones[0]!.id); break;
      case 'zone-open': void this.openZone(this.objectId, ds.z!); break;
      case 'obj-new': { const n = prompt('Название объекта', ''); if (n?.trim()) void this.newObject(n.trim()); break; }
      case 'obj-rename': { const o = this.lib.object(ds.o!); const n = prompt('Название объекта', o.name); if (n?.trim()) void this.lib.renameObject(o.id, n.trim()).then(() => this.openModal()).then(() => this.renderTop()); break; }
      case 'zone-new': { const n = prompt('Название зоны', ''); if (n?.trim()) void this.newZone(n.trim()); break; }
      case 'zone-rename': { const z = this.lib.object(this.objectId).zones.find(x => x.id === ds.z)!; const n = prompt('Название зоны', z.name); if (n?.trim()) void this.lib.renameZone(this.objectId, z.id, n.trim()).then(() => this.openModal()).then(() => this.renderTop()); break; }
      case 'backup': void this.downloadBackup(); break;
      case 'restore-file': this.pickBackup(); break;
      case 'snap-restore': void this.restoreSnapshot(Number(ds.seq)); break;
      case 'finish': this.finishWall(); break;
      case 'undo': this.doUndo(); break;
      case 'redo': this.doRedo(); break;
      case 'delete': this.deleteSelection(); break;
      case 'key': this.press(ds.key!); break;
      case 'focus': this.focus = { kind: 'cell', cell: { point: ds.p!, axis: ds.axis as Axis } }; this.input = ''; this.refresh(); break;
      case 'focus-g': this.focus = { kind: 'vgroup', group: ds.g! }; this.input = ''; this.refresh(); break;
      case 'vaxis': this.vecAxis = ds.axis === '' ? null : (ds.axis as Axis as 'b' | 'g'); this.refresh(); break;
      case 'dxf': this.downloadDxf(); break;
      case 'delvec': this.mutate(() => this.doc.removeGroup(ds.g!)); break;
      case 'focus-h': this.focus = { kind: 'header', marker: ds.m!, axis: ds.axis as Axis }; this.input = ''; this.refresh(); break;
      case 'req': {
        const p = ds.p!, ax = ds.axis as Axis;
        const cur = this.doc.model.points.get(p)!.axes[ax].request;
        this.mutate(() => this.doc.model.setRequest(p, ax, !cur));
        break;
      }
    }
  }

  private setTool(t: Tool): void {
    if (this.tool === 'wall' && t !== 'wall') this.finishWall();
    if (this.view === 'front' && (t === 'wall' || t === 'laser' || t === 'vector')) this.view = 'plan';
    this.vecFrom = null;
    this.notice = '';
    this.tool = t;
    this.refresh();
  }

  // ---------- калькулятор ----------

  private bindKeys(): void {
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
  }

  /** Esc (и кнопка «Снять»): закончить стену, бросить начатый вектор, стереть ввод, иначе снять выделение. */
  private escape(): void {
    if (this.tool === 'wall' && this.wallDraft.length) { this.finishWall(); return; }
    if (this.vecFrom) { this.vecFrom = null; this.hover = null; this.refresh(); return; }
    if (this.input !== '') { this.input = ''; this.renderMenu(); return; }
    this.clearSel();
    this.notice = '';
    this.refresh();
  }

  press(key: string): void {
    if (key === 'enter') { this.commitInput(); return; }
    this.input = calcPress(this.input, key);
    this.renderMenu();
  }

  /** Enter: записать число в ячейку и перейти к следующему пустому запросу. Пустой ввод только переходит. */
  private commitInput(): void {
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
  }

  private advance(from: Focus): void {
    const d = this.doc;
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
  }

  private selectMarker(id: string | null): void {
    this.resetExtra();
    this.selected = id;
    this.selVec = null;
    this.input = '';
    const m = this.selMarker();
    const c = m ? this.doc.cells().find(x => !x.vector && m.pointIds.includes(x.point) && this.doc.isEmpty(x)) : null;
    this.focus = c ? { kind: 'cell', cell: c } : null;
  }


  // ---------- выделение ----------

  /** Всё выделенное одним списком ключей: «m:ID», «v:GROUP», «w:WALL:SEG», «laser». */
  private selKeys(): Set<string> {
    const k = new Set(this.extra);
    if (this.selected) k.add(`m:${this.selected}`);
    if (this.selVec) k.add(`v:${this.selVec}`);
    if (this.wallPicked && this.selWall) k.add(`w:${this.selWall.wall}:${this.selWall.seg}`);
    if (this.selLaser) k.add('laser');
    return k;
  }

  private hasSel(): boolean { return this.selKeys().size > 0; }

  /** Дополнительное выделение сбрасывается, когда выбирают один объект. */
  private resetExtra(): void {
    this.extra.clear();
    this.wallPicked = false;
    this.selLaser = false;
  }

  /** Снять всё выделение. Стена для вида спереди (selWall) запоминается дальше. */
  private clearSel(): void {
    this.resetExtra();
    this.selected = null;
    this.selVec = null;
    this.focus = null;
    this.input = '';
  }

  /** Убрать из выделения то, чего больше нет (после отмены, удаления). */
  private pruneSelection(): void {
    const d = this.doc;
    for (const k of [...this.extra]) {
      const [t, a, b] = k.split(':');
      const ok = t === 'm' ? d.markers.some(m => m.id === a)
        : t === 'v' ? d.groupVectors(a!).length > 0
          : t === 'w' ? !!d.walls.find(w => w.id === a)?.pts[Number(b) + 1]
            : t === 'laser' && !!d.laser;
      if (!ok) this.extra.delete(k);
    }
    const sw = this.selWall;
    if (sw && !d.walls.find(w => w.id === sw.wall)?.pts[sw.seg + 1]) { this.selWall = null; this.wallPicked = false; }
    if (this.selLaser && !d.laser) this.selLaser = false;
  }

  /** Shift: добавить к выделению или убрать из него. */
  private toggleSel(key: string): void {
    if (!this.selKeys().has(key)) { this.extra.add(key); return; }
    this.extra.delete(key);
    if (key === `m:${this.selected}`) { this.selected = null; this.focus = null; }
    if (key === `v:${this.selVec}`) { this.selVec = null; this.focus = null; }
    if (key === 'laser') this.selLaser = false;
    if (this.selWall && key === `w:${this.selWall.wall}:${this.selWall.seg}`) this.wallPicked = false;
  }

  /** Выделен ровно один значок или вектор — он становится основным: его меню и калькулятор. */
  private promoteSingle(): void {
    const ks = [...this.selKeys()];
    if (ks.length !== 1) return;
    const [t, a] = ks[0]!.split(':');
    if (t === 'm' && this.selected !== a) this.selectMarker(a!);
    else if (t === 'v' && this.selVec !== a) this.selectVector(a!);
  }

  /** Удалить всё выделенное одним шагом отмены. Удаление ничего не тянет за собой (решение 002). */
  private deleteSelection(): void {
    const keys = [...this.selKeys()];
    if (!keys.length) { this.say('Нечего удалять: сначала выделите объект'); return; }
    const d = this.doc;
    this.mutate(() => {
      const segs = new Map<string, number[]>();
      for (const k of keys) {
        const [t, a, b] = k.split(':');
        if (t === 'v' && d.groupVectors(a!).length) d.removeGroup(a!);
        else if (t === 'm' && d.markers.some(m => m.id === a)) d.removeMarker(a!);
        else if (t === 'w') segs.set(a!, [...(segs.get(a!) ?? []), Number(b)]);
        else if (t === 'laser') d.removeLaser();
      }
      for (const [w, ss] of segs) d.removeWallSegments(w, ss);
      this.clearSel();
      if (segs.size) this.selWall = null;
    });
  }

  /** Рамка на виде сверху. Слева направо — только целиком внутри, справа налево — всё, чего коснулась (v3 §6). */
  private applyBox(bx: { x0: number; y0: number; x1: number; y1: number }, additive: boolean): void {
    const r = boxRect(bx);
    const touch = bx.x1 < bx.x0;
    const seg = (a: P2, b: P2) => (touch ? segTouchesRect(a, b, r) : inRect(a, r) && inRect(b, r));
    if (!additive) this.clearSel();
    for (const m of this.doc.markers) if (inRect(this.toScreen(m), r)) this.extra.add(`m:${m.id}`);
    for (const a of this.arrows()) if (seg({ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 })) this.extra.add(`v:${a.group}`);
    for (const w of this.doc.walls) for (let i = 0; i + 1 < w.pts.length; i++) {
      if (seg(this.toScreen(w.pts[i]!), this.toScreen(w.pts[i + 1]!))) this.extra.add(`w:${w.id}:${i}`);
    }
    if (this.doc.laser && inRect(this.toScreen(this.doc.laser), r)) this.extra.add('laser');
    this.promoteSingle();
  }

  /** Сообщение в первой строке меню: почему действие ничего не сделало. Гаснет при следующем изменении. */
  private say(text: string): void {
    this.notice = text;
    this.refresh();
  }

  private panBy(dx: number, dy: number): void {
    if (this.view === 'front') { this.fox += dx; this.foy += dy; } else { this.ox += dx; this.oy += dy; }
    this.render();
  }

  private drawBox(): void {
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
  }

  // ---------- объекты, зоны, бэкап ----------

  private esc(t: string): string {
    return t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  }

  private async openModal(): Promise<void> {
    this.snaps = await this.lib.zoneStore(this.zoneId).history();
    this.modal = true;
    this.modalEl.hidden = false;
    const L = this.lib, cur = L.object(this.objectId);
    const row = (label: string, on: boolean, act: string, attrs: string, extra = '') =>
      `<div class="mrow"><button class="mbtn ${on ? 'on' : ''}" data-act="${act}" ${attrs}>${this.esc(label)}</button>${extra}</div>`;
    const when = (t: number | null) => (t === null ? 'повреждён' : new Date(t).toLocaleString('ru-RU'));
    this.modalEl.innerHTML = `<div class="sheet"><h3>Объекты</h3>` +
      L.index.objects.map(o => row(`${o.name} · зон: ${o.zones.length}`, o.id === this.objectId, 'obj-open', `data-o="${o.id}"`,
        `<button class="mini" data-act="obj-rename" data-o="${o.id}">Переименовать</button>`)).join('') +
      `<div class="mrow"><button class="mbtn" data-act="obj-new">Новый объект</button><button class="mbtn" data-act="restore-file">Загрузить из файла</button></div>` +
      `<h3>Зоны: ${this.esc(cur.name)}</h3>` +
      cur.zones.map(z => row(z.name, z.id === this.zoneId, 'zone-open', `data-z="${z.id}"`,
        `<button class="mini" data-act="zone-rename" data-z="${z.id}">Переименовать</button>`)).join('') +
      `<div class="mrow"><button class="mbtn" data-act="zone-new">Новая зона</button><button class="mbtn" data-act="backup">Выгрузить объект в файл</button></div>` +
      `<h3>Снимки этой зоны</h3>` +
      (this.snaps.length ? this.snaps.map((s, i) => `<div class="mrow"><span class="snap ${s.valid ? '' : 'bad'}">${i === 0 ? 'сейчас · ' : ''}${when(s.savedAt)}</span>` +
        (s.valid && i > 0 ? `<button class="mini" data-act="snap-restore" data-seq="${s.seq}">Вернуть</button>` : '') + '</div>').join('') : '<div class="snap">Пока нет</div>') +
      (phone() ? `<h3>Настройки</h3><div class="mrow"><button class="mbtn ${ipadView() ? 'on' : ''}" data-act="ipad-view">Вид iPad на телефоне: ${ipadView() ? 'включён' : 'выключен'}</button></div>` : '') +
      `<div class="mrow"><button class="mbtn" data-act="modal-close">Закрыть</button></div></div>`;
  }

  private async flush(): Promise<void> { await this.pending; }

  private async openZone(objectId: string, zoneId: string): Promise<void> {
    await this.flush();
    await this.lib.setActive(objectId, zoneId);
    let doc: Doc | null = null;
    try { const j = await this.lib.loadZone(zoneId); doc = j ? Doc.fromJSON(j, docOpts) : null; } catch { doc = null; }
    this.objectId = objectId; this.zoneId = zoneId;
    this.doc = doc ?? new Doc(docOpts);
    this.undo = []; this.redo = []; this.selected = null; this.selVec = null; this.focus = null; this.input = ''; this.history = []; this.wallDraft = []; this.vecFrom = null;
    this.refresh();
    await this.openModal();
  }

  private async newObject(name: string): Promise<void> {
    await this.flush();
    const o = await this.lib.createObject(name);
    await this.openZone(o.id, o.zones[0]!.id);
  }

  private async newZone(name: string): Promise<void> {
    await this.flush();
    const z = await this.lib.createZone(this.objectId, name);
    await this.openZone(this.objectId, z.id);
  }

  private async restoreSnapshot(seq: number): Promise<void> {
    const snap = await this.lib.zoneStore(this.zoneId).snapshot(seq);
    if (!snap) return;
    this.pushUndo();
    this.doc = Doc.fromJSON(snap.data, docOpts);
    this.selected = null; this.selVec = null; this.focus = null;
    this.afterChange();
    await this.flush();
    await this.openModal();
  }

  private download(name: string, text: string, type: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  private async downloadBackup(): Promise<void> {
    await this.flush();
    const text = await this.lib.exportObject(this.objectId);
    const o = this.lib.object(this.objectId);
    this.download(`${o.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}-${new Date().toISOString().slice(0, 10)}.laser-survey.json`, text, 'application/json');
    this.history.unshift(`Бэкап выгружен: ${o.name}`);
    this.renderMenu();
  }

  private pickBackup(): void {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        await this.flush();
        const o = await this.lib.importObject(await f.text());
        await this.openZone(o.id, o.zones[0]!.id);
        this.history.unshift(`Бэкап загружен: ${o.name}`);
        this.renderMenu();
      } catch (e) {
        alert((e as Error).message);
      }
    };
    inp.click();
  }

  private downloadDxf(): void {
    const out = exportDxf(this.doc);
    const name = `laser-survey-${new Date().toISOString().slice(0, 10)}.dxf`;
    const url = URL.createObjectURL(new Blob([out.text], { type: 'application/dxf' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this.history.unshift(`DXF: точек ${out.pointsOut.length}, пропущено ${out.skipped.length}`);
    this.renderMenu();
  }

  /** Вектор от значка к стене или к другому значку. Ось — по направлению, если не выбрана вручную. */
  private dropVector(srcId: string, p: P2): void {
    const d = this.doc;
    const src = d.markers.find(m => m.id === srcId);
    this.vecFrom = null;
    if (!src) { this.refresh(); return; }
    if (!d.laser) { this.say('Вектору нужен лазер: поставьте его'); return; }
    const world = this.toWorld(p.x, p.y);
    const tm = this.markerAt(p.x, p.y);
    let target: { marker: string } | { at: P2 } | null = null;
    let to: P2 | null = null;
    if (tm && tm.id !== src.id) { target = { marker: tm.id }; to = tm; }
    else {
      const hit = nearestOnWalls(d.walls, world, defaults.wallSnapPx / this.scale);
      if (hit) { target = { at: hit.point }; to = hit.point; }
    }
    if (!target || !to) { this.say('Вектор ведут к стене или к точке: отпустите на линии стены'); return; }
    const auto = vectorAxis(d.laser, src, to, defaults.vectorDirectionThresholdDeg);
    const axis = this.vecAxis ?? auto.axis;
    const sign: 1 | -1 = axis === auto.axis ? auto.sign : vectorAxis(d.laser, src, to, axis === 'g' ? 90 : 0).sign;
    this.mutate(() => {
      const res = d.addVectorFrom(src.id, target!, axis, sign);
      this.selectVector(groupOf(res.vectors[0]!));
    });
  }

  // ---------- стена ----------

  private finishWall(): void {
    const pts: P2[] = [];
    for (const p of this.wallDraft) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1]!.x, p.y - pts[pts.length - 1]!.y) > 1) pts.push(p);
    this.wallDraft = [];
    if (pts.length >= 2) this.mutate(() => { this.doc.addWall(pts); this.doc.syncSketch(); });
    else this.refresh();
  }

  private wallPoint(world: P2): P2 {
    const v = nearestVertex(this.doc.walls, world, defaults.vertexSnapPx / this.scale);
    if (v) return v;
    const prev = this.wallDraft[this.wallDraft.length - 1];
    return prev ? snapOrtho(prev, world, defaults.orthoSnapDeg) : world;
  }

  // ---------- холст: события ----------

  private bindCanvas(): void {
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
  }

  private zoomAt(x: number, y: number, k: number): void {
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
  }

  private markerAt(x: number, y: number): Marker | null {
    const pad = defaults.hitPaddingPx;
    const r = defaults.pointRadiusPx;
    for (const m of [...this.doc.markers].reverse()) {
      const s = this.toScreen(m);
      const n = m.pointIds.length;
      const halfH = n > 1 ? (r * 2 + 3) + r : r;
      if (Math.abs(x - s.x) <= r + pad && Math.abs(y - s.y) <= halfH + pad) return m;
    }
    return null;
  }

  private laserHit(x: number, y: number): boolean {
    const l = this.doc.laser;
    if (!l) return false;
    const s = this.toScreen(l);
    return Math.hypot(x - s.x, y - s.y) <= 20;
  }

  private down(e: PointerEvent): void {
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
      const v = nearestVertex(this.doc.walls, world, defaults.vertexSnapPx / this.scale) ?? world;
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
  }

  private move(e: PointerEvent): void {
    if (this.view === 'front') { this.fmove(e); return; }
    const p = this.pos(e);
    const had = this.ptrs.has(e.pointerId);
    if (had) this.ptrs.set(e.pointerId, p);
    const world = this.toWorld(p.x, p.y);
    const d = this.drag;
    if (!d) {
      if (this.tool === 'wall' && this.wallDraft.length) { this.hover = this.wallPoint(world); this.render(); }
      else if (this.tool === 'vector' && this.vecFrom) { this.hover = world; this.render(); }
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
      const hit = nearestOnWalls(this.doc.walls, world, defaults.wallSnapPx / this.scale);
      if (!d.moved) this.pushUndo();
      d.moved = true;
      if (hit) { this.doc.moveMarker(d.id, hit.point); this.render(); this.renderMenu(); }
    } else if (d.kind === 'laser' && this.doc.laser) {
      if (!d.moved) this.pushUndo();
      d.moved = true;
      const v = nearestVertex(this.doc.walls, world, defaults.vertexSnapPx / this.scale) ?? world;
      this.doc.setLaser({ ...this.doc.laser, x: v.x, y: v.y });
      this.render();
    } else if (d.kind === 'rotate' && this.doc.laser) {
      d.moved = true;
      const l = this.doc.laser;
      const th = Math.atan2(world.y - l.y, world.x - l.x);
      this.doc.setLaser({ ...l, theta: snapAngle(th, this.doc.walls, defaults.laserSnapDeg) });
      this.render();
    }
  }

  private up(e: PointerEvent): void {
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
  }

  /** Касание без перетаскивания: действие инструмента; второе касание рядом — двойное. */
  private tap(p: P2, onMarker: boolean, shift = false): void {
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
        // касание по стоящей точке выделяет её (это сделал down), двойное — делает вертикаль
        if (dbl && mk.pointIds.length === 1) this.mutate(() => { this.doc.makeVertical(mk.id); this.selectMarker(mk.id); });
        return;
      }
      if (!this.doc.walls.length) { this.say('Точку ставят на стену: сначала нарисуйте стены (инструмент «Стена»)'); return; }
      if (!this.doc.laser) { this.say('Сначала поставьте лазер: от него считаются числа точек'); return; }
      const hit = nearestOnWalls(this.doc.walls, world, defaults.wallSnapPx / this.scale);
      if (!hit) { this.say('Точка ставится на стену: коснитесь ближе к линии стены'); return; }
      this.mutate(() => {
        const m = this.brush === 'floor' ? this.doc.addFloorMarker(hit.point) : this.doc.addPointMarker(hit.point, this.brush);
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
  }

  // ---------- рисование ----------

  render(): void {
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const c = this.colors;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = this.canvas.width / dpr, H = this.canvas.height / dpr;
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (this.view === 'front') { this.renderFront(W, H); this.drawBox(); return; }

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
    if (this.tool === 'vector' && this.vecFrom && this.hover) {
      const src = this.doc.markers.find(m => m.id === this.vecFrom);
      if (src) {
        const a = this.toScreen(src), b = this.toScreen(this.hover);
        ctx.strokeStyle = c.vectorArrow; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // значки точек
    for (const m of this.doc.markers) this.drawMarker(m, keys.has(`m:${m.id}`));
    this.drawBox();
  }

  /** Где на экране лежат стрелки: по одной на вектор или колонку. Вдоль стены и друг рядом с другом — со сдвигом. */
  private arrows(): { group: string; x1: number; y1: number; x2: number; y2: number }[] {
    const out: { group: string; x1: number; y1: number; x2: number; y2: number }[] = [];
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
  }

  private alongWall(a: P2, b: P2): boolean {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return [a, mid, b].every(p => nearestOnWalls(this.doc.walls, p, defaults.wallMatchMm) !== null);
  }

  private vectorAt(p: P2): string | null {
    let best: string | null = null;
    let bd = defaults.vectorHitPx;
    for (const a of this.arrows()) {
      const dx = a.x2 - a.x1, dy = a.y2 - a.y1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x1) * dx + (p.y - a.y1) * dy) / (dx * dx + dy * dy || 1)));
      const dist = Math.hypot(p.x - a.x1 - dx * t, p.y - a.y1 - dy * t);
      if (dist <= bd) { bd = dist; best = a.group; }
    }
    return best;
  }

  private drawVectors(): void {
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
  }

  private path(pts: P2[]): void {
    if (pts.length < 2) return;
    const ctx = this.ctx;
    ctx.beginPath();
    pts.forEach((p, i) => { const s = this.toScreen(p); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
    ctx.stroke();
  }

  private drawLaser(l: { x: number; y: number; theta: number }): void {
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
  }

  private drawMarker(m: Marker, selected: boolean): void {
    const ctx = this.ctx, c = this.colors;
    const s = this.toScreen(m);
    const r = defaults.pointRadiusPx;
    const step = r * 2 + 3;
    const n = m.pointIds.length;
    const ys = m.pointIds.map((_, i) => s.y + (n === 1 ? 0 : (1 - i) * step));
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
  }

  /** Выше горизонта лазера (по числу автора, иначе по эскизу) — пирамидкой; на горизонте и ниже — остриём вниз. */
  private heightUp(pid: string, solved?: Map<string, { h: { value: number } }>): boolean {
    const dRef = this.doc.model.heightsInfo().dRef;
    const v = solved?.get(pid)?.h.value ?? this.doc.model.authored(pid, 'h') ?? this.doc.model.points.get(pid)?.sketch[2] ?? 0;
    return v > dRef;
  }

  /** Значок точки: кружок оси (половинками для сине-зелёной), треугольник высоты; пустой — белый, заполненный — залит. */
  private drawBadge(x: number, y: number, pid: string, up: boolean): void {
    const ctx = this.ctx, c = this.colors;
    const p = this.doc.model.points.get(pid);
    if (!p) return;
    const r = defaults.pointRadiusPx;
    const reqs = AXES.filter(a => p.axes[a].request);
    const col = (a: Axis) => (a === 'b' ? c.blueAxis : a === 'g' ? c.greenAxis : c.heightTriangle);
    const filled = (a: Axis) => this.doc.model.authored(pid, a) !== null;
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
    const nums = reqs.map(a => this.doc.model.authored(pid, a)).filter((v): v is number => v !== null);
    if (nums.length) {
      ctx.fillStyle = c.textMuted;
      ctx.font = '11px -apple-system, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(nums.map(v => this.fmt(v)).join(' · '), x + r + 8, y);
    }
  }

  /** Вписать всю сцену (стены, значки, лазер) в свободную часть экрана. Пустая сцена — исходный масштаб. */
  private fitPlan(): void {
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
  }

  /** Свободная часть холста: между панелью высот слева, верхними кнопками и правым меню, с полями. */
  private freeArea(): { x: number; y: number; w: number; h: number } {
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
  }

  /** Стена для вида спереди, если ничего не выбрано: самый длинный отрезок вдоль фронта лазера (зелёной оси), иначе самый длинный. */
  private defaultFrontWall(): { wall: string; seg: number } | null {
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
  }

  // ---------- вид спереди ----------

  private frontSeg(): { a: P2; b: P2; len: number } | null {
    const sel = this.selWall;
    if (!sel) return null;
    const w = this.doc.walls.find(x => x.id === sel.wall);
    const a = w?.pts[sel.seg], b = w?.pts[sel.seg + 1];
    if (!a || !b) return null;
    return { a, b, len: Math.hypot(b.x - a.x, b.y - a.y) };
  }

  private enterFront(): void {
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
  }

  private fScreen(u: number, h: number): P2 { return { x: this.fox + u * this.fs, y: this.foy - h * this.fs }; }
  private fModel(x: number, y: number): { u: number; h: number } { return { u: (x - this.fox) / this.fs, h: (this.foy - y) / this.fs }; }

  private planAt(g: { a: P2; b: P2; len: number }, u: number): P2 {
    const t = u / g.len;
    return { x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t };
  }

  /** Значки, стоящие на выбранной стене, и их место вдоль неё. */
  private frontMarkers(): { m: Marker; u: number }[] {
    const g = this.frontSeg();
    if (!g) return [];
    const out: { m: Marker; u: number }[] = [];
    const dx = (g.b.x - g.a.x) / g.len, dy = (g.b.y - g.a.y) / g.len;
    for (const m of this.doc.markers) {
      const rx = m.x - g.a.x, ry = m.y - g.a.y;
      const u = rx * dx + ry * dy, off = Math.abs(-rx * dy + ry * dx);
      if (off <= defaults.wallMatchMm && u >= -defaults.wallMatchMm && u <= g.len + defaults.wallMatchMm) out.push({ m, u: Math.max(0, Math.min(g.len, u)) });
    }
    return out;
  }

  /** Прилипание высоты к направляющим панели (на них встаёт общая горизонталь) и к горизонту лазера. */
  private snapHeight(h: number): { h: number; line: number | null } {
    const tol = defaults.heightSnapPx / this.fs;
    let best: { h: number; line: number | null } | null = null;
    let bd = tol;
    for (const v of this.doc.slots) if (v !== null && Math.abs(v - h) <= bd) { bd = Math.abs(v - h); best = { h: v, line: v }; }
    const hor = this.doc.model.heightsInfo().dRef;
    if (Math.abs(hor - h) <= bd) best = { h: hor, line: null };
    return best ?? { h: Math.round(h), line: null };
  }

  private frontHit(x: number, y: number, solved: ReturnType<Doc['model']['solve']>): { m: Marker; pid: string } | null {
    const pad = defaults.frontHitPaddingPx, r = defaults.pointRadiusPx; // в виде спереди точки стоят плотно: зона нажатия уже
    for (const { m, u } of this.frontMarkers()) for (const pid of m.pointIds) {
      const hh = solved.get(pid)?.h.value ?? 0;
      const sp = this.fScreen(u, hh);
      if (Math.abs(x - sp.x) <= r + pad && Math.abs(y - sp.y) <= r + pad) return { m, pid };
    }
    return null;
  }

  private focusPoint(m: Marker, pid: string): void {
    this.resetExtra();
    this.selVec = null;
    this.selected = m.id;
    this.input = '';
    const p = this.doc.model.points.get(pid)!;
    const cells = this.doc.cells().filter(c => c.point === pid);
    const c = cells.find(x => this.doc.isEmpty(x)) ?? cells[0];
    this.focus = c ? { kind: 'cell', cell: c } : null;
    void p;
  }

  private fdown(e: PointerEvent): void {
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
  }

  private fmove(e: PointerEvent): void {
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
  }

  private fup(e: PointerEvent): void {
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
  }

  /** Рамка на виде спереди: значки этой стены, чьи точки внутри (слева направо — все, справа налево — хоть одна). */
  private applyFrontBox(bx: { x0: number; y0: number; x1: number; y1: number }, additive: boolean): void {
    const r = boxRect(bx);
    const touch = bx.x1 < bx.x0;
    const solved = this.doc.model.solve();
    if (!additive) this.clearSel();
    for (const { m, u } of this.frontMarkers()) {
      const ins = m.pointIds.map(pid => inRect(this.fScreen(u, solved.get(pid)?.h.value ?? 0), r));
      if (touch ? ins.some(Boolean) : ins.every(Boolean)) this.extra.add(`m:${m.id}`);
    }
    this.promoteSingle();
  }

  /** Касание в виде спереди: по вертикали — точка на ней, по пустому месту стены — новая вертикаль с одной точкой. */
  private ftap(p: P2): void {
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
  }

  private renderFront(W: number, H: number): void {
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
  }

  private renderHeightPanel(): void {
    const el = this.hpanel;
    // панель высот видна всегда, в обоих видах (v3 §4): ничто не появляется и не пропадает само
    el.hidden = false;
    const slot = (i: number) => {
      const v = this.doc.slots[i];
      const foc = this.focus?.kind === 'slot' && this.focus.index === i;
      return `<button class="slot ${foc ? 'focus' : ''} ${v === null ? 'empty' : ''}" data-act="slot" data-i="${i}">${v === null ? '—' : this.fmt(v!)}</button>`;
    };
    el.innerHTML = '<div class="hp-title">Высоты</div>' +
      Array.from({ length: SLOT_COUNT }, (_, i) => slot(i)).join('') +
      `<button class="mini" data-act="presets">Пресеты ▾</button>` +
      (this.presetsOpen ? '<div class="presets">' + defaults.heightPresets.map((pr, i) =>
        `<button data-act="preset" data-i="${i}"><b>${this.esc(pr.name)}</b><span>${pr.values.join(' · ')}</span></button>`).join('') + '</div>' : '');
  }
}
