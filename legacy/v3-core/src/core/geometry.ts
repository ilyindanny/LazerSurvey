import type { Frame, V2, V3 } from './types.ts';

export function normAngle(a: number): number {
  let t = a;
  while (t > Math.PI) t -= 2 * Math.PI;
  while (t <= -Math.PI) t += 2 * Math.PI;
  return t;
}

/**
 * Triangulates a point C from two known points A and B using two distance vectors L1, L2.
 * Side is unambiguously selected from the sketch position of C relative to line AB.
 */
export function triangulateTwoVectors(A: V2, L1: number, B: V2, L2: number, sketchC: V2): V2 | null {
  const dx = B[0] - A[0];
  const dy = B[1] - A[1];
  const d = Math.hypot(dx, dy);
  if (d < 1e-6 || d > L1 + L2 + 1e-9 || d < Math.abs(L1 - L2) - 1e-9) return null;
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const ex = dx / d;
  const ey = dy / d;
  const nx = -ey;
  const ny = ex;
  const px = A[0] + a * ex;
  const py = A[1] + a * ey;
  const side = (sketchC[0] - A[0]) * nx + (sketchC[1] - A[1]) * ny;
  return side >= 0 ? [px + h * nx, py + h * ny] : [px - h * nx, py - h * ny];
}

export interface AnchorResolved {
  ax: 0 | 1 | 2;
  reading: number;
  own: number;
  globalX: number | null;
  globalY: number | null;
  steps: number;
}

/**
 * Binds a secondary laser to the global frame.
 * Chooses the rotation angle root closest to the sketched laser angle (NOT closest to 0).
 */
export function bindLaserFrame(used: AnchorResolved[], sketchAngle: number, exact: boolean): Frame {
  let theta = exact ? 0 : normAngle(sketchAngle);
  let determined = false;

  if (!exact) {
    pair: for (const axisIdx of [1, 0] as const) {
      const us = used.filter(u => u.ax === axisIdx && u.globalX !== null && u.globalY !== null);
      for (let q = 1; q < us.length; q++) {
        for (let p = 0; p < q; p++) {
          const A = us[p];
          const B = us[q];
          const dX = B.globalX! - A.globalX!;
          const dY = B.globalY! - A.globalY!;
          const R = Math.hypot(dX, dY);
          const d = B.reading - A.reading;
          if (R <= 1 || Math.abs(d) > R) continue;
          const beta = Math.atan2(dY, dX);
          const ratio = Math.max(-1, Math.min(1, d / R));
          const cands =
            axisIdx === 1
              ? [beta - Math.asin(ratio), beta - Math.PI + Math.asin(ratio)]
              : [beta - Math.acos(ratio), beta + Math.acos(ratio)];
          theta = cands
            .map(normAngle)
            .reduce((best, cand) =>
              Math.abs(normAngle(cand - sketchAngle)) < Math.abs(normAngle(best - sketchAngle)) ? cand : best
            );
          determined = true;
          break pair;
        }
      }
    }
  }

  const c = Math.cos(theta);
  const sn = Math.sin(theta);
  const K: [number | null, number | null, number | null] = [null, null, null];
  for (const ax of [0, 1, 2] as const) {
    const u = used.find(x => x.ax === ax);
    if (!u) continue;
    if (ax === 2) {
      K[2] = u.reading - u.own;
    } else if (!determined && !exact) {
      K[ax] = u.reading - u.own;
    } else if (u.globalX !== null && u.globalY !== null) {
      K[ax] = u.reading - (ax === 0 ? c * u.globalX + sn * u.globalY : -sn * u.globalX + c * u.globalY);
    }
  }

  const worstStep = exact ? 0 : used.reduce((m, x) => Math.max(m, x.steps), 0);
  return { theta, K, determined, worstStep };
}

/**
 * Transforms a complete (u, v) point in laser-local coordinates into Global (X, Y).
 * Works cleanly even when only one axis (e.g. wall depth u) was measured and the other (v) came from the cloud!
 */
export function laserLocalToGlobalXY(u: number, v: number, frame: Frame): V2 {
  const kx = frame.K[0] ?? 0;
  const ky = frame.K[1] ?? 0;
  const xr = u - kx;
  const yr = v - ky;
  const c = Math.cos(frame.theta);
  const s = Math.sin(frame.theta);
  return [c * xr - s * yr, s * xr + c * yr];
}

/**
 * Fits a rigid vertical wall plane in 2D plan using weighted orthogonal regression (total least squares).
 */
export function fitVerticalWallLine(pts: { x: number; y: number; weight: number }[]): { p0: V2; dir: V2 } | null {
  if (pts.length < 2) return null;
  let wSum = 0, mx = 0, my = 0;
  for (const p of pts) {
    wSum += p.weight;
    mx += p.weight * p.x;
    my += p.weight * p.y;
  }
  if (wSum <= 0) return null;
  mx /= wSum;
  my /= wSum;
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += p.weight * dx * dx;
    sxy += p.weight * dx * dy;
    syy += p.weight * dy * dy;
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { p0: [mx, my], dir: [Math.cos(angle), Math.sin(angle)] };
}

/**
 * Geometric accuracy multiplier when shooting from a point with missing transverse coordinate.
 * Perpendicular (0 deg) => 1.0; small angle (5 deg) => ~0.99; 20 deg => drops sharply; 45+ deg => near 0.
 */
export function shotAngleConfidence(angleRad: number, hasTransverseMeasured: boolean): number {
  if (hasTransverseMeasured) return 1.0;
  const deg = Math.abs((normAngle(angleRad) * 180) / Math.PI);
  if (deg <= 5) return 1.0;
  if (deg >= 45) return 0.05;
  // Smooth quadratic decay from 5 deg to 45 deg
  const t = (deg - 5) / 40;
  return Math.max(0.05, 1.0 - t * t * 0.95);
}
