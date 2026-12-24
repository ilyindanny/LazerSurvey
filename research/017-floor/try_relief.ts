// Прогон вариантов (research/017-floor): пол и потолок — рельефы; что их задаёт и что к ним прилегает. Не движок — только
// высоты: рельеф через свои точки, линейно между ними, за крайними — по горизонту; стены стоят на рельефах.
// Запуск: node --experimental-strip-types research/017-floor/try_relief.ts
import { triangulate } from '../../src/engine/surface.ts';

type P = { x: number; y: number; h: number };
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Рельеф: через точки точно; между ними — по треугольникам; за крайними — высота ближайшего края; нет точек — base. */
export function relief(pts: P[], base: number): (x: number, y: number) => number {
  if (!pts.length) return () => base;
  if (pts.length === 1) return () => pts[0]!.h;
  const hull = convexHull(pts);
  if (hull.length < 3) {                                     // на одной прямой: по прямой, за концами — как у конца
    const a = hull[0]!, b = hull[hull.length - 1]!, dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const along = pts.map(p => ({ t: ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2, h: p.h })).sort((u, v) => u.t - v.t);
    return (x, y) => { const t = Math.max(along[0]!.t, Math.min(along.at(-1)!.t, ((x - a.x) * dx + (y - a.y) * dy) / L2)); return lin1(along, t); };
  }
  const inner = pts.filter(p => !hull.includes(p)), all = [...hull, ...inner];
  const tris = triangulate(hull.map(p => [p.x, p.y]), inner.map(p => [p.x, p.y]));
  return (x, y) => {
    for (const [i, j, k] of tris) { const w = bary(all[i]!, all[j]!, all[k]!, x, y); if (w) return w[0] * all[i]!.h + w[1] * all[j]!.h + w[2] * all[k]!.h; }
    let best = { d: Infinity, h: 0 };                         // снаружи: ближайшая точка края промеренного
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i]!, b = hull[(i + 1) % hull.length]!, dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
      const d = Math.hypot(a.x + t * dx - x, a.y + t * dy - y); if (d < best.d) best = { d, h: a.h + t * (b.h - a.h) };
    }
    return best.h;
  };
}
const lin1 = (s: { t: number; h: number }[], t: number) => { for (let i = 1; i < s.length; i++) if (t <= s[i]!.t) { const a = s[i - 1]!, b = s[i]!; return b.t - a.t < 1e-9 ? b.h : a.h + ((t - a.t) / (b.t - a.t)) * (b.h - a.h); } return s.at(-1)!.h; };
function bary(a: P, b: P, c: P, x: number, y: number): [number, number, number] | null {
  const d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y); if (Math.abs(d) < 1e-12) return null;
  const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / d, v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / d, w = 1 - u - v;
  return u >= -1e-9 && v >= -1e-9 && w >= -1e-9 ? [u, v, w] : null;
}
function convexHull(ps: P[]): P[] {
  const s = [...ps].sort((a, b) => a.x - b.x || a.y - b.y), cr = (o: P, a: P, b: P) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: P[] = [], hi: P[] = [];
  for (const p of s) { while (lo.length >= 2 && cr(lo.at(-2)!, lo.at(-1)!, p) <= 1e-9) lo.pop(); lo.push(p); }
  for (const p of [...s].reverse()) { while (hi.length >= 2 && cr(hi.at(-2)!, hi.at(-1)!, p) <= 1e-9) hi.pop(); hi.push(p); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

// --- сцена: комната 4000 × 3000 (x — вдоль, y — вглубь), пол эскиза 0, стены до 2700; внутри — стекло и раковина ---
type Face = { name: string; kind: 'стена' | 'грань'; pts: { x: number; y: number; z: number; h?: number }[] };
function scene(glassByWallTool = false): Face[] {
  const wall = (name: string, x0: number, y0: number, x1: number, y1: number): Face =>
    ({ name, kind: 'стена', pts: [{ x: x0, y: y0, z: 0 }, { x: x1, y: y1, z: 0 }, { x: x1, y: y1, z: 2700 }, { x: x0, y: y0, z: 2700 }] });
  return [
    wall('фронт', 0, 3000, 4000, 3000), wall('правая', 4000, 3000, 4000, 0), wall('ближняя', 4000, 0, 0, 0), wall('левая', 0, 0, 0, 3000),
    { name: 'стекло душевой', kind: glassByWallTool ? 'стена' : 'грань', pts: [{ x: 1500, y: 1500, z: 0 }, { x: 2500, y: 1500, z: 0 }, { x: 2500, y: 1500, z: 1000 }, { x: 1500, y: 1500, z: 1000 }] },
    { name: 'раковина (низ открыт)', kind: 'грань', pts: [{ x: 3000, y: 3000, z: 800 }, { x: 3000, y: 2500, z: 800 }, { x: 3600, y: 2500, z: 800 }, { x: 3600, y: 3000, z: 800 }] },
  ];
}

/**
 * Правило «стена — от пола до потолка»: пол задают точки на пустом полу и замеренный низ стен; потолок — точки потолка
 * и замеренный верх стен. Низ каждой стены стоит на полу, верх — на потолке (если потолок замерен). Всё остальное
 * (грани, кубики) пол и потолок не трогает и от них не зависит.
 */
function run(title: string, faces: Face[], floorPts: P[], ceilPts: P[]) {
  const isTop = (f: Face, z: number) => z > Math.min(...f.pts.map(p => p.z));
  const fl = [...floorPts], cl = [...ceilPts];
  for (const f of faces) if (f.kind === 'стена') for (const p of f.pts) if (p.h !== undefined) (isTop(f, p.z) ? cl : fl).push({ x: p.x, y: p.y, h: p.h });
  const F = relief(fl, 0), C = cl.length ? relief(cl, 2700) : null;
  console.log(`\n${title}`);
  for (const f of faces) {
    const out = f.pts.map(p => {
      if (p.h !== undefined) return `${p.h}*`;
      if (f.kind !== 'стена') return `${p.z}`;
      return isTop(f, p.z) ? `${C ? r1(C(p.x, p.y)) : p.z}` : `${r1(F(p.x, p.y))}`;
    });
    console.log(`  ${f.name.padEnd(22)} ${f.kind.padEnd(6)} высоты углов: ${out.join(' ')}`);
  }
}

// 1. Три точки пола в углу с наклоном 10 мм на метр вдоль x; потолок — дальномером с двух точек пола
{
  const floor: P[] = [{ x: 500, y: 500, h: 0 }, { x: 1500, y: 500, h: 10 }, { x: 500, y: 1500, h: 0 }];
  const ceil: P[] = [{ x: 1000, y: 1000, h: relief(floor, 0)(1000, 1000) + 2705 }, { x: 3000, y: 2000, h: relief(floor, 0)(3000, 2000) + 2715 }];
  run('1. пол — три точки в углу (наклон 10 мм/м), потолок — дальномером с пола (2705 и 2715)', scene(), floor, ceil);
  console.log('  ждём: низ у x=0 — 0, у x=4000 — 10 (за крайней точкой ровно); верх — от 2710 до 2725; стекло и раковина как нарисованы');
}
// 2. Замерили верх стекла (1010) и низ раковины (790): пол и потолок не трогаются
{
  const faces = scene(); faces[4]!.pts[2]!.h = 1010; faces[5]!.pts[0]!.h = 790;
  run('2. замерили верх стекла 1010 и низ раковины 790 — это их числа, пол и потолок те же', faces, [{ x: 500, y: 500, h: 0 }], [{ x: 1000, y: 1000, h: 2705 }]);
}
// 3. Замерили низ стены у угла и верх стены — это пол и потолок
{
  const faces = scene(); faces[1]!.pts[0]!.h = -6; faces[1]!.pts[2]!.h = 2712;
  run('3. замерили низ правой стены у фронта (−6) и её верх (2712) — это пол и потолок', faces, [{ x: 500, y: 500, h: 0 }], [{ x: 1000, y: 1000, h: 2705 }]);
}
// 4. Стекло нарисовали инструментом «Стена» — по правилу оно до потолка
{
  run('4. стекло нарисовано «Стеной» — по правилу стена от пола до потолка: верх уходит на потолок', scene(true), [{ x: 500, y: 500, h: 0 }], [{ x: 1000, y: 1000, h: 2705 }]);
}
