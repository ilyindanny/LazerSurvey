"""Числа точки и пересчёт (этап 4.2, решение 066). Сервер на 5173, затем python3 e2e_measure.py [папка].
Случай автора: три стены, на фронтальной — труба вентиляции (точек не мерил). Образмерка: у угла фронтальной стены
вводишь число вглубь — стена переезжает целиком, труба едет с ней, на прежнем месте от края и от пола. Точки трубы —
точки стены. Ввод без знака; введённое — ярко, от поля — серым; Ctrl+Z возвращает."""
import sys, json, math
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_measure.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => Math.hypot(...window.__v(id).map((v, k) => v - {json.dumps(q)}[k])) < 0.6) || null")
    v_of = lambda nid: S(f"window.__v('{nid}')")

    # три стены
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0], [1500, 0, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    # спереди, рабочая плоскость — фронтальная стена: выбрал её и «Орто»; труба — линией
    S("window.__app.sel.clear(); window.__app.render()")
    S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1350], 0.15)
    click([0, -2000, 700]); pg.click('button[data-act="ortho"]'); S("window.__app.finishAnim()"); center([0, -2000, 1350], 0.15)
    pg.click('button[data-tool="line"]')
    pipe = [[500, -2000, 1500], [700, -2000, 1500], [700, -2000, 1700], [500, -2000, 1700]]
    for q in pipe + [pipe[0]]: click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    ids = [node_at(q) for q in pipe]
    check(all(ids), f'труба нарисована на стене: {ids}')
    inner = S("(() => { const a = window.__app, w = a.z.walls[0]; return w.faces.map(f => a.sc.faces.get(f).inner).flat(); })()")
    check(all(i in inner for i in ids), 'точки трубы — точки фронтальной стены (держатся за неё)')
    pg.screenshot(path=f'{OUT}/measure_pipe.png')

    # образмерка: угол фронтальной стены, число вглубь на 50 больше
    pg.click('button[data-act="arch"]')
    corner = node_at([-1500, -2000, 0])
    S(f"window.__app.sel = new Set(['n:{corner}']); window.__app.render()")
    check(S("document.querySelectorAll('button.fld[data-key^=\"m\"]').length") == 3, 'у точки три числа: синий, зелёный, высота')
    lab = S("[...document.querySelectorAll('button.fld[data-key^=\"m\"]')].map(e => e.textContent)")
    check(all('поле' in t for t in lab), f'пока не мерил — все от поля (серые): {lab}')
    k = S(f"(() => {{ const a = window.__app, p = a.sc.p('{corner}'), v = window.__v('{corner}'); return [0, 1, 2].find(i => Math.abs(Math.abs(p[i]) - Math.abs(v[1])) < 0.5); }})()")
    # чертёж на экране стоит, едет лазер (069): что где — от лазера (r_of — от лазера по осям вида)
    r_of = lambda nid: S(f"(() => {{ const a = window.__app, f = a.frame(), p = a.sc.p('{nid}'), d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [d(p, f.x), d(p, f.y), d(p, f.z)].map(x => Math.round(x * 10) / 10); }})()")
    las = lambda: S("(() => { const a = window.__app, f = a.frame(), r = f.origin.map(v => -v), d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [d(r, f.x), d(r, f.y), d(r, f.z)]; })()")
    depth0 = abs(r_of(corner)[1]); pv0 = [r_of(i) for i in ids]; scr0 = v_of(corner); L0 = las()
    pg.click(f'button.fld[data-key="m{k}"]'); pg.keyboard.type(str(round(depth0 + 50))); pg.keyboard.press('Enter')
    check(abs(abs(r_of(corner)[1]) - (depth0 + 50)) < 0.5, f'угол — на введённом: вглубь от лазера {abs(r_of(corner)[1])}')
    other = node_at([1500, -2000, 0])
    check(abs(abs(r_of(other)[1]) - (depth0 + 50)) < 0.5 if other else False, 'одно число у угла — стена переехала целиком (второй угол тоже)')
    check(v_of(corner) == scr0 and abs(math.dist(las(), L0) - 50) < 0.5, f'на экране чертёж стоит, лазер уехал на 50 (069): {v_of(corner)}, {las()}')
    pv1 = [r_of(i) for i in ids]
    check(all(abs(abs(b[1]) - abs(a[1]) - 50) < 0.5 and abs(b[0] - a[0]) < 0.5 and abs(b[2] - a[2]) < 0.5 for a, b in zip(pv0, pv1)), f'труба уехала со стеной на 50, на прежнем месте от края и от пола: {pv1}')
    lab = S("[...document.querySelectorAll('button.fld[data-key^=\"m\"]')].map(e => e.textContent)")
    check('поле' not in lab[k] and S(f"!!document.querySelector('.prow:has(button.fld[data-key=\"m{k}\"]) .dot.meas')"), f'введённое — ярко, без «поле»: {lab}')
    pg.screenshot(path=f'{OUT}/measure_after.png')
    pg.keyboard.press('Control+z')
    check(abs(abs(r_of(corner)[1]) - depth0) < 0.5 and S("window.__app.sc.meas.length") == 0, 'Ctrl+Z — замер и пересчёт отменены')
    # четверти (067): правый угол намерили вбок на 600 ближе к зелёному лучу — комната едет вбок, левый край трубы
    # (был в 500 справа от луча) уходил бы за луч — остановлен на нём; труба — предмет на стене (073): цела, едет по
    # стене, пока не встанет у луча; в меню сказано, о какой луч
    rc = node_at([1500, -2000, 0]); l0x = node_at([-1500, -2000, 0])
    S(f"window.__app.sel = new Set(['n:{rc}']); window.__app.render()")
    kg = S(f"(() => {{ const a = window.__app, p = a.sc.p('{rc}'), v = window.__v('{rc}'); return [0, 1, 2].find(i => Math.abs(Math.abs(p[i]) - Math.abs(v[0])) < 0.5); }})()")
    pg.click(f'button.fld[data-key="m{kg}"]'); pg.keyboard.type('900'); pg.keyboard.press('Enter')
    # левый угол не мерили — его место догадка поля: труба держится за стену мягко (от ближнего края), луч — жёстко
    # (по осям лазера: вид после пересчёта с деформацией чуть поворачивается с чертежом — на экране стоит комната)
    g_of = lambda nid: S(f"window.__app.sc.p('{nid}')[{kg}]")
    check(abs(abs(g_of(rc)) - 900) < 0.5 and abs(abs(g_of(l0x)) - 2100) < 5, f'комната уехала вбок на 600 (от лазера): углы {g_of(rc)}, {g_of(l0x)}')
    pq = [g_of(i) for i in ids]
    check(abs(pq[0]) < 0.01 and abs(pq[3]) < 0.01 and abs(abs(pq[1]) - 200) < 0.5 and pq[1] * g_of(rc) > 0, f'левый край трубы — на зелёном луче, не за ним; труба цела, правый — в 200: {[round(q, 2) for q in pq]}')
    note = S("window.__app.notice || ''")
    check('Упёрлись в луч: зелёный' in note, f'в меню — о какой луч упёрлись: {note}')
    pg.screenshot(path=f'{OUT}/measure_stop.png')
    pg.keyboard.press('Control+z')
    check(abs(r_of(rc)[0] - 1500) < 0.5 and abs(r_of(ids[0])[0] - 500) < 0.5, 'Ctrl+Z — назад')

    # архитектура, план: повернул фронтальную стену за правый угол (на плане под курсором — верх угла) — труба на ней
    # едет со стеной, на прежнем месте от ближнего угла и на прежней высоте (065, 066)
    pg.click('button[data-act="arch"]'); S("window.__app.sel.clear(); window.__app.show('top'); window.__app.finishAnim()"); center([0, -1000, 0], 0.15)
    r0 = node_at([1500, -2000, 0]); l0 = node_at([-1500, -2000, 0])
    def drag(q0, q1):
        x0, y0 = at(q0); x1, y1 = at(q1); pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4); pg.mouse.move(x1, y1, steps=4); pg.mouse.up()
    click([1500, -2000, 2700]); drag([1500, -2000, 2700], [1500, -2300, 2700])
    R, Lc = v_of(r0), v_of(l0); ux, uy = R[0] - Lc[0], R[1] - Lc[1]; Lw = math.hypot(ux, uy); ux, uy = ux / Lw, uy / Lw
    check(abs(R[1] + 2300) < 1, f'угол стены повёрнут: {R}')
    pv2 = [v_of(i) for i in ids]
    off = [abs((q[0] - Lc[0]) * uy - (q[1] - Lc[1]) * ux) for q in pv2]
    check(max(off) < 0.5, f'труба осталась на стене: от плоскости {[round(o, 2) for o in off]}')
    far = [math.hypot(R[0] - q[0], R[1] - q[1]) for q in pv2]
    check(abs(far[1] - 800) < 0.5 and abs(pv2[1][2] - 1500) < 0.5, f'место трубы — от ближнего угла (800) и по высоте (1500): {round(far[1], 2)}, {pv2[1][2]}')
    inner = S("(() => { const a = window.__app, w = a.z.walls[0]; return w.faces.map(f => a.sc.faces.get(f).inner).flat(); })()")
    check(all(i in inner for i in ids), 'точки трубы по-прежнему точки стены')
    pg.screenshot(path=f'{OUT}/measure_turn.png')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
