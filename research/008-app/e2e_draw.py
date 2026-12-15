"""Рисование как шаг (решение 052). Сервер на 5173, затем python3 e2e_draw.py [папка].
Кольцо начала поправляется, пока нет первого отрезка; стена выбрана целиком; «Удалить» во время рисования; угол ровной
стены на плане — вертикальным ребром."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_draw.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch()
    def page(**kw):
        ctx = b.new_context(**kw); errors = []
        if kw.get('has_touch'): ctx.add_init_script("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })")
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
        pg.evaluate("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
        return ctx, pg, errors
    ctx, pg, errors = page(viewport={'width': 1366, 'height': 900})
    S = lambda js, arg=None: pg.evaluate(js, arg)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def drag(p0, p1):
        pg.mouse.move(*p0); pg.mouse.down(); pg.mouse.move((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, steps=4); pg.mouse.move(*p1, steps=4); pg.mouse.up()
    nodes = lambda: S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    S("(() => { const a = window.__app; a.show('top'); a.finishAnim(); a.cam.s = 0.15; a.cam.cx = 500; a.cam.cy = 450; a.render(); })()")

    # 1. кольцо начала: повёл — встало; нажал на кольцо и повёл — переехало (точек чертежа нет); дальше линия от нового места
    pg.click('button[data-tool="line"]'); n0 = S("window.__app.sc.nodes.size")
    drag(at([-1500, -500, 0]), at([-1000, -1000, 0]))
    check(S("window.__app.chainStart()") and [round(v) for v in S("window.__app.chainStart()")] == [-1000, -1000, 0], 'отпустил — кольцо начала там')
    drag(at([-1000, -1000, 0]), at([-500, -1500, 0]))
    st = S("window.__app.chainStart()")
    check(st and [round(v) for v in st] == [-500, -1500, 0] and S("window.__app.sc.nodes.size") == n0 and S("window.__app.sc.lines.size") == 0, f'нажал на кольцо и повёл — начало переехало, чертёж не тронут: {st}')
    pg.mouse.click(*at([-500, -1500, 0]))
    check(S("window.__app.sc.nodes.size") == n0 and S("window.__app.chain") is not None, 'касание кольца без движения — ничего не прибавилось (отказ правки откатывается)')
    pg.mouse.click(*at([1000, -1500, 0]))
    ends = S("[...window.__app.sc.lines.values()].map(l => [window.__v(l.a), window.__v(l.b)])")
    check(ends == [[[-500, -1500, 0], [1000, -1500, 0]]], f'первый отрезок — от поправленного начала: {ends}')
    check(S("window.__app.chainStart()") is None, 'после первого отрезка кольца нет — дальше точки нарисованного — ручки (050)')

    # 2. «Удалить» во время рисования: нарисованное выбрано — удаляется, цепочка кончается, инструмент остаётся
    pg.mouse.click(*at([1000, -2500, 0])); pg.click('button[data-act="delete"]')
    check(S("window.__app.sc.lines.size") == 0 and S("window.__app.chain") is None and S("window.__app.tool") == 'line', '«Удалить» во время рисования — нарисованное ушло, цепочка кончилась, «Линия» нажата')
    pg.mouse.click(*at([0, -500, 0])); pg.mouse.click(*at([1000, -500, 0])); pg.keyboard.press('Delete')
    check(S("window.__app.sc.lines.size") == 0 and S("window.__app.chain") is None, 'клавиша Delete — то же')
    pg.mouse.click(*at([0, -500, 0])); pg.mouse.click(*at([1000, -500, 0]))
    check(S("window.__app.sc.lines.size") == 1 and not errors, f'дальше рисуется без ошибок {errors}')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    S("(() => { const a = window.__app; a.change(() => { for (const id of [...a.sc.lines.keys()]) a.sc.lines.delete(id); }); a.change(() => { for (const id of [...a.sc.nodes.keys()]) if (id !== a.sc.zero.node) a.sc.nodes.delete(id); }); a.sel.clear(); a.render(); })()")

    # 3. начало на нуле — кольцо видно (раньше на стоящем узле кольца не было)
    pg.click('button[data-tool="line"]'); pg.mouse.click(*at([0, 0, 0]))
    check([round(v) for v in (S("window.__app.chainStart()") or [9, 9, 9])] == [0, 0, 0], 'начал на нуле — кольцо на нуле')
    pg.screenshot(path=f'{OUT}/draw_zero.png'); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

    # 4. стена: выбрано всё, что построил отрезок; «Удалить» — стена уходит целиком
    pg.click('button[data-tool="wall"]'); pg.mouse.click(*at([0, -1000, 0])); pg.mouse.click(*at([2000, -1000, 0]))
    sel = S("[...window.__app.sel]")
    check(sum(k.startswith('l:') for k in sel) == S("window.__app.sc.lines.size") == 4 and sum(k.startswith('f:') for k in sel) == 1, f'отрезок стены — выбраны его линии и грань: {sel}')
    pg.click('button[data-act="delete"]')
    check(S("window.__app.sc.lines.size") == 0 and S("window.__app.sc.faces.size") == 0 and S("window.__app.z.walls.length") == 0 and S("window.__app.chain") is None, '«Удалить» — стена ушла целиком, цепочка кончилась')

    # 5. ровная стена на плане: тянешь угол — едут низ и верх, стена остаётся ровной; в 3D точка — точка
    for q in ([0, -1000, 0], [2000, -1000, 0], [2000, -3000, 0]): pg.mouse.click(*at(q))
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    drag(at([2000, -1000, 0]), at([2500, -1000, 0]))
    vs = nodes()
    check([2500, -1000, 0] in vs and [2500, -1000, 2900] in vs and [2000, -1000, 2900] not in vs, f'угол на плане — поехало вертикальное ребро целиком')
    check(S("window.__app.z.walls.length") == 1, 'стена осталась ровной (её высота — одним полем)')
    S("(() => { const a = window.__app; a.go3d(); a.finishAnim(); Object.assign(a.cam, { yaw: 0.5, pitch: 0.35, s: 0.12 }); a.cam.cx = 500; a.cam.cy = 500; a.render(); })()")
    top = at([2500, -1000, 2900]); drag(top, (top[0], top[1] - 40))
    check(S("window.__app.z.walls.length") == 0, 'в 3D потянул верх угла — стена стала просто линиями и гранями')
    pg.screenshot(path=f'{OUT}/draw_wall.png')
    check(not errors, f'ошибок нет {errors}')
    ctx.close()

    # 6. телефон: отпустил палец — кольцо; ставишь палец на кольцо и ведёшь — начало уточняется
    ctx, pg, errors = page(**p.devices['iPhone 13'])
    S = lambda js, arg=None: pg.evaluate(js, arg)
    S("(() => { const a = window.__app; a.show('top'); a.finishAnim(); a.cam.s = 0.15; a.cam.cx = 400; a.cam.cy = 450; a.render(); })()")
    pg.tap('button[data-tool="line"]')
    cdp = ctx.new_cdp_session(pg); pt = lambda x, y: [{'x': x, 'y': y, 'id': 1, 'radiusX': 1, 'radiusY': 1, 'force': 1}]
    def finger(q0, q1):
        x0, y0 = S(f"window.__scr({json.dumps(q0)})"); x1, y1 = S(f"window.__scr({json.dumps(q1)})")
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x0, y0)})
        for k in range(1, 7): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x0 + (x1 - x0) * k / 6, y0 + (y1 - y0) * k / 6)}); pg.wait_for_timeout(15)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(40)
    finger([-1500, -500, 0], [-1000, -1000, 0]); finger([-1000, -1000, 0], [-500, -1000, 0])
    st = S("window.__app.chainStart()")
    check(st and [round(v) for v in st] == [-500, -1000, 0] and S("window.__app.sc.lines.size") == 0, f'пальцем: кольцо зацепил и уточнил: {st}')
    finger([1500, -500, 0], [1000, -1000, 0])
    ends = S("[...window.__app.sc.lines.values()].map(l => [window.__v(l.a), window.__v(l.b)])")
    check(ends == [[[-500, -1000, 0], [1000, -1000, 0]]], f'дальше палец вдали — конец отрезка, начало на своём месте: {ends}')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
