import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SurveyModel } from '../src/core/model.ts';
import {
  createLibraryBlock,
  stretchBlock,
  vectorFieldsForBlock,
} from '../src/app/blocks.ts';
import {
  runCheckMode,
  dismissGuessHighlight,
  acceptMeasurementConflict,
} from '../src/app/check_mode.ts';
import {
  buildOrderedPhotoList,
  resolveSyncConflict,
} from '../src/app/photos_and_sync.ts';

// 1. Library blocks & stretching
{
  const sq = createLibraryBlock('b1', 'sockets', 'wall1', [500, 300], {
    socketShape: 'square',
    socketCount: 1,
  });
  assert.equal(sq.width, 80);
  assert.equal(sq.height, 80);
  assert.equal(sq.depth, 10);
  assert.equal(sq.rules.tiltable, false);

  // Stretch to 3 sockets: 80 + 2*70 = 220
  stretchBlock(sq, 215, 80);
  assert.equal(sq.socketCount, 3);
  assert.equal(sq.width, 220);

  // Clamp at max 6 sockets: 80 + 5*70 = 430
  stretchBlock(sq, 999, 80);
  assert.equal(sq.socketCount, 6);
  assert.equal(sq.width, 430);

  // Circle vertical sockets
  const circ = createLibraryBlock('b2', 'sockets', 'wall1', [900, 300], {
    socketShape: 'circle',
    socketCount: 2,
    socketVertical: true,
  });
  assert.equal(circ.width, 50);
  assert.equal(circ.height, 120); // 50 + 70

  // rect_box (shield/hatch), gas, light_out, plumbing_1..3
  const box = createLibraryBlock('b3', 'rect_box', 'wall1', [100, 1200]);
  assert.equal(box.depth, 6);
  stretchBlock(box, 350, 450);
  assert.equal(box.width, 350);
  assert.equal(box.height, 450);

  const gasFloor = createLibraryBlock('b4', 'gas', 'wall1', [200, 0], { onFloor: true });
  assert.equal(gasFloor.height, 200);

  const light = createLibraryBlock('b5', 'light_out', 'wall1', [300, 2100]);
  stretchBlock(light, 500, 500);
  assert.equal(light.width, 100); // fixed

  const p1 = createLibraryBlock('b6', 'plumbing_1', 'wall1', [400, 500]);
  stretchBlock(p1, 120, 80);
  assert.equal(p1.width, 120);
  assert.equal(p1.height, 120); // proportionalOnly

  const p2 = createLibraryBlock('b7', 'plumbing_2', 'wall1', [500, 500]);
  stretchBlock(p2, 240, 120);
  assert.equal(p2.width, 240);
  assert.equal(p2.height, 60); // resizableH: false

  assert.deepEqual(vectorFieldsForBlock(sq, 'side'), {
    startLabel: 'to_start_x',
    endLabel: 'to_end_x',
  });
  assert.deepEqual(vectorFieldsForBlock(sq, 'bottom'), {
    startLabel: 'to_bottom_z',
    endLabel: 'to_top_z',
  });
}

// 2. Check mode: unbound lasers, tangled points, cold/hot checks & 2 reactions
{
  const m = new SurveyModel();
  const p1 = m.addPoint([0, 0, 0], ['x', 'y', 'z'], { laser: 0 });
  const p2 = m.addPoint([1000, 0, 0], ['x', 'y', 'z'], { laser: 0 });
  const p3 = m.addPoint([0, 1000, 0], ['x', 'y', 'z'], { laser: 0 });
  m.writeSlot(m.sid(p1, 'x'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(p1, 'y'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(p1, 'z'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(p2, 'x'), { k: 'primary', laser: 0, reading: 1000 });
  m.writeSlot(m.sid(p2, 'y'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(p2, 'z'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(p3, 'x'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(p3, 'y'), { k: 'primary', laser: 0, reading: 1000 });
  m.writeSlot(m.sid(p3, 'z'), { k: 'primary', laser: 0, reading: 0 });

  // Measurement conflict on p2.x (secondary header/primary reading 1015 vs first primary 1000)
  m.writeSlot(m.sid(p2, 'x'), { k: 'header', laser: 0, reading: 1015 });

  // Derived plane guess on a new point p4
  const p4 = m.addPoint([500, 500, 0], ['x', 'y', 'z'], { laser: 0 });
  m.writeSlot(m.sid(p4, 'x'), { k: 'primary', laser: 0, reading: 500 });
  m.writeSlot(m.sid(p4, 'y'), { k: 'primary', laser: 0, reading: 500 });
  m.slots.get(m.sid(p4, 'z'))!.filler = { k: 'plane', v: 0, ref: 'floor' };

  // Unbound laser 1 with only y & z filled -> missingColors should include 'blue' and 'horizon'
  const lid1 = m.addLaser({ x: 500, y: 500, angle: 0.3 });
  m.switchLaser(lid1);
  const s1 = m.addPoint([500, 500, 0], ['x', 'y', 'z'], { laser: lid1 });
  m.writeSlot(m.sid(s1, 'y'), { k: 'primary', laser: lid1, reading: 500 });
  m.writeSlot(m.sid(s1, 'z'), { k: 'primary', laser: lid1, reading: 10 });
  m.switchLaser(0);

  const rep = runCheckMode(m);
  assert.equal(rep.unboundLasers.length, 1);
  assert.equal(rep.unboundLasers[0].laserId, lid1);
  assert.ok(rep.unboundLasers[0].missingColors.includes('blue'));
  assert.ok(rep.unboundLasers[0].missingColors.includes('horizon'));

  assert.ok(rep.checks.some(c => c.point === p2 && c.axis === 'x' && c.temp === 'cold' && c.delta === 15));

  // Reaction 1: cannot dismiss a real measurement conflict
  assert.equal(dismissGuessHighlight(m, m.sid(p2, 'x')), false);
  // Reaction 1: CAN dismiss a derived guess
  assert.equal(dismissGuessHighlight(m, m.sid(p4, 'z')), true);
  assert.equal(m.slots.get(m.sid(p4, 'z'))!.acceptedCheck, true);

  // Reaction 2: accept measurement conflict without hiding checks
  assert.equal(acceptMeasurementConflict(m, m.sid(p2, 'x')), true);
  assert.equal(m.slots.get(m.sid(p2, 'x'))!.acceptedCheck, true);
  assert.equal(m.slots.get(m.sid(p2, 'x'))!.checks.length, 1);

  // Tangled cloud detection (3D non-coplanar pins with swapped sketch vs real)
  const m2 = new SurveyModel();
  const a = m2.addPoint([0, 0, 0], ['x', 'y', 'z']);
  const b = m2.addPoint([1000, 0, 0], ['x', 'y', 'z']);
  const c = m2.addPoint([0, 1000, 0], ['x', 'y', 'z']);
  const d = m2.addPoint([1000, 1000, 0], ['x', 'y', 'z']);
  const e = m2.addPoint([0, 0, 2000], ['x', 'y', 'z']);
  m2.writeSlot(m2.sid(a, 'x'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(a, 'y'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(a, 'z'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(b, 'x'), { k: 'primary', laser: 0, reading: 0 }); // swapped
  m2.writeSlot(m2.sid(b, 'y'), { k: 'primary', laser: 0, reading: 1000 });
  m2.writeSlot(m2.sid(b, 'z'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(c, 'x'), { k: 'primary', laser: 0, reading: 1000 });
  m2.writeSlot(m2.sid(c, 'y'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(c, 'z'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(d, 'x'), { k: 'primary', laser: 0, reading: 1000 });
  m2.writeSlot(m2.sid(d, 'y'), { k: 'primary', laser: 0, reading: 1000 });
  m2.writeSlot(m2.sid(d, 'z'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(e, 'x'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(e, 'y'), { k: 'primary', laser: 0, reading: 0 });
  m2.writeSlot(m2.sid(e, 'z'), { k: 'primary', laser: 0, reading: 2000 });
  const rep2 = runCheckMode(m2);
  assert.ok(rep2.tangledPoints.length > 0, 'Expected tangled point detection');
}

// 3. Photos & non-merging sync
{
  const photos = buildOrderedPhotoList([
    { originalName: 'IMG_01.JPG', scene: 'Kitchen' },
    { originalName: 'IMG_02.png', scene: 'Living Room' },
  ]);
  assert.equal(photos[0].filename, '001-Kitchen.JPG');
  assert.equal(photos[1].filename, '002-Living_Room.png');

  const same = resolveSyncConflict({ id: 'r1', version: 3, data: { a: 1 } }, { id: 'r1', version: 3, data: { a: 1 } });
  assert.equal(same.length, 1);

  const diff = resolveSyncConflict({ id: 'r1', version: 2, data: { a: 1 } }, { id: 'r1', version: 5, data: { a: 2 } });
  assert.equal(diff.length, 2);
  assert.equal(diff[0].version, 5);
  assert.equal(diff[1].version, 2);
  assert.equal(diff[1].label, 'копия с устройства');
}

// 4. i18n & PWA manifest sanity check
{
  const root = process.cwd();
  const en = JSON.parse(fs.readFileSync(path.join(root, 'i18n/en.json'), 'utf8'));
  const ru = JSON.parse(fs.readFileSync(path.join(root, 'i18n/ru.json'), 'utf8'));
  assert.ok(Object.keys(en).length > 0);
  assert.ok(Object.keys(ru).length > 0);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));
  assert.ok(manifest.name);
  assert.ok(fs.existsSync(path.join(root, 'public/sw.js')));
}

console.log('ALL_STEP4_FINAL_TESTS_PASSED');
