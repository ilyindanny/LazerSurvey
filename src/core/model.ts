import { DensityCloud3D } from './cloud.ts';
import { AXES, AXIS_INDEX, crossAxis, isPlanar } from './types.ts';
import type { Axis, Origin, V3 } from './types.ts';

/** Задающий источник оси: свои числа точки (включая шапку линии), один вектор или никто (тогда поле). Решение 001. */
export type Source = { kind: 'own' } | { kind: 'vector'; vector: string } | null;

export interface AxisState {
  /** Запрос: «эту ось я собираюсь мерить сам» (решение 014). */
  request: boolean;
  /** Собственное число точки. Если источник — вектор, это число только проверка. */
  own: number | null;
  source: Source;
}

export interface Point {
  id: string;
  /** Нарисованное положение в системе лазера (b, g, h), на глаз. Нужно полю. */
  sketch: V3;
  axes: Record<Axis, AxisState>;
  line: string | null;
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

  /** Собственное число точки. Если по оси уже есть задающий вектор, число становится проверкой (019). */
  setOwn(point: string, axis: Axis, value: number | null): void {
    const st = this.pt(point).axes[axis];
    st.own = value;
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
    if (!st.source && this.canBeSetter(id)) st.source = { kind: 'vector', vector: id };
  }

  /** Галочка «задающий»: исключающая по оси. Возвращает false, если замкнула бы кольцо. */
  setSetter(vectorId: string): boolean {
    const v = this.vec(vectorId);
    if (v.length === null || !this.canBeSetter(vectorId)) return false;
    this.pt(v.to).axes[v.axis].source = { kind: 'vector', vector: vectorId };
    return true;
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

  // ---------- чтение ----------

  /** Собственное число: своё у точки, иначе шапка её линии по этой оси. */
  ownValue(point: string, axis: Axis): number | null {
    const p = this.pt(point);
    if (p.axes[axis].own !== null) return p.axes[axis].own;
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
      if (st.source?.kind === 'own') return this.ownValue(point, axis);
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
    const own = this.ownValue(point, axis);
    if (own !== null && st.source?.kind !== 'own') out.push({ kind: 'own', value: own, diff: own - value });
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
