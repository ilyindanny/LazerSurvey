"""Поверхность грани и точки на ней (решение 074). Сервер на 5173, затем python3 e2e_surface.py [папка].
Файл автора: контур на гнутой стене — стена на экране проходит через его точки (выбор и прилипание — по тем же кускам).
Три стены, на фронтальной — труба (точки стены). Спереди потянул верхний угол стены вверх — труба стоит, где нарисована;
сбоку тот же угол вглубь — труба едет вглубь со стеной, стена на экране проходит через её точки; Ctrl+Z — назад. Сверху
увёл точку трубы поперёк стены — стена её отпустила."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_surface.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
AUTHOR = open(__file__.replace('008-app/e2e_surface.py', '021-axes/author-2026-12-25-wall-points.json')).read()
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.render(); }})()")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def drag(q0, q1):
        x0, y0 = at(q0); x1, y1 = at(q1); pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4); pg.mouse.move(x1, y1, steps=4); pg.mouse.up()
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => Math.hypot(...window.__v(id).map((v, k) => v - {json.dumps(q)}[k])) < 0.6) || null")
    v_of = lambda nid: S(f"window.__v('{nid}')")

    # --- файл автора: стена 100/100/100/200, точка контура замерена на 50 — стена гнутая, рисуется через точки контура
    S(f"""(async () => {{ const m = await import('/src/app/doc.ts'); const o = {json.dumps(json.loads(AUTHOR))};
        const a = window.__app; a.z = m.zoneFromText(o.object.zones[0].doc); a.sel.clear(); a.show('front'); a.finishAnim(); a.views.frameCam(a.cam); a.render(); }})()""")
    pg.wait_for_timeout(300)
    inner = S("window.__app.sc.faces.get('f378').inner")
    parts = S("window.__app.polys().find(p => p.id === 'f378').parts")
    pv = S("window.__app.sc.faces.get('f378').inner.map(id => window.__v(id))")
    hit = [any(any(max(abs(v[k] - q[k]) for k in range(3)) < 0.06 for v in t) for t in parts) for q in pv]   # __v округляет до 0,1
    if not all(hit): print(pv, parts[:2])
    check(len(parts) > 1 and len(inner) == 4 and all(hit), f'гнутая стена на экране — {len(parts)} кусков через все {len(inner)} точки контура')
    pg.screenshot(path=f'{OUT}/surface_author.png')

    # --- три стены и труба на фронтальной
    S("""(async () => { const m = await import('/src/app/doc.ts'); const a = window.__app; a.z = m.newZone(); a.sel.clear(); a.hist = new m.History(); a.show('top'); a.finishAnim(); a.render(); })()""")
    pg.wait_for_timeout(200); S(INSTALL)
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0], [1500, 0, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    fw = S("(() => { const a = window.__app; return [...a.sc.faces.values()].find(f => f.loop.every(id => Math.abs(window.__v(id)[1] + 2000) < 1)).id; })()")
    # точки трубы ставим по координатам вида (вид от нуля): узлы движка — через fromView
    pipe = S("""(async () => { const a = window.__app, V = await import('/src/engine/view.ts'); const f = a.frame();
        const ids = [[-200, 1500], [200, 1500], [200, 1700], [-200, 1700]].map(([x, z]) => a.sc.node(V.fromView(f, [x, -2000, z])));
        ids.forEach((id, i) => a.sc.line(id, ids[(i + 1) % 4])); a.tidy(); a.render(); return ids; })()""")
    check(all(i in S(f"window.__app.sc.faces.get('{fw}').inner") for i in pipe), 'труба на фронтальной стене — её точки')
    S("window.__app.save && window.__app.save()")

    # --- спереди: верхний левый угол стены — вверх на 300 (в плоскости стены): труба стоит, где нарисована, и остаётся
    # точкой стены (рукой двигается только то, что взял; вдоль стены ничего не едет)
    S("window.__app.sel.clear(); window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1350], 0.15)
    H = S(f"Math.max(...window.__app.sc.faces.get('{fw}').loop.map(id => window.__v(id)[2]))")
    c = node_at([-1500, -2000, H]); p0 = [v_of(i) for i in pipe]
    S(f"window.__app.sel = new Set(['n:{c}']); window.__app.render()")
    drag([-1500, -2000, H], [-1500, -2000, H + 300])
    check(abs(v_of(c)[2] - H - 300) < 0.5, f'угол поднят: {v_of(c)}')
    check(all(i in S(f"window.__app.sc.faces.get('{fw}').inner") for i in pipe) and [v_of(i) for i in pipe] == p0, 'труба на месте и по-прежнему точки стены')
    pg.keyboard.press('Meta+z'); check(abs(v_of(c)[2] - H) < 0.5, 'Ctrl+Z — угол на месте')

    # --- сбоку: тот же угол — вглубь на 300 (стена скручивается): труба держит место вдоль и по высоте и едет вглубь
    # вместе со стеной — долями угла (у прямоугольника почти билинейно); стена на экране проходит через её точки
    S("window.__app.sel.clear(); window.__app.show('left'); window.__app.finishAnim()"); center([-1500, -1000, 1350], 0.15)
    S(f"window.__app.sel = new Set(['n:{c}']); window.__app.render()")
    drag([-1500, -2000, H], [-1500, -2300, H])
    p1 = [v_of(i) for i in pipe]
    check(abs(v_of(c)[1] + 2300) < 0.5, f'угол ушёл вглубь: {v_of(c)}')
    check(all(i in S(f"window.__app.sc.faces.get('{fw}').inner") for i in pipe), 'труба — по-прежнему точки стены (не оторвалась)')
    want = [-2000 - 300 * ((1500 - p0[k][0]) / 3000) * (p0[k][2] / H) for k in range(4)]
    check(all(abs(p1[k][1] - want[k]) < 3 and abs(p1[k][0] - p0[k][0]) < 1e-6 and abs(p1[k][2] - p0[k][2]) < 1e-6 for k in range(4)),
          f'вдоль и по высоте — на месте, вглубь — со стеной: {[round(q[1], 1) for q in p1]} ≈ {[round(w, 1) for w in want]}')
    parts = S(f"window.__app.polys().find(p => p.id === '{fw}').parts")
    on = [any(any(max(abs(v[k] - q[k]) for k in range(3)) < 0.06 for v in t) for t in parts) for q in p1]
    check(len(parts) > 1 and all(on), f'стена скручена — на экране {len(parts)} кусков через точки трубы')
    S("window.__app.show('front'); window.__app.finishAnim()"); S("(() => { const a = window.__app; a.cam.yaw = 0.5; a.cam.pitch = 0.35; a.views.frameCam(a.cam); a.render(); })()")
    pg.screenshot(path=f'{OUT}/surface_twist.png')
    pg.keyboard.press('Meta+z')
    check(all(max(abs(a - b) for a, b in zip(v_of(i), q)) < 1e-6 for i, q in zip(pipe, p0)) and abs(v_of(c)[1] + 2000) < 0.5, 'Ctrl+Z — угол и труба на местах')

    # --- сверху: точку трубы увёл поперёк стены — стена её отпустила
    S("window.__app.sel.clear(); window.__app.show('top'); window.__app.finishAnim()"); center([0, -1000, 0], 0.15)
    q0 = v_of(pipe[0]); S(f"window.__app.sel = new Set(['n:{pipe[0]}']); window.__app.render()")
    drag([q0[0], q0[1], q0[2]], [q0[0], q0[1] + 400, q0[2]])
    check(pipe[0] not in S(f"window.__app.sc.faces.get('{fw}').inner") and abs(v_of(pipe[0])[1] - (q0[1] + 400)) < 1, f'увёл поперёк стены — отпустила: {v_of(pipe[0])}')

    check(not errors, f'ошибок на странице нет: {errors[:2]}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
