// Сценарий 04 (research/002-scenarios/04-heights.md), собранный в ядре. Используется тестами высот и DXF.
import { Doc } from '../../src/core/doc.ts';

export const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000, fallbackHorizon: 1100, wallHeight: 2900 };
export function buildScenario04() {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 1200 }, { x: 0, y: 0 }, { x: 1800, y: 0 }, { x: 1800, y: 1200 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  // 2. Пол: три замера «горизонт → пол»: у лазера 1100, у правого ближнего 1108, у левого ближнего 1095
  const floorNear = d.addFloorMarker({ x: 50, y: 50 });
  const floorRight = d.addFloorMarker({ x: 1750, y: 50 });
  const floorLeft = d.addFloorMarker({ x: 50, y: 450 });
  d.setCell({ point: floorNear.pointIds[0]!, axis: 'h' }, 1100);
  d.setCell({ point: floorRight.pointIds[0]!, axis: 'h' }, 1108);
  d.setCell({ point: floorLeft.pointIds[0]!, axis: 'h' }, 1095);
  // вертикали фронтальной стены из сценария 03: синие числа, высоты от поля
  const front = [100, 900, 1700].map((g, i) => {
    const m = d.addPointMarker({ x: g, y: 0 }, 'blue');
    d.makeVertical(m.id);
    m.pointIds.forEach((pid, j) => d.setCell({ point: pid, axis: 'b' }, 40 + i + j));
    return m;
  });
  // 3. Линия 900: по точке-щупу на каждой вертикали, высоту даёт линия, вводится только глубина
  const line900 = [100, 900, 1700].map((g, i) => {
    const pid = d.addPointToMarker(front[i]!.id, 900, ['b']);
    d.placeOnHeightLine(pid, 900);
    d.setCell({ point: pid, axis: 'b' }, 43);
    return pid;
  });
  // 4. Потолок: дальномер на полу у середины фронтальной стены, выстрел вверх 2712
  const ceil = d.addMarker({ x: 900, y: 0 }, ['h'], 2700);
  d.model.setOwn(ceil.pointIds[0]!, 'h', 2712, 'under');
  return { d, floorNear, floorRight, floorLeft, front, line900, ceil };
}

