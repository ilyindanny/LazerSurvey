import theme from '../config/theme.json';
import defaults from '../config/defaults.json';
import { Doc, BRUSH_REQUESTS } from '../core/doc.ts';
import type { Brush, Cell, Marker } from '../core/doc.ts';
import { calcEval, calcPress } from '../core/calc.ts';
import { defaultTheta, nearestOnWalls, nearestVertex, snapAngle, snapOrtho, vectorAxis } from '../core/plan.ts';
import { exportDxf } from '../core/dxf.ts';
import { Library } from '../core/library.ts';
import { IdbKv, requestPersistent } from './idb.ts';
import type { P2 } from '../core/plan.ts';
import { AXES } from '../core/types.ts';
import type { Axis } from '../core/types.ts';

type Tool = 'select' | 'wall' | 'laser' | 'point' | 'vector';
type Focus = { kind: 'cell'; cell: Cell } | { kind: 'header'; marker: string; axis: Axis } | { kind: 'vgroup'; group: string; marker: string } | null;
type Colors = typeof theme.light;

const OLD_STORE_KEY = 'laser-survey-doc-v1'; // прежнее хранение в localStorage: переносим один раз
const AXIS_NAME: Record<Axis, string> = { b: 'синяя', g: 'зелёная', h: 'высота' };
const TOOL_HINT: Record<Tool, string> = {
  select: 'Выбор: нажмите на значок, тяните сцену',
  wall: 'Стена: касания ставят углы, двойное касание — конец',
  laser: 'Лазер: нажмите и тяните, поворот прилипает к стенам',
  point: 'Точка: касание по стене ставит, двойное — вертикаль',
  vector: 'Вектор: коснитесь источника, затем стены или точки',
};

const docOpts = { verticalHeights: defaults.verticalHeightsMm, singleHeight: defaults.singleHeightMm };

export class App {
  doc: Doc;
  lib: Library;
  objectId: string;
  zoneId: string;
  modal = false;
  snaps: { seq: number; savedAt: number | null; valid: boolean }[] = [];
  private pending: Promise<unknown> = Promise.resolve();
  tool: Tool = 'select';
  brush: Brush = 'blue';
  selected: string | null = null;
  focus: Focus = null;
  input = '';
  history: string[] = [];
  wallDraft: P2[] = [];
  vecFrom: string | null = null;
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
  private colors: Colors = theme.light;
  private dark = matchMedia('(prefers-color-scheme: dark)');
  private ptrs = new Map<number, { x: number; y: number }>();
  private drag: null | { kind: 'pan' | 'marker' | 'laser' | 'rotate' | 'pinch' | 'vec'; moved: boolean; sx: number; sy: number; id?: string; pinch?: { d: number; scale: number; cx: number; cy: number } } = null;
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
    root.innerHTML = '<canvas id="plan"></canvas><div id="top"></div><div id="menu"></div><div id="modal" hidden></div>';
    this.canvas = root.querySelector('#plan') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.top = root.querySelector('#top') as HTMLElement;
    this.menu = root.querySelector('#menu') as HTMLElement;
    this.modalEl = root.querySelector('#modal') as HTMLElement;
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
    const brush = (b: Brush, label: string, s: string) =>
      tb(`${s}${label}`, this.tool === 'point' && this.brush === b ? 'on' : '', 'brush', `data-brush="${b}"`);
    const o = this.lib.index.objects.find(x => x.id === this.objectId);
    const z = o?.zones.find(x => x.id === this.zoneId);
    this.top.innerHTML =
      tb(`${this.esc(o?.name ?? '')} · ${this.esc(z?.name ?? '')}`, '', 'modal') + '<span class="sep"></span>' +
      tb('Выбор', this.tool === 'select' ? 'on' : '', 'tool', 'data-tool="select"') +
      tb('Стена', this.tool === 'wall' ? 'on' : '', 'tool', 'data-tool="wall"') +
      tb('Лазер', this.tool === 'laser' ? 'on' : '', 'tool', 'data-tool="laser"') +
      '<span class="sep"></span>' +
      brush('blue', 'Синяя', sw(c.blueAxis)) + brush('green', 'Зелёная', sw(c.greenAxis)) + brush('both', 'Обе', half) +
      '<span class="sep"></span>' +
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
    if (f.kind === 'vgroup') return 'Длина вектора · вся колонка';
    if (f.cell.vector) {
      const mk = this.doc.markerOfPoint(f.cell.point);
      return `${mk ? this.doc.pointLabel(mk, f.cell.point) : 'Точка'} · длина вектора`;
    }
    const m = this.doc.markerOfPoint(f.cell.point);
    return `${m ? this.doc.pointLabel(m, f.cell.point) : 'Точка'} · ${AXIS_NAME[f.cell.axis]}`;
  }

  private renderMenu(): void {
    const d = this.doc;
    const m = this.selMarker();
    const empty = d.cells().filter(c => d.isEmpty(c)).length;
    const l2 = !d.laser ? 'Лазера нет — поставьте его' : m ? (m.pointIds.length > 1 ? `Вертикаль · ${m.pointIds.length} точки` : 'Точка') : 'Ничего не выбрано';
    const l3 = d.cells().length === 0 ? 'Запросов пока нет' : empty ? `Пустых запросов: ${empty}` : 'Все запросы заполнены';
    let html = `<div id="info"><div>${TOOL_HINT[this.tool]}</div><div class="m">${l2}</div><div class="m">${l3}</div></div>`;
    if (this.tool === 'wall' && this.wallDraft.length) html += '<button class="finish" data-act="finish">Закончить — Стена</button>';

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
      const incoming = d.incoming(m);
      const groups = new Map<string, typeof incoming>();
      for (const v of incoming) { const k = v.group ?? v.id; groups.set(k, [...(groups.get(k) ?? []), v]); }
      for (const [gid, vs] of groups) {
        if (vs.length < 2) continue;
        const common = vs.every(v => v.length !== null && v.length === vs[0]!.length) ? this.fmt(vs[0]!.length!) : '—';
        html += '<div class="prow hdr"><span class="lbl">Длина вектора</span>';
        for (const a of AXES) {
          if (a !== vs[0]!.axis) { html += '<div></div>'; continue; }
          const foc = this.focus?.kind === 'vgroup' && this.focus.group === gid;
          html += `<div class="pcell ${a} ${foc ? 'focus' : ''}"><button class="pv ${common === '—' ? 'ghost' : ''}" data-act="focus-g" data-g="${gid}" data-m="${m.id}">${common}</button></div>`;
        }
        html += '</div>';
      }
      for (const pid of [...m.pointIds].reverse()) {
        const p = d.model.points.get(pid)!;
        html += `<div class="prow"><span class="lbl">${d.pointLabel(m, pid)}</span>`;
        for (const a of AXES) {
          const auth = d.model.authored(pid, a);
          const foc = this.focus?.kind === 'cell' && this.focus.cell.point === pid && this.focus.cell.axis === a;
          const wv = cells.find(c => c.point === pid && c.axis === a)?.vector;
          const val = auth !== null ? this.fmt(auth) : wv ? '—' : this.fmt(solved.get(pid)![a].value);
          html += `<div class="pcell ${a} ${foc ? 'focus' : ''}">` +
            `<button class="rq ${a} ${p.axes[a].request ? 'on' : ''}" data-act="req" data-p="${pid}" data-axis="${a}" title="запрос"><i></i></button>` +
            `<button class="pv ${auth === null ? 'ghost' : ''}" data-act="focus" data-p="${pid}" data-axis="${a}" ${wv ? `data-v="${wv}"` : ''}>${val}</button></div>`;
        }
        html += '</div>';
      }
      if (incoming.length) html += `<button class="mini" data-act="delvec" data-m="${m.id}">Убрать вектор</button>`;
      html += '</div>';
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
    html += `<div id="bottom"><button data-act="undo" ${this.undo.length ? '' : 'disabled'}>Отменить</button>` +
      `<button data-act="redo" ${this.redo.length ? '' : 'disabled'}>Вернуть</button>` +
      `<button data-act="delete" ${m ? '' : 'disabled'}>Удалить</button></div>`;
    this.menu.innerHTML = html;
  }

  private bindMenu(): void {
    const onTap = (e: Event) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      this.act(el.dataset.act!, el.dataset);
    };
    this.menu.addEventListener('click', onTap);
    this.top.addEventListener('click', onTap);
    this.modalEl.addEventListener('click', e => {
      if (e.target === this.modalEl) { this.act('modal-close', {}); return; }
      onTap(e);
    });
  }

  private act(a: string, ds: DOMStringMap): void {
    switch (a) {
      case 'tool': this.setTool(ds.tool as Tool); break;
      case 'brush': this.brush = ds.brush as Brush; this.setTool('point'); break;
      case 'modal': void this.openModal(); break;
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
      case 'delete': if (this.selected) { const id = this.selected; this.mutate(() => this.doc.removeMarker(id)); } break;
      case 'key': this.press(ds.key!); break;
      case 'focus': this.focus = { kind: 'cell', cell: { point: ds.p!, axis: ds.axis as Axis, ...(ds.v ? { vector: ds.v } : {}) } }; this.input = ''; this.refresh(); break;
      case 'focus-g': this.focus = { kind: 'vgroup', group: ds.g!, marker: ds.m! }; this.input = ''; this.refresh(); break;
      case 'vaxis': this.vecAxis = ds.axis === '' ? null : (ds.axis as Axis as 'b' | 'g'); this.refresh(); break;
      case 'dxf': this.downloadDxf(); break;
      case 'delvec': {
        const m = this.doc.markers.find(x => x.id === ds.m);
        if (m) this.mutate(() => { for (const v of this.doc.incoming(m)) this.doc.model.removeVector(v.id); });
        break;
      }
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
    this.vecFrom = null;
    this.tool = t;
    this.refresh();
  }

  // ---------- калькулятор ----------

  private bindKeys(): void {
    window.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      let k: string | null = null;
      if (/^[0-9]$/.test(e.key)) k = e.key;
      else if (e.key === '.' || e.key === ',') k = '.';
      else if (e.key === '+') k = '+';
      else if (e.key === '-') k = '−';
      else if (e.key === '*') k = '×';
      else if (e.key === '/') k = '÷';
      else if (e.key === 'Backspace') k = 'back';
      else if (e.key === 'Enter') k = 'enter';
      else if (e.key === 'Escape') { if (this.tool === 'wall') this.finishWall(); else { this.input = ''; this.refresh(); } e.preventDefault(); return; }
      if (k) { e.preventDefault(); this.press(k); }
    });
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
        else this.doc.setCell(f.cell, val);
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
    let next: Cell | null = null;
    if (!from) next = d.nextEmpty(null);
    else if (from.kind === 'cell') next = d.nextEmpty(from.cell);
    else if (from.kind === 'vgroup') {
      const m = d.marker(from.marker);
      const own = d.cells().filter(c => m.pointIds.includes(c.point));
      next = d.nextEmpty(own[own.length - 1] ?? null);
    } else {
      const m = d.marker(from.marker);
      next = d.cells().find(c => m.pointIds.includes(c.point) && d.isEmpty(c)) ?? d.nextEmpty({ point: m.pointIds[m.pointIds.length - 1]!, axis: 'h' });
    }
    this.focus = next ? { kind: 'cell', cell: next } : null;
    if (next) { const mk = d.markerOfPoint(next.point); if (mk) this.selected = mk.id; }
  }

  private selectMarker(id: string | null): void {
    this.selected = id;
    this.input = '';
    const m = this.selMarker();
    const c = m ? this.doc.cells().find(x => m.pointIds.includes(x.point) && this.doc.isEmpty(x)) : null;
    this.focus = c ? { kind: 'cell', cell: c } : null;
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
    this.undo = []; this.redo = []; this.selected = null; this.focus = null; this.input = ''; this.history = []; this.wallDraft = []; this.vecFrom = null;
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
    this.selected = null; this.focus = null;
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
    if (!src || !d.laser) { this.refresh(); return; }
    const world = this.toWorld(p.x, p.y);
    const tm = this.markerAt(p.x, p.y);
    let target: { marker: string } | { at: P2 } | null = null;
    let to: P2 | null = null;
    if (tm && tm.id !== src.id) { target = { marker: tm.id }; to = tm; }
    else {
      const hit = nearestOnWalls(d.walls, world, defaults.wallSnapPx / this.scale);
      if (hit) { target = { at: hit.point }; to = hit.point; }
    }
    if (!target || !to) { this.refresh(); return; }
    const auto = vectorAxis(d.laser, src, to, defaults.vectorDirectionThresholdDeg);
    const axis = this.vecAxis ?? auto.axis;
    const sign: 1 | -1 = axis === auto.axis ? auto.sign : vectorAxis(d.laser, src, to, axis === 'g' ? 90 : 0).sign;
    this.mutate(() => {
      const res = d.addVectorFrom(src.id, target!, axis, sign);
      this.selectMarker(res.target.id);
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
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const p = this.pos(e as unknown as PointerEvent);
      this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
  }

  private zoomAt(x: number, y: number, k: number): void {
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
    const p = this.pos(e);
    this.ptrs.set(e.pointerId, p);
    if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()] as [P2, P2];
      this.drag = { kind: 'pinch', moved: true, sx: 0, sy: 0, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), scale: this.scale, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 } };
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
      if (this.selected !== mk.id) { this.selectMarker(mk.id); this.refresh(); }
      this.drag = { kind: 'marker', id: mk.id, ...base };
      return;
    }
    if (this.tool === 'select' && this.laserHit(p.x, p.y)) { this.drag = { kind: 'laser', ...base }; return; }
    this.drag = { kind: 'pan', ...base };
  }

  private move(e: PointerEvent): void {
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
      const w = this.toWorld(d.pinch.cx, d.pinch.cy);
      this.scale = Math.max(0.02, Math.min(2, d.pinch.scale * k));
      this.ox = cx - w.x * this.scale;
      this.oy = cy - w.y * this.scale;
      this.render();
      return;
    }
    if (!had) return;
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < 6) return;
    if (d.kind === 'vec') {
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
    if (d.kind === 'pan' && !d.moved) this.tap(p, false);
  }

  /** Касание без перетаскивания: действие инструмента; второе касание рядом — двойное. */
  private tap(p: P2, onMarker: boolean): void {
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
        if (dbl && mk.pointIds.length === 1) this.mutate(() => { this.doc.makeVertical(mk.id); this.selectMarker(mk.id); });
        return;
      }
      if (!this.doc.laser) { this.refresh(); return; }
      const hit = nearestOnWalls(this.doc.walls, world, defaults.wallSnapPx / this.scale);
      if (!hit) return;
      this.mutate(() => {
        const m = this.doc.addPointMarker(hit.point, this.brush);
        this.selectMarker(m.id);
      });
      return;
    }
    if (this.tool === 'vector') {
      if (this.vecFrom) this.dropVector(this.vecFrom, p);
      return;
    }
    if (this.tool === 'select') {
      if (!onMarker) { this.selectMarker(null); this.refresh(); }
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
    for (const m of this.doc.markers) this.drawMarker(m, m.id === this.selected);
  }

  private drawVectors(): void {
    const ctx = this.ctx, c = this.colors;
    const drawn = new Set<string>();
    for (const v of this.doc.model.vectors.values()) {
      const sm = this.doc.markerOfPoint(v.from), tm = this.doc.markerOfPoint(v.to);
      if (!sm || !tm) continue;
      const k = `${sm.id}>${tm.id}`;
      if (drawn.has(k)) continue;
      drawn.add(k);
      const a = this.toScreen(sm), b = this.toScreen(tm);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 40) continue;
      const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
      const pad = defaults.pointRadiusPx + 10;
      const x1 = a.x + ux * pad, y1 = a.y + uy * pad, x2 = b.x - ux * pad, y2 = b.y - uy * pad;
      ctx.strokeStyle = c.vectorArrow; ctx.fillStyle = c.vectorArrow; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - ux * 10 - uy * 5, y2 - uy * 10 + ux * 5);
      ctx.lineTo(x2 - ux * 10 + uy * 5, y2 - uy * 10 - ux * 5);
      ctx.closePath(); ctx.fill();
      const lens = [...this.doc.model.vectors.values()].filter(x => this.doc.markerOfPoint(x.from) === sm && this.doc.markerOfPoint(x.to) === tm && x.length !== null).map(x => x.length!);
      if (lens.length) {
        ctx.fillStyle = c.vectorArrow;
        ctx.font = '12px -apple-system, system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(lens.every(x => x === lens[0]) ? this.fmt(lens[0]!) : `${this.fmt(Math.min(...lens))}…${this.fmt(Math.max(...lens))}`, (x1 + x2) / 2, (y1 + y2) / 2 - 4);
        ctx.textAlign = 'start';
      }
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
    m.pointIds.forEach((pid, i) => {
      const p = this.doc.model.points.get(pid);
      if (!p) return;
      const reqs = AXES.filter(a => p.axes[a].request);
      const y = ys[i]!;
      const col = (a: Axis) => (a === 'b' ? c.blueAxis : a === 'g' ? c.greenAxis : c.heightTriangle);
      const filled = (a: Axis) => this.doc.model.authored(pid, a) !== null;
      ctx.lineWidth = 2.5;
      if (reqs.length === 0) {
        ctx.strokeStyle = c.textMuted; ctx.fillStyle = c.pointEmpty;
        ctx.beginPath(); ctx.arc(s.x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (reqs.length === 1) {
        const a = reqs[0]!;
        ctx.strokeStyle = col(a); ctx.fillStyle = filled(a) ? col(a) : c.pointEmpty;
        ctx.beginPath(); ctx.arc(s.x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else {
        // сине-зелёная: левая половина — синяя ось, правая — зелёная; заливка по половинам
        const halves: [Axis, number, number][] = [[reqs[0]!, Math.PI / 2, Math.PI * 1.5], [reqs[1]!, -Math.PI / 2, Math.PI / 2]];
        for (const [a, from, to] of halves) {
          ctx.fillStyle = filled(a) ? col(a) : c.pointEmpty;
          ctx.strokeStyle = col(a);
          ctx.beginPath(); ctx.arc(s.x, y, r, from, to); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
      // число автора рядом со значком
      const nums = reqs.map(a => this.doc.model.authored(pid, a)).filter((v): v is number => v !== null);
      if (nums.length) {
        ctx.fillStyle = c.textMuted;
        ctx.font = '11px -apple-system, system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(nums.map(v => this.fmt(v)).join(' · '), s.x + r + 8, y);
      }
    });
  }
}
