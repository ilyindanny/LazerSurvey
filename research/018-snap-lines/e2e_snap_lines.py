"""Прилипание к линиям (решения 059, 060, 062, 063), граница внутри плоскости (061), точка на стене (064); research/018-snap-lines. Сервер разработки на
5173, затем python3 e2e_snap_lines.py [папка]. Случай автора: угол и от него косая стена; линию надо провести на стену,
от стены — под прямым углом и вдоль неё. Точка встаёт на линию у курсора: на простую линию — соединяется (линия
делится), на стену — ложится, стену не меняя (без вертикалей); от точки — перпендикуляр и параллель к любой линии
чертежа, не касаясь её; пересечение направляющей со стеной — точно; дальше порога к стене не тянет. В 3D — на низ стены.
Угол, поставленный двойным касанием, удалил — плоскость одна, стена снова ровная. Пальцем — так же. Много линий — не
тормозит."""
import sys, json, math
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = """() => { window.__app.turnMs = 0; window.__scr = (q) => window.__app.screenOf(q);
  window.__v = (id) => { const a = window.__app, f = a.frame(), p = a.sc.p(id), r = [0,1,2].map(k => p[k] - f.origin[k]);
    const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [d(r, f.x), d(r, f.y), d(r, f.z)].map(x => Math.round(x * 10) / 10); }; }"""
C, W, E = [0, 0, 0], [2000, -1500, 0], [-2000, 0, 0]                    # угол, косая стена 2500 мм (3 : 4 : 5), прямая стена
U, N = (0.8, -0.6), (0.6, 0.8)                                            # вдоль косой стены и нормаль к ней (в комнату)
def on_wall(q, d=0): return [q[0] + N[0] * d, q[1] + N[1] * d, q[2]]
def dist_line(q, a=C, b=W):
    ux, uy = b[0] - a[0], b[1] - a[1]; return abs((q[0] - a[0]) * uy - (q[1] - a[1]) * ux) / math.hypot(ux, uy)

with sync_playwright() as p:
    b = p.chromium.launch()
    for touch in (False, True):
        ctx = b.new_context(viewport={'width': 1180, 'height': 820}, has_touch=touch)
        if touch: ctx.add_init_script("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })")
        pg = ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        S = lambda js: pg.evaluate(js)
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
        S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
        at = lambda q: S(f"window.__scr({json.dumps(q)})")
        tag = 'пальцем: ' if touch else ''
        def press(q, dx=0, dy=0):
            x, y = at(q)
            if touch: pg.touchscreen.tap(x + dx, y + dy)
            else: pg.mouse.click(x + dx, y + dy)
        def hover(q, dx=0, dy=0): x, y = at(q); pg.mouse.move(x + dx, y + dy)
        def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
        nodes = lambda: S("[...window.__app.sc.nodes.keys()].map(id => [id, window.__v(id)])")
        node_at = lambda q, tol=0.6: next((i for i, v in nodes() if math.dist(v, q) <= tol), None)
        deg = lambda nid: S(f"[...window.__app.sc.lines.values()].filter(l => l.a === '{nid}' || l.b === '{nid}').length")
        snap = lambda: S("window.__app.snap && { kind: window.__app.snap.kind, q: window.__app.snap.q.map(v => Math.round(v * 10) / 10), lines: window.__app.snap.lines || [] }")
        corners = lambda: S("window.__app.z.walls.map(w => w.bottom.length)")
        k = S("window.__app.screenK ? window.__app.screenK() : 1")
        px = lambda mm: mm * S("window.__app.cam.s")                         # мм на экране в пикселях

        # --- стена: прямая и от угла косая ---
        pg.click('button[data-tool="wall"]'); center([0, -500, 0], 0.2)
        for q in (E, C, W): press(q)
        pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
        check(corners() == [3], f'{tag}стена из двух отрезков: прямой и косой')
        pg.click('button[data-tool="line"]')

        # (а) линия на косую стену: курсор в 5 пикселях от неё
        press([-1000, 600, 0]); d = 5 / S("window.__app.cam.s")
        if not touch:
            hover(on_wall([1000, -750, 0], d)); sn = snap()
            check(sn and sn['kind'] == 'line' and dist_line(sn['q']) < 0.01 and len(sn['lines']) == 1, f'курсор в 5 пикселях от косой стены — точка на ней: {sn}')
            pg.screenshot(path=f'{OUT}/sl_onwall.png')
        press(on_wall([1000, -750, 0], d))
        n1 = node_at([1000, -750, 0])
        check(n1 is not None and deg(n1) == 3, f'{tag}точка встала на кромку стены и соединилась: две половины низа и линия ({n1 and deg(n1)})')
        check(corners() == [3] and S("window.__app.sc.faces.size") == 2, f'{tag}стена ровная, без новых углов и вертикалей: {corners()}')
        check(S(f"window.__app.sc.rels.some(r => r.kind === 'on' && r.a === '{n1}')"), f'{tag}точка держится за стену (связь «на линии»)')
        pg.keyboard.press('Escape')

        # (б) от точки на стене — под прямым углом
        P = [400, -300, 0]; press(on_wall(P, 4 / S("window.__app.cam.s")))
        check(S("!!window.__app.chain && Math.abs(window.__app.chain.q[0] * 0.6 + window.__app.chain.q[1] * 0.8) < 0.01"), f'{tag}начало линии — на стене')
        Q = [P[0] + N[0] * 1000, P[1] + N[1] * 1000, 0]
        if not touch:
            hover([Q[0] + U[0] * 15, Q[1] + U[1] * 15, 0]); sn = snap()
            check(sn and sn['kind'] == 'track' and abs((sn['q'][0] - P[0]) * U[0] + (sn['q'][1] - P[1]) * U[1]) < 0.01, f'от точки на стене — перпендикуляр к ней (курсор в 3 пикселях): {sn}')
            pm = S("({ marks: (window.__app.snap.marks || []).length, par: (window.__app.snap.hl || []).some(h => h.kind === 'par') })")
            check(pm['marks'] == 1 and not pm['par'], f'перпендикуляр: знак прямого угла у стены, стена не горит как параллель: {pm}')
            pg.screenshot(path=f'{OUT}/sl_perp.png')
        press([Q[0] + U[0] * 15, Q[1] + U[1] * 15, 0])
        nP, nQ = node_at(P), node_at(Q)
        check(nP and nQ and deg(nP) == 3, f'{tag}линия под прямым углом к стене, 1000 мм, от точки на стене — точка на кромке')
        pg.keyboard.press('Escape')
        # на простую линию — соединяется: линия делится в точке
        Ql = [Q[0] + U[0] * 1200, Q[1] + U[1] * 1200, 0]; M = [(Q[0] + Ql[0]) / 2, (Q[1] + Ql[1]) / 2, 0]
        S("(() => { const a = window.__app, f = a.frame(), V = (p) => a.sc.node([0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k])); a.change(() => { a.sc.line(V(" + json.dumps(Q) + "), V(" + json.dumps(Ql) + ")); }); })()")
        press([M[0] - 800, M[1] + 1000, 0]); 
        press([M[0] + N[0] * 20, M[1] + N[1] * 20, 0])
        nm = node_at(M)
        check(nm and deg(nm) == 3, f'{tag}на простую линию — точка соединилась, линия поделилась ({nm and deg(nm)})')
        pg.keyboard.press('Escape')

        if not touch:
            # (в) вдоль стены от свободной точки: не навёл — не ведёт; навёл на стену — параллель
            pg.keyboard.press('Escape'); pg.click('button[data-tool="line"]')     # инструмент заново — наведённое забыто
            R = [-500, -1500, 0]; press(R)
            T0 = [R[0] + U[0] * 1500, R[1] + U[1] * 1500, 0]; hover([T0[0] + N[0] * 12, T0[1] + N[1] * 12, 0]); sn = snap()
            check(sn and sn['kind'] != 'track', f'стену не навёл — её направление не ведёт (сетка): {sn}')
            hover([1500, -1125, 0]); check(len(S("window.__app.refLines")) >= 1, 'навёл на стену — она опорная (видна тонким пунктиром)')
            T = [R[0] + U[0] * 1500, R[1] + U[1] * 1500, 0]
            hover([T[0] + N[0] * 12, T[1] + N[1] * 12, 0]); sn = snap()
            check(sn and sn['kind'] == 'track' and abs(dist_line(sn['q']) - dist_line(R)) < 0.01, f'от точки — параллельно стене (точно на том же расстоянии от неё): {sn}')
            check(S("(window.__app.snap.hl || []).some(h => h.kind === 'par')"), 'стена, параллельно которой идёшь, горит')
            pg.screenshot(path=f'{OUT}/sl_parallel.png')
            pg.keyboard.press('Escape')
            # (г) след опорной точки по оси пересёк стену — точно на пересечении
            press([1600, 600, 0])                                              # от этой точки — по оси вниз, к стене
            hover([1600, -1200 + 3, 0]); sn = snap()
            check(sn and sn['q'] == [1600, -1200, 0] and len(sn['lines']) == 1, f'вниз по оси от точки — ровно там, где ось пересекла стену: {sn}')
            pg.keyboard.press('Escape')
            # (д) не магнитит: в 15 пикселях от стены к ней не тянет
            hover(on_wall([1200, -900, 0], 15 / S("window.__app.cam.s"))); sn = snap()
            check(sn and dist_line(sn['q']) > 50 and not sn['lines'], f'в 15 пикселях от стены — к стене не тянет: {sn}')
            pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

            # (е) 3D: на полу линия к низу косой стены — точка на нём, стена не ломается
            S("(() => { const a = window.__app; a.sel.clear(); a.go3d(); a.finishAnim(); Object.assign(a.cam, { yaw: -0.5, pitch: 1.1 }); a.views.frameCam(a.cam); a.render(); })()")
            c0 = corners()
            pg.click('button[data-tool="line"]'); press([1500, 400, 0])
            check(S("window.__app.chain && Math.abs(window.__app.chain.q[2]) < 0.01"), 'в 3D начата линия на полу')
            (x, y), (xt, yt) = at([1500, -1125, 0]), at([1500, -1125, 2900])   # курсор в 4 пикселях от низа — в сторону от стены
            L = math.hypot(x - xt, y - yt); x, y = x + (x - xt) / L * 4, y + (y - yt) / L * 4
            pg.mouse.move(x, y); sn = snap()
            check(sn and sn['kind'] in ('line', 'face') and dist_line(sn['q']) < 0.01 and abs(sn['q'][2]) < 0.01, f'в 3D курсор у низа стены — точка на нём: {sn}')
            pg.mouse.click(x, y); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
            nf = node_at([1500, -1125, 0])
            check(corners() == c0 and nf and deg(nf) == 3, f'в 3D точка на низу стены — на кромке, соединена, стена ровная: {corners()}')
            pg.screenshot(path=f'{OUT}/sl_3d.png')

            # (ж) угол двойным касанием (056) и удалить его ребро — плоскость одна, стена снова ровная (061)
            S("(() => { const a = window.__app; a.show('top'); a.finishAnim(); a.render(); })()"); center([0, -500, 0], 0.2)
            pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); f0, c0 = S("window.__app.sc.faces.size"), corners()
            x, y = at([1800, -1350, 0]); pg.mouse.dblclick(x, y)
            check(corners() == [c0[0] + 1] and S("window.__app.sc.faces.size") == f0 + 1, f'двойное касание по стене — новый угол ребром: {corners()}')
            edge = S("(() => { const a = window.__app, sc = a.sc, b = [...sc.nodes.keys()].find(id => Math.hypot(...window.__v(id).map((v, k) => v - [1800, -1350, 0][k])) < 0.6); return [...sc.lines.values()].find(l => (l.a === b || l.b === b) && Math.abs(window.__v(l.a === b ? l.b : l.a)[2] - 2900) < 0.6).id; })()")
            S(f"window.__app.sel = new Set(['l:{edge}']); window.__app.render()"); pg.click('button[data-act="delete"]')
            check(corners() == c0 and S("window.__app.sc.faces.size") == f0 and node_at([1800, -1350, 0]) is None, f'удалил ребро угла — грань одна, угла нет, стена ровная: {corners()}')

            # (з) много линий — прилипание не тормозит
            S("""(() => { const a = window.__app, sc = a.sc, f = a.frame(), V = (x, y) => sc.node([0,1,2].map(k => f.origin[k] + x*f.x[k] + y*f.y[k]));
              a.change(() => { for (let i = 0; i < 400; i++) { const x = (i % 20) * 300 - 3000, y = Math.floor(i / 20) * 300 - 3000; sc.line(V(x, y), V(x + 170, y + 90)); } }); })()""")
            S("window.__app.show('top'); window.__app.finishAnim()"); center([0, 0, 0], 0.1); pg.click('button[data-tool="line"]')
            ms = S("(() => { const a = window.__app; const t = performance.now(); for (let i = 0; i < 60; i++) a.snapAt(300 + i * 7, 200 + i * 5); return (performance.now() - t) / 60; })()")
            check(ms < 12, f'420 линий: прилипание за {ms:.2f} мс на движение')
        check(not errors, f'{tag}ошибок нет {errors}')
        ctx.close()
    b.close()
print(f'{sum(ok)}/{len(ok)}')
