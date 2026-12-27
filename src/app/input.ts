// Ввод: мышь, касание, колесо, клавиши, кнопки меню. Жесты — одна схема для мыши и пальца (см. down).
import appCfg from '../config/app.json' with { type: 'json' };
import { carrierOf, mergeNodes, detachNode } from '../engine/edit.ts';
import { offView, saveVert } from './column.ts';
import { horizonAboveFoot, laserPose, placeLaser } from '../engine/laser.ts';
import { faceFrame, inPolygon, SAME_MM, to2, type Face } from '../engine/scene.ts';
import { solve } from '../engine/solve.ts';
import { add, dist, dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';
import { fromView, toView } from '../engine/view.ts';
import type { App } from './app.ts';
import { angleDiff, isPlan, project, regauge, wheelPx, wheelZooms, zoomAt } from './camera.ts';
import { followOf } from '../engine/solve.ts';
import { releaseIfLeft, releaseOutside, seat, seatsOnFaces, wallSeats, zoneToText, type Seat } from './doc.ts';
import { alongRay, hitKey, LASER_KEY, rayPlane } from './snap.ts';
import { fillLoop } from './tools/ops.ts';
import { vectorInto } from './tools/vector.ts';
import { surfaceTest } from '../engine/surface.ts';

export class Input {
  constructor(private app: App) {}

  ptrs = new Map<number, { x: number; y: number }>();
  /** Рамка выбора, пока её тянут (экранные точки). */
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  gesture: { kind: 'pan' | 'orbit' | 'node' | 'press' | 'pinch' | 'box' | 'start' | 'vend' | 'laser' | 'turn' | 'slide' | 'voff'; x0?: number; y0?: number; pairs?: string[]; seats?: Seat[]; follow?: () => void; was?: Map<string, number>; loose?: Set<string>; held?: boolean; shift?: boolean; x: number; y: number; id?: string; d0?: number; moved: boolean; before?: string; mid?: { x: number; y: number }; pivot?: V3;
    /** Перетаскивание точки: ручка выбранного или сама точка; откуда; начато ли; на какой узел бросаем, на какие линии. */
    grip?: boolean; from?: V3; started?: boolean; onto?: string; on?: string[];
    /** Лазер: поворот прибора в начале, угол касания вокруг перекрестия, направления, к которым липнет поворот; где на экране перекрестие от касания. */
    psi?: number; a0?: number; dirs?: number[]; ox?: number; oy?: number;
    /** Вектор на рожках (101): вектор во всю вертикаль ли; сдвиг в начале (система лазера); его концы на экране. */
    grp?: boolean; off0?: V3; foot?: V3 } | null = null;

  /** Прошлое касание для выбора: где и когда — второе подряд в то же место — двойное. */
  lastTap: { x: number; y: number; t: number } | null = null;

  bind(): void {
    const cv = this.app.canvas;
    // размер области чертежа поменялся (окно, поворот, строка состояния) — холст тот же по размеру, иначе точки не под
    // пальцем и круги сплюснуты; событие окна на экране «Домой» iPhone приходит раньше новой раскладки — смотрим на саму область
    const fit = () => { this.app.resize(); this.app.render(); };
    addEventListener('resize', fit); new ResizeObserver(fit).observe(this.app.root);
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
    // клавиши калькулятора — по нажатию, как на настоящем: меню перерисовывается после каждой (и ещё раз, когда гаснет
    // подсветка), и «клик» — отпустил на той же кнопке — терялся, если её успели заменить, пока палец на ней: быстрые
    // цифры пропадали. Остальные кнопки меню — по клику
    this.app.menu.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b?.closest('#keys')) this.act(b); });
    this.app.menu.addEventListener('pointerdown', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('#keys button'); if (!b || e.button > 0) return;
      b.classList.add('down'); this.act(b);                         // видна нажатой, пока держишь палец
    });
    // список объектов и зон (шаг Б): имя правится в строке — запись по уходу из неё или Enter; файл — выбором файла
    this.app.menu.addEventListener('change', e => {
      const t = e.target as HTMLInputElement, r = t.dataset.rename;
      if (r) void this.app.rename(r[0] as 'o' | 'z', r.slice(2), t.value);
      else if (t.id === 'openFile' && t.files?.[0]) void t.files[0].text().then(x => this.app.openFile(x));
    });
  }

  act(b: HTMLElement | null): void {
    if (!b) return; const a = b.dataset.act;
    if (a === 'arch') this.app.setArch(!this.app.arch);
    else if (a === 'tool') this.app.setTool(b.dataset.tool!, b.dataset.axis === undefined ? undefined : (Number(b.dataset.axis) as 0 | 1 | 2));
    else if (a === 'view3d') this.app.views.go3d();
    else if (a === 'ortho') this.app.views.ortho();
    else if (a === 'focus') this.app.numbers.focusField(b.dataset.key!);
    else if (a === 'req') { this.app.numbers.commitPending(); const c = this.app.selCol(); this.app.toggleRequest(c ? this.app.sc.cols.get(c)!.pts : this.app.selIds('n'), Number(b.dataset.axis) as 0 | 1 | 2); }   // у вертикали — всей (099)
    else if (a === 'gaxis' || a === 'greq' || a === 'gdel') {          // вектор во всю вертикаль (100)
      this.app.numbers.commitPending(); const gid = [...this.app.sel].find(x => x.startsWith('g:'))?.slice(2); if (!gid) return;
      if (a === 'gaxis') this.app.setVColAxis(gid, Number(b.dataset.axis) as 0 | 1 | 2);
      else if (a === 'gdel') { this.app.sel = new Set([`g:${gid}`]); this.app.deleteSelected(); }
      else { const m = this.app.sc.meas.find(x => x.id === b.dataset.id); if (m && m.kind === 'vector') this.app.toggleRequest([m.to], m.axis); }
    }
    else if (a === 'vert') { this.app.vert.on = !this.app.vert.on; saveVert(this.app.vert); this.app.render(); }
    else if (a === 'vhon') { const h = this.app.vert.hs[Number(b.dataset.i)]; if (h) { h.on = !h.on; saveVert(this.app.vert); this.app.render(); } }
    else if (a === 'nextreq') this.app.nextWaiting();
    else if (a === 'key') this.app.numbers.pressKey(b.dataset.key!);
    else if (a === 'calc') { this.app.numbers.commitPending(); this.app.calc.on = !this.app.calc.on; this.app.render(); }
    else if (a === 'finish') this.app.setTool(null);
    else if (a === 'delete') this.app.deleteSelected();
    else if (a === 'undo') this.app.undo();
    else if (a === 'redo') this.app.redo();
    else if (a === 'dxf') this.app.dxf();
    else if (a === 'files') { this.app.numbers.commitPending(); this.app.files = !this.app.files; this.app.render(); }
    else if (a === 'zone') void this.app.openZone(b.dataset.object!, b.dataset.zone!);
    else if (a === 'newzone') void this.app.newZoneHere();
    else if (a === 'newobject') void this.app.newObject();
    else if (a === 'laserdone') this.app.laserDone();
    else if (a === 'stalk') this.app.glueStalk();
    else if (a === 'selvec') { this.app.numbers.commitPending(); this.app.sel = new Set([`v:${b.dataset.id}`]); this.app.notice = ''; this.app.render(); }
    else if (a === 'vaxis' || a === 'vdel') {           // меню выбранного вектора
      this.app.numbers.commitPending(); const k = [...this.app.sel].find(x => x.startsWith('v:')); if (!k) return; const id = k.slice(2);
      if (a === 'vaxis') this.app.pickAxis(id, Number(b.dataset.axis) as 0 | 1 | 2); else this.app.removeVector(id);
    }
    else if (a === 'savefile') void this.app.saveFile();
    else if (a === 'openfile') (this.app.menu.querySelector('#openFile') as HTMLInputElement | null)?.click();
    else if (a === 'fill') {
      const { cells } = this.app.selCells(); if (!cells.length) return;
      const made: string[] = []; this.app.change(() => { for (const c of cells) { const f = fillLoop(this.app.sc, c); if (f) made.push(f); } return made.length > 0; });
      if (made.length) { this.app.sel = new Set(made.map(f => `f:${f}`)); this.app.render(); }
    }
  }

  key(e: KeyboardEvent): void {
    // пишешь имя объекта или зоны — клавиши его
    const t = e.target as HTMLElement | null;
    if (t?.tagName === 'INPUT') {                                    // Esc — как было, Enter — записать
      const i = t as HTMLInputElement; if (e.key === 'Escape') i.value = i.defaultValue; if (e.key === 'Enter' || e.key === 'Escape') i.blur(); return;
    }
    // по физической клавише: работает и в русской раскладке (там e.key — «я» и «н»)
    const mod = e.metaKey || e.ctrlKey, hot = e.code === 'KeyZ' ? 'z' : e.code === 'KeyY' ? 'y' : e.key.toLowerCase();
    if (mod && hot === 'z') { e.preventDefault(); if (e.shiftKey) this.app.redo(); else this.app.undo(); return; }
    if (mod && hot === 'y') { e.preventDefault(); this.app.redo(); return; }
    if (mod || e.altKey) return;
    this.app.views.finishAnim();
    if (e.key === 'Escape') {
      e.preventDefault();                                          // иначе Safari выходит из полноэкранного режима
      // табло: стереть набор, потом выйти; поле: первый Esc отменяет правку, дальше — шаг назад (курсор в поле виден всегда,
      // из поля не выходят — оно уходит вместе со своим меню)
      if (this.app.calc.on) { if (this.app.calc.input) this.app.calc.input = ''; else this.app.calc.on = false; this.app.render(); }
      else if (this.app.edit.key && (this.app.edit.dirty || this.app.edit.typed)) { this.app.edit.revert(); this.app.numbers.syncHeld(); this.app.render(); }
      // по шагу назад: числа шага, цепочка, инструмент (нарисованное остаётся выбранным — его можно править), выбор
      else if (this.app.held.size) { this.app.held.clear(); this.app.render(); }
      else if (this.app.chain) this.app.endChain(); else if (this.app.tool) this.app.setTool(null); else if (this.app.sel.size) { this.app.sel.clear(); this.app.render(); }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {          // в поле — правка поля; иначе — удалить выделенное
      e.preventDefault();
      if (this.app.calc.on || (this.app.edit.key && !this.app.edit.auto)) this.app.numbers.pressKey('back'); else this.app.deleteSelected();   // в поле, которое не трогал, — удалить выбранное
      return;
    }
    // стрелки вбок, Home и End — курсор в поле (к числу поля дописать «+10»)
    const mv = ({ ArrowLeft: 'left', ArrowRight: 'right', Home: 'home', End: 'end' } as const)[e.key as 'ArrowLeft'];
    if (mv && this.app.edit.key && !this.app.calc.on) { e.preventDefault(); this.app.edit.move(mv); this.app.render(); return; }
    if (e.key === 'Tab' || ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && this.app.edit.key)) {
      e.preventDefault(); this.app.numbers.stepField(e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1); return;
    }
    const k = /^[0-9]$/.test(e.key) ? e.key : ({ '.': '.', ',': '.', '+': '+', '-': '−', '*': '×', '/': '÷', Enter: 'enter' } as Record<string, string>)[e.key];
    if (k) { e.preventDefault(); this.app.numbers.pressKey(k); }
  }

  /*
   * Жесты (решения 050–053) — одна схема для мыши и пальца:
   *   нажал → что под ним: два пальца — щипок; правая или средняя кнопка — сдвиг; кольцо начала цепочки — прицел;
   *           ручка (узел выбранного; с инструментом — только у того, что рисуешь) — точка; лазер (в архитектуре, без
   *           инструмента; research/016-laser): за корпус — тянуть, у выбранного на виде сверху за синий или зелёный луч
   *           — повернуть; иначе — нажатие.
   *   повёл (больше 4 экранных пунктов) → точка — тянется; кольцо — переезжает; нажатие: с инструментом — прицел (видно,
   *           куда встанет точка), без инструмента — в 3D поворот (с Shift — рамка), в плоском виде рамка.
   *   отпустил → тянул — один шаг отмены; рамка — выбор; с инструментом — точка встаёт там, где отпустил;
   *           без инструмента и без движения — выбор касанием (ещё раз туда же — следующее под ним).
   */
  down(e: PointerEvent): void {
    const app = this.app, x = e.offsetX, y = e.offsetY;
    app.canvas.setPointerCapture(e.pointerId); app.views.finishAnim(); app.touch = e.pointerType === 'touch';
    if (app.edit.key || app.calc.on) { app.numbers.commitPending(); app.calc.on = false; app.panel.renderMenu(); }
    this.ptrs.set(e.pointerId, { x, y });
    if (app.stalkOffer) { app.stalkOffer = null; app.panel.renderMenu(); }   // «На ножку» — только на тот момент (093)
    if (this.ptrs.size === 2) {                                  // два пальца: двигать и приближать сцену
      this.box = null;
      const [a, b] = [...this.ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
      this.gesture = { kind: 'pinch', x: 0, y: 0, d0: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true };
      return;
    }
    if (e.button === 1 || e.button === 2) { this.gesture = { kind: 'pan', x, y, moved: false }; return; }
    // Shift (⌘) — выбор: повёл — рамка, с инструментом и без, что бы ни было под пальцем; коснулся — добавить или убрать (102)
    if (e.shiftKey || e.metaKey) { this.gesture = { kind: 'press', x, y, moved: false, shift: true }; return; }
    const st = app.tool ? app.chainStart() : null;               // начало цепочки до первого отрезка — прицел (кольцо)
    if (st) { const p = project(app.cam, app.B(), st); if (Math.hypot(p.x - x, p.y - y) <= app.snapPx(appCfg.snapNodePx)) { this.gesture = { kind: 'start', x, y, moved: false, from: st }; return; } }
    const ve = app.vectorEnd();                                     // конец выбранного вектора — прицел: повёл — цель заново
    if (ve) { const p = project(app.cam, app.B(), ve.at); if (Math.hypot(p.x - x, p.y - y) <= app.snapPx(appCfg.snapNodePx)) { this.gesture = { kind: 'vend', x, y, moved: false, id: ve.id }; return; } }
    // образмерка (087): поставленную точку тянешь — едет по своей линии или стене; просто коснулся — касание
    const sid = app.arch ? null : app.slideAt(x, y);
    if (sid) {
      // от чего вести (091): у конца вектора — другой его конец (там лазер: горизонт, точки осей), иначе — где точка стояла
      const v = app.sc.meas.find(m => m.kind === 'vector' && m.to === sid) ?? app.sc.meas.find(m => m.kind === 'vector' && m.from === sid);
      const ref = v && v.kind === 'vector' ? (v.to === sid ? v.from : v.to) : sid;
      this.gesture = { kind: 'slide', x, y, id: sid, moved: false, before: zoneToText(app.z), from: toView(app.frame(), [...app.sc.p(ref)] as V3) }; return;
    }
    // образмерка без инструмента (101): выбранный вектор тянешь — отодвигается на рожках поперёк себя; не выбранный не едет,
    // как и всё (121): касание выбирает, повёл — рамка или поворот
    const vh = app.arch || app.tool ? undefined : app.vectorHits(x, y).find(h => app.sel.has(`${h.kind === 'group' ? 'g' : 'v'}:${h.id}`));
    if (vh) { this.gesture = { kind: 'voff', x, y, moved: false, id: vh.id, grp: vh.kind === 'group', before: zoneToText(app.z) }; return; }
    const id = app.grabAt(x, y);
    // ручка выбранных линий или граней — поедет только выбранное; выбрана сама точка — она и всё, что к ней сходится
    // лазер правится (074): нажал на точку — это конец правки лазера, не начало другой; вид встанет ровно, потом бери
    if (id && app.sel.has(LASER_KEY)) { app.laserDone(); return; }
    if (id) { this.gesture = { kind: 'node', x, y, id, grip: !app.sel.has(`n:${id}`), moved: false, before: zoneToText(app.z), from: toView(app.frame(), app.sc.p(id)) }; return; }
    // лазер (архитектура, без инструмента): выбранный — за синий или зелёный луч на виде сверху повернуть; за корпус — тянуть
    const beam = app.arch && !app.tool ? app.beamAt(x, y) : null;
    if (beam !== null || (app.arch && !app.tool && app.laserAt(x, y))) {
      // тянут за корпус — липнет дно (лазер ставят дном: на пол, на кубик); поворачивают — вокруг перекрестия
      const p = laserPose(app.sc), q = rayPlane(app.cam, app.B(), x, y, [0, 0, 1], p.at[2]), o = project(app.cam, app.B(), add(p.at, [0, 0, -horizonAboveFoot()]));
      const dirs = [0, ...app.segs().map(s => [s.b[0] - s.a[0], s.b[1] - s.a[1]]).filter(d => Math.hypot(d[0]!, d[1]!) > 1).map(d => Math.atan2(d[1]!, d[0]!))];
      this.gesture = { kind: beam !== null ? 'turn' : 'laser', x, y, moved: false, before: zoneToText(app.z), from: p.at, psi: p.psi, a0: q ? Math.atan2(q[1] - p.at[1], q[0] - p.at[0]) : 0, dirs, ox: o.x - x, oy: o.y - y };
      return;
    }
    this.gesture = { kind: 'press', x, y, moved: false, shift: e.shiftKey || e.metaKey };
  }

  move(e: PointerEvent): void {
    const app = this.app, x = e.offsetX, y = e.offsetY, g = this.gesture;
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, { x, y });
    if (g?.kind === 'pinch') {
      if (this.ptrs.size < 2) return;
      const [a, b] = [...this.ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      app.cam.cx += mid.x - g.mid!.x; app.cam.cy += mid.y - g.mid!.y; zoomAt(app.cam, d / g.d0!, mid.x, mid.y);
      g.d0 = d; g.mid = mid; app.render(); return;
    }
    // сдвинулся — уже не касание: 4 экранных пункта (на телефоне раскладка уменьшена — в её точках это втрое больше)
    if (g && !g.moved && Math.hypot(x - g.x, y - g.y) > (app.touch ? 4 / app.screenK() : 4)) {
      g.moved = true;
      // повёл: с Shift (нажатым и до, и уже на ходу) — рамка всегда; без него — в плоском виде рамка, в 3D — поворот;
      // с инструментом в плоском виде — прицел
      if (g.kind === 'press' && (g.shift || e.shiftKey || e.metaKey || (app.look && !app.tool))) { g.kind = 'box'; g.x0 = g.x; g.y0 = g.y; app.snap = null; }
      else if (g.kind === 'press' && !app.look) { g.kind = 'orbit'; g.pivot = app.views.pivot(); app.snap = null; }
    }
    if (!g) { this.hover(x, y); return; }
    if (g.kind === 'pan') { app.cam.cx += x - g.x; app.cam.cy += y - g.y; g.x = x; g.y = y; app.render(); return; }
    if (g.kind === 'box') { this.box = { x0: g.x0!, y0: g.y0!, x1: x, y1: y }; app.render(); return; }
    if (g.kind === 'orbit') {
      // модель идёт за пальцем; середина выбранного (или всего чертежа) стоит на экране на месте
      // плоскость резкости — через середину (в перспективе картинка от этого не сдвигается): на ней экран как в
      // параллельном виде, и середина стоит на месте при любом повороте; глаз ходит вокруг неё на том же расстоянии
      const c = app.cam, P = g.pivot!, B0 = app.B(); regauge(c, B0, dot(P, B0.f)); const sx = c.cx + c.s * dot(P, B0.r), sy = c.cy - c.s * dot(P, B0.u);
      c.yaw += (x - g.x) * 0.008; c.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, c.pitch + (y - g.y) * 0.008));   // от прямо снизу до прямо сверху
      const B1 = app.B(); c.fd = dot(P, B1.f); c.cx = sx - c.s * dot(P, B1.r); c.cy = sy + c.s * dot(P, B1.u);
      g.x = x; g.y = y; app.render(); return;
    }
    if (g.kind === 'start') {                                       // кольцо начала едет с тем же прилипанием
      const s = g.moved && app.chain ? app.snapAt(x, y, { from: g.from }) : null;   // ведёт от того места, где кольцо взял, а не от себя
      if (s && app.chain) { app.chain.q = s.q; app.chain.node = s.node ?? null; app.chain.on = s.lines; app.chain.first = s.node ?? null; app.snap = s; app.render(); }
      return;
    }
    if (g.kind === 'vend') {                                        // ведёшь конец вектора: резинка от источника, прилипание — как при постановке
      if (!g.moved) return;
      if (!app.retarget) app.beginRetarget(g.id!);
      app.snap = app.snapAt(x, y); app.render(); return;
    }
    if (g.kind === 'laser' || g.kind === 'turn') { if (g.moved) { if (g.kind === 'laser') this.dragLaser(g, x, y); else this.turnLaser(g, x, y); } return; }
    if (g.kind === 'slide') { if (g.moved) this.slide(g, x, y); return; }
    if (g.kind === 'voff') { if (g.moved) this.dragOff(g, x, y); return; }
    if (g.kind === 'node') {
      if (!g.moved) return;
      if (!g.started) { g.started = true; this.startDrag(g); }
      // плоский вид — в плоскости вида на глубине точки; 3D — по осям от прежнего места, по граням, на его уровне
      const f = app.frame(), B = app.B(), s = app.snapAt(x, y, { exclude: [g.id!, ...(g.pairs ?? [])], from: g.from, depth: dot(g.from!, B.f) });
      if (s) {
        // угол ровной стены на плане — ребром: замеренное у любого конца ребра (068) держит всё ребро по этой оси
        const T = fromView(f, s.q), was = app.sc.p(g.id!);
        for (const p of g.pairs ?? []) for (const a of app.sc.measuredAxes(p)) if (a < 2) T[a] = was[a]!;
        app.sc.moveNode(g.id!, T); app.snap = s; g.onto = s.kind === 'node' ? s.node : undefined; g.on = s.lines;
        const at = app.sc.p(g.id!); g.held = dist(at, fromView(f, s.q)) > SAME_MM;   // число не пустило туда, куда показал
        for (const p of g.pairs ?? []) app.sc.moveNode(p, [at[0], at[1], app.sc.p(p)[2]!]);
        seat(app.sc, g.seats ?? []); g.follow?.();                     // точки на кромках — по кромкам; на гранях — за гранью (074)
      }
      app.render(); return;
    }
    this.hover(x, y);                                                 // нажатие с инструментом — прицел
  }

  /** Курсор (или палец с инструментом) над чертежом: куда встанет точка и резинка от последней. */
  hover(x: number, y: number): void {
    const app = this.app, tool = app.current(); if (!tool || app.anim) return;
    app.snap = tool.ready && !tool.ready(app) ? null : app.snapAt(x, y); if (app.snap && app.chain) app.aim = app.snap.q; app.render();
  }

  up(e: PointerEvent): void {
    const app = this.app, g = this.gesture; this.ptrs.delete(e.pointerId);
    if (g?.kind === 'pinch') { if (this.ptrs.size === 0) this.gesture = null; return; }
    this.gesture = null;
    if (!g) return;
    if (g.kind === 'node' && g.moved) { this.endDrag(g); return; }
    if (g.kind === 'slide' && g.moved) { this.endSlide(g); return; }
    if (g.kind === 'voff' && g.moved) { if (zoneToText(app.z) !== g.before) { app.hist.push(g.before!); app.save(); } app.render(); return; }
    if ((g.kind === 'laser' || g.kind === 'turn') && g.moved) { this.endLaser(g); return; }
    if (g.kind === 'box') {                                        // рамка: слева направо — что целиком внутри, справа налево — что задела
      const b = this.box; this.box = null;
      if (b) { const hits = app.boxHits(b.x0, b.y0, b.x1, b.y1); if (!e.shiftKey && !e.metaKey) app.sel.clear(); for (const h of hits) app.sel.add(hitKey(h)); }
      app.notice = ''; app.render(); return;
    }
    if (g.kind === 'pan' || g.kind === 'orbit' || (g.kind === 'start' && g.moved)) return;
    if (g.kind === 'vend' && g.moved) { const s = app.retarget ? app.snap : null; if (s) app.current()?.at(app, s); else app.endChain(); app.snap = null; app.render(); return; }
    const tool = app.current();
    if (tool) {                                                      // с инструментом — точка там, где отпустил
      // указатель, поставивший точку, своё направление отдал (055): следующему шагу его показывают заново — мышью
      // достаточно сдвинуть, пальцем — повести; иначе Enter по набранной длине повторил бы прошлое направление
      tool.click(app, e.offsetX, e.offsetY); app.snap = null; app.aim = null; app.render(); return;
    }
    if (g.moved) return;
    // двойное касание (быстрее doubleTapMs, в то же место) по линии — точка на ней (056); медленнее — следующее под ним
    const last = this.lastTap, dbl = !!last && e.timeStamp - last.t <= appCfg.doubleTapMs && Math.hypot(e.offsetX - last.x, e.offsetY - last.y) <= app.hitPx(appCfg.pickLinePx);
    this.lastTap = dbl ? null : { x: e.offsetX, y: e.offsetY, t: e.timeStamp };
    if (dbl && app.arch && app.insertPoint(e.offsetX, e.offsetY)) return;
    const hit = app.clickPick(e.offsetX, e.offsetY);
    if (!e.shiftKey && !e.metaKey) app.sel.clear();                 // Shift или ⌘ — добавить к выбору или убрать из него
    if (hit) { const k = hitKey(hit); if (app.sel.has(k)) app.sel.delete(k); else app.sel.add(k); }
    app.notice = ''; app.render();
  }

  /**
   * Точка образмерки едет по тому, на чём стоит (087): на линии — по своей прямой (между её концами), на стене — по
   * стене, не за край. Замеренная ось держит (068): по линии, где она меняется, точка не едет. Цель вектора с длиной
   * едет по окружности вокруг источника (088): ось вектора у неё — по длине, где носитель идёт вдоль этой оси.
   */
  slide(g: NonNullable<Input['gesture']>, x: number, y: number): void {
    const app = this.app, sc = app.sc, id = g.id!, f = app.frame(), B = app.B(), cur = sc.p(id), c = carrierOf(sc, id);
    const rel = c?.on === 'line' ? c.rel : undefined, face = c?.on === 'wall' ? sc.faces.get(c.face) : undefined;   // носитель (098)
    let T: V3 | null = null;
    if (rel && sc.nodes.has(rel.from) && sc.nodes.has(rel.to)) {
      const A = toView(f, sc.p(rel.from)), e = sub(toView(f, sc.p(rel.to)), A), L = norm(e), t = alongRay(app.cam, B, x, y, A, e);
      if (t === null || L < 4 * SAME_MM) return;
      T = fromView(f, add(A, scale(e, Math.max(2 * SAME_MM / L, Math.min(1 - 2 * SAME_MM / L, t)))));
    } else {
      if (!face) return;
      const P = face.loop.map(n => toView(f, sc.p(n))), fr = faceFrame(P), q = rayPlane(app.cam, B, x, y, fr.n, dot(fr.n, fr.o));
      if (!q || !inPolygon(to2(fr, q), P.map(v => to2(fr, v)))) return;   // за край стены точку не уводим
      T = fromView(f, q);
    }
    // привязки, как при постановке (091): то, к чему липнет, если оно на её линии или стене (горизонт и точки осей от
    // другого конца вектора, линии на стене, шаг); не на носителе — едет как есть
    const s = app.snapAt(x, y, { exclude: [id], from: g.from, slide: true }); app.snap = null;   // точка на носителе (092)
    if (s && !s.node) {
      const p = fromView(f, s.q);
      const onIt = rel ? (() => { const A = sc.p(rel.from), u = sub(sc.p(rel.to), A), k = dot(sub(p, A), u) / dot(u, u); return k > 0 && k < 1 && dist(p, add(A, scale(u, k))) <= 0.5; })()
        : !!face && surfaceTest(sc, face)(p);
      if (onIt) { T = p; app.snap = s; }
    }
    // что держит ось, рука не двигает (068): своё число и высота ответной точки — от её пары (100); по линии, где ось
    // меняется, точка не едет; по стене — едет, ось стоит (не за край)
    const tie = !!sc.tieOf(id) && !sc.measuredAxes(id).includes(2), held = [...sc.measuredAxes(id), ...(tie ? [2 as const] : [])];
    if (rel && held.some(a => Math.abs(T![a]! - cur[a]!) > SAME_MM)) { g.held = true; app.render(); return; }
    const pinned = tie && Math.abs(T[2]! - cur[2]!) > SAME_MM;
    if (pinned) { T = [T[0]!, T[1]!, cur[2]!]; if (!rel && !surfaceTest(sc, face!)(T)) { g.held = true; app.render(); return; } }
    for (const a of [0, 1, 2] as const) {
      const v = vectorInto(sc, id, a); if (!v || v.length === null) continue;
      let dir: V3;
      if (rel) { const u = sub(sc.p(rel.to), sc.p(rel.from)), L = norm(u); if (Math.abs(u[a]!) < Math.SQRT1_2 * L) continue; dir = scale(u, 1 / L); }
      else {
        const n = faceFrame(face!.loop.map(k => sc.p(k))).n;
        if (Math.abs(n[a]!) >= Math.SQRT1_2) continue;                       // стена поперёк оси — её подвинет пересчёт
        const e: V3 = [0, 0, 0]; e[a] = 1; const pr = sub(e, scale(n, n[a]!)); dir = scale(pr, 1 / norm(pr));
      }
      const D = sub(T, sc.p(v.from)), h = dot(D, dir), disc = h * h - dot(D, D) + v.length * v.length;
      if (disc < 0) continue;                                                // не дотянется — решит пересчёт
      const t = [-h - Math.sqrt(disc), -h + Math.sqrt(disc)].sort((p, q) => Math.abs(p) - Math.abs(q))[0]!, Q = add(T, scale(dir, t));
      if (rel) { const A = sc.p(rel.from), u = sub(sc.p(rel.to), A), k = dot(sub(Q, A), u) / dot(u, u); if (k <= 0 || k >= 1) continue; }
      else { const fr = faceFrame(face!.loop.map(k => sc.p(k)));
        if (!inPolygon(to2(fr, Q), face!.loop.map(k => to2(fr, sc.p(k))))) continue; }
      T = Q;
    }
    const kids = [...sc.stalks].filter(([, m]) => m === id).map(([k]) => k);          // её точки на ножке едут с ней
    const { stop, to } = this.contact(cur, T, [id, ...kids, ...(sc.stalks.has(id) ? [sc.stalks.get(id)!] : [])]);
    app.stalkOffer = to ? { id, to } : null;
    if (to) T = this.atContact(to, cur, T, stop, rel, face);                   // встаёт вплотную, без сдвига
    const dlt = sub(T, cur); sc.moveNode(id, T, true); if (rel) rel.d = dist(sc.p(rel.from), sc.p(id));
    for (const k of kids) sc.moveNode(k, add(sc.p(k), dlt), true);
    g.held = pinned || dist(sc.p(id), T) > SAME_MM; app.sel = new Set([`n:${id}`]); app.render();
  }
  /**
   * Где встать вплотную к соседке to (093, 102): на прямой «соседка → куда показал», со своей стороны, на расстоянии
   * касания на экране, — так держится выравнивание, по которому вёл (горизонт, вертикаль через соседку), и точку не
   * сносит в последний миг. Не на своей линии или стене — как было: там, где путь вошёл в её круг.
   */
  atContact(to: string, cur: V3, T: V3, stop: number, rel: { from: string; to: string } | undefined, face: Face | undefined): V3 {
    const app = this.app, sc = app.sc, f = app.frame(), B = app.B(), px = app.snapPx(appCfg.snapNodePx), Q = sc.p(to);
    let dir = sub(T, Q); if (norm(dir) < 1e-6) dir = sub(cur, Q); if (dot(dir, sub(cur, Q)) < 0) dir = scale(dir, -1);   // своя сторона
    const q0 = project(app.cam, B, toView(f, Q)), q1 = project(app.cam, B, toView(f, add(Q, dir))), dpx = Math.hypot(q1.x - q0.x, q1.y - q0.y);
    const A = dpx > 1e-6 ? add(Q, scale(dir, px / dpx)) : null;
    const ok = !!A && (rel ? (() => { const a = sc.p(rel.from), u = sub(sc.p(rel.to), a), k = dot(sub(A, a), u) / dot(u, u); return k > 0 && k < 1 && dist(A, add(a, scale(u, k))) <= 0.5; })()
      : !!face && surfaceTest(sc, face)(A));
    if (ok && app.snap) app.snap = { ...app.snap, q: toView(f, A!) };              // привязка видна там, где точка
    return ok ? A! : add(cur, scale(sub(T, cur), stop));
  }
  /**
   * Точка в точку не входит (093): путь точки от cur к T на экране входит в круг другой точки (порог узла) — где; уже
   * вплотную — пускает только прочь. Ответ — доля пути до касания и та, кого коснулась (stop 1, to null — свободно).
   */
  contact(cur: V3, T: V3, skip: string[]): { stop: number; to: string | null } {
    const app = this.app, sc = app.sc, f = app.frame(), B = app.B(), px = app.snapPx(appCfg.snapNodePx);
    const a = project(app.cam, B, toView(f, cur)), b = project(app.cam, B, toView(f, T)), ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    let stop = 1, to: string | null = null;
    for (const k of sc.nodes.keys()) {
      if (skip.includes(k)) continue;
      const q = project(app.cam, B, toView(f, sc.p(k))); if (q.z <= 0) continue;
      const wx = a.x - q.x, wy = a.y - q.y, d0 = Math.hypot(wx, wy);
      let t: number | null = null;
      if (d0 < px) {                                                              // уже вплотную — только прочь или вокруг, не сквозь
        const k = L2 > 1e-9 ? Math.max(0, Math.min(1, -(wx * ex + wy * ey) / L2)) : 0, close = Math.hypot(wx + k * ex, wy + k * ey);
        if (Math.hypot(b.x - q.x, b.y - q.y) < d0 || close < d0 * 0.8) t = 0;
      }
      else if (L2 > 1e-9) {                                                         // где путь входит в её круг
        const h = (wx * ex + wy * ey) / L2, disc = h * h - (d0 * d0 - px * px) / L2;
        if (disc >= 0) { const t1 = -h - Math.sqrt(disc); if (t1 >= 0 && t1 <= 1) t = t1; }
      }
      if (t !== null && t < stop) { stop = t; to = k; }
    }
    return { stop, to };
  }
  /**
   * Вектор на рожках (101): ведёшь его — отъезжает параллельно, поперёк себя, в плоскости вида (на плоском виде — вбок
   * или по высоте, как видишь); концы стоят, к ним — рожки. Сдвиг хранится в миллиметрах; вернул почти на место — без сдвига.
   */
  dragOff(g: NonNullable<Input['gesture']>, x: number, y: number): void {
    const app = this.app, sc = app.sc, f = app.frame(), B = app.B();
    const d = app.vectorsDraw().find(v => (g.grp ? v.key === `g:${g.id}` : !v.key && v.id === g.id)); if (!d) return;
    const m = g.grp ? undefined : sc.meas.find(x => x.id === g.id), vc = g.grp ? sc.vcols.get(g.id!) : undefined;
    if (!g.foot) { g.foot = d.fa ?? d.a; g.from = scale(add(d.a, d.b), 0.5); g.off0 = (m && m.kind === 'vector' ? m.off : vc?.off) ?? [0, 0, 0]; }
    const c = dot(g.from!, B.f), q0 = rayPlane(app.cam, B, g.x, g.y, B.f, c), q = rayPlane(app.cam, B, x, y, B.f, c); if (!q0 || !q) return;
    const u = unit(sub(d.b, d.a)); let dv = sub(q, q0); dv = sub(dv, scale(u, dot(dv, u)));          // поперёк вектора
    const P = g.foot, W = fromView(f, P), tot = add(offView(f, W, g.off0), dv), off = norm(tot) < 1 ? undefined : sub(fromView(f, add(P, tot)), W);
    if (m && m.kind === 'vector') { if (off) m.off = off; else delete m.off; } else if (vc) { if (off) vc.off = off; else delete vc.off; }
    app.render();
  }
  /** Отпустил точку: шаг отмены; у неё замеры или вектор — пересчёт тем же шагом. */
  endSlide(g: NonNullable<Input['gesture']>): void {
    const app = this.app, id = g.id!; app.snap = null; app.tidy();
    if (app.sc.meas.some(m => (m.kind === 'coord' ? m.node === id : m.from === id || m.to === id))) app.z.sc = solve(app.sc).scene;
    if (zoneToText(app.z) !== g.before) { app.hist.push(g.before!); app.save(); }
    app.render();
  }
  /**
   * Тянешь лазер (research/016-laser): корпус идёт за указателем, как взял, а липнет дно корпуса под перекрестием, как
   * точка (автор, 2026-12-18: лазер ставят дном — на пол, на кубик). В плоском виде — в плоскости вида на глубине
   * лазера: сверху — по плану, спереди и сбоку — и по высоте. Чертёж стоит, едет лазер.
   */
  dragLaser(g: NonNullable<Input['gesture']>, x: number, y: number): void {
    const app = this.app, up = horizonAboveFoot(), foot = add(g.from!, [0, 0, -up]);
    const s = app.snapAt(x + g.ox!, y + g.oy!, { from: foot, depth: dot(foot, app.B().f) }); if (!s) return;
    placeLaser(app.sc, add(s.q, [0, 0, up]), g.psi!); app.snap = s; app.sel = new Set([LASER_KEY]); app.render();
  }
  /**
   * Поворот за луч на виде сверху: прибор вокруг перекрестия идёт за пальцем. Прилипает к осям чертежа и к
   * направлениям линий (по четвертям: луч вдоль стены или поперёк) — когда на экране палец ближе к такому лучу, чем
   * snapTrackPx: чем дальше от перекрестия взялся, тем точнее.
   */
  turnLaser(g: NonNullable<Input['gesture']>, x: number, y: number): void {
    const app = this.app, B = app.B(), c = g.from!, q = rayPlane(app.cam, B, x, y, [0, 0, 1], c[2]); if (!q) return;
    let psi = g.psi! + angleDiff(g.a0!, Math.atan2(q[1] - c[1], q[0] - c[0]));
    const o = project(app.cam, B, c), r = Math.hypot(x - o.x, y - o.y), px = app.snapPx(appCfg.snapTrackPx), Q = Math.PI / 2;
    let best: number | null = null;
    for (const a of g.dirs!) { const d = psi - a - Math.round((psi - a) / Q) * Q; if (r * Math.abs(Math.sin(d)) <= px && (best === null || Math.abs(d) < Math.abs(best))) best = d; }
    if (best !== null) psi -= best;
    placeLaser(app.sc, c, psi); app.render();
  }
  /** Лазер переставлен или повёрнут — один шаг отмены; выбран он сам. */
  endLaser(g: NonNullable<Input['gesture']>): void {
    const app = this.app;
    if (zoneToText(app.z) !== g.before) { app.hist.push(g.before!); app.save(); }
    app.sel = new Set([LASER_KEY]); app.snap = null; app.unref(); app.render();
  }

  /** Конец перетаскивания: бросил на точку — соединились; всё движение — один шаг отмены. */
  endDrag(g: NonNullable<Input['gesture']>): void {
    const app = this.app;
    // число не пустило точку туда, куда показал (068) — она ни с чем не соединяется: она не там
    if (g.held) { g.onto = undefined; g.on = []; }
    // бросил на линию (059) — линия делится в этой точке и точка с ней соединяется, как с узлом, брошенным на узел
    if (!g.onto && g.on?.length) g.onto = app.joinAt(toView(app.frame(), app.sc.p(g.id!)), g.on) ?? undefined;
    if (g.onto && mergeNodes(app.sc, g.onto, g.id!)) {
      const ch = app.chain, kept = app.sc.nodes.has(g.onto) ? g.onto : g.id!;
      if (ch && ch.node === g.id) ch.node = kept;
      if (ch && ch.first === g.id) ch.first = kept;
      for (const k of [...app.sel]) if (!app.exists(k)) app.sel.delete(k);
      if (app.sc.nodes.has(g.onto) && !g.grip) app.sel = new Set([`n:${g.onto}`]);
    }
    // правка рукой (065, 076): саму точку грань держит и гнётся за ней, пока она над гранью; взятую ручкой выбранной линии
    // невыбранная грань отпускает, если её увели поперёк; точки грани, которую тянули за угол, ехали за ней — её точки
    if (g.was) releaseIfLeft(app.sc, g.id!, g.was, g.loose);
    releaseOutside(app.sc, [g.id!, ...(g.pairs ?? [])].filter(id => app.sc.nodes.has(id)));
    app.tidy();
    if (zoneToText(app.z) !== g.before) { app.hist.push(g.before!); app.save(); }
    app.snap = null; app.unref(); app.render();
  }

  /**
   * Начало перетаскивания точки. Ручка выбранного: едут только выбранные линии и грани, а то невыбранное, что сходилось в
   * этой точке, остаётся на месте (точка расщепляется). Сама точка: она и выбрана, всё, что к ней сходится, тянется за ней.
   */
  startDrag(g: NonNullable<Input['gesture']>): void {
    const id = g.id!; this.app.unref();                               // опорные — свои у каждого перетаскивания
    g.pairs = isPlan(this.app.look) ? this.app.wallPairs(id) : [];       // угол ровной стены на плане — вертикальное ребро (052)
    // точки на кромках стен этого угла едут по кромкам — стена остаётся ровной (065)
    // (за угол берут и низ, и верх: на плане сверху под курсором — верх)
    g.seats = g.pairs.length ? wallSeats(this.app.sc, this.app.z.walls.filter(w => w.bottom.includes(id) || w.top.includes(id))) : [];
    if (!g.grip) { this.app.sel = new Set([`n:${id}`]); this.follow(g); return; }
    const parts = this.app.parts();
    const lines = [...this.app.sc.lines.values()].filter(l => l.a === id || l.b === id), faces = [...this.app.sc.faces.values()].filter(f => f.loop.includes(id));
    const selLines = lines.filter(l => parts.lines.has(l.id)).map(l => l.id), selFaces = faces.filter(f => this.app.sel.has(`f:${f.id}`)).map(f => f.id);
    // всё, что здесь сходится, выбрано — едет сама точка
    if (selLines.length + selFaces.length === lines.length + faces.length) { this.follow(g); return; }
    const nid = detachNode(this.app.sc, id, selLines, selFaces); if (!nid) { this.follow(g); return; }
    g.pairs = []; g.seats = [];                                            // отделили часть — стена уже не ровная
    g.id = nid; const ch = this.app.chain;                                     // цепочка идёт дальше от отделённого конца
    if (ch?.node === id && ch.lines.some(l => selLines.includes(l))) ch.node = nid;
    if (ch?.first === id && ch.lines.some(l => selLines.includes(l))) ch.first = nid;
    this.follow(g);
  }

  /** Что едет за рукой (074): точки граней, у которых она двигает угол, и предметы на них; где взятая точка на гранях. */
  follow(g: NonNullable<Input['gesture']>): void {
    g.follow = followOf(this.app.sc, [g.id!, ...(g.pairs ?? [])]); g.was = seatsOnFaces(this.app.sc, g.id!);
    g.loose = g.grip ? new Set([...g.was.keys()].filter(f => !this.app.sel.has(`f:${f}`))) : new Set();
  }
}
