/**
 * Правки чертежа, которые не замеры: «вдвинуть» объект до поверхности, линия между узлами, удаление линии.
 * Работают по текущему положению чертежа (после последнего пересчёта).
 */
import { triangulate } from './field.ts';
import { faceFrame, to2, type Scene } from './scene.ts';
import { add, cols, cross, dot, eigSym, mean, mv, norm, rotVec, rotZ, scale, sub, unit, UP, type M3, type V3 } from './vec.ts';

export type Tri = { face: string; a: V3; b: V3; c: V3 };

/** Треугольники граней по текущему положению (кроме граней указанных объектов). */
export function surfaceTris(sc: Scene, skipObjs: Set<string> = new Set()): Tri[] {
  const out: Tri[] = [];
  for (const f of sc.faces.values()) {
    if (f.obj && skipObjs.has(f.obj)) continue;
    const P = f.loop.map(n => sc.p(n)); const I = f.inner.map(n => sc.p(n)); const fr = faceFrame(P);
    const all = [...P, ...I];
    for (const [a, b, c] of triangulate(P.map(p => to2(fr, p)), I.map(p => to2(fr, p)))) out.push({ face: f.id, a: all[a]!, b: all[b]!, c: all[c]! });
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
 * Удалить линию. Грань, у которой это ребро, перестаёт быть гранью (её остальные линии остаются свободными линиями).
 * Линию ровного объекта удалить нельзя — объект удаляется целиком.
 */
export function deleteLine(sc: Scene, id: string): { ok: boolean; facesRemoved: string[]; reason?: string } {
  const l = sc.lines.get(id); if (!l) return { ok: false, facesRemoved: [], reason: 'нет линии' };
  for (const o of sc.objs.values()) if (o.lines.includes(id)) return { ok: false, facesRemoved: [], reason: `линия объекта ${o.id}` };
  const removed: string[] = [];
  for (const f of [...sc.faces.values()]) {
    if (f.obj) continue;
    const L = f.loop; let edge = false;
    for (let i = 0; i < L.length; i++) { const a = L[i]!, b = L[(i + 1) % L.length]!; if ((a === l.a && b === l.b) || (a === l.b && b === l.a)) edge = true; }
    if (edge) { sc.faces.delete(f.id); removed.push(f.id); }
  }
  // объекты, приклеенные к удалённой грани, становятся свободными
  for (const o of sc.objs.values()) if (o.attach && 'face' in o.attach.parent && removed.includes(o.attach.parent.face)) { o.attach = undefined; o.turn = 'yaw'; }
  sc.lines.delete(id);
  return { ok: true, facesRemoved: removed };
}

/**
 * Удалить узел вместе с его линиями (грани с этими рёбрами перестают быть гранями), связями и замерами.
 * Из точек внутри граней узел просто убирается. Узел ровного объекта отдельно не удалить; узел нуля — тоже.
 */
export function deleteNode(sc: Scene, id: string): { ok: boolean; reason?: string } {
  if (!sc.nodes.has(id)) return { ok: false, reason: 'нет узла' };
  for (const o of sc.objs.values()) if (o.nodes.includes(id)) return { ok: false, reason: `узел объекта ${o.id}` };
  if (sc.zero?.node === id) return { ok: false, reason: 'узел нуля' };
  for (const l of [...sc.lines.values()]) if (l.a === id || l.b === id) deleteLine(sc, l.id);
  for (const f of [...sc.faces.values()]) {
    if (f.loop.includes(id)) { sc.faces.delete(f.id); for (const o of sc.objs.values()) if (o.attach && 'face' in o.attach.parent && o.attach.parent.face === f.id) { o.attach = undefined; o.turn = 'yaw'; } }
    else f.inner = f.inner.filter(n => n !== id);
  }
  sc.rels = sc.rels.filter(r => r.a !== id && (r.kind === 'on' ? r.from !== id && r.to !== id : r.b !== id));
  sc.meas = sc.meas.filter(m => (m.kind === 'coord' ? m.node !== id : m.from !== id && m.to !== id));
  if (sc.zero?.dir === id) sc.zero.dir = sc.zero.node;
  sc.nodes.delete(id);
  return { ok: true };
}

/** Удалить грань: её линии остаются, приклеенные к ней объекты становятся свободными. */
export function deleteFace(sc: Scene, id: string): boolean {
  const f = sc.faces.get(id); if (!f || f.obj) return false;
  sc.faces.delete(id);
  for (const o of sc.objs.values()) if (o.attach && 'face' in o.attach.parent && o.attach.parent.face === id) { o.attach = undefined; o.turn = 'yaw'; }
  return true;
}
