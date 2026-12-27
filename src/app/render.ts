// Рисование чертежа на canvas: сетка проекции, грани с отпечатками лучей, линии, узлы, лазер, крестик нуля, выделение,
// прилипание.
import { type Scene } from '../engine/scene.ts';
import { surfacePieces } from '../engine/surface.ts';
import { add, cross, dot, norm, scale, sub, unit, type V3 } from '../engine/vec.ts';
import { toView, type ViewFrame } from '../engine/view.ts';
import sceneCfg from '../config/scene.json' with { type: 'json' };
import { clipPoly, clipSeg, NEAR_MM, project, type Basis, type Cam } from './camera.ts';
import { fmtNum } from './field.ts';
import { type Snap } from './snap.ts';

export type Colors = Record<string, string>;
/** Цвета осей вида — как у лазера: вдоль (x) — зелёная, вглубь (y) — синяя, высота (z) — сиреневая. */
const AXIS_COLOR = ['greenAxis', 'blueAxis', 'heightTriangle'] as const;
/** Насколько направляющая идёт навылет за точку (пиксели): видно, куда она ведёт, и под пальцем. */
const GUIDE_OVER_PX = 120;
/** Отпечатки лучей на полу чертежа (не грань): ключ в LaserDraw.prints. */
export const FLOOR_PRINTS = '#floor';
/** Цвета лучей лазера по номеру его оси: синий, зелёный, горизонт. */
const BEAM_COLOR = ['blueAxis', 'greenAxis', 'heightTriangle'] as const;
/** Грани корпуса лазера — четвёрки углов (номер угла — биты: по синей, по зелёной, по высоте). */
export const BOX_FACES = [[0, 2, 6, 4], [1, 3, 7, 5], [0, 1, 5, 4], [2, 3, 7, 6], [0, 1, 3, 2], [4, 5, 7, 6]];

/**
 * Лазер для рисования (research/016-laser), всё в координатах вида: перекрестие, корпус (8 углов), лампы лучей, оси
 * лучей (нормали их плоскостей: синий, зелёный, горизонт), отпечатки лучей по граням, выбран ли.
 */
export interface LaserDraw { at: V3; box: V3[]; lamps: V3[]; normals: V3[]; prints: Map<string, { beam: number; a: V3; b: V3 }[]>; sel: boolean }

export interface DrawState {
  sc: Scene; frame: ViewFrame; cam: Cam; B: Basis; c: Colors; w: number; h: number;
  /** Плоский вид: сетка рабочей плоскости; иначе (3D) — пол метровой сеткой. */
  ortho: boolean;
  sel: Set<string>;
  workD: number;
  snap: Snap | null;
  /** Начатая линия: откуда тянется резинка. */
  from: V3 | null;
  prev: V3 | null;
  /** Опорные точки, взятые курсором: помечены плюсом, от них направляющие (решение 054). */
  refs: V3[];
  /** Линии, которые навёл (решение 063): их направления ведут — видно тонким пунктиром. */
  refLines: [V3, V3][];
  /** Начало цепочки: видно сразу после первого касания (на касании резинки нет). */
  start: V3 | null;
  /** Плоский вид — разрез по рабочей плоскости (глубина): что между тобой и ней — без заливки и бледнее. 3D — нет. */
  cut?: number;
  /** Узлы выбранного — ручки: видны и берутся первыми. */
  grips: Set<string>;
  /** Во сколько раз крупнее рисовать ручки и начало цепочки (пальцем на уменьшенной раскладке телефона — крупнее). */
  mark: number;
  /** Шаг сетки, к которому липнет точка: он — точками (если мельче 500); линиями — 1000, 500 и, при шаге мельче 100, 100. */
  step: number;
  /** Рамка выбора, пока её тянут: слева направо — сплошная (целиком внутри), справа налево — пунктир (задела). */
  box?: { x0: number; y0: number; x1: number; y1: number } | null;
  laser: LaserDraw;
  /** Векторы (этап 5): откуда, куда, ось (цвет), задаёт ли (проверка — пунктиром), длина (нет — «?»). */
  vectors: { id: string; a: V3; b: V3; fa?: V3; fb?: V3; axis: 0 | 1 | 2; setter: boolean; length: number | null; actual: number; bad: boolean; key?: string; lines?: (number | null)[] }[];
  /** Сюда рисование кладёт рамки подписей векторов (экран, по ключу выбора): подпись берётся касанием, как сам вектор (121). */
  labels?: Map<string, { x0: number; y0: number; x1: number; y1: number }>;
  /** Ставишь вектор: резинка — стрелкой в цвете оси, которую он даст (догадка или выбранная рукой). */
  rubberAxis?: 0 | 1 | 2;
  /** Конец прицела вектора на чём-то (точка, линия, стена) — заполненная точка; в воздухе — только кольцо (089). */
  touch?: boolean;
}

/** Ореол выбранного (097, 098) — один цвет и одна толщина у всего: линии, вектора, лазера; у точки — кольцо, у грани — контур. */
const HALO = 6;

export function draw(ctx: CanvasRenderingContext2D, st: DrawState): void {
  const { sc, frame, cam, B, c } = st;
  ctx.fillStyle = c.canvasBg!; ctx.fillRect(0, 0, st.w, st.h);
  const q = new Map<string, V3>(); for (const n of sc.nodes.values()) q.set(n.id, toView(frame, n.p));
  const P = (v: V3) => project(cam, B, v), seen = (v: V3) => P(v).z > NEAR_MM;   // за спиной глаза (перспектива) — не видно
  /**
   * Отрезок как он виден: отсечён по ближней плоскости (весь за спиной — не рисуется) и по краю экрана. Экраном —
   * обязательно: следы лучей и осей идут «насквозь», на миллионы пикселей, и пунктир по такой длине браузер (Safari
   * особенно) считает целиком — всё начинает виснуть. Пунктир сдвигается на отрезанное, чтобы не «плыл».
   */
  const line = (a: V3, b: V3) => {
    const k = clipSeg(cam, B, a, b); if (!k) return; const p = P(k[0]), r = P(k[1]);
    const v = onScreen(p.x, p.y, r.x, r.y, st.w, st.h); if (!v) return;
    ctx.beginPath(); ctx.lineDashOffset = v.skip; ctx.moveTo(v.x0, v.y0); ctx.lineTo(v.x1, v.y1); ctx.stroke(); ctx.lineDashOffset = 0;
  };
  /** Многоугольник как он виден (отсечён по ближней плоскости) — путь; false — не виден. */
  const poly = (W: V3[]) => { const ps = clipPoly(cam, B, W).map(P); ctx.beginPath(); ps.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); return ps.length >= 3; };
  if (st.ortho) grid(ctx, st); else floor3d(ctx, st, [...q.values()]);
  // лучи на полу чертежа — сразу на сетке: всё нарисованное над полом их закрывает
  const floor = st.laser.prints.get(FLOOR_PRINTS);
  if (floor) { ctx.lineWidth = 2; ctx.lineCap = 'round'; for (const p of floor) { ctx.strokeStyle = c[BEAM_COLOR[p.beam]!]!; line(p.a, p.b); } }

  // разрез: что целиком между тобой и рабочей плоскостью — перед разрезом
  const front = (ds: number[]) => st.cut !== undefined && ds.every(d => d < st.cut! - 1);
  // грани: от дальних к ближним; перед разрезом — без заливки (не закрывают то, на что смотришь)
  const faces = [...sc.faces.values()].map(f => ({ f, V: f.loop.map(id => q.get(id)!), parts: surfacePieces(sc, f, id => q.get(id)!) }))
    .map(x => ({ ...x, d: x.V.reduce((s, v) => s + P(v).d, 0) / x.V.length })).sort((a, b) => b.d - a.d);
  for (const { f, V, parts } of faces) {
    const sel = st.sel.has(`f:${f.id}`), cut = front(V.map(v => P(v).d)); if (cut && !sel) continue;
    const path = poly, bent = parts.length > 1;
    // поверхность грани (074): плоская — одним контуром; гнутая — треугольниками через углы и её точки, каждый отдельно
    // (как в DXF): точка на стене лежит на нарисованной стене; одним контуром с какой-то стороны она «пропадала»
    if (!cut) for (const t of parts) {
      if (!path(t)) continue; ctx.fillStyle = sel ? c.archPlaneSelected! : c.archPlane!; ctx.fill();
      if (bent) { ctx.globalAlpha = 0.3; ctx.fillStyle = c.warnLine!; ctx.fill(); ctx.globalAlpha = 1; }   // грань не плоская — оранжевый тон
    }
    if (sel && path(V)) { ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = HALO / 2 * st.mark; ctx.stroke(); }
    // отпечатки лучей на грани — вместе с ней: что ближе к тебе, закроет их, как закрывает саму грань
    const prints = cut ? undefined : st.laser.prints.get(f.id);
    if (prints) { ctx.lineWidth = 2; ctx.lineCap = 'round'; for (const p of prints) { ctx.strokeStyle = c[BEAM_COLOR[p.beam]!]!; line(p.a, p.b); } }
  }
  laserBody(ctx, st, P, poly);   // корпус лазера — под чертежом: линии, точки и векторы видны поверх него (121)
  // линии: сначала подсветка выделенных, потом сами; перед разрезом — бледнее (выбрать их можно)
  for (const l of sc.lines.values()) {
    if (!st.sel.has(`l:${l.id}`)) continue;
    ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = HALO * st.mark; ctx.lineCap = 'round'; line(q.get(l.a)!, q.get(l.b)!);
  }
  vectors(ctx, st, P, seen, line);
  // задвоенное: разные узлы в одной точке и линии с концами в одних и тех же точках — не соединены, видно оранжевым
  const key = (v: V3) => v.map(x => Math.round(x * 10)).join(',');
  const at = new Map<string, string[]>(); for (const [id, v] of q) at.set(key(v), [...(at.get(key(v)) ?? []), id]);
  const lkey = (l: { a: string; b: string }) => [key(q.get(l.a)!), key(q.get(l.b)!)].sort().join('|');
  const lcount = new Map<string, number>(); for (const l of sc.lines.values()) lcount.set(lkey(l), (lcount.get(lkey(l)) ?? 0) + 1);
  ctx.lineWidth = 1.6; ctx.lineCap = 'round';
  for (const l of sc.lines.values()) {
    const A = q.get(l.a)!, Z = q.get(l.b)!; ctx.globalAlpha = front([P(A).d, P(Z).d]) ? 0.3 : 1;
    const twin = (lcount.get(lkey(l)) ?? 0) > 1;
    ctx.strokeStyle = twin ? c.warnLine! : c.archLine!; ctx.lineWidth = twin ? 3 : 1.6; line(A, Z);
  }
  ctx.globalAlpha = 1; ctx.lineWidth = 1.6;
  for (const ids of at.values()) {
    if (ids.length < 2 || !seen(q.get(ids[0]!)!)) continue; const p = P(q.get(ids[0]!)!);
    ctx.strokeStyle = c.warnLine!; ctx.lineWidth = 1.5;
    for (const r of [5, 8]) { ctx.beginPath(); ctx.arc(p.x, p.y, r * st.mark, 0, Math.PI * 2); ctx.stroke(); }
  }
  // узлы; узлы выбранного — ручки; выбранная точка в образмерке — ореолом (066). Значок точки (089): круг делится поровну
  // между её осями (запрошенными или замеренными) — синяя, зелёная, сиреневая по часовой, первая кончается наверху: одна —
  // весь круг, две — левая и правая половины, три — сверху слева, сверху справа, снизу. Ждёт замера — сегмент залит,
  // замерено — тонкая дуга
  const meas = new Map<string, number>(); for (const m of sc.meas) if (m.kind === 'coord') meas.set(m.node, (meas.get(m.node) ?? 0) | (1 << m.axis));
  const vec = new Set(sc.meas.flatMap(m => (m.kind === 'vector' ? [m.from, m.to] : [])));
  for (const col of sc.cols.values()) {                               // вертикаль (099): пунктир через её точки — ломаный, если разъехались
    const V = col.pts.map(id => q.get(id)); if (V.length < 2 || V.some(v => !v || !seen(v))) continue;
    const S = V.map(v => P(v!)), path = () => { ctx.beginPath(); S.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); };
    if (st.sel.has(`c:${col.id}`)) { ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = HALO * st.mark; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; path(); ctx.stroke(); }
    // по ребру стены (угол) пунктир лёг бы на её линию и пропал: просветы — цветом фона, ребро под вертикалью видно пунктиром (102)
    ctx.strokeStyle = c.canvasBg!; ctx.lineWidth = 2.6 * st.mark; path(); ctx.stroke();
    ctx.strokeStyle = c.archLine!; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.4 * st.mark; ctx.setLineDash([5 * st.mark, 4 * st.mark]); path(); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  for (const [k, m] of sc.stalks) {                                    // ножка (093): тонкая черта от соседки к точке
    const a = q.get(k), b = q.get(m); if (!a || !b || !seen(a) || !seen(b)) continue; const pa = P(a), pb = P(b);
    ctx.strokeStyle = c.archLine!; ctx.lineWidth = 1.2 * st.mark; ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.moveTo(pb.x, pb.y); ctx.lineTo(pa.x, pa.y); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const n of sc.nodes.values()) {
    if (!seen(q.get(n.id)!)) continue; const p = P(q.get(n.id)!);
    if (st.grips.has(n.id)) continue;
    ctx.globalAlpha = front([p.d]) ? 0.3 : 1;
    if (st.sel.has(`n:${n.id}`)) {                                    // выбрана: мягкий круг и кольцо цвета выбора — видно сразу
      const al = ctx.globalAlpha; ctx.fillStyle = c.selectHalo!; ctx.globalAlpha = al * 0.35; ctx.beginPath(); ctx.arc(p.x, p.y, 13 * st.mark, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = al; ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = HALO / 2.4 * st.mark; ctx.beginPath(); ctx.arc(p.x, p.y, 10 * st.mark, 0, Math.PI * 2); ctx.stroke();
    }
    const mb = meas.get(n.id) ?? 0, rb = sc.req.get(n.id) ?? 0, axes = [0, 1, 2].filter(a => ((mb | rb) >> a) & 1);
    const span = (2 * Math.PI) / Math.max(1, axes.length), R = 6.5 * st.mark;
    axes.forEach((a, k) => {
      const s0 = -Math.PI / 2 - span + k * span, s1 = s0 + span;
      if ((mb >> a) & 1) { ctx.strokeStyle = c[BEAM_COLOR[a]]!; ctx.lineWidth = 1.5 * st.mark; ctx.beginPath(); ctx.arc(p.x, p.y, R, s0, s1); ctx.stroke(); }
      else { ctx.fillStyle = c[BEAM_COLOR[a]]!; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.arc(p.x, p.y, R, s0, s1); ctx.closePath(); ctx.fill(); }
    });
    ctx.fillStyle = c.archLine!; ctx.beginPath(); ctx.arc(p.x, p.y, 2.6 * st.mark, 0, Math.PI * 2); ctx.fill();
    if (vec.has(n.id) && !mb) { ctx.strokeStyle = c.archLine!; ctx.lineWidth = 1.5 * st.mark; ctx.beginPath(); ctx.arc(p.x, p.y, 4.5 * st.mark, 0, Math.PI * 2); ctx.stroke(); }   // конец вектора (этап 5)
  }
  ctx.globalAlpha = 1;
  const g = 4.5 * st.mark;
  for (const id of st.grips) {
    const v = q.get(id); if (!v || !seen(v)) continue; const p = P(v);
    ctx.fillStyle = c.selectHalo!; ctx.fillRect(p.x - g - 2, p.y - g - 2, 2 * g + 4, 2 * g + 4);
    ctx.fillStyle = c.canvasBg!; ctx.fillRect(p.x - g, p.y - g, 2 * g, 2 * g);
    ctx.strokeStyle = c.archLine!; ctx.lineWidth = 1.5; ctx.strokeRect(p.x - g, p.y - g, 2 * g, 2 * g);
  }
  laser(ctx, st, P, line);
  // ноль — неподвижный знак: три тонкие черты осей в цветах лазера (вдоль — зелёная, вглубь — синяя, высота — сиреневая)
  const z = P([0, 0, 0]); ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  if (z.z > NEAR_MM) AXIS_COLOR.forEach((k, i) => {
    const e: V3 = [0, 0, 0]; e[i] = (i === 1 ? -22 : 22) / cam.s; const p = P(e);   // вглубь — от лазера к фронту (y вида — к лазеру)
    if (Math.hypot(p.x - z.x, p.y - z.y) < 1) return;                // ось смотрит на тебя — черты не видно
    ctx.strokeStyle = c[k]!; ctx.beginPath(); ctx.moveTo(z.x, z.y); ctx.lineTo(p.x, p.y); ctx.stroke();
  });
  if (z.z > NEAR_MM) { ctx.fillStyle = c.textMuted!; ctx.beginPath(); ctx.arc(z.x, z.y, 2.2, 0, Math.PI * 2); ctx.fill(); }

  // прилипание и резинка
  if (st.snap && seen(st.snap.q)) {
    const s = P(st.snap.q);
    const m = st.mark;                                               // пальцем всё крупнее — в экранных пунктах
    for (const h of st.snap.hl ?? []) {                              // линия: на ней (соединится) и вдоль неё — горит; с другой глубины — пунктир
      ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = (h.kind === 'see' ? 2 : 3) * m; if (h.kind === 'see') ctx.setLineDash([7 * m, 4 * m]);
      line(h.a, h.b); ctx.setLineDash([]);
    }
    // лазер в предыдущей точке (091): горизонт по стенам — жёлтый пунктир, где её оси проходят стены — точки цвета оси
    ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 1.6 * m; ctx.setLineDash([6 * m, 5 * m]);
    for (const h of st.snap.horizon ?? []) line(h.a, h.b);
    ctx.setLineDash([]);
    for (const b of st.snap.beams ?? []) if (seen(b.q)) {
      const p = P(b.q); ctx.fillStyle = c.canvasBg!; ctx.beginPath(); ctx.arc(p.x, p.y, 5 * m, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c[AXIS_COLOR[b.axis]]!; ctx.beginPath(); ctx.arc(p.x, p.y, 3.8 * m, 0, Math.PI * 2); ctx.fill();
    }
    for (const [a, b] of st.snap.guides ?? []) {                     // направляющая — через опорную и точку, навылет в обе стороны
      // цвет оси — только у одной: от предыдущей точки ровно по оси (ты в ортогонали); остальные — жёлтые (089)
      const d = sub(b, a), L = norm(d); if (L < 1e-6) continue;
      const k = st.prev && norm(sub(a, st.prev)) < 1 ? d.findIndex(v => Math.abs(v) > L * (1 - 1e-6)) : -1, pa = P(a), pb = P(b), Lp = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      const o = Lp > 1e-6 ? scale(d, (GUIDE_OVER_PX * m) / Lp) : ([0, 0, 0] as V3);
      ctx.strokeStyle = k >= 0 ? c[AXIS_COLOR[k]!]! : c.snapGuide!; ctx.lineWidth = 1.8 * m; ctx.setLineDash([8 * m, 5 * m]); line(sub(a, o), add(b, o)); ctx.setLineDash([]);
    }
    ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 1.2 * m; ctx.setLineDash([3 * m, 4 * m]);
    for (const [a, b] of st.snap.drops ?? []) line(a, b);              // от опорной точки на плоскость
    ctx.setLineDash([]);
    for (const sq of st.snap.marks ?? []) {                          // перпендикуляр — знак прямого угла у линии
      if (!seen(sq.at)) continue;
      const p = P(sq.at), pu = P(add(sq.at, sq.u)), pv = P(add(sq.at, sq.v)), S = 12 * m;
      const du = Math.hypot(pu.x - p.x, pu.y - p.y), dv = Math.hypot(pv.x - p.x, pv.y - p.y); if (du < 1e-9 || dv < 1e-9) continue;
      const ux = ((pu.x - p.x) / du) * S, uy = ((pu.y - p.y) / du) * S, vx = ((pv.x - p.x) / dv) * S, vy = ((pv.y - p.y) / dv) * S;
      ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 2 * m; ctx.beginPath();
      ctx.moveTo(p.x + ux, p.y + uy); ctx.lineTo(p.x + ux + vx, p.y + uy + vy); ctx.lineTo(p.x + vx, p.y + vy); ctx.stroke();
    }
    if (st.snap.kind === 'held' && st.snap.aim) {                  // числа шага держат точку; указатель показывает направление
      ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); line(st.snap.q, st.snap.aim); ctx.setLineDash([]);
      if (seen(st.snap.aim)) { const a = P(st.snap.aim); ctx.beginPath(); ctx.arc(a.x, a.y, 3 * st.mark, 0, Math.PI * 2); ctx.stroke(); }
    }
    if (st.snap.axis !== undefined && st.prev) {                    // по оси — след оси в её цвете через всё поле
      const e: V3 = [0, 0, 0]; e[st.snap.axis] = 1e6;                  // далеко в обе стороны — видно до горизонта, за спиной отсечено
      ctx.strokeStyle = c[AXIS_COLOR[st.snap.axis!]]!; ctx.lineWidth = 1.2 * m; ctx.setLineDash([6 * m, 4 * m]); line(add(st.prev, scale(e, -1)), add(st.prev, e)); ctx.setLineDash([]);
    }
    if (st.from) {
      ctx.strokeStyle = st.rubberAxis !== undefined ? c[BEAM_COLOR[st.rubberAxis]]! : c.archLine!; ctx.lineWidth = 1.4 * m; ctx.setLineDash([6 * m, 4 * m]); line(st.from, st.snap.q); ctx.setLineDash([]);
      if (st.rubberAxis !== undefined) head(ctx, P, st.from, st.snap.q, 10 * m);
      if (st.touch) { ctx.fillStyle = c[BEAM_COLOR[st.rubberAxis ?? 0]]!; ctx.beginPath(); ctx.arc(s.x, s.y, 4 * m, 0, Math.PI * 2); ctx.fill(); }
    }
    // к узлу — соединится (сплошное кольцо); проекция узла с другой глубины — не соединится (пунктирное)
    ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 2.5 * m; if (st.snap.kind === 'proj') ctx.setLineDash([3 * m, 3 * m]);
    ctx.beginPath(); ctx.arc(s.x, s.y, (st.snap.node || st.snap.kind === 'proj' ? 8 : 5) * st.mark, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 1.5 * st.mark; ctx.setLineDash([2 * st.mark, 4 * st.mark]);   // наведённые линии — тонким пунктиром
  for (const [a, b] of st.refLines) line(a, b);
  ctx.setLineDash([]);
  ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 1.5 * st.mark;      // опорные точки — плюсом, как в AutoCAD
  for (const r of st.refs.filter(seen)) { const p = P(r), m = 4 * st.mark; ctx.beginPath(); ctx.moveTo(p.x - m, p.y); ctx.lineTo(p.x + m, p.y); ctx.moveTo(p.x, p.y - m); ctx.lineTo(p.x, p.y + m); ctx.stroke(); }
  if (st.start && seen(st.start)) {                                  // начало цепочки — поверх нуля, чтобы видно было и на нём
    const p = P(st.start); ctx.strokeStyle = c.snapGuide!; ctx.lineWidth = 2.5 * st.mark; ctx.beginPath(); ctx.arc(p.x, p.y, 6 * st.mark, 0, Math.PI * 2); ctx.stroke();
  }
  if (st.box) {                                                    // рамка выбора
    const b = st.box, crossing = b.x1 < b.x0;
    ctx.fillStyle = c.selectHalo!; ctx.globalAlpha = 0.12; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); ctx.globalAlpha = 1;
    ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = 1.5; if (crossing) ctx.setLineDash([6, 4]);
    ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); ctx.setLineDash([]);
  }
}

/** Наконечник стрелки у конца b отрезка a→b: треугольник на экране длиной L пикселей (цвет — текущий). */
function head(ctx: CanvasRenderingContext2D, P: (v: V3) => { x: number; y: number; z: number }, a: V3, b: V3, L: number): void {
  const p = P(a), q = P(b); if (q.z <= NEAR_MM) return;
  const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy); if (d < 2) return;
  const ux = dx / d, uy = dy / d, l = Math.min(L, d * 0.45), w = l * 0.45;
  ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - ux * l - uy * w, q.y - uy * l + ux * w); ctx.lineTo(q.x - ux * l + uy * w, q.y - uy * l - ux * w); ctx.closePath(); ctx.fill();
}

/**
 * Векторы (этап 5, docs/ui/tools/vector.md): стрелка от источника к цели в цвете оси, которую вектор даёт цели;
 * проверка — пунктиром; у середины — длина, пока её нет — «?»; выбранный — с ореолом.
 */
function vectors(ctx: CanvasRenderingContext2D, st: DrawState, P: (v: V3) => { x: number; y: number; d: number; z: number }, seen: (v: V3) => boolean, line: (a: V3, b: V3) => void): void {
  const { c } = st, m = st.mark;
  for (const v of st.vectors) {
    if (v.fa && v.fb && (norm(sub(v.a, v.fa)) > 1)) {                 // на рожках (101): тонкие рожки от концов к вектору
      ctx.strokeStyle = c.textMuted!; ctx.lineWidth = 1 * m; ctx.setLineDash([3 * m, 3 * m]); line(v.fa, v.a); line(v.fb, v.b); ctx.setLineDash([]);
    }
    if (st.sel.has(v.key ?? `v:${v.id}`)) { ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = HALO * m; ctx.lineCap = 'round'; line(v.a, v.b); }
    const col = v.bad ? c.warnLine! : c[BEAM_COLOR[v.axis]]!;
    ctx.strokeStyle = col; ctx.lineWidth = 2 * m; ctx.lineCap = 'round';
    if (!v.setter) ctx.setLineDash([5 * m, 4 * m]); line(v.a, v.b); ctx.setLineDash([]); head(ctx, P, v.a, v.b, 11 * m);
    if (!seen(v.a) || !seen(v.b)) continue;
    const p = P(v.a), q = P(v.b), dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy); if (d < 12) continue;
    // подпись: без длины — расстояние по чертежу, серым (088); во всю вертикаль — все длины столбиком, пустая — прочерк (121)
    const rows = v.lines ? v.lines.map(l => ({ t: l === null ? '—' : fmtNum(l), muted: l === null })) : [{ t: fmtNum(v.length ?? v.actual), muted: v.length === null }];
    ctx.font = `600 ${Math.round(12 * m)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lh = 15 * m, w = Math.max(...rows.map(r => ctx.measureText(r.t).width)), h = rows.length * lh, nx = -dy / d, ny = dx / d;
    // одна строка — в 10 пунктах от вектора, как была; столбик — ближним краем там же, весь в сторону от вектора
    const o = 10 * m + (rows.length > 1 ? (Math.abs(nx) * w + Math.abs(ny) * h) / 2 - lh / 2 : 0), x = (p.x + q.x) / 2 + nx * o, y = (p.y + q.y) / 2 + ny * o;
    rows.forEach((r, i) => {
      const yi = y - h / 2 + lh * (i + 0.5);
      ctx.lineWidth = 3; ctx.strokeStyle = c.canvasBg!; ctx.strokeText(r.t, x, yi); ctx.fillStyle = r.muted ? c.textMuted! : col; ctx.fillText(r.t, x, yi);
    });
    st.labels?.set(v.key ?? `v:${v.id}`, { x0: x - w / 2 - 3, y0: y - h / 2, x1: x + w / 2 + 3, y1: y + h / 2 });
  }
}

/**
 * Лазер (research/016-laser). Плоскость луча, видная ребром (на прямом виде: синий и зелёный — сверху, горизонт — спереди
 * и сбоку), — пунктир насквозь: так лучи проводишь в уме через всю архитектуру, по ним четверти; у выбранного лазера
 * за синий и зелёный пунктир на виде сверху берёшься, чтобы повернуть. Сам прибор — корпус и лампы-фонарики лучей.
 */
function laser(ctx: CanvasRenderingContext2D, st: DrawState, P: (v: V3) => { x: number; y: number; d: number; z: number }, line: (a: V3, b: V3) => void): void {
  const { c, B } = st, L = st.laser;
  if (st.ortho) for (const i of [0, 1, 2]) {
    const n = L.normals[i]!; if (Math.abs(dot(n, B.f)) > 1e-6) continue;
    const t = scale(unit(cross(n, B.f)), 1e7);
    ctx.strokeStyle = c[BEAM_COLOR[i]!]!; ctx.globalAlpha = L.sel ? 0.9 : 0.6; ctx.lineWidth = L.sel ? 2.5 : 1.5; ctx.setLineDash([2, 6]);
    line(sub(L.at, t), add(L.at, t)); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  L.lamps.forEach((v, i) => {                                      // фонарики: свечение и огонёк
    const p = P(v); if (p.z <= NEAR_MM) return; const col = c[BEAM_COLOR[i]!]!;
    ctx.fillStyle = col; ctx.globalAlpha = 0.3; ctx.beginPath(); ctx.arc(p.x, p.y, 5.5 * st.mark, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(p.x, p.y, 2.2 * st.mark, 0, Math.PI * 2); ctx.fill();
  });
}

/** Корпус лазера (и ореол выбранного) — рисуется под чертежом, до линий (121): на его фоне видно всё, что за ним и на нём. */
function laserBody(ctx: CanvasRenderingContext2D, st: DrawState, P: (v: V3) => { x: number; y: number; d: number; z: number }, poly: (W: V3[]) => boolean): void {
  const { c } = st, L = st.laser;
  const quads = BOX_FACES.map(ix => ix.map(i => L.box[i]!)).map(V => ({ V, d: V.reduce((s, v) => s + P(v).d, 0) / 4 })).sort((a, b) => b.d - a.d);
  if (L.sel) for (const { V } of quads) if (poly(V)) { ctx.strokeStyle = c.selectHalo!; ctx.lineWidth = HALO * st.mark; ctx.lineJoin = 'round'; ctx.stroke(); }
  for (const { V } of quads) {
    if (!poly(V)) continue;
    ctx.fillStyle = c.laserBody!; ctx.globalAlpha = 0.4; ctx.fill(); ctx.globalAlpha = 0.8;   // полупрозрачный — линии на нём контрастны в любой теме
    ctx.strokeStyle = c.laserBody!; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
  }
}

/**
 * Отрезок экрана, обрезанный по экрану с запасом в 4 пикселя (Лянг — Барски): концы и сколько пикселей отрезано от
 * начала (для пунктира). null — мимо экрана.
 */
export function onScreen(x0: number, y0: number, x1: number, y1: number, w: number, h: number): { x0: number; y0: number; x1: number; y1: number; skip: number } | null {
  const m = 4, dx = x1 - x0, dy = y1 - y0; let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, x0 + m], [dx, w + m - x0], [-dy, y0 + m], [dy, h + m - y0]] as [number, number][]) {
    if (Math.abs(p) < 1e-12) { if (q < 0) return null; continue; }
    const t = q / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return { x0: x0 + t0 * dx, y0: y0 + t0 * dy, x1: x0 + t1 * dx, y1: y0 + t1 * dy, skip: t0 * Math.hypot(dx, dy) };
}

/** Сетка проекции в рабочей плоскости: основные линии, вспомогательные, точки шага прилипания. Мелкое прячется. */
function grid(ctx: CanvasRenderingContext2D, st: DrawState): void {
  const { cam, c } = st;
  const a0 = -cam.cx / cam.s, a1 = (st.w - cam.cx) / cam.s, b0 = (cam.cy - st.h) / cam.s, b1 = cam.cy / cam.s;
  const lines = (step: number, color: string) => {
    if (step * cam.s < sceneCfg.gridLinesMinPx) return;
    ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath();
    for (let a = Math.ceil(a0 / step) * step; a <= a1; a += step) { const x = cam.cx + a * cam.s; ctx.moveTo(x, 0); ctx.lineTo(x, st.h); }
    for (let b = Math.ceil(b0 / step) * step; b <= b1; b += step) { const y = cam.cy - b * cam.s; ctx.moveTo(0, y); ctx.lineTo(st.w, y); }
    ctx.stroke();
  };
  // к чему липнет, то и видно: шаг — точками (если мельче 500), линиями — 1000, 500 и, при шаге мельче 100, сотни
  if (st.step < 100) lines(100, c.gridMinor!);
  if (st.step <= sceneCfg.gridMinorMm) lines(sceneCfg.gridMinorMm, c.gridMinor!);
  lines(sceneCfg.gridMajorMm, c.gridMajor!);
  const step = st.step;
  if (step < sceneCfg.gridMinorMm) {                               // точки — те места, куда липнет точка
    ctx.fillStyle = c.gridDot!;
    for (let a = Math.ceil(a0 / step) * step; a <= a1; a += step) for (let b = Math.ceil(b0 / step) * step; b <= b1; b += step) {
      ctx.fillRect(cam.cx + a * cam.s - 0.75, cam.cy - b * cam.s - 0.75, 1.5, 1.5);
    }
  }
}

/** В 3D — пол по метровой сетке вокруг чертежа, для ориентира. */
function floor3d(ctx: CanvasRenderingContext2D, st: DrawState, qs: V3[]): void {
  const xs = qs.map(v => v[0]), ys = qs.map(v => v[1]);
  const step = sceneCfg.gridMajorMm; const pad = 2 * step;
  const x0 = Math.floor((Math.min(0, ...xs) - pad) / step) * step, x1 = Math.ceil((Math.max(0, ...xs) + pad) / step) * step;
  const y0 = Math.floor((Math.min(0, ...ys) - pad) / step) * step, y1 = Math.ceil((Math.max(0, ...ys) + pad) / step) * step;
  ctx.strokeStyle = st.c.gridMinor!; ctx.lineWidth = 1; ctx.beginPath();
  const P = (v: V3) => project(st.cam, st.B, v);
  const seg = (a: V3, b: V3) => {
    const k = clipSeg(st.cam, st.B, a, b); if (!k) return; const p = P(k[0]), r = P(k[1]);
    const v = onScreen(p.x, p.y, r.x, r.y, st.w, st.h); if (v) { ctx.moveTo(v.x0, v.y0); ctx.lineTo(v.x1, v.y1); }
  };
  for (let x = x0; x <= x1; x += step) seg([x, y0, 0], [x, y1, 0]);
  for (let y = y0; y <= y1; y += step) seg([x0, y, 0], [x1, y, 0]);
  ctx.stroke();
}
