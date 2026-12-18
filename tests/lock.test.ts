// Число держит, рука рисует только то, что не намерено (решение 068): замеренную ось рука не двигает, высоту стены с
// замеренным верхом не меняет, точка, которую число не пускает на кромку, с кромкой не связана.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newScene, seat, setWallHeight, wallHeightMeasured, wallSeats, type WallRec } from '../src/app/doc.ts';
import { wallSegment } from '../src/app/tools/ops.ts';
import { Scene } from '../src/engine/scene.ts';
import { near } from './engine_util.ts';

test('рука двигает точку только по незамеренным осям; всё замерено — точка стоит, связи и сторона целы', () => {
  const sc = new Scene(); const a = sc.node([1000, 200, 0]), b = sc.node([1000, 900, 0]), c = sc.node([1000, 500, 0]);
  sc.line(a, b); sc.rels.push({ kind: 'on', a: c, from: a, to: b, d: 300 }); sc.nodes.get(c)!.side = [0, 1, 0];
  sc.coord(c, 0, 1000); sc.coord(c, 1, 500); sc.coord(c, 2, 0);
  sc.moveNode(c, [1200, 700, 100]);
  assert.deepEqual(sc.p(c), [1000, 500, 0], 'всё замерено — не двигается');
  assert.equal(sc.rels.length, 1, 'жест ничего не сдвинул — связь на месте'); assert.deepEqual(sc.nodes.get(c)!.side, [0, 1, 0]);
  sc.coord(a, 0, 1000);
  sc.moveNode(a, [1300, 400, 50]); assert.deepEqual(sc.p(a), [1000, 400, 50], 'глубину держит число, остальное — рука');
});

/** Стена по b = 1000 от g = 0 до 3000, высота 2700. */
function wall() {
  const sc = newScene(); const w: WallRec = { id: 'w1', bottom: [], top: [], faces: [], height: 2700, closed: false };
  const a = sc.node([1000, 0, 0]), b = sc.node([1000, 3000, 0]); sc.line(a, b); wallSegment(sc, w, a, b);
  return { sc, w, a, b };
}

test('высоту стены с замеренным верхом держит число: рукой не меняется; без замера — меняется', () => {
  const { sc, w } = wall();
  assert.ok(!wallHeightMeasured(sc, w)); setWallHeight(sc, w, 2500); near(sc.p(w.top[0]!)[2], 2500, 0, 'без замера');
  sc.coord(w.top[1]!, 2, 2500); assert.ok(wallHeightMeasured(sc, w));
  setWallHeight(sc, w, 2800); near(sc.p(w.top[0]!)[2], 2500, 0, 'замерен верх — высота стоит'); assert.equal(w.height, 2500);
  sc.coord(w.bottom[0]!, 2, 0); sc.meas = sc.meas.filter(m => m.kind !== 'coord' || m.axis !== 2 || m.node !== w.top[1]);
  assert.ok(!wallHeightMeasured(sc, w), 'низ по высоте — не высота стены');
});

test('стену правят как стену: точку на кромке с замеренной глубиной число держит — с кромкой она уже не связана', () => {
  const { sc, w, a, b } = wall();
  const e = sc.node([1000, 1000, 0]); const L = [...sc.lines.values()].find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a))!;
  // точка на низу стены, как её ставит касание по кромке (064)
  sc.lines.delete(L.id); sc.line(a, e); sc.line(e, b); const f = sc.faces.get(w.faces[0]!)!; f.loop.splice(f.loop.indexOf(b), 0, e);
  sc.rels.push({ kind: 'on', a: e, from: a, to: b, d: 1000 });
  sc.coord(e, 0, 1000);
  const seats = wallSeats(sc, [w]); sc.moveNode(b, [1300, 3000, 0]); sc.moveNode(w.top[1]!, [1300, 3000, 2700]); seat(sc, seats);
  near(sc.p(e)[0], 1000, 0, 'глубина — по числу'); near(sc.p(e)[1], 1000 * 3000 / Math.hypot(300, 3000), 1e-6, 'остальное — как у кромки: в 1000 от угла');
  assert.ok(!sc.rels.some(r => r.kind === 'on' && r.a === e), 'не на кромке — и связи «на кромке» нет');
});
