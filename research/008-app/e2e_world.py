"""Единая схема (решение 050, research/011-world): «Орто» — наименьший поворот к виду, где выбранное лежит плоско;
выбор — ближайшее к тебе, касание ещё раз — следующее. Случаи автора. Сервер на 5173, затем python3 e2e_world.py [папка]."""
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
INSTALL = open(__file__.replace('e2e_world.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
LINES = """(segs) => { const a = window.__app, sc = a.sc, f = a.frame(); const ids = [];
  const V = (p) => sc.node([0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k]));
  a.change(() => { for (const [p, q] of segs) ids.push(sc.line(V(p), V(q))); }); return ids; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js, arg=None: pg.evaluate(js, arg)
    def fresh():
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
        S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def center(q): S(f"(() => {{ const a = window.__app, B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    turn = lambda yaw, pitch: S(f"(() => {{ const a = window.__app; a.go3d(); Object.assign(a.cam, {{ yaw: {yaw}, pitch: {pitch}, s: 0.2 }}); a.render(); }})()")
    ortho = lambda: (pg.click('button[data-act="ortho"]'), S("window.__app.look.name"))[1]
    view_f = lambda: S("window.__app.B().f").copy()
    def straight():  # вид точно по оси: поворот кратен 90°, наклон 0 или ±90°
        c = S("({ yaw: window.__app.cam.yaw, pitch: window.__app.cam.pitch })"); q = math.pi / 2
        return abs(math.remainder(c['yaw'], q)) < 1e-9 and min(abs(c['pitch']), abs(abs(c['pitch']) - q)) < 1e-9
    fresh()

    # 1. Одна стена; выбрал спереди, повернул её «на себя» другой стороной — «Орто» показывает с той стороны, откуда смотришь
    pg.click('button[data-tool="wall"]'); focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'click'); pg.keyboard.type('2700'); pg.keyboard.press('Enter')
    center([1000, 0, 0]); click([0, 0, 0]); click([2000, 0, 0]); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    wf = S("window.__app.z.walls[0].faces[0]"); S(f"window.__app.sel = new Set(['f:{wf}']); window.__app.render()")
    turn(0.3, 0.3); n_front = ortho(); f_front = view_f()
    turn(math.pi - 0.4, 0.35); n_back = ortho(); f_back = view_f()
    check(n_front == 'Спереди' and n_back == 'Сзади' and f_front[1] < -0.999 and f_back[1] > 0.999, f'одна стена: спереди — спереди, развернул — сзади ({n_front}, {n_back})')
    check(straight() and abs(S("window.__app.B().u[2]") - 1) < 1e-9, 'вид ровный, высота вверх')
    turn(-1.2, 0.4); n_side = ortho()
    check(n_side in ('Спереди', 'Сзади'), f'стену ребром не показывает: повернул вбок — всё равно прямо на неё ({n_side})')

    # 2. Вид справа без выбранного: края стены совпали — берётся ближний к тебе, касание ещё раз — дальний
    S("window.__app.sel.clear(); window.__app.render()"); turn(-1.3, 0.2); n = ortho()
    check(n == 'Справа' and straight(), f'без выбранного — ровно справа ({n})')
    center([1000, 0, 1350]); click([1000, 0, 1350])
    first = S("[...window.__app.sel][0]"); v1 = S(f"(() => {{ const l = window.__app.sc.lines.get('{first[2:]}'); return l ? [window.__v(l.a)[0], window.__v(l.b)[0]] : null; }})()") if first and first.startswith('l:') else None
    check(v1 == [2000, 2000], f'край стены ближе к тебе (x 2000) — первым: {first} {v1}')
    pg.wait_for_timeout(400); click([1000, 0, 1350])   # касание ещё раз — не подряд (подряд — двойное, 056)
    second = S("[...window.__app.sel][0]"); v2 = S(f"(() => {{ const l = window.__app.sc.lines.get('{second[2:]}'); return l ? [window.__v(l.a)[0], window.__v(l.b)[0]] : null; }})()") if second and second.startswith('l:') else None
    check(v2 == [0, 0], f'касание ещё раз — тот, что за ним (x 0): {second} {v2}')
    pg.wait_for_timeout(400); click([1000, 0, 1350]); third = S("[...window.__app.sel][0]")
    check(third == first, f'и ещё раз — снова первый, по кругу (стена ребром не берётся): {third}')
    pg.screenshot(path=f'{OUT}/w_right.png')

    # 3. Повёрнутый 3D, на полу поперёк ничего нет — одна вертикальная линия: «Орто» ровно сбоку
    fresh(); vert = S(LINES, [[[2000, -500, 0], [2000, -500, 2400]]])
    S(f"window.__app.sel = new Set(['l:{vert[0]}']); window.__app.render()"); turn(-0.9, 0.35); n = ortho()
    check(n == 'Справа' and straight(), f'одна вертикальная линия, смотришь больше справа — ровно справа ({n})')
    turn(-0.3, 0.35); n = ortho(); check(n == 'Спереди' and straight(), f'больше спереди — ровно спереди ({n})')
    S("window.__app.sel.clear(); window.__app.render()"); turn(2.5, -0.9); n = ortho()
    check(n == 'Снизу' and straight(), f'ничего не выбрано — ближайший вид вдоль осей, ровно ({n})')

    # 4. Рисуешь боковую стенку: вертикаль и линия вглубь — «Орто» на её плоскость; дальше рисуется в ней же
    fresh(); side = S(LINES, [[[2000, 0, 0], [2000, 0, 2400]], [[2000, 0, 2400], [2000, -900, 2400]]])
    S(f"window.__app.sel = new Set({json.dumps(['l:' + i for i in side])}); window.__app.render()"); turn(-0.3, 0.3); n = ortho()
    check(n == 'Справа' and straight(), f'боковая стенка из двух линий — прямо на неё, хоть смотрел больше спереди ({n})')
    center([2000, -450, 1200]); pg.click('button[data-tool="line"]'); click([2000, -900, 2400]); click([2000, -900, 0]); pg.keyboard.press('Escape')
    xs = S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id)).filter(v => v[1] === -900).map(v => v[0])")
    check(xs and all(x == 2000 for x in xs) and len(xs) == 2, f'дальше рисуется в плоскости стенки: x = {xs}')
    pg.screenshot(path=f'{OUT}/w_side.png')
    # 5. Пока рисуешь, нарисованное выбрано — за его последний узел можно взяться и перетащить; цепочка идёт дальше оттуда
    fresh(); S("window.__app.show('front')"); center([1000, 0, 1000]); pg.click('button[data-tool="line"]')
    click([0, 0, 0]); click([1000, 0, 0]); click([1000, 0, 1000])
    n_lines = S("window.__app.sc.lines.size")
    x0, y0 = at([1000, 0, 1000]); x1, y1 = at([1500, 0, 1200])
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4); pg.mouse.move(x1, y1, steps=4); pg.mouse.up()
    vs = S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    check([1500, 0, 1200] in vs and [1000, 0, 1000] not in vs and S("window.__app.sc.lines.size") == n_lines, f'последний узел перетащен, линий столько же: {vs}')
    check(S("window.__app.tool") == 'line' and S("window.__app.chain") is not None, 'инструмент и цепочка на месте')
    click([1500, 0, 2000])
    check(S("[...window.__app.sc.lines.values()].some(l => { const a = window.__v(l.a), b = window.__v(l.b); return JSON.stringify([a, b].sort()) === JSON.stringify([[1500, 0, 1200], [1500, 0, 2000]].sort()); })"), 'цепочка пошла дальше от нового места')
    click([1500, 0, 2000]); check(S("window.__app.chain") is None, 'касание своего последнего узла без движения — как прежде, конец цепочки')
    pg.keyboard.press('Meta+z'); pg.keyboard.press('Meta+z')
    vs = S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    check([1000, 0, 1000] in vs and [1500, 0, 1200] not in vs, 'перетаскивание — один шаг отмены')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
