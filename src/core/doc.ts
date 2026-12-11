// Документ: стены, лазер, значки точек на виде сверху и модель точек. Без DOM.
import { Model } from './model.ts';
import type { Point, Vec, Line } from './model.ts';
import { AXES } from './types.ts';
import type { Axis } from './types.ts';
import { fromLaser, toLaser } from './plan.ts';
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
}

export interface Cell { point: string; axis: Axis }

export type Brush = 'blue' | 'green' | 'both';
export const BRUSH_REQUESTS: Record<Brush, Axis[]> = { blue: ['b'], green: ['g'], both: ['b', 'g'] };

export class Doc {
  walls: Wall[] = [];
  laser: Laser | null = null;
  markers: Marker[] = [];
  model = new Model();
  private counter = 0;

  opts: DocOptions;

  constructor(opts: DocOptions) {
    this.opts = opts;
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
  addPointMarker(at: P2, brush: Brush): Marker {
    if (!this.laser) throw new Error('нет лазера');
    const pid = this.newId('P');
    const { g, b } = toLaser(this.laser, at);
    this.model.addPoint(pid, [b, g, this.opts.singleHeight], BRUSH_REQUESTS[brush]);
    const m: Marker = { id: this.newId('M'), x: at.x, y: at.y, pointIds: [pid], lineId: null };
    this.markers.push(m);
    return m;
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

  /** Удалить значок вместе с его точками и векторами, подходящими к ним. */
  removeMarker(markerId: string): void {
    const m = this.marker(markerId);
    const ids = new Set(m.pointIds);
    for (const v of [...this.model.vectors.values()]) {
      if (ids.has(v.from) || ids.has(v.to)) this.model.removeVector(v.id);
    }
    for (const id of ids) this.model.points.delete(id);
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

  /** Все ячейки запросов в порядке заполнения: значки по созданию, точки снизу вверх, оси b, g, h. */
  cells(): Cell[] {
    const out: Cell[] = [];
    for (const m of this.markers) for (const pid of m.pointIds) {
      const p = this.model.points.get(pid)!;
      for (const a of AXES) if (p.axes[a].request) out.push({ point: pid, axis: a });
    }
    return out;
  }

  /** Пустой запрос: по оси есть запрос, а числа автора нет. */
  isEmpty(c: Cell): boolean {
    return this.model.authored(c.point, c.axis) === null;
  }

  /** Следующий пустой запрос после ячейки (по кругу). Без ячейки — первый пустой. */
  nextEmpty(after: Cell | null): Cell | null {
    const cells = this.cells();
    const empties = cells.filter(c => this.isEmpty(c) && !(after && c.point === after.point && c.axis === after.axis));
    if (empties.length === 0) return null;
    if (!after) return empties[0]!;
    const idx = cells.findIndex(c => c.point === after.point && c.axis === after.axis);
    if (idx < 0) return empties[0]!;
    const rank = new Map(cells.map((c, i) => [`${c.point}:${c.axis}`, i]));
    for (const c of empties) if (rank.get(`${c.point}:${c.axis}`)! > idx) return c;
    return empties[0]!;
  }

  setCell(c: Cell, value: number): void {
    this.model.setOwn(c.point, c.axis, value);
  }

  /** Число на всю вертикаль (шапка линии). */
  setHeader(markerId: string, axis: Axis, value: number): boolean {
    const m = this.marker(markerId);
    if (!m.lineId) return false;
    this.model.setHeader(m.lineId, axis, value);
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
    });
  }

  static fromJSON(s: string, opts: DocOptions): Doc {
    const d = new Doc(opts);
    const o = JSON.parse(s) as {
      walls: Wall[]; laser: Laser | null; markers: Marker[]; counter: number;
      points: Point[]; vectors: Vec[]; lines: Line[];
    };
    d.walls = o.walls;
    d.laser = o.laser;
    d.markers = o.markers;
    d.counter = o.counter;
    for (const p of o.points) d.model.points.set(p.id, p);
    for (const v of o.vectors) d.model.vectors.set(v.id, v);
    for (const l of o.lines) d.model.lines.set(l.id, l);
    return d;
  }

  /** Точка на значке по высоте: подпись для меню. */
  pointLabel(m: Marker, pointId: string): string {
    if (m.pointIds.length === 1) return 'Точка';
    return ['Низ', 'Середина', 'Верх'][m.pointIds.indexOf(pointId)] ?? 'Точка';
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
