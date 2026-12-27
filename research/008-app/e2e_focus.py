"""Курсор в меню (решение 121, список автора 2026-12-28). Сервер на 5173, затем python3 e2e_focus.py [папка].
Курсор виден всегда, когда есть куда вводить: набор идёт туда, где горит. Выбрал — горит то, что запрошено: у вертикали —
ждущая ячейка первого запрошенного столбика, снизу (настройка enterUp); Enter — по этому столбику по кругу, на шапку не
переходит; дозаполнил столбик — в следующий раз курсор во втором. У точки Enter — по ждущим осям. Набранное, совпав с
числом поля, не сереет. Стрелка вбок или касание поля в фокусе — курсор у цифр: к числу поля дописать «+10».
У вектора во всю вертикаль длины — так же снизу вверх."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_focus.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
NICHE = open(__file__.replace('008-app/e2e_focus.py', '021-axes/author-2026-12-27-niche-ledge.json'), encoding='utf-8').read()
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js, a=None: pg.evaluate(js, a)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.render(); }})()")
    def click(q, dx=0, dy=0): x, y = at(q); pg.mouse.click(x + dx, y + dy)
    key = lambda: S("window.__app.edit.key")
    lit = lambda: S("(() => { const k = window.__app.edit.key; const b = k && document.querySelector(`button.fld[data-key=\"${k}\"]`); return !!b && b.classList.contains('on'); })()")
    def typ(t):
        for ch in t: pg.keyboard.press(ch)
    sel = lambda k: S(f"window.__app.numbers.commitPending(); window.__app.sel = new Set({json.dumps(k)}); window.__app.render()")

    # стена, образмерка, спереди; вертикаль по стене — 4 точки ждут зелёного
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
    pg.click('button[data-act="arch"]'); S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1200], 0.15)
    pg.click('button[data-tool="pg"]'); pg.click('button[data-act="vert"]'); click([-600, -2000, 1200])
    c = S("[...window.__app.sc.cols.values()][0]"); pts = c['pts']; cid = c['id']
    check(len(pts) == 4, f'вертикаль из 4 точек: {pts}')
    S("window.__app.setTool(null)")
    cell = lambda k, a: f'cc:{pts[k]}:{a}'

    # курсор — в нижней ждущей ячейке зелёного столбика; виден
    check(key() == cell(0, 1) and lit(), f'выбрал вертикаль — курсор внизу зелёного столбика и горит: {key()}')
    typ('100'); pg.keyboard.press('Enter'); check(key() == cell(1, 1), f'Enter — вверх по столбику: {key()}')
    typ('110'); pg.keyboard.press('Enter'); check(key() == cell(2, 1), f'и ещё вверх: {key()}')
    pg.keyboard.press('Enter'); check(key() == cell(3, 1), f'пустой Enter — дальше вверх, ничего не записал: {key()}')
    pg.keyboard.press('Enter'); check(key() == cell(0, 1), f'сверху — по кругу вниз, на шапку не переходит: {key()}')
    meas = S(f"[0,1,2,3].map(k => window.__app.measured({json.dumps(pts)}[k], 1))")
    check(meas[2] is None and meas[3] is None and meas[0] is not None and meas[1] is not None, f'записаны только набранные: {meas}')
    # снова выбрал — курсор в следующей ждущей
    sel([]); sel([f'c:{cid}']); check(key() == cell(2, 1), f'дозаполнять — курсор в следующей ждущей: {key()}')
    # запросил синий у всей вертикали — первый запрошенный столбик (синий) первым
    S(f"window.__app.toggleRequest({json.dumps(pts)}, 0)"); sel([]); sel([f'c:{cid}'])
    check(key() == cell(0, 0), f'запрошено два столбика — курсор в первом (синем), внизу: {key()}')
    for k in range(4): typ(str(200 + k)); pg.keyboard.press('Enter')
    check(key() == cell(0, 0), f'Enter по синему по кругу: {key()}')
    sel([]); sel([f'c:{cid}']); check(key() == cell(2, 1), f'синий заполнен — курсор во втором (зелёном), в ждущей: {key()}')

    # точка с двумя запросами: курсор в первой ждущей; пустой Enter — ко второй; набрал вторую — курсор снова на пустой
    fid = S(f"[...window.__app.sc.faces.values()].find(f => f.inner.includes('{pts[1]}'))?.id")   # стена вертикали; точка — посередине стены
    P = S(f"(() => {{ const a = window.__app, f = a.sc.faces.get('{fid}'), q = [0, 1, 2].map(k => f.loop.reduce((t, id) => t + a.sc.p(id)[k], 0) / f.loop.length); let id = ''; a.change(() => {{ id = a.sc.pointOnFaceAt('{fid}', q); a.sc.request(id, 0, true); }}); return id; }})()")
    check(P and S(f"window.__app.sc.nodes.has('{P}')"), f'точка на стене: {P}')
    S(f"window.__app.sc.request('{P}', 1, true)"); sel([f'n:{P}'])
    check(key() == 'm0' and lit(), f'точка ждёт синего и зелёного — курсор в синем: {key()}')
    pg.keyboard.press('Enter'); check(key() == 'm1', f'пустой Enter — к зелёному: {key()}')
    g0 = S(f"Math.abs(window.__app.sc.p('{P}')[1])"); typ(str(round(g0)));
    check(S("!!document.querySelector('button.fld.on .typing') && !document.querySelector('button.fld.on .sel')"), 'набрал то же, что число поля, — набор не сереет')
    pg.keyboard.press('Enter'); check(key() == 'm0', f'вбил зелёный — курсор ждёт на пустом синем: {key()}')

    # к числу поля дописать: стрелка вправо — курсор у цифр; «+10» Enter
    v0 = S("Math.abs(window.__app.sc.p(window.__app.selIds('n')[0])[0])")
    pg.keyboard.press('ArrowRight'); check(S("window.__app.edit.sel === false && !!document.querySelector('button.fld.on .caret')"), 'стрелка вправо — выделение снято, курсор мигает у цифр')
    typ('+10'); pg.keyboard.press('Enter')
    m0 = S(f"window.__app.measured('{P}', 0)"); check(m0 is not None and abs(abs(m0) - (round(v0 * 10) / 10 + 10)) < 0.11, f'дописал «+10» к числу поля: {v0} → {m0}')
    # касание поля в фокусе — тоже курсор у цифр
    sel([]); sel([f'n:{P}']); k = key(); pg.click(f'button.fld[data-key="{k}"]')
    check(key() == k and S("window.__app.edit.sel") is False and S("!!document.querySelector('button.fld.on .caret')"), f'коснулся поля в фокусе — курсор у цифр: {k}')
    # курсор виден и без запросов: набор идёт туда, где горит
    S(f"window.__app.sc.request('{P}', 0, false); window.__app.sc.request('{P}', 1, false)"); sel([]); sel([f'n:{P}'])
    check(key() is not None and lit(), f'без запросов курсор тоже виден: {key()}')

    # вектор во всю вертикаль (ниша автора): длины снизу вверх по кругу, шапка не входит
    S("async t => { await window.__app.openFile(t); }", NICHE); pg.wait_for_function("window.__app.sc.vcols.has('g3061')")
    sel(['g:g3061'])
    check(key() == 'gl:v3057' and lit(), f'вектор во всю вертикаль — курсор в нижней длине: {key()}')
    seq = []
    for _ in range(4): pg.keyboard.press('Enter'); seq.append(key())
    check(seq == ['gl:v3058', 'gl:v3059', 'gl:v3060', 'gl:v3057'], f'Enter — вверх по длинам и по кругу, без шапки: {seq}')
    check(not errors, f'без ошибок на странице: {errors[:2]}')
    pg.screenshot(path=f'{OUT}/focus.png')
print(f'{sum(ok)} из {len(ok)}')
