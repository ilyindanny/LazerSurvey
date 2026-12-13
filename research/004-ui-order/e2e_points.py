"""Точки: минусов на экране нет, знак — по эскизу; «Высота» — пол, двойное касание — верх стены; мимо стены — точка на полу."""
import sys, re
from playwright.sync_api import sync_playwright
url = sys.argv[1]; ok = True
def check(n, c, i=''):
    global ok; ok &= bool(c); print(('OK   ' if c else 'FAIL ') + n + (f'  [{i}]' if i and not c else ''))
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1400, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); pg.wait_for_timeout(800)
    T = lambda l: (pg.locator('#top button', has_text=l).first.click(), pg.wait_for_timeout(150))
    S = lambda js: pg.evaluate('() => { const a = window.__app; return ' + js + ' }')
    scr = lambda wx, wy: S(f'(() => {{ const s = a.toScreen({{x:{wx}, y:{wy}}}); return [s.x, s.y] }})()')
    # лазер посреди комнаты: левая стена — по минусу зелёной оси, фронт — по минусу синей
    pg.evaluate('''() => { const a = window.__app; a.mutate(() => {
      a.doc.addWall([{x:-1000,y:1500},{x:-1000,y:0},{x:1000,y:0},{x:1000,y:1500}]);
      a.doc.setLaser({x:0, y:700, theta:0}); }); a.setArch(false); a.fitPlan(); }''')
    pg.wait_for_timeout(200)
    check('кнопки «Пол» больше нет, есть «Высота»', 'Пол' not in ' '.join(pg.locator('#top button').all_inner_texts()) and pg.locator('#top button', has_text='Высота').count() == 1)
    T('Зелёная'); x, y = scr(-1000, 700); pg.mouse.click(x + 4, y); pg.wait_for_timeout(400)
    for k in '990': pg.keyboard.press(k)
    pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
    pid = S('a.doc.markers[0].pointIds[0]')
    check('ввёл 990 слева от лазера — ядро хранит −990', S(f'a.doc.model.authored("{pid}", "g")') == -990)
    pg.mouse.click(x + 4, y); pg.wait_for_timeout(250)
    menu = pg.inner_text('#menu'); canvas_labels = S('a.doc.markers.length')
    check('в ячейке видно 990 без минуса', '990' in menu and '−990' not in menu and '-990' not in menu, menu[:200])
    check('нигде в меню нет минусов у чисел', not re.search(r'[-−]\d', menu), re.findall(r'.{5}[-−]\d+', menu))
    # «Высота»: касание в угол — замер пола; двойное — верх стены
    T('Высота'); cx, cy = scr(-1000, 0); pg.mouse.click(cx + 6, cy + 6); pg.wait_for_timeout(400)
    m = S('a.doc.markers[a.doc.markers.length-1]')
    check('«Высота» в угол — точка в углу, это замер пола', abs(m['x'] + 1000) < 1e-6 and abs(m['y']) < 1e-6 and S(f'a.doc.model.points.get("{m["pointIds"][0]}").floor') is True, m)
    sx, sy = scr(m['x'], m['y']); pg.mouse.dblclick(sx, sy); pg.wait_for_timeout(400)
    m2 = S(f'a.doc.markers.find(x => x.id === "{m["id"]}")')
    hs = S(f'a.doc.markers.find(x => x.id === "{m["id"]}").pointIds.map(id => a.doc.model.points.get(id).sketch[2])')
    check('двойное касание — вторая точка вверх, на верху стены', len(m2['pointIds']) == 2 and max(hs) == S('a.doc.wallHeight'), hs)
    pg.mouse.dblclick(sx, sy); pg.wait_for_timeout(400)
    check('выше верха стены — ничего и объяснение', S(f'a.doc.markers.find(x => x.id === "{m["id"]}").pointIds.length') == 2 and 'выше' in S('a.notice').lower(), S('a.notice'))
    # мимо стены — точка на полу (любая кисть)
    n = S('a.doc.markers.length')
    T('Синяя'); fx, fy = scr(-300, 900); pg.mouse.click(fx, fy); pg.wait_for_timeout(400)
    last = S('a.doc.markers[a.doc.markers.length-1]')
    check('синяя мимо стены — точка на полу', S('a.doc.markers.length') == n + 1 and S(f'a.doc.model.points.get("{last["pointIds"][0]}").sketch[2]') == 0)
    T('Высота'); gx, gy = scr(300, 1000); pg.mouse.click(gx, gy); pg.wait_for_timeout(400)
    last = S('a.doc.markers[a.doc.markers.length-1]')
    check('«Высота» мимо стены — замер пола', S(f'a.doc.model.points.get("{last["pointIds"][0]}").floor') is True)
    # угол: синяя, потом зелёная туда же — одна точка с обеими осями; повтор ничего не меняет
    T('Синяя'); kx, ky = scr(1000, 0); pg.mouse.click(kx - 6, ky + 6); pg.wait_for_timeout(400)
    n = S('a.doc.markers.length'); cid = S('a.doc.markers[a.doc.markers.length-1].id')
    T('Зелёная'); pg.mouse.click(kx - 6, ky + 6); pg.wait_for_timeout(400)
    req = S(f'a.doc.markers.find(x => x.id === "{cid}").pointIds.map(id => {{ const p = a.doc.model.points.get(id).axes; return [p.b.request, p.g.request] }})')
    check('синяя, потом зелёная в угол — та же точка, обе оси', S('a.doc.markers.length') == n and all(r == [True, True] for r in req), req)
    u = S('a.undo.length'); pg.mouse.click(kx - 6, ky + 6); pg.wait_for_timeout(400)
    check('повтор той же кистью ничего не меняет', S('a.undo.length') == u and S('a.doc.markers.length') == n)
    # двойное касание на виде сверху ничего не делает
    pts = S(f'a.doc.markers.find(x => x.id === "{cid}").pointIds.length')
    pg.mouse.dblclick(kx, ky); pg.wait_for_timeout(400)
    check('двойное касание на виде сверху ничего не меняет', S(f'a.doc.markers.find(x => x.id === "{cid}").pointIds.length') == pts and S('a.doc.markers.length') == n)
    # панель высот: 130 и 900 (с пропуском) — касание по стене ставит вертикаль из двух точек на этих высотах
    pg.evaluate('() => { const a = window.__app; a.mutate(() => { a.doc.setSlot(0, 130); a.doc.setSlot(3, 900); }); }')
    T('Синяя'); wx, wy = scr(400, 0); pg.mouse.click(wx, wy + 5); pg.wait_for_timeout(400)
    hs = S('a.doc.markers[a.doc.markers.length-1].pointIds.map(id => a.doc.model.points.get(id).sketch[2])')
    check('касание по стене — вертикаль по панели высот (130, 900)', hs == [130, 900], hs)
    check('ошибок нет', not errs, errs)
    b.close()
print('\nИТОГ:', 'всё прошло' if ok else 'есть сбои')
