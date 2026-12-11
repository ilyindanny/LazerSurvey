import assert from 'node:assert/strict';
import { SurveyModel } from '../src/core/model.ts';
import { ToolNormalizer } from '../src/core/calibrate.ts';
import { DensityCloud3D } from '../src/core/cloud.ts';
import { fitVerticalWallLine, shotAngleConfidence } from '../src/core/geometry.ts';

function testCalibrationAndRawPreservation() {
  const norm = new ToolNormalizer();
  norm.setProfile(0, {
    laserPlanX: { dev: 2.0, at: 2000 },
    laserBlueRise: { rise: 1.0, at: 1000 },
    distoZero: -1.5,
    distoDomePpm: 200,
    tapeZero: 0.5,
    tapeScalePpm: -500,
  });

  const t1 = norm.normalizeTape('P1.x', 0, 1000, 'x', { x: null, y: null, z: 2000 });
  // 1000 + 0.5 - 0.5 = 1000, then -2.0 * (2000/2000) = 998.0
  assert.ok(Math.abs(t1.value - 998.0) < 1e-9);
  assert.equal(t1.uncompensated, false);
  assert.equal(norm.raws.get('P1.x')?.raw, 1000);

  // Missing z => uncompensated flag set
  const t2 = norm.normalizeTape('P2.x', 0, 500, 'x', { x: null, y: null, z: null });
  assert.equal(t2.uncompensated, true);

  const d1 = norm.normalizeDisto('S1', 0, 2500);
  assert.ok(Math.abs(d1 - 2499.0) < 1e-9);
}

function testElementChoiceAndHeaderOverride() {
  const m = new SurveyModel();
  const p1 = m.addPoint([0, 0, 0], ['x']);
  // User chose vector (shot) first, then measured with tape as check -> vector wins, tape goes to checks
  const p0 = m.addPoint([0, -500, 0], ['x']);
  m.writeSlot(m.sid(p0, 'x'), { k: 'primary', laser: 0, reading: 0 });
  const sh = m.addShot(p0, p1, 'x', true, 1);
  m.shots.get(sh)!.length = 500;
  m.writeSlot(m.sid(p1, 'x'), { k: 'shot', shot: sh });
  m.writeSlot(m.sid(p1, 'x'), { k: 'primary', laser: 0, reading: 506 });

  const res = m.evaluateGlobal();
  assert.equal(res.values.get(m.sid(p1, 'x'))!.value, 500);
  assert.equal(res.values.get(m.sid(p1, 'x'))!.origin, 'vector');
  assert.equal(res.checks.length, 1);
  assert.equal(res.checks[0].temp, 'cold'); // model took 500 < 506

  // Header overridden by individual primary point
  const p2 = m.addPoint([100, 0, 0], ['y']);
  m.writeSlot(m.sid(p2, 'y'), { k: 'header', laser: 0, reading: 1000 });
  m.writeSlot(m.sid(p2, 'y'), { k: 'primary', laser: 0, reading: 1004 });
  const res2 = m.evaluateGlobal();
  assert.equal(res2.values.get(m.sid(p2, 'y'))!.value, 1004);
  assert.equal(res2.values.get(m.sid(p2, 'y'))!.origin, 'primary');
  const hChk = res2.checks.find(c => c.point === p2);
  assert.equal(hChk?.temp, 'hot'); // model took 1004 > 1000
}

function testTwoVectorTriangulationAndCascade() {
  const m = new SurveyModel();
  const a = m.addPoint([0, 0, 0], ['x', 'y']);
  const b = m.addPoint([1000, 0, 0], ['x', 'y']);
  m.writeSlot(m.sid(a, 'x'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(a, 'y'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(b, 'x'), { k: 'primary', laser: 0, reading: 1000 });
  m.writeSlot(m.sid(b, 'y'), { k: 'primary', laser: 0, reading: 0 });

  // Response point C spawned by shot1 from A, then triangulated with shot2 from B
  const s1 = m.addShot(a, '__tmp', 'x', false, 1);
  const c = m.addPoint([450, 250, 0], ['x', 'y'], { madeBy: s1 });
  m.shots.get(s1)!.to = c;
  m.shots.get(s1)!.length = 500;
  m.writeSlot(m.sid(c, 'x'), { k: 'shot', shot: s1 });

  const s2 = m.addShot(b, c, 'x', false, -1);
  m.shots.get(s2)!.length = Math.hypot(700, 400);
  m.triangulatePoint(c, s1, s2);

  const res = m.evaluateGlobal();
  assert.ok(Math.abs(res.values.get(m.sid(c, 'x'))!.value! - 300) < 1e-6);
  assert.ok(Math.abs(res.values.get(m.sid(c, 'y'))!.value! - 400) < 1e-6);

  // Deleting second shot reverts C to shot1; deleting shot1 cascades and removes C
  m.deleteShot(s2);
  assert.equal(m.points.has(c), true);
  m.deleteShot(s1);
  assert.equal(m.points.has(c), false);
  assert.equal(m.points.has(a), true);
}

function testRotatedWallPlasterCast120Deg() {
  const m = new SurveyModel();
  // Main laser L0 measures common corner A(0, 1000) and careful point B along 120 deg wall
  const th = (120 * Math.PI) / 180;
  const c = Math.cos(th), s = Math.sin(th);
  const A: [number, number] = [0, 1000];
  const B: [number, number] = [A[0] + c * 1200, A[1] + s * 1200];

  const pA = m.addPoint([A[0], A[1], 0], ['x', 'y']);
  const pB = m.addPoint([B[0], B[1], 0], ['x', 'y']);
  m.writeSlot(m.sid(pA, 'x'), { k: 'primary', laser: 0, reading: A[0] });
  m.writeSlot(m.sid(pA, 'y'), { k: 'primary', laser: 0, reading: A[1] });
  m.writeSlot(m.sid(pB, 'x'), { k: 'primary', laser: 0, reading: B[0] });
  m.writeSlot(m.sid(pB, 'y'), { k: 'primary', laser: 0, reading: B[1] });

  // Secondary laser L1 placed near 120 deg (sketched within 10 deg)
  const L1 = m.addLaser({ x: -300, y: 1400, angle: th + 0.15 });
  m.switchLaser(L1);

  const toLoc = (P: [number, number]): [number, number] => {
    const dx = P[0] + 300, dy = P[1] - 1400;
    return [c * dx + s * dy, -s * dx + c * dy];
  };
  const Al = toLoc(A);
  const Bl = toLoc(B);

  m.recordAnchor(L1, m.sid(pA, 'x'), Al[0]);
  m.recordAnchor(L1, m.sid(pA, 'y'), Al[1]);
  m.recordAnchor(L1, m.sid(pB, 'y'), Bl[1]);
  m.bindLaser(L1, [m.sid(pA, 'y'), m.sid(pB, 'y'), m.sid(pA, 'x')]);

  // Measure a mid-wall point in L1 using ONLY 1 axis (y' = depth, with 4mm bump)!
  const midSketch: [number, number, number] = [(A[0] + B[0]) / 2 + 10, (A[1] + B[1]) / 2 - 10, 0];
  const pMid = m.addPoint(midSketch, ['y'], { laser: L1 });
  m.writeSlot(m.sid(pMid, 'y'), { k: 'primary', laser: L1, reading: Al[1] + 4.0 });

  // Also add 4 corners in L1 so L1's local cloud has full 3D span
  const l1c1 = m.addPoint([0, 0, 0], ['x', 'y', 'z'], { laser: L1 });
  const l1c2 = m.addPoint([2000, 0, 0], ['x', 'y', 'z'], { laser: L1 });
  const l1c3 = m.addPoint([0, 2000, 0], ['x', 'y', 'z'], { laser: L1 });
  const l1c4 = m.addPoint([0, 0, 2700], ['x', 'y', 'z'], { laser: L1 });
  for (const [pid, sk] of [[l1c1, [0,0,0]], [l1c2, [2000,0,0]], [l1c3, [0,2000,0]], [l1c4, [0,0,2700]]] as const) {
    const lp = toLoc([sk[0], sk[1]]);
    m.writeSlot(m.sid(pid, 'x'), { k: 'primary', laser: L1, reading: lp[0] });
    m.writeSlot(m.sid(pid, 'y'), { k: 'primary', laser: L1, reading: lp[1] });
    m.writeSlot(m.sid(pid, 'z'), { k: 'primary', laser: L1, reading: sk[2] });
  }

  const res = m.evaluateGlobal();
  const fr = m.frames.get(L1)!;
  // Angle must resolve to ~120 deg (NOT -60 deg!)
  assert.ok(Math.abs(fr.theta - th) < 1e-6, `Expected 120 deg, got ${(fr.theta * 180) / Math.PI}`);

  // Check perpendicular distance of pMid from the A-B wall line: must be exact 4.000 mm!
  const gx = res.values.get(m.sid(pMid, 'x'))!.value!;
  const gy = res.values.get(m.sid(pMid, 'y'))!.value!;
  const normal: [number, number] = [-s, c];
  const perpDist = (gx - A[0]) * normal[0] + (gy - A[1]) * normal[1];
  assert.ok(Math.abs(perpDist - 4.0) < 1e-6, `Expected 4.0mm bump, got ${perpDist}`);
}

function testTiltedFloorAndCloudFolds() {
  const m = new SurveyModel();
  // Tilted floor: z = -1150 + 0.005*x - 0.003*y
  for (const [x, y] of [[0, 0], [3000, 0], [3000, 2500], [0, 2500]]) {
    const p = m.addPoint([x, y, 0], ['x', 'y', 'z']);
    m.writeSlot(m.sid(p, 'x'), { k: 'primary', laser: 0, reading: x });
    m.writeSlot(m.sid(p, 'y'), { k: 'primary', laser: 0, reading: y });
    m.writeSlot(m.sid(p, 'z'), { k: 'primary', laser: 0, reading: -1150 + 0.005 * x - 0.003 * y });
  }
  const beam = m.addPoint([1500, 1000, 2150], ['z']);
  m.writeSlot(m.sid(beam, 'z'), { k: 'heightFromFloor', reading: 2150 });
  const res = m.evaluateGlobal();
  const zBeam = res.values.get(m.sid(beam, 'z'))!.value!;
  assert.ok(Math.abs(zBeam - (-1145.5 + 2150)) < 1e-6);

  // Density cloud zero-inversion test on 15x scale jump
  const cloud = new DensityCloud3D();
  cloud.fit(
    [[0,0,0],[1500,0,0],[1600,0,0],[2600,0,0],[0,1000,0],[2600,1000,0],[0,0,2000],[2600,0,2000]],
    [[0,0,0],[1000,0,0],[2000,0,0],[3000,0,0],[0,1200,0],[3000,1200,0],[0,0,2700],[3000,0,2700]]
  );
  let prev = -1;
  for (let x = 0; x <= 2600; x += 20) {
    const cur = cloud.eval([x, 0, 0])[0];
    assert.ok(cur > prev, `Inversion at x=${x}: ${cur} <= ${prev}`);
    prev = cur;
  }
  assert.ok(cloud.localJacobianDet([1300, 500, 1000]) > 0);
}

function testInvariantsFuzz20k() {
  let seed = 42;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const m = new SurveyModel();
  const pts: string[] = [];
  for (let i = 0; i < 12; i++) {
    pts.push(m.addPoint([i * 200, (i % 3) * 300, (i % 2) * 1000], ['x', 'y']));
  }
  const axes = ['x', 'y', 'z'] as const;
  for (let step = 0; step < 20000; step++) {
    const op = Math.floor(rnd() * 4);
    const p = pts[Math.floor(rnd() * pts.length)];
    const a = axes[Math.floor(rnd() * 3)];
    const sid = m.sid(p, a);
    if (op === 0) {
      m.writeSlot(sid, { k: 'primary', laser: 0, reading: Math.round(rnd() * 3000) });
    } else if (op === 1) {
      m.writeSlot(sid, { k: 'header', laser: 0, reading: Math.round(rnd() * 3000) });
    } else if (op === 2) {
      const p2 = pts[Math.floor(rnd() * pts.length)];
      const sh = m.addShot(p, p2, a, true, rnd() > 0.5 ? 1 : -1);
      m.shots.get(sh)!.length = Math.round(rnd() * 1000);
      m.writeSlot(m.sid(p2, a), { k: 'shot', shot: sh });
    } else {
      m.writeSlot(sid, { k: 'follow', to: m.sid(pts[Math.floor(rnd() * pts.length)], a), by: 'drawing' });
    }
    // Check acyclicity invariant on every 500th step
    if (step % 500 === 0) {
      for (const s of m.slots.values()) {
        if (s.filler) assert.equal(m.reaches(m.deps(s.filler), s.id), false, `Cycle detected at ${s.id}`);
      }
      assert.equal(m.litLaser(), 0);
    }
  }
  const g = m.evaluateGlobal();
  assert.ok(g.values.size > 0);
}

testCalibrationAndRawPreservation();
testElementChoiceAndHeaderOverride();
testTwoVectorTriangulationAndCascade();
testRotatedWallPlasterCast120Deg();
testTiltedFloorAndCloudFolds();
testInvariantsFuzz20k();

// Also verify wall fit & angle confidence helpers
const wall = fitVerticalWallLine([
  { x: 0, y: 1000, weight: 1 },
  { x: 1000, y: 1000, weight: 1 },
  { x: 2000, y: 1000, weight: 1 },
]);
assert.ok(wall !== null && Math.abs(wall.dir[1]) < 1e-6);
assert.equal(shotAngleConfidence(0.05, false), 1.0);
assert.ok(shotAngleConfidence(0.5, false) < 0.7);

console.log('ALL_TS_V3_CORE_TESTS_AND_20K_FUZZ_PASSED');
