import type { V2, V3 } from './types.ts';

export type ViewMode = 'top' | 'ortho' | '3d';

export interface CameraState {
  mode: ViewMode;
  target: V3;
  yaw: number;   // radians around Z
  pitch: number; // radians from horizon (pi/2 = top-down)
  zoom: number;  // px per mm
  saved3D: { yaw: number; pitch: number; target: V3; zoom: number } | null;
  orthoNormal: V3 | null;
}

export function createCamera(): CameraState {
  return {
    mode: 'top',
    target: [1000, 1000, 1000],
    yaw: 0,
    pitch: Math.PI / 2,
    zoom: 0.2,
    saved3D: null,
    orthoNormal: null,
  };
}

export function enter3D(cam: CameraState): void {
  if (cam.mode === '3d') return;
  if (cam.saved3D) {
    cam.yaw = cam.saved3D.yaw;
    cam.pitch = cam.saved3D.pitch;
    cam.target = [...cam.saved3D.target] as V3;
    cam.zoom = cam.saved3D.zoom;
  } else {
    cam.yaw = -0.6;
    cam.pitch = 0.55;
  }
  cam.mode = '3d';
  cam.orthoNormal = null;
}

export function enterOrthoFace(cam: CameraState, faceNormal: V3): void {
  if (cam.mode === '3d') {
    cam.saved3D = { yaw: cam.yaw, pitch: cam.pitch, target: [...cam.target] as V3, zoom: cam.zoom };
  }
  cam.mode = 'ortho';
  cam.orthoNormal = [...faceNormal] as V3;
  const lenXY = Math.hypot(faceNormal[0], faceNormal[1]);
  if (lenXY < 1e-4) {
    cam.pitch = faceNormal[2] >= 0 ? Math.PI / 2 : -Math.PI / 2;
  } else {
    cam.yaw = Math.atan2(faceNormal[1], faceNormal[0]) - Math.PI / 2;
    cam.pitch = Math.atan2(faceNormal[2], lenXY);
  }
}

export function exitOrthoTo3D(cam: CameraState): void {
  if (cam.mode === 'ortho' && cam.saved3D) {
    enter3D(cam);
  }
}

export function projectPoint(cam: CameraState, p: V3, w: number, h: number): { x: number; y: number; depth: number } {
  const dx = p[0] - cam.target[0];
  const dy = p[1] - cam.target[1];
  const dz = p[2] - cam.target[2];
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);

  const rx = cy * dx - sy * dy;
  const ry = sy * dx + cy * dy;
  const rz = dz;

  const screenX = w / 2 + rx * cam.zoom;
  const screenY = h / 2 - (cp * rz - sp * ry) * cam.zoom;
  const depth = sp * rz + cp * ry;
  return { x: screenX, y: screenY, depth };
}

/**
 * Right-hand side of wall direction (a -> b) is the front face.
 * In 3D mode, back-facing walls are auto-hidden unless showBack is enabled.
 */
export function isWallFrontFacing(cam: CameraState, a: V2, b: V2): boolean {
  if (cam.mode !== '3d') return true;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return true;
  // Right-side normal of (dx, dy) is (dy, -dx)
  const nx = dy / len;
  const ny = -dx / len;
  // View vector from scene toward camera in XY plane:
  const vx = Math.sin(cam.yaw);
  const vy = -Math.cos(cam.yaw);
  return nx * vx + ny * vy >= -0.05;
}
