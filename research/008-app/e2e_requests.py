"""Запросы точек (решение 014, кружки 034). Сервер на 5173, затем python3 e2e_requests.py [папка].
Образмерка: кружок у числа точки — галочка «эту ось мерю»: пустой яркий — ждёт замера, залит — замерено, серый — поле.
Несколько точек — одним касанием всем. Вверху меню — сколько ждут, касание — к следующей ждущей, курсор в её поле;
Enter идёт по ждущим осям этой точки. Запросы — шаг отмены, хранятся в зоне, пересчёт их не трогает."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_requests.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => Math.hypot(...window.__v(id).map((v, k) => v - {json.dumps(q)}[k])) < 0.6) || null")
    dot = lambda a: S(f"document.querySelector('button.rq[data-axis=\"{a}\"] .dot')?.className || ''")
    # «Ждут замера» — только когда ничего не взято (100): смотрим, сняв выбор на миг
    waitbtn = lambda: S("(() => { const a = window.__app, s = new Set(a.sel); a.sel.clear(); a.render(); const x = document.querySelector('button[data-act=\"nextreq\"]')?.textContent || ''; a.sel = s; a.render(); return x; })()")

    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0], [1500, 0, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    pg.click('button[data-act="arch"]')                                   # образмерка
    c1, c2 = node_at([-1500, -2000, 0]), node_at([1500, -2000, 0])
    S(f"window.__app.sel = new Set(['n:{c1}']); window.__app.render()")
    check(S("document.querySelectorAll('button.rq').length") == 3 and all('field' in dot(a) for a in range(3)), 'у точки три кружка — пока серые (поле)')
    check(waitbtn() == '', 'запросов нет — «ждут замера» не показано')
    # ось вглубь у этого угла — та, по которой экранная глубина
    k = S(f"(() => {{ const a = window.__app, p = a.sc.p('{c1}'), v = window.__v('{c1}'); return [0, 1, 2].find(i => Math.abs(Math.abs(p[i]) - Math.abs(v[1])) < 0.5); }})()")
    pg.click(f'button.rq[data-axis="{k}"]')
    check(S(f"window.__app.sc.requested('{c1}', {k})") and 'wait' in dot(k), f'касание кружка — запрос, кружок пустой яркий: {dot(k)}')
    check('Ждут замера: 1 ось' in waitbtn(), f'вверху меню — сколько ждут: {waitbtn()}')
    p0 = S(f"window.__app.sc.p('{c1}')")
    check(S("window.__app.sc.meas.length") == 0 and S(f"window.__app.sc.p('{c1}')") == p0, 'запрос — не число: чертёж стоит')
    pg.screenshot(path=f'{OUT}/req_wait.png')
    pg.keyboard.press('Control+z'); S("window.__app.render()")
    check(not S(f"window.__app.sc.requested('{c1}', {k})"), 'Ctrl+Z — запрос снят')
    pg.keyboard.press('Control+Shift+z'); S("window.__app.render()")
    check(S(f"window.__app.sc.requested('{c1}', {k})"), 'вернуть — запрос снова')
    # две точки — рамкой (в образмерке она берёт только точки) и одним касанием всем
    S("window.__app.sel.clear(); window.__app.render()")
    x0, y0 = at([-1700, -2200, 0]); x1, y1 = at([1700, -1800, 0])
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4); pg.mouse.move(x1, y1, steps=4); pg.mouse.up()
    got = S("[...window.__app.sel]")
    check(got == [f'n:{c1}'], f'рамка в образмерке — только поставленные точки (угол с запросом), не все узлы (102): {got}')
    # касание по подписи оси — то же, что по кружку (102)
    S(f"window.__app.sel = new Set(['n:{c2}']); window.__app.render()"); pg.click('button.rq[data-axis="2"] .lbl')
    check(S(f"window.__app.sc.requested('{c2}', 2)"), 'касание по слову «высота» — запрос, как по кружку')
    pg.click('button.rq[data-axis="2"] .lbl'); check(not S(f"window.__app.sc.requested('{c2}', 2)"), 'ещё раз — снят')
    # Shift — рамка всегда: и с нажатой кнопкой точки в 3D, и когда Shift нажат уже на ходу (102)
    S("window.__app.go3d(); window.__app.finishAnim()"); pg.click('button[data-tool="pg"]'); yaw0 = S("window.__app.cam.yaw")
    pg.keyboard.down('Shift'); pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x1, y1, steps=6); pg.mouse.up(); pg.keyboard.up('Shift')
    check(S("window.__app.cam.yaw") == yaw0 and S("window.__app.tool") == 'pg', 'Shift с кнопкой точки в 3D — рамка, сцена не крутится')
    S("window.__app.setTool(null); window.__app.sel.clear(); window.__app.render()")
    cx, cy = at(S(f"window.__v('{c1}')")); bx0, by0, bx1, by1 = cx - 30, cy - 30, cx + 30, cy + 30
    pg.mouse.move(bx0, by0); pg.mouse.down(); pg.keyboard.down('Shift'); pg.mouse.move(bx1, by1, steps=6); pg.mouse.up(); pg.keyboard.up('Shift')
    check(S("window.__app.cam.yaw") == yaw0 and S("[...window.__app.sel]") == [f'n:{c1}'], f'Shift нажат на ходу — тоже рамка: {S("[...window.__app.sel]")}')
    S("window.__app.show('top'); window.__app.finishAnim()")
    S(f"window.__app.sel = new Set(['n:{c1}', 'n:{c2}']); window.__app.render()")
    check('Точки: 2' in pg.inner_text('#props') and S("document.querySelectorAll('button.rq').length") == 3, 'две точки — заголовок и три кружка запросов на обе')
    pg.click('button.rq[data-axis="2"]')
    check(S(f"window.__app.sc.requested('{c1}', 2) && window.__app.sc.requested('{c2}', 2)") and 'у всех' in pg.inner_text('#props'), 'высота — запрос у обеих одним касанием')
    pg.click(f'button.rq[data-axis="{k}"]')
    check(S(f"window.__app.sc.requested('{c1}', {k}) && window.__app.sc.requested('{c2}', {k})"), 'у одной было, у другой нет — касание ставит обеим')
    check('Ждут замера: 4 оси у 2 точек' in waitbtn(), f'ждут: {waitbtn()}')
    # к следующей: выбрана первая ждущая точка, курсор в её ждущей оси; Enter — к следующей ждущей оси этой же точки
    S("window.__app.sel.clear(); window.__app.render()"); pg.click('button[data-act="nextreq"]')
    sel = S("[...window.__app.sel]"); key = S("window.__app.edit.key")
    check(sel == [f'n:{c1}'] and key == f'm{min(k, 2)}', f'«к следующей» — точка и курсор в ждущей оси: {sel}, {key}')
    depth = abs(S(f"window.__app.sc.p('{c1}')[{k}]"))
    pg.keyboard.type(str(round(depth + 30)) if key == f'm{k}' else str(round(abs(S(f"window.__app.sc.p('{c1}')[2]"))))); pg.keyboard.press('Enter')
    key2 = S("window.__app.edit.key")
    check(key2 in (f'm{k}', 'm2') and key2 != key, f'Enter — к другой ждущей оси той же точки: {key} → {key2}')
    check('meas' in dot(int(key[1])), f'замерено — кружок залит: {dot(int(key[1]))}')
    check('Ждут замера: 3 оси у 2 точек' in waitbtn(), f'ждут: {waitbtn()}')
    pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")   # кнопка — когда ничего не взято; помнит, откуда (100)
    pg.click('button[data-act="nextreq"]')
    check(S("[...window.__app.sel]") == [f'n:{c2}'], 'следующая ждущая — вторая точка (после выбранной)')
    pg.screenshot(path=f'{OUT}/req_next.png')
    # хранится в зоне
    S("window.__app.flush && window.__app.flush()"); pg.wait_for_timeout(400); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    check(S(f"window.__app.sc.requested('{c2}', 2) && window.__app.sc.requested('{c2}', {k})"), 'перезагрузил — запросы на месте')
    check(errors == [], f'без ошибок страницы: {errors}')
    b.close()
print(f'{sum(ok)} из {len(ok)}')
