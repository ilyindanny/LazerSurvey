/**
 * Чертёж (трёхмерный DXF) — единственная истина. Всё в системе лазера, мм.
 * Узел — точка чертежа. Линия — отрезок между узлами. Грань — плоский многоугольник по узлам (стена, пол, потолок,
 * затянутая полилиния). Ровный объект — группа узлов, линий и граней, которая живёт как одно тело (кубик, окно, розетка).
 * Заготовки (стена, комната, кубик) — только способ создать много узлов и линий за раз.
 */
import { add, cols, cross, dist, dot, mean, norm, scale, sub, unit, UP, type M3, type V3 } from './vec.ts';

export type Axis = 0 | 1 | 2;

/**
 * Узел. side — сторона от лучей, которую узел помнит, стоя на луче (решение 067): пересчёт остановил его на луче, но
 * сторону меняет только рука. По оси, где узел дальше SAME_MM от луча, сторона — по положению.
 */
export interface Node { id: string; p: V3; side?: V3 }
/**
 * Одно место (мм): ближе этого — одно и то же — точка на точке, точка на луче, на линии, на грани, грань плоская.
 * Десятая миллиметра — уже разница (автор пишет десятые), сотые не пишут (решение 083).
 */
export const SAME_MM = 0.01;
/** Сторона узла от луча оси a: +1, −1; 0 — стоит на луче и стороны не помнит. */
export function sideOf(n: Node, a: Axis): number {
  const v = n.p[a]!; return Math.abs(v) > SAME_MM ? Math.sign(v) : n.side?.[a] ?? 0;
}
export interface Line { id: string; a: string; b: string }
/** Грань: обход границы (узлы по порядку, включая точки на рёбрах) и точки внутри. */
export interface Face { id: string; loop: string[]; inner: string[]; obj?: string }

/** Как ровный объект держится за основу (направленная приклейка). */
export interface Attach {
  parent: { face: string } | { obj: string };
  /** Какой гранью объект касается основы: задней (к стене), верхней (к потолку), нижней (на полу или на кубике). */
  contact: 'back' | 'top' | 'bottom';
}
export interface Obj {
  id: string;
  nodes: string[]; lines: string[]; faces: string[];
  /** Оси объекта (столбцы): вдоль, наружу (от основы), вверх. */
  axes: M3;
  attach?: Attach;
  /** Поворот: вместе с основой; только вокруг вертикали; любой; никакого. */
  turn: 'parent' | 'yaw' | 'free' | 'none';
}

/**
 * Связь «на линии»: узел поставлен на линию — остаётся на прямой от from к to, на прежнем расстоянии d от from
 * (ближнего конца). Сдвиг узла рукой её снимает.
 */
export type Relation = { kind: 'on'; a: string; from: string; to: string; d: number };

/** Замеры автора. */
export type Meas =
  | { kind: 'coord'; id: string; node: string; axis: Axis; value: number; col?: string }   // col — число от шапки вертикали (099)
  | { kind: 'vector'; id: string; from: string; to: string; length: number | null; axis: Axis; setter?: boolean; grp?: string; head?: boolean; off?: V3; since?: number };   // grp, head — во всю вертикаль (100); off — на рожках (101); since — когда ввели длину (порядок ввода, 118)

/**
 * Ноль автора (решение 069) — только знак вида, не точка чертежа: at — где он в системе лазера, angle — поворот вида
 * относительно лучей (радианы). От него стоит сцена на экране и считается DXF. Ничего в нём не выбирается.
 */
export interface Zero { at: V3; angle: number }
/** Ноль в записи до 069: узел чертежа (и узел фронта). */
interface ZeroOld { node: string; dir?: string; angle?: number }

/**
 * Лазер (research/016-laser): в математике он — ноль, его лучи — оси. Здесь — только как стоит сам прибор: на сколько
 * четвертей оборота он повёрнут относительно цветов (цвет — по роли луча: синий ближе к фронту чертежа). От этого —
 * в какой четверти корпус и какая лампа светит каким лучом.
 */
export interface Laser { turn: number }

/** Чертёж в виде данных — для хранения и отмены. */
/**
 * Вертикаль (099): точки одна над другой, снизу вверх (касание точкой по стене ставит их от пола до верха), и шапка —
 * одно число на синюю и зелёную оси для всех её точек. Точки — обычные точки стены и линий: свои числа ломают вертикаль
 * в ломаную, она так и рисуется.
 */
export interface Col { id: string; pts: string[]; head: [number | null, number | null] }
/**
 * Вектор во всю вертикаль (100): один вектор на экране — пары «точка вертикали → её ответная точка» снизу вверх, у
 * каждой своя длина; шапка — одна длина всем парам без своей; at — высота вида, на которой он нарисован.
 */
export interface VCol { id: string; pairs: string[]; head: number | null; at: number; seen: string[]; off?: V3 }   // seen — точки источника, которые он уже видел (101)

export interface SceneData {
  format: 'laser-survey-scene'; version: 1; seq: number;
  nodes: ([string, V3] | [string, V3, V3])[]; lines: Line[]; faces: Face[]; objs: Obj[]; rels: Relation[]; meas: Meas[]; zero?: Zero | ZeroOld; laser?: Laser;
  /** Запросы точек: узел → оси битами (1 — синяя, 2 — зелёная, 4 — высота). */
  req?: [string, number][];
  /** Точки на ножке: точка → соседка, у которой она стоит (093). */
  stalks?: [string, string][];
  /** Вертикали (099). */
  cols?: Col[];
  /** Векторы во всю вертикаль (100). */
  vcols?: VCol[];
  /** Высоты ответных точек — до 108 хранились; теперь их даёт вектор, при чтении не нужны. */
  ties?: [string, string][];
}

export class Scene {
  nodes = new Map<string, Node>();
  lines = new Map<string, Line>();
  faces = new Map<string, Face>();
  objs = new Map<string, Obj>();
  rels: Relation[] = [];
  meas: Meas[] = [];
  /**
   * Запросы (решение 014): оси, которые автор собирается мерить, — галочки ожидания (узел → оси битами). Пересчёт их не
   * читает: они для автора (незаполненная точка видна иначе) и для проверки (ось с запросом ждёт число автора, не поля).
   */
  req = new Map<string, number>();
  /**
   * Точки на ножке (093, spec/point.md, решение 015): точка → соседка. Едет за соседкой, свои числа двигают только её; стену
   * не держит и не тянет (не точка грани), в DXF — на своём слое с ножкой.
   */
  stalks = new Map<string, string>();
  /** Вертикали (099): id → точки снизу вверх и шапка. */
  cols = new Map<string, Col>();
  /** Векторы во всю вертикаль (100). */
  vcols = new Map<string, VCol>();
  zero?: Zero;
  laser: Laser = { turn: 0 };
  private seq = 0;

  newId(p: string): string { return `${p}${++this.seq}`; }
  /** Длина вектора (118): от пустой к числу — отметка порядка ввода (since), к пустой — отметка уходит; та же нумерация,
   *  что у новых чисел, — «первое число» считается по порядку ввода, а не по тому, когда вектор нарисовали. */
  lengthOf(m: Extract<Meas, { kind: 'vector' }>, length: number | null): void {
    if (length === null) delete m.since; else if (m.length === null) m.since = ++this.seq;
    m.length = length;
  }

  clone(): Scene {
    const s = new Scene();
    for (const [k, n] of this.nodes) s.nodes.set(k, n.side ? { id: n.id, p: [...n.p] as V3, side: [...n.side] as V3 } : { id: n.id, p: [...n.p] as V3 });
    for (const [k, l] of this.lines) s.lines.set(k, { ...l });
    for (const [k, f] of this.faces) s.faces.set(k, { ...f, loop: [...f.loop], inner: [...f.inner] });
    for (const [k, o] of this.objs) s.objs.set(k, { ...o, nodes: [...o.nodes], lines: [...o.lines], faces: [...o.faces], axes: [...o.axes] as M3, attach: o.attach ? { ...o.attach } : undefined });
    s.rels = this.rels.map(r => ({ ...r })); s.meas = this.meas.map(m => ({ ...m }));
    for (const [k, m] of this.req) if (this.nodes.has(k)) s.req.set(k, m);
    for (const [k, m] of this.stalks) if (this.nodes.has(k) && this.nodes.has(m)) s.stalks.set(k, m);
    for (const c of this.cols.values()) s.cols.set(c.id, { id: c.id, pts: [...c.pts], head: [...c.head] as Col['head'] });
    for (const g of this.vcols.values()) s.vcols.set(g.id, { ...g, pairs: [...g.pairs], seen: [...g.seen], ...(g.off ? { off: [...g.off] as V3 } : {}) });
    if (this.zero) s.zero = { at: [...this.zero.at] as V3, angle: this.zero.angle };
    s.laser = { ...this.laser }; s.seq = this.seq;
    return s;
  }

  toJSON(): SceneData {
    const c = this.clone();
    return { format: 'laser-survey-scene', version: 1, seq: c.seq, nodes: [...c.nodes.values()].map(n => (n.side ? [n.id, n.p, n.side] : [n.id, n.p])), lines: [...c.lines.values()],
      faces: [...c.faces.values()], objs: [...c.objs.values()], rels: c.rels, meas: c.meas, zero: c.zero, laser: c.laser, ...(c.req.size ? { req: [...c.req] } : {}), ...(c.stalks.size ? { stalks: [...c.stalks] } : {}), ...(c.cols.size ? { cols: [...c.cols.values()] } : {}),
      ...(c.vcols.size ? { vcols: [...c.vcols.values()] } : {}) };
  }

  static fromJSON(d: SceneData): Scene {
    if (d?.format !== 'laser-survey-scene' || d.version !== 1) throw new Error('это не чертёж Laser Survey');
    const s = new Scene();
    for (const [id, p, side] of d.nodes) s.nodes.set(id, side ? { id, p: [p[0], p[1], p[2]], side: [side[0], side[1], side[2]] } : { id, p: [p[0], p[1], p[2]] });
    for (const l of d.lines) s.lines.set(l.id, { ...l });
    for (const f of d.faces) s.faces.set(f.id, { ...f, loop: [...f.loop], inner: [...f.inner] });
    for (const o of d.objs) s.objs.set(o.id, { ...o, nodes: [...o.nodes], lines: [...o.lines], faces: [...o.faces], axes: [...o.axes] as M3, attach: o.attach ? { ...o.attach } : undefined });
    // связи — только «на линии»: прежних «вертикаль», «уровень» больше нет (083; приложение их не писало)
    s.rels = d.rels.filter(r => r.kind === 'on').map(r => ({ ...r })); s.meas = d.meas.map(m => ({ ...m })); s.seq = d.seq;
    for (const [k, m] of d.req ?? []) if (s.nodes.has(k) && m) s.req.set(k, m);
    for (const [k, m] of d.stalks ?? []) if (s.nodes.has(k) && s.nodes.has(m)) s.stalks.set(k, m);
    for (const c of d.cols ?? []) { const pts = c.pts.filter(id => s.nodes.has(id)); if (pts.length) s.cols.set(c.id, { id: c.id, pts, head: [c.head[0] ?? null, c.head[1] ?? null] }); }
    for (const g of d.vcols ?? []) {
      const pairs = g.pairs.filter(id => s.meas.some(m => m.id === id)); if (!pairs.length) continue;
      const seen = g.seen ?? pairs.map(id => { const m = s.meas.find(x => x.id === id); return m && m.kind === 'vector' ? m.from : ''; });
      s.vcols.set(g.id, { id: g.id, pairs, head: g.head ?? null, at: g.at ?? 0, seen: [...seen], ...(g.off ? { off: [g.off[0], g.off[1], g.off[2]] as V3 } : {}) });
    }
    if (d.zero && 'at' in d.zero) s.zero = { at: [d.zero.at[0], d.zero.at[1], d.zero.at[2]], angle: d.zero.angle };
    else if (d.zero) {                                                   // до 069 ноль был узлом: знак встаёт туда же, узел остаётся узлом
      const z = d.zero, o = s.nodes.get(z.node)?.p ?? [0, 0, 0], q = z.dir && z.dir !== z.node ? s.nodes.get(z.dir)?.p : undefined;
      const h = q ? [q[0] - o[0], q[1] - o[1]] : null, dirOk = !!h && Math.hypot(h[0]!, h[1]!) > 1e-6;
      s.zero = { at: [o[0], o[1], o[2]], angle: dirOk ? Math.atan2(-h![0]!, h![1]!) : z.angle ?? 0 };
    }
    if (d.laser) s.laser = { ...d.laser };
    return s;
  }

  p(id: string): V3 { const n = this.nodes.get(id); if (!n) throw new Error(`нет узла ${id}`); return n.p; }

  /** Узел в точке; если там уже есть узел — тот же (прилипание). */
  node(p: V3, id?: string): string {
    for (const n of this.nodes.values()) if (dist(n.p, p) <= SAME_MM) return n.id;
    const nid = id ?? this.newId('n');
    this.nodes.set(nid, { id: nid, p: [...p] as V3 });
    return nid;
  }

  line(a: string, b: string, id?: string): string {
    for (const l of this.lines.values()) if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) return l.id;
    const lid = id ?? this.newId('l');
    this.lines.set(lid, { id: lid, a, b });
    return lid;
  }

  face(loop: string[], id?: string, obj?: string): string {
    const fid = id ?? this.newId('f');
    this.faces.set(fid, { id: fid, loop: [...loop], inner: [], obj });
    for (let i = 0; i < loop.length; i++) this.line(loop[i]!, loop[(i + 1) % loop.length]!);
    return fid;
  }

  // ---------- заготовки ----------

  /** Стена: отрезок плана (b, g) от a до b, от низа z0 высотой h. Углы, совпавшие с соседними, общие. */
  wall(a: [number, number], b: [number, number], h: number, z0 = 0, id?: string): string {
    const n = [this.node([a[0], a[1], z0]), this.node([b[0], b[1], z0]), this.node([b[0], b[1], z0 + h]), this.node([a[0], a[1], z0 + h])];
    return this.face(n, id);
  }

  /** Комната: стены по замкнутому контуру плана, пол и потолок. Возвращает id граней. */
  room(plan: [number, number][], h: number, opts: { floor?: boolean; ceiling?: boolean; closed?: boolean } = {}): { walls: string[]; floor?: string; ceiling?: string } {
    const closed = opts.closed ?? true;
    const walls: string[] = [];
    const m = closed ? plan.length : plan.length - 1;
    for (let i = 0; i < m; i++) walls.push(this.wall(plan[i]!, plan[(i + 1) % plan.length]!, h));
    const out: { walls: string[]; floor?: string; ceiling?: string } = { walls };
    if (closed && opts.floor) out.floor = this.face(plan.map(q => this.node([q[0], q[1], 0])));
    if (closed && opts.ceiling) out.ceiling = this.face(plan.map(q => this.node([q[0], q[1], h])));
    return out;
  }

  /**
   * Ровный объект-кубик. Задаётся опорной точкой (левый нижний угол грани касания), осями «вдоль, наружу, вверх»
   * и размерами. Создаёт 8 узлов, 12 линий, 6 граней, принадлежащих объекту.
   */
  box(origin: V3, along: V3, out: V3, size: [number, number, number], opts: { id?: string; attach?: Attach; turn?: Obj['turn'] } = {}): string {
    const oid = opts.id ?? this.newId('o');
    const u = unit(along), o = unit(out);
    const w0 = unit(cross(u, o)); const w = dot(w0, UP) < -1e-9 ? scale(w0, -1) : w0; // третья ось — вверх, если возможно
    const [L, D, Hh] = size;
    const corner = (i: number, j: number, k: number): V3 => add(add(add(origin, scale(u, i * L)), scale(o, j * D)), scale(w, k * Hh));
    const ids: string[] = [];
    for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const id = `${oid}.${i}${j}${k}`; this.nodes.set(id, { id, p: corner(i, j, k) }); ids.push(id);
    }
    const c = (i: number, j: number, k: number): string => ids[4 * k + 2 * j + i]!;
    const faces = [
      [c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)], // задняя (касание)
      [c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0)], // лицевая
      [c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0)], // левая
      [c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1)], // правая
      [c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0)], // нижняя
      [c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)], // верхняя
    ];
    const fids = faces.map((f, i) => this.face(f, `${oid}.f${i}`, oid));
    const lines = new Set<string>();
    for (const f of faces) for (let i = 0; i < 4; i++) lines.add(this.line(f[i]!, f[(i + 1) % 4]!));
    this.objs.set(oid, { id: oid, nodes: ids, lines: [...lines], faces: fids, axes: cols(u, o, w), attach: opts.attach, turn: opts.turn ?? (opts.attach ? 'parent' : 'yaw') });
    return oid;
  }

  /**
   * Ровный объект на грани стены: «along» мм вдоль стены от её первого угла, «height» мм от низа стены.
   * Объект встаёт задней гранью на плоскость стены (наружу — в комнату) и приклеивается к ней.
   */
  boxOnFace(face: string, along: number, height: number, size: [number, number, number], opts: { id?: string; contact?: Attach['contact']; turn?: Obj['turn'] } = {}): string {
    const f = this.faces.get(face)!; const P = f.loop.map(id => this.p(id));
    const fr = faceFrame(P);
    // «наружу» — в комнату, к лазеру (лазер — начало координат)
    const out = dot(fr.n, sub([0, 0, P[0]![2]], P[0]!)) >= 0 ? fr.n : scale(fr.n, -1);
    const origin = add(add(P[0]!, scale(fr.t1, along)), scale(fr.t2, height));
    return this.box(origin, fr.t1, out, size, { id: opts.id, attach: { parent: { face }, contact: opts.contact ?? 'back' }, turn: opts.turn });
  }

  /** Точка на грани (касание по грани): узел лежит в плоскости грани. Координаты в мм вдоль/вверх от первого угла. */
  pointOnFace(face: string, along: number, height: number, id?: string): string {
    const f = this.faces.get(face)!; const P = f.loop.map(q => this.p(q)); const fr = faceFrame(P);
    return this.pointOnFaceAt(face, add(add(P[0]!, scale(fr.t1, along)), scale(fr.t2, height)), id);
  }

  /** Точка на грани в заданном месте пространства (проецируется на плоскость грани). Если попала на ребро — на ребро. */
  pointOnFaceAt(face: string, q: V3, id?: string): string {
    const f = this.faces.get(face)!; const P = f.loop.map(x => this.p(x)); const fr = faceFrame(P);
    const onPlane = sub(q, scale(fr.n, dot(sub(q, P[0]!), fr.n)));
    for (let i = 0; i < f.loop.length; i++) {
      const a = P[i]!, b = P[(i + 1) % P.length]!; const ab = sub(b, a); const t = dot(sub(onPlane, a), ab) / dot(ab, ab);
      if (t > 1e-6 && t < 1 - 1e-6 && norm(sub(onPlane, add(a, scale(ab, t)))) <= SAME_MM) return this.splitEdge(f.loop[i]!, f.loop[(i + 1) % P.length]!, t, id);
    }
    const nid = this.node(onPlane, id);
    if (!f.loop.includes(nid) && !f.inner.includes(nid)) f.inner.push(nid);
    return nid;
  }

  /** Точка на линии: линия делится, точка входит во все грани с этим ребром и остаётся на этой прямой (связь on). */
  splitEdge(a: string, b: string, t: number, id?: string): string {
    const pa = this.p(a), pb = this.p(b); const nid = this.node(add(pa, scale(sub(pb, pa), t)), id);
    if (nid === a || nid === b) return nid;
    const L = dist(pa, pb);
    this.rels.push(t <= 0.5 ? { kind: 'on', a: nid, from: a, to: b, d: t * L } : { kind: 'on', a: nid, from: b, to: a, d: (1 - t) * L });
    for (const [k, l] of this.lines) if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) { this.lines.delete(k); this.line(a, nid); this.line(nid, b); }
    for (const f of this.faces.values()) {
      for (let i = 0; i < f.loop.length; i++) {
        const x = f.loop[i]!, y = f.loop[(i + 1) % f.loop.length]!;
        if ((x === a && y === b) || (x === b && y === a)) { f.loop.splice(i + 1, 0, nid); break; }
      }
    }
    for (const o of this.objs.values()) if (o.nodes.includes(a) && o.nodes.includes(b)) o.nodes.push(nid);
    return nid;
  }

  /** Свободная линия между двумя узлами (в том числе в 3D-виде: щелчок, щелчок). */
  lineBetween(a: string, b: string): string { return this.line(a, b); }

  deleteLine(id: string): void { this.lines.delete(id); }

  /**
   * Сдвиг узла рукой: узел встаёт в новое место, его связи прилипания снимаются — и те, где он конец линии, на которой
   * стоит другая точка (решение 065): рукой двигаешь только то, что взял, остальные точки стоят на своих местах.
   * Сторону от лучей рука ставит заново (067): что узел помнил, стоя на луче, забыто. Замеренную координату рука не
   * двигает (068): узел едет только по незамеренным осям; не сдвинулся — ничего не меняется. keepRels — узел едет
   * не сам, а за гранью, на которой стоит (074): его связи остаются.
   */
  moveNode(id: string, p: V3, keepRels = false): void {
    const n = this.nodes.get(id); if (!n) throw new Error(`нет узла ${id}`);
    const q = [...p] as V3; for (const a of this.measuredAxes(id)) q[a] = n.p[a]!;
    if (q.every((v, a) => v === n.p[a])) return;
    n.p.splice(0, 3, ...q); delete n.side;
    if (!keepRels) this.rels = this.rels.filter(r => r.a !== id && r.from !== id && r.to !== id);
  }


  /** Оси, по которым у узла есть координата-замер (068): их держит число, не рука. */
  /** Ось точки запрошена (галочка ожидания, 014). */
  requested(id: string, axis: Axis): boolean { return ((this.req.get(id) ?? 0) & (1 << axis)) !== 0; }
  /**
   * У точки есть своё (014, 069, 091, 098): число, запрос или вектор. Такая точка не пустая: уход вектора её не уносит,
   * линия под ней сама не срастается, в DXF она идёт.
   */
  /**
   * Шапка вертикали (099) — одно число многим: у каждой её точки без своего числа по этой оси и без вектора в эту ось —
   * число от шапки (`col`), со стороной точки от луча; своё число точки главнее шапки. Ушедших точек в вертикали нет,
   * пустая вертикаль уходит. Вызывается перед пересчётом и после каждой правки.
   */
  syncCols(): void {
    for (const c of [...this.cols.values()]) { c.pts = c.pts.filter(id => this.nodes.has(id)); if (!c.pts.length) this.cols.delete(c.id); }
    const want = new Map<string, { col: string; value: number }>();
    for (const c of this.cols.values()) for (const a of [0, 1] as const) {
      const h = c.head[a]; if (h === null) continue;
      for (const id of c.pts) {
        if (this.meas.some(m => (m.kind === 'coord' ? m.node === id && m.axis === a && !m.col : m.to === id && m.axis === a))) continue;
        want.set(`${id}|${a}`, { col: c.id, value: (sideOf(this.nodes.get(id)!, a) || 1) * h });
      }
    }
    this.meas = this.meas.filter(m => !(m.kind === 'coord' && m.col && !want.has(`${m.node}|${m.axis}`)));
    // вектор во всю вертикаль (100): ушедшие пары уходят, пустой уходит; шапка — длина всем парам без своей
    for (const g of [...this.vcols.values()]) { g.pairs = g.pairs.filter(id => this.meas.some(m => m.id === id)); if (!g.pairs.length) this.vcols.delete(g.id); }
    for (const g of this.vcols.values()) for (const id of g.pairs) {
      const m = this.meas.find(x => x.id === id); if (!m || m.kind !== 'vector') continue;
      if (g.head !== null && (m.length === null || m.head)) { this.lengthOf(m, g.head); m.head = true; } else if (g.head === null && m.head) { this.lengthOf(m, null); delete m.head; }
    }
    for (const [k, w] of want) {
      const [id, ax] = k.split('|') as [string, string], a = Number(ax) as Axis;
      const m = this.meas.find(x => x.kind === 'coord' && x.node === id && x.axis === a);
      if (m && m.kind === 'coord') { m.value = w.value; m.col = w.col; } else this.meas.push({ kind: 'coord', id: this.newId('m'), node: id, axis: a, value: w.value, col: w.col });
    }
  }
  /** Вертикаль, в которой точка (099). */
  colOf(id: string): Col | undefined { return [...this.cols.values()].find(c => c.pts.includes(id)); }
  /**
   * Высота намертво (100, 108): ответная точка вектора во всю вертикаль стоит на высоте своей точки-источника (без своего
   * числа высоты). Связь даёт сам вектор: ушёл вектор — ушла и она; в точку бьют два — держит первый.
   */
  tieMap(): Map<string, string> {
    const t = new Map<string, string>();
    for (const m of this.meas) if (m.kind === 'vector' && m.grp && m.from !== m.to && !t.has(m.to) && this.nodes.has(m.from) && this.nodes.has(m.to)) t.set(m.to, m.from);
    return t;
  }
  tieOf(id: string): string | undefined { return this.tieMap().get(id); }
  own(id: string): boolean { return this.req.has(id) || this.meas.some(m => (m.kind === 'coord' ? m.node === id : m.from === id || m.to === id)); }
  /** Поставить или снять запрос оси. */
  request(id: string, axis: Axis, on: boolean): void {
    const m = ((this.req.get(id) ?? 0) & ~(1 << axis)) | (on ? 1 << axis : 0);
    if (m && this.nodes.has(id)) this.req.set(id, m); else this.req.delete(id);
  }
  measuredAxes(id: string): Axis[] { return [...new Set(this.meas.filter(m => m.kind === 'coord' && m.node === id).map(m => (m as { axis: Axis }).axis))]; }

  // ---------- замеры ----------
  coord(node: string, axis: Axis, value: number, id?: string): string {
    this.meas = this.meas.filter(m => !(m.kind === 'coord' && m.node === node && m.axis === axis));
    const mid = id ?? this.newId('m'); this.meas.push({ kind: 'coord', id: mid, node, axis, value }); return mid;
  }
  vector(from: string, to: string, axis: Axis, length: number | null, opts: { id?: string; setter?: boolean } = {}): string {
    const mid = opts.id ?? this.newId('v'); this.meas.push({ kind: 'vector', id: mid, from, to, length, axis, setter: opts.setter }); return mid;
  }
  setLength(id: string, length: number | null): void { const m = this.meas.find(x => x.id === id); if (m && m.kind === 'vector') this.lengthOf(m, length); }
}


/**
 * Насколько многоугольник не плоский: на сколько мм пришлось бы сдвинуть угол, чтобы он лёг в плоскость остальных
 * (наибольшее по углам; плоскость остальных — по Ньюэллу через их середину). У четырёхугольника — ровно сдвиг угла.
 */
export function flatness(P: V3[]): number {
  if (P.length < 4) return 0;
  let worst = 0;
  for (let i = 0; i < P.length; i++) {
    const R = P.filter((_, k) => k !== i), n: V3 = [0, 0, 0];
    for (let k = 0; k < R.length; k++) { const a = R[k]!, b = R[(k + 1) % R.length]!; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
    if (norm(n) < 1e-9) continue;
    worst = Math.max(worst, Math.abs(dot(sub(P[i]!, mean(R)), unit(n))));
  }
  return worst;
}

/**
 * Рамка грани: нормаль (метод Ньюэлла), t1 — горизонталь в плоскости грани (для горизонтальной грани — первое ребро),
 * t2 — вторая ось в плоскости (у стены смотрит вверх).
 */
export function faceFrame(P: V3[]): { n: V3; t1: V3; t2: V3; o: V3 } {
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < P.length; i++) {
    const a = P[i]!, b = P[(i + 1) % P.length]!;
    n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
  }
  n = unit(n);
  let t1 = cross(UP, n);
  if (norm(t1) < 1e-6) t1 = sub(P[1]!, P[0]!);
  t1 = unit(sub(t1, scale(n, dot(t1, n))));
  // t1 — по направлению обхода от первого угла
  if (dot(t1, sub(P[1]!, P[0]!)) < -1e-9 && Math.abs(dot(n, UP)) < 0.99) t1 = scale(t1, -1);
  let t2 = cross(n, t1);
  if (Math.abs(dot(n, UP)) < 0.99 && dot(t2, UP) < 0) { t2 = scale(t2, -1); }
  return { n: unit(cross(t1, t2)), t1, t2, o: P[0]! };
}

/** Координаты точки в плоскости грани. */
export const to2 = (fr: { t1: V3; t2: V3; o: V3 }, p: V3): [number, number] => [dot(sub(p, fr.o), fr.t1), dot(sub(p, fr.o), fr.t2)];

export function inPolygon(q: [number, number], poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if ((yi > q[1]) !== (yj > q[1]) && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
