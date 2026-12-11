import assert from 'node:assert/strict';
import { SurveyModel } from '../src/core/model.ts';
import { stickCubeToTwistedSurface, tessellateArc, twistedSurfaceDepth } from '../src/core/rigid.ts';
import { createCamera, enter3D, enterOrthoFace, exitOrthoTo3D, isWallFrontFacing, projectPoint } from '../src/app/camera.ts';
import { findSnap } from '../src/app/snap.ts';
import { buildRenderList, castLaserBeam } from '../src/ui/render.ts';
import { nextRequestedSlot } from '../src/ui/panel.ts';

function testTwistedPlaneFittingAndArcs() {
  // Twisted quad under stairs: depth shifts [0, 10, 20, 30]
  const quad = { x0: 0, x1: 1000, z0: 0, z1: 1000, d00: 0, d10: 10, d11: 30, d01: 20 };
  const cube = [
    [200, -100, 200], [600, -100, 200], [600, -100, 600], [200, -100, 600],
    [200, 200, 200], [600, 200, 200], [600, 200, 600], [200, 200, 600],
  ] as [number, number, number][];
  const fit = stickCubeToTwistedSurface(cube, [0, 1, 2, 3], quad);
  // All 4 base corners must have 0.000 mm gap from twisted surface!
  for (const idx of [0, 1, 2, 3]) {
    const p = fit.pts[idx];
    const surfY = twistedSurfaceDepth(quad, p[0], p[2]);
    assert.ok(Math.abs(p[1] - surfY) < 1e-4, `Corner ${idx} gap ${p[1] - surfY}`);
  }
  assert.ok(fit.contacts.length >= 2);

  // Arc tessellation: even number of flat segments
  const arcPts = tessellateArc([0, 0], [1000, 0], 200, 150);
  assert.equal((arcPts.length - 1) % 2, 0);
  assert.ok(arcPts.length >= 5);
}

function testCameraMemoryAndBackfaceCulling() {
  const cam = createCamera();
  enter3D(cam);
  cam.yaw = 0.75;
  cam.pitch = 0.42;
  enterOrthoFace(cam, [0, -1, 0]);
  assert.equal(cam.mode, 'ortho');
  exitOrthoTo3D(cam);
  assert.equal(cam.mode, '3d');
  assert.ok(Math.abs(cam.yaw - 0.75) < 1e-9);
  assert.ok(Math.abs(cam.pitch - 0.42) < 1e-9);

  // Wall (0,0)->(1000,0): right-hand side is (0, -1). Camera at yaw=0 looks from (0, -1) toward +Y => front-facing!
  cam.yaw = 0;
  assert.equal(isWallFrontFacing(cam, [0, 0], [1000, 0]), true);
  // Looking from behind (+Y toward -Y, yaw=PI): back-facing => hidden!
  cam.yaw = Math.PI;
  assert.equal(isWallFrontFacing(cam, [0, 0], [1000, 0]), false);
}

function testUnifiedSnapAndCrosshair() {
  const cam = createCamera();
  const w = 1000, h = 800;
  const p1 = { id: 'P1', pos: [1000, 1000, 0] as [number, number, number] };
  const p2 = { id: 'P2', pos: [1500, 1400, 0] as [number, number, number] };
  // Cursor near intersection of P1.x (1000) and P2.y (1400)
  const spTarget = projectPoint(cam, [1000, 1400, 0], w, h);
  const res = findSnap([spTarget.x + 3, spTarget.y - 2], [1015, 1390, 0], cam, w, h, {
    points: [p1, p2],
    heightLevels: [130, 900, 1500, 2700],
    radiusPx: 16,
  });
  assert.equal(res.isCrosshair, true);
  assert.equal(res.pos[0], 1000);
  assert.equal(res.pos[1], 1400);
}

function testLaserRayShadowAndRenderIcons() {
  const hit = castLaserBeam([0, 0], [1, 0], 5000, [
    { id: 'boxWall', a: [600, -200], b: [600, 200] },
    { id: 'farWall', a: [2000, -1000], b: [2000, 1000] },
  ]);
  assert.equal(hit.hitWallId, 'boxWall');
  assert.ok(Math.abs(hit.end[0] - 600) < 1e-6);

  const cam = createCamera();
  enter3D(cam);
  const dl = buildRenderList(
    cam,
    1000,
    800,
    [{ id: 'W1', a: [0, 0], b: [2000, 0] }],
    [{ id: 'P1', pos: [500, 0, 1500], reqX: true, reqY: true, reqZ: true, filledX: false, filledY: false, filledZ: false, horizonZ: 1100 }],
    { x: 0, y: -500, z: 1100, angle: 0 }
  );
  assert.equal(dl.pointIcons[0].circleMode, 'split');
  assert.equal(dl.pointIcons[0].triangleUp, true);
  assert.equal(dl.laserLanterns.length, 3);
}

function testEnterKeyVerticalTraversal() {
  const m = new SurveyModel();
  const pLow = m.addPoint([0, 0, 130], ['y']);
  const pMid = m.addPoint([0, 0, 900], ['y']);
  const pTop = m.addPoint([0, 0, 2700], ['y']);
  // Fill middle point already -> Enter should skip pMid!
  m.writeSlot(m.sid(pMid, 'y'), { k: 'primary', laser: 0, reading: 1000 });

  const first = nextRequestedSlot(m, [[pLow, pMid, pTop]], null, true);
  assert.deepEqual(first, { pointId: pLow, axis: 'y' });
  const second = nextRequestedSlot(m, [[pLow, pMid, pTop]], first, true);
  assert.deepEqual(second, { pointId: pTop, axis: 'y' });
}

testTwistedPlaneFittingAndArcs();
testCameraMemoryAndBackfaceCulling();
testUnifiedSnapAndCrosshair();
testLaserRayShadowAndRenderIcons();
testEnterKeyVerticalTraversal();

console.log('ALL_STEP3_UI_AND_3D_CHECKS_PASSED');
