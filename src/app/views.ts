// Виды: «Орто» (решение 050), «3D», плавный поворот камеры между ними, вписывание чертежа. Состояние вида — камера,
// плоский вид look, поворот anim — у приложения; здесь — как он меняется.
import appCfg from '../config/app.json' with { type: 'json' };
import { dot, type V3 } from '../engine/vec.ts';
import { toView } from '../engine/view.ts';
import type { App } from './app.ts';
import { angleDiff, AXES, axisView, basis, fit, hint3d, isPlan, orthoView, regauge, sameView, type Cam, type Turn, type View } from './camera.ts';

export class Views {
  constructor(private app: App) {}

  /** Место под чертёж: экран без правого меню. */
  area(): { x: number; y: number; w: number; h: number } {
    const narrow = this.app.w <= 760; const mw = narrow ? 0 : appCfg.rightMenuWidthPx + 20;
    return { x: 0, y: 60, w: this.app.w - mw, h: narrow ? this.app.h * 0.38 - 60 : this.app.h - 70 };
  }
  /** Вписать чертёж в камеру (поворот камеры не меняется). */
  frameCam(cam: Cam): void {
    const f = this.app.frame();
    const qs = [...this.app.sc.nodes.values()].map(n => toView(f, n.p));
    qs.push([0, 0, 0]); if (this.app.sc.nodes.size) qs.push(toView(f, [0, 0, 0]));   // ноль и (когда есть чертёж) лазер — в кадре
    const a = this.area(); fit(cam, basis(cam), qs, a.x, a.y, a.w, a.h, appCfg.emptyViewMm);
  }
  /** Середина чертежа (в координатах вида) — середина его габарита; пусто — ноль. */
  mid(): V3 {
    const f = this.app.frame(), qs = [...this.app.sc.nodes.values()].map(n => toView(f, n.p)); if (!qs.length) return [0, 0, 0];
    return [0, 1, 2].map(k => (Math.min(...qs.map(q => q[k]!)) + Math.max(...qs.map(q => q[k]!))) / 2) as V3;
  }
  /** Вид, который показан или в который сейчас поворачиваемся: по нему — меню и кнопки (не мелькает 3D посреди поворота). */
  shown(): View | null { return this.app.anim ? this.app.anim.target : this.app.look; }
  lookName(): string { const v = this.shown(); return v ? v.name : '3D'; }

  /** Плоский вид: камера плавно поворачивается точно на плоскость, чертёж вписывается. */
  go(v: View | null): void {
    if (!v) return;
    const end: Cam = { ...this.app.cam, ...v.turn }; this.frameCam(end);
    this.turnTo(v.turn, end, v);
  }
  /** Вид на уровне выбранного: через его дальнюю точку (лежит плоско — через него самого), без выбранного — как есть. */
  onSel(v: View): View {
    const S = this.app.selPts(); if (!S.length) return v;
    const f = basis(v.turn).f; return { ...v, at: S.reduce((a, q) => (dot(q, f) > dot(a, f) ? q : a)), cut: true, face: this.app.selFace() };
  }
  /** Прямой вид вдоль оси по имени (сверху, спереди…) — для будущих кнопок видов и для «Стены». */
  show(axis: keyof typeof AXES): void { this.go(axisView(AXES[axis])); }
  /**
   * «Орто» (решения 050, 044, 045). Наименьший поворот к прямому виду, в котором выбранное лежит плоско (ничего не
   * выбрано — к ближайшему виду вдоль осей). Уже на нём — ещё раз: сверху; со вида сверху — обратно на свой вид.
   */
  ortho(): void {
    const prev = this.app.look, S = this.app.selPts(), want = orthoView(S, this.app.planes(), this.app.cam, isPlan(prev) ? this.app.orthoBack?.turn : undefined, this.mid());
    const same = !!prev && (S.length ? sameView(want, prev) : sameView({ ...want, at: prev.at }, prev));   // без выбранного уровень не важен
    let next: View | null;
    if (!same) next = { ...want, face: this.app.selFace() };
    else if (!isPlan(prev)) next = this.onSel(axisView(AXES.top));
    else next = this.app.orthoBack ?? this.onSel(axisView(AXES.front));            // пришёл сразу на план — второй вид спереди
    if (!next) return;
    if (!isPlan(next)) this.app.orthoBack = next; else if (prev && !isPlan(prev)) this.app.orthoBack = prev; else if (!prev) this.app.orthoBack = null;
    this.go(next);
  }
  /**
   * «3D». Из плоского вида — тот же взгляд плавно отъезжает в объём, чуть подкрученный к обычному 3D; масштаб и
   * середина на экране остаются. Уже в 3D — вписать чертёж.
   */
  go3d(): void {
    if (!this.app.look) { const end = { ...this.app.cam }; this.frameCam(end); this.turnTo(this.app.cam, end, null); return; }
    this.turnTo(hint3d(this.app.cam, this.app.std, appCfg.view3dHint), null, null);
  }
  /**
   * Плавно повернуть камеру к to. end — камера в конце (масштаб и сдвиг), null — масштаб тот же, середина выбранного
   * (или чертежа) стоит на экране на месте. Пока поворачиваемся — камера свободная; target — вид в конце (null — 3D).
   * Перспектива (057) плавно приходит в 3D и уходит на плоском виде; плоскость резкости всё время — через середину.
   */
  turnTo(to: Turn, end: Cam | null, target: View | null): void {
    this.finishAnim(); this.app.look = null; this.app.snap = null;
    const c = this.app.cam, p = this.pivot(), B0 = this.app.B(), fov1 = target ? 0 : (this.app.fov3d * Math.PI) / 180;
    regauge(c, B0, dot(p, B0.f));                                     // середина — на плоскости резкости: там экран как без перспективы
    const x0 = c.cx + c.s * dot(p, B0.r), y0 = c.cy - c.s * dot(p, B0.u);
    let x1 = x0, y1 = y0, s1 = c.s;
    if (end) { const B1 = basis(end); end.fov = fov1; end.px = c.px; end.py = c.py; regauge(end, B1, dot(p, B1.f)); x1 = end.cx + end.s * dot(p, B1.r); y1 = end.cy - end.s * dot(p, B1.u); s1 = end.s; }
    const toTurn: Turn = { yaw: c.yaw + angleDiff(c.yaw, to.yaw), pitch: to.pitch };
    this.app.anim = { from: { yaw: c.yaw, pitch: c.pitch }, to: toTurn, s0: c.s, s1, fov0: c.fov ?? 0, fov1, p, x0, y0, x1, y1, t0: performance.now(), ms: this.app.turnMs, target };
    if (this.app.turnMs <= 0) { this.finishAnim(); return; }
    const step = () => { if (!this.app.anim) return; const k = Math.min(1, (performance.now() - this.app.anim.t0) / this.app.anim.ms); this.applyAnim(k); if (k < 1) requestAnimationFrame(step); else this.finishAnim(); };
    requestAnimationFrame(step);
  }
  applyAnim(k: number): void {
    const a = this.app.anim!, e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, c = this.app.cam;
    c.yaw = a.from.yaw + (a.to.yaw - a.from.yaw) * e; c.pitch = a.from.pitch + (a.to.pitch - a.from.pitch) * e; c.s = a.s0 + (a.s1 - a.s0) * e;
    c.fov = a.fov0 + (a.fov1 - a.fov0) * e;
    const B = this.app.B(), x = a.x0 + (a.x1 - a.x0) * e, y = a.y0 + (a.y1 - a.y0) * e;
    c.fd = dot(a.p, B.f); c.cx = x - c.s * dot(a.p, B.r); c.cy = y + c.s * dot(a.p, B.u);
    this.app.render();
  }
  /** Довести поворот до конца сразу (новое касание, колесо или клавиша во время поворота). */
  finishAnim(): void { const a = this.app.anim; if (!a) return; this.applyAnim(1); this.app.anim = null; this.app.look = a.target; this.app.render(); }

  /** Вокруг чего вращать 3D: середина выбранного, иначе середина всего чертежа (по его габариту). */
  pivot(): V3 {
    const ids = new Set(this.app.parts().nodes);
    if (!ids.size) for (const id of this.app.sc.nodes.keys()) ids.add(id);
    const fr = this.app.frame(); const qs = [...ids].map(id => toView(fr, this.app.sc.p(id)));
    if (!qs.length) return [0, 0, 0];
    return [0, 1, 2].map(a => (Math.min(...qs.map(q => q[a]!)) + Math.max(...qs.map(q => q[a]!))) / 2) as V3;
  }
}
