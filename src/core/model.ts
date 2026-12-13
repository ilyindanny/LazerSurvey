import { DensityCloud3D, FloorSurface } from './cloud.ts';
import { AXES, AXIS_INDEX, crossAxis, isPlanar } from './types.ts';
import type { Axis, Origin, V3 } from './types.ts';

/** Задающий источник оси: свои числа точки (включая шапку линии), один вектор или никто (тогда поле). Решение 001. */
export type Source = { kind: 'own' } | { kind: 'vector'; vector: string } | null;

/**
 * Как введено число по высоте. Внутри ядра нуль высоты — горизонт лазера; всё, что видит автор и DXF, считается от пола для отсчёта.
 * ref — от пола для отсчёта (общая горизонталь, число «от пола»); horizon — от горизонта вверх или вниз (знак по эскизу);
 * under — от пола под точкой (дальномер стоит на полу).
 */
export type HMode = 'horizon' | 'ref' | 'under';

export interface HeightsInfo {
  /** Высота горизонта лазера над полом для отсчёта (мм). */
  dRef: number;
  /** Замер пола, ближайший к перекрестию, от которого идёт отсчёт; null — замеров пола нет, взят запасной. */
  refPoint: string | null;
  floorsUsed: number;
  /** Пол под местом (b, g) относительно пола для отсчёта (мм). */
  floorH(b: number, g: number): number;
}

export interface AxisState {
  /** Запрос: «эту ось я собираюсь мерить сам» (решение 014). */
  request: boolean;
  /** Собственное число точки. Если источник — вектор, это число только проверка. */
  own: number | null;
  source: Source;
  /** Только для высоты: как введено число. По умолчанию ref. */
  mode?: HMode;
}

export interface Point {
  id: string;
  /** Нарисованное положение в системе лазера (b, g, h), на глаз. Нужно полю. */
  sketch: V3;
  axes: Record<Axis, AxisState>;
  line: string | null;
  /** Общая горизонталь (линия из панели высот), на которой стоит точка. */
  hline?: string | null;
  /** Замер пола: число — «от горизонта вниз до пола». */
  floor?: boolean;
}

export interface Vec {
  id: string;
  from: string;
  to: string;
  /** Какую ось задаёт вектор у цели — его цвет (решение 003). */
  axis: Axis;
  length: number | null;
  /** Направление прострела вдоль оси: +1 или -1. Автор знаков не вводит (013). */
  sign: 1 | -1;
  /** Прямой прострел: поперечная ось цели берётся от источника. */
  direct: boolean;
  /** Векторы одной колонки (от вертикали в вертикаль) делят группу: общая шапка длины. */
  group?: string;
  /** Галочка «задающий», тронутая автором: true — задаёт, false — только проверка; нет — решает порядок ввода (019). */
  setter?: boolean;
  /** Запрос на ось у цели включил сам вектор: при смене цвета запрос переезжает вместе с ним. */
  asked?: boolean;
}

/** Шапка линии: одно число на вертикаль или горизонталь. Источник тот же, что у собственных чисел точки (019, З1). */
export interface Line {
  id: string;
  kind: 'vertical' | 'horizontal';
  points: string[];
  axis: Axis | null;
  value: number | null;
}

export interface Check {
  kind: 'own' | 'vector';
  value: number;
  /** Разница с сохраняемым числом (решение 008). */
  diff: number;
  vector?: string;
}

export interface Resolved {
  value: number;
  origin: Origin;
  source: Source;
  checks: Check[];
}

type Key = string;
const key = (p: string, a: Axis): Key => `${p}:${a}`;

export class Model {
  /** Настройки высот: запасная высота горизонта над полом, пока нет ни одного замера пола. */
  cfg = { fallbackHorizon: 1100, vectorSetsRequest: true };
  points = new Map<string, Point>();
  vectors = new Map<string, Vec>();
  lines = new Map<string, Line>();

  // ---------- построение ----------

  /** Все точки одинаковы; кисти различаются только запросами. */
  addPoint(id: string, sketch: V3, requests: Axis[] = []): Point {
    if (this.points.has(id)) throw new Error(`точка ${id} уже есть`);
    const axes = {} as Record<Axis, AxisState>;
    for (const a of AXES) axes[a] = { request: requests.includes(a), own: null, source: null };
    const p: Point = { id, sketch: [...sketch], axes, line: null };
    this.points.set(id, p);
    return p;
  }

  setRequest(point: string, axis: Axis, on: boolean): void {
    this.pt(point).axes[axis].request = on;
  }

  addLine(id: string, kind: 'vertical' | 'horizontal', points: string[]): Line {
    const line: Line = { id, kind, points: [...points], axis: null, value: null };
    for (const pid of points) this.pt(pid).line = id;
    this.lines.set(id, line);
    return line;
  }

  /** Одно число на всю линию. Точки, у которых по этой оси ещё нет задающего, берут его своим числом. */
  setHeader(lineId: string, axis: Axis, value: number): void {
    const line = this.lines.get(lineId);
    if (!line) throw new Error(`нет линии ${lineId}`);
    if (line.axis && line.axis !== axis) {
      // шапка перешла на другую ось: прежняя больше не задаёт числа
      for (const pid of line.points) {
        const st = this.pt(pid).axes[line.axis];
        if (st.source?.kind === 'own' && st.own === null) st.source = null;
      }
    }
    line.axis = axis;
    line.value = value;
    for (const pid of line.points) {
      const st = this.pt(pid).axes[axis];
      if (!st.source) st.source = { kind: 'own' };
    }
  }

  /** Стереть число линии: точки, у которых оно было единственным своим числом, переходят на поле. */
  clearHeader(lineId: string): void {
    const line = this.lines.get(lineId);
    if (!line || !line.axis) return;
    const axis = line.axis;
    line.value = null;
    for (const pid of line.points) {
      const st = this.pt(pid).axes[axis];
      if (st.source?.kind === 'own' && st.own === null) st.source = null;
    }
  }

  /** Собственное число точки. Если по оси уже есть задающий вектор, число становится проверкой (019). */
  setOwn(point: string, axis: Axis, value: number | null, mode?: HMode): void {
    const st = this.pt(point).axes[axis];
    st.own = value;
    if (axis === 'h' && mode) st.mode = mode;
    if (value === null) {
      if (st.source?.kind === 'own' && this.ownValue(point, axis) === null) st.source = null;
    } else if (!st.source) {
      st.source = { kind: 'own' };
    }
  }

  addVector(v: { id: string; from: string; to: string; axis: Axis; length?: number | null; sign?: 1 | -1; direct?: boolean; group?: string }): Vec {
    if (this.vectors.has(v.id)) throw new Error(`вектор ${v.id} уже есть`);
    this.pt(v.from);
    this.pt(v.to);
    const vec: Vec = {
      id: v.id, from: v.from, to: v.to, axis: v.axis,
      length: null, sign: v.sign ?? 1, direct: v.direct ?? true,
    };
    if (v.group) vec.group = v.group;
    this.vectors.set(vec.id, vec);
    if (v.length !== undefined && v.length !== null) this.setVectorLength(vec.id, v.length);
    return vec;
  }

  /** Длина введена: вектор в пустую ось становится задающим, в занятую — проверочным (019), если не замыкает кольцо. */
  setVectorLength(id: string, length: number | null): void {
    const v = this.vec(id);
    v.length = length;
    const st = this.pt(v.to).axes[v.axis];
    if (length === null) {
      if (st.source?.kind === 'vector' && st.source.vector === id) st.source = this.ownValue(v.to, v.axis) !== null ? { kind: 'own' } : null;
      return;
    }
    if ((v.setter === true || (!st.source && v.setter !== false)) && this.canBeSetter(id)) st.source = { kind: 'vector', vector: id };
  }

  /** Галочка «задающий»: исключающая по оси. Возвращает false, если замкнула бы кольцо. */
  setSetter(vectorId: string): boolean {
    const v = this.vec(vectorId);
    if (!this.canBeSetter(vectorId)) return false;
    v.setter = true;
    // пока длины нет, галочка только запоминается: задавать нечем
    if (v.length !== null) this.pt(v.to).axes[v.axis].source = { kind: 'vector', vector: vectorId };
    return true;
  }

  /** Снять галочку «задающий»: вектор остаётся проверкой, ось падает на свои числа или на поле. */
  unsetSetter(vectorId: string): void {
    const v = this.vec(vectorId);
    v.setter = false;
    this.release(v);
  }

  /** Как показывать галочку: задаёт сейчас или (без длины) будет задавать, когда длину введут. */
  isSetter(vectorId: string): boolean {
    const v = this.vec(vectorId);
    const src = this.pt(v.to).axes[v.axis].source;
    if (v.length !== null) return src?.kind === 'vector' && src.vector === vectorId;
    return v.setter === true || (v.setter !== false && !src && this.canBeSetter(vectorId));
  }

  /** Прямой прострел (параллельно лучу): передавать ли цели поперечную ось источника. */
  setDirect(vectorId: string, on: boolean): void {
    this.vec(vectorId).direct = on;
  }

  /** Смена цвета: вектор уходит с прежней оси цели и встаёт на новую. Источник не меняется. */
  setVectorAxis(vectorId: string, axis: Axis, sign: 1 | -1): void {
    const v = this.vec(vectorId);
    v.sign = sign;
    if (v.axis === axis) return;
    this.release(v);
    const to = this.pt(v.to);
    const old = v.axis;
    const othersNeed = [...this.vectors.values()].some(x => x !== v && x.to === v.to && x.axis === old);
    if (v.asked && !othersNeed && to.axes[old].own === null) to.axes[old].request = false;
    v.axis = axis;
    // ожидание ставит вектор, только если это включено (решение 028); чужие пометки автора не трогаем
    if (this.cfg.vectorSetsRequest) {
      v.asked = !to.axes[axis].request;
      to.axes[axis].request = true;
    } else v.asked = false;
    this.setVectorLength(vectorId, v.length);
  }

  private release(v: Vec): void {
    const st = this.pt(v.to).axes[v.axis];
    if (st.source?.kind === 'vector' && st.source.vector === v.id) st.source = this.ownValue(v.to, v.axis) !== null ? { kind: 'own' } : null;
  }

  /** Заранее по графу: не замкнёт ли этот вектор кольцо зависимостей. */
  canBeSetter(vectorId: string): boolean {
    const v = this.vec(vectorId);
    return !this.reaches(key(v.from, v.axis), key(v.to, v.axis), new Set(), vectorId);
  }

  /** Удаление уносит только вектор (решение 002): ось падает на свои числа точки, а без них — на поле. */
  removeVector(id: string): void {
    const v = this.vec(id);
    this.vectors.delete(id);
    const st = this.pt(v.to).axes[v.axis];
    if (st.source?.kind === 'vector' && st.source.vector === id) {
      st.source = this.ownValue(v.to, v.axis) !== null ? { kind: 'own' } : null;
    }
  }

  // ---------- высоты ----------

  setFloor(point: string, on: boolean): void {
    this.pt(point).floor = on;
  }

  /** Общая горизонталь из панели высот: число от пола для отсчёта (решение 019, З1). */
  addHeightLine(id: string, value: number): Line {
    const line: Line = { id, kind: 'horizontal', points: [], axis: 'h', value };
    this.lines.set(id, line);
    return line;
  }

  /** Точка встаёт на горизонталь и получает высоту от неё, если по оси высоты ещё нет задающего. */
  attachToHeightLine(point: string, lineId: string): void {
    const p = this.pt(point);
    const line = this.lines.get(lineId);
    if (!line || line.kind !== 'horizontal') throw new Error(`нет горизонтали ${lineId}`);
    if (!line.points.includes(point)) line.points.push(point);
    p.hline = lineId;
    if (!p.axes.h.source) p.axes.h.source = { kind: 'own' };
  }

  detachFromHeightLine(point: string): void {
    const p = this.pt(point);
    if (!p.hline) return;
    const line = this.lines.get(p.hline);
    if (line) line.points = line.points.filter(x => x !== point);
    p.hline = null;
    if (p.axes.h.source?.kind === 'own' && this.ownValue(point, 'h') === null) p.axes.h.source = null;
  }

  /** Горизонт лазера, пол для отсчёта и поверхность пола — по замерам пола (решение 010). */
  heightsInfo(): HeightsInfo {
    const floors = [...this.points.values()].filter(p => p.floor && p.axes.h.own !== null);
    if (floors.length === 0) return { dRef: this.cfg.fallbackHorizon, refPoint: null, floorsUsed: 0, floorH: () => 0 };
    // ближайший к перекрестию лазера — к началу системы лазера (b = g = 0)
    let ref = floors[0]!;
    let best = Infinity;
    for (const p of floors) {
      const d = Math.hypot(p.sketch[0], p.sketch[1]);
      if (d < best) { best = d; ref = p; }
    }
    const dRef = ref.axes.h.own!;
    const surface = new FloorSurface();
    surface.fit(floors.map(p => [p.sketch[1], p.sketch[0], -p.axes.h.own!] as V3)); // [g, b, z от горизонта]
    return { dRef, refPoint: ref.id, floorsUsed: floors.length, floorH: (b, g) => surface.heightAt(g, b) + dRef };
  }

  /** Высота от пола для отсчёта по тому, как ввёл автор (три способа, `HMode`). null — числа автора нет. */
  ownHeight(point: string): number | null {
    const p = this.pt(point);
    const info = this.heightsInfo();
    if (p.floor) return p.axes.h.own === null ? null : info.dRef - p.axes.h.own;
    const raw = this.ownValue(point, 'h');
    if (raw === null) return null;
    const mode: HMode = p.axes.h.own !== null ? (p.axes.h.mode ?? 'ref') : 'ref';
    if (mode === 'horizon') return info.dRef + (p.sketch[2] >= info.dRef ? 1 : -1) * raw; // знак по эскизу (решение 013)
    if (mode === 'under') return info.floorH(p.sketch[0], p.sketch[1]) + raw;
    return raw;
  }

  // ---------- чтение ----------

  /** Собственное число: своё у точки, иначе шапка её линии по этой оси. */
  ownValue(point: string, axis: Axis): number | null {
    const p = this.pt(point);
    if (p.axes[axis].own !== null) return p.axes[axis].own;
    if (axis === 'h') {
      const hl = p.hline ? this.lines.get(p.hline) : undefined;
      return hl && hl.value !== null ? hl.value : null;
    }
    const line = p.line ? this.lines.get(p.line) : undefined;
    if (line && line.axis === axis && line.value !== null) return line.value;
    return null;
  }

  /** Число, введённое автором по оси (своё или от вектора), без поля. null — вводил не автор. */
  authored(point: string, axis: Axis, visiting: Set<Key> = new Set()): number | null {
    const k = key(point, axis);
    if (visiting.has(k)) return null;
    visiting.add(k);
    try {
      const st = this.pt(point).axes[axis];
      if (st.source?.kind === 'own') return axis === 'h' ? this.ownHeight(point) : this.ownValue(point, axis);
      if (st.source?.kind === 'vector') {
        const v = this.vec(st.source.vector);
        if (v.length === null) return null;
        const base = this.authored(v.from, v.axis, visiting);
        return base === null ? null : base + v.sign * v.length;
      }
      // Поперечная ось прямого вектора переходит молча (З3)
      const cross = this.crossSource(point, axis);
      if (cross) return this.authored(cross.from, axis, visiting);
      return null;
    } finally {
      visiting.delete(k);
    }
  }

  /** Все числа по оси, кроме задающего, с разницей против сохраняемого. */
  checks(point: string, axis: Axis, value: number): Check[] {
    const st = this.pt(point).axes[axis];
    const out: Check[] = [];
    const own = axis === 'h' ? this.ownHeight(point) : this.ownValue(point, axis);
    if (own !== null && st.source?.kind !== 'own') out.push({ kind: 'own', value: own, diff: own - value });
    if (axis === 'h') {
      // своё число точки задаёт, а горизонталь, на которую её поставили, проверяет
      const p = this.pt(point);
      const hl = p.hline ? this.lines.get(p.hline) : undefined;
      if (hl && hl.value !== null && p.axes.h.own !== null && !p.floor) out.push({ kind: 'own', value: hl.value, diff: hl.value - value });
    }
    for (const v of this.vectors.values()) {
      if (v.to !== point || v.axis !== axis || v.length === null) continue;
      if (st.source?.kind === 'vector' && st.source.vector === v.id) continue;
      const base = this.authored(v.from, axis);
      if (base === null) continue;
      const val = base + v.sign * v.length;
      out.push({ kind: 'vector', vector: v.id, value: val, diff: val - value });
    }
    return out;
  }

  /** Решение всей модели: числа автора, где их нет — поле (решения 004, 016). */
  solve(): Map<string, Record<Axis, Resolved>> {
    const pts = [...this.points.values()];
    const known = new Map<string, (number | null)[]>();
    for (const p of pts) known.set(p.id, AXES.map(a => this.authored(p.id, a)));

    // Опоры поля: точки с хотя бы одним числом автора; чего нет — берём с эскиза.
    const sketch: V3[] = [];
    const real: V3[] = [];
    for (const p of pts) {
      const k = known.get(p.id)!;
      if (k.every(x => x === null)) continue;
      sketch.push([...p.sketch]);
      real.push([k[0] ?? p.sketch[0], k[1] ?? p.sketch[1], k[2] ?? p.sketch[2]]);
    }
    const cloud = new DensityCloud3D();
    cloud.fit(sketch, real);

    const result = new Map<string, Record<Axis, Resolved>>();
    for (const p of pts) {
      const k = known.get(p.id)!;
      const field = cloud.eval(p.sketch);
      const r = {} as Record<Axis, Resolved>;
      for (const a of AXES) {
        const i = AXIS_INDEX[a];
        const auth = k[i];
        const value = auth ?? field[i]!;
        r[a] = {
          value,
          origin: auth === null ? 'field' : 'author',
          source: this.sourceOf(p.id, a),
          checks: this.checks(p.id, a, value),
        };
      }
      result.set(p.id, r);
    }
    return result;
  }

  /** Оси с запросом, по которым пока работает поле, а не число автора (решение 014). */
  unmetRequests(): { point: string; axis: Axis }[] {
    const out: { point: string; axis: Axis }[] = [];
    for (const p of this.points.values()) {
      for (const a of AXES) if (p.axes[a].request && this.authored(p.id, a) === null) out.push({ point: p.id, axis: a });
    }
    return out;
  }

  // ---------- внутреннее ----------

  private sourceOf(point: string, axis: Axis): Source {
    const st = this.pt(point).axes[axis];
    if (st.source) return st.source;
    const cross = this.crossSource(point, axis);
    return cross ? { kind: 'vector', vector: cross.id } : null;
  }

  /** Прямой вектор в точку, у которого эта ось — поперечная и у самой точки не задана. */
  private crossSource(point: string, axis: Axis): Vec | null {
    if (!isPlanar(axis)) return null;
    for (const v of this.vectors.values()) {
      if (v.to === point && v.direct && crossAxis(v.axis) === axis) return v;
    }
    return null;
  }

  /** Достижима ли цель по зависимостям от начала. `skip` — вектор, который ещё не считается источником. */
  private reaches(from: Key, target: Key, seen: Set<Key>, skip: string): boolean {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    const [pid, axis] = from.split(':') as [string, Axis];
    const st = this.pt(pid).axes[axis];
    if (st.source?.kind === 'own') return false;
    if (st.source?.kind === 'vector' && st.source.vector !== skip) {
      const v = this.vec(st.source.vector);
      return this.reaches(key(v.from, v.axis), target, seen, skip);
    }
    if (!st.source) {
      const cross = this.crossSource(pid, axis);
      if (cross) return this.reaches(key(cross.from, axis), target, seen, skip);
    }
    return false;
  }

  private pt(id: string): Point {
    const p = this.points.get(id);
    if (!p) throw new Error(`нет точки ${id}`);
    return p;
  }

  private vec(id: string): Vec {
    const v = this.vectors.get(id);
    if (!v) throw new Error(`нет вектора ${id}`);
    return v;
  }
}
