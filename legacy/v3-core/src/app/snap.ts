import type { V2, V3 } from '../core/types.ts';
import type { CameraState } from './camera.ts';
import { projectPoint } from './camera.ts';

export interface SnapGuide {
  kind: 'axis' | 'height' | 'wall' | 'perp';
  a: V3;
  b: V3;
  axis?: 'x' | 'y' | 'z';
}

export interface SnapResult {
  pos: V3;
  guides: SnapGuide[];
  isCrosshair: boolean;
  snappedToPoint?: string;
}

/**
 * Unified snapping across architecture & measurement modes.
 * Crosshair (2 guides) > single guide > grid/free cursor, using pixel radius from config.
 */
export function findSnap(
  cursorScreen: V2,
  cursorWorld: V3,
  cam: CameraState,
  w: number,
  h: number,
  opts: {
    points: { id: string; pos: V3 }[];
    heightLevels: number[];
    radiusPx: number;
    gridStepMm?: number;
  }
): SnapResult {
  const bestX: { dist: number; val: number; guide: SnapGuide }[] = [];
  const bestY: { dist: number; val: number; guide: SnapGuide }[] = [];
  const bestZ: { dist: number; val: number; guide: SnapGuide }[] = [];

  for (const pt of opts.points) {
    const sp = projectPoint(cam, pt.pos, w, h);
    const dPt = Math.hypot(sp.x - cursorScreen[0], sp.y - cursorScreen[1]);
    if (dPt <= opts.radiusPx) {
      return {
        pos: [...pt.pos] as V3,
        guides: [
          { kind: 'axis', a: [pt.pos[0], pt.pos[1] - 2000, pt.pos[2]], b: [pt.pos[0], pt.pos[1] + 2000, pt.pos[2]], axis: 'x' },
          { kind: 'axis', a: [pt.pos[0] - 2000, pt.pos[1], pt.pos[2]], b: [pt.pos[0] + 2000, pt.pos[1], pt.pos[2]], axis: 'y' },
        ],
        isCrosshair: true,
        snappedToPoint: pt.id,
      };
    }

    const pxX = Math.abs(projectPoint(cam, [pt.pos[0], cursorWorld[1], cursorWorld[2]], w, h).x - cursorScreen[0]);
    if (pxX <= opts.radiusPx) {
      bestX.push({
        dist: pxX,
        val: pt.pos[0],
        guide: { kind: 'axis', a: pt.pos, b: [pt.pos[0], cursorWorld[1], cursorWorld[2]], axis: 'x' },
      });
    }
    const pxY = Math.abs(projectPoint(cam, [cursorWorld[0], pt.pos[1], cursorWorld[2]], w, h).y - cursorScreen[1]);
    if (pxY <= opts.radiusPx) {
      bestY.push({
        dist: pxY,
        val: pt.pos[1],
        guide: { kind: 'axis', a: pt.pos, b: [cursorWorld[0], pt.pos[1], cursorWorld[2]], axis: 'y' },
      });
    }
  }

  if (cam.mode !== 'top') {
    for (const zVal of opts.heightLevels) {
      const pxZ = Math.abs(projectPoint(cam, [cursorWorld[0], cursorWorld[1], zVal], w, h).y - cursorScreen[1]);
      if (pxZ <= opts.radiusPx) {
        bestZ.push({
          dist: pxZ,
          val: zVal,
          guide: { kind: 'height', a: [cursorWorld[0] - 2000, cursorWorld[1], zVal], b: [cursorWorld[0] + 2000, cursorWorld[1], zVal], axis: 'z' },
        });
      }
    }
  }

  bestX.sort((a, b) => a.dist - b.dist);
  bestY.sort((a, b) => a.dist - b.dist);
  bestZ.sort((a, b) => a.dist - b.dist);

  const out: V3 = [...cursorWorld] as V3;
  const guides: SnapGuide[] = [];
  if (bestX.length) { out[0] = bestX[0].val; guides.push(bestX[0].guide); }
  if (bestY.length) { out[1] = bestY[0].val; guides.push(bestY[0].guide); }
  if (bestZ.length) { out[2] = bestZ[0].val; guides.push(bestZ[0].guide); }

  if (!guides.length && opts.gridStepMm && opts.gridStepMm > 0) {
    const g = opts.gridStepMm;
    out[0] = Math.round(out[0] / g) * g;
    out[1] = Math.round(out[1] / g) * g;
  }

  return { pos: out, guides, isCrosshair: guides.length >= 2 };
}
