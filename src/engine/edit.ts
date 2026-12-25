/**
 * Правки чертежа, которые не замеры: «вдвинуть» объект до поверхности, линия между узлами, удаление линии.
 * Работают по текущему положению чертежа (после последнего пересчёта).
 */
import { faceSurface } from './surface.ts';
import { FLAT_MM, flatness, type Line, type Scene } from './scene.ts';
import { add, cols, cross, dist, dot, eigSym, mean, mv, norm, rotVec, rotZ, scale, sub, unit, UP, type M3, type V3 } from './vec.ts';

export type Tri = { face: string; a: V3; b: V3; c: V3 };

/** Треугольники граней по текущему положению (кроме граней указанных объектов). */
export function surfaceTris(sc: Scene, skipObjs: Set<string> = new Set()): Tri[] {
  const out: Tri[] = [];
  for (const f of sc.faces.values()) {
    if (f.obj && skipObjs.has(f.obj)) continue;
    const s = faceSurface(sc, f), V = s.ids.map(n => sc.p(n));
    for (const [a, b, c] of s.tris) out.push({ face: f.id, a: V[a]!, b: V[b]!, c: V[c]! });
  }
  return out;
}

/** Луч o + t·d против треугольника (Мёллер — Трумбор). t со знаком: точка может быть уже за поверхностью. */
export function rayTri(o: V3, d: V3, t: Tri): number | null {
  const e1 = sub(t.b, t.a), e2 = sub(t.c, t.a); const p = cross(d, e2); const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return null;
  const s = sub(o, t.a); const u = dot(s, p) / det; if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q = cross(s, e1); const v = dot(d, q) / det; if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  return dot(e2, q) / det;
}

/** Ближайшее по модулю пересечение прямой o + t·d с поверхностями. */
export function hit(o: V3, d: V3, tris: Tri[]): { t: number; face: string } | null {
  let best: { t: number; face: string } | null = null;
  for (const tr of tris) { const t = rayTri(o, d, tr); if (t !== null && (best === null || Math.abs(t) < Math.abs(best.t))) best = { t, face: tr.face }; }
  return best;
}

export interface PushResult {
  ok: boolean;
  /** Грань, к которой объект приклеен после вдвигания. */
  face?: string;
  /** Сдвиг вдоль направления, мм. */
  shift: number;
  /** Насколько каждый угол грани касания утоплен в поверхность после вдвигания, мм (0 — касается). */
  sunk: number[];
  reason?: string;
}

/**
 * «Вдвинуть»: объект едет по направлению dir (по умолчанию — назад, против своей оси «наружу»), пока ни один угол
 * грани касания не торчит перед поверхностью (последний угол дошёл, остальные утоплены). С поворотом — сначала
 * встаёт по средней плоскости поверхности под собой: turn 'yaw' — только вокруг вертикали, 'tilt' — по двум осям.
 * После вдвигания объект приклеивается задней гранью к поверхности, которую задел, и дальше поле ведёт его с ней.
 */
export function pushIn(sc: Scene, oid: string, opts: { dir?: V3; turn?: 'none' | 'yaw' | 'tilt' } = {}): PushResult {
  const o = sc.objs.get(oid); if (!o) return { ok: false, shift: 0, sunk: [], reason: 'нет объекта' };
  const out: V3 = [o.axes[1], o.axes[4], o.axes[7]];
  const d = unit(opts.dir ?? scale(out, -1));
  const skip = new Set([oid]); for (const x of sc.objs.values()) if (x.attach && 'obj' in x.attach.parent && x.attach.parent.obj === oid) skip.add(x.id);
  const tris = surfaceTris(sc, skip);
  const back = sc.faces.get(o.faces[0]!)!.loop;
  const center = mean(o.nodes.map(n => sc.p(n)));
  const turn = opts.turn ?? 'none';
  if (turn !== 'none') {
    // средняя плоскость поверхности под объектом: точки попадания лучей по сетке задней грани
    const P = back.map(n => sc.p(n)); const pts: V3[] = [];
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
      const q = add(add(P[0]!, scale(sub(P[1]!, P[0]!), i / 6)), scale(sub(P[3]!, P[0]!), j / 6));
      const h = hit(q, d, tris); if (h) pts.push(add(q, scale(d, h.t)));
    }
    if (pts.length >= 3) {
      const c = mean(pts); const C: M3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (const p of pts) { const r = sub(p, c); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[3 * a + b] += r[a]! * r[b]!; }
      const { w, V } = eigSym(C); const k = w.indexOf(Math.min(...w)); let n: V3 = [V[k]!, V[3 + k]!, V[6 + k]!];
      if (dot(n, d) > 0) n = scale(n, -1);                      // наружу — навстречу движению
      let R: M3;
      if (turn === 'yaw') {
        // только вокруг вертикали: горизонталь оси «наружу» встаёт по горизонтали нормали поверхности
        const hz = unit([n[0], n[1], 0]), oz = unit([out[0], out[1], 0]);
        R = norm(hz) > 0 && norm(oz) > 0 ? rotZ(Math.atan2(oz[0] * hz[1] - oz[1] * hz[0], dot(oz, hz))) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
      } else R = minimalRot(out, n);
      for (const id of o.nodes) { const p = sc.p(id); p.splice(0, 3, ...add(center, mv(R, sub(p, center)))); }
      const ax = [0, 1, 2].map(j => mv(R, [o.axes[j]!, o.axes[3 + j]!, o.axes[6 + j]!])) as [V3, V3, V3];
      o.axes = cols(ax[0], ax[1], ax[2]);
    }
  }
  const hits = back.map(n => hit(sc.p(n), d, tris));
  const got = hits.filter((h): h is { t: number; face: string } => h !== null);
  if (!got.length) return { ok: false, shift: 0, sunk: [], reason: 'по направлению нет поверхности' };
  const shift = Math.max(...got.map(h => h.t));
  for (const id of o.nodes) { const p = sc.p(id); p.splice(0, 3, ...add(p, scale(d, shift))); }
  // основа — грань под центром задней грани, иначе та, которую задело больше углов
  const mid = mean(back.map(n => sc.p(n)));
  const hc = hit(mid, d, tris);
  const count = new Map<string, number>(); for (const h of got) count.set(h.face, (count.get(h.face) ?? 0) + 1);
  const face = hc?.face ?? [...count.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  o.attach = { parent: { face }, contact: 'back' }; o.turn = 'parent';
  const sunk = back.map(n => { const h = hit(sc.p(n), d, tris); return h ? Math.max(0, -h.t) : NaN; });
  return { ok: true, face, shift, sunk };
}

/** Кратчайший поворот единичного a в единичный b. */
function minimalRot(a: V3, b: V3): M3 {
  const v = cross(a, b); const s = norm(v), c = dot(a, b);
  if (s < 1e-12) return c > 0 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : rotVec(scale(unit(cross(a, Math.abs(dot(a, UP)) < 0.9 ? UP : [1, 0, 0])), Math.PI));
  return rotVec(scale(v, Math.atan2(s, c) / s));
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
  const flat = merged && flatness(merged.map(n => sc.p(n))) <= FLAT_MM;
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
export function healNode(sc: Scene, id: string): boolean {
  const ls = healable(sc, id); if (!ls) return false;
  const [A, Z] = ls.map(l => (l.a === id ? l.b : l.a)) as [string, string], keep = ls[0]!.id;
  for (const l of ls) sc.lines.delete(l.id); sc.line(A, Z, keep);
  for (const f of sc.faces.values()) f.loop = f.loop.filter(n => n !== id);
  // стоявшая на прямой через этот узел — на той же прямой: его конец заменяет сосед по ту сторону от неё (дальний от
  // другого конца), отсчёт — от ближнего конца (как ставит точку на линию scene.splitEdge)
  const onAZ = (r: Extract<Scene['rels'][number], { kind: 'on' }>) => {
    const o = r.from === id ? r.to : r.from, e = dist(sc.p(A), sc.p(o)) >= dist(sc.p(Z), sc.p(o)) ? A : Z, p = sc.p(r.a), de = dist(p, sc.p(e)), dz = dist(p, sc.p(o));
    return de <= dz ? { ...r, from: e, to: o, d: de } : { ...r, from: o, to: e, d: dz };
  };
  sc.rels = sc.rels.filter(r => r.a !== id).map(r => (r.kind === 'on' && (r.from === id || r.to === id) ? onAZ(r) : r)); sc.nodes.delete(id);
  return true;
}

/** Узел срастается (healNode): ничего не держит и только делит прямую — его две линии; иначе null. */
export function healable(sc: Scene, id: string): [Line, Line] | null {
  if (!sc.nodes.has(id)) return null;
  if ([...sc.objs.values()].some(o => o.nodes.includes(id))) return null;
  // своя связь «на линии» не держит ничего сверх того, что точка на прямой; чужие «на линии» с концом в ней переходят на
  // сросшуюся линию (как при разрезе — на половину); другие связи на неё держат
  if (sc.rels.some(r => (r.a === id && r.kind !== 'on') || (r.kind !== 'on' && r.b === id))) return null;
  if (sc.meas.some(m => (m.kind === 'coord' ? m.node === id : m.from === id || m.to === id)) || sc.req.has(id)) return null;   // замер или запрос — точка нужна
  if ([...sc.faces.values()].some(f => f.inner.includes(id))) return null;
  const ls = [...sc.lines.values()].filter(l => l.a === id || l.b === id); if (ls.length !== 2) return null;
  const [A, Z] = ls.map(l => (l.a === id ? l.b : l.a)) as [string, string];
  const pa = sc.p(A), pz = sc.p(Z), p = sc.p(id), u = sub(pz, pa), L2 = dot(u, u), t = L2 > 1e-12 ? dot(sub(p, pa), u) / L2 : -1;
  if (t <= 0 || t >= 1 || norm(sub(p, add(pa, scale(u, t)))) > sc.snapTol) return null;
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
  if (t * L <= sc.snapTol || (1 - t) * L <= sc.snapTol) return null;            // у конца — это уже конец
  const q = add(A, scale(sub(B, A), t)), a = l.a, b = l.b;
  const n = sc.newId('n'); sc.nodes.set(n, { id: n, p: q });
  l.b = n; sc.line(n, b);
  for (const f of sc.faces.values()) {
    if (f.obj) continue;
    for (let i = 0; i < f.loop.length; i++) {
      const u = f.loop[i]!, v = f.loop[(i + 1) % f.loop.length]!;
      if ((u === a && v === b) || (u === b && v === a)) { f.loop.splice(i + 1, 0, n); break; }
    }
  }
  const dn = dist(A, q);
  for (const r of sc.rels) {
    if (r.kind !== 'on' || !((r.from === a && r.to === b) || (r.from === b && r.to === a))) continue;
    const fromA = r.from === a, d0 = fromA ? dn : L - dn;                      // от «своего» конца до новой точки
    if (r.d <= d0) r.to = n; else { r.from = n; r.d -= d0; }
  }
  sc.rels.push(dn <= L / 2 ? { kind: 'on', a: n, from: a, to: b, d: dn } : { kind: 'on', a: n, from: b, to: a, d: L - dn });
  return n;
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
  sc.rels = sc.rels.filter(r => r.a !== id && (r.kind === 'on' ? r.from !== id && r.to !== id : r.b !== id));
  sc.meas = sc.meas.filter(m => (m.kind === 'coord' ? m.node !== id : m.from !== id && m.to !== id));   // замеры уходят с точкой (069)
  sc.nodes.delete(id); sc.req.delete(id);
  return { ok: true };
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
  sc.rels = sc.rels.map(r => (r.kind === 'on' ? { ...r, a: re(r.a), from: re(r.from), to: re(r.to) } : { ...r, a: re(r.a), b: re(r.b) }));
  sc.meas = sc.meas.map(m => (m.kind === 'coord' ? { ...m, node: re(m.node) } : { ...m, from: re(m.from), to: re(m.to) }));
  const rq = (sc.req.get(keep) ?? 0) | (sc.req.get(drop) ?? 0); if (rq) sc.req.set(keep, rq); sc.req.delete(drop);   // запросы — вместе
  sc.nodes.delete(drop);
  return true;
}

/**
 * Одна точка на одно место: узлы ближе snapTol (как при постановке, `node()`) сводятся в один — старший остаётся
 * (ноль и узел объекта — всегда). Так не бывает двух несоединённых точек в одном месте и линий-двойников.
 */
export function weldNodes(sc: Scene): number {
  const tol = sc.snapTol, cell = (v: number) => Math.floor(v / tol), key = (c: number[]) => c.join(',');
  const grid = new Map<string, string[]>(); let merged = 0;
  for (const id of [...sc.nodes.keys()]) {                    // по порядку появления: старший остаётся
    const n = sc.nodes.get(id); if (!n) continue;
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
