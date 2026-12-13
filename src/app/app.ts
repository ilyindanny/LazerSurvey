// Приложение: зона с чертежом, виды, инструменты, правое меню, ввод мышью, касанием и клавишами.
// Чертёж — сцена движка (одна правда). Каждая правка — один шаг отмены; после правки зона сохраняется.
import appCfg from '../config/app.json' with { type: 'json' };
import sceneCfg from '../config/scene.json' with { type: 'json' };
import theme from '../config/theme.json' with { type: 'json' };
import { exportDxf3d } from '../engine/dxf3d.ts';
import { deleteLine, deleteNode } from '../engine/edit.ts';
import type { Scene } from '../engine/scene.ts';
import { dot, sub, type V3 } from '../engine/vec.ts';
import { fromView, toView, viewFrame, type ViewFrame } from '../engine/view.ts';
import { IdbKv } from '../shell/idb.ts';
import { Library } from '../shell/library.ts';
import { basis, fit, zoomAt, type Basis, type Cam, type ViewKind } from './camera.ts';
import { History, newScene, zoneFromText, zoneToText } from './doc.ts';
import { draw, type Colors } from './render.ts';
import { pick, snapPoint, type Pt, type Seg, type Snap } from './snap.ts';

type Tool = 'line' | null;
const VIEW_NAME: Record<ViewKind, string> = { top: 'Сверху', front: 'Спереди', line: 'По линии', '3d': '3D' };
const deg = (d: number) => (d * Math.PI) / 180;
const mm = (v: number) => String(Math.round(v));

export class App {
  root: HTMLElement; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D;
  top: HTMLElement; menu: HTMLElement;
  lib: Library; zoneId: string;
  sc: Scene; hist = new History();
  cams: Record<ViewKind, Cam>; view: ViewKind = 'top';
  tool: Tool = null;
  /** Начатая цепочка линий: последний узел (или точка, где он встанет) и первый узел. */
  chain: { node: string | null; q: V3; first: string | null; count: number } | null = null;
  sel = new Set<string>();
  snap: Snap | null = null;
  notice = '';
  colors: Colors;
  w = 0; h = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private ptrs = new Map<number, { x: number; y: number }>();
  private gesture: { kind: 'pan' | 'orbit' | 'node' | 'press' | 'pinch'; x: number; y: number; id?: string; d0?: number; moved: boolean; before?: string; mid?: { x: number; y: number } } | null = null;

  constructor(root: HTMLElement, lib: Library, zoneId: string, sc: Scene) {
    this.root = root; this.lib = lib; this.zoneId = zoneId; this.sc = sc;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    this.colors = (dark ? theme.dark : theme.light) as Colors;
    const st = document.documentElement.style;
    for (const [k, v] of Object.entries(this.colors)) st.setProperty(`--${k}`, v);
    st.setProperty('--menuW', `${appCfg.rightMenuWidthPx}px`);
    root.innerHTML = '<canvas id="plan"></canvas><div id="top"></div><div id="menu"></div>';
    this.canvas = root.querySelector('canvas')!; this.ctx = this.canvas.getContext('2d')!;
    this.top = root.querySelector('#top')!; this.menu = root.querySelector('#menu')!;
    const cam = (kind: ViewKind): Cam => ({ kind, s: 0.12, cx: 0, cy: 0, yaw: deg(appCfg.view3dYawDeg), pitch: deg(appCfg.view3dPitchDeg) });
    this.cams = { top: cam('top'), front: cam('front'), line: cam('line'), '3d': cam('3d') };
    this.bind();
    this.resize();
    for (const k of Object.keys(this.cams) as ViewKind[]) this.frameView(k);
    this.render();
  }

  static async start(root: HTMLElement): Promise<App> {
    const lib = new Library(new IdbKv()); await lib.init();
    if (!lib.index.active) await lib.createObject('Объект 1');
    const zoneId = lib.index.active!.zone;
    const sc = zoneFromText(await lib.loadZone(zoneId)) ?? newScene();
    return new App(root, lib, zoneId, sc);
  }

  // ---------- чертёж, отмена, хранение ----------

  /** Правка чертежа одним шагом отмены. fn возвращает false — ничего не поменялось. */
  change(fn: () => boolean | void): void {
    const before = zoneToText(this.sc);
    if (fn() === false) return;
    if (zoneToText(this.sc) === before) return;
    this.hist.push(before); this.save(); this.render();
  }
  undo(): void { const t = this.hist.undo(zoneToText(this.sc)); if (t) this.restore(t); }
  redo(): void { const t = this.hist.redo(zoneToText(this.sc)); if (t) this.restore(t); }
  private restore(t: string): void {
    this.sc = zoneFromText(t)!; this.chain = null;
    for (const k of [...this.sel]) if (!this.sc.nodes.has(k.slice(2)) && !this.sc.lines.has(k.slice(2))) this.sel.delete(k);
    this.save(); this.render();
  }
  save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.lib.saveZone(this.zoneId, zoneToText(this.sc)); }, 250);
  }

  // ---------- вид ----------

  get cam(): Cam { return this.cams[this.view]; }
  frame(): ViewFrame { return viewFrame(this.sc); }
  B(): Basis { return basis(this.cam, this.sc, this.frame()); }
  /** Место под чертёж: экран без правого меню. */
  area(): { x: number; y: number; w: number; h: number } {
    const narrow = this.w <= 760; const mw = narrow ? 0 : appCfg.rightMenuWidthPx + 20;
    return { x: 0, y: 60, w: this.w - mw, h: narrow ? this.h * 0.38 - 60 : this.h - 70 };
  }
  frameView(k: ViewKind): void {
    const cam = this.cams[k]; const f = this.frame(); const B = basis(cam, this.sc, f);
    const qs = [...this.sc.nodes.values()].filter(n => n.id !== this.sc.zero?.node || this.sc.lines.size === 0).map(n => toView(f, n.p));
    qs.push([0, 0, 0]); const a = this.area(); fit(cam, B, qs, a.x, a.y, a.w, a.h);
  }
  setView(k: ViewKind): void {
    if (k === 'line') {
      const l = [...this.sel].find(s => s.startsWith('l:'));
      if (!l && !(this.view === 'line' && this.cams.line.line && this.sc.lines.has(this.cams.line.line))) { this.note('Выберите линию — вид встанет вдоль неё'); return; }
      if (l) this.cams.line.line = l.slice(2);
    }
    // повторное нажатие на свой вид — кадрировать
    if (this.view === k || k === 'line') this.frameView(k);
    this.view = k; this.snap = null; this.render();
  }

  /** Глубина рабочей плоскости вдоль f: от последнего узла цепочки, иначе — плоскость нуля (у вида по линии — плоскость линии). */
  workDepth(B: Basis): number {
    const f = this.frame();
    if (this.chain) return dot(toView(f, this.chain.node ? this.sc.p(this.chain.node) : fromView(f, this.chain.q)), B.f);
    if (this.view === 'line' && this.cams.line.line && this.sc.lines.has(this.cams.line.line)) return dot(toView(f, this.sc.p(this.sc.lines.get(this.cams.line.line)!.a)), B.f);
    return 0;
  }
  pts(): Pt[] { const f = this.frame(); return [...this.sc.nodes.values()].map(n => ({ id: n.id, q: toView(f, n.p) })); }
  segs(): Seg[] { const f = this.frame(); return [...this.sc.lines.values()].map(l => ({ id: l.id, a: toView(f, this.sc.p(l.a)), b: toView(f, this.sc.p(l.b)) })); }

  snapAt(x: number, y: number, exclude?: string): Snap | null {
    const B = this.B(); const prev = this.chain ? (this.chain.node ? toView(this.frame(), this.sc.p(this.chain.node)) : this.chain.q) : undefined;
    const nodes = this.pts().filter(p => p.id !== exclude);
    return snapPoint(this.cam, B, nodes, x, y, this.workDepth(B), { prev, step: sceneCfg.snapStepMm, nodePx: appCfg.snapNodePx, orthoPx: appCfg.snapOrthoPx, grid: this.view !== '3d' });
  }

  // ---------- инструмент «Линия» ----------

  setTool(t: Tool): void { this.tool = this.tool === t ? null : t; this.chain = null; this.snap = null; this.notice = ''; this.render(); }
  endChain(): void { this.chain = null; this.render(); }

  lineClick(x: number, y: number): void {
    const s = this.snapAt(x, y);
    if (!s) { this.note('В 3D линия ставится только между узлами'); return; }
    const f = this.frame();
    if (!this.chain) { this.chain = { node: s.node ?? null, q: s.q, first: s.node ?? null, count: 0 }; this.render(); return; }
    if (s.node && s.node === this.chain.node) { this.endChain(); return; }
    const ch = this.chain; let b = '';
    this.change(() => {
      const a = ch.node ?? this.sc.node(fromView(f, ch.q));
      b = s.node ?? this.sc.node(fromView(f, s.q));
      if (a === b) return false;
      this.sc.line(a, b);
      if (!ch.first) ch.first = a;
    });
    if (!b) return;
    const closed = b === ch.first && ch.count >= 1;
    this.chain = closed ? null : { node: b, q: s.q, first: ch.first, count: ch.count + 1 };
    this.render();
  }

  // ---------- выделение и удаление ----------

  pickAt(x: number, y: number): { kind: 'node' | 'line'; id: string } | null {
    const p = pick(this.cam, this.B(), this.pts(), this.segs(), x, y, appCfg.pickNodePx, appCfg.pickLinePx);
    return p;
  }

  deleteSelected(): void {
    if (!this.sel.size) return;
    const reasons: string[] = [];
    this.change(() => {
      const touched = new Set<string>();
      for (const k of this.sel) if (k.startsWith('l:')) { const l = this.sc.lines.get(k.slice(2)); if (l) { touched.add(l.a); touched.add(l.b); deleteLine(this.sc, l.id); } }
      for (const k of this.sel) if (k.startsWith('n:') && this.sc.nodes.has(k.slice(2))) { const r = deleteNode(this.sc, k.slice(2)); if (!r.ok && r.reason) reasons.push(r.reason); }
      // узел без линий после удаления линии — ничего не значит, его не остаётся
      for (const id of touched) if (this.sc.nodes.has(id) && this.orphan(id)) deleteNode(this.sc, id);
    });
    this.sel.clear();
    if (reasons.length) this.note(reasons.includes('узел нуля') ? 'Ноль не удаляется — это неподвижный крестик' : `Не удалено: ${reasons.join(', ')}`);
    this.render();
  }
  private orphan(id: string): boolean {
    const sc = this.sc;
    if (sc.zero?.node === id) return false;
    for (const l of sc.lines.values()) if (l.a === id || l.b === id) return false;
    for (const f of sc.faces.values()) if (f.loop.includes(id) || f.inner.includes(id)) return false;
    for (const o of sc.objs.values()) if (o.nodes.includes(id)) return false;
    return !sc.meas.some(m => (m.kind === 'coord' ? m.node === id : m.from === id || m.to === id));
  }

  note(t: string): void { this.notice = t; this.renderMenu(); }

  dxf(): void {
    const { text } = exportDxf3d(this.sc);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/dxf' })); a.download = 'laser-survey.dxf'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- ввод ----------

  private bind(): void {
    const cv = this.canvas;
    addEventListener('resize', () => { this.resize(); this.render(); });
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => this.down(e));
    cv.addEventListener('pointermove', e => this.move(e));
    cv.addEventListener('pointerup', e => this.up(e));
    cv.addEventListener('pointercancel', e => { this.ptrs.delete(e.pointerId); this.gesture = null; });
    cv.addEventListener('pointerleave', () => { if (!this.gesture) { this.snap = null; this.render(); } });
    cv.addEventListener('dblclick', () => { if (this.tool === 'line' && this.chain) this.endChain(); });
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(this.cam, Math.exp(-e.deltaY * 0.01), e.offsetX, e.offsetY);
      else { this.cam.cx -= e.deltaX; this.cam.cy -= e.deltaY; }
      this.render();
    }, { passive: false });
    addEventListener('keydown', e => this.key(e));
    this.top.addEventListener('click', e => this.act((e.target as HTMLElement).closest('button')));
    this.menu.addEventListener('click', e => this.act((e.target as HTMLElement).closest('button')));
  }

  private act(b: HTMLElement | null): void {
    if (!b) return; const a = b.dataset.act;
    if (a === 'tool') this.setTool(b.dataset.tool as Tool);
    else if (a === 'view') this.setView(b.dataset.view as ViewKind);
    else if (a === 'finish') this.setTool(null);
    else if (a === 'delete') this.deleteSelected();
    else if (a === 'undo') this.undo();
    else if (a === 'redo') this.redo();
    else if (a === 'dxf') this.dxf();
  }

  private key(e: KeyboardEvent): void {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return; }
    if (e.key === 'Escape') {
      if (this.chain) this.endChain(); else if (this.sel.size) { this.sel.clear(); this.render(); } else if (this.tool) this.setTool(null);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.deleteSelected(); }
  }

  private down(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId);
    this.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (this.ptrs.size === 2) {                                  // два пальца: двигать и приближать сцену
      const [a, b] = [...this.ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
      this.gesture = { kind: 'pinch', x: 0, y: 0, d0: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true };
      return;
    }
    if (e.button === 1 || e.button === 2) { this.gesture = { kind: 'pan', x: e.offsetX, y: e.offsetY, moved: false }; return; }
    const hit = this.tool ? null : this.pickAt(e.offsetX, e.offsetY);
    if (!this.tool && hit?.kind === 'node' && this.view !== '3d' && hit.id !== this.sc.zero?.node) {
      this.gesture = { kind: 'node', x: e.offsetX, y: e.offsetY, id: hit.id, moved: false, before: zoneToText(this.sc) };
    } else this.gesture = { kind: 'press', x: e.offsetX, y: e.offsetY, moved: false };
  }

  private move(e: PointerEvent): void {
    const x = e.offsetX, y = e.offsetY; const g = this.gesture;
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, { x, y });
    if (g?.kind === 'pinch' && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.cam.cx += mid.x - g.mid!.x; this.cam.cy += mid.y - g.mid!.y; zoomAt(this.cam, d / g.d0!, mid.x, mid.y);
      g.d0 = d; g.mid = mid; this.render(); return;
    }
    if (g && !g.moved && Math.hypot(x - g.x, y - g.y) > 4) g.moved = true;
    if (g?.kind === 'pan') { this.cam.cx += x - g.x; this.cam.cy += y - g.y; g.x = x; g.y = y; this.render(); return; }
    if (g?.kind === 'press' && g.moved && this.view === '3d') { g.kind = 'orbit'; this.snap = null; }   // в 3D тянуть по пустому — повернуть
    if (g?.kind === 'orbit') {
      this.cam.yaw -= (x - g.x) * 0.008; this.cam.pitch = Math.max(-0.2, Math.min(Math.PI / 2, this.cam.pitch + (y - g.y) * 0.008));
      g.x = x; g.y = y; this.render(); return;
    }
    if (g?.kind === 'node' && g.moved) {
      // тащим узел в плоскости вида на его глубине; связи прилипания узла при этом снимаются
      const B = this.B(); const f = this.frame(); const id = g.id!;
      const d = dot(toView(f, this.sc.p(id)), B.f);
      const s = snapPoint(this.cam, B, [], x, y, d, { step: sceneCfg.snapStepMm, nodePx: 0, orthoPx: 0, grid: true })!;
      this.sc.moveNode(id, fromView(f, s.q)); this.snap = s; this.render(); return;
    }
    if (this.tool === 'line' && (!g || g.kind === 'press')) { this.snap = this.snapAt(x, y); this.render(); }
  }

  private up(e: PointerEvent): void {
    const g = this.gesture; this.ptrs.delete(e.pointerId);
    if (g?.kind === 'pinch') { if (this.ptrs.size === 0) this.gesture = null; return; }
    this.gesture = null;
    if (!g) return;
    if (g.kind === 'node') {
      if (g.moved) {                                               // всё движение — один шаг отмены
        if (zoneToText(this.sc) !== g.before) { this.hist.push(g.before!); this.save(); }
        this.snap = null; this.render(); return;
      }
    }
    if (g.kind === 'pan' || g.kind === 'orbit' || g.moved) return;
    if (this.tool === 'line') { this.lineClick(e.offsetX, e.offsetY); return; }
    const hit = this.pickAt(e.offsetX, e.offsetY);
    if (!e.shiftKey) this.sel.clear();
    if (hit) { const k = `${hit.kind === 'node' ? 'n' : 'l'}:${hit.id}`; if (this.sel.has(k)) this.sel.delete(k); else this.sel.add(k); }
    this.notice = ''; this.render();
  }

  // ---------- кадр ----------

  resize(): void {
    const r = this.root.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(): void {
    if (this.view === 'line' && !(this.cams.line.line && this.sc.lines.has(this.cams.line.line))) this.view = 'front';
    const B = this.B(); const f = this.frame();
    const from = this.chain && this.snap ? (this.chain.node ? toView(f, this.sc.p(this.chain.node)) : this.chain.q) : null;
    draw(this.ctx, { sc: this.sc, frame: f, cam: this.cam, B, c: this.colors, w: this.w, h: this.h, sel: this.sel, workD: this.workDepth(B), snap: this.snap, from, prev: from });
    this.renderTop(); this.renderMenu();
  }

  renderTop(): void {
    const tb = (label: string, on: boolean, act: string, extra = '', dim = false) => `<button class="tb${on ? ' on' : ''}${dim ? ' dim' : ''}" data-act="${act}" ${extra}>${label}</button>`;
    const lineSel = [...this.sel].some(s => s.startsWith('l:'));
    this.top.innerHTML =
      tb('Линия', this.tool === 'line', 'tool', 'data-tool="line"') + '<span class="sep"></span>' +
      (['top', 'front', 'line', '3d'] as ViewKind[]).map(k => tb(VIEW_NAME[k], this.view === k, 'view', `data-view="${k}"`, k === 'line' && !lineSel && this.view !== 'line')).join('') +
      '<span class="sep"></span>' + tb('Выгрузить DXF', false, 'dxf');
  }

  renderMenu(): void {
    const f = this.frame();
    const info: string[] = [];
    if (this.notice) info.push(`<div class="notice">${this.notice}</div>`);
    else if (this.tool === 'line') info.push(`<div>${this.view === '3d' ? 'Линия: касание узла, потом другого узла' : this.chain ? 'Касание — следующий узел; по своему узлу или Esc — конец' : 'Касание — первый узел линии'}</div>`);
    else info.push(`<div class="m">${this.view === '3d' ? 'Тянуть по пустому месту — повернуть' : 'Касание — выделить, узел можно тянуть'}</div>`);
    if (this.snap) { const q = this.snap.q; info.push(`<div class="m">вдоль ${mm(q[0])} · вглубь ${mm(-q[1])} · высота ${mm(q[2])}</div>`); }
    info.push(`<div class="m">${VIEW_NAME[this.view]}</div>`);
    const props: string[] = [];
    const nodes = [...this.sel].filter(s => s.startsWith('n:')).map(s => s.slice(2)).filter(id => this.sc.nodes.has(id));
    const lines = [...this.sel].filter(s => s.startsWith('l:')).map(s => s.slice(2)).filter(id => this.sc.lines.has(id));
    if (nodes.length === 1 && !lines.length) {
      const q = toView(f, this.sc.p(nodes[0]!));
      props.push(`<div class="hdr"><span class="lbl">${nodes[0] === this.sc.zero?.node ? 'Ноль' : 'Узел'}</span></div>`, row('вдоль', q[0]), row('вглубь', -q[1]), row('высота', q[2]));
    } else if (lines.length === 1 && !nodes.length) {
      const l = this.sc.lines.get(lines[0]!)!; const a = toView(f, this.sc.p(l.a)), b = toView(f, this.sc.p(l.b)); const d = sub(b, a);
      props.push('<div class="hdr"><span class="lbl">Линия</span></div>', row('длина', Math.hypot(d[0], d[1], d[2])), row('вдоль', d[0]), row('вглубь', -d[1]), row('высота', d[2]));
    } else if (nodes.length || lines.length) props.push(`<div class="m">Выбрано: линий ${lines.length}, узлов ${nodes.length}</div>`);
    this.menu.innerHTML =
      `<div id="info">${info.join('')}</div>` +
      (this.tool ? `<button class="finish" data-act="finish">Закончить — Линия</button>` : '') +
      `<div id="props">${props.join('')}</div>` +
      `<div id="bottom"><button data-act="delete" ${this.sel.size ? '' : 'disabled'}>Удалить</button>` +
      `<button data-act="undo" ${this.hist.canUndo ? '' : 'disabled'}>Отменить</button><button data-act="redo" ${this.hist.canRedo ? '' : 'disabled'}>Вернуть</button></div>`;
  }
}

const row = (label: string, v: number) => `<div class="vrow"><span class="lbl">${label}</span><span class="pv ro">${mm(v)}</span></div>`;
