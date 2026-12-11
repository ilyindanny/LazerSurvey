# Отчёт строителя

Новые записи сверху. Формат: дата, номер задания, что сделано, доказательство (вывод команды, адрес для проверки), что осталось или мешает.

## 2026-12-11 — T001: git и первый коммит
- `git init -b main`, `.gitignore` (node_modules, .DS_Store, dist, *.log), всё содержимое закоммичено.
- Доказательство: `git log --oneline` → `277cee4 T001: git init, .gitignore, первый коммит`; `git status` → `nothing to commit, working tree clean`.
- Добавлен remote `origin` → https://github.com/ilyindanny/LazerSurvey.git. Push не делал: не просили.
