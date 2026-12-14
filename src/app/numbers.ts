// Числа в меню (решения 027, 029, 042): поля, правка в поле, запись, Enter и Tab по полям, кнопки калькулятора.
import type { App } from './app.ts';
import { fmtNum } from './field.ts';
import { TOOLS } from './tools/index.ts';

/** Поле ввода в меню: подпись, записанное число, что сделать с новым (вернуть текст — ошибка, поле не записано). */
export interface Field { key: string; label: string; value: number | null; set: (v: number) => string | void }

export class Numbers {
  constructor(private app: App) {}

  /**
   * Поля меню — только там, где поведение решено (решение 042: число задаёт величину того, что сейчас делаешь,
   * направление показываешь курсором): длина следующего отрезка у начатой цепочки, поля нажатого инструмента и поля
   * выбранного, которые дают инструменты.
   */
  fields(): Field[] {
    const app = this.app, out: Field[] = [];
    if (app.chain) out.push({ key: 'len', label: 'Длина', value: null, set: v => app.placeByLength(v) });
    out.push(...(app.current()?.fields?.(app) ?? []));
    for (const t of TOOLS) out.push(...(t.selFields?.(app) ?? []));
    return out;
  }
  field(key: string | null): Field | undefined { return key ? this.fields().find(f => f.key === key) : undefined; }
  /** Курсор в поле: правка прежнего поля записывается (уход с поля записывает, решение 027). */
  focusField(key: string): void {
    if (this.app.edit.key === key) return;
    this.commitPending(); this.app.calc.on = false;
    const f = this.field(key); if (!f) return;
    this.app.edit.open(key, f.value === null ? '' : fmtNum(f.value)); this.app.render();
  }
  commitPending(): void { if (this.app.edit.key) { if (this.app.edit.key !== 'len') this.applyEdit(); this.app.edit.close(); } }
  /** Записать правку поля. Пустое поле этих чисел не стирает — возвращается записанное. */
  applyEdit(): boolean {
    const f = this.field(this.app.edit.key);
    if (!f) { this.app.edit.close(); return false; }
    if (!this.app.edit.dirty) return true;
    if (this.app.edit.input === '') { this.app.edit.revert(); return true; }
    const v = this.app.edit.value();
    if (v === null) { this.app.note('Не получилось посчитать — проверьте запись'); return false; }
    const err = f.set(v);
    if (err) { this.app.note(err); return false; }                   // набор остаётся: поправить или показать курсором и снова Enter
    this.app.calc.log(`${f.label[0]!.toUpperCase()}${f.label.slice(1)} = ${fmtNum(v)}`);
    this.app.notice = '';
    return true;
  }
  /** Enter: записать и перейти к следующему полю; длина отрезка — записать и ждать следующую. */
  enter(): void {
    if (this.app.calc.on) { this.app.calc.equals(); this.app.panel.renderMenu(); return; }
    const key = this.app.edit.key; if (!key) return;
    const keys = this.fields().map(f => f.key); const i = keys.indexOf(key);
    if (!this.applyEdit()) { this.app.render(); return; }
    this.app.edit.close();
    const now = this.fields(); const next = key === 'len' ? undefined : now.find(f => f.key === keys[i + 1]) ?? now.find(f => f.key === key);
    if (next) this.app.edit.open(next.key, next.value === null ? '' : fmtNum(next.value));
    this.app.render();
  }
  /** Tab и стрелки — по полям меню; уход записывает правку. */
  stepField(dir: 1 | -1): void {
    const keys = this.fields().map(f => f.key); if (!keys.length) return;
    const i = this.app.edit.key ? keys.indexOf(this.app.edit.key) : -1;
    const j = Math.max(0, Math.min(keys.length - 1, i + dir)); if (keys[j] !== this.app.edit.key) this.focusField(keys[j]!);
  }
  /** Кнопка калькулятора или клавиша: в табло, в поле в фокусе, иначе — в первое поле меню. */
  pressKey(k: string): void {
    if (k === 'enter') { this.enter(); return; }
    if (this.app.calc.on) { this.app.calc.press(k); this.app.panel.renderMenu(); return; }
    if (!this.app.edit.key) { const f = this.fields()[0]; if (!f) return; this.focusField(f.key); }
    this.app.edit.press(k); this.app.render();
  }
}
