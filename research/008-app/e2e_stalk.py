"""Точка в точку не входит; точка на ножке (решение 093, spec/point.md). Сервер на 5173, затем python3 e2e_stalk.py [папка].
Автор 2026-12-26: «точка в точку не должна входить никогда… если подводишь одну в упор к другой, открывается меню
(одноразово) с кнопкой, чтобы сделать вторичную точку, которая не влияет на стену, а как спутник»."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_stalk.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.render(); }})()")
    def click(q, dx=0, dy=0): x, y = at(q); pg.mouse.click(x + dx, y + dy)
    def drag(q0, q1, up=True):
        x0, y0 = at(q0); x1, y1 = at(q1); pg.mouse.move(x0, y0); pg.mouse.down()
        for k in range(1, 13): pg.mouse.move(x0 + (x1 - x0) * k / 12, y0 + (y1 - y0) * k / 12)
        if up: pg.mouse.up()
    sel1 = lambda: S("(() => { const k = [...window.__app.sel][0] || ''; return k.startsWith('n:') ? k.slice(2) : null; })()")
    V = lambda nid: S(f"window.__v('{nid}')")
    inner = lambda nid: S(f"[...window.__app.sc.faces.values()].some(f => f.inner.includes('{nid}'))")
    offer = lambda: S("document.querySelectorAll('button[data-act=\"stalk\"]').length") == 1
    scr = lambda a, c: (lambda pa, pc: ((pa[0] - pc[0]) ** 2 + (pa[1] - pc[1]) ** 2) ** 0.5)(at(V(a)), at(V(c)))

    # две стены на плане, образмерка, вид спереди
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
    pg.click('button[data-act="arch"]'); S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1000], 0.15)
    # на прямом виде рабочая плоскость — у выбранного: сначала точка на нижней линии стены (как в e2e_obraz)
    pg.click('button[data-tool="pb"]'); click([1200, -2000, 0], 3, -2); pg.keyboard.press('Escape')
    pg.click('button[data-tool="pg"]'); click([-600, -2000, 1200]); A = sel1(); pg.keyboard.press('Escape')
    if S("window.__app.tool") != 'pg': pg.click('button[data-tool="pg"]')
    click([0, -2000, 1200]); B = sel1(); pg.keyboard.press('Escape')
    S("window.__app.setTool(null); window.__app.sel.clear(); window.__app.render()")
    check(A and B and A != B and inner(A) and inner(B), 'две точки на стене')

    # тянешь A сквозь B — встаёт вплотную перед ней, не входит; в меню на этот момент «На ножку»
    drag(V(A), [600, -2000, 1200]); qa = V(A)
    check(qa[0] < V(B)[0] and 8 < scr(A, B) < 16, f'встала вплотную перед соседкой, не прошла: {qa[0]:.0f} (на экране {scr(A, B):.1f})')
    check(S("window.__app.sc.nodes.size") >= 2 and S(f"window.__app.sc.nodes.has('{A}') && window.__app.sc.nodes.has('{B}')"), 'обе точки на месте — не слились')
    check(offer(), 'в меню — «На ножку»')
    # прочь от соседки — едет
    drag(V(A), [-400, -2000, 1200]); check(V(A)[0] < qa[0] - 100, f'от соседки — едет: {V(A)[0]:.0f}')
    # одноразово: следующее действие предложение снимает
    pg.mouse.click(60, 860); check(not offer(), 'коснулся мимо — предложения нет')

    # снова вплотную — «На ножку»: точка на ножке у B, со стены сошла
    drag(V(A), [600, -2000, 1200]); check(offer(), 'снова вплотную — снова предложение')
    pg.click('button[data-act="stalk"]')
    check(S(f"window.__app.sc.stalks.get('{A}')") == B and not inner(A), 'точка на ножке у соседки, стену не держит')
    check('Точка на ножке' in S("document.getElementById('menu').innerText"), 'в меню — «Точка на ножке»')
    # соседку повёл — точка на ножке едет за ней тем же отступом
    off = [V(A)[k] - V(B)[k] for k in range(3)]
    S("window.__app.sel.clear(); window.__app.render()"); drag(V(B), [500, -2000, 700])
    off2 = [V(A)[k] - V(B)[k] for k in range(3)]
    S(f"window.__app.sel = new Set(['n:{A}']); window.__app.render()"); center(V(B), 1.2); pg.screenshot(path=f'{OUT}/stalk_glued.png'); center([0, -2000, 1000], 0.15)
    check(abs(V(B)[0] - 500) < 3 and all(abs(off[k] - off2[k]) < 1e-6 for k in range(3)), f'соседку повёл — едет за ней: {off} → {off2}')
    # отмена — снова обычная точка на стене
    pg.click('button[data-act="undo"]'); pg.click('button[data-act="undo"]')
    check(not S(f"window.__app.sc.stalks.has('{A}')") and inner(A), 'отмена — снова обычная точка на стене')
    pg.screenshot(path=f'{OUT}/stalk.png')

    # вплотную по привязке (102): вёл на высоте соседки — встал рядом точно на её высоте, сквозь не прошёл
    pg.click('button[data-tool="pg"]'); click([-900, -2000, 500]); P1 = sel1(); pg.keyboard.press('Escape')
    click([300, -2000, 900]); P2 = sel1(); pg.keyboard.press('Escape')
    S(f"(() => {{ const a = window.__app, p = a.sc.p('{P2}'); a.sc.moveNode('{P2}', [p[0], p[1], p[2] + 37], true); a.render(); }})()")
    S("window.__app.setTool(null); window.__app.sel.clear(); window.__app.render()")
    xa, ya = at(V(P1)); xb, yb = at(V(P2)); pg.mouse.move(xa, ya); pg.mouse.down()
    pg.mouse.move(xb + 2, yb + 30, steps=6); pg.mouse.move(xb + 1, yb + 2, steps=3)
    for k in range(1, 9): pg.mouse.move(xb + 1 - 120 * k / 8, yb + 2 + 3 * k / 8)
    off = S("!!window.__app.stalkOffer"); pg.mouse.up()
    check(abs(V(P1)[2] - V(P2)[2]) < 0.01 and V(P1)[0] > V(P2)[0], f'вплотную — на её высоте, со своей стороны: {V(P1)} у {V(P2)}')
    check(off and offer(), 'и «На ножку» на этот момент')
    check(not errors, f'без ошибок на странице: {errors[:2]}')
    b.close()
print(f'{sum(ok)} из {len(ok)}')
