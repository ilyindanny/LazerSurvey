import type { V2, V3 } from './types.ts';

export interface TwistedQuad {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  d00: number;
  d10: number;
  d11: number;
  d01: number;
}

export function twistedSurfaceDepth(q: TwistedQuad, x: number, z: number): number {
  const u = (x - q.x0) / (q.x1 - q.x0 || 1);
  const v = (z - q.z0) / (q.z1 - q.z0 || 1);
  return q.d00 * (1 - u) * (1 - v) + q.d10 * u * (1 - v) + q.d11 * u * v + q.d01 * (1 - u) * v;
}

/**
 * 4-step rigid-touch + depth-stretch fitting onto a twisted plane (e.g. under stairs).
 * Executed on recompute (not live during drag).
 */
export function stickCubeToTwistedSurface(
  cubePts: V3[],
  baseIndices: number[],
  quad: TwistedQuad
): { pts: V3[]; theta: number; contacts: number[] } {
  let pts = cubePts.map(p => [...p] as V3);
  const gap = (p: V3) => twistedSurfaceDepth(quad, p[0], p[2]) - p[1];

  // 1) Translate along surface normal (Y) until first corner touches
  const t = Math.min(...baseIndices.map(i => gap(pts[i])));
  pts = pts.map(p => [p[0], p[1] + t, p[2]] as V3);

  // 2) Rotate around vertical (Z) at first contact until second corner touches
  const first = baseIndices.reduce((b, i) => (gap(pts[i]) < gap(pts[b]) ? i : b), baseIndices[0]);
  const xc = pts[first][0];
  const yc = pts[first][1];
  const turn = (th: number) =>
    pts.map(p => [
      xc + (p[0] - xc) * Math.cos(th) - (p[1] - yc) * Math.sin(th),
      yc + (p[0] - xc) * Math.sin(th) + (p[1] - yc) * Math.cos(th),
      p[2],
    ] as V3);

  const worstGap = (th: number) => {
    const r = turn(th);
    return Math.min(...baseIndices.filter(i => i !== first).map(i => (Math.hypot(r[i][0] - xc, r[i][1] - yc) < 1e-6 ? Infinity : gap(r[i]))));
  };

  let bestTh = 0;
  let bestAbs = Infinity;
  for (const sgn of [1, -1]) {
    let prev = 0;
    for (let th = 0.001; th <= 0.8; th += 0.001) {
      if (worstGap(sgn * th) <= 0) {
        let lo = prev, hi = th;
        for (let k = 0; k < 50; k++) {
          const mid = (lo + hi) / 2;
          if (worstGap(sgn * mid) > 0) lo = mid;
          else hi = mid;
        }
        if (hi < bestAbs) {
          bestAbs = hi;
          bestTh = sgn * hi;
        }
        break;
      }
      prev = th;
    }
  }

  const rigid = turn(bestTh);
  const contacts = baseIndices.filter(i => Math.abs(gap(rigid[i])) < 1e-5);
  const out = rigid.map(p => [...p] as V3);

  // 3) Stretch remaining base corners along parallel depth edges to touch the twisted surface
  for (const i of baseIndices) {
    if (!contacts.includes(i)) out[i][1] += gap(rigid[i]);
  }
  return { pts: out, theta: bestTh, contacts };
}

/**
 * Splits a 2D arc into equal flat chords for 3D rendering and DXF export.
 */
export function tessellateArc(p0: V2, p1: V2, bulgeHeight: number, approxStepMm = 150): V2[] {
  if (Math.abs(bulgeHeight) < 1e-3) return [p0, p1];
  const chord = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  if (chord < 1e-3) return [p0, p1];
  const radius = (chord * chord / 4 + bulgeHeight * bulgeHeight) / (2 * Math.abs(bulgeHeight));
  const halfAngle = Math.asin(Math.min(1, chord / (2 * radius)));
  const arcLen = 2 * radius * halfAngle;
  let segs = Math.max(2, Math.round(arcLen / approxStepMm));
  if (segs % 2 !== 0) segs += 1; // Even count so center has a clean joint

  const mx = (p0[0] + p1[0]) / 2;
  const my = (p0[1] + p1[1]) / 2;
  const nx = -(p1[1] - p0[1]) / chord;
  const ny = (p1[0] - p0[0]) / chord;
  const sgn = bulgeHeight >= 0 ? 1 : -1;
  const distToCenter = radius - Math.abs(bulgeHeight);
  const cx = mx - sgn * distToCenter * nx;
  const cy = my - sgn * distToCenter * ny;

  const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
  const a1 = Math.atan2(p1[1] - cy, p1[0] - cx);
  let da = a1 - a0;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da <= -Math.PI) da += 2 * Math.PI;

  const pts: V2[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = a0 + (da * i) / segs;
    pts.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)]);
  }
  return pts;
}
