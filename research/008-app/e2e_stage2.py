"""Этап 2: стена змейкой, высота стены, грань — выбор, вид по грани, затянуть, удалить. Сервер разработки на 5173."""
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
    const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [d(r, f.x), d(r, f.y), d(r, f.z)]; }; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    pg.evaluate("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    def click(q): x, y = pg.evaluate(f"window.__scr({json.dumps(q)})"); pg.mouse.click(x, y)
    # стена змейкой: П-ниша с замыканием — комната 2000 × 1500 (вид сверху: вглубь = −y)
    pg.click('button[data-tool="wall"]')
    check('Высота стены' in pg.inner_text('#menu'), 'у инструмента «Стена» — высота')
    for q in [[0, 0, 0], [2000, 0, 0], [2000, 1500, 0], [0, 1500, 0], [0, 0, 0]]: click(q)
    check(S("window.__app.chain") is None, 'касание первого угла замыкает змейку')
    check(S("window.__app.sc.faces.size") == 4 and S("window.__app.z.walls.length") == 1, 'четыре грани стены, одна змейка')
    tops = S("[...window.__app.sc.nodes.keys()].filter(id => window.__v(id)[2] === 2900).length")
    check(tops == 4, f'верх на 2900: {tops} узла')
    check(S("[...window.__app.sel].filter(k => k[0] === 'f').length") == 4 and S("[...window.__app.sel].filter(k => k[0] === 'l').length") == S("window.__app.sc.lines.size"), 'нарисованная змейка выбрана — грани и линии (052)')
    pg.screenshot(path=f'{OUT}/s2_top.png')
    pg.click('button[data-act="finish"]'); S("window.__app.sel.clear(); window.__app.render()")
    # 3D: выбрать грань фронтальной стены
    pg.click('button[data-act="view3d"]'); pg.click('button[data-act="view3d"]')
    click([1000, 0, 1450])
    check(S("[...window.__app.sel][0]?.startsWith('f:')"), 'касание стены в 3D выбирает грань')
    check('Стена' in pg.inner_text('#props') and pg.inner_text('button.fld[data-key^="wall:"] .pv') == '2900', 'в меню — стена и её высота')
    pg.screenshot(path=f'{OUT}/s2_3d.png')
    focus(pg, 'wall:', 'button.fld[data-key^="wall:"]', True, 'click'); pg.keyboard.type('3000'); pg.keyboard.press('Enter')
    tops = S("[...window.__app.sc.nodes.keys()].filter(id => window.__v(id)[2] === 3000).length")
    check(tops == 4, 'вся змейка поднялась до 3000')
    pg.keyboard.press('Meta+z'); check(S("[...window.__app.sc.nodes.keys()].filter(id => window.__v(id)[2] === 2900).length") == 4, 'отмена возвращает высоту')
    # вид по грани
    t0 = S("({ yaw: window.__app.cam.yaw, pitch: window.__app.cam.pitch })")
    pg.click('button[data-act="ortho"]'); nm = S("(window.__app.look ? window.__app.look.name : '3D')")
    check(nm in ('Спереди', 'Сзади', 'Слева', 'Справа'), f'«Орто» с выбранной стеной — прямо на неё: {nm}')
    check(nm in pg.inner_text('#info'), 'в меню написано, откуда смотришь')
    pg.screenshot(path=f'{OUT}/s2_face.png')
    # смотрим на выбранную стену с той стороны, откуда смотрел (наименьший поворот)
    side = S("""(() => { const a = window.__app, B = a.B(), t = """ + json.dumps(t0) + """, c = Math.cos(t.pitch), s = Math.sin(t.pitch);
      const F = [c * Math.sin(t.yaw), -c * Math.cos(t.yaw), -s], H = [Math.sin(t.yaw), -Math.cos(t.yaw), 0];
      const d = B.f[0] * F[0] + B.f[1] * F[1] + B.f[2] * F[2]; return Math.abs(d) > 1e-6 ? d : B.f[0] * H[0] + B.f[1] * H[1]; })()""")
    check(side > 0, f'на выбранную стену смотрим с той стороны, откуда смотрел ({side:.2f})')
    # стена через сам ноль: ноль и лазер на сторону не влияют — тоже с той стороны, откуда выбирали
    fid = S("""[...window.__app.sc.faces.values()].find(f => f.loop.every(id => Math.abs(window.__v(id)[1]) < 1)).id""")
    S(f"window.__app.sel = new Set(['f:{fid}']); window.__app.render()"); t0 = S("({ yaw: window.__app.cam.yaw, pitch: window.__app.cam.pitch })"); pg.click('button[data-act="ortho"]')
    side = S("""(() => { const a = window.__app, B = a.B(), t = """ + json.dumps(t0) + """, c = Math.cos(t.pitch), s = Math.sin(t.pitch);
      const F = [c * Math.sin(t.yaw), -c * Math.cos(t.yaw), -s], H = [Math.sin(t.yaw), -Math.cos(t.yaw), 0];
      const d = B.f[0] * F[0] + B.f[1] * F[1] + B.f[2] * F[2]; return Math.abs(d) > 1e-6 ? d : B.f[0] * H[0] + B.f[1] * H[1]; })()""")
    check(side > 0, f'стена через ноль — тоже с той стороны, откуда смотрел ({side:.2f})')
    pg.screenshot(path=f'{OUT}/s2_face0.png')
    # затянуть пол: линиями по углам на полу
    S("window.__app.show('top')"); pg.keyboard.press('Escape'); pg.click('button[data-tool="line"]')
    # пол нарисовать сверху нельзя по рёбрам стен — они уже есть; выделяем нижние рёбра стен рамкой… выбираем по одному с Shift
    pg.click('button[data-tool="line"]')
    pg.click('button[data-act="view3d"]'); S("Object.assign(window.__app.cam, window.__app.std); window.__app.go3d()")   # обычный 3D, вписан
    pg.keyboard.down('Shift')
    for q in [[1000, 0, 0], [2000, 750, 0], [1000, 1500, 0], [0, 750, 0]]:
        x, y = pg.evaluate(f"window.__scr({json.dumps(q)})"); pg.mouse.click(x, y)
    pg.keyboard.up('Shift')
    sel = S("[...window.__app.sel]"); check(len(sel) == 4 and all(k.startswith('l:') for k in sel), f'выбраны четыре нижние линии: {sel}')
    check('Затянуть в грань' in pg.inner_text('#menu'), 'предлагает затянуть в грань')
    pg.click('button[data-act="fill"]')
    check(S("window.__app.sc.faces.size") == 5, 'пол затянут гранью')
    pg.screenshot(path=f'{OUT}/s2_floor.png')
    # удалить грань пола: линии остаются
    n_lines = S("window.__app.sc.lines.size"); pg.keyboard.press('Delete')
    check(S("window.__app.sc.faces.size") == 4 and S("window.__app.sc.lines.size") == n_lines, 'удалили грань — линии остались')
    # дёрнули узел верха — змейка уже не стена
    S("window.__app.show('front')"); pg.keyboard.press('Escape')
    x0, y0 = pg.evaluate("window.__scr([2000, 0, 2900])"); x1, y1 = pg.evaluate("window.__scr([2000, 0, 2700])")
    pg.mouse.click(x0, y0); pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x1, (y0 + y1) / 2, steps=3); pg.mouse.move(x1, y1, steps=3); pg.mouse.up()
    check(S("window.__app.z.walls.length") == 0, 'дёрнули узел стены — запись стены пропала, остались линии и грани')
    check(S("window.__app.sc.faces.size") == 4, 'грани на месте')
    # замкнутая цепочка линий сразу выделена и затягивается
    S("window.__app.show('front')"); pg.click('button[data-tool="line"]')
    for q in [[300, 0, 500], [800, 0, 500], [800, 0, 1200], [300, 0, 1200], [300, 0, 500]]: click(q)
    check('Затянуть в грань' in pg.inner_text('#menu'), 'замкнули линию — сразу можно затянуть')
    pg.click('button[data-act="fill"]'); check(S("window.__app.sc.faces.size") == 5, 'затянуто')
    # змейку из одного отрезка назад не замкнуть
    pg.keyboard.press('Escape'); S("window.__app.show('top')"); pg.click('button[data-tool="wall"]')
    pg.mouse.move(500, 500); pg.keyboard.down('Control'); pg.mouse.wheel(0, 100); pg.keyboard.up('Control')
    nf = S("window.__app.sc.faces.size")
    for q in [[3000, 0, 0], [4000, 0, 0], [3000, 0, 0]]: click(q)
    check('хотя бы три' in pg.inner_text('#menu') and S("window.__app.sc.faces.size") == nf + 1, 'назад по тому же отрезку — не замыкает, подсказка')
    pg.keyboard.press('Escape'); pg.keyboard.press('Meta+z')
    # перезагрузка
    pg.wait_for_timeout(400); pg.reload(); pg.wait_for_function('window.__app')
    check(S("window.__app.sc.faces.size") == 5, 'после перезагрузки грани на месте')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
