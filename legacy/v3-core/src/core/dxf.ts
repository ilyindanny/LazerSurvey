import type { Axis, Origin, V2, V3 } from './types.ts';
import { SurveyModel } from './model.ts';

export type SceneObjectKind = 'wall' | 'box' | 'cut' | 'line';

export interface SceneObject {
  id: string;
  kind: SceneObjectKind;
  pts: string[];      // point IDs defining the geometry
  closed?: boolean;
  height?: number;    // wall height (default 2700)
  parentId?: string;
}

export interface UserFrameInfo {
  facePts: [string, string];
  origin: V2;
  theta: number;
  lineDeviationMax: number;
}

export interface DxfPoint {
  point: string;
  x: number;
  y: number;
  z: number;
  layer: string;
}

export interface DxfLine {
  a: V3;
  b: V3;
  layer: string;
}

export interface DxfExportResult {
  points: DxfPoint[];
  lines: DxfLine[];
  skipped: { point: string; why: string }[];
  text: string;
}

const ORIGIN_WEIGHT: Record<Origin, number> = {
  primary: 1,
  vector: 1,
  header: 2,
  plane: 3,
  follow: 4,
  cloud: 5,
};

function layerWeight(layer: string): number {
  if (layer === 'ИЛЛЮСТРАЦИЯ') return 1000;
  if (layer === 'НАБРАНО') return 500;
  const m = /^ИЗМЕРЕНО_К(\d+)$/.exec(layer);
  return m ? Number(m[1]) : 1000;
}

function weakestLayer(l1: string, l2: string): string {
  return layerWeight(l1) >= layerWeight(l2) ? l1 : l2;
}

export function computeUserFrame(
  facePts: [string, string] | null,
  getXY: (pid: string) => V2 | null
): UserFrameInfo | null {
  if (!facePts) return null;
  const p0 = getXY(facePts[0]);
  const p1 = getXY(facePts[1]);
  if (!p0 || !p1) return null;
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  if (Math.hypot(dx, dy) < 1e-6) return null;
  const theta = Math.atan2(dy, dx);
  return { facePts, origin: p0, theta, lineDeviationMax: 0 };
}

export function applyUserFrameXY(uf: UserFrameInfo, x: number, y: number): V2 {
  const dx = x - uf.origin[0];
  const dy = y - uf.origin[1];
  const c = Math.cos(-uf.theta);
  const s = Math.sin(-uf.theta);
  return [c * dx - s * dy, s * dx + c * dy];
}

export function exportDxf(
  m: SurveyModel,
  objects: SceneObject[] = [],
  opts: { userFace?: [string, string] | null; connectHorizontal?: boolean; hTolMm?: number } = {}
): DxfExportResult {
  const { values, unboundLasers } = m.evaluateGlobal();
  const unboundSet = new Set(unboundLasers);
  const emptySet = new Set(m.emptyRequests());

  const ptMap = new Map<string, DxfPoint>();
  const skipped: { point: string; why: string }[] = [];

  const getRawXY = (pid: string): V2 | null => {
    const rx = values.get(m.sid(pid, 'x'))?.value ?? null;
    const ry = values.get(m.sid(pid, 'y'))?.value ?? null;
    return rx !== null && ry !== null ? [rx, ry] : null;
  };
  const uf = computeUserFrame(opts.userFace ?? null, getRawXY);

  for (const p of m.points.values()) {
    if (p.guide) continue;
    if (unboundSet.has(p.laser)) {
      skipped.push({ point: p.id, why: 'лазер не привязан' });
      continue;
    }
    const axes: Axis[] = ['x', 'y', 'z'];
    const slots = axes.map(a => m.slots.get(m.sid(p.id, a))!);
    if (slots.some(s => emptySet.has(s.id))) {
      skipped.push({ point: p.id, why: 'пустой запрос' });
      continue;
    }

    const resolved = axes.map(a => values.get(m.sid(p.id, a)));
    if (resolved.some(r => !r || r.value === null || r.origin === null)) {
      skipped.push({ point: p.id, why: 'у оси нет значения (ни измерения, ни облака)' });
      continue;
    }

    const rList = resolved.map(r => r!);
    const weakest = rList.reduce((w, r) => (ORIGIN_WEIGHT[r.origin!] > ORIGIN_WEIGHT[w.origin!] ? r : w), rList[0]);
    let layer: string;
    if (weakest.origin === 'primary' || weakest.origin === 'vector') {
      const worstStep = Math.max(...rList.map(r => r.steps ?? 1), 1);
      layer = `ИЗМЕРЕНО_К${worstStep}`;
    } else if (weakest.origin === 'header') {
      layer = 'НАБРАНО';
    } else {
      layer = 'ИЛЛЮСТРАЦИЯ';
    }

    let x = rList[0].value!;
    let y = rList[1].value!;
    const z = rList[2].value!;
    if (uf) {
      [x, y] = applyUserFrameXY(uf, x, y);
    }
    ptMap.set(p.id, { point: p.id, x, y, z, layer });
  }

  const lines: DxfLine[] = [];
  const addEdge = (idA: string, idB: string) => {
    const a = ptMap.get(idA);
    const b = ptMap.get(idB);
    if (!a || !b) return;
    lines.push({ a: [a.x, a.y, a.z], b: [b.x, b.y, b.z], layer: weakestLayer(a.layer, b.layer) });
  };

  for (const obj of objects) {
    if (obj.kind === 'wall' || obj.kind === 'line') {
      for (let i = 0; i < obj.pts.length - 1; i++) addEdge(obj.pts[i], obj.pts[i + 1]);
      if (obj.closed && obj.pts.length > 2) addEdge(obj.pts[obj.pts.length - 1], obj.pts[0]);
    } else if (obj.kind === 'box' && obj.pts.length >= 8) {
      // Bottom 0..3, Top 4..7, Verticals i..i+4
      for (let i = 0; i < 4; i++) {
        addEdge(obj.pts[i], obj.pts[(i + 1) % 4]);
        addEdge(obj.pts[i + 4], obj.pts[((i + 1) % 4) + 4]);
        addEdge(obj.pts[i], obj.pts[i + 4]);
      }
    } else if (obj.kind === 'cut') {
      // Door / opening on floor: U-shape (3 segments, no bottom threshold line)
      if (obj.pts.length === 4) {
        addEdge(obj.pts[0], obj.pts[3]);
        addEdge(obj.pts[3], obj.pts[2]);
        addEdge(obj.pts[2], obj.pts[1]);
      } else if (obj.pts.length >= 8) {
        for (let i = 0; i < 4; i++) {
          addEdge(obj.pts[i + 4], obj.pts[((i + 1) % 4) + 4]);
          addEdge(obj.pts[i], obj.pts[i + 4]);
        }
      }
    }

    // Optional: connect points on the same wall/object that share the same height
    if (opts.connectHorizontal && obj.pts.length > 2) {
      const tol = opts.hTolMm ?? 0.5;
      const valid = obj.pts.map(id => ptMap.get(id)).filter((x): x is DxfPoint => !!x);
      for (let i = 0; i < valid.length; i++) {
        for (let j = i + 1; j < valid.length; j++) {
          if (Math.abs(valid[i].z - valid[j].z) <= tol) {
            lines.push({
              a: [valid[i].x, valid[i].y, valid[i].z],
              b: [valid[j].x, valid[j].y, valid[j].z],
              layer: weakestLayer(valid[i].layer, valid[j].layer),
            });
          }
        }
      }
    }
  }

  const points = [...ptMap.values()];
  const layers = [...new Set([...points.map(p => p.layer), ...lines.map(l => l.layer)])];
  const dxfTokens: string[] = [
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', String(layers.length),
    ...layers.flatMap(n => ['0', 'LAYER', '2', n, '70', '0', '62', '7', '6', 'CONTINUOUS']),
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    ...points.flatMap(q => [
      '0', 'POINT', '8', q.layer,
      '10', String(+q.x.toFixed(3)), '20', String(+q.y.toFixed(3)), '30', String(+q.z.toFixed(3)),
    ]),
    ...lines.flatMap(ln => [
      '0', 'LINE', '8', ln.layer,
      '10', String(+ln.a[0].toFixed(3)), '20', String(+ln.a[1].toFixed(3)), '30', String(+ln.a[2].toFixed(3)),
      '11', String(+ln.b[0].toFixed(3)), '21', String(+ln.b[1].toFixed(3)), '31', String(+ln.b[2].toFixed(3)),
    ]),
    '0', 'ENDSEC', '0', 'EOF',
  ];

  return { points, lines, skipped, text: dxfTokens.join('\n') + '\n' };
}
