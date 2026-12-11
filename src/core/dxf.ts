// Выгрузка в DXF R12 (ASCII). Система координат — лазера: X = g, Y = −b (чтобы план выглядел как на экране), Z = h, мм.
// Z — высота от пола для отсчёта (замер «горизонт → пол», ближайший к перекрестию лазера). Слоёв по классам точности нет (решение 018). Подписи — латиницей: ASCII R12 не знает юникода.
import { Doc } from './doc.ts';
import { toLaser } from './plan.ts';
import { AXES } from './types.ts';

export interface DxfResult {
  text: string;
  pointsOut: string[];
  skipped: { point: string; why: string }[];
}

const num = (v: number): string => (Math.round(v * 1000) / 1000).toFixed(3);

function pair(code: number, value: string | number): string {
  return `${code}\n${value}\n`;
}

export function exportDxf(doc: Doc): DxfResult {
  const solved = doc.model.solve();
  const ent: string[] = [];
  const pointsOut: string[] = [];
  const skipped: { point: string; why: string }[] = [];
  const textH = 40;

  const line = (layer: string, a: [number, number, number], b: [number, number, number]) =>
    ent.push(pair(0, 'LINE') + pair(8, layer) + pair(10, num(a[0])) + pair(20, num(a[1])) + pair(30, num(a[2])) +
      pair(11, num(b[0])) + pair(21, num(b[1])) + pair(31, num(b[2])));
  const point = (layer: string, p: [number, number, number]) =>
    ent.push(pair(0, 'POINT') + pair(8, layer) + pair(10, num(p[0])) + pair(20, num(p[1])) + pair(30, num(p[2])));
  const text = (layer: string, p: [number, number, number], s: string) =>
    ent.push(pair(0, 'TEXT') + pair(8, layer) + pair(10, num(p[0] + textH / 2)) + pair(20, num(p[1] + textH / 2)) + pair(30, num(p[2])) +
      pair(40, num(textH)) + pair(1, s));

  // стены: линия пола по поверхности пола (по замерам) и верх на заготовленной высоте; Z — от пола для отсчёта
  if (doc.laser) {
    const info = doc.model.heightsInfo();
    for (const w of doc.walls) {
      for (let i = 0; i + 1 < w.pts.length; i++) {
        const a = toLaser(doc.laser, w.pts[i]!), b = toLaser(doc.laser, w.pts[i + 1]!);
        line('WALLS', [a.g, -a.b, info.floorH(a.b, a.g)], [b.g, -b.b, info.floorH(b.b, b.g)]);
        line('WALLS', [a.g, -a.b, doc.wallHeight], [b.g, -b.b, doc.wallHeight]);
      }
    }
    point('LASER', [0, 0, 0]);
    text('LABELS', [0, 0, 0], 'LASER');
  }

  // точки с числами или запросами; пустые и без запросов не выгружаем (решение 014)
  for (const m of doc.markers) {
    for (const pid of m.pointIds) {
      const p = doc.model.points.get(pid)!;
      const hasRequest = AXES.some(a => p.axes[a].request);
      const hasNumber = AXES.some(a => doc.model.authored(pid, a) !== null);
      if (!hasNumber) {
        skipped.push({ point: pid, why: hasRequest ? 'запрос не заполнен' : 'нет запросов и чисел' });
        continue;
      }
      const r = solved.get(pid)!;
      const xyz: [number, number, number] = [r.g.value, -r.b.value, r.h.value];
      point('POINTS', xyz);
      text('LABELS', xyz, pid);
      pointsOut.push(pid);
    }
  }

  const layers: [string, number][] = [['WALLS', 7], ['POINTS', 1], ['LABELS', 8], ['LASER', 5]];
  const header = pair(0, 'SECTION') + pair(2, 'HEADER') + pair(9, '$ACADVER') + pair(1, 'AC1009') + pair(0, 'ENDSEC');
  const tables = pair(0, 'SECTION') + pair(2, 'TABLES') +
    pair(0, 'TABLE') + pair(2, 'LTYPE') + pair(70, 1) +
    pair(0, 'LTYPE') + pair(2, 'CONTINUOUS') + pair(70, 0) + pair(3, 'Solid line') + pair(72, 65) + pair(73, 0) + pair(40, '0.0') +
    pair(0, 'ENDTAB') +
    pair(0, 'TABLE') + pair(2, 'LAYER') + pair(70, layers.length) +
    layers.map(([n, c]) => pair(0, 'LAYER') + pair(2, n) + pair(70, 0) + pair(62, c) + pair(6, 'CONTINUOUS')).join('') +
    pair(0, 'ENDTAB') + pair(0, 'ENDSEC');
  const entities = pair(0, 'SECTION') + pair(2, 'ENTITIES') + ent.join('') + pair(0, 'ENDSEC');
  return { text: header + tables + entities + pair(0, 'EOF'), pointsOut, skipped };
}
