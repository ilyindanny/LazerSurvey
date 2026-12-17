"""Тянется только выбранное, рамка выбора (решение 051). Сервер на 5173, затем python3 e2e_select.py [папка].
Случай автора: на iPhone палец для поворота попал на точку — поехала точка."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_select.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
LINES = """(segs) => { const a = window.__app, sc = a.sc, f = a.frame(); const ids = [];
  const V = (p) => sc.node([0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k]));
  a.change(() => { for (const [p, q] of segs) ids.push(sc.line(V(p), V(q))); }); return ids; }"""
FACES = """(loops) => { const a = window.__app, sc = a.sc, f = a.frame(); const ids = [];
  const V = (p) => sc.node([0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k]));
  a.change(() => { for (const L of loops) { const n = L.map(V); n.forEach((x, i) => sc.line(x, n[(i + 1) % n.length])); ids.push(sc.face(n)); } }); return ids; }"""
SQUARE = [[[0, 0, 0], [1000, 0, 0]], [[1000, 0, 0], [1000, 0, 1000]], [[1000, 0, 1000], [0, 0, 1000]], [[0, 0, 1000], [0, 0, 0]], [[2000, 0, 0], [3000, 0, 0]]]
with sync_playwright() as p:
    b = p.chromium.launch()
    def page(**kw):
        ctx = b.new_context(**kw); errors = []
        ctx.add_init_script("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })")   # как настоящий iPhone
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
        pg.evaluate("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
        return ctx, pg, errors
    ctx, pg, errors = page(viewport={'width': 1366, 'height': 900})
    S = lambda js, arg=None: pg.evaluate(js, arg)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q): S(f"(() => {{ const a = window.__app, B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    def drag(p0, p1):
        pg.mouse.move(*p0); pg.mouse.down(); pg.mouse.move((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, steps=4); pg.mouse.move(*p1, steps=4); pg.mouse.up()
    nodes = lambda: S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    sel = lambda: sorted(S("[...window.__app.sel]"))
    ids = S(LINES, SQUARE)

    # 3D: повёл, начав на невыбранной точке, — поворот, точка стоит
    S("(() => { const a = window.__app; a.go3d(); Object.assign(a.cam, { yaw: 0.4, pitch: 0.4, s: 0.2 }); a.render(); })()"); center([1000, 0, 0])
    before = nodes(); yaw0 = S("window.__app.cam.yaw"); x, y = at([1000, 0, 0])
    drag((x, y), (x + 120, y + 30))
    check(nodes() == before and abs(S("window.__app.cam.yaw") - yaw0) > 0.3, 'в 3D повёл по невыбранной точке — поворот, точка на месте')

    # плоский вид: рамка слева направо — что целиком внутри; справа налево — что задела
    S("window.__app.show('front')"); center([1500, 0, 500])
    a0, a1 = at([-200, 0, 1200]), at([1200, 0, -200])
    drag(a0, a1)
    check(sel() == sorted('l:' + i for i in ids[:4]) and nodes() == before, f'рамка слева направо — квадрат целиком внутри, точки не поехали: {sel()}')
    pg.screenshot(path=f'{OUT}/sel_window.png')
    c0, c1 = at([2500, 0, 200]), at([800, 0, -200])
    drag(c0, c1)
    check(sel() == sorted(['l:' + ids[0], 'l:' + ids[1], 'l:' + ids[4]]), f'справа налево — всё, что задела (низ, правая сторона, отрезок справа): {sel()}')
    S("window.__app.sel.clear(); window.__app.render()")
    drag(at([-200, 0, 1200]), at([500, 0, 800])); n1 = sel()
    pg.keyboard.down('Shift'); drag(at([1800, 0, 300]), at([3200, 0, -300])); pg.keyboard.up('Shift')
    check(n1 == [] and sel() == ['l:' + ids[4]], f'рамка мимо всего — пусто; с Shift добавляет: {sel()}')
    # выбранная точка тянется; невыбранная — нет
    S("window.__app.sel.clear(); window.__app.render()")
    drag(at([1000, 0, 1000]), at([1200, 0, 1000]))
    check(nodes() == before, 'невыбранную точку повёл — рамка, точка на месте')
    pg.mouse.click(*at([1000, 0, 1000])); drag(at([1000, 0, 1000]), at([1200, 0, 1000]))
    check([1200, 0, 1000] in nodes() and [1000, 0, 1000] not in nodes(), 'коснулся — выбрана, повёл — поехала со своими линиями')
    pg.keyboard.press('Meta+z')
    # с инструментом мышь и палец — курсор: повёл — видно, куда встанет; отпустил — встала там (рамки нет)
    S("window.__app.sel.clear(); window.__app.render()"); pg.click('button[data-tool="line"]'); center([0, 0, 800])
    n_l = S("window.__app.sc.lines.size"); drag(at([-500, 0, 1500]), at([-200, 0, 1200]))
    ch = S("window.__app.chain")
    check(S("window.__app.sc.lines.size") == n_l and sel() == [] and ch and [round(v) for v in ch['q']] == [-200, 0, 1200], f'с инструментом повёл и отпустил — первая точка там, где отпустил, рамки нет: {ch and ch["q"]}')
    drag(at([-500, 0, 300]), at([-200, 0, 300]))
    check(S("window.__app.sc.lines.size") == n_l + 1, 'и следующая — тоже: линия до места, где отпустил')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    # стены одна за другой в 3D: касание — ближняя, ещё раз в то же место — следующая за ней, потом третья, потом снова первая
    S("window.__app.sel.clear(); window.__app.setTool(null)")
    walls = S(FACES, [[[0, -y, 0], [2000, -y, 0], [2000, -y, 2000], [0, -y, 2000]] for y in (3000, 4000, 5000)])
    S("(() => { const a = window.__app; a.go3d(); Object.assign(a.cam, { yaw: 0.3, pitch: 0.25, s: 0.15 }); a.render(); })()"); center([1000, -4000, 1000])
    q = at([1000, -3000, 1000]); got = []
    for _ in range(4): pg.mouse.click(*q); got.append(S("[...window.__app.sel][0] || ''"))
    check(got == ['f:' + w for w in walls] + ['f:' + walls[0]], f'касания в одно место: ближняя, вторая, третья, снова ближняя: {got} ({walls})')
    pg.mouse.click(*q); hint = S("document.getElementById('info').innerText")
    check('3 одно под другим' in hint and '2-е' in hint, f'в меню видно, сколько здесь и какое взято: {hint!r}')
    pg.screenshot(path=f'{OUT}/sel_cycle.png')
    check(not errors, f'ошибок нет {errors}')
    ctx.close()

    # телефон: один палец по точке в 3D — поворот, точка стоит (случай автора)
    ctx, pg, errors = page(**p.devices['iPhone 13'])
    S = lambda js, arg=None: pg.evaluate(js, arg)
    ids = S(LINES, SQUARE)
    S("(() => { const a = window.__app; a.go3d(); Object.assign(a.cam, { yaw: 0.4, pitch: 0.4, s: 0.2 }); const B = a.B(), q = [1000, 0, 1000]; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 400 - a.cam.s*d(q, B.r); a.cam.cy = 250 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); })()")
    before = S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))"); yaw0 = S("window.__app.cam.yaw")
    x, y = S("window.__scr([1000, 0, 1000])")                     # касания CDP — в точках раскладки, как и экран чертежа
    cdp = ctx.new_cdp_session(pg)
    pt = lambda x, y: [{'x': x, 'y': y, 'id': 1, 'radiusX': 1, 'radiusY': 1, 'force': 1}]
    check(S(f"document.elementFromPoint({x}, {y})?.tagName") == 'CANVAS', 'палец — на чертеже')
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x, y)})
    for k in range(1, 9): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x + k * 10, y + k * 3)}); pg.wait_for_timeout(20)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(50)
    after = S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    check(after == before and abs(S("window.__app.cam.yaw") - yaw0) > 0.2, f'пальцем по точке в 3D — поворот, точка на месте (поворот {S("window.__app.cam.yaw") - yaw0:.2f})')
    # телефон, линия на плане: первая точка касанием; дальше ведёшь пальцем — видно, куда встанет; поднял — встала
    S("(() => { const a = window.__app; a.show('top'); a.cam.s = 0.2; a.cam.cx = 300; a.cam.cy = 400; a.render(); })()")
    pg.tap('button[data-tool="line"]'); n0 = S("window.__app.sc.lines.size")
    x, y = S("window.__scr([-1000, -1500, 0])"); pg.touchscreen.tap(x, y)
    x0, y0 = S("window.__scr([-700, -1000, 0])"); x1, y1 = S("window.__scr([0, -2000, 0])")
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x0, y0)})
    for k in range(1, 9): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x0 + (x1 - x0) * k / 8, y0 + (y1 - y0) * k / 8)}); pg.wait_for_timeout(20)
    seen = S("window.__app.snap && window.__app.snap.q.map(Math.round)")
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(50)
    end = S("(() => { const a = window.__app; return a.chain && a.chain.node ? window.__v(a.chain.node) : null; })()")
    check(seen == [0, -2000, 0] and S("window.__app.sc.lines.size") == n0 + 1 and end == [0, -2000, 0], f'палец ведёт — видно точку {seen}; поднял — встала там: {end}')
    # касание с дрожью пальца (сдвиг на пару пунктов) — всё равно касание
    x, y = S("window.__scr([1000, -1000, 0])")
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x, y)})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x + 6, y + 3)})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(50)
    check(S("window.__app.sc.lines.size") == n0 + 2, 'касание с дрожью пальца ставит точку')
    pg.screenshot(path=f'{OUT}/sel_phone_line.png')
    pg.tap('button[data-act="finish"]'); S("window.__app.sel.clear(); window.__app.render()")
    walls = S(FACES, [[[10000, -y, 0], [12000, -y, 0], [12000, -y, 2000], [10000, -y, 2000]] for y in (3000, 4000)])   # в стороне от прежних линий
    S("(() => { const a = window.__app; a.go3d(); Object.assign(a.cam, { yaw: 0.3, pitch: 0.25, s: 0.15 }); const B = a.B(), q = [11000, -3500, 1000]; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 400 - a.cam.s*d(q, B.r); a.cam.cy = 300 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); })()")
    x, y = S("window.__scr([11000, -3000, 700])"); got = []                 # ниже верха дальней стены: в перспективе её верх виден сквозь ближнюю
    for dx, dy in [(0, 0), (9, -6), (-6, 9)]:                     # палец каждый раз чуть мимо (2–3 пункта)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x + dx, y + dy)})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(30)
        got.append(S("[...window.__app.sel][0] || ''"))
    check(got == ['f:' + walls[0], 'f:' + walls[1], 'f:' + walls[0]], f'пальцем, чуть мимо: ближняя, за ней, снова ближняя: {got}')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
