// Верхняя оценка: один шаг Гаусса — Ньютона = плотное разложение Холецкого n×n. Реально матрица разреженная — будет быстрее.
function chol(n) {
  const A = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { const v = Math.random() * 1e-3; A[i * n + j] = v; A[j * n + i] = v; }
  for (let i = 0; i < n; i++) A[i * n + i] += n;
  const t = performance.now();
  for (let j = 0; j < n; j++) {
    let s = A[j * n + j]; for (let k = 0; k < j; k++) s -= A[j * n + k] ** 2; const d = Math.sqrt(s); A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) { let v = A[i * n + j]; for (let k = 0; k < j; k++) v -= A[i * n + k] * A[j * n + k]; A[i * n + j] = v / d; }
  }
  return performance.now() - t;
}
// ленточная матрица (узлы стен связаны с соседями): ширина ленты ~ 12
function band(n, w) {
  const t = performance.now(); const A = Array.from({ length: n }, () => new Float64Array(w + 1).fill(1e-3)); for (let i = 0; i < n; i++) A[i][0] = n;
  for (let j = 0; j < n; j++) { for (let k = 1; k <= w && j - k >= 0; k++) A[j][0] -= A[j - k][k] ** 2; A[j][0] = Math.sqrt(Math.abs(A[j][0])); for (let k = 1; k <= w && j + k < n; k++) A[j][k] /= A[j][0]; }
  return performance.now() - t;
}
for (const n of [200, 600, 1000, 2000]) console.log(`переменных ${n}: плотно ${chol(n).toFixed(1)} мс, разреженно (лента 12) ${band(n, 12).toFixed(2)} мс`);
