/**
 * Разреженная симметричная положительно определённая система A·x = b.
 * Сборка по тройкам, упорядочивание обратным Катхиллом — Макки (RCM), разложение Холецкого
 * в профильной (skyline) форме. Матрица поля разрежена и «ленточна» вдоль стен — профиль узкий.
 */
export class SymBuilder {
  private m = new Map<number, number>();
  n: number;
  constructor(n: number) { this.n = n; }
  /** Прибавить v к A[i][j] и A[j][i] (диагональ — один раз). */
  add(i: number, j: number, v: number): void {
    if (i < j) [i, j] = [j, i];
    const k = i * this.n + j;
    this.m.set(k, (this.m.get(k) ?? 0) + v);
  }
  /** Ячейки нижнего треугольника: [i, j, v], i ≥ j. */
  entries(): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (const [k, v] of this.m) out.push([Math.floor(k / this.n), k % this.n, v]);
    return out;
  }
}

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

/** Разложение Холецкого L·Lᵀ в профильной форме. */
export class SkylineCholesky {
  private first: Int32Array;   // первый ненулевой столбец строки (в новом порядке)
  private start: Int32Array;   // смещение строки в val
  private val: Float64Array;
  private perm: number[];      // новый → старый
  private inv: Int32Array;     // старый → новый

  constructor(n: number, lower: [number, number, number][]) {
    const adj: number[][] = Array.from({ length: n }, () => []);
    for (const [i, j] of lower) if (i !== j) { adj[i]!.push(j); adj[j]!.push(i); }
    this.perm = rcm(n, adj);
    this.inv = new Int32Array(n); this.perm.forEach((o, k) => { this.inv[o] = k; });
    this.first = new Int32Array(n);
    for (let k = 0; k < n; k++) this.first[k] = k;
    for (const [i, j] of lower) {
      const a = this.inv[i]!, b = this.inv[j]!; const r = Math.max(a, b), c = Math.min(a, b);
      if (c < this.first[r]!) this.first[r] = c;
    }
    this.start = new Int32Array(n + 1);
    for (let r = 0; r < n; r++) this.start[r + 1] = this.start[r]! + (r - this.first[r]! + 1);
    this.val = new Float64Array(this.start[n]!);
    for (const [i, j, v] of lower) {
      const a = this.inv[i]!, b = this.inv[j]!; const r = Math.max(a, b), c = Math.min(a, b);
      this.val[this.start[r]! + c - this.first[r]!]! += v;
    }
    this.factor(n);
  }

  private factor(n: number): void {
    const { first, start, val } = this;
    for (let r = 0; r < n; r++) {
      const fr = first[r]!, sr = start[r]!;
      for (let c = fr; c <= r; c++) {
        const fc = first[c]!, sc = start[c]!;
        let s = val[sr + c - fr]!;
        const k0 = Math.max(fr, fc);
        for (let k = k0; k < c; k++) s -= val[sr + k - fr]! * val[sc + k - fc]!;
        if (c === r) {
          if (s <= 0) throw new Error(`матрица поля не положительно определена (строка ${r}, ${s})`);
          val[sr + r - fr] = Math.sqrt(s);
        } else val[sr + c - fr] = s / val[sc + c - fc]!;
      }
    }
  }

  solve(b: Float64Array): Float64Array {
    const n = this.perm.length; const y = new Float64Array(n);
    for (let k = 0; k < n; k++) y[k] = b[this.perm[k]!]!;
    for (let r = 0; r < n; r++) { // L y = b
      let s = y[r]!; const fr = this.first[r]!, sr = this.start[r]!;
      for (let k = fr; k < r; k++) s -= this.val[sr + k - fr]! * y[k]!;
      y[r] = s / this.val[sr + r - fr]!;
    }
    for (let r = n - 1; r >= 0; r--) { // Lᵀ x = y
      const fr = this.first[r]!, sr = this.start[r]!;
      y[r] = y[r]! / this.val[sr + r - fr]!;
      const xr = y[r]!;
      for (let k = fr; k < r; k++) y[k] = y[k]! - this.val[sr + k - fr]! * xr;
    }
    const x = new Float64Array(n);
    for (let k = 0; k < n; k++) x[this.perm[k]!] = y[k]!;
    return x;
  }

  /** Размер профиля — для замеров. */
  get size(): number { return this.val.length; }
}
