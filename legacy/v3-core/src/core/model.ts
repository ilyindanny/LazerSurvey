import type {
  Axis,
  CheckDelta,
  Filler,
  Frame,
  Laser,
  Origin,
  Point,
  Res,
  Shot,
  Slot,
  V2,
  V3,
} from './types.ts';
import { DensityCloud3D, FloorSurface } from './cloud.ts';
import { bindLaserFrame, laserLocalToGlobalXY, shotAngleConfidence, triangulateTwoVectors } from './geometry.ts';

const AXES: Axis[] = ['x', 'y', 'z'];
const crossAxis = (a: Axis): Axis | null => (a === 'x' ? 'y' : a === 'y' ? 'x' : null);

/**
 * Element-kind priority rank:
 * - primary / vector / typed: rank 1 (determined by the element kind chosen by user; first wins on tie)
 * - header: rank 2 (same step-1 accuracy as primary, but individual point entry overrides vertical header)
 * - plane: rank 3
 * - follow: rank 4
 * - cloud: rank 5
 */
function fillerRank(f: Filler): number {
  switch (f.k) {
    case 'primary':
    case 'typed':
    case 'shot':
    case 'triangulate':
    case 'heightFromFloor':
      return 1;
    case 'header':
      return 2;
    case 'plane':
      return 3;
    case 'follow':
      return 4;
    case 'cloud':
      return 5;
  }
}

export class SurveyModel {
  points = new Map<string, Point>();
  slots = new Map<string, Slot>();
  shots = new Map<string, Shot>();
  lasers = new Map<number, Laser>();
  frames = new Map<number, Frame>();
  localClouds = new Map<number, DensityCloud3D>();
  globalCloud = new DensityCloud3D();
  floor = new FloorSurface();
  log: string[] = [];
  private seq = 0;

  constructor() {
    this.lasers.set(0, {
      id: 0,
      lit: true,
      exact: false,
      sketchPose: { x: 0, y: 0, angle: 0 },
      anchors: [],
      binding: [],
    });
  }

  sid(pointId: string, axis: Axis): string {
    return `${pointId}.${axis}`;
  }

  litLaser(): number {
    for (const l of this.lasers.values()) if (l.lit) return l.id;
    throw new Error('Invariant violation: no lit laser');
  }

  switchLaser(id: number): void {
    if (!this.lasers.has(id)) throw new Error(`Unknown laser ${id}`);
    for (const l of this.lasers.values()) l.lit = l.id === id;
  }

  addLaser(sketchPose: { x: number; y: number; angle: number }): number {
    const id = Math.max(...this.lasers.keys()) + 1;
    this.lasers.set(id, { id, lit: false, exact: false, sketchPose, anchors: [], binding: [] });
    return id;
  }

  addPoint(sketch: V3, requests: Axis[] = [], opts: { guide?: boolean; madeBy?: string; laser?: number } = {}): string {
    const id = `P${++this.seq}`;
    const laser = opts.laser ?? this.litLaser();
    this.points.set(id, { id, laser, sketch: [...sketch] as V3, guide: opts.guide, madeBy: opts.madeBy });
    for (const a of AXES) {
      this.slots.set(this.sid(id, a), {
        id: this.sid(id, a),
        point: id,
        axis: a,
        request: requests.includes(a),
        filler: null,
        checks: [],
      });
    }
    return id;
  }

  addShot(from: string, to: string, axis: Axis, ortho = true, delta: 1 | -1 = 1): string {
    const id = `S${++this.seq}`;
    this.shots.set(id, { id, from, to, axis, length: null, delta, ortho, laser: this.litLaser() });
    return id;
  }

  /**
   * Unified single-rule auto-axis selection for horizontal shot from a wall/point.
   */
  suggestShotAxis(fromPointId: string, wallAngleFromVerticalRad: number): Axis {
    const sx = this.slots.get(this.sid(fromPointId, 'x'));
    const sy = this.slots.get(this.sid(fromPointId, 'y'));
    const xIndiv = sx?.filler && sx.filler.k !== 'header' && sx.filler.k !== 'cloud' && sx.filler.k !== 'follow';
    const yIndiv = sy?.filler && sy.filler.k !== 'header' && sy.filler.k !== 'cloud' && sy.filler.k !== 'follow';
    if (xIndiv && !yIndiv) return 'x';
    if (yIndiv && !xIndiv) return 'y';
    // Wall within +/-45 deg of screen vertical => shoot sideways (x)
    return Math.abs(wallAngleFromVerticalRad) <= Math.PI / 4 ? 'x' : 'y';
  }

  deps(f: Filler): string[] {
    switch (f.k) {
      case 'primary':
      case 'header':
      case 'typed':
      case 'cloud':
        return [];
      case 'heightFromFloor':
        return [];
      case 'shot': {
        const sh = this.shots.get(f.shot);
        if (!sh) return [];
        const d = [this.sid(sh.from, sh.axis)];
        const c = crossAxis(sh.axis);
        if (!sh.ortho && c) d.push(this.sid(sh.from, c), this.sid(sh.to, c));
        return d;
      }
      case 'triangulate': {
        const sA = this.shots.get(f.shotA);
        const sB = this.shots.get(f.shotB);
        const out: string[] = [];
        if (sA) out.push(this.sid(sA.from, 'x'), this.sid(sA.from, 'y'));
        if (sB) out.push(this.sid(sB.from, 'x'), this.sid(sB.from, 'y'));
        return [...new Set(out)];
      }
      case 'follow':
        return [f.to];
      case 'plane':
        return [...new Set([...f.marks, ...f.at])];
    }
  }

  reaches(starts: string[], target: string): boolean {
    const seen = new Set<string>();
    const st = [...starts];
    while (st.length) {
      const x = st.pop()!;
      if (x === target) return true;
      if (seen.has(x)) continue;
      seen.add(x);
      const sl = this.slots.get(x);
      if (sl?.filler) st.push(...this.deps(sl.filler));
    }
    return false;
  }

  /**
   * Single write rule for every slot edit.
   */
  writeSlot(slotId: string, candidate: Filler): void {
    const s = this.slots.get(slotId);
    if (!s) throw new Error(`Unknown slot ${slotId}`);
    const pt = this.points.get(s.point)!;
    if (!pt.guide && pt.laser !== this.litLaser()) {
      // Unlit laser points are read-only for edits; can only record as check/anchor
      s.checks.push(candidate);
      this.log.push(`check(unlit): ${slotId}`);
      return;
    }
    if (this.reaches(this.deps(candidate), slotId)) {
      s.checks.push(candidate);
      this.log.push(`check(cycle): ${slotId}`);
      return;
    }
    if (!s.filler) {
      s.filler = candidate;
      this.log.push(`fill: ${slotId} <- ${candidate.k}`);
      return;
    }
    // Same-type in-place correction (e.g. re-typing or fixing a primary reading)
    if (s.filler.k === candidate.k && (candidate.k === 'primary' || candidate.k === 'header' || candidate.k === 'typed' || candidate.k === 'heightFromFloor')) {
      s.filler = candidate;
      this.log.push(`update: ${slotId} <- ${candidate.k}`);
      return;
    }
    const candRank = fillerRank(candidate);
    const curRank = fillerRank(s.filler);
    if (candRank < curRank) {
      s.checks.push(s.filler);
      s.filler = candidate;
      this.log.push(`replace: ${slotId} <- ${candidate.k}`);
    } else if (candidate.k !== 'cloud') {
      s.checks.push(candidate);
      this.log.push(`check: ${slotId} (${candidate.k})`);
    }
  }

  /**
   * Attaches a second triangulating vector to an existing response point.
   */
  triangulatePoint(targetPointId: string, shotAId: string, shotBId: string): void {
    const f: Filler = { k: 'triangulate', shotA: shotAId, shotB: shotBId };
    this.writeSlot(this.sid(targetPointId, 'x'), f);
    this.writeSlot(this.sid(targetPointId, 'y'), f);
  }

  deleteShot(shotId: string): void {
    const sh = this.shots.get(shotId);
    if (!sh) return;
    this.shots.delete(shotId);
    // Clean up triangulate fillers referencing this shot, reverting to remaining shot if any
    for (const s of this.slots.values()) {
      if (s.filler?.k === 'triangulate' && (s.filler.shotA === shotId || s.filler.shotB === shotId)) {
        const remaining = s.filler.shotA === shotId ? s.filler.shotB : s.filler.shotA;
        const remShot = this.shots.get(remaining);
        if (remShot && s.axis === remShot.axis) {
          s.filler = { k: 'shot', shot: remaining };
        } else {
          s.filler = null;
        }
      } else if (s.filler?.k === 'shot' && s.filler.shot === shotId) {
        s.filler = null;
      }
    }
    // Cascade delete points spawned by this shot
    const spawned = [...this.points.values()].filter(p => p.madeBy === shotId).map(p => p.id);
    for (const pid of spawned) this.deletePoint(pid);
  }

  deletePoint(pointId: string): void {
    if (!this.points.has(pointId)) return;
    // Delete any shots originating from this point first (cascade)
    const outShots = [...this.shots.values()].filter(sh => sh.from === pointId).map(sh => sh.id);
    for (const sid of outShots) this.deleteShot(sid);
    for (const a of AXES) this.slots.delete(this.sid(pointId, a));
    this.points.delete(pointId);
  }

  recordAnchor(laserId: number, slotId: string, reading: number): void {
    const L = this.lasers.get(laserId);
    if (!L) return;
    const idx = L.anchors.findIndex(a => a.slot === slotId);
    if (idx >= 0) L.anchors[idx].reading = reading;
    else L.anchors.push({ slot: slotId, reading });
  }

  bindLaser(laserId: number, anchorSlots: string[]): void {
    const L = this.lasers.get(laserId);
    if (!L) return;
    const idxs: number[] = [];
    for (const sl of anchorSlots) {
      const i = L.anchors.findIndex(a => a.slot === sl);
      if (i >= 0 && !idxs.includes(i)) idxs.push(i);
    }
    L.binding = idxs;
  }

  /**
   * Evaluates a single laser's own local world independently (no rotated-wall blocking!).
   */
  evaluateLaserLocal(laserId: number): Map<string, Res> {
    const memo = new Map<string, Res>();
    const nul: Res = { value: null, steps: null, origin: null, confidence: 0 };

    const evalSlot = (id: string, stack = new Set<string>()): Res => {
      if (memo.has(id)) return memo.get(id)!;
      const sl = this.slots.get(id);
      if (!sl || !sl.filler) return nul;
      if (stack.has(id)) return nul;
      stack.add(id);
      const res = evalFiller(sl.filler, sl.axis, sl.point, stack);
      stack.delete(id);
      memo.set(id, res);
      return res;
    };

    const evalFiller = (f: Filler, axis: Axis, pid: string, stack: Set<string>): Res => {
      switch (f.k) {
        case 'primary':
          return { value: f.reading, steps: 1, origin: 'primary', confidence: 1.0 };
        case 'header':
          return { value: f.reading, steps: 1, origin: 'header', confidence: 1.0 };
        case 'typed':
          return { value: f.value, steps: 1, origin: 'primary', confidence: 1.0 };
        case 'shot': {
          const sh = this.shots.get(f.shot);
          if (!sh || sh.length === null) return nul;
          const a0 = evalSlot(this.sid(sh.from, sh.axis), stack);
          if (a0.value === null) return nul;
          const c = crossAxis(sh.axis);
          if (sh.ortho || !c) {
            const st = a0.steps !== null ? a0.steps + 1 : null;
            return { value: a0.value + sh.delta * sh.length, steps: st, origin: 'vector', confidence: a0.confidence * 0.98 };
          }
          const o0 = evalSlot(this.sid(sh.from, c), stack);
          const oT = evalSlot(this.sid(sh.to, c), stack);
          if (o0.value === null || oT.value === null) return nul;
          const d = oT.value - o0.value;
          if (Math.abs(d) > sh.length) return nul;
          const angle = Math.asin(Math.min(1, Math.abs(d) / Math.max(1e-6, sh.length)));
          const hasTrans = o0.steps !== null && oT.steps !== null;
          const conf = a0.confidence * shotAngleConfidence(angle, hasTrans);
          const st = a0.steps !== null && hasTrans ? Math.max(a0.steps, o0.steps!, oT.steps!) + 1 : null;
          return { value: a0.value + sh.delta * Math.sqrt(sh.length * sh.length - d * d), steps: st, origin: 'vector', confidence: conf };
        }
        case 'triangulate': {
          const sA = this.shots.get(f.shotA);
          const sB = this.shots.get(f.shotB);
          if (!sA || !sB || sA.length === null || sB.length === null) return nul;
          const Ax = evalSlot(this.sid(sA.from, 'x'), stack);
          const Ay = evalSlot(this.sid(sA.from, 'y'), stack);
          const Bx = evalSlot(this.sid(sB.from, 'x'), stack);
          const By = evalSlot(this.sid(sB.from, 'y'), stack);
          if (Ax.value === null || Ay.value === null || Bx.value === null || By.value === null) return nul;
          const pt = this.points.get(pid)!;
          const pos = triangulateTwoVectors([Ax.value, Ay.value], sA.length, [Bx.value, By.value], sB.length, [pt.sketch[0], pt.sketch[1]]);
          if (!pos) return nul;
          const st =
            Ax.steps !== null && Ay.steps !== null && Bx.steps !== null && By.steps !== null
              ? Math.max(Ax.steps, Ay.steps, Bx.steps, By.steps) + 1
              : null;
          return { value: axis === 'x' ? pos[0] : pos[1], steps: st, origin: 'vector', confidence: 0.95 };
        }
        case 'heightFromFloor': {
          const pt = this.points.get(pid)!;
          const px = evalSlot(this.sid(pid, 'x'), stack).value ?? pt.sketch[0];
          const py = evalSlot(this.sid(pid, 'y'), stack).value ?? pt.sketch[1];
          const zFloor = this.floor.heightAt(px, py);
          return { value: zFloor + f.reading, steps: 2, origin: 'vector', confidence: 0.95 };
        }
        case 'follow': {
          const g = evalSlot(f.to, stack);
          if (g.value === null) return nul;
          return { value: g.value, steps: f.by === 'shot' ? g.steps : null, origin: 'follow', confidence: g.confidence * 0.9 };
        }
        default:
          return nul;
      }
    };

    for (const s of this.slots.values()) {
      const p = this.points.get(s.point)!;
      if (p.laser === laserId) evalSlot(s.id);
    }
    return memo;
  }

  /**
   * Two-pass global evaluation:
   * 1) Fit floor surface & solve each laser's local world (filling missing along-wall coords via local Linear RBF cloud).
   * 2) Bind secondary lasers into Global (using sketchPose.angle) and fit global 3D Linear RBF cloud.
   */
  evaluateGlobal(): { values: Map<string, Res>; checks: CheckDelta[]; unboundLasers: number[] } {
    // Fit floor surface from measured Z points near floor (primary/typed Z)
    const floorPts: V3[] = [];
    for (const p of this.points.values()) {
      if (p.laser !== 0 || p.guide) continue;
      const sz = this.slots.get(this.sid(p.id, 'z'))!;
      if (sz.filler && (sz.filler.k === 'primary' || sz.filler.k === 'typed')) {
        const sx = this.slots.get(this.sid(p.id, 'x'))!;
        const sy = this.slots.get(this.sid(p.id, 'y'))!;
        const x = sx.filler?.k === 'primary' ? sx.filler.reading : p.sketch[0];
        const y = sy.filler?.k === 'primary' ? sy.filler.reading : p.sketch[1];
        const z = sz.filler.k === 'primary' ? sz.filler.reading : sz.filler.value;
        floorPts.push([x, y, z]);
      }
    }
    this.floor.fit(floorPts);

    // Solve each laser locally first
    const localMaps = new Map<number, Map<string, Res>>();
    for (const lid of this.lasers.keys()) {
      const lm = this.evaluateLaserLocal(lid);
      // Build local Linear RBF cloud from points with >= 2 measured coords in this laser
      const skPins: V3[] = [];
      const rlPins: V3[] = [];
      for (const p of this.points.values()) {
        if (p.laser !== lid || p.guide) continue;
        const rx = lm.get(this.sid(p.id, 'x'))?.value ?? null;
        const ry = lm.get(this.sid(p.id, 'y'))?.value ?? null;
        const rz = lm.get(this.sid(p.id, 'z'))?.value ?? null;
        if (rx !== null && ry !== null && rz !== null) {
          skPins.push(p.sketch);
          rlPins.push([rx, ry, rz]);
        }
      }
      const lc = new DensityCloud3D();
      lc.fit(skPins, rlPins);
      this.localClouds.set(lid, lc);
      localMaps.set(lid, lm);
    }

    const globalValues = new Map<string, Res>();
    // Copy Laser 0 (main laser) directly
    for (const [sid, r] of localMaps.get(0)!) globalValues.set(sid, r);

    // Bind secondary lasers and transform their complete (measured + cloud) coordinates!
    this.frames.clear();
    const unboundLasers: number[] = [];
    for (const L of this.lasers.values()) {
      if (L.id === 0) continue;
      if (!L.binding.length) {
        if ([...this.points.values()].some(p => p.laser === L.id && !p.guide)) unboundLasers.push(L.id);
        continue;
      }
      const used = L.binding
        .map(idx => {
          const a = L.anchors[idx];
          const sl = this.slots.get(a.slot)!;
          const ax = AXES.indexOf(sl.axis) as 0 | 1 | 2;
          const gVal = globalValues.get(a.slot);
          const gX = globalValues.get(this.sid(sl.point, 'x'))?.value ?? null;
          const gY = globalValues.get(this.sid(sl.point, 'y'))?.value ?? null;
          if (!gVal || gVal.value === null || gVal.steps === null) return null;
          return { ax, reading: a.reading, own: gVal.value, globalX: gX, globalY: gY, steps: gVal.steps };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const frame = bindLaserFrame(used, L.sketchPose.angle, L.exact);
      this.frames.set(L.id, frame);

      const lm = localMaps.get(L.id)!;
      const lc = this.localClouds.get(L.id)!;
      for (const p of this.points.values()) {
        if (p.laser !== L.id || p.guide) continue;
        const rx = lm.get(this.sid(p.id, 'x'));
        const ry = lm.get(this.sid(p.id, 'y'));
        const rz = lm.get(this.sid(p.id, 'z'));
        const cloudPt = lc.eval(p.sketch);
        // Even if only 1 axis (e.g. rotated wall depth) is measured, take missing axis from cloud and transform!
        const u = rx?.value ?? cloudPt[0];
        const v = ry?.value ?? cloudPt[1];
        const [gx, gy] = laserLocalToGlobalXY(u, v, frame);

        globalValues.set(this.sid(p.id, 'x'), {
          value: gx,
          steps: rx?.steps !== null && rx?.steps !== undefined ? rx.steps + frame.worstStep : null,
          origin: rx?.origin ?? 'cloud',
          confidence: rx?.confidence ?? 0.5,
        });
        globalValues.set(this.sid(p.id, 'y'), {
          value: gy,
          steps: ry?.steps !== null && ry?.steps !== undefined ? ry.steps + frame.worstStep : null,
          origin: ry?.origin ?? 'cloud',
          confidence: ry?.confidence ?? 0.5,
        });
        const kz = frame.K[2] ?? 0;
        globalValues.set(this.sid(p.id, 'z'), {
          value: rz?.value !== null && rz?.value !== undefined ? rz.value - kz : cloudPt[2] - kz,
          steps: rz?.steps !== null && rz?.steps !== undefined ? rz.steps + frame.worstStep : null,
          origin: rz?.origin ?? 'cloud',
          confidence: rz?.confidence ?? 0.5,
        });
      }
    }

    // Fit global 3D Linear RBF cloud across all globally resolved 3D pins
    const gSk: V3[] = [];
    const gRl: V3[] = [];
    for (const p of this.points.values()) {
      if (p.guide) continue;
      const rx = globalValues.get(this.sid(p.id, 'x'))?.value ?? null;
      const ry = globalValues.get(this.sid(p.id, 'y'))?.value ?? null;
      const rz = globalValues.get(this.sid(p.id, 'z'))?.value ?? null;
      if (rx !== null && ry !== null && rz !== null) {
        gSk.push(p.sketch);
        gRl.push([rx, ry, rz]);
      }
    }
    this.globalCloud.fit(gSk, gRl);

    // Fill any remaining null axes from global 3D Linear RBF cloud
    for (const p of this.points.values()) {
      if (p.guide) continue;
      const cPt = this.globalCloud.eval(p.sketch);
      AXES.forEach((a, i) => {
        const sid = this.sid(p.id, a);
        const cur = globalValues.get(sid);
        if (!cur || cur.value === null) {
          globalValues.set(sid, { value: cPt[i], steps: null, origin: 'cloud', confidence: 0.4 });
        }
      });
    }

    // Collect cold/hot checks
    const checks: CheckDelta[] = [];
    for (const s of this.slots.values()) {
      const cur = globalValues.get(s.id)?.value ?? null;
      if (cur === null || !s.checks.length) continue;
      for (const c of s.checks) {
        const alt = c.k === 'primary' || c.k === 'header' ? c.reading : c.k === 'typed' ? c.value : null;
        if (alt === null) continue;
        const delta = alt - cur;
        if (Math.abs(delta) > 1e-6) {
          checks.push({
            slot: s.id,
            point: s.point,
            axis: s.axis,
            delta,
            temp: cur < alt ? 'cold' : 'hot',
            accepted: !!s.acceptedCheck,
          });
        }
      }
    }

    return { values: globalValues, checks, unboundLasers };
  }

  emptyRequests(): string[] {
    const { values } = this.evaluateGlobal();
    const out: string[] = [];
    for (const s of this.slots.values()) {
      const r = values.get(s.id);
      if (s.request && (!r || r.origin === 'cloud' || r.value === null)) {
        out.push(s.id);
      }
    }
    return out;
  }
}
