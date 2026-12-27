"""Точка на линии (решения 056, 064, 065). Сервер на 5173, затем python3 e2e_insert.py [папка].
Случай автора: затянутый квадрат из четырёх точек — двойной щелчок (или двойное касание) по стороне даёт пятую точку,
плоскость тянется и за ней. Медленное касание ещё раз — по-прежнему следующее под ним. Ровная стена на плане — новый
угол ребром; в 3D — точка на кромке, стена ровная. Сбоку точка на ребре угла, угол потянул к балке — точка стоит."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_insert.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
FACES = """(loops) => { const a = window.__app, sc = a.sc, f = a.frame(); const ids = [];
  const V = (p) => sc.node([0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k]));
  a.change(() => { for (const L of loops) { const n = L.map(V); n.forEach((x, i) => sc.line(x, n[(i + 1) % n.length])); ids.push(sc.face(n)); } }); return ids; }"""
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = None; errors = []
    S = lambda js, arg=None: pg.evaluate(js, arg)
    def fresh():
        # чистый лист — в новом окружении браузера, со своим пустым хранилищем: стирать базу из страницы, которая сама её
        # держит открытой, и тут же перезагружать — ненадёжно (старый чертёж мог остаться)
        global pg
        if pg: pg.context.close()
        pg = b.new_context(viewport={'width': 1366, 'height': 900}, has_touch=True).new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app'); S(INSTALL)
    fresh()
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => JSON.stringify(window.__v(id)) === JSON.stringify({json.dumps(q)})) || null")
    def drag(q0, q1):
        x0, y0 = at(q0); x1, y1 = at(q1); pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4); pg.mouse.move(x1, y1, steps=4); pg.mouse.up()

    # --- затянутый квадрат: двойной щелчок по стороне — пятая точка, грань за ней ---
    face = S(FACES, [[[0, 0, 0], [1000, 0, 0], [1000, -1000, 0], [0, -1000, 0]]])[0]
    center([500, -500, 0], 0.3); n0 = S("window.__app.sc.nodes.size")
    x, y = at([437, 0, 0]); pg.mouse.dblclick(x, y + 2)
    nid = node_at([450, 0, 0])
    check(nid is not None and S("window.__app.sc.nodes.size") == n0 + 1, f'двойной щелчок по стороне — точка на ней (по шагу сетки 50): {nid}')
    check(len(S(f"window.__app.sc.faces.get('{face}').loop")) == 5, 'грань — пять углов')
    check(S("[...window.__app.sel]") == [f'n:{nid}'], 'новая точка выбрана — её можно тянуть')
    drag([450, 0, 0], [450, 300, 0])
    loop = S(f"window.__app.sc.faces.get('{face}').loop.map(id => window.__v(id))")
    check([450, 300, 0] in loop and len(loop) == 5, f'потянул точку — плоскость тянется за ней: {loop}')
    pg.screenshot(path=f'{OUT}/insert_square.png')
    # двойной щелчок по самой точке — ничего не добавляется
    n1 = S("window.__app.sc.nodes.size"); x, y = at([1000, 0, 0]); pg.mouse.dblclick(x, y)
    check(S("window.__app.sc.nodes.size") == n1, 'двойной щелчок по точке — новой точки нет')
    # касание ещё раз, не подряд, — по-прежнему следующее под ним, точки не добавляет
    S("window.__app.sel.clear(); window.__app.render()"); x, y = at([985, -500, 0])
    pg.mouse.click(x, y); first = S("[...window.__app.sel][0]"); pg.wait_for_timeout(450); pg.mouse.click(x, y); second = S("[...window.__app.sel][0]")
    check(S("window.__app.sc.nodes.size") == n1 and first != second, f'медленно ещё раз — следующее под ним: {first} → {second}')

    # --- пальцем: двойное касание по стороне ---
    n2 = S("window.__app.sc.nodes.size"); x, y = at([0, -650, 0])
    pg.touchscreen.tap(x + 2, y); pg.wait_for_timeout(60); pg.touchscreen.tap(x + 2, y)
    check(S("window.__app.sc.nodes.size") == n2 + 1 and node_at([0, -650, 0]) is not None, 'двойное касание пальцем — точка на стороне')

    # --- ровная стена на плане: новый угол ребром, стена ровная; тянешь — едут низ и верх ---
    S("window.__app.sel.clear(); window.__app.render()")
    pg.mouse.click(*at([0, 0, 0]))
    pg.click('button[data-tool="wall"]'); center([2500, -2500, 0], 0.2)
    for q in [[2000, -2000, 0], [4000, -2000, 0], [4000, -3500, 0]]: pg.mouse.click(*at(q))
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
    walls0 = S("window.__app.z.walls.length"); h = S("window.__app.z.walls[0].height")
    x, y = at([3000, -2000, 0]); pg.mouse.dblclick(x, y + 2)
    w = S("window.__app.z.walls[0]")
    check(S("window.__app.z.walls.length") == walls0 and len(w['faces']) == 3 and node_at([3000, -2000, 0]) and node_at([3000, -2000, h]), 'стена на плане — новый угол ребром, стена ровная, граней три')
    drag([3000, -2000, 0], [3000, -1700, 0])
    check(node_at([3000, -1700, 0]) is not None and node_at([3000, -1700, h]) is not None and S("window.__app.z.walls.length") == walls0, 'потянул новый угол — низ и верх вместе, стена ровная')
    pg.screenshot(path=f'{OUT}/insert_wall.png')

    # --- в 3D по нижней линии стены — точка на кромке, стена остаётся ровной (064); потянул точку с кромки — линии и грани ---
    S("(() => { const a = window.__app; a.sel.clear(); a.go3d(); a.finishAnim(); Object.assign(a.cam, { yaw: -0.4, pitch: 0.35 }); a.render(); })()"); center([3800, -2700, 600], 0.2)
    x, y = at([4000, -3000, 0]); pg.mouse.dblclick(x, y)
    check(S("window.__app.z.walls.length") == walls0 and node_at([4000, -3000, 0]) is not None, 'в 3D точка на нижней линии стены — на кромке, стена ровная')
    # --- случай автора (065): сбоку на ребре угла — точка на 2400 двойным касанием, верхний угол — к балке; точка стоит ---
    fresh()
    pg.click('button[data-tool="wall"]'); center([0, -400, 0], 0.2)
    for q in ([0, -750, 0], [0, 0, 0], [2000, 0, 0]): x, y = at(q); pg.mouse.click(x, y)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    S("(() => { const a = window.__app; a.sel.clear(); a.show('left'); a.finishAnim(); a.render(); })()"); center([0, -400, 1400], 0.2)
    h = S("window.__v(window.__app.z.walls[0].top[1])")[2]
    x, y = at([0, 0, 2400]); pg.mouse.dblclick(x + 1, y)
    p2400 = node_at([0, 0, 2400]); check(p2400 is not None, f'точка на ребре угла на 2400 (высота стены {h})')
    S("window.__app.sel.clear(); window.__app.render()"); x, y = at([0, 0, h]); pg.mouse.click(x, y)   # взял угол
    drag([0, 0, h], [0, -150, 2400])
    check(node_at([0, -150, 2400]) is not None and node_at([0, 0, h]) is None, 'верхний угол уехал к балке')
    check(node_at([0, 0, 2400]) == p2400 and node_at([0, 0, 0]) is not None, 'точка на 2400 и низ угла на месте — стена не плывёт')
    pg.screenshot(path=f'{OUT}/insert_beam.png')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
