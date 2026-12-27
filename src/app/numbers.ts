// Числа в меню (решения 027, 029, 042): поля, правка в поле, запись, Enter и Tab по полям, кнопки калькулятора.
import appCfg from '../config/app.json' with { type: 'json' };
import type { App } from './app.ts';
import { colFields, vcolFields, vertFields } from './column.ts';
import { fmtNum } from './field.ts';
import { toolsOf } from './tools/index.ts';
import { vectorInto } from './tools/vector.ts';
import { isPointTool, pointToolOf } from './tools/point.ts';

/** Сколько горит нажатая кнопка калькулятора, мс. */
const FLASH_MS = 160;

/**
 * Поле ввода в меню: подпись, записанное число, что сделать с новым (вернуть текст — ошибка, поле не записано).
 * step — число шага (решение 055): набранное держит следующую точку, пока она не встанет; иначе — число величины:
 * настройка инструмента или выбранного, записывается сразу и остаётся. axis, state — число точки (066): ось лазера и
 * откуда число — замер, ждёт замера (запрос, 014) или поле. clear — что значит стёртое число (068: снять замер); нет —
 * стёртое возвращается. end — Enter записывает и выходит из поля (одно число: длина вектора), а не идёт к следующему.
 */
export interface Field { key: string; label: string; value: number | null; set: (v: number) => string | void; step?: boolean; axis?: 0 | 1 | 2; state?: 'meas' | 'wait' | 'field' | 'head'; clear?: () => string | void; end?: boolean }

export class Numbers {
  /** Нажатая кнопка калькулятора — подсвечена мгновение: меню перерисовывается, и без этого нажатия не видно. */
  flash: { key: string; t: number } | null = null;
  constructor(private app: App) {}

  /**
   * Поля меню — только там, где поведение решено (решение 042: число задаёт величину того, что сейчас делаешь,
   * направление показываешь курсором или пальцем): числа шага у начатой цепочки (длина отрезка), поля нажатого
   * инструмента и поля выбранного, которые дают инструменты.
   */
  fields(): Field[] {
    const app = this.app, out: Field[] = [];
    if (app.chain) out.push({ key: 'len', label: 'Длина', value: app.held.get('len') ?? null, step: true, set: v => app.hold('len', v) });
    out.push(...(app.current()?.fields?.(app) ?? []));
    for (const t of toolsOf(app.arch)) out.push(...(t.selFields?.(app) ?? []));            // правка выбранного — инструментами своего режима
    const pts = app.selIds('n');                                         // образмерка: числа выбранной точки (066)
    if (!app.arch && pts.length === 1 && app.sel.size === 1) {
      const id = pts[0]!;
      for (const [axis, label] of [[0, 'синий'], [1, 'зелёный'], [2, 'высота']] as const) {
        if (vectorInto(app.sc, id, axis)) continue;                      // ось даёт вектор — в меню точки «по вектору», не поле
        const m = app.measured(id, axis), head = app.sc.meas.some(x => x.kind === 'coord' && x.node === id && x.axis === axis && !!x.col);   // от шапки вертикали (099)
        out.push({ key: `m${axis}`, label, axis, value: Math.abs(m ?? app.sc.p(id)[axis]!), state: m !== null ? (head ? 'head' : 'meas') : app.sc.requested(id, axis) ? 'wait' : 'field', set: v => app.measure(id, axis, v),
          clear: m === null || head ? undefined : () => app.unmeasure(id, axis) });
      }
    }
    out.push(...vcolFields(app));                                       // вектор во всю вертикаль: шапка и длины (100)
    out.push(...colFields(app));                                        // выбранная вертикаль: шапка и столбик (099)
    if (isPointTool(app.tool) && !app.chain) out.push(...vertFields(app));   // высоты у кнопок точек (099)
    // меню вида (086): когда ничего не выбрано и ничего не рисуешь — перспектива в 3D (057); в меню точек и прочего её нет
    if (!app.look && !app.anim && !app.sel.size && !app.tool && !app.chain) out.push({ key: 'fov', label: 'Перспектива', value: app.fov3d, set: v => app.setFov(v) });
    return out;
  }
  field(key: string | null): Field | undefined { return key ? this.fields().find(f => f.key === key) : undefined; }
  /** Курсор в поле: правка прежнего поля записывается (уход с поля записывает, решение 027). Коснулся поля в фокусе —
   *  выделение снимается, курсор встаёт у цифр. */
  focusField(key: string): void {
    // число точки — та же ось, что нажатая кнопка точки: тронул другое — подсветка переходит (087)
    const ax = /^m([012])$/.exec(key); if (ax && isPointTool(this.app.tool)) this.app.tool = pointToolOf(Number(ax[1]));
    if (this.app.edit.key === key) { if (this.app.edit.sel) { this.app.edit.move('end'); this.app.render(); } else this.app.edit.auto = false; return; }
    this.commitPending(); this.app.calc.on = false;
    const f = this.field(key); if (!f) return;
    this.app.edit.open(key, f.value === null ? '' : fmtNum(f.value)); this.app.render();
  }
  /** Уход с поля: число величины записывается; число шага уже держит шаг, пока его набираешь (055) — поле просто закрывается. */
  commitPending(): void { if (this.app.edit.key) { if (!this.field(this.app.edit.key)?.step) this.applyEdit(); this.app.edit.close(); } }
  /** Набор в поле шага держит шаг сразу: видно, где встанет точка; пусто — шаг ничем не держится. */
  syncHeld(): void {
    const key = this.app.edit.key; if (!key || !this.field(key)?.step) return;
    const v = this.app.edit.input === '' ? null : this.app.edit.value();
    if (v !== null && v > 0) this.app.held.set(key, v); else this.app.held.delete(key);
  }
  /** Записать правку поля. Пустое поле этих чисел не стирает — возвращается записанное. */
  applyEdit(): boolean {
    const f = this.field(this.app.edit.key);
    if (!f) { this.app.edit.close(); return false; }
    // не трогал — нечего записывать; но набранное в незаписанное число (серое: от поля или ждёт замера) то же самое —
    // замер: совпало — тоже факт (068, 096)
    if (!this.app.edit.dirty && (this.app.edit.sel || (f.state !== 'field' && f.state !== 'wait' && f.state !== 'head'))) return true;
    if (this.app.edit.input === '') {                                  // стёр число: снять замер (068); где нечего снимать — вернуть
      if (!f.clear) { this.app.edit.revert(); return true; }
      this.app.notice = ''; const err = f.clear(); if (err) { this.app.note(err); return false; }
      return true;
    }
    const v = this.app.edit.value();
    if (v === null) { this.app.note('Не получилось посчитать — проверьте запись'); return false; }
    this.app.notice = '';                                              // прежнее сообщение — до записи: что скажет запись (пересчёт), остаётся
    const err = f.set(v);
    if (err) { this.app.note(err); return false; }                   // набор остаётся: поправить или показать курсором и снова Enter
    this.app.calc.log(`${f.label[0]!.toUpperCase()}${f.label.slice(1)} = ${fmtNum(v)}`);
    return true;
  }
  /**
   * Enter: число величины — записать и перейти к следующему полю. Число шага — точка встаёт по набранному в сторону,
   * куда показывает указатель; не показал — число держит шаг, покажи направление касанием или курсором и Enter.
   */
  enter(): void {
    if (this.app.calc.on) { this.app.calc.equals(); this.app.panel.renderMenu(); return; }
    const key = this.app.edit.key; if (!key) { if (this.app.held.size) this.app.placeStep(); return; }
    if (this.field(key)?.step) {
      if (!this.applyEdit()) { this.app.render(); return; }
      if (this.app.placeStep()) this.app.edit.close();
      this.app.render(); return;
    }
    const f0 = this.field(key)!, before = this.fields();
    if (!this.applyEdit()) { this.app.render(); return; }
    this.app.edit.close(); if (f0.end) { this.app.render(); return; }
    const next = this.next(f0, before, this.fields());
    if (next) this.app.edit.open(next.key, next.value === null ? '' : fmtNum(next.value));
    this.app.render();
  }
  /**
   * Куда Enter после поля f (before — поля до записи, now — после). Столбик вертикали и длины вектора во всю вертикаль
   * — по своему столбику по кругу, в порядке ввода (снизу вверх или сверху вниз — настройка enterUp), на шапку не
   * переходит; шапка — остаётся на ней. Числа точки — по ждущим осям (031: на другие точки не прыгает); ждущих нет — по
   * запрошенным; запросов нет — по всем трём. Остальное — к следующему полю.
   */
  next(f: Field, before: Field[], now: Field[]): Field | undefined {
    const col = colOf(f.key);
    if (col === 'head') return now.find(x => x.key === f.key);
    if (col) {
      const ring = inOrder(before.filter(x => colOf(x.key) === col)).map(x => x.key), k = ring.indexOf(f.key);
      return now.find(x => x.key === ring[(k + 1) % ring.length]);
    }
    if (/^m[012]$/.test(f.key)) {
      const ring = now.filter(x => /^m[012]$/.test(x.key)), after = (x: Field) => (Number(x.key[1]) - Number(f.key[1]) + 3) % 3 || 3;
      const pick = (xs: Field[]) => xs.sort((a, b) => after(a) - after(b))[0];
      return pick(ring.filter(x => x.state === 'wait')) ?? pick(ring.filter(x => x.axis !== undefined && this.requested(x.axis))) ?? pick(ring);
    }
    const keys = before.map(x => x.key), i = keys.indexOf(f.key);
    return now.find(x => x.key === keys[i + 1]) ?? now.find(x => x.key === f.key);
  }
  /** Ось выбранной точки запрошена (ждёт или уже дождалась своего числа). */
  private requested(axis: 0 | 1 | 2): boolean { const id = this.app.selIds('n')[0]; return !!id && this.app.sc.requested(id, axis); }
  /**
   * Где курсор, когда в меню есть поля, а курсора нет: он виден всегда — набор идёт туда, где горит. Первым — что надо
   * ввести: ждущая длина вектора; ждущая ячейка первого запрошенного столбика вертикали (с той стороны, откуда идёт
   * Enter); ждущая ось точки. Ждущих нет — первое запрошенное, потом первое поле (в столбиках — тоже с той стороны).
   */
  autoFocus(): void {
    const fs = this.fields(); if (!fs.length) return;
    const cells = inOrder(fs.filter(x => colOf(x.key) && colOf(x.key) !== 'head')), plain = fs.filter(x => !colOf(x.key));
    const lens = cells.filter(x => colOf(x.key) === 'gl'), byCol = [0, 1, 2].map(a => cells.filter(x => colOf(x.key) === `cc${a}`));
    const pts = plain.filter(x => /^m[012]$/.test(x.key));
    const f = lens.find(x => x.state === 'wait')
      ?? byCol.find(c => c.some(x => x.state === 'wait'))?.find(x => x.state === 'wait')
      ?? pts.find(x => x.state === 'wait')
      ?? byCol.find(c => c.some(x => x.state === 'meas' && this.colRequested(c)))?.[0]
      ?? pts.find(x => x.axis !== undefined && this.requested(x.axis))
      ?? lens[0] ?? byCol.find(c => c.length)?.[0] ?? plain[0] ?? fs[0];
    if (f) this.app.edit.open(f.key, f.value === null ? '' : fmtNum(f.value), true);
  }
  /** Столбик вертикали запрошен: какая-то его точка ждёт этой оси или дождалась (запрос остался). */
  private colRequested(c: Field[]): boolean { return c.some(x => { const m = /^cc:(.+):([012])$/.exec(x.key); return !!m && this.app.sc.requested(m[1]!, Number(m[2]) as 0 | 1 | 2); }); }
  /** Tab и стрелки — по полям меню; уход записывает правку. */
  stepField(dir: 1 | -1): void {
    const keys = this.fields().map(f => f.key); if (!keys.length) return;
    const i = this.app.edit.key ? keys.indexOf(this.app.edit.key) : -1;
    const j = Math.max(0, Math.min(keys.length - 1, i + dir)); if (keys[j] !== this.app.edit.key) this.focusField(keys[j]!);
  }
  /** Кнопка калькулятора или клавиша: в табло, в поле в фокусе, иначе — в первое поле меню. */
  pressKey(k: string): void {
    this.flash = { key: k, t: performance.now() };
    setTimeout(() => { if (this.flash && performance.now() - this.flash.t >= FLASH_MS) { this.flash = null; this.app.panel.renderMenu(); } }, FLASH_MS + 10);
    if (k === 'enter') { this.enter(); return; }
    if (this.app.calc.on) { this.app.calc.press(k); this.app.panel.renderMenu(); return; }
    if (!this.app.edit.key) { this.autoFocus(); if (!this.app.edit.key) return; }
    this.app.edit.press(k); this.syncHeld(); this.app.render();
  }
}

/** Столбик поля: ячейки вертикали по оси (cc0, cc1, cc2), длины вектора во всю вертикаль (gl), шапки (head); иначе — нет. */
function colOf(key: string): string | undefined {
  if (/^ch[01]$/.test(key) || key === 'gh') return 'head';
  const m = /^cc:.+:([012])$/.exec(key); if (m) return `cc${m[1]}`;
  return key.startsWith('gl:') ? 'gl' : undefined;
}
/** Ячейки столбиков в порядке ввода: в меню они сверху вниз; Enter идёт снизу вверх, если так в настройке (enterUp). */
function inOrder(fs: Field[]): Field[] { return appCfg.enterUp ? [...fs].reverse() : fs; }
