/**
 * Линейная алгебра движка: векторы и матрицы 3×3 в системе лазера.
 * Оси: 0 — b (синий луч), 1 — g (зелёный луч), 2 — h (высота). Миллиметры.
 */
export type V3 = [number, number, number];
/** Матрица 3×3 по строкам. */
export type M3 = [number, number, number, number, number, number, number, number, number];

export const B = 0, G = 1, H = 2;
export const UP: V3 = [0, 0, 1];

export const v3 = (x = 0, y = 0, z = 0): V3 => [x, y, z];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const dist = (a: V3, b: V3): number => norm(sub(a, b));
export const unit = (a: V3): V3 => { const n = norm(a); return n > 1e-12 ? scale(a, 1 / n) : [0, 0, 0]; };
export const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const copy = (a: V3): V3 => [a[0], a[1], a[2]];
export const mean = (ps: V3[]): V3 => { const s: V3 = [0, 0, 0]; for (const p of ps) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } return ps.length ? scale(s, 1 / ps.length) : s; };

export const I3 = (): M3 => [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const Z3 = (): M3 => [0, 0, 0, 0, 0, 0, 0, 0, 0];
export const mv = (m: M3, v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const mtv = (m: M3, v: V3): V3 => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
export const mm = (a: M3, b: M3): M3 => {
  const r = Z3();
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  return r;
};
export const tr = (a: M3): M3 => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
export const det = (a: M3): number => a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]);
/** Внешнее произведение a·bᵀ, накопленное в m с весом w. */
export const addOuter = (m: M3, a: V3, b: V3, w: number): void => {
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[3 * i + j] += w * a[i] * b[j];
};
/** Матрица из столбцов. */
export const cols = (a: V3, b: V3, c: V3): M3 => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
/** Поворот вокруг вертикали на угол t. */
export const rotZ = (t: number): M3 => { const c = Math.cos(t), s = Math.sin(t); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
/** Поворот по оси-углу (вектор поворота). */
export const rotVec = (w: V3): M3 => {
  const t = norm(w);
  if (t < 1e-15) return I3();
  const [x, y, z] = scale(w, 1 / t), c = Math.cos(t), s = Math.sin(t), C = 1 - c;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
};
/** Угол поворота матрицы (рад). */
export const rotAngle = (r: M3): number => Math.acos(Math.max(-1, Math.min(1, (r[0] + r[4] + r[8] - 1) / 2)));

/** Собственные числа и векторы симметричной 3×3 (метод Якоби). Векторы — столбцы V. */
export function eigSym(a: M3): { w: V3; V: M3 } {
  const A = [...a] as M3; const V = I3();
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = Math.abs(A[1]) + Math.abs(A[2]) + Math.abs(A[5]);
    if (off < 1e-14 * (Math.abs(A[0]) + Math.abs(A[4]) + Math.abs(A[8]) + 1e-300)) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      const apq = A[3 * p + q];
      if (Math.abs(apq) < 1e-300) continue;
      const app = A[3 * p + p], aqq = A[3 * q + q];
      const th = (aqq - app) / (2 * apq);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { // A ← Jᵀ A J
        const akp = A[3 * k + p], akq = A[3 * k + q];
        A[3 * k + p] = c * akp - s * akq; A[3 * k + q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = A[3 * p + k], aqk = A[3 * q + k];
        A[3 * p + k] = c * apk - s * aqk; A[3 * q + k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = V[3 * k + p], vkq = V[3 * k + q];
        V[3 * k + p] = c * vkp - s * vkq; V[3 * k + q] = s * vkp + c * vkq;
      }
    }
  }
  return { w: [A[0], A[4], A[8]], V };
}

/**
 * Ближайший поворот к матрице M (полярное разложение), det = +1.
 * Используется в локальном шаге поля: M = Σ w · e'·eᵀ.
 */
export function nearestRotation(M: M3): M3 {
  // M = U Σ Vᵀ; R = U·diag(1,1,±1)·Vᵀ. Через собственные векторы MᵀM.
  const MtM = mm(tr(M), M);
  const { w, V } = eigSym(MtM);
  const order = [0, 1, 2].sort((i, j) => w[j]! - w[i]!);
  const v = order.map(i => [V[i], V[3 + i], V[6 + i]] as V3);
  const sig = order.map(i => Math.sqrt(Math.max(w[i]!, 0)));
  const u: V3[] = [];
  for (let k = 0; k < 2; k++) u.push(sig[k]! > 1e-12 * (sig[0]! || 1) ? unit(mv(M, v[k]!)) : [0, 0, 0]);
  // вырожденные случаи: достраиваем ортонормальный базис
  if (norm(u[0]!) < 0.5) return I3();
  if (norm(u[1]!) < 0.5) { const t = Math.abs(u[0]![0]) < 0.9 ? [1, 0, 0] as V3 : [0, 1, 0] as V3; u[1] = unit(cross(u[0]!, t)); v[1] = unit(cross(v[0]!, Math.abs(v[0]![0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])); }
  u[1] = unit(sub(u[1]!, scale(u[0]!, dot(u[0]!, u[1]!))));
  u.push(cross(u[0]!, u[1]!));
  v[2] = cross(v[0]!, v[1]!);
  // R = Σ u_k v_kᵀ  (третья пара согласована так, что det R = +1)
  const R = Z3();
  for (let k = 0; k < 3; k++) addOuter(R, u[k]!, v[k]!, 1);
  return R;
}
