"""Этап 3: числа в построении, «Орто», вращение 3D. Сервер разработки на 5173, затем python3 e2e_numbers.py [папка]."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = """() => { window.__scr = (q) => { const a = window.__app; const B = a.B(); const c = a.cam;
  const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [c.cx + c.s*d(q,B.r), c.cy - c.s*d(q,B.u)]; };
  window.__v = (id) => { const a = window.__app, f = a.frame(), p = a.sc.p(id), r = [0,1,2].map(k => p[k] - f.origin[k]);
    const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [d(r, f.x), d(r, f.y), d(r, f.z)].map(x => Math.round(x * 10) / 10); }; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    def boot():
        pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    pg.goto('http://localhost:5173/'); boot()
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); boot()
    at = lambda q: pg.evaluate(f"window.__scr({json.dumps(q)})")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def hover(q): x, y = at(q); pg.mouse.move(x, y)
    def zoom_out(): pg.mouse.move(500, 500); pg.keyboard.down('Control'); pg.mouse.wheel(0, 100); pg.keyboard.up('Control')
    views = lambda: [n['q'] for n in S("[...window.__app.sc.nodes.keys()].map(id => ({ q: window.__v(id) }))")]
    fld = lambda key: pg.inner_text(f'button.fld[data-key="{key}"] .pv')

    # --- длина числом: линия сверху ---
    zoom_out(); pg.click('button[data-tool="line"]')
    click([0, 0, 0]); hover([1500, 0, 0])
    pg.keyboard.type('1200')
    check(S("window.__app.edit.key") == 'len' and fld('len') == '1200', 'набор сразу идёт в поле «Длина», видно в поле')
    pg.keyboard.press('Enter')
    check([1200, 0, 0] in views(), f'Enter: узел ровно на 1200 в сторону курсора {views()}')
    hover([1200, -3000, 0]); pg.keyboard.type('800'); pg.keyboard.press('Enter')
    check([1200, -800, 0] in views(), 'следующий отрезок 800 к фронту')
    # набрал выражение кнопками калькулятора
    hover([0, -800, 0])
    for k in ['1', '0', '0', '0', '+', '2', '0', '0']: pg.click(f'#keys button[data-key="{k}"]')
    pg.click('#keys button[data-key="enter"]')
    check([0, -800, 0] in views(), 'кнопки калькулятора: 1000+200 = 1200 влево (курсор ушёл в меню — направление осталось)')
    pg.keyboard.press('Escape')
    check(S("window.__app.chain") is None and S("window.__app.sc.lines.size") == 3, 'Esc — конец цепочки, три линии')
    pg.screenshot(path=f'{OUT}/n_lines.png')

    # --- координаты узла ---
    pg.keyboard.press('Escape')                                   # отжать инструмент
    click([1200, -800, 0])
    check(fld('n0:' + S("[...window.__app.sel][0].slice(2)")) == '1200', 'у узла поля вдоль, вглубь, высота')
    nid = S("[...window.__app.sel][0].slice(2)")
    pg.click(f'button.fld[data-key="n2:{nid}"]'); pg.keyboard.type('9'); pg.keyboard.press('Escape')
    check(fld(f'n2:{nid}') != '9' and S("window.__app.edit.key") == f'n2:{nid}', 'первый Esc отменяет набор, курсор в поле')
    pg.keyboard.press('Backspace')
    check(S("window.__app.sel.size") == 1 and S("window.__app.sc.nodes.has('" + nid + "')"), 'Backspace в поле правит поле, узел не удаляется')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    check(S("window.__app.edit.key") is None, 'второй Esc выходит из поля')
    pg.click(f'button.fld[data-key="n2:{nid}"]'); pg.keyboard.type('1000'); pg.keyboard.press('Enter')
    check(S(f"window.__v('{nid}')") == [1200, -800, 1000], 'высота узла числом')
    check(S("window.__app.edit.key") == f'n2:{nid}', 'последнее поле — курсор остаётся')
    pg.click(f'button.fld[data-key="n0:{nid}"]'); pg.keyboard.type('1500'); pg.keyboard.press('Enter')
    check(S("window.__app.edit.key") == f'n1:{nid}', 'Enter ведёт к следующему полю')
    pg.keyboard.type('900'); pg.click('#keys button[data-key="enter"]')
    check(S(f"window.__v('{nid}')") == [1500, -900, 1000], 'вдоль и вглубь числом')
    pg.keyboard.press('Meta+z'); check(S(f"window.__v('{nid}')") == [1500, -800, 1000], 'отмена — по шагу на каждое число')
    pg.keyboard.press('Meta+Shift+z')

    # --- длина линии: с конца, ближнего к касанию ---
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    click([900, 0, 0])                                              # первая линия 0 → 1200, у конца 1200
    lid = S("[...window.__app.sel][0].slice(2)")
    pg.click(f'button.fld[data-key="len:{lid}"]'); pg.keyboard.type('2000'); pg.keyboard.press('Enter')
    vs = views()
    check([2000, 0, 0] in vs and [0, 0, 0] in vs, f'длина линии 2000: двинулся ближний конец, ноль на месте')

    # --- табло: обычный калькулятор ---
    pg.click('#disp'); [pg.click(f'#keys button[data-key="{k}"]') for k in ['2', '×', '3']]; pg.click('#keys button[data-key="enter"]')
    check('6' in pg.inner_text('#disp') and S("window.__app.calc.on"), 'табло: 2×3 = 6, поля не тронуты')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); check(not S("window.__app.calc.on"), 'Esc — выход из табло')

    # --- стена: с вида спереди сама уходит на план; высота с прошлого раза; длины числом ---
    S("window.__app.sel.clear(); window.__app.setView('front')")
    pg.click('button[data-tool="wall"]'); check(S("window.__app.view") == 'top', '«Стена» сама открывает вид сверху')
    check(fld('wallh') == '2900', 'высота стены по умолчанию 2900')
    pg.click('button.fld[data-key="wallh"]'); pg.keyboard.type('2750'); pg.keyboard.press('Enter')
    zoom_out(); click([2500, 0, 0]); pg.keyboard.type('1000'); pg.keyboard.press('Enter')
    check('Покажите курсором' in pg.inner_text('#info'), 'без направления длина не ставится — просит показать курсором')
    hover([3200, 0, 0]); pg.keyboard.press('Enter')
    hover([3500, -1500, 0]); pg.keyboard.type('600'); pg.keyboard.press('Enter')
    check(S("window.__app.z.walls.length") == 1 and S("window.__app.z.walls[0].height") == 2750 and S("window.__app.z.walls[0].faces.length") == 2,
          'змейка стены по числам на высоту 2750')
    pg.click('button.fld[data-key="wallh"]'); pg.keyboard.type('3000'); pg.keyboard.press('Enter')
    check(S("window.__app.z.walls[0].height") == 3000 and S("[...window.__app.sc.nodes.values()].filter(n => Math.round(n.p[2]) === 3000).length") == 3,
          'высота посреди змейки меняет всю змейку')
    pg.keyboard.press('Escape'); pg.screenshot(path=f'{OUT}/n_wall.png')
    pg.wait_for_timeout(400); pg.reload(); boot()
    pg.click('button[data-tool="wall"]'); check(fld('wallh') == '3000', 'после перезагрузки высота стены — с прошлого раза')
    pg.keyboard.press('Escape')

    # --- «Орто» ---
    S("window.__app.sel.clear(); window.__app.setView('3d')")
    pg.click('button[data-act="ortho"]'); v1 = S("window.__app.view")
    pg.click('button[data-act="ortho"]'); v2 = S("window.__app.view")
    pg.click('button[data-act="ortho"]'); v3 = S("window.__app.view")
    check((v1, v2, v3) == ('top', 'front', 'top'), f'«Орто» без выбора: сверху → спереди → сверху ({v1}, {v2}, {v3})')
    click([1000, 0, 0]); pg.click('button[data-act="ortho"]')
    check(S("window.__app.view") == 'line' and 'По линии' in pg.inner_text('#info'), '«Орто» с выбранной линией — вид по линии')

    # --- 3D: модель идёт за курсором, середина стоит на месте ---
    S("window.__app.sel.clear(); window.__app.setView('3d')")
    piv = S("window.__app.pivot()"); near_pt = S("(() => { const a = window.__app, B = a.B(); return [...a.sc.nodes.keys()].map(id => window.__v(id)).sort((p, q) => (p[0]*B.f[0]+p[1]*B.f[1]+p[2]*B.f[2]) - (q[0]*B.f[0]+q[1]*B.f[1]+q[2]*B.f[2]))[0]; })()")
    x0 = at(near_pt)[0]; c0 = at(piv)
    pg.mouse.move(250, 750); pg.mouse.down(); pg.mouse.move(290, 750, steps=4); pg.mouse.up()
    x1 = at(near_pt)[0]; c1 = at(piv)
    check(x1 > x0, f'тянешь вправо — ближняя к тебе сторона едет вправо ({x0:.0f} → {x1:.0f})')
    check(abs(c1[0] - c0[0]) < 1 and abs(c1[1] - c0[1]) < 1, 'середина чертежа стоит на экране на месте')
    S("window.__app.sel = new Set(['n:' + [...window.__app.sc.nodes.keys()].find(id => window.__v(id)[0] === 2000)]); window.__app.render()")
    pv = S("window.__app.pivot()"); s0 = at(pv)
    pg.mouse.move(250, 750); pg.mouse.down(); pg.mouse.move(250, 700, steps=4); pg.mouse.move(300, 700, steps=4); pg.mouse.up()
    s1 = at(pv)
    check(abs(s1[0] - s0[0]) < 1 and abs(s1[1] - s0[1]) < 1 and pv[0] == 2000, 'выбран узел — вращается вокруг него')
    pg.screenshot(path=f'{OUT}/n_3d.png')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
