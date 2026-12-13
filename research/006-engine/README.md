# 006 — движок: прогоны и рисунок

Черновые прогоны движка `src/engine/` (архитектура — `docs/engine/architecture.md`, проверки — `tests/engine_*.test.ts`).

- `try1.ts` — одна стена: сдвиг одним числом, поворот двумя, продолжение прямой.
- `try2.ts` — ниша (ортогональ и косой вектор), окно при уехавшем углу, косой верх стены, балка под потолком, вертикальный вектор.
- `try3.ts` — «вдвинуть» и пересчёт после него, кубики, комната, векторы, опечатка.
- `figs.ts` → `figs.json` → `figs.py` → `fig_engine.png` — четыре случая: чертёж до пересчёта (пунктир) и после.

Запуск из корня проекта: `node --experimental-strip-types --no-warnings research/006-engine/try2.ts`;
рисунок: `node --experimental-strip-types --no-warnings research/006-engine/figs.ts && python3 research/006-engine/figs.py`.
