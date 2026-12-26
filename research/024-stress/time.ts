// Время пересчёта на плотном объекте (research/024-stress): все числа разом и по одному (каждый пересчёт — от прошлой
// картинки, как в приложении). Запуск: node --experimental-strip-types --no-warnings research/024-stress/time.ts [seed] [scale]
import { solve } from '../../src/engine/solve.ts';
import { dense } from './make.ts';

const seed = Number(process.argv[2] ?? 7);
const full = dense(seed);
let t0 = performance.now(); const r = solve(full); const once = performance.now() - t0;
console.log(`узлов ${full.nodes.size}, граней ${full.faces.size}, чисел ${full.meas.filter(m => m.kind === 'coord').length}, векторов ${full.meas.filter(m => m.kind === 'vector').length}`);
console.log(`все числа разом: ${once.toFixed(0)} мс; проблем: ${r.report.problems.length}${r.report.problems.length ? ' — ' + r.report.problems.slice(0, 3).join('; ') : ''}`);
// по одному: числа в случайном порядке, каждый пересчёт — от прошлого результата
const all = [...full.meas]; let t = seed + 1; const R = () => { t = (t * 1103515245 + 12345) >>> 0; return t / 4294967296; };
for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [all[i], all[j]] = [all[j]!, all[i]!]; }
let sc = full.clone(); sc.meas = [];
const times: number[] = [];
for (const m of all) {
  sc.meas.push(m); t0 = performance.now(); const s = solve(sc); times.push(performance.now() - t0); sc = s.scene;
}
times.sort((a, b) => a - b);
console.log(`по одному (${times.length} чисел): среднее ${(times.reduce((a, b) => a + b, 0) / times.length).toFixed(0)} мс, медиана ${times[times.length >> 1]!.toFixed(0)} мс, худшее ${times[times.length - 1]!.toFixed(0)} мс`);
// пересчёт ещё раз — ничего не меняет
const again = solve(sc).scene; let mv = 0; for (const [id, n] of sc.nodes) mv = Math.max(mv, ...[0, 1, 2].map(a => Math.abs(again.p(id)[a]! - n.p[a]!)));
console.log(`пересчёт ещё раз: сдвиг ${mv.toFixed(4)} мм`);
