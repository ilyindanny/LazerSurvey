// Калькулятор: единственный ввод чисел. Чистая логика без DOM.

const OPS = ['+', '−', '×', '÷'];

/** Нажатие клавиши на строку ввода. Клавиши: цифры, '.', '+', '−', '×', '÷', 'back', 'clear'. */
export function calcPress(input: string, key: string): string {
  if (key === 'clear') return '';
  if (key === 'back') return input.slice(0, -1);
  if (/^[0-9]$/.test(key)) return input + key;
  if (key === '.') {
    const tail = input.split(/[+−×÷]/).pop() ?? '';
    if (tail.includes('.')) return input;
    return input + (tail === '' ? '0.' : '.');
  }
  if (OPS.includes(key)) {
    if (input === '') return key === '−' ? '−' : input; // знак минус в начале допустим
    const last = input.slice(-1);
    if (OPS.includes(last)) return input.length === 1 ? input : input.slice(0, -1) + key;
    return input + key;
  }
  return input;
}

/** Значение выражения; null, если пусто или не разобрать. Результат округляется до 0.01 мм. */
export function calcEval(input: string): number | null {
  const s = input.replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/');
  if (s.trim() === '') return null;
  let i = 0;
  const peek = () => s[i];
  function number(): number | null {
    let neg = false;
    while (peek() === '-' || peek() === '+') { if (peek() === '-') neg = !neg; i++; }
    const m = /^[0-9]*\.?[0-9]+|^[0-9]+\.?/.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    const v = parseFloat(m[0]);
    return neg ? -v : v;
  }
  function term(): number | null {
    let a = number();
    if (a === null) return null;
    while (peek() === '*' || peek() === '/') {
      const op = s[i++];
      const b = number();
      if (b === null) return null;
      if (op === '/' && b === 0) return null;
      a = op === '*' ? a * b : a / b;
    }
    return a;
  }
  function expr(): number | null {
    let a = term();
    if (a === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = s[i++];
      const b = term();
      if (b === null) return null;
      a = op === '+' ? a + b : a - b;
    }
    return a;
  }
  const v = expr();
  if (v === null || i !== s.length || !Number.isFinite(v)) return null;
  return Math.round(v * 100) / 100;
}
