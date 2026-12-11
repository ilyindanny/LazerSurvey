import type { CheckDelta } from '../core/types.ts';
import { SurveyModel } from '../core/model.ts';

export interface UnboundLaserReport {
  laserId: number;
  missingColors: ('blue' | 'green' | 'horizon')[];
}

export interface CheckReport {
  emptyRequests: string[];
  unboundLasers: UnboundLaserReport[];
  tangledPoints: { point: string; det: number }[];
  checks: CheckDelta[];
}

export function runCheckMode(m: SurveyModel): CheckReport {
  const { checks, unboundLasers } = m.evaluateGlobal();
  const emptyRequests = m.emptyRequests();

  const unboundReports: UnboundLaserReport[] = unboundLasers.map(lid => {
    const missing = new Set<'blue' | 'green' | 'horizon'>();
    for (const p of m.points.values()) {
      if (p.laser !== lid || p.guide) continue;
      if (m.slots.get(m.sid(p.id, 'y'))?.filler) missing.add('blue');
      if (m.slots.get(m.sid(p.id, 'x'))?.filler) missing.add('green');
      if (m.slots.get(m.sid(p.id, 'z'))?.filler) missing.add('horizon');
    }
    return { laserId: lid, missingColors: [...missing] };
  });

  const tangledPoints: { point: string; det: number }[] = [];
  for (const p of m.points.values()) {
    if (p.guide) continue;
    const det = m.globalCloud.localJacobianDet(p.sketch);
    if (det <= 0) tangledPoints.push({ point: p.id, det });
  }

  return { emptyRequests, unboundLasers: unboundReports, tangledPoints, checks };
}

/**
 * Reaction 1: "Stop highlighting" — ONLY allowed for guesses/derived values, NEVER for real measurement conflicts.
 */
export function dismissGuessHighlight(m: SurveyModel, slotId: string): boolean {
  const sl = m.slots.get(slotId);
  if (!sl) return false;
  if (sl.checks.length > 0) return false; // Conflict of measurements cannot be silently dismissed
  if (sl.filler && (sl.filler.k === 'plane' || sl.filler.k === 'follow' || sl.filler.k === 'cloud')) {
    sl.acceptedCheck = true;
    return true;
  }
  return false;
}

/**
 * Reaction 2: "Saw, rechecked, accept as is" — marks measurement conflict as verified without hiding it.
 */
export function acceptMeasurementConflict(m: SurveyModel, slotId: string): boolean {
  const sl = m.slots.get(slotId);
  if (!sl || sl.checks.length === 0) return false;
  sl.acceptedCheck = true;
  return true;
}
