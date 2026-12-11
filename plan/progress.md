# Отчёт строителя

Новые записи сверху. Формат: дата, номер задания, что сделано, доказательство (вывод команды, адрес для проверки), что осталось или мешает.

## 2026-12-11 — T003: локальный сервер (ждёт подтверждения автора)
- Создан `serve.sh` (python3 -m http.server 8080 --bind 0.0.0.0), печатает оба адреса.
- Мак: http://localhost:8080/lab/000-hello/
- iPad (та же Wi-Fi сеть): http://192.168.0.101:8080/lab/000-hello/
- Доказательство: `curl` к обоим адресам → HTTP 200.
- Осталось: автор открывает страницу в Safari и подтверждает, что кнопка реагирует на клик и касание.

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
