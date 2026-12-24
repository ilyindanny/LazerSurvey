"""Этап 1 нового приложения: проверка в браузере (Chromium). Запуск: сервер разработки на 5173, затем python3 e2e.py [папка для снимков]."""
import sys, json
from playwright.sync_api import sync_playwright

URL = 'http://localhost:5173/'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(cond, what):
    ok.append((bool(cond), what)); print(('ok   ' if cond else 'FAIL ') + what)

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL); pg.wait_for_function('window.__app')
    # чистая база
    pg.evaluate("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app')
    S = lambda js: pg.evaluate(js)
    # точка экрана для координат вида — через камеру приложения
    install = """() => { window.__app.turnMs = 0; window.__scr = (q) => window.__app.screenOf(q);
      window.__v = (id) => { const a = window.__app, f = a.frame(), p = a.sc.p(id), r = [0,1,2].map(k => p[k] - f.origin[k]);
        const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [d(r, f.x), d(r, f.y), d(r, f.z)].map(x => Math.round(x)); }; }"""
    # узлы в координатах вида (лазер стоит над нулём на высоте горизонта — в его системе числа другие)
    vw = lambda: pg.evaluate("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    pg.evaluate(install)
    at = lambda q: pg.evaluate(f"window.__scr({json.dumps(q)})")
    def click(q, dbl=False):
        x, y = at(q); pg.mouse.click(x, y, click_count=2 if dbl else 1)
    check(S("(window.__app.look ? window.__app.look.name : '3D')") == 'Сверху', 'открывается вид сверху')
    pg.click('button[data-tool="line"]')
    # П: (0,0) → (2000,0) → (2000,-1500) в виде сверху; вглубь = −y
    for q in [[0, 0, 0], [2000, 0, 0], [2000, -1500, 0]]: click(q)
    pg.keyboard.press('Escape')
    check(S("window.__app.sc.lines.size") == 2, 'сверху нарисованы две линии')
    check(S("[...window.__app.sc.lines.values()].some(l => [l.a, l.b].some(n => window.__v(n).every(v => v === 0)))"), 'первая линия начата в нуле (там — обычный узел, 069)')
    pts = vw()
    check([2000, 0, 0] in pts, f'узел встал на сетку: {pts}')
    pg.screenshot(path=f'{OUT}/app_top.png')
    # спереди: вертикаль от узла (2000,0,0) вверх на 2000
    S("window.__app.show('front')")
    check(S("(window.__app.look ? window.__app.look.name : '3D')") == 'Спереди', 'вид спереди')
    # чертёж плоский — вписан узко по высоте; отдалиться, чтобы было куда тянуть вверх
    pg.mouse.move(500, 500); pg.keyboard.down('Control'); pg.mouse.wheel(0, 100); pg.keyboard.up('Control')
    click([2000, 0, 0]); click([2000, 0, 2000]); pg.keyboard.press('Escape')
    check(S("window.__app.sc.lines.size") == 3, 'спереди дорисована вертикаль')
    hi = next((v for v in vw() if v[2] == 2000), None)
    check(hi == [2000, 0, 2000], f'верхний узел над нижним (вдоль 2000, вглубь 0, высота 2000): {hi}')
    pg.screenshot(path=f'{OUT}/app_front.png')
    # 3D: поворот перетаскиванием по пустому месту
    pg.click('button[data-act="view3d"]')
    yaw0 = S("window.__app.cam.yaw"); pg.mouse.move(300, 700); pg.mouse.down(); pg.mouse.move(380, 690); pg.mouse.up()
    check(S("window.__app.cam.yaw") != yaw0, '3D поворачивается')
    pg.screenshot(path=f'{OUT}/app_3d.png')
    # в 3D линия — между узлами (инструмент «Линия» всё ещё нажат)
    check(S("window.__app.tool") == 'line', 'инструмент остаётся нажатым при смене вида')
    click([2000, 0, 2000]); click([0, 0, 0]); pg.keyboard.press('Escape')
    check(S("window.__app.sc.lines.size") == 4, 'в 3D линия между двумя узлами')
    x, y = 600, 820; pg.mouse.click(x, y)
    check(S("window.__app.sc.lines.size") == 4, 'в 3D касание мимо узлов линии не ставит')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    # отмена и возврат
    pg.keyboard.press('Meta+z'); check(S("window.__app.sc.lines.size") == 3, 'Cmd+Z отменяет')
    pg.keyboard.press('Meta+Shift+z'); check(S("window.__app.sc.lines.size") == 4, 'Cmd+Shift+Z возвращает')
    # вид по линии: выбрать линию сверху и открыть вид вдоль неё
    S("window.__app.show('top')")
    click([1000, 0, 0])
    check(S("[...window.__app.sel][0]?.startsWith('l:')"), 'касание линии выделяет её')
    # линия в плоскости лазера, остальное нарисовано за ней, вглубь: с плана она видна ребром — смотришь на неё из
    # середины чертежа, к лазеру (076)
    pg.click('button[data-act="ortho"]'); check(S("(window.__app.look ? window.__app.look.name : '3D')") == 'Сзади', 'вид по выбранной линии — на её стену, из середины чертежа (сзади)')
    pg.screenshot(path=f'{OUT}/app_line.png')
    # тащить узел сверху: (2000,-1500) → (2500,-1500); тянется только выбранное (051) — сначала коснуться узла
    S("window.__app.show('top')"); pg.keyboard.press('Escape')
    x0, y0 = at([2000, -1500, 0]); x1, y1 = at([2500, -1500, 0]); pg.mouse.click(x0, y0)
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, y0, steps=3); pg.mouse.move(x1, y1, steps=3); pg.mouse.up()
    moved = next((v for v in vw() if v[1] == -1500), None)
    check(moved == [2500, -1500, 0], f'узел перетащен в (вдоль 2500, вглубь 1500): {moved}')
    pg.keyboard.press('Meta+z'); back = [2000, -1500, 0] in vw()
    check(back, 'перетаскивание — один шаг отмены')
    # удаление: выделить линию и Delete — висячий узел уходит вместе с ней
    n0 = S("window.__app.sc.nodes.size"); click([2000, -750, 0]); pg.keyboard.press('Delete')
    check(S("window.__app.sc.lines.size") == 3 and S("window.__app.sc.nodes.size") == n0 - 1, 'удалена линия и её висячий узел')
    # ноль — знак вида, не узел (069): ни выбрать, ни удалить нечего (сверху над ним лазер — касание берёт лазер, он не удаляется)
    click([0, 0, 0]); pg.keyboard.press('Delete')
    check(S("!!window.__app.sc.zero && !window.__app.sc.nodes.has('zero')"), 'ноль на месте, и он не узел')
    check(not any(k == 'n:zero' for k in S("[...window.__app.sel]")), 'ноль не выбирается: это знак')
    # перезагрузка: всё на месте
    pg.wait_for_timeout(500); n_lines = S("window.__app.sc.lines.size"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(install)
    check(S("window.__app.sc.lines.size") == n_lines, 'после перезагрузки чертёж на месте')
    # DXF
    with pg.expect_download() as d: pg.click('button[data-act="dxf"]')
    txt = open(d.value.path()).read()
    check(txt.count('\nLINE\n') == n_lines and txt.rstrip().endswith('EOF'), 'DXF: все линии, файл цел')
    check(not errors, f'ошибок на странице нет {errors}')
    # телефон: касания — два пальца двигают сцену
    b.close()
print(f"\n{sum(1 for c, _ in ok if c)} из {len(ok)}")
sys.exit(0 if all(c for c, _ in ok) else 1)
