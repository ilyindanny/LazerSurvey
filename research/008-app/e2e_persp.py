"""Перспектива в 3D (решение 057, research/015-perspective). Сервер на 5173, затем python3 e2e_persp.py [папка].
Случай автора: смотришь на фронтальную стену комнаты — левая и правая видны отвёрнутыми; сила — угол обзора в поле
«Перспектива»; приблизил — перспектива не пропадает. Прямые виды — без перспективы. Касания и прилипание — под пальцем."""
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
INSTALL = open(__file__.replace('e2e_persp.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
FACES = """(loops) => { const a = window.__app, sc = a.sc, f = a.frame(); const ids = [];
  const V = (p) => sc.node([0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k]));
  a.change(() => { for (const L of loops) { const n = L.map(V); n.forEach((x, i) => sc.line(x, n[(i + 1) % n.length])); ids.push(sc.face(n)); } }); return ids; }"""
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1366, 'height': 900})
    ctx.add_init_script("Object.defineProperty(navigator, 'platform', { get: () => 'Win32' })")   # колесо — как на Windows, на любой машине (на Mac колесо двигает сцену — так решено)
    pg = ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js, arg=None: pg.evaluate(js, arg)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    fov = lambda: round(S("(window.__app.cam.fov || 0) * 180 / Math.PI"))
    # комната 4000 × 3000 × 2500: фронт (y = 0), задняя, левая, правая; пол
    W, Dp, H = 4000, 3000, 2500
    faces = S(FACES, [[[0, 0, 0], [W, 0, 0], [W, 0, H], [0, 0, H]], [[0, -Dp, 0], [W, -Dp, 0], [W, -Dp, H], [0, -Dp, H]],
                      [[0, 0, 0], [0, -Dp, 0], [0, -Dp, H], [0, 0, H]], [[W, 0, 0], [W, -Dp, 0], [W, -Dp, H], [W, 0, H]]])
    left, right = faces[2], faces[3]
    check(fov() == 0, 'план — без перспективы')
    S("window.__app.go3d()"); check(fov() == 60, f'3D — перспектива 60° (по умолчанию): {fov()}')
    check(pg.locator('button.fld[data-key="fov"]').count() == 1, 'в меню поле «Перспектива»')
    # смотришь прямо на заднюю стену изнутри-спереди: левая и правая видны отвёрнутыми
    def look_front():
        S("(() => { const a = window.__app; Object.assign(a.cam, { yaw: 0, pitch: 0 }); const B = a.B(), q = [2000, -1500, 1250]; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.s = 0.12; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); })()")
    area = lambda fid: S(f"""(() => {{ const a = window.__app, f = a.sc.faces.get('{fid}'); const P = f.loop.map(id => window.__scr(window.__v(id)));
        let s = 0; P.forEach((p, i) => {{ const q = P[(i + 1) % P.length]; s += p[0] * q[1] - q[0] * p[1]; }}); return Math.abs(s) / 2; }})()""")
    look_front(); a60l, a60r = area(left), area(right)
    check(a60l > 2000 and a60r > 2000, f'смотришь на стену — левая и правая видны отвёрнутыми (площадь на экране {a60l:.0f}, {a60r:.0f})')
    pg.screenshot(path=f'{OUT}/persp_room.png')
    # сила — поле: 90° — стены отвёрнуты сильнее; 0 — параллельный вид, боковые видно ребром
    focus(pg, 'fov', 'button.fld[data-key="fov"]', False, 'click'); pg.keyboard.type('90'); pg.keyboard.press('Enter'); look_front()
    check(fov() == 90 and area(left) > a60l * 1.3, f'90° — боковые стены отвёрнуты сильнее ({area(left):.0f} против {a60l:.0f})')
    focus(pg, 'fov', 'button.fld[data-key="fov"]', False, 'click'); pg.keyboard.type('0'); pg.keyboard.press('Enter'); look_front()
    check(fov() == 0 and area(left) < 1, f'0 — без перспективы: боковые видно ребром ({area(left):.1f})')
    focus(pg, 'fov', 'button.fld[data-key="fov"]', False, 'click'); pg.keyboard.type('60'); pg.keyboard.press('Enter'); look_front()
    # приблизил — перспектива не пропадает: глаз ближе во столько же раз, угол тот же
    D0 = S("(() => { const a = window.__app, c = a.cam; return (c.pw ?? c.px) / (c.s * Math.tan(c.fov / 2)); })()")
    for _ in range(3): pg.mouse.move(683, 450); pg.mouse.wheel(0, -200); pg.wait_for_timeout(30)
    D1 = S("(() => { const a = window.__app, c = a.cam; return (c.pw ?? c.px) / (c.s * Math.tan(c.fov / 2)); })()")
    check(fov() == 60 and D1 < D0 * 0.6, f'приблизил колесом — угол тот же ({fov()}°), глаз ближе: {D0:.0f} → {D1:.0f} мм')
    # подошёл внутрь комнаты: то, что за спиной, не рисуется и не ломает
    for _ in range(6): pg.mouse.wheel(0, -300); pg.wait_for_timeout(30)
    check(not errors, f'внутри комнаты — без ошибок {errors}')
    pg.screenshot(path=f'{OUT}/persp_inside.png')

    # касание и прилипание — под пальцем: линия на полу, потом вверх по оси
    look_front(); S("window.__app.render()")
    S("(() => { const a = window.__app; Object.assign(a.cam, { yaw: -0.5, pitch: 0.4 }); const B = a.B(), q = [2000, -1500, 0]; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.s = 0.15; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); })()")
    pg.click('button[data-tool="line"]'); n0 = S("window.__app.sc.lines.size")
    x, y = at([1500, 1000, 0]); pg.mouse.click(x, y)                  # пол перед фронтальной стеной — его видно
    st = S("window.__app.chain && window.__app.chain.q"); back = at(st) if st else None
    check(st and abs(st[2]) < 1e-6 and math.hypot(back[0] - x, back[1] - y) < 12, f'касание пола — точка под пальцем: {st and [round(v) for v in st]}')
    up = [round(st[0]), round(st[1]), 1240]; x2, y2 = at(up); pg.mouse.move(x2, y2)
    sn = S("window.__app.snap && { k: window.__app.snap.kind, a: window.__app.snap.axis, q: window.__app.snap.q.map(Math.round) }")
    check(sn and sn['k'] == 'axis' and sn['a'] == 2 and sn['q'][2] in (1200, 1250), f'вверх — по оси высоты, по шагу: {sn}')
    pg.mouse.click(x2, y2); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    check(S("window.__app.sc.lines.size") == n0 + 1, 'отрезок вверх нарисован')
    pg.screenshot(path=f'{OUT}/persp_line.png')

    # поворот вокруг выбранного: оно стоит на экране на месте
    node = S("[...window.__app.sc.nodes.keys()].find(id => { const v = window.__v(id); return v[0] === 4000 && v[1] === -3000 && v[2] === 2500; })")
    S(f"window.__app.sel = new Set(['n:{node}']); window.__app.render()")
    p0 = at([4000, -3000, 2500]); pg.mouse.move(300, 700); pg.mouse.down(); pg.mouse.move(380, 680, steps=6); pg.mouse.move(460, 650, steps=6); pg.mouse.up()
    p1 = at([4000, -3000, 2500])
    check(math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 1, f'повернул — выбранная точка на экране на месте: {p0} → {p1}')
    # прямой вид — без перспективы; обратно в 3D — снова перспектива
    pg.click('button[data-act="ortho"]'); S("window.__app.finishAnim()")
    check(fov() == 0 and S("!!window.__app.look"), f'«Орто» — прямой вид без перспективы ({S("window.__app.look && window.__app.look.name")})')
    pg.click('button[data-act="view3d"]'); S("window.__app.finishAnim()"); check(fov() == 60, '«3D» — перспектива снова')
    pg.reload(); pg.wait_for_function('window.__app'); S("window.__app.go3d(); window.__app.finishAnim()")
    check(fov() == 60, 'перспектива запомнилась в браузере')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
