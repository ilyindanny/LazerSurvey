"""Опорные точки и направляющие (решения 054, 059; research/013-snap, 018-snap-lines). Сервер на 5173, затем python3 e2e_snap.py [папка].
Случай автора: отрезок 20 мм от стены, в другом месте линия к стене должна почувствовать этот отступ; ведёшь вверх —
ловится высота точки на другой стене; шаг мельчает при приближении. Не магнитит всё ко всему: ведут только опорные
и линии под самым курсором; у стены и у отступа рядом — что ближе на экране."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_snap.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
LINES = """(segs) => { const a = window.__app, sc = a.sc, f = a.frame(); const ids = [];
  const V = (p) => sc.node([0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k]));
  a.change(() => { for (const [p, q] of segs) ids.push(sc.line(V(p), V(q))); }); return ids; }"""
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1366, 'height': 900})
    pg = ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js, arg=None: pg.evaluate(js, arg)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def hover(q, dx=0, dy=0): x, y = at(q); pg.mouse.move(x + dx, y + dy)
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 600 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => JSON.stringify(window.__v(id)) === JSON.stringify({json.dumps(q)})) || null")
    snap = lambda: S("window.__app.snap && { kind: window.__app.snap.kind, q: window.__app.snap.q.map(v => Math.round(v * 10) / 10), g: (window.__app.snap.guides || []).length }")

    # --- план: стена y = −2000, от неё отрезок 20 мм ---
    S(LINES, [[[0, -2000, 0], [3000, -2000, 0]], [[2033, -2600, 0], [2033, -2500, 0]]])
    center([1500, -1800, 0], 0.2)
    check(S("window.__app.step()") == 50, f'комната вблизи — шаг 50: {S("window.__app.step()")}')
    pg.click('button[data-tool="line"]')
    click([1000, -2000, 0]); hover([1000, -1900, 0]); pg.keyboard.type('20'); pg.keyboard.press('Enter')
    off = node_at([1000, -1980, 0]); check(off is not None, 'отрезок 20 мм от стены набран числом')
    pg.keyboard.press('Escape')                                              # цепочка кончилась, «Линия» нажата
    # в другом месте: линия от (2600, −1500) к стене — конец чувствует отступ 20 мм от опорной точки
    hover([1000, -1980, 0]); check(off in S("window.__app.refs"), 'провёл курсор мимо конца отрезка — точка стала опорной')
    click([2600, -1500, 0]); hover([2600, -1995, 0])                         # ближе к стене (1 пиксель), чем к отступу (3)
    sn = snap(); check(sn and sn['kind'] == 'line' and sn['q'] == [2600, -2000, 0], f'у самой стены — на стене (решение 059): {sn}')
    hover([2600, -1976, 0])                                                  # ближе к отступу
    sn = snap(); check(sn and sn['kind'] == 'track' and sn['q'] == [2600, -1980, 0] and sn['g'] == 2, f'чуть выше — ровно 20 мм от стены и под прямым углом: {sn}')
    pg.screenshot(path=f'{OUT}/snap_offset.png')
    click([2600, -1976, 0]); check(node_at([2600, -1980, 0]) is not None, 'точка встала на отступе 20 мм')
    pg.keyboard.press('Escape')
    # не магнитит всё ко всему: точка, мимо которой не вёл, не ведёт
    hover([2036, -1700, 0]); sn = snap(); check(sn and sn['q'][0] == 2050 and sn['kind'] == 'grid', f'чужая точка (2033) не ведёт, пока мимо неё не провёл: {sn}')
    hover([2033, -2500, 0]); hover([2036, -1700, 0]); sn = snap()
    check(sn and sn['q'][0] == 2033 and sn['kind'] == 'track', f'провёл мимо неё — ведёт: {sn}')
    check(len(S("window.__app.refs")) <= 4, 'опорных помнится немного')
    pg.keyboard.press('Escape'); check(S("window.__app.refs") == [], 'инструмент отжат — опорные забыты')

    # --- шаг мельчает при приближении ---
    center([1234, -567, 0], 1); check(S("window.__app.step()") == 10, 'деталь — шаг 10')
    pg.click('button[data-tool="line"]'); hover([1234, -567, 0]); sn = snap()
    check(sn and sn['q'] == [1230, -570, 0], f'точка — по шагу 10: {sn}')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

    # --- 3D: ведёшь вверх — ловится высота точки на другой стене ---
    S(LINES, [[[3000, -2000, 0], [3000, -2000, 735]]])
    S("(() => { const a = window.__app; a.sel.clear(); a.go3d(); a.finishAnim(); Object.assign(a.cam, { yaw: -0.5, pitch: 0.35 }); a.render(); })()")
    center([1500, -1200, 400], 0.15)
    pg.click('button[data-tool="line"]')
    click([500, -500, 0]); check(S("window.__app.chain") is not None, 'в 3D начата линия на полу')
    hover([3000, -2000, 735]); hover([500, -500, 745], 0, 0)
    sn = snap(); check(sn and sn['kind'] == 'axis' and sn['q'] == [500, -500, 735] and sn['g'] == 1, f'вверх по оси — высота опорной 735: {sn}')
    pg.screenshot(path=f'{OUT}/snap_height.png')
    click([500, -500, 745]); check(node_at([500, -500, 735]) is not None, 'точка встала на высоте 735')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

    # --- пальцем: ведёшь с инструментом мимо точки — она становится опорной ---
    S("(() => { const a = window.__app; a.show('top'); a.finishAnim(); a.render(); })()"); center([1500, -1800, 0], 0.2)
    pg.click('button[data-tool="line"]'); click([2600, -1500, 0])
    cdp = ctx.new_cdp_session(pg); pt = lambda x, y: [{'x': x, 'y': y, 'id': 1, 'radiusX': 1, 'radiusY': 1, 'force': 1}]
    x0, y0 = at([1000, -1700, 0]); x1, y1 = at([1000, -1985, 0]); x2, y2 = at([2300, -1976, 0])
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x0, y0)})
    for k in range(1, 9): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x0 + (x1 - x0) * k / 8, y0 + (y1 - y0) * k / 8)}); pg.wait_for_timeout(15)
    for k in range(1, 9): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x1 + (x2 - x1) * k / 8, y1 + (y2 - y1) * k / 8)}); pg.wait_for_timeout(15)
    sn = snap(); cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(50)
    check(off in S("window.__app.refs") and sn and sn['q'][1] == -1980, f'палец прошёл мимо конца отрезка — отступ 20 мм ведёт: {sn}')
    check(node_at([2300, -1980, 0]) is not None, 'поднял палец — точка на отступе')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
