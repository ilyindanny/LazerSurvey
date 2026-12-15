// Ввод: мышь, касание, колесо, клавиши, кнопки меню. Жесты — поворот 3D, сдвиг, щипок, перетаскивание ручек;
// касание без движения — шаг инструмента или выбор.
import appCfg from '../config/app.json' with { type: 'json' };
import { mergeNodes, detachNode } from '../engine/edit.ts';
import { dot, type V3 } from '../engine/vec.ts';
import { fromView, toView } from '../engine/view.ts';
import type { App } from './app.ts';
import { isPlan, project, wheelPx, wheelZooms, zoomAt } from './camera.ts';
import { zoneToText } from './doc.ts';
import { fillLoop } from './tools/ops.ts';

export class Input {
  constructor(private app: App) {}

  ptrs = new Map<number, { x: number; y: number }>();
  /** Рамка выбора, пока её тянут (экранные точки). */
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  gesture: { kind: 'pan' | 'orbit' | 'node' | 'press' | 'pinch' | 'box' | 'start'; x0?: number; y0?: number; pairs?: string[]; x: number; y: number; id?: string; d0?: number; moved: boolean; before?: string; mid?: { x: number; y: number }; pivot?: V3;
    /** Перетаскивание точки: ручка выбранного или сама точка; откуда; начато ли; на какой узел бросаем. */
    grip?: boolean; from?: V3; started?: boolean; onto?: string } | null = null;

  bind(): void {
    const cv = this.app.canvas;
    addEventListener('resize', () => { this.app.resize(); this.app.render(); });
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => this.down(e));
    cv.addEventListener('pointermove', e => this.move(e));
    cv.addEventListener('pointerup', e => this.up(e));
    cv.addEventListener('pointercancel', e => { this.ptrs.delete(e.pointerId); this.gesture = null; this.box = null; });
    cv.addEventListener('pointerleave', () => { if (!this.gesture) { this.app.snap = null; this.app.render(); } });
    cv.addEventListener('dblclick', () => { if (this.app.tool && this.app.chain) this.app.endChain(); });
    cv.addEventListener('wheel', e => {
      e.preventDefault(); this.app.views.finishAnim();
      if (e.ctrlKey || e.metaKey) zoomAt(this.app.cam, Math.exp(-e.deltaY * 0.01), e.offsetX, e.offsetY);          // щипок трекпада, ⌘/Ctrl + колесо
      else if (wheelZooms(e.deltaMode, navigator.platform)) zoomAt(this.app.cam, Math.exp(-wheelPx(e.deltaY, e.deltaMode) * 0.0018), e.offsetX, e.offsetY);
      else { this.app.cam.cx -= e.deltaX; this.app.cam.cy -= e.deltaY; }                                               // два пальца трекпада Mac
      this.app.render();
    }, { passive: false });
    addEventListener('keydown', e => this.key(e));
    this.app.top.addEventListener('click', e => this.act((e.target as HTMLElement).closest('button')));
    this.app.menu.addEventListener('click', e => this.act((e.target as HTMLElement).closest('button')));
  }

  act(b: HTMLElement | null): void {
    if (!b) return; const a = b.dataset.act;
    if (a === 'tool') this.app.setTool(b.dataset.tool!);
    else if (a === 'view3d') this.app.views.go3d();
    else if (a === 'ortho') this.app.views.ortho();
    else if (a === 'focus') this.app.numbers.focusField(b.dataset.key!);
    else if (a === 'key') this.app.numbers.pressKey(b.dataset.key!);
    else if (a === 'calc') { this.app.numbers.commitPending(); this.app.calc.on = !this.app.calc.on; this.app.render(); }
    else if (a === 'finish') this.app.setTool(null);
    else if (a === 'delete') this.app.deleteSelected();
    else if (a === 'undo') this.app.undo();
    else if (a === 'redo') this.app.redo();
    else if (a === 'dxf') this.app.dxf();
    else if (a === 'fill') {
      const { cells } = this.app.selCells(); if (!cells.length) return;
      const made: string[] = []; this.app.change(() => { for (const c of cells) { const f = fillLoop(this.app.sc, c); if (f) made.push(f); } return made.length > 0; });
      if (made.length) { this.app.sel = new Set(made.map(f => `f:${f}`)); this.app.render(); }
    }
  }

  key(e: KeyboardEvent): void {
    // по физической клавише: работает и в русской раскладке (там e.key — «я» и «н»)
    const mod = e.metaKey || e.ctrlKey, hot = e.code === 'KeyZ' ? 'z' : e.code === 'KeyY' ? 'y' : e.key.toLowerCase();
    if (mod && hot === 'z') { e.preventDefault(); if (e.shiftKey) this.app.redo(); else this.app.undo(); return; }
    if (mod && hot === 'y') { e.preventDefault(); this.app.redo(); return; }
    if (mod || e.altKey) return;
    this.app.views.finishAnim();
    if (e.key === 'Escape') {
      e.preventDefault();                                          // иначе Safari выходит из полноэкранного режима
      // табло: стереть набор, потом выйти; поле: первый Esc отменяет правку, второй выходит из поля (решение 029)
      if (this.app.calc.on) { if (this.app.calc.input) this.app.calc.input = ''; else this.app.calc.on = false; this.app.render(); }
      else if (this.app.edit.key) { if (this.app.edit.dirty) this.app.edit.revert(); else this.app.edit.close(); this.app.render(); }
      // по шагу назад: цепочка, инструмент (нарисованное остаётся выбранным — его можно править), выбор
      else if (this.app.chain) this.app.endChain(); else if (this.app.tool) this.app.setTool(null); else if (this.app.sel.size) { this.app.sel.clear(); this.app.render(); }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {          // в поле — правка поля; вне поля — удалить выделенное
      e.preventDefault();
      if (this.app.calc.on || this.app.edit.key) this.app.numbers.pressKey('back'); else this.app.deleteSelected();
      return;
    }
    if (e.key === 'Tab' || ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && this.app.edit.key)) {
      e.preventDefault(); this.app.numbers.stepField(e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1); return;
    }
    const k = /^[0-9]$/.test(e.key) ? e.key : ({ '.': '.', ',': '.', '+': '+', '-': '−', '*': '×', '/': '÷', Enter: 'enter' } as Record<string, string>)[e.key];
    if (k) { e.preventDefault(); this.app.numbers.pressKey(k); }
  }

  down(e: PointerEvent): void {
    this.app.canvas.setPointerCapture(e.pointerId); this.app.views.finishAnim(); this.app.touch = e.pointerType === 'touch';
    if (this.app.edit.key || this.app.calc.on) { this.app.numbers.commitPending(); this.app.calc.on = false; this.app.panel.renderMenu(); }
    this.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (this.ptrs.size === 2) {                                  // два пальца: двигать и приближать сцену
      this.box = null;
      const [a, b] = [...this.ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
      this.gesture = { kind: 'pinch', x: 0, y: 0, d0: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true };
      return;
    }
    if (e.button === 1 || e.button === 2) { this.gesture = { kind: 'pan', x: e.offsetX, y: e.offsetY, moved: false }; return; }
    // тянется только выбранное (решение 051): ручка — узел выбранного (и с инструментом: что рисуешь — выбрано, 050);
    // нажал на невыбранное и повёл — как по пустому месту: в 3D поворот, в плоском виде рамка выбора
    const pk = this.app.pickAt(e.offsetX, e.offsetY), hit = pk?.kind === 'node' && this.app.parts().nodes.has(pk.id) ? pk : null;
    // начало цепочки до первого отрезка — ещё не точка чертежа, а прицел (кольцо): нажал на него — поправляешь (052)
    const st = this.app.tool ? this.app.chainStart() : null;
    if (st) { const p = project(this.app.cam, this.app.B(), st); if (Math.hypot(p.x - e.offsetX, p.y - e.offsetY) <= this.app.hitPx(appCfg.pickNodePx)) { this.gesture = { kind: 'start', x: e.offsetX, y: e.offsetY, moved: false }; return; } }
    if (hit) {
      // ручка выбранных линий или граней — поедет только выбранное; выбрана сама точка — она и всё, что к ней сходится
      const grip = !this.app.sel.has(`n:${hit.id}`);
      this.gesture = { kind: 'node', x: e.offsetX, y: e.offsetY, id: hit.id, grip, moved: false, before: zoneToText(this.app.z), from: toView(this.app.frame(), this.app.sc.p(hit.id)) };
    } else this.gesture = { kind: 'press', x: e.offsetX, y: e.offsetY, moved: false };
  }

  move(e: PointerEvent): void {
    const x = e.offsetX, y = e.offsetY; const g = this.gesture;
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, { x, y });
    if (g?.kind === 'pinch' && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.app.cam.cx += mid.x - g.mid!.x; this.app.cam.cy += mid.y - g.mid!.y; zoomAt(this.app.cam, d / g.d0!, mid.x, mid.y);
      g.d0 = d; g.mid = mid; this.app.render(); return;
    }
    // сдвинулся — уже не касание: 4 экранных пункта (на телефоне раскладка уменьшена — в её точках это втрое больше)
    if (g && !g.moved && Math.hypot(x - g.x, y - g.y) > (this.app.touch ? 4 / this.app.screenK() : 4)) g.moved = true;
    if (g?.kind === 'pan') { this.app.cam.cx += x - g.x; this.app.cam.cy += y - g.y; g.x = x; g.y = y; this.app.render(); return; }
    if (g?.kind === 'press' && g.moved && !this.app.look) { g.kind = 'orbit'; g.pivot = this.app.views.pivot(); this.app.snap = null; }   // в 3D тянуть — повернуть
    if (g?.kind === 'press' && g.moved && this.app.look && !this.app.tool) { g.kind = 'box'; g.x0 = g.x; g.y0 = g.y; this.app.snap = null; }   // в плоском — рамка
    if (g?.kind === 'box') { this.box = { x0: g.x0!, y0: g.y0!, x1: x, y1: y }; this.app.render(); return; }
    if (g?.kind === 'orbit') {
      // модель идёт за пальцем; середина выбранного (или всего чертежа) стоит на экране на месте
      const c = this.app.cam, P = g.pivot!, B0 = this.app.B(); const sx = c.cx + c.s * dot(P, B0.r), sy = c.cy - c.s * dot(P, B0.u);
      c.yaw += (x - g.x) * 0.008; c.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, c.pitch + (y - g.y) * 0.008));   // от прямо снизу до прямо сверху
      const B1 = this.app.B(); c.cx = sx - c.s * dot(P, B1.r); c.cy = sy + c.s * dot(P, B1.u);
      g.x = x; g.y = y; this.app.render(); return;
    }
    if (g?.kind === 'start' && g.moved && this.app.chain) {         // кольцо начала едет за пальцем с тем же прилипанием
      const s = this.app.snapAt(x, y); if (s) { this.app.chain.q = s.q; this.app.chain.node = s.node ?? null; this.app.chain.first = s.node ?? null; this.app.snap = s; }
      this.app.render(); return;
    }
    if (g?.kind === 'node' && g.moved) {
      if (!g.started) { g.started = true; this.startDrag(g); }
      // плоский вид — в плоскости вида на глубине точки; 3D — по осям от прежнего места, по граням, на его уровне
      const f = this.app.frame(), B = this.app.B();
      const s = this.app.snapAt(x, y, g.id, g.from, dot(g.from!, B.f));
      if (s) {
        this.app.sc.moveNode(g.id!, fromView(f, s.q)); this.app.snap = s; g.onto = s.kind === 'node' ? s.node : undefined;
        for (const p of g.pairs ?? []) { const v = toView(f, this.app.sc.p(p)); this.app.sc.moveNode(p, fromView(f, [s.q[0], s.q[1], v[2]])); }   // угол ровной стены на плане — ребром
      }
      this.app.render(); return;
    }
    const tool = this.app.current();
    if (tool && !this.app.anim && (!g || g.kind === 'press')) { this.app.snap = tool.ready && !tool.ready(this.app) ? null : this.app.snapAt(x, y); if (this.app.snap && this.app.chain) this.app.aim = this.app.snap.q; this.app.render(); }
  }

  up(e: PointerEvent): void {
    const g = this.gesture; this.ptrs.delete(e.pointerId);
    if (g?.kind === 'pinch') { if (this.ptrs.size === 0) this.gesture = null; return; }
    this.gesture = null;
    if (!g) return;
    if (g.kind === 'node') {
      if (g.moved) {                                               // всё движение — один шаг отмены
        if (g.onto && mergeNodes(this.app.sc, g.onto, g.id!)) {        // бросил на точку — соединились
          const ch = this.app.chain, kept = this.app.sc.nodes.has(g.onto) ? g.onto : g.id!;
          if (ch && ch.node === g.id) ch.node = kept;
          if (ch && ch.first === g.id) ch.first = kept;
          for (const k of [...this.app.sel]) if (!this.app.exists(k)) this.app.sel.delete(k);
          if (this.app.sc.nodes.has(g.onto) && g.onto !== this.app.sc.zero?.node && !g.grip) this.app.sel = new Set([`n:${g.onto}`]);
        }
        this.app.tidy();
        if (zoneToText(this.app.z) !== g.before) { this.app.hist.push(g.before!); this.app.save(); }
        this.app.snap = null; this.app.render(); return;
      }
    }
    if (g.kind === 'box') {                                        // рамка: слева направо — что целиком внутри, справа налево — что задела
      const b = this.box; this.box = null;
      if (b) {
        const hits = this.app.boxHits(b.x0, b.y0, b.x1, b.y1);
        if (!e.shiftKey && !e.metaKey) this.app.sel.clear();
        for (const h of hits) this.app.sel.add(`${h.kind[0]}:${h.id}`);
      }
      this.app.notice = ''; this.app.render(); return;
    }
    if (g.kind === 'pan' || g.kind === 'orbit' || (g.kind === 'start' && g.moved)) return;
    // с инструментом палец (и мышь) — курсор: ведёшь — видно, куда встанет точка, отпустил — она там и встала
    const tool = this.app.current(); if (tool) { tool.click(this.app, e.offsetX, e.offsetY); return; }
    if (g.moved) return;
    const hit = this.app.clickPick(e.offsetX, e.offsetY);
    if (!e.shiftKey && !e.metaKey) this.app.sel.clear();                // Shift или ⌘ — добавить к выбору или убрать из него
    if (hit) { const k = `${hit.kind[0]}:${hit.id}`; if (this.app.sel.has(k)) this.app.sel.delete(k); else this.app.sel.add(k); }
    this.app.notice = ''; this.app.render();
  }

  /**
   * Начало перетаскивания точки. Ручка выбранного: едут только выбранные линии и грани, а то невыбранное, что сходилось в
   * этой точке, остаётся на месте (точка расщепляется). Сама точка: она и выбрана, всё, что к ней сходится, тянется за ней.
   */
  startDrag(g: NonNullable<Input['gesture']>): void {
    const id = g.id!;
    g.pairs = isPlan(this.app.look) ? this.app.wallPairs(id) : [];       // угол ровной стены на плане — вертикальное ребро (052)
    if (!g.grip) { this.app.sel = new Set([`n:${id}`]); return; }
    const parts = this.app.parts();
    const lines = [...this.app.sc.lines.values()].filter(l => l.a === id || l.b === id), faces = [...this.app.sc.faces.values()].filter(f => f.loop.includes(id));
    const selLines = lines.filter(l => parts.lines.has(l.id)).map(l => l.id), selFaces = faces.filter(f => this.app.sel.has(`f:${f.id}`)).map(f => f.id);
    // всё, что здесь сходится, выбрано — едет сама точка; но ноль не двигается никогда: от него отделяется выбранное
    if (selLines.length + selFaces.length === lines.length + faces.length && id !== this.app.sc.zero?.node) return;
    const nid = detachNode(this.app.sc, id, selLines, selFaces); if (!nid) return;
    g.pairs = [];                                                          // отделили часть — стена уже не ровная
    g.id = nid; const ch = this.app.chain;                                     // цепочка идёт дальше от отделённого конца
    if (ch?.node === id && ch.lines.some(l => selLines.includes(l))) ch.node = nid;
    if (ch?.first === id && ch.lines.some(l => selLines.includes(l))) ch.first = nid;
  }
}
