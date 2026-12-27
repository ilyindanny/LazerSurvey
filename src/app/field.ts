// Ввод чисел: правка поля и табло калькулятора. Чистая логика без DOM (поведение — решения 027 и 029).
import { calcEval, calcPress } from '../shell/calc.ts';

/** Число для поля и табло: до десятой мм, минус — длинный, как на кнопке калькулятора. */
export const fmtNum = (v: number): string => String(Math.round(v * 10) / 10).replace('-', '−');

/**
 * Правка поля в фокусе. При фокусе записанное число выделено целиком: набор заменяет его, ⌫ и «C» стирают всё.
 * Стрелки (и касание поля в фокусе) снимают выделение: курсор встаёт у цифр, набор — в место курсора (к числу поля
 * можно дописать «+10»). Набор виден в поле сразу; записывает его Enter или уход с поля (это решает приложение).
 */
export class FieldEdit {
  key: string | null = null;
  input = '';
  orig = '';
  sel = false;
  /** Где курсор в наборе (без выделения). */
  pos = 0;
  /** Что-то набрано после открытия: набор виден как набор, даже совпав с прежним числом. */
  typed = false;
  /** Курсор поставило приложение (виден всегда), а ты поле ещё не трогал: Delete удаляет выбранное, а не цифры. */
  auto = false;
  open(key: string, text: string, auto = false): void { this.key = key; this.input = this.orig = text; this.sel = text !== ''; this.pos = text.length; this.typed = false; this.auto = auto; }
  close(): void { this.key = null; this.input = this.orig = ''; this.sel = false; this.pos = 0; this.typed = false; this.auto = false; }
  press(k: string): void {
    this.typed = true; this.auto = false;
    if (this.sel) { this.sel = false; this.input = k === 'back' || k === 'clear' ? '' : calcPress('', k); this.pos = this.input.length; return; }
    if (k === 'clear') { this.input = ''; this.pos = 0; return; }
    if (k === 'back') { if (this.pos > 0) { this.input = this.input.slice(0, this.pos - 1) + this.input.slice(this.pos); this.pos--; } return; }
    const head = calcPress(this.input.slice(0, this.pos), k); this.input = head + this.input.slice(this.pos); this.pos = head.length;
  }
  /** Курсор: влево, вправо, в начало, в конец. Из выделения — к началу или к концу набора. */
  move(to: 'left' | 'right' | 'home' | 'end'): void {
    this.auto = false;
    if (this.sel) { this.sel = false; this.pos = to === 'left' || to === 'home' ? 0 : this.input.length; return; }
    this.pos = to === 'home' ? 0 : to === 'end' ? this.input.length : Math.max(0, Math.min(this.input.length, this.pos + (to === 'left' ? -1 : 1)));
  }
  get dirty(): boolean { return this.input !== this.orig; }
  /** Первый Esc: вернуть записанное. */
  revert(): void { this.input = this.orig; this.sel = this.input !== ''; this.pos = this.input.length; this.typed = false; }
  /** Что набрано: число; null — не разобрать или пусто. */
  value(): number | null { return calcEval(this.input); }
}

/** Табло — обычный калькулятор: набор идёт в него, Enter — «равно», поля не трогаются (решение 027). */
export class Calc {
  on = false;
  input = '';
  hist: string[] = [];
  press(k: string): void { this.input = calcPress(this.input, k); }
  equals(): void {
    const v = calcEval(this.input);
    if (v !== null && this.input !== '') { this.log(`${this.input} = ${fmtNum(v)}`); this.input = fmtNum(v); }
  }
  log(s: string): void { this.hist.unshift(s); if (this.hist.length > 20) this.hist.length = 20; }
}
