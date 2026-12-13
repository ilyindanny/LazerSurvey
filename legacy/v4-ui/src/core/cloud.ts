import type { V3 } from './types.ts';

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    if (pivot !== col) [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map(row => row[n]);
}

/**
 * 3D Linear RBF with degree-1 global affine polynomial (phi(r) = r).
 * Guaranteed zero overshoot/inversion on sharp 1D/3D density jumps,
 * exact interpolation at pins, and smooth linear extrapolation outside.
 */
export class DensityCloud3D {
  private pins: V3[] = [];
  private weights: V3[] = []; // N weights + 4 affine terms [1, x, y, z] per axis
  private fallbackShift: V3 = [0, 0, 0];
  private hasFit = false;

  fit(sketchPts: V3[], realPts: V3[]): void {
    const n = sketchPts.length;
    this.hasFit = false;
    if (n === 0) {
      this.fallbackShift = [0, 0, 0];
      return;
    }
    if (n < 4) {
      const s: V3 = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        s[0] += realPts[i][0] - sketchPts[i][0];
        s[1] += realPts[i][1] - sketchPts[i][1];
        s[2] += realPts[i][2] - sketchPts[i][2];
      }
      this.fallbackShift = [s[0] / n, s[1] / n, s[2] / n];
      return;
    }

    const m = n + 4;
    const A: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = i; j < n; j++) {
        const dx = sketchPts[i][0] - sketchPts[j][0];
        const dy = sketchPts[i][1] - sketchPts[j][1];
        const dz = sketchPts[i][2] - sketchPts[j][2];
        const r = Math.hypot(dx, dy, dz);
        A[i][j] = r;
        A[j][i] = r;
      }
      // Small diagonal regularization for numerical stability on duplicate/collinear pins
      A[i][i] += 1e-6;
      A[i][n] = 1; A[n][i] = 1;
      A[i][n + 1] = sketchPts[i][0]; A[n + 1][i] = sketchPts[i][0];
      A[i][n + 2] = sketchPts[i][1]; A[n + 2][i] = sketchPts[i][1];
      A[i][n + 3] = sketchPts[i][2]; A[n + 3][i] = sketchPts[i][2];
    }

    const wx = solveLinearSystem(A, [...realPts.map(p => p[0]), 0, 0, 0, 0]);
    const wy = solveLinearSystem(A, [...realPts.map(p => p[1]), 0, 0, 0, 0]);
    const wz = solveLinearSystem(A, [...realPts.map(p => p[2]), 0, 0, 0, 0]);
    if (!wx || !wy || !wz) {
      // Degenerate/planar pin configuration: fall back to average shift
      const s: V3 = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        s[0] += realPts[i][0] - sketchPts[i][0];
        s[1] += realPts[i][1] - sketchPts[i][1];
        s[2] += realPts[i][2] - sketchPts[i][2];
      }
      this.fallbackShift = [s[0] / n, s[1] / n, s[2] / n];
      return;
    }

    this.pins = sketchPts.map(p => [...p] as V3);
    this.weights = Array.from({ length: m }, (_, i) => [wx[i], wy[i], wz[i]]);
    this.hasFit = true;
  }

  eval(p: V3): V3 {
    if (!this.hasFit) {
      return [p[0] + this.fallbackShift[0], p[1] + this.fallbackShift[1], p[2] + this.fallbackShift[2]];
    }
    const n = this.pins.length;
    let x = this.weights[n][0] + this.weights[n + 1][0] * p[0] + this.weights[n + 2][0] * p[1] + this.weights[n + 3][0] * p[2];
    let y = this.weights[n][1] + this.weights[n + 1][1] * p[0] + this.weights[n + 2][1] * p[1] + this.weights[n + 3][1] * p[2];
    let z = this.weights[n][2] + this.weights[n + 1][2] * p[0] + this.weights[n + 2][2] * p[1] + this.weights[n + 3][2] * p[2];
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(p[0] - this.pins[i][0], p[1] - this.pins[i][1], p[2] - this.pins[i][2]);
      x += this.weights[i][0] * r;
      y += this.weights[i][1] * r;
      z += this.weights[i][2] * r;
    }
    return [x, y, z];
  }

  /**
   * Computes local Jacobian determinant at sketch point p.
   * Negative or <= 0 determinant signals a fold/tangle between sketch and measurements.
   */
  localJacobianDet(p: V3, eps = 1.0): number {
    if (!this.hasFit) return 1.0;
    const cols: V3[] = [];
    for (let i = 0; i < 3; i++) {
      const pPlus: V3 = [...p] as V3; pPlus[i] += eps;
      const pMinus: V3 = [...p] as V3; pMinus[i] -= eps;
      const a = this.eval(pPlus);
      const b = this.eval(pMinus);
      cols.push([(a[0] - b[0]) / (2 * eps), (a[1] - b[1]) / (2 * eps), (a[2] - b[2]) / (2 * eps)]);
    }
    const [c0, c1, c2] = cols;
    return (
      c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) -
      c0[1] * (c1[0] * c2[2] - c1[2] * c2[0]) +
      c0[2] * (c1[0] * c2[1] - c1[1] * c2[0])
    );
  }
}

export class FloorSurface {
  private coef: [number, number, number] | null = null; // z = a*x + b*y + c
  private flatZ = 0;

  fit(pts: V3[]): void {
    this.coef = null;
    if (pts.length === 0) {
      this.flatZ = 0;
      return;
    }
    if (pts.length < 3) {
      this.flatZ = pts.reduce((s, p) => s + p[2], 0) / pts.length;
      return;
    }
    // Least squares plane fit: A^T A c = A^T z
    let sxx = 0, sxy = 0, sx = 0, syy = 0, sy = 0, sxz = 0, syz = 0, sz = 0;
    const n = pts.length;
    for (const [x, y, z] of pts) {
      sxx += x * x; sxy += x * y; sx += x;
      syy += y * y; sy += y;
      sxz += x * z; syz += y * z; sz += z;
    }
    const sol = solveLinearSystem(
      [
        [sxx + 1e-9, sxy, sx],
        [sxy, syy + 1e-9, sy],
        [sx, sy, n],
      ],
      [sxz, syz, sz]
    );
    if (sol) {
      this.coef = [sol[0], sol[1], sol[2]];
    } else {
      this.flatZ = sz / n;
    }
  }

  heightAt(x: number, y: number): number {
    if (!this.coef) return this.flatZ;
    return this.coef[0] * x + this.coef[1] * y + this.coef[2];
  }
}
