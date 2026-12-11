# Отчёт строителя

Новые записи сверху. Формат: дата, номер задания, что сделано, доказательство (вывод команды, адрес для проверки), что осталось или мешает.

## 2026-12-12 — T005: ядро v4, минимум
- `src/core/types.ts` (оси b/g/h, происхождение author|field), `src/core/model.ts` (точка, вектор, линия с шапкой, `solve()`), `src/core/cloud.ts` (DensityCloud3D и FloorSurface из `legacy/v3-core` без изменений; из tsconfig убран `noUncheckedIndexedAccess`, потому что старый код под ним не компилируется).
- Точка: одна сущность, три оси; у оси запрос, собственное число, задающий источник (свои числа / один вектор / никто → поле), проверки считаются из остальных чисел. Вектор заполняет ровно одну ось (свой цвет), прямой по умолчанию: поперечная ось цели берётся от источника. Первый способ, которым начали мерить, задаёт (019); `setSetter` переключает исключающе; кольца запрещены по графу (`canBeSetter`). Удаление вектора каскада не даёт (002). Шагов и статусов точности нет (018).
- Тесты: `npm test` → tests 16, pass 16, fail 0 (`tests/scenario03.test.ts` — сценарий 03 в числах, `tests/model.test.ts` — правила модели). `npm run typecheck` чисто.
- Сценарий 03 проверяет: правые точки b = 600 и g = g источника + длина; высоты у всех точек из поля; проверочный вектор не перебивает задающий (diff 7); удаление вектора оставляет точки, ось падает на поле.
- Ограничение: поле пока берёт опорой каждую точку с хоть одним числом автора, а недостающие оси опоры берёт с эскиза. Поведение поля вне опор — предмет исследования `research/001-field`.

## 2026-12-12 — T004: каркас приложения
- Vite 6 + TypeScript (strict, noUncheckedIndexedAccess), без фреймворков. Папки `src/core`, `src/ui`, `src/config` (`theme.json` — из v3 как стартовые значения, `defaults.json`), `tests`. `serve.sh` оставлен для `lab/`.
- Скрипты: `npm run dev` (vite --host), `npm test` (node:test через `--experimental-strip-types`, без vitest), `npm run typecheck`, `npm run build`.
- Доказательство: `npm test` → pass 1, fail 0; `typecheck` и `build` без ошибок. Пустая страница открывается в Safari/браузере без ошибок в консоли (проверено во встроенном браузере).
- Адреса: Мак http://localhost:5173/ · iPad http://192.168.0.101:5173/ (оба отвечают HTTP 200 по curl; на iPad страницу не открывал).
- Нюанс: Vite сканировал `legacy/` и падал на `app.js`; в `vite.config.ts` задал `optimizeDeps.entries: ['index.html']`.
- npm предупреждает, что postinstall esbuild заблокирован; сборка и dev от этого работают.

## 2026-12-11 — T003: локальный сервер
- Создан `serve.sh` (python3 -m http.server 8080 --bind 0.0.0.0), печатает оба адреса.
- Мак: http://localhost:8080/lab/000-hello/
- iPad (та же Wi-Fi сеть): http://192.168.0.101:8080/lab/000-hello/
- Доказательство: `curl` к обоим адресам → HTTP 200.
- Автор подтвердил: страница открылась, кнопка реагирует.

## 2026-12-11 — T002: старые тесты v3
- Node v26.15.0. Запуск из `legacy/v3-core`: `node --experimental-strip-types --no-warnings tests/<файл>.ts`. Ничего не исправлял.
- `core_v3.test.ts` → `ALL_TS_V3_CORE_TESTS_AND_20K_FUZZ_PASSED`
- `export_v3.test.ts` → `ALL_EXPORT_V3_TESTS_PASSED`
- `step3_ui_and_3d.test.ts` → `ALL_STEP3_UI_AND_3D_CHECKS_PASSED`
- `step4_final.test.ts` → `ALL_STEP4_FINAL_TESTS_PASSED`

## 2026-12-11 — T001: git и первый коммит
- `git init -b main`, `.gitignore` (node_modules, .DS_Store, dist, *.log), всё содержимое закоммичено.
- Доказательство: `git log --oneline` → `277cee4 T001: git init, .gitignore, первый коммит`; `git status` → `nothing to commit, working tree clean`.
- Добавлен remote `origin` → https://github.com/ilyindanny/LazerSurvey.git. Push не делал: не просили.
