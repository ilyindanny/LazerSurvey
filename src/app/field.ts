// Ввод чисел: правка поля и табло калькулятора. Чистая логика без DOM (поведение — решения 027 и 029).
import { calcEval, calcPress } from '../shell/calc.ts';

/** Число для поля и табло: до десятой мм, минус — длинный, как на кнопке калькулятора. */
export const fmtNum = (v: number): string => String(Math.round(v * 10) / 10).replace('-', '−');

/**
 * Правка поля в фокусе. При фокусе записанное число выделено целиком: набор заменяет его, ⌫ и «C» стирают всё.
 * Набор виден в поле сразу; записывает его Enter или уход с поля (это решает приложение).
 */
export class FieldEdit {
  key: string | null = null;
  input = '';
  orig = '';
  sel = false;
  open(key: string, text: string): void { this.key = key; this.input = this.orig = text; this.sel = text !== ''; }
  close(): void { this.key = null; this.input = this.orig = ''; this.sel = false; }
  press(k: string): void {
    if (this.sel) { this.sel = false; this.input = k === 'back' || k === 'clear' ? '' : calcPress('', k); }
    else this.input = calcPress(this.input, k);
  }
  get dirty(): boolean { return this.input !== this.orig; }
  /** Первый Esc: вернуть записанное. */
  revert(): void { this.input = this.orig; this.sel = this.input !== ''; }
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
