/**
 * Выгрузка чертежа в трёхмерный DXF R12 (ASCII): линии (LINE), грани (3DFACE, многоугольник — треугольниками
 * с невидимыми внутренними рёбрами), точки замеров (POINT), лазер. Координаты — вида (от нуля, см. view.ts), мм.
 * Слои: ARCH — грани и линии архитектуры, OBJECTS — ровные объекты, POINTS — замеренные узлы, LASER.
 * Подписи — латиницей: ASCII R12 не знает юникода.
 */
import { triangulate } from './field.ts';
import { faceFrame, to2, type Scene } from './scene.ts';
import { toView, viewFrame, type ViewFrame } from './view.ts';
import type { V3 } from './vec.ts';

const num = (v: number): string => (Math.round(v * 1000) / 1000).toFixed(3);
const pair = (code: number, value: string | number): string => `${code}\n${value}\n`;
const xyz = (k: number, p: V3): string => pair(10 + k, num(p[0])) + pair(20 + k, num(p[1])) + pair(30 + k, num(p[2]));

export interface Dxf3dResult { text: string; counts: { lines: number; faces: number; points: number } }

export function exportDxf3d(sc: Scene, frame: ViewFrame = viewFrame(sc)): Dxf3dResult {
  const V = (id: string): V3 => toView(frame, sc.p(id));
  const ent: string[] = []; const counts = { lines: 0, faces: 0, points: 0 };
  const objLines = new Set<string>(); for (const o of sc.objs.values()) for (const l of o.lines) objLines.add(l);
  for (const l of sc.lines.values()) {
    ent.push(pair(0, 'LINE') + pair(8, objLines.has(l.id) ? 'OBJECTS' : 'ARCH') + xyz(0, V(l.a)) + xyz(1, V(l.b))); counts.lines++;
  }
  for (const f of sc.faces.values()) {
    const layer = f.obj ? 'OBJECTS' : 'ARCH';
    const ids = [...f.loop, ...f.inner]; const P = ids.map(id => sc.p(id));
    const n = f.loop.length;
    const tris: [number, number, number][] = n === 4 && !f.inner.length ? [] : (() => { const fr = faceFrame(P.slice(0, n)); return triangulate(P.slice(0, n).map(p => to2(fr, p)), P.slice(n).map(p => to2(fr, p))); })();
    if (n === 4 && !f.inner.length) { ent.push(pair(0, '3DFACE') + pair(8, layer) + ids.map((id, k) => xyz(k, V(id))).join('')); counts.faces++; continue; }
    const border = (a: number, b: number) => a < n && b < n && (Math.abs(a - b) === 1 || Math.abs(a - b) === n - 1);
    for (const [a, b, c] of tris) {
      // невидимые рёбра: 1 — первое (a→b), 2 — второе (b→c), 4 — третье (c→c, нулевое), 8 — четвёртое (c→a)
      const flag = (border(a, b) ? 0 : 1) | (border(b, c) ? 0 : 2) | 4 | (border(c, a) ? 0 : 8);
      ent.push(pair(0, '3DFACE') + pair(8, layer) + xyz(0, V(ids[a]!)) + xyz(1, V(ids[b]!)) + xyz(2, V(ids[c]!)) + xyz(3, V(ids[c]!)) + pair(70, flag)); counts.faces++;
    }
  }
  const measured = new Set<string>(); for (const m of sc.meas) { if (m.kind === 'coord') measured.add(m.node); else { measured.add(m.from); measured.add(m.to); } }
  for (const id of measured) { if (!sc.nodes.has(id)) continue; ent.push(pair(0, 'POINT') + pair(8, 'POINTS') + xyz(0, V(id))); counts.points++; }
  ent.push(pair(0, 'POINT') + pair(8, 'LASER') + xyz(0, toView(frame, [0, 0, 0])));
  const layers: [string, number][] = [['ARCH', 7], ['OBJECTS', 3], ['POINTS', 1], ['LASER', 5]];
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
