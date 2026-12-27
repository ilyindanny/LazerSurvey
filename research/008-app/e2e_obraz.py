"""Образмерка: кнопки точек, точка скользит, вектор от линии, меню вида (решения 086, 087). Сервер на 5173, затем
python3 e2e_obraz.py [папка]. Автор 2026-12-26: три кнопки без подписей — синяя, зелёная, сиреневая; нажатый цвет — ось;
касание по точке, у линии, по стене — точка ждёт замера, курсор в её числе; другой цвет — вторая ось; без кнопки
точка не ставится. Поставленную точку тянешь — едет по своей линии или стене, пока число не держит. Вектор — и от
линии: на пятке встаёт точка. По пустому месту, когда ничего не выбрано, — меню вида; у точек «Перспективы» нет."""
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
INSTALL = open(__file__.replace('e2e_obraz.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.render(); }})()")
    def click(q, dx=0, dy=0): x, y = at(q); pg.mouse.click(x + dx, y + dy)
    def drag(q0, q1):
        x0, y0 = at(q0); x1, y1 = at(q1); pg.mouse.move(x0, y0); pg.mouse.down()
        for k in range(1, 9): pg.mouse.move(x0 + (x1 - x0) * k / 8, y0 + (y1 - y0) * k / 8)
        pg.mouse.up()
    count = lambda what: S(f"window.__app.sc.{what}.size")
    sel1 = lambda: S("(() => { const k = [...window.__app.sel][0] || ''; return k.startsWith('n:') ? k.slice(2) : null; })()")
    V = lambda nid: S(f"window.__v('{nid}')")
    req = lambda nid, a: S(f"window.__app.sc.requested('{nid}', {a})")
    has_fov = lambda: S("document.querySelectorAll('button.fld[data-key=\"fov\"]').length") == 1
    inner = lambda nid: S(f"[...window.__app.sc.faces.values()].some(f => f.inner.includes('{nid}'))")

    # две стены на плане
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")

    # образмерка: три круглые кнопки точек и «Вектор»; без кнопки касание у линии точки не ставит
    pg.click('button[data-act="arch"]')
    dots = S("[...document.querySelectorAll('#top button.dotb')].map(b => b.dataset.tool + ':' + b.textContent.trim())")
    check(dots == ['pb:', 'pg:', 'ph:'], f'три круглые кнопки без подписей: {dots}')
    S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1000], 0.15)
    n0, l0 = count('nodes'), count('lines')
    click([300, -2000, 0], 3, -2)
    check(count('nodes') == n0, 'без кнопки точки касание у линии точку не ставит')

    # синяя: касание у нижней линии — точка на ней, ждёт синего, курсор в её синем числе
    pg.click('button[data-tool="pb"]'); click([300, -2000, 0], 3, -2)
    a = sel1(); pa = V(a) if a else [0, 0, 99]
    check(a and count('nodes') == n0 + 1 and abs(pa[1] + 2000) < 1e-6 and abs(pa[2]) < 1e-6, f'синей у линии — точка на линии: {pa}')
    check(count('lines') == l0 + 1, 'линия поделилась (в DXF — узел)')
    check(req(a, 0) and S("window.__app.edit.key") == 'm0', 'точка ждёт синего, курсор в синем числе')
    check(S("window.__app.tool") == 'pb', 'кнопка остаётся нажатой')
    # тронул в меню зелёное число — горит зелёная
    focus(pg, 'm1', 'button.fld[data-key="m1"]', False, 'click'); check(S("window.__app.tool") == 'pg', 'тронул зелёное число — подсветка на зелёной кнопке')
    pg.keyboard.press('Escape')
    # по стене дальше от линий — точка на стене, без линий
    pg.click('button[data-tool="pg"]') if S("window.__app.tool") != 'pg' else None
    click([-600, -2000, 1200]); w = sel1(); pw = V(w) if w else [0, 0, 0]
    check(w and inner(w) and abs(pw[1] + 2000) < 1e-6 and req(w, 1), f'зелёной по стене — точка на стене, ждёт зелёного: {pw}')
    # та же точка синей — вторая ось, двухцветная
    pg.click('button[data-tool="pb"]'); click(pw)
    check(sel1() == w and req(w, 0) and req(w, 1), 'та же точка синей — ждёт и синего, и зелёного')

    # скольжение: точку на стене тянешь — по стене; точку на линии — по линии
    pg.keyboard.press('Escape'); S("window.__app.setTool(null); window.__app.sel.clear(); window.__app.render()")
    drag(pw, [-200, -2000, 900]); q = V(w)
    check(inner(w) and abs(q[1] + 2000) < 1e-6 and abs(q[0] + 200) < 2 and abs(q[2] - 900) < 2, f'точку на стене потянул — едет по стене: {q}')
    drag(pa, [700, -2000, 300]); q = V(a)
    check(abs(q[1] + 2000) < 1e-6 and abs(q[2]) < 1e-6 and abs(q[0] - 700) < 2, f'точку на линии потянул — едет по линии, не вверх: {q}')
    check(count('lines') == l0 + 1, 'линия та же, точка на ней')
    # замерил вдоль линии — по линии не едет: число держит
    g_abs = S(f"Math.abs(window.__app.sc.p('{a}')[1])")                       # вдоль линии — зелёная ось лазера
    S(f"window.__app.sel = new Set(['n:{a}']); window.__app.render()"); focus(pg, 'm1', 'button.fld[data-key="m1"]', False, 'click'); pg.keyboard.type(str(round(g_abs) + 50)); pg.keyboard.press('Enter')
    q1 = V(a); drag(q1, [q1[0] - 400, q1[1], q1[2]]); q2 = V(a)
    check(abs(q2[0] - q1[0]) < 1e-6, f'замеренная вдоль линии — не едет: {q1[0]:.1f} → {q2[0]:.1f}')

    # вектор от линии: касание у верхней линии — начало там, цель — точка на стене; на пятке встала точка
    S("window.__app.sel.clear(); window.__app.render()"); n1 = count('nodes')
    H = S("window.__app.z.walls[0].height")
    q0 = V(w); pg.click('button[data-tool="vector"]'); click([-1000, -2000, H], 2, 3)
    check(S("!!window.__app.chain"), 'касание у линии — вектор начат')
    click(V(w)); vs = S("window.__app.sc.meas.filter(m => m.kind === 'vector').map(m => [m.from, m.to])")
    src = vs[0][0] if vs else None; ps = V(src) if src else [0, 0, 0]
    check(len(vs) == 1 and vs[0][1] == w and count('nodes') == n1 + 1 and abs(ps[2] - H) < 1e-6, f'вектор от линии к точке стены, пятка на линии: {ps}')

    # высотой (088): длина 2000 — цель встаёт по высоте, поперёк остаётся, как нарисовано
    import math
    pg.click('button[data-act="vaxis"][data-axis="2"]'); focus(pg, 'vlen', 'button.fld[data-key="vlen"]', False, 'click'); pg.keyboard.type('2000'); pg.keyboard.press('Enter')
    LEN = lambda: S(f"Math.hypot(...[0, 1, 2].map(k => window.__app.sc.p('{w}')[k] - window.__app.sc.p('{src}')[k]))")
    pw2, ps2 = V(w), V(src)
    check(abs(LEN() - 2000) < 0.01 and abs(pw2[0] - q0[0]) < 1e-6 and abs(pw2[2] - (H - math.sqrt(2000 ** 2 - (q0[0] - ps2[0]) ** 2))) < 0.2,
          f'вектор высоты 2000: цель на своей вертикали, по длине: {pw2}')
    # цель тянешь по стене — идёт по окружности вокруг пятки, длина держится; отпустил — пересчёт, длина та же
    S("window.__app.setTool(null); window.__app.sel.clear(); window.__app.render()")
    x0, y0 = at(pw2); x1, y1 = at([0, -2000, pw2[2]]); pg.mouse.move(x0, y0); pg.mouse.down()
    for k in range(1, 9): pg.mouse.move(x0 + (x1 - x0) * k / 8, y0 + (y1 - y0) * k / 8)
    mid, lm = V(w), LEN(); pg.mouse.up(); fin, lf = V(w), LEN()
    check(abs(lm - 2000) < 0.01 and mid[2] > pw2[2] + 50, f'тянешь — по окружности (длина {lm:.3f}, выше: {mid[2]:.0f})')
    check(abs(lf - 2000) < 0.01 and abs(fin[0]) < 3 and inner(w), f'отпустил — на стене, длина {lf:.3f}: {fin}')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

    # меню вида: в 3D касание по пустому месту — ничего не выбрано, «Вид» и перспектива
    S("window.__app.setTool(null); window.__app.go3d(); window.__app.finishAnim()")
    pg.mouse.click(60, 860)
    check(S("window.__app.sel.size") == 0 and has_fov() and 'Вид' in S("document.getElementById('menu').innerText"), 'ничего не выбрано — меню вида: «Перспектива»')
    S(f"window.__app.sel = new Set(['n:{w}']); window.__app.render()")
    check(not has_fov(), 'выбрана точка — «Перспективы» нет')
    S("window.__app.sel.clear(); window.__app.show('top'); window.__app.finishAnim(); window.__app.render()")
    check(not has_fov(), 'прямой вид — без перспективы, поля нет')
    pg.screenshot(path=f'{OUT}/obraz.png')

    # «Удалить» в образмерке (094): точка с запросом на линии уходит сама, линия срастается; с угла снимается запрос
    S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1000], 0.15); S("window.__app.sel.clear(); window.__app.render()")
    pg.click('button[data-tool="pb"]'); click([-900, -2000, 0], 3, -2); r = sel1(); pg.keyboard.press('Escape'); S("window.__app.setTool(null); window.__app.render()")
    L0 = count('lines'); S(f"window.__app.sel = new Set(['n:{r}']); window.__app.render()")
    check(r and req(r, 0) and S("!document.querySelector('button[data-act=\"delete\"]').disabled"), 'точка с запросом на линии — «Удалить» есть')
    pg.click('button[data-act="delete"]')
    check(not S(f"window.__app.sc.nodes.has('{r}')") and count('lines') == L0 - 1, 'ушла, линия под ней срослась')
    pg.keyboard.press('Control+z'); check(S(f"window.__app.sc.nodes.has('{r}')") and req(r, 0), 'Ctrl+Z — вернулась с запросом')
    cn = S("window.__app.z.walls[0] ? window.__app.sc.faces.get(window.__app.z.walls[0].faces[0]).loop[0] : null")
    S(f"window.__app.sc.req.set('{cn}', 4); window.__app.sel = new Set(['n:{cn}']); window.__app.render()"); pg.click('button[data-act="delete"]')
    check(S(f"window.__app.sc.nodes.has('{cn}')") and not req(cn, 2), 'угол стены: запрос снят, угол стоит')

    # число, совпавшее с серым (точка ждёт замера), — тоже замер (096)
    S("window.__app.sel.clear(); window.__app.render()")
    pg.click('button[data-tool="pb"]'); click([-400, -2000, 0], 3, -2); r2 = sel1()
    shown = S("window.__app.edit.input"); check(S("window.__app.edit.key") == 'm0' and shown != '', f'точка ждёт синего, в поле серое: {shown}')
    for ch in shown.replace('−', '-'): pg.keyboard.press(ch)
    pg.keyboard.press('Enter')
    check(S(f"window.__app.measured('{r2}', 0)") is not None, f'набрал то же, что серое, — замер записан: {S(f"window.__app.measured(\'{r2}\', 0)")}')
    pg.keyboard.press('Escape'); S("window.__app.setTool(null); window.__app.render()")

    check(not errors, f'без ошибок на странице: {errors[:2]}')
    b.close()
print(f'{sum(ok)} из {len(ok)}')
