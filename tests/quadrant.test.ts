// Четверти лазера в пересчёте (решение 067): числа толкают точку за луч — она останавливается на луче и помнит свою
// сторону; сторону меняет только рука. Горизонт — как все лучи.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/engine/scene.ts';
import { solve } from '../src/engine/solve.ts';
import { laserPose, placeLaser } from '../src/engine/laser.ts';
import { near } from './engine_util.ts';

/** Стена на глубине 1000, вдоль зелёного от +100 до +3100 (справа от зелёного луча), пол на 130 ниже горизонта. */
function wall() {
  const s = new Scene(); const W = s.wall([1000, 100], [1000, 3100], 2000, -130);
  const [BL, BR, TR, TL] = s.faces.get(W)!.loop as [string, string, string, string];
  return { s, W, BL, BR, TR, TL };
}

test('числа толкают стену за зелёный луч — её край останавливается на луче, в отчёте сказано, о какой луч', () => {
  const { s, BL, BR, TL } = wall();
  s.coord(BR, 1, 2900);                                              // правый край намерили на 200 ближе к лучу
  const { scene, report } = solve(s);
  near(scene.p(BR)[1], 2900, 1e-6, 'намеренное — на месте');
  near(scene.p(BL)[1], 0, 1e-3, 'левый низ — на луче, не за ним'); near(scene.p(TL)[1], 0, 1e-3, 'левый верх — на луче');
  assert.deepEqual(report.stops.map(x => x.beam).sort(), [1, 1]);
  assert.ok(report.problems.some(p => p.includes('упёрлись в луч: зелёный — 2 точки')), report.problems.join('; '));
  assert.deepEqual(scene.nodes.get(BL)!.side, [0, 1, 0], 'на луче помнит: справа от зелёного');
  assert.equal(scene.nodes.get(BR)!.side, undefined, 'кто не на луче — ничего не помнит');
});

test('остановленная точка помнит сторону: следующий Enter снова не пускает её за луч', () => {
  const { s, BL, BR } = wall(); s.coord(BR, 1, 2900);
  const s2 = solve(s).scene; s2.coord(BR, 1, 2800);                  // ещё ближе — тот же замер заменён
  const { scene, report } = solve(s2);
  near(scene.p(BL)[1], 0, 1e-3, 'по-прежнему на луче'); assert.ok(report.stops.length > 0);
  const s3 = solve(s2).scene; s3.coord(BR, 1, 3300);                 // отвели — уходит со стороны, где была
  near(solve(s3).scene.p(BL)[1], 500, 1e-3, 'отошла на свою сторону');
});

test('сторону ставит рука: сдвинул точку — что помнила, забыто; на луче без стороны точка стоит на луче — луч её видит (074)', () => {
  const { s, BL, BR, TL } = wall(); s.coord(BR, 1, 2900);
  const s2 = solve(s).scene; s2.moveNode(BL, [1000.1, 0, -130]); s2.moveNode(TL, [1000.1, 0, 1870]);   // рукой, по лучу
  assert.equal(s2.nodes.get(BL)!.side, undefined);
  s2.coord(BR, 1, 2800);
  near(solve(s2).scene.p(BL)[1], 0, 1e-9, 'на луче — на нём, сколько бы числа ни толкали');
});

test('горизонт — как все лучи: пол подняли числом — его углы не уходят выше горизонта', () => {
  // стена по высоте тянется (поднятый верх пол не тянет), поэтому поднимаем сам пол: он несёт своё число по высоте
  const s = new Scene(); const F = s.face([s.node([500, 500, -30]), s.node([1500, 500, -30]), s.node([1500, 1500, -30]), s.node([500, 1500, -30])]);
  const [A, B, C, D] = s.faces.get(F)!.loop as [string, string, string, string];
  s.coord(A, 2, 30);                                                  // угол пола на 60 выше: по числу — над горизонтом
  const { scene, report } = solve(s);
  near(scene.p(A)[2], 30, 1e-6, 'угол по числу');
  for (const n of [B, C, D]) near(scene.p(n)[2], 0, 1e-3, `${n} — на горизонте`);
  assert.deepEqual(report.stops.map(x => x.beam), [2, 2, 2]);
});

test('числа ставят точку за луч сами — это противоречие чертежу, в отчёт; число не трогаем', () => {
  const { s, BL } = wall(); s.coord(BL, 1, -50);
  const { scene, report } = solve(s);
  near(scene.p(BL)[1], -50, 1e-6, 'число'); assert.ok(report.problems.some(p => p.includes('по числам') && p.includes('зелёный')), report.problems.join('; '));
});

test('сторона на луче хранится с чертежом и в копии; новый лазер — рука: сторона забыта', () => {
  const { s, BL, BR } = wall(); s.coord(BR, 1, 2900); const sc = solve(s).scene;
  assert.deepEqual(Scene.fromJSON(JSON.parse(JSON.stringify(sc.toJSON()))).nodes.get(BL)!.side, [0, 1, 0]);
  assert.deepEqual(sc.clone().nodes.get(BL)!.side, [0, 1, 0]);
  sc.zero = { at: [...sc.p(BR)], angle: 0 }; const p = laserPose(sc); placeLaser(sc, p.at, p.psi);
  assert.equal(sc.nodes.get(BL)!.side, undefined, 'лазер поставили заново — стороны ставит рука');
});

test('ничего не толкает за луч — ничего не останавливается (обычный замер)', () => {
  const { s, BR } = wall(); s.coord(BR, 1, 3300);
  const { report } = solve(s); assert.deepEqual(report.stops, []); assert.deepEqual(report.problems, []);
});
