// Стенд поля (research/020-field, шаг В): случаи с ожидаемым поведением — словами и одной мерой с порогом.
// Печать таблицей — stand.ts; проверка вместе с остальными тестами — tests/field_stand.test.ts.
import { readFileSync } from 'node:fs';
import { Scene, to2 } from '../../src/engine/scene.ts';
import { solveField as solve0 } from '../../src/engine/solve.ts';
import { buildGraph, type FieldCfg } from '../../src/engine/field.ts';
import { zoneFromText } from '../../src/app/doc.ts';
import type { V3 } from '../../src/engine/vec.ts';
import { fuzz } from './fuzz.ts';

const d3 = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const loopOf = (s: Scene, f: string) => s.faces.get(f)!.loop as string[];
/** Наибольший сдвиг узлов между двумя чертежами. */
const maxMove = (a: Scene, b: Scene) => Math.max(...[...a.nodes.keys()].map(id => d3(a.p(id), b.p(id))));
/**
 * Расстояние точки до поверхности грани — по тем же треугольникам углов, что у поля (разбивка — по чертежу до пересчёта):
 * у скрученного четырёхугольника две разные диагонали дают разные поверхности.
 */
function toSurface(before: Scene, s: Scene, f: string, id: string): number {
  const g = buildGraph(before), F = g.faces.get(f)!, key = (i: number) => g.verts[i]!.node!, p = s.p(id), q = to2(F.fr, before.p(id));
  let best: [number, number, number] | null = null, bm = -Infinity;
  for (const t of F.cornerTris) {
    const [A2, B2, C2] = t.map(i => to2(F.fr, before.p(key(i)))) as [[number, number], [number, number], [number, number]];
    const d = (B2[1] - C2[1]) * (A2[0] - C2[0]) + (C2[0] - B2[0]) * (A2[1] - C2[1]);
    const l1 = ((B2[1] - C2[1]) * (q[0] - C2[0]) + (C2[0] - B2[0]) * (q[1] - C2[1])) / d, l2 = ((C2[1] - A2[1]) * (q[0] - C2[0]) + (A2[0] - C2[0]) * (q[1] - C2[1])) / d;
    const m = Math.min(l1, l2, 1 - l1 - l2); if (m > bm) { bm = m; best = t; }
  }
  const [a, b, c] = best!.map(i => s.p(key(i))) as [V3, V3, V3], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], L = Math.hypot(...n);
  return Math.abs(((p[0] - a[0]) * n[0]! + (p[1] - a[1]) * n[1]! + (p[2] - a[2]) * n[2]!) / L);
}

export type Row = { name: string; what: string; limit: number; got: number };

/** Все случаи стенда с данными ценами поля. */
export function standRows(cfg: FieldCfg): Row[] {
  const solve = (s: Scene) => solve0(s, cfg);
  const rows: Row[] = [];
  const row = (name: string, what: string, limit: number, got: number) => rows.push({ name, what, limit, got });

  // а. одно число — тело переезжает целиком
  {
    const s = new Scene(); const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
    const c = loopOf(s, r.walls[1]!)[0]!; s.coord(c, 0, 1050);
    const out = solve(s).scene; const dev = Math.max(...[...s.nodes.keys()].map(id => Math.abs(d3(out.p(id), s.p(id)) - 50)));
    row('а. одно число — сдвиг целиком', 'отклонение от сдвига на 50, мм', 0.1, dev);
  }
  // б. перекос по глубине гнёт стену, а не растягивает: длины рёбер те же
  {
    const s = new Scene(); const W = s.wall([150, -550], [150, 550], 880, -50); const [BL, BR, TR, TL] = loopOf(s, W);
    const L0 = [[BL, BR], [BR, TR], [TR, TL], [TL, BL]].map(([a, b]) => d3(s.p(a!), s.p(b!)));
    let sc = s; for (const [n, v] of [[BL, 100], [BR, 250], [TR, 200], [TL, 150]] as [string, number][]) { sc.coord(n, 0, v); sc = solve(sc).scene; }
    // жалоба автора: «стена стала шире существенно» — ширина в плане (по g) и высота (по h) те же; длина по косой растёт сама
    const ext = (sc: Scene) => [Math.abs(sc.p(BR!)[1] - sc.p(BL!)[1]), Math.abs(sc.p(TR!)[1] - sc.p(TL!)[1]), Math.abs(sc.p(TL!)[2] - sc.p(BL!)[2]), Math.abs(sc.p(TR!)[2] - sc.p(BR!)[2])];
    const X0 = ext(s), X1 = ext(sc); void L0;
    row('б. перекос гнёт, не растягивает', 'наиб. изменение ширины в плане и высоты, мм', 5, Math.max(...X1.map((x, i) => Math.abs(x - X0[i]!))));
  }
  // в. три угла намерены — четвёртый по плоскости (случай автора: 200, 260, 360 → 300)
  {
    const s = new Scene(); const W = s.wall([270, -118], [270, 1918], 1000, -130); const [BL, BR, TR, TL] = loopOf(s, W);
    let sc = s; for (const [n, v] of [[BL, 200], [BR, 260], [TR, 360]] as [string, number][]) { sc.coord(n, 0, v); sc = solve(sc).scene; }
    row('в. три угла — четвёртый по плоскости', 'свободный угол от 300 по глубине, мм', 5, Math.abs(sc.p(TL!)[0] - 300));
  }
  // г. близкие точки не раскачивают: фронт поделён у угла на 100 мм; два его угла вглубь с разницей 1 мм
  {
    const plan: [number, number][] = [[300, -1000], [1000, -1000], [1000, -900], [1000, 1000], [300, 1000]];
    const s = new Scene(); const r = s.room(plan, 2000, { closed: false }); const F1 = loopOf(s, r.walls[1]!);
    s.coord(F1[0]!, 0, 1000); s.coord(F1[1]!, 0, 1001);
    const out = solve(s).scene; const far = loopOf(s, r.walls[3]!)[1]!;
    // по геометрии: стена с этими числами повёрнута на 1/100 — дальний угол в 3 м уходит на 30; поле не должно раскачивать больше
    row('г. близкие точки: не больше геометрии', 'сдвиг дальнего угла / по геометрии (30 мм)', 1.1, d3(out.p(far), s.p(far)) / 30);
  }
  // д. непрерывность: два угла фронта вглубь, второй — с шагом 0,5 мм; наибольший скачок чертежа за шаг
  {
    const mk = (dd: number) => { const s = new Scene(); const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
      const [a, b] = loopOf(s, r.walls[1]!); s.coord(a!, 0, 1050); s.coord(b!, 0, 1050 + dd); return solve(s).scene; };
    let prev = mk(0), jump = 0;
    for (let k = 1; k <= 40; k++) { const cur = mk(k * 0.5); jump = Math.max(jump, maxMove(prev, cur)); prev = cur; }
    row('д. непрерывность (шаг 0,5 мм)', 'наибольший скачок чертежа за шаг, мм', 3, jump);
  }
  // д2. непрерывность при перекосе: три угла стены вглубь, четвёртый — с шагом 0,5 мм (140…160)
  {
    const mk = (v: number) => { const s = new Scene(); const W = s.wall([150, -550], [150, 550], 880, -50); const [BL, BR, TR, TL] = loopOf(s, W);
      s.coord(BL!, 0, 100); s.coord(BR!, 0, 250); s.coord(TR!, 0, 200); s.coord(TL!, 0, v); return solve(s).scene; };
    let prev = mk(140), jump = 0;
    for (let k = 1; k <= 40; k++) { const cur = mk(140 + k * 0.5); jump = Math.max(jump, maxMove(prev, cur)); prev = cur; }
    row('д2. непрерывность при перекосе', 'наибольший скачок чертежа за шаг, мм', 3, jump);
  }
  // д3. непрерывность: фронт ниши намерен вглубь по двум углам, у левой стены — вбок по дальнему углу с шагом 0,5 мм
  {
    const mk = (v: number) => { const s = new Scene(); const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
      const [a, b] = loopOf(s, r.walls[1]!), L = loopOf(s, r.walls[0]!); s.coord(a!, 0, 1050); s.coord(b!, 0, 1080); s.coord(L[0]!, 1, v); return solve(s).scene; };
    let prev = mk(-1010), jump = 0;
    for (let k = 1; k <= 40; k++) { const cur = mk(-1010 + k * 0.5); jump = Math.max(jump, maxMove(prev, cur)); prev = cur; }
    row('д3. непрерывность: вбок у боковой', 'наибольший скачок чертежа за шаг, мм', 3, jump);
  }
  // е. файл автора (кубик на стене, нарисован с зазором от старого сдвига): пересчёт без новых чисел ничего не двигает —
  // чертёж правда, само поле его не портит
  {
    const bk = JSON.parse(readFileSync(new URL('./author-2026-12-18-box.json', import.meta.url), 'utf8')), z = zoneFromText(bk.object.zones[0].doc)!;
    const s = z.sc, once = solve(s).scene;
    row('е. файл автора: пересчёт ещё раз', 'наибольший сдвиг, мм', 0.01, maxMove(once, solve(once).scene));
  }
  // е2. то же, как автор шёл: стена ровная на 270, на ней кубик; углы по очереди — 200, 260, 360
  {
    const s = new Scene(); const W = s.wall([270, -118], [270, 1918], 1000, -130); const [BL, BR, TR, TL] = loopOf(s, W);
    const q = (g: number, h: number, b = 270) => s.node([b, g, h]);
    const back = [q(630, 470), q(1220, 470), q(1220, 620), q(630, 620)], front = [q(630, 470, 120), q(1220, 470, 120), q(1220, 620, 120), q(630, 620, 120)];
    for (let i = 0; i < 4; i++) { s.line(back[i]!, back[(i + 1) % 4]!); s.line(front[i]!, front[(i + 1) % 4]!); s.line(back[i]!, front[i]!); }
    for (let i = 0; i < 4; i++) s.face([back[i]!, back[(i + 1) % 4]!, front[(i + 1) % 4]!, front[i]!]);
    s.face(front); s.faces.get(W)!.inner.push(...back);
    const E0 = [...s.lines.values()].filter(l => [...back, ...front].includes(l.a)).map(l => d3(s.p(l.a), s.p(l.b)));
    let sc = s; for (const [n, v] of [[BL, 200], [BR, 260], [TR, 360]] as [string, number][]) { sc.coord(n, 0, v); sc = solve(sc).scene; }
    row('е2. как шёл автор: угол по плоскости', 'свободный угол от 300 по глубине, мм', 5, Math.abs(sc.p(TL!)[0] - 300));
    row('е2. … кубик прилегает', 'наиб. зазор угла кубика и стены, мм', 1, Math.max(...back.map(id => toSurface(s, sc, W, id))));
    const E1 = [...s.lines.values()].filter(l => [...back, ...front].includes(l.a)).map(l => d3(sc.p(l.a), sc.p(l.b)));
    row('е2. … кубик цел (рёбра вглубь могут меняться)', 'наиб. изменение ребра лицевой рамки, мм', 2, Math.max(...E1.map((e, i) => (i % 3 === 1 ? Math.abs(e - E0[i]!) : 0))));
  }
  // ж. кубик на стене (нарисован): стену наклонили числами — кубик за ней, касание точно
  {
    const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000, -130); const [BL, BR, TR, TL] = loopOf(s, W);
    const q = (g: number, h: number, b = 1000) => s.node([b, g, h]);
    const back = [q(-200, 800), q(200, 800), q(200, 1100), q(-200, 1100)], front = [q(-200, 800, 800), q(200, 800, 800), q(200, 1100, 800), q(-200, 1100, 800)];
    for (let i = 0; i < 4; i++) { s.line(back[i]!, back[(i + 1) % 4]!); s.line(front[i]!, front[(i + 1) % 4]!); s.line(back[i]!, front[i]!); }
    for (let i = 0; i < 4; i++) s.face([back[i]!, back[(i + 1) % 4]!, front[(i + 1) % 4]!, front[i]!]);
    s.face(front); s.faces.get(W)!.inner.push(...back);
    const E0 = [...s.lines.values()].filter(l => [...back, ...front].includes(l.a)).map(l => d3(s.p(l.a), s.p(l.b)));
    s.coord(BL, 0, 1000); s.coord(BR, 0, 1000); s.coord(TL, 0, 1100); s.coord(TR, 0, 1100);      // завал: верх на 100 глубже
    const out = solve(s).scene;
    row('ж. кубик за наклонённой стеной', 'наиб. зазор угла кубика и стены, мм', 1, Math.max(...back.map(id => toSurface(s, out, W, id))));
    const E1 = [...s.lines.values()].filter(l => [...back, ...front].includes(l.a)).map(l => d3(out.p(l.a), out.p(l.b)));
    row('ж. … кубик цел', 'наиб. изменение ребра кубика, мм', 2, Math.max(...E1.map((e, i) => Math.abs(e - E0[i]!))));
  }

  // з. угол между стенами держится: фронт ниши повернули числами (20 мм на 2 м) — боковые стены поворачиваются с ним
  {
    const s = new Scene(); const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
    const [a, b] = loopOf(s, r.walls[1]!), L = loopOf(s, r.walls[0]!); s.coord(a!, 0, 1000); s.coord(b!, 0, 1020);
    const out = solve(s).scene, P = (id: string) => out.p(id);
    const u = [P(b!)[0] - P(a!)[0], P(b!)[1] - P(a!)[1]], v = [P(L[0]!)[0] - P(a!)[0], P(L[0]!)[1] - P(a!)[1]];
    const ang = Math.acos((u[0]! * v[0]! + u[1]! * v[1]!) / Math.hypot(u[0]!, u[1]!) / Math.hypot(v[0]!, v[1]!)) * 180 / Math.PI;
    row('з. угол между стенами держится', 'отклонение угла от 90°, градусы', 0.1, Math.abs(ang - 90));
  }
  // и. точка трубы на стене: стену сдвинули числом — труба на стене, на своём месте
  {
    const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000, -130); const [BL, BR, TR, TL] = loopOf(s, W);
    const pipe = [s.node([1000, 300, 1000]), s.node([1000, 500, 1000]), s.node([1000, 500, 1200]), s.node([1000, 300, 1200])];
    for (let i = 0; i < 4; i++) s.line(pipe[i]!, pipe[(i + 1) % 4]!); s.faces.get(W)!.inner.push(...pipe);
    s.coord(BL!, 0, 1050); s.coord(BR!, 0, 1050); s.coord(TL!, 0, 1150); s.coord(TR!, 0, 1150);
    const out = solve(s).scene;
    row('и. труба на стене едет с ней', 'наиб. зазор точки трубы и стены, мм', 0.5, Math.max(...pipe.map(id => toSurface(s, out, W, id))));
    row('и. … и стоит на своём месте', 'сдвиг вдоль стены от прежнего места, мм', 1, Math.max(...pipe.map(id => Math.abs(out.p(id)[1] - s.p(id)[1]))));
  }
  // к. точка посреди стены замерена поперёк: стена идёт за ней целиком (своё число — самое простое объяснение)
  {
    const s = new Scene(); const r = s.room([[300, -1000], [1000, -1000], [1000, 1000], [300, 1000]], 2000, { closed: false });
    const W = r.walls[1]!, P = s.pointOnFace(W, 1000, 1000); s.coord(P, 0, 1050);
    const out = solve(s).scene;
    row('к. точка посреди стены тянет стену', 'отклонение углов стены от сдвига на 50, мм', 1, Math.max(...loopOf(s, W).map(c => Math.abs(out.p(c)[0] - 1050))));
  }
  // л. стена держится углами, точку посреди тянут: стена гнётся в ней, что рядом — едет с изгибом, дальше — меньше
  {
    const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000);
    const P = s.pointOnFace(W, 1000, 1000), Q = s.pointOnFace(W, 1300, 1000), R = s.pointOnFace(W, 1700, 1000);
    for (const c of loopOf(s, W)) for (let a = 0; a < 3; a++) s.coord(c, a as 0 | 1 | 2, s.p(c)[a]!);
    s.coord(P, 0, 1050); const out = solve(s).scene, sh = (id: string) => (out.p(id)[0] - 1000) / 50;
    row('л. углы держат, точку тянут: что рядом едет с изгибом', '1 − доля изгиба у соседа в 300 мм', 0.95, 1 - sh(Q));
    row('л. … дальше — меньше', 'доля в 700 мм / доля в 300 мм', 1, sh(R) / sh(Q));
  }
  // м. кубик на стене, его узел касания замерили поперёк: стена идёт за ним; углы стены держат — гнётся под ним; кубик цел
  for (const held of [false, true]) {
    const s = new Scene(); const W = s.wall([1000, -1000], [1000, 1000], 2000);
    const q = (g: number, h: number, b = 1000) => s.node([b, g, h]);
    const back = [q(-200, 800), q(200, 800), q(200, 1100), q(-200, 1100)], front = [q(-200, 800, 800), q(200, 800, 800), q(200, 1100, 800), q(-200, 1100, 800)];
    for (let i = 0; i < 4; i++) s.face([back[i]!, back[(i + 1) % 4]!, front[(i + 1) % 4]!, front[i]!]);
    s.face(front); s.faces.get(W)!.inner.push(...back);
    if (held) for (const c of loopOf(s, W)) for (let a = 0; a < 3; a++) s.coord(c, a as 0 | 1 | 2, s.p(c)[a]!);
    const E = (sc: Scene) => [...s.lines.values()].filter(l => [...back, ...front].includes(l.a)).map(l => d3(sc.p(l.a), sc.p(l.b)));
    const E0 = E(s); s.coord(back[0]!, 0, 1030); const out = solve(s).scene, E1 = E(out);
    if (!held) row('м. узел кубика тянет стену', 'отклонение углов стены от сдвига на 30, мм', 1, Math.max(...loopOf(s, W).map(c => Math.abs(out.p(c)[0] - 1030))));
    row(held ? 'м2. углы держат: стена гнётся под кубиком, кубик цел' : 'м. … кубик цел', 'наиб. изменение ребра кубика, мм', 1, Math.max(...E1.map((e, i) => Math.abs(e - E0[i]!))));
  }
  // о. кубик на стене подвинули его числами вдоль стены и вверх: едет по стене, стена стоит
  {
    const s = new Scene(); const r = s.room([[-1000, -1000], [1000, -1000], [1000, 1000], [-1000, 1000]], 2700, { floor: true }); const W = r.walls[1]!;
    const q = (g: number, h: number, b = 1000) => s.node([b, g, h]);
    const back = [q(-200, 800), q(200, 800), q(200, 1100), q(-200, 1100)], front = [q(-200, 800, 600), q(200, 800, 600), q(200, 1100, 600), q(-200, 1100, 600)];
    for (let i = 0; i < 4; i++) s.face([back[i]!, back[(i + 1) % 4]!, front[(i + 1) % 4]!, front[i]!]);
    s.face(front); s.faces.get(W)!.inner.push(...back);
    s.coord(front[0]!, 1, -150); s.coord(front[2]!, 2, 1150);
    const out = solve(s).scene;
    row('о. кубик едет по стене своими числами', 'отклонение кубика от сдвига 50 вдоль и 50 вверх, мм', 0.5, Math.max(...[...back, ...front].map(id => Math.hypot(out.p(id)[1] - s.p(id)[1] - 50, out.p(id)[2] - s.p(id)[2] - 50))));
    row('о. … стена стоит', 'наибольший сдвиг узлов комнаты, мм', 0.5, Math.max(...[...s.nodes.keys()].filter(id => ![...back, ...front].includes(id)).map(id => d3(out.p(id), s.p(id)))));
  }
  // н. случайные комнаты (fuzz.ts): само поле чертёж не портит
  {
    const f = fuzz(cfg, 30);
    row('н. 30 случайных комнат: числа как на чертеже', 'наибольший сдвиг, мм', 0.01, f.same);
    row('н. … пересчёт без новых чисел', 'наибольший сдвиг, мм', 0.01, f.again);
    row('н. … число чуть меняется — без скачков', 'отклонение середины ответа, мм', 0.2, f.lever);
    row('н. … за луч без чисел', 'точек', 0, f.crossed);
  }
  return rows;
}
