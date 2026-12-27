"""Число держит, рука рисует только не намеренное (решения 068, 069). Сервер на 5173, затем python3 e2e_lock.py [папка].
Три стены; в образмерке у левого угла фронта намерил глубину и высоту верха — стена едет, лазер стоит (074). В
архитектуре на плане тянешь угол — он едет только вбок, глубину держит число (ребро целиком). Высоту стены с замеренным
верхом не поменять. Удалить угол можно — замеры уходят с ним, в меню сказано сколько, Ctrl+Z вернёт. В образмерке стёр
число — замер снят: число снова от поля, точка на месте; «Удалить» в образмерке снимает все замеры точки, чертёж цел;
без замеров угол тянется и вглубь."""
import sys, json
from playwright.sync_api import sync_playwright
def focus(pg, key, sel, prefix=False, how='click'):
    """Поле в фокусе с выделенным числом — набор и так заменит его (курсор виден всегда, 121); касание поставило бы курсор у цифр."""
    k = pg.evaluate('window.__app.edit.key') or ''
    if (k.startswith(key) if prefix else k == key) and pg.evaluate('window.__app.edit.sel || window.__app.edit.input === ""'): return
    getattr(pg, how)(sel)
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_lock.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def drag(q0, q1):
        x0, y0 = at(q0); x1, y1 = at(q1); pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4); pg.mouse.move(x1, y1, steps=4); pg.mouse.up()
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => Math.hypot(...window.__v(id).map((v, k) => v - {json.dumps(q)}[k])) < 0.6) || null")
    v_of = lambda nid: S(f"window.__v('{nid}')")
    sel = lambda key: S(f"window.__app.sel = new Set(['{key}']); window.__app.render()")
    axis_of = lambda nid, k: S(f"(() => {{ const a = window.__app, p = a.sc.p('{nid}'), v = window.__v('{nid}'); return [0, 1, 2].find(i => Math.abs(Math.abs(p[i]) - Math.abs(v[{k}])) < 0.5); }})()")
    def enter(key, text):
        focus(pg, f'{key}', f'button.fld[data-key="{key}"]', False, 'click')
        if text: pg.keyboard.type(text)
        else: pg.click('#keys button[data-key="clear"]')            # стереть число: «C» (Backspace в нетронутом поле — удалить выбранное)
        pg.keyboard.press('Enter')

    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0], [1500, 0, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    c = node_at([-1500, -2000, 0]); top = S(f"window.__app.wallPairs('{c}')[0]")
    kd = axis_of(c, 1); kh = 2

    # образмерка: глубина угла на 50 больше, высота верха — как есть
    pg.click('button[data-act="arch"]'); sel(f'n:{c}')
    lp = lambda nid, a: abs(S(f"window.__app.sc.p('{nid}')[{a}]"))
    d0 = lp(c, kd); scr0 = v_of(c); enter(f'm{kd}', str(round(d0 + 50)))
    check(abs(lp(c, kd) - d0 - 50) < 0.5 and abs(v_of(c)[1] - (scr0[1] - 50)) < 0.5, f'глубина угла по числу; на экране стена уехала на 50 (074): {v_of(c)}')
    sel(f'n:{top}'); enter(f'm{kh}', str(round(abs(S(f"window.__app.sc.p('{top}')[2]")))))
    check(S("window.__app.sc.meas.length") == 2, 'два замера')

    # архитектура, план: тянешь угол вглубь и вбок — едет только вбок, ребром
    pg.click('button[data-act="arch"]'); S("window.__app.sel.clear(); window.__app.show('top'); window.__app.finishAnim()"); center([0, -1000, 0], 0.15)
    yc = v_of(c)[1]
    click([-1500, yc, 2700]); drag([-1500, yc, 2700], [-1300, yc - 250, 2700])
    vc, vt = v_of(c), v_of(top)
    check(abs(vc[0] + 1300) < 0.5 and abs(vc[1] - yc) < 0.5, f'угол уехал вбок, глубину держит число: {vc}')
    check(abs(vt[0] - vc[0]) < 0.5 and abs(vt[1] - vc[1]) < 0.5, f'верх с ним — ребро целое: {vt}')
    check(S("window.__app.z.walls.length") == 1, 'стена осталась ровной')
    pg.screenshot(path=f'{OUT}/lock_drag.png')

    # высоту стены с замеренным верхом не поменять
    fid = S("window.__app.z.walls[0].faces[1]")                       # фронтальная — второй отрезок змейки
    sel(f'f:{fid}'); wkey = S("document.querySelector('button.fld[data-key^=\"wall:\"]')?.dataset.key")
    h0 = v_of(top)[2]; enter(wkey, '2500')
    check(abs(v_of(top)[2] - h0) < 0.5 and 'высоту держит число' in (S("window.__app.notice") or ''), f'высота стоит, в меню — почему: {S("window.__app.notice")}')

    # удалить замеренный угол можно: замеры уходят с ним, в меню — сколько; Ctrl+Z возвращает (069)
    sel(f'n:{c}'); pg.keyboard.press('Delete')
    check(not S(f"window.__app.sc.nodes.has('{c}')") and S("window.__app.sc.meas.length") == 1 and 'ушли замеры: 1' in (S("window.__app.notice") or ''), f'удалён с замером, в меню — сколько: {S("window.__app.notice")}')
    pg.keyboard.press('Control+z')
    check(S(f"window.__app.sc.nodes.has('{c}')") and S("window.__app.sc.meas.length") == 2, 'Ctrl+Z — угол и его замер вернулись')
    # образмерка: стёр число глубины — замер снят, точка на месте, число от поля
    pg.click('button[data-act="arch"]'); sel(f'n:{c}'); before = v_of(c)
    enter(f'm{kd}', '')
    check(S("window.__app.sc.meas.length") == 1 and abs(v_of(c)[1] - before[1]) < 0.5, f'замер снят, точка на месте: {v_of(c)}')
    lab = S(f"document.querySelector('button.fld[data-key=\"m{kd}\"]').textContent")
    check('поле' in lab, f'число снова от поля: {lab}')
    pg.keyboard.press('Control+z')
    check(S("window.__app.sc.meas.length") == 2, 'Ctrl+Z — замер вернулся')
    # «Удалить» в образмерке — с угла чертежа все замеры точки (числа удаляются там, где живут), чертёж цел (094)
    sel(f'n:{top}'); n0 = S("window.__app.sc.nodes.size"); pg.keyboard.press('Delete')
    check(S("window.__app.sc.meas.length") == 1 and S("window.__app.sc.nodes.size") == n0 and 'замеров 1' in (S("window.__app.notice") or ''), f'«Удалить» в образмерке снял замер верха, чертёж цел: {S("window.__app.notice")}')
    sel(f'n:{c}'); enter(f'm{kd}', '')
    check(S("window.__app.sc.meas.length") == 0, 'замеров не осталось')
    # теперь рукой — и вглубь
    pg.click('button[data-act="arch"]'); S("window.__app.sel.clear(); window.__app.render()")
    vc = v_of(c); click([vc[0], vc[1], 2700]); drag([vc[0], vc[1], 2700], [vc[0], -2400, 2700])     # на линию сетки
    check(abs(v_of(c)[1] + 2400) < 0.5, f'без замера угол тянется и вглубь: {v_of(c)}')
    # свободная точка (осталась от прежних версий — линии удалены, замер был): рамка её берёт, «Удалить» убирает с замером (069)
    S("(() => { const a = window.__app; a.change(() => { const f = a.frame(), q = [3000, -1000, 0]; const p = [0, 1, 2].map(k => f.origin[k] + q[0]*f.x[k] + q[1]*f.y[k] + q[2]*f.z[k]); const id = a.sc.node(p); a.sc.coord(id, 1, Math.abs(p[1])); window.__free = id; }); a.sel.clear(); a.render(); })()")
    free = S("window.__free"); center([2000, -1000, 0], 0.15); m0 = S("window.__app.sc.meas.length")
    drag([2700, -700, 0], [3300, -1300, 0])
    check(S("[...window.__app.sel]") == [f'n:{free}'], f'рамка взяла свободную точку: {S("[...window.__app.sel]")}')
    pg.keyboard.press('Delete')
    check(not S(f"window.__app.sc.nodes.has('{free}')") and S("window.__app.sc.meas.length") == m0 - 1, 'удалена вместе со своим замером')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
