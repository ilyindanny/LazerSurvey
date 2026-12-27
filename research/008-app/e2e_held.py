"""Числа шага (решение 055, research/014-fields). Сервер на 5173, затем python3 e2e_held.py [папка].
Случай автора: на телефоне набрал длину, потом пальцем в стороне показывает направление — длина держится, далеко
тоже ловятся направляющие; отпустил — точка встала на набранной длине. Мышью — то же; Esc отпускает число;
число величины (высота стены) записывается при уходе с поля и остаётся."""
import sys, json, math
from playwright.sync_api import sync_playwright
def focus(pg, key, sel, prefix=False, how='click'):
    """Поле в фокусе с выделенным числом — набор и так заменит его (курсор виден всегда, 121); касание поставило бы курсор у цифр."""
    k = pg.evaluate('window.__app.edit.key') or ''
    if (k.startswith(key) if prefix else k == key) and pg.evaluate('window.__app.edit.sel || window.__app.edit.input === ""'): return
    getattr(pg, how)(sel)
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_held.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1366, 'height': 900}, has_touch=True)
    ctx.add_init_script("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })")
    pg = ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js, arg=None: pg.evaluate(js, arg)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def hover(q): x, y = at(q); pg.mouse.move(x, y)
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => JSON.stringify(window.__v(id)) === JSON.stringify({json.dumps(q)})) || null")
    held = lambda: S("window.__app.held.get('len') ?? null")
    snap = lambda: S("window.__app.snap && window.__app.heldAt(window.__app.snap) && { kind: window.__app.heldAt(window.__app.snap).kind, q: window.__app.heldAt(window.__app.snap).q.map(v => Math.round(v * 10) / 10) }")
    cdp = ctx.new_cdp_session(pg); pt = lambda x, y: [{'x': x, 'y': y, 'id': 1, 'radiusX': 1, 'radiusY': 1, 'force': 1}]
    def finger(q0, q1, seen=None):
        """Палец: нажал в q0, повёл к q1, отпустил. seen — что было видно перед тем, как отпустил."""
        x0, y0 = at(q0); x1, y1 = at(q1)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x0, y0)})
        for k in range(1, 11): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x0 + (x1 - x0) * k / 10, y0 + (y1 - y0) * k / 10)}); pg.wait_for_timeout(15)
        for _ in range(3): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x1, y1)}); pg.wait_for_timeout(40)
        v = snap()                                                 # прицелился — палец стоит (иначе эмулятор считает это броском)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(50)
        return v
    keys = lambda s: [pg.tap(f'button[data-act="key"][data-key="{c}"]') for c in s]

    center([1000, -1000, 0], 0.15)
    # --- мышь: набрал 600, повёл далеко в сторону — точка держится на 600; коснулся там — встала на 600 ---
    pg.click('button[data-tool="line"]'); click([0, 0, 0]); n0 = S("window.__app.sc.lines.size")
    pg.keyboard.type('600'); check(held() == 600, 'набрал 600 — длина держит шаг сразу')
    hover([3000, 37, 0]); sn = snap()
    check(sn and sn['kind'] == 'held' and sn['q'] == [600, 0, 0], f'курсор далеко — точка на 600 в его сторону (ортогональ ловится): {sn}')
    check('держит' in pg.inner_text('#menu .card.tool'), 'в поле видно, что длина держит шаг (поле — в карточке инструмента, 100)')
    click([3000, 37, 0])
    check(node_at([600, 0, 0]) is not None and S("window.__app.sc.lines.size") == n0 + 1, 'коснулся далеко — отрезок 600')
    check(held() is None, 'шаг сделан — длина отпустила, следующий шаг свой')
    # Esc отпускает набранное: первый — набор, дальше — цепочка (из поля не выходят: курсор виден всегда, 121)
    pg.keyboard.type('450'); check(held() == 450, 'набрал 450')
    pg.keyboard.press('Escape'); check(held() is None and S("window.__app.chain") is not None, 'Esc — число отпустило, цепочка идёт')
    pg.keyboard.press('Escape'); check(S("window.__app.chain") is None, 'ещё Esc — цепочка кончилась')
    # мышью, как в AutoCAD: курсор показывает направление, набор и Enter — отрезок за отрезком, курсор не трогаешь
    click([0, -1000, 0]); hover([3000, -1010, 0])
    pg.keyboard.type('500'); pg.keyboard.press('Enter'); pg.keyboard.type('300'); pg.keyboard.press('Enter')
    check(node_at([500, -1000, 0]) is not None and node_at([800, -1000, 0]) is not None, 'мышью: 500 Enter, 300 Enter — два отрезка туда, куда смотрит курсор')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

    # --- палец: набрал на калькуляторе 600, пальцем в стороне показал направление, отпустил — точка на 600 ---
    S("window.__app.setTool(null); window.__app.sel.clear(); window.__app.render()")
    pg.tap('button[data-tool="line"]'); x, y = at([0, -2000, 0]); pg.touchscreen.tap(x, y)
    check(S("window.__app.chain") is not None, 'пальцем начата линия')
    keys('600'); check(held() == 600, 'набрал 600 кнопками калькулятора')
    n1 = S("window.__app.sc.lines.size")
    sn = finger([1500, -2600, 0], [30, -4500, 0])                 # в стороне и далеко; почти вниз
    check(sn and sn['kind'] == 'held' and sn['q'] == [0, -2600, 0], f'палец в стороне — длина держится, направление ровно по ортогонали: {sn}')
    check(node_at([0, -2600, 0]) is not None and S("window.__app.sc.lines.size") == n1 + 1, 'отпустил — отрезок 600, а не туда, где палец')
    # палец, поставивший точку, направление отдал: следующий Enter ждёт, пока покажешь
    keys('400'); pg.tap('button[data-act="key"][data-key="enter"]')
    check(S("window.__app.sc.lines.size") == n1 + 1 and held() == 400 and 'Покажи, куда' in pg.inner_text('#info'), 'пальцем: 400 и Enter — ждёт направления, длина держит')
    finger([700, -2600, 0], [2600, -2620, 0])
    check(node_at([400, -2600, 0]) is not None and S("window.__app.sc.lines.size") == n1 + 2, 'показал пальцем и отпустил — отрезок 400')
    pg.screenshot(path=f'{OUT}/held_touch.png')
    # без числа — как прежде: точка там, где отпустил
    finger([800, -2900, 0], [1200, -2900, 0])
    check(node_at([1200, -2900, 0]) is not None, 'без набранного — точка там, где отпустил')
    S("window.__app.setTool(null)")

    # --- число величины: высота стены записывается, когда коснулся чертежа, и остаётся; длина стены держит шаг ---
    pg.tap('button[data-tool="wall"]'); center([1000, -1000, 0], 0.15)
    focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'tap'); keys('2600')
    x, y = at([3000, 0, 0]); pg.touchscreen.tap(x, y)
    check(S("window.__app.current().height") == 2600 and held() is None, 'высота стены записана касанием чертежа и не держит шаг')
    keys('1000'); finger([3000, -500, 0], [3000, -3000, 0])
    w = S("window.__app.z.walls[0]")
    check(w and w['height'] == 2600 and len(w['faces']) == 1 and node_at([3000, -1000, 0]) is not None, 'стена 1000 по набранной длине, пальцем — направление')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
