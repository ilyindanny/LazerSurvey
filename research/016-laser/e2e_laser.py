"""Лазер и режимы (research/016-laser). Сервер разработки на 5173, затем python3 e2e_laser.py [папка].
Лазер стоит в чертеже с самого начала — на полу (высота установки 130), корпус в IV четверти, в настоящем размере;
тянешь корпус — едет, за синий или зелёный луч на виде сверху — поворачивается, спереди — по высоте (числом не
задаётся, в меню — только сведения); чертёж при этом стоит. «Закончить» (074) — вид встаёт ровно по лучам, лазер в
середине экрана; отмена возвращает. Отпечатки лучей — на гранях и на полу чертежа (до стен), за
кубиком тень. Пунктир лучей «насквозь» рисуется только в пределах экрана (иначе всё висло). «Архитектура» отжата — образмерка: инструментов архитектуры нет, стену
можно выбрать целиком для «Орто», но не править; лазер не берётся. Пальцем — так же."""
import sys, json, math
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = """() => { window.__app.turnMs = 0; window.__scr = (q) => window.__app.screenOf(q);
  window.__v = (id) => { const a = window.__app, f = a.frame(), p = a.sc.p(id), r = [0,1,2].map(k => p[k] - f.origin[k]);
    const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [d(r, f.x), d(r, f.y), d(r, f.z)].map(x => Math.round(x * 10) / 10); }; }"""
ROOM = [[-1500, -1000, 0], [1500, -1000, 0], [1500, 1000, 0], [-1500, 1000, 0], [-1500, -1000, 0]]
with sync_playwright() as p:
    b = p.chromium.launch()
    for touch in (False, True):
        ctx = b.new_context(viewport={'width': 1180, 'height': 820}, has_touch=touch)
        if touch: ctx.add_init_script("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })")
        pg = ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        S = lambda js: pg.evaluate(js)
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
        S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
        at = lambda q: S(f"window.__scr({json.dumps(q)})")
        info = lambda: S("window.__app.laserInfo()")
        pose = lambda: S("(() => { const s = window.__app.laserShape(); return s.at.map(v => Math.round(v * 10) / 10); })()")
        views = lambda: S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
        sel = lambda: S("[...window.__app.sel]")
        cdp = ctx.new_cdp_session(pg) if touch else None
        pt = lambda x, y: [{'x': x, 'y': y, 'id': 1, 'radiusX': 1, 'radiusY': 1, 'force': 1}]
        def drag(x0, y0, x1, y1):
            """Мышью или пальцем: нажал, повёл (с остановкой в конце, чтобы не было броска), отпустил."""
            if not touch:
                pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x0 + 6, y0 + 6, steps=2); pg.mouse.move(x1, y1, steps=10); pg.mouse.up(); return
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x0, y0)})
            for k in range(1, 11): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x0 + (x1 - x0) * k / 10, y0 + (y1 - y0) * k / 10)}); pg.wait_for_timeout(15)
            for _ in range(3): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x1, y1)}); pg.wait_for_timeout(40)
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(50)
        def tap(x, y):
            if touch: pg.touchscreen.tap(x, y)
            else: pg.mouse.click(x, y)
            pg.wait_for_timeout(350)                                    # чтобы следующее касание не стало двойным
        def body():
            """Середина корпуса на экране."""
            return S("(() => { const a = window.__app, s = a.laserShape(), ps = s.box.map(v => a.screenOf(v)); return [ps.reduce((t, p) => t + p[0], 0) / 8, ps.reduce((t, p) => t + p[1], 0) / 8]; })()")
        who = 'пальцем' if touch else 'мышью'

        # новый чертёж: архитектура, лазер уже стоит над нулём ровно, высота установки 130 (стоит на полу)
        check(S("window.__app.arch") and pg.locator('button[data-tool="wall"]').count() == 1, f'{who}: пустая зона — в «Архитектуре», её инструменты на месте')
        check(pose() == [0, 0, 130] and info()['deg'] == 0, f'{who}: лазер стоит над нулём, ровно, высота 130: {pose()} {info()}')
        bx, by = body(); cx0, cy0 = at([0, 0, 130])
        check(bx > cx0 and by > cy0, f'{who}: на виде сверху корпус под синим лучом, справа от зелёного (IV четверть)')
        w = S("(() => { const a = window.__app, ps = a.laserShape().box.map(v => a.screenOf(v)); return Math.max(...ps.map(p => p[0])) - Math.min(...ps.map(p => p[0])); })()")
        check(abs(w - 120 * S("window.__app.cam.s")) < 0.5, f'{who}: прибор в настоящем размере, как всё: {w:.1f} px = 120 мм')
        # пунктир лучей насквозь — только в пределах экрана: сколько пикселей пунктира рисуется за кадр
        S("""(() => { const P = CanvasRenderingContext2D.prototype; if (P.__wrapped) return; P.__wrapped = true; window.__dash = 0;
          const mt = P.moveTo, lt = P.lineTo; P.moveTo = function (x, y) { this.__p = [x, y]; return mt.call(this, x, y); };
          P.lineTo = function (x, y) { if (this.getLineDash().length && this.__p) window.__dash += Math.hypot(x - this.__p[0], y - this.__p[1]); this.__p = [x, y]; return lt.call(this, x, y); }; })()""")
        S("window.__app.sel = new Set(['L:laser']); window.__dash = 0; window.__app.render()")
        dash = S("window.__dash"); diag = S("Math.hypot(window.__app.w, window.__app.h)")
        check(0 < dash <= 4 * diag, f'{who}: пунктир лучей за кадр — в пределах экрана: {dash:.0f} px (диагональ {diag:.0f})')
        S("window.__app.sel.clear(); window.__app.render()")
        pg.click('button[data-tool="wall"]')
        for q in ROOM: x, y = at(q); tap(x, y)
        pg.click('button[data-act="finish"]'); S("window.__app.sel.clear(); window.__app.render()")
        check(S("window.__app.sc.faces.size") == 4, f'{who}: комната — четыре стены')
        fl = S("(window.__app.prints().get('#floor') || []).map(p => p.beam)")
        check(0 in fl and 1 in fl, f'{who}: пол не затянут — синий и зелёный всё равно лежат на полу чертежа: {fl}')
        v0 = views()

        # касание по корпусу — выбран лазер, в меню «Лазер»
        x, y = body(); tap(x, y)
        check(sel() == ['L:laser'] and 'Лазер' in pg.inner_text('#props'), f'{who}: касание по корпусу — выбран лазер: {sel()}')
        # тянуть корпус: лазер едет в (300, 400) — по сетке; чертёж в виде стоит; один шаг отмены
        x, y = body(); x1, y1 = at([300, 400, 130]); dx, dy = x1 - at([0, 0, 130])[0], y1 - at([0, 0, 130])[1]
        drag(x, y, x + dx, y + dy)
        check(pose()[:2] == [300, 400], f'{who}: корпус потянул — лазер переехал: {pose()}')
        check(views() == v0, f'{who}: чертёж в виде не сдвинулся')
        pg.keyboard.press('Meta+z'); check(pose() == [0, 0, 130], f'{who}: отмена — лазер на месте'); pg.keyboard.press('Meta+Shift+z')
        check(pose()[:2] == [300, 400], f'{who}: вернуть — снова переехал')

        # поворот за синий луч (выбран лазер, вид сверху): берёмся далеко справа на следе синего, ведём на 30°
        S("window.__app.sel = new Set(['L:laser']); window.__app.render()")
        c = pose(); grab = [c[0] + 900, c[1], c[2]]; r = 900
        def turn_to(deg):
            g = at(grab); t = at([c[0] + r * math.cos(math.radians(deg)), c[1] + r * math.sin(math.radians(deg)), c[2]])
            drag(g[0], g[1], t[0], t[1])
        check(S("window.__app.beamAt(...window.__scr(%s))" % json.dumps(grab)) == 0, f'{who}: у выбранного лазера след синего берётся')
        turn_to(30); d = info()['deg']
        check(abs(abs(d) - 30) < 1.5, f'{who}: за синий луч повернул на 30°: {d}')
        check(views() == v0, f'{who}: при повороте чертёж стоит')
        grab = [c[0] + r * math.cos(math.radians(d)), c[1] + r * math.sin(math.radians(d)), c[2]]
        turn_to(91.5 if d > 0 else -91.5); d2 = info()['deg']
        check(abs(abs(d2) - 90) < 1e-6, f'{who}: у 90° прилип к оси чертежа ровно: {d2}')
        check(S("window.__app.sc.laser.turn") in (1, 3), f'{who}: повёрнут на четверть — синим стал другой луч прибора (цвет по роли)')
        pg.keyboard.press('Meta+z'); pg.keyboard.press('Meta+z'); check(abs(info()['deg']) < 1e-9, f'{who}: две отмены — снова ровно')
        # лазер — инструмент (074): «Закончить» — вид встаёт ровно по лучам: лазер ровно, чертёж повернулся на экране,
        # выбор снят; это шаг отмены
        S("window.__app.sel = new Set(['L:laser']); window.__app.render()"); grab = [c[0] + 900, c[1], c[2]]; turn_to(30); d = info()['deg']
        pg.click('button[data-act="laserdone"]'); d3 = info()['deg']
        check(abs(d3) < 1e-6 and S("window.__app.sc.zero.angle") == 0 and not S("window.__app.sel.has('L:laser')"), f'{who}: «Закончить» — лазер ровно по экрану, выбор снят: {d3}')
        off = S("(() => { const a = window.__app, q = a.screenOf(a.laserShape().at); return [Math.round(q[0] - a.w / 2), Math.round(q[1] - a.h / 2)]; })()")
        check(views() != v0 and max(map(abs, off)) <= 2, f'{who}: … чертёж повернулся вокруг лазера, лазер — в середине экрана: {off}')
        pg.keyboard.press('Meta+z'); check(abs(abs(info()['deg']) - abs(d)) < 1e-6, f'{who}: отмена — вид как до «Закончить»: {info()["deg"]}')
        pg.keyboard.press('Meta+z'); check(abs(info()['deg']) < 1e-9 and views() == v0, f'{who}: ещё отмена — снова как было')
        # Escape и нажатие на точку (выбрана вместе с лазером) — тоже конец правки лазера; точка при этом не едет:
        # нажатие только кончает правку
        scn = lambda: S("[...window.__app.sc.nodes.keys()].map(id => window.__app.sc.p(id).map(v => Math.round(v * 10) / 10))")
        S("window.__app.sel = new Set(['L:laser']); window.__app.render()"); grab = [c[0] + 900, c[1], c[2]]; turn_to(30)
        pg.keyboard.press('Escape'); check(abs(info()['deg']) < 1e-6, f'{who}: Escape — тоже «Закончить»: {info()["deg"]}')
        pg.keyboard.press('Meta+z'); pg.keyboard.press('Meta+z')
        S("window.__app.sel = new Set(['L:laser']); window.__app.render()"); turn_to(30); p0 = scn()
        nid = S("[...window.__app.sc.nodes.keys()].find(id => window.__app.sc.lines.size && [...window.__app.sc.lines.values()].some(l => l.a === id || l.b === id))")
        S(f"window.__app.sel.add('n:{nid}'); window.__app.render()"); nx, ny = S(f"window.__scr(window.__v('{nid}'))")
        hit = S(f"window.__app.grabAt({nx}, {ny})"); drag(nx, ny, nx + 80, ny + 40)
        check(hit and abs(info()['deg']) < 1e-6 and scn() == p0, f'{who}: нажал на точку при выбранном лазере — правка кончена, точка не уехала')
        pg.keyboard.press('Meta+z'); pg.keyboard.press('Meta+z'); check(views() == v0, f'{who}: две отмены — как было')

        # высота установки: числом не задаётся — в меню сведения; спереди тянешь корпус — выше, вдоль не сдвинулся
        S("window.__app.sel = new Set(['L:laser']); window.__app.render()")
        m = pg.inner_text('#props')
        check('стоит на 0' in m and 'горизонт на 130' in m and pg.locator('button.fld[data-key="laserh"]').count() == 0, f'{who}: у выбранного лазера высота — только сведения: {m[:80]!r}')
        S("window.__app.views.show('front'); window.__app.finishAnim(); window.__app.sel = new Set(['L:laser']); window.__app.render()")
        x, y = body(); a0 = at([0, 0, 0]); a1 = at([0, 0, 1400])
        drag(x, y, x, y + (a1[1] - a0[1]))
        check(pose() == [300, 400, 1530], f'{who}: спереди поднял — дно прилипло на 1400 (горизонт 1530), по плану на месте: {pose()}')

        # отпечатки: горизонт по всем стенам; кубик перед стеной — на ней тень (два куска), на нём — отпечаток
        prints = lambda: S("Object.fromEntries([...window.__app.prints()].map(([k, l]) => [k, l.map(p => p.beam)]))")
        pr = prints(); walls = S("[...window.__app.sc.faces.keys()]")
        check(all(2 in pr.get(w, []) for w in walls), f'{who}: горизонт лёг на каждую стену')
        S("""(() => { const a = window.__app, f = a.frame(); a.change(() => { const o = a.sc.box(window.__fv(f, [0, -700, 0]), window.__dir(f, [1, 0, 0]), window.__dir(f, [0, 1, 0]), [600, 300, 1800]); }); })()""".replace('window.__fv', '((f, q) => [0,1,2].map(k => f.origin[k] + q[0]*f.x[k] + q[1]*f.y[k] + q[2]*f.z[k]))').replace('window.__dir', '((f, q) => [0,1,2].map(k => q[0]*f.x[k] + q[1]*f.y[k] + q[2]*f.z[k]))'))
        far = S("""(() => { const a = window.__app; return [...a.sc.faces.values()].find(fc => !fc.obj && fc.loop.every(id => Math.abs(window.__v(id)[1] + 1000) < 1)).id; })()""")
        hor = S(f"window.__app.prints().get('{far}').filter(p => p.beam === 2).length")
        objp = S("[...window.__app.sc.faces.values()].filter(fc => fc.obj).some(fc => (window.__app.prints().get(fc.id) || []).some(p => p.beam === 2))")
        check(hor >= 2 and objp, f'{who}: кубик у дальней стены — горизонт на ней с тенью ({hor} куска), на кубике отпечаток')
        S("window.__app.go3d(); window.__app.finishAnim()"); pg.screenshot(path=f'{OUT}/laser_3d_{int(touch)}.png')
        S("window.__app.views.show('top'); window.__app.finishAnim()"); pg.screenshot(path=f'{OUT}/laser_top_{int(touch)}.png')

        # лазер не удаляется
        S("window.__app.sel = new Set(['L:laser']); window.__app.render()"); pg.keyboard.press('Delete')
        check(S("window.__app.notice").startswith('Лазер не удаляется') and sel() == ['L:laser'], f'{who}: Delete — лазер остаётся: {S("window.__app.notice")}')

        # образмерка: инструментов архитектуры нет; стена берётся целиком (для «Орто»), но не правится; лазер не берётся
        S("window.__app.views.show('top'); window.__app.finishAnim()")
        pg.click('button[data-act="arch"]')
        check(not S("window.__app.arch") and pg.locator('button[data-tool="wall"]').count() == 0 and sel() == [], f'{who}: «Архитектура» отжата — образмерка: стен и линий в инструментах нет, выбор снят')
        x, y = body(); tap(x, y)
        check('L:laser' not in sel(), f'{who}: в образмерке лазер не берётся')
        n = S("window.__app.sc.nodes.size"); x, y = body(); drag(x, y, x + 80, y + 40)
        check(pose() == [300, 400, 1530] and S("window.__app.sc.nodes.size") == n, f'{who}: в образмерке лазер не тянется')
        S("window.__app.go3d(); window.__app.finishAnim(); window.__app.views.frameCam(window.__app.cam); window.__app.render()")
        xw, yw = at([600, 1000, 1400]); tap(xw, yw)
        got = sel(); check(len(got) == 1 and got[0].startswith('f:'), f'{who}: в образмерке касание по стене — стена целиком: {got}')
        cx, cy = at(S("window.__v(window.__app.sc.faces.get('%s').loop[0])" % got[0][2:]) if got and got[0].startswith('f:') else [0, 0, 0])
        check(S(f"window.__app.grabAt({cx}, {cy})") is None and 'data-key="wall:' not in S("document.getElementById('menu').innerHTML"), f'{who}: у выбранной стены в образмерке ни ручек, ни поля высоты')
        pg.click('button[data-act="ortho"]'); S("window.__app.finishAnim()")
        check(S("window.__app.look && window.__app.look.name") in ('Спереди', 'Сзади'), f'{who}: «Орто» — прямо на выбранную стену: {S("window.__app.look && window.__app.look.name")}')
        pg.keyboard.press('Delete')
        check(S("window.__app.sc.faces.size") == 10 and 'удаляется в «Архитектуре»' in S("window.__app.notice"), f'{who}: Delete в образмерке стену не удаляет (там он удаляет точки и векторы, 094)')
        pg.click('button[data-act="arch"]'); check(S("window.__app.arch") and pg.locator('button[data-tool="wall"]').count() == 1, f'{who}: снова «Архитектура» — инструменты вернулись')
        pg.screenshot(path=f'{OUT}/laser_end_{int(touch)}.png')

        # перезапуск: зона с нарисованным открывается в образмерке; лазер там же, где был
        pg.wait_for_timeout(400); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
        check(not S("window.__app.arch") and pose() == [300, 400, 1530], f'{who}: после перезапуска — образмерка, лазер на месте: {pose()}')
        check(not errors, f'{who}: без ошибок на странице: {errors}')
        ctx.close()
    b.close()
print(f'{sum(ok)}/{len(ok)}')
sys.exit(0 if all(ok) else 1)
