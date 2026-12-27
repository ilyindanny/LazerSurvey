// Плотный объект для проверки скорости и поведения поля (research/024-stress): квартира вокруг лазера — стены с
// уступами, нишей, колоннами у стен, слегка развёрнутая стена и стена под 45°, две отдельные колонны от пола до
// потолка, балки по потолку между колоннами и стенами, вертикали по 4 точки на стенах и колоннах; числа — углы плана
// по b и g с отклонениями от рисунка, точки вертикалей поперёк своей стены, цепочки векторов по 5–6 вдоль стен.
// Запуск: node --experimental-strip-types --no-warnings research/024-stress/make.ts → dense.json рядом (файл объекта).
import { writeFileSync } from 'node:fs';
import { holdOnFaces, newScene, zoneToText } from '../../src/app/doc.ts';
import type { Scene } from '../../src/engine/scene.ts';
import type { V3 } from '../../src/engine/vec.ts';

export function dense(seed = 7, diag: [number, number] = [-2000, 4000]): Scene {   // diag — нижний конец стены под 45°
  const sc = newScene(), Z0 = -1100, Z1 = 1900;                                  // пол и потолок от горизонта лазера
  let t = seed >>> 0; const R = () => { t = (t + 0x6d2b79f5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const plan: [number, number][] = [
    [3000, -2500], [3000, 0], [2600, 0], [2600, 400], [3000, 400], [3000, 1500], [3300, 1500], [3300, 2500], [3000, 2500],
    [3020, 4500], [1000, 4510], [1000, 4100], [600, 4100], [600, 4510], [-1500, 4520], diag, [-3500, 4000],
    [-3500, 1000], [-3200, 1000], [-3200, -500], [-3500, -500], [-3500, -2500], [-1000, -2500], [-1000, -2100],
    [-600, -2100], [-600, -2500],
  ];
  const lo = plan.map(([b, g]) => sc.node([b, g, Z0])), hi = plan.map(([b, g]) => sc.node([b, g, Z1]));
  const walls = plan.map((_, k) => { const j = (k + 1) % plan.length; return sc.face([lo[k]!, lo[j]!, hi[j]!, hi[k]!]); });
  sc.face(lo); sc.face([...hi].reverse());                                       // пол и потолок
  // отдельные колонны от пола до потолка: 400 × 400
  const column = (b: number, g: number) => {
    const c: [number, number][] = [[b, g], [b + 400, g], [b + 400, g + 400], [b, g + 400]];
    const l = c.map(([x, y]) => sc.node([x, y, Z0])), h = c.map(([x, y]) => sc.node([x, y, Z1]));
    return c.map((_, k) => { const j = (k + 1) % 4; return sc.face([l[k]!, l[j]!, h[j]!, h[k]!]); });
  };
  const col1 = column(800, 800), col2 = column(-1700, 800);
  // балка под потолком: низ на 400 ниже потолка, бока; концы — на стене или колонне, верх — на потолке
  const beam = (b0: number, b1: number, g0: number, g1: number) => {
    const P = (b: number, g: number, z: number) => sc.node([b, g, z]);
    const a = [P(b0, g0, Z1 - 400), P(b1, g0, Z1 - 400), P(b1, g1, Z1 - 400), P(b0, g1, Z1 - 400)], u = [P(b0, g0, Z1), P(b1, g0, Z1), P(b1, g1, Z1), P(b0, g1, Z1)];
    sc.face(a); sc.face([a[0]!, a[1]!, u[1]!, u[0]!]); sc.face([a[3]!, a[2]!, u[2]!, u[3]!]);
  };
  beam(1200, 3000, 850, 1150); beam(-1300, 800, 850, 1150); beam(-3500, -1700, 1050, 1200);
  // вертикали: на каждой длинной стене и на каждой стороне колонн — по 4 точки на высотах
  const H = [-1000, -100, 800, 1700], verts: { face: string; ids: string[] }[] = [];
  const vertical = (f: string, b: number, g: number) => verts.push({ face: f, ids: H.map(z => sc.node([b, g, z])) });
  plan.forEach(([b, g], k) => {
    const [b2, g2] = plan[(k + 1) % plan.length]!, L = Math.hypot(b2 - b, g2 - g); if (L < 600) return;
    const n = Math.max(1, Math.round(L / 800)); for (let i = 1; i <= n; i++) { const s = i / (n + 1); vertical(walls[k]!, b + s * (b2 - b), g + s * (g2 - g)); }
  });
  for (const [cb, cg, fs] of [[800, 800, col1], [-1700, 800, col2]] as const) {
    const c: [number, number][] = [[cb, cg], [cb + 400, cg], [cb + 400, cg + 400], [cb, cg + 400]];
    c.forEach(([b, g], k) => { const [b2, g2] = c[(k + 1) % 4]!; vertical(fs[k]!, (b + b2) / 2, (g + g2) / 2); });
  }
  holdOnFaces(sc);                                                               // точки на гранях — их точки
  // числа: углы плана по b и g — с отклонениями до ±15 мм от рисунка; пол — по высоте в трёх углах
  const dev = (x: number) => Math.round((x + (R() * 2 - 1) * 15) * 10) / 10;
  plan.forEach((_, k) => { if (R() < 0.8) sc.coord(lo[k]!, 0, dev(sc.p(lo[k]!)[0])); if (R() < 0.8) sc.coord(lo[k]!, 1, dev(sc.p(lo[k]!)[1])); });
  for (const k of [0, 9, 21]) sc.coord(lo[k]!, 2, Z0 + Math.round((R() * 2 - 1) * 50) / 10);
  // точки вертикалей: половина — поперёк своей стены (стена гнётся), с отклонением до ±5 мм
  for (const v of verts) {
    const f = sc.faces.get(v.face)!, p = f.loop.map(id => sc.p(id)), n = [p[1]![1] - p[0]![1], p[0]![0] - p[1]![0]], ax = Math.abs(n[0]!) >= Math.abs(n[1]!) ? 0 : 1;
    for (const id of v.ids) if (R() < 0.5) sc.coord(id, ax, Math.round((sc.p(id)[ax]! + (R() * 2 - 1) * 5) * 10) / 10);
  }
  // цепочки векторов вдоль стен: от угла к низам вертикалей по очереди (5–6 звеньев), длина — по рисунку ± 5 мм
  const lows = verts.map(v => v.ids[0]!);
  for (let c = 0; c < 4; c++) {
    let from = lo[[0, 9, 16, 21][c]!]!;
    const near = (id: string) => lows.filter(x => x !== id).sort((x, y) => Math.hypot(...sub2(sc.p(x), sc.p(id))) - Math.hypot(...sub2(sc.p(y), sc.p(id))));
    const used = new Set<string>();
    for (let k = 0; k < 5 + (c % 2); k++) {
      const to = near(from).find(x => !used.has(x)); if (!to) break; used.add(to);
      const d = sub2(sc.p(to), sc.p(from)), ax = Math.abs(d[0]) >= Math.abs(d[1]) ? 0 : 1;
      sc.vector(from, to, ax, Math.round((Math.abs(d[ax]!) + (R() * 2 - 1) * 5) * 10) / 10, { setter: true }); from = to;
    }
  }
  return sc;
}
const sub2 = (p: V3, q: V3): [number, number] => [p[0] - q[0], p[1] - q[1]];

if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1] ?? '').href) {
  const sc = dense(), now = Date.now();
  const file = { format: 'laser-survey-object', version: 1, exportedAt: now, object: { name: 'Плотный объект (проверка 024)', created: now, zones: [{ name: 'Зона 1', doc: zoneToText({ sc, walls: [] }) }] } };
  writeFileSync(new URL('./dense.json', import.meta.url), JSON.stringify(file));
  console.log('узлов', sc.nodes.size, 'граней', sc.faces.size, 'линий', sc.lines.size, 'чисел', sc.meas.filter(m => m.kind === 'coord').length, 'векторов', sc.meas.filter(m => m.kind === 'vector').length);
}
