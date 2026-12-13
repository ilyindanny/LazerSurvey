"""Порядок полей (решение 033, scene.json): первое поле — отдельная ячейка, не шапка; направление сверху вниз или снизу вверх;
Enter в шапку не заходит и из шапки, выбранной самим, не уводит; то же для колонки векторов. Настройки меняются без правки кода."""
import sys
from playwright.sync_api import sync_playwright
url = sys.argv[1]; ok = True
def check(n, c, i=''):
    global ok; ok &= bool(c); print(('OK   ' if c else 'FAIL ') + n + (f'  [{i}]' if i and not c else ''))
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1400, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); pg.wait_for_timeout(800)
    S = lambda js: pg.evaluate('() => { const a = window.__app; return ' + js + ' }')
    key = lambda k: (pg.keyboard.press(k), pg.wait_for_timeout(60))
    typ = lambda v: [key(ch) for ch in v]
    F = lambda: S('(() => { const f = a.focus; if (!f) return null; return f.kind === "cell" ? [f.cell.point, f.cell.axis] : f.kind === "header" ? ["H", f.axis] : f.kind === "vgroup" ? ["G"] : f.kind === "vlen" ? ["V", f.vector] : [f.kind] })()')
    cfg = lambda **kw: pg.evaluate('(kw) => Object.assign(window.__app.fields, kw)', kw)
    pg.evaluate('''() => { const a = window.__app; a.mutate(() => {
      a.doc.addWall([{x:2400,y:1500},{x:0,y:1500},{x:0,y:0},{x:2400,y:0}]);
      a.doc.setLaser({x:1200,y:700,theta:0});
      a.doc.setSlot(0, 130); a.doc.setSlot(1, 900); a.doc.setSlot(2, 2000);
      a.doc.addPanelVertical({x:0,y:700}, 'both'); });
      a.setArch(false); a.clearSel(); a.fitPlan(); a.refresh(); }''')
    mid_ = S('a.doc.markers[0].id'); bot, mid, top = S('a.doc.markers[0].pointIds')
    sel = lambda: (pg.evaluate(f'() => {{ const a = window.__app; a.clearSel(); a.selectMarker("{mid_}"); a.refresh(); }}'), pg.wait_for_timeout(80))
    check('настройки по умолчанию: сверху вниз, в шапку не заходим', S('[a.fields.order, a.fields.enterIntoHeader, a.fields.startInHeader, a.fields.enterFromHeader]') == ['topDown', False, False, False])
    sel(); check('у вертикали есть шапка «Вся вертикаль»', S('!!a.doc.markers[0].lineId') and 'Вся вертикаль' in pg.inner_text('#props'))
    check('выбрал вертикаль — курсор в верхней отдельной ячейке, не в шапке', F() == [top, 'b'], F())
    cfg(order='bottomUp'); sel()
    check('снизу вверх — курсор в нижней отдельной ячейке', F() == [bot, 'b'], F())
    seq = []
    for v in ['11', '12', '13']: typ(v); key('Enter'); seq.append(F())
    check('снизу вверх: Enter идёт вверх по синей, потом нижняя зелёная', seq == [[mid, 'b'], [top, 'b'], [bot, 'g']], seq)
    # шапка: выбрал сам, ввёл, Enter — остаётся в шапке
    pg.evaluate(f'() => {{ const a = window.__app; a.goField({{kind:"header", marker:"{mid_}", axis:"g"}}); }}')
    typ('700'); key('Enter')
    check('Enter в шапке записывает и оставляет курсор в шапке', F() == ['H', 'g'] and S(f'a.doc.model.lines.get(a.doc.markers[0].lineId).value') in (700, -700), [F(), S('a.doc.model.lines.get(a.doc.markers[0].lineId).value')])
    check('из шапки — без надписи «пройдены»', 'пройдены' not in S('a.notice'))
    # Enter из последней отдельной ячейки колонки в шапку следующей колонки не заходит
    cfg(order='topDown'); pg.evaluate(f'() => {{ const a = window.__app; a.goField({{kind:"cell", cell:{{point:"{bot}", axis:"b"}}}}); }}')
    key('Enter'); check('из низа синей колонки Enter идёт в верх зелёной, мимо шапки', F() == [top, 'g'], F())
    # векторы: колонка от вертикали к правой стене
    pg.evaluate(f'() => {{ const a = window.__app; a.mutate(() => a.doc.addVectorFrom("{mid_}", {{at:{{x:2400,y:700}}}}, "b", 1)); }}')
    g = S('[...a.doc.model.vectors.values()][0].group ?? [...a.doc.model.vectors.values()][0].id')
    vs = S(f'a.doc.groupVectors("{g}").map(v => v.id)')  # снизу вверх
    check('колонка из трёх векторов', len(vs) == 3, vs)
    selv = lambda: (pg.evaluate(f'() => {{ const a = window.__app; a.clearSel(); a.selectVector("{g}"); a.refresh(); }}'), pg.wait_for_timeout(80))
    selv(); check('выбрал колонку векторов — курсор в верхней длине, не в «вся колонка»', F() == ['V', vs[2]], F())
    seq = []
    for v in ['501', '502', '503']: typ(v); key('Enter'); seq.append(F())
    check('Enter вниз по длинам; в конце остаётся; в «вся колонка» не заходит', seq == [['V', vs[1]], ['V', vs[0]], ['V', vs[0]]], seq)
    cfg(order='bottomUp'); selv()
    check('снизу вверх — курсор в нижней длине', F() == ['V', vs[0]], F())
    pg.evaluate(f'() => {{ const a = window.__app; a.goField({{kind:"vgroup", group:"{g}"}}); }}')
    typ('600'); key('Enter')
    check('«вся колонка»: Enter записывает всем и остаётся', F() == ['G'] and S(f'a.doc.groupVectors("{g}").every(v => v.length === 600)'), F())
    # настройки «по-другому» работают без правки кода
    cfg(order='topDown', enterIntoHeader=True, enterFromHeader=True)
    pg.evaluate(f'() => {{ const a = window.__app; a.clearSel(); a.selectMarker("{mid_}"); a.goField({{kind:"cell", cell:{{point:"{bot}", axis:"b"}}}}); }}')
    key('Enter'); r1 = F(); key('Enter'); r2 = F()
    check('enterIntoHeader + enterFromHeader: низ синей → шапка зелёной → верх зелёной', [r1, r2] == [['H', 'g'], [top, 'g']], [r1, r2])
    cfg(startInHeader=True); sel()
    check('startInHeader: выбрал вертикаль — курсор в шапке', F() == ['H', 'b'], F())
    selv(); check('startInHeader: выбрал колонку векторов — курсор в «вся колонка»', F() == ['G'], F())
    check('ошибок на странице нет', not errs, errs)
    b.close()
print('\nИТОГ: всё прошло' if ok else '\nИТОГ: есть сбои'); sys.exit(0 if ok else 1)
