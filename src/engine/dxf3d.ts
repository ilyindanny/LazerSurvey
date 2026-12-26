/**
 * Выгрузка чертежа в трёхмерный DXF R12 (ASCII): линии (LINE), грани — каждая одним объектом (3DFACE для треугольника
 * и плоского четырёхугольника, иначе многогранная сеть с невидимыми внутренними рёбрами), точки замеров (POINT), лазер. Координаты — от нуля, мм, правая тройка, как в
 * AutoCAD: X — вдоль (x вида), Y — вглубь, от лазера к фронту (−y вида), Z — высота. Тогда план в AutoCAD — как вид
 * сверху в программе (фронт наверху), вид спереди — как «Спереди» (от лазера на фронт), без зеркала.
 * Слои: ARCH — грани и линии архитектуры, OBJECTS — ровные объекты, POINTS — замеренные и запрошенные узлы, STALKS — точки
 * на ножке с ножкой от соседки (093), LASER.
 * Подписи — латиницей: ASCII R12 не знает юникода.
 */
import { faceSurface } from './surface.ts';
import { type Scene } from './scene.ts';
import { toView, viewFrame, type ViewFrame } from './view.ts';
import { type V3 } from './vec.ts';

const num = (v: number): string => (Math.round(v * 1000) / 1000).toFixed(3);
const pair = (code: number, value: string | number): string => `${code}\n${value}\n`;
const xyz = (k: number, p: V3): string => pair(10 + k, num(p[0])) + pair(20 + k, num(p[1])) + pair(30 + k, num(p[2]));

export interface Dxf3dResult { text: string; counts: { lines: number; faces: number; points: number } }

/** Координаты вида → DXF: y вида смотрит к лазеру (на экране это не зеркалит), в DXF ось Y — вглубь, к фронту. */
export const toDxf = (q: V3): V3 => [q[0], -q[1], q[2]];

export function exportDxf3d(sc: Scene, frame: ViewFrame = viewFrame(sc)): Dxf3dResult {
  const V = (id: string): V3 => toDxf(toView(frame, sc.p(id)));
  const ent: string[] = []; const counts = { lines: 0, faces: 0, points: 0 };
  const objLines = new Set<string>(); for (const o of sc.objs.values()) for (const l of o.lines) objLines.add(l);
  for (const l of sc.lines.values()) {
    ent.push(pair(0, 'LINE') + pair(8, objLines.has(l.id) ? 'OBJECTS' : 'ARCH') + xyz(0, V(l.a)) + xyz(1, V(l.b))); counts.lines++;
  }
  for (const f of sc.faces.values()) {
    const layer = f.obj ? 'OBJECTS' : 'ARCH';
    // поверхность грани (074): плоская — по углам (точки на кромках и на ней самой формы не меняют); гнутая — через
    // углы и все её точки, как её видно на экране
    const { flat, ids, n, tris } = faceSurface(sc, f);
    // одна грань — один объект: треугольник и плоский четырёхугольник — 3DFACE; остальное — многогранная сеть (POLYLINE 64),
    // внутри неё треугольники с невидимыми внутренними рёбрами — в AutoCAD это одна грань, а не россыпь треугольников
    if (flat && (n === 3 || n === 4)) {
      ent.push(pair(0, '3DFACE') + pair(8, layer) + [0, 1, 2, 3].map(k => xyz(k, V(ids[Math.min(k, n - 1)]!))).join('')); counts.faces++; continue;
    }
    const border = (a: number, b: number) => a < n && b < n && (Math.abs(a - b) === 1 || Math.abs(a - b) === n - 1);
    const ix = (a: number, b: number) => (border(a, b) ? 1 : -1) * (a + 1);   // минус — ребро от этой вершины невидимо
    ent.push(pair(0, 'POLYLINE') + pair(8, layer) + pair(66, 1) + xyz(0, [0, 0, 0]) + pair(70, 64) + pair(71, ids.length) + pair(72, tris.length) +
      ids.map(id => pair(0, 'VERTEX') + pair(8, layer) + xyz(0, V(id)) + pair(70, 192)).join('') +
      tris.map(([a, b, c]) => pair(0, 'VERTEX') + pair(8, layer) + xyz(0, [0, 0, 0]) + pair(70, 128) + pair(71, ix(a, b)) + pair(72, ix(b, c)) + pair(73, ix(c, a))).join('') +
      pair(0, 'SEQEND') + pair(8, layer));
    counts.faces++;
  }
  // точки замеров и запросов (014: точка без запросов и без чисел в DXF не идёт)
  const measured = new Set<string>(sc.req.keys()); for (const m of sc.meas) { if (m.kind === 'coord') measured.add(m.node); else { measured.add(m.from); measured.add(m.to); } }
  for (const id of measured) { if (!sc.nodes.has(id) || sc.stalks.has(id)) continue; ent.push(pair(0, 'POINT') + pair(8, 'POINTS') + xyz(0, V(id))); counts.points++; }
  // точки на ножке (093) — свой слой: точка и ножка от соседки; стену они не держат
  for (const [k, m] of sc.stalks) {
    if (!sc.nodes.has(k) || !sc.nodes.has(m)) continue;
    ent.push(pair(0, 'POINT') + pair(8, 'STALKS') + xyz(0, V(k)) + pair(0, 'LINE') + pair(8, 'STALKS') + xyz(0, V(m)) + xyz(1, V(k))); counts.points++;
  }
  ent.push(pair(0, 'POINT') + pair(8, 'LASER') + xyz(0, toDxf(toView(frame, [0, 0, 0]))));
  const layers: [string, number][] = [['ARCH', 7], ['OBJECTS', 3], ['POINTS', 1], ['STALKS', 6], ['LASER', 5]];
  const header = pair(0, 'SECTION') + pair(2, 'HEADER') + pair(9, '$ACADVER') + pair(1, 'AC1009') + pair(0, 'ENDSEC');
  const tables = pair(0, 'SECTION') + pair(2, 'TABLES') +
    pair(0, 'TABLE') + pair(2, 'LTYPE') + pair(70, 1) +
    pair(0, 'LTYPE') + pair(2, 'CONTINUOUS') + pair(70, 0) + pair(3, 'Solid line') + pair(72, 65) + pair(73, 0) + pair(40, '0.0') +
    pair(0, 'ENDTAB') +
    pair(0, 'TABLE') + pair(2, 'LAYER') + pair(70, layers.length) +
    layers.map(([nm, c]) => pair(0, 'LAYER') + pair(2, nm) + pair(70, 0) + pair(62, c) + pair(6, 'CONTINUOUS')).join('') +
    pair(0, 'ENDTAB') + pair(0, 'ENDSEC');
  return { text: header + tables + pair(0, 'SECTION') + pair(2, 'ENTITIES') + ent.join('') + pair(0, 'ENDSEC') + pair(0, 'EOF'), counts };
}
