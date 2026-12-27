"""Линии (research/010-lines): плоскость, проекции, ручки, соединение, 3D. Сервер разработки на 5173, затем
python3 e2e_lines.py [папка]. Сценарий автора: П-образная ниша и балка той же глубины, что боковые стенки."""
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
INSTALL = """() => { window.__app.turnMs = 0; window.__scr = (q) => window.__app.screenOf(q);
  window.__v = (id) => { const a = window.__app, f = a.frame(), p = a.sc.p(id), r = [0,1,2].map(k => p[k] - f.origin[k]);
    const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [d(r, f.x), d(r, f.y), d(r, f.z)].map(x => Math.round(x * 10) / 10); }; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def hover(q): x, y = at(q); pg.mouse.move(x, y)
    def drag(q0, q1):
        x0, y0 = at(q0); x1, y1 = at(q1); pg.mouse.move(x0, y0); pg.mouse.down()
        pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4); pg.mouse.move(x1, y1, steps=4); pg.mouse.up()
    def center(q): S(f"(() => {{ const a = window.__app, B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    views = lambda: S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => JSON.stringify(window.__v(id)) === JSON.stringify({json.dumps(q)})) || null")
    lines_at = lambda nid: S(f"[...window.__app.sc.lines.values()].filter(l => l.a === '{nid}' || l.b === '{nid}').length")

    # --- П-образная ниша 1200 × 600 высотой 2400: левая стенка, задняя, правая ---
    pg.click('button[data-tool="wall"]'); focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'click'); pg.keyboard.type('2400'); pg.keyboard.press('Enter')
    center([600, -300, 0])
    for q in [[0, 0, 0], [0, -600, 0], [1200, -600, 0], [1200, 0, 0]]: click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
    check(S("window.__app.z.walls.length") == 1 and len(S("window.__app.z.walls[0].faces")) == 3, 'ниша из трёх стенок')

    # --- спереди: низ балки на 2100 — линия в плоскости фронта, хоть на экране там же узлы задней стенки ---
    S("window.__app.show('front')"); center([600, 0, 1800])
    pg.click('button[data-tool="line"]')
    hover([0, 0, 2400]); sn = S("window.__app.snap")
    check(sn and sn['kind'] == 'node', 'передний верхний угол стенки — на плоскости фронта: соединяемся')
    hover([0, -600, 2400]); click([0, 0, 2400])
    hover([1200, 0, 2400]); click([1200, 0, 2400])
    top_line = S("[...window.__app.sel][0]")
    check(S("window.__app.sel.size") == 1 and top_line.startswith('l:'), 'что рисуешь — то и выбрано')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    # линия на другой глубине: сверху дорисовать заднюю кромку балки на 2100 (y = −600), потом спереди — переднюю
    S("window.__app.show('top')"); center([600, -300, 0])
    S("window.__app.sel.clear(); window.__app.look = { ...window.__app.look, at: [0, 0, 2100] }; window.__app.render()")   # план на высоте 2100 (выбранное задавало бы свою)
    pg.click('button[data-tool="line"]'); click([0, -600, 0]); click([1200, -600, 0]); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    check(node_at([0, -600, 2100]) and node_at([1200, -600, 2100]), 'сверху на уровне 2100 — задняя кромка балки')
    S("window.__app.sel.clear(); window.__app.show('front')"); center([600, 0, 1800])
    pg.click('button[data-tool="line"]')
    hover([0, 0, 2100]); sn = S("window.__app.snap")
    check(sn and sn['kind'] == 'proj', f'спереди на 2100 узел задней кромки — только проекция (пунктирное кольцо): {sn and sn["kind"]}')
    click([0, 0, 2100]); click([1200, 0, 2100]); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    check(node_at([0, 0, 2100]) and node_at([1200, 0, 2100]), 'передняя кромка легла в плоскость фронта, не ушла по диагонали к задней')
    bk, fr = node_at([0, -600, 2100]), node_at([0, 0, 2100])
    check(not S(f"[...window.__app.sc.lines.values()].some(l => (l.a === '{bk}' && l.b === '{fr}') || (l.a === '{fr}' && l.b === '{bk}'))"), 'с задней кромкой не соединилась')
    check(lines_at(bk) == 3, f'задняя кромка кончилась на ребре угла ниши — ребро разделилось в её узле, стенки его знают (106): {lines_at(bk)}')
    pg.screenshot(path=f'{OUT}/l_front.png')

    # --- ручка: выбрана линия у угла стенки — тянешь её конец, стенка стоит ---
    S("window.__app.sel.clear(); window.__app.render()"); click([600, 0, 2400])
    check(S("[...window.__app.sel]") == [top_line], 'касание по верху — та линия, что рисовали поверх')
    walls0 = S("window.__app.z.walls.length")
    drag([0, 0, 2400], [0, 0, 2300])
    check(node_at([0, 0, 2400]) and node_at([0, 0, 2300]), 'ручка: поехал только конец выбранной линии, угол стенки на месте')
    check(S("window.__app.z.walls.length") == walls0, 'стенка осталась ровной стеной')
    pg.keyboard.press('Meta+z'); check(node_at([0, 0, 2300]) is None and lines_at(node_at([0, 0, 2400])) >= 3, 'отмена — линия снова в углу стенки')

    # --- бросил на точку — соединились ---
    S("window.__app.sel.clear(); window.__app.render()"); click([600, 0, 2100])
    n0 = S("window.__app.sc.nodes.size")
    drag([1200, 0, 2100], [1200, 0, 2400])
    # низ балки лёг на ребро стенки и держится за него (064): ручка отделяет конец балки, точка на ребре остаётся
    check(S("window.__app.sc.nodes.size") == n0 and lines_at(node_at([1200, 0, 2400])) >= 4 and node_at([1200, 0, 2100]) is not None, 'конец брошен на угол стенки — соединились; точка балки на ребре стенки осталась')
    pg.keyboard.press('Meta+z')

    # --- сама точка: невыбранная не тянется (051) — повёл по ней, это рамка; коснулся — выбрана, тянешь — всё следом ---
    S("window.__app.sel.clear(); window.__app.render()")
    drag([0, 0, 2400], [0, 0, 2500])
    check(node_at([0, 0, 2400]) and node_at([0, 0, 2500]) is None, 'невыбранную точку повёл — она стоит (это рамка выбора)')
    click([0, 0, 2400]); check(S("[...window.__app.sel]")[0].startswith('n:'), 'коснулся — точка выбрана')
    drag([0, 0, 2400], [0, 0, 2500])
    check(node_at([0, 0, 2500]) and node_at([0, 0, 2400]) is None, 'выбранная точка — тянется сама, со всем, что в ней сходится')
    pg.keyboard.press('Meta+z')

    # --- 3D: тянешь ручку по оси высоты ---
    S("window.__app.sel = new Set(['" + top_line + "']); window.__app.go3d(); Object.assign(window.__app.cam, { yaw: 0.5, pitch: 0.4 }); window.__app.render()")
    center([600, 0, 2000])
    st = S("window.__app.step()"); drag([1200, 0, 2400], [1200, 0, 2630])
    check(node_at([1200, 0, 2400 + round(230 / st) * st]) is not None, f'в 3D ручка едет по оси высоты, по шагу сетки ({st})')
    pg.screenshot(path=f'{OUT}/l_3d.png')
    pg.keyboard.press('Meta+z')

    # --- ноль — знак (069): конец линии в нём — обычная ручка; тянешь — конец едет, ноль (начало вида) на месте ---
    S("window.__app.sel.clear(); window.__app.show('top')"); center([-500, 500, 0])
    pg.click('button[data-tool="line"]'); click([0, 0, 0]); click([-1000, 0, 0]); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    lz = S("[...window.__app.sel][0]")
    ez = S(f"(() => {{ const l = window.__app.sc.lines.get('{lz[2:]}'); return [l.a, l.b].find(n => window.__v(n).every(v => v === 0)); }})()")
    check(ez and S(f"window.__app.parts().nodes.has('{ez}')"), 'у линии от нуля в нуле — ручка, как у всех')
    z0 = S("JSON.stringify(window.__app.sc.zero)"); drag([0, 0, 0], [0, 500, 0])
    l = S(f"(() => {{ const l = window.__app.sc.lines.get('{lz[2:]}'); return [window.__v(l.a), window.__v(l.b)]; }})()")
    check([0, 500, 0] in l and S("JSON.stringify(window.__app.sc.zero)") == z0, f'конец линии уехал, ноль на месте: {l}')
    # --- ⌘Z / Ctrl+Z и в русской раскладке (там клавиша Z даёт «я») ---
    S("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'я', code: 'KeyZ', ctrlKey: true, cancelable: true }))")
    l = S(f"(() => {{ const l = window.__app.sc.lines.get('{lz[2:]}'); return l ? [window.__v(l.a), window.__v(l.b)] : null; }})()")
    check(l and [0, 0, 0] in l, 'Ctrl+Z в русской раскладке отменяет: линия снова от нуля')
    # --- короткие линии на длинной: касание берёт короткую ---
    S("window.__app.sel.clear(); window.__app.show('front')"); center([-1500, 0, 1000])
    pg.click('button[data-tool="line"]'); click([-1500, 0, 0]); click([-1500, 0, 2000]); pg.keyboard.press('Escape')
    click([-1500, 0, 500]); click([-1500, 0, 800]); pg.keyboard.press('Escape'); short = S("[...window.__app.sel][0]"); pg.keyboard.press('Escape')
    S("window.__app.sel.clear(); window.__app.render()"); click([-1500, 0, 650])
    check(S("[...window.__app.sel]") == [short], 'на длинной линии нарисованная короткая — касание берёт её')
    click([-1500, 0, 1500]); check(S("[...window.__app.sel]") != [short], 'мимо короткой — длинная')

    # --- задвоенное видно: два узла в одной точке ---
    S("""(() => { const a = window.__app, sc = a.sc, n = [...sc.nodes.values()][0]; const id = sc.newId('n'); sc.nodes.set(id, { id, p: [...n.p] }); a.render(); })()""")
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
