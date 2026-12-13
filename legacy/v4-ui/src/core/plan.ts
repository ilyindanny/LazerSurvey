// Геометрия вида сверху: стены, лазер, прилипания. Чистые функции, мир в мм.

export interface P2 { x: number; y: number }
export interface Wall { id: string; pts: P2[] }
/** Лазер: положение и поворот (радианы). Ось g идёт по (cos θ, sin θ), ось b — по (−sin θ, cos θ). */
export interface Laser { x: number; y: number; theta: number }

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export function toLaser(l: Laser, p: P2): { g: number; b: number } {
  const dx = p.x - l.x, dy = p.y - l.y;
  const c = Math.cos(l.theta), s = Math.sin(l.theta);
  return { g: dx * c + dy * s, b: -dx * s + dy * c };
}

export function fromLaser(l: Laser, g: number, b: number): P2 {
  const c = Math.cos(l.theta), s = Math.sin(l.theta);
  return { x: l.x + g * c - b * s, y: l.y + g * s + b * c };
}

/** Прилипание нового звена стены к ортогонали (оси мира) с порогом в градусах. */
export function snapOrtho(prev: P2, p: P2, thresholdDeg: number): P2 {
  const dx = p.x - prev.x, dy = p.y - prev.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { ...p };
  const ang = Math.atan2(dy, dx) * DEG;
  const nearest = Math.round(ang / 90) * 90;
  if (Math.abs(ang - nearest) <= thresholdDeg) {
    const a = nearest * RAD;
    return { x: prev.x + Math.cos(a) * len, y: prev.y + Math.sin(a) * len };
  }
  return { ...p };
}

export interface Hit { wall: Wall; seg: number; point: P2; dist: number }

/** Ближайшая точка на стенах в пределах maxDist (мм). */
export function nearestOnWalls(walls: Wall[], p: P2, maxDist: number): Hit | null {
  let best: Hit | null = null;
  for (const wall of walls) {
    for (let i = 0; i + 1 < wall.pts.length; i++) {
      const a = wall.pts[i]!, b = wall.pts[i + 1]!;
      const abx = b.x - a.x, aby = b.y - a.y;
      const l2 = abx * abx + aby * aby;
      let t = l2 === 0 ? 0 : ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
      t = Math.max(0, Math.min(1, t));
      const q = { x: a.x + abx * t, y: a.y + aby * t };
      const dist = Math.hypot(p.x - q.x, p.y - q.y);
      if (dist <= maxDist && (!best || dist < best.dist)) best = { wall, seg: i, point: q, dist };
    }
  }
  return best;
}

/** Ближайшая вершина стен (для прилипания лазера и стен к углу). */
export function nearestVertex(walls: Wall[], p: P2, maxDist: number): P2 | null {
  let best: P2 | null = null;
  let bd = maxDist;
  for (const w of walls) for (const v of w.pts) {
    const d = Math.hypot(v.x - p.x, v.y - p.y);
    if (d <= bd) { bd = d; best = { ...v }; }
  }
  return best;
}

/** Направления звеньев стен по модулю 90°, градусы в (−45, 45]. */
export function wallDirections(walls: Wall[]): number[] {
  const out: number[] = [];
  for (const w of walls) for (let i = 0; i + 1 < w.pts.length; i++) {
    const a = w.pts[i]!, b = w.pts[i + 1]!;
    if (a.x === b.x && a.y === b.y) continue;
    out.push(normalize90(Math.atan2(b.y - a.y, b.x - a.x) * DEG));
  }
  return out;
}

function normalize90(deg: number): number {
  let d = deg % 90;
  if (d <= -45) d += 90;
  if (d > 45) d -= 90;
  return d;
}

/** Поворот лазера прилипает к направлениям стен (и к их перпендикулярам). Угол в радианах. */
export function snapAngle(theta: number, walls: Wall[], thresholdDeg: number): number {
  const deg = theta * DEG;
  const cands = [0, ...wallDirections(walls)];
  let best = deg;
  let bd = thresholdDeg;
  for (const c of cands) {
    const k = Math.round((deg - c) / 90);
    const target = c + k * 90;
    const d = Math.abs(deg - target);
    if (d <= bd) { bd = d; best = target; }
  }
  return best * RAD;
}

/** Начальный поворот лазера у стены: по направлению ближайшего звена. */
export function defaultTheta(walls: Wall[], p: P2): number {
  const hit = nearestOnWalls(walls, p, Infinity);
  if (!hit) return 0;
  const a = hit.wall.pts[hit.seg]!, b = hit.wall.pts[hit.seg + 1]!;
  return normalize90(Math.atan2(b.y - a.y, b.x - a.x) * DEG) * RAD;
}

/** Какую ось задаёт вектор: по направлению прострела в системе лазера, порог в градусах от оси g (решение 003). */
export function vectorAxis(l: Laser, from: P2, to: P2, thresholdDeg: number): { axis: 'b' | 'g'; sign: 1 | -1 } {
  const a = toLaser(l, from), b = toLaser(l, to);
  const dg = b.g - a.g, db = b.b - a.b;
  const ang = Math.atan2(Math.abs(db), Math.abs(dg)) * DEG; // 0° — вдоль g, 90° — вдоль b
  if (ang < thresholdDeg) return { axis: 'g', sign: dg < 0 ? -1 : 1 };
  return { axis: 'b', sign: db < 0 ? -1 : 1 };
}
