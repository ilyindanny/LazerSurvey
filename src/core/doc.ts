// Документ: стены, лазер, значки точек на виде сверху и модель точек. Без DOM.
import { Model } from './model.ts';
import type { Point, Vec, Line, HMode } from './model.ts';
import { AXES } from './types.ts';
import type { Axis } from './types.ts';
import { fromLaser, toLaser, vectorAxis, nearestOnWalls } from './plan.ts';
import type { Laser, P2, Wall } from './plan.ts';

/** Значок на виде сверху: одна точка или вертикаль из нескольких (снизу вверх). */
export interface Marker {
  id: string;
  x: number;
  y: number;
  pointIds: string[];
  lineId: string | null;
}

export interface DocOptions {
  /** Высоты точек вертикали: низ, середина, верх (эскиз, мм). */
  verticalHeights: number[];
  /** Высота одиночной точки (эскиз, мм). */
  singleHeight: number;
  /** Высота горизонта над полом, пока нет замеров пола (мм). */
  fallbackHorizon?: number;
  /** Заготовленная высота стены от пола для отсчёта (мм). */
  wallHeight?: number;
  /**
   * Ставит ли вектор ожидание (запрос) оси цели. Способность ядра сохранена; программа пока её выключает
   * (defaults.json, решение 028): синяя/зелёная/высота — это ожидание координаты, а не длины вектора.
   */
  vectorSetsRequest?: boolean;
}

/** Ячейка ввода: ось точки или (если задан vector) длина вектора, заполняющего эту ось. */
export interface Cell { point: string; axis: Axis; vector?: string }

/** Куда смотрит курсор калькулятора, когда речь о векторе: общая длина колонки, длина одного вектора или ячейка точки. */
export type VFocus = { kind: 'vgroup'; group: string } | { kind: 'vlen'; vector: string } | { kind: 'cell'; cell: Cell } | null;

export const groupOf = (v: Vec): string => v.group ?? v.id;

export type Brush = 'blue' | 'green' | 'both' | 'height';
export const BRUSH_REQUESTS: Record<Brush, Axis[]> = { blue: ['b'], green: ['g'], both: ['b', 'g'], height: ['h'] };
export const SLOT_COUNT = 6;

export class Doc {
  walls: Wall[] = [];
  laser: Laser | null = null;
  markers: Marker[] = [];
  model = new Model();
  /** Панель высот: 6 слотов, можно с пропусками. Каждое значение — горизонтальная направляющая (от пола для отсчёта). */
  slots: (number | null)[] = Array.from({ length: SLOT_COUNT }, () => null);
  wallHeight: number;
  private counter = 0;

  opts: DocOptions;

  constructor(opts: DocOptions) {
    this.opts = opts;
    this.wallHeight = opts.wallHeight ?? 2900;
    if (opts.fallbackHorizon !== undefined) this.model.cfg.fallbackHorizon = opts.fallbackHorizon;
    this.model.cfg.vectorSetsRequest = opts.vectorSetsRequest ?? true;
  }

  newId(prefix: string): string {
    this.counter++;
    return `${prefix}${this.counter}`;
  }

  addWall(pts: P2[]): Wall {
    const w: Wall = { id: this.newId('W'), pts: pts.map(p => ({ ...p })) };
    this.walls.push(w);
    return w;
  }

  setLaser(l: Laser): void {
    this.laser = { ...l };
    this.syncSketch();
  }

  /** Одиночная точка на виде сверху. Лазера нет — точку ставить некуда. */
  addPointMarker(at: P2, brush: Brush, height?: number): Marker {
    return this.addMarker(at, BRUSH_REQUESTS[brush], height);
  }

  /**
   * Знак плановой оси по эскизу (решение 013): автор вводит величину, знак — по стороне от лазера,
   * где точка нарисована. На самом луче (эскиз 0) — плюс.
   */
  signBySketch(pointId: string, axis: Axis, value: number): number {
    if (axis === 'h') return value;
    const p = this.model.points.get(pointId);
    const s = p ? p.sketch[axis === 'b' ? 0 : 1] : 0;
    return s < 0 ? -Math.abs(value) : Math.abs(value);
  }

  /**
   * Двойное касание кистью «Высота» по стоящей точке высоты: следующая точка вверх — на ближайшем пересечении форм выше
   * самой верхней точки значка. Сейчас из форм есть только стены, поэтому это верх стены. Возвращает id точки или null.
   */
  addHeightUp(markerId: string): string | null {
    const m = this.marker(markerId);
    const top = Math.max(...m.pointIds.map(pid => this.model.points.get(pid)!.sketch[2]));
    const onWall = nearestOnWalls(this.walls, { x: m.x, y: m.y }, 1) !== null;
    const forms = onWall ? [this.wallHeight] : [];
    const next = forms.filter(h => h > top + 1).sort((a, b) => a - b)[0];
    return next === undefined ? null : this.addPointToMarker(markerId, next, ['h']);
  }

  addMarker(at: P2, requests: Axis[], height = this.opts.singleHeight): Marker {
    if (!this.laser) throw new Error('нет лазера');
    const pid = this.newId('P');
    const { g, b } = toLaser(this.laser, at);
    this.model.addPoint(pid, [b, g, height], requests);
    const m: Marker = { id: this.newId('M'), x: at.x, y: at.y, pointIds: [pid], lineId: null };
    this.markers.push(m);
    return m;
  }

  /**
   * Вектор от значка к цели. Цель — существующий значок или место на стене (тогда создаётся новый значок
   * с такой же колонкой точек и с запросом на ось вектора). Длины пока пустые: вектор ждёт число.
   */
  addVectorFrom(sourceId: string, target: { marker: string } | { at: P2 }, axis: 'b' | 'g', sign: 1 | -1): { target: Marker; vectors: Vec[] } {
    const src = this.marker(sourceId);
    let tgt: Marker;
    if ('marker' in target) tgt = this.marker(target.marker);
    else {
      tgt = this.addMarker(target.at, this.model.cfg.vectorSetsRequest ? [axis] : [], this.model.points.get(src.pointIds[0]!)!.sketch[2]);
      if (src.pointIds.length > 1) {
        this.makeVertical(tgt.id);
        // высоты цели — как у источника: прострел горизонтальный
        tgt.pointIds.forEach((pid, i) => {
          const sp = this.model.points.get(src.pointIds[i]!);
          if (sp) this.model.points.get(pid)!.sketch[2] = sp.sketch[2];
        });
      }
    }
    const pairs: [string, string][] = [];
    if (src.pointIds.length === tgt.pointIds.length) src.pointIds.forEach((p, i) => pairs.push([p, tgt.pointIds[i]!]));
    else pairs.push([src.pointIds[Math.floor(src.pointIds.length / 2)]!, tgt.pointIds[Math.floor(tgt.pointIds.length / 2)]!]);
    const group = pairs.length > 1 ? this.newId('G') : undefined;
    const vectors = pairs.map(([from, to]) => {
      const v = this.model.addVector({ id: this.newId('V'), from, to, axis, sign, group });
      if (this.model.cfg.vectorSetsRequest) {
        const had = this.model.points.get(to)!.axes[axis].request;
        this.model.setRequest(to, axis, true);
        // новый значок создан ради вектора: его запрос тоже «от вектора»
        v.asked = !had || !('marker' in target);
      }
      return v;
    });
    return { target: tgt, vectors };
  }

  /** Векторы, входящие в точки значка. */
  incoming(m: Marker): Vec[] {
    return [...this.model.vectors.values()].filter(v => m.pointIds.includes(v.to));
  }

  // ---------- вектор как объект ----------

  /** Векторы одной стрелки (колонки) снизу вверх по точкам цели. */
  groupVectors(group: string): Vec[] {
    const list = [...this.model.vectors.values()].filter(v => groupOf(v) === group);
    const order = (v: Vec) => this.markerOfPoint(v.to)?.pointIds.indexOf(v.to) ?? 0;
    return list.sort((a, b) => order(a) - order(b));
  }

  /** Сразу после постановки или выделения: курсор в длине вектора. */
  vectorFocus(group: string): VFocus {
    const vs = this.groupVectors(group);
    if (vs.length === 0) return null;
    return vs.length > 1 ? { kind: 'vgroup', group } : { kind: 'vlen', vector: vs[0]!.id };
  }

  /** Ячейка из общего порядка заполнения: пустая длина вектора ведёт в меню вектора, а не в точку. */
  focusOf(cell: Cell | null): VFocus {
    if (!cell) return null;
    return cell.vector ? { kind: 'vlen', vector: cell.vector } : { kind: 'cell', cell };
  }

  /**
   * Enter в меню вектора: по пустым длинам колонки снизу вверх, потом — следующий пустой запрос сцены.
   * `from` — вектор, длину которого только что ввели (null — общая длина колонки).
   */
  afterVector(group: string, from: string | null): VFocus {
    const vs = this.groupVectors(group);
    const at = vs.findIndex(v => v.id === from);
    const ring = [...vs.slice(at + 1), ...vs.slice(0, at + 1)];
    const next = ring.find(v => v.length === null && v.id !== from);
    if (next) return { kind: 'vlen', vector: next.id };
    const own = this.cells().filter(c => vs.some(v => v.to === c.point));
    const rest = this.nextEmpty(own[own.length - 1] ?? null);
    return this.focusOf(rest);
  }

  setGroupAxis(group: string, axis: 'b' | 'g'): void {
    const l = this.laser;
    if (!l) return;
    for (const v of this.groupVectors(group)) {
      const a = this.markerOfPoint(v.from)!, b = this.markerOfPoint(v.to)!;
      // знак — по взаимному положению значков вдоль выбранной оси (решение 013)
      this.model.setVectorAxis(v.id, axis, vectorAxis(l, a, b, axis === 'g' ? 90 : 0).sign);
    }
  }

  setGroupSetter(group: string, on: boolean): void {
    for (const v of this.groupVectors(group)) if (on) this.model.setSetter(v.id); else this.model.unsetSetter(v.id);
  }

  /** null — галочки нет: любой из векторов стрелки замкнул бы кольцо. */
  groupSetter(group: string): boolean | null {
    const able = this.groupVectors(group).filter(v => this.model.canBeSetter(v.id));
    return able.length ? able.every(v => this.model.isSetter(v.id)) : null;
  }

  setGroupDirect(group: string, on: boolean): void {
    for (const v of this.groupVectors(group)) this.model.setDirect(v.id, on);
  }

  removeGroup(group: string): void {
    for (const v of this.groupVectors(group)) this.model.removeVector(v.id);
  }

  /** Замер пола: точка на полу, число «от горизонта вниз до пола». Треугольник остриём вниз. */
  addFloorMarker(at: P2): Marker {
    const m = this.addMarker(at, ['h'], 0);
    this.model.setFloor(m.pointIds[0]!, true);
    return m;
  }

  /** Новая точка на вертикали на заданной высоте (эскиз, от пола для отсчёта). Порядок — снизу вверх. */
  addPointToMarker(markerId: string, height: number, requests: Axis[]): string {
    const m = this.marker(markerId);
    const first = this.model.points.get(m.pointIds[0]!)!;
    const pid = this.newId('P');
    this.model.addPoint(pid, [first.sketch[0], first.sketch[1], height], requests);
    m.pointIds.push(pid);
    this.sortMarker(m);
    if (m.lineId) {
      const line = this.model.lines.get(m.lineId)!;
      line.points = [...m.pointIds];
      this.model.points.get(pid)!.line = m.lineId;
    } else {
      const line = this.model.addLine(this.newId('L'), 'vertical', m.pointIds);
      m.lineId = line.id;
    }
    return pid;
  }

  /** Порядок точек вертикали — снизу вверх по эскизной высоте. */
  sortMarker(m: Marker): void {
    m.pointIds.sort((a, b) => this.model.points.get(a)!.sketch[2] - this.model.points.get(b)!.sketch[2]);
    if (m.lineId) { const l = this.model.lines.get(m.lineId); if (l) l.points = [...m.pointIds]; }
  }

  setSketchHeight(pointId: string, height: number): void {
    const p = this.model.points.get(pointId);
    if (!p) return;
    p.sketch[2] = height;
    const m = this.markerOfPoint(pointId);
    if (m) this.sortMarker(m);
  }

  setSlot(i: number, value: number | null): void {
    this.slots[i] = value;
  }

  /** Горизонталь панели высот для значения; создаётся при первой точке на ней. */
  heightLine(value: number): string {
    for (const l of this.model.lines.values()) if (l.kind === 'horizontal' && l.axis === 'h' && l.value === value) return l.id;
    return this.model.addHeightLine(this.newId('H'), value).id;
  }

  /** Поставить точку на горизонталь: высота идёт от неё, эскиз ложится на неё. */
  placeOnHeightLine(pointId: string, value: number): void {
    this.model.attachToHeightLine(pointId, this.heightLine(value));
    this.setSketchHeight(pointId, value);
  }

  /**
   * Касание кистью на виде сверху: вертикаль по панели высот — по точке на каждой заполненной высоте,
   * каждая на своей горизонтали (высота от неё — число автора). Панель пуста — null (тогда ставят одну точку).
   */
  addPanelVertical(at: P2, brush: Brush): Marker | null {
    if (!this.laser) throw new Error('нет лазера');
    const hs = [...new Set(this.slots.filter((v): v is number => v !== null && v > 0))].sort((a, b) => a - b);
    if (!hs.length) return null;
    const req = BRUSH_REQUESTS[brush];
    const { g, b } = toLaser(this.laser, at);
    const ids = hs.map(h => { const id = this.newId('P'); this.model.addPoint(id, [b, g, h], req); return id; });
    const m: Marker = { id: this.newId('M'), x: at.x, y: at.y, pointIds: ids, lineId: null };
    this.markers.push(m);
    if (ids.length > 1) m.lineId = this.model.addLine(this.newId('L'), 'vertical', ids).id;
    ids.forEach((id, i) => this.placeOnHeightLine(id, hs[i]!));
    return m;
  }

  /** Добавить запросы кисти всем точкам значка (синяя, потом зелёная в тот же угол — обе оси). Изменилось ли что-то. */
  addRequests(markerId: string, axes: Axis[]): boolean {
    let changed = false;
    for (const pid of this.marker(markerId).pointIds) {
      const p = this.model.points.get(pid)!;
      for (const a of axes) if (!p.axes[a].request) { this.model.setRequest(pid, a, true); changed = true; }
    }
    return changed;
  }

  /** Двойной клик: из точки вертикаль из трёх точек, низ / середина / верх. Высоты — из эскиза, потом их даёт поле. */
  makeVertical(markerId: string): boolean {
    const m = this.marker(markerId);
    if (m.lineId || !this.laser) return false;
    const mid = this.model.points.get(m.pointIds[0]!)!;
    const requests = AXES.filter(a => mid.axes[a].request);
    const [lo, md, hi] = this.opts.verticalHeights as [number, number, number];
    mid.sketch[2] = md;
    const mk = (h: number): string => {
      const id = this.newId('P');
      this.model.addPoint(id, [mid.sketch[0], mid.sketch[1], h], requests);
      return id;
    };
    const low = mk(lo);
    const high = mk(hi);
    m.pointIds = [low, mid.id, high];
    const line = this.model.addLine(this.newId('L'), 'vertical', m.pointIds);
    m.lineId = line.id;
    return true;
  }

  /**
   * Удалить отрезки стены. Остальные отрезки остаются стенами (непрерывные куски — отдельными стенами).
   * Точки на удалённых отрезках не трогаем: они остаются «в воздухе» (решение 002, point.md).
   */
  removeWallSegments(wallId: string, segs: number[]): void {
    const w = this.walls.find(x => x.id === wallId);
    if (!w) return;
    const drop = new Set(segs);
    const pieces: P2[][] = [];
    let cur: P2[] = [];
    for (let i = 0; i + 1 < w.pts.length; i++) {
      if (drop.has(i)) { if (cur.length >= 2) pieces.push(cur); cur = []; continue; }
      if (!cur.length) cur.push({ ...w.pts[i]! });
      cur.push({ ...w.pts[i + 1]! });
    }
    if (cur.length >= 2) pieces.push(cur);
    const idx = this.walls.indexOf(w);
    const repl = pieces.map((pts, k) => (k === 0 ? { id: w.id, pts } : { id: this.newId('W'), pts }));
    this.walls.splice(idx, 1, ...repl);
  }

  removeWall(wallId: string): void {
    this.walls = this.walls.filter(w => w.id !== wallId);
  }

  /** Лазер убран: точки остаются, их оси без чисел автора держит поле. */
  removeLaser(): void {
    this.laser = null;
  }

  /** Удалить значок вместе с его точками и векторами, подходящими к ним. */
  removeMarker(markerId: string): void {
    const m = this.marker(markerId);
    const ids = new Set(m.pointIds);
    for (const v of [...this.model.vectors.values()]) {
      if (ids.has(v.from) || ids.has(v.to)) this.model.removeVector(v.id);
    }
    for (const id of ids) { this.model.detachFromHeightLine(id); this.model.points.delete(id); }
    if (m.lineId) this.model.lines.delete(m.lineId);
    this.markers = this.markers.filter(x => x !== m);
  }

  markerOfPoint(pointId: string): Marker | null {
    return this.markers.find(m => m.pointIds.includes(pointId)) ?? null;
  }

  /** Эскиз точек — их положение на виде сверху в системе лазера. Высоты не трогаем. */
  syncSketch(): void {
    if (!this.laser) return;
    for (const m of this.markers) {
      const { g, b } = toLaser(this.laser, m);
      for (const pid of m.pointIds) {
        const p = this.model.points.get(pid);
        if (p) { p.sketch[0] = b; p.sketch[1] = g; }
      }
    }
  }

  moveMarker(markerId: string, to: P2): void {
    const m = this.marker(markerId);
    m.x = to.x;
    m.y = to.y;
    this.syncSketch();
  }

  /**
   * Все ячейки в порядке заполнения: значки по созданию, точки снизу вверх, оси b, g, h.
   * Запрос оси, которую ждёт вектор без длины, заменяется ячейкой длины этого вектора.
   */
  cells(): Cell[] {
    const out: Cell[] = [];
    for (const m of this.markers) for (const pid of m.pointIds) {
      const p = this.model.points.get(pid)!;
      for (const a of AXES) {
        if (!p.axes[a].request) continue;
        const waiting = [...this.model.vectors.values()].find(v => v.to === pid && v.axis === a && v.length === null);
        out.push(waiting ? { point: pid, axis: a, vector: waiting.id } : { point: pid, axis: a });
      }
    }
    return out;
  }

  /** Пустая ячейка: нет числа автора (для длины — нет длины). */
  isEmpty(c: Cell): boolean {
    if (c.vector) return this.model.vectors.get(c.vector)?.length === null;
    return this.model.authored(c.point, c.axis) === null;
  }

  /** Следующий пустой запрос после ячейки (по кругу). Без ячейки — первый пустой. */
  nextEmpty(after: Cell | null): Cell | null {
    const cells = this.cells();
    const same = (a: Cell, b: Cell) => a.point === b.point && a.axis === b.axis;
    const empties = cells.filter(c => this.isEmpty(c) && !(after && same(c, after)));
    if (empties.length === 0) return null;
    if (!after) return empties[0]!;
    const idx = cells.findIndex(c => same(c, after));
    if (idx < 0) return empties[0]!;
    for (const c of empties) if (cells.indexOf(c) > idx) return c;
    return empties[0]!;
  }

  setCell(c: Cell, value: number, hmode?: HMode): void {
    if (c.vector) this.model.setVectorLength(c.vector, Math.abs(value));
    else this.model.setOwn(c.point, c.axis, this.signBySketch(c.point, c.axis, value), c.axis === 'h' ? hmode : undefined);
  }

  /** Стереть число в поле (пустое поле + Enter): своё число точки, шапку, длину вектора или слот панели. */
  clearCell(c: Cell): void {
    if (c.vector) this.model.setVectorLength(c.vector, null);
    else this.model.setOwn(c.point, c.axis, null);
  }

  clearHeader(markerId: string): void {
    const m = this.marker(markerId);
    if (m.lineId) this.model.clearHeader(m.lineId);
  }

  /** Длина для всей колонки векторов сразу (шапка вектора от вертикали). */
  setGroupLength(group: string, value: number): void {
    for (const v of this.model.vectors.values()) if (v.group === group) this.model.setVectorLength(v.id, value);
  }

  /** Число на всю вертикаль (шапка линии). */
  setHeader(markerId: string, axis: Axis, value: number): boolean {
    const m = this.marker(markerId);
    if (!m.lineId) return false;
    this.model.setHeader(m.lineId, axis, this.signBySketch(m.pointIds[0]!, axis, value));
    return true;
  }

  // ---------- сохранение ----------

  toJSON(): string {
    return JSON.stringify({
      walls: this.walls,
      laser: this.laser,
      markers: this.markers,
      counter: this.counter,
      points: [...this.model.points.values()],
      vectors: [...this.model.vectors.values()],
      lines: [...this.model.lines.values()],
      slots: this.slots,
      wallHeight: this.wallHeight,
    });
  }

  static fromJSON(s: string, opts: DocOptions): Doc {
    const d = new Doc(opts);
    const o = JSON.parse(s) as {
      walls: Wall[]; laser: Laser | null; markers: Marker[]; counter: number;
      points: Point[]; vectors: Vec[]; lines: Line[]; slots?: (number | null)[]; wallHeight?: number;
    };
    d.walls = o.walls;
    d.laser = o.laser;
    d.markers = o.markers;
    d.counter = o.counter;
    if (o.slots) d.slots = o.slots;
    if (o.wallHeight !== undefined) d.wallHeight = o.wallHeight;
    for (const p of o.points) d.model.points.set(p.id, p);
    for (const v of o.vectors) d.model.vectors.set(v.id, v);
    for (const l of o.lines) d.model.lines.set(l.id, l);
    return d;
  }

  /** Точка на значке по высоте: подпись для меню. */
  pointLabel(m: Marker, pointId: string): string {
    const n = m.pointIds.length;
    if (n === 1) return 'Точка';
    const i = m.pointIds.indexOf(pointId);
    if (n === 3) return ['Низ', 'Середина', 'Верх'][i] ?? 'Точка';
    // точек больше трёх (линии панели высот): подписываем высотой эскиза
    return `Точка · ${Math.round(this.model.points.get(pointId)?.sketch[2] ?? 0)}`;
  }

  marker(id: string): Marker {
    const m = this.markers.find(x => x.id === id);
    if (!m) throw new Error(`нет значка ${id}`);
    return m;
  }

  laserPoint(g: number, b: number): P2 {
    if (!this.laser) throw new Error('нет лазера');
    return fromLaser(this.laser, g, b);
  }
}
