import { SurveyModel } from './model.ts';
import type { ToolNormalizer } from './calibrate.ts';
import type { SceneObject, UserFrameInfo } from './dxf.ts';
import { computeUserFrame } from './dxf.ts';

export interface PhotoRef {
  index: string; // "001", "002", ...
  filename: string;
  scene?: string;
}

export interface ExportJsonOptions {
  normalizer?: ToolNormalizer;
  objects?: SceneObject[];
  userFace?: [string, string] | null;
  notes?: string[];
  photos?: PhotoRef[];
}

export function exportSurveyJson(m: SurveyModel, opts: ExportJsonOptions = {}) {
  const { values, checks, unboundLasers } = m.evaluateGlobal();
  const emptyRequests = m.emptyRequests();

  const uf: UserFrameInfo | null = computeUserFrame(opts.userFace ?? null, pid => {
    const rx = values.get(m.sid(pid, 'x'))?.value ?? null;
    const ry = values.get(m.sid(pid, 'y'))?.value ?? null;
    return rx !== null && ry !== null ? [rx, ry] : null;
  });

  const tangledRegions: { point: string; det: number }[] = [];
  for (const p of m.points.values()) {
    if (p.guide) continue;
    const det = m.globalCloud.localJacobianDet(p.sketch);
    if (det <= 0) tangledRegions.push({ point: p.id, det: +det.toFixed(4) });
  }

  return {
    format: 'laser-survey/1',
    units: 'mm',
    lasers: [...m.lasers.values()].map(L => ({
      id: L.id,
      lit: L.lit,
      exact: L.exact,
      sketchPose: L.sketchPose,
      frame: m.frames.get(L.id) ?? null,
      anchors: L.anchors,
      binding: L.binding,
    })),
    points: [...m.points.values()].map(p => ({
      id: p.id,
      laser: p.laser,
      sketch: p.sketch,
      guide: !!p.guide,
      madeBy: p.madeBy ?? null,
      satelliteOf: p.satelliteOf ?? null,
      axes: Object.fromEntries(
        (['x', 'y', 'z'] as const).map(a => {
          const sl = m.slots.get(m.sid(p.id, a))!;
          const res = values.get(sl.id);
          return [
            a,
            {
              value: res?.value ?? null,
              origin: res?.origin ?? null,
              steps: res?.steps ?? null,
              confidence: res?.confidence ?? 0,
              request: sl.request,
              filler: sl.filler,
              checks: sl.checks,
              acceptedCheck: !!sl.acceptedCheck,
            },
          ];
        })
      ),
    })),
    shots: [...m.shots.values()],
    objects: opts.objects ?? [],
    userFrame: uf,
    calibration: opts.normalizer ? [...opts.normalizer.raws.values()] : [],
    quality: {
      emptyRequests,
      unboundLasers,
      tangledRegions,
      checks,
    },
    notes: opts.notes ?? [],
    photos: opts.photos ?? [],
  };
}
