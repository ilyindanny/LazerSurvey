import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SurveyModel } from '../src/core/model.ts';
import { ToolNormalizer } from '../src/core/calibrate.ts';
import { exportDxf } from '../src/core/dxf.ts';
import type { SceneObject } from '../src/core/dxf.ts';
import { exportSurveyJson } from '../src/core/export_json.ts';
import { exportApartmentZip } from '../src/core/zip.ts';

function testDxfLinesLayersAndUserFrame() {
  const m = new SurveyModel();
  const norm = new ToolNormalizer();

  // Wall from P1 (primary K1) to P2 (vector K2), plus P3 (unmeasured X -> cloud -> ИЛЛЮСТРАЦИЯ)
  const p1 = m.addPoint([0, 1000, 0], ['x', 'y', 'z']);
  m.writeSlot(m.sid(p1, 'x'), { k: 'primary', laser: 0, reading: 0 });
  m.writeSlot(m.sid(p1, 'y'), { k: 'primary', laser: 0, reading: 1000 });
  m.writeSlot(m.sid(p1, 'z'), { k: 'primary', laser: 0, reading: 0 });

  const p2 = m.addPoint([2000, 1000, 0], ['x', 'y', 'z']);
  const sh = m.addShot(p1, p2, 'x', true, 1);
  m.shots.get(sh)!.length = 2000;
  m.writeSlot(m.sid(p2, 'x'), { k: 'shot', shot: sh });
  m.writeSlot(m.sid(p2, 'y'), { k: 'primary', laser: 0, reading: 1000 });
  m.writeSlot(m.sid(p2, 'z'), { k: 'primary', laser: 0, reading: 0 });

  // P3 has only Y and Z measured; X comes from cloud => layer ИЛЛЮСТРАЦИЯ
  const p3 = m.addPoint([1000, 1000, 900], ['y', 'z']);
  m.writeSlot(m.sid(p3, 'y'), { k: 'primary', laser: 0, reading: 1000 });
  m.writeSlot(m.sid(p3, 'z'), { k: 'primary', laser: 0, reading: 900 });

  // P4 on same wall and same height 900 as P3 (for connectHorizontal test)
  const p4 = m.addPoint([1500, 1000, 900], ['x', 'y', 'z']);
  m.writeSlot(m.sid(p4, 'x'), { k: 'primary', laser: 0, reading: 1500 });
  m.writeSlot(m.sid(p4, 'y'), { k: 'primary', laser: 0, reading: 1000 });
  m.writeSlot(m.sid(p4, 'z'), { k: 'primary', laser: 0, reading: 900 });

  // P5 has empty request -> must be skipped in DXF!
  const p5 = m.addPoint([500, 500, 0], ['x']);

  // Unbound laser L1 point -> must be skipped in DXF!
  const l1 = m.addLaser({ x: 500, y: 500, angle: 0.4 });
  const p6 = m.addPoint([600, 600, 0], ['y'], { laser: l1 });
  m.switchLaser(l1);
  m.writeSlot(m.sid(p6, 'y'), { k: 'primary', laser: l1, reading: 100 });
  m.switchLaser(0);

  const objects: SceneObject[] = [
    { id: 'W1', kind: 'wall', pts: [p1, p3, p4, p2], height: 2700 },
    { id: 'C1', kind: 'cut', pts: [p1, p2, p4, p3] }, // U-shape opening (3 segments)
  ];

  const dxf = exportDxf(m, objects, { userFace: [p1, p2], connectHorizontal: true });
  assert.equal(dxf.points.length, 4);
  assert.equal(dxf.skipped.length, 2);
  assert.ok(dxf.skipped.some(s => s.point === p5 && s.why === 'пустой запрос'));
  assert.ok(dxf.skipped.some(s => s.point === p6 && s.why === 'лазер не привязан'));

  // Check userFrame shifted P1=(0,1000) to (0,0) and P2=(2000,1000) to (2000,0)
  const dp1 = dxf.points.find(p => p.point === p1)!;
  const dp2 = dxf.points.find(p => p.point === p2)!;
  assert.ok(Math.abs(dp1.x) < 1e-6 && Math.abs(dp1.y) < 1e-6);
  assert.ok(Math.abs(dp2.x - 2000) < 1e-6 && Math.abs(dp2.y) < 1e-6);
  assert.equal(dp1.layer, 'ИЗМЕРЕНО_К1');
  assert.equal(dp2.layer, 'ИЗМЕРЕНО_К2');

  // Verify LINE entities exist and edge P1-P3 falls into weakest layer ИЛЛЮСТРАЦИЯ
  assert.ok(dxf.lines.length >= 6);
  assert.ok(dxf.lines.some(l => l.layer === 'ИЛЛЮСТРАЦИЯ'));
  assert.ok(dxf.text.includes('\nLINE\n'));
  assert.ok(dxf.text.includes('\nPOINT\n'));

  // JSON export keeps raw laser coords + userFrame
  const json = exportSurveyJson(m, {
    normalizer: norm,
    objects,
    userFace: [p1, p2],
    notes: ['Note 1'],
    photos: [{ index: '001', filename: 'IMG_001.jpg', scene: 'Kitchen' }],
  });
  assert.equal(json.format, 'laser-survey/1');
  assert.equal(json.units, 'mm');
  assert.ok(json.userFrame !== null);
  const jp1 = json.points.find(p => p.id === p1)!;
  assert.equal(jp1.axes.y.value, 1000); // Raw laser coordinate preserved!

  // ZIP export
  const zipBytes = exportApartmentZip('Apt_12', [{ name: 'Kitchen', json, dxfText: dxf.text }]);
  fs.writeFileSync('/tmp/test_apt_v3.zip', zipBytes);
  assert.ok(zipBytes.length > 200);
}

testDxfLinesLayersAndUserFrame();
console.log('ALL_EXPORT_V3_TESTS_PASSED');
