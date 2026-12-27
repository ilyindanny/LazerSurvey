"""Числа точки и пересчёт (этап 4.2, решение 066). Сервер на 5173, затем python3 e2e_measure.py [папка].
Случай автора: три стены, на фронтальной — труба вентиляции (точек не мерил). Образмерка: у угла фронтальной стены
вводишь число вглубь — стена переезжает целиком, труба едет с ней, на прежнем месте от края и от пола. Точки трубы —
точки стены. Ввод без знака; введённое — ярко, от поля — серым; Ctrl+Z возвращает. Один мир (074): на экране едет
то, что двигалось в числах, лазер стоит; число вбок по правому углу растягивает отрезок от луча до угла, за лучом стоит."""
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
    depth0 = abs(r_of(corner)[1]); pv0 = [r_of(i) for i in ids]; scr0 = v_of(corner); L0 = las(); other = node_at([1500, -2000, 0])
    focus(pg, f'm{k}', f'button.fld[data-key="m{k}"]', False, 'click'); pg.keyboard.type(str(round(depth0 + 50))); pg.keyboard.press('Enter')
    check(abs(abs(r_of(corner)[1]) - (depth0 + 50)) < 0.5, f'угол — на введённом: вглубь от лазера {abs(r_of(corner)[1])}')
    check(abs(abs(r_of(other)[1]) - (depth0 + 50)) < 0.5 if other else False, 'одно число у угла — стена переехала целиком (второй угол тоже)')
    # один мир (074): экран — система лазера; стена уехала на экране на 50 вглубь, лазер стоит
    check(abs(v_of(corner)[1] - (scr0[1] - 50)) < 0.5 and abs(v_of(corner)[0] - scr0[0]) < 0.5 and math.dist(las(), L0) < 0.5, f'на экране стена уехала на 50, лазер стоит (074): {v_of(corner)}, {las()}')
    pv1 = [r_of(i) for i in ids]
    check(all(abs(abs(b[1]) - abs(a[1]) - 50) < 0.5 and abs(b[0] - a[0]) < 0.5 and abs(b[2] - a[2]) < 0.5 for a, b in zip(pv0, pv1)), f'труба уехала со стеной на 50, на прежнем месте от края и от пола: {pv1}')
    lab = S("[...document.querySelectorAll('button.fld[data-key^=\"m\"]')].map(e => e.textContent)")
    check('поле' not in lab[k] and S(f"!!document.querySelector('.trow:has(button.fld[data-key=\"m{k}\"]) .dot.meas')"), f'введённое — ярко, без «поле»: {lab}')
    pg.screenshot(path=f'{OUT}/measure_after.png')
    pg.keyboard.press('Control+z')
    check(abs(abs(r_of(corner)[1]) - depth0) < 0.5 and S("window.__app.sc.meas.length") == 0, 'Ctrl+Z — замер и пересчёт отменены')
    # растяжка по осям (074): правый угол намерили вбок на 600 ближе к зелёному лучу — правая стена едет, левая (за
    # лучом) стоит; труба на фронте между лучом и углом сжимается с этим отрезком пропорционально — до луча не доходит
    rc = node_at([1500, -2000, 0]); l0x = node_at([-1500, -2000, 0])
    S(f"window.__app.sel = new Set(['n:{rc}']); window.__app.render()")
    kg = S(f"(() => {{ const a = window.__app, p = a.sc.p('{rc}'), v = window.__v('{rc}'); return [0, 1, 2].find(i => Math.abs(Math.abs(p[i]) - Math.abs(v[0])) < 0.5); }})()")
    focus(pg, f'm{kg}', f'button.fld[data-key="m{kg}"]', False, 'click'); pg.keyboard.type('900'); pg.keyboard.press('Enter')
    g_of = lambda nid: S(f"window.__app.sc.p('{nid}')[{kg}]")
    check(abs(abs(g_of(rc)) - 900) < 0.5 and abs(abs(g_of(l0x)) - 1500) < 0.01, f'правая стена — на 900, левая за лучом стоит: углы {g_of(rc)}, {g_of(l0x)}')
    pq = [abs(g_of(i)) for i in ids]
    check(abs(pq[0] - 300) < 0.01 and abs(pq[3] - 300) < 0.01 and abs(pq[1] - 420) < 0.01, f'труба сжалась с отрезком от луча (500 → 300, 700 → 420): {[round(q, 2) for q in pq]}')
    note = S("window.__app.notice || ''")
    check('пёрлись' not in note, f'за луч никто не шёл: {note}')
    pg.screenshot(path=f'{OUT}/measure_stop.png')
    pg.keyboard.press('Control+z')
    check(abs(r_of(rc)[0] - 1500) < 0.5 and abs(r_of(ids[0])[0] - 500) < 0.5, 'Ctrl+Z — назад')

    # архитектура, план: повернул фронтальную стену за правый угол (на плане под курсором — верх угла) — труба на ней
    # держит место вдоль стены и по высоте и едет вглубь вместе со стеной, остаётся её точками (066, 074)
    pg.click('button[data-act="arch"]'); S("window.__app.sel.clear(); window.__app.show('top'); window.__app.finishAnim()"); center([0, -1000, 0], 0.15)
    r0 = node_at([1500, -2000, 0]); l0 = node_at([-1500, -2000, 0])
    def drag(q0, q1):
        x0, y0 = at(q0); x1, y1 = at(q1); pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4); pg.mouse.move(x1, y1, steps=4); pg.mouse.up()
    pv1 = [v_of(i) for i in ids]
    click([1500, -2000, 2700]); drag([1500, -2000, 2700], [1500, -2300, 2700])
    R, Lc = v_of(r0), v_of(l0); ux, uy = R[0] - Lc[0], R[1] - Lc[1]; Lw = math.hypot(ux, uy); ux, uy = ux / Lw, uy / Lw
    check(abs(R[1] + 2300) < 1, f'угол стены повёрнут: {R}')
    pv2 = [v_of(i) for i in ids]
    off = [abs((q[0] - Lc[0]) * uy - (q[1] - Lc[1]) * ux) for q in pv2]
    check(max(off) < 0.5, f'труба осталась на стене: от плоскости {[round(o, 2) for o in off]}')
    check(all(abs(q[0] - o[0]) < 1e-6 and abs(q[2] - o[2]) < 1e-6 for q, o in zip(pv2, pv1)), f'труба вдоль и по высоте — где нарисована (074): {[q[0] for q in pv2]}, {pv2[1][2]}')
    inner = S("(() => { const a = window.__app, w = a.z.walls[0]; return w.faces.map(f => a.sc.faces.get(f).inner).flat(); })()")
    check(all(i in inner for i in ids), 'точки трубы по-прежнему точки стены')
    pg.screenshot(path=f'{OUT}/measure_turn.png')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
