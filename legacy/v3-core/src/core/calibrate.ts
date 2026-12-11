import type { CalibrationProfile } from './types.ts';

export function calibrateLaserPlan(raw: number, height: number, dev: number, atHeight: number): number {
  if (!atHeight) return raw;
  return raw - (dev * height) / atHeight;
}

export function calibrateLaserHeight(
  raw: number,
  x: number,
  y: number,
  blue?: { rise: number; at: number },
  green?: { rise: number; at: number }
): number {
  const bx = blue && blue.at ? (blue.rise * x) / blue.at : 0;
  const gy = green && green.at ? (green.rise * y) / green.at : 0;
  return raw - bx - gy;
}

export function calibrateDisto(raw: number, zeroOff = 0, domePpm = 0): number {
  return raw + zeroOff + raw * domePpm * 1e-6;
}

export function calibrateTape(raw: number, zeroOff = 0, scalePpm = 0): number {
  return raw + zeroOff + raw * scalePpm * 1e-6;
}

export interface RawRecord {
  key: string;
  tool: 'tape' | 'disto';
  raw: number;
  calibrated: number;
  uncompensated?: boolean;
}

export class ToolNormalizer {
  raws = new Map<string, RawRecord>();
  profiles = new Map<number, CalibrationProfile>();

  setProfile(laserId: number, profile: CalibrationProfile): void {
    this.profiles.set(laserId, profile);
  }

  normalizeTape(
    key: string,
    laserId: number,
    raw: number,
    axis: 'x' | 'y' | 'z',
    coords: { x: number | null; y: number | null; z: number | null }
  ): { value: number; uncompensated: boolean } {
    const prof = this.profiles.get(laserId);
    if (!prof) {
      this.raws.set(key, { key, tool: 'tape', raw, calibrated: raw });
      return { value: raw, uncompensated: false };
    }
    let val = calibrateTape(raw, prof.tapeZero ?? 0, prof.tapeScalePpm ?? 0);
    let uncompensated = false;
    if (axis === 'z') {
      if (coords.x !== null && coords.y !== null) {
        val = calibrateLaserHeight(val, coords.x, coords.y, prof.laserBlueRise, prof.laserGreenRise);
      } else if (prof.laserBlueRise || prof.laserGreenRise) {
        uncompensated = true;
      }
    } else {
      const tilt = axis === 'x' ? prof.laserPlanX : prof.laserPlanY;
      if (tilt) {
        if (coords.z !== null) val = calibrateLaserPlan(val, coords.z, tilt.dev, tilt.at);
        else uncompensated = true;
      }
    }
    this.raws.set(key, { key, tool: 'tape', raw, calibrated: val, uncompensated });
    return { value: val, uncompensated };
  }

  normalizeDisto(key: string, laserId: number, raw: number): number {
    const prof = this.profiles.get(laserId);
    const val = prof ? calibrateDisto(raw, prof.distoZero ?? 0, prof.distoDomePpm ?? 0) : raw;
    this.raws.set(key, { key, tool: 'disto', raw, calibrated: val });
    return val;
  }
}
