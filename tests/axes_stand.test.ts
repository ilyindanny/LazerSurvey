// Стенд растяжки по осям (research/021-axes, решение 074): каждая мера — в пределах порога. Поле приложения пока
// прежнее (071/073); этот стенд — договор для нового.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axesRows } from '../research/021-axes/cases.ts';

for (const r of axesRows()) test(`растяжка по осям: ${r.name}`, () => {
  assert.ok(r.got <= r.limit + 1e-12, `${r.measure}: ${r.got} при пороге ${r.limit}`);
});
