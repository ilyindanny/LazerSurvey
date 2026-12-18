"""Числа точки и пересчёт (этап 4.2, решение 066). Сервер на 5173, затем python3 e2e_measure.py [папка].
Случай автора: три стены, на фронтальной — труба вентиляции (точек не мерил). Образмерка: у угла фронтальной стены
вводишь число вглубь — стена переезжает целиком, труба едет с ней, на прежнем месте от края и от пола. Точки трубы —
точки стены. Ввод без знака; введённое — ярко, от поля — серым; Ctrl+Z возвращает."""
import sys, json, math
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_measure.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => Math.hypot(...window.__v(id).map((v, k) => v - {json.dumps(q)}[k])) < 0.6) || null")
    v_of = lambda nid: S(f"window.__v('{nid}')")

    # три стены
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0], [1500, 0, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    # спереди, рабочая плоскость — фронтальная стена: выбрал её и «Орто»; труба — линией
    S("window.__app.sel.clear(); window.__app.render()")
    S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1350], 0.15)
    click([0, -2000, 700]); pg.click('button[data-act="ortho"]'); S("window.__app.finishAnim()"); center([0, -2000, 1350], 0.15)
    pg.click('button[data-tool="line"]')
    pipe = [[500, -2000, 1500], [700, -2000, 1500], [700, -2000, 1700], [500, -2000, 1700]]
    for q in pipe + [pipe[0]]: click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    ids = [node_at(q) for q in pipe]
    check(all(ids), f'труба нарисована на стене: {ids}')
    inner = S("(() => { const a = window.__app, w = a.z.walls[0]; return w.faces.map(f => a.sc.faces.get(f).inner).flat(); })()")
    check(all(i in inner for i in ids), 'точки трубы — точки фронтальной стены (держатся за неё)')
    pg.screenshot(path=f'{OUT}/measure_pipe.png')

    # образмерка: угол фронтальной стены, число вглубь на 50 больше
    pg.click('button[data-act="arch"]')
    corner = node_at([-1500, -2000, 0])
    S(f"window.__app.sel = new Set(['n:{corner}']); window.__app.render()")
    check(S("document.querySelectorAll('button.fld[data-key^=\"m\"]').length") == 3, 'у точки три числа: синий, зелёный, высота')
    lab = S("[...document.querySelectorAll('button.fld[data-key^=\"m\"]')].map(e => e.textContent)")
    check(all('поле' in t for t in lab), f'пока не мерил — все от поля (серые): {lab}')
    k = S(f"(() => {{ const a = window.__app, p = a.sc.p('{corner}'), v = window.__v('{corner}'); return [0, 1, 2].find(i => Math.abs(Math.abs(p[i]) - Math.abs(v[1])) < 0.5); }})()")
    depth0 = abs(v_of(corner)[1]); pv0 = [v_of(i) for i in ids]
    pg.click(f'button.fld[data-key="m{k}"]'); pg.keyboard.type(str(round(depth0 + 50))); pg.keyboard.press('Enter')
    check(abs(abs(v_of(corner)[1]) - (depth0 + 50)) < 0.5, f'угол — на введённом: вглубь {abs(v_of(corner)[1])}')
    other = node_at([1500, -2050, 0]) or node_at([1500, -2000, 0])
    check(abs(abs(v_of(other)[1]) - (depth0 + 50)) < 0.5 if other else False, 'одно число у угла — стена переехала целиком (второй угол тоже)')
    pv1 = [v_of(i) for i in ids]
    check(all(abs(abs(b[1]) - abs(a[1]) - 50) < 0.5 and abs(b[0] - a[0]) < 0.5 and abs(b[2] - a[2]) < 0.5 for a, b in zip(pv0, pv1)), f'труба уехала со стеной на 50, на прежнем месте от края и от пола: {pv1}')
    lab = S("[...document.querySelectorAll('button.fld[data-key^=\"m\"]')].map(e => e.textContent)")
    check('поле' not in lab[k] and S(f"!!document.querySelector('button.fld[data-key=\"m{k}\"] .dot.meas')"), f'введённое — ярко, без «поле»: {lab}')
    pg.screenshot(path=f'{OUT}/measure_after.png')
    pg.keyboard.press('Control+z')
    check(abs(abs(v_of(corner)[1]) - depth0) < 0.5 and S("window.__app.sc.meas.length") == 0, 'Ctrl+Z — замер и пересчёт отменены')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
