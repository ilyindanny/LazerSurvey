export type Axis = 'x' | 'y' | 'z';
export type V2 = [number, number];
export type V3 = [number, number, number];

export type Origin = 'primary' | 'vector' | 'header' | 'plane' | 'follow' | 'cloud';

export type Filler = (
  | { k: 'primary'; laser: number; reading: number; fromFloor?: boolean }
  | { k: 'header'; laser: number; reading: number }
  | { k: 'typed'; value: number }
  | { k: 'shot'; shot: string }
  | { k: 'triangulate'; shotA: string; shotB: string }
  | { k: 'heightFromFloor'; reading: number }
  | { k: 'follow'; to: string; by: 'shot' | 'drawing' }
  | { k: 'plane'; marks: string[]; at: [string, string] }
  | { k: 'cloud' }
) & { pending?: true };

export interface Res {
  value: number | null;
  steps: number | null;
  origin: Origin | null;
  confidence: number; // 0..1 geometric reliability score
}

export interface Point {
  id: string;
  laser: number;
  sketch: V3;
  guide?: boolean;
  madeBy?: string;      // shot id that spawned this point
  satelliteOf?: string; // point id if attached as a satellite
}

export interface Slot {
  id: string;
  point: string;
  axis: Axis;
  request: boolean;
  filler: Filler | null;
  checks: Filler[];
  acceptedCheck?: boolean; // "saw, rechecked, accept as is"
}

export interface Shot {
  id: string;
  from: string;
  to: string;
  axis: Axis;
  length: number | null;
  delta: 1 | -1;
  ortho: boolean;
  laser: number;
}

export interface LaserAnchor {
  slot: string;
  reading: number;
}

export interface Laser {
  id: number;
  lit: boolean;
  exact: boolean;
  sketchPose: { x: number; y: number; angle: number };
  anchors: LaserAnchor[];
  binding: number[];
}

export interface Frame {
  theta: number;
  K: [number | null, number | null, number | null];
  determined: boolean;
  worstStep: number;
}

export interface CheckDelta {
  slot: string;
  point: string;
  axis: Axis;
  delta: number;
  temp: 'cold' | 'hot';
  accepted: boolean;
}

export interface LaserTilt {
  dev: number;
  at: number;
}

export interface LaserRise {
  rise: number;
  at: number;
}

export interface CalibrationProfile {
  laserPlanX?: LaserTilt;
  laserPlanY?: LaserTilt;
  laserBlueRise?: LaserRise;
  laserGreenRise?: LaserRise;
  distoZero?: number;
  distoDomePpm?: number;
  tapeZero?: number;
  tapeScalePpm?: number;
}
