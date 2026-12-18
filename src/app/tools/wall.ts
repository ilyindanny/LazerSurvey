// «Стена»: змейка касаний на плане, каждый отрезок сразу поднимается на высоту стены и затягивается гранью. Высота —
// одно поле, запоминается в этом браузере. У выбранной ровной стены — поле её высоты (вся змейка сразу).
import appCfg from '../../config/app.json' with { type: 'json' };
import type { App } from '../app.ts';
import { isPlan } from '../camera.ts';
import { setWallHeight, wallHeightMeasured, type WallRec } from '../doc.ts';
import type { Field } from '../numbers.ts';
import type { Snap } from '../snap.ts';
import { wallSegment } from './ops.ts';
import type { Tool } from './tool.ts';

const WALL_H_KEY = 'laser-survey-app.wallHeight';
/** Последняя высота стены — с прошлого раза (настройка этого браузера, не чертежа). */
function storedWallH(): number {
  try { const v = Number(localStorage.getItem(WALL_H_KEY)); if (v > 0) return v; } catch { /* нет хранилища — по умолчанию */ }
  return appCfg.wallHeightMm;
}

class WallTool implements Tool {
  readonly id = 'wall';
  readonly name = 'Стена';
  /** Высота новой стены: одно поле, запоминается с прошлого раза. */
  height: number = storedWallH();

  hint(app: App): string {
    return !isPlan(app.views.shown()) ? 'Стена рисуется на плане — вид сверху' : app.chain ? 'Касание или длина — следующий угол' : 'Касание — первый угол стены';
  }
  activate(app: App): void { if (!isPlan(app.look)) app.views.show('top'); }      // стена рисуется на плане
  ready(app: App): boolean { return isPlan(app.look); }
  click(app: App, x: number, y: number): void {
    if (!isPlan(app.look)) { app.note('Стена рисуется на плане — вид сверху'); return; }
    const s = app.stepAt(x, y); if (s) this.at(app, s);
  }
  at(app: App, s: Snap): void {
    if (!app.chain) { app.startChain(s); return; }
    if (s.node && s.node === app.chain.node) { app.endChain(); return; }
    const ch = app.chain; let b = '', closed = false, early = false, lid = '', face = '', fresh: string[] = [];
    const done = app.change(() => {
      const a = app.place({ q: ch.q, node: ch.node, lines: ch.on });    // угол на стене или линии — с ней соединён (059, 064)
      b = app.place(s);
      if (a === b) return false;
      let w = app.z.walls.find(x => x.id === ch.wall);
      if (!w) { w = { id: app.sc.newId('w'), bottom: [], top: [], faces: [], height: this.height, closed: false } as WallRec; app.z.walls.push(w); ch.wall = w.id; }
      if (b === w.bottom[0] && w.bottom.length < 3) { early = true; return false; }   // назад по той же линии змейку не замкнуть
      const had = new Set(app.sc.lines.keys());
      lid = app.sc.line(a, b); face = wallSegment(app.sc, w, a, b); closed = w.closed;
      fresh = [...app.sc.lines.keys()].filter(id => !had.has(id));
      if (!ch.first) ch.first = a;
    });
    if (!done) { if (early) app.note('Замкнуть можно, когда углов хотя бы три'); return; }
    for (const id of fresh) app.sel.add(`l:${id}`); if (face) app.sel.add(`f:${face}`);   // что рисуешь — выбрано: всё, что построил отрезок
    app.nextStep(closed ? null : { node: b, q: s.q, first: ch.first, count: ch.count + 1, lines: [...ch.lines, lid], wall: ch.wall });
    app.render();
  }
  fields(app: App): Field[] { return [{ key: 'wallh', label: 'Высота стены', value: this.height, set: v => this.setHeight(app, v) }]; }
  /** У одной выбранной ровной стены — высота всей её змейки (когда инструмент отжат). */
  selFields(app: App): Field[] {
    const faces = app.selIds('f');
    if (app.tool === this.id || faces.length !== 1 || app.selIds('n').length || app.selIds('l').length) return [];
    const w = app.wallOfFace(faces[0]!);
    return w ? [{ key: `wall:${w.id}`, label: 'высота', value: w.height, set: v => setWallOf(app, w, v) }] : [];
  }
  /** Высота стены: запоминается; у начатой змейки меняется сразу вся она. */
  setHeight(app: App, v: number): string | void {
    if (v <= 0) return 'Высота больше нуля';
    this.height = v; try { localStorage.setItem(WALL_H_KEY, String(v)); } catch { /* не запомнится — не беда */ }
    const w = app.z.walls.find(x => x.id === app.chain?.wall);
    if (w && w.height !== v && wallHeightMeasured(app.sc, w, app.z.walls)) return MEASURED_H;
    if (w && w.height !== v) app.change(() => setWallHeight(app.sc, w, v, app.z.walls)); else app.render();
  }
}

function setWallOf(app: App, w: WallRec, v: number): string | void {
  if (v <= 0) return 'Высота больше нуля';
  if (w.height !== v && wallHeightMeasured(app.sc, w, app.z.walls)) return MEASURED_H;
  if (w.height !== v) app.change(() => setWallHeight(app.sc, w, v, app.z.walls));
}
/** Высоту замеренной стены держит число (068). */
const MEASURED_H = 'Верх стены замерен по высоте — высоту держит число; снять замер можно в образмерке';

export const wallTool = new WallTool();
