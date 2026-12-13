"""Выделение по режимам: в образмерке рамка, клик и Delete не трогают стены и лазер; в архитектуре — как раньше."""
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
    pg.evaluate('''() => { const a = window.__app; a.mutate(() => {
      a.doc.addWall([{x:-1000,y:1500},{x:-1000,y:0},{x:1000,y:0},{x:1000,y:1500}]);
      a.doc.setLaser({x:0, y:700, theta:0});
      a.doc.addPointMarker({x:-1000, y:500}, 'g'); a.doc.addPointMarker({x:1000, y:500}, 'g'); });
      a.setArch(false); a.tool = 'select'; a.fitPlan(); a.refresh(); }''')
    pg.wait_for_timeout(200)
    walls0 = S('a.doc.walls.map(w => w.pts.length)'); n0 = S('a.doc.markers.length')
    # рамка через всю сцену справа налево (касанием) в образмерке
    x0, y0, x1, y1 = 1060, 885, 5, 5  # справа налево через всю сцену, не с правого меню
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=5); pg.mouse.move(x1, y1, steps=5); pg.mouse.up()
    pg.wait_for_timeout(250)
    keys = S('[...a.selKeys()]')
    check('образмерка: рамка взяла обе точки', sum(k.startswith('m:') for k in keys) == 2, keys)
    check('образмерка: рамка не взяла стены и лазер', not any(k.startswith('w:') or k == 'laser' for k in keys), keys)
    pg.keyboard.press('Delete'); pg.wait_for_timeout(250)
    check('Delete удалил точки', S('a.doc.markers.length') == n0 - 2)
    check('стены и лазер целы', S('a.doc.walls.map(w => w.pts.length)') == walls0 and S('!!a.doc.laser'))
    # клик по стене и по лазеру без инструмента в образмерке ничего не выделяет
    wx, wy = scr(0, 0); pg.mouse.click(wx, wy + 2); pg.wait_for_timeout(200)
    check('образмерка: клик по стене не выделяет её', not S('a.wallPicked') and S('a.selKeys().size') == 0)
    lx, ly = scr(0, 700); pg.mouse.click(lx, ly); pg.wait_for_timeout(200)
    check('образмерка: клик по лазеру не выделяет его', not S('a.selLaser'))
    pg.keyboard.press('Delete'); pg.wait_for_timeout(200)
    check('Delete без выделения — стены и лазер на месте', S('a.doc.walls.map(w => w.pts.length)') == walls0 and S('!!a.doc.laser'))
    # архитектура: выделяет стены и лазер, как раньше
    pg.locator('#top button', has_text='Архитектура').first.click(); pg.wait_for_timeout(200)
    pg.evaluate('() => { const a = window.__app; a.tool = "select"; a.refresh(); }')
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=5); pg.mouse.move(x1, y1, steps=5); pg.mouse.up()
    pg.wait_for_timeout(250)
    keys = S('[...a.selKeys()]')
    check('архитектура: рамка берёт стены и лазер', any(k.startswith('w:') for k in keys) and 'laser' in keys, keys)
    pg.mouse.click(wx, wy + 2); pg.wait_for_timeout(200)
    check('архитектура: клик по стене выделяет её', S('a.wallPicked'))
    check('ошибок на странице нет', not errs, errs)
    b.close()
print('ИТОГ: всё прошло' if ok else 'ИТОГ: есть ошибки'); sys.exit(0 if ok else 1)
