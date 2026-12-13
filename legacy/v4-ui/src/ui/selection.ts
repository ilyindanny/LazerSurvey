// Выделение: что выбрано, рамка, удаление.
// Методы App: подмешиваются в прототип в app.ts.
import type { VFocus } from '../core/doc.ts';
import { groupOf } from '../core/doc.ts';
import type { P2 } from '../core/plan.ts';
import type { App } from './app.ts';

export type Rect = { x: number; y: number; w: number; h: number };
export const boxRect = (b: { x0: number; y0: number; x1: number; y1: number }): Rect =>
  ({ x: Math.min(b.x0, b.x1), y: Math.min(b.y0, b.y1), w: Math.abs(b.x1 - b.x0), h: Math.abs(b.y1 - b.y0) });
export const inRect = (p: P2, r: Rect): boolean => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
/** Отрезок касается прямоугольника: конец внутри или пересекает одну из сторон. */
export function segTouchesRect(a: P2, b: P2, r: Rect): boolean {
  if (inRect(a, r) || inRect(b, r)) return true;
  const c = [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
  const cross = (p: P2, q: P2, s: P2) => (q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x);
  const hit = (p1: P2, p2: P2, p3: P2, p4: P2) =>
    cross(p1, p2, p3) * cross(p1, p2, p4) <= 0 && cross(p3, p4, p1) * cross(p3, p4, p2) <= 0;
  return c.some((p, i) => hit(a, b, p, c[(i + 1) % 4]!));
}

export const selectionMethods = {
  selectMarker(this: App, id: string | null): void {
    this.commitPending();
    this.calcMode = false;
    this.resetExtra();
    this.selected = id;
    this.selVec = null;
    this.resetEdit();
    const m = this.selMarker();
    // первое поле — по scene.json (решение 033): обычно отдельная ячейка, не шапка
    this.focus = m ? this.markerStart(m) : null;
  },

  selectVector(this: App, gid: string): void {
    this.commitPending();
    this.calcMode = false;
    this.resetExtra();
    this.selVec = gid;
    this.selected = null;
    this.resetEdit();
    this.applyFocus(this.vectorStart(gid));
  },

  /** Курсор из ядра: длина вектора открывает меню вектора, ячейка точки — меню точки. */
  applyFocus(this: App, f: VFocus): void {
    if (!f) { this.focus = null; return; }
    if (f.kind === 'cell') {
      this.focus = f;
      this.selVec = null;
      this.selected = this.doc.markerOfPoint(f.cell.point)?.id ?? null;
      return;
    }
    this.focus = f;
    this.selected = null;
    this.selVec = f.kind === 'vgroup' ? f.group : groupOf(this.doc.model.vectors.get(f.vector)!);
  },

  /** Всё выделенное одним списком ключей: «m:ID», «v:GROUP», «w:WALL:SEG», «laser». */
  selKeys(this: App): Set<string> {
    const k = new Set(this.extra);
    if (this.selected) k.add(`m:${this.selected}`);
    if (this.selVec) k.add(`v:${this.selVec}`);
    if (this.wallPicked && this.selWall) k.add(`w:${this.selWall.wall}:${this.selWall.seg}`);
    if (this.selLaser) k.add('laser');
    return k;
  },

  hasSel(this: App): boolean { return this.selKeys().size > 0; },

  /** Дополнительное выделение сбрасывается, когда выбирают один объект. */
  resetExtra(this: App): void {
    this.extra.clear();
    this.wallPicked = false;
    this.selLaser = false;
  },

  /** Снять всё выделение. Стена для вида спереди (selWall) запоминается дальше. */
  clearSel(this: App): void {
    this.resetExtra();
    this.selected = null;
    this.selVec = null;
    this.focus = null;
    this.resetEdit();
  },

  /** Убрать из выделения то, чего больше нет (после отмены, удаления). */
  pruneSelection(this: App): void {
    const d = this.doc;
    for (const k of [...this.extra]) {
      const [t, a, b] = k.split(':');
      const ok = t === 'm' ? d.markers.some(m => m.id === a)
        : t === 'v' ? d.groupVectors(a!).length > 0
          : t === 'w' ? !!d.walls.find(w => w.id === a)?.pts[Number(b) + 1]
            : t === 'laser' && !!d.laser;
      if (!ok) this.extra.delete(k);
    }
    const sw = this.selWall;
    if (sw && !d.walls.find(w => w.id === sw.wall)?.pts[sw.seg + 1]) { this.selWall = null; this.wallPicked = false; }
    if (this.selLaser && !d.laser) this.selLaser = false;
  },

  /** Shift: добавить к выделению или убрать из него. */
  toggleSel(this: App, key: string): void {
    if (!this.selKeys().has(key)) { this.extra.add(key); return; }
    this.extra.delete(key);
    if (key === `m:${this.selected}`) { this.selected = null; this.focus = null; }
    if (key === `v:${this.selVec}`) { this.selVec = null; this.focus = null; }
    if (key === 'laser') this.selLaser = false;
    if (this.selWall && key === `w:${this.selWall.wall}:${this.selWall.seg}`) this.wallPicked = false;
  },

  /** Выделен ровно один значок или вектор — он становится основным: его меню и калькулятор. */
  promoteSingle(this: App): void {
    const ks = [...this.selKeys()];
    if (ks.length !== 1) return;
    const [t, a] = ks[0]!.split(':');
    if (t === 'm' && this.selected !== a) this.selectMarker(a!);
    else if (t === 'v' && this.selVec !== a) this.selectVector(a!);
  },

  /** Удалить всё выделенное одним шагом отмены. Удаление ничего не тянет за собой (решение 002). */
  deleteSelection(this: App): void {
    const keys = [...this.selKeys()];
    if (!keys.length) { this.say('Нечего удалять: сначала выделите объект'); return; }
    const d = this.doc;
    this.mutate(() => {
      const segs = new Map<string, number[]>();
      for (const k of keys) {
        const [t, a, b] = k.split(':');
        if (t === 'v' && d.groupVectors(a!).length) d.removeGroup(a!);
        else if (t === 'm' && d.markers.some(m => m.id === a)) d.removeMarker(a!);
        else if (t === 'w') segs.set(a!, [...(segs.get(a!) ?? []), Number(b)]);
        else if (t === 'laser') d.removeLaser();
      }
      for (const [w, ss] of segs) d.removeWallSegments(w, ss);
      this.clearSel();
      if (segs.size) this.selWall = null;
    });
  },

  /** Рамка на виде сверху. Слева направо — только целиком внутри, справа налево — всё, чего коснулась (v3 §6). */
  applyBox(this: App, bx: { x0: number; y0: number; x1: number; y1: number }, additive: boolean): void {
    const r = boxRect(bx);
    const touch = bx.x1 < bx.x0;
    const seg = (a: P2, b: P2) => (touch ? segTouchesRect(a, b, r) : inRect(a, r) && inRect(b, r));
    if (!additive) this.clearSel();
    for (const m of this.shownMarkers()) if (inRect(this.toScreen(m), r)) this.extra.add(`m:${m.id}`);
    for (const a of this.arrows()) if (seg({ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 })) this.extra.add(`v:${a.group}`);
    // архитектура (стены, лазер) выделяется только в режиме «Архитектура» (решение 030)
    if (this.arch) {
      for (const w of this.doc.walls) for (let i = 0; i + 1 < w.pts.length; i++) {
        if (seg(this.toScreen(w.pts[i]!), this.toScreen(w.pts[i + 1]!))) this.extra.add(`w:${w.id}:${i}`);
      }
      if (this.doc.laser && inRect(this.toScreen(this.doc.laser), r)) this.extra.add('laser');
    }
    this.promoteSingle();
  },
};

export type Selection = typeof selectionMethods;
