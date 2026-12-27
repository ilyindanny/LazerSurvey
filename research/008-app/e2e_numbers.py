"""Этап 3: числа в построении, «Орто», вращение 3D. Сервер разработки на 5173, затем python3 e2e_numbers.py [папка]."""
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
    def boot():
        pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    pg.goto('http://localhost:5173/'); boot()
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); boot()
    at = lambda q: pg.evaluate(f"window.__scr({json.dumps(q)})")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def hover(q): x, y = at(q); pg.mouse.move(x, y)
    def center(q):                                                # поставить точку чертежа в середину поля (тест не зависит от кадра)
        S(f"(() => {{ const a = window.__app, B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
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

    # --- у узла и линии полей нет: их поведение ещё не решено ---
    pg.keyboard.press('Escape')                                   # отжать инструмент
    click([1200, -800, 0])
    check(S("[...window.__app.sel][0]").startswith('n:') and 'Узел' in pg.inner_text('#props') and pg.locator('#props button.fld').count() == 0, 'узел: только заголовок, полей нет')
    pg.keyboard.press('Escape'); click([600, 0, 0])
    check(S("[...window.__app.sel][0]").startswith('l:') and 'Линия' in pg.inner_text('#props') and pg.locator('#props button.fld').count() == 0, 'линия: только заголовок, полей нет')
    pg.keyboard.type('5'); check(S("window.__app.edit.key") is None, 'набор без полей никуда не идёт')
    pg.keyboard.press('Backspace'); check(S("window.__app.sel.size") == 0, 'Backspace без поля удаляет выделенное (как и было)')
    pg.keyboard.press('Meta+z')
    ok_esc = S("""(() => { const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()""")
    check(ok_esc, 'Esc поглощается страницей — Safari не выходит из полноэкранного режима')

    # --- табло: обычный калькулятор ---
    pg.click('#disp'); [pg.click(f'#keys button[data-key="{k}"]') for k in ['2', '×', '3']]; pg.click('#keys button[data-key="enter"]')
    check('6' in pg.inner_text('#disp') and S("window.__app.calc.on"), 'табло: 2×3 = 6, поля не тронуты')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); check(not S("window.__app.calc.on"), 'Esc — выход из табло')
    # быстрые нажатия: палец ещё на кнопке, когда меню перерисовывается (после прошлой цифры гаснет подсветка) — цифра не теряется
    pg.click('#disp')
    pos = S("Object.fromEntries([...document.querySelectorAll('#keys button')].map(b => { const r = b.getBoundingClientRect(); return [b.dataset.key, [r.x + r.width / 2, r.y + r.height / 2]]; }))")
    for k in '1234567':
        pg.mouse.move(*pos[k])
        pg.mouse.down(); pg.wait_for_timeout(110); pg.mouse.up(); pg.wait_for_timeout(40)
    got = S("window.__app.calc.input"); check(got == '1234567', f'семь быстрых нажатий — семь цифр: {got}')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

    # --- стена: с вида спереди сама уходит на план; высота с прошлого раза; длины числом ---
    S("window.__app.sel.clear(); window.__app.show('front')")
    pg.click('button[data-tool="wall"]'); check(S("(window.__app.look ? window.__app.look.name : '3D')") == 'Сверху', '«Стена» сама открывает вид сверху')
    check(fld('wallh') == '2900', 'высота стены по умолчанию 2900')
    focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'click'); pg.keyboard.type('2750'); pg.keyboard.press('Enter')
    zoom_out(); center([3000, -500, 0]); click([2500, 0, 0]); pg.keyboard.type('1000'); pg.keyboard.press('Enter')
    check('Покажи, куда' in pg.inner_text('#info') and S("window.__app.held.get('len')") == 1000, 'без направления длина не ставится — держит шаг и просит показать (055)')
    hover([3200, 0, 0]); pg.keyboard.press('Enter')
    hover([3500, -1500, 0]); pg.keyboard.type('600'); pg.keyboard.press('Enter')
    check(S("window.__app.z.walls.length") == 1 and S("window.__app.z.walls[0].height") == 2750 and S("window.__app.z.walls[0].faces.length") == 2,
          'змейка стены по числам на высоту 2750')
    focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'click'); pg.keyboard.type('3000'); pg.keyboard.press('Enter')
    check(S("window.__app.z.walls[0].height") == 3000 and S("[...window.__app.sc.nodes.keys()].filter(id => Math.round(window.__v(id)[2]) === 3000).length") == 3,
          'высота посреди змейки меняет всю змейку')
    pg.keyboard.press('Escape'); pg.screenshot(path=f'{OUT}/n_wall.png')
    pg.wait_for_timeout(400); pg.reload(); boot()
    check(not S("window.__app.arch"), 'зона с нарисованным открылась в образмерке (решение 020)'); pg.click('button[data-act="arch"]')
    pg.click('button[data-tool="wall"]'); check(fld('wallh') == '3000', 'после перезагрузки высота стены — с прошлого раза')
    pg.keyboard.press('Escape')

    # --- стена от стены: стык остаётся за старой, наклон — на первом отрезке новой ---
    S("window.__app.show('top')"); pg.click('button[data-tool="wall"]')
    focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'click'); pg.keyboard.type('2000'); pg.keyboard.press('Enter')
    center([3500, -2000, 0]); click([2500, -2000, 0]); click([3500, -2000, 0]); pg.keyboard.press('Escape')        # стена А, закончена
    click([3500, -2000, 0]); click([4500, -2000, 0])                                     # стена Б от её конца
    focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'click'); pg.keyboard.type('2400'); pg.keyboard.press('Enter')
    hs = S("""(() => { const a = window.__app, w = a.z.walls.slice(-2); return w.map(x => x.top.map(t => Math.round(window.__v(t)[2]))); })()""")
    check(hs == [[2000, 2000], [2000, 2400]], f'старая стена цела, у новой первый отрезок наклонный: {hs}')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

    # --- «Орто» ---
    if S("window.__app.tool"): pg.click('button[data-act="finish"]')
    got = []
    for yaw, pitch in [(1.4, 0.2), (0.3, -1.1), (3.0, 0.4), (-0.2, 0.3)]:
        S(f"window.__app.sel.clear(); window.__app.go3d(); Object.assign(window.__app.cam, {{ yaw: {yaw}, pitch: {pitch} }})")
        pg.click('button[data-act="ortho"]'); got.append(S("(window.__app.look ? window.__app.look.name : '3D')"))
    check(got == ['Слева', 'Снизу', 'Сзади', 'Спереди'], f'«Орто» без выбора — ближайший прямой вид: {got}')
    pg.click('button[data-act="ortho"]'); n2 = S("window.__app.look.name")
    pg.click('button[data-act="ortho"]'); n3 = S("window.__app.look.name")
    pg.click('button[data-act="ortho"]'); n4 = S("window.__app.look.name")
    check((n2, n3, n4) == ('Сверху', 'Спереди', 'Сверху'), f'«Орто» ещё раз — сверху, ещё раз — обратно на свой вид: {(n2, n3, n4)}')
    S("window.__app.go3d(); Object.assign(window.__app.cam, { yaw: 1.4, pitch: 0.2 })")
    seq = []
    for _ in range(3): pg.click('button[data-act="ortho"]'); seq.append(S("window.__app.look.name"))
    check(seq == ['Слева', 'Сверху', 'Слева'], f'помнит вид, с которого ушёл на план: {seq}')
    S("window.__app.show('top')"); click([1000, 0, 0]); pg.click('button[data-act="ortho"]')
    # линия вдоль ближнего края чертежа (y = 0), с плана видна ребром — смотришь на неё из середины чертежа, к лазеру (076)
    check(S("(window.__app.look ? window.__app.look.name : '3D')") == 'Сзади' and 'Сзади' in pg.inner_text('#info'), '«Орто» с выбранной линией — на её стену, из середины чертежа (сзади)')

    # --- 3D: линия рисуется в объёме — вверх по оси высоты по шагу и числом, на грань; цепочка живёт сквозь виды ---
    S("window.__app.sel.clear(); window.__app.show('top')"); pg.click('button[data-tool="line"]')
    center([2500, -2000, 0]); click([2500, -2000, 0]); S("window.__app.go3d(); Object.assign(window.__app.cam, { yaw: 3.5, pitch: 0.35 })")   # смотрим с фронта: стена на −2000 ближняя
    center([3000, -2000, 1000])
    check(S("window.__app.tool") == 'line' and S("window.__app.chain") is not None, 'в 3D инструмент и начатая цепочка на месте')
    hover([2500, -2000, 1230]); sn = S("window.__app.snap")
    check(sn and sn['kind'] == 'axis' and sn.get('axis') == 2 and abs(sn['q'][2] - 1200) < 1e-6, f'над точкой — по оси высоты, по шагу 100: {sn and sn["kind"]}, {sn and sn["q"]}')
    pg.keyboard.type('1500'); pg.keyboard.press('Enter')
    check([2500, -2000, 1500] in views(), 'число — длина по оси: точка ровно на 1500 вверх')
    hover([4000, -2000, 1000]); sn = S("window.__app.snap")
    click([4000, -2000, 1000]); pg.keyboard.press('Escape')
    on_face = [v for v in views() if abs(v[1] + 2000) < 0.2 and abs(v[0] - 4000) < 30 and abs(v[2] - 1000) < 30]
    check(sn and sn['kind'] == 'face' and on_face, f'касание стены — точка на её плоскости: {sn and sn["kind"]}, {on_face}')
    check(S("window.__app.sel.size") == 2 and all(k.startswith('l:') for k in S("[...window.__app.sel]")), 'нарисованное выбрано: две линии')
    pg.keyboard.press('Escape'); check(S("window.__app.tool") is None and S("window.__app.sel.size") == 2, 'Esc после цепочки отжимает инструмент, нарисованное остаётся выбранным')
    pg.keyboard.press('Escape')

    # --- плавный переход: плоский вид отъезжает в 3D, чуть подкрученный; середина и масштаб на месте ---
    S("window.__app.sel.clear(); window.__app.show('top')"); S("window.__app.turnMs = 600")
    s0 = S("window.__app.cam.s"); piv = S("window.__app.pivot()"); c0 = at(piv)
    pg.click('button[data-act="view3d"]'); pg.wait_for_timeout(200)
    mid = S("({ anim: !!window.__app.anim, look: window.__app.look, pitch: window.__app.cam.pitch })")
    check(mid['anim'] and mid['look'] is None and 1.25 < mid['pitch'] < 1.57, f'посреди перехода — уже объём, поворот идёт: {mid["pitch"]:.2f}')
    pg.wait_for_function('!window.__app.anim')
    import math
    yaw, pitch = S("window.__app.cam.yaw"), S("window.__app.cam.pitch"); yaw = math.remainder(yaw, 2 * math.pi)
    check(abs(math.degrees(pitch) - (90 + 0.15 * (28 - 90))) < 0.5 and abs(math.degrees(yaw) + 4.5) < 0.5, f'в конце — сверху, подкрученный к обычному 3D: наклон {math.degrees(pitch):.1f}°, поворот {math.degrees(yaw):.1f}°')
    c1 = at(piv); check(abs(S("window.__app.cam.s") - s0) < 1e-9 and abs(c1[0] - c0[0]) < 1 and abs(c1[1] - c0[1]) < 1, 'масштаб и середина чертежа на экране не сдвинулись')
    pg.screenshot(path=f'{OUT}/n_hint3d.png')
    pg.click('button[data-act="ortho"]'); pg.wait_for_function('!window.__app.anim')
    check(S("window.__app.look.name") == 'Сверху' and abs(S("window.__app.cam.pitch") - math.pi / 2) < 1e-9, 'из 3D «Орто» плавно возвращает план')
    S("window.__app.turnMs = 0")

    # --- выбрал грань снаружи — «Орто» показывает снаружи; изнутри — изнутри ---
    fid = S("window.__app.z.walls.slice(-2)[0].faces[0]")
    mid = S(f"(() => {{ const f = window.__app.sc.faces.get('{fid}'); const q = f.loop.map(id => window.__v(id)); return [0,1,2].map(k => q.reduce((s, p) => s + p[k], 0) / q.length); }})()")
    for yaw, label in [(0.4, 'с одной стороны'), (3.4, 'с другой стороны')]:
        S(f"window.__app.sel.clear(); window.__app.go3d(); Object.assign(window.__app.cam, {{ yaw: {yaw}, pitch: 0.3 }}); window.__app.render()")
        pt = [mid[0] + 250, mid[1], mid[2] + 450]; center(pt); click(pt)
        for _ in range(3):                                          # в перспективе перед ней может оказаться другое — касание ещё раз
            if S("[...window.__app.sel][0]") == f'f:{fid}': break
            pg.wait_for_timeout(400); click(pt)
        ok_sel = S("[...window.__app.sel][0]") == f'f:{fid}'
        t0 = json.dumps(S("({ yaw: window.__app.cam.yaw, pitch: window.__app.cam.pitch })"))
        pg.click('button[data-act="ortho"]'); side = S("""(() => { const a = window.__app, B = a.B(), t = """ + t0 + """, c = Math.cos(t.pitch), s = Math.sin(t.pitch);
      const F = [c * Math.sin(t.yaw), -c * Math.cos(t.yaw), -s], H = [Math.sin(t.yaw), -Math.cos(t.yaw), 0];
      const d = B.f[0] * F[0] + B.f[1] * F[1] + B.f[2] * F[2]; return Math.abs(d) > 1e-6 ? d : B.f[0] * H[0] + B.f[1] * H[1]; })()""")
        check(ok_sel and side > 0, f'грань выбрана {label} — «Орто» показывает её с той стороны, откуда смотришь ({side:.2f})')
    if S("window.__app.tool"): pg.click('button[data-act="finish"]')

    # --- фигура на стене: в виде прямо на стену выбирается она, а не стена; с выбранной стеной «Орто» — стена ↔ сверху ---
    wf = S("window.__app.z.walls.slice(-2)[0].faces[0]")
    S(f"window.__app.go3d(); window.__app.sel = new Set(['f:{wf}']); window.__app.render()"); pg.click('button[data-act="ortho"]')
    wv = S("window.__app.look.name")
    pg.click('button[data-tool="line"]')
    for q in [[3100, -2000, 700], [3300, -2000, 900], [3300, -2000, 700], [3100, -2000, 700]]: click(q)
    pg.click('button[data-act="fill"]'); tri = S("[...window.__app.sel][0]"); pg.click('button[data-act="finish"]')
    S("window.__app.sel.clear(); window.__app.render()"); click([3250, -2000, 760])
    check(tri.startswith('f:') and S("[...window.__app.sel]") == [tri], f'треугольник на стене выбирается в виде на стену ({wv})')
    click([2800, -2000, 300]); check(S("[...window.__app.sel]") == [f'f:{wf}'], 'мимо треугольника — стена')
    seq = [S("window.__app.look.name")]
    for _ in range(3): pg.click('button[data-act="ortho"]'); seq.append(S("window.__app.look.name"))
    check(seq == [seq[0], 'Сверху', seq[0], 'Сверху'] and seq[0] in ('Спереди', 'Сзади'), f'с выбранной стеной: стена ↔ сверху, обратно с той же стороны {seq}')
    pg.keyboard.press('Escape')

    # --- 3D: модель идёт за курсором, середина стоит на месте ---
    S("window.__app.sel.clear(); window.__app.go3d()")
    piv = S("window.__app.pivot()"); near_pt = S("(() => { const a = window.__app, B = a.B(); return [...a.sc.nodes.keys()].map(id => window.__v(id)).sort((p, q) => (p[0]*B.f[0]+p[1]*B.f[1]+p[2]*B.f[2]) - (q[0]*B.f[0]+q[1]*B.f[1]+q[2]*B.f[2]))[0]; })()")
    x0 = at(near_pt)[0]; c0 = at(piv)
    pg.mouse.move(250, 750); pg.mouse.down(); pg.mouse.move(290, 750, steps=4); pg.mouse.up()
    x1 = at(near_pt)[0]; c1 = at(piv)
    check(x1 > x0, f'тянешь вправо — ближняя к тебе сторона едет вправо ({x0:.0f} → {x1:.0f})')
    check(abs(c1[0] - c0[0]) < 1 and abs(c1[1] - c0[1]) < 1, 'середина чертежа стоит на экране на месте')
    S("window.__app.sel = new Set(['n:' + [...window.__app.sc.nodes.keys()].find(id => window.__v(id)[0] === 1200 && window.__v(id)[1] === 0)]); window.__app.render()")
    pv = S("window.__app.pivot()"); s0 = at(pv)
    pg.mouse.move(250, 750); pg.mouse.down(); pg.mouse.move(250, 700, steps=4); pg.mouse.move(300, 700, steps=4); pg.mouse.up()
    s1 = at(pv)
    check(abs(s1[0] - s0[0]) < 1 and abs(s1[1] - s0[1]) < 1 and pv[0] == 1200, 'выбран узел — вращается вокруг него')
    pg.screenshot(path=f'{OUT}/n_3d.png')
    # --- мелочи: снизу в 3D, ⌘ добавляет к выбору, ноль не предлагает «Удалить», висячих узлов не остаётся ---
    if S("window.__app.tool"): pg.click('button[data-act="finish"]')
    S("window.__app.sel.clear(); window.__app.render()")
    pg.mouse.move(250, 850); pg.mouse.down(); pg.mouse.move(250, 100, steps=10); pg.mouse.up()
    check(S("window.__app.cam.pitch") < -1.0, f'3D поворачивается и снизу: наклон {S("window.__app.cam.pitch"):.2f}')
    S("window.__app.show('top')"); center([0, 0, 0])
    click([0, 0, 0])
    check('n:zero' not in S("[...window.__app.sel]"), 'ноль не выбирается: касание берёт то, что рядом с ним')
    pg.keyboard.press('Escape')
    pg.click('button[data-tool="line"]')
    center([-1500, -500, 0])
    for q in [[-2000, 0, 0], [-1000, 0, 0], [-1000, -1000, 0], [-2000, -1000, 0], [-2000, 0, 0]]: click(q)
    pg.click('button[data-act="finish"]'); n0 = S("window.__app.sc.nodes.size")
    S("window.__app.sel.clear(); window.__app.render()")
    x, y = at([-1500, 0, 0]); pg.mouse.click(x, y)
    pg.keyboard.down('Meta'); x, y = at([-1000, -500, 0]); pg.mouse.click(x, y); pg.keyboard.up('Meta')
    check(S("window.__app.sel.size") == 2, '⌘ с касанием добавляет к выбору')
    S("window.__app.sel.clear(); window.__app.render()")
    click([-2000, 0, 0]); pg.keyboard.press('Delete'); click([-1000, -1000, 0]); pg.keyboard.press('Delete')
    check(S("window.__app.sc.nodes.size") == n0 - 4, f'прямоугольник удалён двумя углами — висячих узлов не осталось ({S("window.__app.sc.nodes.size")} из {n0})')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
