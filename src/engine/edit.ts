/**
 * Правки чертежа, которые не замеры: линия между узлами, удаление линии и точки, сведение и срастание точек.
 * Работают по текущему положению чертежа (после последнего пересчёта).
 */
import { SAME_MM, flatness, type Line, type Relation, type Scene } from './scene.ts';
import { add, cross, dist, dot, norm, scale, sub, type V3 } from './vec.ts';

export type Tri = { face: string; a: V3; b: V3; c: V3 };

/** Луч o + t·d против треугольника (Мёллер — Трумбор). t со знаком: точка может быть уже за поверхностью. */
export function rayTri(o: V3, d: V3, t: Tri): number | null {
  const e1 = sub(t.b, t.a), e2 = sub(t.c, t.a); const p = cross(d, e2); const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return null;
  const s = sub(o, t.a); const u = dot(s, p) / det; if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q = cross(s, e1); const v = dot(d, q) / det; if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  return dot(e2, q) / det;
}

/**
 * Удалить линию (решение 061, как в SketchUp). Ребро между двумя гранями одной плоскости (общее у них только оно) —
 * граница внутри плоскости: грани сливаются в одну (остаётся первая, обход — с её начала). Иначе грань с этим ребром
 * перестаёт быть гранью (её остальные линии остаются свободными линиями). Линию ровного объекта удалить нельзя —
 * объект удаляется целиком.
 */
export function deleteLine(sc: Scene, id: string): { ok: boolean; facesRemoved: string[]; reason?: string } {
  const l = sc.lines.get(id); if (!l) return { ok: false, facesRemoved: [], reason: 'нет линии' };
  for (const o of sc.objs.values()) if (o.lines.includes(id)) return { ok: false, facesRemoved: [], reason: `линия объекта ${o.id}` };
  const edged = [...sc.faces.values()].filter(f => !f.obj && f.loop.some((a, i) => { const b = f.loop[(i + 1) % f.loop.length]!; return (a === l.a && b === l.b) || (a === l.b && b === l.a); }));
  const merged = edged.length === 2 ? mergeLoops(edged[0]!.loop, edged[1]!.loop, l.a, l.b) : null;
  const flat = merged && flatness(merged.map(n => sc.p(n))) <= SAME_MM;
  const removed = flat ? [edged[1]!.id] : edged.map(f => f.id), keep = flat ? edged[0]! : null;
  if (keep && merged) { keep.loop = merged; keep.inner = [...new Set([...keep.inner, ...edged[1]!.inner])]; }
  for (const fid of removed) sc.faces.delete(fid);
  // объекты, приклеенные к удалённой грани, — к слитой; если грани больше нет — свободны
  for (const o of sc.objs.values()) if (o.attach && 'face' in o.attach.parent && removed.includes(o.attach.parent.face)) {
    if (keep) o.attach.parent = { face: keep.id }; else { o.attach = undefined; o.turn = 'yaw'; }
  }
  sc.lines.delete(id);
  return { ok: true, facesRemoved: removed };
}

/**
 * Обход двух граней с общим ребром a–b без этого ребра: от начала первой, в её направлении. null — у граней общее не
 * только это ребро (слитый обход прошёл бы по точке дважды).
 */
function mergeLoops(L1: string[], L2: string[], a: string, b: string): string[] | null {
  /** Обход без ребра u–v: от v до u, прочь от u. */
  const around = (L: string[], u: string, v: string): string[] => {
    const n = L.length, i = L.indexOf(u), dir = L[(i + 1) % n] === v ? 1 : -1;
    return Array.from({ length: n }, (_, k) => L[(((i + dir * (k + 1)) % n) + n) % n]!);
  };
  const p1 = around(L1, a, b), p2 = around(L2, b, a), m = [...p1, ...p2.slice(1, -1)];
  if (new Set(m).size !== m.length) return null;
  const s = m.indexOf(L1[0]!); return [...m.slice(s), ...m.slice(0, s)];
}

/**
 * Срастить линию в точке (решение 061): узел, у которого остались ровно две линии на одной прямой и ничего больше (ни
 * замеров и запросов, ни объектов, ни чужих связей на него), ничего не значит — две линии становятся одной, грани обходят его;
 * точки, стоявшие на его половинах, — на сросшейся линии. Так после
 * слияния граней уходит угол, который делил плоскость. Ответ — сросли.
 */
export function healNode(sc: Scene, id: string, removing = false): boolean {
  const ls = healable(sc, id, removing); if (!ls) return false;
  unsplit(sc, id, ls); sc.rels = sc.rels.filter(r => r.a !== id);
  for (const f of sc.faces.values()) f.inner = f.inner.filter(n => n !== id);
  sc.meas = sc.meas.filter(m => (m.kind === 'coord' ? m.node !== id : m.from !== id && m.to !== id));
  sc.req.delete(id); forgetTies(sc, id);
  sc.nodes.delete(id);
  return true;
}
/**
 * Носитель точки (098) — на чём она стоит. Точка образмерки стоит на линии (делит её: связь «на линии», две половины
 * одной прямой), на стене (своих линий нет, точка грани), у соседки (на ножке, 093) или в воздухе (ни линий, ни граней:
 * конец вектора, оставшееся от удалённого). null — узел чертежа: угол, конец линии, узел объекта.
 * Отсюда всё остальное: тянут точку по линии и по стене (087); «Удалить» и уход вектора уносят точку образмерки, узел
 * чертежа стоит (094, 095); точки образмерки ни с чем не сводятся — точка в точку не входит (093), сводятся только узлы.
 */
export type Carrier = { on: 'line'; rel: Relation } | { on: 'wall'; face: string } | { on: 'stalk'; to: string } | { on: 'air' };
export function carrierOf(sc: Scene, id: string): Carrier | null {
  if (!sc.nodes.has(id) || [...sc.objs.values()].some(o => o.nodes.includes(id))) return null;
  let deg = 0; for (const l of sc.lines.values()) if (l.a === id || l.b === id) deg++;
  if (!deg) {
    if ([...sc.faces.values()].some(f => f.loop.includes(id))) return null;
    const to = sc.stalks.get(id); if (to && sc.nodes.has(to)) return { on: 'stalk', to };
    const f = [...sc.faces.values()].find(F => !F.obj && F.inner.includes(id));
    return f ? { on: 'wall', face: f.id } : { on: 'air' };
  }
  const rel = sc.rels.find(r => r.kind === 'on' && r.a === id);
  return rel && healable(sc, id, true) ? { on: 'line', rel } : null;
}
/** Снять точку образмерки (094, 095): на линии — линия под ней срастается, иначе узел уходит; узел чертежа стоит. */
export function removePoint(sc: Scene, id: string): boolean {
  const c = carrierOf(sc, id); if (!c) return false;
  return c.on === 'line' ? healNode(sc, id, true) : deleteNode(sc, id).ok;
}

/**
 * Точка сходит с линии (093, на ножку): линия, которую она делила, срастается под ней (как healNode), сама точка остаётся
 * со своими замерами. Не на линии — ничего. Ответ — сошла.
 */
export function leaveLine(sc: Scene, id: string): boolean {
  if (!sc.rels.some(r => r.kind === 'on' && r.a === id)) return false;
  const ls = [...sc.lines.values()].filter(l => l.a === id || l.b === id);
  if (ls.length === 2) unsplit(sc, id, ls as [Line, Line]);
  sc.rels = sc.rels.filter(r => r.a !== id);
  return true;
}
/** Две половины прямой через узел — одна линия; узел уходит из обходов граней, «на линии» с концом в нём — на сросшуюся. */
function unsplit(sc: Scene, id: string, ls: [Line, Line]): void {
  const [A, Z] = ls.map(l => (l.a === id ? l.b : l.a)) as [string, string], keep = ls[0]!.id;
  for (const l of ls) sc.lines.delete(l.id); sc.line(A, Z, keep);
  for (const f of sc.faces.values()) f.loop = f.loop.filter(n => n !== id);
  // стоявшая на прямой через этот узел — на той же прямой: его конец заменяет сосед по ту сторону от неё (дальний от
  // другого конца), отсчёт — от ближнего конца (как ставит точку на линию scene.splitEdge)
  const onAZ = (r: Extract<Scene['rels'][number], { kind: 'on' }>) => {
    const o = r.from === id ? r.to : r.from, e = dist(sc.p(A), sc.p(o)) >= dist(sc.p(Z), sc.p(o)) ? A : Z, p = sc.p(r.a), de = dist(p, sc.p(e)), dz = dist(p, sc.p(o));
    return de <= dz ? { ...r, from: e, to: o, d: de } : { ...r, from: o, to: e, d: dz };
  };
  sc.rels = sc.rels.map(r => (r.kind === 'on' && r.a !== id && (r.from === id || r.to === id) ? onAZ(r) : r));
}

/**
 * Узел срастается (healNode): ничего не держит и только делит прямую — его две линии; иначе null. removing — точку
 * снимают саму (образмерка, 094): её своё и место на грани уходят с ней, смотрим только, делит ли она прямую.
 */
export function healable(sc: Scene, id: string, removing = false): [Line, Line] | null {
  if (!sc.nodes.has(id)) return null;
  if ([...sc.objs.values()].some(o => o.nodes.includes(id))) return null;
  // своя связь «на линии» не держит ничего сверх того, что точка на прямой; чужие «на линии» с концом в ней переходят на
  // сросшуюся линию (как при разрезе — на половину)
  if (!removing && (sc.own(id) || [...sc.faces.values()].some(f => f.inner.includes(id)))) return null;   // своё или держит грань — нужна
  const ls = [...sc.lines.values()].filter(l => l.a === id || l.b === id); if (ls.length !== 2) return null;
  const [A, Z] = ls.map(l => (l.a === id ? l.b : l.a)) as [string, string];
  const pa = sc.p(A), pz = sc.p(Z), p = sc.p(id), u = sub(pz, pa), L2 = dot(u, u), t = L2 > 1e-12 ? dot(sub(p, pa), u) / L2 : -1;
  if (t <= 0 || t >= 1 || norm(sub(p, add(pa, scale(u, t)))) > SAME_MM) return null;
  return [ls[0]!, ls[1]!];
}

/**
 * Точка на линии (решение 056): новый узел в точке p на отрезке (не у его концов), линия a–b становится двумя: a–n
 * (прежний id) и n–b. Каждая грань с ребром a–b получает n в обходе между a и b — плоскость тянется и за новой точкой.
 * Новая точка остаётся на этой прямой (связь on от ближнего конца, как у точки, поставленной на ребро: поле держит её
 * на линии, сдвиг концов рукой везёт её с линией). Прежние связи «узел на линии» переходят на ту половину, где узел
 * стоит. Линию ровного объекта не разделить. Ответ — id узла.
 */
export function splitLine(sc: Scene, id: string, p: V3): string | null {
  const l = sc.lines.get(id); if (!l) return null;
  if ([...sc.objs.values()].some(o => o.lines.includes(id))) return null;
  const A = sc.p(l.a), B = sc.p(l.b), L = dist(A, B), t = L > 1e-9 ? dot(sub(p, A), sub(B, A)) / (L * L) : 0;
  if (t * L <= SAME_MM || (1 - t) * L <= SAME_MM) return null;            // у конца — это уже конец
  const q = add(A, scale(sub(B, A), t)), a = l.a, b = l.b;
  const n = sc.newId('n'); sc.nodes.set(n, { id: n, p: q });
  cutAt(sc, id, n);
  const dn = dist(A, q);
  sc.rels.push(dn <= L / 2 ? { kind: 'on', a: n, from: a, to: b, d: dn } : { kind: 'on', a: n, from: b, to: a, d: L - dn });
  return n;
}
/**
 * Разрезать линию id в узле n, что лежит на ней (общее у splitLine и seatOnLines): линия a–b — a–n (прежний id) и
 * n–b; грани с ребром a–b получают n в обход между a и b; связи «на линии» — на ту половину, где их точка.
 */
function cutAt(sc: Scene, id: string, n: string): void {
  const l = sc.lines.get(id)!, a = l.a, b = l.b, A = sc.p(a), L = dist(A, sc.p(b)), dn = dist(A, sc.p(n));
  l.b = n; sc.line(n, b);
  for (const f of sc.faces.values()) {
    if (f.obj) continue;
    for (let i = 0; i < f.loop.length; i++) {
      const u = f.loop[i]!, v = f.loop[(i + 1) % f.loop.length]!;
      if ((u === a && v === b) || (u === b && v === a)) { f.loop.splice(i + 1, 0, n); break; }
    }
  }
  for (const r of sc.rels) {
    if (r.kind !== 'on' || r.a === n || !((r.from === a && r.to === b) || (r.from === b && r.to === a))) continue;
    const fromA = r.from === a, d0 = fromA ? dn : L - dn;                      // от «своего» конца до узла
    if (r.d <= d0) r.to = n; else { r.from = n; r.d -= d0; }
  }
}

/**
 * Узел на ребре — в ребре (106): узел чертежа (у него свои линии), лежащий внутри линии, которая — ребро грани (стены),
 * делит её — как брошенный на линию (059); грани с этим ребром получают его в обход, так стена с каждой стороны ребра
 * знает, где на нём кончилась линия (балка у угла, у верха). Совпавшие после этого линии — одна. Свободные линии (не
 * рёбра) не трогает: короткая, нарисованная на длинной, остаётся своей. Точки образмерки (без своих линий) и ровные
 * объекты — тоже. Ответ — сколько разрезов и какие линии слились в какие (выбор переходит на оставшуюся).
 */
export function seatOnLines(sc: Scene): { cuts: number; merged: Map<string, string> } {
  const objL = new Set([...sc.objs.values()].flatMap(o => o.lines)), objN = new Set([...sc.objs.values()].flatMap(o => o.nodes));
  let cuts = 0;
  for (let guard = 0; guard < 500; guard++) {
    const deg = new Map<string, number>(); for (const l of sc.lines.values()) for (const k of [l.a, l.b]) deg.set(k, (deg.get(k) ?? 0) + 1);
    const edge = new Set<string>(); for (const f of sc.faces.values()) if (!f.obj) f.loop.forEach((k, i) => edge.add([k, f.loop[(i + 1) % f.loop.length]!].sort().join('|')));
    let hit: [string, string] | null = null;
    search: for (const l of sc.lines.values()) {
      if (objL.has(l.id) || !edge.has([l.a, l.b].sort().join('|'))) continue;
      const A = sc.p(l.a), u = sub(sc.p(l.b), A), L2 = dot(u, u), L = Math.sqrt(L2); if (L < 4 * SAME_MM) continue;
      for (const [id, nd] of sc.nodes) {
        if (id === l.a || id === l.b || !deg.get(id) || objN.has(id)) continue;
        const t = dot(sub(nd.p, A), u) / L2; if (t * L <= SAME_MM || (1 - t) * L <= SAME_MM) continue;
        if (dist(nd.p, add(A, scale(u, t))) <= SAME_MM) { hit = [l.id, id]; break search; }
      }
    }
    if (!hit) break;
    cutAt(sc, hit[0], hit[1]); cuts++;
  }
  const seen = new Map<string, string>(), merged = new Map<string, string>();
  if (cuts) for (const l of [...sc.lines.values()]) { const k = [l.a, l.b].sort().join('|'), was = seen.get(k); if (was) { sc.lines.delete(l.id); merged.set(l.id, was); } else seen.set(k, l.id); }
  return { cuts, merged };
}

/**
 * Удалить узел вместе с его линиями (грани с этими рёбрами перестают быть гранями), связями и замерами.
 * Из точек внутри граней узел просто убирается; его замеры уходят с ним (069). Узел ровного объекта отдельно не удалить.
 */
export function deleteNode(sc: Scene, id: string): { ok: boolean; reason?: string } {
  if (!sc.nodes.has(id)) return { ok: false, reason: 'нет узла' };
  for (const o of sc.objs.values()) if (o.nodes.includes(id)) return { ok: false, reason: `узел объекта ${o.id}` };
  for (const l of [...sc.lines.values()]) if (l.a === id || l.b === id) deleteLine(sc, l.id);
  for (const f of [...sc.faces.values()]) {
    if (f.loop.includes(id)) { sc.faces.delete(f.id); for (const o of sc.objs.values()) if (o.attach && 'face' in o.attach.parent && o.attach.parent.face === f.id) { o.attach = undefined; o.turn = 'yaw'; } }
    else f.inner = f.inner.filter(n => n !== id);
  }
  sc.rels = sc.rels.filter(r => r.a !== id && r.from !== id && r.to !== id);
  sc.meas = sc.meas.filter(m => (m.kind === 'coord' ? m.node !== id : m.from !== id && m.to !== id));   // замеры уходят с точкой (069)
  sc.nodes.delete(id); sc.req.delete(id); forgetTies(sc, id);
  return { ok: true };
}
/** Узел ушёл — ножки и высоты намертво с ним (093, 100): у кого он был соседкой или источником, те — обычные точки. */
function forgetTies(sc: Scene, id: string): void {
  sc.stalks.delete(id); for (const [k, m] of [...sc.stalks]) if (m === id) sc.stalks.delete(k);
  sc.ties.delete(id); for (const [k, m] of [...sc.ties]) if (m === id) sc.ties.delete(k);
}

/** Удалить грань: её линии остаются, приклеенные к ней объекты становятся свободными. */
export function deleteFace(sc: Scene, id: string): boolean {
  const f = sc.faces.get(id); if (!f || f.obj) return false;
  sc.faces.delete(id);
  for (const o of sc.objs.values()) if (o.attach && 'face' in o.attach.parent && o.attach.parent.face === id) { o.attach = undefined; o.turn = 'yaw'; }
  return true;
}

/**
 * Отделить: новый узел в той же точке, указанные линии и грани переходят на него, остальное остаётся на старом.
 * Так тянется только выбранное, а то, что с ним сходилось, стоит на месте. Узлы объектов не отделяются.
 */
export function detachNode(sc: Scene, id: string, lines: string[], faces: string[]): string | null {
  const n = sc.nodes.get(id); if (!n || [...sc.objs.values()].some(o => o.nodes.includes(id))) return null;
  const nid = sc.newId('n'); sc.nodes.set(nid, { id: nid, p: [...n.p] as V3 });
  for (const lid of lines) { const l = sc.lines.get(lid); if (!l) continue; if (l.a === id) l.a = nid; if (l.b === id) l.b = nid; }
  for (const fid of faces) { const f = sc.faces.get(fid); if (!f || f.obj) continue; f.loop = f.loop.map(x => (x === id ? nid : x)); f.inner = f.inner.map(x => (x === id ? nid : x)); }
  // ребро, общее с гранью, что осталась, у каждой теперь своё
  for (const f of sc.faces.values()) for (let i = 0; i < f.loop.length; i++) sc.line(f.loop[i]!, f.loop[(i + 1) % f.loop.length]!);
  return nid;
}

/**
 * Свести узел drop в keep (бросил точку на точку — соединились): линии, грани, связи и замеры переходят на keep,
 * линия, сжавшаяся в точку, и повтор линии уходят, грань без площади — тоже.
 */
export function mergeNodes(sc: Scene, keep: string, drop: string): boolean {
  if (keep === drop || !sc.nodes.has(keep) || !sc.nodes.has(drop) || [...sc.objs.values()].some(o => o.nodes.includes(drop))) return false;
  const re = (x: string) => (x === drop ? keep : x);
  const seen = new Set<string>();
  for (const l of [...sc.lines.values()]) {
    l.a = re(l.a); l.b = re(l.b); const k = [l.a, l.b].sort().join('|');
    if (l.a === l.b || seen.has(k)) sc.lines.delete(l.id); else seen.add(k);
  }
  for (const f of [...sc.faces.values()]) {
    const loop = f.loop.map(re).filter((x, i, a) => x !== a[(i + 1) % a.length]);
    if (loop.length < 3) sc.faces.delete(f.id); else { f.loop = loop; f.inner = f.inner.map(re); }
  }
  sc.rels = sc.rels.map(r => ({ ...r, a: re(r.a), from: re(r.from), to: re(r.to) }));
  sc.meas = sc.meas.map(m => (m.kind === 'coord' ? { ...m, node: re(m.node) } : { ...m, from: re(m.from), to: re(m.to) }));
  const rq = (sc.req.get(keep) ?? 0) | (sc.req.get(drop) ?? 0); if (rq) sc.req.set(keep, rq); sc.req.delete(drop);   // запросы — вместе
  sc.stalks.delete(drop); for (const [k, m] of [...sc.stalks]) if (m === drop) { if (k === keep) sc.stalks.delete(k); else sc.stalks.set(k, keep); }
  for (const c of sc.cols.values()) c.pts = [...new Set(c.pts.map(re))];                 // вертикаль — с оставшимся (099)
  sc.ties.delete(drop); for (const [k, m] of [...sc.ties]) if (m === drop) { if (k === keep) sc.ties.delete(k); else sc.ties.set(k, keep); }
  if (sc.stalks.get(keep) === keep) sc.stalks.delete(keep);
  sc.nodes.delete(drop);
  return true;
}

/**
 * Одна точка на одно место: узлы чертежа ближе SAME_MM (как при постановке, `node()`) сводятся в один — старший остаётся
 * (ноль и узел объекта — всегда). Так не бывает двух несоединённых углов в одном месте и линий-двойников. Точки
 * образмерки (есть носитель, `carrierOf`) не сводятся ни с чем: точка в точку не входит (093, 098).
 */
export function weldNodes(sc: Scene): number {
  const tol = SAME_MM, cell = (v: number) => Math.floor(v / tol), key = (c: number[]) => c.join(',');
  const grid = new Map<string, string[]>(); let merged = 0;
  for (const id of [...sc.nodes.keys()]) {                    // по порядку появления: старший остаётся
    const n = sc.nodes.get(id); if (!n || carrierOf(sc, id)) continue;        // точка образмерки ни с чем не сводится (093, 098)
    const c = n.p.map(cell); let target: string | null = null;
    search: for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const o of grid.get(key([c[0]! + dx, c[1]! + dy, c[2]! + dz])) ?? []) {
        const m = sc.nodes.get(o); if (m && Math.hypot(m.p[0] - n.p[0], m.p[1] - n.p[1], m.p[2] - n.p[2]) <= tol) { target = o; break search; }
      }
    }
    if (target && (mergeNodes(sc, target, id) || mergeNodes(sc, id, target))) merged++;   // узел объекта остаётся, сводится другой
    if (sc.nodes.has(id)) { const k = key(c); grid.set(k, [...(grid.get(k) ?? []), id]); }   // остался (или он — ноль)
  }
  return merged;
}
