"""Образмерка: точка на линии касанием и меню вида (решение 086). Сервер на 5173, затем python3 e2e_obraz.py [папка].
Автор 2026-12-26: касание рядом с линией — точка на ней (линия ломается, в DXF — узел), как в «Архитектуре», но одним
касанием; касание по пустому месту, когда ничего не выбрано, — меню вида (перспектива); у точек «Перспективы» нет."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_obraz.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.render(); }})()")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => Math.hypot(...window.__v(id).map((v, k) => v - {json.dumps(q)}[k])) < 0.6) || null")
    count = lambda what: S(f"window.__app.sc.{what}.size")
    has_fov = lambda: S("document.querySelectorAll('button.fld[data-key=\"fov\"]').length") == 1

    # две стены на плане
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
    n0, l0 = count('nodes'), count('lines')

    # архитектура: одно касание у линии — выбирает линию, точки не ставит
    click([0, -2000, 0])
    check(count('nodes') == n0 and S("[...window.__app.sel][0] || ''").startswith('l:'), 'в «Архитектуре» касание у линии — выбор линии, не точка')

    # образмерка на плане: касание у стены — как в «Архитектуре» двойным: новый угол змейки ребром (низ и верх)
    pg.click('button[data-act="arch"]'); S("window.__app.sel.clear(); window.__app.render()")
    click([-1500, -1000, 0])
    check(count('nodes') == n0 + 2, f'на плане касание у стены — угол ребром: {count("nodes") - n0} точки')
    n0, l0 = count('nodes'), count('lines')
    # спереди: касание у нижней линии фронтальной стены — точка на ней, выбрана, с числами
    S("window.__app.sel.clear(); window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1000], 0.15)
    x, y = at([300, -2000, 0]); pg.mouse.click(x + 3, y - 2)                     # чуть мимо — к линии прилипает
    nid = S("(() => { const k = [...window.__app.sel][0] || ''; return k.startsWith('n:') ? k.slice(2) : null; })()")
    check(nid is not None and count('nodes') == n0 + 1, f'в образмерке касание у линии — новая точка, выбрана: {nid}')
    p = S(f"window.__v('{nid}')") if nid else [0, 0, 99]
    check(abs(p[1] + 2000) < 1e-6 and abs(p[2]) < 1e-6, f'точка на самой линии: {p}')
    check(count('lines') == l0 + 1, 'линия поделилась точкой (в DXF — узел)')
    check(S("document.querySelectorAll('button.fld[data-key^=\"m\"]').length") == 3, 'у новой точки — три числа')
    check(not has_fov(), 'у точки поля «Перспектива» нет')
    # касание по этой же точке — она, новой не встаёт
    click(p); check(count('nodes') == n0 + 1 and S("[...window.__app.sel][0]") == f'n:{nid}', 'касание по точке — она сама, новой нет')

    # меню вида: в 3D касание по пустому месту — ничего не выбрано, в меню «Вид» и перспектива
    S("window.__app.go3d(); window.__app.finishAnim()")
    pg.mouse.click(60, 860)
    check(S("window.__app.sel.size") == 0 and count('nodes') == n0 + 1, 'касание по пустому — выбор снят, точка не встала')
    check(has_fov() and 'Вид' in S("document.getElementById('menu') ? document.getElementById('menu').innerText : document.body.innerText"), 'ничего не выбрано — меню вида: «Перспектива»')
    S(f"window.__app.sel = new Set(['n:{nid}']); window.__app.render()")
    check(not has_fov(), 'выбрана точка — «Перспективы» нет')
    S("window.__app.sel.clear(); window.__app.show('top'); window.__app.finishAnim(); window.__app.render()")
    check(not has_fov(), 'прямой вид — без перспективы, поля нет')
    pg.screenshot(path=f'{OUT}/obraz.png')

    check(not errors, f'без ошибок на странице: {errors[:2]}')
    b.close()
print(f'{sum(ok)} из {len(ok)}')
