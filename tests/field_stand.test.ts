// Поле одной моделью (решение 071): стенд research/020-field — каждый случай в пределах своего порога.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD } from '../src/engine/field.ts';
import { standRows } from '../research/020-field/cases.ts';

for (const r of standRows(FIELD)) test(`стенд поля: ${r.name}`, () => assert.ok(r.got <= r.limit, `${r.what}: ${r.got.toFixed(2)} при пороге ${r.limit}`));
