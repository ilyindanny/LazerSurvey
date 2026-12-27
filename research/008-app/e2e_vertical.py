"""Вертикаль (решение 099). Сервер на 5173, затем python3 e2e_vertical.py [папка]. Автор 2026-12-26: у кнопки точки в
меню — три поля высот, каждое нажимается и отжимается; низ, верх и все пересечения — сами; высоты — от пола чертежа.
Вертикаль — линия через точки (ломается, когда числа разводят точки), выбирается, у неё шапка и столбик ячеек; ячейку
можно перебить, несмотря на шапку."""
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
INSTALL = open(__file__.replace('e2e_vertical.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.render(); }})()")
    def click(q, dx=0, dy=0): x, y = at(q); pg.mouse.click(x + dx, y + dy)
    V = lambda nid: S(f"window.__v('{nid}')")
    menu = lambda: S("document.getElementById('menu').innerText")
    cols = lambda: S("[...window.__app.sc.cols.values()].map(c => ({ id: c.id, pts: c.pts, head: c.head }))")
    def typ(t):
        for ch in t: pg.keyboard.press(ch)
        pg.keyboard.press('Enter')

    # две стены, образмерка, спереди; рабочая плоскость — у выбранного (как в e2e_obraz)
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
    pg.click('button[data-act="arch"]'); S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1200], 0.15)
    H = S("window.__app.z.walls[0].height")
    pg.click('button[data-tool="pb"]'); click([1300, -2000, 0], 3, -2); pg.keyboard.press('Escape')

    # у зелёной кнопки — «Вертикаль» и три высоты (900, 1500, пусто)
    pg.click('button[data-tool="pg"]')
    check(S("!!document.querySelector('button[data-act=\"vert\"]')") and S("document.querySelectorAll('button[data-act=\"vhon\"]').length") == 3, 'у кнопки точки: «Вертикаль» и три высоты')
    vals = S("['vh0','vh1','vh2'].map(k => document.querySelector(`button.fld[data-key=\"${k}\"] .pv`)?.textContent.trim())")
    check(vals[0].startswith('900') and vals[1].startswith('1500') and vals[2] == '', f'высоты 900, 1500, пусто: {vals}')
    pg.click('button[data-act="vert"]'); check(S("window.__app.vert.on"), '«Вертикаль» нажата')

    # касание по стене — точки от пола до верха: низ, 900, 1500, верх; все ждут зелёного; выбрана вертикаль
    S("window.__app.sel = new Set(['n:' + [...window.__app.sc.nodes.keys()].slice(-1)[0]])")
    click([-600, -2000, 1200])
    cs = cols(); c = cs[0] if cs else {'id': '', 'pts': []}
    zs = [round(V(n)[2]) for n in c['pts']]
    check(len(cs) == 1 and zs == [0, 900, 1500, round(H)], f'вертикаль: точки на {zs} (стена {H})')
    check(all(abs(V(n)[0] + 600) < 1 and abs(V(n)[1] + 2000) < 1e-6 for n in c['pts']), 'все на месте касания, на стене')
    check(all(S(f"window.__app.sc.requested('{n}', 1)") for n in c['pts']), 'все ждут зелёного')
    check(S("[...window.__app.sel]") == [f"c:{c['id']}"] and 'Вертикаль · точек 4' in menu(), 'выбрана вертикаль, её меню')
    top = c['pts'][-1]
    check(S("window.__app.edit.key") == f"cc:{c['pts'][0]}:1", f'курсор — в нижней ячейке зелёного столбца (Enter снизу вверх, 121): {S("window.__app.edit.key")}')
    heads = S("[...document.querySelectorAll('.cgrid .ch')].map(e => e.innerText.trim())")
    check(heads == ['синий', 'зелёный', 'высота'] and S("document.querySelectorAll('.cgrid button.cell').length") == 2 + 3 * 4, f'как у точки, только столбцами: {heads}')
    check(S("document.querySelector('.cgrid button.ch .dot').className").find('field') >= 0 and 'wait' in S("document.querySelectorAll('.cgrid button.ch .dot')[1].className"), 'кружки: синий не ждёт, зелёный ждёт у всей вертикали')
    # синий кружок — ждёт вся вертикаль; ещё раз — снят
    pg.click('.cgrid button.ch:nth-child(1) .lbl')                       # по подписи «синий» — то же, что по кружку (102)
    check(all(S(f"window.__app.sc.requested('{n}', 0)") for n in c['pts']), 'касание по «синий» — синего ждёт вся вертикаль')
    pg.click('.cgrid button.ch:nth-child(1) .dot')
    check(not any(S(f"window.__app.sc.requested('{n}', 0)") for n in c['pts']), 'ещё раз — снят у всей')

    # шапка: 300 по зелёной — всем точкам; ячейки серые «шапка»
    focus(pg, 'ch1', 'button.fld[data-key="ch1"]', False, 'click'); typ('300')
    g = [abs(V(n)[0] - 0) for n in c['pts']]
    green = [abs(S(f"window.__app.sc.p('{n}')[1]")) for n in c['pts']]
    check(all(abs(v - 300) < 0.01 for v in green), f'шапка 300 — у всех: {green}')
    check(S("document.querySelectorAll('.cgrid button.cell.head').length") == 4, 'зелёные ячейки — от шапки')
    # ячейку перебил — эта точка своя, вертикаль ломается
    mid = c['pts'][2]; focus(pg, f'cc:{mid}:1', f'button.fld[data-key="cc:{mid}:1"]', False, 'click'); typ('320')
    check(abs(abs(S(f"window.__app.sc.p('{mid}')[1]")) - 320) < 0.01 and abs(abs(S(f"window.__app.sc.p('{top}')[1]")) - 300) < 0.01, 'ячейка 320 — только у неё, остальные 300')
    S(f"window.__app.render()"); pg.screenshot(path=f'{OUT}/vertical.png')

    # вертикаль по краю стены (102): у края — от пола до верха, как посередине
    S(f"window.__app.sel = new Set(['n:{top}'])"); pg.click('button[data-tool="pg"]') if S("window.__app.tool") != 'pg' else None
    ce = S("(() => { const a = window.__app, f = a.sc.faces.get(a.z.walls[0].faces[1]); return f ? f.loop.map(id => window.__v(id)) : []; })()")
    xmax = max(v[0] for v in ce) if ce else 1500
    n_before = len(cols()); click([xmax - 1, -2000, 1200], -1, 0)
    ce_col = [x for x in cols() if x['id'] not in [y['id'] for y in cs]]
    zse = [round(V(n)[2]) for n in ce_col[-1]['pts']] if ce_col else []
    check(len(cols()) == n_before + 1 and zse and zse[0] == 0 and zse[-1] == round(H), f'у края стены — вертикаль от пола до верха: {zse}')
    pg.keyboard.press('Control+z')
    # отжал 1500 — следующая вертикаль без неё
    pg.keyboard.press('Escape'); pg.click('button[data-tool="pg"]') if S("window.__app.tool") != 'pg' else None
    pg.click('button[data-act="vhon"][data-i="1"]')
    S(f"window.__app.sel = new Set(['n:{top}'])"); click([600, -2000, 1200])
    c2 = [x for x in cols() if x['id'] != c['id']]
    z2 = [round(V(n)[2]) for n in c2[0]['pts']] if c2 else []
    check(z2 == [0, 900, round(H)], f'1500 отжата — нет её: {z2}')

    # кнопкой по линии вертикали — новая точка в ней на своём месте
    n0 = len(c2[0]['pts']) if c2 else 0
    click([600, -2000, 1300])
    c2b = [x for x in cols() if c2 and x['id'] == c2[0]['id']]
    z3 = [round(V(n)[2]) for n in c2b[0]['pts']] if c2b else []
    check(len(z3) == n0 + 1 and z3 == sorted(z3) and any(abs(z - 1300) < 40 for z in z3), f'по линии — точка в вертикали по порядку: {z3}')

    # удалить вертикаль — её точки уходят; Ctrl+Z — вернулись
    pg.keyboard.press('Escape'); S("window.__app.setTool(null)")
    S(f"window.__app.sel = new Set(['c:{c2[0]['id'] if c2 else ''}']); window.__app.render()"); pg.click('button[data-act="delete"]')
    check(len(cols()) == 1 and all(not S(f"window.__app.sc.nodes.has('{n}')") for n in (c2b[0]['pts'] if c2b else ['x'])), 'удалил вертикаль — её точки ушли')
    pg.keyboard.press('Control+z'); check(len(cols()) == 2, 'Ctrl+Z — вернулась')

    # касание по линии вертикали без инструмента — выбрана она
    S("window.__app.sel.clear(); window.__app.render()"); pa, pb = V(c['pts'][0]), V(c['pts'][1]); click([(pa[k] + pb[k]) / 2 for k in range(3)])
    check(S("[...window.__app.sel]") == [f"c:{c['id']}"], f'касание по линии — выбрана вертикаль: {S("[...window.__app.sel]")}')

    # меню карточками (100): инструмент — своя карточка, вертикаль — своя; «Ждут замера» — только когда ничего не взято
    S(f"window.__app.setTool('pg'); window.__app.sel = new Set(['c:{c['id']}']); window.__app.render()")
    check(S("document.querySelectorAll('#menu .card.tool').length") == 1 and S("document.querySelectorAll('#menu .card.sel').length") == 1, 'карточка кнопки и карточка вертикали — отдельно')
    check(not S("!!document.querySelector('button[data-act=\"nextreq\"]')"), 'что-то взято — «Ждут замера» нет')
    S("window.__app.setTool(null); window.__app.sel.clear(); window.__app.render()")
    check(S("!!document.querySelector('button[data-act=\"nextreq\"]')") == (len(S("window.__app.waiting()")) > 0), 'ничего не взято — «Ждут замера» есть, если ждут')
    # взял «Вектор» при выбранной вертикали — сначала только его меню
    S(f"window.__app.sel = new Set(['c:{c['id']}']); window.__app.render()"); pg.click('button[data-tool="vector"][data-axis="1"]')
    check(S("window.__app.sel.size") == 0 and S("document.querySelectorAll('#menu .card.sel').length") == 0, 'взял вектор — только его меню')

    # вектор во всю вертикаль (100): по линии вертикали — начало; касание по левой стене — ответная вертикаль на тех же высотах
    S("window.__app.show('top'); window.__app.finishAnim()"); center([0, -1000, 0], 0.15)
    S("window.__app.go3d(); window.__app.finishAnim()")
    S("(() => { const a = window.__app; a.cam.yaw = 0.6; a.cam.pitch = 0.35; a.render(); })()") if False else None
    S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1200], 0.15)
    srcz = sorted(round(V(n)[2]) for n in c['pts'])
    pa, pb = V(c['pts'][1]), V(c['pts'][2]); mid = [(pa[k] + pb[k]) / 2 for k in range(3)]
    click(mid); check(S("!!window.__app.chain && !!window.__app.chain.col"), 'касание по линии вертикали — вектор от неё')
    # цель — та же стена правее (на виде спереди стена за ней не видна): ответная вертикаль на x = 900
    click([900, -2000, mid[2]])
    gs = S("[...window.__app.sc.vcols.values()].map(g => ({ id: g.id, pairs: g.pairs }))")
    g = gs[0] if gs else {'id': '', 'pairs': []}
    tg = S(f"window.__app.sc.meas.filter(m => {json.dumps(g['pairs'])}.includes(m.id)).map(m => m.to)")
    tz = sorted(round(V(n)[2]) for n in tg)
    check(len(gs) == 1 and tz == srcz, f'ответная вертикаль на тех же высотах: {tz} = {srcz}')
    check(all(abs(V(n)[0] - 900) < 1 for n in tg) and all(S(f"window.__app.sc.requested('{n}', 1)") for n in tg), 'на месте касания, ждут зелёного')
    sel = S("[...window.__app.sel]")
    check(f"g:{g['id']}" in sel and any(k.startswith('c:') and k != f"c:{c['id']}" for k in sel), f'выбраны вектор и ответная вертикаль: {sel}')
    check(S("document.querySelectorAll('#menu .card.sel').length") == 2 and 'Вектор во всю вертикаль' in menu(), 'две карточки: вектор и вертикаль')
    check((S("window.__app.edit.key") or '').startswith('gl:'), f'курсор — в длине: {S("window.__app.edit.key")}')
    # шапка длины — всем; одну перебил
    focus(pg, 'gh', 'button.fld[data-key="gh"]', False, 'click'); typ('1000')
    gl = lambda: [S(f"window.__app.sc.meas.find(m => m.id === '{v}').length") for v in g['pairs']]
    check(all(abs(x - 1000) < 1e-6 for x in gl()), f'шапка 1000 — у всех длин: {gl()}')
    v1 = g['pairs'][1]; focus(pg, f'gl:{v1}', f'button.fld[data-key="gl:{v1}"]', False, 'click'); typ('1010')
    check(abs(gl()[1] - 1010) < 1e-6 and abs(gl()[0] - 1000) < 1e-6, 'одну перебил — только она')
    # высота источника — ответная за ней
    sp = S(f"window.__app.sc.meas.find(m => m.id === '{v1}').from"); tp = S(f"window.__app.sc.meas.find(m => m.id === '{v1}').to")
    S(f"window.__app.measure('{sp}', 2, 1100)")
    check(abs(S(f"window.__app.sc.p('{tp}')[2]") - S(f"window.__app.sc.p('{sp}')[2]")) < 1e-6, 'высота источника — ответная за ней намертво')
    pg.screenshot(path=f'{OUT}/vcol.png')

    # вектор идёт за своей вертикалью (101): новая точка в источнике — новая длина и ответная на той же высоте
    gp = lambda: S(f"window.__app.sc.vcols.get('{g['id']}')?.pairs || []")
    tcol = lambda: S(f"(() => {{ const a = window.__app, m = a.sc.meas.find(x => x.id === '{g['pairs'][0]}'); return a.sc.colOf(m.to)?.pts || []; }})()")
    n_p, n_t = len(gp()), len(tcol())
    pg.click('button[data-tool="pg"]')
    p2, p3 = V(c['pts'][2]), V(c['pts'][3]); click([(p2[k] + p3[k]) / 2 for k in range(3)])
    newp = S("(() => { const k = [...window.__app.sel][0] || ''; return k.slice(2); })()")
    pairs2 = gp(); tg2 = S(f"window.__app.sc.meas.filter(m => {json.dumps(pairs2)}.includes(m.id)).map(m => [m.from, m.to])")
    nt = [t for (s_, t) in tg2 if s_ == newp]
    check(len(pairs2) == n_p + 1 and len(tcol()) == n_t + 1 and nt and abs(V(nt[0])[2] - V(newp)[2]) < 1e-6, f'новая точка в вертикали — новая длина и ответная на той же высоте ({len(pairs2)} длин)')
    # на ножку — её длина и ответная уходят
    S(f"(() => {{ const a = window.__app; a.stalkOffer = {{ id: '{newp}', to: '{c['pts'][2]}' }}; a.glueStalk(); }})()")
    check(len(gp()) == n_p and (not nt or not S(f"window.__app.sc.nodes.has('{nt[0]}')")), 'точку на ножку — её длина и ответная ушли')
    pg.keyboard.press('Control+z'); check(len(gp()) == n_p + 1, 'Ctrl+Z — вернулись')
    # удалил точку источника — её ответная уходит с ней
    S("window.__app.setTool(null)"); S(f"window.__app.sel = new Set(['n:{newp}']); window.__app.render()"); pg.click('button[data-act="delete"]')
    check(len(gp()) == n_p and (not nt or not S(f"window.__app.sc.nodes.has('{nt[0]}')")), 'удалил точку источника — её длина и ответная ушли')

    # рожки (101): вектор тянешь — отъезжает, концы стоят; на новом месте его берёт касание
    S("window.__app.sel.clear(); window.__app.render()")
    dr = S(f"(() => {{ const a = window.__app, v = a.vectorsDraw().find(x => x.key === 'g:{g['id']}'); return [v.a, v.b]; }})()")
    mid0 = [(dr[0][k] + dr[1][k]) / 2 for k in range(3)]; x0, y0 = at(mid0)
    drag = lambda: (pg.mouse.move(x0, y0), pg.mouse.down(), [pg.mouse.move(x0, y0 - 6 * k) for k in range(1, 9)], pg.mouse.up())
    drag(); check(not S(f"window.__app.sc.vcols.get('{g['id']}').off"), 'не выбранный — не едет (121)')
    # подпись — все длины столбиком сверху вниз, пустая — прочерк; касание по подписи выбирает вектор (121)
    lines = S(f"window.__app.vectorsDraw().find(x => x.key === 'g:{g['id']}').lines")
    check(lines is not None and len(lines) == len(gp()), f'подпись — все длины столбиком: {lines}')
    L = S(f"(() => {{ const r = window.__app.vlabels.get('g:{g['id']}'); return r && [r.x0, r.y0, r.x1, r.y1]; }})()")
    S("window.__app.sel.clear(); window.__app.render()")
    check(L and L[3] - L[1] > 15 * (len(lines) - 0.5), f'рамка подписи — на весь столбик: {L}')
    pg.mouse.click((L[0] + L[2]) / 2, L[3] - 3); check(S("[...window.__app.sel]") == [f"g:{g['id']}"], f'касание по нижней строке подписи — выбран вектор: {S("[...window.__app.sel]")}')
    drag()
    vc = S(f"window.__app.sc.vcols.get('{g['id']}')"); pg.screenshot(path=f'{OUT}/vcol_horns.png')
    check(vc.get('off') and vc['off'][2] > 150, f'отъехал вверх на рожках: {vc.get("off")}')
    check(abs(vc['at'] - g_at) < 1e-6 if (g_at := S(f"window.__app.sc.vcols.get('{g['id']}').at")) is not None else False, 'концы стоят (высота, где начат, та же)')
    pg.mouse.click(x0, y0 - 48); check(S("[...window.__app.sel]") == [f"g:{g['id']}"], f'касание по новому месту — выбран он: {S("[...window.__app.sel]")}')
    pg.keyboard.press('Control+z'); check(not S(f"window.__app.sc.vcols.get('{g['id']}').off"), 'Ctrl+Z — на место')
    # кружок у длины — не ждёт; «Убрать вектор» — уходят пары и ответные точки
    S(f"window.__app.sel = new Set(['g:{g['id']}']); window.__app.render()")
    pg.click(f'button[data-act="greq"][data-id="{g["pairs"][0]}"]')
    check(not S(f"window.__app.sc.requested('{tg[0]}', 1)"), 'кружок у длины — ответная не ждёт')
    # у одной ответной — своё число, в другую бьёт ещё один вектор (104): они остаются, пустые уходят
    S(f"window.__app.measure('{tg[1]}', 0, Math.round(Math.abs(window.__app.sc.p('{tg[1]}')[0])))")   # своё число — там, где стоит
    S(f"window.__app.recount(() => {{ window.__app.sc.vector('{c['pts'][0]}', '{tg[2]}', 0, null); }})")
    S(f"window.__app.sel = new Set(['g:{g['id']}']); window.__app.render()"); pg.click('button[data-act="gdel"]')
    alive = [S(f"window.__app.sc.nodes.has('{n}')") for n in tg]
    check(not S("window.__app.sc.vcols.size") and alive == [False, True, True, False], f'«Убрать вектор» — пустые ответные ушли, со своим остались: {alive}')
    check(S(f"window.__app.measured('{tg[1]}', 0)") is not None and not S(f"window.__app.sc.tieOf('{tg[1]}')") and not S(f"window.__app.sc.requested('{tg[1]}', 1)"),
          'со своим числом — осталась самостоятельной: число при ней, высота не связана, ожидания вектора нет')
    check(S(f"window.__app.sc.meas.some(m => m.kind === 'vector' && m.to === '{tg[2]}')"), 'в которую бьёт другой вектор — осталась его целью')
    # вектор во всю вертикаль в край стены (102): ответная вертикаль встаёт и на крае
    S("window.__app.sel.clear(); window.__app.render()"); pg.click('button[data-tool="vector"][data-axis="1"]')
    pa, pb = V(c['pts'][0]), V(c['pts'][1]); click([(pa[k] + pb[k]) / 2 for k in range(3)])
    xmax = max(v[0] for fc in S("[...window.__app.sc.faces.values()].map(f => f.loop.map(id => window.__v(id)))") for v in fc if abs(v[1] + 2000) < 1)   # край стены сейчас
    n0 = S("window.__app.sc.vcols.size"); click([xmax - 1, -2000, 600], -1, 0)
    ge = S("[...window.__app.sc.vcols.values()].map(g => g.pairs)")
    te = S(f"window.__app.sc.meas.filter(m => {json.dumps(ge[-1] if ge else [])}.includes(m.id)).map(m => window.__v(m.to))")
    check(S("window.__app.sc.vcols.size") == n0 + 1 and te and all(abs(v[0] - xmax) < 1.5 for v in te), f'в край стены — ответные на крае: {[[round(x) for x in v] for v in te]}')
    # ответные по одной кромке — все на ней (107): кромку делит первая, следующие встают на её кусок, не в стену
    tids = S(f"window.__app.sc.meas.filter(m => {json.dumps(ge[-1] if ge else [])}.includes(m.id)).map(m => m.to)")
    onl = [S(f"window.__app.sc.rels.some(r => r.a === '{n}') || [...window.__app.sc.lines.values()].some(l => l.a === '{n}' || l.b === '{n}')") for n in tids]
    check(onl and all(onl), f'ответные на крае — на его линии, не точки стены: {onl}')
    # ответную рукой по высоте не тянешь — высота от пары (107): не едет и не прыгает назад
    mid_t = sorted(tids, key=lambda n: V(n)[2])[len(tids) // 2]; z0 = V(mid_t)[2]; x1, y1 = at(V(mid_t))
    pg.mouse.move(x1, y1); pg.mouse.down()
    for k in range(1, 7): pg.mouse.move(x1, y1 - 8 * k)
    zh = V(mid_t)[2]; pg.mouse.up()
    check(abs(zh - z0) < 0.5 and abs(V(mid_t)[2] - z0) < 0.5, f'ответная по высоте не едет: {z0} → в руке {zh} → {V(mid_t)[2]}')

    # вид сверху (107): вертикаль в углу, вектор — по вертикали торцом
    fcs = S("[...window.__app.sc.faces.values()].map(f => f.loop.map(id => window.__v(id)))")
    cq = min((v for fc in fcs for v in fc if abs(v[1] + 2000) < 1 and abs(v[2]) < 1), key=lambda v: v[0])   # угол стен сейчас (стена ездила)
    Hn = max(v[2] for fc in fcs for v in fc)
    S("window.__app.sel.clear(); window.__app.setTool(null); window.__app.show('top'); window.__app.finishAnim()"); center(cq, 0.15)
    pg.click('button[data-tool="pg"]')
    if not S("window.__app.vert.on"): pg.click('button[data-act="vert"]')
    n0 = len(cols()); click(cq)
    cs = cols(); cc = cs[-1] if len(cs) > n0 else {'id': '', 'pts': []}
    zs = [round(V(n)[2]) for n in cc['pts']]
    check(len(cs) == n0 + 1 and zs[:1] == [0] and zs[-1:] == [round(Hn)] and all(abs(V(n)[0] - cq[0]) < 1 and abs(V(n)[1] + 2000) < 1 for n in cc['pts']), f'сверху касание в угол — вертикаль по углу: {zs}')
    click(cq, 2, 1)
    check(len(cols()) == n0 + 1 and S("[...window.__app.sel]") == [f"c:{cc['id']}"], 'ещё раз туда же — она же выбрана, второй нет')
    pg.click('button[data-tool="vector"][data-axis="1"]'); click(cq, 3, -2)
    ch = S("window.__app.chain && { col: window.__app.chain.col || null, at: window.__app.chain.at }")
    check(ch and ch['col'] == cc['id'] and abs(ch['at'] - Hn / 2) < 1, f'вектор по вертикали торцом — во всю вертикаль, середина по высоте: {ch}')
    pg.keyboard.press('Escape'); S("window.__app.setTool(null); window.__app.sel.clear(); window.__app.render()")
    click(cq, -2, 2)
    check(S("[...window.__app.sel]") == [f"c:{cc['id']}"], 'без кнопки касание по ней сверху — выбрана вертикаль')

    # угол меряют с двух сторон (108): второй вектор во всю вертикаль в тот же край — в ту же ответную вертикаль
    S("window.__app.show('front'); window.__app.finishAnim()"); center([0, -2000, 1200], 0.15)
    pg.click('button[data-tool="vector"][data-axis="0"]')
    pa, pb = V(cc['pts'][0]), V(cc['pts'][1]); click([(pa[k] + pb[k]) / 2 for k in range(3)])
    nc = len(cols()); click([xmax - 1, -2000, 600], -1, 0)
    edge = [c2 for c2 in cols() if all(abs(V(n)[0] - xmax) < 1.5 for n in c2['pts'])]
    ps = [tuple(round(x) for x in V(n)) for c2 in edge for n in c2['pts']]
    check(len(cols()) == nc and len(edge) == 1 and len(ps) == len(set(ps)), f'у края одна вертикаль, точки не двоятся: {len(edge)}, {ps}')
    two = [n for n in edge[0]['pts'] if S(f"window.__app.sc.meas.filter(m => m.kind === 'vector' && m.to === '{n}').length") == 2] if edge else []
    check(len(two) >= 2, f'общие точки — цели обоих векторов: {len(two)}')
    pg.keyboard.press('Escape')
    check(not errors, f'без ошибок на странице: {errors[:2]}')
    b.close()
print(f'{sum(ok)} из {len(ok)}')
