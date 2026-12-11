import type { Axis, V2, V3 } from '../core/types.ts';
import type { CameraState } from '../app/camera.ts';
import { isWallFrontFacing, projectPoint } from '../app/camera.ts';

export interface RayHit {
  point: V3;
  dist: number;
  occludedBy?: string;
}

/**
 * Ray-cast laser beam in 2D/3D against walls/boxes so shadows behind obstacles are visible.
 */
export function castLaserBeam(
  origin: V2,
  dir: V2,
  maxLen: number,
  walls: { id: string; a: V2; b: V2 }[]
): { end: V2; hitWallId: string | null } {
  let bestT = maxLen;
  let hitWallId: string | null = null;
  const dLen = Math.hypot(dir[0], dir[1]) || 1;
  const dx = dir[0] / dLen;
  const dy = dir[1] / dLen;

  for (const w of walls) {
    const sx = w.b[0] - w.a[0];
    const sy = w.b[1] - w.a[1];
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-8) continue;
    const qpx = w.a[0] - origin[0];
    const qpy = w.a[1] - origin[1];
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * dy - qpy * dx) / denom;
    if (t > 1e-3 && t < bestT && u >= 0 && u <= 1) {
      bestT = t;
      hitWallId = w.id;
    }
  }
  return { end: [origin[0] + dx * bestT, origin[1] + dy * bestT], hitWallId };
}

export interface PointVisualSpec {
  id: string;
  pos: V3;
  reqX: boolean;
  reqY: boolean;
  reqZ: boolean;
  filledX: boolean;
  filledY: boolean;
  filledZ: boolean;
  horizonZ: number;
}

export interface RenderDrawList {
  visibleWalls: string[];
  pointIcons: {
    id: string;
    screen: V2;
    circleMode: 'none' | 'blue' | 'green' | 'split';
    triangleUp: boolean;
  }[];
  laserLanterns: { axis: 'blue' | 'green' | 'horizon'; pos: V3 }[];
}

/**
 * Computes deterministic draw primitives for Canvas 2D renderer (testable in headless Node).
 */
export function buildRenderList(
  cam: CameraState,
  w: number,
  h: number,
  walls: { id: string; a: V2; b: V2 }[],
  points: PointVisualSpec[],
  laserPose: { x: number; y: number; z: number; angle: number }
): RenderDrawList {
  const visibleWalls = walls.filter(wl => isWallFrontFacing(cam, wl.a, wl.b)).map(wl => wl.id);

  const pointIcons = points.map(pt => {
    const sp = projectPoint(cam, pt.pos, w, h);
    let circleMode: 'none' | 'blue' | 'green' | 'split' = 'none';
    if (pt.reqX && pt.reqY) circleMode = 'split';
    else if (pt.reqX) circleMode = 'green';
    else if (pt.reqY) circleMode = 'blue';
    return {
      id: pt.id,
      screen: [sp.x, sp.y] as V2,
      circleMode,
      // Above horizon => pyramid pointing up; below/at horizon => pointing down
      triangleUp: pt.pos[2] > pt.horizonZ,
    };
  });

  // Laser easter egg: 120x60x120 body with 10mm protruding colored lanterns
  const c = Math.cos(laserPose.angle);
  const s = Math.sin(laserPose.angle);
  const rot = (lx: number, ly: number, lz: number): V3 => [
    laserPose.x + c * lx - s * ly,
    laserPose.y + s * lx + c * ly,
    laserPose.z + lz,
  ];
  const laserLanterns: { axis: 'blue' | 'green' | 'horizon'; pos: V3 }[] = [
    { axis: 'blue', pos: rot(0, 40, 60) },
    { axis: 'green', pos: rot(70, 0, 60) },
    { axis: 'horizon', pos: rot(0, 0, 130) },
  ];

  return { visibleWalls, pointIcons, laserLanterns };
}
