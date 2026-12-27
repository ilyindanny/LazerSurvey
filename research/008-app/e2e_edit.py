"""Шлифовка: колесо, «Орто» с плана, уровень по выбранному, разрез, части выбранного, меню во время поворота.
Сервер разработки на 5173, затем python3 e2e_edit.py [папка]."""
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
    pg.add_init_script("Object.defineProperty(navigator, 'platform', { get: () => 'Win32' })")   # колесо — как на Windows, на любой машине, где идёт проверка (на Mac колесо двигает сцену — так решено)
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def center(q): S(f"(() => {{ const a = window.__app, B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    name = lambda: S("(window.__app.look ? window.__app.look.name : '3D')")

    # --- колесо мыши (как в Edge на Windows): приближает к курсору ---
    s0 = S("window.__app.cam.s"); pg.mouse.move(500, 450); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100)
    check(S("window.__app.cam.s") > s0 * 1.1, f'колесо мыши приближает ({s0:.3f} → {S("window.__app.cam.s"):.3f})')
    pg.mouse.wheel(0, 100); pg.wait_for_timeout(100); check(abs(S("window.__app.cam.s") - s0) < 1e-6, 'обратно — отдаляет')

    # --- комната 2000 × 1500 на 2700 ---
    pg.click('button[data-tool="wall"]'); focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'click'); pg.keyboard.type('2700'); pg.keyboard.press('Enter')
    center([1000, -750, 0])
    for q in [[0, 0, 0], [2000, 0, 0], [2000, -1500, 0], [0, -1500, 0], [0, 0, 0]]: click(q)
    pg.click('button[data-act="finish"]')
    walls = S("window.__app.z.walls[0].faces")
    check(len(walls) == 4, 'комната из четырёх стен')

    # --- «Орто»: из 3D сразу на план — второе нажатие спереди, третье — снова план ---
    check(S("[...window.__app.sel].filter(k => k[0] === 'f').length") == 4 and S("[...window.__app.sel].filter(k => k[0] === 'l').length") == S("window.__app.sc.lines.size"), 'нарисованные стены выбраны — грани и линии (052)')
    S("window.__app.sel.clear(); window.__app.go3d(); Object.assign(window.__app.cam, { yaw: 0.2, pitch: 1.3 })")
    seq = []
    for _ in range(3): pg.click('button[data-act="ortho"]'); seq.append(name())
    check(seq == ['Сверху', 'Спереди', 'Сверху'], f'с плана, на который пришёл из 3D, — спереди и обратно: {seq}')

    # --- меню во время поворота показывает вид, в который поворачиваемся ---
    S("window.__app.turnMs = 600"); pg.click('button[data-act="ortho"]'); pg.wait_for_timeout(150)
    mid = S("({ anim: !!window.__app.anim, info: document.getElementById('info').innerText, b3d: document.querySelector('button[data-act=view3d]').classList.contains('on') })")
    check(mid['anim'] and 'повернуть' not in mid['info'] and 'Спереди' in mid['info'] and not mid['b3d'], f'посреди поворота меню не мигает 3D: {mid["info"]!r}')
    pg.wait_for_function('!window.__app.anim'); S("window.__app.turnMs = 0")

    # --- уровень по выбранному: верхняя линия стены → «Орто» на неё → ещё раз «Орто» — план на высоте линии ---
    top_line = S("""(() => { const a = window.__app, w = a.z.walls[0]; return [...a.sc.lines.values()].find(l => l.a === w.top[0] && l.b === w.top[1] || l.a === w.top[1] && l.b === w.top[0]).id; })()""")
    S(f"window.__app.go3d(); window.__app.sel = new Set(['l:{top_line}']); window.__app.render()")
    pg.click('button[data-act="ortho"]'); n1 = name(); pg.click('button[data-act="ortho"]'); n2 = name()
    depth = S("(() => { const a = window.__app; return -a.workDepth(a.B()); })()")
    check(n1 in ('Спереди', 'Сзади', 'Слева', 'Справа') and n2 == 'Сверху' and abs(depth - 2700) < 1e-6, f'«Орто» с верхней линии — на её стену, потом план на её высоте ({n1}, {n2}, {depth})')
    pg.click('button[data-tool="line"]'); center([500, -400, 2700]); click([300, -300, 2700]); click([800, -300, 2700]); pg.click('button[data-act="finish"]')
    zs = S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id)).filter(v => v[1] === -300).map(v => v[2])")
    check(zs == [2700, 2700], f'на плане линия легла на высоту верхней линии стены: {zs}')
    S("window.__app.sel.clear(); window.__app.render()")

    # --- разрез: вид изнутри на стену — стена напротив не закрывает её заливкой ---
    S("window.__app.go3d(); Object.assign(window.__app.cam, { yaw: 0, pitch: 0.1 }); window.__app.render()")
    far = S(f"""(() => {{ const a = window.__app; return a.z.walls[0].faces.find(f => a.sc.faces.get(f).loop.every(id => window.__v(id)[1] === -1500)); }})()""")
    S(f"window.__app.sel = new Set(['f:{far}']); window.__app.render()")
    pg.click('button[data-act="ortho"]'); S("window.__app.sel.clear(); window.__app.render()")
    x, y = at([1130, -1500, 1270])                                 # мимо линий сетки
    px = S(f"Array.from(document.querySelector('canvas').getContext('2d').getImageData({x} * devicePixelRatio, {y} * devicePixelRatio, 1, 1).data)")
    ref = S("""(() => { const a = window.__app, cv = document.createElement('canvas'); cv.width = cv.height = 4; const c = cv.getContext('2d');
      c.fillStyle = a.colors.canvasBg; c.fillRect(0, 0, 4, 4); c.fillStyle = a.colors.archPlane; c.fillRect(0, 0, 4, 4); return Array.from(c.getImageData(1, 1, 1, 1).data); })()""")
    check(all(abs(px[i] - ref[i]) <= 3 for i in range(3)), f'на стене одна заливка — стена напротив её не закрывает ({px[:3]} ≈ {ref[:3]})')
    click([1000, -1500, 1000]); check(S("[...window.__app.sel]") == [f'f:{far}'], 'касание берёт стену, на которую смотришь')
    pg.screenshot(path=f'{OUT}/e_cut.png')

    # --- части выбранного: спереди дальняя и ближняя стены совпали; выбрана дальняя — берутся её линия и узел ---
    S("window.__app.show('front')"); center([1000, 0, 1350])
    S(f"window.__app.sel = new Set(['f:{far}']); window.__app.render()")
    click([1000, 0, 0])
    got = S("[...window.__app.sel][0]")
    ends = S(f"(() => {{ const l = window.__app.sc.lines.get('{got[2:]}'); return l ? [window.__v(l.a)[1], window.__v(l.b)[1]] : null; }})()") if got.startswith('l:') else None
    check(ends == [-1500, -1500], f'на совпавших линиях взялась линия выбранной дальней стены: {got} {ends}')
    x0, y0 = at([0, 0, 0]); x1, y1 = at([-400, 0, 0])
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, y0, steps=3); pg.mouse.move(x1, y1, steps=3); pg.mouse.up()
    vs = S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    check([-400, -1500, 0] in vs and [0, 0, 0] in vs, 'потянул угол — поехал узел выбранной линии, ближний угол на месте')
    pg.screenshot(path=f'{OUT}/e_grips.png')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
