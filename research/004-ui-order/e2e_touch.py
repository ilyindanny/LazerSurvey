"""Касания как на iPad (1180×820): касание ставит точку, один палец по пустому — рамка, два пальца — сдвиг и приближение без увода."""
import sys
from playwright.sync_api import sync_playwright
url = sys.argv[1]; ok = True
def check(n, c, i=''):
    global ok; ok &= bool(c); print(('OK   ' if c else 'FAIL ') + n + (f'  [{i}]' if i and not c else ''))
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True, is_mobile=False)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); pg.wait_for_timeout(800)
    cdp = ctx.new_cdp_session(pg)
    def touch(kind, pts):
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})
    def tap(x, y): touch('touchStart', [(x, y)]); touch('touchEnd', []); pg.wait_for_timeout(420)
    S = lambda js: pg.evaluate('() => { const a = window.__app; return ' + js + ' }')
    T = lambda l: (pg.locator('#top button', has_text=l).first.click(), pg.wait_for_timeout(150))  # кнопки — щелчком (CDP-касания глотают следующее нажатие кнопки); холст — касаниями
    T('Стена')
    for (x, y) in [(250, 600), (250, 250), (650, 250), (650, 600)]: tap(x, y)
    pg.locator('#menu .finish').click(); pg.wait_for_timeout(150)  # «Закончить» — отжать инструмент
    T('Лазер'); touch('touchStart', [(250, 250)]); touch('touchMove', [(330, 250)]); touch('touchEnd', []); pg.wait_for_timeout(300)
    T('Архитектура'); T('Синяя'); tap(450, 250)
    check('касание ставит точку', S('a.doc.markers.length') == 1, S('a.doc.markers.length'))
    T('Сверху'); pg.wait_for_timeout(200)
    pg.locator('#menu .finish').click(); pg.wait_for_timeout(150)  # «Закончить» — отжать инструмент
    m = S('(() => { const s = a.toScreen(a.doc.markers[0]); return [Math.round(s.x), Math.round(s.y)] })()')
    touch('touchStart', [(m[0] - 30, m[1] - 30)]); touch('touchMove', [(m[0] + 30, m[1] + 30)]); touch('touchEnd', []); pg.wait_for_timeout(200)
    check('один палец по пустому — рамка выделяет', S('[...a.selKeys()]') == [f"m:{S('a.doc.markers[0].id')}"], S('[...a.selKeys()]'))
    # два пальца: развести вокруг точки — точка остаётся под пальцами
    before = S('(() => { const s = a.toScreen(a.doc.markers[0]); return [s.x, s.y, a.scale] })()')
    cx, cy = m
    touch('touchStart', [(cx - 40, cy), (cx + 40, cy)])
    for k in range(1, 9): touch('touchMove', [(cx - 40 - 10 * k, cy), (cx + 40 + 10 * k, cy)])
    touch('touchEnd', []); pg.wait_for_timeout(200)
    after = S('(() => { const s = a.toScreen(a.doc.markers[0]); return [s.x, s.y, a.scale] })()')
    check('щипок приближает', after[2] > before[2] * 1.5, f'{before}->{after}')
    check('щипок не уводит сцену: точка под пальцами', abs(after[0] - cx) < 3 and abs(after[1] - cy) < 3, f'{before}->{after}')
    touch('touchStart', [(500, 500), (560, 500)])
    for k in range(1, 6): touch('touchMove', [(500 + 20 * k, 500 + 10 * k), (560 + 20 * k, 500 + 10 * k)])
    touch('touchEnd', []); pg.wait_for_timeout(200)
    moved = S('(() => { const s = a.toScreen(a.doc.markers[0]); return [s.x, s.y] })()')
    check('два пальца двигают сцену', abs(moved[0] - after[0] - 100) < 3 and abs(moved[1] - after[1] - 50) < 3, f'{after}->{moved}')
    check('ошибок нет', not errs, errs)
    b.close()
print('\nИТОГ:', 'всё прошло' if ok else 'есть сбои')
