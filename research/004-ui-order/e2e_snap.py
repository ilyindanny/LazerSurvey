"""Прилипание в образмеривании: точка — сначала угол, потом линия стены; вектор — ортогональ до стены, стоящая точка рядом, иначе стена."""
import sys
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
    # П-ниша в мире: левая x=0, фронт y=0, правая x=2000; лазер в левом дальнем углу, лучи по осям мира
    pg.evaluate('''() => { const a = window.__app; a.mutate(() => {
      a.doc.addWall([{x:0,y:1500},{x:0,y:0},{x:2000,y:0},{x:2000,y:1500}]);
      a.doc.setLaser({x:0, y:0, theta:0}); }); a.setArch(false); a.view = 'plan'; a.fitPlan(); }''')
    pg.wait_for_timeout(200)
    T('Синяя')
    # 1) рядом с правым углом фронта (12 px в сторону) — встаёт ровно в угол
    cx, cy = scr(2000, 0); pg.mouse.click(cx - 12, cy + 8); pg.wait_for_timeout(400)
    m = S('a.doc.markers.map(m => [m.x, m.y])')
    check('точка у угла прилипает в угол', m and abs(m[-1][0] - 2000) < 1e-6 and abs(m[-1][1]) < 1e-6, m)
    # 2) у линии стены — встаёт на линию
    lx, ly = scr(1000, 0); pg.mouse.click(lx, ly + 15); pg.wait_for_timeout(400)
    m = S('a.doc.markers.map(m => [m.x, m.y])')
    check('точка у линии встаёт на стену', len(m) == 2 and abs(m[-1][1]) < 1e-6, m)
    # кружок-подсказка под курсором (рисуется цветом snapGuide)
    pg.mouse.move(lx + 30, ly + 10); pg.wait_for_timeout(150)
    check('под курсором видна подсказка прилипания', S('!!a.hover && !!a.snapOnWall(a.hover)'))
    # 3) точка на левой стене, глубина 600
    T('Зелёная'); qx, qy = scr(0, 600); pg.mouse.click(qx + 5, qy); pg.wait_for_timeout(400)
    src = S('a.doc.markers[a.doc.markers.length-1].id'); n0 = S('a.doc.markers.length')
    # вектор почти вдоль луча (на ~5°) — встаёт по ортогонали: цель на той же глубине 600
    T('Вектор')
    tx, ty = scr(2000, 600 + 2000 * 0.087)
    pg.mouse.move(qx, qy); pg.mouse.down(); pg.mouse.move(tx - 20, ty, steps=8); pg.wait_for_timeout(100)
    # пока тянешь — стрелка видна: пиксель цвета стрелки на середине будущего вектора
    mx, my = scr(1000, 600)
    check('стрелка видна, пока тянешь', pg.evaluate(f'() => {{ const a = window.__app; const d = window.devicePixelRatio || 1; return a.ctx.getImageData(Math.round({mx}) * d, Math.round({my}) * d, 1, 1).data[3] }}') > 0)
    pg.mouse.up(); pg.wait_for_timeout(400)
    tgt = S('a.doc.markers[a.doc.markers.length-1]')
    check('вектор почти вдоль луча встаёт по ортогонали до стены', S('a.doc.markers.length') == n0 + 1 and abs(tgt['x'] - 2000) < 1e-6 and abs(tgt['y'] - 600) < 1e-6, tgt)
    # 4) второй вектор к уже стоящей точке: отпустить рядом (12 px) — прилипает к ней, новой точки нет
    pg.keyboard.press('Escape')
    T('Зелёная'); rx, ry = scr(0, 1200); pg.mouse.click(rx + 5, ry); pg.wait_for_timeout(400)
    T('Синяя'); ex, ey = scr(2000, 1100); pg.mouse.click(ex - 5, ey); pg.wait_for_timeout(400)
    n1 = S('a.doc.markers.length'); exist = S('a.doc.markers[a.doc.markers.length-1].id')
    T('Вектор'); pg.mouse.move(rx, ry); pg.mouse.down(); pg.mouse.move(ex - 10, ey + 8, steps=8); pg.mouse.up(); pg.wait_for_timeout(400)
    v = S('[...a.doc.model.vectors.values()].pop()')
    to_m = S(f'a.doc.markerOfPoint("{v["to"]}")?.id')
    check('вектор рядом со стоящей точкой приходит в неё', S('a.doc.markers.length') == n1 and to_m == exist, [n1, S('a.doc.markers.length'), to_m, exist])
    # 5) косой вектор (далеко от луча) — в ближайшее место стены, не по ортогонали
    pg.keyboard.press('Escape')
    fx, fy = scr(1300, 0)
    pg.mouse.move(rx, ry); pg.mouse.down(); pg.mouse.move(fx, fy + 10, steps=8); pg.mouse.up(); pg.wait_for_timeout(400)
    last = S('a.doc.markers[a.doc.markers.length-1]')
    check('косой вектор встаёт в ближайшее место стены', abs(last['y']) < 1e-6 and abs(last['x'] - 1300) < 60, last)
    # решение 028: вектор не ставит ожиданий; в меню цели вместо поля координаты — ссылка «вектор» (подписи — решение 034)
    pg.keyboard.press('Escape')
    T('Зелёная'); ax, ay = scr(0, 300); pg.mouse.click(ax + 5, ay); pg.wait_for_timeout(400)
    T('Вектор'); bx, by = scr(2000, 300); pg.mouse.move(ax, ay); pg.mouse.down(); pg.mouse.move(bx - 15, by, steps=8); pg.mouse.up(); pg.wait_for_timeout(400)
    tg = S('a.doc.markers[a.doc.markers.length-1]')
    rq = S(f'(() => {{ const p = a.doc.model.points.get("{tg["pointIds"][0]}").axes; return [p.b.request, p.g.request, p.h.request] }})()')
    check('точка, рождённая вектором, без ожиданий', rq == [False, False, False], rq)
    pg.evaluate(f'() => {{ const a = window.__app; a.selectMarker("{tg["id"]}"); a.refresh(); }}'); pg.wait_for_timeout(150)
    check('в меню цели — ссылка «вектор», а не поле координаты', pg.locator('#props .tag.link', has_text='вектор').count() >= 1, pg.inner_text('#props')[:200])
    check('ошибок нет', not errs, errs)
    pg.screenshot(path='research/004-ui-order/snap.png')
    b.close()
print('\nИТОГ:', 'всё прошло' if ok else 'есть сбои')
