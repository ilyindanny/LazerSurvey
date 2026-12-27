// Стенд растяжки по осям (research/021-axes): случаи автора словами и мерами, у каждого мера и порог.
// Печать: node --experimental-strip-types --no-warnings research/021-axes/cases.ts; тест — tests/axes_stand.test.ts.
import { flatness, SAME_MM, Scene, type Axis } from '../../src/engine/scene.ts';
import type { V3 } from '../../src/engine/vec.ts';
import { solveAxes } from '../../src/engine/axes.ts';
import { solve as solveAll } from '../../src/engine/solve.ts';
import { room as fuzzRoom } from './rooms.ts';
import { readFileSync } from 'node:fs';
import { zoneFromText } from '../../src/app/doc.ts';

export type Row = { name: string; measure: string; limit: number; got: number };
let rows: Row[] = [];
const row = (name: string, measure: string, limit: number, got: number) => rows.push({ name, measure, limit, got });
const solve = (s: Scene) => solveAxes(s).p;
/** Наибольший сдвиг по оси a среди узлов ids (все — если не задано). */
const moved = (s: Scene, P: Map<string, V3>, a: Axis, ids?: string[]) => Math.max(0, ...(ids ?? [...s.nodes.keys()]).map(id => Math.abs(P.get(id)![a] - s.p(id)[a])));
const dev = (s: Scene, P: Map<string, V3>, a: Axis, ids: string[], want: number) => Math.max(0, ...ids.map(id => Math.abs(P.get(id)![a] - s.p(id)[a] - want)));

/** П-ниша перед лазером: левая стена по g=−1500, фронт по b=1500, правая по g=+1500; пол на −1000, верх на 1700. */
function niche(s: Scene, h0 = -1000, h1 = 1700) {
  const P: [number, number][] = [[300, -1500], [1500, -1500], [1500, 1500], [300, 1500]];
  const lo = P.map(([b, g]) => s.node([b, g, h0])), hi = P.map(([b, g]) => s.node([b, g, h1]));
  const W = [0, 1, 2].map(k => s.face([lo[k]!, lo[k + 1]!, hi[k + 1]!, hi[k]!]));
  return { lo, hi, left: W[0]!, front: W[1]!, right: W[2]! };
}

export function axesRows(): Row[] {
  rows = [];
// 1. одно число по глубине у угла фронта: ниша едет целиком (на экране — «лазер отъехал»), форма та же
{
  const s = new Scene(); const n = niche(s); s.coord(n.lo[2]!, 0, 1600);
  const P = solve(s);
  row('1. одно число — ниша целиком', 'отклонение всех узлов от +100 по b, мм', 1e-6, dev(s, P, 0, [...s.nodes.keys()], 100));
  row('1. … ширины и высоты не тронуты', 'наибольший сдвиг по g и h, мм', 0, Math.max(moved(s, P, 1), moved(s, P, 2)));
}
// 2. сузил нишу: правый нижний угол фронта по g на 100 меньше. Правая стена со всем на ней и всё за ней —
//    на −100; левая стоит; точки на фронте между лучом и углом — пропорционально от луча; колонна отдельно стоит
{
  const s = new Scene(); const n = niche(s);
  const pR = s.pointOnFaceAt(n.right, [900, 1500, 300]), pF1 = s.pointOnFaceAt(n.front, [1500, 500, 300]), pF2 = s.pointOnFaceAt(n.front, [1500, -500, 300]);
  const far = s.node([900, 2500, -1000]); s.line(n.lo[3]!, far);                            // «квартира за стеной»
  const col = [s.node([900, 2600, -1000]), s.node([900, 2600, 1700])]; s.line(col[0]!, col[1]!); // колонна, ничем не связана
  s.coord(n.lo[2]!, 1, 1400);
  const P = solve(s);
  row('2. сузил нишу: правая стена и что на ней', 'отклонение от −100 по g, мм', 1e-6, dev(s, P, 1, [n.lo[2]!, n.hi[2]!, n.lo[3]!, n.hi[3]!, pR], -100));
  row('2. … и всё, что за ней связано', 'отклонение от −100 по g, мм', 1e-6, dev(s, P, 1, [far], -100));
  row('2. … левая стена и точка левее луча стоят', 'наибольший сдвиг, мм', 0, moved(s, P, 1, [n.lo[0]!, n.hi[0]!, n.lo[1]!, n.hi[1]!, pF2]));
  row('2. … точка на фронте — пропорционально от луча', 'отклонение от 500·1400/1500, мм', 1e-6, Math.abs(P.get(pF1)![1] - 500 * 1400 / 1500));
  row('2. … отдельная колонна стоит', 'наибольший сдвиг, мм', 0, moved(s, P, 1, col));
  row('2. … глубины и высоты не тронуты', 'наибольший сдвиг по b и h, мм', 0, Math.max(moved(s, P, 0), moved(s, P, 2)));
}
// 3. развернуть правую стену — два числа по g у её углов: стена поворачивается (сдвигом), нарисованное на ней едет с ней
{
  const s = new Scene(); const n = niche(s); const p = s.pointOnFaceAt(n.right, [900, 1500, 300]);
  s.coord(n.lo[2]!, 1, 1500); s.coord(n.lo[3]!, 1, 1600);                                   // у фронта как было, сзади +100
  const P = solve(s);
  row('3. правая стена развёрнута двумя числами: точка на ней', 'отклонение от +50 по g (середина), мм', 0.01, dev(s, P, 1, [p], 50));
  row('3. … вертикали стоят: верх над низом', 'разница верха и низа по g, мм', 1e-6, Math.max(Math.abs(P.get(n.hi[2]!)![1] - P.get(n.lo[2]!)![1]), Math.abs(P.get(n.hi[3]!)![1] - P.get(n.lo[3]!)![1])));
}
// 4. случай автора: контур ниши на правой стене, ему глубина 1800, потом стене (верх сзади) — 1900.
//    Контур остаётся на стене, высоты и глубины (b) не тронуты
{
  const s = new Scene(); const n = niche(s);
  const q = [[1100, 200], [700, 200], [700, 800], [1100, 800]].map(([b, h]) => s.pointOnFaceAt(n.right, [b!, 1500, h!]));
  for (let i = 0; i < 4; i++) s.line(q[i]!, q[(i + 1) % 4]!);
  s.coord(q[2]!, 1, 1800); let P = solve(s);
  row('4. контур на стене: глубина 1800', 'отклонение стены и контура от +300 по g, мм', 1e-6, dev(s, P, 1, [n.lo[2]!, n.hi[2]!, n.lo[3]!, n.hi[3]!, ...q], 300));
  s.coord(n.hi[3]!, 1, 1900); P = solve(s);
  row('4. … и верху стены 1900: высоты и глубины не тронуты', 'наибольший сдвиг по b и h, мм', 0, Math.max(moved(s, P, 0), moved(s, P, 2)));
  row('4. … контур — по своему числу', 'отклонение от 1800, мм', 1e-6, Math.abs(P.get(q[2]!)![1] - 1800));
}
// 5. четверти: комната вокруг лазера; угол во второй четверти (b>0, g>0) по b +100 — по другую сторону синего луча
//    ничего не двигается
{
  const s = new Scene(); const P0: [number, number][] = [[-1500, -1500], [1500, -1500], [1500, 1500], [-1500, 1500]];
  const lo = P0.map(([b, g]) => s.node([b, g, -1000])), hi = P0.map(([b, g]) => s.node([b, g, 1700]));
  for (let k = 0; k < 4; k++) s.face([lo[k]!, lo[(k + 1) % 4]!, hi[(k + 1) % 4]!, hi[k]!]);
  s.coord(lo[2]!, 0, 1600);
  const P = solve(s), back = [...s.nodes.keys()].filter(id => s.p(id)[0] < 0);
  row('5. угол во второй четверти: за синим лучом', 'наибольший сдвиг, мм', 0, Math.max(...[0, 1, 2].map(a => moved(s, P, a as Axis, back))));
}
// 6. потолок: угол потолка выше на 100 — потолок целиком, пол стоит, стены тянутся
{
  const s = new Scene(); const n = niche(s); const C = s.face([n.hi[0]!, n.hi[1]!, n.hi[2]!, n.hi[3]!]); void C;
  s.coord(n.hi[2]!, 2, 1800);
  const P = solve(s);
  row('6. угол потолка +100: потолок целиком', 'отклонение верха от +100 по h, мм', 1e-6, dev(s, P, 2, n.hi, 100));
  row('6. … пол стоит', 'наибольший сдвиг низа, мм', 0, moved(s, P, 2, n.lo));
}
// 7. вертикаль: замер на уровне пояса — вся вертикаль; потом и сверху — низ остаётся под поясом (низ ведёт)
{
  const s = new Scene(); const b0 = s.node([1500, 1500, -1000]), t0 = s.node([1500, 1500, 1700]); s.line(b0, t0);
  const w = s.splitEdge(b0, t0, 0.5);
  s.coord(w, 1, 1400); let P = solve(s);
  row('7. пояс −100: вся вертикаль', 'отклонение низа и верха от −100 по g, мм', 1e-6, dev(s, P, 1, [b0, t0], -100));
  s.coord(t0, 1, 1450); P = solve(s);
  row('7. … и верх −50: низ под поясом', 'отклонение низа от −100, мм', 1e-6, dev(s, P, 1, [b0], -100));
}
// 8. кубик на правой стене: стена едет — кубик с ней; глубина кубика — меняется сам; вдоль стены — едет по ней
{
  const mk = () => {
    const s = new Scene(); const n = niche(s);
    const q = (b: number, h: number, gg = 1500) => s.node([b, gg, h]);
    const back = [q(1100, 0), q(700, 0), q(700, 400), q(1100, 400)], front = back.map(id => q(s.p(id)[0], s.p(id)[2], 1100));
    for (let i = 0; i < 4; i++) s.face([back[i]!, back[(i + 1) % 4]!, front[(i + 1) % 4]!, front[i]!]);
    s.face(front); s.faces.get(n.right)!.inner.push(...back);
    return { s, n, back, front, cube: [...back, ...front] };
  };
  { const { s, n, cube } = mk(); s.coord(n.lo[3]!, 1, 1600); const P = solve(s);
    row('8. стену отодвинули: кубик едет с ней', 'отклонение кубика от +100 по g, мм', 1e-6, dev(s, P, 1, cube, 100)); }
  { const { s, n, front, back } = mk(); s.coord(front[0]!, 1, 1000); const P = solve(s);
    row('8. глубина кубика: лицо по числу, зад на стене', 'отклонение лица от −100, зада от 0, мм', 1e-6, Math.max(dev(s, P, 1, front, -100), dev(s, P, 1, back, 0)));
    row('8. … стена не тронута', 'наибольший сдвиг стены, мм', 0, moved(s, P, 1, [...n.lo, ...n.hi])); }
  { const { s, n, cube } = mk(); s.coord(cube[4]!, 0, 1050); const P = solve(s);
    row('8. кубик вдоль стены своим числом: едет по ней', 'отклонение кубика от −50 по b, мм', 1e-6, dev(s, P, 0, cube, -50));
    row('8. … стена не тронута', 'наибольший сдвиг стены, мм', 0, moved(s, P, 0, [...n.lo, ...n.hi])); }
}
// 10. правая стена нарисована развёрнутой (≈10°), в ней ниша: по ортогоналям (дно поперёк зелёного луча) или по стене.
//     Стену развернули ещё (числа у её углов: задний где был, у фронта +100): ниша по ортогоналям так и стоит ровно, ниша по стене поворачивается с ней
for (const ortho of [true, false]) {
  const s = new Scene();
  const P: [number, number][] = [[300, -1500], [1500, -1500], [1500, 1700], [300, 1500]];
  const lo = P.map(([b, g]) => s.node([b, g, -1000])), hi = P.map(([b, g]) => s.node([b, g, 1700]));
  const W = [0, 1, 2].map(k => s.face([lo[k]!, lo[k + 1]!, hi[k + 1]!, hi[k]!])); const R = W[2]!;
  const gAt = (b: number) => 1500 + (b - 300) * 200 / 1200;                                // правая стена: g по b
  const open = [[1100, 0], [700, 0], [700, 600], [1100, 600]].map(([b, h]) => s.pointOnFaceAt(R, [b!, gAt(b!), h!]));
  const nrm = [-200 / Math.hypot(1200, 200), 1200 / Math.hypot(1200, 200)];                // нормаль стены в плане
  const back = open.map(id => { const [b, g, h] = s.p(id); return ortho ? s.node([b, gAt(1100) + 200, h]) : s.node([b + 200 * nrm[0]!, g + 200 * nrm[1]!, h]); });
  for (let i = 0; i < 4; i++) s.face([open[i]!, open[(i + 1) % 4]!, back[(i + 1) % 4]!, back[i]!]);
  s.face(back);
  s.coord(lo[3]!, 1, 1500); s.coord(lo[2]!, 1, 1800);                                     // задний угол — где был, у фронта ещё на 100
  const Q = solveAxes(s).p, dg = back.map(id => Q.get(id)![1] - s.p(id)[1]);
  if (ortho) row('10. ниша по ортогоналям в развёрнутой стене: дно ровно', 'разброс сдвига дна по g, мм', 1e-6, Math.max(...dg) - Math.min(...dg));
  else row('10. ниша по стене: поворачивается с ней (отчасти: дно — предмет, идёт за проёмом пружинами)', 'минус разброс сдвига дна по g, мм (≥ 1 — поворачивается)', -1, -(Math.max(...dg) - Math.min(...dg)));
  row(`10. … ${ortho ? 'по ортогоналям' : 'по стене'}: высоты и b не тронуты`, 'наибольший сдвиг по b и h, мм', 0, Math.max(moved(s, Q, 0), moved(s, Q, 2)));
}
// 11. пары автора (2026-12-19, research/021-axes/pairs): стартовый чертёж и по одному числу. Справа стена f355
//     пересекает синий луч: контур — на её части перед лучом (b > 0), ниша-коробка — за лучом (b < 0)
{
  const load = (f: string) => zoneFromText(JSON.parse(readFileSync(new URL(`./pairs/${f}`, import.meta.url), 'utf8')).object.zones[0].doc)!.sc;
  const start = load('start.json'), contour = ['n357', 'n358', 'n360', 'n362'], niche = ['n365', 'n366', 'n368', 'n370', 'n373', 'n375', 'n386', 'n392'];
  const run = (pins: [string, Axis, number][]) => { const s = start.clone(); for (const [n, a, v] of pins) s.coord(n, a, v); return { s, P: solve(s) }; };
  { const { s, P } = run([['n345', 0, 100]]);                                               // отрезок от луча до угла 400 → 100
    row('11. пара 1: отрезок перед лучом сжали вчетверо — контур сжимается с ним', 'отклонение b контура от b/4, мм', 1e-6, Math.max(...contour.map(id => Math.abs(P.get(id)![0] - s.p(id)[0] / 4))));
    row('11. … ниша за лучом не тронута, высоты тоже', 'наибольший сдвиг, мм', 0, Math.max(...[0, 1, 2].map(a => moved(s, P, a as Axis, niche)), moved(s, P, 2))); }
  { const { s, P } = run([['n351', 0, -100]]);                                              // за лучом 400 → 100
    row('11. пара 2: отрезок за лучом сжали вчетверо — проём ниши сжимается с ним', 'отклонение b проёма от b/4, мм', 1e-6, Math.max(...niche.slice(0, 4).map(id => Math.abs(P.get(id)![0] - s.p(id)[0] / 4))));
    // сторона ниши в эскизе косая (n366–n375 — 4,3 мм по b): меряем, насколько расхождение дна и проёма изменилось
    const gap = (q: (id: string) => number) => [Math.abs(q('n373') - q('n365')), Math.abs(q('n375') - q('n366'))];
    const g0 = gap(id => s.p(id)[0]!), g1 = gap(id => P.get(id)![0]!);
    row('11. … ниша цела: дно у своих сторон', 'наиб. изменение расхождения по b дна и проёма у одной стороны, мм', 5, Math.max(...g1.map((v, k) => Math.abs(v - g0[k]!))));
    row('11. … контур перед лучом не тронут', 'наибольший сдвиг, мм', 0, Math.max(...[0, 1, 2].map(a => moved(s, P, a as Axis, contour)))); }
  { const { s, P } = run([['n345', 1, 1800], ['n351', 1, 2000]]);                          // правую стену развернуть: дальний угол +100
    const dg = (id: string) => P.get(id)![1] - s.p(id)[1];
    row('11. пара 3: стену развернули — нарисованное на ней едет с ней', 'отклонение Δg контура от доли по стене, мм', 1e-3, Math.max(...contour.map(id => Math.abs(dg(id) - (400 - s.p(id)[0]) / 800 * 100))));
    row('11. … дно ниши (нарисовано ровно) остаётся ровным', 'разброс Δg дна, мм', 1e-6, Math.max(...['n373', 'n375', 'n386', 'n392'].map(dg)) - Math.min(...['n373', 'n375', 'n386', 'n392'].map(dg)));
    row('11. … b и высоты не тронуты', 'наибольший сдвиг, мм', 0, Math.max(moved(s, P, 0), moved(s, P, 2))); }
}
// 12. случай автора (2026-12-25): стены свободные, точка посередине фронта — на нижней линии или на самой стене —
//     замерена вдоль стены дальше, чем нарисована. Её вертикаль держит стену: что за ней — едет целиком (с боковой
//     стеной, через всю комнату), между ней и лучом — тянется, за лучом стоит
for (const kind of ['одна стена', 'с боковой', 'закрытая комната'] as const) for (const where of ['на линии', 'на стене'] as const) {
  const s = new Scene();
  const A = s.node([1500, -1000, -1000]), B = s.node([1500, 1000, -1000]), D = s.node([1500, 1000, 1700]), C = s.node([1500, -1000, 1700]);
  const F = s.face([A, B, D, C]), right = [B, D];
  if (kind !== 'одна стена') { const B2 = s.node([300, 1000, -1000]), D2 = s.node([300, 1000, 1700]); s.face([B, B2, D2, D]); right.push(B2, D2); }
  if (kind === 'закрытая комната') {
    const A2 = s.node([300, -1000, -1000]), C2 = s.node([300, -1000, 1700]), B2 = s.node([300, 1000, -1000]), D2 = s.node([300, 1000, 1700]);
    s.face([A, C, C2, A2]); s.face([A2, C2, D2, B2]); s.face([A, B, B2, A2]); s.face([C, D, D2, C2]);
  }
  const p = where === 'на линии' ? s.splitEdge(A, B, 0.75) : s.pointOnFaceAt(F, [1500, 500, 350]);
  const q = s.pointOnFaceAt(F, [1500, 250, 1000]);                                          // незамеренная, между лучом и точкой
  s.coord(p, 1, 1000);                                                                      // g 500 → 1000
  const P = solve(s);
  row(`12. ${kind}, точка ${where} вдоль стены: что за ней — целиком`, 'отклонение от +500 по g, мм', 1e-6, dev(s, P, 1, right, 500));
  row(`12. … ${kind}, ${where}: до луча — пропорционально, за лучом стоит`, 'отклонение от 250·2 и от 0, мм', 1e-6, Math.max(Math.abs(P.get(q)![1] - 500), moved(s, P, 1, [A, C])));
}
// 13. случай автора (2026-12-26): на стене нарисован контур ниши, стену числами сильно наклонили (низ 100, верх 500).
//     Точки контура без чисел — точки стены: ложатся на неё, стену не ломают; числа по одному — почти то же
{
  const load = () => zoneFromText(JSON.parse(readFileSync(new URL('./author-2026-12-26-niche-tilt.json', import.meta.url), 'utf8')).object.zones[0].doc)!.sc;
  const prep = (top: number) => { const s = load(); for (const n of s.nodes.values()) n.p[0] = 100; for (const m of s.meas) if (m.kind === 'coord' && m.value === 500) m.value = top; return s; };
  const ids = ['n285', 'n286', 'n288', 'n290'], off = (s: Scene, P: Map<string, V3>, top: number) => Math.max(...ids.map(id => Math.abs(P.get(id)![0] - (100 + (top - 100) * (s.p(id)[2] + 130) / 1000))));
  const seq = (top: number) => { let s = prep(top); const ms = [...s.meas]; s.meas = []; let P = solve(s);
    for (const m of ms) { s.meas.push(m); P = solve(s); const t = s.clone(); for (const [id, p] of P) t.nodes.get(id)!.p.splice(0, 3, ...p); s = t; }
    return Math.max(...ids.map(id => Math.abs(s.p(id)[0] - (100 + (top - 100) * (s.p(id)[2] + 130) / 1000)))); };
  { const s = prep(500); row('13. контур на стене, стену наклонили на 400 мм — контур на стене', 'наибольшее отклонение от стены, мм', 1e-6, off(s, solve(s), 500)); }
  row('13. … числа по одному, наклон 10 мм', 'наибольшее отклонение от стены, мм', 1e-3, seq(110));
  row('13. … числа по одному, наклон 400 мм (крайний)', 'наибольшее отклонение от стены, мм', 2, seq(500));
}
// 14. кубик (линиями) на стене, стену наклонили: задние углы на стене, перед плоский и вертикальный
{
  const s = new Scene(); const W = [[-1000, -1000], [1000, -1000], [1000, 1700], [-1000, 1700]].map(([g, h]) => s.node([1500, g!, h!]));
  const wall = s.face(W), sq = [[0, 0], [600, 0], [600, 600], [0, 600]];
  const back = sq.map(([g, h]) => s.pointOnFaceAt(wall, [1500, g!, h!])), front = sq.map(([g, h]) => s.node([1000, g!, h!]));
  for (let k = 0; k < 4; k++) { s.line(back[k]!, back[(k + 1) % 4]!); s.line(front[k]!, front[(k + 1) % 4]!); s.line(back[k]!, front[k]!); }
  s.face(front); for (let k = 0; k < 4; k++) s.face([back[k]!, back[(k + 1) % 4]!, front[(k + 1) % 4]!, front[k]!]);
  s.coord(W[0]!, 0, 1500); s.coord(W[1]!, 0, 1500); s.coord(W[2]!, 0, 1600); s.coord(W[3]!, 0, 1600);
  const P = solve(s), plane = (h: number) => 1500 + 100 * (h + 1000) / 2700, fb = front.map(id => P.get(id)![0]);
  row('14. кубик на стене, стену наклонили на 100 мм: задние углы на стене', 'наибольшее отклонение от стены, мм', 1e-6, Math.max(...back.map(id => Math.abs(P.get(id)![0] - plane(s.p(id)[2])))));
  row('14. … перед кубика плоский и вертикальный', 'разброс глубины переда, мм', 1e-6, Math.max(...fb) - Math.min(...fb));
  row('14. … высоты и ширины не тронуты', 'наибольший сдвиг по g и h, мм', 0, Math.max(moved(s, P, 1), moved(s, P, 2)));
}
// 15. десятая — разница: стена метр на метр, три угла по 1500, четвёртый 1500,1 — стена неплоская на 0,1 (оранжевая)
{
  const s = new Scene(); const c = [[-500, -500], [500, -500], [500, 500], [-500, 500]].map(([g, h]) => s.node([1500, g!, h!]));
  s.face(c); c.forEach((id, k) => s.coord(id, 0, k === 3 ? 1500.1 : 1500));
  const P = solve(s), dev = flatness(c.map(id => P.get(id)!));
  row('15. угол стены на 0,1 мм — стена неплоская', 'отход угла минус 0,1, мм', 1e-9, Math.abs(dev - 0.1));
  row('15. … и это больше «одного места»', 'одно место минус отход, мм (≤ 0 — видно)', 0, SAME_MM - dev);
}
// 16. поправки туда-сюда (автор 2026-12-26): ниша и точки на почти ровной стене, 10 серий по 40 поправок углов, точки
//     на стене и точки на ребре по глубине в пределах ±10 мм — ниша не скачет и не уходит от «те же числа разом»
{
  const draw = () => { const s = zoneFromText(JSON.parse(readFileSync(new URL('./author-2026-12-26-niche-tilt.json', import.meta.url), 'utf8')).object.zones[0].doc)!.sc;
    for (const n of s.nodes.values()) n.p[0] = 100; s.meas = []; s.pointOnFaceAt('f283', [100, 750, 100], 'pc'); s.splitEdge('n280', 'n279', 0.5, 'pe'); return s; };
  const keys = ['n275', 'n276', 'n280', 'n279', 'pc', 'pe'], ids = ['n285', 'n286', 'n288', 'n290'];
  const rng = (seed: number) => { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; };
  let worst = 0, jump = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const R = rng(seed); let s = draw(); const vals = new Map<string, number>(); let prev = 0;
    for (let k = 0; k < 40; k++) {
      const c = keys[Math.floor(R() * keys.length)]!, v = Math.round((100 + (R() * 2 - 1) * 10) * 10) / 10; vals.set(c, v); s.coord(c, 0, v);
      const P = solve(s), t = s.clone(); for (const [id, p] of P) t.nodes.get(id)!.p.splice(0, 3, ...p); s = t;
      const ref = draw(); for (const [n, x] of vals) ref.coord(n, 0, x); const Q = solve(ref);
      const dv = Math.max(...ids.map(id => Math.abs(s.p(id)[0] - Q.get(id)![0]))); worst = Math.max(worst, dv); jump = Math.max(jump, dv - prev); prev = dv;
    }
  }
  // за краем замеренного стена едет, как нарисована (112), наклон по высоте — только у замеренной вертикали (116, 117), —
  // порядок поправок там виден: отличие до 0,4 поправки
  row('16. поправки туда-сюда ±10 мм: ниша от «те же числа разом» (за краем замеренного — как нарисована)', 'наибольшее отличие, мм', 8, worst);
  row('16. … скачок за одну поправку', 'наибольший, мм', 8, jump);
}
// 17. случай автора (2026-12-27): П-ниша, по фронту балка от левой стены до правой. Правую стену числа развернули
//     (у фронта 910, 901, 900 по высоте, у дальнего угла 1100): края балки на ней — на её поверхности, и дальний верх
{
  const s = zoneFromText(JSON.parse(readFileSync(new URL('./author-2026-12-27-niche-beam.json', import.meta.url), 'utf8')).object.zones[0].doc)!.sc;
  for (const [id, x, z] of [['n1975', 100, -130], ['n2014', 100, 470], ['n1989', 100, 720], ['n1992', 30, 720], ['n2001', 30, 870], ['n1983', -400, 870], ['n2033', -400, 720], ['n2030', -400, 470], ['n1981', -400, -130]] as const) s.nodes.get(id)!.p = [x, 900, z];
  s.meas = []; const sup: [string, number][] = [['n1975', 910], ['n2014', 901], ['n1989', 900], ['n1981', 1100], ['n2030', 1100], ['n2033', 1100]];
  for (const [id, v] of sup) s.coord(id, 1, v);
  const P = solve(s);
  // поверхность стены — через её числа (112): край балки n1992 (b 30, h 720) — на верхнем крае замеренного, между
  // числами 900 (b 100) и 1100 (b −400); выше замеренного (n2001 над ним, n1983 над дальним верхним числом) — едут,
  // как край под ними (нарисованы над ним ровно)
  const exp: [string, number][] = [['n1992', 900 + 200 * 70 / 500], ['n2001', 900 + 200 * 70 / 500], ['n1983', 1100]];
  const off = Math.max(...exp.map(([id, v]) => Math.abs(P.get(id)![1] - v)));
  row('17. правая стена развёрнута: края балки — на её поверхности через числа, верх — с краем под ним', 'отход, мм', 0.01, off);
}
// 18. случай автора (2026-12-27, простой): фронт, правая стена поперёк и балка по фронту до неё. Стену отвернули (дальний
//     угол по g на 1100), потом один раз уточнили его же по b — края балки остаются на плоскости стены
{
  const s0 = zoneFromText(JSON.parse(readFileSync(new URL('./author-2026-12-27-beam.json', import.meta.url), 'utf8')).object.zones[0].doc)!.sc;
  for (const [id, p] of [['n2212', [-400, 900, -130]], ['n2214', [-400, 900, 870]], ['n2232', [20, 900, 870]], ['n2223', [20, 900, 670]]] as const) s0.nodes.get(id)!.p = [...p];
  s0.meas = []; let s = s0; let worst = 0;
  const step = (f: (t: Scene) => void) => { f(s); const P = solve(s), t = s.clone(); for (const [id, p] of P) t.nodes.get(id)!.p.splice(0, 3, ...p); s = t;
    const A = s.p('n2203'), B = s.p('n2212'), wall = (x: number) => A[1] + (x - A[0]) / (B[0] - A[0]) * (B[1] - A[1]);
    worst = Math.max(worst, ...['n2223', 'n2232', 'n2214'].map(id => Math.abs(s.p(id)[1] - wall(s.p(id)[0])))); };
  step(t => { t.coord('n2203', 1, 900); t.coord('n2212', 1, 1100); });
  step(t => t.coord('n2212', 0, -300));
  step(t => t.coord('n2212', 0, -310));
  row('18. стену отвернули, потом уточнили угол по b: края балки на стене', 'отход от плоскости стены, мм', 0.01, worst);
}
// 19. случай автора (2026-12-27): правая стена с вырезом под балку, векторы от левой стены. Число в центре стены держит
//     свою точку, но контур не держит: число на краю стены (середина вертикали или угол) по-прежнему ставит и
//     поворачивает её целиком, центр остаётся на своём числе. Вне стены ничего не едет
for (const [title, first, last] of [['средние точки вертикалей', 'v698', 'v675'], ['углы', 'v697', 'v674']] as const) {
  const s0 = zoneFromText(JSON.parse(readFileSync(new URL('./author-2026-12-27-center.json', import.meta.url), 'utf8')).object.zones[0].doc)!.sc;
  const near = ['n634', 'n672', 'n648'], far = ['n640', 'n688', 'n690', 'n642'], wall = [...near, ...far, 'n651', 'n660', 'n712'];
  for (const id of wall) s0.nodes.get(id)!.p[1] = 1000;
  for (const m of s0.meas) if (m.kind === 'vector') m.length = null;
  let s = s0, out = 0;
  const L = (id: string, v: number) => { const was = new Map([...s.nodes].map(([k, n]) => [k, [...n.p]])); s.setLength(id, v); s = solveAll(s).scene;                                  // как в меню: с порядком ввода (118)
    for (const [k, n] of s.nodes) if (!wall.includes(k)) out = Math.max(out, ...[0, 1, 2].map(a => Math.abs(n.p[a]! - was.get(k)![a]!))); };
  const spread = (ids: string[]) => Math.max(...ids.map(id => s.p(id)[1])) - Math.min(...ids.map(id => s.p(id)[1]));
  L(first, 1200); L('v713', 1100); L(last, 1000);                                           // дальняя 1100, центр 1000, ближняя 900
  row(`19. ${title}: центр держит своё, а стена по краю развернулась целиком`, 'разброс по вертикали, мм', 1e-6, Math.max(spread(near), spread(far)));
  row(`19. … ${title}: вертикали на своих числах, центр на своём`, 'отход, мм', 1e-6, Math.max(Math.abs(s.p('n672')[1] - 900), Math.abs(s.p('n688')[1] - 1100), Math.abs(s.p('n712')[1] - 1000)));
  row(`19. … ${title}: вне стены ничего не сдвинулось`, 'наибольший сдвиг, мм', 0, out);
}
// 20. случай автора (2026-12-27): П-ниша, векторы от левой стены к правой — к дальней вертикали и к ближней, по три
//     точки. Середина дальней — 1000, середина ближней — 1200 (стену отвернули), потом низ ближней — 1000: подъезжает
//     только этот угол. Дальняя вертикаль, у которой число одно, стоит, как стояла (116: число говорит о своей вертикали)
{
  const s0 = zoneFromText(JSON.parse(readFileSync(new URL('./author-2026-12-27-niche-corner.json', import.meta.url), 'utf8')).object.zones[0].doc)!.sc;
  const far = ['n2734', 'n2749', 'n2736'], near = ['n2740', 'n2763', 'n2742'];
  for (const id of [...far, ...near]) s0.nodes.get(id)!.p[1] = 1000;
  for (const m of s0.meas) if (m.kind === 'vector') m.length = null;
  let s = s0, out = 0;
  const L = (id: string, v: number) => { const was = new Map([...s.nodes].map(([k, n]) => [k, [...n.p]])); s.setLength(id, v); s = solveAll(s).scene;                                  // как в меню: с порядком ввода (118)
    return (ids: string[]) => Math.max(...ids.map(k => Math.max(...[0, 1, 2].map(a => Math.abs(s.p(k)[a]! - was.get(k)![a]!))))); };
  L('v2752', 1000); L('v2771', 1200); const moved = L('v2770', 1000);
  out = moved([...s.nodes.keys()].filter(k => k !== 'n2740'));
  row('20. ниша: низ ближней вертикали подтянули — подъехал только он', 'отход угла от числа, мм', 1e-6, Math.abs(s.p('n2740')[1] - 900));
  row('20. … дальняя вертикаль (число одно, в середине) и всё остальное стоят', 'наибольший сдвиг, мм', 1e-6, out);
}
// 21. автор (2026-12-27): одна вертикаль замерена (низ и верх по-разному), другая — нет. Наклоняется только замеренная:
//     до следующей вертикали стены (здесь — нарисованная линия посередине) наклон сходит на нет, дальше стена стоит
//     отвесно, сдвинутая, как первое число (117, 120)
{
  const s = new Scene(), P = (x: number, z: number) => s.node([x, 1000, z]);
  const [lb, lm, lt, rb, rm, rt, mb, mt] = [P(-400, -130), P(-400, 470), P(-400, 870), P(100, -130), P(100, 470), P(100, 870), P(-150, -130), P(-150, 870)] as [string, string, string, string, string, string, string, string];
  for (const [a, b] of [[lb, lm], [lm, lt], [lt, mt], [mt, rt], [rt, rm], [rm, rb], [rb, mb], [mb, lb]] as const) s.line(a, b);
  s.face([lb, mb, rb, rm, rt, mt, lt, lm]); s.coord(lb, 1, 1010); s.coord(lt, 1, 990);
  const Q = solve(s), y = (id: string) => Q.get(id)![1];
  row('21. одна вертикаль с наклоном: она — на своих числах', 'отход, мм', 1e-6, Math.max(Math.abs(y(lb) - 1010), Math.abs(y(lt) - 990)));
  row('21. … другой край отвесен, сдвинут, как первое число', 'отход, мм', 1e-6, Math.max(...[rb, rm, rt].map(id => Math.abs(y(id) - 1010))));
  row('21. … линия посередине стены (без чисел) — отвесно, по первому числу', 'отход, мм', 1e-6, Math.max(Math.abs(y(mb) - 1010), Math.abs(y(mt) - 1010)));
}
// 22, 23. случай автора (2026-12-27): П-ниша с уступом, векторы по вертикалям (длины вводятся, как в меню)
{
  const load = () => zoneFromText(JSON.parse(readFileSync(new URL('./author-2026-12-27-niche-ledge.json', import.meta.url), 'utf8')).object.zones[0].doc)!.sc;
  const enter = (s0: ReturnType<typeof load>, steps: [string, number][]) => { let s = s0; for (const [id, v] of steps) { s.setLength(id, v); s = solveAll(s).scene; } return s; };
  // 22. замерена одна правая вертикаль (наклон), верх первым: дальний край стены встал по первому введённому числу и
  //     дальше стоит; раньше «первым» считался вектор, нарисованный первым, и край ехал от каждого нового числа (118)
  const s = enter(load(), [['v3060', 990], ['v3059', 994], ['v3058', 998], ['v3057', 1010]]);
  row('22. одна вертикаль, верх первым: дальний край — по первому введённому числу', 'отход, мм', 1e-6, Math.max(...['n2989', 'n3033', 'n2993'].map(id => Math.abs(s.p(id)[1] - 890))));
  // 23. уступ введён последним (обратный порядок): верхний фронт глубже на 20 — его дальний угол и правая стена за ним
  //     идут с фронтом; раньше ведущие векторов на одной вертикали держали друг друга, и стена отставала на 20 (118)
  const L: [string, number][] = [['v3060', 1000], ['v3059', 1000], ['v3058', 1000], ['v3057', 1000], ['v3052', 380], ['v3051', 380], ['v3050', 380], ['v3045', 500], ['v3044', 500], ['v3043', 500], ['v3036', 1000], ['v3035', 1000], ['v3030', 800], ['v3029', 800], ['v3024', 120], ['v3021', 800], ['v3020', 800], ['v3019', 800]];
  const t = enter(load(), L);
  row('23. уступ последним: верхний фронт и правая стена за ним — где должны', 'отход, мм', 1e-6, Math.max(...['n3033', 'n2993', 'n2989', 'n2983', 'n3027'].map(id => Math.abs(t.p(id)[0] - 80)), ...['n3048', 'n2994', 'n2990'].map(id => Math.abs(t.p(id)[0] + 300))));
  // 24. на вертикали низ введён первым, потом на 470 опечатка (+100): верх вертикали без своих чисел стоит, где его
  //     поставило первое число, а не идёт за опечаткой (119)
  const u = enter(load(), [['v3057', 1000], ['v3058', 1100]]);
  row('24. опечатка на 470: верх вертикали стоит по первому числу', 'отход, мм', 1e-6, Math.max(...['n3048', 'n2994'].map(id => Math.max(Math.abs(u.p(id)[1] - 900), Math.abs(u.p(id)[0] + 300)))));
}
// 9. случайные комнаты: оси не мешают друг другу; повторный пересчёт ничего не меняет; за луч — никто
{
  let cross = 0, again = 0, mix = 0, ms = 0; const n = 100;
  const rng = (seed: number) => { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; };
  for (let k = 1; k <= n; k++) {
    const s = fuzzRoom(k), R = rng(k * 7 + 2); const axes = new Set<number>();
    for (const id of s.nodes.keys()) if (R() < 0.25) { const a = Math.floor(R() * 3) as Axis, x = s.p(id)[a]; axes.add(a); s.coord(id, a, (Math.sign(x) || 1) * Math.abs(x + (R() * 120 - 60))); }   // число без знака: сторона — по чертежу
    const t0 = performance.now(); const P = solve(s); ms += performance.now() - t0;
    for (const a of [0, 1, 2] as Axis[]) if (!axes.has(a)) mix = Math.max(mix, moved(s, P, a));
    for (const nd of s.nodes.values()) for (const a of [0, 1, 2] as Axis[]) if (!s.meas.some(m => m.kind === 'coord' && m.node === nd.id && m.axis === a) && nd.p[a] * P.get(nd.id)![a] < -1e-6) cross++;
    const s2 = s.clone(); for (const [id, p] of P) s2.nodes.get(id)!.p.splice(0, 3, ...p);
    again = Math.max(again, moved(s2, solve(s2), 0), moved(s2, solve(s2), 1), moved(s2, solve(s2), 2));
  }
  row('9. 100 случайных комнат: ось без чисел', 'наибольший сдвиг по ней, мм', 0, mix);
  row('9. … пересчёт ещё раз', 'наибольший сдвиг, мм', 1e-6, again);
  row('9. … за луч без чисел', 'точек', 0, cross);
  row('9. … время на комнату', 'мс', 50, ms / n);
}

  return rows;
}

if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1] ?? '').href) {
  const rows = axesRows();
  const w = Math.max(...rows.map(r => r.name.length)), wm = Math.max(...rows.map(r => r.measure.length));
  for (const r of rows) console.log(`${r.name.padEnd(w)} | ${r.measure.padEnd(wm)} | ${String(r.limit).padStart(6)} | ${r.got.toFixed(4).padStart(10)} | ${r.got <= r.limit + 1e-12 ? 'да' : 'НЕТ'}`);
}
