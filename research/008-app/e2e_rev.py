"""Ревизия (решение 053): линия по стоящей принимается; шаг сетки — самый мелкий видимый; с инструментом до первого касания
ручек нет; Shift — добавить: касанием одно, рамкой всё (в 3D повести — поворот, с Shift — рамка).
Сервер на 5173, затем python3 e2e_rev.py [папка]."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_rev.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    pg.evaluate("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    S = lambda js: pg.evaluate(js); at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def drag(p0, p1, shift=False):
        if shift: pg.keyboard.down('Shift')
        pg.mouse.move(*p0); pg.mouse.down(); pg.mouse.move((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, steps=4); pg.mouse.move(*p1, steps=4); pg.mouse.up()
        if shift: pg.keyboard.up('Shift')
    nodes = lambda: S("[...window.__app.sc.nodes.keys()].map(id => window.__v(id))")
    S("(() => { const a = window.__app; a.show('top'); a.finishAnim(); a.cam.s = 0.12; a.cam.cx = 500; a.cam.cy = 450; a.render(); })()")
    pg.click('button[data-tool="wall"]')
    for q in ([0, -1000, 0], [3000, -1000, 0], [3000, -3000, 0]): pg.mouse.click(*at(q))
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')       # змейка кончилась, инструмент отжат, стена выбрана
    walls = nodes()

    # 1. с инструментом до первого касания ручек нет: повёл от угла выбранной стены — прицел, стена стоит
    pg.click('button[data-tool="line"]')
    drag(at([3000, -1000, 0]), at([4000, -1000, 0]))
    check(sorted(map(tuple, walls)) == sorted(map(tuple, [v for v in nodes() if v in walls])) and len(nodes()) == len(walls), 'с «Линией» повёл от угла выбранной стены — стена не поехала')
    ch = S("window.__app.chain")
    check(ch and [round(v) for v in ch['q']] == [4000, -1000, 0], 'а встало начало линии там, где отпустил')
    pg.keyboard.press('Escape')

    # 2. линия по стоящей линии (низ стены) — шаг принят, цепочка идёт дальше
    for q in ([0, -1000, 0], [3000, -1000, 0], [3000, -3000, 0]): pg.mouse.click(*at(q))
    ch = S("window.__app.chain")
    check(ch and ch['count'] == 2 and S(f"window.__v('{ch['node']}')") == [3000, -3000, 0], f'линия по низу стены — шаги приняты: {ch and ch["count"]}')
    pg.mouse.click(*at([1000, -3000, 0]))
    ends = S("(() => { const a = window.__app; return [...a.sel].filter(k => k[0] === 'l').map(k => { const l = a.sc.lines.get(k.slice(2)); return [window.__v(l.a), window.__v(l.b)]; }); })()")
    check(not any(set(map(tuple, e)) == {(0, -1000, 0), (3000, -3000, 0)} for e in ends), 'и нет косой линии через стену')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')

    # 3. шаг сетки — самый мелкий видимый: издалека точка встаёт на крупное перекрестье
    S("(() => { const a = window.__app; a.cam.s = 0.03; a.cam.cx = 500; a.cam.cy = 450; a.render(); })()")
    check(S("window.__app.step()") == 500, f'издалека шаг 500: {S("window.__app.step()")}')
    pg.click('button[data-tool="line"]'); x, y = at([5000, -5000, 0]); pg.mouse.click(x + 5, y - 4)
    ch = S("window.__app.chain"); check(ch and [round(v) for v in ch['q']] == [5000, -5000, 0], f'палец (курсор) чуть мимо перекрестья — встала на нём: {ch and ch["q"]}')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    S("(() => { const a = window.__app; a.cam.s = 0.1; a.render(); })()"); check(S("window.__app.step()") == 100, 'ближе шаг 100')
    S("(() => { const a = window.__app; a.cam.s = 0.2; a.render(); })()"); check(S("window.__app.step()") == 50, 'ещё ближе шаг 50 (054)')
    S("(() => { const a = window.__app; a.cam.s = 1; a.render(); })()"); check(S("window.__app.step()") == 10, 'деталь — шаг 10 (054)')

    # 4. 3D: повёл — поворот; с Shift повёл — рамка, добавляет к выбору; Shift и касание — добавить одно
    S("(() => { const a = window.__app; a.sel.clear(); a.go3d(); a.finishAnim(); Object.assign(a.cam, { yaw: 0.5, pitch: 0.4, s: 0.08 }); a.cam.cx = 500; a.cam.cy = 620; a.render(); })()")
    yaw0 = S("window.__app.cam.yaw"); drag((300, 300), (420, 330))
    check(abs(S("window.__app.cam.yaw") - yaw0) > 0.3 and S("window.__app.sel.size") == 0, 'в 3D повёл — поворот')
    pts = [at(v) for v in nodes()]; xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    yaw0 = S("window.__app.cam.yaw"); drag((min(xs) - 30, min(ys) - 30), (max(xs) + 30, max(ys) + 30), shift=True)
    n_box = S("window.__app.sel.size")
    check(S("window.__app.cam.yaw") == yaw0 and n_box == S("window.__app.sc.lines.size + window.__app.sc.faces.size"), f'в 3D с Shift повёл — рамка (всё внутри): {n_box}')
    pg.screenshot(path=f'{OUT}/rev_box3d.png')
    S("window.__app.sel.clear(); window.__app.render()")
    pg.keyboard.down('Shift'); pg.mouse.click(*at([1500, -1000, 0])); pg.mouse.click(*at([3000, -2000, 0])); pg.keyboard.up('Shift')
    check(S("window.__app.sel.size") == 2, f'Shift и касание — добавляет по одному: {S("[...window.__app.sel]")}')
    # 5. вид открыт на выбранное (разрез): рамкой выбрал всё и удалил — не остаётся ничего (рамка берёт и срезанное)
    S("(() => { const a = window.__app; a.sel = new Set([...a.sc.faces.keys()].map(f => 'f:' + f)); a.render(); })()")
    pg.click('button[data-act="ortho"]'); S("window.__app.finishAnim()"); S("window.__app.sel.clear(); window.__app.render()")
    cut = S("!!window.__app.look.cut"); pts = [at(v) for v in nodes()]; xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    drag((min(xs) - 40, min(ys) - 40), (max(xs) + 40, max(ys) + 40)); pg.keyboard.press('Delete')
    check(cut and S("window.__app.sc.lines.size") == 0 and S("window.__app.sc.faces.size") == 0, f'вид с разрезом: рамкой всё и «Удалить» — ничего не осталось (линий {S("window.__app.sc.lines.size")}, граней {S("window.__app.sc.faces.size")})')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
