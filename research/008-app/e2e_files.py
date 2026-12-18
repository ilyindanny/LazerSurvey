"""Объекты, зоны, файл (шаг Б). Сервер на 5173, затем python3 e2e_files.py [папка].
Вверху — имя объекта и зоны; касание — список. В Зоне 1 линия; «+ зона» — пустая Зона 2, в ней своя линия; назад в
Зону 1 — её линия на месте. Имя объекта правится в строке. «Сохранить файл» — объект целиком (обе зоны), имя файла —
объект и дата. «+ объект» — пустой Объект 2. «Открыть файл» — объект встаёт рядом («(загружен)»), его зона с той же
линией; свои объекты целы. Перезапуск — открыт тот же объект и зона."""
import sys, json, datetime
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_files.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True); pg = ctx.new_page()
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    top = lambda: S("document.querySelector('button[data-act=\"files\"]').textContent")
    lines = lambda: S("window.__app.sc.lines.size")
    def draw_line(a, c):
        pg.click('button[data-tool="line"]'); click(a); click(c); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
        if S("window.__app.tool"): pg.click('button[data-tool="line"]')

    check(top() == 'Объект 1 · Зона 1', f'вверху — объект и зона: {top()}')
    draw_line([0, 0, 0], [1000, 0, 0]); check(lines() == 1, 'в Зоне 1 линия')
    pg.click('button[data-act="files"]')
    check(S("!!document.getElementById('files')"), 'касание по имени — список объектов и зон')
    pg.click('button[data-act="newzone"]'); pg.wait_for_function("document.querySelector('button[data-act=\"files\"]').textContent === 'Объект 1 · Зона 2'")
    check(lines() == 0 and 'Зона 2' in top(), f'«+ зона» — открыта пустая Зона 2: {top()}')
    pg.click('button[data-act="files"]'); draw_line([0, -500, 0], [1500, -500, 0]); draw_line([1500, -500, 0], [1500, -1500, 0])
    check(lines() == 2, 'в Зоне 2 свои две линии')
    pg.click('button[data-act="files"]'); pg.click('button[data-act="zone"]'); pg.wait_for_function("document.querySelector('button[data-act=\"files\"]').textContent === 'Объект 1 · Зона 1'")
    check(lines() == 1 and S("!window.__app.hist.canUndo"), 'назад в Зону 1 — её линия на месте, отмена — своя')
    # имя объекта — в строке
    pg.fill('input[data-rename^="o:"]', 'Иванова, Лесная 5'); pg.keyboard.press('Enter'); pg.wait_for_function("document.querySelector('button[data-act=\"files\"]').textContent.startsWith('Иванова')")
    check(top() == 'Иванова, Лесная 5 · Зона 1', f'имя объекта поменялось: {top()}')
    pg.screenshot(path=f'{OUT}/files_list.png')
    # сохранить файл — объект целиком
    with pg.expect_download() as dl: pg.click('button[data-act="savefile"]')
    d = dl.value; path = f'{OUT}/{d.suggested_filename}'; d.save_as(path)
    day = datetime.date.today().isoformat()
    check(d.suggested_filename == f'Иванова Лесная 5 {day}.json', f'имя файла — объект и дата: {d.suggested_filename}')
    bk = json.load(open(path, encoding='utf-8'))
    check(bk['format'] == 'laser-survey-object' and [z['name'] for z in bk['object']['zones']] == ['Зона 1', 'Зона 2'], 'в файле объект и обе его зоны')
    z2 = json.loads(bk['object']['zones'][1]['doc'])
    check(len(z2['scene']['lines']) == 2, 'в файле — чертёж зоны (две линии Зоны 2)')
    # новый объект — пустой
    pg.click('button[data-act="newobject"]'); pg.wait_for_function("document.querySelector('button[data-act=\"files\"]').textContent === 'Объект 2 · Зона 1'")
    check(lines() == 0 and top() == 'Объект 2 · Зона 1', f'«+ объект» — пустой Объект 2: {top()}')
    # открыть файл — встаёт рядом, ничего не затирает
    pg.set_input_files('#openFile', path); pg.wait_for_function("document.querySelector('button[data-act=\"files\"]').textContent.includes('(загружен)')")
    check(top() == 'Иванова, Лесная 5 (загружен) · Зона 1' and lines() == 1, f'открыт файл: объект рядом со своими, его Зона 1 с линией: {top()}')
    check(S("window.__app.lib.index.objects.map(o => o.name)") == ['Иванова, Лесная 5', 'Объект 2', 'Иванова, Лесная 5 (загружен)'], 'свои объекты целы')
    # перезапуск — тот же объект и зона
    pg.wait_for_timeout(500); pg.reload(); pg.wait_for_function('window.__app')
    check(S("document.querySelector('button[data-act=\"files\"]').textContent") == 'Иванова, Лесная 5 (загружен) · Зона 1' and S("window.__app.sc.lines.size") == 1, 'перезапуск — открыт тот же объект и зона')
    # чужой файл — сказано, ничего не сломано
    open(f'{OUT}/not-survey.json', 'w').write('{"a": 1}')
    pg.click('button[data-act="files"]'); pg.set_input_files('#openFile', f'{OUT}/not-survey.json'); pg.wait_for_timeout(300)
    check('Не открылось' in (S("window.__app.notice") or '') and S("window.__app.lib.index.objects.length") == 3, f'чужой файл — в меню сказано, объекты целы: {S("window.__app.notice")}')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
