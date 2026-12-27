// Приложение — ядро: зона с чертежом, отмена и хранение, выбор и его части, рабочая плоскость, прилипание, цепочка,
// удаление, кадр. Виды — views.ts, ввод — input.ts, числа — numbers.ts, меню — panel.ts, инструменты — tools/.
// Чертёж — сцена движка (одна правда). Каждая правка — один шаг отмены; после правки зона сохраняется.
import appCfg from '../config/app.json' with { type: 'json' };
import sceneCfg from '../config/scene.json' with { type: 'json' };
import theme from '../config/theme.json' with { type: 'json' };
import { exportDxf3d } from '../engine/dxf3d.ts';
import { carrierOf, deleteFace, deleteLine, deleteNode, healNode, leaveLine, mergeNodes, rayTri, removePoint, seatOnLines, splitLine, weldNodes } from '../engine/edit.ts';
import { plan as solvePlan, solve } from '../engine/solve.ts';
import { beamPrints, laserGeom, laserPose } from '../engine/laser.ts';
import { SAME_MM, faceFrame, flatness, inPolygon, sideOf, to2, type Meas, type Scene } from '../engine/scene.ts';
import { add, cross, dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';
import { surfacePieces, surfaceTest } from '../engine/surface.ts';
import { fromView, toView, viewFrame, type ViewFrame } from '../engine/view.ts';
import { IdbKv } from '../shell/idb.ts';
import { Library, type ObjectMeta, type ZoneMeta } from '../shell/library.ts';
import { AXES, axisView, basis, isPlan, NEAR_MM, newell, project, regauge, type Basis, type Cam, type Turn, type View } from './camera.ts';
import { History, holdOnFaces, newZone, pruneWalls, zoneFromText, zoneToText, type WallRec, type Zone } from './doc.ts';
import { Calc, FieldEdit } from './field.ts';
import { colAt, loadVert, offView, releaseTarget, syncVCols, vcolDraw, type VertSet } from './column.ts';
import { Input } from './input.ts';
import { Numbers } from './numbers.ts';
import { Panel } from './panel.ts';
import { BOX_FACES, draw, FLOOR_PRINTS, type Colors, type LaserDraw } from './render.ts';
import { alongRay, boxPick, gridStep, hitKey, LASER_KEY, pickList, rayPlane, screenDist, sections, snap3d, snapPoint, type Hit, type Parts, type Poly, type Pt, type Seg, type Snap } from './snap.ts';
import { toolById } from './tools/index.ts';
import { flatCells, loopOf, wallSplit } from './tools/ops.ts';
import { patchVector, selVector, vectorAxes, vectorState, vecOf } from './tools/vector.ts';
import type { Tool } from './tools/tool.ts';
import { Views } from './views.ts';

const deg = (d: number) => (d * Math.PI) / 180;

const FOV_KEY = 'laser-survey-app.fov';
/** Перспектива в 3D — с прошлого раза (настройка этого браузера, не чертежа). */
function storedFov(): number {
  try { const v = localStorage.getItem(FOV_KEY); if (v !== null && Number(v) >= 0) return Number(v); } catch { /* нет хранилища */ }
  return appCfg.view3dFovDeg;
}

export class App {
  root: HTMLElement; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D;
  top: HTMLElement; menu: HTMLElement;
  lib: Library; zoneId: string;
  z: Zone; hist = new History();
  get sc(): Scene { return this.z.sc; }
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
  cycle: { x: number; y: number; i: number; n: number; got: string } | null = null;
  /** Плавный поворот камеры между видами; время — в настройках. */
  anim: { from: Turn; to: Turn; s0: number; s1: number; fov0: number; fov1: number; p: V3; x0: number; y0: number; x1: number; y1: number; t0: number; ms: number; target: View | null } | null = null;
  /** Перспектива в 3D (решение 057): угол обзора по ширине экрана, градусы; 0 — без перспективы. Запоминается в браузере. */
  fov3d: number = storedFov();
  turnMs: number = appCfg.viewTurnMs;
  /** Обычный 3D — поворот, к которому чуть подкручивается вид при переходе в 3D. */
  readonly std: Turn = { yaw: deg(appCfg.view3dYawDeg), pitch: deg(appCfg.view3dPitchDeg) };
  /**
   * Режим (решение 020): нажата «Архитектура» — стены, линии и лазер, их инструменты и правка; отжата — образмерка
   * (точки и векторы — следующие шаги). Пустая зона открывается в архитектуре, зона с нарисованным — в образмерке.
   */
  arch: boolean;
  /** Нажатый инструмент (его id) — сам инструмент: current(). */
  tool: string | null = null;
  /**
   * Начатая цепочка (линии или змейка стены): последний узел (или точка, где он встанет; on — линии, на которых она
   * стоит), первый узел, линии цепочки, запись стены.
   */
  chain: { node: string | null; q: V3; on?: string[]; first: string | null; count: number; lines: string[]; wall?: string; col?: string; at?: number } | null = null;   // col, at — вектор от вертикали (100)
  sel = new Set<string>();
  /** Ось, выбранная рукой у вектора (решение 003): держится на следующие векторы, пока инструмент нажат. */
  /** Ось вектора — нажатая стрелка (088): синяя, зелёная, сиреневая; переключил в меню вектора — горит другая. */
  vecAxis: 0 | 1 | 2 = 0;
  /** Вектор, чей конец сейчас ведёшь (цель встанет заново). */
  retarget: string | null = null;
  /** Подвёл точку вплотную к другой (093): на этот момент в меню — «На ножку»; следующее действие предложение снимает. */
  stalkOffer: { id: string; to: string } | null = null;
  /** «Вертикаль» и три высоты у кнопок точек (099); ось, которую показывает меню выбранной вертикали. */
  vert: VertSet = loadVert();
  snap: Snap | null = null;
  /** Рамки подписей векторов с последнего рисования (121): касание подписи — касание вектора. */
  vlabels = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  /** Опорные точки, взятые курсором (id узлов, последние — первыми): от них направляющие (решение 054). */
  refs: string[] = [];
  /** Линии, которые навёл курсором или пальцем (решение 063): их направления ведут, как у линий, вокруг которых работаешь. */
  refLines: string[] = [];
  /** Числа шага (решение 055): набранное держит следующую точку цепочки, пока она не встанет (длина — 'len'). */
  held = new Map<string, number>();
  notice = '';
  colors: Colors;
  w = 0; h = 0;
  saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Открыт список объектов и зон (шаг Б): меню показывает его вместо полей. */
  files = false;
  /** Части приложения: виды, ввод, числа, меню. */
  readonly views = new Views(this); readonly input = new Input(this); readonly numbers = new Numbers(this); readonly panel = new Panel(this);
  constructor(root: HTMLElement, lib: Library, zoneId: string, z: Zone) {
    this.root = root; this.lib = lib; this.zoneId = zoneId; this.z = z; this.arch = z.sc.lines.size + z.sc.faces.size === 0;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    this.colors = (dark ? theme.dark : theme.light) as Colors;
    const st = document.documentElement.style;
    for (const [k, v] of Object.entries(this.colors)) st.setProperty(`--${k}`, v);
    st.setProperty('--menuW', `${appCfg.rightMenuWidthPx}px`);
    root.innerHTML = '<canvas id="plan"></canvas><div id="top"></div><div id="menu"></div>';
    this.canvas = root.querySelector('canvas')!; this.ctx = this.canvas.getContext('2d')!;
    this.top = root.querySelector('#top')!; this.menu = root.querySelector('#menu')!;
    this.cam = { yaw: 0, pitch: Math.PI / 2, s: 0.12, cx: 0, cy: 0 };
    this.input.bind();
    this.resize();
    this.views.frameCam(this.cam);
    this.render();
  }

  static async start(root: HTMLElement): Promise<App> {
    const lib = new Library(new IdbKv()); await lib.init();
    if (!lib.index.active) await lib.createObject('Объект 1');
    const zoneId = lib.index.active!.zone;
    const z = zoneFromText(await lib.loadZone(zoneId)) ?? newZone();
    return new App(root, lib, zoneId, z);
  }

  /** После каждой правки: одна точка на одно место (совпавшие узлы сводятся), сломанная стена — уже просто линии и грани. */
  tidy(): void {
    // узлы начатой цепочки могли свестись с совпавшими — цепочка идёт дальше от того узла, что остался на их месте;
    // нарисованное удалили — продолжать не от чего, цепочка кончается
    const ch = this.chain, at = (id: string | null) => (id && this.sc.nodes.has(id) ? this.sc.p(id) : null), pn = at(ch?.node ?? null), pf = at(ch?.first ?? null);
    weldNodes(this.sc);
    const { merged } = seatOnLines(this.sc);                           // узел на ребре — в ребре; слившаяся линия — выбор на оставшуюся (106)
    for (const [r, k] of merged) { if (this.sel.delete(`l:${r}`)) this.sel.add(`l:${k}`); if (ch) ch.lines = ch.lines.map(x => (x === r ? k : x)); }
    for (const k of [...this.sel]) if (!this.exists(k)) this.sel.delete(k);
    const near = (p: V3 | null) => (p ? [...this.sc.nodes.values()].find(n => norm(sub(n.p, p)) <= SAME_MM)?.id ?? null : null);
    if (ch?.node && !this.sc.nodes.has(ch.node)) { ch.node = near(pn); if (!ch.node) this.chain = null; }
    if (ch?.first && !this.sc.nodes.has(ch.first)) ch.first = near(pf);
    syncVCols(this);                                                   // вектор во всю вертикаль — за своей вертикалью (101)
    holdOnFaces(this.sc);                                              // точка, оказавшаяся на грани, держится за неё (066)
    this.sc.syncCols();                                                // вертикали без ушедших точек, шапки — их точкам (099)
    this.z.walls = pruneWalls(this.sc, this.z.walls);
  }

  /** Правка одним шагом отмены. Вернула false — отказ: чертёж как был. Ответ — правка случилась. */
  change(fn: () => boolean | void): boolean {
    const before = zoneToText(this.z);
    if (fn() === false) { if (zoneToText(this.z) !== before) this.z = zoneFromText(before)!; return false; }
    this.tidy();
    if (zoneToText(this.z) !== before) { this.hist.push(before); this.save(); }   // линия по стоящей — правки нет, но шаг принят
    this.render(); return true;
  }
  undo(): void { const t = this.hist.undo(zoneToText(this.z)); if (t) this.restore(t); }
  redo(): void { const t = this.hist.redo(zoneToText(this.z)); if (t) this.restore(t); }
  restore(t: string): void {
    this.z = zoneFromText(t)!; this.chain = null; this.edit.close();
    for (const k of [...this.sel]) if (!this.exists(k)) this.sel.delete(k);
    this.save(); this.render();
  }
  save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.lib.saveZone(this.zoneId, zoneToText(this.z)); }, 250);
  }

  // ---------- объекты, зоны, файл (шаг Б, research/020-field) ----------
  /** Записать зону сейчас, если запись ждёт. */
  async flush(): Promise<void> {
    if (!this.saveTimer) return; clearTimeout(this.saveTimer); this.saveTimer = null;
    await this.lib.saveZone(this.zoneId, zoneToText(this.z));
  }
  /** Объект и зона, открытые сейчас. */
  where(): { object: ObjectMeta; zone: ZoneMeta } {
    const a = this.lib.index.active!, object = this.lib.object(a.object);
    return { object, zone: object.zones.find(z => z.id === a.zone) ?? object.zones[0]! };
  }
  /** Открыть зону: прежняя записана, у открытой — своя отмена; пустая — в архитектуре, с нарисованным — в образмерке. */
  async openZone(objectId: string, zoneId: string): Promise<void> {
    if (this.sel.delete(LASER_KEY)) this.render();                     // правка лазера кончается в своей зоне
    await this.flush(); await this.lib.setActive(objectId, zoneId);
    this.zoneId = zoneId; this.z = zoneFromText(await this.lib.loadZone(zoneId)) ?? newZone(); this.hist = new History();
    this.sel.clear(); this.chain = null; this.edit.close(); this.notice = ''; this.setTool(null);
    this.arch = this.sc.lines.size + this.sc.faces.size === 0;
    this.views.frameCam(this.cam); this.render();
  }
  async newObject(): Promise<void> {
    await this.flush(); const o = await this.lib.createObject(`Объект ${this.lib.index.objects.length + 1}`);
    await this.openZone(o.id, o.zones[0]!.id);
  }
  async newZoneHere(): Promise<void> {
    const { object } = this.where(); await this.flush();
    const z = await this.lib.createZone(object.id, `Зона ${object.zones.length + 1}`); await this.openZone(object.id, z.id);
  }
  async rename(kind: 'o' | 'z', id: string, name: string): Promise<void> {
    const n = name.trim(); if (!n) { this.render(); return; }
    if (kind === 'o') await this.lib.renameObject(id, n);
    else { const o = this.lib.index.objects.find(x => x.zones.some(z => z.id === id)); if (o) await this.lib.renameZone(o.id, id, n); }
    this.render();
  }
  /** Сохранить объект целиком одним файлом: все зоны, чертёж, стены, лазер, числа. Имя — объект и дата. */
  async saveFile(): Promise<void> {
    await this.flush(); const { object } = this.where(), text = await this.lib.exportObject(object.id);
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const name = `${object.name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Объект'} ${day}.json`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  /** Открыть файл объекта: встаёт рядом со своими (ничего не затирается), открывается его первая зона. */
  async openFile(text: string): Promise<void> {
    await this.flush();
    try { const o = await this.lib.importObject(text); await this.openZone(o.id, o.zones[0]!.id); }
    catch (e) { this.note(`Не открылось: ${(e as Error).message}`); }
  }

  frame(): ViewFrame { return viewFrame(this.sc); }
  B(): Basis { return basis(this.cam); }
  exists(k: string): boolean { if (k === LASER_KEY) return true; const id = k.slice(2); return k[0] === 'n' ? this.sc.nodes.has(id) : k[0] === 'l' ? this.sc.lines.has(id) : k[0] === 'v' ? !!vecOf(this.sc, id) : k[0] === 'c' ? this.sc.cols.has(id) : k[0] === 'g' ? this.sc.vcols.has(id) : this.sc.faces.has(id); }
  /** Одна выбранная вертикаль (099). */
  selCol(): string | undefined { const k = [...this.sel].filter(x => x.startsWith('c:')); return k.length === 1 && this.sc.cols.has(k[0]!.slice(2)) ? k[0]!.slice(2) : undefined; }
  /** Шапка вектора во всю вертикаль (100): одна длина всем парам без своей; null — стереть. */
  setVHead(gid: string, v: number | null): string | void {
    if (v !== null && v <= 0) return 'Длина больше нуля';
    this.recount(() => { const g = this.sc.vcols.get(gid); if (!g) return false; g.head = v; });
  }
  /** Ось вектора во всю вертикаль (100): у всех пар; ответные ждут теперь её. */
  setVColAxis(gid: string, a: 0 | 1 | 2): void {
    this.recount(() => {
      const g = this.sc.vcols.get(gid); if (!g) return false;
      for (const id of g.pairs) { const m = vecOf(this.sc, id); if (!m || m.axis === a) continue; if (this.sc.requested(m.to, m.axis)) { this.sc.request(m.to, m.axis, false); this.sc.request(m.to, a, true); } m.axis = a; }
    });
  }
  /** Шапка вертикали по оси (099): одно число всем её точкам без своего; null — стереть. Пересчёт — шаг отмены. */
  setHead(cid: string, a: 0 | 1, v: number | null): string | void {
    if (v !== null && v < 0) return 'Число без знака: сторона — та, где точка стоит от луча';
    this.recount(() => { const c = this.sc.cols.get(cid); if (!c) return false; c.head[a] = v; });
  }
  /** Точки выбранного в координатах вида: узлы, концы линий, углы граней (лазер — не чертёж: по нему ни плоскость рисования, ни «Орто»). */
  selPts(): V3[] { const fr = this.frame(); return [...this.parts().nodes].map(id => toView(fr, this.sc.p(id))); }
  /** Плоскости граней (нормаль и точка) — среди них «Орто» ищет плоскость выбранной линии. */
  planes(): { n: V3; p: V3 }[] {
    const fr = this.frame();
    return [...this.sc.faces.values()].map(f => f.loop.map(id => toView(fr, this.sc.p(id)))).filter(P => norm(newell(P)) > 1e-6).map(P => ({ n: unit(newell(P)), p: P[0]! }));
  }
  /** Части выбранного: его узлы (у линии — концы, у грани — углы) и линии (у грани — рёбра). */
  parts(): Parts {
    const nodes = new Set<string>(), lines = new Set<string>();
    for (const id of this.selIds('n')) nodes.add(id);
    for (const id of this.selIds('l')) { const l = this.sc.lines.get(id)!; lines.add(id); nodes.add(l.a); nodes.add(l.b); }
    for (const id of this.selIds('f')) {
      const loop = this.sc.faces.get(id)!.loop;
      loop.forEach((a, i) => { const b = loop[(i + 1) % loop.length]!; nodes.add(a); for (const l of this.sc.lines.values()) if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) lines.add(l.id); });
    }
    return { nodes, lines };
  }
  /**
   * Размеры на экране (решение 053), пальцем — в экранных пунктах, а не в пикселях раскладки (на телефоне раскладка
   * уменьшена). hitPx — выбор касанием (палец крупный); snapPx — прилипание, ручки и шаг сетки: точку видно кольцом,
   * поэтому мельче.
   */
  hitPx(mousePx: number): number { return this.touch ? Math.max(mousePx, appCfg.touchHitPt / this.screenK()) : mousePx; }
  snapPx(mousePx: number): number { return this.touch ? (mousePx * appCfg.touchSnapPt) / appCfg.snapNodePx / this.screenK() : mousePx; }
  /** Шаг сетки сейчас: самый мелкий видимый (snap.ts, gridStep) — к нему липнет точка, его рисует сетка. */
  step(): number { return gridStep(this.cam.s, this.snapPx(sceneCfg.gridStepMinPx), sceneCfg.gridStepsMm); }
  /**
   * Ручка под курсором (решение 053): ближайший узел выбранного в радиусе прилипания, из совпавших — ближний к тебе.
   * С инструментом ручки есть только у того, что рисуешь (у начатой цепочки); до первого касания — нет.
   */
  /**
   * Образмерка (087): поставленная точка под касанием — на линии (связь «на линии») или на стене без своих линий; не
   * замеренная по всем трём осям. Её тянут по тому, на чём стоит.
   */
  slideAt(x: number, y: number): string | null {
    if (this.arch || this.chain) return null;
    const sc = this.sc, B = this.B(), f = this.frame(), r = this.snapPx(appCfg.snapNodePx);
    let best: { id: string; d: number } | null = null;
    for (const id of sc.nodes.keys()) {
      if (sc.measuredAxes(id).length === 3) continue;
      const c = carrierOf(sc, id); if (c?.on !== 'line' && c?.on !== 'wall') continue;     // тянут по линии и по стене (098)
      const p = project(this.cam, B, toView(f, sc.p(id))), d = Math.hypot(p.x - x, p.y - y);
      if (p.z > NEAR_MM && d <= r && (!best || d < best.d)) best = { id, d };
    }
    return best?.id ?? null;
  }
  grabAt(x: number, y: number): string | null {
    if (!this.arch || (this.tool && !this.chain)) return null;       // в образмерке архитектура не тянется
    const B = this.B(), f = this.frame(), r = this.snapPx(appCfg.snapNodePx); let best: { id: string; d: number; z: number } | null = null;
    for (const id of this.parts().nodes) {
      const p = project(this.cam, B, toView(f, this.sc.p(id))), d = Math.hypot(p.x - x, p.y - y);
      if (p.z > NEAR_MM && d <= r && (!best || d < best.d - 1 || (Math.abs(d - best.d) <= 1 && p.d < best.z))) best = { id, d, z: p.d };
    }
    return best?.id ?? null;
  }
  /** Во сколько раз экран меньше раскладки: на телефоне страница — раскладка планшета, уменьшенная под экран. */
  screenK(): number {
    const landscape = innerWidth > innerHeight, sw = landscape ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    return Math.min(1, sw / document.documentElement.clientWidth);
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
  /** Узел в координатах вида. */
  viewOf(id: string): V3 { return toView(this.frame(), this.sc.p(id)); }
  /** Место q (координаты вида) лежит на какой-нибудь стене (грани). */
  /** Прицел вектора упёрся во что-то — точку, линию, стену (089): конец рисуется заполненной точкой. */
  vectorTouch(): boolean { return this.tool === 'vector' && !!this.chain && !!this.snap && this.touches(this.snap); }
  /** Место упирается во что-то: точка, линия, стена (091: цель вектора в воздухе не ставится). */
  touches(s: Snap): boolean { return !!s.node || !!s.lines?.length || !!s.faces?.length || (s.kind === 'proj' && !!s.of) || this.onFace(s.q); }
  onFace(q: V3): boolean { const p = fromView(this.frame(), q); return [...this.sc.faces.values()].some(f => !f.obj && surfaceTest(this.sc, f)(p)); }
  pts(): Pt[] { const f = this.frame(); return [...this.sc.nodes.values()].map(n => ({ id: n.id, q: toView(f, n.p) })); }
  segs(): Seg[] { const f = this.frame(); return [...this.sc.lines.values()].map(l => ({ id: l.id, a: toView(f, this.sc.p(l.a)), b: toView(f, this.sc.p(l.b)) })); }

  polys(exclude: string[] = []): Poly[] {
    const f = this.frame();
    const at = (id: string) => toView(f, this.sc.p(id));
    // без граней, которые двигаются с исключёнными: их углы и их точки (тянешь точку грани — грань гнётся за ней)
    return [...this.sc.faces.values()].filter(fc => !fc.loop.some(id => exclude.includes(id)) && !fc.inner.some(id => exclude.includes(id))).map(fc => ({ id: fc.id, pts: fc.loop.map(at), parts: surfacePieces(this.sc, fc, at) }));
  }
  /**
   * Куда встанет точка (решения 054, 063). Плоский вид — в рабочей плоскости (глубина depth, обычно — через последнюю
   * точку цепочки или через выбранное): узел на плоскости — соединиться, узел с другой глубины — его проекция; линии —
   * как видно. 3D — узел, ось от предыдущей точки (from), грань, уровень предыдущей точки; линии — лежащие в плоскости.
   * Ведут опорные точки по осям и по направлениям линий, вокруг которых работаешь: у предыдущей точки, в цепочке и тех,
   * что навёл; что держало точку прошлым движением, держит дальше (hold). exclude — узлы, которые сейчас тянут (точка и
   * едущие с ней — угол ровной стены на плане): к ним и к их линиям не прилипают, опорными они не становятся — иначе
   * точка цеплялась бы за себя.
   */
  snapAt(x: number, y: number, o: { exclude?: string[]; from?: V3; depth?: number; slide?: boolean } = {}): Snap | null {
    // от чего вести (from), что не брать (exclude), глубина плоского вида (depth); slide — тянут поставленную точку: она
    // на своём носителе, её грань с ней не гнётся, по оси в воздух не ведёт (092); цепочка вектора — тоже не в воздух (091)
    const { exclude = [], from, depth, slide = false } = o, solid = slide || (this.tool === 'vector' && !!this.chain);
    const faces = this.polys(slide ? [] : exclude);                    // точка скользит по своей грани — грань с ней не гнётся
    const B = this.B(), f = this.frame(), prev = from ?? (this.chain ? this.chainFrom() : undefined);
    const nodes = this.pts().filter(p => !exclude.includes(p.id)), step = this.step(), nodePx = this.snapPx(appCfg.snapNodePx);
    const free = [...this.sc.lines.values()].filter(l => !exclude.includes(l.a) && !exclude.includes(l.b));
    const seg = (l: { id: string; a: string; b: string }): Seg => ({ id: l.id, a: toView(f, this.sc.p(l.a)), b: toView(f, this.sc.p(l.b)) });
    const segs = free.map(seg), linePx = this.snapPx(appCfg.snapLinePx);
    this.acquire(nodes, segs, x, y, linePx);
    const ch = this.chain, around = new Set([...(ch?.lines ?? []), ...(ch?.on ?? []), ...this.refLines]);
    for (const l of free) if (ch?.node && (l.a === ch.node || l.b === ch.node)) around.add(l.id);
    const dirLines = free.filter(l => around.has(l.id)).map(seg);
    const ctx = { refs: this.refPts(prev, exclude), segs, dirLines, step, nodePx, trackPx: this.snapPx(appCfg.snapTrackPx), linePx, hold: this.snap?.keys };
    // плоский вид: рабочая плоскость; в образмерке — стена под пальцем (точка встаёт на то, чего коснулся, 100)
    if (this.look) { const D = depth ?? (this.arch ? null : this.faceDepthAt(x, y)) ?? this.workDepth(B); return this.ontoFace(snapPoint(this.cam, B, nodes, x, y, D, { ...ctx, prev, grid: true, cuts: sections(faces, B.f, D) }), B); }
    return snap3d(this.cam, B, nodes, faces, x, y, { ...ctx, from: prev, axisPx: this.snapPx(appCfg.snapAxisPx), solid });
  }
  /** Глубина ближней к тебе грани под касанием (плоский вид, образмерка); нет грани — null. */
  faceDepthAt(x: number, y: number): number | null {
    const B = this.B(), f = this.frame(); let best: number | null = null;
    for (const fc of this.sc.faces.values()) {
      if (fc.obj) continue; const P = fc.loop.map(id => toView(f, this.sc.p(id))), fr = faceFrame(P); if (Math.abs(dot(fr.n, B.f)) < 0.2) continue;
      const q = rayPlane(this.cam, B, x, y, fr.n, dot(fr.n, fr.o)); if (!q || !inPolygon(to2(fr, q), P.map(v => to2(fr, v)))) continue;
      const d = dot(q, B.f); if (best === null || d < best) best = d;
    }
    return best;
  }
  /** Одна выбранная грань (по ней «Орто» открывает вид, на ней рисуешь), иначе нет. */
  selFace(): string | undefined { const ids = this.selIds('f'); return ids.length === 1 && this.sel.size === 1 ? ids[0] : undefined; }
  /**
   * Плоский вид открыт по грани (076): рисуешь на ней — если она гнутая, точка ложится на её поверхность под курсором
   * (по лучу взгляда; плоская — и так в её плоскости). Узел и точка на линии остаются, где прилипли.
   */
  ontoFace(s: Snap | null, B: Basis): Snap | null {
    const fc = this.look?.face ? this.sc.faces.get(this.look.face) : undefined;
    if (!s || !fc || s.kind === 'node' || s.kind === 'line' || s.lines?.length) return s;
    const fr = this.frame(), parts = surfacePieces(this.sc, fc, id => toView(fr, this.sc.p(id))); if (parts.length < 2) return s;
    for (const [a, b, c] of parts) { const t = rayTri(s.q, B.f, { face: fc.id, a: a!, b: b!, c: c! }); if (t !== null) return { ...s, q: add(s.q, scale(B.f, t)) }; }
    return s;
  }
  /**
   * Опорные (решения 054, 063, как в AutoCAD, SketchUp, Fusion): провёл курсор или палец мимо точки ближе refPx — она
   * стала опорной; навёл на линию (ближе linePx — там, где точка на неё встаёт) — линия стала опорной: «вот вокруг чего
   * работаю». Помнятся последние refsMax точек и столько же линий, пока нажат инструмент или идёт одно перетаскивание.
   */
  acquire(nodes: Pt[], segs: Seg[], x: number, y: number, linePx: number): void {
    const B = this.B(), r = this.snapPx(appCfg.refPx); let best: { id: string; d: number } | null = null;
    for (const p of nodes) { const s = project(this.cam, B, p.q), d = Math.hypot(s.x - x, s.y - y); if (s.z > NEAR_MM && d <= r && (!best || d < best.d)) best = { id: p.id, d }; }
    if (best && this.refs[0] !== best.id) this.refs = [best.id, ...this.refs.filter(id => id !== best!.id)].slice(0, appCfg.refsMax);
    const line = pickList(this.cam, B, [], segs, [], x, y, { nodePx: 0, linePx })[0];
    if (line && this.refLines[0] !== line.id) this.refLines = [line.id, ...this.refLines.filter(id => id !== line.id)].slice(0, appCfg.refsMax);
  }
  /** Забыть опорные точки и линии. */
  unref(): void { this.refs = []; this.refLines = []; }
  /** Опорные точки сейчас: предыдущая (от неё — ортогональ), точки начатой цепочки, взятые курсором; без той, что тянут. */
  refPts(prev?: V3, exclude: string[] = []): V3[] {
    const f = this.frame(), ids = new Set<string>(this.refs);
    for (const lid of this.chain?.lines ?? []) { const l = this.sc.lines.get(lid); if (l) { ids.add(l.a); ids.add(l.b); } }
    if (this.chain?.node) ids.add(this.chain.node);
    const out = [...ids].filter(id => !exclude.includes(id) && this.sc.nodes.has(id)).map(id => toView(f, this.sc.p(id)));
    return prev ? [prev, ...out] : out;
  }
  /**
   * Узел точки шага (внутри change): стоящий узел; точка на линиях чертежа (snap.lines) — линии делятся в ней, точка с
   * ними соединена (joinAt); иначе новый узел.
   */
  place(s: { q: V3; node?: string | null; lines?: string[] }): string {
    return s.node ?? this.joinAt(s.q, s.lines ?? []) ?? this.sc.node(fromView(this.frame(), s.q));
  }
  /**
   * Точка q (координаты вида) на линиях lines (решение 064): каждая линия делится в ней, точка входит в её грани и
   * держится за линию (связь «на линии»); у конца — сам конец. Так и на стене: точка ложится на её кромку, стена
   * остаётся ровной и везёт точку с собой. Ответ — узел в точке, null — не с чем соединиться (линия объекта).
   */
  joinAt(q: V3, lines: string[]): string | null {
    let id: string | null = null;
    for (const lid of lines) { const n = this.cut(lid, q); if (n && id && n !== id) mergeNodes(this.sc, id, n); else id ??= n; }
    return id;
  }
  /** Разделить линию в точке q (координаты вида): новый узел или конец, если q у конца; null — линию делить нельзя. */
  cut(lid: string, q: V3): string | null {
    let l = this.sc.lines.get(lid); if (!l) return null;
    const p = fromView(this.frame(), q), near = (id: string) => norm(sub(p, this.sc.p(id))) <= SAME_MM;
    // линию уже поделили этим же шагом (точки вертикали, ответные — по одной кромке): берётся её кусок под точкой
    const along = (m: { a: string; b: string }, x: V3, inside: boolean) => {
      const A = this.sc.p(m.a), u = sub(this.sc.p(m.b), A), k = dot(sub(x, A), u) / Math.max(dot(u, u), 1e-9);
      return norm(sub(add(A, scale(u, k)), x)) <= 0.5 && (!inside || (k * norm(u) >= -SAME_MM && (1 - k) * norm(u) >= -SAME_MM));
    };
    if (!along(l, p, true)) { const L = l; l = [...this.sc.lines.values()].find(m => along(L, this.sc.p(m.a), false) && along(L, this.sc.p(m.b), false) && along(m, p, true)) ?? l; lid = l.id; }
    return near(l.a) ? l.a : near(l.b) ? l.b : splitLine(this.sc, lid, p);
  }
  /** Ровная стена, на кромке которой линия: отрезок змейки k и кромка — низ, верх или ребро угла. */
  wallEdge(lid: string): { w: WallRec; k: number; edge: 'bottom' | 'top' | 'side' } | null {
    const l = this.sc.lines.get(lid); if (!l) return null;
    for (const w of this.z.walls) for (let k = 0; k < w.faces.length; k++) {
      const L = this.sc.faces.get(w.faces[k]!)?.loop; if (!L) continue; const m = L.length;
      const i = L.findIndex((x, j) => { const y = L[(j + 1) % m]!; return (x === l.a && y === l.b) || (x === l.b && y === l.a); }); if (i < 0) continue;
      const corner = (x: string) => w.bottom.includes(x) || w.top.includes(x);
      let c1 = i; while (!corner(L[c1]!)) c1 = (c1 - 1 + m) % m;
      let c2 = (i + 1) % m; while (!corner(L[c2]!)) c2 = (c2 + 1) % m;
      const lo = (x: string) => w.bottom.includes(x);
      return { w, k, edge: lo(L[c1]!) && lo(L[c2]!) ? 'bottom' : !lo(L[c1]!) && !lo(L[c2]!) ? 'top' : 'side' };
    }
    return null;
  }
  /**
   * Точка на линии двойным касанием (решения 056, 064), q — в координатах вида. Низ или верх ровной стены на плане —
   * новый угол змейки ребром (стена остаётся ровной); иначе — точка на линии (cut), на кромке стены — тоже, стена ровная.
   */
  splitAt(lid: string, q: V3): string | null {
    const e = isPlan(this.look) ? this.wallEdge(lid) : null;
    if (e && e.edge !== 'side') {                                      // доля вдоль отрезка змейки — по плану (верх над низом)
      const f = this.frame(), n = e.w.bottom.length, b0 = toView(f, this.sc.p(e.w.bottom[e.k]!)), b1 = toView(f, this.sc.p(e.w.bottom[(e.k + 1) % n]!));
      const d = [b1[0] - b0[0], b1[1] - b0[1]], L = Math.hypot(d[0]!, d[1]!), t = ((q[0] - b0[0]) * d[0]! + (q[1] - b0[1]) * d[1]!) / (L * L);
      return t * L <= SAME_MM ? e.w.bottom[e.k]! : (1 - t) * L <= SAME_MM ? e.w.bottom[(e.k + 1) % n]! : wallSplit(this.sc, e.w, e.k, t);
    }
    return this.cut(lid, q);
  }

  /**
   * Число точки (решения 039, 066): ось лазера (0 — от синего, 1 — от зелёного, 2 — высота от горизонта), число без
   * знака — знак с той стороны луча, где точка стоит. Замер записывается (тот же по этой оси заменяет прежний), движок
   * пересчитывает чертёж — сразу видно; отмена — шагом. Ответ — ошибка, если число не принято.
   */
  measure(id: string, axis: 0 | 1 | 2, v: number): string | void {
    if (!this.sc.nodes.has(id)) return 'Точки уже нет';
    if (v < 0) return 'Число без знака: сторона — та, где точка стоит от луча';
    // сторона — где точка стоит от луча (039); на луче — какую помнит (067), а не помнит — её покажет только рука
    const sign = sideOf(this.sc.nodes.get(id)!, axis);
    if (!sign && v > 0) return this.measured(id, axis) === null ? 'Точка стоит на луче: на какую сторону — покажи рукой, сдвинь её'
      : 'Точка замерена на луче: сними замер (сотри число), покажи рукой сторону и введи снова';
    this.recount(() => { this.sc.coord(id, axis, (sign || 1) * v); });
  }
  /**
   * Снять замер (068): число по оси уходит, точка остаётся, где стоит, — теперь её держит поле, а рука снова может её
   * двигать по этой оси. Пересчёт — как после любого числа. Ответ — что не так.
   */
  unmeasure(id: string, axis: 0 | 1 | 2): string | void {
    if (this.measured(id, axis) === null) return;
    this.recount(() => { this.sc.meas = this.sc.meas.filter(m => !(m.kind === 'coord' && m.node === id && m.axis === axis)); });
  }
  /** Поменять замеры и пересчитать — один шаг отмены; сообщения пересчёта — в меню. edit вернула false — отказ. */
  recount(edit: () => boolean | void): boolean {
    let problems: string[] = [];
    const done = this.change(() => { if (edit() === false) return false; this.sc.syncCols(); const r = solve(this.sc); this.z.sc = r.scene; problems = r.report.problems; });
    if (problems.length) { const t = problems.join('; '); this.note(t[0]!.toUpperCase() + t.slice(1)); }
    return done;
  }
  /** Поменять вектор (длину, ось, «задаёт») и пересчитать; ось, переключённая в меню, — нажатая стрелка дальше (088). */
  setVector(id: string, p: { length?: number | null; axis?: 0 | 1 | 2; setter?: boolean }): string | void {
    const r: { err?: string } = {};
    if (p.axis !== undefined && this.tool === 'vector' && vecOf(this.sc, id)) this.vecAxis = p.axis;    // до пересчёта: он рисует стрелки
    this.recount(() => { r.err = patchVector(this.sc, id, p) || undefined; return !r.err; });
    return r.err;
  }
  /** «Задаёт» у вектора: задаёт — станет проверкой; проверка — станет задавать, если не замкнёт кольцо. */
  /**
   * Кнопка оси в меню вектора (089): другая ось — вектор её задаёт, если её никто не держит, иначе проверяет её; своя ось
   * ещё раз — задающий отпускает её (проверка), проверяющий берёт, если свободна.
   */
  pickAxis(id: string, a: 0 | 1 | 2): void {
    const m = vecOf(this.sc, id); if (!m) return;
    const can = vectorAxes(this.sc, id)[a]!, setter = m.length === null ? m.setter !== false : vectorState(this.sc, id).setter;
    if (m.axis !== a) { this.setVector(id, { axis: a, setter: can }); return; }
    if (setter) this.setVector(id, { setter: false }); else if (can) this.setVector(id, { setter: true });
    else this.note('Эту ось цели держит другой вектор или число — этот проверяет');
  }
  /**
   * «На ножку» (093): точка, подведённая вплотную к соседке, становится её точкой на ножке — едет за ней, свои числа
   * двигают только её, стену не держит (из точек грани уходит; с линии — линия под ней срастается).
   */
  glueStalk(): void {
    const o = this.stalkOffer; this.stalkOffer = null; if (!o || !this.sc.nodes.has(o.id) || !this.sc.nodes.has(o.to)) return;
    this.recount(() => {
      const sc = this.sc; for (const f of sc.faces.values()) f.inner = f.inner.filter(n => n !== o.id);
      leaveLine(sc, o.id); sc.stalks.set(o.id, o.to);                                          // со стены и с линии сходит
    });
    this.sel = new Set([`n:${o.id}`]); this.render();
  }
  /** Убрать вектор (091, было 002) — то же, что «Удалить» у выбранного вектора (095): уходит он и его пустые концы. */
  removeVector(id: string): void { this.sel = new Set([`v:${id}`]); this.deleteSelected(); }
  /**
   * Запрос (014): галочка «эту ось мерю я» у точек ids — одним жестом всем: у всех уже стоит — снять, иначе поставить.
   * Пересчёт его не читает; шаг отмены — как у любой правки.
   */
  toggleRequest(ids: string[], axis: 0 | 1 | 2): void {
    const pts = ids.filter(id => this.sc.nodes.has(id)); if (!pts.length) return;
    const on = !pts.every(id => this.sc.requested(id, axis));
    this.change(() => { for (const id of pts) this.sc.request(id, axis, on); });
  }
  /** Ждут замера (014): оси с запросом, у которых нет своего числа, — по порядку точек. */
  waiting(): { id: string; axis: 0 | 1 | 2 }[] {
    const out: { id: string; axis: 0 | 1 | 2 }[] = [];
    const byVec = (id: string, a: number) => this.sc.meas.some(m => m.kind === 'vector' && m.to === id && m.axis === a && m.length !== null);   // длина вектора — замер (100)
    for (const id of this.sc.req.keys()) for (const axis of [0, 1, 2] as const) if (this.sc.requested(id, axis) && this.measured(id, axis) === null && !byVec(id, axis)) out.push({ id, axis });
    return out;
  }
  /**
   * К следующей ждущей точке (после выбранной или той, к которой вела в прошлый раз, по кругу): выбрать её, курсор — в
   * первую ждущую ось. Кнопка видна, когда ничего не взято (100), — поэтому помнит, откуда продолжать.
   */
  waitFrom: string | null = null;
  nextWaiting(): void {
    this.numbers.commitPending();
    const w = this.waiting(); if (!w.length) { this.note('Всё запрошенное замерено'); this.render(); return; }
    const ids = [...new Set(w.map(x => x.id))], cur = this.selIds('n')[0] ?? this.waitFrom ?? undefined, order = [...this.sc.req.keys()];
    const after = cur ? ids.find(id => order.indexOf(id) > order.indexOf(cur)) : undefined, id = after ?? ids[0]!;
    this.sel = new Set([`n:${id}`]); this.notice = ''; this.waitFrom = id;
    this.render();                                                    // курсор — в её ждущей оси (121)
  }
  /** Замер точки по оси, если есть. */
  measured(id: string, axis: 0 | 1 | 2): number | null {
    const m = this.sc.meas.find(x => x.kind === 'coord' && x.node === id && x.axis === axis); return m && m.kind === 'coord' ? m.value : null;
  }

  /** Нажатый инструмент. */
  current(): Tool | null { return toolById(this.tool); }
  /** Нажать или отжать инструмент: цепочка и поле длины сбрасываются. */
  setTool(id: string | null, axis?: 0 | 1 | 2): void {
    if (this.sel.delete(LASER_KEY)) this.render();                     // инструмент — конец правки лазера (074), до прицела
    // стрелки вектора (088) — один инструмент, три оси: другая стрелка — та же кнопка с другой осью, не отжатие
    const same = this.tool === id && (axis === undefined || axis === this.vecAxis);
    if (id && this.tool !== id) this.sel.clear();                        // взял инструмент — сначала только его меню (100)
    this.tool = same ? null : id; if (axis !== undefined) this.vecAxis = axis; this.chain = null; this.held.clear(); this.snap = null; this.aim = null; this.unref(); this.notice = ''; this.edit.close();
    this.current()?.activate?.(this); this.render();
  }

  /** Начало цепочки, пока первого отрезка нет (кольцо): его можно поправить — нажать на кольцо и повести (решение 052). */
  chainStart(): V3 | null {
    const ch = this.chain; if (!ch || ch.count) return null;
    return ch.node && this.sc.nodes.has(ch.node) ? toView(this.frame(), this.sc.p(ch.node)) : ch.q;
  }
  /**
   * Ровная стена на плане (решение 052): угол — вертикальное ребро. Для узла низа или верха ровной змейки — узлы над
   * или под ним; тянешь угол на плане — едут вместе, стена остаётся ровной.
   */
  wallPairs(id: string): string[] {
    const out: string[] = [];
    for (const w of this.z.walls) w.bottom.forEach((b, i) => { const t = w.top[i]; if (b === id && t) out.push(t); if (t === id) out.push(b); });
    return [...new Set(out)].filter(x => x !== id);
  }
  endChain(): void { this.chain = null; this.retarget = null; this.held.clear(); this.aim = null; this.snap = null; if (this.edit.key === 'len') this.edit.close(); this.render(); }
  /**
   * Последний шаг поправляется (052) и у вектора: пока «Вектор» нажат и вектор выбран, его конец — прицел (кольцо). Повёл
   * — цепочка снова от источника, цель встанет заново (`retarget`); точка, что была целью и осталась пустой, уходит.
   */
  vectorEnd(): { id: string; at: V3 } | null {
    if (this.tool !== 'vector' || this.chain) return null;
    const v = selVector(this); return v && this.sc.nodes.has(v.to) ? { id: v.id, at: toView(this.frame(), this.sc.p(v.to)) } : null;
  }
  beginRetarget(id: string): void {
    const v = vecOf(this.sc, id); if (!v) return;
    this.chain = { node: v.from, q: toView(this.frame(), this.sc.p(v.from)), on: [], first: v.from, count: 1, lines: [] }; this.retarget = id; this.held.clear();
  }
  /** Пустая точка образмерки (ничего своего, `own`) уходит — от вектора: убрали его или увели конец (091, 095). Ответ — ушла. */
  dropEmpty(id: string): boolean { return this.sc.nodes.has(id) && !this.sc.own(id) && removePoint(this.sc, id); }

  /** Начало цепочки: выбор сбрасывается — дальше выбрано то, что рисуешь. */
  startChain(s: Snap): void {
    this.chain = { node: s.node ?? null, q: s.q, on: s.lines, first: s.node ?? null, count: 0, lines: [] }; this.held.clear(); this.aim = null;
    this.sel = new Set(); this.render();
  }
  selIds(kind: 'n' | 'l' | 'f'): string[] {
    return [...this.sel].filter(k => k[0] === kind).map(k => k.slice(2)).filter(id => (kind === 'n' ? this.sc.nodes : kind === 'l' ? this.sc.lines : this.sc.faces).has(id));
  }
  /**
   * Числа шага (решение 055, как набранное с замком в AutoCAD): набранное держит следующую точку, указатель — мышь или
   * палец, рядом или далеко — показывает только то, что не набрано. Длина: точка на этом расстоянии от последней в
   * сторону, куда показывает указатель (со всеми его прилипаниями). null — направления нет (указатель на последней точке).
   */
  hold(key: string, v: number): string | void {
    if (v <= 0) return 'Длина больше нуля';
    this.held.set(key, v);
  }
  heldAt(s: Snap | null): Snap | null {
    const L = this.held.get('len'); if (!s || !this.chain || L === undefined) return s;
    const from = this.chainFrom(), d = sub(s.q, from); if (norm(d) < 1e-6) return null;
    return { q: add(from, scale(unit(d), L)), kind: 'held', aim: s.q, ...(s.axis !== undefined ? { axis: s.axis } : {}), ...(s.guides ? { guides: s.guides } : {}) };
  }
  /** Следующая точка шага под указателем: прилипание (snapAt), затем числа шага. */
  stepAt(x: number, y: number): Snap | null {
    const s = this.heldAt(this.snapAt(x, y));
    if (!s && this.held.size) this.note('Покажи, куда идёт отрезок: дальше от последней точки');
    return s;
  }
  /** Enter по числу шага: точка встаёт там, куда показывает указатель сейчас; не показал — просьба показать. */
  placeStep(): boolean {
    const s = this.heldAt(this.snap ?? (this.aim ? { q: this.aim, kind: 'free' } : null));
    if (!this.chain || !s) { this.note('Покажи, куда идёт отрезок, — касанием или курсором: точка встанет на набранной длине'); return false; }
    this.current()?.at(this, s); return true;
  }
  /** Шаг сделан: цепочка идёт дальше (или кончилась), числа шага отпускают — следующий шаг свой. */
  nextStep(ch: App['chain']): void { this.chain = ch; this.held.clear(); if (this.edit.key && this.numbers.field(this.edit.key)?.step) this.edit.close(); }   // число шага — снова пустое
  chainFrom(): V3 { const ch = this.chain!; return ch.node ? toView(this.frame(), this.sc.p(ch.node)) : ch.q; }
  /**
   * Всё под курсором по порядку (pickList): ноль не выбирается (неподвижный знак), но конец выбранной линии в нём — ручка;
   * own — части выбранного первыми (для перетаскивания ручек).
   */
  hits(x: number, y: number, own: boolean): Hit[] {
    const B = this.B();
    const list = pickList(this.cam, B, this.pts(), this.segs(), this.polys(), x, y, { nodePx: this.hitPx(appCfg.pickNodePx), linePx: this.hitPx(appCfg.pickLinePx), prefer: own ? this.parts() : undefined, cut: this.cutDepth(B) });
    // образмерка (030, 066): берутся точки — их числа — и плоскость, стена целиком, чтобы открыть на неё «Орто»; контур
    // не правится, линии и лазер не берутся
    if (!this.arch) {
      // вертикаль видна торцом (вид сверху) — под пальцем она вся: она первой, её точки — следующими касаниями
      const ch = colAt(this, x, y), col: Hit[] = ch ? [{ kind: 'column', id: ch.col }] : [], nodes = list.filter(h => h.kind === 'node'), faces = list.filter(h => h.kind === 'face');
      return ch?.stack ? [...col, ...nodes, ...this.vectorHits(x, y), ...faces] : [...nodes, ...this.vectorHits(x, y), ...col, ...faces];
    }
    return this.laserAt(x, y) ? [{ kind: 'laser', id: 'laser' }, ...list] : list;
  }
  /** Векторы под курсором (образмерка): как нарисованы (и на рожках, 101) и по подписи (121); вектор во всю вертикаль — «g:»; ближние на экране — первыми. */
  vectorHits(x: number, y: number): Hit[] {
    const B = this.B(), r = this.hitPx(appCfg.pickLinePx), out: { v: { id: string; key?: string }; d: number }[] = [];
    for (const v of this.vectorsDraw()) {
      const a = project(this.cam, B, v.a), b = project(this.cam, B, v.b); if (a.z <= NEAR_MM || b.z <= NEAR_MM) continue;
      const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy, t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L2)) : 0;
      const L = this.vlabels.get(v.key ?? `v:${v.id}`), inL = !!L && x >= L.x0 && x <= L.x1 && y >= L.y0 && y <= L.y1;
      const d = inL ? 0 : Math.hypot(x - a.x - t * vx, y - a.y - t * vy); if (d <= r) out.push({ v, d });
    }
    return out.sort((p, q) => p.d - q.d).map(({ v }) => (v.key?.startsWith('g:') ? { kind: 'group', id: v.id } : { kind: 'vector', id: v.id }));
  }
  /** Векторы для рисования: откуда, куда (координаты вида), ось, задаёт ли, длина. */
  vectorsDraw(): { id: string; a: V3; b: V3; fa?: V3; fb?: V3; key?: string; lines?: (number | null)[]; axis: 0 | 1 | 2; setter: boolean; length: number | null; actual: number; bad: boolean }[] {
    const f = this.frame(), set = new Set(solvePlan(this.sc).setters);
    return this.sc.meas.flatMap(m => {
      if (m.kind !== 'vector' || m.grp || m.id === this.retarget || !this.sc.nodes.has(m.from) || !this.sc.nodes.has(m.to)) return [];   // во всю вертикаль — одним (100)
      const actual = norm(sub(this.sc.p(m.to), this.sc.p(m.from))), setter = m.length !== null && set.has(m.id);
      // задающий, а длина не вышла — не дотянулся (заданные числа не пускают): красный (088)
      const A = toView(f, this.sc.p(m.from)), Z = toView(f, this.sc.p(m.to)), o = offView(f, this.sc.p(m.from), m.off);   // на рожках (101)
      return [{ id: m.id, a: add(A, o), b: add(Z, o), ...(m.off ? { fa: A, fb: Z } : {}), axis: m.axis, setter, length: m.length, actual, bad: setter && Math.abs(actual - m.length!) > SAME_MM }];
    }).concat(vcolDraw(this));
  }

  /**
   * Точка на линии (решения 056, 064): двойное касание по линии без инструмента. Встаёт под касанием на линии; линия
   * вдоль оси мира — её координата по шагу сетки, как у любой точки. Грани с этим ребром получают точку, точка держится
   * за линию. Низ или верх ровной стены на плане — новый угол ребром (низ и верх), стена остаётся ровной; на других
   * видах — точка на кромке, стена тоже ровная (потянул точку с кромки — стена становится линиями и гранями, 052). Новая
   * точка выбрана — её сразу можно тянуть. Ответ — точка встала.
   */
  /**
   * Линия под касанием и место на ней (координаты вида): ближайшее к лучу под касанием (и в перспективе), по шагу сетки
   * вдоль осевой линии. По точке — null (точка уже есть). Линии берутся и в образмерке (там их не выбирают, 086).
   */
  lineUnder(x: number, y: number): { lid: string; q: V3 } | null {
    const B = this.B(), hits = pickList(this.cam, B, this.pts(), this.segs(), this.polys(), x, y, { nodePx: this.hitPx(appCfg.pickNodePx), linePx: this.hitPx(appCfg.pickLinePx), cut: this.cutDepth(B) });
    if (hits[0]?.kind === 'node') return null;
    const lines = hits.filter(h => h.kind === 'line').map(h => h.id);
    const lid = lines.find(id => this.sel.has(`l:${id}`)) ?? lines[0]; if (!lid) return null;
    const f = this.frame(), l = this.sc.lines.get(lid)!, A = toView(f, this.sc.p(l.a)), Z = toView(f, this.sc.p(l.b));
    const t = alongRay(this.cam, B, x, y, A, sub(Z, A)); if (t === null) return null;   // линия вдоль взгляда — точки на ней не показать
    let q = add(A, scale(sub(Z, A), Math.max(0, Math.min(1, t))));
    const d = sub(Z, A), k = [0, 1, 2].find(i => Math.abs(d[i]!) > norm(d) * (1 - 1e-6));
    if (k !== undefined) { const st = this.step(), v = Math.round(q[k]! / st) * st; if ((v - A[k]!) * (v - Z[k]!) < 0) { q = [...q] as V3; q[k] = v; } }
    return { lid, q };
  }
  /**
   * Место точки образмерки под касанием (087, как у цели вектора, 017): прилипание — точка, линия, стена; линия с другой
   * глубины (видна проекцией) — место на самой линии. null — ни на чём.
   */
  placeOf(x: number, y: number): Snap | null {
    const s = this.snapAt(x, y);
    if (s && (s.node || s.lines?.length || (s.kind === 'proj' && s.of) || this.onFace(s.q))) return s;
    const u = this.lineUnder(x, y); return u ? { q: u.q, lines: [u.lid], kind: 'line' } : null;
  }
  insertPoint(x: number, y: number): boolean {
    const u = this.lineUnder(x, y); if (!u) return false;
    const lid = u.lid, q = u.q;
    let nid: string | null = null;
    const done = this.change(() => { nid = this.splitAt(lid, q); return !!nid; });
    if (!done || !nid || !this.sc.nodes.has(nid)) return false;
    this.sel = new Set([`n:${nid}`]); this.notice = ''; this.render(); return true;
  }
  /**
   * Перспектива в 3D (057): угол обзора в градусах, 0 — без перспективы; запоминается. В 3D меняется сразу, середина
   * выбранного (или чертежа) стоит на экране на месте.
   */
  setFov(v: number): string | void {
    if (v < 0 || v > 120) return 'Перспектива — от 0 до 120°';
    this.fov3d = v; try { localStorage.setItem(FOV_KEY, String(v)); } catch { /* не запомнится — не беда */ }
    if (!this.look && !this.anim) { const B = this.B(); regauge(this.cam, B, dot(this.views.pivot(), B.f)); this.cam.fov = (v * Math.PI) / 180; }
    this.render();
  }
  /** Где на экране точка вида (для проверок в браузере): с перспективой, как её рисует render. */
  screenOf(q: V3): [number, number] { const p = project(this.cam, this.B(), q); return [p.x, p.y]; }
  /** Рамка выбора по экранным точкам (snap.ts, boxPick). */
  boxHits(x0: number, y0: number, x1: number, y1: number): Hit[] {
    // в образмерке рамка берёт поставленные точки (запросы одним жестом многим, 072): точки образмерки и узлы, у которых
    // есть своё (число, запрос, вектор); углы чертежа без своего, стены и лазер — нет (102)
    if (!this.arch) return boxPick(this.cam, this.B(), [], [], x0, y0, x1, y1, this.pts().filter(p => !!carrierOf(this.sc, p.id) || this.sc.own(p.id)));
    const free = this.pts().filter(p => this.orphan(p.id));                  // свободные точки рамка тоже берёт (069)
    return boxPick(this.cam, this.B(), this.segs(), this.polys(), x0, y0, x1, y1, free);
  }
  /** Что под курсором: первое из списка, части выбранного — первыми. */
  pickAt(x: number, y: number): Hit | null { return this.hits(x, y, true)[0] ?? null; }
  /**
   * Касание для выбора: первое под курсором (части выбранного — первыми); ещё раз в то же место — следующее по порядку
   * (что лежит под ним), по кругу.
   */
  clickPick(x: number, y: number): Hit | null {
    const list = this.hits(x, y, false), key = hitKey, c = this.cycle;
    // «то же место» — в экранных пунктах: пальцем 10, мышью 4 (на телефоне раскладка уменьшена — в её точках больше);
    // взятое прошлым касанием всё ещё выбрано и лежит здесь — берётся следующее за ним
    const near = !!c && this.sel.has(c.got) && Math.hypot(c.x - x, c.y - y) <= (this.touch ? 10 / this.screenK() : 4);
    const j = near ? list.findIndex(h => key(h) === c!.got) : -1, first = this.pickAt(x, y);
    const i = j >= 0 ? (j + 1) % list.length : Math.max(0, list.findIndex(h => first && key(h) === key(first)));
    const got = list[i]; this.cycle = got ? { x, y, i, n: list.length, got: key(got) } : null; return got ?? null;
  }
  /** Перебор под курсором для меню: что взято по счёту и сколько всего — пока выбрано ровно взятое касанием. */
  cycleInfo(): { i: number; n: number } | null {
    const c = this.cycle; return c && c.n > 1 && this.sel.size === 1 && this.sel.has(c.got) && !this.tool ? { i: c.i, n: c.n } : null;
  }
  /** Ровная стена, которой принадлежит грань. */
  wallOfFace(fid: string): WallRec | undefined { return this.z.walls.find(w => w.faces.includes(fid)); }
  /** Выбраны только линии: что из них затянется (плоские ячейки) и не выбран ли один контур, лежащий не в плоскости. */
  selCells(): { cells: string[][]; bent: boolean } {
    if (!this.sel.size || [...this.sel].some(k => !k.startsWith('l:'))) return { cells: [], bent: false };
    const ls = [...this.sel].map(k => k.slice(2)), loop = loopOf(this.sc, ls);
    return { cells: flatCells(this.sc, ls), bent: !!loop && flatness(loop.map(id => this.sc.p(id))) > SAME_MM };
  }

  /** Есть что удалить: в архитектуре — что-то выбрано, кроме лазера; в образмерке — векторы, точки образмерки, своё у узлов. */
  deletable(): boolean {
    if (!this.arch) return [...this.sel].some(k => (k.startsWith('v:') || k.startsWith('c:') || k.startsWith('g:')) && this.exists(k)) || this.selIds('n').some(id => !!carrierOf(this.sc, id) || this.sc.own(id));
    return [...this.sel].some(k => this.exists(k) && k !== LASER_KEY);
  }

  /**
   * Удалить (069). В архитектуре — выбранное и то, что на нём висело (концы ушедших линий без линий и граней), вместе с
   * их замерами: в меню сказано, сколько замеров ушло, Ctrl+Z вернёт. В образмерке чертёж не трогается (094): точка
   * образмерки уходит целиком — с числами, запросами и векторами (на прямой — прямая срастается); с узла чертежа (угол,
   * конец линии) снимается всё замерное — числа, запросы, векторы; выбранный вектор уходит. Пересчёт — один шаг отмены.
   */
  deleteSelected(): void {
    if (!this.sel.size) return;
    if (!this.arch) {
      const sc = this.sc, gs = [...this.sel].filter(k => k.startsWith('g:') && this.exists(k)).map(k => sc.vcols.get(k.slice(2))!);
      // вектор во всю вертикаль (100) — его пары; вертикаль — её точки (099)
      const vs = [...[...this.sel].filter(k => k.startsWith('v:') && this.exists(k)).map(k => k.slice(2)), ...gs.flatMap(g => g.pairs)];
      const cs = [...this.sel].filter(k => k.startsWith('c:') && this.exists(k)).map(k => k.slice(2));
      const ps = [...new Set([...this.selIds('n'), ...cs.flatMap(c => sc.cols.get(c)!.pts)].filter(id => sc.nodes.has(id)))];
      // пары во всю вертикаль, что уходят (выбранный вектор, ушедшая точка-источник): их ответные — по общему правилу (104)
      const gone = sc.meas.flatMap(m => (m.kind === 'vector' && m.grp && (vs.includes(m.id) || ps.includes(m.from)) && !ps.includes(m.to) ? [{ to: m.to, axis: m.axis }] : []));
      const own = ps.filter(id => !!carrierOf(sc, id)), rest = ps.filter(id => !own.includes(id));          // точки образмерки и узлы чертежа (098)
      const has = (m: Meas) => vs.includes(m.id) || (m.kind === 'coord' ? ps.includes(m.node) : ps.includes(m.from) || ps.includes(m.to));
      const nm = sc.meas.filter(has).length, nr = rest.filter(id => sc.req.has(id)).length, nv = sc.meas.filter(m => m.kind === 'vector' && has(m)).length;
      // концы уходящих векторов, в которых ничего своего (ни чисел, ни запроса, ни другого вектора), уходят с ними (091, 095)
      const ends = [...new Set(sc.meas.filter(m => m.kind === 'vector' && !m.grp && has(m)).flatMap(m => (m.kind === 'vector' ? [m.from, m.to] : [])))].filter(n => !ps.includes(n));
      let dropped = 0;
      if (!own.length && !nm && !nr && !cs.length && !gs.length) { this.note(ps.length ? 'У выбранного ни чисел, ни запросов; чертёж удаляется в «Архитектуре»' : 'В образмерке «Удалить» — точки и векторы; чертёж удаляется в «Архитектуре»'); return; }
      this.sel.clear(); this.notice = '';
      this.recount(() => {
        sc.meas = sc.meas.filter(m => !has(m)); for (const id of rest) sc.req.delete(id);
        for (const id of own) removePoint(sc, id);
        for (const c of cs) sc.cols.delete(c);
        for (const g of gs) sc.vcols.delete(g.id);
        for (const t of gone) if (releaseTarget(sc, t.to, t.axis)) dropped++;
        for (const id of ends) if (this.dropEmpty(id)) dropped++;
      });
      const np = own.length + dropped, said = [np ? `точек ${np}` : '', nv ? `векторов ${nv}` : '', nm - nv > 0 ? `замеров ${nm - nv}` : '', nr ? `запросов ${nr}` : ''].filter(Boolean).join(', ');
      if (!this.notice) this.note(`Удалено: ${said}. Ctrl+Z — вернуть`);
      return;
    }
    if (this.sel.size === 1 && this.sel.has(LASER_KEY)) { this.note('Лазер не удаляется: от него меряется всё'); return; }
    const reasons: string[] = [], m0 = this.sc.meas.length;
    this.change(() => {
      const lines0 = [...this.sc.lines.values()].map(l => ({ ...l })), faces0 = [...this.sc.faces.values()].map(f => ({ id: f.id, loop: [...f.loop] }));
      for (const k of this.sel) if (k.startsWith('f:')) deleteFace(this.sc, k.slice(2));       // грань уходит, линии остаются
      for (const k of this.sel) if (k.startsWith('l:') && this.sc.lines.has(k.slice(2))) deleteLine(this.sc, k.slice(2));   // граница внутри плоскости — грани слились (061)
      for (const k of this.sel) if (k.startsWith('n:') && this.sc.nodes.has(k.slice(2))) { const r = deleteNode(this.sc, k.slice(2)); if (!r.ok && r.reason) reasons.push(r.reason); }
      // что висело на ушедшем: конец линии или угол грани без линий и граней — уходит; узел, что только делил прямую, — срастается
      const gone = [...lines0.filter(l => !this.sc.lines.has(l.id)).flatMap(l => [l.a, l.b]), ...faces0.filter(f => !this.sc.faces.has(f.id)).flatMap(f => f.loop)];
      for (const id of new Set(gone)) if (this.orphan(id)) deleteNode(this.sc, id);
      for (const l of lines0) if (!this.sc.lines.has(l.id)) for (const n of [l.a, l.b]) healNode(this.sc, n);
    });
    this.sel.clear();
    const lost = m0 - this.sc.meas.length, say: string[] = [...new Set(reasons)].map(r => `Не удалено: ${r}`);
    if (lost > 0) say.push(`Вместе с удалённым ушли замеры: ${lost}. Ctrl+Z — вернуть`);
    if (say.length) this.note(say.join('; '));
    this.render();
  }
  /** Узел ничего не держит: ни линий, ни граней, ни объекта — висел на удалённом или поставлен вектором (точка образмерки). */
  orphan(id: string): boolean { const c = carrierOf(this.sc, id); return !!c && c.on !== 'line'; }   // носитель — не линия (098)

  note(t: string): void { this.notice = t; this.panel.renderMenu(); }

  /** Архитектура или образмерка (020): выбор снимается, инструмент чужого режима отжимается, начатое кончается. */
  setArch(on: boolean): void {
    if (this.tool) this.setTool(null);
    this.arch = on; this.sel.clear(); this.chain = null; this.held.clear(); this.snap = null; this.cycle = null; this.notice = ''; this.edit.close(); this.render();
  }

  /**
   * Лазер на экране (research/016-laser): перекрестие, корпус и лампы в координатах вида — в настоящем размере, как всё
   * остальное (отдалился — прибор мельче; найти и взять его можно по фонарикам и перекрестию).
   */
  laserShape(): { at: V3; box: V3[]; lamps: V3[] } {
    const f = this.frame(), g = laserGeom(this.sc), v = (p: V3) => toView(f, p);
    return { at: v([0, 0, 0]), box: g.box.map(v), lamps: g.lamps.map(v) };
  }
  /** Касание по лазеру: по корпусу (как он виден) или по перекрестию. */
  laserAt(x: number, y: number): boolean {
    const B = this.B(), sh = this.laserShape(), P = (v: V3) => project(this.cam, B, v), c = P(sh.at);
    if (c.z > NEAR_MM && Math.hypot(c.x - x, c.y - y) <= this.hitPx(appCfg.pickNodePx)) return true;
    return BOX_FACES.some(ix => { const ps = ix.map(i => P(sh.box[i]!)); return ps.every(p => p.z > NEAR_MM) && inPolygon([x, y], ps.map(p => [p.x, p.y])); });
  }
  /**
   * Луч, за который можно взять выбранный лазер, чтобы повернуть (автор, 2026-12-09: на виде сверху — за синюю или
   * зелёную полосу): касание рядом со следом луча, дальше корпуса. null — не за луч.
   */
  beamAt(x: number, y: number): 0 | 1 | null {
    if (!this.sel.has(LASER_KEY) || !isPlan(this.look)) return null;
    const B = this.B(), f = this.frame(), sh = this.laserShape(), c = project(this.cam, B, sh.at);
    const body = Math.max(...sh.box.map(v => { const p = project(this.cam, B, v); return Math.hypot(p.x - c.x, p.y - c.y); }));
    if (Math.hypot(x - c.x, y - c.y) <= body + 4) return null;
    for (const beam of [0, 1] as const) {
      const e: V3 = [0, 0, 0]; e[beam] = 1; const n: V3 = [dot(e, f.x), dot(e, f.y), dot(e, f.z)];
      if (screenDist(this.cam, B, x, y, sh.at, cross(n, B.f)) <= this.hitPx(appCfg.beamPickPx)) return beam;
    }
    return null;
  }
  /** Лазер для рисования: прибор, оси лучей в виде, отпечатки лучей по граням, выбран ли. */
  laserDraw(): LaserDraw {
    const f = this.frame(), axis = (i: number): V3 => { const e: V3 = [0, 0, 0]; e[i] = 1; return [dot(e, f.x), dot(e, f.y), dot(e, f.z)]; };
    return { ...this.laserShape(), normals: [axis(0), axis(1), axis(2)], prints: this.prints(), sel: this.sel.has(LASER_KEY) };
  }
  /**
   * Отпечатки лучей в координатах вида, по граням; на полу чертежа — под ключом FLOOR_PRINTS. Считаются заново, только
   * когда поменялся чертёж или лазер.
   */
  private printsMemo: { key: string; by: Map<string, { beam: number; a: V3; b: V3 }[]> } | null = null;
  prints(): Map<string, { beam: number; a: V3; b: V3 }[]> {
    const sc = this.sc; let key = `${sc.laser.turn}:${sc.zero?.angle}`;
    for (const n of sc.nodes.values()) key += `;${n.p[0]},${n.p[1]},${n.p[2]}`;
    for (const fc of sc.faces.values()) key += `|${fc.loop.join()}/${fc.inner.join()}`;
    for (const l of sc.lines.values()) key += `-${l.a},${l.b}`;
    if (this.printsMemo?.key === key) return this.printsMemo.by;
    const f = this.frame(), by = new Map<string, { beam: number; a: V3; b: V3 }[]>(), floor = this.floorRect();
    for (const p of beamPrints(sc, undefined, floor ? [{ id: FLOOR_PRINTS, P: floor }] : [])) {
      const l = by.get(p.face) ?? []; l.push({ beam: p.beam, a: toView(f, p.a), b: toView(f, p.b) }); by.set(p.face, l);
    }
    this.printsMemo = { key, by }; return by;
  }
  /**
   * Пол чертежа там, где нарисовано (автор, 2026-12-18: лучи на полу): прямоугольник на уровне нуля по габариту
   * нарисованного вместе с лазером, в системе лазера. Луч ложится на него, как на грань, и стены его заслоняют — за
   * стеной на полу луча нет. Нарисованного нет — нет и пола.
   */
  floorRect(): V3[] | null {
    const f = this.frame(), ids = new Set<string>(); for (const l of this.sc.lines.values()) { ids.add(l.a); ids.add(l.b); }
    if (!ids.size) return null;
    const qs = [...ids].map(id => toView(f, this.sc.p(id))); qs.push(toView(f, [0, 0, 0]));
    const xs = qs.map(q => q[0]), ys = qs.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (x1 - x0 < 1 || y1 - y0 < 1) return null;
    return ([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]] as V3[]).map(q => fromView(f, q));
  }
  /**
   * Лазер — инструмент (решение 074): пока выбран — правится (двигаешь, поворачиваешь), вид держит чертёж. Снят выбор
   * любым путём («Закончить», касание пустого места, другой выбор, инструмент, режим) — закончен: вид ровно по лучам,
   * экран снова совпадает с системой лазера, лазер — в середине экрана. Это ловит render (laserLive), один шаг отмены.
   * Смотреть вокруг (повернуть, сдвинуть, приблизить) правку не кончает.
   */
  laserDone(): void { this.sel.delete(LASER_KEY); this.render(); }
  private laserLive = false;
  private squareView(): void {
    const sc = this.sc; if (!sc.zero || Math.abs(sc.zero.angle) < 1e-12) return;
    this.hist.push(zoneToText(this.z)); sc.zero = { at: sc.zero.at, angle: 0 }; this.save();
    const c = project(this.cam, this.B(), toView(this.frame(), [0, 0, 0]));
    this.cam.cx += this.w / 2 - c.x; this.cam.cy += this.h / 2 - c.y;
  }
  /** Как стоит лазер — для меню (только сведения): высота установки (горизонт над полом чертежа, мм) и поворот прибора (градусы). */
  laserInfo(): { h: number; deg: number } {
    const p = laserPose(this.sc); let d = (p.psi * 180) / Math.PI; d = ((((d + 180) % 360) + 360) % 360) - 180;
    return { h: p.at[2], deg: Math.abs(d) < 1e-9 ? 0 : d };
  }

  dxf(): void {
    const { text } = exportDxf3d(this.sc);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/dxf' })); a.download = 'laser-survey.dxf'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** Размер окна поменялся (окно, поворот планшета): середина экрана остаётся над тем же местом чертежа. */
  resize(): void {
    const r = this.root.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
    if (this.w && this.h) { this.cam.cx += (r.width - this.w) / 2; this.cam.cy += (r.height - this.h) / 2; }
    const a = this.views.area(); this.cam.px = a.x + a.w / 2; this.cam.py = a.y + a.h / 2; this.cam.pw = a.w / 2;   // глаз — в середину места под чертёж
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(): void {
    const live = this.sel.has(LASER_KEY); if (this.laserLive && !live) this.squareView(); this.laserLive = live;
    if (this.edit.key && !this.numbers.field(this.edit.key)) this.edit.close();         // выбор сменился — поля больше нет
    if (!this.edit.key && !this.calc.on) this.numbers.autoFocus();                     // курсор виден всегда, когда есть куда вводить
    const B = this.B(); const f = this.frame();
    const snap = this.chain ? this.heldAt(this.snap) : this.snap;                // набранное держит шаг — видно сразу
    const from = this.chain && snap ? this.chainFrom() : null;
    const workD = this.workDepth(B);
    const g = this.input.gesture, prev = (g?.kind === 'node' && g.started) || (g?.kind === 'slide' && g.moved) ? g.from! : from;   // от чего мерить ось и ортогональ
    draw(this.ctx, { sc: this.sc, frame: f, cam: this.cam, B, c: this.colors, w: this.w, h: this.h, ortho: !!this.look, sel: this.sel, workD, snap, from, prev, laser: this.laserDraw(),
      refs: this.tool || (g?.kind === 'node' && g.started) ? this.refs.filter(id => this.sc.nodes.has(id)).map(id => toView(f, this.sc.p(id))) : [],
      refLines: this.tool || (g?.kind === 'node' && g.started) ? this.refLines.flatMap(id => { const l = this.sc.lines.get(id); return l ? [[toView(f, this.sc.p(l.a)), toView(f, this.sc.p(l.b))] as [V3, V3]] : []; }) : [],
      vectors: this.vectorsDraw(), labels: (this.vlabels = new Map()), rubberAxis: this.tool === 'vector' && this.chain && snap ? this.vecAxis : undefined,
      touch: this.vectorTouch(),
      start: this.chainStart() ?? this.vectorEnd()?.at ?? null, cut: this.cutDepth(B), box: this.input.box, grips: !this.arch || (this.tool && !this.chain) ? new Set() : this.parts().nodes, step: this.step(), mark: this.touch ? Math.max(1, 1.1 / this.screenK()) : 1 });
    this.panel.renderTop(); this.panel.renderMenu();
  }

  // для проверок в браузере и прежних вызовов: виды — через views
  show(axis: keyof typeof AXES): void { this.views.show(axis); }
  go(v: View | null): void { this.views.go(v); }
  go3d(): void { this.views.go3d(); }
  ortho(): void { this.views.ortho(); }
  pivot(): V3 { return this.views.pivot(); }
  finishAnim(): void { this.views.finishAnim(); }
}
