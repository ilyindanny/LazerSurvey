// DXF сценария 04 лежит в репозитории как образец: tests/fixtures/scenario04.dxf.
// Обновить образец после намеренного изменения выгрузки: UPDATE_FIXTURE=1 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { exportDxf } from '../src/core/dxf.ts';
import { buildScenario04 } from './fixtures/scenario04.ts';

const FILE = new URL('./fixtures/scenario04.dxf', import.meta.url);

interface Ent { type: string; layer: string; x: number; y: number; z: number; text?: string }

/** Разбор пар «код — значение» R12: нас интересуют POINT, LINE (первая вершина) и TEXT. */
function parse(text: string): Ent[] {
  const lines = text.split('\n');
  const out: Ent[] = [];
  let cur: Ent | null = null;
  let inEntities = false;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]), val = lines[i + 1]!;
    if (code === 2 && val === 'ENTITIES') inEntities = true;
    if (code === 0 && cur) { out.push(cur); cur = null; }
    if (code === 0 && inEntities && ['POINT', 'LINE', 'TEXT'].includes(val)) cur = { type: val, layer: '', x: 0, y: 0, z: 0 };
    else if (cur) {
      if (code === 8) cur.layer = val;
      if (code === 10) cur.x = Number(val);
      if (code === 20) cur.y = Number(val);
      if (code === 30) cur.z = Number(val);
      if (code === 1) cur.text = val;
    }
  }
  return out;
}

const ents = () => parse(readFileSync(FILE, 'utf8'));

test('образец scenario04.dxf совпадает с тем, что выгружает ядро', () => {
  const { d } = buildScenario04();
  const fresh = exportDxf(d).text;
  if (process.env.UPDATE_FIXTURE) writeFileSync(FILE, fresh);
  assert.equal(readFileSync(FILE, 'utf8'), fresh);
});

test('в образце: точки линии 900 имеют Z = 900, потолочная точка — пол под ней + 2712', () => {
  const { d, line900, ceil } = buildScenario04();
  const byLabel = new Map<string, Ent>();
  const pts = ents().filter(e => e.type === 'POINT' && e.layer === 'POINTS');
  const labels = ents().filter(e => e.type === 'TEXT' && e.layer === 'LABELS');
  for (const t of labels) {
    // подпись стоит рядом с точкой: сдвиг +20, +20 по X и Y
    const p = pts.find(q => Math.abs(q.x + 20 - t.x) < 1e-3 && Math.abs(q.y + 20 - t.y) < 1e-3 && Math.abs(q.z - t.z) < 1e-3);
    if (p && t.text) byLabel.set(t.text, p);
  }
  for (const pid of line900) assert.equal(byLabel.get(pid)!.z, 900, `Z ${pid}`);
  const info = d.model.heightsInfo();
  const cp = d.model.points.get(ceil.pointIds[0]!)!;
  const expected = info.floorH(cp.sketch[0], cp.sketch[1]) + 2712;
  assert.ok(Math.abs(byLabel.get(ceil.pointIds[0]!)!.z - expected) < 0.001, `потолок ${byLabel.get(ceil.pointIds[0]!)!.z} ≈ ${expected}`);
  // остальные точки между полом и потолком
  const ceilZ = byLabel.get(ceil.pointIds[0]!)!.z;
  for (const p of pts) assert.ok(p.z > -50 && p.z < ceilZ + 50, `Z ${p.z} между полом и потолком`);
});

test('в образце: стены — линия пола по замерам и верх на 2900, замеры пола в Z = 0 / −8 / +5', () => {
  const { floorNear, floorRight, floorLeft } = buildScenario04();
  const lines = ents().filter(e => e.type === 'LINE' && e.layer === 'WALLS');
  assert.equal(lines.length, 6);
  assert.equal(lines.filter(l => l.z === 2900).length, 3, 'верх стен на заготовленной высоте');
  assert.ok(lines.filter(l => l.z !== 2900).every(l => Math.abs(l.z) < 20), 'линия пола около нуля, по поверхности замеров');
  const e = ents();
  const zOf = (pid: string) => {
    const t = e.find(x => x.type === 'TEXT' && x.text === pid)!;
    return e.find(q => q.type === 'POINT' && Math.abs(q.x + 20 - t.x) < 1e-3 && Math.abs(q.y + 20 - t.y) < 1e-3)!.z;
  };
  assert.equal(zOf(floorNear.pointIds[0]!), 0);
  assert.ok(Math.abs(zOf(floorRight.pointIds[0]!) + 8) < 1e-6);
  assert.ok(Math.abs(zOf(floorLeft.pointIds[0]!) - 5) < 1e-6);
});
