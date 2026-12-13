"""Поля и вертикали (решение 031): вертикаль свёрнута в один значок, выбранная раскрыта стопкой; касание по стопке — точка;
стрелки и Tab ходят по полям меню; Enter — только внутри значка, по колонке сверху вниз, по запрошенным; дальше некуда — остаётся."""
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
    scr = lambda wx, wy: S(f'(() => {{ const s = a.toScreen({{x:{wx}, y:{wy}}}); return [s.x, s.y] }})()')
    key = lambda k: (pg.keyboard.press(k), pg.wait_for_timeout(70))
    F = lambda: S('(() => { const f = a.focus; if (!f) return null; return f.kind === "cell" ? [f.cell.point, f.cell.axis] : f.kind === "header" ? ["H", f.axis] : f.kind === "slot" ? ["S", f.index] : [f.kind] })()')
    pg.evaluate('''() => { const a = window.__app; a.mutate(() => {
      a.doc.addWall([{x:0,y:1500},{x:0,y:0},{x:2400,y:0},{x:2400,y:1500}]);
      a.doc.setLaser({x:1200,y:700,theta:0});
      a.doc.setSlot(0, 130); a.doc.setSlot(1, 900); a.doc.setSlot(2, 2000);
      a.doc.addPanelVertical({x:600,y:0}, 'both');
      a.doc.addPointMarker({x:1800,y:0}, 'blue'); });
      a.setArch(false); a.tool = 'select'; a.clearSel(); a.fitPlan(); a.refresh(); }''')
    pg.wait_for_timeout(200)
    vid = S('a.doc.markers[0].id'); top, mid, bot = S('[...a.doc.markers[0].pointIds].reverse()')
    single = S('a.doc.markers[1].pointIds[0]')
    check('вертикаль из трёх точек', S('a.doc.markers[0].pointIds.length') == 3)
    check('без выделения вертикаль свёрнута в один значок', S(f'a.expanded(a.doc.markers[0])') is False and len(S('a.stackYs(a.doc.markers[0])')) == 1)
    vx, vy = scr(600, 0)
    pg.screenshot(path='research/004-ui-order/nav_collapsed.png', clip={'x': vx - 120, 'y': vy - 90, 'width': 900, 'height': 180})
    # первое касание — меню вертикали, стопка раскрыта, курсор в верхней синей
    pg.mouse.click(vx, vy); pg.wait_for_timeout(200)
    check('первое касание выделяет вертикаль и раскрывает стопку', S('a.selected') == vid and len(S('a.stackYs(a.doc.markers[0])')) == 3)
    check('курсор — в верхней синей (колонка сверху вниз)', F() == [top, 'b'], F())
    pg.screenshot(path='research/004-ui-order/nav_expanded.png', clip={'x': vx - 120, 'y': vy - 90, 'width': 900, 'height': 180})
    # Enter: по синей колонке вниз, потом по зелёной, дальше — остаётся
    seq = []
    for v in ['101', '102', '103', '201', '202', '203']:
        for ch in v: key(ch)
        key('Enter'); seq.append(F())
    check('Enter идёт вниз по синей колонке, потом по зелёной', seq[:5] == [[mid, 'b'], [bot, 'b'], [top, 'g'], [mid, 'g'], [bot, 'g']], seq)
    check('в конце колонки Enter остаётся на месте и не уходит к другой точке', seq[5] == [bot, 'g'] and S('a.selected') == vid, seq[5])
    check('объяснение, что запросы вертикали пройдены', 'вертикали пройдены' in S('a.notice'), S('a.notice'))
    vals = S(f'[["{top}","b"],["{mid}","b"],["{bot}","b"],["{top}","g"],["{mid}","g"],["{bot}","g"]].map(([p,x]) => Math.abs(a.doc.model.authored(p,x)))')
    check('все шесть чисел записаны по своим местам', vals == [101, 102, 103, 201, 202, 203], vals)
    check('одиночная точка не тронута', S(f'a.doc.model.authored("{single}","b")') is None)
    # стрелки
    pg.evaluate(f'() => {{ const a = window.__app; a.goField({{kind:"cell", cell:{{point:"{top}", axis:"b"}}}}); }}')
    key('ArrowRight'); r1 = F(); key('ArrowDown'); r2 = F(); key('ArrowRight'); r3 = F(); key('ArrowRight'); r4 = F()
    check('стрелки: вправо, вниз, вправо — соседние поля', [r1, r2, r3] == [[top, 'g'], [mid, 'g'], [mid, 'h']], [r1, r2, r3])
    check('у края стрелка оставляет поле на месте', r4 == [mid, 'h'], r4)
    key('ArrowLeft'); key('ArrowLeft'); key('ArrowDown'); r5 = F()
    check('влево-влево-вниз — нижняя синяя', r5 == [bot, 'b'], r5)
    for ch in '555': key(ch)
    key('ArrowUp'); r6 = F()
    check('уход стрелкой записывает набранное', abs(S(f'a.doc.model.authored("{bot}","b")')) == 555 and r6 == [mid, 'b'], [r6, S(f'a.doc.model.authored("{bot}","b")')])
    key('Tab'); r7 = F(); pg.keyboard.press('Shift+Tab'); pg.wait_for_timeout(70); r8 = F()
    check('Tab — следующее поле по строке, Shift+Tab — назад', r7 == [mid, 'g'] and r8 == [mid, 'b'], [r7, r8])
    # касание по нижней точке раскрытой стопки — её строка
    ys = S('a.stackYs(a.doc.markers[0])')
    pg.mouse.click(vx, ys[0]); pg.wait_for_timeout(200)
    check('касание по нижней точке стопки — курсор в её строке', F() and F()[0] == bot and S('a.selected') == vid, F())
    pg.mouse.click(vx, ys[2]); pg.wait_for_timeout(200)
    check('касание по верхней — в её строке', F() and F()[0] == top, F())
    # другая точка: первая свёртывается
    sx, sy = scr(1800, 0); pg.mouse.click(sx, sy); pg.wait_for_timeout(200)
    check('выбрал другую точку — вертикаль снова свёрнута', S('a.selected') != vid and len(S('a.stackYs(a.doc.markers[0])')) == 1)
    key('Enter')
    check('Enter у одиночной точки на другие значки не прыгает', S('a.selected') == S('a.doc.markers[1].id'), S('a.selected'))
    # панель высот: Enter — следующий слот, стрелка вниз — тоже
    pg.locator('#hpanel .slot').first.click(); pg.wait_for_timeout(100)
    key('Enter'); s1 = F(); key('ArrowDown'); s2 = F(); key('ArrowUp'); s3 = F()
    check('панель высот: Enter и стрелки — по слотам', [s1, s2, s3] == [['S', 1], ['S', 2], ['S', 1]], [s1, s2, s3])
    check('ошибок на странице нет', not errs, errs)
    b.close()
print('\nИТОГ: всё прошло' if ok else '\nИТОГ: есть сбои'); sys.exit(0 if ok else 1)
