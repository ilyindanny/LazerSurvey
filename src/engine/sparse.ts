/**
 * Разреженная симметричная положительно определённая система A·x = b: упорядочивание обратным Катхиллом — Макки
 * (RCM), разложение Холецкого в профильной (skyline) форме. Матрица поля разрежена и «ленточна» вдоль стен — профиль узкий.
 */
/** Обратный Катхилл — Макки: перестановка, сужающая профиль. */
export function rcm(n: number, adj: number[][]): number[] {
  const seen = new Uint8Array(n); const order: number[] = [];
  const deg = adj.map(a => a.length);
  const byDeg = [...Array(n).keys()].sort((a, b) => deg[a]! - deg[b]!);
  for (const s of byDeg) {
    if (seen[s]) continue;
    // старт — периферийная вершина компоненты (две волны BFS)
    let start = s;
    for (let pass = 0; pass < 2; pass++) {
      const lvl = new Int32Array(n).fill(-1); lvl[start] = 0; const q = [start]; let last = start;
      for (let h = 0; h < q.length; h++) { const u = q[h]!; last = u; for (const v of adj[u]!) if (lvl[v] === -1 && !seen[v]) { lvl[v] = lvl[u]! + 1; q.push(v); } }
      start = last;
    }
    seen[start] = 1; const q = [start];
    for (let h = 0; h < q.length; h++) {
      const u = q[h]!; order.push(u);
      const nb = adj[u]!.filter(v => !seen[v]).sort((a, b) => deg[a]! - deg[b]!);
      for (const v of nb) { seen[v] = 1; q.push(v); }
    }
  }
  return order.reverse();
}

/**
 * Профиль постоянный, значения меняются (для шагов Гаусса — Ньютона): порядок и профиль считаются один раз,
 * матрица собирается прямо в профиль по номерам ячеек (slot) и раскладывается на месте.
 */
export class Skyline {
  readonly n: number;
  private first: Int32Array; private start: Int32Array; private perm: number[]; private inv: Int32Array;
  constructor(n: number, pairs: Iterable<[number, number]>) {
    this.n = n;
    const adj: Set<number>[] = Array.from({ length: n }, () => new Set());
    const list: [number, number][] = [];
    for (const [i, j] of pairs) { list.push([i, j]); if (i !== j) { adj[i]!.add(j); adj[j]!.add(i); } }
    this.perm = rcm(n, adj.map(s => [...s]));
    this.inv = new Int32Array(n); this.perm.forEach((o, k) => { this.inv[o] = k; });
    this.first = new Int32Array(n); for (let k = 0; k < n; k++) this.first[k] = k;
    for (const [i, j] of list) { const a = this.inv[i]!, b = this.inv[j]!; const r = Math.max(a, b), c = Math.min(a, b); if (c < this.first[r]!) this.first[r] = c; }
    this.start = new Int32Array(n + 1);
    for (let r = 0; r < n; r++) this.start[r + 1] = this.start[r]! + (r - this.first[r]! + 1);
  }
  get size(): number { return this.start[this.n]!; }
  /** Номер ячейки (i, j) — симметрично; ячейка должна быть в профиле (пары конструктора). */
  slot(i: number, j: number): number {
    const a = this.inv[i]!, b = this.inv[j]!; const r = Math.max(a, b), c = Math.min(a, b);
    return this.start[r]! + c - this.first[r]!;
  }
  /** Разложение Холецкого на месте; false — не положительно определена. */
  factor(val: Float64Array): boolean {
    const { first, start, n } = this;
    for (let r = 0; r < n; r++) {
      const fr = first[r]!, sr = start[r]!;
      for (let c = fr; c <= r; c++) {
        const fc = first[c]!, sc = start[c]!;
        let s = val[sr + c - fr]!;
        for (let k = Math.max(fr, fc); k < c; k++) s -= val[sr + k - fr]! * val[sc + k - fc]!;
        if (c === r) { if (!(s > 0)) return false; val[sr + r - fr] = Math.sqrt(s); } else val[sr + c - fr] = s / val[sc + c - fc]!;
      }
    }
    return true;
  }
  /** Решение по разложенному профилю. */
  solve(val: Float64Array, b: Float64Array): Float64Array {
    const { first, start, perm, n } = this; const y = new Float64Array(n);
    for (let k = 0; k < n; k++) y[k] = b[perm[k]!]!;
    for (let r = 0; r < n; r++) { let s = y[r]!; const fr = first[r]!, sr = start[r]!; for (let k = fr; k < r; k++) s -= val[sr + k - fr]! * y[k]!; y[r] = s / val[sr + r - fr]!; }
    for (let r = n - 1; r >= 0; r--) { const fr = first[r]!, sr = start[r]!; y[r] = y[r]! / val[sr + r - fr]!; const xr = y[r]!; for (let k = fr; k < r; k++) y[k] = y[k]! - val[sr + k - fr]! * xr; }
    const x = new Float64Array(n); for (let k = 0; k < n; k++) x[perm[k]!] = y[k]!;
    return x;
  }
}
