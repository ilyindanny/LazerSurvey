// Стенд поля (research/020-field, шаг В): печатает таблицу — случай, мера, порог, вышло, да/нет.
// Запуск: node --experimental-strip-types --no-warnings research/020-field/stand.ts
// Для подбора цен: FIELD='{"bend":1}' node … stand.ts. Тот же стенд как тест — tests/field_stand.test.ts.
// Случайные комнаты («само не портит») — fuzz.ts; в стенде их 30, отдельно — сколько угодно: node … fuzz.ts 200.
import { FIELD } from '../../src/engine/field.ts';
import { standRows } from './cases.ts';

const rows = standRows({ ...FIELD, ...JSON.parse(process.env.FIELD ?? '{}') });
const w = Math.max(...rows.map(r => r.name.length));
console.log(`${'случай'.padEnd(w)} | мера | порог | вышло | ок`);
for (const r of rows) console.log(`${r.name.padEnd(w)} | ${r.what} | ${r.limit} | ${r.got.toFixed(2)} | ${r.got <= r.limit ? 'да' : 'НЕТ'}`);
