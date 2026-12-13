import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultTheta, fromLaser, nearestOnWalls, snapAngle, snapOrtho, toLaser } from '../src/core/plan.ts';
import type { Laser, Wall } from '../src/core/plan.ts';

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('лазер без поворота: g вправо, b вниз', () => {
  const l: Laser = { x: 100, y: 200, theta: 0 };
  assert.deepEqual(toLaser(l, { x: 350, y: 260 }), { g: 250, b: 60 });
});

test('перевод в систему лазера и обратно', () => {
  const l: Laser = { x: 10, y: -20, theta: 0.3 };
  const p = fromLaser(l, 123, 456);
  const back = toLaser(l, p);
  close(back.g, 123);
  close(back.b, 456);
});

test('стена прилипает к ортогонали в пороге и не прилипает вне него', () => {
  const a = { x: 0, y: 0 };
  const s = snapOrtho(a, { x: 1000, y: 30 }, 5); // ~1.7°
  assert.equal(Math.round(s.y), 0);
  assert.ok(Math.abs(s.x - 1000) < 1);
  const n = snapOrtho(a, { x: 1000, y: 300 }, 5); // ~16.7°
  assert.deepEqual(n, { x: 1000, y: 300 });
  const v = snapOrtho(a, { x: -20, y: 900 }, 5);
  assert.equal(Math.round(v.x), 0);
});

test('точка на стене: ближайшая на звене, вне порога нет', () => {
  const walls: Wall[] = [{ id: 'W', pts: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] }];
  const hit = nearestOnWalls(walls, { x: 400, y: 30 }, 50)!;
  assert.deepEqual(hit.point, { x: 400, y: 0 });
  assert.equal(nearestOnWalls(walls, { x: 400, y: 300 }, 50), null);
  assert.deepEqual(nearestOnWalls(walls, { x: 2000, y: 10 }, 5000)!.point, { x: 1000, y: 0 });
});

test('поворот лазера прилипает к стенам и их перпендикулярам', () => {
  const tilt = 10 * Math.PI / 180;
  const walls: Wall[] = [{ id: 'W', pts: [{ x: 0, y: 0 }, { x: Math.cos(tilt) * 1000, y: Math.sin(tilt) * 1000 }] }];
  close(snapAngle(11 * Math.PI / 180, walls, 5), tilt);
  close(snapAngle((10 + 90 - 2) * Math.PI / 180, walls, 5), (10 + 90) * Math.PI / 180);
  close(snapAngle(50 * Math.PI / 180, walls, 5), 50 * Math.PI / 180); // вне порога
  close(defaultTheta(walls, { x: 300, y: 20 }), tilt);
});
