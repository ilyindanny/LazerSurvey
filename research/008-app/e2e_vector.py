"""Инструмент «Вектор» (этап 5, решения 001, 003, 019, 078–080). Сервер на 5173, затем python3 e2e_vector.py [папка].
Образмерка: три стрелки вектора (088) — нажатая стрелка и есть ось цели; касание по точке (источник), касание по цели;
вектор сразу выбран, курсор — в его длине, без длины серым расстояние по чертежу («поле»); Enter — пересчёт: цель встаёт
по длине. В меню вектора ось переключается — горит другая стрелка; «задаёт» снимается — вектор проверяет, видно
расхождение; второй вектор в ту же ось — проверка, галочки нет, пока держит первый; у точки цели ось «по вектору»;
стрелка выбирается касанием; «Убрать вектор» — уходит вектор и его пустые концы (091); длина, набранная до цели,
откладывает цель от источника. Конец только что поставленного вектора — прицел: повёл — цель встала заново, пустая
прежняя ушла. На плане
гнутая стена, срезанная плоскостью точки, — линия: цель прилипает к её поверхности на высоте источника."""
import sys, json, math
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_vector.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = None; errors = []
    S = lambda js: pg.evaluate(js)
    def fresh():
        # чистый лист — в новом окружении браузера, со своим пустым хранилищем: стирать базу из страницы, которая сама её
        # держит открытой, и тут же перезагружать — ненадёжно (старый чертёж мог остаться)
        global pg
        if pg: pg.context.close()
        pg = b.new_page(viewport={'width': 1366, 'height': 900}); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app'); S(INSTALL)
    fresh()
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    node_at = lambda q: S(f"[...window.__app.sc.nodes.keys()].find(id => Math.hypot(...window.__v(id).map((v, k) => v - {json.dumps(q)}[k])) < 0.6) || null")
    v_of = lambda nid: S(f"window.__v('{nid}')")
    vecs = lambda: S("window.__app.sc.meas.filter(m => m.kind === 'vector')")
    menu = lambda: S("document.querySelector('#menu').innerText")
    VEC1 = 'button[data-tool="vector"][data-axis="1"]'                        # зелёная стрелка

    # три стены на плане: фронт — 2000 вглубь, от −1500 до 1500
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0], [1500, 0, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    L, R, RB = node_at([-1500, -2000, 0]), node_at([1500, -2000, 0]), node_at([1500, 0, 0])
    check(L and R and RB, f'стены нарисованы: {L} {R} {RB}')

    # образмерка: инструменты — её («Вектор»), архитектуры не видно
    pg.click('button[data-act="arch"]')
    tools = S("[...document.querySelectorAll('#top button[data-tool]')].map(b => b.dataset.tool)")
    check(tools == ['pb', 'pg', 'ph', 'vector', 'vector', 'vector'], f'в образмерке инструменты — три точки и три стрелки: {tools}')
    axes = S("[...document.querySelectorAll('#top button.arrb')].map(b => b.dataset.axis)")
    check(axes == ['0', '1', '2'], f'стрелки — синяя, зелёная, высота: {axes}')
    pg.click(VEC1)
    check(S("window.__app.tool") == 'vector' and S("window.__app.vecAxis") == 1 and S("document.querySelector('#top button.arrb.on')?.dataset.axis") == '1', 'нажата зелёная стрелка — горит она')
    pg.click('button[data-tool="vector"][data-axis="2"]')
    check(S("window.__app.tool") == 'vector' and S("window.__app.vecAxis") == 2, 'другая стрелка — инструмент тот же, ось другая (не отжат)')
    pg.click(VEC1)
    check('откуда прострел' in menu(), 'подсказка: касание по точке — откуда прострел')
    click([0, -1000, 0])                                                       # мимо точек — не начало
    check(not S("window.__app.chain") and 'начинается от точки' in menu(), 'касание не по точке — вектор не начат, сказано почему')

    # от левого угла фронта к правому: вдоль — зелёная ось; сразу выбран, курсор в длине
    click([-1500, -2000, 0]); check(S("window.__app.chain?.node") == L, 'касание по точке — источник')
    x, y = at([1500, -2000, 0]); pg.mouse.move(x - 30, y); pg.mouse.move(x, y)
    check(S("window.__app.snap?.node") == R, 'резинка тянется к цели')
    check(S("window.__app.vectorTouch()"), 'прицел на точке — конец заполненной точкой (089)')
    x2, y2 = at([0, -1000, 0]); pg.mouse.move(x2, y2)
    check(not S("window.__app.vectorTouch()"), 'посреди комнаты, в воздухе — только кольцо')
    pg.mouse.move(x - 30, y); pg.mouse.move(x, y)
    pg.screenshot(path=f'{OUT}/vector_rubber.png')
    pg.mouse.click(x, y)
    vs = vecs(); v1 = vs[0]['id'] if vs else None
    check(len(vs) == 1 and vs[0]['from'] == L and vs[0]['to'] == R and vs[0]['length'] is None, f'вектор поставлен, без длины: {vs}')
    check(vs and vs[0]['axis'] == 1, 'ось вектора — нажатая стрелка (зелёная)')
    check(S("[...window.__app.sel]") == [f'v:{v1}'] and S("window.__app.edit.key") == 'vlen', 'сразу выбран, курсор калькулятора — в длине')
    check('Вектор — ждёт длину' in menu(), 'в меню: вектор ждёт длину')
    fl = S("(() => { const b = document.querySelector('button.fld[data-key=\"vlen\"]'); return b ? [b.classList.contains('field'), b.innerText] : null; })()")
    check(fl and fl[0] and '3 000' in fl[1].replace('\u00a0', ' ').replace('\u202f', ' ') or (fl and fl[0] and '3000' in fl[1]), f'без длины в поле серым — расстояние по чертежу: {fl}')
    shot0 = S("window.__app.vectorsDraw().map(v => [v.length, Math.round(v.actual)])")
    check(shot0 == [[None, 3000]], f'на чертеже у вектора без длины — то же расстояние: {shot0}')
    pg.keyboard.type('3200'); pg.keyboard.press('Enter')
    check(abs(v_of(R)[0] - 1700) < 0.5 and abs(v_of(R)[1] + 2000) < 0.5, f'Enter — пересчёт: цель на 3200 от источника вдоль: {v_of(R)}')
    check(abs(v_of(RB)[0] - 1700) < 0.5, f'правая стена переехала с углом: {v_of(RB)}')
    check(abs(v_of(L)[0] + 1500) < 0.5, 'источник стоит')
    check(S("window.__app.edit.key") == 'vlen' and not S("window.__app.edit.typed") and S("(() => { const b = document.querySelector('button[data-act=\"vaxis\"][data-axis=\"1\"]'); return b.classList.contains('on') && !b.classList.contains('chk'); })()") and 'проверка' not in menu(), 'Enter записал, курсор остался в длине (виден всегда, 121); вектор задаёт (зелёная — сплошной рамкой)')
    pg.screenshot(path=f'{OUT}/vector_set.png')

    # ось — кнопками; синяя и обратно (правая точка — одна и та же длина 3200: по синей она так же на месте)
    pg.click('button[data-act="vaxis"][data-axis="0"]')
    check(vecs()[0]['axis'] == 0 and S("window.__app.vecAxis") == 0 and S("document.querySelector('#top button.arrb.on')?.dataset.axis") == '0', f'кнопка «синий» — вектор даёт синюю ось, горит синяя стрелка: {vecs()[0]["axis"]} {S("window.__app.vecAxis")} {S("window.__app.tool")} {S("document.querySelector(\'#top button.arrb.on\')?.dataset.axis")}')
    pg.click('button[data-act="vaxis"][data-axis="2"]'); check(vecs()[0]['axis'] == 2, 'кнопка «высота» — вектор даёт высоту')
    pg.click('button[data-act="vaxis"][data-axis="1"]'); check(vecs()[0]['axis'] == 1 and abs(v_of(R)[0] - 1700) < 0.5, 'и обратно — зелёную, цель на месте')

    # своя ось ещё раз — отпустил: проверка, жирный пунктир, расхождение видно; ещё раз — снова задаёт (089)
    ax = lambda a: S(f"document.querySelector('button[data-act=\"vaxis\"][data-axis=\"{a}\"]').className")
    check(not S("!!document.querySelector('button[data-act=\"vset\"]')") and 'on' in ax(1) and 'chk' not in ax(1), 'строки «задаёт» нет; своя ось — сплошной рамкой (задаёт)')
    pg.click('button[data-act="vaxis"][data-axis="1"]')
    check(vecs()[0].get('setter') is False and 'Вектор — проверка' in menu() and 'расхождение 0' in menu() and 'chk' in ax(1), f'своя ось ещё раз — проверка, пунктиром, с расхождением: {ax(1)}')
    pg.click('button[data-act="vaxis"][data-axis="1"]'); check(vecs()[0].get('setter') is True and 'chk' not in ax(1), 'ещё раз — снова задаёт')

    # у точки цели зелёная ось — «по вектору»; касание выбирает вектор
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')                # инструмент отжат, выбор снят
    S(f"window.__app.sel = new Set(['n:{R}']); window.__app.render()")       # на плане над ней верх стены — берём низ
    check(S("!!document.querySelector('button[data-act=\"selvec\"]')") and 'по вектору' in menu(), 'у точки цели ось — «по вектору»')
    check(S("!document.querySelector('button.fld[data-key=\"m1\"]')"), 'числа этой оси в точке не вводятся — их даёт вектор')
    pg.click('button[data-act="selvec"]'); check(S("[...window.__app.sel]") == [f'v:{v1}'], 'касание по «по вектору» выбирает вектор')

    # касание по стрелке выбирает вектор
    S("window.__app.sel.clear(); window.__app.render()")
    click([100, -2000, 0])
    check(S("[...window.__app.sel]") == [f'v:{v1}'], f'касание по стрелке — вектор выбран: {S("[...window.__app.sel]")}')

    # второй вектор в ту же ось той же точки — проверка, с расхождением
    pg.click(VEC1); click([-1500, -2000, 0]); click([1700, -2000, 0])
    v2 = [v for v in vecs() if v['id'] != v1][0]['id']
    pg.keyboard.type('3205'); pg.keyboard.press('Enter')
    check('Вектор — проверка' in menu() and 'расхождение +5' in menu(), f'второй вектор в ту же ось — проверка, расхождение +5: {menu()[-160:]}')
    check('chk' in ax(1) and 'dim' not in ax(1) and 'dim' not in ax(0), f'второй в ту же ось — его зелёная пунктиром (проверяет), синяя яркая: {ax(1)} / {ax(0)}')
    pg.screenshot(path=f'{OUT}/vector_check.png')
    pg.click('button[data-act="vaxis"][data-axis="1"]')
    check(S(f"window.__app.sc.meas.find(m => m.id === '{v2}').setter") is not True and 'держит другой' in menu(), 'взять ось, которую держит первый, нельзя — сказано')
    check(abs(v_of(R)[0] - 1700) < 0.5, 'проверка цель не двигает')

    # «Убрать вектор» — уходит только он; Ctrl+Z — вернуть
    n0 = S("window.__app.sc.nodes.size")
    pg.click('button[data-act="vdel"]')
    check(len(vecs()) == 1 and S("window.__app.sc.nodes.size") == n0, '«Убрать вектор» — ушёл только вектор, точки стоят')
    pg.keyboard.press('Control+z'); check(len(vecs()) == 2, 'Ctrl+Z вернул вектор')

    # длина до цели: откладывает цель от источника — на стене встаёт точка
    pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
    if not S("window.__app.tool"): pg.click(VEC1)
    click([-1500, -2000, 0]); pg.keyboard.type('600')
    x, y = at([0, -2000, 0]); pg.mouse.move(x - 20, y); pg.mouse.move(x, y); pg.mouse.click(x, y)
    v3 = [v for v in vecs() if v['id'] not in (v1, v2)]
    t = v3[0]['to'] if v3 else None
    check(v3 and v3[0]['length'] == 600 and t and abs(math.dist(v_of(t), v_of(L)) - 600) < 0.5, f'набранная длина отложила цель от источника: {v3}, {v_of(t) if t else None}')
    on_wall = S(f"[...window.__app.sc.faces.values()].some(f => f.loop.includes('{t}') || f.inner.includes('{t}'))") if t else False
    check(on_wall, 'цель встала на стену (точка стены)')
    pg.screenshot(path=f'{OUT}/vector_three.png')

    # три вектора нарисованы: проверка — пунктиром; длины у середины
    shot = S("(() => { const a = window.__app; return a.vectorsDraw().map(v => [v.axis, v.setter, v.length]); })()")
    check(len(shot) == 3 and [s[1] for s in shot].count(False) == 1, f'рисуются три вектора, один — проверка: {shot}')

    # конец только что поставленного вектора — прицел: повёл — цель встала заново, прежняя пустая точка ушла (052)
    pg.keyboard.press('Escape'); S("window.__app.sel.clear(); window.__app.render()")
    if not S("window.__app.tool"): pg.click(VEC1)
    click([-1500, -2000, 0]); x, y = at([300, -2000, 0]); pg.mouse.move(x - 20, y); pg.mouse.click(x, y)
    v4 = [v for v in vecs() if v['id'] not in (v1, v2, v3[0]['id'] if v3 else '')][0]; t4 = v4['to']
    check(S("!!window.__app.vectorEnd()"), 'у конца нового вектора — прицел (кольцо)')
    a, z = at([300, -2000, 0]), at([800, -2000, 0])
    pg.mouse.move(a[0], a[1]); pg.mouse.down(); pg.mouse.move(a[0] + 40, a[1], steps=3); pg.mouse.move(z[0], z[1], steps=4); pg.mouse.up()
    v4b = [v for v in vecs() if v['id'] == v4['id']][0]
    check(v4b['to'] != t4 and abs(v_of(v4b['to'])[0] - 800) < 0.5, f'повёл конец — цель встала заново: {v_of(v4b["to"])}')
    check(not S(f"window.__app.sc.nodes.has('{t4}')"), 'прежняя цель была пустой — ушла')
    check(S("[...window.__app.sel]") == [f"v:{v4['id']}"] and len(vecs()) == 4, 'вектор тот же, выбран; новых нет')

    # «Убрать вектор» (091): его пустая цель (ничего своего) уходит с ним; Ctrl+Z — обе вернулись
    pg.click('button[data-act="vdel"]'); t5 = v4b['to']
    check(not S(f"window.__app.sc.nodes.has('{t5}')") and len(vecs()) == 3, '«Убрать вектор» — его пустая цель ушла с ним')
    pg.keyboard.press('Control+z'); check(S(f"window.__app.sc.nodes.has('{t5}')") and len(vecs()) == 4, 'Ctrl+Z — вектор и цель вернулись')
    # «Удалить» у выбранного вектора — то же самое (095): пустые концы уходят с ним
    S(f"window.__app.sel = new Set(['v:{v4['id']}']); window.__app.render()"); pg.click('button[data-act="delete"]')
    check(not S(f"window.__app.sc.nodes.has('{t5}')") and len(vecs()) == 3, '«Удалить» у вектора — пустая цель ушла с ним')
    pg.keyboard.press('Control+z'); check(S(f"window.__app.sc.nodes.has('{t5}')") and len(vecs()) == 4, 'Ctrl+Z — вернулись')
    pg.keyboard.press('Control+Shift+z'); pg.keyboard.press('Escape')
    corner = S(f"window.__app.sc.nodes.has('{L}')")
    S(f"window.__app.sel = new Set(['n:{RB}']); window.__app.render()"); pg.click('button[data-act="delete"]') if S("!document.querySelector('button[data-act=\"delete\"]').disabled") else None
    check(corner and S(f"window.__app.sc.nodes.has('{RB}')"), 'угол стены в образмерке не удаляется — только его замеры')

    # гнутая стена на плане: вектор от точки на высоте 1000 — цель на поверхности стены на той же высоте
    fresh()
    pg.click('button[data-tool="wall"]'); center([0, -1000, 0], 0.15)
    for q in ([-1500, 0, 0], [-1500, -2000, 0], [1500, -2000, 0], [1500, 0, 0]): click(q)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    H = S("(() => { const a = window.__app; return Math.max(...[...a.sc.nodes.keys()].map(id => window.__v(id)[2])); })()")
    TR = node_at([1500, -2000, H]); L0, B0 = node_at([-1500, -2000, 0]), node_at([-1500, 0, 0])
    toS = "(q) => { const f = window.__app.frame(); return [0,1,2].map(k => f.origin[k] + q[0]*f.x[k] + q[1]*f.y[k] + q[2]*f.z[k]); }"
    S(f"(() => {{ const a = window.__app, toS = {toS}; a.change(() => {{ a.sc.moveNode('{TR}', toS([1500, -2300, {H}]));"
      f" const lf = [...a.sc.faces.values()].find(f => f.loop.includes('{L0}') && f.loop.includes('{B0}')); a.sc.pointOnFaceAt(lf.id, toS([-1500, -1000, 1000])); }}); }})()")
    SRC = node_at([-1500, -1000, 1000]); check(SRC, f'точка на левой стене на высоте 1000: {SRC}')
    front = S(f"[...window.__app.sc.faces.values()].find(f => f.loop.includes('{TR}')).id")
    pg.click('button[data-act="arch"]'); pg.click(VEC1)
    click([-1500, -1000, 1000]); check(S("window.__app.chain?.node") == SRC, 'источник — точка на стене на высоте 1000')
    # стена у правого края отклонена: на высоте 1000 её срез идёт наискось; курсор — у среза
    y_at = -2000 - 300 * 1000 / H * (1000 + 1500) / 3000                # оценка: срез между низом и отклонённым верхом
    x, y = at([1000, y_at, 1000]); pg.mouse.move(x - 15, y); pg.mouse.move(x, y)
    sn = S("(() => { const s = window.__app.snap; return s ? { kind: s.kind, faces: s.faces, q: s.q } : null; })()")
    check(sn and sn['kind'] == 'face' and sn['faces'] == [front] and abs(sn['q'][2] - 1000) < 0.5, f'у гнутой стены — прилипает к ней на высоте 1000 (подсветка среза): {sn}')
    check(S("(window.__app.snap?.hl ?? []).some(h => h.kind === 'on')"), 'срез стены подсвечен — «прилипнет к стене»')
    pg.screenshot(path=f'{OUT}/vector_bent.png')
    pg.mouse.click(x, y)
    vt = vecs()[-1]['to'] if vecs() else None
    check(vt and S(f"window.__app.sc.faces.get('{front}').inner.includes('{vt}')") and abs(v_of(vt)[2] - 1000) < 0.5, f'цель — точка гнутой стены на высоте 1000: {v_of(vt) if vt else None}')

    # 3D (091, 092): цель вектора тянешь по стене — липнет к горизонту источника (лазер в другом конце)
    fresh()
    ids = S("""(() => { const a = window.__app; let r = {}; a.change(() => { const s = a.sc;
      const R = s.room([[1500, -1800], [4000, -1800], [4000, 1800], [1500, 1800]], 2700, { closed: false, floor: false, ceiling: false });
      const src = s.pointOnFace(R.walls[0], 1200, 1300), tgt = s.pointOnFace(R.walls[1], 1800, 1800); s.vector(src, tgt, 1, null); r = { src, tgt }; }); return r; })()""")
    S("window.__app.arch = false; window.__app.go3d(); window.__app.finishAnim(); window.__app.cam.yaw = -0.35; window.__app.cam.pitch = 0.25; window.__app.render()")
    def scr3(q): return S(f"""(() => {{ const a = window.__app, f = a.frame(), q = {json.dumps(q)}, r = [0,1,2].map(k => q[k] - f.origin[k]);
      const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return window.__scr([d(r, f.x), d(r, f.y), d(r, f.z)]); }})()""")
    t0 = S(f"window.__app.sc.p('{ids['tgt']}')"); hs = S(f"window.__app.sc.p('{ids['src']}')")[2]
    a0, a1 = scr3(t0), scr3([t0[0], t0[1] + 200, hs + 25])
    # на Маке шаг изредка не проходит (цель стоит), здесь не повторяется: при отказе — что было под пальцем и что делал жест
    why = {'точек': S("window.__app.sc.nodes.size"), 'под пальцем': S(f"window.__app.slideAt({a0[0]}, {a0[1]})"), 'цель': ids['tgt'],
           'элемент': S(f"(() => {{ const e = document.elementFromPoint({a0[0]}, {a0[1]}); return e ? e.tagName + '#' + e.id : null; }})()")}
    S("window.__moves = 0; window.__app.canvas.addEventListener('pointermove', () => window.__moves++)")
    pg.mouse.move(a0[0], a0[1]); pg.mouse.down(); why['жест'] = S("window.__app.input.gesture?.kind ?? null")
    for k in range(1, 9): pg.mouse.move(a0[0] + (a1[0] - a0[0]) * k / 8, a0[1] + (a1[1] - a0[1]) * k / 8)
    why['после движения'] = S("(() => { const g = window.__app.input.gesture; return g ? { kind: g.kind, moved: g.moved, held: g.held ?? null } : null; })()")
    why['движений'] = S("window.__moves"); why['до отпускания'] = S(f"window.__app.sc.p('{ids['tgt']}')")
    lit = S("(() => { const s = window.__app.snap; return !!s && (s.horizon || []).length > 0 && (s.beams || []).length > 0; })()")
    pg.mouse.up(); t1 = S(f"window.__app.sc.p('{ids['tgt']}')")
    good = lit and abs(t1[2] - hs) < 1e-6 and abs(t1[0] - t0[0]) < 1e-6
    check(good, f'цель тянешь по стене — видно горизонт и точки осей источника, липнет к горизонту: {t1}' + ('' if good else f' {why} подсветка {lit}'))

    # не дотягивается, и мешают числа (088): вектор красный, в сообщении сказано
    red = S("""(() => { const a = window.__app; let id = '';
      a.recount(() => { const s = a.sc, P = s.node([5000, 5000, 500]), Q = s.node([5100, 5300, 500]);
        s.coord(P, 1, 5000); s.coord(P, 2, 500); s.coord(Q, 1, 5300); s.coord(Q, 2, 500); id = s.vector(P, Q, 0, 100); });
      const v = a.vectorsDraw().find(x => x.id === id); return [v && v.bad, a.notice]; })()""")
    check(red[0] and 'не дотягивается' in red[1], f'не дотянулся из-за чисел — вектор красный, сказано: {red}')
    check(not errors, f'ошибок на странице нет: {errors[:2]}')
    b.close()
print(f'{sum(ok)}/{len(ok)}')
