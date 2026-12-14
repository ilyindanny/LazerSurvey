// Приложение: зона с чертежом, виды, инструменты, правое меню, ввод мышью, касанием и клавишами.
// Чертёж — сцена движка (одна правда). Каждая правка — один шаг отмены; после правки зона сохраняется.
import appCfg from '../config/app.json' with { type: 'json' };
import sceneCfg from '../config/scene.json' with { type: 'json' };
import theme from '../config/theme.json' with { type: 'json' };
import { exportDxf3d } from '../engine/dxf3d.ts';
import { deleteFace, deleteLine, deleteNode, detachNode, mergeNodes, weldNodes } from '../engine/edit.ts';
import { FLAT_MM, flatness, type Scene } from '../engine/scene.ts';
import { add, dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';
import { fromView, toView, viewFrame, type ViewFrame } from '../engine/view.ts';
import { IdbKv } from '../shell/idb.ts';
import { Library } from '../shell/library.ts';
import { angleDiff, AXES, axisView, basis, fit, hint3d, isPlan, newell, orthoView, sameView, wheelPx, wheelZooms, zoomAt, type Basis, type Cam, type Turn, type View } from './camera.ts';
import { History, newZone, pruneWalls, setWallHeight, zoneFromText, zoneToText, type WallRec, type Zone } from './doc.ts';
import { Calc, FieldEdit, fmtNum } from './field.ts';
import { draw, type Colors } from './render.ts';
import { pickList, snap3d, snapPoint, type Hit, type Parts, type Poly, type Pt, type Seg, type Snap } from './snap.ts';
import { fillLoop, flatCells, loopOf, wallSegment } from './tools.ts';

type Tool = 'line' | 'wall' | null;
const TOOL_NAME = { line: 'Линия', wall: 'Стена' };
const deg = (d: number) => (d * Math.PI) / 180;
const WALL_H_KEY = 'laser-survey-app.wallHeight';
/** Поле ввода в меню: подпись, записанное число, что сделать с новым (вернуть текст — ошибка, поле не записано). */
interface Field { key: string; label: string; value: number | null; set: (v: number) => string | void }
/** Последняя высота стены — с прошлого раза (настройка этого браузера, не чертежа). */
function storedWallH(): number {
  try { const v = Number(localStorage.getItem(WALL_H_KEY)); if (v > 0) return v; } catch { /* нет хранилища — по умолчанию */ }
  return appCfg.wallHeightMm;
}
const mm = (v: number) => String(Math.round(v));

export class App {
  root: HTMLElement; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D;
  top: HTMLElement; menu: HTMLElement;
  lib: Library; zoneId: string;
  z: Zone; hist = new History();
  get sc(): Scene { return this.z.sc; }
  /** Высота новой стены: одно поле, запоминается с прошлого раза. */
  wallH: number = storedWallH();
  /** Поле в фокусе и его правка; табло калькулятора и история записей. */
  edit = new FieldEdit(); calc = new Calc();
  /** Куда смотрит резинка цепочки: последняя точка под курсором (остаётся, когда курсор ушёл в меню). */
  aim: V3 | null = null;

  /** Камера — одна. look — плоский вид («Орто»), в нём — точка плоскости, в которой рисуем; null — 3D. */
  cam: Cam; look: View | null = axisView(AXES.top);
  /** Последнее касание — пальцем: цели крупнее. */
  touch = false;
  /** Вид, на который «Орто» вернётся с вида сверху (решение 044). */
  orthoBack: View | null = null;
  /** Последнее касание для выбора: где, что было под ним и что из этого взято (для перебора наложенного). */
  cycle: { x: number; y: number; keys: string; i: number } | null = null;
  /** Как стояла камера, когда последний раз выбрали касанием: с этой стороны «Орто» и покажет выбранное. */
  /** Плавный поворот камеры между видами; время — в настройках. */
  anim: { from: Turn; to: Turn; s0: number; s1: number; p: V3; x0: number; y0: number; x1: number; y1: number; t0: number; ms: number; target: View | null } | null = null;
  turnMs: number = appCfg.viewTurnMs;
  /** Обычный 3D — поворот, к которому чуть подкручивается вид при переходе в 3D. */
  readonly std: Turn = { yaw: deg(appCfg.view3dYawDeg), pitch: deg(appCfg.view3dPitchDeg) };
  tool: Tool = null;
  /** Начатая цепочка (линии или змейка стены): последний узел (или точка, где он встанет), первый узел, линии цепочки, запись стены. */
  chain: { node: string | null; q: V3; first: string | null; count: number; lines: string[]; wall?: string } | null = null;
  sel = new Set<string>();
  snap: Snap | null = null;
  notice = '';
  colors: Colors;
  w = 0; h = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private ptrs = new Map<number, { x: number; y: number }>();
  private gesture: { kind: 'pan' | 'orbit' | 'node' | 'press' | 'pinch'; x: number; y: number; id?: string; d0?: number; moved: boolean; before?: string; mid?: { x: number; y: number }; pivot?: V3;
    /** Перетаскивание точки: ручка выбранного или сама точка; откуда; начато ли; на какой узел бросаем. */
    grip?: boolean; from?: V3; started?: boolean; onto?: string } | null = null;

  constructor(root: HTMLElement, lib: Library, zoneId: string, z: Zone) {
    this.root = root; this.lib = lib; this.zoneId = zoneId; this.z = z;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    this.colors = (dark ? theme.dark : theme.light) as Colors;
    const st = document.documentElement.style;
    for (const [k, v] of Object.entries(this.colors)) st.setProperty(`--${k}`, v);
    st.setProperty('--menuW', `${appCfg.rightMenuWidthPx}px`);
    root.innerHTML = '<canvas id="plan"></canvas><div id="top"></div><div id="menu"></div>';
    this.canvas = root.querySelector('canvas')!; this.ctx = this.canvas.getContext('2d')!;
    this.top = root.querySelector('#top')!; this.menu = root.querySelector('#menu')!;
    this.cam = { yaw: 0, pitch: Math.PI / 2, s: 0.12, cx: 0, cy: 0 };
    this.bind();
    this.resize();
    this.frameCam(this.cam);
    this.render();
  }

  static async start(root: HTMLElement): Promise<App> {
    const lib = new Library(new IdbKv()); await lib.init();
    if (!lib.index.active) await lib.createObject('Объект 1');
    const zoneId = lib.index.active!.zone;
    const z = zoneFromText(await lib.loadZone(zoneId)) ?? newZone();
    return new App(root, lib, zoneId, z);
  }

  // ---------- чертёж, отмена, хранение ----------

  /** После каждой правки: одна точка на одно место (совпавшие узлы сводятся), сломанная стена — уже просто линии и грани. */
  private tidy(): void {
    // узлы начатой цепочки могли свестись с совпавшими — цепочка идёт дальше от того узла, что остался на их месте
    const ch = this.chain, at = (id: string | null) => (id && this.sc.nodes.has(id) ? this.sc.p(id) : null), pn = at(ch?.node ?? null), pf = at(ch?.first ?? null);
    weldNodes(this.sc); for (const k of [...this.sel]) if (!this.exists(k)) this.sel.delete(k);
    const near = (p: V3 | null) => (p ? [...this.sc.nodes.values()].find(n => norm(sub(n.p, p)) <= this.sc.snapTol)?.id ?? null : null);
    if (ch && pn && !this.sc.nodes.has(ch.node!)) ch.node = near(pn);
    if (ch && pf && !this.sc.nodes.has(ch.first!)) ch.first = near(pf);
    this.z.walls = pruneWalls(this.sc, this.z.walls);
  }

  /** Правка чертежа одним шагом отмены. fn возвращает false — ничего не поменялось. */
  change(fn: () => boolean | void): void {
    const before = zoneToText(this.z);
    if (fn() === false) return;
    this.tidy();
    if (zoneToText(this.z) === before) return;
    this.hist.push(before); this.save(); this.render();
  }
  undo(): void { const t = this.hist.undo(zoneToText(this.z)); if (t) this.restore(t); }
  redo(): void { const t = this.hist.redo(zoneToText(this.z)); if (t) this.restore(t); }
  private restore(t: string): void {
    this.z = zoneFromText(t)!; this.chain = null; this.edit.close();
    for (const k of [...this.sel]) if (!this.exists(k)) this.sel.delete(k);
    this.save(); this.render();
  }
  save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.lib.saveZone(this.zoneId, zoneToText(this.z)); }, 250);
  }

  // ---------- вид ----------

  frame(): ViewFrame { return viewFrame(this.sc); }
  B(): Basis { return basis(this.cam); }
  /** Место под чертёж: экран без правого меню. */
  area(): { x: number; y: number; w: number; h: number } {
    const narrow = this.w <= 760; const mw = narrow ? 0 : appCfg.rightMenuWidthPx + 20;
    return { x: 0, y: 60, w: this.w - mw, h: narrow ? this.h * 0.38 - 60 : this.h - 70 };
  }
  /** Вписать чертёж в камеру (поворот камеры не меняется). */
  frameCam(cam: Cam): void {
    const f = this.frame();
    const qs = [...this.sc.nodes.values()].filter(n => n.id !== this.sc.zero?.node || this.sc.lines.size === 0).map(n => toView(f, n.p));
    qs.push([0, 0, 0]); const a = this.area(); fit(cam, basis(cam), qs, a.x, a.y, a.w, a.h, appCfg.emptyViewMm);
  }
  exists(k: string): boolean { const id = k.slice(2); return k[0] === 'n' ? this.sc.nodes.has(id) : k[0] === 'l' ? this.sc.lines.has(id) : this.sc.faces.has(id); }
  turn(): Turn { return { yaw: this.cam.yaw, pitch: this.cam.pitch }; }
  /** Вид, который показан или в который сейчас поворачиваемся: по нему — меню и кнопки (не мелькает 3D посреди поворота). */
  shown(): View | null { return this.anim ? this.anim.target : this.look; }
  lookName(): string { const v = this.shown(); return v ? v.name : '3D'; }

  /** Плоский вид: камера плавно поворачивается точно на плоскость, чертёж вписывается. */
  go(v: View | null): void {
    if (!v) return;
    const end: Cam = { ...this.cam, ...v.turn }; this.frameCam(end);
    this.turnTo(v.turn, end, v);
  }
  /** Точки выбранного в координатах вида: узлы, концы линий, углы граней. */
  selPts(): V3[] { const fr = this.frame(); return [...this.parts().nodes].map(id => toView(fr, this.sc.p(id))); }
  /** Плоскости граней (нормаль и точка) — среди них «Орто» ищет плоскость выбранной линии. */
  planes(): { n: V3; p: V3 }[] {
    const fr = this.frame();
    return [...this.sc.faces.values()].map(f => f.loop.map(id => toView(fr, this.sc.p(id)))).filter(P => norm(newell(P)) > 1e-6).map(P => ({ n: unit(newell(P)), p: P[0]! }));
  }
  /** Вид на уровне выбранного: через его дальнюю точку (лежит плоско — через него самого), без выбранного — как есть. */
  onSel(v: View): View {
    const S = this.selPts(); if (!S.length) return v;
    const f = basis(v.turn).f; return { ...v, at: S.reduce((a, q) => (dot(q, f) > dot(a, f) ? q : a)), cut: true };
  }
  /** Части выбранного: его узлы (у линии — концы, у грани — углы) и линии (у грани — рёбра); конец линии в нуле — тоже ручка. */
  parts(): Parts {
    const nodes = new Set<string>(), lines = new Set<string>();
    for (const id of this.selIds('n')) if (id !== this.sc.zero?.node) nodes.add(id);
    for (const id of this.selIds('l')) { const l = this.sc.lines.get(id)!; lines.add(id); nodes.add(l.a); nodes.add(l.b); }
    for (const id of this.selIds('f')) {
      const loop = this.sc.faces.get(id)!.loop;
      loop.forEach((a, i) => { const b = loop[(i + 1) % loop.length]!; nodes.add(a); for (const l of this.sc.lines.values()) if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) lines.add(l.id); });
    }
    return { nodes, lines };
  }
  /** Пальцем — цели крупнее: в экранных пунктах, а не в пикселях раскладки (на телефоне раскладка уменьшена). */
  hitPx(mousePx: number): number { return this.touch ? Math.max(mousePx, appCfg.touchHitPt / this.screenK()) : mousePx; }
  /** Во сколько раз экран меньше раскладки: на телефоне страница — раскладка планшета, уменьшенная под экран. */
  screenK(): number {
    const landscape = innerWidth > innerHeight, sw = landscape ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    return Math.min(1, sw / document.documentElement.clientWidth);
  }
  /** Прямой вид вдоль оси по имени (сверху, спереди…) — для будущих кнопок видов и для «Стены». */
  show(axis: keyof typeof AXES): void { this.go(axisView(AXES[axis])); }
  /**
   * «Орто» (решения 050, 044, 045). Наименьший поворот к прямому виду, в котором выбранное лежит плоско (ничего не
   * выбрано — к ближайшему виду вдоль осей). Уже на нём — ещё раз: сверху; со вида сверху — обратно на свой вид.
   */
  ortho(): void {
    const prev = this.look, S = this.selPts(), want = orthoView(S, this.planes(), this.cam, isPlan(prev) ? this.orthoBack?.turn : undefined);
    const same = !!prev && (S.length ? sameView(want, prev) : sameView({ ...want, at: prev.at }, prev));   // без выбранного уровень не важен
    let next: View | null;
    if (!same) next = want;
    else if (!isPlan(prev)) next = this.onSel(axisView(AXES.top));
    else next = this.orthoBack ?? this.onSel(axisView(AXES.front));            // пришёл сразу на план — второй вид спереди
    if (!next) return;
    if (!isPlan(next)) this.orthoBack = next; else if (prev && !isPlan(prev)) this.orthoBack = prev; else if (!prev) this.orthoBack = null;
    this.go(next);
  }
  /**
   * «3D». Из плоского вида — тот же взгляд плавно отъезжает в объём, чуть подкрученный к обычному 3D; масштаб и
   * середина на экране остаются. Уже в 3D — вписать чертёж.
   */
  go3d(): void {
    if (!this.look) { const end = { ...this.cam }; this.frameCam(end); this.turnTo(this.cam, end, null); return; }
    this.turnTo(hint3d(this.cam, this.std, appCfg.view3dHint), null, null);
  }
  /**
   * Плавно повернуть камеру к to. end — камера в конце (масштаб и сдвиг), null — масштаб тот же, середина выбранного
   * (или чертежа) стоит на экране на месте. Пока поворачиваемся — камера свободная; target — вид в конце (null — 3D).
   */
  turnTo(to: Turn, end: Cam | null, target: View | null): void {
    this.finishAnim(); this.look = null; this.snap = null;
    const c = this.cam, p = this.pivot(), B0 = this.B();
    const x0 = c.cx + c.s * dot(p, B0.r), y0 = c.cy - c.s * dot(p, B0.u);
    let x1 = x0, y1 = y0, s1 = c.s;
    if (end) { const B1 = basis(end); x1 = end.cx + end.s * dot(p, B1.r); y1 = end.cy - end.s * dot(p, B1.u); s1 = end.s; }
    const toTurn: Turn = { yaw: c.yaw + angleDiff(c.yaw, to.yaw), pitch: to.pitch };
    this.anim = { from: { yaw: c.yaw, pitch: c.pitch }, to: toTurn, s0: c.s, s1, p, x0, y0, x1, y1, t0: performance.now(), ms: this.turnMs, target };
    if (this.turnMs <= 0) { this.finishAnim(); return; }
    const step = () => { if (!this.anim) return; const k = Math.min(1, (performance.now() - this.anim.t0) / this.anim.ms); this.applyAnim(k); if (k < 1) requestAnimationFrame(step); else this.finishAnim(); };
    requestAnimationFrame(step);
  }
  private applyAnim(k: number): void {
    const a = this.anim!, e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, c = this.cam;
    c.yaw = a.from.yaw + (a.to.yaw - a.from.yaw) * e; c.pitch = a.from.pitch + (a.to.pitch - a.from.pitch) * e; c.s = a.s0 + (a.s1 - a.s0) * e;
    const B = this.B(), x = a.x0 + (a.x1 - a.x0) * e, y = a.y0 + (a.y1 - a.y0) * e;
    c.cx = x - c.s * dot(a.p, B.r); c.cy = y + c.s * dot(a.p, B.u);
    this.render();
  }
  /** Довести поворот до конца сразу (новое касание, колесо или клавиша во время поворота). */
  finishAnim(): void { const a = this.anim; if (!a) return; this.applyAnim(1); this.anim = null; this.look = a.target; this.render(); }

  /** Вокруг чего вращать 3D: середина выбранного, иначе середина всего чертежа (по его габариту). */
  pivot(): V3 {
    const ids = new Set<string>();
    for (const k of this.sel) {
      const id = k.slice(2);
      if (k[0] === 'n' && this.sc.nodes.has(id)) ids.add(id);
      else if (k[0] === 'l' && this.sc.lines.has(id)) { const ln = this.sc.lines.get(id)!; ids.add(ln.a); ids.add(ln.b); }
      else if (k[0] === 'f' && this.sc.faces.has(id)) for (const n of this.sc.faces.get(id)!.loop) ids.add(n);
    }
    if (!ids.size) for (const id of this.sc.nodes.keys()) ids.add(id);
    const fr = this.frame(); const qs = [...ids].map(id => toView(fr, this.sc.p(id)));
    if (!qs.length) return [0, 0, 0];
    return [0, 1, 2].map(a => (Math.min(...qs.map(q => q[a]!)) + Math.max(...qs.map(q => q[a]!))) / 2) as V3;
  }

  /**
   * Рабочая плоскость прямого вида (решение 050) — глубина вдоль f: через цепочку, которую рисуешь; иначе через выбранное,
   * если оно лежит в плоскости вида; иначе — уровень, на котором открыт вид («Орто» ставит его через выбранное, без
   * выбранного — через ноль).
   */
  workDepth(B: Basis): number {
    const f = this.frame();
    if (this.chain) return dot(toView(f, this.chain.node ? this.sc.p(this.chain.node) : fromView(f, this.chain.q)), B.f);
    const d = this.selPts().map(q => dot(q, B.f));
    if (d.length && Math.max(...d) - Math.min(...d) <= 0.5) return d[0]!;
    return this.look ? dot(this.look.at, B.f) : 0;
  }
  /**
   * Разрез по рабочей плоскости — когда она задана тем, с чем работаешь: вид открыт на выбранное или рисуешь цепочку.
   * Вид, открытый без выбранного, — без разреза: что ближе к тебе, то и видно, и берётся первым.
   */
  cutDepth(B: Basis): number | undefined { return this.look && (this.chain || this.look.cut) ? this.workDepth(B) : undefined; }
  pts(): Pt[] { const f = this.frame(); return [...this.sc.nodes.values()].map(n => ({ id: n.id, q: toView(f, n.p) })); }
  segs(): Seg[] { const f = this.frame(); return [...this.sc.lines.values()].map(l => ({ id: l.id, a: toView(f, this.sc.p(l.a)), b: toView(f, this.sc.p(l.b)) })); }

  polys(exclude?: string): Poly[] {
    const f = this.frame();
    return [...this.sc.faces.values()].filter(fc => !exclude || !fc.loop.includes(exclude)).map(fc => ({ id: fc.id, pts: fc.loop.map(id => toView(f, this.sc.p(id))) }));
  }
  /**
   * Куда встанет точка. Плоский вид — в рабочей плоскости (глубина depth, обычно — через последнюю точку цепочки или
   * через выбранное): узел на плоскости — соединиться, узел с другой глубины — его проекция. 3D — узел, ось от
   * предыдущей точки (from), грань, уровень предыдущей точки. exclude — узел, который сейчас тянут.
   */
  snapAt(x: number, y: number, exclude?: string, from?: V3, depth?: number): Snap | null {
    const B = this.B(); const prev = from ?? (this.chain ? this.chainFrom() : undefined);
    const nodes = this.pts().filter(p => p.id !== exclude), step = sceneCfg.snapStepMm, nodePx = this.hitPx(appCfg.snapNodePx);
    if (this.look) return snapPoint(this.cam, B, nodes, x, y, depth ?? this.workDepth(B), { prev, step, nodePx, orthoPx: appCfg.snapOrthoPx, grid: true });
    return snap3d(this.cam, B, nodes, this.polys(exclude), x, y, { from: prev, step, nodePx, axisPx: this.hitPx(appCfg.snapAxisPx) });
  }

  // ---------- инструмент «Линия» ----------

  setTool(t: Tool): void {
    this.tool = this.tool === t ? null : t; this.chain = null; this.snap = null; this.aim = null; this.notice = ''; this.edit.close();
    if (this.tool === 'wall' && !isPlan(this.look)) { this.show('top'); return; }          // стена рисуется на плане
    this.render();
  }
  endChain(): void { this.chain = null; this.aim = null; if (this.edit.key === 'len') this.edit.close(); this.render(); }

  lineClick(x: number, y: number): void {
    const s = this.snapAt(x, y); if (s) this.lineAt(s);
  }
  /** Следующий узел цепочки линий — там, куда показали курсором или куда легла набранная длина. */
  /** Начало цепочки: выбор сбрасывается — дальше выбрано то, что рисуешь. */
  startChain(s: Snap): void {
    this.chain = { node: s.node ?? null, q: s.q, first: s.node ?? null, count: 0, lines: [] }; this.aim = null;
    this.sel = new Set(); this.render();
  }
  lineAt(s: Snap): void {
    const f = this.frame();
    if (!this.chain) { this.startChain(s); return; }
    if (s.node && s.node === this.chain.node) { this.endChain(); return; }
    const ch = this.chain; let b = ''; let lid = '';
    this.change(() => {
      const a = ch.node ?? this.sc.node(fromView(f, ch.q));
      b = s.node ?? this.sc.node(fromView(f, s.q));
      if (a === b) return false;
      lid = this.sc.line(a, b);
      if (!ch.first) ch.first = a;
    });
    if (!b) return;
    this.sel.add(`l:${lid}`);                                          // что рисуешь — то и выбрано
    const closed = b === ch.first && ch.count >= 1;                         // замкнули — обход выбран, его можно затянуть
    this.chain = closed ? null : { node: b, q: s.q, first: ch.first, count: ch.count + 1, lines: [] };
    this.render();
  }

  // ---------- инструмент «Стена» ----------

  /** Стена — змейка на плане: каждый отрезок поднимается на высоту стены и сразу затягивается гранью. */
  wallClick(x: number, y: number): void {
    if (!isPlan(this.look)) { this.note('Стена рисуется на плане — вид сверху'); return; }
    const s = this.snapAt(x, y); if (s) this.wallAt(s);
  }
  wallAt(s: Snap): void {
    const f = this.frame();
    if (!this.chain) { this.startChain(s); return; }
    if (s.node && s.node === this.chain.node) { this.endChain(); return; }
    const ch = this.chain; let b = ''; let closed = false; let made = false; let early = false;
    this.change(() => {
      const a = ch.node ?? this.sc.node(fromView(f, ch.q));
      b = s.node ?? this.sc.node(fromView(f, s.q));
      if (a === b) return false;
      let w = this.z.walls.find(x => x.id === ch.wall);
      if (!w) { w = { id: this.sc.newId('w'), bottom: [], top: [], faces: [], height: this.wallH, closed: false } as WallRec; this.z.walls.push(w); ch.wall = w.id; }
      if (b === w.bottom[0] && w.bottom.length < 3) { early = true; return false; }   // назад по той же линии змейку не замкнуть
      this.sc.line(a, b); wallSegment(this.sc, w, a, b); closed = w.closed; made = true;
      if (!ch.first) ch.first = a;
    });
    if (!made) { if (early) this.note('Замкнуть можно, когда углов хотя бы три'); return; }
    const w = this.z.walls.find(x => x.id === ch.wall); if (w) this.sel.add(`f:${w.faces[w.faces.length - 1]}`);
    this.chain = closed ? null : { node: b, q: s.q, first: ch.first, count: ch.count + 1, lines: [], wall: ch.wall };
    this.render();
  }

  // ---------- числа ----------

  /**
   * Поля меню — только там, где поведение решено (решение 042: число задаёт величину того, что сейчас делаешь,
   * направление показываешь курсором): длина следующего отрезка, высота стены, высота змейки у выбранной стены.
   */
  fields(): Field[] {
    const out: Field[] = [];
    if (this.chain) out.push({ key: 'len', label: 'Длина', value: null, set: v => this.placeByLength(v) });
    if (this.tool === 'wall') out.push({ key: 'wallh', label: 'Высота стены', value: this.wallH, set: v => this.setWallH(v) });
    const nodes = this.selIds('n'), lines = this.selIds('l'), faces = this.selIds('f');
    if (faces.length === 1 && !nodes.length && !lines.length && this.tool !== 'wall') {
      const w = this.wallOfFace(faces[0]!);
      if (w) out.push({ key: `wall:${w.id}`, label: 'высота', value: w.height, set: v => this.setWallOfFaceH(w, v) });
    }
    return out;
  }
  selIds(kind: 'n' | 'l' | 'f'): string[] {
    return [...this.sel].filter(k => k[0] === kind).map(k => k.slice(2)).filter(id => (kind === 'n' ? this.sc.nodes : kind === 'l' ? this.sc.lines : this.sc.faces).has(id));
  }
  /** Набранная длина: следующий узел цепочки на этом расстоянии в сторону курсора (как в AutoCAD). */
  placeByLength(v: number): string | void {
    if (!this.chain) return;
    if (v <= 0) return 'Длина больше нуля';
    const from = this.chainFrom(); const aim = this.snap?.q ?? this.aim;
    const d = aim ? sub(aim, from) : null;
    if (!d || norm(d) < 1e-6) return 'Покажите курсором, куда идёт отрезок';
    const s: Snap = { q: add(from, scale(unit(d), v)), kind: 'free' };
    if (this.tool === 'wall') this.wallAt(s); else this.lineAt(s);
  }
  chainFrom(): V3 { const ch = this.chain!; return ch.node ? toView(this.frame(), this.sc.p(ch.node)) : ch.q; }
  /** Высота стены: запоминается; у начатой змейки меняется сразу вся она. */
  setWallH(v: number): string | void {
    if (v <= 0) return 'Высота больше нуля';
    this.wallH = v; try { localStorage.setItem(WALL_H_KEY, String(v)); } catch { /* не запомнится — не беда */ }
    const w = this.z.walls.find(x => x.id === this.chain?.wall);
    if (w && w.height !== v) this.change(() => setWallHeight(this.sc, w, v, this.z.walls)); else this.render();
  }
  setWallOfFaceH(w: WallRec, v: number): string | void {
    if (v <= 0) return 'Высота больше нуля';
    if (w.height !== v) this.change(() => setWallHeight(this.sc, w, v, this.z.walls));
  }

  field(key: string | null): Field | undefined { return key ? this.fields().find(f => f.key === key) : undefined; }
  /** Курсор в поле: правка прежнего поля записывается (уход с поля записывает, решение 027). */
  focusField(key: string): void {
    if (this.edit.key === key) return;
    this.commitPending(); this.calc.on = false;
    const f = this.field(key); if (!f) return;
    this.edit.open(key, f.value === null ? '' : fmtNum(f.value)); this.render();
  }
  commitPending(): void { if (this.edit.key) { if (this.edit.key !== 'len') this.applyEdit(); this.edit.close(); } }
  /** Записать правку поля. Пустое поле этих чисел не стирает — возвращается записанное. */
  applyEdit(): boolean {
    const f = this.field(this.edit.key);
    if (!f) { this.edit.close(); return false; }
    if (!this.edit.dirty) return true;
    if (this.edit.input === '') { this.edit.revert(); return true; }
    const v = this.edit.value();
    if (v === null) { this.note('Не получилось посчитать — проверьте запись'); return false; }
    const err = f.set(v);
    if (err) { this.note(err); return false; }                   // набор остаётся: поправить или показать курсором и снова Enter
    this.calc.log(`${f.label[0]!.toUpperCase()}${f.label.slice(1)} = ${fmtNum(v)}`);
    this.notice = '';
    return true;
  }
  /** Enter: записать и перейти к следующему полю; длина отрезка — записать и ждать следующую. */
  enter(): void {
    if (this.calc.on) { this.calc.equals(); this.renderMenu(); return; }
    const key = this.edit.key; if (!key) return;
    const keys = this.fields().map(f => f.key); const i = keys.indexOf(key);
    if (!this.applyEdit()) { this.render(); return; }
    this.edit.close();
    const now = this.fields(); const next = key === 'len' ? undefined : now.find(f => f.key === keys[i + 1]) ?? now.find(f => f.key === key);
    if (next) this.edit.open(next.key, next.value === null ? '' : fmtNum(next.value));
    this.render();
  }
  /** Tab и стрелки — по полям меню; уход записывает правку. */
  stepField(dir: 1 | -1): void {
    const keys = this.fields().map(f => f.key); if (!keys.length) return;
    const i = this.edit.key ? keys.indexOf(this.edit.key) : -1;
    const j = Math.max(0, Math.min(keys.length - 1, i + dir)); if (keys[j] !== this.edit.key) this.focusField(keys[j]!);
  }
  /** Кнопка калькулятора или клавиша: в табло, в поле в фокусе, иначе — в первое поле меню. */
  pressKey(k: string): void {
    if (k === 'enter') { this.enter(); return; }
    if (this.calc.on) { this.calc.press(k); this.renderMenu(); return; }
    if (!this.edit.key) { const f = this.fields()[0]; if (!f) return; this.focusField(f.key); }
    this.edit.press(k); this.render();
  }

  // ---------- выделение и удаление ----------

  /**
   * Всё под курсором по порядку (pickList): ноль не выбирается (неподвижный знак), но конец выбранной линии в нём — ручка;
   * own — части выбранного первыми (для перетаскивания ручек).
   */
  hits(x: number, y: number, own: boolean): Hit[] {
    const B = this.B();
    return pickList(this.cam, B, this.pts(), this.segs(), this.polys(), x, y, { nodePx: this.hitPx(appCfg.pickNodePx), linePx: this.hitPx(appCfg.pickLinePx), prefer: own ? this.parts() : undefined, cut: this.cutDepth(B), skip: this.sc.zero?.node });
  }
  /** Что под курсором: первое из списка, части выбранного — первыми. */
  pickAt(x: number, y: number): Hit | null { return this.hits(x, y, true)[0] ?? null; }
  /**
   * Касание для выбора: первое под курсором (части выбранного — первыми); ещё раз в то же место — следующее по порядку
   * (что лежит под ним), по кругу.
   */
  clickPick(x: number, y: number): Hit | null {
    const list = this.hits(x, y, false), key = (h: Hit) => `${h.kind[0]}:${h.id}`, keys = list.map(key).join(' '), c = this.cycle;
    const again = !!c && Math.hypot(c.x - x, c.y - y) <= 4 && c.keys === keys && list.length > 0;
    const first = this.pickAt(x, y), i = again ? (c!.i + 1) % list.length : Math.max(0, list.findIndex(h => first && key(h) === key(first)));
    this.cycle = { x, y, keys, i }; return list[i] ?? null;
  }
  /** Ровная стена, которой принадлежит грань. */
  wallOfFace(fid: string): WallRec | undefined { return this.z.walls.find(w => w.faces.includes(fid)); }
  /** Выбраны только линии: что из них затянется (плоские ячейки) и не выбран ли один контур, лежащий не в плоскости. */
  selCells(): { cells: string[][]; bent: boolean } {
    if (!this.sel.size || [...this.sel].some(k => !k.startsWith('l:'))) return { cells: [], bent: false };
    const ls = [...this.sel].map(k => k.slice(2)), loop = loopOf(this.sc, ls);
    return { cells: flatCells(this.sc, ls), bent: !!loop && flatness(loop.map(id => this.sc.p(id))) > FLAT_MM };
  }

  /** Есть что удалить: что-то выбрано, кроме нуля (ноль не удаляется). */
  deletable(): boolean { return [...this.sel].some(k => this.exists(k) && k !== `n:${this.sc.zero?.node}`); }

  deleteSelected(): void {
    if (!this.sel.size) return;
    const reasons: string[] = [];
    this.change(() => {
      for (const k of this.sel) if (k.startsWith('f:')) deleteFace(this.sc, k.slice(2));       // грань уходит, линии остаются
      for (const k of this.sel) if (k.startsWith('l:') && this.sc.lines.has(k.slice(2))) deleteLine(this.sc, k.slice(2));
      for (const k of this.sel) if (k.startsWith('n:') && this.sc.nodes.has(k.slice(2))) { const r = deleteNode(this.sc, k.slice(2)); if (!r.ok && r.reason) reasons.push(r.reason); }
      // узел без линий, граней и замеров ничего не значит — после удаления таких не остаётся
      for (const id of [...this.sc.nodes.keys()]) if (this.orphan(id)) deleteNode(this.sc, id);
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
    cv.addEventListener('dblclick', () => { if (this.tool && this.chain) this.endChain(); });
    cv.addEventListener('wheel', e => {
      e.preventDefault(); this.finishAnim();
      if (e.ctrlKey || e.metaKey) zoomAt(this.cam, Math.exp(-e.deltaY * 0.01), e.offsetX, e.offsetY);          // щипок трекпада, ⌘/Ctrl + колесо
      else if (wheelZooms(e.deltaMode, navigator.platform)) zoomAt(this.cam, Math.exp(-wheelPx(e.deltaY, e.deltaMode) * 0.0018), e.offsetX, e.offsetY);
      else { this.cam.cx -= e.deltaX; this.cam.cy -= e.deltaY; }                                               // два пальца трекпада Mac
      this.render();
    }, { passive: false });
    addEventListener('keydown', e => this.key(e));
    this.top.addEventListener('click', e => this.act((e.target as HTMLElement).closest('button')));
    this.menu.addEventListener('click', e => this.act((e.target as HTMLElement).closest('button')));
  }

  private act(b: HTMLElement | null): void {
    if (!b) return; const a = b.dataset.act;
    if (a === 'tool') this.setTool(b.dataset.tool as Tool);
    else if (a === 'view3d') this.go3d();
    else if (a === 'ortho') this.ortho();
    else if (a === 'focus') this.focusField(b.dataset.key!);
    else if (a === 'key') this.pressKey(b.dataset.key!);
    else if (a === 'calc') { this.commitPending(); this.calc.on = !this.calc.on; this.render(); }
    else if (a === 'finish') this.setTool(null);
    else if (a === 'delete') this.deleteSelected();
    else if (a === 'undo') this.undo();
    else if (a === 'redo') this.redo();
    else if (a === 'dxf') this.dxf();
    else if (a === 'fill') {
      const { cells } = this.selCells(); if (!cells.length) return;
      const made: string[] = []; this.change(() => { for (const c of cells) { const f = fillLoop(this.sc, c); if (f) made.push(f); } return made.length > 0; });
      if (made.length) { this.sel = new Set(made.map(f => `f:${f}`)); this.render(); }
    }
  }

  private key(e: KeyboardEvent): void {
    // по физической клавише: работает и в русской раскладке (там e.key — «я» и «н»)
    const mod = e.metaKey || e.ctrlKey, hot = e.code === 'KeyZ' ? 'z' : e.code === 'KeyY' ? 'y' : e.key.toLowerCase();
    if (mod && hot === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && hot === 'y') { e.preventDefault(); this.redo(); return; }
    if (mod || e.altKey) return;
    this.finishAnim();
    if (e.key === 'Escape') {
      e.preventDefault();                                          // иначе Safari выходит из полноэкранного режима
      // табло: стереть набор, потом выйти; поле: первый Esc отменяет правку, второй выходит из поля (решение 029)
      if (this.calc.on) { if (this.calc.input) this.calc.input = ''; else this.calc.on = false; this.render(); }
      else if (this.edit.key) { if (this.edit.dirty) this.edit.revert(); else this.edit.close(); this.render(); }
      // по шагу назад: цепочка, инструмент (нарисованное остаётся выбранным — его можно править), выбор
      else if (this.chain) this.endChain(); else if (this.tool) this.setTool(null); else if (this.sel.size) { this.sel.clear(); this.render(); }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {          // в поле — правка поля; вне поля — удалить выделенное
      e.preventDefault();
      if (this.calc.on || this.edit.key) this.pressKey('back'); else this.deleteSelected();
      return;
    }
    if (e.key === 'Tab' || ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && this.edit.key)) {
      e.preventDefault(); this.stepField(e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1); return;
    }
    const k = /^[0-9]$/.test(e.key) ? e.key : ({ '.': '.', ',': '.', '+': '+', '-': '−', '*': '×', '/': '÷', Enter: 'enter' } as Record<string, string>)[e.key];
    if (k) { e.preventDefault(); this.pressKey(k); }
  }

  private down(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId); this.finishAnim(); this.touch = e.pointerType === 'touch';
    if (this.edit.key || this.calc.on) { this.commitPending(); this.calc.on = false; this.renderMenu(); }
    this.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (this.ptrs.size === 2) {                                  // два пальца: двигать и приближать сцену
      const [a, b] = [...this.ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
      this.gesture = { kind: 'pinch', x: 0, y: 0, d0: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true };
      return;
    }
    if (e.button === 1 || e.button === 2) { this.gesture = { kind: 'pan', x: e.offsetX, y: e.offsetY, moved: false }; return; }
    // ручки выбранного работают и с инструментом (050): что рисуешь — выбрано, его узлы (и последний) можно потянуть;
    // касание без движения — как прежде, шаг инструмента
    const pk = this.pickAt(e.offsetX, e.offsetY), hit = this.tool ? (pk?.kind === 'node' && this.parts().nodes.has(pk.id) ? pk : null) : pk;
    if (hit?.kind === 'node') {
      // ручка выбранного (выбраны линии или грани) — поедет только выбранное; иначе — сама точка и всё, что к ней сходится
      const grip = this.parts().nodes.has(hit.id) && !this.sel.has(`n:${hit.id}`);
      this.gesture = { kind: 'node', x: e.offsetX, y: e.offsetY, id: hit.id, grip, moved: false, before: zoneToText(this.z), from: toView(this.frame(), this.sc.p(hit.id)) };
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
    if (g?.kind === 'press' && g.moved && !this.look) { g.kind = 'orbit'; g.pivot = this.pivot(); this.snap = null; }   // в 3D тянуть по пустому — повернуть
    if (g?.kind === 'orbit') {
      // модель идёт за пальцем; середина выбранного (или всего чертежа) стоит на экране на месте
      const c = this.cam, P = g.pivot!, B0 = this.B(); const sx = c.cx + c.s * dot(P, B0.r), sy = c.cy - c.s * dot(P, B0.u);
      c.yaw += (x - g.x) * 0.008; c.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, c.pitch + (y - g.y) * 0.008));   // от прямо снизу до прямо сверху
      const B1 = this.B(); c.cx = sx - c.s * dot(P, B1.r); c.cy = sy + c.s * dot(P, B1.u);
      g.x = x; g.y = y; this.render(); return;
    }
    if (g?.kind === 'node' && g.moved) {
      if (!g.started) { g.started = true; this.startDrag(g); }
      // плоский вид — в плоскости вида на глубине точки; 3D — по осям от прежнего места, по граням, на его уровне
      const f = this.frame(), B = this.B();
      const s = this.snapAt(x, y, g.id, g.from, dot(g.from!, B.f));
      if (s) { this.sc.moveNode(g.id!, fromView(f, s.q)); this.snap = s; g.onto = s.kind === 'node' ? s.node : undefined; }
      this.render(); return;
    }
    if (this.tool && !this.anim && (!g || g.kind === 'press')) { this.snap = this.tool === 'wall' && !isPlan(this.look) ? null : this.snapAt(x, y); if (this.snap && this.chain) this.aim = this.snap.q; this.render(); }
  }

  private up(e: PointerEvent): void {
    const g = this.gesture; this.ptrs.delete(e.pointerId);
    if (g?.kind === 'pinch') { if (this.ptrs.size === 0) this.gesture = null; return; }
    this.gesture = null;
    if (!g) return;
    if (g.kind === 'node') {
      if (g.moved) {                                               // всё движение — один шаг отмены
        if (g.onto && mergeNodes(this.sc, g.onto, g.id!)) {        // бросил на точку — соединились
          const ch = this.chain, kept = this.sc.nodes.has(g.onto) ? g.onto : g.id!;
          if (ch && ch.node === g.id) ch.node = kept;
          if (ch && ch.first === g.id) ch.first = kept;
          for (const k of [...this.sel]) if (!this.exists(k)) this.sel.delete(k);
          if (this.sc.nodes.has(g.onto) && g.onto !== this.sc.zero?.node && !g.grip) this.sel = new Set([`n:${g.onto}`]);
        }
        this.tidy();
        if (zoneToText(this.z) !== g.before) { this.hist.push(g.before!); this.save(); }
        this.snap = null; this.render(); return;
      }
    }
    if (g.kind === 'pan' || g.kind === 'orbit' || g.moved) return;
    if (this.tool === 'line') { this.lineClick(e.offsetX, e.offsetY); return; }
    if (this.tool === 'wall') { this.wallClick(e.offsetX, e.offsetY); return; }
    const hit = this.clickPick(e.offsetX, e.offsetY);
    if (!e.shiftKey && !e.metaKey) this.sel.clear();                // Shift или ⌘ — добавить к выбору или убрать из него
    if (hit) { const k = `${hit.kind[0]}:${hit.id}`; if (this.sel.has(k)) this.sel.delete(k); else this.sel.add(k); }
    this.notice = ''; this.render();
  }

  /**
   * Начало перетаскивания точки. Ручка выбранного: едут только выбранные линии и грани, а то невыбранное, что сходилось в
   * этой точке, остаётся на месте (точка расщепляется). Сама точка: она и выбрана, всё, что к ней сходится, тянется за ней.
   */
  private startDrag(g: NonNullable<App['gesture']>): void {
    const id = g.id!;
    if (!g.grip) { this.sel = new Set([`n:${id}`]); return; }
    const parts = this.parts();
    const lines = [...this.sc.lines.values()].filter(l => l.a === id || l.b === id), faces = [...this.sc.faces.values()].filter(f => f.loop.includes(id));
    const selLines = lines.filter(l => parts.lines.has(l.id)).map(l => l.id), selFaces = faces.filter(f => this.sel.has(`f:${f.id}`)).map(f => f.id);
    // всё, что здесь сходится, выбрано — едет сама точка; но ноль не двигается никогда: от него отделяется выбранное
    if (selLines.length + selFaces.length === lines.length + faces.length && id !== this.sc.zero?.node) return;
    const nid = detachNode(this.sc, id, selLines, selFaces); if (!nid) return;
    g.id = nid; const ch = this.chain;                                     // цепочка идёт дальше от отделённого конца
    if (ch?.node === id && ch.lines.some(l => selLines.includes(l))) ch.node = nid;
    if (ch?.first === id && ch.lines.some(l => selLines.includes(l))) ch.first = nid;
  }

  // ---------- кадр ----------

  resize(): void {
    const r = this.root.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(): void {
    if (this.edit.key && !this.field(this.edit.key)) this.edit.close();         // выбор сменился — поля больше нет
    const B = this.B(); const f = this.frame();
    let snap = this.snap;
    if (this.chain && this.edit.key === 'len') {                                // набранная длина видна резинкой сразу
      const v = this.edit.value(); const from = this.chainFrom(); const aim = this.snap?.q ?? this.aim; const d = aim ? sub(aim, from) : null;
      if (v !== null && v > 0 && d && norm(d) > 1e-6) snap = { q: add(from, scale(unit(d), v)), kind: 'free' };
    }
    const from = this.chain && snap ? this.chainFrom() : null;
    const workD = this.workDepth(B);
    const g = this.gesture, prev = g?.kind === 'node' && g.started ? g.from! : from;   // от чего мерить ось и ортогональ
    draw(this.ctx, { sc: this.sc, frame: f, cam: this.cam, B, c: this.colors, w: this.w, h: this.h, ortho: !!this.look, sel: this.sel, workD, snap, from, prev,
      start: this.chain && !this.chain.node ? this.chain.q : null, cut: this.cutDepth(B), grips: this.parts().nodes, mark: this.touch ? Math.max(1, 1.1 / this.screenK()) : 1 });
    this.renderTop(); this.renderMenu();
  }

  renderTop(): void {
    const tb = (label: string, on: boolean, act: string, extra = '') => `<button class="tb${on ? ' on' : ''}" data-act="${act}" ${extra}>${label}</button>`;
    this.top.innerHTML =
      tb('Линия', this.tool === 'line', 'tool', 'data-tool="line"') + tb('Стена', this.tool === 'wall', 'tool', 'data-tool="wall"') + '<span class="sep"></span>' +
      tb('Орто', !!this.shown(), 'ortho', 'title="Выбрано — прямо на выбранное, с той стороны, откуда выбрал; иначе — ближайший прямой вид"') + tb('3D', !this.shown(), 'view3d') +
      '<span class="sep"></span>' + tb('Выгрузить DXF', false, 'dxf');
  }

  renderMenu(): void {
    const info: string[] = [];
    if (this.notice) info.push(`<div class="notice">${this.notice}</div>`);
    else if (this.tool === 'line') info.push(`<div>${this.chain ? 'Касание или длина — следующий узел' : 'Касание — первый узел линии'}</div>`);
    else if (this.tool === 'wall') info.push(`<div>${!isPlan(this.shown()) ? 'Стена рисуется на плане — вид сверху' : this.chain ? 'Касание или длина — следующий угол' : 'Касание — первый угол стены'}</div>`);
    else info.push(`<div class="m">${!this.shown() ? 'Тянуть по пустому месту — повернуть' : 'Касание — выделить, узел можно тянуть'}</div>`);
    if (this.snap) { const q = this.snap.q; info.push(`<div class="m">вдоль ${mm(q[0])} · вглубь ${mm(-q[1])} · высота ${mm(q[2])}</div>`); }
    info.push(`<div class="m">${this.lookName()}</div>`);
    const fields = this.fields(); const byKey = new Map(fields.map(x => [x.key, x]));
    const fld = (key: string) => this.fieldHtml(byKey.get(key)!);
    const props: string[] = [];
    if (byKey.has('len')) props.push(fld('len'));
    if (byKey.has('wallh')) props.push(fld('wallh'));
    const faces = this.selIds('f'), nodes = this.selIds('n'), lines = this.selIds('l');
    const hdr = (t: string) => props.push(`<div class="hdr"><span class="lbl">${t}</span></div>`);
    const one = nodes.length + lines.length + faces.length === 1;
    if (one && nodes.length) hdr(nodes[0] === this.sc.zero?.node ? 'Ноль' : 'Узел');
    else if (one && lines.length) hdr('Линия');
    else if (one && faces.length) {
      const w = this.wallOfFace(faces[0]!), fr = this.frame(), dev = flatness(this.sc.faces.get(faces[0]!)!.loop.map(id => toView(fr, this.sc.p(id))));
      const bent = dev > FLAT_MM ? ` — не плоская: угол отходит на ${fmtNum(dev)} мм` : '';     // так видно микросмещения
      if (w) { hdr('Стена' + bent); if (byKey.has(`wall:${w.id}`)) props.push(fld(`wall:${w.id}`)); } else hdr('Грань' + bent);
    } else if (!one && (nodes.length || lines.length || faces.length)) props.push(`<div class="m">Выбрано: граней ${faces.length}, линий ${lines.length}, узлов ${nodes.length}</div>`);
    const fill = this.selCells();
    if (fill.cells.length) props.push(`<button class="finish" data-act="fill">${fill.cells.length > 1 ? `Затянуть в грани: ${fill.cells.length}` : 'Затянуть в грань'}</button>`);
    else if (fill.bent) props.push('<div class="m">Контур не в одной плоскости. Проведи линию по сгибу — затянется по частям.</div>');
    this.menu.innerHTML =
      `<div id="info">${info.join('')}</div>` +
      (this.tool ? `<button class="finish" data-act="finish">Закончить — ${TOOL_NAME[this.tool]}</button>` : '') +
      `<div id="props">${props.join('')}</div>` + this.calcHtml() +
      `<div id="bottom"><button data-act="delete" ${this.deletable() ? '' : 'disabled'}>Удалить</button>` +
      `<button data-act="undo" ${this.hist.canUndo ? '' : 'disabled'}>Отменить</button><button data-act="redo" ${this.hist.canRedo ? '' : 'disabled'}>Вернуть</button></div>`;
  }

  /** Поле: касание ставит в него курсор; набор виден сразу — выделенное число или подчёркнутый набор (027, 029). */
  fieldHtml(x: Field): string {
    const on = this.edit.key === x.key && !this.calc.on; let v = x.value === null ? '' : fmtNum(x.value);
    if (on && this.edit.sel && this.edit.input) v = `<span class="sel">${this.edit.input}</span>`;
    else if (on && this.edit.dirty) v = `<span class="typing">${this.edit.input || '&nbsp;&nbsp;'}</span>`;
    return `<button class="vrow fld${on ? ' on' : ''}" data-act="focus" data-key="${x.key}"><span class="lbl">${x.label}</span><span class="pv">${v}</span></button>`;
  }
  /** Калькулятор: история, табло (касание — обычный калькулятор, Enter — «равно»), кнопки. */
  calcHtml(): string {
    const fx = this.field(this.edit.key);
    const disp = this.calc.on
      ? `<button id="disp" class="on" data-act="calc"><small>Калькулятор · Enter — равно, Esc — выйти</small>${this.calc.input || '0'}</button>`
      : `<button id="disp" data-act="calc"><small>${fx ? fx.label : 'поле не выбрано'}</small><span class="hint">калькулятор</span></button>`;
    const keys = ['clear:C:op', 'back:⌫:op', '÷:÷:op', '×:×:op', '7:7', '8:8', '9:9', '−:−:op', '4:4', '5:5', '6:6', '+:+:op', '1:1', '2:2', '3:3', 'enter:⏎:enter', '0:0:zero', '.:.'];
    return `<div id="calc"><div id="hist">${this.calc.hist.slice(0, 3).map(h => `<div>${h}</div>`).join('')}</div>${disp}<div id="keys">` +
      keys.map(k => { const [key, label, cls] = k.split(':'); return `<button class="${cls ?? ''}" data-act="key" data-key="${key}">${label}</button>`; }).join('') + '</div></div>';
  }
}

